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
import {boatMat} from './boat-models.js';
import {globalInstancer} from './terrain-chunks.js';
import {propPuffs} from './particles.js';
import {trafficEnabled} from './traffic.js';
import {buildCar, lightCar} from './road-traffic.js';
import {onTrack} from './track-logic.js';
import {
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
// Red against blue, and on dirt yellow against green
const LIVERIES = {
  tarmac: liveries('coral', 'cobalt'),
  dirt: liveries('ochre', 'spruce'),
};

const circuits = [];
if (ChillFlightLogic.SHOW_OBJECTS !== false) {
  for (const track of ChillFlightLogic.raceTracks()) {
    const race = makeRace(track, Math.floor(track.n * 0.03));
    const {geometry, solid} = trackModel(track, race.line);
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
    circuits.push({track, race, mesh, shadow, solid, lap: makeLap()});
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
  const kind = circuit.track.dirt ? 'dirt' : 'tarmac';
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
  if (!on || p.y < on.y - 12 || p.y > on.y + (track.dirt ? 40 : 12))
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
  for (const c of circuits) {
    const {track} = c;
    const dx = Math.max(track.minX - eye.x, 0, eye.x - track.maxX);
    const dz = Math.max(track.minZ - eye.z, 0, eye.z - track.maxZ);
    const far = Math.hypot(dx, dz);
    c.mesh.visible = state._enableObjects && far < reach;
    c.shadow.visible = c.mesh.visible && far < SHADOWS_NEAR;
    if (far < RACE_NEAR) near = c;
  }
  if (!near) {
    putAway();
    return;
  }
  const {race} = near;
  const me = playerOn(near.track, delta);
  const took = stepLap(near.lap, near.track, me, delta);
  if (took) lapDone(near.track.region, took);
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
    g.rotation.set(c.pitch, c.heading, 0);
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
  circuits.forEach(({mesh, solid}, k) => {
    if (!mesh.visible) return;
    solid.forEach((s, i) => {
      if (Math.abs(s.x - x) > 90 || Math.abs(s.z - z) > 90) return;
      fn(`track~${k}~${i}`, s.x, s.y, s.z, s.radius);
    });
  });
}
