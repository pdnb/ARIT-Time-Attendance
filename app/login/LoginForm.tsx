'use client';

import { Alert, Button, Form, Input } from 'antd';
import { useState } from 'react';
import { useAction } from '../../components/useAction.ts';
import { signIn } from '../actions.ts';

export function LoginForm({ sso, error }: { sso?: string; error?: string }) {
  const { run, pending } = useAction();
  const [admin, setAdmin] = useState(false);
  const user = sso ? 'ชื่อผู้ใช้' : 'รหัสพนักงาน';
  return (
    <main className="auth">
      <div className="panel">
        <h1>ระบบลงเวลา ARIT</h1>
        <p>เข้าสู่ระบบเพื่อดูเวลาเข้า-ออกงาน</p>
        {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}
        {/* A plain link: the address must be opened by the browser, and never fetched ahead of a click. */}
        {sso && <Button type={admin ? 'default' : 'primary'} size="large" block href={sso}>เข้าสู่ระบบด้วยบัญชีมหาวิทยาลัย</Button>}
        {sso && <div style={{ marginTop: 12, textAlign: 'center' }}><Button type="link" aria-expanded={admin} onClick={() => setAdmin(!admin)}>สำหรับผู้ดูแล</Button></div>}
        {(!sso || admin) && (
          <Form layout="vertical" requiredMark={false} style={sso ? { marginTop: 12 } : undefined} onFinish={(v) => run(() => signIn(v))}>
            <Form.Item name="username" label={user} rules={[{ required: true, message: `กรุณากรอก${user}` }]}><Input size="large" autoComplete="username" autoFocus /></Form.Item>
            <Form.Item name="password" label="รหัสผ่าน" rules={[{ required: true, message: 'กรุณากรอกรหัสผ่าน' }]}><Input.Password size="large" autoComplete="current-password" /></Form.Item>
            <Button type="primary" htmlType="submit" size="large" block loading={pending}>{sso ? 'เข้าด้วยรหัสผ่าน' : 'เข้าสู่ระบบ'}</Button>
          </Form>
        )}
        <p style={{ margin: '16px 0 0' }}>{sso ? 'เข้าไม่ได้' : 'ลืมรหัสผ่าน'} ติดต่อผู้ดูแลระบบ</p>
      </div>
    </main>
  );
}
