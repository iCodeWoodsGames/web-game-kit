import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  ANALYTICS_ROUTE,
  auditPage,
  checkScreenshot,
  checkWorldBoxes,
  compareWithBaseline,
  contextOptions,
  DESCRIBE_ATTRS,
  INTERACTIVE,
  LAYOUT_SIZES,
  parseShard,
  readBaseline,
  readCanvasLabels,
  readCanvasTextSizes,
  readWorldBoxes,
  readWorldShare,
  runLayoutMatrix,
  shardJobs,
  violationKey,
  writeBaseline,
} from '../bin/layout-gate.mjs';
import { collectCanvasLabels, collectLayoutViolations, diffImages, installCanvasLabelProbe } from '../bin/layout-page.mjs';
import { collectCanvasTextSizes, collectWorldShare } from '../bin/layout-page-world.mjs';
import { scratchDir, stubGlobals } from './helpers.ts';

test('the size matrix covers phone, short landscape, tablet and desktop; touch sizes get mobile contexts', () => {
  assert.deepEqual([...new Set(LAYOUT_SIZES.map((s) => s.kind))], ['phone', 'short-landscape', 'tablet', 'desktop']);
  assert.deepEqual(contextOptions(LAYOUT_SIZES[0]), { viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  assert.equal(contextOptions(LAYOUT_SIZES.find((s) => s.name === '1024x768')).isMobile, false);
  assert.equal(contextOptions(LAYOUT_SIZES.find((s) => s.name === '1280x720')).hasTouch, false);
  for (const url of ['https://cloud.umami.is/api/send', 'https://api.gameanalytics.com/v2/x/events', 'https://www.google-analytics.com/g/collect']) {
    assert.match(url, ANALYTICS_ROUTE);
  }
  assert.doesNotMatch('http://127.0.0.1:4173/assets/app.js', ANALYTICS_ROUTE);
});

test('page wrappers pass the in-page functions and their options to Playwright', async (t) => {
  const optional = { splitWords: false, labelSel: 'button, [role="button"]', scrollLayers: false, tapReach: false, frameAncestors: false, scaledText: false, mustShowSel: null, iconSel: null };
  const calls: Array<[unknown, unknown]> = [];
  const page = { evaluate: async (fn: (arg: unknown) => unknown, arg: unknown) => (calls.push([fn, arg]), fn === collectCanvasLabels || typeof fn !== 'function' ? fn(arg) : 'ran') };
  stubGlobals(t, { window: { __LAYOUT_BOXES__: () => [{ id: 'a' }], __CANVAS_LABELS__: undefined } });
  assert.equal(await auditPage(page), 'ran');
  assert.deepEqual(calls[0], [
    collectLayoutViolations,
    { touch: false, minTarget: 44, minTextPx: 12, minTextRatio: 0.0125, interactiveSel: INTERACTIVE, toastSel: null, modalSel: null, ignoreSel: null, describeAttrs: DESCRIBE_ATTRS, ...optional },
  ]);
  await auditPage(page, { touch: true, minTarget: 48, minTextPx: 0, minTextRatio: 0, interactiveSel: 'button', toastSel: '.t', modalSel: '.m', ignoreSel: '.b', describeAttrs: ['data-x'] });
  assert.deepEqual(calls[1][1], { touch: true, minTarget: 48, minTextPx: 0, minTextRatio: 0, interactiveSel: 'button', toastSel: '.t', modalSel: '.m', ignoreSel: '.b', describeAttrs: ['data-x'], ...optional });
  assert.deepEqual(await readCanvasLabels(page), []);
  assert.equal(calls[2][1], 0.85);
  await readCanvasLabels(page, { minRatio: 0.9 });
  assert.equal(calls[3][1], 0.9);
  const evalPage = { evaluate: async (fn: (arg: unknown) => unknown, arg: unknown) => fn(arg) };
  assert.deepEqual(await readWorldBoxes(evalPage), [{ id: 'a' }]);
  assert.equal(await readWorldBoxes(evalPage, 'missingHook'), null);
});

test('opt-in checks reach the page only when asked for, and the world readers pass their options on', async () => {
  const calls: Array<[unknown, any]> = [];
  const page = { evaluate: async (fn: unknown, arg: unknown) => (calls.push([fn, arg]), []) };
  const chosen = { splitWords: true, labelSel: '.pill', scrollLayers: true, tapReach: true, frameAncestors: true, scaledText: true, mustShowSel: '.next', iconSel: '.ico' };
  await auditPage(page, chosen);
  assert.deepEqual(Object.fromEntries(Object.keys(chosen).map((key) => [key, calls[0][1][key]])), chosen);
  await readCanvasTextSizes(page);
  await readCanvasTextSizes(page, { minPx: 10 });
  assert.deepEqual(calls.slice(1), [[collectCanvasTextSizes, 12], [collectCanvasTextSizes, 10]]);
  await readWorldShare(page, { hud: '#hud' });
  await readWorldShare(page, { world: '#game', hud: '.panel', min: 0.8, step: 2 });
  assert.deepEqual(calls.slice(3), [
    [collectWorldShare, { world: 'canvas', hud: '#hud', min: 0.7, step: 4 }],
    [collectWorldShare, { world: '#game', hud: '.panel', min: 0.8, step: 2 }],
  ]);
  assert.throws(() => readWorldShare(page), /needs hud/);
});

test('world boxes: overlap across groups, allowed pairs, and on-screen boxes leaving the viewport', () => {
  const found = checkWorldBoxes(
    [
      { id: 'hire-pad', x: 100, y: 100, w: 60, h: 40 },
      { id: 'order-board', x: 140, y: 120, w: 80, h: 60, onScreen: true },
      { id: 'order-board-label', x: 150, y: 125, w: 40, h: 10, group: 'board' },
      { id: 'board-card', x: 150, y: 125, w: 40, h: 10, group: 'board' },
      { id: 'crate', x: 380, y: 10, w: 30, h: 30, onScreen: true },
      { id: 'touching', x: 160, y: 100, w: 10, h: 10 },
      { id: 'empty', x: 0, y: 0, w: 0, h: 10 },
      null,
    ],
    { width: 390, height: 844, allow: [['order-board-label', 'order-board']] },
  );
  assert.deepEqual(
    found.map((v) => `${v.check} ${v.selector}`),
    [
      'world-offscreen world crate',
      'world-overlap world hire-pad ⨯ order-board',
      'world-overlap world hire-pad ⨯ order-board-label',
      'world-overlap world board-card ⨯ hire-pad',
      'world-overlap world board-card ⨯ order-board',
    ],
  );
  assert.match(found[0].detail, /\[380,10 30x30\] outside 390x844/);
  assert.equal(found[1].detail, 'overlap 20x20 px');
  assert.deepEqual(checkWorldBoxes(undefined as never, { width: 1, height: 1 }), []);
  assert.deepEqual(checkWorldBoxes([{ id: 'edge', x: -1, y: -1, w: 2, h: 2, onScreen: true }], { width: 1, height: 1 }), []);
});

test('the baseline ratchet fails new violations, lists fixed ones and only rewrites what this shard covered', () => {
  const v = (screen: string, size = '360x640') => ({ size, lang: 'ru', save: 'late', screen, check: 'tap-small', selector: 'button' });
  assert.equal(violationKey(v('hud')), '360x640|ru|late|hud|tap-small|button');
  const known = [violationKey(v('hud')), violationKey(v('settings')), violationKey(v('hud', '1280x720'))];
  const covered = (k: string) => k.startsWith('360x640|');
  const { fresh, stale, next } = compareWithBaseline([v('hud'), v('shop')], known, covered);
  assert.deepEqual(fresh, [v('shop')]);
  assert.deepEqual(stale, [violationKey(v('settings'))]);
  assert.deepEqual(next, [violationKey(v('hud', '1280x720')), violationKey(v('hud')), violationKey(v('shop'))].sort());
  assert.deepEqual(compareWithBaseline([], known).stale, known);
});

test('shards split the jobs evenly and reject malformed values', () => {
  assert.deepEqual(parseShard(), { index: 1, count: 1 });
  assert.deepEqual(parseShard('2/3'), { index: 2, count: 3 });
  for (const bad of ['0/2', '3/2', 'x', '1/0']) assert.throws(() => parseShard(bad), RangeError);
  assert.deepEqual(shardJobs([1, 2, 3, 4, 5], { index: 2, count: 2 }), [2, 4]);
});

test('baselines round-trip through a JSON file that keeps its other fields', () => {
  const file = path.join(scratchDir(), 'layout-gate', 'baseline.json');
  rmSync(path.dirname(file), { recursive: true, force: true });
  assert.deepEqual(readBaseline(file), { known: [] });
  writeBaseline(file, { about: 'shrinks only', known: ['old'] }, ['a', 'b']);
  assert.deepEqual(readBaseline(file), { about: 'shrinks only', known: ['a', 'b'] });
  assert.ok(readFileSync(file, 'utf8').endsWith('}\n'));
});

function fakeBrowser(opts: { violations?: (where: string) => unknown[]; errorOn?: string } = {}) {
  const log: string[] = [];
  const contexts: Array<Record<string, unknown>> = [];
  let state = { screen: 'none', lang: '' };
  const browser = {
    newContext: async (o: Record<string, unknown>) => {
      contexts.push(o);
      const name = `${(o.viewport as { width: number }).width}`;
      const ctx = {
        route: async (re: RegExp, handler: (r: { abort: () => void }) => void) => {
          handler({ abort: () => log.push(`${name} abort ${re.source.slice(0, 16)}`) });
        },
        newPage: async () => {
          const handlers: Array<(e: unknown) => void> = [];
          return {
            on: (_ev: string, h: (e: unknown) => void) => handlers.push(h),
            addInitScript: async (fn: { name: string }) => log.push(`${name} init ${fn.name}`),
            goto: async (url: string) => {
              log.push(`${name} goto ${url}`);
              if (opts.errorOn === name) for (const h of handlers) h(new Error('boom'));
            },
            waitForTimeout: async () => {},
            evaluate: async (fn: unknown) =>
              fn === collectLayoutViolations ? (opts.violations?.(`${name}|${state.lang}|${state.screen}`) ?? []) : [],
            screenshot: async ({ path: p }: { path: string }) => {
              log.push(`${name} shot ${path.basename(p)}`);
              if (p.includes('fail')) throw new Error('no shot');
            },
            setState: (s: Partial<typeof state>) => (state = { ...state, ...s }),
          };
        },
        close: async () => log.push(`${name} close`),
      };
      return ctx;
    },
  };
  return { browser, log, contexts };
}

test('the matrix runner walks sizes × saves × langs × screens and collects violations, gaps and page errors', async () => {
  const sizes = [LAYOUT_SIZES[0], LAYOUT_SIZES[7]];
  const { browser, log } = fakeBrowser({
    violations: (where) => (where === '360|ru|shop' ? [{ check: 'tap-small', selector: 'button', detail: 'd' }] : []),
    errorOn: '1280',
  });
  const dir = path.join(scratchDir(), 'layout-gate', 'shots');
  rmSync(dir, { recursive: true, force: true });
  type P = { setState: (s: object) => void };
  const res = await runLayoutMatrix({
    browser,
    url: 'http://127.0.0.1:1/',
    sizes,
    saves: ['early', 'late'],
    langs: ['en', 'ru'],
    screens: [
      { id: 'shop', open: async (page: P) => (page.setState({ screen: 'shop' }), true) },
      { id: 'policy', saves: ['late'], open: async () => false },
    ],
    setLang: async (page: P, lang: string) => page.setState({ lang }),
    audit: async (_page: unknown, job: { save: string; lang: string; screen: string; size: { name: string } }) =>
      job.save === 'late' && job.size.name === '1280x720' && job.lang === 'en' ? [{ check: 'label-squeezed', selector: 'canvas "x"', detail: 'd' }] : [],
    initScripts: [function fakePortal() {}],
    screenshotDir: dir,
    jobs: 2,
  });
  assert.equal(res.audited, 8);
  assert.deepEqual(res.unreachable.sort(), ['1280x720|en|late|policy', '1280x720|ru|late|policy', '360x640|en|late|policy', '360x640|ru|late|policy']);
  const keys = res.violations.map((v: Record<string, unknown>) => `${v.size}|${v.lang}|${v.save}|${v.screen}|${v.check}`).sort();
  assert.deepEqual(keys, [
    '1280x720|*|early|*|pageerror',
    '1280x720|*|late|*|pageerror',
    '1280x720|en|late|shop|label-squeezed',
    '360x640|ru|early|shop|tap-small',
    '360x640|ru|late|shop|tap-small',
  ]);
  assert.ok(res.violations.every((v: Record<string, unknown>) => v.check === 'pageerror' || String(v.screenshot).startsWith(dir)));
  assert.ok(log.includes('360 init installCanvasLabelProbe') && log.includes('360 init fakePortal'));
  assert.equal(log.filter((l) => l.endsWith('close')).length, 4);
  assert.ok(log.some((l) => l.includes('abort')));
  assert.equal(res.covered('360x640|ru|late|shop|x|y'), true);
  assert.equal(res.covered('412x915|ru|late|shop|x|y'), false);
});

test('auditOptions may depend on the job, so one frame can have its own text floor', async () => {
  const { browser } = fakeBrowser();
  const seen: Array<{ size: { name: string }; save: string }> = [];
  await runLayoutMatrix({
    browser,
    url: 'u',
    sizes: [LAYOUT_SIZES[0], LAYOUT_SIZES[7]],
    langs: ['en'],
    screens: [{ id: 'hud', open: async () => true }],
    auditOptions: (job: { size: { name: string }; save: string }) => (seen.push(job), { minTextPx: 9 }),
    jobs: 1,
  });
  assert.deepEqual(seen.map((j) => `${j.size.name} ${j.save}`), ['360x640 default', '1280x720 default']);
});

test('the matrix runner defaults: one save, one shard, no screenshots, and a context closes when a job throws', async () => {
  const { browser, contexts, log } = fakeBrowser({ violations: () => [{ check: 'overlap', selector: 's', detail: 'd' }] });
  const res = await runLayoutMatrix({ browser, url: 'u', langs: ['en'], screens: [{ id: 'hud', open: async () => true }], shard: { index: 1, count: 3 }, jobs: 0 });
  assert.equal(contexts.length, 3);
  assert.equal(res.violations.length, 3);
  assert.equal(res.violations[0].screenshot, undefined);
  assert.equal(res.violations[0].save, 'default');

  const failing = fakeBrowser();
  await assert.rejects(
    runLayoutMatrix({ browser: failing.browser, url: 'u', sizes: [LAYOUT_SIZES[0]], langs: ['en'], screens: [], prepare: async () => { throw new Error('no intro'); } }),
    /no intro/,
  );
  assert.ok(failing.log.includes('360 close'));
  assert.ok(log.length > 0);

  const shotFails = fakeBrowser({ violations: () => [{ check: 'covered', selector: 's', detail: 'd' }] });
  const dir = path.join(scratchDir(), 'layout-gate', 'fail');
  const r2 = await runLayoutMatrix({ browser: shotFails.browser, url: 'u', sizes: [LAYOUT_SIZES[0]], langs: ['en'], screens: [{ id: 'hud', open: async () => true }], screenshotDir: dir });
  assert.equal(r2.violations.length, 1);
});

test('screenshots: a missing baseline is written and fails, --update passes, a diff writes actual and diff images', async () => {
  const root = path.join(scratchDir(), 'layout-gate', 'png');
  rmSync(root, { recursive: true, force: true });
  const baseDir = path.join(root, 'base');
  const outDir = path.join(root, 'out');
  const results = [{ changed: 0 }, { changed: 0.01, diff: `data:image/png;base64,${Buffer.from('DIFF').toString('base64')}` }, { changed: 1, sizeChanged: '1x1 → 2x2' }];
  const args: unknown[] = [];
  const diffPage = { evaluate: async (fn: unknown, arg: unknown) => (args.push([fn, arg]), results.shift()) };
  const png = Buffer.from('PNG1');
  const common = { diffPage, baseDir, outDir, name: 'settings.png' };
  assert.deepEqual(await checkScreenshot({ ...common, png }), { ok: false, written: true, changed: 0 });
  assert.deepEqual(await checkScreenshot({ ...common, png, update: true }), { ok: true, written: true, changed: 0 });
  assert.deepEqual(await checkScreenshot({ ...common, png }), { ok: true, written: false, changed: 0, sizeChanged: undefined });
  assert.equal((args[0] as [unknown, { tolerance: number; a: string }])[0], diffImages);
  assert.equal((args[0] as [unknown, { tolerance: number; a: string }])[1].tolerance, 32);
  assert.equal((args[0] as [unknown, { a: string }])[1].a, `data:image/png;base64,${png.toString('base64')}`);
  const res = await checkScreenshot({ ...common, png: Buffer.from('PNG2'), tolerance: 8, maxChanged: 0.001 });
  assert.equal(res.ok, false);
  assert.equal(readFileSync(path.join(outDir, 'settings-actual.png'), 'utf8'), 'PNG2');
  assert.equal(readFileSync(path.join(outDir, 'settings-diff.png'), 'utf8'), 'DIFF');
  rmSync(outDir, { recursive: true, force: true });
  const sized = await checkScreenshot({ ...common, png: Buffer.from('PNG3') });
  assert.equal(sized.sizeChanged, '1x1 → 2x2');
  assert.ok(existsSync(path.join(outDir, 'settings-actual.png')));
  assert.ok(!existsSync(path.join(outDir, 'settings-diff.png')));
});
