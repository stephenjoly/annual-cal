import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export function generateToken(bytes = 32): string { return randomBytes(bytes).toString('base64url'); }
export function sha256Hex(value: string): string { return createHash('sha256').update(value).digest('hex'); }
export function createPkceChallenge(verifier: string): string { return createHash('sha256').update(verifier).digest('base64url'); }
export function signCookiePayload(payload: object, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}
export function verifyCookiePayload<T>(cookieValue: string, secret: string): T | null {
  try {
    const parts = cookieValue.split('.');
    if (parts.length !== 2 || !parts.every(p => /^[A-Za-z0-9_-]+$/.test(p))) return null;
    const [body, signature] = parts;
    const expected = Buffer.from(createHmac('sha256', secret).update(body).digest('base64url'));
    const actual = Buffer.from(signature);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const payload: unknown = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return payload !== null && typeof payload === 'object' && !Array.isArray(payload) ? payload as T : null;
  } catch { return null; }
}
