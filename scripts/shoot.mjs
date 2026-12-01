// Regenerates screenshots/1-board.png, 2-detail.png and 3-filtered.png.
// Builds the dashboard into dev/out-shots with main.ts, then drives a headless Chromium on file:// URLs.
// Usage: CHROME_BIN=<path-to-chrome> node scripts/shoot.mjs   (CHROME_BIN is optional; see DEFAULT_CHROME)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_CHROME = '/home/hatch/workspace/tools/browsers/chrome-headless-shell/linux-158.0.8127.88/chrome-headless-shell-linux64/chrome-headless-shell';
const chrome = process.env.CHROME_BIN ?? DEFAULT_CHROME;
const out = join(root, 'dev', 'out-shots');
const shots = join(root, 'screenshots');
const MAX_BYTES = 524288;

// 1. Build the dashboard data. On a first run screenshots/ is empty, so main.ts may stop at its screenshot
// check after the dashboard and data.js are already written; that is fine here.
const build = spawnSync(process.execPath, [join(root, 'main.ts'), '--input', join(root, 'dev', 'snapshot.json'), '--output', out], { encoding: 'utf8' });
if (!existsSync(join(out, 'data.js')) || !existsSync(join(out, 'dashboard', 'index.html'))) {
  console.error('main.ts did not produce the dashboard:', build.stderr);
  process.exit(1);
}

// 2. Pick the targets from the generated data.
const board = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8')).rows;
const first = board[0].slug;
const counts = new Map();
for (const r of board) counts.set(r.category, (counts.get(r.category) ?? 0) + 1);
let cat = '';
for (const [c, n] of [...counts].sort((a, b) => (b[1] - a[1]) || (a[0] < b[0] ? -1 : 1))) { cat = c; break; }
console.log(`rank 1: ${first}; filter category: ${cat} (${counts.get(cat)} of ${board.length} rows)`);

const page = pathToFileURL(join(out, 'dashboard', 'index.html')).href;
const targets = [
  ['1-board.png', page],
  ['2-detail.png', page + '#/p/' + encodeURIComponent(first)],
  ['3-filtered.png', page + '#/?cat=' + encodeURIComponent(cat)],
];

mkdirSync(shots, { recursive: true });

function shoot(width, height) {
  for (const [name, url] of targets) {
    const res = spawnSync(chrome, [
      '--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
      `--user-data-dir=${join(out, 'chrome-profile')}`,
      `--window-size=${width},${height}`, '--virtual-time-budget=5000',
      `--screenshot=${join(shots, name)}`, url,
    ], { encoding: 'utf8', timeout: 120000 });
    if (res.status !== 0) {
      console.error(`browser failed for ${name} (status ${res.status}, signal ${res.signal})`);
      console.error(res.stderr);
      process.exit(1);
    }
  }
}

function inspect(name) {
  const buf = readFileSync(join(shots, name));
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(sig) || buf.toString('latin1', 12, 16) !== 'IHDR') throw new Error(`${name} is not a PNG`);
  return { name, bytes: statSync(join(shots, name)).size, w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

function verify() {
  let ok = true;
  for (const [name] of targets) {
    const i = inspect(name);
    const long = Math.max(i.w, i.h), short = Math.min(i.w, i.h);
    const good = i.bytes <= MAX_BYTES && long <= 1440 && short >= 800;
    console.log(`${i.name}: ${i.bytes} bytes, ${i.w}x${i.h} ${good ? 'ok' : 'FAIL'}`);
    if (!good) ok = false;
  }
  return ok;
}

shoot(1440, 900);
let ok = verify();
if (!ok) {
  console.log('retrying at 1280x800');
  shoot(1280, 800);
  ok = verify();
}
process.exit(ok ? 0 : 1);
