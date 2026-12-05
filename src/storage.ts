import { demoEntries } from './demo';

export type Category = 'Personal' | 'Work' | 'Travel' | 'Family' | 'Celebrations';
export type Entry = { label: string; notes: string; category: Category | null };

const categories: Category[] = ['Personal', 'Work', 'Travel', 'Family', 'Celebrations'];
const storageKey = (demo: boolean) => demo ? 'annual-cal:demo:v1' : 'annual-cal:personal:v1';

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isEntry(value: unknown): value is Entry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<Entry>;
  return typeof entry.label === 'string' && entry.label.length <= 16
    && typeof entry.notes === 'string'
    && (entry.category === null || categories.includes(entry.category as Category));
}

export function loadEntries(demo: boolean): Record<string, Entry> {
  try {
    return readEntries(demo);
  } catch {
    // Opening the calendar still works when a browser blocks storage access.
    return demo ? structuredClone(demoEntries) : {};
  }
}

function readEntries(demo: boolean): Record<string, Entry> {
  const raw = localStorage.getItem(storageKey(demo));
  if (raw === null) return demo ? structuredClone(demoEntries) : {};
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

// Save-time read/write errors propagate. The editor must keep its draft until
// this operation succeeds; demo and personal storage never share a key.
export function saveEntry(demo: boolean, date: string, entry: Entry | null): void {
  if (!validDate(date)) throw new Error('Choose a valid calendar date.');
  if (entry !== null && !isEntry(entry)) throw new Error('The entry must have a label of 16 characters or fewer and a valid category.');
  const entries = readEntries(demo);
  if (entry === null || (!entry.label.trim() && !entry.notes.trim() && entry.category === null)) delete entries[date];
  else entries[date] = { label: entry.label, notes: entry.notes, category: entry.category };
  localStorage.setItem(storageKey(demo), JSON.stringify(entries));
}
