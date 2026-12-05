import { beforeEach, describe, expect, it, vi } from 'vitest';
import { demoEntries } from './demo';
import { loadEntries, saveEntry, loadHolidayLocale, saveHolidayLocale, type Entry } from './storage';
import { DEFAULT_HOLIDAY_LOCALE } from './holidays';

const entry: Entry = { label: 'A day off', notes: 'Take a walk.', category: 'Personal' };
let data: Map<string, string>;

beforeEach(() => {
  data = new Map();
  vi.stubGlobal('localStorage', {
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => data.set(key, value)),
  });
});

describe('calendar storage', () => {
  it('starts personal calendars empty and provides synthetic demo entries without writing', () => {
    expect(loadEntries(false)).toEqual({});
    expect(loadEntries(true)).toEqual(demoEntries);
    expect(localStorage.setItem).not.toHaveBeenCalled();
    expect(Object.values(demoEntries).every(value => value.label.length <= 16)).toBe(true);
  });

  it('returns independent copies of the demo seed', () => {
    const first = loadEntries(true);
    first['2027-01-01'].label = 'Edited';
    expect(loadEntries(true)['2027-01-01'].label).toBe('A fresh start');
  });

  it('persists edits and keeps demo and personal calendars isolated', () => {
    saveEntry(false, '2027-02-01', entry);
    saveEntry(true, '2027-02-01', { ...entry, label: 'Demo day' });
    expect(loadEntries(false)).toEqual({ '2027-02-01': entry });
    expect(loadEntries(true)['2027-02-01'].label).toBe('Demo day');
    expect(loadEntries(true)['2027-01-01']).toEqual(demoEntries['2027-01-01']);
  });

  it('clears individual entries while preserving neighboring dates', () => {
    saveEntry(false, '2027-02-01', entry);
    saveEntry(false, '2027-02-02', entry);
    saveEntry(false, '2027-02-01', null);
    expect(loadEntries(false)).toEqual({ '2027-02-02': entry });
  });

  it('does not recreate a deleted demo entry after reload', () => {
    for (const date of Object.keys(demoEntries)) saveEntry(true, date, null);
    expect(loadEntries(true)).toEqual({});
    expect(loadEntries(false)).toEqual({});
  });

  it('tolerates malformed saved data and filters invalid dates and entries', () => {
    data.set('annual-cal:personal:v1', '{bad json');
    expect(loadEntries(false)).toEqual({});
    data.set('annual-cal:personal:v1', JSON.stringify({
      '2027-02-01': entry,
      '2027-02-30': entry,
      '2027-02-02': { ...entry, category: 'Unknown' },
      '2027-02-03': { ...entry, label: 'A label that is too long' },
      '2027-02-04': null,
      '__proto__': entry,
    }));
    expect(loadEntries(false)).toEqual({ '2027-02-01': entry });
  });

  it('supports notes-only entries with no category', () => {
    const notesOnly = { label: '', notes: 'Something to remember.', category: null };
    saveEntry(false, '2027-06-01', notesOnly);
    expect(loadEntries(false)['2027-06-01']).toEqual(notesOnly);
  });

  it('deletes all-blank entries while retaining category-only entries', () => {
    saveEntry(false, '2027-06-01', entry);
    saveEntry(false, '2027-06-01', { label: '  ', notes: '\n ', category: null });
    expect(loadEntries(false)).toEqual({});
    saveEntry(false, '2027-06-01', { label: '', notes: '', category: 'Travel' });
    expect(loadEntries(false)['2027-06-01'].category).toBe('Travel');
  });

  it('rejects invalid dates and oversized labels before writing', () => {
    expect(() => saveEntry(false, '2027-02-29', entry)).toThrow('valid calendar date');
    expect(() => saveEntry(false, '2028-02-29', { ...entry, label: '12345678901234567' })).toThrow('16 characters');
    expect(localStorage.setItem).not.toHaveBeenCalled();
    saveEntry(false, '2028-02-29', { ...entry, label: '1234567890123456' });
    expect(loadEntries(false)['2028-02-29'].label).toHaveLength(16);
  });

  it('propagates failed writes and leaves persisted entries unchanged', () => {
    saveEntry(false, '2027-02-01', entry);
    vi.mocked(localStorage.setItem).mockImplementation(() => { throw new Error('Storage is full'); });
    expect(() => saveEntry(false, '2027-02-01', { ...entry, label: 'New draft' })).toThrow('Storage is full');
    expect(loadEntries(false)['2027-02-01']).toEqual(entry);
    expect(() => saveEntry(false, '2027-02-01', null)).toThrow('Storage is full');
    expect(loadEntries(false)['2027-02-01']).toEqual(entry);
  });

  it('propagates blocked reads so a save cannot overwrite unread entries', () => {
    vi.mocked(localStorage.getItem).mockImplementation(() => { throw new Error('Storage blocked'); });
    expect(loadEntries(false)).toEqual({});
    expect(loadEntries(true)).toEqual(demoEntries);
    expect(() => saveEntry(false, '2027-02-01', entry)).toThrow('Storage blocked');
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });
});

describe('holiday locale storage', () => {
  it('defaults to independent Ontario locales without writing on load', () => {
    const first = loadHolidayLocale(false);
    expect(first).toEqual(DEFAULT_HOLIDAY_LOCALE);
    first.country = 'US';
    expect(loadHolidayLocale(false)).toEqual(DEFAULT_HOLIDAY_LOCALE);
    expect(loadHolidayLocale(true)).toEqual(DEFAULT_HOLIDAY_LOCALE);
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });

  it('isolates personal, demo, and entry keys, including disabled and national-only selections', () => {
    const personal = { enabled: false, country: 'US', state: 'NY' };
    const demo = { enabled: true, country: 'GB', state: '' };
    saveEntry(false, '2027-02-01', entry);
    expect(saveHolidayLocale(false, personal)).toBe(true);
    expect(saveHolidayLocale(true, demo)).toBe(true);
    expect(JSON.parse(data.get('annual-cal:personal:locale:v1')!)).toEqual(personal);
    expect(JSON.parse(data.get('annual-cal:demo:locale:v1')!)).toEqual(demo);
    expect(loadHolidayLocale(false)).toEqual(personal);
    expect(loadHolidayLocale(true)).toEqual(demo);
    expect(loadEntries(false)).toEqual({ '2027-02-01': entry });
  });

  it.each([
    '{bad json', 'null', '[]', 'true', '42', '"CA"', '{}',
    JSON.stringify({ enabled: 'true', country: 'CA', state: 'ON' }),
    JSON.stringify({ enabled: true, country: '', state: 'ON' }),
    JSON.stringify({ enabled: true, country: 'C/A', state: 'ON' }),
    JSON.stringify({ enabled: true, country: 'CA', state: 'O_N' }),
    JSON.stringify({ enabled: true, country: 'CA' }),
    JSON.stringify({ enabled: true, country: 2, state: 'ON' }),
    JSON.stringify({ enabled: true, country: 'CA', state: null }),
  ])('falls back safely for malformed data: %s', raw => {
    data.set('annual-cal:personal:locale:v1', raw);
    expect(loadHolidayLocale(false)).toEqual(DEFAULT_HOLIDAY_LOCALE);
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });

  it('normalizes codes and strips unrelated fields at save time', () => {
    const value = { enabled: true, country: ' gb ', state: ' ENG ', extra: 'discard' };
    expect(saveHolidayLocale(false, value)).toBe(true);
    expect(JSON.parse(data.get('annual-cal:personal:locale:v1')!)).toEqual({ enabled: true, country: 'GB', state: 'ENG' });
    expect(loadHolidayLocale(false)).toEqual({ enabled: true, country: 'GB', state: 'ENG' });
  });

  it('keeps syntactically valid codes for async engine validation and tolerates malformed save input', () => {
    const value = { enabled: false, country: 'XX-2', state: 'a1-2' };
    expect(saveHolidayLocale(false, value)).toBe(true);
    expect(loadHolidayLocale(false)).toEqual(value);
    expect(saveHolidayLocale(false, { ...value, country: '/' })).toBe(true);
    expect(loadHolidayLocale(false)).toEqual(DEFAULT_HOLIDAY_LOCALE);
  });

  it('survives blocked reads and failed writes without throwing or overwriting stored values', () => {
    saveHolidayLocale(false, DEFAULT_HOLIDAY_LOCALE);
    vi.mocked(localStorage.getItem).mockImplementation(() => { throw new Error('Storage blocked'); });
    expect(loadHolidayLocale(false)).toEqual(DEFAULT_HOLIDAY_LOCALE);
    expect(loadHolidayLocale(true)).toEqual(DEFAULT_HOLIDAY_LOCALE);
    vi.mocked(localStorage.setItem).mockImplementation(() => { throw new Error('Storage full'); });
    expect(saveHolidayLocale(false, { enabled: false, country: 'US', state: '' })).toBe(false);
    expect(JSON.parse(data.get('annual-cal:personal:locale:v1')!)).toEqual(DEFAULT_HOLIDAY_LOCALE);
  });

  it('survives an unavailable localStorage global', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(loadHolidayLocale(false)).toEqual(DEFAULT_HOLIDAY_LOCALE);
    expect(saveHolidayLocale(false, DEFAULT_HOLIDAY_LOCALE)).toBe(false);
  });
});
