// --- THE RACE TRACK: ITS RACERS ---
// Two cars forever racing each other round a track (track-logic.js): their
// line through its corners, how fast each part of it can be driven, and how
// they trail, pull out, pass and pass back. Pure maths, run in Node by
// scripts/test-track.js; race-track.js draws them. They ride their line, not
// physics.
import {TRACK, onTrack, trackAt} from './track-logic.js';

export const RACER = {
  TOP: 250, // Units/s: the player's car does 300
  GRIP: 150, // Sideways: a corner's speed is sqrt(GRIP * its radius)
  ACCEL: 52,
  BRAKE: 120,
  EDGE: 5.5, // As near as a car's middle comes to the edge of the tarmac
  WIDE: 8.5, // Between two cars side by side
  LONG: 17, // and nose to tail
  TOW: 95, // Pulled along this close behind another
  // The one in front eases off beyond this gap, so it stays a race
  CLOSE: 60,
  // How far ahead one sees the player, and how much room it leaves
  LOOK: 110,
  ROOM: 10,
};

// On dirt they're slower, hang their tails out further, and fly off the humps
const ON_DIRT = {
  ...RACER,
  TOP: 215,
  GRIP: 118,
  ACCEL: 46,
  BRAKE: 95,
  EDGE: 4.6,
};
// and flat out nearly all the way round the alien one's banked bends
const ON_GLASS = {...RACER, TOP: 285, GRIP: 330, ACCEL: 70, EDGE: 7};
const KINDS = {circuit: RACER, rally: ON_DIRT, alien: ON_GLASS};
// How far a bend swings their tails out, and the most (radians)
const SLIDE = {
  circuit: [0.0016, 0.24],
  rally: [0.0038, 0.52],
  alien: [0.0004, 0.14],
};
const GRAVITY = 40; // (the buggy's: BUGGY_AIR)
const carsOn = (track) => KINDS[track.kind];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** The racing line: how far right of the middle it is at each point. */
export function racingLine(track) {
  const {n} = track;
  const most = track.half - carsOn(track).EDGE;
  const line = new Float32Array(n);
  // Pulled straight like a string between the edges: first in long strides,
  // then in shorter ones
  const nx = new Float32Array(n);
  const nz = new Float32Array(n);
  const p = {};
  for (let i = 0; i < n; i++) {
    trackAt(track, i, 0, p);
    nx[i] = -p.tz;
    nz[i] = p.tx;
  }
  for (const stride of [12, 6, 3, 2]) {
    for (let pass = 0; pass < 40; pass++) {
      for (let i = 0; i < n; i++) {
        const a = (i + n - stride) % n;
        const b = (i + stride) % n;
        const mx =
          (track.x[a] + nx[a] * line[a] + track.x[b] + nx[b] * line[b]) / 2;
        const mz =
          (track.z[a] + nz[a] * line[a] + track.z[b] + nz[b] * line[b]) / 2;
        const want = (mx - track.x[i]) * nx[i] + (mz - track.z[i]) * nz[i];
        line[i] = clamp(line[i] + (want - line[i]) * 0.6, -most, most);
      }
    }
  }
  return line;
}

/** How fast each point of `line` can be driven, slowing in time for each. */
export function lineSpeeds(track, line) {
  const {n} = track;
  const {TOP, GRIP, ACCEL, BRAKE} = carsOn(track);
  const xs = [];
  const zs = [];
  const p = {};
  for (let i = 0; i < n; i++) {
    trackAt(track, i, line[i], p);
    xs.push(p.x);
    zs.push(p.z);
  }
  const speed = new Float32Array(n);
  const R = 4;
  for (let i = 0; i < n; i++) {
    const a = (i + n - R) % n;
    const b = (i + R) % n;
    const x0 = xs[i] - xs[a];
    const z0 = zs[i] - zs[a];
    const x1 = xs[b] - xs[i];
    const z1 = zs[b] - zs[i];
    const turn = Math.abs(Math.atan2(x0 * z1 - z0 * x1, x0 * x1 + z0 * z1));
    const l = (Math.hypot(x0, z0) + Math.hypot(x1, z1)) / 2;
    speed[i] = Math.min(TOP, Math.sqrt((GRIP * l) / Math.max(turn, 1e-4)));
  }
  const {STEP} = TRACK;
  for (let i = 2 * n - 1; i >= 0; i--) {
    const v = speed[(i + 1) % n];
    speed[i % n] = Math.min(speed[i % n], Math.sqrt(v * v + 2 * BRAKE * STEP));
  }
  for (let i = 0; i < 2 * n; i++) {
    const v = speed[i % n];
    const k = (i + 1) % n;
    speed[k] = Math.min(speed[k], Math.sqrt(v * v + 2 * ACCEL * STEP));
  }
  return speed;
}

/** A pair on the track, one just behind the other, `f` points along. */
export function makeRace(track, f = 0) {
  const line = racingLine(track);
  const speeds = lineSpeeds(track, line);
  const car = (behind, phase) => {
    const at = (f - behind / TRACK.STEP + track.n) % track.n;
    return {
      f: at, // points along, going round and round
      lap: 0,
      across: line[Math.floor(at)],
      drift: 0, // how fast that's changing
      speed: speeds[Math.floor(at)],
      phase, // of its better and worse moments
      brake: 0,
      kick: 0, // sideways, off a bump
      x: 0,
      y: 0,
      z: 0,
      heading: 0,
      pitch: 0,
      roll: 0,
      steer: 0,
      slide: 0, // how far its tail hangs out (radians)
      up: 0, // over the road, off a hump
      rise: 0, // how fast it's going up
      landed: 0, // how hard it came down, this step
    };
  };
  const race = {
    track,
    line,
    speeds,
    time: 0,
    cars: [car(0, 0), car(30, 2.4)],
    passes: 0,
    leader: 0,
  };
  for (const c of race.cars) place(race, c, 0);
  return race;
}

const at = (arr, f) => {
  const n = arr.length;
  const i = Math.floor(f) % n;
  return arr[i] + (arr[(i + 1) % n] - arr[i]) * (f - Math.floor(f));
};

const _p = {};
function place(race, c, dt) {
  const {track} = race;
  trackAt(track, c.f, c.across, _p);
  c.x = _p.x;
  fly(c, _p.y, _p.slope * c.speed, dt);
  c.z = _p.z;
  // Along the track and a little across it as it moves over, the tail out in
  // the tight corners
  const bend = at(track.bends, c.f);
  const [much, most] = SLIDE[track.kind];
  const want = clamp(bend * c.speed * c.speed * much, -most, most);
  c.slide += (want - c.slide) * Math.min(1, dt * 5);
  const yaw = Math.atan2(c.drift, Math.max(c.speed, 40));
  const fx = _p.tx * Math.cos(yaw) - _p.tz * Math.sin(yaw);
  const fz = _p.tz * Math.cos(yaw) + _p.tx * Math.sin(yaw);
  c.heading = Math.atan2(-fx, -fz) - c.slide;
  c.roll = -Math.atan(_p.bank);
  // (in the air its nose follows the way it's going)
  const slope = c.up > 0 ? (c.rise * 0.6) / Math.max(c.speed, 40) : _p.slope;
  const pitch = Math.atan(slope);
  c.pitch = dt > 0 ? c.pitch + (pitch - c.pitch) * Math.min(1, dt * 9) : pitch;
  c.steer = clamp(-bend * 12 + c.slide * 1.2, -0.45, 0.45);
}

// Up and down: on the road at height `y`, which climbs at `climb` a second,
// or over it once that falls away faster than the car does
function fly(c, y, climb, dt) {
  c.landed = 0;
  const drop = c.rise - GRAVITY * dt;
  const high = dt > 0 ? c.y + ((c.rise + drop) / 2) * dt : y;
  if (high > y + 0.02 && (c.up > 0 || drop - climb > 6)) {
    c.up = high - y;
    c.rise = drop;
    c.y = high;
    return;
  }
  if (c.up > 0) c.landed = climb - drop;
  c.up = 0;
  // (still on its way up as the road levels off under it)
  c.rise = Math.max(climb, drop);
  c.y = y;
}

/** How far (units) car a is in front of b, going round: + or -. */
export function gapBetween(race, a, b) {
  const {n} = race.track;
  let d = a.f - b.f;
  if (d > n / 2) d -= n;
  if (d < -n / 2) d += n;
  return d * TRACK.STEP;
}

/**
 * Moves both on by dt seconds. `player` ({f, across, speed} on this track, or
 * null) is steered round, and followed where there's no room.
 */
export function stepRace(race, dt, player = null) {
  const {track, line, speeds, cars} = race;
  const {TOW, CLOSE, WIDE, LONG, ACCEL, BRAKE, EDGE} = carsOn(track);
  const most = track.half - EDGE;
  race.time += dt;
  for (const c of cars) {
    const o = c === cars[0] ? cars[1] : cars[0];
    const ahead = gapBetween(race, o, c); // (+: the other's in front)
    // Each has better and worse moments, so now one's quicker, now the other
    let pace =
      0.965 +
      0.035 * Math.sin(race.time * 0.13 + c.phase * 1.7) +
      0.02 * Math.sin(race.time * 0.047 + c.phase * 3.1);
    if (ahead > 0 && ahead < TOW) pace += 0.034;
    else if (ahead >= TOW) pace += Math.min(0.12, 0.05 + ahead / 6000);
    if (ahead < -CLOSE) pace -= Math.min(0.14, (-ahead - CLOSE) / 1200);
    let target = at(speeds, c.f) * pace;

    // Its line, moved over for the other alongside (or about to be)
    let to = at(line, c.f);
    if (Math.abs(ahead) < 70) {
      const near = 1 - Math.max(0, Math.abs(ahead) - 32) / 38;
      if (ahead > 0 || (ahead === 0 && c === cars[0])) {
        // Coming up behind: out to whichever side has more room, and stay
        c.side ??= o.across > 0 ? -1 : 1;
        to += (clamp(o.across + c.side * WIDE, -most, most) - to) * near;
      } else {
        // In front: leaves the one alongside room
        const side = Math.sign(c.across - o.across) || 1;
        const room = clamp(o.across + side * WIDE, -most, most);
        if (Math.abs(to - o.across) < WIDE) to += (room - to) * near;
      }
    } else {
      c.side = null;
    }
    // No way past yet: stays behind
    if (
      ahead > 0 &&
      ahead < LONG + 8 &&
      Math.abs(o.across - c.across) < WIDE - 2
    ) {
      target = Math.min(target, o.speed - (ahead < LONG ? 12 : 0));
    }
    if (player) {
      const d = gapBetween(race, player, c);
      if (d > -8 && d < RACER.LOOK) {
        const {ROOM} = RACER;
        if (Math.abs(to - player.across) < ROOM) {
          const right = player.across + ROOM;
          const left = player.across - ROOM;
          const by = c.across > player.across ? right : left;
          to = Math.abs(by) <= most ? by : by === right ? left : right;
        }
        if (d > 0 && d < 45 && Math.abs(c.across - player.across) < 6.5) {
          target = Math.min(target, Math.max(0, player.speed + (d - 24) * 1.5));
        }
      }
    }
    const was = c.speed;
    c.speed += clamp(target - c.speed, -BRAKE * dt * 1.4, ACCEL * dt * 1.15);
    c.speed = Math.max(0, c.speed);
    // Across no faster than it could steer
    // (and quickly out of the other's way)
    const apart = c.across - o.across;
    if (Math.abs(ahead) < LONG && Math.abs(apart) < WIDE - 1.5) {
      to = clamp(c.across + (Math.sign(apart) || c.side || 1) * 8, -most, most);
    }
    const quick = Math.min(26, c.speed * 0.16);
    const drift = clamp((to - c.across) * 2.2, -quick, quick) + c.kick;
    c.drift += (drift - c.drift) * Math.min(1, dt * 6);
    c.kick *= Math.exp(-3 * dt);
    c.across = clamp(c.across + c.drift * dt, -most, most);
    // Along it, further round the outside of a bend
    const round = 1 - at(track.bends, c.f) * c.across;
    c.f += (c.speed * dt) / (TRACK.STEP * clamp(round, 0.7, 1.4));
    if (c.f >= track.n) {
      c.f -= track.n;
      c.lap++;
    }
    const slowing = dt > 0 ? (was - c.speed) / dt : 0;
    const braking = slowing > 15 ? clamp(slowing / 60, 0.5, 1) : 0;
    c.brake += (braking - c.brake) * Math.min(1, dt * 9);
    place(race, c, dt);
  }
  const lead = gapBetween(race, cars[0], cars[1]) >= 0 ? 0 : 1;
  if (lead !== race.leader) {
    race.leader = lead;
    race.passes++;
  }
}

/** One bumped: pushed along `push` ({x, z}) and slowed to `keep` of it. */
export function bumpRacer(race, c, push, keep) {
  const p = trackAt(race.track, c.f, 0, _p);
  c.kick += (push.x * -p.tz + push.z * p.tx) * 22;
  c.speed *= keep;
}

// --- YOUR LAPS ---
// Timed from the first time you cross the start line. Running wide is fine,
// but one with a corner cut off doesn't count.
const LAP_WIDE = 30; // This far off its edge is still on it
const LAP_SKIP = 14; // Points missed by the time you're back on: a cut

export const makeLap = () => ({at: null, gone: 0, time: 0, on: false});

/**
 * Follows you round: `spot` is where you are on the track ({f, across}), or
 * null. The seconds a lap took as you finish one, or 0.
 */
export function stepLap(lap, track, spot, dt) {
  const {n} = track;
  lap.time += dt;
  if (!spot || Math.abs(spot.across) > track.half + LAP_WIDE) return 0;
  const before = lap.at;
  lap.at = spot.f;
  if (before === null) return 0;
  let step = spot.f - before;
  if (step > n / 2) step -= n;
  if (step < -n / 2) step += n;
  if (Math.abs(step) > LAP_SKIP) {
    lap.on = false;
    return 0;
  }
  lap.gone += step;
  // (going the right way over the line, having been all the way round)
  if (step <= 0 || before + step < n) return 0;
  const since = ((before + step - n) / step) * dt;
  const took = lap.time - since;
  const whole = lap.on && lap.gone > n * 0.9;
  lap.on = true;
  lap.time = since;
  lap.gone = 0;
  return whole ? took : 0;
}

// --- RACING HELP ---
// Optional driving help on race tracks: auto-pace once rolling so you don't
// have to hold forward or lock cruise at max, late safety-net corner braking
// using the track's own corner speeds, and Mario-Kart-style edge-only smart
// steering that leaves the inner corridor 100% manual while catching wide
// slides near the kerb. Pure maths here, tested in Node by scripts/test-track.js.
export const ASSIST = {
  // Reach beyond the road edge where help still catches a wide run
  REACH: 32,
  // Auto-pace target cruise speed per track kind (below buggy's 300 top speed)
  PACE: {circuit: 265, rally: 230, alien: 295},
  // Buggy's comfortable grippy cornering accel (units/s^2; BUGGY_DRIVE.MAX_CORNERING
  // is 115 at full lock, ~85 below the 0.75 drift knee)
  CORNER_GRIP: {circuit: 82, rally: 58, alien: 84},
  // Realistic look-ahead braking deceleration (units/s^2)
  DECEL: {circuit: 48, rally: 36, alien: 52},
  // Inner fraction of track half-width with zero steering intervention (free line)
  SAFE_CORRIDOR: 0.55,
  // Lookahead time (s) for predicting whether you're heading off the edge
  PREDICT_TIME: 0.48,
  // Edge cushion cap when hands-off (too weak to autopilot tight bends on its own)
  HANDS_OFF_STEER: 0.52,
  // Edge cushion cap when player is actively steering into a turn (just under
  // LEAN_STEER = 0.75 on tarmac, ramping up to full lock right at the kerb)
  MAX_EDGE_STEER: 0.74,
  MAX_RECOVERY_STEER: 0.98,
  // Safety-net braking deceleration cap (units/s^2)
  BRAKE_CAP: 84,
};

export const makeAssistState = () => ({paceActive: false});

// Precomputed per-track comfortable buggy corner speeds (WeakMap, zero repeat cost)
const assistSpeedsCache = new WeakMap();
function buggyCornerSpeeds(track) {
  let cached = assistSpeedsCache.get(track);
  if (cached) return cached;
  const {n, bends, bank} = track;
  const top = ASSIST.PACE[track.kind] ?? ASSIST.PACE.circuit;
  const grip = ASSIST.CORNER_GRIP[track.kind] ?? ASSIST.CORNER_GRIP.circuit;
  const decel = ASSIST.DECEL[track.kind] ?? ASSIST.DECEL.circuit;
  const speed = new Float32Array(n);
  // Local curvature-limited speed (including banking support on the alien track,
  // and respecting buggySteerLimit's wide turning radius above ~235 u/s)
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let d = -2; d <= 2; d++) {
      c = Math.max(c, Math.abs(bends[(i + d + n) % n]));
    }
    const b = Math.abs(bank?.[i] ?? 0);
    const lat = grip + GRAVITY * b * 0.4;
    let v = c > 1e-4 ? Math.sqrt(lat / c) : top;
    if (c > 1 / 480) v = Math.min(v, 225);
    speed[i] = Math.min(top, Math.max(44, v));
  }
  // Backward braking pass so we begin slowing in time for every corner
  const {STEP} = TRACK;
  for (let i = 2 * n - 1; i >= 0; i--) {
    const nextV = speed[(i + 1) % n];
    const k = i % n;
    const cap = Math.sqrt(nextV * nextV + 2 * decel * STEP);
    if (cap < speed[k]) speed[k] = cap;
  }
  assistSpeedsCache.set(track, speed);
  return speed;
}

const _aim = {};
const _wrapAngle = (a) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

/**
 * Evaluates Racing help for the player's buggy on `track`. Writes into `out`
 * ({active, steerIn, joyY, cruise, brakeAccel, brakeLight}) and updates
 * `assistState` in place.
 *
 * `input.mode` can be 'all' (pace + brake + edge), 'edge', 'brake' (pace +
 * brake), 'manual' (edge + brake, no auto-pace), or 'off'.
 */
export function assistTrackDrive(track, car, input, assistState, out = {}) {
  out.active = false;
  out.steerIn = input.steerIn;
  out.joyY = input.joyY;
  out.cruise = input.cruise;
  out.brakeAccel = 0;
  out.brakeLight = 0;

  const mode = input.mode || 'off';
  if (mode === 'off' || !track) {
    if (assistState) assistState.paceActive = false;
    return out;
  }

  const hit = onTrack(track, car.x, car.z, track.half + ASSIST.REACH);
  if (
    !hit ||
    car.y < hit.y - 12 ||
    car.y > hit.y + (track.kind === 'circuit' ? 14 : 42)
  ) {
    if (assistState) assistState.paceActive = false;
    return out;
  }
  // Copy fields from onTrack's shared scratch object before any further calls
  const f = hit.f;
  const curAcross = hit.across;
  const tx = hit.tx;
  const tz = hit.tz;

  const fx = -Math.sin(car.yaw);
  const fz = -Math.cos(car.yaw);
  const aligned = fx * tx + fz * tz;
  // Facing backwards/sideways or reversing: stay out of the player's way
  if (aligned < 0.25 || (input.joyY < -0.05 && car.forward <= 1)) {
    if (assistState) assistState.paceActive = false;
    return out;
  }

  out.active = true;
  const usePace = mode === 'all' || mode === 'brake';
  const useBrake = mode === 'all' || mode === 'brake' || mode === 'manual';
  const useEdge = mode === 'all' || mode === 'edge' || mode === 'manual';

  // --- 1. AUTO-PACE ---
  // Wait parked on the grid until the player gives forward intent or is rolling;
  // disengage cleanly when braked to a stop so you can park or reverse.
  if (usePace && assistState) {
    if (!assistState.paceActive) {
      if (input.joyY > 0.05 || input.cruise > 10 || car.forward > 18) {
        assistState.paceActive = true;
      }
    } else if ((input.joyY < -0.05 || input.hardBrake) && car.forward < 3) {
      assistState.paceActive = false;
    }
    if (assistState.paceActive) {
      const pace = ASSIST.PACE[track.kind] ?? ASSIST.PACE.circuit;
      out.cruise = Math.min(input.top, Math.max(input.cruise, pace));
    }
  }

  // --- 2. LATE SAFETY-NET CORNER BRAKING ---
  if (useBrake || (usePace && assistState?.paceActive)) {
    const cornerSpeeds = buggyCornerSpeeds(track);
    // Look slightly ahead (~0.25 s) to account for steering/braking inertia
    const lead = clamp((Math.max(0, car.forward) * 0.25) / TRACK.STEP, 1, 7);
    const safeSpeed = Math.min(at(cornerSpeeds, f), at(cornerSpeeds, f + lead));
    // Holding forward gives a slight push allowance into bends without
    // overriding the safety net
    const pushBonus = input.joyY > 0.05 ? 1 + 0.04 * input.joyY : 1;
    const limitSpeed = safeSpeed * pushBonus;

    if (usePace && assistState?.paceActive) {
      out.cruise = Math.min(out.cruise, safeSpeed);
    } else if (useBrake && car.forward > safeSpeed - 8) {
      out.cruise = Math.min(out.cruise, safeSpeed);
    }

    if (useBrake && !car.airborne && !input.hardBrake && input.joyY >= -0.05) {
      if (car.forward > limitSpeed - 6 && out.joyY > 0) {
        const keep = clamp((limitSpeed + 2 - car.forward) / 8, 0, 1);
        out.joyY *= keep;
      }
      if (car.forward > limitSpeed + 2) {
        const over = car.forward - (limitSpeed + 2);
        const frac = clamp(over / 30, 0, 1);
        out.brakeAccel = ASSIST.BRAKE_CAP * frac;
        out.brakeLight = clamp(frac * 0.85, 0, 0.85);
      }
    }
  }

  // --- 3. EDGE-ONLY SMART STEERING ---
  if (useEdge && !car.airborne && car.forward > 12) {
    const T = ASSIST.PREDICT_TIME;
    const px = car.x + car.velX * T;
    const pz = car.z + car.velZ * T;
    const predHit = onTrack(track, px, pz, track.half + 70);
    const latVel = car.velX * -tz + car.velZ * tx;
    const predAcross = predHit ? predHit.across : curAcross + latVel * T;

    const curAbs = Math.abs(curAcross);
    const predAbs = Math.abs(predAcross);
    const sideSign =
      predAbs > curAbs ? Math.sign(predAcross) : Math.sign(curAcross);

    if (sideSign !== 0) {
      const safeHalf = track.half * ASSIST.SAFE_CORRIDOR;
      const curExcess = Math.max(
        0,
        (curAbs - safeHalf) / (track.half - safeHalf)
      );
      const predSafe = safeHalf * 1.08;
      const predExcess = Math.max(
        0,
        (predAbs - predSafe) / (track.half * 1.02 - predSafe)
      );
      let edgeWeight = clamp(Math.max(curExcess, predExcess), 0, 1);
      edgeWeight = edgeWeight * edgeWeight * (3 - 2 * edgeWeight);

      // Deliberate exit hatch: holding firm outward steer past the safe
      // corridor fades edge steering off so you can always leave the track.
      const outwardSteer = -input.steerIn * sideSign;
      if (curAbs > safeHalf * 0.9 && outwardSteer > 0.55) {
        edgeWeight *= clamp(1 - (outwardSteer - 0.55) / 0.3, 0, 1);
      }

      if (edgeWeight > 0.001) {
        const v = Math.max(20, car.forward);
        const lookSteps = clamp((v * 0.25) / TRACK.STEP, 2, 8);
        trackAt(track, f + lookSteps, 0, _aim);
        const trackYaw = Math.atan2(-_aim.tx, -_aim.tz);
        // Aim back to the near edge of the safe corridor (never yanking across
        // to the far side of the road)
        const targetAcross = clamp(curAcross, -safeHalf, safeHalf);
        const acrossErr = curAcross - targetAcross;
        const returnAngle = clamp(acrossErr * 0.048, -0.62, 0.62);
        const desiredYaw = trackYaw + returnAngle;
        const headingErr = _wrapAngle(desiredYaw - car.yaw);

        // Curvature feedforward matching BUGGY_DRIVE.MAX_CORNERING (115) and
        // MAX_TURN_RADIUS (500): negative bend is a left turn (+steerIn)
        const kappa =
          (at(track.bends, f) + at(track.bends, f + lookSteps)) * 0.5;
        const maxCurv = Math.max(115 / (v * v), 1 / 500);
        const curveSteer = -kappa / maxCurv;

        const inward = sideSign;
        // Hands-off gets only a gentle guardrail nudge (not enough to autopilot
        // laps); actively steering into the turn unlocks the full kerb catch.
        const playerHelping = clamp((input.steerIn * inward) / 0.2, 0, 1);
        const nearEdge = clamp(
          (Math.max(curAbs, predAbs * 0.92) - track.half * 0.65) /
            (track.half * 0.35),
          0,
          1
        );
        const activeCap =
          ASSIST.MAX_EDGE_STEER +
          (ASSIST.MAX_RECOVERY_STEER - ASSIST.MAX_EDGE_STEER) * nearEdge;
        const maxSteer =
          ASSIST.HANDS_OFF_STEER +
          (activeCap - ASSIST.HANDS_OFF_STEER) * playerHelping;
        const wantSteer = clamp(
          curveSteer * (0.55 + 0.4 * playerHelping) +
            headingErr * (1.8 + 1.0 * playerHelping) -
            (car.yawRate || 0) * 0.32,
          -maxSteer,
          maxSteer
        );
        if (wantSteer * inward > 0) {
          // If the player is already steering inward at least as hard, keep
          // their stronger input untouched
          if (input.steerIn * inward < wantSteer * inward) {
            const assisted =
              input.steerIn + (wantSteer - input.steerIn) * edgeWeight;
            const cap = Math.max(Math.abs(input.steerIn), maxSteer);
            out.steerIn = clamp(assisted, -cap, cap);
          }
        }
        // Leaning on the guardrail without steering scrubs speed like brushing
        // the kerb, so actively driving corners is always cleaner and quicker
        if (curAbs > track.half * 0.85 && playerHelping < 0.25 && v > 55) {
          const rub = clamp((curAbs - track.half * 0.85) / 8, 0, 1);
          out.brakeAccel = Math.max(
            out.brakeAccel,
            28 * rub * (1 - playerHelping)
          );
        }
      }
    }
  }

  return out;
}
