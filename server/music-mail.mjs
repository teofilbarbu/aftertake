import nodemailer from 'nodemailer';
import { randomUUID } from 'node:crypto';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

const invalid = message => { throw new Error(`Mail configuration: ${message}`); };
const singleLine = value => typeof value === 'string' && value.length > 0 && !/[\r\n\u0000]/.test(value);
const address = value => singleLine(value) && value.length <= 254 && /^[^\s@<>,;:"\\()[\]]+@[^\s@<>,;:"\\()[\]]+\.[^\s@<>,;:"\\()[\]]+$/.test(value);
const within = (parent, child) => { const part = relative(parent, child); return part === '' || (!part.startsWith('..') && !isAbsolute(part)); };

function appUrl(raw, production) {
  let url;
  try { url = new URL(raw); } catch { invalid('PUBLIC_APP_URL must be an absolute URL.'); }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback && !production))) {
    invalid('PUBLIC_APP_URL must use HTTPS (HTTP loopback is allowed only in development), without credentials, query or fragment.');
  }
  return url.href.replace(/\/+$/, '') + '/';
}

/** Server-only SMTP, or an explicit private development outbox. Never logs mail content. */
export function createMailer({ dataDir, distDir, env = process.env, transportFactory = nodemailer.createTransport } = {}) {
  const mode = env.MAIL_MODE || 'disabled';
  if (!['disabled', 'smtp', 'file'].includes(mode)) invalid('MAIL_MODE must be disabled, smtp or file.');
  if (mode === 'disabled') return { enabled: false, mode, publicAppUrl: null, send: async () => { throw new Error('Mail delivery is disabled.'); }, close() {} };
  const production = env.NODE_ENV === 'production';
  if (mode === 'file' && production) invalid('MAIL_MODE=file is forbidden in production.');
  const publicAppUrl = appUrl(env.PUBLIC_APP_URL, production);
  const from = env.MAIL_FROM || (mode === 'file' ? 'aftertake@localhost.test' : '');
  if (!address(from)) invalid('MAIL_FROM must be a single valid email address.');
  let transport;
  let outbox;
  let closed = false;
  if (mode === 'file') {
    if (!dataDir || !distDir) invalid('The private data directory and static directory must be specified.');
    const absoluteData = resolve(dataDir);
    const absoluteDist = resolve(distDir);
    // Reject both lexical nesting and a data symlink into the served directory.
    if (within(absoluteDist, absoluteData)) invalid('The development outbox must be outside the static directory.');
    mkdirSync(absoluteData, { recursive: true, mode: 0o700 });
    outbox = join(realpathSync(absoluteData), 'mail-outbox');
    mkdirSync(outbox, { recursive: true, mode: 0o700 });
    outbox = realpathSync(outbox);
    let realDist = absoluteDist;
    try { realDist = realpathSync(absoluteDist); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (!within(realpathSync(absoluteData), outbox) || within(realDist, outbox)) invalid('The development outbox must stay inside private data, outside the static directory.');
  } else {
    if (!singleLine(env.SMTP_HOST) || !/^[a-z\d.:[\]-]+$/i.test(env.SMTP_HOST)) invalid('SMTP_HOST must be a hostname.');
    const port = Number(env.SMTP_PORT || '587');
    if (!Number.isInteger(port) || port < 1 || port > 65535) invalid('SMTP_PORT must be between 1 and 65535.');
    const secureText = env.SMTP_SECURE ?? (port === 465 ? 'true' : 'false');
    if (!['true', 'false'].includes(secureText)) invalid('SMTP_SECURE must be true or false.');
    if (!!env.SMTP_USER !== !!env.SMTP_PASS) invalid('SMTP_USER and SMTP_PASS must be provided together.');
    if (env.SMTP_USER && !singleLine(env.SMTP_USER)) invalid('SMTP_USER must be a single line.');
    const secure = secureText === 'true';
    transport = transportFactory({
      host: env.SMTP_HOST, port, secure, requireTLS: !secure, ignoreTLS: false,
      ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } } : {}),
      tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
      logger: false, debug: false, disableFileAccess: true, disableUrlAccess: true,
    });
  }
  return {
    enabled: true, mode, publicAppUrl,
    async send({ to, subject, text }) {
      if (closed) throw new Error('Mail delivery is closed.');
      if (!address(to) || !singleLine(subject) || subject.length > 200 || typeof text !== 'string' || !text.length || text.length > 100000) throw new Error('Invalid mail message.');
      const messageId = randomUUID();
      if (mode === 'file') {
        writeFileSync(join(outbox, `${Date.now()}-${messageId}.json`), JSON.stringify({ messageId, createdAt: new Date().toISOString(), delivery: 'file', from, to, subject, text }, null, 2) + '\n', { encoding: 'utf8', flag: 'wx', mode: 0o600 });
      } else {
        try {
          const result = await transport.sendMail({ from: { name: 'Aftertake', address: from }, to: { address: to }, subject, text, disableFileAccess: true, disableUrlAccess: true });
          if (!result.accepted?.some(item => (typeof item === 'string' ? item : item.address)?.toLowerCase() === to.toLowerCase())) throw new Error('Recipient not accepted.');
        } catch {
          // Provider errors can contain recipients, credentials or the message body.
          throw new Error('Mail delivery failed.');
        }
      }
      return { accepted: true, delivery: mode, messageId };
    },
    close() { closed = true; transport?.close?.(); },
  };
}
