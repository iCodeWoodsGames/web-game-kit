import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { packPortals } from '../bin/pack-portals.mjs';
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
  if (config) writeFileSync(path.join(root, 'portal.config.json'), JSON.stringify(config));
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
    ['crazygames', 'poki', 'itch'].map((id) => path.join('out', 'zips', `game-v1.0.0-${id}.zip`)),
    'an empty portals list packs the default portals',
  );
  assert.ok(results.every((r: { sizeBytes: number }) => r.sizeBytes > 0));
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
