import ExcelJS from 'exceljs';
import { getAttendance } from '../../lib/attendance.ts';
import { monthName, shortDate, STATUS } from '../../lib/format.ts';
import { monthRange, summarize } from '../../lib/rules.ts';
import { currentUser } from '../../lib/session.ts';

export async function GET(request: Request) {
  const user = await currentUser();
  if (!user || user.role !== 'admin' || user.must_change) return new Response('Forbidden', { status: 403 });
  const month = new URL(request.url).searchParams.get('month') ?? '';
  if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) return new Response('Invalid month', { status: 400 });
  const people = await getAttendance(...monthRange(month));

  const book = new ExcelJS.Workbook();
  const summary = book.addWorksheet('สรุป', { views: [{ state: 'frozen', ySplit: 2 }] });
  summary.addRow([`สรุปเวลาทำงาน ${monthName(month)}`]).font = { bold: true, size: 14 };
  summary.addRow(['รหัส', 'ชื่อ', 'หน่วยงาน', 'วันทำงาน', 'มา', 'สาย (ครั้ง)', 'สาย (นาที)', 'ออกก่อน (ครั้ง)', 'ข้อมูลไม่ครบ', 'ไม่พบการสแกน', 'มีหมายเหตุ', 'มาวันหยุด']);
  const detail = book.addWorksheet('รายวัน', { views: [{ state: 'frozen', ySplit: 1 }] });
  detail.addRow(['รหัส', 'ชื่อ', 'หน่วยงาน', 'วันที่', 'เข้า', 'ออก', 'สถานะ', 'สาย (นาที)', 'ออกก่อน (นาที)', 'แก้เวลา', 'หมายเหตุ']);
  for (const { employee: e, days } of people) {
    const s = summarize(days);
    summary.addRow([Number(e.code), e.name, e.department, s.workdays, s.present, s.late, s.lateMinutes, s.early, s.incomplete, s.absent, s.noted, s.offdayWork]);
    for (const d of days) {
      if (d.status === 'future') continue;
      detail.addRow([Number(e.code), e.name, e.department, shortDate(d.date), d.in ?? '', d.out ?? '', STATUS[d.status].label, d.late || '', d.early || '', d.adjusted ? 'ใช่' : '', [d.holiday, d.note].filter(Boolean).join(' · ')]);
    }
  }
  for (const [sheet, header] of [[summary, 2], [detail, 1]] as const) {
    sheet.getRow(header).font = { bold: true };
    sheet.columns.forEach((c, i) => (c.width = i === 1 || i === 2 ? 28 : i === 10 ? 32 : 15));
    sheet.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  }
  return new Response((await book.xlsx.writeBuffer()) as ArrayBuffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="attendance-${month}.xlsx"`,
      'Cache-Control': 'no-store',
    },
  });
}
