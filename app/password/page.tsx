import { redirect } from 'next/navigation';
import { currentUser } from '../../lib/session.ts';
import { PasswordForm } from './PasswordForm.tsx';

export default async function Page() {
  const user = await currentUser();
  if (!user) redirect('/login');
  return <PasswordForm forced={user.must_change} username={user.username} />;
}
