import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash, scryptSync, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/music-app.mjs';
import { createMailer } from '../server/music-mail.mjs';
import { createRecovery, initializeRecovery } from '../server/music-recovery.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const originalPassword = 'original-password-123';
const newPassword = 'replacement-password-456';
const fail = (status, message) => { const error = new Error(message); error.status = status; throw error; };
const validateEmail = value => {
  if (typeof value !== 'string' || value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) fail(400, 'Introdu o adresă de e-mail validă.');
  return value.trim().toLowerCase();
};
const validatePassword = value => {
  if (typeof value !== 'string' || value.length < 10 || value.length > 128) fail(400, 'Parola trebuie să aibă între 10 și 128 de caractere.');
  return value;
};

function fixture(t, options = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE artists(id TEXT PRIMARY KEY,email TEXT UNIQUE,is_demo INTEGER NOT NULL DEFAULT 0,password_hash TEXT,password_salt TEXT);
    CREATE TABLE music_sessions(token_hash TEXT PRIMARY KEY,artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,expires_at TEXT NOT NULL);`);
  initializeRecovery(db);
  db.prepare('INSERT INTO artists(id,email,password_hash,password_salt) VALUES(?,?,?,?)').run('artist-1', 'artist@example.test', scryptSync(originalPassword, 'original-salt', 64).toString('hex'), 'original-salt');
  db.prepare('INSERT INTO artists(id,email,is_demo) VALUES(?,?,1)').run('demo-1', 'demo@example.test');
  db.prepare('INSERT INTO music_sessions VALUES(?,?,?)').run('session-1', 'artist-1', '2027-01-01T00:00:00.000Z');
  db.prepare('INSERT INTO music_sessions VALUES(?,?,?)').run('session-2', 'artist-1', '2027-01-01T00:00:00.000Z');
  let time = new Date('2026-11-23T12:00:00.000Z');
  const deliveries = [];
  const logs = [];
  const mailer = { enabled: options.enabled ?? true, mode: options.enabled === false ? 'disabled' : 'file', publicAppUrl: 'https://trusted.example/aftertake/', send: async message => { deliveries.push(message); return options.send ? options.send(message) : { accepted: true }; } };
  const dependencies = { db, mailer, clock: () => new Date(time), body: async req => req.input, email: validateEmail, password: validatePassword, fail, log: event => logs.push(event) };
  const recovery = createRecovery(dependencies);
  t.after(async () => { await recovery.flush(); recovery.close(); db.close(); });
  const call = async (path, input = {}, address = '127.0.0.1', method = 'POST') => {
    let response;
    try {
      const handled = await recovery.handle({ req: { input, headers: { host: 'attacker.invalid' } }, path, method, address, send: (status, data) => { response = { status, data }; } });
      return response || { handled };
    } catch (error) { if (!error.status) throw error; return { status: error.status, data: { error: error.message } }; }
  };
  const request = (email = 'artist@example.test', address) => call('/api/auth/forgot-password', { email }, address);
  const reset = (token, password = newPassword, address) => call('/api/auth/reset-password', { token, password }, address);
  const token = (index = 0) => deliveries.filter(message => message.subject === 'Reset your Aftertake password')[index]?.text.match(/#reset-password=([A-Za-z0-9_-]{43})/)?.[1];
  const passwordMatches = value => { const user = db.prepare('SELECT password_hash,password_salt FROM artists WHERE id=?').get('artist-1'); return timingSafeEqual(scryptSync(value, user.password_salt, 64), Buffer.from(user.password_hash, 'hex')); };
  return { db, recovery, dependencies, deliveries, logs, call, request, reset, token, passwordMatches, advance: ms => { time = new Date(time.getTime() + ms); } };
}

test('forgot-password replies identically before account lookup or delivery for known, unknown and demo users', async t => {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  t.after(() => release());
  const f = fixture(t, { send: () => wait });
  const known = await f.request();
  const unknown = await f.request('unknown@example.test');
  const demo = await f.request('demo@example.test');
  assert.equal(known.status, 202);
  assert.deepEqual(known, unknown);
  assert.deepEqual(known, demo);
  assert.match(known.data.message, /password reset instructions/);
  assert.equal(f.deliveries.length, 0);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM music_password_resets').get().n, 0);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.deliveries.length, 1);
  release();
  await f.recovery.flush();
  assert.equal(f.db.prepare("SELECT count(*) AS n FROM music_password_resets WHERE delivery_status='sent'").get().n, 1);
  assert.ok(!JSON.stringify(known).includes(f.token()));
});

test('only token hashes are stored; links use the configured origin and fragment, expire after 30 minutes', async t => {
  const f = fixture(t);
  await f.request(' ARTIST@EXAMPLE.TEST ');
  await f.recovery.flush();
  const token = f.token();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.match(f.deliveries[0].text, /within 30 minutes/);
  assert.equal(Buffer.from(token, 'base64url').length, 32);
  const row = f.db.prepare('SELECT * FROM music_password_resets').get();
  assert.equal(row.token_hash, hash(token));
  assert.equal(row.expires_at, '2026-11-23T12:30:00.000Z');
  assert.equal(row.used_at, null);
  assert.ok(f.deliveries[0].text.includes(`https://trusted.example/aftertake/#reset-password=${token}`));
  assert.ok(!f.deliveries[0].text.includes('attacker.invalid'));
  assert.ok(!JSON.stringify(row).includes(token));
  assert.ok(f.passwordMatches(originalPassword));
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM music_sessions').get().n, 2);
});

test('successful reset changes the password, invalidates every session and other link, and never logs in automatically', async t => {
  const f = fixture(t);
  await f.request();
  await f.recovery.flush();
  await f.request();
  await f.recovery.flush();
  const result = await f.reset(f.token());
  assert.equal(result.status, 200);
  assert.deepEqual(Object.keys(result.data).sort(), ['message', 'ok']);
  assert.ok(f.passwordMatches(newPassword));
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM music_sessions').get().n, 0);
  assert.equal((await f.reset(f.token())).status, 400);
  assert.equal((await f.reset(f.token(1))).status, 400);
  const remaining = f.db.prepare('SELECT * FROM music_password_resets').all();
  assert.equal(remaining.length, 1);
  assert.ok(remaining[0].used_at);
  await f.recovery.flush();
  const notices = f.deliveries.filter(message => message.subject === 'Your Aftertake password has changed');
  assert.equal(notices.length, 1);
  assert.ok(!notices[0].text.includes(f.token()));
});

test('concurrent requests can consume a token only once after asynchronous password hashing', async t => {
  const f = fixture(t);
  await f.request(); await f.recovery.flush();
  const results = await Promise.all([f.reset(f.token(), 'winning-password-first'), f.reset(f.token(), 'winning-password-second')]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 400]);
  assert.ok(f.passwordMatches(results[0].status === 200 ? 'winning-password-first' : 'winning-password-second'));
});

test('expired, malformed and deleted-account links cannot change credentials', async t => {
  const f = fixture(t);
  await f.request(); await f.recovery.flush();
  assert.equal((await f.reset('short')).status, 400);
  assert.equal((await f.reset(f.token(), 'short')).status, 400);
  assert.equal((await f.reset(f.token(), 'x'.repeat(129))).status, 400);
  f.advance(30 * 60 * 1000);
  assert.equal((await f.reset(f.token())).status, 400);
  assert.ok(f.passwordMatches(originalPassword));
  await f.request(); await f.recovery.flush();
  const validBeforeDeletion = f.token(1);
  f.db.prepare('DELETE FROM artists WHERE id=?').run('artist-1');
  assert.equal((await f.reset(validBeforeDeletion)).status, 400);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM music_password_resets').get().n, 0);
});

test('an expiry reached during hashing is rechecked before committing a reset', async t => {
  const f = fixture(t);
  await f.request(); await f.recovery.flush();
  f.advance(30 * 60 * 1000 - 1);
  const result = f.reset(f.token());
  await new Promise(resolve => setImmediate(resolve));
  f.advance(2);
  assert.equal((await result).status, 400);
  assert.ok(f.passwordMatches(originalPassword));
});

test('failed delivery preserves the generic response and makes the undelivered token unusable with redacted diagnostics', async t => {
  const f = fixture(t, { send: () => { throw new Error('artist@example.test SECRET SMTP_PASSWORD'); } });
  const known = await f.request();
  const unknown = await f.request('unknown@example.test');
  assert.deepEqual(known, unknown);
  await f.recovery.flush();
  assert.equal((await f.reset(f.token())).status, 400);
  assert.deepEqual(f.logs, [{ event: 'recovery_delivery_failed' }]);
  assert.equal(f.db.prepare('SELECT delivery_status FROM music_password_resets').get().delivery_status, 'failed');
  assert.ok(f.passwordMatches(originalPassword));
});

test('disabled email is honestly unavailable for all accounts, with a non-secret capability endpoint', async t => {
  const f = fixture(t, { enabled: false });
  assert.deepEqual(await f.request(), await f.request('unknown@example.test'));
  assert.equal((await f.request()).status, 503);
  assert.deepEqual(await f.call('/api/auth/recovery-status', {}, '127.0.0.1', 'GET'), { status: 200, data: { available: false, delivery: 'disabled', tokenLifetimeMinutes: 30 } });
  await f.recovery.flush();
  assert.equal(f.deliveries.length, 0);
});

test('per-email limits apply equally to nonexistent accounts and persist across recovery service recreation', async t => {
  const f = fixture(t);
  for (let i = 0; i < 3; i++) assert.equal((await f.request('unknown@example.test', `test-ip-${i}`)).status, 202);
  assert.equal((await f.request('unknown@example.test', 'another-ip')).status, 429);
  const recreated = createRecovery(f.dependencies);
  await assert.rejects(recreated.handle({ req: { input: { email: 'unknown@example.test' } }, path: '/api/auth/forgot-password', method: 'POST', address: 'fresh-ip', send: () => assert.fail('Limited request must not succeed') }), error => error.status === 429);
  recreated.close();
  const rows = f.db.prepare('SELECT key_hash FROM music_recovery_limits').all();
  assert.ok(rows.every(row => /^[a-f\d]{64}$/.test(row.key_hash)));
  f.advance(30 * 60 * 1000);
  assert.equal((await f.request('unknown@example.test')).status, 202);
});

test('per-IP abuse protection limits requests across different emails before delivery', async t => {
  const f = fixture(t);
  for (let i = 0; i < 10; i++) assert.equal((await f.request(`unknown-${i}@example.test`)).status, 202);
  assert.equal((await f.request('another@example.test')).status, 429);
  for (let i = 0; i < 20; i++) assert.equal((await f.reset('bad-token')).status, 400);
  assert.equal((await f.reset('bad-token')).status, 429);
});

test('close cancels queued work before touching the database or transport', async t => {
  const f = fixture(t);
  await f.request();
  f.recovery.close();
  await f.recovery.flush();
  assert.equal(f.deliveries.length, 0);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM music_password_resets').get().n, 0);
});

async function httpFixture(t, fileMail = true) {
  const directory = mkdtempSync(join(tmpdir(), 'aftertake-recovery-http-'));
  const dataDir = join(directory, 'data');
  const distDir = join(directory, 'dist');
  mkdirSync(distDir);
  writeFileSync(join(distDir, 'index.html'), '<!doctype html><title>Synthetic recovery test</title>');
  const mailer = createMailer({ dataDir, distDir, env: fileMail ? { MAIL_MODE: 'file', PUBLIC_APP_URL: 'http://127.0.0.1:5173' } : {} });
  const app = createApp({ dataDir, distDir, seedDemo: false, mailer });
  const server = createServer(app.handler);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await app.flushRecovery();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    app.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const request = async (path, payload, token, method = payload ? 'POST' : 'GET') => {
    const response = await fetch(origin + path, { method, headers: { ...(payload ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(payload ? { body: JSON.stringify(payload) } : {}) });
    return { status: response.status, data: response.headers.get('content-type')?.includes('application/json') ? await response.json() : await response.text(), headers: response.headers };
  };
  const register = async () => {
    const response = await request('/api/auth/register', { email: 'http-artist@example.test', displayName: 'Synthetic Artist', password: originalPassword, acceptTerms: true });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    return response.data;
  };
  return { app, request, register, dataDir, messages: () => readdirSync(join(dataDir, 'mail-outbox')).map(name => ({ name, ...JSON.parse(readFileSync(join(dataDir, 'mail-outbox', name), 'utf8')) })) };
}

test('HTTP recovery integration revokes both sessions, rejects the old password and permits a fresh login', async t => {
  const f = await httpFixture(t);
  const account = await f.register();
  const secondSession = await f.request('/api/auth/login', { email: account.user.email, password: originalPassword });
  assert.equal(secondSession.status, 200);
  const status = await f.request('/api/auth/recovery-status');
  assert.deepEqual(status.data, { available: true, delivery: 'file', tokenLifetimeMinutes: 30 });
  const known = await f.request('/api/auth/forgot-password', { email: account.user.email });
  const unknown = await f.request('/api/auth/forgot-password', { email: 'unknown@example.test' });
  assert.equal(known.status, 202);
  assert.deepEqual(known.data, unknown.data);
  assert.equal(known.headers.get('cache-control'), 'no-store');
  await f.app.flushRecovery();
  const [mail] = f.messages();
  const token = mail.text.match(/#reset-password=([A-Za-z0-9_-]{43})/)[1];
  const result = await f.request('/api/auth/reset-password', { token, password: newPassword });
  assert.equal(result.status, 200);
  assert.ok(!('token' in result.data));
  for (const previousToken of [account.token, secondSession.data.token]) assert.equal((await f.request('/api/me', undefined, previousToken)).status, 401);
  assert.equal((await f.request('/api/auth/login', { email: account.user.email, password: originalPassword })).status, 401);
  assert.equal((await f.request('/api/auth/login', { email: account.user.email, password: newPassword })).status, 200);
  assert.equal((await f.request('/api/auth/reset-password', { token, password: 'another-password-789' })).status, 400);
  for (const path of [`/mail-outbox/${mail.name}`, `/data/mail-outbox/${mail.name}`, `/uploads/mail-outbox/${mail.name}`, '/api/mail-outbox']) {
    const response = await f.request(path);
    assert.equal(response.status, 404);
    assert.ok(!JSON.stringify(response.data).includes(token));
  }
});

test('HTTP recovery capability and requests honestly report an unconfigured mail server', async t => {
  const f = await httpFixture(t, false);
  const account = await f.register();
  const status = await f.request('/api/auth/recovery-status');
  assert.deepEqual(status.data, { available: false, delivery: 'disabled', tokenLifetimeMinutes: 30 });
  const known = await f.request('/api/auth/forgot-password', { email: account.user.email });
  const unknown = await f.request('/api/auth/forgot-password', { email: 'unknown@example.test' });
  assert.equal(known.status, 503);
  assert.deepEqual(known.data, unknown.data);
});

// Signal exactly when authentication has read its credential snapshot. This avoids
// sleeps or CPU-speed assumptions while allowing an independent reset to commit
// during the real asynchronous scrypt check. No production test hooks are needed.
function afterCredentialSnapshot(t, sql) {
  const original = DatabaseSync.prototype.prepare;
  let signal;
  const read = new Promise(resolve => { signal = resolve; });
  DatabaseSync.prototype.prepare = function (query) {
    const statement = original.call(this, query);
    if (query === sql) {
      const get = statement.get.bind(statement);
      statement.get = (...args) => { const row = get(...args); signal(); return row; };
    }
    return statement;
  };
  t.after(() => { DatabaseSync.prototype.prepare = original; });
  return read;
}

function commitIndependentPasswordReset(dataDir, artistId) {
  const db = new DatabaseSync(join(dataDir, 'music.sqlite'));
  const salt = 'synthetic-racing-reset-salt';
  const derived = scryptSync(newPassword, salt, 64).toString('hex');
  try {
    db.exec('BEGIN IMMEDIATE');
    db.prepare('UPDATE artists SET password_hash=?,password_salt=? WHERE id=?').run(derived, salt, artistId);
    db.prepare('DELETE FROM music_sessions WHERE artist_id=?').run(artistId);
    db.exec('COMMIT');
  } finally { db.close(); }
}

test('HTTP login cannot create a session from a stale password snapshot after a concurrent reset', async t => {
  const f = await httpFixture(t);
  const account = await f.register();
  const snapshot = afterCredentialSnapshot(t, 'SELECT * FROM artists WHERE email = ? AND is_demo = 0');
  const login = f.request('/api/auth/login', { email: account.user.email, password: originalPassword });
  await snapshot;
  commitIndependentPasswordReset(f.dataDir, account.user.id);
  assert.equal((await login).status, 401);
  assert.equal((await f.request('/api/auth/login', { email: account.user.email, password: newPassword })).status, 200);
});

test('HTTP account deletion rechecks the session after a reset occurs during password verification', async t => {
  const f = await httpFixture(t);
  const account = await f.register();
  const snapshot = afterCredentialSnapshot(t, 'SELECT * FROM artists WHERE id = ? AND is_demo = 0');
  const deletion = f.request('/api/me', { password: originalPassword }, account.token, 'DELETE');
  await snapshot;
  commitIndependentPasswordReset(f.dataDir, account.user.id);
  assert.equal((await deletion).status, 401);
  assert.equal((await f.request('/api/auth/login', { email: account.user.email, password: newPassword })).status, 200);
});
