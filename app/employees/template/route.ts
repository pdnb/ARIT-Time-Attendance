import ExcelJS from 'exceljs';
import { getUnknownCodes, type Employee } from '../../../lib/attendance.ts';
import { q } from '../../../lib/db.ts';
import { currentUser } from '../../../lib/session.ts';

/** An import file already holding every known code, so only the names need typing. */
export async function GET() {
  const user = await currentUser();
  if (!user || user.role !== 'admin' || user.must_change) return new Response('Forbidden', { status: 403 });
  const [people, unknown] = await Promise.all([q<Employee & { staff_code: string | null }>('SELECT * FROM employees ORDER BY code::numeric'), getUnknownCodes()]);
  const day = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`) : null);

  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('พนักงาน', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.addRow(['รหัสในเครื่องสแกน', 'ชื่อ-นามสกุล', 'รหัสบุคลากร', 'หน่วยงาน', 'วันเริ่มงาน', 'วันสิ้นสุด', 'สแกนล่าสุด (ดูประกอบ)']).font = { bold: true };
  for (const u of unknown.sort((a, b) => Number(a.code) - Number(b.code))) sheet.addRow([Number(u.code), null, null, null, day(u.first), null, day(u.last)]);
  for (const p of people) sheet.addRow([Number(p.code), p.name, p.staff_code, p.department, day(p.start_date), day(p.end_date)]);
  [20, 32, 16, 28, 15, 15, 24].forEach((width, i) => (sheet.getColumn(i + 1).width = width));
  for (const i of [5, 6, 7]) sheet.getColumn(i).numFmt = 'dd/mm/yyyy';
  sheet.getColumn(3).numFmt = '@'; // text, so Excel keeps leading zeros
  return new Response((await book.xlsx.writeBuffer()) as ArrayBuffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="employees.xlsx"',
      'Cache-Control': 'no-store',
    },
  });
}
