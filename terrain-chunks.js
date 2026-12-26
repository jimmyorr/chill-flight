// --- GLOBAL INSTANCING ARCHITECTURE ---
import * as THREE from 'three';
import {
  farCanopy,
  farTrunk,
  fillVertexColor,
  fitToBounds,
  gableUnitGeo,
  geometryAverageColor,
  shadowBox,
  shadowCone,
  shadowCylinder,
  shadowGable,
  towerFarGeo,
} from './low-poly.js';
import {breakwaterTopIn} from './breakwater-logic.js';
import {onTrack, trackEdge} from './track-logic.js';
import {
  rampBlocksIn,
  rampDeckIn,
  rampEnteredIn,
  rampTopIn,
} from './ramp-logic.js';
import {createWaterfall} from './waterfalls.js';
import {scene} from './scene.js';
import {getBirdRigIndex} from './bird-models.js';
import {
  BRIDGE_SEGMENT_LENGTH,
  ModelAssembler,
  VOLCANO_X,
  VOLCANO_Z,
  _terrainGeometryPool,
  _waterGeometryPool,
  barnBodyGeo,
  barnMat,
  barnRoofGeo,
  barnSiloBodyGeo,
  barnSiloMat,
  barnSiloRoofGeo,
  barnSiloRoofMat,
  birdChunks,
  headlandLighthouseChunks,
  strayBirds,
  boatBoomGeo,
  boatDeckGeo,
  boatDeckMat,
  boatHullGeo,
  boatHullPalette,
  boatMastGeo,
  boatRimGeo,
  boatRimFoamGeo,
  boatRimMat,
  boatSailGeo,
  boatSailMat,
  bridgeDeckGeo,
  bridgeDeckMat,
  highwayDeckMat,
  ROAD_ASPHALT,
  ROAD_PAINT,
  highwayRailMat,
  ROAD_RAIL,
  townStreetGeo,
  bridgeGirderGeo,
  bridgeGirderMat,
  bridgePierCapGeo,
  bridgePierFootingGeo,
  bridgePierShaftGeo,
  bridgePilingMat,
  bridgeRailGeo,
  bushBaseMat,
  bushGeo,
  cactusGeo,
  cactusNearGeo,
  cactusShadowGeo,
  cactusFarGeo,
  cactusMat,
  joshuaGeos,
  joshuaTrunkMat,
  hayBaleGeo,
  hayBarnBodyGeo,
  hayBarnRoofGeo,
  hayBaleMat,
  fallenLogGeo,
  stumpGeo,
  fallenLogMat,
  sealGeo,
  sealMat,
  buoyGeos,
  buoyTopMat,
  breakwaterRockGeos,
  breakwaterHeadGeo,
  breakwaterBeaconGeos,
  breakwaterSurfGeo,
  breakwaterSurfMat,
  marinaDockGeo,
  jumpRampGeo,
  sheepGeos,
  goatGeos,
  deerGeos,
  sheepDarkMat,
  iceHutGeos,
  iceHutRoofMat,
  appleTreeGeos,
  birchGeos,
  broadleafOakGeos,
  castleRuinsGeo,
  castleRuinsMat,
  cherryBlossomGeos,
  chunkQueueSet,
  chunks,
  clearElevationCache,
  clearInstancedMeshPool,
  createRockArchGeometries,
  deadCottonwoodGeo,
  deadTreeGeo,
  deadTreeMat,
  deciduousGeos,
  desertRockMat,
  fireCoreGeo,
  fireGlowMat,
  fireLogGeo,
  fireLogMat,
  fireMat,
  fruitTreeGeos,
  getElevation,
  getInstancedMesh,
  penguinGeo,
  penguinMat,
  farHouseBodyGeo,
  farHouseRoofGeo,
  farHouseWindowGeo,
  farTwoStoryBodyGeo,
  farTwoStoryRoofGeo,
  houseAdobeBodyGeo,
  houseBodyGeo,
  houseChimneyGeo,
  houseChimneyMat,
  houseDoorGeo,
  houseDoorMat,
  houseRoofGeo,
  houseTintMat,
  houseVertexTintMat,
  houseWindowGeo,
  houseWindowMat,
  iceFloeMainGeo,
  icebergMainGeo,
  icebergMat,
  japaneseMapleGeos,
  lighthouseBeamMat,
  lighthouseBeamGeo,
  LIGHTHOUSE_TOWER_PARTS,
  lighthouseHeadlandBeamMat,
  lilyPadGeo,
  lilyPadMat,
  magnoliaGeos,
  monasteryBodyGeo,
  monasteryBodyMat,
  monasteryRoofGeo,
  monasteryRoofMat,
  mountainRowanGeos,
  mushroomGeos,
  mushroomStalkMat,
  mushroomCapMat,
  crystalClusterGeo,
  crystalMat,
  crystalShardGeo,
  crystalShardMat,
  crystalSpireGeos,
  oakGeos,
  orchardAppleGeos,
  palmGeos,
  persistentLighthouseBeam,
  persistentLighthouseLight,
  pierDeckGeo,
  pierDeckLGeo,
  pierDeckMat,
  pierPostGeo,
  pirateShipGeos,
  pirateShipReflectionGeos,
  pirateShipMat,
  plumTreeGeos,
  reflectionMat,
  releaseInstancedMesh,
  resetChunkQueue,
  roadCentreDashGeo,
  roadSlipLineGeo,
  SLIP_EDGE_LINE_X,
  ROAD_EDGE_LINE_X,
  roadEdgeLineGeo,
  roadCentreLinesGeo,
  roadLaneDashesGeo,
  roadWhiteMat,
  rockArchGrassMat,
  rockGeo,
  graniteGeo,
  graniteFarGeo,
  graniteMat,
  rockMat,
  sailboatMooredReflectionGeo,
  sailboatMoored,
  sailboatReflectionGeo,
  SAIL_FURL,
  sculptedPineGeos,
  smokeGeo,
  smokeMat,
  snowRockMat,
  snowSpruceGeos,
  buildSnowmanDebrisGeos,
  snowmanGeo,
  snowmanMat,
  strawHutBodyGeo,
  timberBarnBodyGeo,
  timberBarnRoofGeo,
  strawHutMat,
  strawHutRoofGeo,
  streetlightArmGeo,
  streetlightBulbGeo,
  streetlightBulbMat,
  streetlightDecalGeo,
  streetlightDecalMat,
  tentGeos,
  tentMat,
  streetlightPoleGeo,
  streetlightPoleMat,
  tallDeciduousGeos,
  plainTerrainMaterial,
  unshadedTerrainMaterial,
  terrainMaterial,
  treeLeavesBaseMat,
  treeLeavesGeo,
  treeTrunkGeo,
  treeTrunkMat,
  twistedDeadOakGeo,
  twoStoryAdobeBodyGeo,
  twoStoryBodyGeo,
  twoStoryChimneyGeo,
  twoStoryRoofGeo,
  useInstancedDepthMaterial,
  waterMaterial,
  waterUniforms,
  watercraftChunks,
  whiteSmokeMat,
  windmillBaseGeo,
  windmillBaseMat,
  windmillBladesDepthMat,
  windmillBladesGeo,
  windmillBladesMat,
  woodMat,
  yAxis,
} from './terrain-geometry.js';
import {
  CHUNK_SIZE,
  FAR_CELL,
  FAR_SEGMENTS,
  MAP_HEIGHT_SCALE,
  MAP_WORLD_SIZE,
  MOUNTAIN_LEVEL,
  WATER_LEVEL,
  createMaterial,
  terrainUniforms,
  updateUrlParams,
} from './constants.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {ART_PAINTED} from './art-style.js';
import {skyUniforms} from './sky-uniforms.js';
import {boatMat, buildSmallBoatGeos} from './boat-models.js';
import {buildStoneWallGeos, buildTractorGeos} from './farm-models.js';
import {buildSwampGeos, createSwampFarCanopy} from './swamp-models.js';
import {XMAS_FAR_TYPES, buildXmasGeos, xmasGlowMat} from './xmas-models.js';
import {
  buildLandmarkDebrisGeos,
  buildLandmarkGeos,
  buildingMat,
  LANDMARK_HOUSES,
  LANDMARK_SMALL,
  LANDMARK_TOWERS,
  PIER_DECK_TOP,
} from './building-models.js';
import {log} from './logger.js';
import {simplex} from './noise.js';
import {
  keepFullList,
  removeFromTile,
  showAll,
  trimToView,
} from './view-trim.js';
import {weldModel, weldShadow} from './weld.js';
import {groundShadeChanged, groundShadeFell} from './ground-shade.js';
import {
  SHADOW_SUN_DISTANCE,
  camera,
  dirLight,
  getCameraWorldPosition,
  renderer,
} from './sky.js';
import {headlight, planeGroup} from './airplane.js';
import {terrainWorkerManager} from './terrain-worker-manager.js';
import {ALIEN_PROPS_AT, BREAKABLE, generateChunkData} from './terrain-gen.js';
import {hooks} from './hooks.js';
import {EXPLORE, clearingsNear, findSites} from './finds-logic.js';
import {state} from './state.js';

// Geese whose chunk has unloaded fly on in the scene, animated with the rest
scene.add(strayBirds);
birdChunks.add(strayBirds);

// Trees and other world-wide props are instanced per type, in tiles of
// TREE_TILE_CHUNKS x TREE_TILE_CHUNKS chunks so three.js can skip tiles outside
// the view. Only the props in view are drawn out of each (view-trim.js), so
// big tiles cost no extra triangles and mean fewer draw calls.
const TREE_TILE_CHUNKS = 4;
// Distant stand-ins (|far) have tiles of their own, twice as wide and each
// covering whole ones of the others. In VR tiles are drawn whole, so smaller
// ones save triangles there.
const FAR_TILE_CHUNKS = 8;
const FAR_TILE_CHUNKS_VR = 4;
const REBUILD_WAIT_MS = 500;

// Which tile a chunk is in. Every flight starts at chunk 0, so that's the
// middle of a tile: at the corner of four, the start took a fifth more draws
const tileAt = (chunk, span) => Math.floor(chunk / span + 0.5);

// The tiles don't cast shadows: that would draw every tree within draw
// distance (~10 km) into the shadow map. Instead a shadow-only mesh per type
// holds just the chunks whose box touches the shadow camera's frustum. The
// set is refreshed once the light has moved SHADOW_REBUILD_STEP, so each
// chunk's box is padded by that much: chunks the shadow map reaches before
// the next refresh already cast. Chunks whose shadows would all fall outside
// the view are left out too (shadowInView).
const TREE_SHADOW_CHUNK_RADIUS = 4;
const SHADOW_REBUILD_STEP = 700;
const SHADOW_MAP_REACH = 4096; // units across
const SHADOW_REBUILD_STEP_SQ = SHADOW_REBUILD_STEP * SHADOW_REBUILD_STEP;
const SHADOW_CHUNK_HALF = CHUNK_SIZE / 2 + SHADOW_REBUILD_STEP;
const _shadowMatrix = new THREE.Matrix4();
const _shadowFrustum = new THREE.Frustum();
const _chunkShadowBox = new THREE.Box3();
// How far outside the view (in units) a chunk's shadow still counts as in it
// when the set is made, so it isn't remade at every turn of the camera
const SHADOW_VIEW_MARGIN = 600;
// How far toward the sun of the shadowed ground props cast shadows from
const PROP_SHADOW_RANGE = 4000;
const PROP_SHADOW_HEIGHT = 60; // the tallest usual props, trees and towers
const _viewDir = new THREE.Vector3();
const _viewFrom = new THREE.Vector3();
const _lightDir = new THREE.Vector3();
const _shadowPoint = new THREE.Vector3();
// Sets the two directions shadowInView goes by
export function aimShadowView() {
  camera.getWorldDirection(_viewDir);
  getCameraWorldPosition(_viewFrom);
  _lightDir.subVectors(dirLight.target.position, dirLight.position).normalize();
}

// Whether shadows of a chunk's props may fall within `margin` units of the
// view, taken as a cone round the whole screen so rolling changes nothing.
// Call aimShadowView first.
export function shadowInView(chunk, margin) {
  const {minY = 0, maxY = 800, chunkX, chunkZ} = chunk.userData;
  const slope =
    Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) *
    Math.hypot(1, camera.aspect);
  const cos = 1 / Math.hypot(1, slope);
  const top = maxY + PROP_SHADOW_HEIGHT;
  // From the chunk itself to where its highest shadow meets its lowest ground
  const reach = Math.min(
    (top - minY) / Math.max(-_lightDir.y, 0.05),
    SHADOW_MAP_REACH
  );
  const radius =
    Math.hypot(CHUNK_SIZE * Math.SQRT1_2, (top - minY) / 2) +
    reach / 4 +
    margin;
  for (let along = 0; along <= 1; along += 0.5) {
    _shadowPoint
      .set(chunkX * CHUNK_SIZE, (minY + top) / 2, chunkZ * CHUNK_SIZE)
      .addScaledVector(_lightDir, along * reach)
      .sub(_viewFrom);
    const ahead = _shadowPoint.dot(_viewDir);
    const aside = Math.sqrt(
      Math.max(_shadowPoint.lengthSq() - ahead * ahead, 0)
    );
    if (ahead > -radius && (aside - ahead * slope) * cos < radius) return true;
  }
  return false;
}

// Beyond this many chunks (~3 km) from the plane, types with a far version
// (see setFarGeometry below) swap to it: a 5-unit bush or a tree canopy is a
// few pixels across at that range, so the full models only cost triangles.
// (Woods are dense enough that 3 chunks out cost ~350k more triangles.)
const TREE_LOD_CHUNK_RADIUS = 2;
// How far out (in chunks) Low's lean props draw (state.leanProps)
const LEAN_PROP_RADIUS = 3;
// ...and out to how many chunks they keep their usual (stand-in) models before
// switching to the far ones: 0 is the plane's own chunk, so nearby swamp
// trees aren't round blobs (about 10% more triangles than far models only)
const LEAN_NEAR_RADIUS = 0;

// Canopies, palms, cacti, bushes, houses and farm things (setFarGeometry's
// `screenSized`) keep their full models only out to where a canopy still
// spans this many pixels: within 1 chunk (at least 1,500 units) or 2. They're
// most of the triangles drawn.
const CANOPY_DETAIL_PIXELS = 8;
// Always 1 on a phone, whose short side is under this many CSS pixels: held
// upright it has the pixels for 2, but on a screen that small a canopy there
// is about a millimetre, and 2 drew over half again as many triangles
const PHONE_SCREEN_SIZE = 600;
// Types with a close-up version (setNearGeometry: the full Polyfork trees and
// cobbled walls behind the low-poly stand-ins) draw it within this many units
// of the plane, to the nearest cell: a chunk is 4x4 of them. (By whole chunk,
// a wall 1,900 units off had all its cobbles: 318k triangles in wall country.)
const CLOSE_UP_RANGE = 500;
// ...and the walls, whose cobbles are a pixel or two at this distance
const WALL_CLOSE_UP_RANGE = 250;
const CLOSE_CELLS = 4;
const CLOSE_CELL_SIZE = CHUNK_SIZE / CLOSE_CELLS;
const ALL_CELLS = (1 << (CLOSE_CELLS * CLOSE_CELLS)) - 1;
const CLOSE_UP_EARLY = 120;
const CLOSE_UP_LATE = 400;

// From (x, z), `oy` above the ground, to a cell of the chunk whose corner is
// at (left, top)
function cellDistance(cell, left, top, x, oy, z) {
  const x0 = left + (cell % CLOSE_CELLS) * CLOSE_CELL_SIZE;
  const z0 = top + Math.floor(cell / CLOSE_CELLS) * CLOSE_CELL_SIZE;
  const ox = Math.max(x0 - x, x - x0 - CLOSE_CELL_SIZE, 0);
  const oz = Math.max(z0 - z, z - z0 - CLOSE_CELL_SIZE, 0);
  return Math.hypot(ox, oy, oz);
}

// Whether a cell within range is missing from `masks`, or one is long past
function closeUpMasksOff(masks, range, x, y, z, cx, cz) {
  let i = 0;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++, i++) {
      const maxY = chunks.get(`${cx + dx},${cz + dz}`)?.userData?.maxY ?? 800;
      const oy = Math.max(y - maxY, 0);
      if (oy > range && masks[i] === 0) continue;
      const left = (cx + dx - 0.5) * CHUNK_SIZE;
      const top = (cz + dz - 0.5) * CHUNK_SIZE;
      for (let cell = 0; cell < CLOSE_CELLS * CLOSE_CELLS; cell++) {
        const d = cellDistance(cell, left, top, x, oy, z);
        const close = (masks[i] >> cell) & 1;
        if (close ? d > range + CLOSE_UP_LATE : d <= range) return true;
      }
    }
  }
  return false;
}

// Which cells of the nine chunks round (cx, cz) are within `range` of
// (x, y, z) in 3D (measured above each chunk's maxY so flying high above the
// clouds drops close-up prop models down to their base stand-ins), as one
// number of bits per chunk. Returns whether any changed.
// Each change rebuilds tiles, so they're redone only when a cell comes within
// range that isn't in yet, or one falls CLOSE_UP_LATE behind; those about to
// come within range (CLOSE_UP_EARLY) are then taken along.
function updateCloseUpMasks(masks, range, x, y, z, cx, cz, moved) {
  if (!moved && !closeUpMasksOff(masks, range, x, y, z, cx, cz)) return false;
  let changed = false;
  let i = 0;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++, i++) {
      const chunk = chunks.get(`${cx + dx},${cz + dz}`);
      const oy = Math.max(y - (chunk?.userData?.maxY ?? 800), 0);
      const left = (cx + dx - 0.5) * CHUNK_SIZE;
      const top = (cz + dz - 0.5) * CHUNK_SIZE;
      let mask = 0;
      for (let cell = 0; cell < CLOSE_CELLS * CLOSE_CELLS; cell++) {
        const d = cellDistance(cell, left, top, x, oy, z);
        if (d <= range + CLOSE_UP_EARLY) mask |= 1 << cell;
      }
      if (masks[i] !== mask) {
        masks[i] = mask;
        changed = true;
      }
    }
  }
  return changed;
}

// Splits a chunk's instances of one type into those in the `mask` cells and
// the rest: `slots[i]` is instance i's place among its own half.
function splitCloseUp(data, mask, chunkX, chunkZ) {
  // (Kept from the first time: hideInstance zeroes a matrix, position and all)
  if (data._cells?.length !== data.count) {
    data._cells = new Uint8Array(data.count);
    const left = (chunkX - 0.5) * CHUNK_SIZE;
    const top = (chunkZ - 0.5) * CHUNK_SIZE;
    const cellAt = (d) =>
      THREE.MathUtils.clamp(
        Math.floor(d / CLOSE_CELL_SIZE),
        0,
        CLOSE_CELLS - 1
      );
    for (let i = 0; i < data.count; i++) {
      data._cells[i] =
        cellAt(data.matrices[i * 16 + 12] - left) +
        cellAt(data.matrices[i * 16 + 14] - top) * CLOSE_CELLS;
    }
  }
  const slots = new Uint16Array(data.count);
  let closeCount = 0;
  let restCount = 0;
  for (let i = 0; i < data.count; i++) {
    slots[i] = (mask >> data._cells[i]) & 1 ? closeCount++ : restCount++;
  }
  return {mask, slots, closeCount, restCount};
}
const inCloseHalf = (data, i) => (data._split.mask >> data._cells[i]) & 1;

const CANOPY_SIZE = 16;
function canopyDetailRadius() {
  if (Math.min(window.innerWidth, window.innerHeight) < PHONE_SCREEN_SIZE) {
    return 1;
  }
  // The preset's pixel ratio, not the one adaptive quality lowers for a while
  const height =
    window.innerHeight * (state._basePixelRatio ?? renderer.getPixelRatio());
  const pixelsPerUnitAt1 =
    height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  const detailDistance =
    (CANOPY_SIZE * pixelsPerUnitAt1) / CANOPY_DETAIL_PIXELS;
  return detailDistance < CHUNK_SIZE ? 1 : TREE_LOD_CHUNK_RADIUS;
}

function createTreeInstancedMesh(geo, mat, capacity, useColor) {
  const mesh = new THREE.InstancedMesh(geo, mat, capacity);
  useInstancedDepthMaterial(mesh);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (useColor) {
    mesh.instanceColor = new THREE.InstancedBufferAttribute(
      new Float32Array(capacity * 3),
      3
    );
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  }
  mesh.count = 0;
  return mesh;
}

function markInstancesUpdated(mesh, useColor) {
  mesh.instanceMatrix.clearUpdateRanges();
  mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
  mesh.instanceMatrix.needsUpdate = true;
  if (useColor) {
    mesh.instanceColor.clearUpdateRanges();
    mesh.instanceColor.addUpdateRange(0, mesh.count * 3);
    mesh.instanceColor.needsUpdate = true;
  }
}

// Copies the instances of one half of a split chunk (splitCloseUp)
function copySplitInstances(mesh, dstSlot, data, close, useColor) {
  const {matrices, colors, count} = data;
  const {slots} = data._split;
  const {matrices: dstM, colors: dstC} = mesh.userData.all;
  for (let i = 0; i < count; i++) {
    if (Boolean(inCloseHalf(data, i)) !== close) continue;
    const slot = dstSlot + slots[i];
    for (let k = 0; k < 16; k++) dstM[slot * 16 + k] = matrices[i * 16 + k];
    if (!useColor) continue;
    for (let k = 0; k < 3; k++) {
      dstC[slot * 3 + k] = colors ? colors[i * 3 + k] : 1;
    }
  }
}

// Fits a tile's culling sphere to the instances in it, so three.js skips it
// whenever none are on screen
const _fitMin = new THREE.Vector3();
const _fitMax = new THREE.Vector3();
const _fitAt = new THREE.Vector3();
function fitInstanceBounds(mesh) {
  const {all} = mesh.userData;
  const m = all.matrices;
  const geo = mesh.geometry;
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  _fitMin.setScalar(Infinity);
  _fitMax.setScalar(-Infinity);
  let scaleSq = 0;
  for (let i = 0; i < all.count; i++) {
    const o = i * 16;
    if (m[o + 15] === 0) continue; // hidden (hideInstance)
    _fitAt.set(m[o + 12], m[o + 13], m[o + 14]);
    _fitMin.min(_fitAt);
    _fitMax.max(_fitAt);
    scaleSq = Math.max(
      scaleSq,
      m[o] ** 2 + m[o + 1] ** 2 + m[o + 2] ** 2,
      m[o + 4] ** 2 + m[o + 5] ** 2 + m[o + 6] ** 2,
      m[o + 8] ** 2 + m[o + 9] ** 2 + m[o + 10] ** 2
    );
  }
  const {sphere} = all;
  if (scaleSq === 0) {
    sphere.radius = 0;
    return;
  }
  const {center, radius} = geo.boundingSphere;
  sphere.center.addVectors(_fitMin, _fitMax).multiplyScalar(0.5);
  // (The margin is for what the shaders move: wind, turning sails, dancing)
  all.reach = (center.length() + radius) * Math.sqrt(scaleSq) * 1.1 + 10;
  all.size = 2 * radius * Math.sqrt(scaleSq);
  all.from = null;
  sphere.radius = _fitMin.distanceTo(_fitMax) / 2 + all.reach;
}

function syncDrawnAt(data) {
  // (Refilled in place: rebuilds run this for every type of every chunk)
  const drawnAt = (data.drawnAt ??= []);
  drawnAt.length = 0;
  // (A split chunk's tile meshes are looked up by hideInstance itself)
  if (data._tileMesh && !data._split) {
    drawnAt.push(data._tileMesh, data._tileSlot);
  }
  if (data._shadowMesh) drawnAt.push(data._shadowMesh, data._shadowSlot);
}

function copyScaledMatrices(dstM, dstSlot, srcM, count, share) {
  const {sx, sy, sz, tx, ty, tz} = share;
  for (let i = 0; i < count; i++) {
    const so = i * 16;
    const doff = (dstSlot + i) * 16;
    const m0 = srcM[so],
      m1 = srcM[so + 1],
      m2 = srcM[so + 2];
    const m4 = srcM[so + 4],
      m5 = srcM[so + 5],
      m6 = srcM[so + 6];
    const m8 = srcM[so + 8],
      m9 = srcM[so + 9],
      m10 = srcM[so + 10];
    dstM[doff] = m0 * sx;
    dstM[doff + 1] = m1 * sx;
    dstM[doff + 2] = m2 * sx;
    dstM[doff + 3] = 0;
    dstM[doff + 4] = m4 * sy;
    dstM[doff + 5] = m5 * sy;
    dstM[doff + 6] = m6 * sy;
    dstM[doff + 7] = 0;
    dstM[doff + 8] = m8 * sz;
    dstM[doff + 9] = m9 * sz;
    dstM[doff + 10] = m10 * sz;
    dstM[doff + 11] = 0;
    dstM[doff + 12] = m0 * tx + m4 * ty + m8 * tz + srcM[so + 12];
    dstM[doff + 13] = m1 * tx + m5 * ty + m9 * tz + srcM[so + 13];
    dstM[doff + 14] = m2 * tx + m6 * ty + m10 * tz + srcM[so + 14];
    dstM[doff + 15] = srcM[so + 15];
  }
}

function createLodDebugMat(hex, emissiveHex) {
  const mat = createMaterial({
    color: hex,
    emissive: emissiveHex,
    roughness: 0.85,
    metalness: 0.05,
    flatShading: true,
    vertexColors: false,
  });
  const baseCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, r) => {
    baseCompile(shader, r);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      ''
    );
  };
  return mat;
}
const lodNearMat = createLodDebugMat(0xff2a85, 0x330519);
const lodMidMat = createLodDebugMat(0x00e5ff, 0x002933);
const lodFarMat = createLodDebugMat(0x4b5be8, 0x0a0d2e);

// Tiered capacity sizing for tile and shadow InstancedMeshes: starts with a
// small floor (8) and grows in ~1.25x aligned steps instead of 2x power-of-2
// doubling, cutting capacity waste while keeping headroom against count jitter.
function instancedCapacity(count, maxInstances = Infinity) {
  let cap;
  if (count <= 8) cap = 8;
  else if (count <= 16) cap = 16;
  else if (count <= 32) cap = 32;
  else if (count <= 64) cap = 64;
  else {
    const target = Math.ceil(count * 1.25);
    const step =
      target <= 256 ? 32 : target <= 1024 ? 64 : target <= 4096 ? 256 : 512;
    cap = Math.ceil(target / step) * step;
  }
  return Math.max(count, Math.min(maxInstances, cap));
}

// Materials with shorter shader code (the define BY_DAY, see dayLight in
// constants.js): props always, which take the lamps' light by corner, and water
// while there is no lamp, northern light, firework or whitecap on it.
// updateWaterMaterials changes water over, one material a frame: the first time
// each takes a moment to set up, though its shader has been compiled
const dayWater = new Set([waterMaterial]);
if (waterMaterial.isMeshStandardMaterial) waterMaterial.defines.BY_DAY = '';
else dayWater.clear();
let waterByDay = true;
let waterToChange = [];
function updateWaterMaterials(lampsLit) {
  const byDay =
    !lampsLit &&
    skyUniforms.uAuroraIntensity.value <= 0.001 &&
    skyUniforms.uFireworkPos.value.w <= 0.001 &&
    waterUniforms.uWhitecaps.value <= 0.01;
  if (byDay !== waterByDay) {
    waterByDay = byDay;
    waterToChange = [...dayWater];
  }
  while (waterToChange.length) {
    const mat = waterToChange.shift();
    if ('BY_DAY' in mat.defines === byDay) continue;
    setByDay(mat, byDay);
    return;
  }
}
function setByDay(mat, byDay) {
  if (byDay) mat.defines.BY_DAY = '';
  else delete mat.defines.BY_DAY;
  mat.needsUpdate = true;
}
function shortenPropLight(mat) {
  if (mat.isMeshStandardMaterial && mat.metalness <= 0.4) {
    mat.defines.BY_DAY = '';
  }
}

class GlobalInstanceManager {
  constructor() {
    this.types = new Map();
    this.showLodColors = false;
    this.group = new THREE.Group();
    this.group.name = 'GlobalInstances';
    this.group.matrixAutoUpdate = false;
    this.farGroup = new THREE.Group();
    this.farGroup.name = 'GlobalFarInstances';
    this.farGroup.matrixAutoUpdate = false;
    this.group.add(this.farGroup);
    this.shadowGroup = new THREE.Group();
    this.shadowGroup.name = 'GlobalShadowInstances';
    this.shadowGroup.visible = false;
    this.shadowGroup.matrixAutoUpdate = false;
    this.group.add(this.shadowGroup);
    // The props' tiles all sit at the world's origin (scene-culling.js)
    this.group.userData.staticMatrices = true;
    scene.add(this.group);
    this._rebuildAt = 0;
    this._dirty = true;
    this._isCatchingUp = false; // tiles left for the next frames
    this._planeChunkX = NaN;
    // Range -> cells of the nine chunks round the plane within it (as bits)
    this._closeMasks = new Map([
      [CLOSE_UP_RANGE, new Uint16Array(9)],
      [WALL_CLOSE_UP_RANGE, new Uint16Array(9)],
    ]);
    this._planeChunkZ = NaN;
    this._nextChunkId = 0;
    this._farTileSpan = FAR_TILE_CHUNKS;
    this._configVersion = 0;
    this._maxNearBandRadius = 0;
    this._maxFarRadius = 0;
    this._tileSigs = new Map();
    this._farTileSigs = new Map();
    this._shadowSig = '';
    this._shadowsUnseen = []; // chunks left out by shadowInView
    this._lastShadowsEnabled = null;
    this._shadowLightPos = new THREE.Vector3(Infinity, Infinity, Infinity);
    this._shadowTargetPos = new THREE.Vector3(Infinity, Infinity, Infinity);
    if (renderer?.shadowMap) {
      const origShadowRender = renderer.shadowMap.render.bind(
        renderer.shadowMap
      );
      renderer.shadowMap.render = (lights, sc, cam) => {
        this.shadowGroup.visible = true;
        try {
          origShadowRender(lights, sc, cam);
        } finally {
          this.shadowGroup.visible = false;
        }
      };
    }
  }

  requestRebuild() {
    this._dirty = true;
  }

  // For map chunks that come and go at the edge of the draw distance: every
  // rebuild costs a few ms, so those within REBUILD_WAIT_MS share one
  requestRebuildSoon() {
    this._rebuildAt ||= performance.now() + REBUILD_WAIT_MS;
  }

  _createShadowMesh(geo, mat, capacity, customDepthMaterial) {
    const mesh = createTreeInstancedMesh(
      customDepthMaterial ? geo : weldShadow(geo),
      mat,
      capacity,
      false
    );
    if (customDepthMaterial) mesh.customDepthMaterial = customDepthMaterial;
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.visible = false;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }

  registerType(
    type,
    geo,
    mat,
    maxInstances = 30000,
    useColor = false,
    castsShadow = true,
    {alwaysVisible = false, noLodColor = false} = {}
  ) {
    // Shadow-only mesh is allocated lazily in rebuildAll() only when shadow
    // casters of this type exist and shadows are enabled, and disposed when
    // count drops to 0.
    shortenPropLight(mat);
    // Anime smooths its materials, but nearly every prop's model has flat faces
    // anyway: drawn as flat, they can share corners (weld.js), a fifth as many
    if (mat.userData.flatCorners && !mat.userData.roundCorners) {
      mat.flatShading = true;
    }
    this.types.set(type, {
      type,
      idx: this.types.size,
      geo,
      farGeo: geo, // see setFarGeometry
      farShare: null,
      nearGeo: null, // see setNearGeometry
      nearRange: CLOSE_UP_RANGE,
      mat,
      useColor,
      maxInstances,
      alwaysVisible,
      noLodColor,
      shadowMesh: null,
      shadowGeo: castsShadow ? geo : null,
      customDepthMaterial: null,
      shadowShare: null,
      shadowSig: '',
      screenSized: false,
      nearRadius: null,
      farRadius: Infinity,
      tiles: new Map(), // tile key (+ '|far' / '|close') -> on-screen InstancedMesh
      tileSigs: new Map(), // meshKey -> exact contributing chunk signature
    });
    this._configVersion++;
  }

  // Geometry for this type within `range` of the plane (see CLOSE_CELLS)
  // (its full model, where `geo` is a cheaper stand-in)
  setNearGeometry(type, nearGeo, range = CLOSE_UP_RANGE) {
    Object.assign(this.types.get(type), {nearGeo, nearRange: range});
    this._configVersion++;
    this.requestRebuild();
  }

  // Geometry for this type beyond TREE_LOD_CHUNK_RADIUS (or beyond
  // canopyDetailRadius() if `screenSized`), or null to not draw it that far
  // away. Beyond `farRadius` chunks it isn't drawn at all.
  setFarGeometry(
    type,
    farGeo,
    {
      screenSized = false,
      nearRadius = null,
      farRadius = Infinity,
      farShare = null,
    } = {}
  ) {
    const typeInfo = this.types.get(type);
    Object.assign(typeInfo, {
      farGeo,
      screenSized,
      nearRadius,
      farRadius,
      farShare,
    });
    if (nearRadius !== null && nearRadius > this._maxNearBandRadius) {
      this._maxNearBandRadius = nearRadius;
    }
    if (
      (farGeo === null || farGeo === typeInfo.geo) &&
      Number.isFinite(farRadius) &&
      farRadius > this._maxNearBandRadius
    ) {
      this._maxNearBandRadius = farRadius;
    }
    if (Number.isFinite(farRadius) && farRadius > this._maxFarRadius) {
      this._maxFarRadius = farRadius;
    }
    this._configVersion++;
    this.requestRebuild();
  }

  // Geometry this type casts shadows with. The shadow map stores 4,096 units
  // in 2,048 texels (2 units each), so a small prop's detail can't show in its
  // shadow; a simple shape casts nearly the same one for far fewer triangles.
  setShadowGeometry(type, shadowGeo) {
    const typeInfo = this.types.get(type);
    if (shadowGeo._shadowShare) {
      if (typeInfo.shadowMesh) {
        this.shadowGroup.remove(typeInfo.shadowMesh);
        typeInfo.shadowMesh.dispose();
        typeInfo.shadowMesh = null;
      }
      typeInfo.shadowGeo = null;
      typeInfo.shadowShare = shadowGeo._shadowShare;
    } else {
      typeInfo.shadowShare = null;
      typeInfo.shadowGeo = shadowGeo;
      if (typeInfo.shadowMesh) {
        typeInfo.shadowMesh.geometry = typeInfo.customDepthMaterial
          ? shadowGeo
          : weldShadow(shadowGeo);
      }
    }
    this._configVersion++;
    this.requestRebuild();
  }

  setShadowDepthMaterial(type, customDepthMaterial) {
    const typeInfo = this.types.get(type);
    typeInfo.customDepthMaterial = customDepthMaterial;
    if (typeInfo.shadowMesh) {
      if (customDepthMaterial)
        typeInfo.shadowMesh.geometry = typeInfo.shadowGeo;
      typeInfo.shadowMesh.customDepthMaterial = customDepthMaterial;
    }
    this._configVersion++;
    this.requestRebuild();
  }

  _tileMat(typeInfo, tileKey) {
    if (
      !this.showLodColors ||
      typeInfo.noLodColor ||
      typeInfo.type === 'townStreet'
    ) {
      return typeInfo.mat;
    }
    if (tileKey.endsWith('|far')) return lodFarMat;
    if (tileKey.endsWith('|close')) return lodNearMat;
    return lodMidMat;
  }

  setShowLodColors(enabled) {
    this.showLodColors = Boolean(enabled);
    for (const typeInfo of this.types.values()) {
      for (const [tileKey, mesh] of typeInfo.tiles) {
        mesh.material = this._tileMat(typeInfo, tileKey);
      }
    }
  }

  // Tile mesh for `type` with room for `count` instances, reused if possible.
  _tileMesh(typeInfo, tileKey, count, model, isFar = false) {
    const mat = this._tileMat(typeInfo, tileKey);
    const geo = weldModel(model, typeInfo.mat);
    let mesh = typeInfo.tiles.get(tileKey);
    const curCap = mesh ? mesh.instanceMatrix.count : 0;
    const shouldGrow = !mesh || curCap < count;
    const shouldShrink = Boolean(mesh) && curCap > 16 && count < curCap * 0.33;
    if (shouldGrow || shouldShrink) {
      const capacity = instancedCapacity(count, typeInfo.maxInstances);
      if (!mesh || capacity !== curCap) {
        if (mesh) {
          mesh.parent?.remove(mesh);
          mesh.dispose();
        }
        mesh = createTreeInstancedMesh(geo, mat, capacity, typeInfo.useColor);
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        mesh.matrixAutoUpdate = false;
        mesh.renderOrder = typeInfo.renderOrder || 0;
        mesh.boundingSphere = new THREE.Sphere(); // see view-trim.js
        keepFullList(mesh, capacity, typeInfo.useColor);
        typeInfo.tiles.set(tileKey, mesh);
        (isFar ? this.farGroup : this.group).add(mesh);
        return mesh;
      }
    }
    if (mesh.geometry !== geo) mesh.geometry = geo;
    if (mesh.material !== mat) mesh.material = mat;
    return mesh;
  }

  _removeTileMesh(typeInfo, meshKey) {
    const mesh = typeInfo.tiles.get(meshKey);
    if (!mesh) return;
    mesh.parent?.remove(mesh);
    mesh.dispose();
    typeInfo.tiles.delete(meshKey);
  }

  clear() {
    for (const typeInfo of this.types.values()) {
      for (const meshKey of [...typeInfo.tiles.keys()]) {
        this._removeTileMesh(typeInfo, meshKey);
      }
      typeInfo.tileSigs.clear();
      if (typeInfo.shadowMesh) {
        this.shadowGroup.remove(typeInfo.shadowMesh);
        typeInfo.shadowMesh.dispose();
        typeInfo.shadowMesh = null;
      }
      typeInfo.shadowSig = '';
    }
    this._tileSigs.clear();
    this._farTileSigs.clear();
    this._shadowSig = '';
    this._shadowLightPos.set(Infinity, Infinity, Infinity);
    this._shadowTargetPos.set(Infinity, Infinity, Infinity);
    if (chunks.size > 0) {
      chunks.forEach((chunk) => {
        const instanceData = chunk.userData.instanceData;
        if (!instanceData) return;
        for (const type in instanceData) {
          const data = instanceData[type];
          if (data._tileMesh || data._closeMesh || data._shadowMesh) {
            data._tileMesh = null;
            data._closeMesh = null;
            data._split = null;
            data._tileSlot = 0;
            data._tileIsFar = false;
            data._shadowMesh = null;
            data._shadowSlot = 0;
            syncDrawnAt(data);
          }
        }
      });
    }
    this._dirty = true;
  }

  rebuildAll() {
    const at =
      typeof window !== 'undefined' && state.isFreeCamera
        ? getCameraWorldPosition()
        : planeGroup.position;
    const planeChunkX = Math.round(at.x / CHUNK_SIZE);
    const planeChunkZ = Math.round(at.z / CHUNK_SIZE);
    let moved = false; // into another chunk
    const allAtOnce =
      state.isPaused ||
      state.isWarmingUp ||
      state.fastChunkDrain ||
      !(
        Math.abs(planeChunkX - this._planeChunkX) <= 1 &&
        Math.abs(planeChunkZ - this._planeChunkZ) <= 1
      );
    if (
      planeChunkX !== this._planeChunkX ||
      planeChunkZ !== this._planeChunkZ
    ) {
      this._planeChunkX = planeChunkX;
      this._planeChunkZ = planeChunkZ;
      this._dirty = true;
      moved = true;
    }
    for (const [range, masks] of this._closeMasks) {
      if (
        updateCloseUpMasks(
          masks,
          range,
          at.x,
          at.y,
          at.z,
          planeChunkX,
          planeChunkZ,
          moved
        )
      ) {
        this._dirty = true;
      }
    }
    const tileSpan = TREE_TILE_CHUNKS;
    const farTileSpan = renderer.xr.isPresenting
      ? FAR_TILE_CHUNKS_VR
      : FAR_TILE_CHUNKS;
    if (farTileSpan !== this._farTileSpan) {
      // (Entering or leaving VR: every far tile covers a different square now)
      this.clear();
      this._farTileSpan = farTileSpan;
    }
    const shadowsEnabled =
      Boolean(dirLight.castShadow) &&
      (state.isWarmingUp || (state.sunLightFactor ?? 1) >= 0.05);
    if (shadowsEnabled !== this._lastShadowsEnabled) {
      this._lastShadowsEnabled = shadowsEnabled;
      this._dirty = true;
    }
    const hasShadowCam =
      shadowsEnabled &&
      dirLight.position.distanceToSquared(dirLight.target.position) > 100;
    if (
      !this._dirty &&
      hasShadowCam &&
      (dirLight.position.distanceToSquared(this._shadowLightPos) >
        SHADOW_REBUILD_STEP_SQ ||
        dirLight.target.position.distanceToSquared(this._shadowTargetPos) >
          SHADOW_REBUILD_STEP_SQ)
    ) {
      this._dirty = true;
    }
    // (VR sees wider than the camera's own field of view)
    const trimShadows = hasShadowCam && !renderer.xr.isPresenting;
    if (trimShadows) {
      aimShadowView();
    }
    if (
      !this._dirty &&
      this._shadowsUnseen.some(
        (chunk) => !trimShadows || shadowInView(chunk, 0)
      )
    ) {
      this._dirty = true;
    }
    if (this._rebuildAt && performance.now() >= this._rebuildAt) {
      this._dirty = true;
    }
    if (!this._dirty) return;
    this._dirty = false;
    this._rebuildAt = 0;
    if (!this._isCatchingUp) groundShadeChanged();
    this._shadowsUnseen.length = 0;

    if (hasShadowCam) {
      this._shadowLightPos.copy(dirLight.position);
      this._shadowTargetPos.copy(dirLight.target.position);
      const shadowCam = dirLight.shadow.camera;
      shadowCam.position.copy(dirLight.position);
      shadowCam.lookAt(dirLight.target.position);
      // Only mountains cast shadows from further off than PROP_SHADOW_RANGE
      const {near} = shadowCam;
      shadowCam.near = SHADOW_SUN_DISTANCE - PROP_SHADOW_RANGE;
      shadowCam.updateProjectionMatrix();
      shadowCam.updateMatrixWorld();
      _shadowMatrix.multiplyMatrices(
        shadowCam.projectionMatrix,
        shadowCam.matrixWorldInverse
      );
      shadowCam.near = near;
      shadowCam.updateProjectionMatrix();
      _shadowFrustum.setFromProjectionMatrix(_shadowMatrix);
    } else if (!shadowsEnabled) {
      this._shadowLightPos.set(Infinity, Infinity, Infinity);
      this._shadowTargetPos.set(Infinity, Infinity, Infinity);
    }

    const detailRadius = canopyDetailRadius();
    const lean = state.leanProps === true;
    const maxNearRadius = lean
      ? LEAN_PROP_RADIUS
      : Math.max(TREE_LOD_CHUNK_RADIUS, detailRadius, this._maxNearBandRadius);
    const maxFarRadius = lean
      ? LEAN_PROP_RADIUS
      : Math.max(maxNearRadius, this._maxFarRadius);
    const sigPrefix = `${this._configVersion}|${state._enableObjects ? 1 : 0}|${detailRadius}|${lean ? 'l' : ''}|`;
    const shadowSigPrefix = `${this._configVersion}|${state._enableObjects ? 1 : 0}|${shadowsEnabled ? 1 : 0}|`;
    const tileChunks = new Map();
    const farTileChunks = new Map();
    const shadowChunks = [];
    const shadowChunkSet = new Set();
    let shadowSig = shadowSigPrefix;

    chunks.forEach((chunk) => {
      const instanceData = chunk.userData.instanceData;
      if (!instanceData) return;
      const id = (chunk.userData._instId ??= ++this._nextChunkId);
      const {chunkX, chunkZ} = chunk.userData;
      const tileX = tileAt(chunkX, tileSpan);
      const tileZ = tileAt(chunkZ, tileSpan);
      const tileKey = tileX + ',' + tileZ;
      const farTileX = Math.floor((tileX * tileSpan) / farTileSpan);
      const farTileZ = Math.floor((tileZ * tileSpan) / farTileSpan);
      const farTileKey = farTileX + ',' + farTileZ;
      const chunkDistance = Math.max(
        Math.abs(chunkX - planeChunkX),
        Math.abs(chunkZ - planeChunkZ)
      );
      const nearBand = Math.min(chunkDistance, maxNearRadius + 1);
      const farBand = Math.min(chunkDistance, maxFarRadius + 1);
      const ox = chunkX - planeChunkX + 1;
      const oz = chunkZ - planeChunkZ + 1;
      const ringIndex = chunkDistance <= 1 ? oz * 3 + ox : -1;
      let closeSig = '';
      if (ringIndex >= 0) {
        for (const masks of this._closeMasks.values()) {
          closeSig += '.' + masks[ringIndex];
        }
      }

      let entry = tileChunks.get(tileKey);
      if (!entry) {
        entry = {list: [], sig: sigPrefix, farTileKey};
        tileChunks.set(tileKey, entry);
      }
      entry.list.push({chunk, chunkDistance, ringIndex, id});
      entry.sig += `${id}:${nearBand}${closeSig},`;

      let farEntry = farTileChunks.get(farTileKey);
      if (!farEntry) {
        farEntry = {list: [], sig: sigPrefix, chunkDistance: Infinity};
        farTileChunks.set(farTileKey, farEntry);
      }
      farEntry.list.push({chunk, chunkDistance, id});
      farEntry.sig += `${id}:${farBand},`;
      farEntry.chunkDistance = Math.min(farEntry.chunkDistance, chunkDistance);

      let castsShadows = false;
      if (shadowsEnabled) {
        if (hasShadowCam) {
          const cx = chunkX * CHUNK_SIZE;
          const cz = chunkZ * CHUNK_SIZE;
          const minY = chunk.userData.minY ?? 0;
          const maxY = chunk.userData.maxY ?? 800;
          _chunkShadowBox.min.set(
            cx - SHADOW_CHUNK_HALF,
            minY,
            cz - SHADOW_CHUNK_HALF
          );
          _chunkShadowBox.max.set(
            cx + SHADOW_CHUNK_HALF,
            maxY,
            cz + SHADOW_CHUNK_HALF
          );
          castsShadows = _shadowFrustum.intersectsBox(_chunkShadowBox);
          if (
            castsShadows &&
            trimShadows &&
            !shadowInView(chunk, SHADOW_VIEW_MARGIN)
          ) {
            castsShadows = false;
            this._shadowsUnseen.push(chunk);
          }
        } else {
          castsShadows = chunkDistance <= TREE_SHADOW_CHUNK_RADIUS;
        }
      }
      if (castsShadows) {
        shadowChunks.push(chunk);
        shadowChunkSet.add(chunk);
        shadowSig += `${id},`;
      }
    });

    // Drop any tile whose chunks were all evicted.
    for (const oldTileKey of this._tileSigs.keys()) {
      if (!tileChunks.has(oldTileKey)) {
        this._tileSigs.delete(oldTileKey);
        const closeKey = oldTileKey + '|close';
        for (const typeInfo of this.types.values()) {
          this._removeTileMesh(typeInfo, oldTileKey);
          this._removeTileMesh(typeInfo, closeKey);
          typeInfo.tileSigs.delete(oldTileKey);
          typeInfo.tileSigs.delete(closeKey);
        }
      }
    }
    for (const oldFarKey of this._farTileSigs.keys()) {
      if (!farTileChunks.has(oldFarKey)) {
        this._farTileSigs.delete(oldFarKey);
        const farMeshKey = oldFarKey + '|far';
        for (const typeInfo of this.types.values()) {
          this._removeTileMesh(typeInfo, farMeshKey);
          typeInfo.tileSigs.delete(farMeshKey);
        }
      }
    }

    // In flight, one far tile a frame with the near ones it covers (so props that
    // change over from one to the other are never missing), nearest first, and
    // then the shadows: crossing into another chunk changes nearly every tile,
    // which made one long frame
    const isNew =
      (sigs) =>
      ([key, entry]) =>
        sigs.get(key) !== entry.sig;
    let newTiles = [...tileChunks].filter(isNew(this._tileSigs));
    let newFarTiles = [...farTileChunks].filter(isNew(this._farTileSigs));
    let shadowDirty = shadowSig !== this._shadowSig;
    this._isCatchingUp = false;
    if (!allAtOnce && (newTiles.length || newFarTiles.length)) {
      const waiting = new Set([
        ...newTiles.map(([, entry]) => entry.farTileKey),
        ...newFarTiles.map(([key]) => key),
      ]);
      let next = null;
      for (const key of waiting) {
        const {chunkDistance} = farTileChunks.get(key);
        if (!next || chunkDistance < farTileChunks.get(next).chunkDistance) {
          next = key;
        }
      }
      newTiles = newTiles.filter(([, entry]) => entry.farTileKey === next);
      newFarTiles = newFarTiles.filter(([key]) => key === next);
      this._isCatchingUp = waiting.size > 1 || shadowDirty;
      this._dirty = this._isCatchingUp;
      shadowDirty = false;
    }
    const dirtyTiles = new Set();
    for (const [tileKey, entry] of newTiles) {
      this._tileSigs.set(tileKey, entry.sig);
      dirtyTiles.add(tileKey);
    }
    const dirtyFarTiles = new Set();
    for (const [farKey, farEntry] of newFarTiles) {
      this._farTileSigs.set(farKey, farEntry.sig);
      dirtyFarTiles.add(farKey);
    }
    if (shadowDirty) {
      this._shadowSig = shadowSig;
    }
    if (dirtyTiles.size === 0 && dirtyFarTiles.size === 0 && !shadowDirty) {
      return;
    }

    // 1. Group instance data only for dirty near/far tiles, and track an exact
    // per-(bucketType, meshKey) chunk-ID signature so types whose own subset of
    // chunks did not change skip matrix copying and WebGL buffer uploads.
    const byType = new Map();
    for (const tileKey of dirtyTiles) {
      const {list} = tileChunks.get(tileKey);
      for (const {chunk, chunkDistance, ringIndex, id} of list) {
        const instanceData = chunk.userData.instanceData;
        for (const type in instanceData) {
          const typeInfo = this.types.get(type);
          if (!typeInfo) continue;
          const hasFarModel =
            typeInfo.farGeo !== null && typeInfo.farGeo !== typeInfo.geo;
          const nearRadius = lean
            ? hasFarModel
              ? LEAN_NEAR_RADIUS
              : Math.min(1, typeInfo.nearRadius ?? TREE_LOD_CHUNK_RADIUS)
            : (typeInfo.nearRadius ??
              (typeInfo.screenSized ? detailRadius : TREE_LOD_CHUNK_RADIUS));
          const useFar =
            chunkDistance > nearRadius && typeInfo.farGeo !== typeInfo.geo;
          const data = instanceData[type];
          if (
            useFar ||
            !data.count ||
            chunkDistance > typeInfo.farRadius ||
            (!typeInfo.alwaysVisible &&
              lean &&
              chunkDistance > LEAN_PROP_RADIUS)
          ) {
            if ((data._tileMesh || data._split) && !data._tileIsFar) {
              data._tileMesh = null;
              data._closeMesh = null;
              data._split = null;
              data._tileSlot = 0;
              syncDrawnAt(data);
            }
            continue;
          }
          // The part of the chunk near the plane draws the close-up model
          const mask =
            !lean && typeInfo.nearGeo !== null && ringIndex >= 0
              ? this._closeMasks.get(typeInfo.nearRange)[ringIndex]
              : 0;
          const wholeChunk = mask === 0 || mask === ALL_CELLS;
          if (mask !== data._split?.mask && !(wholeChunk && !data._split)) {
            data._split = wholeChunk
              ? null
              : splitCloseUp(
                  data,
                  mask,
                  chunk.userData.chunkX,
                  chunk.userData.chunkZ
                );
            // (Both halves' signatures changed too, so they're filled below)
            data._closeMesh = null;
            data._tileMesh = null;
          }
          const split = data._split;
          let tiles = byType.get(type);
          if (!tiles) {
            tiles = new Map();
            byType.set(type, tiles);
          }
          for (const closeUp of [false, true]) {
            const count = split
              ? closeUp
                ? split.closeCount
                : split.restCount
              : closeUp === (mask !== 0)
                ? data.count
                : 0;
            if (count === 0) continue;
            const meshKey = closeUp ? tileKey + '|close' : tileKey;
            let tile = tiles.get(meshKey);
            if (!tile) {
              tile = {
                isFar: false,
                geo: closeUp ? typeInfo.nearGeo : typeInfo.geo,
                parts: [],
                count: 0,
                sig: sigPrefix,
              };
              tiles.set(meshKey, tile);
            }
            tile.parts.push({
              data,
              share: null,
              tinted: typeInfo.useColor,
              count,
              closeUp,
            });
            tile.count += count;
            tile.sig += split ? `${id}.${mask},` : `${id},`;
          }
        }
      }
    }

    for (const farKey of dirtyFarTiles) {
      const {list} = farTileChunks.get(farKey);
      const meshKey = farKey + '|far';
      for (const {chunk, chunkDistance, id} of list) {
        const instanceData = chunk.userData.instanceData;
        for (const type in instanceData) {
          const typeInfo = this.types.get(type);
          if (!typeInfo) continue;
          const hasFarModel =
            typeInfo.farGeo !== null && typeInfo.farGeo !== typeInfo.geo;
          const nearRadius = lean
            ? hasFarModel
              ? LEAN_NEAR_RADIUS
              : Math.min(1, typeInfo.nearRadius ?? TREE_LOD_CHUNK_RADIUS)
            : (typeInfo.nearRadius ??
              (typeInfo.screenSized ? detailRadius : TREE_LOD_CHUNK_RADIUS));
          const useFar =
            chunkDistance > nearRadius && typeInfo.farGeo !== typeInfo.geo;
          const data = instanceData[type];
          if (
            !useFar ||
            typeInfo.farGeo === null ||
            !data.count ||
            chunkDistance > typeInfo.farRadius ||
            (!typeInfo.alwaysVisible &&
              lean &&
              chunkDistance > LEAN_PROP_RADIUS)
          ) {
            if (data._tileMesh && data._tileIsFar) {
              data._tileMesh = null;
              data._tileSlot = 0;
              data._tileIsFar = false;
              syncDrawnAt(data);
            }
            continue;
          }
          const share = typeInfo.farShare;
          const bucketType = share ? share.targetType : type;
          const bucketInfo = share ? this.types.get(bucketType) : typeInfo;
          let tiles = byType.get(bucketType);
          if (!tiles) {
            tiles = new Map();
            byType.set(bucketType, tiles);
          }
          let tile = tiles.get(meshKey);
          if (!tile) {
            tile = {
              isFar: true,
              geo: share ? bucketInfo.geo : typeInfo.farGeo,
              parts: [],
              count: 0,
              sig: sigPrefix,
            };
            tiles.set(meshKey, tile);
          }
          tile.parts.push({
            data,
            share,
            tinted: typeInfo.useColor,
            count: data.count,
            closeUp: false,
          });
          tile.count += data.count;
          tile.sig += share ? `${id}.${typeInfo.idx},` : `${id},`;
        }
      }
    }

    const shadowParts = new Map();
    if (shadowDirty) {
      chunks.forEach((chunk) => {
        if (shadowChunkSet.has(chunk)) return;
        const instanceData = chunk.userData.instanceData;
        if (!instanceData) return;
        for (const type in instanceData) {
          const data = instanceData[type];
          if (data._shadowMesh) {
            data._shadowMesh = null;
            data._shadowSlot = 0;
            syncDrawnAt(data);
          }
        }
      });
      for (const chunk of shadowChunks) {
        const id = chunk.userData._instId;
        const instanceData = chunk.userData.instanceData;
        for (const type in instanceData) {
          const typeInfo = this.types.get(type);
          if (!typeInfo?.shadowGeo && !typeInfo?.shadowShare) continue;
          const data = instanceData[type];
          if (!data.count) continue;
          const share = typeInfo.shadowShare;
          const bucketType = share ? share.targetType : type;
          let entry = shadowParts.get(bucketType);
          if (!entry) {
            entry = {parts: [], sig: shadowSigPrefix};
            shadowParts.set(bucketType, entry);
          }
          entry.parts.push({data, share});
          entry.sig += share ? `${id}.${typeInfo.idx},` : `${id},`;
        }
      }
    }

    // 2. Fill dirty tile meshes and shadow meshes whose own chunk signature changed.
    for (const [type, typeInfo] of this.types) {
      if (dirtyTiles.size > 0 || dirtyFarTiles.size > 0) {
        const tiles = byType.get(type);
        for (const baseKey of dirtyTiles) {
          if (!tiles?.has(baseKey)) {
            this._removeTileMesh(typeInfo, baseKey);
            typeInfo.tileSigs.delete(baseKey);
          }
          const closeKey = baseKey + '|close';
          if (!tiles?.has(closeKey)) {
            this._removeTileMesh(typeInfo, closeKey);
            typeInfo.tileSigs.delete(closeKey);
          }
        }
        for (const farBase of dirtyFarTiles) {
          const farMeshKey = farBase + '|far';
          if (!tiles?.has(farMeshKey)) {
            this._removeTileMesh(typeInfo, farMeshKey);
            typeInfo.tileSigs.delete(farMeshKey);
          }
        }
        if (tiles) {
          for (const [meshKey, tile] of tiles) {
            if (typeInfo.tileSigs.get(meshKey) === tile.sig) continue;
            typeInfo.tileSigs.set(meshKey, tile.sig);
            const mesh = this._tileMesh(
              typeInfo,
              meshKey,
              tile.count,
              tile.geo,
              tile.isFar
            );
            const {all} = mesh.userData;
            let n = 0;
            for (const part of tile.parts) {
              const {data, share, tinted} = part;
              if (data._split && part.closeUp) {
                data._closeMesh = mesh;
                data._closeSlot = n;
              } else {
                data._tileMesh = mesh;
                data._tileSlot = n;
              }
              data._tileIsFar = tile.isFar;
              syncDrawnAt(data);
              if (data._split) {
                copySplitInstances(
                  mesh,
                  n,
                  data,
                  part.closeUp,
                  typeInfo.useColor
                );
              } else if (!share) {
                all.matrices.set(
                  data.matrices.subarray(0, data.count * 16),
                  n * 16
                );
                if (typeInfo.useColor) {
                  if (data.colors) {
                    all.colors.set(
                      data.colors.subarray(0, data.count * 3),
                      n * 3
                    );
                  } else {
                    all.colors.fill(1, n * 3, (n + data.count) * 3);
                  }
                }
              } else {
                copyScaledMatrices(
                  all.matrices,
                  n,
                  data.matrices,
                  data.count,
                  share
                );
                const {cr, cg, cb} = share;
                const srcC = data.colors;
                const dstC = all.colors;
                for (let i = 0; i < data.count; i++) {
                  const co = (n + i) * 3;
                  // Types drawn without instance colours (trunks) leave
                  // theirs at 0: those take the species colour alone
                  if (tinted && srcC) {
                    const sco = i * 3;
                    dstC[co] = srcC[sco] * cr;
                    dstC[co + 1] = srcC[sco + 1] * cg;
                    dstC[co + 2] = srcC[sco + 2] * cb;
                  } else {
                    dstC[co] = cr;
                    dstC[co + 1] = cg;
                    dstC[co + 2] = cb;
                  }
                }
              }
              n += part.count;
            }
            all.count = n;
            fitInstanceBounds(mesh);
            showAll(mesh);
            mesh.visible = typeInfo.alwaysVisible || state._enableObjects;
          }
        }
      }

      if (!shadowDirty) continue;
      if (!typeInfo.shadowGeo) continue;
      const sEntry = shadowParts.get(type);
      const nextShadowSig = sEntry ? sEntry.sig : shadowSigPrefix;
      if (typeInfo.shadowSig === nextShadowSig) continue;
      typeInfo.shadowSig = nextShadowSig;
      const parts = sEntry ? sEntry.parts : [];
      let total = 0;
      for (const {data} of parts) total += data.count;
      total = Math.min(total, typeInfo.maxInstances);
      let shadowMesh = typeInfo.shadowMesh;
      if (total === 0) {
        if (shadowMesh) {
          this.shadowGroup.remove(shadowMesh);
          shadowMesh.dispose();
          typeInfo.shadowMesh = null;
        }
        continue;
      }
      const curCap = shadowMesh ? shadowMesh.instanceMatrix.count : 0;
      const shouldGrow = !shadowMesh || curCap < total;
      const shouldShrink =
        Boolean(shadowMesh) && curCap > 16 && total < curCap * 0.33;
      if (shouldGrow || shouldShrink) {
        const capacity = instancedCapacity(total, typeInfo.maxInstances);
        if (!shadowMesh || capacity !== curCap) {
          const next = this._createShadowMesh(
            typeInfo.shadowGeo,
            typeInfo.mat,
            capacity,
            typeInfo.customDepthMaterial
          );
          if (shadowMesh) {
            this.shadowGroup.remove(shadowMesh);
            shadowMesh.dispose();
          }
          this.shadowGroup.add(next);
          typeInfo.shadowMesh = shadowMesh = next;
        }
      }
      let n = 0;
      for (const {data, share} of parts) {
        const numToCopy = Math.min(data.count, typeInfo.maxInstances - n);
        if (numToCopy <= 0) {
          if (data._shadowMesh) {
            data._shadowMesh = null;
            data._shadowSlot = 0;
            syncDrawnAt(data);
          }
          continue;
        }
        data._shadowMesh = shadowMesh;
        data._shadowSlot = n;
        syncDrawnAt(data);
        if (!share) {
          shadowMesh.instanceMatrix.array.set(
            data.matrices.subarray(0, numToCopy * 16),
            n * 16
          );
        } else {
          copyScaledMatrices(
            shadowMesh.instanceMatrix.array,
            n,
            data.matrices,
            numToCopy,
            share
          );
        }
        n += numToCopy;
      }
      shadowMesh.count = n;
      if (n > 0) markInstancesUpdated(shadowMesh, false);
      shadowMesh.visible =
        (typeInfo.alwaysVisible || state._enableObjects) && n > 0;
    }
  }
}

export var globalInstancer = new GlobalInstanceManager();

// Everything drawn with the camera draws only the props in its view
hooks.beforeRender = (viewCamera) => {
  trimToView(viewCamera, globalInstancer.types, renderer.xr.isPresenting);
};

export function setShowLodColors(enabled) {
  globalInstancer.setShowLodColors(enabled);
}

// Stops drawing instance `index` of a chunk's instance data (a prop knocked
// over, breakables.js), now and in later rebuilds: its matrix is zeroed in
// the data and in the meshes already drawing it.
export function hideInstance(data, index) {
  groundShadeFell(
    data.matrices[index * 16 + 12],
    data.matrices[index * 16 + 14]
  );
  data.matrices.fill(0, index * 16, index * 16 + 16);
  const hideSlot = (mesh, slot) => {
    if (!mesh || slot >= mesh.instanceMatrix.count) return;
    if (mesh.userData.all) {
      removeFromTile(mesh, slot);
      return;
    }
    mesh.instanceMatrix.array.fill(0, slot * 16, slot * 16 + 16);
    mesh.instanceMatrix.addUpdateRange(slot * 16, 16);
    mesh.instanceMatrix.needsUpdate = true;
  };
  const drawnAt = data.drawnAt || [];
  for (let i = 0; i < drawnAt.length; i += 2) {
    hideSlot(drawnAt[i], drawnAt[i + 1] + index);
  }
  if (data._split) {
    const slot = data._split.slots[index];
    if (inCloseHalf(data, index)) {
      hideSlot(data._closeMesh, data._closeSlot + slot);
    } else hideSlot(data._tileMesh, data._tileSlot + slot);
  }
}

// An instanced mesh drawing `type`'s model and material (as registered
// above) anywhere in the world, casting shadows, for props knocked over
export function createDebrisMesh(geo, mat, capacity, useColor) {
  const mesh = createTreeInstancedMesh(geo, mat, capacity, useColor);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// How big the campfires' logs and flame are drawn (their model is sized for
// an older, bigger look)
const CAMPFIRE_SCALE = 0.6;
// Models of props built per chunk that can be knocked over (piers, bridge
// supports, campfires and tents): type -> {geo, mat}, for breakables.js. A
// chunk lists them in userData.meshProps: [{kind, parts: [{type, mesh,
// index}]}], each part an instance of one of the chunk's instanced meshes.
export const debrisTypes = new Map();
// Sailboat scratch: a moored boat's sail matrix, and a zero matrix that
// draws nothing (a boat shown by the other reflection mesh)
const _furledSail = new THREE.Matrix4();
const _NO_BOAT = new THREE.Matrix4().makeScale(0, 0, 0);
const debrisType = (type, geo, mat) => debrisTypes.set(type, {geo, mat});
debrisType('pierDeck', pierDeckGeo, pierDeckMat);
debrisType('pierDeckL', pierDeckLGeo, pierDeckMat);
debrisType('fireLog', fireLogGeo, fireLogMat);
debrisType('fireCore', fireCoreGeo, fireMat);
debrisType('fireSmoke', smokeGeo, smokeMat);
debrisType('fireGlow', streetlightDecalGeo, fireGlowMat);
tentGeos.forEach((geo, i) => debrisType('tent' + i, geo, tentMat));
debrisType('bridgePierShaft', bridgePierShaftGeo, bridgePilingMat);
debrisType('bridgePierFooting', bridgePierFootingGeo, bridgePilingMat);
debrisType('streetlightPole', streetlightPoleGeo, streetlightPoleMat);
debrisType('streetlightArm', streetlightArmGeo, streetlightPoleMat);
debrisType('streetlightBulb', streetlightBulbGeo, streetlightBulbMat);
debrisType('streetlightDecal', streetlightDecalGeo, streetlightDecalMat);
// A crystal cluster shattering: its spires flying apart, and the glowing
// shards they burst into, each in its cluster's colour
crystalSpireGeos.forEach((geo, i) =>
  debrisTypes.set('crystalSpire' + i, {geo, mat: crystalMat, useColor: true})
);
debrisTypes.set('crystalShard', {
  geo: crystalShardGeo,
  mat: crystalShardMat,
  useColor: true,
});
// Boats sinking
boatHullPalette.forEach((mat, i) =>
  debrisType('boatHull' + i, boatHullGeo, mat)
);
debrisType('boatRim', boatRimGeo, boatRimMat);
debrisType('boatDeck', boatDeckGeo, boatDeckMat);
debrisType('boatMast', boatMastGeo, woodMat);
debrisType('boatBoom', boatBoomGeo, woodMat);
debrisType('boatSail', boatSailGeo, boatSailMat);
// Split debris for hero towers (waterTower, windpump, fireLookout) and snowmen:
// created only when hit so idle draw calls stay zero
for (const [type, geo] of Object.entries(buildLandmarkDebrisGeos())) {
  debrisType(type, geo, buildingMat);
}
for (const [type, geo] of Object.entries(buildSnowmanDebrisGeos())) {
  debrisType(type, geo, snowmanMat);
}

// A rock arch as a breakable prop: it comes down in its blocks, but only
// when you hit one of them, not when you fly through the gap. pos: the
// arch's spot in its chunk, already offset into the world by its meshes.
function rockArchProp(pos, meshes, blocks, grass = true) {
  const {x, y, z} = meshes[0].position;
  const c = Math.cos(pos.rotY);
  const s = Math.sin(pos.rotY);
  // In the world: [x, y, z, size, colour]
  const world = blocks
    .filter((b) => grass || !b[4])
    .map(([bx, by, bz, size, isGrass]) => [
      x + bx * c + bz * s,
      y + by,
      z - bx * s + bz * c,
      size,
      (isGrass ? rockArchGrassMat : rockMat).color?.toArray() ?? [
        0.5, 0.5, 0.5,
      ],
    ]);
  return {
    kind: BREAKABLE.HOUSE,
    parts: meshes.map((object) => ({type: 'obj', object, role: 'hide'})),
    rubble: 0,
    blocks: world,
    // Within half a block (and the vehicle's radius r) of one of them
    hit: (p, r) =>
      world.some(([bx, by, bz, size]) => {
        const reach = size * 0.5 + r;
        const dx = p.x - bx;
        const dy = p.y - by;
        const dz = p.z - bz;
        return dx * dx + dy * dy + dz * dz < reach * reach;
      }),
  };
}

// Where loaded waterfalls land (world units), by chunk group, and the top of
// the volcano's lava once built: for their particles (particles.js)
export const waterfallFeet = new Map();
export const volcanoCrater = {y: null};

// The glow up the volcano's crater walls. One light for the game's life,
// lit while the volcano's chunk is loaded: adding and removing a light
// changes the light count every lit shader is compiled for, so loading or
// dropping that chunk made all of them recompile at once (a big hitch,
// including right after START near the volcano). Physical units (candela):
// the legacy-tuned 30.0 converted to keep the glow at ~200 m (decay 1)
const VOLCANO_GLOW = 5600;
const volcanoGlow = new THREE.SpotLight(0xff4500, 0, 3000, Math.PI / 6, 0.5, 1);
scene.add(volcanoGlow);
scene.add(volcanoGlow.target);

// The steam train's headlight is this same light: the railway keeps over
// 5 km from the volcano, so nobody is ever near both, and a light of its own
// would make every lit shader longer. While it's lent, the volcano's place waits here
let volcanoAt = null; // {x, y, z} while the volcano's chunk is loaded
let volcanoGlowLent = false;
function placeVolcanoGlow() {
  if (volcanoGlowLent) return;
  volcanoGlow.color.set(0xff4500);
  volcanoGlow.distance = 3000;
  volcanoGlow.angle = Math.PI / 6;
  volcanoGlow.penumbra = 0.5;
  volcanoGlow.decay = 1;
  volcanoGlow.intensity = volcanoAt ? VOLCANO_GLOW : 0;
  if (!volcanoAt) return;
  volcanoGlow.position.copy(volcanoAt);
  volcanoGlow.target.position.set(volcanoAt.x, 2000, volcanoAt.z);
}
/** The volcano's light, to be set up and moved as the borrower likes. */
export function borrowVolcanoGlow() {
  volcanoGlowLent = true;
  return volcanoGlow;
}
/** Gives it back to the volcano. */
export function returnVolcanoGlow() {
  volcanoGlowLent = false;
  placeVolcanoGlow();
}

// Register Tree types
globalInstancer.registerType('pineTrunk', treeTrunkGeo, treeTrunkMat);
globalInstancer.registerType(
  'pineLeaves',
  treeLeavesGeo,
  treeLeavesBaseMat,
  30000,
  true
);
globalInstancer.registerType('decidTrunk', deciduousGeos.trunk, treeTrunkMat);
globalInstancer.registerType(
  'decidLeaves',
  deciduousGeos.leaves,
  treeLeavesBaseMat,
  30000,
  true
);
globalInstancer.registerType(
  'tallDecidTrunk',
  tallDeciduousGeos.trunk,
  treeTrunkMat
);
globalInstancer.registerType(
  'tallDecidLeaves',
  tallDeciduousGeos.leaves,
  treeLeavesBaseMat,
  30000,
  true
);
globalInstancer.registerType('palmTrunk', palmGeos.trunk, treeTrunkMat);
globalInstancer.registerType(
  'palmLeaves',
  palmGeos.leaves,
  treeLeavesBaseMat,
  30000,
  true
);
const POLYFORK_TREES = [
  ['japaneseMaple', japaneseMapleGeos],
  ['cherryBlossom', cherryBlossomGeos],
  ['sculptedPine', sculptedPineGeos],
  ['birch', birchGeos],
  ['broadleafOak', broadleafOakGeos],
  ['oak', oakGeos],
  ['magnolia', magnoliaGeos],
  ['appleTree', appleTreeGeos],
  ['orchardApple', orchardAppleGeos],
  ['plumTree', plumTreeGeos],
  ['fruitTree', fruitTreeGeos],
  ['snowSpruce', snowSpruceGeos],
  ['mountainRowan', mountainRowanGeos],
];
for (const [prefix, geos] of POLYFORK_TREES) {
  globalInstancer.registerType(prefix + 'Trunk', geos.trunk, treeTrunkMat);
  globalInstancer.registerType(
    prefix + 'Leaves',
    geos.leaves,
    treeLeavesBaseMat,
    30000,
    true
  );
}
// Close to the plane, the full Polyfork models behind the low-poly trees
for (const [prefix, geos] of [...POLYFORK_TREES, ['palm', palmGeos]]) {
  if (!geos.fullLeaves) continue;
  globalInstancer.setNearGeometry(prefix + 'Trunk', geos.fullTrunk);
  globalInstancer.setNearGeometry(prefix + 'Leaves', geos.fullLeaves);
}
globalInstancer.registerType(
  'mushroomStalk',
  mushroomGeos.trunk,
  mushroomStalkMat
);
globalInstancer.registerType(
  'mushroomCap',
  mushroomGeos.leaves,
  mushroomCapMat,
  30000,
  true
);
globalInstancer.registerType(
  'crystal',
  crystalClusterGeo,
  crystalMat,
  30000,
  true
);
globalInstancer.registerType('deadTrunk', deadTreeGeo, deadTreeMat);
globalInstancer.registerType(
  'deadCottonwoodTrunk',
  deadCottonwoodGeo,
  treeTrunkMat
);
globalInstancer.registerType(
  'twistedDeadOakTrunk',
  twistedDeadOakGeo,
  treeTrunkMat
);
globalInstancer.registerType('rock', rockGeo, rockMat);
globalInstancer.registerType('snowRock', rockGeo, snowRockMat);
globalInstancer.registerType('desertRock', rockGeo, desertRockMat);
globalInstancer.registerType('granite', graniteGeo, graniteMat);
globalInstancer.registerType('cactus', cactusGeo, cactusMat);
globalInstancer.setNearGeometry('cactus', cactusNearGeo);
globalInstancer.registerType('hayBale', hayBaleGeo, hayBaleMat);
globalInstancer.registerType('fallenLog', fallenLogGeo, fallenLogMat);
globalInstancer.registerType(
  'stump',
  stumpGeo,
  buildingMat,
  30000,
  false,
  false
);
globalInstancer.registerType('seal', sealGeo, sealMat);
globalInstancer.registerType(
  'buoy',
  buoyGeos.body,
  houseTintMat,
  30000,
  true,
  false
);
globalInstancer.registerType(
  'buoyTop',
  buoyGeos.top,
  buoyTopMat,
  30000,
  false,
  false
);
// Rock breakwaters off harbours (terrain-gen.js findBreakwater): rare, a
// few dozen rubble stretches each
// (no shadow: in clear shallows it falls on the sea floor well off the
// rocks and makes the mound look as if it floats)
breakwaterRockGeos.forEach((geo, i) =>
  globalInstancer.registerType(
    'breakwaterRock' + i,
    geo,
    boatMat,
    4000,
    false,
    false
  )
);
globalInstancer.registerType(
  'breakwaterHead',
  breakwaterHeadGeo,
  boatMat,
  1000,
  false,
  false
);
globalInstancer.registerType(
  'breakwaterBeacon',
  breakwaterBeaconGeos.body,
  houseTintMat,
  1000,
  true,
  false
);
globalInstancer.registerType(
  'breakwaterSurf',
  breakwaterBeaconGeos.surf,
  breakwaterSurfMat,
  1000,
  true,
  false
);
globalInstancer.registerType(
  'breakwaterFoam',
  breakwaterSurfGeo,
  breakwaterSurfMat,
  4000,
  true,
  false
);
// Surf draws after the see-through water
globalInstancer.types.get('breakwaterSurf').renderOrder = 1;
globalInstancer.types.get('breakwaterFoam').renderOrder = 1;
// Marina docks (terrain-gen.js findMarina): a few dozen boxes where there
// is one, flat at the waterline: no shadow (it would fall on the sea floor
// off the dock in clear shallows) and nothing far off
globalInstancer.registerType(
  'marinaDock',
  marinaDockGeo,
  boatMat,
  600,
  false,
  false
);
globalInstancer.setFarGeometry('marinaDock', null);
// Wooden jump ramps for the buggy (terrain-gen.js findJumpRamp): at most
// one a chunk
globalInstancer.registerType('jumpRamp', jumpRampGeo, boatMat, 200, false);
globalInstancer.registerType(
  'breakwaterLamp',
  breakwaterBeaconGeos.lamp,
  buoyTopMat,
  1000,
  false,
  false
);
globalInstancer.registerType(
  'sheepWool',
  sheepGeos.wool,
  houseTintMat,
  30000,
  true,
  false
);
globalInstancer.registerType(
  'sheepDark',
  sheepGeos.dark,
  sheepDarkMat,
  30000,
  false,
  false
);
// Goats and deer, like the sheep: coat tinted per animal, dark parts
for (const [kind, geos] of [
  ['goat', goatGeos],
  ['deer', deerGeos],
]) {
  globalInstancer.registerType(
    kind + 'Coat',
    geos.coat,
    houseTintMat,
    4000,
    true,
    false
  );
  globalInstancer.registerType(
    kind + 'Dark',
    geos.dark,
    sheepDarkMat,
    4000,
    false,
    false
  );
}
globalInstancer.registerType(
  'iceHutBody',
  iceHutGeos.body,
  houseVertexTintMat,
  30000,
  true
);
globalInstancer.registerType('iceHutRoof', iceHutGeos.roof, iceHutRoofMat);
globalInstancer.registerType(
  'iceHutTrim',
  iceHutGeos.trim,
  iceHutRoofMat,
  30000,
  false,
  false
);
globalInstancer.setFarGeometry('iceHutBody', iceHutGeos.farBody);
globalInstancer.setFarGeometry('iceHutTrim', null);
globalInstancer.registerType('joshuaTrunk', joshuaGeos.trunk, joshuaTrunkMat);
globalInstancer.registerType(
  'joshuaLeaves',
  joshuaGeos.leaves,
  treeLeavesBaseMat,
  30000,
  true
);
globalInstancer.setNearGeometry('joshuaTrunk', joshuaGeos.fullTrunk);
globalInstancer.setNearGeometry('joshuaLeaves', joshuaGeos.fullLeaves);
globalInstancer.registerType('snowman', snowmanGeo, snowmanMat);
globalInstancer.registerType('iceberg', icebergMainGeo, icebergMat);
globalInstancer.registerType('iceFloe', iceFloeMainGeo, icebergMat);
globalInstancer.registerType('penguin', penguinGeo, penguinMat);
globalInstancer.registerType(
  'lilypad',
  lilyPadGeo,
  lilyPadMat,
  30000,
  false,
  false
);
globalInstancer.registerType('bush', bushGeo, bushBaseMat, 30000, true);

// Houses: walls and roofs in one white vertex-colored material tinted per
// house, so a village costs the same few draw calls as one house. Doors and
// windows are too thin to cast a visible shadow.
globalInstancer.registerType(
  'houseBody',
  houseBodyGeo,
  houseVertexTintMat,
  30000,
  true
);
globalInstancer.registerType(
  'houseAdobeBody',
  houseAdobeBodyGeo,
  houseVertexTintMat,
  30000,
  true
);
globalInstancer.registerType(
  'houseRoof',
  houseRoofGeo,
  houseVertexTintMat,
  30000,
  true
);
globalInstancer.registerType(
  'houseChimney',
  fitToBounds(new THREE.BoxGeometry(2, 2, 2), houseChimneyGeo),
  houseChimneyMat
);
globalInstancer.setNearGeometry('houseChimney', houseChimneyGeo);
globalInstancer.registerType(
  'twoStoryBody',
  twoStoryBodyGeo,
  houseVertexTintMat,
  30000,
  true
);
globalInstancer.registerType(
  'twoStoryAdobeBody',
  twoStoryAdobeBodyGeo,
  houseVertexTintMat,
  30000,
  true
);
globalInstancer.registerType(
  'twoStoryRoof',
  twoStoryRoofGeo,
  houseVertexTintMat,
  30000,
  true
);
globalInstancer.registerType(
  'twoStoryChimney',
  fitToBounds(new THREE.BoxGeometry(2, 2, 2), twoStoryChimneyGeo),
  houseChimneyMat
);
globalInstancer.setNearGeometry('twoStoryChimney', twoStoryChimneyGeo);
{
  const midDoorGeo = fillVertexColor(
    new THREE.PlaneGeometry(1.5, 3.8).translate(0, 0.05, 0.08),
    ...geometryAverageColor(houseDoorGeo)
  );
  globalInstancer.registerType(
    'houseDoor',
    midDoorGeo,
    houseDoorMat,
    30000,
    false,
    false
  );
  globalInstancer.setNearGeometry('houseDoor', houseDoorGeo);
}
globalInstancer.registerType(
  'houseWindow',
  farHouseWindowGeo,
  houseWindowMat,
  30000,
  true,
  false
);
globalInstancer.setNearGeometry('houseWindow', houseWindowGeo);

for (const [shadowType, unitGeo] of [
  ['shadowBox', new THREE.BoxGeometry(2, 2, 2)],
  ['shadowCylinder', new THREE.CylinderGeometry(1, 1, 2, 8, 1, true)],
  ['shadowCone', new THREE.ConeGeometry(1, 2, 8, 1, false)],
  ['shadowGableX', gableUnitGeo(0)],
  ['shadowGableZ', gableUnitGeo(2)],
  ['shadowCanopy', new THREE.IcosahedronGeometry(1, 0)],
  [
    'shadowTrunk',
    new THREE.CylinderGeometry(0.9, 1.4, 1, 6, 1, true).translate(0, 0.5, 0),
  ],
]) {
  globalInstancer.registerType(shadowType, unitGeo, houseTintMat, 100000);
  globalInstancer.setFarGeometry(shadowType, null);
}
for (const [farType, unitGeo] of [
  ['farBox', new THREE.BoxGeometry(2, 2, 2)],
  ['farCylinder', new THREE.CylinderGeometry(1, 1, 2, 8, 1, true)],
  ['farCone', new THREE.ConeGeometry(1, 2, 8, 1, false)],
  ['farGableX', gableUnitGeo(0)],
  ['farGableZ', gableUnitGeo(2)],
]) {
  globalInstancer.registerType(
    farType,
    unitGeo,
    houseTintMat,
    30000,
    true,
    false
  );
}
const FAR_PROXY_BUCKET = {
  shadowBox: 'farBox',
  shadowCylinder: 'farCylinder',
  shadowCone: 'farCone',
  shadowGableX: 'farGableX',
  shadowGableZ: 'farGableZ',
};
// For mid-sized one-offs of a few thousand triangles: the shared shape from
// the canopies' detail radius out to TREE_LOD_CHUNK_RADIUS, then nothing
const MID_PROXY = {screenSized: true, farRadius: TREE_LOD_CHUNK_RADIUS};
function shareFarProxy(type, geo, proxy, opts = {}) {
  const sh = proxy._shadowShare;
  const [cr, cg, cb] = opts.color ?? geometryAverageColor(geo);
  globalInstancer.setFarGeometry(type, proxy, {
    ...opts,
    farShare: {
      targetType: FAR_PROXY_BUCKET[sh.targetType],
      sx: sh.sx,
      sy: sh.sy,
      sz: sh.sz,
      tx: sh.tx,
      ty: sh.ty,
      tz: sh.tz,
      cr,
      cg,
      cb,
    },
  });
}
for (const [type, geo] of [
  ['houseBody', houseBodyGeo],
  ['houseAdobeBody', houseAdobeBodyGeo],
  ['houseChimney', houseChimneyGeo],
  ['twoStoryBody', twoStoryBodyGeo],
  ['twoStoryAdobeBody', twoStoryAdobeBodyGeo],
  ['twoStoryChimney', twoStoryChimneyGeo],
  ['iceHutBody', iceHutGeos.body],
]) {
  globalInstancer.setShadowGeometry(type, shadowBox(geo));
}
for (const [type, geo] of [
  ['houseRoof', houseRoofGeo],
  ['twoStoryRoof', twoStoryRoofGeo],
  ['iceHutRoof', iceHutGeos.roof],
]) {
  globalInstancer.setShadowGeometry(type, shadowGable(geo));
}
shareFarProxy('iceHutRoof', iceHutGeos.roof, shadowGable(iceHutGeos.roof));

const TOWER_FAR_CHUNK_RADIUS = 2;

// Straw huts, barns, monasteries, castle ruins and windmills, one
// material each (collectStructures in terrain-gen.js). Past the
// detail radius the farm buildings, huts and chapels draw as the same
// simple shapes they cast shadows with, batched into shared far proxy meshes:
// a barn is a few pixels there. Castle ruins and windmills switch to custom
// skyline models past TOWER_FAR_CHUNK_RADIUS.
const TOWER_FAR_TYPES = new Set(['castleRuins', 'windmillBase']);
for (const [type, geo, mat, round] of [
  ['strawHutBody', strawHutBodyGeo, strawHutMat, true],
  ['strawHutRoof', strawHutRoofGeo, strawHutMat, true],
  ['barnBody', barnBodyGeo, barnMat, false],
  ['barnRoof', barnRoofGeo, barnMat, false],
  ['timberBarnBody', timberBarnBodyGeo, barnMat, false],
  ['timberBarnRoof', timberBarnRoofGeo, barnMat, false],
  ['hayBarnBody', hayBarnBodyGeo, barnMat, false],
  ['hayBarnRoof', hayBarnRoofGeo, barnMat, false],
  ['barnSiloBody', barnSiloBodyGeo, barnSiloMat, true],
  ['barnSiloRoof', barnSiloRoofGeo, barnSiloRoofMat, true],
  ['monasteryBody', monasteryBodyGeo, monasteryBodyMat, false],
  ['monasteryRoof', monasteryRoofGeo, monasteryRoofMat, false],
  ['castleRuins', castleRuinsGeo, castleRuinsMat, false],
  ['windmillBase', windmillBaseGeo, windmillBaseMat, true],
  ['windmillBlades', windmillBladesGeo, windmillBladesMat, null],
]) {
  globalInstancer.registerType(type, geo, mat);
  if (round !== null) {
    const proxy = round
      ? type.endsWith('Roof')
        ? shadowCone(geo)
        : shadowCylinder(geo)
      : type.endsWith('Roof')
        ? shadowGable(geo)
        : shadowBox(geo);
    globalInstancer.setShadowGeometry(type, proxy);
    if (TOWER_FAR_TYPES.has(type)) {
      globalInstancer.setFarGeometry(type, towerFarGeo(type, geo), {
        nearRadius: TOWER_FAR_CHUNK_RADIUS,
      });
    } else {
      shareFarProxy(type, geo, proxy, {screenSized: true});
    }
  }
}
// Small boats (boat-models.js, placed by smallBoatAt in terrain-gen.js) and
// tractors (farm-models.js, tractorSpot): one model each, up to 3,000
// triangles, so a box past the detail radius and not drawn far away
for (const [type, geo] of Object.entries({
  ...buildSmallBoatGeos(),
  ...buildTractorGeos(),
})) {
  const box = shadowBox(geo);
  globalInstancer.registerType(type, geo, boatMat, 2000);
  shareFarProxy(type, geo, box, MID_PROXY);
  globalInstancer.setShadowGeometry(type, box);
}
// Irish dry-stone pasture & hillside walls (farm-models.js, #184): cobble
// courses & cock-and-hen capstones (~640 triangles a 12-unit bay) only within
// WALL_CLOSE_UP_RANGE, the 10-triangle battered prism everywhere else, so
// meandering famine walls wind into the distance, past the detail radius
// without the prism's ends (6 triangles). With the cobbles out to 2 chunks,
// wall country drew 300k more triangles on a phone.
const stoneWallGeos = buildStoneWallGeos();
// The prism's first 6 triangles: its top and two faces (pushBatteredCore)
const withoutEnds = (geo) => {
  const open = geo.clone();
  open.setDrawRange(0, 18);
  return open;
};
for (const [type, near, far, cap] of [
  ['stoneWall', stoneWallGeos.stoneWall, stoneWallGeos.stoneWallFar, 40000],
  [
    'stoneWallRuined',
    stoneWallGeos.stoneWallRuined,
    stoneWallGeos.stoneWallRuinedFar,
    12000,
  ],
  [
    'stoneWallSnow',
    stoneWallGeos.stoneWallSnow,
    stoneWallGeos.stoneWallSnowFar,
    25000,
  ],
  [
    'stoneWallSnowRuined',
    stoneWallGeos.stoneWallSnowRuined,
    stoneWallGeos.stoneWallSnowRuinedFar,
    10000,
  ],
]) {
  globalInstancer.registerType(type, far, buildingMat, cap);
  globalInstancer.setNearGeometry(type, near, WALL_CLOSE_UP_RANGE);
  globalInstancer.setFarGeometry(type, withoutEnds(far), {screenSized: true});
  globalInstancer.setShadowGeometry(type, far);
}
// Landmarks (building-models.js, LANDMARK_RULES in terrain-gen.js): a few
// thousand triangles each but only a handful about, so the towers stay in
// sight far off, over the woods and villages
for (const [type, geo] of Object.entries(buildLandmarkGeos(LANDMARK_TOWERS))) {
  globalInstancer.registerType(type, geo, buildingMat, 200);
  // Dinosaur skulls are rare enough to cast with their own shape
  if (!type.startsWith('dinoSkull')) {
    globalInstancer.setShadowGeometry(
      type,
      type === 'fireLookout' ? shadowBox(geo) : shadowCylinder(geo)
    );
    globalInstancer.setFarGeometry(type, towerFarGeo(type, geo), {
      nearRadius: TOWER_FAR_CHUNK_RADIUS,
    });
  }
}
// The Christmas village (xmas-models.js, laid out by xmas-village-logic.js),
// built only in the season: one of most things, so not drawn far off but
// for the big tree and the gingerbread house. The lights cast no shadow.
if (ChillFlightLogic.XMAS) {
  for (const [type, geo] of Object.entries(buildXmasGeos())) {
    const glow = type.endsWith('Glow');
    globalInstancer.registerType(
      type,
      geo,
      glow ? xmasGlowMat : buildingMat,
      2000,
      false,
      !glow
    );
    // The rest are a few metres across and up to ~730 triangles each (a
    // roofline light run), on most northern village houses in December:
    // drawn only in the plane's chunk and the ring around it, like the swamp's
    // small props (a 4 m light run is a pixel or two past 1.5 km on a phone)
    if (!XMAS_FAR_TYPES.includes(type)) {
      globalInstancer.setFarGeometry(type, null, {farRadius: 1});
    }
    if (!glow) {
      globalInstancer.setShadowGeometry(
        type,
        /Fir|LampPost|Santa/.test(type) ? shadowCylinder(geo) : shadowBox(geo)
      );
    }
  }
}
// The campers' trailers: one part each, a box past the detail radius and too
// small to see far off
for (const [type, geo] of Object.entries(buildLandmarkGeos(LANDMARK_SMALL))) {
  const box = shadowBox(geo);
  globalInstancer.registerType(type, geo, buildingMat, 200);
  shareFarProxy(type, geo, box, MID_PROXY);
  globalInstancer.setShadowGeometry(type, box);
}
// The landmark houses (beach huts, shacks, ranger stations and
// lean-tos): a shared colored box or gable past the detail radius (the
// ~4.5-unit garden sheds past the camera's own chunk), not drawn far off
for (const [type, geo] of Object.entries(buildLandmarkGeos(LANDMARK_HOUSES))) {
  globalInstancer.registerType(type, geo, buildingMat, 400);
  const proxy = type.startsWith('mushroomCottage')
    ? shadowCylinder(geo)
    : type.endsWith('Roof')
      ? shadowGable(geo)
      : shadowBox(geo);
  globalInstancer.setShadowGeometry(type, proxy);
  if (type.startsWith('gardenShed')) {
    shareFarProxy(type, geo, proxy, {
      nearRadius: 0,
      farRadius: TREE_LOD_CHUNK_RADIUS,
    });
  } else shareFarProxy(type, geo, proxy, MID_PROXY);
}
// The sails turn in their shader, shadows too
globalInstancer.setShadowDepthMaterial(
  'windmillBlades',
  windmillBladesDepthMat
);

// Distant versions (beyond TREE_LOD_CHUNK_RADIUS). The costliest models get a
// simple shape fitted to their bounds (same material and instance colors);
// props too small to see that far away aren't drawn. All tree species share a
// single far canopy mesh and a single far trunk mesh per tile.
breakwaterRockGeos.forEach((geo, i) =>
  globalInstancer.setFarGeometry('breakwaterRock' + i, farCanopy(geo), {
    nearRadius: TOWER_FAR_CHUNK_RADIUS,
  })
);
// The nearer trees' leaves shade each other, which the simple shapes don't, so
// those are darker by as much, or trees darken in a step as you come closer
// (measured in screenshots; anime lightens leaves by how dark they are)
const gray = (share) => [share, share, share];
const FAR_LEAVES = gray(ART_PAINTED ? 0.87 : 1);
const FAR_PINE = gray(ART_PAINTED ? 0.5 : 1);
const sharedFarCanopyGeo = fillVertexColor(
  new THREE.IcosahedronGeometry(6, 0).translate(0, 12, 0),
  ...FAR_LEAVES
);
// Three-sided: a trunk is 2 pixels wide on a phone where these start
const sharedFarTrunkGeo = new THREE.CylinderGeometry(
  1,
  1.55,
  1,
  3,
  1,
  true
).translate(0, 0.5, 0);
globalInstancer.registerType(
  'farTreeLeaves',
  sharedFarCanopyGeo,
  treeLeavesBaseMat,
  30000,
  true,
  false
);
globalInstancer.registerType(
  'farTreeTrunk',
  sharedFarTrunkGeo,
  houseTintMat,
  30000,
  true,
  false
);
const shareFarCanopy = (type, geo) => {
  const farGeo = farCanopy(geo);
  const box = geo.boundingBox;
  const center = box.getCenter(new THREE.Vector3());
  const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const [cr, cg, cb] = geometryAverageColor(geo);
  const sx = half.x / 6;
  const sy = half.y / 6;
  const sz = half.z / 6;
  globalInstancer.setFarGeometry(type, farGeo, {
    screenSized: true,
    farShare: {
      targetType: 'farTreeLeaves',
      sx,
      sy,
      sz,
      tx: center.x,
      ty: center.y - 12 * sy,
      tz: center.z,
      cr,
      cg,
      cb,
    },
  });
  return farGeo;
};
// `mat`: the trunk's material, for its colour when the model has no vertex
// colours of its own (Joshua trees, mushroom stalks)
const SMALL_PROP_FAR_RADIUS = 4;
// (Trunks are under half a pixel wide past this)
const TRUNK_FAR_RADIUS = 3;
const shareFarTrunk = (type, geo, mat = null) => {
  const farGeo = farTrunk(geo);
  const h = geo.boundingBox.max.y * 0.75;
  const [cr, cg, cb] =
    mat?.color && !geo.attributes.color
      ? [mat.color.r, mat.color.g, mat.color.b]
      : geometryAverageColor(geo);
  globalInstancer.setFarGeometry(type, farGeo, {
    screenSized: true,
    farRadius: TRUNK_FAR_RADIUS,
    farShare: {
      targetType: 'farTreeTrunk',
      sx: 1,
      sy: h,
      sz: 1,
      tx: 0,
      ty: 0,
      tz: 0,
      cr,
      cg,
      cb,
    },
  });
  globalInstancer.setShadowGeometry(type, farGeo);
  return farGeo;
};
const screenSized = {screenSized: true};
// Pines: the most numerous trees (thousands near the plane), and until now
// drawn whole at every distance. Past the canopy detail radius a six-sided
// cone (6 triangles, was 64) on the shared far trunk; their shadows are the
// cone too
{
  const pineFar = fitToBounds(
    new THREE.ConeGeometry(1, 2, 6, 1, true),
    treeLeavesGeo
  );
  fillVertexColor(pineFar, ...FAR_PINE);
  globalInstancer.setFarGeometry('pineLeaves', pineFar, screenSized);
  globalInstancer.setShadowGeometry('pineLeaves', pineFar);
  shareFarTrunk('pineTrunk', treeTrunkGeo, treeTrunkMat);
}
shareFarCanopy('decidLeaves', deciduousGeos.leaves);
shareFarTrunk('decidTrunk', deciduousGeos.trunk);
shareFarCanopy('tallDecidLeaves', tallDeciduousGeos.leaves);
shareFarTrunk('tallDecidTrunk', tallDeciduousGeos.trunk);
shareFarCanopy('palmLeaves', palmGeos.leaves);
{
  const palmFarTrunk = fitToBounds(
    new THREE.CylinderGeometry(0.6, 1, 2, 6, 1, true),
    palmGeos.trunk
  );
  const box = palmGeos.trunk.boundingBox;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const [cr, cg, cb] = geometryAverageColor(palmGeos.trunk);
  const trunkShare = {
    sx: (size.x * 0.5) / 1.4,
    sy: size.y,
    sz: (size.z * 0.5) / 1.4,
    tx: center.x,
    ty: box.min.y,
    tz: center.z,
  };
  palmFarTrunk._shadowShare = {
    targetType: 'shadowTrunk',
    ...trunkShare,
  };
  globalInstancer.setFarGeometry('palmTrunk', palmFarTrunk, {
    screenSized: true,
    farRadius: TRUNK_FAR_RADIUS,
    farShare: {
      targetType: 'farTreeTrunk',
      ...trunkShare,
      cr,
      cg,
      cb,
    },
  });
}
for (const [prefix, geos] of POLYFORK_TREES) {
  shareFarTrunk(prefix + 'Trunk', geos.trunk);
  shareFarCanopy(prefix + 'Leaves', geos.leaves);
}
for (const [deadType, deadGeo, deadMat] of [
  ['deadTrunk', deadTreeGeo, deadTreeMat],
  ['deadCottonwoodTrunk', deadCottonwoodGeo, null],
  ['twistedDeadOakTrunk', twistedDeadOakGeo, null],
]) {
  const farDead = shareFarTrunk(deadType, deadGeo, deadMat);
  globalInstancer.setShadowGeometry(deadType, farDead);
}
// Far cacti: a slim 12-triangle tapered post matching the saguaro column
globalInstancer.setFarGeometry('cactus', cactusFarGeo, screenSized);
// Bushes (480 triangles each) are a fitted shape past the detail radius, and
// not drawn at all past TREE_LOD_CHUNK_RADIUS
globalInstancer.setFarGeometry('bush', farCanopy(bushGeo), {
  screenSized: true,
  farRadius: TREE_LOD_CHUNK_RADIUS,
});
globalInstancer.setFarGeometry('lilypad', lilyPadGeo, {
  farRadius: SMALL_PROP_FAR_RADIUS,
});
for (const [type, mat] of [
  ['rock', rockMat],
  ['snowRock', snowRockMat],
  ['desertRock', desertRockMat],
]) {
  const box = shadowBox(rockGeo);
  // (?theme=normal materials have no color)
  shareFarProxy(type, rockGeo, box, {
    screenSized: true,
    farRadius: SMALL_PROP_FAR_RADIUS,
    color: mat.color?.toArray(),
  });
  globalInstancer.setShadowGeometry(type, box);
}
// Granite boulders are big enough to see from further off: a 20-triangle
// lump past the detail radius (and for shadows)
globalInstancer.setFarGeometry('granite', graniteFarGeo, {farRadius: 6});
globalInstancer.setShadowGeometry('granite', graniteFarGeo);
globalInstancer.setFarGeometry('snowman', null);
globalInstancer.setFarGeometry('hayBale', null);
globalInstancer.setFarGeometry('fallenLog', null);
globalInstancer.setShadowGeometry('fallenLog', shadowBox(fallenLogGeo));
globalInstancer.setFarGeometry('stump', null);
globalInstancer.setFarGeometry('seal', null);
globalInstancer.setFarGeometry('penguin', null);
// Small critters and snowmen (200-400 triangles) cast a fitted shape's shadow
globalInstancer.setShadowGeometry('penguin', shadowCylinder(penguinGeo));
globalInstancer.setShadowGeometry('seal', shadowBox(sealGeo));
globalInstancer.setShadowGeometry('snowman', shadowCylinder(snowmanGeo));
globalInstancer.setFarGeometry('buoy', null);
globalInstancer.setFarGeometry('buoyTop', null);
// A flock is white specks on the hillside past the detail radius
{
  const {geo} = globalInstancer.types.get('sheepWool');
  shareFarProxy('sheepWool', geo, shadowBox(geo), MID_PROXY);
}
globalInstancer.setFarGeometry('sheepDark', null, screenSized);

// Swamp biome vegetation and backwater props (swamp-models.js, vertex-colored)
const swampGeos = buildSwampGeos();
for (const type of ['swampCypress', 'swampCypressMoss', 'swampTupelo']) {
  const farSwamp = createSwampFarCanopy(swampGeos[type]);
  globalInstancer.registerType(type, swampGeos[type], boatMat, 12000);
  // Far away, a blob in the shared far canopy mesh (one draw a tile for all
  // the trees, not one per kind)
  shareFarCanopy(type, swampGeos[type]);
  globalInstancer.setShadowGeometry(type, farSwamp);
}
// Reeds, cattails, lily pads, logs and stumps are 5-14 units and 600-1,000
// triangles each, and the swamp is thick with them: drawn only this many
// chunks out (a 5-unit reed clump is ~2 pixels at 1.5 km on a phone)
const SWAMP_SMALL_PROP_RADIUS = 1;
// Goats and deer only in the plane's chunk and the ring around it
for (const type of ['goatCoat', 'goatDark', 'deerCoat', 'deerDark']) {
  globalInstancer.setFarGeometry(type, null, {
    farRadius: SWAMP_SMALL_PROP_RADIUS,
  });
}
for (const type of ['swampDeadOak', 'swampSnag', 'swampLog', 'swampStump']) {
  const castsShadow = type !== 'swampStump';
  globalInstancer.registerType(
    type,
    swampGeos[type],
    boatMat,
    6000,
    false,
    castsShadow
  );
  // Small deadwood (~700-900 triangles each) only in the plane's chunk and the
  // ring around it; the tall dead oaks and snags are a trunk shape past the
  // detail radius instead
  const tall = type === 'swampDeadOak' || type === 'swampSnag';
  if (tall) shareFarTrunk(type, swampGeos[type]);
  else {
    globalInstancer.setFarGeometry(type, null, {
      farRadius: SWAMP_SMALL_PROP_RADIUS,
    });
  }
  if (castsShadow) {
    globalInstancer.setShadowGeometry(
      type,
      type === 'swampLog'
        ? shadowBox(swampGeos[type])
        : farTrunk(swampGeos[type])
    );
  }
}
// Unmarked giant twisted dead oak in the swamp (~272 units tall): kept in
// sight at full distance like the landmark towers
globalInstancer.registerType(
  'swampGiantOak',
  swampGeos.swampGiantOak,
  boatMat,
  16
);
globalInstancer.setShadowGeometry(
  'swampGiantOak',
  farTrunk(swampGeos.swampGiantOak)
);
for (const type of ['swampReeds', 'swampCattails']) {
  globalInstancer.registerType(
    type,
    swampGeos[type],
    boatMat,
    16000,
    false,
    false
  );
  globalInstancer.setFarGeometry(type, null, {
    farRadius: SWAMP_SMALL_PROP_RADIUS,
  });
}
globalInstancer.registerType(
  'swampLilyPads',
  swampGeos.swampLilyPads,
  boatMat,
  16000,
  false,
  false
);
globalInstancer.setFarGeometry('swampLilyPads', null, {
  farRadius: SWAMP_SMALL_PROP_RADIUS,
});
// Town streets: flat, so they cast no shadow
globalInstancer.registerType(
  'townStreet',
  townStreetGeo,
  bridgeDeckMat,
  30000,
  false,
  false,
  {noLodColor: true}
);

// Highways, slip roads, bridges, streetlights, and wooden piers: batched across
// 4x4-chunk tiles instead of separate per-chunk / per-highway InstancedMeshes.
globalInstancer.registerType(
  'highwayDeck',
  bridgeDeckGeo,
  highwayDeckMat,
  60000,
  true,
  false,
  {alwaysVisible: true, noLodColor: true}
);
globalInstancer.registerType(
  'bridgeGirder',
  bridgeGirderGeo,
  bridgeGirderMat,
  25000,
  false,
  true,
  {alwaysVisible: true, noLodColor: true}
);
globalInstancer.registerType(
  'bridgePierShaft',
  bridgePierShaftGeo,
  bridgePilingMat,
  10000,
  false,
  true,
  {alwaysVisible: true, noLodColor: true}
);
globalInstancer.registerType(
  'roadSlipLine',
  roadSlipLineGeo,
  roadWhiteMat,
  20000,
  true,
  false,
  {alwaysVisible: true, noLodColor: true}
);
globalInstancer.registerType(
  'bridgeRail',
  bridgeRailGeo,
  highwayRailMat,
  30000,
  true,
  true,
  {noLodColor: true}
);
globalInstancer.setFarGeometry('bridgeRail', null);
globalInstancer.setShadowGeometry('bridgeRail', shadowBox(bridgeRailGeo));
globalInstancer.registerType(
  'bridgePierCap',
  bridgePierCapGeo,
  bridgePilingMat,
  10000,
  false,
  true,
  {noLodColor: true}
);
globalInstancer.setFarGeometry('bridgePierCap', null);
globalInstancer.setShadowGeometry('bridgePierCap', shadowBox(bridgePierCapGeo));
globalInstancer.registerType(
  'bridgePierFooting',
  bridgePierFootingGeo,
  bridgePilingMat,
  10000,
  false,
  true,
  {noLodColor: true}
);
globalInstancer.setFarGeometry('bridgePierFooting', null);
globalInstancer.setShadowGeometry(
  'bridgePierFooting',
  shadowCylinder(bridgePierFootingGeo)
);
for (const [stripeType, stripeGeo, cap] of [
  ['roadLaneDashes', roadLaneDashesGeo, 40000],
  ['roadCentreLines', roadCentreLinesGeo, 40000],
  ['roadCentreDash', roadCentreDashGeo, 40000],
  ['roadEdgeLine', roadEdgeLineGeo, 60000],
]) {
  globalInstancer.registerType(
    stripeType,
    stripeGeo,
    roadWhiteMat,
    cap,
    true,
    false,
    {noLodColor: true}
  );
  globalInstancer.setFarGeometry(stripeType, null);
}
globalInstancer.registerType(
  'streetlightPole',
  streetlightPoleGeo,
  streetlightPoleMat,
  15000,
  false,
  true
);
globalInstancer.setFarGeometry('streetlightPole', null);
globalInstancer.setShadowGeometry(
  'streetlightPole',
  shadowCylinder(streetlightPoleGeo)
);
globalInstancer.registerType(
  'streetlightArm',
  streetlightArmGeo,
  streetlightPoleMat,
  15000,
  false,
  true
);
globalInstancer.setFarGeometry('streetlightArm', null);
globalInstancer.setShadowGeometry(
  'streetlightArm',
  shadowBox(streetlightArmGeo)
);
globalInstancer.registerType(
  'streetlightBulb',
  streetlightBulbGeo,
  streetlightBulbMat,
  15000,
  false,
  false
);
globalInstancer.registerType(
  'streetlightDecal',
  streetlightDecalGeo,
  streetlightDecalMat,
  15000,
  false,
  false
);
globalInstancer.registerType('pierDeck', pierDeckGeo, pierDeckMat, 4000);
globalInstancer.setFarGeometry('pierDeck', null);
globalInstancer.setShadowGeometry('pierDeck', shadowBox(pierDeckGeo));
globalInstancer.registerType('pierDeckL', pierDeckLGeo, pierDeckMat, 2000);
globalInstancer.setFarGeometry('pierDeckL', null);
globalInstancer.setShadowGeometry('pierDeckL', shadowBox(pierDeckLGeo));
globalInstancer.registerType('pierPost', pierPostGeo, woodMat, 16000);
globalInstancer.setFarGeometry('pierPost', null);
globalInstancer.setShadowGeometry('pierPost', shadowCylinder(pierPostGeo));

// Past the detail radius, house walls and roofs drop to 10- and 8-triangle stand-ins; doors
// and chimneys aren't drawn, while windows become 2-triangle quads so villages
// still twinkle on the horizon at night
globalInstancer.setFarGeometry('houseBody', farHouseBodyGeo, screenSized);
globalInstancer.setFarGeometry('houseAdobeBody', farHouseBodyGeo, screenSized);
globalInstancer.setFarGeometry('houseRoof', farHouseRoofGeo, screenSized);
globalInstancer.setFarGeometry('twoStoryBody', farTwoStoryBodyGeo, screenSized);
globalInstancer.setFarGeometry(
  'twoStoryAdobeBody',
  farTwoStoryBodyGeo,
  screenSized
);
globalInstancer.setFarGeometry('twoStoryRoof', farTwoStoryRoofGeo, screenSized);
globalInstancer.setFarGeometry('houseDoor', null, screenSized);
globalInstancer.setFarGeometry('houseChimney', null, screenSized);
globalInstancer.setFarGeometry('twoStoryChimney', null, screenSized);
globalInstancer.setFarGeometry('houseWindow', farHouseWindowGeo);

// Rounded canopies and bushes cast shadows with the same fitted shapes. Palm
// fronds cast with a flat 7-frond star (14 triangles, both faces), which keeps
// their distinctive star-shaped shadow.
globalInstancer.setShadowGeometry(
  'bush',
  globalInstancer.types.get('bush').farGeo
);
{
  palmGeos.leaves.computeBoundingBox();
  palmGeos.trunk.computeBoundingBox();
  const leavesBox = palmGeos.leaves.boundingBox;
  const trunkTop = palmGeos.trunk.boundingBox.max.y;
  const cx = (leavesBox.min.x + leavesBox.max.x) * 0.5;
  const cz = (leavesBox.min.z + leavesBox.max.z) * 0.5;
  const crownY = trunkTop + 1.8;
  const tipY = crownY - 3.8;
  const radius =
    Math.max(
      leavesBox.max.x - leavesBox.min.x,
      leavesBox.max.z - leavesBox.min.z
    ) * 0.5;
  const halfBase = radius * 0.22;
  const fronds = 7;
  const pos = [];
  for (let i = 0; i < fronds; i++) {
    const a = Math.PI + (i / fronds) * Math.PI * 2;
    const ux = Math.cos(a);
    const uz = Math.sin(a);
    const lx = cx - uz * halfBase;
    const lz = cz + ux * halfBase;
    const rx = cx + uz * halfBase;
    const rz = cz - ux * halfBase;
    const tx = cx + ux * radius;
    const tz = cz + uz * radius;
    pos.push(lx, crownY, lz, rx, crownY, rz, tx, tipY, tz);
    pos.push(lx, crownY, lz, tx, tipY, tz, rx, crownY, rz);
  }
  const palmShadowGeo = new THREE.BufferGeometry();
  palmShadowGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(pos, 3)
  );
  palmShadowGeo.computeVertexNormals();
  globalInstancer.setShadowGeometry('palmLeaves', palmShadowGeo);
}
// Palm trunks, Polyfork trunks and cacti cast with simpler models too (12
// triangles instead of 114..391, and 80 instead of 424): a trunk's shadow is
// 2-3 texels wide.
globalInstancer.setShadowGeometry(
  'palmTrunk',
  globalInstancer.types.get('palmTrunk').farGeo
);
globalInstancer.setShadowGeometry('cactus', cactusShadowGeo);
globalInstancer.setShadowGeometry(
  'decidLeaves',
  globalInstancer.types.get('decidLeaves').farGeo
);
globalInstancer.setShadowGeometry(
  'tallDecidLeaves',
  globalInstancer.types.get('tallDecidLeaves').farGeo
);
// Joshua trees and giant mushrooms cast with simple shapes and, far away,
// join the shared far trunk and canopy meshes like the other trees
for (const [type, proxy] of [
  [
    'joshuaTrunk',
    shareFarTrunk('joshuaTrunk', joshuaGeos.trunk, joshuaTrunkMat),
  ],
  ['joshuaLeaves', shareFarCanopy('joshuaLeaves', joshuaGeos.leaves)],
  [
    'mushroomStalk',
    shareFarTrunk('mushroomStalk', mushroomGeos.trunk, mushroomStalkMat),
  ],
  ['mushroomCap', shareFarCanopy('mushroomCap', mushroomGeos.leaves)],
]) {
  globalInstancer.setShadowGeometry(type, proxy);
}
for (const [prefix] of POLYFORK_TREES) {
  globalInstancer.setShadowGeometry(
    prefix + 'Trunk',
    globalInstancer.types.get(prefix + 'Trunk').farGeo
  );
  globalInstancer.setShadowGeometry(
    prefix + 'Leaves',
    globalInstancer.types.get(prefix + 'Leaves').farGeo
  );
}

const WATERCRAFT_DRAW_DISTANCE = 6000;

var workerChunkRequests = new Map();
var workerChunkResults = new Map();
// Chunks whose worker job failed; these are built on the main thread instead.
var workerChunkFailed = new Set();

// The water's depth below the surface, sampled per pixel from the chunk's
// terrain height grid (the water mesh itself is much coarser), so shallows,
// the deep-water edge and foam follow the shore smoothly instead of the
// water triangles. 8 bits: depth -30..10 mapped to 0..255.
const WATER_DEPTH_MIN = -30;
const _waterMaterialPool = [];
const _up = new THREE.Vector3();
const _glowNormal = new THREE.Vector3();
const WATER_DEPTH_RANGE = 40;

function attachWaterDepthTexture(
  waterMesh,
  waterDepthRGBA,
  heightGrid,
  softDepth,
  reef
) {
  const n = state.SEGMENTS + 1;
  let bytes = waterDepthRGBA;
  if (!bytes) {
    const encode = (depth) =>
      Math.max(
        0,
        Math.min(
          255,
          Math.round(((depth - WATER_DEPTH_MIN) / WATER_DEPTH_RANGE) * 255)
        )
      );
    // R: exact depth (foam at the waterline). G: softened depth (color and
    // transparency, blending gradually from the beach to open water). B, A:
    // how much coral reef shows through, dark teal and dusky pink
    // (terrain-gen.js reefWeights).
    bytes = new Uint8Array(n * n * 4);
    for (let i = 0; i < n * n; i++) {
      bytes[i * 4] = encode(WATER_LEVEL - heightGrid[i]);
      bytes[i * 4 + 1] = encode(softDepth[i]);
      if (reef) {
        bytes[i * 4 + 2] = Math.round(reef[i * 2] * 255);
        bytes[i * 4 + 3] = Math.round(reef[i * 2 + 1] * 255);
      }
    }
  }
  const tex = new THREE.DataTexture(bytes, n, n, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  // One shared material can't hold a different texture per draw, so each
  // water chunk gets its own material. Clones share the compiled shader, but
  // setting up a new material still costs a few ms of main-thread work, so
  // materials from unloaded chunks are reused.
  let mat = _waterMaterialPool.pop();
  while (
    mat &&
    (mat.transparent !== waterMaterial.transparent ||
      mat.opacity !== waterMaterial.opacity ||
      mat.depthWrite !== waterMaterial.depthWrite)
  ) {
    mat.dispose(); // made under a different graphics preset
    dayWater.delete(mat);
    mat = _waterMaterialPool.pop();
  }
  if (!mat) {
    mat = waterMaterial.clone();
    mat.onBeforeCompile = waterMaterial.onBeforeCompile;
    if (dayWater.size) dayWater.add(mat);
    mat.userData.isWater = true;
    mat.userData.depthUniforms = {
      uDepthTex: {value: null},
      uDepthGridSize: {value: n},
    };
  }
  if (dayWater.has(mat) && 'BY_DAY' in mat.defines !== waterByDay) {
    setByDay(mat, waterByDay);
  }
  mat.userData.depthUniforms.uDepthTex.value = tex;
  mat.userData.depthUniforms.uDepthGridSize.value = n;
  waterMesh.material = mat;
  waterMesh.userData.depthTex = tex;
}

export function disposeWaterDepthTexture(waterMesh) {
  if (waterMesh && waterMesh.userData.depthTex) {
    waterMesh.userData.depthTex.dispose();
    waterMesh.userData.depthTex = null;
    const mat = waterMesh.material;
    if (mat && mat !== waterMaterial) {
      if (mat.userData?.depthUniforms?.uDepthTex) {
        mat.userData.depthUniforms.uDepthTex.value = null;
      }
      if (_waterMaterialPool.length < 64) {
        _waterMaterialPool.push(mat);
      } else {
        mat.dispose();
        dayWater.delete(mat);
      }
      waterMesh.material = waterMaterial;
    }
  }
}

// Inputs to generateChunkData(), identical for workers and the main thread.
function chunkGenParams(chunkX, chunkZ) {
  return {
    chunkX,
    chunkZ,
    segments: state.SEGMENTS,
    chunkSize: CHUNK_SIZE,
    elevParams: {WATER_LEVEL, MOUNTAIN_LEVEL, MAP_WORLD_SIZE, MAP_HEIGHT_SCALE},
    worldSeed: ChillFlightLogic.WORLD_SEED,
    forceIslandType: ChillFlightLogic.FORCE_ISLAND_TYPE,
    forceContinent: ChillFlightLogic.CONTINENT,
    xmas: ChillFlightLogic.XMAS,
    xmasDay: ChillFlightLogic.XMAS_DAY,
    enableObjects: state._enableObjects,
    morphGrid: {cell: FAR_CELL, segments: FAR_SEGMENTS},
    // Props are kept off the hidden finds (unless ?explore=0)
    findClearings: EXPLORE
      ? clearingsNear(
          findSites(),
          chunkX * CHUNK_SIZE,
          chunkZ * CHUNK_SIZE,
          CHUNK_SIZE / 2
        )
      : null,
  };
}

function queueWorkerChunk(cx, cz, key, priority = 0) {
  if (workerChunkRequests.has(key) || workerChunkResults.has(key)) return;

  terrainWorkerManager.setRail(ChillFlightLogic.railToGive());
  const req = terrainWorkerManager
    .requestChunk(cx, cz, {...chunkGenParams(cx, cz), priority})
    .then((result) => {
      workerChunkRequests.delete(key);
      if (chunkQueueSet.has(key)) {
        workerChunkResults.set(key, result);
      }
    })
    .catch((err) => {
      workerChunkRequests.delete(key);
      if (chunkQueueSet.has(key)) workerChunkFailed.add(key);
      log.warn('[Worker] Terrain chunk worker error, falling back:', err);
    });

  workerChunkRequests.set(key, req);
}

export function clearChunkQueue() {
  resetChunkQueue();
  workerChunkRequests.clear();
  workerChunkResults.clear();
  workerChunkFailed.clear();
  if (
    typeof window !== 'undefined' &&
    terrainWorkerManager &&
    terrainWorkerManager.isSupported
  ) {
    terrainWorkerManager.cancelRequests(() => true);
  }
  hooks.clearFarTerrain?.();
}

// The top of Meadow Field's access road where it leaves the cross-country
// highway's end (ROAD_EW_END)
function meadowRoadStartY() {
  const i = ChillFlightLogic.ACCESS_ROADS.findIndex((r) => r.crossCountry);
  const ends = ChillFlightLogic.accessRoadEnds(i, simplex, {
    WATER_LEVEL,
    MOUNTAIN_LEVEL,
  });
  if (!ends) return null;
  return ChillFlightLogic.accessRoadDeck(
    ChillFlightLogic.ACCESS_ROADS[i],
    ends,
    ChillFlightLogic.ROAD_EW_END
  );
}

// Where a highway bridge span ends, found by walking along the road from one
// of its samples, keyed by seed, road, walk direction and sample position
// along the road; spans can
// be kilometres long, so neighbouring chunks share the walk
const abutmentCache = new Map();
const MAX_SPAN_SAMPLES = 400;
const roadHeightCache = new Map();
const MAX_ROAD_HEIGHT_CACHE = 8000;
let roadHeightSeed = null;

function syncRoadCachesSeed() {
  if (roadHeightSeed !== ChillFlightLogic.WORLD_SEED) {
    roadHeightCache.clear();
    abutmentCache.clear();
    roadHeightSeed = ChillFlightLogic.WORLD_SEED;
  }
}

// Highway n's planned height and the terrain under it at world `along` wa
// (its centre `across` at roadC)
function roadHeightAt(n, wa, roadC) {
  syncRoadCachesSeed();
  const key = n * 1e8 + wa;
  const cached = roadHeightCache.get(key);
  if (cached !== undefined && (roadC === undefined || roadC === cached.roadC)) {
    return cached;
  }
  const rc = roadC ?? ChillFlightLogic.roadCenter(n, wa);
  if (cached !== undefined && rc === cached.roadC) return cached;
  const {x, z} = ChillFlightLogic.roadPoint(n, wa, rc);
  const sample = {
    rawY: ChillFlightLogic.highwayY(
      x,
      z,
      simplex,
      {WATER_LEVEL, MOUNTAIN_LEVEL},
      null
    ),
    actualTerrainH: getElevation(x, z),
    roadC: rc,
  };
  if (roadHeightCache.size >= MAX_ROAD_HEIGHT_CACHE) roadHeightCache.clear();
  roadHeightCache.set(key, sample);
  return sample;
}

// Is the deck there a bridge (well above the ground)?
const isBridgeSample = ({rawY, actualTerrainH}) => rawY - actualTerrainH > 10;

// Steps from `along` wa (a bridge sample) along highway n until the span
// ends; returns how many more bridge samples there were and the height of
// the ground sample past them
function findAbutment(n, wa, step) {
  syncRoadCachesSeed();
  const key = (a) => `${ChillFlightLogic.WORLD_SEED}:${n}:${step}:${a}`;
  const cached = abutmentCache.get(key(wa));
  if (cached) return {extra: (cached.a - wa) / step - 1, y: cached.y};
  let extra = 0;
  let y = 0;
  for (; extra < MAX_SPAN_SAMPLES; extra++) {
    const sample = roadHeightAt(n, wa + (extra + 1) * step);
    y = Math.max(sample.rawY, sample.actualTerrainH + 1.0);
    if (!isBridgeSample(sample)) break;
  }
  // Every bridge sample walked over leads to the same abutment, so the next
  // chunk along this span finds it without walking
  if (abutmentCache.size > 50000) abutmentCache.clear();
  const end = {a: wa + (extra + 1) * step, y};
  for (let k = 0; k <= extra; k++) abutmentCache.set(key(wa + k * step), end);
  return {extra, y};
}

// Highway n's deck height at `along` wa, graded across a bridge span as the
// chunks grade it (below): samples sit every BRIDGE_SEGMENT_LENGTH from
// half a segment past 0 (chunk edges are whole segments apart)
function gradedDeckY(n, wa) {
  const step = BRIDGE_SEGMENT_LENGTH;
  const at = (a) => {
    const sample = roadHeightAt(n, a);
    const y = Math.max(sample.rawY, sample.actualTerrainH + 1.0);
    if (!isBridgeSample(sample)) return y;
    const back = findAbutment(n, a, -step);
    const ahead = findAbutment(n, a, step);
    const t = (back.extra + 1) / (back.extra + ahead.extra + 2);
    return Math.max(
      WATER_LEVEL + 60,
      back.y + (ahead.y - back.y) * t,
      sample.actualTerrainH + 1.0
    );
  };
  const i = Math.floor((wa - step / 2) / step);
  const a0 = i * step + step / 2;
  const f = (wa - a0) / step;
  return at(a0) * (1 - f) + at(a0 + step) * f;
}

// Where a highway ends in a T on another (the east and coast ones), its deck
// eases to the other's height over this far, so they meet flush even where
// both are bridges graded between different abutments
const T_JUNCTION_BLEND = 300;

// Within this of a north-south highway's centre line, the cross-country
// highway (which crosses it) dips just under its deck, so the two don't
// fight where they overlap: its half width, a little for crossing at an
// angle, and a couple of segments
const JUNCTION_REACH = ChillFlightLogic.ROAD_WIDTH + 2 + 60;
const JUNCTION_DIP = 0.5;

// Where a highway stops short (at a coast), its deck slopes down to the
// ground over this far (units) before the end, rather than stopping in
// mid-air on its bridge
const ROAD_END_RAMP = 600;

// Is world (x, z) at a crossing with a north-south highway that runs there?
function atJunction(x, z) {
  const n = Math.round(
    (x - ChillFlightLogic.ROAD_BASE_X) / ChillFlightLogic.ROAD_SPACING
  );
  if (n < 0 || n > ChillFlightLogic.ROAD_LAST) return false;
  return (
    Math.abs(x - ChillFlightLogic.getRoadCenterX(z, n)) < JUNCTION_REACH &&
    ChillFlightLogic.highwayRunsAt(n, z, simplex, {
      WATER_LEVEL,
      MOUNTAIN_LEVEL,
    })
  );
}

// Is world (x, z), on the east coast highway, where it meets the
// cross-country one (at its north end)?
function atEastJunction(x, z) {
  return (
    x > ChillFlightLogic.ROAD_EW_WEST &&
    x < ChillFlightLogic.ROAD_EW_END &&
    Math.abs(z - ChillFlightLogic.getRoadCenterZ(x)) < JUNCTION_REACH
  );
}

// The slip roads round the corners of the highway crossings
// (ChillFlightLogic.slipRoads): the pieces whose middles are on the chunk
// centred on (worldOffsetX, worldOffsetZ), as decks narrower than a
// highway's with white edge lines, and in roadSegments for driving on
const SLIP_DECK_SCALE =
  (ChillFlightLogic.SLIP.HALF * 2 + 4) / (ChillFlightLogic.ROAD_WIDTH * 2 + 4);
const _slipDummy = new THREE.Object3D();
// The asphalt at world (x, z): the heartland's dark grey, weathered by the
// biome (dusty in the desert and wearing to packed dirt further out,
// snow-dusted in the north, faintly purple in the alien lands). Shared;
// copy it before the next call.
const _roadTint = new THREE.Color();
// And its railings' concrete and painted lane markings
const _railTint = new THREE.Color();
const _paintTint = new THREE.Color();
function roadRailAt(x, z) {
  const w = ChillFlightLogic.roadWeatherAt(x, z, simplex);
  return _railTint
    .copy(ROAD_RAIL.base)
    .lerp(ROAD_RAIL.alien, w.alien)
    .lerp(ROAD_RAIL.dust, w.dust)
    .lerp(ROAD_RAIL.snow, w.snow);
}
function roadAsphaltAt(x, z) {
  const w = ChillFlightLogic.roadWeatherAt(x, z, simplex);
  return _roadTint
    .copy(ROAD_ASPHALT.base)
    .lerp(ROAD_ASPHALT.alien, w.alien)
    .lerp(ROAD_ASPHALT.dust, w.dust)
    .lerp(ROAD_ASPHALT.dirt, w.dirt)
    .lerp(ROAD_ASPHALT.snow, w.snow);
}
// Paint colour (ROAD_PAINT.white or yellow) weathered by biome and faded by
// `fade` (0 fresh to 1 blended into the deck at (x, z))
function roadPaintAt(paint, x, z, fade) {
  const w = ChillFlightLogic.roadWeatherAt(x, z, simplex);
  const weather = Math.max(w.dust, w.snow, w.alien) * 0.25;
  const t = Math.min(1, weather + (1 - weather) * fade);
  return _paintTint.copy(paint).lerp(roadAsphaltAt(x, z), t);
}
class ChunkInstancer {
  constructor(baseData, ox, oz) {
    this.data = {...baseData};
    this.ox = ox;
    this.oz = oz;
    this._builders = new Map();
  }

  addLocal(type, matrix, color = null) {
    let b = this._builders.get(type);
    if (!b) {
      b = {mats: [], cols: color ? [] : null};
      this._builders.set(type, b);
    }
    const e = matrix.elements;
    b.mats.push(
      e[0],
      e[1],
      e[2],
      e[3],
      e[4],
      e[5],
      e[6],
      e[7],
      e[8],
      e[9],
      e[10],
      e[11],
      e[12] + this.ox,
      e[13],
      e[14] + this.oz,
      e[15]
    );
    if (color) {
      if (!b.cols) {
        b.cols = new Array(((b.mats.length >> 4) - 1) * 3).fill(0);
      }
      b.cols.push(color.r, color.g, color.b);
    } else if (b.cols) {
      b.cols.push(0, 0, 0);
    }
    return (b.mats.length >> 4) - 1;
  }

  finish(meshProps) {
    for (const [type, b] of this._builders) {
      const prev = this.data[type];
      const prevCount = prev ? prev.count : 0;
      const addCount = b.mats.length >> 4;
      const count = prevCount + addCount;
      const matrices = new Float32Array(count * 16);
      if (prevCount) matrices.set(prev.matrices.subarray(0, prevCount * 16));
      matrices.set(b.mats, prevCount * 16);
      const entry = {count, matrices, colors: null};
      if (b.cols || (prevCount && prev.colors)) {
        const colors = new Float32Array(count * 3);
        if (prevCount && prev.colors) {
          colors.set(prev.colors.subarray(0, prevCount * 3));
        }
        if (b.cols) {
          colors.set(b.cols, prevCount * 3);
        }
        entry.colors = colors;
      }
      this.data[type] = entry;
      b.entry = entry;
      b.baseIndex = prevCount;
    }
    for (const spec of meshProps) {
      if (!spec._deferredParts) continue;
      spec.parts = spec._deferredParts.map(([type, localIdx, role]) => {
        const b = this._builders.get(type);
        return role
          ? {type, data: b.entry, index: b.baseIndex + localIdx, role}
          : {type, data: b.entry, index: b.baseIndex + localIdx};
      });
      delete spec._deferredParts;
    }
    return this.data;
  }
}

const _slipNext = new THREE.Vector3();
function addSlipRoads(chunkInst, roadSegments, worldOffsetX, worldOffsetZ) {
  const half = CHUNK_SIZE / 2;
  const pieces = [];
  for (const s of ChillFlightLogic.slipRoads(simplex, {
    WATER_LEVEL,
    MOUNTAIN_LEVEL,
  })) {
    if (
      s.maxX < worldOffsetX - half ||
      s.minX > worldOffsetX + half ||
      s.maxZ < worldOffsetZ - half ||
      s.minZ > worldOffsetZ + half
    ) {
      continue;
    }
    for (let i = 0; i < s.pts.length - 1; i++) {
      const a = s.pts[i];
      const b = s.pts[i + 1];
      const sx = (a.x + b.x) / 2;
      const sz = (a.z + b.z) / 2;
      const mx = sx - worldOffsetX;
      const mz = sz - worldOffsetZ;
      if (mx < -half || mx >= half || mz < -half || mz >= half) continue;
      pieces.push([a, b]);
      roadSegments.push({
        x0: a.x,
        z0: a.z,
        y0: a.y,
        x1: b.x,
        z1: b.z,
        y1: b.y,
        halfWidth: ChillFlightLogic.SLIP.HALF,
        rails: false,
        dirt: ChillFlightLogic.roadDirtAt(sx, sz, simplex) > 0.5,
      });
    }
  }
  if (pieces.length === 0) return;
  const dummy = _slipDummy;
  const next = _slipNext;
  pieces.forEach(([a, b]) => {
    const sx = (a.x + b.x) / 2;
    const sz = (a.z + b.z) / 2;
    dummy.position.set(sx - worldOffsetX, (a.y + b.y) / 2, sz - worldOffsetZ);
    next.set(b.x - worldOffsetX, b.y, b.z - worldOffsetZ);
    dummy.lookAt(next);
    // A little longer than the piece, so the bends have no gaps
    const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) + 1.5;
    dummy.scale.set(SLIP_DECK_SCALE, 1, length / BRIDGE_SEGMENT_LENGTH);
    dummy.updateMatrix();
    chunkInst.addLocal('highwayDeck', dummy.matrix, roadAsphaltAt(sx, sz));
    const w = ChillFlightLogic.roadWeatherAt(sx, sz, simplex);
    const slipFade = Math.max(
      THREE.MathUtils.smoothstep(w.dirt, 0, 0.55),
      THREE.MathUtils.smoothstep(w.alien, 0.1, ALIEN_PROPS_AT)
    );
    if (slipFade >= 1) return;
    const lineColor = roadPaintAt(ROAD_PAINT.white, sx, sz, slipFade);
    [-1, 1].forEach((side) => {
      dummy.position.set(sx - worldOffsetX, (a.y + b.y) / 2, sz - worldOffsetZ);
      dummy.lookAt(next);
      dummy.translateX(side * SLIP_EDGE_LINE_X);
      if (
        ChillFlightLogic.highwayDistance(
          dummy.position.x + worldOffsetX,
          dummy.position.z + worldOffsetZ
        ) <=
        ChillFlightLogic.ROAD_WIDTH + 1
      ) {
        return;
      }
      dummy.scale.set(1, 1, length / BRIDGE_SEGMENT_LENGTH);
      dummy.updateMatrix();
      chunkInst.addLocal('roadSlipLine', dummy.matrix, lineColor);
    });
  });
}

// Is world (x, z), on a highway (one running along x if crossCountry: the
// cross-country or north coast one), inside the box where it crosses
// another? Its lane markings stop there, so the crossing is plain asphalt.
// Out to `pad` past the other's edge.
function inCrossingBox(x, z, crossCountry, pad) {
  const constants = {WATER_LEVEL, MOUNTAIN_LEVEL};
  const reach = (slope) =>
    (ChillFlightLogic.ROAD_WIDTH + 2) * Math.hypot(1, slope) + pad;
  if (crossCountry) {
    // Where the east coast highway meets it
    const eastSpan = ChillFlightLogic.eastRoadSpan();
    if (eastSpan && Math.abs(z - eastSpan[0]) < 200) {
      const e = ChillFlightLogic.ROAD_EAST;
      const ex = ChillFlightLogic.getRoadCenterX(eastSpan[0], e);
      const slope =
        (ChillFlightLogic.getRoadCenterX(eastSpan[0] + 10, e) - ex) / 10;
      if (Math.abs(x - ex) < reach(slope)) return true;
    }
    const n = Math.round(
      (x - ChillFlightLogic.ROAD_BASE_X) / ChillFlightLogic.ROAD_SPACING
    );
    if (n < 0 || n > ChillFlightLogic.ROAD_LAST) return false;
    const slope =
      (ChillFlightLogic.getRoadCenterX(z + 5, n) -
        ChillFlightLogic.getRoadCenterX(z - 5, n)) /
      10;
    return (
      Math.abs(x - ChillFlightLogic.getRoadCenterX(z, n)) < reach(slope) &&
      ChillFlightLogic.highwayRunsAt(n, z, simplex, constants)
    );
  }
  // Where a coast one crosses it
  for (const coast of ChillFlightLogic.COAST_ROADS) {
    const span = ChillFlightLogic.coastRoadSpan(coast);
    if (!span || x < span[0] - 200 || x > span[1] + 200) continue;
    const cx = Math.max(span[0], Math.min(span[1], x));
    const cz = ChillFlightLogic.roadCenter(coast, cx);
    const slope =
      (ChillFlightLogic.roadCenter(coast, cx + 5) -
        ChillFlightLogic.roadCenter(coast, cx - 5)) /
      10;
    if (Math.abs(z - cz) < reach(slope)) return true;
  }
  if (
    x <= ChillFlightLogic.ROAD_EW_WEST ||
    x >= ChillFlightLogic.ROAD_EW_EAST
  ) {
    return false;
  }
  const slope =
    (ChillFlightLogic.getRoadCenterZ(x + 5) -
      ChillFlightLogic.getRoadCenterZ(x - 5)) /
    10;
  return (
    Math.abs(z - ChillFlightLogic.getRoadCenterZ(x)) < reach(slope) &&
    ChillFlightLogic.highwayRunsAt(
      ChillFlightLogic.ROAD_EW,
      x,
      simplex,
      constants
    )
  );
}

// Shared immutable index buffers per near-terrain segment resolution so chunks
// share one EBO instead of uploading a duplicate index buffer per chunk.
const _terrainIndexCache = new Map();
function getSharedTerrainIndex(segments) {
  let idx = _terrainIndexCache.get(segments);
  if (idx) return idx;
  const gridX1 = segments + 1;
  const IndexArray = gridX1 * gridX1 > 65535 ? Uint32Array : Uint16Array;
  const arr = new IndexArray(segments * segments * 6);
  let o = 0;
  for (let iz = 0; iz < segments; iz++) {
    for (let ix = 0; ix < segments; ix++) {
      const a = iz * gridX1 + ix;
      const b = a + gridX1;
      const c = b + 1;
      const d = a + 1;
      arr[o++] = a;
      arr[o++] = b;
      arr[o++] = d;
      arr[o++] = b;
      arr[o++] = c;
      arr[o++] = d;
    }
  }
  idx = new THREE.BufferAttribute(arr, 1);
  _terrainIndexCache.set(segments, idx);
  return idx;
}

function disposeTerrainGeometry(geo) {
  geo.setIndex(null);
  geo.dispose();
}

// Builds a chunk's meshes from generateChunkData() output: a worker's result,
// or (when workers are unavailable) data generated here on the main thread.
function generateChunk(chunkX, chunkZ, workerData = null) {
  if (!workerData) {
    workerData = generateChunkData(chunkGenParams(chunkX, chunkZ)).result;
  }

  const group = new THREE.Group();
  group.userData.chunkX = chunkX;
  group.userData.chunkZ = chunkZ;
  group.userData.worldPosition = new THREE.Vector3(
    chunkX * CHUNK_SIZE,
    0,
    chunkZ * CHUNK_SIZE
  );

  const rng = ChillFlightLogic.chunkRng(chunkX, chunkZ);
  const isCustom = !!ChillFlightLogic.customMap;

  // 1. Generate Terrain Mesh
  let geometry;
  while (
    _terrainGeometryPool.length > 0 &&
    _terrainGeometryPool[_terrainGeometryPool.length - 1].parameters
      .widthSegments !== state.SEGMENTS
  ) {
    disposeTerrainGeometry(_terrainGeometryPool.pop());
  }
  if (_terrainGeometryPool.length > 0) {
    geometry = _terrainGeometryPool.pop();
  } else {
    geometry = new THREE.PlaneGeometry(
      CHUNK_SIZE,
      CHUNK_SIZE,
      state.SEGMENTS,
      state.SEGMENTS
    );
    geometry.rotateX(-Math.PI / 2);
    geometry.deleteAttribute('uv');
    geometry.setIndex(getSharedTerrainIndex(state.SEGMENTS));
    geometry.setAttribute(
      'color',
      new THREE.BufferAttribute(
        new Float32Array(geometry.attributes.position.count * 3),
        3
      )
    );
    geometry.setAttribute(
      'morphY',
      new THREE.BufferAttribute(
        new Float32Array(geometry.attributes.position.count),
        1
      )
    );
  }
  geometry.userData = {unique: true, poolType: 'terrain'};

  const positions = geometry.attributes.position.array;
  const colors = geometry.attributes.color.array;

  const worldOffsetX = chunkX * CHUNK_SIZE;
  const worldOffsetZ = chunkZ * CHUNK_SIZE;

  // Prop placements from the chunk data, used to build the meshes below.
  let lighthousePos = null;
  const pierPositions = [];
  const campfirePositions = [];
  const chimneySmokePositions = [];
  const sailboatPositions = [];
  const pirateShipPositions = [];
  const rockArchPositions = [];
  const rockArchGrassPositions = [];
  let hasWater = !!workerData.hasWater;

  positions.set(workerData.buffers.terrainPositions);
  geometry.attributes.position.needsUpdate = true;

  colors.set(workerData.buffers.terrainColors);
  // For sampleGroundColor (the touchdown dust)
  group.userData.terrainColors = colors;
  group.userData.terrainSegments = state.SEGMENTS;
  group.userData.terrainPositions = positions; // for drawnGroundHeight
  const morphY = geometry.attributes.morphY;
  morphY.array.set(workerData.buffers.morphHeights);
  morphY.needsUpdate = true;
  const cp = workerData.chunkProps;
  if (cp.sailboatPositions) sailboatPositions.push(...cp.sailboatPositions);
  if (cp.pirateShipPositions)
    pirateShipPositions.push(...cp.pirateShipPositions);
  if (cp.rockArchPositions) rockArchPositions.push(...cp.rockArchPositions);
  if (cp.rockArchGrassPositions)
    rockArchGrassPositions.push(...cp.rockArchGrassPositions);
  if (cp.pierPositions) pierPositions.push(...cp.pierPositions);
  if (cp.campfirePositions) campfirePositions.push(...cp.campfirePositions);
  if (cp.chimneySmokePositions)
    chimneySmokePositions.push(...cp.chimneySmokePositions);
  if (cp.lighthousePos) lighthousePos = cp.lighthousePos;

  if (cp.waterfall) {
    const waterfall = createWaterfall(cp.waterfall);
    waterfall.position.set(worldOffsetX, 0, worldOffsetZ);
    group.add(waterfall);
    const foot = waterfall.userData.foot;
    const worldRibbon = foot.ribbon?.map((r) => ({
      x: worldOffsetX + r.x,
      y: r.y,
      z: worldOffsetZ + r.z,
      half: r.half,
      sideX: r.sideX,
      sideZ: r.sideZ,
    }));
    const segments = [];
    if (worldRibbon && worldRibbon.length > 1) {
      for (let j = 0; j < worldRibbon.length - 1; j++) {
        const p0 = worldRibbon[j];
        const p1 = worldRibbon[j + 1];
        const vx = p1.x - p0.x;
        const vy = p1.y - p0.y;
        const vz = p1.z - p0.z;
        const lenSq = vx * vx + vy * vy + vz * vz;
        if (lenSq < 1e-4) continue;
        const sideX = (p0.sideX + p1.sideX) * 0.5;
        const sideZ = (p0.sideZ + p1.sideZ) * 0.5;
        const sideLen = Math.hypot(sideX, sideZ) || 1;
        const sx = sideX / sideLen;
        const sz = sideZ / sideLen;
        const nx = vy * sz;
        const ny = vz * sx - vx * sz;
        const nz = -vy * sx;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        segments.push({
          p0,
          vx,
          vy,
          vz,
          lenSq,
          minY: Math.min(p0.y, p1.y) - 20,
          maxY: Math.max(p0.y, p1.y) + 5,
          minX: Math.min(p0.x, p1.x) - Math.max(p0.half, p1.half) - 15,
          maxX: Math.max(p0.x, p1.x) + Math.max(p0.half, p1.half) + 15,
          minZ: Math.min(p0.z, p1.z) - 20,
          maxZ: Math.max(p0.z, p1.z) + 20,
          half0: p0.half,
          dHalf: p1.half - p0.half,
          sx,
          sz,
          unx: nx / nLen,
          uny: ny / nLen,
          unz: nz / nLen,
        });
      }
    }
    if (foot.streamSegments?.length) {
      group.userData.waterfallStreamSegments = foot.streamSegments.map((s) => ({
        x0: worldOffsetX + s.x0,
        z0: worldOffsetZ + s.z0,
        x1: worldOffsetX + s.x1,
        z1: worldOffsetZ + s.z1,
        hw: s.hw,
      }));
    }
    waterfallFeet.set(group, {
      ...foot,
      x: worldOffsetX + foot.x,
      z: worldOffsetZ + foot.z,
      ribbon: worldRibbon,
      segments,
    });
  }

  if (rockArchPositions.length > 0 || rockArchGrassPositions.length > 0) {
    const archPos = rockArchPositions[0] || rockArchGrassPositions[0];
    group.userData.rockArch = {
      x: worldOffsetX + archPos.x,
      y: archPos.y,
      z: worldOffsetZ + archPos.z,
      rotY: archPos.rotY,
    };
  }

  geometry.attributes.position.needsUpdate = true;
  geometry.attributes.color.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  group.userData.minY = geometry.boundingBox.min.y;
  group.userData.maxY = geometry.boundingBox.max.y + 120;

  // 2.99 Volcano Landmark Details
  // Must run BEFORE the early-exit guard to avoid the async race where the chunk
  // gets evicted while building, which would prevent these from ever being added.
  // Added directly to `scene` (not the chunk group) so they survive chunk reloads.
  {
    const vX = VOLCANO_X;
    const vZ = VOLCANO_Z;
    const isVolcanoChunk =
      Math.abs(vX - worldOffsetX) <= CHUNK_SIZE / 2 &&
      Math.abs(vZ - worldOffsetZ) <= CHUNK_SIZE / 2;

    if (isVolcanoChunk) {
      const craterBottom = getElevation(vX, vZ);

      // Sample the caldera basin perimeter (radius 60) to find the natural basin/breach floor.
      // Placing the lava surface at this level prevents it from protruding through mountain flanks.
      const LAVA_RADIUS = 60;
      let minCalderaElev = craterBottom;
      for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2;
        const edgeElev = getElevation(
          vX + Math.cos(ang) * LAVA_RADIUS,
          vZ + Math.sin(ang) * LAVA_RADIUS
        );
        if (edgeElev < minCalderaElev) minCalderaElev = edgeElev;
      }

      // If any part of the crater's footprint is extremely low, a river has carved through the volcano.
      // We shouldn't place hovering lava or spotlights in the middle of a river gorge.
      if (minCalderaElev > 500) {
        // Lava disk - cylinder height is 15, so centering at minCalderaElev - 5 places
        // the top surface right at the caldera basin floor without breaching slopes.
        const lavaY = minCalderaElev - 5;
        volcanoCrater.y = minCalderaElev;
        const vElements = ModelAssembler.getStructure(
          'volcano_active_elements'
        );
        vElements.forEach((part) => {
          const mesh = new THREE.Mesh(part.geo, part.mat);
          mesh.position.set(
            vX + part.pos[0],
            lavaY + part.pos[1],
            vZ + part.pos[2]
          );
          mesh.rotation.set(...part.rot);
          if (part.scale) mesh.scale.set(...part.scale);
          group.add(mesh);
        });

        // Spot light pointing up to cast a glow on the crater walls, placed
        // slightly above the lava surface to avoid being buried
        volcanoAt = {x: vX, y: lavaY + 10, z: vZ};
        placeVolcanoGlow();
        group.userData.volcanoGlow = true;
      }
    }
  }

  const mesh = new THREE.Mesh(
    geometry,
    landMaterialAt(worldOffsetX, worldOffsetZ)
  );
  mesh.position.set(worldOffsetX, 0, worldOffsetZ);
  group.add(mesh);
  group.userData.land = mesh;

  // 1.5 Generate Water Plane
  if (hasWater) {
    const wSegments = Math.max(1, Math.floor(state.SEGMENTS / 4));
    let waterGeo;
    while (
      _waterGeometryPool.length > 0 &&
      _waterGeometryPool[_waterGeometryPool.length - 1].parameters
        .widthSegments !== wSegments
    ) {
      _waterGeometryPool.pop().dispose();
    }
    if (_waterGeometryPool.length > 0) {
      waterGeo = _waterGeometryPool.pop();
    } else {
      waterGeo = new THREE.PlaneGeometry(
        CHUNK_SIZE,
        CHUNK_SIZE,
        wSegments,
        wSegments
      );
      waterGeo.rotateX(-Math.PI / 2);
      waterGeo.setAttribute(
        'color',
        new THREE.BufferAttribute(
          new Float32Array(waterGeo.attributes.position.count * 3),
          3
        )
      );
      waterGeo.setAttribute(
        'flow',
        new THREE.BufferAttribute(
          new Float32Array(waterGeo.attributes.position.count * 3),
          3
        )
      );
    }
    waterGeo.userData = {unique: true, poolType: 'water'};

    waterGeo.attributes.position.array.set(workerData.buffers.waterPositions);
    waterGeo.attributes.color.array.set(workerData.buffers.waterColors);
    waterGeo.attributes.flow.array.set(workerData.buffers.waterFlow);
    waterGeo.attributes.flow.needsUpdate = true;

    waterGeo.attributes.position.needsUpdate = true;
    waterGeo.attributes.color.needsUpdate = true;
    waterGeo.computeBoundingBox();
    waterGeo.computeBoundingSphere();
    const waterMesh = new THREE.Mesh(waterGeo, waterMaterial);
    waterMesh.position.set(worldOffsetX, 0, worldOffsetZ);
    attachWaterDepthTexture(
      waterMesh,
      workerData.buffers.waterDepthRGBA,
      workerData.buffers.heightGrid,
      workerData.buffers.softWaterDepth,
      workerData.buffers.reefGrid
    );
    group.add(waterMesh);
    group.userData.water = waterMesh; // accessible for animation!
  }

  // 1.6 Dedicated group for procedural objects (trees, houses, etc.)
  // This allows for bulk toggling visibility via the debug menu.
  const objectsGroup = new THREE.Group();
  objectsGroup.position.set(-worldOffsetX, 0, -worldOffsetZ); // Counter-shift for children
  const emptyLODGroup = new THREE.Group();

  const objectsLOD = new THREE.LOD();
  objectsLOD.position.set(worldOffsetX, 0, worldOffsetZ); // Correct position for distance calculation
  objectsLOD.addLevel(objectsGroup, 0);

  // Cull small chunk-local props (houses, chimneys, doors, boats) beyond 4,200 units
  // while trees continue to render globally via GlobalInstanceManager without pop-in
  const maxPropLOD =
    state.manualPropLOD !== undefined
      ? state.manualPropLOD
      : typeof state.PROP_LOD_DISTANCE !== 'undefined'
        ? state.PROP_LOD_DISTANCE
        : 4200;
  const lodDistance =
    state.manualPropLOD !== undefined
      ? state.manualPropLOD
      : Math.min(
          state.RENDER_DISTANCE * CHUNK_SIZE - CHUNK_SIZE / 2,
          maxPropLOD
        );
  objectsLOD.addLevel(emptyLODGroup, lodDistance);
  objectsLOD.visible = state._enableObjects;

  group.add(objectsLOD);
  group.userData.objectsGroup = objectsLOD;

  // Trees, rocks and other small props arrive as instanceData, drawn by
  // GlobalInstanceManager; the rest are built per chunk below.
  const dummy = new THREE.Object3D();
  const meshProps = [];
  group.userData.meshProps = meshProps;
  const chunkInst = new ChunkInstancer(
    workerData.instanceData,
    worldOffsetX,
    worldOffsetZ
  );

  // 2.3b Generate Rock Arches (Unique instances)
  if (rockArchPositions.length > 0) {
    rockArchPositions.forEach((pos) => {
      const geos = createRockArchGeometries(rng);
      const mesh = new THREE.Mesh(geos.rock, rockMat);
      mesh.position.set(worldOffsetX + pos.x, pos.y, worldOffsetZ + pos.z);
      mesh.rotation.y = pos.rotY;

      // Store unique geometries so they can be disposed
      mesh.geometry.userData.unique = true;
      geos.grass.dispose(); // Unused in this variant

      group.add(mesh);
      meshProps.push(rockArchProp(pos, [mesh], geos.blocks, false));
    });
  }

  if (rockArchGrassPositions.length > 0) {
    rockArchGrassPositions.forEach((pos) => {
      const geos = createRockArchGeometries(rng);

      const rockMesh = new THREE.Mesh(geos.rock, rockMat);
      rockMesh.position.set(worldOffsetX + pos.x, pos.y, worldOffsetZ + pos.z);
      rockMesh.rotation.y = pos.rotY;
      rockMesh.geometry.userData.unique = true;

      const grassMesh = new THREE.Mesh(geos.grass, rockArchGrassMat);
      grassMesh.position.set(worldOffsetX + pos.x, pos.y, worldOffsetZ + pos.z);
      grassMesh.rotation.y = pos.rotY;
      grassMesh.geometry.userData.unique = true;

      group.add(rockMesh);
      group.add(grassMesh);
      meshProps.push(rockArchProp(pos, [rockMesh, grassMesh], geos.blocks));
    });
  }

  // Straw huts, barns, monasteries, castle ruins and windmills
  // arrive as instanceData too (collectStructures in terrain-gen.js), so they
  // can be knocked down (breakables.js).

  // 2.9 Generate Lighthouse
  if (lighthousePos) {
    const pos = lighthousePos;
    const structure = ModelAssembler.getStructure('lighthouse', pos.rotY || 0, {
      colorIndex: pos.colorIndex ?? 0,
    });
    const lighthouseGroup = new THREE.Group();

    structure.forEach((part) => {
      const mesh = new THREE.Mesh(part.geo, part.mat);
      mesh.position.set(...part.pos);
      mesh.rotation.set(...part.rot);
      if (part.scale) mesh.scale.set(...part.scale);
      lighthouseGroup.add(mesh);
    });

    lighthouseGroup.scale.set(2, 2, 2); // Scale lighthouse by 100% bigger (double size)
    lighthouseGroup.position.set(
      pos.x + worldOffsetX,
      pos.y,
      pos.z + worldOffsetZ
    );
    group.add(lighthouseGroup);

    // The tower topples like a giant tree and its light goes out; the
    // keeper's house falls down and the flagpole tips over
    const objs = lighthouseGroup.children;
    const objPart = (object, role) => ({type: 'obj', object, role});
    // The rock islet comes after the tower and never breaks; then the house
    const h = LIGHTHOUSE_TOWER_PARTS + 1;
    meshProps.push({
      kind: BREAKABLE.TREE,
      tag: 'lighthouse',
      parts: objs.slice(0, LIGHTHOUSE_TOWER_PARTS).map((o) => objPart(o)),
      onBreak: (g) => {
        const {lighthouseBeam: beam, lighthouseLight: light} = g.userData;
        if (beam) beam.visible = false;
        if (light) light.intensity = 0;
        g.userData.lighthouseBeam = null;
        g.userData.lighthouseLight = null;
      },
    });
    meshProps.push({
      kind: BREAKABLE.HOUSE,
      parts: [objPart(objs[h], 'fold'), objPart(objs[h + 1], 'fold')],
      rubble: 9,
    });
    meshProps.push({
      kind: BREAKABLE.TREE,
      parts: [objPart(objs[h + 2]), objPart(objs[h + 3])],
    });

    // Use persistent beam and light
    const beamHeight = 126; // Middle of lantern (63 * 2)

    if (pos.headland) {
      // A headland lighthouse: a beam of its own, and no spotlight (one is
      // plenty, at Montauk)
      const beam = new THREE.Mesh(lighthouseBeamGeo, lighthouseHeadlandBeamMat);
      beam.renderOrder = 2;
      beam.position.set(
        pos.x + worldOffsetX,
        pos.y + beamHeight,
        pos.z + worldOffsetZ
      );
      beam.rotation.order = 'YXZ';
      beam.rotation.y = pos.rotY;
      beam.rotation.x = 0.15;
      beam.scale.set(2, 2, 2);
      beam.visible = false;
      group.add(beam);
      group.userData.lighthouseBeam = beam;
      headlandLighthouseChunks.add(group);
    } else if (persistentLighthouseBeam) {
      persistentLighthouseBeam.position.set(
        pos.x + worldOffsetX,
        pos.y + beamHeight,
        pos.z + worldOffsetZ
      );
      // Yaw then tilt, so it dips the same whichever way it points
      persistentLighthouseBeam.rotation.order = 'YXZ';
      persistentLighthouseBeam.rotation.y = pos.rotY;
      persistentLighthouseBeam.rotation.x = 0.15; // Tilt slightly downward
      persistentLighthouseBeam.scale.set(2, 2, 2); // Scale beam to match
      persistentLighthouseBeam.visible = true;

      // Store in userData for game.js to animate!
      group.userData.lighthouseBeam = persistentLighthouseBeam;
    }

    if (persistentLighthouseLight && !pos.headland) {
      persistentLighthouseLight.position.set(
        pos.x + worldOffsetX,
        pos.y + beamHeight,
        pos.z + worldOffsetZ
      );
      persistentLighthouseLight.target.position.set(
        pos.x + worldOffsetX + Math.sin(pos.rotY) * 200,
        pos.y + beamHeight - 30,
        pos.z + worldOffsetZ + Math.cos(pos.rotY) * 200
      );
      persistentLighthouseLight.intensity = 0; // Controlled by animate loop (dayFactor)

      // Store in userData for game.js to animate!
      group.userData.lighthouseLight = persistentLighthouseLight;
      group.userData.lighthouseTarget = persistentLighthouseLight.target;
    }
  }

  // 2.95 Generate Piers
  if (pierPositions.length > 0) {
    const pierOff = new THREE.Vector3();
    pierPositions.forEach((pos) => {
      // The deck at its old height (1 above the shore), its posts down
      // into the sand and water
      dummy.position.set(pos.x, pos.y + 1 - PIER_DECK_TOP, pos.z);
      dummy.rotation.set(0, pos.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const deckType = pos.ell ? 'pierDeckL' : 'pierDeck';
      const deckIdx = chunkInst.addLocal(deckType, dummy.matrix);
      meshProps.push({
        kind: BREAKABLE.HOUSE,
        _deferredParts: [[deckType, deckIdx]],
      });

      // Pilings carrying the deck's outer posts on down to the bottom (and
      // the L's outer corner and arm end)
      const offsets = [
        [-6.6, 10.5],
        [6.6, 10.5],
        [-6.6, 31],
        [6.6, 31],
      ];
      if (pos.ell) offsets.push([6.6, 41.5], [-34.5, 31.5], [-34.5, 41.5]);
      offsets.forEach((off) => {
        pierOff
          .set(off[0], 1 - PIER_DECK_TOP - 5, off[1])
          .applyAxisAngle(yAxis, pos.rotY);
        dummy.position.set(
          pos.x + pierOff.x,
          pos.y + pierOff.y,
          pos.z + pierOff.z
        );
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        chunkInst.addLocal('pierPost', dummy.matrix);
      });
    });
  }

  // 2.955 Generate West Coast Highway
  // Spawn continuous geometric road segments that elevate into bridges over water/valleys.
  // The north-south highways run along z; the cross-country one (ROAD_EW)
  // along x, so below `along` is the coordinate a road runs along and
  // `across` the other (ChillFlightLogic.roadCenter).
  if (!isCustom) {
    const halfChunk = CHUNK_SIZE / 2;
    const activeRoads = [];
    for (let n = 0; n <= ChillFlightLogic.ROAD_LAST; n++) {
      const baseX =
        ChillFlightLogic.ROAD_BASE_X + n * ChillFlightLogic.ROAD_SPACING;
      if (
        baseX + 4000 >= worldOffsetX - halfChunk &&
        baseX - 4000 <= worldOffsetX + halfChunk
      ) {
        activeRoads.push(n);
      }
    }
    if (
      Math.abs(ChillFlightLogic.ROAD_EW_BASE_Z - worldOffsetZ) <
        4000 + halfChunk &&
      worldOffsetX + halfChunk > ChillFlightLogic.ROAD_EW_WEST &&
      worldOffsetX - halfChunk < ChillFlightLogic.ROAD_EW_END
    ) {
      activeRoads.push(ChillFlightLogic.ROAD_EW);
    }
    // The east coast highway, along its traced stretch
    const eastSpan = ChillFlightLogic.eastRoadSpan();
    if (
      eastSpan &&
      worldOffsetZ + halfChunk > eastSpan[0] - 1000 &&
      worldOffsetZ - halfChunk < eastSpan[1] + 1000
    ) {
      const ex = ChillFlightLogic.getRoadCenterX(
        Math.max(eastSpan[0], Math.min(eastSpan[1], worldOffsetZ)),
        ChillFlightLogic.ROAD_EAST
      );
      // It turns at most about 58 degrees off north-south (a slope of 1.6)
      if (Math.abs(ex - worldOffsetX) < halfChunk * 3 + 2000) {
        activeRoads.push(ChillFlightLogic.ROAD_EAST);
      }
    }
    // The north and south coast ones, between their T junctions
    const coastSpans = {};
    for (const coast of ChillFlightLogic.COAST_ROADS) {
      const span = ChillFlightLogic.coastRoadSpan(coast);
      coastSpans[coast] = span;
      if (
        !span ||
        worldOffsetX + halfChunk <= span[0] - 1000 ||
        worldOffsetX - halfChunk >= span[1] + 1000
      ) {
        continue;
      }
      const cz = ChillFlightLogic.roadCenter(
        coast,
        Math.max(span[0], Math.min(span[1], worldOffsetX))
      );
      if (Math.abs(cz - worldOffsetZ) < halfChunk * 3 + 2000) {
        activeRoads.push(coast);
      }
    }

    const roadSegments = [];
    activeRoads.forEach((n) => {
      const crossCountry = n === ChillFlightLogic.ROAD_EW;
      // The east coast one starts at a T junction on the cross-country one
      // (spanStart), and runs east of 0 longitude
      const east = n === ChillFlightLogic.ROAD_EAST;
      // The coast ones run along x like the cross-country one, from a T
      // junction on one north-south highway to another
      const coastSpan = coastSpans[n];
      const alongX = crossCountry || !!coastSpan;
      // Where along it a road that starts or ends at a T junction does
      const spanStart = east
        ? eastSpan[0]
        : coastSpan
          ? coastSpan[0]
          : -Infinity;
      const spanEnd = coastSpan ? coastSpan[1] : Infinity;
      const alongOffset = alongX ? worldOffsetX : worldOffsetZ;
      const acrossOffset = alongX ? worldOffsetZ : worldOffsetX;
      const bridgePositions = [];
      const sampleStep = BRIDGE_SEGMENT_LENGTH;

      // Ensure we have access to the constants
      const constants = {
        WATER_LEVEL,
        MOUNTAIN_LEVEL,
      };

      const margin = 900;
      const rawSamples = [];
      const ewEnd = ChillFlightLogic.ROAD_EW_END;
      const minHeight = WATER_LEVEL + 60;

      // The road's planned height and the terrain under it at world
      // `along` wa (its centre `across` at roadC)
      const sampleRoadHeight = (wa, roadC) => roadHeightAt(n, wa, roadC);

      for (
        let sampleA = -halfChunk - margin;
        sampleA <= halfChunk + margin;
        sampleA += sampleStep
      ) {
        const wa = alongOffset + sampleA + sampleStep / 2;
        const roadC = ChillFlightLogic.roadCenter(n, wa);
        if (!alongX && !east && roadC >= 0) continue;

        const {rawY, actualTerrainH} = sampleRoadHeight(wa, roadC);

        rawSamples.push({
          sampleA,
          wa,
          // The cross-country one's last segment reaches ROAD_EW_END,
          // where it's cut off (below)
          onRoute:
            wa + sampleStep > spanStart &&
            wa - sampleStep < spanEnd &&
            ChillFlightLogic.highwayRunsAt(
              n,
              crossCountry && wa - sampleStep < ewEnd
                ? Math.min(wa, ewEnd)
                : Math.min(spanEnd, Math.max(wa, spanStart)),
              simplex,
              constants
            ),
          localC: roadC - acrossOffset,
          rawY,
          actualTerrainH,
          // Under the deck of the other road where they meet
          junction: alongX
            ? atJunction(wa, roadC)
            : east && atEastJunction(roadC, wa),
        });
      }

      // Off-route stretches draw nothing, so skip grading their spans
      if (rawSamples.some((sample) => sample.onRoute)) {
        // 1. Identify elevated bridge spans over water / deep canyons
        const isBridgeSegment = new Uint8Array(rawSamples.length);
        for (let i = 0; i < rawSamples.length; i++) {
          isBridgeSegment[i] = isBridgeSample(rawSamples[i]) ? 1 : 0;
        }

        // Ground highway segments follow rawY directly to sit flush with the carved canyon floor
        const finalY = new Float32Array(rawSamples.length);
        for (let i = 0; i < rawSamples.length; i++) {
          finalY[i] = Math.max(
            rawSamples[i].rawY,
            rawSamples[i].actualTerrainH + 1.0
          );
        }

        // 2. Linearly grade elevated bridge spans between entry and exit abutments to remove jagged elevation changes
        let runStart = -1;
        for (let i = 0; i <= rawSamples.length; i++) {
          const isElevated = i < rawSamples.length && isBridgeSegment[i] === 1;
          if (isElevated && runStart === -1) {
            runStart = i;
          } else if (!isElevated && runStart !== -1) {
            const runEnd = i - 1;
            // A span that runs past the sampled window is followed out to
            // its real abutment, so every chunk grades it the same way and
            // the deck lines up at chunk edges.
            let before = 0;
            let after = 0;
            let yStart = finalY[runStart - 1];
            let yEnd = finalY[runEnd + 1];
            if (runStart === 0) {
              ({extra: before, y: yStart} = findAbutment(
                n,
                rawSamples[0].wa,
                -sampleStep
              ));
            }
            if (runEnd === rawSamples.length - 1) {
              ({extra: after, y: yEnd} = findAbutment(
                n,
                rawSamples[runEnd].wa,
                sampleStep
              ));
            }
            const spanLen = runEnd - runStart + 2 + before + after;
            for (let k = runStart; k <= runEnd; k++) {
              const t = (k - runStart + 1 + before) / spanLen;
              finalY[k] = Math.max(minHeight, yStart + (yEnd - yStart) * t);
              finalY[k] = Math.max(
                finalY[k],
                rawSamples[k].actualTerrainH + 1.0
              );
            }
            runStart = -1;
          }
        }

        // Slope down to the ground where the road stops short. Each sample
        // looks along the route itself (not just this chunk's window), so
        // neighbouring chunks agree on the deck's height.
        const rampSamples = Math.round(ROAD_END_RAMP / sampleStep);
        const runsAt = (wa) =>
          // The cross-country one carries on into Meadow Field's access
          // road, and the east coast one into the cross-country one
          (crossCountry && wa > ewEnd) ||
          // and the north coast one into the north-south ones at its ends
          wa < spanStart ||
          wa > spanEnd ||
          ChillFlightLogic.highwayRunsAt(n, wa, simplex, constants);
        for (let i = 0; i < rawSamples.length; i++) {
          if (!rawSamples[i].onRoute) continue;
          const wa = rawSamples[i].wa;
          for (let k = 1; k <= rampSamples; k++) {
            const dir = runsAt(wa + k * sampleStep)
              ? runsAt(wa - k * sampleStep)
                ? 0
                : -1
              : 1;
            if (!dir) continue;
            // The last sample on the route, where the deck meets the ground
            const endA = wa + (k - 1) * sampleStep * dir;
            const {actualTerrainH} = sampleRoadHeight(endA);
            const endY = Math.max(actualTerrainH, WATER_LEVEL) + 1.0;
            const t = (k - 1) / rampSamples;
            const ease = t * t * (3 - 2 * t);
            finalY[i] = Math.max(
              endY + (finalY[i] - endY) * ease,
              rawSamples[i].actualTerrainH + 1.0
            );
            break;
          }
        }

        // Level with the highway it meets at a T junction
        for (const t of ChillFlightLogic.roadTJunctions(n)) {
          if (Math.abs(t.along - alongOffset) > halfChunk + margin + 500) {
            continue;
          }
          const joinY = gradedDeckY(t.road, t.roadAlong);
          for (let i = 0; i < rawSamples.length; i++) {
            const d = Math.abs(rawSamples[i].wa - t.along);
            if (d >= T_JUNCTION_BLEND) continue;
            const u = d / T_JUNCTION_BLEND;
            const ease = u * u * (3 - 2 * u);
            finalY[i] = Math.max(
              joinY + (finalY[i] - joinY) * ease,
              rawSamples[i].actualTerrainH + 1.0
            );
          }
        }

        // Under the deck of a north-south highway it crosses (atJunction)
        for (let i = 0; i < rawSamples.length; i++) {
          if (rawSamples[i].junction) finalY[i] -= JUNCTION_DIP;
        }

        // The cross-country one's end is level with the start of Meadow
        // Field's access road, which carries on from it
        const endY = crossCountry ? meadowRoadStartY() : null;
        if (endY !== null) {
          for (let i = 0; i < rawSamples.length; i++) {
            if (rawSamples[i].wa > ewEnd - ChillFlightLogic.ROAD_WIDTH * 2) {
              finalY[i] = endY;
            }
          }
        }

        // 3. Assemble bridgePositions for this chunk
        for (let i = 0; i < rawSamples.length - 1; i++) {
          const curr = rawSamples[i];
          const next = rawSamples[i + 1];

          // Only keep segments whose center falls inside this chunk
          if (curr.sampleA < -halfChunk || curr.sampleA >= halfChunk) continue;
          if (curr.localC < -halfChunk || curr.localC >= halfChunk) continue;
          if (!curr.onRoute || !next.onRoute) continue;

          const needsPilings = finalY[i] - curr.actualTerrainH > 10;

          let a0 = curr.sampleA + sampleStep / 2;
          if (alongOffset + a0 < spanStart) a0 = spanStart - alongOffset;
          let a1 = curr.sampleA + sampleStep * 1.5;
          if (alongOffset + a1 > spanEnd) a1 = spanEnd - alongOffset;
          if (crossCountry && alongOffset + a1 > ewEnd) {
            a1 = ewEnd - alongOffset;
          }
          bridgePositions.push({
            x: alongX ? a0 : curr.localC,
            y: finalY[i],
            z: alongX ? curr.localC : a0,
            needsPilings: needsPilings,
            terrainH: curr.actualTerrainH,
            // No streetlights there, nor where a slip road joins
            junction:
              curr.junction ||
              next.junction ||
              ChillFlightLogic.isOnSlipRoad(
                (alongX ? a0 + a1 : curr.localC + next.localC) / 2 +
                  worldOffsetX,
                (alongX ? curr.localC + next.localC : a0 + a1) / 2 +
                  worldOffsetZ,
                ChillFlightLogic.ROAD_WIDTH + 4,
                simplex,
                constants
              ),
            nextPos: {
              x: alongX ? a1 : next.localC,
              y: finalY[i + 1],
              z: alongX ? next.localC : a1,
            },
          });
        }
      }

      // A segment's place along the road, counted from world 0, for piers
      // and streetlights at a steady cadence across chunks
      const segmentIndex = (pos) =>
        Math.round(
          (alongOffset +
            (alongX ? pos.x + pos.nextPos.x : pos.z + pos.nextPos.z) / 2) /
            BRIDGE_SEGMENT_LENGTH
        );

      // Out in the desert the road wears smoothly to packed dirt
      // (roadDirtAt); lane markings fade into the deck as the road leaves
      // the heartland or wears to dirt/frontier, and streetlights thin out
      // per segment rather than jumping at chunk edges.
      for (const pos of bridgePositions) {
        const mx = (pos.x + pos.nextPos.x) / 2 + worldOffsetX;
        const mz = (pos.z + pos.nextPos.z) / 2 + worldOffsetZ;
        const w = ChillFlightLogic.roadWeatherAt(mx, mz, simplex);
        const absAlong = Math.abs(crossCountry ? mx : mz);
        pos.dirt = w.dirt > 0.5;
        const bare = Math.max(
          THREE.MathUtils.smoothstep(w.dirt, 0, 0.55),
          THREE.MathUtils.smoothstep(w.alien, 0.1, ALIEN_PROPS_AT),
          THREE.MathUtils.smoothstep(absAlong, 46000, 50000)
        );
        pos.laneFade = Math.max(
          THREE.MathUtils.smoothstep(absAlong, 12000, 15000),
          bare
        );
        pos.centreLinesFade = Math.max(
          THREE.MathUtils.smoothstep(absAlong, 13500, 16000),
          bare
        );
        pos.centreDashFade = Math.max(
          1 - THREE.MathUtils.smoothstep(absAlong, 14500, 16500),
          THREE.MathUtils.smoothstep(w.dirt, 0, 0.15),
          bare
        );
        pos.slFreq =
          w.dirt > 0.15 || w.alien > ALIEN_PROPS_AT || absAlong > 50000
            ? 0
            : absAlong > 25000
              ? 16
              : absAlong > 15000
                ? 8
                : 4;
      }

      // The deck's centre line in world coordinates, for landing on the
      // road (sampleRoad)
      for (const pos of bridgePositions) {
        roadSegments.push({
          x0: pos.x + worldOffsetX,
          z0: pos.z + worldOffsetZ,
          y0: pos.y,
          x1: pos.nextPos.x + worldOffsetX,
          z1: pos.nextPos.z + worldOffsetZ,
          y1: pos.nextPos.y,
          // Raised sections have railings either side (below)
          rails: pos.needsPilings,
          dirt: pos.dirt,
        });
      }

      if (bridgePositions.length > 0) {
        // 1. Determine which segments need girders, railings, and piers
        bridgePositions.forEach((pos) => {
          if (pos.needsPilings) {
            const globalSegmentIndex = segmentIndex(pos);
            // Place major piers every 4 segments (120 units)
            pos.hasPier = Math.abs(globalSegmentIndex) % 4 === 0;
          } else {
            pos.hasPier = false;
          }
        });

        // Ensure short elevated bridge runs that missed the % 4 cadence still get at least one central pier
        let runStart = -1;
        for (let i = 0; i <= bridgePositions.length; i++) {
          const isElevated =
            i < bridgePositions.length && bridgePositions[i].needsPilings;
          if (isElevated && runStart === -1) {
            runStart = i;
          } else if (!isElevated && runStart !== -1) {
            let hasAnyPier = false;
            let maxClearanceIdx = runStart;
            let maxClearance = -1;
            for (let j = runStart; j < i; j++) {
              if (bridgePositions[j].hasPier) hasAnyPier = true;
              const cl = bridgePositions[j].y - bridgePositions[j].terrainH;
              if (cl > maxClearance) {
                maxClearance = cl;
                maxClearanceIdx = j;
              }
            }
            if (!hasAnyPier && maxClearance > 12) {
              bridgePositions[maxClearanceIdx].hasPier = true;
            }
            runStart = -1;
          }
        }

        const halfRoadW = ChillFlightLogic.ROAD_WIDTH + 1.4;
        // Whether a railing (placed by dummy, `length` long) runs onto
        // another road: any of its ends or middle inside another highway's
        // deck (this road's own centre is halfRoadW away, so it never
        // counts) or on a slip road
        const _railPoint = new THREE.Vector3();
        const railMeetsRoad = (rail, length) => {
          for (const t of [-0.5, 0, 0.5]) {
            _railPoint
              .set(0, 0, t * length)
              .applyQuaternion(rail.quaternion)
              .add(rail.position);
            const x = _railPoint.x + worldOffsetX;
            const z = _railPoint.z + worldOffsetZ;
            if (
              ChillFlightLogic.highwayDistance(x, z) <
                ChillFlightLogic.ROAD_WIDTH + 1 ||
              ChillFlightLogic.isOnSlipRoad(x, z, 1, simplex, constants)
            ) {
              return true;
            }
          }
          return false;
        };

        const currentVec = new THREE.Vector3();
        const nextVec = new THREE.Vector3();
        const midVec = new THREE.Vector3();
        const euler = new THREE.Euler();
        const decalPos = new THREE.Vector3();
        const forward = new THREE.Vector3();
        const lookTarget = new THREE.Vector3();

        bridgePositions.forEach((pos) => {
          currentVec.set(pos.x, pos.y, pos.z);
          nextVec.set(pos.nextPos.x, pos.nextPos.y, pos.nextPos.z);

          // Calculate center of the edge and the exact distance
          midVec.copy(currentVec).lerp(nextVec, 0.5);
          const dist = currentVec.distanceTo(nextVec);
          const mx = midVec.x + worldOffsetX;
          const mz = midVec.z + worldOffsetZ;

          // 1. Deck (paper-thin, for all segments)
          dummy.position.copy(midVec);
          dummy.lookAt(nextVec);
          // Extract just the yaw from the deck's rotation for pilings & lamps
          euler.setFromQuaternion(dummy.quaternion, 'YXZ');
          const yaw = euler.y;
          // A little longer than the segment, so no seam shows where the
          // road bends over a rise
          dummy.scale.set(1, 1, (dist + 1) / BRIDGE_SEGMENT_LENGTH);
          dummy.updateMatrix();
          chunkInst.addLocal(
            'highwayDeck',
            dummy.matrix,
            roadAsphaltAt(mx, mz)
          );

          // No markings in the box where it crosses another highway
          const inBox = inCrossingBox(mx, mz, alongX, sampleStep / 2);
          if (!inBox) {
            const zScale = dist / BRIDGE_SEGMENT_LENGTH;
            if (pos.laneFade < 1) {
              dummy.scale.set(1, 1, zScale);
              dummy.updateMatrix();
              chunkInst.addLocal(
                'roadLaneDashes',
                dummy.matrix,
                roadPaintAt(ROAD_PAINT.white, mx, mz, pos.laneFade)
              );
            }
            if (pos.centreLinesFade < 1) {
              dummy.scale.set(1, 1, zScale);
              dummy.updateMatrix();
              chunkInst.addLocal(
                'roadCentreLines',
                dummy.matrix,
                roadPaintAt(ROAD_PAINT.yellow, mx, mz, pos.centreLinesFade)
              );
            }
            if (pos.centreDashFade < 1) {
              dummy.scale.set(1, 1, zScale);
              dummy.updateMatrix();
              chunkInst.addLocal(
                'roadCentreDash',
                dummy.matrix,
                roadPaintAt(ROAD_PAINT.yellow, mx, mz, pos.centreDashFade)
              );
            }
            if (pos.laneFade < 1) {
              const edgeColor = roadPaintAt(
                ROAD_PAINT.white,
                mx,
                mz,
                pos.laneFade
              );
              [-1, 1].forEach((side) => {
                dummy.position.copy(midVec);
                dummy.lookAt(nextVec);
                dummy.translateX(side * ROAD_EDGE_LINE_X);
                if (
                  ChillFlightLogic.isOnSlipRoad(
                    dummy.position.x + worldOffsetX,
                    dummy.position.z + worldOffsetZ,
                    1,
                    simplex,
                    constants
                  )
                ) {
                  return;
                }
                dummy.scale.set(1, 1, zScale);
                dummy.updateMatrix();
                chunkInst.addLocal('roadEdgeLine', dummy.matrix, edgeColor);
              });
            }
          }

          // 2. Box Girder & Railings (only for elevated bridge segments)
          if (pos.needsPilings) {
            dummy.position.copy(midVec);
            dummy.lookAt(nextVec);
            dummy.scale.set(1, 1, dist / BRIDGE_SEGMENT_LENGTH);
            dummy.updateMatrix();
            chunkInst.addLocal('bridgeGirder', dummy.matrix);

            // Railings - one on each side, sitting flush on top of deck
            // (+0.75). None where another road joins or crosses: under the
            // other road's deck at a junction, or across the mouth where a
            // road or slip road leaves this one
            if (!pos.junction) {
              const railColor = roadRailAt(mx, mz);
              [-halfRoadW, halfRoadW].forEach((xOff) => {
                dummy.position.copy(midVec);
                dummy.lookAt(nextVec);
                dummy.translateX(xOff);
                dummy.translateY(2.05);
                if (railMeetsRoad(dummy, dist)) return;
                dummy.scale.set(1, 1, dist / BRIDGE_SEGMENT_LENGTH);
                dummy.updateMatrix();
                chunkInst.addLocal('bridgeRail', dummy.matrix, railColor);
              });
            }
          }

          // 3. Viaduct Piers (every 120 units on elevated sections)
          if (pos.hasPier) {
            const targetGroundY = Math.max(WATER_LEVEL, pos.terrainH);
            const seatY = midVec.y - 7.0;
            const shaftHeight = Math.max(0, seatY - targetGroundY);

            // Hammerhead pier cap (sits flush under deck)
            dummy.position.set(midVec.x, midVec.y, midVec.z);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            chunkInst.addLocal('bridgePierCap', dummy.matrix);

            // Faceted pylon shaft (stretches from pier cap seat down to ground/water)
            dummy.position.set(midVec.x, seatY, midVec.z);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(1, shaftHeight, 1);
            dummy.updateMatrix();
            const shaftIdx = chunkInst.addLocal(
              'bridgePierShaft',
              dummy.matrix
            );

            // Foundation footing (anchored into ground/water)
            dummy.position.set(midVec.x, targetGroundY + 1.5, midVec.z);
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            const footingIdx = chunkInst.addLocal(
              'bridgePierFooting',
              dummy.matrix
            );

            // The shaft and footing crumble when hit; the cap stays up
            // under the deck, which stays up too
            if (shaftHeight > 0) {
              meshProps.push({
                kind: BREAKABLE.HOUSE,
                _deferredParts: [
                  ['bridgePierShaft', shaftIdx, 'fold'],
                  ['bridgePierFooting', footingIdx, 'rubble'],
                ],
                rubble: 20,
              });
            }
          }

          // Streetlights
          if (pos.slFreq > 0 && !pos.junction) {
            const globalSegmentIndex = segmentIndex(pos);

            if (Math.abs(globalSegmentIndex) % pos.slFreq === 0) {
              const isLeftSide =
                Math.floor(Math.abs(globalSegmentIndex) / pos.slFreq) % 2 === 0;

              const sideOff = isLeftSide ? halfRoadW - 0.5 : -halfRoadW + 0.5;
              const slYaw = isLeftSide ? yaw + Math.PI : yaw;

              const dxSl = sideOff * Math.cos(yaw);
              const dzSl = -sideOff * Math.sin(yaw);

              dummy.position.set(midVec.x + dxSl, midVec.y, midVec.z + dzSl);
              dummy.rotation.set(0, slYaw, 0);
              dummy.scale.set(1, 1, 1);
              dummy.updateMatrix();
              const poleIdx = chunkInst.addLocal(
                'streetlightPole',
                dummy.matrix
              );
              const armIdx = chunkInst.addLocal('streetlightArm', dummy.matrix);
              const bulbIdx = chunkInst.addLocal(
                'streetlightBulb',
                dummy.matrix
              );

              // Decal on the road under the bulb (1.2 above deck to avoid Z-fighting)
              decalPos.set(
                midVec.x + dxSl + 17 * Math.cos(slYaw),
                midVec.y + 1.2,
                midVec.z + dzSl - 17 * Math.sin(slYaw)
              );
              forward.subVectors(nextVec, midVec).normalize();
              dummy.position.copy(decalPos);
              dummy.lookAt(lookTarget.copy(decalPos).add(forward));
              dummy.scale.set(1.5, 1, 1.5);
              dummy.updateMatrix();
              const decalIdx = chunkInst.addLocal(
                'streetlightDecal',
                dummy.matrix
              );
              meshProps.push({
                kind: BREAKABLE.TREE,
                _deferredParts: [
                  ['streetlightPole', poleIdx],
                  ['streetlightArm', armIdx],
                  ['streetlightBulb', bulbIdx],
                  ['streetlightDecal', decalIdx],
                ],
              });
            }
          }
        });
      }
    }); // End activeRoads.forEach
    addSlipRoads(chunkInst, roadSegments, worldOffsetX, worldOffsetZ);
    if (roadSegments.length > 0) group.userData.roadSegments = roadSegments;
  }

  // 2.96 Generate Campfires (logs and flame drawn at CAMPFIRE_SCALE, in
  // keeping with the tent and the lean-to shelters beside some of them)
  if (campfirePositions.length > 0) {
    const logInst = getInstancedMesh(
      fireLogGeo,
      fireLogMat,
      campfirePositions.length * 3
    );
    const coreInst = getInstancedMesh(
      fireCoreGeo,
      fireMat,
      campfirePositions.length
    );
    const smokeInst = getInstancedMesh(
      smokeGeo,
      smokeMat,
      campfirePositions.length * 5
    ); // 5 particles per fire community
    const glowInst = getInstancedMesh(
      streetlightDecalGeo,
      fireGlowMat,
      campfirePositions.length
    );
    const numTentColors = tentGeos.length;
    const tentCounts = Array(numTentColors).fill(0);
    const tentColorIndices = []; // Maps index to colorIndex

    campfirePositions.forEach((pos, index) => {
      // Deterministic color selection using seed-based RNG
      const colorIdx = Math.floor(rng() * numTentColors);
      tentColorIndices[index] = colorIdx;
      tentCounts[colorIdx]++;
    });

    const tentInsts = [];
    const currentComboIndices = Array(numTentColors).fill(0);

    for (let i = 0; i < numTentColors; i++) {
      if (tentCounts[i] > 0) {
        tentInsts[i] = getInstancedMesh(tentGeos[i], tentMat, tentCounts[i]);
        tentInsts[i].position.set(worldOffsetX, 0, worldOffsetZ);
        objectsGroup.add(tentInsts[i]);
      }
    }

    campfirePositions.forEach((pos, index) => {
      const structure = ModelAssembler.getStructure('campfire', pos.rotY || 0);
      structure.forEach((part, pIdx) => {
        dummy.position.set(
          pos.x + part.pos[0] * CAMPFIRE_SCALE,
          pos.y + part.pos[1] * CAMPFIRE_SCALE,
          pos.z + part.pos[2] * CAMPFIRE_SCALE
        );
        dummy.rotation.order = part.order || 'XYZ';
        dummy.rotation.set(...part.rot);
        dummy.scale.setScalar(CAMPFIRE_SCALE);
        dummy.updateMatrix();

        if (part.geo === fireLogGeo) {
          logInst.setMatrixAt(index * 3 + pIdx, dummy.matrix);
        } else if (part.geo === fireCoreGeo) {
          coreInst.setMatrixAt(index, dummy.matrix);
        }
      });

      const fire = [0, 1, 2].map((i) => ({
        type: 'fireLog',
        mesh: logInst,
        index: index * 3 + i,
      }));
      fire.push({type: 'fireCore', mesh: coreInst, index});
      fire.push({type: 'fireGlow', mesh: glowInst, index});

      // The pool of firelight, laid on the slope of the ground around it
      const gx = worldOffsetX + pos.x;
      const gz = worldOffsetZ + pos.z;
      const slopeX =
        (getElevation(gx + 10, gz) - getElevation(gx - 10, gz)) / 20;
      const slopeZ =
        (getElevation(gx, gz + 10) - getElevation(gx, gz - 10)) / 20;
      dummy.position.set(pos.x, pos.y + 1, pos.z);
      dummy.quaternion.setFromUnitVectors(
        _up.set(0, 1, 0),
        _glowNormal.set(-slopeX, 1, -slopeZ).normalize()
      );
      dummy.scale.set(2, 1, 2);
      dummy.updateMatrix();
      glowInst.setMatrixAt(index, dummy.matrix);
      for (let i = 0; i < 5; i++) {
        fire.push({type: 'fireSmoke', mesh: smokeInst, index: index * 5 + i});
      }
      meshProps.push({kind: BREAKABLE.SMALL, parts: fire});

      // Smoke community
      dummy.position.set(pos.x, pos.y + 5, pos.z);
      dummy.scale.set(1, 1, 1);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      for (let i = 0; i < 5; i++) {
        smokeInst.setMatrixAt(index * 5 + i, dummy.matrix);
      }

      // Tent community (kept off the side where a trailer is parked)
      let angle = rng() * Math.PI * 2;
      if (pos.trailerAngle !== undefined) {
        // The trailer stands at -(sin, cos) of trailerAngle from the
        // fire, which is this angle in the tent's (cos, sin) terms
        const toTrailer = Math.PI / 2 - pos.trailerAngle + Math.PI;
        const d = Math.atan2(
          Math.sin(angle - toTrailer),
          Math.cos(angle - toTrailer)
        );
        if (Math.abs(d) < Math.PI / 2) angle += Math.PI;
      }
      const dist = 12 + rng() * 4;
      const tentX = pos.x + Math.cos(angle) * dist;
      const tentZ = pos.z + Math.sin(angle) * dist;
      const tentY = getElevation(worldOffsetX + tentX, worldOffsetZ + tentZ);

      dummy.position.set(tentX, tentY, tentZ);
      dummy.rotation.set(0, angle, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();

      const colorIdx = tentColorIndices[index];
      const instIdx = currentComboIndices[colorIdx]++;
      tentInsts[colorIdx].setMatrixAt(instIdx, dummy.matrix);

      meshProps.push({
        kind: BREAKABLE.TREE,
        parts: [
          {type: 'tent' + colorIdx, mesh: tentInsts[colorIdx], index: instIdx},
        ],
      });
    });

    logInst.position.set(worldOffsetX, 0, worldOffsetZ);
    coreInst.position.set(worldOffsetX, 0, worldOffsetZ);
    smokeInst.position.set(worldOffsetX, 0, worldOffsetZ);
    glowInst.position.set(worldOffsetX, 0, worldOffsetZ);
    objectsGroup.add(glowInst);
    objectsGroup.add(logInst);
    objectsGroup.add(coreInst);
    objectsGroup.add(smokeInst);

    group.userData.campfires = coreInst;
    group.userData.campfireSmoke = smokeInst;
  }

  // 2.97 Generate Chimney Smoke
  if (chimneySmokePositions.length > 0) {
    const chimneySmokeInst = getInstancedMesh(
      smokeGeo,
      whiteSmokeMat,
      chimneySmokePositions.length * 4
    );

    chimneySmokePositions.forEach((pos, index) => {
      dummy.position.set(pos.x, pos.y, pos.z);
      dummy.scale.set(1, 1, 1);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      for (let i = 0; i < 4; i++) {
        chimneySmokeInst.setMatrixAt(index * 4 + i, dummy.matrix);
      }
    });

    chimneySmokeInst.position.set(worldOffsetX, 0, worldOffsetZ);
    objectsGroup.add(chimneySmokeInst);

    group.userData.chimneySmoke = chimneySmokeInst;
  }

  // 2.98 Generate Sailboats
  let watercraftGroup = null;
  if (sailboatPositions.length > 0 || pirateShipPositions.length > 0) {
    // Not drawn past 6,000 units, where they stop animating too
    // (flight-camera.js); sails are a couple of pixels by then
    watercraftGroup = new THREE.Group();
    watercraftGroup.position.set(-worldOffsetX, 0, -worldOffsetZ);
    const watercraftLOD = new THREE.LOD();
    watercraftLOD.position.set(worldOffsetX, 0, worldOffsetZ);
    watercraftLOD.addLevel(watercraftGroup, 0);
    watercraftLOD.addLevel(new THREE.Group(), WATERCRAFT_DRAW_DISTANCE);
    watercraftLOD.visible = state._enableObjects;
    group.add(watercraftLOD);
    group.userData.watercraftGroup = watercraftLOD;
  }

  if (sailboatPositions.length > 0) {
    const numBoatColors = boatHullPalette.length;
    const boatCounts = Array(numBoatColors).fill(0);
    const boatColorIndices = [];

    sailboatPositions.forEach((pos, index) => {
      const colorIdx =
        (pos.bodyId !== undefined
          ? pos.bodyId
          : Math.floor(rng() * numBoatColors)) % numBoatColors;
      boatColorIndices[index] = colorIdx;
      boatCounts[colorIdx]++;
    });

    const hullInsts = [];
    const currentComboIndices = Array(numBoatColors).fill(0);
    const boatInstIndices = [];

    for (let i = 0; i < numBoatColors; i++) {
      if (boatCounts[i] > 0) {
        hullInsts[i] = getInstancedMesh(
          boatHullGeo,
          boatHullPalette[i],
          boatCounts[i]
        );
        hullInsts[i].position.set(worldOffsetX, 0, worldOffsetZ);
        watercraftGroup.add(hullInsts[i]);
      }
    }

    const rimInst = getInstancedMesh(
      boatRimFoamGeo,
      boatRimMat,
      sailboatPositions.length
    );
    const deckInst = getInstancedMesh(
      boatDeckGeo,
      boatDeckMat,
      sailboatPositions.length
    );
    const mastInst = getInstancedMesh(
      boatMastGeo,
      woodMat,
      sailboatPositions.length
    );
    const boomInst = getInstancedMesh(
      boatBoomGeo,
      woodMat,
      sailboatPositions.length
    );
    const sailInst = getInstancedMesh(
      boatSailGeo,
      boatSailMat,
      sailboatPositions.length
    );
    const sailboatReflectionInst = getInstancedMesh(
      sailboatReflectionGeo,
      reflectionMat,
      sailboatPositions.length
    );
    // Moored boats (sails down) are mirrored by their own mesh, only made
    // where a chunk has one; each boat shows in one of the two
    // (pos.moored, read by the boat animation in flight-camera.js)
    sailboatPositions.forEach((pos) => {
      pos.moored =
        pos.marina ||
        sailboatMoored(worldOffsetX + pos.x, worldOffsetZ + pos.z);
    });
    const anyMoored = sailboatPositions.some((pos) => pos.moored);
    const mooredReflectionInst = anyMoored
      ? getInstancedMesh(
          sailboatMooredReflectionGeo,
          reflectionMat,
          sailboatPositions.length
        )
      : null;

    sailboatPositions.forEach((pos, index) => {
      dummy.position.set(pos.x, pos.y, pos.z);
      dummy.rotation.set(0, pos.rotY, 0);
      dummy.scale.set(1.8, 1.8, 1.8);
      dummy.updateMatrix();

      const colorIdx = boatColorIndices[index];
      const instIdx = currentComboIndices[colorIdx]++;
      boatInstIndices[index] = instIdx;
      hullInsts[colorIdx].setMatrixAt(instIdx, dummy.matrix);

      rimInst.setMatrixAt(index, dummy.matrix);
      deckInst.setMatrixAt(index, dummy.matrix);
      mastInst.setMatrixAt(index, dummy.matrix);
      boomInst.setMatrixAt(index, dummy.matrix);
      const moored = pos.moored;
      sailInst.setMatrixAt(
        index,
        moored
          ? _furledSail.multiplyMatrices(dummy.matrix, SAIL_FURL)
          : dummy.matrix
      );

      // Initialize reflection matrix with Y-flipped scale
      dummy.scale.set(1.8, -1.8, 1.8);
      dummy.updateMatrix();
      sailboatReflectionInst.setMatrixAt(
        index,
        moored ? _NO_BOAT : dummy.matrix
      );
      if (mooredReflectionInst)
        mooredReflectionInst.setMatrixAt(
          index,
          moored ? dummy.matrix : _NO_BOAT
        );
    });

    rimInst.position.set(worldOffsetX, 0, worldOffsetZ);
    deckInst.position.set(worldOffsetX, 0, worldOffsetZ);
    mastInst.position.set(worldOffsetX, 0, worldOffsetZ);
    boomInst.position.set(worldOffsetX, 0, worldOffsetZ);
    sailInst.position.set(worldOffsetX, 0, worldOffsetZ);
    sailboatReflectionInst.position.set(worldOffsetX, 0, worldOffsetZ);
    if (mooredReflectionInst) {
      mooredReflectionInst.position.set(worldOffsetX, 0, worldOffsetZ);
      mooredReflectionInst.instanceMatrix.needsUpdate = true;
      watercraftGroup.add(mooredReflectionInst);
    }
    watercraftGroup.add(
      rimInst,
      deckInst,
      mastInst,
      boomInst,
      sailInst,
      sailboatReflectionInst
    );

    // Performance optimization: When boats are outside the 2,000-unit dynamic animation
    // radius, per-frame matrix recalculations and buffer re-uploads are paused.
    // Marking needsUpdate = true once upon creation guarantees their static resting matrices
    // are uploaded to the GPU on first render so they remain visible from any distance.
    rimInst.instanceMatrix.needsUpdate = true;
    deckInst.instanceMatrix.needsUpdate = true;
    mastInst.instanceMatrix.needsUpdate = true;
    boomInst.instanceMatrix.needsUpdate = true;
    sailInst.instanceMatrix.needsUpdate = true;
    sailboatReflectionInst.instanceMatrix.needsUpdate = true;
    hullInsts.forEach((h) => {
      if (h) h.instanceMatrix.needsUpdate = true;
    });

    group.userData.sailboatPositions = sailboatPositions;
    group.userData.boatHulls = hullInsts;
    group.userData.boatColorIndices = boatColorIndices;
    group.userData.boatInstIndices = boatInstIndices;
    group.userData.boatMasts = mastInst;
    group.userData.boatSails = sailInst;
    group.userData.boatRims = rimInst;
    group.userData.boatDecks = deckInst;
    group.userData.boatBooms = boomInst;
    group.userData.boatReflections = sailboatReflectionInst;
    group.userData.boatMooredReflections = mooredReflectionInst;
  }

  // 3.5 Pirate Ships: one mesh per look the chunk's ships use (null for the
  // others), and one for its reflections, each with a slot for every ship of
  // the chunk, by its index. A ship is drawn only in its own look's mesh;
  // the others keep a zero matrix there.
  if (pirateShipPositions.length > 0) {
    const n = pirateShipPositions.length;
    for (const pos of pirateShipPositions)
      pos.bodyId = (pos.bodyId || 0) % pirateShipGeos.length;
    const used = new Set(pirateShipPositions.map((pos) => pos.bodyId));
    const meshes = (geos, mat) =>
      geos.map((geo, look) => {
        if (!used.has(look)) return null;
        const inst = getInstancedMesh(geo, mat, n);
        inst.position.set(worldOffsetX, 0, worldOffsetZ);
        watercraftGroup.add(inst);
        return inst;
      });
    const ships = meshes(pirateShipGeos, pirateShipMat);
    const reflections = meshes(pirateShipReflectionGeos, reflectionMat);
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const place = (list, pos, index) =>
      list.forEach((inst, look) => {
        if (inst)
          inst.setMatrixAt(index, look === pos.bodyId ? dummy.matrix : zero);
      });
    pirateShipPositions.forEach((pos, index) => {
      dummy.position.set(pos.x, pos.y, pos.z);
      dummy.rotation.set(0, pos.rotY, 0);
      dummy.scale.set(2.5, 2.5, 2.5);
      dummy.updateMatrix();
      place(ships, pos, index);
      // Reflection: the same, flipped about the water
      dummy.scale.set(2.5, -2.5, 2.5);
      dummy.updateMatrix();
      place(reflections, pos, index);
    });
    // Past 2,000 units the patrols stop moving (flight-camera.js), so these
    // resting matrices are what's drawn until then
    for (const inst of [...ships, ...reflections])
      if (inst) inst.instanceMatrix.needsUpdate = true;
    group.userData.pirateShipPositions = pirateShipPositions;
    group.userData.pirateShips = ships;
    group.userData.pirateReflections = reflections;
  }

  // 4. Generate Birds (plain JS state records rendered via global InstancedMesh pool in birds.js)
  group.userData.birds = [];
  // This chunk's own geese may still be flying as strays from when it last
  // unloaded; they're replaced by its new flock
  const chunkKey = `${chunkX},${chunkZ}`;
  const strays = strayBirds.userData.birds;
  for (let i = strays.length - 1; i >= 0; i--) {
    if (strays[i].sourceKey === chunkKey) {
      strays.splice(i, 1);
    }
  }

  if (ChillFlightLogic.TRAFFIC_PARAM !== false) {
    for (const bData of workerData.chunkProps.birds) {
      group.userData.birds.push(
        Object.assign({}, bData, {
          rigIndex: getBirdRigIndex(bData.type, bData.variant),
          visible: false,
        })
      );
    }
  }

  if (group.userData.birds.length > 0) {
    birdChunks.add(group);
  }

  // Casting shadows: everything but water, smoke, beams, decals and what
  // can't show one (road paint flat on the deck, mirrored boats under the
  // water, waterline foam): each that casts is another draw in the shadow pass
  const castsNoShadow = (child) => {
    if (child.userData.noShadow || child.material?.userData?.noShadow) {
      return true;
    }
    if (child.material === reflectionMat || child.material === boatRimMat)
      return true;
    return false;
  };
  group.traverse((child) => {
    if (child.isMesh || child.isInstancedMesh) {
      if (child.material.userData.isWater) {
        child.receiveShadow = true;
      } else if (castsNoShadow(child)) {
        child.castShadow = false;
        child.receiveShadow = true;
      } else if (
        child.material !== smokeMat &&
        child.material !== whiteSmokeMat &&
        child.material !== fireMat &&
        child.material !== lighthouseBeamMat &&
        child.material !== lighthouseHeadlandBeamMat &&
        child.geometry !== streetlightDecalGeo
      ) {
        child.castShadow = true;
        child.receiveShadow = true;
      } else {
        child.receiveShadow = true;
      }
    }
  });

  group.userData.counts = {
    ...workerData.chunkProps.counts,
    houses: workerData.chunkProps.counts?.houses ?? 0,
    lighthouses: lighthousePos ? 1 : 0,
    castles: workerData.chunkProps.counts?.castles ?? 0,
    windmills: workerData.chunkProps.counts?.windmills ?? 0,
    campfires: campfirePositions.length,
    boats: sailboatPositions.length,
    pirateships: pirateShipPositions.length,
    piers: pierPositions.length,
    birds: group.userData.birds.length,
    chimneys: chimneySmokePositions.length,
  };

  if (sailboatPositions.length > 0 || pirateShipPositions.length > 0) {
    watercraftChunks.add(group);
  }

  group.userData.instanceData = chunkInst.finish(meshProps);
  group.userData.breakables = workerData.breakables || null;
  group.userData.breakwaters = workerData.breakwaters?.length
    ? workerData.breakwaters
    : null;
  group.userData.ramps = workerData.ramps?.length ? workerData.ramps : null;
  enableChunkInstanceCulling(group);
  scene.add(group);
  group.updateMatrixWorld(true);
  const dynamicBeam = group.userData.lighthouseBeam;
  const dynamicTarget = group.userData.lighthouseTarget;
  const dynamicLight = group.userData.lighthouseLight;
  group.traverse((obj) => {
    if (obj !== dynamicBeam && obj !== dynamicTarget && obj !== dynamicLight) {
      obj.matrixAutoUpdate = false;
    }
  });
  // Nothing in it moves from here on (but a lighthouse's sweeping beam), so
  // updateSceneMatrices (scene-culling.js) can skip it
  group.userData.staticMatrices = !dynamicBeam;
  return group;
}

// The highway deck (or an airport's access road) under (x, z), if there is
// one: fills out.height (the top of the deck) and out.slopeX / out.slopeZ
// (rise per unit along x and z, as sampleGround does) and returns true. The deck sits a few units above the
// terrain (and well above it on bridges), so planes land on this rather than
// the ground beneath it (flight-physics.js).
// The height of the ground as drawn at (x, z), read off the loaded chunk's
// mesh: like sampleGround's, about ten times cheaper (and including what the
// mesh leaves out of the elevation, as where it's sunk out of the way). Where
// no chunk is loaded, the elevation it would be built from.
export function drawnGroundHeight(x, z) {
  const cx = Math.round(x / CHUNK_SIZE);
  const cz = Math.round(z / CHUNK_SIZE);
  const data = chunks.get(`${cx},${cz}`)?.userData;
  if (!data?.terrainPositions) return getElevation(x, z);
  const segments = data.terrainSegments;
  const gx = ((x - cx * CHUNK_SIZE) / CHUNK_SIZE + 0.5) * segments;
  const gz = ((z - cz * CHUNK_SIZE) / CHUNK_SIZE + 0.5) * segments;
  const ix = THREE.MathUtils.clamp(Math.floor(gx), 0, segments - 1);
  const iz = THREE.MathUtils.clamp(Math.floor(gz), 0, segments - 1);
  const u = gx - ix;
  const v = gz - iz;
  const row = segments + 1;
  const heights = data.terrainPositions;
  const at = (iz * row + ix) * 3 + 1;
  const b = heights[at + row * 3];
  const d = heights[at + 3];
  // Two triangles, split along b-d (see sampleGround)
  if (u + v <= 1) {
    const a = heights[at];
    return a + (d - a) * u + (b - a) * v;
  }
  const c = heights[at + row * 3 + 3];
  return c + (b - c) * (1 - u) + (d - c) * (1 - v);
}

/** Whether the land at (x, z) is there yet (drawnGroundHeight gives the
 *  smooth land until it is). */
export function isGroundDrawn(x, z) {
  const cx = Math.round(x / CHUNK_SIZE);
  const cz = Math.round(z / CHUNK_SIZE);
  return Boolean(chunks.get(`${cx},${cz}`)?.userData.terrainPositions);
}

// The terrain's colour at the grid point nearest (x, z), into out (a
// THREE.Color). False where no chunk is loaded.
export function sampleGroundColor(x, z, out) {
  const cx = Math.round(x / CHUNK_SIZE);
  const cz = Math.round(z / CHUNK_SIZE);
  const data = chunks.get(`${cx},${cz}`)?.userData;
  if (!data?.terrainColors) return false;
  const segments = data.terrainSegments;
  const step = CHUNK_SIZE / segments;
  const grid = (v, c) =>
    THREE.MathUtils.clamp(
      Math.round((v - c * CHUNK_SIZE + CHUNK_SIZE / 2) / step),
      0,
      segments
    );
  const i = (grid(z, cz) * (segments + 1) + grid(x, cx)) * 3;
  const colors = data.terrainColors;
  out.setRGB(colors[i], colors[i + 1], colors[i + 2]);
  return true;
}

// The top of a rock breakwater over (x, z), or -Infinity: they're solid
// ground to drive on and fly over (breakwater-logic.js)
export function breakwaterTop(x, z) {
  const cx = Math.round(x / CHUNK_SIZE);
  const cz = Math.round(z / CHUNK_SIZE);
  let top = -Infinity;
  // A breakwater can run a little past its own chunk
  for (let i = cx - 1; i <= cx + 1; i++) {
    for (let j = cz - 1; j <= cz + 1; j++) {
      const pieces = chunks.get(`${i},${j}`)?.userData.breakwaters;
      if (pieces) top = Math.max(top, breakwaterTopIn(pieces, x, z));
    }
  }
  return top;
}

// The wooden jump ramps (ramp-logic.js) in the chunks around (x, z): a
// ramp stands within its own chunk, but may reach a little past it
function rampsNear(x, z, fn) {
  const cx = Math.round(x / CHUNK_SIZE);
  const cz = Math.round(z / CHUNK_SIZE);
  for (let i = cx - 1; i <= cx + 1; i++) {
    for (let j = cz - 1; j <= cz + 1; j++) {
      const list = chunks.get(`${i},${j}`)?.userData.ramps;
      if (list && fn(list)) return true;
    }
  }
  return false;
}

// The top of a jump ramp's deck over (x, z), or -Infinity: solid ground to
// land a plane on and keep clear of
export function rampTop(x, z) {
  let top = -Infinity;
  rampsNear(x, z, (list) => {
    top = Math.max(top, rampTopIn(list, x, z));
  });
  return top;
}

// The ramp deck a buggy with its tyres at y would drive on at (x, z), or
// -Infinity (one far above it is a wall: rampBlocks)
export function rampDeck(x, z, y) {
  let top = -Infinity;
  rampsNear(x, z, (list) => {
    top = Math.max(top, rampDeckIn(list, x, z, y));
  });
  return top;
}

// Whether a jump ramp's side or tall end stops a buggy at (x, z), its
// tyres at y
export function rampBlocks(x, z, y, prevX, prevZ) {
  return rampsNear(x, z, (list) => rampBlocksIn(list, x, z, y, prevX, prevZ));
}

// Whether moving from (prevX, prevZ) to (x, z) crossed a ramp's low front edge
export function rampEntered(prevX, prevZ, x, z, y) {
  return rampsNear(x, z, (list) => rampEnteredIn(list, prevX, prevZ, x, z, y));
}

const _roadSampleState = {found: false, bestDist: Infinity, bestInside: false};

export function sampleRoad(x, z, out, vehicleY = null) {
  out.loose = false; // (deep gravel: the rally track)
  const cx = Math.round(x / CHUNK_SIZE);
  const cz = Math.round(z / CHUNK_SIZE);
  _roadSampleState.found = false;
  _roadSampleState.bestDist = Infinity;
  _roadSampleState.bestInside = false;

  // Segments can reach a little past their own chunk, so check its neighbours
  for (let i = cx - 1; i <= cx + 1; i++) {
    for (let j = cz - 1; j <= cz + 1; j++) {
      const segments = chunks.get(`${i},${j}`)?.userData.roadSegments;
      if (!segments) continue;
      for (const seg of segments) {
        ChillFlightLogic.sampleRoadSegment(
          seg,
          x,
          z,
          out,
          vehicleY,
          _roadSampleState
        );
      }
    }
  }
  // And the airports' access roads, which run straight along x
  const roads = ChillFlightLogic.ACCESS_ROADS;
  for (let i = 0; i < roads.length; i++) {
    const r = roads[i];
    if (Math.abs(z - r.z) > ChillFlightLogic.ACCESS_ROAD_WIDTH + 1) continue;
    if (x < r.minX || x > r.maxX) continue;
    const ends = ChillFlightLogic.accessRoadEnds(i, simplex, {
      WATER_LEVEL,
      MOUNTAIN_LEVEL,
    });
    if (!ends?.built) continue;
    const height = ChillFlightLogic.accessRoadDeck(r, ends, x);
    const slopeX =
      (ChillFlightLogic.accessRoadDeck(r, ends, x + 1) -
        ChillFlightLogic.accessRoadDeck(r, ends, x - 1)) /
      2;
    const slopeZ = 0;

    if (vehicleY !== null) {
      const dist = Math.abs(height - vehicleY);
      if (_roadSampleState.found && dist >= _roadSampleState.bestDist) continue;
      _roadSampleState.bestDist = dist;
    } else {
      if (_roadSampleState.found && height <= out.height) continue;
    }

    out.height = height;
    out.slopeX = slopeX;
    out.slopeZ = slopeZ;
    out.normalX = 0;
    out.normalZ = 1;
    out.across = z - r.z;
    out.halfWidth = ChillFlightLogic.ACCESS_ROAD_WIDTH;
    out.rails = false;
    out.dirt = false;
    _roadSampleState.found = true;
  }
  // And the race tracks (track-logic.js), kerbs, shoulders and all
  const track = ChillFlightLogic.raceTrackNear(x, z);
  const on =
    track && onTrack(track, x, z, track.half + track.curb + track.shoulder + 1);
  const fall = on ? trackEdge(track, on) : 0;
  if (
    on &&
    (!_roadSampleState.found ||
      (vehicleY === null
        ? on.y > out.height
        : Math.abs(on.y - vehicleY) < _roadSampleState.bestDist))
  ) {
    out.height = on.y;
    out.slopeX = on.slope * on.tx - fall * on.tz;
    out.slopeZ = on.slope * on.tz + fall * on.tx;
    out.normalX = -on.tz;
    out.normalZ = on.tx;
    out.across = on.across;
    out.halfWidth = track.half + track.curb;
    out.rails = false;
    out.dirt = track.dirt;
    out.loose = track.dirt;
    _roadSampleState.found = true;
  }
  return _roadSampleState.found;
}

// Chunk props are pooled instanced meshes created with culling off (a reused
// mesh's automatic bounds would be stale), so every chunk's props were drawn
// every frame, in the main view and the shadow map, even when off-screen.
// Once a chunk is built, give each mesh a sphere around its own instances
// (houses, boats and piers usually fill a small part of the chunk, and a
// whole-chunk sphere let half of these draws through), padded for what
// moves after the build: boats drift up to ~30 units and chimney and
// campfire smoke rises ~150 in the vertex shader.
const CHUNK_INSTANCE_CULL_MARGIN = 160;

function enableChunkInstanceCulling(group) {
  group.traverse((object) => {
    if (object.isInstancedMesh) {
      object.boundingSphere = null; // recomputed from this chunk's instances
      object.computeBoundingSphere();
      object.boundingSphere.radius += CHUNK_INSTANCE_CULL_MARGIN;
      object.frustumCulled = true;
    }
  });
}

// Whether all land needs the full code (for the mushroom trip), and whether the
// plane's and the lighthouse's lamps are lit (volcanoGlowLent: the train's)
let specialLight = false;
let planeLamp = false;
let lighthouseLamp = false;

// Whether a lamp at (lampX, lampZ) may reach the chunk with its middle at (x, z)
const reaches = (lamp, lampX, lampZ, x, z) =>
  Math.hypot(x - lampX, z - lampZ) < lamp.distance + CHUNK_SIZE;
function isNearLamp(x, z) {
  const {x: planeX, z: planeZ} = planeGroup.position;
  if (planeLamp && reaches(headlight, planeX, planeZ, x, z)) return true;
  if (volcanoGlowLent) {
    const {position} = volcanoGlow;
    if (reaches(volcanoGlow, position.x, position.z, x, z)) return true;
  }
  if (!lighthouseLamp) return false;
  const lamp = persistentLighthouseLight;
  return reaches(lamp, lamp.position.x, lamp.position.z, x, z);
}

// Whether everything in a sphere (in the world) is out of the shadow map's
// reach, with room to spare: the map may move before the next check
const SHADOW_REACH_MARGIN = 200;
const _seenBySun = new THREE.Vector3();
function isOutOfShadowMap(center, radius) {
  const {matrixWorldInverse, right} = dirLight.shadow.camera;
  _seenBySun.copy(center).applyMatrix4(matrixWorldInverse);
  return (
    Math.max(Math.abs(_seenBySun.x), Math.abs(_seenBySun.y)) >
    right + radius + SHADOW_REACH_MARGIN
  );
}

const _landMiddle = new THREE.Vector3();
function updateLandMaterial(land) {
  const {x, z} = land.position;
  let material = landMaterialAt(x, z);
  if (material === plainTerrainMaterial) {
    if (!land.geometry.boundingSphere) land.geometry.computeBoundingSphere();
    const {center, radius} = land.geometry.boundingSphere;
    _landMiddle.addVectors(center, land.position);
    if (isOutOfShadowMap(_landMiddle, radius)) {
      material = unshadedTerrainMaterial;
    }
  }
  // (?perf=test puts other materials on the land for a moment)
  if (land.userData.picked === material) return;
  land.userData.picked = material;
  land.material = material;
}

// The land's material for the chunk with its middle at (x, z)
function landMaterialAt(x, z) {
  const half = CHUNK_SIZE / 2;
  const plain =
    !specialLight &&
    !isNearLamp(x, z) &&
    x + half < 42000 && // the eastern alien lands' basalt
    z + half < 7500 && // the desert
    Math.hypot(x + 5000, z - 5000) > 1700; // the volcano's glow
  return plain ? plainTerrainMaterial : terrainMaterial;
}

// Each frame; lampsLit is whether the plane's are
export function updateLandMaterials(lampsLit) {
  const {x: breathe, y: sheen} = terrainUniforms.uTripGround.value;
  planeLamp = lampsLit;
  lighthouseLamp = persistentLighthouseLight?.intensity > 0;
  specialLight = breathe > 0 || sheen > 0 || hooks.perfTest?.oldWay === 'land';
  // (The volcano's glow points straight up, past any props, and the train's
  // headlight lies along its track, so the water does without them)
  updateWaterMaterials(planeLamp || lighthouseLamp);
  for (const chunk of chunks.values()) {
    if (chunk.userData.land) updateLandMaterial(chunk.userData.land);
  }
}

// For the loading screen's warm-up: every prop's shader, as the first iceberg or
// mushroom may come into view long after, and the one water changes over to. The
// stand-in's material is kept, or its shader would be thrown away
let otherWater = null;
hooks.warmUps.push(async (at) => {
  const meshes = [];
  const add = (mesh) => {
    mesh.receiveShadow = true;
    mesh.position.copy(at);
    scene.add(mesh);
    meshes.push(mesh);
  };
  const added = new Set();
  for (const {mat, geo, useColor} of globalInstancer.types.values()) {
    const key = `${mat.uuid}${useColor}`;
    if (added.has(key)) continue;
    added.add(key);
    add(createTreeInstancedMesh(weldModel(geo, mat), mat, 1, useColor));
  }
  if (dayWater.size && !otherWater) {
    otherWater = waterMaterial.clone();
    otherWater.onBeforeCompile = waterMaterial.onBeforeCompile;
    if ('BY_DAY' in waterMaterial.defines) delete otherWater.defines.BY_DAY;
    else otherWater.defines.BY_DAY = '';
    add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), otherWater));
  }
  return () => {
    scene.remove(...meshes);
    for (const mesh of meshes) mesh.dispose?.();
  };
});

// For the loading screen's warm-up (hooks.warmUps): all three, so none compiles
// in flight, at dusk or at the desert's edge
hooks.warmUps.push(async (at) => {
  const chunk = [...chunks.values()].find((c) => c.userData.land);
  if (!chunk) return null;
  const meshes = [
    terrainMaterial,
    plainTerrainMaterial,
    unshadedTerrainMaterial,
  ].map((material) => {
    const mesh = new THREE.Mesh(chunk.userData.land.geometry, material);
    mesh.receiveShadow = true;
    mesh.position.copy(at);
    scene.add(mesh);
    return mesh;
  });
  return () => scene.remove(...meshes);
});

function disposeChunkGroup(group, key, poolGeometries = true) {
  const instancedMeshesToRelease = [];
  group.traverse((child) => {
    if (child.isInstancedMesh) {
      instancedMeshesToRelease.push(child);
    }
    if (child.isMesh || child.isInstancedMesh) {
      if (child.geometry && child.geometry.userData.unique) {
        if (child.geometry.userData.poolType === 'terrain') {
          if (
            poolGeometries &&
            _terrainGeometryPool.length < 25 &&
            child.geometry.parameters &&
            child.geometry.parameters.widthSegments === state.SEGMENTS
          ) {
            _terrainGeometryPool.push(child.geometry);
          } else {
            disposeTerrainGeometry(child.geometry);
          }
        } else if (child.geometry.userData.poolType === 'water') {
          const wSegments = Math.max(1, Math.floor(state.SEGMENTS / 4));
          if (
            poolGeometries &&
            _waterGeometryPool.length < 25 &&
            child.geometry.parameters &&
            child.geometry.parameters.widthSegments === wSegments
          ) {
            _waterGeometryPool.push(child.geometry);
          } else {
            child.geometry.dispose();
          }
        } else {
          child.geometry.dispose();
        }
      }
    }
  });

  while (group.children.length > 0) {
    group.remove(group.children[0]);
  }

  for (let i = 0; i < instancedMeshesToRelease.length; i++) {
    const m = instancedMeshesToRelease[i];
    if (poolGeometries) {
      releaseInstancedMesh(m);
    } else {
      m.userData = {};
      if (m.parent) m.parent.remove(m);
      if (m.dispose) m.dispose();
    }
  }
  group.userData.terrainColors = null;
  group.userData.terrainPositions = null;
  group.userData.worldPosition = null;
  group.userData.instanceData = null;
  group.userData.breakables = null;
  group.userData.breakIndex = null;
  group.userData.breakBroken = null;
  group.userData.breakwaters = null;
  group.userData.ramps = null;
  group.userData.meshProps = null;
  group.userData.objectsGroup = null;
  group.userData.watercraftGroup = null;
  group.userData.streetlightMeshes = null;
  group.userData.campfires = null;
  group.userData.campfireSmoke = null;
  group.userData.chimneySmoke = null;
  group.userData.lighthouseBeam = null;
  group.userData.lighthouseLight = null;
  group.userData.lighthouseTarget = null;
  disposeWaterDepthTexture(group.userData.water);
  group.userData.water = null;
  group.userData.sailboatPositions = null;
  group.userData.boatHulls = null;
  group.userData.boatColorIndices = null;
  group.userData.boatInstIndices = null;
  group.userData.boatMasts = null;
  group.userData.boatSails = null;
  group.userData.boatRims = null;
  group.userData.boatDecks = null;
  group.userData.boatBooms = null;
  group.userData.boatReflections = null;
  group.userData.boatMooredReflections = null;
  group.userData.pirateShipPositions = null;
  group.userData.pirateShips = null;
  group.userData.pirateReflections = null;
  group.userData.birds = null;
  group.userData.counts = null;
  group.userData.rockArch = null;
  group.userData.roadSegments = null;
  group.userData.waterfallStreamSegments = null;
  if (group.userData.volcanoGlow) {
    volcanoAt = null;
    placeVolcanoGlow();
    group.userData.volcanoGlow = false;
  }

  scene.remove(group);
  chunks.delete(key);
  hooks.onChunkDispose?.(group);
  watercraftChunks.delete(group);
  waterfallFeet.delete(group);
  birdChunks.delete(group);
  headlandLighthouseChunks.delete(group);
  workerChunkRequests.delete(key);
  workerChunkResults.delete(key);
  if (key === '5,2') {
    if (persistentLighthouseLight) persistentLighthouseLight.intensity = 0;
    if (persistentLighthouseBeam) persistentLighthouseBeam.visible = false;
  }
}

const MAX_FLIGHT_EVICTIONS_PER_FRAME = 4;
let _lastUpdateChunkX = NaN;
let _lastUpdateChunkZ = NaN;
let _lastUpdateRenderDist = NaN;
let _lastPriorityFwdX = 0;
let _lastPriorityFwdZ = -1;
let _hasPendingEvictions = false;
const _fwdTemp = new THREE.Vector3();

const anchorAtCamera = () =>
  typeof window !== 'undefined' &&
  (state.isFreeCamera ||
    (state.cameraMode === 'cinematic' && state.camFrame === 'world-track'));

function getChunkAnchor() {
  return anchorAtCamera() ? getCameraWorldPosition() : planeGroup.position;
}

function evictOutOfRangeChunks(
  currentChunkX,
  currentChunkZ,
  renderDistance,
  maxEvict
) {
  let evicted = 0;
  let moreRemain = false;
  for (const [key, group] of chunks) {
    const cx = group.userData.chunkX;
    const cz = group.userData.chunkZ;
    if (
      Math.abs(cx - currentChunkX) > renderDistance + 1 ||
      Math.abs(cz - currentChunkZ) > renderDistance + 1
    ) {
      if (evicted >= maxEvict) {
        moreRemain = true;
        break;
      }
      // Migratory V-geese fly on as strays rather than vanishing mid-sky
      if (group.userData.birds) {
        for (const bird of group.userData.birds) {
          if (bird.type !== 'goose' || bird.homeRoost) continue;
          bird.sourceKey = key;
          strayBirds.userData.birds.push(bird);
        }
      }
      disposeChunkGroup(group, key, true);
      if (
        typeof window !== 'undefined' &&
        terrainWorkerManager &&
        terrainWorkerManager.isSupported
      ) {
        terrainWorkerManager.cancelJob(cx, cz);
      }
      evicted++;
    }
  }
  return {evicted, moreRemain};
}

export function clearAllChunks() {
  for (const [key, group] of [...chunks.entries()]) {
    disposeChunkGroup(group, key, false);
  }
  while (_terrainGeometryPool.length > 0) {
    disposeTerrainGeometry(_terrainGeometryPool.pop());
  }
  while (_waterGeometryPool.length > 0) _waterGeometryPool.pop().dispose();
  while (_waterMaterialPool.length > 0) {
    const mat = _waterMaterialPool.pop();
    if (mat.userData?.depthUniforms?.uDepthTex) {
      mat.userData.depthUniforms.uDepthTex.value = null;
    }
    dayWater.delete(mat);
    mat.dispose();
  }
  clearInstancedMeshPool();
  while (strayBirds.children.length > 0) {
    strayBirds.remove(strayBirds.children[0]);
  }
  if (strayBirds.userData.birds) strayBirds.userData.birds.length = 0;
  _lastUpdateChunkX = NaN;
  _lastUpdateChunkZ = NaN;
  _lastUpdateRenderDist = NaN;
  _hasPendingEvictions = false;
  clearChunkQueue();
  clearElevationCache();
  roadHeightCache.clear();
  abutmentCache.clear();
  globalInstancer.clear();
  hooks.syncGrassPreset?.();
}

// While the first land loads (or a warp's, all at once), the workers get their
// next few pieces ahead of time
const JOBS_EACH_LOADING = 4;
function setWorkerPace() {
  const loading =
    (state.isPaused && !state.isIntroTransitionActive) || state.fastChunkDrain;
  terrainWorkerManager?.setJobsEach(loading ? JOBS_EACH_LOADING : 1);
}

export function updateChunks() {
  setWorkerPace();
  const anchor = getChunkAnchor();
  const currentChunkX = Math.round(anchor.x / CHUNK_SIZE);
  const currentChunkZ = Math.round(anchor.z / CHUNK_SIZE);
  const renderDistance = state.RENDER_DISTANCE;

  // Compute forward horizontal unit vector for directional priority
  let fwdX = 0;
  let fwdZ = -1;
  if (anchorAtCamera()) camera.getWorldDirection(_fwdTemp);
  else _fwdTemp.set(0, 0, -1).applyQuaternion(planeGroup.quaternion);
  const fwdLen = Math.hypot(_fwdTemp.x, _fwdTemp.z);
  if (fwdLen > 0.001) {
    fwdX = _fwdTemp.x / fwdLen;
    fwdZ = _fwdTemp.z / fwdLen;
  }

  const gridMoved =
    currentChunkX !== _lastUpdateChunkX ||
    currentChunkZ !== _lastUpdateChunkZ ||
    renderDistance !== _lastUpdateRenderDist;

  // Within the same chunk cell, no new chunks enter or leave range. Only
  // refresh worker priorities if chunks are still queued and heading turned.
  if (!gridMoved) {
    if (
      state.chunkQueue.length > 0 &&
      fwdX * _lastPriorityFwdX + fwdZ * _lastPriorityFwdZ < 0.985
    ) {
      _lastPriorityFwdX = fwdX;
      _lastPriorityFwdZ = fwdZ;
      const computeChunkPriority = (cx, cz) => {
        const dx = cx - currentChunkX;
        const dz = cz - currentChunkZ;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.001) return 1000;
        const dot = (dx * fwdX + dz * fwdZ) / dist;
        return -dist * 10 + dot * 25;
      };
      if (
        typeof window !== 'undefined' &&
        terrainWorkerManager &&
        terrainWorkerManager.isSupported
      ) {
        terrainWorkerManager.updatePriorities(computeChunkPriority);
      }
      for (let i = 0; i < state.chunkQueue.length; i++) {
        const item = state.chunkQueue[i];
        item.priority = computeChunkPriority(item.cx, item.cz);
      }
      state.chunkQueue.sort((a, b) => a.priority - b.priority);
    }
    return;
  }

  const isTeleportOrPaused =
    state.isPaused ||
    Number.isNaN(_lastUpdateChunkX) ||
    renderDistance !== _lastUpdateRenderDist ||
    Math.abs(currentChunkX - _lastUpdateChunkX) > 2 ||
    Math.abs(currentChunkZ - _lastUpdateChunkZ) > 2;

  _lastUpdateChunkX = currentChunkX;
  _lastUpdateChunkZ = currentChunkZ;
  _lastUpdateRenderDist = renderDistance;
  _lastPriorityFwdX = fwdX;
  _lastPriorityFwdZ = fwdZ;

  const computeChunkPriority = (cx, cz) => {
    const dx = cx - currentChunkX;
    const dz = cz - currentChunkZ;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.001) return 1000;
    const dot = (dx * fwdX + dz * fwdZ) / dist; // -1 to 1
    // Prioritize closer chunks, with forward chunks heavily favored
    return -dist * 10 + dot * 25;
  };

  const hasWorkers =
    typeof window !== 'undefined' &&
    terrainWorkerManager &&
    terrainWorkerManager.isSupported;

  // Prune existing queued chunks beyond renderDistance + 2 first so cancelled
  // jobs never race with newly prioritized work.
  const maxQueueDistSq = (renderDistance + 2) * (renderDistance + 2);
  const prunedQueue = [];
  for (let i = 0; i < state.chunkQueue.length; i++) {
    const item = state.chunkQueue[i];
    const dx = item.cx - currentChunkX;
    const dz = item.cz - currentChunkZ;
    const dSq = dx * dx + dz * dz;
    if (dSq <= maxQueueDistSq) {
      item.distSq = dSq;
      item.priority = computeChunkPriority(item.cx, item.cz);
      prunedQueue.push(item);
    } else {
      chunkQueueSet.delete(item.key);
      workerChunkRequests.delete(item.key);
      workerChunkResults.delete(item.key);
      workerChunkFailed.delete(item.key);
      if (hasWorkers) {
        terrainWorkerManager.cancelJob(item.cx, item.cz);
      }
    }
  }
  state.chunkQueue = prunedQueue;

  // Update dynamic priorities for surviving worker jobs
  if (hasWorkers) {
    terrainWorkerManager.updatePriorities(computeChunkPriority);
  }

  const missingChunks = [];
  for (let x = -renderDistance; x <= renderDistance; x++) {
    for (let z = -renderDistance; z <= renderDistance; z++) {
      const distSq = x * x + z * z;
      if (distSq > maxQueueDistSq) continue;
      const cx = currentChunkX + x;
      const cz = currentChunkZ + z;
      const key = `${cx},${cz}`;
      if (!chunks.has(key) && !chunkQueueSet.has(key)) {
        const priority = computeChunkPriority(cx, cz);
        missingChunks.push({
          cx,
          cz,
          key,
          priority,
          distSq,
        });
        chunkQueueSet.add(key);
      }
    }
  }

  // Sort missing chunks ascending by priority; dispatch to workers highest
  // priority first so idle workers grab the plane's chunk and forward chunks.
  missingChunks.sort((a, b) => a.priority - b.priority);
  if (hasWorkers) {
    for (let i = missingChunks.length - 1; i >= 0; i--) {
      const item = missingChunks[i];
      queueWorkerChunk(item.cx, item.cz, item.key, item.priority);
    }
  }
  state.chunkQueue.push(...missingChunks);
  // Sort ascending by priority so popping from the end yields the highest priority chunk
  state.chunkQueue.sort((a, b) => a.priority - b.priority);

  const {evicted, moreRemain} = evictOutOfRangeChunks(
    currentChunkX,
    currentChunkZ,
    renderDistance,
    isTeleportOrPaused ? Infinity : MAX_FLIGHT_EVICTIONS_PER_FRAME
  );
  _hasPendingEvictions = moreRemain;

  if (evicted > 0) globalInstancer.requestRebuildSoon();
}

// A queued chunk is ready to build once its worker result has arrived. It is
// built on the main thread (much slower) only when workers are unavailable or
// its worker job failed.
function isChunkReady(key) {
  return (
    workerChunkResults.has(key) ||
    workerChunkFailed.has(key) ||
    !terrainWorkerManager.isSupported
  );
}

// Whether a chunk is so far off that its props can turn up a moment late
function isFarChunk({cx, cz}) {
  if (state.isWarmingUp) return false;
  const {x, z} = getChunkAnchor();
  return Math.hypot(cx - x / CHUNK_SIZE, cz - z / CHUNK_SIZE) > 4;
}

// In flight, far land waits its turn, so that no frame does two heavy things:
// not while the props' tiles catch up with the plane's new chunk (rebuildAll),
// nor right after a frame that built some. At the draw distance nobody sees it
// come a few frames later
const FAR_WAIT_MS = 500; // at most, for the tiles
let _farWaitFrom = 0;
let _builtLastFrame = false;
function mustFarWait(now) {
  if (state.isPaused || state.isWarmingUp || state.fastChunkDrain) return false;
  if (!globalInstancer._isCatchingUp) {
    _farWaitFrom = 0;
    return _builtLastFrame;
  }
  _farWaitFrom ||= now;
  return _builtLastFrame || now - _farWaitFrom < FAR_WAIT_MS;
}

// Builds ready chunks, highest priority first, until budgetMs is used up
// (while loading, always at least one per frame, so it never stalls).
export function processChunkQueue(budgetMs = 4) {
  setWorkerPace();
  const start = performance.now();
  if (_hasPendingEvictions) {
    const anchor = getChunkAnchor();
    const cx = Math.round(anchor.x / CHUNK_SIZE);
    const cz = Math.round(anchor.z / CHUNK_SIZE);
    const {evicted, moreRemain} = evictOutOfRangeChunks(
      cx,
      cz,
      state.RENDER_DISTANCE,
      MAX_FLIGHT_EVICTIONS_PER_FRAME
    );
    _hasPendingEvictions = moreRemain;
    if (evicted > 0) globalInstancer.requestRebuildSoon();
  }
  const farWaits = mustFarWait(start);
  _builtLastFrame = false;
  if (state.chunkQueue.length === 0) return 1.0;

  while (state.chunkQueue.length > 0) {
    let itemIdx = -1;
    for (let i = state.chunkQueue.length - 1; i >= 0; i--) {
      if (isChunkReady(state.chunkQueue[i].key)) {
        itemIdx = i;
        break;
      }
    }
    if (itemIdx === -1) break;
    if (farWaits && isFarChunk(state.chunkQueue[itemIdx])) break;

    const item = state.chunkQueue.splice(itemIdx, 1)[0];
    chunkQueueSet.delete(item.key);
    const workerData = workerChunkResults.get(item.key) || null;
    workerChunkResults.delete(item.key);
    workerChunkFailed.delete(item.key);

    if (!chunks.has(item.key)) {
      _builtLastFrame = true;
      chunks.set(item.key, generateChunk(item.cx, item.cz, workerData));
      if (isFarChunk(item)) globalInstancer.requestRebuildSoon();
      else globalInstancer.requestRebuild();
    }

    if (performance.now() - start >= budgetMs) break;
  }

  return getChunkLoadingProgress();
}

export function getChunkLoadingProgress() {
  const totalChunks = chunks.size + state.chunkQueue.length;
  if (totalChunks === 0) return 1.0;
  return chunks.size / totalChunks;
}
export function toggleProceduralObjects(enabled, syncUrl = true) {
  state._enableObjects = enabled;
  ChillFlightLogic.setShowObjects(enabled);
  strayBirds.visible = enabled;

  // Update all existing chunks
  chunks.forEach((group) => {
    if (group.userData.objectsGroup) {
      group.userData.objectsGroup.visible = enabled;
    }
    if (group.userData.watercraftGroup) {
      group.userData.watercraftGroup.visible = enabled;
    }
    if (group.userData.streetlightMeshes) {
      for (const m of group.userData.streetlightMeshes) m.visible = enabled;
    }
  });

  globalInstancer.requestRebuild();

  // Update debug menu UI if it exists
  const toggle = document.getElementById('debug-objects-toggle');
  if (toggle) toggle.checked = enabled;

  if (syncUrl && typeof window !== 'undefined') {
    if (!enabled) {
      updateUrlParams({objects: 'none'});
    } else {
      updateUrlParams({}, ['objects']);
    }
  }
}

// Global expose
