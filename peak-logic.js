// --- THE GREAT PEAK ---
// One giant snowy mountain in the north west of the heartland, the volcano's
// opposite number (about 2 West, 2 North), the same in every world but for
// its crags. A horn with four ridges, hollowed out between them, on a skirt
// of foothills, with a level shoulder part way up the ridge that faces the
// middle of the map: the cable car's lodge stands there (cable-logic.js).
// Only maths here; ChillFlightLogic.getElevation lays it over the land.

export const PEAK = {
  X: -9800,
  Z: -10300,
  RADIUS: 4300,
  BASE: 95, // the land it stands on is levelled off to this
  HORN: 1800,
  SKIRT: 900,
  // The way the ridge with the shoulder runs down from the top (atan2 z, x)
  FACING: 0.72,
  // How far down it the shoulder is, how high, and how wide
  SHOULDER: {OUT: 900, Y: 1925, LEVEL: 80, RADIUS: 420},
};

// The ridges, round from the one with the shoulder (radians)
const RIDGES = [0, 1.75, 2.95, 4.75];

const smooth = (t) => {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
};

/** Where the shoulder is: {x, y, z}. */
export function peakShoulder() {
  const {X, Z, FACING, SHOULDER} = PEAK;
  return {
    x: X + Math.cos(FACING) * SHOULDER.OUT,
    y: SHOULDER.Y,
    z: Z + Math.sin(FACING) * SHOULDER.OUT,
  };
}

/** The land `n` high at (x, z), with the mountain on it. */
export function raisePeak(n, x, z, simplex) {
  const {X, Z, RADIUS, BASE, HORN, SKIRT, FACING, SHOULDER} = PEAK;
  const dx = x - X;
  const dz = z - Z;
  if (Math.abs(dx) > RADIUS || Math.abs(dz) > RADIUS) return n;
  const r = Math.hypot(dx, dz);
  if (r > RADIUS) return n;
  const noise = (scale, seed) =>
    simplex.noise2D(x * scale + seed, z * scale - seed);
  // The ridge with the shoulder is smoother, broader and longer than the
  // others, with room to ski down it: 1 along its middle
  const along = dx * Math.cos(FACING) + dz * Math.sin(FACING);
  const across = Math.abs(dz * Math.cos(FACING) - dx * Math.sin(FACING));
  const run =
    smooth((along - 330) / 420) *
    smooth((RADIUS - r) / 1200) *
    (1 - smooth((across - 100 + noise(0.0011, 5) * 170) / 620));
  // Crags: wide wanders lower down, small ones near the top
  const lower = Math.min(1, r / 800) * (1 - 0.8 * run);
  const warp =
    noise(0.0007, 41) * 260 * lower +
    noise(0.0032, 9) * 42 * (0.25 * (1 - run) + lower);
  // Between which two ridges (they wander a little as they run down), and
  // how hollow it is there: 0 on a ridge, 1 midway
  const turned =
    Math.atan2(dz, dx) - FACING + noise(0.00045, 63) * 0.42 * lower;
  const a = (turned + Math.PI * 4) % (Math.PI * 2);
  let k = RIDGES.length - 1;
  while (RIDGES[k] > a) k--;
  const gap = (RIDGES[k + 1] ?? Math.PI * 2) - RIDGES[k];
  const hollow = Math.sin(((a - RIDGES[k]) / gap) * Math.PI) * (1 - run);
  const from =
    Math.max(0, r + warp) *
    (1 - 0.2 * run) *
    (1 + 0.34 * Math.pow(hollow, 0.75) * (1 - smooth((r - 1700) / 2300)));
  const horn = HORN * Math.pow(Math.max(0, 1 - from / 2700), 1.75);
  const skirt = SKIRT * Math.exp(-(from * from) / (1950 * 1950));
  // Ribs of rock and gullies between them, running down the sides
  const ribs = Math.abs(
    simplex.noise2D(
      Math.cos(turned) * 1.9 + r * 0.00025,
      Math.sin(turned) * 1.9 - r * 0.00035
    )
  );
  // (and sharper, narrower ones between those)
  const fins =
    1 -
    Math.abs(
      simplex.noise2D(
        Math.cos(turned) * 5.2 + 7 + r * 0.0006,
        Math.sin(turned) * 5.2 - 3
      )
    );
  const cut =
    (ribs * 420 + Math.abs(noise(0.0011, 77)) * 170 + fins * fins * 190) *
    smooth(r / 700) *
    smooth((RADIUS - 500 - r) / 2200) *
    smooth(hollow * 2.2);
  let h =
    BASE +
    (horn + skirt) * smooth((RADIUS - r) / 1800) -
    cut * 0.9 +
    noise(0.0022, 31) * 26 * run * smooth((r - 900) / 500);
  // The shoulder
  const top = peakShoulder();
  const d = Math.hypot(x - top.x, z - top.z);
  if (d < SHOULDER.RADIUS) {
    const level =
      1 - smooth((d - SHOULDER.LEVEL) / (SHOULDER.RADIUS - SHOULDER.LEVEL));
    h += (SHOULDER.Y - h) * level;
  }
  // Over the land as it was, giving way to it further out
  const over = smooth((RADIUS - r - Math.max(0, warp) * 1.5) / 1900);
  return n * (1 - over) + Math.max(h, BASE - 20 + n * 0.15) * over;
}

/** How many degrees further north the snow takes (x, z) to be. */
export function peakSnow(x, z) {
  const d = Math.hypot(x - PEAK.X, z - PEAK.Z);
  return d > PEAK.RADIUS + 1200
    ? 0
    : 1.5 * smooth((PEAK.RADIUS + 1200 - d) / 2300);
}

/**
 * How bare of snow the mountain's side is at (x, z), `y` high, 0 to 1: rock
 * shows where it's too steep for snow to lie (`steep`: terrain-gen.js's
 * slopeFactor), in broken bands with ledges of snow between.
 */
export function peakBare(x, y, z, steep, simplex) {
  if (steep < 0.4) return 0;
  const r = Math.hypot(x - PEAK.X, z - PEAK.Z);
  if (r > PEAK.RADIUS) return 0;
  // (never on the ridge you ski down)
  const dx = x - PEAK.X;
  const dz = z - PEAK.Z;
  const cos = Math.cos(PEAK.FACING);
  const sin = Math.sin(PEAK.FACING);
  const ridge =
    smooth((dx * cos + dz * sin - 700) / 300) *
    (1 - smooth((Math.abs(dz * cos - dx * sin) - 260) / 160));
  const bands =
    simplex.noise2D((x + z) * 0.0016, y * 0.0065) * 0.11 +
    simplex.noise2D(x * 0.004 + 13, z * 0.004) * 0.06;
  return (
    smooth((steep + bands - 0.595) / 0.09) *
    smooth((PEAK.RADIUS - r) / 700) *
    (1 - ridge)
  );
}
