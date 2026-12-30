import { type FeedbackNoteData, type FeedbackSender } from './feedback-core.js';
export { FEEDBACK_EVENT_NAME, FEEDBACK_KINDS, FEEDBACK_MAX_CHARS, FEEDBACK_MAX_PER_SESSION, FEEDBACK_MIN_INTERVAL_MS, scrubFeedbackMessage, } from './feedback-core.js';
export type { FeedbackBlockReason, FeedbackKind, FeedbackMessage, FeedbackNoteData, FeedbackSender, FeedbackSendResult, } from './feedback-core.js';
export interface BridgeAnalytics {
    send(name: string, data?: Record<string, string>): unknown;
}
export interface BridgeFeedbackSenderOptions {
    /** The game's id, e.g. `'mini-mart-rush'` (the Studio HQ product id). */
    gameId: string;
    version: string;
    /** False switches sending off, e.g. in `?e2e=1` runs. */
    enabled?: boolean;
    /** Value of the note's `portal` field. */
    portal?: string;
    /** Sends the note some other way than Bridge (e.g. to the page that frames the game); true when it arrived. */
    deliver?: (data: FeedbackNoteData) => Promise<boolean>;
    /** Extra fields for the note, read when it is sent. Scrubbed like the note; they never replace its own fields. */
    details?: () => Record<string, string> | undefined;
    /** Playgama's Bridge analytics module; read from `window.bridge` when omitted. */
    analytics?: () => BridgeAnalytics | undefined;
    now?: () => number;
}
/**
 * The feedback sender for Playgama, which allows no request of our own (#29): one `feedback` event through Bridge's
 * analytics, read in the Playgama console. Same limits, scrubbing and fields as `createFeedbackSender`, without its URL.
 */
export declare function createBridgeFeedbackSender(opts: BridgeFeedbackSenderOptions): FeedbackSender;
