import {
  createNoteSender,
  FEEDBACK_EVENT_NAME,
  FEEDBACK_MAX_CHARS,
  scrubFeedbackMessage,
  type FeedbackNoteData,
  type FeedbackSender,
} from './feedback-core.js';

export {
  FEEDBACK_EVENT_NAME,
  FEEDBACK_KINDS,
  FEEDBACK_MAX_CHARS,
  FEEDBACK_MAX_PER_SESSION,
  FEEDBACK_MIN_INTERVAL_MS,
  scrubFeedbackMessage,
} from './feedback-core.js';
export type {
  FeedbackBlockReason,
  FeedbackKind,
  FeedbackMessage,
  FeedbackNoteData,
  FeedbackSender,
  FeedbackSendResult,
} from './feedback-core.js';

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

function windowBridgeAnalytics(): BridgeAnalytics | undefined {
  const analytics = globalThis.window?.bridge?.analytics;
  return typeof analytics?.send === 'function' ? (analytics as BridgeAnalytics) : undefined;
}

function readDetails(read: BridgeFeedbackSenderOptions['details']): Record<string, string> {
  const extra: Record<string, string> = {};
  try {
    for (const [name, value] of Object.entries(read?.() ?? {})) {
      const text = scrubFeedbackMessage(value, FEEDBACK_MAX_CHARS);
      if (text) extra[name] = text;
    }
  } catch {
    // A note without its details is better than no note.
  }
  return extra;
}

/**
 * The feedback sender for Playgama, which allows no request of our own (#29): one `feedback` event through Bridge's
 * analytics, read in the Playgama console. Same limits, scrubbing and fields as `createFeedbackSender`, without its URL.
 */
export function createBridgeFeedbackSender(opts: BridgeFeedbackSenderOptions): FeedbackSender {
  const analytics = opts.analytics ?? windowBridgeAnalytics;
  const sendThroughBridge = async (data: FeedbackNoteData): Promise<boolean> => {
    // Present: `enabled` was checked in this same tick.
    analytics()!.send(FEEDBACK_EVENT_NAME, data);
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
