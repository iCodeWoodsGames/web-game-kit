import { type FeedbackSender } from './feedback-core.js';
import type { PortalProvider, PortalTarget } from './portal.js';
export { FEEDBACK_EVENT_NAME, FEEDBACK_KINDS, FEEDBACK_MAX_CHARS, FEEDBACK_MAX_PER_SESSION, FEEDBACK_MIN_INTERVAL_MS, scrubFeedbackMessage, } from './feedback-core.js';
export type { FeedbackBlockReason, FeedbackKind, FeedbackMessage, FeedbackSender, FeedbackSendResult, } from './feedback-core.js';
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
/** The sender for channels that allow a cookie-free analytics call; limits and scrubbing are in `createNoteSender`. */
export declare function createFeedbackSender(opts: FeedbackSenderOptions): FeedbackSender;
