'use client';

import { BarChartOutlined, CalendarOutlined, ClockCircleOutlined, DownOutlined, SettingOutlined, TeamOutlined, UserOutlined } from '@ant-design/icons';
import { Button, Dropdown, Menu } from 'antd';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { signOut } from '../app/actions.ts';
import type { User } from '../lib/login.ts';
import { Logo } from './Logo.tsx';
import { forgetPush } from './PushToggle.tsx';

type Item = { href: string; label: string; short: string; icon: ReactNode };
const ADMIN: Item[] = [
  { href: '/today', label: 'รายวัน', short: 'รายวัน', icon: <CalendarOutlined /> },
  { href: '/reports', label: 'รายงานเดือน', short: 'รายงาน', icon: <BarChartOutlined /> },
  { href: '/employees', label: 'บุคลากร', short: 'บุคลากร', icon: <TeamOutlined /> },
  { href: '/settings', label: 'ตั้งค่า', short: 'ตั้งค่า', icon: <SettingOutlined /> },
];
const ME: Item = { href: '/me', label: 'เวลาของฉัน', short: 'ของฉัน', icon: <ClockCircleOutlined /> };

export function Shell({ user, children }: { user: User; children: ReactNode }) {
  const path = usePathname();
  const links = [...(user.role === 'admin' ? ADMIN : []), ...(user.employee_id ? [ME] : [])];
  return (
    <>
      <header className="topbar">
        <Link href="/" className="brand"><Logo />SRU TimeView</Link>
        {links.length > 1 && <Menu mode="horizontal" selectedKeys={links.map((l) => l.href).filter((href) => path.startsWith(href))} items={links.map(({ href, label }) => ({ key: href, label: <Link href={href}>{label}</Link> }))} />}
        <Dropdown
          trigger={['click']}
          rootClassName="account-menu"
          menu={{ items: [{ key: 'name', type: 'group', label: user.name }, ...(user.can_use_password ? [{ key: 'password', label: <Link href="/password">เปลี่ยนรหัสผ่าน</Link> }] : []), { key: 'out', label: 'ออกจากระบบ', onClick: () => void forgetPush().catch(() => {}).finally(() => signOut()) }] }}
        >
          <Button type="text" className="account" aria-label="บัญชีของฉัน"><UserOutlined className="who-icon" /><span className="who">{user.name}</span> <DownOutlined /></Button>
        </Dropdown>
      </header>
      <main className="content">{children}</main>
      {links.length > 1 && (
        <nav className="tabbar" aria-label="เมนูหลัก">
          {links.map((l) => <Link key={l.href} href={l.href} aria-current={path.startsWith(l.href) ? 'page' : undefined}>{l.icon}<span>{l.short}</span></Link>)}
        </nav>
      )}
    </>
  );
}
