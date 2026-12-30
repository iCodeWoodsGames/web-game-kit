export type ClientErrorType = 'pageerror' | 'unhandledrejection' | 'webgl_lost' | 'react_error' | 'runtime';
/** Adds one line to the short recent-error list the feedback slip shows: no repeats, newest three. */
export declare function rememberError(list: string[], type: string, message: string, phase?: string): void;
export declare function listenForPageErrors(report: (type: ClientErrorType, message: string, phase: string) => void, getPhase?: () => string): void;
