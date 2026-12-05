import { describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import type { AppConfig } from '../config.js';
import { InMemoryRepository } from '../repository.js';
import { createAuthRoutes } from './auth.js';
import { createPkceChallenge, generateToken, sha256Hex, signCookiePayload, verifyCookiePayload } from '../auth/crypto.js';
import { createSessionMiddleware, SESSION_TTL_MS } from '../auth/middleware.js';
import type { AuthEnv } from '../auth/middleware.js';
import { MagicLinkRateLimiter } from '../auth/rateLimit.js';
import { sendMagicLinkEmail } from '../auth/resend.js';

const config: AppConfig = { port: 8080, appUrl: 'https://annual.test', databaseUrl: '', sessionSecret: 'synthetic-test-secret',
  googleClientId: 'synthetic-client', googleClientSecret: 'synthetic-secret', resendApiKey: 'synthetic-api-key',
  emailFrom: 'Annual Cal <hello@annual.test>', cookieSecure: true, isProduction: true, trustProxy: true };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const cookies = (response: Response) => response.headers.getSetCookie();
const cookie = (response: Response, name: string) => cookies(response).find(value => value.startsWith(`${name}=`))!.split(';')[0];
function setup(overrides: Partial<AppConfig> = {}) {
  const repo = new InMemoryRepository();
  let current = new Date('2026-12-05T12:00:00Z');
  const now = () => new Date(current);
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json({ id: 'email-id' }));
  const activeConfig = { ...config, ...overrides };
  const app = new Hono<AuthEnv>().route('/api/auth', createAuthRoutes({ repo, config: activeConfig, fetchImpl: fetchMock, now }));
  const { requireAuth } = createSessionMiddleware(repo, activeConfig, now);
  app.post('/protected', requireAuth, c => c.json({ userId: c.get('user').id }));
  const request = (path: string, init?: RequestInit) => app.request(`https://annual.test${path}`, init);
  const send = (email: unknown = 'user@example.com', headers: Record<string, string> = {}) => request('/api/auth/magic-link', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ email }),
  });
  const advance = (ms: number) => { current = new Date(current.getTime() + ms); };
  async function startGoogle() {
    const response = await request('/api/auth/google');
    const url = new URL(response.headers.get('location')!);
    const oauthCookie = cookie(response, 'annual_cal_oauth');
    return { response, url, oauthCookie, callback: (state = url.searchParams.get('state')!, value = oauthCookie) => request(`/api/auth/google/callback?state=${state}&code=synthetic-code`, { headers: { Cookie: value } }) };
  }
  function mockGoogle(info: Record<string, unknown> = {}) {
    fetchMock.mockReset().mockResolvedValueOnce(json({ access_token: 'synthetic-access-token' }))
      .mockResolvedValueOnce(json({ sub: 'google-sub', email: 'user@example.com', email_verified: true, name: 'Calendar User', picture: 'https://example.com/avatar', ...info }));
  }
  async function confirm(link: URL) {
    const page = await request(link.pathname + link.search);
    const html = await page.text();
    return request(link.pathname, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: cookie(page, 'annual_cal_magic_csrf'), Origin: config.appUrl },
      body: new URLSearchParams({ token: link.searchParams.get('token')!, csrf: html.match(/name="csrf" value="([^"]+)"/)![1] }) });
  }
  function sentLink() {
    const email = JSON.parse(fetchMock.mock.calls.at(-1)![1]!.body as string) as { text: string };
    return new URL(email.text.match(/https:\/\/\S+/)![0]);
  }
  return { repo, request, send, advance, now, fetchMock, startGoogle, mockGoogle, sentLink, confirm };
}

describe('auth routes', () => {
  it('returns anonymous me with eligible years and disabled provider flags', async () => {
    const h = setup({ googleClientSecret: '', resendApiKey: '' });
    const response = await h.request('/api/auth/me');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ user: null, plans: [], eligibleYears: [2026, 2027], authProviders: { google: false, magicLink: false } });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect((await h.request('/api/auth/google')).headers.get('location')).toBe(`${config.appUrl}/?authError=google_unavailable`);
    expect((await h.send()).status).toBe(503);
  });

  it('returns authenticated me with owned plans and provider flags', async () => {
    const h = setup();
    const user = await h.repo.upsertUserFromEmail('user@example.com');
    const plan = await h.repo.createPlan(user.id, 2026);
    await h.repo.createSession({ tokenHash: sha256Hex('synthetic-session'), userId: user.id, expiresAt: new Date(h.now().getTime() + SESSION_TTL_MS) });
    const response = await h.request('/api/auth/me', { headers: { Cookie: 'annual_cal_session=synthetic-session' } });
    const body = await response.json();
    expect(body.user).toMatchObject({ id: user.id, email: user.email, hasGoogle: false, lastViewedPlanId: plan.id });
    expect(body.plans).toEqual([plan]);
    expect(body.authProviders).toEqual({ google: true, magicLink: true });
  });

  it('completes Google PKCE and creates a secure opaque session', async () => {
    const h = setup();
    const start = await h.startGoogle();
    expect(start.response.status).toBe(302);
    expect(start.url.origin + start.url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(start.url.searchParams)).toMatchObject({ response_type: 'code', scope: 'openid email profile', prompt: 'select_account', code_challenge_method: 'S256', redirect_uri: `${config.appUrl}/api/auth/google/callback` });
    expect(cookies(start.response)[0]).toContain('Max-Age=600');
    expect(cookies(start.response)[0]).toContain('Path=/api/auth/google');
    const signed = verifyCookiePayload<{ codeVerifier: string }>(start.oauthCookie.split('=')[1], config.sessionSecret)!;
    expect(createPkceChallenge(signed.codeVerifier)).toBe(start.url.searchParams.get('code_challenge'));
    h.mockGoogle();
    const response = await start.callback();
    expect(response.headers.get('location')).toBe(`${config.appUrl}/`);
    const exchange = new URLSearchParams(h.fetchMock.mock.calls[0][1]!.body as URLSearchParams);
    expect(exchange.get('code_verifier')).toBe(signed.codeVerifier);
    expect(exchange.get('redirect_uri')).toBe(`${config.appUrl}/api/auth/google/callback`);
    expect(h.fetchMock.mock.calls[1][0]).toBe('https://openidconnect.googleapis.com/v1/userinfo');
    const sessionCookie = cookies(response).find(v => v.startsWith('annual_cal_session='))!;
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/', 'Max-Age=2592000']) expect(sessionCookie).toContain(flag);
    expect(cookies(response).find(v => v.startsWith('annual_cal_oauth='))).toContain('Max-Age=0');
    const user = await h.repo.findUserByGoogleSub('google-sub');
    expect(user).toMatchObject({ email: 'user@example.com', name: 'Calendar User' });
    expect(await h.repo.findSessionWithUser(sha256Hex(cookie(response, 'annual_cal_session').split('=')[1]), h.now())).not.toBeNull();
  });

  it('links Google to the existing email user', async () => {
    const h = setup();
    const existing = await h.repo.upsertUserFromEmail('USER@example.com');
    h.mockGoogle();
    expect((await (await h.startGoogle()).callback()).headers.get('location')).toBe(`${config.appUrl}/`);
    expect((await h.repo.findUserByGoogleSub('google-sub'))?.id).toBe(existing.id);
  });

  it.each(['bad state', 'tampered cookie', 'expired cookie', 'missing cookie', 'provider error', 'missing code'])('rejects OAuth %s before any exchange', async reason => {
    const h = setup();
    const start = await h.startGoogle();
    if (reason === 'expired cookie') h.advance(600_000);
    let response: Response;
    if (reason === 'provider error') response = await h.request('/api/auth/google/callback?error=access_denied', { headers: { Cookie: start.oauthCookie } });
    else if (reason === 'missing code') response = await h.request(`/api/auth/google/callback?state=${start.url.searchParams.get('state')}`, { headers: { Cookie: start.oauthCookie } });
    else response = await start.callback(reason === 'bad state' ? 'wrong-state' : undefined,
      reason === 'tampered cookie' ? `${start.oauthCookie}x` : reason === 'missing cookie' ? '' : undefined);
    expect(response.headers.get('location')).toBe(`${config.appUrl}/?authError=google_failed`);
    expect(h.fetchMock).not.toHaveBeenCalled();
  });

  it.each([undefined, false, 'true'])('rejects email_verified=%s', async emailVerified => {
    const h = setup();
    h.mockGoogle({ email_verified: emailVerified });
    const response = await (await h.startGoogle()).callback();
    expect(response.headers.get('location')).toBe(`${config.appUrl}/?authError=google_failed`);
    expect(await h.repo.findUserByEmail('user@example.com')).toBeNull();
  });

  it('handles Google account conflict without creating a session', async () => {
    const h = setup();
    await h.repo.upsertUserFromGoogle({ googleSub: 'other-sub', email: 'user@example.com', name: null, avatarUrl: null });
    h.mockGoogle();
    const response = await (await h.startGoogle()).callback();
    expect(response.headers.get('location')).toBe(`${config.appUrl}/?authError=google_conflict`);
    expect(cookies(response).some(v => v.startsWith('annual_cal_session='))).toBe(false);
  });

  it.each(['token failure', 'userinfo failure', 'network failure'])('handles Google %s safely', async reason => {
    const h = setup();
    h.fetchMock.mockReset();
    if (reason === 'network failure') h.fetchMock.mockRejectedValue(new Error('synthetic-private-detail'));
    else if (reason === 'token failure') h.fetchMock.mockResolvedValue(json({}, 400));
    else h.fetchMock.mockResolvedValueOnce(json({ access_token: 'synthetic-access' })).mockResolvedValueOnce(json({}, 500));
    expect((await (await h.startGoogle()).callback()).headers.get('location')).toBe(`${config.appUrl}/?authError=google_failed`);
  });

  it('sends a hashed, normalized, single-use magic link and signs in', async () => {
    const h = setup();
    const save = vi.spyOn(h.repo, 'createMagicLink');
    const response = await h.send(' User@Example.com ');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    const link = h.sentLink();
    const raw = link.searchParams.get('token')!;
    expect(save).toHaveBeenCalledWith({ tokenHash: sha256Hex(raw), email: 'user@example.com', expiresAt: new Date(h.now().getTime() + 900_000) });
    expect(save.mock.calls[0][0].tokenHash).not.toBe(raw);
    expect(h.fetchMock.mock.calls[0][0]).toBe('https://api.resend.com/emails');
    const verify = await h.confirm(link);
    expect(verify.headers.get('location')).toBe(`${config.appUrl}/`);
    const me = await h.request('/api/auth/me', { headers: { Cookie: cookie(verify, 'annual_cal_session') } });
    expect((await me.json()).user.email).toBe('user@example.com');
    expect((await h.request(link.pathname + link.search)).headers.get('location')).toBe(`${config.appUrl}/?authError=invalid_link`);
  });

  it('rejects missing, unknown and expired magic links', async () => {
    const h = setup();
    await h.send();
    const link = h.sentLink();
    h.advance(900_000);
    for (const path of [link.pathname + link.search, '/api/auth/magic-link/verify', '/api/auth/magic-link/verify?token=unknown']) {
      expect((await h.request(path)).headers.get('location')).toBe(`${config.appUrl}/?authError=invalid_link`);
    }
    expect(await h.repo.findUserByEmail('user@example.com')).toBeNull();
  });

  it.each(['', 'not-email', 'a@b', '.a@example.com', 'a..b@example.com', 'a.@example.com', 'a@-bad.com', 'a@example.com\nBcc:evil@example.com', `${'a'.repeat(250)}@example.com`, null, 42])('rejects invalid email %s', async email => {
    const h = setup();
    const response = await h.send(email);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Enter a valid email address.' });
    expect(h.fetchMock).not.toHaveBeenCalled();
  });

  it('rejects malformed JSON and handles email service failure without leaking details', async () => {
    const h = setup();
    expect((await h.request('/api/auth/magic-link', { method: 'POST', body: '{' })).status).toBe(400);
    h.fetchMock.mockResolvedValue(json({ error: 'synthetic-private-detail' }, 401));
    const response = await h.send();
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain('synthetic-private-detail');
  });

  it('limits normalized email across IPs and recovers after the window', async () => {
    const h = setup();
    for (let i = 0; i < 3; i++) expect((await h.send('USER@example.com', { 'x-forwarded-for': `ip-${i}, proxy` })).status).toBe(200);
    expect((await h.send(' user@example.com ', { 'x-forwarded-for': 'other' })).status).toBe(429);
    h.advance(900_000);
    expect((await h.send()).status).toBe(200);
  });

  it('limits the rightmost valid forwarded IP across email addresses', async () => {
    const h = setup();
    for (let i = 0; i < 10; i++) expect((await h.send(`user${i}@example.com`, { 'x-forwarded-for': `198.51.100.${i}, 192.0.2.1, invalid-proxy` })).status).toBe(200);
    expect((await h.send('other@example.com', { 'x-forwarded-for': '203.0.113.1, 192.0.2.1' })).status).toBe(429);
  });

  it('renews sessions daily, then revokes and clears on logout', async () => {
    const h = setup();
    await h.send();
    const link = h.sentLink();
    const signedIn = await h.confirm(link);
    const session = cookie(signedIn, 'annual_cal_session');
    const hash = sha256Hex(session.split('=')[1]);
    const extend = vi.spyOn(h.repo, 'extendSession');
    const headers = { Cookie: session };
    await h.request('/api/auth/me', { headers });
    expect(extend).not.toHaveBeenCalled();
    h.advance(24 * 60 * 60_000 + 1);
    const renewed = await h.request('/api/auth/me', { headers });
    expect(extend).toHaveBeenCalledWith(hash, new Date(h.now().getTime() + SESSION_TTL_MS));
    expect(cookie(renewed, 'annual_cal_session')).toBe(session);
    await h.request('/api/auth/me', { headers });
    expect(extend).toHaveBeenCalledTimes(1);
    const logout = await h.request('/api/auth/logout', { method: 'POST', headers });
    expect(logout.status).toBe(200);
    expect(cookies(logout)[0]).toContain('Max-Age=0');
    expect(await h.repo.findSessionWithUser(hash, h.now())).toBeNull();
    expect((await (await h.request('/api/auth/me', { headers })).json()).user).toBeNull();
    expect((await h.request('/api/auth/logout', { method: 'POST' })).status).toBe(200);
  });

  it('treats expired and unknown sessions as unauthenticated', async () => {
    const h = setup();
    const user = await h.repo.upsertUserFromEmail('user@example.com');
    await h.repo.createSession({ tokenHash: sha256Hex('expired'), userId: user.id, expiresAt: h.now() });
    for (const raw of ['expired', 'unknown']) {
      expect((await (await h.request('/api/auth/me', { headers: { Cookie: `annual_cal_session=${raw}` } })).json()).user).toBeNull();
      const response = await h.request('/protected', { method: 'POST', headers: { Cookie: `annual_cal_session=${raw}` } });
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: 'Authentication required' });
    }
  });

  it('rejects hostile origins on every mutating auth endpoint and middleware', async () => {
    const h = setup();
    for (const path of ['/api/auth/magic-link', '/api/auth/logout', '/protected']) {
      for (const origin of ['https://evil.test', 'null', 'https://annual.test.evil.test']) {
        const response = await h.request(path, { method: 'POST', headers: { Origin: origin } });
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ error: 'Forbidden origin' });
      }
    }
    expect((await h.send('user@example.com', { Origin: config.appUrl })).status).toBe(200);
    expect(h.fetchMock).toHaveBeenCalledTimes(1);
  });

  it('accepts the request origin behind a separate configured app origin and authorizes a valid session', async () => {
    const h = setup({ appUrl: 'https://frontend.test' });
    const user = await h.repo.upsertUserFromEmail('user@example.com');
    await h.repo.createSession({ tokenHash: sha256Hex('valid'), userId: user.id, expiresAt: new Date(h.now().getTime() + SESSION_TTL_MS) });
    const response = await h.request('/protected', { method: 'POST', headers: { Origin: 'https://annual.test', Cookie: 'annual_cal_session=valid' } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ userId: user.id });
  });
});

describe('auth primitives', () => {
  it('uses S256 PKCE, random URL-safe tokens and authenticated cookies', () => {
    expect(createPkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    expect(generateToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateToken()).not.toBe(generateToken());
    const signed = signCookiePayload({ state: 'synthetic-state' }, 'test-key');
    expect(verifyCookiePayload(signed, 'test-key')).toEqual({ state: 'synthetic-state' });
    expect(verifyCookiePayload(signed, 'other-key')).toBeNull();
    for (const invalid of ['', 'abc', 'a.b.c', 'a.b', `${signed}x`]) expect(verifyCookiePayload(invalid, 'test-key')).toBeNull();
  });

  it('bounds limiter memory without evicting active keys and evicts expired keys', () => {
    let current = 0;
    const limiter = new MagicLinkRateLimiter({ now: () => current, maxKeys: 2, windowMs: 100 });
    expect(limiter.allow('ip1', 'a@example.com')).toBe(true);
    expect(limiter.allow('ip2', 'b@example.com')).toBe(false);
    current = 100;
    expect(limiter.allow('ip2', 'b@example.com')).toBe(true);
  });

  it('escapes email HTML and reports non-secret delivery failures', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json({}, 422));
    const send = () => sendMagicLinkEmail({ apiKey: 'synthetic-key', from: config.emailFrom, to: 'user@example.com', link: 'https://annual.test/?a=<tag>&b="test"', fetchImpl: fetchMock });
    await expect(send()).rejects.toThrow('HTTP 422');
    const body = JSON.parse(fetchMock.mock.calls[0][1]!.body as string);
    expect(body.html).toContain('&lt;tag&gt;&amp;b=&quot;test&quot;');
    expect(body.html).not.toContain('<tag>');
    expect(body.text).toContain('15 minutes');
    fetchMock.mockRejectedValue(new Error('synthetic-secret-network-detail'));
    await expect(send()).rejects.toThrow('Unable to reach the sign-in email service');
  });
});

describe('magic-link confirmation protection', () => {
  it('keeps repeated scanner GETs read-only and warns about account switching', async () => {
    const h = setup();
    const victim = await h.repo.upsertUserFromEmail('victim@example.com');
    await h.repo.createSession({ tokenHash: sha256Hex('victim'), userId: victim.id,
      expiresAt: new Date(h.now().getTime() + 1000) });
    await h.send('other@example.com');
    const link = h.sentLink();
    const consume = vi.spyOn(h.repo, 'consumeMagicLink');
    const extend = vi.spyOn(h.repo, 'extendSession');
    const create = vi.spyOn(h.repo, 'createSession');
    for (let i = 0; i < 2; i++) {
      const page = await h.request(link.pathname + link.search, { headers: { Cookie: 'annual_cal_session=victim' } });
      expect(page.status).toBe(200);
      expect(page.headers.get('content-type')).toContain('text/html; charset=UTF-8');
      expect(page.headers.get('cache-control')).toBe('no-store');
      expect(page.headers.get('referrer-policy')).toBe('no-referrer');
      expect(page.headers.get('content-security-policy')).toBe("default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
      expect(await page.text()).toContain('You are currently signed in as victim@example.com. Continuing will switch accounts to other@example.com.');
      expect(cookies(page).some(c => c.startsWith('annual_cal_session='))).toBe(false);
      for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/api/auth/magic-link/verify', 'Max-Age=600']) {
        expect(cookies(page)[0]).toContain(flag);
      }
    }
    expect(consume).not.toHaveBeenCalled(); expect(extend).not.toHaveBeenCalled(); expect(create).not.toHaveBeenCalled();
    expect((await h.repo.findSessionWithUser(sha256Hex('victim'), h.now()))?.user.id).toBe(victim.id);
    expect((await h.confirm(link)).headers.get('location')).toBe(`${config.appUrl}/`);
  });
  it.each(['missing', 'tampered', 'csrf', 'token', 'expired', 'origin', 'opaque-missing', 'opaque-cross', 'same-origin-cross', 'absent-cross'])('rejects %s confirmation without consuming the link', async mode => {
    const h = setup(); await h.send(); const link = h.sentLink();
    const page = await h.request(link.pathname + link.search);
    const html = await page.text();
    const signed = cookie(page, 'annual_cal_magic_csrf');
    if (mode === 'expired') h.advance(600_000);
    const response = await h.request(link.pathname, { method: 'POST', headers: {
      'Content-Type': 'application/x-www-form-urlencoded', ...(mode === 'absent-cross' ? {} : { Origin: mode === 'origin' ? 'https://evil.example' : mode.startsWith('opaque') ? 'null' : config.appUrl }),
      ...(mode.endsWith('-cross') ? { 'Sec-Fetch-Site': 'cross-site' } : {}),
      ...(mode === 'missing' || mode === 'opaque-missing' ? {} : { Cookie: mode === 'tampered' ? signed + 'bad' : signed }),
    }, body: new URLSearchParams({ token: mode === 'token' ? 'different' : link.searchParams.get('token')!,
      csrf: mode === 'csrf' ? 'different' : html.match(/name="csrf" value="([^"]+)"/)![1] }) });
    if (mode === 'origin' || mode.endsWith('-cross')) { expect(response.status).toBe(403); expect(await response.json()).toEqual({ error: 'Forbidden origin' }); }
    else { expect(response.status).toBe(302); expect(response.headers.get('location')).toContain('authError=invalid_link'); }
    expect(await h.repo.peekMagicLink(sha256Hex(link.searchParams.get('token')!), h.now())).not.toBeNull();
    expect(cookies(response).some(c => c.startsWith('annual_cal_session='))).toBe(false);
  });
  it('escapes email text and token attributes on the confirmation page', async () => {
    const h = setup();
    const token = '\"<&';
    await h.repo.createMagicLink({ tokenHash: sha256Hex(token), email: '<test>&@example.com', expiresAt: new Date(h.now().getTime() + 10000) });
    const response = await h.request(`/api/auth/magic-link/verify?token=${encodeURIComponent(token)}`);
    const html = await response.text();
    expect(html).toContain('&lt;test&gt;&amp;@example.com');
    expect(html).toContain('value="&quot;&lt;&amp;"');
    expect(html).not.toContain('<test>');
  });
  it('signs in once and rejects a replay of the same valid CSRF form and cookie', async () => {
    const h = setup(); await h.send(); const link = h.sentLink();
    const page = await h.request(link.pathname + link.search);
    const csrf = (await page.text()).match(/name="csrf" value="([^"]+)"/)![1];
    const init = { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie(page, 'annual_cal_magic_csrf') },
      body: new URLSearchParams({ csrf, token: link.searchParams.get('token')! }) };
    const first = await h.request(link.pathname, init);
    expect(first.headers.get('location')).toBe(`${config.appUrl}/`);
    expect(cookie(first, 'annual_cal_session')).toBeTruthy();
    expect(cookies(first).find(c => c.startsWith('annual_cal_magic_csrf='))).toContain('Max-Age=0');
    expect((await h.request(link.pathname, init)).headers.get('location')).toContain('authError=invalid_link');
  });
  it.each([true, false])('respects the trusted proxy boundary (trustProxy=%s)', async trustProxy => {
    const h = setup({ trustProxy });
    for (let i = 0; i < 10; i++) expect((await h.send(`user${i}@example.com`, { 'x-real-ip': '192.0.2.1' })).status).toBe(200);
    expect((await h.send('other@example.com', { 'x-real-ip': '192.0.2.2' })).status).toBe(trustProxy ? 200 : 429);
  });
  it('rejects oversized streamed auth bodies before validation or rate limiting', async () => {
    const h = setup();
    const response = await h.request('/api/auth/magic-link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' + 'x'.repeat(16 * 1024) });
    expect(response.status).toBe(413); expect(await response.json()).toEqual({ error: 'Request body too large.' });
    expect(h.fetchMock).not.toHaveBeenCalled();
    for (let i = 0; i < 10; i++) expect((await h.send(`u${i}@example.com`)).status).toBe(200);
  });
});

it.each([undefined, 'same-origin'])('allows no-referrer forms with fetch metadata %s and valid signed CSRF', async fetchSite => {
  const h = setup(); await h.send(); const link = h.sentLink();
  const page = await h.request(link.pathname + link.search);
  const csrf = (await page.text()).match(/name="csrf" value="([^"]+)"/)![1];
  const body = new URLSearchParams({ csrf, token: link.searchParams.get('token')! });
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'null', ...(fetchSite ? { 'Sec-Fetch-Site': fetchSite } : {}) };
  expect((await h.request(link.pathname, { method: 'POST', headers, body })).headers.get('location')).toContain('authError=invalid_link');
  const success = await h.request(link.pathname, { method: 'POST', headers: { ...headers, Cookie: cookie(page, 'annual_cal_magic_csrf') }, body });
  expect(success.status).toBe(302);
  expect(success.headers.get('location')).toBe(`${config.appUrl}/`);
  const me = await h.request('/api/auth/me', { headers: { Cookie: cookie(success, 'annual_cal_session') } });
  expect((await me.json()).user.email).toBe('user@example.com');
});
