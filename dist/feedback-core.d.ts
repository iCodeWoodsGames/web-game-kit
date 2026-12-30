/**
 * What every feedback sender shares: the note's limits, scrubbing and fields. No URL and no network code here, so a Y8,
 * GamePix or Playgama bundle can import it (#29).
 */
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
export interface FeedbackNoteData extends Record<string, string> {
    kind: FeedbackKind;
    message: string;
    game: string;
    version: string;
    locale: string;
    screen: string;
    portal: string;
}
export interface NoteSenderOptions {
    gameId: string;
    version: string;
    portal: string;
    enabled: () => boolean;
    /** Resolves true when the note arrived; false or a throw gives the slot back. */
    deliver: (data: FeedbackNoteData) => Promise<boolean>;
    now?: () => number;
    maxChars?: number;
    minIntervalMs?: number;
    maxPerSession?: number;
}
/**
 * One sender per page load. It enforces one message a minute and five a session; a failed send gives its slot back so
 * the player can retry. Only messages with text after scrubbing are sent.
 */
export declare function createNoteSender(opts: NoteSenderOptions): FeedbackSender;
