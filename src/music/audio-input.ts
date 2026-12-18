export type InputChannel = 'auto' | 'left' | 'right' | 'stereo';
export type InputSelection = { deviceId: string; channel: InputChannel };
export type AudioInput = { deviceId: string; label: string };
export const DEFAULT_INPUT: InputSelection = { deviceId: '', channel: 'auto' };

export const INPUT_LOST = 'The selected input disconnected. Reconnect it or choose another input.';

function assertActive(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
}

/** Never probe hardware on mount or on a devicechange event. Browsers can hide
 * device names until a stream is open, even after granting permission once. */
export async function listAudioInputs(devices: MediaDevices, signal: AbortSignal, requestAccess = false): Promise<AudioInput[]> {
  assertActive(signal);
  const read = async () => {
    const all = await devices.enumerateDevices();
    assertActive(signal);
    return all.filter(item => item.kind === 'audioinput');
  };
  let inputs = await read();
  if (requestAccess && (!inputs.length || inputs.some(item => !item.deviceId || !item.label))) {
    const probe = await devices.getUserMedia({ audio: true });
    const close = () => probe.getTracks().forEach(track => track.stop());
    signal.addEventListener('abort', close, { once: true });
    try {
      assertActive(signal);
      inputs = await read();
    } finally {
      signal.removeEventListener('abort', close);
      close();
    }
  }
  // An empty ID is a privacy placeholder. "default" is already in the UI.
  const result = new Map<string, AudioInput>();
  for (const { deviceId, label } of inputs) {
    if (!deviceId || deviceId === 'default' || result.has(deviceId)) continue;
    result.set(deviceId, { deviceId, label: label || `Audio input ${result.size + 1}` });
  }
  return [...result.values()];
}

export async function openAudioInput(devices: MediaDevices, selection: InputSelection, signal: AbortSignal) {
  assertActive(signal);
  const { deviceId, channel } = selection;
  // An explicit side needs a real pair, never a browser-provided mono mix.
  // Never retry on a different device, or silently downmix the wrong source.
  const stream = await devices.getUserMedia({
    audio: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      channelCount: channel === 'auto' ? { ideal: 2 } : { exact: 2 },
      echoCancellation: false, noiseSuppression: false, autoGainControl: false,
    },
  });
  try {
    assertActive(signal);
    const track = stream.getAudioTracks()[0];
    if (track?.readyState !== 'live') throw new Error(INPUT_LOST);
    const settings = track.getSettings?.();
    if (deviceId && settings?.deviceId !== deviceId) {
      throw new Error('The browser could not confirm the selected input. Refresh the list or choose System default.');
    }
    const channels = settings?.channelCount;
    if (channel !== 'auto' && channels !== 2) {
      throw new Error('The browser could not confirm those channels. Select Auto or check the interface settings.');
    }
    return { stream, channels, label: track.label || 'Audio input' };
  } catch (error) {
    stream.getTracks().forEach(track => track.stop());
    throw error;
  }
}

/** A single instrument plugged into one side of an interface should play
 * centered. The splitter feeds only that side into a new mono recording bus.
 * No recording node connects to speakers or receives the backing track. */
export function routeAudioInput(context: AudioContext, stream: MediaStream, channels: number | undefined, channel: InputChannel) {
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.7;
  let splitter: ChannelSplitterNode | undefined;
  let mono: MediaStreamAudioDestinationNode | undefined;
  const disconnect = () => {
    source.disconnect();
    splitter?.disconnect();
    analyser.disconnect();
    mono?.stream.getTracks().forEach(track => track.stop());
    mono?.disconnect();
  };
  try {
    if ((channel === 'left' || channel === 'right') && channels && channels >= 2) {
      splitter = context.createChannelSplitter(2);
      mono = context.createMediaStreamDestination();
      mono.channelCount = 1;
      const side = channel === 'left' ? 0 : 1;
      source.connect(splitter);
      splitter.connect(mono, side);
      splitter.connect(analyser, side);
    } else {
      source.connect(analyser);
    }
    return { stream: mono?.stream ?? stream, analyser, disconnect };
  } catch (error) {
    disconnect();
    throw error;
  }
}
