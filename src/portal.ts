import type { PlatformAnalytics } from './analytics.js';
import { LATE_ID_KEY, LateSessions } from './late-save.js';
import type { MergeLateSave, SaveValues } from './late-save.js';

export type { LateSave, MergeLateSave, SaveValues } from './late-save.js';

export type PortalProvider =
  'crazygames' | 'playhop' | 'poki' | 'y8' | 'gamepix' | 'gamedistribution' | 'gamemonetize' | 'playgama' | 'standalone';
export type PortalTarget =
  'crazygames' | 'playhop' | 'poki' | 'y8' | 'gamepix' | 'gamedistribution' | 'gamemonetize' | 'playgama' | 'gamejolt' |
  'itch' | 'dev';
export type KitLang = 'en' | 'zh' | 'ru' | 'es' | 'pt';

export interface RewardedAdResult {
  rewarded: boolean;
  reason: 'completed' | 'cancelled' | 'error' | 'busy' | 'blocked' | 'unavailable';
}

interface CrazyGamesSDK {
  init?: () => Promise<void>;
  ad?: {
    requestAd: (
      type: 'midgame' | 'rewarded',
      callbacks?: {
        adStarted?: () => void;
        adFinished?: () => void;
        adError?: (err: unknown) => void;
      },
    ) => void;
  };
  game?: {
    gameplayStart?: () => void;
    gameplayStop?: () => void;
    happytime?: () => void;
    loadingStart?: () => void;
    loadingStop?: () => void;
  };
  data?: {
    getItem?: (key: string) => string | null;
    setItem?: (key: string, value: string) => void;
    removeItem?: (key: string) => void;
  };
}

interface YandexPayments {
  purchase?: (opts: { id: string }) => Promise<{ purchaseToken?: string }>;
  getPurchases?: () => Promise<Array<{ productID?: string }>>;
}

interface YandexPlayer {
  getData?: (keys?: string[]) => Promise<Record<string, unknown>>;
  setData?: (data: Record<string, unknown>, flush?: boolean) => Promise<void>;
}

interface YandexGamesSDK {
  adv?: {
    showRewardedVideo?: (opts: {
      callbacks?: {
        onOpen?: () => void;
        onRewarded?: () => void;
        onClose?: () => void;
        onError?: (err: unknown) => void;
      };
    }) => void;
    showFullscreenAdv?: (opts: {
      callbacks?: {
        onOpen?: () => void;
        onClose?: (wasShown?: boolean) => void;
        onError?: (err: unknown) => void;
      };
    }) => void;
  };
  getPlayer?: (opts?: { scopes?: boolean }) => Promise<YandexPlayer>;
  getPayments?: (opts?: { signed?: boolean }) => Promise<YandexPayments>;
  getLeaderboards?: () => Promise<{
    setLeaderboardScore?: (name: string, score: number, extraData?: string) => Promise<void>;
  }>;
  features?: {
    LoadingAPI?: { ready?: () => void };
    GameplayAPI?: { start?: () => void; stop?: () => void };
  };
  environment?: {
    i18n?: { lang?: string };
  };
}

interface PokiSDK {
  init?: () => Promise<void>;
  gameLoadingFinished?: () => void;
  gameplayStart?: () => void;
  gameplayStop?: () => void;
  commercialBreak?: (onStart?: () => void) => Promise<void>;
  rewardedBreak?: (onStart?: () => void) => Promise<boolean>;
}

export interface Y8Config {
  appId: string;
  /** Omit for an ad-free Y8 build. Obtain both IDs from Y8's SDK Initialization page. */
  gameId?: string;
}

/** The signed-in Y8 player (https://docs.y8.com/sdk/authentication/); display data only, never proof of identity. */
export interface Y8User {
  pid: string;
  nickname: string;
}

/**
 * `awarded`: newly unlocked; `owned`: the player already had it; `guest`: nobody is signed in; `unavailable`: no Y8
 * accounts or no achievement with that title (new ones take up to 2 h to appear); `failed`: any other SDK error.
 */
export type Y8AwardResult = 'awarded' | 'owned' | 'guest' | 'unavailable' | 'failed';

interface Y8Achievement {
  achievement: string;
  achievementkey: string;
  player?: unknown;
}

interface Y8SDK {
  init: (app: { appId: string; autoLogin: boolean }, ads?: { gameId: string }) => void | Promise<void>;
  login?: () => unknown;
  onAuth?: (callback: (user: Y8User | null) => void) => unknown;
  getUser?: () => Y8User | null;
  getAchievements?: () => Promise<Y8Achievement[]>;
  awardAchievement?: (award: {
    achievement: string; achievementKey: string; overwrite: false; allowDuplicates: false;
  }) => Promise<unknown>;
  saveLeaderboardScore?: (score: { table: string; points: number; allowDuplicates: false; highest: boolean }) => Promise<unknown>;
  showLeaderboard?: (opts: { table: string; highest: boolean }) => Promise<unknown>;
  showAd?: (opts: {
    type: 'next' | 'reward';
    name: string;
    beforeAd: () => void;
    afterAd: () => void;
    beforeReward: (show: () => void) => void;
    adViewed: () => void;
    adBreakDone: (info: { breakStatus: string }) => void;
  }) => Promise<unknown>;
}

interface GamePixAdResult {
  success?: boolean;
  message?: string;
}

/** GamePix SDK v3 (https://partners.gamepix.com/sdk/doc/javascript), loaded with `GamePixConfig.lifecycle = 'manual'`. */
interface GamePixSDK {
  lang?: () => string;
  lifecycle?: {
    loading?: (percentage: number) => unknown;
    loaded?: () => Promise<unknown>;
    gameStart?: () => unknown;
  };
  events?: { on?: (event: 'pause' | 'resume', callback: () => void) => unknown };
  ads?: {
    interstitial?: () => Promise<GamePixAdResult>;
    reward?: () => Promise<GamePixAdResult>;
  };
  happyMoment?: (type?: string) => void;
}

/** GameDistribution HTML5 SDK (https://github.com/GameDistribution/GD-HTML5), configured through `GD_OPTIONS`. */
interface GameDistributionSDK {
  showAd?: (type?: 'interstitial' | 'rewarded') => Promise<unknown>;
}

/** GameMonetize HTML5 SDK (https://github.com/MonetizeGame/GameMonetize.com-SDK), configured through `SDK_OPTIONS`. */
interface GameMonetizeSDK {
  showBanner?: () => unknown;
}

interface PlaygamaEvents {
  on?: (event: string, callback: (value: unknown) => void) => unknown;
}

/** Playgama Bridge storage; `get` answers one value per key, `null` for a missing key. */
interface PlaygamaStorage {
  get?: (keys: string[], tryParseJson?: boolean) => Promise<unknown>;
  set?: (key: string | string[], value: string | string[]) => Promise<unknown>;
  delete?: (key: string) => Promise<unknown>;
}

/**
 * Playgama Bridge v2 (https://wiki.playgama.com/playgama/bridge-sdk/api.md), the first synchronous script of the page.
 * Too-early or unsupported ads still report `loading` then `failed`, synchronously inside the show call.
 */
interface PlaygamaBridgeSDK {
  initialize?: () => Promise<unknown>;
  setGameLoadingProgress?: (percent: number) => void;
  platform?: PlaygamaEvents & {
    language?: string;
    isAudioEnabled?: boolean;
    isPaused?: boolean;
    isExternalLinksAllowed?: boolean;
    sendMessage?: (message: string, options?: PortalLevel) => unknown;
  };
  advertisement?: PlaygamaEvents & {
    isInterstitialSupported?: boolean;
    isRewardedSupported?: boolean;
    showInterstitial?: (placement?: string | null) => void;
    showRewarded?: (placement?: string | null) => void;
  };
  storage?: PlaygamaStorage;
  analytics?: { send?: (event: string, data?: Record<string, unknown>) => unknown };
  payments?: PlaygamaPayments;
}

/**
 * Playgama Bridge payments (https://wiki.playgama.com/playgama/bridge-sdk/api/payments.md). Product ids come from the
 * config's `payments` list; prices live in each platform's console. Unsupported on y8, gamesnacks, youtube, lagged, poki.
 */
interface PlaygamaPayments {
  isSupported?: boolean;
  purchase?: (id: string) => Promise<unknown>;
  getPurchases?: () => Promise<Array<{ id?: string }>>;
  getCatalog?: () => Promise<Array<{ id?: string; price?: string }>>;
}

/**
 * The level a Playgama lifecycle message refers to (Bridge's optional `world` and `level`), e.g. a city and a day.
 * Bridge records each `level_*` message with it in its own analytics.
 */
export interface PortalLevel {
  world?: string;
  level?: string;
}

/** An `onEvent` payload of the GameDistribution and GameMonetize SDKs (`SDK_GAME_PAUSE`, `SDK_GAME_START`, ...). */
export interface NetworkSdkEvent {
  name?: string;
  message?: string;
}

declare global {
  interface Window {
    __PORTAL_TARGET__?: PortalTarget;
    __APP_VERSION__?: string;
    CrazyGames?: { SDK?: CrazyGamesSDK };
    YaGames?: { init?: () => Promise<YandexGamesSDK> };
    PokiSDK?: PokiSDK;
    y8?: { sdk: () => Y8SDK; emitReadyEvent: () => void };
    __Y8_CONFIG__?: Y8Config;
    GamePix?: GamePixSDK;
    gdsdk?: GameDistributionSDK;
    sdk?: GameMonetizeSDK;
    bridge?: PlaygamaBridgeSDK;
    /** Set by the bridge; the `onEvent` that web-game-pack writes into `GD_OPTIONS` / `SDK_OPTIONS` forwards to it. */
    __PORTAL_SDK_EVENT__?: (event: NetworkSdkEvent) => void;
    /** Events the network SDK sent before the bridge attached, in order. */
    __PORTAL_SDK_EVENTS__?: NetworkSdkEvent[];
  }
}

export function detectLangFromCode(raw: string | null | undefined): KitLang {
  const lc = (raw || '').toLowerCase();
  if (lc.startsWith('zh')) return 'zh';
  if (lc.startsWith('ru') || lc.startsWith('uk') || lc.startsWith('be')) return 'ru';
  if (lc.startsWith('es')) return 'es';
  if (lc.startsWith('pt')) return 'pt';
  return 'en';
}

/** Shortest GamePix ad call that can have shown an ad; the live Player answers a no-fill in about 1.5 s. */
const GAMEPIX_MIN_AD_MS = 4000;

/** Playgama's qualification sandbox: Bridge still reports payments, but purchases are disabled there (rule 2.4, #20). */
const PLAYGAMA_SANDBOX_HOST = /^sb-[^.]+\.games\.playgama\.net$/i;

const memoryStore = new Map<string, string>();
const memorySession = new Map<string, string>();
/** Set once Playgama storage loaded on `win`: Playgama allows saves only through Bridge storage, never localStorage. */
let hostStorage: { storage: PlaygamaStorage; win: unknown } | null = null;
/** Late sessions on `win`: with a host, merged but not yet stored there; without one, the session being played (#31). */
let lateSessions: { sessions: LateSessions; win: unknown } | null = null;

function host(): PlaygamaStorage | null {
  return hostStorage && hostStorage.win === globalThis.window ? hostStorage.storage : null;
}

function late(): LateSessions | null {
  return lateSessions && lateSessions.win === globalThis.window ? lateSessions.sessions : null;
}

/** The late session that keeps `key` while the player's own save has not loaded. */
function lateKeeper(key: string): LateSessions | null {
  const sessions = late();
  return !host() && sessions?.has(key) ? sessions : null;
}

function remember(values: SaveValues): void {
  for (const [key, value] of Object.entries(values)) {
    if (value === null) memoryStore.delete(key);
    else memoryStore.set(key, value);
  }
}

function writeHost(call: Promise<unknown> | undefined): void {
  void Promise.resolve(call).catch(() => undefined);
}

interface PlaygamaSave {
  values: SaveValues;
  /** The last late session these values contain. */
  lateId: string | null;
}

export type SaveOutcome = 'saved' | 'session' | 'failed';

function readStored(key: string): string | null {
  try {
    const cg = typeof window !== 'undefined' ? window.CrazyGames?.SDK?.data : undefined;
    const v = cg?.getItem?.(key);
    if (v !== null && v !== undefined) return v;
  } catch {
    // fall through
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const v = localStorage.getItem(key);
      if (v !== null) return v;
    }
  } catch {
    // iframe privacy mode blocked localStorage
  }
  return null;
}

async function saveToHost(pg: PlaygamaStorage, values: SaveValues): Promise<SaveOutcome> {
  try {
    if (!pg.set) return 'session';
    const sessions = late();
    // Until a merged save is stored, every write carries all of it and its id: a part without the id would be merged again.
    const all: SaveValues = sessions?.lastId
      ? { ...values, ...Object.fromEntries(sessions.keys.map((key) => [key, memoryStore.get(key) ?? null])), [LATE_ID_KEY]: sessions.lastId }
      : values;
    const kept = Object.entries(all).filter((entry): entry is [string, string] => entry[1] !== null);
    if (kept.length === 1) await pg.set(...kept[0]!);
    else if (kept.length > 1) await pg.set(kept.map(([key]) => key), kept.map(([, value]) => value));
    for (const key of Object.keys(all)) if (all[key] === null) writeHost(pg.delete?.(key));
    if (sessions && sessions === late()) {
      sessions.clear();
      lateSessions = null;
    }
    return 'saved';
  } catch {
    return 'session';
  }
}

/** Safe storage wrapper with in-memory fallback for cookie-blocked portal iframes. */
export const safeStorage = {
  get(key: string): string | null {
    if (!host() && !lateKeeper(key)) {
      const stored = readStored(key);
      if (stored !== null) return stored;
    }
    return memoryStore.get(key) ?? null;
  },

  /** Await the result for an outcome on every portal, including asynchronous Bridge storage. */
  set(key: string, value: string): SaveOutcome | Promise<SaveOutcome> {
    memoryStore.set(key, value);
    const pg = host();
    if (pg) return saveToHost(pg, { [key]: value });
    const keeper = lateKeeper(key);
    if (keeper) return keeper.record(key, value);
    try {
      window.CrazyGames?.SDK?.data?.setItem?.(key, value);
    } catch {
      // ignore
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
      }
    } catch {
      // ignore
    }

    // Read in the same order as get(): an older cloud value can mask a successful local write.
    const stored = readStored(key);
    if (stored === null) return 'session';
    return stored === value ? 'saved' : 'failed';
  },

  remove(key: string): void {
    memoryStore.delete(key);
    const pg = host();
    if (pg) {
      writeHost(pg.delete?.(key));
      return;
    }
    const keeper = lateKeeper(key);
    if (keeper) {
      keeper.record(key, null);
      return;
    }
    try {
      window.CrazyGames?.SDK?.data?.removeItem?.(key);
    } catch {
      // ignore
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
    } catch {
      // ignore
    }
  },

  getSession(key: string): string | null {
    if (host()) return memorySession.get(key) ?? null;
    try {
      if (typeof sessionStorage !== 'undefined') {
        const v = sessionStorage.getItem(key);
        if (v !== null) return v;
      }
    } catch {
      // ignore
    }
    return memorySession.get(key) ?? null;
  },

  setSession(key: string, value: string): void {
    memorySession.set(key, value);
    if (host()) return;
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(key, value);
      }
    } catch {
      // ignore
    }
  },
};

export interface PortalHooks<TIap extends string = string> {
  /**
   * Pause gameplay, timers and all audio while `true`; resume (respecting the player's mute setting) on `false`.
   * Called around ads, and on GamePix also for its Player's own `pause` / `resume` events (overlays, tab switches).
   */
  onAdPause: (active: boolean) => void;
  onCloudSaveLoaded?: (rawJson: string) => void;
  onIapRestored?: (ids: TIap[]) => void;
  /**
   * Called once when a portal SDK attaches after `init()` already resolved standalone (Y8, Playgama). Re-check
   * `hasLiveAds()` / `supportsAds()` here to show ad buttons that were hidden at boot.
   */
  onLateSdkReady?: (provider: PortalProvider) => void;
  /**
   * Playgama only: the platform turned game audio off (`false`) or back on. Mute while `false`, on top of the player's
   * own setting; called at once from `setHooks` when audio is already off.
   */
  onHostAudio?: (enabled: boolean) => void;
  /**
   * The player owns remove-ads (restored at boot, by a late Bridge or just bought): hide the buy button and any banners.
   * Called once per page; called at once from `setHooks` when already owned.
   */
  onAdsRemoved?: () => void;
}

export interface PortalBridgeOptions<TIap extends string = string, TLang extends string = KitLang> {
  /**
   * Minimum milliseconds between midgame breaks on portals whose SDK does not pace ads itself (Playhop, GamePix;
   * default 185_000ms, never below 180_000ms). Ignored on Poki and CrazyGames: their SDKs pace ads, so the game asks at every natural
   * break, and Poki forbids client-side ad timers.
   */
  midgameCooldownMs?: number;
  /** Cloud save key stored in Yandex Games player data. */
  cloudSaveKey?: string;
  /** Optional Yandex Games leaderboard technical name. */
  leaderboardName?: string;
  /** Valid IAP product IDs recognized when restoring Playhop purchases. */
  validIapIds?: readonly TIap[];
  /** Default target when `window.__PORTAL_TARGET__` is unset (default: `'itch'`). */
  defaultTarget?: PortalTarget;
  /** If true, standalone/dev builds without live ad SDK grant rewarded ads immediately (default: false). */
  standaloneInstantReward?: boolean;
  /** Ad SDK init timeout in ms (default: 6000). */
  initTimeoutMs?: number;
  /**
   * How long `init()` waits for a Y8 SDK that has not loaded or initialised yet before it resolves standalone so the
   * game can boot (default: 5000, never above `initTimeoutMs`). The bridge still attaches when `y8sdk.ready` arrives
   * later and then calls `onLateSdkReady`.
   */
  sdkLoadTimeoutMs?: number;
  /** Ad playback timeout in ms so stuck SDK callbacks never soft-lock audio/UI (default: 35000). */
  adTimeoutMs?: number;
  /** Optional analytics instance to auto-track ad & midgame funnel events. */
  analytics?: PlatformAnalytics;
  /** Overrides the Y8 config injected by web-game-pack. */
  y8?: Y8Config;
  /**
   * Y8 accounts for achievements and leaderboards (default: false): initialises Y8 with `autoLogin: true` and enables
   * `y8Login()`, `onY8Auth()`, `y8AwardAchievements()`, `y8SaveScore()` and `y8ShowLeaderboard()`. Guests never see a
   * prompt; the game shows its own optional Y8 login button only while `y8AccountsAvailable()`.
   */
  y8Accounts?: boolean;
  /**
   * Playgama: every `safeStorage` key the game reads. `init()` loads them in one Bridge `storage.get` before the game
   * boots; from then on `safeStorage` reads memory and writes only to Bridge storage.
   */
  storageKeys?: readonly string[];
  /**
   * Playgama: adds a session that began before the player's save loaded to that save (#31). Without it such a session
   * is saved to localStorage and lost for signed-in players. Also called during `init()` for a session of an earlier
   * visit. If it throws, nothing is merged and the session is kept for the next visit.
   */
  mergeLateSave?: MergeLateSave;
  /**
   * Playgama: id of the permanent "remove ads" product in the `payments` list of `playgama-bridge-config.json`
   * (default: `'remove_ads'`). Its price is set in each platform's console.
   */
  removeAdsProductId?: string;
  /**
   * Maps the portal's raw language code (Playgama `platform.language`, GamePix `lang()`, Playhop `i18n.lang`) to the
   * language `init()` returns, or `null` to leave it to the game (default: `detectLangFromCode`). Called only with a
   * non-empty code; a mapper that throws makes `init()` return `null` and reports to `trackError`.
   */
  detectLang?: (raw: string) => TLang | null;
}

async function waitForSdk(target: PortalTarget, timeoutMs: number): Promise<number> {
  let remaining = timeoutMs;
  const startedAt = Date.now();
  let waited = 0;
  const available = () =>
    target === 'crazygames' ? Boolean(window.CrazyGames?.SDK) :
    target === 'poki' ? Boolean(window.PokiSDK) :
    target === 'gamepix' ? Boolean(window.GamePix) :
    target === 'gamedistribution' ? Boolean(window.gdsdk?.showAd) :
    target === 'gamemonetize' ? Boolean(window.sdk?.showBanner) :
    target === 'playgama' ? Boolean(window.bridge?.initialize) : Boolean(window.YaGames?.init);
  while (!available() && remaining > 0) {
    const delay = Math.min(25, remaining);
    await new Promise<void>((resolve) => setTimeout(resolve, delay));
    waited += delay;
    remaining = Math.max(0, timeoutMs - Math.max(waited, Date.now() - startedAt));
  }
  return remaining;
}

/**
 * Portal pages (Playgama) keep keyboard focus on their own page, so a desktop player's first keys never reach the
 * game frame (#14). A framed game takes focus once it is ready; a top-level page is left alone.
 */
function focusEmbeddedGame(): void {
  try {
    if (typeof window !== 'undefined' && window.top !== window.self) window.focus();
  } catch {
    // ignore
  }
}

/** The splash `web-game-pack` puts in GamePix builds while their SDK loads (#22). */
function removeBootSplash(): void {
  try {
    document.getElementById('kit-boot-splash')?.remove();
  } catch {
    // ignore
  }
}

function withTimeout<T>(promise: Promise<T>, fallback: T, ms: number): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise.then(
      (v) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(v);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      },
    );
  });
}

export class PortalBridge<TIap extends string = string, TLang extends string = KitLang> {
  public provider: PortalProvider = 'standalone';
  public sdkReady = false;
  public adInProgress = false;
  private initialized = false;
  private readySent = false;
  private gameplayActive = false;
  private lastMidgameAt = 0;
  private lastCloudPushAt = 0;
  private cgSdk: CrazyGamesSDK | null = null;
  private yaSdk: YandexGamesSDK | null = null;
  private yaPlayer: YandexPlayer | null = null;
  private yaPayments: YandexPayments | null = null;
  private pokiSdk: PokiSDK | null = null;
  private y8Sdk: Y8SDK | null = null;
  private y8AdsEnabled = false;
  private y8User: Y8User | null = null;
  private readonly y8AuthListeners = new Set<(user: Y8User | null) => void>();
  private gpSdk: GamePixSDK | null = null;
  private gpPauseSeen = false;
  private gpLoaded: Promise<unknown> | undefined;
  private gdSdk: GameDistributionSDK | null = null;
  private gmSdk: GameMonetizeSDK | null = null;
  private netPauseSeen = false;
  private netRewardSeen = false;
  private netAdDone: (() => void) | null = null;
  private pgSdk: PlaygamaBridgeSDK | null = null;
  /** A Playgama level is open: `level_started` was sent and no `level_completed` / `level_failed` since. */
  private pgLevelOpen = false;
  private pgLevel: PortalLevel = {};
  private pgAdListener: ((kind: 'interstitial' | 'rewarded', state: string) => void) | null = null;
  private pgRestore: Promise<boolean> = Promise.resolve(false);
  private adsOwned = false;
  private purchaseInFlight = false;
  private hostPaused = false;
  /** False while Playgama has turned the game's audio off. */
  public hostAudioEnabled = true;
  private adPaused = false;
  private sdkPaused = false;
  private sdkPauseWatchdog?: ReturnType<typeof setTimeout>;
  private paused = false;
  private hooks: PortalHooks<TIap> | null = null;
  private readonly midgameCooldownMs: number;
  private readonly cloudSaveKey: string;
  private readonly leaderboardName: string;
  private readonly validIapIds: ReadonlySet<string>;
  private readonly defaultTarget: PortalTarget;
  private readonly standaloneInstantReward: boolean;
  private readonly initTimeoutMs: number;
  private readonly sdkLoadTimeoutMs: number;
  private readonly adTimeoutMs: number;
  private readonly analytics?: PlatformAnalytics;
  private readonly y8Config?: Y8Config;
  private readonly y8Accounts: boolean;
  private readonly storageKeys: readonly string[];
  private readonly mergeLateSave?: MergeLateSave;
  private readonly removeAdsProductId: string;
  private readonly customLang?: (raw: string) => TLang | null;

  constructor(opts: PortalBridgeOptions<TIap, TLang> = {}) {
    this.midgameCooldownMs = Math.max(180_000, opts.midgameCooldownMs ?? 185_000);
    this.cloudSaveKey = opts.cloudSaveKey ?? 'game_save';
    this.leaderboardName = opts.leaderboardName ?? 'score';
    this.validIapIds = new Set(opts.validIapIds ?? []);
    this.defaultTarget = opts.defaultTarget ?? 'itch';
    this.standaloneInstantReward = opts.standaloneInstantReward ?? false;
    this.initTimeoutMs = opts.initTimeoutMs ?? 6_000;
    this.sdkLoadTimeoutMs = opts.sdkLoadTimeoutMs ?? 5_000;
    this.adTimeoutMs = opts.adTimeoutMs ?? 35_000;
    this.analytics = opts.analytics;
    this.y8Config = opts.y8;
    this.y8Accounts = opts.y8Accounts ?? false;
    this.storageKeys = opts.storageKeys ?? [];
    this.mergeLateSave = opts.mergeLateSave;
    this.customLang = opts.detectLang;
    this.removeAdsProductId = opts.removeAdsProductId ?? 'remove_ads';
  }

  /** Replacing the hooks while the game is paused (a GameMonetize splash at boot, an ad) reports the pause again. */
  setHooks(hooks: PortalHooks<TIap>): void {
    this.hooks = hooks;
    if (this.paused) hooks.onAdPause(true);
    if (!this.hostAudioEnabled) hooks.onHostAudio?.(false);
    if (this.adsOwned) hooks.onAdsRemoved?.();
  }

  /** Defaults unannotated production builds to `defaultTarget` (`'itch'`). */
  getTarget(): PortalTarget {
    if (typeof window !== 'undefined' && window.__PORTAL_TARGET__) {
      return window.__PORTAL_TARGET__;
    }
    return this.defaultTarget;
  }

  /**
   * Poki, CrazyGames, Y8, GameDistribution, GameMonetize and Playgama pace midgame ads in their SDKs; a client-side cooldown would
   * only drop ad opportunities. GamePix asks the game not to show ads too often, so the bridge applies
   * `midgameCooldownMs` there.
   */
  pacesAdsItself(): boolean {
    return this.provider === 'poki' || this.provider === 'crazygames' || this.provider === 'y8' ||
      this.provider === 'gamedistribution' || this.provider === 'gamemonetize' || this.provider === 'playgama';
  }

  hasLiveAds(): boolean {
    return this.provider === 'crazygames' || this.provider === 'playhop' || this.provider === 'poki' ||
      this.provider === 'gamepix' || this.provider === 'gamedistribution' || this.provider === 'gamemonetize' ||
      this.provider === 'playgama' || (this.provider === 'y8' && this.y8AdsEnabled);
  }

  /** True when built for an ad portal, or when a live ad SDK is active. */
  supportsAds(): boolean {
    const t = this.getTarget();
    return this.hasLiveAds() || t === 'crazygames' || t === 'playhop' || t === 'poki' || t === 'gamepix' || t === 'dev' ||
      t === 'gamedistribution' || t === 'gamemonetize' || t === 'playgama' ||
      (t === 'y8' && Boolean((this.y8Config ?? (typeof window === 'undefined' ? undefined : window.__Y8_CONFIG__))?.gameId));
  }

  /** True when built for an ad portal whose SDK failed to load (e.g. adblocker). */
  isAdBlocked(): boolean {
    const t = this.getTarget();
    return this.supportsAds() && t !== 'dev' && !this.hasLiveAds();
  }

  /** False only where the portal says it has no rewarded ads (Playgama `isRewardedSupported`): hide rewarded buttons. */
  supportsRewardedAds(): boolean {
    return this.provider !== 'playgama' || this.pgSdk?.advertisement?.isRewardedSupported === true;
  }

  /** Native IAP is strictly limited to Playhop / explicit dev preview. */
  supportsIap(): boolean {
    return this.provider === 'playhop' || this.getTarget() === 'playhop' || this.getTarget() === 'dev';
  }

  /** Bridge payments on a host that supports them (`payments.isSupported`), else null. */
  private pgPayments(): PlaygamaPayments | null {
    const payments = this.provider === 'playgama' ? this.pgSdk?.payments : undefined;
    return payments?.isSupported === true ? payments : null;
  }

  /** `pgPayments()` where the host also sells: null on Playgama's qualification sandbox. Restoring ownership skips this. */
  private pgSales(): PlaygamaPayments | null {
    const payments = this.pgPayments();
    return payments && !PLAYGAMA_SANDBOX_HOST.test(window.location?.hostname ?? '') ? payments : null;
  }

  /**
   * True where the player can buy remove-ads: a live Playgama Bridge whose host supports payments, except Playgama's
   * qualification sandbox (`sb-<id>.games.playgama.net`), where purchases are disabled. Show the buy button only while
   * this is true and `adsRemoved()` is false; elsewhere there is no button.
   */
  supportsRemoveAds(): boolean {
    return Boolean(this.pgSales()?.purchase);
  }

  /** True once the player owns remove-ads on this platform: `requestMidgameAd()` then never shows an ad; rewarded ads stay. */
  adsRemoved(): boolean {
    return this.adsOwned;
  }

  private grantRemoveAds(): void {
    if (this.adsOwned) return;
    this.adsOwned = true;
    this.hooks?.onAdsRemoved?.();
  }

  /**
   * Reads ownership from Bridge `getPurchases()`; `init()` and a late Bridge already call it on every launch. Never
   * revokes within the page; a failed read leaves the state as it was. Resolves `adsRemoved()`.
   */
  async restoreRemoveAds(): Promise<boolean> {
    const payments = this.pgPayments();
    if (!payments?.getPurchases) return this.adsOwned;
    try {
      const purchases = await payments.getPurchases();
      if (Array.isArray(purchases) && purchases.some((p) => p?.id === this.removeAdsProductId)) this.grantRemoveAds();
    } catch (error) {
      this.analytics?.trackError('runtime', `Playgama getPurchases failed: ${String(error)}`, 'portal');
    }
    return this.adsOwned;
  }

  /**
   * Starts the remove-ads purchase; call it only from the player's tap on the buy button. Resolves `adsRemoved()`: true
   * once bought (and `onAdsRemoved` fired). A cancel or failure changes nothing, except that a product the player already
   * owns (bought in another session) is restored. A second tap while the purchase is open is ignored.
   */
  async buyRemoveAds(): Promise<boolean> {
    const payments = this.pgSales();
    if (this.adsOwned || this.purchaseInFlight || !payments?.purchase) return this.adsOwned;
    this.purchaseInFlight = true;
    try {
      // No timeout: the player may take minutes in the store's dialog, and a timed-out purchase could still charge.
      await payments.purchase(this.removeAdsProductId);
      this.grantRemoveAds();
    } catch {
      await withTimeout(this.restoreRemoveAds(), false, this.initTimeoutMs);
    } finally {
      this.purchaseInFlight = false;
    }
    return this.adsOwned;
  }

  /**
   * The platform's localized remove-ads price from Bridge `getCatalog()` (e.g. `'$1.99'`), or null where payments are
   * unsupported (or the qualification sandbox), the catalog lacks the product or does not answer within `initTimeoutMs`.
   */
  async removeAdsPrice(): Promise<string | null> {
    const payments = this.pgSales();
    if (!payments?.getCatalog) return null;
    const catalog = await withTimeout(Promise.resolve().then(() => payments.getCatalog!()), [], this.initTimeoutMs);
    const item = Array.isArray(catalog) ? catalog.find((entry) => entry?.id === this.removeAdsProductId) : undefined;
    return typeof item?.price === 'string' && item.price ? item.price : null;
  }

  /**
   * Game Jolt, itch and GameMonetize allow outbound links; Y8, GamePix, GameDistribution and other ad portals do not.
   * Playgama decides per host (`isExternalLinksAllowed`).
   */
  supportsExternalLinks(): boolean {
    if (this.provider === 'playgama') return this.pgSdk?.platform?.isExternalLinksAllowed === true;
    if (this.provider === 'gamemonetize') return true;
    if (this.provider !== 'standalone') return false;
    const t = this.getTarget();
    return t === 'itch' || t === 'dev' || t === 'gamejolt' || t === 'gamemonetize';
  }

  async init(): Promise<TLang | null> {
    if (this.initialized || typeof window === 'undefined') return null;
    this.initialized = true;
    let detectedLang: TLang | null = null;

    try {
      const target = this.getTarget();
      let timeoutMs = this.initTimeoutMs;
      if (target === 'y8') {
        const config = this.y8Config ?? window.__Y8_CONFIG__;
        if (!config?.appId) throw new Error('Y8 requires an appId from its SDK Initialization page');
        const loadTimeoutMs = Math.min(this.sdkLoadTimeoutMs, timeoutMs);
        const attached = this.attachY8(config);
        const result = await withTimeout<boolean | 'late'>(attached, 'late', loadTimeoutMs);
        if (result === 'late') {
          this.analytics?.trackError('runtime', `Y8 SDK not ready after ${loadTimeoutMs}ms; started standalone`, 'portal');
          void attached.then((ok) => {
            if (ok) this.hooks?.onLateSdkReady?.(this.provider);
          });
        }
        return null;
      }
      if (target === 'crazygames' || target === 'poki' || target === 'playhop' || target === 'gamepix' ||
        target === 'gamedistribution' || target === 'gamemonetize' || target === 'playgama') {
        timeoutMs = await waitForSdk(target, timeoutMs);
      }
      if (target === 'playgama') {
        if (window.bridge?.initialize) detectedLang = await this.attachPlaygama(window.bridge, timeoutMs);
      } else if (target === 'gamedistribution' || target === 'gamemonetize') {
        // Both SDKs expose a global as soon as their script runs and queue ad calls until they are ready.
        this.gdSdk = target === 'gamedistribution' && window.gdsdk?.showAd ? window.gdsdk : null;
        this.gmSdk = target === 'gamemonetize' && window.sdk?.showBanner ? window.sdk : null;
        if (this.gdSdk || this.gmSdk) {
          this.provider = target;
          this.sdkReady = true;
        }
        this.attachNetworkEvents();
      } else if (window.YaGames?.init) {
        this.yaSdk = await withTimeout<YandexGamesSDK | null>(window.YaGames.init(), null, timeoutMs);
        if (this.yaSdk) {
          this.provider = 'playhop';
          this.sdkReady = true;
          const rawLang = this.yaSdk.environment?.i18n?.lang;
          if (rawLang) detectedLang = this.portalLang(rawLang);

          try {
            this.yaPlayer = (await this.yaSdk.getPlayer?.({ scopes: false })) ?? null;
            const data = await this.yaPlayer?.getData?.([this.cloudSaveKey]);
            const cloudVal = data?.[this.cloudSaveKey];
            if (typeof cloudVal === 'string') {
              this.hooks?.onCloudSaveLoaded?.(cloudVal);
            }
          } catch {
            // guest mode
          }

          try {
            this.yaPayments = (await this.yaSdk.getPayments?.({ signed: false })) ?? null;
            const purchases = (await this.yaPayments?.getPurchases?.()) ?? [];
            const restored: TIap[] = [];
            for (const p of purchases) {
              if (p.productID && (this.validIapIds.size === 0 || this.validIapIds.has(p.productID))) {
                restored.push(p.productID as TIap);
              }
            }
            if (restored.length > 0) this.hooks?.onIapRestored?.(restored);
          } catch {
            // payments unavailable
          }
        }
      } else if (window.CrazyGames?.SDK) {
        this.cgSdk = window.CrazyGames.SDK;
        await withTimeout(Promise.resolve(this.cgSdk.init?.()), undefined, timeoutMs);
        this.provider = 'crazygames';
        this.sdkReady = true;
        this.cgSdk.game?.loadingStart?.();
      } else if (window.PokiSDK) {
        this.pokiSdk = window.PokiSDK;
        await withTimeout(Promise.resolve(this.pokiSdk.init?.()), undefined, timeoutMs);
        this.provider = 'poki';
        this.sdkReady = true;
      } else if (window.GamePix) {
        const gp = window.GamePix;
        // GamePix may send pause or resume twice in a row (SDK and Player); setPaused only reports changes.
        gp.events?.on?.('pause', () => {
          this.gpPauseSeen = true;
          this.setPaused(true);
        });
        gp.events?.on?.('resume', () => this.setPaused(false));
        this.gpSdk = gp;
        this.provider = 'gamepix';
        this.sdkReady = true;
        detectedLang = this.gamePixLang(gp);
      }
    } catch (error) {
      this.analytics?.trackError('runtime', `Portal SDK initialization: ${String(error)}`, 'portal');
      this.provider = 'standalone';
      this.sdkReady = false;
    }
    // Bridge missing, failed or without storage; attachPlaygama covers the slow ones.
    if (this.getTarget() === 'playgama') this.startLateSession();

    return detectedLang;
  }

  /**
   * Initializes Playgama Bridge before the game boots, then loads `storageKeys` in one call. Bridge storage replaces
   * localStorage only after that load succeeded, so a failed load never overwrites the player's cloud save.
   * A Bridge slower than `timeoutMs` boots the game standalone and attaches when `initialize()` resolves: ads, pause,
   * audio and lifecycle messages then reach it. The save follows only with `mergeLateSave`; without it the session
   * keeps localStorage (no storage swap mid-session).
   */
  private async attachPlaygama(pg: PlaygamaBridgeSDK, timeoutMs: number): Promise<TLang | null> {
    const started = Date.now();
    const clock = performance.now();
    const initialized = Promise.resolve(pg.initialize!()).then(() => true, () => false);
    const ready = await withTimeout<boolean | 'late'>(initialized, 'late', timeoutMs);
    if (!ready) throw new Error('Playgama Bridge initialization failed');
    if (ready === 'late') {
      this.analytics?.trackError('runtime', `Playgama Bridge not ready after ${timeoutMs}ms; started standalone`, 'portal');
      this.startLateSession();
      void initialized.then((ok) => {
        if (ok) this.attachLatePlaygama(pg, clock);
      });
      return null;
    }
    this.bindPlaygama(pg, clock, false);
    if (this.storageKeys.length > 0 && pg.storage?.get) {
      const remaining = Math.max(0, timeoutMs - (Date.now() - started));
      const answer = this.readPlaygamaSave(pg);
      const save = await withTimeout<PlaygamaSave | null | 'late'>(answer, 'late', remaining);
      if (save && save !== 'late') {
        this.usePlaygamaSave(pg, save, false);
      } else {
        this.analytics?.trackError('runtime', 'Playgama storage did not load; saving to localStorage', 'portal');
        this.startLateSession();
        if (save === 'late' && this.mergeLateSave) void answer.then((late) => this.usePlaygamaSave(pg, late, true));
      }
    }
    // Owned remove-ads is known before the first screen when Bridge answers in time; later answers still apply.
    await withTimeout(this.pgRestore, false, Math.max(0, timeoutMs - (Date.now() - started)));
    return this.portalLang(pg.platform?.language);
  }

  /** The player's save, or null when Bridge fails to read it: nothing may be written over it then. */
  private async readPlaygamaSave(pg: PlaygamaBridgeSDK): Promise<PlaygamaSave | null> {
    const keys = this.mergeLateSave ? [...this.storageKeys, LATE_ID_KEY] : [...this.storageKeys];
    try {
      const answer = await pg.storage!.get!(keys, false);
      if (!Array.isArray(answer)) return null;
      const text = answer.map((value) => (value === null || value === undefined || typeof value === 'string' ? value ?? null : JSON.stringify(value)));
      return {
        values: Object.fromEntries(this.storageKeys.map((key, i) => [key, text[i] ?? null])),
        lateId: text[this.storageKeys.length] ?? null,
      };
    } catch {
      return null;
    }
  }

  /** Keeps this session's saves apart until the player's own save has loaded (#31). */
  private startLateSession(): void {
    if (!this.mergeLateSave || this.storageKeys.length === 0 || host() || late()) return;
    const sessions = new LateSessions(this.storageKeys, this.mergeLateSave);
    remember(sessions.start);
    lateSessions = { sessions, win: window };
  }

  /** Switches `safeStorage` to Bridge storage, first adding late sessions the player's save does not contain. */
  private usePlaygamaSave(pg: PlaygamaBridgeSDK, save: PlaygamaSave | null, running: boolean): void {
    const sessions = running ? late() : this.mergeLateSave ? new LateSessions(this.storageKeys, this.mergeLateSave) : null;
    if (!save || (running && !sessions)) return;
    let values = save.values;
    let merged = false;
    try {
      if (sessions) {
        values = sessions.addTo(save.values, save.lateId, running);
        merged = true;
      }
    } catch (error) {
      this.analytics?.trackError('runtime', `Playgama late save not merged: ${String(error)}`, 'portal');
      if (running) return;
    }
    remember(values);
    hostStorage = { storage: pg.storage!, win: window };
    lateSessions = null;
    if (!sessions || !merged) return;
    if (sessions.lastId === save.lateId) {
      sessions.clear();
    } else if (sessions.lastId) {
      sessions.markSent();
      lateSessions = { sessions, win: window };
    }
    const changed = Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== save.values[key]));
    if (late() || Object.keys(changed).length > 0) void saveToHost(pg.storage!, changed);
  }

  /** Catches a late Bridge up on what the game already reported: `game_ready` and an open level. */
  private attachLatePlaygama(pg: PlaygamaBridgeSDK, clock: number): void {
    this.bindPlaygama(pg, clock, true);
    if (this.readySent) this.playgamaMessage('game_ready', false);
    if (this.pgLevelOpen) {
      this.playgamaMessage('level_started');
      if (!this.gameplayActive) this.playgamaMessage('level_paused');
    }
    this.hooks?.onLateSdkReady?.(this.provider);
    if (this.mergeLateSave && this.storageKeys.length > 0 && pg.storage?.get) {
      void this.readPlaygamaSave(pg).then((save) => this.usePlaygamaSave(pg, save, true));
    }
  }

  private bindPlaygama(pg: PlaygamaBridgeSDK, clock: number, late: boolean): void {
    this.pgSdk = pg;
    this.provider = 'playgama';
    this.sdkReady = true;
    const platform = pg.platform;
    platform?.on?.('pause_state_changed', (paused) => this.setHostPaused(paused === true));
    platform?.on?.('audio_state_changed', (enabled) => this.setHostAudio(enabled !== false));
    pg.advertisement?.on?.('interstitial_state_changed', (state) => this.pgAdListener?.('interstitial', String(state)));
    pg.advertisement?.on?.('rewarded_state_changed', (state) => this.pgAdListener?.('rewarded', String(state)));
    if (platform?.isPaused === true) this.setHostPaused(true);
    if (platform?.isAudioEnabled === false) this.setHostAudio(false);
    this.pgRestore = this.restoreRemoveAds();
    // How often Bridge init passes the ceiling (web-game-kit#13); telemetry never blocks the game.
    try {
      const ms = Math.round(performance.now() - clock);
      void Promise.resolve(pg.analytics?.send?.('bridge_init', { ms, late })).catch(() => undefined);
    } catch {
      // ignore
    }
  }

  private setHostPaused(active: boolean): void {
    this.hostPaused = active;
    this.applyPause();
  }

  private setHostAudio(enabled: boolean): void {
    if (this.hostAudioEnabled === enabled) return;
    this.hostAudioEnabled = enabled;
    this.hooks?.onHostAudio?.(enabled);
  }

  /**
   * Resolves true once Y8 is attached. Keeps listening for `y8sdk.ready` after `init()` stopped waiting, so a slow
   * SDK still attaches later; its own `init()` call is bounded by `initTimeoutMs` from the ready event.
   */
  private async attachY8(config: Y8Config): Promise<boolean> {
    try {
      const sdk = await new Promise<Y8SDK>((resolve, reject) => {
        const onReady = () => {
          try {
            resolve(window.y8!.sdk());
          } catch (error) {
            reject(error);
          }
        };
        window.addEventListener('y8sdk.ready', onReady, { once: true });
        window.y8?.emitReadyEvent();
      });
      const ready = await withTimeout(
        Promise.resolve(sdk.init(
          { appId: config.appId, autoLogin: this.y8Accounts },
          config.gameId ? { gameId: config.gameId } : undefined,
        )).then(() => true),
        false,
        this.initTimeoutMs,
      );
      if (!ready) throw new Error('Y8 SDK initialization failed or timed out');
      this.y8Sdk = sdk;
      this.provider = 'y8';
      this.sdkReady = true;
      this.y8AdsEnabled = Boolean(config.gameId && sdk.showAd);
      if (this.y8Accounts) this.watchY8Auth(sdk);
      return true;
    } catch (error) {
      this.analytics?.trackError('runtime', `Portal SDK initialization: ${String(error)}`, 'portal');
      return false;
    }
  }

  private watchY8Auth(sdk: Y8SDK): void {
    try {
      sdk.onAuth?.((user) => this.setY8User(user));
      this.setY8User(sdk.getUser?.() ?? null);
    } catch (error) {
      this.trackY8Error('auth', error);
    }
  }

  private setY8User(user: Y8User | null | undefined): void {
    const next = user?.pid ? user : null;
    if (next?.pid === this.y8User?.pid) return;
    this.y8User = next;
    for (const listener of this.y8AuthListeners) listener(next);
  }

  private trackY8Error(what: string, error: unknown): void {
    this.analytics?.trackError('runtime', `Y8 ${what} failed: ${String((error as { message?: unknown } | null)?.message ?? error)}`, 'portal');
  }

  /** True on Y8 with `y8Accounts` on and an SDK that signs players in: show the optional Y8 login button only then. */
  y8AccountsAvailable(): boolean {
    return this.y8Accounts && Boolean(this.y8Sdk?.login);
  }

  /** The signed-in Y8 player, or null for guests and on every other portal. */
  y8Player(): Y8User | null {
    return this.y8User;
  }

  /**
   * Opens Y8 sign-in. Call it first thing in the click handler: away from y8.com Y8 signs in through a popup, which
   * browsers allow only while the click is fresh. Returns false when Y8 accounts are unavailable.
   */
  y8Login(): boolean {
    if (!this.y8AccountsAvailable()) return false;
    try {
      this.y8Sdk!.login!();
      return true;
    } catch (error) {
      this.trackY8Error('login', error);
      return false;
    }
  }

  /** Calls `listener` on every Y8 sign-in and sign-out (`null`), and at once when a player is already signed in. Returns an unsubscribe function. */
  onY8Auth(listener: (user: Y8User | null) => void): () => void {
    this.y8AuthListeners.add(listener);
    if (this.y8User) listener(this.y8User);
    return () => {
      this.y8AuthListeners.delete(listener);
    };
  }

  /**
   * Unlocks Y8 achievements by their English titles in the Y8 Developer Portal (keys are looked up, never hardcoded).
   * Call it after the in-game unlock and again with every unlocked title on sign-in; owned ones are skipped.
   */
  async y8AwardAchievements(titles: readonly string[]): Promise<Record<string, Y8AwardResult>> {
    const all = (result: Y8AwardResult) => Object.fromEntries(titles.map((title) => [title, result]));
    const sdk = this.y8AccountsAvailable() ? this.y8Sdk! : null;
    if (!sdk?.getAchievements || !sdk.awardAchievement) return all('unavailable');
    if (!this.y8User || titles.length === 0) return all('guest');
    let list: Y8Achievement[];
    try {
      list = await sdk.getAchievements();
    } catch (error) {
      this.trackY8Error('achievements', error);
      return all('failed');
    }
    const results: Record<string, Y8AwardResult> = {};
    for (const title of titles) {
      const entry = list.find((item) => item.achievement === title);
      if (!entry || entry.player != null) {
        results[title] = entry ? 'owned' : 'unavailable';
        continue;
      }
      try {
        await sdk.awardAchievement({ achievement: title, achievementKey: entry.achievementkey, overwrite: false, allowDuplicates: false });
        results[title] = 'awarded';
      } catch (error) {
        // 505: the player already has it (https://docs.y8.com/sdk/achievements/).
        results[title] = Number((error as { code?: unknown } | null)?.code) === 505 ? 'owned' : 'failed';
        if (results[title] === 'failed') this.trackY8Error('award', error);
      }
    }
    return results;
  }

  /** Saves a signed-in player's score (Y8 keeps the best per player); `highest: false` when lower is better. */
  async y8SaveScore(table: string, points: number, highest = true): Promise<boolean> {
    const sdk = this.y8AccountsAvailable() ? this.y8Sdk! : null;
    const rounded = Math.round(points);
    if (!sdk?.saveLeaderboardScore || !this.y8User || !(rounded > 0)) return false;
    try {
      await sdk.saveLeaderboardScore({ table, points: rounded, allowDuplicates: false, highest });
      return true;
    } catch (error) {
      this.trackY8Error('score', error);
      return false;
    }
  }

  /** Opens Y8's leaderboard overlay (guests may view it); resolves true once the player closes it. */
  async y8ShowLeaderboard(table: string, highest = true): Promise<boolean> {
    const sdk = this.y8AccountsAvailable() ? this.y8Sdk! : null;
    if (!sdk?.showLeaderboard) return false;
    try {
      await sdk.showLeaderboard({ table, highest });
      return true;
    } catch (error) {
      this.trackY8Error('leaderboard', error);
      return false;
    }
  }

  /**
   * GamePix defaults `lang()` to `'en'` when its Player has no choice, and offers languages the kit lacks, so only a
   * kit language other than English overrides the game's own (browser) language detection.
   */
  private gamePixLang(gp: GamePixSDK): TLang | null {
    try {
      const lang = this.portalLang(gp.lang?.());
      return lang === 'en' ? null : lang;
    } catch {
      return null;
    }
  }

  /** The game's `detectLang` mapping of a raw portal code, else `detectLangFromCode` (which maps a missing code to `'en'`). */
  private portalLang(raw: string | null | undefined): TLang | null {
    if (!this.customLang) return detectLangFromCode(raw) as TLang;
    if (!raw) return null;
    try {
      return this.customLang(raw);
    } catch (error) {
      this.analytics?.trackError('runtime', `detectLang(${JSON.stringify(raw)}): ${String(error)}`, 'portal');
      return null;
    }
  }

  private setPaused(active: boolean): void {
    this.adPaused = active;
    this.applyPause();
  }

  /** The game stays paused while the bridge runs an ad flow, a network SDK asked for a pause or Playgama paused it. */
  private applyPause(): void {
    const active = this.adPaused || this.sdkPaused || this.hostPaused;
    if (this.paused === active) return;
    this.paused = active;
    this.hooks?.onAdPause(active);
  }

  /**
   * Takes over the `onEvent` relay that web-game-pack writes into `GD_OPTIONS` / `SDK_OPTIONS`, replaying what the SDK
   * sent before the bridge attached (GameMonetize can pause for its splash at boot). Listens even when the SDK is
   * missing, so a late SDK still pauses and resumes the game.
   */
  private attachNetworkEvents(): void {
    const queued = window.__PORTAL_SDK_EVENTS__ ?? [];
    window.__PORTAL_SDK_EVENTS__ = [];
    window.__PORTAL_SDK_EVENT__ = (event) => this.onNetworkEvent(event);
    for (const event of queued) this.onNetworkEvent(event);
  }

  private onNetworkEvent(event: NetworkSdkEvent): void {
    switch (event?.name) {
      case 'SDK_GAME_PAUSE':
        this.netPauseSeen = true;
        this.setSdkPaused(true);
        break;
      case 'SDK_GAME_START':
        this.setSdkPaused(false);
        this.netAdDone?.();
        break;
      case 'SDK_REWARDED_WATCH_COMPLETE':
        this.netRewardSeen = true;
        break;
      case 'SDK_ERROR':
        this.analytics?.trackError('runtime', `${this.getTarget()} SDK error: ${String(event.message ?? '')}`, 'portal');
        break;
    }
  }

  /**
   * GameMonetize answers a too-soon request with SDK_GAME_START and then pauses again for a second ad system that may
   * never resume (measured headless, 2026-12-13): a pause the SDK does not end within `adTimeoutMs` is released.
   */
  private setSdkPaused(active: boolean): void {
    clearTimeout(this.sdkPauseWatchdog);
    this.sdkPaused = active;
    if (active) {
      this.sdkPauseWatchdog = setTimeout(() => {
        this.analytics?.trackError('runtime', `${this.getTarget()} SDK kept the game paused ${this.adTimeoutMs}ms; resumed`, 'portal');
        this.setSdkPaused(false);
      }, this.adTimeoutMs);
    }
    this.applyPause();
  }

  /**
   * Reports boot progress (0-100) to portals that draw their own loading bar (GamePix). Call it while assets load,
   * before `signalReady()`; it is ignored elsewhere and afterwards.
   */
  setLoadingProgress(percent: number): void {
    if (this.readySent || !Number.isFinite(percent)) return;
    try {
      const clamped = Math.round(Math.min(100, Math.max(0, percent)));
      this.gpSdk?.lifecycle?.loading?.(clamped);
      this.pgSdk?.setGameLoadingProgress?.(clamped);
    } catch {
      // ignore
    }
  }

  signalReady(): void {
    if (this.readySent) return;
    this.readySent = true;
    removeBootSplash();
    try {
      this.cgSdk?.game?.loadingStop?.();
      this.yaSdk?.features?.LoadingAPI?.ready?.();
      this.pokiSdk?.gameLoadingFinished?.();
      this.playgamaMessage('game_ready', false);
      // GamePix serves ads only after its loaded() handshake settles, so ad requests wait for it.
      if (this.gpSdk?.lifecycle?.loaded) this.gpLoaded = Promise.resolve(this.gpSdk.lifecycle.loaded()).catch(() => undefined);
    } catch {
      // ignore
    }
    focusEmbeddedGame();
  }

  setGameplayActive(active: boolean): void {
    if (this.gameplayActive === active) return;
    this.gameplayActive = active;
    try {
      if (active) {
        this.cgSdk?.game?.gameplayStart?.();
        this.yaSdk?.features?.GameplayAPI?.start?.();
        this.pokiSdk?.gameplayStart?.();
        this.gpSdk?.lifecycle?.gameStart?.();
        this.playgamaMessage(this.pgLevelOpen ? 'level_resumed' : 'level_started');
        this.pgLevelOpen = true;
      } else {
        this.cgSdk?.game?.gameplayStop?.();
        this.yaSdk?.features?.GameplayAPI?.stop?.();
        this.pokiSdk?.gameplayStop?.();
        if (this.pgLevelOpen) this.playgamaMessage('level_paused');
      }
    } catch {
      // ignore
    }
  }

  /**
   * Names the current level (e.g. `{ world: 'city-1', level: '3' }`) for the Playgama lifecycle messages that follow;
   * set it before gameplay starts on that level.
   */
  setLevel(level: PortalLevel): void {
    this.pgLevel = { ...level };
  }

  /**
   * The player finished the current level; `next` names the one after it. The next `gameplayStart()` sends Playgama
   * `level_started` again.
   */
  levelCompleted(next?: PortalLevel): void {
    this.endLevel('level_completed', next);
  }

  /** The player lost the current level; as `levelCompleted()`. */
  levelFailed(next?: PortalLevel): void {
    this.endLevel('level_failed', next);
  }

  private endLevel(message: 'level_completed' | 'level_failed', next?: PortalLevel): void {
    if (!this.pgLevelOpen) return;
    this.pgLevelOpen = false;
    this.playgamaMessage(message);
    if (next) this.setLevel(next);
    // A level that ends during play starts the next one at once.
    if (this.gameplayActive) {
      this.playgamaMessage('level_started');
      this.pgLevelOpen = true;
    }
  }

  /** Bridge answers off-portal or unsupported messages with a rejected promise; they never reach the game. */
  private playgamaMessage(message: string, withLevel = true): void {
    if (!this.pgSdk?.platform?.sendMessage) return;
    try {
      const options = withLevel ? { ...this.pgLevel } : undefined;
      void Promise.resolve(this.pgSdk.platform.sendMessage(message, options)).catch(() => undefined);
    } catch {
      // ignore
    }
  }

  gameplayStart(): void {
    this.setGameplayActive(true);
  }

  gameplayStop(): void {
    this.setGameplayActive(false);
  }

  happytime(): void {
    try {
      this.cgSdk?.game?.happytime?.();
      this.gpSdk?.happyMoment?.();
    } catch {
      // ignore
    }
  }

  async requestRewardedAd(placement: string): Promise<RewardedAdResult> {
    if (this.adInProgress) return { rewarded: false, reason: 'busy' };
    this.analytics?.trackAd(placement, 'start');

    if (this.provider === 'y8') {
      const result = await this.requestY8Ad('reward', placement);
      this.analytics?.trackAd(placement, result.rewarded ? 'complete' : 'error');
      return result;
    }

    if (this.provider === 'standalone') {
      if (this.getTarget() === 'dev' || (this.standaloneInstantReward && !this.isAdBlocked())) {
        this.analytics?.trackAd(placement, 'complete');
        return { rewarded: true, reason: 'completed' };
      }
      const reason = this.isAdBlocked() ? 'blocked' : 'unavailable';
      this.analytics?.trackAd(placement, reason === 'blocked' ? 'blocked' : 'error');
      return { rewarded: false, reason };
    }

    this.adInProgress = true;
    const wasPlaying = this.gameplayActive;
    if (wasPlaying) this.setGameplayActive(false);
    this.setPaused(true);

    const finish = (res: RewardedAdResult, missingApi = false): RewardedAdResult => {
      this.adInProgress = false;
      this.setPaused(false);
      if (wasPlaying) this.setGameplayActive(true);
      const stage = res.rewarded ? 'complete' : res.reason === 'cancelled' ? 'skip' :
        res.reason === 'unavailable' && !missingApi ? 'nofill' : 'error';
      this.analytics?.trackAd(placement, stage);
      return res;
    };

    try {
      if (this.provider === 'playhop' && this.yaSdk?.adv?.showRewardedVideo) {
        const res = await withTimeout<RewardedAdResult>(
          new Promise<RewardedAdResult>((resolve) => {
            let rewarded = false;
            this.yaSdk!.adv!.showRewardedVideo!({
              callbacks: {
                onRewarded: () => {
                  rewarded = true;
                },
                onClose: () => resolve({ rewarded, reason: rewarded ? 'completed' : 'cancelled' }),
                onError: () => resolve({ rewarded: false, reason: 'error' }),
              },
            });
          }),
          { rewarded: false, reason: 'error' },
          this.adTimeoutMs,
        );
        return finish(res);
      }

      if (this.provider === 'crazygames' && this.cgSdk?.ad?.requestAd) {
        const res = await withTimeout<RewardedAdResult>(
          new Promise<RewardedAdResult>((resolve) => {
            this.cgSdk!.ad!.requestAd('rewarded', {
              adFinished: () => resolve({ rewarded: true, reason: 'completed' }),
              adError: () => resolve({ rewarded: false, reason: 'error' }),
            });
          }),
          { rewarded: false, reason: 'error' },
          this.adTimeoutMs,
        );
        return finish(res);
      }

      if (this.provider === 'poki' && this.pokiSdk?.rewardedBreak) {
        const ok = await withTimeout(this.pokiSdk.rewardedBreak(), false, this.adTimeoutMs);
        return finish({ rewarded: Boolean(ok), reason: ok ? 'completed' : 'cancelled' });
      }

      if (this.provider === 'gamepix' && this.gpSdk?.ads?.reward) {
        const res = await withTimeout(this.gamePixAd('reward'), { success: false, message: 'timeout', shown: false }, this.adTimeoutMs);
        // SDK v3 answers both a closed ad and a no-fill with a plain `success: false`; only the Player's pause tells
        // that an ad appeared. A message means the request itself failed.
        return finish(res.success === true ? { rewarded: true, reason: 'completed' } :
          { rewarded: false, reason: res.message ? 'error' : res.shown ? 'cancelled' : 'unavailable' });
      }

      if (this.provider === 'playgama' && this.supportsRewardedAds()) {
        const res = await withTimeout(this.playgamaAd('rewarded'), null, this.adTimeoutMs);
        if (!res) return finish({ rewarded: false, reason: 'error' });
        return finish(res.rewarded ? { rewarded: true, reason: 'completed' } :
          { rewarded: false, reason: res.shown ? 'cancelled' : 'unavailable' });
      }

      if (this.provider === 'gamedistribution' || this.provider === 'gamemonetize') {
        const res = await withTimeout(this.networkAd('rewarded'), null, this.adTimeoutMs);
        if (!res) return finish({ rewarded: false, reason: 'error' });
        // GameDistribution rewards only on SDK_REWARDED_WATCH_COMPLETE in a flow that resolved. GameMonetize has no
        // rewarded format, so there a rewarded ad is an interstitial that actually appeared.
        const rewarded = this.provider === 'gamedistribution' ? res.ok && res.rewardSeen : res.shown;
        return finish(rewarded ? { rewarded: true, reason: 'completed' } :
          { rewarded: false, reason: res.shown ? 'cancelled' : 'unavailable' });
      }
    } catch {
      return finish({ rewarded: false, reason: 'error' });
    }

    return finish({ rewarded: false, reason: 'unavailable' }, true);
  }

  /** Asks the portal for an interstitial at a natural break. Resolves true only when the portal reports that an ad played. */
  async requestMidgameAd(opts?: { noAds?: boolean; nowMs?: number }): Promise<boolean> {
    if (opts?.noAds || this.adsOwned || this.adInProgress || this.provider === 'standalone' || !this.sdkReady) {
      this.analytics?.trackMidgame(false);
      return false;
    }
    if (this.provider === 'y8') {
      const result = await this.requestY8Ad('next', 'midgame');
      const shown = result.reason === 'completed' || result.reason === 'cancelled';
      this.analytics?.trackMidgame(shown);
      return shown;
    }
    const now = opts?.nowMs ?? Date.now();
    if (!this.pacesAdsItself() && this.lastMidgameAt > 0 && now - this.lastMidgameAt < this.midgameCooldownMs) {
      this.analytics?.trackMidgame(false);
      return false;
    }

    this.adInProgress = true;
    const wasPlaying = this.gameplayActive;
    if (wasPlaying) this.setGameplayActive(false);
    this.setPaused(true);

    let shown = false;
    let paced = false;
    try {
      if (this.provider === 'playhop' && this.yaSdk?.adv?.showFullscreenAdv) {
        shown = await withTimeout(
          new Promise<boolean>((resolve) => {
            this.yaSdk!.adv!.showFullscreenAdv!({
              callbacks: {
                onClose: (wasShown) => resolve(wasShown !== false),
                onError: () => resolve(false),
              },
            });
          }),
          false,
          this.adTimeoutMs,
        );
      } else if (this.provider === 'crazygames' && this.cgSdk?.ad?.requestAd) {
        shown = await withTimeout(
          new Promise<boolean>((resolve) => {
            this.cgSdk!.ad!.requestAd('midgame', {
              adFinished: () => resolve(true),
              adError: () => resolve(false),
            });
          }),
          false,
          this.adTimeoutMs,
        );
      } else if (this.provider === 'poki' && this.pokiSdk?.commercialBreak) {
        // The break settles whether or not Poki played an ad (and may reject); only onStart says one started.
        let started = false;
        await withTimeout(
          this.pokiSdk.commercialBreak(() => {
            started = true;
          }),
          undefined,
          this.adTimeoutMs,
        );
        shown = started;
      } else if (this.provider === 'gamepix' && this.gpSdk?.ads?.interstitial) {
        const res = await withTimeout(this.gamePixAd('interstitial'), { success: false, shown: false }, this.adTimeoutMs);
        // A completed flow without the Player's pause showed no ad; it still starts the cooldown, to stay polite.
        paced = res.success === true;
        shown = paced && res.shown;
      } else if (this.provider === 'gamedistribution' || this.provider === 'gamemonetize') {
        const res = await withTimeout(this.networkAd('interstitial'), null, this.adTimeoutMs);
        shown = Boolean(res?.shown);
      } else if (this.provider === 'playgama' && this.pgSdk?.advertisement?.isInterstitialSupported) {
        const res = await withTimeout(this.playgamaAd('interstitial'), null, this.adTimeoutMs);
        shown = Boolean(res?.shown);
      }
    } catch {
      shown = false;
    } finally {
      if (shown || paced) this.lastMidgameAt = opts?.nowMs ?? Date.now();
      this.adInProgress = false;
      this.setPaused(false);
      if (wasPlaying) this.setGameplayActive(true);
      this.analytics?.trackMidgame(shown);
    }
    return shown;
  }

  /**
   * Runs one GamePix ad. The SDK sends `pause` and `resume` around every call, filled or not, so `shown` needs the pause
   * and a call that lasted at least GAMEPIX_MIN_AD_MS: a no-fill resolves after about 1.5 s (live Player, 2026-12-10).
   */
  private async gamePixAd(kind: 'reward' | 'interstitial'): Promise<GamePixAdResult & { shown: boolean }> {
    await this.gpLoaded;
    this.gpPauseSeen = false;
    const started = performance.now();
    const res = (await this.gpSdk!.ads![kind]!()) ?? { success: false };
    return { ...res, shown: this.gpPauseSeen && performance.now() - started >= GAMEPIX_MIN_AD_MS };
  }

  /**
   * Runs one GameDistribution or GameMonetize ad. An ad appeared only when the SDK sent SDK_GAME_PAUSE during the call.
   * GameDistribution's `showAd()` settles when the flow ends (it rejects when no ad plays); GameMonetize's `showBanner()`
   * answers only through events and always ends with SDK_GAME_START, also when it skips an ad requested too soon.
   */
  private networkAd(kind: 'interstitial' | 'rewarded'): Promise<{ ok: boolean; shown: boolean; rewardSeen: boolean }> {
    this.netPauseSeen = false;
    this.netRewardSeen = false;
    const result = (ok: boolean) => ({ ok, shown: this.netPauseSeen, rewardSeen: this.netRewardSeen });
    if (this.gdSdk) {
      const call = kind === 'rewarded' ? this.gdSdk.showAd!('rewarded') : this.gdSdk.showAd!();
      return Promise.resolve(call).then(() => result(true), () => result(false));
    }
    return new Promise((resolve) => {
      this.netAdDone = () => {
        this.netAdDone = null;
        resolve(result(true));
      };
      this.gmSdk!.showBanner!();
    });
  }

  /**
   * Runs one Playgama ad through its state events: `opened` means an ad appeared, `rewarded` grants the reward, and
   * `closed` or `failed` ends the flow (Bridge answers a too-early or unsupported request with `failed` at once).
   */
  private playgamaAd(kind: 'interstitial' | 'rewarded'): Promise<{ shown: boolean; rewarded: boolean }> {
    return new Promise((resolve) => {
      let shown = false;
      let rewarded = false;
      const done = () => {
        this.pgAdListener = null;
        resolve({ shown, rewarded });
      };
      this.pgAdListener = (eventKind, state) => {
        if (eventKind !== kind) return;
        if (state === 'opened') shown = true;
        else if (state === 'rewarded') rewarded = true;
        else if (state === 'closed' || state === 'failed') done();
      };
      const ads = this.pgSdk!.advertisement!;
      try {
        if (kind === 'rewarded') ads.showRewarded!();
        else ads.showInterstitial!();
      } catch {
        done();
      }
    });
  }

  private async requestY8Ad(type: 'next' | 'reward', name: string): Promise<RewardedAdResult> {
    if (!this.y8AdsEnabled || !this.y8Sdk?.showAd) return { rewarded: false, reason: 'unavailable' };
    this.adInProgress = true;
    const wasPlaying = this.gameplayActive;
    let active = true;
    let paused = false;
    let viewed = false;
    const resume = () => {
      if (!paused) return;
      paused = false;
      this.hooks?.onAdPause(false);
      if (wasPlaying) this.setGameplayActive(true);
    };
    try {
      return await withTimeout<RewardedAdResult>(new Promise((resolve) => {
        void Promise.resolve().then(() => this.y8Sdk!.showAd!({
          type, name,
          beforeAd: () => {
            if (!active) return;
            paused = true;
            if (wasPlaying) this.setGameplayActive(false);
            this.hooks?.onAdPause(true);
          },
          afterAd: resume,
          beforeReward: (show) => { if (active) show(); },
          adViewed: () => { if (active) viewed = true; },
          adBreakDone: ({ breakStatus }) => resolve({
            rewarded: type === 'reward' && viewed && breakStatus === 'viewed',
            reason: breakStatus === 'viewed' ? 'completed' :
              breakStatus === 'dismissed' ? 'cancelled' :
              breakStatus === 'noAdPreloaded' || breakStatus === 'frequencyCapped' ? 'unavailable' : 'error',
          }),
        })).catch((error: unknown) => {
          this.analytics?.trackError('runtime', `Y8 ad failed: ${String(error)}`, 'portal');
          resolve({ rewarded: false, reason: 'error' });
        });
      }), { rewarded: false, reason: 'error' }, this.adTimeoutMs);
    } finally {
      active = false;
      resume();
      this.adInProgress = false;
    }
  }

  async purchaseIap(productId: TIap): Promise<boolean> {
    if (!this.supportsIap()) return false;
    if (this.provider === 'standalone' && this.getTarget() === 'dev') return true;
    if (this.provider === 'playhop' && this.yaPayments?.purchase) {
      try {
        await this.yaPayments.purchase({ id: productId });
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  saveCloud(rawJson: string, immediate = false): void {
    if (this.provider !== 'playhop' || !this.yaPlayer?.setData) return;
    const now = Date.now();
    if (!immediate && now - this.lastCloudPushAt < 20_000) return;
    this.lastCloudPushAt = now;
    try {
      void this.yaPlayer.setData({ [this.cloudSaveKey]: rawJson }, immediate)?.catch?.(() => {});
    } catch {
      // ignore
    }
  }

  submitLeaderboardScore(score: number): void {
    if (this.provider !== 'playhop' || !this.yaSdk?.getLeaderboards) return;
    const clean = Math.max(0, Math.floor(score));
    if (!Number.isFinite(clean) || clean <= 0) return;
    void this.yaSdk
      .getLeaderboards()
      .then((lb) => lb.setLeaderboardScore?.(this.leaderboardName, clean))
      .catch(() => {});
  }
}

export function createPortalBridge<TIap extends string = string, TLang extends string = KitLang>(
  opts?: PortalBridgeOptions<TIap, TLang>,
): PortalBridge<TIap, TLang> {
  return new PortalBridge<TIap, TLang>(opts);
}
