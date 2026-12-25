// --- VIEWPOINTS ---
// Where to sit and watch the fireworks or the lantern festival from
// (watch.js): on dry, level ground a little way off, looking over the place
// rather than up at it, with nothing of the land in between. No THREE.js
// here, so it's easy to test (npm run test:lanterns).

export const VIEW_SPOT = {
  // How far off (units), and the best
  NEAR: 380,
  FAR: 1050,
  BEST: 520,
  STEP: 70,
  WAYS: 30,
  EYE: 7, // over the ground
  // How high over the place is best, and its lowest thing to see (units
  // over it)
  OVER: 45,
  LOWEST: 28,
  ROOM: 12, // to stand the bench on
  APART: 0.8, // radians round the place, between two spots
};

/**
 * The best spots to watch a place {x, y, z} from: up to `count` of {x, y, z,
 * score}, best first, none near another. height(x, z) gives the ground,
 * avoid(x, z) whether something's in the way of a bench there.
 */
export function viewSpots(place, height, avoid, water, count = 8) {
  const {NEAR, FAR, BEST, STEP, WAYS, EYE, OVER, LOWEST, ROOM, APART} =
    VIEW_SPOT;
  const found = [];
  for (let k = 0; k < WAYS; k++) {
    const a = (k / WAYS) * Math.PI * 2;
    for (let d = NEAR; d <= FAR; d += STEP) {
      const x = place.x + Math.cos(a) * d;
      const z = place.z + Math.sin(a) * d;
      const y = height(x, z);
      if (y < water + 3) continue;
      let uneven = 0;
      for (let i = 0; i < 6; i++) {
        const b = (i / 6) * Math.PI * 2;
        const h = height(x + Math.cos(b) * ROOM, z + Math.sin(b) * ROOM);
        uneven = Math.max(uneven, Math.abs(h - y), h < water + 2 ? 99 : 0);
      }
      if (uneven > 7) continue;
      // Clear all the way to just over the place, the more so the better
      const eye = y + EYE;
      let clear = Infinity;
      for (let s = 25; s < d; s += 30) {
        const t = s / d;
        const h = height(
          place.x + (x - place.x) * (1 - t),
          place.z + (z - place.z) * (1 - t)
        );
        clear = Math.min(clear, eye + (place.y + LOWEST - eye) * t - h);
      }
      if (clear < 1 || avoid(x, z)) continue;
      const over = y - place.y;
      const score =
        -Math.abs(d - BEST) / 160 -
        Math.abs(over - OVER) / (over < OVER ? 45 : 90) -
        uneven / 5 +
        Math.min(1, clear / 12);
      found.push({x, y, z, a, score});
    }
  }
  found.sort((p, q) => q.score - p.score);
  const spots = [];
  for (const spot of found) {
    const apart = spots.every((other) => {
      const turn = Math.abs(spot.a - other.a);
      return Math.min(turn, Math.PI * 2 - turn) > APART;
    });
    if (apart) spots.push(spot);
    if (spots.length === count) break;
  }
  return spots;
}
