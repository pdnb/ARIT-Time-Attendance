import { Shell } from '../../components/Shell.tsx';
import { getUnknownCodes, type Employee } from '../../lib/attendance.ts';
import { citizenKeyReady } from '../../lib/citizenId.ts';
import { q } from '../../lib/db.ts';
import { oauthConfig } from '../../lib/oauth.ts';
import { requireAdmin } from '../../lib/session.ts';
import { Employees } from './Employees.tsx';

export type EmployeeRow = Employee & { staff_code: string | null; citizen_last4: string | null; role: 'admin' | 'employee' | null; closed_from: string | null; must_change: boolean | null };

export default async function Page() {
  const user = await requireAdmin();
  const [rows, unknown] = await Promise.all([
    q<EmployeeRow>(
      `SELECT e.id, e.code, e.name, e.department, e.start_date, e.end_date, e.staff_code, e.citizen_last4, u.role, c.from_date AS closed_from, u.must_change
       FROM employees e LEFT JOIN users u ON u.employee_id = e.id
       LEFT JOIN employee_closures c ON c.employee_id = e.id AND c.to_date IS NULL ORDER BY e.code::numeric`,
    ),
    getUnknownCodes(),
  ]);
  return <Shell user={user}><Employees rows={rows} unknown={unknown} me={user.employee_id} sso={oauthConfig('sso') !== null} thaid={oauthConfig('thaid') !== null} citizenReady={citizenKeyReady()} /></Shell>;
}
