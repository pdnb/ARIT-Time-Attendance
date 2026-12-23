import { dayBar, type Day, type WorkHours } from '../lib/rules.ts';

/** Working hours, plus the server's current minute so a day in progress can be drawn. */
export type Work = WorkHours & { now: number };

/** Repeats what the times and tags already say, so it is hidden from screen readers. */
export function DayBar({ day, work }: { day: Day; work: Work }) {
  const bar = dayBar(day, work, work.now);
  if (!bar) return null;
  const span = ([from, to]: [number, number]) => ({ left: `${Math.min(from, 99)}%`, width: `${Math.max(to - from, 1)}%` });
  return (
    <div className="day-bar" aria-hidden="true">
      <i className="hours" style={span([bar.start, bar.end])} />
      {bar.gaps.map((g) => <i key={g[0]} className="gap" style={span(g)} />)}
      {bar.present && <i className="present" style={span(bar.present)} />}
      {bar.mark !== null && <i className="mark" style={{ left: `clamp(0px, ${bar.mark}%, 100% - 4px)` }} />}
    </div>
  );
}
