import { q } from './db.ts';
import { computeDay, datesBetween, DEFAULT_RULES, monthRange, thaiNow, type Day, type Now, type Rules } from './rules.ts';

export type Employee = { id: number; code: string; name: string; department: string; start_date: string | null; end_date: string | null };
export type EmployeeDays = { employee: Employee; days: Day[] };

export async function getRules(): Promise<Rules> {
  const [row] = await q<{ value: Rules }>("SELECT value FROM settings WHERE key = 'rules'");
  return { ...DEFAULT_RULES, ...row?.value };
}

/** Attendance of everyone employed at some point in the range, or of one person. Days on which a person is turned off are left out. Scanners that are turned off do not count. */
export async function getAttendance(from: string, to: string, employeeId?: number, now: Now = thaiNow()): Promise<EmployeeDays[]> {
  const [rules, employees, scans, adjustments, holidays, closures] = await Promise.all([
    getRules(),
    q<Employee>(
      `SELECT id, code, name, department, start_date, end_date FROM employees
       WHERE ($3::int IS NULL OR id = $3) AND (start_date IS NULL OR start_date <= $2) AND (end_date IS NULL OR end_date >= $1)
       ORDER BY department, code::numeric`,
      [from, to, employeeId ?? null],
    ),
    q<{ code: string; date: string; first: string; last: string; count: number }>(
      `SELECT s.employee_code AS code, s.scanned_at::date AS date, to_char(min(s.scanned_at), 'HH24:MI') AS first,
              to_char(max(s.scanned_at), 'HH24:MI') AS last, count(*)::int AS count
       FROM scans s JOIN employees e ON e.code = s.employee_code JOIN devices d ON d.id = s.device_id AND d.enabled
       WHERE s.scanned_at >= $1::date AND s.scanned_at < $2::date + 1 AND ($3::int IS NULL OR e.id = $3)
       GROUP BY 1, 2`,
      [from, to, employeeId ?? null],
    ),
    q<{ employee_id: number; date: string; in: string | null; out: string | null; note: string }>(
      `SELECT employee_id, work_date AS date, to_char(time_in, 'HH24:MI') AS in, to_char(time_out, 'HH24:MI') AS out, note
       FROM adjustments WHERE work_date BETWEEN $1 AND $2 AND ($3::int IS NULL OR employee_id = $3)`,
      [from, to, employeeId ?? null],
    ),
    q<{ date: string; name: string }>('SELECT date, name FROM holidays WHERE date BETWEEN $1 AND $2', [from, to]),
    q<{ employee_id: number; from_date: string; to_date: string | null }>(
      'SELECT employee_id, from_date, to_date FROM employee_closures WHERE from_date <= $2 AND (to_date IS NULL OR to_date > $1) AND ($3::int IS NULL OR employee_id = $3)',
      [from, to, employeeId ?? null],
    ),
  ]);
  const scanOf = new Map(scans.map((s) => [`${s.code}|${s.date}`, s]));
  const adjustmentOf = new Map(adjustments.map((a) => [`${a.employee_id}|${a.date}`, a]));
  const holidayOf = new Map(holidays.map((h) => [h.date, h.name]));
  const closed = (id: number, d: string) => closures.some((c) => c.employee_id === id && d >= c.from_date && (!c.to_date || d < c.to_date));
  const dates = datesBetween(from, to);
  const people = employees.map((employee) => ({
    employee,
    days: dates
      .filter((d) => (!employee.start_date || d >= employee.start_date) && (!employee.end_date || d <= employee.end_date) && !closed(employee.id, d))
      .map((date) =>
        computeDay({ date, scans: scanOf.get(`${employee.code}|${date}`), adjustment: adjustmentOf.get(`${employee.id}|${date}`), holiday: holidayOf.get(date), rules, now }),
      ),
  }));
  return people.filter((p) => p.days.length > 0);
}

/** The month's report, on screen and in Excel. People who are turned off now are left out of every month until they are turned on again. */
export async function getMonthReport(month: string, now: Now = thaiNow()): Promise<EmployeeDays[]> {
  const [people, off] = await Promise.all([
    getAttendance(...monthRange(month), undefined, now),
    q<{ employee_id: number }>('SELECT employee_id FROM employee_closures WHERE to_date IS NULL'),
  ]);
  const hidden = new Set(off.map((o) => o.employee_id));
  return people.filter((p) => !hidden.has(p.employee.id));
}

export async function getEmployee(id: number): Promise<Employee | null> {
  return (await q<Employee>('SELECT id, code, name, department, start_date, end_date FROM employees WHERE id = $1', [id]))[0] ?? null;
}

export type DeviceStatus = { id: number; name: string; host: string; port: number; device_no: number; enabled: boolean; last_ok_at: string | null; last_error: string | null; stale: boolean; pending: boolean };

export async function getDevices(): Promise<DeviceStatus[]> {
  return q<DeviceStatus>(
    `SELECT id, name, host, port, device_no, enabled, to_json(last_ok_at) #>> '{}' AS last_ok_at, last_error,
       last_ok_at IS NULL OR last_ok_at < now() - interval '15 minutes' AS stale, sync_requested AS pending
     FROM devices ORDER BY id`,
  );
}

/** Codes that scanned but have no employee record, so their times appear in no report. */
export async function getUnknownCodes() {
  return q<{ code: string; count: number; first: string; last: string }>(
    `SELECT employee_code AS code, count(*)::int AS count, min(scanned_at)::date AS first, max(scanned_at)::date AS last
     FROM scans s JOIN devices d ON d.id = s.device_id AND d.enabled
     WHERE NOT EXISTS (SELECT FROM employees e WHERE e.code = s.employee_code) GROUP BY 1 ORDER BY max(scanned_at) DESC`,
  );
}
