// SKYWARD: Archipelago Courier — hand-in program (Node 22+, standard library only).
// Copies game/ and screenshots/ beside this file into the output directory and writes
// dossier.json with the kit's buildDossier. MAKEFUN_OUTPUT_DIR stands in for /output locally:
//   MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const entryRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps: four screenshots of at most 256 KiB, game/ within 993 entries and 48 MiB.
const scorerCaps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyDeliverables(): void {
  mkdirSync(outputDir, { recursive: true });
  // Start each run from a clean copy so two runs always write the same bytes.
  for (const part of ['game', 'screenshots']) rmSync(join(outputDir, part), { recursive: true, force: true });
  cpSync(join(entryRoot, 'game'), join(outputDir, 'game'), { recursive: true });
  mkdirSync(join(outputDir, 'screenshots'), { recursive: true });
  if (existsSync(join(entryRoot, 'screenshots'))) {
    cpSync(join(entryRoot, 'screenshots'), join(outputDir, 'screenshots'), { recursive: true });
  }
}

function describeScreenshotProblems(): string[] {
  const dir = join(outputDir, 'screenshots');
  const problems: string[] = [];
  const shots = readdirSync(dir).filter((name) => !name.startsWith('.')).sort();
  if (shots.length < 3 || shots.length > 4) problems.push(`screenshots/ holds ${shots.length} images (needs 3 or 4)`);
  for (const name of shots) {
    const bytes = lstatSync(join(dir, name)).size;
    if (bytes > 262144) problems.push(`screenshots/${name} is ${bytes} bytes (max 262144)`);
  }
  return problems;
}

copyDeliverables();
try {
  writeFileSync(join(outputDir, 'dossier.json'), buildDossier(outputDir, scorerCaps));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(['main.ts: no dossier.json written: ' + err.message, ...describeScreenshotProblems().map((p) => '  ' + p)].join('\n'));
  process.exitCode = 1;
}
