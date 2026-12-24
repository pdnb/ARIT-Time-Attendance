import { createHash, randomBytes } from 'node:crypto';
import { q, tx } from './db.ts';
import { ssoEnabled } from './oauth.ts';
import { hashPassword, verifyPassword } from './passwords.ts';

export type User = { id: number; username: string; role: 'admin' | 'employee'; employee_id: number | null; must_change: boolean; can_use_password: boolean; name: string };
export const SESSION_HOURS = 12;
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;

const digest = (token: string) => createHash('sha256').update(token).digest('hex');
let decoy: Promise<string> | undefined;

/** Returns a session token, or null with no hint about which part was wrong. Only admins have passwords while the university or ThaID sign-in is on. */
export async function login(username: string, password: string): Promise<string | null> {
  // Count the attempt before checking it, so parallel guesses cannot slip past the limit.
  const [user] = await q<{ id: number; password_hash: string }>(
    `UPDATE users SET failed_logins = CASE WHEN locked_until <= now() THEN 1 ELSE failed_logins + 1 END,
       locked_until = CASE WHEN (CASE WHEN locked_until <= now() THEN 1 ELSE failed_logins + 1 END) >= $2 THEN now() + make_interval(mins => $3) END
     WHERE username = $1 AND active AND password_hash IS NOT NULL AND (role = 'admin' OR NOT $4) AND (locked_until IS NULL OR locked_until <= now()) RETURNING id, password_hash`,
    [username, MAX_FAILURES, LOCK_MINUTES, ssoEnabled()],
  );
  const ok = await verifyPassword(password, user?.password_hash ?? (await (decoy ??= hashPassword('decoy'))));
  if (!user || !ok) return null;
  await q('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1', [user.id]);
  return createSession(user.id);
}

/** Signs in the employee with this staff code or citizen ID hash, creating their account the first time. */
export async function ssoLogin(value: string, by: 'staff_code' | 'citizen_hash' = 'staff_code'): Promise<{ token: string } | { error: 'unknown' | 'closed' }> {
  const find = async () =>
    (await q<{ id: number; code: string; user_id: number | null; active: boolean | null; ended: boolean | null; closed: boolean }>(
      `SELECT e.id, e.code, u.id AS user_id, u.active, e.end_date < (now() AT TIME ZONE 'Asia/Bangkok')::date AS ended,
         EXISTS (SELECT FROM employee_closures c WHERE c.employee_id = e.id AND c.to_date IS NULL) AS closed
       FROM employees e LEFT JOIN users u ON u.employee_id = e.id WHERE e.${by} = $1`,
      [value],
    ))[0];
  let person = await find();
  if (!person) return { error: 'unknown' };
  if (person.closed) return { error: 'closed' };
  if (!person.user_id) {
    if (person.ended) return { error: 'closed' };
    // Two first sign-ins at once: one inserts, both then find the same account.
    await q("INSERT INTO users (username, role, employee_id, must_change) VALUES ($1, 'employee', $2, false) ON CONFLICT DO NOTHING", [person.code, person.id]);
    person = await find();
    if (!person?.user_id) throw new Error('could not create the account');
  }
  return person.active && !person.closed ? { token: await createSession(person.user_id!) } : { error: 'closed' };
}

export async function createSession(userId: number): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await q('DELETE FROM sessions WHERE expires_at < now()');
  await q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(hours => $3))', [digest(token), userId, SESSION_HOURS]);
  return token;
}

export async function userOf(token: string | undefined): Promise<User | null> {
  if (!token) return null;
  const [user] = await q<User>(
    `SELECT u.id, u.username, u.role, u.employee_id, coalesce(e.name, u.username) AS name,
       u.must_change AND (u.role = 'admin' OR NOT $2) AS must_change,
       u.password_hash IS NOT NULL AND (u.role = 'admin' OR NOT $2) AS can_use_password
     FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN employees e ON e.id = u.employee_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`,
    [digest(token), ssoEnabled()],
  );
  return user ?? null;
}

export async function endSession(token: string | undefined) {
  if (token) await q('DELETE FROM sessions WHERE token_hash = $1', [digest(token)]);
}

/** Sets the password, signs the user out everywhere and stops their notices. */
export async function setPassword(userId: number, password: string, mustChange: boolean) {
  const hash = await hashPassword(password);
  await tx(async (db) => {
    await db.query('UPDATE users SET password_hash = $2, must_change = $3, failed_logins = 0, locked_until = NULL WHERE id = $1', [userId, hash, mustChange]);
    await db.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
    await db.query('DELETE FROM push_subscriptions WHERE user_id = $1', [userId]);
  });
}
