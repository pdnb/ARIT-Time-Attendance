// Needs an empty database it may wipe: TEST_DATABASE_URL (the name must end in _test).
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { encodeRecord, encodeRecord32, mockDevice } from '../hip-cmi681s/test/mock-device.js';
import { getAttendance } from '../lib/attendance.ts';
import { pool, q } from '../lib/db.ts';
import { applyImport, planImport } from '../lib/employeeImport.ts';
import { login, setPassword, ssoLogin, userOf } from '../lib/login.ts';
import { prepareDatabase } from '../lib/setup.ts';
import { mockEnv } from './mock-sso.ts';
import { dueDevices, needsFullRead, syncDevice, type Device } from '../worker/sync.ts';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('Set TEST_DATABASE_URL to a disposable database whose name ends in _test');
process.env.DATABASE_URL = url;

let adminPassword: string;
before(async () => {
  await q('DROP SCHEMA public CASCADE');
  await q('CREATE SCHEMA public');
  adminPassword = (await prepareDatabase())!;
});
beforeEach(() => q('TRUNCATE scans, adjustments, holidays'));
after(() => pool().end());

const device = async () => (await q<Device>('SELECT * FROM devices ORDER BY id LIMIT 1'))[0];
async function point(mock: { host: string; port: number }, no = 1) {
  await q('UPDATE devices SET host = $1, port = $2, device_no = $3, last_count = 0, last_full_at = NULL, last_error = NULL WHERE id = (SELECT min(id) FROM devices)', [mock.host, mock.port, no]);
}
const scans = async () => (await q<{ n: number }>('SELECT count(*)::int AS n FROM scans'))[0].n;

test('setup can run again without creating a second admin', async () => {
  assert.equal(await prepareDatabase(), null);
  assert.equal((await q('SELECT * FROM devices')).length, 2);
});

test('first sync reads everything, later ones only the tail', async (t) => {
  const records = Array.from({ length: 400 }, (_, i) => encodeRecord({ id: (i % 40) + 1, h: Math.floor(i / 40) + 7, mi: i % 40 }));
  await point(await mockDevice(t, { records }));
  assert.deepEqual(await syncDevice(await device()), { added: 400, read: 400, full: true });
  assert.deepEqual(await syncDevice(await device()), { added: 0, read: 0, full: false });
  records.push(encodeRecord({ id: 99, h: 20 }));
  await point2(await mockDevice(t, { records }));
  assert.deepEqual(await syncDevice(await device()), { added: 1, read: 101, full: false });
});
const point2 = (mock: { host: string; port: number }) => q('UPDATE devices SET port = $1 WHERE id = (SELECT min(id) FROM devices)', [mock.port]);

test('a cleared scanner is read in full and old scans are kept', async (t) => {
  await point(await mockDevice(t, { records: Array.from({ length: 200 }, (_, i) => encodeRecord({ id: i + 1 })) }));
  await syncDevice(await device());
  await point2(await mockDevice(t, { records: [encodeRecord({ id: 1, h: 17 })] }));
  assert.deepEqual(await syncDevice(await device()), { added: 1, read: 1, full: true });
  assert.equal(await scans(), 201);
});

test('a read that fails midway stores nothing and records the error', async (t) => {
  const mock = await mockDevice(t, { records: Array.from({ length: 300 }, (_, i) => encodeRecord({ id: i + 1 })), reply: (r: Buffer, normal: Buffer, s: { destroy(): void }) => (r[3] === 0xa4 && r.readUInt16LE(10) === 3 ? (s.destroy(), null) : normal) });
  await point(mock);
  assert.ok('error' in (await syncDevice(await device())));
  assert.equal(await scans(), 0);
  const d = await q<{ last_error: string; last_count: number }>('SELECT last_error, last_count FROM devices ORDER BY id LIMIT 1');
  assert.ok(d[0].last_error);
  assert.equal(d[0].last_count, 0);
});

test('nightly full read and due times', async () => {
  const at = (s: string) => new Date(`${s}+07:00`);
  assert.equal(needsFullRead(at('2026-12-22T02:00'), at('2026-12-22T15:00')), false);
  assert.equal(needsFullRead(at('2026-12-22T02:00'), at('2026-12-23T00:01')), true);
  assert.equal(needsFullRead(at('2026-12-22T02:00'), at('2026-12-23T09:00')), false);
  assert.equal(needsFullRead(at('2026-12-20T02:00'), at('2026-12-22T09:00')), true);
  await q('UPDATE devices SET last_attempt_at = now(), sync_requested = false');
  assert.equal((await dueDevices()).length, 0);
  await q('UPDATE devices SET sync_requested = true WHERE id = (SELECT min(id) FROM devices)');
  assert.equal((await dueDevices()).length, 1);
});

test('attendance joins both scanners and respects employment dates', async (t) => {
  const [e] = await q<{ id: number }>("INSERT INTO employees (code, name, start_date) VALUES ('7', 'ทดสอบ', '2026-12-22') RETURNING id");
  const [a, b] = await q<Device>('SELECT * FROM devices ORDER BY id');
  await point(await mockDevice(t, { echo: true, deviceId: 4, records: [encodeRecord32({ id: 7, h: 8, mi: 5 })] }), 4);
  assert.deepEqual(await syncDevice(await device()), { added: 1, read: 1, full: true });
  await q("INSERT INTO scans VALUES ($1, '7', '2026-12-23 16:45', ''), ($1, '7', '2026-12-24 00:00', ''), ($1, '8', '2026-12-23 05:00', '')", [b.id]);
  const now = { date: '2026-12-31', minutes: 0 };
  const [row] = await getAttendance('2026-12-21', '2026-12-23', e.id, now);
  assert.deepEqual(row.days.map((d) => [d.date, d.in, d.out, d.status]), [['2026-12-22', null, null, 'absent'], ['2026-12-23', '08:05', '16:45', 'complete']]);
  assert.ok(a.id !== b.id);
});

test('login, forced change, lockout and sign-out on reset', async () => {
  assert.equal(await login('admin', 'wrong'), null);
  assert.equal(await login('nobody', 'wrong'), null);
  const token = (await login('admin', adminPassword))!;
  const user = (await userOf(token))!;
  assert.deepEqual([user.role, user.must_change], ['admin', true]);
  await setPassword(user.id, 'new password 1', false);
  assert.equal(await userOf(token), null);
  assert.deepEqual(await Promise.all(Array.from({ length: 8 }, () => login('admin', 'guess'))), Array(8).fill(null));
  assert.equal(await login('admin', 'new password 1'), null); // locked
  await q("UPDATE users SET locked_until = now() - interval '1 second'");
  assert.ok(await login('admin', 'new password 1'));
});

test('import adds and updates people, keeps empty cells and never touches the rest', async () => {
  await q("INSERT INTO employees (code, name, department, start_date) VALUES ('701', 'เดิม', 'งานเดิม', '2025-01-01'), ('702', 'ไม่อยู่ในไฟล์', '', NULL)");
  await q("INSERT INTO scans SELECT id, '703', '2025-03-04 08:00', '' FROM devices ORDER BY id LIMIT 1");
  const blank = { staff_code: '', department: '', start_date: null, end_date: null };
  const file = [
    { ...blank, row: 2, code: '701', name: 'ใหม่' },
    { ...blank, row: 3, code: '703', name: 'คนใหม่' },
    { ...blank, row: 4, code: '704', name: '' },
    { ...blank, row: 5, code: 'x', name: 'ผิด', error: 'ผิด' },
    { ...blank, row: 6, code: '701', name: 'ก', end_date: '2024-01-01' },
  ];
  const plan = await planImport(file);
  assert.deepEqual(plan.map((r) => r.status), ['update', 'new', 'blank', 'error', 'error']);
  assert.equal(plan[0].oldName, 'เดิม');
  assert.equal((await applyImport(plan)).length, 2);
  assert.deepEqual(await q("SELECT code, name, department, start_date FROM employees WHERE code LIKE '70_' ORDER BY code"), [
    { code: '701', name: 'ใหม่', department: 'งานเดิม', start_date: '2025-01-01' },
    { code: '702', name: 'ไม่อยู่ในไฟล์', department: '', start_date: null },
    { code: '703', name: 'คนใหม่', department: '', start_date: '2025-03-04' },
  ]);
  assert.deepEqual((await planImport(file.slice(0, 2))).map((r) => r.status), ['same', 'same']);
});

test('an older database gains the new columns and keeps its rows', async () => {
  await q('ALTER TABLE employees DROP COLUMN staff_code');
  await q("UPDATE users SET password_hash = 'x:y' WHERE password_hash IS NULL");
  await q('ALTER TABLE users ALTER COLUMN password_hash SET NOT NULL');
  const before = (await q('SELECT * FROM employees')).length;
  assert.equal(await prepareDatabase(), null);
  assert.equal((await q('SELECT staff_code FROM employees')).length, before);
});

test('university sign-in creates one account, and passwords stay for admins only', async (t) => {
  t.after(() => { for (const k of Object.keys(mockEnv(''))) delete process.env[k]; });
  await q(`INSERT INTO employees (code, name, staff_code, end_date) VALUES
    ('801', 'หนึ่ง', 'T-001', NULL), ('802', 'สอง', 'T-002', NULL), ('803', 'ลาออก', 'T-003', '2020-01-01')`);
  const people = await q<{ id: number }>("SELECT id FROM employees WHERE code IN ('801', '802') ORDER BY code");
  await q("INSERT INTO users (username, password_hash, role, employee_id) VALUES ('802', 'x', 'employee', $1)", [people[1].id]);
  const [two] = await q<{ id: number }>("SELECT id FROM users WHERE username = '802'");
  await setPassword(two.id, 'temporary 2', true);

  const results = await Promise.all([1, 2, 3, 4].map(() => ssoLogin('T-001')));
  assert.ok(results.every((r) => 'token' in r));
  assert.equal((await q("SELECT * FROM users WHERE username = '801'")).length, 1);
  const one = (await userOf((results[0] as { token: string }).token))!;
  assert.deepEqual([one.role, one.employee_id, one.must_change, one.can_use_password], ['employee', people[0].id, false, false]);
  for (const guess of ['decoy', '', 'null']) assert.equal(await login('801', guess), null); // no password at all

  assert.deepEqual(await ssoLogin('T-404'), { error: 'unknown' });
  assert.deepEqual(await ssoLogin('801'), { error: 'unknown' }); // a scanner code is not a staff code
  assert.deepEqual(await ssoLogin('T-003'), { error: 'closed' });

  assert.equal((await userOf((await login('802', 'temporary 2'))!))!.must_change, true);
  Object.assign(process.env, mockEnv('https://sso.example.ac.th', 'https://time.example.ac.th'));
  assert.equal(await login('802', 'temporary 2'), null);
  assert.equal((await userOf(((await ssoLogin('T-002')) as { token: string }).token))!.must_change, false);
  await q("UPDATE users SET role = 'admin' WHERE id = $1", [two.id]);
  const admin = (await userOf((await login('802', 'temporary 2'))!))!;
  assert.deepEqual([admin.must_change, admin.can_use_password], [true, true]);
  await q('UPDATE users SET active = false WHERE id = $1', [two.id]);
  assert.deepEqual(await ssoLogin('T-002'), { error: 'closed' });
});

test('import fills in staff codes, refuses ones in use and signs out on change', async () => {
  const row = { name: '', department: '', start_date: null, end_date: null };
  await q("INSERT INTO employees (code, name, staff_code) VALUES ('901', 'เอ', 'S-1'), ('902', 'บี', NULL)");
  const { token } = (await ssoLogin('S-1')) as { token: string };
  const plan = await planImport([{ ...row, row: 2, code: '901', staff_code: '' }, { ...row, row: 3, code: '902', staff_code: 'S-1' }]);
  assert.deepEqual(plan.map((r) => [r.status, r.staff_code]), [['same', 'S-1'], ['error', 'S-1']]);
  await applyImport(await planImport([{ ...row, row: 2, code: '902', staff_code: 'S-2' }]));
  assert.ok(await userOf(token));
  await applyImport(await planImport([{ ...row, row: 2, code: '901', staff_code: 'S-9' }]));
  assert.equal(await userOf(token), null);
  assert.deepEqual(await q("SELECT code, staff_code FROM employees WHERE code IN ('901', '902') ORDER BY code"), [{ code: '901', staff_code: 'S-9' }, { code: '902', staff_code: 'S-2' }]);
});
