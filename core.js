'use strict';
/* PrivacyForge core logic by A.R.J. Pure, testable, no I/O. */
const path = require('path');

function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let v = n, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function sanitizeLabel(s, max = 240) {
  // Control chars plus bidi/zero-width spoofing chars (a trashed file named
  // with U+202E can visually reverse its extension in the cleanup list).
  return String(s == null ? '' : s)
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .slice(0, max);
}

/* Privacy score: starts at 100, deducts for concrete findings only. */
function privacyScore(f) {
  let score = 100;
  score -= clamp((f.recentCount || 0) > 0 ? 6 + Math.min(10, (f.recentCount || 0) / 20) : 0, 0, 16);
  score -= clamp((f.trashCount || 0) > 0 ? 5 + Math.min(7, (f.trashCount || 0) / 10) : 0, 0, 12);
  score -= clamp(Math.min(10, (f.historyLines || 0) / 500), 0, 10);
  score -= clamp(Math.min(10, (f.thumbnailFiles || 0) / 500), 0, 10);
  score -= clamp((f.browserCacheBytes || 0) > 50 * 1024 * 1024 ? 8 : (f.browserCacheBytes || 0) > 0 ? 3 : 0, 0, 8);
  score -= clamp((f.autostartEnabled || 0) * 1.5, 0, 12);
  score -= clamp((f.permissionIssues || 0) * 6, 0, 24);
  if (f.rememberRecent === true) score -= 6;
  return Math.round(clamp(score, 0, 100));
}
function scoreBand(score) {
  if (score >= 85) return 'Strong';
  if (score >= 65) return 'Fair';
  if (score >= 45) return 'Exposed';
  return 'Highly exposed';
}

/* ---- recently-used.xbel (Desktop Bookmark / XBEL format) ---- */
function decodeXmlEntities(s) {
  return String(s).replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-fA-F]+);/g, (m, e) => {
    if (e === 'lt') return '<'; if (e === 'gt') return '>';
    if (e === 'quot') return '"'; if (e === 'apos') return "'"; if (e === 'amp') return '&';
    const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) && code >= 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : m;
  });
}
function parseXbel(text, cap = 2000) {
  const src = String(text || '').slice(0, 8 * 1024 * 1024);
  const entries = [];
  /* Linear scan, not a lazy regex over the whole file: a hostile or corrupt
     xbel full of unclosed <bookmark> tags made the regex backtrack
     quadratically (100k unclosed tags froze the main process for >30 s).
     Each step advances past the consumed text, and a missing close tag
     ends the scan instead of rescanning. */
  let pos = 0;
  while (entries.length < cap) {
    const start = src.indexOf('<bookmark', pos);
    if (start < 0) break;
    const after = src[start + 9];
    if (after !== ' ' && after !== '\t' && after !== '\n' && after !== '\r' && after !== '>') {
      pos = start + 9; continue;
    }
    const tagEnd = src.indexOf('>', start);
    if (tagEnd < 0) break;
    const close = src.indexOf('</bookmark>', tagEnd);
    if (close < 0) break;
    const attrs = src.slice(start + 9, tagEnd);
    const inner = src.slice(tagEnd + 1, Math.min(close, tagEnd + 1 + 64 * 1024));
    pos = close + 11;
    const href = (attrs.match(/\bhref="([^"]*)"/) || [])[1] || '';
    const visited = (attrs.match(/\bvisited="([^"]*)"/) || [])[1] || '';
    const modified = (attrs.match(/\bmodified="([^"]*)"/) || [])[1] || '';
    let filePath = decodeXmlEntities(href);
    if (filePath.startsWith('file://')) {
      try { filePath = decodeURIComponent(filePath.replace(/^file:\/\//, '')); }
      catch { filePath = filePath.replace(/^file:\/\//, ''); }
    }
    const apps = [...inner.matchAll(/<bookmark:application\b[^>]*\bname="([^"]*)"/g)]
      .map(a => sanitizeLabel(decodeXmlEntities(a[1]), 80)).slice(0, 4);
    entries.push({ href: sanitizeLabel(href, 600), path: sanitizeLabel(filePath, 600),
      visited: sanitizeLabel(visited, 40), modified: sanitizeLabel(modified, 40), apps });
  }
  return entries;
}
const EMPTY_XBEL = '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<xbel version="1.0" xmlns:bookmark="http://www.freedesktop.org/standards/desktop-bookmarks" ' +
  'xmlns:mime="http://www.freedesktop.org/standards/shared-mime-info"></xbel>\n';

/* ---- Desktop entries / autostart ---- */
function parseDesktopEntry(text) {
  const entry = {};
  let inEntry = false;
  for (const raw of String(text || '').slice(0, 256 * 1024).split('\n')) {
    const line = raw.trim();
    if (line.startsWith('[')) { inEntry = line === '[Desktop Entry]'; continue; }
    if (!inEntry || !line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    // Exec is shown so the user can judge an entry; a 500-char cap could
    // silently hide the tail of a long command. Keep up to 4000 chars.
    if (i > 0) entry[line.slice(0, i).trim()] = sanitizeLabel(line.slice(i + 1).trim(), 4000);
  }
  return entry;
}
function desktopEnabled(entry) {
  return entry.Hidden !== 'true' && entry['X-GNOME-Autostart-enabled'] !== 'false';
}
function setDesktopEnabled(text, enabled) {
  /* Section-aware: the old whole-file regex replaced the first Hidden= /
     X-GNOME-Autostart-enabled= anywhere, so keys that only existed inside
     a [Desktop Action ...] section were edited there and the toggle
     silently did nothing while reporting success. It also failed when
     [Desktop Entry] had no trailing newline. Only keys inside the
     [Desktop Entry] section count; duplicates there are collapsed so the
     parser (last key wins) cannot disagree with the written value. */
  const wanted = new Map([
    ['Hidden', enabled ? 'false' : 'true'],
    ['X-GNOME-Autostart-enabled', enabled ? 'true' : 'false'],
  ]);
  const lines = String(text).split('\n');
  const out = [];
  let inEntry = false, sawEntry = false;
  const written = new Set();
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      if (inEntry) { // leaving the entry section: flush missing keys first
        for (const [k, v] of wanted) if (!written.has(k)) { out.push(`${k}=${v}`); written.add(k); }
      }
      inEntry = line === '[Desktop Entry]';
      if (inEntry) sawEntry = true;
      out.push(raw);
      continue;
    }
    if (inEntry) {
      const i = line.indexOf('=');
      const key = i > 0 ? line.slice(0, i).trim() : '';
      if (wanted.has(key)) {
        if (!written.has(key)) { out.push(`${key}=${wanted.get(key)}`); written.add(key); }
        continue; // drop duplicates inside the entry section
      }
    }
    out.push(raw);
  }
  if (!sawEntry) {
    return '[Desktop Entry]\n' +
      [...wanted].map(([k, v]) => `${k}=${v}`).join('\n') + '\n' + out.join('\n');
  }
  if (inEntry) {
    for (const [k, v] of wanted) if (!written.has(k)) out.push(`${k}=${v}`);
  }
  return out.join('\n');
}
const AUTOSTART_FILE_RE = /^[A-Za-z0-9._-]+\.desktop$/;
function validateAutostartFile(file) {
  return typeof file === 'string' && file.length <= 200 && AUTOSTART_FILE_RE.test(file) && !file.includes('..');
}

/* ---- Permissions ---- */
function permissionInfo(mode, opts = {}) {
  const m = mode & 0o7777;
  const octal = m.toString(8).padStart(3, '0');
  const flags = [];
  if (m & 0o002) flags.push('world-writable');
  if (m & 0o020) flags.push('group-writable');
  if (opts.sensitive && (m & 0o077)) flags.push('readable or writable by others');
  if (opts.sensitive && !(m & 0o077)) { /* good */ }
  if (m & 0o4000) flags.push('setuid');
  if (m & 0o2000) flags.push('setgid');
  let risk = 'ok';
  if ((m & 0o002) || (m & 0o4000)) risk = 'high';
  else if ((opts.sensitive && (m & 0o077)) || (m & 0o2000)) risk = 'medium';
  else if (m & 0o020) risk = 'low';
  /* A world-writable home folder (the one non-sensitive target) previously
     got recommended=null/needsFix=false, so it never became a cleanup item
     and never counted as a permission issue despite risk 'high'. Setuid/
     setgid on a sensitive location likewise never needed a fix. */
  const recommended = opts.sensitive ? (opts.isDir ? 0o700 : 0o600)
    : (m & 0o002) ? (opts.isDir ? 0o755 : 0o644) : null;
  const needsFix = recommended != null &&
    ((m & 0o077) !== 0 && opts.sensitive || (m & 0o002) !== 0 || (m & 0o6000) !== 0) &&
    (m & 0o7777) !== recommended;
  return { octal, flags, risk, recommended, needsFix };
}
function modeString(mode, isDir) {
  const m = mode & 0o777;
  const bits = 'rwxrwxrwx';
  let out = isDir ? 'd' : '-';
  for (let i = 0; i < 9; i++) out += (m & (1 << (8 - i))) ? bits[i] : '-';
  return out;
}

/* ---- Allowlist safety for destructive targets ---- */
function traceRoots(home) {
  return [
    path.join(home, '.cache'),
    path.join(home, '.local', 'share', 'Trash'),
    path.join(home, '.local', 'share', 'recently-used.xbel'),
    path.join(home, '.local', 'share', 'fish'),
    path.join(home, 'snap'),
    path.join(home, '.var', 'app'),
  ];
}
const HISTORY_FILES = ['.bash_history', '.zsh_history', '.python_history',
  '.node_repl_history', '.lesshst', '.viminfo', '.mysql_history', '.psql_history',
  '.sqlite_history', '.irb_history'];
function isHistoryFile(home, target) {
  if (typeof target !== 'string') return false;
  const resolved = path.resolve(target);
  if (HISTORY_FILES.some(f => resolved === path.join(path.resolve(home), f))) return true;
  return resolved === path.join(path.resolve(home), '.local', 'share', 'fish', 'fish_history');
}
/* A delete target must sit strictly inside an allowlisted root, never be the
   root itself, home, or a top-level cache/app container that would remove
   more than the preview showed. Callers also refuse symlinks via lstat. */
function isSafeDeleteTarget(home, target) {
  if (typeof home !== 'string' || typeof target !== 'string' || !path.isAbsolute(target)) return false;
  const resolved = path.resolve(target);
  const homeResolved = path.resolve(home);
  if (resolved === homeResolved || resolved === '/' || !resolved.startsWith(homeResolved + path.sep)) return false;
  const forbiddenExact = [
    path.join(homeResolved, '.cache'),
    path.join(homeResolved, '.cache', 'thumbnails'),
    path.join(homeResolved, '.local', 'share', 'Trash'),
    // The trash containers themselves: deleting Trash/files would remove
    // every trashed item, far more than any single previewed item.
    path.join(homeResolved, '.local', 'share', 'Trash', 'files'),
    path.join(homeResolved, '.local', 'share', 'Trash', 'info'),
    path.join(homeResolved, 'snap'),
    path.join(homeResolved, '.var', 'app'),
    path.join(homeResolved, '.local', 'share', 'fish'),
  ];
  if (forbiddenExact.includes(resolved)) return false;
  // A whole snap/flatpak app container is not a cache folder.
  for (const base of [path.join(homeResolved, 'snap'),
                      path.join(homeResolved, '.var', 'app')]) {
    if (resolved.startsWith(base + path.sep) &&
        !resolved.slice(base.length + 1).includes(path.sep)) return false;
  }
  if (isHistoryFile(homeResolved, resolved)) return false; // histories are truncated, not deleted
  return traceRoots(homeResolved).some(root => {
    const r = path.resolve(root);
    return resolved.startsWith(r + path.sep) || resolved === r && r.endsWith('recently-used.xbel');
  });
}
function isSensitivePath(home, target) {
  if (typeof target !== 'string') return false;
  const resolved = path.resolve(target);
  const h = path.resolve(home);
  const list = ['.ssh', '.gnupg', '.aws', '.config', '.netrc', '.local/share/keyrings']
    .map(p => path.join(h, p));
  return list.includes(resolved);
}

/* ---- CRC32 (PNG / ZIP verification) ---- */
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/* ---- Metadata: JPEG ---- */
/* APP1 EXIF/XMP, APP13 IPTC, APP12 (Ducky/Picture Info), COM comments and
   JFXX extension thumbnails are metadata. APP2 ICC and APP14 Adobe color
   transform are kept so colors do not shift. A file that ends before any
   SOS/EOI marker is truncated, not valid: previously a header-only file
   inspected as valid and "stripped" successfully. */
function jpegSegmentAction(marker, seg) {
  if (marker === 0xE1) return 'APP1 (EXIF/XMP)';
  if (marker === 0xED) return 'APP13 (IPTC)';
  if (marker === 0xEC) return 'APP12 (Picture Info)';
  if (marker === 0xFE) return 'Comment';
  if (marker === 0xE0 && seg.subarray(0, 5).toString('latin1') === 'JFXX\0')
    return 'JFXX thumbnail';
  return null;
}
function scanJpeg(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 || buf[0] !== 0xFF || buf[1] !== 0xD8)
    return null;
  const segments = [];
  let off = 2, sawImage = false;
  while (off + 2 <= buf.length) {
    if (buf[off] !== 0xFF) return null;
    const marker = buf[off + 1];
    if (marker === 0xFF) { off += 1; continue; } // fill byte
    if (marker === 0x00) return null; // stuffed byte only inside scan data
    if (marker === 0xDA || marker === 0xD9) { sawImage = true; break; }
    if (marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) {
      segments.push({ off, total: 2, marker }); off += 2; continue; // standalone
    }
    if (off + 4 > buf.length) return null;
    const len = buf.readUInt16BE(off + 2);
    if (len < 2 || off + 2 + len > buf.length) return null;
    segments.push({ off, total: 2 + len, marker,
      seg: buf.subarray(off + 4, off + 2 + len) });
    off += 2 + len;
  }
  if (!sawImage) return null;
  return { segments, tailFrom: off };
}
function inspectJpeg(buf) {
  const scan = scanJpeg(buf);
  if (!scan) return { kind: 'jpeg', valid: false, findings: [] };
  const findings = [];
  for (const s of scan.segments) {
    const action = s.seg ? jpegSegmentAction(s.marker, s.seg) : null;
    if (action) {
      let type = action, detail = 'Embedded metadata segment';
      if (s.marker === 0xE1) {
        if (s.seg.subarray(0, 6).toString('latin1').startsWith('Exif')) { type = 'EXIF'; detail = 'Camera, time, and possibly GPS data'; }
        else if (s.seg.toString('latin1').includes('xmp')) { type = 'XMP'; detail = 'Editing history and descriptive metadata'; }
        else { type = 'APP1'; detail = 'Application metadata segment'; }
      } else if (s.marker === 0xED) { type = 'IPTC/Photoshop'; detail = 'Caption and credit metadata'; }
      else if (s.marker === 0xEC) { type = 'APP12'; detail = 'Picture-info metadata (may hold captions/dates)'; }
      else if (s.marker === 0xFE) { type = 'Comment'; detail = 'Embedded text comment'; }
      else if (s.marker === 0xE0) { type = 'JFXX thumbnail'; detail = 'Embedded thumbnail image'; }
      findings.push({ type, detail, bytes: s.total });
    } else if (s.marker === 0xE2) {
      findings.push({ type: 'ICC profile', detail: 'Color profile (kept when stripping)', bytes: s.total, kept: true });
    }
  }
  return { kind: 'jpeg', valid: true, findings };
}
function stripJpeg(buf) {
  const scan = scanJpeg(buf);
  if (!scan) throw new Error('Not a valid JPEG file');
  const parts = [buf.subarray(0, 2)];
  const removed = [];
  for (const s of scan.segments) {
    const action = s.seg ? jpegSegmentAction(s.marker, s.seg) : null;
    if (action) removed.push(action);
    else parts.push(buf.subarray(s.off, s.off + s.total));
  }
  parts.push(buf.subarray(scan.tailFrom));
  return { buffer: Buffer.concat(parts), removed };
}

/* ---- Metadata: PNG ---- */
const PNG_REMOVE = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);
function inspectPng(buf) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!Buffer.isBuffer(buf) || buf.length < 8 || !sig.every((b, i) => buf[i] === b))
    return { kind: 'png', valid: false, findings: [] };
  const findings = [];
  let off = 8, sawIend = false, sawIhdr = false, sawIdat = false, first = true;
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString('latin1');
    if (off + 12 + len > buf.length) return { kind: 'png', valid: false, findings };
    const crcStored = buf.readUInt32BE(off + 8 + len);
    if (crc32(buf.subarray(off + 4, off + 8 + len)) !== crcStored)
      return { kind: 'png', valid: false, findings, error: `CRC mismatch in ${type} chunk` };
    if (PNG_REMOVE.has(type)) {
      let detail = 'Metadata chunk';
      if (type === 'eXIf') detail = 'EXIF camera/GPS data';
      else if (type === 'tIME') detail = 'Last-modified timestamp';
      else {
        const key = buf.subarray(off + 8, off + 8 + Math.min(len, 80)).toString('latin1').split('\0')[0];
        detail = `Text metadata (${sanitizeLabel(key, 60)})`;
      }
      findings.push({ type, detail, bytes: len + 12 });
    }
    if (type === 'iCCP') findings.push({ type, detail: 'Color profile (kept when stripping)', bytes: len + 12, kept: true });
    if (first && type !== 'IHDR') return { kind: 'png', valid: false, findings };
    first = false;
    if (type === 'IHDR') sawIhdr = true;
    if (type === 'IDAT') sawIdat = true;
    off += 12 + len;
    if (type === 'IEND') { sawIend = true; break; }
  }
  // A signature + text chunk + IEND with no IHDR/IDAT is not an image;
  // it previously inspected as valid and stripped "successfully".
  return { kind: 'png', valid: sawIend && sawIhdr && sawIdat, findings };
}
function stripPng(buf) {
  const info = inspectPng(buf);
  if (!info.valid) throw new Error(info.error || 'Not a valid PNG file');
  const parts = [buf.subarray(0, 8)];
  const removed = [];
  let off = 8;
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString('latin1');
    if (PNG_REMOVE.has(type)) removed.push(type);
    else parts.push(buf.subarray(off, off + 12 + len));
    off += 12 + len;
    if (type === 'IEND') break;
  }
  return { buffer: Buffer.concat(parts), removed };
}

/* ---- Metadata: WebP ---- */
function inspectWebp(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12 ||
      buf.subarray(0, 4).toString('latin1') !== 'RIFF' ||
      buf.subarray(8, 12).toString('latin1') !== 'WEBP')
    return { kind: 'webp', valid: false, findings: [] };
  const findings = [];
  let off = 12, sawImage = false;
  while (off + 8 <= buf.length) {
    const type = buf.subarray(off, off + 4).toString('latin1');
    const len = buf.readUInt32LE(off + 4);
    // The pad byte of an odd-length chunk is part of the file; a chunk
    // whose pad is missing is truncated, not valid.
    if (off + 8 + len + (len % 2) > buf.length) return { kind: 'webp', valid: false, findings };
    if (type === 'EXIF') findings.push({ type: 'EXIF', detail: 'Camera/GPS data', bytes: len + 8 });
    if (type === 'XMP ') findings.push({ type: 'XMP', detail: 'Descriptive metadata', bytes: len + 8 });
    if (type === 'ICCP') findings.push({ type: 'ICC profile', detail: 'Color profile (kept when stripping)', bytes: len + 8, kept: true });
    if (type === 'VP8 ' || type === 'VP8L' || type === 'VP8X' || type === 'ANIM') sawImage = true;
    off += 8 + len + (len % 2);
  }
  if (off !== buf.length) return { kind: 'webp', valid: false, findings };
  return { kind: 'webp', valid: sawImage, findings };
}
function stripWebp(buf) {
  const info = inspectWebp(buf);
  if (!info.valid) throw new Error('Not a valid WebP file');
  const parts = [];
  const removed = [];
  let off = 12;
  while (off + 8 <= buf.length) {
    const type = buf.subarray(off, off + 4).toString('latin1');
    const len = buf.readUInt32LE(off + 4);
    const total = 8 + len + (len % 2);
    if (type === 'EXIF' || type === 'XMP ') removed.push(type.trim());
    else {
      const chunk = Buffer.from(buf.subarray(off, off + total));
      if (type === 'VP8X' && len >= 1) chunk[8] &= ~0x0C; // clear EXIF/XMP feature flags
      parts.push(chunk);
    }
    off += total;
  }
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), ...parts]);
  const header = Buffer.alloc(8);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(body.length, 4);
  return { buffer: Buffer.concat([header, body]), removed };
}

/* ---- Metadata: ZIP-based documents (DOCX/XLSX/PPTX/ODT/ODS/ODP/EPUB) ---- */
const ZIP_META_RE = /^(docProps\/(core|app|custom)\.xml|docProps\/thumbnail\.(jpeg|jpg|png)|meta\.xml|META-INF\/manifest\.xml\.bak)$/i;
function parseZipArchive(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) return null;
  let eocd = -1;
  const start = Math.max(0, buf.length - 22 - 65536);
  for (let i = buf.length - 22; i >= start; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const archiveCommentLen = buf.readUInt16LE(eocd + 20);
  if (eocd + 22 + archiveCommentLen > buf.length) return null;
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count > 20000 || cdOffset >= buf.length) return null;
  const entries = [];
  let off = cdOffset;
  for (let i = 0; i < count; i++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) return null;
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const name = buf.subarray(off + 46, off + 46 + nameLen).toString('utf8');
    if (off + 46 + nameLen + extraLen + commentLen > buf.length) return null;
    entries.push({
      name: sanitizeLabel(name, 400),
      rawName: name,
      commentLen,
      flags: buf.readUInt16LE(off + 8),
      method: buf.readUInt16LE(off + 10),
      crc: buf.readUInt32LE(off + 16),
      compressedSize: buf.readUInt32LE(off + 20),
      size: buf.readUInt32LE(off + 24),
      localOffset: buf.readUInt32LE(off + 42),
      central: buf.subarray(off, off + 46 + nameLen + extraLen + commentLen),
    });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return { entries, archiveCommentLen };
}
function parseZipCentral(buf) {
  const archive = parseZipArchive(buf);
  return archive ? archive.entries : null;
}
function inspectZip(buf) {
  const archive = parseZipArchive(buf);
  if (!archive) return { kind: 'zip-document', valid: false, findings: [] };
  const { entries } = archive;
  const findings = entries.filter(e => ZIP_META_RE.test(e.name))
    .map(e => ({ type: e.name, detail: 'Document properties (author, dates, application)', bytes: e.size }));
  /* Entry and archive comments can carry author notes; they were copied
     into the cleaned file unflagged, so re-inspection reported "clean"
     while the comment text remained. */
  const entryComments = entries.filter(e => e.commentLen > 0 && !ZIP_META_RE.test(e.name));
  if (entryComments.length) findings.push({ type: 'Entry comments',
    detail: `${entryComments.length} document entry comment(s)`,
    bytes: entryComments.reduce((a, e) => a + e.commentLen, 0) });
  if (archive.archiveCommentLen > 0) findings.push({ type: 'Archive comment',
    detail: 'Comment stored in the document container', bytes: archive.archiveCommentLen });
  return { kind: 'zip-document', valid: true, findings, entryCount: entries.length };
}
function stripZipMetadata(buf) {
  const archive = parseZipArchive(buf);
  if (!archive) throw new Error('Not a valid ZIP-based document');
  const { entries } = archive;
  const removed = [];
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const e of entries) {
    if (ZIP_META_RE.test(e.name)) { removed.push(e.name); continue; }
    const lo = e.localOffset;
    if (lo + 30 > buf.length || buf.readUInt32LE(lo) !== 0x04034b50)
      throw new Error('Corrupt ZIP local header');
    const nameLen = buf.readUInt16LE(lo + 26);
    const extraLen = buf.readUInt16LE(lo + 28);
    /* The central name decides removal, so a local header naming a
       metadata entry under an innocent central name would keep the
       metadata while verification (central-based) reported clean. */
    const localName = buf.subarray(lo + 30, lo + 30 + nameLen).toString('utf8');
    if (localName !== e.rawName) throw new Error('Corrupt ZIP entry name mismatch');
    let total = 30 + nameLen + extraLen + e.compressedSize;
    if (e.flags & 0x08) { // data descriptor follows the data
      const dd = lo + total;
      total += (dd + 4 <= buf.length && buf.readUInt32LE(dd) === 0x08074b50) ? 16 : 12;
    }
    if (lo + total > buf.length) throw new Error('Corrupt ZIP entry size');
    localParts.push(buf.subarray(lo, lo + total));
    // Rebuild the central record without its comment.
    const central = Buffer.from(e.central.subarray(0, e.central.length - e.commentLen));
    if (e.commentLen > 0) { central.writeUInt16LE(0, 32); removed.push('entry comment'); }
    central.writeUInt32LE(offset, 42);
    centralParts.push(central);
    offset += total;
  }
  const cdSize = centralParts.reduce((a, c) => a + c.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(centralParts.length, 8);
  eocd.writeUInt16LE(centralParts.length, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(offset, 16);
  if (archive.archiveCommentLen > 0) removed.push('archive comment');
  return { buffer: Buffer.concat([...localParts, ...centralParts, eocd]), removed };
}

/* ---- Metadata: PDF (inspect only; rewriting PDFs safely needs a full parser) ---- */
function inspectPdf(buf) {
  if (!Buffer.isBuffer(buf) || buf.subarray(0, 5).toString('latin1') !== '%PDF-')
    return { kind: 'pdf', valid: false, findings: [] };
  // Buffer.includes on ASCII needles: no latin1 copy of a up-to-200 MB file.
  const findings = [];
  for (const key of ['Author', 'Creator', 'Producer', 'Title', 'Subject', 'Keywords', 'CreationDate', 'ModDate']) {
    if (buf.includes('/' + key))
      findings.push({ type: '/' + key, detail: 'Document information entry (inspect only)', bytes: 0 });
  }
  if (buf.includes('/Metadata') || buf.includes('xmpmeta'))
    findings.push({ type: 'XMP', detail: 'Embedded XMP metadata stream (inspect only)', bytes: 0 });
  return { kind: 'pdf', valid: true, findings, strippable: false };
}

function detectKind(buf, filename) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  if (buf.length >= 2 && buf[0] === 0xFF && buf[1] === 0xD8) return 'jpeg';
  if (buf.length >= 8 && buf[0] === 137 && buf[1] === 80) return 'png';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF') return 'webp';
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) return 'zip-document';
  if (['.jpg', '.jpeg'].includes(ext)) return 'jpeg';
  if (ext === '.png') return 'png';
  if (ext === '.webp') return 'webp';
  if (ext === '.pdf') return 'pdf';
  if (['.docx', '.xlsx', '.pptx', '.odt', '.ods', '.odp', '.epub'].includes(ext)) return 'zip-document';
  return 'unknown';
}
function inspectMetadata(buf, filename) {
  const kind = detectKind(buf, filename);
  let r;
  if (kind === 'jpeg') r = inspectJpeg(buf);
  else if (kind === 'png') r = inspectPng(buf);
  else if (kind === 'webp') r = inspectWebp(buf);
  else if (kind === 'pdf') r = inspectPdf(buf);
  else if (kind === 'zip-document') r = inspectZip(buf);
  else r = { kind, valid: false, findings: [] };
  r.strippable = r.valid && kind !== 'pdf' && kind !== 'unknown' &&
    r.findings.some(f => !f.kept);
  return r;
}
function stripMetadata(buf, filename) {
  const kind = detectKind(buf, filename);
  if (kind === 'jpeg') return { ...stripJpeg(buf), kind };
  if (kind === 'png') return { ...stripPng(buf), kind };
  if (kind === 'webp') return { ...stripWebp(buf), kind };
  if (kind === 'zip-document') return { ...stripZipMetadata(buf), kind };
  if (kind === 'pdf') throw new Error('PDF metadata stripping is not offered: rewriting a PDF without a full parser can corrupt it. PrivacyForge reports what is present instead.');
  throw new Error('Unsupported file type. Supported: JPEG, PNG, WebP, and ZIP-based documents (DOCX, XLSX, PPTX, ODT, ODS, ODP, EPUB).');
}

/* ---- Pro / sponsor architecture (placeholder only, no checkout) ---- */
function entitlement() {
  return { tier: 'free', proAvailable: false,
    note: 'Pro is not sold yet. No payment or license activation is active in this build.' };
}

module.exports = { formatBytes, clamp, escapeHtml, sanitizeLabel, privacyScore, scoreBand,
  decodeXmlEntities, parseXbel, EMPTY_XBEL, parseDesktopEntry, desktopEnabled,
  setDesktopEnabled, validateAutostartFile, permissionInfo, modeString,
  traceRoots, HISTORY_FILES, isHistoryFile, isSafeDeleteTarget, isSensitivePath,
  crc32, inspectJpeg, stripJpeg, inspectPng, stripPng, inspectWebp, stripWebp,
  parseZipCentral, inspectZip, stripZipMetadata, inspectPdf, detectKind,
  inspectMetadata, stripMetadata, entitlement };
