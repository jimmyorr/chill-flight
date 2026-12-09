// --- ANIMATION AUDIT CORE (SHARED BY CLI AUDITOR & BROWSER ANIMATION LAB) ---
// Pure JS kinematic analyzer, deterministic scenario factory, synthetic terrain
// testbeds, and anomaly scorer with zero DOM or Three.js dependencies.
// Designed birds-first (all 10 species + morphs), with an extensible actor
// registry so ocean wildlife (whales, dolphins) and animated props plug in next.

import {BIRD_SPECIES, BIRD_STATES, wrapAngle} from '../birds-logic.js';
import {
  DOLPHIN_SCALE,
  POD_DURATION,
  WHALE_DURATION,
  evaluateWhalePose,
  stepDolphinPose,
} from '../wildlife-logic.js';

const RAD2DEG = 180 / Math.PI;
const TAU = Math.PI * 2;

export const DEFAULT_WATER_LEVEL = 40;

// Category registry for Animation Lab & audit suites.
export const ACTOR_CATEGORIES = [
  {id: 'birds', label: 'Birds (10 species)', enabled: true},
  {id: 'wildlife', label: 'Ocean wildlife', enabled: true},
  {id: 'props', label: 'World props', enabled: true},
];

export const WILDLIFE_CATALOG = [
  {
    key: 'whale',
    label: 'Humpback whale',
    duration: WHALE_DURATION,
    camDist: 72,
    scenarios: ['sighting'],
  },
  {
    key: 'dolphin_pod',
    label: 'Bottlenose dolphin pod',
    duration: POD_DURATION,
    camDist: 44,
    scenarios: ['pod_swim'],
  },
];

export const PROP_CATALOG = [
  {
    key: 'windsock',
    label: 'Airport windsock',
    camDist: 26,
    targetY: 8,
  },
  {
    key: 'ferris_wheel',
    label: 'Ferris wheel',
    camDist: 145,
    targetY: 42,
  },
  {
    key: 'millbrook',
    label: 'Millbrook wind-spinner',
    camDist: 145,
    targetY: 44,
  },
  {
    key: 'oakridge',
    label: 'Oakridge clock tower',
    camDist: 135,
    targetY: 38,
  },
  {
    key: 'clearwater',
    label: 'Clearwater fountain',
    camDist: 150,
    targetY: 38,
  },
  {
    key: 'westgate',
    label: 'Westgate moored airship',
    camDist: 175,
    targetY: 62,
  },
  {
    key: 'redstone',
    label: 'Redstone mine headframe',
    camDist: 140,
    targetY: 42,
  },
  {
    key: 'stone_windmill',
    label: 'Farm stone windmill',
    camDist: 75,
    targetY: 22,
  },
];

export const WILDLIFE_CATALOG_BY_KEY = Object.fromEntries(
  WILDLIFE_CATALOG.map((e) => [e.key, e])
);
export const PROP_CATALOG_BY_KEY = Object.fromEntries(
  PROP_CATALOG.map((e) => [e.key, e])
);

// Audits a full humpback whale sighting cycle for smooth surfacing/dive pitch,
// finite positions, non-frozen surface bob, and accurate fluke water-crossing.
export function auditWhaleCycle(waterLevel = DEFAULT_WATER_LEVEL) {
  const dt = 1 / 60;
  const steps = Math.round(WHALE_DURATION / dt);
  const pose = {};
  let prev = null;
  let maxPitchRateDeg = 0;
  let maxVertSpeed = 0;
  let peakFlukeAboveWater = -Infinity;
  let flukeCrossedDown = false;
  let flukeSplashAt = -1;
  let nanCount = 0;

  for (let f = 0; f <= steps; f++) {
    const t = f * dt;
    evaluateWhalePose(t, 0, 0, 0, 1, waterLevel, pose);
    if (
      !Number.isFinite(pose.x) ||
      !Number.isFinite(pose.y) ||
      !Number.isFinite(pose.pitch)
    ) {
      nanCount++;
      continue;
    }
    const flukeClear = pose.flukeY - waterLevel;
    if (flukeClear > peakFlukeAboveWater) peakFlukeAboveWater = flukeClear;
    if (
      t > 6.0 &&
      peakFlukeAboveWater > 1.5 &&
      !flukeCrossedDown &&
      flukeClear <= 0.5
    ) {
      flukeCrossedDown = true;
      flukeSplashAt = t;
    }
    if (prev) {
      const pRate = (Math.abs(pose.pitch - prev.pitch) / dt) * RAD2DEG;
      const vy = Math.abs(pose.y - prev.y) / dt;
      if (pRate > maxPitchRateDeg) maxPitchRateDeg = pRate;
      if (vy > maxVertSpeed) maxVertSpeed = vy;
    }
    prev = {y: pose.y, pitch: pose.pitch};
  }
  return {
    nanCount,
    maxPitchRateDeg,
    maxVertSpeed,
    peakFlukeAboveWater,
    flukeCrossedDown,
    flukeSplashAt,
  };
}

// Audits a full 5-dolphin pod sighting for smooth leap pitch (zero +/-59 deg
// entry/exit snaps), surface-accurate breach/re-entry splashes, and clean dive.
export function auditDolphinPodCycle(waterLevel = DEFAULT_WATER_LEVEL) {
  const dt = 1 / 60;
  const steps = Math.round(POD_DURATION / dt);
  const pod = {startX: 0, startZ: 0, dirX: 0, dirZ: 1};
  let seed = 12345;
  const detRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const dolphins = Array.from({length: 5}, (_, i) => ({
    along: (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 7,
    across: (i % 2 ? 1 : -1) * 6,
    nextLeap: 1.5 + i * 0.45,
    leap: -1,
    pitch: 0,
    beat: i * 1.1,
  }));
  const prevs = dolphins.map(() => null);
  const pose = {};

  let maxPitchRateDeg = 0;
  let maxVertJump = 0;
  let totalSplashes = 0;
  let underwaterSplashes = 0;
  let peakLeapAboveWater = -Infinity;
  let nanCount = 0;

  for (let f = 0; f <= steps; f++) {
    const t = f * dt;
    for (let i = 0; i < dolphins.length; i++) {
      stepDolphinPose(dolphins[i], i, pod, t, dt, waterLevel, detRand, pose);
      if (
        !Number.isFinite(pose.x) ||
        !Number.isFinite(pose.y) ||
        !Number.isFinite(pose.pitch)
      ) {
        nanCount++;
        continue;
      }
      const above = pose.y - waterLevel;
      if (above > peakLeapAboveWater) peakLeapAboveWater = above;
      if (pose.splashScale > 0) {
        totalSplashes++;
        if (Math.abs(above) > 1.8 * DOLPHIN_SCALE) {
          underwaterSplashes++;
        }
      }
      if (prevs[i]) {
        const pRate = (Math.abs(pose.pitch - prevs[i].pitch) / dt) * RAD2DEG;
        const dy = Math.abs(pose.y - prevs[i].y);
        if (pRate > maxPitchRateDeg) maxPitchRateDeg = pRate;
        if (dy > maxVertJump) maxVertJump = dy;
      }
      prevs[i] = {y: pose.y, pitch: pose.pitch};
    }
  }
  return {
    nanCount,
    maxPitchRateDeg,
    maxVertJump,
    totalSplashes,
    underwaterSplashes,
    peakLeapAboveWater,
  };
}

// Per-rig bird catalog: exact model-space half-wingspan (from bird-models.js),
// flight envelopes, supported states, and camera framing defaults.
export const BIRD_CATALOG = [
  {
    key: 'goose',
    type: 'goose',
    variant: 0,
    label: 'Canada goose',
    halfSpan: 5.9,
    bodyLength: 4.5,
    defaultScale: 3.5,
    minSpeed: 18,
    maxSpeed: 88,
    maxClimbRate: 38,
    maxSinkRate: 38,
    maxBankDeg: 58,
    hasRoost: true,
    camDist: 56,
    scenarios: ['natural', 'goose_skein', 'roost_flush', 'evade', 'cliff_wall'],
  },
  {
    key: 'hawk',
    type: 'hawk',
    variant: 0,
    label: 'Red-tailed hawk',
    halfSpan: 5.35,
    bodyLength: 3.4,
    defaultScale: 4.1,
    minSpeed: 12,
    maxSpeed: 92,
    maxClimbRate: 42,
    maxSinkRate: 78,
    maxBankDeg: 55,
    hasRoost: false,
    camDist: 58,
    scenarios: ['natural', 'thermal_stoop', 'evade', 'cliff_wall'],
  },
  {
    key: 'seagull',
    type: 'seagull',
    variant: 0,
    label: 'Coastal seagull',
    halfSpan: 5.05,
    bodyLength: 2.8,
    defaultScale: 3.0,
    minSpeed: 8,
    maxSpeed: 76,
    maxClimbRate: 42,
    maxSinkRate: 85,
    maxBankDeg: 55,
    hasRoost: true,
    camDist: 44,
    scenarios: ['natural', 'kite_dive', 'roost_flush', 'evade', 'cliff_wall'],
  },
  {
    key: 'heron',
    type: 'heron',
    variant: 0,
    label: 'Great blue heron',
    halfSpan: 5.85,
    bodyLength: 4.2,
    defaultScale: 3.9,
    minSpeed: 8,
    maxSpeed: 64,
    maxClimbRate: 32,
    maxSinkRate: 34,
    maxBankDeg: 45,
    hasRoost: true,
    camDist: 58,
    scenarios: ['natural', 'skim_cruise', 'roost_flush', 'evade'],
  },
  {
    key: 'egret',
    type: 'heron',
    variant: 1,
    label: 'Great white egret',
    halfSpan: 5.85,
    bodyLength: 4.2,
    defaultScale: 3.9,
    minSpeed: 8,
    maxSpeed: 64,
    maxClimbRate: 32,
    maxSinkRate: 34,
    maxBankDeg: 45,
    hasRoost: true,
    camDist: 58,
    scenarios: ['natural', 'skim_cruise', 'roost_flush', 'evade'],
  },
  {
    key: 'pelican',
    type: 'pelican',
    variant: 0,
    label: 'Brown pelican',
    halfSpan: 5.95,
    bodyLength: 4.1,
    defaultScale: 4.1,
    minSpeed: 10,
    maxSpeed: 78,
    maxClimbRate: 40,
    maxSinkRate: 85,
    maxBankDeg: 52,
    hasRoost: false,
    camDist: 62,
    scenarios: ['natural', 'pelican_plunge', 'evade', 'cliff_wall'],
  },
  {
    key: 'swallow',
    type: 'swallow',
    variant: 0,
    label: 'Barn swallow',
    halfSpan: 4.15,
    bodyLength: 2.2,
    defaultScale: 1.75,
    minSpeed: 14,
    maxSpeed: 120,
    maxClimbRate: 48,
    maxSinkRate: 52,
    maxBankDeg: 68,
    hasRoost: false,
    camDist: 26,
    scenarios: ['natural', 'cliff_wall', 'alpine_slope', 'evade'],
  },
  {
    key: 'raven',
    type: 'raven',
    variant: 0,
    label: 'Cliff raven',
    halfSpan: 5.15,
    bodyLength: 3.1,
    defaultScale: 3.9,
    minSpeed: 12,
    maxSpeed: 92,
    maxClimbRate: 45,
    maxSinkRate: 50,
    maxBankDeg: 65,
    hasRoost: false,
    camDist: 52,
    scenarios: [
      'natural',
      'barrel_roll',
      'cliff_wall',
      'alpine_slope',
      'evade',
    ],
  },
  {
    key: 'albatross',
    type: 'albatross',
    variant: 0,
    label: 'Wandering albatross',
    halfSpan: 7.75,
    bodyLength: 4.2,
    defaultScale: 5.6,
    minSpeed: 22,
    maxSpeed: 115,
    maxClimbRate: 42,
    maxSinkRate: 45,
    maxBankDeg: 62,
    hasRoost: false,
    camDist: 96,
    scenarios: ['natural', 'evade'],
  },
  {
    key: 'duck',
    type: 'duck',
    variant: 0,
    label: 'Mallard drake',
    halfSpan: 4.8,
    bodyLength: 2.6,
    defaultScale: 2.6,
    minSpeed: 14,
    maxSpeed: 84,
    maxClimbRate: 36,
    maxSinkRate: 38,
    maxBankDeg: 55,
    hasRoost: true,
    camDist: 34,
    scenarios: ['natural', 'roost_flush', 'evade'],
  },
  {
    key: 'duck_hen',
    type: 'duck',
    variant: 1,
    label: 'Mallard hen',
    halfSpan: 4.8,
    bodyLength: 2.6,
    defaultScale: 2.6,
    minSpeed: 14,
    maxSpeed: 84,
    maxClimbRate: 36,
    maxSinkRate: 38,
    maxBankDeg: 55,
    hasRoost: true,
    camDist: 34,
    scenarios: ['natural', 'roost_flush', 'evade'],
  },
  {
    key: 'plover',
    type: 'plover',
    variant: 0,
    label: 'Piping plover',
    halfSpan: 4.15,
    bodyLength: 1.9,
    defaultScale: 1.4,
    minSpeed: 12,
    maxSpeed: 76,
    maxClimbRate: 34,
    maxSinkRate: 36,
    maxBankDeg: 60,
    hasRoost: true,
    camDist: 20,
    scenarios: ['natural', 'roost_flush', 'evade'],
  },
];

export const BIRD_CATALOG_BY_KEY = Object.fromEntries(
  BIRD_CATALOG.map((entry) => [entry.key, entry])
);

export function getBirdCatalogEntry(type, variant = 0) {
  if (type === 'heron' && variant === 1) return BIRD_CATALOG_BY_KEY.egret;
  if (type === 'duck' && variant === 1) return BIRD_CATALOG_BY_KEY.duck_hen;
  return BIRD_CATALOG_BY_KEY[type] || BIRD_CATALOG_BY_KEY.seagull;
}

export const SCENARIO_LABELS = {
  natural: 'Natural flight cycle',
  goose_skein: 'Curved V-skein flock',
  thermal_stoop: 'Thermal climb & stoop',
  kite_dive: 'Upwind kite & plunge dive',
  skim_cruise: 'Marsh skim & cruise patrol',
  pelican_plunge: 'Skim, soar & plunge-fish',
  barrel_roll: 'Ridge lift & 360 barrel roll',
  roost_flush: 'Roost, flush & settle cycle',
  evade: 'Aircraft close pass & wake roll',
  cliff_wall: 'Sheer canyon cliff wall',
  alpine_slope: 'Steep alpine ridge climb',
};

// Synthetic terrain testbeds (usable in both Node audits and browser Animation Lab).
export const TESTBED_TERRAINS = {
  open_sky: {
    id: 'open_sky',
    label: 'Open sea (flat)',
    waterLevel: DEFAULT_WATER_LEVEL,
    getElev: () => DEFAULT_WATER_LEVEL - 12,
  },
  canyon_cliff: {
    id: 'canyon_cliff',
    label: 'Sheer canyon cliff',
    waterLevel: DEFAULT_WATER_LEVEL,
    // Valley floor around y = 46 on x < 18, rising via a near-vertical red-rock
    // wall (+210 units over ~18 horizontal units) mimicking desert canyon waterfalls.
    getElev: (x, z) => {
      const wallEdge = 18 + Math.sin(z * 0.015) * 10;
      const t = 1 / (1 + Math.exp(-(x - wallEdge) * 0.28));
      const gentleFloor = 46 + Math.sin(z * 0.02) * 3;
      return gentleFloor + t * 210;
    },
  },
  alpine_ridge: {
    id: 'alpine_ridge',
    label: 'Steep alpine ridge',
    waterLevel: DEFAULT_WATER_LEVEL,
    getElev: (x, z) =>
      90 + 230 * Math.exp(-((x * x + (z - 70) * (z - 70)) / (135 * 135))),
  },
  shoreline: {
    id: 'shoreline',
    label: 'Beach & coastal bluff',
    waterLevel: DEFAULT_WATER_LEVEL,
    getElev: (x) => {
      if (x < -10) return DEFAULT_WATER_LEVEL - 8;
      if (x < 35) return DEFAULT_WATER_LEVEL + (x + 10) * 0.14;
      return DEFAULT_WATER_LEVEL + 6.3 + Math.min(85, (x - 35) * 0.85);
    },
  },
  marsh: {
    id: 'marsh',
    label: 'Marsh shallows & banks',
    waterLevel: DEFAULT_WATER_LEVEL,
    getElev: (x, z) => {
      const bank = Math.sin(x * 0.025) * Math.cos(z * 0.025);
      return DEFAULT_WATER_LEVEL - 0.8 + (bank > 0.35 ? (bank - 0.35) * 6 : 0);
    },
  },
};

export function formatWorldCoords(x, z) {
  const lon = x / 5000;
  const lat = -z / 5000;
  const lonDir = lon >= 0 ? 'East' : 'West';
  const latDir = lat >= 0 ? 'North' : 'South';
  return (
    `X=${Math.round(x)}, Z=${Math.round(z)} ` +
    `(${Math.abs(lon).toFixed(2)} ${lonDir}, ${Math.abs(lat).toFixed(2)} ${latDir})`
  );
}

// Builds a deterministic bird (or small flock) + terrain + scripted aircraft config
// for any species and scenario preset.
export function createBirdScenario(
  speciesKey,
  scenarioId = 'natural',
  opts = {}
) {
  const entry = BIRD_CATALOG_BY_KEY[speciesKey] || BIRD_CATALOG_BY_KEY.seagull;
  const type = entry.type;
  const variant = entry.variant;
  const waterLevel = opts.waterLevel ?? DEFAULT_WATER_LEVEL;
  const scale = opts.scale ?? entry.defaultScale;

  let terrainId = opts.terrainId || 'open_sky';
  if (!opts.terrainId) {
    if (scenarioId === 'cliff_wall') terrainId = 'canyon_cliff';
    else if (scenarioId === 'alpine_slope') terrainId = 'alpine_ridge';
    else if (
      scenarioId === 'roost_flush' &&
      (type === 'plover' || type === 'seagull')
    ) {
      terrainId = 'shoreline';
    } else if (
      scenarioId === 'roost_flush' &&
      (type === 'duck' || type === 'heron')
    ) {
      terrainId = 'marsh';
    } else if (scenarioId === 'skim_cruise') {
      terrainId = 'marsh';
    }
  }
  const terrain = TESTBED_TERRAINS[terrainId] || TESTBED_TERRAINS.open_sky;

  const birds = [];
  let aircraftScript = null;

  if (scenarioId === 'goose_skein' && type === 'goose') {
    const baseY = waterLevel + 260;
    const baseRotY = 0;
    const spacing = 22;
    const latRatio = 0.78;
    const curveAmp = 0.34;
    const curveFreq = 0.09;
    const curvePhase = 0.4;
    for (let i = 0; i < 7; i++) {
      const row = i === 0 ? 0 : Math.ceil(i / 2);
      const side = i === 0 ? 0 : i % 2 === 1 ? 1 : -1;
      const offRight = side * row * spacing * latRatio;
      const offBack = row * spacing;
      const slotUp = row * 1.4;
      birds.push({
        type: 'goose',
        variant: 0,
        flockId: 101,
        scale: 3.45 + (i % 3) * 0.08,
        x: offRight,
        y: baseY + slotUp,
        z: offBack,
        leaderX: 0,
        leaderY: baseY,
        leaderZ: 0,
        slotRight: offRight,
        slotBack: offBack,
        slotUp,
        slotWorldX: offRight,
        slotWorldZ: offBack,
        baseRotY,
        rotY: baseRotY,
        curveAmp,
        curveFreq,
        curvePhase,
        driftSeed: i * 1.37,
        driftAmp: 1.0,
        isStraggler: i === 6,
        speed: 56,
        row,
        flapPhase: -row * 0.55,
        flapSpeed: 6.0,
        flapDuration: row === 0 ? 1000 : 5.4,
        soarDuration: row === 0 ? 0 : 1.7,
        wingCycleT: i * 0.9,
        weatherSeed: 0.9,
      });
    }
  } else if (scenarioId === 'roost_flush' && entry.hasRoost) {
    const isWaterRoost = type === 'duck';
    const roostX = type === 'plover' || type === 'seagull' ? 6 : 0;
    const roostZ = 0;
    const ground = terrain.getElev(roostX, roostZ);
    const roostClear =
      type === 'heron' ? 2.15 * 2.0 : isWaterRoost ? 0.36 : 0.62;
    const roostY = isWaterRoost
      ? waterLevel + roostClear
      : Math.max(waterLevel + 0.3, ground) + roostClear;
    const roostScale =
      type === 'duck'
        ? 1.7
        : type === 'heron'
          ? 2.0
          : type === 'plover'
            ? 1.35
            : 2.2;
    birds.push({
      type,
      variant,
      scale: roostScale,
      homeRoost: true,
      state: BIRD_STATES.ROOST,
      wingFold: 1,
      x: roostX,
      y: roostY,
      z: roostZ,
      roostX,
      roostY,
      roostZ,
      roostClear,
      roostWater: isWaterRoost,
      roostYaw: 0.4,
      rotY: 0.4,
      shoreTangX: 0,
      shoreTangZ: 1,
      shoreUpX: 1,
      shoreUpZ: 0,
      idleSeed: 1.1,
      flushDelay: 0,
      scatterAngle: 0.15,
      cx: roostX,
      cy: roostY + 42,
      cz: roostZ,
      circleRadius: type === 'plover' ? 52 : 82,
      circleSpeed: type === 'plover' ? 0.66 : 0.42,
      patrolRadius: 140,
      speed: 30,
      angle: 0.4,
      flapPhase: 0.5,
      flapSpeed: BIRD_SPECIES[type].flapSpeed,
      flapDuration: 3.0,
      soarDuration: 2.0,
      stateTimer: 12,
      nextForageWait: 20,
      orbitTimeLeft: 9,
      weatherSeed: 0.9,
    });
    // Scripted aircraft buzzes the roost at t = 2.5s to trigger FLUSH -> orbit -> SETTLE.
    aircraftScript = {
      triggerAt: 2.5,
      duration: 2.2,
      startX: roostX - 240,
      startY: roostY + 26,
      startZ: roostZ + 12,
      vx: 220,
      vy: 0,
      vz: 0,
      isJet: false,
    };
  } else {
    const baseGround = Math.max(waterLevel, terrain.getElev(0, 0));
    const bird = buildAirborneBird(
      type,
      variant,
      scale,
      baseGround,
      waterLevel,
      scenarioId
    );
    birds.push(bird);
    if (scenarioId === 'evade') {
      aircraftScript = {
        triggerAt: 2.0,
        duration: 2.4,
        followBird: true,
        offsetX: -180,
        offsetY: 8,
        offsetZ: 10,
        vx: 190,
        vy: 0,
        vz: 0,
        isJet: false,
      };
    }
  }

  return {
    speciesKey: entry.key,
    scenarioId,
    terrain,
    birds,
    aircraftScript,
    windDirX: 0.8,
    windDirZ: 0.6,
    windStrength: opts.windStrength ?? 1.0,
  };
}

function buildAirborneBird(
  type,
  variant,
  scale,
  baseGround,
  waterLevel,
  scenarioId
) {
  const spec = BIRD_SPECIES[type] || BIRD_SPECIES.seagull;
  const cliffMode = scenarioId === 'cliff_wall';
  const alpineMode = scenarioId === 'alpine_slope';
  const lowY = cliffMode
    ? waterLevel + 52
    : alpineMode
      ? baseGround + 35
      : baseGround + 80;

  switch (type) {
    case 'goose':
      return {
        type: 'goose',
        variant: 0,
        flockId: 1,
        scale,
        x: cliffMode ? -120 : 0,
        y: cliffMode ? waterLevel + 120 : waterLevel + 250,
        z: 0,
        leaderX: cliffMode ? -120 : 0,
        leaderY: cliffMode ? waterLevel + 120 : waterLevel + 250,
        leaderZ: 0,
        slotRight: 0,
        slotBack: 0,
        slotUp: 0,
        slotWorldX: 0,
        slotWorldZ: 0,
        baseRotY: cliffMode ? -Math.PI * 0.5 : 0,
        rotY: cliffMode ? -Math.PI * 0.5 : 0,
        curveAmp: cliffMode ? 0 : 0.3,
        curveFreq: 0.08,
        curvePhase: 0.5,
        driftSeed: 0.9,
        driftAmp: 1.0,
        speed: 55,
        row: 0,
        flapPhase: 0,
        flapSpeed: spec.flapSpeed,
        flapDuration: 6.0,
        soarDuration: 1.8,
        weatherSeed: 0.9,
      };

    case 'hawk': {
      const cy = cliffMode ? waterLevel + 95 : baseGround + 170;
      return {
        type: 'hawk',
        variant: 0,
        scale,
        x: 110,
        y: cy,
        z: 0,
        cx: 0,
        cy,
        cz: 0,
        homeX: 0,
        homeY: cy,
        homeZ: 0,
        circleSpeed: 0.38,
        circleRadius: 110,
        thermalTop: scenarioId === 'thermal_stoop' ? cy + 20 : cy + 90,
        climbRate: 9,
        angle: 0,
        flapPhase: 0.4,
        flapSpeed: spec.flapSpeed,
        flapDuration: 2.5,
        soarDuration: 6.0,
        nextStoopWait: scenarioId === 'thermal_stoop' ? 0.5 : 30,
        weatherSeed: 0.9,
      };
    }

    case 'seagull': {
      const cy = cliffMode ? waterLevel + 72 : waterLevel + 85;
      return {
        type: 'seagull',
        variant: 0,
        scale,
        x: 56,
        y: cy,
        z: 0,
        cx: 0,
        cy,
        cz: 0,
        speed: 28,
        circleSpeed: 0.48,
        circleRadius: 56,
        angle: 0,
        flapPhase: 0.8,
        flapSpeed: spec.flapSpeed,
        flapDuration: 2.6,
        soarDuration: 4.0,
        stateTimer: scenarioId === 'kite_dive' ? 0.6 : 10,
        nextForageWait: scenarioId === 'kite_dive' ? 3.0 : 16,
        weatherSeed: 0.9,
      };
    }

    case 'heron':
      return {
        type: 'heron',
        variant,
        scale,
        state:
          scenarioId === 'skim_cruise' ? BIRD_STATES.SKIM : BIRD_STATES.CRUISE,
        x: 0,
        y: waterLevel + 24,
        z: 0,
        cx: 0,
        cy: waterLevel + 24,
        cz: 0,
        patrolRadius: 145,
        rotY: 0.2,
        speed: 22,
        angle: 0,
        flapPhase: 0.2,
        flapSpeed: spec.flapSpeed,
        flapDuration: 6.5,
        soarDuration: 3.0,
        stateTimer: scenarioId === 'skim_cruise' ? 4.5 : 8.5,
        weatherSeed: 0.9,
      };

    case 'pelican': {
      const plunge = scenarioId === 'pelican_plunge';
      return {
        type: 'pelican',
        variant: 0,
        scale,
        state: plunge ? BIRD_STATES.SOAR : BIRD_STATES.SKIM,
        x: 85,
        y: waterLevel + (plunge ? 66 : 12),
        z: 0,
        cx: 0,
        cy: waterLevel + 45,
        cz: 0,
        circleRadius: 85,
        circleSpeed: 0.34,
        angle: 0,
        skimOffset: 10,
        soarOffset: 68,
        flapPhase: 0.3,
        flapSpeed: spec.flapSpeed,
        flapDuration: 3.2,
        soarDuration: 5.0,
        stateTimer: plunge ? 1.2 : 6.0,
        nextForageWait: plunge ? 4.0 : 18,
        weatherSeed: 0.9,
      };
    }

    case 'swallow':
      return {
        type: 'swallow',
        variant: 0,
        scale,
        x: 52,
        y: lowY,
        z: 0,
        cx: 0,
        cy: lowY,
        cz: 0,
        orbitA: 56,
        orbitB: 40,
        orbitRot: 0.2,
        angle: 0.1,
        dartSpeed: 1.1,
        jinkFreq: 3.1,
        jinkPhase: 0.4,
        flapPhase: 0.5,
        flapSpeed: spec.flapSpeed,
        flapDuration: 1.5,
        soarDuration: 1.0,
        weatherSeed: 0.9,
      };

    case 'raven':
      return {
        type: 'raven',
        variant: 0,
        scale,
        x: 0,
        y: cliffMode ? waterLevel + 78 : lowY + 35,
        z: 62,
        cx: 0,
        cy: cliffMode ? waterLevel + 78 : lowY + 35,
        cz: 0,
        axisX: cliffMode ? 1 : 0,
        axisZ: cliffMode ? 0 : 1,
        ridgeHalfLen: 155,
        ridgeWidth: 58,
        angle: 0,
        circleSpeed: 0.32,
        flapPhase: 1.0,
        flapSpeed: spec.flapSpeed,
        flapDuration: 2.3,
        soarDuration: 5.5,
        nextPlayWait: scenarioId === 'barrel_roll' ? 0.9 : 14,
        weatherSeed: 0.9,
      };

    case 'albatross':
      return {
        type: 'albatross',
        variant: 0,
        scale,
        x: 0,
        y: waterLevel + 36,
        z: 0,
        cx: 0,
        cy: waterLevel + 36,
        cz: 0,
        windX: 0.8,
        windZ: 0.6,
        crossSign: 1,
        soarFreq: 0.19,
        crossAmp: 340,
        windAmp: 135,
        soarPhase: 0,
        flapPhase: 0.2,
        flapSpeed: spec.flapSpeed,
        flapDuration: 1.6,
        soarDuration: 14.0,
        weatherSeed: 0.9,
      };

    case 'duck':
      return {
        type: 'duck',
        variant,
        scale,
        x: 84,
        y: baseGround + 42,
        z: 0,
        cx: 0,
        cy: baseGround + 42,
        cz: 0,
        circleRadius: 84,
        circleSpeed: 0.44,
        angle: 0,
        flapPhase: 0.6,
        flapSpeed: spec.flapSpeed,
        flapDuration: 3.0,
        soarDuration: 1.3,
        weatherSeed: 0.9,
      };

    case 'plover':
    default:
      return {
        type: 'plover',
        variant: 0,
        scale,
        x: 52,
        y: baseGround + 28,
        z: 0,
        cx: 0,
        cy: baseGround + 28,
        cz: 0,
        circleRadius: 52,
        circleSpeed: 0.66,
        angle: 0,
        flapPhase: 0.2,
        flapSpeed: spec.flapSpeed,
        flapDuration: 2.8,
        soarDuration: 1.1,
        weatherSeed: 0.9,
      };
  }
}

// Computes exact world-space body axes & wingtip positions matching
// `writeBirdMatrices` in bird-models.js (`Euler(pitch, yaw, bank, 'YXZ')`).
export function computeBirdKinematicsFrame(
  x,
  y,
  z,
  pitch,
  yaw,
  bank,
  flap,
  scale,
  wingFold,
  halfSpan
) {
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cb = Math.cos(bank);
  const sb = Math.sin(bank);

  // Unit basis columns of R_y(yaw) * R_x(pitch)
  const ux = cy;
  const uz = -sy;
  const vx = sy * sp;
  const vy = cp;
  const vz = cy * sp;
  const wx = sy * cp;
  const wy = -sp;
  const wz = cy * cp;

  // Body axes (right +X, up +Y, forward -Z)
  const right = {x: ux * cb + vx * sb, y: vy * sb, z: uz * cb + vz * sb};
  const up = {x: -ux * sb + vx * cb, y: vy * cb, z: -uz * sb + vz * cb};
  const forward = {x: -wx, y: -wy, z: -wz};

  // Effective half-wingspan (folded wings tuck neatly against flanks)
  const effSpan =
    halfSpan * scale * (1 - 0.85 * Math.min(1, Math.max(0, wingFold)));
  const cr = Math.cos(bank + flap * (1 - wingFold));
  const sr = Math.sin(bank + flap * (1 - wingFold));
  const cl = Math.cos(bank - flap * (1 - wingFold));
  const sl = Math.sin(bank - flap * (1 - wingFold));

  const wingR = {
    x: x + (ux * cr + vx * sr) * effSpan,
    y: y + vy * sr * effSpan,
    z: z + (uz * cr + vz * sr) * effSpan,
  };
  const wingL = {
    x: x - (ux * cl + vx * sl) * effSpan,
    y: y - vy * sl * effSpan,
    z: z - (uz * cl + vz * sl) * effSpan,
  };

  return {right, up, forward, wingR, wingL, effSpan};
}

// Evaluates wing matrix determinant sanity (matches writeFoldedWingMatrix in bird-models.js)
// without requiring Three.js.
export function checkWingFoldDeterminant(flap, fold) {
  if (fold <= 1e-4) return 1;
  const f = flap * (1 - fold);
  const cf = Math.cos(f);
  const sf = Math.sin(f);
  const u = 1 - fold;
  const l00 = cf * u + 0.015 * fold;
  const l10 = sf * u + 0.015 * fold;
  const l01 = -sf * u;
  const l11 = cf * u + 0.88 * fold;
  const l22 = u + 0.88 * fold;
  return (l00 * l11 - l01 * l10) * l22;
}

// Per-bird rolling tracker that audits every frame for kinematic, clearance,
// biomechanical, and rig anomalies.
export function createBirdAuditTracker(bird, meta = {}) {
  const entry = getBirdCatalogEntry(bird.type, bird.variant || 0);
  return {
    type: bird.type,
    variant: bird.variant || 0,
    key: entry.key,
    entry,
    meta,
    frames: 0,
    airborneFrames: 0,
    roostFrames: 0,
    statesSeen: new Set(),
    prev: null,
    prevVy: 0,
    prevFlap: 0,
    prevRigStanding: false,
    glideClimbStreak: 0,

    // Min/max kinematic extrema
    minAirspeed: Infinity,
    maxAirspeed: 0,
    maxClimbRate: -Infinity,
    maxSinkRate: -Infinity,
    maxVertAccel: 0,
    maxPitchSlipDeg: 0,
    maxYawSlipDeg: 0,
    maxVelAngleDeg: 0,
    maxYawRateDeg: 0,
    maxPitchRateDeg: 0,
    maxBankRateDeg: 0,
    maxNonPlayBankDeg: 0,
    minAgl: Infinity,
    minWingtipClear: Infinity,
    maxFlapJumpDeg: 0,
    minFoldDet: Infinity,

    // Violation counters (frames)
    pitchSlipFrames: 0,
    yawSlipFrames: 0,
    groundClipFrames: 0,
    wingtipClipFrames: 0,
    steepClimbFrames: 0,
    stallFrames: 0,
    snapFrames: 0,
    upsideDownFrames: 0,
    glideClimbFrames: 0,
    rigSwapPopCount: 0,
    nanFrames: 0,

    // Ranked sample anomalies (capped per bird to keep memory bounded)
    anomalies: [],
    _worstByCode: new Map(),
  };
}

function recordAnomaly(tracker, code, severity, score, frameInfo) {
  const prev = tracker._worstByCode.get(code);
  if (!prev || score > prev.score) {
    tracker._worstByCode.set(code, {
      code,
      severity,
      score,
      species: tracker.key,
      type: tracker.type,
      ...frameInfo,
    });
  }
}

// Steps the tracker with the latest pose output from `stepBirdState`.
// Returns a lightweight live telemetry snapshot (used by Animation Lab HUD & anim-sheet).
export function recordBirdAuditFrame(
  tracker,
  bird,
  pose,
  dt,
  elapsed,
  getElev,
  waterLevel = DEFAULT_WATER_LEVEL,
  warmupFrames = 15
) {
  tracker.frames++;
  const state = bird.state || 'unknown';
  tracker.statesSeen.add(state);

  const scale = bird.homeRoost
    ? (bird.scale || 2.0) * (1 + 0.38 * (1 - (pose.wingFold || 0)))
    : bird.scale || tracker.entry.defaultScale;

  // NaN guard
  if (
    !Number.isFinite(pose.x) ||
    !Number.isFinite(pose.y) ||
    !Number.isFinite(pose.z) ||
    !Number.isFinite(pose.pitch) ||
    !Number.isFinite(pose.yaw) ||
    !Number.isFinite(pose.bank) ||
    !Number.isFinite(pose.flap)
  ) {
    tracker.nanFrames++;
    recordAnomaly(tracker, 'NAN_POSE', 'error', 1000, {
      state,
      t: elapsed,
      x: pose.x,
      y: pose.y,
      z: pose.z,
      detail: 'Non-finite pose value',
    });
    return null;
  }

  const kin = computeBirdKinematicsFrame(
    pose.x,
    pose.y,
    pose.z,
    pose.pitch,
    pose.yaw,
    pose.bank,
    pose.flap,
    scale,
    pose.wingFold || 0,
    tracker.entry.halfSpan
  );

  // Terrain & lateral cliff clearance
  const groundUnder = getElev ? getElev(pose.x, pose.z) : waterLevel - 10;
  const surfaceUnder = Math.max(waterLevel, groundUnder);
  const agl = pose.y - surfaceUnder;

  let minWingtipClear = agl;
  let maxWallGrad = 0;
  if (getElev) {
    const rElev = Math.max(waterLevel, getElev(kin.wingR.x, kin.wingR.z));
    const lElev = Math.max(waterLevel, getElev(kin.wingL.x, kin.wingL.z));
    const clearR = kin.wingR.y - rElev;
    const clearL = kin.wingL.y - lElev;
    minWingtipClear = Math.min(clearR, clearL);

    // Also probe nose + +/- span cross-check for vertical walls directly beside the path
    const noseDist = tracker.entry.bodyLength * scale * 0.5;
    const nx = pose.x + kin.forward.x * noseDist;
    const nz = pose.z + kin.forward.z * noseDist;
    const nElev = Math.max(waterLevel, getElev(nx, nz));
    const clearN = pose.y + kin.forward.y * noseDist - nElev;
    minWingtipClear = Math.min(minWingtipClear, clearN);

    const span = Math.max(4, kin.effSpan);
    maxWallGrad = Math.max(
      Math.abs(rElev - surfaceUnder) / span,
      Math.abs(lElev - surfaceUnder) / span
    );
  }

  const isRoost = state === BIRD_STATES.ROOST;
  const isPelicanFloat =
    bird.type === 'pelican' &&
    state === BIRD_STATES.FORAGE &&
    (bird.divePhase || 0) >= 0.44 &&
    (bird.divePhase || 0) <= 0.74;
  const isKiteHover = state === BIRD_STATES.KITE;
  const isPlayRoll = bird.type === 'raven' && state === BIRD_STATES.PLAY;
  const isAirborne = !isRoost && !isPelicanFloat;

  let vx = 0;
  let vy = 0;
  let vz = 0;
  let hSpd = 0;
  let spd = 0;
  let vertAccel = 0;
  let pitchSlipDeg = 0;
  let yawSlipDeg = 0;
  let velAngleDeg = 0;
  let yawRateDeg = 0;
  let pitchRateDeg = 0;
  let bankRateDeg = 0;
  let flapRate = 0;

  if (tracker.prev && dt > 1e-4) {
    vx = (pose.x - tracker.prev.x) / dt;
    vy = (pose.y - tracker.prev.y) / dt;
    vz = (pose.z - tracker.prev.z) / dt;
    hSpd = Math.hypot(vx, vz);
    spd = Math.hypot(hSpd, vy);
    vertAccel = Math.abs(vy - tracker.prevVy) / dt;

    yawRateDeg =
      (Math.abs(wrapAngle(pose.yaw - tracker.prev.yaw)) / dt) * RAD2DEG;
    pitchRateDeg = (Math.abs(pose.pitch - tracker.prev.pitch) / dt) * RAD2DEG;
    bankRateDeg =
      (Math.abs(wrapAngle(pose.bank - tracker.prev.bank)) / dt) * RAD2DEG;
    flapRate = Math.abs(pose.flap - tracker.prevFlap) / dt;

    if (spd > 4.0) {
      const pathPitch = Math.atan2(vy, Math.max(0.5, hSpd));
      pitchSlipDeg = Math.abs(pathPitch - pose.pitch) * RAD2DEG;

      if (hSpd > 4.0) {
        const pathYaw = Math.atan2(-vx, -vz);
        yawSlipDeg = Math.abs(wrapAngle(pathYaw - pose.yaw)) * RAD2DEG;
      }

      const dot = Math.max(
        -1,
        Math.min(
          1,
          (vx * kin.forward.x + vy * kin.forward.y + vz * kin.forward.z) / spd
        )
      );
      velAngleDeg = Math.acos(dot) * RAD2DEG;
    }
  }

  const rigStanding =
    (pose.wingFold || 0) > 0.55 &&
    (bird.type === 'goose' || bird.type === 'seagull' || bird.type === 'heron');
  const foldDet = checkWingFoldDeterminant(pose.flap, pose.wingFold || 0);

  const liveFlags = [];

  if (tracker.frames > warmupFrames && pose.visible !== false) {
    if (isRoost) {
      tracker.roostFrames++;
    } else {
      tracker.airborneFrames++;
    }

    tracker.minAgl = Math.min(tracker.minAgl, agl);
    tracker.minWingtipClear = Math.min(
      tracker.minWingtipClear,
      minWingtipClear
    );
    tracker.minFoldDet = Math.min(tracker.minFoldDet, foldDet);

    if (tracker.prev && dt > 1e-4) {
      tracker.maxYawRateDeg = Math.max(tracker.maxYawRateDeg, yawRateDeg);
      tracker.maxPitchRateDeg = Math.max(tracker.maxPitchRateDeg, pitchRateDeg);
      if (!isPlayRoll) {
        tracker.maxBankRateDeg = Math.max(tracker.maxBankRateDeg, bankRateDeg);
      }
      const flapJumpDeg = Math.abs(pose.flap - tracker.prevFlap) * RAD2DEG;
      tracker.maxFlapJumpDeg = Math.max(tracker.maxFlapJumpDeg, flapJumpDeg);
    }

    // Check 1: Direct ground clipping
    const minAllowedAgl = isRoost ? -0.35 : 0.25;
    if (agl < minAllowedAgl) {
      tracker.groundClipFrames++;
      liveFlags.push('GROUND_CLIP');
      recordAnomaly(tracker, 'GROUND_CLIP', 'error', -agl + 10, {
        state,
        t: elapsed,
        x: pose.x,
        y: pose.y,
        z: pose.z,
        detail: `AGL ${agl.toFixed(1)} u (ground ${groundUnder.toFixed(1)}, y ${pose.y.toFixed(1)})`,
      });
    }

    // Check 2: Wingtip / nose clipping into a sheer cliff or slope
    if (isAirborne && minWingtipClear < -0.5) {
      tracker.wingtipClipFrames++;
      liveFlags.push('CLIFF_WINGTIP_CLIP');
      recordAnomaly(
        tracker,
        'CLIFF_WINGTIP_CLIP',
        minWingtipClear < -3 ? 'error' : 'warn',
        -minWingtipClear + 15,
        {
          state,
          t: elapsed,
          x: pose.x,
          y: pose.y,
          z: pose.z,
          detail:
            `wingtip clearance ${minWingtipClear.toFixed(1)} u ` +
            `(AGL ${agl.toFixed(1)} u, bank ${(pose.bank * RAD2DEG).toFixed(0)} deg, wall slope ${maxWallGrad.toFixed(1)})`,
        }
      );
    }

    // Check 3: Airborne velocity-vs-attitude alignment & dynamics
    if (isAirborne && tracker.prev && dt > 1e-4) {
      tracker.minAirspeed = Math.min(tracker.minAirspeed, spd);
      tracker.maxAirspeed = Math.max(tracker.maxAirspeed, spd);
      tracker.maxClimbRate = Math.max(tracker.maxClimbRate, vy);
      tracker.maxSinkRate = Math.max(tracker.maxSinkRate, -vy);
      tracker.maxVertAccel = Math.max(tracker.maxVertAccel, vertAccel);

      // Pitch mismatch (e.g., elevator-climbing a cliff while pitched flat/down)
      if (spd > 8 && !isKiteHover) {
        tracker.maxPitchSlipDeg = Math.max(
          tracker.maxPitchSlipDeg,
          pitchSlipDeg
        );
        tracker.maxVelAngleDeg = Math.max(tracker.maxVelAngleDeg, velAngleDeg);
        if (pitchSlipDeg > 25) {
          tracker.pitchSlipFrames++;
          liveFlags.push('PITCH_MISMATCH');
          const pathPitchDeg = Math.atan2(vy, Math.max(0.5, hSpd)) * RAD2DEG;
          recordAnomaly(
            tracker,
            'PITCH_MISMATCH',
            pitchSlipDeg > 42 ? 'error' : 'warn',
            pitchSlipDeg,
            {
              state,
              t: elapsed,
              x: pose.x,
              y: pose.y,
              z: pose.z,
              detail:
                `pitch slip ${pitchSlipDeg.toFixed(1)} deg ` +
                `(path ${pathPitchDeg.toFixed(1)} deg vs body ${(pose.pitch * RAD2DEG).toFixed(1)} deg, vy ${vy.toFixed(1)} u/s)`,
            }
          );
        }
      }

      // Yaw crabbing / sideways flight (exempt upwind KITE hover & slow flush takeoff)
      if (hSpd > 10 && !isKiteHover && state !== BIRD_STATES.FLUSH) {
        tracker.maxYawSlipDeg = Math.max(tracker.maxYawSlipDeg, yawSlipDeg);
        if (yawSlipDeg > 28) {
          tracker.yawSlipFrames++;
          liveFlags.push('YAW_CRABBING');
          recordAnomaly(
            tracker,
            'YAW_CRABBING',
            yawSlipDeg > 50 ? 'error' : 'warn',
            yawSlipDeg,
            {
              state,
              t: elapsed,
              x: pose.x,
              y: pose.y,
              z: pose.z,
              detail: `yaw crab ${yawSlipDeg.toFixed(1)} deg at hSpd ${hSpd.toFixed(1)} u/s`,
            }
          );
        }
      }

      // Elevator climb / unrealistic vertical spike
      if (vy > tracker.entry.maxClimbRate || -vy > tracker.entry.maxSinkRate) {
        tracker.steepClimbFrames++;
        liveFlags.push('VERTICAL_SPIKE');
        recordAnomaly(
          tracker,
          'VERTICAL_SPIKE',
          Math.abs(vy) > tracker.entry.maxClimbRate * 1.6 ? 'error' : 'warn',
          Math.abs(vy),
          {
            state,
            t: elapsed,
            x: pose.x,
            y: pose.y,
            z: pose.z,
            detail: `vertical speed ${vy.toFixed(1)} u/s (limit +${tracker.entry.maxClimbRate}/-${tracker.entry.maxSinkRate})`,
          }
        );
      }

      // Mid-air stall (exempt KITE, FLUSH start, SETTLE flare)
      const canSlow =
        isKiteHover ||
        state === BIRD_STATES.FLUSH ||
        state === BIRD_STATES.SETTLE;
      if (!canSlow && spd < tracker.entry.minSpeed * 0.65) {
        tracker.stallFrames++;
        liveFlags.push('AIRSPEED_STALL');
        recordAnomaly(
          tracker,
          'AIRSPEED_STALL',
          'warn',
          tracker.entry.minSpeed - spd,
          {
            state,
            t: elapsed,
            x: pose.x,
            y: pose.y,
            z: pose.z,
            detail: `airspeed ${spd.toFixed(1)} u/s (expected >= ${tracker.entry.minSpeed})`,
          }
        );
      }

      // Excessive bank / upside down outside raven PLAY roll
      const bankDeg = Math.abs(wrapAngle(pose.bank)) * RAD2DEG;
      if (!isPlayRoll) {
        tracker.maxNonPlayBankDeg = Math.max(
          tracker.maxNonPlayBankDeg,
          bankDeg
        );
        if (kin.up.y < 0) {
          tracker.upsideDownFrames++;
          liveFlags.push('UPSIDE_DOWN');
          recordAnomaly(tracker, 'UPSIDE_DOWN', 'error', 90 + bankDeg, {
            state,
            t: elapsed,
            x: pose.x,
            y: pose.y,
            z: pose.z,
            detail: `inverted (up.y=${kin.up.y.toFixed(2)}, bank=${bankDeg.toFixed(0)} deg)`,
          });
        }
      }

      // Angular snap
      if (
        yawRateDeg > 240 ||
        pitchRateDeg > 220 ||
        (!isPlayRoll && bankRateDeg > 320)
      ) {
        tracker.snapFrames++;
        liveFlags.push('ATTITUDE_SNAP');
        recordAnomaly(
          tracker,
          'ATTITUDE_SNAP',
          'warn',
          Math.max(yawRateDeg, pitchRateDeg, bankRateDeg),
          {
            state,
            t: elapsed,
            x: pose.x,
            y: pose.y,
            z: pose.z,
            detail: `yawRate ${yawRateDeg.toFixed(0)} deg/s, pitchRate ${pitchRateDeg.toFixed(0)} deg/s, bankRate ${bankRateDeg.toFixed(0)} deg/s`,
          }
        );
      }

      // Climb-without-flapping coherence (sustained > 0.35s steep climb while frozen wings)
      if (vy > 20 && flapRate < 0.35 && state !== BIRD_STATES.THERMAL) {
        tracker.glideClimbStreak++;
        if (tracker.glideClimbStreak > 20) {
          tracker.glideClimbFrames++;
          liveFlags.push('CLIMB_NO_FLAP');
          recordAnomaly(tracker, 'CLIMB_NO_FLAP', 'info', vy, {
            state,
            t: elapsed,
            x: pose.x,
            y: pose.y,
            z: pose.z,
            detail: `climbing at +${vy.toFixed(1)} u/s while wings held steady`,
          });
        }
      } else {
        tracker.glideClimbStreak = 0;
      }
    }

    // Check 4: Wing-fold matrix inversion & rig-swap transition tracking
    if (foldDet < 0.005) {
      liveFlags.push('FOLD_MATRIX_DEGENERATE');
      recordAnomaly(tracker, 'FOLD_MATRIX_DEGENERATE', 'error', 50, {
        state,
        t: elapsed,
        x: pose.x,
        y: pose.y,
        z: pose.z,
        detail: `wingFold matrix det=${foldDet.toFixed(4)} at fold=${(pose.wingFold || 0).toFixed(2)}`,
      });
    }
    if (tracker.prev && rigStanding !== tracker.prevRigStanding) {
      tracker.rigSwapPopCount++;
    }
  }

  tracker.prev = {
    x: pose.x,
    y: pose.y,
    z: pose.z,
    pitch: pose.pitch,
    yaw: pose.yaw,
    bank: pose.bank,
  };
  tracker.prevVy = vy;
  tracker.prevFlap = pose.flap;
  tracker.prevRigStanding = rigStanding;

  return {
    t: elapsed,
    state,
    x: pose.x,
    y: pose.y,
    z: pose.z,
    vx,
    vy,
    vz,
    hSpd,
    spd,
    pitchDeg: pose.pitch * RAD2DEG,
    yawDeg: wrapAngle(pose.yaw) * RAD2DEG,
    bankDeg: wrapAngle(pose.bank) * RAD2DEG,
    flapDeg: pose.flap * RAD2DEG,
    wingFold: pose.wingFold || 0,
    agl,
    minWingtipClear,
    pitchSlipDeg,
    yawSlipDeg,
    velAngleDeg,
    yawRateDeg,
    pitchRateDeg,
    bankRateDeg,
    rigStanding,
    kin,
    flags: liveFlags,
  };
}

// Finalizes a tracker's anomaly list and computes a 0..100 health score.
export function summarizeBirdTracker(tracker) {
  const anomalies = [...tracker._worstByCode.values()].sort(
    (a, b) => b.score - a.score
  );
  tracker.anomalies = anomalies;

  let penalty = 0;
  for (const a of anomalies) {
    if (a.severity === 'error') penalty += 22;
    else if (a.severity === 'warn') penalty += 10;
    else penalty += 3;
  }
  const score = Math.max(0, Math.min(100, 100 - penalty));
  return {
    key: tracker.key,
    type: tracker.type,
    frames: tracker.frames,
    airborneFrames: tracker.airborneFrames,
    roostFrames: tracker.roostFrames,
    statesSeen: [...tracker.statesSeen],
    minAirspeed: Number.isFinite(tracker.minAirspeed) ? tracker.minAirspeed : 0,
    maxAirspeed: tracker.maxAirspeed,
    maxClimbRate: Number.isFinite(tracker.maxClimbRate)
      ? tracker.maxClimbRate
      : 0,
    maxSinkRate: Number.isFinite(tracker.maxSinkRate) ? tracker.maxSinkRate : 0,
    maxVertAccel: tracker.maxVertAccel,
    maxPitchSlipDeg: tracker.maxPitchSlipDeg,
    maxYawSlipDeg: tracker.maxYawSlipDeg,
    maxNonPlayBankDeg: tracker.maxNonPlayBankDeg,
    minAgl: Number.isFinite(tracker.minAgl) ? tracker.minAgl : 0,
    minWingtipClear: Number.isFinite(tracker.minWingtipClear)
      ? tracker.minWingtipClear
      : 0,
    maxYawRateDeg: tracker.maxYawRateDeg,
    maxPitchRateDeg: tracker.maxPitchRateDeg,
    maxBankRateDeg: tracker.maxBankRateDeg,
    groundClipFrames: tracker.groundClipFrames,
    wingtipClipFrames: tracker.wingtipClipFrames,
    pitchSlipFrames: tracker.pitchSlipFrames,
    yawSlipFrames: tracker.yawSlipFrames,
    steepClimbFrames: tracker.steepClimbFrames,
    stallFrames: tracker.stallFrames,
    snapFrames: tracker.snapFrames,
    upsideDownFrames: tracker.upsideDownFrames,
    glideClimbFrames: tracker.glideClimbFrames,
    rigSwapPopCount: tracker.rigSwapPopCount,
    anomalies,
    score,
  };
}

// Helper for scripted aircraft passes shared by CLI auditor and Animation Lab.
export function evaluateAircraftScript(script, elapsed, primaryBirdPos, out) {
  if (
    !script ||
    elapsed < script.triggerAt ||
    elapsed > script.triggerAt + script.duration
  ) {
    out.active = false;
    return false;
  }
  const localT = elapsed - script.triggerAt;
  if (script.followBird && script._anchor === undefined && primaryBirdPos) {
    script._anchor = {
      x: primaryBirdPos.x,
      y: primaryBirdPos.y,
      z: primaryBirdPos.z,
    };
  }
  const ax =
    script.followBird && script._anchor
      ? script._anchor.x + (script.offsetX || -180)
      : script.startX;
  const ay =
    script.followBird && script._anchor
      ? script._anchor.y + (script.offsetY || 8)
      : script.startY;
  const az =
    script.followBird && script._anchor
      ? script._anchor.z + (script.offsetZ || 10)
      : script.startZ;
  const spd = Math.hypot(script.vx, script.vy, script.vz) || 1;
  out.active = true;
  out.x = ax + script.vx * localT;
  out.y = ay + script.vy * localT;
  out.z = az + script.vz * localT;
  out.fx = script.vx / spd;
  out.fy = script.vy / spd;
  out.fz = script.vz / spd;
  out.speed = spd;
  out.isJet = Boolean(script.isJet);
  return true;
}

// Pairwise flock self-intersection check for multi-bird groups.
export function checkFlockCollisions(birds, poses, minBodyRadiusFactor = 1.6) {
  let collisions = 0;
  let worstDist = Infinity;
  for (let i = 0; i < birds.length; i++) {
    const pA = poses[i];
    if (!pA || pA.visible === false) continue;
    for (let j = i + 1; j < birds.length; j++) {
      const pB = poses[j];
      if (!pB || pB.visible === false) continue;
      const dx = pA.x - pB.x;
      const dy = pA.y - pB.y;
      const dz = pA.z - pB.z;
      const d = Math.hypot(dx, dy, dz);
      const minSep =
        ((birds[i].scale || 3) + (birds[j].scale || 3)) * minBodyRadiusFactor;
      if (d < minSep) {
        collisions++;
        if (d < worstDist) worstDist = d;
      }
    }
  }
  return {collisions, worstDist};
}

export {TAU};
