export function detectLangFromCode(raw) {
    const lc = (raw || '').toLowerCase();
    if (lc.startsWith('zh'))
        return 'zh';
    if (lc.startsWith('ru') || lc.startsWith('uk') || lc.startsWith('be'))
        return 'ru';
    if (lc.startsWith('es'))
        return 'es';
    if (lc.startsWith('pt'))
        return 'pt';
    return 'en';
}
const memoryStore = new Map();
const memorySession = new Map();
/** Safe storage wrapper with in-memory fallback for cookie-blocked portal iframes. */
export const safeStorage = {
    get(key) {
        try {
            const cg = typeof window !== 'undefined' ? window.CrazyGames?.SDK?.data : undefined;
            const v = cg?.getItem?.(key);
            if (v !== null && v !== undefined)
                return v;
        }
        catch {
            // fall through
        }
        try {
            if (typeof localStorage !== 'undefined') {
                const v = localStorage.getItem(key);
                if (v !== null)
                    return v;
            }
        }
        catch {
            // iframe privacy mode blocked localStorage
        }
        return memoryStore.get(key) ?? null;
    },
    set(key, value) {
        memoryStore.set(key, value);
        try {
            window.CrazyGames?.SDK?.data?.setItem?.(key, value);
        }
        catch {
            // ignore
        }
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(key, value);
            }
        }
        catch {
            // ignore
        }
    },
    remove(key) {
        memoryStore.delete(key);
        try {
            window.CrazyGames?.SDK?.data?.removeItem?.(key);
        }
        catch {
            // ignore
        }
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.removeItem(key);
            }
        }
        catch {
            // ignore
        }
    },
    getSession(key) {
        try {
            if (typeof sessionStorage !== 'undefined') {
                const v = sessionStorage.getItem(key);
                if (v !== null)
                    return v;
            }
        }
        catch {
            // ignore
        }
        return memorySession.get(key) ?? null;
    },
    setSession(key, value) {
        memorySession.set(key, value);
        try {
            if (typeof sessionStorage !== 'undefined') {
                sessionStorage.setItem(key, value);
            }
        }
        catch {
            // ignore
        }
    },
};
export class PortalBridge {
    provider = 'standalone';
    adInProgress = false;
    initialized = false;
    readySent = false;
    gameplayActive = false;
    lastMidgameAt = 0;
    lastCloudPushAt = 0;
    cgSdk = null;
    yaSdk = null;
    yaPlayer = null;
    yaPayments = null;
    pokiSdk = null;
    hooks = null;
    midgameCooldownMs;
    cloudSaveKey;
    leaderboardName;
    validIapIds;
    analytics;
    constructor(opts = {}) {
        this.midgameCooldownMs = Math.max(180_000, opts.midgameCooldownMs ?? 185_000);
        this.cloudSaveKey = opts.cloudSaveKey ?? 'game_save';
        this.leaderboardName = opts.leaderboardName ?? 'score';
        this.validIapIds = new Set(opts.validIapIds ?? []);
        this.analytics = opts.analytics;
    }
    setHooks(hooks) {
        this.hooks = hooks;
    }
    /** Defaults unannotated production builds to clean ad-free `'itch'`. */
    getTarget() {
        if (typeof window !== 'undefined' && window.__PORTAL_TARGET__) {
            return window.__PORTAL_TARGET__;
        }
        return 'itch';
    }
    hasLiveAds() {
        return this.provider === 'crazygames' || this.provider === 'playhop' || this.provider === 'poki';
    }
    /** True when built for an ad portal, or when a live ad SDK is active. */
    supportsAds() {
        const t = this.getTarget();
        return this.hasLiveAds() || t === 'crazygames' || t === 'playhop' || t === 'poki' || t === 'dev';
    }
    /** True when built for an ad portal whose SDK failed to load (e.g. adblocker). */
    isAdBlocked() {
        const t = this.getTarget();
        return (t === 'crazygames' || t === 'playhop' || t === 'poki') && !this.hasLiveAds();
    }
    /** Native IAP is strictly limited to Playhop / explicit dev preview. */
    supportsIap() {
        return this.provider === 'playhop' || this.getTarget() === 'playhop' || this.getTarget() === 'dev';
    }
    /** Strictly disables outbound links on ad portals (Poki / CrazyGames / Playhop). */
    supportsExternalLinks() {
        if (this.provider !== 'standalone')
            return false;
        const t = this.getTarget();
        return t === 'itch' || t === 'dev';
    }
    async init() {
        if (this.initialized || typeof window === 'undefined')
            return null;
        this.initialized = true;
        let detectedLang = null;
        try {
            if (window.YaGames?.init) {
                this.yaSdk = await window.YaGames.init();
                this.provider = 'playhop';
                const rawLang = this.yaSdk.environment?.i18n?.lang;
                if (rawLang)
                    detectedLang = detectLangFromCode(rawLang);
                try {
                    this.yaPlayer = (await this.yaSdk.getPlayer?.({ scopes: false })) ?? null;
                    const data = await this.yaPlayer?.getData?.([this.cloudSaveKey]);
                    const cloudVal = data?.[this.cloudSaveKey];
                    if (typeof cloudVal === 'string') {
                        this.hooks?.onCloudSaveLoaded?.(cloudVal);
                    }
                }
                catch {
                    // guest mode
                }
                try {
                    this.yaPayments = (await this.yaSdk.getPayments?.({ signed: false })) ?? null;
                    const purchases = (await this.yaPayments?.getPurchases?.()) ?? [];
                    const restored = [];
                    for (const p of purchases) {
                        if (p.productID && (this.validIapIds.size === 0 || this.validIapIds.has(p.productID))) {
                            restored.push(p.productID);
                        }
                    }
                    if (restored.length > 0)
                        this.hooks?.onIapRestored?.(restored);
                }
                catch {
                    // payments unavailable
                }
            }
            else if (window.CrazyGames?.SDK) {
                this.cgSdk = window.CrazyGames.SDK;
                await this.cgSdk.init?.();
                this.provider = 'crazygames';
            }
            else if (window.PokiSDK) {
                this.pokiSdk = window.PokiSDK;
                await this.pokiSdk.init?.();
                this.provider = 'poki';
            }
        }
        catch {
            this.provider = 'standalone';
        }
        return detectedLang;
    }
    signalReady() {
        if (this.readySent)
            return;
        this.readySent = true;
        try {
            this.cgSdk?.game?.loadingStop?.();
            this.yaSdk?.features?.LoadingAPI?.ready?.();
            this.pokiSdk?.gameLoadingFinished?.();
        }
        catch {
            // ignore
        }
    }
    setGameplayActive(active) {
        if (this.gameplayActive === active)
            return;
        this.gameplayActive = active;
        try {
            if (active) {
                this.cgSdk?.game?.gameplayStart?.();
                this.yaSdk?.features?.GameplayAPI?.start?.();
                this.pokiSdk?.gameplayStart?.();
            }
            else {
                this.cgSdk?.game?.gameplayStop?.();
                this.yaSdk?.features?.GameplayAPI?.stop?.();
                this.pokiSdk?.gameplayStop?.();
            }
        }
        catch {
            // ignore
        }
    }
    gameplayStart() {
        this.setGameplayActive(true);
    }
    gameplayStop() {
        this.setGameplayActive(false);
    }
    happytime() {
        try {
            this.cgSdk?.game?.happytime?.();
        }
        catch {
            // ignore
        }
    }
    async requestRewardedAd(placement) {
        if (this.adInProgress)
            return { rewarded: false, reason: 'busy' };
        this.analytics?.trackAd(placement, 'start');
        if (this.provider === 'standalone') {
            if (this.getTarget() === 'dev') {
                this.analytics?.trackAd(placement, 'complete');
                return { rewarded: true, reason: 'completed' };
            }
            const reason = this.isAdBlocked() ? 'blocked' : 'unavailable';
            this.analytics?.trackAd(placement, reason === 'blocked' ? 'blocked' : 'error');
            return { rewarded: false, reason };
        }
        this.adInProgress = true;
        const wasPlaying = this.gameplayActive;
        if (wasPlaying)
            this.setGameplayActive(false);
        this.hooks?.onAdPause(true);
        const finish = (res) => {
            this.adInProgress = false;
            this.hooks?.onAdPause(false);
            if (wasPlaying)
                this.setGameplayActive(true);
            const stage = res.rewarded ? 'complete' : res.reason === 'cancelled' ? 'skip' : 'error';
            this.analytics?.trackAd(placement, stage);
            return res;
        };
        try {
            if (this.provider === 'playhop' && this.yaSdk?.adv?.showRewardedVideo) {
                return await new Promise((resolve) => {
                    let rewarded = false;
                    this.yaSdk.adv.showRewardedVideo({
                        callbacks: {
                            onRewarded: () => {
                                rewarded = true;
                            },
                            onClose: () => resolve(finish({ rewarded, reason: rewarded ? 'completed' : 'cancelled' })),
                            onError: () => resolve(finish({ rewarded: false, reason: 'error' })),
                        },
                    });
                });
            }
            if (this.provider === 'crazygames' && this.cgSdk?.ad?.requestAd) {
                return await new Promise((resolve) => {
                    this.cgSdk.ad.requestAd('rewarded', {
                        adFinished: () => resolve(finish({ rewarded: true, reason: 'completed' })),
                        adError: () => resolve(finish({ rewarded: false, reason: 'error' })),
                    });
                });
            }
            if (this.provider === 'poki' && this.pokiSdk?.rewardedBreak) {
                const ok = await this.pokiSdk.rewardedBreak();
                return finish({ rewarded: Boolean(ok), reason: ok ? 'completed' : 'cancelled' });
            }
        }
        catch {
            return finish({ rewarded: false, reason: 'error' });
        }
        return finish({ rewarded: false, reason: 'unavailable' });
    }
    async requestMidgameAd(opts) {
        if (opts?.noAds || this.adInProgress || this.provider === 'standalone') {
            this.analytics?.trackMidgame(false);
            return false;
        }
        const now = opts?.nowMs ?? Date.now();
        if (this.lastMidgameAt > 0 && now - this.lastMidgameAt < this.midgameCooldownMs) {
            this.analytics?.trackMidgame(false);
            return false;
        }
        this.adInProgress = true;
        const wasPlaying = this.gameplayActive;
        if (wasPlaying)
            this.setGameplayActive(false);
        this.hooks?.onAdPause(true);
        let shown = false;
        try {
            if (this.provider === 'playhop' && this.yaSdk?.adv?.showFullscreenAdv) {
                shown = await new Promise((resolve) => {
                    this.yaSdk.adv.showFullscreenAdv({
                        callbacks: {
                            onClose: (wasShown) => resolve(wasShown !== false),
                            onError: () => resolve(false),
                        },
                    });
                });
            }
            else if (this.provider === 'crazygames' && this.cgSdk?.ad?.requestAd) {
                shown = await new Promise((resolve) => {
                    this.cgSdk.ad.requestAd('midgame', {
                        adFinished: () => resolve(true),
                        adError: () => resolve(false),
                    });
                });
            }
            else if (this.provider === 'poki' && this.pokiSdk?.commercialBreak) {
                await this.pokiSdk.commercialBreak();
                shown = true;
            }
        }
        catch {
            shown = false;
        }
        finally {
            if (shown)
                this.lastMidgameAt = opts?.nowMs ?? Date.now();
            this.adInProgress = false;
            this.hooks?.onAdPause(false);
            if (wasPlaying)
                this.setGameplayActive(true);
            this.analytics?.trackMidgame(shown);
        }
        return shown;
    }
    async purchaseIap(productId) {
        if (!this.supportsIap())
            return false;
        if (this.provider === 'standalone' && this.getTarget() === 'dev')
            return true;
        if (this.provider === 'playhop' && this.yaPayments?.purchase) {
            try {
                await this.yaPayments.purchase({ id: productId });
                return true;
            }
            catch {
                return false;
            }
        }
        return false;
    }
    saveCloud(rawJson, immediate = false) {
        if (this.provider !== 'playhop' || !this.yaPlayer?.setData)
            return;
        const now = Date.now();
        if (!immediate && now - this.lastCloudPushAt < 20_000)
            return;
        this.lastCloudPushAt = now;
        try {
            void this.yaPlayer.setData({ [this.cloudSaveKey]: rawJson }, immediate)?.catch?.(() => { });
        }
        catch {
            // ignore
        }
    }
    submitLeaderboardScore(score) {
        if (this.provider !== 'playhop' || !this.yaSdk?.getLeaderboards)
            return;
        const clean = Math.max(0, Math.floor(score));
        if (!Number.isFinite(clean) || clean <= 0)
            return;
        void this.yaSdk
            .getLeaderboards()
            .then((lb) => lb.setLeaderboardScore?.(this.leaderboardName, clean))
            .catch(() => { });
    }
}
export function createPortalBridge(opts) {
    return new PortalBridge(opts);
}
