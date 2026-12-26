// --- HOT AIR BALLOONS: THE FLIGHT MATHS ---
// Pure functions for hot-air-balloons.js (no three.js or scene), so
// scripts/test-hot-air.js can run them in Node: where a flight of balloons
// sets out, how each rides the wind and works its burner to keep its height
// over the land, and when it's gone. Units are world units and seconds; a
// balloon's place is the middle of its envelope.

export const HOT_AIR = {
  // From the middle of the envelope to its sides, and down to the basket
  RADIUS: 26,
  BASKET: 48,
  BASKET_RADIUS: 5,
  MAX: 10,
  // How many set out together: round sunrise and sunset, by day, by night
  GOLDEN: [5, 8],
  DAY: [2, 3],
  NIGHT: [3, 5],
  // Seconds after one flight is left behind until the next
  WAIT_GOLDEN: [15, 40],
  WAIT: [60, 120],
  // How many starts of the game in all have a flight in sight ahead already
  // (the rest wait for theirs, as you do after a warp)
  CLOSE_START: 0.25,
  // How far off a flight appears: one brought for a ride, one there at the
  // start (something to fly to), later (a few pixels tall in the haze), and
  // for someone hardly moving
  FIRST: [950, 1600],
  START: [2600, 3600],
  AHEAD: [5200, 6600],
  STILL: [2800, 3800],
  STILL_SPEED: 40,
  // A flight is spread over this far each way, this far apart at least
  SPREAD: 750,
  SPACING: 170,
  GONE: 9000,
  // Height of the envelope's middle over the ground: what they hold, and
  // the least they ever have
  CRUISE: [190, 600],
  CLEAR: 95,
  WIND: 9,
  // While you ride in one, the wind blows this much harder, so there's more
  // to see go by
  RIDE_WIND: 2.6,
  // How far downwind they look for rising ground
  LOOK: 700,
  // They set out this far from the train, the ferry and the ski runs, and
  // never drift this near a golf course in the first so many units
  KEEP_OFF: 1600,
  DRIFT: 5000,
};

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const within = (rng, [lo, hi]) => lerp(lo, hi, rng());
const TAU = Math.PI * 2;

/** 'golden' near sunrise and sunset, else 'day' or 'night', by the sun's height (-1..1). */
export function hourKind(sunY) {
  if (Math.abs(sunY) < 0.4) return 'golden';
  return sunY > 0 ? 'day' : 'night';
}

/** How many balloons set out together at that hour. */
export function flightSize(rng, kind) {
  const [lo, hi] = HOT_AIR[kind.toUpperCase()];
  return Math.min(hi, lo + Math.floor(rng() * (hi - lo + 1)));
}

/**
 * How many balloons still around leave room for another flight: near
 * sunrise and sunset, a few stragglers get company.
 */
export function stragglers(kind) {
  return kind === 'golden' ? 3 : 0;
}

/** Seconds until the next flight, once the last is left behind. */
export function nextWait(rng, kind) {
  return within(rng, kind === 'golden' ? HOT_AIR.WAIT_GOLDEN : HOT_AIR.WAIT);
}

/** Whether balloons could take off round (x, z): gentle, open, dry land. */
export function goodField(x, z, elevationAt, waterLevel) {
  const mid = elevationAt(x, z);
  if (mid < waterLevel + 3 || mid > 420) return false;
  for (let k = 0; k < 4; k++) {
    const a = (k * TAU) / 4 + 0.4;
    const y = elevationAt(x + Math.cos(a) * 450, z + Math.sin(a) * 450);
    if (y < waterLevel || Math.abs(y - mid) > 130) return false;
  }
  return true;
}

/** Whether a flight from (x, z) would drift by within `reach` of `place`. */
export function driftsBy(x, z, wind, place, reach) {
  const dx = place.x - x;
  const dz = place.z - z;
  const along = clamp(dx * wind.x + dz * wind.z, 0, HOT_AIR.DRIFT);
  return Math.hypot(dx - wind.x * along, dz - wind.z * along) < reach;
}

/**
 * Where the next flight sets out ({x, z}), or null if there's no good field
 * that way: ahead of `at` ({x, z, vx, vz}), or upwind of someone hardly
 * moving, so it drifts by. `first` puts it that far off ([least, most]),
 * `heading` ({x, z}) being the way they look; ok(x, z) turns places down.
 */
export function findField(rng, at, wind, ok, {first = null, heading} = {}) {
  const speed = Math.hypot(at.vx, at.vz);
  const still = !first && speed < HOT_AIR.STILL_SPEED;
  let dx = first ? heading.x : still ? -wind.x : at.vx;
  let dz = first ? heading.z : still ? -wind.z : at.vz;
  const len = Math.hypot(dx, dz) || 1;
  dx /= len;
  dz /= len;
  const range = first ? first : still ? HOT_AIR.STILL : HOT_AIR.AHEAD;
  for (let i = 0; i < 24; i++) {
    // Off to one side first, wider with each try
    const turn = (rng() < 0.5 ? -1 : 1) * lerp(0.12, 0.3 + i * 0.03, rng());
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const far = within(rng, range);
    const x = at.x + (dx * c - dz * s) * far;
    const z = at.z + (dx * s + dz * c) * far;
    if (ok(x, z)) return {x, z};
  }
  return null;
}

/**
 * A flight of `count` balloons spread round (x, z), some still climbing;
 * about half ride near `height` over the ground (the player's), to meet them
 * at eye level.
 */
export function spawnFlight(rng, x, z, count, elevationAt, height, patterns) {
  const out = [];
  const paints = rng() * 100;
  for (let i = 0; i < count; i++) {
    let bx = x;
    let bz = z;
    for (let tries = 0; tries < 12; tries++) {
      const a = rng() * TAU;
      const r = Math.sqrt(rng()) * HOT_AIR.SPREAD;
      bx = x + Math.cos(a) * r;
      bz = z + Math.sin(a) * r;
      if (out.every((o) => Math.hypot(o.x - bx, o.z - bz) > HOT_AIR.SPACING))
        break;
    }
    const [lo, hi] = HOT_AIR.CRUISE;
    const cruise =
      i % 2 === 0
        ? clamp(height + lerp(-130, 130, rng()), lo, hi)
        : lerp(lo, hi, rng());
    const ground = elevationAt(bx, bz);
    out.push({
      x: bx,
      z: bz,
      y: ground + lerp(HOT_AIR.CLEAR + 20, cruise, Math.sqrt(rng())),
      vy: 0,
      cruise,
      // The highest ground from here to a little way downwind
      ground,
      scan: rng(),
      heading: rng() * TAU,
      spin: lerp(-0.03, 0.03, rng()),
      // Each hour's flight goes through the paints from its own start, so no
      // two alike fly together
      paint: Math.floor(paints) + i,
      pattern: Math.floor(rng() * patterns),
      phase: rng() * 10,
      age: 0,
      // Seconds of burning left, until it's lit again at the soonest, and
      // how bright the flame is now
      burning: rng() < 0.3 ? 1.5 : 0,
      rest: rng() * 6,
      flame: 0,
      // Leaning, as a pendulum: how far (rad) and how fast
      leanX: 0,
      leanZ: 0,
      swingX: 0,
      swingZ: 0,
      push: null,
    });
  }
  return out;
}

/** Sets a balloon swinging: (x, z) in rad/s, the way it's pushed. */
export function rock(b, x, z) {
  b.swingX = clamp(b.swingX + z, -0.6, 0.6);
  b.swingZ = clamp(b.swingZ - x, -0.6, 0.6);
}

/** Lights the burner for `seconds` if it isn't lit. */
export function lightBurner(b, seconds) {
  if (b.burning <= 0) b.burning = seconds;
}

/**
 * Moves a balloon on by dt seconds: along the wind ({x, z}, unit), burning
 * now and then to hold its height. Returns whether the burner was just lit.
 */
export function stepBalloon(b, dt, wind, elevationAt, rng) {
  b.age += dt;
  // The wind backs a little with height, so a flight slowly spreads out
  const shear = clamp((b.y - b.ground - 350) / 350, -1, 1) * 0.3;
  const c = Math.cos(shear);
  const s = Math.sin(shear);
  const wx = wind.x * c - wind.z * s;
  const wz = wind.x * s + wind.z * c;
  const speed = HOT_AIR.WIND * (1 + 0.25 * shear);
  b.x += wx * speed * dt;
  b.z += wz * speed * dt;
  if (b.push) {
    b.x += b.push.x * dt;
    b.y += b.push.y * dt;
    b.z += b.push.z * dt;
    const keep = Math.exp(-1.6 * dt);
    b.push.x *= keep;
    b.push.y *= keep;
    b.push.z *= keep;
    if (Math.hypot(b.push.x, b.push.y, b.push.z) < 0.5) b.push = null;
  }

  b.scan -= dt;
  if (b.scan <= 0) {
    b.scan = 1;
    let top = -Infinity;
    for (const d of [0, 60, 160, 320, 500, HOT_AIR.LOOK]) {
      top = Math.max(top, elevationAt(b.x + wx * d, b.z + wz * d));
    }
    b.ground = top;
  }

  // Hot air lifts while it burns, then cools and sinks. A long way too low
  // (a hill ahead), it burns harder and longer
  const need = b.ground + b.cruise - b.y;
  const wasLit = b.burning > 0;
  b.rest -= dt;
  if (!wasLit && (need - b.vy * 6 > 25 || need > 90) && b.rest <= 0) {
    b.burning = lerp(1.4, 2.6, rng()) + clamp(need / 100, 0, 3);
    b.rest = b.burning + lerp(2, 5, rng());
  }
  if (b.burning > 0) {
    b.burning -= dt;
    b.vy += clamp(need / 45, 0.9, 3.5) * dt;
  } else {
    b.vy -= (b.vy > 0 ? 0.35 : 0.14) * dt;
  }
  b.vy = clamp(b.vy, -3.5, 12);
  b.y += b.vy * dt;
  const floor = b.ground + HOT_AIR.CLEAR;
  if (b.y < floor) b.y += Math.min(floor - b.y, 25 * dt);

  // The flame catches at once and dies away
  const want = b.burning > 0 ? 1 : 0;
  b.flame += (want - b.flame) * (1 - Math.exp(-(want ? 14 : 3.5) * dt));

  // Swinging back upright (in small steps, or a slow frame makes it wilder)
  const n = Math.max(1, Math.ceil(dt / 0.05));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    b.swingX += (-1.1 * b.leanX - 0.55 * b.swingX) * h;
    b.swingZ += (-1.1 * b.leanZ - 0.55 * b.swingZ) * h;
    b.leanX += b.swingX * h;
    b.leanZ += b.swingZ * h;
  }
  b.heading += b.spin * dt;
  return !wasLit && b.burning > 0;
}

/** Whether a balloon is too far from (x, z) to keep. */
export function isBalloonGone(b, x, z) {
  return Math.hypot(b.x - x, b.z - z) > HOT_AIR.GONE;
}
