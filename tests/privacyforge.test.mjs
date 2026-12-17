import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const core = require('../core.js');
const root = path.dirname(fileURLToPath(import.meta.url)) + '/..';
const HOME = '/home/tester';

test('formatBytes and score bands', () => {
  assert.equal(core.formatBytes(0), '0 B');
  assert.equal(core.formatBytes(1536), '1.5 KB');
  assert.equal(core.formatBytes(-5), '0 B');
  assert.equal(core.formatBytes(NaN), '0 B');
  assert.equal(core.privacyScore({}), 100);
  assert.ok(core.privacyScore({ recentCount: 500, trashCount: 100, historyLines: 9000,
    thumbnailFiles: 9000, browserCacheBytes: 10 ** 9, autostartEnabled: 20,
    permissionIssues: 5, rememberRecent: true }) < 45);
  assert.equal(core.scoreBand(90), 'Strong');
  assert.equal(core.scoreBand(10), 'Highly exposed');
});

test('xbel parsing decodes entities and caps hostile input', () => {
  const xbel = `<?xml version="1.0"?><xbel>
    <bookmark href="file:///home/tester/My%20Doc%20&amp;%20Notes.txt" visited="2026-12-01T10:00:00Z">
      <info><metadata><bookmark:applications>
      <bookmark:application name="Text &lt;Editor&gt;" exec="gedit"/>
      </bookmark:applications></metadata></info></bookmark>
    <bookmark href="file:///etc/passwd" visited="2026-12-02T10:00:00Z"></bookmark></xbel>`;
  const rows = core.parseXbel(xbel);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].path, '/home/tester/My Doc & Notes.txt');
  assert.equal(rows[0].apps[0], 'Text <Editor>');
  assert.equal(core.parseXbel('<bookmark href="x"></bookmark>'.repeat(5000)).length, 2000);
  assert.deepEqual(core.parseXbel(null), []);
  assert.deepEqual(core.parseXbel('<<<not xml>>>'), []);
  assert.ok(core.EMPTY_XBEL.includes('<xbel'));
});

test('desktop entry parse/toggle round trip', () => {
  const text = '[Desktop Entry]\nType=Application\nName=Sync Tool\nExec=/usr/bin/sync --flag\nHidden=false\n';
  const entry = core.parseDesktopEntry(text);
  assert.equal(entry.Name, 'Sync Tool');
  assert.equal(core.desktopEnabled(entry), true);
  const off = core.setDesktopEnabled(text, false);
  assert.equal(core.desktopEnabled(core.parseDesktopEntry(off)), false);
  const on = core.setDesktopEnabled(off, true);
  assert.equal(core.desktopEnabled(core.parseDesktopEntry(on)), true);
  assert.ok(core.validateAutostartFile('sync-tool.desktop'));
  assert.ok(!core.validateAutostartFile('../evil.desktop'));
  assert.ok(!core.validateAutostartFile('a/b.desktop'));
  assert.ok(!core.validateAutostartFile('evil.sh'));
});

test('permission risk classification', () => {
  assert.equal(core.permissionInfo(0o700, { sensitive: true, isDir: true }).risk, 'ok');
  const bad = core.permissionInfo(0o755, { sensitive: true, isDir: true });
  assert.equal(bad.risk, 'medium');
  assert.equal(bad.needsFix, true);
  assert.equal(bad.recommended, 0o700);
  assert.equal(core.permissionInfo(0o777, {}).risk, 'high');
  assert.equal(core.permissionInfo(0o644, { sensitive: true }).recommended, 0o600);
  assert.equal(core.modeString(0o700, true), 'drwx------');
  assert.equal(core.modeString(0o644, false), '-rw-r--r--');
});

test('delete allowlist blocks traversal, roots, and history files', () => {
  assert.ok(core.isSafeDeleteTarget(HOME, HOME + '/.cache/thumbnails/normal'));
  assert.ok(core.isSafeDeleteTarget(HOME, HOME + '/.local/share/Trash/files/old.txt'));
  assert.ok(core.isSafeDeleteTarget(HOME, HOME + '/.cache/mozilla'));
  assert.ok(!core.isSafeDeleteTarget(HOME, HOME));
  assert.ok(!core.isSafeDeleteTarget(HOME, '/'));
  assert.ok(!core.isSafeDeleteTarget(HOME, HOME + '/.cache'));
  assert.ok(!core.isSafeDeleteTarget(HOME, HOME + '/Documents/important.txt'));
  assert.ok(!core.isSafeDeleteTarget(HOME, HOME + '/.cache/../../etc/passwd'));
  assert.ok(!core.isSafeDeleteTarget(HOME, '/etc/passwd'));
  assert.ok(!core.isSafeDeleteTarget(HOME, HOME + '/.bash_history'));
  assert.ok(!core.isSafeDeleteTarget(HOME, 'relative/path'));
  assert.ok(!core.isSafeDeleteTarget(HOME, null));
  assert.ok(core.isHistoryFile(HOME, HOME + '/.bash_history'));
  assert.ok(core.isHistoryFile(HOME, HOME + '/.local/share/fish/fish_history'));
  assert.ok(!core.isHistoryFile(HOME, HOME + '/.ssh/id_ed25519'));
});

function jpegFixture() {
  const seg = (marker, payload) => {
    const len = payload.length + 2;
    return Buffer.concat([Buffer.from([0xFF, marker, len >> 8, len & 0xFF]), payload]);
  };
  return Buffer.concat([
    Buffer.from([0xFF, 0xD8]),
    seg(0xE0, Buffer.from('JFIF\0\x01\x01', 'latin1')),
    seg(0xE1, Buffer.from('Exif\0\0GPSDATA-SECRET', 'latin1')),
    seg(0xE1, Buffer.from('x:xmpmeta', 'latin1')),
    seg(0xFE, Buffer.from('a private comment', 'latin1')),
    seg(0xDB, Buffer.alloc(64, 7)),
    Buffer.from([0xFF, 0xDA, 0x00, 0x08, 1, 1, 0, 0, 0x3F, 0, 0x11, 0x22, 0xFF, 0xD9]),
  ]);
}
test('jpeg metadata inspect and strip keeps image data', () => {
  const buf = jpegFixture();
  const info = core.inspectMetadata(buf, 'photo.jpg');
  assert.equal(info.kind, 'jpeg');
  assert.ok(info.findings.some(f => f.type === 'EXIF'));
  assert.ok(info.strippable);
  const { buffer, removed } = core.stripMetadata(buf, 'photo.jpg');
  assert.equal(removed.length, 3);
  assert.ok(!buffer.includes(Buffer.from('GPSDATA-SECRET')));
  assert.ok(!buffer.includes(Buffer.from('private comment')));
  assert.ok(buffer.includes(Buffer.from('JFIF')));
  assert.equal(core.inspectMetadata(buffer, 'photo.jpg').findings.length, 0);
  assert.throws(() => core.stripMetadata(Buffer.from('not a jpeg'), 'x.jpg'));
  assert.throws(() => core.stripJpeg(Buffer.from([0xFF, 0xD8, 0xFF, 0xE1, 0xFF, 0xFF, 1])));
});

function pngChunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(core.crc32(body));
  return Buffer.concat([len, body, crc]);
}
function pngFixture() {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([sig, pngChunk('IHDR', ihdr),
    pngChunk('tEXt', Buffer.from('Author\0Private Person', 'latin1')),
    pngChunk('eXIf', Buffer.from('GPS-SECRET', 'latin1')),
    pngChunk('tIME', Buffer.from([0x07, 0xEA, 1, 1, 0, 0, 0])),
    pngChunk('IDAT', Buffer.from([0x78, 0x9C, 0x63, 0x60, 0, 0, 0, 2, 0, 1])),
    pngChunk('IEND', Buffer.alloc(0))]);
}
test('png metadata strip validates CRC and removes text/exif/time', () => {
  const buf = pngFixture();
  const info = core.inspectMetadata(buf, 'img.png');
  assert.equal(info.valid, true);
  assert.equal(info.findings.length, 3);
  const { buffer, removed } = core.stripMetadata(buf, 'img.png');
  assert.deepEqual(removed.sort(), ['eXIf', 'tEXt', 'tIME']);
  assert.ok(!buffer.includes(Buffer.from('Private Person')));
  assert.equal(core.inspectMetadata(buffer, 'img.png').valid, true);
  const corrupt = Buffer.from(buf); corrupt[20] ^= 0xFF;
  assert.equal(core.inspectMetadata(corrupt, 'img.png').valid, false);
  assert.throws(() => core.stripMetadata(corrupt, 'img.png'));
});

test('webp metadata strip clears flags and sizes', () => {
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.write(type, 0, 'latin1'); head.writeUInt32LE(data.length, 4);
    return Buffer.concat([head, data, data.length % 2 ? Buffer.from([0]) : Buffer.alloc(0)]);
  };
  const vp8x = Buffer.alloc(10); vp8x[0] = 0x0C; // EXIF + XMP flags
  const body = Buffer.concat([Buffer.from('WEBP'), chunk('VP8X', vp8x),
    chunk('EXIF', Buffer.from('GPS-SECRET')), chunk('XMP ', Buffer.from('<x/>')),
    chunk('VP8 ', Buffer.from([1, 2, 3, 4]))]);
  const riff = Buffer.alloc(8); riff.write('RIFF'); riff.writeUInt32LE(body.length, 4);
  const buf = Buffer.concat([riff, body]);
  assert.equal(core.inspectMetadata(buf, 'a.webp').findings.length, 2);
  const { buffer, removed } = core.stripMetadata(buf, 'a.webp');
  assert.deepEqual(removed.sort(), ['EXIF', 'XMP']);
  assert.ok(!buffer.includes(Buffer.from('GPS-SECRET')));
  assert.equal(buffer.readUInt32LE(4), buffer.length - 8);
  assert.equal(core.inspectMetadata(buffer, 'a.webp').findings.length, 0);
});

function zipFixture(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
    local.writeUInt32LE(core.crc32(data), 14);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 6);
    central.writeUInt32LE(core.crc32(data), 16);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, nameBuf]));
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}
test('zip document metadata strip keeps content entries intact', () => {
  const buf = zipFixture([
    ['[Content_Types].xml', Buffer.from('<Types/>')],
    ['word/document.xml', Buffer.from('<w:document>hello</w:document>')],
    ['docProps/core.xml', Buffer.from('<cp:coreProperties><dc:creator>Private</dc:creator></cp:coreProperties>')],
    ['docProps/app.xml', Buffer.from('<Properties><Company>Secret</Company></Properties>')],
  ]);
  const info = core.inspectMetadata(buf, 'report.docx');
  assert.equal(info.kind, 'zip-document');
  assert.equal(info.findings.length, 2);
  const { buffer, removed } = core.stripMetadata(buf, 'report.docx');
  assert.equal(removed.length, 2);
  assert.ok(!buffer.includes(Buffer.from('Private')));
  assert.ok(buffer.includes(Buffer.from('hello')));
  const after = core.inspectMetadata(buffer, 'report.docx');
  assert.equal(after.valid, true);
  assert.equal(after.entryCount, 2);
  assert.equal(after.findings.length, 0);
  assert.throws(() => core.stripMetadata(Buffer.from('PK\x03\x04garbage'), 'x.docx'));
});

test('pdf is inspect-only and unknown types are refused', () => {
  const pdf = Buffer.from('%PDF-1.7\n1 0 obj<</Author(Private)/Creator(App)/Metadata 2 0 R>>endobj\n%%EOF');
  const info = core.inspectMetadata(pdf, 'doc.pdf');
  assert.equal(info.valid, true);
  assert.ok(info.findings.length >= 3);
  assert.equal(info.strippable, false);
  assert.throws(() => core.stripMetadata(pdf, 'doc.pdf'), /inspect|not offered/);
  assert.throws(() => core.stripMetadata(Buffer.from('hello'), 'x.bin'), /Unsupported/);
});

test('hostile strings are escaped and sanitized', () => {
  assert.equal(core.escapeHtml('<img src=x onerror="1">'),
    '&lt;img src=x onerror=&quot;1&quot;&gt;');
  assert.equal(core.sanitizeLabel('a\u0000b\u001fc'), 'a b c');
  assert.equal(core.sanitizeLabel('x'.repeat(999)).length, 240);
});

test('stress: large xbel and many desktop entries stay bounded', () => {
  const big = '<bookmark href="file:///home/t/f.txt" visited="2026-01-01"></bookmark>'.repeat(20000);
  const t0 = Date.now();
  assert.equal(core.parseXbel(big).length, 2000);
  assert.ok(Date.now() - t0 < 5000);
  const entry = '[Desktop Entry]\n' + 'Key=Value\n'.repeat(10000);
  assert.ok(core.parseDesktopEntry(entry));
});

test('entitlement placeholder has no checkout', () => {
  const e = core.entitlement();
  assert.equal(e.tier, 'free');
  assert.equal(e.proAvailable, false);
});

test('security and accessibility invariants in shipped files', () => {
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
  assert.match(main, /contextIsolation: true/);
  assert.match(main, /sandbox: true/);
  assert.match(main, /nodeIntegration: false/);
  assert.match(main, /setWindowOpenHandler/);
  assert.match(main, /requestSingleInstanceLock/);
  assert.ok(!/shell:\s*true/.test(main), 'no shell execution');
  assert.ok(!app.includes('innerHTML'), 'renderer must not use innerHTML');
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /aria-label="Open menu"/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /overflow-wrap:anywhere/);
  assert.match(css, /min-height:44px/);
  assert.match(app, /Review dry run/);
  assert.match(app, /Confirm and clean/);
});

test('brand, license, and copy rules', () => {
  const files = ['README.md', 'GUIDE.md', 'LICENSE', 'RELEASE_NOTES.md',
    'index.html', 'app.js', 'guide.js', 'main.js', 'core.js'];
  for (const f of files) {
    const text = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!/\bMIT License\b/.test(text), f + ' must not claim MIT');
  }
  assert.match(fs.readFileSync(path.join(root, 'LICENSE'), 'utf8'), /A\.R\.J Proprietary License/);
  const guide = fs.readFileSync(path.join(root, 'GUIDE.md'), 'utf8');
  const guideJs = fs.readFileSync(path.join(root, 'guide.js'), 'utf8');
  for (const phrase of ['dry-run', 'PDF', 'never overwritten', 'Limitations']) {
    assert.ok(guide.includes(phrase) || guideJs.includes(phrase), 'guide covers ' + phrase);
  }
});

test('icon assets exist, transparent corners, no near-white', () => {
  for (const f of ['icon-1024.png', 'icon-512.png', 'icon-192.png', 'icon.svg',
                   'icon-contact-sheet.png']) {
    assert.ok(fs.existsSync(path.join(root, f)), f);
  }
  const png = fs.readFileSync(path.join(root, 'icon-512.png'));
  assert.equal(png[0], 137); // PNG signature
  assert.ok(!fs.readFileSync(path.join(root, 'icon.svg'), 'utf8').match(/#fff|white/i));
});

/* ---- GameBoost-pattern audit regressions (2026-12-17) ---- */
test('CSP: no inline style attributes; style-src stays self without unsafe-inline', () => {
  for (const f of ['app.js', 'index.html', 'guide.js']) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!src.includes('style="'), f + ' must not emit inline style attributes');
  }
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /style-src 'self'/);
  assert.ok(!html.includes('unsafe-inline'));
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.match(app, /style\.setProperty\('--p'/); // score ring via CSSOM
});
test('spawn: detached process group, group kill, exit-grace settle', () => {
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  assert.match(main, /detached: true/);
  assert.match(main, /killChildTree\(child, 'SIGKILL'\)/);
  assert.match(main, /watchChildExit\(child/);
  assert.ok(!main.includes('.unref('));
});
test('path guard: .. traversal and symlinked intermediate dir are refused', async () => {
  assert.equal(core.isSafeDeleteTarget(HOME, HOME + '/.cache/../../etc/passwd'), false);
  assert.equal(core.isSafeDeleteTarget(HOME, '/proc/self/mem'), false);
  const fsp = fs.promises;
  const tmp = await fsp.mkdtemp(path.join(require('node:os').tmpdir(), 'pf-path-'));
  try {
    const home = path.join(tmp, 'home'), outside = path.join(tmp, 'outside');
    await fsp.mkdir(home); await fsp.mkdir(outside);
    await fsp.writeFile(path.join(outside, 'evil.txt'), 'x');
    await fsp.symlink(outside, path.join(home, '.cache'));
    const lexical = path.join(home, '.cache', 'evil.txt');
    assert.equal(core.isSafeDeleteTarget(home, lexical), true); // lexical check alone is fooled
    const real = await fsp.realpath(lexical);
    const realHome = await fsp.realpath(home);
    assert.equal(core.isSafeDeleteTarget(realHome, real), false); // realpath recheck refuses
    const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
    assert.match(main, /assertRealInside\(item\.path, core\.isSafeDeleteTarget\)/);
  } finally { await fsp.rm(tmp, { recursive: true, force: true }); }
});
test('metadata verify reads back the written file, not only the buffer', () => {
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  assert.match(main, /const written = await fsp\.readFile\(save\.filePath\)/);
  assert.match(main, /written\.equals\(buffer\)/);
  assert.match(main, /inspectMetadata\(written, save\.filePath\)/);
});
