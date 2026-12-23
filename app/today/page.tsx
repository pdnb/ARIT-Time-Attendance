import { Shell } from '../../components/Shell.tsx';
import { getAttendance, getDevices, getRules, getUnknownCodes } from '../../lib/attendance.ts';
import { dateParam } from '../../lib/params.ts';
import { thaiNow } from '../../lib/rules.ts';
import { requireAdmin } from '../../lib/session.ts';
import { Today } from './Today.tsx';

export default async function Page({ searchParams }: PageProps<'/today'>) {
  const user = await requireAdmin();
  const { date, today } = dateParam(await searchParams);
  const now = thaiNow();
  const [people, devices, unknown, { workStart, workEnd }] = await Promise.all([getAttendance(date, date, undefined, now), getDevices(), getUnknownCodes(), getRules()]);
  const rows = people.flatMap(({ employee, days }) => (days[0] ? [{ employee, day: days[0] }] : []));
  return <Shell user={user}><Today date={date} today={today} rows={rows} devices={devices.filter((d) => d.enabled)} unknown={unknown.length} work={{ workStart, workEnd, now: now.minutes }} /></Shell>;
}
