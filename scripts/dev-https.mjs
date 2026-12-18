import { spawn } from 'node:child_process';
import { readFileSync, statSync, realpathSync, existsSync } from 'node:fs';
import { X509Certificate, createPrivateKey } from 'node:crypto';
import { isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
import { dirname, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const guide = 'See docs/LOCAL-HTTPS.md for local certificate and iPhone setup.';
const inside = (directory,file) => { const rel = relative(directory,file); return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel)); };
const privateIPv4 = host => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);

// This function reads existing files only. It never creates a certificate,
// imports a root CA, changes OS trust or disables certificate verification.
export function readHttpsConfig({ env = process.env, cwd = projectRoot, now = new Date(), interfaces } = {}) {
  const certPath = resolve(cwd,env.LOCAL_HTTPS_CERT || '.certs/aftertake.pem');
  const keyPath = resolve(cwd,env.LOCAL_HTTPS_KEY || '.certs/aftertake-key.pem');
  const readPem = (path,label) => {
    if (!existsSync(path)) throw new Error(`Missing local HTTPS ${label}. ${guide}`);
    const actual = realpathSync(path);
    for (const directory of ['public','dist']) {
      const dir = resolve(cwd,directory);
      if (inside(existsSync(dir) ? realpathSync(dir) : dir,actual)) throw new Error(`Move the ${label} to .certs/ outside public/ and dist/.`);
    }
    const info = statSync(actual);
    if (!info.isFile() || !info.size || info.size > 64 * 1024) throw new Error(`The ${label} must be a non-empty PEM file up to 64 KiB.`);
    return readFileSync(actual);
  };
  const cert = readPem(certPath,'certificate');
  const key = readPem(keyPath,'private key');
  let certificate;
  let privateKey;
  try { certificate = new X509Certificate(cert); privateKey = createPrivateKey(key); }
  catch { throw new Error(`Provide a valid PEM certificate and an unencrypted PEM private key. ${guide}`); }
  if (certificate.ca) throw new Error('Use the site certificate. A root CA such as rootCA.pem cannot serve as the HTTPS site certificate.');
  if (!certificate.checkPrivateKey(privateKey)) throw new Error('The HTTPS certificate and private key do not match.');
  const instant = now.getTime();
  if (instant < Date.parse(certificate.validFrom) || instant >= Date.parse(certificate.validTo)) throw new Error('The HTTPS certificate has expired or is not yet valid. Generate a new one for the current LAN address.');
  const covers = host => isIP(host) ? !!certificate.checkIP(host) : !!certificate.checkHost(host,{subject:'never',wildcards:false});
  let host = (env.LOCAL_HTTPS_HOST || '').trim().replace(/^\[|\]$/g,'');
  if (!host) {
    let adapters = interfaces;
    if (!adapters) { try { adapters = networkInterfaces(); } catch { adapters = {}; } }
    const choices = [...new Set(Object.values(adapters).flat().filter(Boolean).filter(item => !item.internal && (item.family === 'IPv4' || item.family === 4) && privateIPv4(item.address) && covers(item.address)).map(item => item.address))];
    if (choices.length === 1) host = choices[0];
    else throw new Error(`Set LOCAL_HTTPS_HOST to the computer’s LAN IP address listed in the certificate. ${guide}`);
  }
  if (!isIP(host) && !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(host)) throw new Error('Set LOCAL_HTTPS_HOST to an IP address or hostname without a protocol, port or path.');
  if (!covers(host)) throw new Error('The certificate has no Subject Alternative Name matching LOCAL_HTTPS_HOST. Regenerate it for the correct IP or hostname.');
  if (env.PORT && env.PORT !== '3001') throw new Error('Local HTTPS uses API port 3001. Set PORT=3001 or unset PORT.');
  const webPort = Number(env.LOCAL_HTTPS_PORT || '5173');
  if (!Number.isInteger(webPort) || webPort < 1024 || webPort > 65535) throw new Error('LOCAL_HTTPS_PORT must be an integer between 1024 and 65535.');
  const origin = `https://${isIP(host) === 6 ? `[${host}]` : host}:${webPort}`;
  const origins = [...new Set([...(env.CORS_ORIGINS || '').split(',').map(value=>value.trim()).filter(Boolean),origin])];
  const childEnv = {...env,LOCAL_HTTPS:'true',LOCAL_HTTPS_HOST:host,LOCAL_HTTPS_PORT:String(webPort),LOCAL_HTTPS_CERT:certPath,LOCAL_HTTPS_KEY:keyPath,WEB_HOST:'0.0.0.0',HOST:'127.0.0.1',PORT:'3001',CORS_ORIGINS:origins.join(','),VITE_API_URL:''};
  return { origin, host, webPort, certPath, keyPath, childEnv };
}

export function startHttps(config, { cwd = projectRoot, webOnly = false } = {}) {
  console.log(`Aftertake local HTTPS at ${config.origin}`);
  console.log('On iPhone, verify the local CA certificate and enable trust explicitly. Press Ctrl+C to stop the processes started by this command.');
  if (webOnly) console.log(`The --web-only option uses the existing API at 127.0.0.1:3001. Include ${config.origin} in its CORS_ORIGINS allowlist.`);
  const children = [
    ...(webOnly ? [] : [spawn(process.execPath,['--env-file-if-exists=.env','server/index.mjs'],{cwd,env:config.childEnv,stdio:'inherit',windowsHide:true})]),
    spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','0.0.0.0'],{cwd,env:config.childEnv,stdio:'inherit',windowsHide:true}),
  ];
  let stopping = false;
  const stop = (code=0) => {
    if (stopping) return;
    stopping = true; process.exitCode = code;
    for (const child of children) if (child.exitCode === null) child.kill();
  };
  for (const child of children) {
    child.on('error',error=>{console.error(`Startup failed. ${error.message}`);stop(1);});
    child.on('exit',code=>stop(code ?? 0));
  }
  process.once('SIGINT',()=>stop()); process.once('SIGTERM',()=>stop());
  return stop;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const config = readHttpsConfig();
    if (process.argv.includes('--check')) console.log(`HTTPS configuration is valid for ${config.origin}. Configure certificate trust separately on the test device.`);
    else startHttps(config,{webOnly:process.argv.includes('--web-only')});
  } catch (error) { console.error(`Aftertake HTTPS: ${error.message}`); process.exitCode = 1; }
}
