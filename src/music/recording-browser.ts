import { MAX_AUDIO_BYTES } from './audio.ts';
import { DEFAULT_INPUT, INPUT_LOST, openAudioInput, routeAudioInput, type InputSelection } from './audio-input.ts';
import type { CaptureCallbacks, CaptureResources, RecordingPlatform } from './recording';

export function recordingUnavailable(): string {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    return 'Use HTTPS or localhost to access a microphone or interface. On iPhone, open the HTTPS link in Safari. You can also upload a file.';
  }
  if (typeof MediaRecorder === 'undefined' || typeof AudioContext === 'undefined') {
    return 'Live recording requires a recent version of Safari, Chrome or Firefox. You can also upload a file.';
  }
  return '';
}

export function recordingError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') return 'Microphone access is blocked. Allow it in your browser and system settings, then try again or upload a file.';
    if (error.name === 'NotFoundError') return 'No audio input found. Connect a microphone or interface, then refresh inputs.';
    if (error.name === 'NotReadableError') return 'The input is busy or unavailable. Close other apps using it and try again.';
    if (error.name === 'OverconstrainedError') {
      return 'That input or channel pair is unavailable. Refresh inputs, check system settings or select Auto.';
    }
    return 'Could not start audio. Try again or upload a file.';
  }
  return error instanceof Error ? error.message : 'Could not start recording. Try again or upload a file.';
}

export function browserRecordingPlatform(
  referenceUrl?: string,
  selection: InputSelection = DEFAULT_INPUT,
  onInput?: (description: string) => void,
): RecordingPlatform {
  return {
    now: () => performance.now(),
    tick: callback => { const timer = setInterval(callback, 50); return () => clearInterval(timer); },
    async open(signal, interrupted): Promise<CaptureResources> {
      const unavailable = recordingUnavailable();
      if (unavailable) throw new Error(unavailable);
      // Called synchronously from the explicit click, before permission/playback awaits.
      const context = new AudioContext({ latencyHint: 'interactive' });
      const resumed = context.resume().then(() => null, () => new Error('Audio could not start. Try recording again.'));
      let stream: MediaStream | null = null;
      let recorder: MediaRecorder | null = null;
      let input: ReturnType<typeof routeAudioInput> | undefined;
      let original: HTMLAudioElement | null = null;
      let source: MediaElementAudioSourceNode | null = null;
      const originalGain = context.createGain();
      originalGain.connect(context.destination);
      let disposed = false;
      let intentionalStop = false;
      let watchingContext = false;
      const ended = () => { if (!intentionalStop) interrupted('The input disconnected. Check your take before continuing.'); };
      const muted = () => { if (!intentionalStop) interrupted('The input was muted. Recording stopped to avoid a silent take.'); };
      const contextChanged = () => {
        if (watchingContext && !intentionalStop && context.state !== 'running') interrupted('Audio was interrupted. Check your take before sharing.');
      };
      // Stream the backing WAV with native range requests. A ten-minute stereo
      // recording otherwise holds another ~230 MB of decoded samples in JS.
      const primeOriginal = async (url: string) => {
        try {
          const media = original = new Audio();
          media.crossOrigin = 'anonymous';
          media.preload = 'auto';
          originalGain.gain.value = 0;
          source = context.createMediaElementSource(media);
          source.connect(originalGain);
          media.src = url;
          // Unlock playback in the same gesture as the microphone. The silent
          // warm-up ends before the count-in and never feeds the recording bus.
          await media.play();
          if (!disposed) {
            media.pause();
            media.currentTime = 0;
          }
          return null;
        } catch {
          return new Error('Could not load the original idea. Check your connection and allow audio playback.');
        }
      };
      const stopOriginal = () => {
        if (!original) return;
        original.onerror = null;
        original.onwaiting = null;
        original.onpause = null;
        original.pause();
        original.removeAttribute('src');
        original.load();
        original = null;
        source?.disconnect(); source = null;
      };
      const stopInputs = () => {
        intentionalStop = true;
        stopOriginal();
        stream?.getTracks().forEach(track => {
          track.removeEventListener('ended', ended); track.removeEventListener('mute', muted); track.stop();
        });
      };
      const dispose = () => {
        if (disposed) return;
        disposed = true; signal.removeEventListener('abort', dispose);
        context.removeEventListener('statechange', contextChanged);
        if (recorder) {
          recorder.ondataavailable = null; recorder.onstart = null; recorder.onstop = null; recorder.onerror = null;
          if (recorder.state !== 'inactive') recorder.stop();
        }
        stopInputs(); input?.disconnect(); originalGain.disconnect();
        if (context.state !== 'closed') void context.close().catch(() => undefined);
      };
      signal.addEventListener('abort', dispose, { once: true });
      try {
        const primed = referenceUrl ? primeOriginal(referenceUrl) : null;
        const acquired = await openAudioInput(navigator.mediaDevices, selection, signal);
        if (disposed || signal.aborted) { acquired.stream.getTracks().forEach(track => track.stop()); throw new DOMException('Cancelled', 'AbortError'); }
        stream = acquired.stream;
        stream.getTracks().forEach(track => { track.addEventListener('ended', ended); track.addEventListener('mute', muted); });
        // Trigger the second resume before awaiting the first one: capture can
        // change Safari's audio session while the first resume promise is pending.
        const resumedAfterCapture = context.resume().then(() => null, () => new Error('The input is connected but audio could not start. Try another take.'));
        const resumeError = await resumed;
        if (resumeError) throw resumeError;
        // Safari can change/suspend its audio session as capture permission resolves.
        // Resume again after acquisition, while still keeping the explicit-click unlock.
        const captureResumeError = await resumedAfterCapture;
        if (captureResumeError) throw captureResumeError;
        const referenceError = await primed;
        if (referenceError) throw referenceError;
        if (disposed || signal.aborted) throw new DOMException('Cancelled', 'AbortError');
        if (context.state !== 'running') throw new Error('Audio is paused. Return to the app and start a new take.');
        if (!stream.getAudioTracks().some(track => track.readyState === 'live' && !track.muted)) throw new Error(INPUT_LOST);
        input = routeAudioInput(context, stream, acquired.channels, selection.channel);
        const { analyser } = input;
        const mode = selection.channel === 'left' ? '1 · Left mono' : selection.channel === 'right' ? '2 · Right mono'
          : acquired.channels === 2 ? 'Stereo' : acquired.channels === 1 ? 'Mono' : 'Auto';
        onInput?.(`${acquired.label} · ${mode}`);
        const samples = new Float32Array(analyser.fftSize);
        const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].find(type => MediaRecorder.isTypeSupported(type));
        // Only the input bus enters MediaRecorder. The reference goes to headphones.
        const stereo = input.stream === stream && acquired.channels === 2;
        recorder = new MediaRecorder(input.stream, { audioBitsPerSecond: stereo ? 256_000 : 128_000, ...(mimeType ? { mimeType } : {}) });
        const captureRecorder = recorder;
        watchingContext = true; context.addEventListener('statechange', contextChanged);
        return {
          dispose,
          volume(value) { if (!disposed) originalGain.gain.setTargetAtTime(value, context.currentTime, 0.015); },
          level() {
            if (disposed) return 0;
            analyser.getFloatTimeDomainData(samples);
            let power = 0; for (const sample of samples) power += sample * sample;
            const rms = Math.sqrt(power / samples.length);
            return Math.max(0, Math.min(1, (20 * Math.log10(Math.max(rms, 0.000001)) + 60) / 60));
          },
          capture(callbacks: CaptureCallbacks) {
            if (disposed || context.state !== 'running') throw new Error('Audio was interrupted. Start a new take.');
            const chunks: Blob[] = []; let bytes = 0;
            captureRecorder.ondataavailable = event => {
              if (!event.data.size || disposed) return;
              bytes += event.data.size;
              if (bytes > MAX_AUDIO_BYTES) { callbacks.failed(new Error('This recording exceeds the file size limit. Try a shorter take.')); return; }
              chunks.push(event.data);
            };
            captureRecorder.onstart = () => {
              if (!disposed && !intentionalStop) callbacks.started();
            };
            captureRecorder.onstop = () => {
              if (disposed) return;
              stopInputs();
              callbacks.finished(new Blob(chunks, { type: captureRecorder.mimeType || chunks[0]?.type || 'audio/webm' }));
            };
            captureRecorder.onerror = () => callbacks.failed(new Error('Your browser interrupted recording. Try a new take or upload a file.'));
            const start = () => {
              if (disposed || intentionalStop) return;
              if (original) {
                const stalled = () => {
                  if (!intentionalStop && original && !original.ended) {
                    interrupted('The backing track was interrupted. Check your take before continuing.');
                  }
                };
                original.onerror = stalled;
                original.onwaiting = stalled;
                original.onpause = stalled;
              }
              captureRecorder.start(250);
            };
            // Wait for playback before starting the microphone encoder. A
            // canceled attempt must never restart on a delayed play event.
            if (original) {
              void original.play().then(start).catch(() => {
                if (!disposed && !intentionalStop) callbacks.failed(new Error('Could not start playback and recording. Try again.'));
              });
            } else start();
          },
          stop() {
            intentionalStop = true;
            if (captureRecorder.state !== 'inactive') captureRecorder.stop();
            stopInputs();
          },
        };
      } catch (error) { dispose(); throw error; }
    },
  };
}
