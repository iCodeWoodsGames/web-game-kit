export type PlayClockEvent = 'play_min' | 'play_time';
export interface PlayClockOptions {
    /** The game's own sender: it adds its event prefix and must deliver during `pagehide` (`fetch` with `keepalive`). */
    track: (event: PlayClockEvent, data: Record<string, string | number>) => void;
    /** Where the player is now, from a short fixed list of the game's own steps. Read when a `play_time` is sent. */
    at?: () => string;
}
export interface PlayClock {
    /** Stops counting for good and sends nothing more, not even the unreported seconds. */
    stop(): void;
}
/**
 * Counts the seconds a player is active and hands them to the game's `track`; it has no network code and stores nothing.
 * Create one per page load. See "Play clock" in README.md for the events and their limits.
 */
export declare function createPlayClock({ track, at }: PlayClockOptions): PlayClock;
