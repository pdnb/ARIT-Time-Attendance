import type { ReactNode } from 'react';
import { weekday } from '../lib/format.ts';
import type { Day } from '../lib/rules.ts';
import { DayBar, type Work } from './DayBar.tsx';
import { StatusTags, TimeRange } from './parts.tsx';

/** One day in a phone-sized list. */
export function DayLine({ day, work, action }: { day: Day; work: Work; action?: ReactNode }) {
  return (
    <div className={`day-line ${day.workday ? '' : 'off'}`}>
      <div className="date"><b>{Number(day.date.slice(8))}</b> {weekday(day.date)}</div>
      <div>
        <TimeRange day={day} />
        <DayBar day={day} work={work} />
        {day.status === 'off' ? day.holiday ?? 'วันหยุด' : <div className="tags"><StatusTags day={day} hideComplete /></div>}
        <Note day={day} />
      </div>
      {action}
    </div>
  );
}

export function Note({ day }: { day: Day }) {
  if (!day.note) return null;
  return <p className="note">{day.note}{day.adjusted && ' (ผู้ดูแลแก้เวลา)'}</p>;
}
