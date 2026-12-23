'use client';

import { Button, Form, Input } from 'antd';
import Link from 'next/link';
import { useAction } from '../../components/useAction.ts';
import { changePassword, signOut } from '../actions.ts';

export function PasswordForm({ forced, username }: { forced: boolean; username: string }) {
  const { run, pending } = useAction();
  return (
    <main className="auth">
      <div className="panel">
        <h1>เปลี่ยนรหัสผ่าน</h1>
        <p>{forced ? 'ตั้งรหัสผ่านของคุณเองก่อนเริ่มใช้งาน' : 'หลังเปลี่ยน อุปกรณ์อื่นจะออกจากระบบ'}</p>
        <Form layout="vertical" requiredMark={false} onFinish={(v) => run(() => changePassword(v))}>
          <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
          <Form.Item name="current" label={forced ? 'รหัสผ่านชั่วคราว' : 'รหัสผ่านปัจจุบัน'} rules={[{ required: true, message: 'กรุณากรอกรหัสผ่านปัจจุบัน' }]}><Input.Password size="large" autoComplete="current-password" /></Form.Item>
          <Form.Item name="next" label="รหัสผ่านใหม่" extra="อย่างน้อย 8 ตัวอักษร" rules={[{ required: true, min: 8, message: 'อย่างน้อย 8 ตัวอักษร' }]}><Input.Password size="large" autoComplete="new-password" /></Form.Item>
          <Form.Item name="again" label="รหัสผ่านใหม่อีกครั้ง" dependencies={['next']} rules={[{ required: true, message: 'กรุณากรอกอีกครั้ง' }, ({ getFieldValue }) => ({ validator: (_, v) => (!v || v === getFieldValue('next') ? Promise.resolve() : Promise.reject(new Error('รหัสผ่านไม่ตรงกัน'))) })]}><Input.Password size="large" autoComplete="new-password" /></Form.Item>
          <Button type="primary" htmlType="submit" size="large" block loading={pending}>บันทึกรหัสผ่านใหม่</Button>
        </Form>
        <div style={{ marginTop: 12, textAlign: 'center' }}>{forced ? <Button type="link" onClick={() => void signOut()}>ออกจากระบบ</Button> : <Link href="/">ยกเลิก</Link>}</div>
      </div>
    </main>
  );
}
