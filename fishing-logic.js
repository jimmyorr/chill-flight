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
export const BITE_WINDOW = 4.8; // generous, low-stress hook window (seconds)
export const SHARP_HOOK_WINDOW = 1.15; // crisp reaction window for sharp-hook boost
export const FISH_LEAP_DURATION = 0.78; // mid-fight airborne breach duration
export const OVER_TENSION_ESCAPE_TIME = 0.95; // sustained redline before fighting fish slips hook
export const CATCH_DISMISS_GUARD = 0.45; // ignore accidental dismiss right at landing
export const CATCH_DISPLAY_TIME = 5.5; // chill-mode showcase display duration
export const SWIRL_RADIUS = 10.5; // bonus landing radius around a rising-fish swirl
export const SIGHT_CAST_RADIUS = 14.0; // landing near a cruising fish hooks its attention fast
export const BOIL_RADIUS = 30.0; // radius of a pelican pelagic feeding boil
export const SWIRL_LIFETIME = 16.0; // seconds a surface swirl stays active
export const TROPHY_RATIO = 0.85; // top 15% of a species' size span earns Trophy badge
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
// `zone`: preferred habitat ('shallow' | 'mid' | 'deep' | 'boil')
// `style`: fight personality ('dart' | 'heavy' | 'pulse' | 'steady')
export const FISHING_CATCHES = [
  // Pond
  {
    id: 'rainbow-trout',
    spot: 'pond',
    name: 'Rainbow trout',
    note: 'Shimmering pink stripe from the quiet shallows',
    shape: 'trout',
    zone: 'mid',
    style: 'dart',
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
    zone: 'mid',
    style: 'heavy',
    minCm: 30,
    maxCm: 58,
    weight: 3,
    bites: 'low',
    colors: {body: 0xf09b36, belly: 0xffe5a8, accent: 0xd94b2b, fin: 0xf5be58},
  },
  {
    id: 'largemouth-bass',
    spot: 'pond',
    name: 'Largemouth bass',
    note: 'Lurked in the cool shade beside the lily pads',
    shape: 'trout',
    zone: 'shallow',
    style: 'dart',
    minCm: 32,
    maxCm: 62,
    weight: 3.2,
    bites: 'low',
    colors: {body: 0x4c7848, belly: 0xe8eed8, accent: 0x263f26, fin: 0x3a5e38},
  },
  {
    id: 'sunfish',
    spot: 'pond',
    name: 'Pond sunfish',
    note: 'Bright, round, and full of afternoon sunshine',
    shape: 'sunfish',
    zone: 'shallow',
    style: 'pulse',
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
    zone: 'shallow',
    style: 'steady',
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
    zone: 'deep',
    style: 'steady',
    minCm: 28,
    maxCm: 31,
    weight: 1.0,
    colors: {body: 0x4b5c49, belly: 0x2f362e, accent: 0xc9a84c, fin: 0x3a4638},
  },

  // Pier
  {
    id: 'silver-mackerel',
    spot: 'pier',
    name: 'Silver mackerel',
    note: 'Sleek coastal swimmer with tidal stripes',
    shape: 'sleek',
    zone: 'mid',
    style: 'dart',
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
    zone: 'shallow',
    style: 'heavy',
    minCm: 32,
    maxCm: 56,
    weight: 3.5,
    bites: 'night',
    colors: {body: 0xd9564a, belly: 0xf7cfc4, accent: 0xf29f6d, fin: 0xb33f36},
  },
  {
    id: 'harbor-rockfish',
    spot: 'pier',
    name: 'Harbor rockfish',
    note: 'Bold russet ambush hunter near the pier pilings',
    shape: 'snapper',
    zone: 'shallow',
    style: 'heavy',
    minCm: 30,
    maxCm: 58,
    weight: 3.2,
    bites: 'day',
    colors: {body: 0xb86b3a, belly: 0xf2ddc0, accent: 0x5c3624, fin: 0x8f4f28},
  },
  {
    id: 'sea-bass',
    spot: 'pier',
    name: 'Coastal sea bass',
    note: 'Calm cruiser along the harbor wall',
    shape: 'trout',
    zone: 'deep',
    style: 'heavy',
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
    zone: 'shallow',
    style: 'steady',
    minCm: 15,
    maxCm: 24,
    weight: 1.4,
    colors: {body: 0xe87b4b, belly: 0xf5b98e, accent: 0xf2a55c, fin: 0xc45c33},
  },
  {
    id: 'bottle-message',
    spot: 'pier',
    name: 'Message in a bottle',
    note: 'A tiny folded chart from a passing pilot',
    shape: 'bottle',
    zone: 'deep',
    style: 'steady',
    minCm: 22,
    maxCm: 26,
    weight: 1.0,
    colors: {body: 0x4da68a, belly: 0xf0e1be, accent: 0x9c6e44, fin: 0x357d67},
  },

  // Fishing boat
  {
    id: 'bluefin-tuna',
    spot: 'boat',
    name: 'Bluefin tuna',
    note: 'Deep-sea silver arc from the open swell',
    shape: 'sleek',
    zone: 'boil',
    style: 'heavy',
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
    zone: 'boil',
    style: 'dart',
    minCm: 50,
    maxCm: 88,
    weight: 3.2,
    bites: 'day',
    colors: {body: 0x2cb59b, belly: 0xf5d451, accent: 0x3478d6, fin: 0x1f8a75},
  },
  {
    id: 'blue-marlin',
    spot: 'boat',
    name: 'Blue marlin',
    note: 'Cobalt spear leaping clear off the open swell',
    shape: 'marlin',
    zone: 'boil',
    style: 'dart',
    minCm: 110,
    maxCm: 195,
    weight: 2.2,
    bites: 'day',
    colors: {body: 0x245699, belly: 0xe6f0fa, accent: 0x5cc4f5, fin: 0x1b3c73},
  },
  {
    id: 'flying-fish',
    spot: 'boat',
    name: 'Flying fish',
    note: 'Broad winged fins built for skimming the swells',
    shape: 'flying',
    zone: 'mid',
    style: 'dart',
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
    zone: 'deep',
    style: 'pulse',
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
    zone: 'shallow',
    style: 'steady',
    minCm: 10,
    maxCm: 12,
    weight: 1.0,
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
    zone: 'mid',
    style: 'heavy',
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
    zone: 'deep',
    style: 'dart',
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
    zone: 'boil',
    style: 'heavy',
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
export const bitesNow = (item, now) => {
  const cond = now && typeof now === 'object' ? now : FAIR_DAY;
  return item.bites === 'rain' ? cond.rain : item.bites === cond.time;
};
const habitWeight = (item, now) =>
  !item.bites ? 1 : bitesNow(item, now) ? HABIT.MORE : HABIT.LESS;

export function isTrophyCatch(item) {
  if (!item || INANIMATE_SHAPES.has(item.shape)) return false;
  if (item.isLegend) return true;
  const span = Math.max(1, item.maxCm - item.minCm);
  return (item.sizeCm - item.minCm) / span >= TROPHY_RATIO;
}

// --- CATCH PICKER & JOURNAL ---
// (`now` as from outNow, with the day's `legend` if it's to be about)
export function pickCatch(
  spotId,
  now = FAIR_DAY,
  rng = Math.random,
  sizeBias = false,
  zone = null,
  liveOnly = false
) {
  const cond = now && typeof now === 'object' ? now : FAIR_DAY;
  const {legend} = cond;
  const legendBoost = zone === 'boil' ? LEGEND_CHANCE * 1.65 : LEGEND_CHANCE;
  if (
    legend?.spot === spotId &&
    bitesNow(legend, cond) &&
    rng() < legendBoost
  ) {
    const {minCm, maxCm} = legend;
    return {
      ...legend,
      sizeCm: Math.round(minCm + rng() * (maxCm - minCm)),
      isLegend: true,
    };
  }
  let pool = FISHING_CATCHES.filter((c) => c.spot === spotId);
  if (liveOnly) {
    const live = pool.filter((c) => !INANIMATE_SHAPES.has(c.shape));
    if (live.length) pool = live;
  }
  const list = pool.length ? pool : FISHING_CATCHES;
  let total = 0;
  const weights = list.map((item) => {
    let w = item.weight * habitWeight(item, cond);
    if (zone) {
      if (item.zone === zone) w *= 2.4;
      else if (zone === 'boil' && INANIMATE_SHAPES.has(item.shape)) w *= 0.15;
    }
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
  const sizeRoll = sizeBias || zone === 'boil' ? Math.max(rng(), rng()) : rng();
  const sizeCm = Math.round(
    chosen.minCm + sizeRoll * (chosen.maxCm - chosen.minCm)
  );
  return {
    ...chosen,
    sizeCm,
  };
}

export function computeFightTier(item) {
  if (!item) return {tier: 1, inanimate: false, style: 'heavy'};
  const style = item.style || 'heavy';
  if (item.isLegend) return {tier: 2, inanimate: false, style};
  if (INANIMATE_SHAPES.has(item.shape)) {
    return {tier: 0, inanimate: true, style: 'steady'};
  }
  if (item.shape === 'turtle' || item.sizeCm < 28) {
    return {tier: 0, inanimate: false, style};
  }
  const span = Math.max(1, item.maxCm - item.minCm);
  const sizeRatio = (item.sizeCm - item.minCm) / span;
  if (
    item.id === 'golden-carp' ||
    item.id === 'sea-bass' ||
    item.id === 'bluefin-tuna' ||
    item.id === 'mahi-mahi' ||
    item.id === 'blue-marlin' ||
    sizeRatio >= 0.75
  ) {
    return {tier: 2, inanimate: false, style};
  }
  return {tier: 1, inanimate: false, style};
}

export function recordCatch(log, item, kept = false) {
  const prev = log[item.id];
  const isNewSpecies = !prev;
  const prevBestCm = prev ? prev.bestCm : 0;
  const isNewBest = !isNewSpecies && item.sizeCm > prevBestCm;
  const isTrophy = isTrophyCatch(item);
  log[item.id] = {
    count: (prev ? prev.count : 0) + 1,
    bestCm: Math.max(prevBestCm, item.sizeCm),
    keptCount: (prev ? prev.keptCount : 0) + (kept ? 1 : 0),
  };
  return {isNewSpecies, isNewBest, isTrophy, prevBestCm, kept};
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

// --- ROWABLE BOAT PHYSICS & PELICAN FEEDING BOILS ---
export const BOAT_ROW = {
  MAX_SPEED: 30, // crisp scenic skiff pace (units/s)
  REVERSE_SPEED: 13,
  THRUST: 40,
  DRAG: 1.55,
  TURN_ACCEL: 2.4,
  TURN_DRAG: 3.4,
  MAX_TURN: 1.15,
  MIN_DEPTH: 2.2, // soft shoreline cushion keeps hull clear of land
};

export function createBoatState(spot) {
  return {
    x: spot.x,
    z: spot.z,
    yaw: spot.yaw,
    vx: 0,
    vz: 0,
    speed: 0,
    yawRate: 0,
    rowingMode: false,
    oarPhase: 0,
    oarBlend: 0, // 0 tucked along gunwales, 1 deployed in oarlocks
    leftEffort: 0,
    rightEffort: 0,
    wakeTimer: 0,
    depth: spot.waterDepth || 10,
    nearShore: false,
  };
}

/**
 * Advances rowboat motion with weighted oar strokes, twin-oar turn authority,
 * and a gentle shoreline cushion so you can explore bays and reefs without
 * ever beaching or clipping into islands.
 */
export function stepBoat(
  boat,
  dt,
  input,
  getElevation = null,
  waterLevel = 40
) {
  const events = [];
  const throttle = boat.rowingMode
    ? Math.max(-1, Math.min(1, input?.throttle ?? 0))
    : 0;
  const steer = boat.rowingMode
    ? Math.max(-1, Math.min(1, input?.steer ?? 0))
    : 0;

  // Smooth oar deployment between stowed and rowing position
  const targetBlend = boat.rowingMode ? 1 : 0;
  boat.oarBlend += (targetBlend - boat.oarBlend) * Math.min(1, dt * 6.5);

  // Turning (steer > 0 turns left/+yaw, steer < 0 turns right/-yaw)
  boat.yawRate += steer * BOAT_ROW.TURN_ACCEL * dt;
  boat.yawRate *= Math.exp(-BOAT_ROW.TURN_DRAG * dt);
  boat.yawRate = Math.max(
    -BOAT_ROW.MAX_TURN,
    Math.min(BOAT_ROW.MAX_TURN, boat.yawRate)
  );
  boat.yaw += boat.yawRate * dt;

  const fx = Math.sin(boat.yaw);
  const fz = Math.cos(boat.yaw);

  // Oar stroke rhythm: subtle surge during the pull half of each stroke
  const driveEffort = Math.min(1, Math.abs(throttle) + Math.abs(steer) * 0.55);
  boat.leftEffort = Math.max(-1, Math.min(1, throttle - steer * 0.75));
  boat.rightEffort = Math.max(-1, Math.min(1, throttle + steer * 0.75));

  if (boat.rowingMode && driveEffort > 0.08) {
    const prevCycle = Math.floor(boat.oarPhase / (Math.PI * 2));
    boat.oarPhase += dt * (2.6 + driveEffort * 2.1);
    const nextCycle = Math.floor(boat.oarPhase / (Math.PI * 2));
    if (nextCycle !== prevCycle) {
      events.push('oar_dip');
    }
  } else {
    // Coast smoothly back to a neutral level oar rest angle
    const rest = Math.round(boat.oarPhase / (Math.PI * 2)) * Math.PI * 2;
    boat.oarPhase += (rest - boat.oarPhase) * Math.min(1, dt * 4);
  }

  const strokePulse =
    driveEffort > 0.08 ? 0.76 + 0.34 * Math.max(0, Math.sin(boat.oarPhase)) : 1;
  const accel =
    throttle >= 0
      ? throttle * BOAT_ROW.THRUST * strokePulse
      : throttle * BOAT_ROW.THRUST * 0.52 * strokePulse;
  boat.vx += fx * accel * dt;
  boat.vz += fz * accel * dt;

  // Keel lateral grip keeps the skiff tracking cleanly with a touch of drift
  const fwdSpeed = boat.vx * fx + boat.vz * fz;
  const rx = -fz;
  const rz = fx;
  const latSpeed = boat.vx * rx + boat.vz * rz;
  const dampedFwd = fwdSpeed * Math.exp(-BOAT_ROW.DRAG * dt);
  const clampedFwd = Math.max(
    -BOAT_ROW.REVERSE_SPEED,
    Math.min(BOAT_ROW.MAX_SPEED, dampedFwd)
  );
  const dampedLat = latSpeed * Math.exp(-BOAT_ROW.DRAG * 2.8 * dt);
  boat.vx = fx * clampedFwd + rx * dampedLat;
  boat.vz = fz * clampedFwd + rz * dampedLat;

  let nx = boat.x + boat.vx * dt;
  let nz = boat.z + boat.vz * dt;
  boat.nearShore = false;

  if (getElevation) {
    const probeDist = 14;
    const nextDepth = waterLevel - getElevation(nx, nz);
    const bowDepth =
      waterLevel - getElevation(nx + fx * probeDist, nz + fz * probeDist);
    if (nextDepth < BOAT_ROW.MIN_DEPTH || bowDepth < BOAT_ROW.MIN_DEPTH) {
      boat.nearShore = true;
      // Estimate deeper-water normal by finite difference on elevation
      const eStep = 10;
      const gx =
        getElevation(boat.x + eStep, boat.z) -
        getElevation(boat.x - eStep, boat.z);
      const gz =
        getElevation(boat.x, boat.z + eStep) -
        getElevation(boat.x, boat.z - eStep);
      const gLen = Math.hypot(gx, gz) || 1;
      // Outward away from shore points down the elevation gradient (-gx, -gz)
      const outX = -gx / gLen;
      const outZ = -gz / gLen;
      const into = -(boat.vx * outX + boat.vz * outZ);
      if (into > 0) {
        boat.vx += outX * (into + 4.5);
        boat.vz += outZ * (into + 4.5);
      }
      nx = boat.x + boat.vx * dt;
      nz = boat.z + boat.vz * dt;
      if (waterLevel - getElevation(nx, nz) < BOAT_ROW.MIN_DEPTH * 0.8) {
        nx = boat.x + outX * 2.5 * dt;
        nz = boat.z + outZ * 2.5 * dt;
        boat.vx *= 0.45;
        boat.vz *= 0.45;
      }
    }
    boat.depth = Math.max(0.5, waterLevel - getElevation(nx, nz));
  }

  boat.x = nx;
  boat.z = nz;
  boat.speed = Math.hypot(boat.vx, boat.vz);

  if (boat.speed > 4.5) {
    boat.wakeTimer -= dt;
    if (boat.wakeTimer <= 0) {
      boat.wakeTimer = Math.max(0.32, 0.85 - boat.speed * 0.016);
      events.push('wake');
    }
  } else {
    boat.wakeTimer = 0.2;
  }

  return events;
}

export const BOIL_COUNT = 3;
export const PELICANS_PER_BOIL = 3;
let nextBoilUid = 1;

function spawnSingleBoil(
  boatX,
  boatZ,
  existing,
  getElevation,
  waterLevel,
  rng,
  preferNear = false
) {
  const minD = preferNear ? 105 : 140;
  const maxD = preferNear ? 250 : 460;
  for (let tries = 0; tries < 28; tries++) {
    const a = rng() * Math.PI * 2;
    const d = minD + rng() * (maxD - minD);
    const x = boatX + Math.sin(a) * d;
    const z = boatZ + Math.cos(a) * d;
    if (getElevation && waterLevel - getElevation(x, z) < 4.5) continue;
    if (existing.some((b) => Math.hypot(b.x - x, b.z - z) < 145)) continue;
    return {
      id: nextBoilUid++,
      x,
      z,
      radius: BOIL_RADIUS,
      age: 0,
      life: 85 + rng() * 45,
      pulseTimer: rng() * 1.4,
      phase: rng() * Math.PI * 2,
      spin: rng() < 0.5 ? 1 : -1,
    };
  }
  const fallbackA = rng() * Math.PI * 2;
  const fallbackD = 155 + rng() * 90;
  return {
    id: nextBoilUid++,
    x: boatX + Math.sin(fallbackA) * fallbackD,
    z: boatZ + Math.cos(fallbackA) * fallbackD,
    radius: BOIL_RADIUS,
    age: 0,
    life: 95,
    pulseTimer: 0.5,
    phase: rng() * Math.PI * 2,
    spin: 1,
  };
}

export function createBoils(
  boatX,
  boatZ,
  getElevation = null,
  waterLevel = 40,
  rng = Math.random
) {
  const boils = [];
  for (let i = 0; i < BOIL_COUNT; i++) {
    boils.push(
      spawnSingleBoil(
        boatX,
        boatZ,
        boils,
        getElevation,
        waterLevel,
        rng,
        i === 0
      )
    );
  }
  return boils;
}

export function stepBoils(
  boils,
  dt,
  boatX,
  boatZ,
  getElevation = null,
  waterLevel = 40,
  rng = Math.random,
  busyNear = null
) {
  const pulsed = [];
  for (let i = boils.length - 1; i >= 0; i--) {
    const b = boils[i];
    b.age += dt;
    const dist = Math.hypot(b.x - boatX, b.z - boatZ);
    const keepAlive =
      busyNear && Math.hypot(b.x - busyNear.x, b.z - busyNear.z) < 90;
    if (!keepAlive && (b.age >= b.life || dist > 720)) {
      boils.splice(i, 1);
      continue;
    }
    b.pulseTimer -= dt;
    if (b.pulseTimer <= 0) {
      b.pulseTimer = 1.15 + rng() * 0.75;
      pulsed.push(b);
    }
  }
  while (boils.length < BOIL_COUNT) {
    boils.push(
      spawnSingleBoil(
        boatX,
        boatZ,
        boils,
        getElevation,
        waterLevel,
        rng,
        boils.length === 0
      )
    );
  }
  return pulsed;
}

export function findNearBoil(boils, x, z, radius = BOIL_RADIUS) {
  if (!boils?.length) return null;
  let best = null;
  let bestD = radius;
  for (const b of boils) {
    const d = Math.hypot(b.x - x, b.z - z);
    if (d <= bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

/**
 * Computes circling & occasional plunge-swooping pose for a brown pelican
 * wheeling over an open-water feeding boil.
 */
export function pelicanPose(boil, idx, time, waterLevel = 40, out = {}) {
  const orbitR = 16 + idx * 5.5;
  const speed = (22 + idx * 2.5) / orbitR;
  const a = boil.phase + idx * 2.15 + boil.spin * time * speed;
  const diveCycle = (time * 0.13 + idx * 0.34 + boil.phase * 0.15) % 1;
  // Brief swoop down toward the baitball surface every ~7.5s
  const diving = diveCycle < 0.22;
  const diveU = diving ? diveCycle / 0.22 : 0;
  const swoop = diving ? Math.sin(diveU * Math.PI) : 0;
  const r = orbitR * (1 - swoop * 0.55);
  out.x = boil.x + Math.cos(a) * r;
  out.z = boil.z + Math.sin(a) * r;
  const cruiseY =
    waterLevel + 21 + idx * 3.8 + Math.sin(time * 0.8 + idx) * 2.2;
  out.y = cruiseY - swoop * (cruiseY - (waterLevel + 3.4));
  // Bird models look along -z
  out.yaw = Math.atan2(boil.spin * Math.sin(a), -boil.spin * Math.cos(a));
  out.pitch = diving ? Math.cos(diveU * Math.PI) * -0.42 : 0.04;
  out.bank = -boil.spin * (0.36 + swoop * 0.18);
  const beat = Math.sin(time * 5.4 + idx * 1.9);
  out.flap = diving ? -0.15 + beat * 0.08 : 0.1 + beat * 0.34;
  out.swoop = swoop;
  return out;
}

// --- AMBIENT UNDERWATER FISH (LEGACY EXPORT) & REAL SIGHT-FISHING WATER FISH ---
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

// --- REAL SIGHT-FISHING WATER FISH ---
export const WATER_FISH_COUNT = 7;
let nextFishUid = 1;

export function fishShadowScale(item) {
  if (!item) return 1;
  if (item.isLegend) return 1.85;
  return Math.max(0.62, Math.min(1.55, 0.56 + (item.sizeCm - 12) / 92));
}

function zoneForCast(spotId, dist, depth, inBoil) {
  if (inBoil) return 'boil';
  if (spotId === 'boat') {
    if (depth != null && depth < 6.5) return 'shallow';
    return dist > 88 ? 'deep' : 'mid';
  }
  if (dist < 46) return 'shallow';
  if (dist > 86) return 'deep';
  return 'mid';
}

function spawnWaterFishEntry(
  spotId,
  originX,
  originZ,
  yaw,
  now,
  rng,
  getElevation,
  waterLevel,
  boil = null,
  forceLegend = false
) {
  const cond = now && typeof now === 'object' ? now : FAIR_DAY;
  let homeX;
  let homeZ;
  let dist;
  let depth = 5;

  if (boil) {
    const a = rng() * Math.PI * 2;
    const r = 4 + rng() * (boil.radius * 0.72);
    homeX = boil.x + Math.cos(a) * r;
    homeZ = boil.z + Math.sin(a) * r;
    dist = Math.hypot(homeX - originX, homeZ - originZ);
    depth = getElevation ? waterLevel - getElevation(homeX, homeZ) : 10;
  } else {
    const maxCast = spotCastMax(spotId);
    const spread = spotId === 'boat' ? Math.PI : spotId === 'pier' ? 1.1 : 0.9;
    let found = false;
    for (let tries = 0; tries < 18; tries++) {
      const aimOff = (rng() - 0.5) * spread * 2;
      const a = yaw + aimOff;
      const ceil = getElevation
        ? maxWaterCastDist(
            originX,
            originZ,
            a,
            getElevation,
            waterLevel,
            maxCast
          )
        : maxCast;
      const far = Math.max(CAST_RANGE.MIN + 8, Math.min(ceil * 0.9, 132));
      dist =
        CAST_RANGE.MIN + 2 + rng() * Math.max(10, far - CAST_RANGE.MIN - 2);
      homeX = originX + Math.sin(a) * dist;
      homeZ = originZ + Math.cos(a) * dist;
      depth = getElevation ? waterLevel - getElevation(homeX, homeZ) : 5;
      if (depth >= 1.35) {
        found = true;
        break;
      }
    }
    if (!found) {
      dist = 42 + rng() * 36;
      homeX = originX + Math.sin(yaw) * dist;
      homeZ = originZ + Math.cos(yaw) * dist;
    }
  }

  let item;
  if (
    forceLegend &&
    cond.legend?.spot === spotId &&
    bitesNow(cond.legend, cond)
  ) {
    const {minCm, maxCm} = cond.legend;
    item = {
      ...cond.legend,
      sizeCm: Math.round(minCm + rng() * (maxCm - minCm)),
      isLegend: true,
    };
  } else {
    const zone = zoneForCast(spotId, dist, depth, Boolean(boil));
    item = pickCatch(
      spotId,
      cond,
      rng,
      Boolean(boil) || dist >= 85,
      zone,
      true
    );
  }

  const angle = rng() * Math.PI * 2;
  const homeR = boil ? 8 + rng() * 10 : 7 + rng() * 12;
  const x = homeX + Math.cos(angle) * homeR * 0.5;
  const z = homeZ + Math.sin(angle) * homeR * 0.5;

  return {
    id: nextFishUid++,
    item,
    x,
    z,
    homeX,
    homeZ,
    homeR,
    angle,
    orbitSpeed: (0.22 + rng() * 0.22) * (rng() < 0.5 ? 1 : -1),
    depth: item.isLegend
      ? 1.5
      : spotId === 'boat'
        ? 1.6 + rng() * 1.4
        : 1.1 + rng() * 1.6,
    size: fishShadowScale(item),
    heading: angle + Math.PI * 0.5,
    wiggle: rng() * Math.PI * 2,
    mood: 'cruise', // 'cruise' | 'curious' | 'nibble' | 'strike'
    riseTimer: 2.5 + rng() * 7.5,
    boilId: boil ? boil.id : null,
  };
}

export function createWaterFish(
  spotId,
  originX,
  originZ,
  yaw,
  now = FAIR_DAY,
  rng = Math.random,
  getElevation = null,
  waterLevel = 40,
  boils = null,
  count = WATER_FISH_COUNT
) {
  const cond = now && typeof now === 'object' ? now : FAIR_DAY;
  const list = [];
  const legendActive =
    cond.legend?.spot === spotId && bitesNow(cond.legend, cond);
  const spawnLegend = legendActive && rng() < 0.65;

  // On the boat, anchor a couple of fish directly under the nearest boil too
  const nearBoil =
    boils?.length > 0
      ? boils.reduce((a, b) =>
          Math.hypot(b.x - originX, b.z - originZ) <
          Math.hypot(a.x - originX, a.z - originZ)
            ? b
            : a
        )
      : null;

  for (let i = 0; i < count; i++) {
    const useBoil = nearBoil && i < 2 ? nearBoil : null;
    const isLeg = spawnLegend && i === 0;
    list.push(
      spawnWaterFishEntry(
        spotId,
        originX,
        originZ,
        yaw,
        cond,
        rng,
        getElevation,
        waterLevel,
        useBoil,
        isLeg
      )
    );
  }
  return list;
}

export function findNearFish(waterFish, x, z, radius = SIGHT_CAST_RADIUS) {
  if (!waterFish?.length) return null;
  let best = null;
  let bestD = radius;
  for (const f of waterFish) {
    const d = Math.hypot(f.x - x, f.z - z);
    if (d <= bestD) {
      bestD = d;
      best = f;
    }
  }
  return best;
}

/**
 * Advances all visible sight-fishing fish around the angler or boat.
 * Returns an array of surface rise events `{x, z, isLegend, fishId}` so the
 * renderer can trigger visible feeding rings and splashes tied to real fish.
 */
export function stepWaterFish(
  fs,
  delta,
  originX,
  originZ,
  yaw,
  now = FAIR_DAY,
  getElevation = null,
  waterLevel = 40
) {
  const rises = [];
  const cond = now && typeof now === 'object' ? now : FAIR_DAY;

  if (!fs.waterFish.length) {
    fs.waterFish = createWaterFish(
      fs.spotId,
      originX,
      originZ,
      yaw,
      cond,
      fs.rng,
      getElevation,
      waterLevel,
      fs.boils
    );
  }

  // Recycle fish left far behind when rowing the boat, or refill after catches
  const maxHomeDist = fs.spotId === 'boat' ? 210 : 185;
  for (let i = fs.waterFish.length - 1; i >= 0; i--) {
    const f = fs.waterFish[i];
    if (f.id === fs.targetFishId) continue;
    const dOrigin = Math.hypot(f.x - originX, f.z - originZ);
    if (dOrigin > maxHomeDist) {
      fs.waterFish.splice(i, 1);
    }
  }
  const legendActive =
    cond.legend?.spot === fs.spotId && bitesNow(cond.legend, cond);
  const hasLegend = fs.waterFish.some((f) => f.item.isLegend);

  while (fs.waterFish.length < WATER_FISH_COUNT) {
    const nearBoil = fs.boils?.length
      ? findNearBoil(fs.boils, originX, originZ, 190)
      : null;
    const boilFishCount = nearBoil
      ? fs.waterFish.filter((f) => f.boilId === nearBoil.id).length
      : 0;
    const useBoil = nearBoil && boilFishCount < 3 ? nearBoil : null;
    const forceLeg = legendActive && !hasLegend && fs.rng() < 0.25;
    fs.waterFish.push(
      spawnWaterFishEntry(
        fs.spotId,
        originX,
        originZ,
        yaw,
        cond,
        fs.rng,
        getElevation,
        waterLevel,
        useBoil,
        forceLeg
      )
    );
  }

  const bobActive = fs.phase === 'waiting' || fs.phase === 'bite';
  const bx = fs.bobber.x;
  const bz = fs.bobber.z;

  for (const f of fs.waterFish) {
    const isTarget = bobActive && f.id === fs.targetFishId;
    f.mood = isTarget ? (fs.phase === 'bite' ? 'strike' : 'curious') : 'cruise';
    f.wiggle += delta * (isTarget ? 6.2 : 3.2);
    f.angle += f.orbitSpeed * delta;

    let tx = f.homeX + Math.cos(f.angle) * f.homeR;
    let tz = f.homeZ + Math.sin(f.angle) * f.homeR * 0.72;
    let moveRate = 1.25;

    if (isTarget) {
      const standOff = fs.phase === 'bite' ? 0.6 : fs.isRetrieving ? 2.4 : 3.8;
      const toX = f.x - bx;
      const toZ = f.z - bz;
      const dist = Math.hypot(toX, toZ) || 1;
      tx = bx + (toX / dist) * standOff;
      tz = bz + (toZ / dist) * standOff;
      moveRate = fs.phase === 'bite' ? 6.0 : fs.sightCast ? 2.8 : 1.9;
    } else {
      f.riseTimer -= delta;
      if (f.riseTimer <= 0) {
        f.riseTimer = f.item.isLegend
          ? 5.0 + fs.rng() * 4.0
          : 7.5 + fs.rng() * 8.5;
        rises.push({
          x: f.x,
          z: f.z,
          isLegend: Boolean(f.item.isLegend),
          fishId: f.id,
        });
      }
    }

    const step = Math.min(1, delta * moveRate);
    let nx = f.x + (tx - f.x) * step;
    let nz = f.z + (tz - f.z) * step;
    if (getElevation && waterLevel - getElevation(nx, nz) < 0.85) {
      nx = f.x;
      nz = f.z;
      f.orbitSpeed = -f.orbitSpeed;
    }
    const vx = nx - f.x;
    const vz = nz - f.z;
    if (vx * vx + vz * vz > 1e-6) {
      const desired = Math.atan2(vx, vz);
      f.heading += wrapAngleDelta(desired - f.heading) * Math.min(1, delta * 6);
    }
    f.x = nx;
    f.z = nz;
  }

  return rises;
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
    directCharge: false, // true when driven directly by golf-style pull-back gesture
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
    rodLean: 0, // -1 leaning rod screen-left, +1 leaning screen-right
    isRetrieving: false,
    retrieveHoldTime: 0,
    twitchCooldown: 0,
    twitchImpulse: 0,
    inSwirl: false,
    inBoil: false,
    sightCast: false,
    targetFishId: null,
    waitDuration: 5.0,
    waitElapsed: 0,
    nibblesLeft: 1,
    nextNibbleAt: 2.6,
    teaseStrikeTimer: 0,
    sharpHook: false,
    hookedCatch: null,
    fightTier: 1,
    fightStyle: 'heavy',
    isInanimate: false,
    reelProgress: 0,
    fishEffort: 'resting', // 'resting' | 'pulling' | 'leaping'
    effortTimer: 1.35,
    leapsLeft: 0,
    fishLeap: 0, // 0..1 parabolic breach progress
    fishLeapHeight: 0,
    tension: 0,
    overTensionTime: 0,
    fishSway: 0, // signed lateral offset along screen-right axis
    swayDir: 1, // -1 running screen-left, +1 running screen-right
    fishRunDir: 0, // active run direction (-1, 0, +1)
    countering: false, // true when rodLean opposes fishRunDir
    fishX: 0,
    fishZ: 0,
    fishHeading: 0,
    dragSlipping: false,
    chillMode: false,
    chillTimer: 0,
    lastCatch: null,
    lastCatchMeta: null,
    caughtCount: 0,
    keptTripCount: 0,
    basket: [], // recent catches (most recent first)
    log: sharedLog || {}, // session species log: id -> {count, bestCm, keptCount}
    waterFish: [],
    boils: [],
    swirls: [],
    nextSwirlIn: 3.5,
    rng: makeFishingRng((seed | 0) ^ 0x2f15a7),
  };
}

export function setActionHeld(fs, held) {
  fs.actionHeld = Boolean(held);
}

export function setRodLean(fs, lean) {
  fs.rodLean = Math.max(-1, Math.min(1, lean || 0));
}

export function startCharge(fs, direct = false) {
  if (fs.phase !== 'idle') return false;
  fs.phase = 'charging';
  fs.phaseTime = 0;
  fs.chargePhase = 0;
  fs.charge = 0;
  fs.directCharge = Boolean(direct);
  fs.actionHeld = true;
  return true;
}

export function setDirectCharge(fs, charge) {
  if (fs.phase !== 'charging') return;
  fs.directCharge = true;
  fs.charge = Math.max(0, Math.min(1, charge));
}

export function cancelCharge(fs) {
  if (fs.phase !== 'charging') return false;
  fs.phase = 'idle';
  fs.phaseTime = 0;
  fs.charge = 0;
  fs.directCharge = false;
  fs.actionHeld = false;
  return true;
}

export function releaseCast(fs, originX, originZ, yaw, waterY, maxDist = null) {
  if (fs.phase === 'idle') {
    fs.charge = 0.52;
  } else if (fs.phase === 'charging') {
    // Quick tap (< 0.22s) on button launches a relaxed medium cast effortlessly
    if (!fs.directCharge && fs.phaseTime < CAST_TAP_THRESHOLD) {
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
  fs.inBoil = false;
  fs.sightCast = false;
  fs.targetFishId = null;
  fs.directCharge = false;
  fs.actionHeld = false;
  fs.isRetrieving = false;
  fs.retrieveHoldTime = 0;
  fs.phase = 'casting';
  fs.phaseTime = 0;
  return true;
}

/**
 * Crisp tap-twitch while waiting: hops the bobber lightly across the water to
 * draw curious fish from farther away and trigger faster reactive strikes.
 */
export function twitchLine(fs) {
  if (fs.phase !== 'waiting' || fs.twitchCooldown > 0) return null;
  const dx = fs.bobber.startX - fs.bobber.x;
  const dz = fs.bobber.startZ - fs.bobber.z;
  const dist = Math.hypot(dx, dz);
  if (dist > 11.5) {
    const hop = Math.min(3.6, dist - 10.5);
    fs.bobber.x += (dx / dist) * hop;
    fs.bobber.z += (dz / dist) * hop;
  }
  fs.twitchCooldown = 0.55;
  fs.twitchImpulse = 1.0;

  // Draw the nearest visible fish sharply toward the popped bobber
  const near = findNearFish(fs.waterFish, fs.bobber.x, fs.bobber.z, 46);
  if (near) {
    fs.targetFishId = near.id;
    fs.sightCast = true;
    const dFish = Math.hypot(near.x - fs.bobber.x, near.z - fs.bobber.z);
    fs.waitElapsed += dFish < 12 ? 1.65 : 1.1;
  } else {
    fs.waitElapsed += 0.85;
  }
  return 'twitch';
}

function beginReeling(fs, now, allowSharpBonus = true) {
  const hookDist = Math.hypot(
    fs.bobber.startX - fs.bobber.x,
    fs.bobber.startZ - fs.bobber.z
  );
  fs.hookDist = hookDist;

  // Hook the exact visible fish that swam up to the bobber, if present
  let catchItem = null;
  if (fs.targetFishId != null && fs.waterFish.length) {
    const idx = fs.waterFish.findIndex((f) => f.id === fs.targetFishId);
    if (idx !== -1) {
      catchItem = fs.waterFish[idx].item;
      fs.waterFish.splice(idx, 1);
    }
  }
  if (!catchItem) {
    const zone = fs.inBoil
      ? 'boil'
      : hookDist < 46
        ? 'shallow'
        : hookDist > 86
          ? 'deep'
          : 'mid';
    catchItem = pickCatch(
      fs.spotId,
      now,
      fs.rng,
      fs.inSwirl || fs.inBoil || hookDist >= 85,
      fs.waterFish.length ? zone : null
    );
  }

  const {tier, inanimate, style} = computeFightTier(catchItem);
  const sharp =
    allowSharpBonus && !fs.chillMode && fs.phaseTime <= SHARP_HOOK_WINDOW;

  fs.hookedCatch = catchItem;
  fs.fightTier = tier;
  fs.fightStyle = style;
  fs.isInanimate = inanimate;
  fs.sharpHook = sharp;
  fs.reelProgress = sharp ? 0.14 : 0;
  fs.fishEffort = 'resting';
  fs.effortTimer = inanimate
    ? 99
    : style === 'dart'
      ? 0.38 + fs.rng() * 0.24
      : 0.48 + fs.rng() * 0.28;
  fs.leapsLeft = inanimate
    ? 0
    : style === 'dart' || catchItem.isLegend
      ? 1 + (tier >= 2 ? 1 : 0)
      : tier >= 2 && fs.spotId === 'boat'
        ? 1
        : 0;
  fs.fishLeap = 0;
  fs.fishLeapHeight = 0;
  fs.tension = 0.22;
  fs.overTensionTime = 0;
  fs.fishSway = 0;
  fs.swayDir = fs.rng() < 0.5 ? -1 : 1;
  fs.fishRunDir = 0;
  fs.countering = false;
  fs.fishX = fs.bobber.x;
  fs.fishZ = fs.bobber.z;
  fs.fishHeading = Math.atan2(
    fs.bobber.startX - fs.bobber.x,
    fs.bobber.startZ - fs.bobber.z
  );
  fs.dragSlipping = false;
  fs.teaseStrikeTimer = 0;
  fs.targetFishId = null;
  fs.bobber.hookX = fs.bobber.x;
  fs.bobber.hookZ = fs.bobber.z;
  fs.phase = 'reeling';
  fs.phaseTime = 0;
}

export function pullLine(fs, now = FAIR_DAY) {
  if (fs.phase === 'bite') {
    beginReeling(fs, now, true);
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
    fs.keptTripCount++;
  }
  if (fs.lastCatchMeta) {
    fs.lastCatchMeta.kept = kept;
  }
  fs.phase = 'idle';
  fs.phaseTime = 0;
  fs.chillTimer = 0;
  fs.actionHeld = false;
  fs.rodLean = 0;
  return kept ? 'kept' : 'released';
}

/**
 * Advances the fishing state machine by `delta` seconds and returns a list of
 * discrete events so fishing.js can trigger ripples, audio, and haptics:
 *   'auto_cast' | 'landed' | 'swirl_hit' | 'sight_cast' | 'nibble' | 'bite'
 *   | 'swam_away' | 'lift' | 'retrieved' | 'hooked' | 'fish_pull'
 *   | 'fish_leap' | 'fish_splashdown' | 'fish_rest' | 'escaped'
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
  fs.twitchCooldown = Math.max(0, fs.twitchCooldown - delta);
  fs.twitchImpulse = Math.max(0, fs.twitchImpulse - delta * 4.5);

  if (fs.phase === 'idle') {
    if (fs.chillMode && castOrigin) {
      fs.chillTimer += delta;
      if (fs.chillTimer >= 1.6) {
        fs.chillTimer = 0;
        const target =
          fs.waterFish.length > 0
            ? fs.waterFish[Math.floor(fs.rng() * fs.waterFish.length)]
            : null;
        if (target) {
          const dx = target.x - castOrigin.x;
          const dz = target.z - castOrigin.z;
          const d = Math.hypot(dx, dz);
          const off = wrapAngleDelta(Math.atan2(dx, dz) - castYaw);
          fs.castAimOffset = Math.max(-0.55, Math.min(0.55, off));
          const ceiling =
            typeof maxDist === 'function'
              ? maxDist(castYaw + fs.castAimOffset)
              : maxDist || spotCastMax(fs.spotId);
          fs.charge = Math.max(
            0.05,
            Math.min(
              0.98,
              (d - CAST_RANGE.MIN) / Math.max(8, ceiling - CAST_RANGE.MIN)
            )
          );
        } else if (fs.swirls.length > 0) {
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
        fs.directCharge = false;
        fs.phaseTime = CAST_TAP_THRESHOLD + 0.1;
        releaseCast(fs, castOrigin.x, castOrigin.z, castYaw, waterY, maxDist);
        events.push('auto_cast');
      }
    }
  } else if (fs.phase === 'charging') {
    if (!fs.directCharge) {
      // Smooth breathing raised-cosine cycle: 2.2s rise, 2.2s ease back down
      fs.chargePhase += delta * (Math.PI / CHARGE_RISE_TIME);
      fs.charge = 0.5 - 0.5 * Math.cos(fs.chargePhase);
    }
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
      const hitBoil = findNearBoil(fs.boils, fs.bobber.x, fs.bobber.z);
      const closeFish = findNearFish(
        fs.waterFish,
        fs.bobber.x,
        fs.bobber.z,
        SIGHT_CAST_RADIUS
      );
      const midFish =
        closeFish || findNearFish(fs.waterFish, fs.bobber.x, fs.bobber.z, 38);

      fs.inSwirl = Boolean(hitSwirl || hitBoil);
      fs.inBoil = Boolean(hitBoil);
      fs.sightCast = Boolean(closeFish || hitBoil);
      fs.targetFishId = midFish ? midFish.id : null;

      if (closeFish || hitBoil) {
        fs.waitDuration = 5.0 + fs.rng() * 3.0;
      } else if (hitSwirl) {
        fs.waitDuration = 5.2 + fs.rng() * 3.0;
      } else if (midFish) {
        fs.waitDuration = 8.5 + fs.rng() * 4.0;
      } else {
        fs.waitDuration = 12.0 + fs.rng() * 6.0;
      }
      fs.nibblesLeft = 1 + (fs.rng() < 0.75 ? 1 : 0);
      fs.nextNibbleAt = fs.waitDuration * (0.38 + fs.rng() * 0.18);
      events.push('landed');
      if (fs.inSwirl) events.push('swirl_hit');
      if (fs.sightCast) events.push('sight_cast');
    }
  } else if (fs.phase === 'waiting') {
    const retrieving = !fs.chillMode && fs.actionHeld;
    fs.isRetrieving = retrieving;
    if (retrieving) {
      fs.retrieveHoldTime += delta;
      const ramp = Math.min(1, Math.max(0, (fs.retrieveHoldTime - 0.5) / 0.9));
      const speed = 13.5 + ramp * 15.5;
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
        fs.targetFishId = null;
        events.push('lift');
        return events;
      }
      const step = Math.min(dist - 7.8, speed * delta);
      if (step > 0 && dist > 0.01) {
        fs.bobber.x += (dx / dist) * step;
        fs.bobber.z += (dz / dist) * step;
      }
      if (fs.targetFishId == null && fs.waterFish.length) {
        const spotted = findNearFish(
          fs.waterFish,
          fs.bobber.x,
          fs.bobber.z,
          28
        );
        if (spotted) fs.targetFishId = spotted.id;
      }
      // Slowly working the lure across the water entices curious fish (1.8x)
      fs.waitElapsed += delta * 1.8;
    } else {
      fs.retrieveHoldTime = Math.max(0, fs.retrieveHoldTime - delta * 2.5);
      fs.waitElapsed += delta;
    }

    if (fs.nibblesLeft > 0 && fs.waitElapsed >= fs.nextNibbleAt) {
      fs.nibblesLeft--;
      fs.nextNibbleAt =
        fs.waitElapsed +
        Math.max(1.2, (fs.waitDuration - fs.waitElapsed) * 0.55);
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
        beginReeling(fs, now, true);
        events.push('hooked');
      }
    } else if (fs.chillMode && fs.phaseTime >= 0.85) {
      beginReeling(fs, now, false);
      events.push('hooked');
    } else if (fs.phaseTime >= BITE_WINDOW) {
      // Chill: the fish gently swims off and another comes along soon
      fs.phase = 'waiting';
      fs.phaseTime = 0;
      fs.waitElapsed = 0;
      fs.waitDuration = 6.5 + fs.rng() * 4.0;
      fs.nibblesLeft = 1;
      fs.nextNibbleAt = fs.waitDuration * 0.5;
      fs.targetFishId = null;
      events.push('swam_away');
    }
  } else if (fs.phase === 'reeling') {
    // Chill mode smoothly counter-leans and eases off on leaps
    if (fs.chillMode) {
      fs.rodLean = fs.fishEffort === 'pulling' ? -fs.fishRunDir * 0.85 : 0;
    }
    const pullingNow = fs.chillMode
      ? fs.fishEffort !== 'leaping'
      : fs.actionHeld;

    const countering =
      fs.fishEffort === 'pulling' &&
      fs.fishRunDir !== 0 &&
      -fs.rodLean * fs.fishRunDir > 0.25;
    fs.countering = countering;

    if (!fs.isInanimate) {
      if (fs.fishEffort === 'resting') {
        fs.fishRunDir = 0;
        fs.fishLeap = 0;
        fs.fishLeapHeight = 0;
        fs.effortTimer -= delta;
        if (fs.effortTimer <= 0 && fs.reelProgress < 0.9) {
          fs.fishEffort = 'pulling';
          const basePull =
            fs.fightStyle === 'heavy'
              ? 1.85
              : fs.fightStyle === 'pulse'
                ? 1.35
                : 1.6;
          fs.effortTimer = basePull + fs.rng() * 0.55;
          fs.swayDir = fs.rng() < 0.5 ? -1 : 1;
          fs.fishRunDir = fs.swayDir;
          events.push('fish_pull');
        }
      } else if (fs.fishEffort === 'pulling') {
        // Counter-leaning opposite the run tires the fish fastest (~2.4x);
        // easing off also tires it cleanly (~1.8x). Brute-forcing straight
        // against the run barely tires it (0.08x) so you must lean or ease off.
        const drainRate = countering ? 2.4 : pullingNow ? 0.08 : 1.8;
        fs.effortTimer -= delta * drainRate;
        if (fs.effortTimer <= 0) {
          const canLeap =
            fs.leapsLeft > 0 &&
            fs.reelProgress >= 0.2 &&
            fs.reelProgress <= 0.82 &&
            fs.rng() < (fs.fightStyle === 'dart' ? 0.72 : 0.45);
          if (canLeap) {
            fs.leapsLeft--;
            fs.fishEffort = 'leaping';
            fs.effortTimer = FISH_LEAP_DURATION;
            fs.fishLeap = 0;
            fs.fishRunDir = 0;
            events.push('fish_leap');
          } else {
            fs.fishEffort = 'resting';
            fs.fishRunDir = 0;
            fs.effortTimer =
              (fs.fightStyle === 'pulse' ? 1.25 : 1.6) + fs.rng() * 0.65;
            events.push('fish_rest');
          }
        }
      } else if (fs.fishEffort === 'leaping') {
        fs.effortTimer -= delta;
        fs.fishLeap = Math.min(
          1,
          Math.max(0, 1 - fs.effortTimer / FISH_LEAP_DURATION)
        );
        fs.fishLeapHeight =
          Math.sin(fs.fishLeap * Math.PI) * (4.2 + fs.fightTier * 1.55);
        if (fs.effortTimer <= 0) {
          fs.fishEffort = 'resting';
          fs.fishLeap = 0;
          fs.fishLeapHeight = 0;
          fs.fishRunDir = 0;
          fs.effortTimer = 2.0 + fs.rng() * 0.6;
          events.push('fish_splashdown');
          events.push('fish_rest');
        }
      }
    }

    const distFactor = Math.max(
      0.58,
      Math.min(1.62, Math.sqrt((fs.hookDist || 64) / 64))
    );
    const baseRate =
      (fs.isInanimate ? 0.42 : [0.36, 0.29, 0.24][fs.fightTier] || 0.29) /
      distFactor;

    if (fs.fishEffort === 'resting') {
      fs.dragSlipping = false;
      fs.overTensionTime = Math.max(0, fs.overTensionTime - delta * 1.5);
      if (pullingNow) {
        fs.reelProgress = Math.min(1, fs.reelProgress + baseRate * delta);
        fs.tension = Math.min(0.45, fs.tension + delta * 0.4);
      } else {
        fs.tension = Math.max(0.12, fs.tension - delta * 0.7);
      }
      fs.fishSway += (0 - fs.fishSway) * Math.min(1, delta * 3.2);
    } else if (fs.fishEffort === 'leaping') {
      fs.fishSway += (0 - fs.fishSway) * Math.min(1, delta * 2.0);
      if (pullingNow) {
        // Reefing on a jumping fish spikes tension and strips line back out (no fail state)
        fs.tension = Math.min(1, fs.tension + delta * 0.95);
        fs.dragSlipping = fs.tension > 0.62;
        if (fs.dragSlipping) {
          fs.reelProgress = Math.max(0.06, fs.reelProgress - delta * 0.24);
        }
      } else {
        fs.dragSlipping = false;
        fs.tension = Math.max(0.1, fs.tension - delta * 1.4);
        fs.overTensionTime = Math.max(0, fs.overTensionTime - delta * 2.4);
      }
    } else {
      const swayMag =
        (fs.fightStyle === 'heavy' ? 6.2 : 5.0) + fs.fightTier * 1.8;
      const targetSway = fs.fishRunDir * swayMag;
      fs.fishSway += (targetSway - fs.fishSway) * Math.min(1, delta * 2.8);
      if (pullingNow && countering) {
        // Fighting the fish on the rod bend: controlled tension + steady gain!
        fs.dragSlipping = false;
        fs.overTensionTime = Math.max(0, fs.overTensionTime - delta * 2.4);
        const sweetTension = 0.52;
        fs.tension += (sweetTension - fs.tension) * Math.min(1, delta * 4.0);
        fs.reelProgress = Math.min(
          1,
          fs.reelProgress + baseRate * 0.62 * delta
        );
      } else if (pullingNow) {
        const wrongWay =
          fs.fishRunDir !== 0 && fs.rodLean * fs.fishRunDir > 0.25;
        fs.tension = Math.min(
          1,
          fs.tension + delta * (wrongWay ? 1.25 : 0.95 + fs.fightTier * 0.14)
        );
        if (fs.tension > 0.62) {
          // Chill zero-fail tension: drag clutch screams and the fish visibly
          // strips line back out until you lean opposite or ease off.
          fs.dragSlipping = true;
          fs.reelProgress = Math.max(
            0.06,
            fs.reelProgress - delta * (0.28 + fs.fightTier * 0.06)
          );
          if (!fs.isInanimate && fs.tension >= 0.9) {
            fs.overTensionTime += delta;
            if (fs.overTensionTime >= OVER_TENSION_ESCAPE_TIME) {
              fs.overTensionTime = 0;
              fs.reelProgress = Math.max(0.06, fs.reelProgress - 0.08);
              events.push('line_slip');
            }
          }
        } else {
          fs.dragSlipping = false;
          fs.reelProgress = Math.min(
            1,
            fs.reelProgress + baseRate * 0.08 * delta
          );
        }
      } else {
        fs.dragSlipping = false;
        fs.tension = Math.max(0, fs.tension - delta * 1.4);
        fs.overTensionTime = Math.max(0, fs.overTensionTime - delta * 2.4);
      }
    }

    // Move bobber & visible fighting fish smoothly toward cast origin along
    // the screen-right lateral axis (`screenRight = (dz/L, -dx/L)`).
    const dx = fs.bobber.startX - fs.bobber.hookX;
    const dz = fs.bobber.startZ - fs.bobber.hookZ;
    const lineLen = Math.hypot(dx, dz) || 1;
    const screenRightX = dz / lineLen;
    const screenRightZ = -dx / lineLen;
    const swayScale = Math.sin(fs.reelProgress * Math.PI);
    const prevX = fs.fishX;
    const prevZ = fs.fishZ;
    const nx =
      fs.bobber.hookX +
      dx * fs.reelProgress +
      screenRightX * fs.fishSway * swayScale;
    const nz =
      fs.bobber.hookZ +
      dz * fs.reelProgress +
      screenRightZ * fs.fishSway * swayScale;
    fs.bobber.x = nx;
    fs.bobber.z = nz;
    fs.fishX = nx;
    fs.fishZ = nz;
    const mvx = nx - prevX;
    const mvz = nz - prevZ;
    if (mvx * mvx + mvz * mvz > 1e-5) {
      const desired = Math.atan2(mvx, mvz);
      fs.fishHeading +=
        wrapAngleDelta(desired - fs.fishHeading) * Math.min(1, delta * 9);
    }

    if (fs.reelProgress >= 1) {
      fs.phase = 'landing';
      fs.phaseTime = 0;
      fs.tension = 0;
      fs.fishRunDir = 0;
      fs.fishLeap = 0;
      fs.fishLeapHeight = 0;
      fs.countering = false;
      fs.dragSlipping = false;
      fs.actionHeld = false;
      fs.rodLean = 0;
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
