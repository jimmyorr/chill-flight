// Soft shade on the ground where things stand on it: under trees, round
// houses, rocks and walls, so they look planted instead of set on top.
// The shade of the chunks round the plane is painted on the processor, once
// per chunk, into one texture that wraps round the world (each chunk always
// paints the same square of it). The ground reads it with a single lookup.
import * as THREE from 'three';
import {ART_PAINTED} from './art-style.js';
import {CHUNK_SIZE} from './constants.js';
import {
  GROUND_SHADE_SPAN as SPAN,
  chunks,
  groundShadeUniforms,
} from './terrain-geometry.js';
import {renderer} from './sky.js';
import {state} from './state.js';

const TILE = 256; // texels across one chunk, about 6 units each
const TEXEL = CHUNK_SIZE / TILE;
const SIZE = SPAN * TILE;
const ENABLED =
  !ART_PAINTED &&
  new URLSearchParams(globalThis.location?.search ?? '').get('groundShade') !==
    '0';

// What casts shade: how dark, how far past its footprint the shade fades out
// (units), and whether it's round (a crown) or a box (a building)
const CROWN = {dark: 0.7, soft: 5, round: true};
const BUILDING = {dark: 0.95, soft: 10, round: false};
const SMALL = {dark: 0.75, soft: 6, round: true};
const WALL = {dark: 0.6, soft: 5, round: false};
const AFLOAT = /[Bb]oat|caique|buoy/;
function shadeOf(type) {
  if (AFLOAT.test(type)) return null;
  if (/Leaves$|^mushroomCap$|^swamp(Cypress|Tupelo)/.test(type)) return CROWN;
  if (/^stoneWall/.test(type)) return WALL;
  if (
    /Body$|^(windmillBase|castleRuins|fireLookout|trailer\d)$/.test(type) ||
    /^dinoSkull/.test(type)
  ) {
    return BUILDING;
  }
  if (
    /^(rock|snowRock|desertRock|granite|bush|hayBale|fallenLog|stump|cactus|crystal|snowman)$/.test(
      type
    ) ||
    /^(dead|twistedDead).*Trunk$|^swamp(DeadOak|Snag|Log|Stump)$/.test(type)
  ) {
    return SMALL;
  }
  return null;
}

const _light = new Float32Array(TILE * TILE); // 1 open to the sky, 0 shut in
const _paintedAs = new Array(SPAN * SPAN).fill(''); // see signature
const _footprints = new Map(); // type -> {shade, box} or null
const _at = new THREE.Vector3();
let _map = null;
let _tile = null;
const _falls = new Map(); // chunk key -> props knocked over in it

function footprint(type, types) {
  let f = _footprints.get(type);
  if (f !== undefined) return f;
  const shade = shadeOf(type);
  const geo = types.get(type)?.geo;
  f = null;
  if (shade && geo) {
    if (!geo.boundingBox) geo.computeBoundingBox();
    if (!geo.boundingBox.isEmpty()) f = {shade, box: geo.boundingBox};
  }
  _footprints.set(type, f);
  return f;
}

// Darkens _light under one chunk's props, for the square starting at
// (left, top) in the world
function paintProps(chunk, types, left, top) {
  const instanceData = chunk.userData.instanceData;
  for (const type in instanceData) {
    const f = footprint(type, types);
    if (!f) continue;
    const {box, shade} = f;
    const {dark, soft, round} = shade;
    const m = instanceData[type].matrices;
    const cx = (box.min.x + box.max.x) / 2;
    const cz = (box.min.z + box.max.z) / 2;
    for (let i = 0, o = 0; i < instanceData[type].count; i++, o += 16) {
      if (m[o + 15] === 0) continue; // knocked over (hideInstance)
      const sx = Math.hypot(m[o], m[o + 2]);
      const sz = Math.hypot(m[o + 8], m[o + 10]);
      if (sx < 1e-3 || sz < 1e-3) continue;
      const hx = ((box.max.x - box.min.x) / 2) * sx;
      const hz = ((box.max.z - box.min.z) / 2) * sz;
      // Its middle and reach, in texels of this square
      const x = (m[o + 12] + m[o] * cx + m[o + 8] * cz - left) / TEXEL - 0.5;
      const z =
        (m[o + 14] + m[o + 2] * cx + m[o + 10] * cz - top) / TEXEL - 0.5;
      const reach =
        ((round ? Math.max(hx, hz) : Math.hypot(hx, hz)) + soft) / TEXEL;
      const x0 = Math.max(0, Math.ceil(x - reach));
      const x1 = Math.min(TILE - 1, Math.floor(x + reach));
      const z0 = Math.max(0, Math.ceil(z - reach));
      const z1 = Math.min(TILE - 1, Math.floor(z + reach));
      const ax = m[o] / sx;
      const az = m[o + 2] / sx;
      const bx = m[o + 8] / sz;
      const bz = m[o + 10] / sz;
      for (let tz = z0; tz <= z1; tz++) {
        for (let tx = x0; tx <= x1; tx++) {
          const dx = (tx - x) * TEXEL;
          const dz = (tz - z) * TEXEL;
          const u = Math.abs(dx * ax + dz * az);
          const v = Math.abs(dx * bx + dz * bz);
          let k; // 1 underneath, 0 where the shade ends
          if (round) {
            k = 1 - Math.hypot(u / (hx + soft), v / (hz + soft));
            k *= 1.6;
          } else {
            k = 1 - Math.hypot(Math.max(u - hx, 0), Math.max(v - hz, 0)) / soft;
          }
          if (k <= 0) continue;
          if (k > 1) k = 1;
          _light[tz * TILE + tx] *= 1 - dark * k * k * (3 - 2 * k);
        }
      }
    }
  }
}

function paintChunk(cx, cz, types) {
  _light.fill(1);
  const left = (cx - 0.5) * CHUNK_SIZE;
  const top = (cz - 0.5) * CHUNK_SIZE;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const chunk = chunks.get(`${cx + dx},${cz + dz}`);
      if (chunk?.userData.instanceData) paintProps(chunk, types, left, top);
    }
  }
  const px = THREE.MathUtils.euclideanModulo(cx, SPAN) * TILE;
  const pz = THREE.MathUtils.euclideanModulo(cz, SPAN) * TILE;
  const out = _tile.image.data;
  for (let i = 0; i < out.length; i++) out[i] = (1 - _light[i]) * 255;
  // (The whole map is kept too, for when the graphics context is restored)
  for (let z = 0; z < TILE; z++) {
    _map.image.data.set(
      out.subarray(z * TILE, (z + 1) * TILE),
      (pz + z) * SIZE + px
    );
  }
  renderer.copyTextureToTexture(_tile, _map, null, _at.set(px, pz, 0));
}

function shadeTexture(size) {
  const texture = new THREE.DataTexture(
    new Uint8Array(size * size),
    size,
    size,
    THREE.RedFormat
  );
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// Which chunks a square was painted from, and what's been knocked over since
function signature(cx, cz) {
  let sig = `${cx},${cz}`;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const key = `${cx + dx},${cz + dz}`;
      sig += `|${chunks.get(key)?.userData._instId ?? ''}.${_falls.get(key) ?? 0}`;
    }
  }
  return sig;
}

let _stale = true;
let _cornerX = NaN;
let _cornerZ = NaN;

// Chunks of props came or went
export function groundShadeChanged() {
  _stale = true;
}

// Something standing at (x, z) was knocked over
export function groundShadeFell(x, z) {
  const key = `${Math.round(x / CHUNK_SIZE)},${Math.round(z / CHUNK_SIZE)}`;
  _falls.set(key, (_falls.get(key) ?? 0) + 1);
  _stale = true;
}

// Paints at most one chunk's square a frame, the nearest first. `types` are
// the instanced props' models, (x, z) is where the view is.
export function updateGroundShade(types, x, z) {
  const on = ENABLED && state._enableObjects;
  groundShadeUniforms.uGroundShade.value = on ? 1 : 0;
  if (!on) return;
  // The square of SPAN x SPAN chunks round the nearest corner between chunks
  const cornerX = Math.round(x / CHUNK_SIZE - 0.5);
  const cornerZ = Math.round(z / CHUNK_SIZE - 0.5);
  if (cornerX !== _cornerX || cornerZ !== _cornerZ) {
    _cornerX = cornerX;
    _cornerZ = cornerZ;
    _stale = true;
  }
  if (!_stale) return;
  if (!_map) {
    _map = shadeTexture(SIZE);
    _tile = shadeTexture(TILE);
    renderer.initTexture(_map);
    groundShadeUniforms.uGroundShadeMap.value = _map;
  }
  let best = null;
  let bestDistance = Infinity;
  for (let cz = cornerZ - 1; cz <= cornerZ + 2; cz++) {
    for (let cx = cornerX - 1; cx <= cornerX + 2; cx++) {
      const slot =
        THREE.MathUtils.euclideanModulo(cz, SPAN) * SPAN +
        THREE.MathUtils.euclideanModulo(cx, SPAN);
      const sig = signature(cx, cz);
      if (_paintedAs[slot] === sig) continue;
      const distance = Math.hypot(cx * CHUNK_SIZE - x, cz * CHUNK_SIZE - z);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = {cx, cz, slot, sig};
      }
    }
  }
  if (!best) {
    _stale = false;
    return;
  }
  _paintedAs[best.slot] = best.sig;
  paintChunk(best.cx, best.cz, types);
}
