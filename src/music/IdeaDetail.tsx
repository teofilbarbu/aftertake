import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AudioLines, Check, Flag, Headphones, MessageCircle, Mic, Pause, Play, Send, Trash2, Upload, Users } from 'lucide-react';
import { musicApi, mediaUrl } from './api';
import { formatTime } from './audio';
import Cover from './Cover';
import Waveform from './Waveform';
import LayerPlayer from './LayerPlayer';
import ReturnAccess from './ReturnAccess';
import DownloadAccess from './DownloadAccess';
import CopyrightNoticeForm from './CopyrightNoticeForm';
import { licenseName, roleName, genreName, type Idea, type Contribution, type IdeaDetail as Detail, type User } from './types';

export type Playable = Pick<Idea, 'id' | 'title' | 'author' | 'audioUrl' | 'duration' | 'waveform'>;
export default function IdeaDetail({ id, user, activeId, playing, onPlay, onPause, onContribute, onRecord, onMessage, onAuth, onChanged, onDeleted, onRights, onContributionDeleted }: { id: string; user: User | null; activeId?: string; playing: boolean; onPlay: (track: Playable) => void; onPause: () => void; onContribute: (idea: Idea, initialMode?: 'layer' | 'full') => void; onRecord: (idea: Idea) => void; onMessage: (idea: Idea, artistId?: string) => void; onAuth: () => void; onChanged: () => void; onDeleted: () => void; onRights: () => void; onContributionDeleted?: (contributionId: string) => void }) {
  const [detail, setDetail] = useState<Detail | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [report, setReport] = useState(false); const [reported, setReported] = useState(false); const [confirmDelete, setConfirmDelete] = useState(false); const [layer, setLayer] = useState<Contribution | null>(null);
  const [confirmContribution, setConfirmContribution] = useState<string | null>(null);
  const [success, setSuccess] = useState('');
  const [copyrightReport, setCopyrightReport] = useState(false);
  const loadRequest = useRef<AbortController | null>(null);
  const mutationPending = useRef(false);
  async function load() {
    loadRequest.current?.abort();
    const request = new AbortController(); loadRequest.current = request;
    try {
      const result = await musicApi<Detail>(`/api/ideas/${id}`, { signal: request.signal });
      if (!request.signal.aborted) { setDetail(result); setError(''); }
    } catch (err) { if (!request.signal.aborted) setError((err as Error).message); }
  }
  useEffect(() => { void load(); return () => loadRequest.current?.abort(); }, [id]); // Modal is keyed by idea ID.
  // Native media controls can restart the global player while the mix is open.
  useEffect(() => { if (playing) setLayer(null); }, [playing, activeId]);
  function beginMutation() {
    if (mutationPending.current) return false;
    mutationPending.current = true; setBusy(true); setError(''); setSuccess('');
    return true;
  }
  function finishMutation() { mutationPending.current = false; setBusy(false); }
  async function comment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!user) { onAuth(); return; }
    const form = event.currentTarget; const message = String(new FormData(form).get('text') || '').trim();
    if (!message || message.length > 2000) { setError('Write a message between 1 and 2,000 characters.'); return; }
    if (!beginMutation()) return;
    try { await musicApi(`/api/ideas/${id}/comments`, {method:'POST',body:JSON.stringify({text:message})}); form.reset(); await load(); onChanged(); }
    catch (err) { setError((err as Error).message); } finally { finishMutation(); }
  }
  async function changeStatus() {
    if (!detail || !beginMutation()) return;
    try { await musicApi(`/api/ideas/${id}`,{method:'PATCH',body:JSON.stringify({status: detail.idea.status === 'closed' ? 'open' : 'closed'})}); await load(); onChanged(); }
    catch (err) { setError((err as Error).message); } finally { finishMutation(); }
  }
  async function remove() {
    if (!confirmDelete || !beginMutation()) return;
    try { await musicApi(`/api/ideas/${id}`,{method:'DELETE'}); onDeleted(); }
    catch (err) { setError((err as Error).message); } finally { finishMutation(); }
  }
  async function removeContribution(item: Contribution) {
    if (confirmContribution !== item.id || user?.id !== item.author.id || !beginMutation()) return;
    try {
      await musicApi(`/api/ideas/${id}/contributions/${item.id}`, { method: 'DELETE' });
      loadRequest.current?.abort();
      if (activeId === item.id) onPause();
      setLayer(current => current?.id === item.id ? null : current);
      setConfirmContribution(null);
      setDetail(current => current ? { ...current, contributions: current.contributions.filter(value => value.id !== item.id), idea: { ...current.idea, contributionCount: Math.max(0, current.idea.contributionCount - 1) } } : current);
      onContributionDeleted?.(item.id);
      onChanged();
      setSuccess('Your contribution and its audio file were deleted.');
    } catch (err) { setError((err as Error).message); } finally { finishMutation(); }
  }
  async function sendReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!user) { onAuth(); return; }
    const data = new FormData(event.currentTarget);
    const reason = String(data.get('reason') || '').trim(); const details = String(data.get('details') || '').trim();
    if (reason.length < 3 || reason.length > 100 || details.length > 3000) { setError('Choose a reason and enter up to 3,000 characters of detail.'); return; }
    if (!beginMutation()) return;
    try { await musicApi('/api/reports', {method:'POST',body:JSON.stringify({ideaId:id,reason,details})}); setReport(false); setReported(true); }
    catch (err) { setError((err as Error).message); } finally { finishMutation(); }
  }
  if (!detail) return <div className="empty-state">{error ? <><p role="alert">{error}</p><button className="button secondary" onClick={() => void load()}>Try again</button></> : <p>Opening studio…</p>}</div>;
  const { idea, contributions, comments } = detail;
  return <div className="idea-detail">
    <div className="detail-top"><Cover seed={idea.id} /><div><div className="eyebrow">{genreName(idea.genre)} · {idea.isDemo ? 'DEMO TRACK' : idea.status === 'closed' ? 'CLOSED' : 'OPEN TO COLLABORATION'}</div><h3>{idea.title}</h3><p className="detail-author"><span className="avatar" style={{background:idea.author.avatarColor}}>{idea.author.displayName.slice(0,2).toUpperCase()}</span>{idea.author.displayName} <span>@{idea.author.handle}</span></p><div className="track-meta"><span>{idea.bpm ? `${idea.bpm} BPM` : 'Free tempo'}</span>{idea.key && <span>{idea.key}</span>}<span>{formatTime(idea.duration)}</span></div></div></div>
    <div className="detail-audio"><button className="play-button" aria-label={activeId === id && playing ? 'Pause' : `Play ${idea.title}`} onClick={() => { setLayer(null); onPlay(idea); }}>{activeId === id && playing ? <Pause fill="currentColor" size={18} /> : <Play fill="currentColor" size={18} />}</button><Waveform values={idea.waveform} /><span>{formatTime(idea.duration)}</span></div>
    <p className="detail-description">{idea.description}</p>
    <div className="detail-needs"><span><Users size={16} /> Looking for</span>{idea.neededRoles.length ? idea.neededRoles.map(role => <span className="role-tag" key={role}>{roleName(role)}</span>) : <span>Fresh ideas</span>}</div>
    <div className="license-summary"><Check size={18} /><p><strong>{licenseName(idea.license)}</strong><br />{idea.license === 'cc-by-4.0' ? <>You may remix and reuse this work, including commercially. Credit the artist, link the license and note any changes. <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">View license</a>.</> : 'Listen and contribute here. Ask the artists for a separate agreement before release, distribution or commercial use.'} <button className="text-button" onClick={onRights}>Rights and permissions</button></p></div>
    <div className="detail-cta"><div><strong>{idea.status === 'closed' ? 'This session is closed.' : idea.isDemo ? 'Try your setup.' : 'What would you add?'}</strong><p>{idea.status === 'closed' ? 'You can still listen to existing tracks.' : 'Plug in your headphones. Record over the original with a mic or audio interface.'}</p></div><div className="detail-record-actions"><button className="button record-button" disabled={idea.status === 'closed'} onClick={() => { onPause(); onRecord(idea); }}><Mic size={19}/>{idea.isDemo ? 'Try a live take' : 'Record a part'}</button>{!idea.isDemo && <button className="button secondary" disabled={idea.status === 'closed'} onClick={() => { onPause(); onContribute(idea); }}><Upload size={17}/> Upload a track</button>}</div></div>
    {idea.isDemo && <p className="demo-notice"><Headphones size={18}/> Practice with a synthetic demo by a fictional artist. You can save your take locally. Practice takes stay private.</p>}
    <DownloadAccess onReturn={() => { onPause(); onContribute(idea, 'full'); }} idea={idea} user={user} onAuth={onAuth} onMessage={onMessage}/>
    <section className="detail-section">
      <h4><AudioLines size={18} /> Contributions <span>{contributions.length}</span></h4>
      {!contributions.length ? <div className="small-empty">No contributions yet.</div> : contributions.map(item => <article className="contribution" key={item.id}>
        <div className="contribution-top">
          <button className="play-button small" aria-label={activeId === item.id && playing ? `Pause ${item.title}` : `Play ${item.title}`} onClick={() => { setLayer(null); onPlay(item); }}>{activeId === item.id && playing ? <Pause size={16} /> : <Play size={16} />}</button>
          <div><h5>{item.title}</h5><p>{item.author.displayName} · {roleName(item.role)} · {formatTime(item.duration)}</p></div>
          <span className="tag">{item.mode === 'layer' ? 'Separate track' : 'Full mix'}</span>
        </div>
        {item.note && <p className="contribution-note">{item.note}</p>}
        <p className="fine-print">{licenseName(item.license)} · {new Date(item.createdAt).toLocaleDateString('en-GB')}{item.license === 'cc-by-4.0' && <> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">License and credits</a></>}</p>
        {item.mode === 'layer' && <button className="button secondary compact" aria-expanded={layer?.id === item.id} onClick={() => { onPause(); setLayer(layer?.id === item.id ? null : item); }}><Headphones size={15} />{layer?.id === item.id ? 'Close mix preview' : 'Play with original'}</button>}
        {layer?.id === item.id && <LayerPlayer baseUrl={mediaUrl(idea.audioUrl)} layerUrl={mediaUrl(item.audioUrl)} offsetMs={item.offsetMs} />}
        <ReturnAccess idea={idea} item={item} user={user} onUpdated={allowed => {
          setDetail(current => current ? { ...current, contributions: current.contributions.map(row =>
            row.id === item.id ? { ...row, allowOwnerDownload: allowed } : row) } : current);
        }} />
        {user?.id === item.author.id && <div className="contribution-actions">
          <button className="text-button danger" type="button" disabled={busy} aria-expanded={confirmContribution === item.id} onClick={() => setConfirmContribution(current => current === item.id ? null : item.id)}><Trash2 size={14} /> Delete contribution</button>
          {confirmContribution === item.id && <div className="danger-panel">
            <p>This will permanently delete “{item.title}” and its audio file from this server.{item.license === 'cc-by-4.0' ? ' Existing CC BY licenses remain valid.' : ''}</p>
            <div className="form-actions"><button className="button secondary" type="button" disabled={busy} onClick={() => setConfirmContribution(null)}>Keep contribution</button><button className="button danger-button" type="button" disabled={busy} onClick={() => void removeContribution(item)}>Delete permanently</button></div>
          </div>}
        </div>}
      </article>)}
    </section>
    <section className="detail-section"><h4><MessageCircle size={18} /> Public discussion <span>{comments.length}</span></h4>{comments.map(item => <article className="comment" key={item.id}><span className="avatar" style={{background:item.author.avatarColor}}>{item.author.displayName.slice(0,2).toUpperCase()}</span><div><strong>{item.author.displayName}</strong><time>{new Date(item.createdAt).toLocaleDateString('en-GB')}</time><p>{item.text}</p></div></article>)}{!comments.length && <p className="small-empty">Share what you would try or ask the artist about this idea.</p>}{!idea.isDemo && (user ? <form className="comment-form" onSubmit={comment}><label className="sr-only" htmlFor="comment-text">Your message</label><textarea id="comment-text" name="text" rows={2} maxLength={2000} placeholder="What do you have in mind?" required /><button className="icon-button" aria-label="Post comment" disabled={busy}><Send size={19} /></button></form> : <button className="button secondary" onClick={onAuth}>Sign in to join the conversation</button>)}</section>
    {user?.id === idea.author.id && <div className="owner-controls"><button className="button secondary compact" onClick={() => void changeStatus()} disabled={busy}>{idea.status === 'closed' ? 'Reopen collaboration' : 'Close collaboration'}</button><button className="text-button danger" onClick={() => setConfirmDelete(!confirmDelete)}><Trash2 size={15} /> Delete idea</button>{confirmDelete && <div className="danger-panel"><p>This will permanently delete the idea, its audio and all contributions from this server.</p><button className="button danger-button" disabled={busy} onClick={() => void remove()}>Delete permanently</button></div>}</div>}
    <details className="idea-reference"><summary>Idea ID for reports</summary><label className="field"><span>Copy this ID to file a copyright notice from the rights page.</span><input type="text" readOnly value={idea.id} aria-label="Idea ID" onFocus={event => event.currentTarget.select()}/></label></details>
    {!idea.isDemo && <button className="text-button report-button" type="button" aria-expanded={copyrightReport} onClick={() => setCopyrightReport(!copyrightReport)}><Flag size={14}/> File a copyright notice</button>}
    {copyrightReport && <CopyrightNoticeForm ideaId={idea.id} onCancel={() => setCopyrightReport(false)}/>}
    {!idea.isDemo && <button className="text-button report-button" onClick={() => user ? setReport(!report) : onAuth()}><Flag size={14} /> Report a problem</button>}
    {report && <form className="stack-form report-form" onSubmit={sendReport}><label className="field"><span>Reason</span><select name="reason" required><option>Copyright</option><option>Abuse or harassment</option><option>Spam or inappropriate content</option><option>Other</option></select></label><label className="field"><span>Details and evidence (optional)</span><textarea name="details" maxLength={3000} rows={3} placeholder="Describe the problem and include any relevant links." /></label><p className="fine-print">This beta saves general reports. For a copyright review, use the separate copyright notice form.</p><button className="button secondary" disabled={busy}>Submit report</button></form>}
    {reported && <p className="success-message" role="status">Report saved. Manual review of general reports is not available in this beta.</p>}{success && <p className="success-message" role="status">{success}</p>}{error && <p className="error-message" role="alert">{error}</p>}
  </div>;
}
