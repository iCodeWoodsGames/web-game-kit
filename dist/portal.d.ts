import type { PlatformAnalytics } from './analytics.js';
import type { MergeLateSave } from './late-save.js';
export type { LateSave, MergeLateSave, SaveValues } from './late-save.js';
export type PortalProvider = 'crazygames' | 'playhop' | 'poki' | 'y8' | 'gamepix' | 'gamedistribution' | 'gamemonetize' | 'playgama' | 'standalone';
export type PortalTarget = 'crazygames' | 'playhop' | 'poki' | 'y8' | 'gamepix' | 'gamedistribution' | 'gamemonetize' | 'playgama' | 'gamejolt' | 'itch' | 'dev';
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
    init: (app: {
        appId: string;
        autoLogin: boolean;
    }, ads?: {
        gameId: string;
    }) => void | Promise<void>;
    login?: () => unknown;
    onAuth?: (callback: (user: Y8User | null) => void) => unknown;
    getUser?: () => Y8User | null;
    getAchievements?: () => Promise<Y8Achievement[]>;
    awardAchievement?: (award: {
        achievement: string;
        achievementKey: string;
        overwrite: false;
        allowDuplicates: false;
    }) => Promise<unknown>;
    saveLeaderboardScore?: (score: {
        table: string;
        points: number;
        allowDuplicates: false;
        highest: boolean;
    }) => Promise<unknown>;
    showLeaderboard?: (opts: {
        table: string;
        highest: boolean;
    }) => Promise<unknown>;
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
    analytics?: {
        send?: (event: string, data?: Record<string, unknown>) => unknown;
    };
    payments?: PlaygamaPayments;
}
/**
 * Playgama Bridge payments (https://wiki.playgama.com/playgama/bridge-sdk/api/payments.md). Product ids come from the
 * config's `payments` list; prices live in each platform's console. Unsupported on y8, gamesnacks, youtube, lagged, poki.
 */
interface PlaygamaPayments {
    isSupported?: boolean;
    purchase?: (id: string) => Promise<unknown>;
    getPurchases?: () => Promise<Array<{
        id?: string;
    }>>;
    getCatalog?: () => Promise<Array<{
        id?: string;
        price?: string;
    }>>;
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
        bridge?: PlaygamaBridgeSDK;
        /** Set by the bridge; the `onEvent` that web-game-pack writes into `GD_OPTIONS` / `SDK_OPTIONS` forwards to it. */
        __PORTAL_SDK_EVENT__?: (event: NetworkSdkEvent) => void;
        /** Events the network SDK sent before the bridge attached, in order. */
        __PORTAL_SDK_EVENTS__?: NetworkSdkEvent[];
    }
}
export declare function detectLangFromCode(raw: string | null | undefined): KitLang;
export type SaveOutcome = 'saved' | 'session' | 'failed';
/** Safe storage wrapper with in-memory fallback for cookie-blocked portal iframes. */
export declare const safeStorage: {
    get(key: string): string | null;
    /** Await the result for an outcome on every portal, including asynchronous Bridge storage. */
    set(key: string, value: string): SaveOutcome | Promise<SaveOutcome>;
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
export declare class PortalBridge<TIap extends string = string, TLang extends string = KitLang> {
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
    private y8User;
    private readonly y8AuthListeners;
    private gpSdk;
    private gpPauseSeen;
    private gpLoaded;
    private gdSdk;
    private gmSdk;
    private netPauseSeen;
    private netRewardSeen;
    private netAdDone;
    private pgSdk;
    /** A Playgama level is open: `level_started` was sent and no `level_completed` / `level_failed` since. */
    private pgLevelOpen;
    private pgLevel;
    private pgAdListener;
    private pgRestore;
    private adsOwned;
    private purchaseInFlight;
    private hostPaused;
    /** False while Playgama has turned the game's audio off. */
    hostAudioEnabled: boolean;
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
    private readonly y8Accounts;
    private readonly storageKeys;
    private readonly mergeLateSave?;
    private readonly removeAdsProductId;
    private readonly customLang?;
    constructor(opts?: PortalBridgeOptions<TIap, TLang>);
    /** Replacing the hooks while the game is paused (a GameMonetize splash at boot, an ad) reports the pause again. */
    setHooks(hooks: PortalHooks<TIap>): void;
    /** Defaults unannotated production builds to `defaultTarget` (`'itch'`). */
    getTarget(): PortalTarget;
    /**
     * Poki, CrazyGames, Y8, GameDistribution, GameMonetize and Playgama pace midgame ads in their SDKs; a client-side cooldown would
     * only drop ad opportunities. GamePix asks the game not to show ads too often, so the bridge applies
     * `midgameCooldownMs` there.
     */
    pacesAdsItself(): boolean;
    hasLiveAds(): boolean;
    /** True when built for an ad portal, or when a live ad SDK is active. */
    supportsAds(): boolean;
    /** True when built for an ad portal whose SDK failed to load (e.g. adblocker). */
    isAdBlocked(): boolean;
    /** False only where the portal says it has no rewarded ads (Playgama `isRewardedSupported`): hide rewarded buttons. */
    supportsRewardedAds(): boolean;
    /** Native IAP is strictly limited to Playhop / explicit dev preview. */
    supportsIap(): boolean;
    /** Bridge payments on a host that supports them (`payments.isSupported`), else null. */
    private pgPayments;
    /** `pgPayments()` where the host also sells: null on Playgama's qualification sandbox. Restoring ownership skips this. */
    private pgSales;
    /**
     * True where the player can buy remove-ads: a live Playgama Bridge whose host supports payments, except Playgama's
     * qualification sandbox (`sb-<id>.games.playgama.net`), where purchases are disabled. Show the buy button only while
     * this is true and `adsRemoved()` is false; elsewhere there is no button.
     */
    supportsRemoveAds(): boolean;
    /** True once the player owns remove-ads on this platform: `requestMidgameAd()` then never shows an ad; rewarded ads stay. */
    adsRemoved(): boolean;
    private grantRemoveAds;
    /**
     * Reads ownership from Bridge `getPurchases()`; `init()` and a late Bridge already call it on every launch. Never
     * revokes within the page; a failed read leaves the state as it was. Resolves `adsRemoved()`.
     */
    restoreRemoveAds(): Promise<boolean>;
    /**
     * Starts the remove-ads purchase; call it only from the player's tap on the buy button. Resolves `adsRemoved()`: true
     * once bought (and `onAdsRemoved` fired). A cancel or failure changes nothing, except that a product the player already
     * owns (bought in another session) is restored. A second tap while the purchase is open is ignored.
     */
    buyRemoveAds(): Promise<boolean>;
    /**
     * The platform's localized remove-ads price from Bridge `getCatalog()` (e.g. `'$1.99'`), or null where payments are
     * unsupported (or the qualification sandbox), the catalog lacks the product or does not answer within `initTimeoutMs`.
     */
    removeAdsPrice(): Promise<string | null>;
    /**
     * Game Jolt, itch and GameMonetize allow outbound links; Y8, GamePix, GameDistribution and other ad portals do not.
     * Playgama decides per host (`isExternalLinksAllowed`).
     */
    supportsExternalLinks(): boolean;
    init(): Promise<TLang | null>;
    /**
     * Initializes Playgama Bridge before the game boots, then loads `storageKeys` in one call. Bridge storage replaces
     * localStorage only after that load succeeded, so a failed load never overwrites the player's cloud save.
     * A Bridge slower than `timeoutMs` boots the game standalone and attaches when `initialize()` resolves: ads, pause,
     * audio and lifecycle messages then reach it. The save follows only with `mergeLateSave`; without it the session
     * keeps localStorage (no storage swap mid-session).
     */
    private attachPlaygama;
    /** The player's save, or null when Bridge fails to read it: nothing may be written over it then. */
    private readPlaygamaSave;
    /** Keeps this session's saves apart until the player's own save has loaded (#31). */
    private startLateSession;
    /** Switches `safeStorage` to Bridge storage, first adding late sessions the player's save does not contain. */
    private usePlaygamaSave;
    /** Catches a late Bridge up on what the game already reported: `game_ready` and an open level. */
    private attachLatePlaygama;
    private bindPlaygama;
    private setHostPaused;
    private setHostAudio;
    /**
     * Resolves true once Y8 is attached. Keeps listening for `y8sdk.ready` after `init()` stopped waiting, so a slow
     * SDK still attaches later; its own `init()` call is bounded by `initTimeoutMs` from the ready event.
     */
    private attachY8;
    private watchY8Auth;
    private setY8User;
    private trackY8Error;
    /** True on Y8 with `y8Accounts` on and an SDK that signs players in: show the optional Y8 login button only then. */
    y8AccountsAvailable(): boolean;
    /** The signed-in Y8 player, or null for guests and on every other portal. */
    y8Player(): Y8User | null;
    /**
     * Opens Y8 sign-in. Call it first thing in the click handler: away from y8.com Y8 signs in through a popup, which
     * browsers allow only while the click is fresh. Returns false when Y8 accounts are unavailable.
     */
    y8Login(): boolean;
    /** Calls `listener` on every Y8 sign-in and sign-out (`null`), and at once when a player is already signed in. Returns an unsubscribe function. */
    onY8Auth(listener: (user: Y8User | null) => void): () => void;
    /**
     * Unlocks Y8 achievements by their English titles in the Y8 Developer Portal (keys are looked up, never hardcoded).
     * Call it after the in-game unlock and again with every unlocked title on sign-in; owned ones are skipped.
     */
    y8AwardAchievements(titles: readonly string[]): Promise<Record<string, Y8AwardResult>>;
    /** Saves a signed-in player's score (Y8 keeps the best per player); `highest: false` when lower is better. */
    y8SaveScore(table: string, points: number, highest?: boolean): Promise<boolean>;
    /** Opens Y8's leaderboard overlay (guests may view it); resolves true once the player closes it. */
    y8ShowLeaderboard(table: string, highest?: boolean): Promise<boolean>;
    /**
     * GamePix defaults `lang()` to `'en'` when its Player has no choice, and offers languages the kit lacks, so only a
     * kit language other than English overrides the game's own (browser) language detection.
     */
    private gamePixLang;
    /** The game's `detectLang` mapping of a raw portal code, else `detectLangFromCode` (which maps a missing code to `'en'`). */
    private portalLang;
    private setPaused;
    /** The game stays paused while the bridge runs an ad flow, a network SDK asked for a pause or Playgama paused it. */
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
    /**
     * Names the current level (e.g. `{ world: 'city-1', level: '3' }`) for the Playgama lifecycle messages that follow;
     * set it before gameplay starts on that level.
     */
    setLevel(level: PortalLevel): void;
    /**
     * The player finished the current level; `next` names the one after it. The next `gameplayStart()` sends Playgama
     * `level_started` again.
     */
    levelCompleted(next?: PortalLevel): void;
    /** The player lost the current level; as `levelCompleted()`. */
    levelFailed(next?: PortalLevel): void;
    private endLevel;
    /** Bridge answers off-portal or unsupported messages with a rejected promise; they never reach the game. */
    private playgamaMessage;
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
    /**
     * Runs one Playgama ad through its state events: `opened` means an ad appeared, `rewarded` grants the reward, and
     * `closed` or `failed` ends the flow (Bridge answers a too-early or unsupported request with `failed` at once).
     */
    private playgamaAd;
    private requestY8Ad;
    purchaseIap(productId: TIap): Promise<boolean>;
    saveCloud(rawJson: string, immediate?: boolean): void;
    submitLeaderboardScore(score: number): void;
}
export declare function createPortalBridge<TIap extends string = string, TLang extends string = KitLang>(opts?: PortalBridgeOptions<TIap, TLang>): PortalBridge<TIap, TLang>;
