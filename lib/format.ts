import type { Status } from './rules.ts';

const utc = (date: string) => new Date(`${date}T00:00:00Z`);
const dayFormat = new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: '2-digit' });
const weekdayFormat = new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', weekday: 'short' });
const longFormat = new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const monthFormat = new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const momentFormat = new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });

export const shortDate = (d: string) => dayFormat.format(utc(d));
export const weekday = (d: string) => weekdayFormat.format(utc(d));
export const longDate = (d: string) => longFormat.format(utc(d));
export const monthName = (m: string) => monthFormat.format(utc(`${m}-01`));
export const moment = (iso: string) => momentFormat.format(new Date(iso));

/** Keeps the usual grouping of a citizen ID but shows only the last four digits. */
export const maskCitizen = (last4: string) => `x-xxxx-xxxx${last4[0]}-${last4.slice(1, 3)}-${last4[3]}`;

export const STATUS: Record<Status, { label: string; color: string }> = {
  complete: { label: 'ครบ', color: 'green' },
  working: { label: 'กำลังทำงาน', color: 'blue' },
  incomplete: { label: 'ข้อมูลไม่ครบ', color: 'orange' },
  absent: { label: 'ไม่พบการสแกน', color: 'red' },
  noted: { label: 'มีหมายเหตุ', color: 'purple' },
  waiting: { label: 'ยังไม่สแกน', color: 'default' },
  off: { label: 'วันหยุด', color: 'default' },
  future: { label: '-', color: 'default' },
};
