import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { isBlankEntry, isEntry, sanitizeEntry, validDate } from '../shared/calendar.js';
import type { Entry, ImportResultDto, PlanSummaryDto, UserDto } from '../shared/calendar.js';

export interface UserRecord {
  id: string; email: string; name: string | null; avatarUrl: string | null;
  googleSub: string | null; lastViewedPlanId: string | null; createdAt: Date; updatedAt: Date;
}
export interface SessionRecord { tokenHash: string; userId: string; expiresAt: Date; createdAt: Date }
type GoogleInput = { email: string; googleSub: string; name: string | null; avatarUrl: string | null };
type SessionInput = { tokenHash: string; userId: string; expiresAt: Date };
type MagicInput = { tokenHash: string; email: string; expiresAt: Date };
export class PlanExistsError extends Error {
  constructor() { super('A plan already exists for this year'); this.name = 'PlanExistsError'; }
}
export interface Repository {
  healthCheck(): Promise<boolean>;
  findUserById(id: string): Promise<UserRecord | null>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserByGoogleSub(googleSub: string): Promise<UserRecord | null>;
  upsertUserFromGoogle(input: GoogleInput): Promise<UserRecord>;
  upsertUserFromEmail(email: string): Promise<UserRecord>;
  createSession(input: SessionInput): Promise<void>;
  findSessionWithUser(tokenHash: string, now: Date): Promise<{ session: SessionRecord; user: UserRecord } | null>;
  extendSession(tokenHash: string, expiresAt: Date): Promise<void>;
  deleteSession(tokenHash: string): Promise<void>;
  deleteExpiredSessions(now: Date): Promise<void>;
  deleteExpiredMagicLinks(now: Date): Promise<void>;
  createMagicLink(input: MagicInput): Promise<void>;
  peekMagicLink(tokenHash: string, now: Date): Promise<{ email: string } | null>;
  consumeMagicLink(tokenHash: string, now: Date): Promise<{ email: string } | null>;
  listPlans(userId: string): Promise<PlanSummaryDto[]>;
  getPlanByYear(userId: string, year: number): Promise<PlanSummaryDto | null>;
  createPlan(userId: string, year: number, entries?: Record<string, Entry>): Promise<PlanSummaryDto>;
  importLocalEntries(userId: string, entriesByYear: Map<number, Record<string, Entry>>, preferredYear: number): Promise<ImportResultDto>;
  setLastViewedPlan(userId: string, planId: string): Promise<boolean>;
  deletePlanByYear(userId: string, year: number): Promise<{ deleted: boolean; nextLastViewedPlanId: string | null }>;
  getPlanEntries(planId: string): Promise<Record<string, Entry>>;
  upsertOrDeleteEntry(planId: string, date: string, entry: Entry | null): Promise<void>;
}
export function toUserDto(user: UserRecord): UserDto {
  return { id: user.id, email: user.email, name: user.name, avatarUrl: user.avatarUrl,
    hasGoogle: user.googleSub !== null, lastViewedPlanId: user.lastViewedPlanId, createdAt: user.createdAt.toISOString() };
}
const normalizeEmail = (email: string) => email.trim().toLowerCase();
function validateEntries(year: number, entries: Record<string, Entry>): void {
  if (!Number.isInteger(year) || year < 1 || year > 9999) throw new Error('Invalid year');
  for (const [date, entry] of Object.entries(entries)) {
    if (!validDate(date) || Number(date.slice(0, 4)) !== year || !isEntry(entry)) throw new Error('Invalid entry');
  }
}

// Return detached records so callers cannot mutate persisted state through references.
export class InMemoryRepository implements Repository {
  private users = new Map<string, UserRecord>();
  private sessions = new Map<string, SessionRecord>();
  private magicLinks = new Map<string, MagicInput & { usedAt: Date | null }>();
  private plans = new Map<string, PlanSummaryDto & { userId: string }>();
  private entries = new Map<string, Record<string, Entry>>();
  async healthCheck() { return true; }
  async findUserById(id: string) { return structuredClone(this.users.get(id) ?? null); }
  async findUserByEmail(email: string) { return structuredClone([...this.users.values()].find(u => u.email === normalizeEmail(email)) ?? null); }
  async findUserByGoogleSub(sub: string) { return structuredClone([...this.users.values()].find(u => u.googleSub === sub) ?? null); }
  async upsertUserFromEmail(email: string): Promise<UserRecord> {
    email = normalizeEmail(email);
    const existing = [...this.users.values()].find(u => u.email === email);
    if (existing) { existing.updatedAt = new Date(); return structuredClone(existing); }
    const user: UserRecord = { id: randomUUID(), email, name: null, avatarUrl: null, googleSub: null,
      lastViewedPlanId: null, createdAt: new Date(), updatedAt: new Date() };
    this.users.set(user.id, user);
    return structuredClone(user);
  }
  async upsertUserFromGoogle(input: GoogleInput): Promise<UserRecord> {
    const email = normalizeEmail(input.email);
    const bySub = [...this.users.values()].find(u => u.googleSub === input.googleSub);
    const byEmail = [...this.users.values()].find(u => u.email === email);
    if ((bySub && byEmail && bySub.id !== byEmail.id) || (byEmail?.googleSub && byEmail.googleSub !== input.googleSub)) throw new Error('Google account conflict');
    let user = bySub ?? byEmail;
    if (!user) {
      user = { id: randomUUID(), email, name: null, avatarUrl: null, googleSub: null,
        lastViewedPlanId: null, createdAt: new Date(), updatedAt: new Date() };
      this.users.set(user.id, user);
    }
    Object.assign(user, { email, googleSub: input.googleSub, name: input.name ?? user.name, avatarUrl: input.avatarUrl ?? user.avatarUrl, updatedAt: new Date() });
    return structuredClone(user);
  }
  async createSession(input: SessionInput) {
    if (!this.users.has(input.userId) || this.sessions.has(input.tokenHash)) throw new Error('Invalid session');
    this.sessions.set(input.tokenHash, structuredClone({ ...input, createdAt: new Date() }));
  }
  async findSessionWithUser(tokenHash: string, now: Date) {
    const session = this.sessions.get(tokenHash);
    const user = session && this.users.get(session.userId);
    return session && session.expiresAt > now && user ? structuredClone({ session, user }) : null;
  }
  async extendSession(tokenHash: string, expiresAt: Date) { const s = this.sessions.get(tokenHash); if (s) s.expiresAt = new Date(expiresAt); }
  async deleteSession(tokenHash: string) { this.sessions.delete(tokenHash); }
  async deleteExpiredSessions(now: Date) { for (const [key, s] of this.sessions) if (s.expiresAt <= now) this.sessions.delete(key); }
  async deleteExpiredMagicLinks(now: Date) { for (const [key, link] of this.magicLinks) if (link.expiresAt <= now) this.magicLinks.delete(key); }
  async createMagicLink(input: MagicInput) {
    if (this.magicLinks.has(input.tokenHash)) throw new Error('Duplicate magic link');
    this.magicLinks.set(input.tokenHash, structuredClone({ ...input, email: normalizeEmail(input.email), usedAt: null }));
  }
  async peekMagicLink(tokenHash: string, now: Date) {
    const link = this.magicLinks.get(tokenHash);
    return link && !link.usedAt && link.expiresAt > now ? { email: link.email } : null;
  }
  async consumeMagicLink(tokenHash: string, now: Date) {
    const link = this.magicLinks.get(tokenHash);
    if (!link || link.usedAt || link.expiresAt <= now) return null;
    link.usedAt = new Date(now);
    return { email: link.email };
  }
  async listPlans(userId: string): Promise<PlanSummaryDto[]> {
    return [...this.plans.values()].filter(p => p.userId === userId).sort((a, b) => b.year - a.year)
      .map(({ userId: _userId, ...p }) => ({ ...p, entryCount: Object.keys(this.entries.get(p.id) ?? {}).length }));
  }
  async getPlanByYear(userId: string, year: number) { return (await this.listPlans(userId)).find(p => p.year === year) ?? null; }
  private addPlan(userId: string, year: number, entries: Record<string, Entry>): PlanSummaryDto {
    const user = this.users.get(userId);
    if (!user) throw new Error('Unknown user');
    if ([...this.plans.values()].some(p => p.userId === userId && p.year === year)) throw new PlanExistsError();
    const now = new Date().toISOString();
    const plan = { id: randomUUID(), year, entryCount: 0, createdAt: now, updatedAt: now };
    const clean = Object.fromEntries(Object.entries(entries).filter(([, e]) => !isBlankEntry(e)).map(([d, e]) => [d, sanitizeEntry(e)]));
    this.entries.set(plan.id, clean);
    plan.entryCount = Object.keys(clean).length;
    this.plans.set(plan.id, { ...plan, userId });
    user.lastViewedPlanId = plan.id; user.updatedAt = new Date();
    return { ...plan };
  }
  async createPlan(userId: string, year: number, entries: Record<string, Entry> = {}) {
    validateEntries(year, entries);
    return this.addPlan(userId, year, entries);
  }
  async importLocalEntries(userId: string, entriesByYear: Map<number, Record<string, Entry>>, preferredYear: number): Promise<ImportResultDto> {
    if (!this.users.has(userId)) throw new Error('Unknown user');
    for (const [year, entries] of entriesByYear) validateEntries(year, entries);
    // All validation precedes mutation; no awaits during this atomic section.
    let importedCount = 0;
    const imported = new Map<number, string>();
    for (const [year, entries] of entriesByYear) {
      let plan = [...this.plans.values()].find(p => p.userId === userId && p.year === year);
      if (!plan) { const created = this.addPlan(userId, year, {}); plan = this.plans.get(created.id)!; }
      const stored = this.entries.get(plan.id)!;
      for (const [date, entry] of Object.entries(entries)) {
        if (isBlankEntry(entry)) continue;
        stored[date] = sanitizeEntry(entry); importedCount++;
      }
      plan.updatedAt = new Date().toISOString(); imported.set(year, plan.id);
    }
    const user = this.users.get(userId)!;
    user.lastViewedPlanId = imported.get(preferredYear) ?? imported.values().next().value ?? user.lastViewedPlanId;
    user.updatedAt = new Date();
    return { plans: await this.listPlans(userId), importedCount, lastViewedPlanId: user.lastViewedPlanId };
  }
  async setLastViewedPlan(userId: string, planId: string) {
    const user = this.users.get(userId);
    if (!user || this.plans.get(planId)?.userId !== userId) return false;
    user.lastViewedPlanId = planId; user.updatedAt = new Date(); return true;
  }
  async deletePlanByYear(userId: string, year: number) {
    const plan = [...this.plans.values()].find(p => p.userId === userId && p.year === year);
    const user = this.users.get(userId);
    if (plan) {
      this.plans.delete(plan.id); this.entries.delete(plan.id);
      if (user?.lastViewedPlanId === plan.id) {
        user.lastViewedPlanId = [...this.plans.values()].filter(p => p.userId === userId).sort((a, b) => b.year - a.year)[0]?.id ?? null;
        user.updatedAt = new Date();
      }
    }
    return { deleted: !!plan, nextLastViewedPlanId: user?.lastViewedPlanId ?? null };
  }
  async getPlanEntries(planId: string) { return structuredClone(this.entries.get(planId) ?? {}); }
  async upsertOrDeleteEntry(planId: string, date: string, entry: Entry | null) {
    const plan = this.plans.get(planId);
    if (!plan) throw new Error('Unknown plan');
    if (!validDate(date) || Number(date.slice(0, 4)) !== plan.year || (entry !== null && !isEntry(entry))) throw new Error('Invalid entry');
    const entries = this.entries.get(planId)!;
    if (entry === null || isBlankEntry(entry)) delete entries[date]; else entries[date] = sanitizeEntry(entry);
    plan.updatedAt = new Date().toISOString();
  }
}

const userColumns = 'id, email, name, avatar_url AS "avatarUrl", google_sub AS "googleSub", last_viewed_plan_id AS "lastViewedPlanId", created_at AS "createdAt", updated_at AS "updatedAt"';
const planQuery = `SELECT p.id, p.year, count(e.date)::int AS "entryCount", p.created_at AS "createdAt", p.updated_at AS "updatedAt" FROM annual_plans p LEFT JOIN entries e ON e.plan_id=p.id`;
type PlanRow = Omit<PlanSummaryDto, 'createdAt' | 'updatedAt'> & { createdAt: Date; updatedAt: Date };
const planDto = (p: PlanRow): PlanSummaryDto => ({ ...p, createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString() });
export class PostgresRepository implements Repository {
  constructor(private pool: Pool) {}
  private async transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try { await client.query('BEGIN'); const result = await fn(client); await client.query('COMMIT'); return result; }
    catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }
  private async lockUser(client: PoolClient, id: string) {
    const result = await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [id]);
    if (!result.rowCount) throw new Error('Unknown user');
  }
  async healthCheck() { try { await this.pool.query('SELECT 1'); return true; } catch { return false; } }
  async findUserById(id: string) { return (await this.pool.query<UserRecord>(`SELECT ${userColumns} FROM users WHERE id=$1`, [id])).rows[0] ?? null; }
  async findUserByEmail(email: string) { return (await this.pool.query<UserRecord>(`SELECT ${userColumns} FROM users WHERE email=$1`, [normalizeEmail(email)])).rows[0] ?? null; }
  async findUserByGoogleSub(sub: string) { return (await this.pool.query<UserRecord>(`SELECT ${userColumns} FROM users WHERE google_sub=$1`, [sub])).rows[0] ?? null; }
  async upsertUserFromEmail(email: string) {
    return (await this.pool.query<UserRecord>(`INSERT INTO users(email) VALUES ($1) ON CONFLICT(email) DO UPDATE SET updated_at=now() RETURNING ${userColumns}`, [normalizeEmail(email)])).rows[0];
  }
  async upsertUserFromGoogle(input: GoogleInput) {
    return this.transaction(async c => {
      // Serialize identity linking with both email and Google identities, including first sign-in.
      const keys = [`email:${normalizeEmail(input.email)}`, `google:${input.googleSub}`].sort();
      for (const key of keys) await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [key]);
      const existing = await c.query<UserRecord>(`SELECT ${userColumns} FROM users WHERE google_sub=$1 OR email=$2 FOR UPDATE`, [input.googleSub, normalizeEmail(input.email)]);
      if (existing.rows.length > 1 || (existing.rows[0]?.googleSub && existing.rows[0].googleSub !== input.googleSub)) throw new Error('Google account conflict');
      if (existing.rows[0]) return (await c.query<UserRecord>(`UPDATE users SET email=$2, google_sub=$3, name=COALESCE($4, name), avatar_url=COALESCE($5, avatar_url), updated_at=now() WHERE id=$1 RETURNING ${userColumns}`, [existing.rows[0].id, normalizeEmail(input.email), input.googleSub, input.name, input.avatarUrl])).rows[0];
      // The email upsert can race this transaction; only link an account without another Google identity.
      const result = await c.query<UserRecord>(`INSERT INTO users(email, google_sub, name, avatar_url) VALUES($1,$2,$3,$4) ON CONFLICT(email) DO UPDATE SET google_sub=EXCLUDED.google_sub, name=COALESCE(EXCLUDED.name, users.name), avatar_url=COALESCE(EXCLUDED.avatar_url, users.avatar_url), updated_at=now() WHERE users.google_sub IS NULL OR users.google_sub=EXCLUDED.google_sub RETURNING ${userColumns}`, [normalizeEmail(input.email), input.googleSub, input.name, input.avatarUrl]);
      if (!result.rows[0]) throw new Error('Google account conflict');
      return result.rows[0];
    });
  }
  async createSession(input: SessionInput) { await this.pool.query('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)', [input.tokenHash, input.userId, input.expiresAt]); }
  async findSessionWithUser(tokenHash: string, now: Date) {
    const result = await this.pool.query<{ tokenHash: string; userId: string; expiresAt: Date; sessionCreatedAt: Date; user: UserRecord }>(`SELECT s.token_hash AS "tokenHash", s.user_id AS "userId", s.expires_at AS "expiresAt", s.created_at AS "sessionCreatedAt", row_to_json(u) AS "user" FROM sessions s JOIN (SELECT ${userColumns} FROM users) u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>$2`, [tokenHash, now]);
    const row = result.rows[0];
    if (!row) return null;
    return { session: { tokenHash: row.tokenHash, userId: row.userId, expiresAt: row.expiresAt, createdAt: row.sessionCreatedAt }, user: { ...row.user, createdAt: new Date(row.user.createdAt), updatedAt: new Date(row.user.updatedAt) } };
  }
  async extendSession(hash: string, expiry: Date) { await this.pool.query('UPDATE sessions SET expires_at=$2 WHERE token_hash=$1', [hash, expiry]); }
  async deleteSession(hash: string) { await this.pool.query('DELETE FROM sessions WHERE token_hash=$1', [hash]); }
  async deleteExpiredSessions(now: Date) { await this.pool.query('DELETE FROM sessions WHERE expires_at<=$1', [now]); }
  async deleteExpiredMagicLinks(now: Date) { await this.pool.query('DELETE FROM magic_links WHERE expires_at <= $1', [now]); }
  async createMagicLink(input: MagicInput) { await this.pool.query('INSERT INTO magic_links(token_hash,email,expires_at) VALUES($1,$2,$3)', [input.tokenHash, normalizeEmail(input.email), input.expiresAt]); }
  async peekMagicLink(hash: string, now: Date) { return (await this.pool.query<{ email: string }>('SELECT email FROM magic_links WHERE token_hash=$1 AND used_at IS NULL AND expires_at>$2', [hash, now])).rows[0] ?? null; }
  async consumeMagicLink(hash: string, now: Date) { return (await this.pool.query<{ email: string }>('UPDATE magic_links SET used_at=$2 WHERE token_hash=$1 AND used_at IS NULL AND expires_at>$2 RETURNING email', [hash, now])).rows[0] ?? null; }
  private async plansFor(c: Pool | PoolClient, userId: string) { return (await c.query<PlanRow>(`${planQuery} WHERE p.user_id=$1 GROUP BY p.id ORDER BY p.year DESC`, [userId])).rows.map(planDto); }
  async listPlans(userId: string) { return this.plansFor(this.pool, userId); }
  async getPlanByYear(userId: string, year: number) { return (await this.listPlans(userId)).find(p => p.year === year) ?? null; }
  private async writeEntry(c: PoolClient, planId: string, date: string, entry: Entry | null) {
    if (entry === null || isBlankEntry(entry)) await c.query('DELETE FROM entries WHERE plan_id=$1 AND date=$2', [planId, date]);
    else await c.query('INSERT INTO entries(plan_id,date,label,notes,category) VALUES($1,$2,$3,$4,$5) ON CONFLICT(plan_id,date) DO UPDATE SET label=EXCLUDED.label,notes=EXCLUDED.notes,category=EXCLUDED.category,updated_at=now()', [planId, date, entry.label, entry.notes, entry.category]);
  }
  async createPlan(userId: string, year: number, entries: Record<string, Entry> = {}) {
    validateEntries(year, entries);
    return this.transaction(async c => {
      await this.lockUser(c, userId);
      const result = await c.query<{ id: string }>('INSERT INTO annual_plans(user_id,year) VALUES($1,$2) ON CONFLICT(user_id,year) DO NOTHING RETURNING id', [userId, year]);
      const id = result.rows[0]?.id;
      if (!id) throw new PlanExistsError();
      for (const [date, entry] of Object.entries(entries)) await this.writeEntry(c, id, date, entry);
      await c.query('UPDATE users SET last_viewed_plan_id=$2, updated_at=now() WHERE id=$1', [userId, id]);
      return (await this.plansFor(c, userId)).find(p => p.id === id)!;
    });
  }
  async importLocalEntries(userId: string, entriesByYear: Map<number, Record<string, Entry>>, preferredYear: number): Promise<ImportResultDto> {
    for (const [year, entries] of entriesByYear) validateEntries(year, entries);
    return this.transaction(async c => {
      await this.lockUser(c, userId);
      let importedCount = 0;
      const imported = new Map<number, string>();
      for (const [year, entries] of entriesByYear) {
        const result = await c.query<{ id: string }>('INSERT INTO annual_plans(user_id,year) VALUES($1,$2) ON CONFLICT(user_id,year) DO UPDATE SET updated_at=now() RETURNING id', [userId, year]);
        const id = result.rows[0].id; imported.set(year, id);
        for (const [date, entry] of Object.entries(entries)) { if (!isBlankEntry(entry)) { await this.writeEntry(c, id, date, entry); importedCount++; } }
      }
      const selected = imported.get(preferredYear) ?? imported.values().next().value;
      if (selected) await c.query('UPDATE users SET last_viewed_plan_id=$2, updated_at=now() WHERE id=$1', [userId, selected]);
      const user = await c.query<{ lastViewedPlanId: string | null }>('SELECT last_viewed_plan_id AS "lastViewedPlanId" FROM users WHERE id=$1', [userId]);
      return { plans: await this.plansFor(c, userId), importedCount, lastViewedPlanId: user.rows[0].lastViewedPlanId };
    });
  }
  async setLastViewedPlan(userId: string, planId: string) {
    return this.transaction(async c => {
      // Lock the user before plans in every operation to avoid delete/switch deadlocks.
      const user = await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [userId]);
      if (!user.rowCount) return false;
      const result = await c.query('UPDATE users SET last_viewed_plan_id=$2, updated_at=now() WHERE id=$1 AND EXISTS(SELECT 1 FROM annual_plans WHERE id=$2 AND user_id=$1)', [userId, planId]);
      return !!result.rowCount;
    });
  }
  async deletePlanByYear(userId: string, year: number) {
    return this.transaction(async c => {
      const user = (await c.query<{ lastViewedPlanId: string | null }>('SELECT last_viewed_plan_id AS "lastViewedPlanId" FROM users WHERE id=$1 FOR UPDATE', [userId])).rows[0];
      if (!user) return { deleted: false, nextLastViewedPlanId: null };
      const result = await c.query<{ id: string }>('DELETE FROM annual_plans WHERE user_id=$1 AND year=$2 RETURNING id', [userId, year]);
      let next = user.lastViewedPlanId;
      if (result.rows[0]?.id === next) {
        next = (await this.plansFor(c, userId))[0]?.id ?? null;
        await c.query('UPDATE users SET last_viewed_plan_id=$2, updated_at=now() WHERE id=$1', [userId, next]);
      }
      return { deleted: !!result.rowCount, nextLastViewedPlanId: next };
    });
  }
  async getPlanEntries(planId: string) {
    const rows = (await this.pool.query<Entry & { date: string }>(`SELECT to_char(date,'YYYY-MM-DD') AS date,label,notes,category FROM entries WHERE plan_id=$1 ORDER BY date`, [planId])).rows;
    return Object.fromEntries(rows.map(({ date, ...entry }) => [date, entry]));
  }
  async upsertOrDeleteEntry(planId: string, date: string, entry: Entry | null) {
    if (!validDate(date) || (entry !== null && !isEntry(entry))) throw new Error('Invalid entry');
    await this.transaction(async c => {
      const plan = (await c.query<{ year: number }>('SELECT year FROM annual_plans WHERE id=$1 FOR UPDATE', [planId])).rows[0];
      if (!plan) throw new Error('Unknown plan');
      if (Number(date.slice(0, 4)) !== plan.year) throw new Error('Invalid entry');
      await this.writeEntry(c, planId, date, entry);
      await c.query('UPDATE annual_plans SET updated_at=now() WHERE id=$1', [planId]);
    });
  }
}
