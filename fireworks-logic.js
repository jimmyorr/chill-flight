// --- FIREWORKS LOGIC ---
// Pure, deterministic world-scheduled night fireworks logic:
// - Curated roster of ~8 deterministic towns, harbors, and overlooks per seed
// - Fair shuffle-bag schedule keyed to `(WORLD_SEED, nightIndex)` on the
//   shared world clock (one venue on one night in three, by
//   night-calendar.js; all venues on Dec 31 / Jan 1 / Jul 4 or
//   `?fireworks=1`; zero back-to-back repeats)
// - Noon-anchored night clock so midnight sits seamlessly mid-show
// - Exact drag+gravity mortar ballistics and allocation-free star generators
//   for 8 pyrotechnic shell archetypes (peony, chrysanthemum, weeping willow,
//   Saturn/double ring, palm-crackle, splitting crossette, diamond strobe,
//   and imperial brocade crown)
import {nightKind, nightTurn} from './night-calendar.js';

const TAU = Math.PI * 2;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function mixHash(a, b = 0, c = 0) {
  let h = (a | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (b | 0), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13) ^ (c | 0), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export const DAY_CYCLE_MS = 360000; // 6-minute full day-night cycle (0 ms = midnight)
export const NOON_OFFSET_MS = 180000; // Anchor nightIndex boundaries at High Noon
export const SHOW_START_SEC = -48; // ~20:35 in-game once evening stars come out
export const SHOW_DURATION_SEC = 82; // ~82 s festival ending in a ~01:15 grand finale

export const FIREWORK_MODES = {
  OFF: 'off',
  SCHEDULED: 'scheduled',
  HOLIDAY: 'holiday',
  FORCED: 'forced',
};

export const SHELL_TYPES = [
  'peony',
  'chrysanthemum',
  'willow',
  'ring',
  'crackle',
  'crossette',
  'strobe',
  'brocade',
];

// Particle visual effect modes passed as the 19th argument to `emit(...)`
export const SPARK_EFFECT = {
  CLEAN: 0, // crisp jewel star + smooth curved ribbon
  BROCADE: 1, // space-pinned shimmering charcoal-gold embers along curved wake
  STROBE: 2, // high-contrast diamond-glitter strobe in mid/late life
  HALO: 3, // soft volumetric burst flash or illuminated smoke puff
};

// Curated hanabi night-sky palettes: vivid primary pigment, contrasting
// secondary pistil/tip color, and warm cooling tail tint
export const FIREWORK_PALETTES = [
  {
    name: 'kamuro_gold',
    primary: [1.0, 0.82, 0.3],
    secondary: [1.0, 0.96, 0.76],
    tip: [1.0, 0.56, 0.14],
  },
  {
    name: 'sakura_cyan',
    primary: [1.0, 0.36, 0.7],
    secondary: [0.28, 0.96, 1.0],
    tip: [1.0, 0.76, 0.9],
  },
  {
    name: 'ruby_gold',
    primary: [1.0, 0.26, 0.3],
    secondary: [1.0, 0.88, 0.42],
    tip: [1.0, 0.68, 0.26],
  },
  {
    name: 'emerald_diamond',
    primary: [0.24, 1.0, 0.58],
    secondary: [0.94, 0.99, 1.0],
    tip: [0.46, 0.98, 0.9],
  },
  {
    name: 'sapphire_peach',
    primary: [0.36, 0.7, 1.0],
    secondary: [1.0, 0.74, 0.44],
    tip: [0.68, 0.9, 1.0],
  },
  {
    name: 'amethyst_gold',
    primary: [0.82, 0.44, 1.0],
    secondary: [1.0, 0.88, 0.46],
    tip: [1.0, 0.6, 0.88],
  },
  {
    name: 'turquoise_coral',
    primary: [0.22, 0.96, 0.94],
    secondary: [1.0, 0.5, 0.36],
    tip: [0.78, 0.99, 1.0],
  },
  {
    name: 'sunset_vermilion',
    primary: [1.0, 0.56, 0.22],
    secondary: [1.0, 0.92, 0.56],
    tip: [1.0, 0.72, 0.32],
  },
  {
    name: 'silver_ice',
    primary: [0.92, 0.97, 1.0],
    secondary: [0.48, 0.82, 1.0],
    tip: [1.0, 0.92, 0.72],
  },
  {
    name: 'imperial_magenta',
    primary: [1.0, 0.32, 0.82],
    secondary: [1.0, 0.9, 0.44],
    tip: [0.58, 0.76, 1.0],
  },
];

// Checks whether a YYYYMMDD world seed lands on New Year's Eve (Dec 31),
// New Year's Day (Jan 1), or Independence Day (Jul 4).
export function isFireworksHoliday(seed) {
  if (!Number.isInteger(seed) || seed < 10000101 || seed > 99991231) {
    return false;
  }
  const mmdd = seed % 10000;
  return mmdd === 1231 || mmdd === 101 || mmdd === 704;
}

export function resolveFireworksMode(
  seed,
  fireworksParam = null,
  trafficParam = null
) {
  if (fireworksParam === false) return FIREWORK_MODES.OFF;
  if (fireworksParam === true) return FIREWORK_MODES.FORCED;
  if (trafficParam === false) return FIREWORK_MODES.OFF;
  return isFireworksHoliday(seed)
    ? FIREWORK_MODES.HOLIDAY
    : FIREWORK_MODES.SCHEDULED;
}

// Night sky (stars out once sunY < -0.15) and clear-enough skies (no heavy storm;
// gentle winter snow in the north still allows Christmas village shows).
export function canRunFireworks({mode, sunY, rain = 0, snow = 0}) {
  if (!mode || mode === FIREWORK_MODES.OFF) return false;
  if (mode === FIREWORK_MODES.FORCED) {
    return sunY < -0.08;
  }
  return sunY < -0.15 && rain < 0.16 && snow < 0.72;
}

// Computes an unbroken `nightIndex` (flipping at High Noon, never at midnight)
// and continuous seconds relative to midnight (`-180 .. +180`, `0` = midnight).
export function nightClockState(worldClockNow) {
  const shifted = (worldClockNow || 0) + NOON_OFFSET_MS;
  const nightIndex = Math.floor(shifted / DAY_CYCLE_MS);
  const secFromNoon =
    (((shifted % DAY_CYCLE_MS) + DAY_CYCLE_MS) % DAY_CYCLE_MS) / 1000;
  const secFromMidnight = secFromNoon - 180;
  const showAge = secFromMidnight - SHOW_START_SEC;
  return {
    nightIndex,
    secFromMidnight,
    showAge,
    inWindow: showAge >= 0 && showAge <= SHOW_DURATION_SEC,
  };
}

// Builds the deterministic roster of ~8 iconic firework venues across the map:
// the 3 populated heartland/west highway-crossing market towns (`n = 0..2`),
// Montauk Lighthouse harbor, Lagoon Bay, Great Falls plunge tarn, Christmas
// Village / Spruce valley in the north, and Mesa overlook in the south.
export function buildFireworkVenues(seed, helpers = {}) {
  const waterLevel = helpers.waterLevel ?? 40;
  const getElev = helpers.getElev || (() => waterLevel + 12);
  const venues = [];

  const pushVenue = (id, name, x, z, kind) => {
    const rx = Math.round(x);
    const rz = Math.round(z);
    const y = Math.max(waterLevel + 1, getElev(rx, rz));
    let idHash = 2166136261;
    for (let i = 0; i < id.length; i++) {
      idHash = Math.imul(idHash ^ id.charCodeAt(i), 16777619) >>> 0;
    }
    venues.push({id, idHash, name, x: rx, y, z: rz, kind});
  };

  // 1-3. Heartland & western highway-crossing market towns (`n = 0, 1, 2`)
  const townNames = ['Midway', 'Spindle', 'Cadence'];
  for (let n = 0; n <= 2; n++) {
    const c = helpers.highwayCrossing
      ? helpers.highwayCrossing(n)
      : {x: -5000 - n * 10000, z: 1200};
    const runs = helpers.townExists ? helpers.townExists(n, c) : true;
    if (runs) {
      pushVenue(`town_${n}`, townNames[n], c.x, c.z, 'town');
    }
  }

  // 4. Montauk Lighthouse harbor (East Coast headland bay)
  pushVenue('montauk', 'Montauk harbor', 7350, 3150, 'harbor');

  // 5. Lagoon Bay (636 units broadside off Lagoon Field's runway over the bay)
  pushVenue('lagoon', 'Lagoon bay', 5450, 4350, 'harbor');

  // 6. Great Falls plunge tarn (northern lake below the waterfall)
  const fallsX = (helpers.fallsX ?? 0) + 45;
  const fallsZ = (helpers.fallsLipZ ?? -2750) + 380;
  pushVenue('falls', 'Great Falls tarn', fallsX, fallsZ, 'harbor');

  // 7. Northern settlement: Christmas Village in season, or Spruce valley
  if (helpers.xmasSite) {
    pushVenue(
      'north',
      'Christmas village',
      helpers.xmasSite.x,
      helpers.xmasSite.z,
      'town'
    );
  } else {
    pushVenue('north', 'Spruce valley', -3250, -17200, 'town');
  }

  // 8. Southern red-rock desert: Mesa overlook (broadside clear of Mesa runway)
  pushVenue('mesa', 'Mesa overlook', -4250, 15650, 'town');

  return venues;
}

function shuffledIndices(count, seedKey) {
  const arr = Array.from({length: count}, (_, i) => i);
  const rng = mulberry32(seedKey);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

// Which of `count` places has turn `turn`: each once in every `count` turns,
// never the same one twice running
export function shuffledTurn(count, seed, turn, salt) {
  if (count === 1) return 0;
  const epoch = Math.floor(turn / count);
  const slot = ((turn % count) + count) % count;
  const perm = shuffledIndices(count, mixHash(seed, epoch, salt));
  const prevPerm = shuffledIndices(count, mixHash(seed, epoch - 1, salt));
  if (perm[0] === prevPerm[count - 1]) {
    const tmp = perm[0];
    perm[0] = perm[1];
    perm[1] = tmp;
  }
  return perm[slot];
}

// Picks tonight's active firework venue(s) deterministically from `(seed, nightIndex)`:
// - SCHEDULED: 1 venue on the fireworks' own nights, one in three
//   (night-calendar.js), each venue once in every N of them
// - HOLIDAY / FORCED: every venue in the world puts on a staggered show!
export function scheduledVenuesForNight(venues, seed, nightIndex, mode) {
  if (!venues || venues.length === 0 || mode === FIREWORK_MODES.OFF) return [];
  const n = venues.length;
  if (mode === FIREWORK_MODES.HOLIDAY || mode === FIREWORK_MODES.FORCED) {
    return venues.map((venue, idx) => ({
      venue,
      timeOffset: ((idx * 1.7) % 6.0) - 2.0,
    }));
  }
  if (nightKind(nightIndex) !== 'fireworks') return [];
  const pick = shuffledTurn(n, seed, nightTurn(nightIndex), 0x517cc1b7);
  return [{venue: venues[pick], timeOffset: 0}];
}

// Exact analytical launch velocity `v0` so a shell under exponential air drag
// `v' = -drag * v` and vertical `-gravity` reaches `target` at `t = dur`.
export function solveLaunchVelocity(pad, target, dur, drag, gravity) {
  const c = (1 - Math.exp(-drag * dur)) / drag;
  return {
    vx: (target.x - pad.x) / c,
    vy: (target.y - pad.y + 0.5 * gravity * dur * dur) / c,
    vz: (target.z - pad.z) / c,
  };
}

export const COMET_DRAG = 0.42;
export const COMET_GRAVITY = 22.0;

// Plans a complete ~82-second 4-act show seeded deterministically from
// `(seed, nightIndex, site.idHash)` so all multiplayer peers share the exact
// same shell-by-shell choreography.
export function planFireworkShow(
  site,
  mode,
  seed = 20261121,
  nightIndex = 0,
  timeOffset = 0
) {
  const rng = mulberry32(mixHash(seed, nightIndex, site.idHash || 1));
  const rand = (a, b) => a + (b - a) * rng();
  const finaleStart = 69.5;
  const baseY = site.y;

  // Deterministic orientation axis for V-fans and sweeping salvos
  const fanAngle = rng() * TAU;
  const fanCos = Math.cos(fanAngle);
  const fanSin = Math.sin(fanAngle);

  const pickPalette = () =>
    FIREWORK_PALETTES[Math.floor(rng() * FIREWORK_PALETTES.length)];
  const pickType = () => SHELL_TYPES[Math.floor(rng() * SHELL_TYPES.length)];

  const shells = [];
  const addShell = (launchAt, opts = {}) => {
    const effLaunch = Math.max(0.15, launchAt + timeOffset);
    const shellType = opts.type || pickType();
    const pal = opts.palette || pickPalette();
    const padAngle = rng() * TAU;
    const padDist = rand(0, 28);
    const padX = site.x + Math.cos(padAngle) * padDist;
    const padY = baseY + 2.5;
    const padZ = site.z + Math.sin(padAngle) * padDist;

    const spread = opts.spread ?? 115;
    const burstX =
      opts.burstX ??
      site.x +
        (opts.fanOffset !== undefined
          ? opts.fanOffset * fanCos + rand(-18, 18)
          : rand(-spread, spread));
    const burstZ =
      opts.burstZ ??
      site.z +
        (opts.fanOffset !== undefined
          ? opts.fanOffset * fanSin + rand(-18, 18)
          : rand(-spread, spread));
    const burstY = baseY + (opts.height ?? rand(265, 455));
    const flightDur = clamp(
      1.18 + ((burstY - padY) / 460) * 0.52 + rand(-0.06, 0.06),
      1.05,
      1.85
    );
    const v0 = solveLaunchVelocity(
      {x: padX, y: padY, z: padZ},
      {x: burstX, y: burstY, z: burstZ},
      flightDur,
      COMET_DRAG,
      COMET_GRAVITY
    );

    shells.push({
      type: shellType,
      palette: pal,
      scale: opts.scale ?? rand(1.0, 1.28),
      launchAt: effLaunch,
      flightDur,
      burstAt: effLaunch + flightDur,
      padX,
      padY,
      padZ,
      vx: v0.vx,
      vy: v0.vy,
      vz: v0.vz,
      burstX,
      burstY,
      burstZ,
      crackle:
        shellType === 'crackle' ||
        shellType === 'willow' ||
        shellType === 'brocade' ||
        shellType === 'strobe' ||
        Boolean(opts.finale),
      launched: false,
      burst: false,
    });
  };

  // Act 1 (0..22s): unhurried opening showcase across signature archetypes
  let t = 0.35;
  const openers = [
    'chrysanthemum',
    'willow',
    'crossette',
    'ring',
    'brocade',
    'crackle',
    'strobe',
    'peony',
  ];
  let openIdx = Math.floor(rng() * openers.length);
  while (t < 22.0) {
    addShell(t, {
      type: openers[openIdx++ % openers.length],
      height: rand(265, 415),
      scale: rand(1.02, 1.22),
    });
    t += rand(2.3, 3.2);
  }

  // Act 2 (22..52s): main feature with twin mirror doublets, stacked high-low
  // pairs, and sweeping 3-shell V-fans
  while (t < 52.0) {
    const roll = rng();
    if (roll < 0.28) {
      // Symmetrical twin mirror doublet
      const pal = pickPalette();
      const type = pickType();
      const h = rand(285, 425);
      const span = rand(110, 155);
      addShell(t, {type, palette: pal, height: h, fanOffset: -span});
      addShell(t + rand(0.08, 0.18), {
        type,
        palette: pal,
        height: h + rand(-18, 18),
        fanOffset: span,
      });
      t += rand(2.5, 3.3);
    } else if (roll < 0.5) {
      // Sweeping 3-shell V-fan across the harbor sky
      const pal = pickPalette();
      const type = rng() < 0.5 ? 'chrysanthemum' : pickType();
      for (let k = -1; k <= 1; k++) {
        addShell(t + (k + 1) * 0.16, {
          type,
          palette: pal,
          height: 315 + (1 - Math.abs(k)) * 65,
          fanOffset: k * 145,
          scale: 1.05 + (1 - Math.abs(k)) * 0.14,
        });
      }
      t += rand(3.0, 3.9);
    } else if (roll < 0.68) {
      // High-low layered stack: crisp ring or crossette beneath a tall willow/brocade
      const palHi = FIREWORK_PALETTES[0];
      const palLo = pickPalette();
      addShell(t, {
        type: rng() < 0.5 ? 'willow' : 'brocade',
        palette: palHi,
        height: rand(410, 465),
        spread: 65,
        scale: 1.24,
      });
      addShell(t + 0.35, {
        type: rng() < 0.5 ? 'ring' : 'crossette',
        palette: palLo,
        height: rand(245, 295),
        spread: 70,
        scale: 1.02,
      });
      t += rand(2.9, 3.7);
    } else {
      addShell(t, {scale: rand(1.05, 1.28)});
      t += rand(1.8, 2.6);
    }
  }

  // Act 3 (52..68.5s): pre-finale build with higher breaks and faster cadence
  while (t < finaleStart - 1.2) {
    addShell(t, {
      height: rand(295, 455),
      scale: rand(1.1, 1.32),
      spread: 145,
    });
    t += rand(1.2, 1.85);
  }

  // Act 4 (69.5..77s): grand finale sweeping 5-shell V-fan barrage + multi-color
  // crescendo salvo + colossal triple golden Kamuro Willow & Brocade crown
  let ft = finaleStart;
  for (let k = -2; k <= 2; k++) {
    addShell(ft + (k + 2) * 0.14, {
      type: Math.abs(k) === 1 ? 'crossette' : 'chrysanthemum',
      palette: FIREWORK_PALETTES[(k + 3) % FIREWORK_PALETTES.length],
      height: 270 + (2 - Math.abs(k)) * 42,
      fanOffset: k * 105,
      scale: 1.12,
      finale: true,
    });
  }
  ft += 1.45;
  const salvoCount = 7;
  for (let i = 0; i < salvoCount; i++) {
    const u = i / (salvoCount - 1);
    addShell(ft, {
      type: i % 3 === 0 ? 'brocade' : i % 3 === 1 ? 'strobe' : 'chrysanthemum',
      height: 265 + u * 195 + rand(-18, 18),
      spread: 210,
      scale: 1.12 + u * 0.26,
      finale: true,
    });
    ft += rand(0.22, 0.34);
  }
  // Colossal golden Kamuro curtain flanked by vivid sakura & sapphire crowns
  addShell(ft + 0.2, {
    type: 'willow',
    palette: FIREWORK_PALETTES[0],
    height: 495,
    fanOffset: 0,
    scale: 1.48,
    finale: true,
  });
  addShell(ft + 0.34, {
    type: 'brocade',
    palette: FIREWORK_PALETTES[1],
    height: 430,
    fanOffset: -165,
    scale: 1.34,
    finale: true,
  });
  addShell(ft + 0.44, {
    type: 'brocade',
    palette: FIREWORK_PALETTES[4],
    height: 435,
    fanOffset: 165,
    scale: 1.34,
    finale: true,
  });

  shells.sort((a, b) => a.launchAt - b.launchAt);
  const firstBurstAt = shells.length > 0 ? shells[0].burstAt : 1.5;
  const lastBurstAt =
    shells.length > 0 ? shells[shells.length - 1].burstAt : finaleStart + 5;

  return {
    site,
    mode,
    nightIndex,
    duration: Math.max(SHOW_DURATION_SEC, lastBurstAt + 5.6),
    finaleStart: finaleStart + timeOffset,
    firstBurstAt,
    lastBurstAt,
    canopyY: baseY + 355,
    shells,
  };
}

function randomSphereDir(rng, out) {
  const z = rng() * 2 - 1;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  const a = rng() * TAU;
  out.x = r * Math.cos(a);
  out.y = z;
  out.z = r * Math.sin(a);
}

// Evenly distributed Fibonacci sphere direction with natural pyrotechnic jitter
// so spherical bursts look lush and full with zero clumpy gaps or bald patches.
function fibSphereDir(i, count, phase, rng, jitter, out) {
  const y = clamp(1 - ((i + 0.5) / count) * 2 + (rng() - 0.5) * jitter, -1, 1);
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = i * GOLDEN_ANGLE + phase + (rng() - 0.5) * jitter * 2.2;
  out.x = Math.cos(theta) * r;
  out.y = y;
  out.z = Math.sin(theta) * r;
}

// How many of a shell's stars to draw, `dist` units away: all of them up to
// 2200. A holiday's eight shows share one pool, and far off a burst is small.
export function showDetail(dist) {
  const t = clamp((dist - 2200) / 2300, 0, 1);
  return 1 - 0.86 * t;
}

const _dir = {x: 0, y: 1, z: 0};

// Emits rising comet core (curved brocade tail), brief launch pad muzzle flash,
// and pre-scheduled golden ember trail sparks along the climb trajectory.
export function emitLaunchSparks(shell, launchTime, rng, emit, density = 1) {
  const dur = shell.flightDur;

  // Brief warm mortar muzzle flash right at the launch pad
  emit(
    shell.padX,
    shell.padY + 2,
    shell.padZ,
    0,
    18,
    0,
    3.5,
    launchTime,
    0.22,
    0,
    28,
    1.0,
    0.84,
    0.46,
    0,
    1.0,
    0.58,
    0.2,
    SPARK_EFFECT.HALO
  );

  // Rising luminous mortar comet with curved shimmering charcoal-gold tail
  emit(
    shell.padX,
    shell.padY,
    shell.padZ,
    shell.vx,
    shell.vy,
    shell.vz,
    COMET_DRAG,
    launchTime,
    dur,
    COMET_GRAVITY,
    6.4,
    1.0,
    0.92,
    0.66,
    0.38,
    1.0,
    0.62,
    0.22,
    SPARK_EFFECT.BROCADE
  );

  // Lively golden sparks shedding off the ascending comet
  const steps = Math.round(16 * density);
  for (let i = 1; i <= steps; i++) {
    const tk = (i / (steps + 1)) * dur;
    const c = (1 - Math.exp(-COMET_DRAG * tk)) / COMET_DRAG;
    const px = shell.padX + shell.vx * c + (rng() - 0.5) * 1.6;
    const py = shell.padY + shell.vy * c - 0.5 * COMET_GRAVITY * tk * tk;
    const pz = shell.padZ + shell.vz * c + (rng() - 0.5) * 1.6;
    emit(
      px,
      py,
      pz,
      (rng() - 0.5) * 18,
      -8 - rng() * 14,
      (rng() - 0.5) * 18,
      1.6,
      launchTime + tk,
      0.48 + rng() * 0.28,
      20.0,
      3.1,
      1.0,
      0.78,
      0.36,
      0.16,
      1.0,
      0.44,
      0.14,
      SPARK_EFFECT.BROCADE
    );
  }
}

// Emits the blazing break flash + soft volumetric burst bloom & illuminated
// drifting smoke haze that bridges the star canopy into a monumental glow.
function emitBurstAtmosphere(bx, by, bz, sc, burstTime, pal, rng, emit) {
  const [r1, g1, b1] = pal.primary;
  const [r2, g2, b2] = pal.secondary;

  // Blazing white-gold incandescent break flash at t = 0
  emit(
    bx,
    by,
    bz,
    0,
    0,
    0,
    2.2,
    burstTime,
    0.42,
    0,
    115 * sc,
    1.0,
    0.97,
    0.88,
    0,
    r1,
    g1,
    b1,
    SPARK_EFFECT.HALO
  );

  // Soft wide jewel-toned canopy glow bloom lingering behind the expanding stars
  emit(
    bx,
    by,
    bz,
    0,
    6,
    0,
    1.1,
    burstTime + 0.03,
    2.35,
    2.0,
    255 * sc,
    r1,
    g1,
    b1,
    -0.3,
    r2,
    g2,
    b2,
    SPARK_EFFECT.HALO
  );

  // 2 delicate illuminated pyrotechnic smoke puffs drifting gently with the wind
  for (let i = 0; i < 2; i++) {
    const a = rng() * TAU;
    const rad = (28 + rng() * 34) * sc;
    emit(
      bx + Math.cos(a) * rad,
      by + (rng() - 0.4) * 28 * sc,
      bz + Math.sin(a) * rad,
      Math.cos(a) * 14,
      8 + rng() * 8,
      Math.sin(a) * 14,
      0.7,
      burstTime + 0.12 + i * 0.08,
      3.1 + rng() * 0.7,
      1.5,
      180 * sc,
      r1 * 0.8 + 0.2,
      g1 * 0.8 + 0.2,
      b1 * 0.8 + 0.2,
      -0.15,
      r2 * 0.65 + 0.25,
      g2 * 0.65 + 0.25,
      b2 * 0.65 + 0.25,
      SPARK_EFFECT.HALO
    );
  }
}

// Emits burst stars, curved brocade ribbons, secondary crossette splits, and
// illuminated atmospheric bloom for a detonating aerial shell.
export function emitBurstSparks(shell, burstTime, rng, emit, density = 1) {
  const bx = shell.burstX;
  const by = shell.burstY;
  const bz = shell.burstZ;
  const sc = shell.scale || 1;
  const pal = shell.palette;
  const [r1, g1, b1] = pal.primary;
  const [r2, g2, b2] = pal.secondary;
  const [rt, gt, bt] = pal.tip || pal.secondary;
  const scaleCount = (n) => Math.max(8, Math.round(n * density));
  const phase = rng() * TAU;

  emitBurstAtmosphere(bx, by, bz, sc, burstTime, pal, rng, emit);

  // 1. KAMURO WEEPING WILLOW: colossal cascading molten-gold / tinted curtain
  if (shell.type === 'willow') {
    const count = scaleCount(186);
    // Keep weeping willows luminous warm molten gold with subtle palette tint
    const wr1 = r1 * 0.42 + 0.58;
    const wg1 = g1 * 0.42 + 0.44;
    const wb1 = b1 * 0.24 + 0.16;
    for (let i = 0; i < count; i++) {
      fibSphereDir(i, count, phase, rng, 0.16, _dir);
      const spd = (124 + rng() * 38) * sc;
      const useSec = i % 5 === 0;
      emit(
        bx,
        by,
        bz,
        _dir.x * spd,
        _dir.y * spd + 28 * sc,
        _dir.z * spd,
        0.5,
        burstTime,
        4.6 + rng() * 1.25,
        34.0,
        5.8 * sc,
        useSec ? 1.0 : wr1,
        useSec ? 0.94 : wg1,
        useSec ? 0.68 : wb1,
        1.7,
        1.0,
        0.5,
        0.16,
        SPARK_EFFECT.BROCADE
      );
    }
    const inner = scaleCount(48);
    for (let i = 0; i < inner; i++) {
      fibSphereDir(i, inner, phase + 1.1, rng, 0.22, _dir);
      const spd = (62 + rng() * 24) * sc;
      emit(
        bx,
        by,
        bz,
        _dir.x * spd,
        _dir.y * spd + 14 * sc,
        _dir.z * spd,
        0.72,
        burstTime + 0.04,
        3.2 + rng() * 0.8,
        26.0,
        5.0 * sc,
        r2,
        g2,
        b2,
        0.58,
        1.0,
        0.76,
        0.3,
        SPARK_EFFECT.STROBE
      );
    }
    return;
  }

  // 2. IMPERIAL BROCADE CROWN: massive golden weeping brocade outer canopy
  //    framing a vivid jewel-colored inner peony core
  if (shell.type === 'brocade') {
    const outer = scaleCount(158);
    for (let i = 0; i < outer; i++) {
      fibSphereDir(i, outer, phase, rng, 0.14, _dir);
      const spd = (162 + rng() * 28) * sc;
      emit(
        bx,
        by,
        bz,
        _dir.x * spd,
        _dir.y * spd + 22 * sc,
        _dir.z * spd,
        0.58,
        burstTime,
        4.1 + rng() * 1.0,
        30.0,
        5.8 * sc,
        1.0,
        0.84,
        0.34,
        1.35,
        1.0,
        0.5,
        0.14,
        SPARK_EFFECT.BROCADE
      );
    }
    const core = scaleCount(84);
    for (let i = 0; i < core; i++) {
      fibSphereDir(i, core, phase + 0.8, rng, 0.12, _dir);
      const spd = (90 + rng() * 16) * sc;
      emit(
        bx,
        by,
        bz,
        _dir.x * spd,
        _dir.y * spd + 8 * sc,
        _dir.z * spd,
        0.88,
        burstTime,
        2.8 + rng() * 0.55,
        18.0,
        6.2 * sc,
        r1,
        g1,
        b1,
        0.48,
        r2,
        g2,
        b2,
        SPARK_EFFECT.CLEAN
      );
    }
    return;
  }

  // 3. SATURN / DOUBLE RING: razor-sharp tilted primary ring + glowing sphere
  //    core (or counter-tilted secondary ring)
  if (shell.type === 'ring') {
    const tiltX = (rng() - 0.5) * 1.25;
    const tiltZ = (rng() - 0.5) * 1.25;
    const doubleRing = rng() < 0.45;
    const emitRing = (
      rx,
      rz,
      count,
      spdBase,
      trail,
      cr,
      cg,
      cb,
      tr,
      tg,
      tb
    ) => {
      const cx = Math.cos(rx);
      const sx = Math.sin(rx);
      const cz = Math.cos(rz);
      const sz = Math.sin(rz);
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU + (rng() - 0.5) * 0.025;
        const lx = Math.cos(a);
        const lz = Math.sin(a);
        const x1 = lx * cz;
        const y1 = lx * sz;
        const dx = x1;
        const dy = y1 * cx - lz * sx;
        const dz = y1 * sx + lz * cx;
        const spd = (spdBase + (rng() - 0.5) * 6) * sc;
        emit(
          bx,
          by,
          bz,
          dx * spd,
          dy * spd + 8 * sc,
          dz * spd,
          0.86,
          burstTime,
          2.95 + rng() * 0.45,
          17.0,
          6.0 * sc,
          cr,
          cg,
          cb,
          trail,
          tr,
          tg,
          tb,
          SPARK_EFFECT.CLEAN
        );
      }
    };
    emitRing(tiltX, tiltZ, scaleCount(86), 168, 0.48, r1, g1, b1, rt, gt, bt);
    if (doubleRing) {
      emitRing(
        tiltX + 1.05,
        tiltZ - 0.72,
        scaleCount(68),
        128,
        0.42,
        r2,
        g2,
        b2,
        r1,
        g1,
        b1
      );
    }
    const coreCount = scaleCount(doubleRing ? 48 : 74);
    for (let i = 0; i < coreCount; i++) {
      fibSphereDir(i, coreCount, phase, rng, 0.16, _dir);
      const spd = (78 + rng() * 20) * sc;
      emit(
        bx,
        by,
        bz,
        _dir.x * spd,
        _dir.y * spd + 6 * sc,
        _dir.z * spd,
        0.96,
        burstTime,
        2.5 + rng() * 0.45,
        16.0,
        5.4 * sc,
        r2,
        g2,
        b2,
        0.36,
        rt,
        gt,
        bt,
        SPARK_EFFECT.STROBE
      );
    }
    return;
  }

  // 4. SPLITTING CROSSETTE: bold comets that fly outward and simultaneously
  //    split mid-air into 4 perpendicular jewel mini-bursts!
  if (shell.type === 'crossette') {
    const parents = scaleCount(18);
    const splitDur = 0.62;
    const pDrag = 0.58;
    const pGrav = 18.0;
    const carried = (1 - Math.exp(-pDrag * splitDur)) / pDrag;
    const expD = Math.exp(-pDrag * splitDur);
    for (let i = 0; i < parents; i++) {
      fibSphereDir(i, parents, phase, rng, 0.14, _dir);
      const spd = (158 + rng() * 24) * sc;
      const vx = _dir.x * spd;
      const vy = _dir.y * spd + 18 * sc;
      const vz = _dir.z * spd;
      // Primary comet flying to split point
      emit(
        bx,
        by,
        bz,
        vx,
        vy,
        vz,
        pDrag,
        burstTime,
        splitDur,
        pGrav,
        7.2 * sc,
        r1,
        g1,
        b1,
        0.46,
        1.0,
        0.95,
        0.82,
        SPARK_EFFECT.BROCADE
      );
      // Exact analytical split position & residual velocity
      const sx = bx + vx * carried;
      const sy = by + vy * carried - 0.5 * pGrav * splitDur * splitDur;
      const sz = bz + vz * carried;
      const rvx = vx * expD * 0.32;
      const rvy = (vy * expD - pGrav * splitDur) * 0.32;
      const rvz = vz * expD * 0.32;

      // Crisp split flash right at each crossette break
      emit(
        sx,
        sy,
        sz,
        rvx,
        rvy,
        rvz,
        2.0,
        burstTime + splitDur,
        0.3,
        0,
        48 * sc,
        1.0,
        0.98,
        0.92,
        0,
        r2,
        g2,
        b2,
        SPARK_EFFECT.HALO
      );

      // Orthonormal tangent frame perpendicular to parent flight direction
      const ax = Math.abs(_dir.y) < 0.85 ? 0 : 1;
      const ay = Math.abs(_dir.y) < 0.85 ? 1 : 0;
      let tx = ay * _dir.z;
      let ty = -ax * _dir.z;
      let tz = ax * _dir.y - ay * _dir.x;
      const tLen = Math.hypot(tx, ty, tz) || 1;
      tx /= tLen;
      ty /= tLen;
      tz /= tLen;
      const ux = _dir.y * tz - _dir.z * ty;
      const uy = _dir.z * tx - _dir.x * tz;
      const uz = _dir.x * ty - _dir.y * tx;
      const spin = rng() * TAU;

      // 4 perpendicular daughter comets (classic 4-way crossette!)
      for (let d = 0; d < 4; d++) {
        const a = spin + d * (Math.PI * 0.5);
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const dSpd = (104 + rng() * 18) * sc;
        emit(
          sx,
          sy,
          sz,
          rvx + (tx * ca + ux * sa) * dSpd,
          rvy + (ty * ca + uy * sa) * dSpd + 6 * sc,
          rvz + (tz * ca + uz * sa) * dSpd,
          0.74,
          burstTime + splitDur,
          2.3 + rng() * 0.45,
          20.0,
          6.2 * sc,
          r2,
          g2,
          b2,
          0.56,
          r1,
          g1,
          b1,
          SPARK_EFFECT.CLEAN
        );
      }
    }
    return;
  }

  // 5. GOLDEN PALM + DRAGON-EGG CRACKLE CLOUD: thick arching golden fronds
  //    followed by a dense shimmering crackle-strobe canopy
  if (shell.type === 'crackle') {
    const fronds = Math.max(8, Math.round(15 * density));
    const perFrond = Math.max(2, Math.round(6 * density));
    for (let f = 0; f < fronds; f++) {
      // All round, more of them up than down, and each a tight sheaf of
      // comets with long tails that arch over together
      const a = f * GOLDEN_ANGLE + phase + (rng() - 0.5) * 0.3;
      const elev = 0.92 - ((f + 0.5) / fronds) * 1.35;
      const horiz = Math.sqrt(1 - elev * elev);
      const dx = Math.cos(a) * horiz;
      const dy = elev;
      const dz = Math.sin(a) * horiz;
      const reach = 172 + rng() * 26;
      for (let k = 0; k < perFrond; k++) {
        const u = (k + 1) / perFrond;
        const spd = reach * (0.76 + 0.24 * u) * sc;
        emit(
          bx,
          by,
          bz,
          dx * spd + (rng() - 0.5) * 9,
          dy * spd + (rng() - 0.5) * 9 + 20 * sc,
          dz * spd + (rng() - 0.5) * 9,
          0.7,
          burstTime,
          2.9 + u * 0.9,
          34.0,
          (5.0 + u * 2.4) * sc,
          1.0,
          0.82,
          0.4,
          1.25,
          1.0,
          0.5,
          0.16,
          SPARK_EFFECT.BROCADE
        );
      }
    }
    // Delayed shimmering dragon-egg crackle cloud synced to audio crackle pops
    const crackles = scaleCount(108);
    for (let i = 0; i < crackles; i++) {
      randomSphereDir(rng, _dir);
      const spd = (96 + rng() * 72) * sc;
      emit(
        bx,
        by,
        bz,
        _dir.x * spd,
        _dir.y * spd + 12 * sc,
        _dir.z * spd,
        1.02,
        burstTime + 0.24 + rng() * 0.34,
        2.3 + rng() * 0.75,
        18.0,
        5.6 * sc,
        r1,
        g1,
        b1,
        0.28,
        r2,
        g2,
        b2,
        SPARK_EFFECT.STROBE
      );
    }
    return;
  }

  // 6. DIAMOND STROBE / GHOST WAVE: huge shimmering sphere that bursts in vivid
  //    color and transforms into twinkling diamond fireflies
  if (shell.type === 'strobe') {
    const outer = scaleCount(172);
    for (let i = 0; i < outer; i++) {
      fibSphereDir(i, outer, phase, rng, 0.14, _dir);
      const spd = (150 + rng() * 26) * sc;
      emit(
        bx,
        by,
        bz,
        _dir.x * spd,
        _dir.y * spd + 14 * sc,
        _dir.z * spd,
        0.82,
        burstTime,
        3.4 + rng() * 0.85,
        18.0,
        5.8 * sc,
        r1,
        g1,
        b1,
        0.52,
        r2,
        g2,
        b2,
        SPARK_EFFECT.STROBE
      );
    }
    const pistil = scaleCount(52);
    for (let i = 0; i < pistil; i++) {
      fibSphereDir(i, pistil, phase + 1.4, rng, 0.16, _dir);
      const spd = (72 + rng() * 18) * sc;
      emit(
        bx,
        by,
        bz,
        _dir.x * spd,
        _dir.y * spd + 6 * sc,
        _dir.z * spd,
        1.0,
        burstTime,
        2.4 + rng() * 0.5,
        16.0,
        5.2 * sc,
        r2,
        g2,
        b2,
        0.34,
        rt,
        gt,
        bt,
        SPARK_EFFECT.CLEAN
      );
    }
    return;
  }

  // 7 & 8. CHRYSANTHEMUM & PEONY: lush Fibonacci-spaced jewel spheres with
  //        color-shifting tips, curved trails, and contrasting inner pistil
  const isChrys = shell.type === 'chrysanthemum';
  const outerCount = scaleCount(isChrys ? 178 : 158);
  const drag = isChrys ? 0.74 : 0.88;
  const lifeBase = isChrys ? 3.45 : 2.9;
  const trailDur = isChrys ? 1.05 : 0.3;
  const fx = isChrys ? SPARK_EFFECT.BROCADE : SPARK_EFFECT.CLEAN;

  for (let i = 0; i < outerCount; i++) {
    fibSphereDir(i, outerCount, phase, rng, 0.12, _dir);
    const spd = ((isChrys ? 162 : 148) + rng() * 24) * sc;
    emit(
      bx,
      by,
      bz,
      _dir.x * spd,
      _dir.y * spd + 14 * sc,
      _dir.z * spd,
      drag,
      burstTime,
      lifeBase + rng() * 0.72,
      20.0,
      (isChrys ? 5.8 : 6.2) * sc,
      r1,
      g1,
      b1,
      trailDur,
      rt,
      gt,
      bt,
      fx
    );
  }

  const pistilCount = scaleCount(62);
  for (let i = 0; i < pistilCount; i++) {
    fibSphereDir(i, pistilCount, phase + 1.2, rng, 0.16, _dir);
    const spd = (72 + rng() * 20) * sc;
    emit(
      bx,
      by,
      bz,
      _dir.x * spd,
      _dir.y * spd + 6 * sc,
      _dir.z * spd,
      1.0,
      burstTime,
      2.35 + rng() * 0.5,
      16.0,
      5.4 * sc,
      r2,
      g2,
      b2,
      isChrys ? 0.5 : 0.22,
      r1,
      g1,
      b1,
      SPARK_EFFECT.CLEAN
    );
  }
}

// Checks whether the player's vehicle is flying or driving right inside an
// active fireworks display (unlocks the 'grand_finale' achievement).
export function isInsideFireworkShow(show, showAge, px, py, pz) {
  if (!show) return false;
  if (showAge < show.firstBurstAt || showAge > show.lastBurstAt + 3.0) {
    return false;
  }
  const dx = px - show.site.x;
  const dz = pz - show.site.z;
  if (dx * dx + dz * dz > 340 * 340) return false;
  return py >= show.site.y - 15 && py <= show.site.y + 650;
}
