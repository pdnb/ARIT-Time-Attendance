import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPushEndpoint, needsReminder, newVisits, pushConfig, reminderAt } from '../lib/notices.ts';
import { computeDay, DEFAULT_RULES, toMinutes } from '../lib/rules.ts';

const at = (time: string, date = '2026-12-22') => Date.parse(`${date}T${time}:00Z`);
const visits = (times: string[], now: string, sent: string[] = [], since = '00:00') =>
  newVisits(times.map((t) => at(t)), sent.map((t) => at(t)), at(now), at(since)).map((t) => new Date(t).toISOString().slice(11, 16));

test('scans under 10 minutes apart are one visit', () => {
  assert.deepEqual(visits(['08:24', '08:25', '08:33'], '08:35'), ['08:24']);
  assert.deepEqual(visits(['08:24', '08:40'], '08:45'), ['08:24', '08:40']);
});

test('a double tap just after the 30 minute window opens is not a new visit', () => {
  assert.deepEqual(visits(['08:00', '08:05'], '08:32'), []);
});

test('old scans and scans before the person turned notices on are left alone', () => {
  assert.deepEqual(visits(['08:00'], '08:31'), []);
  assert.deepEqual(visits(['08:00'], '08:30'), ['08:00']);
  assert.deepEqual(visits(['08:24'], '08:30', [], '08:26'), []);
});

test('a visit already announced stays announced when the other scanner arrives later', () => {
  assert.deepEqual(visits(['08:20', '08:24'], '08:30', ['08:24']), []);
  assert.deepEqual(visits(['08:24'], '08:30', ['08:24']), []);
});

test('a scan just before midnight is still announced just after it', () => {
  assert.equal(newVisits([at('23:58')], [], at('00:03', '2026-12-23'), 0).length, 1);
});

test('only the browsers’ own push services are accepted', () => {
  for (const url of [
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://web.push.apple.com/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://wns2-pn1p.notify.windows.com/w/?token=abc',
  ]) assert.equal(isPushEndpoint(url), true, url);
  for (const url of [
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://10.7.86.9/x',
    'https://localhost/x',
    'https://fcm.googleapis.com.evil.example/x',
    'https://evilpush.apple.com/x',
    'https://fcm.googleapis.com:8443/x',
    'https://user@fcm.googleapis.com/x',
    'not a url',
    '',
  ]) assert.equal(isPushEndpoint(url), false, url);
});

test('push is off until both keys and a contact are set', () => {
  const keys = { VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv' };
  assert.equal(pushConfig({}), null);
  assert.equal(pushConfig(keys), null);
  assert.equal(pushConfig({ ...keys, APP_URL: 'http://localhost:3100' }), null);
  assert.deepEqual(pushConfig({ ...keys, APP_URL: 'https://timeview.example' }), { publicKey: 'pub', privateKey: 'priv', subject: 'https://timeview.example' });
  assert.equal(pushConfig({ ...keys, VAPID_SUBJECT: 'mailto:admin@example.com' })?.subject, 'mailto:admin@example.com');
});

test('reminders are due from 10 minutes before work until it starts, and from 15 minutes after it ends', () => {
  const kind = (time: string, rules = DEFAULT_RULES) => reminderAt(rules, toMinutes(time))?.kind;
  assert.deepEqual(['08:19', '08:20', '08:29', '08:30'].map((t) => kind(t)), [undefined, 'start', 'start', undefined]);
  assert.deepEqual(['16:44', '16:45', '17:14', '17:15'].map((t) => kind(t)), [undefined, 'end', 'end', undefined]);
  const later = { ...DEFAULT_RULES, workStart: '09:00', workEnd: '17:00' };
  assert.deepEqual(['08:20', '08:50', '16:45', '17:15'].map((t) => kind(t, later)), [undefined, 'start', undefined, 'end']);
  assert.equal(reminderAt(DEFAULT_RULES, toMinutes('08:20'))?.until, toMinutes('08:30'));
  assert.equal(reminderAt(DEFAULT_RULES, toMinutes('16:45'))?.until, toMinutes('17:15'));
});

test('only people who have not scanned are reminded, and only on workdays', () => {
  const needs = (kind: 'start' | 'end', times?: [first: string, last: string], date = '2026-12-22', holiday?: string) => {
    const scans = times && { first: times[0], last: times[1], count: 2 };
    return needsReminder(kind, computeDay({ date, scans, holiday, rules: DEFAULT_RULES, now: { date, minutes: toMinutes(kind === 'start' ? '08:20' : '16:45') } }), '16:30');
  };
  assert.equal(needs('start'), true);
  assert.equal(needs('start', ['08:05', '08:05']), false);
  assert.equal(needs('start', undefined, '2026-12-26'), false); // Saturday
  assert.equal(needs('start', undefined, '2026-12-22', 'วันหยุด'), false);

  assert.equal(needs('end'), false); // not at work
  assert.equal(needs('end', ['08:05', '08:05']), true);
  assert.equal(needs('end', ['08:05', '13:00']), true); // back from lunch
  assert.equal(needs('end', ['08:05', '16:30']), false);
  assert.equal(needs('end', ['16:32', '16:32']), false); // forgot to scan in
  assert.equal(needs('end', ['08:05', '08:05'], '2026-12-26'), false);
});
