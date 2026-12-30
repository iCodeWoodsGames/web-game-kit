import { createNoteSender, FEEDBACK_EVENT_NAME, FEEDBACK_MAX_CHARS, scrubFeedbackMessage, } from './feedback-core.js';
export { FEEDBACK_EVENT_NAME, FEEDBACK_KINDS, FEEDBACK_MAX_CHARS, FEEDBACK_MAX_PER_SESSION, FEEDBACK_MIN_INTERVAL_MS, scrubFeedbackMessage, } from './feedback-core.js';
function windowBridgeAnalytics() {
    const analytics = globalThis.window?.bridge?.analytics;
    return typeof analytics?.send === 'function' ? analytics : undefined;
}
function readDetails(read) {
    const extra = {};
    try {
        for (const [name, value] of Object.entries(read?.() ?? {})) {
            const text = scrubFeedbackMessage(value, FEEDBACK_MAX_CHARS);
            if (text)
                extra[name] = text;
        }
    }
    catch {
        // A note without its details is better than no note.
    }
    return extra;
}
/**
 * The feedback sender for Playgama, which allows no request of our own (#29): one `feedback` event through Bridge's
 * analytics, read in the Playgama console. Same limits, scrubbing and fields as `createFeedbackSender`, without its URL.
 */
export function createBridgeFeedbackSender(opts) {
    const analytics = opts.analytics ?? windowBridgeAnalytics;
    const sendThroughBridge = async (data) => {
        // Present: `enabled` was checked in this same tick.
        analytics().send(FEEDBACK_EVENT_NAME, data);
        return true;
    };
    const deliver = opts.deliver ?? sendThroughBridge;
    return createNoteSender({
        gameId: opts.gameId,
        version: opts.version,
        portal: opts.portal ?? 'playgama',
        // Asked each time: a slow Bridge can attach after the sender was made.
        enabled: () => opts.enabled !== false && (opts.deliver !== undefined || analytics() !== undefined),
        now: opts.now,
        deliver: (data) => deliver({ ...readDetails(opts.details), ...data }),
    });
}
