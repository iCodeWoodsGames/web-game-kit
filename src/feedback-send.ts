import { createNoteSender, FEEDBACK_EVENT_NAME, type FeedbackSender } from './feedback-core.js';
import type { PortalProvider, PortalTarget } from './portal.js';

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
  FeedbackSender,
  FeedbackSendResult,
} from './feedback-core.js';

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
/**
 * Where a typed note may be sent. Never on Y8 (no network calls), GamePix (no external analytics), Playhop (Yandex Metrica only) or Poki while its
 * zero-external rule holds (the default); CrazyGames, itch.io and Game Jolt allow cookie-free analytics calls.
 * Local `dev` builds stay silent unless `allowDev` is set for a deliberate test.
 */
export function supportsFeedbackSend(
  target: PortalTarget,
  provider: PortalProvider,
  opts?: { pokiZeroExternal?: boolean; allowDev?: boolean },
): boolean {
  if (target === 'y8' || provider === 'y8') return false;
  if (target === 'gamepix' || provider === 'gamepix') return false;
  if (target === 'gamedistribution' || provider === 'gamedistribution') return false;
  if (target === 'gamemonetize' || provider === 'gamemonetize') return false;
  if (target === 'playgama' || provider === 'playgama') return false;
  if (target === 'playhop' || provider === 'playhop') return false;
  if (target === 'poki' || provider === 'poki') return opts?.pokiZeroExternal === false;
  if (target === 'dev') return opts?.allowDev === true;
  return true;
}

/** Posts one JSON body; resolves true when the server accepted it. Swap in a fake for tests. */
export type FeedbackTransport = (url: string, body: string) => Promise<boolean>;

export const fetchFeedbackTransport: FeedbackTransport = async (url, body) => {
  if (typeof fetch !== 'function') return false;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: true,
    credentials: 'omit',
  });
  return res.ok;
};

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

function currentPage(): { hostname: string; url: string; screen: string } {
  if (typeof window === 'undefined') return { hostname: '', url: '/', screen: '' };
  const loc = window.location;
  const scr = window.screen;
  return {
    hostname: loc?.hostname ?? '',
    url: loc?.pathname || '/',
    screen: scr ? `${scr.width}x${scr.height}` : '',
  };
}

/** The sender for channels that allow a cookie-free analytics call; limits and scrubbing are in `createNoteSender`. */
export function createFeedbackSender(opts: FeedbackSenderOptions): FeedbackSender {
  const transport = opts.transport ?? fetchFeedbackTransport;
  const endpoint = opts.endpoint ?? UMAMI_SEND_ENDPOINT;
  const websiteId = opts.websiteId ?? STUDIO_UMAMI_WEBSITE_ID;
  const enabled =
    opts.enabled !== false &&
    websiteId.length > 0 &&
    supportsFeedbackSend(opts.target, opts.provider, { pokiZeroExternal: opts.pokiZeroExternal, allowDev: opts.allowDev });
  return createNoteSender({
    gameId: opts.gameId,
    version: opts.version,
    portal: opts.target,
    enabled: () => enabled,
    now: opts.now,
    maxChars: opts.maxChars,
    minIntervalMs: opts.minIntervalMs,
    maxPerSession: opts.maxPerSession,
    deliver: (data) => {
      const page = currentPage();
      return transport(endpoint, JSON.stringify({
        type: 'event',
        payload: {
          website: websiteId,
          hostname: page.hostname,
          screen: page.screen,
          url: page.url,
          referrer: '',
          name: FEEDBACK_EVENT_NAME,
          data,
        },
      }));
    },
  });
}
