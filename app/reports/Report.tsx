'use client';

import { DownloadOutlined } from '@ant-design/icons';
import { Button, Table } from 'antd';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DateField } from '../../components/fields.tsx';
import { PageHead } from '../../components/parts.tsx';
import type { Employee } from '../../lib/attendance.ts';
import { monthName } from '../../lib/format.ts';
import type { Summary } from '../../lib/rules.ts';

type Row = Summary & { employee: Employee };
const NUMBERS: [keyof Summary, string][] = [['workdays', 'วันทำงาน'], ['present', 'มา'], ['late', 'สาย'], ['lateMinutes', 'สาย (นาที)'], ['early', 'ออกก่อน'], ['incomplete', 'ไม่ครบ'], ['absent', 'ไม่พบการสแกน'], ['noted', 'มีหมายเหตุ'], ['offdayWork', 'มาวันหยุด']];

export function Report({ month, thisMonth, rows }: { month: string; thisMonth: string; rows: Row[] }) {
  const router = useRouter();
  return (
    <>
      <PageHead title="รายงานเดือน" sub={`${monthName(month)} · ${rows.length} คน`}>
        <div style={{ display: 'flex', gap: 12 }}>
          <DateField picker="month" label="เลือกเดือน" value={month} max={thisMonth} allowClear={false} onChange={(m) => router.push(`/reports?month=${m}`)} />
          <Button type="primary" icon={<DownloadOutlined />} href={`/export?month=${month}`} disabled={!rows.length}>Excel</Button>
        </div>
      </PageHead>
      <Table<Row>
        rowKey={(r) => r.employee.id}
        dataSource={rows}
        pagination={false}
        scroll={{ x: 1080 }}
        locale={{ emptyText: 'ยังไม่มีพนักงานในระบบ' }}
        columns={[
          { title: 'รหัส', width: 72, className: 'num', render: (_, r) => r.employee.code },
          { title: 'ชื่อ', render: (_, r) => <Link href={`/reports/${r.employee.id}?month=${month}`}>{r.employee.name}</Link> },
          { title: 'หน่วยงาน', render: (_, r) => r.employee.department || '-' },
          ...NUMBERS.map(([key, title]) => ({ title, key, align: 'right' as const, className: 'num', sorter: (a: Row, b: Row) => a[key] - b[key], render: (_: unknown, r: Row) => r[key] || <span className="muted">0</span> })),
        ]}
      />
    </>
  );
}
