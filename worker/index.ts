import { setTimeout as sleep } from 'node:timers/promises';
import { pool } from '../lib/db.ts';
import { dueDevices, syncDevice, type Device } from './sync.ts';

const POLL_MS = 5000;
const LOCK_ID = 681_5005;
const log = (...args: unknown[]) => console.log(new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Bangkok' }), ...args);

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => (stopping = true));

// Two workers would read the same scanner at once, so the second one refuses to start.
const lock = await pool().connect();
lock.on('error', () => {
  log('Lost the database connection; stopping.');
  process.exit(1);
});
const { rows } = await lock.query('SELECT pg_try_advisory_lock($1) AS ok', [LOCK_ID]);
if (!rows[0].ok) {
  log('Another worker is already running.');
  process.exit(1);
}

const running = new Map<number, Promise<void>>();
async function run(device: Device) {
  const result = await syncDevice(device);
  if ('error' in result) log(`${device.name}: ERROR ${result.error}`);
  else log(`${device.name}: ${result.added} new (${result.full ? 'full read' : 'recent only'}, ${result.read} read)`);
}

log('Worker started.');
while (!stopping) {
  try {
    for (const device of await dueDevices()) {
      if (running.has(device.id)) continue;
      running.set(device.id, run(device).catch((e) => log(`${device.name}:`, e.message)).finally(() => running.delete(device.id)));
    }
  } catch (e) {
    log('Database error:', (e as Error).message);
  }
  await sleep(POLL_MS);
}
log('Stopping after current reads finish...');
await Promise.all(running.values());
lock.release();
await pool().end();
