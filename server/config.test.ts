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

it.each([undefined, '', '   '])('requires explicit production APP_URL (%s)', APP_URL => {
  expect(() => loadConfig({ NODE_ENV: 'production', SESSION_SECRET: 'test', APP_URL })).toThrow('APP_URL is required in production');
});
it.each(['http://calendar.example', 'http://localhost', 'ftp://calendar.example'])('requires HTTPS in production: %s', APP_URL => {
  expect(() => loadConfig({ NODE_ENV: 'production', SESSION_SECRET: 'test', APP_URL })).toThrow('APP_URL must use HTTPS in production');
});
it.each(['https://localhost', 'https://127.0.0.1', 'https://[::1]'])('rejects production loopback %s', APP_URL => {
  expect(() => loadConfig({ NODE_ENV: 'production', SESSION_SECRET: 'test', APP_URL })).toThrow('APP_URL must be a public HTTPS URL in production');
});
it.each([
  ['production', undefined, true], ['development', undefined, false],
  ['production', 'false', false], ['development', 'true', true],
  ['production', 'true', true], ['development', 'false', false],
])('resolves trustProxy for %s / %s', (NODE_ENV, TRUST_PROXY, expected) => {
  expect(loadConfig({ NODE_ENV, TRUST_PROXY: TRUST_PROXY as string | undefined, SESSION_SECRET: 'test', APP_URL: 'https://annual.test' }).trustProxy).toBe(expected);
});

it('keeps secure cookies enabled for case-insensitive HTTPS URLs', () => {
  expect(loadConfig({ NODE_ENV: 'production', SESSION_SECRET: 'test', APP_URL: 'HTTPS://annual.test' }).cookieSecure).toBe(true);
});
