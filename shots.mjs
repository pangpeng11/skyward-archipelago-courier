// Captures the four store screenshots from the game's own ?shot= staging in headless Chromium.
//   node shots.mjs                 -> all shots into screenshots/
//   node shots.mjs cover out/dir   -> one shot into another folder (for iteration)
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { createReadStream, readFileSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const entryRoot = fileURLToPath(new URL('.', import.meta.url));
const gameRoot = resolve(entryRoot, 'game');
const plan = JSON.parse(readFileSync(join(entryRoot, 'shots.json'), 'utf8'));
const only = process.argv[2] && process.argv[2] !== 'all' ? process.argv[2] : null;
const outDir = resolve(entryRoot, process.argv[3] ?? 'screenshots');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

function startStaticServer() {
  const server = createServer((req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = resolve(join(gameRoot, path));
    if (!file.startsWith(gameRoot + sep) && file !== gameRoot) return res.writeHead(403).end();
    try {
      statSync(file);
    } catch {
      return res.writeHead(404).end();
    }
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

function jpegSize(buffer) {
  for (let i = 2; i < buffer.length - 9;) {
    if (buffer[i] !== 0xff) { i++; continue; }
    const marker = buffer[i + 1];
    const length = buffer.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return { height: buffer.readUInt16BE(i + 5), width: buffer.readUInt16BE(i + 7) };
    i += 2 + length;
  }
  return null;
}

const server = await startStaticServer();
const port = server.address().port;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
mkdirSync(outDir, { recursive: true });
let failures = 0;
for (const shot of plan) {
  if (only && !shot.name.includes(only)) continue;
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  const started = Date.now();
  await page.goto(`http://127.0.0.1:${port}/${shot.query}`, { timeout: 180000 });
  await page.waitForFunction(() => window.__shotReady === true, null, { timeout: 240000 });
  let quality = 84, buffer;
  do {
    buffer = await page.screenshot({ type: 'jpeg', quality });
    quality -= 4;
  } while (buffer.length > 250000 && quality > 50);
  writeFileSync(join(outDir, shot.name), buffer);
  const size = jpegSize(buffer);
  console.log(`${shot.name}: ${size?.width}x${size?.height} ${buffer.length} bytes q${quality + 4} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  for (const p of problems) console.log(`  ${p}`);
  failures += problems.filter((p) => !p.startsWith('warning')).length;
  await page.close();
}
await browser.close();
server.close();
process.exitCode = failures > 0 ? 1 : 0;
