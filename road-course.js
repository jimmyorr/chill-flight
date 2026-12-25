// --- A HIGHWAY'S COURSE OVER THE LAND ---
// The inland highways wind along curves laid out from noise. This bends one
// off its curve, by up to SWAY to either side, to go round hills and lakes,
// and plans its deck along its whole length: on the ground where it can be,
// over water on bridges, never steeper than GRADE. The land under it is
// then cut, or banked up a little (FILL), to meet it.
export const COURSE = {
  Z0: 23000, // Where it starts and ends (the desert, the northern snow)
  Z1: -16000,
  EASE: 3000, // It leaves and joins its curve over this far
  ROW: 200,
  STEP: 50, // Between the deck's heights
  SWAY: 1500,
  DX: 75, // Between the places it may be across each row
  GRADE: 0.055,
  OVER_WATER: 60,
  FILL: 20, // Banked up to the deck where it's no higher over the ground
};

/**
 * centre(z, d): x of the highway at z, `d` off its curve; height(x, z): the
 * land; limit(z): [least, most] d there; avoid(x, z): more to pay there.
 * Returns {d, y, fill}: how far off the curve at each ROW and, at each STEP,
 * the deck's height and whether the ground is banked up to it.
 */
export function traceCourse({centre, height, limit, avoid, water}) {
  const {Z0, Z1, EASE, ROW, STEP, SWAY, DX, GRADE} = COURSE;
  const rows = Math.round((Z0 - Z1) / ROW) + 1;
  const wide = 2 * Math.round(SWAY / DX) + 1;
  const mid = (wide - 1) / 2;
  const H = new Float32Array(rows * wide);
  const cost = new Float32Array(rows * wide);
  for (let k = 0; k < rows; k++) {
    const z = Z0 - k * ROW;
    const ease = Math.min(1, Math.min(k, rows - 1 - k) / (EASE / ROW));
    const [least, most] = limit(z);
    for (let j = 0; j < wide; j++) {
      const d = (j - mid) * DX;
      const x = centre(z, d);
      const h = height(x, z);
      H[k * wide + j] = h;
      let c = Math.abs(d) / 4000 + avoid(x, z);
      if (h < water) c += 1.4;
      else if (h > water + 45) c += (h - water - 45) / 45;
      if (d > most * ease + 1 || d < least * ease - 1) c += 1000;
      cost[k * wide + j] = c;
    }
  }
  // The cheapest way, by place and slope
  const S = 5;
  const slopes = 2 * S + 1;
  let prev = new Float32Array(wide * slopes).fill(1e9);
  prev[mid * slopes + S] = 0;
  const from = [];
  for (let k = 1; k < rows; k++) {
    const cur = new Float32Array(wide * slopes).fill(1e9);
    const came = new Int8Array(wide * slopes);
    for (let j = 0; j < wide; j++) {
      for (let s = 0; s < slopes; s++) {
        const pj = j - (s - S);
        if (pj < 0 || pj >= wide) continue;
        const at = j * slopes + s;
        for (let e = -1; e <= 1; e++) {
          const ps = s + e;
          if (ps < 0 || ps >= slopes) continue;
          const v = prev[pj * slopes + ps] + (e ? 0.2 : 0);
          if (v < cur[at]) {
            cur[at] = v;
            came[at] = ps;
          }
        }
        // (the climb from there, over land)
        const climb =
          Math.abs(
            Math.max(water, H[k * wide + j]) -
              Math.max(water, H[(k - 1) * wide + pj])
          ) / ROW;
        cur[at] += cost[k * wide + j] + climb * 2 + Math.abs(s - S) * 0.03;
      }
    }
    prev = cur;
    from.push(came);
  }
  let j = mid;
  let s = S;
  let d = [];
  for (let k = rows - 1; k >= 0; k--) {
    d[k] = (j - mid) * DX;
    if (k > 0) {
      const ps = from[k - 1][j * slopes + s];
      j -= s - S;
      s = ps;
    }
  }
  for (let p = 0; p < 6; p++) {
    d = d.map((v, k) =>
      k === 0 || k === rows - 1 ? 0 : (d[k - 1] + 2 * v + d[k + 1]) / 4
    );
  }
  d = Float64Array.from(d);

  // The deck
  const n = Math.round((Z0 - Z1) / STEP) + 1;
  const ground = [];
  for (let i = 0; i < n; i++) {
    const z = Z0 - i * STEP;
    ground.push(height(centre(z, courseD({d}, z)), z));
  }
  const around = (a, i, r, fn = (v) => v) => {
    let sum = 0;
    let count = 0;
    for (let q = Math.max(0, i - r); q <= Math.min(n - 1, i + r); q++) {
      sum += fn(a[q]);
      count++;
    }
    return sum / count;
  };
  // Raised (sign 1) or lowered till it's nowhere steeper than GRADE
  const limited = (a, sign) => {
    const out = a.slice();
    const rise = GRADE * STEP * sign;
    const pick = sign > 0 ? Math.max : Math.min;
    for (let i = 1; i < n; i++) out[i] = pick(out[i], out[i - 1] - rise);
    for (let i = n - 2; i >= 0; i--) out[i] = pick(out[i], out[i + 1] - rise);
    return out;
  };
  const wet = (i) => ground[i] < water;
  const target = ground.map((g, i) =>
    wet(i) ? water + 5 : around(ground, i, 4, (v) => Math.max(water, v)) + 3
  );
  const floor = limited(
    ground.map((g, i) => (wet(i) ? water + COURSE.OVER_WATER : water + 5)),
    1
  );
  const above = limited(target, 1);
  const below = limited(target, -1);
  let y = above.map((v, i) => Math.max(floor[i], v * 0.3 + below[i] * 0.7));
  for (let p = 0; p < 4; p++) y = y.map((_, i) => around(y, i, 3));
  const fill = ground.map((g, i) =>
    !wet(i) && y[i] - g < COURSE.FILL ? 1 : 0
  );
  return {
    d,
    y: Float64Array.from(y),
    fill: Float64Array.from(fill, (_, i) => around(fill, i, 1)),
  };
}

/** How far off its curve the highway is at z. */
export function courseD({d}, z) {
  const f = (COURSE.Z0 - z) / COURSE.ROW;
  if (f <= 0 || f >= d.length - 1) return 0;
  const k = Math.floor(f);
  const t = f - k;
  const p = (i) => d[Math.max(0, Math.min(d.length - 1, i))];
  return (
    ((1 - t) ** 3 * p(k - 1) +
      (3 * t ** 3 - 6 * t * t + 4) * p(k) +
      (-3 * t ** 3 + 3 * t * t + 3 * t + 1) * p(k + 1) +
      t ** 3 * p(k + 2)) /
    6
  );
}

/** `key` ('y' or 'fill') at z, or null past its ends. */
export function courseAt(course, key, z) {
  const f = (COURSE.Z0 - z) / COURSE.STEP;
  const a = course[key];
  if (f < 0 || f > a.length - 1) return null;
  const k = Math.min(a.length - 2, Math.floor(f));
  return a[k] + (a[k + 1] - a[k]) * (f - k);
}
