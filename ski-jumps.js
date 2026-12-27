// --- JUMPS ON THE SKI RUN: THE MATHS ---
// Snow heaped up into a few rounded jumps on the run, plus organic wind-swept
// snow drifts in the backcountry bowls and wild mountains, new ones in each
// day's world. ski-snow.js draws them in one mesh and adds them to the ground
// you ski on. No THREE.js here (npm run test:ski).
import {gladeTrees, runAt, runCoords, runLength} from './cable-logic.js';
import {
  onRound,
  roundTrees,
  wayRoundAt,
  wayRoundLength,
} from './round-logic.js';

export const JUMP = {
  LONG: 46, // units up to the lip
  DROP: 5, // and down again past it
  HALF: 14, // half as wide, the outer third of it sloping off
  HIGH: 9,
  FIRST: 420, // units down the run
  GAPS: [270, 380],
  LAST: 330, // before the bottom, at least
  ASIDE: [13, 27], // of the run's middle, their middles
};

/** The run's jumps and backcountry wind-lips: resort jumps `{down, off, high}`
 *  plus (when `height` is given) natural off-piste snow drifts
 *  `{natural: true, x, z, dx, dz, long, drop, half, high, r2}`. Always the
 *  same for the same `seed`. */
export function jumpsOn(line, seed, height = null) {
  // (others on each mountain)
  let a = (seed + Math.round(line.x1) * 7919) >>> 0 || 1;
  const random = () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return a / 4294967296;
  };
  for (let i = 0; i < 4; i++) random();
  const between = ([lo, hi]) => lo + (hi - lo) * random();
  const jumps = [];
  if (!line.wild) {
    let side = random() < 0.5 ? -1 : 1;
    let down = JUMP.FIRST + random() * 60;
    while (down < runLength(line) - JUMP.LAST) {
      jumps.push({
        down,
        off: side * between(JUMP.ASIDE),
        high: JUMP.HIGH * (0.8 + 0.35 * random()),
      });
      side = -side;
      down += between(JUMP.GAPS);
    }
  }
  if (!height) return jumps;

  // Deterministic organic backcountry snow drifts / wind-lip kickers
  const trees = [...gladeTrees(line), ...roundTrees(line)];
  const towers = line.rope
    .filter((at) => at.height)
    .map(({s}) => ({x: line.x0 + line.dx * s, z: line.z0 + line.dz * s}));
  const placed = jumps.map((j) => runAt(line, j.down, j.off));
  const rc = {};
  const tryDrift = (cx, cz, allowNearRun = false) => {
    const y = height(cx, cz);
    const floorY = Math.max(240, line.y0 + 140);
    if (y < floorY || y > line.y1 - 90) return false;
    const gx = (height(cx + 30, cz) - height(cx - 30, cz)) / 60;
    const gz = (height(cx, cz + 30) - height(cx, cz - 30)) / 60;
    const steep = Math.hypot(gx, gz);
    if (steep < 0.16 || steep > 1.15) return false;
    runCoords(line, cx, cz, rc);
    if (!allowNearRun && Math.abs(rc.off) < 76) return false;
    if (line.round && onRound(line, cx, cz, 62)) return false;
    if (Math.hypot(cx - line.x0, cz - line.z0) < 130) return false;
    if (Math.hypot(cx - line.x1, cz - line.z1) < 130) return false;
    for (const p of placed) {
      if (Math.hypot(cx - p.x, cz - p.z) < 145) return false;
    }
    for (const t of towers) {
      if (Math.hypot(cx - t.x, cz - t.z) < 50) return false;
    }
    for (const tr of trees) {
      if (Math.hypot(cx - tr.x, cz - tr.z) < 38) return false;
    }
    const long = between([50, 62]);
    const drop = between([12, 18]);
    const half = between([20, 26]);
    const high = between([6.5, 9.5]);
    const reach = long + half + 4;
    jumps.push({
      natural: true,
      x: cx,
      z: cz,
      dx: -gx / steep,
      dz: -gz / steep,
      long,
      drop,
      half,
      high,
      r2: reach * reach,
    });
    placed.push({x: cx, z: cz});
    return true;
  };

  // 1. Shortcut bowl between the green loop and the straight ridge
  const len = runLength(line);
  if (line.round) {
    const rLen = wayRoundLength(line);
    const aPt = {};
    const bPt = {};
    let bowl = 0;
    for (const u of [0.2, 0.32, 0.44, 0.56, 0.68, 0.76]) {
      if (bowl >= 4) break;
      wayRoundAt(line, rLen * u, 0, aPt);
      runAt(line, len * u, 0, bPt);
      for (const frac of [0.46, 0.3, 0.64, 0.18, 0.78]) {
        const cx = aPt.x + (bPt.x - aPt.x) * frac + between([-55, 55]);
        const cz = aPt.z + (bPt.z - aPt.z) * frac + between([-55, 55]);
        if (tryDrift(cx, cz)) {
          bowl++;
          break;
        }
      }
    }
  }

  // 2. Right backcountry flank beyond the cable towers
  const pt = {};
  let flank = 0;
  for (const down of [320, 560, 820, 1080, 1320]) {
    if (flank >= 2 || down > len - 220) break;
    for (const off of [-180, -260, -340, -135]) {
      runAt(line, down + between([-40, 40]), off + between([-30, 30]), pt);
      if (tryDrift(pt.x, pt.z)) {
        flank++;
        break;
      }
    }
  }

  // 3. On wild mountains (Frost Crown), add broad natural rollers along the ridge flank
  if (line.wild) {
    let wildCount = 0;
    for (const down of [360, 640, 920, 1200]) {
      if (wildCount >= 2 || down > len - 240) break;
      for (const off of [55, -55, 90, -90, 130, -130]) {
        runAt(line, down + between([-35, 35]), off + between([-15, 15]), pt);
        if (tryDrift(pt.x, pt.z, true)) {
          wildCount++;
          break;
        }
      }
    }
  }
  return jumps;
}

/** How high the snow of a jump is, `along` units past its lip (less than 0
 *  before it) and `aside` from its middle. */
export function jumpHeight(jump, along, aside) {
  const long = jump.long ?? JUMP.LONG;
  const drop = jump.drop ?? JUMP.DROP;
  const half = jump.half ?? JUMP.HALF;
  const across = Math.min(1, (half - Math.abs(aside)) / (half / 3));
  if (across <= 0 || along <= -long || along >= drop) return 0;
  const up = (along + long) / long;
  // Curving up to the lip, then rolling down cleanly past it
  const rise = along < 0 ? up * up * (1.35 - 0.35 * up) : 1 - along / drop;
  return jump.high * rise * across * across * (3 - 2 * across);
}

const _at = {};
/** How much higher than the land the run is at (x, z). */
export function jumpsAt(line, jumps, x, z) {
  let hasCoords = false;
  for (const jump of jumps) {
    if (jump.natural) {
      const rx = x - jump.x;
      const rz = z - jump.z;
      if (rx * rx + rz * rz > jump.r2) continue;
      const along = rx * jump.dx + rz * jump.dz;
      const aside = rx * jump.dz - rz * jump.dx;
      const h = jumpHeight(jump, along, aside);
      if (h > 0) return h;
    } else {
      if (!hasCoords) {
        runCoords(line, x, z, _at);
        hasCoords = true;
      }
      const along = _at.down - jump.down;
      if (along <= -JUMP.LONG || along >= JUMP.DROP) continue;
      const h = jumpHeight(jump, along, _at.off - jump.off);
      if (h > 0) return h;
    }
  }
  return 0;
}
