import { describe, expect, it } from 'vitest';
import { CATEGORIES, getEligibleYears, isBlankEntry, isEligibleYear, isEntry, sanitizeEntry, validDate } from './calendar.js';
describe('shared calendar contract', () => {
  it('validates actual calendar dates including leap days', () => {
    expect(validDate('2028-02-29')).toBe(true);
    for (const date of ['2026-02-29', '2026-04-31', '2026-1-01', 'garbage']) expect(validDate(date)).toBe(false);
  });
  it('validates entries and strips extra fields without changing user text', () => {
    const entry = { label: ' Sixteen chars  ', notes: ' notes ', category: null, extra: 'omit' };
    expect(isEntry(entry)).toBe(true);
    expect(sanitizeEntry(entry)).toEqual({ label: entry.label, notes: entry.notes, category: null });
    expect(isEntry({ ...entry, label: 'x'.repeat(17) })).toBe(false);
    expect(isEntry({ ...entry, category: 'Other' })).toBe(false);
    expect(isEntry({ label: '', notes: '' })).toBe(false);
    expect(isEntry([])).toBe(false);
    for (const category of CATEGORIES) expect(isEntry({ ...entry, category })).toBe(true);
    expect(isBlankEntry({ label: ' ', notes: '\n', category: null })).toBe(true);
    expect(isBlankEntry({ label: '', notes: '', category: 'Work' })).toBe(false);
  });
  it('rolls eligibility forward at the new year', () => {
    const now = new Date(2028, 0, 1);
    expect(getEligibleYears(now)).toEqual([2028, 2029]);
    expect(isEligibleYear(2027, now)).toBe(false);
    expect(isEligibleYear(2028, now)).toBe(true);
    expect(isEligibleYear(2029, now)).toBe(true);
  });
});

it.each(['label', 'notes'])('rejects NUL bytes in %s', field => {
  expect(isEntry({ label: '', notes: '', category: null, [field]: 'a\0b' })).toBe(false);
});
