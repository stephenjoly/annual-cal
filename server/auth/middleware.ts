import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppConfig } from '../config.js';
import type { Repository, UserRecord } from '../repository.js';
import { sha256Hex } from './crypto.js';

export const SESSION_COOKIE_NAME = 'annual_cal_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export type AuthEnv = { Variables: { user: UserRecord; sessionTokenHash: string } };
const cookieOptions = (config: AppConfig) => ({ httpOnly: true, secure: config.cookieSecure, sameSite: 'Lax' as const, path: '/' });
export function setSessionCookie(c: Context, rawToken: string, config: AppConfig) {
  setCookie(c, SESSION_COOKIE_NAME, rawToken, { ...cookieOptions(config), maxAge: SESSION_TTL_MS / 1000 });
}
export function clearSessionCookie(c: Context, config: AppConfig) {
  deleteCookie(c, SESSION_COOKIE_NAME, cookieOptions(config));
}
export function assertSameOrigin(c: Context, config: AppConfig): boolean {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(c.req.method)) return true;
  const origin = c.req.header('Origin');
  return origin === undefined || origin === new URL(config.appUrl).origin || origin === new URL(c.req.url).origin;
}
export function createSessionMiddleware(repo: Repository, config: AppConfig, now: () => Date = () => new Date()) {
  const lookup = async (c: Context<AuthEnv>) => {
    const raw = getCookie(c, SESSION_COOKIE_NAME);
    if (!raw) return false;
    const hash = sha256Hex(raw);
    const current = now();
    const found = await repo.findSessionWithUser(hash, current);
    if (!found) return false;
    c.set('user', found.user);
    c.set('sessionTokenHash', hash);
    // Remaining lifetime tracks the last renewal; createdAt remains immutable.
    if (found.session.expiresAt.getTime() - current.getTime() < SESSION_TTL_MS - 24 * 60 * 60 * 1000) {
      await repo.extendSession(hash, new Date(current.getTime() + SESSION_TTL_MS));
      setSessionCookie(c, raw, config);
    }
    return true;
  };
  const optionalAuth: MiddlewareHandler<AuthEnv> = async (c, next) => { await lookup(c); await next(); };
  const requireAuth: MiddlewareHandler<AuthEnv> = async (c, next) => {
    if (!assertSameOrigin(c, config)) return c.json({ error: 'Forbidden origin' }, 403);
    if (!await lookup(c)) return c.json({ error: 'Authentication required' }, 401);
    await next();
  };
  return { optionalAuth, requireAuth };
}
