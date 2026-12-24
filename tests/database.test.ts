// Needs an empty database it may wipe: TEST_DATABASE_URL (the name must end in _test).
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { encodeRecord, encodeRecord32, mockDevice } from '../hip-cmi681s/test/mock-device.js';
import { getAttendance, getMonthReport, getUnknownCodes } from '../lib/attendance.ts';
import { pool, q, tx } from '../lib/db.ts';
import { citizenHash } from '../lib/citizenId.ts';
import { applyImport, planImport, publicRow, signOutIfReassigned } from '../lib/employeeImport.ts';
import { setEmployeeActive } from '../lib/employment.ts';
import { login, setPassword, ssoLogin, userOf } from '../lib/login.ts';
import { hasPushSubscription, removePushSubscription, savePushSubscription, sendNotices, type Send } from '../lib/notices.ts';
import { prepareDatabase } from '../lib/setup.ts';
import { mockEnv, mockThaidEnv, testCitizen } from './mock-sso.ts';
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

test('a closed employee stops counting and cannot sign in until reopened', async () => {
  const [e] = await q<{ id: number }>("INSERT INTO employees (code, name, staff_code) VALUES ('751', 'ปิด', 'X-751') RETURNING id");
  const now = { date: '2026-12-31', minutes: 0 };
  const dates = async (from: string, to: string) => (await getAttendance(from, to, undefined, now)).find((r) => r.employee.id === e.id)?.days.map((d) => d.date);

  const reported = async (month: string) => (await getMonthReport(month, now)).some((r) => r.employee.id === e.id);
  assert.equal(await reported('2026-11'), true);
  await setEmployeeActive(e.id, false, '2026-12-22'); // before they ever had an account
  await setEmployeeActive(e.id, false, '2026-12-24'); // again: keeps the first date
  assert.deepEqual(await ssoLogin('X-751'), { error: 'closed' });
  assert.equal((await q('SELECT 1 FROM users WHERE employee_id = $1', [e.id])).length, 0);
  assert.deepEqual(await dates('2026-12-21', '2026-12-25'), ['2026-12-21']);
  assert.equal(await dates('2026-12-22', '2026-12-25'), undefined);

  assert.deepEqual([await reported('2026-11'), await reported('2026-12')], [false, false]); // months worked before closing too

  await setEmployeeActive(e.id, true, '2026-12-24');
  assert.deepEqual([await reported('2026-11'), await reported('2026-12')], [true, true]);
  assert.deepEqual(await dates('2026-12-21', '2026-12-25'), ['2026-12-21', '2026-12-24', '2026-12-25']);
  const { token } = (await ssoLogin('X-751')) as { token: string };
  const user = (await userOf(token))!;
  const endpoint = 'https://fcm.googleapis.com/fcm/send/751';
  await savePushSubscription(user.id, { endpoint, p256dh: 'p'.repeat(20), auth: 'a'.repeat(20) });

  await setEmployeeActive(e.id, false, '2026-12-25');
  assert.equal(await userOf(token), null);
  assert.deepEqual(await ssoLogin('X-751'), { error: 'closed' });
  assert.equal(await hasPushSubscription(user.id, endpoint), false);
  await setEmployeeActive(e.id, true, '2026-12-25'); // same day: as if never closed
  assert.deepEqual(await dates('2026-12-24', '2026-12-25'), ['2026-12-24', '2026-12-25']);
  assert.ok('token' in (await ssoLogin('X-751')));
  await assert.rejects(setEmployeeActive(999999, false, '2026-12-25'), /ไม่พบบุคลากรนี้/);
});

test('setup turns accounts closed earlier into closed employees, once', async () => {
  const [e] = await q<{ id: number }>("INSERT INTO employees (code, name) VALUES ('752', 'ปิดเดิม') RETURNING id");
  await q("INSERT INTO users (username, role, employee_id, active) VALUES ('752', 'employee', $1, false)", [e.id]);
  await prepareDatabase();
  await prepareDatabase();
  assert.equal((await q('SELECT 1 FROM employee_closures WHERE employee_id = $1 AND to_date IS NULL', [e.id])).length, 1);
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
  const blank = { staff_code: '', citizen_id: '', department: '', start_date: null, end_date: null };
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
  await q('ALTER TABLE employees DROP COLUMN citizen_hash, DROP COLUMN IF EXISTS citizen_last4');
  await q("UPDATE users SET password_hash = 'x:y' WHERE password_hash IS NULL");
  await q('ALTER TABLE users ALTER COLUMN password_hash SET NOT NULL');
  const before = (await q('SELECT * FROM employees')).length;
  assert.equal(await prepareDatabase(), null);
  assert.equal((await q('SELECT staff_code, citizen_hash, citizen_last4 FROM employees')).length, before);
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
  const row = { citizen_id: '', name: '', department: '', start_date: null, end_date: null };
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

test('ThaID and the university account lead to the same account', async (t) => {
  t.after(() => { for (const k of Object.keys(mockThaidEnv(''))) delete process.env[k]; });
  Object.assign(process.env, mockThaidEnv('https://thaid.example.th', 'https://time.example.ac.th'));
  const [one, two] = [testCitizen(811), testCitizen(812)].map(citizenHash);
  await q(`INSERT INTO employees (code, name, staff_code, citizen_hash, citizen_last4, end_date) VALUES
    ('811', 'หนึ่ง', 'T-811', $1, '0000', NULL), ('812', 'ลาออก', NULL, $2, '0000', '2020-01-01')`, [one, two]);
  const results = await Promise.all([ssoLogin(one, 'citizen_hash'), ssoLogin('T-811'), ssoLogin(one, 'citizen_hash')]);
  const ids = await Promise.all(results.map(async (r) => (await userOf((r as { token: string }).token))!.id));
  assert.equal(new Set(ids).size, 1);
  assert.deepEqual(await ssoLogin(two, 'citizen_hash'), { error: 'closed' });
  assert.deepEqual(await ssoLogin(citizenHash(testCitizen(813)), 'citizen_hash'), { error: 'unknown' });
  assert.deepEqual(await ssoLogin(one), { error: 'unknown' }); // not a staff code
  await setPassword(ids[0], 'temporary 811', true);
  assert.equal(await login('811', 'temporary 811'), null); // passwords are for admins while ThaID is on
  await q('UPDATE users SET active = false WHERE id = $1', [ids[0]]);
  assert.deepEqual(await ssoLogin(one, 'citizen_hash'), { error: 'closed' });
  await assert.rejects(q("UPDATE employees SET citizen_last4 = NULL WHERE code = '811'"), /check constraint/);
});

test('import stores citizen IDs as a hash, keeps them on empty cells and signs out on change', async (t) => {
  t.after(() => { delete process.env.CITIZEN_ID_KEY; });
  const row = { row: 2, name: '', staff_code: '', department: '', start_date: null, end_date: null };
  const [a, b] = [testCitizen(821), testCitizen(822)];
  await q("INSERT INTO employees (code, name, staff_code) VALUES ('821', 'เอ', 'C-1'), ('822', 'บี', NULL)");
  const put = async (code: string, citizen_id: string) => applyImport(await planImport([{ ...row, code, citizen_id }]));
  await assert.rejects(put('821', a), /CITIZEN_ID_KEY/);
  process.env.CITIZEN_ID_KEY = 'k'.repeat(64);

  const { token } = (await ssoLogin('C-1')) as { token: string };
  const saved = await put('821', a);
  assert.ok(await userOf(token)); // filling it in the first time signs nobody out
  const [stored] = await q("SELECT * FROM employees WHERE code = '821'");
  assert.deepEqual([stored.citizen_hash, stored.citizen_last4], [citizenHash(a), a.slice(-4)]);
  for (const shown of [saved, stored]) assert.ok(!JSON.stringify(shown).includes(a));
  assert.ok(!('citizen_hash' in saved[0]));

  assert.equal((await planImport([{ ...row, code: '821', citizen_id: '' }]))[0].status, 'same');
  const [taken] = await planImport([{ ...row, code: '822', citizen_id: a }]);
  assert.match(taken.error!, /เป็นของ เอ/);
  assert.ok(!JSON.stringify(publicRow(taken)).includes(a));

  await tx((db) => signOutIfReassigned(db, 'e.code = $1', '821', { staff_code: 'C-1' })); // citizen ID left as it is
  assert.ok(await userOf(token));
  await put('821', b);
  assert.equal(await userOf(token), null);

  const again = (await ssoLogin('C-1')) as { token: string };
  await tx((db) => signOutIfReassigned(db, 'e.code = $1', '821', { staff_code: 'C-1', citizen_hash: null })); // removed
  assert.equal(await userOf(again.token), null);
});

const wall = (s: string) => new Date(`${s}+07:00`);
const sub = (name: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) });
let nextCode = 500;
/** An employee with an account that turned notices on at `since`. */
async function subscriber(since = '2026-12-14T00:00') {
  const code = String(++nextCode);
  const [e] = await q<{ id: number }>('INSERT INTO employees (code, name) VALUES ($1, $1) RETURNING id', [code]);
  const [u] = await q<{ id: number }>("INSERT INTO users (username, role, employee_id, must_change) VALUES ($1, 'employee', $2, false) RETURNING id", [code, e.id]);
  await savePushSubscription(u.id, sub(code));
  await q('UPDATE push_subscriptions SET created_at = $2 WHERE user_id = $1', [u.id, wall(since)]);
  return { code, employeeId: e.id, userId: u.id };
}
const scan = async (code: string, at: string) =>
  q("INSERT INTO scans (device_id, employee_code, scanned_at, raw) VALUES ((SELECT min(id) FROM devices), $1, $2, '')", [code, at]);
function outbox(fail?: number) {
  const messages: { to: string; body: string }[] = [];
  const send: Send = async (to, message) => {
    if (fail) throw Object.assign(new Error('push failed'), { statusCode: fail });
    messages.push({ to: to.endpoint.split('/').pop()!, body: message.body });
  };
  return { messages, send };
}
const readAt = (at: string) => q('UPDATE devices SET enabled = true, last_ok_at = $1', [wall(at)]);
const fresh = () => q('TRUNCATE push_subscriptions, notices');

test('a scan is announced once, to its own person', async () => {
  await fresh();
  const me = await subscriber();
  await subscriber();
  await scan(me.code, '2026-12-22T10:24');
  await readAt('2026-12-21T00:00'); // too old for the missing-day check, which is tested separately
  const box = outbox();
  await sendNotices(wall('2026-12-22T10:29'), box.send);
  await sendNotices(wall('2026-12-22T10:30'), box.send);
  assert.deepEqual(box.messages, [{ to: me.code, body: 'บันทึกการสแกน 10:24 น.' }]);
});

test('people who have not scanned are reminded once, 10 minutes before work', async () => {
  await fresh();
  await readAt('2026-12-21T00:00');
  const missing = await subscriber();
  const here = await subscriber();
  await scan(here.code, '2026-12-22T07:30');
  const box = outbox();
  for (const time of ['08:19', '08:20', '08:21']) await sendNotices(wall(`2026-12-22T${time}`), box.send);
  assert.deepEqual(box.messages, [{ to: missing.code, body: 'เริ่มงาน 08:30 น. อย่าลืมสแกนเข้า' }]);

  await q("INSERT INTO holidays VALUES ('2026-12-23', 'วันหยุด')");
  await sendNotices(wall('2026-12-23T08:20'), box.send);
  await sendNotices(wall('2026-12-26T08:20'), box.send); // Saturday
  assert.equal(box.messages.length, 1);
});

test('people at work without a scan out are reminded once, when every scanner was read after work', async () => {
  await fresh();
  const forgot = await subscriber();
  const left = await subscriber();
  await subscriber(); // not at work
  await scan(forgot.code, '2026-12-22T08:05');
  await scan(left.code, '2026-12-22T08:05');
  await scan(left.code, '2026-12-22T16:31');
  const box = outbox();
  const reminders = () => box.messages.filter((m) => m.body.includes('อย่าลืม'));
  await readAt('2026-12-22T16:39');
  await sendNotices(wall('2026-12-22T16:45'), box.send);
  assert.deepEqual(reminders(), []);
  await readAt('2026-12-22T16:41');
  await sendNotices(wall('2026-12-22T16:44'), box.send);
  assert.deepEqual(reminders(), []);
  await sendNotices(wall('2026-12-22T16:46'), box.send);
  await sendNotices(wall('2026-12-22T16:47'), box.send);
  assert.deepEqual(reminders(), [{ to: forgot.code, body: 'ยังไม่พบการสแกนออกหลังเลิกงาน 16:30 น. อย่าลืมสแกนออก' }]);
});

test('an older database accepts reminders after setup', async () => {
  await fresh();
  await q('ALTER TABLE notices DROP CONSTRAINT notices_kind_check');
  await q("ALTER TABLE notices ADD CONSTRAINT notices_kind_check CHECK (kind IN ('scan', 'check'))");
  await prepareDatabase();
  const { employeeId } = await subscriber();
  await q("INSERT INTO notices (employee_id, kind, key) VALUES ($1, 'start', '2026-12-22'), ($1, 'end', '2026-12-22')", [employeeId]);
  await assert.rejects(q("INSERT INTO notices (employee_id, kind, key) VALUES ($1, 'other', 'x')", [employeeId]), /check constraint/);
});

test('missing days wait for 09:00 and for every scanner, then arrive as one message', async () => {
  await fresh();
  const me = await subscriber('2026-12-17T12:00');
  await scan(me.code, '2026-12-18T08:20'); // Friday: in only. Thursday 17 and Monday 21 have nothing.
  const box = outbox();
  await readAt('2026-12-21T23:00');
  await sendNotices(wall('2026-12-22T09:30'), box.send);
  await readAt('2026-12-22T07:00');
  await sendNotices(wall('2026-12-22T08:59'), box.send);
  assert.deepEqual(box.messages, []);
  await sendNotices(wall('2026-12-22T09:00'), box.send);
  await sendNotices(wall('2026-12-22T09:01'), box.send);
  assert.deepEqual(box.messages, [{ to: me.code, body: 'มี 3 วันที่ต้องตรวจสอบ' }]);
});

test('closed accounts get nothing, and dead addresses are forgotten', async () => {
  await fresh();
  await readAt('2026-12-21T00:00');
  const closed = await subscriber();
  await q('UPDATE users SET active = false WHERE id = $1', [closed.userId]);
  await scan(closed.code, '2026-12-22T10:00');
  const box = outbox();
  await sendNotices(wall('2026-12-22T10:01'), box.send);
  assert.deepEqual(box.messages, []);

  const gone = await subscriber();
  await scan(gone.code, '2026-12-22T11:00');
  await sendNotices(wall('2026-12-22T11:01'), outbox(500).send);
  assert.equal((await q('SELECT FROM push_subscriptions WHERE user_id = $1', [gone.userId])).length, 1);
  await scan(gone.code, '2026-12-22T11:30');
  await sendNotices(wall('2026-12-22T11:31'), outbox(410).send);
  assert.equal((await q('SELECT FROM push_subscriptions WHERE user_id = $1', [gone.userId])).length, 0);
});

test('a browser belongs to whoever turned it on last, and a password reset forgets it', async () => {
  await fresh();
  const first = await subscriber();
  const second = await subscriber();
  await savePushSubscription(second.userId, sub(first.code));
  assert.equal(await hasPushSubscription(first.userId, sub(first.code).endpoint), false);
  assert.equal(await hasPushSubscription(second.userId, sub(first.code).endpoint), true);
  await removePushSubscription(first.userId, sub(first.code).endpoint); // not theirs any more
  assert.equal(await hasPushSubscription(second.userId, sub(first.code).endpoint), true);
  await setPassword(second.userId, 'another-password', false);
  assert.equal(await hasPushSubscription(second.userId, sub(first.code).endpoint), false);
  await assert.rejects(savePushSubscription(second.userId, { ...sub('x'), endpoint: 'https://10.0.0.1/x' }));
});

test('an account keeps only its newest ten browsers', async () => {
  await fresh();
  const me = await subscriber();
  for (let i = 0; i < 12; i++) await savePushSubscription(me.userId, sub(`browser${i}`));
  assert.equal((await q('SELECT FROM push_subscriptions WHERE user_id = $1', [me.userId])).length, 10);
  assert.equal(await hasPushSubscription(me.userId, sub('browser11').endpoint), true);
});

test('a replaced staff code also stops the old holder’s notices', async () => {
  await fresh();
  const me = await subscriber();
  await q('UPDATE employees SET staff_code = $2 WHERE id = $1', [me.employeeId, `S${me.code}`]);
  await tx((db) => signOutIfReassigned(db, 'e.id = $1', me.employeeId, { staff_code: `S${me.code}` }));
  assert.equal(await hasPushSubscription(me.userId, sub(me.code).endpoint), true);
  await tx((db) => signOutIfReassigned(db, 'e.id = $1', me.employeeId, { staff_code: 'someone-else' }));
  assert.equal(await hasPushSubscription(me.userId, sub(me.code).endpoint), false);
});

test('a scanner that is turned off is not read and its times do not count until it is back on', async (t) => {
  await fresh();
  t.after(() => q('UPDATE devices SET enabled = true, sync_requested = false'));
  await readAt('2026-12-21T00:00');
  const me = await subscriber();
  const [on, off] = await q<Device>('SELECT * FROM devices ORDER BY id');
  await scan(me.code, '2026-12-22T08:05');
  await q("INSERT INTO scans VALUES ($1, $2, '2026-12-22 16:45', ''), ($1, '99999', '2026-12-22 08:00', '')", [off.id, me.code]);
  const times = async () => {
    const [row] = await getAttendance('2026-12-22', '2026-12-22', me.employeeId, { date: '2026-12-31', minutes: 0 });
    return [row.days[0].in, row.days[0].out];
  };
  const unknown = async () => (await getUnknownCodes()).some((u) => u.code === '99999');
  const turn = (enabled: boolean) => q('UPDATE devices SET enabled = $2, sync_requested = true WHERE id = $1', [off.id, enabled]);
  await q('UPDATE devices SET sync_requested = true');

  await turn(false);
  assert.deepEqual((await dueDevices()).map((d) => d.id), [on.id]);
  assert.deepEqual(await times(), ['08:05', null]);
  assert.equal(await unknown(), false);
  const box = outbox();
  await sendNotices(wall('2026-12-22T16:50'), box.send);
  assert.deepEqual(box.messages, []);
  assert.equal(await scans(), 3);

  await turn(true);
  assert.deepEqual(await times(), ['08:05', '16:45']);
  assert.equal(await unknown(), true);
  await sendNotices(wall('2026-12-22T16:50'), box.send);
  assert.deepEqual(box.messages, [{ to: me.code, body: 'บันทึกการสแกน 16:45 น.' }]);
});
