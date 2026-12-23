import { redirect } from 'next/navigation';
import { beginSignIn, oauthConfig } from '../../../lib/oauth.ts';
import { keepPending } from '../../../lib/session.ts';

export async function GET() {
  const config = oauthConfig();
  if (!config) redirect('/login');
  const { url, pending } = beginSignIn(config);
  await keepPending(pending);
  redirect(url);
}
