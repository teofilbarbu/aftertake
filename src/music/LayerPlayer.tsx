import { useEffect, useRef, useState } from 'react';
import { Layers3, Play, Square, Volume2 } from 'lucide-react';
import { formatTime, MAX_AUDIO_SECONDS } from './audio';
import { previewTrack, type PreviewBlock } from './preview-track';

type LayerPlayerProps = { baseUrl: string; layerUrl: string; offsetMs?: number };

/** Both sources use one AudioContext clock. This is an audition, not a DAW editor. */
export default function LayerPlayer({ baseUrl, layerUrl, offsetMs = 0 }: LayerPlayerProps) {
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');
  const [baseVolume, setBaseVolume] = useState(0.7);
  const [layerVolume, setLayerVolume] = useState(0.9);
  const [elapsed, setElapsed] = useState(0);
  const [duration, setDuration] = useState(0);
  const contextRef = useRef<AudioContext | null>(null);
  const sourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const gainsRef = useRef<GainNode[]>([]);
  const generation = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const volumesRef = useRef([baseVolume, layerVolume]);
  volumesRef.current = [baseVolume, layerVolume];

  const stopSources = () => {
    if (timerRef.current !== null) clearInterval(timerRef.current);
    timerRef.current = null;
    sourcesRef.current.forEach(source => {
      source.onended = null;
      try { source.stop(); } catch { /* Already ended. */ }
      source.disconnect();
    });
    gainsRef.current.forEach(gain => gain.disconnect());
    sourcesRef.current = [];
    gainsRef.current = [];
  };

  useEffect(() => {
    setPlaying(false);
    setLoading(false);
    setError('');
    setElapsed(0);
    setDuration(0);
    return () => {
      generation.current++;
      abortRef.current?.abort();
      stopSources();
      const context = contextRef.current;
      contextRef.current = null;
      if (context && context.state !== 'closed') void context.close().catch(() => undefined);
    };
    // Resource references remain stable; changed inputs cancel pending ranges.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseUrl, layerUrl, offsetMs]);

  useEffect(() => {
    const now = contextRef.current?.currentTime ?? 0;
    gainsRef.current[0]?.gain.setTargetAtTime(baseVolume, now, 0.015);
    gainsRef.current[1]?.gain.setTargetAtTime(layerVolume, now, 0.015);
  }, [baseVolume, layerVolume]);

  const stop = () => {
    generation.current++;
    abortRef.current?.abort();
    stopSources();
    setLoading(false);
    setPlaying(false);
    setElapsed(0);
  };

  const play = async () => {
    if (loading || playing) return;
    const token = ++generation.current;
    setError('');
    setLoading(true);
    const fail = (cause: unknown) => {
      if (token !== generation.current) return;
      stop();
      setError(cause instanceof Error && cause.name !== 'EncodingError'
        ? cause.message : 'Your browser cannot play one of these tracks.');
    };
    try {
      if (typeof AudioContext === 'undefined') throw new Error('This browser cannot play both tracks together. You can listen to them separately.');
      const context = contextRef.current ?? new AudioContext();
      contextRef.current = context;
      await context.resume();
      if (token !== generation.current) return;
      const abort = new AbortController();
      abortRef.current = abort;
      const offset = Number.isFinite(offsetMs) ? Math.max(-MAX_AUDIO_SECONDS, Math.min(MAX_AUDIO_SECONDS, offsetMs / 1000)) : 0;
      const layerDelay = Math.max(0, offset);
      const tracks = await Promise.all([
        previewTrack(context, baseUrl, 0, abort.signal),
        previewTrack(context, layerUrl, Math.max(0, -offset), abort.signal),
      ]);
      if (token !== generation.current) return;
      const first = await Promise.all(tracks.map(track => track.next()));
      if (token !== generation.current) return;
      const total = Math.max(tracks[0].duration, layerDelay + tracks[1].duration);
      const startsAt = context.currentTime + 0.06;
      let remaining = 2;
      tracks.forEach((track, index) => {
        const gain = context.createGain();
        gain.gain.value = volumesRef.current[index];
        gain.connect(context.destination);
        gainsRef.current.push(gain);
        const origin = startsAt + (index === 1 ? layerDelay : 0);
        let queued = 0;
        let pending = false;
        let final = false;
        // At most the current block and the next one are scheduled per track.
        function prefetch() {
          if (final || pending || queued >= 2 || token !== generation.current) return;
          pending = true;
          void track.next().then(block => { pending = false; schedule(block); }).catch(fail);
        }
        function schedule(block: PreviewBlock) {
          if (token !== generation.current) return;
          const source = context.createBufferSource();
          source.buffer = block.buffer;
          source.connect(gain);
          const start = origin + block.time;
          // A slow range must never shift the rest of the track out of sync.
          const late = Math.max(0, context.currentTime - start);
          if (late + block.offset >= block.buffer.duration) {
            source.disconnect();
            throw new Error('The connection is too slow for a synced preview. Try again.');
          }
          final = block.final;
          queued++;
          sourcesRef.current.push(source);
          source.onended = () => {
            source.disconnect();
            sourcesRef.current = sourcesRef.current.filter(other => other !== source);
            queued--;
            if (token !== generation.current) return;
            if (final && queued === 0) {
              if (--remaining === 0) stop();
            } else prefetch();
          };
          source.start(start + late, block.offset + late);
          prefetch();
        }
        schedule(first[index]);
      });
      setDuration(total);
      setElapsed(0);
      setLoading(false);
      setPlaying(true);
      timerRef.current = setInterval(() => setElapsed(Math.max(0, Math.min(total, context.currentTime - startsAt))), 100);
    } catch (cause) {
      fail(cause);
    }
  };

  return <section className="layer-player" aria-label="Preview both tracks together">
    <div className="layer-player__heading"><Layers3 size={18} /><strong>Mix preview</strong><span>{formatTime(elapsed)}{duration > 0 ? ` / ${formatTime(duration)}` : ''}</span></div>
    <div className="layer-player__tracks">
      <label className="layer-player__track"><span><Volume2 size={15} />Original</span><input aria-label="Original volume" type="range" min="0" max="1" step="0.01" value={baseVolume} onChange={event => setBaseVolume(Number(event.target.value))} /><output>{Math.round(baseVolume * 100)}%</output></label>
      <label className="layer-player__track"><span><Volume2 size={15} />Added track</span><input aria-label="Added track volume" type="range" min="0" max="1" step="0.01" value={layerVolume} onChange={event => setLayerVolume(Number(event.target.value))} /><output>{Math.round(layerVolume * 100)}%</output></label>
    </div>
    {error && <p className="layer-player__error" role="alert">{error}</p>}
    <button className="button button-secondary" type="button" onClick={playing || loading ? stop : () => void play()}>
      {playing || loading ? <Square size={15} /> : <Play size={15} />}{loading ? 'Loading… Cancel' : playing ? 'Stop playback' : 'Play both tracks'}
    </button>
    {offsetMs !== 0 && <small className="layer-player__offset">Track offset {offsetMs > 0 ? '+' : ''}{offsetMs} ms</small>}
  </section>;
}
