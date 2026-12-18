import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Flag, LockKeyhole, MessageCircle, RefreshCw, Send, ShieldBan } from 'lucide-react';
import { musicApi } from './api';
import type { Conversation, PrivateMessage, User } from './types';

interface ThreadResponse { conversation: Conversation; messages: PrivateMessage[]; hasMore?: boolean; nextBefore?: string | null }
const timestamp = (value: string) => new Date(value).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });
const mergeMessages = (left: PrivateMessage[], right: PrivateMessage[]) => [...new Map([...left, ...right].map(item => [item.id, item])).values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

export default function Conversations({ user, selectedId, onSelect, onOpenIdea }: { user: User; selectedId: string | null; onSelect: (id: string | null) => void; onOpenIdea: (id: string) => void }) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [thread, setThread] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<PrivateMessage[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [threadLoading, setThreadLoading] = useState(false);
  const [listError, setListError] = useState('');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [reportedMessage, setReportedMessage] = useState<string | null>(null);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [olderLoading, setOlderLoading] = useState(false);
  const mutation = useRef(false);
  const listSequence = useRef(0);
  const threadSequence = useRef(0);
  const olderLoaded = useRef(false);
  const messagePane = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  useEffect(() => {
    if (followLatest.current && messagePane.current) messagePane.current.scrollTop = messagePane.current.scrollHeight;
  }, [messages]);

  const loadList = useCallback(async () => {
    const sequence = ++listSequence.current;
    try { const result = await musicApi<{ conversations: Conversation[] }>('/api/conversations'); if (sequence === listSequence.current) { setConversations(result.conversations); setListError(''); } }
    catch (err) { if (sequence === listSequence.current) setListError((err as Error).message); }
    finally { if (sequence === listSequence.current) setListLoading(false); }
  }, []);
  const loadThread = useCallback(async () => {
    if (!selectedId) return;
    const sequence = ++threadSequence.current;
    try {
      const result = await musicApi<ThreadResponse>(`/api/conversations/${selectedId}`);
      if (sequence !== threadSequence.current) return;
      setThread(result.conversation); setMessages(current => mergeMessages(current, result.messages));
      if (!olderLoaded.current) setNextBefore(result.hasMore ? result.nextBefore || result.messages[0]?.id || null : null);
      setError('');
    } catch (err) { if (sequence === threadSequence.current) setError((err as Error).message); }
    finally { if (sequence === threadSequence.current) setThreadLoading(false); }
  }, [selectedId]);

  useEffect(() => { void loadList(); return () => { listSequence.current++; }; }, [loadList]);
  useEffect(() => {
    setThread(null); setMessages([]); setText(''); setError(''); setFeedback(''); setReportedMessage(null); setNextBefore(null); olderLoaded.current = false; followLatest.current = true;
    setThreadLoading(!!selectedId); void loadThread();
    return () => { threadSequence.current++; };
  }, [selectedId, loadThread]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) { void loadList(); void loadThread(); } };
    const timer = window.setInterval(refresh, 6000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [loadList, loadThread]);

  async function perform(action: () => Promise<void>) {
    if (mutation.current) return;
    mutation.current = true; setBusy(true); setError(''); setFeedback('');
    try { await action(); }
    catch (err) { setError((err as Error).message); }
    finally { mutation.current = false; setBusy(false); }
  }
  async function send(event: FormEvent) {
    event.preventDefault(); const value = text.trim();
    if (!thread || !value || value.length > 2000 || thread.blockedByMe || thread.blockedByOther) return;
    await perform(async () => {
      const result = await musicApi<{ message: PrivateMessage }>(`/api/conversations/${thread.id}/messages`, { method: 'POST', body: JSON.stringify({ text: value }) });
      followLatest.current = true; setMessages(current => mergeMessages(current, [result.message])); setText(''); await loadList();
    });
  }
  async function block() {
    if (!thread) return;
    const wasBlocked = thread.blockedByMe;
    await perform(async () => {
      await musicApi(wasBlocked ? `/api/blocks/${thread.otherArtist.id}` : '/api/blocks', { method: wasBlocked ? 'DELETE' : 'POST', ...(wasBlocked ? {} : { body: JSON.stringify({ artistId: thread.otherArtist.id }) }) });
      await loadThread(); await loadList();
      setFeedback(wasBlocked ? 'Artist unblocked.' : 'Artist blocked. Neither of you can message the other or download each other’s restricted tracks.');
    });
  }
  async function report(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!reportedMessage) return;
    const reason = String(new FormData(event.currentTarget).get('reason') || '').trim();
    await perform(async () => {
      const result = await musicApi<{ id: string; status: 'received' }>('/api/message-reports', { method: 'POST', body: JSON.stringify({ messageId: reportedMessage, reason }) });
      setReportedMessage(null); setFeedback(`We received your report. Reference ${result.id}. No team is actively reviewing messages in the local beta.`);
    });
  }
  async function older() {
    if (!selectedId || !nextBefore || olderLoading) return;
    const sequence = threadSequence.current;
    setOlderLoading(true);
    try {
      const result = await musicApi<ThreadResponse>(`/api/conversations/${selectedId}?before=${encodeURIComponent(nextBefore)}`);
      if (sequence !== threadSequence.current) return;
      olderLoaded.current = true; followLatest.current = false; setMessages(current => mergeMessages(result.messages, current)); setNextBefore(result.hasMore ? result.nextBefore || null : null);
    } catch (err) { if (sequence === threadSequence.current) setError((err as Error).message); }
    finally { setOlderLoading(false); }
  }
  return <section className="messages-page">
    <div className="page-heading"><div className="eyebrow">WORK TOGETHER</div><h1>Studio conversations</h1><p>Talk through a take, share feedback or plan the next mix.</p></div>
    <div className={`inbox-layout ${selectedId ? 'has-thread' : ''}`}>
      <aside className="conversation-list" aria-label="Your conversations"><div className="inbox-list-heading"><h2>Direct messages</h2><button className="icon-button" type="button" aria-label="Refresh conversations" onClick={() => void loadList()}><RefreshCw size={17}/></button></div>{listError && <p role="alert" className="error-message">{listError}</p>}{listLoading ? <p className="small-empty" role="status">Loading messages…</p> : !conversations.length ? <div className="inbox-empty"><MessageCircle size={28}/><p>No conversations yet.</p><span>Open an idea to message its creator.</span></div> : conversations.map(item => <button key={item.id} type="button" className={`conversation-preview ${selectedId === item.id ? 'selected' : ''}`} aria-pressed={selectedId === item.id} disabled={busy} onClick={() => onSelect(item.id)}><span className="avatar" style={{ background: item.otherArtist.avatarColor }}>{item.otherArtist.displayName.slice(0,2).toUpperCase()}</span><span className="conversation-summary"><strong>{item.otherArtist.displayName}</strong><span>{item.ideaTitle}</span><span className="last-message">{item.blockedByMe ? 'Blocked artist' : item.lastMessage || 'Start a conversation'}</span><time>{timestamp(item.lastMessageAt || item.createdAt)}</time></span></button>)}</aside>
      <section className="conversation-thread" aria-label="Current conversation">{!selectedId ? <div className="inbox-placeholder"><MessageCircle size={38}/><h2>Start with a message.</h2><p>Choose a conversation or reach out to an artist whose idea inspires you.</p></div> : threadLoading && !thread ? <p className="small-empty" role="status">Opening conversation…</p> : thread ? <><header className="thread-header"><button type="button" className="icon-button inbox-back" aria-label="Back to conversations" disabled={busy} onClick={() => onSelect(null)}><ArrowLeft size={20}/></button><span className="avatar" style={{ background: thread.otherArtist.avatarColor }}>{thread.otherArtist.displayName.slice(0,2).toUpperCase()}</span><div><h2>{thread.otherArtist.displayName}</h2><button type="button" className="text-button thread-idea" onClick={() => onOpenIdea(thread.ideaId)}>View “{thread.ideaTitle}”</button></div><button type="button" className="text-button thread-block" disabled={busy} onClick={() => void block()}><ShieldBan size={16}/>{thread.blockedByMe ? 'Unblock' : 'Block'}</button></header><p className="chat-privacy"><LockKeyhole size={15}/> Only you two can see this chat in the app. Messages are stored on the server without end-to-end encryption.</p><div ref={messagePane} onScroll={event=>{const pane=event.currentTarget;followLatest.current=pane.scrollHeight-pane.scrollTop-pane.clientHeight<80;}} className="private-messages" role="log" aria-label="Messages" aria-live="polite" aria-relevant="additions text">{nextBefore && <button type="button" className="button secondary compact older-messages" disabled={olderLoading} onClick={() => void older()}>{olderLoading ? 'Loading…' : 'Load earlier messages'}</button>}{!messages.length && <p className="small-empty">Tell the artist what caught your ear and what you’d like to add.</p>}{messages.map(item => <article key={item.id} className={`private-message ${item.author.id === user.id ? 'own-message' : ''}`}><div className="message-meta"><strong>{item.author.id === user.id ? 'You' : item.author.displayName}</strong><time>{timestamp(item.createdAt)}</time></div><p>{item.text}</p>{item.author.id !== user.id && <button type="button" className="text-button message-report" aria-label={`Report message from ${timestamp(item.createdAt)}`} onClick={() => setReportedMessage(reportedMessage === item.id ? null : item.id)}><Flag size={13}/> Report</button>}</article>)}</div>{reportedMessage && <form className="message-report-form" onSubmit={report}><label className="field"><span>Why are you reporting this message?</span><select name="reason" required><option>Abuse or harassment</option><option>Spam</option><option>Copyright</option><option>Other issue</option></select></label><div className="request-actions"><button className="button secondary compact" disabled={busy}>Submit report</button><button className="text-button" type="button" onClick={() => setReportedMessage(null)}>Cancel</button></div></form>}{thread.blockedByMe || thread.blockedByOther ? <p className="chat-blocked" role="status"><ShieldBan size={18}/>{thread.blockedByMe ? 'You blocked this artist. Unblock them to resume the conversation.' : 'You can’t message this artist right now.'}</p> : <form className="private-message-form" onSubmit={send}><label className="field"><span className="sr-only">Private message</span><textarea value={text} onChange={event => setText(event.target.value)} rows={3} maxLength={2000} required placeholder="Write a message…" disabled={busy}/></label><div><span>{text.length}/2,000</span><button className="button primary" disabled={busy || !text.trim()}><Send size={17}/> Send message</button></div></form>}<p className="chat-terms-note">Chatting doesn’t automatically transfer rights or grant download permission. Before a release, agree on permissions, credits and splits in writing with everyone who holds rights.</p></> : null}{error && <div className="thread-error"><p className="error-message" role="alert">{error}</p><button type="button" className="text-button" onClick={() => void loadThread()}>Try again</button><button type="button" className="text-button" onClick={() => onSelect(null)}>Back to conversations</button></div>}{feedback && <p className="success-message" role="status">{feedback}</p>}</section>
    </div>
  </section>;
}
