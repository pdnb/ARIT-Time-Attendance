'use client';

import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import { shiftMonth } from '../lib/rules.ts';
import { DateField } from './fields.tsx';

export function MonthNav({ month, first, last, onChange }: { month: string; first?: string; last: string; onChange: (month: string) => void }) {
  return (
    <nav className="month-nav" aria-label="เลือกเดือน">
      <Button aria-label="เดือนก่อนหน้า" icon={<LeftOutlined />} disabled={first !== undefined && month <= first} onClick={() => onChange(shiftMonth(month, -1))} />
      <DateField picker="month" label="เลือกเดือน" value={month} max={last} allowClear={false} onChange={(m) => m && onChange(m)} />
      <Button aria-label="เดือนถัดไป" icon={<RightOutlined />} disabled={month >= last} onClick={() => onChange(shiftMonth(month, 1))} />
    </nav>
  );
}
