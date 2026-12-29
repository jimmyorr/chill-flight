// --- ARCHES ---
// Rock arches to fly under (arches-logic.js finds them and has the maths):
// sea arches in the island sea, natural bridges over the canyon and the
// mountains' ravines, and fallen basalt columns across the eastern ravines. The ground can't have a roof,
// so each is drawn here, a little outside the rock the plane meets. They use
// the terrain's material, so they light, fog and fade into the distance
// with the land.
import * as THREE from 'three';
import {
  ARCH,
  archSearch,
  flareAt,
  heightsFromTriangles,
  portalArch,
  railSolid,
  solidFromHeights,
  solidPost,
} from './arches-logic.js';
import {dragonSkeletonGeo, portalGeos} from './building-models.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {CHUNK_SIZE, WATER_LEVEL} from './constants.js';
import {simplex} from './noise.js';
import {stationGeometry, stationPlace, stationPoints} from './rail-models.js';
import {landingModel} from './ferry-models.js';
import {stationModel} from './cable-models.js';
import {clubhouseModel, clubhousePlace} from './golf-island-models.js';
import {scene} from './scene.js';
import {state} from './state.js';
import {terrainMaterial} from './terrain-geometry.js';

// Drawn up to this far outside the rock the plane meets (units)
const ROUGH = 3;
// The slab's faces are about this fraction of the terrain's grid cell
// (smaller, for its curves), so it's as faceted as the land it stands in
// at every graphics preset
const EDGE_PER_CELL = 1;
// Across its top and bottom, and down its sides, in this many steps at most
const MAX_STEPS = 8;

// Sea arch rock: the coast's own cliffs' (terrain-gen.js's cliff colours,
// grey, or red in the south, darkened as steep rock is), the waterline
// darker, and the arch itself white with seabirds over the top
const CLIFF_GREY = new THREE.Color(0x7f8c8d);
const CLIFF_RED = new THREE.Color(0x8b3a3a);
const SEA_WET = new THREE.Color(0x2e2c2a);
const GUANO = new THREE.Color(0xdcd8cc);
// The north's snow (terrain-gen.js's), on an arch's tops and ledges
const SNOW = new THREE.Color(0xfafafa);
// The mountains' lighter and darker bands of rock (terrain-gen.js's)
const ROCK_LIGHT = new THREE.Color(0x9ba2a8);
const ROCK_DARK = new THREE.Color(0x424a54);
// The canyon's sandstone layers (terrain-gen.js's), one per tier
const CANYON_BANDS = [
  0xb5532e, 0xe3b48a, 0xc9683b, 0x8f3b26, 0xd99a64, 0xa84a2c,
].map((c) => new THREE.Color(c));
// The eastern columns' walls and tops (terrain-gen.js's)
const BASALT_WALL = new THREE.Color(0x5a5668);
const BASALT_TOPS = [
  0x1a4d3a, 0x2f6e3a, 0x1f7a72, 0x7a9a2a, 0x2f6e3a, 0x5a4580, 0x7e4a68,
  0x95593a,
].map((c) => new THREE.Color(c));

// A hash of a point (0 to 1), for roughness that's the same for every
// triangle sharing it
function hash(x, y, z) {
  let h =
    Math.imul(Math.round(x * 4), 374761393) ^
    Math.imul(Math.round(y * 4), 668265263) ^
    Math.imul(Math.round(z * 4), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// A slab arch's (sea, canyon, gorge) rings of points around its cross section at
// each drawn u: over the top, down one side, under and up the other, in the
// arch's own space (u, y, v). Where it's solid to the ground, the bottom is
// below the ground there (groundAt, in world space).
// About `edge` apart.
function slabRings(arch, groundAt, edge) {
  const rings = [];
  const n = arch.under.length;
  const stride = Math.max(1, Math.round(edge / 6));
  // Steps across the widest top, and down the tallest side over the opening
  let wide = 0;
  let tall = 0;
  for (let i = 0; i < n; i++) {
    wide = Math.max(wide, arch.depth[i] * 2);
    if (arch.under[i] !== -Infinity) {
      tall = Math.max(tall, arch.top[i] - arch.under[i]);
    }
  }
  const steps = (length) =>
    Math.max(2, Math.min(MAX_STEPS, Math.round(length / edge)));
  const across = steps(wide);
  const down = steps(tall || wide);
  for (let i = 0; i < n; i += stride) {
    rings.push(slabRing(arch, i, groundAt, across, down));
  }
  if ((n - 1) % stride) {
    rings.push(slabRing(arch, n - 1, groundAt, across, down));
  }
  return rings;
}

function slabRing(arch, i, groundAt, across, down) {
  const u = arch.uMin + i * 6;
  const d = arch.depth[i];
  const top = arch.top[i];
  const round = arch.round[i];
  const under = arch.under[i];
  // Half the depth at height y, flaring toward the water
  const half = (y) => d * flareAt(arch, top, y);
  const bottom = (v) => {
    if (under !== -Infinity) return under;
    const w = toWorld(arch, u, v);
    return Math.min(top - 10, groundAt(w.x, w.z) - 15);
  };
  const ring = [];
  // Top, from v = d to -d
  for (let k = 0; k <= across; k++) {
    const s = 1 - (2 * k) / across;
    ring.push({u, v: s * d, y: top - round * s * s, out: [0, 1, 0]});
  }
  // Down the -v side
  const yTop = top - round;
  const b1 = bottom(-d);
  for (let k = 1; k < down; k++) {
    const y = yTop + (b1 - yTop) * (k / down);
    ring.push({u, v: -half(y), y, out: [0, 0, -1]});
  }
  // Under, from v = -d to d
  for (let k = 0; k <= across; k++) {
    const s = -1 + (2 * k) / across;
    const y = bottom(s * d);
    ring.push({u, v: s * half(y), y, out: [0, -1, 0]});
  }
  // Up the +v side
  const b2 = bottom(d);
  for (let k = down - 1; k >= 1; k--) {
    const y = yTop + (b2 - yTop) * (k / down);
    ring.push({u, v: half(y), y, out: [0, 0, 1]});
  }
  return ring;
}

function toWorld(arch, u, v) {
  return {
    x: arch.x + u * arch.ux - v * arch.uz,
    z: arch.z + u * arch.uz + v * arch.ux,
  };
}

// The basalt gate's hex column: rings at its two ends, flat side down
function hexRings(arch) {
  const r = arch.radius;
  const h = (r * Math.sqrt(3)) / 2;
  const ends = [0, arch.under.length - 1];
  return ends.map((i) => {
    const u = arch.uMin + i * 6;
    const c = arch.under[i] + h;
    const ring = [];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      ring.push({
        u,
        v: Math.cos(a) * r,
        y: c + Math.sin(a) * h * (2 / Math.sqrt(3)),
        out: [0, Math.sin(a), Math.cos(a)],
      });
    }
    return ring;
  });
}

// Pushes a point outward by up to ROUGH (not along u for a straight
// column), then into world space
function place(arch, p, rough) {
  const j = rough ? hash(p.u, p.y, p.v) * ROUGH : 0;
  const v = p.v + p.out[2] * j;
  const y = p.y + p.out[1] * j * (p.out[1] < 0 ? 0.3 : 1);
  const w = toWorld(arch, p.u, v);
  return [w.x, y, w.z];
}

const _color = new THREE.Color();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _n = new THREE.Vector3();

// The colour of a triangle with corners a, b, c (world space) on `arch`
function faceColor(arch, a, b, c, out) {
  _a.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  _b.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  _n.crossVectors(_a, _b).normalize();
  const y = (a[1] + b[1] + c[1]) / 3;
  const r = hash(a[0] + c[0], y, a[2] + b[2]);
  if (arch.kind === 'sea') {
    const water = arch.water ?? WATER_LEVEL;
    out
      .copy(CLIFF_GREY)
      .lerp(CLIFF_RED, arch.desert ?? 0)
      .multiplyScalar(0.78 + r * 0.14);
    if (y < water + 10) out.lerp(SEA_WET, 0.4);
    // White on the arch's top, and streaking down its sides from it in
    // columns (where the birds sit above); not on the cliff behind
    const u =
      ((a[0] - arch.x) * arch.ux + (a[2] - arch.z) * arch.uz) /
      (arch.opening ?? 100);
    const birds = 1 - Math.max(0, Math.min(1, (Math.abs(u) - 1) / 0.6));
    const high = (y - water) / (arch.high - water);
    const column = hash(Math.round((a[0] + a[2]) / 14), 0, 0);
    const white =
      _n.y > 0.45
        ? 0.55 + 0.35 * r
        : column > 0.6 && high > 0.4
          ? (high - 0.4) * 1.4 * (0.6 + 0.4 * r)
          : 0;
    if (white > 0) out.lerp(GUANO, Math.min(0.85, white * birds));
  } else if (arch.kind === 'gorge') {
    // The mountains' cliffs, in their bands of lighter and darker rock
    // (terrain-gen.js's strata), darker underneath
    out.copy(CLIFF_GREY);
    const x = (a[0] + b[0] + c[0]) / 3;
    const z = (a[2] + b[2] + c[2]) / 3;
    const strata = Math.sin(y * 0.025 + x * 0.0015 + z * 0.001) * 0.15;
    if (strata > 0.04) out.lerp(ROCK_LIGHT, Math.min(0.5, strata * 2.5));
    else if (strata < -0.04) out.lerp(ROCK_DARK, Math.min(0.6, -strata * 2.5));
    out
      .lerp(CLIFF_RED, arch.desert ?? 0)
      .multiplyScalar((_n.y < -0.3 ? 0.9 : 1.15) + r * 0.14);
  } else if (arch.kind === 'canyon') {
    const tier = Math.floor(
      (y - WATER_LEVEL - 14) / ChillFlightLogic.CANYON_TIER_HEIGHT
    );
    const n = CANYON_BANDS.length;
    out.copy(CANYON_BANDS[((tier % n) + n) % n]);
    out.multiplyScalar(0.92 + r * 0.12);
  } else {
    out.copy(BASALT_WALL).multiplyScalar(0.85 + r * 0.3);
    if (_n.y > 0.9) {
      const k = Math.min(
        BASALT_TOPS.length - 1,
        Math.floor((arch.tint ?? 0.5) * BASALT_TOPS.length)
      );
      out.copy(BASALT_TOPS[k]).multiplyScalar(0.9 + r * 0.15);
    }
  }
  // Up north, snow lies on whatever faces up, and dusts the steeper rock
  const snow = arch.snow ?? 0;
  if (snow > 0) {
    const lie = Math.max(0, Math.min(1, (_n.y - 0.2) / 0.3));
    out.lerp(SNOW, Math.min(1, snow * 1.6) * (0.12 + 0.88 * lie));
  }
  return out;
}

/**
 * The geometry of `arch` (arches-logic.js), in world space, for the
 * terrain's material: positions, colours and morphY (its own height, so it
 * never morphs). groundAt(x, z) is the ground's height, to bury its legs in;
 * `segments` the terrain chunks' grid (state.SEGMENTS), for its faces' size.
 */
export function archGeometry(arch, groundAt, segments = state.SEGMENTS) {
  const hex = arch.kind === 'basalt';
  const edge = (CHUNK_SIZE / segments) * EDGE_PER_CELL;
  const rings = hex ? hexRings(arch) : slabRings(arch, groundAt, edge);
  const positions = [];
  const colors = [];
  const tri = (a, b, c) => {
    faceColor(arch, a, b, c, _color);
    for (const p of [a, b, c]) {
      positions.push(p[0], p[1], p[2]);
      colors.push(_color.r, _color.g, _color.b);
    }
  };
  const placed = rings.map((ring) => ring.map((p) => place(arch, p, !hex)));
  const m = placed[0].length;
  for (let i = 0; i < placed.length - 1; i++) {
    const A = placed[i];
    const B = placed[i + 1];
    for (let k = 0; k < m; k++) {
      const k2 = (k + 1) % m;
      // Wound so the faces look outward
      tri(A[k], B[k], B[k2]);
      tri(A[k], B[k2], A[k2]);
    }
  }
  // Caps at the two ends, fanned from their middles
  for (const [ring, flip] of [
    [placed[0], true],
    [placed[placed.length - 1], false],
  ]) {
    const mid = [0, 0, 0];
    for (const p of ring) for (let a = 0; a < 3; a++) mid[a] += p[a] / m;
    for (let k = 0; k < m; k++) {
      const a = ring[k];
      const b = ring[(k + 1) % m];
      if (flip) tri(mid, a, b);
      else tri(mid, b, a);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const morphY = [];
  for (let i = 1; i < positions.length; i += 3) morphY.push(positions[i]);
  geometry.setAttribute('morphY', new THREE.Float32BufferAttribute(morphY, 1));
  geometry.computeVertexNormals();
  return geometry;
}

// This world's arches, for the flight physics, wall scrapes, crashes, the
// buggy and the autopilot: empty until the search for them (a few hundred
// milliseconds) has run, a few milliseconds a frame after loading, so it
// never holds up the start
export const arches = [];
// Their meshes, and the terrain grid they were built for
const meshes = [];
let builtSegments = state.SEGMENTS;

const groundAt = (x, z) =>
  ChillFlightLogic.getElevation(x, z, simplex, {WATER_LEVEL});
const SEARCH_MS_PER_FRAME = 4;
function searchSome(search) {
  const until = performance.now() + SEARCH_MS_PER_FRAME;
  while (performance.now() < until) {
    const step = search.next();
    if (!step.done) continue;
    for (const arch of step.value) {
      const mesh = new THREE.Mesh(
        archGeometry(arch, groundAt),
        terrainMaterial
      );
      mesh.name = `arch-${arch.kind}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.arch = arch;
      scene.add(mesh);
      meshes.push(mesh);
      arches.push(arch);
    }
    builtSegments = state.SEGMENTS;
    return;
  }
  setTimeout(() => searchSome(search), 16);
}
if (ChillFlightLogic.SHOW_OBJECTS !== false) {
  setTimeout(() => searchSome(archSearch(simplex, {WATER_LEVEL})), 0);
}

// The giant swamp oak (terrain-gen.js, swamp-models.js) is too big to knock
// over: its trunk, up to where the limbs branch off, is solid like an
// arch's leg, with no mesh of its own here. The limbs above stay open to
// fly between.
const OAK_TRUNK = {x: -4, z: 15, half: 30, height: 85};
function giantOakTrunk() {
  const {x, z, rotY} = ChillFlightLogic.giantSwampOak();
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  // Where the model's trunk is, turned with it (as Object3D's rotation.y)
  const tx = x + OAK_TRUNK.x * c + OAK_TRUNK.z * s;
  const tz = z - OAK_TRUNK.x * s + OAK_TRUNK.z * c;
  const ground = Math.max(WATER_LEVEL - 1.5, groundAt(x, z));
  return solidPost(
    'oak',
    tx,
    tz,
    -rotY,
    OAK_TRUNK.half,
    ground + OAK_TRUNK.height
  );
}
if (ChillFlightLogic.SHOW_OBJECTS !== false) arches.push(giantOakTrunk());

// The coast railway's viaducts and track (train.js draws them)
if (ChillFlightLogic.SHOW_OBJECTS !== false) {
  const line = ChillFlightLogic.railLine();
  if (line) {
    arches.push(railSolid(line));
    // and its stations
    const {position} = stationGeometry().attributes;
    const grid = heightsFromTriangles(position.array, null, ARCH.STEP);
    for (const f of stationPoints(line)) {
      const {x, y, z, yaw} = stationPlace(line, f);
      arches.push(...solidFromHeights('station', x, z, yaw, y, grid));
    }
  }
}

// The ferry's landings (ferry-models.js), to land by, bump into or drive out on
if (ChillFlightLogic.SHOW_OBJECTS !== false) {
  for (const l of ChillFlightLogic.ferryCourse()?.landings ?? []) {
    const {position} = landingModel(l.length).body.attributes;
    const grid = heightsFromTriangles(position.array, null, ARCH.STEP);
    const yaw = Math.atan2(l.dx, l.dz);
    arches.push(
      ...solidFromHeights('landing', l.x, l.z, yaw, WATER_LEVEL, grid)
    );
  }
}

// The cable cars' stations and their lodges (cable-models.js)
if (ChillFlightLogic.SHOW_OBJECTS !== false) {
  const ends = ChillFlightLogic.cableLines().flatMap((line) => [
    {line, top: false},
    {line, top: true},
  ]);
  for (const {line, top} of ends) {
    const {position} = stationModel(top).body.geometry().attributes;
    const grid = heightsFromTriangles(position.array, null, ARCH.STEP);
    arches.push(
      ...solidFromHeights(
        'station',
        top ? line.x1 : line.x0,
        top ? line.z1 : line.z0,
        line.yaw + (top ? Math.PI : 0),
        top ? line.y1 : line.y0,
        grid
      )
    );
  }
}

// The clubhouse on the golf island (golf-island-models.js)
if (
  ChillFlightLogic.SHOW_OBJECTS !== false &&
  ChillFlightLogic.golfCourses().some((course) => course.island)
) {
  const {x, y, z} = clubhousePlace();
  const {position} = clubhouseModel().attributes;
  const grid = heightsFromTriangles(position.array, null, ARCH.STEP);
  arches.push(...solidFromHeights('clubhouse', x, z, 0, y, grid));
}

// The dragon skeleton (pyramids.js) is too big to knock over too: solid,
// built from its bones' heights seen from above, so the plane glances off
// it or lands on its back and the buggy drives round it. Bones lying flat
// stay open to drive over.
function dragonSkeletonSolid() {
  const dragon = ChillFlightLogic.dragonSite(simplex, {WATER_LEVEL});
  if (!dragon) return [];
  const geo = dragonSkeletonGeo();
  const grid = heightsFromTriangles(
    geo.attributes.position.array,
    geo.index ? geo.index.array : null,
    ARCH.STEP
  );
  return solidFromHeights(
    'skeleton',
    dragon.x,
    dragon.z,
    dragon.yaw,
    dragon.base,
    grid
  );
}
if (ChillFlightLogic.SHOW_OBJECTS !== false) {
  arches.push(...dragonSkeletonSolid());
}

// The two alien portals (pyramids.js): solid pillars and lintels, with the
// opening between them clear to fly or drive through into the wormhole.
function portalsSolid() {
  const sites = ChillFlightLogic.portalSites(simplex, {WATER_LEVEL});
  if (!sites) return [];
  const {body} = portalGeos();
  const grid = heightsFromTriangles(
    body.attributes.position.array,
    body.index ? body.index.array : null,
    ARCH.STEP
  );
  const out = [];
  for (const portal of [sites.east, sites.west]) {
    if (!portal) continue;
    const arch = portalArch(portal.x, portal.z, portal.yaw, portal.base, grid);
    if (arch) out.push(arch);
  }
  return out;
}
if (ChillFlightLogic.SHOW_OBJECTS !== false) {
  arches.push(...portalsSolid());
}

/**
 * Rebuilds the arches' meshes when the terrain's grid (state.SEGMENTS) has
 * changed with the graphics preset, so they stay as faceted as the land.
 */
export function refreshArchDetail() {
  if (state.SEGMENTS === builtSegments) return;
  builtSegments = state.SEGMENTS;
  for (const mesh of meshes) {
    mesh.geometry.dispose();
    mesh.geometry = archGeometry(mesh.userData.arch, groundAt);
  }
}
