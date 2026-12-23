/** Working-time rules. Pure functions: every date is YYYY-MM-DD and every time HH:mm, in Thai time. */
export type Rules = { workStart: string; workEnd: string; graceMinutes: number; workdays: number[] };
export type Status = 'complete' | 'working' | 'incomplete' | 'absent' | 'noted' | 'waiting' | 'off' | 'future';
export type Day = {
  date: string;
  in: string | null;
  out: string | null;
  status: Status;
  late: number;
  early: number;
  scans: number;
  workday: boolean;
  holiday: string | null;
  note: string | null;
  /** Times an admin entered; null when both come from the scanners. */
  adjusted: { in: string | null; out: string | null } | null;
};
export type Now = { date: string; minutes: number };

export const DEFAULT_RULES: Rules = { workStart: '08:30', workEnd: '16:30', graceMinutes: 0, workdays: [1, 2, 3, 4, 5] };
/** Scans closer together than this are one visit, so a double tap is not read as leaving. */
export const SAME_VISIT_MINUTES = 10;

export const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export function thaiNow(at = new Date()): Now {
  const t = new Date(at.getTime() + 7 * 3600_000);
  return { date: t.toISOString().slice(0, 10), minutes: t.getUTCHours() * 60 + t.getUTCMinutes() };
}

export function isDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
}

export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

export function monthRange(month: string): [string, string] {
  const [y, m] = month.split('-').map(Number);
  return [`${month}-01`, new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)];
}

/** The month `n` steps away from a YYYY-MM month. */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** A finished day whose times are missing. Today is left out because its scans may still be on the way. */
export const needsCheck = (day: Day, today: string) => day.date < today && (day.status === 'incomplete' || day.status === 'absent');

export function computeDay(input: {
  date: string;
  scans?: { first: string; last: string; count: number };
  adjustment?: { in: string | null; out: string | null; note: string };
  holiday?: string;
  rules: Rules;
  now: Now;
}): Day {
  const { date, scans, adjustment, holiday, rules, now } = input;
  const start = toMinutes(rules.workStart);
  const end = toMinutes(rules.workEnd);
  const workday = !holiday && rules.workdays.includes(new Date(`${date}T00:00:00Z`).getUTCDay());

  let timeIn: string | null = null;
  let timeOut: string | null = null;
  if (scans && toMinutes(scans.last) - toMinutes(scans.first) >= SAME_VISIT_MINUTES) [timeIn, timeOut] = [scans.first, scans.last];
  else if (scans && toMinutes(scans.first) < (start + end) / 2) timeIn = scans.first;
  else if (scans) timeOut = scans.last;
  timeIn = adjustment?.in ?? timeIn;
  timeOut = adjustment?.out ?? timeOut;

  const inProgress = date === now.date && now.minutes < end;
  let status: Status;
  if (!timeIn && !timeOut) {
    if (adjustment) status = 'noted';
    else if (!workday) status = 'off';
    else if (date > now.date) status = 'future';
    else status = inProgress ? 'waiting' : 'absent';
  } else if (inProgress && timeIn) status = 'working';
  else status = timeIn && timeOut ? 'complete' : 'incomplete';

  return {
    date,
    in: timeIn,
    out: timeOut,
    status,
    late: workday && timeIn && toMinutes(timeIn) > start + rules.graceMinutes ? toMinutes(timeIn) - start : 0,
    early: workday && timeOut && status !== 'working' && toMinutes(timeOut) < end ? end - toMinutes(timeOut) : 0,
    scans: scans?.count ?? 0,
    workday,
    holiday: holiday ?? null,
    note: adjustment?.note ?? null,
    adjusted: adjustment?.in || adjustment?.out ? { in: adjustment.in, out: adjustment.out } : null,
  };
}

export type Summary = { workdays: number; present: number; late: number; lateMinutes: number; early: number; incomplete: number; absent: number; noted: number; offdayWork: number };

export function summarize(days: Day[]): Summary {
  const past = days.filter((d) => d.workday && d.status !== 'future' && d.status !== 'waiting');
  const came = (d: Day) => Boolean(d.in || d.out);
  return {
    workdays: past.length,
    present: past.filter(came).length,
    late: past.filter((d) => d.late > 0).length,
    lateMinutes: past.reduce((n, d) => n + d.late, 0),
    early: past.filter((d) => d.early > 0).length,
    incomplete: days.filter((d) => d.status === 'incomplete').length,
    absent: past.filter((d) => d.status === 'absent').length,
    noted: past.filter((d) => d.status === 'noted').length,
    offdayWork: days.filter((d) => !d.workday && came(d)).length,
  };
}

export type WorkHours = Pick<Rules, 'workStart' | 'workEnd'>;
type Span = [from: number, to: number];
/** Positions in percent along an axis from two hours before work starts to two hours after it ends. */
export type DayBar = { start: number; end: number; present: Span | null; mark: number | null; gaps: Span[] };

/** How a day looks against the working hours, or null when it has no times. `now` (minutes) ends a day still in progress. */
export function dayBar(day: Day, hours: WorkHours, now?: number): DayBar | null {
  const first = day.in ?? day.out;
  if (!first) return null;
  const start = toMinutes(hours.workStart);
  const end = toMinutes(hours.workEnd);
  const at = (m: number) => Math.min(100, Math.max(0, ((m - start + 120) / (end - start + 240)) * 100));
  const from = toMinutes(first);
  const to = day.status === 'working' && now !== undefined ? now : day.in && day.out ? toMinutes(day.out) : from;
  const gaps: Span[] = [];
  if (day.late > 0) gaps.push([at(start), at(Math.min(from, end))]);
  if (day.early > 0 && day.out) gaps.push([at(Math.max(toMinutes(day.out), start)), at(end)]);
  return { start: at(start), end: at(end), present: to > from ? [at(from), at(to)] : null, mark: to > from ? null : at(from), gaps };
}
