import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from '../server/music-app.mjs';
import { manageModerator } from '../scripts/manage-moderator.mjs';

const PASSWORD='A private studio password 42!';
const REASON='Am verificat opera indicată și fragmentul sesizat; măsura privește accesul în platformă.';
const WAV=Buffer.alloc(44+8000);
WAV.write('RIFF');WAV.writeUInt32LE(WAV.length-8,4);WAV.write('WAVEfmt ',8);WAV.writeUInt32LE(16,16);WAV.writeUInt16LE(1,20);WAV.writeUInt16LE(1,22);WAV.writeUInt32LE(8000,24);WAV.writeUInt32LE(16000,28);WAV.writeUInt16LE(2,32);WAV.writeUInt16LE(16,34);WAV.write('data',36);WAV.writeUInt32LE(8000,40);
const AUDIO=`data:audio/wav;base64,${WAV.toString('base64')}`;

async function fixture(t,options={}) {
  const root=mkdtempSync(join(tmpdir(),'aftertake-moderation-')),dataDir=join(root,'data'),distDir=join(root,'dist');
  mkdirSync(distDir);writeFileSync(join(distDir,'index.html'),'<title>Moderation test</title>');
  let tick=Date.parse('2026-11-23T14:00:00Z');
  let server,origin;
  const start=async()=>{server=createServer({dataDir,distDir,seedDemo:false,clock:()=>new Date(tick),...options});await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});origin=`http://127.0.0.1:${server.address().port}`;};
  const close=async()=>{if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));server=null;}};
  await start();t.after(async()=>{await close();rmSync(root,{recursive:true,force:true});});
  const request=async(path,method='GET',payload,token,headers={})=>{
    const response=await fetch(`${origin}${path}`,{method,headers:{...(token?{Authorization:`Bearer ${token}`} : {}),...(payload!==undefined?{'Content-Type':'application/json'}:{}),...headers},...(payload===undefined?{}:{body:JSON.stringify(payload)})});
    const bytes=Buffer.from(await response.arrayBuffer());return {status:response.status,headers:response.headers,data:bytes.length&&response.headers.get('content-type')?.includes('application/json')?JSON.parse(bytes.toString()):bytes};
  };
  const register=async name=>{const result=await request('/api/auth/register','POST',{displayName:name,email:`${name.toLowerCase()}@example.test`,password:PASSWORD,acceptTerms:true,isModerator:true});assert.equal(result.status,201,JSON.stringify(result.data));return result.data;};
  const owner=await register('Owner'),artist=await register('Artist'),moderator=await register('Moderator');
  manageModerator({action:'grant',email:moderator.user.email,dataDir});
  const publish=async(license='restricted')=>{const result=await request('/api/ideas','POST',{title:'Original studio sketch',description:'An original unfinished recording with melody.',genre:'Jazz',neededRoles:[],license,rightsConfirmed:true,audioData:AUDIO},owner.token);assert.equal(result.status,201,JSON.stringify(result.data));return result.data.idea;};
  const idea=await publish();
  const contribute=async()=>{const result=await request(`/api/ideas/${idea.id}/contributions`,'POST',{title:'Original guitar variation',note:'A melodic guitar part.',rightsConfirmed:true,audioData:AUDIO},artist.token);assert.equal(result.status,201,JSON.stringify(result.data));return result.data.contribution;};
  const claim=async(contributionId=null,ideaId=idea.id)=>{const result=await request('/api/copyright-notices','POST',{ideaId,contributionId,claimantName:'Rights Claimant',contactEmail:'claimant-private@example.test',relationship:'owner',originalWork:'My original composition published in 2025.',evidenceUrl:'https://example.test/original',details:'The identified recording allegedly includes my original composition without permission.',goodFaith:true,accuracyConfirmed:true});assert.equal(result.status,201,JSON.stringify(result.data));return result.data.id;};
  const detail=(id,token=moderator.token)=>request(`/api/moderation/copyright-notices/${id}`,'GET',undefined,token);
  const decision=(id,action,expectedVersion=0,token=moderator.token,reason=REASON)=>request(`/api/moderation/copyright-notices/${id}/decisions`,'POST',{expectedVersion,action,reason},token);
  const inspect=fn=>{const db=new DatabaseSync(join(dataDir,'music.sqlite'));db.exec('PRAGMA foreign_keys=ON;');try{return fn(db);}finally{db.close();}};
  return {root,dataDir,distDir,request,owner,artist,moderator,idea,publish,contribute,claim,detail,decision,inspect,close,advance:()=>{tick+=61000;},restart:async()=>{await close();await start();}};
}

test('moderator authorization is server-only, revocable immediately, and never leaks into public artists',async t=>{
  const f=await fixture(t);const id=await f.claim();
  assert.equal(f.owner.user.isModerator,false);assert.equal(f.moderator.user.isModerator,false);
  assert.equal((await f.request('/api/me','GET',undefined,f.moderator.token)).data.user.isModerator,true);
  assert.equal((await f.request('/api/moderation/copyright-notices')).status,401);
  assert.equal((await f.request('/api/moderation/copyright-notices','GET',undefined,f.owner.token)).status,403);
  assert.equal((await f.detail(id,f.artist.token)).status,403);
  assert.equal((await f.decision(id,'restrict',0,f.artist.token)).status,403);
  assert.equal((await f.request('/api/me','PATCH',{isModerator:true,roles:['moderator']},f.artist.token)).data.user.isModerator,false);
  assert.equal(Object.hasOwn((await f.request(`/api/ideas/${f.idea.id}`)).data.idea.author,'isModerator'),false);
  const session=await f.request('/api/auth/login','POST',{email:f.moderator.user.email,password:PASSWORD});assert.equal(session.data.user.isModerator,true);
  manageModerator({action:'revoke',email:f.moderator.user.email,dataDir:f.dataDir});
  assert.equal((await f.detail(id)).status,403);assert.equal((await f.request('/api/me','GET',undefined,f.moderator.token)).data.user.isModerator,false);
});

test('a claim does not automatically restrict content; case queue is paginated and claimant details stay private',async t=>{
  const f=await fixture(t);const a=await f.claim(),b=await f.claim();
  assert.equal((await f.request(f.idea.audioUrl)).status,200);
  const list=await f.request('/api/moderation/copyright-notices?status=received&limit=1&offset=0','GET',undefined,f.moderator.token);
  assert.equal(list.data.total,2);assert.equal(list.data.notices.length,1);assert.equal(list.data.notices[0].id,b);
  assert.equal((await f.request('/api/moderation/copyright-notices?limit=1&offset=1','GET',undefined,f.moderator.token)).data.notices[0].id,a);
  assert.equal((await f.request('/api/moderation/copyright-notices?limit=0','GET',undefined,f.moderator.token)).status,400);
  assert.equal((await f.request('/api/moderation/copyright-notices?status=anything','GET',undefined,f.moderator.token)).status,400);
  const detail=(await f.detail(a)).data.notice;assert.equal(detail.claim.contactEmail,'claimant-private@example.test');assert.equal(detail.version,0);assert.equal(detail.currentTarget.id,f.idea.id);assert.equal(detail.evidence.available,true);
  assert.equal(JSON.stringify((await f.request('/api/ideas')).data).includes('claimant-private'),false);
});

test('restricting an idea blocks list, detail, child audio, range, HEAD, permission endpoints and edits while evidence remains private',async t=>{
  const f=await fixture(t);const contribution=await f.contribute();const id=await f.claim();
  const result=await f.decision(id,'restrict');assert.equal(result.status,200,JSON.stringify(result.data));assert.equal(result.data.notice.version,1);
  assert.equal((await f.request('/api/ideas')).data.ideas.length,0);
  for(const path of [`/api/ideas/${f.idea.id}`,f.idea.audioUrl,contribution.audioUrl,`/api/ideas/${f.idea.id}/contributions/${contribution.id}/download`,...['download-access','download','download-license'].map(suffix=>`/api/ideas/${f.idea.id}/${suffix}`)]){
    assert.equal((await f.request(path,'GET',undefined,f.owner.token)).status,404,path);
  }
  assert.equal((await f.request(f.idea.audioUrl,'GET',undefined,undefined,{Range:'bytes=0-100'})).status,404);
  assert.equal((await f.request(f.idea.audioUrl,'HEAD')).status,404);
  assert.equal((await f.request(`/api/ideas/${f.idea.id}`,'PATCH',{status:'open',restrictionActive:false},f.owner.token)).status,404);
  assert.equal((await f.request(`/api/ideas/${f.idea.id}/download-requests`,'POST',{acceptedScope:true},f.artist.token)).status,404);
  assert.equal((await f.request(`/api/ideas/${f.idea.id}/contributions`,'POST',{title:'Another take',rightsConfirmed:true,audioData:AUDIO},f.artist.token)).status,404);
  assert.equal((await f.request(`/api/ideas/${f.idea.id}/comments`,'POST',{text:'Test'},f.artist.token)).status,404);
  assert.equal((await f.request('/api/conversations','POST',{ideaId:f.idea.id},f.artist.token)).status,404);
  const evidence=result.data.notice.evidence;
  assert.equal((await f.request(evidence.audioUrl)).status,401);assert.equal((await f.request(evidence.audioUrl,'GET',undefined,f.owner.token)).status,403);
  const audio=await f.request(evidence.audioUrl,'GET',undefined,f.moderator.token);assert.equal(audio.status,200);assert.deepEqual(audio.data,WAV);assert.equal(audio.headers.get('cache-control'),'private, no-store');
  assert.ok(existsSync(join(f.dataDir,'audio',f.idea.audioUrl.split('/').at(-1))));
  assert.notEqual((await f.request(`/copyright-evidence/${evidence.sha256}.wav`)).status,200);
  assert.equal((await f.decision(id,'restore',1)).status,200);
  const restored=await f.request(f.idea.audioUrl,'GET',undefined,undefined,{Range:'bytes=0-99'});assert.equal(restored.status,206);assert.equal(restored.data.length,100);assert.equal(restored.headers.get('cache-control'),'private, no-store');
  assert.equal((await f.request(contribution.audioUrl)).status,200);assert.equal((await f.request(`/api/ideas/${f.idea.id}`)).status,200);
});

test('a contribution restriction hides only that variant and remains independent of parent and other cases',async t=>{
  const f=await fixture(t);const contribution=await f.contribute();const a=await f.claim(contribution.id),b=await f.claim(contribution.id),parent=await f.claim();
  await f.decision(a,'restrict');await f.decision(b,'restrict');
  const route = `/api/ideas/${f.idea.id}/contributions/${contribution.id}`;
  assert.equal((await f.request(route+'/download','GET',undefined,f.artist.token)).status,404);
  assert.equal((await f.request(route+'/download','HEAD',undefined,f.owner.token)).status,404);
  assert.equal((await f.request(route+'/download-access','PATCH',{allowOwnerDownload:true},f.artist.token)).status,404);
  const page=(await f.request(`/api/ideas/${f.idea.id}`)).data;assert.equal(page.contributions.length,0);assert.equal(page.idea.contributionCount,0);assert.equal((await f.request(f.idea.audioUrl)).status,200);assert.equal((await f.request(contribution.audioUrl)).status,404);
  await f.decision(a,'restore',1);assert.equal((await f.request(contribution.audioUrl)).status,404);
  await f.decision(parent,'restrict');await f.decision(b,'restore',1);assert.equal((await f.request(contribution.audioUrl)).status,404);
  await f.decision(parent,'restore',1);assert.equal((await f.request(contribution.audioUrl)).status,200);assert.equal((await f.request(`/api/ideas/${f.idea.id}`)).data.contributions.length,1);
  await f.restart();assert.equal((await f.detail(a)).data.notice.history.length,2);
});

test('decision validation, optimistic version conflict and immutable audit prevent silent reversals',async t=>{
  const f=await fixture(t);const id=await f.claim();
  assert.equal((await f.decision(id,'restrict',0,f.moderator.token,'because')).status,400);
  assert.equal((await f.decision(id,'unknown')).status,400);
  assert.equal((await f.decision(id,'review',-1)).status,400);
  const outcomes=await Promise.all([f.decision(id,'review'),f.decision(id,'request_information')]);assert.deepEqual(outcomes.map(row=>row.status).sort(),[200,409]);
  assert.equal((await f.decision(id,'restrict',1)).status,200);
  assert.equal((await f.decision(id,'no_action',2)).status,409);
  const detail=(await f.detail(id)).data.notice;assert.equal(detail.version,2);assert.equal(detail.history.length,2);assert.equal(detail.history[1].reason,REASON);assert.equal(detail.history[1].actor.id,f.moderator.user.id);
  f.inspect(db=>{assert.throws(()=>db.prepare('UPDATE music_moderation_events SET reason=? WHERE notice_id=?').run('rewritten',id),/immutable/);assert.throws(()=>db.prepare('DELETE FROM music_moderation_events WHERE notice_id=?').run(id),/immutable/);});
});

test('copyright cases, decision history and evidence survive target and author deletion',async t=>{
  const f=await fixture(t);const contribution=await f.contribute();const ideaCase=await f.claim(),childCase=await f.claim(contribution.id);
  await f.decision(ideaCase,'restrict');await f.decision(childCase,'restrict');
  assert.equal((await f.request('/api/me','DELETE',{password:PASSWORD},f.owner.token)).status,200);
  for(const id of [ideaCase,childCase]){
    const notice=(await f.detail(id)).data.notice;assert.equal(notice.targetAvailable,false);assert.equal(notice.currentTarget,null);assert.equal(notice.history.length,1);assert.equal(notice.evidence.available,true);
    assert.equal((await f.request(notice.evidence.audioUrl,'GET',undefined,f.moderator.token)).status,200);
    assert.equal((await f.decision(id,'restrict',1)).status,409);
    assert.equal((await f.decision(id,'restore',1)).status,200);
  }
  assert.equal((await f.request(f.idea.audioUrl)).status,404);assert.equal((await f.request(contribution.audioUrl)).status,404);
  await f.restart();assert.equal((await f.detail(ideaCase)).data.notice.history.length,2);
});

test('author notifications are private, carry decision reasons and do not claim disabled email was sent',async t=>{
  const f=await fixture(t);const id=await f.claim();const result=await f.decision(id,'request_information');
  assert.deepEqual(result.data.notice.notifications.map(row=>row.status),['disabled','disabled']);
  assert.equal((await f.request('/api/me/moderation-notifications')).status,401);
  const own=await f.request('/api/me/moderation-notifications','GET',undefined,f.owner.token);assert.equal(own.data.unreadCount,1);assert.equal(own.data.notifications[0].reason,REASON);assert.equal(own.data.notifications[0].reviewContact,null);assert.equal(JSON.stringify(own.data).includes('claimant-private'),false);
  assert.deepEqual((await f.request('/api/me/moderation-notifications','GET',undefined,f.artist.token)).data.notifications,[]);
  const path=`/api/me/moderation-notifications/${own.data.notifications[0].id}/read`;
  assert.equal((await f.request(path,'POST',undefined,f.artist.token)).status,404);assert.equal((await f.request(path,'POST',undefined,f.owner.token)).status,200);
  assert.equal((await f.request('/api/me/moderation-notifications','GET',undefined,f.owner.token)).data.unreadCount,0);
  assert.equal((await f.request(`/api/moderation/copyright-notices/${id}/notifications/retry`,'POST',undefined,f.artist.token)).status,403);
});

test('notification pagination exposes history beyond 100 with global unread totals and read ownership',async t=>{
  const f=await fixture(t);const id=await f.claim();
  for(let version=0;version<101;version++)assert.equal((await f.decision(id,'review',version,f.moderator.token,`${REASON} [${version}]`)).status,200);
  const endpoint='/api/me/moderation-notifications';
  const first=(await f.request(endpoint,'GET',undefined,f.owner.token)).data;
  assert.equal(first.limit,100);assert.equal(first.offset,0);assert.equal(first.total,101);assert.equal(first.unreadCount,101);assert.equal(first.hasMore,true);assert.equal(first.notifications.length,100);assert.match(first.notifications[0].reason,/\[100\]$/);assert.match(first.notifications[99].reason,/\[1\]$/);
  const second=(await f.request(`${endpoint}?limit=100&offset=100`,'GET',undefined,f.owner.token)).data;
  assert.equal(second.total,101);assert.equal(second.unreadCount,101);assert.equal(second.offset,100);assert.equal(second.hasMore,false);assert.equal(second.notifications.length,1);assert.match(second.notifications[0].reason,/\[0\]$/);
  assert.equal(new Set([...first.notifications,...second.notifications].map(item=>item.id)).size,101);
  const oldest=second.notifications[0];const readPath=`${endpoint}/${oldest.id}/read`;
  assert.equal((await f.request(readPath,'POST',undefined,f.artist.token)).status,404);
  assert.equal((await f.request(readPath,'POST',undefined,f.owner.token)).status,200);
  const readPage=(await f.request(`${endpoint}?limit=1&offset=100`,'GET',undefined,f.owner.token)).data;
  assert.equal(readPage.notifications[0].id,oldest.id);assert.ok(readPage.notifications[0].readAt);assert.equal(readPage.unreadCount,100);assert.equal(readPage.total,101);
  assert.equal((await f.request(endpoint,'GET',undefined,f.owner.token)).data.unreadCount,100);
  const beyond=(await f.request(`${endpoint}?offset=101`,'GET',undefined,f.owner.token)).data;assert.deepEqual(beyond.notifications,[]);assert.equal(beyond.hasMore,false);assert.equal(beyond.total,101);assert.equal(beyond.unreadCount,100);
  const stranger=(await f.request(`${endpoint}?offset=100`,'GET',undefined,f.artist.token)).data;assert.deepEqual(stranger.notifications,[]);assert.equal(stranger.total,0);assert.equal(stranger.unreadCount,0);
  for(const query of ['offset=-1','offset=1.5','offset=9007199254740992','limit=0','limit=101','limit=not-a-number'])assert.equal((await f.request(`${endpoint}?${query}`,'GET',undefined,f.owner.token)).status,400,query);
});

test('CLI only grants an existing exact non-demo account and never creates defaults',async t=>{
  const f=await fixture(t);
  assert.throws(()=>manageModerator({action:'grant',email:'missing@example.test',dataDir:f.dataDir}),/No existing/);
  assert.throws(()=>manageModerator({action:'grant',email:'*@example.test',dataDir:f.dataDir}),/exact/);
  assert.throws(()=>manageModerator({action:'grant',email:f.owner.user.email,dataDir:join(f.root,'absent')}),/database not found/);
  assert.equal(manageModerator({action:'grant',email:f.artist.user.email,dataDir:f.dataDir}).changed,true);
  assert.equal(manageModerator({action:'grant',email:f.artist.user.email,dataDir:f.dataDir}).changed,false);
  assert.equal(manageModerator({action:'revoke',email:f.artist.user.email,dataDir:f.dataDir}).changed,true);
  f.inspect(db=>{assert.equal(db.prepare('SELECT count(*) n FROM music_moderators').get().n,1);assert.equal(db.prepare('SELECT count(*) n FROM artists').get().n,3);assert.deepEqual(db.prepare('SELECT action FROM music_moderator_events WHERE artist_id=? ORDER BY rowid').all(f.artist.user.id).map(row=>row.action),['grant','revoke']);});
});

test('demo restriction enforces canonical audio paths including encoded and Windows filesystem aliases',async t=>{
  const f=await fixture(t,{seedDemo:true});mkdirSync(join(f.distDir,'audio','demos'),{recursive:true});writeFileSync(join(f.distDir,'audio','demos','orbit.wav'),WAV);
  const id=await f.claim(null,'demo-orbit');assert.equal((await f.request('/audio/demos/orbit.wav')).status,200);
  await f.decision(id,'restrict');
  for(const path of ['/audio/demos/orbit.wav','/audio/%64emos/orbit.wav','/audio/demos./orbit.wav','/audio/demos /orbit.wav','/audio/demos/x%2f..%2forbit.wav','/audio/demos%5corbit.wav','/AUDIO/DEMOS/orbit.wav'])assert.notEqual((await f.request(path)).status,200,path);
});

test('delivery failures remain retryable and neither email nor in-app messages expose claimant identity to the author',async t=>{
  let failing=true;const messages=[];
  const mailer={enabled:true,mode:'smtp',publicAppUrl:'https://aftertake.example/',send:async message=>{if(failing)throw new Error('Simulated transport outage');messages.push(message);return {accepted:true,delivery:'smtp'};},close(){}};
  const f=await fixture(t,{mailer});const id=await f.claim();const first=await f.decision(id,'restrict');
  assert.deepEqual(first.data.notice.notifications.map(item=>item.status),['failed','failed']);
  assert.equal((await f.request(f.idea.audioUrl)).status,404); // SMTP failure cannot roll back an authorized restriction.
  failing=false;
  const retry=await f.request(`/api/moderation/copyright-notices/${id}/notifications/retry`,'POST',undefined,f.moderator.token);
  assert.deepEqual(retry.data.notice.notifications.map(item=>item.status),['sent','sent']);assert.equal(messages.length,2);
  const authorMail=messages.find(item=>item.to===f.owner.user.email);assert.match(authorMail.subject,/Aftertake copyright notice update/);
  assert.match(authorMail.text,/Decision: Access restricted/);
  assert.ok(authorMail.text.includes(REASON));assert.equal(authorMail.text.includes('claimant-private'),false);assert.equal(authorMail.text.includes('Rights Claimant'),false);
  await f.request(`/api/moderation/copyright-notices/${id}/notifications/retry`,'POST',undefined,f.moderator.token);assert.equal(messages.length,2);
});

test('development outbox notification status distinguishes local files from external email delivery',async t=>{
  const mailer={enabled:true,mode:'file',publicAppUrl:'http://localhost:5173/',send:async()=>({accepted:true,delivery:'file'}),close(){}};
  const f=await fixture(t,{mailer});const id=await f.claim();const result=await f.decision(id,'review');
  assert.deepEqual(result.data.notice.notifications.map(item=>item.status),['local','local']);
});

test('shutdown stops pending mail work and avoids writing to a closed database',async t=>{
  let release,started;let calls=0;
  const firstSend=new Promise(resolve=>{started=resolve;});
  const mailer={enabled:true,mode:'smtp',publicAppUrl:'https://aftertake.example/',send:()=>{calls++;started();return new Promise(resolve=>{release=resolve;});},close(){}};
  const f=await fixture(t,{mailer});const id=await f.claim();const decision=f.decision(id,'review').catch(()=>null);
  await firstSend;await f.close();release({accepted:true,delivery:'smtp'});await decision;await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,1);
  f.inspect(db=>{const items=db.prepare('SELECT * FROM music_moderation_delivery WHERE notice_id=?').all(id);assert.equal(items.length,2);assert.ok(items.every(item=>item.status==='queued'));assert.equal(db.prepare('SELECT version FROM music_copyright_notices WHERE id=?').get(id).version,1);});
});
