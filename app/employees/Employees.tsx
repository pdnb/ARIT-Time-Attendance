'use client';

import { Alert, Button, Dropdown, Input, Modal, Segmented, Switch, Tabs, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { DataList } from '../../components/DataList.tsx';
import { PageHead } from '../../components/parts.tsx';
import { useAction } from '../../components/useAction.ts';
import { maskCitizen, shortDate } from '../../lib/format.ts';
import { issuePassword, setEmployeeActive, updateAccount } from '../actions.ts';
import { EmployeeForm, type Editing } from './EmployeeForm.tsx';
import { ImportEmployees } from './ImportEmployees.tsx';
import type { EmployeeRow } from './page.tsx';

type Unknown = { code: string; count: number; first: string; last: string };

export function Employees({ rows, unknown, me, sso, thaid, citizenReady }: { rows: EmployeeRow[]; unknown: Unknown[]; me: number | null; sso: boolean; thaid: boolean; citizenReady: boolean }) {
  const { run, pending } = useAction();
  const [api, holder] = Modal.useModal();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [issued, setIssued] = useState<{ username: string; password: string; name: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const [show, setShow] = useState<'on' | 'off' | 'all'>('on');
  const [search, setSearch] = useState('');

  const other = sso || thaid; // passwords are then for admins only
  const need = [sso && 'รหัสบุคลากร', thaid && 'เลขบัตรประชาชน'].filter(Boolean).join('หรือ');
  const unreachable = (r: EmployeeRow) => other && !(sso && r.staff_code) && !(thaid && r.citizen_last4);

  const issue = (r: EmployeeRow) => {
    const go = () => run(() => issuePassword(r.id), undefined, (data) => setIssued({ ...data, name: r.name }));
    if (!r.role) go();
    else void api.confirm({ title: `รีเซ็ตรหัสผ่านของ ${r.name}?`, content: 'รหัสผ่านเดิมจะใช้ไม่ได้ และทุกอุปกรณ์จะออกจากระบบ', okText: 'รีเซ็ต', onOk: go });
  };
  const account = (r: EmployeeRow) =>
    r.closed_from ? <><span className="muted">เข้าสู่ระบบไม่ได้</span>{r.role === 'admin' && <Tag color="blue">ผู้ดูแล</Tag>}</> :
    unreachable(r) && r.role !== 'admin' ? <Tag color="orange">ยังไม่มี{need}</Tag>
    : !r.role ? <span className="muted">{other ? 'ยังไม่เคยเข้า' : 'ยังไม่มีบัญชี'}</span>
    : <>{r.must_change && (!other || r.role === 'admin') ? <Tag color="gold">รอเปลี่ยนรหัส</Tag> : <Tag color="green">ใช้งานได้</Tag>}{r.role === 'admin' && <Tag color="blue">ผู้ดูแล</Tag>}</>;
  const menu = (r: EmployeeRow) => {
    if (r.id === me) return [];
    if (r.closed_from && !r.role) return [];
    if (!r.role) return other ? [] : [{ key: 'new', label: 'สร้างบัญชี', onClick: () => issue(r) }];
    const role = r.role === 'admin' ? 'employee' : 'admin';
    return [
      ...(r.closed_from || (other && r.role !== 'admin') ? [] : [{ key: 'reset', label: 'รีเซ็ตรหัสผ่าน', onClick: () => issue(r) }]),
      { key: 'role', label: role === 'admin' ? 'ให้สิทธิ์ผู้ดูแล' : 'ถอนสิทธิ์ผู้ดูแล', onClick: () => void api.confirm({ title: role === 'admin' ? `ให้ ${r.name} เห็นและแก้ข้อมูลของทุกคน?` : `ถอนสิทธิ์ผู้ดูแลของ ${r.name}?`, onOk: () => run(() => updateAccount(r.id, { role }), 'เปลี่ยนสิทธิ์แล้ว') }) },
    ];
  };
  const toggle = (r: EmployeeRow, on: boolean) => {
    const go = () => run(() => setEmployeeActive(r.id, on), on ? 'เปิดใช้งานแล้ว' : 'ปิดใช้งานแล้ว');
    if (on) go();
    else void api.confirm({ title: `ปิดการใช้งานของ ${r.name}?`, content: 'จะเข้าสู่ระบบไม่ได้ ไม่นับเวลาทำงานตั้งแต่วันนี้ และจะไม่แสดงในรายงานเดือนทุกเดือน ข้อมูลเดิมไม่หาย เปิดกลับแล้วจะแสดงอีกครั้ง', okText: 'ปิดใช้งาน', okButtonProps: { danger: true }, onOk: go });
  };
  const active = (r: EmployeeRow) => (
    <div>
      <Switch checked={!r.closed_from} disabled={pending || r.id === me} onChange={(on) => toggle(r, on)} checkedChildren="เปิด" unCheckedChildren="ปิด" aria-label={`การใช้งานของ ${r.name}`} />
      {r.closed_from && <div className="muted">ปิดตั้งแต่ {shortDate(r.closed_from)}</div>}
    </div>
  );
  const actions = (r: EmployeeRow) => (
    <span className="actions">
      <Button onClick={() => setEditing(r)} aria-label={`แก้ไข ${r.name}`}>แก้ไข</Button>
      {menu(r).length > 0 && <Dropdown trigger={['click']} menu={{ items: menu(r) }}><Button disabled={pending} aria-label={`บัญชีของ ${r.name}`}>บัญชี</Button></Dropdown>}
    </span>
  );
  const nameIt = (u: Unknown) => <Button type="primary" onClick={() => setEditing({ code: u.code, start_date: u.first })} aria-label={`เพิ่มชื่อให้รหัส ${u.code}`}>เพิ่มชื่อ</Button>;
  const today = dayjs().format('YYYY-MM-DD');
  const missing = rows.filter((r) => !r.closed_from && unreachable(r) && !(r.end_date && r.end_date < today)).length;
  const off = rows.filter((r) => r.closed_from).length;
  const shown = rows.filter((r) => (show === 'all' || (show === 'off') === Boolean(r.closed_from)) && `${r.code} ${r.staff_code ?? ''} ${r.citizen_last4 ?? ''} ${r.name} ${r.department}`.toLowerCase().includes(search.trim().toLowerCase()));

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
                <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 12 }}>
                  <Input.Search aria-label="ค้นหาบุคลากร" placeholder="ค้นหาชื่อหรือรหัส" className="search" allowClear value={search} onChange={(e) => setSearch(e.target.value)} />
                  <Segmented
                    aria-label="กรองตามการใช้งาน"
                    style={{ marginBottom: 12, background: 'rgba(0, 0, 0, 0.06)' }}
                    value={show}
                    onChange={setShow}
                    options={[{ value: 'on', label: `เปิดใช้งาน (${rows.length - off})` }, { value: 'off', label: `ปิดใช้งาน (${off})` }, { value: 'all', label: 'ทั้งหมด' }]}
                  />
                </div>
                <DataList<EmployeeRow>
                  rowKey="id"
                  dataSource={shown}
                  item={(r) => (
                    <>
                      <div className="item-head"><b>{r.name}</b><span className="muted num">{r.code}</span></div>
                      {r.department && <div className="muted">{r.department}</div>}
                      {r.staff_code && <div className="muted num">รหัสบุคลากร {r.staff_code}</div>}
                      {r.citizen_last4 && <div className="muted num">เลขบัตร {maskCitizen(r.citizen_last4)}</div>}
                      <div style={{ marginTop: 6 }}>{active(r)}</div>
                      <div className="item-foot"><div className="tags">{account(r)}</div>{actions(r)}</div>
                    </>
                  )}
                  scroll={{ x: 1060 }}
                  locale={{ emptyText: rows.length ? (search.trim() ? 'ไม่พบบุคลากรที่ค้นหา' : 'ไม่มีบุคลากรในกลุ่มนี้') : 'ยังไม่มีบุคลากร เพิ่มได้จากแท็บ "รหัสที่ยังไม่มีชื่อ"' }}
                  columns={[
                    { title: 'รหัส', dataIndex: 'code', width: 80, className: 'num' },
                    { title: 'ชื่อ', dataIndex: 'name' },
                    { title: 'รหัสบุคลากร', dataIndex: 'staff_code', className: 'num', render: (v) => v || '-' },
                    { title: 'เลขบัตรประชาชน', dataIndex: 'citizen_last4', width: 170, className: 'num', render: (v) => (v ? maskCitizen(v) : '-') },
                    { title: 'หน่วยงาน', dataIndex: 'department', render: (v) => v || '-' },
                    { title: 'การใช้งาน', key: 'active', width: 200, render: (_, r) => active(r) },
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
      <EmployeeForm editing={editing} citizenReady={citizenReady} onClose={() => setEditing(null)} />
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
