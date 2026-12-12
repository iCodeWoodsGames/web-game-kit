import type { PlatformAnalytics } from './analytics.js';

export type PortalProvider = 'crazygames' | 'playhop' | 'poki' | 'y8' | 'gamepix' | '4399' | 'standalone';
export type PortalTarget = 'crazygames' | 'playhop' | 'poki' | 'y8' | 'gamepix' | '4399' | 'gamejolt' | 'itch' | 'dev';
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

interface Y8SDK {
  init: (app: { appId: string; autoLogin: false }, ads?: { gameId: string }) => void | Promise<void>;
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

/**
 * 4399 open platform H5 API (https://open.4399.cn/docs/h5mini/api/rewardad.md). Its loader defines `window.h5api` with
 * stubs at once and fills in the ad calls when its own script arrives, so they are looked up at call time.
 */
interface H5Api4399 {
  playAd?: (callback: (status: { code: number; message?: string }) => void) => void;
  playInterstitialAd?: () => void;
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
    h5api?: H5Api4399;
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

const memoryStore = new Map<string, string>();
const memorySession = new Map<string, string>();

/** Safe storage wrapper with in-memory fallback for cookie-blocked portal iframes. */
export const safeStorage = {
  get(key: string): string | null {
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
    return memoryStore.get(key) ?? null;
  },

  set(key: string, value: string): void {
    memoryStore.set(key, value);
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
  },

  remove(key: string): void {
    memoryStore.delete(key);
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
   * Called once when a portal SDK attaches after `init()` already resolved standalone (Y8 only today). Re-check
   * `hasLiveAds()` / `supportsAds()` here to show ad buttons that were hidden at boot.
   */
  onLateSdkReady?: (provider: PortalProvider) => void;
}

export interface PortalBridgeOptions<TIap extends string = string> {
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
  /** Overrides the Y8 config injected by web-game-pack. Automatic account login is always disabled. */
  y8?: Y8Config;
}

async function waitForSdk(target: PortalTarget, timeoutMs: number): Promise<number> {
  let remaining = timeoutMs;
  const startedAt = Date.now();
  let waited = 0;
  const available = () =>
    target === 'crazygames' ? Boolean(window.CrazyGames?.SDK) :
    target === 'poki' ? Boolean(window.PokiSDK) :
    target === 'gamepix' ? Boolean(window.GamePix) : Boolean(window.YaGames?.init);
  while (!available() && remaining > 0) {
    const delay = Math.min(25, remaining);
    await new Promise<void>((resolve) => setTimeout(resolve, delay));
    waited += delay;
    remaining = Math.max(0, timeoutMs - Math.max(waited, Date.now() - startedAt));
  }
  return remaining;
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

export class PortalBridge<TIap extends string = string> {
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
  private gpSdk: GamePixSDK | null = null;
  private gpPauseSeen = false;
  private gpLoaded: Promise<unknown> | undefined;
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

  constructor(opts: PortalBridgeOptions<TIap> = {}) {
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
  }

  setHooks(hooks: PortalHooks<TIap>): void {
    this.hooks = hooks;
  }

  /** Defaults unannotated production builds to `defaultTarget` (`'itch'`). */
  getTarget(): PortalTarget {
    if (typeof window !== 'undefined' && window.__PORTAL_TARGET__) {
      return window.__PORTAL_TARGET__;
    }
    return this.defaultTarget;
  }

  /**
   * Poki, CrazyGames and Y8 pace midgame ads in their SDKs; a client-side cooldown would only drop ad opportunities.
   * GamePix asks the game not to show ads too often, so the bridge applies `midgameCooldownMs` there.
   */
  pacesAdsItself(): boolean {
    return this.provider === 'poki' || this.provider === 'crazygames' || this.provider === 'y8';
  }

  hasLiveAds(): boolean {
    return this.provider === 'crazygames' || this.provider === 'playhop' || this.provider === 'poki' ||
      this.provider === 'gamepix' ||
      (this.provider === '4399' && typeof window.h5api?.playAd === 'function') ||
      (this.provider === 'y8' && this.y8AdsEnabled);
  }

  /** True when built for an ad portal, or when a live ad SDK is active. */
  supportsAds(): boolean {
    const t = this.getTarget();
    return this.hasLiveAds() || t === 'crazygames' || t === 'playhop' || t === 'poki' || t === 'gamepix' || t === '4399' ||
      t === 'dev' ||
      (t === 'y8' && Boolean((this.y8Config ?? (typeof window === 'undefined' ? undefined : window.__Y8_CONFIG__))?.gameId));
  }

  /** True when built for an ad portal whose SDK failed to load (e.g. adblocker). */
  isAdBlocked(): boolean {
    const t = this.getTarget();
    return this.supportsAds() && t !== 'dev' && !this.hasLiveAds();
  }

  /** Native IAP is strictly limited to Playhop / explicit dev preview. */
  supportsIap(): boolean {
    return this.provider === 'playhop' || this.getTarget() === 'playhop' || this.getTarget() === 'dev';
  }

  /** Game Jolt and itch allow outbound links; Y8, GamePix and other ad portals do not. */
  supportsExternalLinks(): boolean {
    if (this.provider !== 'standalone') return false;
    const t = this.getTarget();
    return t === 'itch' || t === 'dev' || t === 'gamejolt';
  }

  async init(): Promise<KitLang | null> {
    if (this.initialized || typeof window === 'undefined') return null;
    this.initialized = true;
    let detectedLang: KitLang | null = null;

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
      if (target === '4399') {
        // The h5api loader runs before the game (no wait); ads stay unavailable until 4399 opens them for the game.
        if (!window.h5api) return null;
        this.provider = '4399';
        this.sdkReady = true;
        return null;
      }
      if (target === 'crazygames' || target === 'poki' || target === 'playhop' || target === 'gamepix') {
        timeoutMs = await waitForSdk(target, timeoutMs);
      }
      if (window.YaGames?.init) {
        this.yaSdk = await withTimeout<YandexGamesSDK | null>(window.YaGames.init(), null, timeoutMs);
        if (this.yaSdk) {
          this.provider = 'playhop';
          this.sdkReady = true;
          const rawLang = this.yaSdk.environment?.i18n?.lang;
          if (rawLang) detectedLang = detectLangFromCode(rawLang);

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

    return detectedLang;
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
          { appId: config.appId, autoLogin: false },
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
      return true;
    } catch (error) {
      this.analytics?.trackError('runtime', `Portal SDK initialization: ${String(error)}`, 'portal');
      return false;
    }
  }

  /**
   * GamePix defaults `lang()` to `'en'` when its Player has no choice, and offers languages the kit lacks, so only a
   * kit language other than English overrides the game's own (browser) language detection.
   */
  private gamePixLang(gp: GamePixSDK): KitLang | null {
    try {
      const lang = detectLangFromCode(gp.lang?.());
      return lang === 'en' ? null : lang;
    } catch {
      return null;
    }
  }

  private setPaused(active: boolean): void {
    if (this.paused === active) return;
    this.paused = active;
    this.hooks?.onAdPause(active);
  }

  /**
   * Reports boot progress (0-100) to portals that draw their own loading bar (GamePix). Call it while assets load,
   * before `signalReady()`; it is ignored elsewhere and afterwards.
   */
  setLoadingProgress(percent: number): void {
    if (this.readySent || !Number.isFinite(percent)) return;
    try {
      this.gpSdk?.lifecycle?.loading?.(Math.round(Math.min(100, Math.max(0, percent))));
    } catch {
      // ignore
    }
  }

  signalReady(): void {
    if (this.readySent) return;
    this.readySent = true;
    try {
      this.cgSdk?.game?.loadingStop?.();
      this.yaSdk?.features?.LoadingAPI?.ready?.();
      this.pokiSdk?.gameLoadingFinished?.();
      // GamePix serves ads only after its loaded() handshake settles, so ad requests wait for it.
      if (this.gpSdk?.lifecycle?.loaded) this.gpLoaded = Promise.resolve(this.gpSdk.lifecycle.loaded()).catch(() => undefined);
    } catch {
      // ignore
    }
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
      } else {
        this.cgSdk?.game?.gameplayStop?.();
        this.yaSdk?.features?.GameplayAPI?.stop?.();
        this.pokiSdk?.gameplayStop?.();
      }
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

      const playAd = this.provider === '4399' ? window.h5api?.playAd : undefined;
      if (playAd) {
        const res = await withTimeout<RewardedAdResult>(
          new Promise<RewardedAdResult>((resolve) => {
            let started = false;
            playAd((status) => {
              if (status.code === 10000) started = true;
              // 10001 = watched to the end; any other code (ads not opened, blocked, closed early) ends the flow.
              else resolve(status.code === 10001 ? { rewarded: true, reason: 'completed' } :
                { rewarded: false, reason: started ? 'cancelled' : 'unavailable' });
            });
          }),
          { rewarded: false, reason: 'error' },
          this.adTimeoutMs,
        );
        return finish(res);
      }
    } catch {
      return finish({ rewarded: false, reason: 'error' });
    }

    return finish({ rewarded: false, reason: 'unavailable' }, true);
  }

  /** Asks the portal for an interstitial at a natural break. Resolves true only when the portal reports that an ad played. */
  async requestMidgameAd(opts?: { noAds?: boolean; nowMs?: number }): Promise<boolean> {
    if (opts?.noAds || this.adInProgress || this.provider === 'standalone' || !this.sdkReady) {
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
      } else if (this.provider === '4399' && window.h5api?.playInterstitialAd) {
        // 4399's interstitial call reports nothing back: it only starts the cooldown and never counts as shown.
        window.h5api.playInterstitialAd();
        paced = true;
      } else if (this.provider === 'gamepix' && this.gpSdk?.ads?.interstitial) {
        const res = await withTimeout(this.gamePixAd('interstitial'), { success: false, shown: false }, this.adTimeoutMs);
        // A completed flow without the Player's pause showed no ad; it still starts the cooldown, to stay polite.
        paced = res.success === true;
        shown = paced && res.shown;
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

export function createPortalBridge<TIap extends string = string>(
  opts?: PortalBridgeOptions<TIap>,
): PortalBridge<TIap> {
  return new PortalBridge<TIap>(opts);
}
