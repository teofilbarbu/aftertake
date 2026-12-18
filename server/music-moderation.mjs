import { randomUUID } from 'node:crypto';
import { copyPrivateAudio, hashAudioFile, streamAudioFile } from './music-audio.mjs';
import { existsSync, mkdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

const ACTIONS = new Set(['review','no_action','restrict','restore','request_information']);
const STATUSES = new Set(['received','reviewing','information_requested','restricted','no_action','restored']);
const parse = value => JSON.parse(value);

export function initializeModeration(db) {
  const columns = new Set(db.prepare('PRAGMA table_info(music_copyright_notices)').all().map(row=>row.name));
  for (const [name,definition] of Object.entries({version:'INTEGER NOT NULL DEFAULT 0',updated_at:'TEXT',restriction_active:'INTEGER NOT NULL DEFAULT 0',target_type:'TEXT',target_id:'TEXT'})) {
    if (!columns.has(name)) db.exec(`ALTER TABLE music_copyright_notices ADD COLUMN ${name} ${definition}`);
  }
  // Original IDs are intentionally independent of live content foreign keys.
  for (const row of db.prepare('SELECT * FROM music_copyright_notices WHERE target_id IS NULL').all()) {
    const snapshot = parse(row.target_snapshot_json);
    db.prepare('UPDATE music_copyright_notices SET target_type=?,target_id=?,updated_at=COALESCE(updated_at,created_at) WHERE id=?').run(snapshot.contributionId ? 'contribution' : 'idea',snapshot.contributionId || snapshot.ideaId,row.id);
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS music_moderators (
      artist_id TEXT PRIMARY KEY REFERENCES artists(id) ON DELETE CASCADE, granted_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS music_moderator_events (
      id TEXT PRIMARY KEY, artist_id TEXT NOT NULL, action TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS music_moderation_events (
      id TEXT PRIMARY KEY, notice_id TEXT NOT NULL REFERENCES music_copyright_notices(id),
      version INTEGER NOT NULL, action TEXT NOT NULL, reason TEXT NOT NULL,
      actor_snapshot_json TEXT NOT NULL, target_snapshot_json TEXT NOT NULL,
      status TEXT NOT NULL, restriction_active INTEGER NOT NULL, created_at TEXT NOT NULL,
      UNIQUE(notice_id,version)
    );
    CREATE TRIGGER IF NOT EXISTS music_moderation_events_no_update BEFORE UPDATE ON music_moderation_events BEGIN SELECT RAISE(ABORT,'Moderation history is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS music_moderation_events_no_delete BEFORE DELETE ON music_moderation_events BEGIN SELECT RAISE(ABORT,'Moderation history is immutable'); END;
    CREATE TABLE IF NOT EXISTS music_copyright_evidence (
      notice_id TEXT PRIMARY KEY REFERENCES music_copyright_notices(id), sha256 TEXT NOT NULL,
      bytes INTEGER NOT NULL, captured_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS music_moderation_notifications (
      id TEXT PRIMARY KEY, artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      notice_id TEXT NOT NULL REFERENCES music_copyright_notices(id), event_id TEXT NOT NULL REFERENCES music_moderation_events(id),
      title TEXT NOT NULL, action TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT,
      UNIQUE(artist_id,event_id)
    );
    CREATE TABLE IF NOT EXISTS music_moderation_delivery (
      id TEXT PRIMARY KEY, notice_id TEXT NOT NULL REFERENCES music_copyright_notices(id),
      event_id TEXT NOT NULL REFERENCES music_moderation_events(id), recipient_type TEXT NOT NULL,
      recipient_email TEXT NOT NULL, subject TEXT NOT NULL, body_text TEXT NOT NULL,
      status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, sent_at TEXT,
      UNIQUE(event_id,recipient_type)
    );
    CREATE INDEX IF NOT EXISTS music_copyright_restrictions ON music_copyright_notices(target_type,target_id,restriction_active);
    CREATE INDEX IF NOT EXISTS music_moderation_notifications_artist ON music_moderation_notifications(artist_id,created_at);
    CREATE INDEX IF NOT EXISTS music_moderation_delivery_case ON music_moderation_delivery(notice_id,status);
  `);
}

export function createModeration({db,now,authenticate,body,text,rateLimit,fail,audioPath,distDir,dataDir,mailer}) {
  const evidenceDir = join(resolve(dataDir),'copyright-evidence');
  mkdirSync(evidenceDir,{recursive:true});
  const isModerator = id => !!db.prepare('SELECT 1 FROM music_moderators WHERE artist_id=?').get(id);
  const requireModerator = req => {const user=authenticate(req);if(!isModerator(user.id))fail(403,'Only designated moderators can access this page.');return user;};
  const isRestricted = (type,id) => !!db.prepare('SELECT 1 FROM music_copyright_notices WHERE target_type=? AND target_id=? AND restriction_active=1 LIMIT 1').get(type,id);
  const isIdeaRestricted = id => isRestricted('idea',id);
  const isContributionRestricted = row => isIdeaRestricted(row.idea_id) || isRestricted('contribution',row.id);
  const requireIdeaVisible = idea => {if(isIdeaRestricted(idea.id))fail(404,'This idea is unavailable.');};
  const requireAudioVisible = path => {
    const ideas=db.prepare('SELECT id FROM ideas WHERE audio_url=?').all(path);
    const contributions=db.prepare('SELECT id,idea_id FROM contributions WHERE audio_url=?').all(path);
    if (ideas.some(row=>isIdeaRestricted(row.id)) || contributions.some(isContributionRestricted)) fail(404,'This recording is unavailable.');
    if (path.startsWith('/uploads/audio/') && !ideas.length && !contributions.length) fail(404,'This recording is unavailable.');
  };
  const targetFor = row => row.target_type === 'contribution'
    ? db.prepare('SELECT * FROM contributions WHERE id=?').get(row.target_id)
    : db.prepare('SELECT * FROM ideas WHERE id=?').get(row.target_id);
  const caseFor = id => {const row=db.prepare('SELECT * FROM music_copyright_notices WHERE id=?').get(id);if(!row)fail(404,'Copyright notice not found.');return row;};
  const evidenceFile = hash => /^[a-f0-9]{64}$/.test(hash) ? join(evidenceDir,`${hash}.wav`) : null;
  const sourceFile = snapshot => {
    const uploaded=audioPath(snapshot.audioUrl || '');
    const candidates=uploaded ? [uploaded] : /^\/audio\/demos\/[a-z]+\.wav$/.test(snapshot.audioUrl || '') ? [resolve(distDir,snapshot.audioUrl.slice(1)),resolve(distDir,'..','public',snapshot.audioUrl.slice(1))] : [];
    return candidates.find(file=>existsSync(file) && statSync(file).isFile() && realpathSync(file).startsWith(`${realpathSync(dirname(file))}${sep}`));
  };
  const captureNotice = id => {
    const row=caseFor(id); const snapshot=parse(row.target_snapshot_json);
    if (!row.target_id) db.prepare('UPDATE music_copyright_notices SET target_type=?,target_id=?,updated_at=created_at WHERE id=?').run(snapshot.contributionId?'contribution':'idea',snapshot.contributionId||snapshot.ideaId,id);
    if (db.prepare('SELECT 1 FROM music_copyright_evidence WHERE notice_id=?').get(id)) return;
    const file=sourceFile(snapshot); if(!file)return;
    const sha = hashAudioFile(file);
    const destination = evidenceFile(sha);
    if (!existsSync(destination)) copyPrivateAudio(file, destination);
    db.prepare('INSERT INTO music_copyright_evidence (notice_id,sha256,bytes,captured_at) VALUES (?,?,?,?)').run(id,sha,statSync(file).size,now());
  };
  // Capture still available beta evidence before future author deletion.
  for(const row of db.prepare('SELECT id FROM music_copyright_notices WHERE id NOT IN (SELECT notice_id FROM music_copyright_evidence)').all())captureNotice(row.id);
  const summary = row => ({id:row.id,status:row.status,version:row.version,createdAt:row.created_at,updatedAt:row.updated_at||row.created_at,targetType:row.target_type,targetId:row.target_id,title:parse(row.target_snapshot_json).title,claimantName:row.claimant_name,restrictionActive:!!row.restriction_active,targetAvailable:!!targetFor(row)});
  const detail = row => {
    const target=targetFor(row);const author=target && db.prepare('SELECT id,display_name,handle,avatar_color FROM artists WHERE id=?').get(target.artist_id);
    const evidence=db.prepare('SELECT * FROM music_copyright_evidence WHERE notice_id=?').get(row.id);
    const available=!!evidence && existsSync(evidenceFile(evidence.sha256));
    return {...summary(row),claim:{claimantName:row.claimant_name,contactEmail:row.contact_email,relationship:row.relationship,originalWork:row.original_work,evidenceUrl:row.evidence_url,details:row.details,goodFaith:!!row.good_faith,accuracyConfirmed:!!row.accuracy_confirmed,noticeVersion:row.notice_version},targetSnapshot:parse(row.target_snapshot_json),
      currentTarget:target?{id:target.id,ideaId:target.idea_id||target.id,title:target.title,description:target.description||target.note||'',author:author?{id:author.id,displayName:author.display_name,handle:author.handle,avatarColor:author.avatar_color}:null,license:target.license,restricted:row.target_type==='contribution'?isContributionRestricted(target):isIdeaRestricted(target.id)}:null,
      history:db.prepare('SELECT * FROM music_moderation_events WHERE notice_id=? ORDER BY version').all(row.id).map(event=>({id:event.id,action:event.action,reason:event.reason,actor:parse(event.actor_snapshot_json),createdAt:event.created_at,version:event.version,status:event.status,restrictionActive:!!event.restriction_active})),
      evidence:{available,sha256:evidence?.sha256||null,bytes:evidence?.bytes||0,audioUrl:available?`/api/moderation/copyright-notices/${row.id}/audio`:null},
      notifications:db.prepare('SELECT * FROM music_moderation_delivery WHERE notice_id=? ORDER BY created_at,id').all(row.id).map(item=>({id:item.id,recipientType:item.recipient_type,channel:'email',status:item.status,createdAt:item.created_at,sentAt:item.sent_at})),reviewContact:null};
  };
  let flushing=null,closed=false;
  const flushNotifications = (limit=20,noticeId=null) => {
    if(closed||!mailer?.enabled)return Promise.resolve({sent:0,enabled:!!mailer?.enabled});
    if(flushing)return flushing;
    flushing=(async()=>{
      let sent=0;
      const pending=db.prepare(`SELECT * FROM music_moderation_delivery WHERE status IN ('queued','disabled','failed') ${noticeId?'AND notice_id=?':''} ORDER BY created_at,id LIMIT ?`).all(...(noticeId?[noticeId]:[]),Math.min(50,Math.max(1,limit)));
      for(const item of pending){
        if(closed)break;
        db.prepare("UPDATE music_moderation_delivery SET status='queued',attempts=attempts+1 WHERE id=?").run(item.id);
        try{
          const result=await mailer.send({to:item.recipient_email,subject:item.subject,text:item.body_text});
          if(closed)break;
          if(!result?.accepted)throw new Error('Mail not accepted');
          db.prepare('UPDATE music_moderation_delivery SET status=?,sent_at=? WHERE id=?').run(result.delivery==='file'?'local':'sent',now(),item.id);sent++;
        }catch{if(!closed)db.prepare("UPDATE music_moderation_delivery SET status='failed' WHERE id=?").run(item.id);}
      }
      return {sent,enabled:true};
    })().finally(()=>{flushing=null;});
    return flushing;
  };
  function recordDecision(row,actor,action,reason) {
    const target=targetFor(row);
    if(action==='restrict' && !target)fail(409,'The content has been deleted. You can still record your review, but you cannot restrict a deleted work.');
    if(action==='restore' && !row.restriction_active)fail(409,'This notice has no active restriction to lift.');
    if(action==='no_action' && row.restriction_active)fail(409,'Lift the restriction before closing this case with no action.');
    const active=action==='restrict'?1:action==='restore'?0:row.restriction_active;
    const status={review:'reviewing',request_information:'information_requested',restrict:'restricted',restore:'restored',no_action:'no_action'}[action];
    const decision = {
      review: 'Under review', request_information: 'More information requested',
      restrict: 'Access restricted', restore: 'Restriction lifted', no_action: 'Closed without action',
    }[action];
    const at=now(),eventId=randomUUID(),version=row.version+1;
    const snapshot=parse(row.target_snapshot_json);
    const authorId=target?.artist_id||snapshot.author?.id;
    const author=authorId?db.prepare('SELECT id,email FROM artists WHERE id=? AND is_demo=0').get(authorId):null;
    db.exec('BEGIN IMMEDIATE');
    try{
      const changed=db.prepare('UPDATE music_copyright_notices SET status=?,restriction_active=?,version=?,updated_at=? WHERE id=? AND version=?').run(status,active,version,at,row.id,row.version);
      if(changed.changes!==1)fail(409,'This notice has changed. Refresh the case before making a decision.');
      db.prepare('INSERT INTO music_moderation_events (id,notice_id,version,action,reason,actor_snapshot_json,target_snapshot_json,status,restriction_active,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(eventId,row.id,version,action,reason,JSON.stringify({id:actor.id,displayName:actor.display_name}),row.target_snapshot_json,status,active,at);
      if(author)db.prepare('INSERT INTO music_moderation_notifications (id,artist_id,notice_id,event_id,title,action,reason,created_at) VALUES (?,?,?,?,?,?,?,?)').run(randomUUID(),author.id,row.id,eventId,snapshot.title,action,reason,at);
      for(const [recipientType,recipientEmail] of [['claimant',row.contact_email],...(author?.email?[['author',author.email]]:[])]){
        const message=`Aftertake copyright notice ${row.id}\nWork: ${snapshot.title}\nDecision: ${decision}\nReason: ${reason}\n\nThis decision covers access on Aftertake only. It does not determine who owns the work. The contact for requesting a review is still pending during the beta. Lifting one restriction leaves any other active restrictions and previous downloads in place.`;
        db.prepare('INSERT INTO music_moderation_delivery (id,notice_id,event_id,recipient_type,recipient_email,subject,body_text,status,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(randomUUID(),row.id,eventId,recipientType,recipientEmail,`Aftertake copyright notice update ${row.id}`,message,mailer?.enabled?'queued':'disabled',at);
      }
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  async function handle({req,res,path,method,url,send}) {
    if(path==='/api/me/moderation-notifications' && method==='GET'){
      const user=authenticate(req);
      const limit=Number(url.searchParams.get('limit')??100),offset=Number(url.searchParams.get('offset')??0);
      if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(offset)||offset<0)fail(400,'Invalid pagination settings.');
      const notifications=db.prepare('SELECT * FROM music_moderation_notifications WHERE artist_id=? ORDER BY created_at DESC,rowid DESC LIMIT ? OFFSET ?').all(user.id,limit,offset).map(row=>({id:row.id,noticeId:row.notice_id,title:row.title,action:row.action,reason:row.reason,createdAt:row.created_at,readAt:row.read_at,reviewContact:null}));
      const total=Number(db.prepare('SELECT count(*) n FROM music_moderation_notifications WHERE artist_id=?').get(user.id).n);
      send(200,{notifications,unreadCount:Number(db.prepare('SELECT count(*) n FROM music_moderation_notifications WHERE artist_id=? AND read_at IS NULL').get(user.id).n),limit,offset,total,hasMore:offset+notifications.length<total});return true;
    }
    const readMatch=/^\/api\/me\/moderation-notifications\/([^/]+)\/read$/.exec(path);
    if(readMatch && method==='POST'){
      const user=authenticate(req);const result=db.prepare('UPDATE music_moderation_notifications SET read_at=COALESCE(read_at,?) WHERE id=? AND artist_id=?').run(now(),readMatch[1],user.id);
      if(!result.changes)fail(404,'Notification not found.');send(200,{ok:true});return true;
    }
    if(!path.startsWith('/api/moderation/'))return false;
    let actor=requireModerator(req);
    rateLimit(`moderation:${actor.id}`,120);
    if(path==='/api/moderation/copyright-notices' && method==='GET'){
      const status=url.searchParams.get('status')||'all';if(status!=='all'&&!STATUSES.has(status))fail(400,'Invalid status filter.');
      const limit=Number(url.searchParams.get('limit')||20),offset=Number(url.searchParams.get('offset')||0);
      if(!Number.isInteger(limit)||limit<1||limit>100||!Number.isInteger(offset)||offset<0)fail(400,'Invalid pagination settings.');
      const where=status==='all'?'':'WHERE status=?';const args=status==='all'?[]:[status];
      const notices=db.prepare(`SELECT * FROM music_copyright_notices ${where} ORDER BY created_at DESC,rowid DESC LIMIT ? OFFSET ?`).all(...args,limit,offset).map(summary);
      send(200,{notices,total:Number(db.prepare(`SELECT count(*) n FROM music_copyright_notices ${where}`).get(...args).n),limit,offset});return true;
    }
    const match=/^\/api\/moderation\/copyright-notices\/([^/]+)(?:\/(decisions|audio|notifications\/retry))?$/.exec(path);
    if(!match)return false;
    const [,id,action]=match;
    if(!action&&method==='GET'){send(200,{notice:detail(caseFor(id))});return true;}
    if(action==='audio' && ['GET','HEAD'].includes(method)){
      caseFor(id);const evidence=db.prepare('SELECT * FROM music_copyright_evidence WHERE notice_id=?').get(id);
      const file=evidence && evidenceFile(evidence.sha256);
      if(!file||!existsSync(file)||!realpathSync(file).startsWith(`${realpathSync(evidenceDir)}${sep}`))fail(404,'The evidence recording is no longer available.');
      res.writeHead(200,{'Content-Type':'audio/wav','Content-Length':statSync(file).size,'Cache-Control':'private, no-store','Content-Disposition':'inline; filename="copyright-evidence.wav"','X-Content-SHA256':evidence.sha256});
      streamAudioFile(res, method, file); return true;
    }
    if(action==='decisions'&&method==='POST'){
      const input=await body(req);if(closed)return true;actor=requireModerator(req);
      if(!ACTIONS.has(input.action))fail(400,'Invalid moderation action.');
      if(!Number.isSafeInteger(input.expectedVersion)||input.expectedVersion<0)fail(400,'Include the version of the notice you reviewed.');
      const reason=text(input.reason,'Reason and basis for the decision',20,4000);
      const row=caseFor(id);if(row.version!==input.expectedVersion)fail(409,'This notice has changed. Refresh the case before making a decision.');
      recordDecision(row,actor,input.action,reason);
      await flushNotifications(2,id);
      if(closed)return true;
      send(200,{notice:detail(caseFor(id))});return true;
    }
    if(action==='notifications/retry'&&method==='POST'){
      caseFor(id);await flushNotifications(50,id);if(!closed)send(200,{notice:detail(caseFor(id))});return true;
    }
    return false;
  }
  return {handle,isModerator,isIdeaRestricted,isContributionRestricted,requireIdeaVisible,requireAudioVisible,captureNotice,flushNotifications,flush:()=>flushing||Promise.resolve(),close:()=>{closed=true;}};
}
