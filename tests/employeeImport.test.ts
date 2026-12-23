import assert from 'node:assert/strict';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import { readDate, readEmployeeFile } from '../lib/employeeImport.ts';
import { testCitizen } from './mock-sso.ts';

async function file(rows: unknown[][], before?: string) {
  const book = new ExcelJS.Workbook();
  if (before) book.addWorksheet(before).addRow(['ไม่เกี่ยว']);
  book.addWorksheet('รายชื่อ').addRows(rows);
  return (await book.xlsx.writeBuffer()) as ArrayBuffer;
}

test('finds the table below a title and on another sheet', async () => {
  const rows = await readEmployeeFile(await file([['รายชื่อบุคลากร'], [], ['ลำดับ', 'รหัสพนักงาน', 'ชื่อ - นามสกุล', 'แผนก'], [1, 11, ' สมชาย   ใจดี ', 'งานบริการ'], [2, '๐๐๑๒', 'สมหญิง ดีใจ', null]], 'ปก'));
  assert.deepEqual(rows, [
    { row: 4, code: '11', name: 'สมชาย ใจดี', staff_code: '', citizen_id: '', department: 'งานบริการ', start_date: null, end_date: null },
    { row: 5, code: '12', name: 'สมหญิง ดีใจ', staff_code: '', citizen_id: '', department: '', start_date: null, end_date: null },
  ]);
});

test('joins prefix, first name and surname', async () => {
  const [r] = await readEmployeeFile(await file([['รหัส', 'คำนำหน้า', 'ชื่อ', 'นามสกุล'], [7, 'นาย', 'สมชาย', 'ใจดี']]));
  assert.equal(r.name, 'นายสมชาย ใจดี');
});

test('keeps the staff code apart from the scanner code', async () => {
  const rows = await readEmployeeFile(await file([['รหัสบุคลากร', 'รหัสพนักงาน', 'ชื่อ'], ['0011', 5, 'ก'], [' ๐๐๑๑ ', 6, 'ข'], [null, 7, 'ค']]));
  assert.deepEqual(rows.map((r) => [r.code, r.staff_code, r.error]), [['5', '0011', 'รหัสบุคลากรซ้ำในแถว 3'], ['6', '0011', 'รหัสบุคลากรซ้ำในแถว 2'], ['7', '', undefined]]);
  await assert.rejects(readEmployeeFile(await file([['รหัสบุคลากร', 'ชื่อ'], [11, 'ก']])), /ไม่พบหัวคอลัมน์/);
});

test('reports bad codes, repeated codes and unreadable dates', async () => {
  const rows = await readEmployeeFile(await file([['รหัส', 'ชื่อ', 'วันเริ่มงาน'], ['A1', 'ก'], [null, 'ข'], [5, 'ค'], ['05', 'ง'], [6, 'จ', '31/02/2567']]));
  assert.deepEqual(rows.map((r) => r.error), ['รหัสต้องเป็นตัวเลขไม่เกิน 16 หลัก', 'ไม่มีรหัส', 'รหัสซ้ำในแถว 5', 'รหัสซ้ำในแถว 4', 'วันเริ่มงานอ่านไม่ได้ ใช้แบบ 6/8/2567']);
});

test('reads Excel, ISO and Thai dates', () => {
  for (const v of [new Date('2024-08-06T00:00:00Z'), new Date('2567-08-06T00:00:00Z'), '2024-08-06', '6/8/2567', '06-08-2024', '๖/๘/๒๕๖๗']) assert.equal(readDate(v), '2024-08-06');
  for (const v of ['6/8/67', '8/2567', 'สิงหาคม', '6/13/2567']) assert.equal(readDate(v), null);
});

test('explains files it cannot use', async () => {
  await assert.rejects(readEmployeeFile(new TextEncoder().encode('รหัส,ชื่อ').buffer as ArrayBuffer), /เปิดไฟล์นี้ไม่ได้/);
  await assert.rejects(readEmployeeFile(await file([['อายุ', 'เพศ'], [1, 2]])), /ไม่พบหัวคอลัมน์/);
  await assert.rejects(readEmployeeFile(await file([['รหัส', 'ชื่อ']])), /ไม่มีรายชื่อ/);
});

test('reads citizen IDs, and reports wrong and repeated ones without repeating the number', async () => {
  const [a, b] = [testCitizen(1), testCitizen(2)];
  const rows = await readEmployeeFile(await file([['รหัส', 'ชื่อ', 'เลขบัตรประชาชน (เว้นว่าง = ใช้เลขเดิม)'], [1, 'ก', Number(a)], [2, 'ข', a.replace(/^(.)(.{4})/, '$1-$2-')], [3, 'ค', b.slice(1)], [4, 'ง', b], [5, 'จ']]));
  assert.deepEqual(rows.map((r) => r.citizen_id), [a, a, b.slice(1), b, '']);
  assert.deepEqual(rows.map((r) => r.error), ['เลขบัตรประชาชนซ้ำในแถว 3', 'เลขบัตรประชาชนซ้ำในแถว 2', 'เลขบัตรประชาชนไม่ถูกต้อง', undefined, undefined]);
  const [other] = await readEmployeeFile(await file([['รหัส', 'ชื่อ', 'เลขประจำตัวประชาชน'], [1, 'ก', b]]));
  assert.equal(other.citizen_id, b);
});
