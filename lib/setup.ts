import { readFile } from 'node:fs/promises';
import { q } from './db.ts';
import { hashPassword, temporaryPassword } from './passwords.ts';
import { DEFAULT_RULES } from './rules.ts';

/** Create tables and first data. Returns the first admin's temporary password, or null if an admin exists. */
export async function prepareDatabase(): Promise<string | null> {
  await q(await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  await q("INSERT INTO settings (key, value) VALUES ('rules', $1) ON CONFLICT DO NOTHING", [JSON.stringify(DEFAULT_RULES)]);
  const [{ devices, admins }] = await q<{ devices: number; admins: number }>(
    "SELECT (SELECT count(*) FROM devices)::int AS devices, (SELECT count(*) FROM users WHERE role = 'admin')::int AS admins",
  );
  if (!devices) await q("INSERT INTO devices (name, host, device_no) VALUES ('เครื่องสแกน 1', '10.7.86.9', 4), ('เครื่องสแกน 2', '10.7.86.10', 1)");
  if (admins) return null;
  const password = temporaryPassword();
  await q("INSERT INTO users (username, password_hash, role) VALUES ('admin', $1, 'admin')", [await hashPassword(password)]);
  return password;
}
