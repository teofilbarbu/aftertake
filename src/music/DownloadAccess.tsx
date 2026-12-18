import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, Download, FileCheck2, LockKeyhole, MessageCircle, RefreshCw, ShieldCheck, Upload, X } from 'lucide-react';
import { MAX_AUDIO_SECONDS } from './audio';
import { downloadMusicFile, musicApi, saveDownloadBlob } from './api';
import type { DownloadAccess as Access, DownloadReceipt, DownloadRequest, Idea, User } from './types';

const statusText: Record<DownloadRequest['status'], string> = { pending: 'Waiting for the artist', approved: 'Download approved', declined: 'Request declined', revoked: 'Download access revoked' };
const date = (value: string) => new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

export default function DownloadAccess({ idea, user, onAuth, onMessage, onReturn }: { idea: Idea; user: User | null; onAuth: () => void; onReturn: () => void; onMessage: (idea: Idea, artistId?: string) => void }) {
  const [access, setAccess] = useState<Access | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [accepted, setAccepted] = useState(false);
  const [approval, setApproval] = useState<string | null>(null);
  const [approvalAccepted, setApprovalAccepted] = useState(false);
  const pending = useRef(false);
  const loadSequence = useRef(0);
  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setLoading(true);
    try {
      const result = await musicApi<Access>(`/api/ideas/${idea.id}/download-access`);
      if (loadSequence.current === sequence) { setAccess(result); setError(''); }
    } catch (err) { if (loadSequence.current === sequence) setError((err as Error).message); }
    finally { if (loadSequence.current === sequence) setLoading(false); }
  }, [idea.id, user?.id]);
  useEffect(() => { void load(); return () => { loadSequence.current++; }; }, [load]);

  async function act(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(''); setSuccess('');
    try { await action(); }
    catch (err) { setError((err as Error).message); }
    finally { pending.current = false; setBusy(false); }
  }
  async function request(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!accepted) return;
    const form = event.currentTarget;
    const note = String(new FormData(form).get('note') || '').trim();
    await act(async () => {
      await musicApi(`/api/ideas/${idea.id}/download-requests`, { method: 'POST', body: JSON.stringify({ note, acceptedScope: true }) });
      setAccepted(false); await load(); setSuccess('Request sent. The artist can approve it here.');
    });
  }
  async function decide(item: DownloadRequest, status: 'approved' | 'declined' | 'revoked') {
    if (status === 'approved' && !approvalAccepted) return;
    await act(async () => {
      await musicApi(`/api/ideas/${idea.id}/download-requests/${item.id}`, { method: 'PATCH', body: JSON.stringify({ status, ...(status === 'approved' ? { acceptedScope: true } : {}) }) });
      setApproval(null); setApprovalAccepted(false); await load();
      setSuccess(status === 'approved' ? `You approved downloads for ${item.requester.displayName}.` : status === 'revoked' ? 'Download access revoked. Existing copies remain on the artist’s device.' : 'Request declined.');
    });
  }
  async function download(kind: 'audio' | 'receipt') {
    await act(async () => {
      if (kind === 'audio') await downloadMusicFile(`/api/ideas/${idea.id}/download`, `aftertake-${idea.id}.wav`);
      else {
        const receipt = await musicApi<DownloadReceipt>(`/api/ideas/${idea.id}/download-license`);
        saveDownloadBlob(new Blob([JSON.stringify(receipt, null, 2)], { type: 'application/json' }), `aftertake-${idea.id}-permission.json`);
      }
      setSuccess(kind === 'audio' ? 'Your WAV is ready. Save the permission receipt with your session.' : 'Your receipt includes the permission terms and artist credits.');
    });
  }
  const own = user?.id === idea.author.id;
  const demoRestricted = idea.isDemo && idea.license === 'restricted';
  if (demoRestricted) return null;
  return <section className="download-access" aria-labelledby={`download-title-${idea.id}`}>
    <div className="collab-section-heading"><div className="collab-heading-icon"><Download size={21} /></div><div><span className="eyebrow">OFFLINE SESSION</span><h4 id={`download-title-${idea.id}`}>Mix in your own studio</h4></div><button className="icon-button" type="button" title="Refresh permissions" aria-label="Refresh download permissions" disabled={loading || busy} onClick={() => void load()}><RefreshCw size={17}/></button></div>
    <p className="collab-explanation">{idea.license === 'cc-by-4.0' ? 'You can download and remix this track under CC BY 4.0. Credit the artist, link the license and describe your changes.' : own ? 'Choose who can take this WAV into their recording software and send you a track on Aftertake.'
      : access?.canDownload ? 'You have permission to use this WAV for this collaboration. Keep the receipt with your session files.'
      : access?.request?.status === 'pending' ? 'Your request is with the artist. Refresh permissions to check for a decision.'
      : 'Ask the artist for permission to download the WAV, record in your own software and share the result here.'}</p>
    {loading && !access && <p className="small-empty" role="status">Checking download access…</p>}
    {access?.canDownload && <div className="download-actions"><button type="button" className="button primary" disabled={busy} onClick={() => void download('audio')}><Download size={17}/> Download WAV</button><button type="button" className="button secondary" disabled={busy} onClick={() => void download('receipt')}><FileCheck2 size={17}/> Save permission receipt</button></div>}
    {access?.canDownload && !idea.isDemo && idea.status !== 'closed' && <div className="mix-return">
      <div>
        <strong>Bring your mix back</strong>
        <p>Start at 0:00{idea.bpm ? ` at ${idea.bpm} BPM` : ''}. Export the original and your parts together in one file, up to {MAX_AUDIO_SECONDS / 60} minutes long.</p>
      </div>
      <button className="button secondary compact" type="button" disabled={busy} onClick={onReturn}><Upload size={16}/>Return a mix</button>
    </div>}
    {access && idea.license === 'restricted' && !own && <>
      {access.request && <div className={`permission-state permission-${access.request.status}`}><ShieldCheck size={18}/><div><strong>{statusText[access.request.status]}</strong><span>{date(access.request.updatedAt)}</span></div></div>}
      {!user ? <button type="button" className="button secondary" onClick={onAuth}><LockKeyhole size={17}/> Sign in to request access</button> : (!access.request || access.request.status === 'declined' || access.request.status === 'revoked') && <form className="stack-form download-request-form" onSubmit={request}><label className="field"><span>What would you like to add? <small>Optional</small></span><textarea name="note" rows={2} maxLength={1000} placeholder="I’d love to record a vocal harmony and a guitar part." /></label><label className="check-row"><input type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} required/><span>I agree to these terms. {access.scopeText}</span></label><button className="button secondary" disabled={busy || !accepted}><Download size={17}/> Request download</button></form>}
      {access.request?.status === 'declined' && <p className="fine-print">You can still message the artist. The original collaboration terms apply.</p>}
      {access.request?.status === 'revoked' && <p className="fine-print">Future downloads are blocked. Refer to your agreement for any copies you already have.</p>}
    </>}
    {access?.isOwner && idea.license === 'restricted' && <div className="download-requests"><h5>Download requests <span>{access.requests.filter(item => item.status === 'pending').length} pending</span></h5>{!access.requests.length ? <p className="small-empty">Requests from other artists will appear here.</p> : access.requests.map(item => <article className="download-request" key={item.id}><div className="request-person"><span className="avatar" style={{ background: item.requester.avatarColor }}>{item.requester.displayName.slice(0,2).toUpperCase()}</span><div><strong>{item.requester.displayName}</strong><span>@{item.requester.handle} · {date(item.createdAt)}</span></div><span className={`request-status request-${item.status}`}>{item.status === 'pending' ? 'Pending' : item.status === 'approved' ? 'Approved' : item.status === 'declined' ? 'Declined' : 'Revoked'}</span></div>{item.note && <p className="request-note">{item.note}</p>}<div className="request-actions"><button className="text-button" type="button" disabled={busy} onClick={() => onMessage(idea, item.requester.id)}><MessageCircle size={16}/> Message artist</button>{item.status === 'pending' && <><button className="button secondary compact" type="button" disabled={busy} onClick={() => { setApproval(item.id); setApprovalAccepted(false); }}><Check size={16}/> Approve</button><button className="text-button" type="button" disabled={busy} onClick={() => void decide(item, 'declined')}><X size={16}/> Decline</button></>}{item.status === 'approved' && <button className="text-button danger" type="button" disabled={busy} onClick={() => void decide(item, 'revoked')}>Revoke download access</button>}</div>{approval === item.id && item.status === 'pending' && <div className="approval-scope"><label className="check-row"><input type="checkbox" checked={approvalAccepted} onChange={event => setApprovalAccepted(event.target.checked)}/><span>I give <strong>{item.requester.displayName}</strong> permission under these terms. {item.scopeText}</span></label><div className="request-actions"><button className="button primary compact" type="button" disabled={busy || !approvalAccepted} onClick={() => void decide(item, 'approved')}>Confirm permission</button><button className="text-button" type="button" disabled={busy} onClick={() => setApproval(null)}>Cancel</button></div></div>}</article>)}</div>}
    {!idea.isDemo && !own && <div className="chat-invitation"><MessageCircle size={20}/><p>{access?.canDownload ? 'Discuss edits or credits with the artist.' : 'Want to talk first? You can message the artist without download access.'}</p><button className="button secondary compact" type="button" onClick={() => onMessage(idea)}>Message artist</button></div>}
    <p className="fine-print download-limits">{idea.license === 'restricted' ? 'Downloading does not authorize distribution outside Aftertake or a commercial release. ' : ''}These permissions control Aftertake downloads. Anyone who can play public audio may be able to capture it.</p>
    {success && <p className="success-message" role="status">{success}</p>}{error && <p className="error-message" role="alert">{error}</p>}
  </section>;
}
