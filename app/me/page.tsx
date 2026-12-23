import { redirect } from 'next/navigation';
import { PersonMonth } from '../../components/PersonMonth.tsx';
import { Shell } from '../../components/Shell.tsx';
import { getAttendance, getEmployee } from '../../lib/attendance.ts';
import { monthParam } from '../../lib/params.ts';
import { monthRange } from '../../lib/rules.ts';
import { requireUser } from '../../lib/session.ts';

// The person shown always comes from the session, never from the address.
export default async function Page({ searchParams }: PageProps<'/me'>) {
  const user = await requireUser();
  if (!user.employee_id) redirect('/');
  const { month, thisMonth } = monthParam(await searchParams);
  const employee = (await getEmployee(user.employee_id))!;
  const [row] = await getAttendance(...monthRange(month), employee.id);
  return <Shell user={user}><PersonMonth employee={employee} days={row?.days ?? []} month={month} thisMonth={thisMonth} /></Shell>;
}
