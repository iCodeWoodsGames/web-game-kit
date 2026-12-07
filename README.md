# @icodewoods/web-game-kit

Zero-dependency commercial HTML5 web-game SDK shared across **iCodeWoodsGames** titles.

## Features
- **`@icodewoods/web-game-kit/portal`**: Unified 4-portal bridge (**Poki SDK v2**, **CrazyGames SDK v3**, **Playhop / Yandex Games SDK v2** cloud save + native IAP + leaderboards, and ad-free **itch.io**), `safeStorage` iframe fallback, a `>= 180s` midgame ad cooldown on portals that don't pace ads themselves (Poki and CrazyGames pace ads in their SDKs, so the kit asks at every natural break there), and `supportsExternalLinks()` gate.
- **`@icodewoods/web-game-kit/analytics`**: Zero-PII per-portal analytics & client error reporter (**Poki** strict zero external requests by default, **Playhop** Yandex Metrica CSP-isolated, **CrazyGames / itch.io** GameAnalytics REST API v2 with `/init` + `server_ts` clock skew + `error` events + last-3 error ring buffer).
- **`@icodewoods/web-game-kit/feedback`**: 5-language (`EN / 中文 / RU / ES / PT-BR`) privacy-safe diagnostic slip builder, strict ad-portal outbound-link blocking, pre-filled [`iCodeWoodsGames/feedback`](https://github.com/iCodeWoodsGames/feedback) & `mailto:` URLs on standalone/itch.io, and iframe-safe clipboard helper.
- **`web-game-pack` CLI**: One-command multi-portal ZIP packer reading `package.json`, optional `portal.config.json`, and gitignored `.env.analytics.local`.

## Install in a Game Repo ($0 via GitHub Tag)

```bash
npm install github:iCodeWoodsGames/web-game-kit#v1.1.1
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

const portal = createPortalBridge({
  cloudSaveKey: 'mygame_save',
  validIapIds: ['no_ads'] as const,
  analytics,
});

portal.setHooks({ onAdPause: (active) => audio.setMuted(active) });
const portalLang = await portal.init();
analytics.init({
  target: portal.getTarget(),
  provider: portal.provider,
  buildVersion: window.__APP_VERSION__ ?? '1.0.0',
  lang: portalLang ?? 'en',
});
portal.signalReady();

// Build a portal-compliant feedback slip (outbound links auto-disabled on Poki/CrazyGames/Playhop)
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
  "portals": ["crazygames", "poki", "itch"],
  "pokiZeroExternal": true
}
```

## Development

```bash
npm test               # build dist/ and run the unit tests (they import the TypeScript sources in src/)
npm run test:coverage  # line / branch / function coverage of src/ and bin/
npm run check          # typecheck, build, then the coverage gate (CI runs it too)
```

Unit-test coverage of `src/` and `bin/` is 100 % for lines, branches and functions, and `npm run check` fails when it drops. `scripts/unit-coverage.mjs` measures it with Node's own test runner (Node >= 22.15); the floor lives in `coverage.config.json` and `node scripts/unit-coverage.mjs --ratchet` only ever raises it. Tests stub the browser and portal SDK globals (`window`, storage, `fetch`, timers) and never touch the network.
