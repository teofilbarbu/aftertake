import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer, get } from 'node:https';
import { readHttpsConfig } from '../scripts/dev-https.mjs';

// Throwaway certificates generated only for tests, with no root-store import,
// external tool dependency, persistent private key or disabled TLS validation.
function certificateFixture({ ca = false } = {}) {
  const {privateKey,publicKey} = generateKeyPairSync('rsa',{modulusLength:2048});
  const der = (tag,body) => {
    let length;
    if (body.length < 128) length = Buffer.from([body.length]);
    else { let hex = body.length.toString(16); if (hex.length % 2) hex = `0${hex}`; const bytes = Buffer.from(hex,'hex'); length = Buffer.concat([Buffer.from([128 + bytes.length]),bytes]); }
    return Buffer.concat([Buffer.from([tag]),length,body]);
  };
  const seq = (...items) => der(0x30,Buffer.concat(items));
  const oid = hex => der(6,Buffer.from(hex,'hex'));
  const extension = (id,value,critical=false) => seq(oid(id),...(critical?[der(1,Buffer.from([255]))]:[]),der(4,value));
  const algorithm = Buffer.from('300d06092a864886f70d01010b0500','hex');
  const name = seq(der(0x31,seq(oid('550403'),der(12,Buffer.from('Aftertake ephemeral test')))));
  const utc = date => der(0x17,Buffer.from(date.toISOString().replace(/[-:]/g,'').replace('T','').slice(2,14)+'Z'));
  const start = new Date(Date.now()-86400000); const end = new Date(Date.now()+365*86400000);
  const san = seq(der(0x82,Buffer.from('localhost')),der(0x87,Buffer.from([127,0,0,1])),der(0x87,Buffer.from([192,168,1,20])));
  const extensions = seq(extension('551d13',ca?seq(der(1,Buffer.from([255]))):seq(),true),extension('551d11',san),extension('551d25',seq(oid('2b06010505070301'))));
  const unsigned = seq(der(0xa0,der(2,Buffer.from([2]))),der(2,Buffer.from([1])),algorithm,name,seq(utc(start),utc(end)),name,publicKey.export({type:'spki',format:'der'}),der(0xa3,extensions));
  const encoded = seq(unsigned,algorithm,der(3,Buffer.concat([Buffer.from([0]),sign('RSA-SHA256',unsigned,privateKey)]))).toString('base64');
  const cert = `-----BEGIN CERTIFICATE-----\n${encoded.match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
  return {cert,key:privateKey.export({type:'pkcs8',format:'pem'}),end};
}

function fixture(t,options) {
  const root = mkdtempSync(join(tmpdir(),'aftertake-https-')); const certs = join(root,'.certs'); mkdirSync(certs);
  const pair = certificateFixture(options);
  writeFileSync(join(certs,'aftertake.pem'),pair.cert); writeFileSync(join(certs,'aftertake-key.pem'),pair.key);
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return {root,...pair,env:{LOCAL_HTTPS_HOST:'192.168.1.20'}};
}

test('HTTPS configuration validates a real key pair and keeps API traffic behind its secure proxy',t=>{
  const f = fixture(t);
  const result = readHttpsConfig({cwd:f.root,env:{...f.env,VITE_API_URL:'http://unsecured.example.test',CORS_ORIGINS:'http://localhost:5173'}});
  assert.equal(result.origin,'https://192.168.1.20:5173');
  assert.equal(result.childEnv.LOCAL_HTTPS,'true'); assert.equal(result.childEnv.HOST,'127.0.0.1'); assert.equal(result.childEnv.VITE_API_URL,'');
  assert.equal(result.childEnv.CORS_ORIGINS,'http://localhost:5173,https://192.168.1.20:5173');
  assert.equal(result.childEnv.LOCAL_HTTPS_CERT,join(f.root,'.certs','aftertake.pem'));
});

test('HTTPS supports a separate web port while rejecting invalid port values',t=>{
  const f = fixture(t);
  const result = readHttpsConfig({cwd:f.root,env:{...f.env,LOCAL_HTTPS_PORT:'5174'}});
  assert.equal(result.origin,'https://192.168.1.20:5174'); assert.equal(result.webPort,5174); assert.equal(result.childEnv.LOCAL_HTTPS_PORT,'5174');
  assert.equal(result.childEnv.PORT,'3001'); assert.equal(result.childEnv.CORS_ORIGINS,'https://192.168.1.20:5174');
  for (const port of ['1023','65536','5174.5','NaN','Infinity','-1']) assert.throws(()=>readHttpsConfig({cwd:f.root,env:{...f.env,LOCAL_HTTPS_PORT:port}}),/LOCAL_HTTPS_PORT/);
});

test('HTTPS refuses missing, malformed or public-directory certificate files',t=>{
  const f = fixture(t);
  assert.throws(()=>readHttpsConfig({cwd:f.root,env:{...f.env,LOCAL_HTTPS_KEY:'missing.key'}}),/Missing local HTTPS private key/);
  mkdirSync(join(f.root,'public')); writeFileSync(join(f.root,'public','server.pem'),f.cert);
  assert.throws(()=>readHttpsConfig({cwd:f.root,env:{...f.env,LOCAL_HTTPS_CERT:'public/server.pem'}}),/outside public/);
  writeFileSync(join(f.root,'.certs','aftertake.pem'),'not a certificate');
  assert.throws(()=>readHttpsConfig({cwd:f.root,env:f.env}),/valid PEM/);
});

test('HTTPS refuses expired certificates, SAN mismatches, malformed hosts and mismatched private keys',t=>{
  const f = fixture(t);
  assert.throws(()=>readHttpsConfig({cwd:f.root,env:f.env,now:new Date(f.end.getTime()+86400000)}),/expired/);
  assert.throws(()=>readHttpsConfig({cwd:f.root,env:{LOCAL_HTTPS_HOST:'192.168.1.21'}}),/Subject Alternative Name/);
  assert.throws(()=>readHttpsConfig({cwd:f.root,env:{LOCAL_HTTPS_HOST:'https://192.168.1.20:5173/'}}),/without a protocol/);
  assert.throws(()=>readHttpsConfig({cwd:f.root,env:{...f.env,PORT:'3002'}}),/port 3001/);
  const other = generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'});
  writeFileSync(join(f.root,'.certs','aftertake-key.pem'),other);
  assert.throws(()=>readHttpsConfig({cwd:f.root,env:f.env}),/do not match/);
});

test('HTTPS never accepts a root CA as the web server certificate',t=>{
  const f = fixture(t,{ca:true}); assert.throws(()=>readHttpsConfig({cwd:f.root,env:f.env}),/root CA/);
});

test('HTTPS can detect one covered private LAN address, but does not invent a hostname',t=>{
  const f = fixture(t);
  const result = readHttpsConfig({cwd:f.root,env:{},interfaces:{wifi:[{family:'IPv4',address:'192.168.1.20',internal:false}],loopback:[{family:'IPv4',address:'127.0.0.1',internal:true}]}});
  assert.equal(result.host,'192.168.1.20');
  assert.throws(()=>readHttpsConfig({cwd:f.root,env:{},interfaces:{wifi:[{family:'IPv4',address:'192.168.1.21',internal:false}]}}),/Set LOCAL_HTTPS_HOST/);
});

test('the validated certificate serves real HTTPS with explicit test trust and hostname verification',async t=>{
  const f = fixture(t); readHttpsConfig({cwd:f.root,env:f.env});
  const server = createServer({key:f.key,cert:f.cert},(_req,res)=>{res.setHeader('Content-Type','application/json');res.end('{"secure":true}');});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  try {
    const result = await new Promise((resolve,reject)=>{
      get({hostname:'127.0.0.1',port:server.address().port,ca:f.cert,rejectUnauthorized:true},res=>{let data='';assert.equal(res.socket.authorized,true);res.on('data',chunk=>{data+=chunk;});res.on('end',()=>resolve(JSON.parse(data)));}).on('error',reject);
    });
    assert.deepEqual(result,{secure:true});
    await assert.rejects(new Promise((resolve,reject)=>{get({hostname:'127.0.0.1',servername:'wrong.example.test',port:server.address().port,ca:f.cert,rejectUnauthorized:true},res=>{res.resume();resolve();}).on('error',reject);}),{code:'ERR_TLS_CERT_ALTNAME_INVALID'});
  } finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
