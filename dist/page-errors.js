const MAX_RECENT_ERRORS = 3;
/** Adds one line to the short recent-error list the feedback slip shows: no repeats, newest three. */
export function rememberError(list, type, message, phase) {
    const summary = `[${type}${phase ? `@${phase}` : ''}] ${String(message || type).slice(0, 120)}`;
    if (list.includes(summary))
        return;
    list.push(summary);
    if (list.length > MAX_RECENT_ERRORS)
        list.shift();
}
export function listenForPageErrors(report, getPhase) {
    window.addEventListener('error', (ev) => {
        report('pageerror', ev.message || 'Unhandled error', getPhase?.() ?? 'runtime');
    });
    window.addEventListener('unhandledrejection', (ev) => {
        const reason = ev.reason instanceof Error ? ev.reason.message : String(ev.reason ?? 'Unhandled rejection');
        report('unhandledrejection', reason, getPhase?.() ?? 'runtime');
    });
}
