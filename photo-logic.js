// --- PHOTO LOGIC ---
// The rules of photo mode (photo-mode.js), with no DOM or three.js so
// scripts/test-photo.js can run them in Node: how the camera moves (on a
// leash round the vehicle, never into the ground) and whether a photo
// shows a find well enough to log it (in frame, big enough, not behind a
// hill).

// How far the camera may wander from the vehicle (world units, straight
// line), and how close to the ground (or water) it may go
export const LEASH = 800;
export const MIN_CLEARANCE = 1.5;
// Top speed (units/s) at full stick, and how fast the view turns (radians/s
// at full stick)
export const MOVE_SPEED = 90;
export const CLIMB_SPEED = 45;
export const TURN_SPEED = 1.6;
// Looking no further up or down than this (radians)
export const MAX_PITCH = 1.45;
// The zoom: vertical field of view (degrees)
export const FOV = {MIN: 20, MAX: 70, START: 55};

// A photo logs a find when its middle is in the middle part of the frame
// (FRAME of the half-width and half-height out from the centre), it's at
// most MAX_DISTANCE away, it fills at least MIN_SIZE of the frame's
// height, and nothing (the ground) is in the way
export const FRAME = 0.85;
export const MAX_DISTANCE = 600;
export const MIN_SIZE = 0.12;

/**
 * Moves the camera {x, y, z, yaw, pitch} by delta seconds of input:
 * move {x: right, y: forward} and look {x: right, y: up}, each -1..1,
 * climb -1..1. Moving is along the ground, the way the camera faces;
 * climbing is straight up. Kept within LEASH of `anchor` {x, y, z} and
 * MIN_CLEARANCE over ground(x, z). Returns the new camera, with
 * `leashed` true when the leash stopped it.
 */
export function stepCamera(cam, input, delta, anchor, ground) {
  const {move = {x: 0, y: 0}, look = {x: 0, y: 0}, climb = 0} = input;
  const yaw = cam.yaw - look.x * TURN_SPEED * delta;
  const pitch = Math.max(
    -MAX_PITCH,
    Math.min(MAX_PITCH, cam.pitch + look.y * TURN_SPEED * delta)
  );
  // Facing -z at yaw 0 (three.js), turning left as yaw grows
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  const step = MOVE_SPEED * delta;
  let x = cam.x + (fx * move.y + rx * move.x) * step;
  let z = cam.z + (fz * move.y + rz * move.x) * step;
  let y = cam.y + climb * CLIMB_SPEED * delta;
  // The leash
  const dx = x - anchor.x;
  const dy = y - anchor.y;
  const dz = z - anchor.z;
  const d = Math.hypot(dx, dy, dz);
  const leashed = d > LEASH;
  if (leashed) {
    const k = LEASH / d;
    x = anchor.x + dx * k;
    y = anchor.y + dy * k;
    z = anchor.z + dz * k;
  }
  y = Math.max(y, ground(x, z) + MIN_CLEARANCE);
  return {x, y, z, yaw, pitch, leashed};
}

/**
 * Where point p {x, y, z} shows in the camera's view {x, y, z, yaw,
 * pitch, fov (degrees, vertical), aspect}: {sx, sy} from -1 to 1 across
 * the frame (0, 0 the middle), its distance, and the share of the frame's
 * height a thing of the given radius fills there. null when it's behind.
 */
export function project(p, cam, radius = 0) {
  const dx = p.x - cam.x;
  const dy = p.y - cam.y;
  const dz = p.z - cam.z;
  // Into the camera's frame: turn by -yaw about up, then -pitch about right
  const cy = Math.cos(cam.yaw);
  const sy = Math.sin(cam.yaw);
  const x1 = cy * dx - sy * dz;
  const z1 = sy * dx + cy * dz;
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  const y2 = cp * dy + sp * z1;
  const z2 = -sp * dy + cp * z1;
  // Looking down -z
  const depth = -z2;
  if (depth <= 0) return null;
  const half = Math.tan(((cam.fov || FOV.START) * Math.PI) / 360);
  const aspect = cam.aspect || 1;
  const distance = Math.hypot(dx, dy, dz);
  return {
    sx: x1 / (depth * half * aspect),
    sy: y2 / (depth * half),
    distance,
    size: (2 * Math.atan(radius / distance)) / (2 * Math.atan(half)),
  };
}

/**
 * Whether the line from a to b {x, y, z} is clear of the ground
 * (ground(x, z)); the last `skip` of it (near b, where the thing itself
 * stands on the ground) isn't checked.
 */
export function clearView(a, b, ground, steps = 24, skip = 0.12) {
  for (let i = 1; i < steps; i++) {
    const f = i / steps;
    if (f > 1 - skip) break;
    const x = a.x + (b.x - a.x) * f;
    const y = a.y + (b.y - a.y) * f;
    const z = a.z + (b.z - a.z) * f;
    if (ground(x, z) > y + 1) return false;
  }
  return true;
}

/**
 * How a find at target {x, y, z} of the given radius comes out in a photo
 * from cam: 'ok', or why not: 'out' (not in frame), 'far', 'small'
 * (zoom in or get closer) or 'hidden' (behind the ground).
 */
export function judgeShot(target, radius, cam, ground) {
  const p = project(target, cam, radius);
  if (!p || Math.abs(p.sx) > FRAME || Math.abs(p.sy) > FRAME) return 'out';
  if (p.distance > MAX_DISTANCE) return 'far';
  if (p.size < MIN_SIZE) return 'small';
  if (!clearView(cam, target, ground)) return 'hidden';
  return 'ok';
}

/**
 * The best of `targets` [{site, x, y, z, radius}] a photo from cam
 * logs: the one nearest the middle of those that come out 'ok', or null;
 * with `closest` the reason the nearest one in frame didn't (or null).
 */
export function bestShot(targets, cam, ground) {
  let best = null;
  let bestOff = Infinity;
  let closest = null;
  let closestD = Infinity;
  for (const tg of targets) {
    const why = judgeShot(tg, tg.radius, cam, ground);
    if (why === 'ok') {
      const p = project(tg, cam, tg.radius);
      const off = Math.hypot(p.sx, p.sy);
      if (off < bestOff) {
        best = tg;
        bestOff = off;
      }
    } else if (why !== 'out') {
      const d = Math.hypot(tg.x - cam.x, tg.y - cam.y, tg.z - cam.z);
      if (d < closestD) {
        closest = why;
        closestD = d;
      }
    }
  }
  return {best, why: best ? null : closest};
}
