import { createServer as createHttpServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { mkdirSync, existsSync, readFileSync, writeFileSync, unlinkSync, renameSync, statSync, readdirSync, realpathSync, createReadStream } from 'node:fs';
import { resolve, join, extname, sep } from 'node:path';
import { initializeCollaboration, createCollaboration } from './music-collaboration.mjs';
import { MAX_AUDIO_SECONDS, inspectPcmWav, receiveAudio } from './music-audio.mjs';
import { createReturns } from './music-returns.mjs';
import { initializeRecovery, createRecovery } from './music-recovery.mjs';
import { createMailer } from './music-mail.mjs';
import { initializeModeration, createModeration } from './music-moderation.mjs';

const deriveKey = promisify(scrypt);
// Original JSON upload limits stay in place for old clients. Larger recordings
// use the streaming binary format to avoid multiplying WAV memory in base64.
const LEGACY_AUDIO_BYTES = 34 * 1024 * 1024;
const LEGACY_AUDIO_BODY_BYTES = 46 * 1024 * 1024;
const TERMS_VERSION = 'aftertake-2026-12-18-collaboration-v3-en';
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const COLORS = ['#bcf477', '#cbb9ff', '#ffb9a0', '#a8d5ff', '#f0d986', '#f7a9cc'];
const LICENSES = new Set(['restricted', 'cc-by-4.0']);
// Match the old preset labels in searches without rewriting artist data.
const LEGACY_ROLES = new Map([
  ['Voce', 'Vocals'], ['Producție', 'Production'], ['Chitară', 'Guitar'], ['Clape', 'Keys'],
  ['Bas', 'Bass'], ['Tobe', 'Drums'], ['Versuri', 'Lyrics'], ['Mix & master', 'Mixing & mastering'],
]);
const roleKey = value => LEGACY_ROLES.get(value) ?? value;
const genreKey = value => value === 'Altele' ? 'Other' : value;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.wav': 'audio/wav' };
const hash = value => createHash('sha256').update(value).digest('hex');
const normalize = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
class ApiError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new ApiError(status, message); };
function text(value, label, min = 0, max = 100) {
  if (typeof value !== 'string') fail(400, `Enter valid text for ${label.toLowerCase()}.`);
  const result = value.trim();
  if (result.length < min || result.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(result)) fail(400, `Use between ${min} and ${max} characters for ${label.toLowerCase()}.`);
  return result;
}
function strings(value, label, max = 5) {
  if (!Array.isArray(value) || value.length > max) fail(400, `Select up to ${max} options for ${label.toLowerCase()}.`);
  return [...new Set(value.map(v => text(v, label, 1, 40)))];
}
function email(value) {
  const result = text(value, 'Email', 5, 254).toLowerCase();
  if (!/^[^\s@<>,;:"\\()[\]]+@[^\s@<>,;:"\\()[\]]+\.[^\s@<>,;:"\\()[\]]+$/.test(result)) fail(400, 'Enter a valid email address.');
  return result;
}
function password(value) {
  if (typeof value !== 'string' || value.length < 10 || value.length > 128) fail(400, 'Your password must be between 10 and 128 characters.');
  return value;
}
async function body(req, maxBytes = 64 * 1024) {
  if (!(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) fail(415, 'Send the request as JSON.');
  if (Number(req.headers['content-length']) > maxBytes) fail(413, 'The request exceeds the size limit.');
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > maxBytes) fail(413, 'The request exceeds the size limit.');
    chunks.push(chunk);
  }
  try {
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail(400, 'Invalid JSON.');
    return input;
  } catch (error) { if (error instanceof ApiError) throw error; fail(400, 'Invalid JSON.'); }
}

export function inspectWav(buffer) {
  if (!Buffer.isBuffer(buffer)) fail(400, 'Invalid WAV recording.');
  return inspectPcmWav(buffer.length, (start, length) => buffer.subarray(start, start + length), fail);
}

function prepareLegacyAudio(input) {
  if (typeof input !== 'string' || input.length > Math.ceil(LEGACY_AUDIO_BYTES * 4 / 3) + 100) fail(413, 'For recordings over 34 MiB, use the binary upload format.');
  const match = /^data:audio\/(?:wav|wave|x-wav);base64,([A-Za-z0-9+/]+={0,2})$/.exec(input);
  if (!match) fail(400, 'Upload a normalized WAV recording.');
  const buffer = Buffer.from(match[1], 'base64');
  if (buffer.length > LEGACY_AUDIO_BYTES) fail(413, 'For recordings over 34 MiB, use the binary upload format.');
  if (buffer.toString('base64') !== match[1]) fail(400, 'Invalid audio recording.');
  return { buffer, bytes: buffer.length, ...inspectWav(buffer) };
}

function initialize(db) {
  db.exec(`PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS music_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS artists (id TEXT PRIMARY KEY, email TEXT UNIQUE, password_hash TEXT, password_salt TEXT, display_name TEXT NOT NULL, handle TEXT UNIQUE NOT NULL, bio TEXT NOT NULL DEFAULT '', roles TEXT NOT NULL DEFAULT '[]', location TEXT NOT NULL DEFAULT '', avatar_color TEXT NOT NULL, created_at TEXT NOT NULL, accepted_terms TEXT NOT NULL, terms_accepted_at TEXT NOT NULL, is_demo INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS music_sessions (token_hash TEXT PRIMARY KEY, artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE, expires_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ideas (id TEXT PRIMARY KEY, artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE, title TEXT NOT NULL, description TEXT NOT NULL, genre TEXT NOT NULL, bpm REAL, musical_key TEXT NOT NULL, mood TEXT NOT NULL, needed_roles TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', audio_url TEXT NOT NULL, duration REAL NOT NULL, waveform TEXT NOT NULL, license TEXT NOT NULL, rights_version TEXT NOT NULL, rights_confirmed_at TEXT NOT NULL, created_at TEXT NOT NULL, is_demo INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS contributions (id TEXT PRIMARY KEY, idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE, artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE, title TEXT NOT NULL, note TEXT NOT NULL, role TEXT NOT NULL, mode TEXT NOT NULL, offset_ms INTEGER NOT NULL DEFAULT 0, audio_url TEXT NOT NULL, duration REAL NOT NULL, waveform TEXT NOT NULL, license TEXT NOT NULL, rights_version TEXT NOT NULL, rights_confirmed_at TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS comments (id TEXT PRIMARY KEY, idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE, artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE, text TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS music_saves (artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE, idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE, PRIMARY KEY(artist_id,idea_id));
    CREATE TABLE IF NOT EXISTS music_likes (artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE, idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE, PRIMARY KEY(artist_id,idea_id));
    CREATE TABLE IF NOT EXISTS music_reports (id TEXT PRIMARY KEY, idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE, reporter_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE, reason TEXT NOT NULL, details TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'received', created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS ideas_artist ON ideas(artist_id,created_at);
    CREATE INDEX IF NOT EXISTS contributions_idea ON contributions(idea_id,created_at);
    CREATE INDEX IF NOT EXISTS comments_idea ON comments(idea_id,created_at);
  `);
  initializeCollaboration(db);
  initializeModeration(db);
  initializeRecovery(db);
}

export function createApp({ dataDir = resolve('data/aftertake'), distDir = resolve('dist'), seedDemo = process.env.SEED_DEMO !== 'false', corsOrigins = process.env.CORS_ORIGINS || '', clock = () => new Date(), mailer = createMailer({ env: {} }), storageLimits = { artistBytes: 256 * 1024 * 1024, totalBytes: 512 * 1024 * 1024 } } = {}) {
  const now = () => clock().toISOString();
  const absoluteData = resolve(dataDir);
  const audioDir = join(absoluteData, 'audio');
  mkdirSync(audioDir, { recursive: true });
  if (![storageLimits.artistBytes, storageLimits.totalBytes].every(value => Number.isSafeInteger(value) && value > 0)) throw new Error('Audio storage limits must be positive byte counts.');
  let storedAudioBytes = readdirSync(audioDir).filter(name => /^[a-f0-9-]+\.wav$/.test(name)).reduce((sum, name) => sum + statSync(join(audioDir, name)).size, 0);
  const db = new DatabaseSync(join(absoluteData, 'music.sqlite'));
  initialize(db);
  const allowedOrigins = new Set(corsOrigins.split(',').map(value => value.trim()).filter(Boolean));
  const attempts = new Map();
  let activeAudioUploads = 0;
  const withAudio = async (req, accept) => {
    if (activeAudioUploads >= 2) fail(429,'Other audio uploads are in progress. Try again shortly.');
    activeAudioUploads++;
    try {
      const finish = (input, staged) => {
        // A session can expire or be revoked during a long upload.
        authenticate(req);
        return accept(input, staged);
      };
      if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() === 'application/octet-stream') {
        return await receiveAudio(req, audioDir, fail, finish);
      }
      return finish(await body(req, LEGACY_AUDIO_BODY_BYTES));
    } finally { activeAudioUploads--; }
  };
  const rateLimit = (key, limit = 20, windowMs = 60000) => {
    const cutoff = clock().getTime() - windowMs;
    for (const [entry, hits] of attempts) if (!hits.some(hit => hit > cutoff)) attempts.delete(entry);
    const hits = (attempts.get(key) || []).filter(hit => hit > cutoff);
    if (hits.length >= limit) fail(429, 'Too many attempts. Try again in a minute.');
    hits.push(clock().getTime()); attempts.set(key, hits);
  };
  const savedIds = id => db.prepare('SELECT idea_id FROM music_saves WHERE artist_id = ?').all(id).map(row => row.idea_id);
  const likedIds = id => db.prepare('SELECT idea_id FROM music_likes WHERE artist_id = ?').all(id).map(row => row.idea_id);
  const publicArtist = row => ({ id: row.id, displayName: row.display_name, handle: row.handle, avatarColor: row.avatar_color });
  const artistFor = id => publicArtist(db.prepare('SELECT * FROM artists WHERE id = ?').get(id));
  const userView = row => ({ ...publicArtist(row), email: row.email, bio: row.bio, roles: JSON.parse(row.roles), location: row.location, createdAt: row.created_at, savedIds: savedIds(row.id), likedIds: likedIds(row.id), isModerator: moderation.isModerator(row.id) });
  const ideaView = row => ({ id: row.id, title: row.title, description: row.description, genre: row.genre, bpm: row.bpm, key: row.musical_key, mood: row.mood, neededRoles: JSON.parse(row.needed_roles), status: row.status, author: artistFor(row.artist_id), audioUrl: row.audio_url, duration: row.duration, waveform: JSON.parse(row.waveform), license: row.license, createdAt: row.created_at, isDemo: !!row.is_demo, contributionCount: db.prepare('SELECT id,idea_id FROM contributions WHERE idea_id = ?').all(row.id).filter(item=>!moderation.isContributionRestricted(item)).length, commentCount: Number(db.prepare('SELECT count(*) n FROM comments WHERE idea_id = ?').get(row.id).n), likeCount: Number(db.prepare('SELECT count(*) n FROM music_likes WHERE idea_id = ?').get(row.id).n) });
  const contributionView = row => ({ id: row.id, ideaId: row.idea_id, title: row.title, note: row.note, role: row.role, author: artistFor(row.artist_id), audioUrl: row.audio_url, duration: row.duration, waveform: JSON.parse(row.waveform), mode: row.mode, offsetMs: row.offset_ms, allowOwnerDownload: !!row.allow_owner_download, license: row.license, createdAt: row.created_at });
  const commentView = row => ({ id: row.id, text: row.text, author: artistFor(row.artist_id), createdAt: row.created_at });
  const getIdea = id => { const idea = db.prepare('SELECT * FROM ideas WHERE id = ?').get(id); if (!idea) fail(404, 'This idea is no longer available.'); return idea; };
  const requireMutable = idea => { if (idea.is_demo) fail(400, 'This is a demo. Publish your own idea to start collaborating.'); };
  const authenticate = req => {
    const match = /^Bearer ([A-Za-z0-9_-]{40,100})$/.exec(req.headers.authorization || '');
    const session = match && db.prepare('SELECT * FROM music_sessions WHERE token_hash = ?').get(hash(match[1]));
    if (!session || session.expires_at <= now()) fail(401, 'Sign in to continue.');
    const user = db.prepare('SELECT * FROM artists WHERE id = ? AND is_demo = 0').get(session.artist_id);
    if (!user) fail(401, 'Sign in to continue.');
    return user;
  };
  const issueSession = user => {
    db.prepare('DELETE FROM music_sessions WHERE expires_at <= ?').run(now());
    const token = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO music_sessions (token_hash,artist_id,expires_at) VALUES (?,?,?)').run(hash(token), user.id, new Date(clock().getTime() + SESSION_MS).toISOString());
    return { token, user: userView(user) };
  };
  const verifyPassword = async (candidate, user) => {
    const value = typeof candidate === 'string' && candidate.length <= 128 ? candidate : '';
    const computed = await deriveKey(value, user?.password_salt || 'unavailable-aftertake-user', 64);
    const expected = user?.password_hash ? Buffer.from(user.password_hash, 'hex') : Buffer.alloc(64);
    return !!user?.password_hash && expected.length === computed.length && timingSafeEqual(expected, computed);
  };
  const audioPath = url => /^\/uploads\/audio\/[a-f0-9-]+\.wav$/.test(url) ? join(audioDir, url.slice('/uploads/audio/'.length)) : null;
  const persistAudio = (audio, artistId, commit) => {
    const owned = db.prepare('SELECT audio_url FROM ideas WHERE artist_id=? UNION SELECT audio_url FROM contributions WHERE artist_id=?').all(artistId,artistId);
    const ownedBytes = owned.reduce((sum,row) => { const file = audioPath(row.audio_url); return sum + (file && existsSync(file) ? statSync(file).size : 0); },0);
    if (ownedBytes + audio.bytes > storageLimits.artistBytes) fail(413,'Your audio storage is full. Delete an old idea or contribution to free up space.');
    if (storedAudioBytes + audio.bytes > storageLimits.totalBytes) fail(413,'Aftertake audio storage is full. Try again later.');
    const filename = `${randomUUID()}.wav`;
    const file = join(audioDir, filename);
    const url = `/uploads/audio/${filename}`;
    if (audio.temporary) renameSync(audio.temporary, file);
    else writeFileSync(file, audio.buffer, { flag: 'wx' });
    storedAudioBytes += audio.bytes;
    try { commit(url); return url; }
    catch (error) { try { unlinkSync(file); storedAudioBytes -= audio.bytes; } catch {} throw error; }
  };
  const removeAudio = urls => {
    for (const url of new Set(urls)) if (audioPath(url)) {
      try { const file = audioPath(url); const bytes = statSync(file).size; unlinkSync(file); storedAudioBytes = Math.max(0,storedAudioBytes - bytes); }
      catch (error) { if (error.code !== 'ENOENT') console.error('Audio cleanup:', error.code); }
    }
  };
  const moderation = createModeration({db,now,authenticate,body,text,rateLimit,fail,audioPath,distDir,dataDir:absoluteData,mailer});
  const recovery = createRecovery({db,clock,body,email,password,fail,mailer});
  const collaboration = createCollaboration({db,now,authenticate,getIdea,requireMutable,artistFor,body,text,email,rateLimit,fail,audioPath,distDir,moderation});

  const returns = createReturns({db,now,authenticate,getIdea,body,rateLimit,fail,audioPath,moderation,collaboration});

  const examples = [
      ['midnight', 'After Midnight', 'This Rhodes groove needs a voice. I’d love a warm vocal line and a bass part with room to breathe.', 'Neo-soul', 90, 'C major', 'Late night', ['Vocals', 'Bass'], 'Mara Sol', 'mara-sol'],
      ['orbit', 'Another Orbit', 'This started with a simple pulse. What melody do you hear over these synths?', 'Electronic', 120, 'A minor', 'Hypnotic', ['Vocals', 'Production'], 'Dorian Flux', 'dorian-flux'],
      ['window', 'Open Window', 'A sketch for a slow morning. Looking for lyrics and a guitar part with space between the notes.', 'Indie', 120, 'D major', 'Nostalgic', ['Guitar', 'Lyrics'], 'Iris Vale', 'iris-vale'],
      ['tide', 'Between Waves', 'A chorus without words. I’d love to hear delicate harmonies with plenty of space.', 'R&B', 120, 'C minor', 'Intimate', ['Vocals', 'Keys'], 'Noa June', 'noa-june'],
      ['dusk', 'Six O’Clock Light', 'An ambient texture, a few notes and lots of air. Try an acoustic instrument or your own field recordings.', 'Ambient', null, 'E minor', 'Calm', ['Guitar', 'Production'], 'Andrei North', 'andrei-north'],
      ['static', 'Beautiful Noise', 'A loose beat and a short melody. It needs the energy of live drums and a change of pace in the chorus.', 'Alternative', 120, 'E minor', 'Energetic', ['Drums', 'Vocals'], 'Luca Echo', 'luca-echo'],
  ];
  if (seedDemo && !db.prepare('SELECT value FROM music_metadata WHERE key = ?').get('demos-v1')) {
    db.exec('BEGIN');
    try {
      examples.forEach((example, index) => {
        const [asset,title,description,genre,bpm,key,mood,roles,name,handle] = example;
        const id = `demo-artist-${asset}`;
        const created = new Date(clock().getTime() - index * 3600000).toISOString();
        db.prepare('INSERT INTO artists (id,display_name,handle,avatar_color,created_at,accepted_terms,terms_accepted_at,is_demo) VALUES (?,?,?,?,?,?,?,1)').run(id,name,handle,COLORS[index],created,TERMS_VERSION,created);
        const audio = { duration: 8, waveform: Array.from({ length: 64 }, (_, i) => 0.18 + ((i * 17 + index * 13) % 65) / 100) };
        db.prepare('INSERT INTO ideas (id,artist_id,title,description,genre,bpm,musical_key,mood,needed_roles,audio_url,duration,waveform,license,rights_version,rights_confirmed_at,created_at,is_demo) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)').run(`demo-${asset}`,id,title,description,genre,bpm,key,mood,JSON.stringify(roles),`/audio/demos/${asset}.wav`,audio.duration,JSON.stringify(audio.waveform),index % 2 ? 'cc-by-4.0' : 'restricted',TERMS_VERSION,created,created);
      });
      db.prepare('INSERT INTO music_metadata (key,value) VALUES (?,?)').run('demos-v1','1');
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }

  // Refresh the text and audio metadata of built-in examples on older installations.
  // The ID, artist and is_demo checks exclude user-created work.
  for (const [asset,title,description,,bpm,key,mood,roles] of examples) {
    const demo = db.prepare('SELECT * FROM ideas WHERE id=? AND artist_id=? AND is_demo=1').get(`demo-${asset}`,`demo-artist-${asset}`);
    if (!demo) continue;
    let duration = demo.duration;
    let waveform = demo.waveform;
    const file = [join(distDir,'audio','demos',`${asset}.wav`),resolve(distDir,'..','public','audio','demos',`${asset}.wav`)].find(candidate => existsSync(candidate));
    if (file) { try { const audio = inspectWav(readFileSync(file)); duration = audio.duration; waveform = JSON.stringify(audio.waveform); } catch {} }
    const neededRoles = JSON.stringify(roles);
    if (demo.title !== title || demo.description !== description || demo.mood !== mood || demo.needed_roles !== neededRoles ||
        demo.bpm !== bpm || demo.musical_key !== key || demo.duration !== duration || demo.waveform !== waveform) {
      db.prepare('UPDATE ideas SET title=?,description=?,mood=?,needed_roles=?,bpm=?,musical_key=?,duration=?,waveform=? WHERE id=? AND artist_id=? AND is_demo=1')
        .run(title,description,mood,neededRoles,bpm,key,duration,waveform,demo.id,demo.artist_id);
    }
  }

  function serveFile(req, res, path, root) {
    if (!existsSync(root)) return false;
    const resolvedRoot = realpathSync(resolve(root));
    const file = resolve(resolvedRoot, `.${path}`);
    if (!file.startsWith(`${resolvedRoot}${sep}`) || path.split('/').some(segment => segment.startsWith('.')) || !existsSync(file) || !statSync(file).isFile()) return false;
    // A junction/symlink inside a public directory must not expose files outside it.
    if (!realpathSync(file).startsWith(`${resolvedRoot}${sep}`)) return false;
    const size = statSync(file).size;
    const mime = MIME[extname(file)];
    if (!mime) return false;
    let start = 0;
    let end = size - 1;
    let status = 200;
    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match || (!match[1] && !match[2]) || !size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return true; }
      if (!match[1]) { const suffix = Number(match[2]); start = Math.max(0, size - suffix); if (suffix <= 0) start = size; }
      else { start = Number(match[1]); end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1; }
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= size || end < start) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return true; }
      status = 206;
    }
    const headers = { 'Content-Type': mime, 'Content-Length': Math.max(0, end - start + 1), 'Cache-Control': mime === 'audio/wav' ? 'private, no-store' : extname(file) === '.html' ? 'no-cache' : 'public, max-age=3600', 'Accept-Ranges': 'bytes' };
    if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    res.writeHead(status, headers);
    if (req.method === 'HEAD' || !size) res.end();
    else { const stream = createReadStream(file, { start, end }); stream.on('error', () => res.destroy()); stream.pipe(res); }
    return true;
  }

  async function handler(req, res) {
    const send = (status, result) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(result)); };
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    try {
      const origin = req.headers.origin;
      if (origin) {
        const local = /^(https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?|capacitor:\/\/localhost)$/.test(origin);
        if (!local && !allowedOrigins.has(origin)) fail(403, 'Requests from this origin are not allowed.');
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Range');
        res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PATCH, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Disposition, X-Content-SHA256');
      }
      if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
      let url;
      let path;
      try { url = new URL(req.url, 'http://localhost'); path = decodeURIComponent(url.pathname); } catch { fail(400, 'Invalid URL.'); }
      // Decode once and reject filesystem aliases before authorization, including Windows separators.
      if (path.includes('\\') || path.includes('//') || path.split('/').some(segment=>segment==='.'||segment==='..')) fail(404,'The requested resource was not found.');
      const method = req.method;
      const address = req.socket.remoteAddress || 'local';
      if (await moderation.handle({req,res,path,method,url,send,address})) return;
      if (await recovery.handle({req,path,method,send,address})) return;
      if (await returns.handle({req,res,path,method,send,address})) return;
      if (await collaboration.handle({req,res,path,method,url,send,address})) return;
      if (path === '/api/health' && method === 'GET') return send(200, { ok: true, app: 'aftertake' });
      if (['/api/auth/register', '/api/auth/login'].includes(path) && method === 'POST') {
        rateLimit(`auth:${address}`, 20);
        const input = await body(req);
        const addressEmail = email(input.email);
        rateLimit(`email:${addressEmail}`, 12);
        if (path.endsWith('/register')) {
          const displayName = text(input.displayName, 'Artist name', 2, 60);
          const pass = password(input.password);
          if (input.acceptTerms !== true) fail(400, 'Accept the terms and privacy notice to create your account.');
          if (db.prepare('SELECT id FROM artists WHERE email = ?').get(addressEmail)) fail(409, 'An account already uses this email address. Sign in to continue.');
          const salt = randomBytes(16).toString('hex');
          const derived = await deriveKey(pass, salt, 64);
          // A duplicate can appear while scrypt yields to another registration.
          if (db.prepare('SELECT id FROM artists WHERE email = ?').get(addressEmail)) fail(409, 'An account already uses this email address. Sign in to continue.');
          const id = randomUUID();
          const slug = normalize(displayName).replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,30) || 'artist';
          const handle = `${slug}-${randomBytes(3).toString('hex')}`;
          db.prepare('INSERT INTO artists (id,email,password_hash,password_salt,display_name,handle,avatar_color,created_at,accepted_terms,terms_accepted_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id,addressEmail,derived.toString('hex'),salt,displayName,handle,COLORS[randomBytes(1)[0] % COLORS.length],now(),TERMS_VERSION,now());
          return send(201, issueSession(db.prepare('SELECT * FROM artists WHERE id = ?').get(id)));
        }
        const user = db.prepare('SELECT * FROM artists WHERE email = ? AND is_demo = 0').get(addressEmail);
        if (!await verifyPassword(input.password, user)) fail(401, 'Incorrect email or password.');
        const currentUser = db.prepare('SELECT * FROM artists WHERE id=? AND is_demo=0').get(user.id);
        if (!currentUser || currentUser.password_hash !== user.password_hash || currentUser.password_salt !== user.password_salt) fail(401,'Incorrect email or password.');
        return send(200, issueSession(currentUser));
      }
      if (path === '/api/auth/logout' && method === 'POST') {
        authenticate(req);
        db.prepare('DELETE FROM music_sessions WHERE token_hash = ?').run(hash(req.headers.authorization.slice(7)));
        return send(200, { ok: true });
      }
      if (path === '/api/me' && ['GET','PATCH','DELETE'].includes(method)) {
        const user = authenticate(req);
        if (method === 'PATCH') {
          const input = await body(req);
          const name = input.displayName === undefined ? user.display_name : text(input.displayName,'Artist name',2,60);
          const bio = input.bio === undefined ? user.bio : text(input.bio,'Bio',0,600);
          const roles = input.roles === undefined ? JSON.parse(user.roles) : strings(input.roles,'Roles',6);
          const location = input.location === undefined ? user.location : text(input.location,'Location',0,80);
          db.prepare('UPDATE artists SET display_name=?, bio=?, roles=?, location=? WHERE id=?').run(name,bio,JSON.stringify(roles),location,user.id);
        }
        if (method === 'DELETE') {
          rateLimit(`delete:${user.id}`,5);
          const input = await body(req);
          if (!await verifyPassword(input.password,user)) fail(401,'Incorrect password.');
          const currentUser = authenticate(req);
          if (currentUser.password_hash !== user.password_hash || currentUser.password_salt !== user.password_salt) fail(401,'Your password has changed. Sign in again.');
          const files = db.prepare('SELECT audio_url FROM ideas WHERE artist_id=? UNION SELECT audio_url FROM contributions WHERE artist_id=? OR idea_id IN (SELECT id FROM ideas WHERE artist_id=?)').all(user.id,user.id,user.id).map(row => row.audio_url);
          db.prepare('DELETE FROM artists WHERE id=?').run(user.id);
          removeAudio(files);
          return send(200,{ok:true});
        }
        return send(200,{user:userView(db.prepare('SELECT * FROM artists WHERE id=?').get(user.id))});
      }
      if (path === '/api/ideas' && method === 'GET') {
        const needle = normalize(url.searchParams.get('q') || '');
        const genre = genreKey(url.searchParams.get('genre'));
        const role = roleKey(url.searchParams.get('role'));
        const ideas = db.prepare('SELECT * FROM ideas ORDER BY created_at DESC,id DESC').all().filter(row => !moderation.isIdeaRestricted(row.id) && (!needle || normalize(`${row.title} ${row.description} ${row.genre}`).includes(needle)) && (!genre || genreKey(row.genre) === genre) && (!role || JSON.parse(row.needed_roles).some(item => roleKey(item) === role))).map(ideaView);
        return send(200,{ideas});
      }
      if (path === '/api/ideas' && method === 'POST') {
        const user = authenticate(req); rateLimit(`publish:${user.id}`,10);
        return await withAudio(req, (input, staged) => {
          if (input.rightsConfirmed !== true) fail(400,'Confirm that you have the necessary rights to this recording.');
          if (!LICENSES.has(input.license)) fail(400,'Select a valid license.');
          const title = text(input.title,'Title',2,100);
          const description = text(input.description,'Description',5,2500);
          const genre = text(input.genre,'Genre',1,40);
          const key = text(input.key || '', 'Key',0,30);
          const mood = text(input.mood || '', 'Mood',0,40);
          const roles = strings(input.neededRoles || [],'Collaborators',6);
          const bpm = input.bpm === undefined || input.bpm === null || input.bpm === '' ? null : Number(input.bpm);
          if (bpm !== null && (!Number.isFinite(bpm) || bpm < 30 || bpm > 300)) fail(400,'Tempo must be between 30 and 300 BPM.');
          const audio = staged ?? prepareLegacyAudio(input.audioData);
          const id = randomUUID();
          persistAudio(audio,user.id,audioUrl => db.prepare('INSERT INTO ideas (id,artist_id,title,description,genre,bpm,musical_key,mood,needed_roles,audio_url,duration,waveform,license,rights_version,rights_confirmed_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,user.id,title,description,genre,bpm,key,mood,JSON.stringify(roles),audioUrl,audio.duration,JSON.stringify(audio.waveform),input.license,TERMS_VERSION,now(),now()));
          return send(201,{idea:ideaView(getIdea(id))});
        });
      }
      const ideaMatch = /^\/api\/ideas\/([^/]+)$/.exec(path);
      if (ideaMatch && ['GET','PATCH','DELETE'].includes(method)) {
        const idea = getIdea(ideaMatch[1]);
        if (method !== 'DELETE') moderation.requireIdeaVisible(idea);
        if (method === 'GET') return send(200,{idea:ideaView(idea),contributions:db.prepare('SELECT * FROM contributions WHERE idea_id=? ORDER BY created_at,id').all(idea.id).filter(item=>!moderation.isContributionRestricted(item)).map(contributionView),comments:db.prepare('SELECT * FROM comments WHERE idea_id=? ORDER BY created_at,id').all(idea.id).map(commentView)});
        const user = authenticate(req);
        if (idea.artist_id !== user.id) fail(403,'You can only edit your own ideas.');
        requireMutable(idea);
        if (method === 'DELETE') {
          const files = [idea.audio_url,...db.prepare('SELECT audio_url FROM contributions WHERE idea_id=?').all(idea.id).map(row=>row.audio_url)];
          db.prepare('DELETE FROM ideas WHERE id=?').run(idea.id); removeAudio(files);
          return send(200,{ok:true});
        }
        const input = await body(req);
        moderation.requireIdeaVisible(getIdea(idea.id));
        if (input.license !== undefined && input.license !== idea.license) fail(400,'You cannot change the license after publishing an idea.');
        const status = input.status ?? idea.status;
        if (!['open','in-progress','closed'].includes(status)) fail(400,'Invalid status.');
        db.prepare('UPDATE ideas SET title=?,description=?,status=? WHERE id=?').run(input.title === undefined ? idea.title : text(input.title,'Title',2,100),input.description === undefined ? idea.description : text(input.description,'Description',5,2500),status,idea.id);
        return send(200,{idea:ideaView(getIdea(idea.id))});
      }
      const contributionMatch = /^\/api\/ideas\/([^/]+)\/contributions$/.exec(path);
      if (contributionMatch && method === 'POST') {
        const user = authenticate(req); rateLimit(`contribute:${user.id}`,15);
        const idea = getIdea(contributionMatch[1]); requireMutable(idea);
        moderation.requireIdeaVisible(idea);
        if (idea.status === 'closed') fail(400,'This idea is closed to new contributions.');
        return await withAudio(req, (input, staged) => {
          moderation.requireIdeaVisible(getIdea(idea.id));
          if (getIdea(idea.id).status === 'closed') fail(400,'This idea is closed to new contributions.');
          collaboration.requireContact(idea.artist_id,user.id);
          if (input.rightsConfirmed !== true) fail(400,'Confirm your rights and accept the license for this idea before submitting your contribution.');
          const title = text(input.title,'Contribution title',2,100);
          const note = text(input.note || '', 'Note',0,2000);
          const role = text(input.role || 'Production','Role',1,40);
          const mode = input.mode || 'full';
          if (!['layer','full'].includes(mode)) fail(400,'Choose a layer or a full mix.');
          const audio = staged ?? prepareLegacyAudio(input.audioData);
          const offsetMs = input.offsetMs === undefined ? 0 : input.offsetMs;
          const minimumOffset = -(audio.duration - 0.1) * 1000;
          if (mode === 'full' && offsetMs !== 0) fail(400,'Full mixes must start at zero. Use a layer to adjust timing.');
          if (!Number.isInteger(offsetMs) || Math.abs(offsetMs) > MAX_AUDIO_SECONDS * 1000 || offsetMs < minimumOffset || offsetMs > idea.duration * 1000) fail(400,'Keep at least 0.1 seconds of your layer and start it no later than the end of the original idea.');
          const id = randomUUID();
          persistAudio(audio,user.id,audioUrl => db.prepare('INSERT INTO contributions (id,idea_id,artist_id,title,note,role,mode,offset_ms,audio_url,duration,waveform,license,rights_version,rights_confirmed_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,idea.id,user.id,title,note,role,mode,offsetMs,audioUrl,audio.duration,JSON.stringify(audio.waveform),idea.license,TERMS_VERSION,now(),now()));
          return send(201,{contribution:contributionView(db.prepare('SELECT * FROM contributions WHERE id=?').get(id))});
        });
      }
      const contributionDeleteMatch = /^\/api\/ideas\/([^/]+)\/contributions\/([^/]+)$/.exec(path);
      if (contributionDeleteMatch && method === 'DELETE') {
        const user = authenticate(req);
        const contribution = db.prepare('SELECT * FROM contributions WHERE id=? AND idea_id=?').get(contributionDeleteMatch[2],contributionDeleteMatch[1]);
        if (!contribution) fail(404,'This contribution is no longer available.');
        if (contribution.artist_id !== user.id) fail(403,'You can only delete your own contributions.');
        db.prepare('DELETE FROM contributions WHERE id=?').run(contribution.id);
        removeAudio([contribution.audio_url]);
        return send(200,{ok:true});
      }
      const commentsMatch = /^\/api\/ideas\/([^/]+)\/comments$/.exec(path);
      if (commentsMatch && method === 'POST') {
        const user = authenticate(req); rateLimit(`comment:${user.id}`,30);
        const idea = getIdea(commentsMatch[1]); requireMutable(idea);
        const input = await body(req);
        moderation.requireIdeaVisible(getIdea(idea.id));
        collaboration.requireContact(idea.artist_id,user.id);
        const id = randomUUID();
        db.prepare('INSERT INTO comments (id,idea_id,artist_id,text,created_at) VALUES (?,?,?,?,?)').run(id,idea.id,user.id,text(input.text,'Message',1,2000),now());
        return send(201,{comment:commentView(db.prepare('SELECT * FROM comments WHERE id=?').get(id))});
      }
      const engagementMatch = /^\/api\/ideas\/([^/]+)\/(save|like)$/.exec(path);
      if (engagementMatch && method === 'PUT') {
        const user = authenticate(req); const idea = getIdea(engagementMatch[1]); const input = await body(req);
        moderation.requireIdeaVisible(getIdea(idea.id));
        const isSave = engagementMatch[2] === 'save';
        const enabled = input[isSave ? 'saved' : 'liked'];
        if (typeof enabled !== 'boolean') fail(400,'Choose a valid option.');
        const table = isSave ? 'music_saves' : 'music_likes';
        db.prepare(enabled ? `INSERT OR IGNORE INTO ${table} (artist_id,idea_id) VALUES (?,?)` : `DELETE FROM ${table} WHERE artist_id=? AND idea_id=?`).run(user.id,idea.id);
        return send(200,isSave ? {savedIds:savedIds(user.id)} : {likedIds:likedIds(user.id),likeCount:ideaView(idea).likeCount});
      }
      if (path === '/api/reports' && method === 'POST') {
        const user = authenticate(req); rateLimit(`report:${user.id}`,8);
        const input = await body(req); const idea = getIdea(text(input.ideaId,'Idea',1,100));
        const reason = text(input.reason,'Reason',3,100);
        const details = text(input.details || '', 'Details',0,3000);
        const id = randomUUID();
        db.prepare('INSERT INTO music_reports (id,idea_id,reporter_id,reason,details,created_at) VALUES (?,?,?,?,?,?)').run(id,idea.id,user.id,reason,details,now());
        return send(201,{id,status:'received'});
      }
      if (path.startsWith('/api/')) fail(404,'The requested resource was not found.');
      if (['GET','HEAD'].includes(method)) {
        if (extname(path).toLowerCase() === '.wav') {
          if (!/^\/uploads\/audio\/[a-f0-9-]+\.wav$/.test(path) && !/^\/audio\/demos\/[a-z]+\.wav$/.test(path)) fail(404,'This recording is unavailable.');
          moderation.requireAudioVisible(path);
        }
        if (path.startsWith('/uploads/')) {
          if (/^\/uploads\/audio\/[a-f0-9-]+\.wav$/.test(path) && serveFile(req,res,path.slice('/uploads/audio'.length),audioDir)) return;
          fail(404,'This recording is no longer available.');
        }
        if (serveFile(req,res,path === '/' ? '/index.html' : path,distDir)) return;
        // Development can run before the first build; demo audio still passes moderation.
        if (/^\/audio\/demos\/[a-z]+\.wav$/.test(path) && serveFile(req,res,path,resolve(distDir,'..','public'))) return;
        if (!extname(path) && serveFile(req,res,'/index.html',distDir)) return;
      }
      fail(404,'Page not found.');
    } catch (error) {
      if (res.headersSent) { res.end(); return; }
      if (!req.complete) req.resume();
      if (!(error instanceof ApiError)) console.error('Aftertake request failed:', error.message);
      send(error instanceof ApiError ? error.status : 500,{error:error instanceof ApiError ? error.message : 'Something went wrong. Try again.'});
    }
  }
  let closed = false;
  return {handler,flushRecovery:()=>recovery.flush(),flushModeration:()=>moderation.flush(),close:()=>{
    if (closed) return;
    closed = true;
    recovery.close(); moderation.close?.(); mailer.close?.(); db.close();
  }};
}
export function createServer(options) {
  const app = createApp(options);
  const server = createHttpServer(app.handler);
  server.on('close',app.close);
  return server;
}
