'use client';

import { LeftOutlined } from '@ant-design/icons';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { Employee } from '../lib/attendance.ts';
import { monthName, shortDate } from '../lib/format.ts';
import { summarize, type Day } from '../lib/rules.ts';
import { DataList } from './DataList.tsx';
import { DayBar, type Work } from './DayBar.tsx';
import { DayLine } from './DayLine.tsx';
import { MonthNav } from './MonthNav.tsx';
import { PageHead, Stats, StatusTags } from './parts.tsx';

export function PersonMonth({ employee, days, month, thisMonth, work }: { employee: Employee; days: Day[]; month: string; thisMonth: string; work: Work }) {
  const router = useRouter();
  const path = usePathname();
  const s = summarize(days);
  return (
    <>
      <Link className="back" href={`/reports?month=${month}`}><LeftOutlined /> รายงานเดือน</Link>
      <PageHead title={employee.name} sub={`รหัส ${employee.code}${employee.department ? ` · ${employee.department}` : ''} · ${monthName(month)}`}>
        <MonthNav month={month} last={thisMonth} onChange={(m) => router.push(`${path}?month=${m}`)} />
      </PageHead>
      <Stats
        items={[
          { label: `มาทำงาน จาก ${s.workdays} วัน`, value: s.present },
          { label: `สาย รวม ${s.lateMinutes} นาที`, value: s.late, tone: 'warn' },
          { label: 'ออกก่อนเวลา', value: s.early, tone: 'warn' },
          { label: 'ข้อมูลไม่ครบ', value: s.incomplete, tone: 'warn' },
          { label: 'ไม่พบการสแกน', value: s.absent, tone: 'bad' },
          { label: 'มาวันหยุด', value: s.offdayWork },
        ]}
      />
      <DataList<Day>
        rowKey="date"
        size="middle"
        dataSource={days}
        scroll={{ x: 780 }}
        rowClassName={(d) => (d.workday ? '' : 'off-row')}
        locale={{ emptyText: 'ไม่มีข้อมูลในเดือนนี้' }}
        items={days.filter((d) => d.status !== 'future')}
        item={(d) => <DayLine day={d} work={work} />}
        columns={[
          { title: 'วันที่', dataIndex: 'date', width: 130, render: shortDate },
          { title: 'เข้า', dataIndex: 'in', width: 80, className: 'num', render: (v) => v ?? '-' },
          { title: 'ออก', dataIndex: 'out', width: 80, className: 'num', render: (v) => v ?? '-' },
          { title: `เทียบเวลางาน ${work.workStart}-${work.workEnd}`, key: 'bar', width: 220, render: (_, d) => <DayBar day={d} work={work} /> },
          { title: 'สถานะ', key: 'status', render: (_, d) => <div className="tags"><StatusTags day={d} /></div> },
          { title: 'หมายเหตุ', key: 'note', render: (_, d) => <>{d.note}{d.adjusted && <span className="muted"> (ผู้ดูแลแก้เวลา)</span>}</> },
        ]}
      />
    </>
  );
}
