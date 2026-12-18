import { createHash, randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';

const deriveKey = promisify(scrypt);
const hash = value => createHash('sha256').update(value).digest('hex');
const LIFETIME_MS = 30 * 60 * 1000;
const INVALID_LINK = 'This password reset link is invalid or has expired. Request a new one.';
const REQUEST_MESSAGE = 'If an account exists for this email address, you’ll receive password reset instructions.';
const RESET_MESSAGE = 'Your password has been changed. Sign in again on your devices.';

export function initializeRecovery(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS music_password_resets (
      token_hash TEXT PRIMARY KEY, artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT,
      delivery_status TEXT NOT NULL CHECK(delivery_status IN ('pending','sent','failed'))
    );
    CREATE INDEX IF NOT EXISTS music_password_resets_artist ON music_password_resets(artist_id);
    CREATE INDEX IF NOT EXISTS music_password_resets_expiry ON music_password_resets(expires_at);
    CREATE TABLE IF NOT EXISTS music_recovery_limits (
      key_hash TEXT PRIMARY KEY, window_start INTEGER NOT NULL, hits INTEGER NOT NULL
    );
  `);
}

/** Token and session writes are synchronous transactions; delivery happens after the response. */
export function createRecovery({ db, clock = () => new Date(), body, email, password, fail, mailer, log = entry => console.warn(entry) }) {
  const pending = new Set();
  let closed = false;
  const status = () => ({ available: !!mailer.enabled, delivery: mailer.mode, tokenLifetimeMinutes: LIFETIME_MS / 60000 });
  // Persist hashed IP/email counters so a restart does not reset the abuse budget.
  const rateLimit = (key, limit) => {
    const now = clock().getTime();
    const cutoff = now - LIFETIME_MS;
    db.prepare('DELETE FROM music_recovery_limits WHERE window_start <= ?').run(cutoff);
    const keyHash = hash(key);
    const current = db.prepare('SELECT hits FROM music_recovery_limits WHERE key_hash=?').get(keyHash);
    if (current && current.hits >= limit) fail(429, 'Too many attempts. Try again in 30 minutes.');
    db.prepare('INSERT INTO music_recovery_limits(key_hash,window_start,hits) VALUES(?,?,1) ON CONFLICT(key_hash) DO UPDATE SET hits=hits+1').run(keyHash, now);
  };
  const reportFailure = code => { try { log({ event: code }); } catch { /* Logging cannot affect authentication. */ } };
  const schedule = task => {
    if (closed) return;
    let job;
    job = new Promise(resolve => setImmediate(resolve)).then(() => { if (!closed) return task(); }).catch(() => reportFailure('recovery_job_failed')).finally(() => pending.delete(job));
    pending.add(job);
  };
  const deliverReset = async address => {
    const user = db.prepare('SELECT id,email FROM artists WHERE email=? AND is_demo=0').get(address);
    if (!user || closed) return;
    const token = randomBytes(32).toString('base64url');
    const tokenHash = hash(token);
    const now = clock();
    const expires = new Date(now.getTime() + LIFETIME_MS).toISOString();
    db.prepare('DELETE FROM music_password_resets WHERE expires_at <= ?').run(now.toISOString());
    db.prepare("INSERT INTO music_password_resets(token_hash,artist_id,created_at,expires_at,delivery_status) VALUES(?,?,?,?,'pending')").run(tokenHash, user.id, now.toISOString(), expires);
    try {
      await mailer.send({
        to: user.email, subject: 'Reset your Aftertake password',
        text: `You requested a password reset for your Aftertake account.\n\nOpen this link within 30 minutes to choose a new password.\n${mailer.publicAppUrl}#reset-password=${token}\n\nThis link works only once. Keep it private. If you did not request a reset, ignore this email. Your password has not changed.\n\nAftertake`,
      });
      if (!closed) db.prepare("UPDATE music_password_resets SET delivery_status='sent' WHERE token_hash=? AND delivery_status='pending'").run(tokenHash);
    } catch {
      if (!closed) db.prepare("UPDATE music_password_resets SET delivery_status='failed' WHERE token_hash=?").run(tokenHash);
      reportFailure('recovery_delivery_failed');
    }
  };
  return {
    status,
    async flush() { while (pending.size) await Promise.all([...pending]); },
    close() { closed = true; },
    async handle({ req, path, method, send, address: requestAddress }) {
      if (path === '/api/auth/recovery-status' && method === 'GET') { send(200, status()); return true; }
      if (path === '/api/auth/forgot-password' && method === 'POST') {
        rateLimit(`request-ip:${requestAddress}`, 10);
        const input = await body(req);
        const target = email(input.email);
        if (!mailer.enabled) fail(503, 'Password reset emails are not configured on this server.');
        rateLimit(`request-email:${target}`, 3);
        if (closed || pending.size >= 32) fail(503, 'Password reset is temporarily unavailable. Try again later.');
        // No account lookup, token generation or SMTP work before this identical response.
        send(202, { ok: true, message: REQUEST_MESSAGE });
        schedule(() => deliverReset(target));
        return true;
      }
      if (path === '/api/auth/reset-password' && method === 'POST') {
        rateLimit(`reset-ip:${requestAddress}`, 20);
        const input = await body(req);
        const newPassword = password(input.password);
        if (typeof input.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(input.token)) fail(400, INVALID_LINK);
        const tokenHash = hash(input.token);
        const findToken = () => db.prepare("SELECT artist_id FROM music_password_resets WHERE token_hash=? AND used_at IS NULL AND delivery_status='sent' AND expires_at>?").get(tokenHash, clock().toISOString());
        if (!findToken()) fail(400, INVALID_LINK);
        const salt = randomBytes(16).toString('hex');
        const passwordHash = (await deriveKey(newPassword, salt, 64)).toString('hex');
        if (closed) fail(503, 'Password reset is temporarily unavailable. Try again later.');
        let user;
        // Re-read after scrypt: another reset or an account deletion can win during the await.
        db.exec('BEGIN IMMEDIATE');
        try {
          const reset = findToken();
          if (!reset) fail(400, INVALID_LINK);
          user = db.prepare('SELECT id,email FROM artists WHERE id=? AND is_demo=0').get(reset.artist_id);
          if (!user) fail(400, INVALID_LINK);
          db.prepare('UPDATE artists SET password_hash=?,password_salt=? WHERE id=?').run(passwordHash, salt, user.id);
          db.prepare('DELETE FROM music_sessions WHERE artist_id=?').run(user.id);
          db.prepare('DELETE FROM music_password_resets WHERE artist_id=? AND token_hash<>?').run(user.id, tokenHash);
          db.prepare('UPDATE music_password_resets SET used_at=? WHERE token_hash=?').run(clock().toISOString(), tokenHash);
          db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
        send(200, { ok: true, message: RESET_MESSAGE });
        if (mailer.enabled && pending.size < 32) schedule(async () => {
          try { await mailer.send({ to: user.email, subject: 'Your Aftertake password has changed', text: 'Your Aftertake password has changed. We signed you out of all previous sessions.\n\nIf you did not make this change, open Aftertake and select “Forgot your password?” to request a new reset link immediately.\n\nAftertake' }); }
          catch { reportFailure('recovery_notice_failed'); }
        });
        return true;
      }
      return false;
    },
  };
}
