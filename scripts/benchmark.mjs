// Rust vs Node directory-size benchmark on a synthetic trace tree.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { execFileSync } from 'node:child_process';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-bench-'));
let files = 0;
for (let d = 0; d < 100; d++) {
  const dir = path.join(root, 'cache' + d, 'sub');
  fs.mkdirSync(dir, { recursive: true });
  for (let f = 0; f < 200; f++) { fs.writeFileSync(path.join(dir, 'f' + f + '.bin'), Buffer.alloc(1024, 65)); files++; }
}
async function nodeSize(r) {
  let bytes = 0, n = 0; const stack = [r];
  while (stack.length) {
    const dir = stack.pop();
    let entries; try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); }
    catch { try { const st = await fs.promises.lstat(dir); if (st.isFile()) { bytes += st.size; n++; } } catch {} continue; }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (e.isFile()) { bytes += (await fs.promises.lstat(full)).size; n++; }
    }
  }
  return { bytes, files: n };
}
const runs = 5;
let nodeMs = [], rustMs = [], nodeRes, rustRes;
for (let i = 0; i < runs; i++) {
  let t = performance.now(); nodeRes = await nodeSize(root); nodeMs.push(performance.now() - t);
  t = performance.now();
  rustRes = JSON.parse(execFileSync(path.join(process.cwd(), 'bin/privacyforge-scan'), ['sizes', root]).toString().trim());
  rustMs.push(performance.now() - t);
}
const med = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
console.log(JSON.stringify({ files, node: nodeRes, rust: rustRes,
  nodeMedianMs: Math.round(med(nodeMs) * 10) / 10, rustMedianMs: Math.round(med(rustMs) * 10) / 10,
  speedup: Math.round(med(nodeMs) / med(rustMs) * 10) / 10 }, null, 2));
fs.rmSync(root, { recursive: true, force: true });
