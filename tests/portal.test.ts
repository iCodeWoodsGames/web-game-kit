import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestContext } from 'node:test';
import type { PlatformAnalytics } from '../src/analytics.ts';
import { PortalBridge, createPortalBridge, detectLangFromCode, safeStorage } from '../src/portal.ts';
import type { PortalBridgeOptions } from '../src/portal.ts';
import { MemoryStorage, blockedStorage, stubGlobals } from './helpers.ts';

type Callbacks = Record<string, (arg?: unknown) => void>;

/** A bridge initialised on a page whose `window` is `win` (where the portal SDK globals live). */
async function bridgeOn(t: TestContext, win: Record<string, unknown>, opts?: PortalBridgeOptions): Promise<PortalBridge> {
  stubGlobals(t, { window: win });
  if (win.GamePix) t.mock.method(performance, 'now', () => gpClock);
  const bridge = new PortalBridge(opts);
  await bridge.init();
  return bridge;
}

/** Records the ad funnel the bridge reports to analytics. */
function funnelSpy() {
  const events: string[] = [];
  const analytics = {
    trackAd: (placement: string, stage: string) => events.push(`${placement}:${stage}`),
    trackMidgame: (shown: boolean) => events.push(`midgame:${shown ? 'shown' : 'skipped'}`),
  } as unknown as PlatformAnalytics;
  return { events, analytics };
}

/** Lets every pending promise callback run (the SDK fakes here settle through microtasks only). */
const settle = () => new Promise((resolve) => setImmediate(resolve));

async function isPending(promise: Promise<unknown>): Promise<boolean> {
  const marker = Symbol('pending');
  return (await Promise.race([promise, settle().then(() => marker)])) === marker;
}

test('detectLangFromCode maps portal locales onto the kit languages, ignoring case', () => {
  assert.equal(detectLangFromCode('ZH-Hant'), 'zh');
  assert.equal(detectLangFromCode('ru'), 'ru');
  assert.equal(detectLangFromCode('be-BY'), 'ru');
  assert.equal(detectLangFromCode('PT'), 'pt');
  assert.equal(detectLangFromCode('en-GB'), 'en');
  for (const missing of ['', null, undefined]) assert.equal(detectLangFromCode(missing), 'en');
});

test('safeStorage distinguishes a stale save from a session-only write', (t) => {
  const full = new MemoryStorage();
  full.setItem('older_save', 'old');
  full.setItem = () => { throw new Error('QuotaExceededError'); };
  stubGlobals(t, { window: {}, localStorage: full });

  assert.equal(safeStorage.set('older_save', 'new'), 'failed');
  assert.equal(safeStorage.get('older_save'), 'old');
  assert.equal(safeStorage.set('new_save', 'new'), 'session');
  assert.equal(safeStorage.get('new_save'), 'new');
});

test('safeStorage reports a save in CrazyGames even if local storage is blocked', (t) => {
  const data = new MemoryStorage();
  stubGlobals(t, { window: { CrazyGames: { SDK: { data } } }, localStorage: blockedStorage });
  assert.equal(safeStorage.set('cloud_only', '1'), 'saved');
  assert.equal(data.getItem('cloud_only'), '1');
});

test('safeStorage writes everywhere and reads CrazyGames data first, then localStorage, then memory', (t) => {
  const cgData = new MemoryStorage();
  const local = new MemoryStorage();
  stubGlobals(t, { window: { CrazyGames: { SDK: { data: cgData } } }, localStorage: local });

  assert.equal(safeStorage.set('order_k', 'saved'), 'saved');
  assert.equal(cgData.getItem('order_k'), 'saved');
  assert.equal(local.getItem('order_k'), 'saved');

  cgData.setItem('order_k', 'cloud');
  assert.equal(safeStorage.get('order_k'), 'cloud');
  cgData.removeItem('order_k');
  local.setItem('order_k', 'local');
  assert.equal(safeStorage.get('order_k'), 'local');
  local.removeItem('order_k');
  assert.equal(safeStorage.get('order_k'), 'saved', 'the in-memory copy outlives both stores');

  safeStorage.set('order_k', 'again');
  safeStorage.remove('order_k');
  assert.equal(cgData.getItem('order_k'), null);
  assert.equal(local.getItem('order_k'), null);
  assert.equal(safeStorage.get('order_k'), null);
});

test('safeStorage falls through a CrazyGames data API that has no value or no getItem', (t) => {
  const local = new MemoryStorage();
  local.setItem('cg_partial_k', 'local');
  stubGlobals(t, { window: { CrazyGames: { SDK: { data: { setItem() {} } } } }, localStorage: local });
  assert.equal(safeStorage.get('cg_partial_k'), 'local');
});

test('safeStorage keeps working from memory when every backing store throws', (t) => {
  stubGlobals(t, {
    window: { CrazyGames: { SDK: { data: blockedStorage } } },
    localStorage: blockedStorage,
    sessionStorage: blockedStorage,
  });
  assert.equal(safeStorage.set('blocked_k', 'v1'), 'session');
  assert.equal(safeStorage.get('blocked_k'), 'v1');
  safeStorage.remove('blocked_k');
  assert.equal(safeStorage.get('blocked_k'), null);

  safeStorage.setSession('blocked_session_k', 's1');
  assert.equal(safeStorage.getSession('blocked_session_k'), 's1');
});

test('safeStorage session values use sessionStorage when it exists and memory otherwise', (t) => {
  const session = new MemoryStorage();
  stubGlobals(t, { sessionStorage: session });
  safeStorage.setSession('session_k', 'first');
  assert.equal(session.getItem('session_k'), 'first');
  session.setItem('session_k', 'from-storage');
  assert.equal(safeStorage.getSession('session_k'), 'from-storage');
  session.removeItem('session_k');
  assert.equal(safeStorage.getSession('session_k'), 'first');

  stubGlobals(t, { sessionStorage: undefined });
  safeStorage.setSession('memory_session_k', 'm');
  assert.equal(safeStorage.getSession('memory_session_k'), 'm');
  assert.equal(safeStorage.getSession('never_set_k'), null);
});

test('a standalone build gates ads, IAP and outbound links by its build target', (t) => {
  // [supportsAds, isAdBlocked, supportsIap, supportsExternalLinks]
  const expected = {
    itch: [false, false, false, true],
    dev: [true, false, true, true],
    poki: [true, true, false, false],
    crazygames: [true, true, false, false],
    playhop: [true, true, true, false],
    y8: [false, false, false, false],
    gamejolt: [false, false, false, true],
  };
  for (const [target, gates] of Object.entries(expected)) {
    stubGlobals(t, { window: { __PORTAL_TARGET__: target } });
    const bridge = createPortalBridge();
    assert.equal(bridge.getTarget(), target);
    assert.equal(bridge.hasLiveAds(), false);
    assert.deepEqual(
      [bridge.supportsAds(), bridge.isAdBlocked(), bridge.supportsIap(), bridge.supportsExternalLinks()],
      gates,
      target,
    );
  }
});

function y8Page(sdk: Record<string, unknown>, config: unknown = { appId: 'app', gameId: 'game' }) {
  const events = new EventTarget();
  const win: Record<string, unknown> = {
    __PORTAL_TARGET__: 'y8',
    __Y8_CONFIG__: config,
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    y8: { sdk: () => sdk, emitReadyEvent: () => events.dispatchEvent(new Event('y8sdk.ready')) },
  };
  return { win, events };
}

test('Y8 init handles SDK ready before/after init, disables automatic login, and enables ads only with a game ID', async (t) => {
  const calls: unknown[] = [];
  const sdk = { init: (...args: unknown[]) => calls.push(args), showAd: async () => {} };
  const page = y8Page(sdk);
  const bridge = await bridgeOn(t, page.win);
  assert.deepEqual(calls, [[{ appId: 'app', autoLogin: false }, { gameId: 'game' }]]);
  assert.deepEqual([bridge.provider, bridge.sdkReady, bridge.hasLiveAds(), bridge.pacesAdsItself(), bridge.supportsExternalLinks()], ['y8', true, true, true, false]);

  const adFree = await bridgeOn(t, page.win, { y8: { appId: 'override' } });
  assert.deepEqual(calls.at(-1), [{ appId: 'override', autoLogin: false }, undefined]);
  assert.equal(adFree.hasLiveAds(), false);
  assert.deepEqual(await adFree.requestRewardedAd('bonus'), { rewarded: false, reason: 'unavailable' });
  assert.equal(await adFree.requestMidgameAd(), false);

  const late = y8Page(sdk);
  const global = late.win.y8;
  delete late.win.y8;
  stubGlobals(t, { window: late.win });
  const delayed = createPortalBridge();
  const pending = delayed.init();
  late.win.y8 = global;
  late.events.dispatchEvent(new Event('y8sdk.ready'));
  await pending;
  assert.equal(delayed.provider, 'y8');
});

test('Y8 missing configuration, init failures and load/init timeouts stay playable without ads', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const config of [undefined, {}, { appId: '' }]) {
    const page = y8Page({ init() {} }, null);
    page.win.__Y8_CONFIG__ = config;
    const bridge = await bridgeOn(t, page.win);
    assert.deepEqual([bridge.provider, bridge.sdkReady], ['standalone', false]);
  }
  for (const init of [() => Promise.reject(new Error('offline')), () => { throw new Error('SDK bug'); }]) {
    const bridge = await bridgeOn(t, y8Page({ init }).win);
    assert.equal(bridge.provider, 'standalone');
    assert.equal(bridge.isAdBlocked(), true);
  }
  for (const loaded of [false, true]) {
    const page = y8Page({ init: () => new Promise(() => {}) });
    if (!loaded) delete page.win.y8;
    stubGlobals(t, { window: page.win });
    const bridge = createPortalBridge({ initTimeoutMs: 100 });
    const pending = bridge.init();
    await settle();
    t.mock.timers.tick(100);
    await pending;
    assert.equal(bridge.sdkReady, false);
  }
  const noAdsApi = await bridgeOn(t, y8Page({ init() {} }).win);
  assert.equal(noAdsApi.hasLiveAds(), false);
  const errors: string[] = [];
  const analytics = { trackError: (_type: string, message: string) => errors.push(message) } as unknown as PlatformAnalytics;
  await bridgeOn(t, y8Page({ init: () => { throw new Error('SDK failed'); } }).win, { analytics });
  assert.match(errors[0], /SDK failed/);
  stubGlobals(t, { window: undefined });
  assert.equal(createPortalBridge({ defaultTarget: 'y8' }).supportsAds(), false);
  assert.equal(createPortalBridge({ defaultTarget: 'y8', y8: { appId: 'app', gameId: 'id' } }).supportsAds(), true);
  const brokenFactory = y8Page({ init() {} });
  brokenFactory.win.y8 = { sdk: () => { throw new Error('SDK unavailable'); }, emitReadyEvent: () => brokenFactory.events.dispatchEvent(new Event('y8sdk.ready')) };
  assert.equal((await bridgeOn(t, brokenFactory.win)).sdkReady, false);
});

test('a slow Y8 SDK holds init() only until sdkLoadTimeoutMs, then attaches late exactly once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const errors: string[] = [];
  const analytics = { trackError: (_type: string, message: string) => errors.push(message) } as unknown as PlatformAnalytics;
  const calls: unknown[] = [];
  const page = y8Page({ init: (...args: unknown[]) => calls.push(args), showAd: async () => {} });
  const global = page.win.y8;
  delete page.win.y8;
  stubGlobals(t, { window: page.win });
  const bridge = createPortalBridge({ initTimeoutMs: 60_000, analytics });
  const late: string[] = [];
  bridge.setHooks({ onAdPause() {}, onLateSdkReady: (provider) => late.push(provider) });
  let resolved = false;
  const pending = bridge.init().then(() => { resolved = true; });
  t.mock.timers.tick(4_999);
  await settle();
  assert.equal(resolved, false);
  t.mock.timers.tick(1);
  await pending;
  assert.deepEqual([bridge.provider, bridge.sdkReady, bridge.hasLiveAds()], ['standalone', false, false]);
  assert.match(errors[0], /not ready after 5000ms/);

  page.win.y8 = global;
  page.events.dispatchEvent(new Event('y8sdk.ready'));
  await settle();
  page.events.dispatchEvent(new Event('y8sdk.ready'));
  await settle();
  assert.deepEqual(late, ['y8']);
  assert.deepEqual(calls, [[{ appId: 'app', autoLogin: false }, { gameId: 'game' }]]);
  assert.deepEqual([bridge.provider, bridge.sdkReady, bridge.hasLiveAds()], ['y8', true, true]);

  for (const hooks of [undefined, { onAdPause() {} }]) {
    const quiet = y8Page({ init() {} });
    const sdk = quiet.win.y8;
    delete quiet.win.y8;
    stubGlobals(t, { window: quiet.win });
    const noHook = createPortalBridge({ sdkLoadTimeoutMs: 10 });
    if (hooks) noHook.setHooks(hooks);
    const waiting = noHook.init();
    t.mock.timers.tick(10);
    await waiting;
    quiet.win.y8 = sdk;
    quiet.events.dispatchEvent(new Event('y8sdk.ready'));
    await settle();
    assert.equal(noHook.provider, 'y8');
  }

  const failing = y8Page({ init: () => Promise.reject(new Error('offline')) });
  const failingSdk = failing.win.y8;
  delete failing.win.y8;
  stubGlobals(t, { window: failing.win });
  const failed = createPortalBridge({ sdkLoadTimeoutMs: 10, analytics });
  failed.setHooks({ onAdPause() {}, onLateSdkReady: (provider) => late.push(provider) });
  const failedInit = failed.init();
  t.mock.timers.tick(10);
  await failedInit;
  failing.win.y8 = failingSdk;
  failing.events.dispatchEvent(new Event('y8sdk.ready'));
  await settle();
  assert.deepEqual([failed.provider, late], ['standalone', ['y8']]);
  assert.match(errors.at(-1)!, /initialization failed or timed out/);

  await bridgeOn(t, y8Page({ init() {} }, {}).win, { analytics });
  assert.match(errors.at(-1)!, /requires an appId/);
});

test('async SDK tags may load later; missing SDKs stop waiting at initTimeoutMs', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const target of ['crazygames', 'poki', 'playhop', 'gamepix']) {
    const win: Record<string, unknown> = { __PORTAL_TARGET__: target };
    stubGlobals(t, { window: win });
    const bridge = createPortalBridge({ initTimeoutMs: 50 });
    const pending = bridge.init();
    t.mock.timers.tick(25);
    await settle();
    if (target === 'crazygames') win.CrazyGames = { SDK: {} };
    if (target === 'poki') win.PokiSDK = {};
    if (target === 'playhop') win.YaGames = { init: async () => ({}) };
    if (target === 'gamepix') win.GamePix = {};
    t.mock.timers.tick(25);
    await pending;
    assert.equal(bridge.provider, target);
  }
  stubGlobals(t, { window: { __PORTAL_TARGET__: 'poki' } });
  const missing = createPortalBridge({ initTimeoutMs: 10 });
  const pending = missing.init();
  t.mock.timers.tick(10);
  await pending;
  assert.equal(missing.provider, 'standalone');
});

test('Y8 rewarded and midgame results follow callbacks, not promise fulfillment, and skipped ads never pause', async (t) => {
  type Ad = {
    type: string; beforeAd(): void; afterAd(): void; beforeReward(show: () => void): void;
    adViewed(): void; adBreakDone(info: { breakStatus: string }): void;
  };
  let respond: (ad: Ad) => void = () => {};
  const sdk = { init() {}, showAd: async (ad: Ad) => respond(ad) };
  const spy = funnelSpy();
  const bridge = await bridgeOn(t, y8Page(sdk).win, { analytics: spy.analytics });
  const pauses: boolean[] = [];
  bridge.setHooks({ onAdPause: (active) => pauses.push(active) });
  bridge.gameplayStart();
  respond = (ad) => { ad.adBreakDone({ breakStatus: 'frequencyCapped' }); };
  assert.equal(await bridge.requestMidgameAd(), false);
  assert.deepEqual(pauses, []);
  respond = (ad) => {
    assert.equal(ad.type, 'reward');
    ad.beforeReward(() => {});
    ad.beforeAd();
    ad.adViewed();
    ad.afterAd();
    ad.adBreakDone({ breakStatus: 'viewed' });
  };
  assert.deepEqual(await bridge.requestRewardedAd('bonus'), { rewarded: true, reason: 'completed' });
  assert.deepEqual(pauses, [true, false]);
  respond = (ad) => ad.adBreakDone({ breakStatus: 'viewed' });
  assert.equal((await bridge.requestRewardedAd('bonus')).rewarded, false, 'a status without adViewed grants nothing');
  for (const status of ['dismissed', 'noAdPreloaded', 'error', 'notReady']) {
    respond = (ad) => ad.adBreakDone({ breakStatus: status });
    assert.equal((await bridge.requestRewardedAd('bonus')).rewarded, false);
  }
  respond = (ad) => { ad.beforeAd(); ad.adBreakDone({ breakStatus: 'dismissed' }); };
  assert.equal(await bridge.requestMidgameAd({ nowMs: 1000 }), true);
  assert.equal(await bridge.requestMidgameAd({ nowMs: 1001 }), true, 'Y8 paces its own ads');
  assert.equal(bridge.adInProgress, false);
});

test('Y8 timeouts and rejected requests release the UI; late callbacks cannot pause or reward', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let saved: { beforeAd(): void; beforeReward(show: () => void): void; adViewed(): void; afterAd(): void; adBreakDone(info: { breakStatus: string }): void };
  let failure = false;
  const errors: string[] = [];
  const analytics = { ...funnelSpy().analytics, trackError: (_type: string, message: string) => errors.push(message) } as unknown as PlatformAnalytics;
  const bridge = await bridgeOn(t, y8Page({
    init() {},
    showAd: (ad: typeof saved) => { saved = ad; return failure ? Promise.reject(new Error('offline')) : Promise.resolve(); },
  }).win, { adTimeoutMs: 10, analytics });
  const pauses: boolean[] = [];
  bridge.setHooks({ onAdPause: (active) => pauses.push(active) });
  const pending = bridge.requestRewardedAd('bonus');
  await settle();
  saved!.beforeAd();
  t.mock.timers.tick(10);
  assert.deepEqual(await pending, { rewarded: false, reason: 'error' });
  saved!.beforeAd();
  saved!.beforeReward(() => assert.fail('must not show an expired request'));
  saved!.adViewed();
  saved!.afterAd();
  saved!.adBreakDone({ breakStatus: 'viewed' });
  assert.deepEqual(pauses, [true, false]);
  failure = true;
  assert.equal((await bridge.requestRewardedAd('bonus')).reason, 'error');
  assert.equal(errors.length, 1);
  assert.equal(bridge.adInProgress, false);
});

test('getTarget falls back to defaultTarget (itch unless configured) when the build is not annotated', (t) => {
  assert.equal(createPortalBridge({ defaultTarget: 'dev' }).getTarget(), 'dev', 'no window at all');
  stubGlobals(t, { window: {} });
  assert.equal(createPortalBridge().getTarget(), 'itch');
  assert.equal(createPortalBridge({ defaultTarget: 'crazygames' }).getTarget(), 'crazygames');
});

test('init without a window (Node, workers) stays standalone and returns no language', async () => {
  const bridge = createPortalBridge();
  assert.equal(await bridge.init(), null);
  assert.deepEqual([bridge.provider, bridge.sdkReady], ['standalone', false]);
});

test('init runs once; without a portal SDK the bridge stays standalone', async (t) => {
  const win: Record<string, unknown> = {};
  const bridge = await bridgeOn(t, win);
  assert.deepEqual([bridge.provider, bridge.sdkReady], ['standalone', false]);

  let pokiInits = 0;
  win.PokiSDK = { init: async () => { pokiInits += 1; } };
  assert.equal(await bridge.init(), null);
  assert.equal(bridge.provider, 'standalone', 'an SDK that appears later is not picked up');
  assert.equal(pokiInits, 0);
});

test('Playhop init: language from the SDK, cloud save handed to the game, known purchases restored', async (t) => {
  const calls: unknown[] = [];
  const sdk = {
    environment: { i18n: { lang: 'be' } },
    getPlayer: async (opts: unknown) => {
      calls.push(['getPlayer', opts]);
      return {
        getData: async (keys: string[]) => {
          calls.push(['getData', keys]);
          return { slot_a: '{"lvl":7}' };
        },
      };
    },
    getPayments: async (opts: unknown) => {
      calls.push(['getPayments', opts]);
      return { getPurchases: async () => [{ productID: 'no_ads' }, { productID: 'gems_old' }, {}, { productID: 'gems_100' }] };
    },
  };
  stubGlobals(t, { window: { YaGames: { init: async () => sdk } } });
  const bridge = createPortalBridge({ cloudSaveKey: 'slot_a', validIapIds: ['no_ads', 'gems_100'] as const });
  const saves: string[] = [];
  const restored: string[][] = [];
  bridge.setHooks({ onAdPause() {}, onCloudSaveLoaded: (raw) => saves.push(raw), onIapRestored: (ids) => restored.push(ids) });

  assert.equal(await bridge.init(), 'ru');
  assert.deepEqual(
    [bridge.provider, bridge.sdkReady, bridge.hasLiveAds(), bridge.pacesAdsItself(), bridge.supportsIap()],
    ['playhop', true, true, false, true],
  );
  assert.deepEqual(calls, [['getPlayer', { scopes: false }], ['getData', ['slot_a']], ['getPayments', { signed: false }]]);
  assert.deepEqual(saves, ['{"lvl":7}']);
  assert.deepEqual(restored, [['no_ads', 'gems_100']]);
});

test('Playhop init restores every purchase when no IAP ids are configured, skipping entries without an id', async (t) => {
  const sdk = { getPayments: async () => ({ getPurchases: async () => [{ productID: 'a' }, { productID: '' }, { productID: 'b' }] }) };
  stubGlobals(t, { window: { YaGames: { init: async () => sdk } } });
  const bridge = createPortalBridge();
  const restored: string[][] = [];
  bridge.setHooks({ onAdPause() {}, onIapRestored: (ids) => restored.push(ids) });
  assert.equal(await bridge.init(), null, 'the SDK reported no language');
  assert.deepEqual(restored, [['a', 'b']]);
});

test('Playhop init tolerates guest players, missing payments and saves that are not strings', async (t) => {
  const fired: string[] = [];
  const sdks = [
    { getPlayer: () => Promise.reject(new Error('guest')), getPayments: () => Promise.reject(new Error('payments off')) },
    { getPlayer: async () => undefined, getPayments: async () => undefined },
    { getPlayer: async () => ({ getData: async () => ({ game_save: { lvl: 1 } }) }), getPayments: async () => ({}) },
  ];
  for (const sdk of sdks) {
    stubGlobals(t, { window: { YaGames: { init: async () => sdk } } });
    const bridge = createPortalBridge();
    bridge.setHooks({ onAdPause() {}, onCloudSaveLoaded: () => fired.push('save'), onIapRestored: () => fired.push('iap') });
    await bridge.init();
    assert.deepEqual([bridge.provider, bridge.sdkReady], ['playhop', true]);
  }
  assert.deepEqual(fired, []);
});

test('Playhop init falls back to standalone when YaGames.init rejects or throws', async (t) => {
  for (const init of [() => Promise.reject(new Error('blocked')), () => { throw new Error('sdk bug'); }]) {
    const bridge = await bridgeOn(t, { YaGames: { init } });
    assert.deepEqual([bridge.provider, bridge.sdkReady], ['standalone', false]);
  }
});

test('init waits at most initTimeoutMs (6 s by default) for YaGames.init, then runs standalone', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  stubGlobals(t, { window: { YaGames: { init: () => new Promise(() => {}) } } });
  const bridge = createPortalBridge();
  const pending = bridge.init();
  t.mock.timers.tick(5_999);
  assert.equal(await isPending(pending), true);
  t.mock.timers.tick(1);
  assert.equal(await pending, null);
  assert.deepEqual([bridge.provider, bridge.sdkReady], ['standalone', false]);
});

test('CrazyGames init starts the SDK and its loading signal; a stalled SDK init is capped by initTimeoutMs', async (t) => {
  const log: string[] = [];
  const bridge = await bridgeOn(t, {
    CrazyGames: { SDK: { init: async () => { log.push('init'); }, game: { loadingStart: () => log.push('loadingStart') } } },
  });
  assert.deepEqual(log, ['init', 'loadingStart']);
  assert.deepEqual(
    [bridge.provider, bridge.sdkReady, bridge.pacesAdsItself(), bridge.supportsIap(), bridge.supportsExternalLinks()],
    ['crazygames', true, true, false, false],
  );

  t.mock.timers.enable({ apis: ['setTimeout'] });
  stubGlobals(t, { window: { CrazyGames: { SDK: { init: () => new Promise(() => {}) } } } });
  const stalled = createPortalBridge({ initTimeoutMs: 1_500 });
  const pending = stalled.init();
  assert.equal(await isPending(pending), true);
  t.mock.timers.tick(1_500);
  await pending;
  assert.equal(stalled.provider, 'crazygames', 'the game still runs with the SDK it has');
});

test('a CrazyGames SDK that throws during init leaves the bridge standalone', async (t) => {
  const bridge = await bridgeOn(t, { CrazyGames: { SDK: { game: { loadingStart: () => { throw new Error('sdk bug'); } } } } });
  assert.deepEqual([bridge.provider, bridge.sdkReady], ['standalone', false]);
});

test('Poki init goes live after PokiSDK.init, even when init rejects', async (t) => {
  const bridge = await bridgeOn(t, { __PORTAL_TARGET__: 'poki', PokiSDK: { init: async () => {} } });
  assert.deepEqual(
    [bridge.provider, bridge.sdkReady, bridge.pacesAdsItself(), bridge.supportsAds(), bridge.isAdBlocked()],
    ['poki', true, true, true, false],
  );
  const rejected = await bridgeOn(t, { PokiSDK: { init: () => Promise.reject(new Error('adblock')) } });
  assert.equal(rejected.provider, 'poki');
});

test('signalReady tells the live SDK that loading finished, once, and survives SDK errors', async (t) => {
  const log: string[] = [];
  const pages = [
    { CrazyGames: { SDK: { game: { loadingStop: () => log.push('cg.loadingStop') } } } },
    { YaGames: { init: async () => ({ features: { LoadingAPI: { ready: () => log.push('ya.ready') } } }) } },
    { PokiSDK: { gameLoadingFinished: () => log.push('poki.gameLoadingFinished') } },
  ];
  for (const page of pages) {
    const bridge = await bridgeOn(t, page);
    bridge.signalReady();
    bridge.signalReady();
  }
  assert.deepEqual(log, ['cg.loadingStop', 'ya.ready', 'poki.gameLoadingFinished']);

  const broken = await bridgeOn(t, { PokiSDK: { gameLoadingFinished: () => { throw new Error('sdk bug'); } } });
  assert.doesNotThrow(() => broken.signalReady());
});

test('signalReady removes the GamePix boot splash, and a page without one is fine (#22)', async (t) => {
  const page = new Map([['kit-boot-splash', { remove: () => page.delete('kit-boot-splash') }]]);
  const bridge = await bridgeOn(t, {});
  stubGlobals(t, { document: { getElementById: (id: string) => page.get(id) ?? null } });
  assert.equal(page.size, 1);
  bridge.signalReady();
  assert.equal(page.size, 0);
  assert.doesNotThrow(() => new PortalBridge().signalReady());
});

test('signalReady focuses a framed game once and leaves a top-level page alone (#14)', async (t) => {
  let focused = 0;
  const framed: Record<string, unknown> = { top: {}, focus: () => focused++ };
  framed.self = framed;
  const bridge = await bridgeOn(t, framed);
  bridge.signalReady();
  bridge.signalReady();
  assert.equal(focused, 1);

  const topLevel: Record<string, unknown> = { focus: () => focused++ };
  topLevel.self = topLevel;
  topLevel.top = topLevel;
  (await bridgeOn(t, topLevel)).signalReady();
  assert.equal(focused, 1);

  const throwing: Record<string, unknown> = { top: {}, focus: () => { throw new Error('denied'); } };
  throwing.self = throwing;
  const denied = await bridgeOn(t, throwing);
  assert.doesNotThrow(() => denied.signalReady());

  stubGlobals(t, { window: undefined });
  assert.doesNotThrow(() => new PortalBridge().signalReady());
});

test('gameplay start/stop reaches the live SDK only when the state changes', async (t) => {
  const log: string[] = [];
  const pages = [
    { CrazyGames: { SDK: { game: { gameplayStart: () => log.push('cg.start'), gameplayStop: () => log.push('cg.stop') } } } },
    { YaGames: { init: async () => ({ features: { GameplayAPI: { start: () => log.push('ya.start'), stop: () => log.push('ya.stop') } } }) } },
    { PokiSDK: { gameplayStart: () => log.push('poki.start'), gameplayStop: () => log.push('poki.stop') } },
  ];
  for (const page of pages) {
    const bridge = await bridgeOn(t, page);
    bridge.gameplayStop();
    bridge.gameplayStart();
    bridge.setGameplayActive(true);
    bridge.gameplayStop();
  }
  assert.deepEqual(log, ['cg.start', 'cg.stop', 'ya.start', 'ya.stop', 'poki.start', 'poki.stop']);
});

test('SDK errors in gameplay and happytime calls never reach the game', async (t) => {
  let calls = 0;
  const boom = () => {
    calls += 1;
    throw new Error('sdk bug');
  };
  const bridge = await bridgeOn(t, { CrazyGames: { SDK: { game: { gameplayStart: boom, gameplayStop: boom, happytime: boom } } } });
  assert.doesNotThrow(() => bridge.gameplayStart());
  assert.doesNotThrow(() => bridge.gameplayStop());
  assert.doesNotThrow(() => bridge.happytime());
  assert.equal(calls, 3, 'the gameplay state still changed, so stop was forwarded too');
});

test('happytime reaches CrazyGames happytime and GamePix happyMoment only', async (t) => {
  let happy = 0;
  const cg = await bridgeOn(t, { CrazyGames: { SDK: { game: { happytime: () => { happy += 1; } } } } });
  cg.happytime();
  const gp = await bridgeOn(t, { GamePix: { happyMoment: (type?: string) => { happy += type === undefined ? 10 : 100; } } });
  gp.happytime();
  const poki = await bridgeOn(t, { PokiSDK: {} });
  poki.happytime();
  assert.equal(happy, 11);
});

test('rewarded ads on standalone builds: dev and opted-in builds reward at once, itch is unavailable, an adblocked portal is blocked', async (t) => {
  const spy = funnelSpy();
  const request = async (target: string, opts: PortalBridgeOptions, placement: string) => {
    stubGlobals(t, { window: { __PORTAL_TARGET__: target } });
    return createPortalBridge({ ...opts, analytics: spy.analytics }).requestRewardedAd(placement);
  };
  assert.deepEqual(await request('dev', {}, 'revive'), { rewarded: true, reason: 'completed' });
  assert.deepEqual(await request('itch', { standaloneInstantReward: true }, 'bonus'), { rewarded: true, reason: 'completed' });
  assert.deepEqual(await request('itch', {}, 'gems'), { rewarded: false, reason: 'unavailable' });
  assert.deepEqual(await request('poki', { standaloneInstantReward: true }, 'chest'), { rewarded: false, reason: 'blocked' });
  assert.deepEqual(spy.events, [
    'revive:start', 'revive:complete',
    'bonus:start', 'bonus:complete',
    'gems:start', 'gems:error',
    'chest:start', 'chest:blocked',
  ]);
});

test('Playhop rewarded ads pause the game and report completed, cancelled and error', async (t) => {
  let outcome: 'rewarded' | 'closed' | 'failed' = 'rewarded';
  const log: string[] = [];
  const sdk = {
    features: { GameplayAPI: { start: () => log.push('gameplay:on'), stop: () => log.push('gameplay:off') } },
    adv: {
      showRewardedVideo: ({ callbacks }: { callbacks: Callbacks }) => {
        if (outcome === 'rewarded') callbacks.onRewarded();
        if (outcome === 'failed') callbacks.onError(new Error('no fill'));
        else callbacks.onClose();
      },
    },
  };
  const spy = funnelSpy();
  const bridge = await bridgeOn(t, { YaGames: { init: async () => sdk } }, { analytics: spy.analytics });
  bridge.setHooks({ onAdPause: (active) => log.push(`pause:${active}`) });
  bridge.gameplayStart();
  log.length = 0;

  assert.deepEqual(await bridge.requestRewardedAd('revive'), { rewarded: true, reason: 'completed' });
  outcome = 'closed';
  assert.deepEqual(await bridge.requestRewardedAd('revive'), { rewarded: false, reason: 'cancelled' });
  outcome = 'failed';
  assert.deepEqual(await bridge.requestRewardedAd('chest'), { rewarded: false, reason: 'error' });

  const perAd = ['gameplay:off', 'pause:true', 'pause:false', 'gameplay:on'];
  assert.deepEqual(log, [...perAd, ...perAd, ...perAd]);
  assert.deepEqual(spy.events, ['revive:start', 'revive:complete', 'revive:start', 'revive:skip', 'chest:start', 'chest:error']);
  assert.equal(bridge.adInProgress, false);
});

test('a rewarded ad whose SDK never calls back times out after adTimeoutMs (35 s by default)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const lateClose: Array<() => void> = [];
  const sdk = { adv: { showRewardedVideo: ({ callbacks }: { callbacks: Callbacks }) => { lateClose.push(callbacks.onClose); } } };
  const bridge = await bridgeOn(t, { YaGames: { init: async () => sdk } });
  const pauses: boolean[] = [];
  bridge.setHooks({ onAdPause: (active) => pauses.push(active) });

  const ad = bridge.requestRewardedAd('revive');
  t.mock.timers.tick(34_999);
  assert.equal(await isPending(ad), true);
  t.mock.timers.tick(1);
  assert.deepEqual(await ad, { rewarded: false, reason: 'error' });

  lateClose[0]();
  await settle();
  assert.deepEqual(pauses, [true, false], 'a late SDK callback changes nothing');
  assert.equal(bridge.adInProgress, false);
});

test('CrazyGames rewarded ads: adFinished rewards, adError does not', async (t) => {
  const requested: string[] = [];
  let fail = false;
  const requestAd = (type: string, cb: Callbacks) => {
    requested.push(type);
    if (fail) cb.adError('no fill');
    else cb.adFinished();
  };
  const bridge = await bridgeOn(t, { CrazyGames: { SDK: { ad: { requestAd } } } });
  assert.deepEqual(await bridge.requestRewardedAd('revive'), { rewarded: true, reason: 'completed' });
  fail = true;
  assert.deepEqual(await bridge.requestRewardedAd('revive'), { rewarded: false, reason: 'error' });
  assert.deepEqual(requested, ['rewarded', 'rewarded']);
});

test('Poki rewarded ads: rewardedBreak decides the reward, a throwing SDK reports an error, the game always resumes', async (t) => {
  let result: boolean | 'throw' = true;
  const rewardedBreak = () => {
    if (result === 'throw') throw new Error('sdk bug');
    return Promise.resolve(result);
  };
  const bridge = await bridgeOn(t, { PokiSDK: { rewardedBreak } });
  const pauses: boolean[] = [];
  bridge.setHooks({ onAdPause: (active) => pauses.push(active) });

  assert.deepEqual(await bridge.requestRewardedAd('x'), { rewarded: true, reason: 'completed' });
  result = false;
  assert.deepEqual(await bridge.requestRewardedAd('x'), { rewarded: false, reason: 'cancelled' });
  result = 'throw';
  assert.deepEqual(await bridge.requestRewardedAd('x'), { rewarded: false, reason: 'error' });
  assert.deepEqual(pauses, [true, false, true, false, true, false]);
  assert.equal(bridge.adInProgress, false);
});

test('only one ad plays at a time: requests during an ad are busy or skipped', async (t) => {
  let finish: (ok: boolean) => void = () => {};
  let breaks = 0;
  const spy = funnelSpy();
  const bridge = await bridgeOn(
    t,
    {
      PokiSDK: {
        rewardedBreak: () => new Promise<boolean>((resolve) => { finish = resolve; }),
        commercialBreak: async () => { breaks += 1; },
      },
    },
    { analytics: spy.analytics },
  );
  const first = bridge.requestRewardedAd('revive');
  assert.equal(bridge.adInProgress, true);
  assert.deepEqual(await bridge.requestRewardedAd('chest'), { rewarded: false, reason: 'busy' });
  assert.equal(await bridge.requestMidgameAd(), false);

  finish(true);
  assert.deepEqual(await first, { rewarded: true, reason: 'completed' });
  assert.equal(breaks, 0);
  assert.deepEqual(spy.events, ['revive:start', 'midgame:skipped', 'revive:complete']);
});

test('a live portal SDK without an ad API: rewarded ads are unavailable, midgames are not shown', async (t) => {
  const spy = funnelSpy();
  for (const page of [{ CrazyGames: { SDK: {} } }, { YaGames: { init: async () => ({}) } }, { PokiSDK: {} }, { GamePix: {} }]) {
    const bridge = await bridgeOn(t, page, { analytics: spy.analytics });
    assert.deepEqual(await bridge.requestRewardedAd('x'), { rewarded: false, reason: 'unavailable' });
    assert.equal(await bridge.requestMidgameAd({ nowMs: 1_000 }), false);
  }
  assert.deepEqual(spy.events, Array(4).fill(['x:start', 'x:error', 'midgame:skipped']).flat());
});

test('midgame ads are skipped for no-ads players and on standalone builds', async (t) => {
  let breaks = 0;
  const spy = funnelSpy();
  const poki = await bridgeOn(t, { PokiSDK: { commercialBreak: async () => { breaks += 1; } } }, { analytics: spy.analytics });
  assert.equal(await poki.requestMidgameAd({ noAds: true }), false);
  const itch = await bridgeOn(t, { __PORTAL_TARGET__: 'itch' }, { analytics: spy.analytics });
  assert.equal(await itch.requestMidgameAd(), false);
  assert.equal(breaks, 0);
  assert.deepEqual(spy.events, ['midgame:skipped', 'midgame:skipped']);
});

test('Playhop midgame: a close counts as shown unless the SDK says otherwise; errors do not, and start no cooldown', async (t) => {
  let respond: (callbacks: Callbacks) => void = () => {};
  const sdk = { adv: { showFullscreenAdv: ({ callbacks }: { callbacks: Callbacks }) => respond(callbacks) } };
  const spy = funnelSpy();
  const bridge = await bridgeOn(t, { YaGames: { init: async () => sdk } }, { analytics: spy.analytics });

  respond = (cb) => cb.onClose(false);
  assert.equal(await bridge.requestMidgameAd({ nowMs: 1_000_000 }), false);
  respond = (cb) => cb.onError(new Error('no fill'));
  assert.equal(await bridge.requestMidgameAd({ nowMs: 1_000_001 }), false);
  respond = (cb) => cb.onClose();
  assert.equal(await bridge.requestMidgameAd({ nowMs: 1_000_002 }), true);
  assert.deepEqual(spy.events, ['midgame:skipped', 'midgame:skipped', 'midgame:shown']);
});

test('Playhop midgame cooldown is at least 180 s (185 s by default), measured from the last shown ad', async (t) => {
  const sdk = { adv: { showFullscreenAdv: ({ callbacks }: { callbacks: Callbacks }) => callbacks.onClose(true) } };
  const spy = funnelSpy();
  const eager = await bridgeOn(t, { YaGames: { init: async () => sdk } }, { midgameCooldownMs: 30_000, analytics: spy.analytics });
  assert.equal(await eager.requestMidgameAd({ nowMs: 1_000_000 }), true);
  assert.equal(await eager.requestMidgameAd({ nowMs: 1_179_999 }), false, 'never below 180 s');
  assert.equal(await eager.requestMidgameAd({ nowMs: 1_180_000 }), true);
  assert.deepEqual(spy.events, ['midgame:shown', 'midgame:skipped', 'midgame:shown']);

  let now = 5_000_000;
  t.mock.method(Date, 'now', () => now);
  const standard = await bridgeOn(t, { YaGames: { init: async () => sdk } });
  assert.equal(await standard.requestMidgameAd(), true);
  now += 184_999;
  assert.equal(await standard.requestMidgameAd(), false);
  now += 1;
  assert.equal(await standard.requestMidgameAd(), true);
});

test('a midgame whose SDK never calls back counts as not shown after adTimeoutMs', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sdk = { adv: { showFullscreenAdv: () => {} } };
  const bridge = await bridgeOn(t, { YaGames: { init: async () => sdk } }, { adTimeoutMs: 10_000 });
  const midgame = bridge.requestMidgameAd({ nowMs: 1_000 });
  t.mock.timers.tick(10_000);
  assert.equal(await midgame, false);
  assert.equal(bridge.adInProgress, false);
});

test('CrazyGames and Poki midgames: SDK errors count as not shown and the game resumes', async (t) => {
  const log: string[] = [];
  const types: string[] = [];
  const cg = await bridgeOn(t, {
    CrazyGames: { SDK: { ad: { requestAd: (type: string, cb: Callbacks) => { types.push(type); cb.adError('no fill'); } } } },
  });
  cg.setHooks({ onAdPause: (active) => log.push(`pause:${active}`) });
  assert.equal(await cg.requestMidgameAd(), false);

  const poki = await bridgeOn(t, {
    PokiSDK: {
      commercialBreak: () => { throw new Error('sdk bug'); },
      gameplayStart: () => log.push('gameplay:on'),
      gameplayStop: () => log.push('gameplay:off'),
    },
  });
  poki.setHooks({ onAdPause: (active) => log.push(`pause:${active}`) });
  poki.gameplayStart();
  assert.equal(await poki.requestMidgameAd(), false);

  assert.deepEqual(types, ['midgame']);
  assert.deepEqual(log, ['pause:true', 'pause:false', 'gameplay:on', 'gameplay:off', 'pause:true', 'pause:false', 'gameplay:on']);
});

test('a Poki midgame counts as shown only when an ad starts: a rejected, empty or stalled break does not', async (t) => {
  let respond: (onStart?: () => void) => Promise<void> = async () => {};
  const log: string[] = [];
  const spy = funnelSpy();
  const bridge = await bridgeOn(
    t,
    {
      PokiSDK: {
        commercialBreak: (onStart?: () => void) => respond(onStart),
        gameplayStart: () => log.push('gameplay:on'),
        gameplayStop: () => log.push('gameplay:off'),
      },
    },
    { analytics: spy.analytics, adTimeoutMs: 10_000 },
  );
  bridge.setHooks({ onAdPause: (active) => log.push(`pause:${active}`) });
  bridge.gameplayStart();

  respond = () => Promise.reject(new Error('ad blocked'));
  assert.equal(await bridge.requestMidgameAd(), false, 'the SDK rejected the break');
  respond = async () => {};
  assert.equal(await bridge.requestMidgameAd(), false, 'Poki played no ad this time');
  respond = async (onStart) => onStart?.();
  assert.equal(await bridge.requestMidgameAd(), true);

  t.mock.timers.enable({ apis: ['setTimeout'] });
  respond = () => new Promise(() => {});
  const stalled = bridge.requestMidgameAd();
  t.mock.timers.tick(10_000);
  assert.equal(await stalled, false, 'no ad started before adTimeoutMs');

  assert.deepEqual(spy.events, ['midgame:skipped', 'midgame:skipped', 'midgame:shown', 'midgame:skipped']);
  assert.deepEqual(log, ['gameplay:on', ...Array(4).fill(['gameplay:off', 'pause:true', 'pause:false', 'gameplay:on']).flat()]);
  assert.equal(bridge.adInProgress, false);
});

test('purchaseIap buys through Playhop payments, always succeeds in a dev preview and is refused elsewhere', async (t) => {
  let fail = false;
  const bought: unknown[] = [];
  const payments = {
    purchase: async (opts: unknown) => {
      bought.push(opts);
      if (fail) throw new Error('cancelled by player');
      return { purchaseToken: 'tok' };
    },
  };
  const playhop = await bridgeOn(t, { YaGames: { init: async () => ({ getPayments: async () => payments }) } });
  assert.equal(await playhop.purchaseIap('no_ads'), true);
  fail = true;
  assert.equal(await playhop.purchaseIap('no_ads'), false);
  assert.deepEqual(bought, [{ id: 'no_ads' }, { id: 'no_ads' }]);

  const withoutPayments = await bridgeOn(t, { YaGames: { init: async () => ({}) } });
  assert.equal(await withoutPayments.purchaseIap('no_ads'), false);
  const sdkMissing = await bridgeOn(t, { __PORTAL_TARGET__: 'playhop' });
  assert.equal(await sdkMissing.purchaseIap('no_ads'), false);
  const dev = await bridgeOn(t, { __PORTAL_TARGET__: 'dev' });
  assert.equal(await dev.purchaseIap('no_ads'), true);
  const itch = await bridgeOn(t, { __PORTAL_TARGET__: 'itch' });
  assert.equal(await itch.purchaseIap('no_ads'), false);
});

test('saveCloud pushes Playhop saves at most every 20 s unless immediate, and swallows SDK failures', async (t) => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  let failure: 'none' | 'reject' | 'throw' = 'none';
  const pushes: unknown[] = [];
  const player = {
    setData: (data: unknown, flush: boolean) => {
      pushes.push([data, flush]);
      if (failure === 'throw') throw new Error('sdk bug');
      return failure === 'reject' ? Promise.reject(new Error('quota')) : Promise.resolve();
    },
  };
  const bridge = await bridgeOn(t, { YaGames: { init: async () => ({ getPlayer: async () => player }) } }, { cloudSaveKey: 'slot' });

  bridge.saveCloud('s1');
  now += 19_999;
  bridge.saveCloud('s2');
  bridge.saveCloud('s3', true);
  now += 20_000;
  failure = 'reject';
  bridge.saveCloud('s4');
  now += 20_000;
  failure = 'throw';
  assert.doesNotThrow(() => bridge.saveCloud('s5'));
  await settle(); // node:test fails a test whose rejection escapes, so this also checks that 'quota' was swallowed

  assert.deepEqual(pushes, [[{ slot: 's1' }, false], [{ slot: 's3' }, true], [{ slot: 's4' }, false], [{ slot: 's5' }, false]]);
});

test('saveCloud is a no-op off Playhop or without player data', async (t) => {
  let pushes = 0;
  const poki = await bridgeOn(t, { PokiSDK: {} });
  poki.saveCloud('x', true);
  const guest = await bridgeOn(t, { YaGames: { init: async () => ({ getPlayer: async () => ({}) }) } });
  guest.saveCloud('x', true);
  const other = await bridgeOn(t, { YaGames: { init: async () => ({ getPlayer: async () => ({ setData: async () => { pushes += 1; } }) }) } });
  other.saveCloud('x', true);
  assert.equal(pushes, 1);
});

test('submitLeaderboardScore sends whole positive scores to the Playhop leaderboard and ignores the rest', async (t) => {
  const submitted: unknown[] = [];
  const leaderboards = { setLeaderboardScore: async (name: string, score: number) => { submitted.push([name, score]); } };
  const bridge = await bridgeOn(t, { YaGames: { init: async () => ({ getLeaderboards: async () => leaderboards }) } }, { leaderboardName: 'weekly' });
  for (const score of [1234.9, 0, -5, Number.NaN, Number.POSITIVE_INFINITY]) bridge.submitLeaderboardScore(score);
  await settle();
  assert.deepEqual(submitted, [['weekly', 1234]]);

  const failing = await bridgeOn(t, { YaGames: { init: async () => ({ getLeaderboards: () => Promise.reject(new Error('offline')) }) } });
  failing.submitLeaderboardScore(10);
  await settle(); // an escaped 'offline' rejection would fail this test

  const poki = await bridgeOn(t, { PokiSDK: {} });
  assert.doesNotThrow(() => poki.submitLeaderboardScore(10));
});

/** The GamePix tests' clock (performance.now): a shown ad plays for 15 s, a no-fill answers after 1.5 s. */
let gpClock = 0;

/** A GamePix SDK v3 fake: records calls, lets a test fire Player events and decides each ad's result. */
function gamePixFake(overrides: Record<string, unknown> = {}) {
  const log: string[] = [];
  const handlers: Record<string, Array<() => void>> = {};
  const fire = (event: string) => (handlers[event] ?? []).forEach((handler) => handler());
  let adResult: () => Promise<unknown> = async () => ({ success: true });
  let filled = true;
  let pauses = true;
  const ad = (kind: string) => async () => {
    log.push(kind);
    // Like the live SDK, pause and resume come around every call, a no-fill included; only the time tells them apart.
    if (pauses) fire('pause');
    const result = await adResult();
    gpClock += filled ? 15_000 : 1_500;
    if (pauses) fire('resume');
    return result;
  };
  const sdk = {
    lang: () => 'en',
    lifecycle: {
      loading: (pct: number) => log.push(`loading:${pct}`),
      loaded: async () => { log.push('loaded'); },
      gameStart: () => log.push('gameStart'),
    },
    events: { on: (event: string, handler: () => void) => { (handlers[event] ??= []).push(handler); } },
    ads: { reward: ad('reward'), interstitial: ad('interstitial') },
    ...overrides,
  };
  return {
    sdk, log, fire,
    setAd: (next: () => Promise<unknown>) => { adResult = next; },
    setFilled: (next: boolean) => { filled = next; },
    setPauses: (next: boolean) => { pauses = next; },
  };
}

test('GamePix init goes live with a kit language only when the Player picks one the kit has', async (t) => {
  const langs: Array<[() => string, string | null]> = [
    [() => 'pt', 'pt'],
    [() => 'en', null],
    [() => 'de', null],
    [() => { throw new Error('sdk bug'); }, null],
  ];
  for (const [lang, expected] of langs) {
    stubGlobals(t, { window: { __PORTAL_TARGET__: 'gamepix', GamePix: gamePixFake({ lang }).sdk } });
    const bridge = new PortalBridge();
    assert.equal(await bridge.init(), expected);
    assert.deepEqual(
      [bridge.provider, bridge.sdkReady, bridge.hasLiveAds(), bridge.supportsAds(), bridge.isAdBlocked()],
      ['gamepix', true, true, true, false],
    );
    assert.deepEqual([bridge.pacesAdsItself(), bridge.supportsIap(), bridge.supportsExternalLinks()], [false, false, false]);
  }
  const bare = new PortalBridge();
  stubGlobals(t, { window: { GamePix: {} } });
  assert.equal(await bare.init(), null, 'an SDK without lang() leaves the language to the game');
});

const gameLang = (raw: string) => ({ tr: 'tr', uk: 'uk', be: 'ru' } as Record<string, 'tr' | 'uk' | 'ru'>)[raw.slice(0, 2).toLowerCase()] ?? null;

test('init maps GamePix and Playhop languages with the kit table by default and with the game\'s detectLang', async (t) => {
  const portals = {
    gamepix: (raw: string | undefined) => ({ __PORTAL_TARGET__: 'gamepix', GamePix: gamePixFake({ lang: () => raw as string }).sdk }),
    playhop: (raw: string | undefined) => ({ YaGames: { init: async () => ({ environment: { i18n: { lang: raw } } }) } }),
  };
  const rows: Array<[keyof typeof portals, string | undefined, string | null, string | null]> = [
    // portal, raw code, kit default, game's detectLang
    ['gamepix', 'tr', null, 'tr'],
    ['gamepix', 'tr-TR', null, 'tr'],
    ['gamepix', 'uk', 'ru', 'uk'],
    ['gamepix', 'be', 'ru', 'ru'],
    ['gamepix', 'en', null, null],
    ['gamepix', undefined, null, null],
    ['playhop', 'tr', 'en', 'tr'],
    ['playhop', 'uk', 'ru', 'uk'],
    ['playhop', 'be', 'ru', 'ru'],
    ['playhop', '', null, null],
  ];
  for (const [portal, raw, kit, game] of rows) {
    stubGlobals(t, { window: portals[portal](raw) });
    assert.equal(await new PortalBridge().init(), kit, `${portal} ${raw} default`);
    stubGlobals(t, { window: portals[portal](raw) });
    assert.equal(await createPortalBridge({ detectLang: gameLang }).init(), game, `${portal} ${raw} detectLang`);
  }
  const errors: string[] = [];
  const analytics = { trackError: (_kind: string, message: string) => errors.push(message) } as unknown as PlatformAnalytics;
  for (const opts of [{ analytics }, {}]) {
    stubGlobals(t, { window: portals.playhop('tr') });
    const bridge = createPortalBridge({ ...opts, detectLang: () => { throw new Error('game bug'); } });
    assert.equal(await bridge.init(), null, 'a throwing detectLang leaves the language to the game');
    assert.deepEqual([bridge.provider, bridge.sdkReady], ['playhop', true], 'and never knocks the SDK offline');
  }
  assert.deepEqual(errors, ['detectLang("tr"): Error: game bug']);
});

test('a GamePix build whose SDK is blocked runs standalone, ad-blocked, and grants nothing', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  stubGlobals(t, { window: { __PORTAL_TARGET__: 'gamepix' } });
  const bridge = createPortalBridge({ initTimeoutMs: 10 });
  const pending = bridge.init();
  t.mock.timers.tick(10);
  await pending;
  assert.deepEqual([bridge.provider, bridge.supportsAds(), bridge.isAdBlocked()], ['standalone', true, true]);
  assert.deepEqual(await bridge.requestRewardedAd('x'), { rewarded: false, reason: 'blocked' });
  assert.equal(await bridge.requestMidgameAd(), false);
});

test('GamePix Player pause and resume reach onAdPause once per change, even when sent twice', async (t) => {
  const gp = gamePixFake();
  const bridge = await bridgeOn(t, { GamePix: gp.sdk });
  const paused: boolean[] = [];
  bridge.setHooks({ onAdPause: (active) => paused.push(active) });
  gp.fire('pause');
  gp.fire('pause');
  gp.fire('resume');
  gp.fire('resume');
  assert.deepEqual(paused, [true, false]);
});

test('GamePix lifecycle: clamped loading progress until ready, loaded() once, gameStart with gameplay', async (t) => {
  const gp = gamePixFake();
  const bridge = await bridgeOn(t, { GamePix: gp.sdk });
  for (const pct of [-5, 42.4, Number.NaN, 150]) bridge.setLoadingProgress(pct);
  bridge.signalReady();
  bridge.signalReady();
  bridge.setLoadingProgress(100);
  bridge.gameplayStart();
  assert.deepEqual(gp.log, ['loading:0', 'loading:42', 'loading:100', 'loaded', 'gameStart']);

  const broken = await bridgeOn(t, {
    GamePix: { lifecycle: { loading: () => { throw new Error('sdk bug'); }, loaded: () => { throw new Error('sdk bug'); } } },
  });
  assert.doesNotThrow(() => broken.setLoadingProgress(10));
  assert.doesNotThrow(() => broken.signalReady());
  const elsewhere = await bridgeOn(t, { PokiSDK: {} });
  assert.doesNotThrow(() => elsewhere.setLoadingProgress(10));

  const rejecting = gamePixFake();
  rejecting.sdk.lifecycle.loaded = () => Promise.reject(new Error('no Player'));
  const unanswered = await bridgeOn(t, { GamePix: rejecting.sdk });
  unanswered.signalReady();
  assert.deepEqual(await unanswered.requestRewardedAd('x'), { rewarded: true, reason: 'completed' }, 'a failed handshake never blocks ads');
});

test('GamePix rewarded ads wait for loaded(), reward only on success and pause the game once', async (t) => {
  let ready!: () => void;
  const gp = gamePixFake({});
  gp.sdk.lifecycle.loaded = () => new Promise<void>((resolve) => { ready = resolve; });
  const spy = funnelSpy();
  const bridge = await bridgeOn(t, { GamePix: gp.sdk }, { analytics: spy.analytics });
  const paused: boolean[] = [];
  bridge.setHooks({ onAdPause: (active) => paused.push(active) });
  bridge.signalReady();
  bridge.gameplayStart();

  const first = bridge.requestRewardedAd('boost');
  assert.equal(await isPending(first), true);
  assert.ok(!gp.log.includes('reward'), 'no ad request before the loaded() handshake');
  ready();
  assert.deepEqual(await first, { rewarded: true, reason: 'completed' });
  assert.deepEqual(paused, [true, false]);

  const results: Array<[() => Promise<unknown>, string]> = [
    [async () => ({ success: false }), 'cancelled'],
    [async () => ({ success: false, message: 'GamePix Player not found' }), 'error'],
    [async () => undefined, 'cancelled'],
    [() => Promise.reject(new Error('sdk bug')), 'error'],
  ];
  for (const [result, reason] of results) {
    gp.setAd(result);
    assert.deepEqual(await bridge.requestRewardedAd('boost'), { rewarded: false, reason });
  }
  assert.deepEqual(spy.events, [
    'boost:start', 'boost:complete', 'boost:start', 'boost:skip', 'boost:start', 'boost:error',
    'boost:start', 'boost:skip', 'boost:start', 'boost:error',
  ]);
  assert.equal(gp.log.filter((entry) => entry === 'gameStart').length, 6, 'gameplay resumes after every ad');
});

test('a GamePix rewarded ad the Player never showed (no fill: pause and resume within 1.5 s) is unavailable and tracked as nofill, not a skip', async (t) => {
  const gp = gamePixFake();
  const spy = funnelSpy();
  const bridge = await bridgeOn(t, { GamePix: gp.sdk }, { analytics: spy.analytics });
  bridge.signalReady();
  gp.setFilled(false);
  gp.setAd(async () => ({ success: false }));
  assert.deepEqual(await bridge.requestRewardedAd('boost'), { rewarded: false, reason: 'unavailable' });
  gp.setAd(async () => undefined);
  assert.deepEqual(await bridge.requestRewardedAd('boost'), { rewarded: false, reason: 'unavailable' });
  gp.setAd(async () => ({ success: false, message: 'Player not found' }));
  assert.deepEqual(await bridge.requestRewardedAd('boost'), { rewarded: false, reason: 'error' });
  gp.setAd(async () => ({ success: true }));
  assert.deepEqual(await bridge.requestRewardedAd('boost'), { rewarded: true, reason: 'completed' }, 'a success always rewards');

  // A pause from an earlier ad or overlay does not mark the next no-fill as shown.
  gp.fire('pause');
  gp.fire('resume');
  gp.setAd(async () => ({ success: false }));
  assert.deepEqual(await bridge.requestRewardedAd('boost'), { rewarded: false, reason: 'unavailable' });

  gp.setFilled(true);
  assert.deepEqual(await bridge.requestRewardedAd('boost'), { rewarded: false, reason: 'cancelled' });
  // A long call without any pause showed nothing either.
  gp.setPauses(false);
  assert.deepEqual(await bridge.requestRewardedAd('boost'), { rewarded: false, reason: 'unavailable' });
  assert.deepEqual(spy.events, [
    'boost:start', 'boost:nofill', 'boost:start', 'boost:nofill', 'boost:start', 'boost:error',
    'boost:start', 'boost:complete', 'boost:start', 'boost:nofill', 'boost:start', 'boost:skip',
    'boost:start', 'boost:nofill',
  ]);
});

test('a GamePix interstitial that completes in a no-fill blink counts as not shown but still paces', async (t) => {
  const gp = gamePixFake();
  const bridge = await bridgeOn(t, { GamePix: gp.sdk });
  bridge.signalReady();
  gp.setFilled(false);
  assert.equal(await bridge.requestMidgameAd({ nowMs: 1_000_000 }), false);
  assert.equal(await bridge.requestMidgameAd({ nowMs: 1_100_000 }), false);
  assert.equal(gp.log.filter((entry) => entry === 'interstitial').length, 1, 'the cooldown runs from the unshown flow');
  gp.setFilled(true);
  assert.equal(await bridge.requestMidgameAd({ nowMs: 1_185_000 }), true);
});

test('GamePix midgames count only a successful interstitial and keep the 185 s client cooldown', async (t) => {
  const gp = gamePixFake();
  const bridge = await bridgeOn(t, { GamePix: gp.sdk });
  bridge.signalReady();
  assert.equal(await bridge.requestMidgameAd({ nowMs: 1_000_000 }), true);
  assert.equal(await bridge.requestMidgameAd({ nowMs: 1_184_999 }), false);
  assert.equal(gp.log.filter((entry) => entry === 'interstitial').length, 1, 'the cooldown never asks the SDK');
  gp.setAd(async () => ({ success: false }));
  assert.equal(await bridge.requestMidgameAd({ nowMs: 1_185_000 }), false);
  gp.setAd(async () => undefined);
  assert.equal(await bridge.requestMidgameAd({ nowMs: 1_185_000 }), false);

  t.mock.timers.enable({ apis: ['setTimeout'] });
  gp.setAd(() => new Promise(() => {}));
  const stalled = bridge.requestMidgameAd({ nowMs: 1_185_000 });
  await settle();
  t.mock.timers.tick(35_000);
  assert.equal(await stalled, false);
  assert.equal(bridge.adInProgress, false);
});

type NetworkTarget = 'gamedistribution' | 'gamemonetize';

/**
 * A GameDistribution or GameMonetize page: the relay globals web-game-pack writes and an SDK whose ad flow a test
 * scripts. GameDistribution's `showAd()` settles when the flow does; GameMonetize's `showBanner()` answers only by events.
 */
function networkFake(target: NetworkTarget, queued: unknown[] = []) {
  const log: string[] = [];
  const win: Record<string, unknown> = { __PORTAL_TARGET__: target, __PORTAL_SDK_EVENTS__: [...queued] };
  const fire = (...names: string[]) =>
    names.forEach((name) => (win.__PORTAL_SDK_EVENT__ as (event: { name: string }) => void)({ name }));
  let flow: () => unknown = () => fire('SDK_GAME_PAUSE', 'SDK_GAME_START');
  if (target === 'gamedistribution') {
    win.gdsdk = { showAd: async (kind?: string) => { log.push(String(kind)); await flow(); } };
  } else {
    win.sdk = { showBanner: () => { log.push('banner'); void flow(); } };
  }
  return { win, log, fire, setFlow: (next: () => unknown) => { flow = next; } };
}

async function networkBridge(t: TestContext, target: NetworkTarget, opts?: PortalBridgeOptions) {
  const fake = networkFake(target);
  const funnel = funnelSpy();
  const bridge = await bridgeOn(t, fake.win, { analytics: funnel.analytics, ...opts });
  const paused: boolean[] = [];
  bridge.setHooks({ onAdPause: (active) => paused.push(active) });
  return { ...fake, bridge, paused, events: funnel.events };
}

test('GameDistribution and GameMonetize builds go live on their own SDK; only GameMonetize allows links', async (t) => {
  for (const [target, links] of [['gamedistribution', false], ['gamemonetize', true]] as const) {
    const { bridge } = await networkBridge(t, target);
    assert.deepEqual(
      [bridge.provider, bridge.sdkReady, bridge.hasLiveAds(), bridge.supportsAds(), bridge.isAdBlocked()],
      [target, true, true, true, false],
    );
    assert.deepEqual([bridge.pacesAdsItself(), bridge.supportsIap(), bridge.supportsExternalLinks()], [true, false, links]);
  }
  // [supportsAds, isAdBlocked, supportsIap, supportsExternalLinks] of a build whose SDK never arrived
  for (const [target, gates] of [['gamedistribution', [true, true, false, false]], ['gamemonetize', [true, true, false, true]]] as const) {
    stubGlobals(t, { window: { __PORTAL_TARGET__: target } });
    const bridge = createPortalBridge();
    assert.deepEqual([bridge.supportsAds(), bridge.isAdBlocked(), bridge.supportsIap(), bridge.supportsExternalLinks()], gates);
  }
});

test('a GameDistribution or GameMonetize build whose SDK is blocked runs standalone, yet a late SDK still pauses it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // The other network's global does not count.
  const pages = [
    { __PORTAL_TARGET__: 'gamedistribution', sdk: { showBanner: () => {} } },
    { __PORTAL_TARGET__: 'gamemonetize', gdsdk: { showAd: async () => {} } },
  ];
  for (const win of pages) {
    stubGlobals(t, { window: win });
    const bridge = createPortalBridge({ initTimeoutMs: 10 });
    const paused: boolean[] = [];
    bridge.setHooks({ onAdPause: (active) => paused.push(active) });
    const pending = bridge.init();
    t.mock.timers.tick(10);
    await pending;
    assert.deepEqual([bridge.provider, bridge.isAdBlocked()], ['standalone', true]);
    assert.deepEqual(await bridge.requestRewardedAd('x'), { rewarded: false, reason: 'blocked' });
    assert.equal(await bridge.requestMidgameAd(), false);
    const relay = (win as Record<string, unknown>).__PORTAL_SDK_EVENT__ as (event: unknown) => void;
    relay({ name: 'SDK_GAME_PAUSE' });
    relay({ name: 'SDK_GAME_START' });
    assert.deepEqual(paused, [true, false]);
  }
});

test('network SDK events sent before init are replayed; a pause at boot reaches hooks set later too', async (t) => {
  const errors: string[] = [];
  const analytics = { trackError: (_kind: string, message: string) => errors.push(message) } as unknown as PlatformAnalytics;
  const fake = networkFake('gamemonetize', [
    null, { name: 'SDK_READY' }, { name: 'SDK_ERROR', message: 'blocked domain' }, { name: 'SDK_ERROR' }, { name: 'SDK_GAME_PAUSE' },
  ]);
  const early: boolean[] = [];
  stubGlobals(t, { window: fake.win });
  const bridge = new PortalBridge({ analytics });
  bridge.setHooks({ onAdPause: (active) => early.push(active) });
  await bridge.init();
  assert.deepEqual(early, [true], 'the splash pause GameMonetize sent at boot');
  assert.deepEqual(errors, ['gamemonetize SDK error: blocked domain', 'gamemonetize SDK error: ']);
  assert.deepEqual(fake.win.__PORTAL_SDK_EVENTS__, []);

  const late: boolean[] = [];
  bridge.setHooks({ onAdPause: (active) => late.push(active) });
  fake.fire('SDK_GAME_PAUSE', 'SDK_GAME_START', 'SDK_GAME_START');
  assert.deepEqual(late, [true, false]);
  bridge.setHooks({ onAdPause: (active) => late.push(active) });
  assert.deepEqual(late, [true, false], 'no pause to report once resumed');
});

test('GameDistribution rewarded ads reward only SDK_REWARDED_WATCH_COMPLETE in a flow that resolved', async (t) => {
  const gd = await networkBridge(t, 'gamedistribution');
  gd.setFlow(() => gd.fire('SDK_GAME_PAUSE', 'SDK_REWARDED_WATCH_COMPLETE', 'SDK_GAME_START'));
  assert.deepEqual(await gd.bridge.requestRewardedAd('revive'), { rewarded: true, reason: 'completed' });
  assert.deepEqual(gd.paused, [true, false], 'paused once for the whole flow');

  gd.setFlow(() => gd.fire('SDK_GAME_PAUSE', 'SDK_GAME_START'));
  assert.deepEqual(await gd.bridge.requestRewardedAd('coins'), { rewarded: false, reason: 'cancelled' });

  gd.setFlow(() => {
    gd.fire('SDK_GAME_PAUSE', 'SDK_REWARDED_WATCH_COMPLETE', 'SDK_GAME_START');
    throw new Error('ad error');
  });
  assert.deepEqual(await gd.bridge.requestRewardedAd('bonus'), { rewarded: false, reason: 'cancelled' }, 'never reward a rejected flow');

  gd.setFlow(() => Promise.reject(new Error('no fill')));
  assert.deepEqual(await gd.bridge.requestRewardedAd('gift'), { rewarded: false, reason: 'unavailable' });
  assert.deepEqual(gd.log, ['rewarded', 'rewarded', 'rewarded', 'rewarded']);
  assert.deepEqual(gd.events, [
    'revive:start', 'revive:complete', 'coins:start', 'coins:skip', 'bonus:start', 'bonus:skip', 'gift:start', 'gift:nofill',
  ]);
});

test('the game stays paused until SDK_GAME_START even when the ad call settles first', async (t) => {
  const gd = await networkBridge(t, 'gamedistribution');
  gd.setFlow(() => gd.fire('SDK_GAME_PAUSE'));
  gd.bridge.gameplayStart();
  assert.equal(await gd.bridge.requestMidgameAd(), true);
  assert.deepEqual(gd.paused, [true]);
  gd.fire('SDK_GAME_START');
  assert.deepEqual(gd.paused, [true, false]);
});

test('GameDistribution and GameMonetize ad calls that never end time out after adTimeoutMs and release the game', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const target of ['gamedistribution', 'gamemonetize'] as const) {
    const net = await networkBridge(t, target);
    net.setFlow(() => new Promise(() => {}));
    const reward = net.bridge.requestRewardedAd('revive');
    t.mock.timers.tick(35_000);
    assert.deepEqual(await reward, { rewarded: false, reason: 'error' });
    const midgame = net.bridge.requestMidgameAd();
    t.mock.timers.tick(35_000);
    assert.equal(await midgame, false);
    assert.deepEqual([net.paused, net.bridge.adInProgress], [[true, false, true, false], false]);
  }
});

test('GameMonetize has no rewarded format: an interstitial that appeared rewards, one skipped as too soon does not', async (t) => {
  const gm = await networkBridge(t, 'gamemonetize');
  assert.deepEqual(await gm.bridge.requestRewardedAd('revive'), { rewarded: true, reason: 'completed' });
  gm.setFlow(async () => {
    await settle();
    gm.fire('SDK_GAME_START');
  });
  assert.deepEqual(await gm.bridge.requestRewardedAd('coins'), { rewarded: false, reason: 'unavailable' });
  gm.setFlow(() => { throw new Error('sdk bug'); });
  gm.win.sdk = { showBanner: () => { throw new Error('sdk bug'); } };
  const broken = await bridgeOn(t, gm.win);
  assert.deepEqual(await broken.requestRewardedAd('gift'), { rewarded: false, reason: 'error' });
  assert.equal(await broken.requestMidgameAd(), false);
  assert.deepEqual(gm.log, ['banner', 'banner']);
  assert.deepEqual(gm.events, ['revive:start', 'revive:complete', 'coins:start', 'coins:nofill']);
});

test('GameDistribution and GameMonetize midgames count only a pause the SDK sent, with no client cooldown', async (t) => {
  for (const target of ['gamedistribution', 'gamemonetize'] as const) {
    const net = await networkBridge(t, target);
    assert.equal(await net.bridge.requestMidgameAd({ nowMs: 1_000 }), true);
    assert.equal(await net.bridge.requestMidgameAd({ nowMs: 2_000 }), true, 'the SDK paces breaks itself');
    net.setFlow(() => (target === 'gamedistribution' ? Promise.reject(new Error('too soon')) : net.fire('SDK_GAME_START')));
    assert.equal(await net.bridge.requestMidgameAd({ nowMs: 3_000 }), false);
    assert.deepEqual(net.events, ['midgame:shown', 'midgame:shown', 'midgame:skipped']);
  }
  const gd = await networkBridge(t, 'gamedistribution');
  await gd.bridge.requestMidgameAd();
  assert.deepEqual(gd.log, ['undefined'], 'interstitials call showAd() without a type, as documented');
});

test('a pause the network SDK never ends is released after adTimeoutMs and reported', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const errors: string[] = [];
  const analytics = { trackError: (_kind: string, message: string) => errors.push(message) } as unknown as PlatformAnalytics;
  const gm = await networkBridge(t, 'gamemonetize', { analytics });
  gm.fire('SDK_GAME_PAUSE');
  t.mock.timers.tick(30_000);
  gm.fire('SDK_GAME_PAUSE');
  t.mock.timers.tick(34_999);
  assert.deepEqual(gm.paused, [true], 'a second pause restarts the watchdog');
  t.mock.timers.tick(1);
  assert.deepEqual(gm.paused, [true, false]);
  assert.deepEqual(errors, ['gamemonetize SDK kept the game paused 35000ms; resumed']);
  gm.fire('SDK_GAME_START', 'SDK_GAME_PAUSE', 'SDK_GAME_START');
  t.mock.timers.tick(35_000);
  assert.deepEqual([gm.paused, errors.length], [[true, false, true, false], 1], 'a pause the SDK ends arms nothing');
});

test('Y8 accounts: opt-in autoLogin, login from the click, auth listeners, achievements by title, scores and the leaderboard', async (t) => {
  const errors: string[] = [];
  const analytics = { trackError: (_kind: string, message: string) => errors.push(message) } as unknown as PlatformAnalytics;
  let auth: (user: { pid: string; nickname: string } | null) => void = () => {};
  const awarded: unknown[] = [];
  const scores: unknown[] = [];
  const boards: unknown[] = [];
  const calls: unknown[] = [];
  let loginCalls = 0;
  let list: unknown = [
    { achievement: 'First Win', achievementkey: 'k1' },
    { achievement: 'Owned', achievementkey: 'k2', player: { playerid: 'p' } },
    { achievement: 'Dup', achievementkey: 'k3' },
    { achievement: 'Broken', achievementkey: 'k4' },
  ];
  const sdk: Record<string, unknown> = {
    init: (...args: unknown[]) => calls.push(args),
    login: () => { loginCalls += 1; },
    onAuth: (cb: typeof auth) => { auth = cb; },
    getUser: () => null,
    getAchievements: async () => { if (list instanceof Error) throw list; return list; },
    awardAchievement: async (award: { achievement: string }) => {
      if (award.achievement === 'Dup') throw { code: 505, message: 'already' };
      if (award.achievement === 'Broken') throw 'not signed in';
      awarded.push(award);
    },
    saveLeaderboardScore: async (score: { points: number }) => { if (score.points === 13) throw new Error('207'); scores.push(score); },
    showLeaderboard: async (opts: { table: string }) => { if (opts.table === 'bad') throw null; boards.push(opts); },
  };
  const bridge = await bridgeOn(t, y8Page(sdk).win, { y8Accounts: true, analytics });
  assert.deepEqual(calls[0], [{ appId: 'app', autoLogin: true }, { gameId: 'game' }]);
  assert.equal(bridge.y8AccountsAvailable(), true);
  assert.deepEqual(await bridge.y8AwardAchievements(['First Win']), { 'First Win': 'guest' });
  assert.equal(await bridge.y8SaveScore('fastest', 40, false), false);

  const seen: unknown[] = [];
  const stop = bridge.onY8Auth((user) => seen.push(user?.nickname ?? null));
  assert.equal(bridge.y8Login(), true);
  assert.equal(loginCalls, 1);
  auth({ pid: 'p1', nickname: 'Liu' });
  auth({ pid: 'p1', nickname: 'Liu' });
  assert.deepEqual([seen, bridge.y8Player()?.pid], [['Liu'], 'p1']);
  const late: unknown[] = [];
  bridge.onY8Auth((user) => late.push(user?.pid));
  assert.deepEqual(late, ['p1']);

  assert.deepEqual(await bridge.y8AwardAchievements(['First Win', 'Owned', 'Dup', 'Broken', 'Missing']), {
    'First Win': 'awarded', Owned: 'owned', Dup: 'owned', Broken: 'failed', Missing: 'unavailable',
  });
  assert.deepEqual(awarded, [{ achievement: 'First Win', achievementKey: 'k1', overwrite: false, allowDuplicates: false }]);
  assert.deepEqual(await bridge.y8AwardAchievements([]), {});
  list = new Error('offline');
  assert.deepEqual(await bridge.y8AwardAchievements(['First Win']), { 'First Win': 'failed' });

  assert.equal(await bridge.y8SaveScore('fastest', 40.4, false), true);
  assert.equal(await bridge.y8SaveScore('fastest', 0.2), false);
  assert.equal(await bridge.y8SaveScore('fastest', Number.NaN), false);
  assert.equal(await bridge.y8SaveScore('fastest', 13), false);
  assert.deepEqual(scores, [{ table: 'fastest', points: 40, allowDuplicates: false, highest: false }]);
  assert.equal(await bridge.y8ShowLeaderboard('fastest', false), true);
  assert.equal(await bridge.y8ShowLeaderboard('bad'), false);
  assert.deepEqual(boards, [{ table: 'fastest', highest: false }]);

  auth(null);
  auth({ pid: '', nickname: 'nobody' });
  stop();
  auth({ pid: 'p2', nickname: 'Cao' });
  assert.deepEqual([seen, late], [['Liu', null], ['p1', undefined, 'p2']]);
  sdk.login = () => { throw new Error('popup blocked'); };
  assert.equal(bridge.y8Login(), false);
  assert.deepEqual(errors, [
    'Y8 award failed: not signed in', 'Y8 achievements failed: offline', 'Y8 score failed: 207',
    'Y8 leaderboard failed: null', 'Y8 login failed: popup blocked',
  ]);

  // Signed in at boot through autoLogin; an SDK without onAuth or award support degrades to 'unavailable'.
  const signedIn = await bridgeOn(t, y8Page({ init() {}, login() {}, getUser: () => ({ pid: 'p9', nickname: 'Sun' }) }).win, { y8Accounts: true });
  assert.equal(signedIn.y8Player()?.nickname, 'Sun');
  assert.deepEqual(await signedIn.y8AwardAchievements(['First Win']), { 'First Win': 'unavailable' });
  assert.equal(await signedIn.y8SaveScore('fastest', 5), false);
  assert.equal(await signedIn.y8ShowLeaderboard('fastest'), false);
  const bare = await bridgeOn(t, y8Page({ init() {}, login() {} }).win, { y8Accounts: true });
  assert.equal(bare.y8Player(), null);
  await bridgeOn(t, y8Page({ init() {}, login() {}, getUser: () => { throw new Error('storage'); } }).win, { y8Accounts: true });

  // Off by default, on other portals and without a login function: no prompts, nothing sent.
  const off = await bridgeOn(t, y8Page(sdk).win);
  assert.deepEqual([calls.at(-1), off.y8AccountsAvailable(), off.y8Login(), off.y8Player()], [[{ appId: 'app', autoLogin: false }, { gameId: 'game' }], false, false, null]);
  assert.deepEqual(await off.y8AwardAchievements(['First Win']), { 'First Win': 'unavailable' });
  assert.deepEqual([await off.y8SaveScore('fastest', 5), await off.y8ShowLeaderboard('fastest')], [false, false]);
  const noLogin = await bridgeOn(t, y8Page({ init() {} }).win, { y8Accounts: true });
  assert.equal(noLogin.y8AccountsAvailable(), false);
  assert.equal(createPortalBridge({ y8Accounts: true }).y8AccountsAvailable(), false);
});
