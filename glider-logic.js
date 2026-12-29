// --- HANG GLIDING: THE MATHS ---
// Pure flight physics, thermal columns, ridge lift, cliff cushion, and soft
// landing state for hang gliding off the three giant mountains (giant-logic.js).
// No Three.js or DOM here so npm run test:glider can test every mountain and
// flight phase deterministically.
import {LANDING_CIRCLE, giantLanding, giantLaunch} from './giant-logic.js';

export const GLIDE = {
  // Speed kept after flying into something, and a mushroom's push up (u/s)
  KEEP: {mushroom: 0.88, tree: 0.92, house: 0.8, snowman: 0.98, light: 0.98},
  SPRING: 12,
  STEP: 1 / 90, // max integration step (seconds)
  // Launch deck sits right at the dramatic cliff lip ahead of giantLaunch()
  DECK_FORWARD: 104,
  // Launch run down the wooden cliff deck
  RUN_START_BACK: 22, // units behind deck origin along ramp
  RUN_TIME: 1.25, // seconds to accelerate down the ramp before cliff liftoff
  RUN_SPEED_START: 24, // initial jog speed (units/s)
  RUN_SPEED_END: 86, // liftoff airspeed off the ramp lip (units/s)
  LIFTOFF_GRACE: 1.6, // seconds after liftoff before touchdown flare can trigger
  // Airspeeds & sink rates (units/s): relaxed scenic ~3.8:1 cruise, brisk dive,
  // floaty minimum-sink flare
  SPEED_CRUISE: 94,
  SPEED_DIVE: 152,
  SPEED_FLARE: 58,
  SINK_CRUISE: 24.5,
  SINK_DIVE: 56,
  SINK_FLARE: 13.5,
  // Speed is stored height: letting it go after a dive swoops the wing back up,
  // and picking it up costs the same height again, so nothing is gained for free
  SWOOP: 0.85, // units of height for each unit/s of speed
  SPEED_BLEED: 1.5, // how quickly extra speed runs off (per second)
  BANK_SINK: 7.5, // gentle extra sink in steep banked turns
  // Steering & roll feel
  MAX_BANK: 0.62, // ~35.5 deg max bank angle
  BANK_EASE: 4.8,
  TURN_RATE: 0.92, // rad/s at full sin(bank)
  // Pitch visual range (radians, positive = nose up)
  PITCH_CRUISE: -0.1,
  PITCH_DIVE: -0.34,
  PITCH_FLARE: 0.22,
  // Updrafts: thermals & cliff ridge lift
  THERMAL_LIFT: 46, // raw updraft inside the core: circling climbs ~+14 u/s
  THERMAL_CORE: 0.45, // share of the radius with full lift, wide enough to circle in
  THERMAL_TURN: 0.35, // how much tighter the wing turns in full lift, to stay in it
  RIDGE_LIFT: 14, // gentle lift hugging steep cliff faces
  CEILING_MAX: 2910, // stays peacefully beneath the 3,000 m cloud deck
  // Zero-crash cliff cushion & marine water-skim safety
  CLIFF_MARGIN: 22,
  WATER_SKIM_HEIGHT: 20, // above WATER_LEVEL where gentle ground-effect buoys you
  // Ground-effect auto-flare & soft foot touchdown on dry land
  LAND_PREP_AGL: 24, // pilot drops legs out of harness below this AGL
  TOUCHDOWN_AGL: 2.3, // feet touch down
  FLARE_DECEL: 38, // comfortable jog-to-stop deceleration (units/s^2)
};

/** How a landed glide ended: how far it stopped from the circle's middle. */
export function landingResult(g) {
  const away = Math.hypot(g.x - g.landing.x, g.z - g.landing.z);
  const {OUT, MIDDLE} = LANDING_CIRCLE;
  const kind =
    away <= MIDDLE
      ? 'middle'
      : away <= OUT + 12 // (the wing or the pilot over the edge counts)
        ? 'circle'
        : away <= 1500
          ? 'near'
          : 'far';
  return {away, kind, airTime: g.glideTime};
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (t) => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};
const turnTo = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Tiny deterministic PRNG seeded from a giant mountain's coordinates
function seeded(giant) {
  let a =
    ((Math.round(giant.X) * 73856093) ^
      (Math.round(giant.Z) * 19349663) ^
      0x51a7c3) >>>
    0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic rising thermal columns placed across a giant mountain's
 * amphitheater, canyon flanks, and valley approach. Each thermal is
 * `{x, z, baseY, topY, radius, lift, spin, phase, style}`.
 */
export function gliderThermals(giant, ground, waterLevel = 40) {
  const rand = seeded(giant);
  const launch = giantLaunch(giant);
  const land = giantLanding(giant);
  const fx = launch.dx;
  const fz = launch.dz;
  // Left unit vector (matches forward=(sin,cos) => left=(cos,-sin) when rotated CCW)
  const lx = fz;
  const lz = -fx;
  const distToLand = Math.hypot(land.x - launch.x, land.z - launch.z);

  // Curated scenic spots along and beside the glide corridor:
  // [alongFrac of launch->land, sideOffset, radius, liftScale]
  const slots = [
    [0.42, -640 + (rand() - 0.5) * 140, 260, 1.05], // right amphitheater wall
    [0.5, 620 + (rand() - 0.5) * 140, 260, 1.05], // left amphitheater wall
    [0.66, (rand() < 0.5 ? 1 : -1) * (240 + rand() * 140), 285, 1.15], // hero canyon thermal
    // (well out to the sides of the landing circle at 1, so none of them
    // lifts you off your way in to land)
    [0.8, -1130 + (rand() - 0.5) * 180, 275, 1.0], // valley flank right
    [0.88, 1130 + (rand() - 0.5) * 180, 275, 1.0], // valley flank left
    [1.4, (rand() - 0.5) * 520, 310, 1.1], // outer valley explorer thermal
  ];

  const topCap = Math.min(GLIDE.CEILING_MAX, launch.y + 240);
  return slots.map(([frac, side, radius, liftScale], i) => {
    const along = distToLand * frac;
    const x = launch.x + fx * along + lx * side;
    const z = launch.z + fz * along + lz * side;
    const floor = Math.max(waterLevel + 10, ground(x, z));
    return {
      x,
      z,
      baseY: floor,
      topY: topCap - (i % 2) * 90,
      radius,
      lift: GLIDE.THERMAL_LIFT * liftScale,
      spin: i % 2 === 0 ? 1 : -1,
      phase: rand() * Math.PI * 2,
      style: giant.STYLE,
    };
  });
}

/**
 * Evaluates thermal updraft at (x, y, z). Returns `{strength (0..1), lift (u/s),
 * index}` for the strongest overlapping column.
 */
export function thermalLiftAt(x, y, z, thermals, out = {}) {
  let best = 0;
  let lift = 0;
  let index = -1;
  for (let i = 0; i < thermals.length; i++) {
    const th = thermals[i];
    if (y > th.topY + 120 || y < th.baseY - 40) continue;
    const d = Math.hypot(x - th.x, z - th.z);
    if (d >= th.radius) continue;
    const core = GLIDE.THERMAL_CORE;
    const radial = 1 - smooth((d / th.radius - core) / (1 - core));
    const topFade = 1 - smooth((y - (th.topY - 220)) / 260);
    // (only a breath of it near the ground, where you'd be coming in to land)
    const botFade = smooth((y - (th.baseY + 50)) / 200);
    const s = radial * topFade * botFade;
    if (s > best) {
      best = s;
      lift = th.lift * s;
      index = i;
    }
  }
  out.strength = best;
  out.lift = lift;
  out.index = index;
  return out;
}

// Hawks riding each thermal, as they do in life, round about the circle you fly
export const HAWKS = 3;
const HAWK_SPEED = 62; // units/s round the column
const HAWK_CLIMB = 45; // fastest they follow you up or down (units/s)

/** The height a thermal's hawks make for: about yours, within the column. */
export function hawkHeight(th, from, y, dt = 0) {
  const want = clamp(y + 22, Math.min(th.baseY + 180, th.topY), th.topY - 40);
  if (from === null) return want;
  return (
    from + clamp((want - from) * 0.8 * dt, -HAWK_CLIMB * dt, HAWK_CLIMB * dt)
  );
}

/** Hawk `i` of thermal `th`, its column's hawks at height `y`, at `time`. */
export function hawkPose(th, i, y, time, out) {
  const r = th.radius * (0.42 + 0.09 * i);
  const a = th.phase + i * 2.3 + (th.spin * time * HAWK_SPEED) / r;
  out.x = th.x + Math.cos(a) * r;
  out.y = y + (i - 1) * 17 + Math.sin(time * 0.5 + i * 2) * 5;
  out.z = th.z + Math.sin(a) * r;
  // Bird models look along -z, with their right wing toward +x
  out.yaw = Math.atan2(th.spin * Math.sin(a), -th.spin * Math.cos(a));
  out.bank = -th.spin * 0.42;
  // Mostly soaring on still wings, with a few beats now and then
  const beat = smooth(
    (Math.sin(time * 0.37 + i * 2.1 + th.phase) - 0.82) / 0.12
  );
  out.flap = 0.14 + Math.sin(time * 8.5 + i) * 0.4 * beat;
  return out;
}

/**
 * Subtle natural ridge lift when carving close along steep mountain slopes.
 */
export function ridgeLiftAt(x, y, z, ground) {
  const h = ground(x, z);
  const agl = y - h;
  if (agl < 12 || agl > 280) return 0;
  const span = 28;
  const gx = (ground(x + span, z) - ground(x - span, z)) / (2 * span);
  const gz = (ground(x, z + span) - ground(x, z - span)) / (2 * span);
  const slope = Math.hypot(gx, gz);
  const steep = smooth((slope - 0.38) / 0.55);
  const band = smooth((agl - 12) / 50) * (1 - smooth((agl - 130) / 150));
  return steep * band * GLIDE.RIDGE_LIFT;
}

/**
 * World origin `{x, y, z, yaw, dx, dz}` of the cliff-edge wooden launch deck
 * perched right at the precipice ahead of `giantLaunch(giant)`.
 */
export function gliderDeckOrigin(giant, ground) {
  const launch = giantLaunch(giant);
  const x = launch.x + launch.dx * GLIDE.DECK_FORWARD;
  const z = launch.z + launch.dz * GLIDE.DECK_FORWARD;
  // Anchor deck elevation to the solid terrace shoulder right behind the lip
  const bx = x - launch.dx * GLIDE.RUN_START_BACK;
  const bz = z - launch.dz * GLIDE.RUN_START_BACK;
  const y = ground(bx, bz) - 1.5;
  return {
    x,
    y,
    z,
    yaw: Math.atan2(launch.dx, launch.dz),
    dx: launch.dx,
    dz: launch.dz,
  };
}

/**
 * Initial glider state on the wooden cliff-edge launch deck of `giant`, ready
 * to break into a brisk launch run off the cliff lip.
 */
export function newGlider(giant, ground, thermals = null) {
  const launch = giantLaunch(giant);
  const land = giantLanding(giant);
  const deck = gliderDeckOrigin(giant, ground);
  const sx = deck.x - deck.dx * GLIDE.RUN_START_BACK;
  const sz = deck.z - deck.dz * GLIDE.RUN_START_BACK;
  const sy = deck.y + 1.5;
  const speed = GLIDE.RUN_SPEED_START;
  return {
    x: sx,
    y: sy,
    z: sz,
    vx: deck.dx * speed,
    vy: 0,
    vz: deck.dz * speed,
    yaw: deck.yaw, // forward is (sin(yaw), 0, cos(yaw))
    speed,
    bank: 0, // >0 = left wing down (left turn), <0 = right wing down
    pitch: 0.04,
    steer: 0,
    dive: 0,
    flare: 0,
    agl: 0,
    phase: 'run', // 'run' | 'glide' | 'flare' | 'landed'
    onWater: false, // true when skimming or floating after a water landing
    runTime: 0,
    glideTime: 0,
    runStride: 0,
    runAmp: 1, // 0..1 running stride amplitude (fades to 0 on landing stop)
    airBlend: 0, // 0 standing/running, 1 prone soaring
    landPrep: 0, // 0 prone, 1 legs swinging down for landing
    restBlend: 0, // 0 active/holding wing, 1 wing parked & standing/floating beside it
    thermal: 0, // 0..1 inside thermal core
    ridge: 0, // 0..1 ridge lift
    lift: 0, // current updraft speed (u/s)
    waterSkim: 0, // 0..1 low spray wake skimming over water
    cushioned: 0, // 0..1 cliff-wall safety cushion active
    lastThermalIndex: -1,
    thermalsCaught: 0,
    time: 0,
    dist: 0,
    maxAlt: sy,
    done: false,
    // One-frame event flags (cleared each step)
    justLaunched: false,
    justEnteredThermal: false,
    justTouchdown: false,
    // References for camera & launch ramp placement
    launch,
    deck,
    landing: land,
    thermals: thermals || gliderThermals(giant, ground),
  };
}

const _th = {strength: 0, lift: 0, index: -1};

/** What flying into something does (hit, from sweepGlider in breakables.js):
 * it slows you a little, and a mushroom's cap is springy. Never a crash. */
export function bumpGlider(g, hit) {
  if (g.phase !== 'glide' && g.phase !== 'flare') return;
  const before = g.speed;
  g.speed *= GLIDE.KEEP[hit] ?? GLIDE.KEEP.tree;
  if (g.phase !== 'glide') return;
  g.speed = Math.max(g.speed, Math.min(before, GLIDE.SPEED_FLARE * 0.8));
  g.bumped = (g.bumped || 0) + before - g.speed;
  if (hit === 'mushroom') g.vy = Math.max(g.vy, GLIDE.SPRING);
}

/**
 * Advances hang glider `g` by `dt` seconds with `input = {steer, dive, flare}`
 * where `steer` is -1 (right) to +1 (left), `dive` is 0..1, and `flare` is 0..1.
 */
export function stepGlider(
  g,
  dt,
  input,
  giant,
  ground,
  thermals = g.thermals,
  waterLevel = 40
) {
  g.justLaunched = false;
  g.justEnteredThermal = false;
  g.justTouchdown = false;

  const totalDt = clamp(dt, 0, 0.12);
  if (totalDt <= 0) return g;

  const steps = Math.max(1, Math.ceil(totalDt / GLIDE.STEP));
  const h = totalDt / steps;
  const inSteer = clamp(input?.steer ?? 0, -1, 1);
  const inDive = clamp(input?.dive ?? 0, 0, 1);
  const inFlare = clamp(input?.flare ?? 0, 0, 1);

  for (let s = 0; s < steps; s++) {
    stepOnce(g, h, inSteer, inDive, inFlare, ground, thermals, waterLevel);
  }
  return g;
}

function stepOnce(
  g,
  dt,
  inSteer,
  inDive,
  inFlare,
  ground,
  thermals,
  waterLevel
) {
  g.time += dt;
  g.steer += (inSteer - g.steer) * (1 - Math.exp(-dt * 9));
  g.dive += (inDive - g.dive) * (1 - Math.exp(-dt * 7));
  g.flare += (inFlare - g.flare) * (1 - Math.exp(-dt * 7));

  if (g.phase === 'landed') {
    g.vx *= Math.exp(-dt * 10);
    g.vz *= Math.exp(-dt * 10);
    g.vy = 0;
    g.y = g.onWater ? waterLevel : Math.max(waterLevel + 1, ground(g.x, g.z));
    g.speed = Math.hypot(g.vx, g.vz);
    g.bank += (0 - g.bank) * (1 - Math.exp(-dt * 6));
    g.pitch += (0 - g.pitch) * (1 - Math.exp(-dt * 6));
    g.airBlend += (0 - g.airBlend) * (1 - Math.exp(-dt * 8));
    g.landPrep += (1 - g.landPrep) * (1 - Math.exp(-dt * 8));
    g.runAmp += (0 - g.runAmp) * (1 - Math.exp(-dt * 9));
    g.restBlend += (1 - g.restBlend) * (1 - Math.exp(-dt * 2.8));
    g.thermal = g.ridge = g.lift = g.waterSkim = g.cushioned = 0;
    g.agl = 0;
    g.done = true;
    return;
  }

  // --- PHASE 1: BRISK LAUNCH RUN DOWN THE CLIFF DECK ---
  if (g.phase === 'run') {
    g.runTime += dt;
    const prog = clamp(g.runTime / GLIDE.RUN_TIME, 0, 1);
    const accel = smooth(prog);
    g.speed =
      GLIDE.RUN_SPEED_START +
      (GLIDE.RUN_SPEED_END - GLIDE.RUN_SPEED_START) * accel;
    // Slight directional trim allowed even on the deck
    g.yaw = turnTo(g.yaw + g.steer * 0.25 * dt);
    const fx = Math.sin(g.yaw);
    const fz = Math.cos(g.yaw);
    g.vx = fx * g.speed;
    g.vz = fz * g.speed;
    g.x += g.vx * dt;
    g.z += g.vz * dt;
    g.dist += g.speed * dt;
    g.runStride += dt * (4.5 + accel * 6.5);
    g.runAmp = 1;
    g.restBlend = 0;
    g.onWater = false;

    // Follow the gently sloping timber deck straight to the cliff lip
    const alongLip =
      (g.x - g.deck.x) * g.deck.dx + (g.z - g.deck.z) * g.deck.dz;
    const deckDrop = Math.max(0, alongLip + GLIDE.RUN_START_BACK) * 0.085;
    const deckY = g.deck.y + 1.5 - deckDrop;
    const floorY = ground(g.x, g.z);
    g.y = Math.max(floorY + 0.2, deckY);
    g.agl = Math.max(0, g.y - floorY);
    g.vy = -g.speed * 0.085;
    g.bank = g.steer * 0.08;
    g.pitch = 0.08 - prog * 0.06;
    g.airBlend = smooth((prog - 0.68) / 0.32) * 0.4;
    g.landPrep = 1 - g.airBlend;

    // Liftoff right off the cantilevered deck lip into open cliff air
    if (prog >= 1 || alongLip >= 15) {
      g.phase = 'glide';
      g.glideTime = 0;
      g.vy = 8.5; // joyful wing catch as air fills the delta sail
      g.justLaunched = true;
    }
    return;
  }

  // --- PHASE 3: SOFT FOOT-JOG OR WATER-SKIM LANDING FLARE ---
  if (g.phase === 'flare') {
    const fx = Math.sin(g.yaw);
    const fz = Math.cos(g.yaw);
    const decel = g.onWater ? GLIDE.FLARE_DECEL * 1.15 : GLIDE.FLARE_DECEL;
    g.speed = Math.max(0, g.speed - decel * dt);
    g.vx = fx * g.speed;
    g.vz = fz * g.speed;
    g.x += g.vx * dt;
    g.z += g.vz * dt;
    g.dist += g.speed * dt;
    const rawFloor = ground(g.x, g.z);
    if (g.onWater && rawFloor > waterLevel + 1.2) {
      // Skimmed smoothly onto a shoreline beach
      g.onWater = false;
    }
    g.y = g.onWater ? waterLevel : Math.max(waterLevel + 1, rawFloor);
    g.vy = 0;
    g.agl = 0;
    if (g.onWater) {
      g.runAmp = 0;
      g.waterSkim = smooth(g.speed / 28);
    } else {
      g.runStride += dt * (g.speed * 0.14);
      g.runAmp = smooth(g.speed / 26);
      g.waterSkim = 0;
    }
    g.restBlend = 0;
    g.bank += (0 - g.bank) * (1 - Math.exp(-dt * 8));
    const flarePitch = g.onWater ? 0.06 * g.waterSkim : 0.14 * g.runAmp;
    g.pitch += (flarePitch - g.pitch) * (1 - Math.exp(-dt * 7));
    g.airBlend += (0 - g.airBlend) * (1 - Math.exp(-dt * 9));
    g.landPrep = 1;
    g.thermal = g.ridge = g.lift = g.cushioned = 0;
    if (g.speed <= 3.5) {
      g.speed = 0;
      g.vx = g.vz = 0;
      g.waterSkim = 0;
      g.phase = 'landed';
      g.done = true;
    }
    return;
  }

  // --- PHASE 2: SOARING GLIDE ---
  g.glideTime += dt;
  g.runAmp = 0;
  g.restBlend = 0;
  g.onWater = false;
  // Smooth bank-to-turn steering
  const targetBank = g.steer * GLIDE.MAX_BANK;
  g.bank += (targetBank - g.bank) * (1 - Math.exp(-dt * GLIDE.BANK_EASE));
  const turnRate = GLIDE.TURN_RATE * (1 + GLIDE.THERMAL_TURN * g.thermal);
  g.yaw = turnTo(g.yaw + Math.sin(g.bank) * turnRate * dt);

  let fx = Math.sin(g.yaw);
  let fz = Math.cos(g.yaw);
  const lx = fz; // screen-left of forward
  const lz = -fx;

  // Airspeed & trim: dive builds speed, flare floats slow
  let targetSpeed = GLIDE.SPEED_CRUISE;
  let baseSink = GLIDE.SINK_CRUISE;
  let targetPitch = GLIDE.PITCH_CRUISE;
  if (g.dive > 0.001) {
    targetSpeed += (GLIDE.SPEED_DIVE - GLIDE.SPEED_CRUISE) * g.dive;
    baseSink += (GLIDE.SINK_DIVE - GLIDE.SINK_CRUISE) * g.dive;
    targetPitch += (GLIDE.PITCH_DIVE - GLIDE.PITCH_CRUISE) * g.dive;
  }
  if (g.flare > 0.001) {
    targetSpeed += (GLIDE.SPEED_FLARE - GLIDE.SPEED_CRUISE) * g.flare;
    baseSink += (GLIDE.SINK_FLARE - GLIDE.SINK_CRUISE) * g.flare;
    targetPitch += (GLIDE.PITCH_FLARE - GLIDE.PITCH_CRUISE) * g.flare;
  }
  const bankFrac = Math.abs(g.bank) / GLIDE.MAX_BANK;
  baseSink += GLIDE.BANK_SINK * bankFrac * bankFrac;

  // Natural thermals & cliff ridge lift
  thermalLiftAt(g.x, g.y, g.z, thermals, _th);
  const ridgeUp = ridgeLiftAt(g.x, g.y, g.z, ground);
  const prevThermal = g.thermal;
  g.thermal += (_th.strength - g.thermal) * (1 - Math.exp(-dt * 4.5));
  g.ridge += (ridgeUp / GLIDE.RIDGE_LIFT - g.ridge) * (1 - Math.exp(-dt * 4));
  if (_th.strength > 0.25 && prevThermal <= 0.25) {
    g.justEnteredThermal = true;
    if (_th.index !== g.lastThermalIndex) {
      g.lastThermalIndex = _th.index;
      g.thermalsCaught += 1;
    }
  }

  // Soft ceiling cushion so thermals never push above the cloud deck
  const ceilingFade = 1 - smooth((g.y - (GLIDE.CEILING_MAX - 160)) / 180);
  const rawLift = (_th.lift + ridgeUp) * ceilingFade;
  g.lift = rawLift;

  // --- ZERO-CRASH CLIFF WALL CUSHION ---
  // Look ahead along flight path; if a sheer cliff wall rises into our nose,
  // smoothly bank away toward the lower side and add buoyant slope lift.
  const hHere = ground(g.x, g.z);
  const hAhead1 = ground(g.x + fx * 46, g.z + fz * 46);
  const hAhead2 = ground(g.x + fx * 115, g.z + fz * 115);
  const wallSlope = Math.max((hAhead1 - hHere) / 46, (hAhead2 - hHere) / 115);
  const wallNear = Math.max(
    hAhead1 + GLIDE.CLIFF_MARGIN + 10 - g.y,
    hAhead2 + GLIDE.CLIFF_MARGIN - g.y
  );
  let cushionLift = 0;
  let cushionActive = 0;
  if (wallNear > 0 && wallSlope > 0.45) {
    cushionActive = clamp(wallNear / 36, 0, 1);
    const hLeft = ground(g.x + fx * 55 + lx * 48, g.z + fz * 55 + lz * 48);
    const hRight = ground(g.x + fx * 55 - lx * 48, g.z + fz * 55 - lz * 48);
    const escapeDir = hLeft <= hRight ? 1 : -1;
    g.yaw = turnTo(g.yaw + escapeDir * cushionActive * 2.35 * dt);
    g.bank += (escapeDir * 0.52 - g.bank) * (1 - Math.exp(-dt * 7));
    fx = Math.sin(g.yaw);
    fz = Math.cos(g.yaw);
    cushionLift = cushionActive * 48;
  }
  g.cushioned += (cushionActive - g.cushioned) * (1 - Math.exp(-dt * 6));

  // --- GROUND & WATER PROXIMITY ---
  const dryLand = hHere > waterLevel + 2;
  const surfaceY = Math.max(waterLevel, hHere);
  const agl = Math.max(0, g.y - surfaceY);
  g.agl = agl;

  // Sparkling spray mist when swooping low over open water before splashdown
  let skim = 0;
  if (!dryLand && agl < GLIDE.WATER_SKIM_HEIGHT + 12) {
    skim = 1 - smooth(agl / (GLIDE.WATER_SKIM_HEIGHT + 12));
  }
  g.waterSkim += (skim - g.waterSkim) * (1 - Math.exp(-dt * 6));

  // Gentle auto-flare cushion in the last 16 m above land or water so every
  // touchdown and splashdown is plush and soft even out of a steep dive
  if (agl < 16 && g.glideTime >= GLIDE.LIFTOFF_GRACE) {
    const autoFlare = 1 - smooth(agl / 16);
    baseSink *= 1 - autoFlare * 0.58;
    targetSpeed = Math.min(targetSpeed, 76 - autoFlare * 18);
    targetPitch = Math.max(targetPitch, autoFlare * 0.2);
  }

  // Integrate velocity & position
  const high = smooth((agl - 20) / 60); // no swooping up out of a landing
  const slowing = targetSpeed < g.speed;
  const quick = slowing ? 2.6 + (GLIDE.SPEED_BLEED - 2.6) * high : 2.6;
  const before = g.speed;
  g.speed += (targetSpeed - g.speed) * (1 - Math.exp(-dt * quick));
  // (speed knocked off you comes back by itself, not by sinking for it)
  const back = clamp(g.speed - before, 0, g.bumped || 0);
  g.bumped = (g.bumped || 0) - back;
  const swoop = (GLIDE.SWOOP * high * (before + back - g.speed)) / dt;
  const targetVy = -baseSink + rawLift + cushionLift + swoop * ceilingFade;
  g.vy += (targetVy - g.vy) * (1 - Math.exp(-dt * 3.8));
  g.vx = fx * g.speed;
  g.vz = fz * g.speed;
  g.x += g.vx * dt;
  g.y += g.vy * dt;
  g.z += g.vz * dt;
  g.dist += g.speed * dt;
  if (g.y > g.maxAlt) g.maxAlt = g.y;

  // Visual pitch tilts smoothly with climb/sink and dive/flare
  const climbPitch = clamp(g.vy * 0.008, -0.14, 0.3);
  g.pitch += (targetPitch + climbPitch - g.pitch) * (1 - Math.exp(-dt * 4.5));

  // Check ground or water clearance after step
  const nextFloor = ground(g.x, g.z);
  const nextDry = nextFloor > waterLevel + 2;
  const nextSurface = Math.max(waterLevel, nextFloor);
  g.agl = Math.max(0, g.y - nextSurface);

  // Pilot pose blends: prone in flight, swinging legs down near landing
  const prepScale = nextDry ? 1 : 0.55;
  const wantPrep =
    g.glideTime >= GLIDE.LIFTOFF_GRACE && g.agl < GLIDE.LAND_PREP_AGL
      ? prepScale * (1 - smooth((g.agl - 4) / (GLIDE.LAND_PREP_AGL - 4)))
      : 0;
  g.landPrep += (wantPrep - g.landPrep) * (1 - Math.exp(-dt * 5.5));
  g.airBlend += (1 - g.landPrep - g.airBlend) * (1 - Math.exp(-dt * 5.5));

  if (g.glideTime >= GLIDE.LIFTOFF_GRACE) {
    if (!nextDry) {
      if (g.y <= waterLevel + GLIDE.TOUCHDOWN_AGL) {
        // Soft water splashdown: hydroplane skim cleanly to a floating stop
        g.y = waterLevel;
        g.vy = 0;
        g.agl = 0;
        g.onWater = true;
        g.phase = 'flare';
        g.speed = Math.min(g.speed, 44);
        g.waterSkim = 1;
        g.justTouchdown = true;
      }
    } else {
      const span = 10;
      const sx =
        (ground(g.x + span, g.z) - ground(g.x - span, g.z)) / (2 * span);
      const sz =
        (ground(g.x, g.z + span) - ground(g.x, g.z - span)) / (2 * span);
      const slope = Math.hypot(sx, sz);
      if (slope > 0.65 && g.y < nextFloor + 12) {
        // Steep upper cliff wall: buoy cleanly above the rock contour
        g.y = nextFloor + 12;
        g.vy = Math.max(14, g.vy + 12);
        g.agl = 12;
        g.cushioned = 1;
      } else if (g.y <= nextFloor + GLIDE.TOUCHDOWN_AGL) {
        // Smooth dry-land touchdown!
        g.y = nextFloor;
        g.vy = 0;
        g.agl = 0;
        g.onWater = false;
        g.phase = 'flare';
        g.speed = Math.min(g.speed, 46);
        g.justTouchdown = true;
      }
    }
  }
}
