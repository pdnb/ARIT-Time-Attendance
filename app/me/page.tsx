import { redirect } from 'next/navigation';
import { MyMonth } from '../../components/MyMonth.tsx';
import { Shell } from '../../components/Shell.tsx';
import { getAttendance, getDevices, getEmployee, getRules } from '../../lib/attendance.ts';
import { pushConfig } from '../../lib/notices.ts';
import { monthParam } from '../../lib/params.ts';
import { monthRange, thaiNow } from '../../lib/rules.ts';
import { requireUser } from '../../lib/session.ts';

// The person shown always comes from the session, never from the address.
export default async function Page({ searchParams }: PageProps<'/me'>) {
  const user = await requireUser();
  if (!user.employee_id) redirect('/');
  const { month, thisMonth } = monthParam(await searchParams);
  const now = thaiNow();
  const [employee, [row], [current], devices, { workStart, workEnd }] = await Promise.all([
    getEmployee(user.employee_id),
    getAttendance(...monthRange(month), user.employee_id, now),
    getAttendance(now.date, now.date, user.employee_id, now),
    getDevices(),
    getRules(),
  ]);
  // Pass on only the time of the last read: scanner addresses and errors are for admins.
  const enabled = devices.filter((d) => d.enabled);
  const reads = enabled.map((d) => d.last_ok_at);
  const freshness = enabled.length
    ? {
        at: reads.includes(null) ? null : (reads as string[]).reduce((a, b) => (Date.parse(a) < Date.parse(b) ? a : b)),
        stale: enabled.some((d) => Boolean(d.last_error) || d.stale),
      }
    : null;
  return (
    <Shell user={user}>
      <MyMonth
        name={employee?.name ?? user.name}
        days={row?.days ?? []}
        today={current?.days[0] ?? null}
        todayDate={now.date}
        month={month}
        thisMonth={thisMonth}
        firstMonth={employee?.start_date?.slice(0, 7) ?? '2000-01'}
        freshness={freshness}
        work={{ workStart, workEnd, now: now.minutes }}
        pushKey={pushConfig()?.publicKey ?? null}
      />
    </Shell>
  );
}
