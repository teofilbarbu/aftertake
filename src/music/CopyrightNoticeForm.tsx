import { useRef, useState, type FormEvent } from 'react';
import { Copyright, Send } from 'lucide-react';
import { musicApi } from './api';

/** A local notice receipt is not a moderation decision or an ownership certificate. */
export default function CopyrightNoticeForm({ ideaId, contributionId, onCancel }: { ideaId?: string; contributionId?: string; onCancel?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState('');
  const pending = useRef(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const values = new FormData(event.currentTarget);
    pending.current = true; setBusy(true); setError('');
    try {
      const result = await musicApi<{ id: string; status: 'received' }>('/api/copyright-notices', {
        method: 'POST', body: JSON.stringify({
          ideaId: ideaId || String(values.get('ideaId') || '').trim(),
          contributionId: contributionId || undefined,
          claimantName: values.get('claimantName'), contactEmail: values.get('contactEmail'),
          relationship: values.get('relationship'), originalWork: values.get('originalWork'),
          evidenceUrl: values.get('evidenceUrl'), details: values.get('details'),
          goodFaith: values.get('goodFaith') === 'on', accuracyConfirmed: values.get('accuracyConfirmed') === 'on',
        }),
      });
      setReceipt(result.id);
    } catch (err) { setError((err as Error).message); }
    finally { pending.current = false; setBusy(false); }
  }
  if (receipt) return <div className="form-notice" role="status"><Copyright size={22} aria-hidden="true"/><div><strong>Copyright notice received.</strong><p>Report ID · <code style={{ overflowWrap: 'anywhere' }}>{receipt}</code></p><p>Keep this ID. Designated moderators can review the report privately. Receiving a report does not establish infringement or remove content automatically. Email delivery depends on the server configuration. Local test mode sends no emails. We still need to add the operating company and review contact before launch (TODO).</p>{onCancel && <button type="button" className="button secondary" onClick={onCancel}>Close</button>}</div></div>;
  return <form className="stack-form copyright-notice-form" onSubmit={submit}>
    <h3><Copyright size={20} aria-hidden="true"/> File a copyright notice</h3>
    <p className="form-intro">You don’t need an account. Identify the work and explain why you believe this post infringes your rights or the rights of someone you represent.</p>
    {!ideaId && <label className="field"><span>Aftertake idea ID</span><input name="ideaId" required maxLength={100} placeholder="ID shown in the idea details"/><small>To fill this in automatically, open the idea and select “File a copyright notice”.</small></label>}
    <div className="form-grid"><label className="field"><span>Your name or the rights holder’s name</span><input name="claimantName" autoComplete="name" required minLength={2} maxLength={120}/></label><label className="field"><span>Contact email</span><input name="contactEmail" type="email" autoComplete="email" required maxLength={254}/></label></div>
    <label className="field"><span>Who is filing this report?</span><select name="relationship"><option value="owner">Rights holder</option><option value="representative">Authorized representative</option></select></label>
    <label className="field"><span>Original work and rights holders</span><textarea name="originalWork" rows={3} minLength={10} maxLength={2000} required placeholder="Include the title, creators, recording, and when and where it was published, if applicable."/></label>
    <label className="field"><span>Link to the source or evidence (optional)</span><input name="evidenceUrl" type="url" maxLength={2000} placeholder="https://…"/><small>Leave out passwords, identity documents and links that grant private access.</small></label>
    <label className="field"><span>Why do you believe this use is unauthorized?</span><textarea name="details" rows={4} minLength={20} maxLength={3000} required placeholder="Identify the relevant part of the recording, the rights involved and any agreements or licenses you know of."/></label>
    <label className="check-row"><input name="goodFaith" type="checkbox" required/><span>I believe in good faith that the use described here is not authorized by the rights holder, their representative or the law.</span></label>
    <label className="check-row"><input name="accuracyConfirmed" type="checkbox" required/><span>I confirm that this information is accurate and complete to the best of my knowledge and that I am the rights holder or their authorized representative.</span></label>
    <p className="fine-print">The server stores your report and a copy of the audio, when available, for manual review. Moderators can see your contact details. The creator cannot. The parties may receive the reasons for any action. Operating company and review contact (TODO). We still need to appoint the people responsible before launch.</p>
    {error && <p className="error-message" role="alert">{error}</p>}
    <div className="form-actions">{onCancel && <button type="button" className="button secondary" disabled={busy} onClick={onCancel}>Cancel</button>}<button className="button primary" disabled={busy}><Send size={17} aria-hidden="true"/>{busy ? 'Submitting…' : 'Submit notice'}</button></div>
  </form>;
}
