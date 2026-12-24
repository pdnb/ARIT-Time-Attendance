import ExcelJS from 'exceljs';
import type { PoolClient } from 'pg';
import { citizenHash, citizenId, isCitizenId } from './citizenId.ts';
import { q, tx } from './db.ts';
import { Problem } from './problem.ts';
import { isDate } from './rules.ts';
import { arabic, MAX_STAFF_CODE, staffCode } from './staffCode.ts';

export const MAX_IMPORT_BYTES = 900_000; // Server actions accept 1 MB in total.
const MAX_ROWS = 5000;

type Column = 'code' | 'staff_code' | 'citizen_id' | 'prefix' | 'name' | 'surname' | 'department' | 'start_date' | 'end_date';
/** Accepted headings, best match first. */
const HEADINGS: Record<Column, string[]> = {
  code: ['รหัสในเครื่องสแกน', 'รหัสเครื่องสแกน', 'รหัสสแกน', 'รหัสพนักงาน', 'รหัส', 'employeecode', 'employeeid', 'code', 'id'],
  // The university's ID, which differs from the scanner's, so it is never read as `code`.
  staff_code: ['รหัสบุคลากร', 'staffcode', 'staffid'],
  citizen_id: ['เลขบัตรประชาชน', 'เลขประจำตัวประชาชน', 'เลขที่บัตรประชาชน', 'เลขบัตรประจำตัวประชาชน', 'หมายเลขบัตรประชาชน', 'citizenid', 'nationalid', 'pid'],
  prefix: ['คำนำหน้า', 'คำนำหน้าชื่อ', 'คำนำหน้านาม', 'prefix', 'title'],
  name: ['ชื่อ-นามสกุล', 'ชื่อ-สกุล', 'ชื่อนามสกุล', 'ชื่อสกุล', 'ชื่อและนามสกุล', 'ชื่อบุคลากร', 'ชื่อพนักงาน', 'ชื่อ', 'fullname', 'name', 'firstname'],
  surname: ['นามสกุล', 'สกุล', 'surname', 'lastname'],
  department: ['หน่วยงาน', 'แผนก', 'ฝ่าย', 'กลุ่มงาน', 'งาน', 'สังกัด', 'department'],
  start_date: ['วันเริ่มงาน', 'วันที่เริ่มงาน', 'วันเริ่มทำงาน', 'วันที่เริ่มทำงาน', 'วันที่บรรจุ', 'startdate'],
  end_date: ['วันสิ้นสุด', 'วันที่สิ้นสุด', 'วันลาออก', 'วันที่ลาออก', 'enddate'],
};

export type FileRow = { row: number; code: string; staff_code: string; citizen_id: string; name: string; department: string; start_date: string | null; end_date: string | null; error?: string };
type Fields = { name: string; department: string; start_date: string | null; end_date: string | null };
export type ImportRow = Fields & {
  staff_code: string | null;
  citizen_last4: string | null;
  row: number;
  code: string;
  status: 'new' | 'update' | 'same' | 'blank' | 'error';
  error?: string;
  /** The name now in the system, when the file changes it. */
  oldName?: string;
  scanned: boolean;
};
/** Stays on the server. Use `publicRow` before showing or recording one. */
export type PlanRow = ImportRow & { citizen_hash: string | null };
export const publicRow = ({ citizen_hash: _, ...r }: PlanRow): ImportRow => r;

function plain(v: ExcelJS.CellValue): string | Date {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v;
  if (typeof v !== 'object') return String(v);
  if ('richText' in v) return v.richText.map((t) => t.text).join('');
  if ('text' in v) return plain(v.text as ExcelJS.CellValue);
  if ('result' in v) return plain(v.result as ExcelJS.CellValue);
  return ''; // an Excel error, or a formula without a saved result
}
const clean = (v: string | Date) => (v instanceof Date ? v.toISOString().slice(0, 10) : v.normalize('NFC').replace(/[\s\u200b\ufeff]+/g, ' ').trim());
const heading = (v: string | Date) => clean(v).toLowerCase().replace(/[\s_.*:]/g, '').replace(/[–—]/g, '-').replace(/\(.*\)$/, '');

/** Reads Excel dates, 2024-08-06 and 6/8/2567 (day first). Returns null when unreadable. */
export function readDate(v: string | Date): string | null {
  const s = arabic(clean(v));
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  const local = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  const parts = iso ? [iso[1], iso[2], iso[3]] : local ? [local[3], local[2], local[1]] : null;
  if (!parts) return null;
  const year = Number(parts[0]);
  const date = `${year >= 2400 ? year - 543 : year}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
  return isDate(date) && date >= '1950-01-01' && date < '2100-01-01' ? date : null;
}

function findColumns(sheet: ExcelJS.Worksheet) {
  for (let r = 1; r <= Math.min(20, sheet.rowCount); r++) {
    const found = new Map<string, number>();
    sheet.getRow(r).eachCell((cell, i) => {
      const h = heading(plain(cell.value));
      if (h && !found.has(h)) found.set(h, i);
    });
    const at = (c: Column) => HEADINGS[c].map((h) => found.get(h)).find((i) => i !== undefined);
    const code = at('code');
    const name = at('name');
    if (code && name) return { header: r, code, name, staff_code: at('staff_code'), citizen_id: at('citizen_id'), prefix: at('prefix'), surname: at('surname'), department: at('department'), start_date: at('start_date'), end_date: at('end_date') };
  }
  return null;
}

export async function readEmployeeFile(data: ArrayBuffer): Promise<FileRow[]> {
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(data);
  } catch {
    throw new Problem('เปิดไฟล์นี้ไม่ได้ ใช้ไฟล์ .xlsx ที่ไม่ได้ตั้งรหัสผ่าน');
  }
  for (const sheet of book.worksheets) {
    const col = findColumns(sheet);
    if (!col) continue;
    const rows: FileRow[] = [];
    sheet.eachRow((line, row) => {
      if (row <= col.header) return;
      const raw = (i?: number) => (i ? plain(line.getCell(i).value) : '');
      const get = (i?: number) => clean(raw(i));
      const errors: string[] = [];
      const day = (i: number | undefined, label: string) => {
        if (!get(i)) return null;
        const d = readDate(raw(i));
        if (!d) errors.push(`${label}อ่านไม่ได้ ใช้แบบ 6/8/2567`);
        return d;
      };
      const typed = arabic(get(col.code)).replace(/ /g, '');
      const first = get(col.name);
      const name = first ? [get(col.prefix) + first, get(col.surname)].filter(Boolean).join(' ') : '';
      const staff_code = staffCode(get(col.staff_code));
      const citizen_id = citizenId(get(col.citizen_id));
      const department = get(col.department);
      if (!typed && !name) return;
      // Scanners drop leading zeros, so 0011 in a file is 11 there.
      const code = /^\d+$/.test(typed) ? typed.replace(/^0+(?=\d)/, '') : typed;
      if (!code) errors.push('ไม่มีรหัส');
      else if (!/^\d{1,16}$/.test(code)) errors.push('รหัสต้องเป็นตัวเลขไม่เกิน 16 หลัก');
      if (name.length > 200) errors.push('ชื่อยาวเกิน 200 ตัวอักษร');
      if (staff_code.length > MAX_STAFF_CODE) errors.push(`รหัสบุคลากรยาวเกิน ${MAX_STAFF_CODE} ตัวอักษร`);
      if (citizen_id && !isCitizenId(citizen_id)) errors.push('เลขบัตรประชาชนไม่ถูกต้อง');
      if (department.length > 200) errors.push('หน่วยงานยาวเกิน 200 ตัวอักษร');
      const start_date = day(col.start_date, 'วันเริ่มงาน');
      const end_date = day(col.end_date, 'วันสิ้นสุด');
      rows.push({ row, code, staff_code, citizen_id, name, department, start_date, end_date, ...(errors.length && { error: errors.join(' · ') }) });
    });
    if (!rows.length) throw new Problem('ไม่มีรายชื่อในไฟล์');
    if (rows.length > MAX_ROWS) throw new Problem(`นำเข้าได้ครั้งละไม่เกิน ${MAX_ROWS} แถว`);
    for (const [key, label] of [['code', 'รหัส'], ['staff_code', 'รหัสบุคลากร'], ['citizen_id', 'เลขบัตรประชาชน']] as const) {
      const uses = new Map<string, number[]>();
      for (const r of rows) if (r[key]) uses.set(r[key], [...(uses.get(r[key]) ?? []), r.row]);
      for (const r of rows) {
        const same = uses.get(r[key]) ?? [];
        if (same.length > 1) r.error = [r.error, `${label}ซ้ำในแถว ${same.filter((n) => n !== r.row).slice(0, 5).join(', ')}`].filter(Boolean).join(' · ');
      }
    }
    return rows;
  }
  throw new Problem('ไม่พบหัวคอลัมน์ "รหัส" และ "ชื่อ" ในไฟล์ ลองใช้ไฟล์ต้นแบบ');
}

/** Compares the file with the system. Empty cells keep what is already there; people missing from the file are left alone. */
export async function planImport(rows: FileRow[]): Promise<PlanRow[]> {
  const [people, scans] = await Promise.all([
    q<Fields & { code: string; staff_code: string | null; citizen_hash: string | null; citizen_last4: string | null }>('SELECT code, staff_code, citizen_hash, citizen_last4, name, department, start_date, end_date FROM employees'),
    q<{ code: string; first: string }>('SELECT employee_code AS code, min(scanned_at)::date AS first FROM scans GROUP BY 1'),
  ]);
  const existing = new Map(people.map((p) => [p.code, p]));
  const owner = new Map(people.filter((p) => p.staff_code).map((p) => [p.staff_code, p]));
  const citizen = new Map(people.filter((p) => p.citizen_hash).map((p) => [p.citizen_hash, p]));
  const firstScan = new Map(scans.map((s) => [s.code, s.first]));
  return rows.map(({ error, ...r }) => {
    const old = existing.get(r.code);
    const given = isCitizenId(r.citizen_id) ? r.citizen_id : '';
    const next = {
      row: r.row,
      code: r.code,
      staff_code: r.staff_code || old?.staff_code || null,
      citizen_hash: given ? citizenHash(given) : (old?.citizen_hash ?? null),
      citizen_last4: given ? given.slice(-4) : (old?.citizen_last4 ?? null),
      name: r.name || old?.name || '',
      department: r.department || old?.department || '',
      // Same default as naming an unknown code by hand.
      start_date: r.start_date ?? (old ? old.start_date : (firstScan.get(r.code) ?? null)),
      end_date: r.end_date ?? old?.end_date ?? null,
      scanned: firstScan.has(r.code),
    };
    if (error) return { ...next, status: 'error', error };
    if (!next.name) return { ...next, status: 'blank' };
    const holder = owner.get(next.staff_code);
    if (holder && holder.code !== r.code) return { ...next, status: 'error', error: `รหัสบุคลากรนี้เป็นของ ${holder.name} (${holder.code}) แล้ว` };
    const same = citizen.get(next.citizen_hash);
    if (same && same.code !== r.code) return { ...next, status: 'error', error: `เลขบัตรประชาชนนี้เป็นของ ${same.name} (${same.code}) แล้ว` };
    if (next.start_date && next.end_date && next.end_date < next.start_date) return { ...next, status: 'error', error: 'วันสิ้นสุดก่อนวันเริ่มงาน' };
    if (!old) return { ...next, status: 'new' };
    const changed = (['staff_code', 'citizen_hash', 'name', 'department', 'start_date', 'end_date'] as const).some((k) => next[k] !== old[k]);
    return { ...next, status: changed ? 'update' : 'same', ...(old.name !== next.name && { oldName: old.name }) };
  });
}

/** Someone else may hold the old account, so a replaced or removed staff code or citizen ID ends that employee's sessions and notices. Leave out `citizen_hash` when it stays as it is. */
export async function signOutIfReassigned(db: PoolClient, where: 'e.id = $1' | 'e.code = $1', key: number | string, next: { staff_code: string | null; citizen_hash?: string | null }) {
  const replaced = `${where} AND ((e.staff_code IS NOT NULL AND e.staff_code IS DISTINCT FROM $2) OR ($4 AND e.citizen_hash IS NOT NULL AND e.citizen_hash IS DISTINCT FROM $3))`;
  const params = [key, next.staff_code, next.citizen_hash ?? null, next.citizen_hash !== undefined];
  await db.query(`DELETE FROM sessions s USING users u JOIN employees e ON e.id = u.employee_id WHERE s.user_id = u.id AND ${replaced}`, params);
  await db.query(`DELETE FROM push_subscriptions p USING users u JOIN employees e ON e.id = u.employee_id WHERE p.user_id = u.id AND ${replaced}`, params);
}

/** Saves the new and changed rows together, or none of them. */
export async function applyImport(plan: PlanRow[]): Promise<ImportRow[]> {
  const rows = plan.filter((r) => r.status === 'new' || r.status === 'update');
  await tx(async (db) => {
    for (const r of rows) {
      await signOutIfReassigned(db, 'e.code = $1', r.code, r);
      await db.query(
        `INSERT INTO employees (code, name, department, start_date, end_date, staff_code, citizen_hash, citizen_last4) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (code) DO UPDATE SET name = $2, department = $3, start_date = $4, end_date = $5, staff_code = $6, citizen_hash = $7, citizen_last4 = $8`,
        [r.code, r.name, r.department, r.start_date, r.end_date, r.staff_code, r.citizen_hash, r.citizen_last4],
      );
    }
  });
  return rows.map(publicRow);
}
