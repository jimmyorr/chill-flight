// --- BALLOONS: THE RULES ---
// A balloon pop game for Fly together (multiplayer.js runs it, balloons.js
// draws it): a free-for-all in the spirit of a resort island flyover, where
// everyone roams a scenic pocket of the map for a minute and a half popping
// floating balloons, with gold ones worth more tucked into lower, harder
// spots. Nobody falls behind a leader: you just pick your own line.
//
// Each client lays the same balloons out from the round's seed and centre
// (balloonLayout), so the start message stays tiny. A pop is a claim
// {i, by, at} (ms after Go); the earliest claim on a balloon wins, ties to
// the lower id, so every client settles on the same owner whatever order
// the claims arrive in (settlePop). A second wave of balloons comes out
// once most of the first is gone, so a room of four stays busy to the end.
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
  ROUND_MS: 100 * 1000,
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
export function settlePop(popped, i, by, at) {
  if (!Number.isInteger(i) || i < 0 || typeof by !== 'string' || !by) {
    return false;
  }
  if (!num(at) && at !== Infinity) return false;
  const t = Math.round(at);
  const had = popped[i];
  if (had && (had.at < t || (had.at === t && had.by <= by))) return false;
  popped[i] = {by, at: t};
  return true;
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
export function pickBalloon(bot, balloons, popped, out, slot = 0, taken) {
  let best = null;
  let bestScore = -Infinity;
  const heading = bot.heading ?? 0;
  const fx = -Math.sin(heading);
  const fz = -Math.cos(heading);
  for (const b of balloons) {
    if (popped[b.i] || !out(b.wave)) continue;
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
 * pp?: {id: [i]}, end?, results?}), or null if it's no good. An end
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
  // Claims so far, for someone joining mid-round: {id: [i, ...]}, kept
  // short for the relay's message limit, so with no times (Infinity so any
  // real timestamped claim still wins)
  const popped = {};
  if (msg.pp && typeof msg.pp === 'object') {
    for (const [by, list] of Object.entries(msg.pp)) {
      if (!Array.isArray(list)) continue;
      for (const i of list)
        if (i < BALLOON.COUNT * BALLOON.WAVES) {
          settlePop(popped, i, by, Infinity);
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

/** The claims as a hello carries them: {id: [i, ...]}. */
export function packPopped(popped) {
  const out = {};
  for (const [i, {by}] of Object.entries(popped)) (out[by] ??= []).push(+i);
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
