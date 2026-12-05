import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { InMemoryRepository } from './repository.js';
const config = loadConfig({ SESSION_SECRET: 'test-only' });
const folders: string[] = [];
afterEach(async () => { await Promise.all(folders.splice(0).map(p => rm(p, { recursive: true, force: true }))); });
describe('server shell', () => {
  it('returns health status with security headers', async () => {
    const repo = new InMemoryRepository(); const app = createApp({ repo, config });
    const response = await app.request('/api/health');
    expect(response.status).toBe(200); expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    vi.spyOn(repo, 'healthCheck').mockResolvedValue(false);
    expect((await app.request('/api/health')).status).toBe(503);
    vi.spyOn(repo, 'healthCheck').mockRejectedValue(new Error('offline'));
    const failed = await app.request('/api/health'); expect(await failed.json()).toEqual({ ok: false });
  });
  it('allows route registration and keeps unmatched APIs JSON', async () => {
    const app = createApp({ repo: new InMemoryRepository(), config, registerRoutes: app => { app.get('/api/custom', c => c.json({ custom: true })); } });
    expect(await (await app.request('/api/custom')).json()).toEqual({ custom: true });
    for (const path of ['/api/missing', '/api']) {
      const response = await app.request(path); expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'Not found' });
    }
  });
  it('serves immutable assets and uncached SPA routes; blocks escaping symlinks', async () => {
    const root = await mkdtemp(join(tmpdir(), 'annual-cal-test-')); folders.push(root);
    const dist = join(root, 'dist'); await mkdir(join(dist, 'assets'), { recursive: true });
    await writeFile(join(dist, 'index.html'), '<html>Calendar</html>');
    await writeFile(join(dist, 'assets', 'app.js'), 'console.log("calendar")');
    await writeFile(join(root, 'secret.txt'), 'private');
    await symlink(join(root, 'secret.txt'), join(dist, 'assets', 'escape.txt'));
    const app = createApp({ repo: new InMemoryRepository(), config, staticDir: dist });
    const asset = await app.request('/assets/app.js');
    expect(asset.status).toBe(200); expect(asset.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(asset.headers.get('Content-Type')).toContain('javascript');
    expect(asset.headers.get('X-Content-Type-Options')).toBe('nosniff');
    for (const path of ['/', '/profile', '/index.html']) {
      const response = await app.request(path); expect(await response.text()).toBe('<html>Calendar</html>');
      expect(response.headers.get('Cache-Control')).toBe('no-cache');
    }
    expect((await app.request('/assets/missing.js')).status).toBe(404);
    expect((await app.request('/assets/escape.txt')).status).toBe(404);
    expect((await app.request('/assets/%2e%2e%2f%2e%2e%2fsecret.txt')).status).toBe(404);
    const api = await app.request('/api/missing'); expect(api.status).toBe(404); expect(api.headers.get('Content-Type')).toContain('application/json');
  });
});
