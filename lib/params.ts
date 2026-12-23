import { isDate, thaiNow } from './rules.ts';

type Params = Record<string, string | string[] | undefined>;

export function monthParam(params: Params) {
  const thisMonth = thaiNow().date.slice(0, 7);
  const m = params.month;
  return { thisMonth, month: typeof m === 'string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(m) && m <= thisMonth ? m : thisMonth };
}

export function dateParam(params: Params) {
  const today = thaiNow().date;
  const d = params.date;
  return { today, date: isDate(d) && d >= '2000-01-01' && d <= today ? d : today };
}
