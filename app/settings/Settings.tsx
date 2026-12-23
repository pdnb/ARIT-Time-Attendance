'use client';

import { Button, Checkbox, Form, Input, InputNumber, Modal, Popconfirm, Switch, Tabs, Tag } from 'antd';
import { useState } from 'react';
import { DataList } from '../../components/DataList.tsx';
import { DateField, TimeField } from '../../components/fields.tsx';
import { PageHead } from '../../components/parts.tsx';
import { useAction } from '../../components/useAction.ts';
import type { DeviceStatus } from '../../lib/attendance.ts';
import { longDate, moment } from '../../lib/format.ts';
import type { Rules } from '../../lib/rules.ts';
import { deleteHoliday, saveDevice, saveHoliday, saveRules, type DeviceInput } from '../actions.ts';

const DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'].map((label, value) => ({ label, value }));

export function Settings({ rules, devices, holidays }: { rules: Rules; devices: DeviceStatus[]; holidays: { date: string; name: string }[] }) {
  const { run, pending } = useAction();
  const [holidayForm] = Form.useForm();
  const [deviceForm] = Form.useForm();
  const [device, setDevice] = useState<Partial<DeviceInput> | null>(null);
  const required = [{ required: true, message: 'กรุณากรอกข้อมูล' }];
  const removeHoliday = (h: { date: string; name: string }) => <Popconfirm title={`ลบ ${h.name}?`} onConfirm={() => run(() => deleteHoliday(h.date), 'ลบแล้ว')}><Button danger aria-label={`ลบ ${h.name}`}>ลบ</Button></Popconfirm>;
  const editDevice = (d: DeviceStatus) => <Button onClick={() => setDevice(d)} aria-label={`แก้ไข ${d.name}`}>แก้ไข</Button>;
  const deviceStatus = (d: DeviceStatus) => (!d.enabled ? <Tag>ปิดอยู่</Tag> : d.last_error ? <><Tag color="red">เชื่อมต่อไม่ได้</Tag><div className="muted">{d.last_error}</div></> : d.stale ? <Tag color="orange">ไม่มีการดึงข้อมูล</Tag> : <Tag color="green">ปกติ</Tag>);
  return (
    <>
      <PageHead title="ตั้งค่า" />
      <Tabs
        items={[
          {
            key: 'rules',
            label: 'เวลาทำงาน',
            children: (
              <div className="panel">
                <Form layout="vertical" initialValues={rules} onFinish={(v) => run(() => saveRules(v), 'บันทึกแล้ว')}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', columnGap: 16 }}>
                    <Form.Item name="workStart" label="เวลาเริ่มงาน" rules={required}><TimeField allowClear={false} /></Form.Item>
                    <Form.Item name="workEnd" label="เวลาเลิกงาน" rules={required}><TimeField allowClear={false} /></Form.Item>
                    <Form.Item name="graceMinutes" label="ผ่อนผันก่อนนับว่าสาย (นาที)" rules={required}><InputNumber min={0} max={180} precision={0} style={{ width: '100%' }} /></Form.Item>
                  </div>
                  <Form.Item name="workdays" label="วันทำงาน" rules={required}><Checkbox.Group options={[...DAYS.slice(1), DAYS[0]]} /></Form.Item>
                  <p className="muted">มีผลกับรายงานย้อนหลังทั้งหมดด้วย</p>
                  <Button type="primary" htmlType="submit" loading={pending}>บันทึก</Button>
                </Form>
              </div>
            ),
          },
          {
            key: 'holidays',
            label: `วันหยุด (${holidays.length})`,
            children: (
              <>
                <Form form={holidayForm} layout="inline" className="inline-form" onFinish={(v) => run(() => saveHoliday(v), 'เพิ่มวันหยุดแล้ว', () => holidayForm.resetFields())}>
                  <Form.Item name="date" rules={required}><DateField label="วันที่หยุด" /></Form.Item>
                  <Form.Item name="name" rules={required}><Input aria-label="ชื่อวันหยุด" placeholder="ชื่อวันหยุด" maxLength={200} /></Form.Item>
                  <Button type="primary" htmlType="submit" loading={pending}>เพิ่มวันหยุด</Button>
                </Form>
                <DataList
                  rowKey="date"
                  dataSource={holidays}
                  item={(h) => <div className="item-row"><div><b>{h.name}</b><div className="muted">{longDate(h.date)}</div></div>{removeHoliday(h)}</div>}
                  locale={{ emptyText: 'ยังไม่มีวันหยุด วันหยุดราชการที่ไม่ได้ใส่จะถูกนับเป็นไม่พบการสแกน' }}
                  columns={[
                    { title: 'วันที่', dataIndex: 'date', render: longDate },
                    { title: 'ชื่อ', dataIndex: 'name' },
                    { title: '', key: 'del', width: 80, render: (_, h) => removeHoliday(h) },
                  ]}
                />
              </>
            ),
          },
          {
            key: 'devices',
            label: 'เครื่องสแกน',
            children: (
              <>
                <Button style={{ marginBottom: 12 }} onClick={() => setDevice({ port: 5005, device_no: 1, enabled: true })}>เพิ่มเครื่องสแกน</Button>
                <DataList<DeviceStatus>
                  rowKey="id"
                  dataSource={devices}
                  item={(d) => (
                    <div className="item-row">
                      <div>
                        <b>{d.name}</b>
                        <div className="muted num">{d.host}:{d.port} · หมายเลข {d.device_no}</div>
                        {deviceStatus(d)}
                        <div className="muted">{d.last_ok_at ? `ดึงสำเร็จล่าสุด ${moment(d.last_ok_at)}` : 'ยังไม่เคยดึงสำเร็จ'}</div>
                      </div>
                      {editDevice(d)}
                    </div>
                  )}
                  scroll={{ x: 760 }}
                  columns={[
                    { title: 'ชื่อ', dataIndex: 'name' },
                    { title: 'ที่อยู่', key: 'host', className: 'num', render: (_, d) => `${d.host}:${d.port}` },
                    { title: 'หมายเลขเครื่อง', dataIndex: 'device_no', className: 'num' },
                    { title: 'สถานะ', key: 'status', render: (_, d) => deviceStatus(d) },
                    { title: 'ดึงสำเร็จล่าสุด', dataIndex: 'last_ok_at', render: (v) => (v ? moment(v) : '-') },
                    { title: '', key: 'edit', width: 80, render: (_, d) => editDevice(d) },
                  ]}
                />
              </>
            ),
          },
        ]}
      />
      <Modal title={device?.id ? 'แก้ไขเครื่องสแกน' : 'เพิ่มเครื่องสแกน'} open={Boolean(device)} onCancel={() => setDevice(null)} onOk={deviceForm.submit} okText="บันทึก" confirmLoading={pending} destroyOnHidden>
        {device && (
          <Form form={deviceForm} clearOnDestroy layout="vertical" initialValues={device} onFinish={(v) => run(() => saveDevice({ ...v, id: device.id }), 'บันทึกแล้ว', () => setDevice(null))}>
            <Form.Item name="name" label="ชื่อเครื่อง" rules={required}><Input maxLength={100} placeholder="เช่น ประตูหน้า" /></Form.Item>
            <Form.Item name="host" label="IP" rules={required}><Input /></Form.Item>
            <Form.Item name="port" label="พอร์ต" rules={required}><InputNumber min={1} max={65535} precision={0} /></Form.Item>
            <Form.Item name="device_no" label="หมายเลขเครื่อง (Device ID)" rules={required}><InputNumber min={1} max={255} precision={0} /></Form.Item>
            <Form.Item name="enabled" label="ใช้ข้อมูลจากเครื่องนี้" valuePropName="checked" extra="ถ้าปิด ระบบจะหยุดดึงข้อมูล และไม่นับเวลาจากเครื่องนี้ในรายงานทุกเดือน เปิดกลับได้โดยข้อมูลไม่หาย"><Switch /></Form.Item>
          </Form>
        )}
      </Modal>
    </>
  );
}
