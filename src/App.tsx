import { useEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { loadEntries, saveEntry } from "./storage";
import type { Category, Entry } from "./storage";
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
    const isPast = key < today;
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    return (
      <button
        key={key}
        type="button"
        data-date={key}
        tabIndex={selected === key ? 0 : -1}
        className={`day-cell${compact ? " compact" : ""}${weekend ? " weekend" : ""}${isPast ? " past" : ""}${key === today ? " today" : ""}${selected === key ? " selected" : ""}${entry?.category ? ` category-${entry.category.toLowerCase()}` : ""}`}
        aria-label={`${longDate(date)}${key === today ? ", today" : ""}${entry?.label ? `, ${entry.label}` : ""}${entry?.category ? `, ${entry.category}` : ""}${entry?.notes ? ", has notes" : ""}. Edit day`}
        aria-current={key === today ? "date" : undefined}
        onFocus={() => setSelected(key)}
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
        <span
          className="signin"
          title="Sign-in is not available in this version"
        >
          Sign in <span className="soon">Coming soon</span>
        </span>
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
                  YEAR,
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
