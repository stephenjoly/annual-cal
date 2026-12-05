export type HolidayLocale = { enabled: boolean; country: string; state: string };
export type HolidayInfo = { name: string; type: string; substitute?: boolean };
export type LocaleOption = { code: string; name: string };
export const DEFAULT_HOLIDAY_LOCALE: HolidayLocale = { enabled: true, country: 'CA', state: 'ON' };
export type HolidayEngine = {
  getCountries(): LocaleOption[];
  getStates(country: string): LocaleOption[];
  normalizeLocale(locale: HolidayLocale): HolidayLocale;
  getHolidaysForYear(year: number, locale: HolidayLocale): Record<string, HolidayInfo[]>;
  formatLocaleLabel(locale: HolidayLocale, compact?: boolean): string;
};

export function formatLocaleFallback(locale: HolidayLocale, compact = false): string {
  if (!locale.enabled) return compact ? 'Off' : 'Holidays off';
  if (!compact && locale.country === 'CA' && locale.state === 'ON') return 'Ontario, CA';
  return locale.state ? `${locale.country} · ${locale.state}` : locale.country;
}

let enginePromise: Promise<HolidayEngine> | undefined;

export function loadHolidayEngine(): Promise<HolidayEngine> {
  return enginePromise ??= createHolidayEngine().catch(error => {
    enginePromise = undefined;
    throw error;
  });
}

async function createHolidayEngine(): Promise<HolidayEngine> {
  const { default: Holidays } = await import('date-holidays');
  const catalog = new Holidays({ languages: 'en' });
  const options = (values: Record<string, string> | undefined): LocaleOption[] =>
    Object.entries(values ?? {}).map(([code, name]) => ({ code, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const getCountries = () => options(catalog.getCountries('en'));
  const getStates = (country: string) => options(catalog.getStates(country, 'en'));
  const normalizeLocale = (locale: HolidayLocale): HolidayLocale => {
    const country = getCountries().find(option => option.code === locale.country.trim().toUpperCase())?.code;
    if (!country) return { ...DEFAULT_HOLIDAY_LOCALE, enabled: locale.enabled };
    const state = getStates(country).find(option => option.code.toLowerCase() === locale.state.trim().toLowerCase())?.code ?? '';
    return { enabled: locale.enabled, country, state };
  };
  return {
    getCountries,
    getStates,
    normalizeLocale,
    getHolidaysForYear(year, locale) {
      if (!locale.enabled || !Number.isInteger(year) || year < 1 || year > 9999) return {};
      const normalized = normalizeLocale(locale);
      const holidays = new Holidays(normalized.country, normalized.state, { languages: 'en', types: ['public', 'bank', 'optional'] });
      const result: Record<string, HolidayInfo[]> = {};
      for (const holiday of holidays.getHolidays(year)) {
        // Ontario's Civic Holiday is optional in the data. Keep this familiar
        // regional holiday without including optional observances worldwide.
        const civicHoliday = normalized.country === 'CA' && normalized.state === 'ON'
          && holiday.type === 'optional' && holiday.name === 'Civic Holiday';
        if (holiday.type !== 'public' && holiday.type !== 'bank' && !civicHoliday) continue;
        // The source date is local to the holiday's jurisdiction, not the viewer.
        const date = holiday.date.slice(0, 10);
        if (!date.startsWith(`${year}-`)) continue;
        const name = holiday.substitute && !/substitute|observed/i.test(holiday.name)
          ? `${holiday.name.trim()} (Observed)` : holiday.name.trim();
        const day = result[date] ??= [];
        if (day.some(info => info.name === name)) continue;
        day.push({ name, type: holiday.type, ...(holiday.substitute === undefined ? {} : { substitute: holiday.substitute }) });
      }
      return result;
    },
    formatLocaleLabel(locale, compact = false) {
      if (!locale.enabled) return compact ? 'Off' : 'Holidays off';
      const normalized = normalizeLocale(locale);
      const { country, state } = normalized;
      if (state) return compact ? `${country} · ${state}` : `${getStates(country).find(option => option.code === state)!.name}, ${country}`;
      return compact ? country : getCountries().find(option => option.code === country)!.name;
    },
  };
}
