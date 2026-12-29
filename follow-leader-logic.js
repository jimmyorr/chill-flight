// --- FOLLOW THE LEADER: RULES ---
// Pure logic for Follow the leader when flying together (multiplayer.js
// runs it as a mode of tag, issue #188): every seat in the room takes one
// turn as the flight lead, and everyone else follows. While leading, the
// leader lays a trail of smoke rings (breadcrumbs) along their path, and
// the rings linger a few seconds. Followers score for each ring they fly
// through, more the closer to its middle; the leader scores a little for
// each ring a follower makes it through that was laid low over the ground
// or in a hard turn, so an interesting but followable line pays more than
// flying straight across open sky. No three.js or DOM, so
// scripts/test-follow.js can run it in Node.
//
// Each device lays its own copy of the rings from the leader as it sees
// them (its own plane, its own bots, or a friend as drawn), and counts the
// points of whoever it flies (itself and its bots); the points go out with
// everyone's position as in tag. The tag message carries `led`, who has
// already had a turn, so whoever ends a turn knows who's next.
import {forwardOf} from './traffic-logic.js';

export const FOLLOW = {
  // A turn: a short gather (followers lined up behind the new leader, no
  // rings yet) and then the lead itself (ms)
  TURN_MS: 35 * 1000,
  GATHER_MS: 3000,
  // A ring every this many seconds of top speed (biplane: about 80 m)
  SPACING_S: 0.28,
  SPACING_MIN: 40,
  // Rings last this long (ms), shrinking away over the last SHRINK_MS
  LINGER_MS: 9000,
  SHRINK_MS: 1500,
  // At most this many rings at once (about 9 s of rings at top speed)
  MAX_RINGS: 48,
  // Drawn ring radius (planes, scaled with speed as tag's reach is), and
  // the distances from its middle that score 3, 2 and 1 point
  RING: 32,
  PASS: [30, 60, 100],
  // Buggies: smaller rings standing over the road, judged across the ground
  BUGGY_RING: 16,
  BUGGY_PASS: [14, 28, 45],
  BUGGY_UP: 14,
  // Leader style: laid this low over the ground (planes) or this high off
  // it (buggies, in the air), or turning this much from the last ring
  // (rad); half a point for each, once a follower gets through it
  LOW: 50,
  AIR: 8,
  TURN: 0.15,
  STYLE_POINTS: 0.5,
  // The leader's own rings stay out of their way: hidden within their
  // camera's distance behind them plus this many ring radii (no more than
  // OWN_CLEAR_MAX, so bird's eye still shows the trail), full size at
  // OWN_FULL times that
  OWN_CLEAR: 2,
  OWN_CLEAR_MAX: 320,
  OWN_FULL: 1.5,
  // Followers' top speed, so one who's dropped back can catch up
  SPEED: 1.08,
  // A bot leader flies a gentle weave at this much of its top speed, legs
  // of LEG_S seconds, rings hung LOW_CLEAR over the ground (bot-logic.js
  // keeps it clear of hills on the way)
  BOT_LEAD: 0.82,
  LEG_S: 4,
  LEGS: 14,
  LOW_CLEAR: 45,
  // Bots following keep about this far behind the leader (units)
  GAP: 180,
  // and steer for the ring about this many seconds ahead
  LOOK_S: 0.8,
  // and aim up to this far off each ring's middle, drifting side to side,
  // so they score well but can be beaten
  BOT_WOBBLE: 70,
  // A gap longer than this between two ring hits breaks the combo (ms)
  COMBO_MS: 2500,
  // A jump this long in one frame is a teleport, not a flight (units)
  JUMP: 600,
};

/** Distance scale for a vehicle's top speed, as tag's (1 to 2.2). */
export function followScale(topKts = 280) {
  return Math.min(2.2, Math.max(1, (topKts || 280) / 280));
}

/** Units between two rings for a vehicle with top speed topKts. */
export function ringSpacing(topKts = 280) {
  return Math.max(FOLLOW.SPACING_MIN, (topKts || 280) * FOLLOW.SPACING_S);
}

/**
 * How big (0 to 1) the leader sees one of their own rings, `dist` from
 * their camera, which sits `camDist` from their vehicle; `radius` is the
 * ring's. A ring is laid at the vehicle and the chase camera then flies
 * right through it, so every one would sweep past the leader's eyes. Those
 * stay hidden, and the trail shows only from further off, as when the
 * leader turns back toward it.
 */
export function ownRingSize(dist, camDist, radius) {
  const clear = Math.min(
    FOLLOW.OWN_CLEAR_MAX,
    camDist + FOLLOW.OWN_CLEAR * radius
  );
  const t = (dist - clear) / (clear * (FOLLOW.OWN_FULL - 1));
  return Math.min(1, Math.max(0, t));
}

/**
 * Who leads next: the first of `seats` (sorted) that hasn't led yet
 * (`led`), or null when everyone has (the game's over).
 */
export function nextLeader(seats, led = []) {
  const done = new Set(led);
  return [...seats].sort().find((id) => !done.has(id)) ?? null;
}

/** `led` with `id` added (once). */
export function withLed(led, id) {
  if (!id) return [...(led || [])];
  return (led || []).includes(id) ? [...led] : [...(led || []), id];
}

/** A tag message's `led`: a short list of ids, or []. */
export function readLed(led) {
  if (!Array.isArray(led)) return [];
  return [...new Set(led.filter((id) => typeof id === 'string' && id))].slice(
    0,
    16
  );
}

/**
 * The trail of rings behind the leader, as this device sees it. lay() is
 * called every frame with the leader's spot; a ring goes down each
 * `spacing` units flown. Rings: {seq, x, y, z, dx, dy, dz, at, style,
 * hits: Set of ids that flew through it}.
 */
export class Ribbon {
  constructor() {
    this.reset(null);
  }

  reset(leader) {
    this.leader = leader;
    this.rings = [];
    this.seq = 0;
    this.last = null;
    this.lastDir = null;
  }

  /**
   * The leader at (x, y, z), `agl` units over the ground under them,
   * `driving` in a buggy: lays a ring if they've come `spacing` from the
   * last one. Returns the new ring or null.
   */
  lay(now, {x, y, z}, agl, spacing, driving = false) {
    const last = this.last;
    if (!last) {
      this.last = {x, y, z};
      return null;
    }
    const dx = x - last.x;
    const dy = y - last.y;
    const dz = z - last.z;
    const d = Math.hypot(dx, dy, dz);
    if (d > FOLLOW.JUMP) {
      // A teleport (a gather, a warp): start the trail afresh
      this.last = {x, y, z};
      this.lastDir = null;
      return null;
    }
    if (d < spacing) return null;
    const dir = {x: dx / d, y: dy / d, z: dz / d};
    let style = 0;
    if (driving ? agl > FOLLOW.AIR : agl < FOLLOW.LOW) style++;
    if (this.lastDir) {
      const a = Math.atan2(-this.lastDir.x, -this.lastDir.z);
      const b = Math.atan2(-dir.x, -dir.z);
      let turn = Math.abs(b - a);
      if (turn > Math.PI) turn = Math.PI * 2 - turn;
      // Climbing or diving hard counts as a turn too (a loop, a dive
      // under a bridge)
      const pitch = Math.abs(
        Math.asin(Math.max(-1, Math.min(1, dir.y))) -
          Math.asin(Math.max(-1, Math.min(1, this.lastDir.y)))
      );
      if (Math.max(turn, pitch) >= FOLLOW.TURN) style++;
    }
    const ring = {
      seq: ++this.seq,
      x,
      y,
      z,
      dx: dir.x,
      dy: dir.y,
      dz: dir.z,
      at: now,
      style,
      hits: new Set(),
    };
    this.rings.push(ring);
    if (this.rings.length > FOLLOW.MAX_RINGS) this.rings.shift();
    this.last = {x, y, z};
    this.lastDir = dir;
    return ring;
  }

  /** Drops rings older than LINGER_MS. */
  prune(now) {
    while (this.rings.length && now - this.rings[0].at > FOLLOW.LINGER_MS) {
      this.rings.shift();
    }
  }
}

// The closest the segment a->b comes to point p, and how far along it (0-1)
function closest(a, b, p) {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const uz = b.z - a.z;
  const len2 = ux * ux + uy * uy + uz * uz;
  let s = 0;
  if (len2 > 1e-9) {
    s = ((p.x - a.x) * ux + (p.y - a.y) * uy + (p.z - a.z) * uz) / len2;
    s = Math.min(1, Math.max(0, s));
  }
  return {x: a.x + ux * s, y: a.y + uy * s, z: a.z + uz * s};
}

/**
 * Points for flying from `prev` to `cur` this frame past `ring`: 3, 2 or 1
 * by how near its middle (FOLLOW.PASS, times `scale`), or 0 if it missed.
 * Only counts when the flight crosses the ring's plane going its way, so
 * flying alongside or backwards through the trail doesn't. Buggies
 * (`driving`) are judged across the ground, within a ring's height.
 */
export function ringPoints(ring, prev, cur, scale = 1, driving = false) {
  const side = (p) =>
    (p.x - ring.x) * ring.dx +
    (p.y - ring.y) * ring.dy +
    (p.z - ring.z) * ring.dz;
  const before = side(prev);
  const after = side(cur);
  if (!(before < 0 && after >= 0)) return 0;
  const c = closest(prev, cur, ring);
  let d;
  if (driving) {
    if (Math.abs(c.y - ring.y) > FOLLOW.BUGGY_UP * 3) return 0;
    d = Math.hypot(c.x - ring.x, c.z - ring.z);
  } else {
    d = Math.hypot(c.x - ring.x, c.y - ring.y, c.z - ring.z);
  }
  const pass = driving ? FOLLOW.BUGGY_PASS : FOLLOW.PASS.map((p) => p * scale);
  if (d <= pass[0]) return 3;
  if (d <= pass[1]) return 2;
  if (d <= pass[2]) return 1;
  return 0;
}

/**
 * The ring a bot following should make for: of the rings still ahead of
 * it that it hasn't been through (so it never turns back for a missed
 * one), within `reach`, the first at least `look` away, steering along the
 * trail as a car follows a road (aiming at the very next ring, only a
 * moment away, would have it weaving across the line). Null if there's
 * none (it then makes for the leader).
 */
export function botRing(rings, bot, id, look = 0, reach = 3000) {
  let last = null;
  for (const ring of rings) {
    if (ring.hits.has(id)) continue;
    const along =
      (bot.x - ring.x) * ring.dx +
      (bot.y - ring.y) * ring.dy +
      (bot.z - ring.z) * ring.dz;
    if (along > -10) continue;
    const d = Math.hypot(bot.x - ring.x, bot.z - ring.z);
    if (d > reach) continue;
    last = ring;
    if (d >= look) return ring;
  }
  return last;
}

/**
 * The share of its top speed `top` a bot following should fly at: the
 * leader's speed, more while it's further back than FOLLOW.GAP (closing
 * at half the extra distance a second), less when closer.
 */
export function followPace(gap, leaderSpeed, top) {
  const want = leaderSpeed + (gap - FOLLOW.GAP) * 0.5;
  return Math.min(1, Math.max(0.55, want / Math.max(1, top)));
}

/**
 * A ring as a race gate for bot-logic.js's racer: {x, y, z, heading},
 * `off` units to its right (+) or left (-), so a bot doesn't thread every
 * ring dead centre (FOLLOW.BOT_WOBBLE).
 */
export function ringGate(ring, off = 0) {
  const flat = Math.hypot(ring.dx, ring.dz) || 1;
  return {
    x: ring.x - (ring.dz / flat) * off,
    y: ring.y,
    z: ring.z + (ring.dx / flat) * off,
    heading: Math.atan2(-ring.dx, -ring.dz),
  };
}

/** How far off a ring's middle a bot aims at time `sec` (slot `slot`). */
export function botWobble(sec, slot) {
  return (
    FOLLOW.BOT_WOBBLE *
    Math.sin(sec * (0.5 + 0.13 * slot) + slot * 2.1) *
    (0.6 + 0.4 * Math.sin(sec * 0.23 + slot))
  );
}

// A small seeded random number generator (0 to 1)
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A bot leader's line ahead of `from` ({x, z, heading}): FOLLOW.LEGS
 * points, each leg a few seconds long and turning toward the lowest of a
 * few ways it could go, so it weaves down valleys, along rivers and over
 * water, low. `seed` picks the turns; elevationAt(x, z) is the ground.
 * Returns [{x, y, z, heading}] (y FOLLOW.LOW_CLEAR over the ground round
 * each point).
 */
export function leadLine(from, topKts, seed, elevationAt, waterLevel) {
  const random = rng(seed);
  const ground = (x, z) => Math.max(elevationAt(x, z), waterLevel);
  const leg = (topKts || 280) * FOLLOW.BOT_LEAD * FOLLOW.LEG_S;
  const highest = (x, z, h) => {
    const f = forwardOf(h);
    let top = -Infinity;
    for (let d = leg * 0.25; d <= leg; d += leg * 0.25) {
      top = Math.max(top, ground(x + f.x * d, z + f.z * d));
    }
    return top;
  };
  let {x, z, heading} = from;
  const points = [];
  let side = random() < 0.5 ? -1 : 1;
  for (let i = 0; i < FOLLOW.LEGS; i++) {
    // Weave: lean one way then the other, toward the lowest ground
    side = random() < 0.75 ? -side : side;
    const wander = side * (0.3 + random() * 0.5);
    let best = null;
    for (let c = -2; c <= 2; c++) {
      const h = heading + wander + c * 0.25;
      const score = highest(x, z, h) + Math.abs(c) * 60;
      if (!best || score < best.score) best = {h, score};
    }
    heading = wrap(best.h);
    const f = forwardOf(heading);
    x += f.x * leg;
    z += f.z * leg;
    let top = ground(x, z);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      top = Math.max(top, ground(x + Math.sin(a) * 80, z + Math.cos(a) * 80));
    }
    points.push({x, y: top + FOLLOW.LOW_CLEAR, z, heading});
  }
  return points;
}

function wrap(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Whether a bot leader has reached `point` on its line (near it, or past
 * it along its heading), to move on to the next.
 */
export function reachedPoint(bot, point, near = 200) {
  if (Math.hypot(bot.x - point.x, bot.z - point.z) < near) return true;
  const f = forwardOf(point.heading);
  return (bot.x - point.x) * f.x + (bot.z - point.z) * f.z > 0;
}
