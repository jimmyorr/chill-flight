// --- BUGGY DRIVING ---
// The buggy takes the place of the flight model and flight physics
// (game-loop.js) while it's the active vehicle. Arcade handling: the engine
// pulls hard and tails off toward top speed, the steering is responsive on
// highway curves and opens out at speed, tyres grip firmly in ordinary
// turns, and suspension is critically damped for a smooth, stable ride over
// rolling hills. Holding a hard turn at speed leans in and drifts. Driving
// up inclines or over crests at high speed reliably catches air in a natural
// ballistic flight, and the stick turns it in the air to line up a landing. It drives on the ground as drawn
// (sampleGround), the highway deck and bridges (sampleRoad with 3D elevation awareness),
// and over water it turns into a hovercraft, wheels folded flat, and carries
// on at speed.
//
// Controls: one-handed joystick control. The throttle slider sets target cruise
// speed. The virtual joystick steers left/right. Pushing up temporarily boosts
// up to top speed. Pulling down smoothly brakes to a stop, and continuing to
// hold down shifts into reverse. Releasing the stick smoothly resumes cruising
// forward at the set speed.
//
// Double-tap moves, like the planes': double-tap up to hop (hold on to float
// higher and steer in the air), double-tap left or right and hold to power
// slide, double-tap down and hold to brake hard. On touch, double-tap the
// screen's top, left, right or bottom third, as for the planes.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {getElevation, sampleGround, waterUniforms} from './terrain-geometry.js';
import {
  breakwaterTop,
  rampBlocks,
  rampDeck,
  rampEntered,
  rampTop,
  sampleRoad,
} from './terrain-chunks.js';
import {RAMP} from './ramp-logic.js';
import {planeGroup} from './airplane.js';
import {
  BUGGY_AXLES,
  BUGGY_WHEEL_RADIUS,
  BUGGY_WHEELBASE,
  setBuggyHoverFold,
  setBuggyWheelOffsets,
} from './buggy-model.js';
import {
  BASE_FLIGHT_SPEED,
  MOUNTAIN_LEVEL,
  PLANE_HANDLING,
  WATER_LEVEL,
  roadSnowUniforms,
  waterSwell,
} from './constants.js';
import {state} from './state.js';
import {doubleTap, inputManager, keys} from './game-input-bindings.js';
import {noteMove} from './tap-moves.js';
import {unscaleThumbstickForBuggy} from './vr-controls-logic.js';
import {setOnWheels} from './flight-physics.js';
import {simplex} from './noise.js';
import {hooks} from './hooks.js';
import {archBlocks, archTop} from './arches-logic.js';
import {arches} from './arches.js';
import {Achievements} from './achievements.js';
import {
  STUCK,
  nearestRoadSpot,
  newStuckWatch,
  stepStuck,
} from './rescue-logic.js';
import {t} from './i18n.js';

// Speeds in units per second, which read as knots; accelerations in units
// per second squared
const KTS_PER_MULT = BASE_FLIGHT_SPEED * 60;
const TOP_SPEED = PLANE_HANDLING.buggy.topKts;
// The engine, brakes, drag, steering limits, hovering and vertical air
// physics live in ChillFlightLogic (BUGGY_DRIVE, BUGGY_HOVER, BUGGY_AIR,
// buggyDriveAccel, buggyDrag, buggySteerLimit, stepBuggyHoverFold,
// stepBuggyVertical)
const {MAX_STEER} = ChillFlightLogic.BUGGY_DRIVE;
const {GRAVITY} = ChillFlightLogic.BUGGY_AIR;
// Ground steeper than this (rise per unit) is a wall it bumps against.
// Gentler banks it can try to climb, slowed by gravity along the slope, and
// rolls back down if it runs out of speed.
const WALL_SLOPE = Math.tan((60 * Math.PI) / 180);
// It stays parked on slopes gentler than this pull (units/s²)
const PARK_HOLD = 9;
// Roads: a deck up to this far above the wheels is a kerb it smoothly mounts
// (allowing the buggy to easily climb back onto the highway from off-road);
// a higher deck is a bridge it drives under
const ROAD_STEP_UP = 12;
// How far the buggy's origin sits below the water's surface as it hovers
const {FLOAT_DEPTH} = ChillFlightLogic.BUGGY_HOVER;
// A jump of more than this between frames is a teleport (units)
const TELEPORT_DISTANCE = 300;
// Flying into ground that rises more than this above it (a bank or a
// hillside ahead), it bounces off rather than climbing straight up it
const AIR_WALL_STEP = 4;
// How tall it is, for driving under an arch's span (units)
const ARCH_HEADROOM = 7;
// Switched to in the air higher than this above the ground, it falls
const DROP_HEIGHT = 2;
// The fastest it can be falling as it's dropped (units/s), as in the air
const MAX_FALL_SPEED = 400;

// The springs: critically damped body bounce on its wheels (c = 2*sqrt(k))
// to eliminate irritating oscillations and pogo-stick bouncing
const SPRING = 80;
const DAMPING = 18;
const SQUAT_PER_ACCEL = 0.0025;
const LEAN_PER_ACCEL = 0.0024;
const HOVER_BANK_PER_ACCEL = 0.002;
const MAX_LEAN = 0.1;
const LEAN_EASE_SECONDS = 0.18;
// Buoyant cushioned splashdown spring on water touchdown
const WATER_DIP_SPRING = 28;
const WATER_DIP_DAMP = 9.5;
const WATER_DIP_MAX_DT = 1 / 120;
// Re-sample slow biome factors every 8 units of horizontal travel
const BIOME_CACHE_DIST_SQ = 64;
// How quickly the chassis tilts to the slope under it
const TILT_EASE_SECONDS = 0.12;
const AIR_TILT_EASE_SECONDS = 0.4;

const _surface = {
  height: 0,
  slopeX: 0,
  slopeZ: 0,
  kind: 'ground',
  roadDirt: false,
  roadLoose: false,
  // On a jump ramp's deck (ramp-logic.js)
  onRamp: false,
  // On a raised bridge, its railings: which side of the centre line it's
  // on and the way across the road (sampleRoadSegment), and the road's
  // half-width
  rails: false,
  across: 0,
  normalX: 0,
  normalZ: 0,
  halfWidth: 0,
  // The slope it's driving up for throwing it into the air (restOnWheels):
  // the tyres' slope, but the road's own while the tyres straddle a road's
  // edge or ride over a bank overlapping the deck, whose step isn't a ramp
  rampX: 0,
  rampZ: 0,
  onBank: false,
};
const _road = {
  height: 0,
  slopeX: 0,
  slopeZ: 0,
  rails: false,
  across: 0,
  normalX: 0,
  normalZ: 0,
  halfWidth: 0,
  dirt: false,
};
const _ground = {height: 0, slopeX: 0, slopeZ: 0};
const _swell = {height: 0, slopeX: 0, slopeZ: 0, calm: 1};
const _railCar = {x: 0, z: 0, y: 0, velX: 0, velZ: 0};
const _wheelHeights = [0, 0, 0, 0];
const _contact = {height: 0, along: 0, across: 0, touch: 0};
const _biomeCache = {
  x: Infinity,
  z: Infinity,
  snow: 0,
  desert: 0,
  swamp: 0,
  saltPan: 0,
  ice: 0,
  nearAirport: false,
};
const _tractionInput = {
  kind: 'ground',
  surface: null,
  roadDirt: false,
  roadLoose: false,
  pavedAirport: false,
  snow: 0,
  desert: 0,
  swamp: 0,
  saltPan: 0,
  beach: 0,
  ice: 0,
  roadWet: 0,
  roadSnow: 0,
  hoverFold: 0,
};
const _traction = {
  surface: 'dirt',
  wetness: 0,
  roadSnow: 0,
  gripRate: 18,
  maxGrip: 125,
  alphaPeak: 0.18,
  driftAngle: 0.5,
  rollDrag: 4.0,
  accel: 0.95,
  brake: 0.88,
  scrub: 0.58,
};
const _vertRes = {y: 0, velY: 0, airborne: false, impact: 0, rampTime: 0};
const _vertParams = {
  y: 0,
  velY: 0,
  airborne: false,
  surfaceHeight: 0,
  groundVelY: 0,
  onWater: false,
  onRoad: false,
  hop: false,
  float: false,
  rampTime: 0,
  dt: 0,
};
const _hopParams = {tapped: false, airborne: false, hopping: false, dt: 0};
const _driveParams = {
  forward: 0,
  joyY: 0,
  cruise: 0,
  top: 0,
  drag: 0,
  hardBrake: false,
  accelScale: 1,
  brakeScale: 1,
};
const _handlingParams = {
  forward: 0,
  side: 0,
  steerIn: 0,
  kind: 'ground',
  surface: null,
  traction: _traction,
  wetness: 0,
  roadSnow: 0,
  hoverFold: 0,
  driveAccel: 0,
  brake: 0,
  slide: false,
  hopHeld: false,
  airborne: false,
  wheelbase: BUGGY_WHEELBASE,
  topSpeed: TOP_SPEED,
  dt: 0,
};
const _blockCtx = {
  oldX: 0,
  oldZ: 0,
  oldHeight: 0,
  posY: 0,
  airborne: false,
  onWater: false,
  wasOnRoad: false,
  railed: false,
  inArch: false,
  across: 0,
  normalX: 0,
  normalZ: 0,
  halfWidth: 0,
  fx: 0,
  fz: -1,
};
const _trackHit = {x: 0, z: 0, pen: 0};
const _assistCar = {
  x: 0,
  y: 0,
  z: 0,
  velX: 0,
  velZ: 0,
  yaw: 0,
  yawRate: 0,
  forward: 0,
  airborne: false,
};
const _assistIn = {
  steerIn: 0,
  joyY: 0,
  cruise: 0,
  top: 0,
  hardBrake: false,
  mode: 'all',
};
const _assistOut = {
  active: false,
  steerIn: 0,
  joyY: 0,
  cruise: 0,
  brakeAccel: 0,
  brakeLight: 0,
};
const _glance = {
  velX: 0,
  velZ: 0,
  impact: 0,
  sinAngle: 0,
  tx: 0,
  tz: 0,
  tang: 0,
};
const _barrierNormal = {x: 0, z: 0};
const _suspParams = {
  dt: 0,
  airborne: false,
  onWater: false,
  wheelHeights: _wheelHeights,
  axles: BUGGY_AXLES,
  contact: _contact,
  throttleLoad: 0,
  cornerLoad: 0,
  bounce: 0,
};
const _lastPos = new THREE.Vector3();
const _heading = new THREE.Vector3();
let lastModel = null;
// Horizontal velocity (world x and z) and vertical speed
let velX = 0;
let velZ = 0;
let velY = 0;
let yaw = 0;
let yawRate = 0;
let steer = 0;
let visualSteer = 0;
let airborne = false;
// How long the ground has been climbing under it (stepBuggyVertical)
let rampTime = 0;
// The body on its springs, buoyant water splashdown dip, and the chassis's tilt
let bounce = 0;
let bounceVel = 0;
let waterDip = 0;
let waterDipVel = 0;
let squat = 0;
let lean = 0;
let tiltPitch = 0;
let tiltRoll = 0;
// Deterministic simulation clock (seconds) for subtle idle hover cushion pulse
let simTime = 0;
// The wheels folded flat for hovering: 0 down, 1 flat
let hoverFold = 0;
// The handling's own state (lean: leaning into a hard turn, 0 to 1), and
// how far it's sliding (radians)
const car = {
  velX: 0,
  velZ: 0,
  yaw: 0,
  yawRate: 0,
  steer: 0,
  lean: 0,
  slide: 0,
  catchTimer: 0,
  catchSign: 0,
};
let slip = 0;
// Hopping (double-tap up): in the air from a hop, the double-tap seen
// last frame (a hop fires once per double-tap), a tap waiting for the
// wheels to touch and how long they've been off the ground
// (ChillFlightLogic.stepBuggyHop), and how much longer holding up keeps it
// light on the way up (seconds)
let hopping = false;
let hopLatch = false;
const hopTimer = {buffer: 0, airTime: 0};
let hopFloatLeft = 0;
// How long it's been drifting (seconds), for Tokyo drift
let driftTime = 0;
// A slide held this long counts as learned for the Help hints (tap-moves.js)
const DRIFT_LEARNED_SECONDS = 2;

// Whether it's on a jump ramp's deck (or in the air off it, still over
// it): driven onto from its low front, its deck is then the ground under
// it all the way up, though the tyres may lag a little below it over a bump
let onRampDeck = false;

function isDoubleTapHeld(dir, shift) {
  return Boolean(doubleTap[dir] && keys[dir] && !shift);
}

function kickBounce(impact) {
  bounceVel -= impact;
}

function sampleBreakwaterAt(base, px, pz) {
  const top = breakwaterTop(px, pz);
  return top > base ? top : base;
}

function sampleRampDeckAt(px, pz, y) {
  return onRampDeck ? rampTop(px, pz) : rampDeck(px, pz, y);
}

function computeDeckSlope(a, c, deck) {
  if (a > -Infinity && c > -Infinity) return (c - a) / 2;
  if (c > -Infinity) return c - deck;
  if (a > -Infinity) return deck - a;
  return 0;
}

function isPavedAirportAt(x, z) {
  const airports = ChillFlightLogic.AIRPORTS;
  const halfLen = ChillFlightLogic.RUNWAY_LENGTH * 0.5;
  const halfW = ChillFlightLogic.RUNWAY_WIDTH * 0.5;
  for (let i = 0; i < airports.length; i++) {
    const a = airports[i];
    const dx = x - a.x;
    const dz = z - a.z;
    if (Math.abs(dx) > 1200 || Math.abs(dz) > 1200) continue;
    const c = Math.cos(a.angle);
    const sn = Math.sin(a.angle);
    const u = dx * c + dz * sn;
    const v = -dx * sn + dz * c;
    if (
      (Math.abs(u) <= halfLen && Math.abs(v) <= halfW) ||
      (Math.abs(u) <= 85 && v >= halfW && v <= halfW + 51)
    ) {
      return true;
    }
  }
  return false;
}

function refreshBiomeCache(x, z, height) {
  const dx = x - _biomeCache.x;
  const dz = z - _biomeCache.z;
  if (dx * dx + dz * dz <= BIOME_CACHE_DIST_SQ) return;
  _biomeCache.x = x;
  _biomeCache.z = z;
  const shift = ChillFlightLogic.snowNoiseShift(x, z, simplex);
  _biomeCache.snow = ChillFlightLogic.snowFactorAt(z, shift);
  const desert = ChillFlightLogic.desertLowlandAt(x, z, simplex);
  _biomeCache.desert = desert;
  _biomeCache.swamp = ChillFlightLogic.swampFactorAt(x, z, simplex);
  _biomeCache.saltPan =
    desert > 0.15 ? ChillFlightLogic.saltPanAt(x, z, simplex) : 0;
  _biomeCache.ice = ChillFlightLogic.iceFactorAt(
    x,
    z,
    height,
    simplex,
    WATER_LEVEL
  );
  _biomeCache.nearAirport = ChillFlightLogic.isOnAirport(x, z, 20);
}

function sampleSurfaceTraction(surface, x, z) {
  refreshBiomeCache(x, z, surface.height);
  const pavedAirport =
    surface.kind !== 'road' &&
    surface.kind !== 'water' &&
    _biomeCache.nearAirport &&
    isPavedAirportAt(x, z);
  const beach =
    surface.kind === 'ground' &&
    !pavedAirport &&
    _biomeCache.snow < 0.25 &&
    _biomeCache.swamp < 0.25 &&
    surface.height <= WATER_LEVEL + 10
      ? THREE.MathUtils.clamp((WATER_LEVEL + 10 - surface.height) / 10, 0, 1)
      : 0;
  _tractionInput.kind = surface.kind;
  _tractionInput.surface = null;
  _tractionInput.roadDirt = surface.roadDirt;
  _tractionInput.roadLoose = surface.roadLoose;
  _tractionInput.pavedAirport = pavedAirport;
  _tractionInput.snow = _biomeCache.snow;
  _tractionInput.desert = _biomeCache.desert;
  _tractionInput.swamp = _biomeCache.swamp;
  _tractionInput.saltPan = _biomeCache.saltPan;
  _tractionInput.beach = beach;
  _tractionInput.ice = _biomeCache.ice;
  _tractionInput.roadWet = roadSnowUniforms.uRoadWet.value;
  _tractionInput.roadSnow = roadSnowUniforms.uRoadSnow.value;
  _tractionInput.hoverFold = hoverFold;
  return ChillFlightLogic.sampleBuggyTraction(_tractionInput, _traction);
}

function resetBuggyTelemetry() {
  const tel = state.buggyTelemetry;
  tel.surface = 'tarmac';
  tel.wetness = 0;
  tel.roadSnow = 0;
  tel.wheelContact.fill(0);
  tel.wheelSlip.fill(0);
  tel.wheelOffsetY.fill(0);
  tel.braking = 0;
  tel.throttleLoad = 0;
  tel.cornerLoad = 0;
  tel.hoverFold = 0;
  tel.airborne = false;
  tel.velX = 0;
  tel.velZ = 0;
  tel.velY = 0;
}

// Fills _surface with what the wheels would rest on at (x, z), for a buggy
// at height y: the highway deck (with 3D elevation awareness for junctions/overpasses)
// when on it, otherwise the ground as drawn, or the wave-coupled water surface
function sampleSurface(x, z, y) {
  _surface.onRamp = false;
  _surface.roadDirt = false;
  _surface.roadLoose = false;
  const onDeck = sampleRoad(x, z, _road, y);
  if (onDeck && y >= _road.height - ROAD_STEP_UP) {
    _surface.height = _road.height;
    _surface.slopeX = _road.slopeX;
    _surface.slopeZ = _road.slopeZ;
    _surface.rampX = _road.slopeX;
    _surface.rampZ = _road.slopeZ;
    _surface.onBank = false;
    _surface.kind = 'road';
    _surface.roadDirt = !!_road.dirt;
    _surface.roadLoose = !!_road.loose;
    // Where the road runs in a cutting, the bank's drawn ground rises above
    // the deck's edge: the tyres ride on the bank there
    if (!_road.rails) {
      sampleGround(x, z, _ground);
      if (_ground.height > _road.height) {
        _surface.height = _ground.height;
        _surface.slopeX = _ground.slopeX;
        _surface.slopeZ = _ground.slopeZ;
        _surface.onBank = true;
      }
    }
    _surface.rails = _road.rails;
    _surface.across = _road.across;
    _surface.normalX = _road.normalX;
    _surface.normalZ = _road.normalZ;
    _surface.halfWidth = _road.halfWidth;
    return _surface;
  }
  _surface.rails = false;
  _surface.onBank = false;
  // On an arch's top, as on the deck (the canyon's bridges join its walls)
  const archY = archTop(arches, x, z);
  if (archY > -Infinity && y >= archY - ROAD_STEP_UP) {
    sampleGround(x, z, _surface);
    if (_surface.height < archY) {
      _surface.height = archY;
      _surface.slopeX = 0;
      _surface.slopeZ = 0;
    }
    _surface.rampX = _surface.slopeX;
    _surface.rampZ = _surface.slopeZ;
    _surface.kind = 'ground';
    return _surface;
  }
  sampleGround(x, z, _surface);
  _surface.kind = 'ground';
  const elev = getElevation(x, z);
  if (ChillFlightLogic.buggyOverWater(_surface.height, elev, WATER_LEVEL)) {
    const depth = Math.max(0, WATER_LEVEL - elev);
    waterSwell(x, z, waterUniforms.uTime.value, depth, _swell);
    const waveHeight = WATER_LEVEL - FLOAT_DEPTH + _swell.height * 0.75;
    // Only flip to water hovering once terrain actually meets the waterline so
    // dry coastal hillsides never trigger premature water mode or dry splashes.
    if (_surface.height <= waveHeight + 0.4) {
      if (_surface.height < waveHeight) {
        _surface.height = waveHeight;
        _surface.slopeX = _swell.slopeX * 0.65;
        _surface.slopeZ = _swell.slopeZ * 0.65;
      }
      _surface.kind = 'water';
    }
  }
  // Up onto a rock breakwater's mound, as onto a bank
  const rocks = breakwaterTop(x, z);
  if (rocks > _surface.height) {
    const base = _surface.height;
    _surface.slopeX =
      (sampleBreakwaterAt(base, x + 1, z) -
        sampleBreakwaterAt(base, x - 1, z)) /
      2;
    _surface.slopeZ =
      (sampleBreakwaterAt(base, x, z + 1) -
        sampleBreakwaterAt(base, x, z - 1)) /
      2;
    _surface.height = rocks;
    _surface.kind = 'ground';
  }
  // Up a wooden jump ramp's deck (ramp-logic.js), sloped as the deck is
  // where it stands: one sided at its edges, so the lip throws at the
  // deck's own angle rather than half the drop past it
  const deck = sampleRampDeckAt(x, z, y);
  if (deck > _surface.height) {
    _surface.slopeX = computeDeckSlope(
      sampleRampDeckAt(x - 1, z, y),
      sampleRampDeckAt(x + 1, z, y),
      deck
    );
    _surface.slopeZ = computeDeckSlope(
      sampleRampDeckAt(x, z - 1, y),
      sampleRampDeckAt(x, z + 1, y),
      deck
    );
    _surface.height = deck;
    _surface.kind = 'ground';
    _surface.onRamp = true;
  }
  _surface.rampX = _surface.slopeX;
  _surface.rampZ = _surface.slopeZ;
  return _surface;
}

// What a buggy at height y would rest on at (x, z), for the autopilot
// (autopilot.js); overwritten by the next look
export function buggySurface(x, z, y) {
  return sampleSurface(x, z, y);
}

function checkBlocker(x, z) {
  if (
    !_blockCtx.inArch &&
    archBlocks(arches, x, z, _blockCtx.posY, ARCH_HEADROOM, ROAD_STEP_UP)
  ) {
    return 'barrier';
  }
  // A jump ramp's side or tall end (its low front is driven onto)
  if (
    !onRampDeck &&
    rampBlocks(x, z, _blockCtx.posY, _blockCtx.oldX, _blockCtx.oldZ) &&
    !rampBlocks(_blockCtx.oldX, _blockCtx.oldZ, _blockCtx.posY)
  ) {
    return 'barrier';
  }
  // Solid race track barricades, stands and posts
  if (
    hooks.trackBarrier?.(
      x,
      z,
      _blockCtx.posY,
      _blockCtx.fx,
      _blockCtx.fz,
      _trackHit
    )
  ) {
    return 'barrier';
  }
  const s = sampleSurface(x, z, _blockCtx.posY);
  // Only a railing it can see holds it on the road: where the railings
  // stop (a deck low enough over the ground under its middle) it can drive
  // off the side, down an embankment's drop if there is one
  if (
    _blockCtx.wasOnRoad &&
    s.kind !== 'road' &&
    _blockCtx.railed &&
    // Off the end of a highway that stops short (one ending on a bridge
    // over the sea) it drives off and falls; only the sides hold it on
    Math.abs(
      _blockCtx.across +
        (x - _blockCtx.oldX) * _blockCtx.normalX +
        (z - _blockCtx.oldZ) * _blockCtx.normalZ
    ) > _blockCtx.halfWidth
  ) {
    return 'barrier';
  }
  // In the air, from the tyres' height rather than the ground under them:
  // a steep bank still below it (jumping a river's gorge) is no wall
  const rise =
    s.height -
    (_blockCtx.airborne
      ? Math.max(_blockCtx.oldHeight, _blockCtx.posY)
      : _blockCtx.oldHeight);
  const moved = Math.hypot(x - _blockCtx.oldX, z - _blockCtx.oldZ);
  if (
    !_blockCtx.onWater &&
    s.kind !== 'road' &&
    rise > 0.5 &&
    rise > WALL_SLOPE * moved
  ) {
    return 'wall';
  }
  return null;
}

// Estimates an inward-pointing unit normal (nx, nz) for arbitrary barriers
// (arches, ramp sides, angled bridge rails) using an 8-point ring probe around
// the blocked point, with analytical normals for bridge railings and track
// barricades.
const _RING_DX = [1, 0.7071, 0, -0.7071, -1, -0.7071, 0, 0.7071];
const _RING_DZ = [0, 0.7071, 1, 0.7071, 0, -0.7071, -1, -0.7071];
function estimateBarrierNormal(oldX, oldZ, tryX, tryZ, out) {
  // Exact analytical normal for solid track barricades
  if (
    hooks.trackBarrier?.(
      tryX,
      tryZ,
      _blockCtx.posY,
      _blockCtx.fx,
      _blockCtx.fz,
      _trackHit
    )
  ) {
    out.x = _trackHit.x;
    out.z = _trackHit.z;
    return out;
  }
  // Analytical normal for bridge railings
  if (_blockCtx.wasOnRoad && _blockCtx.railed) {
    const projectedAcross =
      _blockCtx.across +
      (tryX - oldX) * _blockCtx.normalX +
      (tryZ - oldZ) * _blockCtx.normalZ;
    if (Math.abs(projectedAcross) > _blockCtx.halfWidth) {
      const side = Math.sign(projectedAcross) || 1;
      out.x = _blockCtx.normalX * side;
      out.z = _blockCtx.normalZ * side;
      return out;
    }
  }
  const stepDist = Math.hypot(tryX - oldX, tryZ - oldZ);
  const r = Math.max(1.5, Math.min(4.0, stepDist * 0.6));
  let nx = 0;
  let nz = 0;
  for (let i = 0; i < 8; i++) {
    const dx = _RING_DX[i];
    const dz = _RING_DZ[i];
    if (checkBlocker(tryX + dx * r, tryZ + dz * r) === 'barrier') {
      nx += dx;
      nz += dz;
    }
  }
  const len = Math.hypot(nx, nz);
  if (len > 1e-4) {
    out.x = nx / len;
    out.z = nz / len;
  } else if (stepDist > 1e-4) {
    out.x = (tryX - oldX) / stepDist;
    out.z = (tryZ - oldZ) / stepDist;
  } else {
    out.x = 0;
    out.z = 0;
  }
  return out;
}

// Rests the surface under the middle (from sampleSurface) on all four tyres:
// its height and slopes become those of the ground the tyres touch, so a
// tyre over a bank, a crease in the terrain or a road's edge doesn't sink
// into it. Over water it rides the wave swell from sampleSurface.
function restOnWheels(surface, x, z, y, yaw) {
  if (surface.kind === 'water') return surface;
  const {kind, roadDirt, roadLoose, height, rampX, rampZ, onBank, onRamp} =
    surface;
  const rails = surface.rails;
  const across = surface.across;
  const normalX = surface.normalX;
  const normalZ = surface.normalZ;
  const halfWidth = surface.halfWidth;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  // On a jump ramp it climbs (and leaves the lip) at the deck's own slope
  // under its middle, not the tyres' fit tipping over the lip
  let straddling = onBank || onRamp;
  for (let i = 0; i < 4; i++) {
    const back = i < 2 ? BUGGY_AXLES.front : BUGGY_AXLES.rear;
    const side = (i % 2 ? 1 : -1) * BUGGY_AXLES.halfTrack;
    const wheel = sampleSurface(
      x - fx * back + rx * side,
      z - fz * back + rz * side,
      y
    );
    // A tyre out over a drop (past the end of a road that stops short, or
    // a deck's edge) has nothing under it to lean on
    _wheelHeights[i] = Math.max(wheel.height, height - ROAD_STEP_UP);
    if (
      (wheel.kind === 'road') !== (kind === 'road') ||
      wheel.onBank ||
      wheel.onRamp
    ) {
      straddling = true;
    }
  }
  ChillFlightLogic.buggyWheelContact(
    _wheelHeights,
    BUGGY_AXLES,
    height,
    _contact
  );
  _surface.kind = kind;
  _surface.roadDirt = roadDirt;
  _surface.roadLoose = roadLoose;
  _surface.rails = rails;
  _surface.across = across;
  _surface.normalX = normalX;
  _surface.normalZ = normalZ;
  _surface.halfWidth = halfWidth;
  _surface.onBank = onBank;
  _surface.onRamp = onRamp;
  // How far the lowest tyre is into its ground, at the chassis's tilt now
  // (in the air the tilt follows its path, not the ground)
  const tanPitch = Math.tan(tiltPitch);
  const tanRoll = Math.tan(tiltRoll);
  let touch = -Infinity;
  for (let i = 0; i < 4; i++) {
    const ahead = -(i < 2 ? BUGGY_AXLES.front : BUGGY_AXLES.rear);
    const side = (i % 2 ? 1 : -1) * BUGGY_AXLES.halfTrack;
    touch = Math.max(
      touch,
      _wheelHeights[i] - (y + tanPitch * ahead + tanRoll * side)
    );
  }
  _contact.touch = touch;
  _surface.height = _contact.height;
  _surface.slopeX = _contact.along * fx + _contact.across * rx;
  _surface.slopeZ = _contact.along * fz + _contact.across * rz;
  _surface.rampX = straddling ? rampX : _surface.slopeX;
  _surface.rampZ = straddling ? rampZ : _surface.slopeZ;
  return _surface;
}

// Into the buggy. Switching from a plane in the air drops it from where the
// plane was, carrying on along the plane's heading at the speed it had (up
// to the buggy's top speed) and climbing or sinking as the plane was, to
// fall from there. Otherwise (the game loading, a teleport from the map's
// click-to-fly) it's set down on the ground under the plane.
function enter(fall) {
  yaw = planeGroup.rotation.y;
  const planeSpeed = Math.abs(state.flightSpeedMultiplier) * KTS_PER_MULT;
  _heading.set(0, 0, -1).applyEuler(planeGroup.rotation);
  const climb = fall ? _heading.y : 0;
  const speed = Math.min(
    TOP_SPEED,
    planeSpeed * Math.sqrt(Math.max(0, 1 - climb * climb))
  );
  velX = -Math.sin(yaw) * speed;
  velZ = -Math.cos(yaw) * speed;
  // Cruise control no faster than the buggy goes
  state.targetFlightSpeed = Math.min(
    state.targetFlightSpeed || 0,
    TOP_SPEED / KTS_PER_MULT
  );
  velY = THREE.MathUtils.clamp(
    planeSpeed * climb,
    -MAX_FALL_SPEED,
    ChillFlightLogic.BUGGY_AIR.MAX_RAMP_VEL
  );
  yawRate = 0;
  steer = 0;
  visualSteer = 0;
  car.lean = 0;
  car.slide = 0;
  car.catchTimer = 0;
  car.catchSign = 0;
  slip = 0;
  state.buggySlip = 0;
  state.buggySlide = 0;
  state.buggySpray = 0;
  hopping = false;
  hopTimer.buffer = 0;
  hopTimer.airTime = 0;
  airborne = false;
  rampTime = 0;
  onRampDeck = false;
  bounce = 0;
  bounceVel = 0;
  waterDip = 0;
  waterDipVel = 0;
  squat = 0;
  lean = 0;
  simTime = 0;
  _biomeCache.x = Infinity;
  _biomeCache.z = Infinity;
  resetBuggyTelemetry();
  const pos = planeGroup.position;
  // What it'd land on: the deck it's over and above, or else the ground
  const below = sampleSurface(pos.x, pos.z, fall ? pos.y : Infinity).height;
  if (fall && pos.y > below + DROP_HEIGHT) {
    airborne = true;
  } else {
    velY = 0;
    pos.y = below;
    pos.y = sampleSurface(pos.x, pos.z, pos.y).height;
  }
  const s = _surface;
  hoverFold = s.kind === 'water' ? 1 : 0;
  const initTraction = sampleSurfaceTraction(s, pos.x, pos.z);
  state.buggyTelemetry.surface = initTraction.surface;
  state.buggyTelemetry.wetness = initTraction.wetness;
  state.buggyTelemetry.roadSnow = initTraction.roadSnow;
  state.buggyTelemetry.hoverFold = hoverFold;
  state.buggyTelemetry.airborne = airborne;
  state.buggyTelemetry.velX = velX;
  state.buggyTelemetry.velZ = velZ;
  state.buggyTelemetry.velY = velY;
  if (airborne) {
    tiltPitch = Math.atan2(velY, Math.max(1, speed)) * 0.6;
    tiltRoll = 0;
  } else {
    tiltPitch = Math.atan(-Math.sin(yaw) * s.slopeX - Math.cos(yaw) * s.slopeZ);
    tiltRoll = Math.atan(Math.cos(yaw) * s.slopeX - Math.sin(yaw) * s.slopeZ);
  }
  _lastPos.copy(pos);
}

// The stick's steering and throttle axes (ChillFlightLogic), only while the
// stick or gyro is steering
function stickLive() {
  return state.mouseControlActive || state.currentControlScheme === 'gyro';
}

function analogSteerAxis(value) {
  if (!stickLive()) return 0;
  if (inputManager.state.gamepad.steeringActive) {
    return ChillFlightLogic.buggySteerAxis(
      unscaleThumbstickForBuggy(value, 0.12),
      false
    );
  }
  return ChillFlightLogic.buggySteerAxis(
    value,
    state.currentControlScheme === 'joystick'
  );
}

function analogThrottleAxis(value, steerValue = 0) {
  if (!stickLive()) return 0;
  if (inputManager.state.gamepad.steeringActive) {
    return ChillFlightLogic.buggyThrottleAxis(
      unscaleThumbstickForBuggy(value, 0.15),
      false
    );
  }
  return ChillFlightLogic.buggyThrottleAxis(
    value,
    state.currentControlScheme === 'joystick',
    steerValue
  );
}

// Loses speed hitting something (breakables.js): keep is the fraction kept
// Getting it out when stuck (rescue-logic.js): the watch, and where it was
// driving well a few seconds back (a spot a second, the oldest kept), for
// when there's no highway near
const stuckWatch = newStuckWatch();
const goodSpots = [];
const GOOD_SPOTS = 4;
let goodSpotIn = 0;

// Tried to go but stuck for a while: back on the nearest highway, or where
// it was last driving well
function rescue(cruiseKts, joyY, speed, dt) {
  const pos = planeGroup.position;
  const trying =
    !state.isFreeCamera &&
    (state.mpSpeedBoost ?? 1) > 0.5 &&
    (Math.abs(joyY) > 0.3 || cruiseKts > STUCK.CRUISE_KTS);
  goodSpotIn -= dt;
  if (!airborne && speed > 40 && goodSpotIn <= 0) {
    goodSpotIn = 1;
    goodSpots.push({x: pos.x, y: pos.y, z: pos.z, heading: yaw});
    if (goodSpots.length > GOOD_SPOTS) goodSpots.shift();
  }
  if (!stepStuck(stuckWatch, dt, pos.x, pos.z, trying)) return;
  const spot =
    nearestRoadSpot(pos.x, pos.z, yaw, simplex, {
      WATER_LEVEL,
      MOUNTAIN_LEVEL,
    }) || goodSpots[0];
  if (!spot || !hooks.movePlane) return;
  goodSpots.length = 0;
  hooks.movePlane(spot.x, spot.y + 1, spot.z, spot.heading);
  state.flightSpeedMultiplier = 0;
  enter(false);
  _lastPos.copy(pos);
  Achievements.toast({
    emoji: '🛞',
    label: t('STUCK'),
    title: t('Back on the road'),
  });
}

// Set down where it's been put (warped there from the map, minimap.js, which
// zeroes the speed first), stopped. A warp too short to read as a teleport
// would otherwise keep its speed. Not yet driven: entering it will
// A car swapped in at the same time (a race's or pursuit's livery) is
// entered stopped too, rather than carrying on at its old speed.
let parkPending = false;
hooks.parkBuggy = () => {
  if (state.airplaneModel !== lastModel) {
    parkPending = true;
    return;
  }
  enter(false);
};

export function slowBuggy(keep) {
  velX *= keep;
  velZ *= keep;
}

// Hurried along by a crystal on the alien race track (race-track.js): faster
// than it goes by itself, for a couple of seconds
const HURRY = {SECONDS: 2.2, MORE: 0.3, PULL: 130, KICK: 22};
let hurryLeft = 0;
export function hurryBuggy() {
  hurryLeft = HURRY.SECONDS;
  const most = TOP_SPEED * (1 + HURRY.MORE);
  const kick = Math.min(HURRY.KICK, most - Math.hypot(velX, velZ));
  if (kick <= 0) return;
  velX += -Math.sin(yaw) * kick;
  velZ += -Math.cos(yaw) * kick;
}

// Bumped (bumps.js): pushed along (dx, dz) units/s, sliding off it as the
// tyres grip again
export function pushBuggy(dx, dz) {
  velX += dx;
  velZ += dz;
}

// The longest step the buggy's physics takes at once (s). A longer frame (a
// hitch, often in the first seconds after START) is driven in more than one
// step, so the buggy still covers the whole frame's time: only stepping
// part of it put it behind where the chase camera (which follows by the
// frame's whole length) expected it, and the camera lurched toward it and
// sprang back.
const MAX_STEP = 0.05;

export function updateBuggy(delta) {
  let left = delta;
  while (left > 1e-6) {
    const dt = Math.min(left, MAX_STEP);
    stepBuggy(dt);
    left -= dt;
  }
}

function stepBuggy(dt) {
  const model = state.airplaneModel;
  if (state.isFreeCamera || !model) return;
  const pos = planeGroup.position;
  const teleported = pos.distanceToSquared(_lastPos) > TELEPORT_DISTANCE ** 2;
  // A new model first: switching from a plane is almost always far from where
  // the car last drove, so it must not read as a teleport, or it'd skip the
  // air-drop
  if (model !== lastModel) {
    // Switched to from another plane (not the game loading, nor a mid-drive
    // police/civilian livery swap in pursuit mode)
    const fall = !!model.switchedTo && !parkPending;
    const keepDrive =
      !!model.sameChassis &&
      !!lastModel?.isBuggy &&
      !teleported &&
      !parkPending;
    parkPending = false;
    lastModel = model;
    if (keepDrive) setBuggyHoverFold(model, hoverFold);
    else enter(fall);
  } else if (teleported) {
    enter(false);
  }

  // --- INPUT ---
  const shift = keys.Shift;
  const gripTurn = !shift ? inputManager.state.gamepad.gripTurn || 0 : 0;
  let steerIn = -analogSteerAxis(state.mouseX);
  if (gripTurn !== 0) steerIn = gripTurn;
  else if ((keys.ArrowLeft || keys.KeyA) && !shift) steerIn = 1;
  else if ((keys.ArrowRight || keys.KeyD) && !shift) steerIn = -1;

  let joyY = analogThrottleAxis(state.mouseY, state.mouseX);
  if ((keys.ArrowUp || keys.KeyW) && !shift) joyY = 1;
  else if ((keys.ArrowDown || keys.KeyS) && !shift) joyY = -1;
  // On autopilot (autopilot.js) it drives itself; steering turns it off
  // (game-loop.js). A promo clip's scripted drive overrides both.
  const scriptedDrv = state.scriptedDrive?.(performance.now()) || null;
  if (scriptedDrv) {
    steerIn = THREE.MathUtils.clamp(scriptedDrv.steer, -1, 1);
    joyY = THREE.MathUtils.clamp(scriptedDrv.throttle, -1, 1);
  } else if (state.autopilotEnabled && state.autopilotDrive) {
    steerIn = state.autopilotDrive.steer;
    joyY = state.autopilotDrive.throttle;
  }

  // Double-tap moves (held: the double-tap stays set until the key's let go)
  const dtUp = scriptedDrv
    ? Boolean(scriptedDrv.hop)
    : isDoubleTapHeld('ArrowUp', shift);
  _hopParams.tapped = dtUp && !hopLatch;
  _hopParams.airborne = airborne;
  _hopParams.hopping = hopping;
  _hopParams.dt = dt;
  const hop = ChillFlightLogic.stepBuggyHop(hopTimer, _hopParams);
  hopLatch = dtUp;
  if (hop) {
    hopping = true;
    hopFloatLeft = ChillFlightLogic.BUGGY_MOVES.HOP_FLOAT_SECONDS;
  }
  const hopHeld = hopping && (scriptedDrv ? dtUp : keys.ArrowUp && !shift);
  const float = hopHeld && hopFloatLeft > 0;
  hopFloatLeft = hopHeld ? hopFloatLeft - dt : 0;
  const hardBrake = scriptedDrv
    ? scriptedDrv.throttle < -0.6
    : isDoubleTapHeld('ArrowDown', shift);
  const slide = scriptedDrv
    ? Boolean(scriptedDrv.slide) || (hardBrake && Math.abs(steerIn) > 0.5)
    : gripTurn !== 0 ||
      isDoubleTapHeld('ArrowLeft', shift) ||
      isDoubleTapHeld('ArrowRight', shift) ||
      (hardBrake && Math.abs(steerIn) > 0.5);

  simTime += dt;

  // --- FORCES ---
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  let forward = velX * fx + velZ * fz;
  let side = velX * rx + velZ * rz;
  const speed = Math.hypot(velX, velZ);

  const ground = sampleSurface(pos.x, pos.z, pos.y);
  const onWater = ground.kind === 'water';
  const traction = sampleSurfaceTraction(ground, pos.x, pos.z);
  // Whoever's it in tag goes faster (multiplayer.js)
  hurryLeft = Math.max(0, hurryLeft - dt);
  const hurried = hurryLeft > 0 && joyY > -0.05 && !hardBrake;
  const top =
    TOP_SPEED * (state.mpSpeedBoost || 1) * (hurried ? 1 + HURRY.MORE : 1);

  const rawJoyY = joyY;
  const rawCruise = Math.min(
    top,
    Math.max(0, (state.targetFlightSpeed || 0) * KTS_PER_MULT)
  );
  let cruise = rawCruise;
  let assistBrakeAccel = 0;
  let assistBrakeLight = 0;
  if (
    !scriptedDrv &&
    !state.autopilotEnabled &&
    state.racingHelp &&
    hooks.trackAssist
  ) {
    _assistCar.x = pos.x;
    _assistCar.y = pos.y;
    _assistCar.z = pos.z;
    _assistCar.velX = velX;
    _assistCar.velZ = velZ;
    _assistCar.yaw = yaw;
    _assistCar.yawRate = yawRate;
    _assistCar.forward = forward;
    _assistCar.airborne = airborne;
    _assistIn.steerIn = steerIn;
    _assistIn.joyY = joyY;
    _assistIn.cruise = cruise;
    _assistIn.top = top;
    _assistIn.hardBrake = hardBrake;
    _assistIn.mode = state.racingHelpMode || 'all';
    hooks.trackAssist(_assistCar, _assistIn, _assistOut);
    if (_assistOut.active) {
      steerIn = _assistOut.steerIn;
      joyY = _assistOut.joyY;
      cruise = _assistOut.cruise;
      assistBrakeAccel = _assistOut.brakeAccel;
      assistBrakeLight = _assistOut.brakeLight;
    }
  }

  let netAccel = 0;
  if (!airborne) {
    // Gravity along the slope: downhill speeds up, uphill slows
    const norm = Math.sqrt(1 + ground.slopeX ** 2 + ground.slopeZ ** 2);
    const slopeAlong = (fx * ground.slopeX + fz * ground.slopeZ) / norm;
    const slopeAcross = (rx * ground.slopeX + rz * ground.slopeZ) / norm;
    const slopeAccel = -GRAVITY * slopeAlong;

    // Rolling resistance (surface-differentiated) and air drag
    const drag = ChillFlightLogic.buggyDrag(forward, traction.rollDrag);
    _driveParams.forward = forward;
    _driveParams.joyY = joyY;
    _driveParams.cruise = cruise;
    _driveParams.top = top;
    _driveParams.drag = drag;
    _driveParams.hardBrake = hardBrake;
    _driveParams.accelScale = traction.accel;
    _driveParams.brakeScale = traction.brake;
    let driveAccel = ChillFlightLogic.buggyDriveAccel(_driveParams);
    if (assistBrakeAccel > 0 && forward > 0) {
      driveAccel -= assistBrakeAccel * traction.brake;
    }

    const coasting = hardBrake || (Math.abs(joyY) <= 0.05 && cruise <= 0.5);
    if (
      coasting &&
      Math.abs(forward) < 0.5 &&
      Math.abs(slopeAccel) < PARK_HOLD
    ) {
      // Parked: tyres hold it on gentle slopes
      forward = 0;
      side = 0;
    } else {
      const prevFwd = forward;
      forward += (driveAccel + slopeAccel) * dt;
      forward -= Math.sign(forward) * Math.min(Math.abs(forward), drag * dt);
      if (assistBrakeAccel > 0 && prevFwd > 0 && forward < 0) {
        forward = 0;
      }
      if (hurried && assistBrakeAccel <= 0 && forward > 1 && forward < top) {
        forward = Math.min(top, forward + HURRY.PULL * dt);
      }
      netAccel = dt > 1e-6 ? (forward - prevFwd) / dt : 0;
    }

    // Sliding down a slope across it
    side += -GRAVITY * slopeAcross * dt;
  }

  // Steering, turning and progressive tire grip with weight transfer and
  // natural counter-steering (ChillFlightLogic)
  car.velX = velX;
  car.velZ = velZ;
  car.yaw = yaw;
  car.yawRate = yawRate;
  car.steer = steer;
  const brakeInput = hardBrake
    ? 1
    : joyY < -0.05 && forward > 0.5
      ? Math.min(1, -joyY)
      : 0;
  _handlingParams.forward = forward;
  _handlingParams.side = side;
  _handlingParams.steerIn = steerIn;
  _handlingParams.kind = ground.kind;
  _handlingParams.surface = traction.surface;
  _handlingParams.traction = traction;
  _handlingParams.wetness = traction.wetness;
  _handlingParams.roadSnow = traction.roadSnow;
  _handlingParams.hoverFold = hoverFold;
  _handlingParams.driveAccel = netAccel;
  _handlingParams.brake = brakeInput;
  _handlingParams.slide = slide;
  _handlingParams.hopHeld = hopHeld;
  _handlingParams.airborne = airborne;
  _handlingParams.wheelbase = BUGGY_WHEELBASE;
  _handlingParams.topSpeed = TOP_SPEED;
  _handlingParams.dt = dt;
  slip = ChillFlightLogic.stepBuggyHandling(car, _handlingParams);
  velX = car.velX;
  velZ = car.velZ;
  yaw = car.yaw;
  yawRate = car.yawRate;
  steer = car.steer;

  // --- MOVE ---
  const oldX = pos.x;
  const oldZ = pos.z;
  const oldHeight = ground.height;
  const wasOnRoad = ground.kind === 'road';
  // Between a raised bridge's railings, below their tops
  const railed =
    wasOnRoad &&
    ground.rails &&
    pos.y <= oldHeight + ChillFlightLogic.BUGGY_RAIL.TOP;
  // Already in an arch's rock (put there), it can drive out
  const inArch = archBlocks(
    arches,
    oldX,
    oldZ,
    pos.y,
    ARCH_HEADROOM,
    ROAD_STEP_UP
  );
  _blockCtx.oldX = oldX;
  _blockCtx.oldZ = oldZ;
  _blockCtx.oldHeight = oldHeight;
  _blockCtx.posY = pos.y;
  _blockCtx.airborne = airborne;
  _blockCtx.onWater = onWater;
  _blockCtx.wasOnRoad = wasOnRoad;
  _blockCtx.railed = railed;
  _blockCtx.inArch = inArch;
  _blockCtx.across = ground.across;
  _blockCtx.normalX = ground.normalX;
  _blockCtx.normalZ = ground.normalZ;
  _blockCtx.halfWidth = ground.halfWidth;
  _blockCtx.fx = -Math.sin(yaw);
  _blockCtx.fz = -Math.cos(yaw);

  const tryX = oldX + velX * dt;
  const tryZ = oldZ + velZ * dt;
  let hitX = tryX;
  let hitZ = tryZ;
  let block = checkBlocker(tryX, tryZ);
  if (!block && Math.hypot(tryX - oldX, tryZ - oldZ) > 3) {
    const midX = (oldX + tryX) * 0.5;
    const midZ = (oldZ + tryZ) * 0.5;
    if (
      hooks.trackBarrier?.(
        midX,
        midZ,
        _blockCtx.posY,
        _blockCtx.fx,
        _blockCtx.fz,
        _trackHit
      )
    ) {
      hitX = midX;
      hitZ = midZ;
      block = 'barrier';
    }
  }
  if (!block) {
    pos.x = tryX;
    pos.z = tryZ;
  } else if (block === 'barrier') {
    const n = estimateBarrierNormal(oldX, oldZ, hitX, hitZ, _barrierNormal);
    const gl = ChillFlightLogic.resolveBuggyGlance(
      velX,
      velZ,
      n.x,
      n.z,
      _glance
    );
    velX = gl.velX;
    velZ = gl.velZ;
    // Slide smoothly along the barrier face if clear; push out cleanly if a
    // solid track barricade still overlaps (e.g. turning flush against a wall)
    const slideX = oldX + velX * dt;
    const slideZ = oldZ + velZ * dt;
    if (!checkBlocker(slideX, slideZ)) {
      pos.x = slideX;
      pos.z = slideZ;
    } else if (
      hooks.trackBarrier?.(
        slideX,
        slideZ,
        _blockCtx.posY,
        _blockCtx.fx,
        _blockCtx.fz,
        _trackHit
      )
    ) {
      const push = _trackHit.pen + 0.05;
      const outX = slideX - _trackHit.x * push;
      const outZ = slideZ - _trackHit.z * push;
      if (!checkBlocker(outX, outZ)) {
        pos.x = outX;
        pos.z = outZ;
      }
    } else if (!checkBlocker(slideX - n.x * 0.5, slideZ - n.z * 0.5)) {
      pos.x = slideX - n.x * 0.5;
      pos.z = slideZ - n.z * 0.5;
    }
    if (gl.impact > 0) {
      kickBounce(Math.min(1.5, gl.impact * 0.025));
      // Gently nudge nose along the wall tangent on shallow grazes
      if (gl.sinAngle < 0.55 && Math.abs(gl.tang) > 15) {
        const dir = Math.sign(gl.tang);
        const tangYaw = Math.atan2(-(gl.tx * dir), -(gl.tz * dir));
        const dYaw = Math.atan2(
          Math.sin(tangYaw - yaw),
          Math.cos(tangYaw - yaw)
        );
        yaw += dYaw * Math.min(0.35, 4 * dt);
      }
    }
  } else {
    const s = sampleSurface(tryX, tryZ, pos.y);
    const g = Math.hypot(s.slopeX, s.slopeZ) || 1;
    const nx = s.slopeX / g;
    const nz = s.slopeZ / g;
    const gl = ChillFlightLogic.resolveBuggyGlance(velX, velZ, nx, nz, _glance);
    velX = gl.velX;
    velZ = gl.velZ;
    const slideX = oldX + velX * dt;
    const slideZ = oldZ + velZ * dt;
    if (!checkBlocker(slideX, slideZ)) {
      pos.x = slideX;
      pos.z = slideZ;
    }
    if (gl.impact > 2) kickBounce(Math.min(1.5, gl.impact * 0.02));
  }
  // Onto a ramp's deck from its low front (or dropping onto it from above);
  // off it once past its edges
  const rampHere = rampTop(pos.x, pos.z);
  onRampDeck =
    rampHere > -Infinity &&
    (onRampDeck ||
      pos.y >= rampHere - RAMP.STEP ||
      rampEntered(oldX, oldZ, pos.x, pos.z, pos.y));
  let surface = sampleSurface(pos.x, pos.z, pos.y);
  if (surface.kind === 'road' && surface.rails) {
    // A raised bridge's railings hold it on the deck (ChillFlightLogic)
    _railCar.x = pos.x;
    _railCar.z = pos.z;
    _railCar.y = pos.y;
    _railCar.velX = velX;
    _railCar.velZ = velZ;
    const hit = ChillFlightLogic.stepBuggyRails(_railCar, surface, yaw);
    if (_railCar.x !== pos.x || _railCar.z !== pos.z) {
      pos.x = _railCar.x;
      pos.z = _railCar.z;
      velX = _railCar.velX;
      velZ = _railCar.velZ;
      if (hit > 0) kickBounce(Math.min(1.5, hit * 0.03));
      surface = sampleSurface(pos.x, pos.z, pos.y);
    }
  }
  surface = restOnWheels(surface, pos.x, pos.z, pos.y, yaw);
  let surfaceOnWater = surface.kind === 'water';
  if (airborne && !surfaceOnWater && _contact.touch > 0) {
    if (_contact.height - pos.y > AIR_WALL_STEP) {
      // Flying into a bank: back out and glance cleanly off its face
      pos.x = oldX;
      pos.z = oldZ;
      const g = Math.hypot(surface.slopeX, surface.slopeZ) || 1;
      const gl = ChillFlightLogic.resolveBuggyGlance(
        velX,
        velZ,
        surface.slopeX / g,
        surface.slopeZ / g,
        _glance
      );
      velX = gl.velX;
      velZ = gl.velZ;
      if (gl.impact > 0) kickBounce(Math.min(1.5, gl.impact * 0.02));
      surface = restOnWheels(
        sampleSurface(pos.x, pos.z, pos.y),
        pos.x,
        pos.z,
        pos.y,
        yaw
      );
      surfaceOnWater = surface.kind === 'water';
    }
    if (!surfaceOnWater && _contact.touch > 0) {
      // Smoothly ease pitch/roll toward the touchdown slope instead of snapping
      const touchEase = 1 - Math.exp(-dt / 0.06);
      tiltPitch += (Math.atan(_contact.along) - tiltPitch) * touchEase;
      tiltRoll += (Math.atan(_contact.across) - tiltRoll) * touchEase;
      pos.y = Math.max(pos.y, Math.min(surface.height, pos.y + AIR_WALL_STEP));
    }
  }
  // Keep traction telemetry synchronized on surface-crossing frames
  if (surface.kind !== ground.kind || surface.roadDirt !== ground.roadDirt) {
    sampleSurfaceTraction(surface, pos.x, pos.z);
  }

  // --- UP AND DOWN ---
  if (
    !airborne &&
    surface.kind === 'road' &&
    !wasOnRoad &&
    surface.height - pos.y > 0.5
  ) {
    // Smooth curb mounting when driving onto road from off-road
    const step = Math.min(surface.height - pos.y, ROAD_STEP_UP);
    pos.y += Math.min(step, 25 * dt);
    if (pos.y >= surface.height - 0.1) {
      pos.y = surface.height;
    }
    velY = 0;
  } else {
    const groundVelY = velX * surface.rampX + velZ * surface.rampZ;
    const bumpStep = !airborne ? surface.height - (pos.y + groundVelY * dt) : 0;
    _vertParams.y = pos.y;
    _vertParams.velY = velY;
    _vertParams.airborne = airborne;
    _vertParams.surfaceHeight = surface.height;
    _vertParams.groundVelY = groundVelY;
    _vertParams.onWater = surfaceOnWater;
    _vertParams.onRoad = surface.kind === 'road';
    _vertParams.hop = hop;
    _vertParams.float = float;
    _vertParams.rampTime = rampTime;
    _vertParams.dt = dt;
    const res = ChillFlightLogic.stepBuggyVertical(_vertParams, _vertRes);
    pos.y = res.y;
    velY = res.velY;
    airborne = res.airborne;
    rampTime = res.rampTime;
    if (!airborne && !surfaceOnWater && bumpStep > 0.15) {
      kickBounce(Math.min(1.5, bumpStep * 0.6));
    }
    if (res.impact > 0) {
      if (surfaceOnWater) {
        // Buoyant cushioned splashdown absorption into the water cushion
        waterDipVel -= Math.min(6.0, res.impact * 0.14);
        const waterScrub = 1 - Math.min(0.1, res.impact * 0.0012);
        velX *= waterScrub;
        velZ *= waterScrub;
      } else {
        // Compress suspension smoothly on touchdown (absorbed heave + slight
        // nose-dive settle) without bouncing harshly
        if (res.impact > 2) kickBounce(Math.min(4.8, res.impact * 0.065));
        const scrub = 1 - Math.min(0.12, res.impact * 0.0018);
        velX *= scrub;
        velZ *= scrub;
      }
    }
  }
  if (!airborne) hopping = false;
  _lastPos.copy(pos);

  // --- LOOKS ---
  planeGroup.rotation.set(0, yaw, 0);
  const s = surface;
  const visualYaw = yaw;
  if (!airborne) {
    const pitch = Math.atan(
      -Math.sin(visualYaw) * s.slopeX - Math.cos(visualYaw) * s.slopeZ
    );
    const roll = Math.atan(
      Math.cos(visualYaw) * s.slopeX - Math.sin(visualYaw) * s.slopeZ
    );
    const ease = 1 - Math.exp(-dt / TILT_EASE_SECONDS);
    tiltPitch += (pitch - tiltPitch) * ease;
    tiltRoll += (roll - tiltRoll) * ease;
  } else {
    const ease = 1 - Math.exp(-dt / AIR_TILT_EASE_SECONDS);
    const path = Math.atan2(velY, Math.max(1, speed)) * 0.6;
    tiltPitch += (path - tiltPitch) * ease;
    tiltRoll += (0 - tiltRoll) * ease;
  }
  model.rotation.order = 'YXZ';
  model.rotation.set(tiltPitch, 0, tiltRoll);
  model.position.y = 0;

  // The body on its critically damped springs (substepped for FPS invariance)
  // + buoyant splashdown cushion
  if (Math.abs(bounce) > 1e-4 || Math.abs(bounceVel) > 1e-4) {
    const bSteps =
      dt > WATER_DIP_MAX_DT + 1e-6 ? Math.ceil(dt / WATER_DIP_MAX_DT) : 1;
    const bDt = dt / bSteps;
    for (let i = 0; i < bSteps; i++) {
      bounceVel += (-SPRING * bounce - DAMPING * bounceVel) * bDt;
      bounce = THREE.MathUtils.clamp(bounce + bounceVel * bDt, -0.75, 0.55);
    }
  } else {
    bounce = 0;
    bounceVel = 0;
  }
  if (Math.abs(waterDip) > 1e-4 || Math.abs(waterDipVel) > 1e-4) {
    const dipSteps =
      dt > WATER_DIP_MAX_DT + 1e-6 ? Math.ceil(dt / WATER_DIP_MAX_DT) : 1;
    const dipDt = dt / dipSteps;
    for (let i = 0; i < dipSteps; i++) {
      waterDipVel +=
        (-WATER_DIP_SPRING * waterDip - WATER_DIP_DAMP * waterDipVel) * dipDt;
      waterDip = THREE.MathUtils.clamp(
        waterDip + waterDipVel * dipDt,
        -1.5,
        0.35
      );
    }
  } else {
    waterDip = 0;
    waterDipVel = 0;
  }

  const leanEase = 1 - Math.exp(-dt / LEAN_EASE_SECONDS);
  // Subtle bow-up hover trim under forward speed/acceleration and gentle
  // inward turn banking smoothly blended by hoverFold
  const hoverBowTrim =
    hoverFold *
    (0.025 * Math.min(1, Math.max(0, forward) / 150) +
      Math.max(0, netAccel) * 0.0014);
  const squatTarget = airborne
    ? 0
    : netAccel * SQUAT_PER_ACCEL * 1.45 + hoverBowTrim;
  const rollGain = THREE.MathUtils.lerp(
    -LEAN_PER_ACCEL,
    HOVER_BANK_PER_ACCEL,
    hoverFold
  );
  const leanTarget = airborne ? 0 : forward * yawRate * rollGain;
  squat +=
    (THREE.MathUtils.clamp(squatTarget, -MAX_LEAN, MAX_LEAN) - squat) *
    leanEase;
  lean +=
    (THREE.MathUtils.clamp(leanTarget, -MAX_LEAN, MAX_LEAN) - lean) * leanEase;
  if (model.body) {
    // Deterministic idle hover cushion pulse (<= 0.05 u) coupled to simTime
    const bob =
      hoverFold > 0.01 ? Math.sin(simTime * 2.4) * 0.045 * hoverFold : 0;
    model.body.position.y = bounce + waterDip + bob;
    model.body.rotation.set(squat, 0, lean);
  }
  // Over water (or flying over it) the wheels fold flat to hover
  hoverFold = ChillFlightLogic.stepBuggyHoverFold(
    hoverFold,
    surfaceOnWater,
    dt
  );
  setBuggyHoverFold(model, hoverFold);
  if (model.wheels) {
    const spinScale = airborne ? 0.6 : hardBrake && !surfaceOnWater ? 0.2 : 1;
    const roll = (forward * spinScale * dt) / BUGGY_WHEEL_RADIUS;
    for (const wheel of model.wheels) wheel.rotation.x -= roll;
  }
  if (model.steerPivots) {
    // Physics car.steer shrinks as 1/v^2 down to ~1 deg at highway speed; use a
    // dedicated visual steering angle so the front wheels visibly turn ~22-29
    // deg into corners (and vector the front hover ducts on water).
    const visIn = Math.sign(steerIn) * Math.pow(Math.abs(steerIn), 0.58);
    const visMax = THREE.MathUtils.lerp(
      MAX_STEER,
      0.38,
      Math.min(1, speed / TOP_SPEED)
    );
    const visTarget = visIn * visMax;
    const visRate =
      visTarget === 0 || Math.sign(visTarget) !== Math.sign(visualSteer)
        ? 7.5
        : 5.5;
    visualSteer += THREE.MathUtils.clamp(
      visTarget - visualSteer,
      -visRate * dt,
      visRate * dt
    );
    const wheelSteer = visualSteer * (1 - 0.35 * hoverFold);
    for (const pivot of model.steerPivots) pivot.rotation.y = wheelSteer;
  }

  // --- WHAT THE REST OF THE GAME READS ---
  const finalSpeed = Math.hypot(velX, velZ);
  state.flightSpeedMultiplier = finalSpeed / KTS_PER_MULT;
  rescue(rawCruise, rawJoyY, finalSpeed, dt);
  state._nextYaw = yaw;
  state.verticalVelocity = 0;
  state.lastY = pos.y;
  state.isOnWater = !airborne && surfaceOnWater;
  state.isOnGround = !airborne && !surfaceOnWater;
  setOnWheels(state.isOnGround);
  state.targetPitch = 0;
  state.targetRoll = 0;
  state.isDoingImmelmann = false;
  state.isLooping = false;
  state.isBarrelRolling = false;
  state.isSteepPitch = false;
  state.sharpTurnAmount = 0;
  // Smoke or dust off the tyres braking hard or drifting
  const braking =
    hardBrake && forward > 5
      ? 1
      : joyY < -0.2 && forward > 15
        ? Math.min(1, -joyY)
        : 0;
  const drifting = THREE.MathUtils.clamp((Math.abs(slip) - 0.1) / 0.3, 0, 1);
  state.buggySlide =
    !airborne && !surfaceOnWater && finalSpeed > 15
      ? Math.max(braking, drifting)
      : 0;
  // The same off water, for the spray thrown up by hard turns and stops
  state.buggySpray =
    !airborne && surfaceOnWater && finalSpeed > 15
      ? Math.max(braking, drifting)
      : 0;
  state.buggySlip = airborne ? 0 : slip;

  // Populate pre-allocated telemetry struct in place (zero allocations)
  const tel = state.buggyTelemetry;
  tel.surface = traction.surface;
  tel.wetness = traction.wetness;
  tel.roadSnow = traction.roadSnow;
  tel.braking = Math.max(braking, assistBrakeLight * 0.5);
  tel.throttleLoad = THREE.MathUtils.clamp(netAccel / 50, -1, 1);
  tel.cornerLoad = THREE.MathUtils.clamp((forward * yawRate) / 115, -1, 1);
  tel.hoverFold = hoverFold;
  tel.airborne = airborne;
  tel.velX = velX;
  tel.velZ = velZ;
  tel.velY = velY;
  const frontSlip = airborne ? 0 : Math.max(braking, drifting * 0.6);
  const rearSlip = airborne ? 0 : Math.max(braking * 0.9, drifting);
  tel.wheelSlip[0] = frontSlip;
  tel.wheelSlip[1] = frontSlip;
  tel.wheelSlip[2] = rearSlip;
  tel.wheelSlip[3] = rearSlip;
  _suspParams.dt = dt;
  _suspParams.airborne = airborne;
  _suspParams.onWater = surfaceOnWater;
  _suspParams.throttleLoad = tel.throttleLoad;
  _suspParams.cornerLoad = tel.cornerLoad;
  _suspParams.bounce = bounce;
  ChillFlightLogic.stepBuggySuspension(
    tel.wheelOffsetY,
    tel.wheelContact,
    _suspParams
  );
  setBuggyWheelOffsets(model, tel.wheelOffsetY, hoverFold);

  // Moves learned, for the Help hints: a hop, a drift held a couple of seconds
  if (hop) noteMove('hop');
  driftTime = state.buggySlide > 0 && drifting > 0.5 ? driftTime + dt : 0;
  if (driftTime > DRIFT_LEARNED_SECONDS) noteMove('slide');
  if (hardBrake && !airborne && finalSpeed > 15) noteMove('brake');
}
