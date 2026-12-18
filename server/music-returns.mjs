import { randomUUID } from 'node:crypto';
import { hashAudioFile, streamAudioFile } from './music-audio.mjs';
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { dirname } from 'node:path';

const SCOPE = 'aftertake-return-2026-12-18-v1';
const scopeText = 'The contributor allows the idea owner to download this track and work on this collaboration offline. External distribution, release and commercial use need separate permission. Revocation stops future downloads through Aftertake.';

// A submitted mix is a separate work. Permission to download the source does
// not automatically give anyone permission to download a contributor’s file.
export function createReturns({ db, now, authenticate, getIdea, body, rateLimit, fail, audioPath, moderation, collaboration }) {
  if (!db.prepare('PRAGMA table_info(contributions)').all().some(column => column.name === 'allow_owner_download')) {
    db.exec('ALTER TABLE contributions ADD COLUMN allow_owner_download INTEGER NOT NULL DEFAULT 0 CHECK (allow_owner_download IN (0,1))');
  }
  const find = db.prepare('SELECT * FROM contributions WHERE id=? AND idea_id=?');
  const log = db.prepare('INSERT INTO music_permission_events (id,idea_id,actor_id,requester_id,action,snapshot_json,created_at) VALUES (?,?,?,?,?,?,?)');
  const update = db.prepare('UPDATE contributions SET allow_owner_download=? WHERE id=? AND idea_id=?');

  async function handle({ req, res, path, method, send, address }) {
    const match = /^\/api\/ideas\/([^/]+)\/contributions\/([^/]+)\/(download|download-access)$/.exec(path);
    if (!match) return false;
    const [, ideaId, trackId, action] = match;
    const edit = action === 'download-access';
    if (edit ? method !== 'PATCH' : !['GET', 'HEAD'].includes(method)) return false;
    const user = edit || req.headers.authorization ? authenticate(req) : null;
    rateLimit('return:' + action + ':' + (user?.id || address), edit ? 20 : 60);
    const input = edit ? await body(req) : null;
    // Re-check the current rights and moderation state after reading the body.
    const idea = getIdea(ideaId);
    moderation.requireIdeaVisible(idea);
    const track = find.get(trackId, ideaId);
    if (!track || moderation.isContributionRestricted(track)) fail(404, 'Track unavailable.');
    const isCreator = user?.id === track.artist_id;
    const isOwner = user?.id === idea.artist_id;
    const open = track.license === 'cc-by-4.0' && idea.license === 'cc-by-4.0';
    if (edit) {
      if (!isCreator) fail(403, 'Only the contributor can change this permission.');
      if (open || isOwner) fail(409, 'This track does not need a separate download grant.');
      if (typeof input?.allowOwnerDownload !== 'boolean') fail(400, 'Choose whether the idea owner may download this track.');
      if (input.allowOwnerDownload) collaboration.requireContact(track.artist_id, idea.artist_id);
    } else if (!open && !isCreator) {
      if (!user) fail(401, 'Sign in to download this track.');
      if (!isOwner || !track.allow_owner_download) fail(403, 'You need the contributor’s permission to download this track.');
      collaboration.requireContact(track.artist_id, idea.artist_id);
    }

    const file = audioPath(track.audio_url);
    const available = file && existsSync(file) && lstatSync(file).isFile() && dirname(realpathSync(file)) === realpathSync(dirname(file));
    // Withdrawal must remain possible if a backing file has gone missing.
    if (!available && (!edit || input.allowOwnerDownload)) fail(404, 'Track unavailable.');
    const record = actionName => {
      const snapshot = {
        contributionId: track.id, ideaId: idea.id, contributor: track.artist_id, ideaOwner: idea.artist_id,
        license: track.license, mode: track.mode, title: track.title, sha256: available ? hashAudioFile(file) : null,
        ...(open ? { scopeVersion: 'CC-BY-4.0' } : { scopeVersion: SCOPE, scopeText }),
      };
      log.run(randomUUID(), idea.id, user?.id || null, edit ? idea.artist_id : user?.id || null, actionName, JSON.stringify(snapshot), now());
    };
    if (edit) {
      const allowed = input.allowOwnerDownload;
      if (!!track.allow_owner_download !== allowed) {
        db.exec('BEGIN IMMEDIATE');
        try {
          update.run(Number(allowed), track.id, idea.id);
          record(allowed ? 'return-approved' : 'return-revoked');
          db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
      }
      send(200, { allowOwnerDownload: allowed });
      return true;
    }
    if (method === 'GET') record('return-downloaded');
    res.writeHead(200, {
      'Content-Type': 'audio/wav', 'Content-Length': lstatSync(file).size,
      'Content-Disposition': 'attachment; filename="aftertake-' + track.id + '.wav"',
      'Cache-Control': 'private, no-store',
    });
    streamAudioFile(res, method, file);
    return true;
  }
  return { handle };
}
