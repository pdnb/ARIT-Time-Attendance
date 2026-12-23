'use client';

import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import { Button, Segmented } from 'antd';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { longDate, moment, weekday } from '../lib/format.ts';
import { needsCheck, shiftMonth, summarize, type Day } from '../lib/rules.ts';
import { DateField } from './fields.tsx';
import { Stats, StatusTags } from './parts.tsx';

/** When the scanners were last read. Carries no address or error text, because employees see it. */
export type Freshness = { at: string | null; stale: boolean };
type Props = { days: Day[]; today: Day | null; todayDate: string; month: string; thisMonth: string; firstMonth: string; freshness: Freshness | null };

export function MyMonth({ days, today, todayDate, month, thisMonth, firstMonth, freshness }: Props) {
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
      {today && <TodayCard day={today} freshness={freshness} />}
      <nav className="month-nav" aria-label="เลือกเดือน">
        <Button aria-label="เดือนก่อนหน้า" icon={<LeftOutlined />} disabled={month <= firstMonth} onClick={() => go(shiftMonth(month, -1))} />
        <DateField picker="month" label="เลือกเดือน" value={month} max={thisMonth} allowClear={false} onChange={(m) => m && go(m)} />
        <Button aria-label="เดือนถัดไป" icon={<RightOutlined />} disabled={month >= thisMonth} onClick={() => go(shiftMonth(month, 1))} />
      </nav>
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
        {check.length > 0 && <p className="extra">ถ้าเวลาไม่ถูกต้อง ติดต่อผู้ดูแลระบบ</p>}
        {shown.length > 0 ? (
          <ul key={filter} className={`days ${loading ? 'loading' : ''}`} aria-busy={loading}>{shown.map((d, i) => <DayRow key={d.date} day={d} order={i} />)}</ul>
        ) : (
          <p className="empty">{past.length > 0 ? 'ไม่มีวันที่ต้องตรวจสอบ' : 'ยังไม่มีข้อมูลในเดือนนี้'}</p>
        )}
      </div>
    </div>
  );
}

function TodayCard({ day, freshness }: { day: Day; freshness: Freshness | null }) {
  const out = day.status === 'working' ? null : day.out; // a midday scan is not leaving yet
  return (
    <section className="panel today">
      <h2>วันนี้</h2>
      <p>{longDate(day.date)}</p>
      {/* Keyed by the time, so a newly arrived scan animates in. */}
      <dl className="times">
        <div><dt>เข้า</dt><dd key={day.in}>{day.in ?? '-'}</dd></div>
        <div><dt>ออก</dt><dd key={out}>{out ?? '-'}</dd></div>
      </dl>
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

function DayRow({ day, order }: { day: Day; order: number }) {
  return (
    <li className={day.workday ? '' : 'off'} style={{ animationDelay: `${Math.min(order, 8) * 25}ms` }}>
      <div className="date"><b>{Number(day.date.slice(8))}</b> {weekday(day.date)}</div>
      <div>
        {(day.in || day.out) && (
          <div className="time">
            {day.in ?? <span className="missing">ไม่มีเวลาเข้า</span>} - {day.out ?? <span className="missing">ไม่มีเวลาออก</span>}
          </div>
        )}
        {day.status === 'off' ? day.holiday ?? 'วันหยุด' : <div className="tags"><StatusTags day={day} hideComplete /></div>}
        <Note day={day} />
      </div>
    </li>
  );
}

function Note({ day }: { day: Day }) {
  if (!day.note) return null;
  return <p className="note">{day.note}{day.adjusted && ' (ผู้ดูแลแก้เวลา)'}</p>;
}
