import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, AudioLines, ExternalLink, FileCheck2, RefreshCw, ShieldCheck } from 'lucide-react';
import { musicApi, musicBlob } from './api';
import { actionPastLabel, caseStatusLabel, decisionLabel, moderationDate, type CaseStatus, type CaseSummary, type CopyrightCase, type DecisionAction } from './moderation-types';

const PAGE_SIZE = 20;
const deliveryLabel = { queued: 'Queued', disabled: 'Delivery not configured', sent: 'Sent', failed: 'Delivery failed', local: 'Saved locally for testing' };

function EvidenceAudio({ notice }: { notice: CopyrightCase }) {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  async function load() {
    setLoading(true); setError('');
    try {
      const blob = await musicBlob(`/api/moderation/copyright-notices/${encodeURIComponent(notice.id)}/audio`);
      if (mounted.current) setUrl(URL.createObjectURL(blob));
    } catch (err) { if (mounted.current) setError((err as Error).message); }
    finally { if (mounted.current) setLoading(false); }
  }
  return <section className="case-section">
    <h3><AudioLines size={17} /> Audio evidence</h3>
    <p className="fine-print">This private copy is available to moderators for this case. Listening alone cannot establish ownership.</p>
    {notice.evidence.available ? <>
      {url ? <audio controls preload="metadata" src={url} aria-label="Audio evidence for the reported content" /> : <button className="button secondary" disabled={loading} onClick={() => void load()}>{loading ? 'Loading evidence…' : 'Load audio evidence'}</button>}
      <dl className="case-facts compact-facts"><div><dt>Size</dt><dd>{Math.ceil(notice.evidence.bytes / 1024).toLocaleString('en-GB')} KiB</dd></div><div><dt>SHA-256 hash</dt><dd className="case-hash">{notice.evidence.sha256 || 'Unavailable'}</dd></div></dl>
    </> : <p className="small-empty">Audio evidence is unavailable. Check the information saved with this report.</p>}
    {error && <p className="error-message" role="alert">{error}</p>}
  </section>;
}

function EvidenceLink({ value }: { value: string }) {
  if (!value) return <span>Not provided</span>;
  let safe = false;
  try { safe = ['https:', 'http:'].includes(new URL(value).protocol); } catch { /* Display invalid references as plain text. */ }
  return safe ? <a className="case-external-link" href={value} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{value}<ExternalLink size={13} /><span className="sr-only"> (opens in a new tab)</span></a> : <span>{value}</span>;
}

function CaseDetail({ id, onBack, onChanged }: { id: string; onBack: () => void; onChanged: () => void }) {
  const [notice, setNotice] = useState<CopyrightCase | null>(null);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [action, setAction] = useState<DecisionAction>('review');
  const [reason, setReason] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    void musicApi<{ notice: CopyrightCase }>(`/api/moderation/copyright-notices/${encodeURIComponent(id)}`)
      .then(result => { if (active) { setNotice(result.notice); heading.current?.focus(); } })
      .catch(err => { if (active) setError((err as Error).message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id, reload]);

  async function decide(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!notice) return;
    if (reason.trim().length < 20) { setError('Explain your decision in at least 20 characters.'); return; }
    setBusy(true); setError(''); setSuccess('');
    try {
      const result = await musicApi<{ notice: CopyrightCase }>(`/api/moderation/copyright-notices/${encodeURIComponent(id)}/decisions`, {
        method: 'POST', body: JSON.stringify({ expectedVersion: notice.version, action, reason: reason.trim() }),
      });
      setNotice(result.notice); setReason(''); setAction('review');
      setSuccess('Decision saved to the case history. Check notification delivery below.');
      onChanged();
    } catch (err) {
      const failure = err as Error & { status?: number };
      setError(failure.status === 409 ? `${failure.message} Reload the case and review its history before resubmitting.` : failure.message);
    } finally { setBusy(false); }
  }

  async function retryNotifications() {
    setRetrying(true); setError(''); setSuccess('');
    try {
      const result = await musicApi<{ notice: CopyrightCase }>(`/api/moderation/copyright-notices/${encodeURIComponent(id)}/notifications/retry`, { method: 'POST' });
      setNotice(result.notice);
      setSuccess('Notification status updated. Check each delivery below.');
    } catch (err) { setError((err as Error).message); }
    finally { setRetrying(false); }
  }

  const unavailableAction = !!notice && (action === 'restrict' && (!notice.targetAvailable || notice.restrictionActive) || action === 'restore' && !notice.restrictionActive || action === 'no_action' && notice.restrictionActive);
  return <article className="case-detail" aria-busy={loading}>
    <div className="case-detail-tools"><button className="text-button" onClick={onBack}><ArrowLeft size={15} /> Back to reports</button><button className="icon-button" aria-label="Reload case" disabled={loading || busy || retrying} onClick={() => { setSuccess(''); setReload(value => value + 1); }}><RefreshCw size={17} /></button></div>
    {loading && <p className="small-empty" role="status">Loading case…</p>}
    {error && <p className="error-message" role="alert">{error}</p>}
    {success && <p className="success-message" role="status">{success}</p>}
    {notice && <>
      <header className="case-detail-header"><div className="eyebrow">COPYRIGHT CASE · VERSION {notice.version}</div><h2 ref={heading} tabIndex={-1}>{notice.title || 'Untitled'}</h2><span className={`case-status status-${notice.status}`}>{caseStatusLabel[notice.status]}</span><p className="case-reference">{notice.id}</p></header>
      <dl className="case-facts">
        <div><dt>Reported content</dt><dd>{notice.targetType === 'idea' ? 'Audio idea' : 'Audio contribution'} · {notice.targetId}</dd></div>
        <div><dt>Received</dt><dd>{moderationDate(notice.createdAt)}</dd></div>
        <div><dt>Restriction for this case</dt><dd>{notice.restrictionActive ? 'Active' : 'Inactive'}</dd></div>
        <div><dt>Current content</dt><dd>{!notice.targetAvailable ? 'No longer available' : notice.currentTarget?.restricted ? 'Restricted access' : 'Available'}</dd></div>
      </dl>
      <section className="case-section"><h3>Report details <span className="private-label">Moderators only</span></h3>
        <dl className="case-facts claim-facts"><div><dt>Claimant</dt><dd>{notice.claim.claimantName}</dd></div><div><dt>Contact email</dt><dd>{notice.claim.contactEmail}</dd></div><div><dt>Claimant’s role</dt><dd>{notice.claim.relationship === 'owner' ? 'Rights holder' : notice.claim.relationship === 'representative' ? 'Authorized representative' : notice.claim.relationship}</dd></div><div><dt>Original work</dt><dd>{notice.claim.originalWork}</dd></div><div><dt>External reference</dt><dd><EvidenceLink value={notice.claim.evidenceUrl} /></dd></div><div><dt>Description</dt><dd>{notice.claim.details}</dd></div><div><dt>Declarations</dt><dd>Good faith {notice.claim.goodFaith ? 'confirmed' : 'unconfirmed'} · Accuracy {notice.claim.accuracyConfirmed ? 'confirmed' : 'unconfirmed'}</dd></div></dl>
        <p className="fine-print">The creator cannot see the claimant’s email. External links load only when you open them.</p>
      </section>
      {notice.currentTarget && <section className="case-section"><h3>Current content</h3><p><strong>{notice.currentTarget.title}</strong> · {notice.currentTarget.author?.displayName || 'Creator unavailable'}</p><p className="case-text">{notice.currentTarget.description}</p><p className="fine-print">Declared license · {notice.currentTarget.license === 'cc-by-4.0' ? 'CC BY 4.0' : 'Restricted collaboration'}</p></section>}
      <details className="case-snapshot"><summary>Snapshot at the time of the report</summary><pre>{JSON.stringify(notice.targetSnapshot, null, 2)}</pre></details>
      <EvidenceAudio key={notice.id} notice={notice} />
      <section className="case-section decision-section"><h3><ShieldCheck size={18} /> Platform decision</h3>
        <p className="fine-print">This decision applies only to the content identified in this case. It does not determine legal ownership. Lifting a restriction leaves other open cases in place.</p>
        <form className="stack-form" onSubmit={decide}>
          <label className="field"><span>Action</span><select value={action} disabled={busy || retrying || loading} onChange={event => setAction(event.target.value as DecisionAction)}>{(Object.keys(decisionLabel) as DecisionAction[]).map(value => <option key={value} value={value} disabled={value === 'restrict' && (!notice.targetAvailable || notice.restrictionActive) || value === 'restore' && !notice.restrictionActive || value === 'no_action' && notice.restrictionActive}>{decisionLabel[value]}</option>)}</select></label>
          <label className="field"><span>Reason to share with the parties</span><textarea value={reason} disabled={busy || retrying || loading} onChange={event => setReason(event.target.value)} minLength={20} maxLength={4000} rows={5} required placeholder="Describe what you reviewed, why you chose this action and what else you need." aria-describedby="decision-reason-help" /></label>
          <p id="decision-reason-help" className="fine-print">Use 20–4,000 characters. The creator and claimant may receive this explanation. Omit private contact details and unnecessary personal information.</p>
          {action === 'restrict' && <p className="decision-warning">You’re about to restrict access to the {notice.targetType === 'idea' ? 'idea' : 'contribution'} “{notice.title}”. You can lift the restriction later by providing a new reason.</p>}
          {action === 'restore' && <p className="decision-warning">This lifts only the restriction for this case. Other restrictions on the same content remain in effect.</p>}
          {unavailableAction && <p className="error-message">This action is no longer available. Choose another.</p>}
          <button className="button primary" disabled={busy || retrying || loading || unavailableAction}>{busy ? 'Saving…' : 'Save decision'}<FileCheck2 size={17} /></button>
        </form>
      </section>
      <section className="case-section"><h3>Case history</h3><ol className="case-history"><li><span className="history-dot" aria-hidden="true" /><div><strong>Report received</strong><p className="history-meta">{moderationDate(notice.createdAt)}</p><p className="case-text">Queued for manual review.</p></div></li>{notice.history.map(event => <li key={event.id}><span className="history-dot" aria-hidden="true" /><div><strong>{actionPastLabel[event.action] || event.action}</strong><p className="history-meta">{event.actor?.displayName || 'Initial entry'} · {moderationDate(event.createdAt)} · v{event.version}</p><p className="case-text">{event.reason || 'Report received for review.'}</p><span className={`case-status status-${event.status}`}>{caseStatusLabel[event.status]}</span></div></li>)}</ol></section>
      <section className="case-section"><h3>Email notifications</h3>{notice.notifications.length ? <ul className="case-deliveries">{notice.notifications.map(notification => <li key={notification.id}><span>{notification.recipientType === 'author' ? 'Creator' : 'Claimant'}<small>{moderationDate(notification.sentAt || notification.createdAt)}</small></span><span className={`delivery-state delivery-${notification.status}`}>{deliveryLabel[notification.status]}</span></li>)}</ul> : <p className="small-empty">No notifications for this case.</p>}<p className="fine-print">Delivery status is independent of the decision. “Sent” means the email provider accepted the message. It does not confirm the recipient read it. “Saved locally for testing” means the server kept the message without sending it.</p>{notice.notifications.some(notification => ['queued', 'failed', 'disabled'].includes(notification.status)) && <button className="button secondary" disabled={retrying || busy || loading} onClick={() => void retryNotifications()}><RefreshCw size={15} />{retrying ? 'Checking delivery…' : 'Retry unsent notifications'}</button>}</section>
    </>}
  </article>;
}

export default function ModerationDashboard({ onDecision }: { onDecision: () => void }) {
  const [status, setStatus] = useState<CaseStatus | 'all'>('all');
  const [offset, setOffset] = useState(0);
  const [notices, setNotices] = useState<CaseSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    void musicApi<{ notices: CaseSummary[]; total: number }>(`/api/moderation/copyright-notices?status=${status}&limit=${PAGE_SIZE}&offset=${offset}`)
      .then(result => { if (active) { setNotices(result.notices); setTotal(result.total); } })
      .catch(err => { if (active) setError((err as Error).message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [status, offset, reload]);

  return <section className="moderation-page">
    <div className="page-heading"><div className="eyebrow">MODERATORS ONLY</div><h1>Copyright review</h1><p>Review reports, document decisions and manage restrictions.</p></div>
    <div className="moderation-intro"><ShieldCheck size={23} /><p>Review each report and its evidence. Platform decisions have no force as legal judgments. Use private case data only to investigate the report.</p></div>
    <div className={`moderation-layout ${selected ? 'has-case' : ''}`}>
      <section className="case-list" aria-label="Copyright reports" aria-busy={loading}>
        <div className="case-list-controls"><label className="field"><span>Report status</span><select value={status} onChange={event => { setStatus(event.target.value as CaseStatus | 'all'); setOffset(0); setSelected(null); }}><option value="all">All reports</option>{(Object.keys(caseStatusLabel) as CaseStatus[]).map(value => <option key={value} value={value}>{caseStatusLabel[value]}</option>)}</select></label><button className="icon-button" aria-label="Refresh reports" disabled={loading} onClick={() => setReload(value => value + 1)}><RefreshCw size={18} /></button></div>
        <p className="case-count" role="status">{loading ? 'Loading…' : `${total} ${total === 1 ? 'report' : 'reports'}`}</p>
        {error && <p className="error-message" role="alert">{error}</p>}
        {!loading && !error && !notices.length && <div className="inbox-empty"><FileCheck2 size={26} /><p>No reports in this list.</p><span>New reports appear here for manual review.</span></div>}
        {notices.map(notice => <button key={notice.id} className={`case-preview ${selected === notice.id ? 'selected' : ''}`} onClick={() => setSelected(notice.id)} aria-current={selected === notice.id ? 'true' : undefined}><span className={`case-status status-${notice.status}`}>{caseStatusLabel[notice.status]}</span><strong>{notice.title || 'Untitled'}</strong><span>{notice.targetType === 'idea' ? 'Idea' : 'Contribution'} · {notice.claimantName}</span><time dateTime={notice.createdAt}>{moderationDate(notice.createdAt)}</time>{notice.restrictionActive && <span className="case-restricted-indicator">Active restriction</span>}</button>)}
        <div className="case-pagination"><button className="icon-button" aria-label="Previous page of reports" disabled={loading || offset === 0} onClick={() => { setOffset(Math.max(0, offset - PAGE_SIZE)); setSelected(null); }}><ArrowLeft size={17} /></button><span>{total ? `${offset + 1}–${Math.min(offset + PAGE_SIZE, total)} of ${total}` : '0 reports'}</span><button className="icon-button" aria-label="Next page of reports" disabled={loading || offset + PAGE_SIZE >= total} onClick={() => { setOffset(offset + PAGE_SIZE); setSelected(null); }}><ArrowRight size={17} /></button></div>
      </section>
      {selected ? <CaseDetail key={selected} id={selected} onBack={() => setSelected(null)} onChanged={() => { setReload(value => value + 1); onDecision(); }} /> : <div className="case-placeholder"><ShieldCheck size={34} /><h2>Select a report</h2><p>View the content, the claimant’s statements and the full history of actions.</p><span className="placeholder-vector" aria-hidden="true">✳</span></div>}
    </div>
  </section>;
}
