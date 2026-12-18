import { MAX_AUDIO_SECONDS } from './audio.ts';

export type RecordingPhase = 'idle' | 'preparing' | 'countdown' | 'recording' | 'processing' | 'ready';
export type RecordingSnapshot = { phase: RecordingPhase; countdown: number; elapsed: number; level: number };
export type CaptureCallbacks = { started: () => void; finished: (blob: Blob) => void; failed: (error: unknown) => void };
export type CaptureResources = {
  capture: (callbacks: CaptureCallbacks) => void;
  stop: () => void;
  dispose: () => void;
  level: () => number;
  volume: (value: number) => void;
};
export type RecordingPlatform = {
  open: (signal: AbortSignal, interrupted: (message: string) => void) => Promise<CaptureResources>;
  now: () => number;
  tick: (callback: () => void) => () => void;
};
type SessionCallbacks = {
  state: (state: RecordingSnapshot) => void;
  complete: (blob: Blob) => void;
  error: (error: unknown) => void;
  notice: (message: string) => void;
};

/** One deliberate recording attempt. Platform injection makes cancellation races testable. */
export function createRecordingSession(platform: RecordingPlatform, callbacks: SessionCallbacks) {
  let snapshot: RecordingSnapshot = { phase: 'idle', countdown: 3, elapsed: 0, level: 0 };
  let resources: CaptureResources | null = null;
  let stopTick: (() => void) | null = null;
  let disposed = false;
  let attempted = false;
  let captureRequested = false;
  let startedAt = 0;
  let countdownAt = 0;
  let volume = 0.7;
  const abort = new AbortController();
  const update = (patch: Partial<RecordingSnapshot>) => {
    if (disposed) return;
    snapshot = { ...snapshot, ...patch };
    callbacks.state(snapshot);
  };
  const release = () => {
    stopTick?.(); stopTick = null;
    resources?.dispose(); resources = null;
  };
  const fail = (error: unknown) => {
    if (disposed) return;
    release(); abort.abort();
    update({ phase: 'idle', countdown: 3, elapsed: 0, level: 0 });
    callbacks.error(error);
  };
  const stop = (message?: string) => {
    if (disposed || snapshot.phase !== 'recording') return;
    if (message) callbacks.notice(message);
    update({ phase: 'processing', elapsed: Math.max(0, Math.min(MAX_AUDIO_SECONDS, (platform.now() - startedAt) / 1000)), level: 0 });
    stopTick?.(); stopTick = null;
    try { resources?.stop(); } catch (error) { fail(error); }
  };
  const interrupt = (message: string) => {
    if (disposed) return;
    if (snapshot.phase === 'recording') { stop(message); return; }
    if (snapshot.phase === 'preparing' || snapshot.phase === 'countdown') {
      fail(new Error(message));
    }
  };
  const beginCapture = () => {
    if (disposed || abort.signal.aborted || captureRequested || !resources) return;
    captureRequested = true;
    try {
      resources.capture({
        started() {
          if (disposed || abort.signal.aborted) return;
          startedAt = platform.now();
          update({ phase: 'recording', countdown: 0, elapsed: 0 });
        },
        finished(blob) {
          if (disposed || abort.signal.aborted) return;
          const duration = snapshot.phase === 'processing' ? snapshot.elapsed : Math.max(0, (platform.now() - startedAt) / 1000);
          release();
          if (!blob.size) { fail(new Error('The recording is empty. Try another take.')); return; }
          if (duration < 0.1) { fail(new Error('This take is too short. Record at least one second before stopping.')); return; }
          update({ phase: 'ready', elapsed: Math.min(MAX_AUDIO_SECONDS, duration), level: 0 });
          callbacks.complete(blob);
        },
        failed: fail,
      });
    } catch (error) { fail(error); }
  };
  const tick = () => {
    if (disposed || !resources) return;
    const level = Math.max(0, Math.min(1, resources.level()));
    if (snapshot.phase === 'countdown') {
      const remaining = Math.max(0, 3 - (platform.now() - countdownAt) / 1000);
      update({ countdown: Math.max(1, Math.ceil(remaining)), level });
      if (remaining === 0) beginCapture();
    } else if (snapshot.phase === 'recording') {
      const elapsed = Math.max(0, (platform.now() - startedAt) / 1000);
      update({ elapsed: Math.min(MAX_AUDIO_SECONDS, elapsed), level });
      if (elapsed >= MAX_AUDIO_SECONDS) {
        stop(`You reached the ${MAX_AUDIO_SECONDS / 60}-minute limit. Listen to your take before sharing.`);
      }
    }
  };
  return {
    async start() {
      if (attempted || disposed) return;
      attempted = true;
      update({ phase: 'preparing' });
      try {
        const opened = await platform.open(abort.signal, interrupt);
        if (disposed || abort.signal.aborted) { opened.dispose(); return; }
        resources = opened; resources.volume(volume);
        countdownAt = platform.now();
        update({ phase: 'countdown', countdown: 3 });
        stopTick = platform.tick(tick);
      } catch (error) { if (!disposed && !abort.signal.aborted) fail(error); }
    },
    stop: () => stop(),
    interrupt,
    setReferenceVolume(value: number) {
      volume = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.7;
      resources?.volume(volume);
    },
    dispose() {
      if (disposed) return;
      disposed = true; abort.abort(); release();
    },
  };
}

export type RecordingSession = ReturnType<typeof createRecordingSession>;
