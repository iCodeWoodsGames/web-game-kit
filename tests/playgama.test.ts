import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestContext } from 'node:test';
import type { PlatformAnalytics } from '../src/analytics.ts';
import { PortalBridge, safeStorage } from '../src/portal.ts';
import type { PortalBridgeOptions } from '../src/portal.ts';
import { MemoryStorage, stubGlobals } from './helpers.ts';


type Listener = (value: unknown) => void;

/** A Playgama Bridge fake; each ad call replays the next scripted state list synchronously, like a too-early ad. */
function playgamaFake(overrides: { platform?: object; advertisement?: object; storage?: object; payments?: object; initialize?: () => Promise<unknown> } = {}) {
  const listeners = new Map<string, Listener>();
  const calls: string[] = [];
  const sent: string[] = [];
  const adScripts: string[][] = [];
  const on = (event: string, callback: Listener) => listeners.set(event, callback);
  const show = (event: string) => () => {
    for (const state of adScripts.shift() ?? []) listeners.get(event)!(state);
  };
  const bridge = {
    initialize: async () => calls.push('initialize'),
    setGameLoadingProgress: (percent: number) => calls.push(`progress:${percent}`),
    platform: {
      on,
      language: 'zh-CN',
      sendMessage: (message: string, options?: object) => {
        calls.push(options && Object.keys(options).length ? `message:${message}:${JSON.stringify(options)}` : `message:${message}`);
        return Promise.reject(new Error('not on a portal'));
      },
      ...overrides.platform,
    },
    advertisement: {
      on,
      isInterstitialSupported: true,
      isRewardedSupported: true,
      showInterstitial: show('interstitial_state_changed'),
      showRewarded: show('rewarded_state_changed'),
      ...overrides.advertisement,
    },
    storage: overrides.storage,
    payments: overrides.payments,
    analytics: { send: (event: string, data: object) => sent.push(`${event}:${JSON.stringify(data)}`) } as { send?: unknown },
    ...(overrides.initialize ? { initialize: overrides.initialize } : {}),
  };
  const emit = (event: string, value: unknown) => listeners.get(event)!(value);
  return { bridge, calls, adScripts, emit, sent };
}

function analyticsSpy() {
  const events: string[] = [];
  const analytics = {
    trackAd: (placement: string, stage: string) => events.push(`${placement}:${stage}`),
    trackMidgame: (shown: boolean) => events.push(`midgame:${shown ? 'shown' : 'skipped'}`),
    trackError: (_kind: string, message: string) => events.push(`error:${message}`),
  } as unknown as PlatformAnalytics;
  return { events, analytics };
}

async function playgamaBridge(t: TestContext, bridgeSdk: unknown, opts?: PortalBridgeOptions<string, string>, hostname?: string) {
  const local = new MemoryStorage();
  const location = hostname === undefined ? {} : { location: { hostname } };
  stubGlobals(t, { window: { __PORTAL_TARGET__: 'playgama', bridge: bridgeSdk, ...location }, localStorage: local });
  const spy = analyticsSpy();
  const bridge = new PortalBridge({ analytics: spy.analytics, ...opts });
  const lang = await bridge.init();
  return { bridge, lang, local, events: spy.events };
}

test('Playgama init maps platform.language with the kit table by default and with the game\'s detectLang', async (t) => {
  const detectLang = (raw: string) => ({ tr: 'tr', uk: 'uk', be: 'ru' } as Record<string, string>)[raw.slice(0, 2).toLowerCase()] ?? null;
  const rows: Array<[string | undefined, string, string | null]> = [
    ['tr', 'en', 'tr'],
    ['tr-TR', 'en', 'tr'],
    ['uk', 'ru', 'uk'],
    ['be', 'ru', 'ru'],
    [undefined, 'en', null],
  ];
  for (const [language, kit, game] of rows) {
    assert.equal((await playgamaBridge(t, playgamaFake({ platform: { language } }).bridge)).lang, kit, `${language} default`);
    assert.equal((await playgamaBridge(t, playgamaFake({ platform: { language } }).bridge, { detectLang })).lang, game, `${language} detectLang`);
  }
  const thrown = await playgamaBridge(t, playgamaFake({ platform: { language: 'tr' } }).bridge, { detectLang: () => { throw new Error('game bug'); } });
  assert.deepEqual([thrown.lang, thrown.bridge.provider, thrown.events], [null, 'playgama', ['error:detectLang("tr"): Error: game bug']]);
});

test('Playgama boots through Bridge and relays language, loading, game_ready, links, host pause and host audio', async (t) => {
  const fake = playgamaFake({ platform: { isPaused: true, isAudioEnabled: false, isExternalLinksAllowed: false } });
  const { bridge, lang } = await playgamaBridge(t, fake.bridge);
  assert.equal(lang, 'zh');
  assert.equal(bridge.provider, 'playgama');
  assert.ok(bridge.hasLiveAds() && bridge.supportsAds() && bridge.pacesAdsItself() && bridge.supportsRewardedAds());
  assert.equal(bridge.supportsExternalLinks(), false);
  fake.bridge.platform.isExternalLinksAllowed = true;
  assert.equal(bridge.supportsExternalLinks(), true);

  const paused: boolean[] = [];
  const audio: boolean[] = [];
  bridge.setHooks({ onAdPause: (active) => paused.push(active), onHostAudio: (enabled) => audio.push(enabled) });
  assert.deepEqual(audio, [false], 'audio already off is reported at once');
  fake.emit('audio_state_changed', false);
  fake.emit('audio_state_changed', true);
  fake.emit('audio_state_changed', true);
  assert.deepEqual(audio, [false, true]);
  assert.equal(bridge.hostAudioEnabled, true);
  assert.deepEqual(paused, [true], 'a host pause at boot is reported at once');
  fake.emit('pause_state_changed', false);
  fake.emit('pause_state_changed', true);
  assert.deepEqual(paused, [true, false, true]);

  bridge.setLoadingProgress(42.4);
  bridge.signalReady();
  bridge.setLoadingProgress(100);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(fake.calls, ['initialize', 'progress:42', 'message:game_ready']);
  // Ad events outside an ad flow are ignored.
  fake.emit('interstitial_state_changed', 'closed');
});

test('Playgama lifecycle: level_started once, paused/resumed around stops, completed/failed reopen the next level', async (t) => {
  const fake = playgamaFake();
  const { bridge } = await playgamaBridge(t, fake.bridge);
  bridge.signalReady();
  bridge.levelCompleted();
  bridge.gameplayStop();
  bridge.gameplayStart();
  bridge.gameplayStart();
  bridge.gameplayStop();
  bridge.gameplayStart();
  bridge.setGameplayActive(false);
  bridge.setLevel({ world: 'city-1', level: '1' });
  bridge.levelCompleted({ world: 'city-1', level: '2' });
  bridge.gameplayStart();
  bridge.levelFailed();
  bridge.levelFailed({ world: 'city-1', level: '3' });
  await new Promise((resolve) => setImmediate(resolve));
  const level = (n: string) => `:{"world":"city-1","level":"${n}"}`;
  assert.deepEqual(fake.calls, [
    'initialize', 'message:game_ready',
    'message:level_started', 'message:level_paused', 'message:level_resumed', 'message:level_paused',
    `message:level_completed${level('1')}`,
    `message:level_started${level('2')}`,
    `message:level_failed${level('2')}`, `message:level_started${level('2')}`,
    `message:level_failed${level('2')}`, `message:level_started${level('3')}`,
  ]);

  // A Bridge that throws or has no sendMessage never breaks gameplay calls.
  fake.bridge.platform.sendMessage = () => {
    throw new Error('not supported');
  };
  bridge.gameplayStop();
  (fake.bridge.platform as { sendMessage?: unknown }).sendMessage = undefined;
  bridge.gameplayStart();
  bridge.levelCompleted();
});

test('Playgama ads: too-early failures, shown interstitials and every rewarded outcome', async (t) => {
  const fake = playgamaFake();
  const { bridge, events } = await playgamaBridge(t, fake.bridge, { adTimeoutMs: 20 });
  const paused: boolean[] = [];
  bridge.setHooks({ onAdPause: (active) => paused.push(active) });

  fake.adScripts.push(['loading', 'failed']);
  assert.equal(await bridge.requestMidgameAd(), false);
  fake.adScripts.push(['loading', 'opened', 'closed']);
  assert.equal(await bridge.requestMidgameAd(), true, 'Playgama paces ads itself; no client cooldown');
  assert.deepEqual(paused, [true, false, true, false]);

  fake.adScripts.push(['loading', 'opened', 'rewarded', 'closed']);
  assert.deepEqual(await bridge.requestRewardedAd('tip'), { rewarded: true, reason: 'completed' });
  fake.adScripts.push(['loading', 'opened', 'closed']);
  assert.deepEqual(await bridge.requestRewardedAd('tip'), { rewarded: false, reason: 'cancelled' });
  fake.adScripts.push(['loading', 'failed']);
  assert.deepEqual(await bridge.requestRewardedAd('tip'), { rewarded: false, reason: 'unavailable' });
  fake.adScripts.push(['loading']);
  assert.deepEqual(await bridge.requestRewardedAd('tip'), { rewarded: false, reason: 'error' });
  assert.deepEqual(events, [
    'midgame:skipped', 'midgame:shown',
    'tip:start', 'tip:complete', 'tip:start', 'tip:skip', 'tip:start', 'tip:nofill', 'tip:start', 'tip:error',
  ]);

  // Events of the other ad kind do not end a flow; a throwing show call ends it as not shown.
  fake.adScripts.push([]);
  const pending = bridge.requestRewardedAd('tip');
  fake.emit('interstitial_state_changed', 'closed');
  fake.emit('rewarded_state_changed', 'opened');
  fake.emit('rewarded_state_changed', 'closed');
  assert.deepEqual(await pending, { rewarded: false, reason: 'cancelled' });
  fake.bridge.advertisement.showInterstitial = () => {
    throw new Error('Bridge not ready');
  };
  assert.equal(await bridge.requestMidgameAd(), false);
});

test('Playgama hides unsupported ad kinds', async (t) => {
  const fake = playgamaFake({ advertisement: { isInterstitialSupported: false, isRewardedSupported: false } });
  const { bridge } = await playgamaBridge(t, fake.bridge);
  assert.equal(bridge.supportsRewardedAds(), false);
  assert.equal(await bridge.requestMidgameAd(), false);
  assert.equal((await bridge.requestRewardedAd('tip')).rewarded, false);
  assert.deepEqual(fake.calls, ['initialize']);
});

test('Playgama stays standalone when Bridge is missing, fails or hangs, and other portals keep supportsRewardedAds', async (t) => {
  for (const bridgeSdk of [
    undefined,
    playgamaFake({ initialize: () => Promise.reject(new Error('no config')) }).bridge,
    playgamaFake({ initialize: () => new Promise(() => {}) }).bridge,
  ]) {
    const { bridge, lang } = await playgamaBridge(t, bridgeSdk, { initTimeoutMs: 30 });
    assert.equal(bridge.provider, 'standalone');
    assert.equal(lang, null);
  }
  stubGlobals(t, { window: { __PORTAL_TARGET__: 'itch' } });
  assert.equal(new PortalBridge().supportsRewardedAds(), true);
});

test('Playgama reports Bridge init time once; a throwing or rejecting analytics.send never blocks boot', async (t) => {
  const fake = playgamaFake();
  const { bridge } = await playgamaBridge(t, fake.bridge);
  assert.equal(bridge.provider, 'playgama');
  assert.match(fake.sent.join(), /^bridge_init:\{"ms":\d+,"late":false\}$/);
  for (const send of [() => { throw new Error('no analytics'); }, () => Promise.reject(new Error('offline')), undefined]) {
    const other = playgamaFake();
    other.bridge.analytics.send = send;
    assert.equal((await playgamaBridge(t, other.bridge)).bridge.provider, 'playgama');
  }
});

test('Playgama attaches a Bridge that initializes after the timeout: game_ready, level, ads, hook; storage stays local', async (t) => {
  const late = (fake: ReturnType<typeof playgamaFake>) => {
    let resolveInit!: () => void;
    fake.bridge.initialize = () => new Promise<number>((resolve) => {
      resolveInit = () => resolve(fake.calls.push('initialize'));
    });
    return () => resolveInit();
  };
  const reads: string[] = [];
  const fake = playgamaFake({ storage: { get: async (keys: string[]) => reads.push(...keys) } });
  const finishInit = late(fake);
  const { bridge, lang, local, events } = await playgamaBridge(t, fake.bridge, { initTimeoutMs: 30, storageKeys: ['save'] });
  assert.equal(lang, null);
  assert.equal(bridge.provider, 'standalone');
  assert.deepEqual(events, ['error:Playgama Bridge not ready after 30ms; started standalone']);
  const attached: string[] = [];
  bridge.setHooks({ onAdPause: () => undefined, onLateSdkReady: (provider) => attached.push(provider) });
  bridge.signalReady();
  bridge.setLevel({ world: 'city-1', level: '1' });
  bridge.gameplayStart();
  safeStorage.set('save', 'before');

  finishInit();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(attached, ['playgama']);
  assert.equal(bridge.provider, 'playgama');
  assert.ok(bridge.hasLiveAds());
  assert.deepEqual(fake.calls, ['initialize', 'message:game_ready', 'message:level_started:{"world":"city-1","level":"1"}']);
  assert.match(fake.sent.join(), /^bridge_init:\{"ms":\d+,"late":true\}$/);
  bridge.signalReady();
  fake.adScripts.push(['loading', 'opened', 'closed']);
  assert.equal(await bridge.requestMidgameAd(), true);
  safeStorage.set('save', 'after');
  assert.deepEqual(reads, [], 'a late Bridge never loads storage');
  assert.equal(local.getItem('save'), 'after', 'the session keeps localStorage');

  // Attached before signalReady and with a paused level: game_ready waits for signalReady, the level is replayed paused.
  const early = playgamaFake();
  const finishEarly = late(early);
  const second = await playgamaBridge(t, early.bridge, { initTimeoutMs: 30 });
  second.bridge.gameplayStart();
  second.bridge.gameplayStop();
  finishEarly();
  await new Promise((resolve) => setImmediate(resolve));
  second.bridge.signalReady();
  assert.deepEqual(early.calls, ['initialize', 'message:level_started', 'message:level_paused', 'message:game_ready']);

  // Neither a ready nor a level to replay; no hooks set.
  const quiet = playgamaFake();
  const finishQuiet = late(quiet);
  const third = await playgamaBridge(t, quiet.bridge, { initTimeoutMs: 30 });
  finishQuiet();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(third.bridge.provider, 'playgama');
  assert.deepEqual(quiet.calls, ['initialize']);
});

test('Playgama stays standalone when a Bridge that timed out later fails to initialize', async (t) => {
  let failInit!: () => void;
  const fake = playgamaFake({ initialize: () => new Promise((_, reject) => { failInit = () => reject(new Error('no config')); }) });
  const { bridge } = await playgamaBridge(t, fake.bridge, { initTimeoutMs: 30 });
  const attached: string[] = [];
  bridge.setHooks({ onAdPause: () => undefined, onLateSdkReady: (provider) => attached.push(provider) });
  failInit();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(bridge.provider, 'standalone');
  assert.deepEqual(attached, []);
  assert.deepEqual(fake.sent, []);
});

test('Playgama keeps localStorage when Bridge storage is absent or does not load', async (t) => {
  for (const storage of [undefined, { get: async () => 'nope' }, { get: () => new Promise(() => {}) }]) {
    const fake = playgamaFake({ storage });
    const { bridge, local, events } = await playgamaBridge(t, fake.bridge, { storageKeys: ['save'], initTimeoutMs: 30 });
    assert.equal(bridge.provider, 'playgama');
    safeStorage.set('save', 'local');
    assert.equal(local.getItem('save'), 'local');
    assert.deepEqual(events, storage ? ['error:Playgama storage did not load; saving to localStorage'] : []);
  }
  const fake = playgamaFake({ storage: { get: async () => { throw new Error('unused'); } } });
  await playgamaBridge(t, fake.bridge);
  safeStorage.set('save', 'still local');
  assert.equal(safeStorage.get('save'), 'still local');
});

test('Playgama storage without a writer keeps a session copy only', async (t) => {
  const storage = {
    get: async () => [null],
    delete: async () => { throw new Error('read only'); },
  };
  const fake = playgamaFake({ storage });
  const { local } = await playgamaBridge(t, fake.bridge, { storageKeys: ['readonly'] });
  assert.equal(await safeStorage.set('readonly', 'new'), 'session');
  assert.equal(safeStorage.get('readonly'), 'new');
  assert.equal(local.getItem('readonly'), null);
  safeStorage.remove('readonly');
  assert.equal(safeStorage.get('readonly'), null);
});

test('Playgama storage replaces localStorage once loaded: reads memory, writes and deletes through Bridge', async (t) => {
  const writes: string[] = [];
  const storage = {
    get: async (keys: string[], tryParseJson?: boolean) => {
      writes.push(`get:${keys.join(',')}:${tryParseJson}`);
      return ['{"coins":5}', null, { legacy: true }];
    },
    set: async (key: string, value: string) => {
      writes.push(`set:${key}=${value}`);
      if (key === 'flaky') throw new Error('quota');
    },
    delete: async (key: string) => writes.push(`delete:${key}`),
  };
  const fake = playgamaFake({ storage });
  stubGlobals(t, { localStorage: new MemoryStorage() });
  safeStorage.set('gone', 'stale');
  const { local } = await playgamaBridge(t, fake.bridge, { storageKeys: ['save', 'gone', 'legacy'] });
  assert.equal(safeStorage.get('save'), '{"coins":5}');
  assert.equal(safeStorage.get('gone'), null);
  assert.equal(safeStorage.get('legacy'), '{"legacy":true}');

  assert.equal(await safeStorage.set('save', '{"coins":6}'), 'saved');
  assert.equal(await safeStorage.set('flaky', 'x'), 'session');
  assert.equal(safeStorage.get('flaky'), 'x');
  safeStorage.remove('legacy');
  safeStorage.setSession('tab', '1');
  assert.equal(safeStorage.get('save'), '{"coins":6}');
  assert.equal(safeStorage.get('legacy'), null);
  assert.equal(safeStorage.getSession('tab'), '1');
  assert.equal(safeStorage.getSession('unset'), null);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(writes, ['get:save,gone,legacy:false', 'set:save={"coins":6}', 'set:flaky=x', 'delete:legacy']);
  assert.equal(local.data.size, 0, 'Playgama saves never touch localStorage');

  // Bridge storage belongs to the page it loaded on; another window (a test's, or a reloaded frame) uses localStorage.
  const other = new MemoryStorage();
  stubGlobals(t, { window: {}, localStorage: other });
  safeStorage.set('save', 'other page');
  assert.equal(other.getItem('save'), 'other page');
});

/** Bridge payments fake; `purchase` waits for `settle(ok)` so tests control when the store dialog closes. */
function paymentsFake(owned: Array<{ id?: string } | null> = [], catalog: unknown = [{ id: 'remove_ads', price: '$1.99' }]) {
  const calls: string[] = [];
  let settle: (ok: boolean) => void = () => undefined;
  const payments = {
    isSupported: true,
    purchase: (id: string) => {
      calls.push(`purchase:${id}`);
      return new Promise((resolve, reject) => {
        settle = (ok) => (ok ? resolve({ id }) : reject(new Error('cancelled')));
      });
    },
    getPurchases: async () => {
      calls.push('getPurchases');
      return owned;
    },
    getCatalog: async () => catalog,
  };
  return { payments, calls, owned, settle: (ok: boolean) => settle(ok) };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

test('Remove-ads owned at launch: restored before boot, interstitials become no-ops, rewarded ads stay', async (t) => {
  const pay = paymentsFake([null, { id: 'coins' }, { id: 'remove_ads' }]);
  const fake = playgamaFake({ payments: pay.payments });
  const { bridge, events } = await playgamaBridge(t, fake.bridge);
  assert.equal(bridge.adsRemoved(), true);
  assert.equal(bridge.supportsRemoveAds(), true);
  const removed: string[] = [];
  bridge.setHooks({ onAdPause: () => undefined, onAdsRemoved: () => removed.push('removed') });
  assert.deepEqual(removed, ['removed'], 'already owned is reported at once');
  assert.equal(await bridge.restoreRemoveAds(), true);
  assert.deepEqual(removed, ['removed'], 'a repeated restore does not report again');

  fake.adScripts.push(['loading', 'opened', 'closed']);
  assert.equal(await bridge.requestMidgameAd(), false);
  assert.equal(fake.adScripts.length, 1, 'no interstitial was requested');
  assert.deepEqual(await bridge.requestRewardedAd('coins'), { rewarded: false, reason: 'cancelled' });
  assert.equal(await bridge.buyRemoveAds(), true);
  assert.deepEqual(pay.calls, ['getPurchases', 'getPurchases'], 'an owner is never sent to the store');
  assert.deepEqual(events, ['midgame:skipped', 'coins:start', 'coins:skip']);
});

test('Remove-ads purchase: one store dialog per tap, ownership on success, cancel leaves the game as it was', async (t) => {
  const pay = paymentsFake();
  const fake = playgamaFake({ payments: pay.payments });
  const { bridge } = await playgamaBridge(t, fake.bridge, { removeAdsProductId: 'remove_ads' });
  const removed: string[] = [];
  bridge.setHooks({ onAdPause: () => undefined, onAdsRemoved: () => removed.push('removed') });
  assert.equal(bridge.adsRemoved(), false);
  assert.equal(await bridge.removeAdsPrice(), '$1.99');

  // Cancel: Bridge is asked once more in case the player already owns it; nothing changes.
  const cancelled = bridge.buyRemoveAds();
  pay.settle(false);
  assert.equal(await cancelled, false);
  assert.deepEqual(removed, []);
  fake.adScripts.push(['loading', 'opened', 'closed']);
  assert.equal(await bridge.requestMidgameAd(), true);

  const first = bridge.buyRemoveAds();
  assert.equal(await bridge.buyRemoveAds(), false, 'a second tap while the dialog is open is ignored');
  pay.settle(true);
  assert.equal(await first, true);
  assert.deepEqual(removed, ['removed']);
  assert.deepEqual(pay.calls, ['getPurchases', 'purchase:remove_ads', 'getPurchases', 'purchase:remove_ads']);
  assert.equal(await bridge.requestMidgameAd(), false);
  assert.equal(await bridge.restoreRemoveAds(), true);

  // A purchase that fails because another session already bought it is restored.
  const other = paymentsFake();
  const second = await playgamaBridge(t, playgamaFake({ payments: other.payments }).bridge);
  const buying = second.bridge.buyRemoveAds();
  other.owned.push({ id: 'remove_ads' });
  other.settle(false);
  assert.equal(await buying, true);
});

test('Remove-ads is hidden where Bridge payments are unsupported or missing, and off Playgama', async (t) => {
  for (const payments of [{ ...paymentsFake().payments, isSupported: false }, undefined, { isSupported: true }]) {
    const { bridge } = await playgamaBridge(t, playgamaFake({ payments }).bridge);
    assert.equal(bridge.supportsRemoveAds(), false);
    assert.equal(await bridge.buyRemoveAds(), false);
    assert.equal(await bridge.restoreRemoveAds(), false);
    assert.equal(await bridge.removeAdsPrice(), null);
  }
  stubGlobals(t, { window: { __PORTAL_TARGET__: 'itch' }, localStorage: new MemoryStorage() });
  const itch = new PortalBridge();
  await itch.init();
  assert.equal(itch.supportsRemoveAds(), false);
  assert.equal(await itch.buyRemoveAds(), false);
});

test('Remove-ads is not sold on Playgama\'s qualification sandbox, where purchases are disabled; ownership still restores', async (t) => {
  for (const hostname of ['sb-abc123.games.playgama.net', 'SB-abc123.Games.Playgama.net']) {
    const pay = paymentsFake();
    const { bridge } = await playgamaBridge(t, playgamaFake({ payments: pay.payments }).bridge, undefined, hostname);
    assert.equal(bridge.supportsRemoveAds(), false, hostname);
    assert.equal(await bridge.removeAdsPrice(), null);
    assert.equal(await bridge.buyRemoveAds(), false);
    assert.deepEqual(pay.calls, ['getPurchases'], 'no store dialog on the sandbox');
    pay.owned.push({ id: 'remove_ads' });
    assert.equal(await bridge.restoreRemoveAds(), true);
    assert.equal(await bridge.requestMidgameAd(), false);
  }
  for (const hostname of ['abc123.games.playgama.net', 'sb-abc123.games.playgama.net.evil.example', 'sb-a.b.games.playgama.net', 'playgama.com']) {
    const pay = paymentsFake();
    const { bridge } = await playgamaBridge(t, playgamaFake({ payments: pay.payments }).bridge, undefined, hostname);
    assert.equal(bridge.supportsRemoveAds(), true, hostname);
    assert.equal(await bridge.removeAdsPrice(), '$1.99');
    const buying = bridge.buyRemoveAds();
    pay.settle(true);
    assert.equal(await buying, true);
  }
});

test('Remove-ads price: null without the product, a price, or an answer within initTimeoutMs', async (t) => {
  const catalogs: unknown[] = [
    [null, { id: 'coins', price: '$0.99' }], [{ id: 'remove_ads', price: '' }], [{ id: 'remove_ads' }], 'nope',
  ];
  for (const catalog of catalogs) {
    const { bridge } = await playgamaBridge(t, playgamaFake({ payments: paymentsFake([], catalog).payments }).bridge);
    assert.equal(await bridge.removeAdsPrice(), null);
  }
  for (const getCatalog of [() => Promise.reject(new Error('offline')), () => new Promise(() => {}), () => { throw new Error('sync'); }]) {
    const payments = { ...paymentsFake().payments, getCatalog };
    const { bridge } = await playgamaBridge(t, playgamaFake({ payments }).bridge, { initTimeoutMs: 30 });
    assert.equal(await bridge.removeAdsPrice(), null);
  }
  const custom = paymentsFake([], [{ id: 'no_ads', price: '1,99 €' }]);
  const { bridge } = await playgamaBridge(t, playgamaFake({ payments: custom.payments }).bridge, { removeAdsProductId: 'no_ads' });
  assert.equal(await bridge.removeAdsPrice(), '1,99 €');
});

test('Remove-ads restore: failures are reported, slow answers and late Bridges still grant ownership', async (t) => {
  const failing = { ...paymentsFake().payments, getPurchases: () => Promise.reject(new Error('offline')) };
  const failed = await playgamaBridge(t, playgamaFake({ payments: failing }).bridge);
  assert.equal(failed.bridge.adsRemoved(), false);
  assert.deepEqual(failed.events, ['error:Playgama getPurchases failed: Error: offline']);
  const odd = { ...paymentsFake().payments, getPurchases: async () => 'nope' };
  assert.equal((await playgamaBridge(t, playgamaFake({ payments: odd }).bridge)).bridge.adsRemoved(), false);

  // getPurchases slower than the init ceiling: the game boots, ownership arrives through the hook.
  let answer!: () => void;
  const slow = { ...paymentsFake().payments, getPurchases: () => new Promise((resolve) => { answer = () => resolve([{ id: 'remove_ads' }]); }) };
  const { bridge } = await playgamaBridge(t, playgamaFake({ payments: slow }).bridge, { initTimeoutMs: 30 });
  const removed: string[] = [];
  bridge.setHooks({ onAdPause: () => undefined, onAdsRemoved: () => removed.push('removed') });
  assert.equal(bridge.adsRemoved(), false);
  answer();
  await tick();
  assert.deepEqual(removed, ['removed']);

  // A failed purchase whose restore never answers still frees the buy button after initTimeoutMs.
  const hanging = { ...paymentsFake().payments, purchase: () => Promise.reject(new Error('cancelled')), getPurchases: () => new Promise(() => {}) };
  const stuck = await playgamaBridge(t, playgamaFake({ payments: hanging }).bridge, { initTimeoutMs: 30 });
  assert.equal(await stuck.bridge.buyRemoveAds(), false);

  // A Bridge that attaches late restores too.
  let finishInit!: () => void;
  const lateFake = playgamaFake({
    payments: paymentsFake([{ id: 'remove_ads' }]).payments,
    initialize: () => new Promise((resolve) => { finishInit = () => resolve(undefined); }),
  });
  const late = await playgamaBridge(t, lateFake.bridge, { initTimeoutMs: 30 });
  assert.equal(late.bridge.supportsRemoveAds(), false);
  finishInit();
  await tick();
  assert.equal(late.bridge.adsRemoved(), true);
});
