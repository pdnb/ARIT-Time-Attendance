import { HipDevice, type HipRecord } from '../hip-cmi681s/index.js';
import { q, tx } from '../lib/db.ts';

export const SYNC_EVERY_MS = 5 * 60_000;
/** Re-read this many already stored records, in case one was added while the last read was running. */
const OVERLAP = 100;
const FULL_READ_MAX_AGE_MS = 48 * 3600_000;

export type Device = {
  id: number;
  name: string;
  host: string;
  port: number;
  device_no: number;
  sync_requested: boolean;
  last_count: number;
  last_attempt_at: Date | null;
  last_full_at: Date | null;
};

const thaiTime = (d: Date) => new Date(d.getTime() + 7 * 3600_000);

/** A full read happens once a night, or whenever the last one is too old (the computer was off). */
export function needsFullRead(lastFull: Date | null, now: Date): boolean {
  if (!lastFull || now.getTime() - lastFull.getTime() > FULL_READ_MAX_AGE_MS) return true;
  const local = thaiTime(now);
  return local.getUTCHours() < 5 && thaiTime(lastFull).toISOString().slice(0, 10) < local.toISOString().slice(0, 10);
}

export async function dueDevices(now = new Date()): Promise<Device[]> {
  return q<Device>(
    `SELECT * FROM devices WHERE enabled AND (sync_requested OR last_attempt_at IS NULL OR last_attempt_at <= $1) ORDER BY id`,
    [new Date(now.getTime() - SYNC_EVERY_MS)],
  );
}

/** Read one scanner into the database. Nothing is stored unless the whole read succeeds. */
export async function syncDevice(device: Device, now = new Date()): Promise<{ added: number; read: number; full: boolean } | { error: string }> {
  await q('UPDATE devices SET last_attempt_at = $2, sync_requested = false WHERE id = $1', [device.id, now]);
  let hip: HipDevice | undefined;
  try {
    hip = await HipDevice.connect({ host: device.host, port: device.port, deviceId: device.device_no });
    const count = await hip.getRecordCount();
    // Fewer records than before means the scanner was cleared, so positions no longer match.
    const full = needsFullRead(device.last_full_at, now) || count < device.last_count;
    let records: HipRecord[] = [];
    if (full) records = await hip.getRecords();
    else if (count > device.last_count) records = await hip.getRecords({ skip: Math.max(0, device.last_count - OVERLAP) });

    const added = await tx(async (db) => {
      const { rowCount } = await db.query(
        `INSERT INTO scans (device_id, employee_code, scanned_at, raw)
         SELECT $1, * FROM unnest($2::text[], $3::timestamp[], $4::text[]) ON CONFLICT DO NOTHING`,
        [device.id, records.map((r) => r.employeeId), records.map((r) => r.localTime), records.map((r) => r.raw)],
      );
      await db.query(
        `UPDATE devices SET last_count = $2, last_ok_at = now(), last_error = NULL,
           last_full_at = CASE WHEN $3 THEN now() ELSE last_full_at END WHERE id = $1`,
        [device.id, count, full],
      );
      return rowCount ?? 0;
    });
    return { added, read: records.length, full };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await q('UPDATE devices SET last_error = $2 WHERE id = $1', [device.id, error]);
    return { error };
  } finally {
    hip?.close();
  }
}
