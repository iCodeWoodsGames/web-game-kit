import type { PlatformAnalytics } from './analytics.js';

export type PortalProvider = 'crazygames' | 'playhop' | 'poki' | 'standalone';
export type PortalTarget = 'crazygames' | 'playhop' | 'poki' | 'itch' | 'dev';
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

declare global {
  interface Window {
    __PORTAL_TARGET__?: PortalTarget;
    __APP_VERSION__?: string;
    CrazyGames?: { SDK?: CrazyGamesSDK };
    YaGames?: { init?: () => Promise<YandexGamesSDK> };
    PokiSDK?: PokiSDK;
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
  onAdPause: (active: boolean) => void;
  onCloudSaveLoaded?: (rawJson: string) => void;
  onIapRestored?: (ids: TIap[]) => void;
}

export interface PortalBridgeOptions<TIap extends string = string> {
  /**
   * Minimum milliseconds between midgame breaks on portals whose SDK does not pace ads itself (default 185_000ms,
   * never below 180_000ms). Ignored on Poki and CrazyGames: their SDKs pace ads, so the game asks at every natural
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
  /** Ad playback timeout in ms so stuck SDK callbacks never soft-lock audio/UI (default: 35000). */
  adTimeoutMs?: number;
  /** Optional analytics instance to auto-track ad & midgame funnel events. */
  analytics?: PlatformAnalytics;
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
  private hooks: PortalHooks<TIap> | null = null;
  private readonly midgameCooldownMs: number;
  private readonly cloudSaveKey: string;
  private readonly leaderboardName: string;
  private readonly validIapIds: ReadonlySet<string>;
  private readonly defaultTarget: PortalTarget;
  private readonly standaloneInstantReward: boolean;
  private readonly initTimeoutMs: number;
  private readonly adTimeoutMs: number;
  private readonly analytics?: PlatformAnalytics;

  constructor(opts: PortalBridgeOptions<TIap> = {}) {
    this.midgameCooldownMs = Math.max(180_000, opts.midgameCooldownMs ?? 185_000);
    this.cloudSaveKey = opts.cloudSaveKey ?? 'game_save';
    this.leaderboardName = opts.leaderboardName ?? 'score';
    this.validIapIds = new Set(opts.validIapIds ?? []);
    this.defaultTarget = opts.defaultTarget ?? 'itch';
    this.standaloneInstantReward = opts.standaloneInstantReward ?? false;
    this.initTimeoutMs = opts.initTimeoutMs ?? 6_000;
    this.adTimeoutMs = opts.adTimeoutMs ?? 35_000;
    this.analytics = opts.analytics;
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

  /** Poki and CrazyGames pace midgame ads in their SDKs; a client-side cooldown would only drop ad opportunities. */
  pacesAdsItself(): boolean {
    return this.provider === 'poki' || this.provider === 'crazygames';
  }

  hasLiveAds(): boolean {
    return this.provider === 'crazygames' || this.provider === 'playhop' || this.provider === 'poki';
  }

  /** True when built for an ad portal, or when a live ad SDK is active. */
  supportsAds(): boolean {
    const t = this.getTarget();
    return this.hasLiveAds() || t === 'crazygames' || t === 'playhop' || t === 'poki' || t === 'dev';
  }

  /** True when built for an ad portal whose SDK failed to load (e.g. adblocker). */
  isAdBlocked(): boolean {
    const t = this.getTarget();
    return (t === 'crazygames' || t === 'playhop' || t === 'poki') && !this.hasLiveAds();
  }

  /** Native IAP is strictly limited to Playhop / explicit dev preview. */
  supportsIap(): boolean {
    return this.provider === 'playhop' || this.getTarget() === 'playhop' || this.getTarget() === 'dev';
  }

  /** Strictly disables outbound links on ad portals (Poki / CrazyGames / Playhop). */
  supportsExternalLinks(): boolean {
    if (this.provider !== 'standalone') return false;
    const t = this.getTarget();
    return t === 'itch' || t === 'dev';
  }

  async init(): Promise<KitLang | null> {
    if (this.initialized || typeof window === 'undefined') return null;
    this.initialized = true;
    let detectedLang: KitLang | null = null;

    try {
      if (window.YaGames?.init) {
        this.yaSdk = await withTimeout(window.YaGames.init(), null as unknown as YandexGamesSDK, this.initTimeoutMs);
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
        await withTimeout(Promise.resolve(this.cgSdk.init?.()), undefined, this.initTimeoutMs);
        this.provider = 'crazygames';
        this.sdkReady = true;
        this.cgSdk.game?.loadingStart?.();
      } else if (window.PokiSDK) {
        this.pokiSdk = window.PokiSDK;
        await withTimeout(Promise.resolve(this.pokiSdk.init?.()), undefined, this.initTimeoutMs);
        this.provider = 'poki';
        this.sdkReady = true;
      }
    } catch {
      this.provider = 'standalone';
      this.sdkReady = false;
    }

    return detectedLang;
  }

  signalReady(): void {
    if (this.readySent) return;
    this.readySent = true;
    try {
      this.cgSdk?.game?.loadingStop?.();
      this.yaSdk?.features?.LoadingAPI?.ready?.();
      this.pokiSdk?.gameLoadingFinished?.();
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
    } catch {
      // ignore
    }
  }

  async requestRewardedAd(placement: string): Promise<RewardedAdResult> {
    if (this.adInProgress) return { rewarded: false, reason: 'busy' };
    this.analytics?.trackAd(placement, 'start');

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
    this.hooks?.onAdPause(true);

    const finish = (res: RewardedAdResult): RewardedAdResult => {
      this.adInProgress = false;
      this.hooks?.onAdPause(false);
      if (wasPlaying) this.setGameplayActive(true);
      const stage = res.rewarded ? 'complete' : res.reason === 'cancelled' ? 'skip' : 'error';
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
    } catch {
      return finish({ rewarded: false, reason: 'error' });
    }

    return finish({ rewarded: false, reason: 'unavailable' });
  }

  /** Asks the portal for an interstitial at a natural break. Resolves true only when the portal reports that an ad played. */
  async requestMidgameAd(opts?: { noAds?: boolean; nowMs?: number }): Promise<boolean> {
    if (opts?.noAds || this.adInProgress || this.provider === 'standalone' || !this.sdkReady) {
      this.analytics?.trackMidgame(false);
      return false;
    }
    const now = opts?.nowMs ?? Date.now();
    if (!this.pacesAdsItself() && this.lastMidgameAt > 0 && now - this.lastMidgameAt < this.midgameCooldownMs) {
      this.analytics?.trackMidgame(false);
      return false;
    }

    this.adInProgress = true;
    const wasPlaying = this.gameplayActive;
    if (wasPlaying) this.setGameplayActive(false);
    this.hooks?.onAdPause(true);

    let shown = false;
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
      }
    } catch {
      shown = false;
    } finally {
      if (shown) this.lastMidgameAt = opts?.nowMs ?? Date.now();
      this.adInProgress = false;
      this.hooks?.onAdPause(false);
      if (wasPlaying) this.setGameplayActive(true);
      this.analytics?.trackMidgame(shown);
    }
    return shown;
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
