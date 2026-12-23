import { redirect } from 'next/navigation';
import { oauthConfig } from '../../lib/oauth.ts';
import { currentUser, loginError } from '../../lib/session.ts';
import { LoginForm } from './LoginForm.tsx';

export default async function Page() {
  if (await currentUser()) redirect('/');
  return <LoginForm sso={oauthConfig()?.startUrl} error={await loginError()} />;
}
