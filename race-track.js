// --- THE RACE TRACKS ---
// Draws the circuits track-logic.js lays out in each world, and two cars
// forever racing each other round whichever one you're near
// (racers-logic.js). They steer round you if you drive on it as well. The
// cars are hidden with the rest of the traffic (zen mode, ?traffic=0);
// ?track=0 leaves the tracks out. Driving on one is terrain-chunks.js's
// sampleRoad, and its ground chill-flight-logic.js's getElevation.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {terrainUniforms} from './constants.js';
import {state} from './state.js';
import {scene} from './scene.js';
import {getCameraWorldPosition} from './sky.js';
import {activePlaneType, planeGroup} from './airplane.js';
import {hurryBuggy} from './buggy.js';
import {playShatter} from './sfx-events.js';
import {uiImpactHaptic} from './haptics.js';
import {boatMat} from './boat-models.js';
import {ALIEN_CRYSTAL_COLORS} from './terrain-gen.js';
import {
  crystalClusterGeo,
  crystalMat,
  crystalShardGeo,
  crystalShardMat,
} from './terrain-geometry.js';
import {globalInstancer} from './terrain-chunks.js';
import {propPuffs} from './particles.js';
import {trafficEnabled} from './traffic.js';
import {buildCar, lightCar} from './road-traffic.js';
import {onTrack, trackAt, trackBarrierHit} from './track-logic.js';
import {
  ASSIST,
  assistTrackDrive,
  bumpRacer,
  makeLap,
  makeRace,
  stepLap,
  stepRace,
} from './racers-logic.js';
import {formatRaceTime} from './race-logic.js';
import {Achievements} from './achievements.js';
import {hooks} from './hooks.js';
import {t} from './i18n.js';
import {trackModel} from './track-models.js';

// The racers are out this near a track's middle, and drawn this near you
const RACE_NEAR = 4200;
const CAR_RANGE = 2600;
const SHADOWS_NEAR = 2200;
// Smoke off a sliding car's tyres: seen this near, and one puff each
const SMOKE_NEAR = 700;
const SMOKE_EVERY = 0.07;
const SMOKE = new THREE.Color(0xd8d6d2);
// and dust off all of a dirt track's, more as they slide or land
const DUST_NEAR = 1300;
const DUST_EVERY = 0.09;
const DUST = new THREE.Color(0xd6b88c);
const liveries = (...names) =>
  names.map((name) =>
    ChillFlightLogic.PLANE_LIVERIES.findIndex((l) => l.name === name)
  );
// Red against blue, on dirt yellow against green, and on glass
// burgundy against teal
const LIVERIES = {
  circuit: liveries('coral', 'cobalt'),
  rally: liveries('ochre', 'spruce'),
  alien: liveries('burgundy', 'teal'),
};

// --- WHAT SHINES (the alien track's) ---
// Its glowing lines, the crystals beside it and the small ones on the road,
// in the crystals' own materials: instanced, as those are, so they need no
// shader of their own
const LINE_DAY = new THREE.Color(0xc9a6e8);
const LINE_NIGHT = new THREE.Color(0xff6be0);
const HURRY_SIZE = 3.3;
const HURRY_BACK = 7; // Seconds till one's there again
const HURRY_REACH = 6.5; // How near across the road you take it
const HURRY_NEAR = 1500;
const CRYSTALS = ALIEN_CRYSTAL_COLORS.map((hex) => new THREE.Color(hex));
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _at = new THREE.Vector3();
const _spot = {};
const _color = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

function instanced(geo, mat, count, parent = scene) {
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.matrixAutoUpdate = false;
  mesh.visible = false;
  mesh.userData.rail = true;
  for (let i = 0; i < count; i++) {
    mesh.setMatrixAt(i, _m.identity());
    mesh.setColorAt(i, _color.set(0xffffff));
  }
  parent.add(mesh);
  return mesh;
}

function shineOf(track, glowGeo, crystals, hurry) {
  const lines = instanced(glowGeo, crystalShardMat, 1);
  const beside = instanced(crystalClusterGeo, crystalMat, crystals.length);
  crystals.forEach(({x, y, z, scale, k}, i) => {
    _q.setFromAxisAngle(UP, k * 2.4);
    _m.compose(_at.set(x, y, z), _q, _s.setScalar(scale));
    beside.setMatrixAt(i, _m);
    beside.setColorAt(i, CRYSTALS[(k * 3 + (k >> 2)) % CRYSTALS.length]);
  });
  beside.receiveShadow = true;
  const small = instanced(crystalShardGeo, crystalShardMat, hurry.length);
  const spots = hurry.map(({f, across}, i) => {
    const {x, y, z} = trackAt(track, f, across, _spot);
    small.setColorAt(i, CRYSTALS[Math.floor(i / 3) % CRYSTALS.length]);
    return {f, across, x, y: y + 5, z, gone: 0};
  });
  place(small, spots, 0);
  return {
    meshes: [lines, beside, small],
    lines,
    small,
    spots,
    turn: 0,
    was: null,
  };
}

function place(small, spots, turn) {
  spots.forEach(({x, y, z, gone}, i) => {
    _q.setFromAxisAngle(UP, turn + i);
    // (growing back)
    const size = HURRY_SIZE * (gone > 0 ? Math.max(0.001, 1 - gone * 2) : 1);
    _m.compose(_at.set(x, y, z), _q, _s.setScalar(size));
    small.setMatrixAt(i, _m);
  });
  small.instanceMatrix.needsUpdate = true;
}

// Turns the small ones, and takes one as you drive through it
function stepShine({shine, track}, me, far, delta) {
  shine.lines.setColorAt(
    0,
    _color.copy(LINE_NIGHT).lerp(LINE_DAY, state.dayFactor)
  );
  shine.lines.instanceColor.needsUpdate = true;
  const {spots, was} = shine;
  shine.was = me ? me.f : null;
  if (far > HURRY_NEAR) return;
  shine.turn += delta * 1.6;
  for (const spot of spots) {
    if (spot.gone > 0) {
      spot.gone -= delta;
      continue;
    }
    if (
      !me ||
      was === null ||
      Math.abs(me.across - spot.across) > HURRY_REACH
    ) {
      continue;
    }
    // (passed since the last frame, or about at it)
    let ahead = spot.f - was;
    if (ahead > track.n / 2) ahead -= track.n;
    let gone = me.f - was;
    if (gone < -track.n / 2) gone += track.n;
    if (ahead < -0.4 || ahead > Math.max(gone, 0) + 0.4 || gone > 9) continue;
    if (planeGroup.position.y > spot.y + 5) continue;
    spot.gone = HURRY_BACK;
    hurryBuggy();
    playShatter(0.5);
    uiImpactHaptic('LIGHT');
    const {x, y, z} = spot;
    propPuffs(x, y, z, 3, 2, CRYSTALS[spots.indexOf(spot) % 5], 6, 4, 8);
  }
  place(shine.small, spots, shine.turn);
}

const circuits = [];
if (ChillFlightLogic.SHOW_OBJECTS !== false) {
  for (const track of ChillFlightLogic.raceTracks()) {
    const race = makeRace(track, Math.floor(track.n * 0.03));
    const {geometry, solid, barriers, glow, crystals, hurry} = trackModel(
      track,
      race.line
    );
    const add = (geo, parent) => {
      const mesh = new THREE.Mesh(geo, boatMat);
      mesh.matrixAutoUpdate = false;
      mesh.visible = false;
      // (warmed up with the railway's: train.js)
      mesh.userData.rail = true;
      parent.add(mesh);
      return mesh;
    };
    const mesh = add(geometry, scene);
    mesh.name = 'race-track';
    mesh.receiveShadow = true;
    const shadow = add(geometry, globalInstancer.shadowGroup);
    shadow.castShadow = true;
    const circuit = {
      track,
      race,
      mesh,
      shadow,
      solid,
      barriers,
      lap: makeLap(),
    };
    if (glow) circuit.shine = shineOf(track, glow, crystals, hurry);
    circuits.push(circuit);
  }
}

let racers = null; // {circuit, groups, smoke}
function putAway() {
  if (racers) for (const g of racers.groups) g.visible = false;
  racers = null;
}
// The two cars, built once for each kind of track
const pairs = {};
function setOut(circuit) {
  const {kind} = circuit.track;
  pairs[kind] ??= LIVERIES[kind].map((livery) => buildCar({livery, own: true}));
  racers = {circuit, groups: pairs[kind], smoke: [0, 0]};
}

const _camPos = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _last = new THREE.Vector3();
const _me = {f: 0, across: 0, speed: 0};
let hasLast = false;

// You on the track, for the racers to steer round, or null
function playerOn(track, delta) {
  if (state.isFreeCamera || activePlaneType !== 'buggy') {
    hasLast = false;
    return null;
  }
  const p = planeGroup.position;
  const moved = hasLast && delta > 0 ? _last.distanceTo(p) / delta : 0;
  _last.copy(p);
  hasLast = true;
  const on = onTrack(track, p.x, p.z, track.half + 30);
  // (off a hump it's still on it)
  if (
    !on ||
    p.y < on.y - 12 ||
    p.y > on.y + (track.kind === 'circuit' ? 12 : 40)
  )
    return null;
  _me.f = on.f;
  _me.across = on.across;
  _me.speed = moved > 500 ? 0 : moved;
  return _me;
}

// Your best lap of each track on this day's world: {seed, laps: [seconds]}
const BEST_KEY = 'chill_flight_laps';
const seed = ChillFlightLogic.WORLD_SEED;
let best = null;
function bestLaps() {
  if (best) return best;
  try {
    best = JSON.parse(localStorage.getItem(BEST_KEY));
  } catch {
    // (nothing kept, or storage unavailable)
  }
  if (best?.seed !== seed || !Array.isArray(best.laps)) best = {seed, laps: []};
  return best;
}

// A lap done: its time, with nothing on screen till then
function lapDone(k, took) {
  if (hooks.inGameMode?.()) return;
  const {laps} = bestLaps();
  const old = laps[k];
  const beaten = !old || old > took;
  if (beaten) {
    laps[k] = took;
    try {
      localStorage.setItem(BEST_KEY, JSON.stringify(best));
    } catch {
      // (it lasts this visit)
    }
  }
  const time = formatRaceTime(took * 1000);
  const note = !beaten
    ? t('Best {value}', {value: formatRaceTime(old * 1000)})
    : old
      ? t('New best')
      : '';
  Achievements.toast({
    emoji: '🏁',
    label: t('LAP TIME'),
    title: note ? `${time} · ${note}` : time,
  });
}

/** Called once per frame while flying (not while paused). */
export function updateRaceTracks(delta) {
  if (!circuits.length) return;
  const eye = getCameraWorldPosition(_camPos);
  const reach = terrainUniforms.uRenderRadius.value + 300;
  let near = null;
  let nearFar = 0;
  for (const c of circuits) {
    const {track} = c;
    const dx = Math.max(track.minX - eye.x, 0, eye.x - track.maxX);
    const dz = Math.max(track.minZ - eye.z, 0, eye.z - track.maxZ);
    const far = Math.hypot(dx, dz);
    c.mesh.visible = state._enableObjects && far < reach;
    c.shadow.visible = c.mesh.visible && far < SHADOWS_NEAR;
    for (const m of c.shine?.meshes ?? []) m.visible = c.mesh.visible;
    if (far < RACE_NEAR) {
      near = c;
      nearFar = far;
    }
  }
  if (!near) {
    putAway();
    return;
  }
  const {race} = near;
  const me = playerOn(near.track, delta);
  const took = stepLap(near.lap, near.track, me, delta);
  if (took) lapDone(near.track.region, took);
  if (near.shine) stepShine(near, me, nearFar, delta);
  if (!trafficEnabled() || !state._enableObjects) {
    putAway();
    return;
  }
  if (racers?.circuit !== near) {
    putAway();
    setOut(near);
  }
  const beside = me && Math.abs(me.across) < near.track.half + 3 ? me : null;
  stepRace(race, Math.min(delta, 0.1), beside);
  const night = 1 - THREE.MathUtils.smoothstep(state.dayFactor, 0.3, 0.8);
  race.cars.forEach((c, i) => {
    const g = racers.groups[i];
    const far = eye.distanceTo(_pos.set(c.x, c.y, c.z));
    g.visible = far < CAR_RANGE;
    if (!g.visible) return;
    g.position.copy(_pos);
    g.rotation.set(c.pitch, c.heading, c.roll);
    lightCar(g, delta, {
      speed: c.speed,
      steer: c.steer,
      braking: c.brake,
      night,
    });
    const bx = Math.sin(c.heading) * 5;
    const bz = Math.cos(c.heading) * 5;
    if (near.track.dirt) {
      if (far > DUST_NEAR || c.speed < 30) return;
      if (c.landed > 6) {
        propPuffs(c.x, c.y + 0.5, c.z, 5, 1, DUST, 5, 9, 5);
      }
      racers.smoke[i] += delta;
      if (racers.smoke[i] < DUST_EVERY || c.up > 0.5) return;
      racers.smoke[i] = 0;
      const more = Math.abs(c.slide) > 0.2;
      propPuffs(
        c.x + bx,
        c.y + 0.6,
        c.z + bz,
        2.4,
        1,
        DUST,
        1,
        more ? 12 : 8,
        5
      );
      return;
    }
    if (Math.abs(c.slide) < 0.12 || far > SMOKE_NEAR) return;
    racers.smoke[i] += delta;
    if (racers.smoke[i] < SMOKE_EVERY) return;
    racers.smoke[i] = 0;
    // Off the back tyres
    propPuffs(c.x + bx, c.y + 0.4, c.z + bz, 2.4, 0.8, SMOKE, 1, 5, 2);
  });
}

/** Calls fn(car) for each racer out now, for bumps (bumps.js). */
export function forEachRacer(fn) {
  if (racers) for (const c of racers.circuit.race.cars) fn(c);
}
export function shoveRacer(car, push, keep) {
  if (racers) bumpRacer(racers.circuit.race, car, push, keep);
}

/** Calls fn(key, x, y, z, radius) for what's solid beside a track near
 *  (x, z), for bumps. */
export function forEachTrackPart(x, z, fn) {
  const buggy = activePlaneType === 'buggy';
  circuits.forEach(({mesh, solid}, k) => {
    if (!mesh.visible) return;
    solid.forEach((s, i) => {
      // Barricades, grandstands and posts collide as solid walls in buggy.js
      // rather than ghosted soft bumps (planes still bump off `solid`)
      if (buggy && s.barrier) return;
      if (Math.abs(s.x - x) > 90 || Math.abs(s.z - z) > 90) return;
      fn(`track~${k}~${i}`, s.x, s.y, s.z, s.radius);
    });
  });
}

// Solid track barricades, stands and posts for the buggy (buggy.js)
hooks.trackBarrier = (x, z, y, fx, fz, out) => {
  if (!circuits.length || !state._enableObjects) return false;
  for (const c of circuits) {
    const {track, barriers} = c;
    if (!barriers?.length) continue;
    const pad = track.half + 90;
    if (
      x < track.minX - pad ||
      x > track.maxX + pad ||
      z < track.minZ - pad ||
      z > track.maxZ + pad
    ) {
      continue;
    }
    if (trackBarrierHit(barriers, x, z, y, fx, fz, out)) return true;
  }
  return false;
};

// Racing help for the player's buggy while driving on a track (buggy.js)
hooks.trackAssist = (car, input, out) => {
  out.active = false;
  out.steerIn = input.steerIn;
  out.joyY = input.joyY;
  out.cruise = input.cruise;
  out.brakeAccel = 0;
  out.brakeLight = 0;
  if (!circuits.length || !state._enableObjects) return out;
  for (const c of circuits) {
    const {track} = c;
    const pad = track.half + ASSIST.REACH;
    if (
      car.x < track.minX - pad ||
      car.x > track.maxX + pad ||
      car.z < track.minZ - pad ||
      car.z > track.maxZ + pad
    ) {
      continue;
    }
    assistTrackDrive(track, car, input, out);
    if (out.active) return out;
  }
  return out;
};
