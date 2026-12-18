import { useState, type FormEvent } from 'react';
import { LogOut, Save, Trash2 } from 'lucide-react';
import { musicApi } from './api';
import { ROLES, roleName, type User } from './types';

export default function ProfileForm({ user, onSaved, onLogout, onDeleted }: { user: User; onSaved: (user: User) => void; onLogout: () => void; onDeleted: () => void }) {
  const [roles, setRoles] = useState(user.roles); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [deleting, setDeleting] = useState(false); const [saved, setSaved] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setSaved(false); const data = new FormData(event.currentTarget);
    try { const result = await musicApi<{user: User}>('/api/me', { method: 'PATCH', body: JSON.stringify({displayName: data.get('displayName'), bio: data.get('bio'), location: data.get('location'), roles}) }); onSaved(result.user); setSaved(true); }
    catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); const data = new FormData(event.currentTarget);
    try { await musicApi('/api/me', { method: 'DELETE', body: JSON.stringify({password: data.get('password')}) }); onDeleted(); }
    catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  return <div className="profile-content"><div className="profile-heading"><span className="avatar large" style={{background: user.avatarColor}}>{user.displayName.slice(0,2).toUpperCase()}</span><div><h3>{user.displayName}</h3><p>@{user.handle}</p></div></div>
    <form className="stack-form" onSubmit={save}>
      <label className="field"><span>Artist name</span><input name="displayName" defaultValue={user.displayName} minLength={2} maxLength={60} required /></label>
      <label className="field"><span>Bio</span><textarea name="bio" defaultValue={user.bio} maxLength={600} rows={3} placeholder="What do you play? What would you like to make?" /></label>
      <label className="field"><span>Location</span><input name="location" defaultValue={user.location} maxLength={80} placeholder="Bucharest, Romania" /></label>
      <fieldset className="role-field"><legend>What do you bring to the studio? (up to 6 roles)</legend><div className="choice-pills">{ROLES.map(role => <button type="button" key={role} className={roles.some(value => roleName(value) === role) ? 'selected' : ''} aria-pressed={roles.some(value => roleName(value) === role)} disabled={!roles.some(value => roleName(value) === role) && roles.length >= 6} onClick={() => setRoles(current => current.some(value => roleName(value) === role) ? current.filter(value => roleName(value) !== role) : current.length < 6 ? [...current, role] : current)}>{role}</button>)}</div></fieldset>
      <p className="fine-print">Your email ({user.email}) is private. Your name, bio and roles may appear alongside your contributions.</p>
      {saved && <p className="success-message" role="status">Profile updated.</p>}
      <button className="button primary" disabled={busy}><Save size={16} /> Save profile</button>
    </form>
    <div className="account-actions"><button className="button secondary" onClick={onLogout} disabled={busy}><LogOut size={16} /> Sign out</button><button className="text-button danger" onClick={() => { setDeleting(!deleting); setError(''); }}><Trash2 size={15} /> Delete account</button></div>
    {deleting && <form className="stack-form danger-panel" onSubmit={remove}><h3>Permanently delete your account</h3><p>This removes your profile, ideas, recordings and contributions from this server, including other artists’ contributions to your ideas. Existing CC BY licenses remain in effect.</p><label className="field"><span>Enter your password to confirm</span><input type="password" name="password" autoComplete="current-password" required /></label><button className="button danger-button" disabled={busy}>{busy ? 'Deleting…' : 'Delete my account and content permanently'}</button></form>}
    {error && <p className="error-message" role="alert">{error}</p>}
  </div>;
}
