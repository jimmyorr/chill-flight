// --- FISHING: SPOTS, CATCHES, RIPPLES, AND STATE MACHINE ---
// Pure logic (no Three.js or DOM) shared by fishing.js and scripts/test-fishing.js.
// Finds three scenic spots per world seed (Pond, Pier, Fishing boat), runs the
// low-stress cast/wait/nibble/bite/reel loop, drives ambient underwater fish
// silhouettes, tracks analytic water ripples, and computes 4-point boat buoyancy.

export const FISHING_SPOTS = [
  {id: 'pond', name: 'Pond'},
  {id: 'pier', name: 'Pier'},
  {id: 'boat', name: 'Fishing boat'},
];

export const MAX_RIPPLES = 12;
export const RIPPLE_DURATION = 4.2; // seconds before a ring fully fades
export const CAST_RANGE = {MIN: 24, MAX: 148}; // units ahead of the angler
export const SPOT_CAST_MAX = {pond: 124, pier: 152, boat: 168};
export const CHARGE_RISE_TIME = 2.2; // seconds to rise smoothly 0% -> 100%
export const CAST_TAP_THRESHOLD = 0.22; // quick tap launches relaxed medium cast
export const CAST_FLIGHT_TIME = 1.05; // default flight duration (scales by distance)
export const LIFT_TIME = 0.35; // smooth lift-out after slow retrieve reaches dock
export const REEL_TIME = 1.35; // reference baseline
export const LANDING_LEAP_TIME = 0.56; // joyful 3D fish leap out of water into showcase
export const BITE_WINDOW = 5.2; // generous, low-stress hook window (seconds)
export const OVER_TENSION_ESCAPE_TIME = 1.45; // sustained redline before fighting fish slips hook
export const CATCH_DISMISS_GUARD = 0.45; // ignore accidental dismiss right at landing
export const CATCH_DISPLAY_TIME = 5.5; // chill-mode showcase display duration
export const SWIRL_RADIUS = 8.5; // bonus landing radius around a rising-fish swirl
export const SWIRL_LIFETIME = 16.0; // seconds a surface swirl stays active
export const INANIMATE_SHAPES = new Set([
  'boot',
  'bottle',
  'compass',
  'starfish',
]);

export const spotCastMax = (spotId) => SPOT_CAST_MAX[spotId] || CAST_RANGE.MAX;

/**
 * Samples terrain elevation along the aimed cast ray and returns the farthest
 * safe open-water cast distance (stopping cleanly short of any far shore).
 */
export function maxWaterCastDist(
  originX,
  originZ,
  angle,
  getElevation,
  waterLevel,
  maxDist = CAST_RANGE.MAX
) {
  if (!getElevation) return maxDist;
  const dx = Math.sin(angle);
  const dz = Math.cos(angle);
  let lastSafe = CAST_RANGE.MIN;
  for (let d = CAST_RANGE.MIN; d <= maxDist; d += 6) {
    const depth = waterLevel - getElevation(originX + dx * d, originZ + dz * d);
    if (depth < 0.75) {
      return Math.max(CAST_RANGE.MIN, lastSafe - 8);
    }
    lastSafe = d;
  }
  return maxDist;
}

export const castDistanceFor = (charge, maxDist = CAST_RANGE.MAX) =>
  CAST_RANGE.MIN + charge * Math.max(8, maxDist - CAST_RANGE.MIN);
export const castDurationFor = (charge, dist = null) => {
  const d = dist != null ? dist : castDistanceFor(charge);
  return 0.74 + Math.min(1, Math.max(0, d / 160)) * 0.84;
};
export const castArcHeightFor = (charge, dist = null) => {
  const d = dist != null ? dist : castDistanceFor(charge);
  return 7.5 + Math.min(1, Math.max(0, d / 160)) * 20.5;
};

// Lighthearted assortment of catches per spot. Every name and note is
// translated via t() at display time and checked by scripts/check-i18n.js.
export const FISHING_CATCHES = [
  // Pond
  {
    id: 'rainbow-trout',
    spot: 'pond',
    name: 'Rainbow trout',
    note: 'Shimmering pink stripe from the quiet shallows',
    shape: 'trout',
    minCm: 26,
    maxCm: 48,
    weight: 4,
    bites: 'rain',
    colors: {body: 0x6ea69e, belly: 0xeadfd0, accent: 0xe27c8c, fin: 0x4b7470},
  },
  {
    id: 'golden-carp',
    spot: 'pond',
    name: 'Golden carp',
    note: 'A warm flash of gold beneath the lily pads',
    shape: 'carp',
    minCm: 30,
    maxCm: 58,
    weight: 3,
    bites: 'low',
    colors: {body: 0xf09b36, belly: 0xffe5a8, accent: 0xd94b2b, fin: 0xf5be58},
  },
  {
    id: 'sunfish',
    spot: 'pond',
    name: 'Pond sunfish',
    note: 'Bright, round, and full of afternoon sunshine',
    shape: 'sunfish',
    minCm: 14,
    maxCm: 26,
    weight: 4,
    bites: 'day',
    colors: {body: 0x4c9e8a, belly: 0xf4c359, accent: 0xe06c3a, fin: 0x3b7a6b},
  },
  {
    id: 'painted-turtle',
    spot: 'pond',
    name: 'Painted turtle',
    note: 'Gave you a polite blink before paddling off',
    shape: 'turtle',
    minCm: 16,
    maxCm: 24,
    weight: 1.5,
    bites: 'day',
    colors: {body: 0x3e6b46, belly: 0xd6b868, accent: 0xd95f36, fin: 0x2d4e34},
  },
  {
    id: 'old-boot',
    spot: 'pond',
    name: 'Old rubber boot',
    note: 'Someone lost this seasons ago',
    shape: 'boot',
    minCm: 28,
    maxCm: 31,
    weight: 1.2,
    colors: {body: 0x4b5c49, belly: 0x2f362e, accent: 0xc9a84c, fin: 0x3a4638},
  },

  // Pier
  {
    id: 'silver-mackerel',
    spot: 'pier',
    name: 'Silver mackerel',
    note: 'Sleek coastal swimmer with tidal stripes',
    shape: 'sleek',
    minCm: 28,
    maxCm: 44,
    weight: 4,
    bites: 'rain',
    colors: {body: 0x5c89ad, belly: 0xe3edf5, accent: 0x294b6b, fin: 0x466d8c},
  },
  {
    id: 'red-snapper',
    spot: 'pier',
    name: 'Red snapper',
    note: 'Warm coral scales from right under the pilings',
    shape: 'snapper',
    minCm: 32,
    maxCm: 56,
    weight: 3.5,
    bites: 'night',
    colors: {body: 0xd9564a, belly: 0xf7cfc4, accent: 0xf29f6d, fin: 0xb33f36},
  },
  {
    id: 'sea-bass',
    spot: 'pier',
    name: 'Coastal sea bass',
    note: 'Calm cruiser along the harbor wall',
    shape: 'trout',
    minCm: 36,
    maxCm: 64,
    weight: 3.5,
    bites: 'low',
    colors: {body: 0x5d7a8a, belly: 0xdce6eb, accent: 0x3c525e, fin: 0x4a6370},
  },
  {
    id: 'starfish',
    spot: 'pier',
    name: 'Harbor starfish',
    note: 'Clung gently to the hook, returned to the tide',
    shape: 'starfish',
    minCm: 15,
    maxCm: 24,
    weight: 1.5,
    colors: {body: 0xe87b4b, belly: 0xf5b98e, accent: 0xf2a55c, fin: 0xc45c33},
  },
  {
    id: 'bottle-message',
    spot: 'pier',
    name: 'Message in a bottle',
    note: 'A tiny folded chart from a passing pilot',
    shape: 'bottle',
    minCm: 22,
    maxCm: 26,
    weight: 1.2,
    colors: {body: 0x4da68a, belly: 0xf0e1be, accent: 0x9c6e44, fin: 0x357d67},
  },

  // Fishing boat
  {
    id: 'bluefin-tuna',
    spot: 'boat',
    name: 'Bluefin tuna',
    note: 'Deep-sea silver arc from the open swell',
    shape: 'sleek',
    minCm: 55,
    maxCm: 98,
    weight: 3.5,
    bites: 'low',
    colors: {body: 0x2c568a, belly: 0xdce7f2, accent: 0xf2c94c, fin: 0x1d3b63},
  },
  {
    id: 'mahi-mahi',
    spot: 'boat',
    name: 'Mahi-mahi',
    note: 'Electric teal and gold in the sunlit waves',
    shape: 'mahi',
    minCm: 50,
    maxCm: 88,
    weight: 3.2,
    bites: 'day',
    colors: {body: 0x2cb59b, belly: 0xf5d451, accent: 0x3478d6, fin: 0x1f8a75},
  },
  {
    id: 'flying-fish',
    spot: 'boat',
    name: 'Flying fish',
    note: 'Broad winged fins built for skimming the swells',
    shape: 'flying',
    minCm: 24,
    maxCm: 38,
    weight: 3.5,
    bites: 'rain',
    colors: {body: 0x4a7fc4, belly: 0xe8f1fa, accent: 0x7bc8f2, fin: 0x62a4e0},
  },
  {
    id: 'lantern-squid',
    spot: 'boat',
    name: 'Lantern squid',
    note: 'Soft ocean-glow drifter of the deeper currents',
    shape: 'squid',
    minCm: 28,
    maxCm: 48,
    weight: 1.8,
    bites: 'night',
    colors: {body: 0xb874d9, belly: 0xf5d9ff, accent: 0x6ce8e0, fin: 0x8f52b0},
  },
  {
    id: 'brass-compass',
    spot: 'boat',
    name: 'Brass pocket compass',
    note: 'Still points faithfully toward the northern peaks',
    shape: 'compass',
    minCm: 10,
    maxCm: 12,
    weight: 1.2,
    colors: {body: 0xd6a647, belly: 0xf5ecd2, accent: 0xc94238, fin: 0xa67a29},
  },
];

// The big ones people talk about. Each day's world has one of them about, at
// its own spot, and only while its time lasts (`bites`). `rumour` is what
// someone at an airport may tell you of it (talkAbout in discoveries.js).
export const LEGENDS = [
  {
    id: 'grandfather-carp',
    spot: 'pond',
    name: 'Grandfather carp',
    note: 'Older than the pond itself, by the look it gave you',
    rumour:
      'They say a giant old carp lives in the fishing pond. It only shows itself when the sun is low.',
    shape: 'carp',
    minCm: 92,
    maxCm: 118,
    bites: 'low',
    colors: {body: 0xb9c4c9, belly: 0xf7f1dd, accent: 0xe8842c, fin: 0xd9a441},
  },
  {
    id: 'ghost-bass',
    spot: 'pier',
    name: 'Ghost bass',
    note: 'Pale as the moon on the water',
    rumour:
      'Something big and pale swims round the fishing pier today. It only comes up at night.',
    shape: 'trout',
    minCm: 98,
    maxCm: 126,
    bites: 'night',
    colors: {body: 0xdfe9f2, belly: 0xffffff, accent: 0x8fb8dd, fin: 0xb4cbe0},
  },
  {
    id: 'king-tuna',
    spot: 'boat',
    name: 'King tuna',
    note: 'It let you win, and it wanted you to know',
    rumour:
      'The king of the tuna is passing the fishing boat today. It feeds by day, and it is as long as a person.',
    shape: 'sleek',
    minCm: 150,
    maxCm: 188,
    bites: 'day',
    colors: {body: 0x1d2f5c, belly: 0xf3e2ad, accent: 0xffc93c, fin: 0xf0a92e},
  },
];
// How often it's the one that takes the hook, while it's about
export const LEGEND_CHANCE = 0.16;
/** The one that's about in the world of `seed`. */
export const legendOf = (seed) =>
  LEGENDS[Math.floor(makeFishingRng((seed | 0) ^ 0x1e6e2d)() * LEGENDS.length)];

// Deterministic PRNG (Mulberry32) so tests and world seeds stay reproducible
export function makeFishingRng(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- SPOT FINDING ---
const DIRS_8 = Array.from({length: 8}, (_, i) => {
  const a = (i / 8) * Math.PI * 2;
  return {yaw: a, dx: Math.sin(a), dz: Math.cos(a)};
});

// Whether it's water all the way out from (x, z) towards `yaw` and to either
// side of that, with no bar or island in it
function openWaterAhead(getElevation, x, z, yaw, waterLevel) {
  for (const [aside, far] of [
    [0, 560],
    [0.3, 500],
    [-0.3, 500],
    [0.62, 320],
    [-0.62, 320],
  ]) {
    const dx = Math.sin(yaw + aside);
    const dz = Math.cos(yaw + aside);
    for (let d = far; d >= 80; d -= 30) {
      if (waterLevel - getElevation(x + dx * d, z + dz * d) < 2.5) return false;
    }
  }
  return true;
}

function pickBestShoreSpot(getElevation, blocked, waterLevel, rng, opts) {
  const {
    xMin,
    xMax,
    zMin,
    zMax,
    step,
    wantSheltered,
    minWaterDepth,
    maxWaterDepth,
    avoid,
    clearAhead,
  } = opts;
  let best = null;
  let hits = 0;

  // Coarse grid with deterministic jitter so each seed picks distinct scenic spots
  for (let gx = xMin; gx <= xMax; gx += step) {
    for (let gz = zMin; gz <= zMax; gz += step) {
      const x = gx + (rng() - 0.5) * step * 0.65;
      const z = gz + (rng() - 0.5) * step * 0.65;
      if (avoid && Math.hypot(x - avoid.x, z - avoid.z) < 1200) continue;
      const h = getElevation(x, z);
      // Looking for land right near the shoreline
      if (h < waterLevel + 0.6 || h > waterLevel + 6.5) continue;

      // Test all 8 directions for the nicest stretch of water directly ahead
      for (const dir of DIRS_8) {
        const dNear =
          waterLevel - getElevation(x + dir.dx * 28, z + dir.dz * 28);
        if (dNear < 0.7) continue;
        const dMid =
          waterLevel - getElevation(x + dir.dx * 62, z + dir.dz * 62);
        if (dMid < minWaterDepth || (maxWaterDepth && dMid > maxWaterDepth)) {
          continue;
        }
        const dFar =
          waterLevel - getElevation(x + dir.dx * 115, z + dir.dz * 115);
        if (dFar < minWaterDepth * 0.8) continue;

        // Check left/right clearances at 45 units ahead so cast arc stays over water
        const sx = -dir.dz;
        const sz = dir.dx;
        const dLeft =
          waterLevel -
          getElevation(x + dir.dx * 45 + sx * 24, z + dir.dz * 45 + sz * 24);
        const dRight =
          waterLevel -
          getElevation(x + dir.dx * 45 - sx * 24, z + dir.dz * 45 - sz * 24);
        if (dLeft < 0.6 || dRight < 0.6) continue;

        // Keep gentle bank behind the angler
        const backH = getElevation(x - dir.dx * 16, z - dir.dz * 16);
        if (backH < waterLevel + 0.5 || backH > waterLevel + 16) continue;

        // Refine exact shoreline edge between (x, z) and 28 units ahead
        let lo = 0;
        let hi = 28;
        for (let k = 0; k < 5; k++) {
          const mid = (lo + hi) * 0.5;
          if (getElevation(x + dir.dx * mid, z + dir.dz * mid) > waterLevel) {
            lo = mid;
          } else {
            hi = mid;
          }
        }
        // Stand slightly back from the waterline on dry ground
        const stand = Math.max(0, lo - 4);
        const sx0 = x + dir.dx * stand;
        const sz0 = z + dir.dz * stand;
        const sh = getElevation(sx0, sz0);
        if (sh < waterLevel + 0.4 || sh > waterLevel + 5.5) continue;

        // Distinguish sheltered pond/cove vs. open coastal pier
        const dWide =
          waterLevel - getElevation(sx0 + dir.dx * 240, sz0 + dir.dz * 240);
        const dHorizon =
          waterLevel - getElevation(sx0 + dir.dx * 440, sz0 + dir.dz * 440);
        if (!wantSheltered && (dWide < 3.0 || dHorizon < 3.5)) continue;
        if (
          clearAhead &&
          !openWaterAhead(getElevation, sx0, sz0, dir.yaw, waterLevel)
        ) {
          continue;
        }

        if (blocked(sx0, sz0)) continue;

        const sideFarL =
          waterLevel -
          getElevation(
            sx0 + dir.dx * 150 + sx * 130,
            sz0 + dir.dz * 150 + sz * 130
          );
        const sideFarR =
          waterLevel -
          getElevation(
            sx0 + dir.dx * 150 - sx * 130,
            sz0 + dir.dz * 150 - sz * 130
          );

        let score;
        if (wantSheltered) {
          // Prefer a cozy enclosed pond/cove with visible far bank and mirrored peaks
          const farBank = dWide < 0 || dHorizon < 0 ? 4.0 : 0;
          const cozyFlanks =
            (sideFarL < 1 ? 1.5 : 0) + (sideFarR < 1 ? 1.5 : 0);
          const gentleDepth = 1.5 - Math.abs(dMid - 3.6) * 0.25;
          const gentleBank = 2.0 - Math.abs(sh - (waterLevel + 1.8)) * 0.4;
          const maxPeak = Math.max(
            getElevation(sx0 + dir.dx * 450, sz0 + dir.dz * 450),
            getElevation(sx0 + dir.dx * 750, sz0 + dir.dz * 750),
            getElevation(sx0 + dir.dx * 1100, sz0 + dir.dz * 1100)
          );
          const mountainBonus = Math.min(
            3.5,
            Math.max(0, maxPeak - (waterLevel + 28)) / 42
          );
          score =
            farBank + cozyFlanks + gentleDepth + gentleBank + mountainBonus;
        } else {
          // Pier: want open deeper coastal water ahead, clear horizon
          const openBonus =
            Math.min(dWide, 10) * 0.3 + Math.min(dHorizon, 10) * 0.35;
          const gentleBank = 2.5 - Math.abs(sh - (waterLevel + 1.6)) * 0.45;
          const broadBay =
            (sideFarL > 2.5 ? 1.2 : 0) + (sideFarR > 2.5 ? 1.2 : 0);
          score = openBonus + gentleBank + broadBay;
        }

        // Small deterministic tie-breaker
        score += rng() * 0.25;
        hits++;

        if (!best || score > best.score) {
          best = {
            x: sx0,
            y: sh,
            z: sz0,
            yaw: dir.yaw,
            shoreDist: lo - stand,
            waterDepth: dMid,
            score,
          };
        }
        const earlyTarget = wantSheltered ? 9.5 : 7.2;
        if (hits >= 10 && best.score >= earlyTarget) return best;
      }
    }
  }
  return best;
}

// How far the boat keeps from land (units), and how deep it is on the way
export const BOAT_OPEN = 520;
function openWaterRound(getElevation, x, z, waterLevel) {
  for (const [dist, deep, ways] of [
    [120, 5.5, 8],
    [BOAT_OPEN, 2, 16],
    [240, 4, 12],
    [380, 3, 16],
  ]) {
    for (let i = 0; i < ways; i++) {
      const a = (i / ways) * Math.PI * 2;
      const h = getElevation(x + Math.sin(a) * dist, z + Math.cos(a) * dist);
      if (waterLevel - h < deep) return false;
    }
  }
  return true;
}

function pickBestBoatSpot(getElevation, blocked, waterLevel, rng, bounds) {
  const {xMin, xMax, zMin, zMax, step} = bounds;
  let best = null;
  let hits = 0;
  for (let gx = xMin; gx <= xMax; gx += step) {
    for (let gz = zMin; gz <= zMax; gz += step) {
      const x = gx + (rng() - 0.5) * step * 0.6;
      const z = gz + (rng() - 0.5) * step * 0.6;
      const depth = waterLevel - getElevation(x, z);
      if (depth < 7.0) continue;

      if (blocked(x, z)) continue;
      // Nothing but water all around, well out past the longest cast
      if (!openWaterRound(getElevation, x, z, waterLevel)) continue;

      // Scenic view: the coast and its hills across the water
      let bestViewYaw = 0;
      let scenicScore = 0;
      for (const dir of DIRS_8) {
        let landSight = 0;
        for (const dist of [650, 850, 1100, 1450]) {
          const h = getElevation(x + dir.dx * dist, z + dir.dz * dist);
          if (h > waterLevel + 8) {
            landSight += Math.min(2.5, (h - waterLevel) / 45);
          }
        }
        const total = landSight + rng() * 0.2;
        if (total > scenicScore) {
          scenicScore = total;
          bestViewYaw = dir.yaw;
        }
      }

      const score = Math.min(depth, 14) * 0.2 + scenicScore + rng() * 0.2;
      hits++;
      if (!best || score > best.score) {
        best = {
          x,
          y: waterLevel,
          z,
          yaw: bestViewYaw,
          waterDepth: depth,
          score,
        };
      }
      if (hits >= 8 && best.score >= 5.5) return best;
    }
  }
  return best;
}

/**
 * Finds three scenic fishing spots (Pond, Pier, Fishing boat) for a given world
 * seed. Always returns all three spots with valid coordinates and facing yaw.
 */
export function findFishingSpots(getElevation, blocked, seed, waterLevel = 40) {
  const rng = makeFishingRng((seed | 0) ^ 0x5f1541);
  const safeBlocked = blocked || (() => false);

  // 1. Pond: quiet inland lake/cove in the temperate heartland / lake district
  let pond =
    pickBestShoreSpot(getElevation, safeBlocked, waterLevel, rng, {
      xMin: -5800,
      xMax: 2400,
      zMin: -6200,
      zMax: 4200,
      step: 560,
      wantSheltered: true,
      minWaterDepth: 1.4,
      maxWaterDepth: 9.5,
    }) ||
    pickBestShoreSpot(getElevation, safeBlocked, waterLevel, rng, {
      xMin: -8000,
      xMax: 5000,
      zMin: -8000,
      zMax: 6000,
      step: 620,
      wantSheltered: true,
      minWaterDepth: 1.0,
      maxWaterDepth: 15,
    });

  // 2. Pier: wooden dock along the coast/bay opening to deeper water
  const coast = {
    ...{xMin: -1200, xMax: 7600, zMin: -6400, zMax: 6400, step: 640},
    wantSheltered: false,
    minWaterDepth: 3.5,
    maxWaterDepth: 0,
    avoid: pond,
  };
  const farther = {xMin: -6000, xMax: 9500, zMin: -9000, zMax: 9000};
  let pier = null;
  for (const opts of [
    {...coast, clearAhead: true},
    {...coast, ...farther, step: 480, clearAhead: true},
    {...coast, ...farther, step: 720, minWaterDepth: 2.0},
  ]) {
    pier ??= pickBestShoreSpot(
      getElevation,
      safeBlocked,
      waterLevel,
      rng,
      opts
    );
  }

  // 3. Fishing boat: drifting gently out on open scenic coastal water
  let boat =
    pickBestBoatSpot(getElevation, safeBlocked, waterLevel, rng, {
      xMin: 1200,
      xMax: 10500,
      zMin: -6800,
      zMax: 6800,
      step: 780,
    }) ||
    pickBestBoatSpot(getElevation, safeBlocked, waterLevel, rng, {
      xMin: -9000,
      xMax: 12000,
      zMin: -10000,
      zMax: 10000,
      step: 680,
    });

  // Guaranteed safe fallbacks if a custom flat/ocean map leaves a search empty
  if (!pond) {
    pond = {
      x: -1200,
      y: Math.max(waterLevel + 1.5, getElevation(-1200, -1200)),
      z: -1200,
      yaw: 0.4,
      shoreDist: 6,
      waterDepth: 4,
    };
  }
  if (!pier) {
    pier = {
      x: 4200,
      y: Math.max(waterLevel + 1.5, getElevation(4200, 800)),
      z: 800,
      yaw: Math.PI * 0.5,
      shoreDist: 6,
      waterDepth: 6,
    };
  }
  if (!boat) {
    boat = {
      x: 7200,
      y: waterLevel,
      z: 1400,
      yaw: -Math.PI * 0.5,
      waterDepth: 10,
    };
  }

  return [
    {id: 'pond', name: 'Pond', ...pond},
    {id: 'pier', name: 'Pier', ...pier},
    {id: 'boat', name: 'Fishing boat', ...boat},
  ];
}

// --- HABITS ---
// Most fish bite best at one time of day, or in the rain (`bites` in the
// catches above). They still turn up now and then the rest of the time.
export const HABIT = {
  MORE: 3,
  LESS: 0.4,
  NIGHT: -0.04,
  LOW_SUN: 0.3,
  RAIN: 0.2,
};
// What it's like out: the time by the sun's height, and whether it rains
export function outNow(sunY, rain = 0) {
  return {
    time: sunY < HABIT.NIGHT ? 'night' : sunY < HABIT.LOW_SUN ? 'low' : 'day',
    rain: rain > HABIT.RAIN,
  };
}
export const FAIR_DAY = {time: 'day', rain: false};
export const bitesNow = (item, now) =>
  item.bites === 'rain' ? now.rain : item.bites === now.time;
const habitWeight = (item, now) =>
  !item.bites ? 1 : bitesNow(item, now) ? HABIT.MORE : HABIT.LESS;

// --- CATCH PICKER & JOURNAL ---
// (`now` as from outNow, with the day's `legend` if it's to be about)
export function pickCatch(
  spotId,
  now = FAIR_DAY,
  rng = Math.random,
  sizeBias = false
) {
  const {legend} = now;
  if (
    legend?.spot === spotId &&
    bitesNow(legend, now) &&
    rng() < LEGEND_CHANCE
  ) {
    const {minCm, maxCm} = legend;
    return {
      ...legend,
      sizeCm: Math.round(minCm + rng() * (maxCm - minCm)),
      isLegend: true,
    };
  }
  const pool = FISHING_CATCHES.filter((c) => c.spot === spotId);
  const list = pool.length ? pool : FISHING_CATCHES;
  let total = 0;
  const weights = list.map((item) => {
    const w = item.weight * habitWeight(item, now);
    total += w;
    return w;
  });
  let roll = rng() * total;
  let chosen = list[list.length - 1];
  for (let i = 0; i < list.length; i++) {
    roll -= weights[i];
    if (roll <= 0) {
      chosen = list[i];
      break;
    }
  }
  const sizeRoll = sizeBias ? Math.max(rng(), rng()) : rng();
  const sizeCm = Math.round(
    chosen.minCm + sizeRoll * (chosen.maxCm - chosen.minCm)
  );
  return {
    ...chosen,
    sizeCm,
  };
}

export function computeFightTier(item) {
  if (!item) return {tier: 1, inanimate: false};
  if (item.isLegend) return {tier: 2, inanimate: false};
  if (INANIMATE_SHAPES.has(item.shape)) return {tier: 0, inanimate: true};
  if (item.shape === 'turtle' || item.sizeCm < 28) {
    return {tier: 0, inanimate: false};
  }
  const span = Math.max(1, item.maxCm - item.minCm);
  const sizeRatio = (item.sizeCm - item.minCm) / span;
  if (
    item.id === 'golden-carp' ||
    item.id === 'sea-bass' ||
    item.id === 'bluefin-tuna' ||
    item.id === 'mahi-mahi' ||
    sizeRatio >= 0.75
  ) {
    return {tier: 2, inanimate: false};
  }
  return {tier: 1, inanimate: false};
}

export function recordCatch(log, item, kept = false) {
  const prev = log[item.id];
  const isNewSpecies = !prev;
  const prevBestCm = prev ? prev.bestCm : 0;
  const isNewBest = !isNewSpecies && item.sizeCm > prevBestCm;
  log[item.id] = {
    count: (prev ? prev.count : 0) + 1,
    bestCm: Math.max(prevBestCm, item.sizeCm),
    keptCount: (prev ? prev.keptCount : 0) + (kept ? 1 : 0),
  };
  return {isNewSpecies, isNewBest, prevBestCm, kept};
}

// The journal as it was saved, leaving out anything that doesn't make sense
export function readJournal(saved) {
  const journal = {};
  for (const {id, minCm, maxCm} of [...FISHING_CATCHES, ...LEGENDS]) {
    const {count, bestCm, keptCount} = saved?.[id] ?? {};
    if (!(count >= 1) || !(bestCm >= minCm && bestCm <= maxCm)) continue;
    journal[id] = {
      count: Math.floor(count),
      bestCm,
      keptCount: keptCount >= 0 ? Math.floor(keptCount) : 0,
    };
  }
  return journal;
}

/** How many of the ordinary kinds are in it. */
export const kindsFound = (journal) =>
  FISHING_CATCHES.filter(({id}) => journal[id]).length;

// --- ANALYTIC WATER RIPPLES ---
export function createRipples() {
  return {
    items: Array.from({length: MAX_RIPPLES}, () => ({
      x: 0,
      z: 0,
      start: -999,
      amp: 0,
    })),
    next: 0,
  };
}

export function spawnRipple(ripples, x, z, time, amp = 1.0) {
  const slot = ripples.items[ripples.next];
  slot.x = x;
  slot.z = z;
  slot.start = time;
  slot.amp = amp;
  ripples.next = (ripples.next + 1) % MAX_RIPPLES;
  return slot;
}

// --- 4-POINT SWELL BUOYANCY ---
export function boatBuoyancy(x, z, yaw, t, halfLen, halfWid, swellFn) {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const bow = swellFn(x + sin * halfLen, z + cos * halfLen, t);
  const stern = swellFn(x - sin * halfLen, z - cos * halfLen, t);
  const port = swellFn(x + cos * halfWid, z - sin * halfWid, t);
  const stbd = swellFn(x - cos * halfWid, z + sin * halfWid, t);
  const y = (bow + stern + port + stbd) * 0.25;
  const pitch = Math.atan2(bow - stern, halfLen * 2);
  const roll = Math.atan2(port - stbd, halfWid * 2);
  return {y, pitch, roll};
}

// --- AMBIENT UNDERWATER FISH ---
export function createAmbientFish(count = 6, rng = Math.random) {
  return Array.from({length: count}, (_, i) => ({
    angle: (i / count) * Math.PI * 2 + rng() * 0.5,
    radius: 18 + rng() * 34,
    speed: (0.12 + rng() * 0.14) * (rng() < 0.5 ? 1 : -1),
    depth: 1.4 + rng() * 2.2,
    size: 0.75 + rng() * 0.55,
    x: 0,
    z: 0,
    heading: 0,
    curious: false,
    wiggle: rng() * Math.PI * 2,
  }));
}

function wrapAngleDelta(diff) {
  let d = diff;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function stepAmbientFish(
  fishList,
  delta,
  centerX,
  centerZ,
  aheadX,
  aheadZ,
  bobber = null,
  swirls = null
) {
  // Choose one fish closest to the bobber to slowly investigate when waiting
  let curiousIdx = -1;
  if (bobber && bobber.active) {
    let bestD = Infinity;
    for (let i = 0; i < fishList.length; i++) {
      const f = fishList[i];
      const d = Math.hypot(f.x - bobber.x, f.z - bobber.z);
      if (d < bestD) {
        bestD = d;
        curiousIdx = i;
      }
    }
  }

  const baseX = centerX + aheadX * 48;
  const baseZ = centerZ + aheadZ * 48;

  for (let i = 0; i < fishList.length; i++) {
    const f = fishList[i];
    f.curious = i === curiousIdx;
    f.wiggle += delta * (f.curious ? 5.2 : 3.2);
    f.angle += f.speed * delta;

    let targetX = baseX + Math.cos(f.angle) * f.radius;
    let targetZ =
      baseZ + Math.sin(f.angle) * f.radius * 0.72 + Math.sin(f.angle * 2) * 4;

    if (f.curious && bobber) {
      // Approach close to the bobber; touch it on nibble/bite
      const standOff = bobber.biting ? 1.2 : bobber.retrieving ? 3.2 : 5.5;
      const toX = f.x - bobber.x;
      const toZ = f.z - bobber.z;
      const dist = Math.hypot(toX, toZ) || 1;
      targetX = bobber.x + (toX / dist) * standOff;
      targetZ = bobber.z + (toZ / dist) * standOff;
    } else if (
      swirls &&
      swirls.length > 0 &&
      i === (curiousIdx === 0 ? 1 : 0)
    ) {
      // Keep one fish gently circling beneath an active rising-fish swirl
      const sw = swirls[0];
      targetX = sw.x + Math.cos(f.angle * 1.4) * 4.5;
      targetZ = sw.z + Math.sin(f.angle * 1.4) * 4.5;
    }

    if (f.x === 0 && f.z === 0) {
      f.x = targetX;
      f.z = targetZ;
    } else {
      const rate = Math.min(1, delta * (f.curious ? 1.45 : 1.1));
      const nx = f.x + (targetX - f.x) * rate;
      const nz = f.z + (targetZ - f.z) * rate;
      const vx = nx - f.x;
      const vz = nz - f.z;
      if (vx * vx + vz * vz > 1e-6) {
        const desired = Math.atan2(vx, vz);
        f.heading +=
          wrapAngleDelta(desired - f.heading) * Math.min(1, delta * 5);
      }
      f.x = nx;
      f.z = nz;
    }
  }
}

// --- RISING-FISH SURFACE SWIRLS ---
export function spawnSwirl(fs, originX, originZ, yaw, maxDist = null) {
  // Always keep swirls strictly inside the castable water cone
  const aimOffset = (fs.rng() - 0.5) * 0.76; // within +/-0.38 rad
  const angle = yaw + aimOffset;
  const ceiling =
    typeof maxDist === 'function'
      ? maxDist(angle)
      : maxDist || spotCastMax(fs.spotId);
  const far = Math.max(CAST_RANGE.MIN + 8, Math.min(ceiling * 0.84, 118));
  const dist =
    CAST_RANGE.MIN + 4 + fs.rng() * Math.max(8, far - (CAST_RANGE.MIN + 4));
  const swirl = {
    x: originX + Math.sin(angle) * dist,
    z: originZ + Math.cos(angle) * dist,
    aimOffset,
    dist,
    age: 0,
    life: SWIRL_LIFETIME,
    pulseTimer: 0,
  };
  fs.swirls.push(swirl);
  if (fs.swirls.length > 2) fs.swirls.shift();
  return swirl;
}

export function stepSwirls(fs, delta, originX, originZ, yaw, maxDist = null) {
  const pulsed = [];
  for (let i = fs.swirls.length - 1; i >= 0; i--) {
    const sw = fs.swirls[i];
    sw.age += delta;
    if (sw.age >= sw.life) {
      fs.swirls.splice(i, 1);
      continue;
    }
    sw.pulseTimer -= delta;
    if (sw.pulseTimer <= 0) {
      sw.pulseTimer = 2.6;
      pulsed.push(sw);
    }
  }
  fs.nextSwirlIn -= delta;
  if (fs.nextSwirlIn <= 0 && fs.swirls.length < 2) {
    fs.nextSwirlIn = 10 + fs.rng() * 6;
    const sw = spawnSwirl(fs, originX, originZ, yaw, maxDist);
    sw.pulseTimer = 2.6;
    pulsed.push(sw);
  }
  return pulsed;
}

export function findNearSwirl(swirls, x, z, radius = SWIRL_RADIUS) {
  for (const sw of swirls) {
    if (Math.hypot(sw.x - x, sw.z - z) <= radius) return sw;
  }
  return null;
}

// --- CHILL FISHING STATE MACHINE ---
export function createFishingState(
  spotId = 'pond',
  seed = 1,
  sharedLog = null
) {
  return {
    spotId,
    // 'idle' | 'charging' | 'casting' | 'waiting' | 'lifting' | 'bite' | 'reeling' | 'landing' | 'caught'
    phase: 'idle',
    time: 0,
    phaseTime: 0,
    chargePhase: 0,
    charge: 0,
    castDist: 56,
    castDuration: CAST_FLIGHT_TIME,
    castArcHeight: 14,
    castAimOffset: 0, // radians left/right from center
    bobber: {
      x: 0,
      y: 0,
      z: 0,
      startX: 0,
      startZ: 0,
      targetX: 0,
      targetZ: 0,
      hookX: 0,
      hookZ: 0,
      liftX: 0,
      liftZ: 0,
    },
    actionHeld: false,
    isRetrieving: false,
    retrieveHoldTime: 0,
    inSwirl: false,
    waitDuration: 5.5,
    waitElapsed: 0,
    nibblesLeft: 1,
    nextNibbleAt: 3.0,
    teaseStrikeTimer: 0,
    hookedCatch: null,
    fightTier: 1,
    isInanimate: false,
    reelProgress: 0,
    fishEffort: 'resting', // 'resting' | 'pulling'
    effortTimer: 1.35,
    tension: 0,
    overTensionTime: 0,
    fishSway: 0,
    swayDir: 1,
    dragSlipping: false,
    chillMode: false,
    chillTimer: 0,
    lastCatch: null,
    lastCatchMeta: null,
    caughtCount: 0,
    basket: [], // recent catches (most recent first)
    log: sharedLog || {}, // session species log: id -> {count, bestCm, keptCount}
    swirls: [],
    nextSwirlIn: 3.5,
    rng: makeFishingRng((seed | 0) ^ 0x2f15a7),
  };
}

export function setActionHeld(fs, held) {
  fs.actionHeld = Boolean(held);
}

export function startCharge(fs) {
  if (fs.phase !== 'idle') return false;
  fs.phase = 'charging';
  fs.phaseTime = 0;
  fs.chargePhase = 0;
  fs.charge = 0;
  fs.actionHeld = true;
  return true;
}

export function releaseCast(fs, originX, originZ, yaw, waterY, maxDist = null) {
  if (fs.phase === 'idle') {
    fs.charge = 0.52;
  } else if (fs.phase === 'charging') {
    // Quick tap (< 0.22s) launches a relaxed medium cast effortlessly
    if (fs.phaseTime < CAST_TAP_THRESHOLD) {
      fs.charge = 0.52;
    }
  } else {
    return false;
  }
  const castYaw = yaw + fs.castAimOffset;
  const ceiling =
    typeof maxDist === 'function'
      ? maxDist(castYaw)
      : maxDist || spotCastMax(fs.spotId);
  const dist = castDistanceFor(fs.charge, ceiling);
  fs.castDist = dist;
  fs.castDuration = castDurationFor(fs.charge, dist);
  fs.castArcHeight = castArcHeightFor(fs.charge, dist);
  fs.bobber.startX = originX;
  fs.bobber.startZ = originZ;
  fs.bobber.targetX = originX + Math.sin(castYaw) * dist;
  fs.bobber.targetZ = originZ + Math.cos(castYaw) * dist;
  fs.bobber.x = originX;
  fs.bobber.y = waterY + 6;
  fs.bobber.z = originZ;
  fs.inSwirl = false;
  fs.actionHeld = false;
  fs.isRetrieving = false;
  fs.retrieveHoldTime = 0;
  fs.phase = 'casting';
  fs.phaseTime = 0;
  return true;
}

function beginReeling(fs, now) {
  const hookDist = Math.hypot(
    fs.bobber.startX - fs.bobber.x,
    fs.bobber.startZ - fs.bobber.z
  );
  fs.hookDist = hookDist;
  const catchItem = pickCatch(
    fs.spotId,
    now,
    fs.rng,
    fs.inSwirl || hookDist >= 85
  );
  const {tier, inanimate} = computeFightTier(catchItem);
  fs.hookedCatch = catchItem;
  fs.fightTier = tier;
  fs.isInanimate = inanimate;
  fs.reelProgress = 0;
  fs.fishEffort = 'resting';
  fs.effortTimer = inanimate ? 99 : 1.35 + fs.rng() * 0.45;
  fs.tension = 0.22;
  fs.overTensionTime = 0;
  fs.fishSway = 0;
  fs.swayDir = fs.rng() < 0.5 ? -1 : 1;
  fs.dragSlipping = false;
  fs.teaseStrikeTimer = 0;
  fs.bobber.hookX = fs.bobber.x;
  fs.bobber.hookZ = fs.bobber.z;
  fs.phase = 'reeling';
  fs.phaseTime = 0;
}

export function pullLine(fs, now = FAIR_DAY) {
  if (fs.phase === 'bite') {
    beginReeling(fs, now);
    return 'hooked';
  }
  if (fs.phase === 'waiting') {
    // Slow manual retrieve: holding glides bobber in; never snaps instantly
    fs.actionHeld = true;
    fs.isRetrieving = true;
    return 'retrieving';
  }
  return null;
}

export function dismissCatch(fs, action = 'keep', force = false) {
  if (fs.phase !== 'caught') return null;
  if (!force && fs.phaseTime < CATCH_DISMISS_GUARD) return null;
  const kept = action !== 'release';
  if (kept && fs.lastCatch && fs.log[fs.lastCatch.id]) {
    fs.log[fs.lastCatch.id].keptCount++;
  }
  if (fs.lastCatchMeta) {
    fs.lastCatchMeta.kept = kept;
  }
  fs.phase = 'idle';
  fs.phaseTime = 0;
  fs.chillTimer = 0;
  fs.actionHeld = false;
  return kept ? 'kept' : 'released';
}

/**
 * Advances the fishing state machine by `delta` seconds and returns a list of
 * discrete events so fishing.js can trigger ripples, audio, and haptics:
 *   'auto_cast' | 'landed' | 'swirl_hit' | 'nibble' | 'bite' | 'swam_away'
 *   | 'lift' | 'retrieved' | 'hooked' | 'fish_pull' | 'fish_rest'
 *   | 'landing' | 'caught' | 'kept'
 */
export function stepFishing(
  fs,
  delta,
  now = FAIR_DAY,
  castOrigin = null,
  castYaw = 0,
  waterY = 40,
  maxDist = null
) {
  const events = [];
  fs.time += delta;
  fs.phaseTime += delta;

  if (fs.phase === 'idle') {
    if (fs.chillMode && castOrigin) {
      fs.chillTimer += delta;
      if (fs.chillTimer >= 1.6) {
        fs.chillTimer = 0;
        if (fs.swirls.length > 0) {
          const sw = fs.swirls[0];
          fs.castAimOffset = Math.max(-0.42, Math.min(0.42, sw.aimOffset));
          const ceiling =
            typeof maxDist === 'function'
              ? maxDist(castYaw + fs.castAimOffset)
              : maxDist || spotCastMax(fs.spotId);
          fs.charge = Math.max(
            0.05,
            Math.min(
              0.98,
              (sw.dist - CAST_RANGE.MIN) / Math.max(8, ceiling - CAST_RANGE.MIN)
            )
          );
        } else {
          fs.castAimOffset = (fs.rng() - 0.5) * 0.36;
          fs.charge = 0.42 + fs.rng() * 0.44;
        }
        fs.phase = 'charging';
        fs.phaseTime = CAST_TAP_THRESHOLD + 0.1;
        releaseCast(fs, castOrigin.x, castOrigin.z, castYaw, waterY, maxDist);
        events.push('auto_cast');
      }
    }
  } else if (fs.phase === 'charging') {
    // Smooth breathing raised-cosine cycle: 2.2s rise, 2.2s ease back down
    fs.chargePhase += delta * (Math.PI / CHARGE_RISE_TIME);
    fs.charge = 0.5 - 0.5 * Math.cos(fs.chargePhase);
  } else if (fs.phase === 'casting') {
    const u = Math.min(1, fs.phaseTime / Math.max(0.1, fs.castDuration));
    const uHoriz = 1 - Math.pow(1 - u, 1.35);
    fs.bobber.x =
      fs.bobber.startX + (fs.bobber.targetX - fs.bobber.startX) * uHoriz;
    fs.bobber.z =
      fs.bobber.startZ + (fs.bobber.targetZ - fs.bobber.startZ) * uHoriz;
    if (u >= 1) {
      fs.phase = 'waiting';
      fs.phaseTime = 0;
      fs.waitElapsed = 0;
      fs.isRetrieving = false;
      fs.retrieveHoldTime = 0;
      fs.teaseStrikeTimer = 0;
      const hitSwirl = findNearSwirl(fs.swirls, fs.bobber.x, fs.bobber.z);
      fs.inSwirl = Boolean(hitSwirl);
      const baseWait = 4.5 + fs.rng() * 4.0;
      fs.waitDuration = fs.inSwirl ? baseWait * 0.55 : baseWait;
      fs.nibblesLeft = 1 + (fs.rng() < 0.55 ? 1 : 0);
      fs.nextNibbleAt = fs.waitDuration * (0.45 + fs.rng() * 0.2);
      events.push('landed');
      if (fs.inSwirl) events.push('swirl_hit');
    }
  } else if (fs.phase === 'waiting') {
    const retrieving = !fs.chillMode && fs.actionHeld;
    fs.isRetrieving = retrieving;
    if (retrieving) {
      fs.retrieveHoldTime += delta;
      const ramp = Math.min(1, Math.max(0, (fs.retrieveHoldTime - 0.5) / 0.9));
      const speed = 13.5 + ramp * 15.5; // 13.5 -> 29 u/s for smooth long retrieves
      const dx = fs.bobber.startX - fs.bobber.x;
      const dz = fs.bobber.startZ - fs.bobber.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= 8.0) {
        fs.bobber.liftX = fs.bobber.x;
        fs.bobber.liftZ = fs.bobber.z;
        fs.phase = 'lifting';
        fs.phaseTime = 0;
        fs.isRetrieving = false;
        fs.actionHeld = false;
        events.push('lift');
        return events;
      }
      const step = Math.min(dist - 7.8, speed * delta);
      if (step > 0 && dist > 0.01) {
        fs.bobber.x += (dx / dist) * step;
        fs.bobber.z += (dz / dist) * step;
      }
      // Slowly working the lure across the water entices curious fish (1.7x)
      fs.waitElapsed += delta * 1.7;
    } else {
      fs.retrieveHoldTime = Math.max(0, fs.retrieveHoldTime - delta * 2.5);
      fs.waitElapsed += delta;
    }

    if (fs.nibblesLeft > 0 && fs.waitElapsed >= fs.nextNibbleAt) {
      fs.nibblesLeft--;
      fs.nextNibbleAt =
        fs.waitElapsed +
        Math.max(0.85, (fs.waitDuration - fs.waitElapsed) * 0.55);
      events.push('nibble');
    }
    if (fs.waitElapsed >= fs.waitDuration) {
      fs.phase = 'bite';
      fs.phaseTime = 0;
      fs.isRetrieving = false;
      // If a bite hits while actively retrieving the lure, reward with a crisp strike
      fs.teaseStrikeTimer = retrieving ? 0.2 : 0;
      events.push('bite');
    }
  } else if (fs.phase === 'lifting') {
    const u = Math.min(1, fs.phaseTime / LIFT_TIME);
    fs.bobber.x = fs.bobber.liftX + (fs.bobber.startX - fs.bobber.liftX) * u;
    fs.bobber.z = fs.bobber.liftZ + (fs.bobber.startZ - fs.bobber.liftZ) * u;
    if (u >= 1) {
      fs.phase = 'idle';
      fs.phaseTime = 0;
      events.push('retrieved');
    }
  } else if (fs.phase === 'bite') {
    if (fs.teaseStrikeTimer > 0) {
      fs.teaseStrikeTimer -= delta;
      if (fs.teaseStrikeTimer <= 0) {
        beginReeling(fs, now);
        events.push('hooked');
      }
    } else if (fs.chillMode && fs.phaseTime >= 0.85) {
      beginReeling(fs, now);
      events.push('hooked');
    } else if (fs.phaseTime >= BITE_WINDOW) {
      // Chill: the fish gently swims off and another comes along soon
      fs.phase = 'waiting';
      fs.phaseTime = 0;
      fs.waitElapsed = 0;
      fs.waitDuration = 4.0 + fs.rng() * 3.8;
      fs.nibblesLeft = 1;
      fs.nextNibbleAt = fs.waitDuration * 0.55;
      events.push('swam_away');
    }
  } else if (fs.phase === 'reeling') {
    const pullingNow = fs.chillMode
      ? fs.fishEffort === 'resting'
      : fs.actionHeld;

    if (!fs.isInanimate) {
      if (fs.fishEffort === 'resting') {
        fs.effortTimer -= delta;
        if (fs.effortTimer <= 0 && fs.reelProgress < 0.88) {
          fs.fishEffort = 'pulling';
          fs.effortTimer = 1.2 + fs.rng() * 0.6;
          fs.swayDir = fs.rng() < 0.5 ? -1 : 1;
          events.push('fish_pull');
        }
      } else {
        // Easing off tires the fish ~2.5x faster than brute-forcing against its pull
        fs.effortTimer -= delta * (pullingNow ? 0.65 : 1.6);
        if (fs.effortTimer <= 0) {
          fs.fishEffort = 'resting';
          fs.effortTimer = 1.8 + fs.rng() * 0.8;
          events.push('fish_rest');
        }
      }
    }

    const distFactor = Math.max(
      0.58,
      Math.min(1.62, Math.sqrt((fs.hookDist || 64) / 64))
    );
    const baseRate =
      (fs.isInanimate ? 0.42 : [0.38, 0.3, 0.23][fs.fightTier] || 0.3) /
      distFactor;

    if (fs.fishEffort === 'resting') {
      fs.dragSlipping = false;
      fs.overTensionTime = Math.max(0, fs.overTensionTime - delta * 2.5);
      if (pullingNow) {
        fs.reelProgress = Math.min(1, fs.reelProgress + baseRate * delta);
        fs.tension = Math.min(0.45, fs.tension + delta * 0.4);
      } else {
        fs.tension = Math.max(0.12, fs.tension - delta * 0.7);
      }
      fs.fishSway += (0 - fs.fishSway) * Math.min(1, delta * 3.2);
    } else {
      const targetSway = fs.swayDir * (3.8 + fs.fightTier * 1.4);
      fs.fishSway += (targetSway - fs.fishSway) * Math.min(1, delta * 2.6);
      if (pullingNow) {
        fs.tension = Math.min(1, fs.tension + delta * 0.55);
        if (fs.tension > 0.72) {
          // Drag clutch slips and strips line back; sustained redline on
          // fighting fish (tier >= 1) lets the fish gently slip the hook
          fs.dragSlipping = true;
          fs.reelProgress = Math.max(0.06, fs.reelProgress - delta * 0.12);
          if (!fs.isInanimate && fs.fightTier >= 1 && fs.tension >= 0.98) {
            fs.overTensionTime += delta;
            if (fs.overTensionTime >= OVER_TENSION_ESCAPE_TIME) {
              fs.phase = 'idle';
              fs.phaseTime = 0;
              fs.hookedCatch = null;
              fs.tension = 0;
              fs.overTensionTime = 0;
              fs.dragSlipping = false;
              fs.actionHeld = false;
              fs.chillTimer = 0;
              events.push('escaped');
              return events;
            }
          }
        } else {
          fs.dragSlipping = false;
          fs.overTensionTime = Math.max(0, fs.overTensionTime - delta * 1.2);
          fs.reelProgress = Math.min(
            1,
            fs.reelProgress + baseRate * 0.22 * delta
          );
        }
      } else {
        fs.dragSlipping = false;
        fs.tension = Math.max(0, fs.tension - delta * 1.1);
        fs.overTensionTime = Math.max(0, fs.overTensionTime - delta * 2.2);
      }
    }

    // Move bobber smoothly toward cast origin with perpendicular fish fight sway
    const dx = fs.bobber.startX - fs.bobber.hookX;
    const dz = fs.bobber.startZ - fs.bobber.hookZ;
    const lineLen = Math.hypot(dx, dz) || 1;
    const perpX = -dz / lineLen;
    const perpZ = dx / lineLen;
    const swayScale = Math.sin(fs.reelProgress * Math.PI);
    const easeP = fs.reelProgress;
    fs.bobber.x =
      fs.bobber.hookX + dx * easeP + perpX * fs.fishSway * swayScale;
    fs.bobber.z =
      fs.bobber.hookZ + dz * easeP + perpZ * fs.fishSway * swayScale;

    if (fs.reelProgress >= 1) {
      fs.phase = 'landing';
      fs.phaseTime = 0;
      fs.tension = 0;
      fs.dragSlipping = false;
      fs.actionHeld = false;
      events.push('landing');
    }
  } else if (fs.phase === 'landing') {
    if (fs.phaseTime >= LANDING_LEAP_TIME) {
      const catchItem =
        fs.hookedCatch || pickCatch(fs.spotId, now, fs.rng, fs.inSwirl);
      fs.lastCatch = catchItem;
      fs.caughtCount++;
      fs.basket.unshift(catchItem);
      if (fs.basket.length > 24) fs.basket.length = 24;
      fs.lastCatchMeta = recordCatch(fs.log, catchItem, false);
      fs.hookedCatch = null;
      fs.phase = 'caught';
      fs.phaseTime = 0;
      events.push('caught');
    }
  } else if (fs.phase === 'caught') {
    // Manual mode waits indefinitely for user dismissal; Chill mode advances calmly
    if (fs.chillMode && fs.phaseTime >= CATCH_DISPLAY_TIME) {
      dismissCatch(fs, 'keep', true);
      events.push('kept');
    }
  }

  return events;
}
