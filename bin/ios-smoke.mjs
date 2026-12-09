#!/usr/bin/env node
/**
 * Unattended, muted iOS smoke in real Mobile Safari on a dedicated iOS Simulator (web-game-kit#7).
 * CLI: web-game-ios-smoke --url https://icodewoods.itch.io/fate-legion --scenario ./ios-smoke-scenario.mjs --out ios-smoke
 * Scenario modules default-export async (page, { profile }) => { ... } and may export
 * afterReload(page, { profile }) returning true when the save survived. `page` offers evaluate(fn | string, arg),
 * click(selector), waitFor(fn | string, arg, { timeoutMs }), screenshot(name) and sleep(ms); click and evaluate
 * with { gesture: true } run inside an emulated user gesture, so audio unlocks as it does after a real tap.
 * Each run creates its own simulator, never touches booted ones, and shuts down and deletes it afterwards.
 */
import { execFile } from 'node:child_process';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { RwiClient, delay } from './ios-rwi.mjs';

export const DEVICE_NAME = 'StudioHQ Smoke iPhone';
const DEVICE_TYPE = 'com.apple.CoreSimulator.SimDeviceType.iPhone-16e';
// Apple publishes no WebContent Jetsam limit. WebKit starts its own strict memory relief at 65 % of the process
// limit on iOS (WTF/MemoryPressureHandler.cpp); these budgets keep a game far below what 4 GB+ iPhones allow.
export const BUDGET_MB = { webContent: 1024, gpu: 512 };
export const PROFILES = [
  { name: 'iphone-safari', userAgent: null, textZoom: 1 },
  { name: 'iphone-wechat', userAgent: 'MicroMessenger/8.0.50(0x1800323c) NetType/WIFI Language/zh_CN', textZoom: 1.5 },
];
export const LIMITATIONS = [
  'Real Mobile Safari (WebKit, iOS) in the iOS Simulator; the simulator does not enforce Jetsam, so WebContent and GPU phys_footprint peaks are checked against a budget instead.',
  'The WeChat profile is Mobile Safari with the MicroMessenger user agent and the WeChat large font emulated as -webkit-text-size-adjust 150 % (the report records the effective value; a page that pins text-size-adjust with !important, as WeChat advises, stays unscaled, as it would in WeChat): it does not run WeChat itself (its JS bridge, back button, storage partitioning or network).',
  'Landscape is not rotated on the simulator (no headless rotation); the WebKit layout gate and web-game-stress cover 844x390.',
];
const FLAGS = { '--url': 'url', '--scenario': 'scenario', '--out': 'out', '--webcontent-mb': 'webContentMb', '--gpu-mb': 'gpuMb' };

// Runs before page scripts on every load: silent audio sink, error capture, WeChat-style text zoom.
export function bootstrapSource(profile) {
  return `(() => {
  const smoke = window.__wgkSmoke = { errors: [], contexts: [], muted: false };
  addEventListener('error', (e) => smoke.errors.push(String(e.message || e.error)));
  addEventListener('unhandledrejection', (e) => smoke.errors.push('unhandled rejection: ' + String(e.reason && e.reason.message || e.reason)));
  for (const name of ['AudioContext', 'webkitAudioContext']) {
    const Native = window[name];
    if (!Native) continue;
    window[name] = class extends Native {
      constructor(...args) {
        super(...args);
        smoke.contexts.push(this);
        const sink = super.createGain();
        sink.gain.value = 0;
        sink.connect(super.destination);
        Object.defineProperty(this, 'destination', { value: sink });
      }
    };
  }
  const silence = (m) => { m.muted = true; m.volume = 0; };
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...a) { silence(this); return play.apply(this, a); };
  document.addEventListener('play', (e) => silence(e.target), true);
  smoke.muted = true;
  ${profile.textZoom === 1 ? '' : `document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = 'html{-webkit-text-size-adjust:${profile.textZoom * 100}% !important}';
    document.head.append(style);
  });`}
})();`;
}

// Controls pushed sideways off the viewport, or whose text is cut by overflow hidden/clip, after the scenario settles.
// Vertical overflow is not checked (pages scroll), nor glyphs that spill visibly past a small icon button.
export const LAYOUT_PROBE = `(() => {
  const w = innerWidth, problems = [];
  for (const el of document.querySelectorAll('button,[role=button],a[href],input,select,canvas')) {
    const r = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    if (!r.width || !r.height || style.visibility === 'hidden' || style.display === 'none') continue;
    const name = (el.id ? '#' + el.id : el.tagName.toLowerCase()) + ' ' + (el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 30);
    if (r.left < -1 || r.right > w + 1) problems.push('off-screen: ' + name);
    else if (el.tagName !== 'CANVAS' && style.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1) problems.push('clipped: ' + name);
  }
  const root = getComputedStyle(document.documentElement);
  return { viewport: { width: w, height: innerHeight, dpr: devicePixelRatio }, textSizeAdjust: root.webkitTextSizeAdjust || root.textSizeAdjust || null, problems };
})()`;

export function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = FLAGS[argv[i]];
    if (!key) throw new TypeError(`unknown argument ${argv[i]}`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new TypeError(`${argv[i]} needs a value`);
    options[key] = key.endsWith('Mb') ? Number(value) : value;
    i += 1;
  }
  if (!options.url) throw new TypeError('--url is required');
  return options;
}

/** itch.io answers `extracting` for a few minutes after a `butler push`; poll this often, this many times. */
export const ITCH_EXTRACT_POLL = { intervalMs: 10000, attempts: 30 };

const ITCH_FRAME = /src="(https:\/\/[^"]+\.itch\.zone\/html\/[^"]+)"/;
const itchFrame = (html) => html.replaceAll('&quot;', '"').replaceAll('&amp;', '&').match(ITCH_FRAME)?.[1];

/**
 * A click-to-launch page ("Run game") has no iframe: `init_HtmlEmbed(…, {"load_url": …})` fetches JSON whose
 * `html` carries it. The signed load_url never appears in messages.
 */
async function itchLoadUrlFrame(page, loadUrl, fetchText, sleep, poll) {
  for (let attempt = 1; attempt <= poll.attempts; attempt += 1) {
    if (attempt > 1) await sleep(poll.intervalMs);
    let reply;
    try {
      reply = JSON.parse(await fetchText(loadUrl));
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      throw new Error(`itch.io click-to-launch reply for ${page} is not JSON`);
    }
    const frame = typeof reply?.html === 'string' ? itchFrame(reply.html) : undefined;
    if (frame) return frame;
    if (reply?.status !== 'extracting') throw new Error(`no itch.zone game frame in the click-to-launch reply for ${page} (status ${reply?.status ?? 'missing'})`);
  }
  throw new Error(`itch.io was still extracting the upload for ${page} after ${(poll.attempts * poll.intervalMs) / 1000} s`);
}

/** itch.io pages embed the game in an itch.zone iframe; open that frame top-level so the bootstrap reaches it. */
export async function resolveGameUrl(url, fetchText, sleep = delay, poll = ITCH_EXTRACT_POLL) {
  const parsed = new URL(url);
  let game = parsed;
  if (parsed.hostname.endsWith('.itch.io')) {
    const html = await fetchText(url);
    let frame = itchFrame(html);
    const loadUrl = frame ? undefined : html.match(/"load_url":"([^"]+)"/)?.[1];
    if (loadUrl) frame = await itchLoadUrlFrame(url, JSON.parse(`"${loadUrl}"`), fetchText, sleep, poll);
    if (!frame) throw new Error(`no itch.zone game frame found on ${url}`);
    game = new URL(frame);
  }
  // e2e=1 keeps the run out of analytics and exposes a game's test hook (web-game playbook).
  game.searchParams.set('e2e', '1');
  return game.href;
}

export function pickRuntime(list) {
  const runtimes = list.runtimes.filter((r) => r.isAvailable && r.platform === 'iOS');
  if (!runtimes.length) throw new Error('no available iOS simulator runtime (install one in Xcode)');
  return runtimes.sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }))[0];
}

/** One `footprint -p <pid>` report: the WebKit process kind and its larger of phys_footprint and its peak, in MB. */
export function parseFootprint(text) {
  const head = text.match(/com\.apple\.WebKit\.(\w+)[^[\n]*\[\d+\]/);
  if (!head) return null;
  const mb = (label) => {
    const m = text.match(new RegExp(`${label}:\\s+([\\d.]+)\\s*([KMG])B`));
    return m ? Number(m[1]) * { K: 1 / 1024, M: 1, G: 1024 }[m[2]] : 0;
  };
  return { kind: head[1], mb: Math.max(mb('phys_footprint'), mb('phys_footprint_peak')) };
}

export function makeExec(run = execFile) {
  return (command, args) => new Promise((resolve, reject) => {
    run(command, args, { maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) reject(new Error(`${command} ${args.join(' ')}: ${String(stderr || error.message).trim()}`));
      else resolve(String(stdout));
    });
  });
}

function serialize(fn, arg) {
  return typeof fn === 'function' ? `(${fn})(${JSON.stringify(arg)})` : fn;
}

/** The page object handed to scenarios. */
export function scenarioPage(client, { screenshot, sleep }) {
  const page = {
    evaluate: (fn, arg, { gesture = false } = {}) => client.evaluate(serialize(fn, arg), { gesture }),
    click: async (selector) => {
      const found = await client.evaluate(`(() => {
        const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.getClientRects().length);
        if (!el) return false;
        el.click();
        return true;
      })()`, { gesture: true });
      if (!found) throw new Error(`no visible element matches ${selector}`);
    },
    waitFor: async (fn, arg, { timeoutMs = 15000 } = {}) => {
      const deadline = performance.now() + timeoutMs;
      for (;;) {
        const value = await page.evaluate(fn, arg).catch(() => undefined);
        if (value) return value;
        if (performance.now() > deadline) throw new Error(`timed out after ${timeoutMs} ms waiting for ${serialize(fn, arg).slice(0, 80)}`);
        await sleep(250);
      }
    },
    screenshot,
    sleep,
  };
  return page;
}

async function defaultScenario(page) {
  await page.evaluate('(() => { const t = document.elementFromPoint(innerWidth / 2, innerHeight / 2); if (t) t.click(); return true; })()', undefined, { gesture: true });
  await page.sleep(3000);
}

export const DEFAULT_DEPS = {
  exec: makeExec(),
  sleep: delay,
  fetchText: async (url) => (await fetch(url)).text(),
  connect: (socket) => RwiClient.connect(socket, { timeoutMs: 20000 }),
  writeFile: writeFileSync,
  mkdir: mkdirSync,
  importScenario: (file) => import(pathToFileURL(realpathSync(path.resolve(file))).href),
  log: console.log,
};

export async function runIosSmoke(options, overrides = {}) {
  const { exec, sleep, fetchText, connect, writeFile: write, mkdir, importScenario } = { ...DEFAULT_DEPS, ...overrides };
  const out = path.resolve(options.out ?? 'ios-smoke');
  mkdir(out, { recursive: true });
  const scenarioModule = options.scenario ? await importScenario(options.scenario) : { default: defaultScenario };
  const budget = { webContent: options.webContentMb ?? BUDGET_MB.webContent, gpu: options.gpuMb ?? BUDGET_MB.gpu };
  const report = { url: options.url, ok: false, device: null, budget, memory: { webContent: 0, gpu: 0 }, profiles: [], failures: [], limitations: LIMITATIONS, screenshots: [] };
  let udid = null;
  let sampling = false;
  let sampler = Promise.resolve();
  const fail = (message) => report.failures.push(message);
  try {
    report.gameUrl = await resolveGameUrl(options.url, fetchText, sleep);
    const runtime = pickRuntime(JSON.parse(await exec('xcrun', ['simctl', 'list', '-j', 'runtimes'])));
    udid = (await exec('xcrun', ['simctl', 'create', `${DEVICE_NAME} ${process.pid}`, DEVICE_TYPE, runtime.identifier])).trim();
    report.device = { udid, type: 'iPhone 16e', ios: runtime.version };
    await exec('xcrun', ['simctl', 'boot', udid]);
    await exec('xcrun', ['simctl', 'bootstatus', udid, '-b']);
    const socket = (await exec('xcrun', ['simctl', 'spawn', udid, 'launchctl', 'getenv', 'RWI_LISTEN_SOCKET'])).trim();
    // A URL opened while Safari still launches for the first time can be dropped (the page stays about:blank).
    await exec('xcrun', ['simctl', 'launch', udid, 'com.apple.mobilesafari']);
    await sleep(3000);
    const launchd = (await exec('pgrep', ['-f', `launchd_sim .*${udid}`])).trim().split('\n')[0];
    const sample = async () => {
      const pids = (await exec('pgrep', ['-P', launchd, '-f', 'com\\.apple\\.WebKit\\.(WebContent|GPU)'])).trim().split('\n');
      for (const pid of pids) {
        const usage = parseFootprint(await exec('footprint', ['-p', pid]).catch(() => ''));
        if (!usage) continue;
        const key = usage.kind === 'GPU' ? 'gpu' : 'webContent';
        report.memory[key] = Math.max(report.memory[key], Math.round(usage.mb));
      }
    };
    sampling = true;
    sampler = (async () => {
      while (sampling) {
        await sample().catch(() => {});
        await sleep(1000);
      }
    })();
    for (const profile of PROFILES) {
      const result = { profile: profile.name, errors: [], layout: null, audio: null, saveSurvived: null };
      report.profiles.push(result);
      const shot = async (name) => {
        const file = path.join(out, `${profile.name}-${name}.png`);
        await exec('xcrun', ['simctl', 'io', udid, 'screenshot', file]);
        report.screenshots.push(file);
        return file;
      };
      // Mobile Safari will not play audio before a gesture, so this first load is silent; the bootstrap then mutes
      // every later load before any gesture is given.
      await exec('xcrun', ['simctl', 'openurl', udid, report.gameUrl]);
      const client = await connect(socket);
      try {
        const isGame = (url) => url.startsWith(report.gameUrl.split('?')[0]);
        await client.attach(isGame).catch(async () => {
          await exec('xcrun', ['simctl', 'openurl', udid, report.gameUrl]);
          await client.attach(isGame);
        });
        await client.command('Page.enable');
        await client.command('Page.setBootstrapScript', { source: bootstrapSource(profile) });
        if (profile.userAgent) await client.command('Page.overrideUserAgent', { value: `${await client.evaluate('navigator.userAgent')} ${profile.userAgent}` });
        const page = scenarioPage(client, { screenshot: shot, sleep });
        const reload = async () => {
          await client.command('Page.reload', { ignoreCache: true });
          await sleep(1000);
          await page.waitFor('document.readyState === "complete" && Boolean(window.__wgkSmoke)', undefined, { timeoutMs: 30000 });
        };
        await reload();
        if (!(await client.evaluate('window.__wgkSmoke.muted'))) throw new Error('audio could not be muted; stopped before any gesture');
        await scenarioModule.default(page, { profile });
        result.audio = await client.evaluate('window.__wgkSmoke.contexts.map((c) => c.state)');
        if (result.audio.some((state) => state !== 'running')) fail(`${profile.name}: audio did not unlock (${result.audio.join(', ')})`);
        result.layout = await client.evaluate(LAYOUT_PROBE);
        for (const problem of result.layout.problems) fail(`${profile.name}: ${problem}`);
        await shot('played');
        result.errors.push(...(await client.evaluate('window.__wgkSmoke.errors')));
        const storage = await client.evaluate('Object.keys(localStorage)');
        await reload();
        if (scenarioModule.afterReload) result.saveSurvived = Boolean(await scenarioModule.afterReload(page, { profile }));
        else {
          const after = await client.evaluate('Object.keys(localStorage)');
          result.saveSurvived = storage.length > 0 && storage.every((key) => after.includes(key));
        }
        if (!result.saveSurvived) fail(`${profile.name}: the save did not survive a reload`);
        await shot('reloaded');
        result.errors.push(...(await client.evaluate('window.__wgkSmoke.errors')));
        for (const error of result.errors) fail(`${profile.name}: page error: ${error}`);
      } finally {
        client.close();
      }
    }
    sampling = false;
    await sampler;
    await sample().catch(() => {});
    if (!report.memory.webContent) fail('no WebContent process was measured');
    if (report.memory.webContent > budget.webContent) fail(`WebContent peak ${report.memory.webContent} MB > budget ${budget.webContent} MB`);
    if (report.memory.gpu > budget.gpu) fail(`GPU peak ${report.memory.gpu} MB > budget ${budget.gpu} MB`);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  } finally {
    sampling = false;
    await sampler;
    if (udid) {
      await exec('xcrun', ['simctl', 'shutdown', udid]).catch(() => {});
      await exec('xcrun', ['simctl', 'delete', udid]).catch((error) => fail(`cleanup: ${error.message}`));
    }
  }
  report.ok = report.failures.length === 0;
  write(path.join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  return report;
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const { log } = { ...DEFAULT_DEPS, ...deps };
  const report = await runIosSmoke(parseArgs(argv), deps);
  log(`${report.ok ? 'PASS' : 'FAIL'} iOS ${report.device?.ios ?? '?'} ${report.device?.type ?? ''}: WebContent ${report.memory.webContent} MB, GPU ${report.memory.gpu} MB`);
  for (const failure of report.failures) log(`  - ${failure}`);
  return report.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = await main().catch((error) => {
    console.error(error.message);
    return 2;
  });
}
