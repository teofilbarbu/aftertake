import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { createMailer } from '../server/music-mail.mjs';

const smtpEnv = { NODE_ENV: 'production', MAIL_MODE: 'smtp', PUBLIC_APP_URL: 'https://aftertake.example', MAIL_FROM: 'hello@aftertake.example', SMTP_HOST: 'smtp.example.test', SMTP_PORT: '587', SMTP_USER: 'user', SMTP_PASS: 'private-test-password' };
const message = { to: 'artist@example.test', subject: 'Aftertake test', text: 'A synthetic test message.' };

test('mail is explicitly unavailable by default, with no transport or network activity', async () => {
  const mailer = createMailer({ env: {}, transportFactory: () => { throw new Error('Unexpected transport'); } });
  assert.equal(mailer.enabled, false);
  assert.equal(mailer.mode, 'disabled');
  assert.equal(mailer.publicAppUrl, null);
  await assert.rejects(mailer.send(message), /disabled/);
});

test('SMTP enforces certificate verification, STARTTLS and bounded timeouts without connecting during setup', async () => {
  let options;
  let sent;
  let closed = false;
  const mailer = createMailer({ env: smtpEnv, transportFactory: value => { options = value; return { sendMail: async mail => { sent = mail; return { accepted: [message.to] }; }, close: () => { closed = true; } }; } });
  assert.equal(sent, undefined);
  assert.equal(options.secure, false);
  assert.equal(options.requireTLS, true);
  assert.equal(options.ignoreTLS, false);
  assert.deepEqual(options.tls, { rejectUnauthorized: true, minVersion: 'TLSv1.2' });
  assert.equal(options.connectionTimeout, 10000);
  assert.equal(options.socketTimeout, 20000);
  assert.equal(options.logger, false);
  assert.equal(options.debug, false);
  assert.equal(options.disableFileAccess, true);
  assert.equal(options.disableUrlAccess, true);
  assert.equal(mailer.publicAppUrl, 'https://aftertake.example/');
  const result = await mailer.send(message);
  assert.deepEqual(sent.from, { name: 'Aftertake', address: smtpEnv.MAIL_FROM });
  assert.deepEqual(sent.to, { address: message.to });
  assert.equal(result.accepted, true);
  assert.equal(result.delivery, 'smtp');
  mailer.close();
  assert.equal(closed, true);
  await assert.rejects(mailer.send(message), /closed/);
});

test('port 465 selects immediate TLS, without plaintext fallback', () => {
  let config;
  createMailer({ env: { ...smtpEnv, SMTP_PORT: '465' }, transportFactory: value => { config = value; return {}; } });
  assert.equal(config.secure, true);
  assert.equal(config.requireTLS, false);
  assert.equal(config.ignoreTLS, false);
  assert.equal(config.tls.rejectUnauthorized, true);
});

test('configuration rejects unsafe reset origins and malformed SMTP options without echoing secrets', () => {
  const invalid = [
    { PUBLIC_APP_URL: 'http://aftertake.example' },
    { PUBLIC_APP_URL: 'https://user:secret@aftertake.example' },
    { PUBLIC_APP_URL: 'https://aftertake.example/?token=secret' },
    { PUBLIC_APP_URL: 'https://aftertake.example/#secret' },
    { PUBLIC_APP_URL: 'javascript:alert(1)' },
    { SMTP_HOST: 'smtp.test\nsecret' }, { SMTP_PORT: '70000' }, { SMTP_SECURE: 'no' },
    { SMTP_USER: '', SMTP_PASS: 'secret' }, { MAIL_FROM: 'from@example.test\r\nBcc: victim@example.test' },
  ];
  for (const overrides of invalid) assert.throws(() => createMailer({ env: { ...smtpEnv, ...overrides }, transportFactory: () => ({}) }), error => /Mail configuration:/.test(error.message) && !error.message.includes('secret'));
  assert.throws(() => createMailer({ env: { MAIL_MODE: 'unexpected' } }), /MAIL_MODE/);
});

test('SMTP errors and recipient rejection do not expose provider details', async () => {
  for (const sendMail of [async () => { throw new Error('artist@example.test token=SECRET password=PRIVATE'); }, async () => ({ accepted: [], rejected: [message.to] })]) {
    const mailer = createMailer({ env: smtpEnv, transportFactory: () => ({ sendMail }) });
    await assert.rejects(mailer.send(message), error => error.message === 'Mail delivery failed.');
  }
});

test('the real SMTP transport refuses a loopback server without STARTTLS before sending credentials or mail', async t => {
  const commands = [];
  const sockets = new Set();
  const server = createServer(socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.write('220 localhost synthetic SMTP test\r\n');
    let buffer = '';
    socket.on('data', bytes => {
      buffer += bytes.toString('utf8');
      let end;
      while ((end = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        commands.push(line.split(' ')[0].toUpperCase());
        if (/^EHLO /i.test(line)) socket.write('250-localhost\r\n250 AUTH PLAIN LOGIN\r\n');
        else if (/^STARTTLS$/i.test(line)) socket.write('454 4.7.0 TLS unavailable in this synthetic test\r\n');
        else socket.write('500 Unexpected command\r\n');
      }
    });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(async () => { for (const socket of sockets) socket.destroy(); await new Promise(resolve => server.close(resolve)); });
  const mailer = createMailer({ env: { ...smtpEnv, SMTP_HOST: '127.0.0.1', SMTP_PORT: String(server.address().port), SMTP_SECURE: 'false' } });
  t.after(() => mailer.close());
  await assert.rejects(mailer.send(message), error => error.message === 'Mail delivery failed.');
  assert.ok(commands.includes('EHLO'));
  assert.ok(commands.includes('STARTTLS'));
  assert.ok(!commands.some(command => ['AUTH', 'MAIL', 'RCPT', 'DATA'].includes(command)));
});

test('SMTP message validation prevents header injection before calling transport', async () => {
  const mailer = createMailer({ env: smtpEnv, transportFactory: () => ({ sendMail: () => { throw new Error('Must not send'); } }) });
  await assert.rejects(mailer.send({ ...message, to: 'a@example.test\r\nBcc: b@example.test' }), /Invalid mail message/);
  await assert.rejects(mailer.send({ ...message, to: 'another,artist@example.test' }), /Invalid mail message/);
  await assert.rejects(mailer.send({ ...message, subject: 'Hello\nBcc: b@example.test' }), /Invalid mail message/);
});

test('explicit file mode captures mail only in a private data outbox', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'aftertake-mail-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const dataDir = join(directory, 'data');
  const distDir = join(directory, 'dist');
  mkdirSync(distDir);
  const mailer = createMailer({ dataDir, distDir, env: { MAIL_MODE: 'file', PUBLIC_APP_URL: 'http://127.0.0.1:5173' }, transportFactory: () => { throw new Error('No SMTP in file mode'); } });
  const result = await mailer.send(message);
  assert.equal(result.delivery, 'file');
  assert.equal(mailer.mode, 'file');
  const names = readdirSync(join(dataDir, 'mail-outbox'));
  assert.equal(names.length, 1);
  const captured = JSON.parse(readFileSync(join(dataDir, 'mail-outbox', names[0]), 'utf8'));
  assert.equal(captured.to, message.to);
  assert.equal(captured.text, message.text);
  assert.equal(captured.delivery, 'file');
  assert.deepEqual(readdirSync(distDir), []);
});

test('file mode is forbidden in production and under the public static directory', t => {
  const directory = mkdtempSync(join(tmpdir(), 'aftertake-mail-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  assert.throws(() => createMailer({ env: { NODE_ENV: 'production', MAIL_MODE: 'file', PUBLIC_APP_URL: 'https://aftertake.example' } }), /forbidden in production/);
  assert.throws(() => createMailer({ dataDir: join(directory, 'dist', 'data'), distDir: join(directory, 'dist'), env: { MAIL_MODE: 'file', PUBLIC_APP_URL: 'http://localhost:5173' } }), /outside the static directory/);
  assert.throws(() => createMailer({ dataDir: join(directory, 'data'), distDir: join(directory, 'dist'), env: { MAIL_MODE: 'file', PUBLIC_APP_URL: 'http://192.168.1.10:5173' } }), /HTTPS/);
});
