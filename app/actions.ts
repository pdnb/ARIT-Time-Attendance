'use server';

import { isIP } from 'node:net';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { q, tx } from '../lib/db.ts';
import { citizenHash, citizenId, isCitizenId } from '../lib/citizenId.ts';
import { applyImport, signOutIfReassigned, MAX_IMPORT_BYTES, planImport, publicRow, readEmployeeFile, type ImportRow } from '../lib/employeeImport.ts';
import { createSession, endSession, login, setPassword, type User } from '../lib/login.ts';
import { ssoEnabled } from '../lib/oauth.ts';
import { hashPassword, temporaryPassword } from '../lib/passwords.ts';
import { hasPushSubscription, pushConfig, pushSender, removePushSubscription, savePushSubscription, type Subscription } from '../lib/notices.ts';
import { Problem } from '../lib/problem.ts';
import { isDate, toMinutes, type Rules } from '../lib/rules.ts';
import { MAX_STAFF_CODE, staffCode } from '../lib/staffCode.ts';
import { clearSessionCookie, currentUser, sessionToken, setSessionCookie } from '../lib/session.ts';

export type Result<T = void> = { ok: true; data: T } | { ok: false; error: string };

const text = (v: unknown, label: string, max: number, required = true): string => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (required && !s) throw new Problem(`กรุณากรอก${label}`);
  if (s.length > max) throw new Problem(`${label}ยาวเกิน ${max} ตัวอักษร`);
  return s;
};
const whole = (v: unknown, label: string, min: number, max: number): number => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new Problem(`${label}ต้องเป็นจำนวนเต็ม ${min}–${max}`);
  return v;
};
const date = (v: unknown, label: string): string => {
  if (!isDate(v)) throw new Problem(`${label}ไม่ถูกต้อง`);
  return v;
};
const optionalDate = (v: unknown, label: string) => (v ? date(v, label) : null);
const time = (v: unknown, label: string): string => {
  if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new Problem(`${label}ไม่ถูกต้อง`);
  return v;
};

const TAKEN: Record<string, string> = {
  employees_staff_code: 'รหัสบุคลากรนี้เป็นของพนักงานคนอื่นแล้ว',
  employees_citizen_hash: 'เลขบัตรประชาชนนี้เป็นของพนักงานคนอื่นแล้ว',
};

/** Every admin action goes through here: checks the role on the server and records what was done (not when `record` is false). */
async function admin<T>(action: string, detail: unknown, work: (me: User) => Promise<T>, record = true): Promise<Result<T>> {
  try {
    const me = await currentUser();
    if (!me || me.role !== 'admin' || me.must_change) throw new Problem('ไม่มีสิทธิ์ กรุณาเข้าสู่ระบบใหม่');
    const data = await work(me);
    if (!record) return { ok: true, data };
    await q('INSERT INTO audit (user_id, action, detail) VALUES ($1, $2, $3)', [me.id, action, JSON.stringify(detail ?? null)]);
    revalidatePath('/', 'layout');
    return { ok: true, data };
  } catch (e) {
    if (e instanceof Problem) return { ok: false, error: e.message };
    const { code, constraint } = e as { code?: string; constraint?: string };
    if (code === '23505') return { ok: false, error: TAKEN[constraint ?? ''] ?? 'มีข้อมูลนี้อยู่แล้ว' };
    console.error(action, e);
    return { ok: false, error: 'บันทึกไม่สำเร็จ กรุณาลองใหม่' };
  }
}

export async function signIn(values: { username: string; password: string }): Promise<Result> {
  const username = String(values?.username ?? '').trim();
  const password = String(values?.password ?? '');
  const token = username.length <= 100 && password.length <= 200 ? await login(username, password) : null;
  if (!token) return { ok: false, error: ssoEnabled() ? 'เข้าสู่ระบบไม่สำเร็จ รหัสผ่านใช้ได้เฉพาะผู้ดูแล ถ้าผิดครบ 5 ครั้งต้องรอ 15 นาที' : 'เข้าสู่ระบบไม่สำเร็จ ตรวจสอบรหัสพนักงานและรหัสผ่าน ถ้าผิดครบ 5 ครั้งต้องรอ 15 นาที' };
  await setSessionCookie(token);
  redirect('/');
}

export async function signOut() {
  await endSession(await sessionToken());
  await clearSessionCookie();
  redirect('/login');
}

export async function changePassword(values: { current: string; next: string }): Promise<Result> {
  const me = await currentUser();
  if (!me) redirect('/login');
  if (!me.can_use_password) return { ok: false, error: 'บัญชีนี้ไม่ได้ใช้รหัสผ่าน จึงไม่มีรหัสผ่านให้เปลี่ยน' };
  const current = String(values?.current ?? '');
  const next = String(values?.next ?? '');
  if (next.length < 8 || next.length > 200) return { ok: false, error: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร' };
  if (next === current || next === me.username) return { ok: false, error: 'รหัสผ่านใหม่ต้องไม่ซ้ำรหัสเดิมหรือรหัสพนักงาน' };
  if (current.length > 200 || !(await login(me.username, current))) return { ok: false, error: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' };
  await setPassword(me.id, next, false);
  await setSessionCookie(await createSession(me.id));
  redirect('/');
}

/** Notices are only for the signed-in person's own times, so the account always comes from the session. */
async function employee(): Promise<User | null> {
  const me = await currentUser();
  return me && me.employee_id && !me.must_change ? me : null;
}
const DENIED = { ok: false, error: 'ไม่มีสิทธิ์ กรุณาเข้าสู่ระบบใหม่' } as const;

/** Returns whether the test message went out. */
export async function subscribePush(sub: Subscription): Promise<Result<boolean>> {
  const me = await employee();
  const config = pushConfig();
  if (!me || !config) return DENIED;
  try {
    await savePushSubscription(me.id, sub);
  } catch (e) {
    console.error('push.subscribe', e);
    return { ok: false, error: 'เปิดการแจ้งเตือนไม่สำเร็จ' };
  }
  try {
    await pushSender(config)(sub, { title: 'SRU TimeView', body: 'เปิดการแจ้งเตือนบนเครื่องนี้แล้ว' }, 300);
    return { ok: true, data: true };
  } catch (e) {
    console.error('push.test', e);
    return { ok: true, data: false };
  }
}

export async function unsubscribePush(endpoint: string): Promise<Result> {
  const me = await employee();
  if (!me) return DENIED;
  await removePushSubscription(me.id, String(endpoint));
  return { ok: true, data: undefined };
}

export async function pushState(endpoint: string): Promise<Result<boolean>> {
  const me = await employee();
  if (!me) return DENIED;
  return { ok: true, data: await hasPushSubscription(me.id, String(endpoint)) };
}

export type EmployeeInput = { id?: number; code: string; staff_code?: string | null; citizen_id?: string; remove_citizen?: boolean; name: string; department?: string; start_date?: string | null; end_date?: string | null };

/** An empty `citizen_id` keeps the stored one, because the form cannot show it. */
export async function saveEmployee({ citizen_id, remove_citizen, ...v }: EmployeeInput): Promise<Result> {
  // The full citizen ID must not reach the audit log.
  const detail: Record<string, unknown> = { ...v };
  return admin('employee.save', detail, async () => {
    const code = text(v.code, 'รหัสพนักงาน', 16);
    if (!/^(0|[1-9]\d*)$/.test(code)) throw new Problem('รหัสพนักงานต้องเป็นตัวเลข ไม่ขึ้นต้นด้วย 0');
    const start = optionalDate(v.start_date, 'วันเริ่มงาน');
    const end = optionalDate(v.end_date, 'วันสิ้นสุด');
    if (start && end && end < start) throw new Problem('วันสิ้นสุดต้องไม่ก่อนวันเริ่มงาน');
    const fields = [code, text(v.name, 'ชื่อ', 200), text(v.department, 'หน่วยงาน', 200, false), start, end, staffCode(text(v.staff_code, 'รหัสบุคลากร', MAX_STAFF_CODE, false)) || null];
    const id = citizenId(text(citizen_id, 'เลขบัตรประชาชน', 40, false));
    if (id && !isCitizenId(id)) throw new Problem('เลขบัตรประชาชนไม่ถูกต้อง ตรวจตัวเลขทั้ง 13 หลัก');
    const change = Boolean(id) || remove_citizen === true;
    const citizen = id ? [citizenHash(id), id.slice(-4)] : [null, null];
    if (change) detail.citizen_last4 = citizen[1];
    await tx(async (db) => {
      if (v.id === undefined) {
        await db.query('INSERT INTO employees (code, name, department, start_date, end_date, staff_code, citizen_hash, citizen_last4) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [...fields, ...citizen]);
        return;
      }
      await signOutIfReassigned(db, 'e.id = $1', v.id, { staff_code: fields[5], ...(change && { citizen_hash: citizen[0] }) });
      const { rowCount } = await db.query('UPDATE employees SET code = $1, name = $2, department = $3, start_date = $4, end_date = $5, staff_code = $6 WHERE id = $7', [...fields, v.id]);
      if (!rowCount) throw new Problem('ไม่พบพนักงานนี้');
      if (change) await db.query('UPDATE employees SET citizen_hash = $1, citizen_last4 = $2 WHERE id = $3', [...citizen, v.id]);
      await db.query('UPDATE users SET username = $1 WHERE employee_id = $2', [code, v.id]);
    });
  });
}

const planFrom = async (form: FormData) => {
  const file = form instanceof FormData ? form.get('file') : null;
  if (!(file instanceof File)) throw new Problem('กรุณาเลือกไฟล์');
  if (file.size > MAX_IMPORT_BYTES) throw new Problem('ไฟล์ใหญ่เกินไป เก็บไว้เฉพาะแผ่นงานรายชื่อพนักงาน');
  return planImport(await readEmployeeFile(await file.arrayBuffer()));
};

/** Shows what an Excel file would change without saving anything. */
export async function previewImport(form: FormData): Promise<Result<ImportRow[]>> {
  return admin('employee.preview', null, async () => (await planFrom(form)).map(publicRow), false);
}

export async function importEmployees(form: FormData): Promise<Result<number>> {
  const saved: ImportRow[] = []; // filled below, before the audit entry is written
  return admin('employee.import', saved, async () => saved.push(...(await applyImport(await planFrom(form)))));
}

/** Creates the account, or resets it, and returns a password that is shown once. */
export async function issuePassword(employeeId: number): Promise<Result<{ username: string; password: string }>> {
  return admin('account.password', { employeeId }, async (me) => {
    if (me.employee_id === employeeId) throw new Problem('เปลี่ยนรหัสผ่านของตัวเองที่เมนูเปลี่ยนรหัสผ่าน');
    const [employee] = await q<{ code: string; role: string | null }>('SELECT e.code, u.role FROM employees e LEFT JOIN users u ON u.employee_id = e.id WHERE e.id = $1', [employeeId]);
    if (!employee) throw new Problem('ไม่พบพนักงานนี้');
    if (ssoEnabled() && employee.role !== 'admin') throw new Problem('พนักงานเข้าด้วยบัญชีมหาวิทยาลัยหรือ ThaID ออกรหัสผ่านได้เฉพาะผู้ดูแล');
    const password = temporaryPassword();
    const [user] = await q<{ id: number }>(
      `INSERT INTO users (username, password_hash, role, employee_id) VALUES ($1, $2, 'employee', $3)
       ON CONFLICT (employee_id) DO UPDATE SET active = true RETURNING id`,
      [employee.code, await hashPassword(password), employeeId],
    );
    await setPassword(user.id, password, true);
    return { username: employee.code, password };
  });
}

export async function updateAccount(employeeId: number, change: { role?: 'admin' | 'employee'; active?: boolean }): Promise<Result> {
  return admin('account.update', { employeeId, change }, async (me) => {
    if (me.employee_id === employeeId) throw new Problem('แก้สิทธิ์ของตัวเองไม่ได้');
    if (change.role !== undefined && change.role !== 'admin' && change.role !== 'employee') throw new Problem('สิทธิ์ไม่ถูกต้อง');
    if (change.active !== undefined && typeof change.active !== 'boolean') throw new Problem('สถานะไม่ถูกต้อง');
    const [user] = await q<{ id: number }>(
      'UPDATE users SET role = coalesce($2, role), active = coalesce($3, active) WHERE employee_id = $1 RETURNING id',
      [employeeId, change.role ?? null, change.active ?? null],
    );
    if (!user) throw new Problem('พนักงานคนนี้ยังไม่มีบัญชี');
    await q('DELETE FROM sessions WHERE user_id = $1', [user.id]);
    await q('DELETE FROM push_subscriptions WHERE user_id = $1', [user.id]);
  });
}

export async function saveAdjustment(v: { employeeId: number; date: string; in?: string | null; out?: string | null; note: string }): Promise<Result> {
  return admin('adjustment.save', v, async (me) => {
    const timeIn = v.in ? time(v.in, 'เวลาเข้า') : null;
    const timeOut = v.out ? time(v.out, 'เวลาออก') : null;
    if (timeIn && timeOut && toMinutes(timeOut) <= toMinutes(timeIn)) throw new Problem('เวลาออกต้องหลังเวลาเข้า');
    await q(
      `INSERT INTO adjustments (employee_id, work_date, time_in, time_out, note, updated_by) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (employee_id, work_date) DO UPDATE SET time_in = $3, time_out = $4, note = $5, updated_by = $6, updated_at = now()`,
      [v.employeeId, date(v.date, 'วันที่'), timeIn, timeOut, text(v.note, 'หมายเหตุ', 500), me.id],
    );
  });
}

export async function deleteAdjustment(employeeId: number, day: string): Promise<Result> {
  return admin('adjustment.delete', { employeeId, day }, async () => {
    await q('DELETE FROM adjustments WHERE employee_id = $1 AND work_date = $2', [employeeId, date(day, 'วันที่')]);
  });
}

export async function saveRules(v: Rules): Promise<Result> {
  return admin('rules.save', v, async () => {
    const rules: Rules = {
      workStart: time(v.workStart, 'เวลาเริ่มงาน'),
      workEnd: time(v.workEnd, 'เวลาเลิกงาน'),
      graceMinutes: whole(v.graceMinutes, 'นาทีที่ผ่อนผัน', 0, 180),
      workdays: [...new Set((Array.isArray(v.workdays) ? v.workdays : []).map((d) => whole(d, 'วันทำงาน', 0, 6)))].sort(),
    };
    if (toMinutes(rules.workEnd) <= toMinutes(rules.workStart)) throw new Problem('เวลาเลิกงานต้องหลังเวลาเริ่มงาน');
    if (!rules.workdays.length) throw new Problem('เลือกวันทำงานอย่างน้อย 1 วัน');
    await q("INSERT INTO settings (key, value) VALUES ('rules', $1) ON CONFLICT (key) DO UPDATE SET value = $1", [JSON.stringify(rules)]);
  });
}

export async function saveHoliday(v: { date: string; name: string }): Promise<Result> {
  return admin('holiday.save', v, async () => {
    await q('INSERT INTO holidays (date, name) VALUES ($1, $2) ON CONFLICT (date) DO UPDATE SET name = $2', [date(v.date, 'วันที่'), text(v.name, 'ชื่อวันหยุด', 200)]);
  });
}

export async function deleteHoliday(day: string): Promise<Result> {
  return admin('holiday.delete', { day }, async () => {
    await q('DELETE FROM holidays WHERE date = $1', [date(day, 'วันที่')]);
  });
}

export type DeviceInput = { id?: number; name: string; host: string; port: number; device_no: number; enabled: boolean };

export async function saveDevice(v: DeviceInput): Promise<Result> {
  return admin('device.save', v, async () => {
    const host = text(v.host, 'IP', 45);
    if (!isIP(host)) throw new Problem('IP ไม่ถูกต้อง');
    const fields = [text(v.name, 'ชื่อเครื่อง', 100), host, whole(v.port, 'พอร์ต', 1, 65535), whole(v.device_no, 'หมายเลขเครื่อง', 1, 255), v.enabled === true];
    if (v.id === undefined) await q('INSERT INTO devices (name, host, port, device_no, enabled) VALUES ($1, $2, $3, $4, $5)', fields);
    // A new address may be a different scanner, so read it from the beginning.
    else
      await q(
        `UPDATE devices SET last_full_at = CASE WHEN host = $2 AND port = $3 THEN last_full_at END, last_error = NULL, last_attempt_at = NULL,
           name = $1, host = $2, port = $3, device_no = $4, enabled = $5 WHERE id = $6`,
        [...fields, v.id],
      );
  });
}

export async function requestSync(): Promise<Result> {
  return admin('device.sync', null, async () => {
    await q('UPDATE devices SET sync_requested = true WHERE enabled');
  });
}
