import net from 'node:net';

const BLOCK_SIZE = 1024;
// Two firmware generations, both measured on CMi681S units. `seconds` and `date` are byte offsets.
const LAYOUTS = [
  { size: 20, seconds: 7, date: 8, id: (b) => String(b.readUInt32LE(0)) },
  { size: 32, seconds: 19, date: 20, id: (b) => b.toString('latin1', 0, 16).replace(/\0+$/, '') },
];
const MAX_COUNT = 0xffff;

/** Every failure has a `code`: CONNECT, TIMEOUT, CLOSED, PROTOCOL, DEVICE_ID, COUNT_LIMIT. */
export class HipError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.name = 'HipError';
    this.code = code;
  }
}

const hex = (buf) => buf.toString('hex').replace(/../g, '$& ').trim();
const pad = (n) => String(n).padStart(2, '0');

/**
 * Decode one attendance record; its length (20 or 32 bytes) selects the layout.
 * Packed date, low bit first: flag:2 year-1900:10 month:4 day:5 hour:5 minute:6
 */
export function parseRecord(buf, utcOffsetMinutes = 420) {
  const layout = LAYOUTS.find((l) => l.size === buf.length);
  if (!layout) throw new HipError('PROTOCOL', `Record must be 20 or 32 bytes, got ${buf.length}`);
  const packed = buf.readUInt32LE(layout.date);
  const year = 1900 + ((packed >>> 2) & 0x3ff);
  const month = (packed >>> 12) & 0xf;
  const day = (packed >>> 16) & 0x1f;
  const hour = (packed >>> 21) & 0x1f;
  const minute = packed >>> 26;
  const second = buf[layout.seconds];
  const employeeId = layout.id(buf);
  const wall = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  // The year floor also catches terminals that use a different record layout.
  const valid = /^\d+$/.test(employeeId) && year >= 2000 && year < 2100 && wall.getUTCMonth() === month - 1 && wall.getUTCDate() === day && hour < 24 && minute < 60 && second < 60;
  if (!valid) throw new HipError('PROTOCOL', `Invalid date in record: ${hex(buf)}`);
  return {
    employeeId,
    localTime: `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:${pad(second)}`,
    date: new Date(wall.getTime() - utcOffsetMinutes * 60_000),
    flag: packed & 3,
    raw: buf.toString('hex'),
  };
}

/** Pick the record length whose layout decodes every whole record in the first block. */
function detectSize(block, total) {
  const fits = LAYOUTS.filter(({ size }) => {
    const n = Math.min(total, Math.floor(block.length / size));
    try {
      for (let i = 0; i < n; i++) parseRecord(block.subarray(i * size, (i + 1) * size));
      return true;
    } catch {
      return false;
    }
  });
  if (fits.length !== 1) throw new HipError('PROTOCOL', `Unknown record layout: ${hex(block.subarray(0, 32))}`);
  return fits[0].size;
}

function decodeName(buf) {
  const end = buf.indexOf(0);
  const bytes = end < 0 ? buf : buf.subarray(0, end);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
  } catch {
    return new TextDecoder('windows-874').decode(bytes).trim();
  }
}

/** Only read commands exist here; there is deliberately no way to send an arbitrary one. */
export class HipDevice {
  #socket;
  #buffer = Buffer.alloc(0);
  #waiter = null;
  #failure = null;
  #queue = Promise.resolve();
  #sequence = 1; // non-zero from the start, so the first reply shows whether it is echoed
  #echoes = false;
  #options;
  #ok;
  #missing;

  constructor(socket, options) {
    this.#socket = socket;
    this.#options = options;
    const id = options.deviceId.toString(16).padStart(2, '0');
    this.#ok = `aa55${id}01000000000000`;
    this.#missing = `aa55${id}00000000000000`;
    socket.on('data', (chunk) => {
      options.trace?.('<', hex(chunk));
      this.#buffer = Buffer.concat([this.#buffer, chunk]);
      this.#waiter?.check();
    });
    socket.on('error', (cause) => this.#fail(new HipError('CLOSED', `Connection lost: ${cause.message}`, { cause })));
    socket.on('close', () => this.#fail(new HipError('CLOSED', 'Connection closed')));
  }

  /** Open a connection and check that the terminal speaks this protocol. */
  static async connect({ host, port = 5005, deviceId = 1, timeoutMs = 5000, utcOffsetMinutes = 420, trace } = {}) {
    if (!host) throw new TypeError('host is required');
    if (!Number.isInteger(deviceId) || deviceId < 1 || deviceId > 255) throw new TypeError('deviceId must be 1-255');
    const socket = await new Promise((resolve, reject) => {
      const s = net.connect({ host, port });
      const fail = (message, cause) => {
        clearTimeout(timer);
        s.destroy();
        reject(new HipError('CONNECT', `Cannot connect to ${host}:${port}: ${message}`, { cause }));
      };
      const timer = setTimeout(() => fail(`no answer in ${timeoutMs} ms`), timeoutMs);
      const onError = (e) => fail(e.code ?? e.message, e);
      s.once('error', onError);
      s.once('connect', () => {
        clearTimeout(timer);
        s.off('error', onError);
        resolve(s);
      });
    });
    const device = new HipDevice(socket, { deviceId, timeoutMs, utcOffsetMinutes, trace });
    try {
      await device.ping();
      return device;
    } catch (e) {
      device.close();
      throw e;
    }
  }

  async ping() {
    const r = await this.#request([0x01, 0x80], 10);
    const actual = r[2];
    if (actual !== this.#options.deviceId && r.toString('hex') === `aa55${r.toString('hex', 2, 3)}01000000000000`) {
      const error = new HipError('DEVICE_ID', `Terminal answers as device ID ${actual}, not ${this.#options.deviceId}; connect with deviceId: ${actual}`);
      this.#fail(error);
      throw error;
    }
    if (r.toString('hex') !== this.#ok) this.#malformed('ping', r);
  }

  /** Number of stored attendance records. */
  async getRecordCount() {
    const r = await this.#request([0x01, 0xb4, 0x08, 0, 0, 0, 0, 0, 0xff, 0xff], 10);
    if (r.toString('hex', 0, 4) !== this.#ok.slice(0, 8) || r.readUInt32LE(6) !== 0) this.#malformed('record count', r);
    return r.readUInt16LE(4);
  }

  /** Employee name, or null when the ID is unknown or has no name. */
  async getName(employeeId) {
    const id = /^\d+$/.test(employeeId) ? Number(employeeId) : NaN;
    if (!(id <= 0xffffffff)) throw new TypeError('employeeId must be a 32-bit unsigned integer');
    const payload = Buffer.from([0x01, 0xc7, 0, 0, 0, 0, 0, 0, 0, 0, 0x14, 0]);
    payload.writeUInt32LE(id, 2);
    const r = await this.#request(payload, 32 + this.#trailer);
    const header = r.toString('hex', 0, 12);
    if (header === this.#missing + '55aa') return null;
    if (header !== this.#ok + '55aa') this.#malformed('name', r);
    return decodeName(r.subarray(12, 22)) || null;
  }

  /**
   * All stored records in the terminal's own order. Records are yielded as blocks arrive,
   * so commit them only after the loop ends without throwing.
   * `skip` leaves out that many of the oldest stored records. They are still downloaded: older firmware
   * ignores the block number and always sends the next block, so jumping ahead returns the wrong records.
   */
  async *records({ skip = 0 } = {}) {
    if (!Number.isInteger(skip) || skip < 0) throw new TypeError('skip must be a non-negative integer');
    const total = await this.getRecordCount();
    if (total === MAX_COUNT) throw new HipError('COUNT_LIMIT', `Terminal reports ${MAX_COUNT} records, the most this protocol can count; the list may be incomplete`);
    if (total <= skip) return;
    let pending = await this.#block(total, 0);
    const size = detectSize(pending, total);
    const blocks = Math.ceil((total * size) / BLOCK_SIZE);
    let at = skip * size;
    let left = total - skip;
    for (let block = 0; block < blocks; block++) {
      if (block > 0) pending = Buffer.concat([pending, await this.#block(total, block)]);
      for (; left > 0 && at + size <= pending.length; at += size, left--) {
        yield parseRecord(pending.subarray(at, at + size), this.#options.utcOffsetMinutes);
      }
      const used = Math.min(at, pending.length);
      pending = pending.subarray(used);
      at -= used;
    }
  }

  async getRecords(options) {
    const out = [];
    for await (const record of this.records(options)) out.push(record);
    return out;
  }

  close() {
    this.#fail(new HipError('CLOSED', 'Connection closed'));
  }

  async [Symbol.asyncDispose]() {
    this.close();
  }

  get #trailer() {
    return this.#echoes ? 4 : 2;
  }

  async #block(total, block) {
    const payload = Buffer.from([0x01, 0xa4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x04]);
    if (block === 0) payload.writeUInt16LE(total, 6);
    else payload.writeUInt16LE(block, 8);
    const r = await this.#request(payload, 12 + BLOCK_SIZE + this.#trailer);
    if (r.toString('hex', 0, 12) !== this.#ok + '55aa') this.#malformed(`record block ${block}`, r);
    // Newer firmware ends with a checksum: the sum of every byte from the 55 aa marker on. Older firmware sends zeros.
    let sum = 0;
    if (this.#echoes) for (let i = 10; i < 12 + BLOCK_SIZE; i++) sum += r[i];
    if (r.readUIntLE(12 + BLOCK_SIZE, this.#trailer) !== sum) this.#malformed(`record block ${block} checksum`, r);
    return r.subarray(12, 12 + BLOCK_SIZE);
  }

  // One request at a time: replies carry no ID, so overlapping requests could be mixed up.
  #request(payload, length) {
    const result = this.#queue.then(() => this.#exchange(payload, length));
    this.#queue = result.catch(() => {});
    return result;
  }

  async #exchange(payload, length) {
    if (this.#failure) throw this.#failure;
    if (this.#buffer.length) this.#malformed('unexpected extra data', this.#buffer);
    const packet = Buffer.alloc(16);
    packet.writeUInt16BE(0x55aa, 0);
    packet.set(payload, 2);
    packet[2] = this.#options.deviceId;
    const sequence = this.#sequence;
    packet.writeUInt16LE(sequence, 14);
    this.#sequence = (this.#sequence + 1) & 0xffff;
    this.#options.trace?.('>', hex(packet));
    this.#socket.write(packet);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const got = this.#buffer.length;
        this.#fail(new HipError('TIMEOUT', `Expected ${length} bytes, got ${got} in ${this.#options.timeoutMs} ms${got ? `: ${hex(this.#buffer.subarray(0, 32))}` : ''}`));
      }, this.#options.timeoutMs);
      const finish = (fn, value) => {
        clearTimeout(timer);
        this.#waiter = null;
        fn(value);
      };
      this.#waiter = {
        check: () => {
          if (this.#buffer.length < length) return;
          const reply = Buffer.from(this.#buffer.subarray(0, length));
          // Some firmware echoes the request number here, some always sends 0. Any other value is left in place and rejected.
          if (sequence !== 0 && reply.readUInt16LE(8) === sequence) {
            this.#echoes = true;
            reply.writeUInt16LE(0, 8);
          }
          this.#buffer = this.#buffer.subarray(length);
          finish(resolve, reply);
        },
        fail: (e) => finish(reject, e),
      };
      this.#waiter.check();
    });
  }

  // After any failure the stream position is unknown, so the connection is never reused.
  #fail(error) {
    this.#failure ??= error;
    this.#socket.destroy();
    this.#waiter?.fail(this.#failure);
  }

  #malformed(what, buf) {
    const error = new HipError('PROTOCOL', `Unexpected reply (${what}): ${hex(buf.subarray(0, 32))}`);
    this.#fail(error);
    throw error;
  }
}
