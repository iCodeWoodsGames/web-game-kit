// Real-browser check of #14: a game in a cross-origin frame gets keyboard focus from signalReady(), so a player's
// first keys reach it without a click. The host page and the game are served from two 127.0.0.1 ports (a public or
// route-fulfilled host cannot frame loopback in Chromium, docs/RULES.md). A frame that never calls signalReady()
// must miss the keys, or the check proves nothing. CI job "layout-e2e"; locally:
//   PLAYWRIGHT_FROM=<a game repo with playwright installed> node scripts/focus-e2e.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const from = process.env.PLAYWRIGHT_FROM ?? root;
const { chromium } = createRequire(path.join(path.resolve(from), 'package.json'))('playwright');
const portalJs = readFileSync(path.join(root, 'dist', 'portal.js'));

const gameHtml = `<!doctype html><meta charset="utf-8"><body><script type="module">
import { PortalBridge } from './portal.js';
window.keys = [];
addEventListener('keydown', (e) => window.keys.push(e.key));
const portal = new PortalBridge();
await portal.init();
if (!location.search.includes('noready')) portal.signalReady();
window.booted = true;
</script>`;

function serve(handler) {
  const server = http.createServer(handler);
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const game = await serve((req, res) => {
  const js = req.url.startsWith('/portal.js');
  res.writeHead(200, { 'Content-Type': js ? 'text/javascript' : 'text/html; charset=utf-8' });
  res.end(js ? portalJs : gameHtml);
});
const gameOrigin = `http://127.0.0.1:${game.address().port}`;
const host = await serve((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><meta charset="utf-8"><body><iframe src="${gameOrigin}/${req.url.slice(1)}" width="400" height="300"></iframe>`);
});
const hostUrl = `http://127.0.0.1:${host.address().port}/`;

const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] });
try {
  const keysAfterBoot = async (query) => {
    const page = await browser.newPage();
    await page.goto(`${hostUrl}${query}`, { waitUntil: 'load' });
    const frame = page.frames().find((f) => f.url().startsWith(gameOrigin));
    assert.ok(frame, 'game frame loaded');
    await frame.waitForFunction(() => window.booted === true, null, { timeout: 15_000 });
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('d');
    const keys = await frame.evaluate(() => window.keys);
    await page.close();
    return keys;
  };
  const ready = await keysAfterBoot('?ready');
  const control = await keysAfterBoot('?noready');
  console.log(`signalReady: ${JSON.stringify(ready)}; no signalReady: ${JSON.stringify(control)}`);
  assert.deepEqual(ready, ['ArrowRight', 'd'], 'keys reach a framed game after signalReady');
  assert.deepEqual(control, [], 'without signalReady the host page keeps the keys');
  console.log('focus-e2e: ok');
} finally {
  await browser.close();
  game.close();
  host.close();
}
