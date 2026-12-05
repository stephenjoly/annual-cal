import { beforeEach, describe, expect, it, vi } from 'vitest';
import { demoEntries } from './demo';
import { loadEntries, saveEntry, type Entry } from './storage';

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
