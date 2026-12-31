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
/** Stored through Bridge with a merged save: the last session that save already contains. */
export declare const LATE_ID_KEY = "web-game-kit:late-id";
/**
 * Sessions played before Playgama's storage answered, kept in localStorage apart from the game's own keys: Bridge
 * removes those once a signed-in player's cloud save loads. Each is added to the player's save exactly once.
 */
export declare class LateSessions {
    private readonly sessions;
    private current;
    /** What a session without the player's save begins with: the last late session, else what this browser holds. */
    readonly start: SaveValues;
    readonly keys: readonly string[];
    private readonly merge;
    constructor(keys: readonly string[], merge: MergeLateSave);
    has(key: string): boolean;
    get lastId(): string | undefined;
    record(key: string, value: string | null): SaveOutcome;
    /** `saved` with every session added that it does not contain yet, going by the `id` stored with it. */
    addTo(saved: SaveValues, id: string | null, running: boolean): SaveValues;
    markSent(): void;
    clear(): void;
    private write;
}
