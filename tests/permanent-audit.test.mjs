import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('permanent audit: shared main-process mutation claim + trash truncated flag', () => {
  const main = read('main.js');
  assert.match(main, /async function withMutation/);
  for (const fn of ['executePlan', 'autostartToggle', 'stripPicked'])
    assert.match(main, new RegExp(fn + '\\([^)]*\\) \\{ return withMutation'));
  assert.match(main, /summary\.trashTruncated/);
  assert.match(read('app.js'), /first 400 items shown/);
});
