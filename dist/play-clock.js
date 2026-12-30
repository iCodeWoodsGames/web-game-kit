const MINUTES = [1, 3, 5, 10, 20];
const TICK_MS = 1_000;
/** A visible page ticks every second, so a longer gap means the device slept: `performance.now()` may include it. */
const MAX_GAP_MS = 5_000;
const IDLE_MS = 5 * 60_000;
const MIN_REPORT_MS = 5_000;
const MAX_HIDE_REPORTS = 10;
const INPUTS = ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'touchmove', 'wheel'];
/**
 * Counts the seconds a player is active and hands them to the game's `track`; it has no network code and stores nothing.
 * Create one per page load. See "Play clock" in README.md for the events and their limits.
 */
export function createPlayClock({ track, at }) {
    let running = false;
    let started = false;
    let last = 0;
    let activeMs = 0;
    let reportedMs = 0;
    let sinceInputMs = 0;
    let nextMinute = 0;
    let hideReports = 0;
    const send = (event, data) => {
        try {
            track(event, data);
        }
        catch {
            // Statistics must never break the game.
        }
    };
    const report = () => {
        const unreportedMs = activeMs - reportedMs;
        if (unreportedMs < MIN_REPORT_MS)
            return false;
        const s = Math.floor(unreportedMs / 1000);
        reportedMs += s * 1000;
        const data = { s };
        try {
            if (at)
                data.at = at();
        }
        catch {
            // The seconds still count without their place.
        }
        send('play_time', data);
        return true;
    };
    const count = () => {
        if (!running)
            return;
        const now = performance.now();
        const gap = now - last;
        last = now;
        if (gap > MAX_GAP_MS)
            return;
        const added = Math.min(gap, IDLE_MS - sinceInputMs);
        sinceInputMs += added;
        activeMs += added;
        if (activeMs >= MINUTES[nextMinute] * 60_000) {
            send('play_min', { m: MINUTES[nextMinute++] });
            report();
        }
    };
    const resume = () => {
        if (running || document.visibilityState === 'hidden')
            return;
        running = true;
        last = performance.now();
        if (started)
            return;
        started = true;
        send('play_min', { m: 0 });
    };
    const pause = () => {
        count();
        running = false;
        if (hideReports < MAX_HIDE_REPORTS && report())
            hideReports++;
    };
    const onVisibility = () => (document.visibilityState === 'hidden' ? pause() : resume());
    const onInput = () => {
        count();
        sinceInputMs = 0;
    };
    const inputOptions = { capture: true, passive: true };
    const timer = window.setInterval(count, TICK_MS);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', pause);
    window.addEventListener('pageshow', resume);
    for (const type of INPUTS)
        window.addEventListener(type, onInput, inputOptions);
    resume();
    return {
        stop() {
            running = false;
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener('pagehide', pause);
            window.removeEventListener('pageshow', resume);
            for (const type of INPUTS)
                window.removeEventListener(type, onInput, inputOptions);
        },
    };
}
