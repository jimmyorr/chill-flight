// --- THE COAST RAILWAY: ITS ROUTE ---
// One line up the main continent's east coast, from beside Meadow Field to
// the snow by Spruce Field, found afresh in each world. Every ROW of z it
// may move a little east or west; the way that stays nearest the shore, on
// level ground and out of deep water is the line, bending gently. Its bed
// then climbs at most GRADE, so it crosses inlets on viaducts, cuts through
// rises and tunnels under what's higher. It never crosses a highway.
export const RAIL = {
  Z0: 1700, // The south end, beside Meadow Field
  Z1: -16400, // and the north one, near Spruce Field
  X_START: 1700,
  X0: -4500,
  X1: 6000,
  ROW: 200,
  GRID: 100, // Between the heights looked up across each row
  FINE: 4, // Places to be in each of those
  STEP: 25, // Between the points of the finished line
  GRADE: 0.022,
  OVER_WATER: 13,
  TUNNEL: 26, // Ground this far over the bed is tunnelled under
  CORE: 50, // Half-width of the level strip: as wide as the terrain grid
  // The line runs from station to station: each stands in the first stretch
  // of open ground this many points long from its end
  STATION_ROOM: 17,
  STATION_AT: 9, // points from the end of the track
  SPAN: 2, // Points from pier to pier of a viaduct
  PIER: 5.5, // How thick those are
  HALF: 8.2, // Half as wide as the viaducts are
};

export function traceRail(height, highwayX, water) {
  const {Z0, Z1, X0, X1, ROW, GRID, FINE, STEP} = RAIL;
  const rows = Math.round((Z0 - Z1) / ROW) + 1;
  const wide = Math.round((X1 - X0) / GRID) + 1;
  const nx = (wide - 1) * FINE + 1;
  const DX = GRID / FINE;
  const H = new Float32Array(rows * wide);
  for (let k = 0; k < rows; k++) {
    for (let i = 0; i < wide; i++) {
      H[k * wide + i] = height(X0 + i * GRID, Z0 - k * ROW);
    }
  }
  const cost = new Float32Array(rows * nx);
  for (let k = 0; k < rows; k++) {
    let shore = null;
    let wet = 0;
    for (let i = 5; i < wide; i++) {
      if (H[k * wide + i] > water) {
        shore = X0 + i * GRID;
        wet = 0;
      } else if (shore !== null && ++wet >= 14) break;
    }
    const z = Z0 - k * ROW;
    const hw = highwayX(z);
    const start = Math.max(0, 1 - k / 8);
    for (let j = 0; j < nx; j++) {
      const x = X0 + j * DX;
      const i = Math.min(wide - 2, Math.floor(j / FINE));
      const t = j / FINE - i;
      const h = H[k * wide + i] * (1 - t) + H[k * wide + i + 1] * t;
      let c = 0;
      if (h < water) c += 1.8 + Math.min(1.5, (water - h) / 20);
      else if (h > water + 35) c += (h - water - 35) / 45;
      c += shore === null ? 1 : (Math.abs(x - shore + 120) / 900) * (1 - start);
      c += (start * Math.abs(x - RAIL.X_START)) / 500;
      if (x < hw + 300) c += 20;
      cost[k * nx + j] = c;
    }
  }
  // The cheapest way north, by place and slope (steps of DX each ROW)
  const S = 6;
  const slopes = 2 * S + 1;
  let prev = new Float32Array(nx * slopes).fill(1e9);
  for (let j = 0; j < nx; j++) prev[j * slopes + S] = cost[j];
  const from = [];
  for (let k = 1; k < rows; k++) {
    const cur = new Float32Array(nx * slopes).fill(1e9);
    const came = new Int8Array(nx * slopes);
    for (let j = 0; j < nx; j++) {
      for (let s = 0; s < slopes; s++) {
        const pj = j - (s - S);
        if (pj < 0 || pj >= nx) continue;
        const at = j * slopes + s;
        for (let d = -1; d <= 1; d++) {
          const ps = s + d;
          if (ps < 0 || ps >= slopes) continue;
          const v = prev[pj * slopes + ps] + (d ? 0.12 : 0);
          if (v < cur[at]) {
            cur[at] = v;
            came[at] = ps;
          }
        }
        cur[at] += cost[k * nx + j] + Math.abs(s - S) * 0.02;
      }
    }
    prev = cur;
    from.push(came);
  }
  let best = 0;
  for (let q = 1; q < prev.length; q++) if (prev[q] < prev[best]) best = q;
  let j = Math.floor(best / slopes);
  let s = best % slopes;
  let xs = [];
  for (let k = rows - 1; k >= 0; k--) {
    xs[k] = X0 + j * DX;
    if (k > 0) {
      const ps = from[k - 1][j * slopes + s];
      j -= s - S;
      s = ps;
    }
  }
  for (let p = 0; p < 3; p++) {
    xs = xs.map(
      (v, k) =>
        (xs[Math.max(0, k - 1)] + 2 * v + xs[Math.min(rows - 1, k + 1)]) / 4
    );
  }
  // A cubic B-spline through them: no kinks for the carriages to take
  const curve = (f) => {
    const k = Math.min(rows - 2, Math.max(0, Math.floor(f)));
    const t = f - k;
    const p = (i) => xs[Math.max(0, Math.min(rows - 1, i))];
    return (
      ((1 - t) ** 3 * p(k - 1) +
        (3 * t ** 3 - 6 * t * t + 4) * p(k) +
        (-3 * t ** 3 + 3 * t * t + 3 * t + 1) * p(k + 1) +
        t ** 3 * p(k + 2)) /
      6
    );
  };
  const pts = [{x: curve(0), z: Z0}];
  let px = pts[0].x;
  let pz = Z0;
  let run = 0;
  for (let q = 1; q <= (rows - 1) * 200; q++) {
    const x = curve(q / 200);
    const z = Z0 - (q / 200) * ROW;
    run += Math.hypot(x - px, z - pz);
    px = x;
    pz = z;
    if (run >= pts.length * STEP) pts.push({x, z});
  }

  // --- The bed's height
  const n = pts.length;
  const ground = pts.map((p) => height(p.x, p.z));
  const low = water + RAIL.OVER_WATER;
  const around = (arr, i, r, fn = (v) => v) => {
    let sum = 0;
    let c = 0;
    for (let q = Math.max(0, i - r); q <= Math.min(n - 1, i + r); q++) {
      sum += fn(arr[q]);
      c++;
    }
    return sum / c;
  };
  const target = ground.map((_, i) =>
    Math.min(
      water + 75,
      Math.max(low, around(ground, i, 6, (v) => Math.max(water, v)) + 3)
    )
  );
  const limited = (sign) => {
    const a = target.slice();
    const rise = RAIL.GRADE * STEP * sign;
    const pick = sign > 0 ? Math.max : Math.min;
    for (let i = 1; i < n; i++) a[i] = pick(a[i], a[i - 1] - rise);
    for (let i = n - 2; i >= 0; i--) a[i] = pick(a[i], a[i + 1] - rise);
    return a;
  };
  const above = limited(1);
  const below = limited(-1);
  let y = above.map((v, i) => Math.max(low, v * 0.35 + below[i] * 0.65));
  for (let p = 0; p < 12; p++) y = y.map((_, i) => around(y, i, 3));

  const kinds = ground.map((g, i) =>
    g - y[i] > RAIL.TUNNEL ? 'tunnel' : g < y[i] - 12 ? 'bridge' : 'land'
  );
  // No scraps: a gap or a stretch too short to bother with joins the rest
  const absorb = (kind, into, points) => {
    for (let i = 0; i < n;) {
      let e = i;
      while (e + 1 < n && kinds[e + 1] === kinds[i]) e++;
      if (kinds[i] === kind && e - i + 1 < points && i > 0 && e < n - 1) {
        for (let q = i; q <= e; q++) kinds[q] = into;
      }
      i = e + 1;
    }
  };
  absorb('tunnel', 'land', 7);
  for (let i = 0; i < n;) {
    // Dry land too low or short between two bridges is bridged as well
    let e = i;
    while (e + 1 < n && kinds[e + 1] === kinds[i]) e++;
    if (
      kinds[i] === 'land' &&
      e - i < 7 &&
      kinds[i - 1] === 'bridge' &&
      kinds[e + 1] === 'bridge' &&
      Math.max(...ground.slice(i, e + 1).map((g, q) => g - y[i + q])) < 4
    ) {
      for (let q = i; q <= e; q++) kinds[q] = 'bridge';
    }
    i = e + 1;
  }
  absorb('bridge', 'land', 3);

  // Station to station: the track stops a little past each
  const open = (i) =>
    kinds.slice(i, i + RAIL.STATION_ROOM).every((k) => k === 'land');
  let i0 = 0;
  while (i0 < n / 3 && !open(i0)) i0++;
  let i1 = n - RAIL.STATION_ROOM;
  while (i1 > (n * 2) / 3 && !open(i1)) i1--;
  if (!open(i0) || !open(i1)) return null;
  const cut = (arr) => arr.slice(i0, i1 + RAIL.STATION_ROOM);
  return finishRail(cut(pts), cut(y), cut(ground), cut(kinds));
}

function finishRail(pts, y, ground, kinds) {
  const {STEP} = RAIL;
  const n = pts.length;
  const z0 = pts[0].z;
  const z1 = pts[n - 1].z;
  // Which point is level with each z (it always heads north)
  const byZ = new Int32Array(Math.ceil((z0 - z1) / STEP) + 2);
  for (let b = 0, i = 0; b < byZ.length; b++) {
    while (i < n - 1 && pts[i + 1].z > z0 - b * STEP) i++;
    byZ[b] = i;
  }
  return {
    n,
    z0,
    z1,
    x: Float64Array.from(pts, (p) => p.x),
    z: Float64Array.from(pts, (p) => p.z),
    y: Float64Array.from(y),
    ground: Float64Array.from(ground),
    kinds,
    byZ,
    length: (n - 1) * STEP,
  };
}

const _near = {dist: 0, y: 0, kind: 'land', f: 0};
/** The line's nearest point to (x, z) within `reach`, or null. */
export function railNear(line, x, z, reach) {
  const {STEP} = RAIL;
  if (z > line.z0 + reach || z < line.z1 - reach) return null;
  const b = Math.max(
    0,
    Math.min(line.byZ.length - 1, Math.round((line.z0 - z) / STEP))
  );
  const mid = line.byZ[b];
  // (that point may be a step or two along, and the line runs aslant)
  if (Math.abs(x - line.x[mid]) > reach * 1.6 + 2 * STEP) return null;
  const span = Math.ceil(reach / STEP) + 1;
  let best = Infinity;
  for (
    let i = Math.max(0, mid - span);
    i <= Math.min(line.n - 2, mid + span);
    i++
  ) {
    const ax = line.x[i];
    const az = line.z[i];
    const dx = line.x[i + 1] - ax;
    const dz = line.z[i + 1] - az;
    const t = Math.max(
      0,
      Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))
    );
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) {
      best = d;
      _near.dist = d;
      _near.f = i + t;
      _near.y = line.y[i] + (line.y[i + 1] - line.y[i]) * t;
      _near.kind = line.kinds[Math.round(i + t)];
    }
  }
  return best < reach ? _near : null;
}

/** The ground at (x, z), `n` before, cut or filled for the line. */
export function carveRail(line, n, x, z) {
  const p = railNear(line, x, z, 150);
  if (!p) return n;
  // The hill is cut back a little way over each mouth, which has a body of
  // stone there (train.js), so its slope doesn't spill over the track
  if (p.kind === 'tunnel') {
    const i = Math.round(p.f);
    if (line.kinds[i - 2] === 'tunnel' && line.kinds[i + 2] === 'tunnel') {
      return n;
    }
  }
  const bed = p.kind === 'bridge' ? Math.min(n, p.y - 8) : p.y - 2.2;
  const wall = Math.max(24, Math.min(120, Math.abs(n - bed) * 1.2));
  const t = Math.max(0, Math.min(1, (p.dist - RAIL.CORE) / wall));
  return n + (bed - n) * (1 - t * t * (3 - 2 * t));
}

/**
 * The line `f` points along: where (x, y, z) and which way it runs there
 * (tx, tz a unit vector, ty its climb), eased between the points so nothing
 * turns with a jerk.
 */
export function railAt(line, f, out = {}) {
  const last = line.n - 1;
  const i = Math.max(0, Math.min(last - 1, Math.floor(f)));
  const t = f - i;
  const slope = (a) => {
    const at = (k) => a[Math.max(0, Math.min(last, k))];
    const d0 = at(i + 1) - at(i - 1);
    const d1 = at(i + 2) - at(i);
    return (d0 + (d1 - d0) * t) / 2 / RAIL.STEP;
  };
  out.x = line.x[i] + (line.x[i + 1] - line.x[i]) * t;
  out.y = line.y[i] + (line.y[i + 1] - line.y[i]) * t;
  out.z = line.z[i] + (line.z[i + 1] - line.z[i]) * t;
  const tx = slope(line.x);
  const tz = slope(line.z);
  const h = Math.hypot(tx, tz);
  out.tx = tx / h;
  out.tz = tz / h;
  out.ty = slope(line.y) / h;
  return out;
}

/** Where the line crosses z (or the nearest it comes): {x, kind there}. */
export function railXAt(line, z) {
  const b = Math.round((line.z0 - z) / RAIL.STEP);
  let i = line.byZ[Math.max(0, Math.min(line.byZ.length - 1, b))];
  while (i > 0 && line.z[i] < z) i--;
  while (i < line.n - 2 && line.z[i + 1] > z) i++;
  const t = Math.max(
    0,
    Math.min(1, (line.z[i] - z) / (line.z[i] - line.z[i + 1]))
  );
  return {
    x: line.x[i] + (line.x[i + 1] - line.x[i]) * t,
    kind: line.kinds[i],
  };
}

/**
 * The viaducts' arches, pier to pier: {f0, f1 (points along the line),
 * rise (how high the arch is)}, each viaduct from solid ground to solid
 * ground.
 */
export function viaductSpans(line) {
  const spans = [];
  for (let i = 0; i < line.n;) {
    let e = i;
    while (e + 1 < line.n && line.kinds[e + 1] === line.kinds[i]) e++;
    if (line.kinds[i] === 'bridge') {
      const from = Math.max(0, i - 1);
      const to = Math.min(line.n - 1, e + 1);
      const count = Math.max(1, Math.round((to - from) / RAIL.SPAN));
      const w = (to - from) / count;
      for (let k = 0; k < count; k++) {
        const f0 = from + k * w;
        const mid = Math.round(f0 + w / 2);
        const room = line.y[mid] - 3.6 - Math.max(40, line.ground[mid]);
        const rise = Math.min(20, Math.max(5, room * 0.9));
        spans.push({f0, f1: f0 + w, rise});
      }
    }
    i = e + 1;
  }
  return spans;
}

/** How far under the rails a span's arch is, u from -1 to 1 across it. */
export function archUnder(rise, u) {
  return -4.4 - rise * (1 - Math.sqrt(Math.max(0, 1 - u * u)));
}

// --- THE TRAIN'S TIMETABLE ---
export const TRAIN = {
  SPEED: 62, // units/s: 114 km/h, a bit over 5 minutes from end to end
  EASE: 5, // and how fast it gets to that, or stops (units/s each second)
  STOP: 26, // Seconds it stands at each station
};

/**
 * A train `length` long on the line: `m` its middle (units along), going
 * `dir` (1 north), with the engine at the `facing` end.
 */
export function makeTrain(line, length, m, dir = 1) {
  const south = RAIL.STATION_AT * RAIL.STEP;
  const north = line.length - south;
  return {
    length,
    south,
    north,
    m: Math.max(south, Math.min(north, m)),
    dir,
    facing: dir,
    speed: 0,
    wait: 0,
  };
}

/**
 * Moves it on by `delta` seconds: along to the next station, easing in,
 * and back again. Engines turn round only while nobody sees (`unseen`);
 * otherwise it goes back the way it stands, pushing. Returns 'leave' as it
 * sets off, 'arrive' as it stops, or null.
 */
export function stepTrain(t, delta, unseen) {
  if (t.wait > 0) {
    t.wait -= delta;
    if (t.wait > 0) return null;
    t.wait = 0;
    if (unseen) t.facing = t.dir;
    return 'leave';
  }
  const end = t.dir > 0 ? t.north : t.south;
  const left = Math.max(0, (end - t.m) * t.dir);
  // As fast as still lets it stop there
  const braking = Math.sqrt(2 * TRAIN.EASE * left) + 0.6;
  t.speed = Math.min(TRAIN.SPEED, braking, t.speed + TRAIN.EASE * delta);
  const step = Math.min(left, t.speed * delta);
  t.m += step * t.dir;
  if (left - step > 0.05) return null;
  t.m = end;
  t.speed = 0;
  t.dir = -t.dir;
  t.wait = TRAIN.STOP;
  return 'arrive';
}
