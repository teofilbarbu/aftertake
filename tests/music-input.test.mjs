import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_INPUT, listAudioInputs, openAudioInput } from '../src/music/audio-input.ts';
import { browserRecordingPlatform, recordingError } from '../src/music/recording-browser.ts';

// Simulated browser and USB interface. Signal routing and cleanup are exercised
// without asking for permission or listening to an actual microphone.
const signal = () => new AbortController().signal;
const usb = { deviceId: 'usb', label: 'USB Interface' };
const selected = { deviceId: usb.deviceId, channel: 'auto' };
function fakeStream(deviceId = 'usb', channelCount = 2) {
  const track = Object.assign(new EventTarget(), {
    label: usb.label, readyState: 'live', muted: false,
    stop() { this.readyState = 'ended'; },
    getSettings: () => ({ deviceId, channelCount }),
  });
  return { track, getTracks: () => [track], getAudioTracks: () => [track] };
}

test('devicechange refresh never opens hardware and lists unique audio inputs only', async () => {
  let inputs = [{ kind: 'audioinput', deviceId: '', label: '' }];
  const devices = { getUserMedia: () => assert.fail('Unexpected permission request'), enumerateDevices: () => inputs };
  assert.deepEqual(await listAudioInputs(devices, signal()), []);
  inputs = [
    { ...usb, kind: 'audiooutput' }, { ...usb, kind: 'videoinput' },
    { ...usb, kind: 'audioinput', deviceId: 'default' },
    { ...usb, kind: 'audioinput' }, { ...usb, kind: 'audioinput' },
    { kind: 'audioinput', deviceId: 'mic', label: 'Built-in' },
  ];
  assert.deepEqual(await listAudioInputs(devices, signal(), true), [usb, { deviceId: 'mic', label: 'Built-in' }]);
  inputs = [];
  assert.deepEqual(await listAudioInputs(devices, signal()), []);
});

test('explicit detection resolves labels while the probe is active and closes it even on failure', async () => {
  for (const fail of [false, true]) {
    const probe = fakeStream();
    let probed = false;
    const devices = {
      async getUserMedia(options) { assert.deepEqual(options, { audio: true }); probed = true; return probe; },
      async enumerateDevices() {
        if (!probed) return [{ kind: 'audioinput', deviceId: '', label: '' }];
        assert.equal(probe.track.readyState, 'live');
        if (fail) throw new Error('device list failed');
        return [{ kind: 'audioinput', ...usb }];
      },
    };
    const result = listAudioInputs(devices, signal(), true);
    if (fail) await assert.rejects(result, /list failed/);
    else assert.deepEqual(await result, [usb]);
    assert.equal(probe.track.readyState, 'ended');
  }
});

test('a late permission grant after cancellation cannot leave the microphone active', async () => {
  for (const discover of [true, false]) {
    const abort = new AbortController();
    const probe = fakeStream();
    const devices = {
      enumerateDevices: async () => [],
      getUserMedia() { abort.abort(); return Promise.resolve(probe); },
    };
    const result = discover ? listAudioInputs(devices, abort.signal, true) : openAudioInput(devices, selected, abort.signal);
    await assert.rejects(result, { name: 'AbortError' });
    assert.equal(probe.track.readyState, 'ended');
  }
});

test('recording requests the exact selected interface with speech processing disabled', async () => {
  for (const selection of [DEFAULT_INPUT, selected, { ...selected, channel: 'right' }]) {
    const stream = fakeStream();
    const devices = {
      async getUserMedia({ audio, video }) {
        assert.equal(video, undefined);
        assert.deepEqual(audio.deviceId, selection.deviceId ? { exact: 'usb' } : undefined);
        assert.deepEqual(audio.channelCount, selection.channel === 'auto' ? { ideal: 2 } : { exact: 2 });
        assert.equal(audio.echoCancellation, false);
        assert.equal(audio.noiseSuppression, false);
        assert.equal(audio.autoGainControl, false);
        return stream;
      },
    };
    assert.equal((await openAudioInput(devices, selection, signal())).stream, stream);
  }
});

test('a missing or unverifiable input cannot silently switch devices or record the wrong side', async () => {
  const cases = [
    [fakeStream('laptop'), selected, /selected input/],
    [fakeStream('usb', 1), { ...selected, channel: 'right' }, /channels/],
    [fakeStream('usb', 1), { ...selected, channel: 'left' }, /channels/],
    [fakeStream('usb', 1), { ...selected, channel: 'stereo' }, /channels/],
  ];
  for (const [stream, selection, pattern] of cases) {
    let calls = 0;
    await assert.rejects(openAudioInput({ getUserMedia: async () => { calls++; return stream; } }, selection, signal()), pattern);
    assert.equal(calls, 1);
    assert.equal(stream.track.readyState, 'ended');
  }
  const mono = fakeStream('laptop', 1);
  assert.equal((await openAudioInput({ getUserMedia: async () => mono }, DEFAULT_INPUT, signal())).channels, 1);
});

test('denial and unsupported channels provide English recovery guidance', () => {
  assert.match(recordingError(new DOMException('', 'NotAllowedError')), /Allow it/);
  assert.match(recordingError(new DOMException('', 'OverconstrainedError')), /select Auto/);
});

function browserHarness(t, { failWarmup = false, delayPlay = false } = {}) {
  function install(target, name, value) {
    const old = Object.getOwnPropertyDescriptor(target, name);
    Object.defineProperty(target, name, { value, configurable: true });
    t.after(() => { if (old) Object.defineProperty(target, name, old); else delete target[name]; });
  }
  const input = fakeStream();
  const output = fakeStream('mono', 1);
  const links = [];
  const node = name => ({
    name, connect(target, index = 0) { links.push([name, target.name, index]); },
    disconnect() {}, stop() {}, start() {},
  });
  const mono = { ...node('mono'), stream: output };
  const notices = [];
  let recorder, media;
  const gain = { value: 1, setTargetAtTime(value) { this.value = value; } };
  install(globalThis, 'Audio', class {
    playCalls = 0;
    paused = true;
    currentTime = 0;
    constructor() { media = this; }
    play() {
      this.playCalls++;
      this.paused = false;
      if (this.playCalls === 1) {
        assert.equal(gain.value, 0, 'silent priming during a user gesture');
        this.currentTime = 0.1;
        if (failWarmup) return Promise.reject(new Error('Media unavailable'));
      } else if (delayPlay) {
        return new Promise(resolve => { this.release = resolve; });
      }
      return Promise.resolve();
    }
    pause() { this.paused = true; this.onpause?.(); }
    removeAttribute(key) { delete this[key]; }
    load() { this.unloaded = !this.src; }
  });
  install(globalThis, 'window', { isSecureContext: true });
  install(navigator, 'mediaDevices', { getUserMedia: async () => input });
  install(globalThis, 'AudioContext', class extends EventTarget {
    state = 'running';
    destination = node('speakers');
    createGain() { return { ...node('original'), gain }; }
    createMediaStreamSource(stream) { assert.equal(stream, input); return node('input'); }
    createMediaStreamDestination() { return mono; }
    createChannelSplitter(count) { assert.equal(count, 2); return node('split'); }
    createAnalyser() { return node('meter'); }
    createMediaElementSource(element) { assert.equal(element, media); return node('backing'); }
    async resume() {}
    async close() { this.state = 'closed'; }
  });
  install(globalThis, 'fetch', () => assert.fail('Backing WAV should stream through the media element'));
  install(globalThis, 'MediaRecorder', class {
    static isTypeSupported() { return true; }
    constructor(stream) { this.stream = stream; this.state = 'inactive'; recorder = this; }
    start() { this.state = 'recording'; this.onstart(); }
    stop() { this.state = 'inactive'; }
  });
  return { input, output, links, mono, notices, gain, get media() { return media; }, get recorder() { return recorder; } };
}

for (const channel of ['auto', 'stereo', 'left', 'right']) {
  test(`browser capture routes ${channel} to the recording and keeps backing audio on speakers`, async t => {
    const h = browserHarness(t);
    const platform = browserRecordingPlatform('/reference.wav', { ...selected, channel });
    const resources = await platform.open(signal(), message => h.notices.push(message));
    assert.equal(h.media.playCalls, 1);
    assert.equal(h.media.currentTime, 0);
    assert.equal(h.media.paused, true);
    assert.equal(h.media.crossOrigin, 'anonymous');
    resources.volume(0.65);
    assert.equal(h.gain.value, 0.65);
    await new Promise((resolve, reject) => resources.capture({ started: resolve, failed: reject }));
    assert.equal(h.recorder.state, 'recording');
    assert.equal(h.media.playCalls, 2);
    assert.equal(h.media.paused, false);
    const picked = channel === 'left' || channel === 'right';
    const side = channel === 'right' ? 1 : 0;
    assert.equal(h.recorder.stream, picked ? h.output : h.input);
    assert.deepEqual(h.links, [
      ['original', 'speakers', 0], ['backing', 'original', 0],
      ...(picked ? [['input', 'split', 0], ['split', 'mono', side], ['split', 'meter', side]] : [['input', 'meter', 0]]),
    ]);
    if (picked) assert.equal(h.mono.channelCount, 1);
    h.input.track.dispatchEvent(new Event('ended'));
    assert.match(h.notices[0], /disconnected/);
    resources.dispose();
    assert.equal(h.media.unloaded, true);
    assert.equal(h.media.paused, true);
    assert.equal(h.input.track.readyState, 'ended');
    if (picked) assert.equal(h.output.track.readyState, 'ended');
    h.input.track.dispatchEvent(new Event('ended'));
    assert.equal(h.notices.length, 1);
  });
}

test('a stream that cannot prime releases both the input and the media element', async t => {
  const h = browserHarness(t, { failWarmup: true });
  const platform = browserRecordingPlatform('/reference.wav', selected);
  await assert.rejects(platform.open(signal(), assert.fail), /load the original/);
  assert.equal(h.input.track.readyState, 'ended');
  assert.equal(h.media.unloaded, true);
  assert.equal(h.recorder, undefined);
});

test('an aborted long reference cannot start the encoder after a delayed playback event', async t => {
  const h = browserHarness(t, { delayPlay: true });
  const platform = browserRecordingPlatform('/reference.wav', selected);
  const controller = new AbortController();
  const resources = await platform.open(controller.signal, assert.fail);
  let starts = 0;
  resources.capture({ started: () => { starts++; }, failed: assert.fail });
  assert.equal(h.recorder.state, 'inactive');
  controller.abort();
  h.media.release();
  await Promise.resolve();
  assert.equal(h.media.unloaded, true);
  assert.equal(h.input.track.readyState, 'ended');
  assert.equal(h.recorder.state, 'inactive');
  assert.equal(starts, 0);
});

test('stalling mid-take stops the session with a notice, but reaching the end of the backing is valid', async t => {
  const h = browserHarness(t);
  const platform = browserRecordingPlatform('/reference.wav', selected);
  const resources = await platform.open(signal(), message => {
    h.notices.push(message);
    resources.stop();
  });
  await new Promise((resolve, reject) => resources.capture({ started: resolve, failed: reject }));
  h.media.ended = true;
  h.media.onpause();
  assert.equal(h.notices.length, 0);
  h.media.ended = false;
  h.media.onwaiting();
  assert.equal(h.notices.length, 1);
  assert.match(h.notices[0], /backing track/);
  assert.equal(h.media.unloaded, true);
  assert.equal(h.recorder.state, 'inactive');
  assert.equal(h.input.track.readyState, 'ended');
  resources.dispose();
});

test('recording a new idea needs no backing stream', async t => {
  const h = browserHarness(t);
  const resources = await browserRecordingPlatform().open(signal(), assert.fail);
  await new Promise((resolve, reject) => resources.capture({ started: resolve, failed: reject }));
  assert.equal(h.recorder.stream, h.input);
  assert.equal(h.media, undefined);
  resources.stop();
  resources.dispose();
  assert.equal(h.input.track.readyState, 'ended');
});
