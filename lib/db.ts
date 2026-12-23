import pg from 'pg';

// Dates and wall-clock times stay strings; converting them to Date would apply the server's time zone.
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);
pg.types.setTypeParser(pg.types.builtins.TIMESTAMP, (v) => v);

const store = globalThis as unknown as { aritPool?: pg.Pool };

export function pool(): pg.Pool {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set. Run: npm run setup');
  if (!store.aritPool) {
    store.aritPool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
    store.aritPool.on('error', (e) => console.error('PostgreSQL connection lost:', e.message));
  }
  return store.aritPool;
}

export async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await pool().query(sql, params)).rows as T[];
}

export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
