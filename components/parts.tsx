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

type Stat = { label: string; value: ReactNode; tone?: 'warn' | 'bad' };

/** Summary numbers. With `onSelect` each one is a button that filters the list below. */
export function Stats({ items, selected, onSelect }: { items: Stat[]; selected?: string; onSelect?: (label: string) => void }) {
  return (
    <div className="stats" role={onSelect && 'group'} aria-label={onSelect && 'กรองรายการ'}>
      {items.map((s) => {
        const className = `stat ${s.value ? s.tone ?? '' : ''}`;
        const body = <><b>{s.value}</b><span>{s.label}</span></>;
        return onSelect ? (
          <button key={s.label} type="button" className={className} aria-pressed={selected === s.label} onClick={() => onSelect(s.label)}>{body}</button>
        ) : (
          <div key={s.label} className={className}>{body}</div>
        );
      })}
    </div>
  );
}

/** In and out times, naming whichever is missing. A day in progress shows only its arrival. */
export function TimeRange({ day }: { day: Day }) {
  if (!day.in && !day.out) return null;
  if (day.status === 'working') return <div className="time">เข้า {day.in}</div>;
  return (
    <div className="time">
      {day.in ?? <span className="missing">ไม่มีเวลาเข้า</span>} - {day.out ?? <span className="missing">ไม่มีเวลาออก</span>}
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
