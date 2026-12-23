'use client';

import { DownOutlined, UserOutlined } from '@ant-design/icons';
import { Button, Dropdown, Menu } from 'antd';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { signOut } from '../app/actions.ts';
import type { User } from '../lib/login.ts';

const ADMIN = [['/today', 'รายวัน'], ['/reports', 'รายงานเดือน'], ['/employees', 'พนักงาน'], ['/settings', 'ตั้งค่า']];

export function Shell({ user, children }: { user: User; children: ReactNode }) {
  const path = usePathname();
  const links = [...(user.role === 'admin' ? ADMIN : []), ...(user.employee_id ? [['/me', 'เวลาของฉัน']] : [])];
  return (
    <>
      <header className="topbar">
        <Link href="/" className="brand">ลงเวลา ARIT</Link>
        {links.length > 1 && <Menu mode="horizontal" selectedKeys={links.map(([href]) => href).filter((href) => path.startsWith(href))} items={links.map(([href, label]) => ({ key: href, label: <Link href={href}>{label}</Link> }))} />}
        <Dropdown
          trigger={['click']}
          rootClassName="account-menu"
          menu={{ items: [{ key: 'name', type: 'group', label: user.name }, ...(user.can_use_password ? [{ key: 'password', label: <Link href="/password">เปลี่ยนรหัสผ่าน</Link> }] : []), { key: 'out', label: 'ออกจากระบบ', onClick: () => void signOut() }] }}
        >
          <Button type="text" className="account" aria-label="บัญชีของฉัน"><UserOutlined className="who-icon" /><span className="who">{user.name}</span> <DownOutlined /></Button>
        </Dropdown>
      </header>
      <main className="content">{children}</main>
    </>
  );
}
