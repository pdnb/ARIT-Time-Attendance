import webpush from 'web-push';
import { getAttendance, getRules } from './attendance.ts';
import { q } from './db.ts';
import { shortDate, STATUS } from './format.ts';
import { datesBetween, needsCheck, SAME_VISIT_MINUTES, thaiNow, toMinutes, type Day, type WorkHours } from './rules.ts';

export type Subscription = { endpoint: string; p256dh: string; auth: string };
export type Message = { title: string; body: string };
/** Delivers one message. A failure carries the push service's `statusCode`. */
export type Send = (to: Subscription, message: Message, ttlSeconds: number) => Promise<unknown>;

const TITLE = 'SRU TimeView';
const MINUTE = 60_000;
/** Older scans are not announced, so an outage does not end in a flood. */
const SCAN_MAX_AGE_MS = 30 * MINUTE;
const CHECK_FROM_MINUTES = 9 * 60;
const CHECK_DAYS = 7;
const START_BEFORE_MINUTES = 10;
const END_AFTER_MINUTES = 15;
/** How long after that the evening reminder may still go out, if the worker or a scanner was away. */
const END_WINDOW_MINUTES = 30;
/** Every scanner must have been read this long after work ended. Leaves room for the 5 minutes between reads. */
const END_READ_AFTER_MINUTES = 10;
const SEND_TIMEOUT_MS = 10_000;
const MAX_BROWSERS = 10;

/** The server posts to whatever address a browser gives, so only the browsers' own push services are allowed. */
const PUSH_HOSTS = ['fcm.googleapis.com', '.push.apple.com', '.push.services.mozilla.com', '.notify.windows.com'];

export function isPushEndpoint(value: string): boolean {
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  return PUSH_HOSTS.some((h) => (h.startsWith('.') ? url.hostname.endsWith(h) : url.hostname === h));
}

/** Null, meaning notices are off, unless both keys and a contact address are set. */
export function pushConfig(env: Record<string, string | undefined> = process.env) {
  const publicKey = env.VAPID_PUBLIC_KEY;
  const privateKey = env.VAPID_PRIVATE_KEY;
  // Push services accept only these two kinds of contact.
  const subject = [env.VAPID_SUBJECT, env.APP_URL].find((s) => s && /^(https|mailto):/.test(s));
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}

export function pushSender(vapidDetails: NonNullable<ReturnType<typeof pushConfig>>): Send {
  return (to, message, TTL) =>
    webpush.sendNotification({ endpoint: to.endpoint, keys: { p256dh: to.p256dh, auth: to.auth } }, JSON.stringify(message), { vapidDetails, TTL, timeout: SEND_TIMEOUT_MS });
}

export async function savePushSubscription(userId: number, sub: Subscription) {
  const key = (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9_=-]{10,200}$/.test(v);
  if (typeof sub?.endpoint !== 'string' || sub.endpoint.length > 1000 || !isPushEndpoint(sub.endpoint) || !key(sub.p256dh) || !key(sub.auth)) throw new Error('not a push subscription');
  await q(
    `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth) VALUES ($1, $2, $3, $4)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = $2, p256dh = $3, auth = $4,
       created_at = CASE WHEN push_subscriptions.user_id = $2 THEN push_subscriptions.created_at ELSE now() END`,
    [sub.endpoint, userId, sub.p256dh, sub.auth],
  );
  await q(
    `DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint <> $2 AND endpoint NOT IN
       (SELECT endpoint FROM push_subscriptions WHERE user_id = $1 AND endpoint <> $2 ORDER BY created_at DESC LIMIT $3)`,
    [userId, sub.endpoint, MAX_BROWSERS - 1],
  );
}

export async function removePushSubscription(userId: number, endpoint: string) {
  await q('DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2', [userId, endpoint]);
}

export async function hasPushSubscription(userId: number, endpoint: string) {
  return (await q('SELECT FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2', [userId, endpoint])).length > 0;
}

/**
 * Starts of visits still worth announcing. All values are Thai wall-clock times in milliseconds;
 * `scans` is in order and reaches far enough back to show what came before the oldest one announced.
 */
export function newVisits(scans: number[], sent: number[], now: number, since: number): number[] {
  const same = SAME_VISIT_MINUTES * MINUTE;
  return scans.filter((t, i) => (i === 0 || t - scans[i - 1] >= same) && t >= since && now - t <= SCAN_MAX_AGE_MS && !sent.some((s) => Math.abs(s - t) < same));
}

type Reminder = 'start' | 'end';

/** The reminder due at this minute of the day, and the minute from which it is no longer useful. */
export function reminderAt(hours: WorkHours, minutes: number): { kind: Reminder; until: number } | null {
  const start = toMinutes(hours.workStart);
  const due = toMinutes(hours.workEnd) + END_AFTER_MINUTES;
  if (minutes >= start - START_BEFORE_MINUTES && minutes < start) return { kind: 'start', until: start };
  if (minutes >= due && minutes < due + END_WINDOW_MINUTES) return { kind: 'end', until: due + END_WINDOW_MINUTES };
  return null;
}

/** Before work: nothing scanned yet. After work: scanned today, but not since work ended. */
export function needsReminder(kind: Reminder, day: Day, workEnd: string): boolean {
  if (!day.workday) return false;
  const last = day.out ?? day.in;
  return kind === 'start' ? !last : last !== null && toMinutes(last) < toMinutes(workEnd);
}

/** A Thai wall-clock string or Date as milliseconds that compare with each other, whatever the server's time zone. */
const wallMs = (wall: string) => Date.parse(`${wall.replace(' ', 'T')}Z`);
const toWallMs = (at: Date) => at.getTime() + 7 * 3600_000;
const wallText = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');

type Recipient = { employee_id: number; code: string; since: Date; subscriptions: Subscription[] };

/** Records each key and returns the ones that were not recorded before. Recorded before sending: better missed than repeated. */
async function claim(employeeId: number, kind: 'scan' | 'check' | Reminder, keys: string[]): Promise<string[]> {
  if (!keys.length) return [];
  const rows = await q<{ key: string }>('INSERT INTO notices (employee_id, kind, key) SELECT $1, $2, unnest($3::text[]) ON CONFLICT DO NOTHING RETURNING key', [employeeId, kind, keys]);
  return rows.map((r) => r.key).sort();
}

async function deliver(to: Recipient, body: string, ttlSeconds: number, send: Send, errors: string[]) {
  await Promise.all(
    to.subscriptions.map(async (sub) => {
      try {
        await send(sub, { title: TITLE, body }, ttlSeconds);
      } catch (e) {
        const { statusCode, message } = e as { statusCode?: number; message?: string };
        // The browser turned notices off or was wiped.
        if (statusCode === 404 || statusCode === 410) await q('DELETE FROM push_subscriptions WHERE endpoint = $1', [sub.endpoint]);
        else errors.push(`${new URL(sub.endpoint).hostname}: ${statusCode ?? message}`);
      }
    }),
  );
}

async function announceScans(to: Recipient, now: number, send: Send, errors: string[]) {
  const from = wallText(now - SCAN_MAX_AGE_MS - SAME_VISIT_MINUTES * MINUTE);
  const [scans, sent] = await Promise.all([
    q<{ at: string }>('SELECT s.scanned_at AS at FROM scans s JOIN devices d ON d.id = s.device_id AND d.enabled WHERE s.employee_code = $1 AND s.scanned_at >= $2 ORDER BY 1', [to.code, from]),
    q<{ key: string }>("SELECT key FROM notices WHERE employee_id = $1 AND kind = 'scan' AND key >= $2", [to.employee_id, from]),
  ]);
  const visits = newVisits(scans.map((s) => wallMs(s.at)), sent.map((s) => wallMs(s.key)), now, toWallMs(to.since));
  for (const key of await claim(to.employee_id, 'scan', visits.map(wallText))) await deliver(to, `บันทึกการสแกน ${key.slice(11)} น.`, 3600, send, errors);
}

async function announceMissing(to: Recipient, now: Date, send: Send, errors: string[]) {
  const today = thaiNow(now);
  const day = (back: number) => thaiNow(new Date(now.getTime() - back * 86_400_000)).date;
  const since = thaiNow(to.since).date;
  const dates = datesBetween(day(CHECK_DAYS), day(1)).filter((d) => d >= since);
  if (!dates.length) return;
  const [person] = await getAttendance(dates[0], dates[dates.length - 1], to.employee_id, today);
  const missing = person?.days.filter((d) => needsCheck(d, today.date)) ?? [];
  const fresh = await claim(to.employee_id, 'check', missing.map((d) => d.date));
  if (!fresh.length) return;
  const only = missing.find((d) => d.date === fresh[0])!;
  await deliver(to, fresh.length === 1 ? `${shortDate(only.date)}: ${STATUS[only.status].label}` : `มี ${fresh.length} วันที่ต้องตรวจสอบ`, 86_400, send, errors);
}

/** Whether every scanner in use has been read since then. */
async function allReadSince(at: Date): Promise<boolean> {
  const [{ complete }] = await q<{ complete: boolean | null }>('SELECT bool_and(coalesce(last_ok_at >= $1, false)) AS complete FROM devices WHERE enabled', [at]);
  return complete === true;
}

/** The reminder due now and the employees it is for, or null. */
async function dueReminder(now: Date) {
  const today = thaiNow(now);
  const rules = await getRules();
  const due = reminderAt(rules, today.minutes);
  if (!due) return null;
  const midnight = Date.parse(`${today.date}T00:00:00+07:00`);
  if (due.kind === 'end' && !(await allReadSince(new Date(midnight + (toMinutes(rules.workEnd) + END_READ_AFTER_MINUTES) * MINUTE)))) return null;
  const people = await getAttendance(today.date, today.date, undefined, today);
  return {
    kind: due.kind,
    date: today.date,
    body: due.kind === 'start' ? `เริ่มงาน ${rules.workStart} น. อย่าลืมสแกนเข้า` : `ยังไม่พบการสแกนออกหลังเลิกงาน ${rules.workEnd} น. อย่าลืมสแกนออก`,
    ttlSeconds: (due.until - today.minutes) * 60,
    employeeIds: new Set(people.filter((p) => needsReminder(due.kind, p.days[0], rules.workEnd)).map((p) => p.employee.id)),
  };
}

/** Sends whatever is due. Safe to call often: each event is announced once. */
export async function sendNotices(now: Date, send: Send): Promise<string[]> {
  const errors: string[] = [];
  const today = thaiNow(now);
  const recipients = await q<Recipient>(
    `SELECT e.id AS employee_id, e.code, min(p.created_at) AS since,
       json_agg(json_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth)) AS subscriptions
     FROM push_subscriptions p JOIN users u ON u.id = p.user_id AND u.active JOIN employees e ON e.id = u.employee_id
     WHERE e.end_date IS NULL OR e.end_date >= $1 GROUP BY e.id`,
    [today.date],
  );
  if (!recipients.length) return errors;

  // A day is only called missing once every scanner has been read after it ended.
  const checkDue = today.minutes >= CHECK_FROM_MINUTES && (await allReadSince(new Date(`${today.date}T00:00:00+07:00`)));
  const reminder = await dueReminder(now);

  for (const to of recipients) {
    try {
      await announceScans(to, toWallMs(now), send, errors);
      if (reminder?.employeeIds.has(to.employee_id) && (await claim(to.employee_id, reminder.kind, [reminder.date])).length)
        await deliver(to, reminder.body, reminder.ttlSeconds, send, errors);
      if (checkDue) await announceMissing(to, now, send, errors);
    } catch (e) {
      errors.push(`employee ${to.employee_id}: ${(e as Error).message}`);
    }
  }
  return errors;
}
