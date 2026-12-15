import assert from 'node:assert/strict';
import test from 'node:test';
import { FEEDBACK_FORM_STRINGS, getFeedbackFormStrings } from '../src/feedback.ts';
import {
  createFeedbackSender,
  FEEDBACK_MAX_CHARS,
  fetchFeedbackTransport,
  scrubFeedbackMessage,
  STUDIO_UMAMI_WEBSITE_ID,
  supportsFeedbackSend,
  UMAMI_SEND_ENDPOINT,
  type FeedbackSenderOptions,
} from '../src/feedback-send.ts';
import { stubGlobals } from './helpers.ts';

function fakeTransport(results: Array<boolean | 'throw'> = []) {
  const calls: Array<{ url: string; body: any }> = [];
  const transport = async (url: string, body: string) => {
    calls.push({ url, body: JSON.parse(body) });
    const r = results.shift() ?? true;
    if (r === 'throw') throw new Error('offline');
    return r;
  };
  return { calls, transport };
}

function sender(extra: Partial<FeedbackSenderOptions> = {}) {
  const clock = { t: 1_000_000 };
  const fake = fakeTransport();
  const s = createFeedbackSender({
    gameId: 'mini-mart-rush',
    version: '1.0.0',
    target: 'crazygames',
    provider: 'crazygames',
    transport: fake.transport,
    now: () => clock.t,
    ...extra,
  });
  return { s, clock, calls: fake.calls };
}

test('scrub removes links and e-mail-like strings, control characters and extra space, then caps length', () => {
  assert.equal(
    scrubFeedbackMessage('  Mail me at jo.doe+x@mail.example.org or see https://evil.test/x?a=1 and www.foo.bar/baz \n ok '),
    'Mail me at [email] or see [link] and [link] ok',
  );
  assert.equal(scrubFeedbackMessage('join discord.gg/abc or bit.ly now'), 'join [link] or [link] now');
  assert.equal(scrubFeedbackMessage('a\u0000b\u202ec\u200bd\te'), 'a b c d e');
  assert.equal(scrubFeedbackMessage('Level 1.5 is hard. Version 2.3.0 too.'), 'Level 1.5 is hard. Version 2.3.0 too.');
  assert.equal(scrubFeedbackMessage(undefined as unknown as string), '');
  const long = '😀'.repeat(FEEDBACK_MAX_CHARS + 20);
  assert.equal(Array.from(scrubFeedbackMessage(long)).length, FEEDBACK_MAX_CHARS);
  assert.equal(scrubFeedbackMessage('abc def', 4), 'abc');
  assert.equal(scrubFeedbackMessage('abc', -1), '');
});

test('sending is off on Y8, GamePix, Playhop, strict Poki and local dev; on for CrazyGames, itch.io and Game Jolt', () => {
  assert.equal(supportsFeedbackSend('y8', 'y8'), false);
  assert.equal(supportsFeedbackSend('crazygames', 'y8'), false);
  assert.equal(supportsFeedbackSend('gamepix', 'standalone'), false);
  assert.equal(supportsFeedbackSend('itch', 'gamepix'), false);
  for (const network of ['gamedistribution', 'gamemonetize', 'playgama'] as const) {
    assert.equal(supportsFeedbackSend(network, 'standalone'), false);
    assert.equal(supportsFeedbackSend('itch', network), false);
  }
  assert.equal(supportsFeedbackSend('playhop', 'playhop'), false);
  assert.equal(supportsFeedbackSend('itch', 'playhop'), false);
  assert.equal(supportsFeedbackSend('poki', 'poki'), false);
  assert.equal(supportsFeedbackSend('poki', 'standalone', { pokiZeroExternal: false }), true);
  assert.equal(supportsFeedbackSend('dev', 'standalone'), false);
  assert.equal(supportsFeedbackSend('dev', 'standalone', { allowDev: true }), true);
  for (const target of ['crazygames', 'itch', 'gamejolt'] as const) {
    assert.equal(supportsFeedbackSend(target, 'standalone'), true);
  }
});

test('a sent note is one cookie-free Umami custom event with the game context', async (t) => {
  stubGlobals(t, {
    window: {
      innerWidth: 390,
      innerHeight: 844,
      location: { hostname: 'x.game-files.crazygames.com', pathname: '/mmr/index.html' },
      screen: { width: 390, height: 844 },
    },
  });
  const { s, calls } = sender();
  assert.equal(s.enabled, true);
  assert.equal(s.blockedReason(), null);
  const res = await s.send({ kind: 'idea', message: ' More shelves please, see example.com ', locale: 'pt' });
  assert.deepEqual(res, { ok: true, sent: 1, remaining: 4 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, UMAMI_SEND_ENDPOINT);
  assert.deepEqual(calls[0].body, {
    type: 'event',
    payload: {
      website: STUDIO_UMAMI_WEBSITE_ID,
      hostname: 'x.game-files.crazygames.com',
      screen: '390x844',
      url: '/mmr/index.html',
      referrer: '',
      name: 'feedback',
      data: {
        kind: 'idea',
        message: 'More shelves please, see [link]',
        game: 'mini-mart-rush',
        version: '1.0.0',
        locale: 'pt',
        screen: '390x844',
        portal: 'crazygames',
      },
    },
  });
});

test('without a window the event still carries safe defaults; an unknown kind becomes a bug', async (t) => {
  stubGlobals(t, { window: undefined });
  const { s, calls } = sender({ target: 'itch', provider: 'standalone' });
  await s.send({ kind: 'rant' as never, message: 'hi', locale: 'en' });
  const { payload } = calls[0].body;
  assert.equal(payload.hostname, '');
  assert.equal(payload.url, '/');
  assert.equal(payload.screen, '');
  assert.equal(payload.data.kind, 'bug');
  assert.equal(payload.data.screen, 'unknown');
  assert.equal(payload.data.portal, 'itch');
});

test('a window without location or screen data falls back field by field; a passed screen wins', async (t) => {
  stubGlobals(t, { window: { innerWidth: 1, innerHeight: 1, location: { pathname: '' } } });
  const { s, calls } = sender({ websiteId: 'site', endpoint: 'https://umami.test/api/send' });
  await s.send({ kind: 'praise', message: 'love it', locale: 'zh', screen: '1280x720' });
  const { payload } = calls[0].body;
  assert.equal(calls[0].url, 'https://umami.test/api/send');
  assert.equal(payload.website, 'site');
  assert.equal(payload.hostname, '');
  assert.equal(payload.url, '/');
  assert.equal(payload.screen, '');
  assert.equal(payload.data.screen, '1280x720');

  stubGlobals(t, { window: { innerWidth: 1, innerHeight: 1 } });
  const second = sender();
  await second.s.send({ kind: 'bug', message: 'x', locale: 'en' });
  assert.equal(second.calls[0].body.payload.hostname, '');
});

test('one message a minute and five a session; a failed send gives its slot back', async () => {
  const fake = fakeTransport([true, false, 'throw', true, true, true, true]);
  const clock = { t: 0 };
  const s = createFeedbackSender({
    gameId: 'g',
    version: '1',
    target: 'gamejolt',
    provider: 'standalone',
    transport: fake.transport,
    now: () => clock.t,
  });
  const msg = { kind: 'bug' as const, message: 'broken', locale: 'en' };
  assert.equal(s.cooldownRemainingMs(), 0);
  assert.equal((await s.send(msg)).ok, true);
  assert.equal(s.blockedReason(), 'cooldown');
  assert.equal(s.cooldownRemainingMs(), 60_000);
  assert.deepEqual(await s.send(msg), { ok: false, reason: 'cooldown' });
  clock.t += 60_000;
  assert.deepEqual(await s.send(msg), { ok: false, reason: 'failed' });
  assert.deepEqual(await s.send(msg), { ok: false, reason: 'failed' });
  assert.equal(s.sentCount(), 1);
  assert.equal(s.blockedReason(), null);
  for (let i = 0; i < 4; i++) {
    assert.equal((await s.send(msg)).ok, true);
    clock.t += 60_000;
  }
  assert.equal(s.sentCount(), 5);
  assert.equal(s.blockedReason(), 'session-limit');
  assert.deepEqual(await s.send(msg), { ok: false, reason: 'session-limit' });
  assert.equal(fake.calls.length, 7);
});

test('an empty note after scrubbing is refused without a request or a used slot', async () => {
  const { s, calls } = sender();
  assert.deepEqual(await s.send({ kind: 'bug', message: '  https://x.y/z  ', locale: 'en' }), { ok: true, sent: 1, remaining: 4 });
  const fresh = sender();
  assert.deepEqual(await fresh.s.send({ kind: 'bug', message: ' \n\t ', locale: 'en' }), { ok: false, reason: 'empty' });
  assert.equal(fresh.calls.length, 0);
  assert.equal(fresh.s.sentCount(), 0);
  assert.equal(calls[0].body.payload.data.message, '[link]');
});

test('a second Send while the first is in flight is refused as busy', async () => {
  let release!: (ok: boolean) => void;
  const s = createFeedbackSender({
    gameId: 'g',
    version: '1',
    target: 'itch',
    provider: 'standalone',
    transport: () => new Promise<boolean>((resolve) => (release = resolve)),
  });
  const first = s.send({ kind: 'bug', message: 'one', locale: 'en' });
  assert.equal(s.blockedReason(), 'busy');
  assert.deepEqual(await s.send({ kind: 'bug', message: 'two', locale: 'en' }), { ok: false, reason: 'busy' });
  release(true);
  assert.equal((await first).ok, true);
});

test('a disabled sender never calls the transport', async () => {
  for (const extra of [
    { target: 'y8', provider: 'y8' },
    { enabled: false },
    { websiteId: '' },
  ] as Array<Partial<FeedbackSenderOptions>>) {
    const { s, calls } = sender(extra);
    assert.equal(s.enabled, false);
    assert.equal(s.blockedReason(), 'disabled');
    assert.deepEqual(await s.send({ kind: 'bug', message: 'x', locale: 'en' }), { ok: false, reason: 'disabled' });
    assert.equal(calls.length, 0);
  }
});

test('the default transport posts JSON without cookies and reports the HTTP status', async (t) => {
  const seen: Array<{ url: string; init: RequestInit }> = [];
  stubGlobals(t, {
    fetch: async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return { ok: seen.length === 1 };
    },
  });
  assert.equal(await fetchFeedbackTransport('https://u.test/api/send', '{"a":1}'), true);
  assert.equal(await fetchFeedbackTransport('https://u.test/api/send', '{}'), false);
  assert.deepEqual(seen[0].init, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"a":1}',
    keepalive: true,
    credentials: 'omit',
  });
  stubGlobals(t, { fetch: undefined });
  assert.equal(await fetchFeedbackTransport('https://u.test/api/send', '{}'), false);
});

test('the default sender uses fetch when no transport is passed', async (t) => {
  const urls: string[] = [];
  stubGlobals(t, {
    window: undefined,
    fetch: async (url: string) => {
      urls.push(url);
      return { ok: true };
    },
  });
  const s = createFeedbackSender({ gameId: 'g', version: '1', target: 'itch', provider: 'standalone' });
  assert.equal((await s.send({ kind: 'bug', message: 'x', locale: 'en' })).ok, true);
  assert.deepEqual(urls, [UMAMI_SEND_ENDPOINT]);
});

test('form strings exist in every language, fit a phone dialog, and promise no personal data', () => {
  const keys = Object.keys(FEEDBACK_FORM_STRINGS.en);
  for (const [lang, strings] of Object.entries(FEEDBACK_FORM_STRINGS)) {
    assert.deepEqual(Object.keys(strings), keys, lang);
    for (const [key, value] of Object.entries(strings)) {
      assert.ok(value.trim().length > 0, `${lang}.${key} is empty`);
      assert.ok(value.length <= 80, `${lang}.${key} is ${value.length} characters`);
    }
    for (const key of ['kindBug', 'kindIdea', 'kindPraise', 'sendBtn'] as const) {
      assert.ok(strings[key].length <= 12, `${lang}.${key} is too long for a button`);
    }
  }
  assert.equal(getFeedbackFormStrings('ru'), FEEDBACK_FORM_STRINGS.ru);
  assert.equal(getFeedbackFormStrings('tr'), FEEDBACK_FORM_STRINGS.en);
});
