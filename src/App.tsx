import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import {
  loadEntries,
  saveEntry,
  loadHolidayLocale,
  saveHolidayLocale,
} from "./storage";
import type { Category, Entry } from "./storage";
import { formatLocaleFallback, loadHolidayEngine } from "./holidays";
import type { HolidayEngine, HolidayInfo, HolidayLocale } from "./holidays";
import "./calendar.css";

const YEAR = 2027;
const categories: Category[] = [
  "Personal",
  "Work",
  "Travel",
  "Family",
  "Celebrations",
];
const months = Array.from({ length: 12 }, (_, m) =>
  new Date(YEAR, m, 1).toLocaleDateString("en-CA", { month: "long" }),
);
const weekdays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
type View = "Year" | "Month" | "Week";
const keyOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const dateOf = (key: string) => new Date(`${key}T12:00:00`);
const startOfWeek = (date: Date) =>
  new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() - ((date.getDay() + 6) % 7),
    12,
  );
const longDate = (date: Date) =>
  date.toLocaleDateString("en-CA", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
const emptyEntry = (): Entry => ({ label: "", notes: "", category: null });
function Arrow({ right = false }: { right?: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden="true"
    >
      <path d={right ? "m9 5 7 7-7 7" : "m15 5-7 7 7 7"} />
    </svg>
  );
}

export default function App() {
  const demo = new URLSearchParams(window.location.search).get("demo") === "1";
  const [entries, setEntries] = useState<Record<string, Entry>>(() =>
    loadEntries(demo),
  );
  const [locale, setLocale] = useState(() => loadHolidayLocale(demo));
  const [engine, setEngine] = useState<HolidayEngine | null>(null);
  const [engineFailed, setEngineFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [localeOpen, setLocaleOpen] = useState(false);
  const [localeSaveFailed, setLocaleSaveFailed] = useState(false);
  const localePicker = useRef<HTMLDivElement>(null);
  const localeTrigger = useRef<HTMLButtonElement>(null);
  const localePopover = useRef<HTMLDivElement>(null);
  const [tooltip, setTooltip] = useState<{
    date: string;
    holidays: HolidayInfo[];
    anchor: DOMRect;
  } | null>(null);
  const tooltipElement = useRef<HTMLDivElement>(null);
  const [tooltipPosition, setTooltipPosition] = useState({ left: 12, top: 0 });
  const holidaysByDate = useMemo(
    () =>
      engine && locale.enabled ? engine.getHolidaysForYear(YEAR, locale) : {},
    [engine, locale],
  );
  const holidayCount = Object.values(holidaysByDate).reduce(
    (count, holidays) => count + holidays.length,
    0,
  );
  const localeLabel = engine
    ? engine.formatLocaleLabel(locale)
    : formatLocaleFallback(locale);
  const countries = useMemo(() => engine?.getCountries() ?? [], [engine]);
  const states = useMemo(
    () => engine?.getStates(locale.country) ?? [],
    [engine, locale.country],
  );
  const [today, setToday] = useState(() => keyOf(new Date()));
  const [selected, setSelected] = useState(() =>
    new Date().getFullYear() === YEAR ? keyOf(new Date()) : `${YEAR}-01-01`,
  );
  const [view, setView] = useState<View>("Year");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Entry>(emptyEntry);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const selectedDate = dateOf(selected);
  const month = selectedDate.getMonth();
  const weekStart = startOfWeek(selectedDate);

  useEffect(() => {
    let active = true;
    setEngineFailed(false);
    loadHolidayEngine()
      .then((loaded) => {
        if (!active) return;
        setLocale((current) => {
          const normalized = loaded.normalizeLocale(current);
          return normalized.country === current.country &&
            normalized.state === current.state
            ? current
            : normalized;
        });
        setEngine(loaded);
      })
      .catch(() => {
        if (active) setEngineFailed(true);
      });
    return () => {
      active = false;
    };
  }, [loadAttempt]);

  useEffect(() => {
    if (!localeOpen) return;
    const primaryControl =
      localePopover.current?.querySelector<HTMLElement>("input, select") ??
      localePopover.current?.querySelector<HTMLElement>("button");
    primaryControl?.focus();
    const outside = (event: PointerEvent) => {
      if (!localePicker.current?.contains(event.target as Node))
        setLocaleOpen(false);
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setLocaleOpen(false);
        localeTrigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [localeOpen]);

  useEffect(() => {
    setTooltip(null);
  }, [view, locale]);
  useEffect(() => {
    const dismiss = () => setTooltip(null);
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    // Capture catches scrolls from the calendar sheet as well as the window.
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("keydown", escape);
    };
  }, []);
  useLayoutEffect(() => {
    if (!tooltip || !tooltipElement.current) return;
    const { width, height } = tooltipElement.current.getBoundingClientRect();
    const { anchor } = tooltip;
    const sheet = document.querySelector(".calendar-scroll");
    const stickyHeaderBottom =
      sheet?.querySelector(".column-head")?.getBoundingClientRect().bottom ?? 0;
    const above = anchor.top - height - 8;
    setTooltipPosition({
      left: Math.max(
        12,
        Math.min(
          anchor.left + anchor.width / 2 - width / 2,
          window.innerWidth - width - 12,
        ),
      ),
      top:
        anchor.bottom + height + 12 <= window.innerHeight
          ? anchor.bottom + 6
          : Math.max(above, stickyHeaderBottom + 4, 12),
    });
  }, [tooltip]);

  function changeLocale(next: HolidayLocale) {
    setTooltip(null);
    setLocale(next);
    setLocaleSaveFailed(!saveHolidayLocale(demo, next));
  }
  function closeLocale() {
    setLocaleOpen(false);
    localeTrigger.current?.focus();
  }
  function showHolidayTooltip(
    date: string,
    holidays: HolidayInfo[],
    anchor: HTMLElement,
  ) {
    setTooltip({ date, holidays, anchor: anchor.getBoundingClientRect() });
  }

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      setToday(keyOf(new Date()));
      const now = new Date();
      const midnight = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
      );
      timer = setTimeout(schedule, midnight.getTime() - now.getTime() + 100);
    };
    schedule();
    const refresh = () => {
      if (!document.hidden) {
        clearTimeout(timer);
        schedule();
      }
    };
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  useEffect(() => {
    if (editing && dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      dialog.current.querySelector<HTMLInputElement>("#day-label")?.focus();
    }
  }, [editing]);

  useEffect(() => {
    if (view !== "Week") return;
    const frame = requestAnimationFrame(() => {
      document
        .querySelector(
          `[data-week="${keyOf(startOfWeek(dateOf(selected)))}"] > .week-day-heading`,
        )
        ?.scrollIntoView({ block: "start", inline: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [view, selected]);

  function openEditor(key: string) {
    setLocaleOpen(false);
    setTooltip(null);
    returnFocus.current = document.activeElement as HTMLElement;
    setSelected(key);
    setDraft({ ...(entries[key] || emptyEntry()) });
    setError("");
    setEditing(key);
  }
  function closeEditor() {
    dialog.current?.close();
    setEditing(null);
    requestAnimationFrame(() => returnFocus.current?.focus());
  }
  function persist(clear = false) {
    if (!editing) return;
    const entry = clear
      ? null
      : { ...draft, label: draft.label.trim(), notes: draft.notes.trim() };
    try {
      saveEntry(demo, editing, entry);
      setEntries((previous) => {
        const next = { ...previous };
        if (entry && (entry.label || entry.notes || entry.category))
          next[editing] = entry;
        else delete next[editing];
        return next;
      });
      setStatus(`${clear ? "Cleared" : "Saved"} ${longDate(dateOf(editing))}.`);
      closeEditor();
    } catch {
      setError(
        "Your changes could not be saved in this browser. Your draft is still here. Try saving again.",
      );
    }
  }
  function moveDate(date: Date) {
    if (date.getFullYear() !== YEAR) return;
    const nextKey = keyOf(date);
    setSelected(nextKey);
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLButtonElement>(`[data-date="${nextKey}"]`)
        ?.focus(),
    );
  }
  function handleDateKey(event: KeyboardEvent<HTMLButtonElement>, date: Date) {
    let next: Date | null = null;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight")
      next = new Date(
        YEAR,
        date.getMonth(),
        date.getDate() + (event.key === "ArrowLeft" ? -1 : 1),
        12,
      );
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      const step = event.key === "ArrowUp" ? -1 : 1;
      if (view === "Year") {
        const targetMonth = date.getMonth() + step;
        next = new Date(
          YEAR,
          targetMonth,
          Math.min(
            date.getDate(),
            new Date(YEAR, targetMonth + 1, 0).getDate(),
          ),
          12,
        );
      } else
        next = new Date(YEAR, date.getMonth(), date.getDate() + step * 7, 12);
    }
    if (event.key === "Home")
      next =
        view === "Year"
          ? new Date(YEAR, date.getMonth(), 1, 12)
          : startOfWeek(date);
    if (event.key === "End")
      next =
        view === "Year"
          ? new Date(YEAR, date.getMonth() + 1, 0, 12)
          : new Date(
              YEAR,
              date.getMonth(),
              date.getDate() + 6 - ((date.getDay() + 6) % 7),
              12,
            );
    if (next) {
      event.preventDefault();
      moveDate(next);
    }
  }
  function dayButton(date: Date, compact = false) {
    const key = keyOf(date);
    const entry = entries[key];
    const dayHolidays = holidaysByDate[key];
    const isPast = key < today;
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    return (
      <button
        key={key}
        type="button"
        data-date={key}
        tabIndex={selected === key ? 0 : -1}
        className={`day-cell${compact ? " compact" : ""}${dayHolidays?.length ? " has-holiday" : ""}${weekend ? " weekend" : ""}${isPast ? " past" : ""}${key === today ? " today" : ""}${selected === key ? " selected" : ""}${entry?.category ? ` category-${entry.category.toLowerCase()}` : ""}`}
        aria-label={`${longDate(date)}${key === today ? ", today" : ""}${entry?.label ? `, ${entry.label}` : ""}${entry?.category ? `, ${entry.category}` : ""}${entry?.notes ? ", has notes" : ""}${dayHolidays?.length ? `, holiday: ${dayHolidays.map((holiday) => holiday.name).join("; ")}` : ""}. Edit day`}
        aria-current={key === today ? "date" : undefined}
        aria-describedby={tooltip?.date === key ? "holiday-tooltip" : undefined}
        onFocus={(event) => {
          setSelected(key);
          if (
            dayHolidays?.length &&
            event.currentTarget.matches(":focus-visible")
          ) {
            showHolidayTooltip(
              key,
              dayHolidays,
              event.currentTarget.querySelector<HTMLElement>(
                ".holiday-bar, .holiday-caption",
              ) ?? event.currentTarget,
            );
          }
        }}
        onBlur={() => setTooltip(null)}
        onKeyDown={(event) => handleDateKey(event, date)}
        onClick={() => openEditor(key)}
      >
        <span className="day-top">
          <span className="day-number">{date.getDate()}</span>
          <span className="day-weekday">
            {date
              .toLocaleDateString("en-CA", { weekday: "short" })
              .slice(0, compact ? 1 : 3)}
          </span>
        </span>
        {entry?.label && <span className="entry-label">{entry.label}</span>}
        {!compact && entry?.notes && (
          <span className="entry-notes">{entry.notes}</span>
        )}
        {compact ? (
          dayHolidays?.length > 0 && (
            <span
              className="holiday-bar"
              aria-hidden="true"
              onMouseEnter={(event) =>
                showHolidayTooltip(key, dayHolidays, event.currentTarget)
              }
              onMouseLeave={() => setTooltip(null)}
            >
              <span className="holiday-bar-line" />
            </span>
          )
        ) : (
          <span
            className={`holiday-caption${dayHolidays?.length ? "" : " holiday-caption-hidden"}`}
            aria-hidden="true"
            onMouseEnter={(event) =>
              dayHolidays?.length &&
              showHolidayTooltip(key, dayHolidays, event.currentTarget)
            }
            onMouseLeave={() => setTooltip(null)}
          >
            <span className="holiday-bar-line" />
            <span className="holiday-caption-text">
              {dayHolidays?.map((holiday) => holiday.name).join(" · ") ||
                "\u00a0"}
            </span>
          </span>
        )}
        {entry?.notes && compact && (
          <span className="notes-mark" aria-hidden="true">
            <svg
              width="9"
              height="9"
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
            >
              <path d="M2 2h8v6l-2 2H2zM4 4h4M4 6h3" />
            </svg>
          </span>
        )}
      </button>
    );
  }
  const monthStart = startOfWeek(new Date(YEAR, month, 1, 12));
  const monthWeeks = Math.ceil(
    (((new Date(YEAR, month, 1).getDay() + 6) % 7) +
      new Date(YEAR, month + 1, 0).getDate()) /
      7,
  );
  const weekEnd = new Date(
    weekStart.getFullYear(),
    weekStart.getMonth(),
    weekStart.getDate() + 6,
    12,
  );
  const title =
    view === "Year"
      ? `${YEAR}`
      : view === "Month"
        ? `${months[month]} ${YEAR}`
        : `${weekStart.toLocaleDateString("en-CA", { month: "short", day: "numeric" })} – ${weekEnd.toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" })}`;
  const canPrevious =
    view === "Month" ? month > 0 : keyOf(weekStart) > `${YEAR}-01-01`;
  const canNext =
    view === "Month" ? month < 11 : keyOf(weekEnd) < `${YEAR}-12-31`;
  function page(direction: number) {
    if (view === "Month")
      setSelected(
        keyOf(
          new Date(
            YEAR,
            month + direction,
            Math.min(
              selectedDate.getDate(),
              new Date(YEAR, month + direction + 1, 0).getDate(),
            ),
            12,
          ),
        ),
      );
    else {
      const next = new Date(
        YEAR,
        month,
        selectedDate.getDate() + direction * 7,
        12,
      );
      setSelected(
        next.getFullYear() < YEAR
          ? `${YEAR}-01-01`
          : next.getFullYear() > YEAR
            ? `${YEAR}-12-31`
            : keyOf(next),
      );
    }
  }

  return (
    <div className="app-shell">
      <header className="navbar">
        <a
          className="brand"
          href={demo ? "?demo=1" : "./"}
          aria-label="Annual Cal home"
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <rect x="3" y="5" width="18" height="16" rx="2" />
            <path d="M7 3v5m10-5v5M3 11h18m-13 4h3m2 0h3m-8 3h3" />
          </svg>
          Annual Cal
        </a>
        <nav aria-label="Main navigation">
          <span className="nav-active" aria-current="page">
            Calendar
          </span>
        </nav>
        <div className="header-actions">
          <div className="locale-picker" ref={localePicker}>
            <button
              type="button"
              ref={localeTrigger}
              className={`locale-trigger${locale.enabled ? "" : " holidays-disabled"}`}
              aria-haspopup="dialog"
              aria-expanded={localeOpen}
              aria-controls="locale-popover"
              aria-label={`Holiday locale: ${localeLabel}`}
              onClick={() => {
                setTooltip(null);
                setLocaleOpen(!localeOpen);
              }}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9" />
                <ellipse cx="12" cy="12" rx="4" ry="9" />
                <path d="M3 12h18" />
              </svg>
              <span className="locale-label-full">{localeLabel}</span>
              <span className="locale-label-compact">
                {engine
                  ? engine.formatLocaleLabel(locale, true)
                  : formatLocaleFallback(locale, true)}
              </span>
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                aria-hidden="true"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            {localeOpen && (
              <div
                className="locale-popover"
                id="locale-popover"
                role="dialog"
                aria-label="Holiday locale settings"
                ref={localePopover}
              >
                <div className="locale-heading">
                  <h2>Holidays &amp; locale</h2>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Close holiday locale settings"
                    onClick={closeLocale}
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      aria-hidden="true"
                    >
                      <path d="m6 6 12 12M18 6 6 18" />
                    </svg>
                  </button>
                </div>
                <label className="locale-toggle">
                  <input
                    type="checkbox"
                    checked={locale.enabled}
                    onChange={(event) =>
                      changeLocale({ ...locale, enabled: event.target.checked })
                    }
                  />
                  Show holidays on calendar
                </label>
                {!engine &&
                  (engineFailed ? (
                    <div className="locale-load-note" role="status">
                      Regions could not be loaded.{" "}
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => setLoadAttempt((attempt) => attempt + 1)}
                      >
                        Retry
                      </button>
                    </div>
                  ) : (
                    <p className="locale-load-note" role="status">
                      Loading regions…
                    </p>
                  ))}
                {engine && (
                  <>
                    <label className="locale-field" htmlFor="locale-country">
                      Country
                    </label>
                    <select
                      id="locale-country"
                      value={locale.country}
                      disabled={!locale.enabled}
                      onChange={(event) =>
                        changeLocale({
                          ...locale,
                          country: event.target.value,
                          state: "",
                        })
                      }
                    >
                      {countries.map((country) => (
                        <option key={country.code} value={country.code}>
                          {country.name}
                        </option>
                      ))}
                    </select>
                    {states.length > 0 && (
                      <>
                        <label className="locale-field" htmlFor="locale-state">
                          {locale.country === "CA"
                            ? "Province / territory"
                            : locale.country === "US"
                              ? "State"
                              : "Region"}
                        </label>
                        <select
                          id="locale-state"
                          value={locale.state}
                          disabled={!locale.enabled}
                          onChange={(event) =>
                            changeLocale({
                              ...locale,
                              state: event.target.value,
                            })
                          }
                        >
                          <option value="">National only</option>
                          {states.map((state) => (
                            <option key={state.code} value={state.code}>
                              {state.name}
                            </option>
                          ))}
                        </select>
                      </>
                    )}
                  </>
                )}
                <div className="locale-summary" aria-live="polite">
                  <span>
                    {!locale.enabled
                      ? "Holidays hidden"
                      : engine
                        ? `${holidayCount} ${holidayCount === 1 ? "holiday" : "holidays"} in ${YEAR}`
                        : "Holiday count available when regions load"}
                  </span>
                  <p>
                    {localeSaveFailed
                      ? "Could not save this preference. Try changing it again."
                      : demo
                        ? "Saved only to this demo calendar."
                        : "Saved locally until sign-in is available."}
                  </p>
                </div>
              </div>
            )}
          </div>
          <span
            className="signin"
            title="Sign-in is not available in this version"
          >
            Sign in <span className="soon">Coming soon</span>
          </span>
        </div>
      </header>
      <main>
        <div className="calendar-toolbar">
          <div className="period-heading">
            <h1>{title}</h1>
            {view !== "Year" && (
              <div className="paging">
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Previous ${view.toLowerCase()}`}
                  disabled={!canPrevious}
                  onClick={() => page(-1)}
                >
                  <Arrow />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Next ${view.toLowerCase()}`}
                  disabled={!canNext}
                  onClick={() => page(1)}
                >
                  <Arrow right />
                </button>
              </div>
            )}
          </div>
          <div className="toolbar-actions">
            {today.startsWith(`${YEAR}-`) && (
              <button
                className="today-button"
                onClick={() => {
                  setSelected(today);
                  requestAnimationFrame(() =>
                    document
                      .querySelector(`[data-date="${today}"]`)
                      ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
                  );
                }}
              >
                Today
              </button>
            )}
            <div
              className="view-switch"
              role="group"
              aria-label="Calendar view"
            >
              {(["Year", "Month", "Week"] as View[]).map((item) => (
                <button
                  type="button"
                  key={item}
                  aria-pressed={view === item}
                  className={view === item ? "active" : ""}
                  onClick={() => setView(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="calendar-meta">
          <div className="legend" aria-label="Category colors">
            {categories.map((category) => (
              <span key={category}>
                <i className={`swatch category-${category.toLowerCase()}`} />
                {category}
              </span>
            ))}
            <span
              className={!locale.enabled ? "legend-holiday-hidden" : undefined}
              aria-hidden={!locale.enabled ? true : undefined}
            >
              <i className="swatch holiday-swatch" />
              Holiday
            </span>
          </div>
          <span className="calendar-hint">
            {demo
              ? "Demo calendar · changes stay separate"
              : "Click any day to make it yours"}
          </span>
        </div>
        <section
          className={`calendar-scroll ${view.toLowerCase()}-scroll`}
          aria-label={`${view} calendar for ${title}`}
        >
          {view === "Year" && (
            <div className="year-grid">
              <div className="column-head corner">{YEAR}</div>
              {Array.from({ length: 31 }, (_, i) => (
                <div className="column-head" key={`head${i}`}>
                  {i + 1}
                </div>
              ))}
              {months.map((name, m) => (
                <div className="month-row" key={name}>
                  <div className="month-name">{name.slice(0, 3)}</div>
                  {Array.from({ length: 31 }, (_, d) =>
                    d < new Date(YEAR, m + 1, 0).getDate() ? (
                      dayButton(new Date(YEAR, m, d + 1, 12), true)
                    ) : (
                      <div
                        className="invalid-day"
                        aria-hidden="true"
                        key={`blank${d}`}
                      />
                    ),
                  )}
                </div>
              ))}
            </div>
          )}
          {view === "Month" && (
            <div
              className="month-grid"
              style={{ "--weeks": monthWeeks } as CSSProperties}
            >
              {weekdays.map((day) => (
                <div className="column-head" key={day}>
                  {day}
                </div>
              ))}
              {Array.from({ length: monthWeeks * 7 }, (_, i) => {
                const date = new Date(
                  monthStart.getFullYear(),
                  monthStart.getMonth(),
                  monthStart.getDate() + i,
                  12,
                );
                return date.getMonth() === month ? (
                  dayButton(date)
                ) : (
                  <div
                    className="invalid-day month-empty"
                    key={`empty${i}`}
                    aria-hidden="true"
                  />
                );
              })}
            </div>
          )}
          {view === "Week" && (
            <div className="week-grid">
              <div className="column-head corner">Week of</div>
              {weekdays.map((day) => (
                <div className="column-head" key={day}>
                  {day}
                </div>
              ))}
              {Array.from({ length: 53 }, (_, week) => {
                const first = startOfWeek(new Date(YEAR, 0, 1, 12));
                const rowStart = new Date(
                  first.getFullYear(),
                  first.getMonth(),
                  first.getDate() + week * 7,
                  12,
                );
                return (
                  <div
                    className="week-row"
                    data-week={keyOf(rowStart)}
                    key={keyOf(rowStart)}
                  >
                    <div className="week-day-heading">
                      {rowStart.toLocaleDateString("en-CA", {
                        month: "short",
                        day: "numeric",
                      })}
                    </div>
                    {Array.from({ length: 7 }, (_, i) => {
                      const date = new Date(
                        rowStart.getFullYear(),
                        rowStart.getMonth(),
                        rowStart.getDate() + i,
                        12,
                      );
                      return date.getFullYear() === YEAR ? (
                        dayButton(date)
                      ) : (
                        <div
                          className="invalid-day"
                          key={i}
                          aria-hidden="true"
                        />
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </section>
        <footer className="calendar-footer">
          <span>Saved on this device{demo ? " · Demo mode" : ""}</span>
        </footer>
        <p className="sr-only" role="status">
          {status}
        </p>
      </main>
      {tooltip && (
        <div
          className="holiday-tooltip"
          role="tooltip"
          id="holiday-tooltip"
          ref={tooltipElement}
          style={tooltipPosition}
        >
          {tooltip.holidays.map((holiday) => (
            <span key={holiday.name}>{holiday.name}</span>
          ))}
        </div>
      )}
      <dialog
        ref={dialog}
        className="day-editor"
        aria-labelledby="editor-title"
        onCancel={(event) => {
          event.preventDefault();
          closeEditor();
        }}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX < bounds.left ||
            event.clientX > bounds.right ||
            event.clientY < bounds.top ||
            event.clientY > bounds.bottom
          )
            closeEditor();
        }}
      >
        {editing && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              persist();
            }}
          >
            <div className="editor-heading">
              <h2 id="editor-title">
                {dateOf(editing).toLocaleDateString("en-CA", {
                  month: "long",
                  day: "numeric",
                })}
              </h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Close editor"
                onClick={closeEditor}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  aria-hidden="true"
                >
                  <path d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
            </div>
            <p className="editor-date">
              {dateOf(editing).toLocaleDateString("en-CA", {
                weekday: "long",
                year: "numeric",
              })}
            </p>
            {holidaysByDate[editing]?.length > 0 && (
              <div className="editor-holidays">
                <strong>
                  {holidaysByDate[editing].length === 1
                    ? "Holiday"
                    : "Holidays"}
                </strong>
                {holidaysByDate[editing].map((holiday) => (
                  <span key={holiday.name}>{holiday.name}</span>
                ))}
              </div>
            )}
            <div className="field-label">
              <label htmlFor="day-label">Label</label>
              <span id="label-count">{draft.label.length}/16</span>
            </div>
            <input
              autoFocus
              id="day-label"
              value={draft.label}
              maxLength={16}
              aria-describedby="label-count"
              placeholder="What’s happening?"
              onChange={(event) =>
                setDraft({ ...draft, label: event.target.value })
              }
            />
            <fieldset>
              <legend>Category</legend>
              <div className="category-options">
                {categories.map((category) => (
                  <label
                    className={`category-option category-${category.toLowerCase()}${draft.category === category ? " checked" : ""}`}
                    key={category}
                  >
                    <input
                      type="radio"
                      name="category"
                      checked={draft.category === category}
                      onChange={() => setDraft({ ...draft, category })}
                    />
                    {category}
                  </label>
                ))}
                <label
                  className={`category-option no-category${draft.category === null ? " checked" : ""}`}
                >
                  <input
                    type="radio"
                    name="category"
                    checked={draft.category === null}
                    onChange={() => setDraft({ ...draft, category: null })}
                  />
                  None
                </label>
              </div>
            </fieldset>
            <label htmlFor="day-notes">
              Notes <span className="optional">(optional)</span>
            </label>
            <textarea
              id="day-notes"
              value={draft.notes}
              rows={5}
              placeholder="A little more detail…"
              onChange={(event) =>
                setDraft({ ...draft, notes: event.target.value })
              }
            />
            {error && (
              <p className="save-error" role="alert">
                {error}
              </p>
            )}
            <div className="editor-actions">
              <button
                type="button"
                className="clear-button"
                onClick={() => persist(true)}
              >
                Clear day
              </button>
              <div>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={closeEditor}
                >
                  Cancel
                </button>
                <button type="submit" className="save-button">
                  Save day
                </button>
              </div>
            </div>
            <p className="editor-storage">
              {demo
                ? "Saved only to your demo calendar."
                : "Saved locally in this browser."}
            </p>
          </form>
        )}
      </dialog>
    </div>
  );
}
