import { type ClientErrorType } from './page-errors.js';
import type { KitLang, PortalProvider, PortalTarget } from './portal.js';
export type AnalyticsBackend = 'gameanalytics' | 'yandex_metrica' | 'none';
export type AnalyticsAdStage = 'impression' | 'start' | 'complete' | 'skip' | 'nofill' | 'error' | 'blocked';
export type { ClientErrorType } from './page-errors.js';
export interface AnalyticsConfig {
    gaGameKey?: string;
    gaSecretKey?: string;
    gaSandbox?: boolean;
    ymCounterId?: number;
    disabled?: boolean;
}
interface YandexMetricaFn {
    (counterId: number, method: 'reachGoal', target: string, params?: Record<string, unknown>): void;
    (counterId: number, method: 'params', params: Record<string, unknown>): void;
}
declare global {
    interface Window {
        __ANALYTICS_CONFIG__?: AnalyticsConfig;
        ym?: YandexMetricaFn;
    }
}
/**
 * Portal-compliant backend router:
 * - Y8 and GamePix: always `'none'`.
 * - Poki: strictly `'none'` when `pokiZeroExternal` is true (default) to obey Poki zero-third-party-request rules.
 * - Playhop / Yandex Games: strictly `'yandex_metrica'` ONLY (CSP-isolated; never sends GameAnalytics calls).
 * - CrazyGames & itch.io: `'gameanalytics'` REST API v2 when keys are provided.
 * - Automated `?e2e=1` runs stay silent unless `?testAnalytics=1` is set.
 */
export declare function resolveAnalyticsBackend(target: PortalTarget, provider: PortalProvider, cfg?: AnalyticsConfig | null, opts?: {
    isE2e?: boolean;
    forceTestAnalytics?: boolean;
    pokiZeroExternal?: boolean;
}): AnalyticsBackend;
/** Sanitizes a GameAnalytics event_id segment to match GA's schema regex. */
export declare function sanitizeGaPart(raw: string, maxLen?: number): string;
/** Generates a lowercase RFC4122-v4 UUID matching GameAnalytics `session_id` schema. */
export declare function generateUuidV4(): string;
/** Computes GameAnalytics REST API v2 `Authorization` header: base64(HMAC-SHA256(secretKey, rawBody)). */
export declare function signGameAnalyticsBody(rawBody: string, secretKey: string): Promise<string>;
export interface GaSharedAnnotations {
    v: 2;
    user_id: string;
    client_ts: number;
    sdk_version: 'rest api v2';
    os_version: 'webgl 1.0';
    manufacturer: 'unknown';
    device: 'desktop' | 'tablet' | 'mobile';
    platform: 'webgl';
    session_id: string;
    session_num: number;
    build: string;
}
export declare function buildGaBaseEvent(params: {
    userId: string;
    sessionId: string;
    sessionNum: number;
    device: 'desktop' | 'tablet' | 'mobile';
    build: string;
    tsOffsetSec: number;
    nowMs?: number;
}): GaSharedAnnotations;
export interface AnalyticsOptions {
    /** Short identifier prefixed onto event names and storage keys (e.g. `'fl'`, `'mmr'`, `'sg'`). */
    gamePrefix: string;
    /** Enforce Poki's strict zero external network request policy (default: true). */
    pokiZeroExternal?: boolean;
    /** Optional production host allow-list. A "*.example.com" entry matches subdomains, not the apex. */
    allowedHosts?: readonly string[];
    /**
     * Used only by the `./analytics-local` stand-in: the `safeStorage` key of the game's own stats switch, for builds that
     * still count through the portal's analytics. Without it the stand-in reports statistics as off.
     */
    localStatsKey?: string;
}
export interface AnalyticsInitParams {
    target: PortalTarget;
    provider: PortalProvider;
    buildVersion: string;
    lang: KitLang;
}
export declare class PlatformAnalytics {
    private readonly prefix;
    private readonly pokiZeroExternal;
    private backend;
    private cfg;
    private initialized;
    private gaEnabled;
    private gaInitPromise;
    private gaTsOffsetSec;
    private userId;
    private sessionId;
    private sessionNum;
    private sessionStartMs;
    private sessionEnded;
    private buildTag;
    private queue;
    private flushTimer;
    private sentErrorKeys;
    private errorCount;
    private recentErrors;
    private lifecycleBound;
    private globalErrorsBound;
    private enabled;
    private readonly allowedHosts?;
    private lastInitParams?;
    private gaAbort;
    constructor(opts: AnalyticsOptions);
    getBackend(): AnalyticsBackend;
    getRecentErrors(): readonly string[];
    isEnabled(): boolean;
    /** Persists the player's choice; disabling drops queued events and aborts in-flight requests. */
    setEnabled(enabled: boolean): void;
    init(params: AnalyticsInitParams): AnalyticsBackend;
    /** Idempotently attaches global window `error` & `unhandledrejection` handlers. */
    bindGlobalErrorHandlers(getPhase?: () => string): void;
    private getGaEndpoint;
    private initGameAnalyticsSession;
    private performGaInit;
    private enqueueGa;
    flush(endSession?: boolean): Promise<void>;
    private sendYmGoal;
    private sendYmParams;
    trackEvent(name: string, params?: Record<string, string | number | boolean>, value?: number): void;
    trackProgression(status: 'Start' | 'Complete' | 'Fail', p1: string, p2?: string, score?: number): void;
    trackAd(placement: string, stage: AnalyticsAdStage): void;
    trackMidgame(shown: boolean): void;
    trackError(type: ClientErrorType, message: string, phase?: string): void;
    resetForTest(): void;
}
export declare function createAnalytics(opts: AnalyticsOptions): PlatformAnalytics;
