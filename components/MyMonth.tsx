'use client';

import { Segmented, Tag } from 'antd';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { longDate, moment } from '../lib/format.ts';
import { needsCheck, summarize, type Day } from '../lib/rules.ts';
import { DayBar, type Work } from './DayBar.tsx';
import { DayLine, Note } from './DayLine.tsx';
import { MonthNav } from './MonthNav.tsx';
import { Stats, StatusTags } from './parts.tsx';
import { PushToggle } from './PushToggle.tsx';

/** When the scanners were last read. Carries no address or error text, because employees see it. */
export type Freshness = { at: string | null; stale: boolean };
type Props = { days: Day[]; today: Day | null; todayDate: string; month: string; thisMonth: string; firstMonth: string; freshness: Freshness | null; work: Work; pushKey: string | null; name: string };

export function MyMonth({ days, today, todayDate, month, thisMonth, firstMonth, freshness, work, pushKey, name }: Props) {
  const router = useRouter();
  const [loading, start] = useTransition();
  const [filter, setFilter] = useState<'all' | 'check'>('all');
  // Which way the month moved, so the new one slides in from that side. Compared here to cover the picker and the back button too.
  const [view, setView] = useState({ month, from: '' });
  if (view.month !== month) setView({ month, from: month > view.month ? 'next' : 'prev' });
  const go = (m: string) => start(() => router.replace(`/me?month=${m}`));

  // A phone keeps the page open for days, so read it again whenever it comes back into view.
  useEffect(() => {
    const refresh = () => document.visibilityState === 'visible' && router.refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [router]);

  const s = summarize(days);
  const past = days.filter((d) => d.date < todayDate).reverse();
  const check = past.filter((d) => needsCheck(d, todayDate));
  const shown = filter === 'check' ? check : past;
  const extra = [
    s.lateMinutes > 0 && `สายรวม ${s.lateMinutes} นาที`,
    s.early > 0 && `ออกก่อนเวลา ${s.early} วัน`,
    s.offdayWork > 0 && `มาวันหยุด ${s.offdayWork} วัน`,
    s.noted > 0 && `มีหมายเหตุ ${s.noted} วัน`,
  ].filter((t) => t !== false);

  return (
    <div className="my">
      <h1 className="sr-only">เวลาของฉัน</h1>
      {today && <TodayCard name={name} day={today} freshness={freshness} work={work} />}
      {pushKey && <PushToggle publicKey={pushKey} />}
      <MonthNav month={month} first={firstMonth} last={thisMonth} onChange={go} />
      <div key={month} className={`month-view ${view.from}`}>
        <Stats
          items={[
            { label: 'มา/วันทำงาน', value: `${s.present}/${s.workdays}` },
            { label: 'สาย', value: s.late, tone: 'warn' },
            { label: 'ต้องตรวจ', value: check.length, tone: 'bad' },
          ]}
        />
        {extra.length > 0 && <ul className="extra">{extra.map((t) => <li key={t}>{t}</li>)}</ul>}
        <Segmented block value={filter} onChange={setFilter} options={[{ value: 'all', label: 'ทั้งหมด' }, { value: 'check', label: 'ต้องตรวจสอบ' }]} />
        {shown.length > 0 ? (
          <ul key={filter} className={`rows ${loading ? 'loading' : ''}`} aria-busy={loading}>{shown.map((d, i) => <li key={d.date} style={{ animationDelay: `${Math.min(i, 8) * 25}ms` }}><DayLine day={d} work={work} /></li>)}</ul>
        ) : (
          <p className="empty">{past.length > 0 ? 'ไม่มีวันที่ต้องตรวจสอบ' : 'ยังไม่มีข้อมูลในเดือนนี้'}</p>
        )}
      </div>
    </div>
  );
}

function TodayCard({ name, day, freshness, work }: { name: string; day: Day; freshness: Freshness | null; work: Work }) {
  const out = day.status === 'working' ? null : day.out; // a midday scan is not leaving yet
  return (
    <section className="panel today">
      <h2>สวัสดี {name}</h2>
      <p>{longDate(day.date)} <Tag color="blue">วันนี้</Tag></p>
      {/* Keyed by the time, so a newly arrived scan animates in. */}
      <dl className="times">
        <div><dt>เข้า</dt><dd key={day.in}>{day.in ?? '-'}</dd></div>
        <div><dt>ออก</dt><dd key={out}>{out ?? '-'}</dd></div>
      </dl>
      <DayBar day={day} work={work} />
      <StatusTags day={day} />
      <Note day={day} />
      {freshness && (
        <p className={`fresh ${freshness.stale ? 'stale' : ''}`}>
          {freshness.stale && 'เวลาอาจยังไม่ครบ '}
          {freshness.at ? `ข้อมูลล่าสุด ${moment(freshness.at)}` : 'ยังไม่ได้รับข้อมูลจากเครื่องสแกน'}
        </p>
      )}
    </section>
  );
}
