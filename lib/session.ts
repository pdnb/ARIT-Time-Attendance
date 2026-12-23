import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import type { Provider } from './oauth.ts';
import { SESSION_HOURS, userOf, type User } from './login.ts';

const COOKIE = 'arit_session';
const PENDING: Record<Provider, string> = { sso: 'arit_sso', thaid: 'arit_thaid' }; // kept while the person is at the sign-in page. One each, so neither can answer for the other
const LOGIN_ERROR = 'arit_login_error';

export const sessionToken = async () => (await cookies()).get(COOKIE)?.value;
export const currentUser = cache(async (): Promise<User | null> => userOf(await sessionToken()));

const options = (path: string, maxAge: number) => ({ httpOnly: true, sameSite: 'lax' as const, secure: process.env.COOKIE_SECURE === 'true', path, maxAge });

export async function setSessionCookie(token: string) {
  (await cookies()).set(COOKIE, token, options('/', SESSION_HOURS * 3600));
}
export const clearSessionCookie = async () => (await cookies()).delete(COOKIE);

export async function keepPending(provider: Provider, value: string) {
  (await cookies()).set(PENDING[provider], value, options('/login', 600));
}
/** Reads the value and removes it, so each one works once. */
export async function takePending(provider: Provider) {
  const jar = await cookies();
  const value = jar.get(PENDING[provider])?.value;
  jar.set(PENDING[provider], '', options('/login', 0));
  return value;
}

/** A cookie rather than the address, because the message can hold a staff code. */
export async function setLoginError(message: string) {
  (await cookies()).set(LOGIN_ERROR, message, options('/login', 30));
}
export const loginError = async () => (await cookies()).get(LOGIN_ERROR)?.value;

/** For pages: anyone signed in whose temporary password has been replaced. */
export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect('/login');
  if (user.must_change) redirect('/password');
  return user;
}

export async function requireAdmin(): Promise<User> {
  const user = await requireUser();
  if (user.role !== 'admin') redirect('/me');
  return user;
}
