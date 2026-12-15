/**
 * One-tap in-game feedback (#5): a player's short note goes, only when they press Send, as one cookie-free custom
 * event to the studio's Umami Cloud website — the one the funnels use (Studio HQ L-0090) — where agents read it through
 * the read-only share link at $0. The kit renders nothing: each game draws its own 🐞 dialog with
 * `getFeedbackFormStrings()` and calls `sender.send()`.
 *
 * Kept out of the package root so a Y8 or GamePix bundle never carries the endpoint URL (the pack audit rejects it).
 */
/** The studio's shared Umami website (public: it ships in every build; Studio HQ L-0090, 963239327/studio-hq#7). */
export const STUDIO_UMAMI_WEBSITE_ID = '0be078b4-5724-40d2-b13c-160a5840fa8a';
export const UMAMI_SEND_ENDPOINT = 'https://cloud.umami.is/api/send';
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
/**
 * Where a typed note may be sent. Never on Y8 (no network calls), GamePix (no external analytics), Playhop (Yandex Metrica only) or Poki while its
 * zero-external rule holds (the default); CrazyGames, itch.io and Game Jolt allow cookie-free analytics calls.
 * Local `dev` builds stay silent unless `allowDev` is set for a deliberate test.
 */
export function supportsFeedbackSend(target, provider, opts) {
    if (target === 'y8' || provider === 'y8')
        return false;
    if (target === 'gamepix' || provider === 'gamepix')
        return false;
    if (target === 'gamedistribution' || provider === 'gamedistribution')
        return false;
    if (target === 'gamemonetize' || provider === 'gamemonetize')
        return false;
    if (target === 'playgama' || provider === 'playgama')
        return false;
    if (target === 'playhop' || provider === 'playhop')
        return false;
    if (target === 'poki' || provider === 'poki')
        return opts?.pokiZeroExternal === false;
    if (target === 'dev')
        return opts?.allowDev === true;
    return true;
}
export const fetchFeedbackTransport = async (url, body) => {
    if (typeof fetch !== 'function')
        return false;
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
        credentials: 'omit',
    });
    return res.ok;
};
function currentViewport() {
    return typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'unknown';
}
function currentPage() {
    if (typeof window === 'undefined')
        return { hostname: '', url: '/', screen: '' };
    const loc = window.location;
    const scr = window.screen;
    return {
        hostname: loc?.hostname ?? '',
        url: loc?.pathname || '/',
        screen: scr ? `${scr.width}x${scr.height}` : '',
    };
}
function clip(value, max = 64) {
    return String(value).slice(0, max);
}
/**
 * One sender per page load. It enforces one message a minute and five a session; a failed send gives its slot back so
 * the player can retry. Only messages with text after scrubbing are sent.
 */
export function createFeedbackSender(opts) {
    const now = opts.now ?? Date.now;
    const transport = opts.transport ?? fetchFeedbackTransport;
    const endpoint = opts.endpoint ?? UMAMI_SEND_ENDPOINT;
    const websiteId = opts.websiteId ?? STUDIO_UMAMI_WEBSITE_ID;
    const maxChars = opts.maxChars ?? FEEDBACK_MAX_CHARS;
    const minIntervalMs = opts.minIntervalMs ?? FEEDBACK_MIN_INTERVAL_MS;
    const maxPerSession = opts.maxPerSession ?? FEEDBACK_MAX_PER_SESSION;
    const enabled = opts.enabled !== false &&
        websiteId.length > 0 &&
        supportsFeedbackSend(opts.target, opts.provider, { pokiZeroExternal: opts.pokiZeroExternal, allowDev: opts.allowDev });
    const sentAt = [];
    let inFlight = false;
    const cooldownRemainingMs = () => {
        const last = sentAt[sentAt.length - 1];
        return last === undefined ? 0 : Math.max(0, last + minIntervalMs - now());
    };
    const blockedReason = () => {
        if (!enabled)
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
        const message = scrubFeedbackMessage(msg.message, maxChars);
        if (!message)
            return { ok: false, reason: 'empty' };
        const kind = FEEDBACK_KINDS.includes(msg.kind) ? msg.kind : 'bug';
        const page = currentPage();
        const body = JSON.stringify({
            type: 'event',
            payload: {
                website: websiteId,
                hostname: page.hostname,
                screen: page.screen,
                url: page.url,
                referrer: '',
                name: FEEDBACK_EVENT_NAME,
                data: {
                    kind,
                    message,
                    game: clip(opts.gameId),
                    version: clip(opts.version),
                    locale: clip(msg.locale, 16),
                    screen: clip(msg.screen ?? currentViewport(), 16),
                    portal: opts.target,
                },
            },
        });
        inFlight = true;
        sentAt.push(now());
        let ok = false;
        try {
            ok = await transport(endpoint, body);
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
        enabled,
        blockedReason,
        cooldownRemainingMs,
        sentCount: () => sentAt.length,
        send,
    };
}
