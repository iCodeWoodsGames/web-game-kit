// Real-browser check of bin/layout-page.mjs (excluded from unit coverage: it needs a DOM). Runs every in-page
// function through bin/layout-gate.mjs against tests/fixtures/layout.html in headless, muted Chromium and fails
// unless each check fires where it should and nowhere else. CI job "layout-e2e"; locally:
//   PLAYWRIGHT_FROM=<a game repo with playwright installed> node scripts/layout-e2e.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  auditPage,
  checkScreenshot,
  checkWorldBoxes,
  installCanvasLabelProbe,
  readCanvasLabels,
  readWorldBoxes,
  runLayoutMatrix,
} from '../bin/layout-gate.mjs';

const root = path.resolve(import.meta.dirname, '..');
const from = process.env.PLAYWRIGHT_FROM ?? root;
const { chromium } = createRequire(path.join(path.resolve(from), 'package.json'))('playwright');
const html = readFileSync(path.join(root, 'tests', 'fixtures', 'layout.html'));
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.addInitScript(installCanvasLabelProbe);
  await page.goto(url, { waitUntil: 'networkidle' });

  const found = await auditPage(page, { touch: true, toastSel: '.toasts > *' });
  const got = found.map((v) => `${v.check} ${v.selector}`).sort();
  console.log(got.join('\n'));
  const expect = (check, re) => assert.ok(found.some((v) => v.check === check && re.test(v.selector)), `missing ${check} ${re}`);
  expect('text-clipped', /data-id="clip"/);
  expect('text-clipped', /data-id="ellipsis"/);
  expect('text-overflow', /data-action="spill"/);
  expect('offscreen', /data-action="off"/);
  expect('overlap', /data-action="a".*data-action="b"/);
  expect('overlap', /data-action="over".*data-id="hit"|data-id="hit".*data-action="over"/);
  assert.ok(!found.some((v) => /data-action="below"|data-id="cut"/.test(v.selector)), 'a control cut off by its scroller does not overlap the row below it (#26)');
  expect('covered', /data-action="under"/);
  expect('tap-small', /data-action="tiny"/);
  expect('text-small', /data-id="small"/);
  expect('text-small', /data-id="zoomed"/);
  assert.match(found.find((v) => v.check === 'text-small' && /data-id="zoomed"/.test(v.selector)).detail, /8\.00 px/, 'zoom 0.5 on 16 px text counts once');
  assert.ok(!found.some((v) => v.check === 'text-small' && !/data-id="(small|zoomed)"/.test(v.selector)), '16 px text and the 1x1 sr-only box pass the text floor');
  assert.ok(!(await auditPage(page, { minTextPx: 0, minTextRatio: 0 })).some((v) => v.check === 'text-small'), 'a zero floor switches text-small off');
  assert.ok(found.some((v) => v.check === 'covered' && /^toast "Toast"/.test(v.detail)), 'a toast under the veil is covered');
  assert.ok(!found.some((v) => /data-action="ok"/.test(v.selector)), 'the clean 48 px button must pass');
  const desktop = await auditPage(page, { touch: false });
  assert.ok(!desktop.some((v) => v.check === 'tap-small'), 'no tap-size check without touch');
  assert.ok(!desktop.some((v) => /^toast /.test(v.detail)), 'toasts are checked only when toastSel is given');

  const labels = await readCanvasLabels(page);
  assert.deepEqual(labels.map((l) => l.selector), ['canvas "A very long canvas label"']);
  assert.deepEqual(await readCanvasLabels(page), [], 'the probe clears after a read');

  const boxes = await readWorldBoxes(page);
  assert.deepEqual(checkWorldBoxes(boxes, { width: 390, height: 844 }).map((v) => v.check), ['world-overlap']);

  const diffPage = await browser.newPage();
  const baseDir = path.join(root, 'tests', '.scratch', 'layout-e2e', 'base');
  const outDir = path.join(root, 'tests', '.scratch', 'layout-e2e', 'out');
  const shotA = await page.screenshot({ clip: { x: 0, y: 0, width: 120, height: 120 } });
  await checkScreenshot({ diffPage, png: shotA, name: 'a.png', baseDir, outDir, update: true });
  assert.equal((await checkScreenshot({ diffPage, png: shotA, name: 'a.png', baseDir, outDir })).ok, true, 'same pixels pass');
  await page.evaluate(() => { document.querySelector('.ok').style.background = '#f00'; });
  const changed = await checkScreenshot({ diffPage, png: await page.screenshot({ clip: { x: 0, y: 0, width: 120, height: 120 } }), name: 'a.png', baseDir, outDir });
  assert.equal(changed.ok, false, 'a red button fails');
  assert.ok(changed.changed > 0.005 && changed.changed < 0.5, `changed share ${changed.changed}`);
  const resized = await checkScreenshot({ diffPage, png: await page.screenshot({ clip: { x: 0, y: 0, width: 60, height: 60 } }), name: 'a.png', baseDir, outDir });
  assert.equal(resized.sizeChanged, '120x120 → 60x60');
  await ctx.close();

  // iCodeWoodsGames/web-game-kit#16: a .85rem label under a 12.67 px root is 10.77 px at 920x487 (1.25 % is only 6.1 px).
  const small = await browser.newContext({ viewport: { width: 920, height: 487 }, deviceScaleFactor: 1 });
  const sp = await small.newPage();
  await sp.setContent('<html style="font-size:12.67px"><body style="margin:0"><span id="s" style="font-size:.85rem">Streak 3 days</span></body></html>');
  const tooSmall = (await auditPage(sp)).filter((v) => v.check === 'text-small');
  assert.equal(tooSmall.length, 1, JSON.stringify(tooSmall));
  assert.match(tooSmall[0].detail, /10\.77 px < 12\.00 px/);
  await sp.evaluate(() => { document.getElementById('s').style.fontSize = 'max(12px, .85rem)'; });
  assert.deepEqual((await auditPage(sp)).filter((v) => v.check === 'text-small'), [], 'max(12px, .85rem) passes');
  await sp.setViewportSize({ width: 1920, height: 1080 });
  assert.match((await auditPage(sp)).find((v) => v.check === 'text-small')?.detail ?? '', /12\.00 px < 13\.50 px/, '1.25 % of a 1080 px frame is the floor');
  await small.close();

  const matrix = await runLayoutMatrix({
    browser,
    url,
    sizes: [{ name: '390x844', width: 390, height: 844, touch: true }],
    langs: ['en'],
    screens: [{ id: 'fixture', open: async () => true }],
    audit: async (p) => readCanvasLabels(p),
    settleMs: 10,
  });
  assert.equal(matrix.audited, 1);
  assert.ok(matrix.violations.some((v) => v.check === 'label-squeezed'));
  assert.ok(matrix.violations.some((v) => v.check === 'tap-small'));
  console.log(`✅ layout-e2e: ${found.length} DOM violations as expected, text floor, canvas labels, world boxes, screenshot diff and the matrix runner all work in real Chromium`);
} finally {
  await browser.close();
  server.close();
}
