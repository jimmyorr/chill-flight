// --- KNOCKING PROPS OVER: THE MATHS ---
// Pure functions for breakables.js (no three.js or scene), so the hit test,
// a tree's fall and the slowdown can be tested in Node
// (scripts/test-breakables.js). Units are world units (1 = 0.51 m) and
// seconds.

// A mushroom's shape (terrain-geometry.js): how far up the cap's rim is, how
// wide the stalk is beside the cap, and how near counts as touching (units)
const MUSHROOM = {RIM: 0.66, STALK: 0.25, NEAR: 1.5};

export const BREAK = {
  // How far around its centre the plane and buggy reach
  PLANE_RADIUS: 6,
  BUGGY_RADIUS: 3,
  // A wing's half thickness (units): how near a wingtip has to pass a thin
  // prop (a streetlight's pole or its arm over the road) to knock it over
  WING_THICK: 1.2,
  // How much of a prop's widest extent counts as solid: a tree's canopy
  // edge is let through, a house's walls aren't
  TREE_REACH: 0.55,
  HOUSE_REACH: 0.8,
  // Speed kept after a hit (fraction), by what was hit and what hit it
  KEEP: {
    tree: {plane: 0.97, buggy: 0.9},
    house: {plane: 0.85, buggy: 0.75},
    snowman: {plane: 0.99, buggy: 0.95},
    light: {plane: 0.995, buggy: 0.97},
  },
  // Maximum concurrent continuous breakable emitters (geysers, cascades, flares)
  MAX_EMITTERS: 4,
  // A toppling tree: spin from the hit (rad/s, plus more for a faster hit,
  // up to TOPPLE_SPIN_MAX), gravity's pull as it leans (rad/s² at 90°), and
  // how much spin is left after bouncing off the ground
  TOPPLE_SPIN: 0.5,
  TOPPLE_SPIN_PER_KT: 1 / 200,
  TOPPLE_SPIN_MAX: 2.2,
  TOPPLE_GRAVITY: 5,
  TOPPLE_BOUNCE: 0.25,
  TOPPLE_SETTLE_SPIN: 0.35,
  // Never lies flatter than this (rad), on a slope falling away
  TOPPLE_MAX_ANGLE: 1.62,
  // Moving further than this in a frame is a teleport, not a hit
  MAX_STEP: 400,
  // Gravity on bits of house (units/s², about 2 g, so they don't float)
  GRAVITY: -40,
  // How long a house's walls take to fold down (s), how low they end up
  // (fraction of their height) and how far they lean over (rad)
  COLLAPSE_TIME: 0.9,
  COLLAPSE_HEIGHT: 0.22,
  COLLAPSE_LEAN: 0.35,
  // How far a sinking boat rolls (rad), how long that takes (s), how fast it
  // goes down after (units/s, growing), delay before dropping (s), and when
  // it's gone (s)
  SINK_ROLL: 1.3,
  SINK_ROLL_TIME: 1.6,
  SINK_DELAY: 0.6,
  SINK_RATE: 3,
  SINK_GONE: 7,
  // A penguin's hops: how long each takes (s), how high (units), and its dive
  // into the water: how long (s), how far out, and how deep it goes before
  // it's gone (units)
  HOP_TIME: 0.36,
  HOP_HEIGHT: 1.1,
  DIVE_TIME: 0.8,
  DIVE_OUT: 5,
  DIVE_DEPTH: 6,
  // A sheep: hit cylinder when the buggy runs into it and punts it into the
  // air, and the distance at which it bounds out of the way of the buggy or a
  // low-flying plane
  SHEEP_HIT_RADIUS: 3.5,
  SHEEP_HIT_HEIGHT: 5,
  SHEEP_BUGGY_SCARE: 35,
  SHEEP_PLANE_SCARE: 90,
  SHEEP_SCARE_HEIGHT: 80,
  PUNT_SPEED_MIN: 28,
  PUNT_SPEED_MAX: 65,
  PUNT_UP: 22,
  PUNT_UP_PER_KT: 0.18,
  PUNT_SPIN: 9,
  PUNT_BOUNCE: 0.35,
  // Rubble blocks thrown out of each kind of building or prop
  RUBBLE: {
    house: 9,
    two_story_house: 13,
    straw_hut: 6,
    barn: 16,
    monastery: 22,
    castle: 26,
    windmill: 10,
    hangar: 22,
    lighthouse: 9,
    pier: 14,
    rock: 7,
    stone_wall: 10,
    iceberg: 10,
    iceFloe: 6,
    ferris_wheel: 28,
  },
};

// Closest approach of the segment a -> b (x, z) to the point p, as the
// fraction along the segment and the squared distance
export function closestOnSegment(ax, az, bx, bz, px, pz, out = {}) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
  t = Math.min(1, Math.max(0, t));
  const cx = ax + dx * t - px;
  const cz = az + dz * t - pz;
  out.t = t;
  out.distSq = cx * cx + cz * cz;
  return out;
}

const _closest = {t: 0, distSq: 0};

// Squared distance between segments p0-p1 and q0-q1 ({x, y, z}, 3D)
export function segmentDistSq(p0, p1, q0, q1) {
  const d1x = p1.x - p0.x;
  const d1y = p1.y - p0.y;
  const d1z = p1.z - p0.z;
  const d2x = q1.x - q0.x;
  const d2y = q1.y - q0.y;
  const d2z = q1.z - q0.z;
  const rx = p0.x - q0.x;
  const ry = p0.y - q0.y;
  const rz = p0.z - q0.z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;
  const clamp = (v) => Math.min(1, Math.max(0, v));
  let s = 0;
  let t = 0;
  if (a <= 1e-9 && e <= 1e-9) {
    s = 0;
    t = 0;
  } else if (a <= 1e-9) {
    t = clamp(f / e);
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-9) {
      s = clamp(-c / a);
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      s = denom > 1e-9 ? clamp((b * f - c * e) / denom) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a);
      }
    }
  }
  const x = rx + d1x * s - d2x * t;
  const y = ry + d1y * s - d2y * t;
  const z = rz + d1z * s - d2z * t;
  return x * x + y * y + z * z;
}

/** How fast something `height` tall has to topple (rad/s) for its top to keep
 * ahead of what hit it at kts. */
export function toppleAhead(kts, height) {
  return Math.min(5, (1.1 * kts) / Math.max(1, height * 0.75));
}

// Whether any of a hang glider's points (its wing and pilot), having moved by
// `move`, touched a mushroom: its thin stalk, or its domed cap, `radius` wide.
// There's room to fly under a giant's cap.
export function touchesMushroom(points, move, x, z, radius, base, top) {
  const {RIM, STALK, NEAR} = MUSHROOM;
  const rim = base + (top - base) * RIM;
  const n = Math.max(1, Math.ceil(Math.hypot(move.x, move.y, move.z) / 2));
  for (const p of points) {
    for (let k = 0; k < n; k++) {
      const back = k / n;
      const y = p.y - move.y * back;
      if (y < base || y > top + NEAR) continue;
      const up = Math.min(1, Math.max(0, (y - rim) / (top - rim)));
      const wide =
        y < rim - NEAR ? radius * STALK : radius * Math.sqrt(1 - up * up);
      const dx = p.x - move.x * back - x;
      const dz = p.z - move.z * back - z;
      if (dx * dx + dz * dz < (wide + NEAR) ** 2) return true;
    }
  }
  return false;
}

const _wl = {x: 0, y: 0, z: 0};
const _wr = {x: 0, y: 0, z: 0};

// Whether a plane's wing, from tip to tip (halfSpan either side of its
// centre along the unit vector `right`, which leans with its roll), moving
// from a to b, comes within `reach` of the segment q0-q1 (a thin prop: a
// pole, or an arm reaching out over the road). The wing is checked every
// couple of units along the way, so a fast frame can't skip past it.
export function wingSweptHit(a, b, right, halfSpan, q0, q1, reach) {
  const step = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const n = Math.min(32, Math.max(1, Math.ceil(step / 2)));
  const hx = right.x * halfSpan;
  const hy = right.y * halfSpan;
  const hz = right.z * halfSpan;
  const reachSq = reach * reach;
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    const z = a.z + (b.z - a.z) * t;
    _wl.x = x - hx;
    _wl.y = y - hy;
    _wl.z = z - hz;
    _wr.x = x + hx;
    _wr.y = y + hy;
    _wr.z = z + hz;
    if (segmentDistSq(_wl, _wr, q0, q1) <= reachSq) return true;
  }
  return false;
}

// Whether something of radius r moving from a to b ({x, y, z}) touches a
// prop: an upright cylinder at (x, z) of `radius`, from `base` up to `top`
export function sweptHit(a, b, r, x, z, radius, base, top) {
  const reach = radius + r;
  closestOnSegment(a.x, a.z, b.x, b.z, x, z, _closest);
  if (_closest.distSq > reach * reach) return false;
  const y = a.y + (b.y - a.y) * _closest.t;
  return y - r < top && y + r > base;
}

const _wallProj = {t: 0, distSq: 0};

// Whether a vehicle of radius r moving from a to b ({x, y, z}) touches a thin
// sloped dry-stone wall bay encoded in its 16-float instance matrix m (#184):
// midpoint (m[12], m[13], m[14]), span (m[8], m[9], m[10]), vertical scale m[5].
export function sweptWallHit(a, b, r, m, halfWidth = 1.0, height = 2.95) {
  const mx = m[12];
  const my = m[13];
  const mz = m[14];
  const dx = m[8];
  const dy = m[9];
  const dz = m[10];
  const sy = Math.abs(m[5]) || 1;
  const wx0 = mx - 0.5 * dx;
  const wz0 = mz - 0.5 * dz;
  const wx1 = mx + 0.5 * dx;
  const wz1 = mz + 0.5 * dz;
  const reachSq = (r + halfWidth) * (r + halfWidth);

  const ux = b.x - a.x;
  const uz = b.z - a.z;
  const denom = ux * dz - uz * dx;
  let bestU = 0;
  let bestV = 0.5;
  let bestDistSq = Infinity;

  // Check exact 2D segment crossing first
  if (Math.abs(denom) > 1e-8) {
    const rx = wx0 - a.x;
    const rz = wz0 - a.z;
    const u = (rx * dz - rz * dx) / denom;
    const v = (rx * uz - rz * ux) / denom;
    if (u >= 0 && u <= 1 && v >= 0 && v <= 1) {
      bestU = u;
      bestV = v;
      bestDistSq = 0;
    }
  }

  if (bestDistSq > 0) {
    // Compare all 4 endpoint-to-segment projections
    closestOnSegment(wx0, wz0, wx1, wz1, a.x, a.z, _wallProj);
    if (_wallProj.distSq < bestDistSq) {
      bestDistSq = _wallProj.distSq;
      bestU = 0;
      bestV = _wallProj.t;
    }
    closestOnSegment(wx0, wz0, wx1, wz1, b.x, b.z, _wallProj);
    if (_wallProj.distSq < bestDistSq) {
      bestDistSq = _wallProj.distSq;
      bestU = 1;
      bestV = _wallProj.t;
    }
    closestOnSegment(a.x, a.z, b.x, b.z, wx0, wz0, _wallProj);
    if (_wallProj.distSq < bestDistSq) {
      bestDistSq = _wallProj.distSq;
      bestU = _wallProj.t;
      bestV = 0;
    }
    closestOnSegment(a.x, a.z, b.x, b.z, wx1, wz1, _wallProj);
    if (_wallProj.distSq < bestDistSq) {
      bestDistSq = _wallProj.distSq;
      bestU = _wallProj.t;
      bestV = 1;
    }
  }

  if (bestDistSq > reachSq) return false;
  const vy = a.y + (b.y - a.y) * bestU;
  const wy = my + (bestV - 0.5) * dy;
  const wTop = wy + height * sy;
  return vy - r < wTop && vy + r > wy - 1.0;
}

// Squared distance in local Ferris wheel space (lx, ly, lz) to the solid parts
// of the Midway Ferris wheel (wheel disc + gondolas, tapered steel A-frame
// legs, and wooden boarding platform + steps, excluding the ground-level pad)
export function ferrisPointDistSq(lx, ly, lz) {
  // 1. Spoked wheel disc and 12 hanging gondolas in the local XY plane
  const dWheelR = Math.max(0, Math.hypot(lx, ly - 53.3) - 43.5);
  const dWheelZ = Math.max(0, Math.abs(lz) - 9.0);
  const wheelSq = dWheelR * dWheelR + dWheelZ * dWheelZ;

  // 2. Tapered steel A-frame support legs from pad to axle hub
  const t = Math.min(1, Math.max(0, (ly - 1.0) / 52.3));
  const hx = 31.7 * (1 - t) + 3.5 * t;
  const dLegX = Math.max(0, Math.abs(lx) - hx);
  const dLegY = ly < 1.0 ? 1.0 - ly : ly > 55.0 ? ly - 55.0 : 0;
  const dLegZ = Math.max(0, Math.abs(lz) - 11.5);
  const legSq = dLegX * dLegX + dLegY * dLegY + dLegZ * dLegZ;

  // 3. Wooden boarding platform, railings, and front steps (+z)
  const dDeckX = Math.max(0, Math.abs(lx) - 10.6);
  const dDeckY = ly < 1.4 ? 1.4 - ly : ly > 10.5 ? ly - 10.5 : 0;
  const dDeckZ = lz < -14.9 ? -14.9 - lz : lz > 17.1 ? lz - 17.1 : 0;
  const deckSq = dDeckX * dDeckX + dDeckY * dDeckY + dDeckZ * dDeckZ;

  return Math.min(wheelSq, legSq, deckSq);
}

const FERRIS_WING_SAMPLES = [-1, -0.5, 0.5, 1];

// Whether a vehicle of radius r (and optional plane wing {right, halfSpan})
// moving from a to b ({x, y, z}) hits the Ferris wheel at `site` ({x, z, base,
// yaw}), so flying alongside the flat wheel face or outside the circular rim
// passes cleanly without hitting an oversized bounding cylinder.
export function sweptFerrisHit(a, b, r, site, wing = null) {
  if (!site) return false;
  const cos = Math.cos(site.yaw || 0);
  const sin = Math.sin(site.yaw || 0);
  const step = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const n = Math.min(96, Math.max(1, Math.ceil(step / 3)));
  const rSq = r * r;
  const wingSq = BREAK.WING_THICK * BREAK.WING_THICK;
  const useWing = Boolean(wing && wing.halfSpan > 0 && wing.right);

  for (let k = 0; k <= n; k++) {
    const u = k / n;
    const px = a.x + (b.x - a.x) * u;
    const py = a.y + (b.y - a.y) * u;
    const pz = a.z + (b.z - a.z) * u;
    const dx = px - site.x;
    const dz = pz - site.z;
    const lx = dx * cos - dz * sin;
    const ly = py - site.base;
    const lz = dx * sin + dz * cos;
    if (ferrisPointDistSq(lx, ly, lz) <= rSq) return true;

    if (useWing) {
      const rx = wing.right.x * wing.halfSpan;
      const ry = wing.right.y * wing.halfSpan;
      const rz = wing.right.z * wing.halfSpan;
      for (const s of FERRIS_WING_SAMPLES) {
        const wdx = dx + rx * s;
        const wdz = dz + rz * s;
        const wlx = wdx * cos - wdz * sin;
        const wly = ly + ry * s;
        const wlz = wdx * sin + wdz * cos;
        if (ferrisPointDistSq(wlx, wly, wlz) <= wingSq) return true;
      }
    }
  }
  return false;
}

// The speed kept after hitting a 'tree', 'house' or 'snowman' in the plane or
// the buggy
export function speedKept(kind, buggy) {
  const keep = BREAK.KEEP[kind] || BREAK.KEEP.tree;
  return buggy ? keep.buggy : keep.plane;
}

// How fast a tree starts to tip when hit at `kts`
export function toppleSpin(kts) {
  return Math.min(
    BREAK.TOPPLE_SPIN_MAX,
    BREAK.TOPPLE_SPIN + Math.max(0, kts) * BREAK.TOPPLE_SPIN_PER_KT
  );
}

// The angle (rad from upright) at which a tree of `height` falling along
// one direction comes to rest: where its top, `thickness` above its axis,
// meets the ground. groundAt(d) is the ground's height d units out along
// the fall, relative to the tree's base.
export function restAngle(height, thickness, groundAt) {
  for (let a = 0.05; a < BREAK.TOPPLE_MAX_ANGLE; a += 0.05) {
    const out = height * Math.sin(a);
    const up = height * Math.cos(a);
    if (up - thickness <= groundAt(out)) return a;
  }
  return BREAK.TOPPLE_MAX_ANGLE;
}

// One step of a toppling tree, s = {angle, spin, rest, done}: gravity pulls
// harder as it leans, and it bounces off the ground at `rest` a little until
// it lies still
export function stepTopple(s, dt) {
  if (s.done) return s;
  s.spin += BREAK.TOPPLE_GRAVITY * Math.sin(s.angle) * dt;
  s.angle += s.spin * dt;
  if (s.angle >= s.rest) {
    s.angle = s.rest;
    s.spin = -s.spin * BREAK.TOPPLE_BOUNCE;
    if (Math.abs(s.spin) < BREAK.TOPPLE_SETTLE_SPIN) {
      s.spin = 0;
      s.done = true;
    }
  }
  return s;
}

// One step of a piece flung off a house, p = {x, y, z, vx, vy, vz, angle,
// spin, rest, done}: it flies under `gravity` (negative, units/s²), turning,
// until it comes down on the ground at height `rest`
export function stepFlying(p, dt, gravity) {
  if (p.done) return p;
  p.vy += gravity * dt;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.z += p.vz * dt;
  p.angle += p.spin * dt;
  if (p.y <= p.rest && p.vy < 0) {
    p.y = p.rest;
    p.done = true;
  }
  return p;
}

// One step of a folding building, s = {t, squash, lean, done}: it folds
// down and leans over COLLAPSE_TIME (s)
export function stepFold(s, dt) {
  if (s.done) return s;
  s.t = Math.min(1, (s.t || 0) + dt / BREAK.COLLAPSE_TIME);
  const e = 1 - (1 - s.t) * (1 - s.t);
  s.squash = 1 - (1 - BREAK.COLLAPSE_HEIGHT) * e;
  s.lean = BREAK.COLLAPSE_LEAN * e;
  if (s.t >= 1) s.done = true;
  return s;
}

// One step of a sinking boat, s = {t, roll, bob, drop, done}: it rolls over
// SINK_ROLL_TIME (s) with a comical bobbing wobble, and drops after SINK_DELAY (s)
export function stepSink(s, dt) {
  if (s.done) return s;
  s.t = (s.t || 0) + dt;
  const roll = Math.min(1, s.t / BREAK.SINK_ROLL_TIME);
  const wobble = Math.sin(s.t * 5.2) * 0.16 * Math.exp(-s.t * 0.85);
  s.roll = BREAK.SINK_ROLL * (1 - (1 - roll) ** 2) + wobble;
  s.bob = Math.sin(s.t * 4.4) * 0.55 * Math.exp(-s.t * 0.65);
  s.drop = Math.max(0, s.t - BREAK.SINK_DELAY) ** 1.5 * BREAK.SINK_RATE;
  if (s.t > BREAK.SINK_GONE) s.done = true;
  return s;
}

// One step of a scattering penguin, s = {t, along, up, pitch, roll, turnAngle,
// swayNow, hops, hopLen, turn, sway, done}
export function stepScatter(s, dt) {
  if (s.done) return s;
  s.t = (s.t || 0) + dt;
  const t = Math.max(0, s.t);
  const hops = s.hops ?? 3;
  const hopLen = s.hopLen ?? 3;
  const hopTime = BREAK.HOP_TIME * 0.82;
  const hopEnd = hops * hopTime;
  let along;
  let up;
  let pitch;
  let roll;
  const u = Math.min(1, t / hopTime);
  const e = u * u * (3 - 2 * u);
  const turn = (s.turn ?? Math.PI * 0.45) * e;
  s.swayNow = (s.sway ?? 0) * (1 - e);
  if (t < hopEnd) {
    const h = t / hopTime;
    const f = h - Math.floor(h);
    along = Math.floor(h) * hopLen + f * hopLen;
    up = Math.sin(f * Math.PI) * BREAK.HOP_HEIGHT * 1.25;
    roll = Math.sin(h * Math.PI) * 0.36;
    pitch = Math.sin(f * Math.PI) * 0.22;
  } else {
    // Expressive horizontal belly-flop leap into the water
    const d = Math.min(1, (t - hopEnd) / BREAK.DIVE_TIME);
    along = hops * hopLen + d * BREAK.DIVE_OUT;
    up =
      Math.sin(d * Math.PI) * BREAK.HOP_HEIGHT * 1.45 -
      d * d * BREAK.DIVE_DEPTH;
    pitch = Math.min(1.65, 0.65 + d * 2.4);
    roll = Math.sin(d * Math.PI * 2) * 0.14;
  }
  s.along = along;
  s.up = up;
  s.pitch = pitch;
  s.roll = roll;
  s.turnAngle = turn;
  if (t >= hopEnd + BREAK.DIVE_TIME) s.done = true;
  return s;
}

// Whether a vehicle moving from a to b (radius r, unit heading (ux, uz))
// scares a sheep at (sx, sy, sz) into bounding out of the way. When the buggy
// is aimed straight at a sheep at speed, it holds off until close so a fast
// charge connects and punts the sheep into the air instead.
export function shouldScareSheep(a, b, r, ux, uz, sx, sy, sz, buggy) {
  if (!buggy) {
    return sweptHit(
      a,
      b,
      r,
      sx,
      sz,
      BREAK.SHEEP_PLANE_SCARE,
      sy - 10,
      sy + BREAK.SHEEP_SCARE_HEIGHT
    );
  }
  if (!sweptHit(a, b, r, sx, sz, BREAK.SHEEP_BUGGY_SCARE, sy - 20, sy + 25)) {
    return false;
  }
  const dx = sx - b.x;
  const dz = sz - b.z;
  const ahead = dx * ux + dz * uz;
  if (ahead < -r) return false;
  const lateral = Math.abs(dx * -uz + dz * ux);
  if (lateral <= r + BREAK.SHEEP_HIT_RADIUS * 0.75 && ahead > 8) return false;
  return true;
}

// One step of a sheep punted into the air by the buggy, s = {x, y, z, vx, vy,
// vz, angle, spin, bounces, done}: arcs under GRAVITY, tumbles end-over-end,
// bounces once on groundAt(x, z), and lands back on its feet.
export function stepSheepPunt(s, dt, groundAt) {
  if (s.done) return s;
  s.vy += BREAK.GRAVITY * dt;
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  s.z += s.vz * dt;
  s.angle += s.spin * dt;
  const ground = groundAt(s.x, s.z);
  if (s.y <= ground && s.vy < 0) {
    s.y = ground;
    if ((s.bounces || 0) < 1 && -s.vy * BREAK.PUNT_BOUNCE > 5) {
      s.bounces = (s.bounces || 0) + 1;
      s.vy = -s.vy * BREAK.PUNT_BOUNCE;
      s.vx *= 0.55;
      s.vz *= 0.55;
      const tBounce = Math.max(0.15, (2 * s.vy) / -BREAK.GRAVITY);
      const target = Math.ceil(s.angle / (Math.PI * 2)) * Math.PI * 2;
      s.spin = (target - s.angle) / tBounce;
    } else {
      s.vy = 0;
      s.angle = 0;
      s.spin = 0;
      s.done = true;
    }
  }
  return s;
}

// Registers a continuous particle emitter into `list`, evicting the oldest
// emitter (FIFO) if `maxActive` is already reached. Returns the evicted
// emitter, or null.
export function registerEmitter(list, emitter, maxActive = BREAK.MAX_EMITTERS) {
  let evicted = null;
  if (list.length >= maxActive && maxActive > 0) {
    evicted = list.shift();
  }
  if (maxActive > 0) list.push(emitter);
  return evicted;
}

// Advances all continuous emitters by `dt`, removing any whose `age >= duration`
// or that are flagged `done`. Returns the number of active emitters remaining.
export function stepEmitters(list, dt) {
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    e.age = (e.age || 0) + dt;
    if (e.done || e.age >= e.duration) {
      e.done = true;
      list.splice(i, 1);
    }
  }
  return list.length;
}

// One step of a bouncing/gliding debris piece over sloped terrain `groundAt(x, z)`.
// Supports optional launch `delay` (for domino waves), horizontal drag (for
// Frisbee-like glides), smooth pitch-to-flat orientation (`flipTarget` over
// `flipTime`), optional `settleAngle` on final rest, multiple damped bounces,
// and signals `justLanded` / `impactSpeed` on every ground strike.
export function stepBouncingDebris(p, dt, gravity, groundAt) {
  p.justLanded = false;
  p.impactSpeed = 0;
  if (p.done) return p;
  if (p.delay > 0) {
    p.delay = Math.max(0, p.delay - dt);
    return p;
  }
  p.age = (p.age || 0) + dt;
  if (p.flipTarget) {
    const flipTime = Math.max(0.05, p.flipTime ?? 0.3);
    const u = Math.min(1, p.age / flipTime);
    const ease = 1 - (1 - u) * (1 - u);
    p.flipAngle = p.flipTarget * ease;
  }
  const drag = p.drag || 0;
  if (drag > 0) {
    const k = Math.max(0, 1 - drag * dt);
    p.vx *= k;
    p.vz *= k;
  }
  p.vy += gravity * dt;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.z += p.vz * dt;
  p.angle += p.spin * dt;
  const floor = groundAt(p.x, p.z) + (p.restOffset ?? 0);
  if (p.y <= floor && p.vy < 0) {
    p.y = floor;
    p.justLanded = true;
    p.impactSpeed = -p.vy;
    const maxBounces = p.maxBounces ?? 1;
    const restitution = p.restitution ?? 0.32;
    const bounceVy = -p.vy * restitution;
    if ((p.bounces || 0) < maxBounces && bounceVy > (p.minBounceVy ?? 3.5)) {
      p.bounces = (p.bounces || 0) + 1;
      p.vy = bounceVy;
      const fric = p.friction ?? 0.58;
      p.vx *= fric;
      p.vz *= fric;
      p.spin *= p.spinDrag ?? 0.65;
      if (p.settleAngle !== undefined && p.bounces === maxBounces) {
        const tBounce = Math.max(0.15, (2 * p.vy) / Math.max(1, -gravity));
        const turns = Math.round((p.angle - p.settleAngle) / (Math.PI * 2));
        const target = p.settleAngle + turns * Math.PI * 2;
        p.spin = (target - p.angle) / tBounce;
      }
    } else {
      p.vx = 0;
      p.vy = 0;
      p.vz = 0;
      p.spin = 0;
      if (p.settleAngle !== undefined) p.angle = p.settleAngle;
      if (p.flipTarget) p.flipAngle = p.flipTarget;
      p.done = true;
    }
  }
  return p;
}

// One step of a detached Ferris wheel rim rolling upright across terrain before
// wobbling and tipping flat onto the ground. State `s` tracks:
//   x, y, z, ux, uz (unit roll direction), speed, vy, radius, thickness,
//   rollAngle, tilt, tiltVel, wobblePhase, phase ('roll'|'tip'),
//   rollTime, maxRollTime, drag, gravity, justTouchdown, justTipped, done.
export function stepRunawayWheel(s, dt, groundAt) {
  s.justTouchdown = false;
  s.justTipped = false;
  if (s.done) return s;
  const r = Math.max(1, s.radius ?? 42);
  const thick = s.thickness ?? 5;
  const gravity = s.gravity ?? BREAK.GRAVITY;

  if (s.phase !== 'tip') {
    s.rollTime = (s.rollTime || 0) + dt;
    s.x += s.ux * s.speed * dt;
    s.z += s.uz * s.speed * dt;
    const g = groundAt(s.x, s.z);
    const targetY = g + r;
    const ahead = groundAt(s.x + s.ux * 4, s.z + s.uz * 4);
    const slope = (ahead - g) / 4;
    if (s.y > targetY + 0.25 || s.vy > 0) {
      s.vy += gravity * dt;
      s.y += s.vy * dt;
      if (s.y <= targetY) {
        s.y = targetY;
        if (s.vy < -10) {
          s.justTouchdown = true;
          s.vy = -s.vy * 0.22;
        } else {
          s.vy = 0;
        }
      }
    } else {
      s.y = targetY;
      s.vy = 0;
      const drag = s.drag ?? 7.5;
      const effDrag = Math.max(drag * 0.45, drag + slope * 18);
      s.speed = Math.max(0, s.speed - effDrag * dt);
    }
    s.rollAngle = (s.rollAngle || 0) + (s.speed / r) * dt;
    const maxRoll = s.maxRollTime ?? 2.2;
    const wobbleFrac = Math.max(
      0,
      Math.min(
        1,
        Math.max(
          (22 - s.speed) / 16,
          (s.rollTime - maxRoll * 0.55) / (maxRoll * 0.45)
        )
      )
    );
    s.wobblePhase = (s.wobblePhase || 0) + dt * (5.5 + wobbleFrac * 4.5);
    s.tilt = Math.sin(s.wobblePhase) * 0.18 * wobbleFrac;
    if (s.speed < 7.5 || s.rollTime >= maxRoll) {
      s.phase = 'tip';
      s.tipDir = s.tipDir || (s.tilt >= 0 ? 1 : -1);
      s.tiltVel = Math.max(0.85, Math.abs(s.tiltVel || 0));
    }
    return s;
  }

  // Tipping phase: decelerates roll while falling sideways to flat rest
  s.speed = Math.max(0, s.speed - 18 * dt);
  s.x += s.ux * s.speed * dt;
  s.z += s.uz * s.speed * dt;
  s.rollAngle = (s.rollAngle || 0) + (s.speed / r) * dt;
  const tipDir = s.tipDir || 1;
  const absTilt = Math.abs(s.tilt || 0);
  s.tiltVel =
    (s.tiltVel || 0.85) + 4.8 * Math.sin(Math.max(0.22, absTilt)) * dt;
  const nextTilt = absTilt + s.tiltVel * dt;
  const g = groundAt(s.x, s.z);
  if (nextTilt >= Math.PI / 2) {
    s.tilt = tipDir * (Math.PI / 2);
    s.y = g + thick;
    s.speed = 0;
    s.tiltVel = 0;
    s.justTipped = true;
    s.done = true;
  } else {
    s.tilt = tipDir * nextTilt;
    s.y = g + thick + (r - thick) * Math.cos(nextTilt);
  }
  return s;
}

// One step of a stray signal flare popping skyward out of a toppled fire
// lookout: launches fast, slows under gentle drag and gravity, and burns out
// cleanly after `duration` seconds.
export function stepFlareArc(s, dt) {
  if (s.done) return s;
  s.age = (s.age || 0) + dt;
  const drag = s.drag ?? 0.55;
  const damp = Math.max(0, 1 - drag * dt);
  s.vx *= damp;
  s.vy = s.vy * damp + (s.gravity ?? -14) * dt;
  s.vz *= damp;
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  s.z += s.vz * dt;
  if (s.age >= (s.duration ?? 2.8)) s.done = true;
  return s;
}

// One step of a tent popping upward on impact, billowing open, and fluttering
// side-to-side like a loose parachute under heavy air drag before settling
// crumpled onto the terrain.
export function stepParachuteFlutter(s, dt, groundAt) {
  s.justLanded = false;
  if (s.done) return s;
  s.age = (s.age || 0) + dt;
  const drag = s.drag ?? 2.3;
  const damp = Math.max(0, 1 - drag * dt);
  s.vx *= damp;
  s.vz *= damp;
  const grav = s.gravity ?? -16;
  // Lighter drag during initial upward pop, stronger canopy drag on descent
  const vDrag = s.vy > 0 ? 0.65 : 1.25;
  s.vy = Math.max(
    s.terminalVy ?? -8.5,
    s.vy * Math.max(0, 1 - vDrag * dt) + grav * dt
  );
  const phase = (s.swayPhase || 0) + dt * (s.swayRate ?? 5.6);
  s.swayPhase = phase;
  const swayAmp = s.swayAmp ?? 0.34;
  // Lateral parachute drift oscillates as the canopy rocks
  const drift = Math.cos(phase) * (s.swayDrift ?? 5.5);
  s.x += (s.vx + drift * (s.perpX ?? 0)) * dt;
  s.z += (s.vz + drift * (s.perpZ ?? 1)) * dt;
  s.y += s.vy * dt;
  s.yaw = (s.yaw || 0) + (s.yawSpin ?? 1.1) * dt;
  s.tiltX = Math.sin(phase) * swayAmp;
  s.tiltZ = Math.cos(phase * 0.78) * swayAmp * 0.75;
  // Brief upward billow puff + breathing canopy flare while fluttering
  const puff = Math.exp(-s.age * 3.0);
  s.scaleY = 1 + 0.22 * puff - Math.abs(Math.sin(phase)) * 0.08;
  s.scaleXZ = 1 + 0.16 * puff + Math.abs(Math.sin(phase)) * 0.1;
  const floor = groundAt(s.x, s.z) + (s.restOffset ?? 0.6);
  if (s.y <= floor && s.vy < 0) {
    s.y = floor;
    s.vx = 0;
    s.vy = 0;
    s.vz = 0;
    s.tiltX *= 0.22;
    s.tiltZ *= 0.22;
    s.scaleY = 0.52;
    s.scaleXZ = 1.12;
    s.justLanded = true;
    s.done = true;
  }
  return s;
}
