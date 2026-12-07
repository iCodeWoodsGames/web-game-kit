import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { TestContext } from 'node:test';

/** Repo-local, gitignored folder for file-system fixtures, so tests never write to the OS temp dir. */
export function scratchDir(): string {
  const dir = path.join(import.meta.dirname, '.scratch');
  mkdirSync(dir, { recursive: true });
  return dir;
}

const savedGlobals = new WeakMap<TestContext, Map<string, PropertyDescriptor | undefined>>();

/**
 * Replaces globals (window, document, localStorage, fetch, …) for one test and restores them when it ends.
 * Node defines some of them as getters (navigator, crypto, and localStorage on Node >= 25, which warns when read
 * without a flag), so the original property descriptor is restored, not just the value. `undefined` hides a global
 * from `typeof x !== 'undefined'` checks.
 */
export function stubGlobals(t: TestContext, values: Record<string, unknown>): void {
  let saved = savedGlobals.get(t);
  if (!saved) {
    const originals = new Map<string, PropertyDescriptor | undefined>();
    savedGlobals.set(t, originals);
    t.after(() => {
      for (const [key, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else delete (globalThis as Record<string, unknown>)[key];
      }
    });
    saved = originals;
  }
  for (const [key, value] of Object.entries(values)) {
    if (!saved.has(key)) saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, enumerable: true, writable: true });
  }
}

/** In-memory stand-in for `localStorage` / `sessionStorage`. */
export class MemoryStorage {
  readonly data = new Map<string, string>();

  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.data.set(key, String(value));
  }

  removeItem(key: string): void {
    this.data.delete(key);
  }
}

/** Storage that throws like a cookie-blocked portal iframe or Safari private mode. */
export const blockedStorage = {
  getItem(): never {
    throw new Error('SecurityError: storage is blocked');
  },
  setItem(): never {
    throw new Error('SecurityError: storage is blocked');
  },
  removeItem(): never {
    throw new Error('SecurityError: storage is blocked');
  },
};

/**
 * Lets fire-and-forget async work (e.g. WebCrypto signing before a `fetch`) finish: turns the event loop until
 * `check()` passes. Fails after 5 s instead of hanging; it never waits once the condition holds.
 */
export async function waitFor(check: () => boolean, what: string): Promise<void> {
  const deadline = performance.now() + 5_000;
  while (!check()) {
    if (performance.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/** Hides the developer's GA_* / YM_* variables from web-game-pack for one test and drops any the test sets. */
export function withoutAnalyticsEnv(t: TestContext): void {
  const isAnalyticsKey = (key: string) => /^(GA|YM)_/.test(key);
  const saved = Object.entries(process.env).filter(([key]) => isAnalyticsKey(key));
  for (const [key] of saved) delete process.env[key];
  t.after(() => {
    for (const key of Object.keys(process.env)) if (isAnalyticsKey(key)) delete process.env[key];
    for (const [key, value] of saved) process.env[key] = value;
  });
}
