// Real-browser check of #22: a GamePix build paints its splash while the synchronous GamePix SDK is still loading, the
// game's own scripts still run after the SDK, and signalReady() removes the splash. A build without anything to paint
// must stay blank until the SDK has loaded, or the check proves nothing. CI job "layout-e2e"; locally:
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
const gameJs = `import { PortalBridge } from '/portal.js';
window.order.push('game: ' + localStorage.getItem('save'));
const portal = new PortalBridge();
await portal.init();
document.getElementById('root').textContent = 'Title screen';
portal.signalReady();
window.booted = true;`;
const sdkJs = `localStorage.setItem('save', 'from GamePix');
window.GamePix = { lang: () => 'en', on: {}, lifecycle: { loaded: async () => {}, loading() {} } };`;

function packed(name, gamepix) {
  const dir = path.join(scratch, name);
  mkdirSync(path.join(dir, 'dist', 'assets'), { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0' }));
  writeFileSync(path.join(dir, 'portal.config.json'), JSON.stringify({ portals: ['gamepix'], gamepix }));
  writeFileSync(path.join(dir, 'dist', 'index.html'), indexHtml);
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
