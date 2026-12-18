import { useState } from 'react';
import { Download, FileCheck2, LockKeyhole } from 'lucide-react';
import { downloadMusicFile, musicApi } from './api';
import type { Contribution, Idea, User } from './types';

interface Props {
  item: Contribution;
  idea: Idea;
  user: User | null;
  onUpdated: (allowed: boolean) => void;
}

export default function ReturnAccess({ item, idea, user, onUpdated }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const mine = user?.id === item.author.id;
  const owner = user?.id === idea.author.id;
  const open = item.license === 'cc-by-4.0';
  if (!open && !mine && !owner) return null;
  const base = `/api/ideas/${idea.id}/contributions/${item.id}`;
  async function act(action: 'save' | 'grant' | 'revoke') {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (action === 'save') {
        await downloadMusicFile(base + '/download', `aftertake-${item.id}.wav`);
        setNotice('Your WAV is ready to save.');
      } else {
        const result = await musicApi<{ allowOwnerDownload: boolean }>(base + '/download-access', {
          method: 'PATCH',
          body: JSON.stringify({ allowOwnerDownload: action === 'grant' }),
        });
        onUpdated(result.allowOwnerDownload);
        setNotice(result.allowOwnerDownload ? 'Download access granted.' : 'Access revoked. Existing copies are unaffected.');
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally { setBusy(false); }
  }
  return <div className="return-access">
    {open || mine || (owner && item.allowOwnerDownload)
      ? <button className="text-button" type="button" disabled={busy} onClick={() => void act('save')}>
          <Download size={15}/>Download {item.mode === 'full' ? 'mix' : 'track'} WAV
        </button>
      : <p className="fine-print"><LockKeyhole size={13}/> The artist has not enabled downloads for this track.</p>}
    {mine && !owner && !open && <div className="return-permission">
      <p className="fine-print">{item.allowOwnerDownload
        ? `${idea.author.displayName} can download this track to work on this collaboration offline. Revoking access stops future downloads.`
        : `Allow ${idea.author.displayName} to download this track for this collaboration only. Distribution and commercial release need separate permission.`}</p>
      <button className="button secondary compact" type="button" disabled={busy}
        onClick={() => void act(item.allowOwnerDownload ? 'revoke' : 'grant')}>
        {item.allowOwnerDownload ? <LockKeyhole size={15}/> : <FileCheck2 size={15}/>}
        {item.allowOwnerDownload ? 'Revoke download access' : 'Allow owner to download'}
      </button>
    </div>}
    {notice && <p className="success-message" role="status">{notice}</p>}
    {error && <p className="error-message" role="alert">{error}</p>}
  </div>;
}
