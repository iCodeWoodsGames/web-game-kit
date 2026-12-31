# @icodewoods/web-game-kit

Zero-dependency commercial HTML5 web-game SDK shared across **iCodeWoodsGames** titles.

## Features
- **`@icodewoods/web-game-kit/portal`**: **CrazyGames SDK v3**, **Y8 minimal SDK v2**, **GamePix SDK v3**, **GameDistribution**, **GameMonetize** and **Playgama Bridge v2** (opt-in), ad-free **itch.io / Game Jolt**, iframe-safe storage and outbound-link gates. Async SDK loading is bounded by the init timeout. CrazyGames, Y8, GameDistribution, GameMonetize and Playgama pace ads themselves; skipped Y8 breaks never pause the game and only `adViewed` can grant a reward.
- **`@icodewoods/web-game-kit/analytics`**: Privacy-safe per-portal analytics, persisted player opt-out, optional production-host allow-list and a local recent-error buffer. CrazyGames, itch.io and Game Jolt can use GameAnalytics; Y8, GamePix, GameDistribution, GameMonetize and Playgama send no third-party telemetry.
- **`@icodewoods/web-game-kit/feedback`**: 7-language (`EN / 中文 / RU / ES / PT-BR / TH / VI`) diagnostic slips and feedback labels. Y8, GamePix, GameDistribution and ad portals are copy-only; itch.io, Game Jolt and GameMonetize allow GitHub/email feedback.
- **`@icodewoods/web-game-kit/feedback-send`**: one-tap in-game notes (bug, idea or praise, up to 300 characters) sent as one cookie-free Umami event when the player presses Send. On for CrazyGames, itch.io and Game Jolt; off on Y8, GamePix, GameDistribution, GameMonetize, Playgama, Playhop and strict Poki.
- **`@icodewoods/web-game-kit/play-clock`**: exact active seconds and minutes reached, handed to the game's own `track(event, data)`; no network code, no IDs, nothing stored.
- **`web-game-pack` CLI**: SDK injection, portal-specific analytics, CrazyGames download/file limits and a fail-closed static URL audit for Y8, GamePix, GameDistribution and strict Poki builds.
- **`@icodewoods/web-game-kit/layout-gate`**: the shared layout and regression gate (Studio HQ D-021) for Playwright: a screens × languages × sizes matrix runner, generic DOM checks, a canvas-label probe, a world-box hook, a ratcheting baseline and screenshot comparison.
- **`web-game-stress` CLI**: Reusable muted, headless WebKit iPhone Safari / WeChat stress runner; install Playwright in the consuming game, not in this zero-runtime-dependency kit.
- **`web-game-ios-smoke` CLI**: Unattended, muted smoke in real Mobile Safari on a dedicated iOS Simulator, with a WeChat profile and a memory budget; replaces the owner's real-iPhone smoke. Needs only Xcode, no Playwright.

Poki and Playhop adapters remain available for compatibility, but are **not default targets**. Poki access was declined (Studio HQ D-002); Playhop is out of scope (D-009).

## Install in a Game Repo ($0 via GitHub Tag)

```bash
npm install github:iCodeWoodsGames/web-game-kit#v1.14.0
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

// Outbound links are disabled on Y8, GamePix and ad portals.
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

**Portal language.** `init()` maps the portal's language (Playgama `platform.language`, GamePix `lang()`, Playhop `i18n.lang`) onto the kit's five languages with `detectLangFromCode` (Ukrainian and Belarusian become `ru`, anything else unknown `en`). A game with other languages or its own rule passes `detectLang`: it gets the raw portal code (`'tr-TR'`) and returns the game's language, or `null` to keep the game's own detection; `init()` returns that answer. It is called only when the portal names a language, and one that throws makes `init()` return `null` and reports to `trackError`.

```ts
const portal = createPortalBridge({
  analytics,
  detectLang: (raw) => ({ tr: 'tr', uk: 'uk', en: 'en' } as const)[raw.slice(0, 2).toLowerCase()] ?? null,
});
const portalLang = await portal.init(); // 'tr' | 'uk' | 'en' | null
```

### Checking a save

Use `const outcome = await safeStorage.set(key, value)` before displaying a save confirmation.
Standalone and CrazyGames writes return immediately. When Playgama Bridge storage is active,
awaiting its result waits for the write and does not fall back to localStorage.

- `saved`: the value reads back from the preferred backing store, or Bridge acknowledged the write.
- `session`: only the in-memory copy is available, for example when storage is blocked or Bridge rejects the write.
- `failed`: an older value still takes precedence on read, for example after a quota error.

A Bridge write that never answers leaves the promise pending, so put a time limit on the wait. Callers that do not display a confirmation can still ignore the return value.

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

The default list is `crazygames`, `itch`, `y8`, `gamejolt`. An explicit existing list is never rewritten: update it when upgrading. Y8 requires a real `y8.appId`; packing fails with instructions if it is missing. Remove `gameId` entirely for an ad-free Y8 build. The kit sets `autoLogin: false` (unless `y8Accounts`, below), installs the `y8sdk.ready` listener before `emitReadyEvent()`, and keeps the game playable when SDK loading or initialization fails. Y8 disallows outbound links even without ads. Game Jolt needs no ad SDK and never exposes native IAP.

SDK scripts are async (GamePix's excepted, below), and target/config injection precedes the game's scripts. Always `await portal.init()` before `signalReady()` and gameplay. In a frame, `signalReady()` also calls `window.focus()` once, so a desktop player's first keys reach the game on portals that keep focus on their own page (Playgama, #14); games need no focus code of their own. On Y8, `init()` waits at most `sdkLoadTimeoutMs` (default 5 s, never above `initTimeoutMs`) for `y8sdk.ready` and the SDK's own `init()`; after that it resolves standalone so the first screen is never held by a slow SDK. The bridge keeps listening and attaches when Y8 becomes ready, then calls `onLateSdkReady('y8')` once: re-check `portal.hasLiveAds()` there to show ad buttons hidden at boot. A game with its own CSP must permit `https://cdn.y8.com` in `script-src` and Y8's documented connection hosts (`account.y8.com`, `playtomic.y8.com`, `t.y8.com`, `www.y8.com`); this packer does not weaken an existing CSP.

### Y8 accounts: achievements and leaderboards (opt-in)

Pass `y8Accounts: true` to `createPortalBridge()` to initialise Y8 with `autoLogin: true` (sanguo-grand-stratagem#337). Automatic sign-in is not guaranteed, so Y8 asks for an in-game login button: show one only while `portal.y8AccountsAvailable()` and call `portal.y8Login()` as the first statement of its click handler (anything awaited first spends the click and the sign-in popup is blocked). `onY8Auth(listener)` reports every sign-in and sign-out (`null`) and fires at once when a player is already signed in; `y8Player()` returns `{ pid, nickname }` or `null`. `y8AwardAchievements(titles)` unlocks achievements by their English title in the Y8 Developer Portal (keys are read from `getAchievements()`, never hardcoded) and returns `awarded`, `owned`, `guest`, `unavailable` (no such title yet: new entries take up to 2 h) or `failed` per title; call it on each in-game unlock and with every unlocked title on sign-in. `y8SaveScore(table, points, highest)` saves a signed-in player's score (positive integers; Y8 keeps the best one) and `y8ShowLeaderboard(table, highest)` opens Y8's overlay. Guests never see a prompt, and every call is a quiet no-op on other portals.

### GamePix (opt-in)

Add `"gamepix"` to `portals`; it is not a default target. GamePix bans outbound links (privacy-policy and "more games" links included), external analytics, external ads and every third-party SDK except its own, so its build is packed like Y8's: no analytics config whatever the `GA_*` keys say, feedback sending and links off, and the same fail-closed URL audit with only `https://integration.gamepix.com/sdk/v3/gamepix.sdk.js` allowed. Pack a sanitized bundle with `"portalDistDirs": {"y8": "dist-y8", "gamepix": "dist-y8"}` when the Y8 bundle already strips links and telemetry; the target is injected at pack time, so one sanitized bundle serves both.

- **Synchronous SDK**: the packer writes `window.GamePixConfig={lifecycle:"manual"}` and a synchronous (not async) SDK tag before the game's scripts. The SDK syncs `localStorage` with the GamePix Player and loses anything written before it loads; read saves with `getItem` on known keys (`safeStorage` does), never by enumerating storage. The Player draws its own loading bar until `signalReady()`.
- **Lifecycle**: `portal.setLoadingProgress(percent)` (0-100, optional) feeds that bar while assets load; `signalReady()` sends `lifecycle.loaded()`, and ad requests wait for that handshake; the first `gameplayStart()` sends `lifecycle.gameStart()`; `happytime()` sends `happyMoment()`.
- **Boot splash**: because that SDK tag blocks the page, the packer moves it and your `<head>` scripts, in their order, to the start of `<body>` behind a plain splash with a loading ring and the page's `<title>`, so a slow SDK shows the game's name and not a white page. `signalReady()` removes it; when the SDK is blocked (an ad blocker), the page removes it at once, so the game shows even if it never calls `signalReady()`. Change it in `portal.config.json` with `"gamepix": { "splash": { "text": "My Game", "background": "#111827", "color": "#ffffff" } }`; a game with its own static splash in `index.html` sets `"splash": false`, and the SDK goes after that markup, before the first script. That splash needs an inline `<svg>` or `<canvas>` of at least 32×32 px, or 200 characters of text: Safari draws nothing of a loading page before that, and an `<img>` does not count.
- **Pause**: `onAdPause(true/false)` also fires on the Player's own `pause` / `resume` events, at most once per change even when GamePix sends them twice; it must pause gameplay and mute all audio.
- **Ads**: SDK v3 answers a closed ad and a no-fill alike with `{ success: false }` and sends `pause` and `resume` around every call, a no-fill included; only a `pause` in a call that lasted at least 4 s means an ad appeared (a live no-fill answers in about 1.5 s). So `requestRewardedAd()` rewards only on `{ success: true }`; a `success: false` after such a shown ad is `cancelled` (analytics stage `skip`), any other is `unavailable` (stage `nofill`: tell the player no ad is available right now, never "watch the full ad"), and a request the SDK refuses or that rejects or times out is `error`. `requestMidgameAd()` returns true only when `ads.interstitial()` reports `success` after such a shown ad. Outside a real GamePix Player the SDK resolves interstitials with `success: true` without showing an ad and rewarded ads with `success: false` (measured with the live SDK in headless Chromium, 2026-12-09); on www.gamepix.com a no-fill reward resolves `success: false` after about 1.5 s with `pause` at 1 ms and `resume` at the answer, and a no-fill interstitial in 1 ms (2026-12-10, #9, #10). Never grant anything for a midgame. GamePix does not promise to pace breaks, so the bridge keeps `midgameCooldownMs` (185 s by default) there, counted from every interstitial flow that reports `success`; ask only at natural pauses, never from a timer.
- **Language**: `init()` returns GamePix's `lang()` only when it maps (by `detectLang`, else the kit table) to a language other than English; otherwise it returns `null` and the game keeps its own browser-language detection, as GamePix's guidelines ask.
- **Blocked SDK**: without `window.GamePix` after `initTimeoutMs`, the game runs standalone with `isAdBlocked()` true and no rewards.

### GameDistribution and GameMonetize (opt-in)

Add `"gamedistribution"` and/or `"gamemonetize"` to `portals` with each network's game id from its developer dashboard: `"gamedistribution": {"gameId": "<GD game id>"}`, `"gamemonetize": {"gameId": "<GM game id>"}`; packing fails without it. The packer writes `window.GD_OPTIONS` / `window.SDK_OPTIONS` (`gameId` and an `onEvent` relay that queues SDK events until `init()` attaches) and the async SDK tag (`https://html5.api.gamedistribution.com/main.min.js`, `https://api.gamemonetize.com/sdk.js`) before the game's scripts. Neither build gets an analytics config or feedback sending. GameDistribution allows no outgoing links, so its build gets the same fail-closed URL audit as Y8, with only its SDK URL allowed (pack it from the sanitized `dist-y8` bundle); GameMonetize allows links and our branding, so `supportsExternalLinks()` is true there and its build is not audited.

- **Pause**: `onAdPause(true/false)` follows the SDK's `SDK_GAME_PAUSE` / `SDK_GAME_START` events as well as the bridge's own ad calls, and stays `true` until both have ended; it must pause gameplay and mute all audio. GameMonetize may send `SDK_GAME_PAUSE` at boot for its splash; `setHooks()` reports a pause already in force to hooks set later. A pause the SDK does not end within `adTimeoutMs` is released and reported to `trackError`: after a too-soon `showBanner()`, GameMonetize resumes and then pauses again for a second ad system that, headless, never resumed (2026-12-13).
- **GameDistribution ads**: `requestMidgameAd()` calls `gdsdk.showAd()` and returns true only when the SDK paused the game for it; `requestRewardedAd()` calls `gdsdk.showAd('rewarded')` and rewards only when that promise resolves after `SDK_REWARDED_WATCH_COMPLETE`. A flow that paused the game without that event (or rejected after it) is `cancelled`; one that never paused is `unavailable`; a call that throws or outlasts `adTimeoutMs` is `error`. Enable rewarded ads for the game in the GameDistribution dashboard, or every rewarded request fails. GameDistribution asks for a break on the Play button and on Replay/Next/Menu, never during gameplay; it paces them itself.
- **GameMonetize ads**: its SDK has only `sdk.showBanner()`, an interstitial that always ends with `SDK_GAME_START` (also when it is skipped as too soon or fails). `requestMidgameAd()` returns true, and `requestRewardedAd()` rewards, only when `SDK_GAME_PAUSE` came first, i.e. an ad appeared; otherwise the reward is `unavailable`. Offer rewards there as "watch an ad", never as a skippable video.
- **Blocked SDK**: without `window.gdsdk` / `window.sdk` after `initTimeoutMs`, the game runs standalone with `isAdBlocked()` true and no rewards; a late SDK's pause events still reach `onAdPause`. `SDK_ERROR` goes to the analytics adapter's `trackError`.

### Playgama (opt-in)

Add `"playgama"` to `portals` and put Playgama's `playgama-bridge-config.json` next to `index.html` in that build's folder; packing fails without it. The packer inserts the synchronous Bridge tag (`https://bridge.playgama.com/v2/stable/playgama-bridge.js`, LGPL-3.0, so load it from Playgama's CDN rather than bundling it) as the first script of `<head>`. Playgama bans every other external request, so the build gets no analytics config, no feedback sending and the fail-closed URL audit with only the Bridge URL allowed: pack it from a sanitized folder such as `dist-y8` via `portalDistDirs`.

- **Boot**: `init()` awaits `bridge.initialize()` within `initTimeoutMs` and returns the platform language. A slower Bridge boots the game standalone (`init()` returns `null`) and attaches when `initialize()` resolves: ads, pause, audio and level messages reach it from then on, `game_ready` and an open level are replayed, and `onLateSdkReady('playgama')` fires once; the save follows only with `mergeLateSave` (below). Either way the kit sends `bridge.analytics.send('bridge_init', { ms, late })` once, so Playgama telemetry shows how often init passes the ceiling (#13). `setLoadingProgress()` reports to `setGameLoadingProgress`, and `signalReady()` sends the required `game_ready` message: call it once the game is playable.
- **Saves**: Playgama accepts saves only through Bridge storage. Pass every `safeStorage` key the game reads as `storageKeys`; `init()` loads them in one `storage.get`, after which `safeStorage` reads memory and writes or deletes through Bridge, never localStorage. If that load fails or is late, the failure goes to `trackError` and saves stay in localStorage, which Bridge clears for a signed-in player: pass `mergeLateSave` so that session is not lost.
- **Late saves** (#31): with `mergeLateSave`, a session that starts before the player's save has loaded is kept in localStorage under the kit's own key, and nothing is written to Bridge storage until a read has succeeded. When the save arrives, in this visit or a later one, the kit calls `mergeLateSave({ saved, from, now, running })`, stores the result through Bridge and switches `safeStorage` to it. Each session is added once, even if the page closes before Bridge confirms the write. Return `saved` plus what changed between `from` and `now`: add the difference for coins, take the higher level or best score. While `running` is true the player is in the game, so also load the result into the running game and count progress not stored yet. If it throws, the session is kept for the next visit.

  ```ts
  const portal = createPortalBridge({
    storageKeys: ['save'],
    mergeLateSave: ({ saved, from, now, running }) => {
      const site = parse(saved.save), before = parse(from.save), after = running ? game.state : parse(now.save);
      const merged = { ...site, coins: site.coins + after.coins - before.coins, level: Math.max(site.level, after.level) };
      if (running) game.load(merged);
      return { save: JSON.stringify(merged) };
    },
  });
  ```
- **Pause and audio**: `onAdPause` also follows the platform's `pause_state_changed`. The new optional `onHostAudio(enabled)` hook (and `hostAudioEnabled`) follows `audio_state_changed`: mute while `false`, on top of the player's own setting.
- **Ads**: Bridge paces ads itself and answers a too-early or unsupported request with `failed` at once, so `requestMidgameAd()` simply returns false. `requestRewardedAd()` rewards only on Bridge's `rewarded` state; `closed` after `opened` is `cancelled`, `failed` is `unavailable`. Hide rewarded buttons when `supportsRewardedAds()` is false.
- **Links**: `supportsExternalLinks()` follows `platform.isExternalLinksAllowed` on the live Bridge.
- **Remove ads** (#15): a permanent product sold through Bridge `payments`. List it in `playgama-bridge-config.json` (`"payments": [{ "id": "remove_ads" }]`; another id via `removeAdsProductId`) and set its price in each platform's console. `init()` and a late Bridge restore ownership from `getPurchases()` on every launch (a slow answer still applies later). While `adsRemoved()` is true, `requestMidgameAd()` returns false without asking for an ad, and `onAdsRemoved()` fires once, also from `setHooks` when ownership is already known. Rewarded ads stay available because the player opts in to each one. Show the buy button only while `supportsRemoveAds() && !adsRemoved()` (check again in `onLateSdkReady`): Bridge payments work on `playgama`, `msn`, `crazy_games` and others, but not on `y8`, `gamesnacks`, `youtube`, `lagged` or `poki`, nor on Playgama's qualification sandbox (`sb-<id>.games.playgama.net`, where Bridge still reports payments but purchases are disabled, so `supportsRemoveAds()` is false, `removeAdsPrice()` null and `buyRemoveAds()` opens nothing there, while ownership still restores; #20), and the kit itself has no other payment route, so other portals never show the button. Label the button with `await removeAdsPrice()` (the platform's localized price, `null` if the catalog doesn't answer). Call `buyRemoveAds()` from the tap. It resolves true once the product is owned. A cancel or failure changes nothing, and a second tap while the store dialog is open is ignored. A game that draws its own banners hides them while `adsRemoved()` is true.

  ```ts
  portal.setHooks({ onAdPause, onAdsRemoved: () => removeAdsButton.remove() });
  if (portal.supportsRemoveAds() && !portal.adsRemoved()) {
    removeAdsButton.textContent = `Remove ads ${(await portal.removeAdsPrice()) ?? ''}`.trim();
    removeAdsButton.onclick = () => void portal.buyRemoveAds();
  }
  ```
- **Lifecycle messages**: Bridge records the recommended `level_*` messages in its analytics (mini-mart-rush#307). The first `gameplayStart()` sends `level_started`, every `gameplayStop()` sends `level_paused` and every later start sends `level_resumed`. Call `levelCompleted(next?)` or `levelFailed(next?)` when a level ends: the next start sends `level_started` again, at once if play goes on. `setLevel({ world, level })` names the level for the messages that follow; `next` renames it for the level after the one that ended.

GameAnalytics uses `GA_GAME_KEY` / `GA_SECRET_KEY` or per-portal overrides in the shell or gitignored `.env.analytics.local`: `GA_CRAZYGAMES_*`, `GA_ITCH_*`, `GA_GAMEJOLT_*`. Y8 ignores analytics keys. Legacy Poki remains zero-external by default; legacy Playhop keeps its isolated Metrica path.

CrazyGames builds fail above 1,500 files, 250 MB total or 50 MB initial download (20 MB with `"crazygamesMobile": true`, decimal MB). By default every file counts as initial. For genuinely lazy-loaded assets, set `"initialFiles": ["index.html", "assets/app.js", "..."]` to the full initial dependency set; the list must include `index.html` and existing files. This is a conservative static budget check, not a network-waterfall measurement.

Y8, GamePix, GameDistribution, Playgama and strict Poki builds reject literal external URLs (including escaped/protocol-relative ones) in HTML, JS, CSS, JSON and SVG, except their exact SDK URL and the W3C namespace identifiers (SVG, XLink, XHTML, MathML, XML, XMLNS) that React DOM and SVG builders carry. The audit unescapes `\/` first, so an inline regex such as `/Line\//i` reads as a protocol-relative URL and fails it: use `new RegExp('Line/', 'i')` or a string test instead. The audit deliberately fails closed, including URLs in unreachable code: move disallowed links/telemetry out of those bundles. It cannot prove the absence of dynamically assembled URLs; test the packed build with SDK failures and a network log before submission.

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

## Play clock (`/play-clock`)

```ts
import { createPlayClock } from '@icodewoods/web-game-kit/play-clock';

const clock = createPlayClock({
  // The game adds its prefix. The page may be closing, so send with fetch(url, { method: 'POST', keepalive: true, ... }).
  track: (event, data) => sendToUmami(`mygame_${event}`, data),
  at: () => currentStep, // optional: 'title' | 'tutorial' | 'level1' | ...
});
```

Create one per page load, at boot; it starts at once, or when a page opened in the background is first seen. It is also exported from the package root.

| Event | Data | Sent |
|---|---|---|
| `play_min` | `{ m }` | `0` when the clock starts, then `1, 3, 5, 10, 20` when active time reaches it, each once |
| `play_time` | `{ s }` or `{ s, at }` | whole active seconds since the last report: when the page hides (`visibilitychange`, `pagehide`) and at each minute mark above |

- **Active time**: the page is visible and had input (pointer, key, touch or wheel) within the last 5 minutes of active time; the next input resumes it. A changed system time adds nothing. A gap of more than 5 s between two one-second ticks is taken as sleep and dropped whole.
- **Sums**: `s` is a difference, so the sum over all events is the total and the average is that sum over the number of `m: 0`. Fractions carry over, and less than 5 s waits for the next report.
- **Cap**: at most 10 `play_time` reports per page load on hide; those at minute marks don't count. After the cap, time waits for the next minute mark, so what is played after both the cap and the 20-minute mark is never reported.
- **Where players stop**: `at` is read when a `play_time` is sent. A hidden page has not left, but **the last `play_time` of a visit marks where it stopped**. Return one value from a short fixed list, never free text or an ID.
- **Transport**: the kit sends nothing itself. Without `keepalive` the last report is lost when the tab closes; quitting the browser or a crash loses the time since the last report either way.
- **Where**: leave it out of builds that allow no external requests (Y8, GamePix, GameDistribution, Playgama), skip it for players who opted out, and name both events on the privacy page. `clock.stop()` ends it without a last report.

## In-game feedback form (`/feedback-send`)

Both feedback tables accept `FeedbackLang` (`en`, `zh`, `ru`, `es`, `pt`, `th`, `vi`), with English fallback for unsupported codes. This does not change portal language detection (`KitLang`).

The kit draws no dialog; add a short form to the game's own 🐞 dialog, under the diagnostic slip:

```ts
import { getFeedbackFormStrings } from '@icodewoods/web-game-kit/feedback';
import { createFeedbackSender, FEEDBACK_MAX_CHARS } from '@icodewoods/web-game-kit/feedback-send';

const sender = createFeedbackSender({
  gameId: 'my-game', // the Studio HQ product id
  version: window.__APP_VERSION__ ?? '1.0.0',
  target: portal.getTarget(),
  provider: portal.provider,
  enabled: !isAutomatedRun, // e.g. false under ?e2e=1
});
const t = getFeedbackFormStrings(lang);
if (sender.enabled) {
  // <textarea maxlength={FEEDBACK_MAX_CHARS} placeholder={t.placeholder}>, a bug / idea / praise choice,
  // the visible t.noPersonalData line and a t.sendBtn button.
  const res = await sender.send({ kind, message: textarea.value, locale: lang });
  status.textContent = res.ok ? t.sent : { empty: t.empty, cooldown: t.cooldown, 'session-limit': t.sessionLimit }[res.reason] ?? t.failed;
}
```

- **Where**: CrazyGames, itch.io and Game Jolt send; Y8, GamePix, Playhop, strict Poki and local `dev` builds (unless `allowDev`) do not. When `sender.enabled` is false, show only the copy-only slip; on itch.io and Game Jolt keep the GitHub and e-mail links as a second option.
- **What**: event `feedback` in the studio's shared Umami website (`STUDIO_UMAMI_WEBSITE_ID`, Studio HQ L-0090) with `kind`, `message`, `game`, `version`, `locale`, `screen` (viewport) and `portal`. No cookies, no stored ID, no page view. The message is trimmed to 300 characters, control characters are dropped, and links and e-mail-like strings become `[link]` / `[email]`.
- **Limits**: one message a minute and five per page load; a failed send gives its slot back, and a second Send while one is in flight is refused (`busy`).
- **Privacy text**: say that a typed message is sent only when the player presses Send, and name Umami.
- **Y8 and GamePix**: the module holds the Umami URL, so keep it out of the sanitized `dist-y8` build (it is not exported from the package root).
- **Reading**: agents read each message at $0 through the Umami share link: `GET /api/websites/<id>/events`, then `GET /api/websites/<id>/event-data/<eventId>`. Anyone with the share link can read them, which is why the form asks for no personal data.

## Builds without our addresses (`/analytics-local`, `/feedback-bridge`)

Y8, GamePix and Playgama builds may not carry the kit's analytics or feedback address, so a game's `y8` build swaps two modules (#29):

- **`/analytics-local`** replaces `/analytics`: the same `createAnalytics` and `resolveAnalyticsBackend`, no network code. It still lists uncaught errors for the feedback slip. `isEnabled()` is false unless the game passes `localStatsKey`, the `safeStorage` key of its own stats switch (for a game that counts through Bridge).
- **`/feedback-bridge`** sends a player's note on Playgama as one `feedback` event through `bridge.analytics.send`, with the fields and limits of `/feedback-send`. Read it in the Playgama console. On Y8 and GamePix there is no Bridge, so `sender.enabled` is false: show only the copy-only slip. `enabled` turns true when a slow Bridge attaches, so read it when the dialog opens.

```ts
// vite.config.ts
resolve: {
  alias: mode === 'y8' ? [
    { find: /^@icodewoods\/web-game-kit\/analytics$/, replacement: '@icodewoods/web-game-kit/analytics-local' },
    // The game's own file around createFeedbackSender, swapped for one around createBridgeFeedbackSender.
    { find: /^\.\/feedbackSender\.ts$/, replacement: path.resolve(__dirname, 'src/platform/feedbackSender.y8.ts') },
  ] : [],
},
```

```ts
// src/platform/feedbackSender.y8.ts
import { createBridgeFeedbackSender } from '@icodewoods/web-game-kit/feedback-bridge';

export const createSender = (version: string, automated: boolean) =>
  createBridgeFeedbackSender({ gameId: 'my-game', version, enabled: !automated });
```

Import the game's analytics from `/analytics`, not from the package root: the root also exports the full module. Optional sender settings: `portal` (the note's `portal` field), `deliver` (send it another way, e.g. to the page that frames the game) and `details` (extra fields, scrubbed like the note; name each one on the privacy page).

## Upgrade from v1.13.0

Install the v1.14.0 tag. New opt-in `createPlayClock({ track, at })` (also `/play-clock`) counts active play seconds for the game's own stats (#25, see Play clock above); nothing is sent unless a game passes its own `track`, and it stays out of the Y8, GamePix, GameDistribution and Playgama builds. The feedback dialog now has Vietnamese and Thai (#21), so a game with its own copy of those strings can drop it. The layout gate compares only the visible part of controls inside a scroller for `overlap` (#26); re-run it with `--update-baseline` if the baseline recorded such false hits.

## Upgrade from v1.12.0

Install the v1.13.0 tag. On Playgama's qualification sandbox (`sb-<id>.games.playgama.net`) `supportsRemoveAds()` is now false, `removeAdsPrice()` null and `buyRemoveAds()` opens nothing, because purchases are disabled there while Bridge still reports payments (#20); ownership still restores. A game that hid the button there itself (mini-mart-rush `onPlaygamaSandbox`) can drop that guard. New optional `detectLang(raw)` in `createPortalBridge` maps the portal's raw language code with the game's own rule (#17, see Portal language above); a game that passes nothing keeps the kit table.

## Upgrade from v1.11.0

Install the v1.12.0 tag. `auditPage` now fails DOM text drawn under `max(12 px, 1.25 %)` of the frame's short side as `text-small` (Y8's floor, #16), and the check is **on by default**. On upgrade, run the layout gate once with `--update-baseline` to record existing small text so the baseline only shrinks, or pass `minTextPx: 0, minTextRatio: 0` to keep it off for now. A game with its own DOM font-size check (sanguo-conquest-rush `readSmallText`) can drop it.

## Upgrade from v1.10.2

Install the v1.11.0 tag. New opt-in API for a one-time "Remove ads" purchase through Playgama Bridge payments (#15): `supportsRemoveAds()`, `adsRemoved()`, `removeAdsPrice()`, `buyRemoveAds()` and the `onAdsRemoved` hook (see Playgama > Remove ads). A game that does nothing keeps its current behaviour. To sell it, add `"payments": [{ "id": "remove_ads" }]` to `playgama-bridge-config.json`, set the price in the platform console and show the button only while `supportsRemoveAds() && !adsRemoved()`.

## Upgrade from v1.10.1

Install the v1.10.2 tag. `signalReady()` now calls `window.focus()` once when the game runs in a frame, so the first arrow keys or WASD reach the game instead of the portal page (#14). A game that focuses its own frame after `game_ready` can drop that code.

## Upgrade from v1.10.0

Install the v1.10.1 tag. On Playgama a Bridge slower than `initTimeoutMs` now attaches late instead of leaving the session without ads or `game_ready` (#13). Re-check `hasLiveAds()` and `supportsRewardedAds()` in `onLateSdkReady` to show ad buttons hidden at boot.

## Upgrade from v1.9.1

Install the v1.10.0 tag. Nothing changes unless a game passes `y8Accounts: true` (see Y8 accounts above); a Y8 login button must then pass the game's own Y8 wording checks.

## Upgrade from v1.9.0

Install the v1.9.1 tag. Playgama now hears `level_started`, `level_paused` and `level_resumed` from `gameplayStart()` / `gameplayStop()` (mini-mart-rush#307). Optionally call `setLevel()` at boot and `levelCompleted(next)` / `levelFailed(next)` where a level, day or round ends; other portals ignore them.

## Upgrade from v1.8.0

Install the v1.9.0 tag. New opt-in `playgama` target (mini-mart-rush#294); see Playgama above for its config file, `storageKeys`, `onHostAudio` and `supportsRewardedAds()`. No other game code changes.

## Upgrade from v1.7.3

Install the v1.8.0 tag. New opt-in `gamedistribution` and `gamemonetize` targets (web-game-kit#11): add them to `portals` with their `gameId` and handle `onAdPause` as for GamePix. `setHooks()` now calls `onAdPause(true)` at once when the game is already paused by an ad or SDK. No other game code changes.

## Upgrade from v1.7.2

Install the v1.7.3 tag. GamePix no-fill is now `unavailable` on the live Player too: v1.7.2 read the SDK's own `pause`, sent around every call, as a shown ad, so a no-fill still came back `cancelled` (web-game-kit#10). No game code changes.

## Upgrade from v1.7.0

Install the v1.7.1 tag. `web-game-ios-smoke` now also resolves click-to-launch itch.io pages (web-game-kit#8): pass the itch.io page URL, not a hand-resolved `itch.zone` one.

## Upgrade from v1.6.0

Additive: the `web-game-ios-smoke` CLI (below). Nothing to change in a game; add an `ios-smoke-scenario.mjs` to run it with real gameplay.

## Upgrade from v1.5.0

Install the v1.6.0 tag. Nothing changes for the four default targets. To ship on GamePix, add `"gamepix"` to `portal.config.json` → `portals`, point `portalDistDirs.gamepix` at the sanitized no-links/no-telemetry bundle, call `setLoadingProgress()` while loading if the game has a boot loader, and make sure `onAdPause` pauses and mutes (see GamePix above). Keep the game's own Umami funnel silent on `gamepix` like on `y8`. Then test the ZIP in GamePix's Testing Toolkit on my.gamepix.com before submitting.

## Upgrade from v1.4.0

Install the v1.6.0 tag. Nothing changes until the game adopts `/layout-gate` (above); a game with its own copy of mini-mart-rush's `scripts/layout-checks.mjs` can switch to the kit's and keep its baseline file, whose keys are unchanged.

## Upgrade from v1.3.1

Install the v1.6.0 tag. Nothing changes until the game adds the feedback form above; existing `FeedbackStrings` are unchanged (the form labels are a separate `FEEDBACK_FORM_STRINGS`).

## Upgrade from v1.3.0

Install the v1.6.0 tag. The Y8/Poki URL audit now accepts W3C namespace identifiers, so a React game's vendor chunk passes it without a rewrite; other URLs (for example React's `https://react.dev/errors/` decoder link) still fail and must be stripped from the sanitized bundle.

## Upgrade from v1.2.0

Install the v1.6.0 tag. A game that raced `portal.init()` against its own boot ceiling on Y8 can drop that workaround: move its late-ready handling into the `onLateSdkReady` hook. Leave `sdkLoadTimeoutMs` at its default unless the game's own boot ceiling is shorter.

## Upgrade from v1.1.x

Install the v1.6.0 tag, update `portal.config.json` to the four launch targets above, obtain the game's Y8 IDs, and rebuild with `npm run pack:portals`. Commit both dependency manifests. Remove Poki-only post-pack assumptions (for example scripts that unconditionally open a Poki ZIP), and do not upload old ZIPs left in `dist-portals`.

Use the bridge and feedback helpers instead of local target unions or hardcoded portal checks: Y8 has no outbound links, Game Jolt does; neither supports IAP. Game Jolt's actual game frame is often `cdn-files.gamejolt.net` or `serve.gamejolt.net`, so an analytics host allow-list needs `*.gamejolt.net`. Run the game's full gate and packed-build smoke tests; these kit changes do not replace first-submission or real-device approval.

## Layout gate (`/layout-gate`)

The cases behind its checks, the stress runner and the iOS smoke (frame scaling, canvas font floors, focus loss in a portal frame, WebKit memory) are in [docs/RULES.md](docs/RULES.md).

Playwright comes from the game (`devDependencies`), as for the stress runner. The game writes one script (model: `mini-mart-rush/scripts/layout-audit.mjs`) that says how to reach each screen; the kit does the rest:

```js
import { chromium } from 'playwright';
import { LAYOUT_SIZES, compareWithBaseline, parseShard, readBaseline, runLayoutMatrix, readCanvasLabels,
  readWorldBoxes, checkWorldBoxes, writeBaseline, violationKey } from '@icodewoods/web-game-kit/layout-gate';

const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] });
const run = await runLayoutMatrix({
  browser, url: 'http://127.0.0.1:4173/?e2e=1', sizes: LAYOUT_SIZES, saves: ['early', 'late'],
  langs: ['en', 'zh', 'ru', 'es', 'pt'], shard: parseShard(process.env.SHARD), jobs: 3,
  screens: [{ id: 'settings', open: (page) => page.click('[data-action="open-settings"]').then(() => true) }],
  prepare: (page, job) => seedSave(page, job.save), setLang, reset: closeEveryDialog,
  auditOptions: { modalSel: '.modal-slot:has(.backdrop)', ignoreSel: '.backdrop', toastSel: '.toast-layer > *' },
  audit: async (page, job) => [...await readCanvasLabels(page),
    ...checkWorldBoxes(await readWorldBoxes(page), job.size)],
  screenshotDir: 'test-results/layout',
});
await browser.close();
const baseline = readBaseline('tests/layout-baseline.json');
const { fresh, stale, next } = compareWithBaseline(run.violations, baseline.known, run.covered);
if (process.argv.includes('--update-baseline')) writeBaseline('tests/layout-baseline.json', baseline, next);
else if (fresh.length) { for (const v of fresh) console.error(violationKey(v), v.detail); process.exit(1); }
```

- **Sizes**: `LAYOUT_SIZES` holds three phones, three short landscapes, a tablet and two desktops; touch sizes also check 44 px tap targets (a negative-inset `::after` hit area counts).
- **DOM checks** (`auditPage`): `text-clipped`, `text-overflow`, `offscreen`, `overlap` (of the parts not hidden by a scroller), `covered` (at the element's centre, and toasts when `toastSel` is set), `tap-small`, `text-small` (text drawn under `max(minTextPx, minTextRatio × the short side)`, default `max(12 px, 1.25 %)`: Y8's floor; font size × CSS zoom, 1×1 sr-only boxes skipped; both 0 switches it off). Finite animations are finished first. With `modalSel`, only the open dialog's controls are checked. Exclude click-outside backdrops with `ignoreSel`, and close dialogs with their close buttons, not Escape (Studio HQ L-0078).
- **Opt-in checks** (web-game-kit#30; pass them in `auditOptions`, all off by default, so an upgrade adds no violation from them):

  | Option | Adds |
  | --- | --- |
  | `splitWords: true` | `word-broken`: a word cut across lines (`hyphens: auto` does not excuse it). `cjk-broken`: a Chinese, Japanese or Korean word cut in a heading or label; `labelSel` (default `button, [role="button"]`) says which elements are labels |
  | `scrollLayers: true` | `offscreen`, `covered` and `overlap` judged where scrolling can bring the control: below the fold is fine, always under a fixed bar is not, and list rows below the fold are compared too. Text placed before a scroller's origin is `text-clipped` |
  | `tapReach: true` | `tap-small` counts the hit slop only where a tap reaches it: not where an ancestor clips it, nor where a later control lies over it. A checkbox counts as its label |
  | `frameAncestors: true` | `text-overflow` also against the nearest ancestor with a border or background |
  | `scaledText: true` | `text-small` also counts `transform: scale()` |
  | `mustShowSel: '…'` | `below-fold`: a match cut off by the bottom of its scroller or the frame |
  | `iconSel: '…'` | `icon-orphan`: an icon alone on a line, away from its text |

- **World, opt-in** (call them in `audit`): `readCanvasTextSizes(page, { minPx = 12 })` gives `canvas-text-small` for canvas text that never reached `minPx` CSS px, after the canvas's own scale, transforms and `maxWidth` squeeze; pass `initScripts: [installCanvasTextProbe]` to `runLayoutMatrix`. `readWorldShare(page, { world = 'canvas', hud, min = 0.7 })` gives `world-share` when the HUD paints over more than its part of the frame (backgrounds, borders, images and text; transparent boxes do not count).
- **Canvas**: `runLayoutMatrix` installs the `fillText` probe in every page; `readCanvasLabels` reports labels squeezed below `minRatio` (default 0.85) to fit a `maxWidth`. **World-box hook**: under `?e2e=1` the game exposes `window.__LAYOUT_BOXES__()` returning what it drew as screen-space boxes `{ id, x, y, w, h, group?, onScreen? }` (drawn bounds at the drawn position, L-0088); `checkWorldBoxes` reports `world-overlap` across groups and `world-offscreen` for `onScreen` boxes, with `allow` for pairs meant to overlap.
- **Baseline**: a violation that is not in the baseline fails; a listed one that no longer occurs is reported as `stale` so the next commit drops it. The baseline only shrinks. `run.covered` keeps other shards' entries when a shard rewrites it.
- **Screenshots**: `checkScreenshot({ diffPage, png, name, baseDir, outDir })` compares a dialog's PNG with its baseline in a blank browser page (no image library). A channel change above `tolerance` (32) marks a pixel; above `maxChanged` (0.2 %) of the pixels it fails and writes `-actual` and `-diff` images. Hide the canvas while capturing dialogs so the running world cannot flake the pixels.
- The in-page halves (`bin/layout-page.mjs`, `bin/layout-page-world.mjs`) run only in a browser; `npm run e2e:layout` checks them against `tests/fixtures/layout.html` in headless Chromium (CI job `layout-e2e`).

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

The runner uses headless WebKit, a silent WebAudio gain sink and muted media, blocks common telemetry endpoints, and forces `e2e=1` (removing `testAnalytics`). It runs iPhone Safari and WeChat profiles at DPR 3, rotating between `390x844` and `844x390`. Defaults: three loops, 100 center taps per orientation (`--loops` / `--taps` override), and 60 s for each step (`--timeout <ms>`; also the page's default timeout, so a scenario needs no override of its own). On a Mac busy with other browsers WebKit can need seconds per frame; when a step runs out, the message and `report.drawing` say whether the page still draws frames (slow) or not (frozen). The runner cannot bound a scenario's own `page.evaluate`. Limits are checked after navigation, rotation, scenario and each tap: 2,000 DOM elements, 100 images, eight canvases and three toasts. Page errors, console errors and limit violations fail the run and produce a JSON report. Use `import { runMobileStress } from '@icodewoods/web-game-kit/mobile-stress'` for custom limits and toast selectors; the CLI intentionally keeps only the common options.

A game-specific scenario must exercise full gameplay loops and meaningful transitions; random center taps alone are not acceptance evidence. The runner does **not** measure dirty IOSurface VRAM or enforce iOS Jetsam. Before a game's first launch, independently measure the studio's VRAM budget and run the [iOS smoke](#ios-smoke-web-game-ios-smoke) on the live page.

## iOS smoke (`web-game-ios-smoke`)

Runs the live game in **real Mobile Safari** on an iOS Simulator, unattended and muted; it replaces the owner's real-iPhone Safari and WeChat smoke (web-game-kit#7). Needs Xcode with an iOS runtime on macOS; no Playwright, no `safaridriver --enable` and no Safari "Remote Automation" switch: it talks to the simulator's own Web Inspector socket.

```sh
web-game-ios-smoke --url https://icodewoods.itch.io/fate-legion \
  --scenario ./ios-smoke-scenario.mjs --out test-results/ios-smoke
```

- Creates its own `StudioHQ Smoke iPhone <pid>` (iPhone 16e, 390×844 @3×, newest iOS runtime), boots it headless, and shuts it down and deletes it at the end; booted simulators of other sessions are never touched.
- An itch.io page URL resolves to its `itch.zone` game frame, opened top-level, whether the page inlines the frame or launches it on click ("Run game": the frame comes from the page's `load_url`, and while itch.io still says `extracting` after a `butler push` the run polls every 10 s for up to 5 minutes, then fails); every URL gets `e2e=1` (no analytics, the game's test hook).
- Two profiles: **iPhone Safari**, then **WeChat** (the `MicroMessenger` user agent, and WeChat's large font emulated as `-webkit-text-size-adjust: 150%`; the report records the effective value per profile, and a page that pins it with `!important`, as WeChat advises, stays unscaled there too). Per profile: load with a bootstrap that routes every `AudioContext` into a zero-gain sink and mutes media (the first load is silent anyway, as Mobile Safari plays nothing before a gesture; the run stops if muting fails), play the scenario, check that every audio context reached `running`, that no button, link, input or canvas sticks out sideways or cuts its text off (overflow hidden or clip; vertical overflow is allowed: pages scroll), reload, check the save survived, and fail on any page error or unhandled rejection. Screenshots of each step go to `--out`, with `report.json`.
- **Memory instead of Jetsam**: the simulator does not enforce Jetsam, so the run samples `phys_footprint` and its peak (`footprint -p`, the figure Jetsam acts on) of this simulator's own `WebKit.WebContent` and `WebKit.GPU` every second and fails above the budget: 1,024 MB WebContent and 512 MB GPU by default (`--webcontent-mb`, `--gpu-mb`). Apple publishes no WebContent limit; WebKit starts strict memory relief at 65 % of the process limit on iOS (`WTF/MemoryPressureHandler.cpp`), and these budgets keep a game far below what any 4 GB+ iPhone allows.
- Scenario modules default-export `async (page, { profile }) => {}` and may export `afterReload(page, { profile })` returning true when the save survived (default: every `localStorage` key from before the reload is still there, and there was at least one). `page.evaluate(fn | string, arg, { gesture })`, `page.click(selector)`, `page.waitFor(fn | string, arg, { timeoutMs })`, `page.screenshot(name)` and `page.sleep(ms)`; `click` and `{ gesture: true }` run inside an emulated user gesture, which unlocks audio exactly like a tap. Without `--scenario` it taps the centre once.
- **Not covered**: WeChat itself (its JS bridge, back button, storage partitioning, network from China), landscape (no headless rotation; the layout gate and `web-game-stress` cover 844×390), and real-device GPU limits. With a real iPhone or iPad plugged in, Developer Mode and Safari Remote Automation on, the same checks could run on hardware.

## Development

```bash
npm test               # build dist/ and run the unit tests (they import the TypeScript sources in src/)
npm run test:coverage  # line / branch / function coverage of src/ and bin/
npm run check          # typecheck, build, then the coverage gate (CI runs it too)
npm run e2e:focus      # a cross-origin frame gets keyboard focus from signalReady() (headless Chromium, CI)
```

Unit-test coverage of `src/` and `bin/` is 100 % for lines, branches and functions, and `npm run check` fails when it drops. `scripts/unit-coverage.mjs` measures it with Node's own test runner (Node >= 22.15); the floor lives in `coverage.config.json` and `node scripts/unit-coverage.mjs --ratchet` only ever raises it. Tests stub the browser and portal SDK globals (`window`, storage, `fetch`, timers) and never touch the network.
