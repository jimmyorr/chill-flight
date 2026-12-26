// --- THE GREAT PEAKS ---
// Giant snowy mountains. The Great Peak stands in the north west of the
// heartland, the volcano's opposite number (about 2 West, 2 North), the same
// in every world but for its crags. Further west are two more, somewhere else
// and of another shape in each day's world (dayPeaks). Each is a horn with a
// few ridges, hollowed out between them, on a skirt of foothills, with a
// level shoulder part way up its longest ridge, where the lodge of its cable
// car stands (cable-logic.js).
// Only maths here; ChillFlightLogic.getElevation lays them over the land.

export const PEAK = {
  NAME: 'Great Peak',
  X: -9800,
  Z: -10300,
  SIZE: 1, // everything below but BASE and SHOULDER.Y is as many times larger
  RADIUS: 4300,
  BASE: 95, // the land it stands on is levelled off to this
  HORN: 1800,
  SKIRT: 900,
  // The way the ridge with the shoulder runs down from the top (atan2 z, x)
  FACING: 0.72,
  // Its ridges, round from that one (radians)
  RIDGES: [0, 1.75, 2.95, 4.75],
  // How far down it the shoulder is, how high, and how wide
  SHOULDER: {OUT: 900, Y: 1925, LEVEL: 80, RADIUS: 420},
};

// Where the other two stand, in the strips between highways 1, 2 and 3, which
// keep to the west of theirs (getRoadCenterX): X give or take JITTER, and
// anywhere in Z
// (WILD: left as it is, with no jumps, gates or lamps on its run, few people,
// and trees standing about in the deep snow. ROUND: another run goes round its
// side, round-logic.js, which is broad and open there for it)
const STRIPS = [
  {NAME: 'Silver Horn', X: -22250, Z: [-12300, -7600], ROUND: true},
  {NAME: 'Frost Crown', X: -32250, Z: [-17500, -8000], WILD: true},
];
const JITTER = 250;
const OPEN = 1.75; // radians of a side with a run round it

/** The other mountains in the world `random` (0 to 1 each call) makes. */
export function dayPeaks(random) {
  const between = (lo, hi) => lo + (hi - lo) * random();
  return STRIPS.map(({NAME, X, Z, WILD = false, ROUND = false}) => {
    const SIZE = between(0.86, 1.02);
    const HORN = between(1500, 2050);
    const SKIRT = between(800, 1020);
    const OUT = between(820, 1080);
    // As high as the ridge is there (raisePeak)
    const from = OUT * 0.8;
    const ridge =
      HORN * Math.pow(1 - from / 2700, 1.75) +
      SKIRT * Math.exp(-(from * from) / (1950 * 1950));
    const turns = [0, between(1.3, 2), between(2.7, 3.4), between(4.3, 5)];
    return {
      ...PEAK,
      ...{NAME, SIZE, HORN, SKIRT, WILD, ROUND},
      X: X + between(-JITTER, JITTER),
      Z: between(...Z),
      RADIUS: PEAK.RADIUS * SIZE,
      FACING: between(-Math.PI, Math.PI),
      // (some have only three)
      RIDGES: random() < 0.35 ? [0, turns[1] + 0.35, turns[3] - 0.35] : turns,
      SHOULDER: {...PEAK.SHOULDER, OUT, Y: PEAK.BASE + ridge * SIZE},
    };
  });
}

const smooth = (t) => {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
};

/** Where a mountain's shoulder is: {x, y, z}. */
export function peakShoulder({X, Z, SIZE, FACING, SHOULDER} = PEAK) {
  return {
    x: X + Math.cos(FACING) * SHOULDER.OUT * SIZE,
    y: SHOULDER.Y,
    z: Z + Math.sin(FACING) * SHOULDER.OUT * SIZE,
  };
}

/** The land `n` high at (x, z), with the mountain on it. */
export function raisePeak(n, x, z, simplex, peak = PEAK) {
  const {X, Z, SIZE, BASE, HORN, SKIRT, FACING, RIDGES, SHOULDER} = peak;
  if (Math.abs(x - X) > peak.RADIUS || Math.abs(z - Z) > peak.RADIUS) return n;
  // From here on as if it were its size 1
  const {RADIUS} = PEAK;
  const dx = (x - X) / SIZE;
  const dz = (z - Z) / SIZE;
  const r = Math.hypot(dx, dz);
  if (r > RADIUS) return n;
  const noise = (scale, seed) =>
    simplex.noise2D(x * scale + seed, z * scale - seed);
  // The ridge with the shoulder is smoother, broader and longer than the
  // others, with room to ski down it: 1 along its middle
  const along = dx * Math.cos(FACING) + dz * Math.sin(FACING);
  const across = Math.abs(dz * Math.cos(FACING) - dx * Math.sin(FACING));
  let run =
    smooth((along - 330) / 420) *
    smooth((RADIUS - r) / 1200) *
    (1 - smooth((across - 100 + noise(0.0011, 5) * 170) / 620));
  if (peak.ROUND) {
    // How far round from the ridge, to the left as you look down it
    const left = (FACING - Math.atan2(dz, dx) + Math.PI * 4.5) % (Math.PI * 2);
    const open =
      smooth((left - Math.PI / 2 + 0.25) / 0.3) *
      (1 - smooth((left - Math.PI / 2 - OPEN) / 0.7));
    run = Math.max(
      run,
      open * 0.9 * smooth((r - 450) / 500) * smooth((RADIUS - r) / 1200)
    );
  }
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
  const own = (X - PEAK.X) * 0.013; // (not the same on every mountain)
  const ribs = Math.abs(
    simplex.noise2D(
      own + Math.cos(turned) * 1.9 + r * 0.00025,
      Math.sin(turned) * 1.9 - r * 0.00035
    )
  );
  // (and sharper, narrower ones between those)
  const fins =
    1 -
    Math.abs(
      simplex.noise2D(
        own + Math.cos(turned) * 5.2 + 7 + r * 0.0006,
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
    SIZE *
      ((horn + skirt) * smooth((RADIUS - r) / 1800) -
        cut * 0.9 +
        noise(0.0022, 31) * 26 * run * smooth((r - 900) / 500));
  // The shoulder
  const top = peakShoulder(peak);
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

/** How many degrees further north the snow takes (x, z) to be, by a mountain. */
export function peakSnow(x, z, {X, Z, RADIUS} = PEAK) {
  const d = Math.hypot(x - X, z - Z);
  return d > RADIUS + 1200 ? 0 : 1.5 * smooth((RADIUS + 1200 - d) / 2300);
}

/**
 * How bare of snow the mountain's side is at (x, z), `y` high, 0 to 1: rock
 * shows where it's too steep for snow to lie (`steep`: terrain-gen.js's
 * slopeFactor), in broken bands with ledges of snow between.
 */
export function peakBare(x, y, z, steep, simplex, peak = PEAK) {
  if (steep < 0.4) return 0;
  const r = Math.hypot(x - peak.X, z - peak.Z);
  if (r > peak.RADIUS) return 0;
  // (never on the ridge you ski down)
  const dx = x - peak.X;
  const dz = z - peak.Z;
  const cos = Math.cos(peak.FACING);
  const sin = Math.sin(peak.FACING);
  const ridge =
    smooth((dx * cos + dz * sin - 700) / 300) *
    (1 - smooth((Math.abs(dz * cos - dx * sin) - 260) / 160));
  const bands =
    simplex.noise2D((x + z) * 0.0016, y * 0.0065) * 0.11 +
    simplex.noise2D(x * 0.004 + 13, z * 0.004) * 0.06;
  return (
    smooth((steep + bands - 0.595) / 0.09) *
    smooth((peak.RADIUS - r) / 700) *
    (1 - ridge)
  );
}
