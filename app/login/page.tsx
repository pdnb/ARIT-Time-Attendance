import { redirect } from 'next/navigation';
import { currentUser } from '../../lib/session.ts';
import { LoginForm } from './LoginForm.tsx';

export default async function Page() {
  if (await currentUser()) redirect('/');
  return <LoginForm />;
}
