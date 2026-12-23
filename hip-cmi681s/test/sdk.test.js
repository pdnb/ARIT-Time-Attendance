import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { HipDevice, parseRecord } from '../index.js';
import { encodeRecord, encodeRecord32, mockDevice } from './mock-device.js';

async function open(t, setup, options) {
  const mock = await mockDevice(t, setup);
  const device = await HipDevice.connect({ host: mock.host, port: mock.port, timeoutMs: 300, ...options });
  t.after(() => device.close());
  return { device, mock };
}
const many = (n, encode = encodeRecord) => Array.from({ length: n }, (_, i) => encode({ id: i + 1, h: i % 24, mi: i % 60, s: i % 60 }));

test('sends the documented bytes', async (t) => {
  const { device, mock } = await open(t, { records: many(100), names: { 7: Buffer.from('bob') } });
  await device.getName(7);
  await device.getRecords();
  assert.deepEqual(mock.requests, [
    '55aa0180000000000000000000000100',
    '55aa01c7070000000000000014000200',
    '55aa01b4080000000000ffff00000300',
    '55aa01a4000000006400000000040400',
    '55aa01a4000000000000010000040500',
  ]);
});

test('decodes records captured from a CMi681S', () => {
  const at = (h) => { const r = parseRecord(Buffer.from(h, 'hex')); return [r.employeeId, r.localTime, r.flag]; };
  assert.deepEqual(at('3100000000000114f09118bd0000000000000010'), ['49', '2024-09-24T08:47:20', 0]);
  assert.deepEqual(at('490000000000010af091d9d80000000000000010'), ['73', '2024-09-25T06:54:10', 0]);
  assert.deepEqual(at('31000000000000000000000000000000' + '01000008f28126ed0900001100000010'), ['1', '2024-08-06T09:59:08', 2]);
});

test('converts Thai time to UTC and keeps the flag', () => {
  const r = parseRecord(encodeRecord({ id: 5, flag: 1, h: 6, mi: 59, s: 58 }));
  assert.equal(r.localTime, '2026-12-23T06:59:58');
  assert.equal(r.date.toISOString(), '2026-12-22T23:59:58.000Z');
  assert.equal(r.flag, 1);
});

test('rejects impossible dates', () => {
  assert.throws(() => parseRecord(encodeRecord({ id: 1, mo: 2, d: 30 })), { code: 'PROTOCOL' });
  assert.throws(() => parseRecord(Buffer.alloc(20, 0xff)), { code: 'PROTOCOL' });
  assert.throws(() => parseRecord(Buffer.alloc(20)), { code: 'PROTOCOL' });
});

// 256 records fill exactly five blocks; 51/52 straddle the first block boundary.
for (const n of [0, 1, 51, 52, 256, 257, 26825]) {
  test(`reads ${n} records completely and in order`, async (t) => {
    const { device } = await open(t, { records: many(n) });
    const got = await device.getRecords();
    assert.deepEqual(got.map((r) => r.employeeId), Array.from({ length: n }, (_, i) => String(i + 1)));
  });
}

for (const n of [1, 31, 32, 33, 1532]) {
  test(`reads ${n} records from newer firmware`, async (t) => {
    const { device } = await open(t, { echo: true, deviceId: 4, records: many(n, encodeRecord32), names: { 1: Buffer.from('bob') } }, { deviceId: 4 });
    assert.deepEqual((await device.getRecords()).map((r) => r.employeeId), Array.from({ length: n }, (_, i) => String(i + 1)));
    assert.equal(await device.getName('1'), 'bob');
  });
}

for (const [name, encode, echo] of [['older', encodeRecord, false], ['newer', encodeRecord32, true]]) {
  test(`skips old records on ${name} firmware`, async (t) => {
    const { device, mock } = await open(t, { echo, records: many(300, encode) });
    for (const skip of [0, 1, 32, 51, 52, 64, 256, 299, 300, 500]) {
      const got = await device.getRecords({ skip });
      assert.deepEqual(got.map((r) => r.employeeId), Array.from({ length: Math.max(0, 300 - skip) }, (_, i) => String(skip + i + 1)), `skip ${skip}`);
    }
    // Jumping ahead is not possible: the terminal sends the next block whatever number is asked for.
    mock.requests.length = 0;
    await device.getRecords({ skip: 299 });
    const asked = mock.requests.map((q) => Buffer.from(q, 'hex')).filter((q) => q[3] === 0xa4).map((q) => q.readUInt16LE(10));
    assert.deepEqual(asked, Array.from({ length: Math.ceil((300 * encode({ id: 1 }).length) / 1024) }, (_, i) => i));
  });
}

test('rejects a corrupted block', async (t) => {
  const { device } = await open(t, { echo: true, records: many(40, encodeRecord32), reply: (q, r) => (q[3] === 0xa4 && r[500]++, r) });
  await assert.rejects(device.getRecords(), { code: 'PROTOCOL', message: /checksum/ });
});

test('reassembles replies split into small pieces', async (t) => {
  const { device } = await open(t, { records: many(90), chunk: 7 });
  assert.equal((await device.getRecords()).length, 90);
});

test('reads UTF-8, Thai windows-874 and missing names', async (t) => {
  const { device } = await open(t, { names: { 1: Buffer.from('alice'), 2: Buffer.from([0xca, 0xc1, 0xaa, 0xd2, 0xc2]) } });
  assert.deepEqual(await Promise.all([1, 2, 3].map((id) => device.getName(id))), ['alice', 'สมชาย', null]);
});

test('refuses a list that may be cut off at the counter limit', async (t) => {
  const { device } = await open(t, { count: 65535 });
  await assert.rejects(device.getRecords(), { code: 'COUNT_LIMIT' });
});

test('rejects a terminal that answers differently', async (t) => {
  await assert.rejects(open(t, { reply: () => Buffer.alloc(10, 1) }), { code: 'PROTOCOL' });
});

test('talks to a terminal with another device ID', async (t) => {
  const { device, mock } = await open(t, { deviceId: 4, records: many(60), names: { 1: Buffer.from('bob') } }, { deviceId: 4 });
  assert.equal((await device.getRecords()).length, 60);
  assert.equal(await device.getName(1), 'bob');
  assert.equal(await device.getName(2), null);
  assert.ok(mock.requests.every((q) => q.startsWith('55aa04')));
});

test('accepts an echoed request number but not a wrong one', async (t) => {
  const { device } = await open(t, { echo: true, records: many(60) });
  assert.equal((await device.getRecords()).length, 60);
  const { device: bad } = await open(t, { reply: (q, r) => (q[3] === 0xb4 && (r[8] = 9), r) });
  await assert.rejects(bad.getRecordCount(), { code: 'PROTOCOL' });
});

test('names the right device ID when the wrong one is used', async (t) => {
  await assert.rejects(open(t, { deviceId: 4 }), { code: 'DEVICE_ID', message: /deviceId: 4/ });
});

test('times out on silence and does not reuse the connection', async (t) => {
  const { device, mock } = await open(t, { reply: (q, r) => (q[3] === 0x80 ? r : null) });
  await assert.rejects(device.getRecordCount(), { code: 'TIMEOUT' });
  await assert.rejects(device.ping(), { code: 'TIMEOUT' });
  assert.equal(mock.requests.length, 2);
});

test('fails, not returns a short list, when the link drops midway', async (t) => {
  const { device } = await open(t, {
    records: many(300),
    reply: (q, r, socket) => (q[3] === 0xa4 && q.readUInt16LE(10) === 2 ? void socket.destroy() : r),
  });
  await assert.rejects(device.getRecords(), { code: 'CLOSED' });
});

test('reports a refused connection', async () => {
  await assert.rejects(HipDevice.connect({ host: '127.0.0.1', port: 1, timeoutMs: 3000 }), { code: 'CONNECT' });
});

test('CLI prints CSV', async (t) => {
  const mock = await mockDevice(t, { records: many(2) });
  const cli = fileURLToPath(new URL('../cli.js', import.meta.url));
  const out = await new Promise((ok, no) => execFile(process.execPath, [cli, 'logs', mock.host, '--port', String(mock.port)], (e, so) => (e ? no(e) : ok(so))));
  assert.equal(out, 'employee_id,local_time\n1,2026-12-23T00:00:00\n2,2026-12-23T01:01:01\n');
});
