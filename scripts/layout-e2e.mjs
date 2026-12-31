// Real-browser check of bin/layout-page*.mjs (excluded from unit coverage: it needs a DOM). Runs every in-page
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
  installCanvasTextProbe,
  readCanvasLabels,
  readCanvasTextSizes,
  readWorldBoxes,
  readWorldShare,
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

  // Opt-in checks (#30): each part of the fixture alone, with its option off and on.
  const optCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const op = await optCtx.newPage();
  await op.addInitScript(installCanvasLabelProbe);
  await op.addInitScript(installCanvasTextProbe);
  await op.goto(url, { waitUntil: 'networkidle' });
  const audit = async (part, opts) => {
    await op.evaluate((id) => {
      for (const el of document.body.children) el.style.display = el.id === id ? 'block' : 'none';
      window.scrollTo(0, 0);
    }, part);
    const list = await auditPage(op, opts);
    const ids = (check) => [...new Set(list.filter((v) => v.check === check).flatMap((v) => [...v.selector.matchAll(/data-(?:id|action)="([^"]+)"/g)].map((m) => m[1])))].sort();
    return { list, ids };
  };

  assert.deepEqual((await audit('words')).list, [], 'split words are opt-in');
  let part = await audit('words', { splitWords: true });
  assert.deepEqual(part.ids('word-broken'), ['word-hyphens', 'word-split']);
  assert.deepEqual(part.ids('cjk-broken'), ['cjk-label', 'cjk-split']);
  assert.deepEqual((await audit('words', { splitWords: true, labelSel: '.none' })).ids('cjk-broken'), ['cjk-split'], 'labelSel says what a label is');

  part = await audit('layers');
  assert.deepEqual(part.ids('offscreen'), ['further', 'last', 'lost'], 'by default the page does not scroll');
  assert.deepEqual(part.ids('covered'), ['behind-bar']);
  assert.deepEqual([part.ids('overlap'), part.ids('text-clipped')], [[], []]);
  part = await audit('layers', { scrollLayers: true });
  assert.deepEqual(part.ids('offscreen'), ['lost']);
  assert.deepEqual(part.ids('covered'), ['last'], 'only what no scrolling clears is covered');
  assert.deepEqual(part.ids('overlap'), ['one', 'two'], 'neighbours below the fold of a list are compared too');
  assert.deepEqual(part.ids('text-clipped'), ['before-origin']);
  assert.deepEqual(await op.evaluate(() => [scrollX, scrollY, ...[...document.querySelectorAll('#layers .list')].map((l) => l.scrollTop)]), [0, 0, 0, 0, 0], 'the audit puts every scroller back');
  await op.evaluate(() => { document.body.style.overflow = 'hidden'; });
  assert.deepEqual((await audit('layers', { scrollLayers: true })).ids('offscreen'), ['further', 'last', 'lost'], 'a locked page does not scroll');
  await op.evaluate(() => { document.body.style.overflow = ''; });

  assert.deepEqual((await audit('taps', { touch: true })).ids('tap-small'), ['bare', 'labelled']);
  part = await audit('taps', { touch: true, tapReach: true });
  assert.deepEqual(part.ids('tap-small'), ['bare', 'slop-cut', 'slop-static', 'taken']);
  assert.match(part.list.find((v) => /"taken"/.test(v.selector)).detail, /38x44 < 44 \(part of it under the hit slop of .*"taker"/);

  assert.deepEqual((await audit('fold')).list, []);
  assert.deepEqual((await audit('fold', { mustShowSel: '[data-must-show]' })).ids('below-fold'), ['cut-off']);

  assert.deepEqual((await audit('icons')).list, []);
  assert.deepEqual((await audit('icons', { iconSel: '.ico' })).ids('icon-orphan'), ['icon-alone']);

  part = await audit('frames');
  assert.deepEqual([part.ids('text-overflow'), part.ids('text-small'), part.ids('text-clipped')], [[], ['scaled-up'], ['scale-cut', 'zoom-cut']], 'a zoomed or scaled box clips where it is drawn');
  part = await audit('frames', { frameAncestors: true, scaledText: true });
  assert.deepEqual([part.ids('text-overflow'), part.ids('text-small')], [['spills'], ['scaled-down']]);

  await audit('world');
  await readCanvasTextSizes(op); // what the fixture drew on load
  await op.evaluate(() => {
    const g = document.getElementById('game').getContext('2d');
    g.font = '20px sans-serif';
    g.fillText('Day 12', 10, 400);
    g.fillText('$', 10, 440);
    g.save();
    g.scale(2, 2);
    g.fillText('Doubled', 10, 240);
    g.restore();
    g.font = '30px sans-serif';
    g.fillText('Squeezed far below its size', 10, 560, 60);
  });
  const drawnSmall = (await readCanvasTextSizes(op)).map((v) => `${v.selector} ${v.detail}`).sort();
  assert.equal(drawnSmall.length, 2, `the doubled text and the bare symbol pass: ${drawnSmall}`);
  assert.match(drawnSmall[0], /^canvas "Day #" drawn at 10\.0 px/);
  assert.match(drawnSmall[1], /^canvas "Squeezed far below its size" drawn at [23]\.\d px/);
  assert.deepEqual(await readCanvasTextSizes(op), [], 'the text probe clears after a read');
  assert.deepEqual(await readWorldShare(op, { world: '#game', hud: '#hud' }), [], 'a 220 px HUD leaves 74 %; rows a list hides and empty boxes cover nothing');
  const share = await readWorldShare(op, { world: '#game', hud: '.panel, #hud > .list', min: 0.8 });
  assert.match(share[0]?.detail ?? '', /^the world shows on 73\.\d % .*largest covers: div\.panel 23\.\d %/);
  assert.match((await readWorldShare(op, { world: '#gone', hud: '#hud' }))[0].detail, /no world canvas/);
  await optCtx.close();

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
