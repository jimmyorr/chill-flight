// --- SKIING: THE MATHS ---
// How a skier moves (ski.js draws one and reads your thumb). No THREE.js or
// page here, so it's easy to test (npm run test:ski), and nothing here knows
// one mountain from another: it's given the ground, and the way down.
//
// You choose how far across the hill to point the skis, not how fast to turn:
// thumb in the middle is straight down the run, right over is side on to it.
// So you can't get lost or end up spinning, and letting go always brings you
// back to heading down. The hill gives the speed; the more you're across it
// the less you get, and side on you skid to a stop.
import {GLADE, RUN, gladeLane, runAt, runLength} from './cable-logic.js';
import {wayRoundAt, wayRoundLength, whichRun} from './round-logic.js';

export const SKI = {
  STEP: 1 / 120, // seconds, at most
  GRAVITY: 46, // units/s2 (skiers are drawn about 4 units to the metre)
  // Speed lost, in units/s2: always, and per (unit/s)2 to the air, standing
  // or tucked
  GLIDE: 2.2,
  AIR: 0.0042,
  TUCKED: 0.0021,
  // Side on to the hill, the edges scrape: this much more, once you've been
  // so for about this long (seconds), so quick turns cost little
  SCRAPE: 30,
  SETTLE: 1,
  // The furthest across you can point (radians from the way down)
  ACROSS: 1.17,
  // The skis come round to there: how eagerly (1/s), at most how fast
  // (radians/s), how fast at speed (units/s2 of push to the side), and how
  // soon they start (seconds)
  EAGER: 3.4,
  TURN: 2.7,
  CARVE: 92,
  QUICK: 0.11,
  // The edges' hold (units/s2), and how much speed a clean turn keeps
  GRIP: 130,
  KEEP: 0.82,
  // The ground is felt this far to each side, so its flat faces blend
  FEEL: 11,
  // Falling away this much quicker than you were going down throws you clear
  // of it (units/s): less and your legs take it up
  POP: 10,
  // Landing harder than this is a tumble (units/s into the hill)
  HARD: 100,
  TUMBLE: 1.9, // seconds
  // Pushing off with the poles, if you're slower than this and pointing down
  POLE: 13,
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const turnTo = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The way down a cable car's run: {length, start(out) → {x, z}, way(x, z,
 * out) → {yaw, left, off}}: the way to go from there (yaw as three.js has it,
 * atan2 x, z), how much of the run is left, and how far to the side of its
 * middle you are; stray is that too, but from the way through the glade if
 * you're in it. It leads back to the middle if you've strayed. If there's a run
 * round the mountain too (round-logic.js), length is of that, and the way is
 * down whichever you're on.
 */
export function courseOf(line) {
  return line.round ? withRound(line) : straight(line);
}

function withRound(line) {
  const down = straight(line);
  const length = wayRoundLength(line);
  const AHEAD = 150;
  const p = {};
  return {
    length,
    start: down.start,
    way(x, z, out = {}) {
      const {round, down: gone, off} = whichRun(line, x, z, p);
      if (!round) return down.way(x, z, out);
      out.left = length - gone;
      out.off = out.stray = off;
      wayRoundAt(line, gone + AHEAD, 0, p);
      out.yaw = Math.atan2(p.x - x, p.z - z);
      return out;
    },
  };
}

function straight(line) {
  const length = runLength(line);
  const AHEAD = 210;
  const p = {};
  const downAt = (x, z) =>
    line.length - RUN.TOP - ((x - line.x0) * line.dx + (z - line.z0) * line.dz);
  return {
    length,
    start: (out = {}) => runAt(line, 12, 0, out),
    way(x, z, out = {}) {
      const down = downAt(x, z);
      runAt(line, down + AHEAD, 0, p);
      out.yaw = Math.atan2(p.x - x, p.z - z);
      out.left = length - down;
      runAt(line, down, 0, p);
      out.off = (z - p.z) * line.dx - (x - p.x) * line.dz;
      out.stray = out.off;
      // In among the glade's trees the way goes on through them
      const {from, to} = line.glade ?? {from: Infinity, to: 0};
      const near = clamp(Math.min(down - from + 50, to - down) / 50, 0, 1);
      const wood = near * clamp((out.off - GLADE.IN + 14) / 16, 0, 1);
      if (wood > 0) {
        const SOON = 62;
        runAt(line, down + SOON, gladeLane(down + SOON), p);
        const yaw = Math.atan2(p.x - x, p.z - z);
        out.yaw = turnTo(out.yaw + turnTo(yaw - out.yaw) * wood);
        out.stray += (out.off - gladeLane(down) - out.off) * wood;
      }
      return out;
    },
  };
}

/** A skier standing at (x, z), facing down. */
export function newSkier(course, ground, at = course.start()) {
  const way = course.way(at.x, at.z);
  return {
    x: at.x,
    y: ground(at.x, at.z),
    z: at.z,
    vx: Math.sin(way.yaw) * 6,
    vy: 0,
    vz: Math.cos(way.yaw) * 6,
    yaw: way.yaw, // the skis'
    rate: 0, // and how fast it's changing
    way: way.yaw,
    left: way.left,
    off: way.off,
    stray: way.stray,
    gx: 0, // The slope under them, smoothed
    gz: 0,
    speed: 6, // along the ground, seen from above
    lean: 0, // Into the turn, radians, + to the left
    scrape: 0, // 0 to 1, how long and how far side on
    skid: 0, // 0 to 1, how hard the edges scrape
    tuck: 0,
    air: 0, // Seconds off the ground, 0 on it
    bend: 0, // How far the knees give, 0 to 1
    bendRate: 0,
    fallen: 0, // Seconds of a tumble left
    done: false, // Over the finish
    since: 0, // and for how long
    // What happened this frame, for the sounds and the snow
    landed: 0,
    fell: false,
  };
}

/** Starts a tumble, losing most of the speed. */
export function tumble(s) {
  if (s.fallen > 0) return;
  s.fallen = SKI.TUMBLE;
  s.fell = true;
  s.vx *= 0.55;
  s.vz *= 0.55;
}

/**
 * Moves the skier on. steer is -1 (right) to 1 (left), tuck 0 to 1;
 * ground(x, z) the drawn ground's height.
 */
export function stepSkier(s, delta, {steer = 0, tuck = 0}, course, ground) {
  s.landed = 0;
  s.fell = false;
  const n = Math.max(1, Math.ceil(delta / SKI.STEP));
  for (let i = 0; i < n; i++) {
    step(s, delta / n, clamp(steer, -1, 1), clamp(tuck, 0, 1), course, ground);
  }
  return s;
}

const _way = {};
function step(s, dt, steer, tuck, course, ground) {
  if (!s.done) {
    course.way(s.x, s.z, _way);
    s.left = _way.left;
    s.off = _way.off;
    s.stray = _way.stray;
    // (eased, as the way bends)
    s.way += turnTo(_way.yaw - s.way) * Math.min(1, dt * 2.5);
    s.done = s.left <= 0;
  }
  const flying = s.air > 0;
  const down = s.fallen > 0;
  if (s.done) {
    s.since += dt;
    // Swinging round to a stop
    steer = s.lean < 0 ? -1.2 : 1.2;
    tuck = 0;
  }

  // The skis
  let across = Math.sign(steer) * Math.pow(Math.abs(steer), 1.25);
  // (less so the further you've strayed to that side)
  if (across * s.stray > 0) {
    across *= 1 - 0.75 * clamp((Math.abs(s.stray) - 70) / 130, 0, 1);
  }
  const to = turnTo(s.way + across * SKI.ACROSS - s.yaw);
  const most = Math.min(SKI.TURN, SKI.CARVE / Math.max(1, s.speed));
  let want = down ? 0 : clamp(to * SKI.EAGER, -most, most);
  if (flying) want *= 0.45;
  s.rate += (want - s.rate) * Math.min(1, dt / SKI.QUICK);
  s.yaw = turnTo(s.yaw + s.rate * dt);
  s.tuck += ((down ? 0 : tuck) - s.tuck) * Math.min(1, dt * 5);

  // The hill
  const f = SKI.FEEL;
  const gx = (ground(s.x + f, s.z) - ground(s.x - f, s.z)) / (2 * f);
  const gz = (ground(s.x, s.z + f) - ground(s.x, s.z - f)) / (2 * f);
  const soft = Math.min(1, dt * (flying ? 4 : 11));
  s.gx += (gx - s.gx) * soft;
  s.gz += (gz - s.gz) * soft;

  if (!flying) {
    const pull = SKI.GRAVITY / (1 + s.gx * s.gx + s.gz * s.gz);
    s.vx -= s.gx * pull * dt;
    s.vz -= s.gz * pull * dt;
    const sin = Math.sin(s.yaw);
    const cos = Math.cos(s.yaw);
    let along = s.vx * sin + s.vz * cos;
    let side = s.vx * cos - s.vz * sin;
    const was = Math.hypot(along, side);
    if (down) {
      // Sliding along in a heap
      const keep = Math.max(0, 1 - (dt * 42) / Math.max(1, was));
      along *= keep;
      side *= keep;
      s.skid = 0;
    } else {
      // The edges stop them sliding sideways, and turn that into going on
      const held = Math.min(Math.abs(side), SKI.GRIP * dt);
      const slip = Math.abs(side) / Math.max(8, was);
      side -= Math.sign(side) * held;
      const now = Math.hypot(along, side);
      if (along > 0) along += (was - now) * SKI.KEEP * Math.max(0, 1 - slip);
      const turned = Math.abs(turnTo(s.yaw - s.way));
      const sideOn = clamp(
        // (or as far across as you can be, hard over)
        Math.max(
          (turned - 0.85) / 0.35,
          Math.abs(to) < 0.2 ? (Math.abs(steer) - 0.8) / 0.2 : 0
        ),
        0,
        1
      );
      s.scrape +=
        (sideOn - s.scrape) *
        Math.min(1, dt / (sideOn > s.scrape ? SKI.SETTLE : 0.15));
      const scrape = s.scrape * s.scrape;
      const drag =
        SKI.GLIDE +
        (s.done ? 28 + 25 * s.since : scrape * SKI.SCRAPE) +
        (SKI.AIR + (SKI.TUCKED - SKI.AIR) * s.tuck) * along * along;
      const before = along;
      along = Math.sign(along) * Math.max(0, Math.abs(along) - drag * dt);
      if (before < SKI.POLE && turned < 0.8 && !s.done) along += 26 * dt;
      const edge = Math.min(1, was / 25);
      const hard = clamp(
        slip * 3 + scrape + Math.abs(s.rate * was) / 130,
        0,
        1
      );
      s.skid += (hard * edge - s.skid) * Math.min(1, dt * 10);
    }
    if (s.done && was < 1.5) along = side = 0;
    s.vx = along * sin + side * cos;
    s.vz = along * cos - side * sin;
  }
  s.speed = Math.hypot(s.vx, s.vz);
  s.x += s.vx * dt;
  s.z += s.vz * dt;

  // Up and down
  const y = ground(s.x, s.z);
  const fall = s.vx * s.gx + s.vz * s.gz; // staying on it
  if (!flying) {
    const real = s.vx * gx + s.vz * gz;
    if (!down && s.speed > 25 && real < s.vy - SKI.POP) {
      s.air = dt;
      s.y = Math.max(y, s.y + s.vy * dt);
      s.skid = 0;
    } else {
      s.vy += (fall - s.vy) * Math.min(1, dt * 9);
      s.y = y;
    }
  } else {
    s.air += dt;
    s.vy -= SKI.GRAVITY * dt;
    s.y += s.vy * dt;
    if (s.y <= y) {
      const hit = s.vx * gx + s.vz * gz - s.vy;
      s.y = y;
      s.vy = fall;
      s.landed = Math.max(s.landed, hit);
      s.air = 0;
      s.bendRate += Math.min(9, hit * 0.2);
      if (hit > SKI.HARD) tumble(s);
    }
  }

  // Leaning in, as hard as they're turning
  const lean = down
    ? 0
    : Math.atan((s.rate * s.speed) / SKI.GRAVITY) * (flying ? 0.3 : 0.72);
  s.lean += (lean - s.lean) * Math.min(1, dt * 9);
  // The knees: a spring, that a landing presses down
  s.bendRate += (-s.bend * 90 - s.bendRate * 13) * dt;
  s.bend = clamp(s.bend + s.bendRate * dt, -0.15, 1);

  if (down) {
    s.fallen = Math.max(0, s.fallen - dt);
    if (s.fallen === 0) {
      // Up again, facing down
      s.yaw = s.way;
      s.rate = 0;
    }
  }
}
