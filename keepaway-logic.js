// --- KEEPAWAY: THE RULES ---
// A dogfight over a star (multiplayer.js runs it, fight.js does the
// shooting, keepaway.js draws it): whoever has it scores a point a second
// but can't shoot, while everyone else can. Shot down, they leave it hanging
// where they were, for whoever flies through it next.
// Only whoever flies a plane says it took the star or lost it. Each change
// is a new version of the star, so every device ends up agreeing.
// No DOM or Three.js, so scripts/test-keepaway.js runs it in Node.

export const KEEPAWAY = Object.freeze({
  // This near (units) takes the star
  GRAB: 48,
  // The holder's share of everyone's top speed, so they can be caught
  HOLDER_SPEED: 0.92,
  // A dropped star hangs at least this high over the ground, and at most
  // this share of the arena's radius out
  CLEAR: 90,
  WITHIN: 0.9,
  // Someone away this long loses it
  AWAY_MS: 3000,
});

/** The star before anyone's had it: hanging at `at`. */
export function newStar(at) {
  return {v: 0, by: '', x: at.x, y: at.y, z: at.z};
}

/** Whether star `next` replaces `cur`: newer, or as new from a lower id. */
export function isNewerStar(next, cur) {
  if (!cur || next.v !== cur.v) return !cur || next.v > cur.v;
  if (next.by === cur.by) return false;
  // Two at once: having it beats it hanging free
  if (!next.by || !cur.by) return !!next.by;
  return next.by < cur.by;
}

/** The star taken by `id`. */
export function takeStar(star, id) {
  return {...star, v: star.v + 1, by: id};
}

/**
 * The star left where its holder was, `at`: inside the arena ({x, z, r}) and
 * clear of the ground, groundAt(x, z).
 */
export function dropStar(star, at, arena, groundAt) {
  let {x, z} = at;
  const d = Math.hypot(x - arena.x, z - arena.z);
  const most = arena.r * KEEPAWAY.WITHIN;
  if (d > most) {
    x = arena.x + ((x - arena.x) * most) / d;
    z = arena.z + ((z - arena.z) * most) / d;
  }
  const y = Math.max(at.y, groundAt(x, z) + KEEPAWAY.CLEAR);
  return {v: star.v + 1, by: '', x, y, z};
}

/**
 * What bot `id` does now, given everyone's spots ([{id, x, y, z, ...}], the
 * ones who can be shot at): {fetch: true}, {chase: target} or {run: chaser}
 * (chaser null: nobody to run from, or too far out and heading back).
 */
export function botOrder(id, at, star, spots, arena) {
  if (star.by === id) {
    const out = Math.hypot(at.x - arena.x, at.z - arena.z) > arena.r;
    let chaser = null;
    let near = Infinity;
    for (const p of spots) {
      if (p.id === id) continue;
      const d = Math.hypot(p.x - at.x, p.z - at.z);
      if (d < near) {
        near = d;
        chaser = p;
      }
    }
    return {run: out ? null : chaser};
  }
  if (star.by) {
    const target = spots.find((p) => p.id === star.by);
    if (target) return {chase: target};
  }
  return {fetch: !star.by};
}

// --- SENT ---

const r1 = (v) => Math.round(v * 10) / 10;

export function packStar(star) {
  return {v: star.v, by: star.by, p: [r1(star.x), r1(star.y), r1(star.z)]};
}

/** A star as someone sent it, or null. */
export function readStar(msg) {
  if (!msg || !Number.isInteger(msg.v) || msg.v < 0) return null;
  if (typeof msg.by !== 'string' || !Array.isArray(msg.p)) return null;
  if (msg.p.length !== 3 || !msg.p.every(Number.isFinite)) return null;
  const [x, y, z] = msg.p;
  return {v: msg.v, by: msg.by, x, y, z};
}
