export const arabic = (s: string) => s.replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50));

export const MAX_STAFF_CODE = 64;
/** The one spelling used to store and compare staff codes. Leading zeros count. */
export const staffCode = (s: string) => arabic(s.normalize('NFC')).replace(/[\s\u200b\ufeff]+/g, '');
