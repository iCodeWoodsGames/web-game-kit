import type { SaveOutcome } from './portal.js';

/** One value per `storageKeys` entry; `null` where nothing is stored. */
export type SaveValues = Record<string, string | null>;

/** A session that began before the player's save had loaded, and the save it has to be added to. */
export interface LateSave {
  /** The player's save, as Playgama holds it. */
  saved: SaveValues;
  /** What the session began with. */
  from: SaveValues;
  /** What the session last stored. */
  now: SaveValues;
  /**
   * True when it is the session on screen: load the returned values into the running game, and include progress it has
   * not stored yet. False during `init()`, for a session of an earlier visit: only return the values.
   */
  running: boolean;
}

/** Adds what changed between `from` and `now` to `saved`. A key left out of the result keeps its `saved` value. */
export type MergeLateSave = (late: LateSave) => SaveValues;

interface Session {
  id: string;
  from: SaveValues;
  now: SaveValues;
  /** Its merge was handed to Bridge, which may have stored it even if no answer came. */
  sent?: boolean;
}

// A guest's Bridge storage is this browser's localStorage under the same names, so these two must differ.
const JOURNAL_KEY = 'web-game-kit:late-save';
/** Stored through Bridge with a merged save: the last session that save already contains. */
export const LATE_ID_KEY = 'web-game-kit:late-id';

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readJournal(): Session[] {
  try {
    const sessions: unknown = JSON.parse(readLocal(JOURNAL_KEY) ?? '[]');
    return Array.isArray(sessions) ? sessions.filter((s) => s?.id && s.from && s.now) : [];
  } catch {
    return [];
  }
}

/**
 * Sessions played before Playgama's storage answered, kept in localStorage apart from the game's own keys: Bridge
 * removes those once a signed-in player's cloud save loads. Each is added to the player's save exactly once.
 */
export class LateSessions {
  private readonly sessions = readJournal();
  private current: Session | null = null;
  /** What a session without the player's save begins with: the last late session, else what this browser holds. */
  readonly start: SaveValues = {};

  readonly keys: readonly string[];
  private readonly merge: MergeLateSave;

  constructor(keys: readonly string[], merge: MergeLateSave) {
    this.keys = keys;
    this.merge = merge;
    const last = this.sessions.at(-1)?.now;
    for (const key of keys) this.start[key] = last?.[key] ?? (last && key in last ? null : readLocal(key));
  }

  has(key: string): boolean {
    return this.keys.includes(key);
  }

  get lastId(): string | undefined {
    return this.sessions.at(-1)?.id;
  }

  record(key: string, value: string | null): SaveOutcome {
    if (!this.current) {
      const last = this.sessions.at(-1);
      if (last && !last.sent) {
        this.current = last;
      } else {
        this.current = { id: `${Date.now()}-${Math.random()}`, from: this.start, now: { ...this.start } };
        this.sessions.push(this.current);
      }
    }
    this.current.now[key] = value;
    return this.write();
  }

  /** `saved` with every session added that it does not contain yet, going by the `id` stored with it. */
  addTo(saved: SaveValues, id: string | null, running: boolean): SaveValues {
    const due: Array<Pick<Session, 'from' | 'now'>> = this.sessions.slice(this.sessions.findIndex((s) => s.id === id) + 1);
    if (running && !this.current) due.push({ from: this.start, now: this.start });
    return due.reduce<SaveValues>((values, { from, now }, i) => {
      const merged = this.merge({ saved: { ...values }, from: { ...from }, now: { ...now }, running: running && i === due.length - 1 });
      return Object.fromEntries(this.keys.map((key) => [key, merged[key] === undefined ? values[key]! : merged[key]]));
    }, saved);
  }

  markSent(): void {
    for (const session of this.sessions) session.sent = true;
    this.write();
  }

  clear(): void {
    try {
      localStorage.removeItem(JOURNAL_KEY);
    } catch {
      // blocked: nothing was kept
    }
  }

  private write(): SaveOutcome {
    const text = JSON.stringify(this.sessions);
    try {
      localStorage.setItem(JOURNAL_KEY, text);
    } catch {
      // full or blocked: the read below tells which
    }
    const stored = readLocal(JOURNAL_KEY);
    if (stored === null) return 'session';
    return stored === text ? 'saved' : 'failed';
  }
}
