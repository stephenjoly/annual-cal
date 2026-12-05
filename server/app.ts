import { Hono } from 'hono';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import type { AppConfig } from './config.js';
import type { Repository } from './repository.js';
export interface AppOptions {
  repo: Repository;
  config: AppConfig;
  registerRoutes?: (app: Hono) => void;
  staticDir?: string;
}
const mimeTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
function isWithin(root: string, file: string) {
  const path = relative(root, file);
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}
export function createApp({ repo, config: _config, registerRoutes, staticDir }: AppOptions) {
  const app = new Hono();
  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  });
  app.get('/api/health', async c => {
    let ok = false;
    try { ok = await repo.healthCheck(); } catch { /* Fail closed on connectivity errors. */ }
    return c.json({ ok }, ok ? 200 : 503);
  });
  registerRoutes?.(app);
  const apiNotFound = (c: import('hono').Context) => c.json({ error: 'Not found' }, 404);
  app.all('/api', apiNotFound);
  app.all('/api/*', apiNotFound);
  if (staticDir) {
    const root = resolve(staticDir);
    app.get('*', async c => {
      let pathname: string;
      try { pathname = decodeURIComponent(new URL(c.req.url).pathname); } catch { return c.text('Bad request', 400); }
      if (pathname.includes('\0') || pathname.includes('\\') || pathname.split('/').some(p => p === '..' || p.startsWith('.'))) return c.text('Not found', 404);
      const candidate = resolve(root, `.${pathname}`);
      if (!isWithin(root, candidate)) return c.text('Not found', 404);
      async function fileResponse(path: string, cache: string): Promise<Response | null> {
        try {
          const [actualRoot, actualFile] = await Promise.all([realpath(root), realpath(path)]);
          if (!isWithin(actualRoot, actualFile) || !(await stat(actualFile)).isFile()) return null;
          const data = await readFile(actualFile);
          return new Response(data, { headers: { 'Content-Type': mimeTypes[extname(actualFile)] || 'application/octet-stream', 'Cache-Control': cache } });
        } catch (error) {
          if (['ENOENT', 'ENOTDIR', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) return null;
          throw error;
        }
      }
      const cache = pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
      const file = await fileResponse(candidate, cache);
      if (file) return file;
      if (pathname.startsWith('/assets/')) return c.text('Not found', 404);
      return await fileResponse(resolve(root, 'index.html'), 'no-cache') ?? c.text('Not found', 404);
    });
  }
  app.onError((_error, c) => c.json({ error: 'Internal server error' }, 500));
  return app;
}
