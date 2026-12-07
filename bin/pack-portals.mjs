#!/usr/bin/env node
/**
 * Unified 4-portal commercial ZIP packer (`web-game-pack`).
 * Reads `package.json`, optional `portal.config.json`, and optional gitignored `.env.analytics.local`
 * from the game directory (default: process.cwd(), or `--root <dir>`).
 */

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SDK_TAGS = {
  itch: '',
  crazygames: '    <script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>',
  poki: '    <script src="https://game-cdn.poki.com/scripts/v2/poki-sdk.js"></script>',
  playhop: '    <script src="/sdk.js"></script>',
};

function parseArgs(argv) {
  let root = process.cwd();
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--root' && argv[i + 1]) {
      root = path.resolve(argv[++i]);
    }
  }
  return { root };
}

function loadAnalyticsEnv(root, pokiZeroExternal) {
  const fileVars = {};
  const envFile = path.join(root, '.env.analytics.local');
  if (existsSync(envFile)) {
    for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (val) fileVars[key] = val;
    }
  }
  const get = (k) => (process.env[k] ?? fileVars[k] ?? '').trim();
  const gaSandbox = get('GA_SANDBOX') === '1' || get('GA_SANDBOX').toLowerCase() === 'true';
  const gaFor = (p) => {
    const gaGameKey = get(`GA_${p}_GAME_KEY`) || get('GA_GAME_KEY');
    const gaSecretKey = get(`GA_${p}_SECRET_KEY`) || get('GA_SECRET_KEY');
    return gaGameKey && gaSecretKey ? { gaGameKey, gaSecretKey, gaSandbox } : null;
  };
  const rawYm = get('YM_PLAYHOP_COUNTER_ID') || get('YM_COUNTER_ID');
  const ymId = /^\d+$/.test(rawYm) ? Number(rawYm) : 0;

  return {
    itch: gaFor('ITCH'),
    crazygames: gaFor('CRAZYGAMES'),
    poki: pokiZeroExternal ? null : gaFor('POKI'),
    playhop: ymId > 0 ? { ymCounterId: ymId } : null,
  };
}

function buildYandexMetricaTag(counterId) {
  return (
    `    <script>(function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};` +
    `m[i].l=1*new Date();for(var j=0;j<document.scripts.length;j++){if(document.scripts[j].src===r){return;}}` +
    `k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)})` +
    `(window,document,"script","https://mc.yandex.ru/metrika/tag.js","ym");` +
    `ym(${counterId},"init",{clickmap:false,trackLinks:false,accurateTrackBounce:true,webvisor:false});</script>`
  );
}

export function packPortals(root = process.cwd()) {
  const pkgPath = path.join(root, 'package.json');
  if (!existsSync(pkgPath)) throw new Error(`package.json not found in ${root}`);
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));

  const cfgPath = path.join(root, 'portal.config.json');
  const cfg = existsSync(cfgPath) ? JSON.parse(readFileSync(cfgPath, 'utf8')) : {};

  const slug = String(cfg.slug || pkg.name || 'game').replace(/^@[^/]+\//, '');
  const version = String(pkg.version || '1.0.0');
  const distDir = path.resolve(root, cfg.distDir || 'dist');
  const outDir = path.resolve(root, cfg.outDir || 'dist-portals');
  const pokiZeroExternal = cfg.pokiZeroExternal !== false;
  const portalIds = Array.isArray(cfg.portals) && cfg.portals.length > 0
    ? cfg.portals
    : ['crazygames', 'poki', 'itch']; // Playhop is packed only when listed explicitly

  const indexPath = path.join(distDir, 'index.html');
  if (!existsSync(indexPath)) {
    throw new Error(`${indexPath} missing — run your build step before web-game-pack`);
  }
  const baseHtml = readFileSync(indexPath, 'utf8');
  if (!baseHtml.includes('./assets/') && cfg.requireRelativeAssets !== false) {
    throw new Error('Expected relative ./assets/ paths in dist/index.html (set base: "./" in Vite)');
  }

  const analyticsCfg = loadAnalyticsEnv(root, pokiZeroExternal);
  mkdirSync(outDir, { recursive: true });
  console.log(`\n=== web-game-pack · ${slug} v${version} ===\n`);

  const results = [];
  for (const id of portalIds) {
    if (!(id in SDK_TAGS)) throw new Error(`Unsupported portal id: ${id}`);
    const stageDir = path.join(outDir, `.stage-${id}`);
    const zipPath = path.join(outDir, `${slug}-v${version}-${id}.zip`);
    rmSync(stageDir, { recursive: true, force: true });
    rmSync(zipPath, { force: true });
    cpSync(distDir, stageDir, { recursive: true });

    const tags = [`    <script>window.__PORTAL_TARGET__="${id}";window.__APP_VERSION__="${version}";</script>`];
    const analytics = analyticsCfg[id];
    if (analytics) {
      tags.push(`    <script>window.__ANALYTICS_CONFIG__=${JSON.stringify(analytics)};</script>`);
      if (id === 'playhop' && analytics.ymCounterId) {
        tags.push(buildYandexMetricaTag(analytics.ymCounterId));
      }
    }
    if (SDK_TAGS[id]) tags.push(SDK_TAGS[id]);

    const html = baseHtml.replace('</title>', `</title>\n${tags.join('\n')}`);
    writeFileSync(path.join(stageDir, 'index.html'), html, 'utf8');

    execFileSync('zip', ['-r', '-q', zipPath, '.'], { cwd: stageDir });
    rmSync(stageDir, { recursive: true, force: true });
    const sizeBytes = statSync(zipPath).size;
    const kb = (sizeBytes / 1024).toFixed(1);
    const analyticsLabel = analytics
      ? id === 'playhop'
        ? `Yandex Metrica #${analytics.ymCounterId}`
        : `GameAnalytics${analytics.gaSandbox ? ' (sandbox)' : ''}`
      : id === 'poki' && pokiZeroExternal
        ? 'disabled (Poki zero-external policy)'
        : 'local-only';
    console.log(`✅ ${id.padEnd(10)} | ${path.relative(root, zipPath).padEnd(46)} | ${kb.padStart(6)} KB | ${analyticsLabel}`);
    results.push({ id, zipPath, sizeBytes, analytics });
  }
  console.log('');
  return results;
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;

if (isDirectRun) {
  const { root } = parseArgs(process.argv.slice(2));
  packPortals(root);
}
