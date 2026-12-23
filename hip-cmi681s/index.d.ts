export type HipErrorCode = 'CONNECT' | 'TIMEOUT' | 'CLOSED' | 'PROTOCOL' | 'DEVICE_ID' | 'COUNT_LIMIT';
export class HipError extends Error {
  code: HipErrorCode;
}
export interface HipRecord {
  /** Digits as stored on the terminal. */
  employeeId: string;
  /** Terminal wall-clock time, YYYY-MM-DDTHH:mm:ss. */
  localTime: string;
  date: Date;
  /** Two bits of unconfirmed meaning (0, 1 and 2 seen). Not in/out as far as we can tell. */
  flag: number;
  /** The original record bytes as hex. */
  raw: string;
}
export interface ConnectOptions {
  host: string;
  /** Default 5005. */
  port?: number;
  /** Device ID set on the terminal, 1-255. Default 1. */
  deviceId?: number;
  /** Per request. Default 5000. */
  timeoutMs?: number;
  /** Terminal time zone. Default 420 (Thailand). */
  utcOffsetMinutes?: number;
  trace?: (direction: '<' | '>', hex: string) => void;
}
export class HipDevice {
  private constructor();
  static connect(options: ConnectOptions): Promise<HipDevice>;
  ping(): Promise<void>;
  getRecordCount(): Promise<number>;
  getName(employeeId: string | number): Promise<string | null>;
  /** `skip` leaves out that many of the oldest stored records; they are still downloaded. */
  records(options?: { skip?: number }): AsyncGenerator<HipRecord, void, void>;
  getRecords(options?: { skip?: number }): Promise<HipRecord[]>;
  close(): void;
  [Symbol.asyncDispose](): Promise<void>;
}
export function parseRecord(buf: Buffer, utcOffsetMinutes?: number): HipRecord;
