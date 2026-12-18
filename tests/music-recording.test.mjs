import test from 'node:test';
import assert from 'node:assert/strict';
import { isLiveTake, markLiveTake } from '../src/music/live-take.ts';
import { createRecordingSession } from '../src/music/recording.ts';

// A deterministic lifecycle harness. It exercises real state/cancellation code,
// not a microphone or phone: device permissions and acoustic timing need hardware QA.
function harness({ pendingOpen = false, rejectOpen = false, deferredStart = false } = {}) {
  let clock = 0; let ticker; let callbacks; let signal; let interrupt; let openResolve;
  const states = []; const completed = []; const errors = []; const notices = []; const volumes = [];
  const stats = { opened: 0, captures: 0, stops: 0, disposed: 0, cancelledTimers: 0 };
  const resources = {
    capture(value) { callbacks = value; stats.captures++; if (!deferredStart) value.started(); },
    stop() { stats.stops++; },
    dispose() { stats.disposed++; },
    level: () => 0.42,
    volume: value => volumes.push(value),
  };
  const session = createRecordingSession({
    now: () => clock,
    tick(callback) { ticker = callback; return () => { ticker = undefined; stats.cancelledTimers++; }; },
    open(value, interrupted) {
      stats.opened++; signal = value; interrupt = interrupted;
      if (rejectOpen) return Promise.reject(new Error('Permission denied'));
      if (pendingOpen) return new Promise(resolve => { openResolve = resolve; });
      return Promise.resolve(resources);
    },
  }, {
    state: value => states.push(value),
    complete: value => completed.push(value),
    error: value => errors.push(value),
    notice: value => notices.push(value),
  });
  return {
    session, stats, states, completed, errors, notices, volumes,
    get state() { return states.at(-1); },
    get signal() { return signal; },
    advance(ms) { clock += ms; ticker?.(); },
    resolveOpen() { openResolve(resources); },
    interrupt(message) { interrupt(message); },
    emitStarted() { callbacks.started(); },
    emitFinished(blob = new Blob(['encoded microphone take'], { type: 'audio/webm' })) { callbacks.finished(blob); },
    emitFailure(error = new Error('Encoder stopped')) { callbacks.failed(error); },
  };
}

test('microphone acquisition requires start; countdown never captures early or twice', async () => {
  const h = harness(); assert.equal(h.stats.opened, 0);
  await h.session.start(); await h.session.start();
  assert.equal(h.stats.opened, 1); assert.equal(h.state.phase, 'countdown'); assert.equal(h.state.countdown, 3);
  h.advance(1000); assert.equal(h.state.countdown, 2); assert.equal(h.stats.captures, 0);
  h.advance(1000); assert.equal(h.state.countdown, 1); assert.equal(h.stats.captures, 0);
  h.advance(999); assert.equal(h.stats.captures, 0);
  h.advance(1); assert.equal(h.stats.captures, 1); assert.equal(h.state.phase, 'recording'); assert.equal(h.state.elapsed, 0);
  h.advance(1000); assert.equal(h.stats.captures, 1); assert.equal(h.state.elapsed, 1); assert.equal(h.state.level, 0.42);
  h.session.dispose();
});

test('cancellation while permission or decode is pending disposes late resources without capture', async () => {
  const h = harness({ pendingOpen: true }); const pending = h.session.start();
  assert.equal(h.state.phase, 'preparing'); h.session.dispose(); assert.equal(h.signal.aborted, true);
  const before = h.states.length; h.resolveOpen(); await pending;
  h.advance(10000);
  assert.equal(h.stats.disposed, 1); assert.equal(h.stats.captures, 0); assert.equal(h.states.length, before); assert.equal(h.errors.length, 0);
});

test('cancelling countdown releases resources and cancels its timer', async () => {
  const h = harness(); await h.session.start(); h.advance(1400); h.session.dispose(); h.session.dispose(); h.advance(5000);
  assert.equal(h.stats.disposed, 1); assert.equal(h.stats.cancelledTimers, 1); assert.equal(h.stats.captures, 0); assert.equal(h.completed.length, 0);
});

test('a hidden tab during countdown cancels instead of recording on return', async () => {
  const h = harness(); await h.session.start(); h.advance(1000); h.session.interrupt('Tab hidden'); h.advance(5000);
  assert.equal(h.state.phase, 'idle'); assert.equal(h.signal.aborted, true); assert.equal(h.stats.captures, 0);
  assert.equal(h.stats.disposed, 1); assert.match(h.errors[0].message, /Tab hidden/);
  await h.session.start(); assert.equal(h.stats.opened, 1); // a new explicit attempt is required
});

test('interruption while waiting for MediaRecorder start cannot resurrect capture', async () => {
  const h = harness({ deferredStart: true }); await h.session.start(); h.advance(3000);
  assert.equal(h.stats.captures, 1); assert.equal(h.state.phase, 'countdown');
  h.session.interrupt('Phone interrupted'); const before = h.states.length; h.emitStarted(); h.emitFinished();
  assert.equal(h.state.phase, 'idle'); assert.equal(h.states.length, before); assert.equal(h.completed.length, 0);
});

test('manual stop preserves a completed mic take and releases inputs', async () => {
  const h = harness(); await h.session.start(); h.advance(3000); h.advance(1500);
  h.session.stop(); h.session.stop(); assert.equal(h.state.phase, 'processing'); assert.equal(h.stats.stops, 1);
  h.emitFinished(); assert.equal(h.state.phase, 'ready'); assert.equal(h.state.elapsed, 1.5);
  assert.equal(h.completed.length, 1); assert.equal(h.stats.disposed, 1); assert.equal(h.stats.cancelledTimers, 1);
});

test('track-ended or hidden-tab interruption retains a valid partial take with notice', async () => {
  for (const message of ['Microphone ended', 'Tab hidden', 'Audio interrupted']) {
    const h = harness(); await h.session.start(); h.advance(3000); h.advance(2000); h.interrupt(message);
    assert.equal(h.stats.stops, 1); assert.equal(h.state.phase, 'processing'); assert.deepEqual(h.notices, [message]);
    h.emitFinished(); assert.equal(h.state.phase, 'ready'); assert.equal(h.completed.length, 1); assert.equal(h.stats.disposed, 1);
  }
});

test('ten minutes of capture excludes the count-in and stops once at the limit', async () => {
  const h = harness();
  await h.session.start();
  h.advance(3_000);
  h.advance(180_000);
  assert.equal(h.state.phase, 'recording');
  h.advance(419_999);
  assert.equal(h.stats.stops, 0);
  assert.equal(h.state.elapsed, 599.999);
  h.advance(1);
  assert.equal(h.state.phase, 'processing');
  assert.equal(h.state.elapsed, 600);
  h.advance(50_000);
  h.session.stop();
  h.emitFinished();
  assert.equal(h.stats.stops, 1);
  assert.equal(h.state.phase, 'ready');
  assert.equal(h.state.elapsed, 600);
  assert.equal(h.completed.length, 1);
  assert.equal(h.notices.length, 1);
  assert.match(h.notices[0], /10-minute limit/);
});

test('delayed timer clamps the displayed take at ten minutes and frees capture', async () => {
  const h = harness();
  await h.session.start();
  h.advance(3_000);
  h.advance(600_200);
  assert.equal(h.stats.stops, 1);
  assert.equal(h.state.elapsed, 600);
  h.emitFinished();
  assert.equal(h.stats.cancelledTimers, 1);
  assert.equal(h.stats.disposed, 1);
  assert.equal(h.state.elapsed, 600);
});

test('only an actual in-app take qualifies for trimming codec padding', () => {
  const take = new File(['recording'], 'aftertake-take-123.webm', { type: 'audio/webm' });
  assert.equal(isLiveTake(take), false);
  assert.equal(markLiveTake(take), take);
  assert.equal(isLiveTake(take), true);
  assert.equal(isLiveTake(new File([take], take.name, { type: take.type })), false);
});

test('empty and too-short takes never become usable previews', async () => {
  const empty = harness(); await empty.session.start(); empty.advance(3000); empty.advance(1000); empty.session.stop(); empty.emitFinished(new Blob([]));
  assert.equal(empty.state.phase, 'idle'); assert.equal(empty.completed.length, 0); assert.match(empty.errors[0].message, /empty/);
  const short = harness(); await short.session.start(); short.advance(3000); short.advance(50); short.session.stop(); short.emitFinished();
  assert.equal(short.state.phase, 'idle'); assert.equal(short.completed.length, 0); assert.match(short.errors[0].message, /too short/);
});

test('encoder failure releases capture; disposed late events are ignored', async () => {
  const h = harness(); await h.session.start(); h.advance(3000); h.advance(1000); h.emitFailure();
  assert.equal(h.state.phase, 'idle'); assert.equal(h.stats.disposed, 1); assert.equal(h.signal.aborted, true);
  h.session.dispose(); const before = h.states.length; h.emitStarted(); h.emitFinished(); h.emitFailure();
  assert.equal(h.states.length, before); assert.equal(h.completed.length, 0); assert.equal(h.errors.length, 1);
});

test('reference volume is clamped and applied without changing recording lifecycle', async () => {
  const h = harness(); h.session.setReferenceVolume(0.3); await h.session.start();
  h.session.setReferenceVolume(2); h.session.setReferenceVolume(-1); h.session.setReferenceVolume(Number.NaN);
  assert.deepEqual(h.volumes, [0.3, 1, 0, 0.7]); assert.equal(h.stats.captures, 0); h.session.dispose();
});

test('permission failure leaves no timer or phantom recording', async () => {
  const h = harness({ rejectOpen: true }); await h.session.start(); h.advance(10000);
  assert.equal(h.state.phase, 'idle'); assert.equal(h.errors.length, 1); assert.equal(h.stats.captures, 0); assert.equal(h.completed.length, 0);
});
