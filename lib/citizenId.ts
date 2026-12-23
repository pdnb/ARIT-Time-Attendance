import { createHmac } from 'node:crypto';
import { Problem } from './problem.ts';
import { arabic } from './staffCode.ts';

/** The digits alone, however they were typed. Not checked yet. */
export const citizenId = (s: string) => arabic(s.normalize('NFC')).replace(/[\s\u200b\ufeff\-‐-―]+/g, '');

/** 13 digits, the last one worked out from the others. */
export function isCitizenId(id: string): boolean {
  if (!/^\d{13}$/.test(id)) return false;
  const sum = [...id.slice(0, 12)].reduce((total, d, i) => total + Number(d) * (13 - i), 0);
  return (11 - (sum % 11)) % 10 === Number(id[12]);
}

export const goodCitizenKey = (key: string | undefined) => (key?.trim().length ?? 0) >= 32;
export const citizenKeyReady = () => goodCitizenKey(process.env.CITIZEN_ID_KEY);

/** What is stored and compared instead of the number. There are few enough numbers to try them all, so it needs a secret key. */
export function citizenHash(id: string): string {
  if (!citizenKeyReady()) throw new Problem('ยังบันทึกเลขบัตรประชาชนไม่ได้ ไม่มี CITIZEN_ID_KEY ใน .env ให้รัน npm run setup แล้วเปิดเว็บใหม่');
  return createHmac('sha256', process.env.CITIZEN_ID_KEY!.trim()).update(id).digest('hex');
}
