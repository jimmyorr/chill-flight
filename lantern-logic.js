// --- THE LANTERN FESTIVAL: THE MATHS ---
// Pure functions for lanterns.js (no three.js or scene), so
// scripts/test-lanterns.js can run them in Node: which nights it's held and
// where (night-calendar.js keeps it off the fireworks' and the balloons'
// nights), and where each paper lantern is as it rises on the wind. All by
// the world clock, so everyone sees the same ones.
import {
  FIREWORK_MODES,
  mixHash,
  mulberry32,
  shuffledTurn,
} from './fireworks-logic.js';
import {nightKind, nightTurn} from './night-calendar.js';

export const LANTERNS = {
  COUNT: 280,
  // Seconds from midnight (15 are an hour) the first are let go, how long
  // they go on being let go, and how long one burns
  START: -76,
  RELEASE: 42,
  BURN: [58, 84],
  // Spread this far round the middle of the place, let go in handfuls
  SPREAD: 150,
  HANDFUL: 7,
  RISE: [5.2, 8.6], // units/s
  DRIFT: [3.5, 7.5], // on the wind
  GROW: 1.6, // seconds to catch the light, and to burn out
  FADE: 7,
};
LANTERNS.END = LANTERNS.START + LANTERNS.RELEASE + LANTERNS.BURN[1];

/** Where the lanterns go up on a night: one of the fireworks' venues, or
 *  null. `always` holds it every night (?lanterns=1). */
export function lanternVenue(venues, seed, nightIndex, mode, always = false) {
  if (!venues.length) return null;
  if (!always) {
    // (on a holiday the fireworks have every night)
    if (
      mode === FIREWORK_MODES.HOLIDAY ||
      mode === FIREWORK_MODES.FORCED ||
      nightKind(nightIndex) !== 'lanterns'
    ) {
      return null;
    }
  }
  const turn = always ? nightIndex : nightTurn(nightIndex);
  return venues[shuffledTurn(venues.length, seed, turn, 0x2545f491)];
}

/** The night's lanterns: [{x, y, z, at (seconds after START), burn, rise,
 *  drift, sway, phase, size, spin}]. ground(x, z) is the land or water. */
export function planLanterns(venue, seed, nightIndex, ground) {
  const rng = mulberry32(mixHash(seed, nightIndex, 0x6c616e74));
  const between = ([lo, hi]) => lo + (hi - lo) * rng();
  const {COUNT, SPREAD, HANDFUL, RELEASE, BURN, RISE, DRIFT} = LANTERNS;
  const out = [];
  let hand = null;
  for (let i = 0; i < COUNT; i++) {
    if (i % HANDFUL === 0) {
      // A few people together, more of them early on
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * SPREAD;
      hand = {
        x: venue.x + Math.cos(a) * r,
        z: venue.z + Math.sin(a) * r,
        at: (i / COUNT) ** 1.25 * (RELEASE - 5),
      };
    }
    const x = hand.x + (rng() - 0.5) * 44;
    const z = hand.z + (rng() - 0.5) * 44;
    out.push({
      x,
      y: ground(x, z) + 6,
      z,
      at: hand.at + rng() * 5,
      burn: between(BURN),
      rise: between(RISE),
      drift: between(DRIFT),
      sway: 3 + rng() * 7,
      phase: rng() * Math.PI * 2,
      size: 0.85 + rng() * 0.4,
      spin: (rng() - 0.5) * 0.7,
    });
  }
  return out;
}

/** Where a lantern is `age` seconds after START, with the wind blowing along
 *  (windX, windZ): {x, y, z, size (0 before and after), turn}. */
export function lanternAt(l, age, windX, windZ, out = {}) {
  const t = age - l.at;
  const {GROW, FADE} = LANTERNS;
  out.size =
    t <= 0 || t >= l.burn
      ? 0
      : l.size * Math.min(1, t / GROW, (l.burn - t) / FADE);
  if (out.size === 0) return out;
  // Off gently, as the air in it warms
  const risen = l.rise * (t - 3 * (1 - Math.exp(-t / 3)));
  const blown = l.drift * (t - 6 * (1 - Math.exp(-t / 6)));
  const side = l.sway * Math.sin(t * 0.23 + l.phase) * Math.min(1, t / 9);
  out.x = l.x + windX * blown - windZ * side;
  out.y = l.y + risen + Math.sin(t * 0.6 + l.phase) * 0.8;
  out.z = l.z + windZ * blown + windX * side;
  out.turn = l.phase + l.spin * t;
  return out;
}
