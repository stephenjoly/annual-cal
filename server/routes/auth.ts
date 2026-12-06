import { Hono } from 'hono';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getConnInfo } from '@hono/node-server/conninfo';
import { isIP } from 'node:net';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { getEligibleYears } from '../../shared/calendar.js';
import type { AuthMeResponse } from '../../shared/calendar.js';
import type { AppConfig } from '../config.js';
import { toUserDto } from '../repository.js';
import type { Repository } from '../repository.js';
import { createPkceChallenge, generateToken, sha256Hex, signCookiePayload, verifyCookiePayload } from '../auth/crypto.js';
import { assertSameOrigin, clearSessionCookie, createSessionMiddleware, SESSION_COOKIE_NAME, SESSION_TTL_MS, setSessionCookie } from '../auth/middleware.js';
import type { AuthEnv } from '../auth/middleware.js';
import { MagicLinkRateLimiter } from '../auth/rateLimit.js';
import { sendMagicLinkEmail } from '../auth/resend.js';

const MAGIC_CSRF_COOKIE = 'annual_cal_magic_csrf';
const MAGIC_VERIFY_PATH = '/api/auth/magic-link/verify';
type MagicCsrfPayload = { csrf: string; tokenHash: string; exp: number };
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
export function resolveClientIp(c: Context, config: AppConfig): string {
  if (config.trustProxy) {
    const real = c.req.header('x-real-ip')?.trim();
    if (real && isIP(real)) return real;
    const forwarded = c.req.header('x-forwarded-for')?.split(',').map(ip => ip.trim()).reverse().find(ip => isIP(ip));
    if (forwarded) return forwarded;
  }
  try {
    const remote = getConnInfo(c).remote.address;
    if (remote) return remote;
  } catch { /* app.request() has no Node socket. */ }
  return config.trustProxy ? 'unknown' : 'direct';
}

const OAUTH_COOKIE = 'annual_cal_oauth';
const OAUTH_PATH = '/api/auth/google';
type OAuthPayload = { state: string; codeVerifier: string; exp: number };
const validEmail = (value: unknown): value is string => typeof value === 'string' && value.length <= 254
  && /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(value)
  && !value.startsWith('.') && !value.includes('..') && !value.includes('.@');

export function createAuthRoutes({ repo, config, fetchImpl = fetch, now = () => new Date(), rateLimiter }: {
  repo: Repository; config: AppConfig; fetchImpl?: typeof fetch; now?: () => Date; rateLimiter?: MagicLinkRateLimiter;
}) {
  const app = new Hono<AuthEnv>();
  // Restrict the mounted auth namespace; Hono flattens wildcard middleware.
  app.use('*', async (c, next) => {
    if (c.req.path.startsWith('/api/auth/')) return bodyLimit({ maxSize: 16 * 1024,
      onError: ctx => ctx.json({ error: 'Request body too large.' }, 413) })(c, next);
    await next();
  });
  const limiter = rateLimiter ?? new MagicLinkRateLimiter({ now: () => now().getTime() });
  const { optionalAuth } = createSessionMiddleware(repo, config, now);
  const googleEnabled = Boolean(config.googleClientId && config.googleClientSecret);
  const magicEnabled = Boolean(config.resendApiKey && config.emailFrom);
  const home = (error?: string) => `${config.appUrl}/${error ? `?authError=${error}` : ''}`;
  const redirectUri = `${config.appUrl}/api/auth/google/callback`;
  const oauthOptions = { httpOnly: true, secure: config.cookieSecure, sameSite: 'Lax' as const, path: OAUTH_PATH };
  async function createSession(userId: string) {
    const token = generateToken();
    await repo.createSession({ tokenHash: sha256Hex(token), userId, expiresAt: new Date(now().getTime() + SESSION_TTL_MS) });
    return token;
  }
  app.get('/me', optionalAuth, async c => {
    c.header('Cache-Control', 'no-store');
    const user = c.get('user');
    const response: AuthMeResponse = { user: user ? toUserDto(user) : null, plans: user ? await repo.listPlans(user.id) : [],
      eligibleYears: getEligibleYears(now()), authProviders: { google: googleEnabled, magicLink: magicEnabled } };
    return c.json(response);
  });
  app.get('/google', c => {
    if (!googleEnabled) return c.redirect(home('google_unavailable'), 302);
    const state = generateToken();
    const codeVerifier = generateToken();
    setCookie(c, OAUTH_COOKIE, signCookiePayload({ state, codeVerifier, exp: now().getTime() + 600_000 }, config.sessionSecret), { ...oauthOptions, maxAge: 600 });
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({ client_id: config.googleClientId, redirect_uri: redirectUri, response_type: 'code',
      scope: 'openid email profile', state, code_challenge: createPkceChallenge(codeVerifier), code_challenge_method: 'S256', prompt: 'select_account' }).toString();
    c.header('Cache-Control', 'no-store');
    return c.redirect(url.toString(), 302);
  });
  app.get('/google/callback', async c => {
    const cookie = getCookie(c, OAUTH_COOKIE);
    deleteCookie(c, OAUTH_COOKIE, oauthOptions);
    c.header('Cache-Control', 'no-store');
    const payload = cookie ? verifyCookiePayload<OAuthPayload>(cookie, config.sessionSecret) : null;
    const code = c.req.query('code');
    if (!googleEnabled || c.req.query('error') || !code || !payload || typeof payload.state !== 'string'
      || !payload.state || payload.state !== c.req.query('state') || typeof payload.codeVerifier !== 'string'
      || !/^[A-Za-z0-9_-]{43,128}$/.test(payload.codeVerifier) || typeof payload.exp !== 'number' || payload.exp <= now().getTime()) {
      return c.redirect(home('google_failed'), 302);
    }
    try {
      const tokenResponse = await fetchImpl('https://oauth2.googleapis.com/token', { method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: config.googleClientId, client_secret: config.googleClientSecret,
          code, code_verifier: payload.codeVerifier, grant_type: 'authorization_code', redirect_uri: redirectUri }) });
      if (!tokenResponse.ok) throw new Error('Token exchange failed');
      const tokens = await tokenResponse.json() as { access_token?: unknown };
      if (typeof tokens.access_token !== 'string' || !tokens.access_token) throw new Error('Missing access token');
      const infoResponse = await fetchImpl('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${tokens.access_token}` } });
      if (!infoResponse.ok) throw new Error('Userinfo request failed');
      const info = await infoResponse.json() as Record<string, unknown>;
      if (typeof info.sub !== 'string' || !info.sub.trim() || !validEmail(info.email) || info.email_verified !== true) throw new Error('Unverified identity');
      const user = await repo.upsertUserFromGoogle({ googleSub: info.sub, email: info.email,
        name: typeof info.name === 'string' ? info.name : null, avatarUrl: typeof info.picture === 'string' ? info.picture : null });
      setSessionCookie(c, await createSession(user.id), config);
      return c.redirect(home(), 302);
    } catch (error) {
      return c.redirect(home(error instanceof Error && error.message === 'Google account conflict' ? 'google_conflict' : 'google_failed'), 302);
    }
  });
  app.post('/magic-link', async c => {
    if (!assertSameOrigin(c, config)) return c.json({ error: 'Forbidden origin' }, 403);
    if (!magicEnabled) return c.json({ error: 'Email sign-in is not configured.' }, 503);
    let input: unknown;
    try { input = await c.req.json(); } catch { input = null; }
    const value = input && typeof input === 'object' && 'email' in input ? input.email : undefined;
    const email = typeof value === 'string' ? value.trim().toLowerCase() : value;
    if (!validEmail(email)) return c.json({ error: 'Enter a valid email address.' }, 400);
    const ip = resolveClientIp(c, config);
    if (!limiter.allow(ip, email)) return c.json({ error: 'Too many sign-in emails sent. Please wait a few minutes and try again.' }, 429);
    const token = generateToken();
    await repo.createMagicLink({ tokenHash: sha256Hex(token), email, expiresAt: new Date(now().getTime() + 15 * 60_000) });
    try {
      await sendMagicLinkEmail({ apiKey: config.resendApiKey, from: config.emailFrom, to: email,
        link: `${config.appUrl}/api/auth/magic-link/verify?token=${encodeURIComponent(token)}`, fetchImpl });
    } catch {
      return c.json({ error: 'Unable to send sign-in email. Please try again later.' }, 502);
    }
    return c.json({ ok: true });
  });
  const magicCookieOptions = { httpOnly: true, secure: config.cookieSecure, sameSite: 'Lax' as const, path: MAGIC_VERIFY_PATH };
  app.get('/magic-link/verify', async c => {
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');
    const token = c.req.query('token');
    const link = token ? await repo.peekMagicLink(sha256Hex(token), now()) : null;
    if (!link || !token) return c.redirect(home('invalid_link'), 302);
    // Read-only optional authentication: ordinary optionalAuth renews old sessions.
    const rawSession = getCookie(c, SESSION_COOKIE_NAME);
    const active = rawSession ? await repo.findSessionWithUser(sha256Hex(rawSession), now()) : null;
    const warning = active && active.user.email !== link.email
      ? `<p role="note">You are currently signed in as ${escapeHtml(active.user.email)}. Continuing will switch accounts to ${escapeHtml(link.email)}.</p>` : '';
    const csrf = generateToken(16);
    setCookie(c, MAGIC_CSRF_COOKIE, signCookiePayload({ csrf, tokenHash: sha256Hex(token), exp: now().getTime() + 600_000 }, config.sessionSecret), { ...magicCookieOptions, maxAge: 600 });
    c.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
    return c.html(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sign in to Annual Cal</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:32px 16px;background:#f7f7f2;color:#303a33;font:15px/1.6 "Avenir Next",Avenir,-apple-system,BlinkMacSystemFont,sans-serif;-webkit-font-smoothing:antialiased}
main{width:min(416px,100%);padding:36px 32px 28px;background:#fbfbf7;border:1px solid #d9dcd2;border-radius:14px;box-shadow:0 18px 44px #1f27211f,0 2px 8px #1f27210f;text-align:center;overflow-wrap:anywhere}
.brand{display:inline-flex;align-items:center;gap:10px;color:#435a3d}h1{margin:0;color:#303a33;font-size:22px;font-weight:650;line-height:1.3;letter-spacing:-0.03em}
.subtitle{margin:8px 0 28px;color:#62695f;font-size:14px}.badge{display:block;margin:0 auto 20px}.lead{margin:0;font-size:16px}strong{font-weight:600}
p[role=note]{margin:20px 0 0;padding:12px 14px;border-radius:8px;background:#f3eae2;color:#5e3a2c;font-size:13px;text-align:left}
form{margin-top:28px}button{font:inherit;font-size:14px;font-weight:550;width:100%;min-height:46px;padding:10px 16px;border:0;border-radius:8px;background:#435a3d;color:#fff;cursor:pointer}button:hover{background:#33492e}
a{display:inline-block;margin-top:8px;padding:10px 12px;color:#435a3d;font-size:13px;font-weight:550;text-decoration:none;border-radius:6px}a:hover{text-decoration:underline;text-underline-offset:3px}
button:focus-visible,a:focus-visible{outline:2px solid #435d46;outline-offset:3px}::selection{background:#cbd9bd;color:#25322b}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media (max-width:540px){main{padding:28px 22px 20px}}
</style></head><body><main>
<div class="brand"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v5m10-5v5M3 11h18m-13 4h3m2 0h3m-8 3h3"/></svg><h1><span class="sr-only">Sign in to </span>Annual Cal</h1></div>
<p class="subtitle">One more step to finish signing in.</p>
<svg class="badge" width="56" height="56" viewBox="0 0 56 56" fill="none" aria-hidden="true"><circle cx="28" cy="28" r="28" fill="#e9f0e7"/><circle cx="28" cy="28" r="17" stroke="#435a3d" stroke-width="1.5"/><path d="m21.5 28.5 4.5 4.5 8.5-9" stroke="#435a3d" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>
<p class="lead">Continue as <strong>${escapeHtml(link.email)}</strong></p>${warning}
<form method="POST" action="/api/auth/magic-link/verify"><input type="hidden" name="token" value="${escapeHtml(token)}"><input type="hidden" name="csrf" value="${escapeHtml(csrf)}"><button type="submit">Continue to Annual Cal</button></form><a href="/">Cancel</a></main></body></html>`);
  });
  app.post('/magic-link/verify', async c => {
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');
    // Safari and in-app browsers can omit fetch metadata or send an opaque
    // origin under no-referrer. The signed, token-bound CSRF check stays mandatory.
    const origin = c.req.header('Origin');
    if (c.req.header('Sec-Fetch-Site') === 'cross-site'
      || (origin !== undefined && origin !== 'null' && !assertSameOrigin(c, config))) {
      return c.json({ error: 'Forbidden origin' }, 403);
    }
    const signed = getCookie(c, MAGIC_CSRF_COOKIE);
    deleteCookie(c, MAGIC_CSRF_COOKIE, magicCookieOptions);
    let body: Awaited<ReturnType<typeof c.req.parseBody>>;
    try { body = await c.req.parseBody(); } catch { return c.redirect(home('invalid_link'), 302); }
    const { token, csrf } = body;
    const payload = signed ? verifyCookiePayload<MagicCsrfPayload>(signed, config.sessionSecret) : null;
    if (typeof token !== 'string' || !token || typeof csrf !== 'string' || !csrf || !payload
      || payload.csrf !== csrf || payload.tokenHash !== sha256Hex(token)
      || typeof payload.exp !== 'number' || payload.exp <= now().getTime()) return c.redirect(home('invalid_link'), 302);
    const link = await repo.consumeMagicLink(sha256Hex(token), now());
    if (!link) return c.redirect(home('invalid_link'), 302);
    const user = await repo.upsertUserFromEmail(link.email);
    setSessionCookie(c, await createSession(user.id), config);
    return c.redirect(home(), 302);
  });
  app.post('/logout', async c => {
    if (!assertSameOrigin(c, config)) return c.json({ error: 'Forbidden origin' }, 403);
    const raw = getCookie(c, SESSION_COOKIE_NAME);
    if (raw) await repo.deleteSession(sha256Hex(raw));
    clearSessionCookie(c, config);
    return c.json({ ok: true });
  });
  app.onError((_error, c) => c.json({ error: 'Internal server error' }, 500));
  return app;
}
