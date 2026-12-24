import { Shell } from '../../components/Shell.tsx';
import { getMonthReport } from '../../lib/attendance.ts';
import { monthParam } from '../../lib/params.ts';
import { summarize } from '../../lib/rules.ts';
import { requireAdmin } from '../../lib/session.ts';
import { Report } from './Report.tsx';

export default async function Page({ searchParams }: PageProps<'/reports'>) {
  const user = await requireAdmin();
  const { month, thisMonth } = monthParam(await searchParams);
  const rows = (await getMonthReport(month)).map(({ employee, days }) => ({ employee, ...summarize(days) }));
  return <Shell user={user}><Report month={month} thisMonth={thisMonth} rows={rows} /></Shell>;
}
