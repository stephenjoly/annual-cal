import { useEffect, useId, useRef, useState } from 'react';
import { requestMagicLink } from '../api';

export interface AuthModalProps {
  open: boolean;
  authProviders: { google: boolean; magicLink: boolean };
  initialError?: string;
  onClose: () => void;
}

export function AuthModal({ open, authProviders, initialError, onClose }: AuthModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const emailInput = useRef<HTMLInputElement>(null);
  const doneButton = useRef<HTMLButtonElement>(null);
  const requestId = useRef(0);
  const id = useId();
  const [email, setEmail] = useState('');
  const [sentEmail, setSentEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError ?? '');

  useEffect(() => {
    const element = dialog.current;
    if (!open || !element) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setError(initialError ?? '');
    setSentEmail('');
    setBusy(false);
    element.showModal();
    const preferred = authProviders.google
      ? element.querySelector<HTMLAnchorElement>('.google-button')
      : authProviders.magicLink
        ? emailInput.current
        : element.querySelector<HTMLButtonElement>('.auth-continue-button') ?? element.querySelector<HTMLButtonElement>('.icon-button');
    preferred?.focus();
    return () => {
      requestId.current += 1;
      element.close();
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [open, initialError, authProviders.google, authProviders.magicLink]);

  useEffect(() => {
    if (sentEmail) doneButton.current?.focus();
  }, [sentEmail]);

  async function sendLink() {
    if (busy) return;
    const currentRequest = ++requestId.current;
    const address = email.trim();
    setBusy(true);
    setError('');
    try {
      await requestMagicLink(address);
      if (requestId.current === currentRequest) setSentEmail(address);
    } catch (failure) {
      if (requestId.current === currentRequest) setError(failure instanceof Error ? failure.message : 'Could not send your link. Please try again.');
    } finally {
      if (requestId.current === currentRequest) setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="day-editor auth-dialog" aria-labelledby={`${id}-title`}
      aria-describedby={sentEmail ? `${id}-sent` : `${id}-subtitle`}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
      }}>
      <button type="button" className="icon-button auth-close" aria-label="Close sign in" onClick={onClose}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
      </button>
      <header className="auth-brand">
        <div className="auth-wordmark">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <rect x="3" y="5" width="18" height="16" rx="2" />
            <path d="M7 3v5m10-5v5M3 11h18m-13 4h3m2 0h3m-8 3h3" />
          </svg>
          <h2 id={`${id}-title`}><span className="sr-only">Sign in to </span>Annual Cal</h2>
        </div>
        {!sentEmail && <p className="auth-subtitle" id={`${id}-subtitle`}>Sign in to save your annual plans across devices.</p>}
      </header>
      {error && <p className="save-error auth-error" role="alert">{error}</p>}
      {sentEmail ? (
        <div className="auth-sent">
          <svg className="auth-sent-emblem" width="56" height="56" viewBox="0 0 56 56" fill="none" aria-hidden="true">
            <circle cx="28" cy="28" r="28" fill="#e9f0e7" />
            <circle cx="28" cy="28" r="17" stroke="#435a3d" strokeWidth="1.5" />
            <path d="m21.5 28.5 4.5 4.5 8.5-9" stroke="#435a3d" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <h3>Check your email</h3>
          <p id={`${id}-sent`} role="status">We sent a one-time sign-in link to <strong>{sentEmail}</strong>. It expires in 15 minutes.</p>
          <p className="auth-hint">Check your spam folder if you don’t see it.</p>
          <button ref={doneButton} type="button" className="save-button auth-primary" onClick={onClose}>Done</button>
          <button type="button" className="auth-text-button" onClick={() => {
            setSentEmail('');
            requestAnimationFrame(() => emailInput.current?.focus());
          }}>Use a different email</button>
        </div>
      ) : (
        <>
          {authProviders.google && (
            <a className="google-button" href="/api/auth/google">
              <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              Continue with Google
            </a>
          )}
          {authProviders.google && authProviders.magicLink && <div className="auth-divider"><span>Or</span></div>}
          {authProviders.magicLink && (
            <>
              <form className="magic-link-form" aria-busy={busy} onSubmit={event => { event.preventDefault(); void sendLink(); }}>
                <label htmlFor={`${id}-email`}>Email</label>
                <input ref={emailInput} id={`${id}-email`} type="email" required autoComplete="email" placeholder="you@example.com"
                  value={email} disabled={busy} onChange={event => setEmail(event.target.value)} />
                <button type="submit" className="save-button auth-primary" disabled={busy}>{busy ? 'Sending sign-in link…' : 'Email me a sign-in link'}</button>
              </form>
              <p className="auth-footnote">No password needed — we’ll email a one-time link.</p>
            </>
          )}
          {!authProviders.google && !authProviders.magicLink && (
            <div className="auth-unavailable">
              <p>Sign in isn’t enabled on this server yet. You can keep planning right here — your calendar is saved locally in this browser.</p>
              <button type="button" className="secondary-button auth-continue-button" onClick={onClose}>Continue without signing in</button>
            </div>
          )}
        </>
      )}
    </dialog>
  );
}
