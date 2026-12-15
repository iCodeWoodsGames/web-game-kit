import type { KitLang, PortalProvider, PortalTarget } from './portal.js';

export type AnalyticsBackend = 'gameanalytics' | 'yandex_metrica' | 'none';
export type AnalyticsAdStage = 'impression' | 'start' | 'complete' | 'skip' | 'nofill' | 'error' | 'blocked';
export type ClientErrorType = 'pageerror' | 'unhandledrejection' | 'webgl_lost' | 'react_error' | 'runtime';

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

const MAX_ERRORS_PER_SESSION = 10;
const GA_FLUSH_INTERVAL_MS = 15_000;
const GA_FLUSH_BATCH_SIZE = 15;
const GA_MAX_QUEUE_SIZE = 60;

/**
 * Portal-compliant backend router:
 * - Y8 and GamePix: always `'none'`.
 * - Poki: strictly `'none'` when `pokiZeroExternal` is true (default) to obey Poki zero-third-party-request rules.
 * - Playhop / Yandex Games: strictly `'yandex_metrica'` ONLY (CSP-isolated; never sends GameAnalytics calls).
 * - CrazyGames & itch.io: `'gameanalytics'` REST API v2 when keys are provided.
 * - Automated `?e2e=1` runs stay silent unless `?testAnalytics=1` is set.
 */
export function resolveAnalyticsBackend(
  target: PortalTarget,
  provider: PortalProvider,
  cfg?: AnalyticsConfig | null,
  opts?: { isE2e?: boolean; forceTestAnalytics?: boolean; pokiZeroExternal?: boolean },
): AnalyticsBackend {
  if (!cfg || cfg.disabled) return 'none';
  if (opts?.isE2e && !opts?.forceTestAnalytics) return 'none';
  // Y8 builds are reach-only, GamePix bans external analytics and GameDistribution any data collection without consent;
  // GameMonetize builds stay silent too and are counted in its dashboard; Playgama bans external requests.
  if (target === 'y8' || provider === 'y8' || target === 'gamepix' || provider === 'gamepix' ||
    target === 'gamedistribution' || provider === 'gamedistribution' ||
    target === 'gamemonetize' || provider === 'gamemonetize' ||
    target === 'playgama' || provider === 'playgama') return 'none';

  const pokiZero = opts?.pokiZeroExternal ?? true;
  if (pokiZero && (target === 'poki' || provider === 'poki')) {
    return 'none';
  }

  if (target === 'playhop' || provider === 'playhop') {
    return typeof cfg.ymCounterId === 'number' && Number.isInteger(cfg.ymCounterId) && cfg.ymCounterId > 0
      ? 'yandex_metrica'
      : 'none';
  }

  if (cfg.gaGameKey && cfg.gaSecretKey) {
    return 'gameanalytics';
  }
  return 'none';
}

/** Sanitizes a GameAnalytics event_id segment to match GA's schema regex. */
export function sanitizeGaPart(raw: string, maxLen = 32): string {
  const cleaned = String(raw || 'unknown')
    .replace(/[^A-Za-z0-9\-_.]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, Math.min(64, maxLen));
  return cleaned.length > 0 ? cleaned : 'unknown';
}

/** Generates a lowercase RFC4122-v4 UUID matching GameAnalytics `session_id` schema. */
export function generateUuidV4(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID().toLowerCase();
  }
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** Computes GameAnalytics REST API v2 `Authorization` header: base64(HMAC-SHA256(secretKey, rawBody)). */
export async function signGameAnalyticsBody(rawBody: string, secretKey: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('WebCrypto SubtleCrypto unavailable');
  const enc = new TextEncoder();
  const key = await subtle.importKey('raw', enc.encode(secretKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await subtle.sign('HMAC', key, enc.encode(rawBody));
  let bin = '';
  for (const b of new Uint8Array(sig)) bin += String.fromCharCode(b);
  return btoa(bin);
}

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

export function buildGaBaseEvent(params: {
  userId: string;
  sessionId: string;
  sessionNum: number;
  device: 'desktop' | 'tablet' | 'mobile';
  build: string;
  tsOffsetSec: number;
  nowMs?: number;
}): GaSharedAnnotations {
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  return {
    v: 2,
    user_id: params.userId,
    client_ts: Math.max(1_000_000_000, nowSec + params.tsOffsetSec),
    sdk_version: 'rest api v2',
    os_version: 'webgl 1.0',
    manufacturer: 'unknown',
    device: params.device,
    platform: 'webgl',
    session_id: params.sessionId,
    session_num: Math.max(1, params.sessionNum),
    build: sanitizeGaPart(params.build, 32),
  };
}

function detectDeviceBucket(): 'desktop' | 'tablet' | 'mobile' {
  /* node:coverage ignore next */ // unreachable: only called after init() has seen a window
  if (typeof window === 'undefined') return 'desktop';
  const w = Math.min(window.innerWidth || 1280, window.innerHeight || 720);
  if (w <= 540) return 'mobile';
  if (w <= 820) return 'tablet';
  return 'desktop';
}

function safeReadLocal(key: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage.getItem(key);
  } catch {
    // ignore
  }
  return null;
}

function safeWriteLocal(key: string, val: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, val);
  } catch {
    // ignore
  }
}

export interface AnalyticsOptions {
  /** Short identifier prefixed onto event names and storage keys (e.g. `'fl'`, `'mmr'`, `'sg'`). */
  gamePrefix: string;
  /** Enforce Poki's strict zero external network request policy (default: true). */
  pokiZeroExternal?: boolean;
  /** Optional production host allow-list. A "*.example.com" entry matches subdomains, not the apex. */
  allowedHosts?: readonly string[];
}

export interface AnalyticsInitParams {
  target: PortalTarget;
  provider: PortalProvider;
  buildVersion: string;
  lang: KitLang;
}

export class PlatformAnalytics {
  private readonly prefix: string;
  private readonly pokiZeroExternal: boolean;
  private backend: AnalyticsBackend = 'none';
  private cfg: AnalyticsConfig | null = null;
  private initialized = false;
  private gaEnabled = false;
  private gaInitPromise: Promise<void> | null = null;
  private gaTsOffsetSec = 0;
  private userId = '';
  private sessionId = '';
  private sessionNum = 1;
  private sessionStartMs = Date.now();
  private sessionEnded = false;
  private buildTag = '1.0.0-itch';
  private queue: Array<Record<string, unknown>> = [];
  private flushTimer: number | null = null;
  private sentErrorKeys = new Set<string>();
  private errorCount = 0;
  private recentErrors: string[] = [];
  private lifecycleBound = false;
  private globalErrorsBound = false;
  private enabled: boolean;
  private readonly allowedHosts?: readonly string[];
  private lastInitParams?: AnalyticsInitParams;
  private gaAbort: AbortController | null = null;

  constructor(opts: AnalyticsOptions) {
    this.prefix = sanitizeGaPart(opts.gamePrefix, 12);
    this.pokiZeroExternal = opts.pokiZeroExternal ?? true;
    this.allowedHosts = opts.allowedHosts;
    this.enabled = safeReadLocal(`${this.prefix}_analytics_disabled`) !== '1';
  }

  getBackend(): AnalyticsBackend {
    return this.backend;
  }

  getRecentErrors(): readonly string[] {
    return this.recentErrors;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  /** Persists the player's choice; disabling drops queued events and aborts in-flight requests. */
  setEnabled(enabled: boolean): void {
    safeWriteLocal(`${this.prefix}_analytics_disabled`, enabled ? '0' : '1');
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.gaAbort?.abort();
    this.gaEnabled = false;
    this.backend = 'none';
    this.queue = [];
    this.initialized = false;
    if (this.flushTimer !== null) {
      window.clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (enabled && this.lastInitParams) this.init(this.lastInitParams);
  }

  init(params: AnalyticsInitParams): AnalyticsBackend {
    this.lastInitParams = params;
    if (typeof window === 'undefined') {
      this.backend = 'none';
      return this.backend;
    }
    const qs = new URLSearchParams(window.location.search);
    const cfg = window.__ANALYTICS_CONFIG__ ?? null;
    this.cfg = cfg;
    const hostAllowed = !this.allowedHosts || this.allowedHosts.some((host) =>
      host.startsWith('*.')
        ? window.location.hostname.endsWith(host.slice(1)) && window.location.hostname !== host.slice(2)
        : window.location.hostname === host,
    );
    this.backend = !this.enabled || !hostAllowed ? 'none' : resolveAnalyticsBackend(params.target, params.provider, cfg, {
      isE2e: qs.has('e2e'),
      forceTestAnalytics: qs.has('testAnalytics'),
      pokiZeroExternal: this.pokiZeroExternal,
    });
    this.buildTag = sanitizeGaPart(`${params.buildVersion}-${params.target}`, 32);

    if (this.initialized) return this.backend;
    this.initialized = true;

    if (this.backend === 'gameanalytics') {
      this.initGameAnalyticsSession();
    } else if (this.backend === 'yandex_metrica') {
      this.sendYmParams({
        portal: params.provider,
        build: this.buildTag,
        lang: params.lang,
        device: detectDeviceBucket(),
      });
    }
    return this.backend;
  }

  /** Idempotently attaches global window `error` & `unhandledrejection` handlers. */
  bindGlobalErrorHandlers(getPhase?: () => string): void {
    if (this.globalErrorsBound || typeof window === 'undefined') return;
    this.globalErrorsBound = true;
    window.addEventListener('error', (ev) => {
      this.trackError('pageerror', ev.message || 'Unhandled error', getPhase?.() ?? 'runtime');
    });
    window.addEventListener('unhandledrejection', (ev) => {
      const reason = ev.reason instanceof Error ? ev.reason.message : String(ev.reason ?? 'Unhandled rejection');
      this.trackError('unhandledrejection', reason, getPhase?.() ?? 'runtime');
    });
  }

  private getGaEndpoint(path: 'init' | 'events'): string {
    const host = this.cfg?.gaSandbox ? 'https://sandbox-api.gameanalytics.com' : 'https://api.gameanalytics.com';
    return `${host}/v2/${encodeURIComponent(this.cfg!.gaGameKey!)}/${path}`;
  }

  private initGameAnalyticsSession(): void {
    const uidKey = `${this.prefix}_ga_uid_v1`;
    const snumKey = `${this.prefix}_ga_snum_v1`;
    const storedUid = safeReadLocal(uidKey);
    this.userId = storedUid || generateUuidV4();
    if (!storedUid) safeWriteLocal(uidKey, this.userId);

    const prevSnum = Number(safeReadLocal(snumKey) || '0');
    this.sessionNum = Number.isFinite(prevSnum) && prevSnum >= 0 ? Math.floor(prevSnum) + 1 : 1;
    safeWriteLocal(snumKey, String(this.sessionNum));

    this.sessionId = generateUuidV4();
    this.sessionStartMs = Date.now();
    this.sessionEnded = false;
    this.gaAbort = new AbortController();

    this.enqueueGa({ category: 'user' });
    this.gaInitPromise = this.performGaInit();

    if (typeof window !== 'undefined') {
      this.flushTimer = window.setInterval(() => {
        void this.flush(false);
      }, GA_FLUSH_INTERVAL_MS);
      if (this.lifecycleBound) return;
      this.lifecycleBound = true;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') void this.flush(true);
      });
      window.addEventListener('pagehide', () => {
        void this.flush(true);
      });
    }
  }

  private async performGaInit(): Promise<void> {
    /* node:coverage ignore next */ // unreachable: only called right after init() chose GameAnalytics from this config
    if (this.backend !== 'gameanalytics' || !this.cfg?.gaGameKey || !this.cfg?.gaSecretKey) return;
    const signal = this.gaAbort!.signal;
    try {
      const payload = JSON.stringify({
        platform: 'webgl',
        os_version: 'webgl 1.0',
        sdk_version: 'rest api v2',
      });
      const auth = await signGameAnalyticsBody(payload, this.cfg.gaSecretKey);
      if (signal.aborted) return;
      const resp = await fetch(this.getGaEndpoint('init'), {
        method: 'POST',
        headers: { Authorization: auth, 'Content-Type': 'application/json' },
        body: payload,
        signal,
      });
      if (signal.aborted) return;
      if (!resp.ok) {
        this.gaEnabled = false;
        return;
      }
      const data = (await resp.json()) as { enabled?: boolean; server_ts?: number };
      this.gaEnabled = data.enabled !== false;
      if (typeof data.server_ts === 'number' && Number.isFinite(data.server_ts)) {
        const diff = data.server_ts - Math.floor(Date.now() / 1000);
        this.gaTsOffsetSec = Math.abs(diff) > 10 ? diff : 0;
        if (this.gaTsOffsetSec !== 0) {
          for (const ev of this.queue) {
            if (typeof ev.client_ts === 'number') ev.client_ts += this.gaTsOffsetSec;
          }
        }
      }
      if (this.gaEnabled && this.queue.length > 0) void this.flush(false);
    } catch {
      if (!signal.aborted) this.gaEnabled = false;
    }
  }

  private enqueueGa(specific: Record<string, unknown>): void {
    /* node:coverage ignore next */ // unreachable: every caller has already checked for GameAnalytics
    if (this.backend !== 'gameanalytics') return;
    const base = buildGaBaseEvent({
      userId: this.userId || generateUuidV4(),
      sessionId: this.sessionId || generateUuidV4(),
      sessionNum: this.sessionNum,
      device: detectDeviceBucket(),
      build: this.buildTag,
      tsOffsetSec: this.gaTsOffsetSec,
    });
    if (this.queue.length >= GA_MAX_QUEUE_SIZE) this.queue.shift();
    this.queue.push({ ...base, ...specific });
    if (this.gaEnabled && this.queue.length >= GA_FLUSH_BATCH_SIZE) {
      void this.flush(false);
    }
  }

  async flush(endSession = false): Promise<void> {
    if (this.backend !== 'gameanalytics' || !this.cfg?.gaGameKey || !this.cfg?.gaSecretKey) return;
    if (endSession && !this.sessionEnded) {
      this.sessionEnded = true;
      const lengthSec = Math.max(0, Math.min(172_800, Math.round((Date.now() - this.sessionStartMs) / 1000)));
      this.enqueueGa({ category: 'session_end', length: lengthSec });
    }
    if (this.queue.length === 0) return;
    if (this.gaInitPromise) {
      try {
        await this.gaInitPromise;
        /* node:coverage ignore next 3 */ // unreachable: performGaInit() catches its own errors, so it never rejects
      } catch {
        return;
      }
    }
    if (!this.gaEnabled || this.queue.length === 0) return;

    const signal = this.gaAbort!.signal;
    const batch = this.queue.splice(0, 25);
    try {
      const rawBody = JSON.stringify(batch);
      const auth = await signGameAnalyticsBody(rawBody, this.cfg.gaSecretKey);
      if (signal.aborted) return;
      await fetch(this.getGaEndpoint('events'), {
        method: 'POST',
        headers: { Authorization: auth, 'Content-Type': 'application/json' },
        body: rawBody,
        keepalive: endSession,
        signal,
      });
    } catch {
      // ignore offline/adblock
    }
  }

  private sendYmGoal(goal: string, params?: Record<string, unknown>): void {
    /* node:coverage ignore next */ // unreachable: callers check for Metrica, which init() only picks with a valid counter id
    if (this.backend !== 'yandex_metrica' || !this.cfg?.ymCounterId) return;
    try {
      if (typeof window !== 'undefined' && typeof window.ym === 'function') {
        window.ym(this.cfg.ymCounterId, 'reachGoal', goal, params);
      }
    } catch {
      // ignore
    }
  }

  private sendYmParams(params: Record<string, unknown>): void {
    /* node:coverage ignore next */ // unreachable: only init() calls this, right after choosing Metrica with a valid counter id
    if (this.backend !== 'yandex_metrica' || !this.cfg?.ymCounterId) return;
    try {
      if (typeof window !== 'undefined' && typeof window.ym === 'function') {
        window.ym(this.cfg.ymCounterId, 'params', params);
      }
    } catch {
      // ignore
    }
  }

  trackEvent(name: string, params?: Record<string, string | number | boolean>, value?: number): void {
    if (this.backend === 'none') return;
    if (this.backend === 'yandex_metrica') {
      this.sendYmGoal(`${this.prefix}_${name}`, params);
      return;
    }
    const suffix = params
      ? Object.values(params)
          .slice(0, 2)
          .map((v) => sanitizeGaPart(String(v), 20))
          .join(':')
      : '';
    const eventId = suffix ? `${this.prefix}:${sanitizeGaPart(name, 20)}:${suffix}` : `${this.prefix}:${sanitizeGaPart(name, 28)}`;
    const payload: Record<string, unknown> = { category: 'design', event_id: eventId.slice(0, 64) };
    if (typeof value === 'number' && Number.isFinite(value)) payload.value = value;
    this.enqueueGa(payload);
  }

  trackProgression(status: 'Start' | 'Complete' | 'Fail', p1: string, p2?: string, score?: number): void {
    if (this.backend === 'none') return;
    if (this.backend === 'yandex_metrica') {
      this.sendYmGoal(`${this.prefix}_prog_${status.toLowerCase()}`, { p1, p2, score });
      return;
    }
    const eventId = p2
      ? `${status}:${sanitizeGaPart(p1, 24)}:${sanitizeGaPart(p2, 24)}`
      : `${status}:${sanitizeGaPart(p1, 28)}`;
    const payload: Record<string, unknown> = { category: 'progression', event_id: eventId };
    if (typeof score === 'number' && Number.isFinite(score)) payload.score = Math.round(score);
    this.enqueueGa(payload);
  }

  trackAd(placement: string, stage: AnalyticsAdStage): void {
    if (this.backend === 'gameanalytics') {
      this.enqueueGa({
        category: 'design',
        event_id: `ad:${sanitizeGaPart(placement, 24)}:${sanitizeGaPart(stage, 16)}`,
      });
      if (stage === 'complete' || stage === 'blocked' || stage === 'error') void this.flush(false);
    } else if (this.backend === 'yandex_metrica') {
      this.sendYmGoal(`${this.prefix}_ad_event`, { placement, stage });
    }
  }

  trackMidgame(shown: boolean): void {
    if (this.backend === 'gameanalytics') {
      this.enqueueGa({ category: 'design', event_id: `ad:midgame:${shown ? 'shown' : 'skipped'}` });
    } else if (this.backend === 'yandex_metrica') {
      this.sendYmGoal(`${this.prefix}_midgame_ad`, { shown });
    }
  }

  trackError(type: ClientErrorType, message: string, phase?: string): void {
    const cleanMsg = String(message || type).slice(0, 300);
    const summary = `[${type}${phase ? `@${phase}` : ''}] ${cleanMsg.slice(0, 120)}`;
    if (!this.recentErrors.includes(summary)) {
      this.recentErrors.push(summary);
      if (this.recentErrors.length > 3) this.recentErrors.shift();
    }

    if (this.backend === 'none') return;
    if (this.errorCount >= MAX_ERRORS_PER_SESSION) return;
    const key = `${type}:${cleanMsg.slice(0, 80)}`;
    if (this.sentErrorKeys.has(key)) return;
    this.sentErrorKeys.add(key);
    this.errorCount += 1;

    const fullMsg = `[${type}${phase ? ` @ ${phase}` : ''}] ${cleanMsg}`.slice(0, 512);
    if (this.backend === 'gameanalytics') {
      this.enqueueGa({
        category: 'error',
        severity: type === 'webgl_lost' ? 'warning' : 'error',
        message: fullMsg,
      });
      void this.flush(false);
    } else if (this.backend === 'yandex_metrica') {
      this.sendYmGoal(`${this.prefix}_error`, { type, phase: phase ?? 'runtime', msg: cleanMsg.slice(0, 120) });
    }
  }

  resetForTest(): void {
    if (this.flushTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    this.backend = 'none';
    this.cfg = null;
    this.initialized = false;
    this.gaEnabled = false;
    this.gaInitPromise = null;
    this.gaTsOffsetSec = 0;
    this.queue = [];
    this.sentErrorKeys.clear();
    this.errorCount = 0;
    this.recentErrors = [];
    this.sessionEnded = false;
  }
}

export function createAnalytics(opts: AnalyticsOptions): PlatformAnalytics {
  return new PlatformAnalytics(opts);
}
