'use client';

import { Alert, Button, Checkbox, Dropdown, Form, Input, Modal, Tabs, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { DataList } from '../../components/DataList.tsx';
import { DateField } from '../../components/fields.tsx';
import { PageHead } from '../../components/parts.tsx';
import { useAction } from '../../components/useAction.ts';
import { maskCitizen, shortDate } from '../../lib/format.ts';
import { issuePassword, saveEmployee, updateAccount, type EmployeeInput } from '../actions.ts';
import { ImportEmployees } from './ImportEmployees.tsx';
import type { EmployeeRow } from './page.tsx';

type Unknown = { code: string; count: number; first: string; last: string };

export function Employees({ rows, unknown, me, sso, thaid, citizenReady }: { rows: EmployeeRow[]; unknown: Unknown[]; me: number | null; sso: boolean; thaid: boolean; citizenReady: boolean }) {
  const { run, pending } = useAction();
  const [api, holder] = Modal.useModal();
  const [editing, setEditing] = useState<(Partial<EmployeeInput> & { citizen_last4?: string | null }) | null>(null);
  const [issued, setIssued] = useState<{ username: string; password: string; name: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState('');
  const [form] = Form.useForm();
  const removing = Form.useWatch('remove_citizen', form) === true;

  const other = sso || thaid; // passwords are then for admins only
  const need = [sso && 'รหัสบุคลากร', thaid && 'เลขบัตรประชาชน'].filter(Boolean).join('หรือ');
  const unreachable = (r: EmployeeRow) => other && !(sso && r.staff_code) && !(thaid && r.citizen_last4);

  const issue = (r: EmployeeRow) => {
    const go = () => run(() => issuePassword(r.id), undefined, (data) => setIssued({ ...data, name: r.name }));
    if (!r.role) go();
    else void api.confirm({ title: `รีเซ็ตรหัสผ่านของ ${r.name}?`, content: 'รหัสผ่านเดิมจะใช้ไม่ได้ และทุกอุปกรณ์จะออกจากระบบ', okText: 'รีเซ็ต', onOk: go });
  };
  const account = (r: EmployeeRow) =>
    unreachable(r) && r.role !== 'admin' ? <Tag color="orange">ยังไม่มี{need}</Tag>
    : !r.role ? <span className="muted">{other ? 'ยังไม่เคยเข้า' : 'ยังไม่มีบัญชี'}</span>
    : <>{!r.active ? <Tag>ปิดอยู่</Tag> : r.must_change && (!other || r.role === 'admin') ? <Tag color="gold">รอเปลี่ยนรหัส</Tag> : <Tag color="green">ใช้งานได้</Tag>}{r.role === 'admin' && <Tag color="blue">ผู้ดูแล</Tag>}</>;
  const menu = (r: EmployeeRow) => {
    if (r.id === me) return [];
    if (!r.role) return other ? [] : [{ key: 'new', label: 'สร้างบัญชี', onClick: () => issue(r) }];
    const role = r.role === 'admin' ? 'employee' : 'admin';
    return [
      ...(other && r.role !== 'admin' ? [] : [{ key: 'reset', label: 'รีเซ็ตรหัสผ่าน', onClick: () => issue(r) }]),
      { key: 'role', label: role === 'admin' ? 'ให้สิทธิ์ผู้ดูแล' : 'ถอนสิทธิ์ผู้ดูแล', onClick: () => void api.confirm({ title: role === 'admin' ? `ให้ ${r.name} เห็นและแก้ข้อมูลของทุกคน?` : `ถอนสิทธิ์ผู้ดูแลของ ${r.name}?`, onOk: () => run(() => updateAccount(r.id, { role }), 'เปลี่ยนสิทธิ์แล้ว') }) },
      { key: 'active', danger: Boolean(r.active), label: r.active ? 'ปิดบัญชี' : 'เปิดบัญชี', onClick: () => run(() => updateAccount(r.id, { active: !r.active }), r.active ? 'ปิดบัญชีแล้ว' : 'เปิดบัญชีแล้ว') },
    ];
  };
  const period = (r: EmployeeRow) => (r.start_date || r.end_date ? `${r.start_date ? shortDate(r.start_date) : ''} – ${r.end_date ? shortDate(r.end_date) : 'ปัจจุบัน'}` : '');
  const actions = (r: EmployeeRow) => (
    <span className="actions">
      <Button onClick={() => setEditing(r)} aria-label={`แก้ไข ${r.name}`}>แก้ไข</Button>
      {menu(r).length > 0 && <Dropdown trigger={['click']} menu={{ items: menu(r) }}><Button disabled={pending} aria-label={`บัญชีของ ${r.name}`}>บัญชี</Button></Dropdown>}
    </span>
  );
  const nameIt = (u: Unknown) => <Button type="primary" onClick={() => setEditing({ code: u.code, start_date: u.first })} aria-label={`เพิ่มชื่อให้รหัส ${u.code}`}>เพิ่มชื่อ</Button>;
  const today = dayjs().format('YYYY-MM-DD');
  const missing = rows.filter((r) => unreachable(r) && !(r.end_date && r.end_date < today)).length;
  const shown = rows.filter((r) => `${r.code} ${r.staff_code ?? ''} ${r.citizen_last4 ?? ''} ${r.name} ${r.department}`.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <>
      {holder}
      <PageHead title="บุคลากร" sub="รหัสในเครื่องสแกนใช้จับคู่เวลาเข้าออก"><span className="actions"><Button onClick={() => setImporting(true)}>นำเข้า Excel</Button><Button type="primary" onClick={() => setEditing({})}>เพิ่มบุคลากร</Button></span></PageHead>
      {missing > 0 && <Alert type="warning" showIcon style={{ marginBottom: 12 }} title={`${missing} คนยังไม่มี${need} จึงเข้าสู่ระบบไม่ได้`} />}
      <Tabs
        defaultActiveKey={rows.length ? 'all' : 'unknown'}
        items={[
          {
            key: 'all',
            label: `บุคลากร (${rows.length})`,
            children: (
              <>
                <Input.Search aria-label="ค้นหาบุคลากร" placeholder="ค้นหาชื่อหรือรหัส" className="search" allowClear value={search} onChange={(e) => setSearch(e.target.value)} />
                <DataList<EmployeeRow>
                  rowKey="id"
                  dataSource={shown}
                  item={(r) => (
                    <>
                      <div className="item-head"><b>{r.name}</b><span className="muted num">{r.code}</span></div>
                      {r.department && <div className="muted">{r.department}</div>}
                      {r.staff_code && <div className="muted num">รหัสบุคลากร {r.staff_code}</div>}
                      {r.citizen_last4 && <div className="muted num">เลขบัตร {maskCitizen(r.citizen_last4)}</div>}
                      {period(r) && <div className="muted">{period(r)}</div>}
                      <div className="item-foot"><div className="tags">{account(r)}</div>{actions(r)}</div>
                    </>
                  )}
                  scroll={{ x: 1020 }}
                  locale={{ emptyText: rows.length ? 'ไม่พบบุคลากรที่ค้นหา' : 'ยังไม่มีบุคลากร เพิ่มได้จากแท็บ "รหัสที่ยังไม่มีชื่อ"' }}
                  columns={[
                    { title: 'รหัส', dataIndex: 'code', width: 80, className: 'num' },
                    { title: 'ชื่อ', dataIndex: 'name' },
                    { title: 'รหัสบุคลากร', dataIndex: 'staff_code', className: 'num', render: (v) => v || '-' },
                    { title: 'เลขบัตรประชาชน', dataIndex: 'citizen_last4', width: 170, className: 'num', render: (v) => (v ? maskCitizen(v) : '-') },
                    { title: 'หน่วยงาน', dataIndex: 'department', render: (v) => v || '-' },
                    { title: 'ช่วงทำงาน', key: 'dates', render: (_, r) => period(r) || '-' },
                    { title: 'บัญชี', key: 'account', render: (_, r) => <div className="tags">{account(r)}</div> },
                    {
                      title: '', key: 'act', width: 180,
                      render: (_, r) => actions(r),
                    },
                  ]}
                />
              </>
            ),
          },
          {
            key: 'unknown',
            label: `รหัสที่ยังไม่มีชื่อ (${unknown.length})`,
            children: (
              <DataList<Unknown>
                rowKey="code"
                dataSource={unknown}
                item={(u) => (
                  <div className="item-row">
                    <div><b className="num">{u.code}</b><div className="muted">สแกน {u.count.toLocaleString('th-TH')} ครั้ง ล่าสุด {shortDate(u.last)}</div></div>
                    {nameIt(u)}
                  </div>
                )}
                scroll={{ x: 560 }}
                locale={{ emptyText: 'ทุกรหัสที่สแกนมีชื่อแล้ว' }}
                columns={[
                  { title: 'รหัส', dataIndex: 'code', width: 100, className: 'num' },
                  { title: 'จำนวนสแกน', dataIndex: 'count', className: 'num', align: 'right', render: (v) => v.toLocaleString('th-TH') },
                  { title: 'สแกนครั้งแรก', dataIndex: 'first', render: shortDate },
                  { title: 'สแกนล่าสุด', dataIndex: 'last', render: shortDate },
                  { title: '', key: 'add', width: 120, render: (_, u) => nameIt(u) },
                ]}
              />
            ),
          },
        ]}
      />
      <ImportEmployees open={importing} onClose={() => setImporting(false)} />
      <Modal title={editing?.id ? 'แก้ไขบุคลากร' : 'เพิ่มบุคลากร'} open={Boolean(editing)} onCancel={() => setEditing(null)} onOk={form.submit} okText="บันทึก" confirmLoading={pending} destroyOnHidden>
        {editing && (
          <Form form={form} clearOnDestroy layout="vertical" initialValues={editing} onFinish={(v) => run(() => saveEmployee({ ...v, ...(v.remove_citizen && { citizen_id: '' }), id: editing.id }), 'บันทึกแล้ว', () => setEditing(null))}>
            <Form.Item name="code" label="รหัสในเครื่องสแกน" extra={editing.id ? 'ถ้าเปลี่ยน ชื่อที่ใช้เข้าสู่ระบบจะเปลี่ยนตาม' : undefined} rules={[{ required: true, pattern: /^\d+$/, message: 'กรอกเป็นตัวเลข' }]}><Input inputMode="numeric" /></Form.Item>
            <Form.Item name="name" label="ชื่อ-นามสกุล" rules={[{ required: true, whitespace: true, message: 'กรุณากรอกชื่อ' }]}><Input autoFocus maxLength={200} /></Form.Item>
            <Form.Item name="staff_code" label="รหัสบุคลากร" extra="รหัสจากบัญชีมหาวิทยาลัย ใช้จับคู่ตอนเข้าสู่ระบบ ถ้าเปลี่ยนรหัสเดิม บุคลากรต้องเข้าสู่ระบบใหม่"><Input maxLength={64} /></Form.Item>
            <Form.Item
              name="citizen_id"
              label="เลขบัตรประชาชน"
              extra={
                !citizenReady ? 'ยังใส่ไม่ได้ ไม่มี CITIZEN_ID_KEY ใน .env ให้รัน npm run setup แล้วเปิดเว็บใหม่'
                : editing.citizen_last4 ? `ตอนนี้คือ ${maskCitizen(editing.citizen_last4)} เว้นว่างเพื่อใช้เลขเดิม ถ้าเปลี่ยน บุคลากรต้องเข้าสู่ระบบใหม่`
                : 'ใช้จับคู่ตอนเข้าด้วย ThaID หลังบันทึกจะแสดงเฉพาะ 4 ตัวท้าย'
              }
            >
              <Input inputMode="numeric" maxLength={40} autoComplete="off" disabled={!citizenReady || removing} />
            </Form.Item>
            {editing.citizen_last4 && <Form.Item name="remove_citizen" valuePropName="checked"><Checkbox>ลบเลขบัตรเดิม</Checkbox></Form.Item>}
            <Form.Item name="department" label="หน่วยงาน"><Input maxLength={200} /></Form.Item>
            <Form.Item name="start_date" label="วันเริ่มงาน" extra="ไม่นับว่าขาดก่อนวันนี้"><DateField /></Form.Item>
            <Form.Item name="end_date" label="วันสิ้นสุด (ถ้าลาออก)" extra="ถ้าลาออก ให้ปิดบัญชีด้วย"><DateField /></Form.Item>
          </Form>
        )}
      </Modal>
      <Modal title="รหัสผ่านชั่วคราว" open={Boolean(issued)} onCancel={() => setIssued(null)} footer={<Button type="primary" onClick={() => setIssued(null)}>ส่งให้บุคลากรแล้ว</Button>} mask={{ closable: false }}>
        {issued && (
          <>
            <p>ส่งให้ {issued.name} โดยตรง รหัสนี้แสดงครั้งเดียว และต้องเปลี่ยนเมื่อเข้าครั้งแรก</p>
            <p>รหัสในเครื่องสแกน: <Typography.Text strong copyable>{issued.username}</Typography.Text></p>
            <p>รหัสผ่าน: <Typography.Text strong copyable>{issued.password}</Typography.Text></p>
          </>
        )}
      </Modal>
    </>
  );
}
