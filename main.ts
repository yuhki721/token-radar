process.umask(0o022);

import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, PLAIN_NAME } from './vendor/makefun-board.ts';
import { boardIssue, buildBoard, MODEL_VERSION, parseSnapshot } from './lib/model.ts';

const MIN_SCREENSHOTS = 3;
const here = dirname(fileURLToPath(import.meta.url));

function parseArgs(argv: string[]): { input: string; output: string } {
  let input = '/input';
  let output = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--input' && i + 1 < argv.length) input = argv[++i]!;
    else if (argv[i] === '--output' && i + 1 < argv.length) output = argv[++i]!;
  }
  return { input, output };
}

function copyPlainFiles(src: string, dst: string): string[] {
  mkdirSync(dst, { recursive: true });
  const copied: string[] = [];
  let entries;
  try { entries = readdirSync(src, { withFileTypes: true }); } catch { return copied; }
  const names = entries
    .filter((e) => e.isFile() && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const n of names) {
    copyFileSync(join(src, n), join(dst, n));
    copied.push(n);
  }
  return copied;
}

function main(): void {
  const { input, output } = parseArgs(process.argv.slice(2));
  let file = input;
  try { if (statSync(input).isDirectory()) file = join(input, 'snapshot.json'); } catch { /* reported below */ }
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    process.stderr.write(`snapshot not found: ${file}\n`);
    process.exit(2);
  }
  const snap = parseSnapshot(JSON.parse(raw));
  const rows = buildBoard(snap);
  const issue = boardIssue(rows, snap);
  if (issue !== null) {
    process.stderr.write(`board check failed: ${issue}\n`);
    process.exit(1);
  }

  mkdirSync(output, { recursive: true });
  writeFileSync(join(output, 'board.json'), JSON.stringify({ rows }) + '\n');
  const data = {
    as_of: snap.as_of,
    source: snap.source,
    floor_usd: snap.floor_usd,
    model_version: MODEL_VERSION,
    watchlist_size: snap.watchlist.length,
    board_size: rows.length,
    rows,
    watchlist: snap.watchlist,
  };
  writeFileSync(join(output, 'data.js'), 'window.RADAR=' + JSON.stringify(data) + ';\n');

  copyPlainFiles(join(here, 'dashboard'), join(output, 'dashboard'));
  const shots = copyPlainFiles(join(here, 'screenshots'), join(output, 'screenshots'));
  const good = shots.filter((n) => PLAIN_NAME.test(n));
  if (good.length < MIN_SCREENSHOTS) {
    process.stderr.write(`need at least ${MIN_SCREENSHOTS} screenshots with plain names, found ${good.length}\n`);
    process.exit(1);
  }

  const dossier = buildDossier(output, {
    text_max_bytes: 65536,
    screenshots: { max: 4, max_bytes: 524288 },
    dashboard: { max_files: 400, max_bytes: 4194304 },
  });
  writeFileSync(join(output, 'dossier.json'), dossier);
}

main();
