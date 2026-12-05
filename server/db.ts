import pg from 'pg';
export function createPool(databaseUrl: string): pg.Pool {
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 10,
    connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000, statement_timeout: 15000 });
  pool.on('error', () => console.error('Unexpected idle PostgreSQL connection error'));
  return pool;
}
