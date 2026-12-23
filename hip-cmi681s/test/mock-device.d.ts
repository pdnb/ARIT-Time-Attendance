import type { Socket } from 'node:net';
type Rec = { id: number; flag?: number; y?: number; mo?: number; d?: number; h?: number; mi?: number; s?: number };
export function encodeRecord(r: Rec): Buffer;
export function encodeRecord32(r: Rec): Buffer;
export function mockDevice(
  t: { after(fn: () => void): void },
  options?: { records?: Buffer[]; names?: Record<number, Buffer>; count?: number; chunk?: number; deviceId?: number; echo?: boolean; reply?: (request: Buffer, normal: Buffer, socket: Socket) => Buffer | null | undefined },
): Promise<{ host: string; port: number; requests: string[] }>;
