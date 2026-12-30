import type { AnalyticsBackend, AnalyticsOptions, PlatformAnalytics } from './analytics.js';
import { type ClientErrorType } from './page-errors.js';
/**
 * Stand-in for `./analytics` in builds that may not carry an analytics address (Y8, GamePix, Playgama): a game aliases
 * it in for its `y8` mode (#29). It has no network code and no URL; it only keeps the recent errors the feedback slip
 * shows. `implements` makes the compiler reject a public method that exists in `PlatformAnalytics` but not here.
 */
export declare class LocalAnalytics implements Pick<PlatformAnalytics, keyof PlatformAnalytics> {
    private readonly statsKey?;
    private recentErrors;
    private globalErrorsBound;
    constructor(opts?: Pick<AnalyticsOptions, 'localStatsKey'>);
    getBackend(): AnalyticsBackend;
    getRecentErrors(): readonly string[];
    /** The player's stats choice when the game passed `localStatsKey` (on until switched off); otherwise always false. */
    isEnabled(): boolean;
    setEnabled(enabled: boolean): void;
    init(): AnalyticsBackend;
    bindGlobalErrorHandlers(getPhase?: () => string): void;
    flush(): Promise<void>;
    trackEvent(): void;
    trackProgression(): void;
    trackAd(): void;
    trackMidgame(): void;
    trackError(type: ClientErrorType, message: string, phase?: string): void;
    resetForTest(): void;
}
export declare function createAnalytics(opts?: Partial<AnalyticsOptions>): LocalAnalytics;
export declare function resolveAnalyticsBackend(..._args: unknown[]): AnalyticsBackend;
