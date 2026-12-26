// --- THE FERRY: ITS COURSE ---
// A paddle steamer goes back and forth over the bay between the shore by
// Meadow Field and the lighthouse island. Pure functions, so
// scripts/test-ferry.js can run them in Node: where the two landings go in
// this world, the way round between them in water deep enough (never through
// land, bridges or the old rock arch), and the ship's timetable. It lies
// along the head of each landing, coming in one side and leaving the other,
// so it never has to go astern.
export const FERRY = {
  ISLAND: {x: 7500, z: 3000},
  // The mainland landing is somewhere along here, best nearest HOME
  HOME: 2450,
  HOME_Z0: 1800,
  HOME_Z1: 4200,
  BAY: 6800, // Out at sea, where looking for the shore starts
  // The water looked over, and the squares it's looked over in
  X0: 1900,
  X1: 8100,
  Z0: 1000,
  Z1: 5200,
  CELL: 86,
  DRAFT: 4.5, // The least water it needs under it
  // A landing's length, from the shore to its head
  LANDING: [70, 250],
  BERTH: 21, // The ship's middle, this far off that
  TURN: 190, // How wide it turns by the landings
  STEP: 20, // Between the points of the finished course
  SPEED: 42,
  STOP: 24, // Seconds at each landing
  SLOW: 330, // It eases off this far from one
  RADIUS: 85, // Half its length
};

const {CELL, STEP} = FERRY;

// How a landing at the shore (x, z), running out along (dx, dz), would lie,
// or null with no room for the ship to come and go
function landingAt(open, height, water, x, z, dx, dz) {
  let length = FERRY.LANDING[0];
  while (
    height(x + dx * (length + 5), z + dz * (length + 5)) >
    water - FERRY.DRAFT - 2
  ) {
    length += 10;
    if (length > FERRY.LANDING[1]) return null;
  }
  const out = length + FERRY.BERTH;
  const T = FERRY.TURN;
  for (let side = -T - 60; side <= T + 60; side += 50) {
    for (let along = 8; along <= T + 70; along += 50) {
      // (the corners by the shore are never sailed)
      if (Math.abs(side) > 60 && along < (Math.abs(side) - 60) * 0.45) continue;
      const px = x + dx * (out + along) - dz * side;
      const pz = z + dz * (out + along) + dx * side;
      if (!open(px, pz)) return null;
    }
  }
  return {x, z, dx, dz, length, berth: {x: x + dx * out, z: z + dz * out}};
}

// The cheapest way over the water from a to b ([x, z] points), or null
function seaWay(sea, a, b) {
  const {nx, nz, free} = sea;
  const cell = (p) => [
    Math.round((p[0] - FERRY.X0) / CELL),
    Math.round((p[1] - FERRY.Z0) / CELL),
  ];
  const [ai, aj] = cell(a);
  const [bi, bj] = cell(b);
  const start = aj * nx + ai;
  const goal = bj * nx + bi;
  const cost = new Float32Array(nx * nz).fill(Infinity);
  const from = new Int32Array(nx * nz).fill(-1);
  const done = new Uint8Array(nx * nz);
  cost[start] = 0;
  let queue = [start];
  const guess = (k) => Math.hypot((k % nx) - bi, Math.floor(k / nx) - bj);
  while (queue.length) {
    let best = 0;
    for (let q = 1; q < queue.length; q++) {
      const c = cost[queue[q]] + guess(queue[q]);
      if (c < cost[queue[best]] + guess(queue[best])) best = q;
    }
    const k = queue[best];
    queue[best] = queue[queue.length - 1];
    queue.pop();
    if (done[k]) continue;
    done[k] = 1;
    if (k === goal) break;
    const i = k % nx;
    const j = (k - i) / nx;
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        const u = i + di;
        const v = j + dj;
        if ((!di && !dj) || u < 0 || v < 0 || u >= nx || v >= nz) continue;
        const n = v * nx + u;
        if (done[n] || (!free[n] && n !== goal)) continue;
        const c = cost[k] + Math.hypot(di, dj);
        if (c >= cost[n]) continue;
        cost[n] = c;
        from[n] = k;
        queue.push(n);
      }
    }
  }
  if (from[goal] < 0) return null;
  const way = [];
  for (let k = goal; k !== start; k = from[k]) {
    const i = k % nx;
    way.push([FERRY.X0 + i * CELL, FERRY.Z0 + ((k - i) / nx) * CELL]);
  }
  way.push(a);
  way.reverse();
  way[way.length - 1] = b;
  // Straight wherever the water allows
  const out = [way[0]];
  for (let i = 0; i < way.length - 1;) {
    let j = way.length - 1;
    while (j > i + 1 && !sea.clear(way[i], way[j])) j--;
    out.push(way[j]);
    i = j;
  }
  return out;
}

// Points STEP or so apart along a run of corners
function spread(points, step) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(d / step));
    for (let k = 0; k < n; k++) {
      out.push([
        a[0] + ((b[0] - a[0]) * k) / n,
        a[1] + ((b[1] - a[1]) * k) / n,
      ]);
    }
  }
  return out;
}

/**
 * This world's ferry course, or null with none: {n, x, z (round, STEP
 * apart), stops [the point at each landing], landings [mainland, island]}.
 * height(x, z) is the land; avoid(x, z) says what else to keep out of.
 */
export function traceFerry(height, avoid, water) {
  const nx = Math.round((FERRY.X1 - FERRY.X0) / CELL) + 1;
  const nz = Math.round((FERRY.Z1 - FERRY.Z0) / CELL) + 1;
  const deep = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = FERRY.X0 + i * CELL;
      const z = FERRY.Z0 + j * CELL;
      if (height(x, z) < water - FERRY.DRAFT && !avoid(x, z)) {
        deep[j * nx + i] = 1;
      }
    }
  }
  const free = new Uint8Array(nx * nz);
  for (let j = 1; j < nz - 1; j++) {
    for (let i = 1; i < nx - 1; i++) {
      let all = 1;
      for (let v = -1; v <= 1; v++) {
        for (let u = -1; u <= 1; u++) all &= deep[(j + v) * nx + i + u];
      }
      free[j * nx + i] = all;
    }
  }
  const at = (grid, x, z) => {
    const i = Math.round((x - FERRY.X0) / CELL);
    const j = Math.round((z - FERRY.Z0) / CELL);
    return i >= 0 && j >= 0 && i < nx && j < nz && grid[j * nx + i] === 1;
  };
  const open = (x, z) => at(deep, x, z);
  const sea = {
    nx,
    nz,
    free,
    clear(a, b) {
      const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 35);
      for (let k = 1; k < n; k++) {
        const x = a[0] + ((b[0] - a[0]) * k) / n;
        const z = a[1] + ((b[1] - a[1]) * k) / n;
        if (!at(free, x, z)) return false;
      }
      return true;
    },
  };

  // The shore on the way in from the sea, and a landing out from it
  const shore = (x, z, dx, dz, far) => {
    for (let d = 0; d < far; d += 35) {
      if (height(x + dx * d, z + dz * d) <= water + 0.5) continue;
      for (let b = d - 35; b <= d; b += 2.5) {
        if (height(x + dx * b, z + dz * b) > water + 0.5) {
          return [x + dx * b, z + dz * b];
        }
      }
    }
    return null;
  };
  const homes = [];
  for (let z = FERRY.HOME_Z0; z <= FERRY.HOME_Z1; z += 75) {
    const p = shore(FERRY.BAY, z, -1, 0, FERRY.BAY - FERRY.X0);
    if (!p || avoid(...p)) continue;
    // Square to the shore as it lies there, or straight out
    for (const turn of [0, 0.4, -0.4]) {
      const l = landingAt(
        open,
        height,
        water,
        ...p,
        Math.cos(turn),
        Math.sin(turn)
      );
      if (l) {
        l.cost = Math.abs(z - FERRY.HOME) + l.length + Math.abs(turn) * 200;
        homes.push(l);
      }
    }
  }
  homes.sort((a, b) => a.cost - b.cost);
  const isles = [];
  const {ISLAND} = FERRY;
  for (let k = -8; k <= 8; k++) {
    const a = Math.PI + k * 0.16;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const p = shore(ISLAND.x + c * 620, ISLAND.z + s * 620, -c, -s, 500);
    const l = p && !avoid(...p) && landingAt(open, height, water, ...p, c, s);
    if (l) {
      l.cost = Math.abs(k) * 40 + l.length;
      isles.push(l);
    }
  }
  isles.sort((a, b) => a.cost - b.cost);

  // Off a landing's berth to the right (side 1) or the left, a quarter turn
  const T = FERRY.TURN;
  const bend = (l, side) => {
    const out = [];
    for (let k = 0; k <= 8; k++) {
      const a = (k / 8) * (Math.PI / 2);
      const s = side * T * Math.sin(a);
      const d = T * (1 - Math.cos(a));
      out.push([
        l.berth.x + l.dx * d - l.dz * s,
        l.berth.z + l.dz * d + l.dx * s,
      ]);
    }
    return out;
  };
  for (const home of homes.slice(0, 8)) {
    for (const isle of isles.slice(0, 4)) {
      const legs = [];
      for (const [a, b] of [
        [home, isle],
        [isle, home],
      ]) {
        const off = bend(a, 1);
        const on = bend(b, -1).reverse();
        const way = seaWay(sea, off[off.length - 1], on[0]);
        if (!way) break;
        legs.push([...off.slice(0, -1), ...way, ...on.slice(1)]);
      }
      if (legs.length < 2) continue;
      return finish(legs, [home, isle]);
    }
  }
  return null;
}

// Rounds the corners off the two legs, and spaces the points evenly
function finish(legs, landings) {
  let points = [...spread(legs[0], STEP), ...spread(legs[1], STEP)];
  const n0 = points.length;
  // (less and less near a landing, where it has to lie alongside)
  const hold = points.map(([x, z]) => {
    const [a, b] = landings.map((l) =>
      Math.hypot(x - l.berth.x, z - l.berth.z)
    );
    return 0.5 * Math.min(1, Math.min(a, b) / 260);
  });
  for (let pass = 0; pass < 60; pass++) {
    const last = points;
    points = last.map((p, i) => {
      const a = last[(i + n0 - 1) % n0];
      const b = last[(i + 1) % n0];
      return [
        p[0] + ((a[0] + b[0]) / 2 - p[0]) * hold[i],
        p[1] + ((a[1] + b[1]) / 2 - p[1]) * hold[i],
      ];
    });
  }
  const along = [0];
  for (let i = 0; i < n0; i++) {
    const a = points[i];
    const b = points[(i + 1) % n0];
    along.push(along[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = along[n0];
  const n = Math.round(total / STEP);
  const x = new Float32Array(n);
  const z = new Float32Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = (i / n) * total;
    while (along[j + 1] < s) j++;
    const t = (s - along[j]) / (along[j + 1] - along[j] || 1);
    const a = points[j];
    const b = points[(j + 1) % n0];
    x[i] = a[0] + (b[0] - a[0]) * t;
    z[i] = a[1] + (b[1] - a[1]) * t;
  }
  const step = total / n;
  const nearest = (p) => {
    let best = 0;
    let least = Infinity;
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(x[i] - p.x, z[i] - p.z);
      if (d < least) {
        least = d;
        best = i;
      }
    }
    return best;
  };
  return {
    n,
    x,
    z,
    step,
    total,
    landings,
    stops: landings.map((l) => nearest(l.berth)),
  };
}

/** Where the course is at `s` units round it: {x, z, yaw} into `out`. */
export function ferryAt(course, s, out = {}) {
  const {n, x, z, step} = course;
  const f = (((s / step) % n) + n) % n;
  const i = Math.floor(f) % n;
  const t = f - Math.floor(f);
  // (Through four points, so it turns without a jolt)
  const at = (v, k) => v[(i + k + n) % n];
  const spline = (v, d) => {
    const [a, b, c, e] = [at(v, -1), at(v, 0), at(v, 1), at(v, 2)];
    const p = 2 * a - 5 * b + 4 * c - e;
    const q = 3 * b - a - 3 * c + e;
    return d
      ? c - a + 2 * t * p + 3 * t * t * q
      : b + 0.5 * t * (c - a + t * p + t * t * q);
  };
  out.x = spline(x, false);
  out.z = spline(z, false);
  out.yaw = Math.atan2(spline(x, true), spline(z, true));
  return out;
}

/** How far (x, z) is from the course or a landing, up to `reach`. */
export function ferryNear(course, x, z, reach) {
  let least = reach;
  for (const l of course.landings) {
    const along = (x - l.x) * l.dx + (z - l.z) * l.dz;
    const t = Math.max(-20, Math.min(l.length, along));
    least = Math.min(least, Math.hypot(x - l.x - l.dx * t, z - l.z - l.dz * t));
  }
  for (let i = 0; i < course.n; i += 2) {
    const dx = Math.abs(course.x[i] - x);
    if (dx >= least) continue;
    least = Math.min(least, Math.hypot(dx, course.z[i] - z));
  }
  return least;
}

/** A ferry `s` units round its course, under way. */
export const makeFerry = (s = 0) => ({s, speed: FERRY.SPEED, wait: 0});

/** Moves it on. Returns 'arrive' or 'leave' as it does, else null. */
export function stepFerry(ferry, course, delta) {
  const {total, stops, step} = course;
  if (ferry.wait > 0) {
    ferry.wait -= delta;
    ferry.speed = 0;
    if (ferry.wait > 0) return null;
    ferry.wait = 0;
    ferry.speed = 3;
    return 'leave';
  }
  let to = Infinity;
  let from = Infinity;
  for (const i of stops) {
    const d = (((i * step - ferry.s) % total) + total) % total;
    // (just off one, the next one is what's ahead)
    if (d > 0.01) to = Math.min(to, d);
    from = Math.min(from, d > 0.01 ? total - d : 0);
  }
  const near = Math.min(1, Math.min(to, from) / FERRY.SLOW);
  // (Picks up and slows down evenly)
  ferry.speed = Math.sqrt(9 + (FERRY.SPEED ** 2 - 9) * near);
  const move = ferry.speed * delta;
  // (within a hair of it is there: any nearer and it's taken for passed)
  if (move + 0.02 >= to) {
    ferry.s = (ferry.s + to) % total;
    ferry.wait = FERRY.STOP;
    ferry.speed = 0;
    return 'arrive';
  }
  ferry.s = (ferry.s + move) % total;
  return null;
}
