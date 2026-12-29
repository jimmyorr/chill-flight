// --- SKIING: THE MATHS ---
// How a skier moves (ski.js draws one and reads your thumb). No THREE.js or
// page here, so it's easy to test (npm run test:ski), and nothing here knows
// one mountain from another: it's given the ground, and the way down.
//
// You choose how far across the fall line to point the skis, not how fast to
// turn: thumb in the middle points straight down the run (or down the natural
// slope once you leave the groomed trail), and pushing left or right carves
// wide across the hill. So you can't spin backwards uphill, yet you can leave
// the groomed runs anytime to cut switchbacks or freeride any face of the
// mountain down to the valley.
import {GLADE, RUN, gladeLane, runAt, runLength} from './cable-logic.js';
import {wayRoundAt, wayRoundLength, whichRun} from './round-logic.js';
import {branchAt, branchLength, whichBranch} from './branch-logic.js';

export const SKI = {
  STEP: 1 / 120, // seconds, at most
  GRAVITY: 46, // units/s2 (skiers are drawn about 4 units to the metre)
  // Speed lost, in units/s2: always, and per (unit/s)2 to the air, standing
  // or tucked
  GLIDE: 2.2,
  AIR: 0.0042,
  TUCKED: 0.0021,
  // Extra soft drag in deep off-piste powder so steep shortcut chutes feel
  // playful and controlled without running away
  POWDER_GLIDE: 0.85,
  POWDER_AIR: 0.0014,
  // Side on to the hill, the edges scrape: this much more, once you've been
  // so for about this long (seconds), so quick turns and traverses cost little
  SCRAPE: 30,
  BRAKE: 38,
  SETTLE: 1,
  // The furthest across you can point (radians from the fall line)
  ACROSS: 1.25,
  // The skis come round to there: how eagerly (1/s), at most how fast
  // (radians/s), how fast at speed (units/s2 of push to the side), and how
  // soon they start (seconds)
  EAGER: 3.6,
  TURN: 2.9,
  CARVE: 98,
  QUICK: 0.1,
  // The edges' hold (units/s2), and how much speed a clean turn keeps
  GRIP: 132,
  KEEP: 0.88,
  // The ground is felt this far to each side, so its flat faces blend
  FEEL: 11,
  // Wider terrain probe for the natural downhill fall line off-piste so small
  // bumps never jitter your heading
  BROAD: 44,
  // Falling away this much quicker than you were going down throws you clear
  // of it (units/s): tucking absorbs bumps, upright pops playfully off lips
  POP: 9.2,
  // Landing harder than this is a tumble (units/s into the hill); deep powder
  // cushions huge drops off natural backcountry cliffs and shortcut bowls
  HARD: 100,
  POWDER_CUSHION: 2.2,
  TUMBLE: 1.05, // seconds
  // Pushing off with the poles, if you're slower than this and pointing down
  POLE: 13,
  // Distance from a groomed run's middle (just past RUN.WIDTH = 46) where
  // trail guidance fades out into pure mountain fall-line freeriding
  TRAIL_IN: 54,
  TRAIL_OUT: 82,
  // Minimum altitude above sea level (WATER_LEVEL = 40) where an off-piste run
  // finishes cleanly on snow before reaching valley water
  WATER_FLOOR: 54,
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (t) => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};
const turnTo = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The way down a cable car's run: {length, bottomY, summit, start(out) → {x, z},
 * way(x, z, out) → {yaw, left, off, stray, onTrail}}: the gentle trail heading
 * near the groomed runs, how much of the run is left, how far off-center you
 * are, and `onTrail` (1 on the groomed run, fading to 0 off-piste so `step`
 * hands over completely to the mountain's natural downhill fall line).
 */
export function courseOf(line) {
  return line.round ? withRound(line) : straight(line);
}

function withRound(line) {
  const down = straight(line);
  const length = wayRoundLength(line);
  const AHEAD = 150;
  const BRANCH_AHEAD = 95; // (they're narrower, and wind more)
  const p = {};
  const b = {};
  return {
    length,
    wild: down.wild,
    bottomY: down.bottomY,
    lowY: down.lowY,
    summit: down.summit,
    start: down.start,
    way(x, z, out = {}) {
      const {round, down: gone, off} = whichRun(line, x, z, p);
      const branch = whichBranch(line, x, z, Math.abs(off), b);
      if (branch) {
        out.left = branchLength(line, branch) - b.down;
        out.off = out.stray = b.off;
        const aside = Math.abs(b.off);
        out.onTrail =
          1 -
          smooth((aside - branch.width - 6) / (SKI.TRAIL_OUT - SKI.TRAIL_IN));
        const {width} = branch;
        const aimOff =
          clamp(b.off, -width, width) * smooth((aside - width + 6) / 14);
        branchAt(line, branch, b.down + BRANCH_AHEAD, aimOff, p);
        out.yaw = Math.atan2(p.x - x, p.z - z);
        return out;
      }
      if (!round) return down.way(x, z, out);
      out.left = length - gone;
      out.off = out.stray = off;
      out.onTrail =
        1 -
        smooth((Math.abs(off) - SKI.TRAIL_IN) / (SKI.TRAIL_OUT - SKI.TRAIL_IN));
      // Keep centered down the middle of the groomed run, then fade to pure
      // trail tangent past the outer edge so peeling off-piste has no magnet
      const aimOff =
        clamp(off, -RUN.WIDTH, RUN.WIDTH) * smooth((Math.abs(off) - 42) / 16);
      wayRoundAt(line, gone + AHEAD, aimOff, p);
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
    wild: !!line.wild,
    bottomY: Math.max(SKI.WATER_FLOOR, line.y0 + 12),
    lowY: line.y0 + Math.max(60, (line.y1 - line.y0) * 0.22),
    summit: {x: line.x1, z: line.z1},
    start: (out = {}) => runAt(line, 12, 0, out),
    way(x, z, out = {}) {
      const down = downAt(x, z);
      out.left = length - down;
      runAt(line, down, 0, p);
      out.off = (z - p.z) * line.dx - (x - p.x) * line.dz;
      out.stray = out.off;
      const aimOff =
        clamp(out.off, -RUN.WIDTH, RUN.WIDTH) *
        smooth((Math.abs(out.off) - 42) / 16);
      runAt(line, down + AHEAD, aimOff, p);
      out.yaw = Math.atan2(p.x - x, p.z - z);
      let guideDist = Math.abs(out.off);
      // In among the glade's trees, keep a gentle guide through the lane while
      // entering or riding inside it, releasing freely once you carve past it
      const {from, to} = line.glade ?? {from: Infinity, to: 0};
      const near = clamp(Math.min(down - from + 50, to - down) / 50, 0, 1);
      const laneOff = out.off - gladeLane(down);
      const inGlade = 1 - smooth((laneOff - 30) / 26);
      const wood = near * clamp((out.off - GLADE.IN + 14) / 16, 0, 1) * inGlade;
      if (wood > 0) {
        const SOON = 62;
        runAt(line, down + SOON, gladeLane(down + SOON), p);
        const yaw = Math.atan2(p.x - x, p.z - z);
        out.yaw = turnTo(out.yaw + turnTo(yaw - out.yaw) * wood);
        out.stray += (laneOff - out.off) * wood;
        guideDist = Math.min(guideDist, Math.abs(laneOff));
      }
      out.onTrail =
        1 - smooth((guideDist - SKI.TRAIL_IN) / (SKI.TRAIL_OUT - SKI.TRAIL_IN));
      return out;
    },
  };
}

/** A skier standing at (x, z), facing down. */
export function newSkier(course, ground, at = course.start()) {
  const way = course.way(at.x, at.z);
  const y = ground(at.x, at.z);
  return {
    x: at.x,
    y,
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
    onTrail: way.onTrail ?? 1,
    gx: 0, // The slope under them, smoothed
    gz: 0,
    speed: 6, // along the ground, seen from above
    lean: 0, // Into the turn, radians, + to the left
    scrape: 0, // 0 to 1, how long and how far side on
    skid: 0, // 0 to 1, how hard the edges carve or scrape
    tuck: 0,
    brake: 0, // 0 to 1, intentional speed-check / snowplow brake
    air: 0, // Seconds off the ground, 0 on it
    bend: 0, // How far the knees give, 0 to 1
    bendRate: 0,
    fallen: 0, // Seconds of a tumble left
    flat: 0, // Seconds without losing altitude in a valley floor or basin
    minY: y,
    done: false, // Over the finish
    since: 0, // and for how long
    // What happened this frame, for the sounds and the snow
    landed: 0,
    tookOff: 0,
    fell: false,
  };
}

/** Off something round standing at (x, z), `reach` from its middle to yours:
 *  glancing along it, downhill, or tumbling if you hit it square on and fast.
 *  Returns how hard you went into it, or -1 if you're clear of it. */
export function glance(s, x, z, reach) {
  const dx = s.x - x;
  const dz = s.z - z;
  const far = Math.hypot(dx, dz);
  if (far > reach) return -1;
  const ux = far > 0.01 ? dx / far : Math.cos(s.yaw);
  const uz = far > 0.01 ? dz / far : -Math.sin(s.yaw);
  s.x = x + ux * reach;
  s.z = z + uz * reach;
  const into = -(s.vx * ux + s.vz * uz);
  const tx = -uz;
  const tz = ux;
  const tang = s.vx * tx + s.vz * tz;
  const downSign = Math.sin(s.way) * tx + Math.cos(s.way) * tz >= 0 ? 1 : -1;
  const slideDir = Math.abs(tang) > 3 ? Math.sign(tang) : downSign;
  if (into > 28 && into / Math.max(1, s.speed) > 0.65) {
    s.vx += ux * into * 1.25 + tx * slideDir * 6;
    s.vz += uz * into * 1.25 + tz * slideDir * 6;
    tumble(s);
    return into;
  }
  // Deflect around the obstacle along the downhill tangent so you never wedge
  const keepSpeed = Math.max(12, s.speed * 0.75);
  const outPush = Math.max(4, into * 0.45);
  s.vx = ux * outPush + tx * slideDir * keepSpeed;
  s.vz = uz * outPush + tz * slideDir * keepSpeed;
  return into;
}

// Held up among trees that send you back and forth between them: after HELD
// seconds without getting further than AWAY (units) you slip out between
// them, at least this fast, until you're clear
const SNAG = {HELD: 0.9, AWAY: 14, SINCE: 0.5, SPEED: 16};
export const newSnag = () => ({x: 0, z: 0, held: 0, since: 9, loose: false});
/** Each frame, `touching` whether you're up against a tree. Returns whether
 *  the trees should let you by. */
export function stepSnag(snag, s, touching, dt) {
  snag.since = touching ? 0 : snag.since + dt;
  if (Math.hypot(s.x - snag.x, s.z - snag.z) > SNAG.AWAY) {
    Object.assign(snag, {x: s.x, z: s.z, held: 0});
    if (!touching) snag.loose = false;
  } else if (snag.since < SNAG.SINCE) {
    snag.held += dt;
    if (snag.held > SNAG.HELD) snag.loose = true;
  }
  if (snag.loose && !(s.fallen > 0) && Math.hypot(s.vx, s.vz) < SNAG.SPEED) {
    s.vx = Math.sin(s.way) * SNAG.SPEED;
    s.vz = Math.cos(s.way) * SNAG.SPEED;
  }
  return snag.loose;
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
 * Moves the skier on. steer is -1 (right) to 1 (left), tuck 0 to 1,
 * brake 0 to 1; ground(x, z) the drawn ground's height.
 */
export function stepSkier(
  s,
  delta,
  {steer = 0, tuck = 0, brake = 0},
  course,
  ground
) {
  s.landed = 0;
  s.tookOff = 0;
  s.fell = false;
  const n = Math.max(1, Math.ceil(delta / SKI.STEP));
  for (let i = 0; i < n; i++) {
    step(
      s,
      delta / n,
      clamp(steer, -1, 1),
      clamp(tuck, 0, 1),
      clamp(brake, 0, 1),
      course,
      ground
    );
  }
  return s;
}

// Broad downhill fall line at (x, z) for off-piste freeriding, falling back
// smoothly to outward-from-summit (or current heading) on flat benches.
const _fall = {yaw: 0, steep: 0};
function fallLine(x, z, curWay, summit, ground, out = _fall) {
  const b = SKI.BROAD;
  const bgx = (ground(x + b, z) - ground(x - b, z)) / (2 * b);
  const bgz = (ground(x, z + b) - ground(x, z - b)) / (2 * b);
  const steep = Math.hypot(bgx, bgz);
  out.steep = steep;
  let fallback = curWay;
  if (summit) {
    const ox = x - summit.x;
    const oz = z - summit.z;
    if (ox * ox + oz * oz > 100) fallback = Math.atan2(ox, oz);
  }
  if (steep < 0.04) {
    out.yaw = fallback;
    return out;
  }
  const slopeYaw = Math.atan2(-bgx, -bgz);
  const weight = smooth((steep - 0.04) / 0.09);
  out.yaw = turnTo(fallback + turnTo(slopeYaw - fallback) * weight);
  return out;
}

const _way = {};
function step(s, dt, steer, tuck, brake, course, ground) {
  if (!s.done) {
    course.way(s.x, s.z, _way);
    s.left = _way.left;
    s.off = _way.off;
    s.stray = _way.stray;
    const onTrail = _way.onTrail ?? 1;
    s.onTrail = onTrail;
    let targetWay = _way.yaw;
    let broadSteep = 1;
    if (onTrail < 1) {
      const f = fallLine(s.x, s.z, s.way, course.summit, ground);
      broadSteep = f.steep;
      targetWay =
        onTrail <= 0
          ? f.yaw
          : turnTo(f.yaw + turnTo(_way.yaw - f.yaw) * onTrail);
    }
    // (eased, as the trail or mountainside curves)
    s.way += turnTo(targetWay - s.way) * Math.min(1, dt * 2.6);
    if (onTrail > 0.35) {
      s.flat = 0;
      s.done = s.left <= 0;
    } else {
      const inValley = course.lowY != null && s.y <= course.lowY;
      if (s.y < s.minY - 2) {
        s.minY = s.y;
        s.flat = 0;
      } else if (inValley && (broadSteep < 0.085 || s.speed > 4)) {
        s.flat += dt;
      } else {
        s.flat = 0;
      }
      if ((course.bottomY != null && s.y <= course.bottomY) || s.flat > 3) {
        s.done = true;
      }
    }
  }
  const flying = s.air > 0;
  const down = s.fallen > 0;
  if (s.done) {
    s.since += dt;
    // Swinging round to a stop
    steer = s.lean < 0 ? -1.2 : 1.2;
    tuck = 0;
    brake = 0;
  }

  // The skis: full carving authority everywhere on the mountain (no trail leash)
  const across = Math.sign(steer) * Math.pow(Math.abs(steer), 1.4);
  const to = turnTo(s.way + across * SKI.ACROSS - s.yaw);
  const most = Math.min(SKI.TURN, SKI.CARVE / Math.max(1, s.speed));
  let want = down ? 0 : clamp(to * SKI.EAGER, -most, most);
  if (flying) want *= 0.45;
  s.rate += (want - s.rate) * Math.min(1, dt / SKI.QUICK);
  s.yaw = turnTo(s.yaw + s.rate * dt);
  s.tuck += ((down || brake > 0.1 ? 0 : tuck) - s.tuck) * Math.min(1, dt * 5);
  s.brake += ((down ? 0 : brake) - s.brake) * Math.min(1, dt / 0.2);

  // The hill
  const f = SKI.FEEL;
  const gx = (ground(s.x + f, s.z) - ground(s.x - f, s.z)) / (2 * f);
  const gz = (ground(s.x, s.z + f) - ground(s.x, s.z - f)) / (2 * f);
  const soft = Math.min(1, dt * (flying ? 4 : 11));
  s.gx += (gx - s.gx) * soft;
  s.gz += (gz - s.gz) * soft;

  // Wild peaks (Wild Peak) stay floaty deep powder everywhere, not just off-piste
  const powder = course.wild
    ? Math.max(0.55, 1 - (s.onTrail ?? 1))
    : 1 - (s.onTrail ?? 1);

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
      // Allow wide joyful traverses across slopes before heavy braking kicks in
      const sideOn = clamp(
        Math.max(
          (turned - 0.92) / 0.34,
          Math.abs(to) < 0.2 ? (Math.abs(steer) - 0.84) / 0.16 : 0
        ),
        0,
        1
      );
      s.scrape +=
        (sideOn - s.scrape) *
        Math.min(1, dt / (sideOn > s.scrape ? SKI.SETTLE : 0.15));
      const scrape = s.scrape * s.scrape;
      const airDrag =
        SKI.AIR + (SKI.TUCKED - SKI.AIR) * s.tuck + SKI.POWDER_AIR * powder;
      const drag =
        SKI.GLIDE +
        SKI.POWDER_GLIDE * powder +
        (s.done
          ? 28 + 25 * s.since
          : scrape * SKI.SCRAPE + s.brake * SKI.BRAKE) +
        airDrag * along * along;
      const before = along;
      along = Math.sign(along) * Math.max(0, Math.abs(along) - drag * dt);
      if (before < SKI.POLE && turned < 1.05 && s.brake < 0.25 && !s.done) {
        along += 26 * dt;
      }
      const edge = Math.min(1, was / 22);
      // Fast carving lean and intentional braking both drive edge snow spray
      const carve = clamp((Math.abs(s.lean) - 0.13) * 1.45, 0, 0.85);
      const hard = clamp(
        slip * 3 +
          scrape +
          s.brake * 0.95 +
          carve +
          Math.abs(s.rate * was) / 110,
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
    // Tucking absorbs bumps to stay glued to snow; upright pops off natural lips
    const popAt = SKI.POP * (0.9 + 0.45 * s.tuck);
    if (!down && s.speed > 25 && real < s.vy - popAt) {
      s.air = dt;
      s.tookOff = Math.max(s.tookOff, s.vy - real);
      s.bendRate -= 2.4;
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
      s.bendRate += Math.min(10, hit * 0.22);
      const hardCap = SKI.HARD * (1 + SKI.POWDER_CUSHION * powder);
      if (hit > hardCap) {
        tumble(s);
      } else if (powder > 0.2 && hit > 35) {
        // Soft powder absorbs big shortcut drops with a gentle speed scrub
        const scrub = 1 - 0.16 * powder * clamp((hit - 35) / 80, 0, 1);
        s.vx *= scrub;
        s.vz *= scrub;
      }
    }
  }

  // Leaning in: dynamic turn centripetal lean plus sustained edge angulation
  // while holding a wide carve or traverse across the slope
  const holdLean = flying
    ? 0
    : turnTo(s.yaw - s.way) * 0.28 * clamp((s.speed - 12) / 35, 0, 1);
  const lean = down
    ? 0
    : clamp(
        Math.atan((s.rate * s.speed) / SKI.GRAVITY) * (flying ? 0.3 : 0.72) +
          holdLean,
        -0.78,
        0.78
      );
  s.lean += (lean - s.lean) * Math.min(1, dt * 9);
  // The knees: a spring that compresses into carve apexes, unweights between
  // S-turns, and absorbs landings
  const carveLoad =
    flying || down ? 0 : clamp(Math.abs(s.rate * s.speed) / 145, 0, 0.42);
  const unweight =
    !flying && !down && Math.abs(s.lean) > 0.16 && s.rate * s.lean < -0.15
      ? -0.14
      : 0;
  const targetBend = unweight || carveLoad * 0.65;
  s.bendRate += ((targetBend - s.bend) * 90 - s.bendRate * 13) * dt;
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
