import { createHash, randomUUID } from 'node:crypto';
import { closeSync, createReadStream, openSync, readSync, unlinkSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream';

export const MAX_AUDIO_SECONDS = 600;
// 10 minutes of 48 kHz stereo PCM16 needs 115,200,044 bytes, including the header.
const MAX_AUDIO_BYTES = 110 * 1024 * 1024;
const MAX_METADATA = 64 * 1024;
const BINS = 64;

// The same closed set of RIFF chunks is required for in-memory legacy uploads,
// on-disk binary uploads and generated demos. read() may reuse its scratch space.
export function inspectPcmWav(size, read, fail) {
  if (size < 44 || size > MAX_AUDIO_BYTES) fail(400, 'The WAV recording is invalid or too large.');
  const header = read(0, 12);
  if (header.toString('latin1', 0, 4) !== 'RIFF' || header.toString('latin1', 8, 12) !== 'WAVE' ||
      header.readUInt32LE(4) !== size - 8) fail(400, 'Invalid WAV header.');
  let format;
  let samples;
  let offset = 12;
  while (offset < size) {
    if (offset + 8 > size) fail(400, 'The WAV file is incomplete.');
    const chunk = read(offset, 8);
    const kind = chunk.toString('latin1', 0, 4);
    const length = chunk.readUInt32LE(4);
    const start = offset + 8;
    if (start + length > size) fail(400, 'The WAV file is incomplete.');
    if (kind === 'fmt ') {
      if (format || length !== 16) fail(400, 'Use a 16-bit PCM WAV file.');
      const fmt = read(start, 16);
      format = {
        encoding: fmt.readUInt16LE(0), channels: fmt.readUInt16LE(2), rate: fmt.readUInt32LE(4),
        bytesPerSecond: fmt.readUInt32LE(8), alignment: fmt.readUInt16LE(12), bits: fmt.readUInt16LE(14),
      };
    } else if (kind === 'data') {
      if (samples) fail(400, 'The WAV file contains multiple audio sections.');
      samples = { start, length };
    } else {
      fail(400, 'Convert the file to a standard PCM WAV before uploading.');
    }
    offset = start + length + (length % 2);
  }
  if (offset !== size || !format || !samples?.length || format.encoding !== 1 || format.bits !== 16 ||
      ![1, 2].includes(format.channels) || format.rate < 8000 || format.rate > 48000 ||
      format.alignment !== format.channels * 2 || format.bytesPerSecond !== format.rate * format.alignment ||
      samples.length % format.alignment) fail(400, 'Use a mono or stereo 16-bit PCM WAV file.');
  const frames = samples.length / format.alignment;
  const duration = frames / format.rate;
  if (duration < 0.1 || duration > MAX_AUDIO_SECONDS) fail(400, 'Recordings must be between 0.1 and 600 seconds long.');
  const waveform = Array.from({ length: BINS }, (_, bin) => {
    const first = Math.floor(bin * frames / BINS);
    const count = Math.floor((bin + 1) * frames / BINS) - first;
    const window = read(samples.start + first * format.alignment, count * format.alignment);
    const step = Math.max(1, Math.floor(count / 256));
    let peak = 0;
    for (let frame = 0; frame < count; frame += step) {
      for (let channel = 0; channel < format.channels; channel++) {
        peak = Math.max(peak, Math.abs(window.readInt16LE(frame * format.alignment + channel * 2)) / 32768);
      }
    }
    return Math.round(peak * 1000) / 1000;
  });
  return { duration, waveform };
}

function inspectFile(fd, size, fail) {
  // At most one waveform bin (~1.8 MB for a full stereo upload) is in memory.
  const scratch = Buffer.allocUnsafe(Math.ceil(size / BINS) + 16);
  return inspectPcmWav(size, (start, length) => {
    let filled = 0;
    while (filled < length) {
      const n = readSync(fd, scratch, filled, length - filled, start + filled);
      if (!n) fail(400, 'The WAV file is incomplete.');
      filled += n;
    }
    return scratch.subarray(0, length);
  }, fail);
}

// application/octet-stream: uint32be JSON byte length, UTF-8 fields, raw WAV.
// Stage outside public URL patterns. The caller validates the current session,
// access, fields and quotas again before a synchronous rename into place.
export async function receiveAudio(req, audioDir, fail, accept) {
  const announced = Number(req.headers['content-length']);
  if (announced > 4 + MAX_METADATA + MAX_AUDIO_BYTES) fail(413, 'The request exceeds the size limit.');
  const prefix = Buffer.allocUnsafe(4 + MAX_METADATA);
  let required = 4;
  let filled = 0;
  let fields;
  let handle;
  let bytes = 0;
  const temporary = join(audioDir, '.aftertake-' + randomUUID() + '.part');
  try {
    for await (let chunk of req.iterator({ destroyOnReturn: false })) {
      while (!fields && chunk.length) {
        const take = Math.min(required - filled, chunk.length);
        chunk.copy(prefix, filled, 0, take);
        chunk = chunk.subarray(take);
        filled += take;
        if (filled !== required) break;
        if (required === 4) {
          const length = prefix.readUInt32BE(0);
          if (length > MAX_METADATA) fail(413, 'The audio metadata exceeds 64 KiB.');
          if (length < 2) fail(400, 'Missing audio metadata.');
          required += length;
          if (announced - required > MAX_AUDIO_BYTES) fail(413, 'The WAV file exceeds 110 MiB.');
        } else {
          try {
            fields = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(prefix.subarray(4, required)));
          } catch { fail(400, 'Invalid audio metadata.'); }
          if (!fields || typeof fields !== 'object' || Array.isArray(fields) || Object.hasOwn(fields, 'audioData')) {
            fail(400, 'Send metadata and the WAV file separately.');
          }
          if (fields.rightsConfirmed !== true) fail(400, 'Confirm the recording rights before uploading.');
          handle = await open(temporary, 'wx+', 0o600);
        }
      }
      if (!chunk.length) continue;
      bytes += chunk.length;
      if (bytes > MAX_AUDIO_BYTES) fail(413, 'The WAV file exceeds 110 MiB.');
      await handle.writeFile(chunk);
    }
    if (!handle || !bytes) fail(400, 'Incomplete audio upload.');
    const info = inspectFile(handle.fd, bytes, fail);
    await handle.close();
    return accept(fields, { ...info, temporary, bytes });
  } finally {
    if (handle) {
      try { await handle.close(); }
      finally {
        // A successful submission has already moved this file into place.
        try { unlinkSync(temporary); }
        catch (error) { if (error.code !== 'ENOENT') console.error('Upload cleanup:', error.code); }
      }
    }
  }
}

// Permission records need a content hash even when no file is downloaded.
// Keep the read synchronous with the surrounding SQLite snapshot/decision.
function readAudioChunks(path, consume) {
  const fd = openSync(path, 'r');
  try {
    const slab = Buffer.allocUnsafe(256 * 1024);
    for (;;) {
      const bytes = readSync(fd, slab, 0, slab.length, null);
      if (!bytes) return;
      consume(slab.subarray(0, bytes));
    }
  } finally { closeSync(fd); }
}

export function hashAudioFile(path) {
  const hash = createHash('sha256');
  readAudioChunks(path, chunk => hash.update(chunk));
  return hash.digest('hex');
}

export function copyPrivateAudio(source, destination) {
  const output = openSync(destination, 'wx', 0o600);
  try {
    try { readAudioChunks(source, chunk => writeFileSync(output, chunk)); }
    finally { closeSync(output); }
  } catch (error) {
    unlinkSync(destination);
    throw error;
  }
}

export function streamAudioFile(res, method, path) {
  if (method === 'HEAD') { res.end(); return; }
  // Release the file promptly if a client disconnects mid-download.
  const fd = openSync(path, 'r');
  pipeline(createReadStream(path, { fd }), res, error => { if (error && !res.destroyed) res.destroy(); });
}
