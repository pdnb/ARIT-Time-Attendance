import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeDay, dayBar, DEFAULT_RULES, isDate, monthRange, needsCheck, shiftMonth, summarize, thaiNow } from '../lib/rules.ts';

const later = { date: '2026-12-31', minutes: 0 };
const day = (first?: string, last = first, extra = {}) =>
  computeDay({ date: '2026-12-22', scans: first ? { first, last: last!, count: first === last ? 1 : 2 } : undefined, rules: DEFAULT_RULES, now: later, ...extra });

test('first scan is in, last scan is out', () => {
  assert.deepEqual(day('08:10', '16:45'), { date: '2026-12-22', in: '08:10', out: '16:45', status: 'complete', late: 0, early: 0, scans: 2, workday: true, holiday: null, note: null, adjusted: null });
});
test('late and early, with the start minute itself on time', () => {
  assert.equal(day('08:30', '16:30').late, 0);
  assert.equal(day('08:31', '16:30').late, 1);
  assert.equal(day('08:30', '16:29').early, 1);
  assert.equal(day('08:40', '16:30', { rules: { ...DEFAULT_RULES, graceMinutes: 10 } }).late, 0);
  assert.equal(day('08:41', '16:30', { rules: { ...DEFAULT_RULES, graceMinutes: 10 } }).late, 11);
});
test('a double tap is one visit', () => {
  const d = day('08:10', '08:12');
  assert.deepEqual([d.in, d.out, d.status], ['08:10', null, 'incomplete']);
});
test('a single afternoon scan counts as leaving', () => {
  const d = day('16:40');
  assert.deepEqual([d.in, d.out, d.status, d.late], [null, '16:40', 'incomplete', 0]);
});
test('no scans: absent, waiting, future or off', () => {
  const at = (date: string, now: { date: string; minutes: number }, holiday?: string) => computeDay({ date, rules: DEFAULT_RULES, now, holiday }).status;
  assert.equal(at('2026-12-22', later), 'absent');
  assert.equal(at('2026-12-22', { date: '2026-12-22', minutes: 600 }), 'waiting');
  assert.equal(at('2026-12-22', { date: '2026-12-22', minutes: 990 }), 'absent');
  assert.equal(at('2026-12-22', { date: '2026-12-21', minutes: 600 }), 'future');
  assert.equal(at('2026-12-20', later), 'off');
  assert.equal(at('2026-12-22', later, 'วันหยุด'), 'off');
});
test('leaving is not judged early while the day is still running', () => {
  const d = day('08:00', '12:00', { now: { date: '2026-12-22', minutes: 780 } });
  assert.deepEqual([d.status, d.early], ['working', 0]);
});
test('off-day work is never late', () => {
  const d = computeDay({ date: '2026-12-20', scans: { first: '10:00', last: '12:00', count: 2 }, rules: DEFAULT_RULES, now: later });
  assert.deepEqual([d.status, d.late, d.early], ['complete', 0, 0]);
});
test('adjustments fill in or replace times; a note alone excuses the day', () => {
  assert.deepEqual([day('08:10', '08:10', { adjustment: { in: null, out: '16:30', note: 'ลืมสแกน' } })].map((d) => [d.in, d.out, d.status, d.adjusted])[0], ['08:10', '16:30', 'complete', { in: null, out: '16:30' }]);
  assert.equal(day(undefined, undefined, { adjustment: { in: null, out: null, note: 'ลาป่วย' } }).status, 'noted');
});
test('summary counts', () => {
  const s = summarize([day('08:40', '16:30'), day('08:00'), day(), day(undefined, undefined, { adjustment: { in: null, out: null, note: 'ลา' } }), computeDay({ date: '2026-12-20', scans: { first: '10:00', last: '12:00', count: 2 }, rules: DEFAULT_RULES, now: later })]);
  assert.deepEqual(s, { workdays: 4, present: 2, late: 1, lateMinutes: 10, early: 0, incomplete: 1, absent: 1, noted: 1, offdayWork: 1 });
});
test('Thai date helpers', () => {
  assert.deepEqual(thaiNow(new Date('2026-12-22T17:30:00Z')), { date: '2026-12-23', minutes: 30 });
  assert.deepEqual(monthRange('2028-02'), ['2028-02-01', '2028-02-29']);
  assert.equal(isDate('2026-02-30'), false);
});
test('only past days with missing times need checking, never today', () => {
  const [absent, incomplete] = [day(), day('08:00')];
  assert.equal(needsCheck(absent, '2026-12-23'), true);
  assert.equal(needsCheck(incomplete, '2026-12-23'), true);
  assert.equal(needsCheck(incomplete, '2026-12-22'), false);
  assert.equal(needsCheck(day('08:40', '16:30'), '2026-12-23'), false);
  assert.equal(needsCheck(day(undefined, undefined, { adjustment: { in: null, out: null, note: 'ลา' } }), '2026-12-23'), false);
});
test('stepping months crosses the year', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-05', -1), '2026-04');
});

// The default axis runs 06:30-18:30, 720 minutes.
const at = (t: string) => ((Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) - 390) / 720) * 100;
test('day bar: a full day has no gaps', () => {
  assert.deepEqual(dayBar(day('08:10', '16:45'), DEFAULT_RULES), { start: at('08:30'), end: at('16:30'), present: [at('08:10'), at('16:45')], mark: null, gaps: [] });
});
test('day bar: gaps show late arrival and early leaving', () => {
  const bar = dayBar(day('09:00', '16:00'), DEFAULT_RULES)!;
  assert.deepEqual(bar.gaps, [[at('08:30'), at('09:00')], [at('16:00'), at('16:30')]]);
});
test('day bar: a single scan is a mark, not a span', () => {
  const bar = dayBar(day('09:00'), DEFAULT_RULES)!;
  assert.deepEqual([bar.present, bar.mark, bar.gaps], [null, at('09:00'), [[at('08:30'), at('09:00')]]]);
  assert.equal(dayBar(day('16:40'), DEFAULT_RULES)!.mark, at('16:40'));
});
test('day bar: a day in progress runs to now, not to the last scan', () => {
  const d = day('08:10', '12:00', { now: { date: '2026-12-22', minutes: 14 * 60 } });
  assert.equal(d.status, 'working');
  assert.deepEqual(dayBar(d, DEFAULT_RULES, 14 * 60)!.present, [at('08:10'), at('14:00')]);
});
test('day bar: work on a day off has no gaps, and no times means no bar', () => {
  assert.deepEqual(dayBar(day('10:00', '12:00', { holiday: 'หยุด' }), DEFAULT_RULES)!.gaps, []);
  assert.equal(dayBar(day(), DEFAULT_RULES), null);
  assert.equal(dayBar(day(undefined, undefined, { adjustment: { in: null, out: null, note: 'ลา' } }), DEFAULT_RULES), null);
});
test('day bar: times outside the axis stop at its edges', () => {
  assert.deepEqual(dayBar(day('05:00', '21:00'), DEFAULT_RULES)!.present, [0, 100]);
  assert.deepEqual(dayBar(day('17:00', '21:00'), DEFAULT_RULES)!.gaps, [[at('08:30'), at('16:30')]]);
});
