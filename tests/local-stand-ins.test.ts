import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { auditExternalRequests } from '../bin/pack-portals.mjs';
import { createAnalytics as createKitAnalytics } from '../src/analytics.ts';
import { createAnalytics, resolveAnalyticsBackend } from '../src/analytics-local.ts';
import { createBridgeFeedbackSender, type BridgeFeedbackSenderOptions } from '../src/feedback-bridge.ts';
import { safeStorage } from '../src/portal.ts';
import { MemoryStorage, stubGlobals } from './helpers.ts';

/** Every module an entry pulls in, without comments: what a bundler ships when it drops nothing. */
function bundleText(entry: string, seen = new Set<string>()): string {
  if (seen.has(entry)) return '';
  seen.add(entry);
  const js = ts.transpileModule(readFileSync(entry, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, removeComments: true },
  }).outputText;
  const imports = [...js.matchAll(/from '\.\/([\w-]+)\.js'/g)].map((m) => path.join(path.dirname(entry), `${m[1]}.ts`));
  return js + imports.map((file) => bundleText(file, seen)).join('\n');
}

test('neither stand-in pulls in an address the Y8 audit rejects', () => {
  const src = path.join(import.meta.dirname, '../src');
  for (const entry of ['analytics-local', 'feedback-bridge']) {
    auditExternalRequests(bundleText(path.join(src, `${entry}.ts`)), 'y8');
  }
  // The same walk does find the addresses of the modules they replace.
  for (const entry of ['analytics', 'feedback-send']) {
    assert.throws(() => auditExternalRequests(bundleText(path.join(src, `${entry}.ts`)), 'y8'), /audit rejected/);
  }
});

function pageWindow() {
  const listeners: Array<[string, (ev: unknown) => void]> = [];
  return {
    addEventListener: (type: string, fn: (ev: unknown) => void) => listeners.push([type, fn]),
    fire: (type: string, ev: unknown) => listeners.filter(([name]) => name === type).forEach(([, fn]) => fn(ev)),
  };
}

test('uncaught errors reach the recent-error list once, in the same words as the kit analytics', (t) => {
  const win = pageWindow();
  stubGlobals(t, { window: win, localStorage: new MemoryStorage() });
  const local = createAnalytics({ gamePrefix: 'x' });
  const kit = createKitAnalytics({ gamePrefix: 'x' });
  for (const a of [local, kit]) {
    a.bindGlobalErrorHandlers(() => 'battle');
    a.bindGlobalErrorHandlers(() => 'bound twice');
  }
  win.fire('error', { message: 'boom' });
  win.fire('error', { message: 'boom' });
  win.fire('unhandledrejection', { reason: new Error('no save') });
  assert.deepEqual(local.getRecentErrors(), ['[pageerror@battle] boom', '[unhandledrejection@battle] no save']);
  win.fire('error', { message: '' });
  win.fire('error', { message: 'm'.repeat(200) });
  assert.equal(local.getRecentErrors().length, 3);
  assert.deepEqual(local.getRecentErrors(), kit.getRecentErrors());
  local.resetForTest();
  assert.deepEqual(local.getRecentErrors(), []);
});

test('the local analytics never picks a backend, and accepts every call a game makes', async (t) => {
  stubGlobals(t, { window: undefined, fetch: () => assert.fail('no request may leave') });
  assert.equal(resolveAnalyticsBackend('itch', 'standalone', { gaGameKey: 'k', gaSecretKey: 's' }), 'none');
  const a = createAnalytics();
  a.bindGlobalErrorHandlers();
  assert.equal(a.init(), 'none');
  a.trackEvent();
  a.trackProgression();
  a.trackAd();
  a.trackMidgame();
  await a.flush();
  assert.equal(a.getBackend(), 'none');
});

test('the stats switch is off without a key, and with one keeps the choice under that key', (t) => {
  const local = new MemoryStorage();
  stubGlobals(t, { window: {}, localStorage: local });
  const plain = createAnalytics({ gamePrefix: 'x' });
  plain.setEnabled(true);
  assert.equal(plain.isEnabled(), false);
  assert.equal(local.data.size, 0);

  const opts = { gamePrefix: 'x', localStatsKey: 'x_stats_off' };
  t.after(() => safeStorage.remove('x_stats_off'));
  assert.equal(createAnalytics(opts).isEnabled(), true);
  createAnalytics(opts).setEnabled(false);
  assert.equal(local.getItem('x_stats_off'), '1');
  assert.equal(createAnalytics(opts).isEnabled(), false);
  createAnalytics(opts).setEnabled(true);
  assert.equal(createAnalytics(opts).isEnabled(), true);
});

function bridgeSender(extra: Partial<BridgeFeedbackSenderOptions> = {}) {
  const clock = { t: 1_000_000 };
  const sent: Array<[string, Record<string, string> | undefined]> = [];
  const s = createBridgeFeedbackSender({
    gameId: 'my-game',
    version: '1.2.3',
    analytics: () => ({ send: (name, data) => sent.push([name, data]) }),
    now: () => clock.t,
    ...extra,
  });
  return { s, clock, sent };
}
const note = { kind: 'idea', message: 'More maps, mail a@b.co', locale: 'pt', screen: '800x600' } as const;

test('a note goes out as one Bridge event with the fields the Playgama console already shows', async () => {
  const { s, sent } = bridgeSender();
  assert.deepEqual(await s.send(note), { ok: true, sent: 1, remaining: 4 });
  assert.deepEqual(sent, [['feedback', {
    kind: 'idea', message: 'More maps, mail [email]', game: 'my-game', version: '1.2.3',
    locale: 'pt', screen: '800x600', portal: 'playgama',
  }]]);
});

test('Bridge notes keep the limits of one a minute and five a session; a failed send gives its slot back', async () => {
  let broken = true;
  const { s, clock } = bridgeSender({
    analytics: () => ({ send: () => { if (broken) throw new Error('offline'); } }),
  });
  assert.deepEqual(await s.send(note), { ok: false, reason: 'failed' });
  assert.equal(s.blockedReason(), null);
  broken = false;
  for (let i = 1; i <= 5; i++) {
    assert.equal((await s.send(note)).ok, true);
    if (i < 5) assert.deepEqual(await s.send(note), { ok: false, reason: 'cooldown' });
    clock.t += 60_000;
  }
  assert.deepEqual(await s.send(note), { ok: false, reason: 'session-limit' });
});

test('the sender is disabled while Bridge is missing, and works once a slow Bridge attaches', async (t) => {
  const win: Record<string, unknown> = {};
  const sent: string[] = [];
  stubGlobals(t, { window: win });
  const s = createBridgeFeedbackSender({ gameId: 'g', version: '1' });
  assert.equal(s.enabled, false);
  assert.deepEqual(await s.send(note), { ok: false, reason: 'disabled' });
  win.bridge = { analytics: {} };
  assert.equal(s.enabled, false);
  win.bridge = { analytics: { send: (name: string) => sent.push(name) } };
  assert.equal(s.enabled, true);
  assert.equal((await s.send(note)).ok, true);
  assert.deepEqual(sent, ['feedback']);
  assert.equal(bridgeSender({ enabled: false }).s.enabled, false);
});

test('deliver replaces Bridge: it needs none, names its own portal, and a refusal gives the slot back', async () => {
  const answers: Array<() => boolean> = [() => false, () => { throw new Error('host gone'); }, () => true];
  const seen: Array<Record<string, string>> = [];
  const { s, sent } = bridgeSender({
    analytics: () => undefined,
    portal: 'studio-site',
    deliver: async (data) => { seen.push(data); return answers.shift()!(); },
  });
  assert.equal(s.enabled, true);
  assert.deepEqual(await s.send(note), { ok: false, reason: 'failed' });
  assert.deepEqual(await s.send(note), { ok: false, reason: 'failed' });
  const [first, second] = await Promise.all([s.send(note), s.send(note)]);
  assert.equal(first.ok, true);
  assert.deepEqual(second, { ok: false, reason: 'busy' });
  assert.equal(seen[2].portal, 'studio-site');
  assert.equal(seen.length, 3);
  assert.deepEqual(sent, []);
});

test('extra details travel scrubbed, never replace the note\'s own fields, and cannot stop a note', async () => {
  const withDetails = bridgeSender({
    details: () => ({ state: 'turn 3 see https://x.test/a', os: '', message: 'other', errors: 'e'.repeat(400) }),
  });
  await withDetails.s.send(note);
  const data = withDetails.sent[0][1]!;
  assert.equal(data.state, 'turn 3 see [link]');
  assert.equal('os' in data, false);
  assert.equal(data.message, 'More maps, mail [email]');
  assert.equal(data.errors.length, 300);

  for (const details of [() => undefined, () => { throw new Error('no campaign'); }]) {
    const { s, sent } = bridgeSender({ details });
    assert.equal((await s.send(note)).ok, true);
    assert.equal(Object.keys(sent[0][1]!).length, 7);
  }
});
