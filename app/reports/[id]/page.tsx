import { notFound } from 'next/navigation';
import { PersonMonth } from '../../../components/PersonMonth.tsx';
import { Shell } from '../../../components/Shell.tsx';
import { getAttendance, getEmployee, getRules } from '../../../lib/attendance.ts';
import { monthParam } from '../../../lib/params.ts';
import { monthRange, thaiNow } from '../../../lib/rules.ts';
import { requireAdmin } from '../../../lib/session.ts';

export default async function Page({ params, searchParams }: PageProps<'/reports/[id]'>) {
  const user = await requireAdmin();
  const { id } = await params;
  const employee = /^\d{1,9}$/.test(id) ? await getEmployee(Number(id)) : null;
  if (!employee) notFound();
  const { month, thisMonth } = monthParam(await searchParams);
  const now = thaiNow();
  const [[row], { workStart, workEnd }] = await Promise.all([getAttendance(...monthRange(month), employee.id, now), getRules()]);
  return <Shell user={user}><PersonMonth employee={employee} days={row?.days ?? []} month={month} thisMonth={thisMonth} work={{ workStart, workEnd, now: now.minutes }} /></Shell>;
}
