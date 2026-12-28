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
  pond: {x: 0, y: 4.9, z: 2.6},
  pier: {x: 0, y: 5.3, z: 8.4},
  boat: {x: 0, y: 4.7, z: -1.8},
};

// Companion dog seat positions (deck-local, screen-left opposite the rod,
// verified clear of creel/tackle box and visible on both 390x844 and 1280x720).
export const FISHING_DOG_SEAT = {
  pond: {x: 1.4, y: 0, z: 8.5, yaw: -0.25},
  pier: {x: 1.5, y: 0, z: 16.3, yaw: -0.22},
  boat: {x: 0.85, y: 1.08, z: 4.35, yaw: -0.18},
};

// Deck-local lantern bulb centers for dusk/night emissive glow & water reflection.
export const FISHING_LANTERN_LOCAL = {
  pond: {x: -3.75, y: 3.3, z: 8.4},
  pier: {x: -3.35, y: 3.3, z: 16.4},
  boat: {x: 0, y: 2.92, z: 6.6},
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
 * Pond bank spot: a weathered wooden riverside dock extending from the bank
 * (`z = -4.5`) out over clear pond water (`z = +9.6`), with wicker creel,
 * tackle box, thermos, and warm lantern. Deck top sits at y = 0, facing +z.
 */
export function fishingPondDeckModel() {
  const b = new Builder();
  const halfW = 5.4;
  const z0 = -4.5;
  const z1 = 9.6;
  const planks = 11;
  const pw = (halfW * 2) / planks;
  for (let i = 0; i < planks; i++) {
    const x = -halfW + i * pw;
    const hex = [0x917457, 0x86694c, 0x9c7f60][(i * 5) % 3];
    box(b, x + 0.05, x + pw - 0.05, -0.22, 0, z0, z1, hex);
  }
  // Support joists & timber pilings reaching firmly into the bank and pond bed
  for (const jz of [z0 + 0.8, 2.2, z1 - 0.9]) {
    box(
      b,
      -halfW + 0.2,
      halfW - 0.2,
      -0.58,
      -0.22,
      jz - 0.25,
      jz + 0.25,
      DARK_WOOD
    );
    for (const x of [-halfW + 0.6, 0, halfW - 0.6]) {
      post(b, x, jz, -14, -0.2, 0.34, 0.34, PILING, 6);
    }
  }
  // Front corner bumper posts
  for (const s of [-1, 1]) {
    post(b, s * (halfW - 0.45), z1 - 0.45, -14, 1.35, 0.36, 0.34, PILING, 6);
  }
  // Wicker fish creel basket on the left
  box(b, -4.4, -2.5, 0, 1.35, 5.6, 7.0, WICKER);
  box(b, -4.45, -2.45, 1.35, 1.52, 5.55, 7.05, 0xa17a43);
  // Tackle box on the right
  addTackleCorner(b, 3.3, 0, 6.3);
  // Warm thermos beside the tackle box
  post(b, 1.9, 6.9, 0, 1.05, 0.22, 0.22, 0x3b6d5a, 8);
  post(b, 1.9, 6.9, 1.05, 1.28, 0.23, 0.21, TACKLE_CREAM, 8);
  // Lantern post on front-left corner
  addLanternPost(b, -4.7, 0, 8.4);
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

  // Bait bucket on forward bench (right side); tackle box tucked on aft seat
  // so the forward bench leaves a cozy perch for the companion dog.
  post(b, -1.45, 4.3, 1.08, 2.05, 0.56, 0.66, 0x8ea6b5, 8);
  post(b, -1.45, 4.3, 1.95, 2.08, 0.52, 0.52, 0x3b7699, 8);
  addTackleCorner(b, 1.15, 0.98, -4.85);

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
  // Slim cork grip handle + flexible 12-segment bamboo shaft
  const segs = 12;
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const z = -1.2 + u * 12.4;
    // Slight natural graceful upward arch toward the tip
    const y = u * 2.95 - u * u * 0.2;
    const r = u < 0.16 ? 0.105 : 0.078 * (1 - u * 0.72);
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
  box(b, -0.075, 0.075, -0.08, 0.38, 0.55, 0.92, IRON);
  post(b, 0, 1.02, -0.4, -0.04, 0.26, 0.26, 0x9aa6b2, 8);
  // Reel crank handle on right side
  box(b, 0.08, 0.42, -0.27, -0.19, 0.65, 0.73, BRASS);
  box(b, 0.36, 0.47, -0.4, -0.1, 0.63, 0.76, DARK_WOOD);
  // Small metal line guides along the underside of the rod
  for (const idx of [4, 7, 10, 12]) {
    const p = pts[idx];
    box(
      b,
      -0.036,
      0.036,
      p.y - 0.14,
      p.y - 0.015,
      p.z - 0.03,
      p.z + 0.03,
      IRON
    );
  }
  const geo = b.geometry();
  const posAttr = geo.attributes.position;
  const restPos = new Float32Array(posAttr.array);
  const uCoord = new Float32Array(posAttr.count);
  for (let i = 0; i < posAttr.count; i++) {
    const z = restPos[i * 3 + 2];
    uCoord[i] = Math.max(0, Math.min(1, (z + 1.2) / 12.4));
  }
  geo.userData.restPos = restPos;
  geo.userData.uCoord = uCoord;
  return geo;
}

/**
 * Smoothly bows the bamboo rod vertices past the grip (u > 0.2) and writes the
 * matching flexed tip coordinate into `outTip` so the fishing line stays locked.
 */
export function deformRodGeometry(geo, bend = 0, sway = 0, outTip = null) {
  const rest = geo.userData.restPos;
  const uCoord = geo.userData.uCoord;
  if (rest && uCoord) {
    const arr = geo.attributes.position.array;
    const n = uCoord.length;
    for (let i = 0; i < n; i++) {
      const o = i * 3;
      const u = uCoord[i];
      if (u > 0.2) {
        const w = (u - 0.2) * (u - 0.2);
        arr[o] = rest[o] + sway * w * 2.4;
        arr[o + 1] = rest[o + 1] - bend * w * 5.2;
        arr[o + 2] = rest[o + 2] - bend * bend * w * 1.1;
      } else {
        arr[o] = rest[o];
        arr[o + 1] = rest[o + 1];
        arr[o + 2] = rest[o + 2];
      }
    }
    geo.attributes.position.needsUpdate = true;
  }
  if (outTip) {
    const wTip = 0.8 * 0.8;
    outTip.set(
      ROD_TIP_LOCAL.x + sway * wTip * 2.4,
      ROD_TIP_LOCAL.y - bend * wTip * 5.2,
      ROD_TIP_LOCAL.z - bend * bend * wTip * 1.1
    );
  }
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

/** Smooth organic underwater fish silhouette for ambient swimming below water. */
export function fishShadowModel() {
  const b = new Builder();
  const dark = 0x102938;
  const tail = 0x18384a;
  // Multi-segment tapered fish body facing +z
  const spine = [
    [2.3, 0.06],
    [1.65, 0.42],
    [0.75, 0.62],
    [-0.15, 0.54],
    [-1.0, 0.32],
    [-1.65, 0.14],
  ];
  for (let i = 0; i < spine.length - 1; i++) {
    const [z0, w0] = spine[i];
    const [z1, w1] = spine[i + 1];
    faceQuad(b, [-w0, 0, z0], [w0, 0, z0], [w1, 0, z1], [-w1, 0, z1], dark);
  }
  // Swept forked tail fin
  faceTri(b, [0, 0, -1.55], [0.82, 0, -2.65], [0, 0, -2.15], tail);
  faceTri(b, [0, 0, -1.55], [0, 0, -2.15], [-0.82, 0, -2.65], tail);
  // Swept pectoral fins
  faceTri(b, [0.46, 0, 0.85], [1.28, 0, -0.05], [0.42, 0, -0.05], tail);
  faceTri(b, [-0.46, 0, 0.85], [-0.42, 0, -0.05], [-1.28, 0, -0.05], tail);
  return b.geometry();
}

// --- SCULPTED LOW-POLY CATCH BUILDERS ---
function shadeHex(hex, mul) {
  const r = Math.min(255, Math.max(0, Math.round(((hex >> 16) & 0xff) * mul)));
  const g = Math.min(255, Math.max(0, Math.round(((hex >> 8) & 0xff) * mul)));
  const b = Math.min(255, Math.max(0, Math.round((hex & 0xff) * mul)));
  return (r << 16) | (g << 8) | b;
}

function blendHex(a, b, t) {
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  return (
    (Math.round(ar + (br - ar) * t) << 16) |
    (Math.round(ag + (bg - ag) * t) << 8) |
    Math.round(ab + (bb - ab) * t)
  );
}

/**
 * Watertight beveled 3D fin in the YZ plane (for dorsal, anal, and tail fins).
 * `ptsYZ` is an array of [y, z] ordered counter-clockwise when viewed from +X;
 * `thicks` is half-thickness per vertex.
 */
function addVerticalFin(b, ptsYZ, thicks, hex) {
  const n = ptsYZ.length;
  const sideHex = hex;
  const edgeHex = shadeHex(hex, 0.86);
  const rPts = ptsYZ.map(([y, z], i) => [thicks[i], y, z]);
  const lPts = ptsYZ.map(([y, z], i) => [-thicks[i], y, z]);
  // Fan both flat side faces from vertex 0
  for (let i = 1; i < n - 1; i++) {
    faceTri(b, rPts[0], rPts[i], rPts[i + 1], sideHex);
    faceTri(b, lPts[0], lPts[i + 1], lPts[i], sideHex);
  }
  // Perimeter bevel quads so the fin reads solid edge-on
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faceQuad(b, rPts[i], lPts[i], lPts[j], rPts[j], edgeHex);
  }
}

/**
 * Watertight 6-face swept side fin (pectoral or pelvic), cleanly mirrored for
 * side = +1 (right) and side = -1 (left) with outward CCW normals on both.
 */
function addSideFin(b, side, rootF, rootB, tipB, tipF, tRoot, tTip, hex) {
  const s = side >= 0 ? 1 : -1;
  const p = [
    [s * rootF[0], rootF[1] + tRoot, rootF[2]],
    [s * rootF[0], rootF[1] - tRoot, rootF[2]],
    [s * rootB[0], rootB[1] - tRoot * 0.8, rootB[2]],
    [s * rootB[0], rootB[1] + tRoot * 0.8, rootB[2]],
    [s * tipF[0], tipF[1] + tTip, tipF[2]],
    [s * tipF[0], tipF[1] - tTip, tipF[2]],
    [s * tipB[0], tipB[1] - tTip, tipB[2]],
    [s * tipB[0], tipB[1] + tTip, tipB[2]],
  ];
  const darkHex = shadeHex(hex, 0.86);
  const quads = [
    [0, 3, 7, 4, hex],
    [1, 5, 6, 2, darkHex],
    [0, 4, 5, 1, darkHex],
    [3, 2, 6, 7, darkHex],
    [4, 7, 6, 5, hex],
    [0, 1, 2, 3, darkHex],
  ];
  for (const [i0, i1, i2, i3, c] of quads) {
    if (s > 0) {
      faceQuad(b, p[i0], p[i1], p[i2], p[i3], c);
    } else {
      faceQuad(b, p[i0], p[i3], p[i2], p[i1], c);
    }
  }
}

/** Builds an 8-point anatomical oval cross-section ring at station `st`. */
function fishRing(st) {
  const {z, rx, yTop, yBot} = st;
  const yMid = (yTop + yBot) * 0.5 + (yTop - yBot) * 0.04;
  const hUp = yTop - yMid;
  const hLo = yMid - yBot;
  return [
    [0, yTop, z], // 0 dorsal ridge
    [rx * 0.72, yMid + hUp * 0.7, z], // 1 upper right
    [rx, yMid, z], // 2 mid right
    [rx * 0.68, yMid - hLo * 0.7, z], // 3 lower right
    [0, yBot, z], // 4 belly keel
    [-rx * 0.68, yMid - hLo * 0.7, z], // 5 lower left
    [-rx, yMid, z], // 6 mid left
    [-rx * 0.72, yMid + hUp * 0.7, z], // 7 upper left
  ];
}

/** Layered 3D eye (pale sclera disc + glossy dark pupil) on both head sides. */
function addFishEyes(b, xOff, yPos, zPos, radius, ringHex = 0xf4ecd6) {
  const pupilR = radius * 0.6;
  const segs = 7;
  for (const s of [-1, 1]) {
    const cx = s * xOff;
    const ox = s * (xOff + 0.045);
    const px = s * (xOff + 0.075);
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);
      const r0 = [ox, yPos + s0 * radius, zPos + c0 * radius];
      const r1 = [ox, yPos + s1 * radius, zPos + c1 * radius];
      const b0 = [cx, yPos + s0 * radius * 1.08, zPos + c0 * radius * 1.08];
      const b1 = [cx, yPos + s1 * radius * 1.08, zPos + c1 * radius * 1.08];
      const p0 = [px, yPos + s0 * pupilR, zPos + c0 * pupilR];
      const p1 = [px, yPos + s1 * pupilR, zPos + c1 * pupilR];
      const pCenter = [px + s * 0.015, yPos, zPos];
      if (s > 0) {
        faceQuad(b, b0, r0, r1, b1, shadeHex(ringHex, 0.85));
        faceQuad(b, r0, p0, p1, r1, ringHex);
        faceTri(b, pCenter, p1, p0, 0x161d24);
      } else {
        faceQuad(b, b0, b1, r1, r0, shadeHex(ringHex, 0.85));
        faceQuad(b, r0, r1, p1, p0, ringHex);
        faceTri(b, pCenter, p0, p1, 0x161d24);
      }
    }
  }
}

/** Computes the exact outer cheek half-width `x` at `(y, z)` on a lofted fish. */
function surfaceXAt(stations, z, y) {
  let a = stations[0];
  let b = stations[1];
  for (let i = 0; i < stations.length - 1; i++) {
    if (z <= stations[i].z && z >= stations[i + 1].z) {
      a = stations[i];
      b = stations[i + 1];
      break;
    }
  }
  const t = Math.max(0, Math.min(1, (a.z - z) / (a.z - b.z || 1)));
  const rx = a.rx + (b.rx - a.rx) * t;
  const yTop = a.yTop + (b.yTop - a.yTop) * t;
  const yBot = a.yBot + (b.yBot - a.yBot) * t;
  const yMid = (yTop + yBot) * 0.5 + (yTop - yBot) * 0.04;
  const span = y >= yMid ? yTop - yMid : yMid - yBot;
  const ny = Math.max(0, Math.min(0.95, Math.abs(y - yMid) / (span || 1)));
  return rx * Math.sqrt(1 - ny * ny * 0.72);
}

/**
 * Multi-ring lofted low-poly fish builder with integrated countershading,
 * species-specific lateral markings, gill ridges, layered eyes, and 3D fins.
 */
function buildSculptedFish(b, spec, colors) {
  const {body, belly, accent, fin} = colors;
  const dorsalDark = shadeHex(body, 0.8);
  const finBright = blendHex(fin, accent, 0.22);
  const stations = spec.stations;
  const rings = stations.map(fishRing);

  // Nose cap (closed front lips)
  const nose = spec.nose;
  const r0 = rings[0];
  for (let k = 0; k < 8; k++) {
    const kn = (k + 1) % 8;
    const isTop = k === 0 || k === 7;
    const isBelly = k === 3 || k === 4;
    const hex = isTop ? dorsalDark : isBelly ? belly : body;
    faceTri(b, nose, r0[kn], r0[k], hex);
  }

  // Lofted body bands across stations
  for (let i = 0; i < rings.length - 1; i++) {
    const A = rings[i];
    const B = rings[i + 1];
    for (let k = 0; k < 8; k++) {
      const kn = (k + 1) % 8;
      let hex;
      if (k === 0 || k === 7) {
        hex =
          spec.saddle && i >= 2 && i <= 4
            ? blendHex(body, accent, 0.65)
            : dorsalDark;
      } else if (k === 1 || k === 6) {
        if (spec.stripes && (i === 2 || i === 4)) {
          hex = accent;
        } else if (spec.saddle && (i === 2 || i === 4)) {
          hex = accent;
        } else if (spec.sunShimmer && (i === 2 || i === 3)) {
          hex = blendHex(body, belly, 0.28);
        } else {
          hex = body;
        }
      } else if (k === 2 || k === 5) {
        if (spec.lateralBand && i >= 1 && i <= rings.length - 3) {
          hex = accent;
        } else if (spec.sunShimmer) {
          hex = blendHex(belly, accent, 0.25);
        } else {
          hex = blendHex(body, belly, 0.45);
        }
      } else {
        hex = belly;
      }
      faceQuad(b, A[k], A[kn], B[kn], B[k], hex);
    }
  }

  // Tail peduncle cap
  const tailTip = spec.tailCap;
  const rLast = rings[rings.length - 1];
  for (let k = 0; k < 8; k++) {
    const kn = (k + 1) % 8;
    const hex = k === 3 || k === 4 ? belly : body;
    faceTri(b, tailTip, rLast[k], rLast[kn], hex);
  }

  // Subtle sculpted gill-cover ridge on station 2
  const gSt = stations[2];
  const gMidY = (gSt.yTop + gSt.yBot) * 0.5;
  const gillHex = shadeHex(body, 0.72);
  for (const s of [-1, 1]) {
    addSideFin(
      b,
      s,
      [gSt.rx * 0.88, gMidY + (gSt.yTop - gMidY) * 0.35, gSt.z + 0.04],
      [gSt.rx * 0.96, gMidY - (gMidY - gSt.yBot) * 0.35, gSt.z + 0.06],
      [gSt.rx * 1.03, gMidY - (gMidY - gSt.yBot) * 0.3, gSt.z - 0.09],
      [gSt.rx * 0.94, gMidY + (gSt.yTop - gMidY) * 0.3, gSt.z - 0.09],
      0.025,
      0.015,
      gillHex
    );
  }

  // Sunfish / pumpkinseed warm coral ear-spot right behind the gill cover
  if (spec.earSpot) {
    const ez = gSt.z - 0.04;
    const ey = gMidY + (gSt.yTop - gMidY) * 0.12;
    const ex = surfaceXAt(stations, ez, ey) + 0.02;
    for (const s of [-1, 1]) {
      box(
        b,
        s * ex - 0.03,
        s * ex + 0.03,
        ey - 0.09,
        ey + 0.09,
        ez - 0.1,
        ez + 0.08,
        accent
      );
    }
  }

  // Layered 3D eyes snapped flush onto the lofted cheek surface
  const eyeX = surfaceXAt(stations, spec.eye.z, spec.eye.y) + 0.015;
  addFishEyes(
    b,
    eyeX,
    spec.eye.y,
    spec.eye.z,
    spec.eye.r,
    spec.eye.ring || 0xf4ecd6
  );

  // Dorsal fin(s)
  for (const df of spec.dorsals) {
    addVerticalFin(b, df.pts, df.thicks, df.accent ? finBright : fin);
  }

  // Tail fin lobe(s)
  for (const tf of spec.tails) {
    addVerticalFin(b, tf.pts, tf.thicks, tf.accent ? finBright : fin);
  }

  // Anal fin
  if (spec.anal) {
    addVerticalFin(b, spec.anal.pts, spec.anal.thicks, fin);
  }

  // Pectoral & pelvic fins (mirrored left + right)
  for (const sf of spec.sideFins) {
    for (const s of [-1, 1]) {
      addSideFin(
        b,
        s,
        sf.rootF,
        sf.rootB,
        sf.tipB,
        sf.tipF,
        sf.tRoot,
        sf.tTip,
        sf.accent ? finBright : fin
      );
    }
  }

  // Optional whisker barbels (carp/koi)
  if (spec.whiskers) {
    for (const s of [-1, 1]) {
      addSideFin(
        b,
        s,
        [0.12, -0.08, spec.nose[2] - 0.14],
        [0.16, -0.14, spec.nose[2] - 0.24],
        [0.42, -0.34, spec.nose[2] - 0.08],
        [0.36, -0.26, spec.nose[2] + 0.02],
        0.022,
        0.012,
        accent
      );
    }
  }
}

const FISH_SPECS = {
  // Rainbow trout & coastal sea bass: classic streamlined salmonid with adipose fin
  trout: {
    nose: [0, 0.02, 1.62],
    tailCap: [0, 0, -1.55],
    eye: {x: 0.25, y: 0.14, z: 1.05, r: 0.11},
    lateralBand: true,
    stations: [
      {z: 1.38, rx: 0.18, yTop: 0.2, yBot: -0.16},
      {z: 1.0, rx: 0.3, yTop: 0.38, yBot: -0.28},
      {z: 0.55, rx: 0.36, yTop: 0.5, yBot: -0.4},
      {z: 0.05, rx: 0.37, yTop: 0.54, yBot: -0.44},
      {z: -0.48, rx: 0.3, yTop: 0.44, yBot: -0.35},
      {z: -0.96, rx: 0.18, yTop: 0.26, yBot: -0.2},
      {z: -1.36, rx: 0.09, yTop: 0.14, yBot: -0.13},
    ],
    dorsals: [
      {
        pts: [
          [0.46, 0.32],
          [0.39, -0.38],
          [0.82, -0.48],
          [0.9, -0.05],
        ],
        thicks: [0.05, 0.04, 0.018, 0.02],
      },
      // Small fleshy adipose fin near the tail
      {
        pts: [
          [0.24, -0.78],
          [0.16, -1.1],
          [0.38, -1.16],
          [0.4, -0.94],
        ],
        thicks: [0.035, 0.03, 0.015, 0.016],
        accent: true,
      },
    ],
    tails: [
      {
        pts: [
          [0.0, -1.34],
          [0.0, -1.78],
          [0.64, -2.18],
          [0.14, -1.34],
        ],
        thicks: [0.05, 0.022, 0.015, 0.04],
      },
      {
        pts: [
          [-0.13, -1.34],
          [-0.6, -2.14],
          [0.0, -1.78],
          [0.0, -1.34],
        ],
        thicks: [0.04, 0.015, 0.022, 0.05],
      },
    ],
    anal: {
      pts: [
        [-0.32, -0.52],
        [-0.56, -0.92],
        [-0.2, -0.98],
      ],
      thicks: [0.04, 0.016, 0.03],
    },
    sideFins: [
      {
        rootF: [0.32, -0.14, 0.56],
        rootB: [0.3, -0.22, 0.24],
        tipB: [0.78, -0.44, -0.04],
        tipF: [0.76, -0.32, 0.26],
        tRoot: 0.032,
        tTip: 0.014,
      },
      {
        rootF: [0.14, -0.38, -0.02],
        rootB: [0.12, -0.36, -0.28],
        tipB: [0.42, -0.58, -0.46],
        tipF: [0.4, -0.54, -0.22],
        tRoot: 0.025,
        tTip: 0.012,
      },
    ],
  },

  // Pond sunfish: iconic deep oval disc silhouette, proud spiny dorsal, warm ear spot
  sunfish: {
    nose: [0, 0.04, 1.32],
    tailCap: [0, 0, -1.24],
    eye: {x: 0.22, y: 0.19, z: 0.82, r: 0.125, ring: 0xffd770},
    earSpot: true,
    sunShimmer: true,
    stations: [
      {z: 1.1, rx: 0.16, yTop: 0.28, yBot: -0.2},
      {z: 0.76, rx: 0.28, yTop: 0.56, yBot: -0.44},
      {z: 0.34, rx: 0.34, yTop: 0.78, yBot: -0.66},
      {z: -0.08, rx: 0.34, yTop: 0.82, yBot: -0.7},
      {z: -0.5, rx: 0.26, yTop: 0.64, yBot: -0.54},
      {z: -0.88, rx: 0.14, yTop: 0.32, yBot: -0.28},
      {z: -1.14, rx: 0.08, yTop: 0.18, yBot: -0.17},
    ],
    dorsals: [
      {
        pts: [
          [0.64, 0.52],
          [0.52, -0.56],
          [0.98, -0.64],
          [1.14, -0.06],
          [1.02, 0.38],
        ],
        thicks: [0.048, 0.04, 0.016, 0.018, 0.022],
        accent: true,
      },
    ],
    tails: [
      {
        pts: [
          [0.0, -1.1],
          [0.0, -1.52],
          [0.58, -1.78],
          [0.18, -1.1],
        ],
        thicks: [0.045, 0.02, 0.014, 0.038],
      },
      {
        pts: [
          [-0.17, -1.1],
          [-0.56, -1.76],
          [0.0, -1.52],
          [0.0, -1.1],
        ],
        thicks: [0.038, 0.014, 0.02, 0.045],
      },
    ],
    anal: {
      pts: [
        [-0.58, -0.14],
        [-0.86, -0.66],
        [-0.36, -0.82],
      ],
      thicks: [0.042, 0.016, 0.032],
    },
    sideFins: [
      {
        rootF: [0.3, -0.16, 0.38],
        rootB: [0.28, -0.28, 0.06],
        tipB: [0.76, -0.46, -0.26],
        tipF: [0.74, -0.28, 0.08],
        tRoot: 0.03,
        tTip: 0.013,
        accent: true,
      },
      {
        rootF: [0.12, -0.56, 0.22],
        rootB: [0.1, -0.58, -0.06],
        tipB: [0.34, -0.82, -0.26],
        tipF: [0.34, -0.78, 0.0],
        tRoot: 0.024,
        tTip: 0.012,
      },
    ],
  },

  // Golden carp / koi: plump arched body, flowing dorsal & fan tail, whisker barbels
  carp: {
    nose: [0, -0.02, 1.56],
    tailCap: [0, 0.02, -1.48],
    eye: {x: 0.27, y: 0.14, z: 1.04, r: 0.115},
    saddle: true,
    whiskers: true,
    stations: [
      {z: 1.32, rx: 0.22, yTop: 0.22, yBot: -0.2},
      {z: 0.96, rx: 0.36, yTop: 0.44, yBot: -0.34},
      {z: 0.48, rx: 0.44, yTop: 0.64, yBot: -0.46},
      {z: -0.02, rx: 0.44, yTop: 0.66, yBot: -0.48},
      {z: -0.52, rx: 0.34, yTop: 0.5, yBot: -0.38},
      {z: -0.98, rx: 0.2, yTop: 0.3, yBot: -0.22},
      {z: -1.34, rx: 0.11, yTop: 0.17, yBot: -0.15},
    ],
    dorsals: [
      {
        pts: [
          [0.58, 0.38],
          [0.34, -0.84],
          [0.86, -0.96],
          [1.02, -0.26],
          [0.92, 0.22],
        ],
        thicks: [0.055, 0.04, 0.018, 0.02, 0.024],
        accent: true,
      },
    ],
    tails: [
      {
        pts: [
          [0.02, -1.3],
          [0.02, -1.94],
          [0.74, -2.24],
          [0.18, -1.3],
        ],
        thicks: [0.052, 0.022, 0.016, 0.042],
        accent: true,
      },
      {
        pts: [
          [-0.16, -1.3],
          [-0.7, -2.2],
          [0.02, -1.94],
          [0.02, -1.3],
        ],
        thicks: [0.042, 0.016, 0.022, 0.052],
      },
    ],
    anal: {
      pts: [
        [-0.36, -0.54],
        [-0.68, -0.98],
        [-0.22, -1.04],
      ],
      thicks: [0.042, 0.016, 0.032],
    },
    sideFins: [
      {
        rootF: [0.38, -0.18, 0.54],
        rootB: [0.36, -0.28, 0.16],
        tipB: [0.96, -0.54, -0.2],
        tipF: [0.94, -0.36, 0.24],
        tRoot: 0.035,
        tTip: 0.015,
        accent: true,
      },
      {
        rootF: [0.16, -0.44, -0.02],
        rootB: [0.14, -0.42, -0.32],
        tipB: [0.48, -0.68, -0.54],
        tipF: [0.46, -0.62, -0.24],
        tRoot: 0.028,
        tTip: 0.013,
      },
    ],
  },

  // Red snapper: deep coastal perch silhouette with sloped snout and tall dorsal
  snapper: {
    nose: [0, -0.02, 1.54],
    tailCap: [0, 0, -1.46],
    eye: {x: 0.25, y: 0.2, z: 0.96, r: 0.125, ring: 0xffe0a8},
    lateralBand: true,
    stations: [
      {z: 1.28, rx: 0.18, yTop: 0.26, yBot: -0.22},
      {z: 0.9, rx: 0.31, yTop: 0.52, yBot: -0.4},
      {z: 0.44, rx: 0.38, yTop: 0.72, yBot: -0.56},
      {z: -0.04, rx: 0.37, yTop: 0.68, yBot: -0.56},
      {z: -0.52, rx: 0.28, yTop: 0.5, yBot: -0.42},
      {z: -0.96, rx: 0.16, yTop: 0.28, yBot: -0.24},
      {z: -1.32, rx: 0.09, yTop: 0.16, yBot: -0.15},
    ],
    dorsals: [
      {
        pts: [
          [0.64, 0.52],
          [0.4, -0.68],
          [0.84, -0.78],
          [1.06, 0.16],
        ],
        thicks: [0.05, 0.038, 0.016, 0.02],
        accent: true,
      },
    ],
    tails: [
      {
        pts: [
          [0.0, -1.28],
          [0.0, -1.72],
          [0.68, -2.08],
          [0.16, -1.28],
        ],
        thicks: [0.048, 0.02, 0.015, 0.038],
      },
      {
        pts: [
          [-0.15, -1.28],
          [-0.66, -2.06],
          [0.0, -1.72],
          [0.0, -1.28],
        ],
        thicks: [0.038, 0.015, 0.02, 0.048],
      },
    ],
    anal: {
      pts: [
        [-0.46, -0.26],
        [-0.78, -0.72],
        [-0.28, -0.88],
      ],
      thicks: [0.042, 0.016, 0.032],
    },
    sideFins: [
      {
        rootF: [0.33, -0.18, 0.48],
        rootB: [0.31, -0.28, 0.16],
        tipB: [0.84, -0.48, -0.22],
        tipF: [0.82, -0.32, 0.12],
        tRoot: 0.032,
        tTip: 0.014,
      },
    ],
  },

  // Bluefin tuna & silver mackerel: hydrodynamic torpedo, crescent lunate tail, finlets
  sleek: {
    nose: [0, 0.01, 1.88],
    tailCap: [0, 0, -1.76],
    eye: {x: 0.25, y: 0.13, z: 1.24, r: 0.115},
    stripes: true,
    stations: [
      {z: 1.56, rx: 0.19, yTop: 0.22, yBot: -0.19},
      {z: 1.14, rx: 0.34, yTop: 0.42, yBot: -0.36},
      {z: 0.62, rx: 0.42, yTop: 0.56, yBot: -0.48},
      {z: 0.06, rx: 0.4, yTop: 0.54, yBot: -0.46},
      {z: -0.52, rx: 0.29, yTop: 0.38, yBot: -0.33},
      {z: -1.08, rx: 0.15, yTop: 0.2, yBot: -0.18},
      {z: -1.56, rx: 0.07, yTop: 0.09, yBot: -0.09},
    ],
    dorsals: [
      {
        pts: [
          [0.52, 0.46],
          [0.46, -0.1],
          [0.88, -0.18],
          [0.98, 0.22],
        ],
        thicks: [0.05, 0.036, 0.016, 0.02],
      },
      // Second sleek rear dorsal
      {
        pts: [
          [0.34, -0.42],
          [0.24, -0.78],
          [0.64, -0.82],
          [0.62, -0.58],
        ],
        thicks: [0.036, 0.028, 0.014, 0.016],
        accent: true,
      },
      // Tiny tuna/mackerel dorsal finlets
      {
        pts: [
          [0.18, -0.96],
          [0.14, -1.16],
          [0.29, -1.18],
        ],
        thicks: [0.022, 0.02, 0.012],
        accent: true,
      },
      {
        pts: [
          [0.12, -1.24],
          [0.09, -1.42],
          [0.22, -1.44],
        ],
        thicks: [0.02, 0.018, 0.012],
        accent: true,
      },
    ],
    tails: [
      // Tall scythe-shaped crescent lunate tail
      {
        pts: [
          [0.0, -1.56],
          [0.0, -1.86],
          [0.88, -2.38],
          [0.42, -1.9],
          [0.1, -1.56],
        ],
        thicks: [0.042, 0.02, 0.012, 0.022, 0.035],
      },
      {
        pts: [
          [-0.1, -1.56],
          [-0.42, -1.9],
          [-0.86, -2.36],
          [0.0, -1.86],
          [0.0, -1.56],
        ],
        thicks: [0.035, 0.022, 0.012, 0.02, 0.042],
      },
    ],
    anal: {
      pts: [
        [-0.3, -0.48],
        [-0.64, -0.86],
        [-0.22, -0.84],
      ],
      thicks: [0.038, 0.015, 0.028],
    },
    sideFins: [
      {
        rootF: [0.36, -0.12, 0.68],
        rootB: [0.34, -0.22, 0.36],
        tipB: [0.92, -0.34, -0.18],
        tipF: [0.9, -0.2, 0.14],
        tRoot: 0.032,
        tTip: 0.013,
      },
    ],
  },

  // Mahi-mahi: unmistakable steep blunt forehead & full-length flowing dorsal crest
  mahi: {
    nose: [0, -0.02, 1.72],
    tailCap: [0, 0, -1.78],
    eye: {x: 0.24, y: 0.16, z: 1.28, r: 0.12, ring: 0xfbe070},
    lateralBand: true,
    stations: [
      {z: 1.54, rx: 0.22, yTop: 0.44, yBot: -0.26},
      {z: 1.18, rx: 0.32, yTop: 0.62, yBot: -0.38},
      {z: 0.68, rx: 0.34, yTop: 0.58, yBot: -0.4},
      {z: 0.1, rx: 0.31, yTop: 0.48, yBot: -0.36},
      {z: -0.52, rx: 0.23, yTop: 0.35, yBot: -0.27},
      {z: -1.1, rx: 0.14, yTop: 0.22, yBot: -0.18},
      {z: -1.58, rx: 0.08, yTop: 0.11, yBot: -0.1},
    ],
    dorsals: [
      // Iconic full-body ribbon dorsal crest from forehead to tail wrist
      {
        pts: [
          [0.54, 1.32],
          [0.14, -1.36],
          [0.44, -1.38],
          [0.88, 0.22],
          [0.98, 1.16],
        ],
        thicks: [0.044, 0.026, 0.014, 0.018, 0.022],
        accent: true,
      },
    ],
    tails: [
      {
        pts: [
          [0.0, -1.56],
          [0.0, -1.94],
          [0.86, -2.52],
          [0.14, -1.56],
        ],
        thicks: [0.042, 0.018, 0.012, 0.034],
      },
      {
        pts: [
          [-0.13, -1.56],
          [-0.84, -2.5],
          [0.0, -1.94],
          [0.0, -1.56],
        ],
        thicks: [0.034, 0.012, 0.018, 0.042],
      },
    ],
    anal: {
      pts: [
        [-0.32, 0.02],
        [-0.52, -1.24],
        [-0.14, -1.32],
      ],
      thicks: [0.038, 0.014, 0.024],
    },
    sideFins: [
      {
        rootF: [0.3, -0.16, 0.84],
        rootB: [0.28, -0.24, 0.52],
        tipB: [0.78, -0.38, 0.08],
        tipF: [0.78, -0.26, 0.4],
        tRoot: 0.03,
        tTip: 0.012,
      },
    ],
  },

  // Flying fish: slender torpedo with dramatic swept glider-wing pectoral fins
  flying: {
    nose: [0, 0.04, 1.54],
    tailCap: [0, 0, -1.54],
    eye: {x: 0.21, y: 0.14, z: 1.06, r: 0.12},
    lateralBand: true,
    stations: [
      {z: 1.32, rx: 0.16, yTop: 0.2, yBot: -0.14},
      {z: 0.96, rx: 0.26, yTop: 0.34, yBot: -0.26},
      {z: 0.5, rx: 0.29, yTop: 0.38, yBot: -0.3},
      {z: -0.04, rx: 0.27, yTop: 0.36, yBot: -0.28},
      {z: -0.58, rx: 0.21, yTop: 0.28, yBot: -0.22},
      {z: -1.06, rx: 0.13, yTop: 0.18, yBot: -0.14},
      {z: -1.4, rx: 0.07, yTop: 0.11, yBot: -0.1},
    ],
    dorsals: [
      {
        pts: [
          [0.28, -0.38],
          [0.16, -1.06],
          [0.46, -1.08],
          [0.52, -0.62],
        ],
        thicks: [0.035, 0.025, 0.014, 0.016],
      },
    ],
    tails: [
      // Asymmetric flying-fish tail (longer sweeping lower lobe for wave skimming)
      {
        pts: [
          [0.0, -1.36],
          [0.0, -1.76],
          [0.48, -2.06],
          [0.12, -1.36],
        ],
        thicks: [0.04, 0.018, 0.012, 0.032],
      },
      {
        pts: [
          [-0.11, -1.36],
          [-0.78, -2.38],
          [0.0, -1.76],
          [0.0, -1.36],
        ],
        thicks: [0.032, 0.012, 0.018, 0.04],
        accent: true,
      },
    ],
    anal: {
      pts: [
        [-0.22, -0.52],
        [-0.44, -1.02],
        [-0.14, -1.04],
      ],
      thicks: [0.032, 0.014, 0.022],
    },
    sideFins: [
      // Dramatic swept translucent-blue glider wings!
      {
        rootF: [0.25, 0.04, 0.64],
        rootB: [0.24, -0.06, 0.18],
        tipB: [1.56, 0.12, -0.66],
        tipF: [1.62, 0.24, -0.12],
        tRoot: 0.028,
        tTip: 0.011,
        accent: true,
      },
      {
        rootF: [0.14, -0.24, -0.26],
        rootB: [0.12, -0.24, -0.52],
        tipB: [0.64, -0.34, -0.92],
        tipF: [0.64, -0.28, -0.64],
        tRoot: 0.022,
        tTip: 0.01,
      },
    ],
  },
};

/**
 * Attaches rest-pose and tail-swish weights to live fish/squid geometries so
 * `deformCatchGeometry()` can give them a gentle living tail flutter in the
 * catch showcase.
 */
function attachLiveTailWeights(geo, zPivot = 0.0, zTip = -2.2, axis = 'z') {
  const posAttr = geo.attributes.position;
  const restPos = new Float32Array(posAttr.array);
  const tailW = new Float32Array(posAttr.count);
  const span = Math.abs(zTip - zPivot) || 1;
  for (let i = 0; i < posAttr.count; i++) {
    const coord = axis === 'y' ? restPos[i * 3 + 1] : restPos[i * 3 + 2];
    const t = Math.max(0, Math.min(1, (zPivot - coord) / span));
    tailW[i] = t * t;
  }
  geo.userData.restPos = restPos;
  geo.userData.tailW = tailW;
  return geo;
}

/**
 * Gently swishes a live catch mesh's tail or tentacles in a calm S-wave while
 * displayed in the catch showcase. Safe no-op for inanimate curios.
 */
export function deformCatchGeometry(geo, phase = 0, amp = 0.22) {
  const rest = geo?.userData?.restPos;
  const tailW = geo?.userData?.tailW;
  if (!rest || !tailW) return;
  const arr = geo.attributes.position.array;
  const n = tailW.length;
  for (let i = 0; i < n; i++) {
    const w = tailW[i];
    if (w > 0.001) {
      const o = i * 3;
      const sway = Math.sin(phase - w * 2.1) * amp * w;
      arr[o] = rest[o] + sway;
      arr[o + 1] = rest[o + 1];
      arr[o + 2] = rest[o + 2];
    }
  }
  geo.attributes.position.needsUpdate = true;
}

/**
 * Handcrafted stylized 3D catch model for the celebratory reveal after reeling.
 * Supports distinct sculpted fish ('trout', 'sunfish', 'carp', 'snapper',
 * 'sleek', 'mahi', 'flying', plus legacy 'round' alias), 'squid', 'turtle',
 * and cozy curios ('starfish', 'boot', 'bottle', 'compass').
 */
export function catchModel(
  shape = 'trout',
  colors = {body: 0x6ea69e, belly: 0xeadfd0, accent: 0xe27c8c, fin: 0x4b7470}
) {
  const b = new Builder();
  const {body, belly, accent, fin} = colors;

  if (shape === 'boot') {
    // Handcrafted cozy rubber rain boot with rolled yellow cuff, arch, & tread
    const darkRubber = shadeHex(body, 0.78);
    // Tapered shaft (curved slightly forward toward ankle)
    post(b, 0, -0.2, -0.2, 0.45, 0.44, 0.48, body, 10);
    post(b, 0, -0.24, 0.45, 1.16, 0.48, 0.55, body, 10);
    // Bright rolled collar rim + inner dark opening
    post(b, 0, -0.25, 1.12, 1.32, 0.59, 0.59, accent, 10);
    post(b, 0, -0.25, 1.28, 1.33, 0.44, 0.44, darkRubber, 10);
    // Sculpted vamp + rounded toe cap
    box(b, -0.42, 0.42, -0.58, 0.08, -0.56, 0.65, body);
    post(b, 0, 0.65, -0.58, -0.02, 0.43, 0.36, body, 8);
    // Contrasting toe bumper + chunky sole + separate heel
    post(b, 0, 0.68, -0.68, -0.5, 0.46, 0.44, belly, 8);
    box(b, -0.46, 0.46, -0.74, -0.56, -0.64, 0.72, belly);
    box(b, -0.46, 0.46, -0.84, -0.72, -0.64, -0.06, darkRubber);
    // Side strap + brass buckle
    box(b, 0.46, 0.54, 0.88, 1.04, -0.46, -0.04, darkRubber);
    box(b, 0.5, 0.57, 0.86, 1.06, -0.3, -0.14, accent);
    return b.geometry();
  }

  if (shape === 'bottle') {
    // Sea-glass message bottle with curved shoulder, cork, twine, & inner scroll
    const darkGlass = shadeHex(body, 0.76);
    post(b, 0, 0, -1.04, -0.92, 0.46, 0.52, darkGlass, 10);
    post(b, 0, 0, -0.92, 0.22, 0.52, 0.52, body, 10);
    // Visible rolled parchment scroll band & twine tie
    post(b, 0, 0, -0.64, 0.06, 0.545, 0.545, belly, 10);
    post(b, 0, 0, -0.34, -0.26, 0.56, 0.56, accent, 10);
    // Curved shoulder, slender neck, flared glass lip
    post(b, 0, 0, 0.22, 0.58, 0.52, 0.24, body, 10);
    post(b, 0, 0, 0.58, 1.08, 0.2, 0.2, body, 10);
    post(b, 0, 0, 0.98, 1.12, 0.25, 0.25, darkGlass, 10);
    // Wrapped twine around neck + tapered cork stopper
    post(b, 0, 0, 0.74, 0.86, 0.23, 0.23, ROPE, 10);
    post(b, 0, 0, 1.12, 1.44, 0.16, 0.22, accent, 8);
    return b.geometry();
  }

  if (shape === 'compass') {
    // Beveled antique brass pocket compass with stepped rim, ticks, & 3D needle
    const darkBrass = shadeHex(body, 0.76);
    post(b, 0, 0, -0.26, -0.14, 0.82, 0.94, darkBrass, 14);
    post(b, 0, 0, -0.14, 0.18, 0.94, 0.94, body, 14);
    post(b, 0, 0, 0.18, 0.28, 0.94, 0.82, body, 14);
    // Recessed cream dial face
    post(b, 0, 0, 0.24, 0.29, 0.76, 0.76, belly, 14);
    // Cardinal N/E/S/W dial ticks
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const sx = Math.sin(a) * 0.62;
      const sz = Math.cos(a) * 0.62;
      box(
        b,
        sx - 0.04,
        sx + 0.04,
        0.28,
        0.32,
        sz - 0.04,
        sz + 0.04,
        i === 0 ? accent : IRON
      );
    }
    // 3D beveled red-north / iron-south compass needle + brass pin
    faceTri(b, [0, 0.36, 0.56], [0.13, 0.31, 0], [-0.13, 0.31, 0], accent);
    faceTri(b, [0, 0.36, -0.56], [-0.13, 0.31, 0], [0.13, 0.31, 0], IRON);
    post(b, 0, 0, 0.29, 0.4, 0.09, 0.06, body, 8);
    // Pocket watch crown + hanging bail ring
    post(b, 0, 0.98, -0.1, 0.1, 0.14, 0.14, darkBrass, 8);
    box(b, -0.26, 0.26, -0.05, 0.05, 1.04, 1.12, fin);
    box(b, -0.26, -0.18, -0.05, 0.05, 1.04, 1.38, fin);
    box(b, 0.18, 0.26, -0.05, 0.05, 1.04, 1.38, fin);
    box(b, -0.26, 0.26, -0.05, 0.05, 1.3, 1.38, fin);
    return b.geometry();
  }

  if (shape === 'starfish') {
    // Plump sculpted 5-arm harbor starfish with gently upturned tips & ridge dots
    const arms = 5;
    const shade = shadeHex(body, 0.84);
    for (let i = 0; i < arms; i++) {
      const a0 = (i / arms) * Math.PI * 2;
      const aL = a0 - Math.PI / arms;
      const aR = a0 + Math.PI / arms;
      const mid = [Math.sin(a0) * 0.82, 0.24, Math.cos(a0) * 0.82];
      const tip = [Math.sin(a0) * 1.48, 0.14, Math.cos(a0) * 1.48];
      const midL = [Math.sin(aL) * 0.48, 0.04, Math.cos(aL) * 0.48];
      const midR = [Math.sin(aR) * 0.48, 0.04, Math.cos(aR) * 0.48];
      const top = [0, 0.42, 0];
      const bot = [0, -0.18, 0];
      faceTri(b, top, mid, midR, body);
      faceTri(b, top, midL, mid, shade);
      faceTri(b, mid, tip, midR, accent);
      faceTri(b, mid, midL, tip, body);
      faceTri(b, bot, midR, tip, belly);
      faceTri(b, bot, tip, midL, belly);
      // Warm cream texture stud along arm ridge
      post(
        b,
        Math.sin(a0) * 0.66,
        Math.cos(a0) * 0.66,
        0.2,
        0.34,
        0.09,
        0.04,
        belly,
        6
      );
    }
    post(b, 0, 0, 0.34, 0.48, 0.16, 0.09, accent, 5);
    return b.geometry();
  }

  if (shape === 'turtle') {
    // Domed painted turtle with hexagonal carapace scutes, rim stripe, & flippers
    const darkShell = shadeHex(body, 0.78);
    // Plastron belly + crimson-orange marginal rim + layered dome carapace
    post(b, 0, 0, -0.26, -0.12, 0.88, 0.98, belly, 10);
    post(b, 0, 0, -0.12, 0.02, 1.04, 1.0, accent, 10);
    post(b, 0, 0, 0.02, 0.34, 0.98, 0.74, body, 10);
    post(b, 0, 0, 0.34, 0.56, 0.74, 0.34, darkShell, 8);
    // Subtle raised center scute ridge
    box(b, -0.12, 0.12, 0.48, 0.6, -0.45, 0.45, accent);
    // Sculpted neck & head with cheerful painted stripes + layered eyes
    post(b, 0, 1.06, -0.02, 0.26, 0.24, 0.22, fin, 6);
    box(b, -0.24, 0.24, -0.02, 0.34, 1.04, 1.56, fin);
    box(b, -0.26, 0.26, 0.08, 0.18, 1.08, 1.44, accent);
    addFishEyes(b, 0.24, 0.22, 1.38, 0.075, 0xf7e8b2);
    // Four swept beveled paddles + tiny tail
    for (const s of [-1, 1]) {
      addSideFin(
        b,
        s,
        [0.82, -0.04, 0.68],
        [0.86, -0.08, 0.22],
        [1.54, -0.16, -0.02],
        [1.56, -0.1, 0.52],
        0.075,
        0.032,
        fin
      );
      addSideFin(
        b,
        s,
        [0.72, -0.06, -0.34],
        [0.64, -0.1, -0.74],
        [1.22, -0.16, -0.96],
        [1.26, -0.12, -0.58],
        0.065,
        0.028,
        fin
      );
    }
    post(b, 0, -1.02, -0.1, 0.02, 0.12, 0.04, fin, 5);
    return b.geometry();
  }

  if (shape === 'squid') {
    // Tapered glowing lantern squid with flared collar, big eyes, & splayed arms
    const glowSpot = blendHex(accent, 0xffffff, 0.32);
    // Smooth tapered torpedo mantle
    post(b, 0, 0, -0.18, 0.35, 0.44, 0.48, body, 10);
    post(b, 0, 0, 0.35, 0.92, 0.48, 0.3, body, 10);
    post(b, 0, 0, 0.92, 1.46, 0.3, 0.05, shadeHex(body, 0.88), 10);
    // Luminous bioluminescent mantle spots
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      post(
        b,
        Math.cos(a) * 0.44,
        Math.sin(a) * 0.44,
        0.16 + (i % 2) * 0.28,
        0.3 + (i % 2) * 0.28,
        0.09,
        0.06,
        glowSpot,
        6
      );
    }
    // Flared collar & head bulb
    post(b, 0, 0, -0.32, -0.16, 0.46, 0.49, belly, 10);
    post(b, 0, 0, -0.62, -0.3, 0.36, 0.42, belly, 10);
    // Beveled diamond crown fins
    for (const s of [-1, 1]) {
      addSideFin(
        b,
        s,
        [0.18, 1.24, 0],
        [0.34, 0.52, 0],
        [0.98, 0.78, 0],
        [0.54, 1.14, 0],
        0.04,
        0.016,
        accent
      );
    }
    // Big luminous eyes
    addFishEyes(b, 0.36, -0.44, 0.06, 0.13, accent);
    // 8 curved splayed tentacles + 2 longer clubbed feeding arms
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const cx = Math.cos(a);
      const cz = Math.sin(a);
      const col = i % 2 ? fin : accent;
      post(b, cx * 0.24, cz * 0.24, -1.04, -0.54, 0.065, 0.08, col, 5);
      post(b, cx * 0.34, cz * 0.34, -1.52, -1.0, 0.032, 0.062, col, 5);
    }
    for (const s of [-1, 1]) {
      post(b, s * 0.22, 0.16, -1.86, -0.58, 0.045, 0.06, glowSpot, 5);
      post(b, s * 0.3, 0.22, -2.06, -1.8, 0.095, 0.05, accent, 6);
    }
    return attachLiveTailWeights(b.geometry(), -0.45, -2.05, 'y');
  }

  // Sculpted multi-ring fish (map legacy 'round' alias to 'sunfish')
  const spec =
    FISH_SPECS[shape] ||
    (shape === 'round' ? FISH_SPECS.sunfish : FISH_SPECS.trout);
  buildSculptedFish(b, spec, colors);
  return attachLiveTailWeights(b.geometry(), 0.05, -2.35, 'z');
}

const DOG_COAT = 0xd99b52;
const DOG_CREAM = 0xf4e3c1;
const DOG_EAR = 0xb5722e;
const DOG_DARK = 0x241d18;
const DOG_COLLAR = 0xc4513d;

function addDogBody(b, ox = 0, oy = 0, oz = 0) {
  // Sculpted seated golden torso (tapered cylinder chest + warm cream ruff)
  post(b, ox, oz - 0.12, oy + 0.22, oy + 1.12, 0.48, 0.4, DOG_COAT, 8);
  post(b, ox, oz + 0.16, oy + 0.34, oy + 1.06, 0.36, 0.3, DOG_CREAM, 8);
  // Seated rounded hind haunches & cozy front paws
  for (const s of [-1, 1]) {
    post(b, ox + s * 0.34, oz - 0.36, oy, oy + 0.64, 0.26, 0.22, DOG_COAT, 7);
    post(
      b,
      ox + s * 0.24,
      oz + 0.28,
      oy + 0.1,
      oy + 0.84,
      0.14,
      0.12,
      DOG_COAT,
      6
    );
    post(b, ox + s * 0.24, oz + 0.38, oy, oy + 0.15, 0.16, 0.14, DOG_CREAM, 6);
  }
  // Terracotta collar + brass tag
  post(b, ox, oz + 0.14, oy + 1.04, oy + 1.22, 0.36, 0.34, DOG_COLLAR, 8);
  post(b, ox, oz + 0.49, oy + 0.9, oy + 1.06, 0.09, 0.07, BRASS, 6);
}

function addDogHead(b, ox = 0, oy = 0, oz = 0) {
  // Gently beveled golden cranium (8-sided dome instead of hard cube)
  post(b, ox, oz + 0.04, oy + 0.02, oy + 0.52, 0.4, 0.42, DOG_COAT, 8);
  post(b, ox, oz + 0.02, oy + 0.52, oy + 0.72, 0.42, 0.28, DOG_COAT, 8);
  // Soft tapered cream snout & bridge + dark button nose
  post(b, ox, oz + 0.44, oy + 0.06, oy + 0.36, 0.24, 0.19, DOG_CREAM, 7);
  post(b, ox, oz + 0.64, oy + 0.1, oy + 0.34, 0.18, 0.15, DOG_CREAM, 7);
  post(b, ox, oz + 0.78, oy + 0.22, oy + 0.36, 0.11, 0.09, DOG_DARK, 6);
  // Friendly dark eyes + angled floppy golden retriever ears
  for (const s of [-1, 1]) {
    post(
      b,
      ox + s * 0.22,
      oz + 0.42,
      oy + 0.36,
      oy + 0.49,
      0.068,
      0.065,
      DOG_DARK,
      6
    );
    // Softly tapered drooping golden retriever ears hugging the head
    post(
      b,
      ox + s * 0.42,
      oz + 0.02,
      oy + 0.12,
      oy + 0.56,
      0.13,
      0.15,
      DOG_EAR,
      6
    );
    post(
      b,
      ox + s * 0.44,
      oz - 0.04,
      oy + 0.04,
      oy + 0.24,
      0.1,
      0.13,
      DOG_EAR,
      6
    );
  }
}

function addDogTail(b, ox = 0, oy = 0, oz = 0) {
  // Curved fluffy upturned tail from rump pivot
  post(b, ox, oz - 0.14, oy, oy + 0.42, 0.12, 0.11, DOG_COAT, 6);
  post(b, ox, oz - 0.3, oy + 0.34, oy + 0.76, 0.13, 0.12, DOG_COAT, 6);
  post(b, ox, oz - 0.42, oy + 0.68, oy + 0.96, 0.12, 0.08, DOG_CREAM, 6);
}

/**
 * Companion dog built as 3 lightweight parts (static seated body + head pivot
 * + tail pivot) so it can track the bobber, perk up on bites, and wag happily.
 */
export function fishingDogParts() {
  const body = new Builder();
  addDogBody(body);
  const head = new Builder();
  addDogHead(head);
  const tail = new Builder();
  addDogTail(tail);
  return {
    body: body.geometry(),
    head: head.geometry(),
    tail: tail.geometry(),
    headPivot: [0, 1.18, 0.24],
    tailPivot: [0, 0.42, -0.66],
  };
}

/** Single merged companion dog geometry for debug/debug-models.html preview. */
export function fishingDogModel() {
  const b = new Builder();
  addDogBody(b, 0, 0, 0);
  addDogHead(b, 0, 1.18, 0.24);
  addDogTail(b, 0, 0.42, -0.66);
  return b.geometry();
}

/** Tiny self-lit bulb overlay rendered at dusk/night over the spot's lantern. */
export function lanternGlowBulbModel() {
  const b = new Builder();
  post(b, 0, 0, -0.36, 0.36, 0.31, 0.31, LANTERN_GLOW, 6);
  return b.geometry();
}

/**
 * Procedural 1-draw-call Pond shoreline decor (reeds, floating lily pads with
 * blossoms, and smooth mossy river rocks) placed strictly by sampling terrain
 * depth around the active spot so nothing floats or blocks the center cast lane.
 */
export function pondShoreDecorGeometry(
  spot,
  getElevation,
  waterLevel,
  seed = 1
) {
  const b = new Builder();
  let s = (seed | 0) ^ 0x4a7b31;
  const rand = () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const sin = Math.sin(spot.yaw);
  const cos = Math.cos(spot.yaw);
  const toLocal = (wx, wz) => {
    const dx = wx - spot.x;
    const dz = wz - spot.z;
    return {
      lx: dx * cos - dz * sin,
      lz: dx * sin + dz * cos,
    };
  };
  const clearsDock = (lx, lz) =>
    !(lx > -7.2 && lx < 7.2 && lz > -6.5 && lz < 11.8);

  let reeds = 0;
  let padClusters = 0;
  let rocks = 0;
  const REED_GREENS = [0x466e43, 0x567f4c, 0x3b5f3a];
  const PAD_GREENS = [0x3c7d48, 0x4c8c50, 0x346e42];
  const ROCK_TONES = [0x6f7572, 0x7c7b72, 0x5f6b64];

  // Place 2 cozy floating lily pad clusters on the left & right scenic flanks
  // (14..27 u ahead, outside center cast lane) so they frame the pond cleanly.
  for (const side of [-1, 1]) {
    for (let attempt = 0; attempt < 24 && padClusters < 2; attempt++) {
      const dist = 15 + rand() * 12;
      const angleOff = side * (0.28 + rand() * 0.28);
      const worldA = spot.yaw + angleOff;
      const wx = spot.x + Math.sin(worldA) * dist;
      const wz = spot.z + Math.cos(worldA) * dist;
      const {lx, lz} = toLocal(wx, wz);
      if (!clearsDock(lx, lz)) continue;
      const depth = waterLevel - getElevation(wx, wz);
      if (depth < 0.65) continue;
      padClusters++;
      const cx = wx - spot.x;
      const cz = wz - spot.z;
      const count = 4 + Math.floor(rand() * 2);
      for (let k = 0; k < count; k++) {
        const pa = (k / count) * Math.PI * 2 + rand() * 0.6;
        const pd = k === 0 ? 0 : 1.5 + rand() * 2.1;
        const px = cx + Math.cos(pa) * pd;
        const pz = cz + Math.sin(pa) * pd;
        const pr = 1.0 + rand() * 0.55;
        const padCol = PAD_GREENS[(padClusters + k) % PAD_GREENS.length];
        post(b, px, pz, 0.08, 0.16, pr, pr * 0.94, padCol, 7);
        if (k === 0 || (k === 2 && rand() < 0.7)) {
          const bloom = k === 0 ? 0xf7d6dc : 0xfaf2dc;
          post(b, px, pz, 0.16, 0.44, pr * 0.3, pr * 0.12, bloom, 5);
          post(b, px, pz, 0.2, 0.48, pr * 0.13, pr * 0.08, 0xf2c85b, 5);
        }
      }
      break;
    }
  }

  for (let tries = 0; tries < 220 && (reeds < 5 || rocks < 4); tries++) {
    const dist = 11 + rand() * 28;
    const angleOff = (rand() - 0.5) * 1.9;
    const worldA = spot.yaw + angleOff;
    const wx = spot.x + Math.sin(worldA) * dist;
    const wz = spot.z + Math.cos(worldA) * dist;
    const {lx, lz} = toLocal(wx, wz);
    if (!clearsDock(lx, lz)) continue;

    const elev = getElevation(wx, wz);
    const depth = waterLevel - elev;
    const ox = wx - spot.x;
    const oz = wz - spot.z;
    const oy = elev - waterLevel;

    // Shoreline reeds/cattails rooted right at the shallow edge (-0.3..0.6 u depth)
    if (reeds < 5 && depth > -0.3 && depth < 0.6 && Math.abs(angleOff) > 0.32) {
      reeds++;
      const stems = 4 + Math.floor(rand() * 3);
      for (let k = 0; k < stems; k++) {
        const sx = ox + (rand() - 0.5) * 1.7;
        const sz = oz + (rand() - 0.5) * 1.7;
        const h = 2.0 + rand() * 1.4;
        const col = REED_GREENS[k % REED_GREENS.length];
        post(b, sx, sz, oy - 0.35, oy + h, 0.08, 0.04, col, 4);
        if (k < 2) {
          post(
            b,
            sx,
            sz,
            oy + h - 0.72,
            oy + h - 0.14,
            0.14,
            0.13,
            0x6b4528,
            5
          );
        }
      }
      continue;
    }

    // Low flat river stones strictly hugging the dry shoreline (-0.45..0.18 u depth)
    if (
      rocks < 4 &&
      depth > -0.45 &&
      depth < 0.18 &&
      Math.abs(angleOff) > 0.38
    ) {
      rocks++;
      const rx = 0.75 + rand() * 0.65;
      const ry = 0.32 + rand() * 0.28;
      const col = ROCK_TONES[rocks % ROCK_TONES.length];
      post(b, ox, oz, oy - 0.4, oy + ry, rx, rx * 0.74, col, 6);
    }
  }

  return b.pos.length > 0 ? b.geometry() : null;
}
