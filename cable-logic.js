// --- THE CABLE CAR'S LINE ---
// The maths of the cable car (cable-car.js draws it): how it gets up the
// great peaks (peak-logic.js) in this world, and where each cabin is. No
// THREE.js here, so it's easy to test (npm run test:cable).
//
// The lodge is always on the mountain's shoulder. A ropeway runs dead
// straight as seen from above, so the search is for the best way down from
// there: to a valley station on level, dry ground clear of roads. Then
// towers: as few as will hold the rope clear of the ground.
import {peakShoulder} from './peak-logic.js';

export const CABLE = {
  // The way down from the lodge, in a straight line (units)
  SHORTEST: 1700,
  LONGEST: 3600,
  RISE: 900, // at least
  STEP: 40, // between the points a tower can stand
  TOWERS: [24, 34, 46, 60, 76, 95], // heights they come in
  SPAN: 760, // the longest
  SAG: 5e-5, // of a span's length squared
  HANG: 19, // from the rope to a cabin's floor
  CLEAR: 13, // the floor over the ground, midway between the two ropes
  WHEEL: 9, // the radius the rope turns round at each end
  // Of the rope over the ground at the two stations
  VALLEY_ROPE: 25,
  LODGE_ROPE: 25,
  SPEED: 17, // units/s
  APART: 165, // between cabins, about
};

/**
 * Finds the line up a mountain. height(x, z) gives the ground, avoid(x, z, r) whether a
 * station or tower can't stand within r of there. Returns {x0, z0, y0, x1,
 * z1, y1 (the ground at the valley station and at the lodge), dx, dz (the
 * way up, unit), length, yaw, rope: [{s, y, height}] (the ends and the
 * towers, y of the rope), total (once round), cabins, glade ({from, to} down
 * the run, or null)}, or null.
 */
export function traceCable(peak, height, avoid, water) {
  const line = lineDown(peak, height, avoid, water);
  if (!line) return null;
  const way = finish(line);
  way.glade = gladeOn(way, height);
  return way;
}

// How uneven the ground is round a spot: the most it differs from there
function uneven(height, x, z, r) {
  const h = height(x, z);
  let most = 0;
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    most = Math.max(
      most,
      Math.abs(height(x + Math.cos(a) * r, z + Math.sin(a) * r) - h)
    );
  }
  return most;
}

// Whether you'd come to a stop on the ski run beside it: is it uphill, or as
// good as level, for long?
function climbs({x0, z0, x1, z1, length}, height) {
  const line = {x0, z0, length, dx: (x1 - x0) / length, dz: (z1 - z0) / length};
  const at = {};
  const LONG = 120;
  let slow = 0;
  for (let down = 200; down < runLength(line) - LONG; down += 40) {
    runAt(line, down, 0, at);
    const y = height(at.x, at.z);
    runAt(line, down + LONG, 0, at);
    const drop = (y - height(at.x, at.z)) / LONG;
    if (drop < 0.05) return true;
    if (drop < 0.16) slow++;
  }
  return slow > 4;
}

function lineDown(peak, height, avoid, water) {
  const lodge = peakShoulder(peak);
  const {SIZE} = peak;
  const ways = [];
  for (let k = -9; k <= 9; k++) {
    const c = Math.cos(peak.FACING + k * 0.04);
    const s = Math.sin(peak.FACING + k * 0.04);
    for (let d = CABLE.SHORTEST * SIZE; d <= CABLE.LONGEST * SIZE; d += 190) {
      const x = lodge.x + c * d;
      const z = lodge.z + s * d;
      const y = height(x, z);
      const rise = lodge.y - y;
      if (y < water + 6 || rise < CABLE.RISE * SIZE) continue;
      ways.push({
        x0: x,
        z0: z,
        y0: y,
        x1: lodge.x,
        z1: lodge.z,
        y1: lodge.y,
        length: d,
        score: Math.min(rise, 1450 * SIZE) - d * 0.12 - Math.abs(k) * 12,
      });
    }
  }
  ways.sort((a, b) => b.score - a.score);
  // (on rougher ground if there's nowhere better, and with a climb in the ski
  // run)
  let spare = null;
  for (const [roughest, room] of [
    [18, 110],
    [45, 60],
  ]) {
    let tries = 0;
    for (const way of ways) {
      if (avoid(way.x0, way.z0, room)) continue;
      if (uneven(height, way.x0, way.z0, 45) > roughest) continue;
      if (++tries > 16) break;
      const rope = placeTowers(way, height, avoid);
      if (!rope) continue;
      if (!climbs(way, height)) return {...way, rope};
      spare ??= {...way, rope};
    }
  }
  return spare;
}

const sagOf = (span) => CABLE.SAG * span * span;

// The cheapest towers from the valley to the lodge: each leg's rope has to
// clear the ground, and fewer and shorter towers are better
function placeTowers(way, height, avoid) {
  const n = Math.round(way.length / CABLE.STEP);
  const step = way.length / n;
  const dx = (way.x1 - way.x0) / way.length;
  const dz = (way.z1 - way.z0) / way.length;
  const ground = [];
  for (let i = 0; i <= n; i++) {
    ground.push(height(way.x0 + dx * step * i, way.z0 + dz * step * i));
  }
  const nodes = [
    [{i: 0, y: way.y0 + CABLE.VALLEY_ROPE, height: 0, cost: 0, from: null}],
  ];
  for (let i = 1; i < n; i++) {
    const here = [];
    const x = way.x0 + dx * step * i;
    const z = way.z0 + dz * step * i;
    const far = Math.min(i, n - i) * step;
    if (far > 100 && !avoid(x, z, 50)) {
      for (const h of CABLE.TOWERS) {
        here.push({i, y: ground[i] + h, height: h, cost: Infinity, from: null});
      }
    }
    nodes.push(here);
  }
  nodes.push([
    {
      i: n,
      y: way.y1 + CABLE.LODGE_ROPE,
      height: 0,
      cost: Infinity,
      from: null,
    },
  ]);
  const most = Math.floor(CABLE.SPAN / step);
  const under = CABLE.HANG + CABLE.CLEAR;
  const clears = (a, b) => {
    const span = b.i - a.i;
    const sag = sagOf(span * step);
    for (let k = 1; k < span; k++) {
      const t = k / span;
      const y = a.y + (b.y - a.y) * t - 4 * sag * t * (1 - t);
      // (the platforms are lower than the cabins' floors)
      const near = Math.min(a.i + k, n - a.i - k) * step;
      if (y < ground[a.i + k] + Math.min(under, 16 + near * 0.12)) return false;
    }
    return true;
  };
  for (let i = 1; i <= n; i++) {
    for (const b of nodes[i]) {
      for (let j = Math.max(0, i - most); j < i; j++) {
        const span = (i - j) * step;
        if (span < 120) continue;
        for (const a of nodes[j]) {
          if (a.cost === Infinity) continue;
          let cost =
            a.cost + 1 + b.height * 0.02 + Math.max(0, span - 420) * 0.002;
          // Better if the rope presses down on the tower between than if it
          // pulls up on it
          if (a.from) {
            const before = (a.y - a.from.y) / (a.i - a.from.i);
            const after = (b.y - a.y) / (b.i - a.i);
            const lift = (after - before) / step;
            if (lift > 0.45) continue;
            cost += Math.max(0, lift) * 6;
          }
          if (cost >= b.cost || !clears(a, b)) continue;
          b.cost = cost;
          b.from = a;
        }
      }
    }
  }
  const end = nodes[n][0];
  if (end.cost === Infinity) return null;
  const rope = [];
  for (let p = end; p; p = p.from) {
    rope.unshift({s: p.i * step, y: p.y, height: p.height});
  }
  return rope;
}

function finish(way) {
  const dx = (way.x1 - way.x0) / way.length;
  const dz = (way.z1 - way.z0) / way.length;
  const total = 2 * way.length + 2 * Math.PI * CABLE.WHEEL;
  return {
    ...way,
    dx,
    dz,
    yaw: Math.atan2(dx, dz),
    total,
    cabins: Math.round(total / CABLE.APART),
  };
}

/** The rope's height `s` units up the line from the valley. */
export function ropeAt(line, s) {
  const {rope} = line;
  let i = 1;
  while (i < rope.length - 1 && rope[i].s < s) i++;
  const a = rope[i - 1];
  const b = rope[i];
  const t = Math.max(0, Math.min(1, (s - a.s) / (b.s - a.s)));
  return a.y + (b.y - a.y) * t - 4 * sagOf(b.s - a.s) * t * (1 - t);
}

/** Where the grip of a cabin is, `d` units round the loop (up on the right,
 *  down on the left), into `out`: {x, y, z, yaw, s}. */
export function cabinAt(line, d, out = {}) {
  const {length, total, dx, dz} = line;
  const r = CABLE.WHEEL;
  const turn = Math.PI * r;
  d = ((d % total) + total) % total;
  let s;
  let side;
  let yaw = line.yaw;
  if (d < length) {
    s = d;
    side = r;
  } else if (d < length + turn) {
    const a = (d - length) / r;
    s = length + Math.sin(a) * r;
    side = Math.cos(a) * r;
    yaw += a;
  } else if (d < 2 * length + turn) {
    s = 2 * length + turn - d;
    side = -r;
    yaw += Math.PI;
  } else {
    const a = (d - 2 * length - turn) / r;
    s = -Math.sin(a) * r;
    side = -Math.cos(a) * r;
    yaw += Math.PI + a;
  }
  out.x = line.x0 + dx * s - dz * side;
  out.z = line.z0 + dz * s + dx * side;
  out.y = ropeAt(line, s);
  out.s = s;
  out.yaw = yaw;
  return out;
}

// --- THE SKI RUN ---
// Down the ridge beside the ropes, from the lodge's terrace to the valley
// station, with a slalom course down one side of it
export const RUN = {
  TOP: 85, // along the line from the lodge to where it starts
  END: 40, // and from the valley station to where it ends
  WIDTH: 46, // half of it, kept clear
  // The gates: the first, how far apart, how far they swing to either side,
  // and how far the course is from the run's middle
  GATE0: 130,
  GATES: 95,
  SWING: 13,
  COURSE: 24,
};
/** How far across from the line the run's middle is, `s` up it. */
export const runSide = (s) => 96 + Math.sin(s / 290) * 22;

/** Where a skier is who has come `down` units from the top, `off` across
 *  from the run's middle: {x, z, end (0 at either end, 1 between)}. */
export function runAt(line, down, off, out = {}) {
  const s = line.length - RUN.TOP - down;
  // (off the terrace, and in to the station)
  const side = runSide(s) - 40 * Math.max(0, 1 - down / 200) + off;
  out.x = line.x0 + line.dx * s - line.dz * side;
  out.z = line.z0 + line.dz * s + line.dx * side;
  out.end = Math.min(1, down / 25, Math.max(0, (s - RUN.END) / 25));
  return out;
}
export const runLength = (line) => line.length - RUN.TOP - RUN.END;

// The run's lamps: the first, how far apart, to one side and then the other,
// and how far from its middle
const LAMPS = {FIRST: 50, APART: 84, OUT: RUN.WIDTH + 5};
/** Where they stand: [{x, z, down}]. */
export function runLamps(line) {
  const lamps = [];
  if (line.wild) return lamps;
  for (
    let down = LAMPS.FIRST;
    down < runLength(line) - 20;
    down += LAMPS.APART
  ) {
    const side = lamps.length % 2 ? 1 : -1;
    const {x, z} = runAt(line, down, side * LAMPS.OUT);
    lamps.push({x, z, down});
  }
  return lamps;
}

/** How far down the run (x, z) is, and how far to the left of its middle:
 *  {down, off}. */
export function runCoords(line, x, z, out = {}) {
  const px = x - line.x0;
  const pz = z - line.z0;
  const s = px * line.dx + pz * line.dz;
  out.down = line.length - RUN.TOP - s;
  out.off =
    pz * line.dx -
    px * line.dz -
    runSide(s) +
    40 * Math.max(0, 1 - out.down / 200);
  return out;
}

// --- THE GLADE ---
// A wood to the left of the run, part of the way down, with a winding way
// through it for skiers
export const GLADE = {
  // As long as it can be between these (units), where the hill doesn't fall
  // away sideways by more than so much from the run to its far edge
  LONG: [420, 780],
  FALL: 125,
  FIRST: 480, // units down the run, at the soonest
  LAST: 300, // and before the bottom
  IN: 56, // from the run's middle, its near edge and its far one
  OUT: 134,
  LANE: 10, // half the width of the way through
  APART: 21, // the trees
};
/** Where the way through the glade is, `down` units from the top: how far to
 *  the left of the run's middle. */
export const gladeLane = (down) => 90 + Math.sin(down / 74) * 12;

// Where down the run it goes: {from, to}, or null
function gladeOn(line, height) {
  const p = {};
  const at = (down, off) => {
    runAt(line, down, off, p);
    return height(p.x, p.z);
  };
  const STEP = 30;
  let best = null;
  let from = null;
  for (let down = GLADE.FIRST; ; down += STEP) {
    const fits =
      down <= runLength(line) - GLADE.LAST &&
      Math.abs(at(down, 20) - at(down, GLADE.OUT)) < GLADE.FALL;
    if (fits) {
      from ??= down;
      const to = Math.min(down, from + GLADE.LONG[1]);
      if (to - from > (best ? best.to - best.from : 0)) best = {from, to};
    } else {
      from = null;
    }
    if (down > runLength(line)) break;
  }
  return best && best.to - best.from >= GLADE.LONG[0] ? best : null;
}

// On a wild mountain, clumps of trees stand on the run itself, clear of its
// middle: from the top and the bottom, how far apart, and across the run
const CLUMPS = {FROM: 170, TO: 170, APART: 19, IN: 24, OUT: 62};
function addClumps(line, roll, trees) {
  const {FROM, TO, APART, IN, OUT} = CLUMPS;
  const {from, to} = line.glade ?? {from: 0, to: 0};
  for (let i = 0; FROM + i * APART < runLength(line) - TO; i++) {
    for (let j = 0; IN + j * APART < OUT; j++) {
      for (const side of [-1, 1]) {
        const k = side * (j + 40);
        const down = FROM + (i + roll(i, k, 1) * 0.7) * APART;
        const off = side * (IN + (j + roll(i, k, 2) * 0.6) * APART);
        // Here and there, a few together, more towards the edges and lower down
        const low = down / runLength(line);
        const wood =
          Math.sin(down / 47 + side * 2) * Math.sin(down / 113 + side) * 0.6;
        if (roll(i, k, 3) > wood + low * 0.4 + j * 0.14) continue;
        // (not across the way into the glade, nor out of it)
        if (side > 0 && down > from - 90 && down < to + 170) continue;
        const {x, z} = runAt(line, down, off);
        const size = 0.7 + roll(i, k, 4) * 0.75;
        trees.push({x, z, size, roll: roll(i, k, 5)});
      }
    }
  }
}

const glades = new WeakMap();
/** The trees of the glade, and any on the run: [{x, z, size, roll (0 to
 *  1)}]. */
export function gladeTrees(line) {
  let trees = glades.get(line);
  if (trees) return trees;
  trees = [];
  const roll = (i, j, k) => {
    const v = Math.sin(i * 12.9898 + j * 78.233 + k * 37.719) * 43758.5453;
    return v - Math.floor(v);
  };
  const {IN, OUT, LANE, APART} = GLADE;
  const {from, to} = line.glade ?? {from: 0, to: 0};
  for (let i = 0; from + i * APART < to; i++) {
    for (let j = 0; IN + j * APART < OUT; j++) {
      const down = from + (i + (j % 2) / 2 + roll(i, j, 1) * 0.6) * APART;
      const off = IN + (j + roll(i, j, 2) * 0.6) * APART;
      // (thinner at both ends)
      const end = Math.min(down - from, to - down) / 120;
      if (roll(i, j, 3) > 0.6 + end) continue;
      const lane = off - gladeLane(down);
      if (Math.abs(lane) < LANE + 3) continue;
      // (open to the run where the way comes in, and where it goes out)
      if (lane < 0 && (down - from < 130 || to - down < 110)) continue;
      const {x, z} = runAt(line, down, off);
      trees.push({x, z, size: 0.75 + roll(i, j, 4) * 0.6, roll: roll(i, j, 5)});
    }
  }
  if (line.wild) addClumps(line, roll, trees);
  glades.set(line, trees);
  return trees;
}

/** How far (x, z) is from the line, up to `reach`: less by the stations and
 *  the ski run, which are wider than the ropes. */
export function cableNear(line, x, z, reach) {
  const px = x - line.x0;
  const pz = z - line.z0;
  const along = px * line.dx + pz * line.dz;
  const across = pz * line.dx - px * line.dz;
  const s = Math.max(-20, Math.min(line.length + 20, along));
  // (the glade's own trees leave a way through, so nothing else grows there)
  const down = line.length - RUN.TOP - along;
  const glade =
    line.glade && down > line.glade.from - 40 && down < line.glade.to + 40
      ? Math.max(
          0,
          Math.abs(across - runSide(along) - (GLADE.IN + GLADE.OUT) / 2) -
            (GLADE.OUT - GLADE.IN) / 2
        )
      : Infinity;
  return Math.max(
    0,
    Math.min(
      reach,
      Math.hypot(along - s, across),
      Math.hypot(along - s, across - runSide(s)) - RUN.WIDTH,
      glade,
      Math.hypot(px, pz) - 30,
      Math.hypot(x - line.x1, z - line.z1) - 60
    )
  );
}
