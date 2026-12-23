'use client';

import { Tag } from 'antd';
import type { ReactNode } from 'react';
import { STATUS } from '../lib/format.ts';
import type { Day } from '../lib/rules.ts';

export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
      {children}
    </div>
  );
}

export function Stats({ items }: { items: { label: string; value: ReactNode; tone?: 'warn' | 'bad' }[] }) {
  return (
    <div className="stats">
      {items.map((s) => <div key={s.label} className={`stat ${s.value ? s.tone ?? '' : ''}`}><b>{s.value}</b><span>{s.label}</span></div>)}
    </div>
  );
}

export function StatusTags({ day, hideComplete = false }: { day: Day; hideComplete?: boolean }) {
  if (day.status === 'future') return <span className="muted">-</span>;
  return (
    <>
      {!(hideComplete && day.status === 'complete') && <Tag color={STATUS[day.status].color}>{day.status === 'off' && day.holiday ? day.holiday : STATUS[day.status].label}</Tag>}
      {day.late > 0 && <Tag color="gold">สาย {day.late} นาที</Tag>}
      {day.early > 0 && <Tag color="gold">ออกก่อน {day.early} นาที</Tag>}
      {!day.workday && day.status !== 'off' && <Tag>วันหยุด</Tag>}
    </>
  );
}
