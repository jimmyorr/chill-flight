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
export const CAST_RANGE = {MIN: 18, MAX: 54}; // units ahead of the angler
export const CAST_FLIGHT_TIME = 0.55; // seconds bobber flies through air
export const REEL_TIME = 1.35; // seconds smooth reel-in
export const BITE_WINDOW = 4.5; // generous, low-stress hook window (seconds)
export const CATCH_DISPLAY_TIME = 4.8; // auto-clear catch banner after this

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
    colors: {body: 0x6ea69e, belly: 0xeadfd0, accent: 0xe27c8c, fin: 0x4b7470},
  },
  {
    id: 'golden-carp',
    spot: 'pond',
    name: 'Golden carp',
    note: 'A warm flash of gold beneath the lily pads',
    shape: 'round',
    minCm: 30,
    maxCm: 58,
    weight: 3,
    colors: {body: 0xf09b36, belly: 0xffe5a8, accent: 0xd94b2b, fin: 0xf5be58},
  },
  {
    id: 'sunfish',
    spot: 'pond',
    name: 'Pond sunfish',
    note: 'Bright, round, and full of afternoon sunshine',
    shape: 'round',
    minCm: 14,
    maxCm: 26,
    weight: 4,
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
    colors: {body: 0x5c89ad, belly: 0xe3edf5, accent: 0x294b6b, fin: 0x466d8c},
  },
  {
    id: 'red-snapper',
    spot: 'pier',
    name: 'Red snapper',
    note: 'Warm coral scales from right under the pilings',
    shape: 'round',
    minCm: 32,
    maxCm: 56,
    weight: 3.5,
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
    colors: {body: 0x2c568a, belly: 0xdce7f2, accent: 0xf2c94c, fin: 0x1d3b63},
  },
  {
    id: 'mahi-mahi',
    spot: 'boat',
    name: 'Mahi-mahi',
    note: 'Electric teal and gold in the sunlit waves',
    shape: 'sleek',
    minCm: 50,
    maxCm: 88,
    weight: 3.2,
    colors: {body: 0x2cb59b, belly: 0xf5d451, accent: 0x3478d6, fin: 0x1f8a75},
  },
  {
    id: 'flying-fish',
    spot: 'boat',
    name: 'Flying fish',
    note: 'Broad winged fins built for skimming the swells',
    shape: 'trout',
    minCm: 24,
    maxCm: 38,
    weight: 3.5,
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
    nightBoost: 3.0,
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
          // Prefer a cozy enclosed pond/cove with visible far bank or hills
          const farBank = dWide < 0 || dHorizon < 0 ? 4.0 : 0;
          const cozyFlanks =
            (sideFarL < 1 ? 1.5 : 0) + (sideFarR < 1 ? 1.5 : 0);
          const gentleDepth = 1.5 - Math.abs(dMid - 3.6) * 0.25;
          const gentleBank = 2.0 - Math.abs(sh - (waterLevel + 1.8)) * 0.4;
          score = farBank + cozyFlanks + gentleDepth + gentleBank;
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
        if (hits >= 10 && best.score >= 7.2) return best;
      }
    }
  }
  return best;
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

      // Require deep open water all around the boat (120 units)
      let openAllRound = true;
      for (const dir of DIRS_8) {
        if (
          waterLevel - getElevation(x + dir.dx * 120, z + dir.dz * 120) <
          5.5
        ) {
          openAllRound = false;
          break;
        }
      }
      if (!openAllRound || blocked(x, z)) continue;

      // Scenic view: prefer a spot with coastline/hills visible 420-950 units away
      let bestViewYaw = 0;
      let scenicScore = 0;
      for (const dir of DIRS_8) {
        if (waterLevel - getElevation(x + dir.dx * 80, z + dir.dz * 80) < 5.0) {
          continue;
        }
        let landSight = 0;
        for (const dist of [420, 650, 900]) {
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
  let pier =
    pickBestShoreSpot(getElevation, safeBlocked, waterLevel, rng, {
      xMin: -1200,
      xMax: 7600,
      zMin: -6400,
      zMax: 6400,
      step: 640,
      wantSheltered: false,
      minWaterDepth: 3.5,
      maxWaterDepth: 0,
      avoid: pond,
    }) ||
    pickBestShoreSpot(getElevation, safeBlocked, waterLevel, rng, {
      xMin: -6000,
      xMax: 9500,
      zMin: -9000,
      zMax: 9000,
      step: 720,
      wantSheltered: false,
      minWaterDepth: 2.0,
      maxWaterDepth: 0,
      avoid: pond,
    });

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

// --- CATCH PICKER ---
export function pickCatch(spotId, isNight = false, rng = Math.random) {
  const pool = FISHING_CATCHES.filter((c) => c.spot === spotId);
  const list = pool.length ? pool : FISHING_CATCHES;
  let total = 0;
  const weights = list.map((item) => {
    const w = item.weight * (isNight && item.nightBoost ? item.nightBoost : 1);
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
  const sizeCm = Math.round(
    chosen.minCm + rng() * (chosen.maxCm - chosen.minCm)
  );
  return {
    ...chosen,
    sizeCm,
  };
}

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

export function stepAmbientFish(
  fishList,
  delta,
  centerX,
  centerZ,
  aheadX,
  aheadZ,
  bobber = null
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

  const baseX = centerX + aheadX * 34;
  const baseZ = centerZ + aheadZ * 34;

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
      const standOff = bobber.biting ? 1.2 : 5.5;
      const toX = f.x - bobber.x;
      const toZ = f.z - bobber.z;
      const dist = Math.hypot(toX, toZ) || 1;
      targetX = bobber.x + (toX / dist) * standOff;
      targetZ = bobber.z + (toZ / dist) * standOff;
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
        f.heading = Math.atan2(vx, vz);
      }
      f.x = nx;
      f.z = nz;
    }
  }
}

// --- CHILL FISHING STATE MACHINE ---
export function createFishingState(spotId = 'pond', seed = 1) {
  return {
    spotId,
    phase: 'idle', // 'idle' | 'charging' | 'casting' | 'waiting' | 'bite' | 'reeling' | 'caught'
    time: 0,
    phaseTime: 0,
    charge: 0.45,
    chargeDir: 1,
    castDist: 32,
    castAimOffset: 0, // radians left/right from center
    bobber: {x: 0, y: 0, z: 0, startX: 0, startZ: 0, targetX: 0, targetZ: 0},
    waitDuration: 5.0,
    nibblesLeft: 1,
    nextNibbleAt: 3.0,
    lastCatch: null,
    caughtCount: 0,
    basket: [], // recent catches (most recent first)
    rng: makeFishingRng((seed | 0) ^ 0x2f15a7),
  };
}

export function startCharge(fs) {
  if (fs.phase === 'caught') {
    fs.phase = 'idle';
    fs.phaseTime = 0;
  }
  if (fs.phase !== 'idle') return false;
  fs.phase = 'charging';
  fs.phaseTime = 0;
  fs.charge = 0.35;
  fs.chargeDir = 1;
  return true;
}

export function releaseCast(fs, originX, originZ, yaw, waterY) {
  if (fs.phase === 'idle') {
    // Single tap cast: comfortable medium cast
    fs.charge = 0.55;
  } else if (fs.phase !== 'charging') {
    return false;
  }
  const dist = CAST_RANGE.MIN + fs.charge * (CAST_RANGE.MAX - CAST_RANGE.MIN);
  const castYaw = yaw + fs.castAimOffset;
  fs.castDist = dist;
  fs.bobber.startX = originX;
  fs.bobber.startZ = originZ;
  fs.bobber.targetX = originX + Math.sin(castYaw) * dist;
  fs.bobber.targetZ = originZ + Math.cos(castYaw) * dist;
  fs.bobber.x = originX;
  fs.bobber.y = waterY + 6;
  fs.bobber.z = originZ;
  fs.phase = 'casting';
  fs.phaseTime = 0;
  return true;
}

export function pullLine(fs) {
  if (fs.phase === 'bite') {
    fs.phase = 'reeling';
    fs.phaseTime = 0;
    return 'hooked';
  }
  if (fs.phase === 'waiting') {
    // Gently retrieve the line back to idle (no penalty!)
    fs.phase = 'idle';
    fs.phaseTime = 0;
    return 'retrieved';
  }
  if (fs.phase === 'caught') {
    fs.phase = 'idle';
    fs.phaseTime = 0;
    return 'dismissed';
  }
  return null;
}

/**
 * Advances the fishing state machine by `delta` seconds and returns a list of
 * discrete events so fishing.js can trigger ripples, audio, and haptics:
 *   'landed' | 'nibble' | 'bite' | 'swam_away' | 'caught' | 'cleared'
 */
export function stepFishing(fs, delta, isNight = false) {
  const events = [];
  fs.time += delta;
  fs.phaseTime += delta;

  if (fs.phase === 'charging') {
    fs.charge += fs.chargeDir * delta * 0.95;
    if (fs.charge >= 1) {
      fs.charge = 1;
      fs.chargeDir = -1;
    } else if (fs.charge <= 0.2) {
      fs.charge = 0.2;
      fs.chargeDir = 1;
    }
  } else if (fs.phase === 'casting') {
    const u = Math.min(1, fs.phaseTime / CAST_FLIGHT_TIME);
    fs.bobber.x = fs.bobber.startX + (fs.bobber.targetX - fs.bobber.startX) * u;
    fs.bobber.z = fs.bobber.startZ + (fs.bobber.targetZ - fs.bobber.startZ) * u;
    if (u >= 1) {
      fs.phase = 'waiting';
      fs.phaseTime = 0;
      fs.waitDuration = 3.6 + fs.rng() * 4.4;
      fs.nibblesLeft = 1 + (fs.rng() < 0.55 ? 1 : 0);
      fs.nextNibbleAt = fs.waitDuration * (0.45 + fs.rng() * 0.2);
      events.push('landed');
    }
  } else if (fs.phase === 'waiting') {
    if (fs.nibblesLeft > 0 && fs.phaseTime >= fs.nextNibbleAt) {
      fs.nibblesLeft--;
      fs.nextNibbleAt =
        fs.phaseTime + Math.max(0.85, (fs.waitDuration - fs.phaseTime) * 0.55);
      events.push('nibble');
    }
    if (fs.phaseTime >= fs.waitDuration) {
      fs.phase = 'bite';
      fs.phaseTime = 0;
      events.push('bite');
    }
  } else if (fs.phase === 'bite') {
    if (fs.phaseTime >= BITE_WINDOW) {
      // Chill: the fish gently swims off and another comes along soon
      fs.phase = 'waiting';
      fs.phaseTime = 0;
      fs.waitDuration = 3.2 + fs.rng() * 3.8;
      fs.nibblesLeft = 1;
      fs.nextNibbleAt = fs.waitDuration * 0.55;
      events.push('swam_away');
    }
  } else if (fs.phase === 'reeling') {
    const u = Math.min(1, fs.phaseTime / REEL_TIME);
    const ease = 1 - (1 - u) * (1 - u);
    fs.bobber.x =
      fs.bobber.targetX + (fs.bobber.startX - fs.bobber.targetX) * ease;
    fs.bobber.z =
      fs.bobber.targetZ + (fs.bobber.startZ - fs.bobber.targetZ) * ease;
    if (u >= 1) {
      const catchItem = pickCatch(fs.spotId, isNight, fs.rng);
      fs.lastCatch = catchItem;
      fs.caughtCount++;
      fs.basket.unshift(catchItem);
      if (fs.basket.length > 24) fs.basket.length = 24;
      fs.phase = 'caught';
      fs.phaseTime = 0;
      events.push('caught');
    }
  } else if (fs.phase === 'caught') {
    if (fs.phaseTime >= CATCH_DISPLAY_TIME) {
      fs.phase = 'idle';
      fs.phaseTime = 0;
      events.push('cleared');
    }
  }

  return events;
}
