// Real-browser check of #22: a GamePix build paints its splash while the synchronous GamePix SDK is still loading, the
// game's own scripts still run after the SDK, and signalReady() removes the splash. A build without anything to paint
// must stay blank until the SDK has loaded, or the check proves nothing. With the SDK blocked, the splash must not cover a
// game that never calls signalReady(), and a game's own `svg` rule must not change the ring. CI job "layout-e2e"; locally:
//   PLAYWRIGHT_FROM=<a game repo with playwright installed> [BROWSER=webkit] node scripts/splash-e2e.mjs
// Run it in WebKit too after changing the splash: Safari has its own rule for the first paint, and CI has Chromium only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { packPortals } from '../bin/pack-portals.mjs';

const SDK_DELAY_MS = 3000;
const root = path.resolve(import.meta.dirname, '..');
const engine = process.env.BROWSER ?? 'chromium';
const playwright = createRequire(path.join(path.resolve(process.env.PLAYWRIGHT_FROM ?? root), 'package.json'))('playwright');
const scratch = mkdtempSync(path.join(tmpdir(), 'splash-e2e-'));

const indexHtml = `<!doctype html><html><head><meta charset="utf-8"><title>Slow Quest</title>
<script>window.order = ['head script: ' + localStorage.getItem('save')];</script>
<script type="module" src="./assets/app.js"></script></head><body><div id="root"></div></body></html>`;
// Fate Legion's shape: no SDK, no bridge, so signalReady() is never called. Its svg rule is Sanguo Conquest Rush's.
const bareHtml = `<!doctype html><html><head><meta charset="utf-8"><title>Bare Quest</title><link rel="icon" href="./assets/icon.svg">
<style>svg { width: 1em; height: 1em; fill: currentColor; stroke: none; }</style></head>
<body><button id="fight" style="position:fixed;inset:0">Fight</button><script>window.booted = true;</script></body></html>`;
const gameJs = `import { PortalBridge } from '/portal.js';
window.order.push('game: ' + localStorage.getItem('save'));
const portal = new PortalBridge();
await portal.init();
document.getElementById('root').textContent = 'Title screen';
portal.signalReady();
window.booted = true;`;
const sdkJs = `localStorage.setItem('save', 'from GamePix');
window.GamePix = { lang: () => 'en', on: {}, lifecycle: { loaded: async () => {}, loading() {} } };`;

function packed(name, gamepix, html = indexHtml) {
  const dir = path.join(scratch, name);
  mkdirSync(path.join(dir, 'dist', 'assets'), { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0' }));
  writeFileSync(path.join(dir, 'portal.config.json'), JSON.stringify({ portals: ['gamepix'], gamepix }));
  writeFileSync(path.join(dir, 'dist', 'index.html'), html);
  writeFileSync(path.join(dir, 'dist', 'assets', 'app.js'), gameJs);
  const [{ zipPath }] = packPortals(dir);
  const site = path.join(scratch, 'site', name);
  mkdirSync(site, { recursive: true });
  execFileSync('unzip', ['-q', zipPath, '-d', site]);
}

// The kit's own files are served beside the ZIPs: unminified, they name the other SDKs, which the packer's audit rejects.
const server = http.createServer((req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://x');
    const body = readFileSync(/^\/[\w-]+\.js$/.test(pathname) ? path.join(root, 'dist', pathname) : path.join(scratch, 'site', pathname));
    res.writeHead(200, { 'Content-Type': req.url.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});

let browser;
try {
  packed('splash');
  packed('blank', { splash: false });
  packed('bare', {}, bareHtml);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  browser = await playwright[engine].launch({ headless: true, args: engine === 'chromium' ? ['--mute-audio'] : [] });

  const boot = async (name) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.route('https://integration.gamepix.com/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, SDK_DELAY_MS));
      await route.fulfill({ contentType: 'text/javascript', body: sdkJs });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/${name}/index.html`, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.booted === true, null, { timeout: 20_000 });
    await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0);
    const result = await page.evaluate(() => ({
      firstPaintMs: Math.round(performance.getEntriesByName('first-contentful-paint')[0].startTime),
      order: window.order,
      splashLeft: Boolean(document.getElementById('kit-boot-splash')),
    }));
    await context.close();
    return result;
  };
  const ringOf = (page) => page.evaluate(() => {
    const ring = document.querySelector('#kit-boot-splash svg');
    const { width, height } = ring.getBoundingClientRect();
    const { fill, stroke, strokeWidth } = getComputedStyle(ring.querySelector('path'));
    return { width, height, fill, stroke, strokeWidth };
  });
  const bare = async (sdk) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    let answer;
    const held = new Promise((resolve) => { answer = resolve; });
    await page.route('https://integration.gamepix.com/**', async (route) => {
      await held;
      if (sdk === 'blocked') await route.abort('blockedbyclient');
      else await route.fulfill({ contentType: 'text/javascript', body: '' });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/bare/index.html`, { waitUntil: 'commit' });
    await page.waitForSelector('#kit-boot-splash svg', { timeout: 10_000 });
    const ring = await ringOf(page);
    answer();
    await page.waitForFunction(() => window.booted === true, null, { timeout: 20_000 });
    const onTop = await page.evaluate(() => {
      const splash = document.getElementById('kit-boot-splash');
      if (splash) splash.style.pointerEvents = 'auto';
      return document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.id;
    });
    await context.close();
    return { ring, onTop };
  };
  for (const sdk of ['blocked', 'empty']) {
    const { ring, onTop } = await bare(sdk);
    assert.deepEqual(ring, { width: 64, height: 64, fill: 'none', stroke: 'rgb(255, 255, 255)', strokeWidth: '6px' }, "the game's svg rule leaves the ring alone");
    assert.equal(onTop, 'fight', `SDK ${sdk}: nothing covers a game that never calls signalReady()`);
  }
  const splash = await boot('splash');
  const blank = await boot('blank');
  console.log(`${engine}, SDK ${SDK_DELAY_MS} ms late: first paint ${splash.firstPaintMs} ms with the splash, ${blank.firstPaintMs} ms without`);
  assert.ok(splash.firstPaintMs < 1000, 'the splash paints while the SDK loads');
  assert.ok(blank.firstPaintMs >= SDK_DELAY_MS, 'without it the page is blank until the SDK has loaded');
  for (const { order } of [splash, blank]) {
    assert.deepEqual(order, ['head script: from GamePix', 'game: from GamePix'], 'storage is read after the SDK synced it');
  }
  assert.equal(splash.splashLeft, false, 'signalReady() removes the splash');
  console.log('splash-e2e: ok');
} finally {
  await browser?.close();
  server.close();
  rmSync(scratch, { recursive: true, force: true });
}
