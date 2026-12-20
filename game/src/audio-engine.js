// Procedural sound: a radial engine whose pitch follows RPM, wind rush with airspeed, stall horn,
// ring chimes, splashes, crash thuds, UI clicks and a gentle island music loop, all synthesised.
import { createSeededRandom } from './rng.js';

function createNoiseBuffer(ctx, seconds = 2) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const rng = createSeededRandom(99);
  let brown = 0;
  for (let i = 0; i < data.length; i++) {
    brown = (brown + 0.02 * (rng.next() * 2 - 1)) / 1.02;
    data[i] = brown * 3.5;
  }
  return buffer;
}

function loopingNoise(ctx, buffer) {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  src.start();
  return src;
}

export function createAudioEngine() {
  return { ctx: null, muted: false, started: false, musicStep: 0, nextMusicTime: 0, rng: createSeededRandom(2026) };
}

export function startAudioEngine(audio) {
  if (audio.started) {
    if (audio.ctx.state === 'suspended') audio.ctx.resume();
    return;
  }
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return;
  const ctx = new AudioCtor();
  audio.ctx = ctx;
  audio.started = true;
  audio.master = ctx.createGain();
  audio.master.gain.value = audio.muted ? 0 : 0.8;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -12;
  audio.master.connect(limiter).connect(ctx.destination);
  audio.noise = createNoiseBuffer(ctx);

  // Engine: two detuned oscillators chopped by a firing-rate amplitude pulse, through a lowpass.
  const engineFilter = ctx.createBiquadFilter();
  engineFilter.type = 'lowpass';
  engineFilter.frequency.value = 700;
  audio.engineGain = ctx.createGain();
  audio.engineGain.gain.value = 0;
  engineFilter.connect(audio.engineGain).connect(audio.master);
  audio.engineOscA = ctx.createOscillator();
  audio.engineOscA.type = 'sawtooth';
  audio.engineOscB = ctx.createOscillator();
  audio.engineOscB.type = 'square';
  const pulse = ctx.createGain();
  audio.firingLfo = ctx.createOscillator();
  audio.firingLfo.type = 'square';
  const lfoDepth = ctx.createGain();
  lfoDepth.gain.value = 0.35;
  audio.firingLfo.connect(lfoDepth).connect(pulse.gain);
  pulse.gain.value = 0.65;
  audio.engineOscA.connect(pulse);
  audio.engineOscB.connect(pulse);
  pulse.connect(engineFilter);
  const rumble = loopingNoise(ctx, audio.noise);
  const rumbleFilter = ctx.createBiquadFilter();
  rumbleFilter.type = 'lowpass';
  rumbleFilter.frequency.value = 180;
  audio.rumbleGain = ctx.createGain();
  rumble.connect(rumbleFilter).connect(audio.rumbleGain).connect(engineFilter);
  for (const o of [audio.engineOscA, audio.engineOscB, audio.firingLfo]) o.start();
  audio.engineFilter = engineFilter;

  const wind = loopingNoise(ctx, audio.noise);
  audio.windFilter = ctx.createBiquadFilter();
  audio.windFilter.type = 'bandpass';
  audio.windFilter.Q.value = 0.6;
  audio.windGain = ctx.createGain();
  audio.windGain.gain.value = 0;
  wind.connect(audio.windFilter).connect(audio.windGain).connect(audio.master);

  audio.hornGain = ctx.createGain();
  audio.hornGain.gain.value = 0;
  const horn = ctx.createOscillator();
  horn.type = 'square';
  horn.frequency.value = 440;
  const hornFilter = ctx.createBiquadFilter();
  hornFilter.frequency.value = 1500;
  horn.connect(hornFilter).connect(audio.hornGain).connect(audio.master);
  horn.start();

  audio.musicBus = ctx.createGain();
  audio.musicBus.gain.value = 0.11;
  const echo = ctx.createDelay(1.5);
  echo.delayTime.value = 0.56;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.35;
  const echoFilter = ctx.createBiquadFilter();
  echoFilter.frequency.value = 2200;
  audio.musicBus.connect(audio.master);
  audio.musicBus.connect(echo);
  echo.connect(echoFilter).connect(feedback).connect(echo);
  echoFilter.connect(audio.master);
  audio.nextMusicTime = ctx.currentTime + 0.2;
}

export function setAudioMuted(audio, muted) {
  audio.muted = muted;
  if (audio.master) audio.master.gain.setTargetAtTime(muted ? 0 : 0.8, audio.ctx.currentTime, 0.05);
}

export function updateFlightAudio(audio, sim, inFlight) {
  if (!audio.started) return;
  const t = audio.ctx.currentTime;
  const rpm = sim.engine.rpm;
  const firing = Math.max(rpm, 120) / 60 * 3.5;
  audio.engineOscA.frequency.setTargetAtTime(firing, t, 0.05);
  audio.engineOscB.frequency.setTargetAtTime(firing * 0.5 * 1.01, t, 0.05);
  audio.firingLfo.frequency.setTargetAtTime(Math.max(rpm, 120) / 60 * 1.5, t, 0.05);
  audio.engineFilter.frequency.setTargetAtTime(300 + sim.controls.throttle * 900 + rpm * 0.15, t, 0.1);
  const engineLevel = inFlight ? (sim.engine.running ? 0.11 + sim.controls.throttle * 0.1 : rpm > 200 ? 0.05 : 0) : 0;
  audio.engineGain.gain.setTargetAtTime(engineLevel, t, 0.12);
  audio.rumbleGain.gain.setTargetAtTime(0.25 + sim.controls.throttle * 0.3, t, 0.1);
  const v = sim.airspeed;
  audio.windFilter.frequency.setTargetAtTime(300 + v * 14, t, 0.2);
  audio.windGain.gain.setTargetAtTime(inFlight ? Math.min(0.6, (v / 80) ** 2 * 0.45) : 0, t, 0.2);
  const hornOn = inFlight && sim.stallWarning && Math.floor(t * 4) % 2 === 0;
  audio.hornGain.gain.setTargetAtTime(hornOn ? 0.05 : 0, t, 0.02);
}

const islandProgression = [
  [50, 54, 57, 61, 64], // D maj9
  [47, 50, 54, 57, 61], // B min9
  [43, 47, 50, 54, 57], // G maj9
  [45, 49, 52, 55, 59], // A9 sus colour
];
const melodyScale = [62, 64, 66, 69, 71, 74, 76, 78, 81];

function midiToHz(note) {
  return 440 * Math.pow(2, (note - 69) / 12);
}

function playPadChord(audio, notes, when, length) {
  const ctx = audio.ctx;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 900;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, when);
  gain.gain.linearRampToValueAtTime(0.16, when + 2.2);
  gain.gain.setValueAtTime(0.16, when + length - 2.5);
  gain.gain.linearRampToValueAtTime(0, when + length + 0.5);
  filter.connect(gain).connect(audio.musicBus);
  for (const n of notes) {
    for (const detune of [-6, 6]) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = midiToHz(n);
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start(when);
      osc.stop(when + length + 0.6);
    }
  }
}

function playPluck(audio, note, when, level = 0.18) {
  const ctx = audio.ctx;
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = midiToHz(note);
  const overtone = ctx.createOscillator();
  overtone.type = 'triangle';
  overtone.frequency.value = midiToHz(note) * 2;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, when);
  gain.gain.linearRampToValueAtTime(level, when + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0008, when + 1.6);
  const otGain = ctx.createGain();
  otGain.gain.value = 0.25;
  osc.connect(gain);
  overtone.connect(otGain).connect(gain);
  gain.connect(audio.musicBus);
  osc.start(when); overtone.start(when);
  osc.stop(when + 1.7); overtone.stop(when + 1.7);
}

// Schedules the island loop a little ahead of time: a slow chord every 8 beats, plucked melody between.
export function scheduleIslandMusic(audio) {
  if (!audio.started || audio.muted) return;
  const beat = 0.75;
  while (audio.nextMusicTime < audio.ctx.currentTime + 1.5) {
    const step = audio.musicStep;
    const when = audio.nextMusicTime;
    const chord = islandProgression[Math.floor(step / 8) % islandProgression.length];
    if (step % 8 === 0) playPadChord(audio, chord, when, beat * 8);
    if (step % 2 === 0 || audio.rng.chance(0.35)) {
      const n = melodyScale[(step * 3 + Math.floor(audio.rng.next() * 3)) % melodyScale.length];
      playPluck(audio, n, when, step % 8 === 0 ? 0.16 : 0.1);
    }
    audio.musicStep++;
    audio.nextMusicTime += beat;
  }
}

function burstOfNoise(audio, { duration, frequency, type = 'lowpass', level, attack = 0.005, q = 0.8 }) {
  const ctx = audio.ctx;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = audio.noise;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = frequency;
  filter.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(level, t + attack);
  gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
  src.connect(filter).connect(gain).connect(audio.master);
  src.start(t, audio.rng.range(0, 1));
  src.stop(t + duration + 0.05);
}

function tone(audio, frequency, { duration = 0.4, type = 'sine', level = 0.2, delay = 0, slideTo }) {
  const ctx = audio.ctx;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + duration);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(level, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
  osc.connect(gain).connect(audio.master);
  osc.start(t);
  osc.stop(t + duration + 0.05);
}

// Ring chime arpeggio: each clean pass in a combo lifts it a step and adds a note on top.
export function playRingChime(audio, combo = 0) {
  if (!audio.started) return;
  const lift = [0, 2, 4, 7, 9, 12][Math.min(combo, 5)];
  const notes = [74, 78, 81, 86, 90, 93].slice(0, 4 + Math.min(combo, 2));
  notes.forEach((n, i) => tone(audio, midiToHz(n + lift), { duration: 1.1, type: 'triangle', level: 0.15, delay: i * 0.055 }));
}

export function playObjectiveFanfare(audio) {
  if (!audio.started) return;
  [62, 66, 69, 74, 78].forEach((n, i) => tone(audio, midiToHz(n), { duration: 1.4, type: 'triangle', level: 0.15, delay: i * 0.11 }));
}

export function playSplash(audio, strength = 1) {
  if (!audio.started) return;
  burstOfNoise(audio, { duration: 0.9 + strength * 0.4, frequency: 900, type: 'bandpass', level: 0.5 * strength, attack: 0.02, q: 0.5 });
}

export function playTouchdownChirp(audio, firmness) {
  if (!audio.started) return;
  burstOfNoise(audio, { duration: 0.25, frequency: 2400, type: 'bandpass', level: 0.25 + firmness * 0.2, q: 3 });
  tone(audio, 70, { duration: 0.3, type: 'sine', level: 0.2 + firmness * 0.3 });
}

export function playCrashImpact(audio) {
  if (!audio.started) return;
  tone(audio, 90, { duration: 1.4, type: 'sine', level: 0.8, slideTo: 30 });
  burstOfNoise(audio, { duration: 2.2, frequency: 600, level: 0.9, attack: 0.002 });
}

export function playEngineCrank(audio) {
  if (!audio.started) return;
  for (let i = 0; i < 6; i++) tone(audio, 55, { duration: 0.18, type: 'sawtooth', level: 0.12, delay: i * 0.24 });
}

export function playCargoRelease(audio) {
  if (!audio.started) return;
  tone(audio, 300, { duration: 0.35, type: 'square', level: 0.08, slideTo: 120 });
}

export function playUiClick(audio) {
  if (!audio.started) return;
  tone(audio, 1250, { duration: 0.07, type: 'sine', level: 0.12 });
}

export function playThunder(audio) {
  if (!audio.started) return;
  burstOfNoise(audio, { duration: 3.5, frequency: 160, level: 0.7, attack: 0.15 });
}
