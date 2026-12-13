import type { PlatformAnalytics } from './analytics.js';
export type PortalProvider = 'crazygames' | 'playhop' | 'poki' | 'y8' | 'gamepix' | 'gamedistribution' | 'gamemonetize' | 'standalone';
export type PortalTarget = 'crazygames' | 'playhop' | 'poki' | 'y8' | 'gamepix' | 'gamedistribution' | 'gamemonetize' | 'gamejolt' | 'itch' | 'dev';
export type KitLang = 'en' | 'zh' | 'ru' | 'es' | 'pt';
export interface RewardedAdResult {
    rewarded: boolean;
    reason: 'completed' | 'cancelled' | 'error' | 'busy' | 'blocked' | 'unavailable';
}
interface CrazyGamesSDK {
    init?: () => Promise<void>;
    ad?: {
        requestAd: (type: 'midgame' | 'rewarded', callbacks?: {
            adStarted?: () => void;
            adFinished?: () => void;
            adError?: (err: unknown) => void;
        }) => void;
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
    purchase?: (opts: {
        id: string;
    }) => Promise<{
        purchaseToken?: string;
    }>;
    getPurchases?: () => Promise<Array<{
        productID?: string;
    }>>;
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
    getPlayer?: (opts?: {
        scopes?: boolean;
    }) => Promise<YandexPlayer>;
    getPayments?: (opts?: {
        signed?: boolean;
    }) => Promise<YandexPayments>;
    getLeaderboards?: () => Promise<{
        setLeaderboardScore?: (name: string, score: number, extraData?: string) => Promise<void>;
    }>;
    features?: {
        LoadingAPI?: {
            ready?: () => void;
        };
        GameplayAPI?: {
            start?: () => void;
            stop?: () => void;
        };
    };
    environment?: {
        i18n?: {
            lang?: string;
        };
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
    init: (app: {
        appId: string;
        autoLogin: false;
    }, ads?: {
        gameId: string;
    }) => void | Promise<void>;
    showAd?: (opts: {
        type: 'next' | 'reward';
        name: string;
        beforeAd: () => void;
        afterAd: () => void;
        beforeReward: (show: () => void) => void;
        adViewed: () => void;
        adBreakDone: (info: {
            breakStatus: string;
        }) => void;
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
    events?: {
        on?: (event: 'pause' | 'resume', callback: () => void) => unknown;
    };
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
/** An `onEvent` payload of the GameDistribution and GameMonetize SDKs (`SDK_GAME_PAUSE`, `SDK_GAME_START`, ...). */
export interface NetworkSdkEvent {
    name?: string;
    message?: string;
}
declare global {
    interface Window {
        __PORTAL_TARGET__?: PortalTarget;
        __APP_VERSION__?: string;
        CrazyGames?: {
            SDK?: CrazyGamesSDK;
        };
        YaGames?: {
            init?: () => Promise<YandexGamesSDK>;
        };
        PokiSDK?: PokiSDK;
        y8?: {
            sdk: () => Y8SDK;
            emitReadyEvent: () => void;
        };
        __Y8_CONFIG__?: Y8Config;
        GamePix?: GamePixSDK;
        gdsdk?: GameDistributionSDK;
        sdk?: GameMonetizeSDK;
        /** Set by the bridge; the `onEvent` that web-game-pack writes into `GD_OPTIONS` / `SDK_OPTIONS` forwards to it. */
        __PORTAL_SDK_EVENT__?: (event: NetworkSdkEvent) => void;
        /** Events the network SDK sent before the bridge attached, in order. */
        __PORTAL_SDK_EVENTS__?: NetworkSdkEvent[];
    }
}
export declare function detectLangFromCode(raw: string | null | undefined): KitLang;
/** Safe storage wrapper with in-memory fallback for cookie-blocked portal iframes. */
export declare const safeStorage: {
    get(key: string): string | null;
    set(key: string, value: string): void;
    remove(key: string): void;
    getSession(key: string): string | null;
    setSession(key: string, value: string): void;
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
export declare class PortalBridge<TIap extends string = string> {
    provider: PortalProvider;
    sdkReady: boolean;
    adInProgress: boolean;
    private initialized;
    private readySent;
    private gameplayActive;
    private lastMidgameAt;
    private lastCloudPushAt;
    private cgSdk;
    private yaSdk;
    private yaPlayer;
    private yaPayments;
    private pokiSdk;
    private y8Sdk;
    private y8AdsEnabled;
    private gpSdk;
    private gpPauseSeen;
    private gpLoaded;
    private gdSdk;
    private gmSdk;
    private netPauseSeen;
    private netRewardSeen;
    private netAdDone;
    private adPaused;
    private sdkPaused;
    private sdkPauseWatchdog?;
    private paused;
    private hooks;
    private readonly midgameCooldownMs;
    private readonly cloudSaveKey;
    private readonly leaderboardName;
    private readonly validIapIds;
    private readonly defaultTarget;
    private readonly standaloneInstantReward;
    private readonly initTimeoutMs;
    private readonly sdkLoadTimeoutMs;
    private readonly adTimeoutMs;
    private readonly analytics?;
    private readonly y8Config?;
    constructor(opts?: PortalBridgeOptions<TIap>);
    /** Replacing the hooks while the game is paused (a GameMonetize splash at boot, an ad) reports the pause again. */
    setHooks(hooks: PortalHooks<TIap>): void;
    /** Defaults unannotated production builds to `defaultTarget` (`'itch'`). */
    getTarget(): PortalTarget;
    /**
     * Poki, CrazyGames, Y8, GameDistribution and GameMonetize pace midgame ads in their SDKs; a client-side cooldown would
     * only drop ad opportunities. GamePix asks the game not to show ads too often, so the bridge applies
     * `midgameCooldownMs` there.
     */
    pacesAdsItself(): boolean;
    hasLiveAds(): boolean;
    /** True when built for an ad portal, or when a live ad SDK is active. */
    supportsAds(): boolean;
    /** True when built for an ad portal whose SDK failed to load (e.g. adblocker). */
    isAdBlocked(): boolean;
    /** Native IAP is strictly limited to Playhop / explicit dev preview. */
    supportsIap(): boolean;
    /** Game Jolt, itch and GameMonetize allow outbound links; Y8, GamePix, GameDistribution and other ad portals do not. */
    supportsExternalLinks(): boolean;
    init(): Promise<KitLang | null>;
    /**
     * Resolves true once Y8 is attached. Keeps listening for `y8sdk.ready` after `init()` stopped waiting, so a slow
     * SDK still attaches later; its own `init()` call is bounded by `initTimeoutMs` from the ready event.
     */
    private attachY8;
    /**
     * GamePix defaults `lang()` to `'en'` when its Player has no choice, and offers languages the kit lacks, so only a
     * kit language other than English overrides the game's own (browser) language detection.
     */
    private gamePixLang;
    private setPaused;
    /** The game stays paused while the bridge runs an ad flow or a network SDK has asked for a pause. */
    private applyPause;
    /**
     * Takes over the `onEvent` relay that web-game-pack writes into `GD_OPTIONS` / `SDK_OPTIONS`, replaying what the SDK
     * sent before the bridge attached (GameMonetize can pause for its splash at boot). Listens even when the SDK is
     * missing, so a late SDK still pauses and resumes the game.
     */
    private attachNetworkEvents;
    private onNetworkEvent;
    /**
     * GameMonetize answers a too-soon request with SDK_GAME_START and then pauses again for a second ad system that may
     * never resume (measured headless, 2026-12-13): a pause the SDK does not end within `adTimeoutMs` is released.
     */
    private setSdkPaused;
    /**
     * Reports boot progress (0-100) to portals that draw their own loading bar (GamePix). Call it while assets load,
     * before `signalReady()`; it is ignored elsewhere and afterwards.
     */
    setLoadingProgress(percent: number): void;
    signalReady(): void;
    setGameplayActive(active: boolean): void;
    gameplayStart(): void;
    gameplayStop(): void;
    happytime(): void;
    requestRewardedAd(placement: string): Promise<RewardedAdResult>;
    /** Asks the portal for an interstitial at a natural break. Resolves true only when the portal reports that an ad played. */
    requestMidgameAd(opts?: {
        noAds?: boolean;
        nowMs?: number;
    }): Promise<boolean>;
    /**
     * Runs one GamePix ad. The SDK sends `pause` and `resume` around every call, filled or not, so `shown` needs the pause
     * and a call that lasted at least GAMEPIX_MIN_AD_MS: a no-fill resolves after about 1.5 s (live Player, 2026-12-10).
     */
    private gamePixAd;
    /**
     * Runs one GameDistribution or GameMonetize ad. An ad appeared only when the SDK sent SDK_GAME_PAUSE during the call.
     * GameDistribution's `showAd()` settles when the flow ends (it rejects when no ad plays); GameMonetize's `showBanner()`
     * answers only through events and always ends with SDK_GAME_START, also when it skips an ad requested too soon.
     */
    private networkAd;
    private requestY8Ad;
    purchaseIap(productId: TIap): Promise<boolean>;
    saveCloud(rawJson: string, immediate?: boolean): void;
    submitLeaderboardScore(score: number): void;
}
export declare function createPortalBridge<TIap extends string = string>(opts?: PortalBridgeOptions<TIap>): PortalBridge<TIap>;
export {};
