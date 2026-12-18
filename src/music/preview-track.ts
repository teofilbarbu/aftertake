import { MAX_AUDIO_SECONDS, pcmHeader } from './audio.ts';

export interface PreviewBlock {
  buffer: AudioBuffer;
  offset: number;
  time: number;
  final: boolean;
}

const unavailable = 'A preview track is unavailable. Try again.';
const blockSeconds = 8;

/** Keep the two PCM tracks on a common clock without retaining two complete
 * ten-minute Float32 buffers. Canonical PCM sources support exact byte ranges.
 * Compressed local takes need the browser's whole-file decoder instead. */
export async function previewTrack(context: AudioContext, url: string, skip: number, signal: AbortSignal) {
  async function fetchPart(range?: string) {
    const response = await fetch(url, { signal, headers: range ? { Range: range } : undefined });
    if (!response.ok) throw new Error(unavailable);
    return response;
  }

  const first = await fetchPart('bytes=0-43');
  let blob: Blob | undefined;
  let header: ArrayBuffer;
  let size: number;
  if (first.status === 206) {
    size = Number(first.headers.get('Content-Range')?.match(/^bytes 0-43\/(\d+)$/i)?.[1]);
    header = await first.arrayBuffer();
  } else {
    blob = await first.blob();
    size = blob.size;
    header = await blob.slice(0, 44).arrayBuffer();
  }
  const format = pcmHeader(header, size);
  const checkSkip = (duration: number) => {
    if (skip >= duration) throw new Error('This offset skips the entire track. Choose a smaller offset.');
  };
  if (!format) {
    const bytes = await (blob ?? await fetchPart()).arrayBuffer();
    const buffer = await context.decodeAudioData(bytes);
    checkSkip(buffer.duration);
    return {
      duration: buffer.duration - skip,
      next: async (): Promise<PreviewBlock> => ({ buffer, time: 0, offset: skip, final: true }),
    };
  }
  const { channels, sampleRate, frames, duration } = format;
  if (duration > MAX_AUDIO_SECONDS) throw new Error('A preview track is longer than ten minutes.');
  checkSkip(duration);
  const start = Math.round(skip * sampleRate);
  let frame = start;
  async function next(): Promise<PreviewBlock> {
    const count = Math.min(blockSeconds * sampleRate, frames - frame);
    const from = 44 + frame * channels * 2;
    const until = from + count * channels * 2;
    let bytes: ArrayBuffer;
    if (blob) {
      bytes = await blob.slice(from, until).arrayBuffer();
    } else {
      const part = await fetchPart(`bytes=${from}-${until - 1}`);
      if (part.status !== 206 || part.headers.get('Content-Range') !== `bytes ${from}-${until - 1}/${size}`) {
        await part.body?.cancel();
        throw new Error(unavailable);
      }
      bytes = await part.arrayBuffer();
    }
    signal.throwIfAborted();
    if (bytes.byteLength !== until - from || count <= 0) throw new Error(unavailable);
    const view = new DataView(bytes);
    const buffer = context.createBuffer(channels, count, sampleRate);
    for (let c = 0; c < channels; c++) {
      const out = buffer.getChannelData(c);
      for (let i = 0; i < count; i++) out[i] = view.getInt16(2 * (i * channels + c), true) / 32768;
    }
    const time = (frame - start) / sampleRate;
    frame += count;
    return { buffer, time, offset: 0, final: frame === frames };
  }
  return { duration: (frames - start) / sampleRate, next };
}
