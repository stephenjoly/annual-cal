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
    <dialog ref={dialog} className="day-editor auth-dialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-subtitle`}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
      }}>
      <div className="editor-heading">
        <h2 id={`${id}-title`}>Sign in to Annual Cal</h2>
        <button type="button" className="icon-button" aria-label="Close sign in" onClick={onClose}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
      </div>
      <p className="editor-date" id={`${id}-subtitle`}>Save your annual plans across devices.</p>
      {sentEmail ? (
        <div className="auth-sent">
          <p role="status">Check your email — we sent a one-time sign-in link to <strong>{sentEmail}</strong>. It expires in 15 minutes.</p>
          <button type="button" className="secondary-button" onClick={() => {
            setSentEmail('');
            requestAnimationFrame(() => emailInput.current?.focus());
          }}>Use another email</button>
        </div>
      ) : (
        <>
          {authProviders.google && <a className="save-button google-button" href="/api/auth/google">Continue with Google</a>}
          {authProviders.google && authProviders.magicLink && <div className="auth-divider"><span>or</span></div>}
          {authProviders.magicLink && (
            <form className="magic-link-form" aria-busy={busy} onSubmit={event => { event.preventDefault(); void sendLink(); }}>
              <label htmlFor={`${id}-email`}>Email</label>
              <input ref={emailInput} id={`${id}-email`} type="email" required autoComplete="email" value={email}
                disabled={busy} onChange={event => setEmail(event.target.value)} />
              <button type="submit" className="save-button" disabled={busy}>{busy ? 'Sending sign-in link…' : 'Email me a sign-in link'}</button>
            </form>
          )}
          {!authProviders.google && !authProviders.magicLink && (
            <div className="auth-unavailable">
              <p>Sign in isn’t enabled on this server yet. You can keep planning right here — your calendar is saved locally in this browser.</p>
              <button type="button" className="secondary-button auth-continue-button" onClick={onClose}>Continue without signing in</button>
            </div>
          )}
        </>
      )}
      {error && <p className="save-error" role="alert">{error}</p>}
    </dialog>
  );
}
