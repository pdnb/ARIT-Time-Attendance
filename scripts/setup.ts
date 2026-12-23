import { randomBytes } from 'node:crypto';
import { appendFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import pg from 'pg';
import { citizenKeyReady } from '../lib/citizenId.ts';
import { pool, q } from '../lib/db.ts';
import { prepareDatabase } from '../lib/setup.ts';

const NAME = 'arit_attendance';

async function askHidden(prompt: string): Promise<string> {
  process.stdout.write(prompt);
  const rl = createInterface({ input: process.stdin, output: new Writable({ write: (_c, _e, done) => done() }), terminal: true });
  const answer = await rl.question('');
  rl.close();
  process.stdout.write('\n');
  return answer;
}

if (!process.env.DATABASE_URL) {
  const { PGHOST: host = '127.0.0.1', PGPORT: port = '5432', PGUSER: user = 'postgres' } = process.env;
  const password = await askHidden(`รหัสผ่าน PostgreSQL ของผู้ใช้ ${user} ที่ ${host}:${port} (ใช้ครั้งเดียว ไม่บันทึก): `);
  const admin = new pg.Client({ host, port: Number(port), user, password, database: 'postgres' });
  await admin.connect();
  const { rows } = await admin.query('SELECT EXISTS (SELECT FROM pg_roles WHERE rolname = $1) AS role, EXISTS (SELECT FROM pg_database WHERE datname = $1) AS db', [NAME]);
  if (rows[0].role || rows[0].db) {
    await admin.end();
    console.error(`มีผู้ใช้หรือฐานข้อมูลชื่อ ${NAME} อยู่แล้ว จึงไม่แก้ไข ให้ใส่ DATABASE_URL ใน .env แล้วรันใหม่`);
    process.exit(1);
  }
  const own = randomBytes(24).toString('hex');
  await admin.query(`CREATE ROLE ${NAME} LOGIN PASSWORD '${own}'`);
  await admin.query(`CREATE DATABASE ${NAME} OWNER ${NAME} ENCODING 'UTF8' TEMPLATE template0`);
  await admin.end();
  process.env.DATABASE_URL = `postgres://${NAME}:${own}@${host}:${port}/${NAME}`;
  await appendFile('.env', `DATABASE_URL=${process.env.DATABASE_URL}\n`);
  console.log(`สร้างฐานข้อมูล ${NAME} และบันทึกการเชื่อมต่อไว้ใน .env แล้ว`);
}

const password = await prepareDatabase();
console.log('ฐานข้อมูลพร้อมใช้งาน');
if (password) console.log(`\nบัญชีผู้ดูแล\n  ชื่อผู้ใช้: admin\n  รหัสผ่านชั่วคราว: ${password}\nรหัสนี้แสดงครั้งเดียว และต้องเปลี่ยนเมื่อเข้าครั้งแรก`);

if (!citizenKeyReady()) {
  const [{ used }] = await q<{ used: boolean }>('SELECT EXISTS (SELECT FROM employees WHERE citizen_hash IS NOT NULL) AS used');
  if (used) {
    // A new key would match none of the stored citizen IDs.
    console.error('\nฐานข้อมูลมีเลขบัตรประชาชนแล้ว แต่ไม่มี CITIZEN_ID_KEY ที่ใช้ได้ใน .env ให้นำกุญแจเดิมจากที่สำรองไว้กลับมาใส่');
    process.exitCode = 1;
  } else {
    await appendFile('.env', `\nCITIZEN_ID_KEY=${randomBytes(32).toString('hex')}\n`);
    console.log('\nสร้าง CITIZEN_ID_KEY สำหรับเลขบัตรประชาชนไว้ใน .env แล้ว ให้สำรองไว้แยกจากฐานข้อมูล ถ้าหายต้องใส่เลขบัตรใหม่ทุกคน');
  }
}
await pool().end();
