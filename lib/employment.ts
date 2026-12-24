import { tx } from './db.ts';
import { Problem } from './problem.ts';

/** Turns a person off from `today` on, or back on from `today`. Their account follows, and turning off signs them out everywhere. */
export async function setEmployeeActive(employeeId: number, active: boolean, today: string): Promise<void> {
  await tx(async (db) => {
    const { rowCount } = await db.query('SELECT 1 FROM employees WHERE id = $1 FOR UPDATE', [employeeId]);
    if (!rowCount) throw new Problem('ไม่พบบุคลากรนี้');
    if (active) {
      // Closed and reopened on the same day: as if it never happened.
      await db.query('DELETE FROM employee_closures WHERE employee_id = $1 AND to_date IS NULL AND from_date >= $2', [employeeId, today]);
      await db.query('UPDATE employee_closures SET to_date = $2 WHERE employee_id = $1 AND to_date IS NULL', [employeeId, today]);
    } else {
      await db.query('INSERT INTO employee_closures (employee_id, from_date) VALUES ($1, $2) ON CONFLICT DO NOTHING', [employeeId, today]);
    }
    await db.query('UPDATE users SET active = $2 WHERE employee_id = $1', [employeeId, active]);
    if (active) return;
    await db.query('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE employee_id = $1)', [employeeId]);
    await db.query('DELETE FROM push_subscriptions WHERE user_id IN (SELECT id FROM users WHERE employee_id = $1)', [employeeId]);
  });
}
