import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import type { TestContext } from 'node:test';
import {
  buildGaBaseEvent,
  createAnalytics,
  generateUuidV4,
  resolveAnalyticsBackend,
  sanitizeGaPart,
  signGameAnalyticsBody,
} from '../src/analytics.ts';
import type { AnalyticsConfig } from '../src/analytics.ts';
import { MemoryStorage, blockedStorage, stubGlobals, waitFor } from './helpers.ts';

type GaEvent = Record<string, unknown>;

const GA: AnalyticsConfig = { gaGameKey: 'game_key', gaSecretKey: 'secret_key' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const NOW = 1_765_000_000_000;
const NOW_SEC = NOW / 1000;
const ITCH = { target: 'itch', provider: 'standalone', buildVersion: '1.2.0', lang: 'en' } as const;
const PLAYHOP = { target: 'playhop', provider: 'playhop', buildVersion: '0.9.0', lang: 'ru' } as const;

const hmac = (body: string) => createHmac('sha256', GA.gaSecretKey as string).update(body).digest('base64');

/** A page `window` with what analytics touches; `fire(type, event)` calls the listeners it registered. */
function fakeWindow(extra: Record<string, unknown> = {}) {
  const listeners = new Map<string, Array<(ev: unknown) => void>>();
  const timers: Array<{ fn: () => void; ms: number }> = [];
  const cleared: number[] = [];
  const win: Record<string, unknown> = {
    location: { search: '' },
    innerWidth: 1280,
    innerHeight: 900,
    setInterval: (fn: () => void, ms: number) => timers.push({ fn, ms }),
    clearInterval: (id: number) => cleared.push(id),
    addEventListener: (type: string, fn: (ev: unknown) => void) => listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    ...extra,
  };
  const fire = (type: string, ev: unknown = {}) => {
    for (const fn of listeners.get(type) ?? []) fn(ev);
  };
  return { win, fire, timers, cleared };
}

function fakeDocument() {
  const listeners = new Map<string, Array<() => void>>();
  const doc = {
    visibilityState: 'visible',
    addEventListener: (type: string, fn: () => void) => listeners.set(type, [...(listeners.get(type) ?? []), fn]),
  };
  const fire = (type: string) => {
    for (const fn of listeners.get(type) ?? []) fn();
  };
  return { doc, fire };
}

/** A fake GameAnalytics REST API. `opts` can be changed between calls; every request is recorded. */
function fakeGa(initial: { ok?: boolean; enabled?: boolean; serverTs?: number; failInit?: boolean; failEvents?: boolean; holdInit?: boolean } = {}) {
  const opts = { ...initial };
  const requests: Array<{ url: string; body: string; auth: string; keepalive?: boolean }> = [];
  let releaseInit = () => {};
  const fetch = async (url: string, init: { body: string; headers: Record<string, string>; keepalive?: boolean }) => {
    requests.push({ url, body: init.body, auth: init.headers.Authorization, keepalive: init.keepalive });
    if (url.endsWith('/init')) {
      if (opts.failInit) throw new TypeError('Failed to fetch');
      if (opts.holdInit) await new Promise<void>((resolve) => { releaseInit = resolve; });
      return { ok: opts.ok ?? true, json: async () => ({ enabled: opts.enabled, server_ts: opts.serverTs }) };
    }
    if (opts.failEvents) throw new TypeError('Failed to fetch');
    return { ok: true, json: async () => ({}) };
  };
  return {
    opts,
    fetch,
    requests,
    inits: () => requests.filter((r) => r.url.endsWith('/init')).length,
    /** Event batches posted to /events, oldest first. */
    batches: () => requests.filter((r) => r.url.endsWith('/events')).map((r) => JSON.parse(r.body) as GaEvent[]),
    release: () => releaseInit(),
  };
}

/** A browser page set up for GameAnalytics: window, document, localStorage, fetch and a clock starting at NOW. */
function gaPage(
  t: TestContext,
  { config = GA as AnalyticsConfig | null, search = '', server = {} } = {},
) {
  const page = fakeWindow({ __ANALYTICS_CONFIG__: config, location: { search } });
  const doc = fakeDocument();
  const ga = fakeGa(server);
  const storage = new MemoryStorage();
  const clock = { now: NOW };
  t.mock.method(Date, 'now', () => clock.now);
  stubGlobals(t, { window: page.win, document: doc.doc, localStorage: storage, fetch: ga.fetch });
  return { page, doc, ga, storage, clock };
}

test('resolveAnalyticsBackend sends nothing without a usable config', () => {
  for (const cfg of [null, undefined, { ...GA, disabled: true }, { gaGameKey: 'only_the_key' }, {}]) {
    assert.equal(resolveAnalyticsBackend('itch', 'standalone', cfg), 'none', JSON.stringify(cfg));
  }
  for (const ymCounterId of [0, -3, 12.5, Number.NaN, '123']) {
    assert.equal(resolveAnalyticsBackend('playhop', 'playhop', { ymCounterId: ymCounterId as number }), 'none', String(ymCounterId));
  }
  assert.equal(resolveAnalyticsBackend('itch', 'playhop', { ymCounterId: 42 }), 'yandex_metrica', 'a live Playhop SDK on any build');
  assert.equal(resolveAnalyticsBackend('itch', 'poki', GA), 'none', 'a live Poki SDK on any build');
  assert.equal(resolveAnalyticsBackend('y8', 'standalone', GA), 'none');
  assert.equal(resolveAnalyticsBackend('itch', 'y8', GA), 'none');
  assert.equal(resolveAnalyticsBackend('gamepix', 'standalone', GA), 'none', 'GamePix bans external analytics');
  assert.equal(resolveAnalyticsBackend('itch', 'gamepix', GA), 'none');
  for (const network of ['gamedistribution', 'gamemonetize', 'playgama'] as const) {
    assert.equal(resolveAnalyticsBackend(network, 'standalone', GA), 'none');
    assert.equal(resolveAnalyticsBackend('itch', network, GA), 'none');
  }
  assert.equal(resolveAnalyticsBackend('gamejolt', 'standalone', GA), 'gameanalytics');
});

test('production host allow-list includes real portal iframe subdomains, not suffix lookalikes', async (t) => {
  for (const hostname of ['gamejolt.net', 'serve.gamejolt.net', 'cdn-files.gamejolt.net', 'play.itch.zone', 'foo.game-files.crazygames.com', 'evilgamejolt.net', 'gamejolt.net.evil.example', 'itch.zone']) {
    const { ga, page } = gaPage(t);
    page.win.location = { search: '', hostname };
    const a = createAnalytics({
      gamePrefix: 'demo',
      allowedHosts: ['gamejolt.net', '*.gamejolt.net', '*.itch.zone', '*.game-files.crazygames.com'],
    });
    const expected = !hostname.includes('evil') && hostname !== 'itch.zone';
    assert.equal(a.init(ITCH), expected ? 'gameanalytics' : 'none', hostname);
    await a.flush();
    assert.equal(ga.inits(), expected ? 1 : 0);
    a.resetForTest();
  }
});

test('player opt-out persists, drops queued events and aborts in-flight work; opt-in starts a fresh session', async (t) => {
  const { ga, page, storage } = gaPage(t, { server: { holdInit: true } });
  const a = createAnalytics({ gamePrefix: 'demo' });
  assert.equal(a.isEnabled(), true);
  a.setEnabled(true);
  a.init(ITCH);
  await waitFor(() => ga.inits() === 1, 'held GA init');
  a.trackEvent('queued');
  a.setEnabled(false);
  assert.equal(a.isEnabled(), false);
  assert.equal(a.getBackend(), 'none');
  assert.equal(storage.getItem('demo_analytics_disabled'), '1');
  assert.equal(page.cleared.length, 1);
  a.setEnabled(false);
  ga.release();
  await a.flush();
  assert.equal(ga.batches().length, 0);
  const reloaded = createAnalytics({ gamePrefix: 'demo' });
  assert.equal(reloaded.init(ITCH), 'none');
  a.trackError('runtime', 'still local');
  assert.deepEqual(a.getRecentErrors(), ['[runtime] still local']);
  ga.opts.holdInit = false;
  a.setEnabled(true);
  await a.flush();
  assert.equal(ga.inits(), 2);
  assert.equal(page.timers.length, 2);
  assert.equal(ga.batches().flat().some((event) => String(event.event_id).includes('queued')), false);
  a.resetForTest();
});

test('opting out before signing finishes prevents both init and event requests', async (t) => {
  const { ga } = gaPage(t);
  const a = createAnalytics({ gamePrefix: 'demo' });
  a.init(ITCH);
  a.setEnabled(false);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(ga.inits(), 0);
  a.setEnabled(true);
  await a.flush();
  await waitFor(() => ga.batches().length > 0, 'opt-in session flush');
  await new Promise((resolve) => setImmediate(resolve));
  const before = ga.batches().length;
  a.trackEvent('race');
  const pending = a.flush();
  await Promise.resolve();
  a.setEnabled(false);
  await pending;
  assert.equal(ga.batches().length, before);
});

test('opt-out works before init, without a browser and with blocked storage', (t) => {
  stubGlobals(t, { window: undefined, localStorage: blockedStorage });
  const a = createAnalytics({ gamePrefix: 'demo' });
  a.setEnabled(false);
  a.setEnabled(true);
  assert.equal(a.isEnabled(), true);
});

test('sanitizeGaPart makes GameAnalytics-safe, length-capped, never empty segments', () => {
  assert.equal(sanitizeGaPart('héllo wörld!!', 20), 'h_llo_w_rld_');
  assert.equal(sanitizeGaPart('a'.repeat(40)), 'a'.repeat(32));
  assert.equal(sanitizeGaPart('b'.repeat(80), 100), 'b'.repeat(64));
  assert.equal(sanitizeGaPart(''), 'unknown');
  assert.equal(sanitizeGaPart('abc', 0), 'unknown');
});

test('generateUuidV4 lowercases crypto.randomUUID and falls back to getRandomValues, then Math.random', (t) => {
  stubGlobals(t, { crypto: { randomUUID: () => 'ABCDEF01-2345-4678-89AB-CDEF01234567' } });
  assert.equal(generateUuidV4(), 'abcdef01-2345-4678-89ab-cdef01234567');

  stubGlobals(t, { crypto: { getRandomValues: (bytes: Uint8Array) => bytes.fill(0xff) } });
  assert.equal(generateUuidV4(), 'ffffffff-ffff-4fff-bfff-ffffffffffff');

  stubGlobals(t, { crypto: undefined });
  t.mock.method(Math, 'random', () => 0);
  assert.equal(generateUuidV4(), '00000000-0000-4000-8000-000000000000');
});

test('signGameAnalyticsBody refuses to sign without WebCrypto', async (t) => {
  stubGlobals(t, { crypto: {} });
  await assert.rejects(signGameAnalyticsBody('{}', 'secret'), /WebCrypto SubtleCrypto unavailable/);
});

test('buildGaBaseEvent stamps the current time with the server offset and clamps bad values', (t) => {
  t.mock.method(Date, 'now', () => NOW + 500);
  assert.deepEqual(
    buildGaBaseEvent({ userId: 'u1', sessionId: 's1', sessionNum: 0, device: 'mobile', build: '1.0 beta', tsOffsetSec: -30 }),
    {
      v: 2,
      user_id: 'u1',
      client_ts: NOW_SEC - 30,
      sdk_version: 'rest api v2',
      os_version: 'webgl 1.0',
      manufacturer: 'unknown',
      device: 'mobile',
      platform: 'webgl',
      session_id: 's1',
      session_num: 1,
      build: '1.0_beta',
    },
  );
  const epoch = buildGaBaseEvent({ userId: 'u', sessionId: 's', sessionNum: 3, device: 'desktop', build: 'b', tsOffsetSec: 0, nowMs: 0 });
  assert.equal(epoch.client_ts, 1_000_000_000, 'never earlier than GameAnalytics accepts');
});

test('analytics stays off outside a browser, without a config and in e2e runs, and then tracks nothing', async (t) => {
  stubGlobals(t, { fetch: () => assert.fail('no network request expected') });
  const offline = createAnalytics({ gamePrefix: 'demo' });
  assert.equal(offline.init(ITCH), 'none', 'no window');

  const ym: unknown[] = [];
  for (const page of [fakeWindow({ ym: (...args: unknown[]) => ym.push(args) }), fakeWindow({ __ANALYTICS_CONFIG__: GA, location: { search: '?e2e=1' } })]) {
    stubGlobals(t, { window: page.win });
    const a = createAnalytics({ gamePrefix: 'demo' });
    assert.equal(a.init(ITCH), 'none');
    a.trackEvent('x', { a: 1 }, 2);
    a.trackProgression('Start', 'w1');
    a.trackAd('revive', 'complete');
    a.trackMidgame(true);
    a.trackError('runtime', 'kept locally');
    await a.flush(true);
    assert.deepEqual(a.getRecentErrors(), ['[runtime] kept locally']);
  }
  assert.deepEqual(ym, []);
});

test('GameAnalytics: a session keeps the user id, counts sessions, signs /init and sends the queued user event', async (t) => {
  const { ga, storage } = gaPage(t, { server: { serverTs: NOW_SEC } });
  storage.setItem('demo_ga_snum_v1', '4');
  const first = createAnalytics({ gamePrefix: 'demo' });
  assert.equal(first.init(ITCH), 'gameanalytics');
  assert.equal(first.getBackend(), 'gameanalytics');
  await first.flush();

  const [init, events] = ga.requests;
  assert.equal(init.url, 'https://api.gameanalytics.com/v2/game_key/init');
  assert.deepEqual(JSON.parse(init.body), { platform: 'webgl', os_version: 'webgl 1.0', sdk_version: 'rest api v2' });
  assert.equal(init.auth, hmac(init.body));
  assert.equal(events.url, 'https://api.gameanalytics.com/v2/game_key/events');
  assert.equal(events.auth, hmac(events.body));
  assert.equal(events.keepalive, false);

  const userId = storage.getItem('demo_ga_uid_v1') ?? '';
  assert.match(userId, UUID);
  assert.equal(storage.getItem('demo_ga_snum_v1'), '5');
  const [user] = JSON.parse(events.body) as GaEvent[];
  assert.match(String(user.session_id), UUID);
  assert.deepEqual({ ...user, session_id: '<uuid>' }, {
    v: 2,
    category: 'user',
    user_id: userId,
    client_ts: NOW_SEC,
    sdk_version: 'rest api v2',
    os_version: 'webgl 1.0',
    manufacturer: 'unknown',
    device: 'desktop',
    platform: 'webgl',
    session_id: '<uuid>',
    session_num: 5,
    build: '1.2.0-itch',
  });

  const nextVisit = createAnalytics({ gamePrefix: 'demo' });
  nextVisit.init(ITCH);
  await nextVisit.flush();
  const [nextUser] = ga.batches()[1];
  assert.equal(nextUser.user_id, userId);
  assert.equal(nextUser.session_num, 6);
  assert.notEqual(nextUser.session_id, user.session_id);
});

test('GameAnalytics sessions start even when storage is blocked, missing or holds garbage', async (t) => {
  const { ga, storage } = gaPage(t);
  for (const stored of ['garbage', '-2']) {
    storage.setItem('demo_ga_snum_v1', stored);
    const a = createAnalytics({ gamePrefix: 'demo' });
    a.init(ITCH);
    await a.flush();
    assert.equal(ga.batches().at(-1)?.[0].session_num, 1, stored);
  }
  for (const unusable of [blockedStorage, undefined]) {
    stubGlobals(t, { localStorage: unusable });
    const a = createAnalytics({ gamePrefix: 'demo' });
    a.init(ITCH);
    await a.flush();
    const [user] = ga.batches().at(-1) ?? [];
    assert.equal(user.session_num, 1);
    assert.match(String(user.user_id), UUID);
  }
});

test('GameAnalytics sandbox keys and test analytics forced on in an e2e run use the sandbox API', async (t) => {
  const { ga } = gaPage(t, { config: { ...GA, gaGameKey: 'sandbox key/1', gaSandbox: true }, search: '?e2e=1&testAnalytics=1' });
  const a = createAnalytics({ gamePrefix: 'demo' });
  assert.equal(a.init(ITCH), 'gameanalytics');
  await a.flush();
  assert.deepEqual(ga.requests.map((r) => r.url), [
    'https://sandbox-api.gameanalytics.com/v2/sandbox%20key%2F1/init',
    'https://sandbox-api.gameanalytics.com/v2/sandbox%20key%2F1/events',
  ]);
});

test('GameAnalytics corrects event timestamps when the device clock is more than 10 s off', async (t) => {
  const { ga } = gaPage(t);
  const cases = [
    [NOW_SEC + 3_600, NOW_SEC + 3_600],
    [NOW_SEC - 11, NOW_SEC - 11],
    [NOW_SEC + 10, NOW_SEC],
  ];
  for (const [serverTs, expected] of cases) {
    ga.opts.serverTs = serverTs;
    const a = createAnalytics({ gamePrefix: 'demo' });
    a.init(ITCH);
    await a.flush();
    a.trackEvent('later');
    await a.flush();
    const [queuedBeforeInit, sentAfterInit] = ga.batches().slice(-2);
    assert.deepEqual([queuedBeforeInit[0].client_ts, sentAfterInit[0].client_ts], [expected, expected], `server_ts ${serverTs}`);
  }
});

test('GameAnalytics keeps events local when /init fails, is refused or reports the game disabled', async (t) => {
  const { ga } = gaPage(t);
  for (const server of [{ ok: false }, { enabled: false }, { failInit: true }]) {
    Object.assign(ga.opts, { ok: true, enabled: undefined, failInit: false }, server);
    const a = createAnalytics({ gamePrefix: 'demo' });
    a.init(ITCH);
    a.trackEvent('stays_local');
    await a.flush();
  }
  assert.equal(ga.inits(), 3);
  assert.deepEqual(ga.batches(), []);
});

test('GameAnalytics sends 15 queued events on its own and otherwise waits for a flush', async (t) => {
  const { ga } = gaPage(t);
  const a = createAnalytics({ gamePrefix: 'demo' });
  a.init(ITCH);
  await a.flush();

  for (let i = 0; i < 15; i++) a.trackEvent(`auto${i}`);
  await waitFor(() => ga.batches().length === 2, 'the automatic flush');
  assert.equal(ga.batches()[1].length, 15);

  for (let i = 0; i < 14; i++) a.trackEvent(`held${i}`);
  await a.flush();
  assert.deepEqual(ga.batches().map((b) => b.length), [1, 15, 14]);
});

test('GameAnalytics keeps the newest 60 events while /init is pending and sends at most 25 per request', async (t) => {
  const { ga } = gaPage(t, { server: { holdInit: true } });
  const a = createAnalytics({ gamePrefix: 'demo' });
  a.init(ITCH);
  for (let i = 0; i < 70; i++) a.trackEvent(`e${i}`);
  await waitFor(() => ga.inits() === 1, 'the /init request');
  ga.release();
  await a.flush();
  await waitFor(() => ga.batches().length === 2, 'the flush that /init starts');
  await a.flush();

  assert.deepEqual(ga.batches().map((b) => b.length).sort((x, y) => x - y), [10, 25, 25]);
  const sent = ga.batches().flat().map((e) => e.event_id).sort();
  assert.deepEqual(sent, Array.from({ length: 60 }, (_, i) => `demo:e${i + 10}`).sort());
});

test('GameAnalytics flushes every 15 s and when the page hides, ending the session once with keepalive', async (t) => {
  const { ga, page, doc, clock } = gaPage(t);
  const a = createAnalytics({ gamePrefix: 'demo' });
  a.init(ITCH);
  await a.flush();
  assert.deepEqual(page.timers.map((timer) => timer.ms), [15_000]);

  a.trackEvent('tick');
  page.timers[0].fn();
  await waitFor(() => ga.batches().length === 2, 'the periodic flush');
  assert.deepEqual(ga.batches()[1].map((e) => e.event_id), ['demo:tick']);

  doc.fire('visibilitychange');
  clock.now += 95_400;
  doc.doc.visibilityState = 'hidden';
  doc.fire('visibilitychange');
  await waitFor(() => ga.batches().length === 3, 'the session end');
  assert.deepEqual(ga.batches()[2].map((e) => [e.category, e.length]), [['session_end', 95]]);
  assert.equal(ga.requests.at(-1)?.keepalive, true);

  a.trackEvent('after_hide');
  page.fire('pagehide');
  await waitFor(() => ga.batches().length === 4, 'the pagehide flush');
  assert.deepEqual(ga.batches()[3].map((e) => e.event_id), ['demo:after_hide'], 'the session ends only once');
  assert.equal(ga.requests.at(-1)?.keepalive, true);

  const marathon = createAnalytics({ gamePrefix: 'demo' });
  marathon.init(ITCH);
  await marathon.flush();
  clock.now += 3 * 86_400_000;
  await marathon.flush(true);
  assert.deepEqual(ga.batches().at(-1)?.map((e) => e.length), [172_800], 'GameAnalytics caps a session at 2 days');
});

test('GameAnalytics never sends an event twice when flushes overlap, and drops a batch the network refuses', async (t) => {
  const { ga } = gaPage(t);
  const a = createAnalytics({ gamePrefix: 'demo' });
  a.init(ITCH);
  a.trackEvent('once');
  await Promise.all([a.flush(), a.flush()]);
  assert.deepEqual(ga.batches().map((b) => b.map((e) => e.event_id ?? e.category)), [['user', 'demo:once']]);

  ga.opts.failEvents = true;
  a.trackEvent('lost');
  await a.flush();
  ga.opts.failEvents = false;
  await a.flush();
  assert.equal(ga.batches().flat().filter((e) => e.event_id === 'demo:lost').length, 1, 'tried once, not retried');
});

test('GameAnalytics design and progression events carry sanitized, prefixed ids, params and finite values', async (t) => {
  const { ga } = gaPage(t);
  const a = createAnalytics({ gamePrefix: 'Fate Legion' });
  a.init(ITCH);
  a.trackEvent('level up!', { world: 'Ice Cave', stage: 3, hard: true }, 120);
  a.trackEvent('shop_open');
  a.trackEvent('no_params', {}, Number.NaN);
  a.trackEvent('y'.repeat(30), { a: 'z'.repeat(30), b: 'w'.repeat(30) });
  a.trackProgression('Start', 'World 1');
  a.trackProgression('Complete', 'World 1', 'Level 2', 99.6);
  a.trackProgression('Fail', 'World 1', 'Boss', Number.POSITIVE_INFINITY);
  await a.flush();

  const sent = ga.batches()[0].filter((e) => e.category !== 'user');
  assert.deepEqual(sent.map(({ category, event_id, value, score }) => ({ category, event_id, value, score })), [
    { category: 'design', event_id: 'Fate_Legion:level_up_:Ice_Cave:3', value: 120, score: undefined },
    { category: 'design', event_id: 'Fate_Legion:shop_open', value: undefined, score: undefined },
    { category: 'design', event_id: 'Fate_Legion:no_params', value: undefined, score: undefined },
    { category: 'design', event_id: `Fate_Legion:${'y'.repeat(20)}:${'z'.repeat(20)}:${'w'.repeat(20)}`.slice(0, 64), value: undefined, score: undefined },
    { category: 'progression', event_id: 'Start:World_1', value: undefined, score: undefined },
    { category: 'progression', event_id: 'Complete:World_1:Level_2', value: undefined, score: 100 },
    { category: 'progression', event_id: 'Fail:World_1:Boss', value: undefined, score: undefined },
  ]);
});

test('GameAnalytics ad events: completes, blocks and errors are sent at once, other stages ride along', async (t) => {
  const { ga } = gaPage(t);
  const a = createAnalytics({ gamePrefix: 'demo' });
  a.init(ITCH);
  await a.flush();

  a.trackAd('revive', 'start');
  a.trackMidgame(true);
  a.trackMidgame(false);
  a.trackAd('revive', 'complete');
  await waitFor(() => ga.batches().length === 2, 'the flush after complete');
  a.trackAd('chest', 'blocked');
  await waitFor(() => ga.batches().length === 3, 'the flush after blocked');
  a.trackAd('chest', 'error');
  await waitFor(() => ga.batches().length === 4, 'the flush after error');
  a.trackAd('chest', 'skip');
  a.trackAd('Shop Bonus!', 'impression');
  await a.flush();

  assert.deepEqual(ga.batches().slice(1).map((b) => b.map((e) => e.event_id)), [
    ['ad:revive:start', 'ad:midgame:shown', 'ad:midgame:skipped', 'ad:revive:complete'],
    ['ad:chest:blocked'],
    ['ad:chest:error'],
    ['ad:chest:skip', 'ad:Shop_Bonus_:impression'],
  ]);
});

test('GameAnalytics error events: severity by type, deduplicated, at most 10 per session, sent at once', async (t) => {
  const { ga } = gaPage(t);
  const a = createAnalytics({ gamePrefix: 'demo' });
  a.init(ITCH);
  await a.flush();

  a.trackError('webgl_lost', 'Context lost', 'battle');
  a.trackError('webgl_lost', 'Context lost', 'battle');
  a.trackError('runtime', '');
  a.trackError('pageerror', 'x'.repeat(600), 'map');
  for (let i = 0; i < 10; i++) a.trackError('react_error', `Render failed ${i}`);
  const sentErrors = () => ga.batches().flat().filter((e) => e.category === 'error');
  await waitFor(() => sentErrors().length === 10, 'ten error events');
  await a.flush();

  assert.equal(sentErrors().length, 10, 'errors past the 10th are not sent');
  assert.deepEqual(sentErrors().slice(0, 4).map(({ severity, message }) => ({ severity, message })), [
    { severity: 'warning', message: '[webgl_lost @ battle] Context lost' },
    { severity: 'error', message: '[runtime] runtime' },
    { severity: 'error', message: `[pageerror @ map] ${'x'.repeat(300)}` },
    { severity: 'error', message: '[react_error] Render failed 0' },
  ]);
  assert.deepEqual(a.getRecentErrors(), ['[react_error] Render failed 7', '[react_error] Render failed 8', '[react_error] Render failed 9']);
});

test('init starts a session only once; later calls re-read the config and build but start no other session', async (t) => {
  const { ga, page } = gaPage(t, { config: null });
  const late = createAnalytics({ gamePrefix: 'demo' });
  assert.equal(late.init(ITCH), 'none');
  page.win.__ANALYTICS_CONFIG__ = GA;
  assert.equal(late.init(ITCH), 'gameanalytics');
  late.trackEvent('queued');
  await late.flush();
  assert.deepEqual(ga.requests, [], 'no session was started, so nothing is sent');

  const twice = createAnalytics({ gamePrefix: 'demo' });
  twice.init(ITCH);
  await twice.flush();
  twice.init({ ...ITCH, buildVersion: '1.3.0' });
  twice.trackEvent('after');
  await twice.flush();
  assert.equal(ga.inits(), 1);
  assert.equal(ga.batches().at(-1)?.[0].build, '1.3.0-itch');
});

test('resetForTest stops the flush timer and clears the session so a fresh one can start', async (t) => {
  const { ga, page } = gaPage(t);
  const a = createAnalytics({ gamePrefix: 'demo' });
  a.init(ITCH);
  await a.flush();
  a.trackError('runtime', 'before reset');
  await waitFor(() => ga.batches().length === 2, 'the error flush');

  a.resetForTest();
  assert.deepEqual(page.cleared, [1]);
  assert.equal(a.getBackend(), 'none');
  assert.deepEqual(a.getRecentErrors(), []);
  a.resetForTest();
  assert.deepEqual(page.cleared, [1], 'nothing left to clear');

  assert.equal(a.init(ITCH), 'gameanalytics');
  await a.flush();
  assert.equal(ga.inits(), 2, 'a fresh session');
  assert.equal(page.timers.length, 2, 'the periodic flush restarts for the new session');
});

test('Yandex Metrica: init sends visit params and every tracker reaches a prefixed goal', async (t) => {
  const calls: unknown[] = [];
  const page = fakeWindow({ __ANALYTICS_CONFIG__: { ymCounterId: 777 }, innerWidth: 400, innerHeight: 800, ym: (...args: unknown[]) => calls.push(args) });
  stubGlobals(t, { window: page.win, fetch: () => assert.fail('Metrica builds never call fetch') });
  const a = createAnalytics({ gamePrefix: 'sg' });
  assert.equal(a.init(PLAYHOP), 'yandex_metrica');
  a.trackEvent('battle_won', { turn: 12 });
  a.trackProgression('Complete', 'ch1', 'b2', 300);
  a.trackAd('revive', 'complete');
  a.trackMidgame(false);
  a.trackError('pageerror', 'Boom', 'map');
  a.trackError('runtime', 'Late');
  await a.flush(true);

  assert.deepEqual(calls, [
    [777, 'params', { portal: 'playhop', build: '0.9.0-playhop', lang: 'ru', device: 'mobile' }],
    [777, 'reachGoal', 'sg_battle_won', { turn: 12 }],
    [777, 'reachGoal', 'sg_prog_complete', { p1: 'ch1', p2: 'b2', score: 300 }],
    [777, 'reachGoal', 'sg_ad_event', { placement: 'revive', stage: 'complete' }],
    [777, 'reachGoal', 'sg_midgame_ad', { shown: false }],
    [777, 'reachGoal', 'sg_error', { type: 'pageerror', phase: 'map', msg: 'Boom' }],
    [777, 'reachGoal', 'sg_error', { type: 'runtime', phase: 'runtime', msg: 'Late' }],
  ]);
});

test('Yandex Metrica calls are skipped while ym is blocked and swallowed when it throws', (t) => {
  const page = fakeWindow({ __ANALYTICS_CONFIG__: { ymCounterId: 777 } });
  stubGlobals(t, { window: page.win });
  const blocked = createAnalytics({ gamePrefix: 'sg' });
  assert.equal(blocked.init(PLAYHOP), 'yandex_metrica');
  assert.doesNotThrow(() => blocked.trackEvent('x'));

  page.win.ym = () => {
    throw new Error('metrica bug');
  };
  const throwing = createAnalytics({ gamePrefix: 'sg' });
  assert.doesNotThrow(() => throwing.init(PLAYHOP));
  assert.doesNotThrow(() => throwing.trackEvent('x'));
});

test('the device bucket follows the shorter side of the viewport; a zero-sized frame counts as 1280x720', (t) => {
  const devices: unknown[] = [];
  const ym = (_id: number, _method: string, params: { device: string }) => devices.push(params.device);
  for (const [innerWidth, innerHeight] of [[1920, 1080], [1024, 768], [844, 390], [0, 0]]) {
    stubGlobals(t, { window: fakeWindow({ __ANALYTICS_CONFIG__: { ymCounterId: 1 }, innerWidth, innerHeight, ym }).win });
    createAnalytics({ gamePrefix: 'g' }).init(PLAYHOP);
  }
  assert.deepEqual(devices, ['desktop', 'tablet', 'mobile', 'tablet']);
});

test('global error handlers report page errors and unhandled rejections with the current phase, bound once', (t) => {
  assert.doesNotThrow(() => createAnalytics({ gamePrefix: 'g' }).bindGlobalErrorHandlers(), 'no window: nothing to bind');

  const goals: unknown[] = [];
  const ym = (_id: number, method: string, _goal: string, params: unknown) => {
    if (method === 'reachGoal') goals.push(params);
  };
  const page = fakeWindow({ __ANALYTICS_CONFIG__: { ymCounterId: 5 }, ym });
  stubGlobals(t, { window: page.win });
  const a = createAnalytics({ gamePrefix: 'g' });
  a.init(PLAYHOP);
  let phase: string | undefined = 'boot';
  a.bindGlobalErrorHandlers(() => phase);
  a.bindGlobalErrorHandlers(() => 'bound twice');
  page.fire('error', { message: 'x is undefined' });
  phase = undefined;
  page.fire('error', { message: '' });
  page.fire('unhandledrejection', { reason: new Error('fetch failed') });
  page.fire('unhandledrejection', { reason: 404 });
  page.fire('unhandledrejection', { reason: null });
  assert.deepEqual(goals, [
    { type: 'pageerror', phase: 'boot', msg: 'x is undefined' },
    { type: 'pageerror', phase: 'runtime', msg: 'Unhandled error' },
    { type: 'unhandledrejection', phase: 'runtime', msg: 'fetch failed' },
    { type: 'unhandledrejection', phase: 'runtime', msg: '404' },
    { type: 'unhandledrejection', phase: 'runtime', msg: 'Unhandled rejection' },
  ]);

  const withoutPhase = createAnalytics({ gamePrefix: 'g' });
  withoutPhase.bindGlobalErrorHandlers();
  page.fire('error', { message: 'late' });
  assert.deepEqual(withoutPhase.getRecentErrors(), ['[pageerror@runtime] late']);
});
