import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { TestContext } from 'node:test';
import {
  BUDGET_MB, DEFAULT_DEPS, LAYOUT_PROBE, PROFILES, bootstrapSource, main, makeExec, parseArgs, parseFootprint,
  pickRuntime, resolveGameUrl, runIosSmoke, scenarioPage,
} from '../bin/ios-smoke.mjs';
import { scratchDir } from './helpers.ts';

const BIN = path.resolve(import.meta.dirname, '..', 'bin', 'ios-smoke.mjs');
const ITCH = '<div data-iframe="&lt;iframe src=&quot;https://html-classic.itch.zone/html/1-2/index.html?v=3&amp;x=1&quot;&gt;"><img src="https://img.itch.zone/a.png"></div>';
const RUNTIMES = { runtimes: [
  { isAvailable: true, platform: 'iOS', version: '27.0', identifier: 'ios-27-0' },
  { isAvailable: true, platform: 'iOS', version: '27.10', identifier: 'ios-27-10' },
  { isAvailable: false, platform: 'iOS', version: '28.0', identifier: 'ios-28' },
  { isAvailable: true, platform: 'watchOS', version: '30.0', identifier: 'watch' },
] };
const footprint = (kind: string, mb: string, peak = '') => `com.apple.WebKit.${kind} [7]: 64-bit    Footprint: 1 MB\n    phys_footprint: ${mb}\n${peak ? `    phys_footprint_peak: ${peak}\n` : ''}`;

test('bootstrap mutes audio, records errors, and zooms text only for WeChat', () => {
  const safari = bootstrapSource(PROFILES[0]);
  const wechat = bootstrapSource(PROFILES[1]);
  assert.match(safari, /sink\.gain\.value = 0/);
  assert.match(safari, /unhandledrejection/);
  assert.doesNotMatch(safari, /text-size-adjust/);
  assert.match(wechat, /-webkit-text-size-adjust:150% !important/);
  assert.match(PROFILES[1].userAgent, /MicroMessenger/);
  assert.match(LAYOUT_PROBE, /off-screen/);
});

test('arguments are parsed strictly', () => {
  assert.deepEqual(parseArgs(['--url', 'https://g.test', '--scenario', 's.mjs', '--out', 'o', '--webcontent-mb', '900', '--gpu-mb', '400']), {
    url: 'https://g.test', scenario: 's.mjs', out: 'o', webContentMb: 900, gpuMb: 400,
  });
  assert.throws(() => parseArgs(['--bogus']), /unknown argument --bogus/);
  assert.throws(() => parseArgs(['--url']), /--url needs a value/);
  assert.throws(() => parseArgs(['--url', '--out']), /--url needs a value/);
  assert.throws(() => parseArgs([]), /--url is required/);
});

test('itch.io pages resolve to their game frame; every URL gets e2e=1', async () => {
  assert.equal(await resolveGameUrl('https://studio.itch.io/game', async () => ITCH), 'https://html-classic.itch.zone/html/1-2/index.html?v=3&x=1&e2e=1');
  assert.equal(await resolveGameUrl('https://g.test/play?lang=en', async () => assert.fail('no fetch')), 'https://g.test/play?lang=en&e2e=1');
  await assert.rejects(resolveGameUrl('https://studio.itch.io/game', async () => '<img src="https://img.itch.zone/a.png">'), /no itch.zone game frame/);
});

test('click-to-launch itch.io pages resolve through load_url, waiting out a bounded extraction', async () => {
  const page = 'https://studio.itch.io/game';
  const launcher = `<script>init_HtmlEmbed('#html_embed_9', {"load_url":"https:\\/\\/studio.itch.io\\/game\\/html_url\\/9?sig=s\\u0026x=1","width":1280});</script>`;
  const replies = (...bodies: string[]) => {
    const urls: string[] = [];
    return { urls, fetchText: async (url: string) => (urls.push(url), url === page ? launcher : bodies.shift() ?? assert.fail('extra fetch')) };
  };
  const ready = JSON.stringify({ html: `<div data-iframe="${ITCH.slice(ITCH.indexOf('&lt;'), ITCH.indexOf('&gt;') + 4)}"></div>`, status: 'complete' });
  const extracting = JSON.stringify({ status: 'extracting' });
  const sleeps: number[] = [];
  const sleep = async (ms: number) => { sleeps.push(ms); };
  const poll = { intervalMs: 7, attempts: 3 };

  const done = replies(extracting, extracting, ready);
  assert.equal(await resolveGameUrl(page, done.fetchText, sleep, poll), 'https://html-classic.itch.zone/html/1-2/index.html?v=3&x=1&e2e=1');
  assert.deepEqual(done.urls.slice(1), Array(3).fill('https://studio.itch.io/game/html_url/9?sig=s&x=1'));
  assert.deepEqual(sleeps, [7, 7]);

  await assert.rejects(resolveGameUrl(page, replies(extracting, extracting, extracting).fetchText, sleep, poll), (error: Error) => {
    assert.equal(error.message, 'itch.io was still extracting the upload for https://studio.itch.io/game after 0.021 s');
    return true;
  });
  await assert.rejects(resolveGameUrl(page, replies(JSON.stringify({ status: 'error', html: '<p>gone</p>' })).fetchText, sleep, poll), /no itch.zone game frame in the click-to-launch reply for https:\/\/studio.itch.io\/game \(status error\)$/);
  await assert.rejects(resolveGameUrl(page, replies('null').fetchText, sleep, poll), /\(status missing\)$/);
  await assert.rejects(resolveGameUrl(page, replies('<html>502</html>').fetchText, sleep, poll), (error: Error) => {
    assert.equal(error.message, 'itch.io click-to-launch reply for https://studio.itch.io/game is not JSON');
    assert.doesNotMatch(error.message, /sig=/);
    return true;
  });
  await assert.rejects(resolveGameUrl(page, async (url) => { if (url === page) return launcher; throw new Error('offline'); }, sleep, poll), /^Error: offline$/);
  assert.equal(sleeps.length, 4);
});

test('the newest available iOS runtime is picked', () => {
  assert.equal(pickRuntime(RUNTIMES).identifier, 'ios-27-10');
  assert.throws(() => pickRuntime({ runtimes: [] }), /no available iOS simulator runtime/);
});

test('footprint reports are read as the larger of footprint and peak', () => {
  assert.deepEqual(parseFootprint(footprint('WebContent', '54 MB', '1.5 GB')), { kind: 'WebContent', mb: 1536 });
  assert.deepEqual(parseFootprint(footprint('GPU', '512 KB')), { kind: 'GPU', mb: 0.5 });
  assert.equal(parseFootprint('SpringBoard [1]: 64-bit'), null);
});

test('exec resolves stdout and rejects with stderr or the error message', async () => {
  const ok = makeExec((_c: string, _a: string[], _o: unknown, done: any) => done(null, 'out', ''));
  assert.equal(await ok('xcrun', ['simctl']), 'out');
  const stderr = makeExec((_c: string, _a: string[], _o: unknown, done: any) => done(new Error('exit 1'), '', 'bad device\n'));
  await assert.rejects(stderr('xcrun', ['simctl', 'boot']), /xcrun simctl boot: bad device$/);
  const bare = makeExec((_c: string, _a: string[], _o: unknown, done: any) => done(new Error('spawn ENOENT'), '', ''));
  await assert.rejects(bare('nope', []), /nope : spawn ENOENT/);
  assert.equal(await DEFAULT_DEPS.exec('echo', ['hi']), 'hi\n');
});

test('default dependencies fetch, import scenarios and connect to the socket', async (t) => {
  const root = mkdtempSync(path.join(scratchDir(), 'ios-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  writeFileSync(path.join(root, 'scenario.mjs'), 'export default 1;');
  assert.equal((await DEFAULT_DEPS.importScenario(path.join(root, 'scenario.mjs'))).default, 1);
  t.mock.method(globalThis, 'fetch', async (url: string) => ({ text: async () => `page ${url}` }));
  assert.equal(await DEFAULT_DEPS.fetchText('https://g.test'), 'page https://g.test');
  await assert.rejects(DEFAULT_DEPS.connect(path.join(root, 'missing.sock')), /ENOENT/);
});

function fakeClient(answers: Record<string, unknown> = {}, missedAttaches = 0) {
  const calls: any[] = [];
  const client = {
    calls,
    closed: false,
    attach: async (match: (url: string) => boolean) => {
      calls.push(['attach', match('https://html-classic.itch.zone/html/1-2/index.html?e2e=1'), match('https://other.test/')]);
      if (missedAttaches-- > 0) throw new Error('no Safari page matched; open pages: about:blank');
    },
    command: async (method: string, params?: unknown) => { calls.push([method, params]); return {}; },
    evaluate: async (expression: string, options?: { gesture?: boolean }) => {
      calls.push(['evaluate', expression, options]);
      for (const [key, value] of Object.entries(answers)) {
        if (expression.includes(key)) return typeof value === 'function' ? (value as any)(expression) : value;
      }
      return undefined;
    },
    close: () => { client.closed = true; },
  };
  return client;
}

const PASSING = {
  'document.readyState': true,
  'window.__wgkSmoke.muted': true,
  'navigator.userAgent': 'Mozilla/5.0 (iPhone) Safari/604.1',
  'contexts.map': ['running'],
  'const w = innerWidth': { viewport: { width: 390, height: 664, dpr: 3 }, problems: [] },
  'window.__wgkSmoke.errors': [],
  'Object.keys(localStorage)': ['save'],
  'elementFromPoint': true,
};

function harness(t: TestContext, { answers = PASSING, exec = {} as Record<string, any>, missedAttaches = 0 } = {}) {
  const calls: string[] = [];
  const files: Record<string, string> = {};
  const clients: any[] = [];
  const deps = {
    exec: async (command: string, args: string[]) => {
      const line = [command, ...args].join(' ');
      calls.push(line);
      for (const [key, value] of Object.entries(exec)) {
        if (line.includes(key)) return typeof value === 'function' ? value(line) : value;
      }
      if (line.includes('list -j runtimes')) return JSON.stringify(RUNTIMES);
      if (line.includes('simctl create')) return 'UDID-1\n';
      if (line.includes('getenv RWI_LISTEN_SOCKET')) return '/tmp/sim.sock\n';
      if (line.startsWith('pgrep -f')) return '900\n901\n';
      if (line.startsWith('pgrep -P')) return '11\n12\n13\n';
      if (line === 'footprint -p 11') return footprint('WebContent', '300 MB', '320 MB');
      if (line === 'footprint -p 12') return footprint('GPU', '100 MB');
      if (line === 'footprint -p 13') throw new Error('gone');
      return '';
    },
    sleep: () => new Promise((resolve) => setImmediate(resolve)),
    fetchText: async () => ITCH,
    connect: async (socket: string) => {
      assert.equal(socket, '/tmp/sim.sock');
      const client = fakeClient(answers, missedAttaches);
      clients.push(client);
      return client;
    },
    writeFile: (file: string, text: string) => { files[path.basename(file)] = text; },
    mkdir: () => {},
    importScenario: async () => ({ default: async () => {} }),
    log: (line: string) => { lines.push(line); },
  };
  const lines: string[] = [];
  return { calls, files, clients, deps, lines };
}

test('a passing run plays both profiles, measures memory and deletes its own simulator', async (t) => {
  const h = harness(t);
  let played = 0;
  const report = await runIosSmoke({ url: 'https://studio.itch.io/game', scenario: 's.mjs', out: 'out' }, {
    ...h.deps,
    importScenario: async (file: string) => {
      assert.equal(file, 's.mjs');
      return { default: async (page: any, { profile }: any) => { played += 1; assert.ok(profile.name); await page.screenshot('mid'); } };
    },
  });
  assert.deepEqual(report.failures, []);
  assert.equal(report.ok, true);
  assert.equal(played, 2);
  assert.deepEqual(report.device, { udid: 'UDID-1', type: 'iPhone 16e', ios: '27.10' });
  assert.deepEqual(report.memory, { webContent: 320, gpu: 100 });
  assert.deepEqual(report.budget, BUDGET_MB);
  assert.equal(report.profiles.every((p: any) => p.saveSurvived), true);
  assert.ok(h.calls.includes('xcrun simctl create StudioHQ Smoke iPhone ' + process.pid + ' com.apple.CoreSimulator.SimDeviceType.iPhone-16e ios-27-10'));
  assert.ok(h.calls.includes('xcrun simctl openurl UDID-1 https://html-classic.itch.zone/html/1-2/index.html?v=3&x=1&e2e=1'));
  assert.deepEqual(h.calls.slice(-2), ['xcrun simctl shutdown UDID-1', 'xcrun simctl delete UDID-1']);
  assert.equal(report.screenshots.length, 6);
  assert.equal(JSON.parse(h.files['report.json']).ok, true);
  const [safari, wechat] = h.clients;
  assert.equal(safari.closed && wechat.closed, true);
  assert.deepEqual(safari.calls[0], ['attach', true, false]);
  assert.equal(safari.calls.some((c: any) => c[0] === 'Page.overrideUserAgent'), false);
  const ua = wechat.calls.find((c: any) => c[0] === 'Page.overrideUserAgent');
  assert.match(ua[1].value, /Safari\/604.1 MicroMessenger/);
  assert.match(wechat.calls.find((c: any) => c[0] === 'Page.setBootstrapScript')[1].source, /150%/);
});

test('the default scenario taps the centre inside a gesture and the CLI prints the result', async (t) => {
  const h = harness(t, { missedAttaches: 1 });
  assert.equal(await main(['--url', 'https://g.test/'], h.deps), 0);
  assert.match(h.lines[0], /^PASS iOS 27.10 iPhone 16e: WebContent 320 MB, GPU 100 MB$/);
  assert.equal(h.calls.filter((c) => c.startsWith('xcrun simctl openurl')).length, 4);
  assert.ok(h.calls.includes('xcrun simctl launch UDID-1 com.apple.mobilesafari'));
  const tap = h.clients[0].calls.find((c: any) => String(c[1]).includes('elementFromPoint'));
  assert.deepEqual(tap[2], { gesture: true });
});

test('every check failure is reported and the simulator is still removed', async (t) => {
  const h = harness(t, {
    answers: {
      ...PASSING,
      'contexts.map': ['running', 'suspended'],
      'const w = innerWidth': { viewport: {}, problems: ['off-screen: #play Play'] },
      'window.__wgkSmoke.errors': ['TypeError: x'],
      'Object.keys(localStorage)': [],
    },
    exec: {
      'pgrep -P': '11\n',
      'footprint -p 11': footprint('WebContent', '2 GB'),
      'simctl shutdown': () => { throw new Error('already off'); },
      'simctl delete': () => { throw new Error('busy'); },
    },
  });
  const report = await runIosSmoke({ url: 'https://g.test/', out: 'o', webContentMb: 1000, gpuMb: 1 }, h.deps);
  assert.equal(report.ok, false);
  for (const pattern of [/iphone-safari: audio did not unlock \(running, suspended\)/, /iphone-wechat: off-screen: #play Play/, /save did not survive/, /page error: TypeError: x/, /WebContent peak 2048 MB > budget 1000 MB/, /cleanup: .*busy/]) {
    assert.ok(report.failures.some((f: string) => pattern.test(f)), String(pattern));
  }
});

test('GPU over budget, no measured WebContent, failing afterReload hooks and mute failures fail the run', async (t) => {
  const gpu = harness(t, { exec: { 'pgrep -P': () => { throw new Error('no match'); } } });
  let first = true;
  const report = await runIosSmoke({ url: 'https://g.test/', out: 'o', scenario: 's.mjs', gpuMb: 1 }, {
    ...gpu.deps,
    exec: async (c: string, a: string[]) => {
      if (a[0] === '-P' && first) { first = false; return '12\n'; }
      return gpu.deps.exec(c, a);
    },
    importScenario: async () => ({ default: async () => {}, afterReload: async () => 0 }),
  });
  assert.ok(report.failures.includes('GPU peak 100 MB > budget 1 MB'));
  assert.ok(report.failures.includes('no WebContent process was measured'));
  assert.ok(report.failures.includes('iphone-safari: the save did not survive a reload'));
  const loud = harness(t, { answers: { ...PASSING, 'window.__wgkSmoke.muted': false } });
  const stopped = await runIosSmoke({ url: 'https://g.test/', out: 'o' }, loud.deps);
  assert.deepEqual(stopped.failures, ['audio could not be muted; stopped before any gesture']);
  assert.equal(loud.clients[0].closed, true);
  const lost = harness(t, { missedAttaches: 2 });
  const missing = await runIosSmoke({ url: 'https://g.test/', out: 'o' }, lost.deps);
  assert.deepEqual(missing.failures, ['no Safari page matched; open pages: about:blank']);
});

test('failures before the simulator exists skip cleanup; thrown non-errors are kept', async (t) => {
  const h = harness(t);
  const report = await runIosSmoke({ url: 'https://studio.itch.io/game' }, { ...h.deps, fetchText: async () => { throw 'offline'; } });
  assert.deepEqual(report.failures, ['offline']);
  assert.equal(h.calls.length, 0);
  assert.equal(await main(['--url', 'https://studio.itch.io/game'], { ...h.deps, fetchText: async () => '' }), 1);
  assert.match(h.lines[0], /^FAIL iOS \? : WebContent 0 MB, GPU 0 MB$/);
  assert.match(h.lines[1], /no itch.zone game frame/);
});

test('scenario pages click visible elements, wait with retries and time out', async () => {
  const values = [undefined, 0, 'ready'];
  const client: any = fakeClient({
    'querySelectorAll("#yes")': true,
    'querySelectorAll("#no")': false,
    'poll()': () => { const value = values.shift(); if (value === undefined && values.length === 2) throw new Error('navigating'); return value; },
    '"x"': 'x',
  });
  let slept = 0;
  const page = scenarioPage(client, { screenshot: async () => 'shot.png', sleep: async () => { slept += 1; } });
  await page.click('#yes');
  assert.deepEqual(client.calls[0][2], { gesture: true });
  await assert.rejects(page.click('#no'), /no visible element matches #no/);
  assert.equal(await page.waitFor('poll()'), 'ready');
  assert.equal(slept, 2);
  assert.equal(await page.evaluate((v: string) => v, 'x'), 'x');
  assert.match(client.calls.at(-1)[1], /^\(\(v\s*\) => v\)\("x"\)$/);
  await assert.rejects(page.waitFor('never()', undefined, { timeoutMs: 0 }), /timed out after 0 ms waiting for never\(\)/);
  assert.equal(await page.screenshot('a'), 'shot.png');
});

test('the CLI exits 2 on bad arguments', () => {
  const run = spawnSync(process.execPath, [BIN, '--bogus'], { encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /unknown argument --bogus/);
});
