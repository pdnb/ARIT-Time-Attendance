import { Shell } from '../../components/Shell.tsx';
import { getAttendance } from '../../lib/attendance.ts';
import { monthParam } from '../../lib/params.ts';
import { monthRange, summarize } from '../../lib/rules.ts';
import { requireAdmin } from '../../lib/session.ts';
import { Report } from './Report.tsx';

export default async function Page({ searchParams }: PageProps<'/reports'>) {
  const user = await requireAdmin();
  const { month, thisMonth } = monthParam(await searchParams);
  const rows = (await getAttendance(...monthRange(month))).map(({ employee, days }) => ({ employee, ...summarize(days) }));
  return <Shell user={user}><Report month={month} thisMonth={thisMonth} rows={rows} /></Shell>;
}
