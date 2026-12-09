/**
 * Minimal Remote Web Inspector (RWI) client for an iOS Simulator's webinspectord_sim socket.
 * No Safari "Remote Automation" switch and no `safaridriver --enable` (admin password) are needed:
 * the simulator's Web Inspector is always on. Messages are 4-byte big-endian length frames carrying
 * property lists; we send binary plists and read binary plists, as Safari's Develop menu does.
 */
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import net from 'node:net';

// ---- binary plist ----------------------------------------------------------------------------

export function decodeBplist(buffer) {
  if (buffer.subarray(0, 8).toString('latin1') !== 'bplist00') throw new Error('not a binary plist');
  const trailer = buffer.subarray(buffer.length - 32);
  const offsetSize = trailer[6];
  const refSize = trailer[7];
  const count = Number(trailer.readBigUInt64BE(8));
  const top = Number(trailer.readBigUInt64BE(16));
  const table = Number(trailer.readBigUInt64BE(24));
  const uint = (at, size) => {
    let value = 0;
    for (let i = 0; i < size; i += 1) value = value * 256 + buffer[at + i];
    return value;
  };
  const offsets = [];
  for (let i = 0; i < count; i += 1) offsets.push(uint(table + i * offsetSize, offsetSize));
  const read = (ref) => {
    const at = offsets[ref];
    const marker = buffer[at];
    const type = marker >> 4;
    const info = marker & 0x0f;
    if (type === 0x0) {
      if (info === 0x8) return false;
      if (info === 0x9) return true;
      return null;
    }
    if (type === 0x1) {
      const size = 1 << info;
      return size === 8 ? Number(buffer.readBigInt64BE(at + 1)) : uint(at + 1, size);
    }
    if (type === 0x2) return info === 2 ? buffer.readFloatBE(at + 1) : buffer.readDoubleBE(at + 1);
    if (type === 0x3) return new Date((buffer.readDoubleBE(at + 1) + 978307200) * 1000);
    let length = info;
    let start = at + 1;
    if (info === 0xf && type !== 0x8) {
      const size = 1 << (buffer[start] & 0x0f);
      length = uint(start + 1, size);
      start += 1 + size;
    }
    if (type === 0x4) return Buffer.from(buffer.subarray(start, start + length));
    if (type === 0x5) return buffer.subarray(start, start + length).toString('latin1');
    if (type === 0x6) return Buffer.from(buffer.subarray(start, start + length * 2)).swap16().toString('utf16le');
    if (type === 0x8) return { uid: uint(start, info + 1) };
    if (type === 0xa) return Array.from({ length }, (_, i) => read(uint(start + i * refSize, refSize)));
    if (type === 0xd) {
      const result = {};
      for (let i = 0; i < length; i += 1) {
        result[read(uint(start + i * refSize, refSize))] = read(uint(start + (length + i) * refSize, refSize));
      }
      return result;
    }
    throw new Error(`unsupported plist object 0x${marker.toString(16)}`);
  };
  return read(top);
}

function header(type, length) {
  if (length < 15) return Buffer.from([(type << 4) | length]);
  return Buffer.concat([Buffer.from([(type << 4) | 0xf]), intObject(length)]);
}

function intObject(value) {
  if (value < 0x100) return Buffer.from([0x10, value]);
  if (value < 0x10000) return Buffer.from([0x11, value >> 8, value & 0xff]);
  const out = Buffer.alloc(9);
  out[0] = 0x13;
  out.writeBigInt64BE(BigInt(value), 1);
  return out;
}

/** Encodes strings, booleans, safe integers, Buffers, arrays and plain objects; refs are 2 bytes. */
export function encodeBplist(value) {
  const objects = [];
  const add = (item) => {
    const index = objects.length;
    objects.push(null);
    if (typeof item === 'boolean') objects[index] = Buffer.from([item ? 0x09 : 0x08]);
    else if (typeof item === 'number') {
      if (!Number.isSafeInteger(item) || item < 0) throw new TypeError(`unsupported plist number ${item}`);
      objects[index] = intObject(item);
    } else if (typeof item === 'string') {
      const ascii = /^[\x00-\x7f]*$/.test(item);
      const bytes = ascii ? Buffer.from(item, 'latin1') : Buffer.from(item, 'utf16le').swap16();
      objects[index] = Buffer.concat([header(ascii ? 0x5 : 0x6, ascii ? bytes.length : bytes.length / 2), bytes]);
    } else if (Buffer.isBuffer(item)) objects[index] = Buffer.concat([header(0x4, item.length), item]);
    else if (Array.isArray(item)) {
      const refs = item.map(add);
      objects[index] = Buffer.concat([header(0xa, refs.length), ...refs.map(ref16)]);
    } else if (item && typeof item === 'object') {
      const keys = Object.keys(item).filter((key) => item[key] !== undefined);
      const keyRefs = keys.map(add);
      const valueRefs = keys.map((key) => add(item[key]));
      objects[index] = Buffer.concat([header(0xd, keys.length), ...keyRefs.map(ref16), ...valueRefs.map(ref16)]);
    } else throw new TypeError(`unsupported plist value ${String(item)}`);
    return index;
  };
  add(value);
  const body = [Buffer.from('bplist00', 'latin1')];
  const offsets = [];
  let at = 8;
  for (const object of objects) {
    offsets.push(at);
    body.push(object);
    at += object.length;
  }
  const table = Buffer.alloc(offsets.length * 4);
  offsets.forEach((offset, i) => table.writeUInt32BE(offset, i * 4));
  const trailer = Buffer.alloc(32);
  trailer[6] = 4;
  trailer[7] = 2;
  trailer.writeBigUInt64BE(BigInt(objects.length), 8);
  trailer.writeBigUInt64BE(0n, 16);
  trailer.writeBigUInt64BE(BigInt(at), 24);
  return Buffer.concat([...body, table, trailer]);
}

function ref16(ref) {
  if (ref > 0xffff) throw new RangeError('plist too large');
  return Buffer.from([ref >> 8, ref & 0xff]);
}

// ---- framing ---------------------------------------------------------------------------------

export function frame(payload) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(payload.length);
  return Buffer.concat([length, payload]);
}

/** Accumulates socket chunks and returns every complete frame payload. */
export function createDeframer() {
  let pending = Buffer.alloc(0);
  return (chunk) => {
    pending = Buffer.concat([pending, chunk]);
    const frames = [];
    while (pending.length >= 4 && pending.length >= 4 + pending.readUInt32BE(0)) {
      const size = pending.readUInt32BE(0);
      frames.push(pending.subarray(4, 4 + size));
      pending = pending.subarray(4 + size);
    }
    return frames;
  };
}

// ---- client ----------------------------------------------------------------------------------

const SAFARI = 'com.apple.mobilesafari';

/**
 * One RWI connection. Emits 'message' ({ selector, argument }) for every daemon message.
 * `connect` defaults to net.createConnection; tests inject a fake duplex.
 */
export class RwiClient extends EventEmitter {
  constructor(socket, { id = randomUUID(), timeoutMs = 15000 } = {}) {
    super();
    this.socket = socket;
    this.id = id;
    this.sender = randomUUID();
    this.timeoutMs = timeoutMs;
    this.nextId = 1;
    this.pending = new Map();
    this.targetId = null;
    const deframe = createDeframer();
    socket.on('data', (chunk) => {
      for (const payload of deframe(chunk)) this.receive(decodeBplist(payload));
    });
    socket.on('error', (error) => this.fail(error));
    socket.on('close', () => this.fail(new Error('Web Inspector socket closed')));
  }

  static connect(path, options = {}, connect = net.createConnection) {
    return new Promise((resolve, reject) => {
      const socket = connect(path);
      socket.once('error', reject);
      socket.once('connect', () => {
        socket.off('error', reject);
        resolve(new RwiClient(socket, options));
      });
    });
  }

  fail(error) {
    for (const { reject } of this.pending.values()) reject(error);
    this.pending.clear();
  }

  send(selector, argument) {
    this.socket.write(frame(encodeBplist({ __selector: selector, __argument: { WIRConnectionIdentifierKey: this.id, ...argument } })));
  }

  receive({ __selector: selector, __argument: argument }) {
    this.emit('message', { selector, argument });
    if (selector !== '_rpc_applicationSentData:') return;
    const data = JSON.parse(argument.WIRMessageDataKey.toString('utf8'));
    if (data.method === 'Target.targetCreated' && data.params.targetInfo.type === 'page') {
      this.targetId = data.params.targetInfo.targetId;
      this.emit('target', this.targetId);
    } else if (data.method === 'Target.dispatchMessageFromTarget') {
      this.reply(JSON.parse(data.params.message));
    } else if (!this.targetId || data.id === undefined || data.error) this.reply(data);
    // Otherwise it is the empty ack of Target.sendMessageToTarget; the target's own reply follows.
  }

  reply(data) {
    if (data.id === undefined) {
      this.emit('event', data);
      return;
    }
    const waiter = this.pending.get(data.id);
    if (!waiter) return;
    this.pending.delete(data.id);
    if (data.error) waiter.reject(new Error(`${waiter.method}: ${data.error.message}`));
    else waiter.resolve(data.result);
  }

  /** Resolves with the first daemon message matching `selector` (and `filter`), or rejects on timeout. */
  waitFor(selector, filter = () => true) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.off('message', listen);
        reject(new Error(`timed out waiting for ${selector}`));
      }, this.timeoutMs);
      const listen = (message) => {
        if (message.selector !== selector || !filter(message.argument)) return;
        clearTimeout(timer);
        this.off('message', listen);
        resolve(message.argument);
      };
      this.on('message', listen);
    });
  }

  /** Finds Safari, waits for a page whose URL passes `match`, and opens an inspector socket to it. */
  async attach(match) {
    const apps = this.waitFor('_rpc_reportConnectedApplicationList:');
    // On a fresh boot Safari can register after the first list; take its later connect message too.
    const connected = this.waitFor('_rpc_applicationConnected:', (arg) => arg.WIRApplicationBundleIdentifierKey === SAFARI).catch(() => null);
    this.send('_rpc_reportIdentifier:', {});
    this.send('_rpc_getConnectedApplications:', {});
    const list = (await apps).WIRApplicationDictionaryKey;
    const app = Object.values(list).find((entry) => entry.WIRApplicationBundleIdentifierKey === SAFARI) ?? (await connected);
    if (!app) throw new Error('Mobile Safari is not running in the simulator');
    this.app = app.WIRApplicationIdentifierKey;
    const page = await this.findPage(match);
    this.page = page.WIRPageIdentifierKey;
    const target = new Promise((resolve) => this.once('target', resolve));
    this.send('_rpc_forwardSocketSetup:', {
      WIRApplicationIdentifierKey: this.app,
      WIRPageIdentifierKey: this.page,
      WIRSenderKey: this.sender,
      WIRAutomaticallyPause: false,
    });
    await Promise.race([target, delay(this.timeoutMs)]);
    return page;
  }

  async findPage(match) {
    const deadline = performance.now() + this.timeoutMs;
    for (;;) {
      const listing = this.waitFor('_rpc_applicationSentListing:', (arg) => arg.WIRApplicationIdentifierKey === this.app);
      this.send('_rpc_forwardGetListing:', { WIRApplicationIdentifierKey: this.app });
      const pages = Object.values((await listing).WIRListingKey);
      const page = pages.find((entry) => entry.WIRTypeKey !== 'WIRTypeJavaScript' && match(entry.WIRURLKey ?? ''));
      if (page) return page;
      if (performance.now() > deadline) throw new Error(`no Safari page matched; open pages: ${pages.map((entry) => entry.WIRURLKey).join(', ') || 'none'}`);
      await delay(500);
    }
  }

  /** Sends one Web Inspector protocol command to the attached page (through its target when multi-target). */
  command(method, params = {}) {
    const id = this.nextId;
    this.nextId += 1;
    let message = JSON.stringify({ id, method, params });
    if (this.targetId) {
      message = JSON.stringify({ id, method: 'Target.sendMessageToTarget', params: { targetId: this.targetId, message } });
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} timed out`));
      }, this.timeoutMs);
      this.pending.set(id, {
        method,
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (error) => { clearTimeout(timer); reject(error); },
      });
      this.send('_rpc_forwardSocketData:', {
        WIRApplicationIdentifierKey: this.app,
        WIRPageIdentifierKey: this.page,
        WIRSenderKey: this.sender,
        WIRSocketDataKey: Buffer.from(message, 'utf8'),
      });
    });
  }

  /** Evaluates an expression in the page and returns its JSON value; page exceptions reject. */
  async evaluate(expression, { gesture = false, awaitPromise = true } = {}) {
    const params = { returnByValue: !awaitPromise, emulateUserGesture: gesture };
    let result = await this.command('Runtime.evaluate', { ...params, expression: awaitPromise ? `(async () => (${expression}))()` : expression });
    if (awaitPromise && !result.wasThrown) {
      result = await this.command('Runtime.awaitPromise', { promiseObjectId: result.result.objectId, returnByValue: true });
    }
    if (result.wasThrown) throw new Error(`page threw: ${result.result.description}`);
    return result.result.value;
  }

  close() {
    this.socket.end();
  }
}

export function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
