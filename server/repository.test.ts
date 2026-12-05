import { describe, expect, it, vi } from 'vitest';
import { InMemoryRepository, PostgresRepository, PlanExistsError, toUserDto } from './repository.js';
import type { Entry } from '../shared/calendar.js';
const entry: Entry = { label: 'Holiday', notes: 'Time off', category: 'Travel' };
const blank: Entry = { label: ' ', notes: '\n', category: null };
describe('InMemoryRepository', () => {
  it('normalizes email and links Google to an existing email account', async () => {
    const repo = new InMemoryRepository();
    const emailUser = await repo.upsertUserFromEmail(' PERSON@Example.com ');
    const googleUser = await repo.upsertUserFromGoogle({ email: 'person@example.com', googleSub: 'google-1', name: 'Person', avatarUrl: 'https://example.com/a.png' });
    expect(googleUser.id).toBe(emailUser.id);
    expect(await repo.findUserByGoogleSub('google-1')).toEqual(googleUser);
    expect((await repo.upsertUserFromEmail('PERSON@example.com')).id).toBe(emailUser.id);
    expect(toUserDto(googleUser)).toMatchObject({ hasGoogle: true, email: 'person@example.com' });
    await expect(repo.upsertUserFromGoogle({ email: 'person@example.com', googleSub: 'google-2', name: null, avatarUrl: null })).rejects.toThrow('conflict');
    googleUser.name = 'Mutated';
    expect((await repo.findUserById(emailUser.id))?.name).toBe('Person');
  });
  it('recognizes Google subjects across email changes and rejects account collisions', async () => {
    const repo = new InMemoryRepository();
    const first = await repo.upsertUserFromGoogle({ email: 'first@example.com', googleSub: 'g1', name: null, avatarUrl: null });
    const changed = await repo.upsertUserFromGoogle({ email: 'new@example.com', googleSub: 'g1', name: 'New', avatarUrl: null });
    expect(changed.id).toBe(first.id);
    await repo.upsertUserFromEmail('other@example.com');
    await expect(repo.upsertUserFromGoogle({ email: 'other@example.com', googleSub: 'g1', name: null, avatarUrl: null })).rejects.toThrow();
    expect((await repo.findUserById(first.id))?.email).toBe('new@example.com');
  });
  it('consumes magic links once, including concurrent requests, and rejects expired links', async () => {
    const repo = new InMemoryRepository();
    const now = new Date('2026-01-01T00:00:00Z');
    await repo.createMagicLink({ tokenHash: 'one', email: ' PERSON@example.com ', expiresAt: new Date(+now + 1000) });
    const results = await Promise.all([repo.consumeMagicLink('one', now), repo.consumeMagicLink('one', now)]);
    expect(results.filter(Boolean)).toEqual([{ email: 'person@example.com' }]);
    await repo.createMagicLink({ tokenHash: 'expired', email: 'person@example.com', expiresAt: now });
    expect(await repo.consumeMagicLink('expired', now)).toBeNull();
    expect(await repo.consumeMagicLink('missing', now)).toBeNull();
  });
  it('enforces session expiry and supports extension, deletion and cleanup', async () => {
    const repo = new InMemoryRepository(); const u = await repo.upsertUserFromEmail('a@example.com');
    const now = new Date();
    await repo.createSession({ tokenHash: 's', userId: u.id, expiresAt: new Date(+now + 1000) });
    expect((await repo.findSessionWithUser('s', now))?.user.id).toBe(u.id);
    expect(await repo.findSessionWithUser('s', new Date(+now + 1000))).toBeNull();
    await repo.extendSession('s', new Date(+now + 5000));
    expect(await repo.findSessionWithUser('s', new Date(+now + 1000))).not.toBeNull();
    await repo.deleteExpiredSessions(new Date(+now + 5000));
    expect(await repo.findSessionWithUser('s', now)).toBeNull();
    await repo.createSession({ tokenHash: 's', userId: u.id, expiresAt: new Date(+now + 1000) });
    await repo.deleteSession('s'); expect(await repo.findSessionWithUser('s', now)).toBeNull();
  });
  it('deletes expired magic links at the cutoff while preserving active links', async () => {
    const repo = new InMemoryRepository();
    const now = new Date('2026-06-01T00:00:00Z');
    const earlier = new Date(+now - 2000);
    for (const [tokenHash, offset] of [['expired', -1000], ['boundary', 0], ['active', 1000], ['used', -1000]] as const) {
      await repo.createMagicLink({ tokenHash, email: 'person@example.com', expiresAt: new Date(+now + offset) });
    }
    await repo.consumeMagicLink('used', earlier);
    await repo.deleteExpiredMagicLinks(now);
    // Looking before expiry distinguishes actual deletion from expiry filtering.
    for (const tokenHash of ['expired', 'boundary', 'used']) {
      expect(await repo.peekMagicLink(tokenHash, earlier)).toBeNull();
      await expect(repo.createMagicLink({ tokenHash, email: 'person@example.com', expiresAt: now })).resolves.toBeUndefined();
    }
    expect(await repo.peekMagicLink('active', now)).toEqual({ email: 'person@example.com' });
    expect(await repo.consumeMagicLink('active', now)).toEqual({ email: 'person@example.com' });
    await repo.deleteExpiredMagicLinks(now);
    await expect(repo.createMagicLink({ tokenHash: 'active', email: 'person@example.com', expiresAt: now })).rejects.toThrow('Duplicate');
  });
  it('creates a unique plan per user and year and prevents cross-user selection', async () => {
    const repo = new InMemoryRepository(); const u = await repo.upsertUserFromEmail('a@example.com');
    const other = await repo.upsertUserFromEmail('b@example.com');
    const p = await repo.createPlan(u.id, 2026, { '2026-01-01': entry });
    expect(p.entryCount).toBe(1);
    expect((await repo.findUserById(u.id))?.lastViewedPlanId).toBe(p.id);
    await expect(repo.createPlan(u.id, 2026)).rejects.toBeInstanceOf(PlanExistsError);
    expect(await repo.setLastViewedPlan(other.id, p.id)).toBe(false);
    expect(await repo.getPlanByYear(other.id, 2026)).toBeNull();
    await expect(repo.createPlan(u.id, 2027, { '2026-01-01': entry })).rejects.toThrow();
    expect(await repo.getPlanByYear(u.id, 2027)).toBeNull();
  });
  it('imports atomically, merges existing plans, skips blanks, and prefers requested year', async () => {
    const repo = new InMemoryRepository(); const u = await repo.upsertUserFromEmail('a@example.com');
    const existing = await repo.createPlan(u.id, 2026, { '2026-01-01': entry });
    const result = await repo.importLocalEntries(u.id, new Map([
      [2027, { '2027-02-01': entry }], [2026, { '2026-01-02': entry, '2026-01-03': blank }],
    ]), 2026);
    expect(result.importedCount).toBe(2); expect(result.lastViewedPlanId).toBe(existing.id);
    expect(result.plans.map(p => [p.year, p.entryCount])).toEqual([[2027, 1], [2026, 2]]);
    const before = await repo.listPlans(u.id);
    await expect(repo.importLocalEntries(u.id, new Map([
      [2026, { '2026-01-04': entry }], [2028, { '2028-02-30': entry }],
    ]), 2026)).rejects.toThrow();
    expect(await repo.listPlans(u.id)).toEqual(before);
    expect((await repo.getPlanEntries(existing.id))['2026-01-04']).toBeUndefined();
  });
  it('falls back to the newest remaining year when deleting the selected plan', async () => {
    const repo = new InMemoryRepository(); const u = await repo.upsertUserFromEmail('a@example.com');
    const first = await repo.createPlan(u.id, 2026, { '2026-01-01': entry });
    const second = await repo.createPlan(u.id, 2027);
    expect(await repo.deletePlanByYear(u.id, 2027)).toEqual({ deleted: true, nextLastViewedPlanId: first.id });
    expect(await repo.getPlanEntries(second.id)).toEqual({});
    expect(await repo.deletePlanByYear(u.id, 2026)).toEqual({ deleted: true, nextLastViewedPlanId: null });
    expect(await repo.getPlanEntries(first.id)).toEqual({});
    expect(await repo.deletePlanByYear(u.id, 2026)).toEqual({ deleted: false, nextLastViewedPlanId: null });
  });
  it('preserves the selected plan when another plan is deleted', async () => {
    const repo = new InMemoryRepository(); const u = await repo.upsertUserFromEmail('a@example.com');
    await repo.createPlan(u.id, 2026); const selected = await repo.createPlan(u.id, 2027);
    expect((await repo.deletePlanByYear(u.id, 2026)).nextLastViewedPlanId).toBe(selected.id);
  });
  it('upserts and deletes entries, rejecting invalid dates and wrong-year writes', async () => {
    const repo = new InMemoryRepository(); const u = await repo.upsertUserFromEmail('a@example.com');
    const p = await repo.createPlan(u.id, 2026);
    await repo.upsertOrDeleteEntry(p.id, '2026-03-01', entry);
    expect((await repo.getPlanByYear(u.id, 2026))?.entryCount).toBe(1);
    const entries = await repo.getPlanEntries(p.id); entries['2026-03-01'].label = 'Mutated';
    expect((await repo.getPlanEntries(p.id))['2026-03-01']).toEqual(entry);
    await expect(repo.upsertOrDeleteEntry(p.id, '2026-02-30', entry)).rejects.toThrow();
    await expect(repo.upsertOrDeleteEntry(p.id, '2027-01-01', entry)).rejects.toThrow();
    await repo.upsertOrDeleteEntry(p.id, '2026-03-01', blank);
    expect(await repo.getPlanEntries(p.id)).toEqual({});
    await repo.upsertOrDeleteEntry(p.id, '2026-03-01', entry);
    await repo.upsertOrDeleteEntry(p.id, '2026-03-01', null);
    expect(await repo.getPlanEntries(p.id)).toEqual({});
  });
});

it('peeks at magic links without consuming them and rejects expired or used links', async () => {
  const repo = new InMemoryRepository(); const now = new Date('2026-06-01');
  await repo.createMagicLink({ tokenHash: 'hash', email: 'test@example.com', expiresAt: new Date(now.getTime() + 1000) });
  for (let i = 0; i < 2; i++) expect(await repo.peekMagicLink('hash', now)).toEqual({ email: 'test@example.com' });
  expect(await repo.peekMagicLink('missing', now)).toBeNull();
  expect(await repo.peekMagicLink('hash', new Date(now.getTime() + 1000))).toBeNull();
  expect(await repo.consumeMagicLink('hash', now)).toEqual({ email: 'test@example.com' });
  expect(await repo.peekMagicLink('hash', now)).toBeNull();
});

it('uses a read-only, parameterized PostgreSQL peek with expiry and single-use checks', async () => {
  const query = vi.fn().mockResolvedValueOnce({ rows: [{ email: 'test@example.com' }] }).mockResolvedValueOnce({ rows: [] });
  const repo = new PostgresRepository({ query } as unknown as import('pg').Pool);
  const now = new Date('2026-06-01');
  expect(await repo.peekMagicLink('synthetic-hash', now)).toEqual({ email: 'test@example.com' });
  expect(query).toHaveBeenCalledWith('SELECT email FROM magic_links WHERE token_hash=$1 AND used_at IS NULL AND expires_at>$2', ['synthetic-hash', now]);
  expect(await repo.peekMagicLink('used-hash', now)).toBeNull();
});

it('prunes PostgreSQL magic links with an inclusive, parameterized expiry cutoff', async () => {
  const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 2 });
  const repo = new PostgresRepository({ query } as unknown as import('pg').Pool);
  const now = new Date('2026-06-01');
  await expect(repo.deleteExpiredMagicLinks(now)).resolves.toBeUndefined();
  expect(query).toHaveBeenCalledExactlyOnceWith('DELETE FROM magic_links WHERE expires_at <= $1', [now]);
});
