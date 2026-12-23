import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { SESSION_HOURS, userOf, type User } from './login.ts';

const COOKIE = 'arit_session';

export const sessionToken = async () => (await cookies()).get(COOKIE)?.value;
export const currentUser = cache(async (): Promise<User | null> => userOf(await sessionToken()));

export async function setSessionCookie(token: string) {
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: process.env.COOKIE_SECURE === 'true', path: '/', maxAge: SESSION_HOURS * 3600 });
}
export const clearSessionCookie = async () => (await cookies()).delete(COOKIE);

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
