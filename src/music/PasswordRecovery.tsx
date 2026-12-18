import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, KeyRound, Mail } from 'lucide-react';
import { clearToken, musicApi } from './api';

export interface PasswordResetLink { token: string }
interface RecoveryStatus { available: boolean; delivery: 'smtp' | 'file' | 'disabled'; tokenLifetimeMinutes: number }

/** Consume the secret before mounting React. Never persist it or put it in a request URL. */
export function takePasswordResetLink(): PasswordResetLink | null {
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  if (!fragment.has('reset-password')) return null;
  const token = fragment.get('reset-password') || '';
  const cleanUrl = `${window.location.pathname}${window.location.search}`;
  window.history.replaceState(window.history.state, '', cleanUrl);
  return { token };
}

export default function PasswordRecovery({ resetLink, onReturn }: { resetLink?: PasswordResetLink; onReturn: () => void }) {
  const [token, setResetToken] = useState(resetLink?.token || '');
  const [mode, setMode] = useState<'forgot' | 'reset' | 'complete'>(resetLink ? 'reset' : 'forgot');
  const [status, setStatus] = useState<RecoveryStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusAttempt, setStatusAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (mode !== 'forgot') return;
    let active = true;
    setStatusLoading(true); setError('');
    void musicApi<RecoveryStatus>('/api/auth/recovery-status')
      .then(result => { if (active) setStatus(result); })
      .catch(err => { if (active) setError((err as Error).message); })
      .finally(() => { if (active) setStatusLoading(false); });
    return () => { active = false; };
  }, [mode, statusAttempt]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setMessage('');
    const data = new FormData(event.currentTarget);
    if (mode === 'reset' && data.get('password') !== data.get('confirmation')) {
      setError('The passwords must match.'); return;
    }
    if (mode === 'reset' && !/^[A-Za-z0-9_-]{43}$/.test(token)) {
      setError('This reset link is invalid or has expired. Request a new one.'); return;
    }
    setBusy(true);
    try {
      const result = await musicApi<{ ok: true; message: string }>(`/api/auth/${mode === 'reset' ? 'reset-password' : 'forgot-password'}`, {
        method: 'POST', body: JSON.stringify(mode === 'reset' ? { token, password: data.get('password') } : { email: data.get('email') }),
      });
      setMessage(result.message);
      if (mode === 'reset') { clearToken(); setResetToken(''); setMode('complete'); }
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  function requestNewLink() { setResetToken(''); setMode('forgot'); setMessage(''); setError(''); }

  if (mode === 'complete') return <div className="recovery-content stack-form">
    <span className="recovery-emblem"><CheckCircle2 size={30} /></span>
    <h2>Password reset</h2>
    <p className="success-message" role="status">{message}</p>
    <p className="fine-print">We’ve signed you out of all sessions. Use your new password to sign in on the web or in the mobile app.</p>
    <button className="button primary full-width" onClick={onReturn}>Go to sign in</button>
  </div>;

  return <div className="recovery-content">
    <span className="recovery-emblem">{mode === 'reset' ? <KeyRound size={28} /> : <Mail size={28} />}</span>
    <h2>{mode === 'reset' ? 'Choose a new password' : 'Reset your password'}</h2>
    <p className="form-intro">{mode === 'reset' ? 'Use at least 10 characters. This link works only once.' : 'Enter the email address you signed up with to request a reset link.'}</p>
    {mode === 'forgot' && statusLoading && <p className="fine-print" role="status">Checking email delivery…</p>}
    {mode === 'forgot' && status && <p className={`recovery-delivery ${!status.available ? 'unavailable' : ''}`} role="status">
      {!status.available ? 'An administrator needs to configure email delivery on this server before we can send reset links.' : status.delivery === 'file' ? 'Local test mode saves messages on the server. Nothing reaches your inbox. The administrator can check the local test message.' : `If there’s an account with this email address, we’ll send a link that expires in ${status.tokenLifetimeMinutes} minutes. Check your spam folder too.`}
    </p>}
    <form className="stack-form" onSubmit={submit}>
      {mode === 'forgot' ? <label className="field"><span><Mail size={15} /> Account email</span><input name="email" type="email" autoComplete="email" maxLength={254} placeholder="you@example.com" required /></label> : <>
        <label className="field"><span>New password</span><input name="password" type="password" autoComplete="new-password" minLength={10} maxLength={128} required /></label>
        <label className="field"><span>Confirm new password</span><input name="confirmation" type="password" autoComplete="new-password" minLength={10} maxLength={128} required /></label>
      </>}
      {error && <p className="error-message" role="alert">{error}</p>}
      {message && <p className="success-message" role="status">{message}</p>}
      <button className="button primary full-width" disabled={busy || mode === 'forgot' && (!status?.available || statusLoading)}>{busy ? 'Please wait…' : mode === 'reset' ? 'Save new password' : 'Request reset link'}</button>
      {mode === 'reset' && <button type="button" className="text-button" disabled={busy} onClick={requestNewLink}>Link expired or already used? Request a new one</button>}
      {mode === 'forgot' && !status && !statusLoading && <button type="button" className="button secondary" onClick={() => setStatusAttempt(value => value + 1)}>Check availability again</button>}
      {mode === 'forgot' && status?.available && <p className="fine-print">We show the same response for every email address. Resetting your password signs you out on all devices.</p>}
      <button type="button" className="text-button" disabled={busy} onClick={onReturn}><ArrowLeft size={15} /> Back to sign in</button>
    </form>
  </div>;
}
