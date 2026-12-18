import { isLiveTake } from './live-take.ts';

export const MAX_AUDIO_SECONDS = 600;
// Includes a full ten-minute 32-bit stereo WAV at 48 kHz before PCM16 conversion.
export const MAX_AUDIO_BYTES = 220 * 1024 * 1024;
export const MAX_WAV_BYTES = 110 * 1024 * 1024;
const SAMPLE_RATE = 48_000;

export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function wavFile(channels: Float32Array[], sampleRate: number): Blob {
  const frames = channels[0]?.length;
  if (!frames || channels.length > 2 || channels.some(channel => channel.length !== frames)
    || !Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > SAMPLE_RATE || frames > sampleRate * MAX_AUDIO_SECONDS) {
    throw new Error('Use a mono or stereo track up to ten minutes long.');
  }
  const stride = channels.length * 2;
  const buffer = new ArrayBuffer(44 + frames * stride);
  const view = new DataView(buffer);
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, buffer.byteLength - 8, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels.length, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * stride, true);
  view.setUint16(32, stride, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, frames * stride, true);
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels.length; c++) {
      // A PCM16 sample decoded as n/32768 should round-trip exactly.
      const value = Math.max(-32768, Math.min(32767, Math.round(channels[c][i] * 32768)));
      view.setInt16(44 + i * stride + c * 2, value, true);
    }
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

/** Read only the header of simple, interleaved PCM16. Unusual chunks, DAW
 * metadata and non-PCM formats go through the browser decoder instead. */
export function pcmHeader(bytes: ArrayBuffer, fileSize: number) {
  if (bytes.byteLength < 44) return null;
  const view = new DataView(bytes);
  const size = fileSize - 44;
  const channels = view.getUint16(22, true);
  const sampleRate = view.getUint32(24, true);
  const stride = 2 * channels;
  if (view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57415645 || // RIFF, WAVE
      view.getUint32(12) !== 0x666d7420 || view.getUint32(36) !== 0x64617461 || // fmt , data
      view.getUint32(4, true) !== fileSize - 8 || view.getUint32(16, true) !== 16 ||
      view.getUint16(20, true) !== 1 || view.getUint16(34, true) !== 16 ||
      (channels !== 1 && channels !== 2) || sampleRate < 8000 || sampleRate > SAMPLE_RATE ||
      view.getUint32(28, true) !== sampleRate * stride || view.getUint16(32, true) !== stride ||
      view.getUint32(40, true) !== size || size < 0 || size % stride) return null;
  return { channels, sampleRate, frames: size / stride, duration: size / stride / sampleRate };
}

function checkDuration(duration: number) {
  if (!Number.isFinite(duration) || duration < 0.1) throw new Error('The recording must be at least 0.1 seconds long.');
  if (duration > MAX_AUDIO_SECONDS) throw new Error('Trim the recording to ten minutes or less.');
}

/** No base64 or giant JSON strings. The 4-byte length counts UTF-8 bytes. */
export function audioUpload(metadata: object, wav: Blob) {
  const json = new TextEncoder().encode(JSON.stringify(metadata));
  if (json.byteLength > 65536) throw new Error('Shorten the track details before uploading.');
  if (wav.size > MAX_WAV_BYTES) throw new Error('The prepared WAV exceeds 110 MiB.');
  const prefix = new ArrayBuffer(4);
  new DataView(prefix).setUint32(0, json.byteLength, false);
  return new Blob([prefix, json, wav], { type: 'application/octet-stream' });
}

// decodeAudioData resamples to the context rate. Use a fixed offline clock so
// the playback device cannot downsample a mix, and keep common WAV native rates.
function importRate(bytes: ArrayBuffer) {
  if (bytes.byteLength >= 44) {
    const view = new DataView(bytes);
    if (view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57415645 && view.getUint32(12) === 0x666d7420) {
      const rate = view.getUint32(24, true);
      if ([8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, SAMPLE_RATE].includes(rate)) return rate;
    }
  }
  return SAMPLE_RATE;
}

export async function prepareAudio(file: File) {
  if (!file.size) throw new Error('This audio file is empty.');
  if (file.size > MAX_AUDIO_BYTES) throw new Error('Choose an audio file up to 220 MiB.');
  // Common case for WAV round trips. Do not copy or decode 115 MB into a
  // 230 MB Web Audio buffer just to re-encode the exact same PCM samples.
  const pcm = pcmHeader(await file.slice(0, 44).arrayBuffer(), file.size);
  if (pcm) {
    checkDuration(pcm.duration);
    const wav = file.slice(0, file.size, 'audio/wav');
    return { wav, duration: pcm.duration, channels: pcm.channels, sampleRate: pcm.sampleRate };
  }
  if (typeof OfflineAudioContext === 'undefined') {
    throw new Error('Audio processing is unavailable. Try a recent version of Safari, Chrome or Firefox.');
  }
  let decoded: AudioBuffer;
  try {
    const bytes = await file.arrayBuffer();
    const context = new OfflineAudioContext(2, 1, importRate(bytes));
    decoded = await context.decodeAudioData(bytes);
  } catch {
    throw new Error('Could not decode this track. Try a WAV, MP3 or M4A file supported by your browser.');
  }
  if (decoded.numberOfChannels > 2) throw new Error('Export a mono stem or a stereo mix from your recording software.');
  // The recorder requests stop at 10:00. A final timer tick or codec packet
  // can extend the stream slightly. Never shorten an imported file silently.
  const end = MAX_AUDIO_SECONDS * decoded.sampleRate;
  const frames = isLiveTake(file) && decoded.length <= end + 2 * decoded.sampleRate
    ? Math.min(decoded.length, end) : decoded.length;
  const duration = frames / decoded.sampleRate;
  checkDuration(duration);
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i).subarray(0, frames));
  return { wav: wavFile(channels, decoded.sampleRate), duration, channels: channels.length, sampleRate: decoded.sampleRate };
}
