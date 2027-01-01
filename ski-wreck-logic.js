// --- WHAT A SKIER RUNS INTO: THE MATHS ---
// Signposts snap and their boards fly (ski-wreck.js draws the pieces), the
// slalom gates and the jumps' pennants bend over and spring back, and other
// skiers get a shove. No THREE.js or page here (npm run test:ski).
import {closestOnSegment} from './breakables-logic.js';

export const WRECK = {
  // A sign, from its foot (units): its post, and its boards (each its
  // underside, its top and how far it reaches to +x of the sign)
  POST: 0.5,
  TOP: 13.4,
  BOARDS: [
    {y0: 9.4, y1: 12.7, x0: -9.4, x1: 2.2},
    {y0: 5.7, y1: 9.0, x0: -2.2, x1: 8.6},
  ],
  // You: how wide from your middle, and how tall, standing and tucked
  WIDE: 1.5,
  TALL: 6.4,
  TUCKED: 4.6,
  // How much speed is left after going through a board
  KEEP: 0.82,
  // Slower than this (units/s) you lean on it, and it holds
  SLOW: 10,
  // The pieces: what stops them, and how much they keep of a bounce
  GRAVITY: 46,
  BOUNCE: 0.34,
  RUB: 0.62,
  // The bendy poles: how stiff, how soon they're still, and the furthest over
  SPRING: 95,
  CALM: 4.2,
  OVER: 1.25,
  // Another skier: how near you come (units), and how much each gives
  ROOM: 3.4,
  SHOVE: 0.6,
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const _near = {};
/** Moves a skier who went by (x, z) between frames back to where they passed
 *  it, if they came within `reach` on the way and aren't now: thin posts are
 *  no wider than a frame is long. `from` is where they were. */
export function catchPassing(s, from, x, z, reach) {
  if (Math.hypot(s.x - x, s.z - z) <= reach) return false;
  const {t} = closestOnSegment(from.x, from.z, s.x, s.z, x, z, _near);
  if (!(t > 0 && t < 1)) return false;
  const px = from.x + (s.x - from.x) * t;
  const pz = from.z + (s.z - from.z) * t;
  if (Math.hypot(px - x, pz - z) > reach - 0.05) return false;
  s.x = px;
  s.z = pz;
  return true;
}

/** What you hit of a sign at {x, z, yaw} with its foot at `y`, going from
 *  `from` to where `s` is: 'post', 'board' or null. */
export function hitsSign(s, from, sign, y) {
  const cos = Math.cos(sign.yaw);
  const sin = Math.sin(sign.yaw);
  const across = (p) => (p.x - sign.x) * cos - (p.z - sign.z) * sin;
  const before = (p) => (p.x - sign.x) * sin + (p.z - sign.z) * cos;
  const x0 = across(from);
  const z0 = before(from);
  const x1 = across(s);
  const z1 = before(s);
  const {WIDE, POST, TOP, BOARDS, TALL, TUCKED} = WRECK;
  const feet = s.y - y;
  const head = feet + TALL + (TUCKED - TALL) * (s.tuck ?? 0);
  if (feet > TOP || head < 0) return null;
  const long = (x1 - x0) ** 2 + (z1 - z0) ** 2;
  const t = long ? clamp(-(x0 * (x1 - x0) + z0 * (z1 - z0)) / long, 0, 1) : 0;
  const near = Math.hypot(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t);
  if (near < POST + WIDE) return 'post';
  // (through the boards' own plane, or standing in it)
  const crosses = z0 > 0 !== z1 > 0;
  if (!crosses && Math.min(Math.abs(z0), Math.abs(z1)) > 1) return null;
  const at = crosses ? x0 + ((x1 - x0) * z0) / (z0 - z1) : x1;
  const hit = BOARDS.some(
    (b) =>
      head > b.y0 && feet < b.y1 && at > b.x0 - WIDE / 2 && at < b.x1 + WIDE / 2
  );
  return hit ? 'board' : null;
}

/** A piece's flight: {x, y, z, vx, vy, vz, spin, still}; `half` is how far
 *  its middle lies above the snow at rest. Returns how hard it lands, if it
 *  does, or 0. */
export function stepPiece(p, dt, ground, half) {
  if (p.still) return 0;
  p.vy -= WRECK.GRAVITY * dt;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.z += p.vz * dt;
  const floor = ground(p.x, p.z) + half;
  if (p.y > floor) return 0;
  const gx = (ground(p.x + 2, p.z) - ground(p.x - 2, p.z)) / 4;
  const gz = (ground(p.x, p.z + 2) - ground(p.x, p.z - 2)) / 4;
  p.y = floor;
  const n = 1 / Math.hypot(gx, 1, gz);
  const into = (p.vx * gx - p.vy + p.vz * gz) * n; // (square to the snow)
  p.lain = true;
  if (into <= 0) return 0;
  const back = into > 7 ? into * WRECK.BOUNCE : 0;
  // What's left along the snow, rubbed, and a bounce off it
  const rub = back ? WRECK.RUB : Math.max(0, 1 - 14 * dt);
  const nx = -gx * n;
  const nz = -gz * n;
  p.vx = (p.vx + nx * into) * rub + nx * back;
  p.vy = (p.vy + n * into) * rub + n * back;
  p.vz = (p.vz + nz * into) * rub + nz * back;
  p.spin *= back ? 0.6 : Math.max(0, 1 - 10 * dt);
  if (!back && Math.hypot(p.vx, p.vy, p.vz) < 3.4) {
    p.still = true;
    p.vx = p.vy = p.vz = p.spin = 0;
  }
  return into;
}

/** A pole that gives: {a, b} its feet ({x, z}, the same for a lone one) and
 *  its height, foot at `y`. */
export const newBendy = (a, b, y, tall) => ({
  ...{a, b, y, tall},
  ux: 0, // the way it's pushed
  uz: 1,
  angle: 0, // how far over, in radians
  rate: 0,
  since: 9, // seconds since it was last hit
});

/** Whether you run into one between `from` and where `s` is, and bends it. */
export function bendPole(pole, s, from) {
  if (pole.since < 0.5 || s.y > pole.y + pole.tall) return false;
  const {a, b} = pole;
  const mx = (a.x + b.x) / 2;
  const mz = (a.z + b.z) / 2;
  const half = Math.hypot(b.x - a.x, b.z - a.z) / 2;
  if (Math.hypot(s.x - mx, s.z - mz) > half + 14) return false;
  const reach = WRECK.WIDE;
  let hit = false;
  // (a few places along the frame's way: poles stand well apart)
  for (let i = 1; i <= 4 && !hit; i++) {
    const x = from.x + ((s.x - from.x) * i) / 4;
    const z = from.z + ((s.z - from.z) * i) / 4;
    const at = closestOnSegment(a.x, a.z, b.x, b.z, x, z, _near);
    const cx = a.x + (b.x - a.x) * at.t;
    const cz = a.z + (b.z - a.z) * at.t;
    hit = Math.hypot(x - cx, z - cz) < reach;
  }
  if (!hit) return false;
  const speed = Math.hypot(s.vx, s.vz) || 1;
  pole.ux = s.vx / speed;
  pole.uz = s.vz / speed;
  // A gate can only fold square to itself
  if (half > 0.1) {
    const nx = (b.z - a.z) / (2 * half);
    const nz = -(b.x - a.x) / (2 * half);
    const way = pole.ux * nx + pole.uz * nz < 0 ? -1 : 1;
    pole.ux = nx * way;
    pole.uz = nz * way;
  }
  pole.angle = Math.max(0, pole.angle);
  pole.rate = clamp(speed * 0.22, 4, 14);
  pole.since = 0;
  return true;
}

/** Springs it back. Returns whether it has moved. */
export function stepBendy(pole, dt) {
  pole.since += dt;
  if (!pole.angle && !pole.rate) return false;
  const n = Math.ceil(dt * 120);
  for (let i = 0; i < n; i++) {
    const h = dt / n;
    pole.rate -= (pole.angle * WRECK.SPRING + pole.rate * WRECK.CALM) * h;
    pole.angle += pole.rate * h;
    if (pole.angle > WRECK.OVER) {
      pole.angle = WRECK.OVER;
      pole.rate = Math.min(0, pole.rate);
    }
  }
  if (Math.abs(pole.angle) < 0.004 && Math.abs(pole.rate) < 0.05) {
    pole.angle = pole.rate = 0;
  }
  return true;
}

/** You against another skier at `p` ({x, y, z, yaw, speed}): both give way.
 *  Returns how hard (units/s), or -1 if you're clear of each other. */
export function shove(s, p) {
  const dx = s.x - p.x;
  const dz = s.z - p.z;
  const far = Math.hypot(dx, dz);
  if (far > WRECK.ROOM || Math.abs(s.y - p.y) > 5) return -1;
  const ux = far > 0.01 ? dx / far : Math.cos(s.yaw);
  const uz = far > 0.01 ? dz / far : -Math.sin(s.yaw);
  s.x = p.x + ux * WRECK.ROOM;
  s.z = p.z + uz * WRECK.ROOM;
  const px = Math.sin(p.yaw) * p.speed;
  const pz = Math.cos(p.yaw) * p.speed;
  const into = -((s.vx - px) * ux + (s.vz - pz) * uz);
  if (into <= 0) return 0;
  s.vx += ux * into * (1 + WRECK.SHOVE * 0.4);
  s.vz += uz * into * (1 + WRECK.SHOVE * 0.4);
  // (they slide off the other way: + is to their left, as ski-crowd.js has it)
  const left = -ux * Math.cos(p.yaw) + uz * Math.sin(p.yaw);
  p.sideways += (left < 0 ? -1 : 1) * Math.min(26, 8 + into * WRECK.SHOVE);
  return into;
}
