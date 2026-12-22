// --- BIRDS: ECOLOGY, FORMATIONS & BEHAVIOR STATE MACHINES ---
// Pure math and deterministic data structures (no three.js or DOM), shared by
// the terrain web workers (terrain-gen.js), the main-thread bird runtime
// (birds.js), and the headless simulation test suite (scripts/test-birds.js).
//
// Nine ecological archetypes tailored to Chill Flight's biomes (including
// reactive ground, marsh-reed, beach, and meadow flocks that flush on low passes):
//   - goose:     High-altitude asymmetric V/J echelons + grazing meadow flocks.
//   - hawk:      Inland thermal climber (drifts downwind while spiraling up,
//                glides upwind to next thermal) with occasional hunting stoops.
//   - seagull:   Coastal/lighthouse/sea-arch/boat wheeler + loafing beach flocks.
//   - heron:     Swamp/bayou/river skimmer & reed wader (Great Blue & White Egret).
//   - pelican:   Coastal foraging pelicans wheeling, skimming swells & plunge-fishing.
//   - swallow:   Agile low-AGL meadow/canyon/waterfall insect darter.
//   - raven:     Mountain/canyon/cuesta ridge-lift surfer with playful 360 rolls.
//   - albatross: Deep-ocean dynamic soarer carving figure-8 wind-gradient S-turns.
//   - duck:      Mallard drakes & hens dabbling in marshy reeds & calm shallows,
//                bursting off the water with splashes when startled.

const TAU = Math.PI * 2;
// Ground under each bird is probed this often (s; the caller can pass a
// slower env.floorProbeInterval for far birds), this far ahead along its
// path (s), and the bird kept this far (units) above it
const FLOOR_PROBE_INTERVAL = 0.12;
const FLOOR_PROBE_LEAD = 1.35;
const FLOOR_CLEARANCE = 6;
// The probed ground changes in steps (one new reading per probe), so the
// floor a bird keeps above follows it on a critically damped spring of this
// stiffness (1/s): its height and climb rate both change smoothly
const FLOOR_FOLLOW_OMEGA = 5.2;
// How fast (per second, times the push) an orbiting bird raises its circle
// when the ground keeps lifting it
const ORBIT_CIRCLE_RAISE = 1.1;
// Gulls circling higher than this over the water (raised over a hill)
// wheel on instead of plunging for fish
const GULL_MAX_PLUNGE_HEIGHT = 150;
// Airborne height also rides a stiffer spring (1/s), which rounds off the
// jumps where a flight path hands over to the next (soar -> hover -> dive ->
// climb out) without visibly lagging the dive itself
const HEIGHT_FOLLOW_OMEGA = 12;

export const BIRD_STATES = {
  ROOST: 'roost',
  FLUSH: 'flush',
  SETTLE: 'settle',
  CRUISE: 'cruise',
  SOAR: 'soar',
  THERMAL: 'thermal',
  GLIDE: 'glide',
  KITE: 'kite',
  FORAGE: 'forage',
  SKIM: 'skim',
  DART: 'dart',
  PLAY: 'play',
  EVADE: 'evade',
  REGROUP: 'regroup',
};

// Per-species profile: visual scale, exact model half-wingspan (bird-models.js),
// squared cull distance, diurnal light floor, rain shelter threshold (above
// this rain intensity, non-hardy flyers thin out), wing kinematics, and base
// startle distance (units).
export const BIRD_SPECIES = {
  goose: {
    scaleMin: 3.3,
    scaleMax: 3.7,
    halfSpan: 5.9,
    drawDistSq: 5600 * 5600, // migratory V-geese use propLodSq; meadow geese use drawDistSq
    minDayFactor: 0.08,
    maxRain: 0.92,
    flapSpeed: 6.0,
    flapAmp: 0.45,
    dihedral: 0.02,
    startleRadius: 155,
    roostStartleRadius: 185,
    evadeDuration: 5.2,
    evadeDist: 105,
  },
  hawk: {
    scaleMin: 3.8,
    scaleMax: 4.4,
    halfSpan: 5.35,
    drawDistSq: 6600 * 6600,
    minDayFactor: 0.14,
    maxRain: 0.65,
    flapSpeed: 5.8,
    flapAmp: 0.42,
    dihedral: 0.08, // classic Buteo V-dihedral while soaring
    startleRadius: 115,
    evadeDuration: 4.2,
    evadeDist: 85,
  },
  seagull: {
    scaleMin: 2.5,
    scaleMax: 3.4,
    halfSpan: 5.05,
    drawDistSq: 5800 * 5800,
    minDayFactor: 0.08,
    maxRain: 0.95,
    flapSpeed: 7.0,
    flapAmp: 0.42,
    dihedral: 0.03,
    startleRadius: 95,
    roostStartleRadius: 175,
    evadeDuration: 3.8,
    evadeDist: 65,
  },
  heron: {
    scaleMin: 3.6,
    scaleMax: 4.3,
    halfSpan: 5.85,
    drawDistSq: 5600 * 5600,
    minDayFactor: 0.05, // active at dawn and dusk in the marshes
    maxRain: 0.85,
    flapSpeed: 3.9, // slow, deep, majestic strokes
    flapAmp: 0.54,
    dihedral: -0.04, // slightly bowed/cupped wings
    startleRadius: 125,
    roostStartleRadius: 180,
    evadeDuration: 4.6,
    evadeDist: 70,
  },
  pelican: {
    scaleMin: 3.8,
    scaleMax: 4.5,
    halfSpan: 5.95,
    drawDistSq: 6000 * 6000,
    minDayFactor: 0.09,
    maxRain: 0.9,
    flapSpeed: 4.7,
    flapAmp: 0.4,
    dihedral: 0.03,
    startleRadius: 105,
    evadeDuration: 4.2,
    evadeDist: 70,
  },
  swallow: {
    scaleMin: 1.55,
    scaleMax: 1.95,
    halfSpan: 4.15,
    drawDistSq: 3200 * 3200, // tiny agile flyers: tighter cull saves draw calls
    minDayFactor: 0.14,
    maxRain: 0.48, // insectivores shelter when rain sets in
    flapSpeed: 11.2,
    flapAmp: 0.44,
    dihedral: -0.02,
    startleRadius: 85,
    evadeDuration: 2.6,
    evadeDist: 52,
  },
  raven: {
    scaleMin: 3.0,
    scaleMax: 3.6,
    halfSpan: 5.15,
    drawDistSq: 5800 * 5800,
    minDayFactor: 0.05,
    maxRain: 0.82,
    flapSpeed: 6.2,
    flapAmp: 0.43,
    dihedral: 0.04,
    startleRadius: 88,
    evadeDuration: 3.4,
    evadeDist: 62,
  },
  albatross: {
    scaleMin: 5.2,
    scaleMax: 6.1, // giant open-ocean wingspan
    halfSpan: 7.75,
    drawDistSq: 7200 * 7200,
    minDayFactor: 0.06,
    maxRain: 1.0, // flies right through ocean squalls
    flapSpeed: 3.4,
    flapAmp: 0.3,
    dihedral: 0.02,
    startleRadius: 120,
    evadeDuration: 4.5,
    evadeDist: 85,
  },
  duck: {
    scaleMin: 2.35,
    scaleMax: 2.85,
    halfSpan: 4.8,
    drawDistSq: 4800 * 4800,
    minDayFactor: 0.06,
    maxRain: 0.95,
    flapSpeed: 8.6,
    flapAmp: 0.42,
    dihedral: 0.01,
    startleRadius: 105,
    roostStartleRadius: 175,
    evadeDuration: 3.4,
    evadeDist: 62,
  },
  plover: {
    scaleMin: 1.25,
    scaleMax: 1.55,
    halfSpan: 4.15,
    drawDistSq: 3800 * 3800,
    minDayFactor: 0.07,
    maxRain: 0.9,
    flapSpeed: 9.2,
    flapAmp: 0.42,
    dihedral: -0.01,
    startleRadius: 90,
    roostStartleRadius: 170,
    evadeDuration: 3.0,
    evadeDist: 55,
  },
  sparrow: {
    scaleMin: 1.05,
    scaleMax: 1.25,
    halfSpan: 3.0,
    drawDistSq: 1500 * 1500, // tiny: only worth drawing (and stepping) close up
    minDayFactor: 0.12,
    maxRain: 0.6, // songbirds tuck into the hedges in heavy rain
    flapSpeed: 14.5,
    flapAmp: 0.52,
    dihedral: 0.02,
    startleRadius: 70,
    roostStartleRadius: 150,
    evadeDuration: 2.2,
    evadeDist: 40,
  },
};

// Habitat latitude & chance constants (units: negative Z is North, positive Z South)
export const HABITAT_LIMITS = {
  GULL_MAX_NORTH: -22000,
  PELICAN_MAX_NORTH: -14500,
  HERON_MAX_NORTH: -15500,
  SWALLOW_MAX_NORTH: -16500,
  ALBATROSS_MAX_NORTH: -19500,
  SPARROW_MAX_NORTH: -24000,
  RAVEN_MAX_NORTH: -28500,
  GOOSE_MAX_NORTH: -26000,
  DUCK_MAX_NORTH: -20500,
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Critically damped spring step (as in Unity's SmoothDamp): moves
// data[key] toward target with its rate in data[velKey], so position and
// velocity never jump even when the target does. Stable for any dt
function springTo(data, key, velKey, target, omega, dt) {
  const x = omega * dt;
  const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = data[key] - target;
  const temp = (data[velKey] + omega * change) * dt;
  data[velKey] = (data[velKey] - omega * temp) * decay;
  data[key] = target + (change + temp) * decay;
  return data[key];
}

// Smooth maximum of a and b: equals the larger one when they're far apart
// and rounds the corner over a width of k, so a path that meets the floor
// bends up onto it instead of kinking
function smoothMax(a, b, k) {
  if (k <= 0) return a > b ? a : b;
  const d = a - b;
  return (a + b + Math.sqrt(d * d + k * k)) * 0.5;
}

// First-order ease of a toward b at the given rate (1/s), frame-rate independent
function easeToward(a, b, rate, dt) {
  return a + (b - a) * (1 - Math.exp(-rate * dt));
}

function smoothstep(x, e0, e1) {
  const t = clamp((x - e0) / (e1 - e0 || 1), 0, 1);
  return t * t * (3 - 2 * t);
}

export function wrapAngle(a) {
  a = a % TAU;
  if (a > Math.PI) a -= TAU;
  else if (a < -Math.PI) a += TAU;
  return a;
}

function lerpAngle(a, b, t) {
  return a + wrapAngle(b - a) * t;
}

function rotateXZ(x, z, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return {x: x * s + z * c, z: z * s - x * c};
}

// Local frame matching Three.js YXZ yaw (`rotY = 0` faces -Z, `+rotY` turns left):
// right is (+cos(rotY), -sin(rotY)), back is (+sin(rotY), +cos(rotY)).
function localToWorldXZ(rightOff, backOff, rotY, out) {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  out.x = rightOff * c + backOff * s;
  out.z = -rightOff * s + backOff * c;
  return out;
}

const _slot = {x: 0, z: 0};

// Evaluates a migratory goose flock's sweeping S-curve heading offset (rad) and
// angular turn rate (rad/s) at time `t`. Pure function of shared flock curve
// parameters so every goose in a skein curves coherently with zero cross-bird state.
function gooseCurveOffset(t, amp, freq, phase) {
  const a1 = t * freq + phase;
  const a2 = t * freq * 0.43 + phase * 1.7;
  return amp * (Math.sin(a1) + 0.28 * Math.sin(a2));
}

function gooseCurveRate(t, amp, freq, phase) {
  const a1 = t * freq + phase;
  const a2 = t * freq * 0.43 + phase * 1.7;
  return amp * freq * (Math.cos(a1) + 0.28 * 0.43 * Math.cos(a2));
}

// --- CHUNK HABITAT SPAWNER (WORKER-SAFE) ---
// Deterministically populates `birds` for a terrain chunk based on its biome,
// water coverage, relief, landmarks, and world coordinates.
export function generateChunkBirds({
  worldOffsetX,
  worldOffsetZ,
  chunkSize,
  waterLevel,
  waterShare,
  minElev = 0,
  maxElev = 0,
  swampFactor = 0,
  farmFactor = 0,
  canyonFactor = 0,
  fallsFactor = 0,
  snowFactor = 0,
  desertFactor = 0,
  isAlienChunk = false,
  lighthousePos = null,
  sailboatPositions = null,
  rockArchPositions = null,
  pierPositions = null,
  reedPositions = null,
  hedgePositions = null,
  housePositions = null,
  isClearGround = null,
  windDirX = 0.8,
  windDirZ = 0.6,
  getElev,
  rng,
}) {
  const birds = [];
  if (isAlienChunk) return birds;

  const rand = (lo, hi) => lo + rng() * (hi - lo);
  const elevSpan = Math.max(0, maxElev - minElev);
  const windLen = Math.hypot(windDirX, windDirZ) || 1;
  const wx = windDirX / windLen;
  const wz = windDirZ / windLen;

  // Samples 8 perimeter points + center around an orbit so birds spawning near
  // sheer canyon walls or volcanic cliffs start cleanly above the highest rim
  // their orbit crosses (consumes zero rng() calls to preserve determinism).
  const orbitPeakElev = (cx, cz, rx, rz) => {
    let peak = Math.max(waterLevel, getElev(cx, cz));
    const dx = rx * 0.7071;
    const dz = rz * 0.7071;
    const pts = [
      [cx + rx, cz],
      [cx - rx, cz],
      [cx, cz + rz],
      [cx, cz - rz],
      [cx + dx, cz + dz],
      [cx - dx, cz + dz],
      [cx + dx, cz - dz],
      [cx - dx, cz - dz],
      [cx + rx * 0.5, cz],
      [cx - rx * 0.5, cz],
      [cx, cz + rz * 0.5],
      [cx, cz - rz * 0.5],
    ];
    for (let k = 0; k < pts.length; k++) {
      const h = getElev(pts[k][0], pts[k][1]);
      if (h > peak) peak = h;
    }
    return peak;
  };

  const pushGullFlock = (cx, cz, cy, count, radius) => {
    const rimPeak = orbitPeakElev(cx, cz, radius * 1.55, radius * 1.55);
    const safeBaseCy = Math.max(cy, rimPeak + 24);
    for (let i = 0; i < count; i++) {
      const r = radius * rand(0.85, 1.65);
      const ang = rng() * TAU;
      const baseCy = safeBaseCy + rand(-18, 22);
      birds.push({
        type: 'seagull',
        scale: rand(2.5, 3.4),
        x: cx + Math.cos(ang) * r,
        y: baseCy,
        z: cz + Math.sin(ang) * r,
        speed: rand(24, 31),
        circleSpeed: rand(0.38, 0.58) * (rng() < 0.5 ? 1 : -1),
        circleRadius: r,
        cx,
        cy: baseCy,
        cz,
        angle: ang,
        flapPhase: rng() * TAU,
        flapSpeed: rand(6.4, 7.6),
        flapDuration: rand(2.0, 3.8),
        soarDuration: rand(3.2, 5.8),
        stateTimer: rand(4, 18),
        nextForageWait: rand(12, 28),
        weatherSeed: rng(),
      });
    }
  };

  // 1. Landmark anchor flocks: lighthouses, sea arches, piers, and sailboats
  if (lighthousePos && worldOffsetZ >= HABITAT_LIMITS.GULL_MAX_NORTH) {
    pushGullFlock(
      worldOffsetX + lighthousePos.x,
      worldOffsetZ + lighthousePos.z,
      lighthousePos.y + 145,
      3 + Math.floor(rng() * 3),
      46
    );
  }

  if (
    rockArchPositions &&
    rockArchPositions.length > 0 &&
    waterShare > 0.1 &&
    worldOffsetZ >= HABITAT_LIMITS.GULL_MAX_NORTH &&
    rng() < 0.65
  ) {
    const arch = rockArchPositions[0];
    const ax = worldOffsetX + (arch.x || 0);
    const az = worldOffsetZ + (arch.z || 0);
    const ay = Math.max(waterLevel, getElev(ax, az)) + 85;
    pushGullFlock(ax, az, ay, 3 + Math.floor(rng() * 3), 55);
  }

  if (
    sailboatPositions &&
    sailboatPositions.length > 0 &&
    worldOffsetZ >= HABITAT_LIMITS.GULL_MAX_NORTH &&
    rng() < 0.35
  ) {
    const boat =
      sailboatPositions[Math.floor(rng() * sailboatPositions.length)];
    pushGullFlock(
      worldOffsetX + boat.x,
      worldOffsetZ + boat.z,
      waterLevel + rand(38, 65),
      2 + Math.floor(rng() * 3),
      38
    );
  }

  // 2. Swamp, marsh, river & waterfall skimmers: Herons & Great Egrets
  const isMarshy =
    worldOffsetZ >= HABITAT_LIMITS.HERON_MAX_NORTH &&
    (swampFactor > 0.28 ||
      fallsFactor > 0.2 ||
      (waterShare > 0.04 &&
        waterShare < 0.65 &&
        minElev < waterLevel + 6 &&
        elevSpan < 55));
  if (isMarshy && rng() < (swampFactor > 0.35 ? 0.38 : 0.14)) {
    const pairCount = rng() < 0.35 ? 2 : 1;
    // Variant 0: Great Blue Heron, Variant 1: White Egret (common in warm bayous)
    const variant = rng() < (swampFactor > 0.4 ? 0.45 : 0.25) ? 1 : 0;
    const hx = worldOffsetX + rand(-0.38, 0.38) * chunkSize;
    const hz = worldOffsetZ + rand(-0.38, 0.38) * chunkSize;
    const groundH = Math.max(waterLevel, getElev(hx, hz));
    const heading = rng() * TAU;
    for (let i = 0; i < pairCount; i++) {
      birds.push({
        type: 'heron',
        variant,
        scale: rand(3.6, 4.3),
        x: hx + i * 28,
        y: groundH + rand(20, 36) + i * 4,
        z: hz + i * 22,
        cx: hx,
        cy: groundH + rand(22, 36),
        cz: hz,
        rotY: heading,
        speed: rand(19, 23),
        patrolRadius: rand(130, 210),
        angle: rng() * TAU + i * 0.22,
        flapPhase: rng() * TAU,
        flapSpeed: rand(3.8, 4.6),
        flapDuration: rand(5.5, 8.5),
        soarDuration: rand(2.2, 4.0),
        stateTimer: rand(5, 14),
        weatherSeed: rng(),
      });
    }
  }

  // 3. Coastal foraging pelicans: independent wide-wheeling Brown Pelicans over baitballs & piers
  const isTemperateCoast =
    worldOffsetZ >= HABITAT_LIMITS.PELICAN_MAX_NORTH &&
    waterShare >= 0.18 &&
    waterShare <= 0.92;
  const hasPier = pierPositions && pierPositions.length > 0;
  if (isTemperateCoast && rng() < (hasPier ? 0.34 : 0.16)) {
    // Try up to 4 samples inside the chunk to find a spot over open water
    let px = worldOffsetX;
    let pz = worldOffsetZ;
    let overWater = false;
    for (let s = 0; s < 4; s++) {
      const tx = worldOffsetX + rand(-0.4, 0.4) * chunkSize;
      const tz = worldOffsetZ + rand(-0.4, 0.4) * chunkSize;
      if (getElev(tx, tz) < waterLevel - 1.5) {
        px = tx;
        pz = tz;
        overWater = true;
        break;
      }
    }
    if (overWater) {
      const groupSize = 2 + Math.floor(rng() * 3); // 2..4 independent pelicans
      const mainDir = rng() < 0.5 ? 1 : -1;
      for (let i = 0; i < groupSize; i++) {
        // Each pelican gets its own center offset, wide wheeling radius, speed,
        // altitude band, and independent forage timer so they never look like a
        // rigid single-file train on a circular track
        const cx = px + rand(-55, 55);
        const cz = pz + rand(-55, 55);
        const pRad = rand(115, 225);
        const pAng = rng() * TAU;
        const dirSign = rng() < 0.78 ? mainDir : -mainDir;
        const angSpeed = rand(0.16, 0.28) * dirSign;
        const skimOffset = rand(9.0, 16.5);
        const soarOffset = rand(56, 88);
        const startHigh = rng() < 0.45;
        const initY = waterLevel + (startHigh ? soarOffset : skimOffset);
        birds.push({
          type: 'pelican',
          scale: rand(3.8, 4.4),
          x: cx + Math.cos(pAng) * pRad,
          y: initY,
          z: cz + Math.sin(pAng) * pRad,
          cx,
          cy: waterLevel + skimOffset,
          cz,
          skimOffset,
          soarOffset,
          state: startHigh ? BIRD_STATES.SOAR : BIRD_STATES.SKIM,
          circleRadius: pRad,
          circleSpeed: angSpeed,
          angle: pAng,
          rank: i,
          flapPhase: rng() * TAU,
          flapSpeed: rand(4.4, 5.1),
          flapDuration: rand(1.9, 2.6),
          soarDuration: rand(5.2, 8.2),
          stateTimer: rand(4, 22),
          nextForageWait: rand(16, 36),
          weatherSeed: rng(),
        });
      }
    }
  }

  // 4. Open-ocean dynamic soarers: Wandering Albatross
  if (
    waterShare >= 0.94 &&
    worldOffsetZ >= HABITAT_LIMITS.ALBATROSS_MAX_NORTH &&
    rng() < 0.09
  ) {
    const ax = worldOffsetX + rand(-0.35, 0.35) * chunkSize;
    const az = worldOffsetZ + rand(-0.35, 0.35) * chunkSize;
    // Cross-wind axis (-wz, wx) is the main sweeping span, carving broad
    // figure-8 dynamic-soaring S-turns into and downwind at 42-75 units/s
    const crossSign = rng() < 0.5 ? 1 : -1;
    const initPhase = rng() * TAU;
    const crossAmp = rand(330, 410);
    const windAmp = rand(125, 160);
    const crossX = -wz * crossSign;
    const crossZ = wx * crossSign;
    const initCross = Math.sin(initPhase) * crossAmp;
    const initWind = -Math.sin(initPhase * 2) * windAmp;
    const initY = waterLevel + 54 + Math.sin(initPhase * 2) * 22;
    birds.push({
      type: 'albatross',
      scale: rand(5.2, 6.0),
      x: ax + crossX * initCross + wx * initWind,
      y: initY,
      z: az + crossZ * initCross + wz * initWind,
      cx: ax,
      cy: waterLevel + 54,
      cz: az,
      windX: wx,
      windZ: wz,
      crossSign,
      crossAmp,
      windAmp,
      soarPhase: initPhase,
      soarFreq: rand(0.155, 0.195),
      speed: rand(48, 68),
      flapPhase: rng() * TAU,
      flapSpeed: 3.6,
      flapDuration: 0.85,
      soarDuration: 18.0, // ~95% locked-wing dynamic soaring
      weatherSeed: rng(),
    });
  }

  // 5. Shoreline gulls vs inland raptors, swallows, and ridge ravens
  const gullChance =
    worldOffsetZ < HABITAT_LIMITS.GULL_MAX_NORTH
      ? 0
      : waterShare >= 0.92
        ? 0.035
        : waterShare > 0.08
          ? 0.18
          : 0;
  const mainRoll = rng();
  if (mainRoll < gullChance) {
    const cx = worldOffsetX + rand(-0.45, 0.45) * chunkSize;
    const cz = worldOffsetZ + rand(-0.45, 0.45) * chunkSize;
    const cy = Math.max(waterLevel, getElev(cx, cz)) + rand(42, 98);
    pushGullFlock(cx, cz, cy, 2 + Math.floor(rng() * 4), 52);
  } else if (waterShare < 0.48) {
    // Lowland meadows, farmlands, canyon & waterfall: agile Barn Swallows
    const swallowHabitat =
      worldOffsetZ >= HABITAT_LIMITS.SWALLOW_MAX_NORTH &&
      (farmFactor > 0.12 || fallsFactor > 0.15 || canyonFactor > 0.25);
    if (swallowHabitat && rng() < (farmFactor > 0.25 ? 0.34 : 0.22)) {
      const sx = worldOffsetX + rand(-0.35, 0.35) * chunkSize;
      const sz = worldOffsetZ + rand(-0.35, 0.35) * chunkSize;
      const groundH = orbitPeakElev(sx, sz, 84, 84);
      const swarmSize = 5 + Math.floor(rng() * 4); // 5..8 swallows
      for (let i = 0; i < swarmSize; i++) {
        const yInit = groundH + rand(20, 38);
        const yCy = groundH + rand(22, 36);
        birds.push({
          type: 'swallow',
          scale: rand(1.55, 1.95),
          x: sx + rand(-35, 35),
          y: yInit,
          z: sz + rand(-35, 35),
          cx: sx,
          cy: yCy,
          cz: sz,
          orbitA: rand(42, 78),
          orbitB: rand(28, 56),
          orbitRot: rng() * TAU,
          angle: rng() * TAU,
          dartSpeed: rand(0.95, 1.35) * (rng() < 0.5 ? 1 : -1),
          jinkFreq: rand(2.4, 3.6),
          jinkPhase: rng() * TAU,
          flapPhase: rng() * TAU,
          flapSpeed: rand(10.5, 12.2),
          flapDuration: rand(1.1, 2.0),
          soarDuration: rand(0.7, 1.4),
          weatherSeed: rng(),
        });
      }
    }

    // High relief ridges, canyons, cliffs & upland crags: Cliff Ravens
    const isRidge =
      worldOffsetZ >= HABITAT_LIMITS.RAVEN_MAX_NORTH &&
      (elevSpan > 85 || canyonFactor > 0.15 || maxElev > waterLevel + 175);
    if (isRidge && rng() < 0.32) {
      // Sample 4 spots in the chunk and anchor ravens above the highest crag
      // so they wheel prominently against the sky above the ridgeline
      let rx = worldOffsetX;
      let rz = worldOffsetZ;
      let bestH = -Infinity;
      for (let s = 0; s < 4; s++) {
        const tx = worldOffsetX + rand(-0.38, 0.38) * chunkSize;
        const tz = worldOffsetZ + rand(-0.38, 0.38) * chunkSize;
        const th = getElev(tx, tz);
        if (th > bestH) {
          bestH = th;
          rx = tx;
          rz = tz;
        }
      }
      const groundH = orbitPeakElev(rx, rz, 210, 210);
      const groupCount = 3 + Math.floor(rng() * 3); // 3..5 ravens surfing ridge
      // Ridge patrol axis perpendicular to wind
      const ridgeAxisX = -wz;
      const ridgeAxisZ = wx;
      const perpX = -ridgeAxisZ;
      const perpZ = ridgeAxisX;
      for (let i = 0; i < groupCount; i++) {
        const cx = rx + rand(-35, 35);
        const cz = rz + rand(-35, 35);
        const cy = groundH + rand(65, 115);
        const halfLen = rand(145, 215);
        const width = rand(52, 82);
        const ang = rng() * TAU;
        const initAlong = Math.sin(ang) * halfLen;
        const initAcross = Math.cos(ang) * width;
        birds.push({
          type: 'raven',
          scale: rand(3.6, 4.3),
          x: cx + ridgeAxisX * initAlong + perpX * initAcross,
          y: cy,
          z: cz + ridgeAxisZ * initAlong + perpZ * initAcross,
          cx,
          cy,
          cz,
          axisX: ridgeAxisX,
          axisZ: ridgeAxisZ,
          ridgeHalfLen: halfLen,
          ridgeWidth: width,
          angle: ang,
          circleSpeed: rand(0.26, 0.36) * (rng() < 0.5 ? 1 : -1),
          flapPhase: rng() * TAU,
          flapSpeed: rand(5.8, 6.8),
          flapDuration: rand(1.8, 3.0),
          soarDuration: rand(4.5, 7.5),
          nextPlayWait: rand(14, 32),
          weatherSeed: rng(),
        });
      }
    } else if (rng() < 0.19) {
      // Inland thermal columns: Red-Tailed Hawk
      const hx = worldOffsetX + rand(-0.42, 0.42) * chunkSize;
      const hz = worldOffsetZ + rand(-0.42, 0.42) * chunkSize;
      const groundH = orbitPeakElev(hx, hz, 225, 225);
      const baseAlt = Math.max(
        groundH + 55,
        Math.min(480, groundH + rand(145, 290))
      );
      const hRad = rand(135, 225);
      const hAng = rng() * TAU;
      birds.push({
        type: 'hawk',
        scale: rand(3.8, 4.4),
        x: hx + Math.cos(hAng) * hRad,
        y: baseAlt,
        z: hz + Math.sin(hAng) * hRad,
        rotY: rng() * TAU,
        cx: hx,
        cy: baseAlt,
        cz: hz,
        homeX: hx,
        homeY: baseAlt,
        homeZ: hz,
        circleSpeed: rand(0.3, 0.46) * (rng() < 0.5 ? 1 : -1),
        circleRadius: hRad,
        thermalTop: baseAlt + rand(95, 155),
        climbRate: rand(6.5, 10.5),
        angle: hAng,
        flapPhase: rng() * TAU,
        flapSpeed: rand(5.4, 6.4),
        flapDuration: rand(2.2, 3.6),
        soarDuration: rand(5.5, 9.0),
        nextStoopWait: rand(28, 55),
        weatherSeed: rng(),
      });
    }
  }

  // 6. High-altitude migratory V / J-echelon Canada Geese
  if (worldOffsetZ >= HABITAT_LIMITS.GOOSE_MAX_NORTH && rng() < 0.042) {
    const flockSize = 7 + Math.floor(rng() * 7); // 7..13 geese
    // Vary skein silhouette: classic asymmetric V, tight steep chevron,
    // wide wavy V, or lopsided / single-arm diagonal J-echelon
    const styleRoll = rng();
    const heavySign = rng() < 0.5 ? -1 : 1; // -1 = left-heavy, +1 = right-heavy
    let latRatio;
    let spacing;
    let armBias = 0;
    let shortArmCap = 99;
    if (styleRoll < 0.45) {
      // Classic asymmetric V (~37-48 deg half-angle)
      latRatio = rand(0.76, 1.12);
      spacing = rand(29, 37);
      armBias = Math.floor(rng() * 3);
    } else if (styleRoll < 0.65) {
      // Tight steep chevron (~33-38 deg)
      latRatio = rand(0.64, 0.78);
      spacing = rand(30, 36);
      armBias = Math.floor(rng() * 2);
    } else if (styleRoll < 0.8) {
      // Wide open V (~48-53 deg)
      latRatio = rand(1.1, 1.34);
      spacing = rand(32, 40);
      armBias = Math.floor(rng() * 3);
    } else {
      // Lopsided or single-arm diagonal J-echelon (0-1 birds on short arm)
      latRatio = rand(0.78, 1.1);
      spacing = rand(29, 36);
      shortArmCap = rng() < 0.45 ? 0 : 1;
    }
    const stragglerCount =
      flockSize >= 9 && rng() < 0.45 ? (rng() < 0.55 ? 1 : 2) : 0;
    const stepPerRow = rand(1.1, 2.2); // subtle upward stepping down each arm

    const baseX = worldOffsetX + rand(-0.45, 0.45) * chunkSize;
    const baseZ = worldOffsetZ + rand(-0.45, 0.45) * chunkSize;
    const baseY = Math.min(
      1200,
      Math.max(waterLevel, getElev(baseX, baseZ)) + rand(400, 960)
    );
    const baseRotY = rng() * TAU;
    const speed = rand(54, 66); // units/s (~1.1-1.3 * 50 in legacy scale)
    const leaderFlapPhase = rng() * TAU;
    // Shared flock cadence keeps the wingtip-vortex phase ripple cohesive over time
    const flockFlapSpeed = rand(5.75, 6.25);
    // Shared sweeping S-curve parameters (±17-33 deg lazy turns over ~70-120s)
    const curveAmp = rand(0.3, 0.58);
    const curveFreq = rand(0.052, 0.088);
    const curvePhase = rng() * TAU;
    const flockChunkX = Math.round(worldOffsetX / chunkSize);
    const flockChunkZ = Math.round(worldOffsetZ / chunkSize);
    const flockId =
      ((flockChunkX & 0x7fff) << 16) | (flockChunkZ & 0x7fff) || 1;

    let heavyRow = 0;
    let lightRow = 0;
    for (let i = 0; i < flockSize; i++) {
      let offRight = 0;
      let offBack = 0;
      let row = 0;
      const isStraggler = stragglerCount > 0 && i >= flockSize - stragglerCount;
      if (i > 0) {
        let onHeavy;
        if (lightRow >= shortArmCap) {
          onHeavy = true;
        } else {
          const goHeavy =
            heavyRow - lightRow < armBias
              ? i % 2 === 1 || lightRow > heavyRow + 1
              : false;
          onHeavy = goHeavy || (i % 2 === 1 && heavyRow <= lightRow + armBias);
        }
        if (onHeavy) {
          heavyRow++;
          row = heavyRow;
          offRight = heavySign * row * spacing * latRatio;
          offBack = row * spacing;
        } else {
          lightRow++;
          row = lightRow;
          offRight = -heavySign * row * spacing * latRatio;
          offBack = row * spacing;
        }
        if (isStraggler) {
          offBack += rand(18, 34);
          offRight += rand(-10, 10);
        }
      }
      const slotUp = row === 0 ? 0 : row * stepPerRow + rand(-1.8, 1.8);
      const driftSeed = rng() * TAU;
      const driftAmp = isStraggler ? rand(1.25, 1.55) : rand(0.82, 1.22);
      // Point leader breaks clean air continuously; trailing birds take occasional
      // brief cupped-wing glide rests in the wingtip upwash
      const flapDuration = row === 0 ? 1000.0 : rand(4.8, 9.2);
      const soarDuration = row === 0 ? 0.0 : rand(1.2, 2.3);
      const wingCycleT = rng() * (flapDuration + soarDuration);

      localToWorldXZ(offRight, offBack, baseRotY, _slot);
      birds.push({
        type: 'goose',
        flockId,
        scale: rand(3.28, 3.7),
        x: baseX + _slot.x,
        y: baseY + slotUp,
        z: baseZ + _slot.z,
        leaderX: baseX,
        leaderY: baseY,
        leaderZ: baseZ,
        slotRight: offRight,
        slotBack: offBack,
        slotUp,
        slotWorldX: _slot.x,
        slotWorldZ: _slot.z,
        baseRotY,
        rotY: baseRotY,
        curveAmp,
        curveFreq,
        curvePhase,
        driftSeed,
        driftAmp,
        isStraggler,
        speed,
        row,
        // Wingtip-vortex phase lag: wingbeats ripple smoothly back down the V!
        flapPhase: leaderFlapPhase - row * 0.55 + rand(-0.08, 0.08),
        flapSpeed: flockFlapSpeed,
        flapDuration,
        soarDuration,
        wingCycleT,
        weatherSeed: rng(),
      });
    }
  }

  // 7. Reactive ground, marsh-reed, sandy-beach & open-meadow roosting flocks:
  // birds rest with folded wings (idle dabbling, stalking, hopping, or grazing)
  // and scatter skyward when a low-flying aircraft or rally vehicle approaches.
  const windYaw = Math.atan2(wx, wz);
  const roostPlaced = [];
  const pushRoostBird = (opts) => {
    const minSepSq = (opts.minSep || 7.2) * (opts.minSep || 7.2);
    for (let k = 0; k < roostPlaced.length; k++) {
      const dx = roostPlaced[k].x - opts.x;
      const dz = roostPlaced[k].z - opts.z;
      if (dx * dx + dz * dz < minSepSq) return false;
    }
    roostPlaced.push({x: opts.x, z: opts.z});
    const ryaw = wrapAngle(windYaw + rand(-0.7, 0.7));
    birds.push({
      type: opts.type,
      variant: opts.variant || 0,
      scale: opts.scale,
      homeRoost: true,
      state: BIRD_STATES.ROOST,
      wingFold: 1,
      x: opts.x,
      y: opts.y,
      z: opts.z,
      roostX: opts.x,
      roostY: opts.y,
      roostZ: opts.z,
      roostClear: opts.roostClear ?? 0.62,
      roostWater: Boolean(opts.roostWater),
      roostYaw: ryaw,
      rotY: ryaw,
      shoreTangX: opts.shoreTangX ?? 1,
      shoreTangZ: opts.shoreTangZ ?? 0,
      shoreUpX: opts.shoreUpX ?? 0,
      shoreUpZ: opts.shoreUpZ ?? -1,
      idleSeed: rng() * TAU,
      flushDelay: rand(0, 0.25),
      scatterAngle: rand(-0.48, 0.48),
      cx: opts.x,
      cy: opts.y + opts.orbitHeight,
      cz: opts.z,
      circleRadius: opts.circleRadius,
      circleSpeed: opts.circleSpeed,
      patrolRadius: opts.patrolRadius || 155,
      speed: opts.speed || 28,
      angle: rng() * TAU,
      flapPhase: rng() * TAU,
      flapSpeed: opts.flapSpeed,
      flapDuration: opts.flapDuration,
      soarDuration: opts.soarDuration,
      stateTimer: rand(8, 20),
      nextForageWait: rand(14, 28),
      weatherSeed: rng(),
    });
    return true;
  };

  // 7a. Marshy reeds & calm shallows: Mallard duck rafts + stalking herons/egrets
  const hasReeds = reedPositions && reedPositions.length > 0;
  if (hasReeds && worldOffsetZ >= HABITAT_LIMITS.DUCK_MAX_NORTH) {
    if (rng() < 0.58) {
      const reed = reedPositions[Math.floor(rng() * reedPositions.length)];
      const baseX = worldOffsetX + (reed.x || 0);
      const baseZ = worldOffsetZ + (reed.z || 0);
      const duckCount = 4 + Math.floor(rng() * 4); // 4..7 Mallards
      const dirSign = rng() < 0.5 ? 1 : -1;
      for (let i = 0; i < duckCount; i++) {
        // Sample around the reed clump to place ducks in actual shallow water
        let dx = 0;
        let dz = 0;
        let foundWater = false;
        for (let s = 0; s < 12; s++) {
          const ang = rng() * TAU;
          const dist = rand(8, 38);
          const tx = baseX + Math.cos(ang) * dist;
          const tz = baseZ + Math.sin(ang) * dist;
          if (getElev(tx, tz) <= waterLevel - 0.35) {
            dx = tx;
            dz = tz;
            foundWater = true;
            break;
          }
        }
        if (!foundWater) continue;
        pushRoostBird({
          type: 'duck',
          variant: rng() < 0.54 ? 0 : 1, // Drake & Hen Mallards
          scale: rand(1.55, 1.85),
          minSep: 6.5,
          x: dx,
          y: waterLevel + 0.36,
          z: dz,
          roostClear: 0.36,
          roostWater: true,
          orbitHeight: rand(34, 52),
          circleRadius: rand(72, 118),
          circleSpeed: rand(0.36, 0.52) * dirSign,
          speed: rand(31, 38),
          flapSpeed: rand(8.2, 9.4),
          flapDuration: rand(2.4, 3.8),
          soarDuration: rand(1.1, 2.0),
        });
      }
    }

    if (rng() < 0.36) {
      const reed = reedPositions[Math.floor(rng() * reedPositions.length)];
      const baseX = worldOffsetX + (reed.x || 0);
      const baseZ = worldOffsetZ + (reed.z || 0);
      const waderCount = rng() < 0.36 ? 2 : 1;
      const variant = rng() < 0.48 ? 1 : 0; // Great Egret or Great Blue Heron
      for (let i = 0; i < waderCount; i++) {
        const wxSpot = baseX + rand(-10, 10) + i * 12;
        const wzSpot = baseZ + rand(-10, 10) - i * 9;
        const elev = getElev(wxSpot, wzSpot);
        if (elev >= waterLevel - 1.2 && elev <= waterLevel + 2.0) {
          const waderScale = rand(1.85, 2.2);
          const waderClear = 2.15 * waderScale;
          pushRoostBird({
            type: 'heron',
            variant,
            scale: waderScale,
            minSep: 9.0,
            x: wxSpot,
            y: Math.max(waterLevel - 0.35, elev) + waderClear,
            z: wzSpot,
            roostClear: waderClear,
            roostWater: elev < waterLevel + 0.1,
            orbitHeight: rand(24, 38),
            circleRadius: rand(120, 175),
            circleSpeed: rand(0.16, 0.24) * (rng() < 0.5 ? 1 : -1),
            patrolRadius: rand(135, 195),
            speed: rand(19, 23),
            flapSpeed: rand(3.7, 4.3),
            flapDuration: rand(5.5, 8.5),
            soarDuration: rand(2.2, 4.0),
          });
        }
      }
    }
  } else if (
    worldOffsetZ >= HABITAT_LIMITS.DUCK_MAX_NORTH &&
    waterShare >= 0.05 &&
    waterShare <= 0.78 &&
    snowFactor < 0.35 &&
    desertFactor < 0.3 &&
    swampFactor < 0.25 &&
    rng() < 0.2
  ) {
    // Calm temperate pond/lake/river shallows outside the bayou
    for (let s = 0; s < 8; s++) {
      const tx = worldOffsetX + rand(-0.4, 0.4) * chunkSize;
      const tz = worldOffsetZ + rand(-0.4, 0.4) * chunkSize;
      const th = getElev(tx, tz);
      if (th < waterLevel - 3.2 || th > waterLevel - 0.4) continue;
      if (isClearGround && !isClearGround(tx, tz, false)) continue;
      // Confirm shoreline proximity within 42 units so ducks hug calm banks
      const nearBank =
        getElev(tx + 42, tz) > waterLevel + 0.4 ||
        getElev(tx - 42, tz) > waterLevel + 0.4 ||
        getElev(tx, tz + 42) > waterLevel + 0.4 ||
        getElev(tx, tz - 42) > waterLevel + 0.4;
      if (!nearBank) continue;

      const duckCount = 4 + Math.floor(rng() * 3); // 4..6 Mallards
      const dirSign = rng() < 0.5 ? 1 : -1;
      for (let i = 0; i < duckCount; i++) {
        const dx = tx + rand(-16, 16);
        const dz = tz + rand(-16, 16);
        if (getElev(dx, dz) > waterLevel - 0.3) continue;
        pushRoostBird({
          type: 'duck',
          variant: rng() < 0.54 ? 0 : 1,
          scale: rand(1.55, 1.85),
          minSep: 6.5,
          x: dx,
          y: waterLevel + 0.36,
          z: dz,
          roostClear: 0.36,
          roostWater: true,
          orbitHeight: rand(34, 52),
          circleRadius: rand(72, 118),
          circleSpeed: rand(0.36, 0.52) * dirSign,
          speed: rand(31, 38),
          flapSpeed: rand(8.2, 9.4),
          flapDuration: rand(2.4, 3.8),
          soarDuration: rand(1.1, 2.0),
        });
      }
      break;
    }
  }

  // 7b. Sandy beaches & sandbars: scurrying Piping Plovers & loafing Coastal Gulls
  if (
    worldOffsetZ >= HABITAT_LIMITS.GULL_MAX_NORTH &&
    waterShare >= 0.08 &&
    waterShare <= 0.92 &&
    snowFactor < 0.4 &&
    swampFactor < 0.25 &&
    rng() < 0.68
  ) {
    // Try up to 3 wet-to-dry bisection rays so narrow beaches on coastal
    // headlands and islands (like Montauk) are reliably discovered
    for (let ray = 0; ray < 3; ray++) {
      let wetX = 0;
      let wetZ = 0;
      let hasWet = false;
      let dryX = 0;
      let dryZ = 0;
      let hasDry = false;
      for (let s = 0; s < 14 && (!hasWet || !hasDry); s++) {
        const px = worldOffsetX + rand(-0.44, 0.44) * chunkSize;
        const pz = worldOffsetZ + rand(-0.44, 0.44) * chunkSize;
        const ph = getElev(px, pz);
        if (!hasWet && ph < waterLevel - 0.5) {
          wetX = px;
          wetZ = pz;
          hasWet = true;
        } else if (!hasDry && ph > waterLevel + 2.6) {
          dryX = px;
          dryZ = pz;
          hasDry = true;
        }
      }
      if (!hasWet || !hasDry) continue;

      let ax = wetX;
      let az = wetZ;
      let bx0 = dryX;
      let bz0 = dryZ;
      for (let step = 0; step < 6; step++) {
        const mx = (ax + bx0) * 0.5;
        const mz = (az + bz0) * 0.5;
        if (getElev(mx, mz) < waterLevel + 1.5) {
          ax = mx;
          az = mz;
        } else {
          bx0 = mx;
          bz0 = mz;
        }
      }
      const tx = (ax + bx0) * 0.5;
      const tz = (az + bz0) * 0.5;
      const th = getElev(tx, tz);
      const hE = getElev(tx + 12, tz);
      const hW = getElev(tx - 12, tz);
      const hN = getElev(tx, tz - 12);
      const hS = getElev(tx, tz + 12);
      const slopeSpan = Math.max(hE, hW, hN, hS) - Math.min(hE, hW, hN, hS);

      if (
        th < waterLevel + 0.35 ||
        th > waterLevel + 5.4 ||
        slopeSpan > 5.0 ||
        (isClearGround && !isClearGround(tx, tz, false))
      ) {
        continue;
      }

      // Shoreline tangent & upslope unit vectors
      const gradX = hE - hW;
      const gradZ = hS - hN;
      const gLen = Math.hypot(gradX, gradZ) || 1;
      const upX = gradX / gLen;
      const upZ = gradZ / gLen;
      const tangX = -upZ;
      const tangZ = upX;
      const dirSign = rng() < 0.5 ? 1 : -1;
      const beachRoll = rng();
      const spawnPlovers = beachRoll < 0.62;
      const spawnGulls = beachRoll >= 0.38;

      if (spawnPlovers) {
        // Scurrying Piping Plovers right down along the wet surf line
        const ploverCount = 6 + Math.floor(rng() * 5); // 6..10 plovers
        for (let i = 0; i < ploverCount; i++) {
          for (let attempt = 0; attempt < 4; attempt++) {
            const along = rand(-34, 34);
            const across = rand(-8, 2);
            const bx = tx + tangX * along + upX * across;
            const bz = tz + tangZ * along + upZ * across;
            const by = getElev(bx, bz);
            if (by < waterLevel + 0.2 || by > waterLevel + 2.8) continue;
            if (isClearGround && !isClearGround(bx, bz, false)) continue;
            const ploverScale = rand(1.25, 1.55);
            const ploverClear = 1.12 * ploverScale;
            const tangSign = rng() < 0.5 ? 1 : -1;
            if (
              pushRoostBird({
                type: 'plover',
                scale: ploverScale,
                minSep: 4.8,
                x: bx,
                y: by + ploverClear,
                z: bz,
                roostClear: ploverClear,
                roostWater: false,
                shoreTangX: tangX * tangSign,
                shoreTangZ: tangZ * tangSign,
                shoreUpX: upX,
                shoreUpZ: upZ,
                orbitHeight: rand(18, 30),
                circleRadius: rand(38, 66),
                circleSpeed: rand(0.58, 0.82) * dirSign,
                speed: rand(28, 35),
                flapSpeed: rand(8.8, 9.8),
                flapDuration: rand(1.8, 3.0),
                soarDuration: rand(0.8, 1.5),
              })
            ) {
              break;
            }
          }
        }
      }

      if (spawnGulls) {
        // Loafing Coastal Gulls standing on open beach sand
        const gullOffset = spawnPlovers ? 42 : 0;
        const gullCount = 5 + Math.floor(rng() * 5); // 5..9 beach gulls
        for (let i = 0; i < gullCount; i++) {
          for (let attempt = 0; attempt < 5; attempt++) {
            const along = gullOffset + rand(-30, 30);
            const across = rand(-6, 3);
            const bx = tx + tangX * along + upX * across;
            const bz = tz + tangZ * along + upZ * across;
            const by = getElev(bx, bz);
            if (by < waterLevel + 0.35 || by > waterLevel + 3.4) continue;
            if (isClearGround && !isClearGround(bx, bz, false)) continue;
            const gullScale = rand(1.55, 1.9);
            const gullClear = 0.98 * gullScale;
            if (
              pushRoostBird({
                type: 'seagull',
                scale: gullScale,
                minSep: 7.2,
                x: bx,
                y: by + gullClear,
                z: bz,
                roostClear: gullClear,
                roostWater: false,
                shoreTangX: tangX,
                shoreTangZ: tangZ,
                shoreUpX: upX,
                shoreUpZ: upZ,
                orbitHeight: rand(44, 72),
                circleRadius: rand(52, 92),
                circleSpeed: rand(0.38, 0.56) * dirSign,
                speed: rand(25, 31),
                flapSpeed: rand(6.4, 7.6),
                flapDuration: rand(2.0, 3.6),
                soarDuration: rand(3.2, 5.6),
              })
            ) {
              break;
            }
          }
        }
      }
      break;
    }
  }

  // 7c. Open temperate meadows & pastures: foraging Canada Geese gaggles
  if (
    worldOffsetZ >= HABITAT_LIMITS.DUCK_MAX_NORTH &&
    waterShare < 0.45 &&
    snowFactor < 0.25 &&
    desertFactor < 0.2 &&
    swampFactor < 0.2 &&
    rng() < (farmFactor > 0.2 ? 0.28 : 0.16)
  ) {
    for (let s = 0; s < 8; s++) {
      const tx = worldOffsetX + rand(-0.4, 0.4) * chunkSize;
      const tz = worldOffsetZ + rand(-0.4, 0.4) * chunkSize;
      const th = getElev(tx, tz);
      if (th < waterLevel + 6 || th > waterLevel + 150) continue;
      if (isClearGround && !isClearGround(tx, tz, true)) continue;

      const hE = getElev(tx + 16, tz);
      const hW = getElev(tx - 16, tz);
      const hN = getElev(tx, tz - 16);
      const hS = getElev(tx, tz + 16);
      if (Math.max(hE, hW, hN, hS) - Math.min(hE, hW, hN, hS) > 3.0) continue;

      const gaggleSize = 5 + Math.floor(rng() * 4); // 5..8 grazing geese
      const dirSign = rng() < 0.5 ? 1 : -1;
      for (let i = 0; i < gaggleSize; i++) {
        for (let attempt = 0; attempt < 4; attempt++) {
          const gx = tx + rand(-24, 24);
          const gz = tz + rand(-24, 24);
          const gy = getElev(gx, gz);
          if (gy < waterLevel + 4) continue;
          if (isClearGround && !isClearGround(gx, gz, true)) continue;
          const gooseScale = rand(1.75, 2.05);
          const gooseClear = 1.16 * gooseScale;
          if (
            pushRoostBird({
              type: 'goose',
              scale: gooseScale,
              minSep: 8.2,
              x: gx,
              y: gy + gooseClear,
              z: gz,
              roostClear: gooseClear,
              roostWater: false,
              orbitHeight: rand(52, 82),
              circleRadius: rand(88, 142),
              circleSpeed: rand(0.28, 0.42) * dirSign,
              speed: rand(34, 42),
              flapSpeed: rand(5.8, 6.4),
              flapDuration: rand(3.8, 5.8),
              soarDuration: rand(1.4, 2.6),
            })
          ) {
            break;
          }
        }
      }
      break;
    }
  }

  // 7d. House sparrows: small chattering flocks hopping on the ground by
  // village houses and along farm hedgerows; they burst up in a tight
  // bounding flock when a plane or car comes by and drop back down soon
  // after. Spawned last so every other bird keeps its rng() draws.
  if (
    worldOffsetZ >= HABITAT_LIMITS.SPARROW_MAX_NORTH &&
    snowFactor < 0.55 &&
    desertFactor < 0.45 &&
    swampFactor < 0.4
  ) {
    const anchors = [];
    if (housePositions && housePositions.length > 0 && rng() < 0.75) {
      const h = housePositions[Math.floor(rng() * housePositions.length)];
      anchors.push({x: worldOffsetX + h.x, z: worldOffsetZ + h.z, reach: 30});
    }
    if (hedgePositions && hedgePositions.length > 0 && rng() < 0.55) {
      const h = hedgePositions[Math.floor(rng() * hedgePositions.length)];
      anchors.push({x: worldOffsetX + h.x, z: worldOffsetZ + h.z, reach: 8});
    }
    for (let a = 0; a < anchors.length; a++) {
      const anchor = anchors[a];
      // Find an open, fairly flat patch just beside the house or hedge
      let fx = 0;
      let fz = 0;
      let found = false;
      for (let s = 0; s < 6; s++) {
        const ang = rng() * TAU;
        const d = anchor.reach + rand(2, 12);
        const tx = anchor.x + Math.cos(ang) * d;
        const tz = anchor.z + Math.sin(ang) * d;
        const th = getElev(tx, tz);
        if (th < waterLevel + 3) continue;
        if (isClearGround && !isClearGround(tx, tz, false)) continue;
        const hE = getElev(tx + 8, tz);
        const hW = getElev(tx - 8, tz);
        const hN = getElev(tx, tz - 8);
        const hS = getElev(tx, tz + 8);
        if (Math.max(hE, hW, hN, hS) - Math.min(hE, hW, hN, hS) > 3.5) {
          continue;
        }
        fx = tx;
        fz = tz;
        found = true;
        break;
      }
      if (!found) continue;

      const flockSize = 7 + Math.floor(rng() * 6); // 7..12 sparrows
      const dirSign = rng() < 0.5 ? 1 : -1;
      const flockRadius = rand(26, 38);
      const flockHeight = rand(22, 30);
      const flockSpeed = rand(0.95, 1.2);
      for (let i = 0; i < flockSize; i++) {
        for (let attempt = 0; attempt < 4; attempt++) {
          const bx = fx + rand(-9, 9);
          const bz = fz + rand(-9, 9);
          const by = getElev(bx, bz);
          if (by < waterLevel + 2) continue;
          if (isClearGround && !isClearGround(bx, bz, false)) continue;
          const sparrowScale = rand(1.05, 1.25);
          const sparrowClear = 0.9 * sparrowScale;
          if (
            pushRoostBird({
              type: 'sparrow',
              scale: sparrowScale,
              minSep: 2.4,
              x: bx,
              y: by + sparrowClear,
              z: bz,
              roostClear: sparrowClear,
              roostWater: false,
              // One shared loop for the flock, each bird a little off it,
              // so they fly as a loose cloud rather than single file
              orbitHeight: flockHeight + rand(-2.5, 2.5),
              circleRadius: flockRadius + rand(-4, 4),
              circleSpeed: flockSpeed * dirSign,
              speed: rand(26, 32),
              flapSpeed: rand(13.5, 15.5),
              // Finch-style bounding flight: a burst of beats, then a dip
              // with wings shut
              flapDuration: rand(0.32, 0.42),
              soarDuration: rand(0.22, 0.3),
            })
          ) {
            break;
          }
        }
      }
    }
  }

  return birds;
}

// --- AIRCRAFT AWARENESS & WAKE TURBULENCE ---
// Evaluates whether a bird at (bx, by, bz) is startled by an approaching
// aircraft or buffeted by its trailing wake vortex cone. Writes into `out`
// with zero allocations.
export function evaluateAircraftThreat(bx, by, bz, aircraft, baseRadius, out) {
  out.triggered = false;
  out.wake = false;
  out.dx = 0;
  out.dy = 0;
  out.dz = 0;
  out.strength = 0;
  if (!aircraft || !aircraft.active) return out;

  const rx = bx - aircraft.x;
  const ry = by - aircraft.y;
  const rz = bz - aircraft.z;
  const distSq = rx * rx + ry * ry + rz * rz;

  // Fast jets project louder acoustic startle ahead; parked/slow vehicles less
  const speedBoost = clamp(aircraft.speed / 140, 0.65, 1.45);
  const jetMult = aircraft.isJet ? 1.25 : 1.0;
  const effRadius = baseRadius * speedBoost * jetMult;

  if (distSq < effRadius * effRadius) {
    // Break perpendicular to aircraft's velocity vector so the bird peels off
    // to the side rather than fleeing straight down the aircraft's nose!
    const fx = aircraft.fx;
    const fy = aircraft.fy;
    const fz = aircraft.fz;
    const along = rx * fx + ry * fy + rz * fz;
    let latX = rx - along * fx;
    let latY = ry - along * fy;
    let latZ = rz - along * fz;
    let latLen = Math.hypot(latX, latZ);

    if (latLen < 1e-3) {
      // Dead on the nose line: break right or left deterministically by position
      const side = bx + bz >= 0 ? 1 : -1;
      latX = -fz * side;
      latZ = fx * side;
      latLen = Math.hypot(latX, latZ) || 1;
    }
    latX /= latLen;
    latZ /= latLen;

    // Climb away if already above the plane (or near water/ground), dive-break
    // slightly if well below a high-passing plane
    const vertBias = latY >= -4 ? 0.42 : -0.18;
    const norm = Math.hypot(latX, vertBias, latZ) || 1;
    out.triggered = true;
    out.dx = latX / norm;
    out.dy = vertBias / norm;
    out.dz = latZ / norm;
    out.strength = 1 - Math.sqrt(distSq) / effRadius;
    return out;
  }

  // Trailing wake vortex cone behind fast-moving aircraft (80+ units/s):
  // extends 220 units behind the tail with a 48-unit core radius
  if (aircraft.speed > 80 && distSq < 240 * 240) {
    const along = rx * aircraft.fx + ry * aircraft.fy + rz * aircraft.fz;
    if (along < -12 && along > -225) {
      const radialSq = Math.max(0, distSq - along * along);
      const wakeRadius = 48 * (aircraft.isJet ? 1.2 : 1.0);
      if (radialSq < wakeRadius * wakeRadius) {
        const rLen = Math.sqrt(radialSq) || 1;
        const rxLat = (rx - along * aircraft.fx) / rLen;
        const rzLat = (rz - along * aircraft.fz) / rLen;
        out.triggered = true;
        out.wake = true;
        out.dx = rxLat;
        out.dy = -0.22;
        out.dz = rzLat;
        out.strength =
          (1 - rLen / wakeRadius) * (1 - Math.abs(along) / 225) * 0.85;
      }
    }
  }
  return out;
}

// Evaluates whether a grounded, marsh-wading, or water-resting bird at
// `(bx, by, bz)` is startled into flight (`FLUSH`) by a low-flying aircraft or
// approaching ground/hover vehicle. High-altitude overflights (>145 u above)
// pass peacefully overhead without spooking flocks on the ground.
export function evaluateRoostThreat(bx, by, bz, aircraft, baseRadius, out) {
  out.triggered = false;
  out.wake = false;
  out.dx = 0;
  out.dy = 0;
  out.dz = 0;
  out.strength = 0;
  if (!aircraft || !aircraft.active) return out;

  const altAbove = aircraft.y - by;
  if (altAbove < -35 || altAbove > 145) return out;

  const rx = bx - aircraft.x;
  const rz = bz - aircraft.z;
  const hDistSq = rx * rx + rz * rz;

  const speedBoost = clamp(aircraft.speed / 120, 0.72, 1.42);
  const jetMult = aircraft.isJet ? 1.2 : 1.0;
  const effRadius = (baseRadius || 175) * speedBoost * jetMult;

  if (hDistSq < effRadius * effRadius) {
    const hDist = Math.sqrt(hDistSq);
    let radX = hDist > 1e-3 ? rx / hDist : -aircraft.fz;
    let radZ = hDist > 1e-3 ? rz / hDist : aircraft.fx;

    // Lateral peel-off perpendicular to vehicle heading so flocks dead ahead
    // split apart into a natural wave on either side of the flight line
    const fLen = Math.hypot(aircraft.fx, aircraft.fz);
    let fx = fLen > 1e-3 ? aircraft.fx / fLen : 0;
    let fz = fLen > 1e-3 ? aircraft.fz / fLen : -1;
    const crossSide = rx * -fz + rz * fx >= 0 ? 1 : -1;
    const latX = -fz * crossSide;
    const latZ = fx * crossSide;

    let escX = radX * 0.58 + latX * 0.42;
    let escZ = radZ * 0.58 + latZ * 0.42;
    const escLen = Math.hypot(escX, escZ) || 1;
    escX /= escLen;
    escZ /= escLen;

    out.triggered = true;
    out.dx = escX;
    out.dy = 0.48;
    out.dz = escZ;
    out.strength = 1 - hDist / effRadius;
    return out;
  }

  // Low high-speed pass whose trailing wake sweeps across the roost
  if (aircraft.speed > 85 && hDistSq < 235 * 235) {
    const along =
      rx * aircraft.fx + (by - aircraft.y) * aircraft.fy + rz * aircraft.fz;
    if (along < -10 && along > -220) {
      const distSq = hDistSq + altAbove * altAbove;
      const radialSq = Math.max(0, distSq - along * along);
      const wakeR = 54 * (aircraft.isJet ? 1.2 : 1.0);
      if (radialSq < wakeR * wakeR) {
        const hDist = Math.sqrt(hDistSq) || 1;
        out.triggered = true;
        out.wake = true;
        out.dx = rx / hDist;
        out.dy = 0.45;
        out.dz = rz / hDist;
        out.strength = 0.7;
      }
    }
  }
  return out;
}

// --- WING KINEMATICS ---
// Incrementally integrates each bird's wingbeat phase (`data.wingPhase += rate * dt`)
// and applies C1 exponential smoothing (`data.wingFlap`) so time-varying flap rates
// during `FLUSH` or `EVADE` never wind phase backwards with global `elapsed` time,
// and state transitions (`FLUSH -> SOAR`, `SOAR -> FORAGE`, `SETTLE`) never snap.
function stepWingKinematics(data, spec, dt) {
  const baseSpeed = data.flapSpeed || spec.flapSpeed;
  const isGoose = data.type === 'goose';
  let targetFlap;
  let targetLift = 0;
  if (data.state === BIRD_STATES.ROOST) {
    targetFlap = 0;
  } else if (data.state === BIRD_STATES.FLUSH) {
    if ((data.flushT ?? 0) < 0) {
      targetFlap = 0.08;
    } else {
      const u = clamp((data.flushT || 0) / (data.flushDur || 3.3), 0, 1);
      const urgency = 1 - u * 0.65;
      const rate = baseSpeed * (1.1 + 0.24 * urgency);
      const amp = spec.flapAmp * (1.04 + 0.14 * urgency);
      data.wingPhase = (data.wingPhase + rate * dt) % TAU;
      targetFlap = spec.dihedral + Math.sin(data.wingPhase) * amp;
    }
  } else if (data.state === BIRD_STATES.SETTLE) {
    const p = data.settlePhase || 0;
    if (p < 0.72) {
      targetFlap = spec.dihedral * 1.3;
    } else {
      const flare = Math.sin(clamp((p - 0.72) / 0.26, 0, 1) * Math.PI);
      data.wingPhase = (data.wingPhase + baseSpeed * 0.95 * dt) % TAU;
      targetFlap =
        spec.dihedral + Math.sin(data.wingPhase) * spec.flapAmp * 0.72 * flare;
    }
  } else if (data.evadeT > 0) {
    const urgency = 1 - clamp(data.evadeT / spec.evadeDuration, 0, 1);
    const rate = baseSpeed * (1.12 + 0.25 * urgency);
    const amp = spec.flapAmp * (1.04 + 0.16 * urgency);
    data.wingPhase = (data.wingPhase + rate * dt) % TAU;
    const wave = isGoose
      ? Math.sin(data.wingPhase - 0.24 * Math.sin(data.wingPhase))
      : Math.sin(data.wingPhase);
    targetFlap = spec.dihedral + wave * amp;
    if (isGoose && !data.homeRoost) targetLift = -wave * 0.52;
  } else if (
    data.type === 'pelican' &&
    data.state === BIRD_STATES.FORAGE &&
    data.divePhase >= 0.45 &&
    data.divePhase < 0.72
  ) {
    // Pelicans floating stationary on water hold wings gently tucked
    targetFlap = 0.04;
  } else if (data.state === BIRD_STATES.FORAGE && data.divePhase < 0.55) {
    // Plunge-diving gulls & pelicans sweep wings back during descent
    targetFlap = -0.18;
  } else if (data.state === BIRD_STATES.PLAY) {
    // Ravens tuck wings briefly mid-barrel-roll
    targetFlap = 0.05;
  } else {
    const flapDur = data.flapDuration ?? 3.0;
    const soarDur = data.soarDuration ?? 4.0;
    data.wingPhase = (data.wingPhase + baseSpeed * dt) % TAU;
    const ph =
      isGoose && data.driftSeed !== undefined
        ? data.wingPhase +
          Math.sin(data.wingCycleT * 0.27 + data.driftSeed) * 0.11
        : data.wingPhase;
    // Asymmetric power-stroke for geese: crisper downstroke (~1.6x faster than
    // recovery upstroke) while staying C-infinity smooth
    const wave = isGoose ? Math.sin(ph - 0.24 * Math.sin(ph)) : Math.sin(ph);
    if (soarDur <= 0.01) {
      targetFlap = spec.dihedral + wave * spec.flapAmp;
      if (isGoose && !data.homeRoost) targetLift = -wave * 0.48;
    } else {
      const effSoar =
        data.state === BIRD_STATES.THERMAL || data.state === BIRD_STATES.SKIM
          ? soarDur * 1.45
          : soarDur;
      const total = flapDur + effSoar;
      data.wingCycleT = (data.wingCycleT + dt) % total;
      if (
        (isGoose && data.gooseClimbing) ||
        (data.terrainClimbing && data.state !== BIRD_STATES.THERMAL)
      ) {
        // Climbing over a ridge or cliff keeps wings flapping continuously
        targetFlap = spec.dihedral + wave * spec.flapAmp;
        if (isGoose && !data.homeRoost) targetLift = -wave * 0.48;
      } else if (data.wingCycleT > flapDur) {
        // Trailing geese hold a subtle cupped-wing posture during brief glides
        targetFlap = isGoose ? -0.055 : spec.dihedral;
      } else {
        const fade = Math.min(0.65, flapDur * 0.35);
        let env = 1;
        if (data.wingCycleT < fade) env = smoothstep(data.wingCycleT, 0, fade);
        else if (flapDur - data.wingCycleT < fade) {
          env = smoothstep(flapDur - data.wingCycleT, 0, fade);
        }
        const baseDihedral = isGoose
          ? -0.055 + (spec.dihedral + 0.055) * env
          : spec.dihedral;
        targetFlap = baseDihedral + wave * spec.flapAmp * env;
        if (isGoose && !data.homeRoost) targetLift = -wave * 0.48 * env;
      }
    }
  }

  const flapEase = (16.0 * dt) / (1 + 16.0 * dt);
  data.wingFlap += (targetFlap - data.wingFlap) * flapEase;
  if (isGoose) {
    data.flapLift =
      (data.flapLift || 0) + (targetLift - (data.flapLift || 0)) * flapEase;
  }
  return data.wingFlap;
}

// Returns the right-wing rotation angle `flap` (radians; left wing uses `-flap`
// on mirrored wing geometry so dihedral & flap stay symmetric).
export function computeWingFlap(data, elapsed) {
  if (data.wingFlap !== undefined) {
    return data.wingFlap;
  }
  const spec = BIRD_SPECIES[data.type] || BIRD_SPECIES.seagull;
  if (data.state === BIRD_STATES.ROOST) return 0;
  const baseSpeed = data.flapSpeed || spec.flapSpeed;
  return (
    spec.dihedral +
    Math.sin((elapsed || 0) * baseSpeed + (data.flapPhase || 0)) * spec.flapAmp
  );
}

const _threat = {
  triggered: false,
  wake: false,
  dx: 0,
  dy: 0,
  dz: 0,
  strength: 0,
};

// Fixed-size zero-allocation ring buffer of recent migratory goose V-flock
// startle events so startling one bird ripples an outward peel-break wave
// across the rest of its V-echelon (`flockId`).
const FLOCK_ALERT_SLOTS = 8;
const _flockAlertIds = new Int32Array(FLOCK_ALERT_SLOTS);
const _flockAlertTimes = new Float64Array(FLOCK_ALERT_SLOTS);
const _flockAlertAx = new Float32Array(FLOCK_ALERT_SLOTS);
const _flockAlertAz = new Float32Array(FLOCK_ALERT_SLOTS);
const _flockAlertFx = new Float32Array(FLOCK_ALERT_SLOTS);
const _flockAlertFz = new Float32Array(FLOCK_ALERT_SLOTS);
const _flockAlertStr = new Float32Array(FLOCK_ALERT_SLOTS);
let _flockAlertCursor = 0;

function broadcastGooseFlockAlert(flockId, elapsed, aircraft, strength) {
  for (let i = 0; i < FLOCK_ALERT_SLOTS; i++) {
    if (
      _flockAlertIds[i] === flockId &&
      Math.abs(elapsed - _flockAlertTimes[i]) < 1.2
    ) {
      if (strength > _flockAlertStr[i]) _flockAlertStr[i] = strength;
      return;
    }
  }
  const idx = _flockAlertCursor;
  _flockAlertCursor = (_flockAlertCursor + 1) % FLOCK_ALERT_SLOTS;
  _flockAlertIds[idx] = flockId;
  _flockAlertTimes[idx] = elapsed;
  _flockAlertAx[idx] = aircraft.x;
  _flockAlertAz[idx] = aircraft.z;
  _flockAlertFx[idx] = aircraft.fx;
  _flockAlertFz[idx] = aircraft.fz;
  _flockAlertStr[idx] = strength;
}

function findGooseFlockAlert(flockId, elapsed) {
  for (let i = 0; i < FLOCK_ALERT_SLOTS; i++) {
    if (_flockAlertIds[i] !== flockId) continue;
    const age = elapsed - _flockAlertTimes[i];
    if (age >= -0.05 && age <= 0.85) return i;
  }
  return -1;
}

// --- PER-BIRD STATE MACHINE & TRAJECTORY STEP ---
// Updates `data` in place and writes the new world pose `{x, y, z, pitch, yaw,
// bank, wingFold, splash, flushed, gooseStartled, visible}` into `out` with zero heap allocations.
export function stepBirdState(data, curX, curY, curZ, env, rawDelta, out) {
  const dt = clamp(rawDelta, 0, 0.1);
  const prevWorldX = curX;
  const prevRenderedY = curY;
  const prevWorldZ = curZ;
  // Paths that climb or sink from the current height carry on from their
  // own height, not the eased one drawn (see HEIGHT_FOLLOW_OMEGA)
  if (data.ySm !== undefined && data.pathY !== undefined) curY = data.pathY;
  const spec = BIRD_SPECIES[data.type] || BIRD_SPECIES.seagull;
  out.splash = false;
  out.flushed = false;
  out.gooseStartled = false;
  out.wingFold = data.wingFold ?? (data.state === BIRD_STATES.ROOST ? 1 : 0);
  out.flap = data.wingFlap ?? 0;

  // Diurnal & storm visibility check (migratory geese still advance position
  // when hidden by distance LOD, handled by the caller; night puts birds to roost)
  const isMigratoryGoose = data.type === 'goose' && !data.homeRoost;
  const day = env.dayFactor ?? 1;
  const rain = env.rain ?? 0;
  const weatherClear =
    rain <= spec.maxRain ||
    (data.weatherSeed ?? 0.5) >
      (rain - spec.maxRain) / (1 - spec.maxRain + 1e-4);
  out.visible = day > spec.minDayFactor && weatherClear;
  if (day <= spec.minDayFactor && !isMigratoryGoose) {
    out.x = curX;
    out.y = curY;
    out.z = curZ;
    out.pitch = 0;
    out.yaw = data.yaw ?? data.rotY ?? 0;
    out.bank = 0;
    return out;
  }

  // Initialize lazy runtime fields once (including pre-seeded states like ROOST)
  const wasInit = Boolean(data._init);
  if (!data._init) {
    data._init = true;
    if (data.state === undefined) {
      data.state =
        data.type === 'goose'
          ? BIRD_STATES.CRUISE
          : data.type === 'hawk'
            ? BIRD_STATES.THERMAL
            : data.type === 'pelican'
              ? BIRD_STATES.SKIM
              : data.type === 'swallow'
                ? BIRD_STATES.DART
                : BIRD_STATES.SOAR;
    }
    data.wingFold = data.wingFold ?? (data.state === BIRD_STATES.ROOST ? 1 : 0);
    data.wingPhase = data.flapPhase || 0;
    data.wingCycleT = data.wingCycleT ?? (data.flapPhase || 0) * 1.9;
    data.wingFlap = data.state === BIRD_STATES.ROOST ? 0 : spec.dihedral;
    data.flapLift = 0;
    data.evadeT = 0;
    data.evadeOx = 0;
    data.evadeOy = 0;
    data.evadeOz = 0;
    data.wakeRoll = 0;
    data.yaw = data.rotY ?? 0;
    data.pitch = 0;
    data.bank = 0;
    data.divePhase = 0;
    data.stateTimer = data.stateTimer ?? 8;
  }

  const windStrength = env.windStrength ?? 1;
  const windVx = (env.windDirX ?? 0.8) * 6.5 * windStrength;
  const windVz = (env.windDirZ ?? 0.6) * 6.5 * windStrength;
  const waterLevel = env.waterLevel ?? 45.5;

  const isRoostOrSettle =
    data.state === BIRD_STATES.ROOST || data.state === BIRD_STATES.SETTLE;

  // 1a. Grounded / marsh / beach roost startle check (`ROOST` or `SETTLE` -> `FLUSH`)
  if (isRoostOrSettle && env.checkAircraft) {
    evaluateRoostThreat(
      curX,
      curY,
      curZ,
      env.aircraft,
      spec.roostStartleRadius || 175,
      _threat
    );
    if (_threat.triggered) {
      const sa = data.scatterAngle || 0;
      const cs = Math.cos(sa);
      const ss = Math.sin(sa);
      const fdx = _threat.dx * cs - _threat.dz * ss;
      const fdz = _threat.dx * ss + _threat.dz * cs;
      const fromSettle = data.state === BIRD_STATES.SETTLE;

      const isSparrow = data.type === 'sparrow';
      data.state = BIRD_STATES.FLUSH;
      data.flushT = fromSettle
        ? 0
        : -(data.flushDelay || 0) * (isSparrow ? 0.5 : 1);
      // Sparrows only burst up a short way, then loop round low nearby
      data.flushDur = isSparrow
        ? 1.3 + ((data.idleSeed || 0) % 0.4)
        : 3.1 + ((data.idleSeed || 0) % 0.75);
      data.flushDx = fdx;
      data.flushDz = fdz;
      data.flushSpeed =
        (data.type === 'heron' ? 23 : isSparrow ? 31 : 38) *
        (0.9 + 0.25 * _threat.strength);
      data.flushClimb =
        (data.type === 'heron' ? 11.5 : isSparrow ? 15 : 16.5) *
        (0.9 + 0.25 * _threat.strength);
      data.flushedEmitted = false;
      data.orbitTimeLeft = isSparrow
        ? 9 + ((data.idleSeed || 0) % 5)
        : 24 + ((data.idleSeed || 0) % 10);
      data.evadeT = 0;
      data.evadeOx = 0;
      data.evadeOy = 0;
      data.evadeOz = 0;
      if (data.type === 'goose') {
        out.gooseStartled = true;
      }
    }
  }

  const inGroundCycle =
    data.state === BIRD_STATES.ROOST ||
    data.state === BIRD_STATES.FLUSH ||
    data.state === BIRD_STATES.SETTLE;

  // 1b. Airborne aircraft proximity & wake turbulence check
  if (
    !inGroundCycle &&
    env.checkAircraft &&
    data.evadeT <= 0 &&
    !(data.evadeDelay > 0)
  ) {
    evaluateAircraftThreat(
      curX,
      curY,
      curZ,
      env.aircraft,
      spec.startleRadius,
      _threat
    );
    if (_threat.triggered) {
      data.evadeT = 0.001;
      data.evadeDelay = 0;
      let edx = _threat.dx;
      let edz = _threat.dz;
      // Never pull an airborne bird straight backwards against its current
      // heading (which stalls airspeed and flips yaw 180 deg); deflect lateral
      if (!isMigratoryGoose) {
        const fwdX = -Math.sin(data.yaw || 0);
        const fwdZ = -Math.cos(data.yaw || 0);
        const fwdDot = edx * fwdX + edz * fwdZ;
        if (fwdDot < -0.15) {
          edx -= fwdX * (fwdDot + 0.15);
          edz -= fwdZ * (fwdDot + 0.15);
          const hLen = Math.hypot(edx, edz);
          if (hLen > 1e-3) {
            edx /= hLen;
            edz /= hLen;
          } else {
            // Pure head-on threat: peel cleanly to right wing
            edx = Math.cos(data.yaw || 0);
            edz = -Math.sin(data.yaw || 0);
          }
        }
      }
      data.evadeDx = edx;
      data.evadeDy = _threat.dy;
      data.evadeDz = edz;
      data.evadeMag = spec.evadeDist * (0.65 + 0.55 * _threat.strength);
      if (_threat.wake) {
        data.wakeRoll = (_threat.dx >= 0 ? 1 : -1) * 0.75 * _threat.strength;
      }
      if (data.type === 'goose') {
        out.gooseStartled = true;
      }
      if (isMigratoryGoose) {
        data.state = BIRD_STATES.EVADE;
        if (data.flockId) {
          const alertClock = env.elapsed ?? 0;
          broadcastGooseFlockAlert(
            data.flockId,
            alertClock,
            env.aircraft,
            _threat.strength
          );
          data.lastFlockAlertTime = alertClock;
        }
      }
      if (data.homeRoost) {
        data.orbitTimeLeft = Math.max(data.orbitTimeLeft || 0, 20);
      }
    }
  }

  // 1c. Propagate V-formation alarm ripple across fellow geese in the same skein
  if (
    isMigratoryGoose &&
    data.flockId &&
    data.evadeT <= 0 &&
    !(data.evadeDelay > 0)
  ) {
    const slotIdx = findGooseFlockAlert(data.flockId, env.elapsed ?? 0);
    if (slotIdx >= 0 && data.lastFlockAlertTime !== _flockAlertTimes[slotIdx]) {
      data.lastFlockAlertTime = _flockAlertTimes[slotIdx];
      const ax = _flockAlertAx[slotIdx];
      const az = _flockAlertAz[slotIdx];
      const afx = _flockAlertFx[slotIdx];
      const afz = _flockAlertFz[slotIdx];
      const aStr = _flockAlertStr[slotIdx];

      // Peel outward along this bird's arm of the V + away from aircraft's path
      const rx = curX - ax;
      const rz = curZ - az;
      const along = rx * afx + rz * afz;
      let latX = rx - along * afx;
      let latZ = rz - along * afz;
      const latLen = Math.hypot(latX, latZ) || 1;
      latX /= latLen;
      latZ /= latLen;

      const armSign =
        data.slotRight < -1
          ? -1
          : data.slotRight > 1
            ? 1
            : (data.weatherSeed ?? 0.5) < 0.5
              ? -1
              : 1;
      const wingOutX = Math.cos(data.rotY) * armSign;
      const wingOutZ = -Math.sin(data.rotY) * armSign;
      let mixX = latX * 0.75 + wingOutX * 0.35;
      let mixZ = latZ * 0.75 + wingOutZ * 0.35;
      const awayDot = mixX * latX + mixZ * latZ;
      if (awayDot < 0.4) {
        mixX += latX * (0.4 - awayDot);
        mixZ += latZ * (0.4 - awayDot);
      }
      const seed = data.weatherSeed ?? 0.5;
      const vert = (seed - 0.42) * 0.68;
      const norm = Math.hypot(mixX, vert, mixZ) || 1;

      data.evadeDx = mixX / norm;
      data.evadeDy = vert / norm;
      data.evadeDz = mixZ / norm;
      data.evadeMag =
        spec.evadeDist * (0.55 + 0.4 * aStr) * (0.85 + 0.3 * seed);
      data.evadeDelay = Math.min(0.24, Math.max(0.02, (data.row || 0) * 0.04));
      data.state = BIRD_STATES.EVADE;
    }
  }

  if (!inGroundCycle && data.evadeDelay > 0) {
    data.evadeDelay -= dt;
    if (data.evadeDelay <= 0) {
      data.evadeDelay = 0;
      data.evadeT = 0.001;
    }
  }

  // Advance evasion impulse & wake-vortex roll decay
  let evadeWeight = 0;
  if (!inGroundCycle && data.evadeT > 0) {
    data.evadeT += dt;
    if (data.evadeT >= spec.evadeDuration) {
      data.evadeT = 0;
      data.evadeOx = 0;
      data.evadeOy = 0;
      data.evadeOz = 0;
      if (isMigratoryGoose) data.state = BIRD_STATES.CRUISE;
    } else {
      // C1-smooth burst away over first 0.75s, smooth regroup glide back to slot
      const u = data.evadeT;
      evadeWeight =
        u < 0.75
          ? smoothstep(u, 0, 0.75)
          : 1 - smoothstep(u, 0.75, spec.evadeDuration);
      data.evadeOx = data.evadeDx * data.evadeMag * evadeWeight;
      data.evadeOy = data.evadeDy * data.evadeMag * evadeWeight;
      data.evadeOz = data.evadeDz * data.evadeMag * evadeWeight;
    }
  } else if (
    isMigratoryGoose &&
    data.state === BIRD_STATES.EVADE &&
    !(data.evadeDelay > 0)
  ) {
    data.state = BIRD_STATES.CRUISE;
  }
  if (Math.abs(data.wakeRoll) > 1e-3) {
    data.wakeRoll *= Math.exp(-3.2 * dt);
  } else {
    data.wakeRoll = 0;
  }

  let targetX = curX;
  let targetY = curY;
  let targetZ = curZ;
  let wantYaw = data.yaw;
  let wantPitch = 0;
  let wantBank = 0;

  // --- 2A. REACTIVE ROOST / FLUSH / SETTLE STATES ---
  if (data.state === BIRD_STATES.ROOST) {
    data.wingFold += (1 - data.wingFold) * (1 - Math.exp(-8.0 * dt));
    const t = env.elapsed || 0;
    const seed = data.idleSeed || 0;
    const rx0 = data.roostX ?? curX;
    const ry0 = data.roostY ?? curY;
    const rz0 = data.roostZ ?? curZ;
    const ryaw = data.roostYaw ?? 0;

    if (data.type === 'duck') {
      // Lazy marsh-reed figure-8 paddling + water swell bob + dabbling dips.
      // Pick a paddle radius once that stays inside open water so a duck near
      // a bank shrinks its figure-8 instead of snapping back to center
      if (data.paddleScale === undefined) {
        let s = 1;
        if (env.getElev) {
          const maxWaterElev = waterLevel - 0.15;
          for (let k = 0; k < 4; k++) {
            const dx = 2.8 * s;
            const dz = 1.5 * s;
            const ok =
              env.getElev(rx0 + dx, rz0) <= maxWaterElev &&
              env.getElev(rx0 - dx, rz0) <= maxWaterElev &&
              env.getElev(rx0, rz0 + dz) <= maxWaterElev &&
              env.getElev(rx0, rz0 - dz) <= maxWaterElev &&
              env.getElev(rx0 + dx, rz0 + dz) <= maxWaterElev &&
              env.getElev(rx0 - dx, rz0 + dz) <= maxWaterElev &&
              env.getElev(rx0 + dx, rz0 - dz) <= maxWaterElev &&
              env.getElev(rx0 - dx, rz0 - dz) <= maxWaterElev;
            if (ok) break;
            s *= 0.5;
            if (k === 3) s = 0;
          }
        }
        data.paddleScale = s;
      }
      const pScale = data.paddleScale;
      const ph = t * 0.42 + seed;
      const lx = Math.sin(ph) * 2.8 * pScale;
      const lz = Math.sin(ph * 2) * 1.5 * pScale;
      const vx = Math.cos(ph) * 2.8 * 0.42 * pScale;
      const vz = Math.cos(ph * 2) * 3.0 * 0.42 * pScale;
      targetX = rx0 + lx;
      targetZ = rz0 + lz;
      targetY = ry0 + Math.sin(t * 1.9 + seed) * 0.14;
      if (vx * vx + vz * vz > 0.02) {
        wantYaw = Math.atan2(-vx, -vz);
      } else {
        wantYaw = ryaw + Math.sin(ph * 0.7) * 0.35;
      }
      const cyc = (t + seed * 2.1) % 5.6;
      if (cyc < 0.95) {
        wantPitch = -0.42 * Math.sin((cyc / 0.95) * Math.PI);
      }
    } else if (data.type === 'heron') {
      // Upright reed-bed wading posture with slow watchful scans & fishing strikes
      targetX = rx0;
      targetZ = rz0;
      targetY = ry0 + (data.roostWater ? Math.sin(t * 1.7 + seed) * 0.04 : 0);
      wantYaw = ryaw + Math.sin(t * 0.48 + seed) * 0.32;
      wantPitch = 0;
      const cyc = (t + seed * 3.1) % 7.4;
      if (cyc < 0.55) {
        wantPitch = -0.46 * Math.sin((cyc / 0.55) * Math.PI);
      }
    } else if (data.type === 'plover') {
      // Signature Piping Plover surf-line run-stop-peck scurry along the wet sand
      const cyc = (t + seed * 1.3) % 4.6;
      const txDir = data.shoreTangX ?? 1;
      const tzDir = data.shoreTangZ ?? 0;
      const uxDir = data.shoreUpX ?? 0;
      const uzDir = data.shoreUpZ ?? -1;
      let sAlong;
      let sUp = 0;
      let hop = 0;
      let dirSign;
      if (cyc < 1.15) {
        const u = cyc / 1.15;
        sAlong = -3.8 + 7.6 * smoothstep(u, 0, 1);
        sUp = -1.1 * Math.sin(u * Math.PI);
        hop = Math.abs(Math.sin(t * 22 + seed)) * 0.1;
        dirSign = 1;
      } else if (cyc < 2.3) {
        sAlong = 3.8;
        dirSign = 1;
        if (cyc > 1.45 && cyc < 1.85) {
          wantPitch = -0.44 * Math.sin(((cyc - 1.45) / 0.4) * Math.PI);
        }
      } else if (cyc < 3.45) {
        const u = (cyc - 2.3) / 1.15;
        sAlong = 3.8 - 7.6 * smoothstep(u, 0, 1);
        sUp = 0.9 * Math.sin(u * Math.PI);
        hop = Math.abs(Math.sin(t * 22 + seed)) * 0.1;
        dirSign = -1;
      } else {
        sAlong = -3.8;
        dirSign = -1;
        if (cyc > 3.75 && cyc < 4.15) {
          wantPitch = -0.44 * Math.sin(((cyc - 3.75) / 0.4) * Math.PI);
        }
      }
      targetX = rx0 + txDir * sAlong + uxDir * sUp;
      targetZ = rz0 + tzDir * sAlong + uzDir * sUp;
      const dh = env.getElev
        ? env.getElev(targetX, targetZ) - env.getElev(rx0, rz0)
        : 0;
      targetY = Math.max(waterLevel + 0.35, ry0 + dh) + hop;
      wantYaw = Math.atan2(-txDir * dirSign, -tzDir * dirSign);
    } else if (data.type === 'sparrow') {
      // Sparrow ground feeding: quick two-footed hops between nearby spots,
      // a look round, then a peck or two at seeds. Spots are hashed from the
      // hop count so the bird wanders a few metres round its roost and back
      const cycLen = 1.3 + (seed % 0.9);
      const tc = t + seed * 2.7;
      const n = Math.floor(tc / cycLen);
      const u = (tc - n * cycLen) / cycLen;
      const spot = (k, salt) => {
        const v = Math.sin(k * 12.9898 + seed * 78.233 + salt) * 43758.5453;
        return v - Math.floor(v);
      };
      const ax = (spot(n - 1, 1.7) - 0.5) * 5.2;
      const az = (spot(n - 1, 4.1) - 0.5) * 5.2;
      const bx = (spot(n, 1.7) - 0.5) * 5.2;
      const bz = (spot(n, 4.1) - 0.5) * 5.2;
      const hopU = smoothstep(u, 0, 0.16);
      // Just landed: ease out from the landing spot into the hop pattern
      data.hopIn = Math.min(1, (data.hopIn ?? 1) + dt / 1.2);
      const hopIn = smoothstep(data.hopIn, 0, 1);
      targetX = rx0 + (ax + (bx - ax) * hopU) * hopIn;
      targetZ = rz0 + (az + (bz - az) * hopU) * hopIn;
      const hopY = u < 0.16 ? 0.55 * hopIn * Math.sin((u / 0.16) * Math.PI) : 0;
      const dh = env.getElev
        ? env.getElev(targetX, targetZ) - env.getElev(rx0, rz0)
        : 0;
      targetY = Math.max(waterLevel + 0.4, ry0 + dh) + hopY;
      const hdx = bx - ax;
      const hdz = bz - az;
      const hopYaw =
        hdx * hdx + hdz * hdz > 0.04 ? Math.atan2(-hdx, -hdz) : ryaw;
      // Glance about while standing, then peck
      wantYaw = hopYaw + (u > 0.25 ? Math.sin(t * 2.3 + seed) * 0.5 : 0);
      if (u > 0.45 && u < 0.6) {
        wantPitch = -0.5 * Math.sin(((u - 0.45) / 0.15) * Math.PI);
      } else if (u > 0.72 && u < 0.84) {
        wantPitch = -0.5 * Math.sin(((u - 0.72) / 0.12) * Math.PI);
      } else if (u < 0.16) {
        wantPitch = 0.1;
      }
    } else if (data.type === 'seagull') {
      // Beach loafing with periodic little hops and sand-pecking dips
      const walkPh = t * 0.28 + seed;
      targetX = rx0 + Math.cos(walkPh) * 1.5;
      targetZ = rz0 + Math.sin(walkPh * 1.3) * 1.5;
      const cyc = (t + seed * 1.7) % 6.2;
      let hopY = 0;
      if (cyc < 0.52) {
        hopY = 0.78 * Math.sin((cyc / 0.52) * Math.PI);
        wantPitch = 0.12;
      } else if (cyc > 2.2 && cyc < 2.85) {
        wantPitch = -0.34 * Math.sin(((cyc - 2.2) / 0.65) * Math.PI);
      }
      const dh = env.getElev
        ? env.getElev(targetX, targetZ) - env.getElev(rx0, rz0)
        : 0;
      targetY = Math.max(waterLevel + 0.4, ry0 + dh) + hopY;
      wantYaw = ryaw + Math.sin(walkPh * 0.8) * 0.42;
    } else {
      // Grazing meadow geese: slow pasture walk + grass-pecking dips
      const walkPh = t * 0.22 + seed;
      const vx = -Math.sin(walkPh) * 2.4 * 0.22;
      const vz = Math.cos(walkPh) * 1.8 * 0.22;
      targetX = rx0 + Math.cos(walkPh) * 2.4;
      targetZ = rz0 + Math.sin(walkPh) * 1.8;
      const dh = env.getElev
        ? env.getElev(targetX, targetZ) - env.getElev(rx0, rz0)
        : 0;
      targetY = Math.max(waterLevel + 1.0, ry0 + dh);
      wantYaw =
        vx * vx + vz * vz > 0.01
          ? lerpAngle(ryaw, Math.atan2(-vx, -vz), 0.35)
          : ryaw;
      const cyc = (t + seed * 1.9) % 4.8;
      if (cyc < 1.35) {
        wantPitch = -0.48 * Math.sin((cyc / 1.35) * Math.PI);
      }
    }
  } else if (data.state === BIRD_STATES.FLUSH) {
    const prevT = data.flushT ?? 0;
    data.flushT = prevT + dt;
    if (data.flushT < 0) {
      // Staggered pre-jump alert crouch (0..250 ms) so the flock lifts as a wave
      data.wingFold += (0.72 - data.wingFold) * (1 - Math.exp(-14.0 * dt));
      wantYaw = Math.atan2(-data.flushDx, -data.flushDz);
      wantPitch = 0.16;
    } else {
      if (!data.flushedEmitted) {
        data.flushedEmitted = true;
        out.flushed = true;
        if (
          data.roostWater &&
          (!env.getElev || env.getElev(curX, curZ) <= waterLevel + 0.2)
        ) {
          out.splash = true;
        }
      }
      data.wingFold = clamp(1 - data.flushT / 0.2, 0, 1);
      const dur = data.flushDur || 3.3;
      const u = clamp(data.flushT / dur, 0, 1);

      // Gentle arc onto orbit direction while climbing steeply away
      const turnRate = (data.circleSpeed || 0.36) * 0.45 * u * dt;
      const ct = Math.cos(turnRate);
      const st = Math.sin(turnRate);
      const nx = data.flushDx * ct - data.flushDz * st;
      const nz = data.flushDx * st + data.flushDz * ct;
      data.flushDx = nx;
      data.flushDz = nz;

      const hSpd = (data.flushSpeed || 36) * (1 - 0.18 * u);
      let vSpd = (data.flushClimb || 15) * (1 - 0.78 * u * u);
      targetX = curX + nx * hSpd * dt;
      targetZ = curZ + nz * hSpd * dt;
      let minFloor = waterLevel + 0.3;
      if (env.getElev) {
        const groundNow = env.getElev(targetX, targetZ);
        minFloor = Math.max(minFloor, groundNow + 0.3);
        // Anticipate rising coastal bluffs/slopes 1.0s ahead so flushed birds
        // climb smoothly over them instead of arriving flush with the cliff rim
        const aheadElev = Math.max(
          waterLevel,
          env.getElev(targetX + nx * hSpd * 0.9, targetZ + nz * hSpd * 0.9)
        );
        const needClimb = aheadElev + 12 - curY;
        if (needClimb > vSpd) {
          vSpd = Math.min(34, needClimb);
        }
      }
      targetY = Math.max(minFloor, curY + vSpd * dt);

      wantYaw = Math.atan2(-nx, -nz);
      wantPitch = clamp(Math.atan2(vSpd, hSpd) * 1.1, 0.06, 0.52);
      wantBank =
        Math.sign(data.circleSpeed || 1) * 0.34 * smoothstep(u, 0.22, 1.0);

      if (data.flushT >= dur) {
        data.wingFold = 0;
        if (data.type === 'heron') {
          // C1-exact position & heading handoff into Lissajous marsh patrol:
          // at angle=0, rotateXZ(1, 0.96, rotY) aligns with (nx, nz) when
          // rotY = atan2(nx, -nz) - atan2(0.96, 1).
          data.cx = targetX;
          data.cz = targetZ;
          data.cy = targetY;
          data.angle = 0;
          data.rotY = Math.atan2(nx, -nz) - Math.atan2(0.96, 1);
          data.state = BIRD_STATES.CRUISE;
          data.stateTimer = 8.5;
        } else {
          // C1-exact position + tangent handoff onto overhead wheeling circle
          const sign = Math.sign(data.circleSpeed || 0.38) || 1;
          const R = data.circleRadius || 85;
          data.angle = Math.atan2(-nx * sign, nz * sign);
          data.cx = targetX - Math.cos(data.angle) * R;
          data.cz = targetZ - Math.sin(data.angle) * R;
          data.cy = targetY;
          data.state = BIRD_STATES.SOAR;
          data.stateTimer = data.nextForageWait || 18;
        }
      }
    }
  } else if (data.state === BIRD_STATES.SETTLE) {
    data.settlePhase = (data.settlePhase || 0) + dt / (data.settleDur || 4.5);
    const p = clamp(data.settlePhase, 0, 1);
    const s = smoothstep(p, 0, 1);
    const sx0 = data.settleStartX ?? curX;
    const sy0 = data.settleStartY ?? curY;
    const sz0 = data.settleStartZ ?? curZ;
    const rx0 = data.roostX ?? curX;
    const ry0 = data.roostY ?? curY;
    const rz0 = data.roostZ ?? curZ;

    targetX = sx0 + (rx0 - sx0) * s;
    targetZ = sz0 + (rz0 - sz0) * s;
    const descent = 1 - Math.pow(1 - p, 1.65);
    targetY = sy0 + (ry0 - sy0) * descent;
    data.wingFold = p > 0.82 ? smoothstep(p, 0.82, 1.0) : 0;

    const dx = rx0 - sx0;
    const dz = rz0 - sz0;
    const appYaw =
      dx * dx + dz * dz > 1 ? Math.atan2(-dx, -dz) : data.roostYaw || 0;
    wantYaw =
      p > 0.76
        ? lerpAngle(appYaw, data.roostYaw ?? appYaw, smoothstep(p, 0.76, 1.0))
        : appYaw;
    wantPitch = p < 0.74 ? -0.14 : 0.18 * (1 - smoothstep(p, 0.92, 1.0));
    wantBank = 0;

    if (data.settlePhase >= 1) {
      data.state = BIRD_STATES.ROOST;
      data.wingFold = 1;
      data.hopIn = 0;
      if (
        data.roostWater &&
        (!env.getElev || env.getElev(targetX, targetZ) <= waterLevel + 0.2)
      ) {
        out.splash = true;
      }
    }
  } else {
    data.wingFold = 0;

    // --- 2B. AIRBORNE ARCHETYPE BEHAVIORS ---
    switch (data.type) {
      case 'goose': {
        if (data.homeRoost) {
          // Flushed meadow geese wheel cohesively over their pasture before resettling
          data.angle += (data.circleSpeed || 0.34) * dt;
          targetX = data.cx + Math.cos(data.angle) * data.circleRadius;
          targetZ = data.cz + Math.sin(data.angle) * data.circleRadius;
          targetY = data.cy + Math.sin(data.angle * 2 + data.flapPhase) * 4.5;
          const sign = Math.sign(data.circleSpeed || 1);
          const tangX = -Math.sin(data.angle) * sign;
          const tangZ = Math.cos(data.angle) * sign;
          wantYaw = Math.atan2(-tangX, -tangZ);
          wantPitch = 0.03;
          wantBank = sign * 0.28;
          break;
        }
        // Sweeping migratory S-curves with subtle trailing-arm lag & banked turns
        const t = env.elapsed || 0;
        const curveAmp = data.curveAmp || 0;
        const row = data.row || 0;
        let curHeading = data.rotY;
        let slotHeading = data.rotY;
        let localTurnRate = 0;
        if (curveAmp > 0) {
          const baseH = data.baseRotY ?? data.rotY;
          const freq = data.curveFreq || 0.068;
          const phase = data.curvePhase || 0;
          curHeading = wrapAngle(
            baseH + gooseCurveOffset(t, curveAmp, freq, phase)
          );
          data.rotY = curHeading;
          const lagT = t - row * 0.38;
          slotHeading =
            row > 0
              ? wrapAngle(baseH + gooseCurveOffset(lagT, curveAmp, freq, phase))
              : curHeading;
          localTurnRate = gooseCurveRate(lagT, curveAmp, freq, phase);
          if (!wasInit) data.yaw = slotHeading;
        }

        // Advance virtual V-leader along live curved heading + subtle crosswind drift
        const fwdX = -Math.sin(curHeading);
        const fwdZ = -Math.cos(curHeading);
        const stepFwd = (data.speed || 58) * dt;
        data.leaderX =
          (data.leaderX ?? curX - (data.slotWorldX || 0)) +
          fwdX * stepFwd +
          windVx * 0.18 * dt;
        data.leaderZ =
          (data.leaderZ ?? curZ - (data.slotWorldZ || 0)) +
          fwdZ * stepFwd +
          windVz * 0.18 * dt;

        // Independent multi-frequency slot breathing (fore/aft, lateral, vertical)
        const driftAmp = data.driftAmp || 0;
        let breathRight = 0;
        let dBreathRight = 0;
        let breathBack = 0;
        let breathUp = data.slotUp || 0;
        let dBreathUp = 0;
        if (driftAmp > 0) {
          const ds = data.driftSeed || 0;
          const latScale =
            (row === 0 ? 0.35 : row === 1 ? 0.65 : 1.0) * driftAmp;
          const backScale =
            (row === 0 ? 0.25 : data.isStraggler ? 1.45 : 1.0) * driftAmp;
          const upScale = (row === 0 ? 0.45 : 1.0) * driftAmp;
          breathRight =
            (Math.sin(t * 0.39 + ds) * 3.1 +
              Math.sin(t * 0.17 + ds * 2.3) * 2.2) *
            latScale;
          dBreathRight =
            (Math.cos(t * 0.39 + ds) * 3.1 * 0.39 +
              Math.cos(t * 0.17 + ds * 2.3) * 2.2 * 0.17) *
            latScale;
          breathBack =
            (Math.sin(t * 0.31 + ds * 1.4) * 4.4 +
              Math.cos(t * 0.13 + ds * 0.7) * 3.1) *
            backScale;
          breathUp +=
            (Math.sin(t * 0.35 + ds * 1.9) * 2.6 +
              Math.cos(t * 0.15 + ds * 1.1) * 1.5) *
            upScale;
          dBreathUp =
            (Math.cos(t * 0.35 + ds * 1.9) * 2.6 * 0.35 -
              Math.sin(t * 0.15 + ds * 1.1) * 1.5 * 0.15) *
            upScale;
        }

        // Keep live rotated + breathing world slot synced so regroup stays exact
        if (curveAmp > 0 || driftAmp > 0) {
          localToWorldXZ(
            (data.slotRight || 0) + breathRight,
            (data.slotBack || 0) + breathBack,
            slotHeading,
            _slot
          );
          data.slotWorldX = _slot.x;
          data.slotWorldZ = _slot.z;
        }

        const slotX = data.leaderX + (data.slotWorldX || 0);
        const slotZ = data.leaderZ + (data.slotWorldZ || 0);

        // Staggered 4 Hz terrain lookahead so V-flocks climb smoothly over peaks
        if (env.getElev) {
          const phase = ((((data.baseRotY ?? data.rotY) / TAU) % 1) + 1) % 1;
          const slot = Math.floor(t / 0.25 + phase);
          if (slot !== data.groundSlot) {
            data.groundSlot = slot;
            // Probe slightly ahead of the goose so climb starts before a ridge
            data.groundY = (env.getGround || env.getElev)(
              slotX + fwdX * 80,
              slotZ + fwdZ * 80
            );
          }
        }
        if (data.cruiseY === undefined) {
          data.cruiseY = data.leaderY ?? curY - (data.evadeOy || 0);
        }
        const minAlt = Math.max(waterLevel, data.groundY ?? waterLevel) + 250;
        const baseAlt = Math.max(data.leaderY ?? data.cruiseY, minAlt);
        const climbDiff = baseAlt - data.cruiseY;
        data.cruiseY += clamp(climbDiff * 2.4 * dt, -18 * dt, 32 * dt);
        data.gooseClimbing = climbDiff > 10;

        targetX = slotX + data.evadeOx;
        targetY = Math.max(
          waterLevel + 12,
          data.cruiseY + breathUp + (data.flapLift || 0) + data.evadeOy
        );
        targetZ = slotZ + data.evadeOz;

        const turnBank = clamp(localTurnRate * 7.8, -0.28, 0.28);
        const driftBank = clamp(-dBreathRight * 0.045, -0.075, 0.075);
        const driftYaw = clamp(
          -dBreathRight / Math.max(25, data.speed || 58),
          -0.05,
          0.05
        );
        wantYaw = wrapAngle(slotHeading + driftYaw);
        wantPitch = clamp(climbDiff * 0.004 + dBreathUp * 0.028, -0.18, 0.28);
        wantBank = clamp(turnBank + driftBank, -0.32, 0.32);
        if (evadeWeight > 0.05) {
          // Bank and pitch into evasion peel-break, then counter-bank back into V
          const escaping = data.evadeT < 0.8 ? 1 : -0.45;
          const sideDot =
            data.evadeDx * Math.cos(curHeading) -
            data.evadeDz * Math.sin(curHeading);
          wantYaw = curHeading - sideDot * 0.56 * evadeWeight * escaping;
          wantPitch = clamp(
            wantPitch + data.evadeDy * 0.45 * evadeWeight * escaping,
            -0.35,
            0.42
          );
          wantBank = clamp(
            wantBank - sideDot * 0.68 * evadeWeight * escaping,
            -0.82,
            0.82
          );
        }
        break;
      }

      case 'hawk': {
        // State cycle: THERMAL (spiral climb + downwind drift) <-> GLIDE (upwind
        // return) + occasional FORAGE stoop
        data.nextStoopWait = (data.nextStoopWait ?? 40) - dt;
        // Circle size and turn rate per state, eased so the hawk swings
        // wider or tighter instead of jumping sideways when it changes state
        const hawkRad =
          data.state === BIRD_STATES.THERMAL
            ? 1
            : data.state === BIRD_STATES.FORAGE
              ? 0.85
              : 0.72;
        const hawkRate =
          data.state === BIRD_STATES.THERMAL
            ? 1
            : data.state === BIRD_STATES.FORAGE
              ? 1.25
              : 0.55;
        if (data.radMul === undefined) {
          data.radMul = hawkRad;
          data.radMulV = 0;
        }
        springTo(data, 'radMul', 'radMulV', hawkRad, 0.85, dt);
        data.rateMul = easeToward(data.rateMul ?? hawkRate, hawkRate, 2, dt);
        const hawkR = data.circleRadius * data.radMul;
        // The circle's centre drifts downwind in a thermal and heads home in
        // a glide; its velocity is eased too, so the hawk doesn't lurch
        const homeDx = (data.homeX ?? data.cx) - data.cx;
        const homeDz = (data.homeZ ?? data.cz) - data.cz;
        const homeDist = Math.hypot(homeDx, homeDz);
        let driftX = 0;
        let driftZ = 0;
        if (data.state === BIRD_STATES.THERMAL) {
          driftX = windVx * 0.28;
          driftZ = windVz * 0.28;
        } else if (data.state === BIRD_STATES.GLIDE && homeDist > 1) {
          const glideSpeed = Math.min(34, homeDist * 0.8);
          driftX = (homeDx / homeDist) * glideSpeed;
          driftZ = (homeDz / homeDist) * glideSpeed;
        }
        data.driftVx = easeToward(data.driftVx ?? driftX, driftX, 1.5, dt);
        data.driftVz = easeToward(data.driftVz ?? driftZ, driftZ, 1.5, dt);
        data.cx += data.driftVx * dt;
        data.cz += data.driftVz * dt;
        if (data.state === BIRD_STATES.THERMAL) {
          data.angle += data.circleSpeed * data.rateMul * dt;
          // (the thermal column drifts gently downwind while the hawk climbs)
          data.cy += (data.climbRate || 8) * dt;
          if (data.cy >= (data.thermalTop || data.homeY + 120)) {
            data.state =
              data.nextStoopWait <= 0 ? BIRD_STATES.FORAGE : BIRD_STATES.GLIDE;
            data.divePhase = 0;
            if (data.state === BIRD_STATES.FORAGE) {
              data.nextStoopWait = 38 + ((data.flapPhase * 7) % 25);
            }
          }
          targetX = data.cx + Math.cos(data.angle) * hawkR;
          targetZ = data.cz + Math.sin(data.angle) * hawkR;
          targetY = data.cy;
          const tangX = -Math.sin(data.angle) * Math.sign(data.circleSpeed);
          const tangZ = Math.cos(data.angle) * Math.sign(data.circleSpeed);
          wantYaw = Math.atan2(-tangX, -tangZ);
          wantPitch = 0.06;
          wantBank = Math.sign(data.circleSpeed) * 0.36;
        } else if (data.state === BIRD_STATES.FORAGE) {
          // Swift shallow raptor stoop and zoom recovery
          data.divePhase += dt / 3.4;
          data.angle += data.circleSpeed * data.rateMul * dt;
          const stoopDrop =
            Math.sin(Math.min(1, data.divePhase) * Math.PI) * 85;
          targetX = data.cx + Math.cos(data.angle) * hawkR;
          targetZ = data.cz + Math.sin(data.angle) * hawkR;
          targetY = Math.max(waterLevel + 35, data.cy - stoopDrop);
          const tangX = -Math.sin(data.angle) * Math.sign(data.circleSpeed);
          const tangZ = Math.cos(data.angle) * Math.sign(data.circleSpeed);
          wantYaw = Math.atan2(-tangX, -tangZ);
          wantPitch = -Math.cos(data.divePhase * Math.PI) * 0.55;
          wantBank = Math.sign(data.circleSpeed) * 0.22;
          if (data.divePhase >= 1) {
            data.state = BIRD_STATES.GLIDE;
          }
        } else {
          // GLIDE: gently lose altitude while gliding back toward home upwind thermal
          if (homeDist > 8) {
            wantYaw = Math.atan2(-homeDx, -homeDz);
          }
          data.cy = Math.max(data.homeY ?? 220, data.cy - 14 * dt);
          data.angle += data.circleSpeed * data.rateMul * dt;
          targetX = data.cx + Math.cos(data.angle) * hawkR;
          targetZ = data.cz + Math.sin(data.angle) * hawkR;
          targetY = data.cy;
          wantPitch = -0.09;
          wantBank = Math.sign(data.circleSpeed) * 0.16;
          if (homeDist <= 22 && data.cy <= (data.homeY ?? 220) + 8) {
            data.state = BIRD_STATES.THERMAL;
          }
        }
        break;
      }

      case 'seagull': {
        // SOAR wheeling -> brief upwind KITE hover -> parabolic FORAGE dive to water
        // (the gull slows into the hover and speeds back up rather than
        // switching speed in one frame)
        const gullRate =
          data.state === BIRD_STATES.KITE
            ? 0.18
            : data.state === BIRD_STATES.FORAGE
              ? 0.55
              : 1;
        if (data.rateMul === undefined) {
          data.rateMul = gullRate;
          data.rateMulV = 0;
        }
        springTo(data, 'rateMul', 'rateMulV', gullRate, 4, dt);
        if (data.state === BIRD_STATES.SOAR) {
          data.angle += data.circleSpeed * data.rateMul * dt;
          data.stateTimer -= dt;
          targetX = data.cx + Math.cos(data.angle) * data.circleRadius;
          targetZ = data.cz + Math.sin(data.angle) * data.circleRadius;
          targetY = data.cy + Math.sin(data.angle * 2 + data.flapPhase) * 6;
          const tangX = -Math.sin(data.angle) * Math.sign(data.circleSpeed);
          const tangZ = Math.cos(data.angle) * Math.sign(data.circleSpeed);
          wantYaw = Math.atan2(-tangX, -tangZ);
          wantBank = Math.sign(data.circleSpeed) * 0.32;
          if (
            data.stateTimer <= 0 &&
            data.cy > waterLevel + 24 &&
            data.cy < waterLevel + GULL_MAX_PLUNGE_HEIGHT
          ) {
            // Only plunge for fish over the water, not over the shore or a cliff
            if ((data.floorY ?? waterLevel) > waterLevel + 0.5) {
              data.stateTimer = 1.5;
              break;
            }
            data.state = BIRD_STATES.KITE;
            data.divePhase = 0;
          }
        } else if (data.state === BIRD_STATES.KITE) {
          // Turn nose into the wind and hover-flutter for 1.1s spotting fish
          data.divePhase += dt / 1.1;
          data.angle += data.circleSpeed * data.rateMul * dt;
          targetX = data.cx + Math.cos(data.angle) * data.circleRadius;
          targetZ = data.cz + Math.sin(data.angle) * data.circleRadius;
          targetY = data.cy + Math.sin(data.divePhase * Math.PI) * 5;
          const tangX = -Math.sin(data.angle) * Math.sign(data.circleSpeed);
          const tangZ = Math.cos(data.angle) * Math.sign(data.circleSpeed);
          const windHeading = Math.atan2(
            env.windDirX ?? 0.8,
            env.windDirZ ?? 0.6
          );
          const tangHeading = Math.atan2(-tangX, -tangZ);
          wantYaw =
            data.divePhase > 0.6
              ? lerpAngle(
                  windHeading,
                  tangHeading,
                  smoothstep(data.divePhase, 0.6, 1.0)
                )
              : windHeading;
          wantPitch = 0.15 * (1 - smoothstep(data.divePhase, 0.7, 1.0));
          wantBank = 0;
          if (data.divePhase >= 1) {
            data.state = BIRD_STATES.FORAGE;
            data.divePhase = 0;
            data.splashed = false;
          }
        } else {
          // FORAGE: C1-smooth plunge to WATER_LEVEL + 2.5 and climb out (zero
          // vertical velocity discontinuity at dive entry and recovery)
          const prevPhase = data.divePhase;
          data.divePhase += dt / 3.4;
          data.angle += data.circleSpeed * data.rateMul * dt;
          const p = Math.min(1, data.divePhase);
          const depth = Math.max(10, data.cy - (waterLevel + 2.5));
          targetX = data.cx + Math.cos(data.angle) * data.circleRadius;
          targetZ = data.cz + Math.sin(data.angle) * data.circleRadius;
          targetY = data.cy - (0.5 - 0.5 * Math.cos(p * TAU)) * depth;
          if (!data.splashed && prevPhase < 0.5 && data.divePhase >= 0.5) {
            data.splashed = true;
            out.splash = (data.floorY ?? waterLevel) <= waterLevel + 0.5;
          }
          const tangX = -Math.sin(data.angle) * Math.sign(data.circleSpeed);
          const tangZ = Math.cos(data.angle) * Math.sign(data.circleSpeed);
          wantYaw = Math.atan2(-tangX, -tangZ);
          wantPitch = -Math.sin(p * TAU) * 0.82;
          wantBank = 0.08 * Math.sign(data.circleSpeed);
          if (data.divePhase >= 1) {
            data.state = BIRD_STATES.SOAR;
            data.stateTimer = data.nextForageWait || 18;
          }
        }
        break;
      }

      case 'heron': {
        // Lazy figure-8 / Lissajous marsh patrol alternating CRUISE (24-38 u)
        // and low SKIM glide (8-12 u above water/reeds)
        const rate = (data.speed || 21) / (data.patrolRadius || 165);
        const prevX = curX - (data.evadeOx || 0);
        const prevZ = curZ - (data.evadeOz || 0);
        data.angle += rate * dt;
        data.stateTimer -= dt;
        if (data.stateTimer <= 0) {
          data.state =
            data.state === BIRD_STATES.SKIM
              ? BIRD_STATES.CRUISE
              : BIRD_STATES.SKIM;
          data.stateTimer = data.state === BIRD_STATES.SKIM ? 6.5 : 10.5;
        }

        const r = data.patrolRadius || 165;
        const lx = Math.sin(data.angle) * r;
        const lz = Math.sin(data.angle * 2) * r * 0.48;
        const rot = rotateXZ(lx, lz, data.rotY || 0);
        const nextX = data.cx + rot.x;
        const nextZ = data.cz + rot.z;

        if (env.getElev) {
          const slot = Math.floor(
            (env.elapsed || 0) / 0.4 + (data.flapPhase % 1)
          );
          if (slot !== data.groundSlot) {
            data.groundSlot = slot;
            data.groundY = Math.max(
              waterLevel,
              (env.getGround || env.getElev)(nextX, nextZ)
            );
          }
        }
        const floorY = data.groundY ?? waterLevel;
        const wantAlt = floorY + (data.state === BIRD_STATES.SKIM ? 9.0 : 28.0);
        const baseCurY = curY - (data.evadeOy || 0);
        const nextY =
          baseCurY + clamp((wantAlt - baseCurY) * 1.4 * dt, -10 * dt, 10 * dt);

        const vx = (nextX - prevX) / Math.max(dt, 1e-3);
        const vz = (nextZ - prevZ) / Math.max(dt, 1e-3);
        if (vx * vx + vz * vz > 0.5) {
          const nextYaw = Math.atan2(-vx, -vz);
          const yawRate = wrapAngle(nextYaw - data.yaw) / Math.max(dt, 1e-3);
          wantYaw = nextYaw;
          wantBank = clamp(-yawRate * 0.45, -0.32, 0.32);
        }
        wantPitch = clamp((wantAlt - baseCurY) * 0.015, -0.14, 0.14);
        targetX = nextX;
        targetY = nextY;
        targetZ = nextZ;
        break;
      }

      case 'pelican': {
        // Independent wide-wheeling coastal pelicans: low swell SKIM -> high
        // baitball SOAR -> steep FORAGE plunge-dive that bob-floats in place on
        // the water while scooping fish before climbing back into orbit
        data.stateTimer -= dt;
        const swell = Math.sin((env.elapsed || 0) * 1.6 + data.angle * 3) * 1.4;
        const skimH = data.skimOffset ?? 9.5;
        const soarH = data.soarOffset ?? 68;

        if (data.state === BIRD_STATES.SKIM) {
          data.angle += data.circleSpeed * dt;
          const pelBank = Math.sign(data.circleSpeed) * 0.22;
          const pelWingClear =
            (spec.halfSpan || 5.95) *
              (data.scale || 4.1) *
              Math.abs(
                Math.sin(Math.max(Math.abs(pelBank), Math.abs(data.bank || 0)))
              ) +
            2.5;
          const wantY = Math.max(
            waterLevel + skimH + swell,
            waterLevel + pelWingClear
          );
          const baseY = curY - (data.evadeOy || 0);
          targetY =
            baseY + clamp((wantY - baseY) * 2.2 * dt, -18 * dt, 18 * dt);
          wantPitch = clamp((wantY - baseY) * 0.02, -0.12, 0.12);
          wantBank = pelBank;
          if (data.stateTimer <= 0) {
            data.state = BIRD_STATES.SOAR;
            data.stateTimer = 6.5;
          }
        } else if (data.state === BIRD_STATES.SOAR) {
          data.angle += data.circleSpeed * dt;
          const wantY = waterLevel + soarH;
          const baseY = curY - (data.evadeOy || 0);
          targetY =
            baseY + clamp((wantY - baseY) * 1.5 * dt, -16 * dt, 22 * dt);
          wantPitch = clamp((wantY - baseY) * 0.015, -0.1, 0.24);
          wantBank = Math.sign(data.circleSpeed) * 0.34;
          if (data.stateTimer <= 0) {
            if ((data.floorY ?? waterLevel) > waterLevel + 0.5) {
              // Over the shore: wheel on and try again a moment later
              data.stateTimer = 1.5;
            } else {
              data.state = BIRD_STATES.FORAGE;
              data.divePhase = 0;
              data.splashed = false;
              // (dive from wherever it is: still climbing, or lifted
              // over a headland, it may be well off its soar height)
              data.diveFromY = curY - (data.evadeOy || 0);
            }
          }
        } else {
          // Plunge dive (0..0.45), stationary surface float/scoop (0.45..0.72), climb out
          const prev = data.divePhase;
          data.divePhase += dt / 4.2;
          const p = Math.min(1, data.divePhase);
          if (p < 0.45) {
            const u = p / 0.45;
            data.angle += data.circleSpeed * (1 - u * 0.85) * (1 - u * u) * dt;
            const fromY = data.diveFromY ?? waterLevel + soarH;
            targetY = fromY - smoothstep(u, 0, 1) * (fromY - waterLevel - 2);
            wantPitch = -0.82 * Math.sin(u * Math.PI);
            wantBank = 0;
          } else if (p < 0.72) {
            // Hold horizontal position on the water while bobbing on the swell
            if (!data.splashed && prev < 0.45) {
              data.splashed = true;
              out.splash = (data.floorY ?? waterLevel) <= waterLevel + 0.5;
            }
            targetY = waterLevel + 1.8 + swell * 0.5;
            wantPitch = 0.04;
            wantBank = 0;
          } else {
            const u = (p - 0.72) / 0.28;
            data.angle += data.circleSpeed * smoothstep(u, 0, 1) * dt;
            targetY = waterLevel + 2.0 + smoothstep(u, 0, 1) * (skimH - 2.0);
            wantPitch = 0.22;
            wantBank =
              Math.sign(data.circleSpeed) *
              0.16 *
              smoothstep(targetY - waterLevel, 7, 12);
          }
          if (data.divePhase >= 1) {
            data.state = BIRD_STATES.SKIM;
            data.stateTimer = data.nextForageWait || 22;
          }
        }

        targetX = data.cx + Math.cos(data.angle) * data.circleRadius;
        targetZ = data.cz + Math.sin(data.angle) * data.circleRadius;
        const tangX = -Math.sin(data.angle) * Math.sign(data.circleSpeed);
        const tangZ = Math.cos(data.angle) * Math.sign(data.circleSpeed);
        wantYaw = Math.atan2(-tangX, -tangZ);
        break;
      }

      case 'swallow': {
        // Fast low-AGL insect-hawking Lissajous + analytical derivatives (zero dt jitter)
        const w = data.dartSpeed || 1.1;
        const jf = data.jinkFreq || 3.0;
        const jp = data.jinkPhase || 0;
        const A = data.orbitA || 55;
        const B = data.orbitB || 38;

        data.angle += w * dt;
        data.jinkAngle = (data.jinkAngle ?? jp) + jf * dt;
        data.bobAngle = (data.bobAngle ?? (data.flapPhase || 0)) + 2.8 * dt;
        const ca = Math.cos(data.angle);
        const sa = Math.sin(data.angle);
        const c2 = Math.cos(data.angle * 2);
        const s2 = Math.sin(data.angle * 2);
        const jinkPhase = data.jinkAngle;
        // Keep lateral jink speed well below minimum figure-8 speed so swallows
        // weave briskly without stalling or flipping backwards at turnarounds
        const jAmp = Math.min(5.0, (A * Math.abs(w) * 0.28) / (jf || 1));

        const lx = ca * A + Math.sin(jinkPhase) * jAmp;
        const lz = s2 * B;
        const dlx = -sa * A * w + Math.cos(jinkPhase) * jAmp * jf;
        const dlz = 2 * c2 * B * w;
        const ddlx = -ca * A * w * w - Math.sin(jinkPhase) * jAmp * jf * jf;
        const ddlz = -4 * s2 * B * w * w;

        const cRot = Math.cos(data.orbitRot || 0);
        const sRot = Math.sin(data.orbitRot || 0);
        targetX = data.cx + lx * cRot - lz * sRot;
        targetZ = data.cz + lx * sRot + lz * cRot;
        targetY =
          data.cy +
          Math.sin(data.angle * 3 + jp) * 7.5 +
          Math.cos(data.bobAngle) * 2.5;

        const vx = dlx * cRot - dlz * sRot;
        const vz = dlx * sRot + dlz * cRot;
        const ax = ddlx * cRot - ddlz * sRot;
        const az = ddlx * sRot + ddlz * cRot;
        const vy =
          Math.cos(data.angle * 3 + jp) * 22.5 * w -
          Math.sin(data.bobAngle) * 7.0;
        const hSpd = Math.hypot(vx, vz);
        if (hSpd > 0.5) {
          wantYaw = Math.atan2(-vx, -vz);
          wantBank = clamp(-(vx * az - vz * ax) / (hSpd * 95), -0.95, 0.95);
          wantPitch = clamp(Math.atan2(vy, hSpd), -0.55, 0.55);
        }
        break;
      }

      case 'raven': {
        // Cross-wind elongated ridge-lift racecourse + analytical curvature bank
        // + playful 360 updraft rolls
        const windLiftBoost = 0.85 + 0.35 * windStrength;
        const wEff = (data.circleSpeed || 0.32) * windLiftBoost;
        data.angle += wEff * dt;
        data.nextPlayWait = (data.nextPlayWait ?? 20) - dt;
        if (data.state !== BIRD_STATES.PLAY && data.nextPlayWait <= 0) {
          data.state = BIRD_STATES.PLAY;
          data.divePhase = 0;
        }

        const L = data.ridgeHalfLen || 175;
        const W = data.ridgeWidth || 65;
        const sa = Math.sin(data.angle);
        const ca = Math.cos(data.angle);
        const along = sa * L;
        const across = ca * W;
        const dAlong = ca * L * wEff;
        const dAcross = -sa * W * wEff;
        const ddAlong = -sa * L * wEff * wEff;
        const ddAcross = -ca * W * wEff * wEff;

        const axAxis = data.axisX ?? -0.6;
        const azAxis = data.axisZ ?? 0.8;
        const perpX = -azAxis;
        const perpZ = axAxis;
        targetX = data.cx + axAxis * along + perpX * across;
        targetZ = data.cz + azAxis * along + perpZ * across;

        if (env.getElev) {
          const slot = Math.floor(
            (env.elapsed || 0) / 0.35 + (data.flapPhase % 1)
          );
          if (slot !== data.groundSlot) {
            data.groundSlot = slot;
            const sampled = Math.max(
              waterLevel,
              (env.getGround || env.getElev)(targetX, targetZ)
            );
            data.groundY = sampled;
            if (data.smoothedGroundY === undefined) {
              data.smoothedGroundY = sampled;
            }
          }
        }
        if (data.smoothedGroundY !== undefined && data.groundY !== undefined) {
          data.smoothedGroundY +=
            (data.groundY - data.smoothedGroundY) * (1 - Math.exp(-2.6 * dt));
        }
        const groundRef = data.smoothedGroundY ?? data.groundY ?? waterLevel;
        const ridgeClear = groundRef + 55;
        const liftWave = Math.sin(data.angle * 2) * 14 * windLiftBoost;
        targetY = Math.max(ridgeClear, data.cy + liftWave);

        const vx = axAxis * dAlong + perpX * dAcross;
        const vz = azAxis * dAlong + perpZ * dAcross;
        const accX = axAxis * ddAlong + perpX * ddAcross;
        const accZ = azAxis * ddAlong + perpZ * ddAcross;
        const vy = Math.cos(data.angle * 2) * 28 * windLiftBoost * wEff;
        const hSpd = Math.hypot(vx, vz);
        if (hSpd > 0.5) {
          wantYaw = Math.atan2(-vx, -vz);
          wantPitch = clamp(Math.atan2(vy, hSpd), -0.35, 0.35);
          wantBank = clamp(-(vx * accZ - vz * accX) / (hSpd * 28), -0.58, 0.58);
        }

        if (data.state === BIRD_STATES.PLAY) {
          // Joyful ~1.1-second 360-degree axial corvid barrel roll in ridge lift!
          data.divePhase += dt / 1.05;
          const u = Math.min(1, data.divePhase);
          // Smooth C1 roll profile: 0 -> 2*PI with zero rate at entry and exit
          wantBank += smoothstep(u, 0, 1) * TAU;
          if (data.divePhase >= 1) {
            data.state = BIRD_STATES.SOAR;
            data.nextPlayWait = 18 + ((data.flapPhase * 5) % 20);
          }
        }
        break;
      }

      case 'albatross': {
        // Sweeping figure-8 dynamic soaring across the ocean wind gradient:
        // continuous 42-75 units/s airspeed (never stalls at turnarounds) with
        // exact analytical tangent & centripetal bank (zero dt jitter).
        // Climbs from wave troughs (+10 u) to +62 u while turning into -wind,
        // then banks smoothly to swoop downwind back over the swells.
        const wx = data.windX ?? 0.8;
        const wz = data.windZ ?? 0.6;
        const crossX = -wz * (data.crossSign || 1);
        const crossZ = wx * (data.crossSign || 1);

        const w = data.soarFreq || 0.17;
        const A = data.crossAmp ?? 360;
        const B = data.windAmp ?? 140;
        data.soarPhase += w * dt;

        const th = data.soarPhase;
        const s1 = Math.sin(th);
        const c1 = Math.cos(th);
        const s2 = Math.sin(th * 2);
        const c2 = Math.cos(th * 2);

        // Position relative to sea anchor (cx, cz)
        const sCross = A * s1;
        const sWind = -B * s2;
        targetX = data.cx + crossX * sCross + wx * sWind;
        targetZ = data.cz + crossZ * sCross + wz * sWind;
        targetY = waterLevel + 54 + 22 * s2;

        // Exact analytical first & second derivatives with respect to time
        const vCross = A * w * c1;
        const vWind = -2 * B * w * c2;
        const vy = 44 * w * c2;
        const aCross = -A * w * w * s1;
        const aWind = 4 * B * w * w * s2;

        const vx = crossX * vCross + wx * vWind;
        const vz = crossZ * vCross + wz * vWind;
        const accX = crossX * aCross + wx * aWind;
        const accZ = crossZ * aCross + wz * aWind;
        const hSpd = Math.hypot(vx, vz);

        if (hSpd > 0.5) {
          wantYaw = Math.atan2(-vx, -vz);
          wantPitch = clamp(Math.atan2(vy, hSpd), -0.36, 0.36);
          wantBank = clamp(-(vx * accZ - vz * accX) / (hSpd * 18), -0.72, 0.72);
        }
        // Keep the 40+ unit albatross wingtip skimming above the ocean surface
        // even during steep dynamic-soaring banks
        const albWingDrop =
          (spec.halfSpan || 7.75) *
          (data.scale || 5.6) *
          Math.abs(Math.sin(wantBank));
        targetY = Math.max(targetY, waterLevel + albWingDrop + 4.0);
        break;
      }

      case 'duck': {
        // Brisk low-altitude wheeling orbit over marsh reeds or pond shallows
        const w = data.circleSpeed || 0.42;
        const R = data.circleRadius || 88;
        data.angle += w * dt;
        targetX = data.cx + Math.cos(data.angle) * R;
        targetZ = data.cz + Math.sin(data.angle) * R;
        targetY = data.cy + Math.sin(data.angle * 2 + data.flapPhase) * 3.5;
        const sign = Math.sign(w) || 1;
        const tangX = -Math.sin(data.angle) * sign;
        const tangZ = Math.cos(data.angle) * sign;
        wantYaw = Math.atan2(-tangX, -tangZ);
        wantPitch = 0.04;
        wantBank = sign * 0.36;
        break;
      }

      case 'plover': {
        // Nimble low-altitude shorebird wheeling with steep synchronized banks
        const w = data.circleSpeed || 0.68;
        const R = data.circleRadius || 52;
        data.angle += w * dt;
        targetX = data.cx + Math.cos(data.angle) * R;
        targetZ = data.cz + Math.sin(data.angle) * R;
        targetY = data.cy + Math.sin(data.angle * 2 + data.flapPhase) * 2.5;
        const sign = Math.sign(w) || 1;
        const tangX = -Math.sin(data.angle) * sign;
        const tangZ = Math.cos(data.angle) * sign;
        wantYaw = Math.atan2(-tangX, -tangZ);
        wantPitch = 0.03;
        wantBank = sign * 0.48;
        break;
      }

      case 'sparrow': {
        // Small low loop round the hedge or garden in bounding finch
        // flight: rise on a burst of wingbeats, dip with wings shut
        const w = data.circleSpeed || 1.05;
        const R = data.circleRadius || 32;
        data.angle += w * dt;
        targetX = data.cx + Math.cos(data.angle) * R;
        targetZ = data.cz + Math.sin(data.angle) * R;
        const flapDur = data.flapDuration ?? 0.36;
        const glideDur = data.soarDuration ?? 0.26;
        const cyc = data.wingCycleT || 0;
        const bound =
          cyc < flapDur
            ? -1 + (2 * cyc) / flapDur
            : 1 - (2 * (cyc - flapDur)) / glideDur;
        targetY = data.cy + bound * 1.3;
        data.wingFold =
          cyc > flapDur + 0.04 && cyc < flapDur + glideDur - 0.04 ? 0.8 : 0;
        const sign = Math.sign(w) || 1;
        const tangX = -Math.sin(data.angle) * sign;
        const tangZ = Math.cos(data.angle) * sign;
        wantYaw = Math.atan2(-tangX, -tangZ);
        wantPitch = 0.02;
        wantBank = sign * 0.4;
        break;
      }

      default:
        break;
    }

    // Flushed ground/marsh flocks eventually glide back down to their roost
    // once the player has flown well clear
    if (
      data.homeRoost &&
      data.state !== BIRD_STATES.FORAGE &&
      data.state !== BIRD_STATES.KITE
    ) {
      data.orbitTimeLeft = (data.orbitTimeLeft ?? 24) - dt;
      if (data.orbitTimeLeft <= 0) {
        let safeToLand = true;
        if (env.checkAircraft && env.aircraft && env.aircraft.active) {
          const adx = (data.roostX ?? targetX) - env.aircraft.x;
          const adz = (data.roostZ ?? targetZ) - env.aircraft.z;
          if (adx * adx + adz * adz < 240 * 240) {
            safeToLand = false;
            data.orbitTimeLeft = 8;
          }
        }
        if (safeToLand) {
          data.state = BIRD_STATES.SETTLE;
          data.settleStartX = targetX;
          data.settleStartY = targetY;
          data.settleStartZ = targetZ;
          data.settlePhase = 0;
          const distHome = Math.hypot(
            (data.roostX ?? targetX) - targetX,
            (data.roostZ ?? targetZ) - targetZ
          );
          data.settleDur = clamp(distHome / 28, 3.4, 6.8);
        }
      }
    }
  }

  // Apply non-migratory-goose evasion offset on top of nominal airborne trajectory
  if (!isMigratoryGoose && !inGroundCycle && evadeWeight > 0) {
    targetX += data.evadeOx;
    targetY = Math.max(waterLevel + 3, targetY + data.evadeOy);
    targetZ += data.evadeOz;
  }

  // Keep every bird above the ground and laterally clear of sheer cliffs: the
  // flight paths above orbit a centre point with water level as their floor,
  // but a coastal circle or canyon Lissajous can cross shores, hills, and sheer
  // rock walls. Probe underneath, ahead along velocity, and across both wingtips
  // so birds begin climbing smoothly before reaching a cliff face.
  const ground = env.getGround || env.getElev;
  let groundHere;
  let terrainPush = 0;
  const effScale = data.homeRoost
    ? (data.scale || 2.0) * (1 + 0.38 * (1 - (data.wingFold || 0)))
    : data.scale || 3.2;
  const wingR = (spec.halfSpan || 5.0) * effScale;

  if (ground) {
    const interval = env.floorProbeInterval || FLOOR_PROBE_INTERVAL;
    const slot = Math.floor(
      (env.elapsed || 0) / interval + (data.flapPhase || 0) / TAU
    );
    if (slot !== data.floorSlot) {
      data.floorSlot = slot;
      // Probe ahead along velocity, clamped so a first-frame or post-cull step
      // never projects hundreds of units onto a distant peak
      const probeLead = Math.max(FLOOR_PROBE_LEAD, interval * 1.4);
      let lx = 0;
      let lz = 0;
      if (wasInit && dt > 1e-4) {
        const lead = probeLead / dt;
        lx = (targetX - prevWorldX) * lead;
        lz = (targetZ - prevWorldZ) * lead;
        const lSq = lx * lx + lz * lz;
        if (lSq > 115 * 115) {
          const s = 115 / Math.sqrt(lSq);
          lx *= s;
          lz *= s;
        }
      }
      groundHere = ground(targetX, targetZ);
      let maxGround = Math.max(waterLevel, groundHere);
      const lSq = lx * lx + lz * lz;
      let rightX = Math.cos(data.yaw || 0);
      let rightZ = -Math.sin(data.yaw || 0);
      if (lSq > 1) {
        const lLen = Math.sqrt(lSq);
        rightX = -lz / lLen;
        rightZ = lx / lLen;
        const aheadElev = ground(targetX + lx, targetZ + lz);
        if (aheadElev > maxGround) maxGround = aheadElev;
        // Also check the midpoint on faster birds so narrow ridges and cliff
        // rims between current position and probeLead ahead are not stepped over
        if (lSq > 16 * 16) {
          const midElev = ground(targetX + lx * 0.5, targetZ + lz * 0.5);
          if (midElev > maxGround) maxGround = midElev;
        }
      }
      // Lateral wingtip probes so birds banking beside a sheer canyon wall or
      // cliff rim clear the rock with both wings
      const wingSpanProbe = wingR * 1.15;
      const rx = rightX * wingSpanProbe;
      const rz = rightZ * wingSpanProbe;
      const leftElev = ground(targetX - rx, targetZ - rz);
      if (leftElev > maxGround) maxGround = leftElev;
      const rightElev = ground(targetX + rx, targetZ + rz);
      if (rightElev > maxGround) maxGround = rightElev;
      if (maxGround > waterLevel + 2 && lSq > 16 * 16) {
        const midLeft = ground(
          targetX + lx * 0.5 - rx,
          targetZ + lz * 0.5 - rz
        );
        if (midLeft > maxGround) maxGround = midLeft;
        const midRight = ground(
          targetX + lx * 0.5 + rx,
          targetZ + lz * 0.5 + rz
        );
        if (midRight > maxGround) maxGround = midRight;
      }

      data.floorY = maxGround;
      // Height to keep above: clear of the land (scaled with wingspan so
      // banked wings never slice into slopes), or just over open water (where
      // a plunge-diver may touch the surface), blended across the shoreline
      const landClear = FLOOR_CLEARANCE + wingR * 0.55;
      const floorFor = Math.max(
        waterLevel + 1,
        data.floorY +
          landClear * smoothstep(data.floorY, waterLevel, waterLevel + 2)
      );
      data.floorFrom =
        data.floorTo === undefined ? floorFor : (data.floorAt ?? floorFor);
      data.floorTo = floorFor;
      data.floorT = 0;
    } else {
      data.floorT = (data.floorT || 0) + dt;
    }
    // Slide from the last reading to the new one over one probe interval,
    // so the floor moves continuously instead of stepping at each probe
    data.floorAt =
      data.floorTo === undefined
        ? waterLevel + 1
        : data.floorFrom +
          (data.floorTo - data.floorFrom) * clamp(data.floorT / interval, 0, 1);
    if (inGroundCycle) {
      data.floorSm = data.floorAt;
      data.floorVel = 0;
      const elevHere = groundHere ?? ground(targetX, targetZ);
      const minSurface = Math.max(waterLevel + 0.3, elevHere + 0.3);
      if (targetY < minSurface) targetY = minSurface;
    } else {
      const floorY = data.floorAt;
      if (data.type === 'goose' && !data.homeRoost) {
        // (migratory geese keep their own 250-unit climb; this only stops a cliff face)
        if (targetY < floorY) {
          terrainPush = floorY - targetY;
          targetY = floorY;
        }
      } else {
        // Follow the floor on a spring so a bird rides up over a ridge with
        // no jolts, then round the corner where its own path meets the floor
        // (only over land, so a plunge still reaches the water)
        if (data.floorSm === undefined) {
          data.floorSm = Math.min(targetY, floorY);
          data.floorVel = 0;
        }
        const floorSm = springTo(
          data,
          'floorSm',
          'floorVel',
          floorY,
          FLOOR_FOLLOW_OMEGA,
          dt
        );
        const round = 10 * smoothstep(floorSm, waterLevel + 1, waterLevel + 7);
        const pathY = targetY;
        targetY = smoothMax(targetY, floorSm, round);
        terrainPush = Math.max(0, targetY - pathY);

        // An orbit that runs into a hill or canyon cliff keeps getting pushed
        // up its face; raise the whole orbit smoothly so after climbing over
        // the rim the bird wheels cleanly above it instead of hitting the wall
        // every lap
        if (data.cy !== undefined && terrainPush > 1) {
          const raise = terrainPush * ORBIT_CIRCLE_RAISE * dt;
          data.cy += raise;
          if (data.type === 'hawk') {
            if (data.homeY !== undefined) data.homeY += raise;
            if (data.thermalTop !== undefined) data.thermalTop += raise;
          }
        }

        // Smoothly cushion against the actual ground directly under the bird
        // and its wingspan (never clamp to lookahead floorTo, which steps on
        // rising slopes)
        if (targetY < data.floorTo + 32) {
          if (groundHere === undefined) {
            groundHere = ground(targetX, targetZ);
          }
          const landBlend = smoothstep(groundHere, waterLevel, waterLevel + 2);
          const wingDrop =
            wingR * Math.min(0.6, Math.abs(Math.sin(data.bank || 0)));
          const hardFloor = Math.max(
            waterLevel + 1,
            groundHere + (2.5 + wingDrop) * landBlend
          );
          const k =
            6 * landBlend * (1 - smoothstep(targetY - hardFloor, 10, 26));
          targetY = smoothMax(targetY, hardFloor, k);
        }
      }
    }
  }

  // Ease the height through hand-overs between flight paths (each path is
  // smooth, but the next one starts a few metres off) with realistic vertical
  // rate bounds so sheer cliffs and flush handovers never teleport in 1 frame.
  data.pathY = targetY;
  if (data.state === BIRD_STATES.ROOST || data.state === BIRD_STATES.SETTLE) {
    data.ySm = targetY;
    data.yVel = 0;
  } else if (data.state === BIRD_STATES.FLUSH) {
    data.ySm = targetY;
    data.yVel = dt > 1e-4 ? clamp((targetY - prevRenderedY) / dt, -30, 35) : 0;
  } else if (data.ySm === undefined || !(data.ySm === data.ySm)) {
    // First frame: start where the path is
    data.ySm = targetY;
    data.yVel = 0;
  } else {
    const prevSm = data.ySm;
    let nextY = springTo(data, 'ySm', 'yVel', targetY, HEIGHT_FOLLOW_OMEGA, dt);
    // Bound aerodynamic climb/sink rate except when hard terrain clearance
    // directly underfoot requires lifting clear of the mesh
    const isDiving =
      data.state === BIRD_STATES.FORAGE &&
      (data.type === 'seagull' ||
        data.type === 'pelican' ||
        data.type === 'hawk');
    const maxUpStep = 44 * dt;
    const maxDownStep = (isDiving ? 78 : 48) * dt;
    const dySm = nextY - prevSm;
    if (dySm > maxUpStep) {
      nextY = prevSm + maxUpStep;
      data.ySm = nextY;
      data.yVel = Math.min(data.yVel, 44);
    } else if (dySm < -maxDownStep) {
      nextY = prevSm - maxDownStep;
      data.ySm = nextY;
      data.yVel = Math.max(data.yVel, isDiving ? -78 : -48);
    }
    targetY = nextY;

    // Keep the final rendered height smoothly above actual ground under the
    // bird, with a smoothMax band that vanishes cleanly above +26 u clearance
    if (data.floorTo !== undefined && ground && targetY < data.floorTo + 32) {
      if (groundHere === undefined) {
        groundHere = ground(targetX, targetZ);
      }
      const landBlend = smoothstep(groundHere, waterLevel, waterLevel + 2);
      const wingDrop =
        wingR * Math.min(0.6, Math.abs(Math.sin(data.bank || 0)));
      const hardFloor = Math.max(
        waterLevel + 1,
        groundHere + (2.5 + wingDrop) * landBlend
      );
      const k = 6 * landBlend * (1 - smoothstep(targetY - hardFloor, 10, 26));
      targetY = smoothMax(targetY, hardFloor, k);
      if (data.ySm < hardFloor - 6) {
        data.ySm = hardFloor - 6;
        data.yVel = Math.max(0, data.yVel);
      }
      if (data.cy !== undefined && hardFloor + 12 > data.cy) {
        data.cy = easeToward(data.cy, hardFloor + 18, 4.0, dt);
      }
    }
  }

  // Align airborne pitch & yaw to the bird's ACTUAL post-terrain/post-evasion
  // 3D flight velocity so birds never elevator-climb cliffs horizontally, fly
  // backwards during hawk glides, crab sideways on evades, or fall belly-first
  // during plunge dives.
  const isPelicanFloat =
    data.type === 'pelican' &&
    data.state === BIRD_STATES.FORAGE &&
    (data.divePhase || 0) >= 0.44 &&
    (data.divePhase || 0) <= 0.74;
  const isPlayRoll = data.type === 'raven' && data.state === BIRD_STATES.PLAY;
  const inSettleFlare =
    data.state === BIRD_STATES.SETTLE && (data.settlePhase || 0) > 0.72;

  let actualVy = 0;
  if (
    wasInit &&
    dt > 1e-4 &&
    data.state !== BIRD_STATES.ROOST &&
    data.state !== BIRD_STATES.KITE &&
    !isPelicanFloat
  ) {
    const vx = (targetX - prevWorldX) / dt;
    const vy = (targetY - prevRenderedY) / dt;
    const vz = (targetZ - prevWorldZ) / dt;
    const hSpd = Math.hypot(vx, vz);
    const spd = Math.hypot(hSpd, vy);
    actualVy = vy;

    if (!inSettleFlare && spd > 5.0) {
      const pathPitch = clamp(Math.atan2(vy, Math.max(1.5, hSpd)), -1.18, 1.05);
      const pitchBlend = smoothstep(spd, 5.0, 10.0);
      wantPitch = wantPitch + (pathPitch - wantPitch) * pitchBlend;
    }

    if (!inSettleFlare && hSpd > 2.5 && data.state !== BIRD_STATES.FLUSH) {
      const pathYaw = Math.atan2(-vx, -vz);
      const yawBlend = smoothstep(hSpd, 2.5, 5.5);
      wantYaw = lerpAngle(wantYaw, pathYaw, yawBlend);
      if (evadeWeight > 0.05 && !isMigratoryGoose && !isPlayRoll) {
        const turnDelta = wrapAngle(pathYaw - data.yaw);
        const evadeBank = clamp(-turnDelta * 1.4, -0.78, 0.78);
        wantBank = wantBank + (evadeBank - wantBank) * evadeWeight;
      }
    }
  }

  // Level out steep banks while climbing closely over a cliff or ridge rim,
  // or skimming low above water/ground, so wingtips stay clear of the surface
  if (!isPlayRoll && terrainPush > 2.0) {
    wantBank /= 1 + (terrainPush - 2.0) * 0.09;
  }
  if (!isPlayRoll && !inGroundCycle && wingR > 1) {
    const surfaceRef = Math.max(waterLevel, groundHere ?? waterLevel);
    const lowMargin = targetY - surfaceRef - 2.2;
    if (lowMargin < wingR * 0.78) {
      const maxSin = clamp(lowMargin / wingR, 0, 1);
      const maxSafeBank = Math.asin(maxSin);
      wantBank = clamp(wantBank, -maxSafeBank, maxSafeBank);
    }
  }

  data.terrainClimbing = terrainPush > 2.5 || actualVy > 15;

  // Smoothly filter attitude angles with realistic angular-rate caps (skip
  // bank clamp during raven 360 roll)
  const attEase = (12.0 * dt) / (1 + 12.0 * dt);
  if (!wasInit) {
    data.yaw = wantYaw;
    data.pitch = wantPitch;
    data.bank = isPlayRoll ? wantBank : wantBank + data.wakeRoll;
  } else {
    const maxYawStep = (data.type === 'swallow' ? 4.1 : 3.8) * dt;
    const maxPitchStep = 3.2 * dt;
    const maxBankStep = 4.6 * dt;
    const dYaw = clamp(
      wrapAngle(wantYaw - data.yaw) * attEase,
      -maxYawStep,
      maxYawStep
    );
    data.yaw = wrapAngle(data.yaw + dYaw);
    const dPitch = clamp(
      (wantPitch - data.pitch) * attEase,
      -maxPitchStep,
      maxPitchStep
    );
    data.pitch += dPitch;
    if (isPlayRoll) {
      data.bank = wantBank + data.wakeRoll;
    } else {
      const dBank = clamp(
        wrapAngle(wantBank + data.wakeRoll - data.bank) * attEase,
        -maxBankStep,
        maxBankStep
      );
      data.bank = wrapAngle(data.bank + dBank);
    }
  }

  out.x = targetX;
  out.y = targetY;
  out.z = targetZ;
  out.pitch = data.pitch;
  out.yaw = data.yaw;
  out.bank = data.bank;
  out.wingFold = data.wingFold;
  out.flap = stepWingKinematics(data, spec, dt);
  return out;
}
