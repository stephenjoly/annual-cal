export const CATEGORIES = ['Personal', 'Work', 'Travel', 'Family', 'Celebrations'] as const;
export type Category = typeof CATEGORIES[number];
export type Entry = { label: string; notes: string; category: Category | null };

export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
export function isEntry(value: unknown): value is Entry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entry = value as Partial<Entry>;
  return typeof entry.label === 'string' && entry.label.length <= 16
    && !entry.label.includes('\0') && typeof entry.notes === 'string' && !entry.notes.includes('\0')
    && (entry.category === null || CATEGORIES.includes(entry.category as Category));
}
export function isBlankEntry(entry: Entry): boolean {
  return !entry.label.trim() && !entry.notes.trim() && entry.category === null;
}
export function sanitizeEntry(entry: Entry): Entry {
  return { label: entry.label, notes: entry.notes, category: entry.category };
}
export function getEligibleYears(now = new Date()): [number, number] {
  const year = now.getFullYear();
  return [year, year + 1];
}
// Accept the UI year window across global timezones during the UTC year rollover.
export function getServerEligibleYears(now = new Date()): number[] {
  const offset = 14 * 3600_000;
  const years = [-offset, offset].flatMap(delta => {
    const year = new Date(now.getTime() + delta).getUTCFullYear();
    return [year, year + 1];
  });
  return [...new Set(years)].sort((a, b) => a - b);
}
export function isEligibleYear(year: number, now = new Date()): boolean {
  return getEligibleYears(now).includes(year);
}
export type UserDto = { id: string; email: string; name: string | null; avatarUrl: string | null; hasGoogle: boolean; lastViewedPlanId: string | null; createdAt: string };
export type PlanSummaryDto = { id: string; year: number; entryCount: number; createdAt: string; updatedAt: string };
export type AuthMeResponse = { user: UserDto | null; plans: PlanSummaryDto[]; eligibleYears: [number, number]; authProviders: { google: boolean; magicLink: boolean } };
export type PlansResponse = { plans: PlanSummaryDto[]; lastViewedPlanId: string | null; eligibleYears: [number, number] };
export type ImportEntriesPayload = { entries: Record<string, Entry> };
export type ImportResultDto = { plans: PlanSummaryDto[]; importedCount: number; lastViewedPlanId: string | null };
export type EntriesResponse = { plan: PlanSummaryDto; entries: Record<string, Entry> };
