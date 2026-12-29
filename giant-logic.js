// --- THE GIANT MOUNTAINS ---
// Three colossal procedural mountains built for hang gliding, one in each of
// the world's major realms and each with its own geology:
//   - Table Mountain (mainland, ~8W 2S): stratified granite & sandstone
//                    tepui-cathedral rising above the temperate valleys
//   - Glass Peak     (western alien land, ~14W 1.8N): faceted crystalline
//                    prism monolith with flanking shard pinnacles
//   - Stepped Rock   (eastern alien land, ~15E 1.8S): stepped hexagonal basalt
//                    ziggurat-citadel rising out of Xen's glowing cyan sea
//
// Each rises above the 3,000 m cloud deck at its soaring back-crest while
// presenting a level cliff-edge launch terrace (~2,550 to 2,750 m) on a
// buttressed rocky prow directly above a sheer amphitheater plunge and a dry,
// open valley landing zone ~3.5 km ahead. Pure maths only (no Three.js or
// DOM); ChillFlightLogic.getElevation lays them over the land and
// terrain-gen.js colours their stone.

const BASE_RADIUS = 4700;
const LANDING_OUT = 3550;
const LANDING_LEVEL = 260;
const LANDING_RADIUS = 620;
const LAUNCH_LEVEL = 68;
const LAUNCH_RADIUS = 285;
const SUMMIT_BACK = -520;

// The circle painted in the middle of each landing zone for hang gliders to
// aim for (radii, units)
export const LANDING_CIRCLE = {OUT: 75, MIDDLE: 28};

// Where each giant stands, clear of every existing landmark, airport, town,
// volcano, ski peak, portal, race track and golf course. Highways bordering
// Table Mountain (3 & 4) and Glass Peak (6 & 7) swing gently clear of them
// (roadSweepAt in chill-flight-logic.js).
const REGIONS = [
  {
    ID: 'table-mountain',
    NAME: 'Table Mountain',
    STYLE: 'crest',
    REGION: 'mainland',
    X: [-40550, -39450],
    Z: [9800, 12400],
    // Faces north-ish out over the green valleys and lake district, staying
    // cleanly along the open corridor between highways 3 and 4
    FACING: [-Math.PI / 2 - 0.28, -Math.PI / 2 + 0.28],
    SUMMIT: [3180, 3440],
    LAUNCH_Y: [2560, 2710],
    LAUNCH_OUT: [630, 720],
    BASE: 95,
    LANDING_Y: 112,
    HIGHWAYS: [3, 4],
  },
  {
    ID: 'glass-peak',
    NAME: 'Glass Peak',
    STYLE: 'prism',
    REGION: 'west-alien',
    X: [-70550, -69450],
    Z: [-10100, -7900],
    // Faces south-ish out across Westworld's magenta chasms and terraced
    // plateaus, clear of the cross-country highway further south
    FACING: [Math.PI / 2 - 0.28, Math.PI / 2 + 0.28],
    SUMMIT: [3260, 3540],
    LAUNCH_Y: [2600, 2750],
    LAUNCH_OUT: [630, 720],
    BASE: 135,
    LANDING_Y: 155,
    HIGHWAYS: [6, 7],
  },
  {
    ID: 'stepped-rock',
    NAME: 'Stepped Rock',
    STYLE: 'basalt',
    REGION: 'east-alien',
    X: [73200, 77800],
    Z: [6600, 12200],
    // Faces west-ish back across Xen's glowing cyan archipelago and basalt
    // organ pipes (well south-east of Basalt Field and the East portal)
    FACING: [Math.PI - 0.55, Math.PI + 0.55],
    SUMMIT: [3200, 3480],
    LAUNCH_Y: [2580, 2730],
    LAUNCH_OUT: [640, 730],
    BASE: 75,
    LANDING_Y: 118,
    HIGHWAYS: null,
  },
];

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (t) => {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
};
const smoothRange = (v, lo, hi) => smooth((v - lo) / (hi - lo));

/** The three giant mountains in the world `random` (0 to 1 each call) makes. */
export function dayGiants(random) {
  const between = (lo, hi) => lo + (hi - lo) * random();
  return REGIONS.map((cfg, idx) => {
    const SIZE = between(0.96, 1.06);
    const X = Math.round(between(cfg.X[0], cfg.X[1]));
    const Z = Math.round(between(cfg.Z[0], cfg.Z[1]));
    const FACING = between(cfg.FACING[0], cfg.FACING[1]);
    const RADIUS = BASE_RADIUS * SIZE;
    const SUMMIT = between(cfg.SUMMIT[0], cfg.SUMMIT[1]);
    const LAUNCH_Y = between(cfg.LAUNCH_Y[0], cfg.LAUNCH_Y[1]);
    const LAUNCH_OUT = between(cfg.LAUNCH_OUT[0], cfg.LAUNCH_OUT[1]);
    const REACH = Math.max(RADIUS, LANDING_OUT * SIZE + LANDING_RADIUS + 200);

    // Style-specific seeded sculptural parameters
    const RIDGES = [
      between(0.78, 0.96), // left amphitheater wing
      between(1.85, 2.35), // rear-left buttress
      between(3.0, 3.35), // rear spine
      between(3.95, 4.45), // rear-right buttress
      between(5.3, 5.5), // right amphitheater wing
    ];
    // Secondary crystal shard pinnacles for Glass Peak (kept out of the
    // front launch bowl: angles > 0.9 rad from +u)
    const SHARDS = [
      {
        a: between(0.92, 1.18),
        r: between(1500, 1950),
        h: between(1750, 2250),
        w: between(540, 700),
      },
      {
        a: between(-1.18, -0.92),
        r: between(1500, 1950),
        h: between(1750, 2250),
        w: between(540, 700),
      },
      {
        a: between(2.15, 2.65),
        r: between(1650, 2200),
        h: between(1550, 2050),
        w: between(560, 740),
      },
      {
        a: between(-2.65, -2.15),
        r: between(1650, 2200),
        h: between(1550, 2050),
        w: between(560, 740),
      },
    ];
    const FACETS = random() < 0.5 ? 5 : 6;
    const FACET_PHASE = between(0, (Math.PI * 2) / FACETS);
    const HEX_PHASE_X = between(-400, 400);
    const HEX_PHASE_Z = between(-400, 400);
    const SEED_OFF = (idx + 1) * 37.3 + between(0, 100);

    return {
      ID: cfg.ID,
      NAME: cfg.NAME,
      STYLE: cfg.STYLE,
      REGION: cfg.REGION,
      X,
      Z,
      SIZE,
      RADIUS,
      REACH,
      BASE: cfg.BASE,
      SUMMIT,
      FACING,
      COS: Math.cos(FACING),
      SIN: Math.sin(FACING),
      RIDGES,
      SHARDS,
      FACETS,
      FACET_PHASE,
      HEX_PHASE_X,
      HEX_PHASE_Z,
      SEED_OFF,
      HIGHWAYS: cfg.HIGHWAYS,
      LAUNCH: {
        OUT: LAUNCH_OUT,
        Y: LAUNCH_Y,
        LEVEL: LAUNCH_LEVEL,
        RADIUS: LAUNCH_RADIUS,
      },
      LANDING: {
        OUT: LANDING_OUT,
        Y: cfg.LANDING_Y,
        LEVEL: LANDING_LEVEL,
        RADIUS: LANDING_RADIUS,
      },
    };
  });
}

/** Where a giant mountain's highest back-crest stands: {x, y, z}. */
export function giantSummit(giant) {
  return {
    x: giant.X + giant.COS * SUMMIT_BACK * giant.SIZE,
    y: giant.SUMMIT,
    z: giant.Z + giant.SIN * SUMMIT_BACK * giant.SIZE,
  };
}

/**
 * Where a giant mountain's hang-gliding launch terrace sits:
 * {x, y, z, yaw, dx, dz}, with (dx, dz) pointing out over the drop.
 */
export function giantLaunch(giant) {
  const dist = giant.LAUNCH.OUT * giant.SIZE;
  return {
    x: giant.X + giant.COS * dist,
    y: giant.LAUNCH.Y,
    z: giant.Z + giant.SIN * dist,
    yaw: Math.atan2(-giant.COS, -giant.SIN),
    dx: giant.COS,
    dz: giant.SIN,
  };
}

/** Where a giant mountain's valley landing zone sits: {x, y, z, radius}. */
export function giantLanding(giant) {
  const dist = giant.LANDING.OUT * giant.SIZE;
  return {
    x: giant.X + giant.COS * dist,
    y: giant.LANDING.Y,
    z: giant.Z + giant.SIN * dist,
    radius: giant.LANDING.LEVEL * giant.SIZE,
  };
}

/**
 * Coast protection (0 outside to 1 on the massif or landing terrace), so a
 * continent outline runs the mountain cleanly to the sea instead of slicing
 * its flank or drowning its landing pad.
 */
export function giantHold(x, z, giant) {
  if (
    Math.abs(x - giant.X) > giant.REACH ||
    Math.abs(z - giant.Z) > giant.REACH
  )
    return 0;
  const r = Math.hypot(x - giant.X, z - giant.Z);
  let hold = r < giant.RADIUS ? smoothRange(giant.RADIUS - r, 200, 1500) : 0;
  const land = giantLanding(giant);
  const dl = Math.hypot(x - land.x, z - land.z);
  const landReach = giant.LANDING.RADIUS * giant.SIZE;
  if (dl < landReach) {
    hold = Math.max(hold, smoothRange(landReach - dl, 40, 320));
  }
  return hold;
}

/**
 * True when (x, z) is on a giant mountain's launch pad, immediate launch lip,
 * or valley landing clearing, where props (trees, crystals, mushrooms, rocks,
 * buildings) must stay out of the way.
 */
export function giantPropClear(x, z, giant) {
  if (
    Math.abs(x - giant.X) > giant.REACH ||
    Math.abs(z - giant.Z) > giant.REACH
  )
    return false;
  const launch = giantLaunch(giant);
  if (Math.hypot(x - launch.x, z - launch.z) < (LAUNCH_LEVEL + 60) * giant.SIZE)
    return true;
  // Clear a narrow run-off corridor just past the launch lip
  const dx = (x - giant.X) / giant.SIZE;
  const dz = (z - giant.Z) / giant.SIZE;
  const u = dx * giant.COS + dz * giant.SIN;
  const v = -dx * giant.SIN + dz * giant.COS;
  if (
    u >= giant.LAUNCH.OUT - 60 &&
    u <= giant.LAUNCH.OUT + 380 &&
    Math.abs(v) < 140
  ) {
    return true;
  }
  const land = giantLanding(giant);
  if (Math.hypot(x - land.x, z - land.z) < (LANDING_LEVEL + 50) * giant.SIZE)
    return true;
  return false;
}

// Fast 2D hexagonal cell center for Stepped Rock's colossal stepped basalt
// super-columns (size ~500 units across)
const HEX_CELL = 500;
const HEX_ROW = (HEX_CELL * Math.sqrt(3)) / 2;
function giantHexCell(ux, uz, px, pz) {
  const gx = ux + px;
  const gz = uz + pz;
  const row0 = Math.round(gz / HEX_ROW);
  let bestCx = gx;
  let bestCz = gz;
  let d1 = Infinity;
  let d2 = Infinity;
  for (let row = row0 - 1; row <= row0 + 1; row++) {
    const col0 = Math.round(gx / HEX_CELL - (row & 1) * 0.5);
    for (let col = col0 - 1; col <= col0 + 1; col++) {
      // Deterministic tiny jitter so super-columns feel geological
      const h1 = Math.sin(col * 127.1 + row * 311.7) * 43758.5453;
      const h2 = Math.sin(col * 269.5 + row * 183.3) * 43758.5453;
      const jx = (h1 - Math.floor(h1) - 0.5) * HEX_CELL * 0.16;
      const jz = (h2 - Math.floor(h2) - 0.5) * HEX_CELL * 0.16;
      const cx = (col + (row & 1) * 0.5) * HEX_CELL + jx;
      const cz = row * HEX_ROW + jz;
      const d = (gx - cx) * (gx - cx) + (gz - cz) * (gz - cz);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        bestCx = cx;
        bestCz = cz;
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  const dist1 = Math.sqrt(d1);
  const dist2 = Math.sqrt(d2);
  // Distance inward from the nearest hexagonal column wall
  const edge = (dist2 - dist1) * 0.5;
  return {cx: bestCx - px, cz: bestCz - pz, edge};
}

// Smooth quantization for sedimentary/crystalline/basalt geological stepping
function softStep(h, stepSize, sharpness) {
  const scaled = h / stepSize;
  const base = Math.floor(scaled);
  const frac = scaled - base;
  // Flat bench across most of the step, crisp riser at the upper rim
  const rise = smoothRange(frac, 1 - sharpness, 1);
  return (base + rise) * stepSize;
}

// Core massif profile at unscaled launch-frame (u, v) for each of the 3 styles
function massifHeight(u, v, giant, simplex) {
  const {STYLE, BASE, SUMMIT, RIDGES, SHARDS, FACETS, FACET_PHASE, SEED_OFF} =
    giant;
  const su = u - SUMMIT_BACK;
  const sv = v;
  const rSum = Math.hypot(su, sv);
  const r = Math.hypot(u, v);
  const ang = (Math.atan2(sv, su) + Math.PI * 2) % (Math.PI * 2);
  // Signed angle from straight ahead (+u)
  const frontAng = Math.abs(Math.atan2(v, u - 140));

  const nLow = simplex.noise2D(u * 0.00055 + SEED_OFF, v * 0.00055 - SEED_OFF);
  const nMid = simplex.noise2D(
    u * 0.0014 - SEED_OFF * 1.7,
    v * 0.0014 + SEED_OFF * 0.9
  );
  const nFine = simplex.noise2D(
    u * 0.0034 + SEED_OFF * 0.4,
    v * 0.0034 + SEED_OFF * 2.1
  );

  // Sculpted buttressed Cliff Prow carrying the launch terrace organically out
  // from the upper massif: broad rocky shoulders on both sides, tapering down
  // steeply (~58 degrees) past the launch lip instead of a vertical chimney.
  const launchRise = giant.LAUNCH.Y - BASE;
  const prowPast = Math.max(0, u - (giant.LAUNCH.OUT + 55));
  const prowFrontDrop = Math.exp(-Math.pow(prowPast / 540, 1.55));
  const prowBack = smoothRange(u, SUMMIT_BACK - 240, SUMMIT_BACK + 180);
  // Broadens naturally toward the base as it drops, forming a sturdy headland
  const prowHalfW = 460 + prowPast * 0.45 + nMid * 70;
  const prowSide = Math.exp(-Math.pow(Math.abs(v) / prowHalfW, 2.2));
  const prowHeight = launchRise * 1.015 * prowBack * prowFrontDrop * prowSide;
  const onProw = prowBack * prowFrontDrop * prowSide;

  // Open amphitheater / glide bowl carved out beyond the cliff prow, leaving
  // two colossal flanking guardian wings framing the valley vista
  const bowlForward = smoothRange(
    u,
    giant.LAUNCH.OUT + 280,
    giant.LAUNCH.OUT + 1150
  );
  const bowlAngle = 1 - smoothRange(frontAng, 0.38, 0.88);
  const bowlMask = bowlForward * bowlAngle;

  // Flanking guardian wings on left & right of the launch amphitheater
  const wingAngle =
    smoothRange(frontAng, 0.62, 0.94) * (1 - smoothRange(frontAng, 1.12, 1.52));
  const wingRun = smoothRange(r, 750, 1400) * (1 - smoothRange(r, 2600, 4200));
  const wingBoost = wingAngle * wingRun;

  const peakRise = SUMMIT - BASE;
  let h;

  if (STYLE === 'crest') {
    // --- TABLE MOUNTAIN: Stratified Granite & Sandstone Tepui-Cathedral ---
    // Monumental table-and-spire silhouette with curved buttresses, deep
    // U-cirques, bold granite cliff benches, and an asymmetric soaring
    // back-ridge spine overlooking a dramatic rocky cliff prow.
    const turned = ang + nLow * 0.28 * smoothRange(rSum, 400, 1800);
    const a = (turned + Math.PI * 4) % (Math.PI * 2);
    let k = RIDGES.length - 1;
    while (k > 0 && RIDGES[k] > a) k--;
    const r0 = RIDGES[k];
    const r1 = RIDGES[k + 1] ?? RIDGES[0] + Math.PI * 2;
    const span = Math.max(0.4, r1 - r0);
    const da = (a - r0 + Math.PI * 2) % (Math.PI * 2);
    const cirque = Math.sin(clamp(da / span, 0, 1) * Math.PI);

    // Sweeping back-ridge elongation (crosswise granite spine behind launch)
    const crestEllip = Math.hypot(su * 1.15, sv * 0.7);
    const warp = nLow * 220 * smoothRange(rSum, 500, 2200) + nMid * 72;
    const effR =
      Math.max(0, crestEllip + warp) * (1 + 0.26 * Math.pow(cirque, 0.85));

    // Broad high tepui shoulders + dramatic summit spire crest
    const table = peakRise * 0.52 * Math.exp(-Math.pow(effR / 1840, 2.3));
    const spire =
      peakRise * 0.34 * Math.pow(Math.max(0, 1 - effR / 2500), 1.65);
    const apron = peakRise * 0.18 * Math.exp(-(r * r) / (3000 * 3000));

    let raw = table + spire + apron * (1 - 0.55 * cirque);
    // Flanking amphitheater wings hold dramatic granite walls beside the drop
    raw += wingBoost * 740;
    // Blend the buttressed rocky cliff prow cleanly into the massif
    raw = Math.max(raw, prowHeight);

    // Organic geological rock ledges (broad 360 m granite tiers, gently warped)
    const strataZone =
      smoothRange(raw, 520, 1100) *
      (1 - smoothRange(raw, peakRise - 280, peakRise));
    const stepped = softStep(raw + nLow * 95, 360, 0.44);
    raw = raw + (stepped - raw) * 0.32 * strataZone;
    // Vertical buttress fluting & granite couloirs
    const flute =
      Math.abs(
        simplex.noise2D(
          Math.cos(turned) * 3.4 + SEED_OFF,
          Math.sin(turned) * 3.4 + rSum * 0.0004
        )
      ) * 155;
    raw -=
      flute *
      smoothRange(rSum, 450, 1600) *
      smoothRange(BASE_RADIUS - r, 400, 2000) *
      (1 - onProw * 0.75);
    raw += nFine * 30 * smoothRange(rSum, 250, 900);

    // Carve the wide valley amphitheater beyond the prow
    const plungeFloor = 45 + Math.max(0, nLow) * 35;
    raw = raw * (1 - bowlMask * 0.94) + plungeFloor * bowlMask * 0.94;

    h = BASE + Math.max(0, raw) * smoothRange(BASE_RADIUS - r, 0, 1250);
  } else if (STYLE === 'prism') {
    // --- GLASS PEAK: Fractured Crystalline Monolith (Westworld) ---
    // Sharp polygonal prism faces, geometric stepped crystal ledges, and
    // towering flanking shard pinnacles framing a deep fractured glide gorge.
    const sector = (Math.PI * 2) / FACETS;
    const localA = ((ang + FACET_PHASE) % sector) - sector * 0.5;
    const starFold = Math.cos(localA * 0.92);
    const edgeSharp = Math.pow(Math.abs(localA / (sector * 0.5)), 1.4);
    const facetR =
      rSum * (0.85 + 0.34 * starFold) +
      nMid * 52 * smoothRange(rSum, 350, 1800);

    // Steep crystalline obelisk core + stepped prism tiers
    const core =
      peakRise * 0.72 * Math.pow(Math.max(0, 1 - facetR / 2650), 1.38);
    const plinth = peakRise * 0.3 * Math.exp(-Math.pow(facetR / 2280, 2.5));
    let raw = core + plinth;
    raw +=
      edgeSharp *
      210 *
      smoothRange(rSum, 300, 1200) *
      (1 - smoothRange(rSum, 2100, 3500));

    // Flanking secondary crystalline shard pinnacles around the core
    for (let i = 0; i < SHARDS.length; i++) {
      const sh = SHARDS[i];
      const sx = Math.cos(sh.a) * sh.r;
      const sz = Math.sin(sh.a) * sh.r;
      const du = u - sx;
      const dv = v - sz;
      const ds = Math.hypot(du, dv);
      if (ds < sh.w * 2.1) {
        const sa = Math.atan2(dv, du);
        const sFold =
          0.84 +
          0.28 * Math.cos((((sa + i) % (Math.PI / 2)) - Math.PI / 4) * 1.1);
        const sH =
          sh.h * Math.pow(Math.max(0, 1 - (ds * sFold) / (sh.w * 1.65)), 1.3);
        if (sH > raw) raw = raw + (sH - raw) * 0.92;
      }
    }

    raw += wingBoost * 540;
    // Faceted crystalline prow shoulder supporting the launch deck
    const facetProw = prowHeight * (0.94 + 0.08 * Math.cos(v * 0.008));
    raw = Math.max(raw, facetProw);

    // Crisp geometric crystal terracing (distinct 240 m beveled ledges)
    const terraceZone =
      smoothRange(raw, 360, 820) *
      (1 - smoothRange(raw, peakRise - 380, peakRise));
    const terraced = softStep(raw, 240, 0.24);
    raw = raw + (terraced - raw) * 0.56 * terraceZone;
    raw += nFine * 18 * smoothRange(rSum, 300, 900);

    // Deep clean crystalline V-gorge opening out beyond the launch prow
    const gorgeFloor = 30 + Math.max(0, nMid) * 28;
    raw = raw * (1 - bowlMask * 0.95) + gorgeFloor * bowlMask * 0.95;

    h = BASE + Math.max(0, raw) * smoothRange(BASE_RADIUS - r, 0, 1200);
  } else {
    // --- STEPPED ROCK: Colossal Hexagonal Basalt Citadel (Xen) ---
    // Giant fused hexagonal basalt super-columns stepping up like an organic
    // alien ziggurat-cathedral right out of Xen's glowing cyan archipelago.
    const hex = giantHexCell(u, v, giant.HEX_PHASE_X, giant.HEX_PHASE_Z);
    const colWall = smoothRange(hex.edge, 22, 95);
    const cu = u + (hex.cx - u) * 0.72 * colWall;
    const cv = v + (hex.cz - v) * 0.72 * colWall;
    const cR = Math.hypot(cu - SUMMIT_BACK, cv);
    const cRawR = Math.hypot(cu, cv);

    // Towering terraced ziggurat core + fluted summit crown
    const ziggurat = peakRise * 0.68 * Math.exp(-Math.pow(cR / 1980, 2.02));
    const crown = peakRise * 0.34 * Math.pow(Math.max(0, 1 - cR / 2380), 1.55);
    const tierNoise =
      simplex.noise2D(hex.cx * 0.0011 + SEED_OFF, hex.cz * 0.0011 - SEED_OFF) *
      210;

    let raw =
      ziggurat +
      crown +
      tierNoise *
        smoothRange(cR, 420, 1300) *
        (1 - smoothRange(cRawR, 2600, 3900));

    // Dramatic flanking basalt column walls beside the launch bay
    raw += wingBoost * 660;
    raw = Math.max(raw, prowHeight);

    // Crisp basalt step levels + shallow vertical flutes along column joints
    const stepZone = smoothRange(raw, 220, 680);
    const stepped = softStep(raw, 260, 0.22);
    raw = raw + (stepped - raw) * 0.6 * stepZone;
    const joint =
      (1 - colWall) * smoothRange(raw, 260, 750) * (1 - onProw * 0.75);
    raw -= joint * 135;
    raw += nFine * 14 * smoothRange(rSum, 300, 900);

    // Open cyan-bay amphitheater beyond the launch basalt prow
    const bayMask = bowlForward * (1 - smoothRange(frontAng, 0.42, 0.92));
    raw *= 1 - bayMask * 0.98;

    h = BASE + Math.max(0, raw) * smoothRange(BASE_RADIUS - r, 0, 1150);
  }

  return h;
}

/** The land `n` high at (x, z), with the giant mountain `giant` laid over it. */
export function raiseGiant(n, x, z, simplex, giant, waterLevel = 40) {
  if (
    Math.abs(x - giant.X) > giant.REACH ||
    Math.abs(z - giant.Z) > giant.REACH
  ) {
    return n;
  }

  const {X, Z, SIZE, COS, SIN, STYLE, LAUNCH, LANDING} = giant;
  const dx = (x - X) / SIZE;
  const dz = (z - Z) / SIZE;
  const r = Math.hypot(dx, dz);
  const u = dx * COS + dz * SIN;
  const v = -dx * SIN + dz * COS;

  let out = n;

  // 1. The colossal mountain massif
  if (r < BASE_RADIUS) {
    let h = massifHeight(u, v, giant, simplex);

    // Level hang-gliding Launch Overlook at giantLaunch(giant):
    // clean natural cliff-top terrace with a gentle forward run-off slope
    const lu = u - LAUNCH.OUT;
    const lv = v;
    const ld = Math.hypot(lu, lv);
    if (ld < LAUNCH.RADIUS) {
      const lipSlope = lu > 25 ? -Math.max(0, lu - 25) * 0.1 : 0;
      const targetY = LAUNCH.Y + lipSlope;
      const pad = 1 - smoothRange(ld, LAUNCH.LEVEL, LAUNCH.RADIUS);
      h += (targetY - h) * pad;
    }

    // Blend into surrounding terrain smoothly at the outer foot
    const edgeWarp =
      simplex.noise2D(
        x * 0.0005 + giant.SEED_OFF,
        z * 0.0005 - giant.SEED_OFF
      ) * 340;
    const over = smoothRange(BASE_RADIUS - r - Math.max(0, edgeWarp), 0, 1450);

    const frontAng = Math.abs(Math.atan2(v, u - 140));
    if (STYLE === 'basalt') {
      // Allow Xen's glowing cyan sea to reach right into the sheer launch bay
      const bay =
        smoothRange(u, LAUNCH.OUT + 650, LAUNCH.OUT + 1500) *
        (1 - smoothRange(frontAng, 0.34, 0.82));
      const mtnWeight = over * (1 - bay * 0.88);
      out = out * (1 - mtnWeight) + h * mtnWeight;
    } else if (STYLE === 'prism') {
      // Suppress random 3,000 m Westworld spike needles inside the front glide
      // gorge so the hang-gliding vista out to the landing shelf stays clean
      const gorge =
        smoothRange(u, LAUNCH.OUT + 550, LAUNCH.OUT + 1450) *
        (1 - smoothRange(frontAng, 0.38, 0.84));
      const floor = Math.min(out, giant.BASE + 95);
      const target =
        h * (1 - gorge * 0.72) +
        Math.max(waterLevel + 20, floor) * (gorge * 0.72);
      out = out * (1 - over) + Math.max(target, waterLevel + 12) * over;
    } else {
      const bowl =
        smoothRange(u, LAUNCH.OUT + 680, LAUNCH.OUT + 1550) *
        (1 - smoothRange(frontAng, 0.36, 0.82));
      const floor = Math.min(out, giant.BASE + 75);
      const target =
        h * (1 - bowl * 0.55) +
        Math.max(waterLevel + 18, floor) * (bowl * 0.55);
      out = out * (1 - over) + Math.max(target, waterLevel + 12) * over;
    }
  }

  // On Glass Peak, also gently tame any towering Westworld crystal spikes
  // sitting directly in the open glide corridor between the gorge and landing
  if (
    STYLE === 'prism' &&
    u > LAUNCH.OUT + 800 &&
    u < LANDING.OUT + 350 &&
    Math.abs(v) < 1150
  ) {
    const corrU =
      smoothRange(u, LAUNCH.OUT + 800, LAUNCH.OUT + 1400) *
      (1 - smoothRange(u, LANDING.OUT - 250, LANDING.OUT + 350));
    const corrV = 1 - smoothRange(Math.abs(v), 580, 1150);
    const cap = 420;
    if (out > cap) {
      out -= (out - cap) * corrU * corrV * 0.88;
    }
  }

  // 2. The guaranteed-dry, gentle valley Landing Pad ahead of the launch cliff
  const land = giantLanding(giant);
  const dLand = Math.hypot(x - land.x, z - land.z);
  const landOuter = LANDING.RADIUS * SIZE;
  if (dLand < landOuter) {
    const pad = 1 - smoothRange(dLand, LANDING.LEVEL * SIZE, landOuter);
    if (STYLE === 'basalt') {
      const a = Math.atan2(z - land.z, x - land.x);
      const hexR =
        dLand *
        (0.94 + 0.08 * Math.cos(((a % (Math.PI / 3)) - Math.PI / 6) * 2));
      const hexPad =
        1 - smoothRange(hexR, LANDING.LEVEL * SIZE * 1.05, landOuter * 0.82);
      out = out + (LANDING.Y - out) * hexPad;
    } else {
      const targetY = Math.max(waterLevel + 30, LANDING.Y);
      out = out + (targetY - out) * pad;
    }
  }

  return out;
}

/**
 * Surface styling metadata for terrain-gen.js & map-palette.js at (x, y, z) on
 * a giant mountain. Returns null outside the mountain's influence.
 */
export function giantSurface(x, y, z, steep, simplex, giant) {
  if (
    Math.abs(x - giant.X) > giant.REACH ||
    Math.abs(z - giant.Z) > giant.REACH
  ) {
    return null;
  }
  const r = Math.hypot(x - giant.X, z - giant.Z);
  const launch = giantLaunch(giant);
  const dLaunch = Math.hypot(x - launch.x, z - launch.z);
  const land = giantLanding(giant);
  const dLand = Math.hypot(x - land.x, z - land.z);

  const inMtn = r < giant.RADIUS ? smoothRange(giant.RADIUS - r, 120, 1250) : 0;
  const isLaunch =
    dLaunch < (LAUNCH_LEVEL + 42) * giant.SIZE
      ? 1 -
        smoothRange(
          dLaunch,
          LAUNCH_LEVEL * 0.62 * giant.SIZE,
          (LAUNCH_LEVEL + 42) * giant.SIZE
        )
      : 0;
  const isLanding =
    dLand < LANDING_LEVEL * 1.15 * giant.SIZE
      ? 1 -
        smoothRange(
          dLand,
          LANDING_LEVEL * 0.78 * giant.SIZE,
          LANDING_LEVEL * 1.15 * giant.SIZE
        )
      : 0;

  const weight = Math.max(inMtn, isLanding);
  if (weight <= 0.001) return null;

  // Organic multi-scale geological rock banding (avoids uniform zebra stripes)
  const warp =
    simplex.noise2D(x * 0.0008 + 11.3, z * 0.0008 - 7.1) * 4.5 +
    simplex.noise2D(x * 0.0024 - 3.7, z * 0.0024 + 19.4) * 1.4;
  const strata =
    (Math.sin(y * 0.0085 + warp) * 0.65 +
      Math.sin(y * 0.019 - warp * 0.6) * 0.35) *
      0.5 +
    0.5;
  const band = Math.abs(Math.sin(y * 0.0115 + warp * 0.7));
  const high = smoothRange(y, 1700, 3080);
  // Light frost/cloud-rime ONLY on the very highest sheltered crest of Table Mountain
  const frost =
    giant.STYLE === 'crest'
      ? smoothRange(y, 2880, 3260) * (1 - smoothRange(steep, 0.38, 0.68))
      : 0;

  return {
    style: giant.STYLE,
    weight,
    inMtn,
    strata,
    band,
    high,
    frost,
    isLaunch,
    isLanding,
  };
}
