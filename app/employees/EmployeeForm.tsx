'use client';

import { Button, Form, Input, Modal } from 'antd';
import { useState } from 'react';
import { DateField } from '../../components/fields.tsx';
import { useAction } from '../../components/useAction.ts';
import { maskCitizen } from '../../lib/format.ts';
import { saveEmployee, type EmployeeInput } from '../actions.ts';

export type Editing = Partial<EmployeeInput> & { citizen_last4?: string | null };

export function EmployeeForm({ editing, citizenReady, onClose }: { editing: Editing | null; citizenReady: boolean; onClose: () => void }) {
  const { run, pending } = useAction();
  return (
    <Modal title={editing?.id ? 'แก้ไขบุคลากร' : 'เพิ่มบุคลากร'} width={640} open={Boolean(editing)} onCancel={onClose} okText="บันทึก" okButtonProps={{ htmlType: 'submit', form: 'employee' }} confirmLoading={pending} destroyOnHidden>
      {editing && (
        // Keeps its values inside, so closing drops them. clearOnDestroy would also empty the form as it opens under `next dev`.
        <Form name="employee" className="grouped-form" layout="vertical" initialValues={editing} onFinish={(v) => run(() => saveEmployee({ ...v, id: editing.id }), 'บันทึกแล้ว', onClose)}>
          <div className="form-grid">
            <Form.Item className="wide" name="name" label="ชื่อ-นามสกุล" rules={[{ required: true, whitespace: true, message: 'กรุณากรอกชื่อ' }]}><Input autoFocus={!editing.id} maxLength={200} /></Form.Item>
            <Form.Item name="code" label="รหัสในเครื่องสแกน" extra={editing.id ? 'ถ้าเปลี่ยน ชื่อที่ใช้เข้าสู่ระบบจะเปลี่ยนตาม' : undefined} rules={[{ required: true, pattern: /^\d+$/, message: 'กรอกเป็นตัวเลข' }]}><Input inputMode="numeric" /></Form.Item>
            <Form.Item name="department" label="หน่วยงาน"><Input maxLength={200} /></Form.Item>
          </div>

          <div role="group" aria-labelledby="form-sign-in">
            <h3 id="form-sign-in">การเข้าสู่ระบบ</h3>
            <p>ใช้จับคู่กับบัญชีมหาวิทยาลัยหรือ ThaID ถ้าเปลี่ยนเลขเดิม บุคลากรต้องเข้าสู่ระบบใหม่</p>
            <div className="form-grid">
              <Form.Item name="staff_code" label="รหัสบุคลากร"><Input maxLength={64} /></Form.Item>
              <CitizenField last4={editing.citizen_last4} ready={citizenReady} />
            </div>
          </div>

          <div role="group" aria-labelledby="form-dates">
            <h3 id="form-dates">ช่วงทำงาน</h3>
            <p>วันที่อยู่นอกช่วงนี้ไม่นับว่าขาด</p>
            <div className="form-grid">
              <Form.Item name="start_date" label="วันเริ่มงาน"><DateField /></Form.Item>
              <Form.Item name="end_date" label="วันสิ้นสุด" extra="เฉพาะคนที่ลาออก"><DateField /></Form.Item>
            </div>
          </div>
        </Form>
      )}
    </Modal>
  );
}

/** The stored number cannot be shown, so an existing one stays as it is until the admin chooses to change or remove it. */
function CitizenField({ last4, ready }: { last4?: string | null; ready: boolean }) {
  const [mode, setMode] = useState<'keep' | 'change' | 'remove'>('keep');
  const back = <Button type="link" size="small" onClick={() => setMode('keep')}>ใช้เลขเดิม</Button>;

  if (last4 && mode !== 'change') {
    return (
      <Form.Item label="เลขบัตรประชาชน" extra={mode === 'remove' ? 'เลขบัตรจะถูกลบเมื่อกดบันทึก' : undefined}>
        <div className="kept">
          {mode === 'remove' ? <><s className="num">{maskCitizen(last4)}</s>{back}</> : (
            <>
              <span className="num">{maskCitizen(last4)}</span>
              <span>
                {ready && <Button type="link" size="small" onClick={() => setMode('change')} aria-label="เปลี่ยนเลขบัตรประชาชน">เปลี่ยน</Button>}
                <Button type="link" size="small" danger onClick={() => setMode('remove')} aria-label="ลบเลขบัตรประชาชน">ลบ</Button>
              </span>
            </>
          )}
        </div>
        {mode === 'remove' && <Form.Item name="remove_citizen" preserve={false} initialValue={true} hidden><Input /></Form.Item>}
      </Form.Item>
    );
  }
  return (
    <Form.Item
      name="citizen_id"
      label="เลขบัตรประชาชน"
      preserve={false}
      rules={last4 ? [{ required: true, message: 'กรอกเลขใหม่ หรือกดใช้เลขเดิม' }] : undefined}
      extra={!ready ? 'ยังใส่ไม่ได้ ไม่มี CITIZEN_ID_KEY ใน .env ให้รัน npm run setup แล้วเปิดเว็บใหม่' : last4 ? <>เลขเดิม {maskCitizen(last4)} {back}</> : 'หลังบันทึกจะแสดงเฉพาะ 4 ตัวท้าย'}
    >
      <Input autoFocus={Boolean(last4)} inputMode="numeric" maxLength={40} autoComplete="off" disabled={!ready} />
    </Form.Item>
  );
}
