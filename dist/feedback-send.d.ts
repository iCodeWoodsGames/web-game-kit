import type { PortalProvider, PortalTarget } from './portal.js';
/**
 * One-tap in-game feedback (#5): a player's short note goes, only when they press Send, as one cookie-free custom
 * event to the studio's Umami Cloud website — the one the funnels use (Studio HQ L-0090) — where agents read it through
 * the read-only share link at $0. The kit renders nothing: each game draws its own 🐞 dialog with
 * `getFeedbackFormStrings()` and calls `sender.send()`.
 *
 * Kept out of the package root so a Y8 or GamePix bundle never carries the endpoint URL (the pack audit rejects it).
 */
/** The studio's shared Umami website (public: it ships in every build; Studio HQ L-0090, 963239327/studio-hq#7). */
export declare const STUDIO_UMAMI_WEBSITE_ID = "0be078b4-5724-40d2-b13c-160a5840fa8a";
export declare const UMAMI_SEND_ENDPOINT = "https://cloud.umami.is/api/send";
export declare const FEEDBACK_EVENT_NAME = "feedback";
export declare const FEEDBACK_MAX_CHARS = 300;
export declare const FEEDBACK_MIN_INTERVAL_MS = 60000;
export declare const FEEDBACK_MAX_PER_SESSION = 5;
export type FeedbackKind = 'bug' | 'idea' | 'praise';
export declare const FEEDBACK_KINDS: readonly FeedbackKind[];
/**
 * Makes a player's note safe to send: control and bidi characters become spaces, e-mail-like strings become `[email]`
 * and links `[link]`, whitespace collapses, and the result is cut to `maxChars` characters (whole code points).
 */
export declare function scrubFeedbackMessage(raw: string, maxChars?: number): string;
/**
 * Where a typed note may be sent. Never on Y8 (no network calls), GamePix (no external analytics), Playhop (Yandex Metrica only) or Poki while its
 * zero-external rule holds (the default); CrazyGames, itch.io and Game Jolt allow cookie-free analytics calls.
 * Local `dev` builds stay silent unless `allowDev` is set for a deliberate test.
 */
export declare function supportsFeedbackSend(target: PortalTarget, provider: PortalProvider, opts?: {
    pokiZeroExternal?: boolean;
    allowDev?: boolean;
}): boolean;
/** Posts one JSON body; resolves true when the server accepted it. Swap in a fake for tests. */
export type FeedbackTransport = (url: string, body: string) => Promise<boolean>;
export declare const fetchFeedbackTransport: FeedbackTransport;
export interface FeedbackSenderOptions {
    /** The game's id, e.g. `'mini-mart-rush'` (the Studio HQ product id). */
    gameId: string;
    version: string;
    target: PortalTarget;
    provider: PortalProvider;
    /** False switches sending off, e.g. in `?e2e=1` runs; the dialog then keeps the copy-only slip. */
    enabled?: boolean;
    pokiZeroExternal?: boolean;
    allowDev?: boolean;
    websiteId?: string;
    endpoint?: string;
    transport?: FeedbackTransport;
    now?: () => number;
    maxChars?: number;
    minIntervalMs?: number;
    maxPerSession?: number;
}
export interface FeedbackMessage {
    kind: FeedbackKind;
    message: string;
    /** The language the game is shown in, e.g. `'pt'`. */
    locale: string;
    /** Viewport as `WIDTHxHEIGHT`; read from `window` when omitted. */
    screen?: string;
}
export type FeedbackBlockReason = 'disabled' | 'busy' | 'cooldown' | 'session-limit';
export type FeedbackSendResult = {
    ok: true;
    sent: number;
    remaining: number;
} | {
    ok: false;
    reason: FeedbackBlockReason | 'empty' | 'failed';
};
export interface FeedbackSender {
    /** True when this build and channel may send at all; when false, show only the copy-only slip. */
    readonly enabled: boolean;
    /** Why Send would be refused right now, or null when it would go out. */
    blockedReason(): FeedbackBlockReason | null;
    /** Milliseconds until the one-a-minute limit lifts (0 when it already has). */
    cooldownRemainingMs(): number;
    sentCount(): number;
    send(msg: FeedbackMessage): Promise<FeedbackSendResult>;
}
/**
 * One sender per page load. It enforces one message a minute and five a session; a failed send gives its slot back so
 * the player can retry. Only messages with text after scrubbing are sent.
 */
export declare function createFeedbackSender(opts: FeedbackSenderOptions): FeedbackSender;
