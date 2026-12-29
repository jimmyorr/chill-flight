// --- BOTS: FLIGHT LOGIC ---
// Pure math for the bots that fill empty seats when flying together
// (multiplayer.js runs them): a loose wingman out of games, and a beatable
// chaser or runner in tag. No three.js or DOM, so scripts/test-bots.js can
// run it in Node.
//
// A bot is {x, y, z, heading, pitch, bank, speed, vs, ...}: heading as the
// game uses it (0 flies north, -z), speed in units a second (a unit a second
// reads as a knot). Drawn with rotation (pitch, heading, bank) in 'YXZ'
// order, like the traffic planes.
import {forwardOf, headingToward} from './traffic-logic.js';
import {nearestRoad, roadAim, roadAlong, roadSpot} from './race-logic.js';
import {AVOID, KEEP, avoidStep, fadePush, keepClear} from './bumps-logic.js';

export const BOT_PLANES = ['biplane', 'seaplane', 'twin', 'jet'];

// Where each bot flies off its leader's wing: units to the right, behind
// and above
// (close enough to show in the chase camera's view)
export const WING_SLOTS = [
  {side: -70, back: 15, up: 8},
  {side: 70, back: 15, up: 8},
  {side: -140, back: 45, up: 34},
];
// Further than this from the leader, a bot is put back on their wing (a
// warp, a reconnect); within it, it catches up at full speed
export const REJOIN_DISTANCE = 6000;
// The leader slower than this (parked, taxiing): bots circle overhead
export const PARKED_SPEED = 30;
export const ORBIT_RADIUS = 380;
export const ORBIT_HEIGHT = 160;

// Driving (a round of tag in buggies): beside the leader, turning no faster
// than TURN (rad/s). Ground steeper than MAX_GRADE (rise over run) along
// the way ahead is steered around; at WALL_GRADE it stops a buggy dead.
// Held up for STUCK_AFTER seconds, a bot turns toward the most open ground
// for ESCAPE_FOR seconds; having got less than RESCUE_DISTANCE in
// RESCUE_AFTER seconds of trying, it asks to be put back beside its leader
// (needsRescue)
export const DRIVE_SLOTS = [
  {side: -24, back: 14},
  {side: 24, back: 14},
  {side: -12, back: 45},
];
export const DRIVE = {
  TURN: 1.1,
  MAX_GRADE: 0.7,
  WALL_GRADE: 1.2,
  PROBES: [30, 70, 120],
  STEP: 0.35,
  STUCK_SPEED: 10,
  STUCK_AFTER: 2,
  ESCAPE_FOR: 2.5,
  RESCUE_AFTER: 8,
  RESCUE_DISTANCE: 250,
  PARK_RADIUS: 30,
};

// Never closer to the ground (or water) than this, and keep this much
// clearance along the way ahead
export const MIN_CLEARANCE = 20;
const WING_CLEARANCE = 45;
const CHASE_CLEARANCE = 35;
const DUCK_CLEARANCE = 55;
const LOOK_AHEAD = 1800;
const SCAN_STEP = 150;
const CLIMB_SLOPE = 0.2;
// Seconds between looks ahead at the ground
const SCAN_INTERVAL = 0.2;

// Handling: turn rates (rad/s) a little under a player's (about 1 rad/s in
// a firm bank), so a player can always out-turn a bot
const WING_TURN = 0.9;
// Flying with you (out of games) it can turn this hard, to keep up
const COMPANY_TURN = 1.4;
// Seconds the wing spot lags the leader's heading by
const FORM_LAG = 0.6;
// Up to this much higher (units) while the leader turns toward its side
const STACK_UP = 45;
// The leader pitched further than this (rad) is looping
const LOOPING_PITCH = 1.15;
// ...and as hard as this bending clear of someone (bot.keep)
const KEEP_TURN = 1.6;
export const CHASE_TURN = 0.62;
export const PURSUIT_CHASE_TURN = 0.84;
const RUN_TURN = 0.6;
// The chaser reacts to where its target is going with this much lag (s)
const CHASE_REACTION = 0.42;
const PURSUIT_CHASE_REACTION = 0.25;
const MAX_BANK = 0.75;
const ROLL_IN = 0.3;
const MAX_CLIMB = 60;
const MAX_SINK = 45;
const ACCEL = 45; // units/s² fallback when ctx.accel is not provided
const MIN_SPEED = 90;

// In tag, as fractions of the bot's top speed (whoever's it is 15% faster
// on top, multiplayer-logic.js): a bot runner can be caught, and a bot
// chaser puts real pressure on turning players
export const CHASE_SPEED = 0.95;
export const PURSUIT_CHASE_SPEED = 1.0;
export const RUN_SPEED = 0.88;
export const PURSUIT_RUN_SPEED = 0.96;
// The same in a buggy pursuit: a player's buggy rarely holds top speed over
// rough ground and turns far wider at speed, so bot cops stay a bit under
// it (with the cop boost) and a bot runner can be run down
export const PURSUIT_DRIVE_CHASE_SPEED = 0.88;
// ...rising to this from PURSUIT_BAND_NEAR to PURSUIT_BAND_FAR behind the
// runner (about 1.05 of a player's top with the cop boost), so the cops
// always reel a runner back in and stay on their tail, but only bust one
// who slips up (rubber-banding, as in Hot Pursuit)
export const PURSUIT_DRIVE_CATCHUP_SPEED = 0.98;
const PURSUIT_BAND_NEAR = 300;
const PURSUIT_BAND_FAR = 800;

/** A bot cop's share of top speed in a buggy pursuit, `gap` behind. */
export function pursuitDriveChase(gap) {
  const t = clamp(
    (gap - PURSUIT_BAND_NEAR) / (PURSUIT_BAND_FAR - PURSUIT_BAND_NEAR),
    0,
    1
  );
  return (
    PURSUIT_DRIVE_CHASE_SPEED +
    (PURSUIT_DRIVE_CATCHUP_SPEED - PURSUIT_DRIVE_CHASE_SPEED) * t
  );
}
// Plane cops rubber-band too: PURSUIT_CHASE_SPEED close in, rising to
// PURSUIT_FLY_CATCHUP_SPEED from PURSUIT_FLY_NEAR to PURSUIT_FLY_FAR behind
// (about 1.23 of a player's top with the cop boost), so a pack left behind
// by the dash to the crate, or shaken off, is back on the runner's tail in
// well under a round
export const PURSUIT_FLY_CATCHUP_SPEED = 1.16;
const PURSUIT_FLY_NEAR = 250;
const PURSUIT_FLY_FAR = 1000;

/** A bot cop's share of top speed in a plane pursuit, `gap` behind. */
export function pursuitFlyChase(gap) {
  const t = clamp(
    (gap - PURSUIT_FLY_NEAR) / (PURSUIT_FLY_FAR - PURSUIT_FLY_NEAR),
    0,
    1
  );
  return (
    PURSUIT_CHASE_SPEED + (PURSUIT_FLY_CATCHUP_SPEED - PURSUIT_CHASE_SPEED) * t
  );
}
export const PURSUIT_DRIVE_RUN_SPEED = 0.86;
// Bot cops' speed while a new runner has their head start after a bust
export const PURSUIT_GRACE_EASE = 0.88;
// Other bots count as this many times further off when picking who to
// chase, so bots go after people
const BOT_TARGET_WEIGHT = 3;
// A chase that hasn't got any closer for this long switches to someone else
export const CHASE_GIVE_UP = 30;
// Runners score for staying near whoever's it (multiplayer-logic.js: most
// within 583 units, some out to 1555), so a bot runner hangs about at
// HOVER_NEAR in daring spells and HOVER_FAR in wary ones, circling, and
// runs for it (ducking low) once the chaser's within FLEE_DISTANCE
export const HOVER_NEAR = 420;
export const HOVER_FAR = 1050;
export const FLEE_DISTANCE = 260;
const DARE_FOR = 12;
const WARY_FOR = 9;
const REGROUP_DISTANCE = 1500;
// Every MISTAKE_EVERY seconds or so a runner dawdles for MISTAKE_FOR
const MISTAKE_EVERY = 25;
const MISTAKE_FOR = 3;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// The bot's spot on its leader's wing, in the world
export function wingSpot(leader, slot) {
  const s = WING_SLOTS[slot % WING_SLOTS.length];
  const f = forwardOf(leader.heading);
  // To the right of the leader's heading
  const rx = -f.z;
  const rz = f.x;
  return {
    x: leader.x + rx * s.side - f.x * s.back,
    y: leader.y + s.up,
    z: leader.z + rz * s.side - f.z * s.back,
  };
}

// The bot's spot beside its leader when driving, on the ground
export function driveSpot(leader, slot) {
  const s = DRIVE_SLOTS[slot % DRIVE_SLOTS.length];
  const f = forwardOf(leader.heading);
  return {
    x: leader.x - f.z * s.side - f.x * s.back,
    y: leader.y,
    z: leader.z + f.x * s.side - f.z * s.back,
  };
}

/**
 * Where a runner waits when a game of tag starts: fanned out ahead of
 * whoever's it (as players are, multiplayer.js flyTo), slot 0 to the left,
 * 1 to the right, 2 further out in the middle.
 */
export function fanSpot(it, slot) {
  const f = forwardOf(it.heading);
  const side = [-80, 80, 0][slot % 3];
  const ahead = slot % 3 === 2 ? 320 : 260;
  return {
    x: it.x - f.z * side + f.x * ahead,
    y: it.y + 15,
    z: it.z + f.x * side + f.z * ahead,
  };
}

/**
 * Where a police pursuer lines up when a pursuit round starts: fanned out
 * behind the fugitive (`runner`) in hot pursuit, facing their heading.
 */
export function pursuitSpot(runner, slot) {
  const f = forwardOf(runner.heading);
  const side = [-75, 75, 0][slot % 3];
  const behind = slot % 3 === 2 ? 340 : 280;
  return {
    x: runner.x - f.z * side - f.x * behind,
    y: runner.y + 15,
    z: runner.z + f.x * side - f.z * behind,
  };
}

/** A bot on `leader`'s wing, flying their way. */
export function newBot(slot, leader, plane) {
  const spot = wingSpot(leader, slot);
  return {
    slot,
    plane,
    x: spot.x,
    y: spot.y,
    z: spot.z,
    heading: leader.heading,
    pitch: 0,
    bank: 0,
    speed: Math.max(MIN_SPEED, leader.speed || 0),
    vs: 0,
    age: 0,
    chaseId: null,
    chaseFor: 0,
    chaseBest: Infinity,
    aim: null,
    stuckFor: 0,
    escapeFor: 0,
    escapeHeading: 0,
    needsRescue: false,
    mistakeAt: MISTAKE_EVERY * (0.6 + 0.4 * slot),
  };
}

/** Puts a bot back on its leader's wing (after a warp, or stuck). */
export function rejoin(bot, leader, driving = false) {
  const spot = driving
    ? driveSpot(leader, bot.slot)
    : wingSpot(leader, bot.slot);
  Object.assign(bot, {
    x: spot.x,
    y: spot.y,
    z: spot.z,
    heading: leader.heading,
    speed: Math.max(MIN_SPEED, leader.speed || 0),
    vs: 0,
    aim: null,
    stuckFor: 0,
    escapeFor: 0,
    needsRescue: false,
    window: null,
    form: null,
    formY: null,
    stack: 0,
    turn: 0,
    keep: null,
  });
}

// The lowest height to fly at here: clear of the ground (or the water) by
// `clearance`, and of the ground ahead, at a climb it can make
export function floorAhead(bot, elevationAt, waterLevel, clearance) {
  const f = forwardOf(bot.heading);
  let floor = -Infinity;
  for (let d = 0; d <= LOOK_AHEAD; d += SCAN_STEP) {
    const ground = Math.max(
      elevationAt(bot.x + f.x * d, bot.z + f.z * d),
      waterLevel
    );
    floor = Math.max(floor, ground + clearance - d * CLIMB_SLOPE);
  }
  return floor;
}

// floorAhead, looked up every SCAN_INTERVAL
function floorFor(bot, ctx, clearance) {
  bot.floors ??= {};
  if (!(clearance in bot.floors)) {
    bot.floors[clearance] = floorAhead(
      bot,
      ctx.elevationAt,
      ctx.waterLevel,
      clearance
    );
  }
  return bot.floors[clearance];
}

// Turns toward `heading` at up to `maxTurn` rad/s, banking into it. A
// buggy turns no faster than DRIVE.TURN, around ground too steep to drive,
// or off toward open ground while it frees itself (drive)
function steer(bot, ctx, dt, heading, maxTurn) {
  if (ctx.driving) {
    heading = driveHeading(bot, ctx, heading);
    maxTurn = Math.min(maxTurn, DRIVE.TURN);
    // In pursuit, no tighter than a player's buggy turns at this speed
    if (ctx.tag?.pursuit) maxTurn = Math.min(maxTurn, driveYawLimit(bot.speed));
  }
  // Bending away from anyone about to come too close (bot.keep)
  const k = bot.keep;
  if (k && !ctx.driving) {
    const away = headingToward(0, 0, k.x, k.z);
    const off = wrapAngle(away - heading);
    heading = wrapAngle(
      heading + clamp(off, -KEEP.BEND, KEEP.BEND) * k.urgency
    );
    maxTurn = Math.max(maxTurn, KEEP_TURN * k.urgency);
  }
  const err = wrapAngle(heading - bot.heading);
  const pursuitCop = Boolean(ctx.tag?.pursuit && ctx.tag.it && !ctx.driving);
  const gain = pursuitCop ? 1.9 : 1.5;
  let rate = clamp(err * gain, -maxTurn, maxTurn);
  // Flying, it rolls into and out of a turn over ROLL_IN seconds rather
  // than snapping to a new turn rate
  if (!ctx.driving) {
    const rollIn = pursuitCop ? 0.22 : ROLL_IN;
    rate =
      (bot.turn || 0) + (rate - (bot.turn || 0)) * Math.min(1, dt / rollIn);
  }
  bot.heading = wrapAngle(bot.heading + rate * dt);
  bot.turn = rate;
  const bank = ctx.driving
    ? clamp(rate * 0.08, -0.1, 0.1)
    : clamp(rate * 0.9, -MAX_BANK, MAX_BANK);
  bot.bank += (bank - bot.bank) * Math.min(1, dt * 3);
}

// The fastest a player's buggy turns at `speed` (rad/s): its yaw-rate and
// cornering-grip caps, never wider than its widest turn
// (ChillFlightLogic.BUGGY_DRIVE MAX_YAW_RATE, MAX_CORNERING, MAX_TURN_RADIUS)
export function driveYawLimit(speed) {
  const v = Math.max(1, Math.abs(speed));
  return Math.max(Math.min(1.15, 115 / v), v / 500);
}

// Moves the bot along at speed `speed`: flying, climbing toward height `y`
// but `clearance` over the ground ahead; or driving
function move(bot, dt, ctx, y, speed, clearance) {
  if (ctx.driving) drive(bot, dt, ctx, speed);
  else fly(bot, dt, ctx, y, speed, floorFor(bot, ctx, clearance));
}

// Climbing or diving toward height `y` at `gain` of the gap a second, but
// no faster than `climb` and `sink` (units/s)
function fly(bot, dt, ctx, y, speed, floor, steep = null) {
  let {climb = MAX_CLIMB, sink = MAX_SINK, gain = 0.8} = steep || {};
  // Keeping clear (bot.keep): up or down away, and easing off behind
  // someone close ahead (or pressing on ahead of someone close behind)
  const k = bot.keep;
  if (k) {
    y =
      (k.y > 0 ? Math.max(y, bot.y) : Math.min(y, bot.y)) +
      k.y * KEEP.LIFT * k.urgency;
    gain = Math.max(gain, 0.8 + 1.7 * k.urgency);
    climb = Math.max(climb, MAX_CLIMB + 40 * k.urgency);
    sink = Math.max(sink, MAX_SINK + 40 * k.urgency);
    const ease = k.ahead > 0 ? 1 - 0.3 * k.urgency : 1 + 0.12 * k.urgency;
    speed = Math.max(MIN_SPEED * 0.8, speed * ease);
  }
  const accel = ctx.accel ?? Math.max(ACCEL, (ctx.topSpeed || 280) * 0.11);
  bot.speed += clamp(speed - bot.speed, -accel * dt, accel * dt);
  const f = forwardOf(bot.heading);
  bot.x += f.x * bot.speed * dt;
  bot.z += f.z * bot.speed * dt;
  const want = clamp((Math.max(y, floor) - bot.y) * gain, -sink, climb);
  bot.vs += (want - bot.vs) * Math.min(1, dt * 2.5);
  const ground = Math.max(ctx.elevationAt(bot.x, bot.z), ctx.waterLevel);
  bot.y = Math.max(bot.y + bot.vs * dt, ground + MIN_CLEARANCE);
  bot.pitch = Math.atan2(bot.vs, Math.max(1, bot.speed));
}

// The steepest rise or fall (rise over run) along `heading` over the
// probes ahead
function gradeAlong(bot, ctx, heading) {
  const f = forwardOf(heading);
  let prev = ctx.surfaceAt(bot.x, bot.z, bot.y);
  let prevD = 0;
  let worst = 0;
  for (const d of DRIVE.PROBES) {
    const h = ctx.surfaceAt(bot.x + f.x * d, bot.z + f.z * d, prev);
    worst = Math.max(worst, Math.abs(h - prev) / (d - prevD));
    prev = h;
    prevD = d;
  }
  return worst;
}

// The way a buggy at {x, y, z} wanting to go `want` drives: off toward open
// ground while it frees itself (watchStuck), else the nearest heading clear
// of steep ground (ctx.surfaceAt). Also drives the player's buggy on
// autopilot (autopilot-logic.js)
export function driveHeading(bot, ctx, want) {
  return bot.escapeFor > 0 ? bot.escapeHeading : clearHeading(bot, ctx, want);
}

// Lets a bot's cached looks at the ground ahead go stale every
// SCAN_INTERVAL, so they're looked at again
export function scanTick(bot, dt) {
  bot.scanIn = (bot.scanIn ?? 0) - dt;
  if (bot.scanIn <= 0) {
    bot.scanIn = SCAN_INTERVAL;
    bot.floors = null;
  }
}

// The heading nearest `want` that's clear of steep ground, looked up every
// SCAN_INTERVAL; with none, the least steep way round
function clearHeading(bot, ctx, want) {
  const c = bot.clear;
  if (c && bot.floors && Math.abs(wrapAngle(c.want - want)) < 0.15) {
    return c.heading;
  }
  bot.floors ??= {};
  let heading = null;
  let best = Infinity;
  let bestHeading = want;
  for (let i = 0; i <= 8 && heading === null; i++) {
    for (const sign of i ? [1, -1] : [1]) {
      const h = wrapAngle(want + sign * i * DRIVE.STEP);
      const g = gradeAlong(bot, ctx, h);
      if (g <= DRIVE.MAX_GRADE) {
        heading = h;
        break;
      }
      if (g < best) {
        best = g;
        bestHeading = h;
      }
    }
  }
  bot.clear = {want, heading: heading ?? bestHeading};
  return bot.clear.heading;
}

// Drives the bot along the ground at up to `speed`, slowing uphill and
// stopped by a wall; keeps count of how long it's been held up
function drive(bot, dt, ctx, speed) {
  const f = forwardOf(bot.heading);
  const here = ctx.surfaceAt(bot.x, bot.z, bot.y);
  const ahead = ctx.surfaceAt(bot.x + f.x * 6, bot.z + f.z * 6, here);
  const grade = (ahead - here) / 6;
  const wall = grade > DRIVE.WALL_GRADE;
  const want = wall
    ? 0
    : grade > 0
      ? speed * clamp(1 - grade / DRIVE.WALL_GRADE, 0.25, 1)
      : speed;
  const brake = want < bot.speed ? ACCEL * 2 : ACCEL;
  bot.speed += clamp(want - bot.speed, -brake * dt, brake * dt);
  if (wall) bot.speed = 0;
  bot.x += f.x * bot.speed * dt;
  bot.z += f.z * bot.speed * dt;
  bot.y = ctx.surfaceAt(bot.x, bot.z, here);
  bot.vs = 0;
  bot.pitch += (Math.atan(grade) - bot.pitch) * Math.min(1, dt * 6);
  watchStuck(bot, ctx, dt, speed);
  // Gone almost nowhere in RESCUE_AFTER seconds of trying (boxed in,
  // circling a pit): put it back
  const w = (bot.window ??= {x: bot.x, z: bot.z, t: 0, trying: 0});
  w.t += dt;
  if (speed > 30) w.trying += dt;
  if (w.t >= DRIVE.RESCUE_AFTER) {
    const moved = Math.hypot(bot.x - w.x, bot.z - w.z);
    if (w.trying > w.t * 0.8 && moved < DRIVE.RESCUE_DISTANCE) {
      bot.needsRescue = true;
    }
    bot.window = null;
  }
}

// A buggy wanting to go at `speed` but going slower than STUCK_SPEED (its
// bot.speed) for STUCK_AFTER seconds turns toward the most open ground for
// ESCAPE_FOR seconds (driveHeading)
export function watchStuck(bot, ctx, dt, speed) {
  if (speed > 30 && bot.speed < DRIVE.STUCK_SPEED) bot.stuckFor += dt;
  else bot.stuckFor = Math.max(0, bot.stuckFor - dt * 2);
  bot.escapeFor = Math.max(0, bot.escapeFor - dt);
  if (bot.stuckFor > DRIVE.STUCK_AFTER && bot.escapeFor === 0) {
    let best = Infinity;
    for (let i = 0; i < 12; i++) {
      const h = bot.heading + Math.PI / 2 + (i * Math.PI) / 6;
      const g = gradeAlong(bot, ctx, h);
      if (g < best) {
        best = g;
        bot.escapeHeading = wrapAngle(h);
      }
    }
    bot.escapeFor = DRIVE.ESCAPE_FOR;
  }
}

function distance2d(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

// Out of games: keeps its spot on the leader's wing, catching up when
// behind; over a parked leader, circles overhead
function stepWingman(bot, dt, ctx) {
  const {leader} = ctx;
  if (ctx.driving) {
    stepDrivingWingman(bot, dt, ctx);
    return;
  }
  if (leader.speed < PARKED_SPEED) {
    const r = ORBIT_RADIUS + bot.slot * 90;
    const around = Math.atan2(bot.x - leader.x, bot.z - leader.z);
    // Aim a little round the circle from where it is now (anticlockwise
    // from above) and pulled in or out toward the radius
    const ahead = around + 0.5;
    const target = {
      x: leader.x + Math.sin(ahead) * r,
      z: leader.z + Math.cos(ahead) * r,
    };
    steer(
      bot,
      ctx,
      dt,
      headingToward(bot.x, bot.z, target.x, target.z),
      WING_TURN
    );
    const ground = Math.max(
      ctx.elevationAt(leader.x, leader.z),
      ctx.waterLevel
    );
    move(bot, dt, ctx, ground + ORBIT_HEIGHT + bot.slot * 25, 110, 80);
    return;
  }
  // The leader's heading, smoothed, so a quick jink doesn't swing the
  // spot across their path. Through a loop (pointing nearly straight up
  // or down) it holds the heading and height it had, and flies on level
  // rather than following them over the top
  const looping = Math.abs(leader.pitch || 0) > LOOPING_PITCH;
  bot.form ??= leader.heading;
  if (!looping) {
    bot.form = wrapAngle(
      bot.form +
        wrapAngle(leader.heading - bot.form) * Math.min(1, dt / FORM_LAG)
    );
    bot.formY = leader.y;
  }
  const spot = wingSpot(
    {...leader, heading: bot.form, y: bot.formY ?? leader.y},
    bot.slot
  );
  // Stepped up while the leader turns toward this side, so a turn into
  // the bot passes under it
  const s = WING_SLOTS[bot.slot % WING_SLOTS.length];
  const toward = (leader.turn || 0) * (s.side < 0 ? 1 : -1);
  const stack = STACK_UP * clamp((toward - 0.25) / 0.9, 0, 1);
  bot.stack ??= 0;
  // Up quickly, back down slowly
  const ease = stack > bot.stack ? 0.25 : 1.5;
  bot.stack += (stack - bot.stack) * Math.min(1, dt / ease);
  spot.y += bot.stack;
  const f = forwardOf(bot.form);
  // Aim at a point ahead of the spot, so the bot settles in alongside
  // rather than circling it
  const lead = Math.max(250, leader.speed * 1.5);
  const aimX = spot.x + f.x * lead;
  const aimZ = spot.z + f.z * lead;
  steer(bot, ctx, dt, headingToward(bot.x, bot.z, aimX, aimZ), COMPANY_TURN);
  // Behind the spot (along the leader's heading): faster; ahead: slower
  const behind = (spot.x - bot.x) * f.x + (spot.z - bot.z) * f.z;
  const far = distance2d(bot, spot) > 1500;
  const speed = far
    ? ctx.topSpeed
    : clamp(leader.speed + behind * 0.4, MIN_SPEED, ctx.topSpeed);
  // Climbing and diving with the leader, as steeply as half its speed
  const steep = Math.max(MAX_CLIMB, bot.speed * 0.55);
  fly(bot, dt, ctx, spot.y, speed, floorFor(bot, ctx, WING_CLEARANCE), {
    climb: steep,
    sink: steep,
    gain: 1.2,
  });
}

// Out of games in buggies: drives alongside the leader, and parks beside
// them when they stop
function stepDrivingWingman(bot, dt, ctx) {
  const {leader} = ctx;
  const spot = driveSpot(leader, bot.slot);
  const gap = distance2d(bot, spot);
  if (leader.speed < PARKED_SPEED && gap < DRIVE.PARK_RADIUS) {
    steer(bot, ctx, dt, leader.heading, DRIVE.TURN);
    drive(bot, dt, ctx, 0);
    return;
  }
  const f = forwardOf(leader.heading);
  const lead = leader.speed < PARKED_SPEED ? 0 : Math.max(80, leader.speed);
  steer(
    bot,
    ctx,
    dt,
    headingToward(bot.x, bot.z, spot.x + f.x * lead, spot.z + f.z * lead),
    WING_TURN
  );
  const behind = (spot.x - bot.x) * f.x + (spot.z - bot.z) * f.z;
  const speed =
    leader.speed < PARKED_SPEED
      ? clamp(gap * 0.5, 0, 80)
      : gap > 600
        ? ctx.topSpeed
        : clamp(leader.speed + behind * 0.5, 0, ctx.topSpeed);
  drive(bot, dt, ctx, speed);
}

// In tag, as it: after the nearest player (people before bots, and not
// whoever just tagged it), steering for where they're
// headed with a moment's lag, and giving up on a chase that's getting
// nowhere for someone else
function stepChaser(bot, dt, ctx) {
  // No tag-backs: whoever just tagged it is left alone while there's
  // anyone else
  const fair = ctx.tag.targets.filter((t) => !t.tagger);
  const targets = fair.length ? fair : ctx.tag.targets;
  if (!targets.length) {
    stepWingman(bot, dt, ctx);
    return;
  }
  bot.chaseFor += dt;
  let target = targets.find((t) => t.id === bot.chaseId);
  if (!target || (bot.chaseFor > CHASE_GIVE_UP && targets.length > 1)) {
    const others = targets.filter((t) => !target || t.id !== target.id);
    // People before other bots, unless the bots are a lot nearer
    const score = (t) => distance2d(bot, t) * (t.bot ? BOT_TARGET_WEIGHT : 1);
    others.sort((a, b) => score(a) - score(b));
    target = others[0] ?? target;
    bot.chaseId = target.id;
    bot.chaseFor = 0;
    bot.chaseBest = Infinity;
    bot.aim = null;
  }
  const gap = distance2d(bot, target);
  if (gap < bot.chaseBest - 50) {
    bot.chaseBest = gap;
    bot.chaseFor = 0;
  }
  // Where the target will be when the bot gets there, roughly, eased so the
  // bot reacts late to a turn. In flying pursuit, slot 2 presses straight down
  // the runner's tail while slots 0 and 1 run left/right lead pincers to cut
  // across weaves before collapsing inward at bust range.
  const pursuitFly = Boolean(ctx.tag.pursuit && !ctx.driving);
  const role = bot.slot % 3;
  const distScale = ctx.driving
    ? 1
    : clamp((ctx.topSpeed || 280) / 280, 1, 2.2);
  const t = pursuitFly
    ? role === 2
      ? clamp((gap - 120 * distScale) / Math.max(1, bot.speed), 0, 0.55)
      : clamp((gap / Math.max(1, bot.speed)) * 0.95, 0.25, 1.35)
    : clamp(gap / Math.max(1, bot.speed), 0, 1.8);
  const flankScale = ctx.tag.pursuit
    ? clamp((gap - 180 * distScale) / (260 * distScale), 0, 1)
    : 0;
  const flankSide = [-45, 45, 0][role] * flankScale * distScale;
  const toTarget = headingToward(bot.x, bot.z, target.x, target.z);
  const tf = forwardOf(toTarget);
  const ahead = {
    x: target.x + (target.vx || 0) * t - tf.z * flankSide,
    y: target.y + (target.vy || 0) * t,
    z: target.z + (target.vz || 0) * t + tf.x * flankSide,
  };
  if (!bot.aim) bot.aim = {...ahead};
  const reaction = pursuitFly ? PURSUIT_CHASE_REACTION : CHASE_REACTION;
  const k = 1 - Math.exp(-dt / reaction);
  bot.aim.x = lerp(bot.aim.x, ahead.x, k);
  bot.aim.y = lerp(bot.aim.y, ahead.y, k);
  bot.aim.z = lerp(bot.aim.z, ahead.z, k);
  steer(
    bot,
    ctx,
    dt,
    headingToward(bot.x, bot.z, bot.aim.x, bot.aim.z),
    pursuitFly ? PURSUIT_CHASE_TURN : CHASE_TURN
  );
  const chaseMult = ctx.tag.pursuit
    ? ctx.driving
      ? pursuitDriveChase(gap)
      : pursuitFlyChase(gap)
    : CHASE_SPEED;
  const ease = ctx.tag.pursuit && ctx.tag.grace ? PURSUIT_GRACE_EASE : 1;
  move(
    bot,
    dt,
    ctx,
    bot.aim.y,
    ctx.topSpeed * chaseMult * ease,
    CHASE_CLEARANCE
  );
}

// In tag, running: hanging about near whoever's it to score, circling at a
// distance that comes and goes, and away (weaving and ducking low) when
// they get close, with the odd dawdle; with nobody to run from, drifting
// back toward the others
function stepRunner(bot, dt, ctx) {
  const {chaser, centre, pursuit} = ctx.tag;
  const distScale = ctx.driving
    ? 1
    : clamp((ctx.topSpeed || 280) / 280, 1, 2.2);
  bot.mistakeAt -= dt;
  if (bot.mistakeAt < -MISTAKE_FOR) {
    bot.mistakeAt = MISTAKE_EVERY * (0.7 + 0.6 * ((bot.age * 7.3) % 1));
  }
  const dawdling = bot.mistakeAt < 0;
  if (pursuit && ctx.tag.road && runRoad(bot, dt, ctx, chaser, dawdling)) {
    return;
  }
  if (!chaser) {
    const home = centre || ctx.leader;
    if (distance2d(bot, home) > REGROUP_DISTANCE * distScale) {
      steer(
        bot,
        ctx,
        dt,
        headingToward(bot.x, bot.z, home.x, home.z),
        RUN_TURN
      );
    } else {
      steer(
        bot,
        ctx,
        dt,
        bot.heading + Math.sin(bot.age * 0.2 + bot.slot) * 0.4,
        RUN_TURN
      );
    }
    move(bot, dt, ctx, home.y ?? bot.y, ctx.topSpeed * 0.7, WING_CLEARANCE);
    return;
  }
  const gap = distance2d(bot, chaser);
  const fleeUnder = (pursuit ? 820 : FLEE_DISTANCE) * distScale;
  if (gap < fleeUnder) {
    let away = headingToward(chaser.x, chaser.z, bot.x, bot.z);
    away += Math.sin(bot.age * (pursuit ? 0.6 : 0.45) + bot.slot * 2) * 0.65;
    if (!dawdling) steer(bot, ctx, dt, away, RUN_TURN);
    const ground = Math.max(ctx.elevationAt(bot.x, bot.z), ctx.waterLevel);
    const speed =
      ctx.topSpeed *
      (dawdling
        ? 0.62
        : pursuit
          ? ctx.driving
            ? PURSUIT_DRIVE_RUN_SPEED
            : PURSUIT_RUN_SPEED
          : RUN_SPEED);
    move(bot, dt, ctx, ground + DUCK_CLEARANCE, speed, DUCK_CLEARANCE);
    return;
  }
  // Daring and wary spells in turn, each a little different in length
  bot.spell = (bot.spell ?? DARE_FOR * (0.5 + 0.3 * bot.slot)) - dt;
  if (bot.spell <= 0) {
    bot.daring = !bot.daring;
    const jitter = 0.7 + 0.6 * ((bot.age * 3.7) % 1);
    bot.spell = (bot.daring ? DARE_FOR : WARY_FOR) * jitter;
  }
  const want = (bot.daring === false ? HOVER_FAR : HOVER_NEAR) * distScale;
  // Round the chaser (each bot its own way), in or out toward `want`,
  // keeping up with where they're going
  const rx = (bot.x - chaser.x) / gap;
  const rz = (bot.z - chaser.z) / gap;
  const side = bot.slot % 2 ? 1 : -1;
  const push = clamp((want - gap) / (250 * distScale), -1.5, 1.5);
  // (flat out to catch up)
  const run = ctx.topSpeed * (dawdling ? 0.6 : gap > want ? 1 : RUN_SPEED);
  const vx = (chaser.vx || 0) + (-rz * side + rx * push) * run * 0.6;
  const vz = (chaser.vz || 0) + (rx * side + rz * push) * run * 0.6;
  steer(
    bot,
    ctx,
    dt,
    headingToward(bot.x, bot.z, bot.x + vx, bot.z + vz),
    RUN_TURN
  );
  const speed = clamp(Math.hypot(vx, vz), MIN_SPEED, run);
  move(bot, dt, ctx, chaser.y ?? bot.y, speed, WING_CLEARANCE);
}

// How far a buggy pursuit's runner bot looks along its highway, and how
// near a cop in front has to be for it to turn back
const ROAD_AHEAD = 120;
const ROAD_TURN_BACK = 350;
// How far off a highway a runner bot still heads back to it
const ROAD_REACH = 5000;

// A buggy pursuit's runner bot: along the nearest highway (rejoining it if
// it's off), away from the cops, turning back where the road ends or a cop
// is coming up it the other way. False with no highway near.
function runRoad(bot, dt, ctx, chaser, dawdling) {
  bot.roadAt = (bot.roadAt ?? 0) - dt;
  bot.roadFlipAt = Math.max(0, (bot.roadFlipAt ?? 0) - dt);
  if (bot.roadAt <= 0) {
    bot.roadAt = 0.5;
    const r = nearestRoad(bot.x, bot.z);
    const n = r && r.off < ROAD_REACH ? r.n : null;
    if (n !== bot.roadN) bot.roadD = 0;
    bot.roadN = n;
  }
  const n = bot.roadN;
  if (n === null || n === undefined) return false;
  const along = roadAlong(n, bot.x, bot.z);
  const spot = (d, ahead) => roadSpot(n, along + d * ahead);
  if (!bot.roadD) {
    // Away from the cop, or the way it's going with none about
    const a = spot(1, 200);
    const b = spot(-1, 200);
    if (chaser) {
      bot.roadD = distance2d(a, chaser) >= distance2d(b, chaser) ? 1 : -1;
    } else {
      const f = forwardOf(bot.heading);
      bot.roadD = (a.x - b.x) * f.x + (a.z - b.z) * f.z >= 0 ? 1 : -1;
    }
  }
  if (bot.roadFlipAt === 0) {
    const ends =
      ctx.tag.roadRuns && !ctx.tag.roadRuns(n, along + bot.roadD * 300);
    const gap = chaser ? distance2d(bot, chaser) : Infinity;
    const copAhead =
      gap < ROAD_TURN_BACK && distance2d(spot(bot.roadD, 200), chaser) < gap;
    if (ends || copAhead) {
      bot.roadD = -bot.roadD;
      bot.roadFlipAt = 3;
    }
  }
  const aim = spot(bot.roadD, ROAD_AHEAD);
  steer(bot, ctx, dt, headingToward(bot.x, bot.z, aim.x, aim.z), RUN_TURN * 2);
  const speed = ctx.topSpeed * (dawdling ? 0.62 : PURSUIT_DRIVE_RUN_SPEED);
  move(bot, dt, ctx, bot.y, speed, DUCK_CLEARANCE);
  return true;
}

// In a race: through each gate in turn, a buggy keeping to the road
// between them (roadAim); on the grid until the start, a plane flies
// straight on at the hold speed and a buggy waits. Past the finish, it
// eases off. A plane follows the line into the next ring (aiming
// RACE_LOOK_AHEAD turning circles along it) and climbs or dives to be at
// its height there, as steeply as RACE_CLIMB and RACE_SINK of its speed.
// Having flown past a ring, it turns back to a spot RACE_LINE_UP turning
// circles short of it and lines up again, so it never circles a ring it
// can't turn tight enough to hit
const RACE_CLEARANCE = 30;
const RACE_CLIMB = 0.25;
const RACE_SINK = 0.35;
const RACE_LOOK_AHEAD = 1.2;
const RACE_LINE_UP = 2.5;
function stepRacer(bot, dt, ctx) {
  const race = ctx.race;
  const {gate} = race;
  if (race.hold) {
    steer(bot, ctx, dt, bot.heading, WING_TURN);
    if (ctx.driving) drive(bot, dt, ctx, 0);
    else move(bot, dt, ctx, gate?.y ?? bot.y, race.holdSpeed, WING_CLEARANCE);
    return;
  }
  const top = ctx.topSpeed * race.speed;
  if (!gate) {
    steer(bot, ctx, dt, bot.heading, WING_TURN);
    move(bot, dt, ctx, bot.y, top * 0.5, WING_CLEARANCE);
    return;
  }
  let aim = gate;
  const pace = Math.max(bot.speed, 100);
  if (!ctx.driving) {
    const circle = pace / WING_TURN;
    const g = forwardOf(gate.heading);
    const along = (bot.x - gate.x) * g.x + (bot.z - gate.z) * g.z;
    if (bot.lineUp !== gate) bot.lineUp = along > 0 ? gate : null;
    if (bot.lineUp) {
      const back = RACE_LINE_UP * circle;
      aim = {x: gate.x - g.x * back, z: gate.z - g.z * back};
      if (distance2d(bot, aim) < back * 0.3) bot.lineUp = null;
    } else {
      const on = Math.min(0, along + RACE_LOOK_AHEAD * circle);
      aim = {x: gate.x + g.x * on, z: gate.z + g.z * on};
    }
  }
  if (ctx.driving && race.road && distance2d(bot, gate) > 150) {
    const lane = [-14, 14, 0][bot.slot % 3];
    aim = roadAim(race.road, bot.x, bot.z, Math.max(120, bot.speed), lane);
  }
  steer(
    bot,
    ctx,
    dt,
    headingToward(bot.x, bot.z, aim.x, aim.z),
    ctx.driving ? DRIVE.TURN : WING_TURN
  );
  if (ctx.driving) {
    drive(bot, dt, ctx, top);
    return;
  }
  // Clear of the ground only as far as the gate, so a hill past it
  // doesn't lift the bot over the ring
  bot.floors ??= {};
  if (!('gate' in bot.floors)) {
    const f = forwardOf(bot.heading);
    const reach = Math.min(LOOK_AHEAD, distance2d(bot, gate) - 150);
    let floor = -Infinity;
    for (let d = 0; d <= Math.max(0, reach); d += SCAN_STEP) {
      const ground = Math.max(
        ctx.elevationAt(bot.x + f.x * d, bot.z + f.z * d),
        ctx.waterLevel
      );
      floor = Math.max(floor, ground + RACE_CLEARANCE - d * CLIMB_SLOPE);
    }
    bot.floors.gate = floor;
  }
  fly(bot, dt, ctx, gate.y, top, bot.floors.gate, {
    climb: Math.max(MAX_CLIMB, pace * RACE_CLIMB),
    sink: Math.max(MAX_SINK, pace * RACE_SINK),
    gain: Math.max(0.8, (1.5 * pace) / Math.max(1, distance2d(bot, gate))),
  });
}

// A bump's push (bot.push, units/s, from bumps.js), fading; and a sidestep
// away from anyone about to come too close (ctx.others)
function shove(bot, dt, ctx) {
  const p = bot.push;
  if (p) {
    bot.x += p.x * dt;
    bot.z += p.z * dt;
    if (!ctx.driving) bot.y += p.y * dt;
    p.x = fadePush(p.x, dt);
    p.y = fadePush(p.y, dt);
    p.z = fadePush(p.z, dt);
    if (Math.hypot(p.x, p.y, p.z) < 1) bot.push = null;
  }
  bot.keep = null;
  if (!ctx.others?.length) return;
  // Lined up on a race or countdown grid: stay put
  if (ctx.race?.hold) return;
  const f = forwardOf(bot.heading);
  if (!ctx.driving) {
    const k = keepClear(
      {
        x: bot.x,
        y: bot.y,
        z: bot.z,
        vx: f.x * bot.speed,
        vy: bot.vs,
        vz: f.z * bot.speed,
        turn: bot.turn || 0,
      },
      ctx.others
    );
    bot.keep = k;
    // Right on top of someone: also straight off sideways and up or down
    if (k && k.gap < KEEP.SHOVE) {
      const s = KEEP.SHOVE_SPEED * (1 - k.gap / KEEP.SHOVE) * dt;
      bot.x += k.x * s;
      bot.z += k.z * s;
      bot.y += k.y * s * 0.6;
    }
    return;
  }
  const step = avoidStep(
    {
      x: bot.x,
      y: bot.y,
      z: bot.z,
      vx: f.x * bot.speed,
      vz: f.z * bot.speed,
    },
    ctx.others
  );
  if (!step) return;
  bot.x += step.x * AVOID.SPEED * dt;
  bot.z += step.z * AVOID.SPEED * dt;
}

// In Fight Flight: pursues the nearest enemy target, breaks off when
// overshooting too close (so it loops back around for another pass), pulls a
// sharp evasive break when a missile is incoming, and curves back toward the
// combat center if the dogfight drifts far away.
const FIGHT_TURN = 0.78;
const FIGHT_EVADE_TURN = 1.05;
const FIGHT_BREAK_DIST = 300;
const FIGHT_REJOIN_CENTER = 2800;

function stepFighter(bot, dt, ctx) {
  const fight = ctx.fight;
  const targets = fight.targets || [];
  const speedScale = clamp((ctx.topSpeed || 280) / 280, 1, 1.8);
  const rejoinCenter = Math.max(
    FIGHT_REJOIN_CENTER,
    ((ctx.topSpeed || 280) / FIGHT_TURN) * 2.2
  );
  const breakDist = FIGHT_BREAK_DIST * speedScale;

  bot.evadeFor = Math.max(0, (bot.evadeFor || 0) - dt);
  if (fight.evade && bot.evadeFor <= 0) {
    bot.evadeFor = 1.6;
    bot.evadeDir = (bot.slot % 2 === 0 ? 1 : -1) * (bot.age % 6 < 3 ? 1 : -1);
  }
  if (bot.evadeFor > 0) {
    const breakHeading = wrapAngle(
      bot.heading + (bot.evadeDir || 1) * Math.PI * 0.55
    );
    steer(bot, ctx, dt, breakHeading, FIGHT_EVADE_TURN);
    move(bot, dt, ctx, bot.y + 45, ctx.topSpeed * 0.95, CHASE_CLEARANCE);
    return;
  }

  // Softly pull back toward the combat area if drifted far out
  if (fight.center && distance2d(bot, fight.center) > rejoinCenter) {
    steer(
      bot,
      ctx,
      dt,
      headingToward(bot.x, bot.z, fight.center.x, fight.center.z),
      FIGHT_TURN
    );
    move(
      bot,
      dt,
      ctx,
      fight.center.y + 40,
      ctx.topSpeed * 1.05,
      WING_CLEARANCE
    );
    return;
  }

  // Pick a target evenly across humans and other bots so bots fight each other
  // too instead of dogpiling the player 3-on-1
  let target = targets.find((t) => t.id === bot.chaseId) || null;
  bot.chaseFor = (bot.chaseFor || 0) + dt;
  if (!target || bot.chaseFor > 11) {
    let bestScore = Infinity;
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      // Slight per-slot affinity spreads bots onto different targets
      const spreadBias = (i + bot.slot) % targets.length === 0 ? 0.78 : 1;
      const d = distance2d(bot, t) * spreadBias;
      if (d < bestScore) {
        bestScore = d;
        target = t;
      }
    }
    bot.chaseId = target ? target.id : null;
    bot.chaseFor = 0;
  }

  if (!target) {
    // Circle near the leader/center if everyone else is currently respawning
    const c = fight.center || ctx.leader;
    const angle = bot.age * 0.45 + bot.slot * 2.1;
    const orbitR = ORBIT_RADIUS * speedScale;
    const ax = c.x + Math.cos(angle) * orbitR;
    const az = c.z + Math.sin(angle) * orbitR;
    steer(bot, ctx, dt, headingToward(bot.x, bot.z, ax, az), WING_TURN);
    move(bot, dt, ctx, c.y + 60, ctx.topSpeed * 0.85, WING_CLEARANCE);
    return;
  }

  const d2 = distance2d(bot, target);
  // Lead target slightly for smooth pursuit curves
  const leadTime = clamp(d2 / Math.max(200, ctx.topSpeed * 2), 0.1, 0.75);
  const tx = target.x + (target.vx || 0) * leadTime;
  const ty = target.y + (target.vy || 0) * leadTime;
  const tz = target.z + (target.vz || 0) * leadTime;

  let desiredHeading = headingToward(bot.x, bot.z, tx, tz);
  let targetY = ty;
  let speedShare = 0.9;
  if (d2 < breakDist) {
    // Break off upward and sideways so it swings wide for another pass
    desiredHeading = wrapAngle(
      desiredHeading + (bot.slot % 2 === 0 ? 1.1 : -1.1)
    );
    targetY = ty + 85;
    speedShare = 0.95;
  } else if (d2 > 1100 * speedScale) {
    // Catch-up boost so bots reel in a fleeing player instead of falling km behind
    speedShare = 1.05;
  }

  steer(bot, ctx, dt, desiredHeading, FIGHT_TURN);
  move(bot, dt, ctx, targetY, ctx.topSpeed * speedShare, CHASE_CLEARANCE);
}

// In Waves: a raider's passes at the landmark. Down at it nose first, on
// over the top, out the other side and round again.
const STRIKE = Object.freeze({
  // This close (units) the pass is over, and this far out it turns back in,
  // both for a plane at 280
  OVER: 330,
  OUT: 1250,
  // How far above the landmark it comes in from, per unit still to go, and
  // at most
  SLOPE: 0.14,
  HIGH: 190,
  // How far off straight ahead it leaves, so passes come from new sides
  SWING: 0.5,
});

function stepStriker(bot, dt, ctx) {
  const {strike} = ctx.fight;
  const scale = clamp(ctx.topSpeed / 280, 0.8, 1.8);
  const d = distance2d(bot, strike);
  const toward = headingToward(bot.x, bot.z, strike.x, strike.z);
  if (bot.leaving === undefined && d < STRIKE.OVER * scale) {
    bot.leaving = wrapAngle(
      bot.heading + (bot.slot % 2 === 0 ? 1 : -1) * STRIKE.SWING
    );
  } else if (d > STRIKE.OUT * scale) {
    bot.leaving = undefined;
  }
  const out = bot.leaving !== undefined;
  steer(bot, ctx, dt, out ? bot.leaving : toward, FIGHT_TURN);
  move(
    bot,
    dt,
    ctx,
    strike.y + (out ? STRIKE.HIGH : Math.min(STRIKE.HIGH, d * STRIKE.SLOPE)),
    ctx.topSpeed * 0.95,
    CHASE_CLEARANCE
  );
}

/**
 * Advances a bot by dt seconds, in place. ctx:
 * - elevationAt(x, z), waterLevel: the ground and the sea
 * - driving: a buggy on the ground, with surfaceAt(x, z, y) the height it
 *   rests at there (the ground, a road's deck, or the water it hovers on)
 * - leader {x, y, z, heading, speed}: who it flies with (whoever brought it)
 * - topSpeed: its plane's top speed (units/s), with any tag boost
 * - tag: null out of games; else {it: true, targets: [{id, x, y, z, vx?,
 *   vy?, vz?}]} as whoever's it, or {it: false, chaser: {x, y, z} or
 *   null, centre: {x, y, z} or null} as a runner. A target's `bot` marks
 *   another bot, and `tagger` whoever just tagged this one
 * - race: null out of races; else {hold, holdSpeed, gate: {x, y, z} the
 *   next gate (null once finished), road: a road course's road or null,
 *   speed: share of top speed (botRaceSpeed)}
 * - fight: null out of Fight Flight; else {targets: [{id, x, y, z, vx?,
 *   vy?, vz?, bot?}], evade?: boolean, center?: {x, y, z}, strike?: {x, y,
 *   z} the landmark to shoot up, for a raider in Waves}
 * - others: optional [{x, y, z, vx?, vz?}], everyone else close by, to
 *   keep clear of (bumps-logic.js avoidStep)
 */
export function stepBot(bot, dt, ctx) {
  bot.age += dt;
  scanTick(bot, dt);
  shove(bot, dt, ctx);
  if (ctx.race) {
    bot.chaseId = null;
    bot.aim = null;
    stepRacer(bot, dt, ctx);
  } else if (ctx.fight) {
    bot.aim = null;
    if (ctx.fight.strike) stepStriker(bot, dt, ctx);
    else stepFighter(bot, dt, ctx);
  } else if (!ctx.tag) {
    bot.chaseId = null;
    bot.aim = null;
    stepWingman(bot, dt, ctx);
  } else if (ctx.tag.it) {
    stepChaser(bot, dt, ctx);
  } else {
    bot.chaseId = null;
    bot.aim = null;
    stepRunner(bot, dt, ctx);
  }
  return bot;
}
