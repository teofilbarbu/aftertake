import { useState, type FormEvent } from 'react';
import { AudioLines, Eye, EyeOff, LockKeyhole, Mail, UserRound } from 'lucide-react';
import { musicApi, setToken } from './api';
import type { User } from './types';
import RightsInfo from './RightsInfo';
import PasswordRecovery from './PasswordRecovery';

export default function AuthForm({ onSuccess, initialMode = 'register' }: { onSuccess: (user: User) => void; initialMode?: 'login' | 'register' }) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>(initialMode);
  const [visible, setVisible] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [showRules,setShowRules] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setBusy(true);
    const data = new FormData(event.currentTarget);
    try {
      const result = await musicApi<{ token: string; user: User }>(`/api/auth/${mode}`, { method: 'POST', body: JSON.stringify({ email: data.get('email'), password: data.get('password'), displayName: data.get('displayName'), acceptTerms: data.get('terms') === 'on' }) });
      setToken(result.token); onSuccess(result.user);
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  if (mode === 'forgot') return <PasswordRecovery onReturn={() => { setMode('login'); setError(''); }} />;
  return <div className="auth-content"><div className="auth-tabs"><button className={mode === 'register' ? 'active' : ''} onClick={() => { setMode('register'); setError(''); }}>Create account</button><button className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setError(''); }}>Sign in</button></div>
    <p className="form-intro">{mode === 'register' ? 'Share your ideas with artists who can help finish them.' : 'Your ideas are right where you left them.'}</p>
    <form onSubmit={submit} className="stack-form">
      {mode === 'register' && <label className="field"><span><UserRound size={15} /> Artist name</span><input name="displayName" autoComplete="nickname" placeholder="What name do you perform under?" minLength={2} maxLength={60} required /></label>}
      <label className="field"><span><Mail size={15} /> Email</span><input name="email" type="email" autoComplete="email" placeholder="you@example.com" maxLength={254} required /></label>
      <label className="field"><span><LockKeyhole size={15} /> Password</span><div className="password-field"><input name="password" type={visible ? 'text' : 'password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={mode === 'register' ? 10 : undefined} maxLength={128} placeholder={mode === 'register' ? 'At least 10 characters' : 'Your password'} required /><button type="button" className="icon-button" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></label>
      {mode === 'register' && <label className="check-row"><input name="terms" type="checkbox" required /><span>I agree to the beta rules and have read the privacy notice, including how Aftertake handles messages and download permissions. <button type="button" className="text-button" aria-expanded={showRules} onClick={()=>setShowRules(!showRules)}>{showRules?'Hide rules':'Read the rules'}</button></span></label>}
      {showRules && <RightsInfo allowReport={false}/>}
      {error && <p className="error-message" role="alert">{error}</p>}
      <button className="button primary full-width" disabled={busy}>{busy ? 'Please wait…' : mode === 'register' ? 'Create my account' : 'Sign in'}<AudioLines size={18} /></button>
      {mode === 'login' && <button type="button" className="text-button" disabled={busy} onClick={() => { setMode('forgot'); setError(''); }}>Forgot your password?</button>}
      <p className="fine-print">Aftertake stores your account on its server. The password reset page shows whether email delivery is available. We don’t verify email addresses at sign-up yet.</p>
    </form></div>;
}
