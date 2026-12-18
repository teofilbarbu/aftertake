/**
 * Aftertake synthetic audio examples. These are procedurally composed demo
 * sketches, not recordings uploaded by real artists. No samples, recordings,
 * melodies, or third-party source audio are used. Deterministic and reproducible:
 * node scripts/generate-demo-audio.mjs
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const SR = 24_000;
const DURATION = 8;
const TAU = Math.PI * 2;
const output = fileURLToPath(new URL('../public/audio/demos/', import.meta.url));
await mkdir(output, { recursive: true });
const midi = note => 440 * 2 ** ((note - 69) / 12);
function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000 * 2 - 1;
  };
}

function createSketch(seed) {
  const samples = new Float64Array(SR * DURATION);
  const noise = random(seed);
  const add = (time, duration, sound) => {
    const start = Math.round(time * SR);
    const count = Math.round(duration * SR);
    for (let i = 0; i < count && start + i < samples.length; i++) {
      if (start + i >= 0) samples[start + i] += sound(i / SR, i / count);
    }
  };
  const note = (time, number, duration, volume, style = 'keys') => {
    const frequency = midi(number);
    add(time, duration, (t, phase) => {
      const attack = Math.min(1, t / (style === 'pad' ? 0.25 : 0.007));
      const release = Math.min(1, (1 - phase) * duration / (style === 'pad' ? 0.65 : 0.12));
      let tone;
      if (style === 'pad') {
        tone = (Math.sin(TAU * frequency * t) + 0.35 * Math.sin(TAU * frequency * 1.003 * t) + 0.13 * Math.sin(TAU * frequency * 2 * t)) / 1.48;
        return volume * tone * attack * release * (0.9 + 0.1 * Math.sin(TAU * 0.3 * t));
      }
      if (style === 'pluck') tone = Math.sin(TAU * frequency * t) + Math.exp(-t * 5) * (0.35 * Math.sin(TAU * frequency * 2 * t) + 0.15 * Math.sin(TAU * frequency * 3 * t));
      else if (style === 'bass') tone = Math.sin(TAU * frequency * t) + 0.15 * Math.sin(TAU * frequency * 2 * t);
      else if (style === 'guitar') tone = Math.tanh(1.4 * (Math.sin(TAU * frequency * t) + 0.3 * Math.sin(TAU * frequency * 3 * t))) * 0.8;
      else tone = Math.sin(TAU * frequency * t + 1.3 * Math.exp(-t * 5) * Math.sin(TAU * frequency * 2 * t));
      return volume * tone * attack * release * Math.exp(-t * (style === 'bass' ? 1.3 : style === 'guitar' ? 2 : 2.9));
    });
  };
  const kick = (time, volume = 0.22) => add(time, 0.28, t => volume * Math.sin(TAU * (46 * t + 4 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 19) * Math.min(1, t * 1000));
  const snare = (time, volume = 0.07) => add(time, 0.15, t => volume * (noise() * 0.7 + Math.sin(TAU * 175 * t) * 0.3) * Math.exp(-t * 33) * Math.min(1, t * 900));
  const hat = (time, volume = 0.025) => add(time, 0.045, t => volume * noise() * Math.exp(-t * 85) * Math.min(1, t * 1500));
  return { samples, note, kick, snare, hat };
}

const sketches = {
  midnight: () => {
    const s = createSketch(101);
    // A soft extended-harmony keys sketch, two bars at 90 BPM.
    const chords = [[53, 60, 64, 69], [57, 60, 64, 67], [50, 57, 60, 65], [55, 59, 62, 69]];
    chords.forEach((chord, bar) => {
      chord.forEach((n, i) => s.note(bar * 2 + i * 0.014, n, 1.95, 0.065));
      s.note(bar * 2, chord[0] - 12, 0.85, 0.15, 'bass');
      s.note(bar * 2 + 1.35, chord[0] - 5, 0.55, 0.085, 'bass');
      s.kick(bar * 2 + 0.02, 0.15); s.snare(bar * 2 + 1.02, 0.045);
      for (let i = 0; i < 6; i++) s.hat(bar * 2 + i / 3 + (i % 2 ? 0.025 : 0), 0.013);
    });
    [76, 74, 72, 69, 71].forEach((n, i) => s.note(0.35 + i * 1.32, n, 0.7, 0.045, 'pluck'));
    return s.samples;
  },
  orbit: () => {
    const s = createSketch(202);
    const chords = [[57, 60, 64, 71], [53, 57, 60, 64], [60, 64, 67, 71], [55, 59, 62, 69]];
    for (let step = 0; step < 32; step++) {
      const chord = chords[Math.floor(step / 8)];
      s.note(step * 0.25, chord[[0, 2, 1, 3][step % 4]] + 12, 0.3, step % 4 === 0 ? 0.075 : 0.05, 'pluck');
      if (step % 2 === 0) s.kick(step * 0.25, 0.19);
      if (step % 4 === 2) s.snare(step * 0.25, 0.065);
      s.hat(step * 0.25 + 0.125, 0.022);
      if (step % 4 === 0) s.note(step * 0.25, chord[0] - 12, 0.42, 0.12, 'bass');
    }
    return s.samples;
  },
  window: () => {
    const s = createSketch(303);
    const chords = [[62, 66, 69, 73], [59, 62, 66, 69], [55, 59, 62, 69], [57, 61, 64, 71]];
    chords.forEach((chord, bar) => {
      [0, 2, 1, 3, 2, 1, 0, 3].forEach((index, i) => s.note(bar * 2 + i * 0.25, chord[index], 0.75, 0.12 - (i % 2) * 0.03, 'pluck'));
      s.note(bar * 2, chord[0] - 12, 1.7, 0.11, 'bass');
      s.hat(bar * 2 + 0.5, 0.012); s.hat(bar * 2 + 1.5, 0.012);
    });
    return s.samples;
  },
  tide: () => {
    const s = createSketch(404);
    const chords = [[48, 55, 58, 62], [51, 58, 62, 65], [56, 60, 63, 67], [55, 59, 62, 65]];
    chords.forEach((chord, bar) => {
      chord.forEach(n => s.note(bar * 2 + 0.08, n + 12, 1.75, 0.055, 'pad'));
      s.note(bar * 2, chord[0] - 12, 0.75, 0.16, 'bass');
      s.note(bar * 2 + 1.5, chord[0], 0.42, 0.10, 'bass');
      s.kick(bar * 2, 0.22); s.kick(bar * 2 + 1.35, 0.13); s.snare(bar * 2 + 1.02, 0.07);
      [0, 0.33, 0.69, 1, 1.33, 1.69, 1.85].forEach((t, i) => s.hat(bar * 2 + t, i % 2 ? 0.014 : 0.026));
      s.note(bar * 2 + 0.69, chord[3] + 12, 0.55, 0.055);
    });
    return s.samples;
  },
  dusk: () => {
    const s = createSketch(505);
    [[52, 59, 66, 71], [48, 55, 62, 67]].forEach((chord, bar) => {
      chord.forEach((n, i) => s.note(bar * 4 + i * 0.08, n, 4.5, 0.075, 'pad'));
      [0.4, 1.7, 2.8].forEach((t, i) => {
        s.note(bar * 4 + t, chord[(i + 1) % 4] + 12, 1.7, 0.06, 'pluck');
        s.note(bar * 4 + t + 0.42, chord[(i + 1) % 4] + 12, 1.5, 0.024, 'pluck');
      });
    });
    return s.samples;
  },
  static: () => {
    const s = createSketch(606);
    [[52, 59, 64], [55, 62, 67], [50, 57, 62], [48, 55, 60]].forEach((chord, bar) => {
      [0, 0.75, 1, 1.5].forEach((t, hit) => chord.forEach((n, i) => s.note(bar * 2 + t + i * 0.009, n, 0.7, hit === 0 ? 0.075 : 0.05, 'guitar')));
      s.note(bar * 2, chord[0] - 12, 0.8, 0.13, 'bass');
      s.note(bar * 2 + 1, chord[0] - 12, 0.7, 0.13, 'bass');
      s.kick(bar * 2, 0.2); s.kick(bar * 2 + 1.25, 0.16);
      s.snare(bar * 2 + 0.5, 0.075); s.snare(bar * 2 + 1.5, 0.075);
      for (let i = 0; i < 8; i++) s.hat(bar * 2 + i * 0.25, i % 2 ? 0.015 : 0.027);
    });
    return s.samples;
  },
};

function encodeWav(samples) {
  const wav = Buffer.alloc(44 + samples.length * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVE', 8);
  wav.write('fmt ', 12); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22); wav.writeUInt32LE(SR, 24); wav.writeUInt32LE(SR * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36);
  wav.writeUInt32LE(samples.length * 2, 40);
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  const gain = Math.min(1, 0.62 / peak);
  for (let i = 0; i < samples.length; i++) {
    const fade = Math.min(1, i / (SR * 0.025), (samples.length - 1 - i) / (SR * 0.18));
    wav.writeInt16LE(Math.round(Math.tanh(samples[i] * gain) * fade * 32767), 44 + i * 2);
  }
  return wav;
}

for (const [name, compose] of Object.entries(sketches)) {
  const data = encodeWav(compose());
  await writeFile(path.join(output, `${name}.wav`), data);
  console.log(`${name}.wav · ${DURATION}s · mono ${SR}Hz PCM16 · ${data.length} bytes`);
}
