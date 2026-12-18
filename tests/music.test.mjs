import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, existsSync, writeFileSync, mkdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { receiveAudio } from '../server/music-audio.mjs';
import { createApp, createServer, inspectWav } from '../server/music-app.mjs';

const PASSWORD = 'Test studio password 42!';
function wav(seconds = 0.25, rate = 24000) {
  const frames = Math.round(rate * seconds);
  const bytes = frames * 2;
  const buffer = Buffer.alloc(44 + bytes);
  buffer.write('RIFF'); buffer.writeUInt32LE(buffer.length - 8, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24); buffer.writeUInt32LE(rate * 2, 28); buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(bytes, 40);
  for (let i = 0; i < frames; i++) buffer.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 330 / rate) * 16000), 44 + i * 2);
  return buffer;
}
const WAV = wav();
const AUDIO = `data:audio/wav;base64,${WAV.toString('base64')}`;
const ideaInput = (overrides = {}) => ({ title: 'Schiță de seară', description: 'Caut o voce pentru această idee.', genre: 'Neo-soul', bpm: 82, key: 'F minor', mood: 'Calm', neededRoles: ['Voce', 'Bas'], license: 'restricted', rightsConfirmed: true, audioData: AUDIO, ...overrides });
const contributionInput = (overrides = {}) => ({ title: 'O variantă cu voce', note: 'O armonie peste ideea ta.', role: 'Voce', mode: 'layer', offsetMs: 20, rightsConfirmed: true, audioData: AUDIO, ...overrides });

async function fixture(t, options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'aftertake-api-'));
  const dataDir = join(root, 'data');
  const distDir = join(root, 'dist');
  mkdirSync(distDir); writeFileSync(join(distDir, 'index.html'), '<!doctype html><title>Aftertake test</title>');
  const server = createServer({ dataDir, distDir, seedDemo: false, ...options });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  let closed = false;
  const close = async () => { if (!closed) { closed = true; server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); } };
  t.after(async () => { await close(); rmSync(root, { recursive: true, force: true }); });
  const request = async (path, method = 'GET', payload, token, headers = {}) => {
    const response = await fetch(`${origin}${path}`, { method, headers: { ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) });
    const value = response.headers.get('content-type')?.includes('application/json') ? await response.json() : await response.text();
    return { status: response.status, data: value, headers: response.headers };
  };
  const register = async (name = 'Ana Studio', address = 'ana@example.test') => {
    const response = await request('/api/auth/register', 'POST', { displayName: name, email: address, password: PASSWORD, acceptTerms: true });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    return response.data;
  };
  const publish = async (token, overrides) => {
    const response = await request('/api/ideas', 'POST', ideaInput(overrides), token);
    assert.equal(response.status, 201, JSON.stringify(response.data)); return response.data.idea;
  };
  const inspect = operation => { const db = new DatabaseSync(join(dataDir, 'music.sqlite'), { readOnly: true }); try { return operation(db); } finally { db.close(); } };
  return { root, dataDir, distDir, origin, request, register, publish, inspect, close, server };
}

test('account consent, password hashing, session hashing, profile privacy and logout', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('/api/auth/register', 'POST', { displayName: 'Ana', email: 'ana@example.test', password: PASSWORD })).status, 400);
  assert.equal((await f.request('/api/auth/register', 'POST', { displayName: 'Ana', email: 'ana@example.test', password: 'short', acceptTerms: true })).status, 400);
  const account = await f.register();
  assert.match(account.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(account.user.email, 'ana@example.test');
  assert.deepEqual(account.user.savedIds, []);
  f.inspect(db => {
    const stored = db.prepare('SELECT * FROM artists WHERE id=?').get(account.user.id);
    assert.notEqual(stored.password_hash, PASSWORD); assert.equal(stored.password_hash.length, 128); assert.equal(stored.password_salt.length, 32);
    assert.equal(stored.accepted_terms, 'aftertake-2026-12-18-collaboration-v3-en');
    const session = db.prepare('SELECT * FROM music_sessions').get();
    assert.notEqual(session.token_hash, account.token);
    assert.equal(session.token_hash, createHash('sha256').update(account.token).digest('hex'));
  });
  assert.equal((await f.request('/api/auth/register', 'POST', { displayName: 'Duplicate', email: 'ANA@example.test', password: PASSWORD, acceptTerms: true })).status, 409);
  const changed = await f.request('/api/me', 'PATCH', { displayName: 'Ana Keys', bio: 'Compun la pian.', location: 'Cluj', roles: ['Clape', 'Voce', 'Clape'], email: 'ignored@example.test' }, account.token);
  assert.equal(changed.status, 200); assert.deepEqual(changed.data.user.roles, ['Clape', 'Voce']); assert.equal(changed.data.user.email, 'ana@example.test');
  assert.equal((await f.request('/api/me')).status, 401);
  const idea = await f.publish(account.token);
  assert.equal(idea.author.displayName, 'Ana Keys');
  const publicData = JSON.stringify((await f.request('/api/ideas')).data);
  for (const secret of ['ana@example.test', 'password_hash', 'password_salt', account.token, 'savedIds']) assert.equal(publicData.includes(secret), false);
  const incorrect = await f.request('/api/auth/login', 'POST', { email: 'ana@example.test', password: 'incorrect password' });
  const unknown = await f.request('/api/auth/login', 'POST', { email: 'unknown@example.test', password: 'incorrect password' });
  assert.equal(incorrect.status, 401); assert.deepEqual(incorrect.data, unknown.data);
  const login = await f.request('/api/auth/login', 'POST', { email: 'ANA@example.test', password: PASSWORD });
  assert.equal(login.status, 200); assert.notEqual(login.data.token, account.token);
  assert.equal((await f.request('/api/auth/logout', 'POST', undefined, login.data.token)).status, 200);
  assert.equal((await f.request('/api/me', 'GET', undefined, login.data.token)).status, 401);
  assert.equal((await f.request('/api/me', 'GET', undefined, account.token)).status, 200);
});

test('sessions expire after 30 days and authentication has a bounded attempt rate', async t => {
  let time = new Date('2026-11-23T12:00:00Z');
  const f = await fixture(t, { clock: () => time });
  const account = await f.register();
  time = new Date(time.getTime() + 30 * 86400000);
  assert.equal((await f.request('/api/me', 'GET', undefined, account.token)).status, 401);
  for (let i = 0; i < 12; i++) assert.equal((await f.request('/api/auth/login', 'POST', { email: 'missing@example.test', password: 'wrong password' })).status, 401);
  assert.equal((await f.request('/api/auth/login', 'POST', { email: 'missing@example.test', password: 'wrong password' })).status, 429);
  time = new Date(time.getTime() + 61000);
  assert.equal((await f.request('/api/auth/login', 'POST', { email: 'ana@example.test', password: PASSWORD })).status, 200);
});

test('authentication bodies have a small limit and concurrent audio uploads are bounded', async t => {
  const f = await fixture(t);
  const oversized = await f.request('/api/auth/register','POST',{displayName:'Oversized',email:'large@example.test',password:PASSWORD,acceptTerms:true,unused:'x'.repeat(70 * 1024)});
  assert.equal(oversized.status,413);
  const account = await f.register();
  const encoded = JSON.stringify(ideaInput());
  let seen = 0;
  const entered = new Promise(resolveEntered => f.server.on('request',req => { if (req.url === '/api/ideas' && req.method === 'POST' && ++seen === 2) resolveEntered(); }));
  const requests = [];
  const pending = [0,1].map(() => new Promise((resolveResponse,reject) => {
    const req = httpRequest(`${f.origin}/api/ideas`,{method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(encoded),Authorization:`Bearer ${account.token}`}},res=>{res.resume();res.on('end',()=>resolveResponse(res.statusCode));});
    req.on('error',reject); requests.push(req); req.write(encoded.slice(0,-1));
  }));
  await entered;
  const blocked = await f.request('/api/ideas','POST',ideaInput(),account.token);
  requests.forEach(req=>req.end(encoded.slice(-1)));
  assert.equal(blocked.status,429);
  assert.deepEqual(await Promise.all(pending),[201,201]);
  assert.equal(readdirSync(join(f.dataDir,'audio')).length,2);
});

test('WAV parser validates full container, length, format and duration', () => {
  const parsed = inspectWav(WAV);
  assert.equal(parsed.duration, 0.25); assert.equal(parsed.waveform.length, 64); assert.ok(parsed.waveform.every(value => value >= 0 && value <= 1));
  const wrongEncoding = Buffer.from(WAV); wrongEncoding.writeUInt16LE(3, 20);
  const wrongAlignment = Buffer.from(WAV); wrongAlignment.writeUInt16LE(4, 32);
  const wrongRate = Buffer.from(WAV); wrongRate.writeUInt32LE(96000, 24);
  const trailing = Buffer.concat([WAV, Buffer.from('<script>')]); trailing.writeUInt32LE(trailing.length - 8, 4);
  const missingData = Buffer.from(WAV); missingData.write('JUNK', 36);
  for (const malformed of [Buffer.from('not an audio file'), WAV.subarray(0, WAV.length - 1), wrongEncoding, wrongAlignment, wrongRate, trailing, missingData, wav(0.05), wav(600.01, 8000)]) assert.throws(() => inspectWav(malformed));
});

test('stereo PCM at 48 kHz fits the full ten-minute window, including the right channel', () => {
  const byteCount = 600 * 48000 * 2 * 2;
  const stereo = Buffer.alloc(44 + byteCount);
  WAV.copy(stereo, 0, 0, 44);
  stereo.writeUInt32LE(stereo.length - 8, 4);
  stereo.writeUInt16LE(2, 22);
  stereo.writeUInt32LE(48000, 24);
  stereo.writeUInt32LE(48000 * 4, 28);
  stereo.writeUInt16LE(4, 32);
  stereo.writeUInt32LE(byteCount, 40);
  stereo.writeInt16LE(16384, 46); // Signal in the first right-channel sample only.
  const parsed = inspectWav(stereo);
  assert.equal(parsed.duration, 600);
  assert.equal(parsed.waveform[0], 0.5);
  stereo.writeUInt32LE(47999, 24);
  stereo.writeUInt32LE(47999 * 4, 28);
  assert.throws(() => inspectWav(stereo), /600 seconds/);
});

function binaryAudio(fields, audio = WAV) {
  const metadata = Buffer.from(JSON.stringify(fields));
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32BE(metadata.length);
  return Buffer.concat([prefix, metadata, audio]);
}

async function binaryPost(f, path, token, body) {
  const response = await fetch(f.origin + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', ...(token && { Authorization: 'Bearer ' + token }) },
    body,
  });
  return { status: response.status, data: await response.json() };
}

test('ten-minute WAV, long layers and full mixes round-trip using the binary upload format', async t => {
  const f = await fixture(t);
  const owner = await f.register();
  const artist = await f.register('Guitar', 'guitar@example.test');
  const long = wav(600, 8000);
  const payload = binaryAudio(ideaInput({ audioData: undefined, duration: 0.1, waveform: [0] }), long);
  const result = await binaryPost(f, '/api/ideas', owner.token, payload);
  assert.equal(result.status, 201, JSON.stringify(result.data));
  const { idea } = result.data;
  assert.equal(idea.duration, 600);
  assert.equal(idea.title, ideaInput().title); // UTF-8 bytes, not JS string length.
  assert.deepEqual(idea.waveform, inspectWav(long).waveform);
  assert.equal((await f.request('/api/ideas/' + idea.id + '/download', 'GET', undefined, artist.token)).status, 403);
  const download = await fetch(f.origin + '/api/ideas/' + idea.id + '/download', { headers: { Authorization: 'Bearer ' + owner.token } });
  assert.equal(download.status, 200);
  assert.equal(download.headers.get('x-content-sha256'), createHash('sha256').update(long).digest('hex'));
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), long);

  const path = '/api/ideas/' + idea.id + '/contributions';
  const send = (file, offsetMs, mode = 'layer') => binaryPost(f, path, artist.token,
    binaryAudio(contributionInput({ audioData: undefined, mode, offsetMs }), file));
  for (const [file, offset] of [[WAV, 599000], [long, -599900]]) {
    const layer = await send(file, offset);
    assert.equal(layer.status, 201);
    assert.equal(layer.data.contribution.offsetMs, offset);
  }
  const mix = await send(long, 0, 'full');
  assert.equal(mix.status, 201);
  assert.equal(mix.data.contribution.duration, 600);
  assert.equal(mix.data.contribution.mode, 'full');
  assert.equal((await send(WAV, 1, 'full')).status, 400);
  assert.equal((await send(WAV, 600001)).status, 400);
  assert.equal((await send(long, -599901)).status, 400);
  assert.equal(readdirSync(join(f.dataDir, 'audio')).length, 4);
});

test('binary uploads validate framing, rights, metadata and the complete WAV before publishing', async t => {
  const f = await fixture(t);
  const account = await f.register();
  const fields = ideaInput({ audioData: undefined });
  const denied = await binaryPost(f, '/api/ideas', undefined, binaryAudio(fields));
  assert.equal(denied.status, 401);
  const oversized = Buffer.alloc(4);
  oversized.writeUInt32BE(65537);
  const invalid = [
    [oversized, 413],
    [Buffer.alloc(3), 400],
    [Buffer.from([0, 0, 0, 2, 0xff, 0xff]), 400],
    [binaryAudio([]), 400],
    [binaryAudio(ideaInput()), 400],
    [binaryAudio({ ...fields, rightsConfirmed: false }), 400],
    [binaryAudio({ ...fields, license: 'other' }), 400],
    [binaryAudio(fields, WAV.subarray(0, WAV.length - 1)), 400],
    [binaryAudio(fields, Buffer.concat([WAV, Buffer.of(1)])), 400],
    [binaryAudio(fields, wav(600.01, 8000)), 400],
  ];
  for (const [body, status] of invalid) {
    const response = await binaryPost(f, '/api/ideas', account.token, body);
    assert.equal(response.status, status, JSON.stringify(response.data));
  }
  assert.deepEqual((await f.request('/api/ideas')).data.ideas, []);
  assert.deepEqual(readdirSync(join(f.dataDir, 'audio')), []);
});

test('binary uploads work across arbitrary byte boundaries and discard partial data on interruption', async t => {
  const f = await fixture(t);
  const dir = join(f.dataDir, 'audio');
  const payload = binaryAudio(ideaInput({ audioData: undefined }));
  const reject = (status, message) => { throw Object.assign(new Error(message), { status }); };
  async function* split(interrupt) {
    for (let i = 0; i < payload.length; i += i < 512 ? 1 : 257) {
      yield payload.subarray(i, i + (i < 512 ? 1 : 257));
      if (interrupt && i === 512) {
        assert.match(readdirSync(dir)[0], /^\.aftertake-.*\.part$/);
        throw new Error('Connection interrupted');
      }
    }
  }
  function incoming(interrupt) {
    return Object.assign(Readable.from(split(interrupt)), { headers: {} });
  }
  await assert.rejects(receiveAudio(incoming(true), dir, reject, () => assert.fail('Unexpected commit')), /Connection interrupted/);
  assert.deepEqual(readdirSync(dir), []);
  await receiveAudio(incoming(false), dir, reject, (fields, audio) => {
    assert.equal(fields.title, ideaInput().title);
    assert.equal(audio.bytes, WAV.length);
    assert.equal(audio.duration, 0.25);
  });
  assert.deepEqual(readdirSync(dir), []);
});

test('a session revoked mid-upload and a quota failure leave no published or temporary audio', async t => {
  const f = await fixture(t, { storageLimits: { artistBytes: WAV.length - 1, totalBytes: WAV.length * 2 } });
  const account = await f.register();
  const payload = binaryAudio(ideaInput({ audioData: undefined }));
  assert.equal((await binaryPost(f, '/api/ideas', account.token, payload)).status, 413);
  let request;
  const response = new Promise((resolveResponse, reject) => {
    request = httpRequest(f.origin + '/api/ideas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': payload.length, Authorization: 'Bearer ' + account.token },
    }, res => { res.resume(); res.on('end', () => resolveResponse(res.statusCode)); });
    request.on('error', reject);
    request.write(payload.subarray(0, -1));
  });
  for (let i = 0; i < 100 && !readdirSync(join(f.dataDir, 'audio')).length; i++) await delay(10);
  assert.equal(readdirSync(join(f.dataDir, 'audio')).length, 1);
  assert.equal((await f.request('/api/auth/logout', 'POST', undefined, account.token)).status, 200);
  request.end(payload.subarray(-1));
  assert.equal(await response, 401);
  assert.deepEqual(readdirSync(join(f.dataDir, 'audio')), []);
  assert.deepEqual((await f.request('/api/ideas')).data.ideas, []);
});

test('publishing validates rights, license and audio, and derives trusted metadata', async t => {
  const f = await fixture(t); const account = await f.register();
  assert.equal((await f.request('/api/ideas', 'POST', ideaInput())).status, 401);
  for (const invalid of [{ rightsConfirmed: false }, { license: 'anything' }, { audioData: 'data:audio/wav;base64,ZmFrZQ==' }, { audioData: AUDIO.replace('audio/wav', 'image/png') }, { bpm: 400 }, { neededRoles: 'Voce' }]) {
    const response = await f.request('/api/ideas', 'POST', ideaInput(invalid), account.token); assert.equal(response.status, 400, JSON.stringify(response.data));
  }
  assert.deepEqual(readdirSync(join(f.dataDir, 'audio')), []);
  const idea = await f.publish(account.token, { license: 'cc-by-4.0', duration: 99999, waveform: [999] });
  assert.equal(idea.license, 'cc-by-4.0'); assert.equal(idea.duration, 0.25); assert.equal(idea.waveform.length, 64); assert.equal(idea.isDemo, false);
  assert.match(idea.audioUrl, /^\/uploads\/audio\/[a-f0-9-]+\.wav$/);
  assert.equal((await f.request('/api/ideas?q=schita&genre=Neo-soul&role=Voce')).data.ideas.length, 1);
  assert.equal((await f.request('/api/ideas?q=schita&genre=Neo-soul&role=Vocals')).data.ideas.length, 1);
  assert.equal((await f.request('/api/ideas?genre=Electronic')).data.ideas.length, 0);
  assert.equal((await f.request(`/api/ideas/${idea.id}`, 'PATCH', { license: 'restricted' }, account.token)).status, 400);
  f.inspect(db => { const stored = db.prepare('SELECT rights_version,rights_confirmed_at FROM ideas WHERE id=?').get(idea.id); assert.equal(stored.rights_version, 'aftertake-2026-12-18-collaboration-v3-en'); assert.ok(stored.rights_confirmed_at); });
});

test('contributions inherit license and credit, permissions protect edits, closed ideas reject takes', async t => {
  const f = await fixture(t); const owner = await f.register(); const collaborator = await f.register('Dan Voices', 'dan@example.test');
  const idea = await f.publish(owner.token, { license: 'cc-by-4.0' });
  assert.equal((await f.request(`/api/ideas/${idea.id}`, 'PATCH', { title: 'Stolen edit' }, collaborator.token)).status, 403);
  assert.equal((await f.request(`/api/ideas/${idea.id}`, 'DELETE', undefined, collaborator.token)).status, 403);
  assert.equal((await f.request(`/api/ideas/${idea.id}/contributions`, 'POST', contributionInput({ rightsConfirmed: false }), collaborator.token)).status, 400);
  assert.equal((await f.request(`/api/ideas/${idea.id}/contributions`, 'POST', contributionInput({ offsetMs: 1000 }), collaborator.token)).status, 400);
  const response = await f.request(`/api/ideas/${idea.id}/contributions`, 'POST', contributionInput({ license: 'restricted' }), collaborator.token);
  assert.equal(response.status, 201); assert.equal(response.data.contribution.license, 'cc-by-4.0'); assert.equal(response.data.contribution.author.id, collaborator.user.id); assert.equal(response.data.contribution.offsetMs, 20);
  assert.equal((await f.request(`/api/ideas/${idea.id}/contributions`, 'POST', contributionInput({ mode: 'full', offsetMs: 0 }), owner.token)).status, 201);
  const comment = await f.request(`/api/ideas/${idea.id}/comments`, 'POST', { text: 'Încerc și o armonie mai sus.' }, collaborator.token);
  assert.equal(comment.status, 201); assert.equal(comment.data.comment.author.displayName, 'Dan Voices');
  const detail = await f.request(`/api/ideas/${idea.id}`);
  assert.equal(detail.data.contributions.length, 2); assert.equal(detail.data.comments.length, 1); assert.equal(detail.data.idea.contributionCount, 2);
  assert.equal(JSON.stringify(detail.data).includes('dan@example.test'), false);
  assert.equal((await f.request(`/api/ideas/${idea.id}`, 'PATCH', { status: 'closed' }, owner.token)).status, 200);
  assert.equal((await f.request(`/api/ideas/${idea.id}/contributions`, 'POST', contributionInput(), collaborator.token)).status, 400);
});

test('layer timing supports negative latency correction without discarding the contribution',async t=>{
  const f = await fixture(t); const account = await f.register(); const idea = await f.publish(account.token);
  const audioData = `data:audio/wav;base64,${wav(0.5).toString('base64')}`;
  for (const offsetMs of [-200,-400,200]) {
    const response = await f.request(`/api/ideas/${idea.id}/contributions`,'POST',contributionInput({audioData,offsetMs}),account.token);
    assert.equal(response.status,201,JSON.stringify(response.data)); assert.equal(response.data.contribution.offsetMs,offsetMs);
  }
  assert.equal((await f.request(`/api/ideas/${idea.id}/contributions`,'POST',contributionInput({audioData,mode:'full',offsetMs:0}),account.token)).status,201);
  for (const invalid of [{offsetMs:-500},{offsetMs:-450},{offsetMs:251},{offsetMs:-1.5},{offsetMs:'Infinity'},{offsetMs:true},{offsetMs:180001},{mode:'full',offsetMs:-1},{mode:'full',offsetMs:1}]) {
    const response = await f.request(`/api/ideas/${idea.id}/contributions`,'POST',contributionInput({audioData,...invalid}),account.token);
    assert.equal(response.status,400,JSON.stringify(invalid));
  }
  assert.equal((await f.request(`/api/ideas/${idea.id}`)).data.contributions.length,4);
  assert.equal(readdirSync(join(f.dataDir,'audio')).length,5);
});

test('likes and saves are idempotent and isolated; reporting is persisted privately', async t => {
  const f = await fixture(t); const owner = await f.register(); const collaborator = await f.register('Dan Voices', 'dan@example.test');
  const idea = await f.publish(owner.token);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual((await f.request(`/api/ideas/${idea.id}/save`, 'PUT', { saved: true }, collaborator.token)).data.savedIds, [idea.id]);
    assert.equal((await f.request(`/api/ideas/${idea.id}/like`, 'PUT', { liked: true }, collaborator.token)).data.likeCount, 1);
  }
  assert.deepEqual((await f.request('/api/me', 'GET', undefined, owner.token)).data.user.savedIds, []);
  assert.deepEqual((await f.request('/api/me', 'GET', undefined, collaborator.token)).data.user.likedIds, [idea.id]);
  assert.equal((await f.request(`/api/ideas/${idea.id}/like`, 'PUT', { liked: 'true' }, collaborator.token)).status, 400);
  const report = await f.request('/api/reports', 'POST', { ideaId: idea.id, reason: 'Drepturi de autor', details: 'Verificați sursa acestei înregistrări.' }, collaborator.token);
  assert.equal(report.status, 201); assert.equal(report.data.status, 'received');
  f.inspect(db => { const stored = db.prepare('SELECT * FROM music_reports WHERE id=?').get(report.data.id); assert.equal(stored.reporter_id, collaborator.user.id); assert.equal(stored.idea_id, idea.id); });
  assert.equal(JSON.stringify((await f.request(`/api/ideas/${idea.id}`)).data).includes('Verificați sursa'), false);
  assert.equal((await f.request('/api/reports', 'POST', { ideaId: idea.id, reason: 'Spam' })).status, 401);
  assert.equal((await f.request('/api/reports', 'POST', { reason: 'Spam' }, collaborator.token)).status, 400);
  assert.equal((await f.request(`/api/ideas/${idea.id}/like`, 'PUT', { liked: false }, collaborator.token)).data.likeCount, 0);
  assert.deepEqual((await f.request(`/api/ideas/${idea.id}/save`, 'PUT', { saved: false }, collaborator.token)).data.savedIds, []);
});

test('audio supports byte ranges, suffixes and HEAD for mobile seeking', async t => {
  const f = await fixture(t); const account = await f.register(); const idea = await f.publish(account.token);
  const whole = await fetch(`${f.origin}${idea.audioUrl}`); assert.equal(whole.status, 200); assert.equal(whole.headers.get('content-type'), 'audio/wav'); assert.deepEqual(Buffer.from(await whole.arrayBuffer()), WAV);
  const partial = await fetch(`${f.origin}${idea.audioUrl}`, { headers: { Range: 'bytes=0-43' } });
  assert.equal(partial.status, 206); assert.equal(partial.headers.get('content-range'), `bytes 0-43/${WAV.length}`); assert.deepEqual(Buffer.from(await partial.arrayBuffer()), WAV.subarray(0, 44));
  const suffix = await fetch(`${f.origin}${idea.audioUrl}`, { headers: { Range: 'bytes=-12' } }); assert.equal(suffix.status, 206); assert.deepEqual(Buffer.from(await suffix.arrayBuffer()), WAV.subarray(-12));
  const head = await fetch(`${f.origin}${idea.audioUrl}`, { method: 'HEAD' }); assert.equal(head.status, 200); assert.equal(head.headers.get('content-length'), String(WAV.length)); assert.equal((await head.arrayBuffer()).byteLength, 0);
  for (const range of [`bytes=${WAV.length}-`, 'bytes=7-2', 'bytes=0-1,4-6', 'bytes=-0']) { const invalid = await fetch(`${f.origin}${idea.audioUrl}`, { headers: { Range: range } }); assert.equal(invalid.status, 416); assert.equal(invalid.headers.get('content-range'), `bytes */${WAV.length}`); await invalid.arrayBuffer(); }
  assert.equal((await f.request('/uploads/audio/music.sqlite')).status, 404);
  assert.equal((await f.request('/uploads/audio/%2e%2e%2fmusic.sqlite')).status, 404);
});

test('static file canonical paths cannot escape through a directory junction or encoded traversal', async t => {
  const f = await fixture(t);
  const privateDir = join(f.root, 'private'); mkdirSync(privateDir); writeFileSync(join(privateDir, 'private.html'), 'DO NOT EXPOSE');
  symlinkSync(privateDir, join(f.distDir, 'linked'), 'junction');
  for (const path of ['/linked/private.html', '/%2e%2e%5cprivate%5cprivate.html', '/%2e%2e%2fprivate%2fprivate.html']) {
    const result = await f.request(path); assert.equal(result.status, 404, path); assert.equal(JSON.stringify(result.data).includes('DO NOT EXPOSE'), false);
  }
  assert.equal((await f.request('/')).status, 200);
  for (const path of ['/api/items', '/api/conversations-legacy', '/api/favorites/old']) assert.equal((await f.request(path)).status, 404);
});

test('deleting an idea cascades its replies, saves, likes, reports and every audio file', async t => {
  const f = await fixture(t); const owner = await f.register(); const collaborator = await f.register('Dan', 'dan@example.test'); const idea = await f.publish(owner.token);
  await f.request(`/api/ideas/${idea.id}/contributions`, 'POST', contributionInput(), collaborator.token);
  await f.request(`/api/ideas/${idea.id}/comments`, 'POST', { text: 'Un mesaj.' }, collaborator.token);
  await f.request(`/api/ideas/${idea.id}/save`, 'PUT', { saved: true }, collaborator.token);
  await f.request(`/api/ideas/${idea.id}/like`, 'PUT', { liked: true }, collaborator.token);
  await f.request('/api/reports', 'POST', { ideaId: idea.id, reason: 'Test report' }, collaborator.token);
  assert.equal(readdirSync(join(f.dataDir, 'audio')).length, 2);
  assert.equal((await f.request(`/api/ideas/${idea.id}`, 'DELETE', undefined, owner.token)).status, 200);
  assert.equal((await f.request(`/api/ideas/${idea.id}`)).status, 404); assert.deepEqual(readdirSync(join(f.dataDir, 'audio')), []);
  f.inspect(db => { for (const table of ['ideas', 'contributions', 'comments', 'music_saves', 'music_likes', 'music_reports']) assert.equal(db.prepare(`SELECT count(*) n FROM ${table}`).get().n, 0, table); });
});

test('account deletion confirms password and removes own work and inbound replies without deleting another artist', async t => {
  const f = await fixture(t); const owner = await f.register(); const collaborator = await f.register('Dan', 'dan@example.test');
  const ownIdea = await f.publish(owner.token); const otherIdea = await f.publish(collaborator.token);
  await f.request(`/api/ideas/${ownIdea.id}/contributions`, 'POST', contributionInput(), collaborator.token);
  await f.request(`/api/ideas/${otherIdea.id}/contributions`, 'POST', contributionInput(), owner.token);
  await f.request(`/api/ideas/${otherIdea.id}/comments`, 'POST', { text: 'My comment' }, owner.token);
  const otherSession = (await f.request('/api/auth/login', 'POST', { email: 'ana@example.test', password: PASSWORD })).data.token;
  assert.equal((await f.request('/api/me', 'DELETE', { password: 'wrong password' }, owner.token)).status, 401);
  assert.equal(readdirSync(join(f.dataDir, 'audio')).length, 4);
  assert.equal((await f.request('/api/me', 'DELETE', { password: PASSWORD }, owner.token)).status, 200);
  assert.equal((await f.request('/api/me', 'GET', undefined, otherSession)).status, 401);
  assert.equal((await f.request('/api/me', 'GET', undefined, owner.token)).status, 401);
  assert.equal((await f.request('/api/me', 'GET', undefined, collaborator.token)).status, 200);
  assert.equal((await f.request(`/api/ideas/${ownIdea.id}`)).status, 404);
  const remaining = await f.request(`/api/ideas/${otherIdea.id}`); assert.equal(remaining.status, 200); assert.equal(remaining.data.contributions.length, 0); assert.equal(remaining.data.comments.length, 0);
  assert.equal(readdirSync(join(f.dataDir, 'audio')).length, 1);
  f.inspect(db => { assert.equal(db.prepare('SELECT count(*) n FROM artists').get().n, 1); assert.equal(db.prepare('SELECT count(*) n FROM music_sessions WHERE artist_id=?').get(owner.user.id).n, 0); });
});

test('fictional demos remain readable and bookmarkable while rejecting contributed work', async t => {
  const f = await fixture(t, { seedDemo: true }); const account = await f.register();
  const list = (await f.request('/api/ideas')).data.ideas;
  assert.equal(list.length, 6); assert.ok(list.every(idea => idea.isDemo && idea.audioUrl.startsWith('/audio/demos/') && idea.waveform.length === 64));
  assert.deepEqual(new Set(list.map(idea => idea.id)), new Set(['demo-midnight', 'demo-orbit', 'demo-window', 'demo-tide', 'demo-dusk', 'demo-static']));
  const midnight = list.find(idea => idea.id === 'demo-midnight');
  assert.equal(midnight.title, 'After Midnight');
  assert.deepEqual(midnight.neededRoles, ['Vocals', 'Bass']);
  const english = await f.request('/api/ideas?role=Vocals');
  const legacy = await f.request('/api/ideas?role=Voce');
  assert.ok(english.data.ideas.some(idea => idea.id === 'demo-midnight'));
  assert.deepEqual(english.data.ideas, legacy.data.ideas);
  assert.equal((await f.request('/api/ideas/demo-midnight/contributions', 'POST', contributionInput(), account.token)).status, 400);
  assert.equal((await f.request('/api/ideas/demo-midnight/comments', 'POST', { text: 'Un mesaj' }, account.token)).status, 400);
  assert.equal((await f.request('/api/ideas/demo-midnight/save', 'PUT', { saved: true }, account.token)).status, 200);
  f.inspect(db => { const demoArtists = db.prepare('SELECT * FROM artists WHERE is_demo=1').all(); assert.equal(demoArtists.length, 6); assert.ok(demoArtists.every(artist => artist.email === null && artist.password_hash === null)); });
});

test('startup refreshes only fictional demo metadata after generated audio becomes available', async t => {
  const f = await fixture(t,{seedDemo:true}); const account = await f.register(); const ownIdea = await f.publish(account.token);
  await f.close();
  const demoDir = join(f.distDir,'audio','demos'); mkdirSync(demoDir,{recursive:true}); writeFileSync(join(demoDir,'midnight.wav'),WAV);
  const stale = new DatabaseSync(join(f.dataDir,'music.sqlite'));
  stale.prepare('UPDATE ideas SET bpm=82,musical_key=?,waveform=?,title=?,description=?,mood=?,needed_roles=? WHERE id=?')
    .run('F minor','[]','După miezul nopții','Un groove de Rhodes','Nocturn','["Voce","Bas"]','demo-midnight');
  stale.close();
  for (let attempt=0;attempt<2;attempt++) {
    const app = createApp({dataDir:f.dataDir,distDir:f.distDir,seedDemo:false}); app.close();
    f.inspect(db=>{
      const demo = db.prepare('SELECT * FROM ideas WHERE id=?').get('demo-midnight'); assert.equal(demo.bpm,90); assert.equal(demo.musical_key,'C major'); assert.equal(demo.duration,0.25); assert.equal(JSON.parse(demo.waveform).length,64);
      assert.equal(demo.title,'After Midnight');
      assert.match(demo.description,/This Rhodes groove/);
      assert.equal(demo.mood,'Late night');
      assert.deepEqual(JSON.parse(demo.needed_roles),['Vocals','Bass']);
      const own = db.prepare('SELECT * FROM ideas WHERE id=?').get(ownIdea.id);
      assert.equal(own.title,ownIdea.title);
      assert.deepEqual(JSON.parse(own.needed_roles),ownIdea.neededRoles);
      assert.equal(own.bpm,82); assert.equal(own.musical_key,'F minor'); assert.equal(own.artist_id,account.user.id);
    });
  }
});

test('bounded storage includes contributions and deletion reclaims space without bypassing ownership', async t => {
  const f = await fixture(t, { storageLimits: { artistBytes: WAV.length * 2, totalBytes: WAV.length * 3 } });
  const owner = await f.register(); const collaborator = await f.register('Dan', 'dan@example.test'); const idea = await f.publish(owner.token);
  const take = await f.request(`/api/ideas/${idea.id}/contributions`, 'POST', contributionInput(), owner.token);
  assert.equal(take.status, 201);
  assert.equal((await f.request('/api/ideas', 'POST', ideaInput(), owner.token)).status, 413);
  await f.publish(collaborator.token);
  assert.equal((await f.request(`/api/ideas/${idea.id}/contributions`, 'POST', contributionInput(), collaborator.token)).status, 413);
  const takePath = `/api/ideas/${idea.id}/contributions/${take.data.contribution.id}`;
  assert.equal((await f.request(takePath, 'DELETE', undefined, collaborator.token)).status, 403);
  assert.equal((await f.request(takePath, 'DELETE', undefined, owner.token)).status, 200);
  assert.equal((await f.request(take.data.contribution.audioUrl)).status, 404);
  assert.equal((await f.request(`/api/ideas/${idea.id}`)).data.idea.contributionCount, 0);
  await f.publish(owner.token);
  assert.equal(readdirSync(join(f.dataDir, 'audio')).length, 3);
});

test('closing an idea during a slow upload rejects the incoming contribution', async t => {
  const f = await fixture(t); const owner = await f.register(); const idea = await f.publish(owner.token);
  const encoded = JSON.stringify(contributionInput());
  let upload;
  const response = new Promise((resolveResponse, reject) => {
    upload = httpRequest(`${f.origin}/api/ideas/${idea.id}/contributions`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(encoded), Authorization: `Bearer ${owner.token}` } }, res => { res.resume(); res.on('end', () => resolveResponse(res.statusCode)); });
    upload.on('error', reject);
    upload.write(encoded.slice(0, -1));
  });
  await f.request('/api/health');
  assert.equal((await f.request(`/api/ideas/${idea.id}`, 'PATCH', { status: 'closed' }, owner.token)).status, 200);
  upload.end(encoded.slice(-1));
  assert.equal(await response, 400);
  assert.equal((await f.request(`/api/ideas/${idea.id}`)).data.contributions.length, 0);
  assert.equal(readdirSync(join(f.dataDir, 'audio')).length, 1);
});

test('restart preserves authenticated accounts and music without touching a preexisting legacy database', async t => {
  const f = await fixture(t); writeFileSync(join(f.dataDir, 'unrelated.sqlite'), 'legacy untouched');
  const account = await f.register(); const idea = await f.publish(account.token);
  await f.request(`/api/ideas/${idea.id}/save`, 'PUT', { saved: true }, account.token);
  await f.close();
  const restarted = createServer({ dataDir: f.dataDir, distDir: f.distDir, seedDemo: false });
  await new Promise(resolve => restarted.listen(0, '127.0.0.1', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${restarted.address().port}/api/me`, { headers: { Authorization: `Bearer ${account.token}` } });
    assert.equal(response.status, 200); assert.deepEqual((await response.json()).user.savedIds, [idea.id]);
    assert.ok(existsSync(join(f.dataDir, 'unrelated.sqlite'))); assert.ok(existsSync(join(f.dataDir, 'music.sqlite')));
  } finally { restarted.closeAllConnections(); await new Promise(resolve => restarted.close(resolve)); }
});
