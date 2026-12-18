import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command }) => ({
  plugins: [react(), {
    name: 'aftertake-local-public-certificate',
    // Expose ONLY the public CA certificate during development. Private keys
    // remain outside public/ and are denied by the Vite filesystem policy.
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== '/__local-ca.cer') { next(); return; }
        if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); res.end(); return; }
        try {
          const certificate = readFileSync(resolve('.certs/rootCA.cer'));
          res.writeHead(200, { 'Content-Type': 'application/x-x509-ca-cert', 'Content-Length': certificate.length, 'Cache-Control': 'no-store', 'Content-Disposition': 'inline; filename="AftertakeLocalCA.cer"', 'X-Content-Type-Options': 'nosniff' });
          res.end(req.method === 'HEAD' ? undefined : certificate);
        } catch { res.writeHead(404); res.end('The local certificate is unavailable.'); }
      });
    },
  }],
  server: {
    host: '127.0.0.1', port: process.env.LOCAL_HTTPS === 'true' ? Number(process.env.LOCAL_HTTPS_PORT || 5173) : 5173, strictPort: true,
    ...(command === 'serve' && process.env.LOCAL_HTTPS === 'true' ? { https: {
      cert: readFileSync(resolve(process.env.LOCAL_HTTPS_CERT || '.certs/aftertake.pem')),
      key: readFileSync(resolve(process.env.LOCAL_HTTPS_KEY || '.certs/aftertake-key.pem')),
    } } : {}),
    // Secrets, private mail/evidence and QA credentials must not be served by /@fs.
    fs: { deny: ['.env', '.env.*', '*.{crt,pem,key}', '**/.git/**', '**/.certs/**', '**/data/**', '**/.qa/**', '**/public/audio/demos/**', '**/dist/audio/demos/**'] },
    watch: { ignored: ['**/android/**', '**/ios/**', '**/data/**', '**/.qa/**', '**/.certs/**'] },
    proxy: {
      '/api': 'http://127.0.0.1:3001',
      '/uploads': 'http://127.0.0.1:3001',
      '/audio/demos': 'http://127.0.0.1:3001',
    },
  },
}));
