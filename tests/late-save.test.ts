import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestContext } from 'node:test';
import type { PlatformAnalytics } from '../src/analytics.ts';
import { PortalBridge, safeStorage } from '../src/portal.ts';
import type { LateSave, MergeLateSave, PortalBridgeOptions } from '../src/portal.ts';
import { MemoryStorage, blockedStorage, stubGlobals } from './helpers.ts';

const JOURNAL = 'web-game-kit:late-save';
const LATE_ID = 'web-game-kit:late-id';
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
const coins = (raw: string | null | undefined) => (raw ? (JSON.parse(raw) as { coins: number }).coins : 0);
const save = (n: number) => JSON.stringify({ coins: n });
const addCoins: MergeLateSave = ({ saved, from, now }) => ({ save: save(coins(saved.save) + coins(now.save) - coins(from.save)) });

/**
 * One player's browser and Playgama account across visits, with the live Bridge's rules (v2/stable, 2026-12-31): a
 * signed-in player's load clears this browser's own copy, and a guest's storage is localStorage under the same names.
 */
class Player {
  readonly local = new MemoryStorage();
  readonly cloud: Map<string, string>;
  readonly writes: string[] = [];
  errors: string[] = [];
  merges: LateSave[] = [];
  answerInit!: () => void;
  answerGet!: () => void;
  answerSet!: () => void;

  private readonly t: TestContext;
  private readonly guest: boolean;

  constructor(t: TestContext, guest = false) {
    this.t = t;
    this.guest = guest;
    this.cloud = guest ? this.local.data : new Map();
  }

  async visit(mode: { init?: 'hold' | 'fail' | 'missing'; get?: 'hold' | 'fail'; set?: 'hold' | 'fail' | 'none' } = {}, opts: PortalBridgeOptions = {}) {
    const read = (keys: string[]) => keys.map((key) => {
      const value = this.cloud.get(key) ?? null;
      if (!this.guest) this.local.data.delete(key);
      return value;
    });
    const store = (key: string | string[], value: string | string[]) => {
      this.writes.push([key].flat().filter((k) => k !== LATE_ID).join());
      [key].flat().forEach((k, i) => this.cloud.set(k, [value].flat()[i]!));
    };
    const bridge = {
      initialize: () => (mode.init === 'fail' ? Promise.reject(new Error('no config'))
        : mode.init === 'hold' ? new Promise<void>((resolve) => { this.answerInit = resolve; }) : Promise.resolve()),
      storage: {
        get: (keys: string[]) => (mode.get === 'fail' ? Promise.reject(new Error('storage is down'))
          : mode.get === 'hold' ? new Promise((resolve) => { this.answerGet = () => resolve(read(keys)); }) : Promise.resolve(read(keys))),
        set: mode.set === 'none' ? undefined : (key: string | string[], value: string | string[]) => {
          if (mode.set === 'fail') return Promise.reject(new Error('quota'));
          store(key, value);
          return mode.set === 'hold' ? new Promise<void>((resolve) => { this.answerSet = resolve; }) : Promise.resolve();
        },
        delete: async (key: string) => { this.cloud.delete(key); },
      },
    };
    // A reload empties the page's memory.
    stubGlobals(this.t, { window: {}, localStorage: new MemoryStorage() });
    for (const key of ['save', 'old', 'opts']) safeStorage.remove(key);
    stubGlobals(this.t, { window: { __PORTAL_TARGET__: 'playgama', ...(mode.init === 'missing' ? {} : { bridge }) }, localStorage: this.local });
    this.errors = [];
    this.merges = [];
    const analytics = { trackError: (_kind: string, message: string) => this.errors.push(message) } as unknown as PlatformAnalytics;
    const merge: MergeLateSave = (late) => { this.merges.push(late); return addCoins(late); };
    const portal = new PortalBridge({ analytics, storageKeys: ['save'], initTimeoutMs: 20, mergeLateSave: merge, ...opts });
    await portal.init();
    await tick();
    return portal;
  }

  earn(n: number) {
    return safeStorage.set('save', save(coins(safeStorage.get('save')) + n));
  }
}

test('a late initialize() or storage.get() brings the save into the running session, and both survive a reload', async (t) => {
  for (const mode of [{ init: 'hold' }, { get: 'hold' }] as const) {
    const player = new Player(t);
    player.cloud.set('save', save(777));
    await player.visit(mode);
    assert.equal(safeStorage.get('save'), null);
    assert.equal(player.earn(5), 'saved');
    assert.equal(player.earn(5), 'saved');
    assert.equal(player.local.getItem('save'), null, 'kept apart from the key Bridge clears');
    assert.deepEqual(player.writes, [], 'nothing is written before a read');

    if ('init' in mode) player.answerInit();
    else player.answerGet();
    await tick();
    assert.deepEqual(player.merges, [{ saved: { save: save(777) }, from: { save: null }, now: { save: save(10) }, running: true }]);
    assert.equal(coins(safeStorage.get('save')), 787);
    assert.equal(coins(player.cloud.get('save')), 787);
    assert.equal(player.local.data.size, 0);
    assert.equal(await player.earn(1), 'saved');
    assert.deepEqual(player.writes, ['save', 'save']);

    await player.visit();
    assert.equal(coins(safeStorage.get('save')), 788);
    assert.deepEqual(player.merges, [], 'added once');
  }
});

test('a session without an answer is added on the next visit that loads the save, across several such visits', async (t) => {
  for (const mode of [{ init: 'missing' }, { init: 'fail' }, { init: 'hold' }, { get: 'fail' }, { get: 'hold' }] as const) {
    const player = new Player(t);
    player.cloud.set('save', save(100));
    await player.visit(mode);
    player.earn(5);
    await player.visit(mode);
    assert.equal(coins(safeStorage.get('save')), 5, 'the late session goes on');
    player.earn(2);
    assert.equal(coins(player.cloud.get('save')), 100);

    await player.visit();
    assert.deepEqual(player.merges.map((m) => m.running), [false]);
    assert.equal(coins(safeStorage.get('save')), 107, 'known before the game reads it');
    assert.equal(coins(player.cloud.get('save')), 107);
    await player.visit();
    assert.equal(coins(safeStorage.get('save')), 107);
  }
});

test('a guest and a player without a save keep exactly what they earned', async (t) => {
  for (const guest of [true, false]) {
    const player = new Player(t, guest);
    await player.visit();
    await player.earn(guest ? 50 : 0);
    if (!guest) player.cloud.clear();
    await player.visit({ get: 'hold' });
    player.earn(5);
    player.answerGet();
    await tick();
    assert.equal(coins(safeStorage.get('save')), guest ? 55 : 5);
    await player.visit();
    assert.equal(coins(safeStorage.get('save')), guest ? 55 : 5);
  }
});

test('a save that arrives before anything was stored still reaches the game, with progress it had not stored', async (t) => {
  const player = new Player(t);
  player.cloud.set('save', save(777));
  await player.visit({ get: 'hold' });
  player.answerGet();
  await tick();
  assert.deepEqual(player.merges, [{ saved: { save: save(777) }, from: { save: null }, now: { save: null }, running: true }]);
  assert.equal(coins(safeStorage.get('save')), 777);
  assert.deepEqual(player.writes, [], 'nothing changed, nothing written');

  await player.visit({ get: 'hold' }, { mergeLateSave: ({ saved }) => ({ save: save(coins(saved.save) + 3) }) });
  player.answerGet();
  await tick();
  assert.equal(coins(player.cloud.get('save')), 780);
});

test('a merge that Bridge stored without answering is not added again, even after another late visit', async (t) => {
  const player = new Player(t);
  player.cloud.set('save', save(100));
  await player.visit({ get: 'hold', set: 'hold' });
  player.earn(5);
  player.answerGet();
  await tick();
  assert.equal(coins(player.cloud.get('save')), 105);
  assert.ok(player.local.getItem(JOURNAL), 'kept until Bridge confirms');

  await player.visit({ get: 'fail' });
  assert.equal(coins(safeStorage.get('save')), 5);
  player.earn(2);
  await player.visit();
  assert.equal(coins(safeStorage.get('save')), 107);

  // The same with no visit in between: the journal alone is dropped.
  await player.visit({ get: 'hold', set: 'hold' });
  player.earn(1);
  player.answerGet();
  await tick();
  await player.visit();
  assert.deepEqual(player.merges, []);
  assert.equal(coins(safeStorage.get('save')), 108);
  assert.equal(player.local.getItem(JOURNAL), null);
});

test('an earlier merge that never reached Bridge is added together with the running session', async (t) => {
  const player = new Player(t);
  player.cloud.set('save', save(100));
  await player.visit({ get: 'hold', set: 'fail' });
  player.earn(5);
  player.answerGet();
  await tick();
  assert.equal(await player.earn(1), 'session');
  assert.equal(coins(player.cloud.get('save')), 100);

  await player.visit({ get: 'hold' });
  player.earn(2);
  player.answerGet();
  await tick();
  assert.deepEqual(player.merges.map((m) => m.running), [false, true]);
  assert.equal(coins(player.cloud.get('save')), 107);
});

test('until the merge is stored every write carries the whole save with its id; then only the changed key', async (t) => {
  const player = new Player(t);
  player.cloud.set('save', save(100)).set('old', 'x');
  const opts = { storageKeys: ['save', 'old', 'opts'], mergeLateSave: ((late) => ({ ...addCoins(late), old: late.now.old! })) as MergeLateSave };
  // A journal from a version of the game that did not have `opts` yet.
  player.local.setItem(JOURNAL, JSON.stringify([{ id: '1', from: { save: null, old: null }, now: { save: null, old: null } }]));
  player.local.setItem('opts', 'soft');
  await player.visit({ get: 'hold', set: 'hold' }, opts);
  assert.equal(safeStorage.get('opts'), 'soft');
  player.earn(5);
  safeStorage.set('old', 'y');
  safeStorage.remove('old');
  assert.equal(safeStorage.get('old'), null);
  safeStorage.set('other', 'not a storage key');
  assert.equal(player.local.getItem('other'), 'not a storage key');
  player.answerGet();
  await tick();
  assert.deepEqual(player.writes, ['save']);
  const second = safeStorage.set('opts', 'loud');
  assert.deepEqual(player.writes, ['save', 'opts,save']);
  assert.ok(player.cloud.get(LATE_ID));
  player.answerSet();
  assert.equal(await second, 'saved');
  await tick();
  assert.equal(player.cloud.has('old'), false, 'removed in the late session');
  void safeStorage.set('opts', 'quiet');
  assert.equal(player.writes.at(-1), 'opts');
});

test('a merge that throws loses neither save: the session waits, and is tried again on the next visit', async (t) => {
  const broken = { mergeLateSave: () => { throw new Error('bad save'); } };
  const player = new Player(t);
  player.cloud.set('save', save(100));
  await player.visit({ get: 'hold' }, broken);
  player.earn(5);
  player.answerGet();
  await tick();
  assert.match(player.errors.at(-1)!, /late save not merged: Error: bad save/);
  assert.equal(coins(safeStorage.get('save')), 5);
  assert.deepEqual(player.writes, []);

  await player.visit({}, broken);
  assert.equal(coins(safeStorage.get('save')), 100, 'the player\'s own save is playable');
  await player.earn(1);
  await player.visit();
  assert.equal(coins(safeStorage.get('save')), 106);
});

test('late sessions report whether they were kept, and survive a damaged or blocked store', async (t) => {
  const player = new Player(t);
  for (const damaged of ['{', '{}', '[null]', '[{"id":"1"},{"id":"2","from":{}},{"id":"3","now":{}},{"from":{},"now":{}}]']) {
    player.local.setItem(JOURNAL, damaged);
    await player.visit({ get: 'fail' });
    assert.equal(safeStorage.get('save'), null);
    await player.visit();
    assert.deepEqual([player.merges, player.errors], [[], []]);
  }
  await player.visit({ get: 'fail' });
  assert.equal(player.earn(1), 'saved');
  player.local.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.equal(player.earn(1), 'failed');

  const blocked = new Player(t);
  blocked.cloud.set('save', save(10));
  Object.assign(blocked.local, blockedStorage);
  await blocked.visit({ init: 'hold' });
  assert.equal(blocked.earn(1), 'session');
  assert.equal(coins(safeStorage.get('save')), 1);
  blocked.answerInit();
  await tick();
  assert.equal(coins(blocked.cloud.get('save')), 11);
  assert.deepEqual(blocked.errors, ['Playgama Bridge not ready after 20ms; started standalone']);
});

test('the save belongs to the page it was read for, and a Bridge without a writer keeps the session for later', async (t) => {
  const player = new Player(t);
  player.cloud.set('save', save(100));
  await player.visit({ get: 'hold' });
  const { answerGet } = player;
  stubGlobals(t, { window: {} });
  answerGet();
  await tick();
  assert.deepEqual(player.merges, []);

  await player.visit({ get: 'hold', set: 'none' });
  player.earn(5);
  player.answerGet();
  await tick();
  assert.equal(await player.earn(1), 'session');
  await player.visit();
  assert.equal(coins(player.cloud.get('save')), 105);
});

test('without mergeLateSave or storageKeys nothing changes: the session stays in localStorage', async (t) => {
  for (const opts of [{ mergeLateSave: undefined }, { storageKeys: [] }]) {
    const player = new Player(t);
    await player.visit({ init: 'hold' }, opts);
    player.earn(5);
    player.answerInit();
    await tick();
    assert.equal(player.local.getItem('save'), save(5));
    assert.equal(player.local.getItem(JOURNAL), null);
  }
});
