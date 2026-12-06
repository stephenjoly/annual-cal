import { useEffect, useId, useRef, useState } from 'react';
import type { PlanSummaryDto, UserDto } from '../../shared/calendar';

export interface ProfilePlansProps {
  user: UserDto;
  plans: PlanSummaryDto[];
  activePlanId: string | null;
  eligibleYears: [number, number];
  onOpenPlan: (plan: PlanSummaryDto) => void;
  onCreatePlan: (year: number) => Promise<void>;
  onDeletePlan: (year: number) => Promise<void>;
  onLogout: () => Promise<void>;
  onBackToCalendar: () => void;
}

export function ProfilePlans({ user, plans, activePlanId, eligibleYears, onOpenPlan, onCreatePlan, onDeletePlan, onLogout, onBackToCalendar }: ProfilePlansProps) {
  const [deleting, setDeleting] = useState<PlanSummaryDto | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const working = useRef(false);
  const [error, setError] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const id = useId();
  const missingYears = eligibleYears.filter(year => !plans.some(plan => plan.year === year));

  useEffect(() => {
    const element = dialog.current;
    if (!deleting || !element) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element.showModal();
    return () => {
      element.close();
      if (previousFocus?.isConnected) previousFocus.focus();
      else backButton.current?.focus();
    };
  }, [deleting]);

  async function perform(action: () => Promise<void>, name: string) {
    if (working.current) return;
    working.current = true;
    setBusy(name);
    if (name === 'delete') setDeleteError('');
    else setError('');
    try {
      await action();
      if (name === 'delete') setDeleting(null);
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'Could not complete this action. Please try again.';
      if (name === 'delete') setDeleteError(message);
      else setError(message);
    } finally { working.current = false; setBusy(null); }
  }

  function cancelDelete() {
    if (working.current) return;
    setDeleting(null);
    setDeleteError('');
  }

  return (
    <section className="profile-plans" aria-labelledby={`${id}-title`}>
      <button ref={backButton} type="button" className="secondary-button profile-back" disabled={busy !== null} onClick={onBackToCalendar}>{plans.length === 0 ? 'Continue setup' : 'Back to calendar'}</button>
      <h1 id={`${id}-title`}>Your profile</h1>
      <section className="profile-account" aria-labelledby={`${id}-account`}>
        <h2 id={`${id}-account`}>Account</h2>
        {user.name && <p className="profile-name">{user.name}</p>}
        <p className="profile-email">{user.email}</p>
        <span className="signin-badge">{user.hasGoogle ? 'Google' : 'Email link'}</span>
        <button type="button" className="secondary-button" disabled={busy !== null} onClick={() => void perform(onLogout, 'logout')}>{busy === 'logout' ? 'Signing out…' : 'Sign out'}</button>
      </section>
      <section className="manage-plans" aria-labelledby={`${id}-plans`} aria-busy={busy !== null}>
        <h2 id={`${id}-plans`}>Manage Plans</h2>
        {plans.length === 0 ? (
          <div className="profile-setup-prompt">
            <p>Finish setup to create your first annual plan or carry over any calendar entries saved in this browser.</p>
            <button type="button" className="save-button" disabled={busy !== null} onClick={onBackToCalendar}>Continue setup</button>
          </div>
        ) : (
          <>
            <ul className="plan-list">
              {[...plans].sort((a, b) => a.year - b.year).map(plan => {
                const updated = new Date(plan.updatedAt);
                return <li className="plan-row" key={plan.id}>
                  <div className="plan-details">
                    <h3>{plan.year}</h3>
                    <span className="plan-entry-count">{plan.entryCount} {plan.entryCount === 1 ? 'entry' : 'entries'}</span>
                    <p className="plan-updated">Last updated {Number.isFinite(updated.getTime()) ? <time dateTime={plan.updatedAt}>{updated.toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' })}</time> : 'date unavailable'}</p>
                    {plan.id === activePlanId && <span className="active-plan-badge">Currently active</span>}
                  </div>
                  <div className="plan-actions">
                    <button type="button" className="secondary-button" aria-label={`Open ${plan.year} plan`} disabled={busy !== null} onClick={() => onOpenPlan(plan)}>Open</button>
                    <button type="button" className="clear-button" aria-label={`Delete ${plan.year} plan`} disabled={busy !== null} onClick={() => { setDeleteError(''); setDeleting(plan); }}>Delete</button>
                  </div>
                </li>;
              })}
            </ul>
            {missingYears.length > 0 && <div className="create-plans">
              <h3>Start another annual plan</h3>
              {missingYears.map(year => <button type="button" className="secondary-button" key={year} disabled={busy !== null}
                onClick={() => void perform(() => onCreatePlan(year), `create-${year}`)}>
                {busy === `create-${year}` ? `Creating ${year} plan…` : `Start ${year === eligibleYears[0] ? 'this' : 'next'} year (${year})`}
              </button>)}
            </div>}
          </>
        )}
      </section>
      {error && <p className="save-error" role="alert">{error}</p>}
      <dialog ref={dialog} className="day-editor delete-plan-dialog" aria-labelledby={`${id}-delete-title`} aria-describedby={`${id}-delete-description`}
        onCancel={event => { event.preventDefault(); cancelDelete(); }} onClick={event => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) cancelDelete();
        }}>
        {deleting && <>
          <h2 id={`${id}-delete-title`}>Delete your {deleting.year} annual plan?</h2>
          <p id={`${id}-delete-description`}>{deleting.entryCount === 0 ? 'This empty plan will be permanently removed.' : `All ${deleting.entryCount} saved ${deleting.entryCount === 1 ? 'day' : 'days'} in this plan will be permanently removed.`}</p>
          {deleteError && <p className="save-error" role="alert">{deleteError}</p>}
          <div className="editor-actions" aria-busy={busy === 'delete'}>
            <button type="button" className="secondary-button" autoFocus disabled={busy !== null} onClick={cancelDelete}>Cancel</button>
            <button type="button" className="save-button delete-plan-button" disabled={busy !== null} onClick={() => void perform(() => onDeletePlan(deleting.year), 'delete')}>{busy === 'delete' ? 'Deleting plan…' : 'Confirm Delete'}</button>
          </div>
        </>}
      </dialog>
    </section>
  );
}
