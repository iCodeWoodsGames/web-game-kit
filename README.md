# @icodewoods/web-game-kit

Zero-dependency commercial HTML5 web-game SDK shared across **iCodeWoodsGames** titles.

## Features
- **`@icodewoods/web-game-kit/portal`**: **CrazyGames SDK v3**, **Y8 minimal SDK v2**, ad-free **itch.io / Game Jolt**, iframe-safe storage and outbound-link gates. Async SDK loading is bounded by the init timeout. CrazyGames and Y8 pace ads themselves; skipped Y8 breaks never pause the game and only `adViewed` can grant a reward.
- **`@icodewoods/web-game-kit/analytics`**: Privacy-safe per-portal analytics, persisted player opt-out, optional production-host allow-list and a local recent-error buffer. CrazyGames, itch.io and Game Jolt can use GameAnalytics; Y8 sends no third-party telemetry.
- **`@icodewoods/web-game-kit/feedback`**: 5-language (`EN / 中文 / RU / ES / PT-BR`) diagnostic slips. Y8 and ad portals are copy-only; itch.io and Game Jolt allow GitHub/email feedback.
- **`web-game-pack` CLI**: Async SDK injection, portal-specific analytics, CrazyGames download/file limits and a fail-closed static URL audit for Y8 and strict Poki builds.
- **`web-game-stress` CLI**: Reusable muted, headless WebKit iPhone Safari / WeChat stress runner; install Playwright in the consuming game, not in this zero-runtime-dependency kit.

Poki and Playhop adapters remain available for compatibility, but are **not default targets**. Poki access was declined (Studio HQ D-002); Playhop is out of scope (D-009).

## Install in a Game Repo ($0 via GitHub Tag)

```bash
npm install github:iCodeWoodsGames/web-game-kit#v1.3.1
```

## Quickstart

```ts
import { createPortalBridge } from '@icodewoods/web-game-kit/portal';
import { createAnalytics } from '@icodewoods/web-game-kit/analytics';
import {
  buildFeedbackSlip,
  buildGitHubBugUrl,
  copyTextToClipboard,
  supportsExternalLinks,
} from '@icodewoods/web-game-kit/feedback';

const analytics = createAnalytics({ gamePrefix: 'mygame' });
analytics.bindGlobalErrorHandlers(() => currentPhase);

const portal = createPortalBridge({ analytics });

portal.setHooks({ onAdPause: (active) => audio.setMuted(active) });
const portalLang = await portal.init();
analytics.init({
  target: portal.getTarget(),
  provider: portal.provider,
  buildVersion: window.__APP_VERSION__ ?? '1.0.0',
  lang: portalLang ?? 'en',
});
portal.signalReady();

// Outbound links are disabled on Y8 and ad portals.
const slip = buildFeedbackSlip({
  gameTitle: 'My Game',
  version: window.__APP_VERSION__ ?? '1.0.0',
  lang: 'en',
  target: portal.getTarget(),
  provider: portal.provider,
  stateSummary: 'Level 3',
  recentErrors: analytics.getRecentErrors(),
});
await copyTextToClipboard(slip.text);
const bugUrl = buildGitHubBugUrl(slip, {
  gameOption: 'Other / 其他',
  target: portal.getTarget(),
  provider: portal.provider,
});
```

## Portal Packaging CLI (`web-game-pack`)

Add to your game's `package.json`:
```json
{
  "scripts": {
    "pack:portals": "npm run build && web-game-pack"
  }
}
```

Optional `portal.config.json` in the game root:
```json
{
  "slug": "my-game",
  "portals": ["crazygames", "itch", "y8", "gamejolt"],
  "y8": {
    "appId": "<Y8 SDK Initialization App ID>",
    "gameId": "<Y8 Game ID; omit for an ad-free build>"
  }
}
```

The default list is `crazygames`, `itch`, `y8`, `gamejolt`. An explicit existing list is never rewritten: update it when upgrading. Y8 requires a real `y8.appId`; packing fails with instructions if it is missing. Remove `gameId` entirely for an ad-free Y8 build. The kit sets `autoLogin: false`, installs the `y8sdk.ready` listener before `emitReadyEvent()`, and keeps the game playable when SDK loading or initialization fails. Y8 disallows outbound links even without ads. Game Jolt needs no ad SDK and never exposes native IAP.

SDK scripts are async, and target/config injection precedes the game's scripts. Always `await portal.init()` before `signalReady()` and gameplay. On Y8, `init()` waits at most `sdkLoadTimeoutMs` (default 5 s, never above `initTimeoutMs`) for `y8sdk.ready` and the SDK's own `init()`; after that it resolves standalone so the first screen is never held by a slow SDK. The bridge keeps listening and attaches when Y8 becomes ready, then calls `onLateSdkReady('y8')` once: re-check `portal.hasLiveAds()` there to show ad buttons hidden at boot. A game with its own CSP must permit `https://cdn.y8.com` in `script-src` and Y8's documented connection hosts (`account.y8.com`, `playtomic.y8.com`, `t.y8.com`, `www.y8.com`); this packer does not weaken an existing CSP.

GameAnalytics uses `GA_GAME_KEY` / `GA_SECRET_KEY` or per-portal overrides in the shell or gitignored `.env.analytics.local`: `GA_CRAZYGAMES_*`, `GA_ITCH_*`, `GA_GAMEJOLT_*`. Y8 ignores analytics keys. Legacy Poki remains zero-external by default; legacy Playhop keeps its isolated Metrica path.

CrazyGames builds fail above 1,500 files, 250 MB total or 50 MB initial download (20 MB with `"crazygamesMobile": true`, decimal MB). By default every file counts as initial. For genuinely lazy-loaded assets, set `"initialFiles": ["index.html", "assets/app.js", "..."]` to the full initial dependency set; the list must include `index.html` and existing files. This is a conservative static budget check, not a network-waterfall measurement.

Y8 and strict Poki builds reject literal external URLs (including escaped/protocol-relative ones) in HTML, JS, CSS, JSON and SVG, except their exact SDK URL and the W3C namespace identifiers (SVG, XLink, XHTML, MathML, XML, XMLNS) that React DOM and SVG builders carry. The audit unescapes `\/` first, so an inline regex such as `/Line\//i` reads as a protocol-relative URL and fails it: use `new RegExp('Line/', 'i')` or a string test instead. The audit deliberately fails closed, including URLs in unreachable code: move disallowed links/telemetry out of those bundles. It cannot prove the absence of dynamically assembled URLs; test the packed build with SDK failures and a network log before submission.

When the shared game bundle contains link-enabled feedback or analytics code, create a genuinely separate no-links/no-telemetry Y8 build at compile time. Set `"portalDistDirs": {"y8": "dist-y8"}` to package that build while the other targets use `distDir` (default `dist`). The same map supports a separately sanitized legacy Poki build. Runtime target checks alone do not remove URL literals and will not satisfy the conservative audit.

## Player analytics controls

```ts
const analytics = createAnalytics({
  gamePrefix: 'mygame',
  // Optional; include the actual frame hosts, not only the portal's top-level page.
  allowedHosts: [
    '*.itch.zone',
    '*.game-files.crazygames.com',
    'gamejolt.net',
    '*.gamejolt.net',
  ],
});
settingsCheckbox.checked = analytics.isEnabled();
settingsCheckbox.onchange = () => analytics.setEnabled(settingsCheckbox.checked);
```

Disabling persists per game, drops queued events and aborts in-flight GameAnalytics requests. Enabling starts a new session using the last `init()` parameters. Requests already received by the server cannot be recalled. If storage is blocked, the choice lasts for the current instance only. The local diagnostic error buffer remains usable while telemetry is off. Host matching is exact or `*.subdomain`; wildcard entries do not include the apex.

## Upgrade from v1.3.0

Install the v1.3.1 tag. The Y8/Poki URL audit now accepts W3C namespace identifiers, so a React game's vendor chunk passes it without a rewrite; other URLs (for example React's `https://react.dev/errors/` decoder link) still fail and must be stripped from the sanitized bundle.

## Upgrade from v1.2.0

Install the v1.3.1 tag. A game that raced `portal.init()` against its own boot ceiling on Y8 can drop that workaround: move its late-ready handling into the `onLateSdkReady` hook. Leave `sdkLoadTimeoutMs` at its default unless the game's own boot ceiling is shorter.

## Upgrade from v1.1.x

Install the v1.3.1 tag, update `portal.config.json` to the four launch targets above, obtain the game's Y8 IDs, and rebuild with `npm run pack:portals`. Commit both dependency manifests. Remove Poki-only post-pack assumptions (for example scripts that unconditionally open a Poki ZIP), and do not upload old ZIPs left in `dist-portals`.

Use the bridge and feedback helpers instead of local target unions or hardcoded portal checks: Y8 has no outbound links, Game Jolt does; neither supports IAP. Game Jolt's actual game frame is often `cdn-files.gamejolt.net` or `serve.gamejolt.net`, so an analytics host allow-list needs `*.gamejolt.net`. Run the game's full gate and packed-build smoke tests; these kit changes do not replace first-submission or real-device approval.

## Mobile stress runner

Install Playwright as a game development dependency and install its WebKit browser, serve the built game locally, then create a game-specific scenario:

```js
// stress-scenario.mjs: drive real gameplay, transitions and modal churn.
export default async function scenario(page, { profile, iteration }) {
  await page.getByRole('button', { name: 'Continue' }).tap();
  // Use profile.name / profile.orientation and the 1-based iteration if needed.
}
```

```bash
web-game-stress --url http://127.0.0.1:4173 \
  --scenario ./stress-scenario.mjs --report ./stress-report.json
```

The runner uses headless WebKit, a silent WebAudio gain sink and muted media, blocks common telemetry endpoints, and forces `e2e=1` (removing `testAnalytics`). It runs iPhone Safari and WeChat profiles at DPR 3, rotating between `390x844` and `844x390`. Defaults: three loops, 100 center taps per orientation (`--loops` / `--taps` override). Limits are checked after navigation, rotation, scenario and each tap: 2,000 DOM elements, 100 images, eight canvases and three toasts. Page errors, console errors and limit violations fail the run and produce a JSON report. Use `import { runMobileStress } from '@icodewoods/web-game-kit/mobile-stress'` for custom limits and toast selectors; the CLI intentionally keeps only the common options.

A game-specific scenario must exercise full gameplay loops and meaningful transitions; random center taps alone are not acceptance evidence. The runner does **not** measure dirty IOSurface VRAM or enforce iOS Jetsam. Before a game's first launch, independently measure the studio's VRAM budget and perform the required real-iPhone Safari / WeChat smoke test.

## Development

```bash
npm test               # build dist/ and run the unit tests (they import the TypeScript sources in src/)
npm run test:coverage  # line / branch / function coverage of src/ and bin/
npm run check          # typecheck, build, then the coverage gate (CI runs it too)
```

Unit-test coverage of `src/` and `bin/` is 100 % for lines, branches and functions, and `npm run check` fails when it drops. `scripts/unit-coverage.mjs` measures it with Node's own test runner (Node >= 22.15); the floor lives in `coverage.config.json` and `node scripts/unit-coverage.mjs --ratchet` only ever raises it. Tests stub the browser and portal SDK globals (`window`, storage, `fetch`, timers) and never touch the network.
