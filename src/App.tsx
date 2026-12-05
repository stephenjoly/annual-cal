import { useEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { clearPersonalEntries, getEligibleYears, summarizeLocalEntries, loadEntries, saveEntry } from "./storage";
import type { Category, Entry } from "./storage";
import "./calendar.css";

import { createPlan, deletePlan, fetchAuthMe, fetchPlanEntries, importLocalPlanEntries, logout, savePlanEntry, updateLastViewedPlan } from './api';
import type { PlanSummaryDto, UserDto } from './api';
import { AuthModal } from './components/AuthModal';
import { OnboardingFlow } from './components/OnboardingFlow';
import { ProfilePlans } from './components/ProfilePlans';
import { YearSwitcher } from './components/YearSwitcher';
const categories: Category[] = [
  "Personal",
  "Work",
  "Travel",
  "Family",
  "Celebrations",
];
const months = Array.from({ length: 12 }, (_, m) =>
  new Date(2000, m, 1).toLocaleDateString("en-CA", { month: "long" }),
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
    loadEntries(demo, new Date().getFullYear()),
  );
  const [today, setToday] = useState(() => keyOf(new Date()));
  const [selected, setSelected] = useState(() =>
    keyOf(new Date()),
  );
  const [view, setView] = useState<View>("Year");
  const [editing, setEditing] = useState<string | null>(null);
  const editingRef = useRef<string | null>(null);
  const [editingPlan, setEditingPlan] = useState<{ id: string; year: number } | null>(null);
  const [draft, setDraft] = useState<Entry>(emptyEntry);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [user, setUser] = useState<UserDto | null>(null);
  const [plans, setPlans] = useState<PlanSummaryDto[]>([]);
  const [authLoading, setAuthLoading] = useState(!demo);
  const [authOpen, setAuthOpen] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authProviders, setAuthProviders] = useState({ google: false, magicLink: false });
  const [route, setRoute] = useState<'calendar' | 'profile'>(() => !demo && window.location.pathname === '/profile' ? 'profile' : 'calendar');
  const [saving, setSaving] = useState(false);
  const [planMutating, setPlanMutating] = useState(false);
  const planMutatingRef = useRef(false);
  const [onboardingSkippedLocal, setOnboardingSkippedLocal] = useState(false);
  const [onboardingStep, setOnboardingStep] = useState<1 | 2>(1);
  const [switchingPlan, setSwitchingPlan] = useState(false);
  const [loadedPlanId, setLoadedPlanId] = useState<string | null>(null);
  const [entriesLoading, setEntriesLoading] = useState(false);
  const [entriesError, setEntriesError] = useState('');
  const [accountError, setAccountError] = useState('');
  const [retry, setRetry] = useState(0);
  const entryRequest = useRef(0);
  const preferenceQueue = useRef<Promise<unknown>>(Promise.resolve());
  const savingRef = useRef(false);
  const currentYear = Number(today.slice(0, 4));
  const eligibleYears = getEligibleYears(dateOf(today));
  const activePlan = user ? plans.find(plan => plan.id === user.lastViewedPlanId)
    ?? plans.find(plan => plan.year === currentYear) ?? plans[0] : undefined;
  const activePlanRef = useRef(activePlan);
  activePlanRef.current = activePlan;
  const activeYear = activePlan?.year ?? currentYear;
  const calendarTabActive = route === 'calendar';
  const calendarReady = !user || (!!activePlan && loadedPlanId === activePlan.id);
  const selectedDate = dateOf(selected);
  const month = selectedDate.getMonth();
  const weekStart = startOfWeek(selectedDate);

  function navigate(next: 'calendar' | 'profile', replace = false) {
    const path = next === 'profile' ? '/profile' : '/';
    if (!demo && window.location.pathname !== path) {
      window.history[replace ? 'replaceState' : 'pushState'](null, '', path);
    }
    setRoute(next);
  }

  useEffect(() => {
    if (demo) return;
    let cancelled = false;
    const url = new URL(window.location.href);
    const code = url.searchParams.get('authError');
    if (code) {
      const messages: Record<string, string> = {
        invalid_link: 'This sign-in link has expired or already been used. Request a new link below.',
        google_failed: 'Google sign-in could not be completed. Please try again.',
        google_conflict: 'This Google account could not be linked. Sign in with your email instead.',
        google_unavailable: 'Google sign-in is currently unavailable. Try an email link instead.',
      };
      setAuthError(messages[code] ?? 'Sign-in could not be completed. Please try again.');
      setAuthOpen(true);
      url.searchParams.delete('authError');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
    void fetchAuthMe().then(result => {
      if (cancelled) return;
      setUser(result.user);
      setPlans(result.user ? result.plans : []);
      setAuthProviders(result.authProviders);
    }).catch(() => {
      // The local calendar remains usable when the account service is offline.
    }).finally(() => { if (!cancelled) setAuthLoading(false); });
    const pop = () => setRoute(window.location.pathname === '/profile' ? 'profile' : 'calendar');
    window.addEventListener('popstate', pop);
    return () => { cancelled = true; window.removeEventListener('popstate', pop); };
  }, [demo]);

  useEffect(() => {
    if (!authLoading && !demo && !user && route === 'profile') {
      navigate('calendar', true);
      setAuthOpen(true);
    }
  }, [authLoading, demo, user, route]);

  useEffect(() => { document.title = `Annual Cal — ${activeYear}`; }, [activeYear]);

  useEffect(() => {
    setOnboardingSkippedLocal(false);
    setOnboardingStep(1);
  }, [user?.id]);

  useEffect(() => {
    setSelected(activeYear === currentYear ? keyOf(new Date()) : `${activeYear}-01-01`);
  }, [activeYear, currentYear]);

  useEffect(() => {
    if (!user) {
      setEntries(loadEntries(demo, currentYear));
      setLoadedPlanId(null);
      setEntriesLoading(false);
      setEntriesError('');
    }
  }, [user?.id, demo, currentYear]);

  useEffect(() => {
    const token = ++entryRequest.current;
    if (!activePlan) return;
    const planId = activePlan.id;
    setEntriesLoading(true);
    setEntriesError('');
    void fetchPlanEntries(activePlan.year).then(result => {
      if (entryRequest.current !== token) return;
      setEntries(result.entries);
      setLoadedPlanId(planId);
      setPlans(previous => previous.map(plan => plan.id === planId ? result.plan : plan));
    }).catch(() => {
      if (entryRequest.current === token) setEntriesError('Your plan could not be loaded. Check your connection and retry.');
    }).finally(() => { if (entryRequest.current === token) setEntriesLoading(false); });
    return () => { ++entryRequest.current; };
  }, [activePlan?.id, retry]);

  function selectPlan(plan: PlanSummaryDto) {
    if (activePlan?.id !== plan.id) ++entryRequest.current;
    setUser(previous => previous ? { ...previous, lastViewedPlanId: plan.id } : previous);
    setAccountError('');
    // Preserve selection order on the server as well as in the UI.
    preferenceQueue.current = preferenceQueue.current.catch(() => {}).then(() => updateLastViewedPlan(plan.id)).catch(() => {
      setAccountError('Your plan is open, but we could not remember it for your next visit. Select it again to retry.');
    });
  }

  async function addPlan(year: number, openCalendar: boolean) {
    if (planMutatingRef.current) throw new Error('A plan is already being created. Please wait.');
    planMutatingRef.current = true;
    setPlanMutating(true);
    try {
      await preferenceQueue.current;
      const result = await createPlan(year);
      setPlans(previous => [...previous.filter(plan => plan.id !== result.plan.id), result.plan]);
      // Profile creation may finish after Calendar has opened a day editor.
      // Creation also changes the server preference, so restore it in order.
      const preservedPlan = editingRef.current !== null ? activePlanRef.current : undefined;
      if (preservedPlan) {
        preferenceQueue.current = preferenceQueue.current.catch(() => {}).then(() => updateLastViewedPlan(preservedPlan.id)).catch(() => {
          setAccountError('Your plan is open, but we could not remember it for your next visit. Select it again to retry.');
        });
      } else {
        ++entryRequest.current;
        setUser(previous => previous ? { ...previous, lastViewedPlanId: result.lastViewedPlanId } : previous);
        setEntries({});
        setLoadedPlanId(result.plan.id);
        if (openCalendar) navigate('calendar');
      }
      setStatus(`Created your ${year} annual plan.`);
    } finally {
      planMutatingRef.current = false;
      setPlanMutating(false);
    }
  }

  async function createFromSwitcher(year: number) {
    setSwitchingPlan(true);
    setAccountError('');
    try { await addPlan(year, true); }
    catch (failure) { setAccountError(failure instanceof Error ? failure.message : 'Could not create your plan. Please try again.'); }
    finally { setSwitchingPlan(false); }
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
    if (!calendarReady || entriesLoading || entriesError) return;
    if (user && (!activePlan || !key.startsWith(`${activePlan.year}-`))) return;
    returnFocus.current = document.activeElement as HTMLElement;
    setSelected(key);
    setDraft({ ...(entries[key] || emptyEntry()) });
    setError("");
    setEditingPlan(activePlan ? { id: activePlan.id, year: activePlan.year } : null);
    editingRef.current = key;
    setEditing(key);
  }
  function closeEditor() {
    if (savingRef.current) return;
    dialog.current?.close();
    editingRef.current = null;
    setEditing(null);
    setEditingPlan(null);
    requestAnimationFrame(() => returnFocus.current?.focus());
  }
  async function persist(clear = false) {
    if (!editing || savingRef.current || !calendarReady) return;
    const entry = clear
      ? null
      : { ...draft, label: draft.label.trim(), notes: draft.notes.trim() };
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      if (user) {
        if (!editingPlan || !editing.startsWith(`${editingPlan.year}-`)) throw new Error('The draft has no matching plan.');
        await savePlanEntry(editingPlan.year, editing, entry);
        const hasEntry = !!(entry && (entry.label || entry.notes || entry.category));
        const delta = Number(hasEntry) - Number(!!entries[editing]);
        setPlans(previous => previous.map(plan => plan.id === editingPlan.id
          ? { ...plan, entryCount: plan.entryCount + delta, updatedAt: new Date().toISOString() } : plan));
      } else saveEntry(demo, editing, entry);
      if (!user || activePlanRef.current?.id === editingPlan?.id) setEntries((previous) => {
        const next = { ...previous };
        if (entry && (entry.label || entry.notes || entry.category))
          next[editing] = entry;
        else delete next[editing];
        return next;
      });
      setStatus(`${clear ? "Cleared" : "Saved"} ${longDate(dateOf(editing))}.`);
      savingRef.current = false;
      closeEditor();
    } catch {
      setError(user
        ? 'Your changes could not be synced. Your draft is still here. Check your connection and try saving again.'
        : 'Your changes could not be saved in this browser. Your draft is still here. Try saving again.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }
  function moveDate(date: Date) {
    if (date.getFullYear() !== activeYear) return;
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
        activeYear,
        date.getMonth(),
        date.getDate() + (event.key === "ArrowLeft" ? -1 : 1),
        12,
      );
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      const step = event.key === "ArrowUp" ? -1 : 1;
      if (view === "Year") {
        const targetMonth = date.getMonth() + step;
        next = new Date(
          activeYear,
          targetMonth,
          Math.min(
            date.getDate(),
            new Date(activeYear, targetMonth + 1, 0).getDate(),
          ),
          12,
        );
      } else
        next = new Date(activeYear, date.getMonth(), date.getDate() + step * 7, 12);
    }
    if (event.key === "Home")
      next =
        view === "Year"
          ? new Date(activeYear, date.getMonth(), 1, 12)
          : startOfWeek(date);
    if (event.key === "End")
      next =
        view === "Year"
          ? new Date(activeYear, date.getMonth() + 1, 0, 12)
          : new Date(
              activeYear,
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
    const entry = calendarReady ? entries[key] : undefined;
    const isPast = key < today;
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    return (
      <button
        key={key}
        type="button"
        data-date={key}
        disabled={!calendarReady || entriesLoading || !!entriesError}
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
  const monthStart = startOfWeek(new Date(activeYear, month, 1, 12));
  const monthWeeks = Math.ceil(
    (((new Date(activeYear, month, 1).getDay() + 6) % 7) +
      new Date(activeYear, month + 1, 0).getDate()) /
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
      ? `${activeYear}`
      : view === "Month"
        ? `${months[month]} ${activeYear}`
        : `${weekStart.toLocaleDateString("en-CA", { month: "short", day: "numeric" })} – ${weekEnd.toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" })}`;
  const canPrevious =
    view === "Month" ? month > 0 : keyOf(weekStart) > `${activeYear}-01-01`;
  const canNext =
    view === "Month" ? month < 11 : keyOf(weekEnd) < `${activeYear}-12-31`;
  function page(direction: number) {
    if (view === "Month")
      setSelected(
        keyOf(
          new Date(
            activeYear,
            month + direction,
            Math.min(
              selectedDate.getDate(),
              new Date(activeYear, month + direction + 1, 0).getDate(),
            ),
            12,
          ),
        ),
      );
    else {
      const next = new Date(
        activeYear,
        month,
        selectedDate.getDate() + direction * 7,
        12,
      );
      setSelected(
        next.getFullYear() < activeYear
          ? `${activeYear}-01-01`
          : next.getFullYear() > activeYear
            ? `${activeYear}-12-31`
            : keyOf(next),
      );
    }
  }

  return (
    <div className="app-shell">
      <header className="navbar">
        <a
          className="brand"
          href={demo ? "/?demo=1" : "/"}
          onClick={event => { if (!demo && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); navigate('calendar'); } }}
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
          <a href={demo ? '/?demo=1' : '/'} className={calendarTabActive ? 'nav-active' : ''} aria-current={calendarTabActive ? 'page' : undefined}
            onClick={event => { if (!demo && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); navigate('calendar'); } }}>Calendar</a>
          {user && <a href="/profile" className={!calendarTabActive ? 'nav-active' : ''} aria-current={!calendarTabActive ? 'page' : undefined}
            onClick={event => { if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); navigate('profile'); } }}>Plans</a>}
        </nav>
        <div className="account-controls">
          {demo ? <><span className="demo-indicator">Demo mode</span><a href="/" className="secondary-button">Exit demo</a></>
            : user ? <button type="button" className="secondary-button account-button" title={user.email} onClick={() => navigate('profile')}>{user.name || user.email}</button>
            : !authLoading && <button type="button" className="secondary-button" onClick={() => { setAuthError(''); setAuthOpen(true); }}>Sign in</button>}
        </div>
      </header>
      <main>
        {authLoading ? <p className="quiet-loading" role="status">Opening your calendar…</p>
          : user && route === 'profile' ? <ProfilePlans user={user} plans={plans} activePlanId={activePlan?.id ?? null} eligibleYears={eligibleYears}
            onOpenPlan={plan => { selectPlan(plan); navigate('calendar'); }}
            onCreatePlan={year => addPlan(year, false)}
            onDeletePlan={async year => {
              await preferenceQueue.current;
              const result = await deletePlan(year);
              const remaining = plans.filter(plan => plan.year !== year);
              setPlans(remaining);
              setUser(previous => previous ? { ...previous, lastViewedPlanId: result.nextLastViewedPlanId } : previous);
              setStatus(`Deleted your ${year} annual plan.`);
              if (remaining.length === 0) {
                ++entryRequest.current;
                setEntries({});
                setLoadedPlanId(null);
                navigate('calendar');
              }
            }}
            onLogout={async () => {
              await preferenceQueue.current;
              await logout();
              ++entryRequest.current;
              setUser(null);
              setPlans([]);
              setEntries(loadEntries(false, currentYear));
              setAccountError('');
              navigate('calendar');
            }} onBackToCalendar={() => navigate('calendar')} />
          : user && plans.length === 0 ? <OnboardingFlow user={user} eligibleYears={eligibleYears} localSummary={summarizeLocalEntries(eligibleYears)}
            skippedLocal={onboardingSkippedLocal} step={onboardingStep} onStepChange={setOnboardingStep}
            onSkipLocalEntries={() => { setOnboardingSkippedLocal(true); setOnboardingStep(1); }}
            onCarryOver={async () => {
              const result = await importLocalPlanEntries(summarizeLocalEntries(eligibleYears).entries);
              clearPersonalEntries();
              setPlans(result.plans);
              setUser(previous => previous ? { ...previous, lastViewedPlanId: result.lastViewedPlanId } : previous);
              navigate('calendar');
            }}
            onCreateFirstPlan={async year => { await addPlan(year, true); }} />
          : <>
        <div className="calendar-toolbar">
          <div className="period-heading">
            {user && activePlan ? <YearSwitcher activeYear={activePlan.year} displayTitle={title} plans={plans} eligibleYears={eligibleYears}
              busy={switchingPlan || planMutating} onSelectPlan={selectPlan} onCreatePlan={year => void createFromSwitcher(year)} /> : <h1>{title}</h1>}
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
            {today.startsWith(`${activeYear}-`) && (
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
        {entriesLoading && <p className="plan-status" role="status">Loading your plan…</p>}
        {entriesError && <p className="save-error" role="alert">{entriesError} <button type="button" className="secondary-button" onClick={() => setRetry(value => value + 1)}>Retry</button></p>}
        <section
          aria-busy={entriesLoading}
          className={`calendar-scroll ${view.toLowerCase()}-scroll`}
          aria-label={`${view} calendar for ${title}`}
        >
          {view === "Year" && (
            <div className="year-grid">
              <div className="column-head corner">{activeYear}</div>
              {Array.from({ length: 31 }, (_, i) => (
                <div className="column-head" key={`head${i}`}>
                  {i + 1}
                </div>
              ))}
              {months.map((name, m) => (
                <div className="month-row" key={name}>
                  <div className="month-name">{name.slice(0, 3)}</div>
                  {Array.from({ length: 31 }, (_, d) =>
                    d < new Date(activeYear, m + 1, 0).getDate() ? (
                      dayButton(new Date(activeYear, m, d + 1, 12), true)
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
              {Array.from({ length: Math.ceil((Date.UTC(activeYear + 1, 0, 1) - Date.UTC(activeYear, 0, 1) + ((new Date(activeYear, 0, 1).getDay() + 6) % 7) * 86400000) / (7 * 86400000)) }, (_, week) => {
                const first = startOfWeek(new Date(activeYear, 0, 1, 12));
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
                      return date.getFullYear() === activeYear ? (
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
          <span>{demo ? 'Saved on this device · Demo mode' : user ? 'Synced to your account' : 'Saved on this device'}</span>
        </footer>
        </>}
        {accountError && <p className="save-error" role="alert">{accountError}</p>}
        <p className="sr-only" role="status">
          {status}
        </p>
      </main>
      {!demo && <AuthModal open={authOpen && !authLoading} authProviders={authProviders} initialError={authError} onClose={() => setAuthOpen(false)} />}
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
            aria-busy={saving}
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
                disabled={saving}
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
              disabled={saving}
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
                      disabled={saving}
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
                    disabled={saving}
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
              disabled={saving}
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
                disabled={saving}
                onClick={() => void persist(true)}
              >
                Clear day
              </button>
              <div>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={saving}
                  onClick={closeEditor}
                >
                  Cancel
                </button>
                <button type="submit" className="save-button" disabled={saving}>
                  {saving ? 'Saving…' : 'Save day'}
                </button>
              </div>
            </div>
            <p className="editor-storage">
              {demo
                ? "Saved only to your demo calendar."
                : user ? 'Synced to your account.' : "Saved locally in this browser."}
            </p>
          </form>
        )}
      </dialog>
    </div>
  );
}
