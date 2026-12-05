import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createPool } from './db.js';
import { runMigrations } from './migrate.js';
import { PostgresRepository } from './repository.js';
import { formatStartupError, retryStartup, startCleanupTimer } from './startup.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const config = loadConfig();
const pool = createPool(config.databaseUrl);
try {
  await retryStartup(() => runMigrations(pool), {
    onRetry: (attempt, error, delayMs) => console.warn(`Migration attempt ${attempt} failed; retrying in ${delayMs}ms:`, formatStartupError(error)),
  });
  const repo = new PostgresRepository(pool);
  const app = createApp({ repo, config, staticDir: resolve('dist') });
  const server = serve({ fetch: app.fetch, port: config.port, hostname: '0.0.0.0' }, () => {
    console.log(`Annual Cal listening on port ${config.port}`);
  });
  const stopCleanup = startCleanupTimer(repo, {
    onError: error => console.warn('Expired token cleanup failed:', formatStartupError(error)),
  });
  server.on('error', async () => { stopCleanup(); console.error('HTTP server failed'); await pool.end(); process.exitCode = 1; });
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    stopCleanup();
    const timer = setTimeout(() => process.exit(1), 10000);
    timer.unref();
    server.close(async () => {
      try { await pool.end(); } finally { clearTimeout(timer); }
    });
    if ('closeIdleConnections' in server) server.closeIdleConnections();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} catch (error) {
  console.error('Server startup failed:', formatStartupError(error));
  await pool.end();
  process.exitCode = 1;
}
