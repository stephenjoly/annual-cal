import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { MiddlewareHandler } from 'hono';
import { getEligibleYears, getServerEligibleYears, isBlankEntry, isEntry, sanitizeEntry, validDate } from '../../shared/calendar.js';
import type { Entry, EntriesResponse, PlansResponse } from '../../shared/calendar.js';
import { PlanExistsError } from '../repository.js';
import type { Repository, UserRecord } from '../repository.js';

export type PlansAuthEnv = { Variables: { user: UserRecord; sessionTokenHash: string } };
export interface PlansRouteOptions {
  repo: Repository;
  requireAuth: MiddlewareHandler<PlansAuthEnv>;
  now?: () => Date;
}

const invalidJson = Symbol('invalid JSON');
async function readJson(request: { json(): Promise<unknown> }): Promise<unknown> {
  try { return await request.json(); } catch { return invalidJson; }
}
function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
function validEntry(value: unknown): value is Entry {
  return isEntry(value) && value.notes.length <= 10_000;
}
function cleanEntry(entry: Entry): Entry {
  return sanitizeEntry({ ...entry, label: entry.label.trim(), notes: entry.notes.trim() });
}
function parseYear(value: string): number | null {
  return /^\d{4}$/.test(value) && Number(value) > 0 ? Number(value) : null;
}

export function createPlansRoutes({ repo, requireAuth, now = () => new Date() }: PlansRouteOptions): Hono<PlansAuthEnv> {
  const plansApp = new Hono<PlansAuthEnv>();
  // Bound streamed requests before authentication or any body parsing.
  plansApp.use('*', async (c, next) => {
    const path = c.req.path.replace(/^\/api(?=\/)/, '');
    const maxSize = c.req.method === 'POST' && path === '/plans/import' ? 2 * 1024 * 1024
      : c.req.method === 'POST' && path === '/plans' ? 512 * 1024
      : (c.req.method === 'PATCH' && path === '/me/last-viewed')
        || (c.req.method === 'PUT' && /^\/plans\/[^/]+\/entries\/[^/]+$/.test(path)) ? 64 * 1024 : null;
    if (maxSize !== null) return bodyLimit({ maxSize, onError: ctx => ctx.json({ error: 'Request body too large.' }, 413) })(c, next);
    await next();
  });
  plansApp.use('*', requireAuth);

  plansApp.get('/plans', async c => {
    const user = c.get('user');
    const response: PlansResponse = {
      plans: await repo.listPlans(user.id), lastViewedPlanId: user.lastViewedPlanId,
      eligibleYears: getEligibleYears(now()),
    };
    return c.json(response);
  });

  plansApp.post('/plans', async c => {
    const body = await readJson(c.req);
    if (body === invalidJson) return c.json({ error: 'Invalid JSON body.' }, 400);
    if (!isObject(body) || !Number.isInteger(body.year) || !getServerEligibleYears(now()).includes(body.year as number)) {
      return c.json({ error: 'You can only create a plan for this year or next year.' }, 400);
    }
    const year = body.year as number;
    let entries: Record<string, Entry> | undefined;
    if (Object.hasOwn(body, 'entries')) {
      if (!isObject(body.entries) || Object.keys(body.entries).length > 400) return c.json({ error: 'Invalid entry data.' }, 400);
      entries = {};
      for (const [date, entry] of Object.entries(body.entries)) {
        if (!validDate(date) || Number(date.slice(0, 4)) !== year || !validEntry(entry)) {
          return c.json({ error: 'Invalid entry data.' }, 400);
        }
        entries[date] = cleanEntry(entry);
      }
    }
    try {
      const plan = await repo.createPlan(c.get('user').id, year, entries);
      return c.json({ plan, lastViewedPlanId: plan.id }, 201);
    } catch (error) {
      if (error instanceof PlanExistsError) return c.json({ error: 'You already have a plan for this year.' }, 409);
      throw error;
    }
  });

  plansApp.post('/plans/import', async c => {
    const body = await readJson(c.req);
    if (body === invalidJson) return c.json({ error: 'Invalid JSON body.' }, 400);
    if (!isObject(body) || !isObject(body.entries) || Object.keys(body.entries).length > 1000) {
      return c.json({ error: 'Invalid entry data in import.' }, 400);
    }
    const eligibleYears = getServerEligibleYears(now());
    const entriesByYear = new Map<number, Record<string, Entry>>();
    for (const [date, entry] of Object.entries(body.entries)) {
      if (!validDate(date) || !validEntry(entry)) return c.json({ error: 'Invalid entry data in import.' }, 400);
      const year = Number(date.slice(0, 4));
      if (!eligibleYears.includes(year) || isBlankEntry(entry)) continue;
      const entries = entriesByYear.get(year) ?? {};
      entries[date] = cleanEntry(entry);
      entriesByYear.set(year, entries);
    }
    if (!entriesByYear.size) return c.json({ error: 'No valid entries to import for this year or next year.' }, 400);
    const currentYear = getEligibleYears(now())[0];
    const preferredYear = entriesByYear.has(currentYear) ? currentYear : Math.max(...entriesByYear.keys());
    return c.json(await repo.importLocalEntries(c.get('user').id, entriesByYear, preferredYear));
  });

  plansApp.patch('/me/last-viewed', async c => {
    const body = await readJson(c.req);
    if (body === invalidJson) return c.json({ error: 'Invalid JSON body.' }, 400);
    if (!isObject(body) || typeof body.planId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.planId)) {
      return c.json({ error: 'Invalid plan ID.' }, 400);
    }
    if (!await repo.setLastViewedPlan(c.get('user').id, body.planId)) return c.json({ error: 'Plan not found.' }, 404);
    return c.json({ lastViewedPlanId: body.planId });
  });

  plansApp.delete('/plans/:year', async c => {
    const year = parseYear(c.req.param('year'));
    if (year === null) return c.json({ error: 'Invalid plan year.' }, 400);
    const result = await repo.deletePlanByYear(c.get('user').id, year);
    if (!result.deleted) return c.json({ error: 'Plan not found.' }, 404);
    return c.json({ deleted: true, nextLastViewedPlanId: result.nextLastViewedPlanId });
  });

  plansApp.get('/plans/:year/entries', async c => {
    const year = parseYear(c.req.param('year'));
    if (year === null) return c.json({ error: 'Invalid plan year.' }, 400);
    const plan = await repo.getPlanByYear(c.get('user').id, year);
    if (!plan) return c.json({ error: 'Plan not found.' }, 404);
    const response: EntriesResponse = { plan, entries: await repo.getPlanEntries(plan.id) };
    return c.json(response);
  });

  plansApp.put('/plans/:year/entries/:date', async c => {
    const year = parseYear(c.req.param('year'));
    if (year === null) return c.json({ error: 'Invalid plan year.' }, 400);
    const date = c.req.param('date');
    if (!validDate(date) || Number(date.slice(0, 4)) !== year) return c.json({ error: 'Date does not belong to this plan year.' }, 400);
    const body = await readJson(c.req);
    if (body === invalidJson) return c.json({ error: 'Invalid JSON body.' }, 400);
    if (!isObject(body) || (body.entry !== null && !validEntry(body.entry))) return c.json({ error: 'Invalid entry data.' }, 400);
    const plan = await repo.getPlanByYear(c.get('user').id, year);
    if (!plan) return c.json({ error: 'Plan not found.' }, 404);
    await repo.upsertOrDeleteEntry(plan.id, date, body.entry === null ? null : cleanEntry(body.entry as Entry));
    return c.json({ ok: true });
  });

  return plansApp;
}
