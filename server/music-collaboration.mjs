import { randomUUID } from 'node:crypto';
import { hashAudioFile, streamAudioFile } from './music-audio.mjs';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';

export const DOWNLOAD_SCOPE_VERSION = 'aftertake-offline-collaboration-2026-12-18-v2-en';
export const DOWNLOAD_SCOPE_TEXT = 'The author gives this artist non-exclusive permission to download a copy of the idea, record or edit a contribution offline and submit it on Aftertake with credit to the source. Ownership and royalty shares remain unchanged. Redistributing the original, publishing outside Aftertake or using the work commercially requires a separate agreement with all relevant rights holders. Revocation stops future downloads through Aftertake. It leaves copies already received, previously authorized uses and rights under applicable law intact.';
const CC_SCOPE_TEXT = 'CC BY 4.0 allows copying and adaptation, including commercial use. Credit the author, link to the license, indicate changes and follow all license terms. The permissions remain in effect as long as you comply with the license. https://creativecommons.org/licenses/by/4.0/';
const COPYRIGHT_NOTICES_SCHEMA = `CREATE TABLE IF NOT EXISTS music_copyright_notices (
  id TEXT PRIMARY KEY, idea_id TEXT REFERENCES ideas(id) ON DELETE SET NULL,
  contribution_id TEXT REFERENCES contributions(id) ON DELETE SET NULL,
  target_snapshot_json TEXT NOT NULL, claimant_name TEXT NOT NULL, contact_email TEXT NOT NULL,
  relationship TEXT NOT NULL, original_work TEXT NOT NULL, evidence_url TEXT NOT NULL,
  details TEXT NOT NULL, good_faith INTEGER NOT NULL, accuracy_confirmed INTEGER NOT NULL,
  notice_version TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'received', created_at TEXT NOT NULL
);`;

// Additive migration: old accounts, ideas and existing audio remain unchanged.
export function initializeCollaboration(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS music_download_requests (
      id TEXT PRIMARY KEY, idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
      requester_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK(status IN ('pending','approved','declined','revoked')),
      note TEXT NOT NULL, scope_version TEXT NOT NULL, scope_text TEXT NOT NULL,
      requested_at TEXT NOT NULL, updated_at TEXT NOT NULL, decided_at TEXT,
      requester_accepted_at TEXT NOT NULL, owner_accepted_at TEXT,
      UNIQUE(idea_id,requester_id)
    );
    CREATE TABLE IF NOT EXISTS music_permission_events (
      id TEXT PRIMARY KEY, idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
      actor_id TEXT REFERENCES artists(id) ON DELETE CASCADE,
      requester_id TEXT REFERENCES artists(id) ON DELETE CASCADE,
      request_id TEXT REFERENCES music_download_requests(id) ON DELETE CASCADE,
      action TEXT NOT NULL, snapshot_json TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS music_conversations (
      id TEXT PRIMARY KEY, idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
      owner_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      collaborator_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL, UNIQUE(idea_id,owner_id,collaborator_id)
    );
    CREATE TABLE IF NOT EXISTS music_messages (
      id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES music_conversations(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      text TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS music_blocks (
      blocker_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      blocked_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL, PRIMARY KEY(blocker_id,blocked_id)
    );
    CREATE TABLE IF NOT EXISTS music_message_reports (
      id TEXT PRIMARY KEY, message_id TEXT NOT NULL REFERENCES music_messages(id) ON DELETE CASCADE,
      reporter_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'received', created_at TEXT NOT NULL,
      UNIQUE(message_id,reporter_id)
    );
    CREATE INDEX IF NOT EXISTS music_download_idea ON music_download_requests(idea_id,updated_at);
    CREATE INDEX IF NOT EXISTS music_permission_idea ON music_permission_events(idea_id,created_at);
    CREATE INDEX IF NOT EXISTS music_messages_conversation ON music_messages(conversation_id,created_at);
    CREATE INDEX IF NOT EXISTS music_conversations_owner ON music_conversations(owner_id);
    CREATE INDEX IF NOT EXISTS music_conversations_collaborator ON music_conversations(collaborator_id);
  `);
  db.exec(COPYRIGHT_NOTICES_SCHEMA);
  // An author deleting the disputed upload must not delete its complaint. Upgrade
  // the early beta schema transactionally, preserving the full original snapshot.
  const ideaReference = db.prepare('PRAGMA foreign_key_list(music_copyright_notices)').all().find(row=>row.from === 'idea_id');
  if (ideaReference?.on_delete === 'CASCADE') {
    const columns = 'id,idea_id,contribution_id,target_snapshot_json,claimant_name,contact_email,relationship,original_work,evidence_url,details,good_faith,accuracy_confirmed,notice_version,status,created_at';
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec('ALTER TABLE music_copyright_notices RENAME TO music_copyright_notices_cascade');
      db.exec(COPYRIGHT_NOTICES_SCHEMA);
      db.exec(`INSERT INTO music_copyright_notices (${columns}) SELECT ${columns} FROM music_copyright_notices_cascade; DROP TABLE music_copyright_notices_cascade; COMMIT;`);
    } catch (error) {db.exec('ROLLBACK');throw error;}
  }
}

export function createCollaboration({ db, now, authenticate, getIdea, requireMutable, artistFor, body, text, email, rateLimit, fail, audioPath, distDir, moderation }) {
  const isBlocked = (left, right) => !!db.prepare('SELECT 1 FROM music_blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)').get(left,right,right,left);
  const requireContact = (left, right) => { if (isBlocked(left,right)) fail(403,'These accounts cannot interact with each other.'); };
  const optionalUser = req => req.headers.authorization ? authenticate(req) : null;
  const requestFor = (ideaId, artistId) => db.prepare('SELECT * FROM music_download_requests WHERE idea_id=? AND requester_id=?').get(ideaId,artistId);
  const requestView = row => row ? ({ id:row.id,ideaId:row.idea_id,requester:artistFor(row.requester_id),status:row.status,note:row.note,createdAt:row.requested_at,updatedAt:row.updated_at,decidedAt:row.decided_at,scopeVersion:row.scope_version,scopeText:row.scope_text }) : null;
  const canDownload = (idea, user) => idea.license === 'cc-by-4.0' || !!user && (idea.artist_id === user.id || !isBlocked(idea.artist_id,user.id) && requestFor(idea.id,user.id)?.status === 'approved');
  const requireDownload = (idea, user) => { if (!canDownload(idea,user)) fail(user ? 403 : 401,user ? 'You need the author’s approval to download this idea.' : 'Sign in to ask the author for download permission.'); };
  const scopeFor = idea => idea.license === 'cc-by-4.0' ? { scopeVersion:'CC-BY-4.0',scopeText:CC_SCOPE_TEXT } : { scopeVersion:DOWNLOAD_SCOPE_VERSION,scopeText:DOWNLOAD_SCOPE_TEXT };
  const resolveAudio = idea => {
    let file = audioPath(idea.audio_url);
    if (!file && idea.is_demo && /^\/audio\/demos\/[a-z]+\.wav$/.test(idea.audio_url)) {
      const relative = idea.audio_url.slice(1);
      file = [resolve(distDir,relative),resolve(distDir,'..','public',relative)].find(candidate => existsSync(candidate));
      if (file) {
        const validRoots = [resolve(distDir),resolve(distDir,'..','public')].filter(root=>existsSync(root)).map(root=>realpathSync(root));
        if (!validRoots.some(root=>realpathSync(file).startsWith(`${root}${sep}`))) fail(404,'This recording is no longer available.');
      }
    }
    if (!file || !existsSync(file) || !statSync(file).isFile()) fail(404,'This recording is no longer available.');
    if (!realpathSync(file).startsWith(`${realpathSync(dirname(file))}${sep}`)) fail(404,'This recording is no longer available.');
    return file;
  };
  const audioSnapshot = (idea, file = resolveAudio(idea)) => ({ideaId:idea.id,title:idea.title,author:artistFor(idea.artist_id),license:idea.license,sourcePath:`/api/ideas/${idea.id}`,sha256:hashAudioFile(file),filename:`aftertake-${idea.id}.wav`,publishedAt:idea.created_at,rightsVersion:idea.rights_version});
  const recordEvent = (idea, actor, request, action, snapshot) => db.prepare('INSERT INTO music_permission_events (id,idea_id,actor_id,requester_id,request_id,action,snapshot_json,created_at) VALUES (?,?,?,?,?,?,?,?)').run(randomUUID(),idea.id,actor?.id || null,request?.requester_id || null,request?.id || null,action,JSON.stringify(snapshot),now());
  const getConversation = (id, user) => {
    const row = db.prepare('SELECT * FROM music_conversations WHERE id=? AND (owner_id=? OR collaborator_id=?)').get(id,user.id,user.id);
    if (!row) fail(404,'This conversation is unavailable.');
    return row;
  };
  const otherId = (row, user) => row.owner_id === user.id ? row.collaborator_id : row.owner_id;
  const conversationView = (row, user) => {
    const last = db.prepare('SELECT * FROM music_messages WHERE conversation_id=? ORDER BY rowid DESC LIMIT 1').get(row.id);
    const other = otherId(row,user);
    return {id:row.id,ideaId:row.idea_id,ideaTitle:getIdea(row.idea_id).title,otherArtist:artistFor(other),lastMessage:last?.text || '',lastMessageAt:last?.created_at || row.created_at,createdAt:row.created_at,blockedByMe:!!db.prepare('SELECT 1 FROM music_blocks WHERE blocker_id=? AND blocked_id=?').get(user.id,other),blockedByOther:!!db.prepare('SELECT 1 FROM music_blocks WHERE blocker_id=? AND blocked_id=?').get(other,user.id)};
  };
  const messageView = row => ({id:row.id,conversationId:row.conversation_id,author:artistFor(row.author_id),text:row.text,createdAt:row.created_at});

  async function handle({req,res,path,method,url,send,address}) {
    const downloadMatch = /^\/api\/ideas\/([^/]+)\/(download-access|download-requests|download|download-license)(?:\/([^/]+))?$/.exec(path);
    if (downloadMatch) {
      const [,ideaId,action,requestId] = downloadMatch;
      const idea = getIdea(ideaId);
      moderation?.requireIdeaVisible(idea);
      if (action === 'download-access' && method === 'GET' && !requestId) {
        const user = optionalUser(req); const isOwner = user?.id === idea.artist_id;
        send(200,{canDownload:canDownload(idea,user),isOwner,request:user && !isOwner ? requestView(requestFor(idea.id,user.id)) : null,requests:isOwner ? db.prepare('SELECT * FROM music_download_requests WHERE idea_id=? ORDER BY updated_at DESC,id').all(idea.id).map(requestView) : [],...scopeFor(idea),license:idea.license,requiresAuth:!user && idea.license !== 'cc-by-4.0',isDemo:!!idea.is_demo});
        return true;
      }
      if (action === 'download-requests' && method === 'POST' && !requestId) {
        const user = authenticate(req); rateLimit(`download-request:${user.id}`,12);
        requireMutable(idea);
        const input = await body(req);
        moderation?.requireIdeaVisible(getIdea(idea.id));
        // Check blocking again after awaiting the request body.
        requireContact(idea.artist_id,user.id);
        if (idea.artist_id === user.id || idea.license === 'cc-by-4.0') fail(400,'You can download this idea without requesting permission.');
        if (input.acceptedScope !== true) fail(400,'Confirm the limits on how you can use the download.');
        const note = text(input.note || '', 'Message to the author',0,1000);
        const existing = requestFor(idea.id,user.id);
        if (existing && ['pending','approved'].includes(existing.status)) { send(200,{request:requestView(existing)}); return true; }
        const id = existing?.id || randomUUID(); const at = now();
        const snapshot = {...audioSnapshot(idea),scopeVersion:DOWNLOAD_SCOPE_VERSION,scopeText:DOWNLOAD_SCOPE_TEXT,requester:artistFor(user.id),acceptedAt:at,note};
        db.exec('BEGIN');
        try {
          db.prepare(`INSERT INTO music_download_requests (id,idea_id,requester_id,status,note,scope_version,scope_text,requested_at,updated_at,requester_accepted_at) VALUES (?,?,?,'pending',?,?,?,?,?,?)
            ON CONFLICT(idea_id,requester_id) DO UPDATE SET status='pending',note=excluded.note,scope_version=excluded.scope_version,scope_text=excluded.scope_text,requested_at=excluded.requested_at,updated_at=excluded.updated_at,requester_accepted_at=excluded.requester_accepted_at,decided_at=NULL,owner_accepted_at=NULL`).run(id,idea.id,user.id,note,DOWNLOAD_SCOPE_VERSION,DOWNLOAD_SCOPE_TEXT,at,at,at);
          recordEvent(idea,user,requestFor(idea.id,user.id),'requested',snapshot); db.exec('COMMIT');
        } catch(error) {db.exec('ROLLBACK'); throw error;}
        send(201,{request:requestView(requestFor(idea.id,user.id))}); return true;
      }
      if (action === 'download-requests' && method === 'PATCH' && requestId) {
        const user = authenticate(req); rateLimit(`download-decision:${user.id}`,30);
        if (idea.artist_id !== user.id) fail(403,'Only the author can decide on this request.');
        const input = await body(req);
        moderation?.requireIdeaVisible(getIdea(idea.id));
        const row = db.prepare('SELECT * FROM music_download_requests WHERE id=? AND idea_id=?').get(requestId,idea.id);
        if (!row) fail(404,'This request is unavailable.');
        if (!['approved','declined','revoked'].includes(input.status)) fail(400,'Invalid decision.');
        if (input.status === 'approved') {
          requireContact(user.id,row.requester_id);
          if (input.acceptedScope !== true) fail(400,'Confirm the limits of the permission you are granting.');
        }
        if (row.status === input.status) {send(200,{request:requestView(row)}); return true;}
        if (!(row.status === 'pending' && ['approved','declined'].includes(input.status)) && !(row.status === 'approved' && input.status === 'revoked')) fail(409,'This request has changed. Refresh it before making a decision.');
        const at = now(); const snapshot = {...audioSnapshot(idea),scopeVersion:row.scope_version,scopeText:row.scope_text,requester:artistFor(row.requester_id),requesterAcceptedAt:row.requester_accepted_at,decision:input.status,decidedAt:at};
        db.exec('BEGIN');
        try {
          db.prepare('UPDATE music_download_requests SET status=?,updated_at=?,decided_at=?,owner_accepted_at=CASE WHEN ?=\'approved\' THEN ? ELSE owner_accepted_at END WHERE id=?').run(input.status,at,at,input.status,at,row.id);
          recordEvent(idea,user,row,input.status,snapshot); db.exec('COMMIT');
        } catch(error) {db.exec('ROLLBACK'); throw error;}
        send(200,{request:requestView(requestFor(idea.id,row.requester_id))}); return true;
      }
      if (['download','download-license'].includes(action) && ['GET','HEAD'].includes(method) && !requestId) {
        const user = optionalUser(req); requireDownload(idea,user);
        rateLimit(`download:${user?.id || address}`,60);
        const file = resolveAudio(idea);
        const grant = user && user.id !== idea.artist_id && idea.license !== 'cc-by-4.0' ? requestFor(idea.id,user.id) : null;
        const receipt = {...audioSnapshot(idea,file),...(grant ? {scopeVersion:grant.scope_version,scopeText:grant.scope_text} : scopeFor(idea)),grant:grant ? {id:grant.id,approvedAt:grant.owner_accepted_at,requester:artistFor(grant.requester_id)} : null,issuedAt:now(),notice:'This receipt records the stated permission. It does not establish ownership. Public streams can be copied and Aftertake provides no DRM. Third-party rights and legal exceptions still apply.'};
        if (action === 'download-license') {send(200,receipt); return true;}
        if (method === 'GET') recordEvent(idea,user,grant,'download-authorized',receipt);
        res.writeHead(200,{'Content-Type':'audio/wav','Content-Length':statSync(file).size,'Content-Disposition':`attachment; filename="${receipt.filename}"`,'Cache-Control':'private, no-store','X-Content-SHA256':receipt.sha256});
        streamAudioFile(res, method, file); return true;
      }
      return false;
    }
    if (path === '/api/conversations' && ['GET','POST'].includes(method)) {
      const user = authenticate(req);
      if (method === 'GET') {
        const conversations = db.prepare('SELECT * FROM music_conversations WHERE owner_id=? OR collaborator_id=?').all(user.id,user.id).map(row=>conversationView(row,user)).sort((a,b)=>b.lastMessageAt.localeCompare(a.lastMessageAt) || a.id.localeCompare(b.id));
        send(200,{conversations}); return true;
      }
      rateLimit(`conversation:${user.id}`,15);
      const input = await body(req); const idea = getIdea(text(input.ideaId,'Idea',1,100)); requireMutable(idea);
      moderation?.requireIdeaVisible(idea);
      const collaboratorId = idea.artist_id === user.id ? text(input.artistId,'Artist',1,100) : user.id;
      if (idea.artist_id !== user.id && input.artistId !== undefined && input.artistId !== idea.artist_id) fail(400,'Start a conversation about this idea with its author.');
      if (collaboratorId === idea.artist_id || !db.prepare('SELECT id FROM artists WHERE id=? AND is_demo=0').get(collaboratorId)) fail(400,'Choose another available artist.');
      requireContact(idea.artist_id,collaboratorId);
      const existing = db.prepare('SELECT * FROM music_conversations WHERE idea_id=? AND owner_id=? AND collaborator_id=?').get(idea.id,idea.artist_id,collaboratorId);
      if (existing) {send(200,{conversation:conversationView(existing,user)}); return true;}
      const id = randomUUID(); db.prepare('INSERT INTO music_conversations (id,idea_id,owner_id,collaborator_id,created_at) VALUES (?,?,?,?,?)').run(id,idea.id,idea.artist_id,collaboratorId,now());
      send(201,{conversation:conversationView(getConversation(id,user),user)}); return true;
    }
    const chatMatch = /^\/api\/conversations\/([^/]+)(\/messages)?$/.exec(path);
    if (chatMatch) {
      const user = authenticate(req); const conversation = getConversation(chatMatch[1],user);
      if (method === 'GET' && !chatMatch[2]) {
        const before = url.searchParams.get('before'); let beforeRowid = Number.MAX_SAFE_INTEGER;
        if (before) {const row = db.prepare('SELECT rowid FROM music_messages WHERE id=? AND conversation_id=?').get(before,conversation.id); if(!row) fail(400,'Invalid message page.'); beforeRowid=row.rowid;}
        const rows = db.prepare('SELECT * FROM music_messages WHERE conversation_id=? AND rowid<? ORDER BY rowid DESC LIMIT 101').all(conversation.id,beforeRowid);
        const hasMore = rows.length > 100; const messages = rows.slice(0,100).reverse().map(messageView);
        send(200,{conversation:conversationView(conversation,user),messages,hasMore,nextBefore:hasMore ? messages[0].id : null}); return true;
      }
      if (method === 'POST' && chatMatch[2]) {
        rateLimit(`message:${user.id}`,30);
        const input = await body(req); const messageText = text(input.text,'Message',1,2000);
        requireContact(user.id,otherId(conversation,user));
        const id = randomUUID(); db.prepare('INSERT INTO music_messages (id,conversation_id,author_id,text,created_at) VALUES (?,?,?,?,?)').run(id,conversation.id,user.id,messageText,now());
        send(201,{message:messageView(db.prepare('SELECT * FROM music_messages WHERE id=?').get(id))}); return true;
      }
      return false;
    }
    if (path === '/api/blocks' && method === 'POST') {
      const user = authenticate(req); rateLimit(`block:${user.id}`,30);
      const input = await body(req); const artistId = text(input.artistId,'Artist',1,100);
      if (artistId === user.id || !db.prepare('SELECT id FROM artists WHERE id=? AND is_demo=0').get(artistId)) fail(400,'Choose another available artist.');
      db.prepare('INSERT OR IGNORE INTO music_blocks (blocker_id,blocked_id,created_at) VALUES (?,?,?)').run(user.id,artistId,now());
      send(200,{ok:true}); return true;
    }
    const unblockMatch = /^\/api\/blocks\/([^/]+)$/.exec(path);
    if (unblockMatch && method === 'DELETE') {const user = authenticate(req); db.prepare('DELETE FROM music_blocks WHERE blocker_id=? AND blocked_id=?').run(user.id,unblockMatch[1]); send(200,{ok:true}); return true;}
    if (path === '/api/message-reports' && method === 'POST') {
      const user = authenticate(req); rateLimit(`message-report:${user.id}`,8);
      const input = await body(req); const message = db.prepare('SELECT * FROM music_messages WHERE id=?').get(text(input.messageId,'Message',1,100));
      if (!message) fail(404,'This message is unavailable.'); getConversation(message.conversation_id,user);
      if (message.author_id === user.id) fail(400,'You can only report messages from other artists.');
      const reason = text(input.reason,'Reason',3,1000);
      const existing = db.prepare('SELECT id FROM music_message_reports WHERE message_id=? AND reporter_id=?').get(message.id,user.id);
      if (existing) {send(200,{id:existing.id,status:'received'}); return true;}
      const id = randomUUID(); db.prepare('INSERT INTO music_message_reports (id,message_id,reporter_id,reason,created_at) VALUES (?,?,?,?,?)').run(id,message.id,user.id,reason,now());
      send(201,{id,status:'received'}); return true;
    }
    if (path === '/api/copyright-notices' && method === 'POST') {
      rateLimit(`copyright-notice:${address}`,5);
      const input = await body(req); const idea = getIdea(text(input.ideaId,'Idea',1,100));
      const contributionId = input.contributionId ? text(input.contributionId,'Contribution',1,100) : null;
      const contribution = contributionId ? db.prepare('SELECT * FROM contributions WHERE id=? AND idea_id=?').get(contributionId,idea.id) : null;
      if (contributionId && !contribution) fail(404,'This contribution does not belong to this idea.');
      const claimantName = text(input.claimantName,'Name of rights holder or representative',2,120);
      const contactEmail = email(input.contactEmail);
      if (!['owner','representative'].includes(input.relationship)) fail(400,'Specify whether you are the rights holder or their representative.');
      const originalWork = text(input.originalWork,'Original work',10,2000);
      const details = text(input.details,'Description of the alleged infringement',20,3000);
      const evidenceUrl = text(input.evidenceUrl || '', 'Evidence link',0,2000);
      if (evidenceUrl) {let parsed; try {parsed=new URL(evidenceUrl);} catch {fail(400,'Enter a valid HTTP or HTTPS link.');} if(!['http:','https:'].includes(parsed.protocol) || parsed.username || parsed.password) fail(400,'Enter an HTTP or HTTPS link without login credentials.');}
      if (input.goodFaith !== true || input.accuracyConfirmed !== true) fail(400,'Confirm that you are acting in good faith and that the information is accurate.');
      const id = randomUUID(); const target = contribution || idea;
      const snapshot = {ideaId:idea.id,contributionId,title:target.title,author:artistFor(target.artist_id),audioUrl:target.audio_url,license:target.license,createdAt:target.created_at};
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('INSERT INTO music_copyright_notices (id,idea_id,contribution_id,target_snapshot_json,claimant_name,contact_email,relationship,original_work,evidence_url,details,good_faith,accuracy_confirmed,notice_version,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,1,1,?,?)').run(id,idea.id,contributionId,JSON.stringify(snapshot),claimantName,contactEmail,input.relationship,originalWork,evidenceUrl,details,'aftertake-copyright-notice-2026-12-18-v2-en',now());
        moderation?.captureNotice(id);
        db.exec('COMMIT');
      } catch(error) {db.exec('ROLLBACK');throw error;}
      send(201,{id,status:'received'}); return true;
    }
    return false;
  }
  return {handle,isBlocked,requireContact};
}
