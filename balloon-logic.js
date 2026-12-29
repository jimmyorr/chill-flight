// --- BALLOONS: THE RULES ---
// A balloon battle for Fly together (multiplayer.js runs it, balloons.js
// draws it), in the spirit of the Prop Plane ball battle in a resort sports
// game: everyone roams a scenic pocket of the map for two minutes
// collecting floating balloons by flying into them. What you've collected
// trails behind you on a string, and rivals steal from it by flying through
// your trail, or by bumping into you from behind (your newest one). Gold
// balloons, worth more, are tucked into lower, harder spots. Most points
// when time's up wins.
//
// Each client lays the same balloons out from the round's seed and centre
// (balloonLayout), so the start message stays tiny. Taking a balloon is a
// claim {i, by, at, v} (at: ms after Go; v: 1 for a free balloon, one more
// than the claim it steals from). The highest v wins, then the earliest
// at, then the lower id, so every client settles on the same owner
// whatever order the claims arrive in (settlePop). A second wave of
// balloons comes out once most of the first is taken.
// No DOM or Three.js, so scripts/test-balloons.js runs it in Node.

export const BALLOON = Object.freeze({
  // Balloons in a wave, and how many of them are gold
  COUNT: 30,
  GOLD: 6,
  // Waves: the next comes out once this many of the last are popped
  WAVES: 2,
  WAVE_AFTER: 24,
  POINTS: 1,
  GOLD_POINTS: 3,
  // The round, after a countdown
  ROUND_MS: 120 * 1000,
  COUNT_MS: 3000,
  // The arena's radius: this many seconds of top speed (topKts is units/s),
  // within limits
  ARENA_SECONDS: 5.5,
  ARENA_MIN: 1300,
  ARENA_MAX: 3600,
  // The arena's centre sits this share of its radius ahead of the starter
  AHEAD: 0.45,
  // Height over the ground or water: planes' plain balloons, gold ones
  // skimming low, and a buggy's at bumper-to-roof height
  AIR_LOW: 35,
  AIR_HIGH: 210,
  AIR_GOLD: 40,
  ROAD: 20,
  ROAD_GOLD: 22,
  // Not closer together than this share of the arena's radius
  SPACING: 0.14,
  // A pop: passing within this of a balloon's middle (3D)
  POP_AIR: 42,
  POP_ROAD: 30,
  // A balloon's drawn size (radius) and its gentle bob and sway
  SIZE: 14,
  GOLD_SIZE: 17,
  BOB: 4,
  SWAY: 6,
  // A quick run of pops climbs in pitch: pops within this of the last
  CHAIN_MS: 2500,
  // A trail: balloons this far apart along the path flown, this share of
  // their full size, and no more than this many drawn
  TRAIL_GAP: 15,
  TRAIL_FIRST: 24,
  TRAIL_SCALE: 0.5,
  TRAIL_DRAWN: 40,
  // A plane's hang a little below its path, a buggy's float over the road
  TRAIL_DROP: -4,
  TRAIL_FLOAT: 8,
  // Where the first one's string is tied: this far back from the middle
  TRAIL_TIE: 6,
  // How fast they close up or make room when one's taken (a second)
  TRAIL_EASE: 4,
  // Your own, as you see them: smaller, closer together and lower, so the
  // chase camera looks over them. (Stealing goes by the trail above.)
  OWN_FIRST: 12,
  OWN_GAP: 6,
  OWN_SCALE: 0.14,
  OWN_SCALE_ROAD: 0.075,
  OWN_DROP: -5,
  OWN_FLOAT: 3.5,
  // ...and shrinking away as they near the camera: gone at the first of
  // these shares of its distance from you, full size past the second
  OWN_GONE: 0.35,
  OWN_FULL: 0.7,
  // Stealing from a trail: passing within this of a trailing balloon
  STEAL_REACH: 30,
  // ...and no more than one in this long (ms) for each thief
  STEAL_EVERY: 700,
});

export const NO_BALLOONS = Object.freeze({
  n: 0,
  by: '',
  plane: null,
  seed: 0,
  x: 0,
  z: 0,
  r: 0,
  // ms from when the message was read to Go
  go: 0,
  // Claims so far: {i: {by, at}}
  popped: {},
  // Final points once over: {id: points} (null while playing or before any)
  results: null,
});

const num = (v) => typeof v === 'number' && Number.isFinite(v);

// A small seeded random generator (mulberry32), 0..1
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The arena's radius for a vehicle's top speed (units/s). */
export function arenaRadius(topKts) {
  const r = (topKts || 280) * BALLOON.ARENA_SECONDS;
  return Math.round(
    Math.min(BALLOON.ARENA_MAX, Math.max(BALLOON.ARENA_MIN, r))
  );
}

/**
 * Where the arena goes for a starter at {x, z, heading} (heading as the
 * game has it: forward is (-sin, -cos)): a little ahead of them.
 */
export function arenaCentre(from, radius) {
  const ahead = radius * BALLOON.AHEAD;
  return {
    x: Math.round(from.x - Math.sin(from.heading) * ahead),
    z: Math.round(from.z - Math.cos(from.heading) * ahead),
  };
}

/**
 * The balloons of a round: [{i, x, y, z, gold, wave, phase}], wave by wave.
 * `kind` is 'air' or 'road'; groundAt(x, z) is the ground or water
 * there. Only the seed and the arena go into where a balloon is, and its
 * height follows the ground, so two clients with the same world agree.
 * Plain balloons are spread over the arena at varied heights; a gold one
 * goes at the lowest of four tries (valley floors, water) for planes to
 * skim, or the highest (hill tops) for a buggy to climb to.
 */
export function balloonLayout({seed, x, z, r, kind}, groundAt) {
  const random = rng(seed);
  const out = [];
  const minGap = r * BALLOON.SPACING;
  const spot = () => {
    // Even over the disc (sqrt), kept off the very middle a little
    const a = random() * Math.PI * 2;
    const d = r * Math.sqrt(0.04 + 0.96 * random());
    return {x: x + Math.sin(a) * d, z: z + Math.cos(a) * d};
  };
  const clear = (p, wave) =>
    out.every(
      (b) =>
        b.wave !== wave || (b.x - p.x) ** 2 + (b.z - p.z) ** 2 >= minGap ** 2
    );
  for (let wave = 0; wave < BALLOON.WAVES; wave++) {
    for (let k = 0; k < BALLOON.COUNT; k++) {
      const gold = k < BALLOON.GOLD;
      // A few tries for room from the rest (same draws on every client)
      let p = spot();
      for (let tries = 0; tries < 6 && !clear(p, wave); tries++) p = spot();
      let y;
      if (gold) {
        let pick = p;
        let pickG = groundAt(p.x, p.z);
        for (let c = 0; c < 3; c++) {
          const q = spot();
          if (!clear(q, wave)) continue;
          const g = groundAt(q.x, q.z);
          if (kind === 'air' ? g < pickG : g > pickG) {
            pick = q;
            pickG = g;
          }
        }
        p = pick;
        y = pickG + (kind === 'air' ? BALLOON.AIR_GOLD : BALLOON.ROAD_GOLD);
      } else {
        const g = groundAt(p.x, p.z);
        y =
          kind === 'air'
            ? g +
              BALLOON.AIR_LOW +
              random() ** 1.5 * (BALLOON.AIR_HIGH - BALLOON.AIR_LOW)
            : g + BALLOON.ROAD;
      }
      out.push({
        i: out.length,
        x: Math.round(p.x),
        y: Math.round(y),
        z: Math.round(p.z),
        gold,
        wave,
        phase: random() * Math.PI * 2,
      });
    }
  }
  return out;
}

/**
 * Where a balloon is `sinceGo` ms into the round: a slow bob and a small
 * sway downwind, the same on every client.
 */
export function balloonAt(b, sinceGo, out = {x: 0, y: 0, z: 0}) {
  const s = Math.max(0, sinceGo) / 1000;
  out.x = b.x + Math.sin(s * 0.31 + b.phase) * BALLOON.SWAY;
  out.y = b.y + Math.sin(s * 0.9 + b.phase * 1.7) * BALLOON.BOB;
  out.z = b.z + Math.cos(s * 0.23 + b.phase) * BALLOON.SWAY;
  return out;
}

/** A balloon's points. */
export function balloonPoints(b) {
  return b?.gold ? BALLOON.GOLD_POINTS : BALLOON.POINTS;
}

/** How many of a wave have been claimed. */
export function poppedInWave(balloons, popped, wave) {
  let n = 0;
  for (const b of balloons) if (b.wave === wave && popped[b.i]) n++;
  return n;
}

/**
 * Whether balloon b is out (can be seen and popped): the first wave
 * always; a later one once BALLOON.WAVE_AFTER of the wave before it are
 * popped. Settled claims only ever grow, so every client agrees in the end.
 */
export function waveOut(balloons, popped, wave) {
  for (let w = 1; w <= wave; w++) {
    if (poppedInWave(balloons, popped, w - 1) < BALLOON.WAVE_AFTER) {
      return false;
    }
  }
  return true;
}

/**
 * A claim on balloon i: kept if nobody had it, or it came first (earlier
 * `at`, ties to the lower id). Returns whether it changed the owner.
 */
export function settlePop(popped, i, by, at, v = 1) {
  if (!Number.isInteger(i) || i < 0 || typeof by !== 'string' || !by) {
    return false;
  }
  if ((!num(at) && at !== Infinity) || !Number.isInteger(v) || v < 1) {
    return false;
  }
  const t = Math.round(at);
  const had = popped[i];
  if (
    had &&
    (had.v > v ||
      (had.v === v && (had.at < t || (had.at === t && had.by <= by))))
  ) {
    return false;
  }
  popped[i] = {by, at: t, v};
  return true;
}

/**
 * A player's trail: the balloons they hold, oldest first (nearest the
 * plane), as indices.
 */
export function trailOf(popped, id) {
  return Object.entries(popped)
    .filter(([, c]) => c.by === id)
    .sort((a, b) => a[1].at - b[1].at || a[0] - b[0])
    .map(([i]) => Number(i));
}

/**
 * The point `dist` back along a path flown ([{x, y, z}], newest first),
 * measured from `from`, where the plane is now: the path only gains a point
 * every few metres, so measuring from its newest one would hold the trail
 * still and then jump it. The path's last point if it's shorter.
 */
export function alongPath(path, dist, from, out = {x: 0, y: 0, z: 0}) {
  if (!path.length) return null;
  let left = dist;
  for (let k = 0; k < path.length; k++) {
    const a = k ? path[k - 1] : from;
    const b = path[k];
    const seg = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (seg >= left && seg > 0) {
      const t = left / seg;
      out.x = a.x + (b.x - a.x) * t;
      out.y = a.y + (b.y - a.y) * t;
      out.z = a.z + (b.z - a.z) * t;
      return out;
    }
    left -= seg;
  }
  const last = path[path.length - 1];
  out.x = last.x;
  out.y = last.y;
  out.z = last.z;
  return out;
}

/** How far back along the trail the k-th balloon (0: nearest) hangs. */
export function trailDistance(k) {
  return BALLOON.TRAIL_FIRST + k * BALLOON.TRAIL_GAP;
}

/**
 * A trailing balloon's place in line (0: nearest, and between two while it
 * moves up), eased towards `k` over `delta` seconds.
 */
export function easeSlot(slot, k, delta) {
  return slot + (k - slot) * (1 - Math.exp(-delta * BALLOON.TRAIL_EASE));
}

/**
 * How much of its size one of your own trailing balloons shows at, `d` from
 * a camera that's `view` from you: 0 close to the camera, up to 1.
 */
export function ownBalloonShown(d, view) {
  const t =
    (d / Math.max(view, 1) - BALLOON.OWN_GONE) /
    (BALLOON.OWN_FULL - BALLOON.OWN_GONE);
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

/**
 * Whether a bump steals: `me` ({x, z, vx, vz}) came up behind `other` (it's
 * ahead of me as I go, and I'm behind it as it goes). Head on, neither does.
 */
export function bumpSteals(me, other) {
  const dx = other.x - me.x;
  const dz = other.z - me.z;
  const ahead = dx * (me.vx || 0) + dz * (me.vz || 0) > 0;
  const behind = -dx * (other.vx || 0) + -dz * (other.vz || 0) < 0;
  return ahead && behind;
}

/** Everyone's points from the claims: {id: points}. */
export function balloonScores(balloons, popped) {
  const points = {};
  for (const [i, {by}] of Object.entries(popped)) {
    points[by] = (points[by] || 0) + balloonPoints(balloons[i]);
  }
  return points;
}

/**
 * Whether going from a to b (3D points) passed within `radius` of p: the
 * closest point of the segment, so a fast plane can't skip through one.
 */
export function passesNear(a, b, p, radius) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const len2 = dx * dx + dy * dy + dz * dz;
  let t = 0;
  if (len2 > 1e-6) {
    t = ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / len2;
    t = Math.min(1, Math.max(0, t));
  }
  const cx = a.x + dx * t - p.x;
  const cy = a.y + dy * t - p.y;
  const cz = a.z + dz * t - p.z;
  return cx * cx + cy * cy + cz * cz <= radius * radius;
}

/** The pop radius for a game's vehicle. */
export function popRadius(plane) {
  return plane === 'buggy' ? BALLOON.POP_ROAD : BALLOON.POP_AIR;
}

/**
 * The balloon a bot heads for: the best value for the distance among the
 * ones out and not popped, a gold one counted worth the detour. `slot`
 * spreads bots onto different balloons (a small per-bot bias), and
 * `taken` (balloon indices other bots are after) is avoided when there's
 * anything else. Returns a balloon or null.
 */
export function pickBalloon(
  bot,
  balloons,
  popped,
  out,
  slot = 0,
  taken,
  trailing = []
) {
  let best = null;
  let bestScore = -Infinity;
  const heading = bot.heading ?? 0;
  const fx = -Math.sin(heading);
  const fz = -Math.cos(heading);
  // Free balloons, and rivals' trailing ones ({i, x, y, z, gold}) where
  // they hang now
  const free = balloons.filter((b) => !popped[b.i] && out(b.wave));
  for (const b of [...free, ...trailing]) {
    const dx = b.x - bot.x;
    const dz = b.z - bot.z;
    const hd = Math.hypot(dx, dz);
    const d = hd + Math.abs(b.y - bot.y) * 0.5;
    // Behind costs a turn: about a turning circle's worth
    const ahead = hd > 1 ? (dx * fx + dz * fz) / hd : 1;
    const turn = (1 - ahead) * 350;
    let score = (balloonPoints(b) * 1.0) / (d + turn + 200);
    // Each bot leans a different way, so they don't all go for one
    score *= 1 + 0.15 * Math.sin(b.i * 2.3 + slot * 1.7);
    if (taken?.has(b.i)) score *= 0.35;
    if (score > bestScore) {
      bestScore = score;
      best = b;
    }
  }
  return best;
}

/** Standings from points: [{id, points}], most first, ties by id. */
export function balloonStandings(points) {
  return Object.entries(points || {})
    .map(([id, p]) => ({id, points: p}))
    .sort((a, b) => b.points - a.points || (a.id < b.id ? -1 : 1));
}

/**
 * Tidies a balloon game message ({n, by, plane, seed, x, z, r, go,
 * pp?: {id: [i, v...]}, end?, results?}), or null if it's no good. An end
 * message carries only results.
 */
export function readBalloons(msg) {
  if (!msg || !Number.isInteger(msg.n) || msg.n < 0) return null;
  if (typeof msg.by !== 'string') return null;
  if (msg.end) {
    const results = {};
    if (msg.results && typeof msg.results === 'object') {
      for (const [id, p] of Object.entries(msg.results)) {
        if (num(p) && p >= 0) results[id] = Math.floor(p);
      }
    }
    return {...NO_BALLOONS, n: msg.n, by: msg.by, results};
  }
  if (typeof msg.plane !== 'string' || !msg.plane) return null;
  if (!Number.isInteger(msg.seed)) return null;
  if (!num(msg.x) || !num(msg.z) || !num(msg.r) || msg.r <= 0) return null;
  if (!num(msg.go)) return null;
  // Claims so far, for someone joining mid-round: {id: [i, v, i, v...]},
  // kept short for the relay's message limit, so with no times (Infinity
  // so any real timestamped claim of the same version still wins)
  const popped = {};
  if (msg.pp && typeof msg.pp === 'object') {
    for (const [by, list] of Object.entries(msg.pp)) {
      if (!Array.isArray(list)) continue;
      for (let k = 0; k + 1 < list.length; k += 2) {
        if (list[k] < BALLOON.COUNT * BALLOON.WAVES) {
          settlePop(popped, list[k], by, Infinity, list[k + 1]);
        }
      }
    }
  }
  return {
    n: msg.n,
    by: msg.by,
    plane: msg.plane,
    seed: msg.seed,
    x: msg.x,
    z: msg.z,
    r: msg.r,
    go: msg.go,
    popped,
    results: null,
  };
}

/** The claims as a hello carries them: {id: [i, v, i, v...]}. */
export function packPopped(popped) {
  const out = {};
  for (const [i, {by, v}] of Object.entries(popped)) {
    (out[by] ??= []).push(+i, v);
  }
  return out;
}

/** Whether game `next` should replace `cur` (a newer n, ties to lower by). */
export function isNewerBalloons(next, cur) {
  if (!cur || next.n > cur.n) return true;
  return next.n === cur.n && next.by < cur.by && !!cur.by;
}

/** "m:ss" for ms to go. */
export function formatBalloonTime(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
