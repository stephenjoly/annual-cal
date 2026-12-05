import { useEffect, useId, useRef, useState } from 'react';
import type { PlanSummaryDto } from '../../shared/calendar';

export interface YearSwitcherProps {
  activeYear: number;
  displayTitle: string;
  plans: PlanSummaryDto[];
  eligibleYears: [number, number];
  busy?: boolean;
  onSelectPlan: (plan: PlanSummaryDto) => void;
  onCreatePlan: (year: number) => void;
}

export function YearSwitcher({ activeYear, displayTitle, plans, eligibleYears, busy = false, onSelectPlan, onCreatePlan }: YearSwitcherProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const availablePlans = plans.filter(plan => eligibleYears.includes(plan.year)).sort((a, b) => a.year - b.year);
  const missingYears = eligibleYears.filter(year => !plans.some(plan => plan.year === year));

  function close(restoreFocus = true) {
    setOpen(false);
    if (restoreFocus) trigger.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>('[role="menuitemradio"][aria-checked="true"], [role="menuitem"]')?.focus();
    // If both years already exist and no active plan matches, focus the first.
    if (!menu.current?.contains(document.activeElement)) menu.current?.querySelector<HTMLButtonElement>('button')?.focus();
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  useEffect(() => { if (busy) setOpen(false); }, [busy]);

  return (
    <div className="year-switcher" ref={root} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={event => {
      if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(); }
    }}>
      <h1><button type="button" className="year-switcher-trigger" ref={trigger} aria-haspopup="menu" aria-expanded={open} aria-controls={`${id}-menu`} disabled={busy}
        onClick={() => setOpen(value => !value)} onKeyDown={event => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOpen(true); }
        }}>
        {displayTitle}
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button></h1>
      {open && <div ref={menu} className="year-switcher-menu" id={`${id}-menu`} role="menu" aria-label="Annual plans" onKeyDown={event => {
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        let next: number;
        if (event.key === 'ArrowDown') next = (current + 1) % items.length;
        else if (event.key === 'ArrowUp') next = (current - 1 + items.length) % items.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = items.length - 1;
        else return;
        event.preventDefault();
        items[next]?.focus();
      }}>
        {availablePlans.map(plan => <button type="button" key={plan.id} role="menuitemradio" aria-checked={plan.year === activeYear} tabIndex={-1}
          className="year-switcher-plan" onClick={() => { close(); onSelectPlan(plan); }}>
          <span>{plan.year}</span><span className="plan-entry-count">{plan.entryCount} {plan.entryCount === 1 ? 'day' : 'days'}</span>
          {plan.year === activeYear && <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>}
        </button>)}
        {missingYears.length > 0 && availablePlans.length > 0 && <div className="year-switcher-separator" role="separator" />}
        {missingYears.map(year => <button type="button" role="menuitem" tabIndex={-1} className="year-switcher-create" key={year} onClick={() => { close(); onCreatePlan(year); }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          Start {year} plan
        </button>)}
      </div>}
    </div>
  );
}
