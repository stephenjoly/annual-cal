import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from './config.js';
describe('configuration', () => {
  it('uses local defaults and warns for the development secret', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(loadConfig({})).toMatchObject({ port: 8080, appUrl: 'http://localhost:5173', isProduction: false, cookieSecure: false });
      expect(warn).toHaveBeenCalledOnce();
    } finally { warn.mockRestore(); }
  });
  it('requires the session secret in production and derives secure cookies from URL', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow('SESSION_SECRET');
    expect(loadConfig({ NODE_ENV: 'production', SESSION_SECRET: 'test', APP_URL: ' https://calendar.example/// ' })).toMatchObject({ appUrl: 'https://calendar.example', cookieSecure: true });
  });
  it('rejects invalid ports and non-HTTP application URLs', () => {
    for (const PORT of ['0', '-1', 'abc', '65536', '1.5']) expect(() => loadConfig({ SESSION_SECRET: 'test', PORT })).toThrow('PORT');
    expect(() => loadConfig({ SESSION_SECRET: 'test', APP_URL: 'file:///tmp' })).toThrow('APP_URL');
  });
});
