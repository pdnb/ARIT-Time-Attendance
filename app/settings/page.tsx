import { Shell } from '../../components/Shell.tsx';
import { getDevices, getRules } from '../../lib/attendance.ts';
import { q } from '../../lib/db.ts';
import { requireAdmin } from '../../lib/session.ts';
import { Settings } from './Settings.tsx';

export default async function Page() {
  const user = await requireAdmin();
  const [rules, devices, holidays] = await Promise.all([getRules(), getDevices(), q<{ date: string; name: string }>('SELECT date, name FROM holidays ORDER BY date DESC')]);
  return <Shell user={user}><Settings rules={rules} devices={devices} holidays={holidays} /></Shell>;
}
