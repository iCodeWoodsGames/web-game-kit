// A guest's Bridge storage is this browser's localStorage under the same names, so these two must differ.
const JOURNAL_KEY = 'web-game-kit:late-save';
/** Stored through Bridge with a merged save: the last session that save already contains. */
export const LATE_ID_KEY = 'web-game-kit:late-id';
function readLocal(key) {
    try {
        return localStorage.getItem(key);
    }
    catch {
        return null;
    }
}
function readJournal() {
    try {
        const sessions = JSON.parse(readLocal(JOURNAL_KEY) ?? '[]');
        return Array.isArray(sessions) ? sessions.filter((s) => s?.id && s.from && s.now) : [];
    }
    catch {
        return [];
    }
}
/**
 * Sessions played before Playgama's storage answered, kept in localStorage apart from the game's own keys: Bridge
 * removes those once a signed-in player's cloud save loads. Each is added to the player's save exactly once.
 */
export class LateSessions {
    sessions = readJournal();
    current = null;
    /** What a session without the player's save begins with: the last late session, else what this browser holds. */
    start = {};
    keys;
    merge;
    constructor(keys, merge) {
        this.keys = keys;
        this.merge = merge;
        const last = this.sessions.at(-1)?.now;
        for (const key of keys)
            this.start[key] = last?.[key] ?? (last && key in last ? null : readLocal(key));
    }
    has(key) {
        return this.keys.includes(key);
    }
    get lastId() {
        return this.sessions.at(-1)?.id;
    }
    record(key, value) {
        if (!this.current) {
            const last = this.sessions.at(-1);
            if (last && !last.sent) {
                this.current = last;
            }
            else {
                this.current = { id: `${Date.now()}-${Math.random()}`, from: this.start, now: { ...this.start } };
                this.sessions.push(this.current);
            }
        }
        this.current.now[key] = value;
        return this.write();
    }
    /** `saved` with every session added that it does not contain yet, going by the `id` stored with it. */
    addTo(saved, id, running) {
        const due = this.sessions.slice(this.sessions.findIndex((s) => s.id === id) + 1);
        if (running && !this.current)
            due.push({ from: this.start, now: this.start });
        return due.reduce((values, { from, now }, i) => {
            const merged = this.merge({ saved: { ...values }, from: { ...from }, now: { ...now }, running: running && i === due.length - 1 });
            return Object.fromEntries(this.keys.map((key) => [key, merged[key] === undefined ? values[key] : merged[key]]));
        }, saved);
    }
    markSent() {
        for (const session of this.sessions)
            session.sent = true;
        this.write();
    }
    clear() {
        try {
            localStorage.removeItem(JOURNAL_KEY);
        }
        catch {
            // blocked: nothing was kept
        }
    }
    write() {
        const text = JSON.stringify(this.sessions);
        try {
            localStorage.setItem(JOURNAL_KEY, text);
        }
        catch {
            // full or blocked: the read below tells which
        }
        const stored = readLocal(JOURNAL_KEY);
        if (stored === null)
            return 'session';
        return stored === text ? 'saved' : 'failed';
    }
}
