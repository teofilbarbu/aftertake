import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

test('production entrypoint isolates music data and accepts configured deployment origins only', { timeout: 15000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'aftertake-deployment-'));
  mkdirSync(join(root, 'dist')); writeFileSync(join(root, 'dist', 'index.html'), '<!doctype html><title>Aftertake deployed</title>');
  const child = spawn(process.execPath, [resolve('server/index.mjs')], { cwd: root, env: { ...process.env, HOST: '127.0.0.1', PORT: '0', SEED_DEMO: 'false', DATA_DIR: '', CORS_ORIGINS: 'https://studio.example.test', RENDER_EXTERNAL_URL: 'https://aftertake-test.onrender.com' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = ''; child.stderr.on('data', chunk => { stderr += chunk; });
  try {
    const origin = await new Promise((resolveOrigin, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(new Error(`Server did not start: ${stderr}`)), 5000);
      child.stdout.on('data', chunk => { output += chunk; const match = /Aftertake API: (http:\/\/127\.0\.0\.1:\d+)/.exec(output); if (match) { clearTimeout(timer); resolveOrigin(match[1]); } });
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('exit', code => { clearTimeout(timer); reject(new Error(`Server exited ${code}: ${stderr}`)); });
    });
    const health = await fetch(`${origin}/api/health`); assert.deepEqual(await health.json(), { ok: true, app: 'aftertake' });
    assert.ok(existsSync(join(root, 'data', 'aftertake', 'music.sqlite')));
    assert.equal(existsSync(join(root, 'data', 'unrelated.sqlite')), false);
    const page = await fetch(origin); assert.match(await page.text(), /Aftertake deployed/);
    for (const allowed of ['https://studio.example.test', 'https://aftertake-test.onrender.com', 'http://localhost:5173', 'capacitor://localhost']) {
      const response = await fetch(`${origin}/api/ideas`, { headers: { Origin: allowed } });
      assert.equal(response.status, 200, allowed); assert.equal(response.headers.get('access-control-allow-origin'), allowed); await response.json();
    }
    const preflight = await fetch(`${origin}/api/ideas`, { method: 'OPTIONS', headers: { Origin: 'https://aftertake-test.onrender.com', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' } });
    assert.equal(preflight.status, 204); assert.match(preflight.headers.get('access-control-allow-methods'), /POST/);
    const forbidden = await fetch(`${origin}/api/auth/register`, { method: 'POST', headers: { Origin: 'https://untrusted.example.test', 'X-Forwarded-Host': 'untrusted.example.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ displayName: 'Rejected artist', email: 'rejected@example.test', password: 'Test studio password 42!', acceptTerms: true }) });
    assert.equal(forbidden.status, 403); assert.equal(forbidden.headers.get('access-control-allow-origin'), null); await forbidden.json();
    const login = await fetch(`${origin}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'rejected@example.test', password: 'Test studio password 42!' }) });
    assert.equal(login.status, 401); await login.json();
    const legacy = await fetch(`${origin}/api/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ displayName: 'Guest' }) });
    assert.equal(legacy.status, 404); await legacy.json();
  } finally {
    if (child.exitCode === null) { const exited = once(child, 'exit'); child.kill(); await exited; }
    rmSync(root, { recursive: true, force: true });
  }
});
