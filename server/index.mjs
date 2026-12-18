import { resolve } from 'node:path';
import { createServer } from './music-app.mjs';
import { createMailer } from './music-mail.mjs';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3001);
// Trust deployment configuration, never an incoming Host or forwarded header.
const corsOrigins = [process.env.CORS_ORIGINS, process.env.RENDER_EXTERNAL_URL].filter(Boolean).join(',');
const dataDir = resolve(process.env.DATA_DIR || 'data/aftertake');
const distDir = resolve('dist');
// Only the runtime entrypoint reads SMTP environment variables; tests inject delivery.
const mailer = createMailer({ dataDir, distDir });
const server = createServer({ dataDir, distDir, corsOrigins, mailer });
server.listen(port, host, () => console.log(`Aftertake API: http://${host}:${server.address().port}`));
server.on('error', error => { console.error(`Server: ${error.message}`); process.exitCode = 1; });
for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => server.close(() => process.exit(0)));
