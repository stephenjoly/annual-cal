import { getDemoEntries } from './demo';
import { validDate, isEntry, isBlankEntry, getEligibleYears, type Entry } from '../shared/calendar';

export { CATEGORIES, validDate, isEntry, isBlankEntry, getEligibleYears } from '../shared/calendar';
export type { Category, Entry } from '../shared/calendar';

const storageKey = (demo: boolean) => demo ? 'annual-cal:demo:v1' : 'annual-cal:personal:v1';

export function loadEntries(demo: boolean, demoYear = new Date().getFullYear()): Record<string, Entry> {
  try {
    return readEntries(demo, demoYear);
  } catch {
    // Opening the calendar still works when a browser blocks storage access.
    return demo ? getDemoEntries(demoYear) : {};
  }
}

function readEntries(demo: boolean, demoYear = new Date().getFullYear()): Record<string, Entry> {
  const raw = localStorage.getItem(storageKey(demo));
  if (raw === null) return demo ? getDemoEntries(demoYear) : {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  return Object.fromEntries(Object.entries(parsed)
    .filter(([date, entry]) => validDate(date) && isEntry(entry))
    .map(([date, entry]) => [date, { label: entry.label, notes: entry.notes, category: entry.category }]));
}

export function summarizeLocalEntries(eligibleYears: [number, number] = getEligibleYears()): {
  totalCount: number;
  byYear: Array<{ year: number; count: number }>;
  entries: Record<string, Entry>;
} {
  const entries = Object.fromEntries(Object.entries(loadEntries(false))
    .filter(([date, entry]) => eligibleYears.includes(Number(date.slice(0, 4))) && !isBlankEntry(entry)));
  const counts = new Map<number, number>();
  for (const date of Object.keys(entries)) {
    const year = Number(date.slice(0, 4));
    counts.set(year, (counts.get(year) ?? 0) + 1);
  }
  return {
    totalCount: Object.keys(entries).length,
    byYear: [...counts].sort(([a], [b]) => a - b).map(([year, count]) => ({ year, count })),
    entries,
  };
}

export function clearPersonalEntries(): void {
  try {
    localStorage.removeItem(storageKey(false));
  } catch {
    // Cleanup is best-effort when browser storage is unavailable.
  }
}

// Save-time read/write errors propagate. The editor must keep its draft until
// this operation succeeds; demo and personal storage never share a key.
export function saveEntry(demo: boolean, date: string, entry: Entry | null): void {
  if (!validDate(date)) throw new Error('Choose a valid calendar date.');
  if (entry !== null && !isEntry(entry)) throw new Error('The entry must have a label of 16 characters or fewer and a valid category.');
  const entries = readEntries(demo, Number(date.slice(0, 4)));
  if (entry === null || isBlankEntry(entry)) delete entries[date];
  else entries[date] = { label: entry.label, notes: entry.notes, category: entry.category };
  localStorage.setItem(storageKey(demo), JSON.stringify(entries));
}
