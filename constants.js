// --- CONSTANTS ---
// Settings that change at runtime (SEGMENTS, RENDER_DISTANCE, flight speed...)
// live in state.js instead.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {ART_CLOUDS, ART_PAINTED, ART_POST, ART_SMOOTH} from './art-style.js';
import {state} from './state.js';
import {IMPERIAL} from './i18n.js';

// Terrain parameters
export const CHUNK_SIZE = 1500;
export const WATER_LEVEL = 40;
export const MOUNTAIN_LEVEL = 180;
// The distant terrain ring's grid (far-terrain.js): world units per far cell
// and grid squares per cell (~167-unit spacing). Near chunks morph toward
// this grid's heights before they meet the ring (terrain-gen.js).
export const FAR_CELL = 9000;
export const FAR_SEGMENTS = 54;
// The ring is drawn this much lower, so near terrain always draws over it
export const FAR_SINK = 12;
export const CLOUD_OPACITY = 0.55;

// Lighthouse parameters
export const LIGHTHOUSE_CHUNK_X = 5;
export const LIGHTHOUSE_CHUNK_Z = 2;
export const LIGHTHOUSE_CHUNK_KEY = `${LIGHTHOUSE_CHUNK_X},${LIGHTHOUSE_CHUNK_Z}`;
// three.js r155+ uses physical light units (candela) for spotlights.
// Converted from the legacy-tuned 3.5 to preserve illuminance at the ~600 m
// beam target distance. Verify visually on a night flight.
export const LIGHTHOUSE_LIGHT_INTENSITY = 800000;
export const LIGHTHOUSE_BEAM_OPACITY_MIN = 0.08;
export const LIGHTHOUSE_BEAM_OPACITY_MAX = 0.25;

// Custom Map Parameters
export const MAP_WORLD_SIZE = 10000 * ChillFlightLogic.SCALE;
export const MAP_HEIGHT_SCALE = 400;

// Flight parameters
export const BASE_FLIGHT_SPEED = 2.5;
// World units to meters: 1 unit is 1 m on the altimeter and distance readouts
export const UNITS_TO_M = 1;
export const M_TO_FT = 3.28084;
export const M_TO_MI = 1 / 1609.344;
export const TURN_SPEED = 0.03;
// The top of the sky follows the cloud deck: see CEILING in
// flight-physics-logic.js
// Engine contrails (particles.js) ease in over this band below the top of
// the sky (units under underCloudsCeiling in flight-physics-logic.js, the top
// of the sky with ?aboveClouds=0): none until START under it, full by
// FULL under it, so with the usual 3,000 m clouds (top at 2,900) they start
// at 1,800 m and are full at 2,200 m, before the thin air
export const CONTRAILS_BELOW_CEILING = {START: 1100, FULL: 700};

// Sea-level speed of sound in knots (displayed HUD KTS)
export const MACH_1_KTS = 661;

// Converts internal speed (world units/s) to the HUD readout:
// - Planes read in KTS: 1:1 up to the biplane's 40 kt stall, then easing
//   to 0.5 kt per unit/s from the biplane's top speed (140 kts at 280) up
//   to the jet's (550 kts at 1100, breaking Mach 1 = 661 kts in a dive).
// - The buggy reads 161 KM/H (100 MPH in English (US)) at its 300 units/s
//   top speed, a bit over half the planes' scale: it's about 3x a real
//   buggy's size and its chase camera rides high, so the planes' scale
//   felt about twice as fast as it looked.
export function displaySpeed(
  unitsPerSec,
  planeType = 'seaplane',
  imperial = IMPERIAL
) {
  const u = Math.max(0, unitsPerSec);
  if (planeType === 'buggy') {
    const kph = (u * 100 * 1.609344) / 300;
    return Math.round(imperial ? kph / 1.609344 : kph);
  }
  if (u <= 40) return Math.round(u);
  if (u < 280) return Math.round(40 + ((u - 40) * 100) / 240);
  return Math.round(u * 0.5);
}

export function speedUnit(planeType = 'seaplane', imperial = IMPERIAL) {
  if (planeType === 'buggy') return imperial ? 'MPH' : 'KM/H';
  return 'KTS';
}

// Each plane's speed and handling, in world units/s (displayed via
// displaySpeed; README, "Planes"):
// - topKts: the throttle's top speed (units/s; 140/190/240/550 kts on HUD)
// - stallKts: below this it starts to fall out of the sky, fully 20 units/s
//   lower; levelKts: at and above this it holds its height, sinking more the
//   slower it flies below it
// - accelKts, decelKts: how fast the throttle speeds it up and slows it down
//   (units/s per second)
// - diveGain: how much a dive speeds it up and a climb slows it, as a share
//   of its top speed going straight down or up (the throttle slider stays
//   put; flight-physics-logic.js, pitchedTarget)
// - agility: how quickly it rolls and pitches toward the controls and how
//   sharply it turns for a given bank (1 for the seaplane)
// - rollRate: its roll rate (radians per second); a barrel roll goes at 70%
//   of this (BARREL_ROLL_SPEED in game-loop.js)
// - loopRate / loopSwing / loopDip / loopAccel: per-plane loop pitch rate,
//   apex float swing (rad/s), apex speed loss share, and onset acceleration
//   (rad/s^2; see LOOP and loopRateAt in flight-physics-logic.js)
export const PLANE_HANDLING = {
  biplane: {
    topKts: 280,
    stallKts: 40,
    levelKts: 80,
    accelKts: 40,
    decelKts: 30,
    diveGain: 0.4,
    agility: 1.3,
    rollRate: 3.7,
    loopRate: 2.85,
    loopSwing: 0.55,
    loopDip: 0.24,
    loopAccel: 6.5,
  },
  seaplane: {
    topKts: 380,
    stallKts: 55,
    levelKts: 100,
    accelKts: 50,
    decelKts: 30,
    diveGain: 0.35,
    agility: 1,
    rollRate: 2.8,
    loopRate: 2.15,
    loopSwing: 0.38,
    loopDip: 0.2,
    loopAccel: 4.8,
  },
  twin: {
    topKts: 480,
    stallKts: 52,
    levelKts: 95,
    accelKts: 70,
    decelKts: 45,
    diveGain: 0.35,
    agility: 1.05,
    rollRate: 2.95,
    loopRate: 2.05,
    loopSwing: 0.36,
    loopDip: 0.21,
    loopAccel: 5.0,
  },
  jet: {
    topKts: 1100,
    stallKts: 75,
    levelKts: 130,
    accelKts: 95,
    decelKts: 35,
    diveGain: 0.3,
    agility: 1,
    rollRate: 4.1,
    loopRate: 2.45,
    loopSwing: 0.28,
    loopDip: 0.12,
    loopAccel: 7.0,
  },
  // The buggy (buggy.js) drives rather than flies: only its top speed
  // forward is used (300 units/s, shown as 161 KM/H), and it never stalls.
  buggy: {
    topKts: 300,
    stallKts: 0,
    levelKts: 0,
    accelKts: 0,
    decelKts: 0,
    diveGain: 0,
    agility: 1,
    rollRate: 0,
    loopRate: 0,
    loopSwing: 0,
    loopDip: 0,
    loopAccel: 0,
  },
};

// Height of each plane's origin above the water surface when floating at rest:
// the seaplane rests on its lowered pontoons (~0.5 m keel draft), while wheeled
// planes float low on their fuselage/nacelle bellies (retractable gear stowed,
// fixed biplane gear submerged).
export const PLANE_WATER_HEIGHT = {
  seaplane: 4.55,
  biplane: 1.15,
  twin: 1.1,
  jet: 0.75,
};

function swellSmoothstep(v, min, max) {
  if (v <= min) return 0;
  if (v >= max) return 1;
  const u = (v - min) / (max - min);
  return u * u * (3 - 2 * u);
}

const _defaultSwell = {height: 0, slopeX: 0, slopeZ: 0, calm: 1};

// CPU mirror of WATER_SWELL_GLSL (terrain-geometry.js), calmed in shallow water
// (depth = WATER_LEVEL - terrainHeight) over 1..6 units just like the water
// vertex shader so floating planes and their shadows ride the drawn waves.
export function waterSwell(x, z, t, depth = Infinity, out = _defaultSwell) {
  const calm = depth >= 6 ? 1 : swellSmoothstep(depth, 1, 6);
  out.calm = calm;
  if (calm <= 0) {
    out.height = 0;
    out.slopeX = 0;
    out.slopeZ = 0;
    return out;
  }
  const amp = (0.8 + Math.sin(x * 0.0002) * Math.cos(z * 0.00025) * 0.4) * calm;
  const p1 = (x * 0.944 + z * 0.33) * 0.018 + t;
  const p2 = (x * -0.371 + z * 0.928) * 0.013 + t * 0.8;
  const p3 = (x * 0.664 + z * -0.747) * 0.031 + t * 1.3;
  out.height =
    (0.8 * Math.sin(p1) + 0.6 * Math.sin(p2) + 0.35 * Math.sin(p3)) * amp;
  const g1 = 0.8 * 0.018 * Math.cos(p1);
  const g2 = 0.6 * 0.013 * Math.cos(p2);
  const g3 = 0.35 * 0.031 * Math.cos(p3);
  out.slopeX = (g1 * 0.944 + g2 * -0.371 + g3 * 0.664) * amp;
  out.slopeZ = (g1 * 0.33 + g2 * 0.928 + g3 * -0.747) * amp;
  return out;
}

// Feature Flags
export const ENABLE_BARNS = true;
export const ENABLE_MONASTERIES = true;
export const ENABLE_CASTLE_RUINS = true;

export const THEME = ChillFlightLogic.THEME;

// GLSL: the anime style's towering horizon clouds, shared by the sky (which
// draws them) and the moon (which hides behind them), so both agree on
// where they are. Tall clouds built from stacked round puffs rise from the
// horizon in some directions. The horizon is split into 48 slices (a whole
// number, so there's no seam where the angle wraps); each slice in a tower
// region holds a big base puff, a smaller one on top, one bulging to the
// side and a column below. Each in-game day has its own skyline, which
// drifts slowly around the horizon with the cloud clock. Empty without the
// anime clouds.
// The towers' layout (updateTowerSlices in sky-uniforms.js): how often
// they rise (the tower field's threshold), and the number of slices
export const TOWER_THRESHOLD = 0.64;
export const TOWER_SLICES = 48;
export const TOWER_GLSL = ART_CLOUDS
  ? `
#define ANIME_TOWERS
// How big the towers' puffs are
#define TOWER_SCALE 1.1
const float TOWER_SLICES = 48.0;
const float TOWER_SLICE_W = 6.2831853 / TOWER_SLICES; // a slice's width in h units
// How fast the skyline drifts around the horizon (slices per second of
// cloud time): about 7.5 degrees in three minutes
const float TOWER_DRIFT = 0.006;
// The towers' outline around the horizon, worked out on the CPU each frame
// (updateTowerSlices in sky-uniforms.js), TOWER_PROFILE_PER_SLICE samples a
// slice: r the top of the towers (in slices above the horizon; very low
// where there are none) and g its slope, b their bottom (very low over a
// tower's column, which reaches down to the horizon; above it, the
// underside of a puff bulging out to the side) and a its slope
uniform sampler2D uTowerProfile;
const float TOWER_PROFILE_PER_SLICE = 64.0;
// The towers stand on the visible horizon, the far edge of the land and
// sea, which drops below eye level as the camera climbs. Measured from eye
// level instead, their straight-sided columns showed below the horizon from
// high up, like tombstones.
uniform float uTowerHorizon;

// Signed distance (in slices; negative inside, roughly) from the direction
// dir to the towers' outline, measured at a point \`offset\` (in slices)
// away. time is the cloud clock. A tower fills the span between its bottom
// and top, so this is the height outside that span, scaled by the edge's
// slope into a distance.
// (Testing every puff shape per pixel instead cost the sky shader 10-13 ms
// a frame on a busy horizon, M1 MacBook Air, mid.)
float towerDistance(vec3 dir, float time, vec2 offset) {
  float h = dir.y - uTowerHorizon;
  // (No tower reaches above about 1.9 base-puff radii, 0.3 * TOWER_SCALE)
  if (h < -0.12 || h > 0.3 * TOWER_SCALE) return 1e9;
  float x = (atan(dir.x, dir.z) / 6.2831853 + 0.5) * TOWER_SLICES + time * TOWER_DRIFT
          + offset.x;
  float y = h / TOWER_SLICE_W + offset.y;
  // Texel centers sit at half-sample offsets
  float u = (x + 0.5 / TOWER_PROFILE_PER_SLICE) / TOWER_SLICES;
  vec4 profile = texture2D(uTowerProfile, vec2(u, 0.5));
  return max((y - profile.r) / sqrt(1.0 + profile.g * profile.g),
             (profile.b - y) / sqrt(1.0 + profile.a * profile.a));
}

// Lumpy, cauliflower outlines instead of smooth round puffs: near a tower the
// outline is looked up a little off, by noise that drifts with it, in rounded
// lobes with sharp creases between (|2n - 1|). Moving the lookup, not the
// distance, keeps the steep sides from shooting up into spikes.
vec2 towerLumpsAt(vec2 at) {
  at *= 8.0 / 3.0;
  float billow = abs(noise(at) * 2.0 - 1.0) * 0.7
               + abs(noise(at * 2.3 + 17.0) * 2.0 - 1.0) * 0.3;
  return vec2((noise(at * 0.5 + 31.0) - 0.5) * 0.5, 0.14 - billow * 0.36);
}
// The distance to the towers' lumpy outline; lumps is how far off it was
// looked up. Needs CLOUD_GLSL (noise).
float lumpyTowerDistance(vec3 dir, float time, out vec2 lumps) {
  lumps = vec2(0.0);
  float dist = towerDistance(dir, time, lumps);
  if (dist < 0.6) {
    float x = (atan(dir.x, dir.z) / 6.2831853 + 0.5) * TOWER_SLICES;
    vec2 at = vec2(x + time * TOWER_DRIFT, (dir.y - uTowerHorizon) / TOWER_SLICE_W);
    lumps = towerLumpsAt(at);
    // The noise doesn't repeat once round the horizon, so the last slice
    // before the angle wraps (due north) blends into the first one's lumps
    float wrap = smoothstep(TOWER_SLICES - 1.0, TOWER_SLICES, x);
    if (wrap > 0.0) {
      lumps = mix(lumps, towerLumpsAt(at - vec2(TOWER_SLICES, 0.0)), wrap);
    }
    dist = towerDistance(dir, time, lumps);
  }
  return dist;
}

// How opaque the towers are at a distance dist from their outline, at
// height h: bases dissolve into the horizon haze, and the towers fade out as
// the sky turns overcast (they'd be hidden behind the deck)
float towerAlphaAt(float dist, float h, float overcast) {
  h -= uTowerHorizon;
  return (1.0 - smoothstep(-0.03, 0.0, dist)) * smoothstep(-0.01, 0.06, h)
       * (1.0 - smoothstep(0.35, 0.65, overcast));
}
`
  : '';

// GLSL: the sun's hot core in the sky's color, narrow enough that fog adds it
// per pixel. Needs nothing else.
export const SUN_CORE_GLSL = `
// Soft fade below the horizon so there's never a sharp cut across the sun
float sunGlowFade(vec3 d) {
  return smoothstep(-0.12, 0.04, d.y);
}

// Hot core: golden-amber at the horizon, brilliant white higher up
vec3 sunCoreAt(vec3 d, vec3 sunDir) {
  float horizonExtinction = smoothstep(-0.01, 0.12, sunDir.y);
  vec3 coreColor = mix(vec3(1.0, 0.65, 0.25), vec3(1.0, 0.95, 0.8), horizonExtinction);
  float coreStrength = mix(0.8, 2.5, horizonExtinction) * smoothstep(-0.01, 0.05, sunDir.y);
  return coreColor * pow(max(0.0, dot(d, sunDir)), 512.0) * coreStrength * sunGlowFade(d);
}
`;

// Shared by every material's injected directional-fog shader code; the game
// loop updates the values each frame.
// GLSL: the sky's color looking in direction d (normalized): the palette's
// horizon-to-zenith gradient plus the sun's glow, halo and (scaled by
// coreAmount) hot core. The sky dome, the directional fog and water
// reflections all use this, so distant terrain fades into exactly the sky
// behind it and the water mirrors the same sky.
export const SKY_COLOR_GLSL = `
${SUN_CORE_GLSL}
// The sky's color along d is built from three parts, so that fog can compute
// the smooth ones per vertex and only the sun's narrow hot core per pixel
// (see FOG_SKY_VERTEX_GLSL): skyColorAt(d) = combineSky(skyBaseAt(d), skyGlowAt(d),
// sunCoreAt(d) * coreAmount).

// How stormy the sky is (0 to 1), snow less than rain
uniform float uStormSky;

// Under a storm deck the warm colors of a low sun go slate mauve like the
// clouds' undersides, or the horizon and its fog are a bare beige strip below
// them. Some gold stays toward the sun.
vec3 stormMute(vec3 col, vec3 d, vec3 sunDir) {
  float warmth = smoothstep(0.0, 0.3, col.r - col.b);
  float toward = max(0.0, dot(d, sunDir));
  float amount = uStormSky * warmth * (0.85 - 0.6 * pow(toward, 5.0));
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  return mix(col, lum * vec3(0.66, 0.63, 0.82), amount);
}

vec3 skyBaseAt(vec3 d, vec3 topCol, vec3 bottomCol, vec3 sunDir) {
  float h = d.y;
${
  ART_CLOUDS
    ? `
  // Anime sky: by day a deeper, more saturated zenith over a bluer horizon,
  // and the deep blue reaching further down, so white clouds stand out
  float animeDay = smoothstep(0.05, 0.3, sunDir.y);
  float animeTopLum = dot(topCol, vec3(0.299, 0.587, 0.114));
  // (a cerulean zenith, nudged from violet toward cyan, over a pale, faintly
  // warm horizon: the clear skies of a Ghibli film)
  vec3 animeTop = clamp(mix(vec3(animeTopLum), topCol, 1.9) * 0.78, 0.0, 1.0);
  animeTop = mix(animeTop, animeTop * vec3(0.8, 1.04, 1.0), 0.6);
  // (some days' palettes are a flat steel blue: each leans halfway to cerulean,
  // keeping its own brightness)
  animeTop = mix(animeTop, vec3(0.42, 1.0, 1.72) * dot(animeTop, vec3(0.299, 0.587, 0.114)), 0.5);
  topCol = mix(topCol, animeTop, animeDay);
  float animeBottomLum = dot(bottomCol, vec3(0.299, 0.587, 0.114));
  vec3 animeBottom = clamp(mix(vec3(animeBottomLum), bottomCol, 1.15), 0.0, 1.0);
  animeBottom = mix(animeBottom, vec3(0.93, 0.95, 0.92) * max(animeBottomLum, 0.6), 0.22);
  bottomCol = mix(bottomCol, animeBottom, animeDay);
  h = h > 0.0 ? pow(h, mix(1.0, 0.6, animeDay)) : h;
`
    : ''
}
  // Around sunrise and sunset the sky varies around the compass, not just
  // with height: warm and luminous toward the sun, cooling smoothly through
  // soft apricot at 90 degrees into crisp twilight blue opposite, with a
  // cool steel-blue earth's shadow and a delicate warm-salmon belt of Venus.
  float dusk = (1.0 - smoothstep(0.02, 0.34, abs(sunDir.y))) * smoothstep(-0.21, -0.02, sunDir.y);
  vec3 col;
  // dusk depends only on the sun, so every pixel takes the same branch; the
  // compass-dependent work is skipped for most of the day and night.
  if (dusk <= 0.0) {
    col = h < 0.0 ? bottomCol : mix(bottomCol, topCol, pow(h, 0.6));
  } else {
    vec2 sunH = length(sunDir.xz) > 0.001 ? normalize(sunDir.xz) : vec2(1.0, 0.0);
    vec2 dirH = length(d.xz) > 0.001 ? normalize(d.xz) : sunH;
    float toward = dot(dirH, sunH) * 0.5 + 0.5; // 1 toward the sun, 0 away
    float goldenHour = smoothstep(0.08, 0.24, sunDir.y);
    float postSun = smoothstep(0.02, -0.09, sunDir.y);
    // Keep zenith crisp, rich twilight cobalt/navy (and clear azure in golden hour) without violet drift.
    float topLum = dot(topCol, vec3(0.299, 0.587, 0.114));
    topCol = clamp(mix(vec3(topLum), topCol, 1.0 + 0.28 * dusk + 0.22 * goldenHour), 0.0, 1.0);
    // Warm sunward horizon stays vibrant golden-apricot in golden hour and rich
    // coral/amber at sunset, capped cleanly below 1.0 so high-altitude glow never clips.
    vec3 goldenSunHoriz = vec3(0.95, 0.77, 0.42);
    vec3 warmSide = min(mix(bottomCol, vec3(1.0, 0.72, 0.38), 0.24) * 1.05, vec3(0.95, 0.93, 0.90));
    warmSide = mix(warmSide, goldenSunHoriz, goldenHour * 0.62);
    // Cool atmospheric twilight blue opposite the sun (strictly blue-slate, never violet)
    vec3 coolAir = mix(topCol, vec3(0.28, 0.46, 0.74), 0.44 * (1.0 - postSun * 0.52));
    vec3 dayBlueHoriz = mix(topCol, vec3(0.56, 0.76, 0.94), 0.48);
    vec3 coolSide = mix(coolAir, dayBlueHoriz, goldenHour * 0.85);
    coolSide = mix(coolSide, bottomCol * vec3(0.98, 0.82, 0.72), 0.10 * (1.0 - postSun) * (1.0 - goldenHour));
    // 90 deg bridge: warm peach-apricot at sunset, crisp clear sky-blue in golden hour,
    // cooling cleanly into twilight blue after sunset
    vec3 midApricot = mix(bottomCol, vec3(0.98, 0.70, 0.48), 0.38);
    vec3 midSide = mix(midApricot, dayBlueHoriz, goldenHour * 0.78);
    midSide = mix(midSide, coolAir, postSun * 0.42);
    float tSun = smoothstep(0.08, 0.92, toward);
    vec3 compassCol = tSun < 0.5
      ? mix(coolSide, midSide, tSun * 2.0)
      : mix(midSide, warmSide, (tSun - 0.5) * 2.0);
    // Full compass separation through sunset & afterglow so opposite horizons
    // never leak warm bottomCol into cool dusk navy
    float compassWeight = smoothstep(-0.20, -0.07, sunDir.y) * (1.0 - smoothstep(0.14, 0.32, sunDir.y));
    vec3 horizonCol = mix(bottomCol, compassCol, max(dusk, compassWeight));
    // Warm glow climbs higher toward the sun at sunset, while crisp blue stays
    // lower into the upper sky during golden hour.
    float gradientPow = mix(0.6, mix(0.42, mix(0.84, 0.54, goldenHour), toward), dusk);
    if (h < 0.0) {
      col = horizonCol;
    } else {
      float t = pow(h, gradientPow);
      // Clean warm-to-cobalt gradient: lift mid-sky through a luminous warm
      // peach-coral arc so yellow/apricot horizons never cross through grey-olive
      // on their way into rich twilight azure-cobalt.
      vec3 upperCobalt = mix(topCol, vec3(0.20, 0.44, 0.78), 0.38 * (1.0 - postSun * 0.52));
      vec3 duskGrad = t < 0.58
        ? mix(horizonCol, upperCobalt, smoothstep(0.0, 0.58, t))
        : mix(upperCobalt, topCol, smoothstep(0.58, 1.0, t));
      float sMid = smoothstep(0.0, 0.58, t);
      float bridgeArc = pow(4.0 * sMid * (1.0 - sMid), 1.2);
      vec3 warmArc = vec3(0.15, 0.065, -0.025) * bridgeArc * (1.0 - goldenHour * 0.80)
                   * mix(0.12, 1.0, smoothstep(0.18, 0.90, toward)) * (1.0 - postSun * 0.30);
      duskGrad = clamp(duskGrad + warmArc, 0.0, 1.0);
      col = mix(mix(horizonCol, topCol, t), duskGrad, dusk * (1.0 - goldenHour * 0.65));
    }
    // Earth's shadow (crisp cool steel-blue wedge hugging the horizon) and
    // Belt of Venus (refined warm dusty-salmon arch cleanly above it) opposite the sun.
    float twilight = smoothstep(-0.15, -0.055, sunDir.y) * (1.0 - smoothstep(0.005, 0.065, sunDir.y));
    float away = (1.0 - smoothstep(0.0, 0.40, toward)) * twilight;
    vec3 shadowBlue = mix(topCol, vec3(0.16, 0.30, 0.52), 0.50) * 0.76;
    float shadowBand = 1.0 - smoothstep(0.0, 0.06, max(h, 0.0));
    float belt = smoothstep(0.035, 0.082, h) * (1.0 - smoothstep(0.105, 0.22, h));
    vec3 beltBlush = mix(vec3(1.0, 0.71, 0.56), bottomCol, 0.22);
    col = mix(col, shadowBlue, shadowBand * away * 0.78);
    col = mix(col, beltBlush, belt * away * 0.58);
  }
  // Golden-hour Mie forward scatter focused around the sun (+5 to +26 deg):
  // replaces excess blue near the solar aureole with warm honey-gold while
  // keeping the upper sky and 90/180-deg bearings crisp azure blue.
  float goldenMie = smoothstep(0.46, 0.16, sunDir.y) * smoothstep(0.04, 0.14, sunDir.y);
  if (goldenMie > 0.0) {
    float sunAlign = max(0.0, dot(d, sunDir));
    float aura = pow(sunAlign, ${ART_CLOUDS ? '8.5' : '6.5'}) * goldenMie
               * (1.0 - smoothstep(0.18, 0.52, max(h, 0.0)))
               * smoothstep(-0.10, 0.04, h);
    col = mix(col, vec3(0.96, 0.77, 0.38), aura * ${ART_CLOUDS ? '0.45' : '0.68'});
  }
  if (uStormSky > 0.0) col = stormMute(col, d, sunDir);
  return col;
}

// The wide glow around the sun: scattering that warms the horizon during
// twilight, and a warm halo around the disc.
vec3 skyGlowAt(vec3 d, vec3 bottomCol, vec3 sunDir) {
  float baseSunInt = max(0.0, dot(d, sunDir));
  float sunFade = smoothstep(-0.20, 0.0, sunDir.y);
  // In golden light (the sun about 3 to 33 degrees up) the glow turns warm gold
  // tightly around the sun, leaving the upper sky crisp blue
  float golden = smoothstep(0.55, 0.15, sunDir.y) * smoothstep(-0.05, 0.05, sunDir.y);
  vec3 glowCol = mix(bottomCol, vec3(1.0, 0.76, 0.34), golden * 0.88);
  vec3 ambientSunGlow = glowCol * pow(baseSunInt, mix(5.8, 7.2, golden)${
    ART_CLOUDS
      ? // Anime: a tighter glow, or round a low sun it washes a quarter of
        // the deep blue sky out to a big pale patch
        ' * 1.6'
      : ''
  }) * mix(0.50, 0.56, golden)
    * (1.0 - max(d.y, 0.0)) * sunFade;
  vec3 warmHalo = vec3(1.0, 0.65, 0.22) * pow(baseSunInt, ${ART_CLOUDS ? '72.0' : '40.0'}) * 0.52
    * smoothstep(-0.03, 0.06, sunDir.y);
  return (ambientSunGlow + warmHalo) * sunGlowFade(d) * (1.0 - 0.6 * uStormSky);
}

vec3 combineSky(vec3 base, vec3 glow, vec3 core) {
  // Soft highlight shoulder keeps wide atmospheric glow luminous without
  // clipping channels >= 253 outside the solar disc core (even above the cloud deck)
  vec3 softGlow = glow / (vec3(1.0) + glow * 0.38);
  vec3 sky = base + min(softGlow, vec3(0.82)) * (vec3(0.96) - min(base, vec3(0.96)));
  return sky + core * (vec3(1.0) - sky);
}

vec3 skyColorAt(vec3 d, vec3 topCol, vec3 bottomCol, vec3 sunDir, float coreAmount) {
  return combineSky(skyBaseAt(d, topCol, bottomCol, sunDir),
                    skyGlowAt(d, bottomCol, sunDir),
                    sunCoreAt(d, sunDir) * coreAmount);
}
`;

// The sky's color without the sun's core, as a table (sky-table.js draws it
// when the light changes). It depends only on how far a direction is from the
// sun around the compass and on its height, so haze can look it up: working it
// out from skyColorAt at every corner of every tree took an iPhone 2 ms a
// frame. skyFromTable(d, sunDir) is skyColorAt(d, ..., 0.0). Half the sine of
// the angle from the sun goes across, evenly near it; the square root of the
// height goes up, finest at the horizon.
export const SKY_TABLE_SIZE = [64, 65];
export const SKY_TABLE_GLSL = `
uniform sampler2D uSkyTable;
vec3 skyFromTable(vec3 d, vec3 sunDir) {
  vec2 sunH = dot(sunDir.xz, sunDir.xz) > 1e-6 ? normalize(sunDir.xz) : vec2(1.0, 0.0);
  float across = dot(d.xz, sunH) / max(length(d.xz), 1e-4);
  vec2 at = vec2(sqrt(max(0.5 - 0.5 * across, 0.0)),
                 0.5 + 0.5 * sign(d.y) * sqrt(abs(d.y)));
  const vec2 size = vec2(${SKY_TABLE_SIZE.map((n) => n.toFixed(1)).join(', ')});
  return texture2D(uSkyTable, (at * (size - 1.0) + 0.5) / size).rgb;
}
`;

// GLSL: SUN_CORE_GLSL's sunCoreAt for haze on lit surfaces, with the sun's
// color and strength worked out once a frame (updateHaze)
export const HAZE_SUN_GLSL = `
uniform vec3 uHazeSun;
vec3 sunCoreAt(vec3 d, vec3 sunDir) {
  return uHazeSun * (pow(max(0.0, dot(d, sunDir)), 512.0) * smoothstep(-0.12, 0.04, d.y));
}
`;

// GLSL for fog toward the sky color, split between the stages: the smooth
// parts of the sky color vary slowly across a surface, so large surfaces
// (terrain, water, the distant ring) look them up per vertex, and only add the
// sun's narrow core per pixel. Needs uniform uSunDirection in both stages,
// SKY_TABLE_GLSL in the vertex shader and HAZE_SUN_GLSL in the fragment shader.
// Vertex: call fogSkyVertex(worldPosition) once the world position is known.
export const FOG_SKY_VERTEX_GLSL = `
varying vec3 vFogSky;
vec3 fogSkyDir(vec3 worldPos) {
  return normalize(normalize(worldPos - cameraPosition) + vec3(0.0, 33.0 / 10000.0, 0.0));
}
void fogSkyVertex(vec3 worldPos) {
  vFogSky = skyFromTable(fogSkyDir(worldPos), uSunDirection);
}
`;
// Fragment: fogSkyColorAt(worldPosition) is the sky color the fog fades to.
export const FOG_SKY_FRAGMENT_GLSL = `
varying vec3 vFogSky;
vec3 fogSkyColorAt(vec3 worldPos) {
  vec3 d = normalize(normalize(worldPos - cameraPosition) + vec3(0.0, 33.0 / 10000.0, 0.0));
  return vFogSky + sunCoreAt(d, uSunDirection) * (vec3(1.0) - vFogSky);
}
`;

// GLSL: the open sea as the distant terrain ring draws it, a deep blue that
// mirrors the sky toward the horizon. The near water blends into this just
// inside the draw distance, so there's no seam where the ring takes over.
// Needs SKY_TABLE_GLSL. viewDirW points from the surface to the camera.
export const FAR_SEA_GLSL = `
vec3 farSeaColor(vec3 viewDirW, vec3 sunDir) {
  // Grazing-angle visible-facet tilt (matching waterMaterial, after web-ocean):
  // unresolved distant ripples bias visible facets toward the viewer so the
  // far sea reflects slightly higher sky and keeps a crisp horizon line.
  vec3 vh = normalize(vec3(viewDirW.x, 0.0, viewDirW.z) + vec3(1e-5, 0.0, 0.0));
  const float sigV = 0.14;
  float sinV = sqrt(max(1.0 - viewDirW.y * viewDirW.y, 1e-6));
  float aV = max(viewDirW.y, 0.001) / sinV / (1.4142 * sigV);
  float tilt = 0.24 * sigV * (1.0 - smoothstep(0.0, 2.5, aV));
  vec3 nV = normalize(vec3(0.0, 1.0, 0.0) + vh * tilt);
  vec3 reflDir = reflect(-viewDirW, nV);
  reflDir.y = abs(reflDir.y) * 0.4 + max(reflDir.y, 0.0) * 0.6;
  reflDir = normalize(reflDir);
  float cosF = max(viewDirW.y, 0.06);
  float fresnel = 0.04 + 0.96 * pow(1.0 - cosF, 5.0);
  // Deepen the far sea base into midnight ink-navy after sunset so distant
  // ocean never glows bright daytime cobalt against a dark night sky.
  float day = smoothstep(-0.18, 0.14, sunDir.y);
  vec3 seaBase = mix(vec3(0.014, 0.032, 0.068), vec3(0.08, 0.22, 0.40), day);
  return mix(seaBase, skyFromTable(reflDir, sunDir), fresnel * 0.85);
}
`;

// The moon's direction and how strongly it lights the night (0 by day,
// rising with the phase), set each frame by the game loop. Shared by the
// sky, the clouds (and their reflections) and the water's glitter path.
export const moonlightUniforms = {
  uMoonDir: {value: new THREE.Vector3(0, 0.2, -1).normalize()},
  uMoonBright: {value: 0},
  uMoonCos: {value: 0.9995},
};

// GLSL: the cloud layers' noise and lighting, shared by the sky dome and the
// water's reflection of it, so reflected clouds line up with and match the
// real ones. Declares uNoiseTex (the sky's noise texture) and moonlightUniforms.
// ANIME_SKY (anime art style) switches the sky and its water reflections to
// bigger, rounder clouds with crisp edges and two tones.
export const CLOUD_GLSL =
  (ART_CLOUDS ? '#define ANIME_SKY\n' : '') +
  `
uniform sampler2D uNoiseTex;
uniform sampler2D uCloudNoiseTex;
uniform vec3 uMoonDir;
uniform float uMoonBright;
// How much of each cloud type the sky has: x puffy cumulus, y cirrus streaks,
// z mackerel sky (rows of small puffs)
uniform vec3 uCloudTypes;
// The day's extra cumulus cover on top of the weather's (negative for less)
uniform float uCloudCover;
// 0 where storms bring rain, 1 where they bring snow (sleet between)
uniform float uSnowDeck;

float noise(vec2 st) {
  vec2 i = floor(st);
  vec2 f = fract(st);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return texture2D(uNoiseTex, (i + u + 0.5) / 256.0).r;
}

// Baked 512x512 mipmapped RG texture (32 cells per tile): R = 4-octave fbm,
// G = 2-octave fbmMacro. Hardware trilinear mipmapping keeps horizon clouds
// from shimmering while cutting per-pixel texture fetches 2x-4x.
float fbm(vec2 st) {
  return texture2D(uCloudNoiseTex, st * (1.0 / 32.0)).r;
}

float fbmMacro(vec2 st) {
  return texture2D(uCloudNoiseTex, st * (1.0 / 32.0)).g;
}

// Thick cover is a storm deck: its clouds go grey instead of staying white,
// dark rain clouds a little darker than the overcast sky in their gaps, snow
// clouds a lighter grey. Returns how much (0 in fair weather, 1 in a storm).
float stormDeck(float density) {
  return smoothstep(0.45, 0.85, density);
}
void stormDeckShade(float storm, inout vec3 bright, inout vec3 shadow) {
  float rainStorm = storm * (1.0 - uSnowDeck);
  bright *= mix(1.0, mix(0.76, 0.88, uSnowDeck), storm);
  bright *= mix(vec3(1.0), vec3(0.92, 0.96, 1.05), rainStorm);
  shadow *= mix(1.0, mix(0.40, 0.68, uSnowDeck), storm);
  shadow *= mix(vec3(1.0), vec3(0.82, 0.90, 1.12), rainStorm);
}

// The cloud layers drift with the wind along this direction
const vec2 CLOUD_WIND = vec2(0.894, 0.447);

// Cloud plane coordinates turned to the wind: x along it, y across
vec2 windAligned(vec2 uv) {
  return vec2(dot(uv, CLOUD_WIND), dot(uv, vec2(-CLOUD_WIND.y, CLOUD_WIND.x)));
}

// The cumulus deck is a flat plane, so far clouds squash into thin streaks.
// Anime's low sky looks a little higher up it than it should, which leaves
// distant clouds the depth of painted heaps (h = dir.y; same overhead)
float deckRise(float h) {
#ifdef ANIME_SKY
  return h > 0.0 ? h + 0.08 * (1.0 - smoothstep(0.0, 0.5, h)) : h;
#else
  return h;
#endif
}

// Puffy cumulus: fbm with its coordinates warped by a coarser noise, so the
// edges curl into billows, and (with detail > 0) finer noise breaking up the
// edges. Returns the density; q is the warped position, for lighting.
float cumulusShape(vec2 uv, float detail, out vec2 q) {
#ifdef ANIME_SKY
  // Bigger, rounder billows without fine ragged detail
  uv *= 0.6;
  detail = 0.0;
#endif
  vec2 w = vec2(fbmMacro(uv * 0.6 + vec2(3.1, 7.7)),
                fbmMacro(uv * 0.6 + vec2(8.3, 1.9))) - 0.48;
  q = uv + w * 0.9;
  float n = fbm(q);
#ifdef ANIME_SKY
  // Billows: rounded lobes with sharp creases between (|2n - 1| of a finer
  // noise), so the edges heap up like cauliflower, as cumulus are painted
  n += (abs(noise(q * 3.2 + 5.3) * 2.0 - 1.0) - 0.4) * 0.11;
#endif
  if (detail > 0.0) n += (noise(q * 9.0) - 0.5) * 0.12 * detail;
  return n;
}

// The noise level where a cumulus begins, in half-covered skies. The classic
// style's clouds have tall sides that cover sky too, so there are fewer.
#ifdef ANIME_SKY
const float CUMULUS_EDGE = 0.42;
#else
const float CUMULUS_EDGE = 0.46;

// The classic style's cumulus are real heaps of cloud: each stands on the
// deck's height with a flat base and rises by its thickness, so looking
// through the gaps you see the sunlit sides of the clouds beyond.
// How tall they get (of the deck's height), and how the view ray through
// them is stepped: how many steps, and how far across it goes at most (in
// noise cells; near the horizon it stops short of the tops)
const float CUMULUS_TALL = 0.34;
const int CUMULUS_STEPS = 12;
const float CUMULUS_REACH = 5.0;

struct CumulusHit {
  float depth;  // how deep into the cloud the ray gets (in noise; 0 at its outline)
  float height; // where it enters: 0 at the base to 1 at the highest tops
  vec2 q;       // and the warped noise position there
  float lod;    // the noise's detail level for what a pixel covers out there
  float lodStep; // and for the steps, which are coarser
};

vec2 cumulusWarp(vec2 uv) {
  return (vec2(fbmMacro(uv * 0.6 + vec2(3.1, 7.7)),
               fbmMacro(uv * 0.6 + vec2(8.3, 1.9))) - 0.48) * 0.9;
}

// How far inside a cloud's outline (in noise) its side is at a height
float cumulusSide(float height) {
  return 0.30 * height * sqrt(height);
}

// Cauliflower billows, finer than the stepped shape
float cumulusPuff(vec2 q, float height, float lod) {
  return textureLod(uCloudNoiseTex, (q * 3.7 + height * vec2(1.7, 3.1)) / 32.0, lod + 1.9).r - 0.48;
}

// Follows the view ray from p along dir (looking up from under the deck) up
// through the clouds, one baked-noise read a step. edge is the noise level
// where they begin; pixel is how much dir changes from pixel to pixel.
CumulusHit cumulusAlong(vec3 p, vec3 dir, float cloudHeight, float edge, float storm, float time, float pixel) {
  // A storm deck is solid: the few small gaps left in it look like tears
  edge -= 0.16 * storm;
  float t = (cloudHeight - p.y) / dir.y;
  vec2 uv0 = ((p.xz + dir.xz * t) / cloudHeight + CLOUD_WIND * time * 0.034) * 2.0;
  vec2 across = dir.xz * (CUMULUS_TALL * 2.0 / dir.y);
  float reach = min(1.0, CUMULUS_REACH / max(length(across), 1e-4));
  across *= reach;

  CumulusHit hit;
  hit.lod = max(0.0, log2(t * pixel * 32.0 / cloudHeight) - 0.5);
  // No finer than the steps, or they'd miss what's between them
  hit.lodStep = max(hit.lod, log2(max(length(across) / float(CUMULUS_STEPS) * 16.0, 1.0)));
  // The warp is smooth, so it's read only at the two ends
  vec2 q0 = uv0 + cumulusWarp(uv0);
  vec2 q1 = uv0 + across + cumulusWarp(uv0 + across);

  float depth = -1.0;
  hit.height = -1.0;
  hit.q = q0;
  // The step deepest into (or nearest to) a cloud, and its neighbours
  float sMax = 0.0, dBefore = -1.0, dAfter = -1.0;
  bool wasMax = false;
  float sum = 0.0;
  float dPrev = 0.0, sPrev = 0.0;
  for (int i = 0; i <= CUMULUS_STEPS; i++) {
    float s = float(i) / float(CUMULUS_STEPS);
    float d = textureLod(uCloudNoiseTex, mix(q0, q1, s) / 32.0, hit.lodStep).r
            - edge - cumulusSide(s * reach);
    // Blended rather than the plain deepest, so the steps don't show
    sum += exp(d * 60.0);
    if (hit.height < 0.0 && d > 0.0) {
      float sHit = i == 0 ? 0.0 : mix(sPrev, s, clamp(dPrev / (dPrev - d), 0.0, 1.0));
      hit.height = sHit * reach;
      hit.q = mix(q0, q1, sHit);
    }
    if (wasMax) dAfter = d;
    wasMax = d > depth;
    if (wasMax) {
      depth = d;
      sMax = s;
      dBefore = i == 0 ? d : dPrev;
      dAfter = d;
    }
    // Deep enough to be solid
    if (depth > 0.15) break;
    dPrev = d;
    sPrev = s;
  }
  if (depth > -0.08) {
    depth = max(depth, log(sum) / 60.0 - 0.02);
    // Between the steps: the peak of the curve through the three
    float bend = dBefore - 2.0 * depth + dAfter;
    float peak = bend < -1e-4 ? clamp(0.5 * (dBefore - dAfter) / bend, -0.5, 0.5) : 0.0;
    depth -= 0.25 * (dBefore - dAfter) * peak;
    sMax = clamp(sMax + peak / float(CUMULUS_STEPS), 0.0, 1.0);
    vec2 qMax = mix(q0, q1, sMax);
    if (hit.height < 0.0) {
      hit.height = sMax * reach;
      hit.q = qMax;
    }
    depth += cumulusPuff(qMax, sMax * reach, hit.lod) * 0.22;
  }
  hit.depth = depth;
  return hit;
}

// How opaque they are there (h = dir.y), fading into the horizon's haze
float cumulusAlpha(CumulusHit hit, float storm, float h) {
  return smoothstep(0.0, 0.07, hit.depth) * smoothstep(0.012, mix(0.08, 0.045, storm), h) * uCloudTypes.x;
}
#endif

// Cirrus: wispy streaks stretched along the wind, in patches
float cirrusShape(vec2 uv) {
  vec2 a = windAligned(uv);
  a.y += (fbmMacro(a * vec2(0.3, 0.7) + 2.7) - 0.48) * 1.2;
  float streaks = fbm(a * vec2(0.6, 2.8));
  float patches = smoothstep(0.38, 0.62, fbmMacro(uv * 0.45 + 9.1));
  return streaks * patches;
}

#ifdef ANIME_SKY
// Anime cirrus: broad, crisp brush strokes. Rows across the wind (curved by
// the same flow as the classic streaks), each broken into strokes that taper
// at both ends. Returns (coverage, position across the stroke: 0 top, 1
// bottom).
#define CIRRUS_ROWS 0.9
#define CIRRUS_WIDTH 0.3
vec2 animeCirrusFromRows(vec2 uv, float rows, float aX, float aa) {
  float row = floor(rows);
  float across = fract(rows);
  // Each row's strokes start and stop along the wind; the stroke is widest
  // in the middle of its length
  float len = noise(vec2(aX * 0.55 + row * 3.7, row * 7.31));
  float body = smoothstep(0.42, 0.72, len);
  float halfWidth = CIRRUS_WIDTH * body;
  float d = abs(across - 0.5);
  float cover = 1.0 - smoothstep(halfWidth - aa, halfWidth + aa, d);
  float patches = smoothstep(0.38, 0.62, fbmMacro(uv * 0.45 + 9.1));
  return vec2(cover * patches, across);
}
float animeCirrusRows(vec2 uv, out float aX) {
  vec2 a = windAligned(uv);
  aX = a.x;
  a.y += (fbmMacro(a * vec2(0.3, 0.7) + 2.7) - 0.48) * 1.2;
  return a.y * CIRRUS_ROWS + (fbmMacro(a * vec2(0.4, 0.9) + 5.3) - 0.5) * 1.4;
}
vec2 animeCirrusShape(vec2 uv) {
  float aX;
  float rows = animeCirrusRows(uv, aX);
  return animeCirrusFromRows(uv, rows, aX, max(fwidth(rows) * 1.5, 0.01));
}
float animeCirrusCover(vec2 uv) {
  float aX;
  float rows = animeCirrusRows(uv, aX);
  return animeCirrusFromRows(uv, rows, aX, 0.035).x;
}
#endif

// Seen along the wind, cirrus streaks converge in perspective into broad
// fans of grey sheets, so they fade out in those directions
float cirrusViewFade(vec3 dir) {
  vec2 dirH = length(dir.xz) > 0.001 ? normalize(dir.xz) : CLOUD_WIND;
  float along = abs(dot(dirH, CLOUD_WIND));
  return 1.0 - smoothstep(0.55, 0.95, along) * 0.85;
}

// Mackerel sky: ripples both across and along the wind, so the cloud breaks
// into rows of small rounded cells, in patches. Built from smooth waves (with
// noise for irregularity) rather than a noise threshold, so the cells have
// soft edges up close instead of looking like cutouts.
float mackerelShape(vec2 uv) {
  vec2 a = windAligned(uv);
  float warp = noise(uv * 1.1 + 5.1);
  float rowPhase = a.y * 11.0 + warp * 5.0;
  float rows = sin(rowPhase) * 0.5 + 0.5;
  // Cells along each row, offset from row to row
  float cellWarp = noise(uv * 2.3 + 1.3) * 7.0;
  float cells = sin(a.x * 13.0 + cellWarp + floor(rowPhase / 6.2832) * 2.1) * 0.5 + 0.5;
  float n = noise(uv * 11.0 + warp * 2.0);
  float puff = rows * mix(cells, n, 0.55) - noise(uv * 33.0 + 1.7) * 0.12;
  // More mackerel means bigger patches, not just thicker ones
  float patchEdge = 0.58 - 0.2 * uCloudTypes.z;
  float patches = smoothstep(patchEdge, patchEdge + 0.14, fbmMacro(uv * 0.5 + 4.3));
  return max(puff, 0.0) * patches;
}

// Cloud lighting through the day. As the sun gets low it lights the clouds
// from below: warm gold in the golden hour, fiery orange-coral as it reaches
// the horizon, then glowing vermilion in the afterglow once it has set, while
// shaded cloud bodies darken to cool twilight slate-blue so the lit edges
// stand out. Toward the sun is hottest and brightest; opposite it the clouds
// catch soft warm peach/dusty coral before settling into twilight blue. The
// colors stay below 1.0 per channel so highlights never clip to flat cream.
float duskCloudLight(vec3 dir, vec2 sunDir2D, float stormDimming, vec3 sunDir,
                     vec3 topCol, vec3 bottomCol,
                     inout vec3 brightEdgeColor, inout vec3 shadowColor) {
  float sy = sunDir.y;
  float dusk = (1.0 - smoothstep(0.05, 0.35, sy)) * smoothstep(-0.2, 0.0, sy);
  vec2 dirH = length(dir.xz) > 0.001 ? normalize(dir.xz) : sunDir2D;
  float toward = dot(dirH, sunDir2D) * 0.5 + 0.5;
  float sunward = smoothstep(0.2, 0.95, toward);
  // 0 in the golden hour, 1 with the sun on the horizon
  float low = 1.0 - smoothstep(0.0, 0.2, sy);
  // Storms mute the color but keep some of it
  float vivid = mix(1.0, stormDimming, 0.6);

  vec3 hot = mix(vec3(0.99, 0.85, 0.48), vec3(1.0, 0.58, 0.24), low);
  vec3 far = mix(vec3(0.99, 0.86, 0.72), vec3(0.98, 0.70, 0.54), low);
  vec3 duskLit = mix(far, hot, sunward);
  // Let the day's curated horizon palette shine through the clouds
  duskLit = mix(duskLit, min(bottomCol * 1.15, vec3(0.99)), 0.26);
  duskLit *= mix(0.90, 1.0, sunward);
  brightEdgeColor = mix(brightEdgeColor, duskLit, dusk * mix(0.76, 1.0, sunward) * vivid);
  // Shaded cloud bodies carry atmospheric twilight blue away from the sun and
  // deep dusk indigo-slate when backlit toward the sun (never khaki/muddy grey)
  vec3 duskShadow = mix(vec3(0.24, 0.38, 0.64), vec3(0.25, 0.30, 0.49), sunward);
  duskShadow = mix(duskShadow, topCol, 0.30);
  shadowColor = mix(shadowColor, duskShadow, dusk * mix(0.52, 0.82, low));

  // After sunset the sun lights only their undersides from below the horizon:
  // glowing vermilion-orange toward it, warm peach-coral alpenglow opposite,
  // paired with crisp twilight slate-indigo shaded bodies
  float afterglow = (1.0 - smoothstep(-0.03, 0.02, sy)) * smoothstep(-0.16, -0.05, sy);
  vec3 emberLit = mix(vec3(0.95, 0.68, 0.54), vec3(1.0, 0.44, 0.22), sunward);
  emberLit *= mix(0.74, 1.0, smoothstep(-0.12, -0.02, sy));
  brightEdgeColor = mix(brightEdgeColor, emberLit, afterglow * mix(0.56, 0.96, sunward) * vivid);
  shadowColor = mix(shadowColor, vec3(0.16, 0.24, 0.45), afterglow * 0.74);

  // Night: once the afterglow has faded, clouds are moonlit with crisp silver
  // highlights near the moon and deep cool midnight-indigo undersides elsewhere.
  float daylight = smoothstep(-0.22, -0.1, sunDir.y);
  float nearMoon = pow(max(dot(dir, uMoonDir), 0.0), 4.0);
  vec3 moonlit = mix(vec3(0.16, 0.21, 0.33), vec3(0.74, 0.84, 0.98),
                     clamp(uMoonBright * (0.32 + 0.85 * nearMoon), 0.0, 1.0));
  brightEdgeColor = mix(moonlit, brightEdgeColor, daylight);
  shadowColor = mix(vec3(0.042, 0.070, 0.148), shadowColor, daylight);
  return dusk;
}

// Warm sunlit tint for cloud crests near the sun, staying ivory at high sun
// (where bottomColor is sky blue) and warm gold-coral near the horizon
// without exceeding 1.0 per channel.
vec3 cloudSunWarmTint(vec3 bottomCol, float sunY) {
  return mix(min(bottomCol * 1.18, vec3(1.0, 0.86, 0.62)),
             vec3(0.99, 0.95, 0.86),
             smoothstep(0.08, 0.35, sunY));
}

// Forward-scattered silver/gold lining on sun-facing cloud edges. Blends
// toward a bounded rim color instead of raw additive bottomCol, so rims stay
// luminous gold/coral at sunset and crisp ivory at noon without clipping.
vec3 addCloudSunRim(vec3 c, vec3 bottomCol, float sunY, float amount) {
  float warm = 1.0 - smoothstep(0.08, 0.35, sunY);
  vec3 sunsetRim = mix(min(bottomCol * 1.18, vec3(1.0, 0.82, 0.50)),
                       vec3(1.0, 0.90, 0.70), 0.30);
  vec3 rimCol = mix(vec3(0.99, 0.97, 0.93), sunsetRim, warm);
  return mix(c, max(c, rimCol), clamp(amount, 0.0, 0.82));
}

// Henyey-Greenstein scattering phase (after Schneider / Cloudscape): forward
// peak creates luminous silver linings when backlit; mild backscatter keeps
// sun-facing cumulus bright when viewed opposite the sun.
float cloudPhaseHG(float cosT, float g) {
  float g2 = g * g;
  float denom = max(1.0 + g2 - 2.0 * g * cosT, 0.001);
  return (1.0 - g2) / (4.0 * 3.14159265 * denom * sqrt(denom));
}
// Dual-lobe phase mapped smoothly into [0, 1] for bounded LDR cloud rims.
float cloudPhaseDual(float cosT) {
  float p = mix(cloudPhaseHG(cosT, -0.22), cloudPhaseHG(cosT, 0.76), 0.72);
  return clamp(p / (p + 0.32), 0.0, 1.0);
}
// Nubis multi-octave Beer-Lambert + powder sugar scattering (after Cloudscape):
// darkens thick interior creases while keeping thin edges and sunlit crests bright.
float cloudBeerPowder(float od, float cosT) {
  float beer = exp(-od * 2.4) * 0.62 + exp(-od * 0.85) * 0.38;
  float powderW = 0.55 * clamp(0.5 - 0.5 * cosT, 0.0, 1.0) + 0.15;
  float powder = mix(1.0, 1.0 - exp(-max(od, 0.0) * 3.2), powderW);
  return clamp(beer * mix(1.0, 0.45 + 0.85 * powder, 0.65), 0.0, 1.0);
}

// Clouds seen from p along dir (for water reflections and lens-flare sun
// occlusion): the same layers the sky draws, at the same world positions
// (cirrus at 3x cloudHeight, mackerel at 2x, cumulus at 1x as flat clouds
// without their sides, plus the anime style's distant horizon cumulus band),
// with simpler shading and no fine detail.
// Returns (color, alpha).
vec4 cloudsAlong(vec3 p, vec3 dir, float cloudHeight, float density, float time,
                 vec3 sunDir, vec3 topCol, vec3 bottomCol) {
  if (dir.y <= 0.001) return vec4(0.0);
  float densityOffset = (density - 0.5) * 0.6;
  float horizonFade = smoothstep(0.0, 0.15, dir.y);
  float storm = stormDeck(density);

  float aCirrus = 0.0;
  float hCirrus = cloudHeight * 3.0;
  if (uCloudTypes.y > 0.0 && p.y < hCirrus) {
    vec2 uvCirrus = ((p.xz + dir.xz * ((hCirrus - p.y) / dir.y)) / hCirrus
                     + CLOUD_WIND * time * 0.012) * 2.0;
#ifdef ANIME_SKY
    aCirrus = animeCirrusCover(uvCirrus) * horizonFade
            * smoothstep(0.0, 0.35, uCloudTypes.y) * cirrusViewFade(dir) * 0.95;
#else
    aCirrus = smoothstep(0.3, 0.55, cirrusShape(uvCirrus)) * horizonFade
            * 0.6 * uCloudTypes.y * cirrusViewFade(dir);
#endif
  }

  float aMackerel = 0.0;
  float hMackerel = cloudHeight * 2.0;
  if (uCloudTypes.z > 0.0 && p.y < hMackerel) {
    vec2 uvMackerel = ((p.xz + dir.xz * ((hMackerel - p.y) / dir.y)) / hMackerel
                       + CLOUD_WIND * time * 0.02) * 4.5;
    float shapeM = mackerelShape(uvMackerel);
#ifdef ANIME_SKY
    aMackerel = smoothstep(0.37, 0.47, shapeM)
              * smoothstep(0.08, 0.35, dir.y) * 0.95 * uCloudTypes.z;
#else
    aMackerel = smoothstep(0.2, 0.6, shapeM)
              * smoothstep(0.08, 0.35, dir.y) * 0.85 * uCloudTypes.z;
#endif
  }

  float aCumulus = 0.0;
  float dist = cloudHeight - p.y;
  if (uCloudTypes.x > 0.0 && dist > 0.0) {
    vec2 cloudUV = (p.xz + dir.xz * (dist / deckRise(dir.y))) / cloudHeight;
    vec2 q;
    float edgeStart = CUMULUS_EDGE - densityOffset - uCloudCover;
#ifdef ANIME_SKY
    float edgeWidth = 0.08;
#else
    float edgeWidth = 0.16;
#endif
    aCumulus = smoothstep(edgeStart, edgeStart + edgeWidth,
                          cumulusShape((cloudUV + CLOUD_WIND * time * 0.034) * 2.0, 0.0, q))
             * horizonFade * 0.92 * uCloudTypes.x;
  }

  float aHorizon = 0.0;
#ifdef ANIME_SKY
  if (uCloudTypes.x > 0.0 && dir.y < 0.30 && p.y < cloudHeight + 300.0) {
    float driftTime = time * 0.001;
    float angle = atan(dir.x, dir.z);
    float w = smoothstep(3.14159 - 0.05, 3.14159, abs(angle));
    vec2 uvScale = vec2(5.0, 15.0);
    vec2 hUV1 = vec2(angle, dir.y) * uvScale + vec2(driftTime, driftTime * 0.2);
    float nH = fbm(hUV1);
    if (w > 0.0) {
      float angle2 = angle > 0.0 ? angle - 3.14159 : angle + 3.14159;
      nH = mix(nH, fbm(vec2(angle2, dir.y) * uvScale + vec2(driftTime, driftTime * 0.2)), w);
    }
    float vFade = (1.0 - smoothstep(0.15, 0.30, dir.y)) * smoothstep(0.0, 0.04, dir.y);
    float shapeT = 0.34 - (density - 0.5) * 0.4 - uCloudCover * 0.8
                 + (1.0 - uCloudTypes.x) * 0.22 + dir.y * 1.5;
    float hEdge = 0.07;
    aHorizon = smoothstep(shapeT, shapeT + hEdge, nH) * vFade * uCloudTypes.x
             * (1.0 - smoothstep(0.0, 300.0, p.y - cloudHeight));
    aHorizon *= smoothstep(0.38, 0.68, density);
  }
#endif

  float alpha = 1.0 - (1.0 - aCirrus) * (1.0 - aMackerel) * (1.0 - aCumulus) * (1.0 - aHorizon);
  if (alpha <= 0.0) return vec4(0.0);

  float stormDimming = 1.0 - density * 0.6;
  float sunInt = max(0.0, dot(dir, sunDir)) * smoothstep(-0.25, 0.0, sunDir.y);
  float sunProx = pow(sunInt, 3.0) * stormDimming;
  vec3 bright = mix(vec3(0.95, 0.96, 0.98), vec3(0.72, 0.75, 0.8), density * 0.6);
  vec3 shadow = mix(vec3(0.55, 0.58, 0.64), vec3(0.42, 0.45, 0.5), density * 0.5);
  stormDeckShade(storm, bright, shadow);
  shadow = mix(shadow, mix(bottomCol, topCol, 0.35) * 1.1, 0.25);
  bright = mix(bright, cloudSunWarmTint(bottomCol, sunDir.y), sunProx * 0.65);
  vec2 sunDir2D = length(sunDir.xz) > 0.001 ? normalize(sunDir.xz) : vec2(1.0, 0.0);
  duskCloudLight(dir, sunDir2D, stormDimming, sunDir, topCol, bottomCol, bright, shadow);
#ifdef ANIME_SKY
  vec3 col = mix(shadow * vec3(0.86, 0.91, 1.08), bright, mix(0.62, 0.78, 1.0 - storm));
#else
  vec3 col = mix(shadow, bright, 0.68);
#endif
  col = addCloudSunRim(col, bottomCol, sunDir.y, pow(sunInt, 16.0) * stormDimming * 0.75);
  return vec4(col, alpha);
}
`;

// GLSL: volumetric Aurora Borealis curtains raymarched through a high-altitude
// horizontal slab (inspired by Three.js r188's webgpu_volume_aurora). Parallel
// folded arcs with vertical ray striations and physically inspired altitude
// emission colors (rose-magenta nitrogen fringe, emerald oxygen core, violet
// upper tips). Shared by sky.frag.glsl and waterMaterial so northern lakes and
// sea ice mirror the same curtains behind clouds and mountain silhouettes.
// Requires noise(vec2) from CLOUD_GLSL.
export const AURORA_GLSL = `
vec3 auroraAlong(vec3 camPos, vec3 dir, float tSec, float intensity, float jitter, int steps) {
  if (intensity <= 0.001 || dir.y <= 0.005) return vec3(0.0);

  const float AURORA_BOTTOM = 52.0;
  const float AURORA_HEIGHT = 76.0;
  // Gentle horizon curve keeps distant curtains descending gracefully behind
  // mountain ridges without letting grazing rays stretch to infinity
  float effY = dir.y + 0.032 * (1.0 - dir.y);
  float tMin = AURORA_BOTTOM / effY;
  float tMax = min((AURORA_BOTTOM + AURORA_HEIGHT) / effY, 820.0);
  if (tMin >= tMax) return vec3(0.0);

  float dt = (tMax - tMin) / float(steps);
  // Nyquist-safe sharpness: keep ribbon FWHM wider than one ray step in
  // arc-space so jittered steps overlap smoothly with zero stipple grain
  float dArcs = dt / 115.0;
  float kSharp = clamp(0.95 / max(dArcs, 0.045), 6.0, 15.0);
  float drift = mod(tSec, 6000.0) * 0.028;
  vec2 originXZ = camPos.xz * 0.0022;

  vec3 accum = vec3(0.0);
  for (int i = 0; i < 56; i++) {
    if (i >= steps) break;
    float t = tMin + (float(i) + jitter) * dt;
    vec2 pXZ = originXZ + dir.xz * t;
    // Slight diagonal rotation so looking north frames both overhead sweeping
    // arcs and layered curtains folding across the horizon
    vec2 q = vec2(pXZ.x * 0.927 + pXZ.y * 0.375, -pXZ.x * 0.375 + pXZ.y * 0.927);

    float bend = (noise(q * 0.0085 + vec2(drift * 0.45, drift * 0.25)) - 0.5) * 2.4
               + (noise(q * 0.036 - vec2(drift * 0.95, -drift * 0.55) + vec2(37.3, 19.7)) - 0.5) * 0.42;
    float arcs = q.x / 115.0 + bend;
    float dRib = abs(fract(arcs) - 0.5);
    // Crisp ribbon core plus a soft luminous outer halo (like a subtle bloom)
    float curtain = exp(-kSharp * dRib) + 0.26 * exp(-kSharp * 0.34 * dRib);

    if (curtain > 0.006) {
      float arc = floor(arcs);
      float patches = smoothstep(
        0.30,
        0.70,
        noise(vec2(q.y * 0.015 + drift * 0.55, arc * 3.7 + 11.3))
      );
      float rays = noise(vec2(q.y * 0.095 - drift * 1.4, arc * 1.9 + drift * 0.45 + 73.1)) * 0.72
                 + noise(vec2(q.y * 0.20 + drift * 2.0, arc * 5.3 + 29.4)) * 0.28;

      // Gently undulate the curtain base altitude so lower edges drape like silk
      float h01 = clamp((effY * t - (AURORA_BOTTOM + bend * 4.0)) / AURORA_HEIGHT, 0.0, 1.0);
      // Softly feathered luminous lower border, ray-driven vertical pillars stretching upward
      float fade = smoothstep(0.0, 0.11, h01)
                 * exp(-3.8 * h01 / (rays * 1.45 + 0.30))
                 * smoothstep(1.0, 0.68, h01);
      float distFade = 1.0 - smoothstep(420.0, 800.0, t);

      vec3 cBottom = vec3(0.94, 0.26, 0.60);
      vec3 cMid    = vec3(0.14, 0.98, 0.54);
      vec3 cTop    = vec3(0.40, 0.24, 0.98);
      vec3 tint = mix(mix(cMid, cBottom, 0.72), cMid, smoothstep(0.0, 0.12, h01));
      tint = mix(tint, cTop, smoothstep(0.22, 0.78, h01));

      accum += tint * (curtain * patches * fade * (rays * 1.60 + 0.24) * distFade);
    }
  }

  float stepScale = (min(tMax - tMin, 280.0) / AURORA_HEIGHT) / float(steps);
  float strength = pow(max(intensity, 0.0), 0.3) * smoothstep(0.0, 0.035, intensity);
  vec3 aurora = accum * (stepScale * strength * 9.5);
  // Soft highlight shoulder keeps overlapping folds radiant without clipping white
  aurora = aurora / (vec3(1.0) + aurora * 0.45);
  return aurora * smoothstep(0.015, 0.09, dir.y);
}
`;

// Cloud shadows and valley mist. Every lit surface (terrain, water, the far
// terrain ring, and props through createMaterial) reads these; cloud-shadow.js
// and game-loop.js set them each frame.
export const atmosphereUniforms = {
  uSkyTable: {value: null}, // SKY_TABLE_GLSL
  // The cumulus cover over a square of the cloud deck around the camera
  // (cloud-shadow.js), 0 clear to 1 solid cloud
  uCloudShadowTex: {value: null},
  // xy: the square's centre in cloud-plane units (world xz / deck height),
  // z: 1 / its width in the same units
  uCloudShadowRect: {value: new THREE.Vector3(0, 0, 1)},
  // How much of the direct sunlight a cloud blocks (0 turns shadows off)
  uCloudShadow: {value: 0},
  // The cumulus deck's height
  uShadowDeck: {value: 3000},
  // The mist and the sun in the haze, as updateHaze works them out once a
  // frame, so the sums aren't in every shader. The mist's density at the water
  // line and how fast it thins with height (its scale height, in units)
  uGroundFogShape: {value: new THREE.Vector2(0, 100)},
  // The mist's color, the share of the haze's color it keeps (w), and what
  // it gains toward a low sun
  uGroundFogColor: {value: new THREE.Vector4(1, 1, 1, 0)},
  uGroundFogSun: {value: new THREE.Vector3()},
  // The sun's narrow core in the haze (sunCoreAt)
  uHazeSun: {value: new THREE.Vector3()},
};
// How much low mist lies in the valleys, 0 to 1 (morning and after rain), and
// how much of that is the east alien land's haze: grey-teal, deeper (it climbs
// the basalt spires) and faintly glowing at night
export const groundMist = {amount: 0, alien: 0};

const _mist = new THREE.Vector3();
const _teal = new THREE.Vector3();
const _dayTeal = new THREE.Vector3(0.58, 0.78, 0.8);
export function updateHaze(sunY) {
  const {smoothstep, lerp} = THREE.MathUtils;
  const u = atmosphereUniforms;
  const {amount, alien} = groundMist;
  u.uGroundFogShape.value.set(0.0025 * amount, lerp(100, 220, alien));
  const day = smoothstep(sunY, -0.05, 0.1);
  const lowSun = 1 - smoothstep(sunY, 0.1, 0.4);
  // Whiter than the haze by day
  const lit = 0.45 * day * lerp(0.35, 1, day) * (1 - alien);
  _mist.set(0.92, 0.94, 0.98).multiplyScalar(lit);
  // Alien haze: grey-teal by day, a dim teal glow by night
  const tealShare = lerp(0.75, 0.55, day);
  _teal.set(0.16, 0.36, 0.38).lerp(_dayTeal, day);
  _mist.addScaledVector(_teal, tealShare * alien);
  const keep = (1 - 0.45 * day) * (1 - alien) + (1 - tealShare) * alien;
  u.uGroundFogColor.value.set(_mist.x, _mist.y, _mist.z, keep);
  u.uGroundFogSun.value.set(0.08, -0.08, -0.3).multiplyScalar(lit * lowSun);
  // As in SUN_CORE_GLSL: golden-amber at the horizon, white higher up
  const up = smoothstep(sunY, -0.01, 0.12);
  u.uHazeSun.value
    .set(1, lerp(0.65, 0.95, up), lerp(0.25, 0.8, up))
    .multiplyScalar(lerp(0.8, 2.5, up) * smoothstep(sunY, -0.01, 0.05));
}
export function addAtmosphereUniforms(shader) {
  Object.assign(shader.uniforms, atmosphereUniforms);
}

// GLSL: cloudShadowAt(p), the share of direct sunlight that gets through the
// cumulus deck to world point p: follow the ray toward the sun up to the
// deck and read the cover there, so each shadow sits under its own cloud as
// the sky draws it and drifts with it. Needs uSunDirection.
export const CLOUD_SHADOW_GLSL = `
uniform sampler2D uCloudShadowTex;
uniform vec3 uCloudShadowRect;
uniform float uCloudShadow;
uniform float uShadowDeck;
float cloudShadowAt(vec3 p) {
  if (uCloudShadow <= 0.0) return 1.0;
  float dist = uShadowDeck - p.y;
  if (dist <= 0.0) return 1.0;
  vec2 deckUV = (p.xz + uSunDirection.xz * (dist / max(uSunDirection.y, 0.05))) / uShadowDeck;
  vec2 t = (deckUV - uCloudShadowRect.xy) * uCloudShadowRect.z + 0.5;
  // Fades out toward the edge of the map
  vec2 e = min(t, 1.0 - t);
  float inMap = smoothstep(0.0, 0.08, min(e.x, e.y));
  return 1.0 - texture2D(uCloudShadowTex, t).r * uCloudShadow * inMap;
}
`;

// The scene always holds every light the game may switch on (headlight,
// volcano, lighthouse, moon, lightning), since adding one mid-flight would
// recompile every shader. three.js shades each pixel by all of them, off or
// not, so skip the ones that give no light here: by day that leaves one.
// The picture is the same.
{
  const chunks = THREE.ShaderChunk;
  const patch = (name, from, to) => {
    if (!chunks[name].includes(from))
      throw new Error(`Unlit light skip: ${name} has changed in three.js`);
    chunks[name] = chunks[name].replaceAll(from, to);
  };
  patch(
    'lights_fragment_begin',
    'RE_Direct( directLight,',
    'if ( directLight.color != vec3( 0.0 ) ) RE_Direct( directLight,'
  );
  // (a directional light that's off needs no shadow lookup either)
  patch(
    'lights_pars_begin',
    'light.direction = directionalLight.direction;\n\t\tlight.visible = true;',
    'light.direction = directionalLight.direction;\n\t\tlight.visible = directionalLight.color != vec3( 0.0 );'
  );
}

// A lights_fragment_begin chunk (three.js's own by default) with each
// directional light (the sun, and the moon at night) dimmed by the cloud
// over the point `pos`
export function withCloudShade(
  chunk = THREE.ShaderChunk.lights_fragment_begin,
  pos = 'vWorldPosition'
) {
  return (
    `float cloudShade = cloudShadowAt(${pos});\n` +
    chunk
      .replace(
        'getDirectionalLightInfo( directionalLight, directLight );',
        'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= cloudShade;'
      )
      // A material with the define BY_DAY leaves out the lamps
      .replace(
        '#if ( NUM_POINT_LIGHTS > 0 )',
        '#if !defined( BY_DAY ) && ( NUM_POINT_LIGHTS > 0 )'
      )
      .replace(
        '#if ( NUM_SPOT_LIGHTS > 0 )',
        '#if !defined( BY_DAY ) && ( NUM_SPOT_LIGHTS > 0 )'
      )
  );
}

// Leaves the code for shadows falling on it out of a material with the define
// UNSHADED. Goes in front of both of its shaders.
export const UNSHADED_GLSL = `
#ifdef UNSHADED
  #undef USE_SHADOWMAP
#endif
`;

// GLSL: low mist lying in the valleys and on the water, thick at the water
// line and thinning with height (exponential height fog, integrated along
// the view ray), so ridges and peaks stand clear of it. groundFogAlong(cam,
// p) is how much of the view from cam to p it hides; groundFogColor is its
// lit colour (whiter than the haze, warm toward a low sun). Needs
// uSunDirection.
export const GROUND_FOG_GLSL = `
uniform vec2 uGroundFogShape;
uniform vec4 uGroundFogColor;
uniform vec3 uGroundFogSun;
float groundFogAlong(vec3 cam, vec3 p) {
  if (uGroundFogShape.x <= 0.0) return 0.0;
  float HEIGHT = uGroundFogShape.y;
  float y0 = max(cam.y - ${WATER_LEVEL.toFixed(1)}, 0.0);
  float y1 = max(p.y - ${WATER_LEVEL.toFixed(1)}, 0.0);
  float dy = y1 - y0;
  float e0 = exp(-y0 / HEIGHT);
  float e1 = exp(-y1 / HEIGHT);
  // The mist's mean thickness along the ray
  float mean = abs(dy) > 0.5 ? (e0 - e1) * HEIGHT / dy : 0.5 * (e0 + e1);
  // Thicker and thinner banks
  float banks = 0.7 + 0.3 * sin(p.x * 0.0011 + p.z * 0.0007) * sin(p.z * 0.0013 - p.x * 0.0005);
  // Clear for the first 150 units, so the plane and what's right below
  // it never sink into a white-out
  float L = max(length(p - cam) - 150.0, 0.0);
  return 1.0 - exp(-uGroundFogShape.x * banks * L * mean);
}
vec3 groundFogColor(vec3 fogColor, vec3 cam, vec3 p) {
  float toSun = pow(max(dot(normalize(p - cam), uSunDirection), 0.0), 4.0);
  return fogColor * uGroundFogColor.w + uGroundFogColor.rgb + uGroundFogSun * toSun;
}
`;

export const terrainUniforms = {
  uCameraPosXZ: {value: new THREE.Vector2(0, 0)},
  uRenderRadius: {value: state.RENDER_DISTANCE * CHUNK_SIZE},
  uSunDirection: {value: new THREE.Vector3(0, 1, 0)},
  uTopColor: {value: new THREE.Color()},
  uBottomColor: {value: new THREE.Color()},
  uStormSky: {value: 0},
  // 1: terrain and water fade to the sky near the draw distance. 0 when the
  // distant terrain ring (far-terrain.js) continues the land beyond it.
  uNearEdgeFade: {value: 1},
  // Dims near-white terrain (snow, ice) so full daylight doesn't clip it to
  // flat white; 1 when the light is weak enough (see game-loop.js).
  uSnowExposure: {value: new THREE.Vector3(1, 1, 1)},
  // Mushroom-trip ground uniforms (mushroom-trip.js):
  // x = breathe, y = sheen, z = continuous trip clock (s)
  uTripGround: {value: new THREE.Vector3(0, 0, 0)},
};

// Shared vertex-space vertical breath for mushroom trips (mushroom-trip.js).
// Fades in smoothly from 240 m to 1200 m so runways, wheels, grass, and prop
// hits near the camera stay locked to getElevation(), while distant hills,
// islands, water, props, and the 27 km horizon ring inhale and exhale slowly
// together (~26-34 s per breath) with no floating props.
export const TRIP_GROUND_VERTEX_GLSL = `
uniform vec3 uTripGround;
float tripGroundLiftAt(vec2 wpXZ, float distXZ) {
  float breathe = uTripGround.x;
  if (breathe <= 0.001) return 0.0;
  float farMask = smoothstep(200.0, 950.0, distXZ)
                * (1.0 - smoothstep(18000.0, 26000.0, distXZ));
  float t = uTripGround.z;
  float w1 = sin(wpXZ.x * 0.0018 + t * 0.21) * cos(wpXZ.y * 0.0017 - t * 0.16);
  float w2 = sin((wpXZ.x * 0.8 - wpXZ.y * 0.6) * 0.0036 - t * 0.27);
  return (w1 * 0.65 + w2 * 0.35) * 98.0 * breathe * farMask;
}
`;

// Haze, mist and cloud shade on trees, buildings and other crowds (instanced
// meshes), worked out for each corner, not each pixel: they hardly change
// across one, and on an iPhone's graphics chip a shorter shader for pixels
// runs faster. The same sums as in createMaterial's fog for other things.
const PROP_HAZE_VARYINGS = `
  varying vec4 vHaze; // what haze adds, and how much of the thing shows
  varying float vThin; // how much of it is dithered away at the land's edge
  varying float vCloudShade;
`;
// Vertex: hazeAt(worldPosition, depth, edge) is all the haze in front of a
// corner, what it adds (rgb) and how much of the thing shows (a). `edge` is
// how far the land's edge has faded it to the sky. Needs uSunDirection.
export const HAZE_VERTEX_GLSL = `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  ${HAZE_SUN_GLSL}
  ${SKY_TABLE_GLSL}
  ${GROUND_FOG_GLSL}
  vec4 hazeAt(vec3 p, float depth, float edge) {
    vec3 d = normalize(normalize(p - cameraPosition) + vec3(0.0, 33.0 / 10000.0, 0.0));
    vec3 sky = skyFromTable(d, uSunDirection);
    sky += sunCoreAt(d, uSunDirection) * (1.0 - sky);
    #ifdef FOG_EXP2
      float haze = 1.0 - exp(-fogDensity * fogDensity * depth * depth);
    #else
      float haze = smoothstep(fogNear, fogFar, depth);
    #endif
    haze = max(haze, edge);
    float mist = groundFogAlong(cameraPosition, p);
    return vec4(mix(groundFogColor(sky, cameraPosition, p) * mist, sky, haze),
      (1.0 - mist) * (1.0 - haze));
  }
#endif
`;
// Props take the lamps' light (the headlight, a lighthouse) by corner: vLamp
// points to the lamp and is as long as it's bright there. So one short shader
// does for day and night, lamps lit or not.
const PROP_LAMP_VARYING = `
  #if defined(BY_DAY) && NUM_SPOT_LIGHTS > 0
    varying vec3 vLamp;
  #endif
`;
const PROP_LAMP_VERTEX_PARS = `
  ${PROP_LAMP_VARYING}
  #if defined(BY_DAY) && NUM_SPOT_LIGHTS > 0
    struct SpotLight {
      vec3 position;
      vec3 direction;
      vec3 color;
      float distance;
      float decay;
      float coneCos;
      float penumbraCos;
    };
    uniform SpotLight spotLights[NUM_SPOT_LIGHTS];
    vec3 lampFrom(SpotLight lamp, vec3 p) {
      if (lamp.color.r <= 0.0) return vec3(0.0);
      vec3 toLamp = lamp.position - p;
      float d = length(toLamp);
      toLamp /= max(d, 0.001);
      float fade = clamp(1.0 - pow(d / lamp.distance, 4.0), 0.0, 1.0);
      return toLamp * lamp.color.r * fade * fade
        * smoothstep(lamp.coneCos, lamp.penumbraCos, dot(toLamp, lamp.direction))
        / max(pow(d, lamp.decay), 0.01);
    }
  #endif
`;
const PROP_LAMP_VERTEX_MAIN = `
  #if defined(BY_DAY) && NUM_SPOT_LIGHTS > 0
    vLamp = vec3(0.0);
    #pragma unroll_loop_start
    for (int i = 0; i < NUM_SPOT_LIGHTS; i ++) {
      vLamp += lampFrom(spotLights[i], mvPosition.xyz);
    }
    #pragma unroll_loop_end
  #endif
`;
const ALWAYS_BY_DAY = `
  #ifndef BY_DAY
    #define BY_DAY
  #endif
`;
const PROP_HAZE_VERTEX_PARS = `
  uniform vec3 uSunDirection;
  uniform float uNearEdgeFade;
  ${PROP_HAZE_VARYINGS}
  ${CLOUD_SHADOW_GLSL}
  ${HAZE_VERTEX_GLSL}
`;
const PROP_HAZE_VERTEX_MAIN = `
  vCloudShade = cloudShadowAt(vWorldPosition);
  #ifdef USE_FOG
  {
    vThin = 0.0;
    float edge = 0.0;
    if (uRenderRadius > 0.0) {
      edge = smoothstep(0.9, 0.99, vDistanceXZ / uRenderRadius);
      vThin = edge * (1.0 - uNearEdgeFade);
    }
    vHaze = hazeAt(vWorldPosition, -mvPosition.z, edge * uNearEdgeFade);
  }
  #endif
`;
// The shine of a rough surface as three.js draws it, but shorter: the sky's
// (with Karis's approximation of how much is reflected), and the sun's wide,
// faint highlight (GGX)
const SKY_SHINE_GLSL = `
  vec3 toEye = normalize(vViewPosition);
  float nv = saturate(dot(normal, toEye));
  vec3 mirrorColor = mix(vec3(0.04), diffuseColor.rgb, metalnessFactor);
  vec4 shineR = roughnessFactor * vec4(-1.0, -0.0275, -0.572, 0.022)
    + vec4(1.0, 0.0425, 1.04, -0.04);
  float shineA = min(shineR.x * shineR.x, exp2(-9.28 * nv)) * shineR.x + shineR.y;
  vec2 shine = vec2(-1.04, 1.04) * shineA + shineR.zw;
  reflectedLight.indirectSpecular = irradiance * RECIPROCAL_PI
    * (mirrorColor * shine.x + shine.y + metalnessFactor * (1.0 - shine.x - shine.y)
      * diffuseColor.rgb * diffuseColor.rgb);
  // Light that's reflected doesn't reach the colour below
  diffuseColor.rgb *= 1.0 - (0.04 * shine.x + shine.y);
`;
const SUN_SHINE_GLSL = `
      {
        vec3 toSun = directionalLights[i].direction;
        vec3 halfway = normalize(toEye + toSun);
        float a = roughnessFactor * roughnessFactor;
        float nl = saturate(dot(normal, toSun));
        float nh = saturate(dot(normal, halfway));
        float spread = nh * nh * (a * a - 1.0) + 1.0;
        reflectedLight.directSpecular += beam * cloudShade * a * a * RECIPROCAL_PI
          / (spread * spread)
          * 0.5 / max(nl * sqrt(mix(nv * nv, 1.0, a * a))
            + nv * sqrt(mix(nl * nl, 1.0, a * a)), 0.0001)
          * F_Schlick(mirrorColor, 1.0,
              saturate(dot(toEye, halfway)));
      }
`;
// Water takes the same soft shadows as land. On props, with their small faces,
// one lookup in place of five looks nearly the same, and saves an iPhone
// another 0.6 ms. It fades out at the shadow map's edge as in sky.js.
export const SOFT_SHADOW_GLSL = `getShadow(directionalShadowMap[i],
          directionalLightShadows[i].shadowMapSize,
          directionalLightShadows[i].shadowIntensity,
          directionalLightShadows[i].shadowBias,
          directionalLightShadows[i].shadowRadius, vDirectionalShadowCoord[i])`;
export const ONE_SHADOW_GLSL = `mix(texture(directionalShadowMap[i],
            vDirectionalShadowCoord[i].xyz
              + vec3(0.0, 0.0, TOWARD_SUN(directionalLightShadows[i].shadowBias))), 1.0,
          smoothstep(0.8, 1.0, max(abs(vDirectionalShadowCoord[i].x * 2.0 - 1.0),
            abs(vDirectionalShadowCoord[i].y * 2.0 - 1.0))))`;
// The light on props and water while their material has the define BY_DAY: only
// the sun and moon, their shadows and the sky's light, and on props the lamps by
// corner. Without the full code for lamps and shine an iPhone draws a frame about 1.5 ms faster, and by day it
// looks the same; water is smoother, so it keeps a short version of the shine.
// Props always have the define; updateDayMaterials (terrain-chunks.js) takes it
// off water while a lamp is lit.
// Anime's props take its three soft steps and lavender shade (art-style.js; the
// 0.95 is what their faint shine takes from the light).
// The color of the plane's headlight (a lighthouse's is close)
const LAMP_COLOR_GLSL = 'vec3(1.0, 0.64, 0.37)';
const lampLight = (stepped) => `
  #if NUM_SPOT_LIGHTS > 0 && !defined(NO_LAMPS)
    float lampBright = length(vLamp);
    if (lampBright > 0.0001) {
      irradiance += ${LAMP_COLOR_GLSL} * lampBright
        * ${stepped ? '0.95 * ANIME_SUN * animeStep' : 'saturate'}(dot(normal, vLamp) / lampBright);
    }
  #endif
`;
const dayLight = (shine, stepped = ART_PAINTED && !shine) => `
  #ifdef USE_REVERSED_DEPTH_BUFFER
    #define TOWARD_SUN(z) -(z)
  #else
    #define TOWARD_SUN(z) (z)
  #endif
  vec3 irradiance = ambientLightColor;
  #if NUM_HEMI_LIGHTS > 0
    irradiance += getHemisphereLightIrradiance(hemisphereLights[0], normal);
  #endif
${stepped ? 'irradiance *= 0.95 * animeShade(diffuseColor.rgb);' : ''}
${shine ? SKY_SHINE_GLSL : ''}
  #if NUM_DIR_LIGHTS > 0
    vec3 beam;
    #pragma unroll_loop_start
    for (int i = 0; i < NUM_DIR_LIGHTS; i ++) {
      beam = directionalLights[i].color
        * ${stepped ? '0.95 * ANIME_SUN * animeStep' : 'saturate'}(dot(normal, directionalLights[i].direction));
      #if defined(USE_SHADOWMAP) && (UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS)
        if (receiveShadow) beam *= ${shine ? SOFT_SHADOW_GLSL : ONE_SHADOW_GLSL};
      #endif
      irradiance += beam * cloudShade;
${shine ? SUN_SHINE_GLSL : ''}    }
    #pragma unroll_loop_end
  #endif
${shine ? '' : lampLight(stepped)}
  reflectedLight.directDiffuse = irradiance * RECIPROCAL_PI
    * diffuseColor.rgb * (1.0 - metalnessFactor);
`;
export const unlessByDay = (code) => `#ifndef BY_DAY\n${code}\n#endif`;
// Puts both kinds of light in a fragment shader; `shade` is GLSL for the share
// of sunlight that gets through the clouds, `shine` keeps the shine by day
export function addDayLight(code, shade, shine = false) {
  const full = withCloudShade().replace(
    'float cloudShade = cloudShadowAt(vWorldPosition);',
    ''
  );
  code = code.replace(
    '#include <lights_fragment_begin>',
    `float cloudShade = ${shade};
#ifdef BY_DAY
${dayLight(shine)}
#else
${full}
#endif`
  );
  for (const part of ['physical_fragment', 'fragment_maps', 'fragment_end']) {
    const include = `#include <lights_${part}>`;
    code = code.replace(include, unlessByDay(include));
  }
  return code;
}
// Written by anime's leaves where everything else solid writes 1
export const LEAF_ALPHA = 0.6;
// The ground detail's noise: a grid of random values (the shader's
// terrainHash), smoothed between by one texture read. Worked out from the
// formula for every pixel, it was the costliest part of drawing the land.
// Repeats after SIZE grid cells; the middle of the world matches the formula.
export const TERRAIN_NOISE_SIZE = 512;
export const terrainNoiseTex = (() => {
  const n = TERRAIN_NOISE_SIZE;
  const data = new Uint8Array(n * n);
  const fract = (x) => x - Math.floor(x);
  for (let j = 0; j < n; j++) {
    const y0 = fract((j < n / 2 ? j : j - n) * 0.1031);
    for (let i = 0; i < n; i++) {
      const x0 = fract((i < n / 2 ? i : i - n) * 0.1031);
      const d = x0 * (y0 + 33.33) + y0 * (x0 + 33.33) + x0 * (x0 + 33.33);
      const value = fract((x0 + d + y0 + d) * (x0 + d));
      data[j * n + i] = Math.round(value * 255);
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RedFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
})();
const THIN_DITHER_GLSL =
  'fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))';

export function createMaterial(params) {
  // Make a copy of params to avoid mutating the original
  const newParams = {...params};
  if (ART_SMOOTH) newParams.flatShading = false;
  // foliage: in the anime style, leaves get clumps of light and shadow
  const foliage = newParams.foliage && ART_PAINTED;
  delete newParams.foliage;
  // rounded: in the anime style, corners shade smoothly across the faces
  const rounded = newParams.rounded && ART_PAINTED;
  delete newParams.rounded;

  // EON rough diffuse BRDF (MeshPhysicalMaterial.diffuseRoughness): active in
  // classic mode only so anime's stepped cel-shading stays untouched.
  const useEon =
    !ART_PAINTED &&
    (THEME === 'standard' || !THEME) &&
    newParams.diffuseRoughness > 0;
  if (!useEon) delete newParams.diffuseRoughness;

  let mat;
  switch (THEME) {
    case 'toon':
      delete newParams.roughness;
      delete newParams.metalness;
      delete newParams.envMap;
      delete newParams.envMapIntensity;
      mat = new THREE.MeshToonMaterial(newParams);
      break;
    case 'basic':
      delete newParams.roughness;
      delete newParams.metalness;
      mat = new THREE.MeshBasicMaterial(newParams);
      break;
    case 'phong':
      delete newParams.roughness;
      delete newParams.metalness;
      newParams.shininess = 60;
      mat = new THREE.MeshPhongMaterial(newParams);
      break;
    case 'lambert':
      delete newParams.roughness;
      delete newParams.metalness;
      mat = new THREE.MeshLambertMaterial(newParams);
      break;
    case 'normal':
      mat = new THREE.MeshNormalMaterial({flatShading: params.flatShading});
      break;
    case 'wireframe':
      newParams.wireframe = true;
      mat = new THREE.MeshBasicMaterial(newParams);
      break;
    case 'standard':
    default:
      mat = useEon
        ? new THREE.MeshPhysicalMaterial(newParams)
        : new THREE.MeshStandardMaterial(newParams);
      break;
  }

  // Inject universal directional fog into all generated materials
  // Its corners' normals don't show, so corners can be shared (weld.js). A
  // shader added to it that reads them must set this to false
  mat.userData.flatCorners = params.flatShading === true;
  // Anime's leaves: corners are shared too, and round off the crown (weld.js)
  mat.userData.roundCorners = Boolean(foliage || rounded);
  mat.onBeforeCompile = (shader) => {
    // Haze, cloud shade and lamps worked out by corner: on crowds, and in the
    // anime style on everything but roads and runways, whose faces are too long
    // for it. It's a third less code, and a phone's first load is mostly
    // spent preparing such code
    const byCorner =
      shader.instancing || (ART_PAINTED && !mat.userData.longFaces);
    addAtmosphereUniforms(shader);
    shader.uniforms.uCameraPosXZ = terrainUniforms.uCameraPosXZ;
    shader.uniforms.uRenderRadius = terrainUniforms.uRenderRadius;
    shader.uniforms.uNearEdgeFade = terrainUniforms.uNearEdgeFade;
    shader.uniforms.uSunDirection = terrainUniforms.uSunDirection;
    shader.uniforms.uTopColor = terrainUniforms.uTopColor;
    shader.uniforms.uBottomColor = terrainUniforms.uBottomColor;
    shader.uniforms.uTripGround = terrainUniforms.uTripGround;

    shader.vertexShader =
      `
      uniform vec2 uCameraPosXZ;
      uniform float uRenderRadius;
      varying float vDistanceXZ;
      varying vec3 vWorldPosition;
      ${TRIP_GROUND_VERTEX_GLSL}
    ` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      `#include <worldpos_vertex>`,
      `#include <worldpos_vertex>
       vec4 customWorldPosition = vec4( transformed, 1.0 );
       #ifdef USE_INSTANCING
         customWorldPosition = instanceMatrix * customWorldPosition;
       #endif
       customWorldPosition = modelMatrix * customWorldPosition;
       vDistanceXZ = length(customWorldPosition.xz - uCameraPosXZ);
       vWorldPosition = customWorldPosition.xyz;
       {
         float tripLift = tripGroundLiftAt(vWorldPosition.xz, vDistanceXZ);
         if (tripLift != 0.0) {
           gl_Position += projectionMatrix * (viewMatrix * vec4(0.0, tripLift, 0.0, 0.0));
         }
       }
       ${byCorner ? PROP_HAZE_VERTEX_MAIN + PROP_LAMP_VERTEX_MAIN : ''}`
    );
    if (byCorner) {
      shader.vertexShader = shader.vertexShader.replace(
        'void main() {',
        `${ART_PAINTED ? ALWAYS_BY_DAY : ''}
        ${PROP_HAZE_VERTEX_PARS}\n${PROP_LAMP_VERTEX_PARS}\nvoid main() {`
      );
    }

    shader.fragmentShader =
      `
      uniform vec3 uSunDirection;
      uniform vec3 uTopColor;
      uniform vec3 uBottomColor;
      uniform float uRenderRadius;
      uniform float uNearEdgeFade;
      varying float vDistanceXZ;
      varying vec3 vWorldPosition;
      ${byCorner && ART_PAINTED ? ALWAYS_BY_DAY : ''}
      ${
        byCorner
          ? PROP_HAZE_VARYINGS + PROP_LAMP_VARYING
          : ART_PAINTED
            ? ALWAYS_BY_DAY + '#define NO_LAMPS'
            : '#undef BY_DAY'
      }
    ` +
      HAZE_SUN_GLSL +
      SKY_TABLE_GLSL +
      CLOUD_SHADOW_GLSL +
      GROUND_FOG_GLSL +
      shader.fragmentShader;
    // (Roads in the anime style have the short light too, without lamps: the
    // headlight has its own pool of light on them)
    shader.fragmentShader =
      byCorner || ART_PAINTED
        ? addDayLight(
            shader.fragmentShader,
            byCorner ? 'vCloudShade' : 'cloudShadowAt(vWorldPosition)'
          )
        : shader.fragmentShader.replace(
            '#include <lights_fragment_begin>',
            withCloudShade()
          );

    if (foliage) {
      shader.uniforms.uTerrainNoiseTex = {value: terrainNoiseTex};
      // A 3D noise splits each canopy into lit clumps with lavender gaps.
      // It's anchored to each tree (its unswayed shape, offset per tree), so
      // it moves with the leaves in the wind and differs from tree to tree.
      shader.vertexShader = shader.vertexShader.replace(
        'void main() {',
        `varying vec3 vFoliagePos;
        void main() {`
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vFoliagePos = position;
        #ifdef USE_INSTANCING
          vFoliagePos += instanceMatrix[3].xyz * 0.37;
        #endif`
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        'void main() {',
        `varying vec3 vFoliagePos;
        uniform highp sampler2D uTerrainNoiseTex;
        void main() {`
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          // Clumps blur into their average before they'd shimmer far away
          float n = 0.5;
          if (vDistanceXZ < 1600.0) {
            vec3 fp = vFoliagePos / 3.0;
            vec3 fi = floor(fp);
            vec3 ff = fract(fp);
            ff = ff * ff * (3.0 - 2.0 * ff);
            // Two slices of a flat noise texture, one on top of the other
            vec2 at = fi.xy + ff.xy + 0.5 + fi.z * vec2(37.0, 17.0);
            n = mix(
              texture2D(uTerrainNoiseTex, at / ${TERRAIN_NOISE_SIZE}.0).r,
              texture2D(uTerrainNoiseTex, (at + vec2(37.0, 17.0)) / ${TERRAIN_NOISE_SIZE}.0).r,
              ff.z);
            // Up close, the clumps' edges break into dabs of leaves, so a
            // crown isn't a smooth balloon
            if (vDistanceXZ < 700.0) {
              vec2 dab = vFoliagePos.xy * vec2(1.5, 1.9) + vFoliagePos.z * vec2(1.3, 0.6);
              n += (texture2D(uTerrainNoiseTex, dab / ${TERRAIN_NOISE_SIZE}.0).r - 0.5) * 0.5
                * (1.0 - smoothstep(350.0, 700.0, vDistanceXZ));
            }
            n = mix(n, 0.5, smoothstep(1000.0, 1600.0, vDistanceXZ));
          }
          // Sunlit clumps are much lighter and a little yellower than the
          // shaded gaps, dark leaves most of all (blossom is light already)
          float leaf = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
          vec3 sunlit = vec3(1.08, 1.02, 0.8) * mix(2.7, 1.06, smoothstep(0.15, 0.65, leaf));
          vec3 gaps = vec3(0.95, 1.0, 1.02) * mix(1.0, 0.8, smoothstep(0.15, 0.65, leaf));
          diffuseColor.rgb *= mix(gaps, sunlit, smoothstep(0.34, 0.66, n));
        }`
      );
      // Marks leaves for the ink (outline-pass.js): outlined, but without lines
      // between their light and dark clumps, which turned small trees black
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        gl_FragColor.a = ${LEAF_ALPHA};`
      );
    }

    if (byCorner) {
      shader.fragmentShader = shader.fragmentShader.replace(
        `#include <fog_fragment>`,
        `#ifdef USE_FOG
           if (vThin > 0.0 && ${THIN_DITHER_GLSL} < vThin) discard;
           gl_FragColor.rgb = gl_FragColor.rgb * vHaze.a + vHaze.rgb;
         #endif`
      );
      return;
    }

    shader.fragmentShader = shader.fragmentShader.replace(
      `#include <fog_fragment>`,
      `#ifdef USE_FOG
         vec3 viewDirFog = normalize(vWorldPosition - cameraPosition);
         vec3 skyDir = normalize(viewDirFog + vec3(0.0, 33.0 / 10000.0, 0.0));
         vec3 fogSkyColor = skyFromTable(skyDir, uSunDirection);
         fogSkyColor += sunCoreAt(skyDir, uSunDirection) * (1.0 - fogSkyColor);
         
         #ifdef FOG_EXP2
             float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
         #else
             float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
         #endif
         
         float finalFogFactor = fogFactor;
         if (uRenderRadius > 0.0) {
             float distRatio = vDistanceXZ / uRenderRadius;
             float xzFogFactor = smoothstep(0.9, 0.99, distRatio);
             // Where the far terrain carries the land on past this edge
             // (uNearEdgeFade 0), the ground doesn't fade to the sky color,
             // so props don't either: they thin out with a dither instead
             finalFogFactor = max(fogFactor, xzFogFactor * uNearEdgeFade);
             float thin = xzFogFactor * (1.0 - uNearEdgeFade);
             if (thin > 0.0 && ${THIN_DITHER_GLSL} < thin) discard;
         }
         
         float mistHere = groundFogAlong(cameraPosition, vWorldPosition);
         gl_FragColor.rgb = mix(gl_FragColor.rgb,
           groundFogColor(fogSkyColor, cameraPosition, vWorldPosition), mistHere);
         gl_FragColor.rgb = mix(gl_FragColor.rgb, fogSkyColor, finalFogFactor);
       #endif`
    );
  };

  // The art styles' post pass inks breaks in the depth buffer, so mostly
  // see-through things (smoke, glass) stay out of it; otherwise they get ink
  // outlines
  if (ART_POST && newParams.transparent && (newParams.opacity ?? 1) < 0.7) {
    mat.depthWrite = false;
  }

  // three.js reuses a compiled shader for materials whose onBeforeCompile
  // source matches, and every material here shares this one, so foliage
  // needs its own key (still including the source, which wrappers like the
  // wind sway change)
  if (foliage) {
    mat.customProgramCacheKey = () =>
      'foliage' + mat.onBeforeCompile.toString();
  }

  return mat;
}

// The buggy's headlight pool on the ground (set each frame in game-loop.js;
// colour black when off). A spotlight from a car's lamp height meets flat
// ground almost edge-on, so it lit the road and fields only faintly, and
// each flat-shaded terrain facet a few degrees steeper or flatter came out
// far brighter or darker. The ground and roads add this pool instead:
// shaped by the beam's cone and fading with distance, and only gently
// shaded by the slope, like a game's car headlights.
export const headlightPoolUniforms = {
  uHeadlightPos: {value: new THREE.Vector3()},
  uHeadlightDir: {value: new THREE.Vector3(0, 0, -1)},
  uHeadlightColor: {value: new THREE.Color(0, 0, 0)},
  // cos of the beam's outer and inner half-angles
  uHeadlightCone: {value: new THREE.Vector2(0.86, 0.97)},
  // fades out between these distances
  uHeadlightRange: {value: new THREE.Vector2(100, 400)},
};

// Lets a ground or road material (keeping its own onBeforeCompile) take the
// headlight pool above. `gain` brightens it on dark surfaces such as
// asphalt, which would otherwise barely show it.
export function addHeadlightPool(material, gain = 1) {
  material.userData.longFaces = true;
  const base = material.onBeforeCompile;
  // Keyed by the material's own shader source, which the wrapper hides
  const key = 'headlightPool' + material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    base.call(this, shader, renderer);
    Object.assign(shader.uniforms, headlightPoolUniforms);
    shader.uniforms.uHeadlightGain = {value: gain};
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec3 vHeadlightWorld;\nvoid main() {')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          vec4 hw = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            hw = instanceMatrix * hw;
          #endif
          vHeadlightWorld = (modelMatrix * hw).xyz;
        }`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform vec3 uHeadlightPos;
        uniform vec3 uHeadlightDir;
        uniform vec3 uHeadlightColor;
        uniform vec2 uHeadlightCone;
        uniform vec2 uHeadlightRange;
        uniform float uHeadlightGain;
        varying vec3 vHeadlightWorld;
        void main() {`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        #if !defined(BY_DAY) || defined(NO_LAMPS)
        if (uHeadlightColor.r + uHeadlightColor.g + uHeadlightColor.b > 0.0) {
          vec3 toLight = uHeadlightPos - vHeadlightWorld;
          float d = length(toLight);
          toLight /= max(d, 1e-3);
          float beam = smoothstep(uHeadlightCone.x, uHeadlightCone.y, dot(-toLight, uHeadlightDir));
          float reach = 1.0 - smoothstep(uHeadlightRange.x, uHeadlightRange.y, d);
          // Slopes facing the lamp a little brighter, flat ground still lit
          float facing = dot(normal, (viewMatrix * vec4(toLight, 0.0)).xyz);
          float shade = clamp(0.55 + 0.45 * facing, 0.0, 1.0);
          reflectedLight.directDiffuse += diffuseColor.rgb * uHeadlightColor * (beam * reach * shade * uHeadlightGain);
        }
        #endif`
      );
  };
  material.customProgramCacheKey = () => key;
  return material;
}

// Snow and rain settling on paved roads, runways and aprons (0 bare to 1 full;
// weather-manager.js builds them up in snow/rain and clears them afterward)
export const roadSnowUniforms = {
  uRoadSnow: {value: 0},
  uRoadSnowColor: {value: new THREE.Color(0xd3d9df)},
  uRoadWet: {value: 0},
  uRoadRain: {value: 0},
  uRoadTime: {value: 0},
};

// Settled snow away from the roads, white as the snow country's own ground
export const SETTLED_SNOW_GLSL = 'vec3(0.94, 0.96, 0.98)';

// Lets a material of trees, roofs or rocks (keeping its own onBeforeCompile)
// take the same settling snow on its upward faces, up to `amount`. It's
// worked out per corner of the model, so it costs next to nothing.
export function addSettlingSnow(material, amount = 0.9) {
  if (ART_PAINTED) return material;
  const base = material.onBeforeCompile;
  const key = `settlingSnow${amount}` + material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    base.call(this, shader, renderer);
    shader.uniforms.uRoadSnow = roadSnowUniforms.uRoadSnow;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform float uRoadSnow;
        void main() {`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (uRoadSnow > 0.001) {
          // Which way this triangle faces
          float snowUp = normalize(cross(dFdx(vWorldPosition), dFdy(vWorldPosition))).y;
          float settledSnow = smoothstep(0.0, 1.0, uRoadSnow)
                            * smoothstep(0.2, 0.7, snowUp) * ${amount.toFixed(2)};
          diffuseColor.rgb = mix(diffuseColor.rgb, ${SETTLED_SNOW_GLSL}, settledSnow);
        }`
      );
  };
  material.customProgramCacheKey = () => key;
  return material;
}

// Lets a road material (keeping its own onBeforeCompile) take settling snow
// and rain wetness with reflective puddles: upward faces darken when wet,
// gather organic world-space puddles that mirror the sky and low sun, and
// bury evenly under white snow when it snows
export function addRoadSnow(material) {
  material.userData.longFaces = true;
  material.userData.flatCorners = false;
  const base = material.onBeforeCompile;
  const key = 'roadSnowWet' + material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    base.call(this, shader, renderer);
    Object.assign(shader.uniforms, roadSnowUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying float vRoadSnowUp;\nvoid main() {')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          vec3 sn = normal;
          #ifdef USE_INSTANCING
            sn = mat3(instanceMatrix) * sn;
          #endif
          vRoadSnowUp = normalize(mat3(modelMatrix) * sn).y;
        }`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        // (SHORT_WET: without the puddles' wavy edges and the rings of drops in
        // them, which hardly show from a plane)
        `${ART_PAINTED ? '#define SHORT_WET' : ''}
        uniform float uRoadSnow;
        uniform vec3 uRoadSnowColor;
        uniform float uRoadWet;
        uniform float uRoadRain;
        uniform float uRoadTime;
        varying float vRoadSnowUp;
        float roadWetHash(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        float roadWetNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(roadWetHash(i), roadWetHash(i + vec2(1.0, 0.0)), f.x),
            mix(roadWetHash(i + vec2(0.0, 1.0)), roadWetHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        void main() {`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float roadWetAmt = 0.0;
        float roadPuddleAmt = 0.0;
        {
          float roadUp = smoothstep(0.5, 0.85, vRoadSnowUp);
          float snowCover = uRoadSnow > 0.001
            ? smoothstep(0.0, 1.0, uRoadSnow) * smoothstep(0.5, 0.8, vRoadSnowUp)
            : 0.0;
          if (uRoadWet > 0.001) {
            roadWetAmt = smoothstep(0.0, 1.0, uRoadWet) * roadUp * (1.0 - snowCover);
            if (roadWetAmt > 0.001) {
              float wetFoot = length(fwidth(vWorldPosition.xz));
              float puddleAA = (1.0 - smoothstep(1.2, 6.0, wetFoot))
                             * (1.0 - smoothstep(450.0, 1400.0, vDistanceXZ));
              if (puddleAA > 0.001) {
                vec2 pwp = vWorldPosition.xz;
                #ifdef SHORT_WET
                vec2 qwp = pwp;
                #else
                // Gentle domain warp breaks up grid-like blobby spots into irregular pools
                vec2 warp = vec2(
                  roadWetNoise(pwp * 0.055 + vec2(4.2, -7.8)),
                  roadWetNoise(pwp * 0.055 + vec2(-11.4, 3.1))
                ) - 0.5;
                vec2 qwp = pwp + warp * 9.0;
                #endif
                float pn = roadWetNoise(qwp * 0.075) * 0.54
                         + roadWetNoise(qwp * 0.19 + vec2(17.3, -9.1)) * 0.30
                         + roadWetNoise(qwp * 0.43 + vec2(-6.7, 23.4)) * 0.16;
                float pEdge = 0.74 - 0.13 * roadWetAmt;
                roadPuddleAmt = smoothstep(pEdge, pEdge + 0.095, pn)
                              * smoothstep(0.15, 0.5, roadWetAmt)
                              * puddleAA;
              }
              // Darken damp porous pavement; puddles darken only slightly more so
              // night puddles never read as pitch-black oil stains
              diffuseColor.rgb *= (1.0 - 0.35 * roadWetAmt) * (1.0 - 0.12 * roadPuddleAmt);
            }
          }
          if (snowCover > 0.001) {
            diffuseColor.rgb = mix(diffuseColor.rgb, uRoadSnowColor, snowCover);
          }
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        if (roadWetAmt > 0.001) {
          // Moderate roughness keeps direct sun GGX soft on damp tarmac so it
          // stays darker than the sky and never outshines adjacent puddles
          float wetNightR = smoothstep(0.05, -0.15, uSunDirection.y);
          float wetRough = mix(roughnessFactor, mix(0.68, 0.80, wetNightR), roadWetAmt * 0.85);
          roughnessFactor = mix(wetRough, mix(0.42, 0.56, wetNightR), roadPuddleAmt);
        }`
      )
      .replace(
        '#include <colorspace_fragment>',
        `#include <colorspace_fragment>
        if (roadWetAmt > 0.001) {
          vec3 wetView = normalize(cameraPosition - vWorldPosition);
          vec3 wetN = vec3(0.0, 1.0, 0.0);
          #ifndef SHORT_WET
          if (uRoadRain > 0.02 && roadPuddleAmt > 0.05 && vDistanceXZ < 220.0) {
            float dropFade = (1.0 - smoothstep(70.0, 220.0, vDistanceXZ))
                           * (1.0 - smoothstep(0.15, 0.5, length(fwidth(vWorldPosition.xz))))
                           * uRoadRain;
            if (dropFade > 0.01) {
              vec2 cell = floor(vWorldPosition.xz * 0.42);
              vec2 f = fract(vWorldPosition.xz * 0.42) - 0.5;
              float h = roadWetHash(cell);
              vec2 ctr = vec2(roadWetHash(cell + 13.7), roadWetHash(cell + 29.3)) * 0.46 - 0.23;
              float phase = fract(uRoadTime * (1.2 + h * 0.7) + h * 6.283);
              float d = length(f - ctr);
              float ring = sin((d - phase * 0.45) * 38.0)
                         * exp(-abs(d - phase * 0.45) * 16.0)
                         * (1.0 - phase);
              vec2 rDir = normalize(f - ctr + vec2(1e-4));
              wetN = normalize(vec3(rDir.x * ring * 0.14 * dropFade, 1.0, rDir.y * ring * 0.14 * dropFade));
            }
          }
          #endif
          vec3 wetRefl = reflect(-wetView, wetN);
          wetRefl.y = max(wetRefl.y * 0.78, 0.02);
          wetRefl = normalize(wetRefl);
          // True physical Schlick Fresnel (F0 = 0.02): transparent at steep downward
          // approach angles so markings and tarmac show cleanly, mirroring the sky
          // smoothly at grazing angles down the runway and highway
          float ndotv = clamp(dot(wetView, wetN), 0.0, 1.0);
          float fresnel = 0.02 + 0.98 * pow(1.0 - ndotv, 5.0);
          vec3 reflSky = skyFromTable(wetRefl, uSunDirection);
          // Subtle horizon lift at grazing angles so overcast and night puddles
          // mirror the visible sky deck rather than turning darker than asphalt
          reflSky = mix(reflSky, uBottomColor, 0.28 * (1.0 - ndotv));
          float wetCloud = cloudShadowAt(vWorldPosition);
          reflSky *= mix(1.0, wetCloud, 0.2);
          float dampRefl = roadWetAmt * (fresnel * 0.18);
          float puddleRefl = roadPuddleAmt * clamp(fresnel * 1.15, 0.0, 0.84);
          float reflAmt = max(dampRefl, puddleRefl);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, reflSky, reflAmt);
          // Bounded warm sun reflection inside puddles so golden-hour glare stays
          // saturated and smooth without clipping to flat white or inverting edges
          float sunVis = smoothstep(-0.02, 0.14, uSunDirection.y);
          if (sunVis > 0.001) {
            vec3 wetH = normalize(uSunDirection + wetView);
            float nh = max(dot(wetN, wetH), 0.0);
            float broadGlint = pow(nh, 24.0) * 0.35 + pow(nh, 110.0) * 0.45;
            float lowSun = 1.0 - smoothstep(0.04, 0.35, uSunDirection.y);
            vec3 glintCol = mix(vec3(0.95, 0.93, 0.89), vec3(0.96, 0.76, 0.50), lowSun);
            float glintWeight = broadGlint * sunVis * wetCloud
                              * mix(roadWetAmt * 0.22, 0.82, roadPuddleAmt)
                              * (0.12 + 0.88 * fresnel);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, glintCol, clamp(glintWeight, 0.0, 0.72));
          }
        }`
      );
  };
  material.customProgramCacheKey = () => key;
  return material;
}

// The anime style's runways, access roads, aprons and runway markings: one
// shader for all four, told apart by uniforms, as each one more is a longer
// first load. paving: the seams' spacing, 1 for seams both ways, half the
// strip's width (its edge is darker), and how much touchdown rubber it has.
// grain: how worn it is.
export function addAirfieldSurface(material, {paving, grain = 1}) {
  material.userData.longFaces = true;
  material.userData.flatCorners = false;
  const base = material.onBeforeCompile;
  const key = 'airfield' + material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    base.call(this, shader, renderer);
    shader.uniforms.uPaving = {value: new THREE.Vector4(...paving)};
    shader.uniforms.uPavingGrain = {value: grain};
    shader.uniforms.uTerrainNoiseTex = {value: terrainNoiseTex};
    shader.vertexShader = shader.vertexShader
      .replace(
        'void main() {',
        `varying vec2 vPaving;
        varying float vPavingUp;
        void main() {`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vPaving = position.xz;
        vPavingUp = normal.y;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform vec4 uPaving;
        uniform float uPavingGrain;
        uniform highp sampler2D uTerrainNoiseTex;
        varying vec2 vPaving;
        varying float vPavingUp;
        float pavingNoise(vec2 p) {
          return texture2D(uTerrainNoiseTex, p / ${TERRAIN_NOISE_SIZE}.0).r - 0.5;
        }
        void main() {`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float top = smoothstep(0.5, 0.85, vPavingUp);
          float near = (1.0 - smoothstep(180.0, 1000.0, vDistanceXZ)) * top;
          float foot = length(fwidth(vPaving));
          float patchAA = 1.0 - smoothstep(2.5, 10.0, foot);
          float grainAA = 1.0 - smoothstep(0.35, 1.5, foot);
          float worn = pavingNoise(vPaving * 0.09) * 0.2 * patchAA * near
                     + pavingNoise(vPaving * 1.35 + 5.3) * 0.12 * grainAA * near;
          vec2 toSeam = abs(fract(vPaving / uPaving.x + 0.5) - 0.5) * uPaving.x;
          float seam = 1.0 - smoothstep(0.0, 0.5, uPaving.y > 0.5 ? min(toSeam.x, toSeam.y) : toSeam.x);
          float across = abs(vPaving.y);
          float edge = smoothstep(uPaving.z - 1.0, uPaving.z, across);
          // Touchdown rubber round the aiming bars, trailing toward the middle
          float aim = abs(vPaving.x) - ${(ChillFlightLogic.RUNWAY_LENGTH / 2 - 110).toFixed(1)};
          float rubber = uPaving.w
            * smoothstep(-95.0, -8.0, aim) * (1.0 - smoothstep(15.0, 48.0, aim))
            * (1.0 - smoothstep(5.0, 11.0, across))
            * (0.8 + pavingNoise(vPaving * vec2(0.045, 1.8)))
            * (1.0 - smoothstep(900.0, 2600.0, vDistanceXZ)) * top;
          diffuseColor.rgb *= 1.0 + uPavingGrain * (worn - (0.14 * edge + (0.09 + 0.06 * uPaving.y) * seam * patchAA) * near - 0.32 * rubber);
        }`
      );
  };
  material.customProgramCacheKey = () => key;
  return material;
}

// Procedural surface detail for roads, town streets, runways, access roads
// and concrete aprons/structures: shoulder shading, expansion joints,
// touchdown skid marks and anti-aliased asphalt/concrete grain that fades out
// with distance before it can shimmer.
export function addRoadSurface(
  material,
  {
    lanes = false,
    street = false,
    runway = false,
    accessRoad = false,
    concrete = false,
    structure = false,
  } = {}
) {
  material.userData.longFaces = true;
  if (ChillFlightLogic.TEXTURES === false) return material;
  material.userData.flatCorners = false;
  const base = material.onBeforeCompile;
  const modeTag =
    (lanes ? 'L' : '') +
    (street ? 'S' : '') +
    (runway ? 'R' : '') +
    (accessRoad ? 'A' : '') +
    (concrete ? 'C' : '') +
    (structure ? 'B' : '');
  const key = `roadSurface_${modeTag}_` + material.customProgramCacheKey();
  const aimX = (ChillFlightLogic.RUNWAY_LENGTH / 2 - 110).toFixed(1);
  material.onBeforeCompile = function (shader, renderer) {
    base.call(this, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace(
        'void main() {',
        `varying vec3 vRoadLocal;
        varying float vRoadUp;
        void main() {`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          vec3 rn = normal;
          float rScaleX = 1.0;
          #ifdef USE_INSTANCING
            rn = mat3(instanceMatrix) * rn;
            rScaleX = length(instanceMatrix[0].xyz);
          #endif
          vRoadUp = normalize(mat3(modelMatrix) * rn).y;
          vRoadLocal = vec3(position.x, position.z, rScaleX);
        }`
      );

    let modeBody;
    if (concrete) {
      modeBody = `
        // Poured concrete apron slabs (10x10 units in airport frame)
        vec2 slabCoord = vRoadLocal.xy / 10.0;
        vec2 slabId = floor(slabCoord);
        vec2 slabF = abs(fract(slabCoord) - 0.5);
        float seamDist = (0.5 - max(slabF.x, slabF.y)) * 10.0;
        float seamAA = max(length(fwidth(vRoadLocal.xy)) * 1.4, 0.08);
        float seam = (1.0 - smoothstep(0.0, seamAA, seamDist)) * patchAA;
        float slabTint = (roadHash(slabId) - 0.5) * 0.08;
        float cPatch = (roadNoise(rwp * 0.085) - 0.5) * 0.11 * patchAA;
        float cGrain = (roadNoise(rwp * 1.25 + 7.1) - 0.5) * 0.09 * grainAA;
        float oilStain = exp(-pow((vRoadLocal.y - 46.0) / 11.0, 2.0))
                       * smoothstep(0.42, 0.78, roadNoise(vRoadLocal.xy * 0.16 + 3.1)) * 0.14;
        float surfMod = 1.0 + (slabTint + cPatch - oilStain - 0.18 * seam) * roadNear + cGrain * roadTop;
        diffuseColor.rgb *= surfMod;
      `;
    } else if (structure) {
      modeBody = `
        // Cast concrete bridge girders, piers and railings: subtle formwork and weathering
        float formSeam = 1.0 - smoothstep(0.0, 0.4, abs(fract(vWorldPosition.y / 6.0 + 0.5) - 0.5) * 6.0);
        float cPatch = (roadNoise(vWorldPosition.xz * 0.08 + vWorldPosition.y * 0.05) - 0.5) * 0.12 * patchAA;
        float cGrain = (roadNoise(vWorldPosition.xz * 1.1 + vWorldPosition.y * 0.7) - 0.5) * 0.08 * grainAA;
        float nearStruct = 1.0 - smoothstep(200.0, 1100.0, vDistanceXZ);
        diffuseColor.rgb *= 1.0 + (cPatch - 0.07 * formSeam * patchAA) * nearStruct + cGrain;
      `;
    } else {
      let profileGlsl = '';
      if (lanes) {
        profileGlsl = `
          float ax = abs(vRoadLocal.x);
          if (vRoadLocal.z > 0.7) {
            float shoulder = smoothstep(28.1, 29.2, ax) * (1.0 - smoothstep(30.4, 31.3, ax));
            float curb = smoothstep(30.5, 31.8, ax);
            asphaltMod *= 1.0 + (0.08 * shoulder - 0.15 * curb) * roadTop;
          }
          // Transverse segment joint every 30 units
          float segJoint = smoothstep(14.1, 14.8, abs(vRoadLocal.y));
          asphaltMod *= 1.0 - 0.11 * segJoint * roadNear * patchAA;
        `;
      } else if (street) {
        profileGlsl = `
          float sx = abs(vRoadLocal.x);
          float sEdge = smoothstep(0.37, 0.43, sx) * (1.0 - smoothstep(0.45, 0.48, sx));
          float sCurb = smoothstep(0.455, 0.495, sx);
          asphaltMod *= 1.0 + (0.09 * sEdge - 0.16 * sCurb) * roadNear;
        `;
      } else if (accessRoad) {
        profileGlsl = `
          float az = abs(vRoadLocal.y);
          float aShoulder = smoothstep(7.8, 8.7, az) * (1.0 - smoothstep(9.0, 9.6, az));
          float aCurb = smoothstep(9.1, 9.9, az);
          float aSeam = 1.0 - smoothstep(0.0, 0.45, abs(fract(vRoadLocal.x / 25.0 + 0.5) - 0.5) * 25.0);
          asphaltMod *= 1.0 + (0.08 * aShoulder - 0.14 * aCurb - 0.09 * aSeam * patchAA) * roadNear;
        `;
      } else if (runway) {
        profileGlsl = `
          float rx = vRoadLocal.x;
          float rz = vRoadLocal.y;
          float aimDist = abs(rx) - ${aimX};
          // Touchdown rubber skid marks around the aiming bars, trailing toward the middle
          float tdZone = smoothstep(-95.0, -8.0, aimDist) * (1.0 - smoothstep(15.0, 48.0, aimDist));
          float tdAcross = (exp(-pow((abs(rz) - 4.8) / 3.2, 2.0)) * 0.88
                          + exp(-pow(rz / 2.8, 2.0)) * 0.55)
                         * (1.0 - smoothstep(9.5, 13.0, abs(rz)));
          float skid1 = roadNoise(vec2(rx * 0.045, rz * 1.8 + 3.7));
          float skid2 = roadNoise(vec2(rx * 0.11 + 19.3, rz * 3.8));
          float skidStreaks = smoothstep(0.25, 0.78, skid1 * 0.6 + skid2 * 0.4);
          float tdFade = (1.0 - smoothstep(900.0, 2600.0, vDistanceXZ)) * roadTop;
          float rubber = tdZone * tdAcross * (0.35 + 0.65 * skidStreaks) * tdFade;
          // Centerline keel wear, shoulders, outer bevel and paving seams
          float keelWear = exp(-pow(rz / 6.5, 2.0)) * 0.11;
          float rShoulder = smoothstep(14.2, 15.8, abs(rz)) * (1.0 - smoothstep(16.6, 17.5, abs(rz)));
          float rCurb = smoothstep(16.7, 17.9, abs(rz));
          float rSeam = 1.0 - smoothstep(0.0, 0.5, abs(fract(rx / 25.0 + 0.5) - 0.5) * 25.0);
          asphaltMod *= (1.0 - 0.40 * rubber)
                      * (1.0 + (-keelWear + 0.07 * rShoulder - 0.14 * rCurb - 0.08 * rSeam * patchAA) * roadNear);
        `;
      }
      modeBody = `
        float patchN = roadNoise(rwp * 0.075) * 0.6 + roadNoise(rwp * 0.23 + 11.7) * 0.4;
        float grainN = roadNoise(rwp * 1.35 + 5.3) * 0.65 + roadNoise(rwp * 3.1 - 19.1) * 0.35;
        float asphaltMod = 1.0 + (patchN - 0.5) * 0.18 * roadNear * patchAA
                               + (grainN - 0.5) * 0.15 * roadTop * grainAA;
        ${profileGlsl}
        diffuseColor.rgb *= asphaltMod;
      `;
    }

    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `varying vec3 vRoadLocal;
        varying float vRoadUp;
        float roadHash(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        float roadNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(roadHash(i), roadHash(i + vec2(1.0, 0.0)), f.x),
                     mix(roadHash(i + vec2(0.0, 1.0)), roadHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        void main() {`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec2 rwp = vWorldPosition.xz;
          float roadTop = smoothstep(0.5, 0.85, vRoadUp);
          float roadNear = (1.0 - smoothstep(180.0, 1000.0, vDistanceXZ)) * roadTop;
          float roadFoot = length(fwidth(vWorldPosition.xz));
          float grainAA = (1.0 - smoothstep(0.35, 1.5, roadFoot)) * (1.0 - smoothstep(70.0, 300.0, vDistanceXZ));
          float patchAA = 1.0 - smoothstep(2.5, 10.0, roadFoot);
          ${modeBody}
        }`
      );
  };
  material.customProgramCacheKey = () => key;
  return material;
}

// Enables r188 THREE.LOD.transition screen-door dither crossfades on a
// landmark LOD. Adjacent levels use complementary thresholds against the same
// Interleaved Gradient Noise hash (near keeps dither >= p, far keeps dither < p),
// avoiding Z-fighting, holes, and transparency sorting while sharing one GPU
// shader program per base material type.
const _lodFadeSnippet = `#include <clipping_planes_fragment>
  if (uLodFade != 0.0) {
    float lodDither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (uLodFade > 0.0 ? lodDither < uLodFade : lodDither >= -uLodFade) discard;
  }`;

function cloneWithLodFade(baseMat, fadeUniform) {
  const mat = baseMat.clone();
  const baseCompile = baseMat.onBeforeCompile;
  const baseKey =
    typeof baseMat.customProgramCacheKey === 'function'
      ? baseMat.customProgramCacheKey()
      : '';
  mat.onBeforeCompile = function (shader, renderer) {
    if (baseCompile) baseCompile.call(this, shader, renderer);
    shader.uniforms.uLodFade = fadeUniform;
    shader.fragmentShader = 'uniform float uLodFade;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <clipping_planes_fragment>',
      _lodFadeSnippet
    );
  };
  const key = 'lodFade:' + baseKey;
  mat.customProgramCacheKey = () => key;
  return mat;
}

export function enableLodCrossfade(lod) {
  lod.transition = true;
  const levelStates = lod.levels.map((level) => {
    const fadeUniform = {value: 0};
    const matMap = new Map();
    const synced = [];
    const visit = (node) => {
      // Leave nested LODs (such as airport detailLOD) to manage their own fade.
      if (node !== level.object && node.isLOD) return;
      if (node.material) {
        const wrap = (m) => {
          if (!m || m.isShaderMaterial) return m;
          let cloned = matMap.get(m);
          if (!cloned) {
            cloned = cloneWithLodFade(m, fadeUniform);
            matMap.set(m, cloned);
            synced.push([cloned, m]);
          }
          return cloned;
        };
        node.material = Array.isArray(node.material)
          ? node.material.map(wrap)
          : wrap(node.material);
      }
      for (let i = 0; i < node.children.length; i++) {
        visit(node.children[i]);
      }
    };
    visit(level.object);
    return {fadeUniform, synced};
  });

  lod.update = function (camera) {
    THREE.LOD.prototype.update.call(this, camera);
    const cur = this.getCurrentLevel();
    const p = this.getTransitionProgress();
    for (let i = 0; i < levelStates.length; i++) {
      const st = levelStates[i];
      if (i === cur) {
        st.fadeUniform.value = p;
      } else if (p > 0 && i === cur + 1) {
        st.fadeUniform.value = -p;
      } else {
        st.fadeUniform.value = 0;
      }
      if (this.levels[i].object.visible) {
        for (let j = 0; j < st.synced.length; j++) {
          const [cloned, base] = st.synced[j];
          if (base.emissiveIntensity !== undefined) {
            cloned.emissiveIntensity = base.emissiveIntensity;
          }
          cloned.opacity = base.opacity;
        }
      }
    }
  };
  return lod;
}

// DOM caching & utilities
const _domCache = new Map();

export function getCachedElement(id) {
  let el = _domCache.get(id);
  if (!el) {
    el = document.getElementById(id);
    if (el) _domCache.set(id, el);
  }
  return el;
}

/**
 * Throttles DOM updates by only writing if the value has changed.
 * Accepts either an HTMLElement or an element ID string (cached automatically).
 */
export function updateDOM(elementOrId, newValue) {
  const element =
    typeof elementOrId === 'string'
      ? getCachedElement(elementOrId)
      : elementOrId;
  if (!element) return;
  const strValue = String(newValue); // Cast to string for accurate comparison
  if (element.textContent !== strValue) {
    element.textContent = strValue;
  }
}

// Mirror debug settings into the URL (only while the debug menu is open) so
// the current view can be shared.
export function updateUrlParams(updates = {}, removals = []) {
  try {
    const debugMenu = getCachedElement('debug-menu');
    const isDebugActive = debugMenu && debugMenu.style.display === 'block';

    if (!isDebugActive) {
      return;
    }

    const url = new URL(window.location.href);
    if (!removals.includes('debug') && !url.searchParams.has('debug')) {
      url.searchParams.set('debug', 'true');
    }
    removals.forEach((key) => url.searchParams.delete(key));
    Object.entries(updates).forEach(([key, val]) => {
      if (val === null || val === undefined) {
        url.searchParams.delete(key);
      } else {
        url.searchParams.set(key, val);
      }
    });
    window.history.replaceState(null, '', url.toString());
  } catch (err) {
    console.error('Failed to update URL parameters:', err);
  }
}
