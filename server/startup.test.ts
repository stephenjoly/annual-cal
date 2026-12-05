import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatStartupError, retryStartup, startCleanupTimer } from './startup.js';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('formatStartupError', () => {
  it('includes actionable connection and authentication details without a stack trace', () => {
    const connection = Object.assign(new Error('connect ECONNREFUSED 10.0.0.2:5432'), { code: 'ECONNREFUSED', syscall: 'connect' });
    expect(formatStartupError(connection)).toBe('Error: code=ECONNREFUSED: syscall=connect: connect ECONNREFUSED 10.0.0.2:5432');
    const auth = Object.assign(new Error('password authentication failed for user "annual"'), { name: 'DatabaseError', code: '28P01' });
    expect(formatStartupError(auth)).toBe('DatabaseError: code=28P01: password authentication failed for user "annual"');
    expect(formatStartupError(auth)).not.toContain(' at ');
  });

  it.each(['postgres', 'postgresql', 'POSTGRESQL'])('redacts complete %s URLs, including encoded credentials and query secrets', scheme => {
    const error = new Error(`Cannot connect ${scheme}://demo:p%40ssword@db:5432/annual?password=synthetic-secret&sslmode=require#private; retry postgres://other:secret@replica/annual`);
    expect(formatStartupError(error)).toBe('Error: Cannot connect [REDACTED_POSTGRES_URL] retry [REDACTED_POSTGRES_URL]');
  });

  it('redacts bearer tokens and query strings and keeps logs on one line', () => {
    const result = formatStartupError(new Error('Authorization: bEaReR synthetic.token-123\nGET https://example.test/path?token=query-secret&key=other\tfailed'));
    expect(result).toBe('Error: Authorization: Bearer [REDACTED] GET https://example.test/path?[REDACTED] failed');
  });

  it('also sanitizes metadata and thrown strings without serializing unknown objects', () => {
    const error = Object.assign(new Error('failed'), { name: 'postgres://user:secret@db/test', code: 'Bearer synthetic-token' });
    expect(formatStartupError(error)).not.toMatch(/user|secret|synthetic-token/);
    expect(formatStartupError('Failed postgres://user:secret@db/test?key=value')).toBe('Failed [REDACTED_POSTGRES_URL]');
    for (const value of [null, undefined, 42, { password: 'synthetic-secret' }]) {
      expect(formatStartupError(value)).toBe('Unknown startup error');
    }
  });
});

describe('retryStartup', () => {
  it('returns on first success without sleeping or reporting a retry', async () => {
    const sleep = vi.fn(); const onRetry = vi.fn(); const value = { ready: true };
    const fn = vi.fn().mockResolvedValue(value);
    expect(await retryStartup(fn, { sleep, onRetry })).toBe(value);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled(); expect(onRetry).not.toHaveBeenCalled();
  });

  it('recovers from transient failures and reports each failed attempt before sleeping', async () => {
    const first = new Error('connection refused'); const second = new Error('database starting');
    const fn = vi.fn().mockRejectedValueOnce(first).mockRejectedValueOnce(second).mockResolvedValue('ready');
    const events: unknown[] = [];
    const sleep = vi.fn(async (ms: number) => { events.push(ms); });
    const onRetry = vi.fn((attempt: number, error: unknown, delayMs: number) => { events.push([attempt, error, delayMs]); });
    expect(await retryStartup(fn, { baseDelayMs: 10, sleep, onRetry })).toBe('ready');
    expect(events).toEqual([[1, first, 10], 10, [2, second, 20], 20]);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('defaults to four attempts with 1s, 2s and 4s delays and rethrows the final error unchanged', async () => {
    const final = new Error('still unavailable');
    const fn = vi.fn().mockRejectedValue(final); const sleep = vi.fn().mockResolvedValue(undefined); const onRetry = vi.fn();
    await expect(retryStartup(fn, { sleep, onRetry })).rejects.toBe(final);
    expect(fn).toHaveBeenCalledTimes(4);
    expect(sleep.mock.calls).toEqual([[1000], [2000], [4000]]);
    expect(onRetry.mock.calls).toEqual([[1, final, 1000], [2, final, 2000], [3, final, 4000]]);
  });

  it('honors one attempt and preserves non-Error rejections', async () => {
    const sleep = vi.fn(); const onRetry = vi.fn(); const fn = vi.fn().mockRejectedValue('unavailable');
    await expect(retryStartup(fn, { attempts: 1, sleep, onRetry })).rejects.toBe('unavailable');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled(); expect(onRetry).not.toHaveBeenCalled();
  });

  it('uses the default sleep implementation between retries', async () => {
    vi.useFakeTimers();
    const fn = vi.fn().mockRejectedValueOnce(new Error('cold start')).mockResolvedValue('ready');
    const result = retryStartup(fn);
    await vi.advanceTimersByTimeAsync(999);
    expect(fn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toBe('ready');
  });

  it.each([{ attempts: 0 }, { attempts: 1.5 }, { baseDelayMs: -1 }, { baseDelayMs: Infinity }])('rejects invalid options %j', async options => {
    const fn = vi.fn();
    await expect(retryStartup(fn, options)).rejects.toBeInstanceOf(RangeError);
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('startCleanupTimer', () => {
  const repository = () => ({ deleteExpiredSessions: vi.fn().mockResolvedValue(undefined), deleteExpiredMagicLinks: vi.fn().mockResolvedValue(undefined) });

  it('immediately cleans both tables, repeats daily with a fresh cutoff, and stops', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-01'));
    const repo = repository(); const onError = vi.fn();
    const stop = startCleanupTimer(repo, { onError });
    for (const method of Object.values(repo)) expect(method).toHaveBeenCalledExactlyOnceWith(new Date('2026-06-01'));
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    for (const method of Object.values(repo)) {
      expect(method).toHaveBeenCalledTimes(2);
      expect(method).toHaveBeenLastCalledWith(new Date('2026-06-02'));
    }
    stop(); stop();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    for (const method of Object.values(repo)) expect(method).toHaveBeenCalledTimes(2);
    expect(onError).not.toHaveBeenCalled();
  });

  it('honors custom intervals and clock, and continues after either cleanup fails', async () => {
    vi.useFakeTimers();
    const repo = repository(); const onError = vi.fn(); const cutoff = new Date('2026-07-01');
    const sessionError = new Error('sessions failed'); const magicError = new Error('magic links failed');
    repo.deleteExpiredSessions.mockRejectedValueOnce(sessionError);
    repo.deleteExpiredMagicLinks.mockRejectedValueOnce(magicError);
    const stop = startCleanupTimer(repo, { intervalMs: 100, now: () => cutoff, onError });
    await vi.advanceTimersByTimeAsync(0);
    expect(onError.mock.calls).toEqual([[sessionError], [magicError]]);
    await vi.advanceTimersByTimeAsync(100);
    for (const method of Object.values(repo)) {
      expect(method).toHaveBeenCalledTimes(2);
      expect(method).toHaveBeenLastCalledWith(cutoff);
    }
    expect(onError).toHaveBeenCalledTimes(2);
    stop();
  });

  it('tolerates synchronous failures and a failing error reporter', async () => {
    vi.useFakeTimers();
    const repo = repository();
    repo.deleteExpiredSessions.mockImplementation(() => { throw new Error('sync failure'); });
    const stop = startCleanupTimer(repo, { intervalMs: 10, onError: () => { throw new Error('logger failed'); } });
    await vi.advanceTimersByTimeAsync(10);
    expect(repo.deleteExpiredMagicLinks).toHaveBeenCalledTimes(2);
    stop();
  });

  it('handles cleanup rejection without an error callback and unreferences its timer', async () => {
    const interval = vi.spyOn(globalThis, 'setInterval');
    const repo = repository();
    repo.deleteExpiredMagicLinks.mockRejectedValue(new Error('offline'));
    const stop = startCleanupTimer(repo);
    try {
      const timer = interval.mock.results[0].value as NodeJS.Timeout;
      expect(timer.hasRef()).toBe(false);
      await Promise.resolve();
    } finally { stop(); }
  });
});
