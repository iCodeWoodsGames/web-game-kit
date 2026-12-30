import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { createPlayClock } from '../src/index.ts';
import type { PlayClockOptions } from '../src/index.ts';
import { stubGlobals } from './helpers.ts';

type Sent = [event: string, data: Record<string, string | number>];

/** A page with a hand-driven clock: `play(s)` ticks every second, `jump(s)` moves time without ticks (sleep). */
function page(t: TestContext, visibilityState = 'visible') {
  let now = 1_000;
  const ticks = new Map<number, () => void>();
  const target = () => {
    const listeners = new Map<string, Set<() => void>>();
    return {
      addEventListener: (type: string, fn: () => void) => listeners.set(type, (listeners.get(type) ?? new Set()).add(fn)),
      removeEventListener: (type: string, fn: () => void) => listeners.get(type)?.delete(fn),
      fire: (type: string) => listeners.get(type)?.forEach((fn) => fn()),
      size: () => [...listeners.values()].reduce((n, set) => n + set.size, 0),
    };
  };
  const doc = { ...target(), visibilityState };
  const win = {
    ...target(),
    setInterval: (fn: () => void, ms: number) => {
      assert.equal(ms, 1_000);
      ticks.set(1, fn);
      return 1;
    },
    clearInterval: (id: number) => ticks.delete(id),
  };
  stubGlobals(t, { window: win, document: doc, performance: { now: () => now } });
  const sent: Sent[] = [];
  const show = (state: string) => {
    doc.visibilityState = state;
    doc.fire('visibilitychange');
  };
  return {
    sent,
    win,
    doc,
    ticks,
    start: (opts: Partial<PlayClockOptions> = {}) => createPlayClock({ track: (event, data) => sent.push([event, data]), ...opts }),
    jump: (s: number) => { now += s * 1000; },
    play(s: number, { input = true } = {}) {
      for (let left = s; left > 0; left--) {
        now += Math.min(left, 1) * 1000;
        if (left >= 1) for (const fn of ticks.values()) fn();
        if (input) win.fire('pointermove');
      }
    },
    hide: () => show('hidden'),
    show: () => show('visible'),
    times: () => sent.filter(([event]) => event === 'play_time').map(([, data]) => data.s),
    minutes: () => sent.filter(([event]) => event === 'play_min').map(([, data]) => data.m),
  };
}

test('play clock: counts visible time only, and both hide events send it once', (t) => {
  const p = page(t);
  p.start();
  assert.deepEqual(p.sent, [['play_min', { m: 0 }]]);
  p.play(12.6);
  p.hide();
  p.win.fire('pagehide');
  p.play(600);
  p.show();
  p.play(7.5);
  p.win.fire('pagehide');
  p.hide();
  assert.deepEqual(p.sent, [['play_min', { m: 0 }], ['play_time', { s: 12 }], ['play_time', { s: 8 }]], '12.6 + 7.5 = 20.1 s: fractions carry over');
});

test('play clock: less than 5 s waits for the next report', (t) => {
  const p = page(t);
  p.start();
  p.play(4.9);
  p.hide();
  assert.deepEqual(p.times(), []);
  p.show();
  p.play(0.1);
  p.hide();
  assert.deepEqual(p.times(), [5]);
});

test('play clock: each milestone once, each with the seconds not yet reported', (t) => {
  const p = page(t);
  p.start();
  p.play(40);
  p.hide();
  p.show();
  p.play(25 * 60 - 40);
  p.hide();
  assert.deepEqual(p.minutes(), [0, 1, 3, 5, 10, 20]);
  assert.deepEqual(p.times(), [40, 20, 120, 120, 300, 600, 300]);
});

test('play clock: five idle minutes pause it until the next input of any kind', (t) => {
  const p = page(t);
  p.start();
  let expected = 0;
  for (const type of ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'touchmove', 'wheel']) {
    p.play(900, { input: false });
    expected += 300;
    p.win.fire(type);
  }
  p.play(10, { input: false });
  p.hide();
  assert.equal(p.times().reduce((sum, s) => Number(sum) + Number(s), 0), expected + 10);
});

test('play clock: hidden time does not use up the idle allowance', (t) => {
  const p = page(t);
  p.start();
  p.play(200, { input: false });
  p.hide();
  p.play(1_000, { input: false });
  p.show();
  p.play(1_000, { input: false });
  p.hide();
  assert.equal(p.times().reduce((sum, s) => Number(sum) + Number(s), 0), 300);
});

test('play clock: time asleep and a changed system time add nothing', (t) => {
  const p = page(t);
  t.mock.method(Date, 'now', () => 9e15);
  p.start();
  p.play(10);
  p.jump(3_600);
  p.play(10);
  p.jump(3_600);
  p.hide();
  assert.deepEqual(p.times(), [19], 'the tick that spans the first sleep is dropped whole');
  p.show();
  p.jump(5);
  p.hide();
  assert.deepEqual(p.times(), [19, 5], 'a late tick of up to 5 s still counts');
});

test('play clock: ten reports on hide, then the time waits for the next milestone', (t) => {
  const p = page(t);
  p.start();
  p.hide();
  p.show();
  for (let i = 0; i < 11; i++) {
    p.play(5);
    p.hide();
    p.show();
  }
  assert.deepEqual(p.times(), Array(10).fill(5));
  p.play(5);
  assert.deepEqual(p.minutes(), [0, 1]);
  assert.deepEqual(p.times(), [...Array(10).fill(5), 10]);
  p.play(120);
  assert.equal(p.times().at(-1), 120, 'milestone reports are outside the cap');
  p.play(30);
  p.hide();
  assert.equal(p.times().length, 12);
});

test('play clock: `at` is read when a play_time is sent, on hide, pagehide and milestones', (t) => {
  const p = page(t);
  let step = 'title';
  p.start({ at: () => step });
  p.play(10);
  step = 'level1';
  p.hide();
  p.show();
  p.play(50);
  step = 'shop';
  p.play(10);
  p.win.fire('pagehide');
  assert.deepEqual(p.sent, [
    ['play_min', { m: 0 }],
    ['play_time', { s: 10, at: 'level1' }],
    ['play_min', { m: 1 }],
    ['play_time', { s: 50, at: 'level1' }],
    ['play_time', { s: 10, at: 'shop' }],
  ]);
});

test('play clock: a throwing `at` or `track` never reaches the game', (t) => {
  const p = page(t);
  p.start({ at: () => { throw new Error('no scene yet'); } });
  p.play(6);
  p.hide();
  assert.deepEqual(p.sent.at(-1), ['play_time', { s: 6 }]);
  p.show();
  let calls = 0;
  assert.doesNotThrow(() => p.start({ track: () => { calls++; throw new Error('blocked'); } }));
  assert.equal(calls, 1);
});

test('play clock: a page opened in the background starts when it is first seen', (t) => {
  const p = page(t, 'hidden');
  p.start();
  p.play(30);
  assert.deepEqual(p.sent, []);
  p.show();
  p.play(6);
  p.hide();
  assert.deepEqual(p.sent, [['play_min', { m: 0 }], ['play_time', { s: 6 }]]);
});

test('play clock: a page restored from the back-forward cache counts again', (t) => {
  const p = page(t);
  p.start();
  p.play(6);
  p.win.fire('pagehide');
  p.jump(3);
  p.win.fire('pageshow');
  p.play(6);
  p.win.fire('pagehide');
  assert.deepEqual(p.sent, [['play_min', { m: 0 }], ['play_time', { s: 6 }], ['play_time', { s: 6 }]]);
});

test('play clock: stop() sends nothing more and leaves nothing behind', (t) => {
  const p = page(t);
  const clock = p.start();
  p.play(30);
  clock.stop();
  assert.equal(p.ticks.size + p.win.size() + p.doc.size(), 0);
  p.play(60);
  p.hide();
  assert.deepEqual(p.sent, [['play_min', { m: 0 }]]);
});
