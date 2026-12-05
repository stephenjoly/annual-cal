import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry, EntriesResponse, ImportResultDto, PlansResponse, PlanSummaryDto } from '../../shared/calendar.js';
import { InMemoryRepository } from '../repository.js';
import type { UserRecord } from '../repository.js';
import { createPlansRoutes } from './plans.js';
import type { PlansAuthEnv } from './plans.js';

const entry: Entry = { label: 'Holiday', notes: 'Time away', category: 'Travel' };
const blank: Entry = { label: '  ', notes: '\n ', category: null };
let repo: InMemoryRepository;
let user: UserRecord;
let other: UserRecord;
let app: Hono;
let currentDate: Date;

function request(path: string, method = 'GET', body?: unknown, userId: string | null = user.id) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (userId) headers['X-Test-User'] = userId;
  return app.request(`/api${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
async function create(year: number, userId = user.id): Promise<PlanSummaryDto> {
  const response = await request('/plans', 'POST', { year }, userId);
  expect(response.status).toBe(201);
  return (await response.json() as { plan: PlanSummaryDto }).plan;
}
async function entries(year = 2026): Promise<EntriesResponse> {
  const response = await request(`/plans/${year}/entries`);
  expect(response.status).toBe(200);
  return response.json() as Promise<EntriesResponse>;
}

beforeEach(async () => {
  repo = new InMemoryRepository();
  user = await repo.upsertUserFromEmail('one@example.test');
  other = await repo.upsertUserFromEmail('two@example.test');
  currentDate = new Date(2026, 5, 15);
  const requireAuth: MiddlewareHandler<PlansAuthEnv> = async (c, next) => {
    const id = c.req.header('X-Test-User');
    const authenticated = id ? await repo.findUserById(id) : null;
    if (!authenticated) return c.json({ error: 'Unauthorized.' }, 401);
    c.set('user', authenticated);
    c.set('sessionTokenHash', 'test-session');
    await next();
  };
  app = new Hono();
  app.route('/api', createPlansRoutes({ repo, requireAuth, now: () => currentDate }));
});

describe('authentication and listing', () => {
  it.each([
    ['GET', '/plans'], ['POST', '/plans'], ['POST', '/plans/import'],
    ['PATCH', '/me/last-viewed'], ['DELETE', '/plans/2026'],
    ['GET', '/plans/2026/entries'], ['PUT', '/plans/2026/entries/2026-01-01'],
  ])('requires authentication for %s %s', async (method, path) => {
    expect((await request(path, method, undefined, null)).status).toBe(401);
  });

  it('lists only the authenticated user’s plans, last-viewed ID and dynamic eligible years', async () => {
    await create(2026, other.id);
    expect(await (await request('/plans')).json()).toEqual({ plans: [], lastViewedPlanId: null, eligibleYears: [2026, 2027] });
    const first = await create(2026);
    const second = await create(2027);
    const result = await (await request('/plans')).json() as PlansResponse;
    expect(result.plans).toEqual([second, first]);
    expect(result.lastViewedPlanId).toBe(second.id);
    expect(result.eligibleYears).toEqual([2026, 2027]);
    currentDate = new Date(2027, 0, 2);
    expect((await (await request('/plans')).json() as PlansResponse).eligibleYears).toEqual([2027, 2028]);
    expect((await request('/plans', 'POST', { year: 2026 })).status).toBe(400);
    await create(2028);
  });
});

describe('plan creation', () => {
  it.each([2026, 2027])('creates an eligible %s plan and selects it', async year => {
    const response = await request('/plans', 'POST', { year });
    expect(response.status).toBe(201);
    const result = await response.json() as { plan: PlanSummaryDto; lastViewedPlanId: string };
    expect(result.plan).toMatchObject({ year, entryCount: 0 });
    expect(result.lastViewedPlanId).toBe(result.plan.id);
    expect((await repo.findUserById(user.id))?.lastViewedPlanId).toBe(result.plan.id);
  });
  it.each([2025, 2028, 2026.5, '2026', null])('rejects ineligible or invalid year %s', async year => {
    const response = await request('/plans', 'POST', { year });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'You can only create a plan for this year or next year.' });
    expect(await repo.listPlans(user.id)).toEqual([]);
  });
  it('returns 409 for duplicate plans without changing entries', async () => {
    await create(2026);
    const response = await request('/plans', 'POST', { year: 2026, entries: { '2026-01-01': entry } });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'You already have a plan for this year.' });
    expect((await entries()).entries).toEqual({});
  });
  it('creates a plan with sanitized initial entries, omitting blanks', async () => {
    const response = await request('/plans', 'POST', { year: 2026, entries: {
      '2026-01-01': { ...entry, label: ' Holiday ', notes: ' Time away ' }, '2026-01-02': blank,
    } });
    expect(response.status).toBe(201);
    expect((await entries()).entries).toEqual({ '2026-01-01': entry });
    expect((await entries()).plan.entryCount).toBe(1);
  });
  it.each([
    null, [], 'invalid', { '2027-01-01': entry }, { '2026-02-29': entry },
    { '2026-01-01': null }, { '2026-01-01': { ...entry, category: 'Other' } },
    { '2026-01-01': { ...entry, label: 'x'.repeat(17) } },
    { '2026-01-01': { ...entry, notes: 'x'.repeat(10001) } },
    Object.fromEntries(Array.from({ length: 401 }, (_, i) => [`date-${i}`, entry])),
  ])('rejects invalid initial entry maps %# before creation', async initial => {
    expect((await request('/plans', 'POST', { year: 2026, entries: initial })).status).toBe(400);
    expect(await repo.listPlans(user.id)).toEqual([]);
  });
});

describe('local import', () => {
  it('imports both eligible years in one repository operation, ignoring blanks and other years', async () => {
    const importSpy = vi.spyOn(repo, 'importLocalEntries');
    const response = await request('/plans/import', 'POST', { entries: {
      '2027-01-01': entry, '2026-01-01': entry, '2026-01-02': blank, '2025-01-01': entry,
    } });
    expect(response.status).toBe(200);
    const result = await response.json() as ImportResultDto;
    expect(result.importedCount).toBe(2);
    expect(result.plans.map(p => [p.year, p.entryCount])).toEqual([[2027, 1], [2026, 1]]);
    expect(result.lastViewedPlanId).toBe(result.plans.find(p => p.year === 2026)?.id);
    expect(importSpy).toHaveBeenCalledTimes(1);
    expect(importSpy).toHaveBeenCalledWith(user.id, new Map([
      [2027, { '2027-01-01': entry }], [2026, { '2026-01-01': entry }],
    ]), 2026);
    expect((await entries()).entries).toEqual({ '2026-01-01': entry });
    expect(await repo.listPlans(other.id)).toEqual([]);
  });
  it('selects next year when only next year has non-blank entries', async () => {
    const response = await request('/plans/import', 'POST', { entries: { '2026-01-01': blank, '2027-01-01': entry } });
    expect(response.status).toBe(200);
    const result = await response.json() as ImportResultDto;
    expect(result.plans).toHaveLength(1);
    expect(result.lastViewedPlanId).toBe(result.plans[0].id);
    expect(result.plans[0].year).toBe(2027);
  });
  it('merges into existing plans without clearing existing days', async () => {
    await repo.createPlan(user.id, 2026, { '2026-01-02': entry });
    const response = await request('/plans/import', 'POST', { entries: { '2026-01-01': entry, '2026-01-02': blank } });
    expect(response.status).toBe(200);
    expect((await entries()).entries).toEqual({ '2026-01-01': entry, '2026-01-02': entry });
    expect(await repo.listPlans(user.id)).toHaveLength(1);
  });
  it.each([null, [], {}, { entries: null }, { entries: [] }, { entries: 'bad' },
    { entries: { '2026-02-30': entry } }, { entries: { '2026-01-01': { ...entry, label: 'x'.repeat(17) } } },
    { entries: { '2026-01-01': { ...entry, category: 'Other' } } },
    { entries: { '2026-01-01': { ...entry, notes: 'x'.repeat(10001) } } },
    { entries: Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`date-${i}`, entry])) },
  ])('rejects malformed import %#', async body => {
    const response = await request('/plans/import', 'POST', body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Invalid entry data in import.' });
    expect(await repo.listPlans(user.id)).toEqual([]);
  });
  it.each([{}, { '2026-01-01': blank }, { '2025-01-01': entry }, { '2028-01-01': entry }])('rejects import with no eligible content %#', async local => {
    const response = await request('/plans/import', 'POST', { entries: local });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'No valid entries to import for this year or next year.' });
  });
  it('rejects an invalid late entry atomically, including invalid entries outside eligible years', async () => {
    const existing = await repo.createPlan(user.id, 2026, { '2026-01-01': entry });
    const importSpy = vi.spyOn(repo, 'importLocalEntries');
    const response = await request('/plans/import', 'POST', { entries: {
      '2026-01-01': { ...entry, label: 'Changed' }, '2027-01-01': entry, '2025-02-30': entry,
    } });
    expect(response.status).toBe(400);
    expect(importSpy).not.toHaveBeenCalled();
    expect(await repo.listPlans(user.id)).toEqual([existing]);
    expect((await entries()).entries).toEqual({ '2026-01-01': entry });
  });
});

describe('last-viewed selection and deletion', () => {
  it('selects an owned plan and hides other users’ plans', async () => {
    const first = await create(2026);
    await create(2027);
    const foreign = await create(2026, other.id);
    const response = await request('/me/last-viewed', 'PATCH', { planId: first.id });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ lastViewedPlanId: first.id });
    expect((await repo.findUserById(user.id))?.lastViewedPlanId).toBe(first.id);
    expect((await request('/me/last-viewed', 'PATCH', { planId: foreign.id })).status).toBe(404);
    expect((await repo.findUserById(user.id))?.lastViewedPlanId).toBe(first.id);
    expect((await request('/me/last-viewed', 'PATCH', { planId: '00000000-0000-0000-0000-000000000000' })).status).toBe(404);
  });
  it.each([undefined, '', 'not-a-uuid', 42, null])('rejects invalid plan ID %s', async planId => {
    expect((await request('/me/last-viewed', 'PATCH', { planId })).status).toBe(400);
  });
  it('deletes entries and selects a remaining plan, then null', async () => {
    const first = await create(2026);
    const second = await create(2027);
    await repo.upsertOrDeleteEntry(second.id, '2027-01-01', entry);
    let response = await request('/plans/2027', 'DELETE');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true, nextLastViewedPlanId: first.id });
    expect(await repo.getPlanEntries(second.id)).toEqual({});
    expect((await repo.findUserById(user.id))?.lastViewedPlanId).toBe(first.id);
    response = await request('/plans/2026', 'DELETE');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true, nextLastViewedPlanId: null });
    expect((await repo.findUserById(user.id))?.lastViewedPlanId).toBeNull();
    expect((await request('/plans/2026', 'DELETE')).status).toBe(404);
  });
  it('keeps the selected plan when deleting a different plan', async () => {
    await create(2026);
    const selected = await create(2027);
    expect(await (await request('/plans/2026', 'DELETE')).json()).toEqual({ deleted: true, nextLastViewedPlanId: selected.id });
  });
  it('cannot delete another user’s plan', async () => {
    const foreign = await create(2026, other.id);
    expect((await request('/plans/2026', 'DELETE')).status).toBe(404);
    expect(await repo.getPlanByYear(other.id, 2026)).toEqual(foreign);
  });
});

describe('entries', () => {
  it('loads, upserts, trims and clears with null or blank fields', async () => {
    const plan = await create(2026);
    expect(await entries()).toEqual({ plan, entries: {} });
    const path = '/plans/2026/entries/2026-01-01';
    let response = await request(path, 'PUT', { entry: { ...entry, label: ' Holiday ', notes: ' Time away ' } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect((await entries()).entries).toEqual({ '2026-01-01': entry });
    expect((await entries()).plan.entryCount).toBe(1);
    expect((await request(path, 'PUT', { entry: null })).status).toBe(200);
    expect((await entries()).entries).toEqual({});
    await request(path, 'PUT', { entry });
    expect((await request(path, 'PUT', { entry: blank })).status).toBe(200);
    expect((await entries()).entries).toEqual({});
  });
  it('keeps category-only entries and accepts limits exactly', async () => {
    await create(2026);
    const value = { label: '', notes: '', category: 'Work' };
    expect((await request('/plans/2026/entries/2026-01-01', 'PUT', { entry: value })).status).toBe(200);
    expect((await entries()).entries['2026-01-01']).toEqual(value);
    expect((await request('/plans/2026/entries/2026-01-02', 'PUT', { entry: { ...entry, label: 'x'.repeat(16), notes: 'x'.repeat(10000) } })).status).toBe(200);
  });
  it.each(['2027-01-01', '2026-02-29', '2026-13-01', '2026-1-01', 'bad'])('rejects invalid or wrong-year date %s', async date => {
    await create(2026);
    const response = await request(`/plans/2026/entries/${date}`, 'PUT', { entry });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Date does not belong to this plan year.' });
  });
  it.each([
    { ...entry, label: 'x'.repeat(17) }, { ...entry, label: ' '.repeat(17) },
    { ...entry, notes: 'x'.repeat(10001) }, { ...entry, category: 'Unknown' },
    { label: 'Incomplete' }, [], 'bad', 12,
  ])('rejects invalid entry %# without changing stored content', async value => {
    await repo.createPlan(user.id, 2026, { '2026-01-01': entry });
    expect((await request('/plans/2026/entries/2026-01-01', 'PUT', { entry: value })).status).toBe(400);
    expect((await entries()).entries).toEqual({ '2026-01-01': entry });
  });
  it('rejects a missing entry property', async () => {
    await create(2026);
    expect((await request('/plans/2026/entries/2026-01-01', 'PUT', {})).status).toBe(400);
  });
  it('hides missing and foreign plans, including from writes and clears', async () => {
    const foreign = await repo.createPlan(other.id, 2026, { '2026-01-01': entry });
    expect((await request('/plans/2026/entries')).status).toBe(404);
    expect((await request('/plans/2027/entries')).status).toBe(404);
    for (const value of [entry, null, blank]) {
      expect((await request('/plans/2026/entries/2026-01-01', 'PUT', { entry: value })).status).toBe(404);
    }
    expect(await repo.getPlanEntries(foreign.id)).toEqual({ '2026-01-01': entry });
    await create(2026);
    await request('/plans/2026/entries/2026-01-01', 'PUT', { entry: { ...entry, label: 'Mine' } });
    expect(await repo.getPlanEntries(foreign.id)).toEqual({ '2026-01-01': entry });
    expect((await entries()).entries['2026-01-01'].label).toBe('Mine');
  });
});

describe('request validation', () => {
  it.each([
    ['POST', '/plans'], ['POST', '/plans/import'], ['PATCH', '/me/last-viewed'], ['PUT', '/plans/2026/entries/2026-01-01'],
  ])('returns a useful 400 for invalid JSON on %s %s', async (method, path) => {
    for (const body of ['{', '']) {
      const response = await app.request(`/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Test-User': user.id }, body });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'Invalid JSON body.' });
    }
  });
  it.each(['26', '2026.0', '2026x', '0000', '-2026', '10000'])('rejects invalid year path %s', async year => {
    expect((await request(`/plans/${year}`, 'DELETE')).status).toBe(400);
    expect((await request(`/plans/${year}/entries`)).status).toBe(400);
    expect((await request(`/plans/${year}/entries/2026-01-01`, 'PUT', { entry })).status).toBe(400);
  });
});

it.each(['label', 'notes'])('rejects NUL in %s before any repository write', async field => {
  const value = { ...entry, [field]: 'a\0b' };
  const createSpy = vi.spyOn(repo, 'createPlan');
  const importSpy = vi.spyOn(repo, 'importLocalEntries');
  const writeSpy = vi.spyOn(repo, 'upsertOrDeleteEntry');
  expect((await request('/plans', 'POST', { year: 2026, entries: { '2026-01-01': value } })).status).toBe(400);
  expect((await request('/plans/import', 'POST', { entries: { '2026-01-01': value } })).status).toBe(400);
  expect((await request('/plans/2026/entries/2026-01-01', 'PUT', { entry: value })).status).toBe(400);
  expect(createSpy).not.toHaveBeenCalled(); expect(importSpy).not.toHaveBeenCalled(); expect(writeSpy).not.toHaveBeenCalled();
});
it.each([
  ['POST', '/plans/import', 2 * 1024 * 1024], ['POST', '/plans', 512 * 1024],
  ['PATCH', '/me/last-viewed', 64 * 1024], ['PUT', '/plans/2026/entries/2026-01-01', 64 * 1024],
] as const)('limits streamed %s %s before parsing or authentication', async (method, path, size) => {
  const response = await app.request(`/api${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: '{' + 'x'.repeat(size) });
  expect(response.status).toBe(413); expect(await response.json()).toEqual({ error: 'Request body too large.' });
});


describe('timezone-safe server year validation', () => {
  it.each([
    ['2026-06-15T12:00:00Z', [2026, 2027], [2025, 2028]],
    ['2027-01-01T02:00:00Z', [2026, 2027, 2028], [2025, 2029]],
    ['2026-12-31T12:00:00Z', [2026, 2027, 2028], [2025, 2029]],
  ])('validates creation and import at %s', async (timestamp, allowed, rejected) => {
    currentDate = new Date(timestamp);
    for (const year of rejected) {
      expect((await request('/plans', 'POST', { year })).status).toBe(400);
      expect((await request('/plans/import', 'POST', { entries: { [year + '-01-01']: entry } })).status).toBe(400);
    }
    for (const year of allowed) {
      await create(year);
      const response = await request('/plans/import', 'POST', { entries: { [year + '-01-01']: entry } });
      expect(response.status).toBe(200);
      expect((await entries(year)).entries).toEqual({ [year + '-01-01']: entry });
    }
    const listed = await (await request('/plans')).json() as PlansResponse;
    expect(listed.eligibleYears).toEqual([currentDate.getFullYear(), currentDate.getFullYear() + 1]);
    expect(listed.plans.map(plan => plan.year).sort()).toEqual(allowed);
  });

  it.each([true, false])('prefers the local current year when present (%s), otherwise the newest imported year', async includeCurrent => {
    currentDate = new Date('2027-01-01T02:00:00Z');
    const currentYear = currentDate.getFullYear();
    const years = [2026, 2027, 2028].filter(year => includeCurrent || year !== currentYear);
    const response = await request('/plans/import', 'POST', {
      entries: Object.fromEntries(years.map(year => [year + '-01-01', entry])),
    });
    expect(response.status).toBe(200);
    const result = await response.json() as ImportResultDto;
    expect(result.importedCount).toBe(years.length);
    expect(result.lastViewedPlanId).toBe(result.plans.find(plan => plan.year === (includeCurrent ? currentYear : 2028))?.id);
  });
});
