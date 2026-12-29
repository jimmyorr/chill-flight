// --- THE TRAIL MAP ---
// Every way down the mountain you're on, small and seen from above, with the
// line you just took drawn over it: shown once a run is over (ski.js). Your
// earlier lines there stay on it, fainter, so there's a reason to turn off
// somewhere else next time.
// The measuring needs no page (npm run test:ski).
import {runAt, runLength} from './cable-logic.js';
import {wayRoundAt, wayRoundLength} from './round-logic.js';

const WAYS = {
  STEP: 60, // between the points each is drawn through (units)
  EVERY: 9, // between the points kept of your own line
};

/** All the ways down a cable car's line: [{kind, points ([x, z])}],
 *  the straight run first, then the one round the mountain and its branches. */
export function waysDown(line) {
  const along = (kind, length, at) => {
    const points = [];
    const n = Math.ceil(length / WAYS.STEP);
    for (let i = 0; i <= n; i++) {
      const {x, z} = at((i / n) * length);
      points.push([x, z]);
    }
    return {kind, points};
  };
  const ways = [along('straight', runLength(line), (d) => runAt(line, d, 0))];
  if (!line.round) return ways;
  ways.push(
    along('round', wayRoundLength(line), (d) => wayRoundAt(line, d, 0))
  );
  for (const {kind, x, z} of line.branches ?? []) {
    ways.push({kind, points: x.map((at, i) => [at, z[i]])});
  }
  return ways;
}

/** Adds (x, z) to `points`, your line so far, once you've gone a little. */
export function keepLine(points, x, z) {
  const last = points.at(-1);
  if (last && Math.hypot(x - last[0], z - last[1]) < WAYS.EVERY) return;
  points.push([x, z]);
}

/** The map as an SVG's insides, `wide` by `tall`: the way down is down the
 *  page. `mine` is your own line, and `before` the ones you took earlier. */
export function drawWays(line, ways, before, mine, wide, tall) {
  // (turned, not mirrored, so a turn to the right is one on the map)
  const turn = ([x, z]) => [
    x * -line.dz + z * line.dx,
    -(x * line.dx + z * line.dz),
  ];
  const all = ways.flatMap(({points}) => points.map(turn));
  const span = (k) => {
    const list = all.map((p) => p[k]);
    return [Math.min(...list), Math.max(...list)];
  };
  const [u0, u1] = span(0);
  const [v0, v1] = span(1);
  const edge = 12;
  const scale = Math.min(
    (wide - edge * 2) / (u1 - u0),
    (tall - edge * 2) / (v1 - v0)
  );
  const path = (points) =>
    points
      .map(turn)
      .map(([u, v]) => {
        const x = wide / 2 + (u - (u0 + u1) / 2) * scale;
        const y = tall / 2 + (v - (v0 + v1) / 2) * scale;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  const draw = (points, name) =>
    `<polyline class="${name}" points="${path(points)}"/>`;
  return [
    ...ways.map(({points}) => draw(points, 'way')),
    ...before.map((points) => draw(points, 'before')),
    draw(mine, 'mine'),
  ].join('');
}
