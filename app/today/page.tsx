import { Shell } from '../../components/Shell.tsx';
import { getAttendance, getDevices, getUnknownCodes } from '../../lib/attendance.ts';
import { dateParam } from '../../lib/params.ts';
import { requireAdmin } from '../../lib/session.ts';
import { Today } from './Today.tsx';

export default async function Page({ searchParams }: PageProps<'/today'>) {
  const user = await requireAdmin();
  const { date, today } = dateParam(await searchParams);
  const [people, devices, unknown] = await Promise.all([getAttendance(date, date), getDevices(), getUnknownCodes()]);
  const rows = people.flatMap(({ employee, days }) => (days[0] ? [{ employee, day: days[0] }] : []));
  return <Shell user={user}><Today date={date} today={today} rows={rows} devices={devices.filter((d) => d.enabled)} unknown={unknown.length} /></Shell>;
}
