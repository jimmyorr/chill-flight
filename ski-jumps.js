// --- JUMPS ON THE SKI RUN: THE MATHS ---
// Snow heaped up into a few rounded jumps on the run, new ones in each day's
// world, first to one side and then the other, so there's always a way past.
// ski-snow.js draws them and adds them to the ground you ski on. No THREE.js here
// (npm run test:ski).
import {runCoords, runLength} from './cable-logic.js';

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

/** The run's jumps: [{down (of the lip), off, high}], always the same for the
 *  same `seed`. */
export function jumpsOn(line, seed) {
  if (line.wild) return [];
  // (others on each mountain)
  let a = (seed + Math.round(line.x1) * 7919) >>> 0 || 1;
  const random = () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return a / 4294967296;
  };
  for (let i = 0; i < 4; i++) random();
  const between = ([lo, hi]) => lo + (hi - lo) * random();
  const jumps = [];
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
  return jumps;
}

/** How high the snow of a jump is, `along` units past its lip (less than 0
 *  before it) and `aside` from its middle. */
export function jumpHeight(jump, along, aside) {
  const {LONG, DROP, HALF} = JUMP;
  const across = Math.min(1, (HALF - Math.abs(aside)) / (HALF / 3));
  if (across <= 0 || along <= -LONG || along >= DROP) return 0;
  const up = (along + LONG) / LONG;
  // Curving up to the lip, then straight down
  const rise = along < 0 ? up * up * (1.35 - 0.35 * up) : 1 - along / DROP;
  return jump.high * rise * across * across * (3 - 2 * across);
}

const _at = {};
/** How much higher than the land the run is at (x, z). */
export function jumpsAt(line, jumps, x, z) {
  runCoords(line, x, z, _at);
  for (const jump of jumps) {
    const along = _at.down - jump.down;
    if (along <= -JUMP.LONG || along >= JUMP.DROP) continue;
    return jumpHeight(jump, along, _at.off - jump.off);
  }
  return 0;
}
