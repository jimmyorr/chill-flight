// --- THE AIRSHIP'S TOUR ---
// The maths of the airship (airship.js draws it): a slow round of the
// sights, high enough over whatever land lies ahead, and where on it the
// ship is by the world clock, so everyone sees it in the same place. No
// THREE.js here, so it's easy to test (npm run test:airship).
import {PEAK} from './peak-logic.js';

export const AIRSHIP = {
  SPEED: 46, // units/s
  RIDE: 2.2, // times that while you're aboard
  STEP: 150, // between the course's points
  // Its middle over the highest ground within LOOK along the way and WIDE
  // to either side, and at least this high
  OVER: 330,
  LOOK: 2100,
  WIDE: 260,
  LEAST: 430,
};

/** The sights it goes round, in order: [x, z], each passed close by rather
 *  than over the top. falls and canyon are where those are ({x, z}). */
export function tourStops(falls, canyon) {
  return [
    [7100, 1900], // the lighthouse, and the ferry
    [4300, -900],
    [falls.x + 700, falls.z - 500],
    [2300, -7200], // the coast railway
    [-1800, -11200],
    [PEAK.X + 3500, PEAK.Z + 600], // the great peak, by the lodge
    [PEAK.X + 2300, PEAK.Z + 3700],
    [-8800, -1500],
    [-8300, 4300], // the volcano
    [-5400, 7900],
    [-900, 7700],
    [canyon.x - 900, canyon.z - 700],
    [canyon.x + 2100, canyon.z - 1900],
    [5400, 6600], // Lagoon Bay
    [8900, 4700],
  ];
}

/** The way round, as seen from above: {n, x, z, step, total}. */
export function layTour(stops) {
  const count = stops.length;
  const fine = [];
  for (let i = 0; i < count; i++) {
    const [a, b, c, d] = [-1, 0, 1, 2].map(
      (k) => stops[(i + k + count) % count]
    );
    for (let j = 0; j < 40; j++) {
      const t = j / 40;
      fine.push(
        [0, 1].map(
          (k) =>
            b[k] +
            0.5 *
              t *
              (c[k] -
                a[k] +
                t * (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) +
                t * t * (3 * b[k] - a[k] - 3 * c[k] + d[k]))
        )
      );
    }
  }
  // Rounder still at the stops
  let points = fine;
  for (let pass = 0; pass < 420; pass++) {
    points = points.map((p, i) => {
      const a = points[(i + points.length - 1) % points.length];
      const b = points[(i + 1) % points.length];
      return [(p[0] * 2 + a[0] + b[0]) / 4, (p[1] * 2 + a[1] + b[1]) / 4];
    });
  }
  const along = [0];
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    along.push(along[i] + Math.hypot(q[0] - p[0], q[1] - p[1]));
  });
  const total = along[points.length];
  const n = Math.round(total / AIRSHIP.STEP);
  const x = new Float32Array(n);
  const z = new Float32Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = (i / n) * total;
    while (along[j + 1] < s) j++;
    const t = (s - along[j]) / (along[j + 1] - along[j]);
    const p = points[j];
    const q = points[(j + 1) % points.length];
    x[i] = p[0] + (q[0] - p[0]) * t;
    z[i] = p[1] + (q[1] - p[1]) * t;
  }
  return {n, x, z, step: total / n, total};
}

/** Works out how high it flies all the way round, a little at a time as it
 *  looks up many heights: a generator that yields after each, and returns
 *  the tour with y added. height(x, z) gives the land or water. */
export function* climbTour(tour, height) {
  const {n, x, z, step} = tour;
  const ground = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i + 1) % n;
    const b = (i + n - 1) % n;
    const d = Math.hypot(x[a] - x[b], z[a] - z[b]) || 1;
    const nx = -(z[a] - z[b]) / d;
    const nz = (x[a] - x[b]) / d;
    let most = -Infinity;
    for (const side of [-1, 0, 1]) {
      const w = side * AIRSHIP.WIDE;
      most = Math.max(most, height(x[i] + nx * w, z[i] + nz * w));
      yield;
    }
    ground[i] = most;
  }
  const reach = Math.round(AIRSHIP.LOOK / step);
  let y = Float32Array.from(ground, (_, i) => {
    let most = -Infinity;
    for (let k = -reach; k <= reach; k++) {
      most = Math.max(most, ground[(i + k + n) % n]);
    }
    return Math.max(AIRSHIP.LEAST, most + AIRSHIP.OVER);
  });
  // Climbing and sinking gently (over less than it looked ahead)
  const half = Math.floor(reach * 0.55);
  for (let pass = 0; pass < 2; pass++) {
    const was = y;
    y = Float32Array.from(was, (_, i) => {
      let sum = 0;
      for (let k = -half; k <= half; k++) sum += was[(i + k + n) % n];
      return sum / (half * 2 + 1);
    });
  }
  return {...tour, y};
}

/** Where it is `s` units round: {x, y, z, yaw, climb (radians)}. */
export function tourAt(tour, s, out = {}) {
  const {n, x, y, z, step} = tour;
  const f = (((s / step) % n) + n) % n;
  const i = Math.floor(f) % n;
  const t = f - Math.floor(f);
  const spline = (v, slope) => {
    const [a, b, c, d] = [-1, 0, 1, 2].map((k) => v[(i + k + n) % n]);
    const p = 2 * a - 5 * b + 4 * c - d;
    const q = 3 * b - a - 3 * c + d;
    return slope
      ? 0.5 * (c - a + 2 * t * p + 3 * t * t * q)
      : b + 0.5 * t * (c - a + t * p + t * t * q);
  };
  const dx = spline(x, true);
  const dz = spline(z, true);
  out.x = spline(x, false);
  out.y = spline(y, false);
  out.z = spline(z, false);
  out.yaw = Math.atan2(dx, dz);
  out.climb = Math.atan2(spline(y, true), Math.hypot(dx, dz));
  return out;
}

/** How far round it is at a time on the world clock (ms). */
export const tourClock = (tour, ms) =>
  ((ms / 1000) * AIRSHIP.SPEED) % tour.total;
