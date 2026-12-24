import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const core = require('../core.js');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const HOME = '/home/tester';

/* Self bug-hunt 2026-12-24: every test below pins a verified bug. */

test('xbel: unclosed bookmarks cannot freeze the parser (was quadratic)', () => {
  const hostile = '<bookmark href="file:///x">'.repeat(100000);
  const t0 = Date.now();
  assert.deepEqual(core.parseXbel(hostile), []);
  assert.ok(Date.now() - t0 < 2000, 'linear scan, not regex backtracking');
  const mixed = '<bookmark href="file:///a.txt" visited="2026-01-01"></bookmark>' +
    '<bookmark href="file:///x">'.repeat(50000);
  assert.equal(core.parseXbel(mixed).length, 1);
  // <bookmark:application> alone is not a bookmark entry.
  assert.deepEqual(core.parseXbel('<bookmark:application name="x"></bookmark>'), []);
});

test('autostart toggle: keys in other sections cannot fake success', () => {
  const wrongSection = '[Desktop Entry]\nName=X\nExec=/bin/x\n\n' +
    '[Desktop Action a]\nHidden=false\nX-GNOME-Autostart-enabled=true\n';
  const off = core.setDesktopEnabled(wrongSection, false);
  assert.equal(core.desktopEnabled(core.parseDesktopEntry(off)), false);
  assert.match(off, /\[Desktop Action a\]\nHidden=false/); // action untouched
  const noNewline = core.setDesktopEnabled('[Desktop Entry]', false);
  assert.equal(core.desktopEnabled(core.parseDesktopEntry(noNewline)), false);
  const dup = '[Desktop Entry]\nHidden=false\nHidden=true\nName=X\n';
  assert.equal(core.desktopEnabled(core.parseDesktopEntry(
    core.setDesktopEnabled(dup, true))), true);
  const crlf = '[Desktop Entry]\r\nName=X\r\nHidden=false\r\n';
  assert.equal(core.desktopEnabled(core.parseDesktopEntry(
    core.setDesktopEnabled(crlf, false))), false);
  // Long Exec is not silently truncated at 500 chars in the review list.
  const longExec = '[Desktop Entry]\nName=X\nExec=/bin/x ' + 'a'.repeat(900) + ' --tail\n';
  assert.ok(core.parseDesktopEntry(longExec).Exec.endsWith('--tail'));
});

test('permissions: world-writable home and setuid sensitive need fixes', () => {
  const home = core.permissionInfo(0o777, { sensitive: false, isDir: true });
  assert.equal(home.risk, 'high');
  assert.equal(home.needsFix, true);
  assert.equal(home.recommended, 0o755);
  assert.equal(core.permissionInfo(0o755, { sensitive: false, isDir: true }).needsFix, false);
  const ssh = core.permissionInfo(0o4700, { sensitive: true, isDir: true });
  assert.equal(ssh.needsFix, true);
  assert.notEqual(ssh.risk, 'ok');
  assert.equal(core.permissionInfo(0o700, { sensitive: true, isDir: true }).needsFix, false);
  assert.equal(core.permissionInfo(0o500, { sensitive: true, isDir: true }).needsFix, false);
});

test('delete allowlist: containers themselves are never targets', () => {
  for (const p of ['/.local/share/Trash/files', '/.local/share/Trash/info',
                   '/.cache/thumbnails', '/snap/someapp', '/.var/app/com.example.App'])
    assert.equal(core.isSafeDeleteTarget(HOME, HOME + p), false, p);
  // Real items stay allowed.
  assert.ok(core.isSafeDeleteTarget(HOME, HOME + '/.local/share/Trash/files/old.txt'));
  assert.ok(core.isSafeDeleteTarget(HOME, HOME + '/.cache/thumbnails/normal'));
  assert.ok(core.isSafeDeleteTarget(HOME, HOME + '/snap/someapp/common/.cache'));
  assert.ok(core.isSafeDeleteTarget(HOME, HOME + '/.var/app/com.example.App/cache'));
  assert.ok(core.isSafeDeleteTarget(HOME, HOME + '/.cache/mozilla'));
});

test('sanitizeLabel strips bidi spoofing characters', () => {
  const out = core.sanitizeLabel('photo\u202Egnp.exe\u2066');
  assert.ok(!/[\u202a-\u202e\u2066-\u2069]/.test(out));
});

const seg = (marker, payload) => Buffer.concat([
  Buffer.from([0xFF, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xFF]), payload]);
const SOS = Buffer.from([0xFF, 0xDA, 0, 8, 1, 1, 0, 0, 0x3F, 0, 0x11, 0xFF, 0xD9]);

test('jpeg: truncated file is invalid; APP12/JFXX are flagged and stripped', () => {
  const truncated = Buffer.concat([Buffer.from([0xFF, 0xD8]),
    seg(0xE1, Buffer.from('Exif\0\0GPS', 'latin1'))]);
  assert.equal(core.inspectMetadata(truncated, 'x.jpg').valid, false);
  assert.throws(() => core.stripMetadata(truncated, 'x.jpg'));
  const buf = Buffer.concat([Buffer.from([0xFF, 0xD8]),
    seg(0xE0, Buffer.from('JFIF\0\x01\x01', 'latin1')),
    seg(0xE0, Buffer.from('JFXX\0\x10THUMBSECRET', 'latin1')),
    seg(0xEC, Buffer.from('DuckySECRET', 'latin1')), SOS]);
  const info = core.inspectMetadata(buf, 'x.jpg');
  assert.equal(info.valid, true);
  assert.ok(info.findings.some(f => f.type === 'APP12'));
  assert.ok(info.findings.some(f => f.type === 'JFXX thumbnail'));
  const { buffer, removed } = core.stripMetadata(buf, 'x.jpg');
  assert.equal(removed.length, 2);
  assert.ok(!buffer.includes(Buffer.from('SECRET')));
  assert.ok(buffer.includes(Buffer.from('JFIF')));
  assert.equal(core.inspectMetadata(buffer, 'x.jpg').findings.length, 0);
});

function pngChunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(core.crc32(body));
  return Buffer.concat([len, body, crc]);
}
test('png: no IHDR/IDAT is not a valid image', () => {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const fake = Buffer.concat([sig,
    pngChunk('tEXt', Buffer.from('Author\0Private', 'latin1')),
    pngChunk('IEND', Buffer.alloc(0))]);
  assert.equal(core.inspectMetadata(fake, 'x.png').valid, false);
  assert.throws(() => core.stripMetadata(fake, 'x.png'));
});

test('webp: missing pad byte / no image chunk is invalid', () => {
  const chunk = (type, data, pad = true) => {
    const head = Buffer.alloc(8);
    head.write(type, 0, 'latin1'); head.writeUInt32LE(data.length, 4);
    return Buffer.concat([head, data,
      pad && data.length % 2 ? Buffer.from([0]) : Buffer.alloc(0)]);
  };
  const wrap = body => {
    const riff = Buffer.alloc(8);
    riff.write('RIFF'); riff.writeUInt32LE(body.length, 4);
    return Buffer.concat([riff, body]);
  };
  const noPad = wrap(Buffer.concat([Buffer.from('WEBP'),
    chunk('VP8 ', Buffer.from([1, 2, 3, 4])), chunk('EXIF', Buffer.from('GPS'), false)]));
  assert.equal(core.inspectMetadata(noPad, 'x.webp').valid, false);
  const noImage = wrap(Buffer.concat([Buffer.from('WEBP'),
    chunk('EXIF', Buffer.from('GPS!'))]));
  assert.equal(core.inspectMetadata(noImage, 'x.webp').valid, false);
});

function zipBuild(entries, archiveComment = '') {
  const locals = [], centrals = [];
  let offset = 0;
  for (const { localName, centralName, data, comment = '' } of entries) {
    const ln = Buffer.from(localName), cn = Buffer.from(centralName || localName);
    const cm = Buffer.from(comment);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
    local.writeUInt32LE(core.crc32(data), 14);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(ln.length, 26);
    locals.push(local, ln, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 6);
    central.writeUInt32LE(core.crc32(data), 16);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(cn.length, 28); central.writeUInt16LE(cm.length, 32);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, cn, cm]));
    offset += 30 + ln.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const commentBuf = Buffer.from(archiveComment);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(commentBuf.length, 20);
  return Buffer.concat([...locals, cd, eocd, commentBuf]);
}

test('zip: comments flagged/stripped; local/central name mismatch refused', () => {
  const buf = zipBuild([
    { localName: 'word/document.xml', data: Buffer.from('<w:document>hi</w:document>'),
      comment: 'author-note-secret' },
    { localName: 'docProps/core.xml', data: Buffer.from('<creator>Private</creator>') },
    { localName: 'docProps/thumbnail.jpeg', data: Buffer.from('THUMBSECRET') },
  ], 'archive-secret');
  const info = core.inspectMetadata(buf, 'x.docx');
  assert.ok(info.findings.some(f => f.type === 'Entry comments'));
  assert.ok(info.findings.some(f => f.type === 'Archive comment'));
  assert.ok(info.findings.some(f => f.type === 'docProps/thumbnail.jpeg'));
  const { buffer } = core.stripMetadata(buf, 'x.docx');
  for (const secret of ['author-note-secret', 'archive-secret', 'Private', 'THUMBSECRET'])
    assert.ok(!buffer.includes(Buffer.from(secret)), secret);
  assert.ok(buffer.includes(Buffer.from('hi')));
  assert.equal(core.inspectMetadata(buffer, 'x.docx').findings.length, 0);

  const mismatch = zipBuild([
    { localName: 'docProps/core.xml', centralName: 'innocent.xml',
      data: Buffer.from('<creator>SECRET</creator>') },
    { localName: 'docProps/app.xml', data: Buffer.from('<Company>X</Company>') },
  ]);
  assert.throws(() => core.stripMetadata(mismatch, 'x.docx'), /name mismatch/);
});

test('main: plan dedupe/cap, chunked sizes, orphan kill, honest results', () => {
  const main = read('main.js');
  assert.match(main, /new Set\(ids\.map\(String\)\)/); // duplicate ids deduped
  assert.match(main, /uniqueIds\.length > 1000/);
  assert.match(main, /i \+= 500/); // dirSizes chunks past scanner cap
  assert.match(main, /Number\.isFinite\(row\.bytes\)/); // NaN-proof rows
  assert.match(main, /watchChildExit\(child, code => \{\s*\n?\s*killChildTree\(child, 'SIGKILL'\)/);
  assert.match(main, /skippedLinks/); // delete-children honest about symlinks
  assert.match(main, /O_NOFOLLOW/); // swap-to-symlink race closed
  assert.match(main, /privacyforge-\$\{crypto\.randomBytes/); // atomic autostart temp
  assert.match(main, /Autostart change could not be verified/);
  assert.match(main, /could not be verified and was removed/); // metadata rollback
  assert.match(main, /getRunning: \(\) => backLawBusy > 0 \|\| mutationBusy/);
  assert.match(main, /auditInFlight/); // concurrent audits deduped
  assert.match(main, /const err = await shell\.openPath\(HOME\)/); // no false success
});

test('renderer: audit joins instead of racing; selection survives refresh', () => {
  const app = read('app.js');
  assert.match(app, /if \(auditPromise\) return auditPromise/);
  assert.match(app, /keepKeys/);
  assert.match(read('style.css'), /#drawer\{[^}]*overflow-y:auto/);
  assert.match(read('back-law.js'), /senderFrame/); // exit-state sender guard
});

test('repo hygiene: lockfile version synced, ignore rules, scanner build', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.ok(pkg.scripts['build:scanner'].includes('cargo build'));
  const ignore = read('.gitignore');
  for (const entry of ['release/', '.build-tmp/', '__pycache__/'])
    assert.ok(ignore.includes(entry), entry);
  assert.match(read('CONTRIBUTING.md'), /build:scanner/);
});
