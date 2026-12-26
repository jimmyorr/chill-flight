/**
 * Finds surfaces that would flicker: triangles of different colors lying in
 * (nearly) one plane, facing the same way, one over the other. For the tests
 * of models seen from close by.
 */
const APART = 0.005; // units: closer than this, either may win
const LEAST = 0.004; // square units shared, to count

function clip(poly, [ax, ay], [bx, by]) {
  const side = ([x, y]) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
  const out = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const [s, t] = [side(p), side(q)];
    if (s >= 0) out.push(p);
    if (s >= 0 !== t >= 0) {
      const k = s / (s - t);
      out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]);
    }
  });
  return out;
}

// Whether something faces eye on its way to `to`
function hidden(triangles, eye, to) {
  const way = to.map((v, k) => v - eye[k]);
  return triangles.some(({p, unit, drop, poly}) => {
    const down = way.reduce((sum, v, k) => sum + v * unit[k], 0);
    if (down > -1e-6) return false;
    const t =
      p[0].reduce((sum, v, k) => sum + (v - eye[k]) * unit[k], 0) / down;
    if (t < 1e-4 || t > 0.9995) return false;
    const [a, b] = [0, 1, 2].filter((k) => k !== drop);
    const x = eye[a] + way[a] * t;
    const y = eye[b] + way[b] * t;
    return poly.every(([ax, ay], i) => {
      const [bx, by] = poly[(i + 1) % 3];
      return (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0;
    });
  });
}

const area = (poly) =>
  poly.reduce((sum, [x, y], i) => {
    const [x2, y2] = poly[(i + 1) % poly.length];
    return sum + (x * y2 - x2 * y) / 2;
  }, 0);

// A geometry's triangles that some eye is in front of
function facing(geometry, eyes, apart) {
  const {position, color} = geometry.index
    ? geometry.toNonIndexed().attributes
    : geometry.attributes;
  const triangles = [];
  const end = Math.min(position.count, geometry.drawRange.count);
  for (let i = 0; i < end; i += 3) {
    const p = [0, 1, 2].map((k) => [
      position.getX(i + k),
      position.getY(i + k),
      position.getZ(i + k),
    ]);
    const u = p[1].map((v, k) => v - p[0][k]);
    const v = p[2].map((w, k) => w - p[0][k]);
    const n = [
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    ];
    const size = Math.hypot(...n);
    if (size < 1e-6) continue;
    const unit = n.map((k) => k / size);
    if (
      !eyes.some(
        ({x, y, z}) =>
          [x, y, z].reduce((sum, e, k) => sum + (e - p[0][k]) * unit[k], 0) > 0
      )
    ) {
      continue;
    }
    // (glass has no colors of its own)
    const c = color
      ? [color.getX(i), color.getY(i), color.getZ(i)]
      : [-1, -1, -1];
    const flat = unit.map(Math.abs);
    const drop = flat.indexOf(Math.max(...flat));
    const [a, b] = [0, 1, 2].filter((k) => k !== drop);
    let poly = p.map((q) => [q[a], q[b]]);
    if (area(poly) < 0) poly = poly.reverse();
    triangles.push({
      ...{p, unit, c, drop, poly, scale: 1 / flat[drop]},
      lo: [0, 1, 2].map((k) => Math.min(...p.map((q) => q[k])) - apart),
      hi: [0, 1, 2].map((k) => Math.max(...p.map((q) => q[k])) + apart),
    });
  }
  return triangles;
}

/** [{at: [x, y, z], area, unit (the way it faces), colors}] for each such pair
 *  in geometries drawn together, each with colors, the largest first. eyes: [{x, y, z}]
 *  to look from; what none of them can see doesn't count. */
export function flickers(geometries, eyes, apart = APART) {
  const triangles = geometries.flatMap((g) => facing(g, eyes, apart));
  const found = [];
  triangles.sort((s, t) => s.lo[0] - t.lo[0]);
  triangles.forEach((s, i) => {
    for (let j = i + 1; j < triangles.length; j++) {
      const t = triangles[j];
      if (t.lo[0] > s.hi[0]) break;
      if (t.lo[1] > s.hi[1] || s.lo[1] > t.hi[1]) continue;
      if (t.lo[2] > s.hi[2] || s.lo[2] > t.hi[2]) continue;
      if (s.unit.reduce((sum, v, k) => sum + v * t.unit[k], 0) < 0.9995)
        continue;
      const off = s.unit.reduce(
        (sum, v, k) => sum + v * (t.p[0][k] - s.p[0][k]),
        0
      );
      if (Math.abs(off) > apart) continue;
      if (Math.max(...s.c.map((v, k) => Math.abs(v - t.c[k]))) < 0.02) continue;
      let shared = s.poly;
      for (let k = 0; k < 3 && shared.length; k++) {
        shared = clip(shared, t.poly[k], t.poly[(k + 1) % 3]);
      }
      if (shared.length < 3) continue;
      const over = area(shared) * s.scale;
      if (over < LEAST) continue;
      const [a, b] = [0, 1, 2].filter((k) => k !== s.drop);
      const mid = [0, 1].map(
        (k) => shared.reduce((sum, q) => sum + q[k], 0) / shared.length
      );
      const inSpace = ([u, v]) => {
        const q = [0, 0, 0];
        [q[a], q[b]] = [u, v];
        q[s.drop] =
          s.p[0][s.drop] -
          ((u - s.p[0][a]) * s.unit[a] + (v - s.p[0][b]) * s.unit[b]) /
            s.unit[s.drop];
        return q;
      };
      // (its middle, and near each corner)
      const spots = [
        mid,
        ...shared.map((q) => q.map((v, k) => mid[k] + (v - mid[k]) * 0.9)),
      ];
      const seen = eyes.some(({x, y, z}) =>
        spots.some((q) => !hidden(triangles, [x, y, z], inSpace(q)))
      );
      if (!seen) continue;
      const at = inSpace(mid);
      found.push({at, area: over, unit: s.unit, colors: [s.c, t.c]});
    }
  });
  return found.sort((s, t) => t.area - s.area);
}
