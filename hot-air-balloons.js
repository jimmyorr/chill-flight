// --- HOT AIR BALLOONS ---
// Now and then a flight of hot air balloons drifts by on the wind, most of
// all round sunrise and sunset (hot-air-logic.js has the flight maths,
// hot-air-model.js the look). Their burners roar now and then to hold their
// height over the land, and light the cloth from inside after dark. Fly
// close and one lights its burner in greeting while a passenger waves; the
// wash of a plane going by sets it swinging, and flying into the cloth
// bounces you off (bumps.js). They're scenery, so each screen has its own.
// Zen keeps them; ?traffic=0 hides them, unless ?hotair=1 asks for some.
// You can ride in one (balloon-ride.js).
// (The balloons of the balloon battle are in balloons.js.)
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {state} from './state.js';
import {scene} from './scene.js';
import {hooks} from './hooks.js';
import {WATER_LEVEL, terrainUniforms} from './constants.js';
import {simplex} from './noise.js';
import {WIND_DIR_X, WIND_DIR_Z} from './terrain-gen.js';
import {getElevation} from './terrain-geometry.js';
import {camera, getCameraWorldPosition} from './sky.js';
import {planeGroup} from './airplane.js';
import {precipitation} from './weather-manager.js';
import {playBurner} from './sfx-events.js';
import {nightKind} from './night-calendar.js';
import {nightClockState} from './fireworks-logic.js';
import {
  HOT_AIR,
  driftsBy,
  findField,
  flightSize,
  goodField,
  hourKind,
  isBalloonGone,
  lightBurner,
  nextWait,
  rock,
  stragglers,
  spawnFlight,
  stepBalloon,
} from './hot-air-logic.js';
import {
  CLOTH_ONLY,
  HOT_AIR_PATTERNS,
  createHotAirMesh,
  hotAirUniforms,
  setHotAirBalloon,
  showHotAirBalloons,
} from './hot-air-model.js';

// (?ride=balloon starts in one, so there has to be one, wherever that is)
const RIDING =
  new URLSearchParams(window.location.search).get('ride') === 'balloon';
const FORCED = ChillFlightLogic.HOT_AIR_PARAM === true || RIDING;
const enabled =
  FORCED ||
  (ChillFlightLogic.HOT_AIR_PARAM ?? ChillFlightLogic.TRAFFIC_PARAM !== false);
/** Whether there are any balloons at all this time. */
export const HOT_AIR_ON = enabled;
// Seconds a balloon takes to grow into view, far off in the haze
const GROW = 6;
// A jump further than this in a frame is a warp: look round afresh
const WARP = 1500;
// Nearer than this the crew greets you, the burner's heard, and a plane's
// wash rocks the balloon
const GREET = 330;
const HEAR = 700;
const WASH = 130;
// Tries again this soon after finding nowhere to set out from
const RETRY = 4;
// While you ride in one, the wind picks up (HOT_AIR.RIDE_WIND) over some
// seconds, and yours hardly turns
const RIDE_WIND_EASE = 5;
const RIDE_SPIN = 0.25;
// How far it rocks by itself then (rad)
const SWAY = 0.011;
// The burner lit by hand: for how long (s), how much higher that takes you,
// and at most. It settles back to its own height over a minute or two
const BURN = {SECONDS: 3, UP: 90, MOST: 420, SETTLE: 90};

const wind = {x: WIND_DIR_X, z: WIND_DIR_Z};
{
  const len = Math.hypot(wind.x, wind.z) || 1;
  wind.x /= len;
  wind.z /= len;
}
// ?hotair=1 shows the same balloons each time, for screenshots
const rng = FORCED ? ChillFlightLogic.mulberry32(20261225) : Math.random;

const mesh = createHotAirMesh(HOT_AIR.MAX);
mesh.boundingSphere = new THREE.Sphere();

// (left out altogether when off: the loading screen compiles hidden things too)
if (enabled) scene.add(mesh);

const balloons = [];
// The one you're in, if any, the height it held before, and where it is
let mine = null;
let mineCruise = 0;
let blow = 1;
let rideTime = 0;
const minePlace = new THREE.Matrix4();
const _wind = {x: 0, z: 0};
// How far ahead the next flight is to be there already, if it is ([least,
// most]): now and then at the start, never after a warp
let first = FORCED
  ? HOT_AIR.FIRST
  : rng() < HOT_AIR.CLOSE_START
    ? HOT_AIR.START
    : null;
let wait = first ? 0 : nextWait(rng, 'day');
const last = new THREE.Vector3();
// Balloons nearer than this will do for a ride from the Activities screen,
// and otherwise some come here if they can't fly where you are
const BRING = 1500;
const HEARTLAND = {x: 0, y: 445, z: 0};
const _near = {};
let hasLast = false;
const velocity = new THREE.Vector3();
const _look = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _box = new THREE.Box3();

const ground = (x, z) => Math.max(WATER_LEVEL, getElevation(x, z));
const field = (x, z) =>
  goodField(x, z, getElevation, WATER_LEVEL) &&
  ChillFlightLogic.alienAt(x, z, simplex) < 0.05 &&
  // (nor where there'll be fireworks or lanterns tonight, or something else
  // to do, unless they're asked for)
  (FORCED || first === HOT_AIR.FIRST || outOfTheWay(x, z));
function outOfTheWay(x, z) {
  if (hooks.nearNightEvent?.(x, z)) return false;
  const reach = HOT_AIR.KEEP_OFF;
  if (ChillFlightLogic.thingsToDo(x, z, reach) < reach) return false;
  return !ChillFlightLogic.golfCourse().some((hole) =>
    driftsBy(x, z, wind, hole, reach + hole.length)
  );
}

// By night they fly only when it's their turn, not the fireworks' or the
// lanterns' (night-calendar.js)
function inTurn(kind) {
  if (kind !== 'night') return true;
  const {nightIndex} = nightClockState(state.worldClockNow || Date.now());
  return nightKind(nightIndex) === 'balloons';
}

// (`least`: at least so many; `heading`: which way from there, else the way
// you look; `anywhere`: wherever that is, if there's no good field)
function setOut(at, {least = 0, heading = null, anywhere = RIDING} = {}) {
  const kind = hourKind(state.sunY);
  if (state.isFreeCamera) camera.getWorldDirection(_look);
  else _look.set(0, 0, -1).applyQuaternion(planeGroup.quaternion);
  if (heading !== null) _look.set(Math.sin(heading), 0, Math.cos(heading));
  const from = {x: at.x, z: at.z, vx: velocity.x, vz: velocity.z};
  const how = {first, heading: _look};
  const site =
    findField(rng, from, wind, field, how) ??
    (anywhere && first ? findField(rng, from, wind, () => true, how) : null);
  // (one there at the start is full size: later ones grow from the haze)
  const close = first;
  first = null;
  if (!site) {
    wait = RETRY;
    return;
  }
  const count = Math.min(
    HOT_AIR.MAX - balloons.length,
    FORCED ? HOT_AIR.GOLDEN[1] : Math.max(least, flightSize(rng, kind))
  );
  const height = at.y - ground(at.x, at.z);
  const flight = spawnFlight(
    rng,
    site.x,
    site.z,
    count,
    ground,
    height,
    HOT_AIR_PATTERNS
  );
  // The first are there already as you take off
  if (close) for (const b of flight) b.age = GROW;
  balloons.push(...flight);
  wait = nextWait(rng, kind);
}

/** Each balloon in reach of (x, z), for bumps (bumps.js): fn(balloon). */
export function forEachHotAirBalloon(x, z, fn) {
  for (const b of balloons) {
    if (Math.abs(b.x - x) < 300 && Math.abs(b.z - z) < 300) fn(b);
  }
}

/** Shoves a balloon along `push` (units/s), and sets it swinging. */
export function shoveHotAirBalloon(b, push, speed) {
  b.push = {
    x: push.x * speed,
    y: push.y * speed * 0.5,
    z: push.z * speed,
  };
  rock(b, push.x * 0.35, push.z * 0.35);
}

/** The nearest balloon to `at` you could get into: puts {balloon, far} in
 *  `out` (balloon null if there's none). */
export function nearestBalloon(at, out) {
  out.balloon = null;
  out.far = Infinity;
  for (const b of balloons) {
    if (b.age < GROW) continue;
    const far = Math.hypot(b.x - at.x, b.y - at.y, b.z - at.z);
    if (far < out.far) {
      out.far = far;
      out.balloon = b;
    }
  }
  return out;
}

/** A flight close by, whatever the hour, if there's none: for a ride from the
 *  Activities screen. Over the heartland if there's no good field here. */
export function bringBalloons() {
  const at = planeGroup.position;
  if (!enabled || nearestBalloon(at, _near).far < BRING) return;
  balloons.length = 0;
  for (const from of [at, HEARTLAND]) {
    for (let k = 0; k < 8 && !balloons.length; k++) {
      first = HOT_AIR.FIRST;
      const anywhere = from === HEARTLAND && k === 7;
      setOut(from, {least: 5, heading: (k * Math.PI) / 4, anywhere});
    }
  }
}

const _mineAt = new THREE.Vector3();

/** You get into balloon `b`, or out of yours (null). */
export function boardBalloon(b) {
  if (mine) mine.cruise = mineCruise;
  mine = b;
  if (b) {
    mineCruise = b.cruise;
    _e.set(b.leanX || 0, b.heading || 0, b.leanZ || 0, 'XZY');
    minePlace.compose(
      _mineAt.set(b.x, b.y, b.z),
      _q.setFromEuler(_e),
      _s.setScalar(1)
    );
    last.copy(_mineAt);
    hasLast = true;
  }
}

/** The balloon you're in, or null, and its matrix. */
export const balloonAboard = () => mine;
export const balloonPlace = () => minePlace;

/** fn(balloon) for each but the one you're in. */
export function otherBalloons(fn) {
  for (const b of balloons) if (b !== mine) fn(b);
}

/** Lights the burner over you, to go up a little. */
export function burnAboard() {
  if (!mine) return;
  const height = Math.max(mine.cruise, mine.y - mine.ground);
  mine.cruise = Math.min(height + BURN.UP, mineCruise + BURN.MOST);
  if (mine.burning < 1) playBurner(0.8);
  mine.burning = Math.max(mine.burning, BURN.SECONDS);
}

/** How many are flying now. */
export function hotAirCount() {
  return balloons.length;
}

/** Called once per frame while flying (not while paused). */
export function updateHotAirBalloons(delta) {
  if (!enabled || state.isPaused || delta <= 0) return;
  const at = mine
    ? _mineAt.set(mine.x, mine.y, mine.z)
    : state.isFreeCamera
      ? getCameraWorldPosition()
      : planeGroup.position;
  if (hasLast) {
    velocity.subVectors(at, last).divideScalar(delta);
    if (at.distanceToSquared(last) > WARP * WARP) {
      // Somewhere else altogether: leave these behind, unless they're here too
      velocity.set(0, 0, 0);
      if (!mine && !balloons.some((b) => !isFar(b, at))) {
        balloons.length = 0;
        first = FORCED ? HOT_AIR.FIRST : null;
        wait = FORCED ? 0 : nextWait(rng, hourKind(state.sunY));
      }
    }
  }
  last.copy(at);
  hasLast = true;

  for (let i = balloons.length - 1; i >= 0; i--) {
    if (balloons[i] !== mine && isBalloonGone(balloons[i], at.x, at.z)) {
      balloons.splice(i, 1);
    }
  }
  const kind = hourKind(state.sunY);
  if (balloons.length <= stragglers(kind)) {
    if (kind === 'golden') wait = Math.min(wait, HOT_AIR.WAIT_GOLDEN[1]);
    wait -= delta;
    // Not in rain, snow or a storm, nor in the middle of a game
    const calm =
      FORCED ||
      (inTurn(kind) &&
        precipitation.rain < 0.05 &&
        precipitation.snow < 0.05 &&
        terrainUniforms.uStormSky.value < 0.3 &&
        !hooks.inGameMode?.());
    if (wait <= 0 && calm) setOut(at);
  }

  const u = hotAirUniforms;
  u.uHotAirTime.value = (u.uHotAirTime.value + delta) % 3600;
  u.uHotAirNight.value =
    1 - THREE.MathUtils.smoothstep(state.sunY, -0.12, 0.12);
  u.uHotAirSun.value =
    THREE.MathUtils.smoothstep(state.sunY, -0.04, 0.08) *
    (1 - terrainUniforms.uStormSky.value);

  const ease = 1 - Math.exp(-delta / RIDE_WIND_EASE);
  blow += ((mine ? HOT_AIR.RIDE_WIND : 1) - blow) * ease;
  _wind.x = wind.x * blow;
  _wind.z = wind.z * blow;
  if (mine) {
    rideTime += delta;
    mine.cruise += (mineCruise - mine.cruise) * (delta / BURN.SETTLE);
  }

  _box.makeEmpty();
  const speed = velocity.length();
  balloons.forEach((b, i) => {
    const lit = stepBalloon(b, delta, _wind, ground, rng);
    if (b === mine) b.heading -= b.spin * delta * (1 - RIDE_SPIN);
    const d = _p.set(b.x, b.y, b.z).distanceTo(at);
    if (b === mine) {
      if (lit) playBurner(0.8);
    } else if (!state.isFreeCamera || mine) {
      if (d < GREET && !b.greeted) {
        b.greeted = true;
        b.waving = 9;
        lightBurner(b, 2.2);
        playBurner(1 - d / HEAR);
      } else if (lit && d < HEAR) {
        playBurner(1 - d / HEAR);
      }
      if (d > GREET * 3) b.greeted = false;
      if (d < WASH && d > 0.01 && speed > 60) {
        const push = ((1 - d / WASH) * delta * speed) / 260;
        rock(b, ((b.x - at.x) / d) * push, ((b.z - at.z) / d) * push);
      }
    }
    b.waving = Math.max(0, (b.waving || 0) - delta);

    const size = THREE.MathUtils.smoothstep(b.age, 0, GROW);
    _e.set(b.leanX, b.heading, b.leanZ, 'XZY');
    if (b === mine) {
      _e.x += SWAY * Math.sin(rideTime * 0.9);
      _e.z += SWAY * Math.sin(rideTime * 0.67 + 1);
    }
    _m.compose(_p, _q.setFromEuler(_e), _s.setScalar(Math.max(1e-4, size)));
    if (b === mine) minePlace.copy(_m);
    setHotAirBalloon(mesh, i, _m, {
      paint: b.paint,
      pattern: b.pattern,
      flame: b.flame,
      wave: b === mine ? CLOTH_ONLY : Math.min(1, b.waving * 2),
      phase: b.phase,
    });
    _box.expandByPoint(_p);
  });
  // One draw call for them all, and none while they're out of view
  if (balloons.length) {
    _box.getBoundingSphere(mesh.boundingSphere);
    mesh.boundingSphere.radius += 60;
  }
  showHotAirBalloons(mesh, balloons.length);
}

function isFar(b, at) {
  return Math.hypot(b.x - at.x, b.z - at.z) > 4000;
}

// For the loading screen's warm-up (hooks.warmUps): one by the plane, too
// small to see, so the shader compiles then and not as the first drift in
if (enabled) {
  hooks.warmUps.push(async (at) => {
    _m.makeScale(1e-4, 1e-4, 1e-4).setPosition(at);
    setHotAirBalloon(mesh, 0, _m, {
      paint: 0,
      pattern: 0,
      flame: 0,
      wave: 0,
      phase: 0,
    });
    showHotAirBalloons(mesh, 1);
    mesh.frustumCulled = false;
    return () => {
      mesh.frustumCulled = true;
      showHotAirBalloons(mesh, 0);
    };
  });
}
