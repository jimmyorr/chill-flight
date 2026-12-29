// --- THE TRAIL MAP ---
// Every way down the mountain you're on, small and seen from above, with the
// one you just took drawn over it: shown once a run is over (ski.js). The ways
// you've skied that day are solid, the others wait as dots, so there's a
// reason to turn off somewhere else next time.
// The counting needs no page (npm run test:ski).
import {RUN, runAt, runCoords, runLength} from './cable-logic.js';
import {wayRoundAt, wayRoundLength, whichRun} from './round-logic.js';
import {whichBranch} from './branch-logic.js';

const WAYS = {
  STEP: 60, // between the points each is drawn through (units)
  NEAR: 26, // still on one, this far past its edge
  SHARE: 0.75, // of its length, to have skied it
  EVERY: 9, // between the points kept of your own line
};

/** All the ways down a cable car's line: [{kind, length, points ([x, z])}],
 *  the straight run first, then the one round the mountain and its branches. */
export function waysDown(line) {
  const along = (kind, length, at) => {
    const points = [];
    const n = Math.ceil(length / WAYS.STEP);
    for (let i = 0; i <= n; i++) {
      const {x, z} = at((i / n) * length);
      points.push([x, z]);
    }
    return {kind, length, points};
  };
  const ways = [along('straight', runLength(line), (d) => runAt(line, d, 0))];
  if (!line.round) return ways;
  ways.push(
    along('round', wayRoundLength(line), (d) => wayRoundAt(line, d, 0))
  );
  for (const {kind, length, x, z} of line.branches ?? []) {
    ways.push({kind, length, points: x.map((at, i) => [at, z[i]])});
  }
  return ways;
}

/** One go down the mountain: your line so far, and how much of each way. */
export const newOuting = () => ({points: [], gone: {}, kind: '', down: 0});

const _run = {};
const _branch = {};
/** Counts the way from where you last were to (x, z). */
export function countWay(outing, line, x, z) {
  const last = outing.points.at(-1);
  if (last && Math.hypot(x - last[0], z - last[1]) < WAYS.EVERY) return;
  outing.points.push([x, z]);
  let kind = 'straight';
  let at = _run;
  let wide = RUN.WIDTH;
  if (line.round) {
    if (whichRun(line, x, z, _run).round) kind = 'round';
    const branch = whichBranch(line, x, z, Math.abs(_run.off), _branch);
    if (branch) {
      ({kind, width: wide} = branch);
      at = _branch;
    }
  } else {
    runCoords(line, x, z, _run);
  }
  if (Math.abs(at.off) > wide + WAYS.NEAR) kind = '';
  // (how far down it that brought you, whichever way round you turned)
  const more = at.down - outing.down;
  if (kind && kind === outing.kind && more > 0) {
    outing.gone[kind] = (outing.gone[kind] ?? 0) + more;
  }
  outing.kind = kind;
  outing.down = at.down;
}

/** The kinds of way you've skied enough of to say so. */
export const skied = (outing, ways) =>
  ways
    .filter(({kind, length}) => outing.gone[kind] > length * WAYS.SHARE)
    .map(({kind}) => kind);

/** The map as an SVG's insides, `wide` by `tall`: the way down is down the
 *  page. `done` has the kinds you've skied, `mine` your own line. */
export function drawWays(line, ways, done, mine, wide, tall) {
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
  const has = (way) => done.includes(way.kind);
  return [
    ...ways.filter((w) => !has(w)).map((w) => draw(w.points, 'way')),
    ...ways.filter(has).map((w) => draw(w.points, 'way done')),
    mine.length > 1 ? draw(mine, 'mine') : '',
  ].join('');
}

// The ways skied on each of this day's mountains: {seed, 0: [kinds], 1: ...}
const KEY = 'chill_flight_ski_ways';
function kept(seed) {
  try {
    const ways = JSON.parse(localStorage.getItem(KEY));
    if (ways?.seed === seed) return ways;
  } catch {
    // (nothing kept, or storage unavailable)
  }
  return {seed};
}
/** The kinds skied today on mountain `which`, with those of `now` added. */
export function keepWays(seed, which, now) {
  const all = kept(seed);
  const done = [...new Set([...(all[which] ?? []), ...now])];
  try {
    localStorage.setItem(KEY, JSON.stringify({...all, [which]: done}));
  } catch {
    // (storage unavailable)
  }
  return done;
}
