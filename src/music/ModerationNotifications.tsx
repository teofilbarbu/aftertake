import { useEffect, useRef, useState } from 'react';
import { Bell, Check, ChevronDown, RefreshCw, ShieldCheck } from 'lucide-react';
import { musicApi } from './api';
import { actionPastLabel, moderationDate, type ModerationNotification } from './moderation-types';

const PAGE_SIZE = 100;
interface NotificationsPage {
  notifications: ModerationNotification[]; unreadCount: number;
  total: number; limit: number; offset: number; hasMore: boolean;
}

export default function ModerationNotifications({ onUnreadCount }: { onUnreadCount: (count: number) => void }) {
  const [notifications, setNotifications] = useState<ModerationNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<string[]>([]);
  const [reload, setReload] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    void musicApi<NotificationsPage>(`/api/me/moderation-notifications?limit=${PAGE_SIZE}&offset=0`)
      .then(result => { if (active) {
        setNotifications(result.notifications); onUnreadCount(result.unreadCount);
        setTotal(result.total); setHasMore(result.hasMore);
        setNextOffset(result.offset + result.notifications.length);
      } })
      .catch(err => { if (active) setError((err as Error).message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload, onUnreadCount]);
  async function loadMore() {
    setLoadingMore(true); setError('');
    try {
      const result = await musicApi<NotificationsPage>(`/api/me/moderation-notifications?limit=${PAGE_SIZE}&offset=${nextOffset}`);
      if (!mounted.current) return;
      setNotifications(items => {
        const knownIds = new Set(items.map(item => item.id));
        return [...items, ...result.notifications.filter(item => {
          if (knownIds.has(item.id)) return false;
          knownIds.add(item.id); return true;
        })];
      });
      onUnreadCount(result.unreadCount); setTotal(result.total); setHasMore(result.hasMore);
      setNextOffset(result.offset + result.notifications.length);
    } catch (err) { if (mounted.current) setError(`Couldn’t load older notifications. ${(err as Error).message}`); }
    finally { if (mounted.current) setLoadingMore(false); }
  }
  async function markRead(id: string) {
    setPending(items => [...items, id]); setError('');
    try {
      await musicApi(`/api/me/moderation-notifications/${encodeURIComponent(id)}/read`, { method: 'POST' });
      if (!mounted.current) return;
      setNotifications(items => items.map(item => item.id === id ? { ...item, readAt: new Date().toISOString() } : item));
      // Reconcile the global badge without dropping pages already loaded by the reader.
      try {
        const result = await musicApi<NotificationsPage>('/api/me/moderation-notifications?limit=1&offset=0');
        if (mounted.current) { onUnreadCount(result.unreadCount); setTotal(result.total); }
      } catch (err) { if (mounted.current) setError(`Marked as read. Couldn’t update the unread count. ${(err as Error).message}`); }
    } catch (err) { if (mounted.current) setError((err as Error).message); }
    finally { if (mounted.current) setPending(items => items.filter(item => item !== id)); }
  }
  return <section className="notifications-page">
    <div className="page-heading"><div className="eyebrow">YOUR ACCOUNT · NOTIFICATIONS</div><h1>Updates about your music</h1><p>Review Aftertake’s decisions on copyright reports and the reasons behind them.</p></div>
    <div className="notifications-heading"><h2><Bell size={20} /> Moderation notifications</h2><button className="button secondary compact" disabled={loading || loadingMore || pending.length > 0} onClick={() => setReload(value => value + 1)}><RefreshCw size={15} /> Refresh</button></div>
    {error && <p className="error-message" role="alert">{error}</p>}
    {loading && <p className="small-empty" role="status">Loading notifications…</p>}
    {!loading && !error && !notifications.length && <div className="empty-state"><ShieldCheck size={30} /><h3>No moderation notifications.</h3><p>Decisions about your music will appear here.</p></div>}
    <div className="moderation-notifications" aria-busy={loading || loadingMore}>{notifications.map(notification => <article className={`moderation-notification ${!notification.readAt ? 'unread' : ''}`} key={notification.id}><div className="notification-topline"><span className="case-status">{actionPastLabel[notification.action] || notification.action}</span><time dateTime={notification.createdAt}>{moderationDate(notification.createdAt)}</time></div><h3>{notification.title || 'Reported content'}</h3><p className="case-text">{notification.reason}</p><p className="case-reference">Report ID · {notification.noticeId}</p>{notification.reviewContact ? <p className="fine-print">For questions or to request another review, contact {notification.reviewContact}. Include the report ID and your explanation.</p> : <p className="fine-print">We’ll add a contact for questions and review requests before launch. Operating company (TODO).</p>}<div className="notification-bottomline"><span>{notification.readAt ? 'Read' : 'Unread'}</span>{!notification.readAt && <button className="text-button" disabled={loading || loadingMore || pending.length > 0} onClick={() => void markRead(notification.id)}><Check size={15} /> {pending.includes(notification.id) ? 'Saving…' : 'Mark as read'}</button>}</div></article>)}</div>
    {notifications.length > 0 && <div className="notifications-pagination"><p className="fine-print" role="status">{loadingMore ? 'Loading older notifications…' : `Showing ${notifications.length} of ${total} notification${total === 1 ? '' : 's'}.`}</p>{hasMore && <button className="button secondary" disabled={loading || loadingMore || pending.length > 0} onClick={() => void loadMore()}><ChevronDown size={17} />{loadingMore ? 'Loading…' : 'Load older notifications'}</button>}<p className="fine-print">Refresh to see your latest notifications. The menu shows the total number of unread notifications.</p></div>}
    <p className="fine-print notifications-note">These updates describe platform decisions. They do not determine legal ownership. A moderator can review and lift a restriction while other restrictions remain in effect.</p>
  </section>;
}
