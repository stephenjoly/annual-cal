import { useId, useRef, useState } from 'react';
import type { Entry, UserDto } from '../../shared/calendar';

export interface OnboardingFlowProps {
  user: UserDto;
  eligibleYears: [number, number];
  localSummary: { totalCount: number; byYear: Array<{ year: number; count: number }>; entries: Record<string, Entry> };
  onCarryOver: () => Promise<void>;
  onCreateFirstPlan: (year: number) => Promise<void>;
  skippedLocal: boolean;
  step: 1 | 2;
  onStepChange: (step: 1 | 2) => void;
  onSkipLocalEntries: () => void;
}

export function OnboardingFlow({ user, eligibleYears, localSummary, onCarryOver, onCreateFirstPlan, skippedLocal, step, onStepChange, onSkipLocalEntries }: OnboardingFlowProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const working = useRef(false);
  const [error, setError] = useState('');
  const id = useId();

  async function perform(action: () => Promise<void>, name: string) {
    if (working.current) return;
    working.current = true;
    setBusy(name);
    setError('');
    try { await action(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save your plan. Please try again.'); }
    finally { working.current = false; setBusy(null); }
  }

  const carryOver = localSummary.totalCount > 0 && !skippedLocal;
  const years = localSummary.byYear.map(({ year, count }) => `${year} (${count} ${count === 1 ? 'entry' : 'entries'})`).join(' and ');

  return (
    <section className="onboarding-flow" aria-labelledby={`${id}-title`} aria-busy={busy !== null}>
      {carryOver ? (
        <div className="carry-over-prompt">
          <h1 id={`${id}-title`}>Bring your saved plan with you?</h1>
          <p>You already have {localSummary.totalCount} {localSummary.totalCount === 1 ? 'entry' : 'entries'} saved in this browser for {localSummary.byYear.length === 1 ? localSummary.byYear[0].year : years}.</p>
          <div className="onboarding-actions">
            <button type="button" className="save-button" disabled={busy !== null} onClick={() => void perform(onCarryOver, 'import')}>{busy === 'import' ? 'Carrying over your plan…' : 'Carry over my plan'}</button>
            <button type="button" className="secondary-button" disabled={busy !== null} onClick={() => {
              onSkipLocalEntries();
              setError('');
            }}>Start from scratch</button>
          </div>
        </div>
      ) : (
        <>
          {step === 1 ? (
            <>
              <h1 id={`${id}-title`}>Welcome to Annual Cal</h1>
              <p>Welcome{user.name ? `, ${user.name}` : ''}. Thanks for creating an account.</p>
              <p>Annual Cal gives you a clear wall-calendar view of your year.</p>
              <button type="button" className="save-button" onClick={() => onStepChange(2)}>Continue</button>
            </>
          ) : (
            <>
              <h1 id={`${id}-title`}>Create your first annual plan</h1>
              <p>Plan the rest of this year or start planning next year.</p>
              <div className="onboarding-years">
                {eligibleYears.map((year, index) => (
                  <button type="button" className="onboarding-year secondary-button" key={year} disabled={busy !== null}
                    onClick={() => void perform(() => onCreateFirstPlan(year), String(year))}>
                    <strong>{index === 0 ? 'This year' : 'Next year'} ({year})</strong>
                    <span>{busy === String(year) ? 'Creating your plan…' : index === 0 ? `Plan the rest of ${year}` : `Start planning ${year}`}</span>
                  </button>
                ))}
              </div>
              <button type="button" className="secondary-button onboarding-back" disabled={busy !== null} onClick={() => { onStepChange(1); setError(''); }}>Back</button>
            </>
          )}
          <div className="onboarding-progress" role="status">
            <span>Step {step} of 2</span>
            <span className="onboarding-dots" aria-hidden="true"><span className={step === 1 ? 'active' : ''} /><span className={step === 2 ? 'active' : ''} /></span>
          </div>
        </>
      )}
      {error && <p className="save-error" role="alert">{error}</p>}
    </section>
  );
}
