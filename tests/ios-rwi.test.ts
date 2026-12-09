import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { RwiClient, createDeframer, decodeBplist, delay, encodeBplist, frame } from '../bin/ios-rwi.mjs';

/** Builds a binary plist from raw object bodies (1-byte offsets and refs). */
function raw(objects: number[][], top = 0) {
  const parts = [Buffer.from('bplist00', 'latin1')];
  const offsets: number[] = [];
  let at = 8;
  for (const object of objects) {
    offsets.push(at);
    parts.push(Buffer.from(object));
    at += object.length;
  }
  const trailer = Buffer.alloc(32);
  trailer[6] = 1;
  trailer[7] = 1;
  trailer.writeBigUInt64BE(BigInt(objects.length), 8);
  trailer.writeBigUInt64BE(BigInt(top), 16);
  trailer.writeBigUInt64BE(BigInt(at), 24);
  return Buffer.concat([...parts, Buffer.from(offsets), trailer]);
}

function double(value: number) {
  const b = Buffer.alloc(8);
  b.writeDoubleBE(value);
  return [...b];
}

test('binary plists round-trip every type the inspector daemon sends', () => {
  const value = {
    yes: true,
    no: false,
    small: 7,
    medium: 300,
    large: 70000,
    text: 'x'.repeat(20),
    unicode: '三国 ok',
    data: Buffer.from('{"id":1}'),
    list: ['a', 1],
    nested: { WIRPageIdentifierKey: 1 },
    skipped: undefined,
  };
  const { skipped, ...expected } = value;
  assert.deepEqual(decodeBplist(encodeBplist(value)), expected);
  assert.equal(skipped, undefined);
});

test('the decoder reads null, sized integers, reals, dates and uids', () => {
  const float = Buffer.alloc(4);
  float.writeFloatBE(1.5);
  const big = Buffer.alloc(8);
  big.writeBigInt64BE(-2n);
  const plist = raw([
    [0xa7, 1, 2, 3, 4, 5, 6, 7],
    [0x00],
    [0x12, 0, 1, 0, 0],
    [0x13, ...big],
    [0x22, ...float],
    [0x23, ...double(2.25)],
    [0x33, ...double(0)],
    [0x81, 1, 2],
  ]);
  assert.deepEqual(decodeBplist(plist), [null, 65536, -2, 1.5, 2.25, new Date(978307200000), { uid: 258 }]);
  assert.throws(() => decodeBplist(raw([[0x70]])), /unsupported plist object 0x70/);
  assert.throws(() => decodeBplist(Buffer.from('<?xml version="1.0"?>')), /not a binary plist/);
});

test('the encoder rejects values the protocol never needs', () => {
  assert.throws(() => encodeBplist({ n: -1 }), /unsupported plist number -1/);
  assert.throws(() => encodeBplist({ n: 1.5 }), /unsupported plist number 1.5/);
  assert.throws(() => encodeBplist([null]), /unsupported plist value null/);
  assert.throws(() => encodeBplist(new Array(70000).fill(true)), /plist too large/);
});

test('frames are length-prefixed and the deframer joins split chunks', () => {
  const one = frame(Buffer.from('abc'));
  const two = frame(Buffer.from('de'));
  const deframe = createDeframer();
  const joined = Buffer.concat([one, two]);
  assert.deepEqual(deframe(joined.subarray(0, 2)), []);
  assert.deepEqual(deframe(joined.subarray(2, 6)), []);
  assert.deepEqual(deframe(joined.subarray(6)).map(String), ['abc', 'de']);
});

type Message = { __selector: string; __argument: any };

/** A fake webinspectord: `handle` answers each client message with daemon messages. */
function daemon(handle: (message: Message, send: (selector: string, argument: any) => void, inner?: any) => void) {
  const socket: any = new EventEmitter();
  socket.sent = [] as Message[];
  socket.ended = false;
  socket.end = () => { socket.ended = true; };
  const send = (selector: string, argument: any) => socket.emit('data', frame(encodeBplist({ __selector: selector, __argument: argument })));
  socket.write = (buffer: Buffer) => {
    const message = decodeBplist(buffer.subarray(4)) as Message;
    socket.sent.push(message);
    const data = message.__argument.WIRSocketDataKey;
    queueMicrotask(() => handle(message, send, data ? JSON.parse(data.toString()) : undefined));
  };
  return socket;
}

const reply = (send: any, data: unknown) => send('_rpc_applicationSentData:', { WIRDestinationKey: 's', WIRMessageDataKey: Buffer.from(JSON.stringify(data)) });
const APPS = { WIRApplicationDictionaryKey: { 'PID:1': { WIRApplicationIdentifierKey: 'PID:1', WIRApplicationBundleIdentifierKey: 'com.apple.mobilesafari' } } };
const LISTING = { WIRApplicationIdentifierKey: 'PID:1', WIRListingKey: { 1: { WIRPageIdentifierKey: 1, WIRTypeKey: 'WIRTypeWebPage', WIRURLKey: 'https://game.test/?e2e=1' } } };

/** Safari with one page that uses a page target; Runtime.evaluate answers through the target. */
function safari(onCommand: (inner: any) => any = () => ({ result: { value: 1 } })) {
  return daemon((message, send, data) => {
    const selector = message.__selector;
    if (selector === '_rpc_getConnectedApplications:') {
      send('_rpc_reportCurrentState:', {});
      send('_rpc_reportConnectedApplicationList:', APPS);
    } else if (selector === '_rpc_forwardGetListing:') {
      send('_rpc_applicationSentListing:', { WIRApplicationIdentifierKey: 'PID:0', WIRListingKey: {} });
      send('_rpc_applicationSentListing:', LISTING);
    } else if (selector === '_rpc_forwardSocketSetup:') {
      reply(send, { method: 'Target.targetCreated', params: { targetInfo: { targetId: 'worker-1', type: 'worker' } } });
      reply(send, { method: 'Target.targetCreated', params: { targetInfo: { targetId: 'page-1', type: 'page' } } });
    } else if (data) {
      const inner = JSON.parse(data.params.message);
      reply(send, { id: data.id, result: {} });
      reply(send, { method: 'Target.dispatchMessageFromTarget', params: { targetId: 'page-1', message: JSON.stringify({ method: 'Console.messageAdded', params: {} }) } });
      const answer = onCommand(inner);
      if (answer !== undefined) reply(send, { method: 'Target.dispatchMessageFromTarget', params: { targetId: 'page-1', message: JSON.stringify({ id: inner.id, ...answer }) } });
    }
  });
}

test('attaches to the matching Safari page through its page target and evaluates', async () => {
  const commands: any[] = [];
  const socket = safari((inner) => {
    commands.push(inner);
    if (inner.method === 'Runtime.evaluate' && inner.params.returnByValue) return { result: { result: { value: 'sync' }, wasThrown: false } };
    if (inner.method === 'Runtime.evaluate') return { result: { result: { objectId: 'p1' }, wasThrown: false } };
    if (inner.method === 'Runtime.awaitPromise') return { result: { result: { value: 42 }, wasThrown: false } };
    if (inner.method === 'Bad.method') return { error: { message: 'unknown method' } };
    return { result: {} };
  });
  const events: any[] = [];
  const client = new RwiClient(socket, { id: 'conn', timeoutMs: 1000 });
  client.on('event', (event) => events.push(event));
  const page = await client.attach((url: string) => url.includes('game.test'));
  assert.equal(page.WIRPageIdentifierKey, 1);
  assert.equal(client.targetId, 'page-1');
  assert.equal(socket.sent[0].__argument.WIRConnectionIdentifierKey, 'conn');
  assert.equal(await client.evaluate('innerWidth', { gesture: true }), 42);
  assert.equal(commands[0].params.emulateUserGesture, true);
  assert.equal(commands[0].params.returnByValue, false);
  assert.match(commands[0].params.expression, /^\(async \(\) => \(innerWidth\)\)\(\)$/);
  assert.equal(await client.evaluate('1', { awaitPromise: false }), 'sync');
  assert.equal(commands[2].params.emulateUserGesture, false);
  await assert.rejects(client.command('Bad.method'), /Bad.method: unknown method/);
  assert.deepEqual(events.map((event) => event.method), ['Target.targetCreated', 'Console.messageAdded', 'Console.messageAdded', 'Console.messageAdded', 'Console.messageAdded']);
  client.close();
  assert.equal(socket.ended, true);
});

test('page exceptions reject with the page description', async () => {
  const thrown = { result: { result: { description: 'Error: boom' }, wasThrown: true } };
  const client = new RwiClient(safari(() => thrown), { timeoutMs: 1000 });
  await client.attach(() => true);
  await assert.rejects(client.evaluate('boom()'), /page threw: Error: boom/);
  await assert.rejects(client.evaluate('boom()', { awaitPromise: false }), /page threw: Error: boom/);
});

test('without a page target, commands go straight to the page and unknown replies are ignored', async () => {
  const socket = daemon((message, send, data) => {
    if (message.__selector === '_rpc_getConnectedApplications:') send('_rpc_reportConnectedApplicationList:', APPS);
    else if (message.__selector === '_rpc_forwardGetListing:') send('_rpc_applicationSentListing:', LISTING);
    else if (data) {
      reply(send, { id: 999, result: {} });
      if (data.method !== 'Silent.method') reply(send, { id: data.id, result: { ok: true } });
    }
  });
  const client = new RwiClient(socket, { timeoutMs: 50 });
  await client.attach(() => true);
  assert.equal(client.targetId, null);
  assert.deepEqual(await client.command('Page.enable'), { ok: true });
  await assert.rejects(client.command('Silent.method'), /Silent.method timed out/);
});

test('attach fails clearly when Safari or the page is missing', async () => {
  const empty = daemon((message, send) => {
    if (message.__selector === '_rpc_getConnectedApplications:') send('_rpc_reportConnectedApplicationList:', { WIRApplicationDictionaryKey: {} });
  });
  await assert.rejects(new RwiClient(empty, { timeoutMs: 200 }).attach(() => true), /Mobile Safari is not running/);
  const noPages = daemon((message, send) => {
    if (message.__selector === '_rpc_getConnectedApplications:') send('_rpc_reportConnectedApplicationList:', APPS);
    else if (message.__selector === '_rpc_forwardGetListing:') send('_rpc_applicationSentListing:', { WIRApplicationIdentifierKey: 'PID:1', WIRListingKey: {} });
  });
  await assert.rejects(new RwiClient(noPages, { timeoutMs: 0 }).attach(() => true), /no Safari page matched; open pages: none/);
  let listings = 0;
  const late = daemon((message, send) => {
    if (message.__selector === '_rpc_getConnectedApplications:') send('_rpc_reportConnectedApplicationList:', APPS);
    else if (message.__selector === '_rpc_forwardGetListing:') {
      listings += 1;
      const pages: any = { 2: { WIRPageIdentifierKey: 2, WIRTypeKey: 'WIRTypeJavaScript', WIRURLKey: 'https://game.test/' }, 3: { WIRPageIdentifierKey: 3, WIRTypeKey: 'WIRTypeWebPage' } };
      if (listings > 1) pages[1] = LISTING.WIRListingKey[1];
      send('_rpc_applicationSentListing:', { WIRApplicationIdentifierKey: 'PID:1', WIRListingKey: pages });
    }
  });
  const client = new RwiClient(late, { timeoutMs: 1000 });
  const page = await client.attach((url: string) => url.includes('game.test'));
  assert.equal(page.WIRPageIdentifierKey, 1);
  assert.equal(listings, 2);
  const silent = daemon(() => {});
  await assert.rejects(new RwiClient(silent, { timeoutMs: 10 }).waitFor('_rpc_never:'), /timed out waiting for _rpc_never:/);
  const quiet = daemon((message, send) => {
    if (message.__selector === '_rpc_getConnectedApplications:') send('_rpc_reportConnectedApplicationList:', APPS);
    else if (message.__selector === '_rpc_forwardGetListing:') send('_rpc_applicationSentListing:', { WIRApplicationIdentifierKey: 'PID:1', WIRListingKey: { 4: { WIRPageIdentifierKey: 4, WIRTypeKey: 'WIRTypeWebPage', WIRURLKey: 'https://other.test/' } } });
  });
  await assert.rejects(new RwiClient(quiet, { timeoutMs: 0 }).attach((url: string) => url.includes('game.test')), /open pages: https:\/\/other.test\//);
});

test('socket errors and closes reject pending commands', async () => {
  const socket = daemon(() => {});
  const client = new RwiClient(socket);
  assert.equal(client.timeoutMs, 15000);
  assert.match(client.id, /^[0-9a-f-]{36}$/);
  const first = client.command('Page.enable');
  socket.emit('error', new Error('EPIPE'));
  await assert.rejects(first, /EPIPE/);
  const second = client.command('Page.enable');
  socket.emit('close');
  await assert.rejects(second, /Web Inspector socket closed/);
});

test('connect resolves on connect, rejects on error, and defaults to a unix socket', async () => {
  const good: any = daemon(() => {});
  const client = await RwiClient.connect('/sim.sock', { timeoutMs: 5 }, (target: string) => {
    assert.equal(target, '/sim.sock');
    queueMicrotask(() => good.emit('connect'));
    return good;
  });
  assert.equal(client.timeoutMs, 5);
  const bad: any = daemon(() => {});
  await assert.rejects(RwiClient.connect('/sim.sock', {}, () => {
    queueMicrotask(() => bad.emit('error', new Error('ENOENT')));
    return bad;
  }), /ENOENT/);
  await assert.rejects(RwiClient.connect('/nonexistent/web-game-kit-test.sock'), /ENOENT/);
  await delay(1);
});

test('attach waits for Safari when it registers after the first application list', async () => {
  const SAFARI_APP = APPS.WIRApplicationDictionaryKey['PID:1'];
  const socket = daemon((message, send) => {
    if (message.__selector === '_rpc_getConnectedApplications:') {
      send('_rpc_reportConnectedApplicationList:', { WIRApplicationDictionaryKey: {} });
      send('_rpc_applicationConnected:', { WIRApplicationIdentifierKey: 'PID:9', WIRApplicationBundleIdentifierKey: 'com.apple.Preferences' });
      send('_rpc_applicationConnected:', SAFARI_APP);
    } else if (message.__selector === '_rpc_forwardGetListing:') send('_rpc_applicationSentListing:', LISTING);
  });
  const client = new RwiClient(socket, { timeoutMs: 20 });
  assert.equal((await client.attach(() => true)).WIRPageIdentifierKey, 1);
  assert.equal(client.app, 'PID:1');
});
