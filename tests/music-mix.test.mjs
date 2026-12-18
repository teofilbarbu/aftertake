import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from '../server/music-app.mjs';
import { markLiveTake } from '../src/music/live-take.ts';
import { previewTrack } from '../src/music/preview-track.ts';
import { audioUpload, formatTime, wavFile, MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS, prepareAudio } from '../src/music/audio.ts';

async function stereo() {
  const left = new Float32Array(24_000);
  const right = new Float32Array(left.length);
  left.set([1, 0, -0.5]);
  right.set([-1, 0.25, 0]);
  return Buffer.from(await wavFile([left, right], 48_000).arrayBuffer());
}

test('PCM16 export preserves opposite-polarity channels, clipping and frame size', async () => {
  const buf = await stereo();
  assert.equal(buf.readUInt16LE(22), 2);
  assert.equal(buf.readUInt32LE(24), 48000);
  assert.equal(buf.readUInt32LE(28), 192000);
  assert.equal(buf.readUInt16LE(32), 4);
  assert.equal(buf.readUInt32LE(40), 96000);
  assert.deepEqual(Array.from({ length: 6 }, (_, index) => buf.readInt16LE(44 + 2 * index)), [32767, -32768, 0, 8192, -16384, 0]);
  const mono = Buffer.from(await wavFile([Float32Array.of(0, -1)], 44100).arrayBuffer());
  assert.equal(mono.readUInt16LE(22), 1);
  assert.equal(mono.readUInt32LE(24), 44100);
  assert.equal(mono.readUInt16LE(32), 2);
  assert.equal(mono.readInt16LE(46), -32768);
  assert.throws(() => wavFile([Float32Array.of(1), Float32Array.of(1, 2)], 48000));
  assert.throws(() => wavFile([new Float32Array(8000 * 600 + 1)], 8000));
  assert.ok(MAX_AUDIO_BYTES > 48000 * 600 * 2 * 4 + 44);
  await assert.rejects(prepareAudio({ size: MAX_AUDIO_BYTES + 1 }), /220 MiB/);
  await assert.rejects(prepareAudio({ size: 0 }), /empty/);
});

async function session(t) {
  const root = mkdtempSync(join(tmpdir(), 'aftertake-returns-'));
  const server = createServer({ dataDir: root, distDir: join(root, 'dist'), seedDemo: false });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    rmSync(root, { recursive: true, force: true });
  });
  async function api(path, account, method = 'GET', payload, status = 200) {
    const res = await fetch(origin + path, {
      method, headers: { ...(account && { Authorization: 'Bearer ' + account.token }), ...(payload && { 'Content-Type': payload instanceof Blob ? payload.type : 'application/json' }) },
      body: payload instanceof Blob ? payload : payload && JSON.stringify(payload),
    });
    if (res.status !== status) assert.fail(method + ' ' + path + ' expected ' + status + ', got ' + res.status + ' ' + await res.text());
    if (method === 'HEAD') return res.headers;
    if (res.headers.get('content-type')?.includes('application/json')) return res.json();
    assert.equal(res.headers.get('content-type'), 'audio/wav');
    assert.match(res.headers.get('content-disposition'), /^attachment/);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    return Buffer.from(await res.arrayBuffer());
  }
  const register = name => api('/api/auth/register', null, 'POST', {
    displayName: name, email: name + '@example.test', password: 'Local test music 123!', acceptTerms: true,
  }, 201);
  const owner = await register('Composer');
  const mixer = await register('Engineer');
  const other = await register('Listener');
  const source = Buffer.from(await wavFile([new Float32Array(4800)], 48000).arrayBuffer());
  const audio = file => 'data:audio/wav;base64,' + file.toString('base64');
  const publish = async license => {
    const { idea } = await api('/api/ideas', owner, 'POST', {
      title: 'Bridge sketch', description: 'Looking for a mix engineer.', neededRoles: ['Mixing & mastering'],
      genre: 'Jazz', license, rightsConfirmed: true, audioData: audio(source),
    }, 201);
    return '/api/ideas/' + idea.id;
  };
  const submit = async (path, mode, status = 201) => api(path + '/contributions', mixer, 'POST', {
    title: 'My mix', role: 'Mixing & mastering', note: 'New drums', audioData: audio(await stereo()),
    rightsConfirmed: true, mode, offsetMs: 0, allowOwnerDownload: true,
  }, status);
  return { root, origin, owner, mixer, other, api, source, publish, submit };
}

test('restricted original → approved WAV → finished stereo mix → permission and revocation', async t => {
  const { root, owner, mixer, other, api, source, publish, submit } = await session(t);
  const path = await publish('restricted');
  await api(path + '/download', mixer, 'GET', undefined, 403);
  const { request } = await api(path + '/download-requests', mixer, 'POST', { acceptedScope: true, note: 'I can mix this.' }, 201);
  await api(path + '/download-requests/' + request.id, owner, 'PATCH', { acceptedScope: true, status: 'approved' });
  assert.deepEqual(await api(path + '/download', mixer), source);
  const { contribution } = await submit(path, 'full');
  const { contributions } = await api(path, owner);
  assert.equal(contributions[0].id, contribution.id);
  assert.equal(contributions[0].mode, 'full');
  assert.equal(contributions[0].offsetMs, 0);
  assert.equal(contribution.allowOwnerDownload, false);
  const base = path + '/contributions/' + contribution.id;
  const download = base + '/download';
  const permission = base + '/download-access';
  const grant = { allowOwnerDownload: true };
  await api(download, null, 'GET', undefined, 401);
  await api(download, owner, 'HEAD', undefined, 403);
  await api(permission, owner, 'PATCH', grant, 403);
  await api(permission, other, 'PATCH', grant, 403);
  await api(permission, mixer, 'PATCH', { allowOwnerDownload: 'false' }, 400);
  assert.deepEqual(await api(download, mixer), await stereo());
  await api(permission, mixer, 'PATCH', grant);
  await api(permission, mixer, 'PATCH', grant);
  assert.equal((await api(path, owner)).contributions[0].allowOwnerDownload, true);
  assert.deepEqual(await api(download, owner), await stereo());
  assert.equal((await api(download, owner, 'HEAD')).get('content-length'), '96044');
  await api(download, other, 'GET', undefined, 403);
  const unrelated = await publish('cc-by-4.0');
  await api(unrelated + '/contributions/' + contribution.id + '/download', other, 'GET', undefined, 404);
  await api('/api/blocks', owner, 'POST', { artistId: mixer.user.id });
  await api(download, owner, 'GET', undefined, 403);
  await api(permission, mixer, 'PATCH', { allowOwnerDownload: false });
  await api('/api/blocks/' + mixer.user.id, owner, 'DELETE');
  await api(download, owner, 'GET', undefined, 403);
  const db = new DatabaseSync(join(root, 'music.sqlite'), { readOnly: true });
  try {
    const events = db.prepare("SELECT action,snapshot_json FROM music_permission_events WHERE action LIKE 'return-%' ORDER BY rowid").all();
    assert.deepEqual(events.map(event => event.action), ['return-downloaded', 'return-approved', 'return-downloaded', 'return-revoked']);
    assert.ok(events.every(event => JSON.parse(event.snapshot_json).contributionId === contribution.id));
  } finally { db.close(); }
  await api(base, mixer, 'DELETE');
  await api(download, mixer, 'GET', undefined, 404);
});

test('open license allows download of a separate track and keeps its mode distinct from a mix', async t => {
  const { owner, mixer, api, publish, submit } = await session(t);
  const path = await publish('cc-by-4.0');
  const { contribution } = await submit(path, 'layer');
  assert.equal(contribution.mode, 'layer');
  const base = path + '/contributions/' + contribution.id;
  assert.deepEqual(await api(base + '/download'), await stereo());
  await api(base + '/download-access', mixer, 'PATCH', { allowOwnerDownload: false }, 409);
  await api(path, owner, 'PATCH', { status: 'closed' });
  await submit(path, 'full', 400);
});

function longWav(frames = 8000 * 600, sampleRate = 8000) {
  // A sparse fixture keeps this test light even on a small CI runner.
  const bytes = Buffer.alloc(44 + frames * 2);
  bytes.write('RIFF');
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(sampleRate, 24);
  bytes.writeUInt32LE(sampleRate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(frames * 2, 40);
  bytes.writeInt16LE(-16384, bytes.length - 2);
  return new File([bytes], 'long.wav', { type: 'audio/wav' });
}

test('ten-minute WAV fast path, exact size limit and UTF-8 envelope', async () => {
  assert.equal(MAX_AUDIO_SECONDS, 600);
  assert.equal(formatTime(MAX_AUDIO_SECONDS), '10:00');
  const prepared = await prepareAudio(longWav());
  assert.equal(prepared.duration, 600);
  assert.equal(prepared.sampleRate, 8000);
  assert.equal(prepared.channels, 1);
  assert.equal(prepared.wav.size, 9600044);
  await assert.rejects(prepareAudio(longWav(8000 * 600 + 1)), /ten minutes/);
  const fields = { title: 'Mémoire 🎹' };
  const upload = audioUpload(fields, prepared.wav);
  const length = new DataView(await upload.slice(0, 4).arrayBuffer()).getUint32(0, false);
  assert.equal(length, Buffer.byteLength(JSON.stringify(fields)));
  assert.equal(await upload.slice(length + 4, length + 8).text(), 'RIFF');
  assert.throws(() => audioUpload({ title: '♫'.repeat(24000) }, prepared.wav), /Shorten/);
});

test('only a marked local recording can trim trailing codec packets past 10:00', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'OfflineAudioContext');
  const file = new File(['mock compressed recording'], 'take.webm');
  let extra = 1;
  globalThis.OfflineAudioContext = class {
    async decodeAudioData() {
      const length = 8000 * 600 + extra;
      return { sampleRate: 8000, numberOfChannels: 1, length, getChannelData: () => new Float32Array(length) };
    }
  };
  try {
    await assert.rejects(prepareAudio(file), /ten minutes/);
    const prepared = await prepareAudio(markLiveTake(file));
    assert.equal(prepared.duration, 600);
    assert.equal(prepared.wav.size, 9600044);
    extra = 16001;
    await assert.rejects(prepareAudio(file), /ten minutes/);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'OfflineAudioContext', descriptor);
    else delete globalThis.OfflineAudioContext;
  }
});

test('binary post and return retain the last frame and support offsets beyond three minutes', async t => {
  const { owner, mixer, api, origin } = await session(t);
  const { wav } = await prepareAudio(longWav());
  const title = 'Long take 🎸';
  const { idea } = await api('/api/ideas', owner, 'POST', audioUpload({
    title, description: 'Ten minutes of guitar', neededRoles: ['Guitar'],
    genre: 'Indie', license: 'cc-by-4.0', rightsConfirmed: true,
  }, wav), 201);
  assert.equal(idea.duration, 600);
  assert.equal(idea.title, title);
  const path = '/api/ideas/' + idea.id + '/contributions';
  const { contribution } = await api(path, mixer, 'POST', audioUpload({
    title: 'Guitar stem', role: 'Guitar', note: '', mode: 'layer', offsetMs: -591750, rightsConfirmed: true,
  }, wav), 201);
  assert.equal(contribution.duration, 600);
  assert.equal(contribution.offsetMs, -591750);
  const context = {
    createBuffer(channels, frames, rate) {
      const data = Array.from({ length: channels }, () => new Float32Array(frames));
      return { duration: frames / rate, getChannelData: index => data[index] };
    },
  };
  const abort = new AbortController();
  const track = await previewTrack(context, origin + contribution.audioUrl, 591.75, abort.signal);
  assert.equal(track.duration, 8.25);
  const a = await track.next();
  assert.equal(a.time, 0);
  assert.equal(a.buffer.duration, 8);
  assert.equal(a.final, false);
  const b = await track.next();
  assert.equal(b.time, 8);
  assert.equal(b.buffer.duration, 0.25);
  assert.equal(b.buffer.getChannelData(0).at(-1), -0.5);
  assert.equal(b.final, true);
  await assert.rejects(previewTrack(context, origin + idea.audioUrl, 600, abort.signal), /entire track/);
  const local = URL.createObjectURL(wav);
  try {
    const preview = await previewTrack(context, local, 599.75, abort.signal);
    assert.equal((await preview.next()).buffer.getChannelData(0).at(-1), -0.5);
  } finally { URL.revokeObjectURL(local); }
});
