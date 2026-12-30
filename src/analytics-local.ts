import type { AnalyticsBackend, AnalyticsOptions, PlatformAnalytics } from './analytics.js';
import { listenForPageErrors, rememberError, type ClientErrorType } from './page-errors.js';
import { safeStorage } from './portal.js';

/**
 * Stand-in for `./analytics` in builds that may not carry an analytics address (Y8, GamePix, Playgama): a game aliases
 * it in for its `y8` mode (#29). It has no network code and no URL; it only keeps the recent errors the feedback slip
 * shows. `implements` makes the compiler reject a public method that exists in `PlatformAnalytics` but not here.
 */
export class LocalAnalytics implements Pick<PlatformAnalytics, keyof PlatformAnalytics> {
  private readonly statsKey?: string;
  private recentErrors: string[] = [];
  private globalErrorsBound = false;

  constructor(opts?: Pick<AnalyticsOptions, 'localStatsKey'>) {
    this.statsKey = opts?.localStatsKey;
  }

  getBackend(): AnalyticsBackend {
    return 'none';
  }

  getRecentErrors(): readonly string[] {
    return this.recentErrors;
  }

  /** The player's stats choice when the game passed `localStatsKey` (on until switched off); otherwise always false. */
  isEnabled(): boolean {
    return this.statsKey !== undefined && safeStorage.get(this.statsKey) !== '1';
  }

  setEnabled(enabled: boolean): void {
    if (this.statsKey !== undefined) safeStorage.set(this.statsKey, enabled ? '0' : '1');
  }

  init(): AnalyticsBackend {
    return 'none';
  }

  bindGlobalErrorHandlers(getPhase?: () => string): void {
    if (this.globalErrorsBound || typeof window === 'undefined') return;
    this.globalErrorsBound = true;
    listenForPageErrors((type, message, phase) => this.trackError(type, message, phase), getPhase);
  }

  async flush(): Promise<void> {}

  trackEvent(): void {}

  trackProgression(): void {}

  trackAd(): void {}

  trackMidgame(): void {}

  trackError(type: ClientErrorType, message: string, phase?: string): void {
    rememberError(this.recentErrors, type, message, phase);
  }

  resetForTest(): void {
    this.recentErrors = [];
  }
}

export function createAnalytics(opts?: Partial<AnalyticsOptions>): LocalAnalytics {
  return new LocalAnalytics(opts);
}

export function resolveAnalyticsBackend(..._args: unknown[]): AnalyticsBackend {
  return 'none';
}
