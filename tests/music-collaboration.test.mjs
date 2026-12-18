import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from '../server/music-app.mjs';
import { initializeCollaboration } from '../server/music-collaboration.mjs';
import { DOWNLOAD_SCOPE_VERSION, DOWNLOAD_SCOPE_TEXT } from '../server/music-collaboration.mjs';

const PASSWORD = 'Private studio password 42!';
const WAV = Buffer.alloc(44 + 8000);
WAV.write('RIFF'); WAV.writeUInt32LE(WAV.length - 8,4); WAV.write('WAVEfmt ',8); WAV.writeUInt32LE(16,16); WAV.writeUInt16LE(1,20); WAV.writeUInt16LE(1,22); WAV.writeUInt32LE(8000,24); WAV.writeUInt32LE(16000,28); WAV.writeUInt16LE(2,32); WAV.writeUInt16LE(16,34); WAV.write('data',36); WAV.writeUInt32LE(8000,40);
const AUDIO = `data:audio/wav;base64,${WAV.toString('base64')}`;
async function fixture(t) {
  const root = mkdtempSync(join(tmpdir(),'aftertake-collaboration-')); const dataDir=join(root,'data'); const distDir=join(root,'dist');
  mkdirSync(distDir); writeFileSync(join(distDir,'index.html'),'<title>Collaboration test</title>');
  let tick = Date.parse('2026-11-23T12:00:00Z');
  let server,origin;
  const start=async()=>{server=createServer({dataDir,distDir,seedDemo:false,clock:()=>new Date(tick)}); await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});origin=`http://127.0.0.1:${server.address().port}`;};
  const close=async()=>{if(server){server.closeAllConnections(); await new Promise(resolve=>server.close(resolve));server=null;}};
  await start(); t.after(async()=>{await close();rmSync(root,{recursive:true,force:true});});
  const request=async(path,method='GET',payload,token)=>{
    const response=await fetch(`${origin}${path}`,{method,headers:{...(token?{Authorization:`Bearer ${token}`} : {}),...(payload!==undefined?{'Content-Type':'application/json'}:{})},...(payload===undefined?{}:{body:JSON.stringify(payload)})});
    return {status:response.status,headers:response.headers,data:response.headers.get('content-type')?.includes('application/json')?await response.json():Buffer.from(await response.arrayBuffer())};
  };
  const register=async(name)=>{const result=await request('/api/auth/register','POST',{displayName:name,email:`${name.toLowerCase()}@example.test`,password:PASSWORD,acceptTerms:true});assert.equal(result.status,201,JSON.stringify(result.data));return result.data;};
  const owner=await register('Owner'); const artist=await register('Artist'); const stranger=await register('Stranger');
  const publish=async(license='restricted')=>{const result=await request('/api/ideas','POST',{title:'Private collaboration idea',description:'An original short sketch to collaborate on.',genre:'Jazz',neededRoles:[],license,rightsConfirmed:true,audioData:AUDIO},owner.token);assert.equal(result.status,201,JSON.stringify(result.data));return result.data.idea;};
  const idea=await publish();
  const access=(token)=>request(`/api/ideas/${idea.id}/download-access`,'GET',undefined,token);
  const ask=async(token=artist.token)=>{const result=await request(`/api/ideas/${idea.id}/download-requests`,'POST',{note:'I would like to add a guitar.',acceptedScope:true},token);assert.ok([200,201].includes(result.status),JSON.stringify(result.data));return result.data.request;};
  const decide=(id,status,token=owner.token,extra={acceptedScope:true})=>request(`/api/ideas/${idea.id}/download-requests/${id}`,'PATCH',{status,...extra},token);
  const download=(token,path='download')=>request(`/api/ideas/${idea.id}/${path}`,'GET',undefined,token);
  const inspect=fn=>{const db=new DatabaseSync(join(dataDir,'music.sqlite'),{readOnly:true});try{return fn(db);}finally{db.close();}};
  return {request,publish,owner,artist,stranger,idea,access,ask,decide,download,inspect,dataDir,advance:()=>{tick+=61000;},restart:async()=>{await close();await start();}};
}

test('restricted downloads require named consent and owner approval; receipt records hash, source, scope and timestamps',async t=>{
  const f=await fixture(t);
  const anonymous=(await f.access()).data; assert.equal(anonymous.requiresAuth,true);assert.equal(anonymous.canDownload,false);assert.equal(anonymous.isOwner,false);assert.deepEqual(anonymous.requests,[]);
  assert.equal((await f.download()).status,401);assert.equal((await f.download(f.artist.token)).status,403);assert.equal((await f.download(f.artist.token,'download-license')).status,403);
  assert.equal((await f.download(f.owner.token)).status,200);
  assert.equal((await f.request(`/api/ideas/${f.idea.id}/download-requests`,'POST',{note:'test'},f.artist.token)).status,400);
  const request=await f.ask();assert.equal(request.status,'pending');assert.equal(request.scopeVersion,DOWNLOAD_SCOPE_VERSION);
  assert.equal((await f.decide(request.id,'approved',f.stranger.token)).status,403);
  assert.equal((await f.decide(request.id,'approved',f.owner.token,{acceptedScope:false})).status,400);
  assert.equal((await f.decide(request.id,'approved')).status,200);
  assert.equal((await f.access(f.artist.token)).data.canDownload,true);
  assert.equal((await f.access(f.stranger.token)).data.request,null);assert.deepEqual((await f.access(f.stranger.token)).data.requests,[]);
  assert.equal((await f.access(f.owner.token)).data.requests[0].requester.id,f.artist.user.id);
  const downloaded=await f.download(f.artist.token);assert.equal(downloaded.status,200);assert.deepEqual(downloaded.data,WAV);assert.match(downloaded.headers.get('content-disposition'),/^attachment;/);assert.equal(downloaded.headers.get('cache-control'),'private, no-store');
  const receipt=(await f.download(f.artist.token,'download-license')).data;
  assert.equal(receipt.sha256,createHash('sha256').update(WAV).digest('hex'));assert.equal(receipt.scopeText,DOWNLOAD_SCOPE_TEXT);assert.equal(receipt.grant.requester.id,f.artist.user.id);assert.equal(receipt.grant.id,request.id);assert.ok(receipt.grant.approvedAt);assert.equal(receipt.author.id,f.owner.user.id);
  f.inspect(db=>{const row=db.prepare('SELECT * FROM music_download_requests WHERE id=?').get(request.id);assert.ok(row.requester_accepted_at);assert.ok(row.owner_accepted_at);assert.equal(row.scope_text,DOWNLOAD_SCOPE_TEXT);const events=db.prepare('SELECT * FROM music_permission_events WHERE request_id=? ORDER BY rowid').all(request.id);assert.deepEqual(events.map(x=>x.action),['requested','approved','download-authorized']);for(const event of events)assert.equal(JSON.parse(event.snapshot_json).sha256,receipt.sha256);});
  assert.equal(JSON.stringify(receipt).includes('@example.test'),false);
});

test('new download permissions use English while older receipts keep the exact agreed text', async t => {
  const f = await fixture(t);
  const grant = await f.ask();
  assert.equal(grant.scopeVersion, 'aftertake-offline-collaboration-2026-12-18-v2-en');
  assert.match(grant.scopeText, /non-exclusive permission/);
  assert.equal((await f.decide(grant.id, 'approved')).status, 200);
  const legacyVersion = 'aftertake-offline-collaboration-2026-11-23-v1';
  const legacyText = 'Permisiune pentru o colaborare offline.';
  const db = new DatabaseSync(join(f.dataDir, 'music.sqlite'));
  try {
    db.prepare('UPDATE music_download_requests SET scope_version=?, scope_text=? WHERE id=?')
      .run(legacyVersion, legacyText, grant.id);
  } finally { db.close(); }
  await f.restart();
  const receipt = await f.download(f.artist.token, 'download-license');
  assert.equal(receipt.status, 200);
  assert.equal(receipt.data.scopeVersion, legacyVersion);
  assert.equal(receipt.data.scopeText, legacyText);
  assert.match(receipt.data.notice, /records the stated permission/);
});

test('declines can be resubmitted; revocation stops future download delivery without erasing consent history',async t=>{
  const f=await fixture(t);const request=await f.ask();
  assert.equal((await f.decide(request.id,'revoked')).status,409);
  assert.equal((await f.decide(request.id,'declined')).status,200);
  f.advance();const retry=await f.ask();assert.equal(retry.id,request.id);assert.equal(retry.status,'pending');
  await f.decide(request.id,'approved');const receipt=(await f.download(f.artist.token,'download-license')).data;
  f.advance();await f.decide(request.id,'revoked');assert.equal((await f.download(f.artist.token)).status,403);assert.equal((await f.download(f.artist.token,'download-license')).status,403);assert.equal((await f.access(f.artist.token)).data.canDownload,false);
  assert.ok(receipt.grant.approvedAt); // a receipt already delivered remains a record of its previous grant.
  f.inspect(db=>assert.deepEqual(db.prepare('SELECT action FROM music_permission_events WHERE request_id=? ORDER BY rowid').all(request.id).map(x=>x.action),['requested','declined','requested','approved','revoked']));
  assert.equal((await f.ask()).status,'pending');
  assert.equal((await f.request(f.idea.audioUrl)).status,200); // public streaming is not DRM.
});

test('CC BY downloads are public without request approval and retain attribution/license notice',async t=>{
  const f=await fixture(t);const idea=await f.publish('cc-by-4.0');
  const access=(await f.request(`/api/ideas/${idea.id}/download-access`)).data;assert.equal(access.canDownload,true);assert.equal(access.requiresAuth,false);
  const download=await f.request(`/api/ideas/${idea.id}/download`);assert.equal(download.status,200);assert.deepEqual(download.data,WAV);
  const receipt=(await f.request(`/api/ideas/${idea.id}/download-license`)).data;assert.equal(receipt.license,'cc-by-4.0');assert.equal(receipt.scopeVersion,'CC-BY-4.0');assert.match(receipt.scopeText,/creativecommons.org/);assert.equal(receipt.grant,null);
  assert.equal((await f.request(`/api/ideas/${idea.id}/download-requests`,'POST',{acceptedScope:true},f.artist.token)).status,400);
});

test('private conversation is participant-only, reuses the thread, and permits safe text only with report privacy',async t=>{
  const f=await fixture(t);
  assert.equal((await f.request('/api/conversations')).status,401);
  const opened=await f.request('/api/conversations','POST',{ideaId:f.idea.id},f.artist.token);assert.equal(opened.status,201);const thread=opened.data.conversation;
  assert.equal(thread.otherArtist.id,f.owner.user.id);assert.equal(JSON.stringify(thread).includes('@example.test'),false);
  const reused=await f.request('/api/conversations','POST',{ideaId:f.idea.id,artistId:f.artist.user.id},f.owner.token);assert.equal(reused.status,200);assert.equal(reused.data.conversation.id,thread.id);
  const sent=await f.request(`/api/conversations/${thread.id}/messages`,'POST',{text:'Hello, can we discuss attribution?',authorId:f.owner.user.id},f.artist.token);assert.equal(sent.status,201);assert.equal(sent.data.message.author.id,f.artist.user.id);
  assert.equal((await f.request(`/api/conversations/${thread.id}`,'GET',undefined,f.stranger.token)).status,404);
  assert.equal((await f.request(`/api/conversations/${thread.id}/messages`,'POST',{text:'intrusion'},f.stranger.token)).status,404);
  const messages=(await f.request(`/api/conversations/${thread.id}`,'GET',undefined,f.owner.token)).data;assert.equal(messages.messages[0].text,'Hello, can we discuss attribution?');assert.equal(messages.hasMore,false);
  assert.deepEqual((await f.request('/api/conversations','GET',undefined,f.stranger.token)).data.conversations,[]);
  const report=await f.request('/api/message-reports','POST',{messageId:sent.data.message.id,reason:'Unwanted contact'},f.owner.token);assert.equal(report.status,201);assert.equal(report.data.status,'received');
  assert.equal((await f.request('/api/message-reports','POST',{messageId:sent.data.message.id,reason:'Unwanted contact'},f.stranger.token)).status,404);
  assert.equal((await f.request('/api/message-reports','POST',{messageId:sent.data.message.id,reason:'Unwanted contact'},f.artist.token)).status,400);
  assert.equal((await f.request(`/api/conversations/${thread.id}/messages`,'POST',{text:'x'.repeat(2001)},f.artist.token)).status,400);
  assert.equal((await f.request(`/api/conversations/${thread.id}/messages`,'POST',{text:'\u0000 hidden'},f.artist.token)).status,400);
  assert.equal((await f.request(`/api/conversations/${thread.id}/messages`,'POST',{text:'   '},f.artist.token)).status,400);
});

test('blocking stops both chat directions, new threads, restricted downloads and public replies; unblocking restores grant',async t=>{
  const f=await fixture(t);const request=await f.ask();await f.decide(request.id,'approved');
  const thread=(await f.request('/api/conversations','POST',{ideaId:f.idea.id},f.artist.token)).data.conversation;
  assert.equal((await f.request('/api/blocks','POST',{artistId:f.artist.user.id},f.owner.token)).status,200);
  for(const token of [f.owner.token,f.artist.token])assert.equal((await f.request(`/api/conversations/${thread.id}/messages`,'POST',{text:'test'},token)).status,403);
  assert.equal((await f.download(f.artist.token)).status,403);
  assert.equal((await f.request('/api/conversations','POST',{ideaId:f.idea.id},f.artist.token)).status,403);
  assert.equal((await f.request(`/api/ideas/${f.idea.id}/comments`,'POST',{text:'test'},f.artist.token)).status,403);
  assert.equal((await f.request(`/api/ideas/${f.idea.id}/contributions`,'POST',{title:'A contribution',rightsConfirmed:true,audioData:AUDIO},f.artist.token)).status,403);
  assert.equal((await f.request(`/api/conversations/${thread.id}`,'GET',undefined,f.artist.token)).data.conversation.blockedByOther,true);
  assert.equal((await f.request(`/api/conversations/${thread.id}`,'GET',undefined,f.owner.token)).data.conversation.blockedByMe,true);
  assert.equal((await f.request(`/api/blocks/${f.artist.user.id}`,'DELETE',undefined,f.stranger.token)).status,200);assert.equal((await f.download(f.artist.token)).status,403);
  await f.request(`/api/blocks/${f.artist.user.id}`,'DELETE',undefined,f.owner.token);assert.equal((await f.download(f.artist.token)).status,200);
});

test('message history is bounded with authorized paging and sending is rate limited',async t=>{
  const f=await fixture(t);const thread=(await f.request('/api/conversations','POST',{ideaId:f.idea.id},f.artist.token)).data.conversation;
  for(let i=0;i<105;i++){if(i%30===0)f.advance();const result=await f.request(`/api/conversations/${thread.id}/messages`,'POST',{text:`Message ${i}`},f.artist.token);assert.equal(result.status,201);}
  const recent=(await f.request(`/api/conversations/${thread.id}`,'GET',undefined,f.owner.token)).data;assert.equal(recent.messages.length,100);assert.equal(recent.messages[0].text,'Message 5');assert.equal(recent.hasMore,true);
  const earlier=(await f.request(`/api/conversations/${thread.id}?before=${recent.nextBefore}`,'GET',undefined,f.owner.token)).data;assert.equal(earlier.messages.length,5);assert.equal(earlier.messages[0].text,'Message 0');assert.equal(earlier.hasMore,false);
  assert.equal((await f.request(`/api/conversations/${thread.id}?before=unknown`,'GET',undefined,f.owner.token)).status,400);
  for(let i=0;i<15;i++)assert.equal((await f.request(`/api/conversations/${thread.id}/messages`,'POST',{text:'Within limit'},f.artist.token)).status,201);
  assert.equal((await f.request(`/api/conversations/${thread.id}/messages`,'POST',{text:'Over limit'},f.artist.token)).status,429);
});

const noticeInput=ideaId=>({ideaId,claimantName:'Original Artist',contactEmail:'claimant@example.test',relationship:'owner',originalWork:'An original recording created by me in 2025.',evidenceUrl:'https://example.test/my-work',details:'The recording was copied here without the necessary permission.',goodFaith:true,accuracyConfirmed:true});
test('copyright notices accept non-members, validate evidence/affirmations, and retain private evidence without removing work',async t=>{
  const f=await fixture(t);const input=noticeInput(f.idea.id);
  for(const changed of [{goodFaith:false},{accuracyConfirmed:false},{evidenceUrl:'javascript:alert(1)'},{contactEmail:'bad'}])assert.equal((await f.request('/api/copyright-notices','POST',{...input,...changed})).status,400);
  f.advance();const result=await f.request('/api/copyright-notices','POST',input);assert.equal(result.status,201);assert.equal(result.data.status,'received');assert.deepEqual(Object.keys(result.data).sort(),['id','status']);
  f.inspect(db=>{const row=db.prepare('SELECT * FROM music_copyright_notices WHERE id=?').get(result.data.id);assert.equal(row.contact_email,input.contactEmail);assert.equal(row.good_faith,1);assert.equal(JSON.parse(row.target_snapshot_json).ideaId,f.idea.id);});
  const publicData=await f.request(`/api/ideas/${f.idea.id}`);assert.equal(publicData.status,200);assert.equal(JSON.stringify(publicData.data).includes(input.contactEmail),false);assert.equal((await f.request(`/api/copyright-notices/${result.data.id}`)).status,404);
});

test('copyright notice can identify a contribution but refuses a contribution from another idea',async t=>{
  const f=await fixture(t);const contribution=(await f.request(`/api/ideas/${f.idea.id}/contributions`,'POST',{title:'A contribution',rightsConfirmed:true,audioData:AUDIO},f.artist.token)).data.contribution;assert.ok(contribution);
  const other=await f.publish();assert.equal((await f.request('/api/copyright-notices','POST',{...noticeInput(other.id),contributionId:contribution.id})).status,404);
  const result=await f.request('/api/copyright-notices','POST',{...noticeInput(f.idea.id),contributionId:contribution.id,evidenceUrl:''});assert.equal(result.status,201);
  f.inspect(db=>{const row=db.prepare('SELECT * FROM music_copyright_notices WHERE id=?').get(result.data.id);assert.equal(row.contribution_id,contribution.id);assert.equal(JSON.parse(row.target_snapshot_json).author.id,f.artist.user.id);});
});

test('copyright notices survive accused author and contribution deletion while contact details remain private',async t=>{
  const f=await fixture(t);const contribution=(await f.request(`/api/ideas/${f.idea.id}/contributions`,'POST',{title:'A disputed contribution',rightsConfirmed:true,audioData:AUDIO},f.artist.token)).data.contribution;
  const notice=(await f.request('/api/copyright-notices','POST',{...noticeInput(f.idea.id),contributionId:contribution.id})).data;
  const original=f.inspect(db=>db.prepare('SELECT * FROM music_copyright_notices WHERE id=?').get(notice.id));
  assert.equal((await f.request(`/api/ideas/${f.idea.id}/contributions/${contribution.id}`,'DELETE',undefined,f.artist.token)).status,200);
  f.inspect(db=>{const row=db.prepare('SELECT * FROM music_copyright_notices WHERE id=?').get(notice.id);assert.equal(row.contribution_id,null);assert.equal(row.idea_id,f.idea.id);assert.equal(row.target_snapshot_json,original.target_snapshot_json);});
  assert.equal((await f.request('/api/me','DELETE',{password:PASSWORD},f.owner.token)).status,200);
  f.inspect(db=>{const row=db.prepare('SELECT * FROM music_copyright_notices WHERE id=?').get(notice.id);assert.equal(row.idea_id,null);assert.equal(row.contribution_id,null);assert.equal(row.target_snapshot_json,original.target_snapshot_json);assert.equal(row.contact_email,'claimant@example.test');assert.equal(row.created_at,original.created_at);});
  assert.equal((await f.request(`/api/copyright-notices/${notice.id}`)).status,404);
  assert.equal(JSON.stringify((await f.request('/api/ideas')).data).includes('claimant@example.test'),false);
});

test('migration from early cascade notice schema preserves every field and makes later target deletion non-destructive to notice',()=>{
  const db=new DatabaseSync(':memory:');
  try {
    db.exec(`PRAGMA foreign_keys=ON; CREATE TABLE artists(id TEXT PRIMARY KEY); CREATE TABLE ideas(id TEXT PRIMARY KEY); CREATE TABLE contributions(id TEXT PRIMARY KEY); INSERT INTO ideas(id) VALUES ('existing-idea');
      CREATE TABLE music_copyright_notices (
        id TEXT PRIMARY KEY, idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
        contribution_id TEXT REFERENCES contributions(id) ON DELETE SET NULL,
        target_snapshot_json TEXT NOT NULL, claimant_name TEXT NOT NULL, contact_email TEXT NOT NULL,
        relationship TEXT NOT NULL, original_work TEXT NOT NULL, evidence_url TEXT NOT NULL,
        details TEXT NOT NULL, good_faith INTEGER NOT NULL, accuracy_confirmed INTEGER NOT NULL,
        notice_version TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'received', created_at TEXT NOT NULL);`);
    db.prepare('INSERT INTO music_copyright_notices VALUES (?,?,NULL,?,?,?,?,?,?,?,?,?,?,?,?)').run('notice-1','existing-idea','{"title":"Original disputed work","ideaId":"existing-idea"}','Claimant','private@example.test','owner','Original musical work','https://example.test/evidence','Important original details',1,1,'original-notice-version','received','2026-11-20T00:00:00Z');
    const before=db.prepare('SELECT * FROM music_copyright_notices').get();
    initializeCollaboration(db);
    assert.deepEqual(db.prepare('SELECT * FROM music_copyright_notices').get(),before);
    assert.equal(db.prepare('PRAGMA foreign_key_list(music_copyright_notices)').all().find(row=>row.from==='idea_id').on_delete,'SET NULL');
    initializeCollaboration(db); // idempotent on the new schema.
    db.prepare('DELETE FROM ideas WHERE id=?').run('existing-idea');
    const after=db.prepare('SELECT * FROM music_copyright_notices').get();assert.equal(after.idea_id,null);assert.equal(after.target_snapshot_json,before.target_snapshot_json);assert.equal(after.contact_email,before.contact_email);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  } finally {db.close();}
});

test('additive schema survives restart and deleting an account removes its grants, private chats, blocks and audit rows',async t=>{
  const f=await fixture(t);const request=await f.ask();await f.decide(request.id,'approved');await f.download(f.artist.token);
  const thread=(await f.request('/api/conversations','POST',{ideaId:f.idea.id},f.artist.token)).data.conversation;
  const sent=(await f.request(`/api/conversations/${thread.id}/messages`,'POST',{text:'Private studio discussion'},f.artist.token)).data.message;
  await f.request('/api/message-reports','POST',{messageId:sent.id,reason:'Test report'},f.owner.token);
  await f.request('/api/blocks','POST',{artistId:f.artist.user.id},f.owner.token);
  await f.restart();assert.equal((await f.access(f.artist.token)).data.request.status,'approved');assert.equal((await f.request(`/api/conversations/${thread.id}`,'GET',undefined,f.owner.token)).data.messages.length,1);
  assert.equal((await f.request('/api/me','DELETE',{password:PASSWORD},f.artist.token)).status,200);
  f.inspect(db=>{for(const table of ['music_download_requests','music_permission_events','music_conversations','music_messages','music_blocks','music_message_reports'])assert.equal(db.prepare(`SELECT count(*) n FROM ${table}`).get().n,0,table);assert.equal(db.prepare('SELECT count(*) n FROM ideas').get().n,1);});
});
