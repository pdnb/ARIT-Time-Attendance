'use client';

import { LeftOutlined } from '@ant-design/icons';
import { Button, Form, Input, Modal, Popconfirm } from 'antd';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { deleteAdjustment, saveAdjustment } from '../app/actions.ts';
import type { Employee } from '../lib/attendance.ts';
import { longDate, monthName, shortDate } from '../lib/format.ts';
import { summarize, type Day } from '../lib/rules.ts';
import { DataList } from './DataList.tsx';
import { DayBar, type Work } from './DayBar.tsx';
import { DayLine } from './DayLine.tsx';
import { TimeField } from './fields.tsx';
import { MonthNav } from './MonthNav.tsx';
import { PageHead, Stats, StatusTags } from './parts.tsx';
import { useAction } from './useAction.ts';

export function PersonMonth({ employee, days, month, thisMonth, work }: { employee: Employee; days: Day[]; month: string; thisMonth: string; work: Work }) {
  const router = useRouter();
  const path = usePathname();
  const { run, pending } = useAction();
  const [editing, setEditing] = useState<Day | null>(null);
  const [form] = Form.useForm();
  const s = summarize(days);
  const edit = (d: Day) => d.status !== 'future' && <Button onClick={() => setEditing(d)} aria-label={`แก้ไขเวลา ${longDate(d.date)}`}>แก้ไข</Button>;
  const close = () => setEditing(null);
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
        scroll={{ x: 860 }}
        rowClassName={(d) => (d.workday ? '' : 'off-row')}
        locale={{ emptyText: 'ไม่มีข้อมูลในเดือนนี้' }}
        items={days.filter((d) => d.status !== 'future')}
        item={(d) => <DayLine day={d} work={work} action={edit(d)} />}
        columns={[
          { title: 'วันที่', dataIndex: 'date', width: 130, render: shortDate },
          { title: 'เข้า', dataIndex: 'in', width: 80, className: 'num', render: (v) => v ?? '-' },
          { title: 'ออก', dataIndex: 'out', width: 80, className: 'num', render: (v) => v ?? '-' },
          { title: `เทียบเวลางาน ${work.workStart}-${work.workEnd}`, key: 'bar', width: 220, render: (_, d) => <DayBar day={d} work={work} /> },
          { title: 'สถานะ', key: 'status', render: (_, d) => <div className="tags"><StatusTags day={d} /></div> },
          { title: 'หมายเหตุ', key: 'note', render: (_, d) => <>{d.note}{d.adjusted && <span className="muted"> (ผู้ดูแลแก้เวลา)</span>}</> },
          { title: '', key: 'edit', width: 80, render: (_, d) => edit(d) },
        ]}
      />
      <Modal
        title={editing && `แก้ไขเวลา ${longDate(editing.date)}`}
        open={Boolean(editing)}
        onCancel={close}
        destroyOnHidden
        footer={[
          editing?.note && (
            <Popconfirm key="del" title="ลบการแก้ไข แล้วกลับไปใช้เวลาจากเครื่องสแกน?" onConfirm={() => run(() => deleteAdjustment(employee.id, editing.date), 'ลบการแก้ไขแล้ว', close)}>
              <Button danger>ลบการแก้ไข</Button>
            </Popconfirm>
          ),
          <Button key="cancel" onClick={close}>ยกเลิก</Button>,
          <Button key="save" type="primary" loading={pending} onClick={form.submit}>บันทึก</Button>,
        ]}
      >
        {editing && (
          <Form
            form={form}
            layout="vertical"
            initialValues={{ note: editing.note, ...editing.adjusted }}
            onFinish={(v) => run(() => saveAdjustment({ ...v, employeeId: employee.id, date: editing.date }), 'บันทึกแล้ว', close)}
          >
            <p className="muted">เวลาปัจจุบัน: เข้า {editing.in ?? '-'} ออก {editing.out ?? '-'} · เว้นช่องเวลาไว้ถ้าต้องการใช้เวลาจากเครื่องสแกน</p>
            <Form.Item name="in" label="เวลาเข้า"><TimeField /></Form.Item>
            <Form.Item name="out" label="เวลาออก"><TimeField /></Form.Item>
            <Form.Item name="note" label="หมายเหตุ" rules={[{ required: true, whitespace: true, message: 'กรุณากรอกเหตุผล' }]}>
              <Input.TextArea maxLength={500} rows={2} placeholder="เช่น ลืมสแกน, ไปราชการ, ลาป่วย" />
            </Form.Item>
          </Form>
        )}
      </Modal>
    </>
  );
}
