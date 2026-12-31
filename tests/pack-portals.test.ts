import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { auditExternalRequests, checkPortalLimits, packPortals } from '../bin/pack-portals.mjs';
import { scratchDir, withoutAnalyticsEnv } from './helpers.ts';

const BIN = path.resolve(import.meta.dirname, '..', 'bin', 'pack-portals.mjs');
const INDEX_HTML =
  '<!doctype html><html><head><title>Sample</title><script type="module" src="./assets/app.js"></script></head><body></body></html>';

interface GameFixture {
  pkg?: Record<string, unknown> | null;
  html?: string | null;
  distDir?: string;
  config?: Record<string, unknown>;
  env?: string;
}

/** A built game folder in the scratch dir, removed when the test ends. */
function game(t: TestContext, { pkg = { name: 'sample-game', version: '2.1.0' }, html = INDEX_HTML, distDir = 'dist', config, env }: GameFixture = {}) {
  const root = mkdtempSync(path.join(scratchDir(), 'pack-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  if (pkg) writeFileSync(path.join(root, 'package.json'), JSON.stringify(pkg));
  if (html !== null) {
    mkdirSync(path.join(root, distDir, 'assets'), { recursive: true });
    writeFileSync(path.join(root, distDir, 'index.html'), html);
    writeFileSync(path.join(root, distDir, 'assets', 'app.js'), 'console.log("game");');
  }
  if (config) writeFileSync(path.join(root, 'portal.config.json'), JSON.stringify({ y8: { appId: 'test-app' }, ...config }));
  if (env !== undefined) writeFileSync(path.join(root, '.env.analytics.local'), env);
  return root;
}

/** Silences the packer's console output for one test and returns a reader for the analytics label of each ZIP. */
function captureLabels(t: TestContext) {
  const log = t.mock.method(console, 'log', () => {});
  return () =>
    log.mock.calls
      .map((call) => String(call.arguments[0]))
      .filter((line) => line.startsWith('✅'))
      .map((line) => line.split('|').at(-1)?.trim());
}

const readZipHtml = (zipPath: string) => execFileSync('unzip', ['-p', zipPath, 'index.html'], { encoding: 'utf8' });

test('web-game-pack refuses to pack without package.json, a built index.html, relative assets or a known portal', (t) => {
  withoutAnalyticsEnv(t);
  captureLabels(t);
  assert.throws(() => packPortals(game(t, { pkg: null })), /package\.json not found in /);
  assert.throws(() => packPortals(game(t, { html: null })), /index\.html missing — run your build step before web-game-pack/);
  const absoluteAssets = '<html><head><title>x</title><script src="/assets/app.js"></script></head></html>';
  assert.throws(() => packPortals(game(t, { html: absoluteAssets })), /Expected relative \.\/assets\/ paths/);
  assert.throws(() => packPortals(game(t, { config: { portals: ['itch', 'steam'] } })), /Unsupported portal id: steam/);

  const optedOut = game(t, { html: absoluteAssets, config: { requireRelativeAssets: false, portals: ['itch'] } });
  assert.deepEqual(packPortals(optedOut).map((r: { id: string }) => r.id), ['itch']);
});

test('web-game-pack names ZIPs after the config slug or the unscoped package name and honours custom folders', (t) => {
  withoutAnalyticsEnv(t);
  captureLabels(t);
  const slugged = game(t, { config: { slug: 'my-slug', portals: ['itch'] } });
  packPortals(slugged);
  assert.deepEqual(readdirSync(path.join(slugged, 'dist-portals')), ['my-slug-v2.1.0-itch.zip']);

  const scoped = game(t, { pkg: { name: '@acme/space-game' }, config: { portals: ['itch'] } });
  packPortals(scoped);
  assert.deepEqual(readdirSync(path.join(scoped, 'dist-portals')), ['space-game-v1.0.0-itch.zip']);

  const unnamed = game(t, { pkg: {}, distDir: 'build', config: { portals: [], distDir: 'build', outDir: 'out/zips' } });
  const results = packPortals(unnamed);
  assert.deepEqual(
    results.map((r: { zipPath: string }) => path.relative(unnamed, r.zipPath)),
    ['crazygames', 'itch', 'y8', 'gamejolt'].map((id) => path.join('out', 'zips', `game-v1.0.0-${id}.zip`)),
    'an empty portals list packs the default portals',
  );
  assert.ok(results.every((r: { sizeBytes: number }) => r.sizeBytes > 0));
});

test('default targets require a real Y8 app configuration; legacy portals remain opt-in', (t) => {
  withoutAnalyticsEnv(t);
  captureLabels(t);
  for (const y8 of [undefined, {}, { appId: 42 }, { appId: '  ' }]) {
    assert.throws(() => packPortals(game(t, { config: { y8 } })), /Y8 requires y8.appId/);
  }
  assert.throws(() => packPortals(game(t)), /Y8 requires y8.appId/);
  for (const id of ['toString', '__proto__']) {
    assert.throws(() => packPortals(game(t, { config: { portals: [id] } })), /Unsupported portal id/);
  }
  assert.throws(() => packPortals(game(t, { html: '<html>./assets/</html>', config: { portals: ['itch'] } })), /closing <\/head>/);
});

test('Y8 is async, has public app/optional ad IDs and no telemetry; Game Jolt is SDK-free with its own analytics keys', (t) => {
  withoutAnalyticsEnv(t);
  captureLabels(t);
  const root = game(t, {
    config: { portals: ['y8', 'gamejolt'], y8: { appId: 'app</script>', gameId: 'game-id' } },
    env: 'GA_GAME_KEY=shared\nGA_SECRET_KEY=secret\nGA_GAMEJOLT_GAME_KEY=gj-key',
  });

  const [y8, gj] = packPortals(root);
  const y8Html = readZipHtml(y8.zipPath);
  assert.match(y8Html, /y8\.min\.js" async/);
  assert.match(y8Html, /"appId":"app\\u003c\/script>","gameId":"game-id"/);
  assert.ok(y8Html.indexOf('__PORTAL_TARGET__') < y8Html.indexOf('type="module"'));
  assert.ok(!y8Html.includes('__ANALYTICS_CONFIG__'));
  assert.equal(y8.analytics, null);
  assert.deepEqual(gj.analytics, { gaGameKey: 'gj-key', gaSecretKey: 'secret', gaSandbox: false });
  assert.match(readZipHtml(gj.zipPath), /__PORTAL_TARGET__="gamejolt"/);
  assert.ok(!readZipHtml(gj.zipPath).includes('y8.min.js'));
});

test('GamePix loads its SDK synchronously in manual lifecycle before the game, with no analytics or Y8 config', (t) => {
  withoutAnalyticsEnv(t);
  const labels = captureLabels(t);
  const root = game(t, { config: { portals: ['gamepix'] }, env: 'GA_GAME_KEY=shared\nGA_SECRET_KEY=secret' });
  const [gamepix] = packPortals(root);
  const html = readZipHtml(gamepix.zipPath);
  assert.match(html, /__PORTAL_TARGET__="gamepix"/);
  const sdkTag = '<script src="https://integration.gamepix.com/sdk/v3/gamepix.sdk.js"></script>';
  assert.ok(html.includes(sdkTag), 'no async: the SDK must sync localStorage before the game reads it');
  assert.ok(html.indexOf('window.GamePixConfig={lifecycle:"manual"}') < html.indexOf(sdkTag));
  assert.ok(html.indexOf(sdkTag) < html.indexOf('type="module"'));
  assert.ok(!html.includes('__ANALYTICS_CONFIG__') && !html.includes('__Y8_CONFIG__'));
  assert.equal(gamepix.analytics, null);
  assert.deepEqual(labels(), ['local-only']);
  assert.match(gamepix.zipPath, /sample-game-v2\.1\.0-gamepix\.zip$/);
});

/** The GamePix page packed from `html`. */
function gamepixHtml(t: TestContext, html: string, gamepix?: Record<string, unknown>) {
  const [{ zipPath }] = packPortals(game(t, { html, config: { portals: ['gamepix'], gamepix } }));
  return readZipHtml(zipPath);
}

const assertInOrder = (html: string, parts: string[]) => {
  const found = parts.map((part) => html.indexOf(part));
  assert.ok(!found.includes(-1), `missing: ${parts.filter((_, i) => found[i] < 0).join(' | ')}`);
  assert.deepEqual(found, [...found].sort((a, b) => a - b));
};

test('GamePix: a splash in <body> comes before the SDK, and head scripts that read storage after it (#22)', (t) => {
  withoutAnalyticsEnv(t);
  captureLabels(t);
  const html = gamepixHtml(t, `<!doctype html><html><head><meta charset="utf-8"><title>Tom &amp; Co</title>
<!-- <script>old()</script> --><script>theme(localStorage.t)</script>
<script type="module" src="./assets/app.js"></script><link rel="stylesheet" href="./assets/app.css"></head>
<body class="dark"><div id="root"></div></body></html>`);
  assertInOrder(html, [
    '<title>', '<!-- <script>old()</script> -->', 'app.css', '</head>', '<body class="dark">', 'id="kit-boot-splash"',
    '<svg width="64" height="64"', '</svg>Tom &amp; Co</div>', '__PORTAL_TARGET__', 'gamepix.sdk.js', 'if(!window.GamePix)', 'theme(localStorage.t)',
    'type="module"', '<div id="root">',
  ]);
  assert.equal(html.match(/theme\(/g)?.length, 1);
  assert.equal(html.match(/old\(/g)?.length, 1);
});

test('GamePix: splash text and colours come from portal.config.json, escaped; a page without title or <body> still packs', (t) => {
  withoutAnalyticsEnv(t);
  captureLabels(t);
  const custom = gamepixHtml(t, INDEX_HTML, { splash: { text: 'A <b> & "C"', background: '#123456', color: '#abcdef' } });
  assert.ok(custom.includes('</svg>A &lt;b&gt; &amp; &quot;C&quot;</div>'));
  assert.match(custom, /background:#123456;color:#abcdef"/);
  const bare = gamepixHtml(t, '<head><script src="./assets/app.js"></script></head><p>Play</p>');
  assertInOrder(bare, ['</head>', 'kit-boot-splash', '</svg></div>', 'gamepix.sdk.js', './assets/app.js', '<p>Play</p>']);
});

test("GamePix: `splash: false` keeps the game's own splash ahead of the SDK and every script after it", (t) => {
  withoutAnalyticsEnv(t);
  captureLabels(t);
  const off = { splash: false };
  const page = (body: string) => `<html><head><script>early()</script></head>${body}`;
  const own = gamepixHtml(t, page('<body><div id="mine"></div><!-- <script>old()</script> --><script src="./assets/app.js"></script></body>'), off);
  assertInOrder(own, ['id="mine"', 'old()', 'gamepix.sdk.js', 'early()', './assets/app.js']);
  assert.ok(!own.includes('kit-boot-splash'));
  assertInOrder(gamepixHtml(t, page('<body><img src="./assets/a.png"></body>'), off), ['a.png', 'gamepix.sdk.js', 'early()', '</body>']);
  assertInOrder(gamepixHtml(t, page('<img src="./assets/a.png">'), off), ['a.png', 'gamepix.sdk.js', 'early()']);
});

test('GameDistribution and GameMonetize need a gameId and get their SDK options, an event relay and no analytics', (t) => {
  withoutAnalyticsEnv(t);
  const labels = captureLabels(t);
  for (const id of ['gamedistribution', 'gamemonetize']) {
    for (const bad of [undefined, {}, { gameId: 7 }, { gameId: ' ' }]) {
      assert.throws(() => packPortals(game(t, { config: { portals: [id], [id]: bad } })), new RegExp(`${id} requires ${id}.gameId`));
    }
  }
  const root = game(t, {
    config: { portals: ['gamedistribution', 'gamemonetize'], gamedistribution: { gameId: ' gd</script> ' }, gamemonetize: { gameId: 'gm-hash' } },
    env: 'GA_GAME_KEY=shared\nGA_SECRET_KEY=secret',
  });
  const [gd, gm] = packPortals(root);
  assert.deepEqual(labels(), ['local-only', 'local-only']);
  for (const [result, options, sdkTag, gameId] of [
    [gd, 'GD_OPTIONS', '<script id="gamedistribution-jssdk" src="https://html5.api.gamedistribution.com/main.min.js" async></script>', 'gd\\u003c/script>'],
    [gm, 'SDK_OPTIONS', '<script id="gamemonetize-sdk" src="https://api.gamemonetize.com/sdk.js" async></script>', 'gm-hash'],
  ] as const) {
    assert.equal(result.analytics, null);
    const html = readZipHtml(result.zipPath);
    assert.ok(!html.includes('__ANALYTICS_CONFIG__') && !html.includes('__Y8_CONFIG__'));
    const optionsScript = html.match(new RegExp(`<script>(window\\.${options}=.*?)</script>`))?.[1] ?? '';
    assert.ok(optionsScript.includes(`{gameId:"${gameId}",`), optionsScript);
    assert.ok(html.indexOf('__PORTAL_TARGET__') < html.indexOf(options));
    assert.ok(html.indexOf(options) < html.indexOf(sdkTag), 'the SDK reads its options when it runs');
    assert.ok(html.indexOf(sdkTag) < html.indexOf('type="module"'));

    // The relay queues what the SDK sends before the bridge attaches, then forwards.
    const win: Record<string, unknown> = {};
    vm.runInNewContext(optionsScript, { window: win });
    const onEvent = (win[options] as { onEvent: (event: unknown) => void }).onEvent;
    onEvent({ name: 'SDK_GAME_PAUSE' });
    onEvent({ name: 'SDK_READY' });
    assert.deepEqual([...(win.__PORTAL_SDK_EVENTS__ as unknown[])], [{ name: 'SDK_GAME_PAUSE' }, { name: 'SDK_READY' }]);
    const forwarded: unknown[] = [];
    win.__PORTAL_SDK_EVENT__ = (event: unknown) => forwarded.push(event);
    onEvent({ name: 'SDK_GAME_START' });
    assert.deepEqual(forwarded, [{ name: 'SDK_GAME_START' }]);
  }

  // GameDistribution forbids outgoing links, so its build is audited; GameMonetize allows them.
  for (const [id, rejected] of [['gamedistribution', true], ['gamemonetize', false]] as const) {
    const linked = game(t, { config: { portals: [id], [id]: { gameId: 'g' } } });
    writeFileSync(path.join(linked, 'dist', 'assets', 'app.js'), 'open("https://store.example/more-games")');
    if (rejected) assert.throws(() => packPortals(linked), /gamedistribution external-request audit rejected/);
    else assert.doesNotThrow(() => packPortals(linked));
  }
});

test('packing preserves CSP before injected scripts and supports a head without game scripts', (t) => {
  withoutAnalyticsEnv(t);
  captureLabels(t);
  for (const script of ['', '<script src="./assets/app.js"></script>']) {
    const html = `<html><head><meta http-equiv="Content-Security-Policy" content="script-src 'self'"><title>x</title>${script}</head><body>./assets/</body></html>`;
    const [result] = packPortals(game(t, { html, config: { portals: ['y8'] } }));
    const packed = readZipHtml(result.zipPath);
    assert.ok(packed.indexOf('Content-Security-Policy') < packed.indexOf('__PORTAL_TARGET__'));
    assert.ok(packed.indexOf('__PORTAL_TARGET__') < packed.indexOf('y8.min.js'));
    if (script) assert.ok(packed.indexOf('y8.min.js') < packed.indexOf(script));
  }
});

test('Playgama needs its Bridge config, loads the Bridge first and synchronously, and gets no analytics or other URLs', (t) => {
  withoutAnalyticsEnv(t);
  const labels = captureLabels(t);
  const html = '<!doctype html><html><head><meta charset="utf-8"><script>window.early=1</script><script type="module" src="./assets/app.js"></script></head></html>';
  const root = game(t, { html, config: { portals: ['playgama'] }, env: 'GA_GAME_KEY=shared\nGA_SECRET_KEY=secret' });
  assert.throws(() => packPortals(root), /playgama requires playgama-bridge-config\.json/);
  writeFileSync(path.join(root, 'dist', 'playgama-bridge-config.json'), '{"platforms":{}}');
  const [playgama] = packPortals(root);
  const packed = readZipHtml(playgama.zipPath);
  const bridgeTag = '<script src="https://bridge.playgama.com/v2/stable/playgama-bridge.js"></script>';
  assert.ok(packed.indexOf(bridgeTag) > packed.indexOf('<meta charset'));
  assert.ok(packed.indexOf(bridgeTag) < packed.indexOf('__PORTAL_TARGET__="playgama"'));
  assert.ok(packed.indexOf('__PORTAL_TARGET__') < packed.indexOf('window.early'));
  assert.ok(!packed.includes('__ANALYTICS_CONFIG__'));
  assert.equal(playgama.analytics, null);
  assert.deepEqual(labels(), ['local-only']);
  assert.match(execFileSync('unzip', ['-l', playgama.zipPath], { encoding: 'utf8' }), /playgama-bridge-config\.json/);
  auditExternalRequests(`src="https://bridge.playgama.com/v2/stable/playgama-bridge.js"`, 'playgama');
  assert.throws(() => auditExternalRequests('fetch("https://cloud.umami.is/api/send")', 'playgama'), /rejected/);
});

test('pack audits restrictive builds and removes staging files on rejection', (t) => {
  withoutAnalyticsEnv(t);
  captureLabels(t);
  for (const portal of ['poki', 'y8', 'gamepix']) {
    const root = game(t, { config: { portals: [portal] } });
    writeFileSync(path.join(root, 'dist', 'assets', 'app.js'), 'fetch("https://tracker.example/events")');
    assert.throws(() => packPortals(root), /external-request audit rejected/);
    assert.ok(!existsSync(path.join(root, 'dist-portals', `.stage-${portal}`)));
    assert.equal(readdirSync(path.join(root, 'dist-portals')).length, 0);
  }
  const root = game(t, { config: { portals: ['itch'] } });
  symlinkSync(path.join(root, 'package.json'), path.join(root, 'dist', 'linked.json'));
  assert.throws(() => packPortals(root), /must not contain symlinks/);
});

test('per-portal build folders separate a no-links Y8 bundle from link-enabled standalone bundles', (t) => {
  withoutAnalyticsEnv(t);
  captureLabels(t);
  const root = game(t, { config: { portalDistDirs: { y8: 'dist-y8' } } });
  writeFileSync(path.join(root, 'dist', 'assets', 'app.js'), 'const feedback="https://github.com/iCodeWoodsGames/feedback";');
  mkdirSync(path.join(root, 'dist-y8', 'assets'), { recursive: true });
  writeFileSync(path.join(root, 'dist-y8', 'index.html'), INDEX_HTML);
  writeFileSync(path.join(root, 'dist-y8', 'assets', 'app.js'), 'console.log("copy-only feedback");');
  const results = packPortals(root);
  assert.deepEqual(results.map((result: { id: string }) => result.id), ['crazygames', 'itch', 'y8', 'gamejolt']);
  const asset = (id: string) => execFileSync('unzip', ['-p', results.find((result: { id: string }) => result.id === id).zipPath, 'assets/app.js'], { encoding: 'utf8' });
  assert.match(asset('y8'), /copy-only feedback/);
  assert.match(asset('gamejolt'), /https:\/\/github.com/);
  assert.throws(() => packPortals(game(t, { config: { portals: ['y8'], portalDistDirs: { y8: 'missing' } } })), /missing.*index.html missing/);
});

test('external-request allow-list is portal-specific and catches escaped and protocol-relative URLs', () => {
  auditExternalRequests('fetch("https://any.example/path")', 'itch');
  for (const portal of ['y8', 'poki', 'gamepix']) {
    auditExternalRequests('const local="./assets/main.js"; <svg xmlns="http://www.w3.org/2000/svg">', portal);
    // React DOM's namespace constants: identifiers, not requests.
    auditExternalRequests(
      '"http://www.w3.org/1999/xlink","http://www.w3.org/1999/xhtml","http://www.w3.org/1998/Math/MathML",' +
        '"http://www.w3.org/XML/1998/namespace","http://www.w3.org/2000/xmlns/"',
      portal,
    );
    assert.throws(() => auditExternalRequests('fetch("http://www.w3.org/TR/")', portal), /rejected/);
    assert.throws(() => auditExternalRequests('fetch("//bad.example/x")', portal), /rejected/);
    assert.throws(() => auditExternalRequests('fetch("https:\\/\\/bad.example/x")', portal), /rejected/);
    assert.throws(() => auditExternalRequests('src="https://cdn.y8.com/other.js"', portal), /rejected/);
  }
  auditExternalRequests('src="https://game-cdn.poki.com/scripts/v2/poki-sdk.js"', 'poki');
  auditExternalRequests('src="https://cdn.y8.com/minimal-sdk/2-0/y8.min.js"', 'y8');
  auditExternalRequests('src="https://integration.gamepix.com/sdk/v3/gamepix.sdk.js"', 'gamepix');
  assert.throws(() => auditExternalRequests('src="https://integration.gamepix.com/sdk/v3/gamepix.sdk.js"', 'y8'), /rejected/);
});

test('CrazyGames enforces file, total and initial-download limits including mobile homepage mode', (t) => {
  const MB = 1_000_000;
  const stats = { fileCount: 1500, totalBytes: 250 * MB, initialBytes: 50 * MB };
  checkPortalLimits('crazygames', stats);
  assert.throws(() => checkPortalLimits('crazygames', { ...stats, fileCount: 1501 }), /1,500 files/);
  assert.throws(() => checkPortalLimits('crazygames', { ...stats, totalBytes: 250 * MB + 1 }), /250 MB/);
  assert.throws(() => checkPortalLimits('crazygames', { ...stats, initialBytes: 50 * MB + 1 }), /50 MB/);
  assert.throws(() => checkPortalLimits('crazygames', stats, true), /20 MB/);
  checkPortalLimits('crazygames', { ...stats, initialBytes: 20 * MB }, true);
  checkPortalLimits('itch', { fileCount: 9999, totalBytes: Infinity, initialBytes: Infinity });

  withoutAnalyticsEnv(t);
  captureLabels(t);
  for (const initialFiles of [[], ['missing'], ['assets/app.js'], 'index.html']) {
    assert.throws(() => packPortals(game(t, { config: { portals: ['crazygames'], initialFiles } })), /initialFiles/);
  }
  const root = game(t, { config: { portals: ['crazygames'], initialFiles: ['index.html'], crazygamesMobile: true } });
  assert.equal(packPortals(root).length, 1);
});

test('web-game-pack analytics: shell variables beat .env.analytics.local and per-portal keys beat shared ones', (t) => {
  withoutAnalyticsEnv(t);
  const labels = captureLabels(t);
  const env = [
    '# GameAnalytics keys',
    '',
    'GA_GAME_KEY="shared_key"',
    "GA_SECRET_KEY='shared_secret'",
    'GA_CRAZYGAMES_GAME_KEY=cg_key',
    '  GA_CRAZYGAMES_SECRET_KEY = cg_secret  ',
    '=orphan_value',
    'NOT_AN_ASSIGNMENT',
    'GA_ITCH_GAME_KEY=',
    'GA_SANDBOX=TRUE',
    'YM_COUNTER_ID=555',
  ].join('\r\n');
  process.env.GA_ITCH_GAME_KEY = 'shell_itch_key';
  process.env.GA_ITCH_SECRET_KEY = 'shell_itch_secret';
  const root = game(t, { env, config: { portals: ['playhop', 'crazygames', 'poki', 'itch'] } });

  const results = packPortals(root);
  assert.deepEqual(Object.fromEntries(results.map((r: { id: string; analytics: unknown }) => [r.id, r.analytics])), {
    playhop: { ymCounterId: 555 },
    crazygames: { gaGameKey: 'cg_key', gaSecretKey: 'cg_secret', gaSandbox: true },
    poki: null,
    itch: { gaGameKey: 'shell_itch_key', gaSecretKey: 'shell_itch_secret', gaSandbox: true },
  });
  assert.deepEqual(labels(), ['Yandex Metrica #555', 'GameAnalytics (sandbox)', 'disabled (Poki zero-external policy)', 'GameAnalytics (sandbox)']);
  const playhopHtml = readZipHtml(results[0].zipPath);
  assert.match(playhopHtml, /ym\(555,"init"/);
  assert.ok(!playhopHtml.includes('shared_key'));
});

test('web-game-pack with pokiZeroExternal: false gives Poki GameAnalytics; portals without valid keys stay local-only', (t) => {
  withoutAnalyticsEnv(t);
  const labels = captureLabels(t);
  const env = 'GA_POKI_GAME_KEY=poki_key\nGA_POKI_SECRET_KEY="unterminated\nYM_PLAYHOP_COUNTER_ID=12ab\n';
  const root = game(t, { env, config: { pokiZeroExternal: false, portals: ['poki', 'playhop', 'itch'] } });

  const results = packPortals(root);
  assert.deepEqual(results.map((r: { analytics: unknown }) => r.analytics), [
    { gaGameKey: 'poki_key', gaSecretKey: '"unterminated', gaSandbox: false },
    null,
    null,
  ]);
  assert.deepEqual(labels(), ['GameAnalytics', 'local-only', 'local-only']);
  assert.match(readZipHtml(results[0].zipPath), /window\.__ANALYTICS_CONFIG__=\{"gaGameKey":"poki_key"/);
  assert.ok(!readZipHtml(results[1].zipPath).includes('mc.yandex.ru'), 'no Metrica tag without a numeric counter id');
});

test('web-game-pack CLI packs the current directory when --root has no value and ignores unknown flags', (t) => {
  withoutAnalyticsEnv(t);
  const root = game(t, { config: { portals: ['itch'] } });
  const out = execFileSync(process.execPath, [BIN, '--verbose', '--root'], { cwd: root, encoding: 'utf8' });
  assert.match(out, /=== web-game-pack · sample-game v2\.1\.0 ===/);
  assert.ok(existsSync(path.join(root, 'dist-portals', 'sample-game-v2.1.0-itch.zip')));
});
