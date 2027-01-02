// --- EVENT & ENVIRONMENT SOUND EFFECTS ---
// Procedural sounds layered on the sound effects bus in sfx.js: one-shots
// for touchdowns, splashes, landing gear, dialog, chimes and thunder, and
// loops for taxiing, water, falling, rain and the falls. Each one can be
// switched off on its own in the sound lab (debug/debug-sound.html), and the
// switches are saved.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {WATER_LEVEL} from './constants.js';
import {state} from './state.js';
import {camera, getCameraWorldPosition} from './sky.js';
import {waterfallFeet} from './terrain-chunks.js';
import {activePlaneType, planeGroup, planeHandling} from './airplane.js';
import {
  createNoiseBuffer,
  getAudioContext,
  getSfxBus,
  prebakedBuffer,
  sfxEnabled,
} from './sfx.js';

export const SFX_EVENTS = [
  {key: 'touchdown', label: 'Touchdown'},
  {key: 'splash', label: 'Water landing splash'},
  {key: 'taxi', label: 'Taxi rumble'},
  {key: 'water', label: 'Water lapping and hiss'},
  {key: 'gear', label: 'Landing gear'},
  {key: 'fall', label: 'Falling wind'},
  {key: 'rain', label: 'Rain'},
  {key: 'waterfall', label: 'Waterfall'},
  {key: 'dialog', label: 'Dialog blips'},
  {key: 'chime', label: 'Job and waypoint chime'},
  {key: 'thunder', label: 'Thunder'},
  {key: 'smash', label: 'Knocking trees and houses over'},
  {key: 'race', label: 'Race countdown and rings'},
  {key: 'balloon', label: 'Balloon pops'},
  {key: 'burner', label: 'Hot air balloon burner'},
  {key: 'chuff', label: 'Steam train chuff'},
  {key: 'railClack', label: 'Riding over rail joints'},
  {key: 'trainWhistle', label: 'Steam train whistle'},
  {key: 'ski', label: 'Skis on snow and the wind'},
  {key: 'glider', label: 'Hang gliding wind and thermals'},
  {key: 'golf', label: 'Golf'},
  {key: 'ferryHorn', label: 'Ferry horn'},
  {key: 'bump', label: 'Bumping into other planes'},
  {key: 'scrape', label: 'Scraping a wall'},
  {key: 'portal', label: 'Portal wormhole'},
  {key: 'fireworks', label: 'Fireworks'},
  {key: 'geese', label: 'Startled geese'},
  {key: 'siren', label: 'Police pursuit yelp'},
  {key: 'combat', label: 'Combat weapons and alerts'},
];

const STORAGE_KEY = 'chill_flight_sfx_events';

function loadEnabled() {
  const on = Object.fromEntries(SFX_EVENTS.map((e) => [e.key, true]));
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    for (const key of Object.keys(on)) {
      if (typeof saved[key] === 'boolean') on[key] = saved[key];
    }
  } catch {
    /* ignore */
  }
  return on;
}

const enabled = loadEnabled();

export function isSfxEventEnabled(key) {
  return enabled[key] !== false;
}

export function setSfxEventEnabled(key, on) {
  enabled[key] = on;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(enabled));
  } catch {
    /* ignore */
  }
}

// The falls' roar and spray come from the loaded waterfall nearest the plane,
// placed where it lands (waterfallFeet). Height above its top counts toward
// the distance too. Only the sound lab's preview falls back to the big falls
// when no waterfall is loaded.
const FALLS_PREVIEW = {
  x: ChillFlightLogic.FALLS_X,
  z: ChillFlightLogic.FALLS_LIP_Z,
  top: 600,
};
// Fully loud within this distance, silent beyond FALLS_FAR (units)
const FALLS_NEAR = 250;
const FALLS_FAR = 3000;

let ctx = null;
let bus = null;
let noise = null;
let loops = null;
let lastGround = null;
let lastWater = null;
let lastGear = null;
let lastTouchdown = 0;
let lastY = null;
let fallRate = 0;
// The buggy's speed last frame and how fast it is changing (knots per second,
// smoothed), and the swell that change sets off in its rumble
let lastSpeed = null;
let speedRate = 0;
let buggySwell = 0;
let startedAt = 0;
// Places the falls' sound in the scene; loops below route through it
let fallsPanner = null;
const listenerForward = new THREE.Vector3();

/** A looping noise source through one filter into its own gain. */
function makeLoop(type, freq, q, out = bus) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  filter.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  src.connect(filter);
  filter.connect(gain);
  gain.connect(out);
  // Start each loop at a different point so they don't line up
  src.start(0, Math.random() * noise.duration);
  return {filter, gain};
}

function build() {
  noise = prebakedBuffer('eventNoise', ctx, createNoiseBuffer);
  fallsPanner = ctx.createPanner();
  fallsPanner.panningModel = 'equalpower';
  // Loudness comes from the falls' own curve, so the panner only places the sound
  fallsPanner.distanceModel = 'inverse';
  fallsPanner.refDistance = 1e6;
  fallsPanner.connect(bus);
  loops = {
    taxi: makeLoop('lowpass', 200, 0.7),
    crunch: makeLoop('bandpass', 1100, 0.9),
    water: makeLoop('bandpass', 500, 0.6),
    fall: makeLoop('bandpass', 700, 1.2),
    rain: makeLoop('highpass', 1800, 0.5),
    roar: makeLoop('lowpass', 420, 0.7, fallsPanner),
    spray: makeLoop('bandpass', 2400, 0.8, fallsPanner),
  };
  // Slow swell on the water, like small waves against the floats
  const swell = ctx.createOscillator();
  swell.frequency.value = 0.18;
  const swellDepth = ctx.createGain();
  swellDepth.gain.value = 0;
  swell.connect(swellDepth);
  swellDepth.connect(loops.water.gain.gain);
  swell.start();
  loops.water.swellDepth = swellDepth;
  startedAt = ctx.currentTime;
}

/** Returns the context once the sound effects graph is running, else null. */
function ready(force = false) {
  if (!force && !sfxEnabled) return null;
  if (!ctx) {
    const c = getAudioContext();
    const b = getSfxBus();
    if (!c || !b || (!force && c.state !== 'running')) return null;
    ctx = c;
    bus = b;
    build();
  }
  if (!force && ctx.state !== 'running') return null;
  return ctx;
}

function setLoop(node, value, tc = 0.15) {
  node.setTargetAtTime(value, ctx.currentTime, tc);
}

// A short burst of the noise buffer through a filter, for impacts
function noiseBurst(
  t,
  {type, freq, freqEnd, q = 0.7, gain, attack, decay, out = bus}
) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(freq, t);
  if (freqEnd) {
    filter.frequency.exponentialRampToValueAtTime(freqEnd, t + attack + decay);
  }
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  src.connect(filter);
  filter.connect(g);
  g.connect(out);
  src.start(t, Math.random() * (noise.duration - 2));
  src.stop(t + attack + decay + 0.05);
}

// A single enveloped oscillator note, optionally through a low-pass
function tone(
  t,
  {type = 'sine', freq, freqEnd, gain, attack, decay, lowpass, out = bus}
) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (freqEnd) {
    osc.frequency.exponentialRampToValueAtTime(freqEnd, t + attack + decay);
  }
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  if (lowpass) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = lowpass;
    osc.connect(filter);
    filter.connect(g);
  } else {
    osc.connect(g);
  }
  g.connect(out);
  osc.start(t);
  osc.stop(t + attack + decay + 0.05);
}

// --- ONE-SHOTS ---
// strength is 0..1 (how hard the plane came down). force plays even when
// the sound is switched off, for auditioning in the sound lab.

export function playTouchdown(strength = 0.6, force = false) {
  if ((!force && !isSfxEventEnabled('touchdown')) || !ready(force)) return;
  const s = THREE.MathUtils.clamp(strength, 0.2, 1);
  const t = ctx.currentTime;
  // Low thump of the wheels taking the weight, and a scuff of tyres
  tone(t, {freq: 75, freqEnd: 42, gain: 0.9 * s, attack: 0.005, decay: 0.3});
  noiseBurst(t, {
    type: 'lowpass',
    freq: 900,
    freqEnd: 300,
    gain: 0.8 * s,
    attack: 0.005,
    decay: 0.22,
  });
}

export function playSplash(strength = 0.6, force = false) {
  if ((!force && !isSfxEventEnabled('splash')) || !ready(force)) return;
  const s = THREE.MathUtils.clamp(strength, 0.2, 1);
  const t = ctx.currentTime;
  noiseBurst(t, {
    type: 'bandpass',
    freq: 1800,
    freqEnd: 500,
    q: 0.6,
    gain: 1.2 * s,
    attack: 0.03,
    decay: 1.1,
  });
  tone(t, {freq: 90, freqEnd: 50, gain: 0.5 * s, attack: 0.01, decay: 0.35});
}

// Gentle fishing rod cast swoosh (fishing.js)
export function playFishingCast(power = 0.6, force = false) {
  if ((!force && !isSfxEventEnabled('splash')) || !ready(force)) return;
  const s = THREE.MathUtils.clamp(power, 0.25, 1);
  const t = ctx.currentTime;
  noiseBurst(t, {
    type: 'bandpass',
    freq: 520 + s * 420,
    freqEnd: 1550 + s * 450,
    q: 1.8,
    gain: 0.26 * s,
    attack: 0.04,
    decay: 0.22 + s * 0.08,
  });
}

// Soft water droplet plop when the bobber lands or gets a quiet nibble
export function playFishingPlop(strength = 0.7, force = false) {
  if ((!force && !isSfxEventEnabled('splash')) || !ready(force)) return;
  const s = THREE.MathUtils.clamp(strength, 0.2, 1);
  const t = ctx.currentTime;
  tone(t, {
    freq: 260,
    freqEnd: 540,
    gain: 0.2 * s,
    attack: 0.004,
    decay: 0.09,
  });
  noiseBurst(t + 0.015, {
    type: 'bandpass',
    freq: 1400,
    freqEnd: 650,
    q: 1.1,
    gain: 0.15 * s,
    attack: 0.006,
    decay: 0.14,
  });
}

// Crisp tug + warm fifth chime when a fish bites the bobber
export function playFishingBite(force = false) {
  if ((!force && !isSfxEventEnabled('splash')) || !ready(force)) return;
  const t = ctx.currentTime;
  tone(t, {freq: 220, freqEnd: 460, gain: 0.24, attack: 0.005, decay: 0.12});
  tone(t + 0.06, {freq: 392.0, gain: 0.13, attack: 0.008, decay: 0.26});
  tone(t + 0.12, {freq: 587.33, gain: 0.12, attack: 0.008, decay: 0.3});
  noiseBurst(t, {
    type: 'bandpass',
    freq: 1650,
    freqEnd: 520,
    q: 0.9,
    gain: 0.3,
    attack: 0.01,
    decay: 0.26,
  });
}

// Single soft brass/wooden reel click paced by active reeling or slow retrieve
export function playFishingReelTick(tension = 0, force = false) {
  if ((!force && !isSfxEventEnabled('chime')) || !ready(force)) return;
  const t = ctx.currentTime;
  const k = THREE.MathUtils.clamp(tension, 0, 1);
  tone(t, {
    type: 'triangle',
    freq: 1120 + k * 260,
    freqEnd: 820,
    gain: 0.045,
    attack: 0.002,
    decay: 0.022,
  });
}

// Soft low wooden drag-clutch tick + water hiss when a hooked fish pulls
export function playFishingDrag(force = false) {
  if ((!force && !isSfxEventEnabled('splash')) || !ready(force)) return;
  const t = ctx.currentTime;
  tone(t, {
    type: 'triangle',
    freq: 540,
    freqEnd: 420,
    gain: 0.055,
    attack: 0.002,
    decay: 0.03,
  });
  noiseBurst(t, {
    type: 'bandpass',
    freq: 920,
    freqEnd: 620,
    q: 1.4,
    gain: 0.05,
    attack: 0.004,
    decay: 0.05,
  });
}

// Legacy burst helper kept for hook-set feedback
export function playFishingReel(force = false) {
  if ((!force && !isSfxEventEnabled('chime')) || !ready(force)) return;
  const t = ctx.currentTime;
  for (let i = 0; i < 3; i++) {
    tone(t + i * 0.06, {
      type: 'triangle',
      freq: 1180 + i * 90,
      freqEnd: 860,
      gain: 0.05,
      attack: 0.002,
      decay: 0.024,
    });
  }
}

// Warm wooden/bell arpeggio when a catch is landed (+ gentle sparkle on new/best)
export function playFishingCatch(isSpecial = false, force = false) {
  if ((!force && !isSfxEventEnabled('chime')) || !ready(force)) return;
  const t = ctx.currentTime;
  const notes = isSpecial
    ? [523.25, 659.25, 783.99, 1046.5]
    : [523.25, 659.25, 783.99];
  for (const [i, freq] of notes.entries()) {
    const start = t + i * 0.095;
    const g = i === 3 ? 0.1 : 0.17;
    tone(start, {freq, gain: g, attack: 0.008, decay: 0.95});
    tone(start, {freq: freq * 2, gain: 0.035, attack: 0.008, decay: 0.45});
  }
}

// Gentle descending droplet when releasing a catch back into the water
export function playFishingRelease(force = false) {
  if ((!force && !isSfxEventEnabled('splash')) || !ready(force)) return;
  const t = ctx.currentTime;
  tone(t, {freq: 420, freqEnd: 210, gain: 0.16, attack: 0.005, decay: 0.13});
  noiseBurst(t + 0.03, {
    type: 'bandpass',
    freq: 1150,
    freqEnd: 540,
    q: 1.2,
    gain: 0.12,
    attack: 0.006,
    decay: 0.16,
  });
}

// Cozy muffled happy dog "boof" on bite alert or pet tap
export function playFishingDogHappy(force = false) {
  if ((!force && !isSfxEventEnabled('dialog')) || !ready(force)) return;
  const t = ctx.currentTime;
  tone(t, {freq: 210, freqEnd: 285, gain: 0.075, attack: 0.008, decay: 0.05});
  tone(t + 0.04, {
    freq: 265,
    freqEnd: 175,
    gain: 0.065,
    attack: 0.005,
    decay: 0.07,
  });
}

// Crisp topwater pop when twitching the bobber to attract fish
export function playFishingTwitch(force = false) {
  if ((!force && !isSfxEventEnabled('splash')) || !ready(force)) return;
  const t = ctx.currentTime;
  tone(t, {freq: 340, freqEnd: 620, gain: 0.16, attack: 0.003, decay: 0.065});
  noiseBurst(t + 0.01, {
    type: 'bandpass',
    freq: 1500,
    freqEnd: 780,
    q: 1.6,
    gain: 0.08,
    attack: 0.004,
    decay: 0.08,
  });
}

// Energetic splash burst when a fighting fish breaches clear of the water
export function playFishingLeap(force = false) {
  if ((!force && !isSfxEventEnabled('splash')) || !ready(force)) return;
  const t = ctx.currentTime;
  noiseBurst(t, {
    type: 'bandpass',
    freq: 920,
    freqEnd: 2100,
    q: 0.9,
    gain: 0.24,
    attack: 0.01,
    decay: 0.24,
  });
  tone(t, {freq: 180, freqEnd: 410, gain: 0.14, attack: 0.008, decay: 0.14});
}

// Gentle muffled wooden oar dip and water swirl when rowing the skiff
export function playFishingOar(force = false) {
  if ((!force && !isSfxEventEnabled('splash')) || !ready(force)) return;
  const t = ctx.currentTime;
  noiseBurst(t, {
    type: 'bandpass',
    freq: 420,
    freqEnd: 260,
    q: 1.0,
    gain: 0.14,
    attack: 0.035,
    decay: 0.34,
  });
  tone(t, {freq: 155, freqEnd: 92, gain: 0.08, attack: 0.012, decay: 0.11});
}

// Whether the landing gear plays its motor whir, as well as the clunk when it
// locks
const GEAR_WHIR = false;

// down: gear extending (true) or retracting (false)
export function playGear(down = true, force = false) {
  if ((!force && !isSfxEventEnabled('gear')) || !ready(force)) return;
  const t = ctx.currentTime;
  // As long as the gear takes to move (game-loop.js eases it at 0.5/s down
  // and 0.4/s up)
  const run = down ? 2 : 2.5;
  // Electric motor whir, rising as it runs (muted for now: it sounded like an
  // engine; the code is kept)
  if (GEAR_WHIR) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(down ? 110 : 130, t);
    osc.frequency.linearRampToValueAtTime(down ? 150 : 175, t + run);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    filter.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.2, t + 0.12);
    g.gain.setValueAtTime(0.2, t + run - 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t + run);
    osc.connect(filter);
    filter.connect(g);
    g.connect(bus);
    osc.start(t);
    osc.stop(t + run + 0.05);
  }
  // Clunk as it locks
  tone(t + run, {
    freq: 140,
    freqEnd: 70,
    gain: 0.3,
    attack: 0.004,
    decay: 0.12,
  });
  noiseBurst(t + run, {
    type: 'bandpass',
    freq: 1400,
    gain: 0.18,
    attack: 0.002,
    decay: 0.06,
  });
}

// One blip of typed dialog. voice is any string (the speaker's name) and
// picks a pitch, so each person sounds a little different.
export function playDialogBlip(voice = '', force = false) {
  if ((!force && !isSfxEventEnabled('dialog')) || !ready(force)) return;
  let hash = 0;
  for (let i = 0; i < voice.length; i++) {
    hash = (hash * 31 + voice.charCodeAt(i)) >>> 0;
  }
  const base = 260 + (hash % 9) * 35;
  // A softened square wave, a little off pitch each time like speech
  tone(ctx.currentTime, {
    type: 'square',
    freq: base * (0.94 + Math.random() * 0.12),
    gain: 0.08,
    attack: 0.004,
    decay: 0.045,
    lowpass: 1800,
  });
}

// Two soft bell notes, for a job step done or a waypoint reached
export function playChime(force = false) {
  if ((!force && !isSfxEventEnabled('chime')) || !ready(force)) return;
  const t = ctx.currentTime;
  for (const [i, freq] of [659.25, 987.77].entries()) {
    const start = t + i * 0.14;
    tone(start, {freq, gain: 0.2, attack: 0.01, decay: 1.4});
    // A quiet octave above gives it a bell-like shimmer
    tone(start, {freq: freq * 2, gain: 0.045, attack: 0.01, decay: 0.8});
  }
}

// A camera's shutter (photo-mode.js): two quick clicks, open and shut
export function playShutter(force = false) {
  if ((!force && !isSfxEventEnabled('chime')) || !ready(force)) return;
  const t = ctx.currentTime;
  for (const [i, freq] of [3200, 2200].entries()) {
    noiseBurst(t + i * 0.07, {
      type: 'bandpass',
      freq,
      gain: 0.22,
      attack: 0.001,
      decay: 0.035,
    });
  }
}

// A race's countdown (multiplayer.js): a soft beep for 3, 2 and 1, and a
// higher, longer one for go
export function playRaceBeep(go = false, force = false) {
  if ((!force && !isSfxEventEnabled('race')) || !ready(force)) return;
  const freq = go ? 880 : 523.25;
  tone(ctx.currentTime, {
    type: 'triangle',
    freq,
    gain: 0.16,
    attack: 0.006,
    decay: go ? 0.7 : 0.22,
  });
  tone(ctx.currentTime, {
    freq: freq * 2,
    gain: 0.03,
    attack: 0.006,
    decay: 0.2,
  });
}

// A balloon popping (balloons.js): a bright snap of noise, then a chime
// that climbs a step of the major scale with each pop in a quick run
// (chain 0, 1, 2...); a gold balloon adds a sparkle on top
const POP_STEPS = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16];
export function playBalloonPop(chain = 0, gold = false, force = false) {
  if ((!force && !isSfxEventEnabled('balloon')) || !ready(force)) return;
  const t = ctx.currentTime;
  noiseBurst(t, {
    type: 'highpass',
    freq: 2400,
    freqEnd: 900,
    q: 0.8,
    gain: 0.3,
    attack: 0.002,
    decay: 0.06,
  });
  const step = POP_STEPS[Math.min(chain, POP_STEPS.length - 1)];
  const freq = 587.33 * 2 ** (step / 12);
  tone(t + 0.03, {
    type: 'triangle',
    freq,
    gain: 0.14,
    attack: 0.005,
    decay: 0.35,
  });
  tone(t + 0.03, {freq: freq * 2, gain: 0.03, attack: 0.005, decay: 0.25});
  if (gold) {
    for (const [i, mult] of [1.5, 2, 3].entries()) {
      tone(t + 0.09 + i * 0.07, {
        freq: freq * mult,
        gain: 0.06,
        attack: 0.005,
        decay: 0.5,
      });
    }
  }
}

// A hot air balloon's burner (hot-air-balloons.js): a soft roar of gas with
// a low flutter under it. loud is 0..1 (how near it is)
export function playBurner(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('burner')) || !ready(force)) return;
  const s = THREE.MathUtils.clamp(loud, 0, 1) ** 1.5;
  if (s < 0.02) return;
  const t = ctx.currentTime;
  noiseBurst(t, {
    type: 'bandpass',
    freq: 520,
    freqEnd: 340,
    q: 0.5,
    gain: 0.3 * s,
    attack: 0.12,
    decay: 1.7,
  });
  noiseBurst(t, {
    type: 'lowpass',
    freq: 170,
    freqEnd: 110,
    gain: 0.45 * s,
    attack: 0.18,
    decay: 1.9,
  });
}

// The steam train (train.js) working: one soft beat of its exhaust. loud is
// 0..1 (how near it is)
export function playChuff(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('chuff')) || !ready(force)) return;
  const s = THREE.MathUtils.clamp(loud, 0, 1) ** 1.6;
  if (s < 0.02) return;
  const t = ctx.currentTime;
  noiseBurst(t, {
    type: 'bandpass',
    freq: 620,
    freqEnd: 300,
    q: 0.6,
    gain: 0.16 * s,
    attack: 0.012,
    decay: 0.13,
  });
  noiseBurst(t, {
    type: 'lowpass',
    freq: 190,
    freqEnd: 90,
    gain: 0.2 * s,
    attack: 0.01,
    decay: 0.12,
  });
}

// Its wheels over a joint in the rails, from inside: two soft knocks for one
// bogie and two for the next
export function playRailClack(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('railClack')) || !ready(force)) return;
  const s = THREE.MathUtils.clamp(loud, 0, 1);
  if (s < 0.02) return;
  for (const [at, k] of [
    [0, 1],
    [0.1, 0.8],
    [0.36, 0.7],
    [0.46, 0.55],
  ]) {
    noiseBurst(ctx.currentTime + at, {
      type: 'lowpass',
      freq: 260,
      freqEnd: 110,
      gain: 0.1 * s * k,
      attack: 0.006,
      decay: 0.07,
    });
  }
}

/** Landing on skis, or going over in the snow. */
export function playSnowThump(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('ski')) || !ready(force)) return;
  const s = THREE.MathUtils.clamp(loud, 0, 1);
  if (s < 0.05) return;
  noiseBurst(ctx.currentTime, {
    type: 'lowpass',
    freq: 420,
    freqEnd: 120,
    gain: 0.4 * s,
    attack: 0.008,
    decay: 0.2,
  });
  noiseBurst(ctx.currentTime + 0.02, {
    type: 'bandpass',
    freq: 1900,
    freqEnd: 900,
    gain: 0.12 * s,
    attack: 0.03,
    decay: 0.35,
  });
}

let lastSnowBrush = 0;
/** Glancing off snowy pine boughs or a tower while skiing. */
export function playSnowBrush(loud = 0.5, force = false) {
  if ((!force && !isSfxEventEnabled('ski')) || !ready(force)) return;
  const now = ctx.currentTime;
  if (!force && now - lastSnowBrush < 0.22) return;
  lastSnowBrush = now;
  const s = THREE.MathUtils.clamp(loud, 0, 1);
  if (s < 0.05) return;
  noiseBurst(now, {
    type: 'bandpass',
    freq: 2400,
    freqEnd: 1100,
    gain: 0.16 * s,
    attack: 0.01,
    decay: 0.16,
  });
  noiseBurst(now + 0.01, {
    type: 'lowpass',
    freq: 520,
    freqEnd: 160,
    gain: 0.22 * s,
    attack: 0.008,
    decay: 0.18,
  });
}

let lastSkiPop = 0;
/** Subtle upward snow-release whoosh when popping off a jump or wind-lip. */
export function playSkiPop(loud = 0.5, force = false) {
  if ((!force && !isSfxEventEnabled('ski')) || !ready(force)) return;
  const now = ctx.currentTime;
  if (!force && now - lastSkiPop < 0.25) return;
  lastSkiPop = now;
  const s = THREE.MathUtils.clamp(loud, 0, 1);
  if (s < 0.05) return;
  noiseBurst(now, {
    type: 'bandpass',
    freq: 900,
    freqEnd: 1750,
    gain: 0.14 * s,
    attack: 0.012,
    decay: 0.15,
  });
}

// --- HANG GLIDING ---
let lastThermalSfx = 0;
/** Uplifting sail-snap & breeze rush as the hang glider leaps off the cliff deck. */
export function playGlideLaunch(force = false) {
  if ((!force && !isSfxEventEnabled('glider')) || !ready(force)) return;
  const now = ctx.currentTime;
  noiseBurst(now, {
    type: 'bandpass',
    freq: 420,
    freqEnd: 1350,
    gain: 0.22,
    attack: 0.03,
    decay: 0.42,
  });
  tone(now + 0.02, {
    type: 'sine',
    freq: 294,
    freqEnd: 440,
    gain: 0.07,
    attack: 0.02,
    decay: 0.34,
  });
}

/** Warm airy shimmer chord when catching a rising thermal updraft. */
export function playThermalLift(force = false) {
  if ((!force && !isSfxEventEnabled('glider')) || !ready(force)) return;
  const now = ctx.currentTime;
  if (!force && now - lastThermalSfx < 2.2) return;
  lastThermalSfx = now;
  noiseBurst(now, {
    type: 'bandpass',
    freq: 620,
    freqEnd: 1580,
    gain: 0.11,
    attack: 0.08,
    decay: 0.55,
  });
  for (const [delay, hz] of [
    [0, 523.25],
    [0.09, 659.25],
    [0.19, 783.99],
  ]) {
    tone(now + delay, {
      type: 'sine',
      freq: hz,
      freqEnd: hz * 1.015,
      gain: 0.05,
      attack: 0.03,
      decay: 0.48,
    });
  }
}

/** Gentle fabric rustle & soft landing step as feet meet the valley floor. */
export function playGlideTouchdown(force = false) {
  if ((!force && !isSfxEventEnabled('glider')) || !ready(force)) return;
  const now = ctx.currentTime;
  noiseBurst(now, {
    type: 'lowpass',
    freq: 680,
    freqEnd: 260,
    gain: 0.18,
    attack: 0.015,
    decay: 0.28,
  });
  tone(now, {
    type: 'triangle',
    freq: 150,
    freqEnd: 78,
    gain: 0.11,
    attack: 0.008,
    decay: 0.14,
  });
}

// --- GOLF ---
const golfReady = (force) =>
  (force || isSfxEventEnabled('golf')) && ready(force);

/** The club meets the ball: 'shot', 'sand' or 'putt', 0 to 1 hard. */
export function playGolfHit(kind, power = 1, force = false) {
  if (!golfReady(force)) return;
  const p = 0.45 + 0.55 * THREE.MathUtils.clamp(power, 0, 1);
  const now = ctx.currentTime;
  if (kind === 'putt') {
    tone(now, {
      type: 'triangle',
      freq: 1250,
      freqEnd: 820,
      gain: 0.12 * p,
      attack: 0.001,
      decay: 0.045,
    });
    return;
  }
  // The club coming down, then the crack
  noiseBurst(now, {
    type: 'bandpass',
    freq: 700,
    freqEnd: 1900,
    q: 1.2,
    gain: 0.1 * p,
    attack: 0.05,
    decay: 0.14,
  });
  if (kind === 'sand') {
    noiseBurst(now, {
      type: 'lowpass',
      freq: 1500,
      freqEnd: 300,
      gain: 0.35 * p,
      attack: 0.004,
      decay: 0.22,
    });
    return;
  }
  tone(now, {
    type: 'triangle',
    freq: 1900,
    freqEnd: 1150,
    gain: 0.22 * p,
    attack: 0.001,
    decay: 0.06,
  });
  tone(now, {
    freq: 320,
    freqEnd: 140,
    gain: 0.3 * p,
    attack: 0.001,
    decay: 0.09,
  });
  noiseBurst(now, {
    type: 'highpass',
    freq: 2600,
    gain: 0.16 * p,
    attack: 0.001,
    decay: 0.03,
  });
}

/** It comes down on what `lie` says (golf-logic.js), or in a 'tree'. */
export function playBallLand(lie, loud = 1, force = false) {
  const s = THREE.MathUtils.clamp(loud, 0, 1);
  if (s < 0.04 || !golfReady(force)) return;
  const tree = lie === 'tree';
  noiseBurst(ctx.currentTime, {
    type: tree ? 'bandpass' : 'lowpass',
    freq: tree ? 2600 : lie === 'sand' ? 1100 : 520,
    freqEnd: tree ? 1200 : 150,
    gain: (lie === 'green' ? 0.2 : 0.28) * s,
    attack: 0.003,
    decay: tree || lie === 'sand' ? 0.2 : 0.08,
  });
}

/** Off the flagstick: a clank that rings on a little. */
export function playPinHit(loud = 1, force = false) {
  if (!golfReady(force)) return;
  const s = THREE.MathUtils.clamp(loud, 0, 1);
  const now = ctx.currentTime;
  for (const [freq, gain, decay] of [
    [1180, 0.16, 0.34],
    [2790, 0.09, 0.22],
    [4630, 0.05, 0.12],
  ]) {
    tone(now, {
      type: 'triangle',
      freq,
      freqEnd: freq * 0.985,
      gain: gain * s,
      attack: 0.001,
      decay,
    });
  }
  noiseBurst(now, {
    type: 'highpass',
    freq: 3000,
    gain: 0.12 * s,
    attack: 0.001,
    decay: 0.02,
  });
}

/** Into the cup: a hollow rattle. */
export function playBallDrop(force = false) {
  if (!golfReady(force)) return;
  [0, 0.07, 0.12, 0.155].forEach((at, i) => {
    tone(ctx.currentTime + at, {
      type: 'triangle',
      freq: 620 + i * 45,
      freqEnd: 430,
      gain: 0.2 / (1 + i * 0.7),
      attack: 0.001,
      decay: 0.07,
    });
  });
}

/** A few people clapping, politely. */
export function playApplause(loud = 1, force = false) {
  if (!golfReady(force)) return;
  // (each with their own pair of hands and their own pace)
  for (let who = 0; who < 7; who++) {
    const freq = 900 + who * 210;
    const every = 0.2 + ((who * 37) % 9) * 0.011;
    const long = 1.5 + ((who * 53) % 10) * 0.09;
    for (let at = 0.05 + who * 0.045; at < long; at += every) {
      noiseBurst(ctx.currentTime + at + Math.random() * 0.03, {
        type: 'bandpass',
        freq,
        q: 1.4,
        gain: 0.075 * loud * Math.min(1, (long - at) * 1.6 + 0.1),
        attack: 0.002,
        decay: 0.045,
      });
    }
  }
}

// The train's whistle: a chord of three pipes, a short note and a long one, with
// breath in it
export function playTrainWhistle(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('trainWhistle')) || !ready(force)) return;
  const s = THREE.MathUtils.clamp(loud, 0, 1) ** 1.3;
  if (s < 0.02) return;
  for (const [at, decay] of [
    [0, 0.35],
    [0.5, 1.5],
  ]) {
    const t = ctx.currentTime + at;
    for (const [freq, gain] of [
      [440, 0.05],
      [523.25, 0.045],
      [659.25, 0.035],
    ]) {
      tone(t, {
        type: 'triangle',
        freq: freq * 0.97,
        freqEnd: freq,
        gain: gain * s,
        attack: 0.07,
        decay,
      });
    }
    noiseBurst(t, {
      type: 'bandpass',
      freq: 1500,
      q: 1.2,
      gain: 0.035 * s,
      attack: 0.05,
      decay,
    });
  }
}

// The ferry's horn as it comes in or puts out: one long low chord, breathy
export function playFerryHorn(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('ferryHorn')) || !ready(force)) return;
  const s = THREE.MathUtils.clamp(loud, 0, 1) ** 1.3;
  if (s < 0.02) return;
  const t = ctx.currentTime;
  for (const [freq, gain] of [
    [146.83, 0.075],
    [185, 0.05],
    [220, 0.035],
  ]) {
    tone(t, {
      type: 'triangle',
      freq: freq * 0.96,
      freqEnd: freq,
      gain: gain * s,
      attack: 0.16,
      decay: 2.3,
    });
  }
  noiseBurst(t, {
    type: 'bandpass',
    freq: 520,
    q: 0.8,
    gain: 0.03 * s,
    attack: 0.12,
    decay: 1.9,
  });
}

// One of this player's balloons stolen (balloons.js): two soft notes
// falling away
export function playBalloonLost(force = false) {
  if ((!force && !isSfxEventEnabled('balloon')) || !ready(force)) return;
  const t = ctx.currentTime;
  for (const [i, freq] of [587.33, 440].entries()) {
    tone(t + i * 0.11, {
      type: 'triangle',
      freq,
      gain: 0.1,
      attack: 0.005,
      decay: 0.3,
    });
  }
}

// Short two-tone police interceptor "whoop-whoop" yelp (#186) on pursuit start,
// bust handoffs, or pressing wave (H) as a cop
let lastPoliceYelpAt = -Infinity;
export function playPoliceYelp(force = false) {
  if ((!force && !isSfxEventEnabled('siren')) || !ready(force)) return;
  const now = ctx.currentTime;
  if (!force && now - lastPoliceYelpAt < 0.9) return;
  lastPoliceYelpAt = now;
  for (let i = 0; i < 2; i++) {
    const t0 = now + i * 0.155;
    const dur = 0.135;
    const osc = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    sub.type = 'triangle';
    osc.frequency.setValueAtTime(610, t0);
    osc.frequency.exponentialRampToValueAtTime(1320, t0 + dur);
    sub.frequency.setValueAtTime(305, t0);
    sub.frequency.exponentialRampToValueAtTime(660, t0 + dur);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.11, t0 + 0.014);
    gain.gain.setValueAtTime(0.1, t0 + dur - 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    const subGain = ctx.createGain();
    subGain.gain.value = 0.45;
    osc.connect(filter);
    sub.connect(subGain);
    subGain.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
    osc.start(t0);
    sub.start(t0);
    osc.stop(t0 + dur + 0.01);
    sub.stop(t0 + dur + 0.01);
  }
}

// Bumping into another plane or buggy (bumps.js): a dull knock of panels
// and a low thud. loud is 0..1 (how near it was)
export function playBump(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('bump')) || !ready(force)) return;
  const s = THREE.MathUtils.clamp(loud, 0, 1);
  if (s < 0.02) return;
  const t = ctx.currentTime;
  tone(t, {freq: 110, freqEnd: 55, gain: 0.7 * s, attack: 0.004, decay: 0.25});
  tone(t, {
    type: 'triangle',
    freq: 240,
    freqEnd: 180,
    gain: 0.18 * s,
    attack: 0.002,
    decay: 0.12,
  });
  noiseBurst(t, {
    type: 'bandpass',
    freq: 1400,
    freqEnd: 600,
    q: 0.8,
    gain: 0.5 * s,
    attack: 0.002,
    decay: 0.1,
  });
}

// A wingtip or the nose scraping rock (wall-scrape.js): a gritty rasp with
// a thin metal squeal; `hit` adds a knock for the first touch. loud is 0..1
export function playScrape(loud = 1, hit = false, force = false) {
  if ((!force && !isSfxEventEnabled('scrape')) || !ready(force)) return;
  const s = THREE.MathUtils.clamp(loud, 0, 1);
  if (s < 0.02) return;
  const t = ctx.currentTime;
  noiseBurst(t, {
    type: 'bandpass',
    freq: 2600 + Math.random() * 1200,
    freqEnd: 1200,
    q: 1.2,
    gain: 0.35 * s,
    attack: 0.01,
    decay: 0.18,
  });
  tone(t, {
    type: 'sawtooth',
    freq: 1700 + Math.random() * 500,
    freqEnd: 1300,
    gain: 0.025 * s,
    attack: 0.01,
    decay: 0.16,
    lowpass: 3500,
  });
  if (hit) {
    tone(t, {freq: 120, freqEnd: 50, gain: 0.6 * s, attack: 0.004, decay: 0.3});
  }
}

// How loud thunder is (1.6 = +4 dB), so it stands out over the rain
const THUNDER_LEVEL = 1.6;

// Thunder after a lightning flash. distance is 0..1 (overhead to far off):
// farther strikes arrive later, quieter and duller, with less crack. pan is
// -1..1 (left to right of the camera), toward the flash.
export function playThunder(distance = 0.5, force = false, pan = 0) {
  if ((!force && !isSfxEventEnabled('thunder')) || !ready(force)) return;
  const d = THREE.MathUtils.clamp(distance, 0, 1);
  // Far thunder spreads out, so it's placed less sharply than a near crack
  let out = bus;
  if (pan && ctx.createStereoPanner) {
    out = ctx.createStereoPanner();
    out.pan.value = THREE.MathUtils.clamp(pan, -1, 1) * (0.8 - d * 0.4);
    out.connect(bus);
  }
  // Sound takes about 3 s per km; keep the wait short enough to tie it to
  // the flash
  const t = ctx.currentTime + 0.15 + d * 2.5;
  const loud = 1 - d * 0.6;
  // The crack of a near strike
  if (d < 0.6) {
    noiseBurst(t, {
      type: 'bandpass',
      freq: 2600,
      freqEnd: 700,
      q: 0.5,
      gain: 0.9 * (1 - d / 0.6) * THUNDER_LEVEL,
      attack: 0.004,
      decay: 0.35,
      out,
    });
  }
  // Rolling rumble: a few overlapping low swells that die away
  const dull = 1 - d * 0.5;
  let at = t + 0.05;
  for (let i = 0; i < 4; i++) {
    noiseBurst(at, {
      type: 'lowpass',
      freq: (420 - i * 60) * dull,
      freqEnd: 90,
      q: 0.8,
      gain:
        loud * (0.9 - i * 0.15) * (0.8 + Math.random() * 0.4) * THUNDER_LEVEL,
      attack: 0.08 + Math.random() * 0.12,
      decay: 1.4 + i * 0.5 + Math.random() * 0.6,
      out,
    });
    at += 0.3 + Math.random() * 0.5;
  }
}

// Knocking a prop over (breakables.js): a tree's trunk cracking, a rustle
// of leaves and a thud as it lands about fallTime s later, or a house
// crunching down with its walls and roof clattering after. loud is 0..1
// (quieter far from the camera, as when a friend does it).
export function playSmash(
  house = false,
  loud = 1,
  fallTime = 0.9,
  force = false
) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  if (!house) {
    noiseBurst(t, {
      type: 'bandpass',
      freq: 2200,
      freqEnd: 700,
      q: 0.9,
      gain: 0.7 * g,
      attack: 0.003,
      decay: 0.12,
    });
    noiseBurst(t + 0.02, {
      type: 'highpass',
      freq: 3500,
      q: 0.5,
      gain: 0.25 * g,
      attack: 0.05,
      decay: 0.5,
    });
    tone(t + fallTime, {
      freq: 70,
      freqEnd: 40,
      gain: 0.5 * g,
      attack: 0.01,
      decay: 0.35,
    });
    noiseBurst(t + fallTime, {
      type: 'lowpass',
      freq: 700,
      freqEnd: 200,
      gain: 0.45 * g,
      attack: 0.01,
      decay: 0.4,
    });
    return;
  }
  noiseBurst(t, {
    type: 'lowpass',
    freq: 1400,
    freqEnd: 180,
    q: 0.6,
    gain: 1.0 * g,
    attack: 0.01,
    decay: 1.1,
  });
  tone(t, {freq: 60, freqEnd: 32, gain: 0.7 * g, attack: 0.01, decay: 0.7});
  // Bits landing
  let at = t + 0.12;
  for (let i = 0; i < 5; i++) {
    noiseBurst(at, {
      type: 'bandpass',
      freq: 900 + Math.random() * 1400,
      freqEnd: 400,
      q: 1.2,
      gain: (0.35 - i * 0.05) * g,
      attack: 0.004,
      decay: 0.12 + Math.random() * 0.1,
    });
    at += 0.08 + Math.random() * 0.18;
  }
}

// Driving or skimming through a dry-stone pasture wall (#184): a crisp rock
// crunch and tumbling cascade of grey fieldstone cobbles.
export function playStoneWallSmash(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  noiseBurst(t, {
    type: 'bandpass',
    freq: 1500,
    freqEnd: 380,
    q: 0.85,
    gain: 0.72 * g,
    attack: 0.004,
    decay: 0.28,
  });
  tone(t, {freq: 98, freqEnd: 46, gain: 0.45 * g, attack: 0.006, decay: 0.3});
  let at = t + 0.045;
  for (let i = 0; i < 6; i++) {
    noiseBurst(at, {
      type: 'bandpass',
      freq: 1200 + Math.random() * 1500,
      freqEnd: 480,
      q: 1.5,
      gain: (0.34 - i * 0.045) * g,
      attack: 0.003,
      decay: 0.09 + Math.random() * 0.08,
    });
    at += 0.055 + Math.random() * 0.09;
  }
}

// A crystal cluster shattering (breakables.js): a glassy crack, then the
// spires bursting into a soft cascade of high, bell-like tinkles (a
// pentatonic scale, so any run of them sounds pleasant). loud is 0..1.
const SHATTER_NOTES = [1318.5, 1480, 1661.2, 1975.5, 2217.5, 2637];
export function playShatter(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  noiseBurst(t, {
    type: 'highpass',
    freq: 4200,
    q: 0.7,
    gain: 0.4 * g,
    attack: 0.002,
    decay: 0.18,
  });
  let at = t + 0.04;
  for (let i = 0; i < 9; i++) {
    const freq =
      SHATTER_NOTES[Math.floor(Math.random() * SHATTER_NOTES.length)];
    const gain = (0.07 - i * 0.005) * g * (0.7 + Math.random() * 0.6);
    tone(at, {freq, gain, attack: 0.004, decay: 0.5 + Math.random() * 0.5});
    tone(at, {freq: freq * 2.01, gain: gain * 0.3, attack: 0.004, decay: 0.3});
    at += 0.04 + Math.random() * 0.11;
  }
}

// Water tower buckling and shearing off: deep metallic tank groan, snapping
// rivets, and pressurized standpipe water rush / geyser hiss.
export function playWaterTowerBurst(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  // Metallic tank groan bending downward
  tone(t, {
    type: 'sawtooth',
    freq: 148,
    freqEnd: 58,
    gain: 0.34 * g,
    attack: 0.015,
    decay: 0.65,
    lowpass: 620,
  });
  tone(t + 0.04, {
    type: 'triangle',
    freq: 292,
    freqEnd: 118,
    gain: 0.24 * g,
    attack: 0.01,
    decay: 0.45,
  });
  // Shearing trestle bolt snaps
  for (let i = 0; i < 3; i++) {
    noiseBurst(t + i * 0.055, {
      type: 'bandpass',
      freq: 2200 + i * 420,
      freqEnd: 950,
      q: 2.2,
      gain: (0.42 - i * 0.08) * g,
      attack: 0.002,
      decay: 0.09,
    });
  }
  // Pressurized standpipe geyser hiss & rushing spray
  noiseBurst(t + 0.08, {
    type: 'bandpass',
    freq: 1850,
    freqEnd: 920,
    q: 0.7,
    gain: 0.62 * g,
    attack: 0.08,
    decay: 1.9,
  });
  noiseBurst(t + 0.14, {
    type: 'highpass',
    freq: 3200,
    q: 0.6,
    gain: 0.28 * g,
    attack: 0.12,
    decay: 2.1,
  });
}

// Water tower tank slamming into the ground: heavy hollow boom + massive deluge
// splash wash.
export function playWaterDeluge(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  tone(t, {
    freq: 82,
    freqEnd: 34,
    gain: 0.85 * g,
    attack: 0.006,
    decay: 0.55,
  });
  tone(t, {
    type: 'triangle',
    freq: 195,
    freqEnd: 74,
    gain: 0.32 * g,
    attack: 0.004,
    decay: 0.32,
    lowpass: 700,
  });
  noiseBurst(t + 0.02, {
    type: 'bandpass',
    freq: 1500,
    freqEnd: 380,
    q: 0.55,
    gain: 1.05 * g,
    attack: 0.025,
    decay: 1.5,
  });
  noiseBurst(t + 0.12, {
    type: 'highpass',
    freq: 2400,
    q: 0.5,
    gain: 0.42 * g,
    attack: 0.04,
    decay: 1.15,
  });
}

// Windpump lattice buckling and rotor wheel flinging off like a Frisbee, with a
// bright bore-pipe water spurt.
export function playWindpumpTwang(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  // Metallic twang/boing as the lattice snaps
  tone(t, {
    type: 'triangle',
    freq: 380,
    freqEnd: 145,
    gain: 0.36 * g,
    attack: 0.003,
    decay: 0.32,
  });
  tone(t + 0.02, {
    type: 'sawtooth',
    freq: 640,
    freqEnd: 260,
    gain: 0.14 * g,
    attack: 0.004,
    decay: 0.24,
    lowpass: 1800,
  });
  // Spinning Frisbee rotor whirr pulses
  for (let i = 0; i < 4; i++) {
    noiseBurst(t + 0.05 + i * 0.11, {
      type: 'bandpass',
      freq: 1400 - i * 160,
      freqEnd: 750,
      q: 1.8,
      gain: (0.28 - i * 0.045) * g,
      attack: 0.015,
      decay: 0.09,
    });
  }
  // Bore-pipe water spurt
  noiseBurst(t + 0.1, {
    type: 'bandpass',
    freq: 2200,
    freqEnd: 1100,
    q: 0.85,
    gain: 0.34 * g,
    attack: 0.04,
    decay: 0.85,
  });
}

// Windmill base crumbling while sails spin off like a giant pinwheel in a flour
// puff.
export function playWindmillWhirl(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  tone(t, {freq: 72, freqEnd: 36, gain: 0.65 * g, attack: 0.008, decay: 0.5});
  noiseBurst(t, {
    type: 'lowpass',
    freq: 1200,
    freqEnd: 240,
    q: 0.7,
    gain: 0.78 * g,
    attack: 0.01,
    decay: 0.75,
  });
  // Rapid pinwheel sail whooshes
  for (let i = 0; i < 5; i++) {
    noiseBurst(t + 0.06 + i * 0.095, {
      type: 'bandpass',
      freq: 620 + (i % 2) * 180,
      freqEnd: 320,
      q: 1.4,
      gain: (0.36 - i * 0.045) * g,
      attack: 0.018,
      decay: 0.085,
    });
  }
}

// Ferris wheel detaching into a runaway rolling wheel: steel groan, rolling
// clatter, and carnival bell accents.
export function playFerrisWheelCrash(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  tone(t, {
    type: 'sawtooth',
    freq: 115,
    freqEnd: 42,
    gain: 0.42 * g,
    attack: 0.012,
    decay: 0.85,
    lowpass: 460,
  });
  noiseBurst(t, {
    type: 'lowpass',
    freq: 1100,
    freqEnd: 220,
    q: 0.65,
    gain: 0.85 * g,
    attack: 0.01,
    decay: 1.1,
  });
  // Playful metallic carnival bell/spoke clangs as gondolas pop loose
  const bells = [784, 987.77, 1174.66, 659.25];
  bells.forEach((freq, i) => {
    tone(t + 0.06 + i * 0.09, {
      type: 'triangle',
      freq,
      gain: (0.14 - i * 0.02) * g,
      attack: 0.003,
      decay: 0.38,
    });
  });
}

// Barns, hay barns, and grain silos: timber crunch + airy golden straw/chaff
// whoosh billowing outward.
export function playBarnChaffBurst(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  tone(t, {
    type: 'triangle',
    freq: 145,
    freqEnd: 46,
    gain: 0.55 * g,
    attack: 0.006,
    decay: 0.32,
    lowpass: 380,
  });
  noiseBurst(t, {
    type: 'lowpass',
    freq: 920,
    freqEnd: 210,
    q: 0.7,
    gain: 0.85 * g,
    attack: 0.006,
    decay: 0.48,
  });
  // Airy rustling straw/chaff plume
  noiseBurst(t + 0.04, {
    type: 'bandpass',
    freq: 2400,
    freqEnd: 950,
    q: 0.9,
    gain: 0.62 * g,
    attack: 0.04,
    decay: 0.92,
  });
}

// Fire lookout tower: snapping timber + brief radio static zap + ascending red
// signal flare pop and whistle.
export function playLookoutFlare(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  // Snapping timber legs
  noiseBurst(t, {
    type: 'bandpass',
    freq: 1200,
    freqEnd: 260,
    q: 0.8,
    gain: 0.8 * g,
    attack: 0.004,
    decay: 0.36,
  });
  // Brief crackling radio spark
  tone(t + 0.04, {
    type: 'sawtooth',
    freq: 1650,
    freqEnd: 620,
    gain: 0.16 * g,
    attack: 0.002,
    decay: 0.08,
    lowpass: 3200,
  });
  // Stray red signal flare pop + skyward whistle
  tone(t + 0.09, {
    type: 'triangle',
    freq: 280,
    freqEnd: 85,
    gain: 0.42 * g,
    attack: 0.003,
    decay: 0.08,
  });
  tone(t + 0.11, {
    type: 'sine',
    freq: 760,
    freqEnd: 1780,
    gain: 0.22 * g,
    attack: 0.03,
    decay: 0.68,
  });
  noiseBurst(t + 0.11, {
    type: 'highpass',
    freq: 2200,
    q: 0.9,
    gain: 0.32 * g,
    attack: 0.04,
    decay: 0.72,
  });
}

// Streetlights, breakwater beacons, and lit poles: crisp electric arc zap +
// delicate glass bulb pop.
export function playElectricZap(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  // Electric arc snap-crackle
  for (let i = 0; i < 3; i++) {
    const zt = t + i * 0.045;
    tone(zt, {
      type: 'sawtooth',
      freq: 2100 - i * 380,
      freqEnd: 340,
      gain: (0.24 - i * 0.05) * g,
      attack: 0.002,
      decay: 0.055,
      lowpass: 4200,
    });
    noiseBurst(zt, {
      type: 'bandpass',
      freq: 3600 + i * 450,
      freqEnd: 1400,
      q: 1.8,
      gain: (0.48 - i * 0.1) * g,
      attack: 0.002,
      decay: 0.05,
    });
  }
  // Soft glass bulb pop
  tone(t + 0.02, {
    type: 'sine',
    freq: 920,
    freqEnd: 410,
    gain: 0.22 * g,
    attack: 0.002,
    decay: 0.045,
  });
}

// Camper trailers and tractors: bouncy hollow tin-can clang cadence.
export function playTinCanClatter(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  const hits = [
    [0.0, 440, 1.0, 0.22],
    [0.13, 595, 0.72, 0.18],
    [0.29, 370, 0.55, 0.16],
    [0.44, 520, 0.36, 0.14],
  ];
  for (const [dt, freq, scale, decay] of hits) {
    tone(t + dt, {
      type: 'square',
      freq,
      freqEnd: freq * 0.86,
      gain: 0.16 * scale * g,
      attack: 0.002,
      decay,
      lowpass: 2400,
    });
    tone(t + dt, {
      type: 'triangle',
      freq: freq * 1.47,
      freqEnd: freq * 1.32,
      gain: 0.14 * scale * g,
      attack: 0.002,
      decay: decay * 0.85,
    });
    noiseBurst(t + dt, {
      type: 'bandpass',
      freq: 2200,
      freqEnd: 900,
      q: 1.5,
      gain: 0.32 * scale * g,
      attack: 0.002,
      decay: 0.06,
    });
  }
}

// Lighthouse tower: Fresnel glass lantern shatter + bright lamp arc cut-out +
// heavy masonry topple groan.
export function playLighthouseShatter(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  // Bright lamp power-down pop + arc
  tone(t, {
    type: 'sawtooth',
    freq: 1480,
    freqEnd: 160,
    gain: 0.26 * g,
    attack: 0.003,
    decay: 0.26,
    lowpass: 3400,
  });
  // Cascading Fresnel glass shards
  const shards = [2450, 3120, 2790, 3680, 2180, 3340];
  shards.forEach((freq, i) => {
    tone(t + 0.01 + i * 0.035, {
      type: 'sine',
      freq,
      gain: (0.14 - i * 0.015) * g,
      attack: 0.002,
      decay: 0.22,
    });
  });
  noiseBurst(t, {
    type: 'highpass',
    freq: 2600,
    q: 0.9,
    gain: 0.65 * g,
    attack: 0.003,
    decay: 0.34,
  });
  // Heavy tower base rumble
  tone(t + 0.03, {
    type: 'triangle',
    freq: 98,
    freqEnd: 38,
    gain: 0.52 * g,
    attack: 0.015,
    decay: 0.78,
    lowpass: 240,
  });
}

// Snowman popping playfully apart: cartoon pop-boing + fluffy snow poof.
export function playSnowmanPop(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  // Cartoon upward pop-boing as the head and hat launch skyward
  tone(t, {
    type: 'sine',
    freq: 195,
    freqEnd: 590,
    gain: 0.42 * g,
    attack: 0.004,
    decay: 0.14,
  });
  tone(t + 0.09, {
    type: 'triangle',
    freq: 460,
    freqEnd: 320,
    gain: 0.24 * g,
    attack: 0.005,
    decay: 0.18,
  });
  // Soft powdery snow poof
  noiseBurst(t + 0.01, {
    type: 'bandpass',
    freq: 1850,
    freqEnd: 720,
    q: 0.85,
    gain: 0.55 * g,
    attack: 0.015,
    decay: 0.42,
  });
}

// Christmas ornaments & festive props: crisp glass pop + bright glockenspiel
// glitter chime cascade.
export function playOrnamentChime(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  // Crisp glass bauble snap
  noiseBurst(t, {
    type: 'highpass',
    freq: 3200,
    q: 1.1,
    gain: 0.45 * g,
    attack: 0.002,
    decay: 0.12,
  });
  // Sparkling festive bell chime arpeggio
  const notes = [1046.5, 1318.5, 1568.0, 1975.5, 2093.0];
  notes.forEach((freq, i) => {
    tone(t + 0.01 + i * 0.045, {
      type: 'sine',
      freq,
      gain: (0.16 - i * 0.018) * g,
      attack: 0.002,
      decay: 0.36,
    });
  });
}

// Cactus: juicy wet succulent pop + soft bouncy squish.
export function playCactusSquish(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  tone(t, {
    type: 'sine',
    freq: 380,
    freqEnd: 115,
    gain: 0.42 * g,
    attack: 0.004,
    decay: 0.13,
  });
  tone(t + 0.08, {
    type: 'triangle',
    freq: 240,
    freqEnd: 460,
    gain: 0.22 * g,
    attack: 0.005,
    decay: 0.11,
  });
  noiseBurst(t, {
    type: 'bandpass',
    freq: 1450,
    freqEnd: 520,
    q: 2.2,
    gain: 0.56 * g,
    attack: 0.006,
    decay: 0.24,
  });
}

// Dinosaur skulls: dry xylophone-like hollow bone clatter + chalky dust puff.
export function playBoneClatter(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  const knocks = [
    [0.0, 880, 1.0, 0.09],
    [0.065, 698, 0.85, 0.08],
    [0.14, 1046, 0.72, 0.075],
    [0.23, 587, 0.65, 0.09],
    [0.33, 784, 0.48, 0.08],
    [0.44, 523, 0.34, 0.09],
  ];
  for (const [dt, freq, scale, decay] of knocks) {
    tone(t + dt, {
      type: 'triangle',
      freq,
      freqEnd: freq * 0.96,
      gain: 0.26 * scale * g,
      attack: 0.002,
      decay,
      lowpass: 3400,
    });
    noiseBurst(t + dt, {
      type: 'bandpass',
      freq: freq * 2.2,
      q: 3.5,
      gain: 0.22 * scale * g,
      attack: 0.001,
      decay: 0.028,
    });
  }
  // Chalky desert dust exhale
  noiseBurst(t + 0.02, {
    type: 'lowpass',
    freq: 780,
    freqEnd: 240,
    q: 0.7,
    gain: 0.42 * g,
    attack: 0.03,
    decay: 0.55,
  });
}

// Tents & windsocks: taut canvas snap-poof + fluttery parachute billow.
export function playTentPop(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  // Canvas snap
  tone(t, {
    type: 'triangle',
    freq: 175,
    freqEnd: 72,
    gain: 0.36 * g,
    attack: 0.004,
    decay: 0.14,
    lowpass: 420,
  });
  // Fluttering fabric flaps as it billows upward
  for (let i = 0; i < 3; i++) {
    noiseBurst(t + 0.02 + i * 0.12, {
      type: 'bandpass',
      freq: 920 - i * 160,
      freqEnd: 380,
      q: 1.2,
      gain: (0.48 - i * 0.11) * g,
      attack: 0.015,
      decay: 0.16,
    });
  }
}

// Campfires: scattering log knocks + crackling ember fountain whoosh.
export function playCampfireBurst(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  // Wood logs knocking apart
  tone(t, {
    type: 'triangle',
    freq: 260,
    freqEnd: 95,
    gain: 0.34 * g,
    attack: 0.003,
    decay: 0.12,
  });
  // Rising ember flame whoosh
  noiseBurst(t + 0.01, {
    type: 'bandpass',
    freq: 640,
    freqEnd: 1650,
    q: 0.85,
    gain: 0.58 * g,
    attack: 0.02,
    decay: 0.52,
  });
  // Spark crackle pops
  for (let i = 0; i < 6; i++) {
    noiseBurst(t + 0.04 + i * 0.075, {
      type: 'highpass',
      freq: 2900 + i * 320,
      q: 1.4,
      gain: (0.24 - i * 0.025) * g,
      attack: 0.002,
      decay: 0.032,
    });
  }
}

// House chimney popping skyward like a champagne cork + flue soot puff.
export function playCorkPop(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  tone(t, {
    type: 'sine',
    freq: 155,
    freqEnd: 720,
    gain: 0.44 * g,
    attack: 0.003,
    decay: 0.095,
  });
  noiseBurst(t + 0.025, {
    type: 'bandpass',
    freq: 1450,
    freqEnd: 460,
    q: 1.3,
    gain: 0.34 * g,
    attack: 0.003,
    decay: 0.14,
  });
}

// Playful sheep/goat bleat & wooly bounce accent on bounds and punts.
export function playSheepBaa(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  const base = 340 + Math.random() * 55;
  // Two quick nasal formant pulses for a cheerful low-poly "baa!"
  for (let i = 0; i < 3; i++) {
    tone(t + i * 0.075, {
      type: 'sawtooth',
      freq: base * (1 - i * 0.05),
      freqEnd: base * (0.92 - i * 0.05),
      gain: (0.14 - i * 0.025) * g,
      attack: 0.01,
      decay: 0.07,
      lowpass: 1350,
    });
  }
  tone(t, {
    type: 'triangle',
    freq: base * 0.5,
    freqEnd: base * 0.44,
    gain: 0.18 * g,
    attack: 0.012,
    decay: 0.24,
  });
}

// Penguin belly-flop into Arctic water: cute chirp + comical plop splash.
export function playPenguinSplash(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  // Cute chirpy squeak
  tone(t, {
    type: 'sine',
    freq: 760,
    freqEnd: 1220,
    gain: 0.18 * g,
    attack: 0.006,
    decay: 0.075,
  });
  // Comical watery belly-flop plop + splash
  tone(t + 0.04, {
    type: 'sine',
    freq: 220,
    freqEnd: 560,
    gain: 0.34 * g,
    attack: 0.004,
    decay: 0.11,
  });
  noiseBurst(t + 0.035, {
    type: 'bandpass',
    freq: 1750,
    freqEnd: 620,
    q: 0.75,
    gain: 0.52 * g,
    attack: 0.01,
    decay: 0.38,
  });
}

// Sailboats & small boats capsizing: wooden hull creak + comical glug-glug bubbles.
export function playBoatGlug(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  // Wooden hull roll groan + initial splash
  tone(t, {
    type: 'triangle',
    freq: 130,
    freqEnd: 58,
    gain: 0.42 * g,
    attack: 0.012,
    decay: 0.38,
    lowpass: 420,
  });
  noiseBurst(t, {
    type: 'bandpass',
    freq: 1300,
    freqEnd: 420,
    q: 0.65,
    gain: 0.62 * g,
    attack: 0.02,
    decay: 0.75,
  });
  // Comical rising bubble glug-glug-glug pops
  const glugs = [
    [0.14, 195, 430],
    [0.31, 235, 510],
    [0.49, 275, 590],
    [0.68, 320, 680],
  ];
  for (const [dt, f0, f1] of glugs) {
    tone(t + dt, {
      type: 'sine',
      freq: f0,
      freqEnd: f1,
      gain: 0.24 * g,
      attack: 0.008,
      decay: 0.09,
    });
  }
}

// Pier planks flipping like wooden dominoes into water splash plumes.
export function playPlankDomino(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  const knocks = [
    [0.0, 310, 1.0],
    [0.06, 390, 0.9],
    [0.13, 275, 0.85],
    [0.2, 460, 0.75],
    [0.28, 340, 0.65],
    [0.37, 420, 0.5],
  ];
  for (const [dt, freq, scale] of knocks) {
    tone(t + dt, {
      type: 'triangle',
      freq,
      freqEnd: freq * 0.78,
      gain: 0.28 * scale * g,
      attack: 0.002,
      decay: 0.095,
      lowpass: 1600,
    });
  }
  // Cascading water splashes as planks slap the surface
  noiseBurst(t + 0.05, {
    type: 'bandpass',
    freq: 1600,
    freqEnd: 520,
    q: 0.7,
    gain: 0.68 * g,
    attack: 0.03,
    decay: 0.85,
  });
}

// Giant mushrooms: spongy cartoon boing + shimmering magical spore twinkle.
export function playMushroomBoing(loud = 1, force = false) {
  if ((!force && !isSfxEventEnabled('smash')) || !ready(force)) return;
  const g = THREE.MathUtils.clamp(loud, 0, 1);
  if (g < 0.02) return;
  const t = ctx.currentTime;
  // Spongy elastic boing
  tone(t, {
    type: 'sine',
    freq: 165,
    freqEnd: 460,
    gain: 0.42 * g,
    attack: 0.004,
    decay: 0.14,
  });
  tone(t + 0.1, {
    type: 'triangle',
    freq: 410,
    freqEnd: 245,
    gain: 0.26 * g,
    attack: 0.006,
    decay: 0.22,
  });
  // Magical spore puff & shimmer
  noiseBurst(t + 0.02, {
    type: 'bandpass',
    freq: 1900,
    freqEnd: 900,
    q: 1.0,
    gain: 0.34 * g,
    attack: 0.02,
    decay: 0.38,
  });
  const twinkles = [880, 1174.66, 1479.98, 1760];
  twinkles.forEach((freq, i) => {
    tone(t + 0.04 + i * 0.05, {
      type: 'sine',
      freq,
      gain: (0.11 - i * 0.015) * g,
      attack: 0.004,
      decay: 0.32,
    });
  });
}

// Crossing through an alien portal wormhole (game-loop.js): a deep sub-bass
// dimensional rush and a warm, shimmering Lydian chord swell that blooms and
// trails off across the jump.
const PORTAL_CHORD = [220, 329.63, 440, 554.37, 659.25, 830.61, 987.77];
export function playPortalWarp(force = false) {
  if ((!force && !isSfxEventEnabled('portal')) || !ready(force)) return;
  const t = ctx.currentTime;
  noiseBurst(t, {
    type: 'bandpass',
    freq: 1400,
    freqEnd: 240,
    q: 1.1,
    gain: 0.42,
    attack: 0.08,
    decay: 1.35,
  });
  tone(t, {
    freq: 110,
    freqEnd: 55,
    gain: 0.32,
    attack: 0.05,
    decay: 1.4,
  });
  for (const [i, freq] of PORTAL_CHORD.entries()) {
    const start = t + i * 0.035;
    tone(start, {
      type: 'triangle',
      freq,
      gain: 0.11 - i * 0.01,
      attack: 0.12 + i * 0.02,
      decay: 2.1,
      lowpass: 2400,
    });
    tone(start + 0.04, {
      freq: freq * 2,
      gain: 0.028,
      attack: 0.16,
      decay: 1.6,
    });
  }
}

const FIREWORK_LEVEL = 0.48;

// Soft mortar launch thump and ascending whistle when near the launch pad.
export function playFireworkLaunch(
  distance = 0.25,
  force = false,
  pan = 0,
  opts = null
) {
  if ((!force && !isSfxEventEnabled('fireworks')) || !ready(force)) return;
  const d = THREE.MathUtils.clamp(distance, 0, 1);
  if (!force && d > 0.48) return;
  let out = bus;
  if (pan && ctx.createStereoPanner) {
    out = ctx.createStereoPanner();
    out.pan.value = THREE.MathUtils.clamp(pan, -1, 1) * 0.7;
    out.connect(bus);
  }
  const loud = Math.max(0.002, (1 - d / 0.52) * FIREWORK_LEVEL);
  const t = ctx.currentTime + (force ? 0.01 : d * 0.6);
  const pitch = 0.92 + Math.random() * 0.16;
  const air = 1 / Math.sqrt(1 + d * 10);

  tone(t, {
    freq: 120 * pitch,
    freqEnd: 52 * pitch,
    gain: Math.max(0.001, 0.34 * loud),
    attack: 0.005,
    decay: 0.14,
    out,
  });
  noiseBurst(t + 0.02, {
    type: 'bandpass',
    freq: Math.max(220, 780 * air * pitch),
    freqEnd: Math.max(420, 2200 * air),
    q: 2.4,
    gain: Math.max(0.001, 0.22 * loud),
    attack: 0.07,
    decay: 0.58,
    out,
  });

  // Gentle rising whistle on tourbillon / diamond-strobe climbs when nearby
  if (opts?.whistle && d < 0.36) {
    const wGain = Math.max(0.001, 0.052 * (1 - d / 0.36) * FIREWORK_LEVEL);
    tone(t + 0.05, {
      type: 'sine',
      freq: 760 * pitch,
      freqEnd: 1580 * pitch,
      gain: wGain,
      attack: 0.12,
      decay: 0.66,
      lowpass: 2000 * air,
      out,
    });
  }
}

// Aerial firework burst (or waterfront pad accent) with speed-of-sound arrival
// delay, charge-scaled sub boom, physical air-absorption rolloff, harbor/valley
// bounce, and effect-matched post-burst sound texture (sizzle, crackle, splits,
// swarm, twinkle, or clean silence).
export function playFireworkBurst(
  distance = 0.4,
  crackle = false,
  force = false,
  pan = 0,
  opts = null
) {
  if ((!force && !isSfxEventEnabled('fireworks')) || !ready(force)) return;
  const d = THREE.MathUtils.clamp(distance, 0, 1);
  if (!force && d > 0.98) return;
  let out = bus;
  if (pan && ctx.createStereoPanner) {
    out = ctx.createStereoPanner();
    out.pan.value = THREE.MathUtils.clamp(pan, -1, 1) * (0.78 - d * 0.35);
    out.connect(bus);
  }
  // Speed-of-sound delay (~2.4 s across ~1.8 km, near-instant up close)
  const t = ctx.currentTime + (force ? 0.02 : 0.04 + d * 2.4);
  const scale = THREE.MathUtils.clamp(opts?.scale ?? 1.0, 0.75, 1.55);
  const style = opts?.audioStyle || (crackle ? 'crackle' : 'clean');
  const type = opts?.type || '';
  const air = 1 / Math.sqrt(1 + d * 18);
  const loud = Math.max(0.002, (1 - d * 0.72) * FIREWORK_LEVEL);
  const jit = 0.93 + Math.random() * 0.14;

  // Low-altitude waterfront pad accents (fountains / mines / angled fans):
  // crisp mortar thwump + rising sparkle hiss, no high-altitude thunder boom
  if (style === 'pad') {
    if (!force && d > 0.52) return;
    const padLoud = Math.max(0.002, (1 - d / 0.55) * FIREWORK_LEVEL);
    tone(t, {
      freq: 136 * jit,
      freqEnd: 48 * jit,
      gain: Math.max(0.001, 0.46 * padLoud),
      attack: 0.004,
      decay: 0.18,
      out,
    });
    noiseBurst(t + 0.01, {
      type: 'bandpass',
      freq: Math.max(400, 1450 * air),
      freqEnd: Math.max(600, 3200 * air),
      q: 1.4,
      gain: Math.max(0.001, 0.28 * padLoud),
      attack: 0.05,
      decay: 0.62,
      out,
    });
    return;
  }

  const isHeavy = type === 'willow' || type === 'brocade' || scale >= 1.28;
  const power = 0.8 + (scale - 0.75) * 0.48;
  const subFreq = ((isHeavy ? 80 : 96) / Math.sqrt(scale)) * jit;
  const subEnd = Math.max(24, (isHeavy ? 27 : 35) * jit);

  // Charge-scaled chesty mortar break + air-absorbed body
  tone(t, {
    freq: subFreq,
    freqEnd: subEnd,
    gain: Math.max(0.001, (isHeavy ? 0.94 : 0.78) * loud * power),
    attack: 0.005,
    decay: isHeavy ? 0.52 : 0.38,
    out,
  });
  noiseBurst(t, {
    type: 'lowpass',
    freq: Math.max(95, (isHeavy ? 380 : 480) * air),
    freqEnd: 74,
    q: 0.8,
    gain: Math.max(0.001, 0.8 * loud * power),
    attack: 0.008,
    decay: isHeavy ? 0.76 : 0.54,
    out,
  });

  // Rolling valley / bay echo swell
  noiseBurst(t + 0.15, {
    type: 'lowpass',
    freq: Math.max(85, 250 * air),
    freqEnd: 62,
    q: 0.7,
    gain: Math.max(0.001, (isHeavy ? 0.42 : 0.3) * loud * power),
    attack: 0.08,
    decay: isHeavy ? 1.18 : 0.84,
    out,
  });

  // Subtle delayed water/ground acoustic bounce when close-to-mid range
  if (d < 0.65) {
    const bounceGain = Math.max(
      0.001,
      0.22 * (1 - d / 0.65) * FIREWORK_LEVEL * power
    );
    noiseBurst(t + 0.24 + d * 0.32, {
      type: 'lowpass',
      freq: Math.max(80, 210 * air),
      freqEnd: 58,
      q: 0.65,
      gain: bounceGain,
      attack: 0.07,
      decay: 0.72,
      out,
    });
  }

  // Crisp shell break crack when reasonably close
  if (d < 0.68) {
    const snapAmt = isHeavy ? 0.44 : 0.62;
    noiseBurst(t, {
      type: 'bandpass',
      freq: Math.max(420, 1750 * air * jit),
      freqEnd: Math.max(180, 480 * air),
      q: 0.65,
      gain: Math.max(0.001, snapAmt * (1 - d / 0.68) * FIREWORK_LEVEL),
      attack: 0.003,
      decay: isHeavy ? 0.18 : 0.22,
      out,
    });
  }

  // Effect-matched post-burst sound texture
  if (d >= 0.84) return;
  const fxFade = (1 - d / 0.84) * FIREWORK_LEVEL;

  if (style === 'crackle') {
    // Dense dragon-egg crackle cloud timed to delayed crackle sparks
    const crackleGain = Math.max(0.001, 0.27 * fxFade);
    for (let i = 0; i < 8; i++) {
      const ct = t + 0.32 + i * 0.105 + Math.random() * 0.08;
      noiseBurst(ct, {
        type: 'bandpass',
        freq: Math.max(900, (2700 + Math.random() * 1800) * air),
        freqEnd: Math.max(600, 1700 * air),
        q: 2.2,
        gain: Math.max(0.001, crackleGain * (0.65 + Math.random() * 0.5)),
        attack: 0.002,
        decay: 0.04,
        out,
      });
    }
  } else if (style === 'sizzle') {
    // Warm cascading golden ember rain sizzle for willows & brocade crowns
    noiseBurst(t + 0.22, {
      type: 'bandpass',
      freq: Math.max(900, 3400 * air),
      freqEnd: Math.max(650, 1850 * air),
      q: 1.1,
      gain: Math.max(0.001, 0.14 * fxFade),
      attack: 0.22,
      decay: 1.25,
      out,
    });
    for (let i = 0; i < 3; i++) {
      noiseBurst(t + 0.45 + i * 0.28 + Math.random() * 0.14, {
        type: 'bandpass',
        freq: Math.max(1000, (3100 + Math.random() * 1200) * air),
        freqEnd: Math.max(700, 2000 * air),
        q: 2.4,
        gain: Math.max(0.001, 0.1 * fxFade),
        attack: 0.003,
        decay: 0.036,
        out,
      });
    }
  } else if (style === 'twinkle') {
    // Sparse high crystalline ticks matching diamond strobe glints
    for (let i = 0; i < 5; i++) {
      const ct = t + 0.48 + i * 0.2 + Math.random() * 0.12;
      noiseBurst(ct, {
        type: 'bandpass',
        freq: Math.max(1200, (4100 + Math.random() * 1700) * air),
        freqEnd: Math.max(900, 2900 * air),
        q: 3.4,
        gain: Math.max(0.001, 0.14 * fxFade * (0.7 + Math.random() * 0.4)),
        attack: 0.0015,
        decay: 0.024,
        out,
      });
    }
  } else if (style === 'splits') {
    // Synchronized secondary mini-break volley right at crossette / cluster bloom
    const splitBase = t + (opts?.splitDelay ?? 0.58);
    const pops = type === 'cluster' ? 6 : 4;
    for (let i = 0; i < pops; i++) {
      const ct = splitBase + i * 0.042 + Math.random() * 0.045;
      noiseBurst(ct, {
        type: 'bandpass',
        freq: Math.max(520, (1450 + Math.random() * 650) * air),
        freqEnd: Math.max(220, 480 * air),
        q: 1.1,
        gain: Math.max(0.001, 0.24 * fxFade * (0.72 + Math.random() * 0.4)),
        attack: 0.002,
        decay: 0.095,
        out,
      });
    }
  } else if (style === 'swarm') {
    // Rapid darting fizzy tourbillon zips as flying-fish stars scatter
    for (let i = 0; i < 5; i++) {
      const ct = t + 0.14 + i * 0.11 + Math.random() * 0.06;
      noiseBurst(ct, {
        type: 'bandpass',
        freq: Math.max(600, (1500 + Math.random() * 800) * air),
        freqEnd: Math.max(900, (2900 + Math.random() * 700) * air),
        q: 2.8,
        gain: Math.max(0.001, 0.16 * fxFade),
        attack: 0.012,
        decay: 0.09,
        out,
      });
    }
  }
}

const GOOSE_LEVEL = 0.28;
let lastGooseStartle = 0;

// Single two-syllable Canada goose alarm call ("hr-ONK!") shaped through a
// nasal vocal-tract bandpass formant plus warm chest fundamental.
function gooseHonk(t0, baseFreq, gainScale, dur, out) {
  const reed = ctx.createOscillator();
  reed.type = 'sawtooth';
  const body = ctx.createOscillator();
  body.type = 'triangle';

  const onset = baseFreq * 0.74;
  const peak = baseFreq * 1.18;
  const tail = baseFreq * 0.96;
  reed.frequency.setValueAtTime(onset, t0);
  reed.frequency.setValueAtTime(onset * 1.05, t0 + 0.038);
  reed.frequency.exponentialRampToValueAtTime(peak, t0 + 0.058);
  reed.frequency.exponentialRampToValueAtTime(tail, t0 + dur);

  body.frequency.setValueAtTime(onset * 2.01, t0);
  body.frequency.exponentialRampToValueAtTime(peak * 2.01, t0 + 0.058);
  body.frequency.exponentialRampToValueAtTime(tail * 2.01, t0 + dur);

  const formant = ctx.createBiquadFilter();
  formant.type = 'bandpass';
  formant.Q.value = 2.8;
  formant.frequency.setValueAtTime(980, t0);
  formant.frequency.exponentialRampToValueAtTime(1280, t0 + 0.062);
  formant.frequency.exponentialRampToValueAtTime(1020, t0 + dur);

  const warmth = ctx.createBiquadFilter();
  warmth.type = 'lowpass';
  warmth.frequency.value = 680;

  const reedGain = ctx.createGain();
  reedGain.gain.value = 0.85;
  const bodyGain = ctx.createGain();
  bodyGain.gain.value = 0.32;

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.exponentialRampToValueAtTime(gainScale * 0.55, t0 + 0.018);
  env.gain.exponentialRampToValueAtTime(gainScale, t0 + 0.062);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  reed.connect(reedGain);
  reedGain.connect(formant);
  reed.connect(warmth);
  body.connect(bodyGain);
  bodyGain.connect(formant);
  formant.connect(env);
  warmth.connect(env);
  env.connect(out);

  reed.start(t0);
  body.start(t0);
  reed.stop(t0 + dur + 0.04);
  body.stop(t0 + dur + 0.04);
}

// Startled flock chorus of overlapping goose honks and brisk wingbeat whooshes
// when buzzing a flying-V skein or flushing grazing meadow geese.
export function playGooseStartle(distance = 0.2, force = false, pan = 0) {
  if ((!force && !isSfxEventEnabled('geese')) || !ready(force)) return;
  const d = THREE.MathUtils.clamp(distance, 0, 1);
  if (!force && d > 0.96) return;
  if (!force && ctx.currentTime - lastGooseStartle < 1.8) return;
  lastGooseStartle = ctx.currentTime;

  let out = bus;
  if (pan && ctx.createStereoPanner) {
    out = ctx.createStereoPanner();
    out.pan.value = THREE.MathUtils.clamp(pan, -1, 1) * (0.72 - d * 0.25);
    out.connect(bus);
  }

  const loud = (1 - d * 0.78) * GOOSE_LEVEL;
  const t = ctx.currentTime + 0.015;
  const voices = [
    [0.0, 415, 1.0, 0.19],
    [0.11, 468, 0.82, 0.16],
    [0.24, 392, 0.76, 0.21],
    [0.39, 446, 0.62, 0.17],
  ];
  for (const [dt, freq, scale, dur] of voices) {
    const jitter = 0.96 + Math.random() * 0.08;
    gooseHonk(t + dt, freq * jitter, loud * scale, dur, out);
  }

  // Heavy wingbeats clapping the air as the flock scatters
  if (d < 0.75) {
    const wingGain = 0.22 * (1 - d / 0.75) * GOOSE_LEVEL;
    for (let i = 0; i < 5; i++) {
      const wt = t + 0.02 + i * 0.082 + Math.random() * 0.018;
      noiseBurst(wt, {
        type: 'bandpass',
        freq: 340 + (i % 2) * 50,
        freqEnd: 195,
        q: 1.1,
        gain: wingGain * (0.85 + Math.random() * 0.3),
        attack: 0.012,
        decay: 0.055,
        out,
      });
    }
  }
}

/** Crisp autocannon shot for Fight Flight. */
export function playGunShot(remote = false, force = false) {
  if ((!force && !isSfxEventEnabled('combat')) || !ready(force)) return;
  const t = ctx.currentTime;
  const vol = remote ? 0.14 : 0.34;
  const pitch = 0.94 + Math.random() * 0.12;
  tone(t, {
    type: 'triangle',
    freq: 210 * pitch,
    freqEnd: 58,
    gain: vol,
    attack: 0.003,
    decay: 0.048,
    lowpass: 650,
  });
  noiseBurst(t, {
    type: 'bandpass',
    freq: 1900 * pitch,
    freqEnd: 700,
    q: 1.2,
    gain: vol * 0.72,
    attack: 0.002,
    decay: 0.036,
  });
}

/** Hit confirmation tick (or resonant kill chime when `kill` is true). */
export function playHitMarker(kill = false, force = false) {
  if ((!force && !isSfxEventEnabled('combat')) || !ready(force)) return;
  const t = ctx.currentTime;
  if (kill) {
    tone(t, {
      type: 'triangle',
      freq: 880,
      freqEnd: 1180,
      gain: 0.24,
      attack: 0.004,
      decay: 0.12,
    });
    tone(t + 0.075, {
      type: 'sine',
      freq: 1320,
      freqEnd: 1560,
      gain: 0.22,
      attack: 0.004,
      decay: 0.18,
    });
  } else {
    tone(t, {
      type: 'triangle',
      freq: 1450,
      freqEnd: 920,
      gain: 0.16,
      attack: 0.002,
      decay: 0.038,
    });
  }
}

/** Missile target acquisition chirp (higher and firmer when locked). */
export function playLockTone(locked = false, force = false) {
  if ((!force && !isSfxEventEnabled('combat')) || !ready(force)) return;
  const t = ctx.currentTime;
  tone(t, {
    type: locked ? 'square' : 'sine',
    freq: locked ? 1180 : 660,
    gain: locked ? 0.11 : 0.08,
    attack: 0.004,
    decay: locked ? 0.09 : 0.055,
    lowpass: 2400,
  });
}

/** Rocket motor whoosh on missile launch. */
export function playMissileLaunch(remote = false, force = false) {
  if ((!force && !isSfxEventEnabled('combat')) || !ready(force)) return;
  const t = ctx.currentTime;
  const vol = remote ? 0.16 : 0.42;
  noiseBurst(t, {
    type: 'bandpass',
    freq: 520,
    freqEnd: 2400,
    q: 0.9,
    gain: vol,
    attack: 0.025,
    decay: 0.38,
  });
  tone(t, {
    type: 'sawtooth',
    freq: 160,
    freqEnd: 460,
    gain: vol * 0.35,
    attack: 0.02,
    decay: 0.26,
    lowpass: 900,
  });
}

/** Urgent radar warning beep when an enemy missile is homing on you. */
export function playMissileWarning(force = false) {
  if ((!force && !isSfxEventEnabled('combat')) || !ready(force)) return;
  const t = ctx.currentTime;
  tone(t, {
    type: 'sawtooth',
    freq: 1480,
    gain: 0.12,
    attack: 0.003,
    decay: 0.065,
    lowpass: 2600,
  });
  tone(t + 0.09, {
    type: 'sawtooth',
    freq: 1760,
    gain: 0.12,
    attack: 0.003,
    decay: 0.065,
    lowpass: 2600,
  });
}

/** Countermeasure flare pop-and-crackle burst. */
export function playFlarePop(remote = false, force = false) {
  if ((!force && !isSfxEventEnabled('combat')) || !ready(force)) return;
  const t = ctx.currentTime;
  const vol = remote ? 0.14 : 0.32;
  for (let i = 0; i < 3; i++) {
    const dt = i * 0.045;
    noiseBurst(t + dt, {
      type: 'highpass',
      freq: 1600 + i * 350,
      q: 0.8,
      gain: vol * (1 - i * 0.18),
      attack: 0.004,
      decay: 0.11,
    });
    tone(t + dt, {
      type: 'triangle',
      freq: 340 - i * 40,
      freqEnd: 95,
      gain: vol * 0.45,
      attack: 0.003,
      decay: 0.05,
    });
  }
}

/** Airburst explosion for missile hits and shoot-downs. */
export function playCombatExplosion(distance = 0, force = false) {
  if ((!force && !isSfxEventEnabled('combat')) || !ready(force)) return;
  const atten = THREE.MathUtils.clamp(1 - distance / 2200, 0.12, 1);
  const t = ctx.currentTime;
  tone(t, {
    type: 'sine',
    freq: 115,
    freqEnd: 32,
    gain: 0.48 * atten,
    attack: 0.006,
    decay: 0.42,
    lowpass: 260,
  });
  noiseBurst(t, {
    type: 'lowpass',
    freq: 1200,
    freqEnd: 180,
    q: 0.7,
    gain: 0.44 * atten,
    attack: 0.008,
    decay: 0.52,
  });
}

// Audition each one-shot from the debug menu and sound lab, even when it's
// switched off
export const SFX_EVENT_PLAYERS = {
  touchdown: () => playTouchdown(0.7, true),
  splash: () => playSplash(0.7, true),
  gear: () => playGear(true, true),
  dialog: () => {
    for (let i = 0; i < 8; i++) {
      setTimeout(() => playDialogBlip('Ray', true), i * 57);
    }
  },
  chime: () => playChime(true),
  thunder: () => playThunder(0.3, true),
  smash: () => {
    playSmash(false, 1, 0.9, true);
    setTimeout(() => playSmash(true, 1, 0, true), 1600);
    setTimeout(() => playShatter(1, true), 3200);
  },
  bump: () => playBump(1, true),
  scrape: () => {
    for (let i = 0; i < 6; i++) {
      setTimeout(() => playScrape(1, i === 0, true), i * 160);
    }
  },
  portal: () => playPortalWarp(true),
  fireworks: () => {
    playFireworkLaunch(0.12, true);
    setTimeout(() => playFireworkBurst(0.18, true, true), 780);
  },
  geese: () => playGooseStartle(0.15, true),
  race: () => {
    for (let i = 0; i < 4; i++) {
      setTimeout(() => playRaceBeep(i === 3, true), i * 1000);
    }
  },
  balloon: () => {
    for (let i = 0; i < 4; i++) {
      setTimeout(() => playBalloonPop(i, i === 3, true), i * 320);
    }
  },
  burner: () => playBurner(0.9, true),
  chuff: () => playChuff(0.9, true),
  railClack: () => playRailClack(0.9, true),
  trainWhistle: () => playTrainWhistle(0.9, true),
  ferryHorn: () => playFerryHorn(0.9, true),
  ski: () => playSnowThump(0.9, true),
  glider: () => {
    playGlideLaunch(true);
    setTimeout(() => playThermalLift(true), 650);
    setTimeout(() => playGlideTouchdown(true), 1450);
  },
  golf: () => {
    playGolfHit('shot', 1, true);
    setTimeout(() => playBallLand('fairway', 0.8, true), 900);
    setTimeout(() => playGolfHit('putt', 0.5, true), 1700);
    setTimeout(() => playBallDrop(true), 2500);
    setTimeout(() => playApplause(1, true), 3000);
  },
  siren: () => playPoliceYelp(true),
  combat: () => {
    playGunShot(false, true);
    setTimeout(() => playMissileLaunch(false, true), 260);
    setTimeout(() => playFlarePop(false, true), 700);
    setTimeout(() => playCombatExplosion(120, true), 1150);
  },
};

// One-click prop destruction sound auditions for debug/debug-sound.html
// (all gated in-game by the 'smash' SFX toggle).
export const SFX_PROP_AUDITIONS = [
  {
    id: 'water-tower-burst',
    label: 'Water tower shear & geyser',
    play: () => playWaterTowerBurst(1, true),
  },
  {
    id: 'water-deluge',
    label: 'Water tower tank deluge',
    play: () => playWaterDeluge(1, true),
  },
  {
    id: 'windpump-twang',
    label: 'Windpump Frisbee & bore spurt',
    play: () => playWindpumpTwang(1, true),
  },
  {
    id: 'windmill-whirl',
    label: 'Windmill pinwheel & flour poof',
    play: () => playWindmillWhirl(1, true),
  },
  {
    id: 'ferris-wheel-crash',
    label: 'Ferris wheel runaway crash',
    play: () => playFerrisWheelCrash(1, true),
  },
  {
    id: 'barn-chaff-burst',
    label: 'Barn & silo golden chaff burst',
    play: () => playBarnChaffBurst(1, true),
  },
  {
    id: 'lookout-flare',
    label: 'Fire lookout snap & signal flare',
    play: () => playLookoutFlare(1, true),
  },
  {
    id: 'electric-zap',
    label: 'Streetlight electric zap & pop',
    play: () => playElectricZap(1, true),
  },
  {
    id: 'tin-can-clatter',
    label: 'Camper trailer tin-can clatter',
    play: () => playTinCanClatter(1, true),
  },
  {
    id: 'lighthouse-shatter',
    label: 'Lighthouse lantern shatter & boom',
    play: () => playLighthouseShatter(1, true),
  },
  {
    id: 'snowman-pop',
    label: 'Snowman pop-boing & snow puff',
    play: () => playSnowmanPop(1, true),
  },
  {
    id: 'ornament-chime',
    label: 'Ornament shatter & glitter chime',
    play: () => playOrnamentChime(1, true),
  },
  {
    id: 'cactus-squish',
    label: 'Cactus juicy pop & squish',
    play: () => playCactusSquish(1, true),
  },
  {
    id: 'bone-clatter',
    label: 'Dino skull xylophone bone clatter',
    play: () => playBoneClatter(1, true),
  },
  {
    id: 'tent-pop',
    label: 'Tent parachute pop & flutter',
    play: () => playTentPop(1, true),
  },
  {
    id: 'campfire-burst',
    label: 'Campfire log scatter & ember burst',
    play: () => playCampfireBurst(1, true),
  },
  {
    id: 'cork-pop',
    label: 'House chimney cork pop',
    play: () => playCorkPop(1, true),
  },
  {
    id: 'sheep-baa',
    label: 'Sheep playful bleat & bounce',
    play: () => playSheepBaa(1, true),
  },
  {
    id: 'penguin-splash',
    label: 'Penguin chirp & belly-flop splash',
    play: () => playPenguinSplash(1, true),
  },
  {
    id: 'boat-glug',
    label: 'Boat capsize & bubble glugs',
    play: () => playBoatGlug(1, true),
  },
  {
    id: 'plank-domino',
    label: 'Pier domino plank cascade & splash',
    play: () => playPlankDomino(1, true),
  },
  {
    id: 'mushroom-boing',
    label: 'Giant mushroom boing & spore shimmer',
    play: () => playMushroomBoing(1, true),
  },
];

// Loops forced on for auditioning in the sound lab, whatever the plane is
// doing (and even when switched off)
const preview = {};
export const SFX_LOOP_KEYS = ['taxi', 'water', 'fall', 'rain', 'waterfall'];

export function setSfxLoopPreview(key, on) {
  preview[key] = on;
}

// Distance from the plane to a fall: its foot on the ground, and height above
// its top
function fallDistance(foot, pos) {
  return Math.hypot(
    pos.x - foot.x,
    pos.z - foot.z,
    Math.max(0, pos.y - foot.top)
  );
}

// The loaded waterfall nearest the plane (or the preview's big falls when none
// is loaded and the sound lab is auditioning it)
function nearestFall(pos) {
  let foot = null;
  let dist = Infinity;
  for (const f of waterfallFeet.values()) {
    const d = fallDistance(f, pos);
    if (d < dist) {
      dist = d;
      foot = f;
    }
  }
  if (!foot && preview.waterfall) {
    foot = FALLS_PREVIEW;
    dist = fallDistance(foot, pos);
  }
  return foot ? {foot, dist} : null;
}

// Glide the falls' sound to the waterfall's foot, where it lands
function placeFalls(foot) {
  if (!fallsPanner) return;
  if (fallsPanner.positionX && fallsPanner.positionY && fallsPanner.positionZ) {
    const now = ctx.currentTime;
    fallsPanner.positionX.setTargetAtTime(foot.x, now, 0.03);
    fallsPanner.positionY.setTargetAtTime(WATER_LEVEL, now, 0.03);
    fallsPanner.positionZ.setTargetAtTime(foot.z, now, 0.03);
  } else if (typeof fallsPanner.setPosition === 'function') {
    fallsPanner.setPosition(foot.x, WATER_LEVEL, foot.z);
  }
}

// The listener is the camera, so what's on screen is what you hear.
// Firefox (desktop and Android) does not implement the AudioParam properties
// (positionX/forwardX/upX) on AudioListener, so fall back to setPosition and
// setOrientation when they are absent.
function placeListener() {
  const l = ctx.listener;
  if (!l) return;
  const p = getCameraWorldPosition();
  if (l.positionX && l.positionY && l.positionZ) {
    l.positionX.value = p.x;
    l.positionY.value = p.y;
    l.positionZ.value = p.z;
  } else if (typeof l.setPosition === 'function') {
    l.setPosition(p.x, p.y, p.z);
  }
  camera.getWorldDirection(listenerForward);
  if (l.forwardX && l.forwardY && l.forwardZ && l.upX && l.upY && l.upZ) {
    l.forwardX.value = listenerForward.x;
    l.forwardY.value = listenerForward.y;
    l.forwardZ.value = listenerForward.z;
    l.upX.value = camera.up.x;
    l.upY.value = camera.up.y;
    l.upZ.value = camera.up.z;
  } else if (typeof l.setOrientation === 'function') {
    l.setOrientation(
      listenerForward.x,
      listenerForward.y,
      listenerForward.z,
      camera.up.x,
      camera.up.y,
      camera.up.z
    );
  }
}

// --- PER FRAME ---
// rain: 0..1 how hard it's raining. Detects touchdowns, splashes and gear
// changes from state, and sets the loops' levels.
export function updateSfxEvents(delta, rain = 0) {
  const anyPreview = SFX_LOOP_KEYS.some((k) => preview[k]);
  if (delta <= 0 || !ready(anyPreview)) {
    lastGround = state.isOnGround;
    lastWater = state.isOnWater;
    lastGear = state.gearWanted;
    lastY = planeGroup.position.y;
    lastSpeed = Math.max(0, state.flightSpeedMultiplier || 0);
    return;
  }
  const paused = state.isPaused;
  // (on a ride, your own vehicle waits out of hearing: ride.js)
  const speed = state.riding
    ? 0
    : Math.max(0, state.flightSpeedMultiplier || 0);
  const onGround = state.isOnGround && !state.riding;
  const onWater = state.isOnWater && !state.riding;

  // Vertical speed, units/s (positive falling), smoothed
  const y = planeGroup.position.y;
  if (lastY !== null && !paused) {
    const rate = (lastY - y) / delta;
    fallRate += (rate - fallRate) * Math.min(1, delta * 4);
  }
  lastY = y;

  // Ignore what the spawn looks like for the first moment
  const settled = ctx.currentTime - startedAt > 2;
  if (settled && !paused && !state.isFreeCamera) {
    const now = ctx.currentTime;
    const impact = THREE.MathUtils.clamp(
      0.3 + fallRate / 60 + speed * 0.3,
      0,
      1
    );
    if (onGround && lastGround === false && now - lastTouchdown > 0.5) {
      lastTouchdown = now;
      playTouchdown(impact);
    }
    if (onWater && lastWater === false && now - lastTouchdown > 0.5) {
      lastTouchdown = now;
      playSplash(impact);
    }
    // Only the seaplane's pontoons and the twin's and jet's wheels move
    const movingGear = ['seaplane', 'twin', 'jet'].includes(activePlaneType);
    if (lastGear !== null && state.gearWanted !== lastGear && movingGear) {
      playGear(state.gearWanted);
    }
  }
  lastGround = state.isOnGround;
  lastWater = state.isOnWater;
  lastGear = state.gearWanted;

  // The buggy only makes noise when something happens: a swell of rumble as
  // it speeds up or slows down that dies away at a steady speed, a gravel
  // crunch while it slides, and spray on the water. A steady cruise is quiet
  const buggy = activePlaneType === 'buggy';
  if (lastSpeed !== null && !paused) {
    const rate = (Math.abs(speed - lastSpeed) * 150) / delta;
    speedRate += (rate - speedRate) * Math.min(1, delta * 8);
  }
  lastSpeed = speed;
  const swellTarget = THREE.MathUtils.clamp((speedRate - 4) / 26, 0, 1);
  // Builds quickly, then fades over about a second and a half
  const swellRate = swellTarget > buggySwell ? 10 : 2;
  buggySwell += (swellTarget - buggySwell) * Math.min(1, delta * swellRate);

  // Taxi rumble on land, rising with ground speed; the buggy's follows the
  // swell instead
  const rolling = THREE.MathUtils.clamp(speed / 0.6, 0, 1);
  const groundRoll = buggy ? rolling * buggySwell : rolling;
  const taxiRoll = preview.taxi ? 0.6 : onGround ? groundRoll : 0;
  setLoop(
    loops.taxi.gain.gain,
    isSfxEventEnabled('taxi') || preview.taxi ? 0.5 * taxiRoll : 0,
    0.08
  );
  setLoop(loops.taxi.filter.frequency, 120 + taxiRoll * 260);

  // Surface-aware tyre slide sound while the buggy drifts or brakes hard
  // (or the edges of your skis, ski.js)
  const skis = state.riding === 'ski' && !paused ? state.skiNoise : null;
  const slide = buggy && onGround && !skis ? state.buggySlide || 0 : 0;
  const crunch = skis
    ? isSfxEventEnabled('ski')
      ? skis.edge
      : 0
    : isSfxEventEnabled('taxi')
      ? slide
      : 0;
  const surf = skis ? 'ice' : state.buggyTelemetry?.surface || 'dirt';
  const isSmoothSurf =
    surf === 'tarmac' || surf === 'wet_tarmac' || surf === 'ice';
  // Loose gravel/dirt has stone flutter; tarmac/ice sounds smoother & brighter
  const grit = isSmoothSurf
    ? 0.92 + 0.08 * Math.random()
    : 0.75 + 0.25 * Math.random();
  const baseFreq =
    surf === 'ice'
      ? // (duller in deep powder)
        1400 - 950 * (skis?.deep ?? 0)
      : isSmoothSurf
        ? 1200
        : surf === 'snow' || surf === 'snow_road'
          ? 620
          : 800;
  setLoop(
    loops.crunch.gain.gain,
    (surf === 'ice' ? 0.2 : 0.3) * crunch * grit,
    0.05
  );
  setLoop(
    loops.crunch.filter.frequency,
    baseFreq + crunch * (900 - 500 * (skis?.deep ?? 0)),
    0.05
  );

  // Water: gentle lapping when resting, a hiss of spray when moving. The
  // buggy laps only when slow, and sprays only turning hard, braking or
  // speeding up
  const fishing = state.riding === 'fishing';
  const waterOn =
    preview.water || (isSfxEventEnabled('water') && (onWater || fishing));
  const buggySpray = Math.max(state.buggySpray || 0, buggySwell);
  const waterRoll = preview.water || fishing ? 0 : buggy ? buggySpray : rolling;
  const calm = buggy ? 1 - THREE.MathUtils.clamp(speed / 0.2, 0, 1) : 1;
  const lap = (fishing ? 0.26 : 0.22) * calm;
  setLoop(loops.water.gain.gain, waterOn ? lap + 0.5 * waterRoll : 0, 0.2);
  setLoop(loops.water.swellDepth.gain, waterOn ? lap * 0.7 : 0, 0.2);
  setLoop(loops.water.filter.frequency, 450 + waterRoll * 1600);

  // Falling: wind rushing past as the plane drops out of the sky, below its
  // stall speed (the speed multiplier is in 150-knot steps), or rushing past
  // skis / a hang glider sail
  const airborne = !onGround && !onWater && !state.isFreeCamera;
  const skiAir = skis ? skis.air || 0 : 0;
  const glider = state.riding === 'glide' && !paused ? state.gliderNoise : null;
  const gliderThermal = glider ? glider.thermal || 0 : 0;
  const falling = preview.fall
    ? 0.8
    : skis
      ? skis.wind * 0.5 + skiAir * 0.16
      : glider
        ? 0.14 + glider.wind * 0.52 + gliderThermal * 0.12
        : airborne && speed * 150 < planeHandling().stallKts
          ? THREE.MathUtils.clamp(fallRate / 120, 0, 1)
          : 0;
  const windKey = skis ? 'ski' : glider ? 'glider' : 'fall';
  setLoop(
    loops.fall.gain.gain,
    isSfxEventEnabled(windKey) || preview.fall ? 0.45 * falling : 0,
    0.2
  );
  setLoop(
    loops.fall.filter.frequency,
    500 + falling * 900 + skiAir * 320 + gliderThermal * 420
  );

  // Rain on the canopy
  const rainAmount = preview.rain ? 1 : THREE.MathUtils.clamp(rain, 0, 1);
  setLoop(
    loops.rain.gain.gain,
    isSfxEventEnabled('rain') || preview.rain ? 0.5 * rainAmount : 0,
    0.5
  );

  // The falls: roar carries far, spray only up close
  const fall = nearestFall(
    state.riding ? getCameraWorldPosition() : planeGroup.position
  );
  if (fall) placeFalls(fall.foot);
  placeListener();
  const near = preview.waterfall
    ? 0.85
    : fall
      ? THREE.MathUtils.clamp(
          1 - (fall.dist - FALLS_NEAR) / (FALLS_FAR - FALLS_NEAR),
          0,
          1
        )
      : 0;
  const fallsOn = isSfxEventEnabled('waterfall') || preview.waterfall;
  setLoop(loops.roar.gain.gain, fallsOn ? 0.7 * near * near : 0, 0.3);
  setLoop(loops.spray.gain.gain, fallsOn ? 0.35 * Math.pow(near, 4) : 0, 0.3);
}
