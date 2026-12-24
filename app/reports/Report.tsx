'use client';

import { DownloadOutlined } from '@ant-design/icons';
import { Button, Input, Select } from 'antd';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { DataList } from '../../components/DataList.tsx';
import { DateField } from '../../components/fields.tsx';
import { PageHead } from '../../components/parts.tsx';
import type { Employee } from '../../lib/attendance.ts';
import { monthName } from '../../lib/format.ts';
import type { Summary } from '../../lib/rules.ts';

type Row = Summary & { employee: Employee };
const NUMBERS: [keyof Summary, string][] = [['workdays', 'วันทำงาน'], ['present', 'มา'], ['late', 'สาย'], ['lateMinutes', 'สาย (นาที)'], ['early', 'ออกก่อน'], ['incomplete', 'ไม่ครบ'], ['absent', 'ไม่พบการสแกน'], ['noted', 'มีหมายเหตุ'], ['offdayWork', 'มาวันหยุด']];
type Order = '' | 'late' | 'incomplete' | 'absent';
const ORDERS: { value: Order; label: string }[] = [
  { value: '', label: 'เรียงตามหน่วยงาน' },
  { value: 'late', label: 'สายมากที่สุดก่อน' },
  { value: 'incomplete', label: 'ไม่ครบมากที่สุดก่อน' },
  { value: 'absent', label: 'ไม่พบการสแกนมากที่สุดก่อน' },
];

export function Report({ month, thisMonth, rows }: { month: string; thisMonth: string; rows: Row[] }) {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [order, setOrder] = useState<Order>('');
  const shown = rows.filter((r) => `${r.employee.code} ${r.employee.name} ${r.employee.department}`.toLowerCase().includes(search.trim().toLowerCase()));
  const person = (r: Row) => <Link href={`/reports/${r.employee.id}?month=${month}`}>{r.employee.name}</Link>;
  return (
    <>
      <PageHead title="รายงานเดือน" sub={`${monthName(month)} · ${rows.length} คน`}>
        <div className="actions">
          <DateField picker="month" label="เลือกเดือน" value={month} max={thisMonth} allowClear={false} onChange={(m) => router.push(`/reports?month=${m}`)} />
          <Button type="primary" icon={<DownloadOutlined />} href={`/export?month=${month}`} disabled={!rows.length}>Excel</Button>
        </div>
      </PageHead>
      <div className="tools">
        <Input.Search className="search" aria-label="ค้นหาบุคลากร" placeholder="ค้นหาชื่อหรือรหัส" allowClear value={search} onChange={(e) => setSearch(e.target.value)} />
        {/* The table sorts from its headings; the phone list has none. */}
        <div className="as-list"><Select<Order> aria-label="เรียงลำดับ" value={order} onChange={setOrder} options={ORDERS} /></div>
      </div>
      <DataList<Row>
        rowKey={(r) => r.employee.id}
        dataSource={shown}
        items={order ? [...shown].sort((a, b) => b[order] - a[order]) : shown}
        item={(r) => (
          <>
            <div className="item-head">{person(r)}<span className="muted num">{r.employee.code}</span></div>
            {r.employee.department && <div className="muted">{r.employee.department}</div>}
            <dl className="figures">
              <div><dt>มา/วันทำงาน</dt><dd>{r.present}/{r.workdays}</dd></div>
              <div className={r.late ? 'warn' : ''}><dt>สาย</dt><dd>{r.late}</dd></div>
              <div className={r.incomplete ? 'warn' : ''}><dt>ไม่ครบ</dt><dd>{r.incomplete}</dd></div>
              <div className={r.absent ? 'bad' : ''}><dt>ไม่พบสแกน</dt><dd>{r.absent}</dd></div>
            </dl>
          </>
        )}
        scroll={{ x: 1080 }}
        locale={{ emptyText: rows.length ? 'ไม่พบบุคลากรที่ค้นหา' : 'ไม่มีบุคลากรในเดือนนี้' }}
        columns={[
          { title: 'รหัส', width: 72, className: 'num', render: (_, r) => r.employee.code },
          { title: 'ชื่อ', render: (_, r) => person(r) },
          { title: 'หน่วยงาน', width: 190, render: (_, r) => r.employee.department || '-' },
          ...NUMBERS.map(([key, title]) => ({ title, key, align: 'right' as const, className: 'num', sorter: (a: Row, b: Row) => a[key] - b[key], render: (_: unknown, r: Row) => r[key] ? <b>{r[key]}</b> : <span className="muted">0</span> })),
        ]}
      />
    </>
  );
}
