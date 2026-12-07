import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
// The package root entry, as games import it.
import {
  buildFeedbackSlip,
  buildGaBaseEvent,
  buildGitHubBugUrl,
  buildGitHubIdeaUrl,
  buildMailtoUrl,
  createAnalytics,
  createPortalBridge,
  detectBrowserOs,
  detectLangFromCode,
  generateUuidV4,
  getFeedbackStrings,
  resolveAnalyticsBackend,
  safeStorage,
  sanitizeGaPart,
  signGameAnalyticsBody,
  supportsExternalLinks,
} from '../src/index.ts';
import { packPortals } from '../bin/pack-portals.mjs';
import { scratchDir, stubGlobals, withoutAnalyticsEnv } from './helpers.ts';

test('portal bridge: safeStorage fallback, language detection & portal capability gating', async (t) => {
  stubGlobals(t, { localStorage: undefined, sessionStorage: undefined });
  safeStorage.set('kit_test_k', 'v123');
  assert.equal(safeStorage.get('kit_test_k'), 'v123');
  safeStorage.remove('kit_test_k');
  assert.equal(safeStorage.get('kit_test_k'), null);

  assert.equal(detectLangFromCode('zh-CN'), 'zh');
  assert.equal(detectLangFromCode('uk-UA'), 'ru');
  assert.equal(detectLangFromCode('es-MX'), 'es');
  assert.equal(detectLangFromCode('pt-BR'), 'pt');
  assert.equal(detectLangFromCode('fr-FR'), 'en');

  const bridge = createPortalBridge({ validIapIds: ['no_ads'] as const });
  // Node / unannotated standalone defaults to ad-free itch target
  assert.equal(bridge.getTarget(), 'itch');
  assert.equal(bridge.supportsAds(), false);
  assert.equal(bridge.supportsIap(), false);
  assert.equal(bridge.supportsExternalLinks(), true);
  assert.equal(await bridge.requestMidgameAd(), false);
  const adRes = await bridge.requestRewardedAd('bonus');
  assert.equal(adRes.rewarded, false);
  assert.equal(adRes.reason, 'unavailable');
});

test('midgame pacing: Poki and CrazyGames SDKs pace ads, other ad portals keep the client cooldown', async () => {
  const g = globalThis as Record<string, unknown>;
  const savedWindow = g.window;
  try {
    let pokiBreaks = 0;
    // A break that plays an ad calls onStart; one that settles without calling it is not counted as shown.
    const commercialBreak = async (onStart?: () => void) => {
      pokiBreaks += 1;
      onStart?.();
    };
    g.window = { PokiSDK: { init: async () => {}, commercialBreak, gameplayStart() {}, gameplayStop() {} } };
    const poki = createPortalBridge({ validIapIds: [] as const });
    await poki.init();
    assert.equal(poki.provider, 'poki');
    assert.equal(poki.pacesAdsItself(), true);
    assert.equal(await poki.requestMidgameAd({ nowMs: 1_000 }), true);
    assert.equal(await poki.requestMidgameAd({ nowMs: 2_000 }), true, 'no client-side timer on Poki');
    assert.equal(pokiBreaks, 2);

    let cgAds = 0;
    g.window = {
      CrazyGames: {
        SDK: {
          init: async () => {},
          game: { loadingStart() {}, loadingStop() {}, gameplayStart() {}, gameplayStop() {} },
          ad: { requestAd: (_type: string, cb: { adFinished: () => void }) => { cgAds += 1; cb.adFinished(); } },
        },
      },
    };
    const cg = createPortalBridge({ validIapIds: [] as const });
    await cg.init();
    assert.equal(cg.provider, 'crazygames');
    assert.equal(await cg.requestMidgameAd({ nowMs: 1_000 }), true);
    assert.equal(await cg.requestMidgameAd({ nowMs: 2_000 }), true, 'CrazyGames SDK paces midrolls itself');
    assert.equal(cgAds, 2);

    let yaAds = 0;
    g.window = {
      YaGames: {
        init: async () => ({
          environment: { i18n: { lang: 'en' } },
          features: { LoadingAPI: { ready() {} } },
          adv: { showFullscreenAdv: ({ callbacks }: { callbacks: { onClose: (shown: boolean) => void } }) => { yaAds += 1; callbacks.onClose(true); } },
        }),
      },
    };
    const other = createPortalBridge({ validIapIds: [] as const });
    await other.init();
    assert.equal(other.pacesAdsItself(), false);
    assert.equal(await other.requestMidgameAd({ nowMs: 1_000 }), true);
    assert.equal(await other.requestMidgameAd({ nowMs: 2_000 }), false, 'client cooldown still applies elsewhere');
    assert.equal(yaAds, 1);
  } finally {
    g.window = savedWindow;
  }
});

test('analytics: portal CSP/zero-external routing, GA HMAC-SHA256 signing & error buffer', async () => {
  const cfg = { gaGameKey: 'g_key', gaSecretKey: 's_secret_123', ymCounterId: 98765432 };

  // Poki enforces zero external requests by default
  assert.equal(resolveAnalyticsBackend('poki', 'poki', cfg), 'none');
  assert.equal(resolveAnalyticsBackend('poki', 'standalone', cfg), 'none');
  assert.equal(resolveAnalyticsBackend('poki', 'poki', cfg, { pokiZeroExternal: false }), 'gameanalytics');

  // Playhop strictly routes to Yandex Metrica, never GameAnalytics
  assert.equal(resolveAnalyticsBackend('playhop', 'playhop', cfg), 'yandex_metrica');
  assert.equal(resolveAnalyticsBackend('playhop', 'standalone', { gaGameKey: 'g', gaSecretKey: 's' }), 'none');

  // CrazyGames & itch use GameAnalytics; e2e stays silent unless forced
  assert.equal(resolveAnalyticsBackend('crazygames', 'crazygames', cfg), 'gameanalytics');
  assert.equal(resolveAnalyticsBackend('itch', 'standalone', cfg), 'gameanalytics');
  assert.equal(resolveAnalyticsBackend('crazygames', 'crazygames', cfg, { isE2e: true }), 'none');
  assert.equal(
    resolveAnalyticsBackend('crazygames', 'crazygames', cfg, { isE2e: true, forceTestAnalytics: true }),
    'gameanalytics',
  );

  // Exact HMAC-SHA256 Base64 signature matches Node crypto
  const body = JSON.stringify({ platform: 'webgl', os_version: 'webgl 1.0', sdk_version: 'rest api v2' });
  const expected = createHmac('sha256', cfg.gaSecretKey).update(body, 'utf8').digest('base64');
  assert.equal(await signGameAnalyticsBody(body, cfg.gaSecretKey), expected);

  const sid = generateUuidV4();
  assert.match(sid, /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
  const base = buildGaBaseEvent({
    userId: generateUuidV4(),
    sessionId: sid,
    sessionNum: 2,
    device: 'desktop',
    build: '1.0.0-crazygames',
    tsOffsetSec: 0,
    nowMs: 1_765_000_000_000,
  });
  assert.equal(base.v, 2);
  assert.equal(base.platform, 'webgl');
  assert.equal(sanitizeGaPart('v1.0/bad:part!'), 'v1.0_bad_part_');

  // Recent error buffer captures last 3 deduplicated sanitized summaries even when backend === 'none'
  const analytics = createAnalytics({ gamePrefix: 'demo' });
  analytics.trackError('pageerror', 'Err A', 'combat');
  analytics.trackError('pageerror', 'Err A', 'combat');
  analytics.trackError('unhandledrejection', 'Err B', 'shop');
  analytics.trackError('webgl_lost', 'Err C', 'canvas');
  analytics.trackError('react_error', 'Err D', 'Modal');
  const recent = analytics.getRecentErrors();
  assert.equal(recent.length, 3);
  assert.ok(recent.some((e) => e.includes('Err D')));
  assert.ok(!recent.some((e) => e.includes('Err A')));
});

test('feedback: strict outbound-link gate on ad portals & pre-filled links on itch.io', () => {
  assert.equal(detectBrowserOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0.0.0 Safari/537.36', 0), 'Chrome · macOS');
  assert.equal(detectBrowserOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 5), 'Safari · iPadOS');
  assert.equal(getFeedbackStrings('zh').copyBtn, '复制诊断信息');
  assert.equal(getFeedbackStrings('unknown').copyBtn, 'Copy Diagnostics');

  for (const portal of ['poki', 'crazygames', 'playhop'] as const) {
    assert.equal(supportsExternalLinks(portal, portal), false);
    assert.equal(supportsExternalLinks(portal, 'standalone'), false);
    const slip = buildFeedbackSlip({
      gameTitle: 'Next Hit Game',
      version: '1.0.0',
      lang: 'en',
      target: portal,
      provider: portal,
      stateSummary: 'Level 3',
      recentErrors: [],
      viewport: '1280x720',
      browserOs: 'Chrome · Windows',
    });
    assert.equal(buildGitHubBugUrl(slip, { gameOption: 'Other / 其他', target: portal, provider: portal }), null);
    assert.equal(buildGitHubIdeaUrl({ gameOption: 'Other / 其他', target: portal, provider: portal }), null);
    assert.equal(buildMailtoUrl(slip, { gameTitle: 'Next Hit Game', target: portal, provider: portal }), null);
  }

  assert.equal(supportsExternalLinks('itch', 'standalone'), true);
  const itchSlip = buildFeedbackSlip({
    gameTitle: 'Next Hit Game',
    version: '1.2.3',
    lang: 'zh',
    target: 'itch',
    provider: 'standalone',
    stateSummary: 'Stage 5',
    recentErrors: ['[pageerror@boot] Test'],
    viewport: '1280x720',
    browserOs: 'Safari · macOS',
  });
  const bugUrl = buildGitHubBugUrl(itchSlip, {
    gameOption: 'Fate Legion / 命运军团',
    target: 'itch',
    provider: 'standalone',
  });
  assert.ok(bugUrl?.startsWith('https://github.com/iCodeWoodsGames/feedback/issues/new?'));
  assert.ok(bugUrl?.includes('template=bug.yml'));
  assert.ok(bugUrl?.includes('v1.2.3'));
  assert.ok(
    buildMailtoUrl(itchSlip, { gameTitle: 'Next Hit Game', target: 'itch', provider: 'standalone' })?.startsWith(
      'mailto:icodewoods@gmail.com?',
    ),
  );
});

test('web-game-pack CLI: packs 4 compliant portal ZIPs & respects Poki/Playhop isolation', (t) => {
  withoutAnalyticsEnv(t);
  t.mock.method(console, 'log', () => {});
  const tmp = mkdtempSync(path.join(scratchDir(), 'wgk-pack-'));
  try {
    mkdirSync(path.join(tmp, 'dist', 'assets'), { recursive: true });
    writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'sample-game', version: '2.1.0' }));
    writeFileSync(
      path.join(tmp, 'dist', 'index.html'),
      '<!doctype html><html><head><title>Sample</title><script type="module" src="./assets/app.js"></script></head><body></body></html>',
    );
    writeFileSync(path.join(tmp, 'dist', 'assets', 'app.js'), 'console.log("ok");');
    writeFileSync(
      path.join(tmp, '.env.analytics.local'),
      'GA_GAME_KEY=test_ga_key\nGA_SECRET_KEY=test_ga_secret\nYM_PLAYHOP_COUNTER_ID=11223344\n',
    );

    writeFileSync(path.join(tmp, 'portal.config.json'), JSON.stringify({ y8: { appId: 'test-app' } }));
    // No `portals` list: current launch channels only.
    const defaults = packPortals(tmp);
    assert.deepEqual(defaults.map((r) => r.id), ['crazygames', 'itch', 'y8', 'gamejolt']);
    rmSync(path.join(tmp, 'dist-portals'), { recursive: true, force: true });

    writeFileSync(path.join(tmp, 'portal.config.json'), JSON.stringify({ portals: ['playhop', 'crazygames', 'poki', 'itch'] }));
    const results = packPortals(tmp);
    assert.equal(results.length, 4);
    for (const r of results) assert.equal(existsSync(r.zipPath), true);

    const readZipHtml = (portal) =>
      execFileSync('unzip', ['-p', path.join(tmp, 'dist-portals', `sample-game-v2.1.0-${portal}.zip`), 'index.html'], {
        encoding: 'utf8',
      });

    // Poki injects Poki SDK v2 and ZERO analytics config/scripts
    const pokiHtml = readZipHtml('poki');
    assert.ok(pokiHtml.includes('poki-sdk.js'));
    assert.ok(!pokiHtml.includes('__ANALYTICS_CONFIG__'));
    assert.ok(!pokiHtml.includes('test_ga_key'));

    // Playhop injects /sdk.js + Yandex Metrica ONLY (never GA keys)
    const playhopHtml = readZipHtml('playhop');
    assert.ok(playhopHtml.includes('src="/sdk.js"'));
    assert.ok(playhopHtml.includes('mc.yandex.ru/metrika/tag.js'));
    assert.ok(!playhopHtml.includes('test_ga_key'));

    // CrazyGames injects CrazyGames SDK v3 + GA config (never YM)
    const cgHtml = readZipHtml('crazygames');
    assert.ok(cgHtml.includes('crazygames-sdk-v3.js'));
    assert.ok(cgHtml.includes('test_ga_key'));
    assert.ok(!cgHtml.includes('mc.yandex.ru'));

    // itch.io injects zero ad SDK scripts + GA config
    const itchHtml = readZipHtml('itch');
    assert.ok(!itchHtml.includes('crazygames-sdk-v3.js'));
    assert.ok(!itchHtml.includes('poki-sdk.js'));
    assert.ok(itchHtml.includes('test_ga_key'));

    // Also verify invoking web-game-pack through a symlink (like node_modules/.bin/web-game-pack)
    rmSync(path.join(tmp, 'dist-portals'), { recursive: true, force: true });
    const binLink = path.join(tmp, 'web-game-pack-link');
    symlinkSync(path.resolve(import.meta.dirname, '..', 'bin', 'pack-portals.mjs'), binLink);
    const out = execFileSync(process.execPath, [binLink, '--root', tmp], { encoding: 'utf8' });
    assert.ok(out.includes('web-game-pack · sample-game v2.1.0'));
    assert.equal(existsSync(path.join(tmp, 'dist-portals', 'sample-game-v2.1.0-poki.zip')), true);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
