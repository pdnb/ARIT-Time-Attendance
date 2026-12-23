'use client';

import { Button, Form, Input } from 'antd';
import { useAction } from '../../components/useAction.ts';
import { signIn } from '../actions.ts';

export function LoginForm() {
  const { run, pending } = useAction();
  return (
    <main className="auth">
      <div className="panel">
        <h1>ระบบลงเวลา ARIT</h1>
        <p>เข้าสู่ระบบเพื่อดูเวลาเข้า-ออกงาน</p>
        <Form layout="vertical" requiredMark={false} onFinish={(v) => run(() => signIn(v))}>
          <Form.Item name="username" label="รหัสพนักงาน" rules={[{ required: true, message: 'กรุณากรอกรหัสพนักงาน' }]}><Input size="large" autoComplete="username" autoFocus /></Form.Item>
          <Form.Item name="password" label="รหัสผ่าน" rules={[{ required: true, message: 'กรุณากรอกรหัสผ่าน' }]}><Input.Password size="large" autoComplete="current-password" /></Form.Item>
          <Button type="primary" htmlType="submit" size="large" block loading={pending}>เข้าสู่ระบบ</Button>
        </Form>
        <p style={{ margin: '16px 0 0' }}>ลืมรหัสผ่าน ติดต่อผู้ดูแลระบบ</p>
      </div>
    </main>
  );
}
