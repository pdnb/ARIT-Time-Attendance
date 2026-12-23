import net from 'node:net';

const OK = 'aa550101000000000000';

export function encodeRecord({ id, flag = 0, y = 2026, mo = 12, d = 23, h = 8, mi = 30, s = 0 }) {
  const b = Buffer.alloc(20);
  b.writeUInt32LE(id, 0);
  b[6] = 1;
  b[7] = s;
  b.writeUInt32LE((flag | ((y - 1900) << 2) | (mo << 12) | (d << 16) | (h << 21) | (mi << 26)) >>> 0, 8);
  b[19] = 0x10;
  return b;
}

export function encodeRecord32({ id, s = 0, ...rest }) {
  const b = Buffer.alloc(32);
  b.write(String(id));
  b[16] = 1;
  b[19] = s;
  encodeRecord({ id: 0, ...rest }).copy(b, 20, 8, 12);
  return b;
}

/** Simulated terminal. Like the real older firmware, it ignores the requested block number: block 0 restarts the list, anything else gets the next block. `echo` selects the newer firmware: echoed request numbers and block checksums. `reply(request, normalReply)` may replace a reply; null means stay silent. */
export async function mockDevice(t, { records = [], names = {}, count = records.length, chunk = Infinity, deviceId = 1, echo = false, reply } = {}) {
  const trailer = echo ? 4 : 2;
  const requests = [];
  const all = Buffer.concat(records);
  const answer = (q, state) => {
    switch (q[3]) {
      case 0x80: return Buffer.from(OK, 'hex');
      case 0xb4: {
        const r = Buffer.from(OK, 'hex');
        r.writeUInt16LE(count, 4);
        return r;
      }
      case 0xc7: {
        const name = names[q.readUInt32LE(4)];
        const r = Buffer.alloc(32 + trailer);
        r.write((name ? OK : 'aa550100000000000000') + '55aa', 'hex');
        if (name) r.set(name, 12);
        return r;
      }
      case 0xa4: {
        state.block = q.readUInt16LE(10) === 0 ? 0 : state.block + 1;
        const at = state.block * 1024;
        const r = Buffer.alloc(1036 + trailer);
        r.write(OK + '55aa', 'hex');
        r.fill(0xff, 12, 1036);
        all.copy(r, 12, at, at + 1024);
        if (echo) r.writeUInt32LE(r.subarray(10, 1036).reduce((a, b) => a + b, 0), 1036);
        return r;
      }
    }
  };
  const server = net.createServer((s) => {
    let buf = Buffer.alloc(0);
    const state = { block: 0 };
    s.on('error', () => {});
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 16) {
        const q = buf.subarray(0, 16);
        buf = buf.subarray(16);
        requests.push(q.toString('hex'));
        const normal = answer(q, state);
        normal[2] = deviceId;
        if (echo) q.copy(normal, 8, 14, 16);
        const r = reply ? reply(q, normal, s) : normal;
        for (let i = 0; r && i < r.length; i += chunk) s.write(r.subarray(i, i + chunk));
      }
    });
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => server.close());
  return { host: '127.0.0.1', port: server.address().port, requests };
}
