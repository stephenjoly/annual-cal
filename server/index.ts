import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createPool } from './db.js';
import { runMigrations } from './migrate.js';
import { PostgresRepository } from './repository.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const config = loadConfig();
const pool = createPool(config.databaseUrl);
try {
  await runMigrations(pool);
  const repo = new PostgresRepository(pool);
  try { await repo.deleteExpiredSessions(new Date()); } catch {
    console.warn('Expired session cleanup failed; continuing startup');
  }
  const app = createApp({ repo, config, staticDir: resolve('dist') });
  const server = serve({ fetch: app.fetch, port: config.port, hostname: '0.0.0.0' }, () => {
    console.log(`Annual Cal listening on port ${config.port}`);
  });
  server.on('error', async () => { console.error('HTTP server failed'); await pool.end(); process.exitCode = 1; });
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    const timer = setTimeout(() => process.exit(1), 10000);
    timer.unref();
    server.close(async () => {
      try { await pool.end(); } finally { clearTimeout(timer); }
    });
    if ('closeIdleConnections' in server) server.closeIdleConnections();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} catch {
  console.error('Server startup failed; verify database connectivity and migrations');
  await pool.end();
  process.exitCode = 1;
}
