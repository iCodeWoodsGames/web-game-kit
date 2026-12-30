/**
 * What every feedback sender shares: the note's limits, scrubbing and fields. No URL and no network code here, so a Y8,
 * GamePix or Playgama bundle can import it (#29).
 */
export const FEEDBACK_EVENT_NAME = 'feedback';
export const FEEDBACK_MAX_CHARS = 300;
export const FEEDBACK_MIN_INTERVAL_MS = 60_000;
export const FEEDBACK_MAX_PER_SESSION = 5;
export const FEEDBACK_KINDS = ['bug', 'idea', 'praise'];
const EMAIL_RE = /[^\s@<>()[\]"',;:]+@[^\s@<>()[\]"',;:]+\.[^\s@<>()[\]"',;:]+/gi;
const SCHEME_URL_RE = /\b(?:https?|ftp|wss?):\/\/\S+/gi;
const WWW_RE = /\bwww\.\S+/gi;
const BARE_DOMAIN_RE = /\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|gg|me|co|app|dev|xyz|info|biz|tv|ly|link|site|online|ru|cn|br|es|pt|uk|de|fr|us|ca|au|in|jp|kr|su|top|club|vip|cc)\b(?:\/\S*)?/gi;
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g;
/**
 * Makes a player's note safe to send: control and bidi characters become spaces, e-mail-like strings become `[email]`
 * and links `[link]`, whitespace collapses, and the result is cut to `maxChars` characters (whole code points).
 */
export function scrubFeedbackMessage(raw, maxChars = FEEDBACK_MAX_CHARS) {
    const cleaned = String(raw ?? '')
        .replace(CONTROL_RE, ' ')
        .replace(EMAIL_RE, '[email]')
        .replace(SCHEME_URL_RE, '[link]')
        .replace(WWW_RE, '[link]')
        .replace(BARE_DOMAIN_RE, '[link]')
        .replace(/\s+/g, ' ')
        .trim();
    return Array.from(cleaned).slice(0, Math.max(0, maxChars)).join('').trim();
}
function currentViewport() {
    return typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'unknown';
}
function clip(value, max = 64) {
    return String(value).slice(0, max);
}
/**
 * One sender per page load. It enforces one message a minute and five a session; a failed send gives its slot back so
 * the player can retry. Only messages with text after scrubbing are sent.
 */
export function createNoteSender(opts) {
    const now = opts.now ?? Date.now;
    const minIntervalMs = opts.minIntervalMs ?? FEEDBACK_MIN_INTERVAL_MS;
    const maxPerSession = opts.maxPerSession ?? FEEDBACK_MAX_PER_SESSION;
    const sentAt = [];
    let inFlight = false;
    const cooldownRemainingMs = () => {
        const last = sentAt[sentAt.length - 1];
        return last === undefined ? 0 : Math.max(0, last + minIntervalMs - now());
    };
    const blockedReason = () => {
        if (!opts.enabled())
            return 'disabled';
        if (inFlight)
            return 'busy';
        if (sentAt.length >= maxPerSession)
            return 'session-limit';
        if (cooldownRemainingMs() > 0)
            return 'cooldown';
        return null;
    };
    const send = async (msg) => {
        const blocked = blockedReason();
        if (blocked)
            return { ok: false, reason: blocked };
        const message = scrubFeedbackMessage(msg.message, opts.maxChars);
        if (!message)
            return { ok: false, reason: 'empty' };
        const kind = FEEDBACK_KINDS.includes(msg.kind) ? msg.kind : 'bug';
        const data = {
            kind,
            message,
            game: clip(opts.gameId),
            version: clip(opts.version),
            locale: clip(msg.locale, 16),
            screen: clip(msg.screen ?? currentViewport(), 16),
            portal: opts.portal,
        };
        inFlight = true;
        sentAt.push(now());
        let ok = false;
        try {
            ok = await opts.deliver(data);
        }
        catch {
            ok = false;
        }
        finally {
            inFlight = false;
        }
        if (!ok) {
            sentAt.pop();
            return { ok: false, reason: 'failed' };
        }
        return { ok: true, sent: sentAt.length, remaining: maxPerSession - sentAt.length };
    };
    return {
        get enabled() {
            return opts.enabled();
        },
        blockedReason,
        cooldownRemainingMs,
        sentCount: () => sentAt.length,
        send,
    };
}
