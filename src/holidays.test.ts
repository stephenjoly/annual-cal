import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import Holidays from 'date-holidays';
import { DEFAULT_HOLIDAY_LOCALE, formatLocaleFallback, loadHolidayEngine, type HolidayEngine, type HolidayLocale } from './holidays';

let engine: HolidayEngine;
const ontario = { ...DEFAULT_HOLIDAY_LOCALE };
const locale = (country: string, state = ''): HolidayLocale => ({ enabled: true, country, state });

beforeAll(async () => { engine = await loadHolidayEngine(); });
afterEach(() => vi.restoreAllMocks());

describe('holiday engine', () => {
  it('caches both the loading promise and engine singleton', async () => {
    expect(loadHolidayEngine()).toBe(loadHolidayEngine());
    expect(await loadHolidayEngine()).toBe(engine);
  });

  it('lists English countries and subdivisions in name order', () => {
    const countries = engine.getCountries();
    expect(countries).toContainEqual({ code: 'CA', name: 'Canada' });
    expect(countries).toEqual([...countries].sort((a, b) => a.name.localeCompare(b.name, 'en')));
    expect(engine.getStates('CA')).toContainEqual({ code: 'ON', name: 'Ontario' });
    expect(engine.getStates('GB')).toContainEqual({ code: 'ENG', name: 'England' });
    expect(engine.getStates('XX')).toEqual([]);
  });

  it('returns exact Ontario 2027 public/bank holidays plus the regional Civic Holiday', () => {
    const expected = [
      ['2027-01-01', 'New Year’s Day'],
      ['2027-02-15', 'Family Day'],
      ['2027-03-26', 'Good Friday'],
      ['2027-03-29', 'Easter Monday'],
      ['2027-05-24', 'Victoria Day'],
      ['2027-07-01', 'Canada Day'],
      ['2027-08-02', 'Civic Holiday'],
      ['2027-09-06', 'Labour Day'],
      ['2027-10-11', 'Thanksgiving'],
      ['2027-12-25', 'Christmas Day'],
      ['2027-12-26', 'Boxing Day'],
    ];
    expect(engine.getHolidaysForYear(2027, ontario)).toEqual(Object.fromEntries(expected.map(([date, name]) =>
      [date, [{ name, type: name === 'Civic Holiday' ? 'optional' : 'public' }]])));
  });

  it('recomputes Ontario holidays for each active annual plan year', () => {
    const days2026 = engine.getHolidaysForYear(2026, ontario);
    const days2027 = engine.getHolidaysForYear(2027, ontario);
    expect(days2026['2026-02-16']).toEqual([{ name: 'Family Day', type: 'public' }]);
    expect(days2026['2026-04-03']).toEqual([{ name: 'Good Friday', type: 'public' }]);
    expect(days2027['2027-02-15']).toEqual([{ name: 'Family Day', type: 'public' }]);
    expect(days2027['2027-03-26']).toEqual([{ name: 'Good Friday', type: 'public' }]);
    expect(Object.keys(days2026).every(date => date.startsWith('2026-'))).toBe(true);
    expect(Object.keys(days2027).every(date => date.startsWith('2027-'))).toBe(true);
    expect(engine.getHolidaysForYear(2026, ontario)).toEqual(days2026);
  });

  it('supports national Canada without Ontario-only holidays', () => {
    expect(engine.getHolidaysForYear(2027, locale('CA'))).toEqual({
      '2027-01-01': [{ name: 'New Year’s Day', type: 'public' }],
      '2027-03-26': [{ name: 'Good Friday', type: 'public' }],
      '2027-07-01': [{ name: 'Canada Day', type: 'public' }],
      '2027-09-06': [{ name: 'Labour Day', type: 'public' }],
      '2027-12-25': [{ name: 'Christmas Day', type: 'public' }],
    });
  });

  it('supports US states, multiple holidays per date, and source substitute labels', () => {
    const days = engine.getHolidaysForYear(2027, locale('US', 'NY'));
    expect(days['2027-02-12']).toEqual([{ name: 'Lincoln’s Birthday', type: 'public' }]);
    expect(days['2027-02-15'].map(day => day.name)).toEqual(['Susan B. Anthony Day', 'Washington’s Birthday']);
    expect(days['2027-07-05']).toEqual([{ name: 'Independence Day (substitute day)', type: 'public', substitute: true }]);
    expect(days['2027-12-31']).toEqual([{ name: 'New Year’s Day (substitute day)', type: 'public', substitute: true }]);
  });

  it('supports UK nations and weekend substitutes', () => {
    const days = engine.getHolidaysForYear(2027, locale('GB', 'ENG'));
    expect(days['2027-08-30']).toEqual([{ name: 'Summer bank holiday', type: 'public' }]);
    expect(days['2027-12-27']).toEqual([{ name: 'Christmas Day (substitute day)', type: 'public', substitute: true }]);
    expect(days['2027-12-28']).toEqual([{ name: 'Boxing Day (substitute day)', type: 'public', substitute: true }]);
  });

  it('normalizes invalid country to the default and invalid state to national only', () => {
    expect(engine.normalizeLocale(locale('XX', 'NY'))).toEqual(ontario);
    expect(engine.normalizeLocale({ enabled: false, country: 'XX', state: '' })).toEqual({ ...ontario, enabled: false });
    expect(engine.normalizeLocale(locale('US', 'NOPE'))).toEqual(locale('US'));
    expect(engine.normalizeLocale(locale(' ca ', ' on '))).toEqual(ontario);
    expect(engine.getHolidaysForYear(2027, locale('XX'))).toEqual(engine.getHolidaysForYear(2027, ontario));
    expect(engine.getHolidaysForYear(2027, locale('CA', 'NOPE'))).toEqual(engine.getHolidaysForYear(2027, locale('CA')));
  });

  it('returns no holidays when disabled or the year is invalid without querying holiday data', () => {
    const spy = vi.spyOn(Holidays.prototype, 'getHolidays');
    expect(engine.getHolidaysForYear(2027, { ...ontario, enabled: false })).toEqual({});
    for (const year of [NaN, Infinity, 2027.5, 0, 10000]) expect(engine.getHolidaysForYear(year, ontario)).toEqual({});
    expect(spy).not.toHaveBeenCalled();
  });

  it('keys by source date, filters neighboring years/types, and deduplicates names per day', () => {
    const day = { date: '2027-07-01 00:00:00', name: 'Holiday', type: 'public' as const,
      start: new Date('2027-06-30T12:00:00Z'), end: new Date('2027-07-01T12:00:00Z'), rule: '07-01' };
    vi.spyOn(Holidays.prototype, 'getHolidays').mockReturnValue([
      day, { ...day }, { ...day, name: 'Bank Holiday', type: 'bank' },
      { ...day, date: '2026-12-31 00:00:00' }, { ...day, date: '2028-01-01 00:00:00' },
      { ...day, name: 'Optional', type: 'optional' }, { ...day, name: 'School', type: 'school' },
      { ...day, name: 'Observance', type: 'observance' },
    ]);
    expect(engine.getHolidaysForYear(2027, ontario)).toEqual({
      '2027-07-01': [{ name: 'Holiday', type: 'public' }, { name: 'Bank Holiday', type: 'bank' }],
    });
  });

  it('adds an observed suffix only when a substitute has no existing label', () => {
    const day = { date: '2027-01-04 00:00:00', name: ' Holiday ', type: 'public' as const,
      start: new Date(), end: new Date(), rule: '01-04', substitute: true };
    vi.spyOn(Holidays.prototype, 'getHolidays').mockReturnValue([
      day, { ...day, name: 'Holiday (Observed)' }, { ...day, name: 'Other (SUBSTITUTE DAY)' },
      { ...day, name: 'Other (oBsErVeD)' },
    ]);
    expect(engine.getHolidaysForYear(2027, ontario)['2027-01-04']).toEqual([
      { name: 'Holiday (Observed)', type: 'public', substitute: true },
      { name: 'Other (SUBSTITUTE DAY)', type: 'public', substitute: true },
      { name: 'Other (oBsErVeD)', type: 'public', substitute: true },
    ]);
  });

  it.each([
    [ontario, 'Ontario, CA', 'CA · ON'],
    [locale('CA'), 'Canada', 'CA'],
    [locale('US', 'NY'), 'New York, US', 'US · NY'],
    [locale('GB', 'ENG'), 'England, GB', 'GB · ENG'],
    [locale('US', 'BAD'), 'United States of America', 'US'],
    [{ ...ontario, enabled: false }, 'Holidays off', 'Off'],
  ])('formats full and compact engine labels for %j', (selected, full, compact) => {
    expect(engine.formatLocaleLabel(selected)).toBe(full);
    expect(engine.formatLocaleLabel(selected, true)).toBe(compact);
  });
});

describe('synchronous fallback labels', () => {
  it.each([
    [ontario, 'Ontario, CA', 'CA · ON'],
    [locale('CA'), 'CA', 'CA'],
    [locale('US', 'NY'), 'US · NY', 'US · NY'],
    [{ ...ontario, enabled: false }, 'Holidays off', 'Off'],
  ])('formats %j before loading the engine', (selected, full, compact) => {
    expect(formatLocaleFallback(selected)).toBe(full);
    expect(formatLocaleFallback(selected, true)).toBe(compact);
  });
});


describe('holiday engine loading recovery', () => {
  it('clears a rejected chunk load so retry succeeds and caches the recovered engine', async () => {
    vi.resetModules();
    const failure = new Error('Holiday chunk temporarily unavailable');
    vi.doMock('date-holidays', () => { throw failure; });
    try {
      const isolated = await import('./holidays');
      const firstLoad = isolated.loadHolidayEngine();
      expect(isolated.loadHolidayEngine()).toBe(firstLoad);
      // Vitest wraps import-factory failures and preserves the original cause.
      await expect(firstLoad).rejects.toMatchObject({ cause: failure });

      vi.doUnmock('date-holidays');
      vi.resetModules();
      // Keep the same loader closure: recovery must clear its rejected promise.
      const retry = isolated.loadHolidayEngine();
      expect(retry).not.toBe(firstLoad);
      expect(isolated.loadHolidayEngine()).toBe(retry);
      const recovered = await retry;
      expect(recovered.getCountries()).toContainEqual({ code: 'CA', name: 'Canada' });
      expect(await isolated.loadHolidayEngine()).toBe(recovered);
    } finally {
      vi.doUnmock('date-holidays');
      vi.resetModules();
    }
  });
});
