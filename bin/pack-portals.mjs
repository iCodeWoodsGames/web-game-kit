#!/usr/bin/env node
/**
 * Multi-portal commercial ZIP packer (`web-game-pack`).
 * Reads `package.json`, optional `portal.config.json`, and optional gitignored `.env.analytics.local`
 * from the game directory (default: process.cwd(), or `--root <dir>`).
 */

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const GAMEPIX_SDK_URL = 'https://integration.gamepix.com/sdk/v3/gamepix.sdk.js';
const GAMEDISTRIBUTION_SDK_URL = 'https://html5.api.gamedistribution.com/main.min.js';
const GAMEMONETIZE_SDK_URL = 'https://api.gamemonetize.com/sdk.js';
const PLAYGAMA_SDK_URL = 'https://bridge.playgama.com/v2/stable/playgama-bridge.js';
const PLAYGAMA_CONFIG = 'playgama-bridge-config.json';

// Both SDKs read `gameId` and `onEvent` from a global when their script runs, before the game's bridge exists; the
// relay queues events until the bridge sets `__PORTAL_SDK_EVENT__`.
const NETWORK_OPTIONS = { gamedistribution: 'GD_OPTIONS', gamemonetize: 'SDK_OPTIONS' };
const SDK_EVENT_RELAY = 'function(e){var f=window.__PORTAL_SDK_EVENT__;' +
  'if(f){f(e)}else{(window.__PORTAL_SDK_EVENTS__=window.__PORTAL_SDK_EVENTS__||[]).push(e)}}';

// Async tags let a branded splash paint first. GamePix is the exception: its SDK syncs localStorage with the
// GamePix Player and loses anything written before it loads, so it loads synchronously, ahead of the game
// (injectGamePix puts it after a splash in <body>, so the page is not blank meanwhile).
const SDK_TAGS = {
  itch: '',
  gamejolt: '',
  y8: '    <script src="https://cdn.y8.com/minimal-sdk/2-0/y8.min.js" async></script>',
  crazygames: '    <script src="https://sdk.crazygames.com/crazygames-sdk-v3.js" async></script>',
  poki: '    <script src="https://game-cdn.poki.com/scripts/v2/poki-sdk.js" async></script>',
  playhop: '    <script src="/sdk.js" async></script>',
  gamepix: `    <script>window.GamePixConfig={lifecycle:"manual"};</script>\n    <script src="${GAMEPIX_SDK_URL}"></script>`,
  gamedistribution: `    <script id="gamedistribution-jssdk" src="${GAMEDISTRIBUTION_SDK_URL}" async></script>`,
  gamemonetize: `    <script id="gamemonetize-sdk" src="${GAMEMONETIZE_SDK_URL}" async></script>`,
  // Playgama requires its Bridge as the first script of the page, loaded synchronously.
  playgama: `    <script src="${PLAYGAMA_SDK_URL}"></script>`,
};

const AUDIT_ALLOWED = {
  poki: new Set(['https://game-cdn.poki.com/scripts/v2/poki-sdk.js']),
  y8: new Set(['https://cdn.y8.com/minimal-sdk/2-0/y8.min.js']),
  gamepix: new Set([GAMEPIX_SDK_URL]),
  // GameDistribution forbids outgoing links; GameMonetize allows them, so it has no audit.
  gamedistribution: new Set([GAMEDISTRIBUTION_SDK_URL]),
  // Playgama bans external requests besides its Bridge (technical requirement 1.2.5).
  playgama: new Set([PLAYGAMA_SDK_URL]),
};

const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// Comments come first in the alternation, so a commented-out script is never taken for a live one.
const COMMENT_OR_SCRIPT = /<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script\s*>/gi;
const isScript = (match) => !match.startsWith('<!--');

// Safari paints nothing of a loading page until it holds 200 characters or a drawing of 32x32 px (an <img> does not
// count while the SDK blocks), so a title alone would stay invisible there. Size and strokes are inline styles because
// a game's own `svg { ... }` rule overrides SVG attributes.
const SPLASH_RING = '<svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true" ' +
  'style="flex:none;width:64px;height:64px;color:inherit"><path d="M32 8a24 24 0 1 1-24 24" ' +
  'style="fill:none;stroke:currentColor;stroke-width:6;stroke-linecap:round"><animateTransform attributeName="transform" ' +
  'type="rotate" from="0 32 32" to="360 32 32" dur="1s" repeatCount="indefinite"/></path></svg>';
// A blocked SDK has already failed when the next script runs. The game may then never call signalReady(), or only
// after waiting for the SDK, so nothing may keep covering it.
const SPLASH_WITHOUT_SDK = '    <script>if(!window.GamePix)document.getElementById("kit-boot-splash").remove();</script>';

/**
 * A synchronous SDK in <head> leaves the page blank until it has loaded (#22). Everything that runs script moves to
 * <body> behind something to look at, in the same order: SDK first, then the game's own head scripts, which may read
 * the storage the SDK syncs. `signalReady()` removes the splash, or the page itself when the SDK is blocked;
 * `gamepix.splash: false` keeps the game's own markup.
 */
function injectGamePix(baseHtml, tags, splash) {
  const headEnd = baseHtml.search(/<\/head>/i);
  const headScripts = [];
  const head = baseHtml.slice(0, headEnd).replace(COMMENT_OR_SCRIPT, (match) => {
    if (!isScript(match)) return match;
    headScripts.push(`    ${match}`);
    return '';
  });
  const rest = baseHtml.slice(headEnd);
  const bodyStart = (/^<\/head>\s*(?:<body(?:\s[^>]*)?>)?/i.exec(rest))[0].length;
  const block = [...tags, ...(splash === false ? [] : [SPLASH_WITHOUT_SDK]), ...headScripts];
  let position = bodyStart;
  if (splash === false) {
    const firstScript = [...rest.matchAll(COMMENT_OR_SCRIPT)].find(([match]) => isScript(match));
    const bodyEnd = rest.search(/<\/body>/i);
    position = firstScript?.index ?? (bodyEnd < 0 ? rest.length : bodyEnd);
  } else {
    const { text, background = '#111827', color = '#ffffff' } = splash ?? {};
    const label = text === undefined ? (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1].trim() ?? '') : escapeHtml(text);
    const style = 'position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;gap:20px;align-items:center;justify-content:center;' +
      'box-sizing:border-box;padding:24px;text-align:center;pointer-events:none;font:700 28px/1.3 system-ui,sans-serif;' +
      `background:${background};color:${color}`;
    block.unshift(`    <div id="kit-boot-splash" style="${escapeHtml(style)}">${SPLASH_RING}${label}</div>`);
  }
  return `${head}${rest.slice(0, position)}\n${block.join('\n')}\n${rest.slice(position)}`;
}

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
    gamejolt: gaFor('GAMEJOLT'),
    y8: null,
    gamepix: null,
    gamedistribution: null,
    gamemonetize: null,
    playgama: null,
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

export function checkPortalLimits(portal, { fileCount, totalBytes, initialBytes }, mobile = false) {
  if (portal !== 'crazygames') return;
  if (fileCount > 1500) throw new Error('CrazyGames allows at most 1,500 files');
  if (totalBytes > 250_000_000) throw new Error('CrazyGames total download exceeds 250 MB');
  const initialLimit = mobile ? 20 : 50;
  if (initialBytes > initialLimit * 1_000_000) {
    throw new Error(`CrazyGames initial download exceeds ${initialLimit} MB`);
  }
}

function inspectFiles(dir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const name = path.posix.join(prefix, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Portal builds must not contain symlinks: ${name}`);
    return entry.isDirectory() ? inspectFiles(path.join(dir, entry.name), name) : [name];
  });
}

const W3C_NAMESPACES = new Set([
  'http://www.w3.org/2000/svg',
  'http://www.w3.org/1999/xlink',
  'http://www.w3.org/1999/xhtml',
  'http://www.w3.org/1998/Math/MathML',
  'http://www.w3.org/XML/1998/namespace',
  'http://www.w3.org/2000/xmlns/',
]);

export function auditExternalRequests(text, portal) {
  const allowed = AUDIT_ALLOWED[portal];
  if (!allowed) return;
  const normalized = text.replace(/\\\//g, '/');
  const urls = normalized.match(/(?:https?:)?\/\/[A-Za-z0-9][^\s"'`<>\\){}]*/g) ?? [];
  for (const url of urls) {
    // W3C namespace URIs identify markup (React DOM, SVG and MathML builders carry them); they are not requests.
    if (W3C_NAMESPACES.has(url) || allowed.has(url)) continue;
    throw new Error(`${portal} external-request audit rejected ${url}`);
  }
}

export function packPortals(root = process.cwd()) {
  const pkgPath = path.join(root, 'package.json');
  if (!existsSync(pkgPath)) throw new Error(`package.json not found in ${root}`);
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));

  const cfgPath = path.join(root, 'portal.config.json');
  const cfg = existsSync(cfgPath) ? JSON.parse(readFileSync(cfgPath, 'utf8')) : {};

  const slug = String(cfg.slug || pkg.name || 'game').replace(/^@[^/]+\//, '');
  const version = String(pkg.version || '1.0.0');
  const outDir = path.resolve(root, cfg.outDir || 'dist-portals');
  const pokiZeroExternal = cfg.pokiZeroExternal !== false;
  const portalIds = Array.isArray(cfg.portals) && cfg.portals.length > 0
    ? cfg.portals
    : ['crazygames', 'itch', 'y8', 'gamejolt'];
  for (const id of portalIds) {
    if (!Object.hasOwn(SDK_TAGS, id)) throw new Error(`Unsupported portal id: ${id}`);
  }
  const builds = portalIds.map((id) => {
    const distDir = path.resolve(root, cfg.portalDistDirs?.[id] || cfg.distDir || 'dist');
    const indexPath = path.join(distDir, 'index.html');
    if (!existsSync(indexPath)) {
      throw new Error(`${indexPath} missing — run your build step before web-game-pack`);
    }
    const baseHtml = readFileSync(indexPath, 'utf8');
    if (!/<head(?:\s[^>]*)?>/i.test(baseHtml) || !/<\/head>/i.test(baseHtml)) {
      throw new Error(`${indexPath} must have a <head> and closing </head>`);
    }
    if (!baseHtml.includes('./assets/') && cfg.requireRelativeAssets !== false) {
      throw new Error('Expected relative ./assets/ paths in dist/index.html (set base: "./" in Vite)');
    }
    return { id, distDir, baseHtml };
  });
  if (portalIds.includes('y8') && (typeof cfg.y8?.appId !== 'string' || !cfg.y8.appId.trim())) {
    throw new Error('Y8 requires y8.appId in portal.config.json (SDK Initialization page)');
  }
  for (const { id, distDir } of builds) {
    if (id === 'playgama' && !existsSync(path.join(distDir, PLAYGAMA_CONFIG))) {
      throw new Error(`playgama requires ${PLAYGAMA_CONFIG} next to index.html in ${distDir}`);
    }
  }
  for (const id of Object.keys(NETWORK_OPTIONS)) {
    if (portalIds.includes(id) && (typeof cfg[id]?.gameId !== 'string' || !cfg[id].gameId.trim())) {
      throw new Error(`${id} requires ${id}.gameId in portal.config.json (the game's page in the network's dashboard)`);
    }
  }

  const analyticsCfg = loadAnalyticsEnv(root, pokiZeroExternal);
  mkdirSync(outDir, { recursive: true });
  console.log(`\n=== web-game-pack · ${slug} v${version} ===\n`);

  const results = [];
  for (const { id, distDir, baseHtml } of builds) {
    const stageDir = path.join(outDir, `.stage-${id}`);
    const zipPath = path.join(outDir, `${slug}-v${version}-${id}.zip`);
    rmSync(stageDir, { recursive: true, force: true });
    rmSync(zipPath, { force: true });
    cpSync(distDir, stageDir, { recursive: true });

    const jsJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
    const tags = [`    <script>window.__PORTAL_TARGET__=${jsJson(id)};window.__APP_VERSION__=${jsJson(version)};</script>`];
    if (id === 'y8') {
      tags.push(`    <script>window.__Y8_CONFIG__=${jsJson({ appId: cfg.y8.appId, gameId: cfg.y8.gameId })};</script>`);
    }
    if (NETWORK_OPTIONS[id]) {
      tags.push(`    <script>window.${NETWORK_OPTIONS[id]}={gameId:${jsJson(cfg[id].gameId.trim())},onEvent:${SDK_EVENT_RELAY}};</script>`);
    }
    const analytics = analyticsCfg[id];
    if (analytics) {
      tags.push(`    <script>window.__ANALYTICS_CONFIG__=${jsJson(analytics)};</script>`);
      if (id === 'playhop' && analytics.ymCounterId) {
        tags.push(buildYandexMetricaTag(analytics.ymCounterId));
      }
    }
    if (id === 'playgama') tags.unshift(SDK_TAGS[id]);
    else if (SDK_TAGS[id]) tags.push(SDK_TAGS[id]);

    // Keep an existing CSP meta active, but annotate before the game's first script runs.
    const html = id === 'gamepix' ? injectGamePix(baseHtml, tags, cfg.gamepix?.splash) : baseHtml.replace(/(<head(?:\s[^>]*)?>)([\s\S]*?)(<\/head>)/i, (_match, head, content, end) => {
      const firstScript = content.search(/<script\b/i);
      const position = firstScript < 0 ? content.length : firstScript;
      return `${head}${content.slice(0, position)}\n${tags.join('\n')}\n${content.slice(position)}${end}`;
    });
    try {
      writeFileSync(path.join(stageDir, 'index.html'), html, 'utf8');
      const files = inspectFiles(stageDir);
      if (cfg.initialFiles !== undefined &&
          (!Array.isArray(cfg.initialFiles) || cfg.initialFiles.length === 0 ||
           cfg.initialFiles.some((file) => !files.includes(file)) ||
           !cfg.initialFiles.includes('index.html'))) {
        throw new Error('initialFiles must list existing build files including index.html');
      }
      let totalBytes = 0;
      let initialBytes = 0;
      for (const file of files) {
        const absolute = path.join(stageDir, file);
        const size = statSync(absolute).size;
        totalBytes += size;
        if (!cfg.initialFiles || cfg.initialFiles.includes(file)) initialBytes += size;
        if (/\.(?:html?|[cm]?js|css|json|svg)$/i.test(file) && (id !== 'poki' || pokiZeroExternal)) {
          auditExternalRequests(readFileSync(absolute, 'utf8'), id);
        }
      }
      checkPortalLimits(id, { fileCount: files.length, totalBytes, initialBytes }, cfg.crazygamesMobile === true);
      execFileSync('zip', ['-r', '-q', zipPath, '.'], { cwd: stageDir });
    } finally {
      rmSync(stageDir, { recursive: true, force: true });
    }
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
