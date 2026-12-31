#!/usr/bin/env node
/**
 * Headless, muted WebKit mobile stress runner. Playwright is supplied by the consumer, not this SDK.
 * CLI: web-game-stress --url http://127.0.0.1:4173 --scenario ./stress-scenario.mjs --report stress.json
 * Scenario modules default-export async (page, { profile, iteration }) => { ... }.
 * Each 1-based iteration runs the scenario, then rapid centre taps, in BOTH orientations for each UA.
 * Options: loops (default 3), taps per orientation (100), timeout per step in ms (60000), limits, toastSelector, cwd, report, webkit.
 * `profile` contains name, userAgent, orientation and viewport. Scenarios must perform real gameplay
 * and leave the page ready for centre taps; no generic harness can infer a game's progression.
 * Reports (also attached to thrown errors) include partial results on failure and cleanup failures.
 */
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const PROFILES = [
  { name: 'iphone-safari', userAgent: SAFARI },
  { name: 'iphone-wechat', userAgent: `${SAFARI} MicroMessenger/8.0.50` },
];
const VIEWPORTS = [
  { orientation: 'portrait', viewport: { width: 390, height: 844 } },
  { orientation: 'landscape', viewport: { width: 844, height: 390 } },
];
const LIMITS = { dom: 2000, images: 100, canvases: 8, toasts: 3 };
const LIMITATIONS = [
  'This automated WebKit emulation does NOT replace the real Mobile Safari smoke (web-game-ios-smoke) or reproduce iOS Jetsam.',
  'This runner does NOT measure macOS dirty IOSurface VRAM; profile WebKit.GPU separately.',
];
const FLAGS = { '--url': 'url', '--scenario': 'scenario', '--report': 'report', '--loops': 'loops', '--taps': 'taps', '--timeout': 'timeout' };
const NUMERIC = new Set(['loops', 'taps', 'timeout']);

function message(error) {
  return error instanceof Error ? error.message : String(error);
}

function nonempty(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${name} must be a non-empty string`);
}

function integer(value, name, minimum) {
  if (!Number.isSafeInteger(value) || value < minimum) throw new TypeError(`${name} must be an integer >= ${minimum}`);
}

// Playwright gives evaluate, tap, resize and close no timeout of their own: a frozen page would hang the run for good.
function bounded(promise, ms, step) {
  let timer;
  const expired = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${step} did not finish within ${ms} ms`)), ms);
  });
  return Promise.race([promise, expired]).finally(() => clearTimeout(timer));
}

function twoFrames() {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))));
}

// Tells a slow page from a frozen one after a failure. null: the page could not be asked (closed, crashed, navigating).
async function stillDraws(page, timeout) {
  const asked = page.evaluate(twoFrames).catch(() => null);
  return bounded(asked, Math.min(timeout, 30_000), 'drawing').catch(() => false);
}

// Runs before page scripts, including child frames. Keep WebAudio processing alive behind a silent sink.
function muteAudio() {
  const connect = AudioNode.prototype.connect;
  const sinks = new WeakMap();
  AudioNode.prototype.connect = function (destination, ...args) {
    if (destination === this.context.destination) {
      let sink = sinks.get(this.context);
      if (!sink) {
        sink = this.context.createGain();
        sink.gain.value = 0;
        connect.call(sink, this.context.destination);
        sinks.set(this.context, sink);
      }
      destination = sink;
    }
    return connect.call(this, destination, ...args);
  };
  // HTML audio/video can bypass WebAudio. Force the native properties, not just their JS getters.
  const muted = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'muted').set;
  const volume = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume').set;
  Object.defineProperties(HTMLMediaElement.prototype, {
    muted: { configurable: true, get() { return true; }, set(_value) { muted.call(this, true); } },
    volume: { configurable: true, get() { return 0; }, set(_value) { volume.call(this, 0); } },
  });
  function silence(media) {
    media.muted = true;
    media.volume = 0;
  }
  document.addEventListener('play', (event) => silence(event.target), true);
  new MutationObserver(() => {
    for (const media of document.querySelectorAll('audio,video')) silence(media);
  }).observe(document, { childList: true, subtree: true });
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) {
    silence(this);
    this.setAttribute('muted', '');
    return play.apply(this, args);
  };
}

function countsInPage(toastSelector) {
  return {
    dom: document.querySelectorAll('*').length,
    images: document.querySelectorAll('img').length,
    canvases: document.querySelectorAll('canvas').length,
    toasts: document.querySelectorAll(toastSelector).length,
  };
}

function isAnalytics(rawUrl) {
  const { hostname, pathname } = new URL(rawUrl);
  return /(^|\.)(google-analytics\.com|googletagmanager\.com|analytics\.google\.com|stats\.g\.doubleclick\.net|gameanalytics\.com|umami\.is|umami\.cloud)$/i.test(hostname)
    || /(?:umami|gameanalytics|google-analytics|gtag)(?:[./_-]|$)/i.test(pathname)
    || /^\/api\/send\/?$/i.test(pathname);
}

async function close(resource, failures, timeout) {
  try {
    await bounded(resource.close(), timeout, 'close');
  } catch (error) {
    failures.push(error);
  }
}

/**
 * Run all mobile profiles. Inject `webkit` (Playwright BrowserType) for offline unit tests.
 * `scenario` is a function or a path to a default-exported function, relative to `cwd`.
 * `timeout` bounds each step of the runner and is the page's default timeout; a slow target is not a broken one, so raise
 * it on a busy machine. After a failure `report.drawing` says whether the page still drew frames (null: unknown).
 * A scenario's own page.evaluate has no timeout.
 * `limits` accepts dom/images/canvases/toasts nonnegative integer caps; checks include initial load,
 * every orientation change, every scenario completion and every individual rapid tap.
 * Resolves to a JSON-safe report; rejects with AggregateError + `.report` on ANY failure.
 */
export async function runMobileStress(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new TypeError('options must be an object');
  const {
    url, scenario, report: reportFile, webkit: injectedWebkit,
    cwd = process.cwd(), loops = 3, taps = 100, timeout = 60_000, limits = {},
    toastSelector = '[role="status"],[role="alert"],.toast,[data-toast]',
  } = options;
  nonempty(url, 'url');
  nonempty(cwd, 'cwd');
  nonempty(toastSelector, 'toastSelector');
  if (typeof scenario !== 'function') nonempty(scenario, 'scenario');
  if (reportFile !== undefined) nonempty(reportFile, 'report');
  integer(loops, 'loops', 1);
  integer(taps, 'taps', 2);
  integer(timeout, 'timeout', 1);
  if (!limits || typeof limits !== 'object' || Array.isArray(limits)) throw new TypeError('limits must be an object');
  for (const [key, value] of Object.entries(limits)) {
    if (!Object.hasOwn(LIMITS, key)) throw new TypeError(`Unknown limit: ${key}`);
    integer(value, `limits.${key}`, 0);
  }
  const target = new URL(url);
  if (!['http:', 'https:'].includes(target.protocol)) throw new TypeError('url must use http: or https:');
  target.searchParams.set('e2e', '1');
  target.searchParams.delete('testAnalytics');
  const caps = { ...LIMITS, ...limits };
  const report = { passed: false, url: target.href, loops, taps, timeout, limits: caps, limitations: [...LIMITATIONS], profiles: [], errors: [], failures: [] };
  const failures = [];
  let browser;
  let context;
  let page;
  try {
    let play = scenario;
    if (typeof play === 'string') play = (await import(pathToFileURL(path.resolve(cwd, play)).href)).default;
    if (typeof play !== 'function') throw new TypeError('scenario module must default-export a function');
    const webkit = injectedWebkit ?? createRequire(path.resolve(cwd, 'package.json'))('playwright').webkit;
    if (typeof webkit?.launch !== 'function') throw new TypeError('Playwright webkit.launch is required');
    browser = await webkit.launch({ headless: true });
    for (const identity of PROFILES) {
      const result = { ...identity, deviceScaleFactor: 3, samples: [] };
      report.profiles.push(result);
      context = await browser.newContext({
        userAgent: identity.userAgent, viewport: { ...VIEWPORTS[0].viewport },
        deviceScaleFactor: 3, isMobile: true, hasTouch: true, serviceWorkers: 'block',
      });
      context.setDefaultTimeout(timeout);
      await context.route('**/*', (route) => isAnalytics(route.request().url())
        ? route.fulfill({ status: 204, body: '' })
        : route.continue());
      await context.addInitScript(muteAudio);
      page = await context.newPage();
      page.on('pageerror', (error) => report.errors.push({ profile: identity.name, type: 'pageerror', message: message(error) }));
      page.on('console', (entry) => {
        if (entry.type() === 'error') report.errors.push({ profile: identity.name, type: 'console', message: entry.text() });
      });
      async function checkpoint(profile, iteration, phase) {
        const counts = await bounded(page.evaluate(countsInPage, toastSelector), timeout, `${phase} count`);
        result.samples.push({ iteration, orientation: profile.orientation, phase, counts });
        if (report.errors.length) throw new Error('Browser pageerrors or console errors were recorded');
        for (const [key, cap] of Object.entries(caps)) {
          if (counts[key] > cap) throw new Error(`${identity.name} ${profile.orientation} iteration ${iteration}: ${key} ${counts[key]} > limit ${cap}`);
        }
      }
      const response = await page.goto(target.href, { waitUntil: 'domcontentloaded' });
      if (response && !response.ok()) throw new Error(`Navigation failed: HTTP ${response.status()}`);
      await checkpoint(VIEWPORTS[0], 0, 'load');
      for (let iteration = 1; iteration <= loops; iteration++) {
        for (const layout of VIEWPORTS) {
          const profile = { ...identity, orientation: layout.orientation, viewport: { ...layout.viewport } };
          await bounded(page.setViewportSize({ ...layout.viewport }), timeout, 'rotate');
          await checkpoint(profile, iteration, 'rotate');
          await play(page, { profile, iteration });
          await checkpoint(profile, iteration, 'scenario');
          for (let tap = 0; tap < taps; tap++) {
            await bounded(page.touchscreen.tap(layout.viewport.width / 2, layout.viewport.height / 2), timeout, 'tap');
            await checkpoint(profile, iteration, 'tap');
          }
        }
      }
      const finishedContext = context;
      context = undefined;
      page = undefined;
      await bounded(finishedContext.close(), timeout, 'close');
    }
  } catch (error) {
    failures.push(error);
    if (page) report.drawing = await stillDraws(page, timeout);
  } finally {
    if (context) await close(context, failures, timeout);
    if (browser) await close(browser, failures, timeout);
  }
  if (!failures.length && report.errors.length) failures.push(new Error('Browser pageerrors or console errors were recorded'));
  report.failures = failures.map(message);
  report.passed = failures.length === 0;
  if (reportFile !== undefined) {
    const output = path.resolve(cwd, reportFile);
    mkdirSync(path.dirname(output), { recursive: true });
    writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
  }
  if (failures.length) {
    const drawing = { true: ' (the page still draws)', false: ' (the page draws no frames)' }[report.drawing] ?? '';
    const error = new AggregateError(failures, `Mobile stress failed: ${report.failures.join('; ')}${drawing}`);
    error.report = report;
    throw error;
  }
  return report;
}

/** CLI entry point; exported so consumers can test CLI wiring without launching a browser. */
export async function main(argv = process.argv.slice(2), dependencies = {}) {
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (!Object.hasOwn(FLAGS, flag)) throw new Error(`Unknown option: ${flag}`);
    const key = FLAGS[flag];
    if (Object.hasOwn(options, key)) throw new Error(`Duplicate option: ${flag}`);
    const value = argv[++i];
    if (!value || value.startsWith('--')) throw new Error(`Missing value for ${flag}`);
    options[key] = NUMERIC.has(key) ? Number(value) : value;
  }
  nonempty(options.report, '--report');
  const report = await runMobileStress({ ...options, ...dependencies });
  console.log(`Mobile stress passed. Report: ${options.report}\n${LIMITATIONS.join('\n')}`);
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  await main().catch((error) => {
    console.error(message(error));
    process.exitCode = 1;
  });
}
