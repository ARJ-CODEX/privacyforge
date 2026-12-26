'use strict';
/* PrivacyForge main process by A.R.J.
   Safety model: the renderer never supplies filesystem paths for destructive
   actions. A scan registers exact items server-side; a cleanup plan can only
   reference scanned item ids, expires in five minutes, and is previewed in
   full (dry run) before the user confirms. Symlinks are refused. */
const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const { installBackLaw, killChildrenAndWait, waitUntil, killChildTree, watchChildExit } = require('./back-law');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const core = require('./core');

const HOME = os.homedir();
const children = new Set();
const scans = new Map();   // scanId -> {items: Map(id->item), expires}
const plans = new Map();   // planId -> {items, expires}
const pickedFiles = new Map(); // token -> absolute path (metadata tool)
let win = null;
let engineUsed = 'Node fallback';

function scannerPath() {
  const packaged = process.resourcesPath && path.join(process.resourcesPath, 'privacyforge-scan');
  if (packaged && fs.existsSync(packaged)) return packaged;
  const local = path.join(__dirname, 'bin', 'privacyforge-scan');
  return fs.existsSync(local) ? local : null;
}
function run(cmd, args, timeoutMs = 20000) {
  return new Promise(resolve => {
    let out = '', err = '', done = false, child;
    try { child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: true }); }
    catch (e) { return resolve({ code: -1, out, err: String(e) }); }
    children.add(child);
    let hardTimer = null;
    const timer = setTimeout(() => {
      killChildTree(child, 'SIGKILL');
      hardTimer = setTimeout(() => finish(-1), 1500);
    }, timeoutMs);
    // Settling via exit-grace means a grandchild may still hold the pipes;
    // kill the whole group so it cannot outlive the app as an orphan.
    const cancelExitWatch = watchChildExit(child, code => {
      killChildTree(child, 'SIGKILL'); finish(code);
    });
    child.stdout.on('data', d => { if (out.length < 4_000_000) out += d; });
    child.stderr.on('data', d => { if (err.length < 200_000) err += d; });
    child.on('error', e => { killChildTree(child, 'SIGKILL'); finish(-1, String(e)); });
    child.on('close', code => finish(code == null ? -1 : code));
    function finish(code, e) {
      if (done) return; done = true;
      clearTimeout(timer); if (hardTimer) clearTimeout(hardTimer);
      cancelExitWatch(); children.delete(child);
      resolve({ code, out, err: e || err });
    }
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function readText(p, cap = 8 * 1024 * 1024) {
  try {
    const st = await fsp.stat(p);
    if (st.size > cap) {
      const fh = await fsp.open(p, 'r');
      try {
        const buf = Buffer.alloc(cap);
        const { bytesRead } = await fh.read(buf, 0, cap, 0);
        return buf.subarray(0, bytesRead).toString('utf8');
      } finally { await fh.close(); }
    }
    return await fsp.readFile(p, 'utf8');
  } catch { return ''; }
}
async function nodeSize(root) {
  let bytes = 0, files = 0, guard = 0;
  const stack = [root];
  while (stack.length && guard++ < 500000) {
    const dir = stack.pop();
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); }
    catch {
      try {
        const st = await fsp.lstat(dir);
        if (st.isFile() && !st.isSymbolicLink()) { bytes += st.size; files++; }
      } catch {}
      continue;
    }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (e.isFile()) { try { bytes += (await fsp.lstat(full)).size; files++; } catch {} }
    }
  }
  return { bytes, files };
}
async function dirSizes(paths) {
  /* Chunked: the scanner accepts at most 500 paths per call. Previously a
     longer list (e.g. >500 thumbnail subfolders) silently returned only
     the first 500 rows, undercounting the summary with no truncated flag.
     Rows are validated (exact path, finite non-negative numbers) so a
     corrupt helper reply can never poison the score with NaN. */
  const bin = scannerPath();
  const rows = [];
  let usedRust = false;
  for (let i = 0; i < paths.length; i += 500) {
    const chunk = paths.slice(i, i + 500);
    let chunkRows = null;
    if (bin) {
      const r = await run(bin, ['sizes', ...chunk], 120000);
      if (r.code === 0) {
        const parsed = r.out.trim().split('\n').filter(Boolean)
          .map(l => { try { return JSON.parse(l); } catch { return null; } });
        if (parsed.length === chunk.length && parsed.every((row, j) => row &&
            row.path === chunk[j] && Number.isFinite(row.bytes) && row.bytes >= 0 &&
            Number.isFinite(row.files) && row.files >= 0)) chunkRows = parsed;
      }
    }
    if (chunkRows) { usedRust = true; rows.push(...chunkRows); }
    else for (const p of chunk) rows.push({ path: p, ...(await nodeSize(p)) });
  }
  engineUsed = usedRust ? 'Rust scanner' : 'Node fallback';
  return rows;
}
function itemId() { return crypto.randomBytes(12).toString('hex'); }

/* ---------------- Audit scan (read-only) ---------------- */
const BROWSER_CACHE_DIRS = ['mozilla', 'google-chrome', 'chromium', 'BraveSoftware',
  'microsoft-edge', 'opera', 'vivaldi', 'librewolf', 'waterfox', 'epiphany', 'falkon'];

let auditInFlight = null;
function audit() {
  // Concurrent audits (double Run-audit, refresh during load) raced on
  // shared state and the older result could overwrite the newer one.
  if (auditInFlight) return auditInFlight;
  auditInFlight = auditOnce().finally(() => { auditInFlight = null; });
  return auditInFlight;
}
async function auditOnce() {
  const items = [];
  const add = item => { item.id = itemId(); items.push(item); return item; };
  const summary = { recentCount: 0, trashCount: 0, trashBytes: 0, historyLines: 0,
    thumbnailFiles: 0, thumbnailBytes: 0, browserCacheBytes: 0, browserLocations: 0,
    autostartEnabled: 0, autostartTotal: 0, permissionIssues: 0, rememberRecent: null };

  /* Recent files */
  const xbelPath = path.join(HOME, '.local', 'share', 'recently-used.xbel');
  const xbelText = await readText(xbelPath);
  const recent = core.parseXbel(xbelText);
  summary.recentCount = recent.length;
  summary.recentTruncated = recent.length >= 2000;
  let xbelBytes = 0;
  try { xbelBytes = (await fsp.lstat(xbelPath)).size; } catch {}
  if (xbelBytes > 8 * 1024 * 1024) summary.recentTruncated = true;
  if (recent.length || xbelBytes) {
    add({ category: 'recent', kind: 'clear-recent', path: xbelPath,
      label: 'Recent files list', bytes: xbelBytes, files: recent.length,
      detail: `${recent.length} recently used file entries recorded by the desktop. ` +
        'Clearing empties the list; the files themselves are not touched.',
      risk: 'low', action: 'Clear list' });
  }

  /* Trash */
  const trashFilesDir = path.join(HOME, '.local', 'share', 'Trash', 'files');
  const trashInfoDir = path.join(HOME, '.local', 'share', 'Trash', 'info');
  let trashNames = [];
  try { trashNames = await fsp.readdir(trashFilesDir); } catch {}
  if (trashNames.length) {
    const paths = trashNames.slice(0, 400).map(n => path.join(trashFilesDir, n));
    const sizes = await dirSizes(paths);
    sizes.forEach((s, i) => {
      summary.trashBytes += s.bytes;
      add({ category: 'trash', kind: 'delete-trash', path: s.path,
        infoPath: path.join(trashInfoDir, trashNames[i] + '.trashinfo'),
        label: core.sanitizeLabel(trashNames[i], 160), bytes: s.bytes, files: s.files,
        detail: 'In the trash. Deleting is permanent and cannot be undone.',
        risk: 'medium', action: 'Delete permanently' });
    });
    summary.trashCount = trashNames.length;
    summary.trashTruncated = trashNames.length > paths.length;
  }

  /* Thumbnails */
  const thumbDir = path.join(HOME, '.cache', 'thumbnails');
  let thumbNames = [];
  try {
    thumbNames = (await fsp.readdir(thumbDir, { withFileTypes: true }))
      .filter(e => e.isDirectory() && !e.isSymbolicLink()).map(e => e.name);
  } catch {}
  if (thumbNames.length) {
    const sizes = await dirSizes(thumbNames.map(n => path.join(thumbDir, n)));
    for (const s of sizes) {
      if (!s.files) continue;
      summary.thumbnailFiles += s.files; summary.thumbnailBytes += s.bytes;
      add({ category: 'thumbnails', kind: 'delete-path', path: s.path,
        label: `Thumbnail previews (${path.basename(s.path)})`, bytes: s.bytes, files: s.files,
        detail: 'Preview images of files and photos you opened. Regenerated on demand.',
        risk: 'low', action: 'Delete previews' });
    }
  }

  /* Shell and tool histories: counts only, contents are never displayed. */
  const historyPaths = core.HISTORY_FILES.map(f => path.join(HOME, f));
  historyPaths.push(path.join(HOME, '.local', 'share', 'fish', 'fish_history'));
  for (const hp of historyPaths) {
    let st;
    try { st = await fsp.lstat(hp); } catch { continue; }
    if (!st.isFile() || st.isSymbolicLink() || st.size === 0) continue;
    const text = await readText(hp, 16 * 1024 * 1024);
    if (st.size > 16 * 1024 * 1024) summary.historyTruncated = true;
    const lines = text ? text.split('\n').filter(Boolean).length : 0;
    summary.historyLines += lines;
    add({ category: 'history', kind: 'truncate', path: hp,
      label: `History file ${path.basename(hp)}`, bytes: st.size, files: lines,
      detail: `${lines} recorded lines. Clearing truncates the file and keeps its permissions. ` +
        'Open terminals may write history back when they close.',
      risk: 'low', action: 'Clear history' });
  }

  /* Browser cache locations: information first, cache-only deletion. */
  const cacheCandidates = [];
  for (const name of BROWSER_CACHE_DIRS) {
    const p = path.join(HOME, '.cache', name);
    try { const st = await fsp.lstat(p); if (st.isDirectory() && !st.isSymbolicLink()) cacheCandidates.push(p); } catch {}
  }
  // Snap and Flatpak cache locations (bounded, one level).
  for (const base of [path.join(HOME, 'snap'), path.join(HOME, '.var', 'app')]) {
    let names = [];
    try { names = (await fsp.readdir(base, { withFileTypes: true })).filter(e => e.isDirectory()).map(e => e.name).slice(0, 60); } catch {}
    for (const n of names) {
      for (const sub of ['common/.cache', 'cache']) {
        const p = path.join(base, n, sub);
        try { const st = await fsp.lstat(p); if (st.isDirectory() && !st.isSymbolicLink()) cacheCandidates.push(p); } catch {}
      }
    }
  }
  if (cacheCandidates.length) {
    const sizes = await dirSizes(cacheCandidates);
    for (const s of sizes) {
      if (!s.bytes) continue;
      summary.browserCacheBytes += s.bytes; summary.browserLocations++;
      add({ category: 'browser-cache', kind: 'delete-children', path: s.path,
        label: 'Browser / app cache folder', bytes: s.bytes, files: s.files,
        detail: 'Cache data only. Close the browser first; it may recreate cache or ' +
          'complain if cache is removed while running. Cookies, passwords, and history ' +
          'stored in the profile are not in this folder and are not touched.',
        risk: 'medium', action: 'Clear cache contents' });
    }
  }

  /* Autostart (also listed in its own view) */
  const autostart = await autostartList();
  summary.autostartTotal = autostart.length;
  summary.autostartEnabled = autostart.filter(a => a.enabled).length;

  /* Permissions */
  const permRows = await permissionsList();
  for (const row of permRows) {
    if (row.needsFix) {
      summary.permissionIssues++;
      add({ category: 'permissions', kind: 'chmod', path: row.path,
        label: `Tighten permissions: ${row.label}`, bytes: 0, files: 0,
        mode: row.recommended,
        detail: `Currently ${row.modeString} (${row.octal}). Recommended ` +
          `${row.recommended.toString(8)} for this sensitive location.`,
        risk: 'low', action: 'Apply recommended permissions' });
    }
  }

  /* Desktop privacy settings (read; one guarded change offered) */
  const settings = await privacySettings();
  summary.rememberRecent = settings.rememberRecent;
  if (settings.rememberRecent === true) {
    add({ category: 'settings', kind: 'gsetting', path: '', key: 'remember-recent-files',
      label: 'Stop recording recent files', bytes: 0, files: 0,
      detail: 'Turns off the desktop setting that records recently used files. ' +
        'You can turn it back on in system Settings.',
      risk: 'low', action: 'Turn off recording' });
  }

  const score = core.privacyScore(summary);
  const scanId = itemId();
  scans.set(scanId, { items: new Map(items.map(i => [i.id, i])), expires: Date.now() + 10 * 60 * 1000 });
  for (const [k, v] of scans) if (v.expires < Date.now()) scans.delete(k);
  return { scanId, score, band: core.scoreBand(score), summary, items,
    recentPreview: recent.slice(0, 30).map(r => ({ path: r.path, visited: r.visited, apps: r.apps })),
    settings, engine: engineUsed, home: HOME, user: os.userInfo().username,
    hostname: os.hostname(), scannedAt: new Date().toISOString() };
}

async function autostartList() {
  const dirs = [
    { dir: path.join(HOME, '.config', 'autostart'), scope: 'user' },
    { dir: '/etc/xdg/autostart', scope: 'system' },
  ];
  const seen = new Map();
  for (const { dir, scope } of dirs) {
    let names = [];
    try { names = await fsp.readdir(dir); } catch { continue; }
    for (const name of names.filter(n => n.endsWith('.desktop')).slice(0, 300)) {
      if (seen.has(name)) continue;
      const text = await readText(path.join(dir, name), 256 * 1024);
      const entry = core.parseDesktopEntry(text);
      seen.set(name, { file: name, scope,
        name: entry.Name || name.replace(/\.desktop$/, ''),
        exec: entry.Exec || '', comment: entry.Comment || '',
        enabled: core.desktopEnabled(entry) });
    }
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}
async function autostartToggle(file, enabled) { return withMutation(() => autostartToggleClaimed(file, enabled)); }
async function autostartToggleClaimed(file, enabled) {
  if (!core.validateAutostartFile(file)) throw new Error('Invalid autostart file');
  const userDir = path.join(HOME, '.config', 'autostart');
  await fsp.mkdir(userDir, { recursive: true });
  if (await fsp.realpath(userDir) !==
      path.join(await fsp.realpath(HOME), '.config', 'autostart'))
    throw new Error('Refused symbolic link');
  const target = path.join(userDir, file);
  let text = await readText(target, 256 * 1024);
  if (!text) text = await readText(path.join('/etc/xdg/autostart', file), 256 * 1024);
  if (!text) throw new Error('Autostart entry not found');
  const st = await fsp.lstat(target).catch(() => null);
  if (st && st.isSymbolicLink()) throw new Error('Refused symbolic link');
  /* Atomic write (temp file in the same folder + rename) so a crash or a
     full disk cannot leave a half-written autostart entry, then read back
     and verify the state actually changed instead of reporting success
     for a toggle that did not take. Rename replaces a swapped-in symlink
     itself, never its target. */
  const tmp = path.join(userDir, `.privacyforge-${crypto.randomBytes(8).toString('hex')}.tmp`);
  try {
    await fsp.writeFile(tmp, core.setDesktopEnabled(text, !!enabled),
      { encoding: 'utf8', flag: 'wx', mode: st ? (st.mode & 0o777) : 0o644 });
    await fsp.rename(tmp, target);
  } catch (e) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
  const verify = core.parseDesktopEntry(await readText(target, 256 * 1024));
  if (core.desktopEnabled(verify) !== !!enabled)
    throw new Error('Autostart change could not be verified');
  return { ok: true };
}

async function permissionsList() {
  const targets = [
    { p: HOME, label: 'Home folder', sensitive: false },
    { p: path.join(HOME, '.ssh'), label: 'SSH folder (.ssh)', sensitive: true },
    { p: path.join(HOME, '.gnupg'), label: 'GnuPG folder (.gnupg)', sensitive: true },
    { p: path.join(HOME, '.aws'), label: 'Cloud credentials folder (.aws)', sensitive: true },
    { p: path.join(HOME, '.config'), label: 'Configuration folder (.config)', sensitive: true },
    { p: path.join(HOME, '.local', 'share', 'keyrings'), label: 'Keyrings folder', sensitive: true },
    { p: path.join(HOME, '.netrc'), label: 'Network credentials file (.netrc)', sensitive: true },
    { p: path.join(HOME, '.bash_history'), label: 'Shell history file', sensitive: true },
  ];
  const rows = [];
  for (const t of targets) {
    let st;
    try { st = await fsp.lstat(t.p); } catch { continue; }
    if (st.isSymbolicLink()) {
      rows.push({ path: t.p, label: t.label, symlink: true, risk: 'medium',
        flags: ['symbolic link'], octal: '---', modeString: 'l---------', needsFix: false });
      continue;
    }
    const info = core.permissionInfo(st.mode, { sensitive: t.sensitive, isDir: st.isDirectory() });
    rows.push({ path: t.p, label: t.label, isDir: st.isDirectory(), sensitive: t.sensitive,
      modeString: core.modeString(st.mode, st.isDirectory()), ...info });
  }
  return rows;
}

async function privacySettings() {
  const out = { available: false, rememberRecent: null, recentMaxAge: null,
    removeOldTrash: null, removeOldTemp: null };
  const keys = [['remember-recent-files', 'rememberRecent'],
    ['recent-files-max-age', 'recentMaxAge'],
    ['remove-old-trash-files', 'removeOldTrash'],
    ['remove-old-temp-files', 'removeOldTemp']];
  for (const [key, field] of keys) {
    const r = await run('gsettings', ['get', 'org.gnome.desktop.privacy', key], 5000);
    if (r.code !== 0) continue;
    out.available = true;
    const v = r.out.trim();
    out[field] = v === 'true' ? true : v === 'false' ? false : Number(v);
  }
  return out;
}

/* ---------------- Cleanup plans (dry run, then confirm) ---------------- */
function makePlan(scanId, ids) {
  const scan = scans.get(scanId);
  if (!scan || scan.expires < Date.now()) throw new Error('This scan expired. Run the audit again.');
  if (!Array.isArray(ids) || !ids.length)
    throw new Error('Select at least one item');
  // Duplicate ids would execute (and count freed bytes) twice; the scan
  // can legitimately hold more than 500 items (400 trash + caches), so
  // the old 500 cap rejected valid selections with a misleading message.
  const uniqueIds = [...new Set(ids.map(String))];
  if (uniqueIds.length > 1000)
    throw new Error('Too many items selected. Clean in smaller batches.');
  const items = uniqueIds.map(id => scan.items.get(id));
  if (items.some(i => !i)) throw new Error('Unknown item in selection. Run the audit again.');
  for (const [k, v] of plans) if (v.expires < Date.now()) plans.delete(k);
  const planId = itemId();
  plans.set(planId, { items, expires: Date.now() + 5 * 60 * 1000 });
  return { planId, count: items.length,
    bytes: items.reduce((a, i) => a + (i.bytes || 0), 0),
    preview: items.map(i => ({ label: i.label, action: i.action, path: i.path || '(desktop setting)',
      bytes: i.bytes || 0, risk: i.risk })) };
}
/* Main-process mutation claim (not renderer-only): cleanup execution,
   autostart toggles and metadata stripping must never overlap, or two
   plans could delete/write the same paths concurrently. Claimed
   synchronously before any plan/token is consumed, so a refused
   operation can be retried unchanged. */
let mutationBusy = false;
async function withMutation(fn) {
  if (mutationBusy) throw new Error('Another privacy change is already running. Wait for it to finish, then try again.');
  mutationBusy = true;
  try { return await fn(); } finally { mutationBusy = false; }
}
async function executePlan(planId) { return withMutation(() => executePlanClaimed(planId)); }
async function executePlanClaimed(planId) {
  const plan = plans.get(planId);
  plans.delete(planId);
  if (!plan || plan.expires < Date.now()) throw new Error('This plan expired. Review a new dry-run preview.');
  const results = [];
  let freed = 0;
  for (const item of plan.items) {
    try {
      await executeItem(item);
      freed += item.bytes || 0;
      results.push({ label: item.label, ok: true });
    } catch (e) { results.push({ label: item.label, ok: false, error: String(e.message || e) }); }
  }
  return { freed, results };
}
async function refuseSymlink(p) {
  const st = await fsp.lstat(p);
  if (st.isSymbolicLink()) throw new Error('Refused symbolic link');
  return st;
}
/* Lexical path.resolve checks cannot see symlinked intermediate
   directories (for example ~/.cache -> /etc, or a directory swapped for
   a symlink between scan and execute). Before any destructive action,
   resolve the real path and re-run the same allowlist check against the
   real home directory. */
async function assertRealInside(p, checker) {
  const realHome = await fsp.realpath(HOME);
  const real = await fsp.realpath(p);
  if (!checker(realHome, real)) throw new Error('Blocked unsafe path');
  return real;
}
async function assertRealParentInside(p, checker) {
  const realHome = await fsp.realpath(HOME);
  const realParent = await fsp.realpath(path.dirname(p));
  if (!checker(realHome, realParent)) throw new Error('Blocked unsafe path');
  return realParent;
}
const O_NOFOLLOW = fs.constants.O_NOFOLLOW || 0;
async function executeItem(item) {
  if (item.kind === 'clear-recent') {
    const exists = await refuseSymlink(item.path)
      .then(() => true).catch(e => { if (e.code === 'ENOENT') return false; throw e; });
    if (exists) await assertRealInside(item.path, core.isSafeDeleteTarget);
    await fsp.mkdir(path.dirname(item.path), { recursive: true });
    const realHome = await fsp.realpath(HOME);
    if (await fsp.realpath(path.dirname(item.path)) !==
        path.join(realHome, '.local', 'share'))
      throw new Error('Blocked unsafe path');
    // O_NOFOLLOW closes the swap-to-symlink race between the lstat check
    // and the write: a swapped-in link is refused, never written through.
    const fh = await fsp.open(item.path,
      fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC | O_NOFOLLOW, 0o644);
    try { await fh.writeFile(core.EMPTY_XBEL, 'utf8'); } finally { await fh.close(); }
  } else if (item.kind === 'delete-path' || item.kind === 'delete-trash') {
    if (!core.isSafeDeleteTarget(HOME, item.path)) throw new Error('Blocked unsafe path');
    const st = await fsp.lstat(item.path);
    if (st.isSymbolicLink()) {
      // A trashed symlink is unlinked itself; its target is never touched.
      // Symlinks anywhere else stay refused. The parent directory must
      // still really be inside the allowlist (no symlinked ancestors).
      if (item.kind !== 'delete-trash') throw new Error('Refused symbolic link');
      // Parent must really be the trash files folder itself (the container
      // is a forbidden delete target, but it is the only valid parent).
      await assertRealParentInside(item.path, (h, r) =>
        r === path.join(h, '.local', 'share', 'Trash', 'files'));
      await fsp.unlink(item.path);
    } else {
      await assertRealInside(item.path, core.isSafeDeleteTarget);
      await fsp.rm(item.path, { recursive: true, force: false });
    }
    if (item.kind === 'delete-trash' && item.infoPath &&
        core.isSafeDeleteTarget(HOME, item.infoPath)) {
      await assertRealParentInside(item.infoPath, (h, r) =>
        r === path.join(h, '.local', 'share', 'Trash', 'info'));
      await fsp.rm(item.infoPath, { force: true });
    }
  } else if (item.kind === 'delete-children') {
    if (!core.isSafeDeleteTarget(HOME, item.path))
      throw new Error('Blocked unsafe path');
    await assertRealInside(item.path, core.isSafeDeleteTarget);
    const st = await refuseSymlink(item.path);
    if (!st.isDirectory()) throw new Error('Cache location is not a folder');
    let skippedLinks = 0;
    for (const name of await fsp.readdir(item.path)) {
      const child = path.join(item.path, name);
      const cst = await fsp.lstat(child).catch(() => null);
      if (!cst) continue;
      if (cst.isSymbolicLink()) { skippedLinks++; continue; }
      await fsp.rm(child, { recursive: true, force: true });
    }
    // Honest result: reporting plain success while refused symlinks (and
    // whatever they point at) remain in the cache would be false success.
    if (skippedLinks) throw new Error(
      `Cache contents cleared except ${skippedLinks} symbolic link(s), which PrivacyForge refuses to follow or delete`);
  } else if (item.kind === 'truncate') {
    if (!core.isHistoryFile(HOME, item.path)) throw new Error('Blocked unsafe path');
    await refuseSymlink(item.path);
    await assertRealInside(item.path, core.isHistoryFile);
    const fh = await fsp.open(item.path, fs.constants.O_WRONLY | O_NOFOLLOW);
    try { await fh.truncate(0); } finally { await fh.close(); }
  } else if (item.kind === 'chmod') {
    if (!core.isSensitivePath(HOME, item.path) &&
        item.path !== path.join(HOME, '.bash_history') && item.path !== HOME)
      throw new Error('Blocked unsafe path');
    await refuseSymlink(item.path);
    await assertRealInside(item.path, (h, r) =>
      core.isSensitivePath(h, r) || r === path.join(h, '.bash_history') || r === h);
    // chmod through an O_NOFOLLOW handle: a path swapped for a symlink
    // after the checks cannot redirect the mode change outside.
    const fh = await fsp.open(item.path, fs.constants.O_RDONLY | O_NOFOLLOW);
    try { await fh.chmod(item.mode); } finally { await fh.close(); }
  } else if (item.kind === 'gsetting') {
    if (item.key !== 'remember-recent-files') throw new Error('Blocked setting');
    const r = await run('gsettings',
      ['set', 'org.gnome.desktop.privacy', 'remember-recent-files', 'false'], 8000);
    if (r.code !== 0) throw new Error('Could not change the desktop setting');
  } else throw new Error('Unknown item kind');
}

/* ---------------- Metadata tool ---------------- */
async function pickAndInspect() {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose a file to inspect',
    properties: ['openFile'],
    filters: [
      { name: 'Images and documents', extensions: ['jpg', 'jpeg', 'png', 'webp', 'pdf', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'epub'] },
      { name: 'All files', extensions: ['*'] },
    ],
  });
  if (r.canceled || !r.filePaths.length) return { canceled: true };
  const file = r.filePaths[0];
  const st = await fsp.lstat(file);
  if (st.isSymbolicLink()) throw new Error('Symbolic links are not accepted. Choose the real file.');
  if (!st.isFile()) throw new Error('Choose a regular file');
  if (st.size > 200 * 1024 * 1024) throw new Error('File is larger than 200 MB');
  const buf = await fsp.readFile(file);
  if (buf.length > 200 * 1024 * 1024) throw new Error('File is larger than 200 MB');
  const info = core.inspectMetadata(buf, file);
  const token = itemId();
  pickedFiles.set(token, file);
  if (pickedFiles.size > 20) pickedFiles.delete(pickedFiles.keys().next().value);
  return { token, name: path.basename(file), path: file, bytes: st.size,
    kind: info.kind, valid: info.valid, strippable: !!info.strippable,
    findings: info.findings, entryCount: info.entryCount || null };
}
async function stripPicked(token) { return withMutation(() => stripPickedClaimed(token)); }
async function stripPickedClaimed(token) {
  const file = pickedFiles.get(String(token));
  if (!file) throw new Error('Choose the file again');
  const pickedStat = await fsp.lstat(file);
  if (pickedStat.isSymbolicLink() || !pickedStat.isFile())
    throw new Error('Symbolic links are not accepted. Choose the real file.');
  // Re-check the cap at strip time: the file may have grown since picking.
  if (pickedStat.size > 200 * 1024 * 1024) throw new Error('File is larger than 200 MB');
  const buf = await fsp.readFile(file);
  if (buf.length > 200 * 1024 * 1024) throw new Error('File is larger than 200 MB');
  const { buffer, removed, kind } = core.stripMetadata(buf, file);
  if (!removed.length) throw new Error('No removable metadata was found');
  const ext = path.extname(file);
  const base = path.basename(file, ext);
  const save = await dialog.showSaveDialog(win, {
    title: 'Save cleaned copy',
    defaultPath: path.join(path.dirname(file), `${base}-clean${ext}`),
  });
  if (save.canceled || !save.filePath) return { canceled: true };
  if (path.resolve(save.filePath) === path.resolve(file))
    throw new Error('Choose a different name: PrivacyForge never overwrites the original');
  try {
    await fsp.writeFile(save.filePath, buffer, { flag: 'wx' });
  } catch (e) {
    if (e.code === 'EEXIST') throw new Error('That file already exists. Choose another name.');
    // Roll back a partial file (e.g. disk full) instead of leaving a
    // truncated copy that also blocks retrying with the same name.
    await fsp.rm(save.filePath, { force: true }).catch(() => {});
    throw e;
  }
  // Read back what was actually written and verify that, not only the
  // in-memory buffer: a short or corrupted write must not pass as clean.
  const written = await fsp.readFile(save.filePath);
  if (!written.equals(buffer)) {
    await fsp.rm(save.filePath, { force: true }).catch(() => {});
    throw new Error('The saved copy could not be verified and was removed. Try again.');
  }
  const verify = core.inspectMetadata(written, save.filePath);
  return { saved: save.filePath, removed, kind, bytesBefore: buf.length,
    bytesAfter: buffer.length,
    remaining: verify.findings.filter(f => !f.kept).map(f => f.type) };
}

/* ---------------- IPC ---------------- */
function guard(event) {
  const frame = event.senderFrame;
  if (!frame || !String(frame.url || '').startsWith('file://')) throw new Error('Blocked sender');
}
function handle(channel, fn) {
  ipcMain.handle(channel, async (event, payload) => { guard(event); return fn(payload || {}); });
}
handle('pf:audit', () => backLawTrack(() => audit()));
handle('pf:plan', ({ scanId, ids }) => makePlan(String(scanId), ids));
handle('pf:execute', ({ planId }) => backLawTrack(() => executePlan(String(planId))));
handle('pf:autostart', () => autostartList());
handle('pf:autostart-toggle', ({ file, enabled }) =>
  backLawTrack(() => autostartToggle(String(file), !!enabled)));
handle('pf:permissions', () => permissionsList());
handle('pf:settings', () => privacySettings());
handle('pf:metadata-pick', () => pickAndInspect());
handle('pf:metadata-strip', ({ token }) => backLawTrack(() => stripPicked(token)));
handle('pf:entitlement', () => core.entitlement());
handle('pf:open-home', async () => {
  const err = await shell.openPath(HOME); // resolves to an error string, never rejects
  if (err) throw new Error(err);
  return { ok: true };
});

/* Back law (2026-12-17): closing the window asks Stay / Exit first,
   with stronger wording while work is running; a confirmed exit runs
   cleanup and waits for it, leaving no zombie processes. */
let backLawBusy = 0;
function backLawTrack(fn) {
  backLawBusy++;
  return Promise.resolve().then(fn).finally(() => { backLawBusy--; });
}
const backLaw = installBackLaw({
  app, dialog, ipcMain, appName: 'PrivacyForge',
  runningDetail: 'A privacy cleanup is running. Exiting will wait for it to finish before closing.',
  // Mutation claim included: exiting mid-autostart/metadata write must
  // get the stronger warning and wait, not close over a partial write.
  getRunning: () => backLawBusy > 0 || mutationBusy,
  cleanup: async () => {
    await waitUntil(() => backLawBusy === 0, 20000);
        await killChildrenAndWait(children);
  },
});
function createWindow() {
  win = new BrowserWindow({
    width: 1180, height: 800, minWidth: 760, minHeight: 540,
    backgroundColor: '#0a0a0c', title: 'PrivacyForge',
    icon: path.join(__dirname, 'icon-512.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true,
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (['https://github.com/ARJ-CODEX', 'https://arj-apps.pages.dev', 'https://arj-donate.pages.dev'].includes(url))
      shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', e => e.preventDefault());
  backLaw.guard(win);
  win.loadFile(path.join(__dirname, 'index.html'));
  if (process.argv.includes('--smoke')) {
    win.webContents.once('did-finish-load', async () => {
      await sleep(4500);
      try {
        const probe = await win.webContents.executeJavaScript(
          `({title:document.title,
            score:document.querySelector('#scoreValue')?.textContent,
            overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth,
            views:document.querySelectorAll('.nav-item').length,
            text:(document.querySelector('#content')?.textContent||'').slice(0,200)})`);
        console.log('SMOKE ' + JSON.stringify(probe));
        const shot = await win.webContents.capturePage();
        await fsp.mkdir(path.join(__dirname, 'docs'), { recursive: true });
        await fsp.writeFile(path.join(__dirname, 'docs', 'screenshot.png'), shot.toPNG());
      } catch (e) { console.error('SMOKE-FAIL ' + e.message); }
      app.quit();
    });
  }
}
/* Fixture-gated self-test: refuses to run unless HOME contains the fixture
   marker and the caller names that exact home. Used for realistic end-to-end
   simulation against disposable data only; never touches a real home. */
async function selfTest() {
  const out = { steps: [], timings: {} };
  const step = (name, ok, detail) => out.steps.push({ name, ok: !!ok, detail: String(detail || '') });
  const marker = path.join(HOME, '.privacyforge-fixture');
  if (!fs.existsSync(marker) || process.env.PRIVACYFORGE_SELFTEST_HOME !== HOME) {
    console.log('SELFTEST-REFUSED fixture marker/home mismatch');
    app.quit(); return;
  }
  const t0 = Date.now();
  try {
    let t = Date.now();
    const a = await audit();
    out.timings.auditMs = Date.now() - t;
    out.summary = a.summary; out.score = a.score; out.engine = a.engine;
    step('audit finds recent files', a.summary.recentCount >= 50, a.summary.recentCount);
    step('audit finds trash', a.summary.trashCount >= 20, a.summary.trashCount);
    step('audit finds history lines', a.summary.historyLines >= 1000, a.summary.historyLines);
    step('audit finds thumbnails', a.summary.thumbnailFiles >= 500, a.summary.thumbnailFiles);
    step('audit finds browser cache', a.summary.browserCacheBytes > 0, a.summary.browserCacheBytes);
    step('audit finds autostart', a.summary.autostartTotal >= 3, a.summary.autostartTotal);
    step('audit finds permission issue', a.summary.permissionIssues >= 1, a.summary.permissionIssues);
    step('hostile names sanitized in items',
      a.items.every(i => !/[\u0000-\u001f]/.test(i.label)), a.items.length + ' items');

    const pick = cats => a.items.filter(i => cats.includes(i.category)).map(i => i.id);
    // Cancel journey: build a plan, never execute, data must remain.
    const cancelPlan = makePlan(a.scanId, pick(['trash']).slice(0, 3));
    step('dry-run preview lists exact paths',
      cancelPlan.preview.every(p => p.path.startsWith(HOME)), cancelPlan.count + ' actions');
    const trashDir = path.join(HOME, '.local/share/Trash/files');
    step('cancel keeps trash intact', (await fsp.readdir(trashDir)).length >= 20, '');

    // Confirmed journey: recent + trash + history + thumbnails + permissions.
    t = Date.now();
    const plan = makePlan(a.scanId, pick(['recent', 'trash', 'history', 'thumbnails', 'permissions']));
    const result = await executePlan(plan.planId);
    out.timings.cleanupMs = Date.now() - t;
    step('confirmed cleanup succeeds', result.results.every(r => r.ok),
      JSON.stringify(result.results.filter(r => !r.ok)));
    step('recent list cleared',
      core.parseXbel(await readText(path.join(HOME, '.local/share/recently-used.xbel'))).length === 0, '');
    step('trash emptied (symlink entry refused or skipped safely)',
      (await fsp.readdir(trashDir)).length <= 1, (await fsp.readdir(trashDir)).join(','));
    step('history truncated, file kept',
      (await fsp.stat(path.join(HOME, '.bash_history'))).size === 0, '');
    const sshMode = (await fsp.stat(path.join(HOME, '.ssh'))).mode & 0o777;
    step('ssh permissions tightened to 700', sshMode === 0o700, sshMode.toString(8));
    step('outside-fixture sentinel untouched',
      fs.existsSync(path.join(HOME, 'Documents', 'keep-me.txt')), '');
    step('symlink target untouched',
      fs.existsSync(path.join(HOME, 'Documents', 'secret-target.txt')), '');

    // Replay/expired plan must fail.
    let replayBlocked = false;
    try { await executePlan(plan.planId); } catch { replayBlocked = true; }
    step('plan replay blocked', replayBlocked, '');

    // Autostart toggle journey.
    const before = await autostartList();
    const target = before.find(x => x.enabled);
    await autostartToggle(target.file, false);
    const after = await autostartList();
    step('autostart disable via user override',
      after.find(x => x.file === target.file).enabled === false, target.file);
    await autostartToggle(target.file, true);
    step('autostart re-enable',
      (await autostartList()).find(x => x.file === target.file).enabled === true, '');

    // Metadata journey on fixture files.
    for (const name of ['photo.jpg', 'image.png', 'doc.docx']) {
      const file = path.join(HOME, 'Documents', name);
      const buf = await fsp.readFile(file);
      const info = core.inspectMetadata(buf, file);
      const { buffer, removed } = core.stripMetadata(buf, file);
      const cleanPath = file.replace(/(\.[^.]+)$/, '-clean$1');
      await fsp.writeFile(cleanPath, buffer, { flag: 'wx' });
      const verify = core.inspectMetadata(buffer, cleanPath);
      step(`metadata strip ${name}`,
        info.findings.length > 0 && removed.length > 0 &&
        verify.findings.filter(f => !f.kept).length === 0,
        `removed ${removed.join(',')}`);
      step(`original kept ${name}`, fs.existsSync(file), '');
    }

    // Renderer journey at small window size.
    if (win) {
      win.setSize(760, 540);
      await sleep(600);
      const probe = await win.webContents.executeJavaScript(`(async () => {
        const sleep = ms => new Promise(r => setTimeout(r, ms));
        const views = [...document.querySelectorAll('.nav-item')];
        const seen = [];
        for (const v of views) { v.click(); await sleep(450);
          seen.push(document.querySelector('#viewTitle').textContent); }
        return { seen,
          overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          title: document.title };
      })()`);
      out.renderer = probe;
      step('all views render at 760x540', probe.seen.length === 7, probe.seen.join('|'));
      step('no horizontal overflow at 760x540', !probe.overflow, '');
      const shot = await win.webContents.capturePage();
      await fsp.mkdir(path.join(__dirname, 'docs'), { recursive: true });
      await fsp.writeFile(path.join(__dirname, 'docs', 'screenshot-small.png'), shot.toPNG());
    }
  } catch (e) {
    step('selftest completed without exception', false, e.stack || e.message);
  }
  out.timings.totalMs = Date.now() - t0;
  out.memoryMB = Math.round(process.memoryUsage().rss / 1048576);
  out.childrenAlive = children.size;
  console.log('SELFTEST ' + JSON.stringify(out));
  app.quit();
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    createWindow();
    if (process.argv.includes('--selftest')) {
      win.webContents.once('did-finish-load', async () => { await sleep(2500); selfTest(); });
    }
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => { for (const c of children) killChildTree(c, 'SIGTERM'); });
}
