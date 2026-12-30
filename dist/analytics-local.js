import { listenForPageErrors, rememberError } from './page-errors.js';
import { safeStorage } from './portal.js';
/**
 * Stand-in for `./analytics` in builds that may not carry an analytics address (Y8, GamePix, Playgama): a game aliases
 * it in for its `y8` mode (#29). It has no network code and no URL; it only keeps the recent errors the feedback slip
 * shows. `implements` makes the compiler reject a public method that exists in `PlatformAnalytics` but not here.
 */
export class LocalAnalytics {
    statsKey;
    recentErrors = [];
    globalErrorsBound = false;
    constructor(opts) {
        this.statsKey = opts?.localStatsKey;
    }
    getBackend() {
        return 'none';
    }
    getRecentErrors() {
        return this.recentErrors;
    }
    /** The player's stats choice when the game passed `localStatsKey` (on until switched off); otherwise always false. */
    isEnabled() {
        return this.statsKey !== undefined && safeStorage.get(this.statsKey) !== '1';
    }
    setEnabled(enabled) {
        if (this.statsKey !== undefined)
            safeStorage.set(this.statsKey, enabled ? '0' : '1');
    }
    init() {
        return 'none';
    }
    bindGlobalErrorHandlers(getPhase) {
        if (this.globalErrorsBound || typeof window === 'undefined')
            return;
        this.globalErrorsBound = true;
        listenForPageErrors((type, message, phase) => this.trackError(type, message, phase), getPhase);
    }
    async flush() { }
    trackEvent() { }
    trackProgression() { }
    trackAd() { }
    trackMidgame() { }
    trackError(type, message, phase) {
        rememberError(this.recentErrors, type, message, phase);
    }
    resetForTest() {
        this.recentErrors = [];
    }
}
export function createAnalytics(opts) {
    return new LocalAnalytics(opts);
}
export function resolveAnalyticsBackend(..._args) {
    return 'none';
}
