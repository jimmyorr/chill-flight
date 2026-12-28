// --- FISHING: THE MODELS ---
// Handcrafted low-poly vertex-colored models for the three fishing spots
// (pond bank dock, coastal pier, wooden fishing skiff), plus the fishing rod,
// cork bobber, underwater fish shadow, and 3D catch models.
// All built at ~4 units per meter (matching lookout-model.js and ride.js),
// facing +z so the camera sits naturally looking out over the water.
import * as THREE from 'three';
import {Builder} from './rail-models.js';
import {box, post} from './ferry-models.js';

const WOOD = 0x8c6d4f;
const LIGHT_WOOD = 0xa88a68;
const DARK_WOOD = 0x56412f;
const PILING = 0x423326;
const HULL_BLUE = 0x3b6c8c;
const HULL_TRIM = 0xe8dec8;
const WICKER = 0xbe9558;
const TACKLE_RED = 0xc44b3d;
const TACKLE_CREAM = 0xf2e8d2;
const BRASS = 0xd6aa4b;
const IRON = 0x363f47;
const ROPE = 0xc9b283;
const CORK = 0xc99c66;
const BAMBOO = 0xb58d4c;
const LANTERN_GLOW = 0xffd584;

const _triA = new THREE.Vector3();
const _triB = new THREE.Vector3();
const _triN = new THREE.Vector3();
const _triCol = new THREE.Color();

function faceTri(b, p0, p1, p2, hex) {
  _triA.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
  _triB.set(p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]);
  _triN.crossVectors(_triA, _triB).normalize();
  _triCol.set(hex);
  for (const p of [p0, p1, p2]) {
    b.pos.push(p[0], p[1], p[2]);
    b.col.push(_triCol.r, _triCol.g, _triCol.b);
    b.nrm.push(_triN.x, _triN.y, _triN.z);
  }
}

function faceQuad(b, p0, p1, p2, p3, hex) {
  faceTri(b, p0, p1, p2, hex);
  faceTri(b, p0, p2, p3, hex);
}

export const FISHING_EYE = {
  pond: {x: 0, y: 4.9, z: -1.6},
  pier: {x: 0, y: 5.3, z: 8.4},
  boat: {x: 0, y: 4.7, z: -1.8},
};

// Local (x, z) positions of the coastal pier's submerged wooden pilings,
// used by fishing.js to draw subtle concentric contact rings in the water.
export const PIER_PILINGS = [
  [-4.4, 2.0],
  [4.4, 2.0],
  [-4.4, 9.5],
  [4.4, 9.5],
  [-4.4, 16.5],
  [4.4, 16.5],
];

// Cozy wooden tackle box + wicker basket helper placed on pond deck, pier, or boat
function addTackleCorner(b, tx, ty, tz) {
  // Red-and-cream tackle box
  box(b, tx - 1.1, tx + 1.1, ty, ty + 0.72, tz - 0.65, tz + 0.65, TACKLE_RED);
  box(
    b,
    tx - 1.14,
    tx + 1.14,
    ty + 0.72,
    ty + 0.96,
    tz - 0.68,
    tz + 0.68,
    TACKLE_CREAM
  );
  box(b, tx - 0.4, tx + 0.4, ty + 0.96, ty + 1.16, tz - 0.1, tz + 0.1, IRON);
  // Brass clasp on the front
  box(
    b,
    tx - 0.16,
    tx + 0.16,
    ty + 0.56,
    ty + 0.8,
    tz + 0.64,
    tz + 0.72,
    BRASS
  );
}

function addLanternPost(b, x, y, z) {
  post(b, x, z, y, y + 4.4, 0.16, 0.14, DARK_WOOD, 6);
  // Short bracket arm toward center
  const dir = x > 0 ? -1 : 1;
  box(
    b,
    Math.min(x, x + dir * 1.1),
    Math.max(x, x + dir * 1.1),
    y + 4.2,
    y + 4.38,
    z - 0.1,
    z + 0.1,
    IRON
  );
  const lx = x + dir * 0.95;
  post(b, lx, z, y + 3.9, y + 4.2, 0.08, 0.08, IRON, 5);
  post(b, lx, z, y + 3.65, y + 3.92, 0.36, 0.16, BRASS, 6);
  post(b, lx, z, y + 2.95, y + 3.65, 0.28, 0.28, LANTERN_GLOW, 6);
  post(b, lx, z, y + 2.8, y + 2.95, 0.34, 0.3, BRASS, 6);
}

/**
 * Pond bank spot: a small weathered wooden riverside landing tucked at the
 * edge of the water with a folding stool, wicker creel, tackle box, and lantern.
 * Deck top sits at y = 0, facing +z out over the pond.
 */
export function fishingPondDeckModel() {
  const b = new Builder();
  const halfW = 5.4;
  const z0 = -3.8;
  const z1 = 4.6;
  const planks = 11;
  const pw = (halfW * 2) / planks;
  for (let i = 0; i < planks; i++) {
    const x = -halfW + i * pw;
    const hex = [0x917457, 0x86694c, 0x9c7f60][(i * 5) % 3];
    box(b, x + 0.05, x + pw - 0.05, -0.22, 0, z0, z1, hex);
  }
  // Support joists & short timber pilings into the bank/shallows
  box(
    b,
    -halfW + 0.2,
    halfW - 0.2,
    -0.58,
    -0.22,
    z0 + 0.5,
    z0 + 1.0,
    DARK_WOOD
  );
  box(
    b,
    -halfW + 0.2,
    halfW - 0.2,
    -0.58,
    -0.22,
    z1 - 1.1,
    z1 - 0.6,
    DARK_WOOD
  );
  for (const x of [-halfW + 0.6, 0, halfW - 0.6]) {
    for (const z of [z0 + 0.75, z1 - 0.85]) {
      post(b, x, z, -10, -0.2, 0.34, 0.34, PILING, 6);
    }
  }
  // Front corner bumper posts
  for (const s of [-1, 1]) {
    post(b, s * (halfW - 0.45), z1 - 0.45, -10, 1.35, 0.36, 0.34, PILING, 6);
  }
  // Wicker fish creel basket on the left
  box(b, -4.4, -2.5, 0, 1.35, 1.3, 2.7, WICKER);
  box(b, -4.45, -2.45, 1.35, 1.52, 1.25, 2.75, 0xa17a43);
  // Tackle box on the right
  addTackleCorner(b, 3.3, 0, 2.0);
  // Warm thermos beside the tackle box
  post(b, 1.9, 2.6, 0, 1.05, 0.22, 0.22, 0x3b6d5a, 8);
  post(b, 1.9, 2.6, 1.05, 1.28, 0.23, 0.21, TACKLE_CREAM, 8);
  // Lantern post on left corner
  addLanternPost(b, -4.7, 0, 3.6);
  return b.geometry();
}

/**
 * Coastal pier spot: long weathered wooden dock running out from the bank
 * (`z = -12` to `z = +17.5`) on pilings with mooring cleats, coiled rope,
 * tackle crate, and warm harbour lantern. Deck top sits at y = 0.
 */
export function fishingPierModel() {
  const b = new Builder();
  const halfW = 4.9;
  const z0 = -12.0;
  const z1 = 17.5;
  // Crosswise deck planks running along the pier
  const plankLen = 1.15;
  const count = Math.floor((z1 - z0) / plankLen);
  for (let i = 0; i < count; i++) {
    const pz0 = z0 + i * plankLen;
    const pz1 = pz0 + plankLen - 0.08;
    const hex = [0x8c7258, 0x80674e, 0x967c62][(i * 7) % 3];
    box(b, -halfW, halfW, -0.24, 0, pz0, pz1, hex);
  }
  // Side stringers
  for (const s of [-1, 1]) {
    box(
      b,
      s * (halfW - 0.5) - 0.25,
      s * (halfW - 0.5) + 0.25,
      -0.72,
      -0.24,
      z0,
      z1,
      DARK_WOOD
    );
  }
  // Heavy wooden pilings reaching deep into the seabed (matching PIER_PILINGS)
  for (const [px, pz] of PIER_PILINGS) {
    post(b, px, pz, -18, 1.85, 0.42, 0.39, PILING, 7);
    // Pale rope wrap near the top of the front pilings
    if (pz > 14) {
      post(b, px, pz, 1.1, 1.45, 0.45, 0.45, ROPE, 7);
    }
  }
  // Back shore pilings
  for (const px of [-4.4, 4.4]) {
    post(b, px, -5.5, -14, -0.2, 0.4, 0.38, PILING, 7);
  }
  // Low side curb rails along the outer half
  for (const s of [-1, 1]) {
    box(
      b,
      s * (halfW - 0.22) - 0.14,
      s * (halfW - 0.22) + 0.14,
      0,
      0.34,
      2.0,
      z1 - 0.4,
      LIGHT_WOOD
    );
  }
  // Wooden bait crate + tackle box near the end of the pier
  box(b, 2.2, 4.1, 0, 1.45, 13.4, 15.2, LIGHT_WOOD);
  box(b, 2.25, 4.05, 1.45, 1.56, 13.45, 15.15, WOOD);
  addTackleCorner(b, 3.1, 1.56, 14.3);
  // Coiled mooring rope on the left
  post(b, -3.2, 15.0, 0, 0.36, 0.9, 0.82, ROPE, 10);
  post(b, -3.2, 15.0, 0.32, 0.52, 0.55, 0.48, ROPE, 8);
  // Lantern post on the front-left corner
  addLanternPost(b, -4.3, 0, 16.4);
  return b.geometry();
}

/**
 * Open-water fishing boat: cozy wooden skiff with painted hull, bench thwarts,
 * tucked wooden oars, bait bucket, tackle box, and bow lantern.
 * Waterline sits around y = 0; bow points toward +z.
 */
export function fishingBoatModel() {
  const b = new Builder();
  // Cross-section profile from stern (z = -7.2) to pointed bow (z = +8.6)
  const sections = [
    {z: -7.2, halfW: 2.3, bottomY: -0.55, topY: 1.55},
    {z: -4.2, halfW: 3.1, bottomY: -0.78, topY: 1.52},
    {z: 0.0, halfW: 3.4, bottomY: -0.85, topY: 1.58},
    {z: 4.0, halfW: 2.75, bottomY: -0.72, topY: 1.75},
    {z: 6.8, halfW: 1.35, bottomY: -0.45, topY: 1.98},
    {z: 8.6, halfW: 0.16, bottomY: -0.1, topY: 2.15},
  ];
  // Outer hull planks + inner floor
  for (let i = 0; i < sections.length - 1; i++) {
    const a = sections[i];
    const c = sections[i + 1];
    // Left & right side walls (outer + inner wall via thick strip)
    for (const s of [-1, 1]) {
      const ax = s * a.halfW;
      const cx = s * c.halfW;
      const abx = s * a.halfW * 0.68;
      const cbx = s * c.halfW * 0.68;
      // Lower hull blue
      const midYa = a.bottomY + (a.topY - a.bottomY) * 0.72;
      const midYc = c.bottomY + (c.topY - c.bottomY) * 0.72;
      if (s === 1) {
        faceQuad(
          b,
          [abx, a.bottomY, a.z],
          [cbx, c.bottomY, c.z],
          [cx, midYc, c.z],
          [ax, midYa, a.z],
          HULL_BLUE
        );
        faceQuad(
          b,
          [ax, midYa, a.z],
          [cx, midYc, c.z],
          [cx, c.topY, c.z],
          [ax, a.topY, a.z],
          HULL_TRIM
        );
        // Inner planking (floor sits above waterline so bilge stays dry)
        faceQuad(
          b,
          [ax * 0.91, a.topY, a.z],
          [cx * 0.91, c.topY, c.z],
          [cbx * 0.88, 0.36, c.z],
          [abx * 0.88, 0.36, a.z],
          LIGHT_WOOD
        );
        // Gunwale cap
        faceQuad(
          b,
          [ax * 0.9, a.topY + 0.04, a.z],
          [ax * 1.04, a.topY + 0.04, a.z],
          [cx * 1.04, c.topY + 0.04, c.z],
          [cx * 0.9, c.topY + 0.04, c.z],
          WOOD
        );
      } else {
        faceQuad(
          b,
          [cbx, c.bottomY, c.z],
          [abx, a.bottomY, a.z],
          [ax, midYa, a.z],
          [cx, midYc, c.z],
          HULL_BLUE
        );
        faceQuad(
          b,
          [cx, midYc, c.z],
          [ax, midYa, a.z],
          [ax, a.topY, a.z],
          [cx, c.topY, c.z],
          HULL_TRIM
        );
        faceQuad(
          b,
          [cx * 0.91, c.topY, c.z],
          [ax * 0.91, a.topY, a.z],
          [abx * 0.88, 0.36, a.z],
          [cbx * 0.88, 0.36, c.z],
          LIGHT_WOOD
        );
        faceQuad(
          b,
          [cx * 0.9, c.topY + 0.04, c.z],
          [cx * 1.04, c.topY + 0.04, c.z],
          [ax * 1.04, a.topY + 0.04, a.z],
          [ax * 0.9, a.topY + 0.04, a.z],
          WOOD
        );
      }
    }
    // Bottom & dry inner floor deck
    faceQuad(
      b,
      [-a.halfW * 0.68, a.bottomY, a.z],
      [a.halfW * 0.68, a.bottomY, a.z],
      [c.halfW * 0.68, c.bottomY, c.z],
      [-c.halfW * 0.68, c.bottomY, c.z],
      DARK_WOOD
    );
    faceQuad(
      b,
      [-a.halfW * 0.84, 0.36, a.z],
      [-c.halfW * 0.84, 0.36, c.z],
      [c.halfW * 0.84, 0.36, c.z],
      [a.halfW * 0.84, 0.36, a.z],
      WOOD
    );
  }
  // Stern transom
  const st = sections[0];
  box(
    b,
    -st.halfW,
    st.halfW,
    st.bottomY,
    st.topY,
    st.z - 0.22,
    st.z + 0.15,
    HULL_BLUE
  );
  box(
    b,
    -st.halfW,
    st.halfW,
    st.topY - 0.38,
    st.topY + 0.06,
    st.z - 0.24,
    st.z + 0.18,
    WOOD
  );

  // Wooden bench thwarts (aft seat, mid seat, bow deck)
  box(b, -2.4, 2.4, 0.72, 0.98, -5.6, -4.1, LIGHT_WOOD);
  box(b, -2.9, 2.9, 0.72, 0.98, -1.8, -0.3, LIGHT_WOOD);
  box(b, -2.2, 2.2, 0.82, 1.08, 3.6, 5.2, LIGHT_WOOD);
  // Small triangular bow cap
  box(b, -1.2, 1.2, 1.38, 1.62, 5.4, 7.2, WOOD);

  // Tucked wooden oars resting along the gunwales
  for (const s of [-1, 1]) {
    box(b, s * 2.45 - 0.12, s * 2.45 + 0.12, 1.58, 1.78, -4.6, 3.5, BAMBOO);
    box(b, s * 2.45 - 0.28, s * 2.45 + 0.28, 1.6, 1.74, -6.2, -4.5, LIGHT_WOOD);
  }

  // Bait bucket and tackle box on the forward bench
  post(b, -1.35, 4.3, 1.08, 2.05, 0.56, 0.66, 0x8ea6b5, 8);
  post(b, -1.35, 4.3, 1.95, 2.08, 0.52, 0.52, 0x3b7699, 8);
  addTackleCorner(b, 1.0, 1.08, 4.35);

  // Warm bow lantern on a short brass stand
  post(b, 0, 6.6, 1.62, 2.6, 0.12, 0.12, BRASS, 6);
  post(b, 0, 6.6, 2.6, 3.25, 0.28, 0.28, LANTERN_GLOW, 6);
  post(b, 0, 6.6, 3.25, 3.55, 0.34, 0.12, BRASS, 6);

  return b.geometry();
}

/**
 * Hand-held fishing rod extending forward from origin (0, 0, 0) along +z / +y.
 * Tip sits near (0, 2.75, 11.2) in local coordinates.
 */
export const ROD_TIP_LOCAL = new THREE.Vector3(0, 2.75, 11.2);

export function fishingRodModel() {
  const b = new Builder();
  // Cork grip handle
  const segs = 12;
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const z = -1.2 + u * 12.4;
    // Slight natural graceful upward arch toward the tip
    const y = u * 2.95 - u * u * 0.2;
    const r = u < 0.16 ? 0.14 : 0.11 * (1 - u * 0.72);
    pts.push({z, y, r, u});
  }
  const sides = 6;
  for (let i = 0; i < segs; i++) {
    const a = pts[i];
    const c = pts[i + 1];
    const hex = a.u < 0.15 ? CORK : a.u < 0.2 ? IRON : BAMBOO;
    for (let k = 0; k < sides; k++) {
      const a0 = (k / sides) * Math.PI * 2;
      const a1 = ((k + 1) / sides) * Math.PI * 2;
      faceQuad(
        b,
        [Math.cos(a0) * a.r, a.y + Math.sin(a0) * a.r, a.z],
        [Math.cos(a1) * a.r, a.y + Math.sin(a1) * a.r, a.z],
        [Math.cos(a1) * c.r, c.y + Math.sin(a1) * c.r, c.z],
        [Math.cos(a0) * c.r, c.y + Math.sin(a0) * c.r, c.z],
        hex
      );
    }
  }
  // Spinning reel mounted under the grip
  box(b, -0.1, 0.1, -0.1, 0.45, 0.55, 0.95, IRON);
  post(b, 0, 1.05, -0.45, -0.05, 0.34, 0.34, 0x9aa6b2, 8);
  // Reel crank handle on right side
  box(b, 0.1, 0.52, -0.32, -0.22, 0.65, 0.75, BRASS);
  box(b, 0.45, 0.58, -0.48, -0.12, 0.62, 0.78, DARK_WOOD);
  // Small metal line guides along the underside of the rod
  for (const idx of [4, 7, 10, 12]) {
    const p = pts[idx];
    box(b, -0.05, 0.05, p.y - 0.18, p.y - 0.02, p.z - 0.04, p.z + 0.04, IRON);
  }
  return b.geometry();
}

/** Classic red-and-white cork bobber float, centered at waterline (y = 0). */
export function bobberModel() {
  const b = new Builder();
  // Bottom white half
  post(b, 0, 0, -0.42, -0.15, 0.16, 0.42, TACKLE_CREAM, 8);
  post(b, 0, 0, -0.15, 0.04, 0.42, 0.46, TACKLE_CREAM, 8);
  // Top bright red half
  post(b, 0, 0, 0.04, 0.32, 0.46, 0.36, TACKLE_RED, 8);
  post(b, 0, 0, 0.32, 0.48, 0.36, 0.12, TACKLE_RED, 8);
  // Little white tip stem for crisp visibility on sunlit water
  post(b, 0, 0, 0.48, 0.88, 0.06, 0.04, TACKLE_CREAM, 6);
  return b.geometry();
}

/** Flat dark underwater fish silhouette for ambient swimming below the surface. */
export function fishShadowModel() {
  const b = new Builder();
  const dark = 0x102938;
  const tail = 0x18384a;
  // Streamlined diamond body pointing toward +z
  faceTri(b, [0, 0, 2.2], [0.65, 0, 0.4], [-0.65, 0, 0.4], dark);
  faceTri(b, [0.65, 0, 0.4], [0, 0, -1.6], [-0.65, 0, 0.4], dark);
  // Forked tail fin
  faceTri(b, [0, 0, -1.3], [0.75, 0, -2.5], [0, 0, -2.0], tail);
  faceTri(b, [0, 0, -1.3], [0, 0, -2.0], [-0.75, 0, -2.5], tail);
  // Pectoral fins
  faceTri(b, [0.45, 0, 0.5], [1.2, 0, -0.35], [0.3, 0, -0.3], tail);
  faceTri(b, [-0.45, 0, 0.5], [-0.3, 0, -0.3], [-1.2, 0, -0.35], tail);
  return b.geometry();
}

/**
 * Stylized 3D catch model for the celebratory reveal after reeling in.
 * Supports fish ('trout', 'round', 'sleek', 'squid') and cozy surprises
 * ('turtle', 'starfish', 'boot', 'bottle', 'compass').
 */
export function catchModel(
  shape = 'trout',
  colors = {body: 0x6ea69e, belly: 0xeadfd0, accent: 0xe27c8c, fin: 0x4b7470}
) {
  const b = new Builder();
  const {body, belly, accent, fin} = colors;

  if (shape === 'boot') {
    // Cozy old rubber boot
    post(b, 0, -0.15, -0.4, 1.3, 0.52, 0.58, body, 8);
    post(b, 0, -0.15, 1.15, 1.35, 0.62, 0.62, accent, 8);
    box(b, -0.5, 0.5, -0.65, 0.15, -0.65, 1.15, body);
    box(b, -0.54, 0.54, -0.78, -0.62, -0.7, 1.2, belly);
    return b.geometry();
  }

  if (shape === 'bottle') {
    // Glass message bottle with rolled paper inside & cork stopper
    post(b, 0, 0, -1.0, 0.35, 0.52, 0.52, body, 8);
    post(b, 0, 0, 0.35, 0.72, 0.52, 0.2, body, 8);
    post(b, 0, 0, 0.72, 1.15, 0.2, 0.2, body, 8);
    post(b, 0, 0, 1.15, 1.42, 0.18, 0.22, accent, 8);
    // Paper scroll band
    post(b, 0, 0, -0.6, 0.15, 0.54, 0.54, belly, 8);
    return b.geometry();
  }

  if (shape === 'compass') {
    // Shiny brass pocket compass
    post(b, 0, 0, -0.22, 0.22, 0.88, 0.88, body, 12);
    post(b, 0, 0, 0.2, 0.25, 0.72, 0.72, belly, 12);
    // Red north needle
    faceTri(b, [0, 0.28, 0.58], [0.14, 0.28, 0], [-0.14, 0.28, 0], accent);
    faceTri(b, [0, 0.28, -0.58], [-0.14, 0.28, 0], [0.14, 0.28, 0], IRON);
    // Top ring loop
    box(b, -0.16, 0.16, -0.08, 0.08, 0.88, 1.16, fin);
    return b.geometry();
  }

  if (shape === 'starfish') {
    // 5-armed harbor starfish
    const arms = 5;
    for (let i = 0; i < arms; i++) {
      const a0 = (i / arms) * Math.PI * 2;
      const aL = a0 - Math.PI / arms;
      const aR = a0 + Math.PI / arms;
      const tip = [Math.sin(a0) * 1.4, 0, Math.cos(a0) * 1.4];
      const left = [Math.sin(aL) * 0.45, 0.05, Math.cos(aL) * 0.45];
      const right = [Math.sin(aR) * 0.45, 0.05, Math.cos(aR) * 0.45];
      const top = [0, 0.36, 0];
      const bot = [0, -0.18, 0];
      faceTri(b, top, tip, right, body);
      faceTri(b, top, left, tip, accent);
      faceTri(b, bot, right, tip, belly);
      faceTri(b, bot, tip, left, belly);
    }
    return b.geometry();
  }

  if (shape === 'turtle') {
    // Domed shell + cute head + 4 paddles
    post(b, 0, 0, -0.15, 0.48, 0.95, 0.55, body, 8);
    post(b, 0, 0, -0.25, -0.12, 0.92, 0.95, belly, 8);
    // Head
    box(b, -0.26, 0.26, -0.05, 0.34, 0.88, 1.48, fin);
    box(b, -0.28, 0.28, 0.06, 0.2, 1.05, 1.32, accent);
    // Four flippers
    for (const s of [-1, 1]) {
      box(b, s * 0.85, s * 1.42, -0.12, 0.08, 0.22, 0.72, fin);
      box(b, s * 0.75, s * 1.25, -0.12, 0.08, -0.78, -0.35, fin);
    }
    return b.geometry();
  }

  if (shape === 'squid') {
    // Pointed mantle + glowing side fins + trailing tentacles
    post(b, 0, 0, -0.2, 1.35, 0.48, 0.08, body, 8);
    post(b, 0, 0, -0.5, -0.2, 0.38, 0.48, belly, 8);
    // Glowing diamond fins
    faceTri(b, [0, 1.25, 0], [0.85, 0.65, 0], [0, 0.35, 0], accent);
    faceTri(b, [0, 1.25, 0], [0, 0.35, 0], [-0.85, 0.65, 0], accent);
    // Tentacles
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const x = Math.cos(a) * 0.26;
      const z = Math.sin(a) * 0.26;
      post(b, x, z, -1.45, -0.45, 0.05, 0.09, i % 2 ? fin : accent, 5);
    }
    return b.geometry();
  }

  // Stylized low-poly fish ('trout', 'round', 'sleek')
  const len = shape === 'sleek' ? 1.8 : shape === 'round' ? 1.2 : 1.5;
  const tall = shape === 'round' ? 0.85 : shape === 'sleek' ? 0.48 : 0.6;
  const wide = shape === 'round' ? 0.36 : 0.34;
  const nose = [0, 0.04, len];
  const tailBase = [0, 0, -len * 0.88];
  const top = [0, tall, len * 0.08];
  const bot = [0, -tall * 0.82, len * 0.08];
  const rMid = [wide, 0.04, len * 0.12];
  const lMid = [-wide, 0.04, len * 0.12];

  // Upper body
  faceTri(b, nose, top, rMid, body);
  faceTri(b, nose, lMid, top, body);
  faceTri(b, top, tailBase, rMid, body);
  faceTri(b, top, lMid, tailBase, body);
  // Lower belly
  faceTri(b, nose, rMid, bot, belly);
  faceTri(b, nose, bot, lMid, belly);
  faceTri(b, rMid, tailBase, bot, belly);
  faceTri(b, bot, tailBase, lMid, belly);
  // Side accent stripe
  box(
    b,
    -wide * 0.96,
    wide * 0.96,
    -0.06,
    0.1,
    -len * 0.42,
    len * 0.56,
    accent
  );
  // Dorsal fin
  faceQuad(
    b,
    [-0.04, tall * 0.72, len * 0.2],
    [0.04, tall * 0.72, len * 0.2],
    [0.04, tall * 1.38, -len * 0.25],
    [-0.04, tall * 1.38, -len * 0.25],
    fin
  );
  // Forked tail fin
  const tOut = -len * 1.48;
  faceTri(b, tailBase, [0, tall * 0.82, tOut], [0, 0, -len * 1.18], fin);
  faceTri(b, tailBase, [0, 0, -len * 1.18], [0, -tall * 0.78, tOut], fin);
  // Pectoral fins
  faceTri(
    b,
    [wide * 0.85, -0.05, len * 0.28],
    [wide * 1.8, -0.25, -len * 0.06],
    [wide * 0.75, -0.18, -len * 0.02],
    fin
  );
  faceTri(
    b,
    [-wide * 0.85, -0.05, len * 0.28],
    [-wide * 0.75, -0.18, -len * 0.02],
    [-wide * 1.8, -0.25, -len * 0.06],
    fin
  );
  // Eyes on both sides
  for (const s of [-1, 1]) {
    box(
      b,
      s * wide * 0.55 - 0.07,
      s * wide * 0.55 + 0.07,
      0.08,
      0.22,
      len * 0.54,
      len * 0.68,
      0x182026
    );
  }
  return b.geometry();
}
