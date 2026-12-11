// --- WOODEN JUMP RAMPS ---
// Weathered timber kickers set out here and there off the highways
// (terrain-gen.js findJumpRamp): the buggy drives up one and is thrown into
// the air off its lip, over a beach into the sea, off a lakeshore or a
// canyon's rim. Pure maths shared by the drawn ramp
// (terrain-geometry.js jumpRampGeo), the buggy (buggy.js sampleSurface)
// and the planes, so they can be tested in Node (scripts/test-ramps.js).

// Each ramp is RAMP_STRIDE numbers in a flat list: world x and z of the
// middle of its front edge (where the deck meets the ground), the height
// there, and its turn about y. Driving up it heads along
// (sin(rotY), cos(rotY)), as a model's +z turned by rotY.
export const RAMP_STRIDE = 4;

export const RAMP = {
  // Units (1 = 0.51 m): 24 long, 14 wide, its lip 6 up (about 12 x 7 x 3 m)
  LENGTH: 24,
  HALF_WIDTH: 7,
  HEIGHT: 6,
  // The deck curves up: its rise at the front edge and at the lip as a
  // share of HEIGHT / LENGTH, so the lip throws at 0.375 (about 21°)
  FRONT_SLOPE: 0.5,
  LIP_SLOPE: 1.5,
  // A deck no more than this above the tyres is driven onto (from the side
  // of its low end too); higher, its side or end is a wall
  STEP: 1.5,
  // The wall reaches this far past the deck's edges (the buggy's half
  // width), so the body stops at the side, not its middle
  WALL_PAD: 2.5,
};

/** The deck's height as a share of HEIGHT, t from 0 (front) to 1 (lip). */
export function rampProfile(t) {
  const a = RAMP.FRONT_SLOPE;
  const b = (RAMP.LIP_SLOPE - RAMP.FRONT_SLOPE) / 2;
  return a * t + b * t * t;
}

const _local = {along: 0, across: 0};
function toLocal(list, i, x, z) {
  const dx = x - list[i];
  const dz = z - list[i + 1];
  const s = Math.sin(list[i + 3]);
  const c = Math.cos(list[i + 3]);
  _local.along = dx * s + dz * c;
  _local.across = dx * c - dz * s;
  return _local;
}

/**
 * The highest ramp deck over (x, z) in a flat list of ramps, or -Infinity
 * where there's none.
 */
export function rampTopIn(list, x, z) {
  let top = -Infinity;
  for (let i = 0; i + RAMP_STRIDE <= list.length; i += RAMP_STRIDE) {
    const dx = x - list[i];
    const dz = z - list[i + 1];
    // Quick reject: no ramp reaches 30 units from its front edge
    if (dx * dx + dz * dz > 900) continue;
    const {along, across} = toLocal(list, i, x, z);
    if (along < 0 || along > RAMP.LENGTH) continue;
    if (Math.abs(across) > RAMP.HALF_WIDTH) continue;
    top = Math.max(
      top,
      list[i + 2] + RAMP.HEIGHT * rampProfile(along / RAMP.LENGTH)
    );
  }
  return top;
}

/**
 * The deck a buggy with its tyres at height y would rest on at (x, z): the
 * ramp's top where it can step onto it (no more than STEP above), or
 * -Infinity.
 */
export function rampDeckIn(list, x, z, y) {
  const top = rampTopIn(list, x, z);
  return top > -Infinity && y >= top - RAMP.STEP ? top : -Infinity;
}

function enteredFront(list, i, prevX, prevZ, along, across, y) {
  if (prevX === undefined || prevZ === undefined) return false;
  if (along < 0 || along > RAMP.LENGTH) return false;
  if (Math.abs(across) > RAMP.HALF_WIDTH) return false;
  const {along: along0, across: across0} = toLocal(list, i, prevX, prevZ);
  if (along0 > 0) return false;
  // Allow a legal uphill run-up slope (up to ~15%) when stepping onto the front
  if (y < list[i + 2] - RAMP.STEP - Math.max(0, -along0) * 0.2) return false;
  const t = along === along0 ? 1 : -along0 / (along - along0);
  const acrossFront = across0 + (across - across0) * t;
  return Math.abs(acrossFront) <= RAMP.HALF_WIDTH;
}

/**
 * Whether moving from (prevX, prevZ) to (x, z) with tyres at height y
 * crossed a ramp's low front edge onto its deck.
 */
export function rampEnteredIn(list, prevX, prevZ, x, z, y) {
  for (let i = 0; i + RAMP_STRIDE <= list.length; i += RAMP_STRIDE) {
    const dx = x - list[i];
    const dz = z - list[i + 1];
    if (dx * dx + dz * dz > 900) continue;
    const {along, across} = toLocal(list, i, x, z);
    if (enteredFront(list, i, prevX, prevZ, along, across, y)) return true;
  }
  return false;
}

/**
 * Whether a ramp's side or tall end stops something at (x, z) with its
 * tyres at height y: within WALL_PAD of the deck, which stands more than
 * STEP above it. (Its front edge, at the ground, never does.)
 */
export function rampBlocksIn(list, x, z, y, prevX, prevZ) {
  const pad = RAMP.WALL_PAD;
  for (let i = 0; i + RAMP_STRIDE <= list.length; i += RAMP_STRIDE) {
    const dx = x - list[i];
    const dz = z - list[i + 1];
    if (dx * dx + dz * dz > 1600) continue;
    const {along, across} = toLocal(list, i, x, z);
    if (along < 0 || along > RAMP.LENGTH + pad) continue;
    if (Math.abs(across) > RAMP.HALF_WIDTH + pad) continue;
    if (enteredFront(list, i, prevX, prevZ, along, across, y)) continue;
    const t = Math.min(1, along / RAMP.LENGTH);
    const top = list[i + 2] + RAMP.HEIGHT * rampProfile(t);
    if (top > y + RAMP.STEP) return true;
  }
  return false;
}
