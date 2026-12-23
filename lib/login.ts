import { createHash, randomBytes } from 'node:crypto';
import { q, tx } from './db.ts';
import { hashPassword, verifyPassword } from './passwords.ts';

export type User = { id: number; username: string; role: 'admin' | 'employee'; employee_id: number | null; must_change: boolean; name: string };
export const SESSION_HOURS = 12;
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;

const digest = (token: string) => createHash('sha256').update(token).digest('hex');
let decoy: Promise<string> | undefined;

/** Returns a session token, or null with no hint about which part was wrong. */
export async function login(username: string, password: string): Promise<string | null> {
  // Count the attempt before checking it, so parallel guesses cannot slip past the limit.
  const [user] = await q<{ id: number; password_hash: string }>(
    `UPDATE users SET failed_logins = CASE WHEN locked_until <= now() THEN 1 ELSE failed_logins + 1 END,
       locked_until = CASE WHEN (CASE WHEN locked_until <= now() THEN 1 ELSE failed_logins + 1 END) >= $2 THEN now() + make_interval(mins => $3) END
     WHERE username = $1 AND active AND (locked_until IS NULL OR locked_until <= now()) RETURNING id, password_hash`,
    [username, MAX_FAILURES, LOCK_MINUTES],
  );
  const ok = await verifyPassword(password, user?.password_hash ?? (await (decoy ??= hashPassword('decoy'))));
  if (!user || !ok) return null;
  await q('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1', [user.id]);
  return createSession(user.id);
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
    `SELECT u.id, u.username, u.role, u.employee_id, u.must_change, coalesce(e.name, u.username) AS name
     FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN employees e ON e.id = u.employee_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`,
    [digest(token)],
  );
  return user ?? null;
}

export async function endSession(token: string | undefined) {
  if (token) await q('DELETE FROM sessions WHERE token_hash = $1', [digest(token)]);
}

/** Sets the password and signs the user out everywhere. */
export async function setPassword(userId: number, password: string, mustChange: boolean) {
  const hash = await hashPassword(password);
  await tx(async (db) => {
    await db.query('UPDATE users SET password_hash = $2, must_change = $3, failed_logins = 0, locked_until = NULL WHERE id = $1', [userId, hash, mustChange]);
    await db.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
  });
}
