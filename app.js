'use strict';
/* PrivacyForge interface by A.R.J. Untrusted text is rendered with
   textContent only; no HTML injection surface. */
const $ = sel => document.querySelector(sel);
const content = $('#content');
const api = window.privacyForge;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}
let toastTimer = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 4200);
}

const VIEWS = [
  ['overview', 'Overview', 'Your privacy at a glance'],
  ['cleanup', 'Traces & Cleanup', 'Preview first, delete only on confirmation'],
  ['autostart', 'Autostart', 'Programs that start when you log in'],
  ['permissions', 'Permissions', 'Sensitive folders and who can read them'],
  ['metadata', 'Metadata', 'Inspect a file and save a cleaned copy'],
  ['guide', 'Guide', 'How PrivacyForge works'],
  ['pro', 'Pro', 'Free build, planned Pro architecture'],
];
let currentView = 'overview';
const viewStack = [];
let auditData = null;
let selected = new Set();
let filterText = '';
let categoryFilter = 'all';
let metadataState = null;

const nav = $('#nav');
for (const [id, label] of VIEWS) {
  const b = el('button', 'nav-item');
  b.dataset.view = id;
  b.append(el('span', 'dot'), el('span', null, label));
  b.addEventListener('click', () => navigate(id));
  nav.append(b);
}
function navigate(id, push = true) {
  if (push && id !== currentView) viewStack.push(currentView);
  currentView = id;
  const [, title, sub] = VIEWS.find(v => v[0] === id);
  $('#viewTitle').textContent = title;
  $('#viewSub').textContent = sub;
  document.querySelectorAll('.nav-item').forEach(n =>
    n.classList.toggle('active', n.dataset.view === id));
  $('#backBtn').hidden = viewStack.length === 0;
  closeDrawer();
  render();
  content.focus({ preventScroll: true });
}
$('#backBtn').addEventListener('click', () => {
  const prev = viewStack.pop();
  if (prev) navigate(prev, false);
});
function closeDrawer() {
  $('#drawer').classList.remove('open');
  $('#scrim').hidden = true;
  $('#menuBtn').setAttribute('aria-expanded', 'false');
}
$('#menuBtn').addEventListener('click', () => {
  const open = $('#drawer').classList.toggle('open');
  $('#scrim').hidden = !open;
  $('#menuBtn').setAttribute('aria-expanded', String(open));
});
$('#scrim').addEventListener('click', closeDrawer);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeDrawer(); closeModal(); }
});
const reduceMotion = $('#reduceMotion');
if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  reduceMotion.checked = true;
  document.body.classList.add('reduced-motion');
}
reduceMotion.addEventListener('change', () =>
  document.body.classList.toggle('reduced-motion', reduceMotion.checked));
$('#refreshBtn').addEventListener('click', () => runAudit(true));

function loading(label) {
  content.replaceChildren();
  const row = el('div', 'loading');
  row.append(el('div', 'spinner'), el('span', null, label));
  content.append(row);
}
let auditPromise = null;
function runAudit(announce) {
  if (auditPromise) return auditPromise; // join, never race a second audit
  auditPromise = runAuditOnce(announce).finally(() => { auditPromise = null; });
  return auditPromise;
}
async function runAuditOnce(announce) {
  // Preserve the cleanup selection across a refresh (item ids change per
  // scan, so remap by category+path+label) instead of silently discarding
  // the user's unsaved selection.
  const keepKeys = new Set((auditData ? auditData.items : [])
    .filter(i => selected.has(i.id))
    .map(i => `${i.category}|${i.path || ''}|${i.label}`));
  loading('Auditing privacy traces (read-only)…');
  try {
    auditData = await api.audit();
    selected = new Set(auditData.items
      .filter(i => keepKeys.has(`${i.category}|${i.path || ''}|${i.label}`))
      .map(i => i.id));
    if (announce) toast('Audit complete. Nothing was changed.');
  } catch (e) {
    auditData = null;
    selected = new Set();
    toast('Audit failed: ' + e.message);
  }
  render();
}
function needAudit() {
  if (auditData) return false;
  const box = el('div', 'empty');
  box.append(el('p', null, 'No audit yet. The audit is read-only and changes nothing.'));
  const b = el('button', 'btn', 'Run audit');
  b.addEventListener('click', () => runAudit(false));
  box.append(b);
  content.replaceChildren(box);
  return true;
}

function card(title, bodyText) {
  const c = el('div', 'card');
  if (title) c.append(el('h3', null, title));
  if (bodyText) c.append(el('p', null, bodyText));
  return c;
}
function statCard(label, value, note, view) {
  const c = card(null, null);
  c.append(el('div', 'stat', value), el('div', 'stat-label', label));
  if (note) c.append(el('p', null, note));
  if (view) {
    const b = el('button', 'btn ghost small', 'Review');
    b.addEventListener('click', () => navigate(view));
    c.append(b);
  }
  return c;
}

function renderOverview() {
  if (needAudit()) return;
  const s = auditData.summary;
  content.replaceChildren();
  const hero = card(null, null);
  const wrap = el('div', 'score-wrap');
  const ring = el('div', 'score-ring');
  ring.style.setProperty('--p', auditData.score);
  const inner = el('div');
  inner.style.textAlign = 'center';
  const scoreValue = el('b', null, String(auditData.score));
  scoreValue.id = 'scoreValue';
  inner.append(scoreValue, el('br'), el('small', null, 'privacy score'));
  ring.append(inner);
  const text = el('div');
  text.style.flex = '1'; text.style.minWidth = '220px';
  const h = el('h2', null, `${auditData.band} — ${auditData.items.length} reviewable item(s)`);
  const p = el('p', null,
    `Audited ${new Date(auditData.scannedAt).toLocaleString()} for ${auditData.user} on ` +
    `${auditData.hostname}. Size engine: ${auditData.engine}. The audit changed nothing; ` +
    'cleanup always starts with a dry-run preview.');
  const actions = el('div', 'toolbar');
  const go = el('button', 'btn', 'Review traces & cleanup');
  go.addEventListener('click', () => navigate('cleanup'));
  const meta = el('button', 'btn ghost', 'Inspect a file');
  meta.addEventListener('click', () => navigate('metadata'));
  actions.append(go, meta);
  text.append(h, p, actions);
  wrap.append(ring, text);
  hero.append(wrap);
  content.append(hero);

  const grid = el('div', 'grid');
  grid.style.marginTop = '16px';
  grid.append(
    statCard('Recent files recorded', String(s.recentCount) + (s.recentTruncated ? '+' : ''),
      s.rememberRecent === true ? 'Desktop is set to record recent files.' :
      s.rememberRecent === false ? 'Recording is turned off.' : 'Desktop setting unavailable.', 'cleanup'),
    statCard('Trash', `${s.trashCount} item(s)`, formatBytes(s.trashBytes) +
      (s.trashTruncated ? ' in the first 400 items shown; more are waiting in the trash.' : ' waiting in the trash.'), 'cleanup'),
    statCard('History lines', String(s.historyLines) + (s.historyTruncated ? '+' : ''),
      'Shell and tool histories. Contents are never shown.' +
      (s.historyTruncated ? ' A very large history file was counted up to a cap.' : ''), 'cleanup'),
    statCard('Thumbnail previews', String(s.thumbnailFiles), formatBytes(s.thumbnailBytes) + ' of preview images.', 'cleanup'),
    statCard('Browser / app cache', formatBytes(s.browserCacheBytes),
      `${s.browserLocations} cache location(s). Profile data is not touched.`, 'cleanup'),
    statCard('Autostart enabled', `${s.autostartEnabled} of ${s.autostartTotal}`,
      'Programs that start at login.', 'autostart'),
    statCard('Permission issues', String(s.permissionIssues),
      'Sensitive locations readable by others.', 'permissions'),
  );
  content.append(grid);

  if (auditData.recentPreview.length) {
    content.append(el('h2', 'section-title', 'Recently recorded files (preview)'));
    const c = card(null, 'These paths are recorded by the desktop. Clearing the list does not delete the files.');
    const table = el('table');
    const head = el('tr');
    head.append(el('th', null, 'Path'), el('th', null, 'Visited'), el('th', null, 'Opened by'));
    table.append(head);
    for (const r of auditData.recentPreview.slice(0, 12)) {
      const tr = el('tr');
      const tdPath = el('td', 'mono', r.path);
      tr.append(tdPath, el('td', null, r.visited ? r.visited.slice(0, 10) : '—'),
        el('td', null, (r.apps || []).join(', ') || '—'));
      table.append(tr);
    }
    c.append(table);
    content.append(c);
  }
}

const CATEGORIES = [
  ['recent', 'Recent files'], ['trash', 'Trash'], ['thumbnails', 'Thumbnails'],
  ['history', 'History files'], ['browser-cache', 'Browser / app cache'],
  ['permissions', 'Permission fixes'], ['settings', 'Desktop settings'],
];
function renderCleanup() {
  if (needAudit()) return;
  content.replaceChildren();
  const intro = card('Dry run first, always',
    'Select items, review the exact preview, then confirm. Nothing is deleted by selecting. ' +
    'Only allowlisted locations in your home folder can be removed, and symbolic links are refused.');
  content.append(intro);

  const toolbar = el('div', 'toolbar');
  toolbar.style.marginTop = '16px';
  const search = document.createElement('input');
  search.type = 'search';
  search.placeholder = 'Filter by name or path';
  search.value = filterText;
  search.setAttribute('aria-label', 'Filter items');
  search.addEventListener('input', () => { filterText = search.value; renderCleanupList(); });
  const select = document.createElement('select');
  select.setAttribute('aria-label', 'Category');
  const all = el('option', null, 'All categories'); all.value = 'all'; select.append(all);
  for (const [id, label] of CATEGORIES) {
    const o = el('option', null, label); o.value = id; select.append(o);
  }
  select.value = categoryFilter;
  select.addEventListener('change', () => { categoryFilter = select.value; renderCleanupList(); });
  const spacer = el('span', 'spacer');
  const selInfo = el('span', 'pill gold', '');
  selInfo.id = 'selInfo';
  const review = el('button', 'btn', 'Review dry run');
  review.id = 'reviewBtn';
  review.addEventListener('click', reviewPlan);
  toolbar.append(search, select, spacer, selInfo, review);
  content.append(toolbar);
  const list = el('div');
  list.id = 'cleanupList';
  content.append(list);
  renderCleanupList();
}
function visibleItems() {
  const q = filterText.trim().toLowerCase();
  return auditData.items.filter(i =>
    (categoryFilter === 'all' || i.category === categoryFilter) &&
    (!q || (i.label + ' ' + (i.path || '')).toLowerCase().includes(q)));
}
function updateSelInfo() {
  const info = $('#selInfo');
  const review = $('#reviewBtn');
  if (!info || !review) return;
  const bytes = auditData.items.filter(i => selected.has(i.id))
    .reduce((a, i) => a + (i.bytes || 0), 0);
  info.textContent = `${selected.size} selected · ${formatBytes(bytes)}`;
  review.disabled = selected.size === 0;
}
function renderCleanupList() {
  const list = $('#cleanupList');
  if (!list) return;
  list.replaceChildren();
  const items = visibleItems();
  if (!items.length) {
    list.append(el('div', 'empty',
      auditData.items.length ? 'No items match this filter.' :
      'Nothing to clean. No traces were found in the audited locations.'));
  }
  for (const [catId, catLabel] of CATEGORIES) {
    const group = items.filter(i => i.category === catId);
    if (!group.length) continue;
    const title = el('h2', 'section-title', catLabel);
    title.append(el('span', 'pill', String(group.length)));
    list.append(title);
    for (const item of group) {
      const row = el('label', 'item');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = selected.has(item.id);
      cb.setAttribute('aria-label', `Select ${item.label}`);
      cb.addEventListener('change', () => {
        if (cb.checked) selected.add(item.id); else selected.delete(item.id);
        updateSelInfo();
      });
      const body = el('div', 'body');
      const label = el('div', 'label', item.label + ' ');
      label.append(el('span', 'pill ' + item.risk, item.risk + ' risk'));
      body.append(label, el('div', 'detail', item.detail));
      if (item.path) body.append(el('div', 'path', item.path));
      const meta = el('div', 'meta');
      meta.append(el('div', null, item.action),
        el('div', null, item.bytes ? formatBytes(item.bytes) : '—'),
        el('div', null, item.files ? `${item.files} file(s)/line(s)` : ''));
      row.append(cb, body, meta);
      list.append(row);
    }
  }
  updateSelInfo();
}

let modalCleanup = null;
function closeModal() {
  $('#modalRoot').replaceChildren();
  if (modalCleanup) { modalCleanup(); modalCleanup = null; }
}
function showModal(title, bodyNodes, actions) {
  closeModal();
  const back = el('div', 'modal-back');
  const modal = el('div', 'modal');
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', title);
  modal.append(el('h2', null, title));
  for (const n of bodyNodes) modal.append(n);
  const row = el('div', 'actions');
  for (const a of actions) {
    const b = el('button', 'btn ' + (a.cls || ''), a.label);
    b.addEventListener('click', a.onClick);
    row.append(b);
  }
  modal.append(row);
  back.append(modal);
  back.addEventListener('click', e => { if (e.target === back) closeModal(); });
  $('#modalRoot').append(back);
  const first = modal.querySelector('button');
  if (first) first.focus();
  return modal;
}
async function reviewPlan() {
  try {
    const plan = await api.plan(auditData.scanId, [...selected]);
    const intro = el('p', null,
      `Dry-run preview: ${plan.count} action(s), ${formatBytes(plan.bytes)}. ` +
      'Nothing has happened yet. Confirming performs exactly these actions:');
    const list = el('div', 'preview-list');
    for (const p of plan.preview) {
      const d = el('div');
      d.append(el('strong', null, `${p.action}: ${p.label}`),
        el('div', 'path', p.path),
        el('span', 'pill ' + p.risk, p.risk + ' risk'),
        el('span', null, p.bytes ? '  ' + formatBytes(p.bytes) : ''));
      list.append(d);
    }
    const warn = el('p', null,
      'Trash deletion is permanent. Close browsers and terminals first so they do not write data back.');
    showModal('Confirm cleanup', [intro, list, warn], [
      { label: 'Cancel', cls: 'ghost', onClick: closeModal },
      { label: 'Confirm and clean', cls: 'danger', onClick: async () => {
          closeModal();
          loading('Cleaning selected items…');
          try {
            const result = await api.execute(plan.planId);
            const failed = result.results.filter(r => !r.ok);
            toast(`Done. Freed about ${formatBytes(result.freed)}.` +
              (failed.length ? ` ${failed.length} item(s) failed.` : ''));
            if (failed.length) {
              showModal('Some items failed',
                failed.map(f => el('p', null, `${f.label}: ${f.error}`)),
                [{ label: 'Close', onClick: closeModal }]);
            }
          } catch (e) { toast('Cleanup failed: ' + e.message); }
          await runAudit(false);
          navigate('cleanup', false);
        } },
    ]);
  } catch (e) { toast(e.message); }
}

async function renderAutostart() {
  loading('Reading autostart entries…');
  let rows;
  try { rows = await api.autostart(); }
  catch (e) { content.replaceChildren(el('div', 'empty', 'Could not read autostart: ' + e.message)); return; }
  if (currentView !== 'autostart') return;
  content.replaceChildren();
  content.append(card('Login programs',
    'Toggling writes a user override in ~/.config/autostart. System entries are never edited. ' +
    'Check the command before trusting an entry you do not recognize.'));
  if (!rows.length) { content.append(el('div', 'empty', 'No autostart entries found.')); return; }
  const list = el('div');
  list.style.marginTop = '16px';
  for (const r of rows) {
    const row = el('div', 'item');
    const body = el('div', 'body');
    const label = el('div', 'label', r.name + ' ');
    label.append(el('span', 'pill ' + (r.enabled ? 'medium' : 'low'), r.enabled ? 'enabled' : 'disabled'),
      el('span', 'pill', r.scope));
    body.append(label);
    if (r.comment) body.append(el('div', 'detail', r.comment));
    body.append(el('div', 'path', r.exec || '(no command)'));
    const btn = el('button', 'btn ghost small', r.enabled ? 'Disable' : 'Enable');
    btn.addEventListener('click', () => {
      showModal(`${r.enabled ? 'Disable' : 'Enable'} ${r.name}?`,
        [el('p', null, `Command: ${r.exec || '(none)'}`),
         el('p', null, 'This writes a user override; the system entry is not edited.')],
        [{ label: 'Cancel', cls: 'ghost', onClick: closeModal },
         { label: r.enabled ? 'Disable' : 'Enable', onClick: async () => {
             closeModal();
             try {
               await api.autostartToggle(r.file, !r.enabled);
               toast(`${r.name} ${r.enabled ? 'disabled' : 'enabled'}.`);
               auditData = null;
               renderAutostart();
             } catch (e) { toast(e.message); }
           } }]);
    });
    row.append(body, btn);
    list.append(row);
  }
  content.append(list);
}

async function renderPermissions() {
  loading('Checking permissions…');
  let rows;
  try { rows = await api.permissions(); }
  catch (e) { content.replaceChildren(el('div', 'empty', 'Could not check permissions: ' + e.message)); return; }
  if (currentView !== 'permissions') return;
  content.replaceChildren();
  content.append(card('Who can read your sensitive folders?',
    'Sensitive folders should normally be 700 and sensitive files 600. ' +
    'Fixes are applied only through the previewed cleanup flow.'));
  const c = card(null, null);
  c.style.marginTop = '16px';
  const table = el('table');
  const head = el('tr');
  head.append(el('th', null, 'Location'), el('th', null, 'Permissions'),
    el('th', null, 'Risk'), el('th', null, 'Notes'));
  table.append(head);
  for (const r of rows) {
    const tr = el('tr');
    const loc = el('td');
    loc.append(el('div', null, r.label), el('div', 'mono', r.path));
    tr.append(loc,
      el('td', 'mono', `${r.modeString} (${r.octal})`),
      (() => { const td = el('td'); td.append(el('span', 'pill ' + r.risk, r.risk)); return td; })(),
      el('td', null, (r.flags && r.flags.length ? r.flags.join(', ') : 'Looks correct') +
        (r.needsFix ? `. Recommended ${r.recommended.toString(8)}.` : '')));
    table.append(tr);
  }
  c.append(table);
  content.append(c);
  const go = el('button', 'btn', 'Review permission fixes in cleanup');
  go.style.marginTop = '16px';
  go.addEventListener('click', async () => { if (!auditData) await runAudit(false); navigate('cleanup'); });
  content.append(go);
}

function renderMetadata() {
  content.replaceChildren();
  content.append(card('Remove embedded metadata',
    'JPEG, PNG, and WebP images and ZIP-based documents (DOCX, XLSX, PPTX, ODT, ODS, ODP, EPUB) ' +
    'can carry camera, GPS, author, and editing-history metadata. PrivacyForge inspects a file, ' +
    'then saves a cleaned copy. The original is never overwritten. PDF files are inspect-only.'));
  const toolbar = el('div', 'toolbar');
  toolbar.style.marginTop = '16px';
  const pick = el('button', 'btn', 'Choose a file');
  pick.addEventListener('click', async () => {
    try {
      const r = await api.metadataPick();
      if (r.canceled) return;
      metadataState = r;
      renderMetadata();
    } catch (e) { toast(e.message); }
  });
  toolbar.append(pick);
  content.append(toolbar);
  if (!metadataState) {
    content.append(el('div', 'empty', 'No file chosen yet. Inspection is read-only.'));
    return;
  }
  const m = metadataState;
  const c = card(m.name, `${m.path} · ${formatBytes(m.bytes)} · detected type: ${m.kind}` +
    (m.entryCount ? ` · ${m.entryCount} document entries` : ''));
  if (!m.valid) {
    c.append(el('p', null, 'This file could not be validated as its detected type. Nothing will be written.'));
  } else if (!m.findings.length) {
    c.append(el('p', null, 'No embedded metadata was found.'));
  } else {
    const table = el('table');
    const head = el('tr');
    head.append(el('th', null, 'Metadata'), el('th', null, 'Meaning'), el('th', null, 'Size'));
    table.append(head);
    for (const f of m.findings) {
      const tr = el('tr');
      tr.append(el('td', null, f.type + (f.kept ? ' (kept)' : '')),
        el('td', null, f.detail),
        el('td', null, f.bytes ? formatBytes(f.bytes) : '—'));
      table.append(tr);
    }
    c.append(table);
  }
  if (m.strippable) {
    const strip = el('button', 'btn', 'Save cleaned copy');
    strip.style.marginTop = '14px';
    strip.addEventListener('click', () => {
      showModal('Save a cleaned copy?',
        [el('p', null, 'Metadata listed above (except kept color profiles) is removed from a copy. ' +
          'The original file is not changed, and an existing file is never overwritten.')],
        [{ label: 'Cancel', cls: 'ghost', onClick: closeModal },
         { label: 'Choose location and save', onClick: async () => {
             closeModal();
             try {
               const r = await api.metadataStrip(m.token);
               if (r.canceled) return;
               toast(`Saved cleaned copy: ${r.saved}`);
               showModal('Cleaned copy saved', [
                 el('p', null, `Removed: ${r.removed.join(', ')}`),
                 el('p', null, `Size: ${formatBytes(r.bytesBefore)} → ${formatBytes(r.bytesAfter)}`),
                 el('p', null, r.remaining.length
                   ? `Still present after cleaning: ${r.remaining.join(', ')}`
                   : 'Re-inspection found no removable metadata in the copy.'),
                 el('p', 'mono', r.saved),
               ], [{ label: 'Close', onClick: closeModal }]);
             } catch (e) { toast(e.message); }
           } }]);
    });
    c.append(strip);
  } else if (m.kind === 'pdf' && m.valid) {
    c.append(el('p', null,
      'PDF stripping is not offered: rewriting a PDF without a full parser can corrupt it. ' +
      'The entries above are what the file exposes.'));
  }
  content.append(c);
}

function renderGuide() {
  content.replaceChildren();
  const c = card(null, null);
  c.classList.add('guide');
  for (const [title, paragraphs] of window.PRIVACYFORGE_GUIDE) {
    c.append(el('h2', null, title));
    for (const p of paragraphs) c.append(el('p', null, p));
  }
  content.append(c);
}
async function renderPro() {
  content.replaceChildren();
  let ent = { tier: 'free', note: '' };
  try { ent = await api.entitlement(); } catch {}
  if (currentView !== 'pro') return;
  const grid = el('div', 'grid');
  const free = card('Free (this build)',
    'Complete privacy audit, preview-first cleanup, autostart and permissions review, ' +
    'and metadata inspection and cleaning. No account, no network use, no payment details.');
  free.append(el('span', 'pill gold', 'Current tier: ' + ent.tier));
  const pro = card('Pro (planned architecture)',
    'Planned: scheduled audits, saved cleanup profiles, and multi-location reports, ' +
    'with entitlement and license-key activation designed in. ' + ent.note);
  pro.append(el('span', 'pill', 'Not sold yet'));
  const sponsor = card('Sponsoring (planned)',
    'A sponsor path, including a crypto payment gateway, is planned once the owner publishes ' +
    'payment details. This build contains no wallet address, checkout, or donation link, ' +
    'and never asks for payment information.');
  grid.append(free, pro, sponsor);
  content.append(grid);
}

function render() {
  if (currentView === 'overview') renderOverview();
  else if (currentView === 'cleanup') renderCleanup();
  else if (currentView === 'autostart') renderAutostart();
  else if (currentView === 'permissions') renderPermissions();
  else if (currentView === 'metadata') renderMetadata();
  else if (currentView === 'guide') renderGuide();
  else if (currentView === 'pro') renderPro();
}
navigate('overview', false);
runAudit(false);

/* ---------- Back law (2026-12-17) ----------
   Internal Back/navigation is immediate unless unsaved changes or a running
   operation would be lost; then a clear Keep/Discard (or Stay/Cancel)
   choice is shown. The renderer also reports dirty/running state to the
   main process, which asks Stay / Exit before the window closes. */
function backLawConfirm({ title, body, keepLabel = 'Keep editing', discardLabel = 'Discard' }) {
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.setAttribute('role', 'alertdialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', title);
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;' +
      'align-items:center;justify-content:center;padding:18px;box-sizing:border-box;' +
      'background:rgba(0,0,0,.72)';
    const card = document.createElement('div');
    card.style.cssText = 'box-sizing:border-box;width:min(440px,92vw);max-height:88vh;overflow:auto;' +
      'background:linear-gradient(160deg,#1c1a17,#0a0a0c 55%);color:#f5efe2;' +
      'border:1px solid #e8b33c;border-radius:16px;padding:22px;' +
      'box-shadow:0 18px 50px rgba(0,0,0,.65),inset 0 1px 0 rgba(255,255,255,.14);' +
      'font:15px/1.5 system-ui,sans-serif';
    const h = document.createElement('h2');
    h.textContent = title;
    h.style.cssText = 'margin:0 0 10px;font-size:19px;color:#ffd977;overflow-wrap:anywhere';
    const p = document.createElement('p');
    p.textContent = body;
    p.style.cssText = 'margin:0 0 18px;color:#e8e0cd;overflow-wrap:anywhere';
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap';
    const keep = document.createElement('button');
    keep.type = 'button'; keep.textContent = keepLabel;
    keep.style.cssText = 'min-height:44px;padding:10px 18px;border-radius:10px;cursor:pointer;' +
      'background:transparent;color:#ffd977;border:1px solid #e8b33c;font:inherit;font-weight:600';
    const discard = document.createElement('button');
    discard.type = 'button'; discard.textContent = discardLabel;
    discard.style.cssText = 'min-height:44px;padding:10px 18px;border-radius:10px;cursor:pointer;' +
      'background:linear-gradient(160deg,#ff4d55,#b3001b);color:#fff;border:1px solid #ff8a90;' +
      'font:inherit;font-weight:700;box-shadow:inset 0 1px 0 rgba(255,255,255,.35)';
    const done = value => {
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      resolve(value);
    };
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); }
    };
    document.addEventListener('keydown', onKey, true);
    keep.addEventListener('click', () => done(false));
    discard.addEventListener('click', () => done(true));
    overlay.addEventListener('click', e => { if (e.target === overlay) done(false); });
    row.append(keep, discard);
    card.append(h, p, row);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    keep.focus();
  });
}
let __backLawLastState = '';
function backLawReport(bridge, dirty, running, detail) {
  const state = { dirty: !!dirty, running: !!running, detail: detail || '' };
  const key = JSON.stringify(state);
  if (key === __backLawLastState) return;
  __backLawLastState = key;
  try {
    if (bridge && typeof bridge.reportExitState === 'function') bridge.reportExitState(state);
  } catch { /* main process also tracks running work itself */ }
}
function backLawWatch(bridge, check) {
  const tick = () => {
    try {
      const r = check() || {};
      backLawReport(bridge, r.dirty, r.running, r.detail);
    } catch { /* a transient DOM state must never break the app */ }
  };
  tick();
  setInterval(tick, 600);
}

backLawWatch(window.privacyForge, () => ({
  dirty: selected.size > 0,
  detail: selected.size > 0
    ? `${selected.size} cleanup item(s) are selected but not yet cleaned.` : '',
}));
