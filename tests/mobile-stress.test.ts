import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { main, runMobileStress } from '../bin/mobile-stress.mjs';
import { scratchDir, stubGlobals } from './helpers.ts';

const BIN = path.resolve(import.meta.dirname, '..', 'bin', 'mobile-stress.mjs');
const URL = 'http://127.0.0.1:4173/game?lang=en&e2e=0&testAnalytics=1#play';
const ZERO = { dom: 0, images: 0, canvases: 0, toasts: 0 };
const TOASTS = '[role="status"],[role="alert"],.toast,[data-toast]';
type Counts = typeof ZERO;
type Listener = (...args: any[]) => void;

function directory(t: TestContext) {
  const root = mkdtempSync(path.join(scratchDir(), 'stress-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  return root;
}

function harness(t: TestContext) {
  const state = {
    events: [] as string[],
    launches: [] as unknown[],
    contexts: [] as any[],
    navigations: [] as any[],
    rotations: [] as any[],
    taps: [] as any[],
    timeouts: [] as number[],
    scenarios: [] as any[],
    counts: { ...ZERO },
    faults: {} as Record<string, unknown>,
    hooks: {} as Record<string, Listener>,
    listeners: new Map<string, Listener>(),
    scripts: [] as (() => void)[],
    routes: [] as Listener[],
    response: { ok: () => true, status: () => 200 } as any,
    selector: TOASTS,
  };
  function step(name: string) {
    state.events.push(name);
    state.hooks[name]?.();
    if (Object.hasOwn(state.faults, name)) throw state.faults[name];
  }
  stubGlobals(t, {
    requestAnimationFrame: (callback: () => void) => setImmediate(callback),
    document: {
      querySelectorAll(selector: string) {
        const key = ({ '*': 'dom', img: 'images', canvas: 'canvases', [state.selector]: 'toasts' } as const)[selector];
        assert.ok(key, `unexpected selector: ${selector}`);
        return { length: state.counts[key as keyof Counts] };
      },
    },
  });
  const page = {
    on(name: string, handler: Listener) { state.listeners.set(name, handler); },
    async goto(url: string, options: unknown) {
      state.navigations.push({ url, options });
      step('goto');
      return state.response;
    },
    async setViewportSize(size: unknown) { state.rotations.push(size); step('rotate'); },
    async evaluate(fn: (arg: string) => Counts, arg: string) { step('evaluate'); return fn(arg); },
    touchscreen: { async tap(x: number, y: number) { state.taps.push([x, y]); step('tap'); } },
    scenarioProbe(profile: unknown, iteration: number) { state.scenarios.push({ profile, iteration }); },
  };
  const browser = {
    async newContext(options: unknown) {
      step('newContext');
      const context = {
        options,
        setDefaultTimeout(value: number) { state.timeouts.push(value); step('timeout'); },
        async route(pattern: string, handler: Listener) {
          assert.equal(pattern, '**/*');
          state.routes.push(handler);
          step('route');
        },
        async addInitScript(fn: () => void) { state.scripts.push(fn); step('init'); },
        async newPage() { step('newPage'); return page; },
        async close() { step('context.close'); },
      };
      state.contexts.push(context);
      return context;
    },
    async close() { step('browser.close'); },
  };
  const webkit = { async launch(options: unknown) { state.launches.push(options); step('launch'); return browser; } };
  const scenario = async (target: typeof page, { profile, iteration }: any) => {
    assert.equal(target, page);
    step('scenario');
    page.scenarioProbe(profile, iteration);
  };
  const run = (options: Record<string, unknown> = {}) => runMobileStress({ url: URL, scenario, webkit, loops: 1, taps: 2, ...options });
  return { state, webkit, scenario, run, page };
}

async function failure(promise: Promise<unknown>, pattern: RegExp) {
  let caught: any;
  await assert.rejects(promise, (error: any) => {
    assert.match(error.message, pattern);
    caught = error;
    return true;
  });
  return caught;
}

test('mobile stress defaults run three gameplay loops in both orientations for isolated Safari and WeChat profiles', async (t) => {
  const root = directory(t);
  const { run, state } = harness(t);
  const report = await run({ cwd: root, report: 'reports/stress.json', loops: undefined, taps: undefined });
  assert.equal(report.passed, true);
  assert.equal(report.loops, 3);
  assert.equal(report.taps, 100);
  assert.equal('drawing' in report, false);
  assert.equal(report.url, 'http://127.0.0.1:4173/game?lang=en&e2e=1#play');
  assert.deepEqual(report.limits, { dom: 2000, images: 100, canvases: 8, toasts: 3 });
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.failures, []);
  assert.match(report.limitations.join(' '), /does NOT replace the real Mobile Safari smoke/);
  assert.match(report.limitations.join(' '), /does NOT measure macOS dirty IOSurface VRAM/);
  assert.deepEqual(state.launches, [{ headless: true }]);
  assert.equal(state.contexts.length, 2);
  assert.equal(state.scenarios.length, 12);
  assert.equal(state.taps.length, 1200);
  assert.equal(state.events.filter((e) => e === 'context.close').length, 2);
  assert.equal(state.events.at(-1), 'browser.close');
  for (const [index, context] of state.contexts.entries()) {
    assert.deepEqual(context.options, {
      userAgent: report.profiles[index].userAgent,
      viewport: { width: 390, height: 844 }, deviceScaleFactor: 3,
      isMobile: true, hasTouch: true, serviceWorkers: 'block',
    });
    assert.match(context.options.userAgent, /iPhone.*Safari/);
    assert.equal(context.options.userAgent.includes('MicroMessenger'), index === 1);
    assert.equal(report.profiles[index].deviceScaleFactor, 3);
    assert.equal(report.profiles[index].samples.length, 613);
    assert.deepEqual(report.profiles[index].samples[0], {
      iteration: 0, orientation: 'portrait', phase: 'load', counts: ZERO,
    });
  }
  assert.deepEqual(state.scenarios.map((v) => [v.profile.name, v.profile.orientation, v.iteration]),
    ['iphone-safari', 'iphone-wechat'].flatMap((name) =>
      [1, 2, 3].flatMap((iteration) =>
        ['portrait', 'landscape'].map((orientation) => [name, orientation, iteration]))));
  assert.deepEqual(state.rotations, Array.from({ length: 6 }, () => [{ width: 390, height: 844 }, { width: 844, height: 390 }]).flat());
  for (let i = 0; i < state.taps.length; i++) {
    assert.deepEqual(state.taps[i], Math.floor(i / 100) % 2 ? [422, 195] : [195, 422]);
  }
  assert.ok(state.events.indexOf('init') < state.events.indexOf('newPage'));
  assert.ok(state.events.indexOf('route') < state.events.indexOf('goto'));
  assert.deepEqual(state.navigations, Array.from({ length: 2 }, () => ({
    url: report.url, options: { waitUntil: 'domcontentloaded' },
  })));
  assert.deepEqual(JSON.parse(readFileSync(path.join(root, 'reports/stress.json'), 'utf8')), report);
});

test('analytics routes silently block Umami (including self-hosted), GA and GameAnalytics without blocking game assets', async (t) => {
  const { state, run } = harness(t);
  await run();
  for (const url of [
    'https://cloud.umami.is/script.js', 'https://api.umami.cloud/api/send',
    'https://stats.example.test/api/send', 'https://game.test/api/send/',
    'https://game.test/js/umami.min.js', 'https://game.test/gtag/js',
    'https://game.test/vendor/gameanalytics.js', 'https://game.test/google-analytics/collect',
    'https://www.google-analytics.com/g/collect', 'https://analytics.google.com/collect',
    'https://www.googletagmanager.com/gtm.js', 'https://stats.g.doubleclick.net/g/collect',
    'https://api.gameanalytics.com/v2/init', 'https://GAMEANALYTICS.COM/script.js',
  ]) {
    const calls: unknown[] = [];
    await state.routes[0]({
      request: () => ({ url: () => url }),
      fulfill: async (options: unknown) => calls.push(options),
      continue: () => assert.fail(`analytics escaped: ${url}`),
    });
    assert.deepEqual(calls, [{ status: 204, body: '' }]);
  }
  for (const url of ['http://127.0.0.1:4173/assets/game.js', 'https://gameanalytics.com.example.test/image.png', 'data:image/png;base64,abc']) {
    let continued = false;
    await state.routes[1]({
      request: () => ({ url: () => url }),
      fulfill: () => assert.fail(`game request blocked: ${url}`),
      continue: async () => { continued = true; },
    });
    assert.equal(continued, true);
  }
});

test('the injected mute callback routes every WebAudio context through its own zero-gain sink and forces native HTML media silence', async (t) => {
  const { state, run } = harness(t);
  await run();
  const connections: any[] = [];
  class Node {
    context: any;
    constructor(context: any) { this.context = context; }
    connect(destination: unknown, ...args: unknown[]) {
      connections.push([this, destination, args]);
      return destination;
    }
  }
  class Media {
    nativeMuted = false;
    nativeVolume = 1;
    attributes: any[] = [];
    get muted() { return this.nativeMuted; }
    set muted(value: boolean) { this.nativeMuted = value; }
    get volume() { return this.nativeVolume; }
    set volume(value: number) { this.nativeVolume = value; }
    setAttribute(...args: unknown[]) { this.attributes.push(args); }
    play(...args: unknown[]) { return Promise.resolve(args); }
  }
  let observer!: () => void;
  let onPlay!: (event: any) => void;
  const autoplay = new Media();
  let media: Media[] = [];
  stubGlobals(t, {
    AudioNode: Node, HTMLMediaElement: Media,
    document: {
      addEventListener(name: string, handler: typeof onPlay, capture: boolean) {
        assert.equal(name, 'play'); assert.equal(capture, true); onPlay = handler;
      },
      querySelectorAll(selector: string) { assert.equal(selector, 'audio,video'); return media; },
    },
    MutationObserver: class {
      constructor(callback: () => void) { observer = callback; }
      observe(target: unknown, options: unknown) {
        assert.equal(target, document);
        assert.deepEqual(options, { childList: true, subtree: true });
      }
    },
  });
  state.scripts[0]();
  const contexts = Array.from({ length: 2 }, () => {
    const context: any = {
      destination: {},
      sinks: [],
      createGain() {
        const sink = Object.assign(new Node(context), { gain: { value: 1 } });
        context.sinks.push(sink);
        return sink;
      },
    };
    return context;
  });
  const source = new Node(contexts[0]);
  const otherNode = new Node(contexts[0]);
  assert.equal(source.connect(otherNode, 1, 2), otherNode, 'non-output connections keep their semantics');
  const sink = source.connect(contexts[0].destination, 0, 0) as any;
  assert.equal(sink.gain.value, 0);
  assert.equal(source.connect(contexts[0].destination), sink, 'reuse the sink within a context');
  const secondSink = new Node(contexts[1]).connect(contexts[1].destination);
  assert.notEqual(sink, secondSink);
  assert.equal(contexts[0].sinks.length, 1);
  assert.equal(contexts[1].sinks.length, 1);
  assert.ok(connections.some(([from, to]) => from === sink && to === contexts[0].destination));
  assert.ok(connections.some(([from, to, args]) => from === source && to === sink && args.join() === '0,0'));
  const element = new Media();
  assert.deepEqual(await element.play('resume'), ['resume']);
  assert.deepEqual(element.attributes, [['muted', '']]);
  element.muted = false;
  element.volume = 1;
  assert.equal(element.muted, true);
  assert.equal(element.volume, 0);
  assert.equal(element.nativeMuted, true);
  assert.equal(element.nativeVolume, 0);
  observer();
  media = [autoplay];
  observer();
  assert.equal(autoplay.nativeMuted, true);
  assert.equal(autoplay.nativeVolume, 0);
  const detached = new Media();
  onPlay({ target: detached });
  assert.equal(detached.nativeMuted, true);
  assert.equal(detached.nativeVolume, 0);
});

test('input validation rejects invalid options before attempting any browser launch', async (t) => {
  const { run, state } = harness(t);
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ url: '' }, /url must/], [{ url: 3 }, /url must/], [{ url: 'not a url' }, /Invalid URL/],
    [{ url: 'file:///game.html' }, /http: or https:/], [{ cwd: '' }, /cwd must/],
    [{ toastSelector: '' }, /toastSelector must/], [{ scenario: null }, /scenario must/],
    [{ scenario: {} }, /scenario must/], [{ report: '' }, /report must/],
    [{ loops: 0 }, /loops must/], [{ loops: 1.5 }, /loops must/],
    [{ loops: NaN }, /loops must/], [{ loops: Number.MAX_SAFE_INTEGER + 1 }, /loops must/],
    [{ taps: 1 }, /taps must/], [{ taps: '100' }, /taps must/],
    [{ timeout: 0 }, /timeout must/], [{ timeout: '60000' }, /timeout must/],
    [{ limits: null }, /limits must/], [{ limits: [] }, /limits must/],
    [{ limits: 1 }, /limits must/], [{ limits: { typo: 5 } }, /Unknown limit/],
    [{ limits: { dom: -1 } }, /limits.dom must/],
  ];
  for (const [options, pattern] of cases) await assert.rejects(run(options), pattern);
  await assert.rejects(runMobileStress(), /url must/);
  for (const options of [null, [], 42]) await assert.rejects(runMobileStress(options), /options must be an object/);
  assert.equal(state.launches.length, 0);
});

test('consumer scenario profile mutations cannot change the runner viewports or rapid tap coordinates', async (t) => {
  const { state, run } = harness(t);
  await run({ scenario: async (_page: unknown, { profile }: any) => { profile.viewport.width = 1; profile.viewport.height = 1; } });
  assert.deepEqual(state.rotations, [
    { width: 390, height: 844 }, { width: 844, height: 390 },
    { width: 390, height: 844 }, { width: 844, height: 390 },
  ]);
  assert.deepEqual(state.taps, [
    [195, 422], [195, 422], [422, 195], [422, 195],
    [195, 422], [195, 422], [422, 195], [422, 195],
  ]);
});

test('custom selectors and zero caps are honoured; all four budgets fail explicitly (including a transient tap spike)', async (t) => {
  const { run, state } = harness(t);
  state.selector = '.notice';
  const report = await run({ toastSelector: '.notice', limits: ZERO });
  assert.deepEqual(report.limits, ZERO);
  for (const key of Object.keys(ZERO) as (keyof Counts)[]) {
    state.counts = { ...ZERO, [key]: 1 };
    const error = await failure(run({ toastSelector: '.notice', limits: ZERO }), new RegExp(`${key} 1 > limit 0`));
    assert.equal(error.report.passed, false);
    assert.equal(error.report.profiles[0].samples.length, 1);
  }
  state.counts = { ...ZERO };
  state.hooks.tap = () => { state.counts.toasts = 4; };
  const error = await failure(run({ toastSelector: '.notice' }), /toasts 4 > limit 3/);
  assert.equal(error.report.profiles[0].samples.at(-1).phase, 'tap');
  assert.equal(state.events.at(-1), 'browser.close');
});

test('pageerrors and console errors fail and persist diagnostics; other console levels remain allowed', async (t) => {
  const root = directory(t);
  const { run, state } = harness(t);
  state.hooks.goto = () => {
    state.listeners.get('pageerror')!(new Error('broken render'));
    state.listeners.get('console')!({ type: () => 'error', text: () => 'texture failed' });
    state.listeners.get('console')!({ type: () => 'warning', text: () => 'not a failure' });
  };
  const error = await failure(run({ cwd: root, report: 'failure.json' }), /Browser pageerrors or console errors/);
  assert.deepEqual(error.report.errors, [
    { profile: 'iphone-safari', type: 'pageerror', message: 'broken render' },
    { profile: 'iphone-safari', type: 'console', message: 'texture failed' },
  ]);
  assert.deepEqual(JSON.parse(readFileSync(path.join(root, 'failure.json'), 'utf8')), error.report);
  assert.equal(state.events.at(-2), 'context.close');
  assert.equal(state.events.at(-1), 'browser.close');
});

test('browser errors during final context cleanup cannot produce a false pass', async (t) => {
  const { state, run } = harness(t);
  state.hooks['browser.close'] = () => state.listeners.get('pageerror')!('late browser error');
  const error = await failure(run(), /Browser pageerrors or console errors/);
  assert.equal(error.report.errors[0].message, 'late browser error');
  assert.equal(error.report.passed, false);
});

test('navigation HTTP errors fail, and null navigation responses are permitted', async (t) => {
  const { state, run } = harness(t);
  state.response = { ok: () => false, status: () => 503 };
  const error = await failure(run(), /HTTP 503/);
  assert.deepEqual(error.report.profiles[0].samples, []);
  state.response = null;
  assert.equal((await run()).passed, true);
});

test('launch, setup, navigation, scenario, rotation and sampling failures always clean up acquired resources', async (t) => {
  for (const stage of ['launch', 'newContext', 'timeout', 'route', 'init', 'newPage', 'goto', 'rotate', 'scenario', 'tap', 'evaluate', 'context.close']) {
    const { state, run } = harness(t);
    state.faults[stage] = new Error(`failure at ${stage}`);
    const error = await failure(run(), new RegExp(`failure at ${stage.replace('.', '\\.')}`));
    assert.equal(error.report.passed, false);
    if (stage !== 'launch') assert.equal(state.events.at(-1), 'browser.close');
    if (!['launch', 'newContext'].includes(stage)) assert.ok(state.events.includes('context.close'));
  }
});

test('a slow target passes and a frozen page fails, each named by whether the page still draws (#28)', async (t) => {
  const { run, state, page } = harness(t);
  const slowTarget = async () => {
    const limit = state.timeouts.at(-1)!;
    if (limit < 20_000) throw new Error(`Timeout ${limit}ms exceeded`);
  };
  assert.equal((await run({ scenario: slowTarget })).timeout, 60_000);
  assert.deepEqual(state.timeouts, [60_000, 60_000]);
  const slow = await failure(run({ scenario: slowTarget, timeout: 15_000 }), /^Mobile stress failed: Timeout 15000ms exceeded \(the page still draws\)$/);
  assert.equal(slow.report.drawing, true);

  const answer = page.evaluate;
  page.evaluate = () => new Promise(() => {});
  const frozen = await failure(run({ timeout: 20 }), /load count did not finish within 20 ms \(the page draws no frames\)/);
  assert.equal(frozen.report.drawing, false);
  assert.equal(state.events.at(-1), 'browser.close');
  page.evaluate = async (fn, arg) => { if (!arg) throw new Error('Target crashed'); return answer(fn, arg); };
  const crashed = await failure(run({ scenario: async () => { throw new Error('gone'); } }), /^Mobile stress failed: gone$/);
  assert.equal(crashed.report.drawing, null);
  page.evaluate = answer;
  page.touchscreen.tap = () => new Promise(() => {});
  // Every step before the tap must fit in the limit too, also on a machine at full load.
  await failure(run({ timeout: 2_000 }), /tap did not finish within 2000 ms \(the page still draws\)/);
});

test('scenario and BOTH cleanup failures are retained instead of swallowing or replacing the original failure', async (t) => {
  const { state, run } = harness(t);
  state.faults.scenario = 'scenario threw a string';
  state.faults['context.close'] = new Error('context cleanup failed');
  state.faults['browser.close'] = new Error('browser cleanup failed');
  const error = await failure(run(), /scenario threw a string.*context cleanup failed.*browser cleanup failed/);
  assert.ok(error instanceof AggregateError);
  assert.equal(error.errors.length, 3);
  assert.deepEqual(error.report.failures, [
    'scenario threw a string', 'context cleanup failed', 'browser cleanup failed',
  ]);
});

test('even a browser-only cleanup failure fails the report, and report I/O failures remain explicit after cleanup', async (t) => {
  const root = directory(t);
  const { state, run } = harness(t);
  state.faults['browser.close'] = new Error('close failed');
  await failure(run(), /close failed/);
  delete state.faults['browser.close'];
  writeFileSync(path.join(root, 'not-a-dir'), '');
  await assert.rejects(run({ cwd: root, report: 'not-a-dir/report.json' }), /EEXIST/);
  assert.equal(state.events.at(-1), 'browser.close');
});

test('scenario paths resolve from consumer cwd and invalid/missing scenario exports fail without launching', async (t) => {
  const root = directory(t);
  const { state, run } = harness(t);
  writeFileSync(path.join(root, 'scenario.mjs'), 'export default async (page, {profile, iteration}) => page.scenarioProbe(profile, iteration);');
  assert.equal((await run({ cwd: root, scenario: './scenario.mjs' })).passed, true);
  assert.equal(state.scenarios.length, 4);
  writeFileSync(path.join(root, 'invalid.mjs'), 'export default {};');
  const launched = state.launches.length;
  await failure(run({ cwd: root, scenario: './invalid.mjs' }), /default-export a function/);
  await failure(run({ cwd: root, scenario: './missing.mjs' }), /Cannot find module/);
  assert.equal(state.launches.length, launched);
  await failure(run({ webkit: {} }), /webkit.launch is required/);
});

// A fake consumer-installed module: exercises actual module resolution and CLI child processes, never a browser.
function consumerWebkit() {
  return {
    async launch(options: any) {
      assert.equal(options.headless, true);
      const page = {
        on() {},
        async goto(url: string) {
          assert.equal(new globalThis.URL(url).searchParams.get('e2e'), '1');
          return { ok: () => true };
        },
        async setViewportSize() {},
        async evaluate(fn: (value: string) => unknown, value: string) {
          (globalThis as any).document = { querySelectorAll: () => ({ length: 0 }) };
          return fn(value);
        },
        touchscreen: { async tap() {} },
      };
      return {
        async newContext() {
          return { setDefaultTimeout() {}, async route() {}, async addInitScript() {}, async newPage() { return page; }, async close() {} };
        },
        async close() {},
      };
    },
  };
}

function consumer(t: TestContext) {
  const root = directory(t);
  const moduleDir = path.join(root, 'node_modules', 'playwright');
  mkdirSync(moduleDir, { recursive: true });
  writeFileSync(path.join(root, 'package.json'), '{"type":"module"}');
  writeFileSync(path.join(moduleDir, 'package.json'), '{"main":"index.cjs"}');
  writeFileSync(path.join(moduleDir, 'index.cjs'), `const assert = require('node:assert/strict'); module.exports.webkit = (${consumerWebkit.toString()})();`);
  writeFileSync(path.join(root, 'scenario.mjs'), 'export default async () => {};');
  return root;
}

test('consumer CWD supplies Playwright dynamically, with import failures reported rather than a fake success', async (t) => {
  const root = consumer(t);
  const report = await runMobileStress({ cwd: root, url: URL, scenario: './scenario.mjs', loops: 1, taps: 2 });
  assert.equal(report.passed, true);
  const broken = consumer(t);
  writeFileSync(path.join(broken, 'node_modules', 'playwright', 'index.cjs'), 'throw new Error("consumer Playwright failed");');
  const error = await failure(runMobileStress({ cwd: broken, url: URL, scenario: './scenario.mjs' }), /consumer Playwright failed/);
  assert.deepEqual(error.report.profiles, []);
});

test('CLI validates unknown, duplicate, missing and numeric flags without silently ignoring input', async (t) => {
  const { webkit } = harness(t);
  for (const [args, pattern] of [
    [['--wat'], /Unknown option/],
    [['--url', URL, '--url', URL], /Duplicate option/],
    [['--url'], /Missing value/],
    [['--url', '--report'], /Missing value/],
    [['--url', URL], /--report must/],
    [['--report', 'report.json', '--url', URL, '--scenario', 'scenario.mjs', '--loops', 'many'], /loops must/],
    [['--report', 'report.json', '--url', URL, '--scenario', 'scenario.mjs', '--taps', '0'], /taps must/],
  ] as [string[], RegExp][]) {
    await assert.rejects(main(args, { webkit }), pattern);
  }
});

test('exported CLI entry uses argv defaults and injectable WebKit without launching a real browser', async (t) => {
  const root = directory(t);
  const { webkit } = harness(t);
  const log = t.mock.method(console, 'log', () => {});
  const argv = process.argv;
  t.after(() => { process.argv = argv; });
  process.argv = [process.execPath, BIN, '--url', URL, '--scenario', './scenario.mjs', '--report', 'report.json', '--loops', '1', '--taps', '2'];
  writeFileSync(path.join(root, 'scenario.mjs'), 'export default async () => {};');
  assert.equal((await main(undefined, { cwd: root, webkit })).passed, true);
  assert.match(String(log.mock.calls[0].arguments[0]), /Mobile stress passed.*report.json/);
});

test('direct CLI succeeds with only consumer Playwright and exits nonzero on errors, without contacting any network', (t) => {
  const root = consumer(t);
  const out = execFileSync(process.execPath, [BIN, '--url', URL, '--scenario', './scenario.mjs', '--report', 'report.json', '--loops', '1', '--taps', '2'], { cwd: root, encoding: 'utf8' });
  assert.match(out, /Mobile stress passed/);
  assert.match(out, /does NOT replace the real Mobile Safari smoke/);
  assert.match(out, /does NOT measure macOS dirty IOSurface VRAM/);
  assert.equal(JSON.parse(readFileSync(path.join(root, 'report.json'), 'utf8')).passed, true);
  const rejected = spawnSync(process.execPath, [BIN, '--unknown'], { cwd: root, encoding: 'utf8' });
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /Unknown option/);
});
