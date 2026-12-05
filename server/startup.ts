import type { Repository } from './repository.js';

function redact(value: string): string {
  return value
    // Drop the entire database URL, including userinfo, query and fragment secrets.
    .replace(/postgres(?:ql)?:\/\/[^\s<>"']+/gi, '[REDACTED_POSTGRES_URL]')
    .replace(/\bbearer\s+[^\s,"'<>]+/gi, 'Bearer [REDACTED]')
    .replace(/\?[^\s<>"']+/g, '?[REDACTED]')
    .replace(/[\r\n\t]+/g, ' ');
}

export function formatStartupError(error: unknown): string {
  if (!(error instanceof Error)) return typeof error === 'string' ? redact(error) : 'Unknown startup error';
  const details = error as Error & { code?: unknown; syscall?: unknown };
  const parts = [error.name || 'Error'];
  for (const key of ['code', 'syscall'] as const) {
    const value = details[key];
    if (typeof value === 'string' || typeof value === 'number') parts.push(`${key}=${value}`);
  }
  if (error.message) parts.push(error.message);
  return redact(parts.join(': '));
}

export async function retryStartup<T>(fn: () => Promise<T>, options: {
  attempts?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  onRetry?: (attempt: number, error: unknown, delayMs: number) => void;
} = {}): Promise<T> {
  const { attempts = 4, baseDelayMs = 1000,
    sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)), onRetry } = options;
  if (!Number.isInteger(attempts) || attempts < 1) throw new RangeError('attempts must be a positive integer');
  if (!Number.isFinite(baseDelayMs) || baseDelayMs < 0) throw new RangeError('baseDelayMs must be non-negative and finite');
  for (let attempt = 1; ; attempt++) {
    try { return await fn(); }
    catch (error) {
      if (attempt >= attempts) throw error;
      const delayMs = baseDelayMs * 2 ** (attempt - 1);
      onRetry?.(attempt, error, delayMs);
      await sleep(delayMs);
    }
  }
}

export function startCleanupTimer(repo: Pick<Repository, 'deleteExpiredSessions' | 'deleteExpiredMagicLinks'>, options: {
  intervalMs?: number;
  now?: () => Date;
  onError?: (error: unknown) => void;
} = {}): () => void {
  const { intervalMs = 24 * 60 * 60 * 1000, now = () => new Date(), onError } = options;
  const cleanup = async () => {
    const cutoff = now();
    // One failed table cleanup must not prevent the other from running.
    await Promise.all((['deleteExpiredSessions', 'deleteExpiredMagicLinks'] as const).map(async method => {
      try { await repo[method](cutoff); }
      catch (error) {
        try { onError?.(error); } catch { /* A logging failure must not reject a background task. */ }
      }
    }));
  };
  void cleanup();
  const timer = setInterval(() => { void cleanup(); }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
