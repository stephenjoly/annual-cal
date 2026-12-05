import { describe, expect, it, vi } from 'vitest';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { InMemoryRepository } from './repository.js';
import type { UserRecord } from './repository.js';
import type { AuthMeResponse, EntriesResponse, ImportResultDto, PlansResponse } from '../shared/calendar.js';
import { MagicLinkRateLimiter } from './auth/rateLimit.js';
import { sha256Hex } from './auth/crypto.js';

const config = loadConfig({ APP_URL: 'https://annual.test', SESSION_SECRET: 'synthetic-integration-secret',
  GOOGLE_CLIENT_ID: 'synthetic-client', GOOGLE_CLIENT_SECRET: 'synthetic-secret',
  RESEND_API_KEY: 'synthetic-email-key', EMAIL_FROM: 'hello@annual.test', TRUST_PROXY: 'true' });
const now = () => new Date('2026-06-01T12:00:00Z');
const entry = { label: 'Holiday', notes: 'Synthetic demo entry', category: 'Travel' as const };
const responseJson = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
function cookie(response: Response, name = 'annual_cal_session') {
  const value = response.headers.getSetCookie().find(value => value.startsWith(`${name}=`));
  expect(value).toBeDefined();
  return value!.split(';')[0];
}
function setup(rateLimiter?: MagicLinkRateLimiter, trustProxy = true) {
  const repo = new InMemoryRepository();
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(responseJson({ id: 'synthetic-email' }));
  const app = createApp({ repo, config: { ...config, trustProxy }, fetchImpl, now, rateLimiter });
  const request = (path: string, init?: RequestInit) => app.request(`${config.appUrl}${path}`, init);
  const mutate = (path: string, method: string, body: unknown, session?: string, extraHeaders: Record<string, string> = {}) =>
    request(path, { method, headers: { 'Content-Type': 'application/json', Origin: config.appUrl,
      ...(session ? { Cookie: session } : {}), ...extraHeaders }, body: JSON.stringify(body) });
  async function signIn(email = 'user@example.com') {
    const sent = await mutate('/api/auth/magic-link', 'POST', { email });
    expect(sent.status).toBe(200);
    expect(await sent.json()).toEqual({ ok: true });
    expect(fetchImpl.mock.calls.at(-1)![0]).toBe('https://api.resend.com/emails');
    const mail = JSON.parse(fetchImpl.mock.calls.at(-1)![1]!.body as string) as { text: string; to: string[] };
    expect(mail.to).toEqual([email]);
    const link = new URL(mail.text.match(/https:\/\/\S+/)![0]);
    expect(link.pathname).toBe('/api/auth/magic-link/verify');
    expect(link.searchParams.get('token')).toBeTruthy();
    const page = await request(link.pathname + link.search);
    expect(page.status).toBe(200);
    const csrf = (await page.text()).match(/name="csrf" value="([^"]+)"/)![1];
    const verified = await request(link.pathname, { method: 'POST', headers: {
      'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie(page, 'annual_cal_magic_csrf'), Origin: config.appUrl },
      body: new URLSearchParams({ csrf, token: link.searchParams.get('token')! }) });
    expect(verified.status).toBe(302);
    expect(verified.headers.get('Location')).toBe(`${config.appUrl}/`);
    expect(verified.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(verified.headers.get('X-Content-Type-Options')).toBe('nosniff');
    return cookie(verified);
  }
  const me = async (session: string) => {
    const response = await request('/api/auth/me', { headers: { Cookie: session } });
    expect(response.status).toBe(200);
    return await response.json() as AuthMeResponse;
  };
  return { repo, fetchImpl, request, mutate, signIn, me };
}

describe('mounted API integration', () => {
  it('completes magic-link sign-in, atomic import, plan edits, selection, deletion and logout', async () => {
    const h = setup();
    const anonymous = await h.request('/api/auth/me');
    expect(anonymous.status).toBe(200);
    expect(await anonymous.json()).toEqual({ user: null, plans: [], eligibleYears: [2026, 2027],
      authProviders: { google: true, magicLink: true } });
    expect((await h.request('/api/plans')).status).toBe(401);
    const session = await h.signIn();
    const signedIn = await h.me(session);
    expect(signedIn.user).toMatchObject({ email: 'user@example.com', hasGoogle: false, lastViewedPlanId: null });
    expect(signedIn.plans).toEqual([]);

    // A bad entry in the second year must leave both years untouched.
    const rejected = await h.mutate('/api/plans/import', 'POST', { entries: {
      '2026-05-01': entry, '2027-02-30': entry,
    } }, session);
    expect(rejected.status).toBe(400);
    expect((await h.me(session)).plans).toEqual([]);
    const imported = await h.mutate('/api/plans/import', 'POST', { entries: {
      '2026-05-01': entry, '2027-05-01': entry,
    } }, session);
    expect(imported.status).toBe(200);
    const result = await imported.json() as ImportResultDto;
    expect(result.importedCount).toBe(2);
    expect(result.plans).toHaveLength(2);
    const plan2026 = result.plans.find(p => p.year === 2026)!;
    const plan2027 = result.plans.find(p => p.year === 2027)!;
    expect(plan2026.entryCount).toBe(1);
    expect(plan2027.entryCount).toBe(1);
    expect(result.lastViewedPlanId).toBe(plan2026.id);
    expect((await h.me(session)).user?.lastViewedPlanId).toBe(plan2026.id);

    const readEntries = async () => {
      const response = await h.request('/api/plans/2026/entries', { headers: { Cookie: session } });
      expect(response.status).toBe(200);
      return await response.json() as EntriesResponse;
    };
    expect((await readEntries()).entries).toEqual({ '2026-05-01': entry });
    const updatedEntry = { ...entry, label: 'Conference', category: 'Work' };
    expect((await h.mutate('/api/plans/2026/entries/2026-06-15', 'PUT', { entry: updatedEntry }, session)).status).toBe(200);
    expect((await readEntries()).entries['2026-06-15']).toEqual(updatedEntry);
    const listed = await h.request('/api/plans', { headers: { Cookie: session } });
    expect(listed.status).toBe(200);
    expect(((await listed.json()) as PlansResponse).plans.find(p => p.year === 2026)?.entryCount).toBe(2);
    expect((await h.mutate('/api/me/last-viewed', 'PATCH', { planId: plan2027.id }, session)).status).toBe(200);
    expect((await h.me(session)).user?.lastViewedPlanId).toBe(plan2027.id);
    const deleted = await h.request('/api/plans/2027', { method: 'DELETE', headers: { Cookie: session, Origin: config.appUrl } });
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ deleted: true, nextLastViewedPlanId: plan2026.id });
    expect((await h.me(session)).user?.lastViewedPlanId).toBe(plan2026.id);
    expect((await h.me(session)).plans.map(p => p.id)).toEqual([plan2026.id]);

    const hostile = await h.mutate('/api/plans/2026/entries/2026-06-15', 'PUT', { entry: null }, session, { Origin: 'https://evil.example' });
    expect(hostile.status).toBe(403);
    expect((await readEntries()).entries['2026-06-15']).toEqual(updatedEntry);
    const logout = await h.request('/api/auth/logout', { method: 'POST', headers: { Cookie: session, Origin: config.appUrl } });
    expect(logout.status).toBe(200);
    expect(logout.headers.getSetCookie().join(';')).toContain('Max-Age=0');
    // Replay the old cookie to prove server-side revocation.
    expect((await h.request('/api/plans', { headers: { Cookie: session } })).status).toBe(401);
    expect(await h.me(session)).toEqual({ user: null, plans: [], eligibleYears: [2026, 2027],
      authProviders: { google: true, magicLink: true } });
  });

  it('links Google to an existing email profile and retains its profile and plans when Google fields are null', async () => {
    const h = setup();
    const emailSession = await h.signIn();
    const existing = (await h.me(emailSession)).user!;
    // Fixture for an existing named email user; profile editing has no public API.
    const stored = (h.repo as unknown as { users: Map<string, UserRecord> }).users.get(existing.id)!;
    stored.name = 'Existing Name';
    stored.avatarUrl = 'https://annual.test/existing-avatar.png';
    const imported = await h.mutate('/api/plans/import', 'POST', { entries: { '2026-05-01': entry } }, emailSession);
    expect(imported.status).toBe(200);
    const plans = (await h.me(emailSession)).plans;
    expect(plans).toHaveLength(1);

    const start = await h.request('/api/auth/google');
    expect(start.status).toBe(302);
    const state = new URL(start.headers.get('Location')!).searchParams.get('state');
    h.fetchImpl.mockResolvedValueOnce(responseJson({ access_token: 'synthetic-google-token' }))
      .mockResolvedValueOnce(responseJson({ sub: 'synthetic-google-sub', email: existing.email, email_verified: true, name: null, picture: null }));
    const callback = await h.request(`/api/auth/google/callback?code=synthetic-code&state=${state}`, {
      headers: { Cookie: cookie(start, 'annual_cal_oauth') },
    });
    expect(callback.status).toBe(302);
    expect(callback.headers.get('Location')).toBe(`${config.appUrl}/`);
    const googleSession = cookie(callback);
    const linked = await h.me(googleSession);
    expect(linked.user).toMatchObject({ id: existing.id, hasGoogle: true, name: 'Existing Name',
      avatarUrl: 'https://annual.test/existing-avatar.png', lastViewedPlanId: plans[0].id });
    expect(linked.plans).toEqual(plans);
    const entries = await h.request('/api/plans/2026/entries', { headers: { Cookie: googleSession } });
    expect(entries.status).toBe(200);
    expect((await entries.json()).entries).toEqual({ '2026-05-01': entry });
    expect((await h.me(emailSession)).user?.hasGoogle).toBe(true);
  });

  it('uses trimmed Traefik X-Real-IP before forwarded IP and falls back when blank', async () => {
    const h = setup(new MagicLinkRateLimiter({ now: () => now().getTime() }));
    for (let i = 0; i < 10; i++) {
      const response = await h.mutate('/api/auth/magic-link', 'POST', { email: `user${i}@example.com` }, undefined,
        { 'x-real-ip': ' 192.0.2.1 ', 'x-forwarded-for': `198.51.100.${i}, proxy` });
      expect(response.status).toBe(200);
    }
    expect((await h.mutate('/api/auth/magic-link', 'POST', { email: 'blocked@example.com' }, undefined,
      { 'x-real-ip': '192.0.2.1', 'x-forwarded-for': '203.0.113.1' })).status).toBe(429);
    expect((await h.mutate('/api/auth/magic-link', 'POST', { email: 'fallback@example.com' }, undefined,
      { 'x-real-ip': ' ', 'x-forwarded-for': '192.0.2.1, proxy' })).status).toBe(429);
    expect((await h.mutate('/api/auth/magic-link', 'POST', { email: 'allowed@example.com' }, undefined,
      { 'x-real-ip': '192.0.2.2', 'x-forwarded-for': '192.0.2.1' })).status).toBe(200);
  });
});

it('ignores spoofed proxy headers on direct connections in the mounted app', async () => {
  const h = setup(undefined, false);
  for (let i = 0; i < 10; i++) expect((await h.mutate('/api/auth/magic-link', 'POST', { email: `u${i}@example.com` }, undefined,
    { 'x-real-ip': `192.0.2.${i}`, 'x-forwarded-for': `198.51.100.${i}` })).status).toBe(200);
  expect((await h.mutate('/api/auth/magic-link', 'POST', { email: 'blocked@example.com' }, undefined,
    { 'x-real-ip': '203.0.113.1' })).status).toBe(429);
});
it('keeps scanner GETs and rejected confirmations from replacing a mounted session', async () => {
  const h = setup(); const session = await h.signIn('victim@example.com');
  await h.mutate('/api/auth/magic-link', 'POST', { email: 'other@example.com' });
  const mail = JSON.parse(h.fetchImpl.mock.calls.at(-1)![1]!.body as string) as { text: string };
  const link = new URL(mail.text.match(/https:\/\/\S+/)![0]);
  let csrf = '', csrfCookie = '';
  for (let i = 0; i < 2; i++) {
    const page = await h.request(link.pathname + link.search, { headers: { Cookie: session } });
    const html = await page.text(); expect(html).toContain('Continuing will switch accounts to other@example.com.');
    expect(page.headers.getSetCookie().some(c => c.startsWith('annual_cal_session='))).toBe(false);
    csrf = html.match(/name="csrf" value="([^"]+)"/)![1]; csrfCookie = cookie(page, 'annual_cal_magic_csrf');
  }
  expect((await h.me(session)).user?.email).toBe('victim@example.com');
  const body = new URLSearchParams({ csrf, token: link.searchParams.get('token')! });
  const post = (extra: Record<string, string>) => h.request(link.pathname, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...extra }, body });
  const tokenHash = sha256Hex(link.searchParams.get('token')!);
  const invalid = await post({ Origin: 'null' });
  expect(invalid.status).toBe(302);
  expect(invalid.headers.get('location')).toBe(`${config.appUrl}/?authError=invalid_link`);
  expect(await h.repo.peekMagicLink(tokenHash, now())).not.toBeNull();
  for (const headers of [
    { Cookie: csrfCookie, Origin: 'null', 'Sec-Fetch-Site': 'cross-site' },
    { Cookie: csrfCookie, Origin: 'https://evil.example' },
  ]) {
    const rejected = await post(headers);
    expect(rejected.status).toBe(403);
    expect(await rejected.json()).toEqual({ error: 'Forbidden origin' });
    expect(await h.repo.peekMagicLink(tokenHash, now())).not.toBeNull();
    expect((await h.me(session)).user?.email).toBe('victim@example.com');
  }
  const success = await post({ Cookie: csrfCookie, Origin: 'null' });
  expect(success.status).toBe(302);
  expect(success.headers.get('location')).toBe(`${config.appUrl}/`);
  expect((await h.me(cookie(success))).user?.email).toBe('other@example.com');
  expect((await post({ Cookie: csrfCookie })).headers.get('location')).toContain('authError=invalid_link');
});

it.each([
  ['POST', '/api/auth/magic-link', 16 * 1024],
  ['POST', '/api/plans/import', 2 * 1024 * 1024],
  ['POST', '/api/plans', 512 * 1024],
  ['PATCH', '/api/me/last-viewed', 64 * 1024],
  ['PUT', '/api/plans/2026/entries/2026-06-01', 64 * 1024],
] as const)('rejects chunked %s %s before parsing, auth or rate limiting', async (method, path, limit) => {
  const limiter = new MagicLinkRateLimiter({ now: () => now().getTime() });
  const allow = vi.spyOn(limiter, 'allow');
  const h = setup(limiter);
  const body = new ReadableStream<Uint8Array>({ start(controller) {
    // No Content-Length; the second chunk crosses the limit.
    controller.enqueue(new Uint8Array(limit).fill(120));
    controller.enqueue(new Uint8Array([120])); controller.close();
  } });
  const response = await h.request(path, { method, headers: { 'Content-Type': 'application/json' }, body, duplex: 'half' } as RequestInit);
  expect(response.status).toBe(413);
  expect(await response.json()).toEqual({ error: 'Request body too large.' });
  expect(allow).not.toHaveBeenCalled(); expect(h.fetchImpl).not.toHaveBeenCalled();
});
