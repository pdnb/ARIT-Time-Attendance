'use client';

import { Alert, Button, Input, Segmented, Table } from 'antd';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { DateField } from '../../components/fields.tsx';
import { PageHead, Stats, StatusTags } from '../../components/parts.tsx';
import { useAction } from '../../components/useAction.ts';
import type { DeviceStatus, Employee } from '../../lib/attendance.ts';
import { longDate, moment } from '../../lib/format.ts';
import type { Day } from '../../lib/rules.ts';
import { requestSync } from '../actions.ts';

type Row = { employee: Employee; day: Day };
const FILTERS: Record<string, (d: Day) => boolean> = {
  ทั้งหมด: () => true,
  มาแล้ว: (d) => Boolean(d.in || d.out),
  สาย: (d) => d.late > 0,
  ยังไม่พบการสแกน: (d) => d.status === 'absent' || d.status === 'waiting',
};

export function Today({ date, today, rows, devices, unknown }: { date: string; today: string; rows: Row[]; devices: DeviceStatus[]; unknown: number }) {
  const router = useRouter();
  const { run, pending } = useAction();
  const [filter, setFilter] = useState('ทั้งหมด');
  const [search, setSearch] = useState('');
  useEffect(() => {
    if (date !== today) return;
    const timer = setInterval(() => router.refresh(), 30_000);
    return () => clearInterval(timer);
  }, [date, today, router]);

  const n = (name: string) => rows.filter((r) => FILTERS[name](r.day)).length;
  const shown = rows.filter((r) => FILTERS[filter](r.day) && `${r.employee.code} ${r.employee.name} ${r.employee.department}`.toLowerCase().includes(search.trim().toLowerCase()));
  const broken = devices.filter((d) => d.last_error || d.stale);
  return (
    <>
      <PageHead title={date === today ? 'วันนี้' : 'รายวัน'} sub={longDate(date)}>
        <DateField label="เลือกวันที่" value={date} max={today} allowClear={false} onChange={(d) => router.push(`/today?date=${d}`)} />
      </PageHead>
      {broken.map((d) => (
        <Alert
          key={d.id}
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          title={`${d.name} (${d.host}) ${d.last_error ? 'เชื่อมต่อไม่ได้' : 'ไม่มีข้อมูลใหม่จากตัวดึงข้อมูล'} เวลาด้านล่างอาจไม่ครบ`}
          description={d.last_ok_at ? `ดึงสำเร็จล่าสุด ${moment(d.last_ok_at)}` : 'ยังไม่เคยดึงสำเร็จ ตรวจว่าเปิดโปรแกรมตัวดึงข้อมูลอยู่'}
        />
      ))}
      {unknown > 0 && <Alert type="info" showIcon style={{ marginBottom: 12 }} title={<>มี {unknown} รหัสที่สแกนแล้วแต่ยังไม่มีชื่อ จึงไม่อยู่ในรายการ <Link href="/employees">เพิ่มชื่อพนักงาน</Link></>} />}
      <Stats
        items={[
          { label: 'พนักงานทั้งหมด', value: rows.length },
          { label: 'มาแล้ว', value: n('มาแล้ว') },
          { label: 'สาย', value: n('สาย'), tone: 'warn' },
          { label: 'ยังไม่พบการสแกน', value: n('ยังไม่พบการสแกน'), tone: 'bad' },
        ]}
      />
      <div className="page-head">
        <Segmented value={filter} onChange={setFilter} options={Object.keys(FILTERS)} />
        <Input.Search aria-label="ค้นหาพนักงาน" placeholder="ค้นหาชื่อหรือรหัส" allowClear value={search} onChange={(e) => setSearch(e.target.value)} style={{ maxWidth: 260 }} />
      </div>
      <Table<Row>
        rowKey={(r) => r.employee.id}
        dataSource={shown}
        pagination={false}
        scroll={{ x: 640 }}
        locale={{ emptyText: rows.length ? 'ไม่มีรายการที่ตรงเงื่อนไข' : 'ยังไม่มีพนักงานในระบบ' }}
        columns={[
          { title: 'รหัส', width: 80, className: 'num', render: (_, r) => r.employee.code },
          { title: 'ชื่อ', render: (_, r) => <Link href={`/reports/${r.employee.id}?month=${date.slice(0, 7)}`}>{r.employee.name}</Link> },
          { title: 'หน่วยงาน', render: (_, r) => r.employee.department || '-' },
          { title: 'เข้า', width: 80, className: 'num', render: (_, r) => r.day.in ?? '-' },
          { title: 'ออก', width: 80, className: 'num', render: (_, r) => (r.day.status === 'working' ? '-' : r.day.out ?? '-') },
          { title: 'สถานะ', render: (_, r) => <StatusTags day={r.day} /> },
        ]}
      />
      <p className="muted">
        {devices.map((d) => `${d.name}: ${d.last_ok_at ? `ดึงล่าสุด ${moment(d.last_ok_at)}` : 'ยังไม่เคยดึง'}`).join(' · ')}{' '}
        <Button size="small" loading={pending} onClick={() => run(requestSync, 'สั่งดึงข้อมูลแล้ว จะเริ่มภายในไม่กี่วินาที')}>ดึงข้อมูลตอนนี้</Button>
      </p>
    </>
  );
}
