// --- KNOCKING PROPS OVER ---
// Trees, cacti, snowmen, streetlights, tents, towers and the lighthouse
// topple, buildings fall apart, boulders and rock arches come down in
// blocks, piers in planks, icebergs and ice floes crack into floating chunks,
// and sailboats roll over and sink, when the plane or the buggy runs into
// them, a friend's too in multiplayer: each player's game
// runs the same hit test for the friends it shows, and the world is the same
// from the seed, so nothing is sent over the network. Bridges, waterfalls
// and the ghost ship never break.
//
// The terrain worker lists each chunk's breakable props and the instances
// drawing them (InstanceCollector.breakables in terrain-gen.js); props built
// per chunk are listed in its userData.meshProps, and the airports' in
// standaloneProps (terrain-chunks.js). A hit stops drawing those (hidePart)
// and draws copies here, in one instanced mesh per model (or a copy of a
// whole object), that fall over and stay down. Wrecks are kept for the
// session, so a chunk loaded again shows them where they fell.
import * as THREE from 'three';
import {scene} from './scene.js';
import {state} from './state.js';
import {hooks} from './hooks.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {
  BASE_FLIGHT_SPEED,
  CHUNK_SIZE,
  WATER_LEVEL,
  createMaterial,
} from './constants.js';
import {
  animationUniforms,
  chunks,
  CRYSTAL_SPIRES,
  getElevation,
  houseTintMat,
  icebergMat,
  penguinStillMats,
  penguinWaddlePose,
  SAIL_FURL,
  watercraftChunks,
  windmillBladesStillMat,
} from './terrain-geometry.js';
import {BREAKABLE} from './terrain-gen.js';
import {Achievements} from './achievements.js';
import {
  createDebrisMesh,
  debrisTypes,
  globalInstancer,
  hideInstance,
  sampleGroundColor,
} from './terrain-chunks.js';
import {standaloneProps} from './airports.js';
import {getCameraWorldPosition} from './sky.js';
import {activePlaneType, planeGroup} from './airplane.js';
import {
  STONE_WALL_HALF_WIDTH,
  STONE_WALL_HEIGHT,
  STONE_WALL_RUINED_HEIGHT,
} from './farm-models.js';
import {buildingMat} from './building-models.js';
import {
  playBarnChaffBurst,
  playBoatGlug,
  playBoneClatter,
  playCactusSquish,
  playCampfireBurst,
  playCorkPop,
  playElectricZap,
  playFerrisWheelCrash,
  playLighthouseShatter,
  playLookoutFlare,
  playMushroomBoing,
  playOrnamentChime,
  playPenguinSplash,
  playPlankDomino,
  playShatter,
  playSheepBaa,
  playSmash,
  playSnowmanPop,
  playStoneWallSmash,
  playTentPop,
  playTinCanClatter,
  playWaterDeluge,
  playWaterTowerBurst,
  playWindmillWhirl,
  playWindpumpTwang,
} from './sfx-events.js';
import {smashHaptic} from './haptics.js';
import {recordPropCrashStrain} from './crash.js';
import {slowBuggy} from './buggy.js';
import {
  LEAF,
  NEEDLE,
  PETAL,
  bubbleRing,
  cloudBurst,
  leafBurst,
  propPuffs,
  sparkBurst,
  sporeBurst,
  waterDeluge,
  waterJet,
} from './particles.js';
import {startTrip} from './mushroom-trip.js';
import {startRush} from './crystal-rush.js';
import {forEachPeerVehicle} from './multiplayer.js';
import {
  BREAK,
  closestOnSegment,
  registerEmitter,
  restAngle,
  shouldScareSheep,
  speedKept,
  stepBouncingDebris,
  stepEmitters,
  stepFlareArc,
  stepFlying,
  stepFold,
  stepParachuteFlutter,
  stepRunawayWheel,
  stepSheepPunt,
  stepSink,
  stepTopple,
  sweptHit,
  sweptWallHit,
  toppleAhead,
  touchesMushroom,
  wingSweptHit,
} from './breakables-logic.js';

// Spatial grid cell for looking up a chunk's props (units)
const CELL = 64;
// The buggy's centre above its position (which is where its wheels touch)
const BUGGY_CENTER = 2;
// Animation and physics constants shared from breakables-logic.js:
// - GRAVITY: gravity on bits of house (units/s², about 2 g)
// - HOP_TIME, HOP_HEIGHT, DIVE_TIME, DIVE_OUT, DIVE_DEPTH: penguin scatter timings
const {DIVE_DEPTH, DIVE_OUT, DIVE_TIME, GRAVITY, HOP_HEIGHT, HOP_TIME} = BREAK;
// How fast bits of house fly off (units/s), at most
const FLING_MAX = 35;
// Rubble blocks thrown out of each kind of building, by its first part
const RUBBLE = {
  houseBody: BREAK.RUBBLE.house,
  houseAdobeBody: BREAK.RUBBLE.house,
  twoStoryBody: BREAK.RUBBLE.two_story_house,
  twoStoryAdobeBody: BREAK.RUBBLE.two_story_house,
  strawHutBody: BREAK.RUBBLE.straw_hut,
  iceHutBody: 5,
  barnBody: BREAK.RUBBLE.barn,
  timberBarnBody: BREAK.RUBBLE.barn,
  hayBarnBody: BREAK.RUBBLE.barn,
  monasteryBody: BREAK.RUBBLE.monastery,
  castleRuins: BREAK.RUBBLE.castle,
  windmillBase: BREAK.RUBBLE.windmill,
  beachHut0Body: BREAK.RUBBLE.straw_hut,
  beachHut1Body: BREAK.RUBBLE.straw_hut,
  beachHut2Body: BREAK.RUBBLE.straw_hut,
  beachHut3Body: BREAK.RUBBLE.straw_hut,
  fishShackBody: BREAK.RUBBLE.house,
  rangerStationBody: BREAK.RUBBLE.house,
  leanToBody: BREAK.RUBBLE.straw_hut,
  pierDeck: BREAK.RUBBLE.pier,
  pierDeckL: BREAK.RUBBLE.pier,
  rock: BREAK.RUBBLE.rock,
  snowRock: BREAK.RUBBLE.rock,
  desertRock: BREAK.RUBBLE.rock,
  granite: BREAK.RUBBLE.rock,
  stoneWall: BREAK.RUBBLE.stone_wall,
  stoneWallRuined: 7,
  stoneWallSnow: BREAK.RUBBLE.stone_wall,
  stoneWallSnowRuined: 7,
  iceberg: BREAK.RUBBLE.iceberg,
  iceFloe: BREAK.RUBBLE.iceFloe,
};
// Chunks of ice are bigger than bits of house
const ICE_CHUNK = 2.2;
// Rubble colour for a model drawn in vertex colours (the windmill's
// whitewash)
const PLASTER = [0.86, 0.82, 0.72];
// How a building's parts go: folded down where they stand, flung off, or
// gone (doors, windows, a campfire's flames and smoke). A pier's deck goes
// to planks.
const FOLDS =
  /Body$|^castleRuins$|^windmillBase$|^bush$|^stump(Top)?$|^swampStump$/;
const FLINGS =
  /Roof$|Chimney$|Blades$|^fireLog$|^hayBale$|^fallenLog$|^swampLog$/;
// Flung parts that roll away along the hit rather than spin
const ROLLS = /^(hayBale|fallenLog|swampLog)$/;
// Critters that run off over the land, and stay where they stop, rather
// than diving into the water
const LAND_CRITTER = /^(sheep|goat|deer)/;
// Critters that don't waddle (only the penguins do, in their shader)
const STILL_CRITTER = /^(sheep|goat|deer|seal)/;
const ROCKS =
  /^(rock|snowRock|desertRock|granite|stoneWall|stoneWallRuined|stoneWallSnow|stoneWallSnowRuined)$/;
const ICE = /^(iceberg|iceFloe)$/;
// A real tree (not a streetlight, tent or silo), for Treehugger
const TREE_PART =
  /Trunk|Leaves|^cactus|^swamp(Cypress|Tupelo|DeadOak|Snag|GiantOak)/;
// Parts that don't count toward how wide a prop is (a streetlight's arm
// reaches out over the road), and parts that just go out when it falls
// (its pool of light, a campfire's, or the Christmas village's bulbs and
// lanterns, xmas-models.js) and don't count toward its size at all
const OVERHANG = /^streetlight(Arm|Bulb|Decal)$/;
const GOES_OUT = /^streetlightDecal$|^fireGlow$|^xmas\w*Glow$/;
// The sails turn in their shader at this rate (rad/s, terrain-geometry.js),
// clockwise about their hub
const SAIL_SPIN = 1.5;
// Camera jolt for a hit (flight-camera.js), and how far off a friend's hit is
// still heard (units)
const SHAKE = {tree: 1.2, house: 3, snowman: 0.6, light: 0.45};
const HEAR_RANGE = 900;
// How far round its middle a hang glider reaches (units), besides its wing
const GLIDER_RADIUS = 8;
// The hang glider being swept (sweepGlider), or null
let glide = null;
const _move = new THREE.Vector3();
// How far past its chunk's edge a prop may stand (units)
const CHUNK_SPILL = 150;
// Higher than this above the ground (units), no prop reaches
const HIGH_ABOVE_GROUND = 320;
// Time after spawning or a teleport before hits count (s)
const SETTLE = 1.5;
// A penguin hops off its floe and dives in when something comes this close
// (units, across and above)
const SCARE_RADIUS = 200;
const SCARE_HEIGHT = 150;
// How far a floe's edge is from its middle (units, at scale 1), and how far
// a penguin can be from it
const FLOE_RADIUS = 15;
const FLOE_NEAR = 25;

const LEAF_PUFF = new THREE.Color();
// What falls from a tree's canopy, by its leaves' type: blossom trees shed
// petals and conifers needles; anything else with leaves sheds leaves
// (mushroom caps and crystals have their own effects)
const PETAL_TREES = /^(cherryBlossom|magnolia)Leaves$/;
const NEEDLE_TREES = /pine|spruce|cypress|joshua/i;
const NO_LEAVES = /^(mushroomCap|crystal)/;
// Swamp trees are single-part vertex-coloured meshes (terrain-chunks.js)
const SWAMP_CANOPY = {
  swampCypress: 0x3d5c2e,
  swampCypressMoss: 0x485e38,
  swampTupelo: 0x3b582c,
};
// Leaves are drawn bigger than life on a big tree, so they read from the
// chase camera (units)
function leafSize(height) {
  return Math.min(2.6, Math.max(1.1, height * 0.055));
}
function leafShape(type) {
  if (PETAL_TREES.test(type)) return PETAL;
  if (NEEDLE_TREES.test(type)) return NEEDLE;
  return LEAF;
}
// A plane brushing through a tree's canopy without hitting its trunk shakes
// some leaves off: how much wider than the solid part the canopy reaches,
// how low on the tree it starts (fraction of its height), and how long
// before the same tree sheds again (s)
const SKIM_REACH = 1.7;
const SKIM_FROM = 0.4;
const SKIM_AGAIN = 2;
// The search for skimmed trees reaches this much further (units)
const SKIM_MARGIN = 40;
// A plane flying low over a tree (within WASH_REACH across, up to
// WASH_ABOVE over its top) blows a few leaves off its crown, at most once
// every WASH_AGAIN seconds, and only going faster than WASH_SPEED (kts)
const WASH_REACH = 30;
const WASH_ABOVE = 28;
const WASH_AGAIN = 3;
const WASH_SPEED = 40;
const skimmedAt = new Map();
const SNOW = new THREE.Color(0.96, 0.97, 1);
const SPRAY = new THREE.Color(0.9, 0.95, 1);
const EMBERS = new THREE.Color(1, 0.55, 0.2);
const STRAW = new THREE.Color(0xead283);
const FLOUR = new THREE.Color(0.97, 0.95, 0.9);
const STEEL_SPARK_A = new THREE.Color(1, 0.92, 0.65);
const STEEL_SPARK_B = new THREE.Color(1, 0.52, 0.15);
const ELECTRIC_A = new THREE.Color(0.75, 0.96, 1.0);
const ELECTRIC_B = new THREE.Color(0.24, 0.64, 1.0);
const FLARE_RED = new THREE.Color(1.0, 0.22, 0.14);
const FLARE_CORE = new THREE.Color(1.0, 0.94, 0.72);
const FLARE_SMOKE = new THREE.Color(0.98, 0.44, 0.4);
const LANTERN_GOLD = new THREE.Color(1.0, 0.92, 0.52);
const LANTERN_GLASS = new THREE.Color(0.78, 0.95, 1.0);
const EXHAUST_DARK = new THREE.Color(0.32, 0.3, 0.28);
const CACTUS_MIST = new THREE.Color(0.46, 0.84, 0.38);
const CACTUS_JUICE = new THREE.Color(0.72, 0.96, 0.45);
const BONE_DUST = new THREE.Color(0.92, 0.87, 0.76);
const XMAS_RED = new THREE.Color(1.0, 0.22, 0.25);
const XMAS_GOLD = new THREE.Color(1.0, 0.86, 0.26);
const XMAS_GREEN = new THREE.Color(0.24, 0.94, 0.44);
const PETAL_MIST = new THREE.Color(1.0, 0.84, 0.91);
const WOOL_CREAM = new THREE.Color(0.97, 0.95, 0.9);
const DUST = new THREE.Color(0.8, 0.75, 0.66);
const _dust = new THREE.Color();
const _m = new THREE.Matrix4();
const _m0 = new THREE.Matrix4();
const _r = new THREE.Matrix4();
const _r2 = new THREE.Matrix4();
const _t = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _box = new THREE.Box3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();

const rubbleGeo = new THREE.BoxGeometry(1, 1, 1);
// Chunks of ice, glassy like the berg they came off
const iceChunkGeo = new THREE.IcosahedronGeometry(0.65, 0);
// Zero-idle-cost shared debris primitives (all reuse houseTintMat):
const snowballGeo = new THREE.IcosahedronGeometry(0.95, 0);
const cactusChunkGeo = new THREE.CylinderGeometry(0.82, 0.95, 1.5, 6);
const boneShardGeo = new THREE.ConeGeometry(0.62, 2.2, 5);

// Wrecks this session, by chunk key then prop index: {x, z, pieces:
// [{type, m, color}]}, m being the piece's matrix where it lies
const wrecks = new Map();
// Copies being drawn: per model type {mesh, pieces, dirty}
const pools = new Map();
// Pieces falling this frame
const moving = new Set();
// Capped continuous particle emitters (geysers, cascades, bore spurts, flares),
// bounded by BREAK.MAX_EMITTERS and cleaned up immediately on chunk unload
const activeEmitters = [];
// Live sheep detached from their chunk's static instances (so they can bound
// away again or get punted into the air by the buggy)
const sheepAnims = new Set();
// Copies of whole objects (addObjectPiece)
const objectPieces = new Set();
// Each vehicle's last position, by id ('me' for the player)
const lastPos = new Map();
// Pieces made by the prop being broken, for its wreck
let fresh = null;
let frame = 0;
let settle = 0;
let sweepTimer = 0;
let lastSoundAt = -Infinity;
let lastCritterSoundAt = -Infinity;

const chunkKey = (cx, cz) => `${ChillFlightLogic.WORLD_SEED}:${cx},${cz}`;

function typeInfo(type) {
  if (type === 'rubble') {
    return {geo: rubbleGeo, mat: houseTintMat, useColor: true};
  }
  if (type === 'snowball') {
    return {geo: snowballGeo, mat: houseTintMat, useColor: true};
  }
  if (type === 'cactusChunk') {
    return {geo: cactusChunkGeo, mat: houseTintMat, useColor: true};
  }
  if (type === 'boneShard') {
    return {geo: boneShardGeo, mat: houseTintMat, useColor: true};
  }
  if (type === 'iceChunk') return {geo: iceChunkGeo, mat: icebergMat};
  return globalInstancer.types.get(type) || debrisTypes.get(type);
}

// Sets LEAF_PUFF to the canopy's colour and returns its part type, or null
function canopyOf(parts) {
  const leaves = parts.find(
    (p) => typeInfo(p.type)?.useColor && p.data?.colors
  );
  if (leaves) {
    const c = leaves.data.colors;
    const o = leaves.index * 3;
    LEAF_PUFF.setRGB(c[o], c[o + 1], c[o + 2]);
    return leaves.type;
  }
  const swamp = parts.find((p) => SWAMP_CANOPY[p.type]);
  if (swamp) {
    LEAF_PUFF.setHex(SWAMP_CANOPY[swamp.type]);
    return swamp.type;
  }
  return null;
}

// A fallen streetlight's bulb, gone out
const deadBulbMat = createMaterial({color: 0x6a6a6a, flatShading: true});

// What draws a type's copies: knocked-off sails stop turning, a fallen
// streetlight's bulb goes dark, and a scared penguin stops its waddle
function debrisInfo(type) {
  const info = typeInfo(type);
  if (type === 'windmillBlades') return {...info, mat: windmillBladesStillMat};
  if (type === 'streetlightBulb') return {...info, mat: deadBulbMat};
  const still = penguinStillMats.get(info.mat);
  if (still) return {...info, mat: still};
  return info;
}

function pool(type) {
  let p = pools.get(type);
  if (!p) {
    p = {type, mesh: null, pieces: [], dirty: true};
    pools.set(type, p);
  }
  return p;
}

// Draws a copy of a model: type, matrix (array, kept and moved in place),
// colour (array or null), and the chunk it belongs to
function addPiece(type, m, color, group, source) {
  if (type === 'obj') return addObjectPiece(m, group, source);
  const p = pool(type);
  const piece = {type, m, color, group, slot: p.pieces.length};
  p.pieces.push(piece);
  p.dirty = true;
  fresh?.push(piece);
  return piece;
}

// A copy of a whole object (a lighthouse's tower, a hangar), drawn by itself
// at matrix m: source is {object, k}, k being its place among its prop's
// parts
function addObjectPiece(m, group, source) {
  const object = source.object.clone();
  object.traverse((o) => {
    if (o.userData?.goesDark) o.material = buildingMat;
  });
  object.matrixAutoUpdate = false;
  object.matrix.fromArray(m);
  object.visible = true;
  scene.add(object);
  const piece = {type: 'obj', m, color: null, group, object, k: source.k};
  objectPieces.add(piece);
  fresh?.push(piece);
  return piece;
}

function removePiece(piece) {
  if (piece.object) {
    if (!objectPieces.has(piece)) return;
    scene.remove(piece.object);
    objectPieces.delete(piece);
    moving.delete(piece);
    return;
  }
  const p = pools.get(piece.type);
  if (!p || p.pieces[piece.slot] !== piece) return;
  const last = p.pieces.pop();
  if (last !== piece) {
    p.pieces[piece.slot] = last;
    last.slot = piece.slot;
  }
  p.dirty = true;
  moving.delete(piece);
}

function uploadPools() {
  for (const p of pools.values()) {
    const n = p.pieces.length;
    if (p.dirty && (!p.mesh || p.mesh.instanceMatrix.count < n)) {
      if (p.mesh) {
        scene.remove(p.mesh);
        p.mesh.dispose();
      }
      const info = debrisInfo(p.type);
      const capacity = Math.max(32, 2 ** Math.ceil(Math.log2(n || 1)));
      // A tree knocked over near the plane keeps the full model it was
      // drawn with (nearGeo, within CLOSE_UP_RANGE) instead of popping to
      // its low-poly stand-in as it falls
      p.mesh = createDebrisMesh(
        info.nearGeo || info.geo,
        info.mat,
        capacity,
        info.useColor
      );
      p.mesh.name = 'Breakable ' + p.type;
      scene.add(p.mesh);
    }
    if (!p.mesh) continue;
    const mats = p.mesh.instanceMatrix;
    let changed = p.dirty;
    for (const piece of p.pieces) {
      if (!p.dirty && !moving.has(piece)) continue;
      mats.array.set(piece.m, piece.slot * 16);
      changed = true;
      if (p.dirty && p.mesh.instanceColor) {
        if (piece.color) {
          p.mesh.instanceColor.array.set(piece.color, piece.slot * 3);
        } else {
          p.mesh.instanceColor.array.fill(
            1,
            piece.slot * 3,
            piece.slot * 3 + 3
          );
        }
      }
    }
    p.mesh.count = n;
    p.mesh.visible = state._enableObjects && n > 0;
    if (changed) {
      mats.clearUpdateRanges();
      mats.addUpdateRange(0, n * 16);
      mats.needsUpdate = true;
      if (p.dirty && p.mesh.instanceColor) {
        p.mesh.instanceColor.clearUpdateRanges();
        p.mesh.instanceColor.addUpdateRange(0, n * 3);
        p.mesh.instanceColor.needsUpdate = true;
      }
    }
    p.dirty = false;
  }
}

// --- WHERE THE PROPS ARE ---

const _geoBoxes = new Map();
function geoBox(type) {
  let box = _geoBoxes.get(type);
  if (!box) {
    const geo = typeInfo(type).geo;
    if (!geo.boundingBox) geo.computeBoundingBox();
    box = {
      c: geo.boundingBox.getCenter(new THREE.Vector3()),
      h: geo.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(0.5),
    };
    _geoBoxes.set(type, box);
  }
  return box;
}

// The world box a model's bounds fill with matrix elements e at offset o,
// into _box
function partBox(type, e, o) {
  const {c, h} = geoBox(type);
  const cx = e[o] * c.x + e[o + 4] * c.y + e[o + 8] * c.z + e[o + 12];
  const cy = e[o + 1] * c.x + e[o + 5] * c.y + e[o + 9] * c.z + e[o + 13];
  const cz = e[o + 2] * c.x + e[o + 6] * c.y + e[o + 10] * c.z + e[o + 14];
  const hx =
    Math.abs(e[o]) * h.x + Math.abs(e[o + 4]) * h.y + Math.abs(e[o + 8]) * h.z;
  const hy =
    Math.abs(e[o + 1]) * h.x +
    Math.abs(e[o + 5]) * h.y +
    Math.abs(e[o + 9]) * h.z;
  const hz =
    Math.abs(e[o + 2]) * h.x +
    Math.abs(e[o + 6]) * h.y +
    Math.abs(e[o + 10]) * h.z;
  _box.min.set(cx - hx, cy - hy, cz - hz);
  _box.max.set(cx + hx, cy + hy, cz + hz);
  return _box;
}

// How many breakable props a chunk has: the worker's (instanceData), then
// the ones built per chunk (meshProps)
function propCount(ud) {
  return ud.breakables.kinds.length + (ud.meshProps?.length || 0);
}

// A prop built per chunk's own settings ({kind, parts, rubble, onBreak}),
// or null
function propSpec(ud, i) {
  const n = ud.breakables.kinds.length;
  return i < n ? null : ud.meshProps[i - n];
}

function propKind(ud, i) {
  const n = ud.breakables.kinds.length;
  return i < n ? ud.breakables.kinds[i] : ud.meshProps[i - n].kind;
}

// The world box of a part (see propParts), into _box
function partWorldBox(part) {
  if (part.object) return _box.setFromObject(part.object);
  if (!part.mesh) {
    return partBox(part.type, part.data.matrices, part.index * 16);
  }
  const box = partBox(
    part.type,
    part.mesh.instanceMatrix.array,
    part.index * 16
  );
  return box.translate(part.mesh.position);
}

// A chunk's props as upright cylinders, in a grid, built the first time
// something comes near: {x, z (where the first part stands), cx, cz (the
// middle), radius, base, top, broken, cells, maxTop}
function chunkIndex(group) {
  const ud = group.userData;
  if (ud.breakIndex) return ud.breakIndex;
  if (!ud.breakables || !ud.instanceData) return null;
  const n = propCount(ud);
  const index = {
    x: new Float32Array(n),
    z: new Float32Array(n),
    cx: new Float32Array(n),
    cz: new Float32Array(n),
    radius: new Float32Array(n),
    base: new Float32Array(n),
    top: new Float32Array(n),
    // Whether the plane's whole wing can knock it over (wingHitsProp)
    wing: new Uint8Array(n),
    broken: ud.breakBroken || new Set(),
    cells: new Map(),
    maxTop: -Infinity,
  };
  for (let i = 0; i < n; i++) {
    if (index.broken.has(i)) continue;
    const parts = propParts(group, i);
    if (!parts.length) continue;
    const first = copyMatrix(parts[0]);
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    let base = Infinity;
    let top = -Infinity;
    for (const part of parts) {
      if (GOES_OUT.test(part.type)) continue;
      const box = partWorldBox(part);
      base = Math.min(base, box.min.y);
      top = Math.max(top, box.max.y);
      if (OVERHANG.test(part.type)) continue;
      x0 = Math.min(x0, box.min.x);
      x1 = Math.max(x1, box.max.x);
      z0 = Math.min(z0, box.min.z);
      z1 = Math.max(z1, box.max.z);
    }
    // A sign's posts reach into the ground: it falls from where they go in
    if (i >= ud.breakables.kinds.length) {
      base = Math.max(base, getElevation(first[12], first[14]) - 1);
    }
    const kind = propKind(ud, i);
    // Trees are measured from their trunk, buildings from their middle
    const tree = kind !== BREAKABLE.HOUSE && kind !== BREAKABLE.SMALL;
    const cx = tree ? first[12] : (x0 + x1) / 2;
    const cz = tree ? first[14] : (z0 + z1) / 2;
    const reach = Math.max(cx - x0, x1 - cx, cz - z0, z1 - cz);
    // A penguin is "hit" when something comes near enough to scare it
    const critter = kind === BREAKABLE.CRITTER;
    const sheep = critter && LAND_CRITTER.test(parts[0].type);
    if (critter) {
      top = base + (sheep ? BREAK.SHEEP_SCARE_HEIGHT : SCARE_HEIGHT);
    }
    const spec = propSpec(ud, i);
    const radius =
      spec?.radius ??
      (sheep
        ? BREAK.SHEEP_PLANE_SCARE
        : critter
          ? SCARE_RADIUS
          : /^stoneWall/.test(parts[0].type)
            ? reach + 0.5
            : reach *
              (kind === BREAKABLE.HOUSE
                ? BREAK.HOUSE_REACH
                : BREAK.TREE_REACH));
    index.x[i] = first[12];
    index.z[i] = first[14];
    index.cx[i] = cx;
    index.cz[i] = cz;
    index.radius[i] = radius;
    index.base[i] = base;
    index.top[i] = top;
    index.wing[i] = wingCanHit(parts, kind, radius, top - base) ? 1 : 0;
    index.maxTop = Math.max(index.maxTop, top);
    const gx0 = Math.floor((cx - radius) / CELL);
    const gx1 = Math.floor((cx + radius) / CELL);
    const gz0 = Math.floor((cz - radius) / CELL);
    const gz1 = Math.floor((cz + radius) / CELL);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const key = gx * 100003 + gz;
        let cell = index.cells.get(key);
        if (!cell) index.cells.set(key, (cell = []));
        cell.push(i);
      }
    }
  }
  ud.breakIndex = index;
  return index;
}

// --- BREAKING ---

// The parts of prop i in a chunk: [{type, data, index}] for the worker's
// props, or [{type, mesh, index}] for ones built per chunk
function propParts(group, i) {
  const {breakables: b, instanceData: data, meshProps} = group.userData;
  const n = b.kinds.length;
  if (i >= n) return meshProps[i - n].parts;
  const parts = [];
  for (let j = b.propStarts[i]; j < b.propStarts[i + 1]; j++) {
    const type = b.types[b.partTypes[j]];
    parts.push({type, data: data[type], index: b.partIndices[j]});
  }
  return parts;
}

// A part's matrix in the world
function copyMatrix(part) {
  if (part.object) {
    part.object.updateWorldMatrix(true, false);
    return new Float32Array(part.object.matrixWorld.elements);
  }
  const o = part.index * 16;
  if (!part.mesh) return part.data.matrices.slice(o, o + 16);
  const m = part.mesh.instanceMatrix.array.slice(o, o + 16);
  m[12] += part.mesh.position.x;
  m[13] += part.mesh.position.y;
  m[14] += part.mesh.position.z;
  return m;
}

function copyColor(part) {
  if (
    part.mesh ||
    part.object ||
    !typeInfo(part.type)?.useColor ||
    !part.data?.colors
  )
    return null;
  const o = part.index * 3;
  return part.data.colors.slice(o, o + 3);
}

// A part's colour as rubble: its own, or its material's
function rubbleColor(part) {
  if (part.rubbleColor) return part.rubbleColor;
  const color = copyColor(part);
  if (color) return color;
  if (part.type === 'castleRuins') return [0.54, 0.56, 0.54];
  let mat = part.object
    ? firstMesh(part.object)?.material
    : typeInfo(part.type).mat;
  if (Array.isArray(mat)) mat = mat[0];
  if (!mat?.color) return PLASTER;
  return mat.vertexColors ? PLASTER : mat.color.toArray();
}

function firstMesh(object) {
  let found = null;
  object.traverse((o) => {
    if (!found && o.isMesh) found = o;
  });
  return found;
}

// Stops drawing a part where it stood
function hidePart(part) {
  if (part.object) {
    part.object.visible = false;
    return;
  }
  if (!part.mesh) {
    hideInstance(part.data, part.index);
    return;
  }
  const mats = part.mesh.instanceMatrix;
  mats.array.fill(0, part.index * 16, part.index * 16 + 16);
  mats.needsUpdate = true;
}

// A tree (or cactus or snowman) tips over along (dx, dz) from its base
function topple(
  group,
  parts,
  x,
  base,
  z,
  height,
  thickness,
  dx,
  dz,
  kts,
  snowman
) {
  const groundAt = (d) => getElevation(x + dx * d, z + dz * d) - base;
  const anim = {
    kind: 'topple',
    pivot: new THREE.Vector3(x, base, z),
    axis: new THREE.Vector3(dz, 0, -dx),
    angle: 0,
    spin:
      (snowman ? 2 : 1) * (BREAK.TOPPLE_SPIN + kts * BREAK.TOPPLE_SPIN_PER_KT),
    rest: restAngle(height, thickness, groundAt),
    done: false,
    pieces: [],
  };
  anim.spin = Math.min(anim.spin, BREAK.TOPPLE_SPIN_MAX * (snowman ? 2 : 1));
  // (seen from right behind a hang glider, it has to get out of the way)
  if (glide) anim.spin = Math.max(anim.spin, toppleAhead(kts, height));
  parts.forEach((part, k) => {
    if (GOES_OUT.test(part.type)) return;
    const m0 = copyMatrix(part);
    const piece = addPiece(part.type, m0.slice(), copyColor(part), group, {
      object: part.object,
      k,
    });
    piece.m0 = m0;
    piece.anim = anim;
    anim.pieces.push(piece);
    moving.add(piece);
  });
  return anim;
}

// Flings a piece of house: centre (cx, cy, cz) of its model, thrown with
// velocity (vx, vy, vz), turning about `axis` until it lands at `rest`
function fling(piece, cx, cy, cz, vx, vy, vz, axis, spin, rest) {
  piece.m0 = piece.m.slice();
  piece.anim = {
    kind: 'fly',
    from: new THREE.Vector3(cx, cy, cz),
    axis,
    x: cx,
    y: cy,
    z: cz,
    vx,
    vy,
    vz,
    angle: 0,
    spin,
    rest,
    done: false,
  };
  moving.add(piece);
}

const rand = (a, b) => a + Math.random() * (b - a);

// What a building's part does when it falls down (see FOLDS): a part can
// also say for itself (role)
function partRole(part) {
  if (part.role) return part.role;
  if (FOLDS.test(part.type)) return 'fold';
  if (FLINGS.test(part.type)) return 'fling';
  if (
    part.type.startsWith('pierDeck') ||
    ROCKS.test(part.type) ||
    ICE.test(part.type)
  )
    return 'rubble';
  return 'hide';
}

// A building folds down and leans along (dx, dz); its roof, chimney or
// sails are thrown off along with blocks of wall and roof (planks off a
// pier), in a cloud of dust. radius: how far it spreads; spec: the prop's
// own settings, if any ({rubble})
function collapse(group, parts, x, base, z, top, radius, dx, dz, kts, spec) {
  const fwd = Math.min(FLING_MAX, kts * 0.12);
  const axis = new THREE.Vector3(dz, 0, -dx);
  let bodyColor = null;
  let roofColor = null;
  parts.forEach((part, k) => {
    const type = part.type;
    const role = partRole(part);
    const source = {object: part.object, k};
    if (role === 'fold') {
      bodyColor = rubbleColor(part);
      const m0 = copyMatrix(part);
      const piece = addPiece(type, m0.slice(), copyColor(part), group, source);
      piece.m0 = m0;
      piece.anim = {
        kind: 'fold',
        pivot: new THREE.Vector3(x, base, z),
        axis,
        t: 0,
        done: false,
      };
      moving.add(piece);
    } else if (role === 'fling') {
      const color = copyColor(part);
      const roof = type.endsWith('Roof') || (!!part.object && !part.radial);
      if (roof && !roofColor) roofColor = rubbleColor(part);
      const m = copyMatrix(part);
      // A sail stops where it had turned to
      if (type === 'windmillBlades') {
        _m.fromArray(m).multiply(
          _r.makeRotationZ(-SAIL_SPIN * animationUniforms.uTime.value)
        );
        _m.toArray(m);
      }
      const box = part.object
        ? _box.setFromObject(part.object)
        : partBox(type, m, 0);
      const cx = (box.min.x + box.max.x) / 2;
      const cy = (box.min.y + box.max.y) / 2;
      const cz = (box.min.z + box.max.z) / 2;
      const piece = addPiece(type, m, color, group, source);
      if (part.radial) {
        let rx = cx - x;
        let rz = cz - z;
        const rl = Math.hypot(rx, rz);
        if (rl > 0.5) {
          rx /= rl;
          rz /= rl;
        } else {
          const ang = rand(0, Math.PI * 2);
          rx = Math.cos(ang);
          rz = Math.sin(ang);
        }
        const outSpd = rand(9, 18);
        fling(
          piece,
          cx,
          cy,
          cz,
          rx * outSpd + dx * fwd * rand(0.35, 0.75) + rand(-3, 3),
          rand(4, 11),
          rz * outSpd + dz * fwd * rand(0.35, 0.75) + rand(-3, 3),
          new THREE.Vector3(
            rand(-1, 1),
            rand(-0.4, 0.4),
            rand(-1, 1)
          ).normalize(),
          rand(2.2, 4.8),
          Math.max(getElevation(cx, cz), base) + 2.5
        );
      } else if (part.discYaw !== undefined) {
        const cyaw = Math.cos(part.discYaw);
        const syaw = Math.sin(part.discYaw);
        const sign = dx * syaw + dz * cyaw >= 0 ? 1 : -1;
        const tipAxis = new THREE.Vector3(
          cyaw * sign + rand(-0.18, 0.18),
          0,
          -syaw * sign + rand(-0.18, 0.18)
        ).normalize();
        fling(
          piece,
          cx,
          cy,
          cz,
          dx * fwd * rand(0.45, 0.75) + syaw * sign * 6,
          5,
          dz * fwd * rand(0.45, 0.75) + cyaw * sign * 6,
          tipAxis,
          rand(0.88, 0.96),
          base + 6
        );
      } else if (type.endsWith('Chimney')) {
        // Wave 4: Chimneys pop nearly straight up like champagne corks, offset
        // cleanly away from the falling roof so their landing stays visible
        // beside the ruins with a comedic soot + dust landing puff
        bouncePiece(piece, cx, cy, cz, {
          vx: -dx * 4.5 + dz * 9.5 + rand(-1.5, 1.5),
          vy: rand(26, 31),
          vz: -dz * 4.5 - dx * 9.5 + rand(-1.5, 1.5),
          axis: new THREE.Vector3(
            rand(-1, 1),
            rand(-0.25, 0.25),
            rand(-1, 1)
          ).normalize(),
          spin: rand(7.5, 10.5),
          settleAngle: Math.PI * 0.48,
          gravity: GRAVITY * 0.94,
          maxBounces: 2,
          restitution: 0.38,
          friction: 0.56,
          restOffset: Math.max(2.2, (box.max.y - box.min.y) * 0.42),
          onLand(p) {
            const a = p.anim;
            if (a.landedOnce) return;
            a.landedOnce = true;
            cloudBurst(
              a.x,
              a.y,
              a.z,
              3.2,
              2.2,
              EXHAUST_DARK,
              10,
              2.2,
              6.8,
              5,
              0.72,
              1.4
            );
            cloudBurst(
              a.x,
              a.y,
              a.z,
              3.6,
              1.8,
              DUST,
              10,
              2.5,
              7.2,
              4,
              0.65,
              1.4
            );
          },
        });
        cloudBurst(
          cx,
          cy - 1,
          cz,
          2.8,
          2.4,
          EXHAUST_DARK,
          14,
          2.2,
          7.5,
          9,
          0.72,
          1.5
        );
      } else if (type.endsWith('Roof')) {
        // Settle roofs at a gentle right-side-up tilt above the slope so they
        // read as sturdy toy-block ruins instead of tipping onto their hollow edge
        bouncePiece(piece, cx, cy, cz, {
          vx: dx * fwd * rand(0.42, 0.68) + rand(-1.5, 1.5),
          vy: rand(5, 8),
          vz: dz * fwd * rand(0.42, 0.68) + rand(-1.5, 1.5),
          axis,
          spin: rand(0.45, 0.75),
          settleAngle: 0.12,
          maxBounces: 1,
          restitution: 0.22,
          friction: 0.55,
          restOffset: Math.max(3.6, (box.max.y - box.min.y) * 0.44),
        });
      } else {
        const tumble = roof || type === 'windmillBlades' || ROLLS.test(type);
        fling(
          piece,
          cx,
          cy,
          cz,
          dx * fwd * rand(0.4, 0.8) + rand(-3, 3),
          rand(2, 6),
          dz * fwd * rand(0.4, 0.8) + rand(-3, 3),
          tumble
            ? axis
            : new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1)).normalize(),
          tumble ? rand(0.6, 1.2) : rand(3, 6),
          // Something up in the air (a moored airship) comes down to the
          // ground under it, not to the height it was hit at
          part.restOnGround
            ? Math.max(getElevation(cx, cz), WATER_LEVEL) +
                (box.max.y - box.min.y) * 0.3
            : base + (roof ? Math.max(2.5, (box.max.y - box.min.y) * 0.25) : 1)
        );
      }
    } else if (role === 'rubble') {
      if (/^stoneWallSnow/.test(type)) {
        bodyColor = [0.36, 0.39, 0.43];
        roofColor = [0.84, 0.88, 0.93];
      } else if (/^stoneWall/.test(type)) {
        bodyColor = [0.53, 0.56, 0.58];
        roofColor = [0.41, 0.48, 0.38];
      } else {
        bodyColor = rubbleColor(part);
      }
    }
    // Doors, windows and the like are hidden with the rest and not redrawn
  });
  // Something built of blocks (a rock arch) comes down in them
  for (const [bx, by, bz, size, color] of spec?.blocks || []) {
    _m.compose(
      _p.set(bx, by, bz),
      _q.setFromEuler(new THREE.Euler(rand(0, 3), rand(0, 3), 0)),
      _s.set(size, size * rand(0.6, 1), size)
    );
    const piece = addPiece(
      'rubble',
      _m.toArray(new Float32Array(16)),
      color,
      group
    );
    fling(
      piece,
      bx,
      by,
      bz,
      dx * fwd * rand(0.1, 0.3) + rand(-4, 4),
      rand(-2, 4),
      dz * fwd * rand(0.1, 0.3) + rand(-4, 4),
      new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(),
      rand(0.3, 1),
      Math.max(getElevation(bx, bz), WATER_LEVEL - 0.3) + size * 0.3
    );
  }
  const count = spec?.rubble ?? (RUBBLE[parts[0].type] || 0);
  const planks = parts[0].type.startsWith('pierDeck');
  const isStoneWall = /^stoneWall/.test(parts[0].type);
  const isRock = ROCKS.test(parts[0].type);
  const wallMat = isStoneWall ? copyMatrix(parts[0]) : null;
  const ice = ICE.test(parts[0].type);
  const floe = parts[0].type === 'iceFloe';
  const height = Math.max(2, top - base);
  const spread = Math.max(4, radius * 0.5);
  const scale = isStoneWall
    ? 0.95
    : Math.min(2.2, Math.max(1, radius / 8)) * (ice ? ICE_CHUNK : 1);
  for (let i = 0; i < count; i++) {
    const size = rand(0.8, 1.8) * scale;
    const color = (i % 3 === 2 ? roofColor : bodyColor) || bodyColor;
    const uWall = isStoneWall ? rand(-0.48, 0.48) : 0;
    const px = isStoneWall
      ? wallMat[12] + uWall * wallMat[8] + rand(-0.7, 0.7)
      : x + rand(-spread, spread);
    const py = isStoneWall
      ? wallMat[13] + uWall * wallMat[9] + rand(0.4, 2.5)
      : base + rand(0.3, 0.8) * height;
    const pz = isStoneWall
      ? wallMat[14] + uWall * wallMat[10] + rand(-0.7, 0.7)
      : z + rand(-spread, spread);
    _m.compose(
      _p.set(px, py, pz),
      _q.setFromEuler(
        floe
          ? new THREE.Euler(rand(-0.15, 0.15), rand(0, 3), rand(-0.15, 0.15))
          : new THREE.Euler(rand(0, 3), rand(0, 3), 0)
      ),
      planks
        ? _s.set(size * 2.5, size * 0.25, size * 0.7)
        : floe
          ? _s.set(size * rand(1.2, 1.8), size * 0.3, size * rand(1, 1.5))
          : _s.set(size, size * rand(0.5, 1), size)
    );
    const piece = addPiece(
      ice ? 'iceChunk' : 'rubble',
      _m.toArray(new Float32Array(16)),
      ice ? null : color,
      group
    );
    const out = rand(4, 12);
    const ox = px - x;
    const oz = pz - z;
    const len = Math.hypot(ox, oz) || 1;
    if (isStoneWall || isRock) {
      // Wave 4: Bouncier cobble/rock scatter with 2 crisp hops & dust puffs
      const bounceDust = i < 4;
      bouncePiece(piece, px, py, pz, {
        vx: dx * fwd * rand(0.65, 1.15) + (ox / len) * out * 1.15,
        vy: rand(8, 15),
        vz: dz * fwd * rand(0.65, 1.15) + (oz / len) * out * 1.15,
        axis: new THREE.Vector3(
          rand(-1, 1),
          rand(-1, 1),
          rand(-1, 1)
        ).normalize(),
        spin: rand(4, 8.5),
        maxBounces: 2,
        restitution: 0.44,
        friction: 0.64,
        restOffset: size * 0.35,
        onLand: bounceDust
          ? (p) => {
              const a = p.anim;
              cloudBurst(
                a.x,
                a.y,
                a.z,
                2.2,
                1.4,
                DUST,
                5,
                1.8,
                5,
                2.5,
                0.55,
                1.1
              );
            }
          : null,
      });
    } else {
      fling(
        piece,
        px,
        py,
        pz,
        dx * fwd * rand(0.6, 1.1) + (ox / len) * out,
        // Slabs of a floe skid out flat, turning
        floe ? rand(1, 3) : rand(4, 12),
        dz * fwd * rand(0.6, 1.1) + (oz / len) * out,
        floe
          ? new THREE.Vector3(0, 1, 0)
          : new THREE.Vector3(
              rand(-1, 1),
              rand(-1, 1),
              rand(-1, 1)
            ).normalize(),
        rand(2, 6),
        // Planks and ice float
        Math.max(getElevation(px, pz), WATER_LEVEL - 0.3) + size * 0.3
      );
    }
  }
}

const hasChimney = (parts) => parts.some((p) => p.type.endsWith('Chimney'));

function hideChimneySmoke(group, x, z) {
  const smoke = group.userData.chimneySmoke;
  if (!smoke) return;
  const lx = x - smoke.position.x;
  const lz = z - smoke.position.z;
  const e = smoke.instanceMatrix.array;
  let hid = false;
  for (let i = 0; i < smoke.count; i++) {
    const dx = e[i * 16 + 12] - lx;
    const dz = e[i * 16 + 14] - lz;
    if (dx * dx + dz * dz < 12 * 12) {
      e.fill(0, i * 16, i * 16 + 16);
      hid = true;
    }
  }
  if (hid) smoke.instanceMatrix.needsUpdate = true;
}

// Breaks prop i of a chunk, hit along (dx, dz) at kts. mine: the player hit
// it (rather than a friend), so they feel it.
// --- CRYSTALS ---

// A crystal cluster shatters the moment it's hit: each spire bursts into
// glowing shards (burstSpire) thrown out from the middle and along the way
// it was hit (the tallest spire), leaving a glittering patch where the
// cluster stood
const SHARDS_PER_SPIRE = 5;
const _spireAxis = new THREE.Vector3();
const _spireOut = new THREE.Vector3();
const _shardColor = new THREE.Color();
const SHARD_WHITE = new THREE.Color(1, 1, 1);
function shatterCrystal(group, part, base, dx, dz, kts) {
  const m = copyMatrix(part);
  const color = crystalColor(part);
  _m.fromArray(m);
  const s = _s.setFromMatrixScale(_m).x;
  const fwd = Math.min(FLING_MAX, kts * 0.1);
  CRYSTAL_SPIRES.forEach(([h, r, lean, dir, off], k) => {
    const piece = addPiece('crystalSpire' + k, m.slice(), color, group);
    // Where the spire's middle is, and which way it leans out
    _spireAxis.set(
      Math.sin(lean) * Math.cos(dir),
      Math.cos(lean),
      -Math.sin(lean) * Math.sin(dir)
    );
    _p.set(Math.cos(dir) * off, 0, -Math.sin(dir) * off)
      .addScaledVector(_spireAxis, h * 0.55)
      .applyMatrix4(_m);
    if (lean > 0) {
      _spireOut
        .set(Math.cos(dir), 0, -Math.sin(dir))
        .transformDirection(_m)
        .setY(0)
        .normalize();
    } else {
      _spireOut.set(dx, 0, dz);
    }
    const out = rand(6, 11) * Math.sqrt(s);
    const ground = Math.max(getElevation(_p.x, _p.z), WATER_LEVEL - 0.3);
    fling(
      piece,
      _p.x,
      _p.y,
      _p.z,
      _spireOut.x * out + dx * fwd * rand(0.3, 0.6),
      rand(5, 10) * Math.sqrt(s / 2),
      _spireOut.z * out + dz * fwd * rand(0.3, 0.6),
      // Tipping outward, like petals opening
      new THREE.Vector3(_spireOut.z, 0, -_spireOut.x),
      rand(1.2, 2.2),
      ground + r * s
    );
    piece.anim.t = 0;
    piece.anim.burst = {
      // (On its first step: the spire never shows apart from the cluster)
      at: 0,
      axis: _spireAxis.clone(),
      h: h * s,
      r: r * s,
      color,
    };
  });
}

// A crystal cluster's colour ([r, g, b])
function crystalColor(part) {
  return copyColor(part) || [1, 0.31, 0.85];
}

// A flying spire bursts into shards, which fall and lie glowing where they
// land
function burstSpire(piece) {
  const anim = piece.anim;
  const {axis, h, r, color} = anim.burst;
  removePiece(piece);
  const wreck = piece.wreck;
  if (wreck) {
    const k = wreck.pieces.indexOf(piece);
    if (k >= 0) wreck.pieces.splice(k, 1);
  }
  _m.fromArray(piece.m);
  // The spire's axis now, through its centre
  _spireAxis.copy(axis).transformDirection(_m);
  _shardColor.fromArray(color).lerp(SHARD_WHITE, 0.15);
  const shardColor = _shardColor.toArray();
  const n = Math.max(3, Math.min(12, Math.round(SHARDS_PER_SPIRE * (r / 2.5))));
  for (let j = 0; j < n; j++) {
    const along = (j / (n - 1) - 0.5) * h * 0.8;
    const size = r * rand(0.4, 0.8);
    const px = anim.x + _spireAxis.x * along + rand(-r, r);
    const py = anim.y + _spireAxis.y * along + rand(0, r);
    const pz = anim.z + _spireAxis.z * along + rand(-r, r);
    _m.compose(
      _p.set(px, py, pz),
      _q.setFromEuler(new THREE.Euler(rand(0, 3), rand(0, 3), rand(0, 3))),
      _s.set(size, size * rand(0.8, 1.5), size)
    );
    const shard = addPiece(
      'crystalShard',
      _m.toArray(new Float32Array(16)),
      shardColor,
      piece.group
    );
    wreck?.pieces.push(shard);
    const ground = Math.max(getElevation(px, pz), WATER_LEVEL - 0.3);
    fling(
      shard,
      px,
      Math.max(py, ground + size),
      pz,
      anim.vx + rand(-6, 6),
      anim.vy * 0.5 + rand(2, 9),
      anim.vz + rand(-6, 6),
      new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(),
      rand(3, 8),
      // Lying on its side, half sunk in
      ground + size * 0.3
    );
  }
}

function playStoneWallSound(loud) {
  const now = performance.now();
  if (now - lastSoundAt < 70) return;
  lastSoundAt = now;
  playStoneWallSmash(loud);
}

function playSmashSound(house, loud, fallTime) {
  const now = performance.now();
  // Plowing through a forest: one crack every so often, not one per tree
  if (!house && now - lastSoundAt < 70) return;
  lastSoundAt = now;
  playSmash(house, loud, fallTime);
}

function hearLoud(x, y, z, mine) {
  if (mine) return 1;
  const d = getCameraWorldPosition().distanceTo(_v.set(x, y, z));
  return d < HEAR_RANGE ? 1 - d / HEAR_RANGE : 0;
}

// Registers a continuous particle emitter (capped at BREAK.MAX_EMITTERS FIFO)
function addEmitter(group, x, y, z, duration, onStep) {
  registerEmitter(
    activeEmitters,
    {group, x, y, z, age: 0, duration, accum: 0, done: false, onStep},
    BREAK.MAX_EMITTERS
  );
}

// Launches a debris piece under stepBouncingDebris with optional per-frame
// `onStep` and ground-touchdown `onLand` callbacks.
function bouncePiece(piece, cx, cy, cz, opts) {
  piece.m0 = piece.m.slice();
  piece.anim = {
    kind: 'bounce',
    from: new THREE.Vector3(cx, cy, cz),
    axis: opts.axis || new THREE.Vector3(1, 0, 0),
    flipAxis: opts.flipAxis || null,
    flipTarget: opts.flipTarget ?? 0,
    flipTime: opts.flipTime ?? 0.35,
    flipAngle: 0,
    settleAngle: opts.settleAngle,
    delay: opts.delay ?? 0,
    age: 0,
    x: cx,
    y: cy,
    z: cz,
    vx: opts.vx ?? 0,
    vy: opts.vy ?? 0,
    vz: opts.vz ?? 0,
    angle: 0,
    spin: opts.spin ?? 2,
    bounces: 0,
    maxBounces: opts.maxBounces ?? 1,
    restitution: opts.restitution ?? 0.32,
    friction: opts.friction ?? 0.58,
    spinDrag: opts.spinDrag ?? 0.65,
    drag: opts.drag ?? 0,
    gravity: opts.gravity ?? GRAVITY,
    restOffset: opts.restOffset ?? 1,
    minBounceVy: opts.minBounceVy ?? 3.5,
    accum: 0,
    landedOnce: false,
    onStep: opts.onStep || null,
    onLand: opts.onLand || null,
    done: false,
  };
  moving.add(piece);
  return piece;
}

function groundFloor(x, z) {
  return Math.max(getElevation(x, z), WATER_LEVEL - 0.3);
}

function spawnFoldPiece(group, type, m0, color, source, x, base, z, axis) {
  const piece = addPiece(type, m0.slice(), color, group, source);
  piece.m0 = m0;
  piece.anim = {
    kind: 'fold',
    pivot: new THREE.Vector3(x, base, z),
    axis,
    t: 0,
    done: false,
  };
  moving.add(piece);
  return piece;
}

function spawnRubbleBurst(
  group,
  x,
  base,
  z,
  height,
  radius,
  dx,
  dz,
  kts,
  count,
  colors
) {
  const fwd = Math.min(FLING_MAX, kts * 0.12);
  const spread = Math.max(4, radius * 0.5);
  const scale = Math.min(2.2, Math.max(1, radius / 8));
  for (let k = 0; k < count; k++) {
    const size = rand(0.8, 1.8) * scale;
    const color = colors[k % colors.length];
    const px = x + rand(-spread, spread);
    const py = base + rand(0.3, 0.8) * height;
    const pz = z + rand(-spread, spread);
    _m.compose(
      _p.set(px, py, pz),
      _q.setFromEuler(new THREE.Euler(rand(0, 3), rand(0, 3), 0)),
      _s.set(size, size * rand(0.5, 1), size)
    );
    const piece = addPiece(
      'rubble',
      _m.toArray(new Float32Array(16)),
      color,
      group
    );
    const out = rand(4, 12);
    const ox = px - x;
    const oz = pz - z;
    const len = Math.hypot(ox, oz) || 1;
    fling(
      piece,
      px,
      py,
      pz,
      dx * fwd * rand(0.6, 1.1) + (ox / len) * out,
      rand(4, 12),
      dz * fwd * rand(0.6, 1.1) + (oz / len) * out,
      new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(),
      rand(2, 6),
      groundFloor(px, pz) + size * 0.3
    );
  }
}

// --- DATA-DRIVEN REACTION REGISTRY ---
// First matching entry owns a hit's debris physics, particles, continuous
// emitters, weight (speed kept / shake / strain), and custom SFX.
const REACTIONS = [
  // Wave 1 Hero: waterTower - tank shears off buckling trestle legs with a
  // continuous water cascade, slams into the ground in a massive deluge, and
  // leaves a 9.5-second pressurized vertical standpipe geyser on the pad.
  {
    id: 'waterTower',
    match: ({firstType}) => firstType === 'waterTower',
    weight: 'house',
    heavyHaptic: true,
    onHit(ctx) {
      const {group, parts, x, base, z, dx, dz, kts, mine, dust} = ctx;
      const m0 = copyMatrix(parts[0]);
      const axis = new THREE.Vector3(dz, 0, -dx).normalize();
      // 1. Planted concrete pad + snapped standpipe stub stays on the ground
      addPiece('waterTowerPad', m0.slice(), null, group);
      // 2. Cross-braced steel trestle legs buckle and fold down
      spawnFoldPiece(
        group,
        'waterTowerLegs',
        m0.slice(),
        null,
        null,
        x,
        base,
        z,
        axis
      );
      // 3. Turquoise tank drum shears off, tumbles with continuous water cascade,
      //    settles onto its belly (PI/2), and triggers a giant ground-slam deluge
      const tankM = m0.slice();
      const tankBox = partBox('waterTowerTank', tankM, 0);
      const tcx = (tankBox.min.x + tankBox.max.x) * 0.5;
      const tcy = (tankBox.min.y + tankBox.max.y) * 0.5;
      const tcz = (tankBox.min.z + tankBox.max.z) * 0.5;
      const fwd = Math.min(30, Math.max(15, kts * 0.17));
      const tankPiece = addPiece('waterTowerTank', tankM, null, group);
      bouncePiece(tankPiece, tcx, tcy, tcz, {
        vx: dx * fwd + rand(-2.5, 2.5),
        vy: rand(7, 11),
        vz: dz * fwd + rand(-2.5, 2.5),
        axis: new THREE.Vector3(dz, rand(-0.12, 0.12), -dx).normalize(),
        spin: rand(1.9, 2.5),
        settleAngle: Math.PI / 2,
        maxBounces: 1,
        restitution: 0.22,
        friction: 0.48,
        restOffset: 9.8,
        onStep(piece, dt) {
          const a = piece.anim;
          if (a.landedOnce) return;
          a.accum += dt;
          if (a.accum >= 0.04) {
            a.accum = 0;
            waterJet(
              a.x + rand(-4, 4),
              a.y - 3,
              a.z + rand(-4, 4),
              a.vx * 0.5,
              -8,
              a.vz * 0.5,
              4.8,
              6,
              3.4,
              10.5,
              1.3,
              -26
            );
          }
        },
        onLand(piece) {
          const a = piece.anim;
          if (a.landedOnce) return;
          a.landedOnce = true;
          const gy = groundFloor(a.x, a.z);
          waterDeluge(a.x, gy + 1, a.z, 22, 68);
          cloudBurst(a.x, gy + 1, a.z, 14, 5, dust, 22, 6, 17, 7, 0.65, 2.6);
          const loud = hearLoud(a.x, gy, a.z, mine);
          if (loud > 0.02) playWaterDeluge(loud);
        },
      });
      // Initial shearing burst of water + rivets/sparks at the tank collar
      waterJet(
        x,
        base + 39,
        z,
        dx * 14,
        24,
        dz * 14,
        6.5,
        28,
        3.8,
        12.5,
        1.5,
        -26
      );
      sparkBurst(
        x,
        base + 39,
        z,
        18,
        STEEL_SPARK_A,
        STEEL_SPARK_B,
        28,
        -40,
        1.8
      );
      cloudBurst(x, base + 1, z, 10, 5, dust, 14, 5, 14, 6, 0.58, 2.2);
      // 4. Pressurized vertical standpipe geyser (9.5 s) tuned against DRAG = 1.6
      //    so a tall frothy column shoots straight out of the snapped stub
      addEmitter(group, x, base + 6.0, z, 9.5, (e, dt) => {
        e.accum += dt;
        if (e.accum < 0.045) return;
        e.accum = 0;
        const left = Math.max(0, 1 - e.age / e.duration);
        const pressure = Math.min(1, left * 3.5);
        const vy = 48 + 72 * pressure;
        waterJet(
          e.x,
          e.y,
          e.z,
          0,
          vy,
          0,
          1.3 + (1 - pressure) * 1.2,
          Math.max(3, Math.round(7 * pressure + 1)),
          3.2 + pressure * 1.6,
          9.5 + pressure * 5.5,
          1.25 + pressure * 0.55,
          -22
        );
      });
    },
    sfx: (_ctx, loud) => playWaterTowerBurst(loud),
  },

  // Wave 1 Hero: windpump - spinning rotor flips horizontal and flings off like
  // a Frisbee while the lattice tower buckles off a planted bore-pipe wellhead,
  // with a lively pressurized water spurt shooting out of the wellhead.
  {
    id: 'windpump',
    match: ({firstType}) => firstType === 'windpump',
    weight: 'tree',
    onHit(ctx) {
      const {group, parts, x, base, z, dx, dz, kts, dust} = ctx;
      const m0 = copyMatrix(parts[0]);
      // 1. Planted wellhead concrete collar + broken bore-pipe stub
      addPiece('windpumpPad', m0.slice(), null, group);
      // 2. Buckling lattice tower topples away along the hit, kicking up a
      //    turf-impact dust cloud when the derrick slams down
      const groundAt = (d) => getElevation(x + dx * d, z + dz * d) - base;
      const toppleAnim = {
        kind: 'topple',
        pivot: new THREE.Vector3(x, base, z),
        axis: new THREE.Vector3(dz, 0, -dx),
        angle: 0,
        spin: Math.min(
          BREAK.TOPPLE_SPIN_MAX,
          BREAK.TOPPLE_SPIN + kts * BREAK.TOPPLE_SPIN_PER_KT
        ),
        rest: restAngle(Math.max(20, ctx.height * 0.9), 2.5, groundAt),
        landed: false,
        onLand() {
          const sx = x + dx * 22;
          const sz = z + dz * 22;
          const sy = groundFloor(sx, sz);
          cloudBurst(sx, sy + 1, sz, 11, 4, dust, 22, 4.5, 13, 6, 0.72, 2.4);
        },
        done: false,
        pieces: [],
      };
      const towerPiece = addPiece('windpumpTower', m0.slice(), null, group);
      towerPiece.m0 = m0.slice();
      towerPiece.anim = toppleAnim;
      toppleAnim.pieces.push(towerPiece);
      moving.add(towerPiece);
      // 3. Rotor wheel banks into an angled Frisbee (~62 deg tilt so its spoked
      //    circular face catches the light in flight) with bright glint trail
      const wheelM = m0.slice();
      const wBox = partBox('windpumpWheel', wheelM, 0);
      const wcx = (wBox.min.x + wBox.max.x) * 0.5;
      const wcy = (wBox.min.y + wBox.max.y) * 0.5;
      const wcz = (wBox.min.z + wBox.max.z) * 0.5;
      // Local wheel axle is (-0.4226, 0, 0.9063) and horizontal flip axis is
      // (0.9063, 0, 0.4226); transform both by the instance rotation
      const hubAxis = new THREE.Vector3(
        -0.4226 * m0[0] + 0.9063 * m0[8],
        -0.4226 * m0[1] + 0.9063 * m0[9],
        -0.4226 * m0[2] + 0.9063 * m0[10]
      ).normalize();
      const flipAxis = new THREE.Vector3(
        0.9063 * m0[0] + 0.4226 * m0[8],
        0.9063 * m0[1] + 0.4226 * m0[9],
        0.9063 * m0[2] + 0.4226 * m0[10]
      ).normalize();
      const fwd = Math.min(23, Math.max(15, kts * 0.16));
      const wheelPiece = addPiece('windpumpWheel', wheelM, null, group);
      bouncePiece(wheelPiece, wcx, wcy, wcz, {
        vx: dx * fwd + rand(-2.5, 2.5),
        vy: rand(8, 12),
        vz: dz * fwd + rand(-2.5, 2.5),
        axis: hubAxis,
        flipAxis,
        flipTarget: Math.PI * 0.34,
        flipTime: 0.28,
        spin: rand(15, 20),
        gravity: GRAVITY * 0.62,
        drag: 0.34,
        maxBounces: 2,
        restitution: 0.44,
        friction: 0.62,
        spinDrag: 0.72,
        restOffset: 1.5,
        onStep(piece, dt) {
          const a = piece.anim;
          if (a.done) return;
          a.accum += dt;
          if (a.accum >= 0.055) {
            a.accum = 0;
            sparkBurst(
              a.x,
              a.y,
              a.z,
              3,
              STEEL_SPARK_A,
              STEEL_SPARK_B,
              10,
              -18,
              1.4
            );
          }
        },
        onLand(piece) {
          const a = piece.anim;
          a.flipTarget = Math.PI * 0.46;
          cloudBurst(a.x, a.y, a.z, 4.5, 2.5, dust, 14, 3.5, 10, 5, 0.72, 2.0);
        },
      });
      sparkBurst(wcx, wcy, wcz, 20, STEEL_SPARK_A, STEEL_SPARK_B, 28, -40, 2.1);
      cloudBurst(x, base + 1, z, 5.5, 3, dust, 14, 4, 11, 5, 0.64, 2.0);
      // 4. Bore-pipe water spurt + wet collar splash for 3.8 s
      waterJet(x, base + 3.4, z, dx * 4, 52, dz * 4, 2.4, 18, 2.8, 9, 1.3, -24);
      addEmitter(group, x, base + 3.2, z, 3.8, (e, dt) => {
        e.accum += dt;
        if (e.accum < 0.045) return;
        e.accum = 0;
        const pressure = Math.max(0.2, 1 - e.age / e.duration);
        waterJet(
          e.x,
          e.y,
          e.z,
          dx * 4.5,
          38 + 48 * pressure,
          dz * 4.5,
          1.4,
          6,
          2.4 + pressure * 0.9,
          7.2 + pressure * 2.8,
          1.2,
          -24
        );
      });
    },
    sfx: (_ctx, loud) => playWindpumpTwang(loud),
  },

  // Wave 1 Hero: windmill - sails spin off rapidly like a giant runaway
  // pinwheel and settle flat while a billowing white flour cloud erupts.
  {
    id: 'windmill',
    match: ({firstType}) => firstType === 'windmillBase',
    weight: 'house',
    heavyHaptic: true,
    onHit(ctx) {
      const {group, parts, cx, base, cz, height, radius, dx, dz, kts, dust} =
        ctx;
      const axis = new THREE.Vector3(dz, 0, -dx).normalize();
      const fwd = Math.min(28, Math.max(15, kts * 0.16));
      parts.forEach((part, k) => {
        const m = copyMatrix(part);
        const source = {object: part.object, k};
        if (part.type === 'windmillBase') {
          spawnFoldPiece(group, part.type, m, null, source, cx, base, cz, axis);
        } else if (part.type === 'windmillBlades') {
          // Match the sails' live shader angle before detaching
          _m.fromArray(m).multiply(
            _r.makeRotationZ(-SAIL_SPIN * animationUniforms.uTime.value)
          );
          _m.toArray(m);
          const box = partBox(part.type, m, 0);
          const bcx = (box.min.x + box.max.x) * 0.5;
          const bcy = (box.min.y + box.max.y) * 0.5;
          const bcz = (box.min.z + box.max.z) * 0.5;
          // Spin rapidly around the sails' hub axle while smoothly pitching flat
          // so the giant pinwheel settles cleanly on the ground
          const hubAxis = new THREE.Vector3(m[8], m[9], m[10]).normalize();
          const flipAxis = new THREE.Vector3(m[0], m[1], m[2]).normalize();
          const piece = addPiece(part.type, m, null, group, source);
          bouncePiece(piece, bcx, bcy, bcz, {
            vx: dx * fwd * 1.1 + rand(-3, 3),
            vy: rand(11, 16),
            vz: dz * fwd * 1.1 + rand(-3, 3),
            axis: hubAxis,
            flipAxis,
            flipTarget: Math.PI / 2,
            flipTime: 0.95,
            spin: -rand(11, 15),
            gravity: GRAVITY * 0.68,
            drag: 0.15,
            maxBounces: 2,
            restitution: 0.34,
            friction: 0.58,
            spinDrag: 0.68,
            restOffset: 1.4,
            onStep(p, dt) {
              const a = p.anim;
              a.accum += dt;
              if (a.accum >= 0.065 && !a.done) {
                a.accum = 0;
                cloudBurst(
                  a.x,
                  a.y,
                  a.z,
                  4,
                  3,
                  FLOUR,
                  4,
                  4.5,
                  13,
                  3,
                  0.72,
                  2.2
                );
              }
            },
            onLand(p) {
              const a = p.anim;
              cloudBurst(
                a.x,
                a.y + 1,
                a.z,
                8,
                4,
                FLOUR,
                22,
                5.5,
                16,
                7,
                0.78,
                2.8
              );
            },
          });
        }
      });
      spawnRubbleBurst(group, cx, base, cz, height, radius, dx, dz, kts, 12, [
        PLASTER,
        [0.58, 0.44, 0.3],
      ]);
      // Billowing white flour bomb + base masonry dust
      cloudBurst(
        cx,
        base + 4,
        cz,
        radius * 1.05,
        height * 0.7,
        FLOUR,
        58,
        8,
        24,
        12,
        0.84,
        4.0
      );
      cloudBurst(
        cx,
        base + 1,
        cz,
        radius * 0.8,
        6,
        dust,
        18,
        5,
        15,
        6,
        0.6,
        2.6
      );
    },
    sfx: (_ctx, loud) => playWindmillWhirl(loud),
  },

  // Wave 1 Hero: ferris_wheel - wheel ring detaches from the buckling frame and
  // rolls upright across the terrain like a runaway wheel before wobbling and
  // tipping over flat.
  {
    id: 'ferris_wheel',
    match: ({parts}) => parts.some((p) => p.discYaw !== undefined),
    weight: 'house',
    heavyHaptic: true,
    onHit(ctx) {
      const {
        group,
        parts,
        cx,
        base,
        cz,
        height,
        radius,
        dx,
        dz,
        kts,
        mine,
        spec,
        dust,
      } = ctx;
      const axis = new THREE.Vector3(dz, 0, -dx).normalize();
      const fwd = Math.min(FLING_MAX, Math.max(14, kts * 0.14));
      parts.forEach((part, k) => {
        const source = {object: part.object, k};
        const m = copyMatrix(part);
        if (part.role === 'fold') {
          spawnFoldPiece(group, part.type, m, null, source, cx, base, cz, axis);
        } else if (part.discYaw !== undefined) {
          // Detached wheel ring rolls upright along its world plane (local +X)
          const box = _box.setFromObject(part.object);
          const wcx = (box.min.x + box.max.x) * 0.5;
          const wcy = (box.min.y + box.max.y) * 0.5;
          const wcz = (box.min.z + box.max.z) * 0.5;
          const cyaw = Math.cos(part.discYaw);
          const syaw = Math.sin(part.discYaw);
          // Local +X in world space for rotation.y = discYaw is (cos, 0, -sin)
          const planeX = cyaw;
          const planeZ = -syaw;
          const sign = dx * planeX + dz * planeZ >= 0 ? 1 : -1;
          const ux = planeX * sign;
          const uz = planeZ * sign;
          const wheelR = Math.max(20, (box.max.y - box.min.y) * 0.48);
          const piece = addPiece(part.type, m, null, group, source);
          piece.m0 = m.slice();
          piece.anim = {
            kind: 'runawayWheel',
            from: new THREE.Vector3(wcx, wcy, wcz),
            x: wcx,
            y: wcy,
            z: wcz,
            ux,
            uz,
            axle: new THREE.Vector3(uz, 0, -ux).normalize(),
            rollAxis: new THREE.Vector3(ux, 0, uz).normalize(),
            speed: Math.min(64, Math.max(44, kts * 0.4)),
            vy: 3,
            radius: wheelR,
            thickness: 5.5,
            rollAngle: 0,
            tilt: 0,
            tiltVel: 0,
            wobblePhase: 0,
            tipDir: dx * uz - dz * ux >= 0 ? 1 : -1,
            phase: 'roll',
            rollTime: 0,
            maxRollTime: 1.9,
            drag: 8.5,
            gravity: GRAVITY,
            accum: 0,
            justTouchdown: false,
            justTipped: false,
            done: false,
            onStep(p, dt) {
              const a = p.anim;
              a.accum += dt;
              if (a.accum >= 0.055 && a.speed > 5) {
                a.accum = 0;
                const gy = groundFloor(a.x, a.z);
                const d = sampleGroundColor(a.x, a.z, _dust)
                  ? _dust.lerp(DUST, 0.5)
                  : DUST;
                cloudBurst(
                  a.x,
                  gy + 1.5,
                  a.z,
                  9,
                  4.5,
                  d,
                  10,
                  6,
                  17,
                  6,
                  0.7,
                  2.4
                );
              }
            },
            onTouchdown(p) {
              const a = p.anim;
              const gy = groundFloor(a.x, a.z);
              cloudBurst(
                a.x,
                gy + 1,
                a.z,
                12,
                5,
                dust,
                22,
                6,
                18,
                8,
                0.76,
                2.6
              );
              sparkBurst(
                a.x,
                gy + 2,
                a.z,
                20,
                STEEL_SPARK_A,
                STEEL_SPARK_B,
                32,
                -38,
                3.0
              );
            },
            onLand(p) {
              const a = p.anim;
              const gy = groundFloor(a.x, a.z);
              cloudBurst(
                a.x,
                gy + 2,
                a.z,
                28,
                10,
                dust,
                54,
                9,
                28,
                13,
                0.84,
                3.8
              );
              sparkBurst(
                a.x,
                gy + 4,
                a.z,
                28,
                STEEL_SPARK_A,
                STEEL_SPARK_B,
                36,
                -38,
                3.2
              );
              const loud = hearLoud(a.x, gy, a.z, mine);
              if (loud > 0.02) playSmashSound(true, loud, 0);
            },
          };
          moving.add(piece);
        } else if (part.role === 'fling') {
          const box = _box.setFromObject(part.object);
          const gcx = (box.min.x + box.max.x) * 0.5;
          const gcy = (box.min.y + box.max.y) * 0.5;
          const gcz = (box.min.z + box.max.z) * 0.5;
          let rx = gcx - cx;
          let rz = gcz - cz;
          const rl = Math.hypot(rx, rz);
          if (rl > 0.5) {
            rx /= rl;
            rz /= rl;
          } else {
            const ang = rand(0, Math.PI * 2);
            rx = Math.cos(ang);
            rz = Math.sin(ang);
          }
          const outSpd = rand(10, 19);
          const piece = addPiece(part.type, m, null, group, source);
          bouncePiece(piece, gcx, gcy, gcz, {
            vx: rx * outSpd + dx * fwd * rand(0.35, 0.75) + rand(-3, 3),
            vy: rand(6, 13),
            vz: rz * outSpd + dz * fwd * rand(0.35, 0.75) + rand(-3, 3),
            axis: new THREE.Vector3(
              rand(-1, 1),
              rand(-0.4, 0.4),
              rand(-1, 1)
            ).normalize(),
            spin: rand(2.5, 5.2),
            maxBounces: 1,
            restitution: 0.34,
            restOffset: 2.5,
            onLand(p) {
              const a = p.anim;
              sparkBurst(
                a.x,
                a.y,
                a.z,
                8,
                STEEL_SPARK_A,
                STEEL_SPARK_B,
                18,
                -38,
                2.0
              );
            },
          });
        }
      });
      spawnRubbleBurst(
        group,
        cx,
        base,
        cz,
        height * 0.6,
        radius * 0.6,
        dx,
        dz,
        kts,
        spec?.rubble ?? BREAK.RUBBLE.ferris_wheel,
        [
          [0.38, 0.61, 0.68],
          [0.92, 0.9, 0.86],
        ]
      );
      sparkBurst(
        cx,
        base + 42,
        cz,
        30,
        STEEL_SPARK_A,
        STEEL_SPARK_B,
        38,
        -38,
        3.2
      );
      cloudBurst(cx, base + 2, cz, 18, 12, dust, 38, 7, 22, 10, 0.76, 3.2);
    },
    sfx: (_ctx, loud) => playFerrisWheelCrash(loud),
  },

  // Wave 2: Barns & hay barns - walls fold and roof flings while a massive
  // billowing golden straw/chaff cloud and tumbling hay/timber chunks erupt.
  {
    id: 'barn',
    match: ({firstType}) =>
      /^(barnBody|timberBarnBody|hayBarnBody)$/.test(firstType),
    weight: 'house',
    heavyHaptic: true,
    onHit(ctx) {
      const {
        group,
        parts,
        cx,
        base,
        cz,
        top,
        height,
        radius,
        dx,
        dz,
        kts,
        spec,
        dust,
      } = ctx;
      collapse(group, parts, cx, base, cz, top, radius, dx, dz, kts, spec);
      spawnRubbleBurst(
        group,
        cx,
        base,
        cz,
        height * 0.75,
        radius,
        dx,
        dz,
        kts,
        14,
        [
          [0.92, 0.82, 0.42],
          [0.82, 0.66, 0.28],
          [0.64, 0.24, 0.18],
        ]
      );
      // Massive golden straw/chaff plume that billows brightly and clears by 3 s
      cloudBurst(
        cx,
        base + 4,
        cz,
        Math.max(11, radius * 1.05),
        Math.max(11, height * 0.72),
        STRAW,
        56,
        7,
        18,
        11,
        0.82,
        2.3
      );
      cloudBurst(
        cx,
        base + 1,
        cz,
        radius * 0.75,
        5,
        dust,
        16,
        4.5,
        12,
        5,
        0.56,
        2.0
      );
    },
    sfx: (_ctx, loud) => playBarnChaffBurst(loud),
  },

  // Wave 2: Grain silos - dome roof pops high and bounces off while the tall
  // silo drum buckles and bursts open in a golden grain/chaff cloud.
  {
    id: 'barnSilo',
    match: ({firstType}) => firstType === 'barnSiloBody',
    weight: 'house',
    heavyHaptic: true,
    onHit(ctx) {
      const {group, parts, cx, base, cz, height, radius, dx, dz, kts, dust} =
        ctx;
      const axis = new THREE.Vector3(dz, 0, -dx).normalize();
      const fwd = Math.min(26, Math.max(12, kts * 0.15));
      parts.forEach((part, k) => {
        const m = copyMatrix(part);
        const source = {object: part.object, k};
        if (part.type === 'barnSiloRoof') {
          const box = partBox(part.type, m, 0);
          const rcx = (box.min.x + box.max.x) * 0.5;
          const rcy = (box.min.y + box.max.y) * 0.5;
          const rcz = (box.min.z + box.max.z) * 0.5;
          const piece = addPiece(part.type, m, copyColor(part), group, source);
          bouncePiece(piece, rcx, rcy, rcz, {
            vx: dx * fwd + rand(-4, 4),
            vy: rand(16, 22),
            vz: dz * fwd + rand(-4, 4),
            axis: new THREE.Vector3(dz, rand(-0.3, 0.3), -dx).normalize(),
            spin: rand(3.5, 5.5),
            maxBounces: 2,
            restitution: 0.42,
            friction: 0.62,
            restOffset: 2.2,
            onLand(p) {
              const a = p.anim;
              cloudBurst(a.x, a.y, a.z, 5, 3, STRAW, 14, 4, 12, 5, 0.72, 2.2);
            },
          });
        } else {
          spawnFoldPiece(
            group,
            part.type,
            m,
            copyColor(part),
            source,
            cx,
            base,
            cz,
            axis
          );
        }
      });
      spawnRubbleBurst(
        group,
        cx,
        base,
        cz,
        height * 0.8,
        radius,
        dx,
        dz,
        kts,
        12,
        [
          [0.94, 0.84, 0.44],
          [0.82, 0.68, 0.3],
        ]
      );
      cloudBurst(
        cx,
        base + height * 0.45,
        cz,
        Math.max(8, radius * 1.4),
        Math.max(10, height * 0.55),
        STRAW,
        52,
        6.5,
        21,
        15,
        0.85,
        3.8
      );
      cloudBurst(cx, base + 1, cz, radius, 4, dust, 14, 4, 12, 5, 0.58, 2.2);
    },
    sfx: (_ctx, loud) => playBarnChaffBurst(loud),
  },

  // Wave 2: Fire lookout tower - timber trestle snaps and folds, upper cab
  // tumbles with radio sparks, and a stray red signal flare pops skyward!
  {
    id: 'fireLookout',
    match: ({firstType}) => firstType === 'fireLookout',
    weight: 'house',
    heavyHaptic: true,
    onHit(ctx) {
      const {group, parts, x, base, z, dx, dz, kts, dust} = ctx;
      const m0 = copyMatrix(parts[0]);
      const axis = new THREE.Vector3(dz, 0, -dx).normalize();
      // 1. Braced timber legs buckle and fold down
      spawnFoldPiece(
        group,
        'fireLookoutLegs',
        m0.slice(),
        null,
        null,
        x,
        base,
        z,
        axis
      );
      // 2. Upper observation cab shears off, tumbles, and bounces on the turf
      const cabM = m0.slice();
      const cabBox = partBox('fireLookoutCab', cabM, 0);
      const ccx = (cabBox.min.x + cabBox.max.x) * 0.5;
      const ccy = (cabBox.min.y + cabBox.max.y) * 0.5;
      const ccz = (cabBox.min.z + cabBox.max.z) * 0.5;
      const fwd = Math.min(24, Math.max(13, kts * 0.15));
      const cabPiece = addPiece('fireLookoutCab', cabM, null, group);
      bouncePiece(cabPiece, ccx, ccy, ccz, {
        vx: dx * fwd + rand(-2.5, 2.5),
        vy: rand(7, 11),
        vz: dz * fwd + rand(-2.5, 2.5),
        axis: new THREE.Vector3(dz, rand(-0.25, 0.25), -dx).normalize(),
        spin: rand(2.2, 3.4),
        maxBounces: 2,
        restitution: 0.34,
        friction: 0.56,
        restOffset: 4.5,
        onLand(p) {
          const a = p.anim;
          cloudBurst(a.x, a.y, a.z, 9, 4, dust, 22, 5, 14, 6, 0.72, 2.4);
          sparkBurst(
            a.x,
            a.y + 2,
            a.z,
            14,
            ELECTRIC_A,
            STEEL_SPARK_B,
            20,
            -40,
            2.0
          );
        },
      });
      // Snapping timber chunks + bright radio antenna sparks at the deck collar
      spawnRubbleBurst(group, x, base, z, 30, 8, dx, dz, kts, 10, [
        [0.64, 0.5, 0.36],
        [0.78, 0.7, 0.56],
      ]);
      sparkBurst(ccx, ccy + 3, ccz, 30, ELECTRIC_A, ELECTRIC_B, 34, -36, 3.2);
      sparkBurst(ccx, ccy + 1, ccz, 22, STEEL_SPARK_A, FLARE_RED, 28, -36, 2.8);
      cloudBurst(x, base + 2, z, 9, 6, dust, 18, 5, 14, 6, 0.65, 2.4);
      // 3. Stray red signal flare popping high into the sky with blazing
      //    crimson head and drifting pink-red smoke ribbon
      const flare = {
        x: ccx,
        y: ccy + 4,
        z: ccz,
        vx: dx * 10 + rand(-4, 4),
        vy: 54,
        vz: dz * 10 + rand(-4, 4),
        age: 0,
        duration: 2.9,
        drag: 0.52,
        gravity: -14,
        done: false,
      };
      addEmitter(group, ccx, ccy + 4, ccz, flare.duration, (e, dt) => {
        stepFlareArc(flare, dt);
        e.accum += dt;
        if (e.accum < 0.04) return;
        e.accum = 0;
        if (flare.done) return;
        sparkBurst(
          flare.x,
          flare.y,
          flare.z,
          6,
          FLARE_CORE,
          FLARE_RED,
          12,
          -14,
          3.2
        );
        cloudBurst(
          flare.x,
          flare.y,
          flare.z,
          1.4,
          1.2,
          FLARE_SMOKE,
          3,
          3.2,
          10.5,
          2.5,
          0.74,
          2.6
        );
      });
    },
    sfx: (_ctx, loud) => playLookoutFlare(loud),
  },

  // Wave 2: Streetlights & breakwater beacons - snappy wingtip/buggy clips
  // trigger an electric spark shower, glass bulb pop, and sputtering wire arcs,
  // while clamping the fallen pole flat onto the road surface.
  {
    id: 'streetlight',
    match: ({firstType}) =>
      firstType === 'streetlightPole' ||
      firstType === 'breakwaterBeacon' ||
      firstType === 'xmasLampPost',
    weight: 'light',
    onHit(ctx) {
      const {
        group,
        parts,
        firstType,
        x,
        base,
        z,
        top,
        height,
        radius,
        dx,
        dz,
        kts,
        dust,
      } = ctx;
      const thickness = Math.max(0.9, (radius / BREAK.TREE_REACH) * 0.45);
      // Topple the vertical pole flat onto the asphalt while snapping the
      // cantilevered arm & dead lamp head off to skitter visibly on top of the
      // road (so the L-arm never stabs underground!)
      const poleParts = firstType === 'streetlightPole' ? [parts[0]] : parts;
      const anim = topple(
        group,
        poleParts,
        x,
        base,
        z,
        height,
        thickness,
        dx,
        dz,
        kts,
        false
      );
      anim.rest = Math.min(anim.rest, Math.PI * 0.49);
      // Locate lamp bulb head (arm tip for streetlight, top for beacon)
      let lx = x;
      let ly = top - 1;
      let lz = z;
      const bulbPart = parts.find((p) => p.type === 'streetlightBulb');
      if (bulbPart) {
        const b = partBox(bulbPart.type, copyMatrix(bulbPart), 0);
        lx = (b.min.x + b.max.x) * 0.5;
        ly = (b.min.y + b.max.y) * 0.5;
        lz = (b.min.z + b.max.z) * 0.5;
      }
      if (firstType === 'streetlightPole') {
        const fwd = Math.min(22, Math.max(10, kts * 0.12));
        parts.forEach((part, k) => {
          if (k === 0 || GOES_OUT.test(part.type)) return;
          const m = copyMatrix(part);
          const b = partBox(part.type, m, 0);
          const pcx = (b.min.x + b.max.x) * 0.5;
          const pcy = (b.min.y + b.max.y) * 0.5;
          const pcz = (b.min.z + b.max.z) * 0.5;
          const piece = addPiece(part.type, m, copyColor(part), group, {
            object: part.object,
            k,
          });
          bouncePiece(piece, pcx, pcy, pcz, {
            vx: dx * fwd + rand(-3, 3),
            vy: rand(4, 8),
            vz: dz * fwd + rand(-3, 3),
            axis: new THREE.Vector3(0, 1, 0),
            spin: rand(3.5, 6.5) * (k % 2 ? 1 : -1),
            maxBounces: 2,
            restitution: 0.36,
            friction: 0.62,
            restOffset: 0.8,
            onLand(p) {
              const a = p.anim;
              sparkBurst(
                a.x,
                a.y + 0.4,
                a.z,
                14,
                ELECTRIC_A,
                ELECTRIC_B,
                22,
                -36,
                2.2
              );
            },
          });
        });
      }
      anim.onLand = () => {
        const ix = x + dx * height * 0.88;
        const iz = z + dz * height * 0.88;
        const iy = Math.max(base, groundFloor(ix, iz));
        sparkBurst(ix, iy + 1.2, iz, 24, ELECTRIC_A, ELECTRIC_B, 28, -36, 2.5);
        sparkBurst(
          ix,
          iy + 1.2,
          iz,
          12,
          LANTERN_GOLD,
          LANTERN_GLASS,
          20,
          -34,
          2.0
        );
        cloudBurst(ix, iy + 0.8, iz, 3.5, 2, dust, 10, 2.5, 8, 3.5, 0.58, 1.6);
      };
      // Bright electric spark shower + crisp glass bulb pop
      sparkBurst(lx, ly, lz, 36, ELECTRIC_A, ELECTRIC_B, 34, -34, 2.8);
      sparkBurst(lx, ly, lz, 16, LANTERN_GOLD, LANTERN_GLASS, 24, -32, 2.2);
      cloudBurst(lx, ly, lz, 2.5, 2, ELECTRIC_A, 10, 2.4, 7.5, 3, 0.55, 0.7);
      if (firstType === 'breakwaterBeacon') {
        waterJet(
          x,
          WATER_LEVEL + 0.5,
          z,
          dx * 6,
          26,
          dz * 6,
          3,
          12,
          2.4,
          7.5,
          1.1,
          -28
        );
      } else {
        cloudBurst(x, base + 1, z, 3, 2, dust, 8, 2.5, 7, 3, 0.52, 1.4);
      }
      // Residual sputtering live-wire sparks at the snapped base stump (2.2 s)
      addEmitter(group, x, base + 1.2, z, 2.2, (e, dt) => {
        e.accum += dt;
        if (e.accum < 0.11) return;
        e.accum = 0;
        const fade = Math.max(0.25, 1 - e.age / e.duration);
        sparkBurst(
          e.x,
          e.y,
          e.z,
          Math.max(4, Math.round(9 * fade)),
          ELECTRIC_A,
          ELECTRIC_B,
          18 + 8 * fade,
          -36,
          2.2
        );
      });
    },
    sfx: (_ctx, loud) => playElectricZap(loud),
  },

  // Wave 2: Camper trailers (trailer0-3) - launch and bounce end-over-end like
  // a lively tin can with bright metallic sparks, warm dust puffs, and clangs.
  {
    id: 'trailer',
    match: ({firstType}) => /^trailer[0-3]$/.test(firstType),
    weight: 'tree',
    onHit(ctx) {
      const {group, parts, x, base, z, dx, dz, kts, mine} = ctx;
      const m = copyMatrix(parts[0]);
      const box = partBox(parts[0].type, m, 0);
      const tcx = (box.min.x + box.max.x) * 0.5;
      const tcy = (box.min.y + box.max.y) * 0.5;
      const tcz = (box.min.z + box.max.z) * 0.5;
      const fwd = Math.min(40, Math.max(24, kts * 0.28));
      const piece = addPiece(parts[0].type, m, copyColor(parts[0]), group);
      bouncePiece(piece, tcx, tcy, tcz, {
        vx: dx * fwd + rand(-3, 3),
        vy: rand(22, 27),
        vz: dz * fwd + rand(-3, 3),
        axis: new THREE.Vector3(dz, rand(-0.35, 0.35), -dx).normalize(),
        spin: rand(6.4, 8.8),
        gravity: GRAVITY * 0.72,
        maxBounces: 3,
        restitution: 0.56,
        friction: 0.78,
        spinDrag: 0.76,
        restOffset: Math.max(2.6, (box.max.y - box.min.y) * 0.36),
        onLand(p, impactSpeed) {
          const a = p.anim;
          cloudBurst(
            a.x,
            a.y - 1,
            a.z,
            7.5,
            3.5,
            STRAW,
            22,
            4.5,
            14,
            7,
            0.8,
            2.2
          );
          sparkBurst(
            a.x,
            a.y + 0.5,
            a.z,
            24,
            STEEL_SPARK_A,
            STEEL_SPARK_B,
            32,
            -36,
            3.2
          );
          if (impactSpeed > 10) {
            const loud = hearLoud(a.x, a.y, a.z, mine) * 0.55;
            if (loud > 0.03) playTinCanClatter(loud);
          }
        },
      });
      sparkBurst(tcx, tcy, tcz, 28, STEEL_SPARK_A, STEEL_SPARK_B, 34, -36, 3.2);
      cloudBurst(x, base + 1, z, 7, 4, STRAW, 22, 4.5, 14, 7, 0.78, 2.2);
    },
    sfx: (_ctx, loud) => playTinCanClatter(loud),
  },

  // Wave 2: Farm tractors - metallic tin-can flip with diesel exhaust puff
  // and sparks instead of generic small-prop collapse.
  {
    id: 'tractor',
    match: ({firstType}) => /^tractor/.test(firstType),
    weight: 'tree',
    onHit(ctx) {
      const {group, parts, x, base, z, dx, dz, kts, dust} = ctx;
      const fwd = Math.min(28, Math.max(14, kts * 0.18));
      parts.forEach((part, k) => {
        if (GOES_OUT.test(part.type)) return;
        const m = copyMatrix(part);
        const box = partBox(part.type, m, 0);
        const pcx = (box.min.x + box.max.x) * 0.5;
        const pcy = (box.min.y + box.max.y) * 0.5;
        const pcz = (box.min.z + box.max.z) * 0.5;
        const piece = addPiece(part.type, m, copyColor(part), group, {
          object: part.object,
          k,
        });
        bouncePiece(piece, pcx, pcy, pcz, {
          vx: dx * fwd * (k === 0 ? 1 : 1.15) + rand(-3, 3),
          vy: rand(10, 15) + (k > 0 ? 3 : 0),
          vz: dz * fwd * (k === 0 ? 1 : 1.15) + rand(-3, 3),
          axis: new THREE.Vector3(dz, rand(-0.4, 0.4), -dx).normalize(),
          spin: rand(4.0, 6.8),
          maxBounces: 2,
          restitution: 0.4,
          friction: 0.65,
          restOffset: 1.8,
          onLand(p) {
            const a = p.anim;
            sparkBurst(
              a.x,
              a.y,
              a.z,
              12,
              STEEL_SPARK_A,
              STEEL_SPARK_B,
              22,
              -38,
              2.2
            );
            cloudBurst(a.x, a.y, a.z, 4, 2.5, dust, 10, 3.5, 9.5, 4, 0.65, 1.8);
          },
        });
      });
      sparkBurst(
        x,
        base + 3,
        z,
        18,
        STEEL_SPARK_A,
        STEEL_SPARK_B,
        24,
        -38,
        2.2
      );
      cloudBurst(
        x,
        base + 4,
        z,
        4.5,
        3,
        EXHAUST_DARK,
        18,
        3.5,
        12,
        9,
        0.72,
        2.6
      );
      cloudBurst(x, base + 1, z, 5, 2.5, dust, 12, 3.5, 10, 4, 0.6, 1.8);
    },
    sfx: (_ctx, loud) => playTinCanClatter(loud),
  },

  // Wave 2: Lighthouse tower - Fresnel glass lantern shatters dark in a crisp
  // blinding white-gold flash & fast-falling glass shards as the beam cuts out,
  // then the heavy masonry tower topples into a huge coastal dust/rubble slam.
  {
    id: 'lighthouse',
    match: ({spec}) => spec?.tag === 'lighthouse',
    weight: 'house',
    heavyHaptic: true,
    onHit(ctx) {
      const {group, parts, x, base, z, top, height, radius, dx, dz, kts, dust} =
        ctx;
      const thickness = Math.max(4, (radius / BREAK.TREE_REACH) * 0.45);
      // Only topple the masonry tower shaft (parts[0]); the glowing lantern
      // glass (parts[1]) and lit slit windows (parts[2]) shatter & go dark!
      const towerParts = parts.length > 1 ? [parts[0]] : parts;
      const anim = topple(
        group,
        towerParts,
        x,
        base,
        z,
        height,
        thickness,
        dx,
        dz,
        kts,
        false
      );
      anim.rest = Math.min(anim.rest, Math.PI * 0.48);
      anim.onLand = () => {
        for (const frac of [0.32, 0.58, 0.82]) {
          const sx = x + dx * height * frac;
          const sz = z + dz * height * frac;
          const sy = Math.max(base - 4, groundFloor(sx, sz));
          cloudBurst(sx, sy + 2, sz, 18, 9, dust, 32, 8, 24, 12, 0.82, 3.0);
          if (sy <= WATER_LEVEL + 2) {
            waterDeluge(sx, WATER_LEVEL + 1, sz, 18, 42);
          }
        }
        const mx = x + dx * height * 0.55;
        const mz = z + dz * height * 0.55;
        spawnRubbleBurst(group, mx, base, mz, 14, 20, dx, dz, kts, 16, [
          [0.78, 0.76, 0.72],
          [0.64, 0.22, 0.2],
        ]);
      };
      // Brief intense white-gold lantern flash (0.28 s) + fast-falling bright
      // Fresnel glass shards so no lingering smudge hovers in empty sky
      const ly = top - 16;
      sparkBurst(x, ly, z, 46, LANTERN_GOLD, LANTERN_GLASS, 46, -68, 4.2);
      sparkBurst(x, ly, z, 28, ELECTRIC_A, LANTERN_GOLD, 34, -58, 3.6);
      cloudBurst(x, ly, z, 9, 7, LANTERN_GLASS, 24, 8, 22, 4, 0.86, 0.28);
      spawnRubbleBurst(group, x, ly - 4, z, 10, 8, dx, dz, kts, 12, [
        [0.9, 0.98, 1.0],
        [1.0, 0.95, 0.7],
      ]);
      cloudBurst(x, base + 2, z, 14, 6, dust, 24, 6, 17, 7, 0.68, 2.4);
    },
    sfx: (_ctx, loud) => playLighthouseShatter(loud),
  },

  // Crystal clusters
  {
    id: 'crystal',
    match: ({firstType}) => firstType === 'crystal',
    weight: 'tree',
    isCrystal: true,
    onHit(ctx) {
      const {group, parts, x, base, z, height, dx, dz, kts, dust} = ctx;
      shatterCrystal(group, parts[0], base, dx, dz, kts);
      const col = crystalColor(parts[0]);
      _shardColor.fromArray(col);
      sparkBurst(
        x,
        base + Math.max(3, height * 0.45),
        z,
        36,
        _shardColor,
        SHARD_WHITE,
        30,
        -24,
        2.6
      );
      propPuffs(x, base, z, 3, 2, dust, 6, 4, 2);
    },
    sfx: (_ctx, loud) => playShatter(loud),
  },

  // Wave 4: Piers - chunky full-width warm-tan planks & dark-brown pilings
  // spawned in the pier's exact local coordinate frame (including both arms of
  // pierDeckL), rippling sequentially like dominoes with strict water-only
  // splash gating and floating planks.
  {
    id: 'pier',
    match: ({firstType}) => firstType.startsWith('pierDeck'),
    weight: 'house',
    heavyHaptic: true,
    onHit(ctx) {
      const {group, parts, firstType, dx, dz, kts, dust} = ctx;
      const m = copyMatrix(parts[0]);
      const isEll = firstType === 'pierDeckL';
      _m0.fromArray(m);
      const basePos = new THREE.Vector3();
      const baseQuat = new THREE.Quaternion();
      const baseScale = new THREE.Vector3();
      _m0.decompose(basePos, baseQuat, baseScale);
      const sxScale = baseScale.x || 1;
      const syScale = baseScale.y || 1;
      const szScale = baseScale.z || 1;
      // Local +z runs from shore out into open water; local +x is across main deck
      const seaDir = new THREE.Vector3(0, 0, 1)
        .applyQuaternion(baseQuat)
        .setY(0)
        .normalize();
      const acrossDir = new THREE.Vector3(1, 0, 0)
        .applyQuaternion(baseQuat)
        .setY(0)
        .normalize();
      const fwd = Math.min(18, Math.max(8, kts * 0.1));
      const plankColors = [
        [0.77, 0.58, 0.34],
        [0.71, 0.52, 0.29],
        [0.82, 0.64, 0.4],
      ];
      const pilingColor = [0.36, 0.23, 0.12];
      const S = 3.5;
      const deckY = 1.2 * S;
      const spawnPlank = (
        lx,
        lz,
        wX,
        wZ,
        delay,
        flipAxis,
        colorIdx,
        makeSplash
      ) => {
        const wp = new THREE.Vector3(lx, deckY, lz).applyMatrix4(_m0);
        _m.compose(
          wp,
          baseQuat,
          _s.set(wX * sxScale, 0.78 * syScale, wZ * szScale)
        );
        const plank = addPiece(
          'rubble',
          _m.toArray(new Float32Array(16)),
          plankColors[colorIdx % plankColors.length],
          group
        );
        const side = (colorIdx % 2 === 0 ? 1 : -1) * rand(2.0, 5.5);
        bouncePiece(plank, wp.x, wp.y, wp.z, {
          delay,
          vx: seaDir.x * rand(6, 11) + acrossDir.x * side + dx * fwd * 0.25,
          vy: 11 + (colorIdx % 4) * 2.4 + delay * 9,
          vz: seaDir.z * rand(6, 11) + acrossDir.z * side + dz * fwd * 0.25,
          axis: flipAxis.clone(),
          spin: rand(5.5, 9.0) * (colorIdx % 2 === 0 ? 1 : -1),
          settleAngle: 0,
          gravity: GRAVITY * 0.88,
          maxBounces: 1,
          restitution: 0.22,
          friction: 0.46,
          restOffset: 0.42,
          onLand: makeSplash
            ? (p) => {
                const a = p.anim;
                if (a.landedOnce) return;
                a.landedOnce = true;
                if (getElevation(a.x, a.z) < WATER_LEVEL - 1.5) {
                  waterJet(
                    a.x,
                    WATER_LEVEL + 0.4,
                    a.z,
                    0,
                    28,
                    0,
                    2.4,
                    8,
                    2.2,
                    6.5,
                    1.15,
                    -30
                  );
                  bubbleRing(a.x, WATER_LEVEL + 0.2, a.z, 3.8, 12);
                } else {
                  cloudBurst(
                    a.x,
                    a.y,
                    a.z,
                    2.5,
                    1.5,
                    dust,
                    6,
                    2,
                    5.5,
                    3,
                    0.55,
                    1.2
                  );
                }
              }
            : null,
        });
      };
      const spawnPiling = (lx, lz, sideSign, delay) => {
        const wp = new THREE.Vector3(lx, deckY * 0.55, lz).applyMatrix4(_m0);
        _m.compose(
          wp,
          baseQuat,
          _s.set(1.35 * sxScale, 5.0 * syScale, 1.35 * szScale)
        );
        const post = addPiece(
          'rubble',
          _m.toArray(new Float32Array(16)),
          pilingColor,
          group
        );
        bouncePiece(post, wp.x, wp.y, wp.z, {
          delay,
          vx: seaDir.x * rand(3, 7) + acrossDir.x * sideSign * 5.5,
          vy: rand(6, 10),
          vz: seaDir.z * rand(3, 7) + acrossDir.z * sideSign * 5.5,
          axis: seaDir.clone(),
          spin: rand(3.5, 6.0) * sideSign,
          settleAngle: Math.PI / 2,
          gravity: GRAVITY * 0.9,
          maxBounces: 1,
          restitution: 0.2,
          restOffset: 0.65,
        });
      };
      // 1. Main pier run along local +z (0 .. 9*S, or 0 .. 12*S with L-corner)
      const mainEnd = (isEll ? 12 : 9) * S;
      const mainCount = isEll ? 13 : 11;
      const mainStep = (mainEnd / mainCount) * 0.88;
      for (let i = 0; i < mainCount; i++) {
        const u = (i + 0.5) / mainCount;
        spawnPlank(
          0,
          u * mainEnd,
          3.8 * S,
          mainStep,
          u * 0.36,
          acrossDir,
          i,
          i % 2 === 0
        );
      }
      const mainPostZs = isEll ? [1.5, 4.5, 7.5, 10.5] : [1.5, 4.5, 7.5];
      mainPostZs.forEach((pz, idx) => {
        spawnPiling(-1.85 * S, pz * S, -1, (idx / mainPostZs.length) * 0.32);
        spawnPiling(1.85 * S, pz * S, 1, (idx / mainPostZs.length) * 0.32);
      });
      // 2. Perpendicular L-arm along local -x (-2*S .. -10*S at z = 10.5*S)
      if (isEll) {
        const armCount = 8;
        const armStep = ((8 * S) / armCount) * 0.88;
        for (let i = 0; i < armCount; i++) {
          const u = (i + 0.5) / armCount;
          const lx = -2 * S - u * 8 * S;
          spawnPlank(
            lx,
            10.5 * S,
            armStep,
            2.9 * S,
            0.34 + u * 0.24,
            seaDir,
            i + 3,
            i % 2 === 0
          );
        }
        for (const [idx, px] of [-4.5, -8.5].entries()) {
          spawnPiling(px * S, 9.15 * S, -1, 0.36 + idx * 0.12);
          spawnPiling(px * S, 11.85 * S, 1, 0.36 + idx * 0.12);
        }
      }
      // 3. Strictly water-gated initial splashes (ONLY over deep open water;
      //    dry shoreline gets warm earthy dust, never cyan water puffs on grass!)
      const splashSamples = [
        [0, 3 * S],
        [0, 6.5 * S],
        [0, 10 * S],
        ...(isEll
          ? [
              [-5 * S, 10.5 * S],
              [-8.5 * S, 10.5 * S],
            ]
          : []),
      ];
      for (const [lx, lz] of splashSamples) {
        const wp = new THREE.Vector3(lx, WATER_LEVEL, lz).applyMatrix4(_m0);
        const elev = getElevation(wp.x, wp.z);
        if (elev < WATER_LEVEL - 1.5) {
          waterJet(
            wp.x,
            WATER_LEVEL + 0.6,
            wp.z,
            seaDir.x * 5,
            40,
            seaDir.z * 5,
            3.4,
            14,
            2.6,
            8.6,
            1.3,
            -28
          );
          bubbleRing(wp.x, WATER_LEVEL + 0.2, wp.z, 5.2, 14);
        } else {
          cloudBurst(
            wp.x,
            elev + 1.2,
            wp.z,
            4.2,
            2.2,
            dust,
            12,
            2.8,
            8.5,
            4.5,
            0.65,
            1.5
          );
        }
      }
    },
    sfx: (_ctx, loud) => playPlankDomino(loud),
  },

  // Icebergs & ice floes
  {
    id: 'ice',
    match: ({firstType}) => ICE.test(firstType),
    weight: ({firstType}) => (firstType === 'iceFloe' ? 'tree' : 'house'),
    heavyHaptic: true,
    onHit(ctx) {
      const {
        group,
        parts,
        cx,
        base,
        cz,
        top,
        height,
        radius,
        dx,
        dz,
        kts,
        spec,
        x,
        z,
      } = ctx;
      collapse(group, parts, cx, base, cz, top, radius, dx, dz, kts, spec);
      propPuffs(
        x,
        WATER_LEVEL,
        z,
        radius,
        4,
        SPRAY,
        Math.round(20 + radius * 2),
        7,
        6
      );
      propPuffs(
        x,
        WATER_LEVEL + height * 0.4,
        z,
        radius * 0.7,
        height * 0.5,
        SNOW,
        Math.round(10 + radius * 2),
        5,
        4
      );
    },
    sfx: (_ctx, loud) => playSmashSound(true, loud, 0),
  },

  // Dry-stone walls
  {
    id: 'stoneWall',
    match: ({firstType}) => /^stoneWall/.test(firstType),
    weight: 'tree',
    heavyHaptic: false,
    onHit(ctx) {
      const {
        group,
        parts,
        firstType,
        cx,
        base,
        cz,
        top,
        radius,
        dx,
        dz,
        kts,
        spec,
        x,
        z,
        dust,
      } = ctx;
      collapse(group, parts, cx, base, cz, top, radius, dx, dz, kts, spec);
      propPuffs(x, base + 1.1, z, 4.5, 2.2, dust, 16, 5, 3);
      if (firstType.includes('Snow')) {
        propPuffs(x, base + 1.6, z, 4.0, 2.4, SNOW, 14, 4, 3);
      }
    },
    sfx: (_ctx, loud) => playStoneWallSound(loud),
  },

  // Generic houses, boulders, and large structures
  {
    id: 'house',
    match: ({kind}) => kind === BREAKABLE.HOUSE,
    weight: ({firstType}) => (ROCKS.test(firstType) ? 'tree' : 'house'),
    heavyHaptic: true,
    onHit(ctx) {
      const {
        group,
        parts,
        firstType,
        cx,
        base,
        cz,
        top,
        height,
        radius,
        dx,
        dz,
        kts,
        spec,
        x,
        z,
        dust,
      } = ctx;
      collapse(group, parts, cx, base, cz, top, radius, dx, dz, kts, spec);
      if (firstType === 'bridgePierShaft' && base < WATER_LEVEL + 2) {
        propPuffs(x, WATER_LEVEL, z, radius, 4, SPRAY, 30, 6, 6);
      }
      const spread = Math.max(8, radius * 0.7);
      const count = Math.min(90, Math.round(40 * (spread / 8)));
      propPuffs(x, base, z, spread, height * 0.6, dust, count, 9, 5);
    },
    sfx(ctx, loud) {
      playSmashSound(true, loud * (hasChimney(ctx.parts) ? 0.85 : 1), 0);
      if (hasChimney(ctx.parts)) playCorkPop(loud * 0.92);
    },
  },

  // Bushes
  {
    id: 'bush',
    match: ({firstType}) => firstType === 'bush',
    weight: 'light',
    onHit(ctx) {
      const {
        group,
        parts,
        cx,
        base,
        cz,
        top,
        height,
        radius,
        dx,
        dz,
        kts,
        spec,
        x,
        z,
      } = ctx;
      collapse(group, parts, cx, base, cz, top, radius, dx, dz, kts, spec);
      const c = parts[0].data?.colors;
      if (c) {
        const o = parts[0].index * 3;
        LEAF_PUFF.setRGB(c[o], c[o + 1], c[o + 2]);
      } else {
        LEAF_PUFF.setHex(0x4a7a3a);
      }
      leafBurst(
        x,
        base + height * 0.4,
        z,
        radius,
        height * 0.6,
        base,
        LEAF_PUFF,
        16,
        LEAF,
        0.8,
        6,
        dx,
        dz,
        Math.min(30, kts * 0.1)
      );
    },
    sfx: (ctx, loud) => playSmashSound(false, loud, ctx.fallTime),
  },

  // Wave 4: Hay bales - lively bouncing roll with a golden straw cloud + wisps
  {
    id: 'hayBale',
    match: ({firstType}) => firstType === 'hayBale',
    weight: 'light',
    onHit(ctx) {
      const {group, parts, x, base, z, dx, dz, kts} = ctx;
      const m = copyMatrix(parts[0]);
      const box = partBox(parts[0].type, m, 0);
      const hcx = (box.min.x + box.max.x) * 0.5;
      const hcy = (box.min.y + box.max.y) * 0.5;
      const hcz = (box.min.z + box.max.z) * 0.5;
      const fwd = Math.min(26, Math.max(13, kts * 0.17));
      const piece = addPiece(parts[0].type, m, copyColor(parts[0]), group);
      bouncePiece(piece, hcx, hcy, hcz, {
        vx: dx * fwd + rand(-3, 3),
        vy: rand(12, 17),
        vz: dz * fwd + rand(-3, 3),
        axis: new THREE.Vector3(dz, rand(-0.2, 0.2), -dx).normalize(),
        spin: rand(5.5, 9.0),
        gravity: GRAVITY * 0.88,
        maxBounces: 2,
        restitution: 0.48,
        friction: 0.68,
        restOffset: Math.max(1.2, (box.max.y - box.min.y) * 0.42),
        onLand(p) {
          const a = p.anim;
          cloudBurst(a.x, a.y, a.z, 3.2, 2, STRAW, 10, 2.5, 7.5, 4, 0.68, 1.3);
        },
      });
      // Golden straw tufts flying outward
      for (let k = 0; k < 6; k++) {
        const ang = (k / 6) * Math.PI * 2 + rand(-0.3, 0.3);
        const px = x + Math.cos(ang) * rand(1.2, 2.5);
        const py = base + rand(1.2, 3.0);
        const pz = z + Math.sin(ang) * rand(1.2, 2.5);
        _m.compose(
          _p.set(px, py, pz),
          _q.setFromEuler(new THREE.Euler(rand(0, 3), rand(0, 3), rand(0, 3))),
          _s.set(rand(0.7, 1.2), 0.35, rand(0.5, 0.9))
        );
        const tuft = addPiece(
          'rubble',
          _m.toArray(new Float32Array(16)),
          [0.92, 0.82, 0.48],
          group
        );
        bouncePiece(tuft, px, py, pz, {
          vx: Math.cos(ang) * rand(7, 13) + dx * fwd * 0.45,
          vy: rand(8, 15),
          vz: Math.sin(ang) * rand(7, 13) + dz * fwd * 0.45,
          axis: new THREE.Vector3(
            rand(-1, 1),
            rand(-1, 1),
            rand(-1, 1)
          ).normalize(),
          spin: rand(7, 12),
          maxBounces: 1,
          restitution: 0.35,
          restOffset: 0.3,
        });
      }
      cloudBurst(x, base + 2, z, 4.8, 3.5, STRAW, 24, 3.5, 10.5, 7, 0.78, 1.8);
    },
    sfx: (_ctx, loud) => playBarnChaffBurst(loud * 0.65),
  },

  // Fallen logs & stumps
  {
    id: 'logOrStump',
    match: ({firstType}) =>
      /^(fallenLog|stump|swampLog|swampStump)$/.test(firstType),
    weight: 'snowman',
    onHit(ctx) {
      const {
        group,
        parts,
        cx,
        base,
        cz,
        top,
        radius,
        dx,
        dz,
        kts,
        spec,
        x,
        z,
        dust,
      } = ctx;
      collapse(group, parts, cx, base, cz, top, radius, dx, dz, kts, spec);
      propPuffs(x, base, z, 3, 2, dust, 10, 4, 2);
    },
    sfx: (ctx, loud) => playSmashSound(false, loud, ctx.fallTime),
  },

  // Wave 3: Campfire - charred logs scatter & bounce radially while a rising
  // ember & spark fountain erupts skyward for 2.3 s.
  {
    id: 'campfire',
    match: ({firstType}) => firstType === 'fireLog',
    weight: 'light',
    onHit(ctx) {
      const {group, parts, x, base, z, dx, dz, kts, dust} = ctx;
      const fwd = Math.min(20, Math.max(8, kts * 0.1));
      parts.forEach((part, k) => {
        if (
          GOES_OUT.test(part.type) ||
          part.type === 'fireCore' ||
          part.type === 'fireSmoke'
        ) {
          return;
        }
        const m = copyMatrix(part);
        const box = partBox(part.type, m, 0);
        const lcx = (box.min.x + box.max.x) * 0.5;
        const lcy = (box.min.y + box.max.y) * 0.5;
        const lcz = (box.min.z + box.max.z) * 0.5;
        const ang =
          (k / Math.max(1, parts.length)) * Math.PI * 2 + rand(-0.4, 0.4);
        const out = rand(8, 15);
        const piece = addPiece(part.type, m, copyColor(part), group, {
          object: part.object,
          k,
        });
        bouncePiece(piece, lcx, lcy, lcz, {
          vx: Math.cos(ang) * out + dx * fwd * 0.45,
          vy: rand(11, 17),
          vz: Math.sin(ang) * out + dz * fwd * 0.45,
          axis: new THREE.Vector3(
            rand(-1, 1),
            rand(-0.5, 0.5),
            rand(-1, 1)
          ).normalize(),
          spin: rand(5, 9),
          maxBounces: 2,
          restitution: 0.42,
          friction: 0.65,
          restOffset: 0.45,
        });
      });
      // Immediate fiery ember eruption + warm smoke puff
      sparkBurst(x, base + 1.5, z, 36, FLARE_CORE, EMBERS, 28, -16, 2.6);
      sparkBurst(x, base + 1.5, z, 22, FLARE_RED, STEEL_SPARK_B, 22, -12, 2.4);
      cloudBurst(x, base + 2, z, 4.5, 3, EMBERS, 16, 3.2, 10, 12, 0.72, 1.8);
      cloudBurst(x, base + 1, z, 3.5, 2, dust, 10, 2.8, 8, 4, 0.55, 1.8);
      // Continuous rising ember & spark fountain (2.3 s)
      addEmitter(group, x, base + 1.0, z, 2.3, (e, dt) => {
        e.accum += dt;
        if (e.accum < 0.055) return;
        e.accum = 0;
        const fade = Math.max(0.2, 1 - e.age / e.duration);
        sparkBurst(
          e.x + rand(-1.5, 1.5),
          e.y,
          e.z + rand(-1.5, 1.5),
          Math.max(4, Math.round(9 * fade)),
          FLARE_CORE,
          FLARE_RED,
          14 + 14 * fade,
          6,
          2.2 * fade + 0.7
        );
        if (Math.random() < 0.5) {
          cloudBurst(
            e.x,
            e.y + 1,
            e.z,
            2.2,
            1.5,
            EMBERS,
            2,
            2.4,
            7.5,
            10 * fade + 4,
            0.48 * fade,
            1.5
          );
        }
      });
    },
    sfx: (_ctx, loud) => playCampfireBurst(loud),
  },

  // Wave 3: Tents (tent0-2) - pop upward briefly on impact, billow open with
  // popping stakes, and flutter side-to-side like a loose canvas parachute.
  {
    id: 'tent',
    match: ({firstType}) => /^tent[0-2]$/.test(firstType),
    weight: 'light',
    onHit(ctx) {
      const {group, parts, x, base, z, dx, dz, kts, dust} = ctx;
      const m = copyMatrix(parts[0]);
      const box = partBox(parts[0].type, m, 0);
      const tcx = (box.min.x + box.max.x) * 0.5;
      const tcy = (box.min.y + box.max.y) * 0.5;
      const tcz = (box.min.z + box.max.z) * 0.5;
      const tentH = Math.max(4, box.max.y - box.min.y);
      const fwd = Math.min(24, Math.max(12, kts * 0.15));
      const piece = addPiece(parts[0].type, m, copyColor(parts[0]), group);
      piece.m0 = m.slice();
      piece.anim = {
        kind: 'parachute',
        from: new THREE.Vector3(tcx, tcy, tcz),
        x: tcx,
        y: tcy,
        z: tcz,
        vx: dx * fwd + rand(-3, 3),
        vy: rand(22, 27),
        vz: dz * fwd + rand(-3, 3),
        perpX: -dz,
        perpZ: dx,
        age: 0,
        swayPhase: rand(0, Math.PI * 2),
        swayRate: rand(5.6, 6.8),
        swayAmp: 0.46,
        swayDrift: 10,
        yaw: 0,
        yawSpin: rand(-1.8, 1.8),
        tiltX: 0,
        tiltZ: 0,
        scaleY: 1.2,
        scaleXZ: 1.15,
        drag: 2.2,
        gravity: -16,
        terminalVy: -8.5,
        restOffset: tentH * 0.28,
        justLanded: false,
        onLand(p) {
          const a = p.anim;
          cloudBurst(a.x, a.y, a.z, 4.5, 2, dust, 14, 3, 9, 4, 0.65, 1.6);
        },
        done: false,
      };
      moving.add(piece);
      // 4 tiny wooden tent stakes ripping loose on gust liftoff
      for (let k = 0; k < 4; k++) {
        const ang = (k / 4) * Math.PI * 2 + 0.4;
        const px = x + Math.cos(ang) * 2.5;
        const py = base + 0.8;
        const pz = z + Math.sin(ang) * 2.5;
        _m.compose(
          _p.set(px, py, pz),
          _q.setFromEuler(new THREE.Euler(rand(0, 3), rand(0, 3), 0)),
          _s.set(0.35, 1.4, 0.35)
        );
        const stake = addPiece(
          'rubble',
          _m.toArray(new Float32Array(16)),
          [0.52, 0.38, 0.24],
          group
        );
        bouncePiece(stake, px, py, pz, {
          vx: Math.cos(ang) * rand(8, 13) + dx * 6,
          vy: rand(9, 15),
          vz: Math.sin(ang) * rand(8, 13) + dz * 6,
          axis: new THREE.Vector3(
            rand(-1, 1),
            rand(-1, 1),
            rand(-1, 1)
          ).normalize(),
          spin: rand(8, 14),
          maxBounces: 1,
          restitution: 0.35,
          restOffset: 0.3,
        });
      }
      cloudBurst(x, base + 1, z, 5, 2.5, dust, 18, 3.8, 11, 6, 0.72, 1.6);
    },
    sfx: (_ctx, loud) => playTentPop(loud),
  },

  // Wave 3: Snowmen - pop playfully apart into 3 solid snowballs (bottom,
  // torso with whole twig arms/scarf, and high-popping head) + snowball flurry!
  {
    id: 'snowman',
    match: ({kind}) => kind === BREAKABLE.SNOWMAN,
    weight: 'light',
    onHit(ctx) {
      const {group, parts, x, base, z, dx, dz, kts} = ctx;
      const m0 = copyMatrix(parts[0]);
      const fwd = Math.min(22, Math.max(11, kts * 0.14));
      const segments = [
        {
          type: 'snowmanBottom',
          vx: dx * fwd * 0.35 + rand(-3, 3),
          vy: rand(6, 9),
          vz: dz * fwd * 0.35 + rand(-3, 3),
          spin: rand(2.5, 4.5),
          maxBounces: 1,
          restitution: 0.32,
          restOffset: 2.05,
        },
        {
          type: 'snowmanMid',
          vx: dx * fwd * 0.85 - dz * rand(5, 9),
          vy: rand(14, 18),
          vz: dz * fwd * 0.85 + dx * rand(5, 9),
          spin: rand(5.5, 8.5),
          maxBounces: 2,
          restitution: 0.44,
          restOffset: 1.9,
        },
        {
          type: 'snowmanHead',
          vx: dx * fwd * 0.7 + dz * rand(4, 8),
          vy: rand(22, 27),
          vz: dz * fwd * 0.7 - dx * rand(4, 8),
          spin: rand(7.5, 11.0),
          maxBounces: 2,
          restitution: 0.48,
          restOffset: 1.65,
        },
      ];
      for (const seg of segments) {
        const segM = m0.slice();
        const box = partBox(seg.type, segM, 0);
        const scx = (box.min.x + box.max.x) * 0.5;
        const scy = (box.min.y + box.max.y) * 0.5;
        const scz = (box.min.z + box.max.z) * 0.5;
        const piece = addPiece(seg.type, segM, null, group);
        bouncePiece(piece, scx, scy, scz, {
          vx: seg.vx,
          vy: seg.vy,
          vz: seg.vz,
          axis: new THREE.Vector3(
            rand(-1, 1),
            rand(-0.4, 0.4),
            rand(-1, 1)
          ).normalize(),
          spin: seg.spin,
          gravity: GRAVITY * 0.82,
          maxBounces: seg.maxBounces,
          restitution: seg.restitution,
          friction: 0.68,
          restOffset: seg.restOffset,
          onLand(p) {
            const a = p.anim;
            cloudBurst(
              a.x,
              a.y,
              a.z,
              3,
              2,
              LANTERN_GLASS,
              8,
              2.4,
              7,
              3.5,
              0.62,
              1.3
            );
          },
        });
      }
      // Flurry of flying snowballs spreading cleanly outward
      for (let k = 0; k < 7; k++) {
        const ang = (k / 7) * Math.PI * 2 + rand(-0.2, 0.2);
        const sz = rand(0.65, 1.15);
        const px = x + Math.cos(ang) * rand(3.4, 4.8);
        const py = base + rand(3.5, 9.0);
        const pz = z + Math.sin(ang) * rand(3.4, 4.8);
        _m.compose(
          _p.set(px, py, pz),
          _q.setFromEuler(new THREE.Euler(rand(0, 3), rand(0, 3), 0)),
          _s.set(sz, sz, sz)
        );
        const ball = addPiece(
          'snowball',
          _m.toArray(new Float32Array(16)),
          [0.94, 0.97, 1.0],
          group
        );
        const out = rand(10, 18);
        bouncePiece(ball, px, py, pz, {
          vx: Math.cos(ang) * out + dx * fwd * 0.55,
          vy: rand(12, 20),
          vz: Math.sin(ang) * out + dz * fwd * 0.55,
          axis: new THREE.Vector3(
            rand(-1, 1),
            rand(-1, 1),
            rand(-1, 1)
          ).normalize(),
          spin: rand(5, 10),
          gravity: GRAVITY * 0.85,
          maxBounces: 2,
          restitution: 0.4,
          restOffset: sz * 0.9,
        });
      }
      // Crisp frosty cyan-white snow crystal sparkle + quick clearing powder puff
      sparkBurst(x, base + 5, z, 28, ELECTRIC_A, SNOW, 24, -26, 2.2);
      cloudBurst(
        x,
        base + 4,
        z,
        6,
        6.5,
        LANTERN_GLASS,
        28,
        4,
        12,
        8,
        0.72,
        1.5
      );
    },
    sfx: (_ctx, loud) => playSnowmanPop(loud),
  },

  // Wave 3: Cactus - pops into bouncing juicy succulent chunks + vibrant green
  // mist instead of tipping stiffly like a timber tree.
  {
    id: 'cactus',
    match: ({firstType}) => firstType === 'cactus',
    weight: 'light',
    onHit(ctx) {
      const {group, x, base, z, height, dx, dz, kts} = ctx;
      const fwd = Math.min(24, Math.max(12, kts * 0.16));
      const chunks = Math.min(9, Math.max(6, Math.round(height / 3)));
      const greens = [
        [0.32, 0.62, 0.28],
        [0.44, 0.74, 0.34],
        [0.64, 0.86, 0.44],
      ];
      for (let k = 0; k < chunks; k++) {
        const ang = (k / chunks) * Math.PI * 2 + rand(-0.3, 0.3);
        const sz = rand(0.95, 1.55);
        const px = x + Math.cos(ang) * rand(0.5, 2.2);
        const py = base + ((k + 0.5) / chunks) * height * 0.88 + 1.2;
        const pz = z + Math.sin(ang) * rand(0.5, 2.2);
        _m.compose(
          _p.set(px, py, pz),
          _q.setFromEuler(new THREE.Euler(rand(0, 3), rand(0, 3), rand(0, 3))),
          _s.set(sz, sz * rand(0.85, 1.35), sz)
        );
        const piece = addPiece(
          'cactusChunk',
          _m.toArray(new Float32Array(16)),
          greens[k % greens.length],
          group
        );
        const out = rand(7, 15);
        bouncePiece(piece, px, py, pz, {
          vx: Math.cos(ang) * out + dx * fwd * 0.65,
          vy: rand(11, 20),
          vz: Math.sin(ang) * out + dz * fwd * 0.65,
          axis: new THREE.Vector3(
            rand(-1, 1),
            rand(-1, 1),
            rand(-1, 1)
          ).normalize(),
          spin: rand(4.5, 9),
          gravity: GRAVITY * 0.82,
          maxBounces: 2,
          restitution: 0.45,
          friction: 0.65,
          restOffset: sz * 0.75,
          onLand(p) {
            const a = p.anim;
            cloudBurst(
              a.x,
              a.y,
              a.z,
              2.5,
              1.5,
              CACTUS_MIST,
              6,
              2,
              6,
              3,
              0.68,
              1.4
            );
          },
        });
      }
      // Juicy green mist + sparkling succulent droplet spray
      cloudBurst(
        x,
        base + height * 0.4,
        z,
        5.5,
        height * 0.5,
        CACTUS_MIST,
        32,
        4.0,
        11.5,
        5.5,
        0.78,
        1.7
      );
      sparkBurst(
        x,
        base + height * 0.5,
        z,
        24,
        CACTUS_JUICE,
        CACTUS_MIST,
        24,
        -34,
        2.4
      );
    },
    sfx: (_ctx, loud) => playCactusSquish(loud),
  },

  // Wave 3: Dinosaur skulls (dinoSkull0-2) - heavy fossilized skull tumbles
  // and settles cleanly onto the desert sand with xylophone bone clatter,
  // tapered fossil tooth/horn shards, and a crisp chalky dust plume.
  {
    id: 'dinoSkull',
    match: ({firstType}) => /^dinoSkull[0-2]$/.test(firstType),
    weight: 'tree',
    onHit(ctx) {
      const {group, parts, x, base, z, height, dx, dz, kts} = ctx;
      const m = copyMatrix(parts[0]);
      const box = partBox(parts[0].type, m, 0);
      const scx = (box.min.x + box.max.x) * 0.5;
      const scy = (box.min.y + box.max.y) * 0.5;
      const scz = (box.min.z + box.max.z) * 0.5;
      const fwd = Math.min(26, Math.max(15, kts * 0.18));
      const skull = addPiece(parts[0].type, m, copyColor(parts[0]), group);
      bouncePiece(skull, scx, scy, scz, {
        vx: dx * fwd + rand(-2.5, 2.5),
        vy: rand(14, 18),
        vz: dz * fwd + rand(-2.5, 2.5),
        axis: new THREE.Vector3(dz, rand(-0.25, 0.25), -dx).normalize(),
        spin: rand(3.6, 5.4),
        settleAngle: Math.PI * 0.45,
        gravity: GRAVITY * 1.12,
        maxBounces: 2,
        restitution: 0.34,
        friction: 0.54,
        spinDrag: 0.62,
        restOffset: Math.max(4.5, (box.max.y - box.min.y) * 0.44),
        onLand(p) {
          const a = p.anim;
          cloudBurst(
            a.x,
            a.y - 1,
            a.z,
            7.5,
            3.5,
            BONE_DUST,
            18,
            4.5,
            13,
            6,
            0.72,
            1.4
          );
        },
      });
      // Dry bouncing bleached bone teeth & horn shards clattering outward
      const boneColors = [
        [0.95, 0.91, 0.82],
        [0.88, 0.83, 0.73],
        [0.98, 0.96, 0.9],
      ];
      for (let k = 0; k < 10; k++) {
        const ang = (k / 10) * Math.PI * 2 + rand(-0.25, 0.25);
        const sz = rand(1.0, 1.65);
        const px = x + Math.cos(ang) * rand(2, 5.5);
        const py = base + rand(2, Math.max(5, height * 0.7));
        const pz = z + Math.sin(ang) * rand(2, 5.5);
        _m.compose(
          _p.set(px, py, pz),
          _q.setFromEuler(new THREE.Euler(rand(0, 3), rand(0, 3), rand(0, 3))),
          _s.set(sz, sz, sz)
        );
        const shard = addPiece(
          'boneShard',
          _m.toArray(new Float32Array(16)),
          boneColors[k % boneColors.length],
          group
        );
        const out = rand(10, 19);
        bouncePiece(shard, px, py, pz, {
          vx: Math.cos(ang) * out + dx * fwd * 0.55,
          vy: rand(12, 20),
          vz: Math.sin(ang) * out + dz * fwd * 0.55,
          axis: new THREE.Vector3(
            rand(-1, 1),
            rand(-1, 1),
            rand(-1, 1)
          ).normalize(),
          spin: rand(6, 11),
          gravity: GRAVITY * 0.95,
          maxBounces: 2,
          restitution: 0.44,
          restOffset: 0.7,
        });
      }
      cloudBurst(
        x,
        base + 3,
        z,
        9.5,
        Math.max(8, height * 0.65),
        BONE_DUST,
        38,
        5.5,
        16,
        8,
        0.78,
        1.9
      );
    },
    sfx: (_ctx, loud) => playBoneClatter(loud),
  },

  // Wave 3: Christmas ornaments, presents, candy canes & festive props -
  // crisp glass/tinsel shatter matched to the bauble's palette + bright glitter!
  {
    id: 'xmasFestive',
    match: ({firstType}) => /^xmas/.test(firstType),
    weight: ({firstType}) =>
      /^xmas(Gingerbread|CocoaStand|SnowFort|Fir$)/.test(firstType)
        ? 'tree'
        : 'light',
    onHit(ctx) {
      const {group, parts, firstType, x, base, z, height, radius, dx, dz, kts} =
        ctx;
      const isOrnament = /^xmasOrnament/.test(firstType);
      const isTree = /^xmas(Fir|YardFir|CutFir)/.test(firstType);
      const fwd = Math.min(24, Math.max(12, kts * 0.16));
      if (isOrnament) {
        // Match faceted shards to the bauble's own red/gold or gold/champagne
        // colorway + pop off its recognizable gold hanging cap!
        const isRed = firstType.includes('Red');
        const shardColors = isRed
          ? [
              [0.92, 0.14, 0.18],
              [0.98, 0.28, 0.3],
              [0.98, 0.84, 0.26],
            ]
          : [
              [0.98, 0.82, 0.22],
              [1.0, 0.92, 0.56],
              [0.86, 0.66, 0.16],
            ];
        for (let k = 0; k < 10; k++) {
          const ang = (k / 10) * Math.PI * 2 + rand(-0.25, 0.25);
          const sz = k === 0 ? 0.9 : rand(0.45, 0.82);
          const px = x + Math.cos(ang) * rand(0.4, 1.5);
          const py =
            base +
            (k === 0
              ? Math.max(3.5, height * 0.9)
              : rand(1.2, Math.max(3.5, height * 0.8)));
          const pz = z + Math.sin(ang) * rand(0.4, 1.5);
          _m.compose(
            _p.set(px, py, pz),
            _q.setFromEuler(
              new THREE.Euler(rand(0, 3), rand(0, 3), rand(0, 3))
            ),
            k === 0
              ? _s.set(0.95, 0.65, 0.95)
              : _s.set(sz, sz * 0.45, sz * 1.15)
          );
          const shard = addPiece(
            k === 0 ? 'cactusChunk' : 'snowball',
            _m.toArray(new Float32Array(16)),
            k === 0 ? [0.98, 0.82, 0.22] : shardColors[k % shardColors.length],
            group
          );
          const out = k === 0 ? 4 : rand(7, 15);
          bouncePiece(shard, px, py, pz, {
            vx: Math.cos(ang) * out + dx * fwd * 0.45,
            vy: k === 0 ? 20 : rand(10, 18),
            vz: Math.sin(ang) * out + dz * fwd * 0.45,
            axis: new THREE.Vector3(
              rand(-1, 1),
              rand(-1, 1),
              rand(-1, 1)
            ).normalize(),
            spin: rand(7, 13),
            maxBounces: 2,
            restitution: 0.45,
            restOffset: sz * 0.45,
          });
        }
        // Crisp tiny star-flash + high-count metallic glitter sparks (NO big smoke cloud!)
        const cy = base + Math.max(2.2, height * 0.55);
        sparkBurst(
          x,
          cy,
          z,
          44,
          isRed ? XMAS_RED : XMAS_GOLD,
          XMAS_GOLD,
          28,
          -22,
          2.5
        );
        sparkBurst(x, cy, z, 32, FLARE_CORE, XMAS_GOLD, 22, -18, 2.0);
        cloudBurst(x, cy, z, 2.2, 2.0, XMAS_GOLD, 8, 2.0, 5.2, 3, 0.52, 0.32);
      } else if (isTree) {
        const thickness = Math.max(1.2, (radius / BREAK.TREE_REACH) * 0.5);
        topple(group, parts, x, base, z, height, thickness, dx, dz, kts, false);
        LEAF_PUFF.setRGB(0.16, 0.44, 0.24);
        leafBurst(
          x,
          base + height * 0.45,
          z,
          Math.max(4, radius * 0.85),
          height * 0.55,
          base,
          LEAF_PUFF,
          28,
          NEEDLE,
          leafSize(height),
          7,
          dx,
          dz,
          Math.min(34, kts * 0.14)
        );
        const cy = base + Math.max(4, height * 0.55);
        sparkBurst(x, cy, z, 34, XMAS_RED, XMAS_GOLD, 32, -24, 3.0);
        sparkBurst(x, cy, z, 28, XMAS_GREEN, ELECTRIC_A, 30, -24, 2.8);
        cloudBurst(
          x,
          base + height * 0.3,
          z,
          Math.max(5, radius),
          height * 0.45,
          SNOW,
          22,
          4,
          12,
          7,
          0.72,
          1.8
        );
      } else {
        // Presents, reindeer, sleigh, snow fort, candy canes bounce playfully!
        parts.forEach((part, k) => {
          if (GOES_OUT.test(part.type)) return;
          const m = copyMatrix(part);
          const b = partBox(part.type, m, 0);
          const pcx = (b.min.x + b.max.x) * 0.5;
          const pcy = (b.min.y + b.max.y) * 0.5;
          const pcz = (b.min.z + b.max.z) * 0.5;
          const piece = addPiece(part.type, m, copyColor(part), group, {
            object: part.object,
            k,
          });
          bouncePiece(piece, pcx, pcy, pcz, {
            vx: dx * fwd + rand(-5, 5),
            vy: rand(13, 20),
            vz: dz * fwd + rand(-5, 5),
            axis: new THREE.Vector3(dz, rand(-0.4, 0.4), -dx).normalize(),
            spin: rand(4.5, 8.5),
            maxBounces: 2,
            restitution: 0.44,
            restOffset: Math.max(1.2, (b.max.y - b.min.y) * 0.35),
          });
        });
        const cy = base + Math.max(3, height * 0.5);
        sparkBurst(x, cy, z, 28, XMAS_RED, XMAS_GOLD, 30, -24, 2.8);
        sparkBurst(x, cy, z, 24, XMAS_GREEN, ELECTRIC_A, 28, -24, 2.6);
        cloudBurst(
          x,
          base + 2,
          z,
          Math.max(4, radius),
          Math.max(4, height * 0.4),
          SNOW,
          18,
          3.5,
          10,
          6,
          0.68,
          1.6
        );
      }
    },
    sfx: (_ctx, loud) => playOrnamentChime(loud),
  },

  // Wave 3: Palm trees - topple with tropical fronds AND drop bouncing brown
  // coconuts onto the beach!
  {
    id: 'palm',
    match: ({firstType}) => firstType === 'palmTrunk',
    weight: 'tree',
    onHit(ctx) {
      const {group, parts, x, base, z, height, radius, dx, dz, kts, dust} = ctx;
      const thickness = (radius / BREAK.TREE_REACH) * 0.5;
      topple(group, parts, x, base, z, height, thickness, dx, dz, kts, false);
      const canopyType = canopyOf(parts);
      if (canopyType) {
        leafBurst(
          x,
          base + height * 0.65,
          z,
          radius,
          height * 0.35,
          base,
          LEAF_PUFF,
          22,
          LEAF,
          leafSize(height),
          7,
          dx,
          dz,
          Math.min(36, kts * 0.14)
        );
      }
      // 4 bouncing brown coconuts shaking loose from the crown
      const fwd = Math.min(20, Math.max(8, kts * 0.1));
      for (let k = 0; k < 4; k++) {
        const ang = (k / 4) * Math.PI * 2 + rand(-0.4, 0.4);
        const px = x + Math.cos(ang) * 2.2;
        const py = base + height * 0.85;
        const pz = z + Math.sin(ang) * 2.2;
        _m.compose(
          _p.set(px, py, pz),
          _q.setFromEuler(new THREE.Euler(rand(0, 3), rand(0, 3), 0)),
          _s.set(0.95, 1.15, 0.95)
        );
        const nut = addPiece(
          'snowball',
          _m.toArray(new Float32Array(16)),
          [0.42, 0.26, 0.14],
          group
        );
        bouncePiece(nut, px, py, pz, {
          vx: Math.cos(ang) * rand(5, 10) + dx * fwd,
          vy: rand(4, 10),
          vz: Math.sin(ang) * rand(5, 10) + dz * fwd,
          axis: new THREE.Vector3(
            rand(-1, 1),
            rand(-1, 1),
            rand(-1, 1)
          ).normalize(),
          spin: rand(5, 9),
          maxBounces: 2,
          restitution: 0.48,
          restOffset: 0.85,
        });
      }
      propPuffs(x, base, z, 3, 2, dust, 8, 4, 2);
    },
    sfx: (ctx, loud) => playSmashSound(false, loud, ctx.fallTime),
  },

  // Wave 4: Small boats (fishing boats, caiques, island boats, rowboats) -
  // floating boats capsize and bob beneath expanding bubble rings; beached
  // rowboats flip playfully onto the sand!
  {
    id: 'smallBoat',
    match: ({firstType}) =>
      /^(fishingBoat|caique|islandBoat|rowboat|woodenRowboat)/.test(firstType),
    weight: 'light',
    onHit(ctx) {
      const {group, parts, x, base, z, radius, dx, dz, kts, dust} = ctx;
      const m0 = copyMatrix(parts[0]);
      const inWater =
        base <= WATER_LEVEL + 1.5 && getElevation(x, z) < WATER_LEVEL;
      if (inWater) {
        const fx = m0[8];
        const fz = m0[10];
        const len = Math.hypot(fx, fz) || 1;
        const side = dx * -fz + dz * fx > 0 ? 1 : -1;
        const anim = {
          kind: 'sink',
          pivot: new THREE.Vector3(x, WATER_LEVEL, z),
          axis: new THREE.Vector3((fx / len) * side, 0, (fz / len) * side),
          t: 0,
          roll: 0,
          bob: 0,
          drop: 0,
          done: false,
          pieces: [],
        };
        const piece = addPiece(
          parts[0].type,
          m0.slice(),
          copyColor(parts[0]),
          group
        );
        piece.m0 = m0;
        piece.anim = anim;
        anim.pieces.push(piece);
        moving.add(piece);
        waterJet(
          x,
          WATER_LEVEL + 0.5,
          z,
          dx * 6,
          32,
          dz * 6,
          3.2,
          16,
          2.4,
          8.2,
          1.15,
          -30
        );
        bubbleRing(x, WATER_LEVEL + 0.2, z, Math.max(4.5, radius * 0.85), 16);
        addEmitter(group, x, WATER_LEVEL + 0.2, z, 2.4, (e, dt) => {
          e.accum += dt;
          if (e.accum < 0.32) return;
          e.accum = 0;
          bubbleRing(
            e.x + rand(-2, 2),
            WATER_LEVEL + 0.2,
            e.z + rand(-2, 2),
            Math.max(3, radius * 0.65),
            10
          );
        });
      } else {
        const box = partBox(parts[0].type, m0, 0);
        const bcx = (box.min.x + box.max.x) * 0.5;
        const bcy = (box.min.y + box.max.y) * 0.5;
        const bcz = (box.min.z + box.max.z) * 0.5;
        const fwd = Math.min(22, Math.max(10, kts * 0.14));
        const piece = addPiece(parts[0].type, m0, copyColor(parts[0]), group);
        bouncePiece(piece, bcx, bcy, bcz, {
          vx: dx * fwd + rand(-3, 3),
          vy: rand(10, 15),
          vz: dz * fwd + rand(-3, 3),
          axis: new THREE.Vector3(dz, rand(-0.25, 0.25), -dx).normalize(),
          spin: rand(4.5, 7.5),
          settleAngle: Math.PI,
          maxBounces: 2,
          restitution: 0.36,
          restOffset: Math.max(1.0, (box.max.y - box.min.y) * 0.35),
        });
        cloudBurst(x, base + 1, z, 4.5, 2.5, dust, 16, 3, 9, 4, 0.65, 1.6);
      }
    },
    sfx(ctx, loud) {
      const inWater =
        ctx.base <= WATER_LEVEL + 1.5 &&
        getElevation(ctx.x, ctx.z) < WATER_LEVEL;
      if (inWater) playBoatGlug(loud);
      else playSmashSound(false, loud, 0.35);
    },
  },

  // Small props (remaining BREAKABLE.SMALL items)
  {
    id: 'small',
    match: ({kind}) => kind === BREAKABLE.SMALL,
    weight: 'light',
    onHit(ctx) {
      const {
        group,
        parts,
        cx,
        base,
        cz,
        top,
        radius,
        dx,
        dz,
        kts,
        spec,
        x,
        z,
        dust,
      } = ctx;
      collapse(group, parts, cx, base, cz, top, radius, dx, dz, kts, spec);
      propPuffs(x, base, z, 3, 2, dust, 8, 4, 2);
    },
    sfx: (ctx, loud) => playSmashSound(false, loud, ctx.fallTime),
  },

  // Default fallback: trees, mushrooms, poles, and toppling props
  {
    id: 'tree',
    match: () => true,
    weight: 'tree',
    onHit(ctx) {
      const {
        group,
        parts,
        x,
        base,
        z,
        height,
        radius,
        dx,
        dz,
        kts,
        mine,
        dust,
      } = ctx;
      const thickness = (radius / BREAK.TREE_REACH) * 0.5;
      topple(group, parts, x, base, z, height, thickness, dx, dz, kts, false);
      const canopyType = canopyOf(parts);
      if (canopyType) {
        if (canopyType === 'mushroomCap') {
          propPuffs(
            x,
            base + height * 0.6,
            z,
            radius,
            height * 0.4,
            LEAF_PUFF,
            14,
            3.5,
            2.5
          );
          sporeBurst(
            x,
            base + height * 0.55,
            z,
            radius,
            height * 0.45,
            LEAF_PUFF,
            Math.min(135, Math.round(52 + height * 0.45)),
            Math.max(3.2, height * 0.075)
          );
          sparkBurst(
            x,
            base + height * 0.65,
            z,
            24,
            LEAF_PUFF,
            SHARD_WHITE,
            24,
            -12,
            2.2
          );
          if (glide || (mine && !state.isOnWater)) {
            startTrip((height - 10) / 180, LEAF_PUFF);
          }
        } else if (PETAL_TREES.test(canopyType)) {
          // Wave 4: Exaggerated cherry-blossom & magnolia petal confetti swirl!
          const canopy = radius / BREAK.TREE_REACH;
          const pSize = Math.min(3.0, leafSize(height) * 1.25);
          leafBurst(
            x,
            base + height * 0.55,
            z,
            canopy * 0.85,
            height * 0.45,
            base,
            LEAF_PUFF,
            42,
            PETAL,
            pSize,
            9 + canopy * 0.4,
            dx,
            dz,
            Math.min(44, kts * 0.14)
          );
          leafBurst(
            x,
            base + height * 0.72,
            z,
            canopy * 0.65,
            height * 0.35,
            base,
            PETAL_MIST,
            24,
            PETAL,
            pSize * 1.15,
            12 + canopy * 0.45,
            -dz,
            dx,
            12
          );
          cloudBurst(
            x,
            base + height * 0.52,
            z,
            Math.max(6, canopy * 0.65),
            height * 0.38,
            PETAL_MIST,
            18,
            4.2,
            12.5,
            7,
            0.56,
            1.9
          );
        } else {
          const canopy = radius / BREAK.TREE_REACH;
          leafBurst(
            x,
            base + height * 0.55,
            z,
            canopy * 0.7,
            height * 0.45,
            base,
            LEAF_PUFF,
            Math.round(Math.min(35, 20 + height * 0.5)),
            leafShape(canopyType),
            leafSize(height),
            6 + canopy * 0.3,
            dx,
            dz,
            Math.min(40, kts * 0.12)
          );
          if (canopyType === 'snowSpruceLeaves') {
            cloudBurst(
              x,
              base + height * 0.45,
              z,
              Math.max(5, canopy * 0.65),
              height * 0.45,
              SNOW,
              18,
              3.5,
              11,
              6,
              0.7,
              1.6
            );
            sparkBurst(
              x,
              base + height * 0.55,
              z,
              16,
              ELECTRIC_A,
              SNOW,
              22,
              -22,
              1.8
            );
          }
        }
      }
      propPuffs(x, base, z, 2, 2, dust, 6, 4, 2);
    },
    sfx(ctx, loud) {
      if (ctx.parts.some((p) => p.type === 'mushroomCap')) {
        playMushroomBoing(loud);
      } else {
        playSmashSound(false, loud, ctx.fallTime);
      }
    },
  },
];

function breakProp(group, index, i, dx, dz, kts, mine, buggy) {
  index.broken.add(i);
  group.userData.breakBroken = index.broken;
  const kind = propKind(group.userData, i);
  const parts = propParts(group, i);
  const firstType = parts[0].type;
  const x = index.x[i];
  const z = index.z[i];
  const cx = index.cx[i];
  const cz = index.cz[i];
  const base = index.base[i];
  const top = index.top[i];
  const height = top - base;
  const radius = index.radius[i];
  const spec = propSpec(group.userData, i);
  const house = kind === BREAKABLE.HOUSE;
  const dust = sampleGroundColor(x, z, _dust) ? _dust.lerp(DUST, 0.5) : DUST;
  const ctx = {
    group,
    index,
    i,
    kind,
    parts,
    firstType,
    x,
    z,
    cx,
    cz,
    base,
    top,
    height,
    radius,
    dx,
    dz,
    kts,
    mine,
    buggy,
    spec,
    dust,
    fallTime: house ? 0 : 1.1 - Math.min(0.6, kts / 400),
  };

  const reaction = REACTIONS.find((r) => r.match(ctx));
  fresh = [];
  reaction.onHit(ctx);
  for (const part of parts) hidePart(part);
  if (hasChimney(parts)) hideChimneySmoke(group, x, z);
  spec?.onBreak?.(group);
  const wreck = {x, z, pieces: fresh};
  // (A crystal's spires swap themselves for shards in it as they burst)
  if (reaction.isCrystal) for (const piece of fresh) piece.wreck = wreck;
  fresh = null;
  const key = chunkKey(group.userData.chunkX, group.userData.chunkZ);
  if (!wrecks.has(key)) wrecks.set(key, new Map());
  wrecks.get(key).set(i, wreck);

  const weight =
    typeof reaction.weight === 'function'
      ? reaction.weight(ctx)
      : reaction.weight || 'tree';
  if (
    mine &&
    reaction.isCrystal &&
    !buggy &&
    !state.isOnGround &&
    !state.isOnWater
  ) {
    startRush(height / 150, crystalColor(parts[0]));
  } else if (mine) {
    const keep = speedKept(weight, buggy);
    if (buggy) slowBuggy(keep);
    else state.flightSpeedMultiplier *= keep;
    recordPropCrashStrain(weight === 'light' ? 'snowman' : weight, kts, buggy);
  }
  const loud = hearLoud(x, base, z, mine || glide);
  if (glide) {
    const what = canopyOf(parts) === 'mushroomCap' ? 'mushroom' : weight;
    glide.hits.push(what);
    smashHaptic(Boolean(reaction.heavyHaptic));
  }
  if (mine) {
    state.impactShake = Math.max(
      state.impactShake || 0,
      SHAKE[weight] ?? SHAKE.tree
    );
    smashHaptic(Boolean(reaction.heavyHaptic));
    if (kind === BREAKABLE.TREE && parts.some((p) => TREE_PART.test(p.type))) {
      Achievements.addProgress('timber');
    }
  }
  if (loud > 0.02) reaction.sfx?.(ctx, loud);
}

const _pose = new THREE.Matrix4();
const smoothstep = (x) => x * x * (3 - 2 * x);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Detaches a sheep prop from its chunk's static instances into `pools` and
// `sheepAnims` so it can bound away or get punted into the air repeatedly.
function createSheepAnim(group, index, i) {
  index.broken.add(i);
  group.userData.breakBroken = index.broken;
  const parts = propParts(group, i);
  const first = copyMatrix(parts[0]);
  const x = first[12];
  const y = first[13];
  const z = first[14];
  const size = Math.hypot(first[0], first[2]) || 1;
  const yaw = Math.atan2(first[8], first[10]);
  const woolColor = copyColor(parts[0]);
  const anim = {
    kind: 'sheep',
    mode: 'idle',
    group,
    chunkX: group.userData.chunkX,
    chunkZ: group.userData.chunkZ,
    x,
    y,
    z,
    size,
    yaw,
    yaw0: yaw,
    turn: 0,
    pitch: 0,
    p0: new THREE.Vector3(x, y, z),
    ux: 0,
    uz: 1,
    vx: 0,
    vy: 0,
    vz: 0,
    axis: new THREE.Vector3(1, 0, 0),
    angle: 0,
    spin: 0,
    bounces: 0,
    hops: 1,
    hopLen: 4,
    t: 0,
    splashed: false,
    done: true,
    woolColor,
    pieces: [],
  };
  parts.forEach((part) => {
    const m = copyMatrix(part);
    const piece = addPiece(part.type, m.slice(), copyColor(part), group);
    piece.m0 = m;
    piece.anim = anim;
    anim.pieces.push(piece);
    hidePart(part);
  });
  const key = chunkKey(group.userData.chunkX, group.userData.chunkZ);
  if (!wrecks.has(key)) wrecks.set(key, new Map());
  wrecks.get(key).set(i, {x, z, pieces: anim.pieces, sheepAnim: anim});
  sheepAnims.add(anim);
  return anim;
}

// Starts a sheep bounding out of the way of a vehicle at (vx, vz) heading
// along (hx, hz).
function hopSheep(anim, vx, vz, hx, hz) {
  let ux = anim.x - vx;
  let uz = anim.z - vz;
  let len = Math.hypot(ux, uz) || 1;
  // Mostly off to the side it's on, a little away
  const side = ux * -hz + uz * hx > 0 ? 1 : -1;
  ux = -hz * side * 0.8 + (ux / len) * 0.4;
  uz = hx * side * 0.8 + (uz / len) * 0.4;
  len = Math.hypot(ux, uz) || 1;
  const jitter = rand(-0.4, 0.4);
  const c = Math.cos(jitter);
  const s = Math.sin(jitter);
  [ux, uz] = [(ux / len) * c - (uz / len) * s, (ux / len) * s + (uz / len) * c];
  const out = rand(20, 30);
  const hops = Math.max(1, Math.round(out / 4));
  anim.mode = 'hop';
  anim.p0.set(anim.x, anim.y, anim.z);
  anim.ux = ux;
  anim.uz = uz;
  anim.yaw0 = anim.yaw;
  anim.turn = wrapAngle(Math.atan2(ux, uz) - anim.yaw);
  anim.hops = hops;
  anim.hopLen = (out + 0.5) / hops;
  anim.angle = 0;
  anim.pitch = 0;
  anim.t = -rand(0, 0.12);
  anim.done = false;
  for (const piece of anim.pieces) moving.add(piece);
  // Wave 4: Cute little cream-white wool-tuft poof on takeoff + gentle bleat
  if (anim.woolColor) {
    LEAF_PUFF.setRGB(anim.woolColor[0], anim.woolColor[1], anim.woolColor[2]);
  } else {
    LEAF_PUFF.copy(WOOL_CREAM);
  }
  cloudBurst(
    anim.x,
    anim.y + 1.5,
    anim.z,
    2.2,
    1.8,
    LEAF_PUFF,
    6,
    1.5,
    4.2,
    4,
    0.62,
    1.1
  );
  const now = performance.now();
  if (now - lastCritterSoundAt > 280) {
    const loud = hearLoud(anim.x, anim.y, anim.z, false);
    if (loud > 0.15) {
      lastCritterSoundAt = now;
      playSheepBaa(loud * 0.75);
    }
  }
}

// A sheep that ends up in the water splashes and sinks out of sight; it's
// back (where it first stood) when its chunk loads again
const SHEEP_SINK_TIME = 1.2;
function sinkSheep(anim) {
  if (!anim.splashed) {
    propPuffs(anim.x, WATER_LEVEL, anim.z, 2, 2.5, SPRAY, 12, 4, 3);
  }
  anim.splashed = true;
  anim.mode = 'sink';
  anim.y = Math.min(anim.y, WATER_LEVEL);
  anim.t = 0;
  anim.angle = 0;
  anim.pitch = 0;
  anim.done = false;
  sheepAnims.delete(anim);
  const key = chunkKey(anim.chunkX, anim.chunkZ);
  const list = wrecks.get(key);
  if (list) {
    for (const [i, wreck] of list) {
      if (wreck.sheepAnim === anim) list.delete(i);
    }
  }
}

// Punts a sheep high into the air when the buggy hits it: launches ahead of
// the hit along (hx, hz), tumbling end-over-end, with a puff of wool and dust.
function puntSheep(anim, hx, hz, kts, mine, buggy) {
  const jitter = rand(-0.22, 0.22);
  const c = Math.cos(jitter);
  const s = Math.sin(jitter);
  const ux = hx * c - hz * s;
  const uz = hx * s + hz * c;
  const fwd = Math.min(
    BREAK.PUNT_SPEED_MAX,
    Math.max(BREAK.PUNT_SPEED_MIN, kts * 0.85)
  );
  anim.mode = 'punt';
  anim.vx = ux * fwd;
  anim.vz = uz * fwd;
  anim.vy =
    BREAK.PUNT_UP +
    Math.min(16, Math.max(0, kts) * BREAK.PUNT_UP_PER_KT) +
    rand(0, 4);
  anim.axis.set(uz, rand(-0.25, 0.25), -ux).normalize();
  anim.angle = 0;
  anim.pitch = 0;
  anim.spin = BREAK.PUNT_SPIN + rand(-1.5, 2.5);
  anim.yaw = Math.atan2(ux, uz);
  anim.bounces = 0;
  anim.splashed = false;
  anim.done = false;
  for (const piece of anim.pieces) moving.add(piece);

  const dust = sampleGroundColor(anim.x, anim.z, _dust)
    ? _dust.lerp(DUST, 0.5)
    : DUST;
  if (anim.woolColor) {
    LEAF_PUFF.setRGB(anim.woolColor[0], anim.woolColor[1], anim.woolColor[2]);
  } else {
    LEAF_PUFF.copy(WOOL_CREAM);
  }
  // Wave 4: Expressive fluffy wool-tuft burst + comical bleat on sheep punt!
  cloudBurst(
    anim.x,
    anim.y + 2.2,
    anim.z,
    3.8,
    3.2,
    LEAF_PUFF,
    22,
    2.2,
    6.8,
    7,
    0.78,
    1.5
  );
  propPuffs(anim.x, anim.y + 2, anim.z, 2.8, 2.8, LEAF_PUFF, 16, 4.2, 3);
  propPuffs(anim.x, anim.y, anim.z, 2, 1.5, dust, 8, 3, 2);

  if (mine) {
    const keep = speedKept('snowman', buggy);
    if (buggy) slowBuggy(keep);
    else state.flightSpeedMultiplier *= keep;
    state.impactShake = Math.max(state.impactShake || 0, SHAKE.snowman);
    smashHaptic(false);
    playSmashSound(false, 0.65, 0.4);
    playSheepBaa(0.95);
  } else {
    const d = getCameraWorldPosition().distanceTo(
      _v.set(anim.x, anim.y, anim.z)
    );
    if (d < HEAR_RANGE) {
      const loud = (1 - d / HEAR_RANGE) * 0.8;
      playSmashSound(false, loud * 0.7, 0.4);
      playSheepBaa(loud);
    }
  }
}

// A penguin or seal (prop i of a chunk) scared by something at (vx, vz)
// heading along (hx, hz) turns away, out of its path, hops to the edge of its
// floe and dives in. It's back when its chunk loads again.
function scatter(group, index, i, vx, vz, hx, hz) {
  index.broken.add(i);
  const parts = propParts(group, i);
  // Its copies carry on from where its waddle had got to: the step and turn
  // go into their matrices, and its sway eases off as it hops
  const first = copyMatrix(parts[0]);
  const still = STILL_CRITTER.test(parts[0].type);
  const sway = still
    ? (_pose.identity(), 0)
    : penguinWaddlePose(
        first[12],
        first[14],
        animationUniforms.uTime.value,
        _pose
      );
  const m0 = _m.fromArray(first).multiply(_pose).toArray(first);
  const x = m0[12];
  const z = m0[14];
  let ux = x - vx;
  let uz = z - vz;
  let len = Math.hypot(ux, uz) || 1;
  // Mostly off to the side it's on, a little away
  const side = ux * -hz + uz * hx > 0 ? 1 : -1;
  ux = -hz * side * 0.8 + (ux / len) * 0.4;
  uz = hx * side * 0.8 + (uz / len) * 0.4;
  len = Math.hypot(ux, uz) || 1;
  const turn = rand(-0.5, 0.5);
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  [ux, uz] = [(ux / len) * c - (uz / len) * s, (ux / len) * s + (uz / len) * c];
  // Find the floe this penguin stands on so it hops cleanly outward toward its
  // nearest open-water edge (never cutting across the middle through buddies!)
  let out = 2;
  let floeCx = null;
  let floeCz = null;
  let floeR = FLOE_RADIUS;
  let bestFloeSq = FLOE_NEAR * FLOE_NEAR;
  const floes = group.userData.instanceData.iceFloe;
  for (let k = 0; floes && k < floes.count; k++) {
    const e = floes.matrices;
    const fx = e[k * 16 + 12];
    const fz = e[k * 16 + 14];
    const scale = Math.hypot(e[k * 16], e[k * 16 + 2]);
    const dSq = (fx - x) * (fx - x) + (fz - z) * (fz - z);
    if (dSq < bestFloeSq && scale >= 0.9) {
      bestFloeSq = dSq;
      floeCx = fx;
      floeCz = fz;
      floeR = FLOE_RADIUS * scale;
    }
  }
  if (floeCx !== null) {
    const ox = x - floeCx;
    const oz = z - floeCz;
    const oLen = Math.hypot(ox, oz);
    if (oLen > 1.2) {
      ux = ox / oLen;
      uz = oz / oLen;
      out = Math.max(2.5, floeR - oLen + 1.2);
    } else {
      out = Math.max(3, floeR * 0.75);
    }
  }
  const hops = Math.min(2, Math.max(1, Math.round(out / 5.5)));
  const anim = {
    kind: 'scatter',
    group,
    p0: new THREE.Vector3(x, m0[13], z),
    ux,
    uz,
    // From facing its own way (model +z) to facing (ux, uz), the short way
    turn: wrapAngle(Math.atan2(ux, uz) - Math.atan2(m0[8], m0[10])),
    sway,
    hops,
    hopLen: (out + 0.5) / hops,
    t: -rand(0, 0.03),
    splashed: false,
    pieces: [],
  };
  // Crisp ice-cyan snow-kick puff & sparkles that read clearly against white ice
  sparkBurst(x, m0[13] + 1.2, z, 16, ELECTRIC_A, LANTERN_GLASS, 16, -24, 1.8);
  cloudBurst(
    x,
    m0[13] + 0.8,
    z,
    2.8,
    1.8,
    LANTERN_GLASS,
    12,
    2.0,
    5.4,
    6,
    0.78,
    1.1
  );
  parts.forEach((part) => {
    const m = _m.fromArray(copyMatrix(part)).multiply(_pose).toArray([]);
    const piece = addPiece(part.type, m.slice(), copyColor(part), group);
    piece.m0 = m;
    piece.anim = anim;
    anim.pieces.push(piece);
    moving.add(piece);
    hidePart(part);
  });
}

// Where a scattering penguin is at its time t: into _r (its turn and tilt)
// and _p (how far its feet have moved). Returns whether it's gone.
function scatterPose(anim) {
  const t = Math.max(0, anim.t);
  const hopTime = HOP_TIME * 0.82;
  const hopEnd = anim.hops * hopTime;
  let along;
  let up;
  let pitch;
  let roll;
  // It turns and stops swaying over its first hop, easing in and out
  const e = smoothstep(Math.min(1, t / hopTime));
  const turn = anim.turn * e;
  anim.swayNow = anim.sway * (1 - e);
  if (t < hopEnd) {
    const h = t / hopTime;
    const f = h - Math.floor(h);
    along = Math.floor(h) * anim.hopLen + f * anim.hopLen;
    up = Math.sin(f * Math.PI) * HOP_HEIGHT * 1.25;
    roll = Math.sin(h * Math.PI) * 0.36;
    pitch = Math.sin(f * Math.PI) * 0.22;
  } else {
    // Expressive horizontal belly-flop leap into the water
    const d = Math.min(1, (t - hopEnd) / DIVE_TIME);
    along = anim.hops * anim.hopLen + d * DIVE_OUT;
    up = Math.sin(d * Math.PI) * HOP_HEIGHT * 1.45 - d * d * DIVE_DEPTH;
    pitch = Math.min(1.65, 0.65 + d * 2.4);
    roll = Math.sin(d * Math.PI * 2) * 0.14;
  }
  _r.makeRotationY(turn);
  _r.premultiply(_r2.makeRotationAxis(_axis.set(anim.uz, 0, -anim.ux), pitch));
  _r.premultiply(_r2.makeRotationAxis(_axis.set(anim.ux, 0, anim.uz), roll));
  _p.set(anim.ux * along, up, anim.uz * along);
  return t >= hopEnd + DIVE_TIME;
}

// Steps a bounding sheep along the ground; at the end it stands where it
// stopped.
function stepSheepHop(anim, delta) {
  anim.t += delta;
  const t = Math.max(0, anim.t);
  const hopEnd = anim.hops * HOP_TIME;
  const e = smoothstep(Math.min(1, t / HOP_TIME));
  const h = Math.min(t, hopEnd) / HOP_TIME;
  const f = t >= hopEnd ? 0 : h - Math.floor(h);
  const along = Math.min(h, anim.hops) * anim.hopLen;
  anim.x = anim.p0.x + anim.ux * along;
  anim.z = anim.p0.z + anim.uz * along;
  const ground = Math.max(getElevation(anim.x, anim.z), WATER_LEVEL - 0.5);
  anim.y = ground + Math.sin(f * Math.PI) * HOP_HEIGHT * 1.35;
  anim.yaw = anim.yaw0 + anim.turn * e;
  anim.pitch = t >= hopEnd ? 0 : -Math.cos(f * Math.PI) * 0.22;
  anim.angle = 0;
  if (t >= hopEnd) {
    anim.y = ground;
    anim.done = true;
  }
}

function countPieces() {
  let n = 0;
  for (const p of pools.values()) n += p.pieces.length;
  return n + objectPieces.size;
}

// --- HITS ---

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

// --- WINGS AND THIN PROPS ---
// The plane counts as a ball of PLANE_RADIUS, which is fine for houses and
// leafy trees but lets a wing (halfSpan ~14 units) slice through a
// streetlight's pole, a silo, a dead trunk or a bridge pier untouched. So for
// thin props the local plane's whole wing is checked, tip to tip, leaning
// with its roll, against the prop's upright axis. A leafy tree's canopy
// still only sheds leaves when a wing brushes it (skimTree), and houses
// keep the ball. A streetlight also counts its arm out over the road.
// The lamp's pole (base to top) and its arm with the bulb, in its own
// model's space (terrain-geometry.js streetlight*Geo)
const LAMP_POLE = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 25, 0)];
const LAMP_ARM = [
  new THREE.Vector3(-0.5, 24, 0),
  new THREE.Vector3(17.75, 23.8, 0),
];
const LAMP_POLE_RADIUS = 0.8;
const LAMP_ARM_RADIUS = 0.5;
// Furthest a lamp's arm reaches from its pole (units)
const LAMP_ARM_REACH = 18;
// A building counts as thin when it's at least this many times taller than
// it is wide (a bridge pier's shaft)
const THIN_BUILDING = 4;
const _closest2 = {t: 0, distSq: 0};
const _wing = {right: new THREE.Vector3(), halfSpan: 0, drop: 0};
const _lampM = new THREE.Matrix4();
const _q0 = new THREE.Vector3();
const _q1 = new THREE.Vector3();

// Whether a prop (its parts, kind, hit radius and height) is thin enough
// for the wing check
function wingCanHit(parts, kind, radius, height) {
  // Critters only scatter, and a dry-stone wall has its own hit test
  if (kind === BREAKABLE.CRITTER || /^stoneWall/.test(parts[0].type)) {
    return false;
  }
  if (kind === BREAKABLE.HOUSE) return height >= radius * 2 * THIN_BUILDING;
  if (kind !== BREAKABLE.TREE) return true;
  if (!TREE_PART.test(parts[0].type) && !SWAMP_CANOPY[parts[0].type]) {
    return true;
  }
  const canopy = canopyOf(parts);
  return !canopy || NO_LEAVES.test(canopy);
}

// The local plane's wing for this frame, or null (the buggy, or no model)
function planeWing() {
  const model = state.airplaneModel;
  if (!model?.halfSpan) return null;
  model.updateWorldMatrix(true, false);
  _wing.right.setFromMatrixColumn(model.matrixWorld, 0).normalize();
  _wing.halfSpan = model.halfSpan;
  // How far below the centre a wingtip can reach, banked over
  _wing.drop = model.halfSpan * Math.abs(_wing.right.y);
  return _wing;
}

// Whether the wing, moving from a to b, touches thin prop i (a streetlight's
// pole or arm, or anything else's upright axis)
function wingHitsProp(group, index, i, a, b, wing) {
  if (!index.wing[i]) return false;
  // Cheap check first: nowhere near it (or a lamp's arm)
  closestOnSegment(a.x, a.z, b.x, b.z, index.cx[i], index.cz[i], _closest2);
  const near =
    wing.halfSpan + index.radius[i] + LAMP_ARM_REACH + BREAK.WING_THICK;
  if (_closest2.distSq > near * near) return false;
  const parts = propParts(group, i);
  if (parts[0]?.type !== 'streetlightPole') {
    const far = wing.halfSpan + index.radius[i] + BREAK.WING_THICK;
    if (_closest2.distSq > far * far) return false;
    _q0.set(index.cx[i], index.base[i], index.cz[i]);
    _q1.set(index.cx[i], index.top[i], index.cz[i]);
    return wingSweptHit(
      a,
      b,
      wing.right,
      wing.halfSpan,
      _q0,
      _q1,
      index.radius[i] + BREAK.WING_THICK
    );
  }
  const segs = [
    [parts[0], LAMP_POLE, LAMP_POLE_RADIUS],
    [parts[1], LAMP_ARM, LAMP_ARM_RADIUS],
  ];
  for (const [part, [p0, p1], radius] of segs) {
    if (!part) continue;
    _lampM.fromArray(copyMatrix(part));
    _q0.copy(p0).applyMatrix4(_lampM);
    _q1.copy(p1).applyMatrix4(_lampM);
    if (
      wingSweptHit(
        a,
        b,
        wing.right,
        wing.halfSpan,
        _q0,
        _q1,
        radius + BREAK.WING_THICK
      )
    ) {
      return true;
    }
  }
  return false;
}

const _near = [];

// --- BOATS ---
// Sailboats drift and bob (flight-camera.js), so they aren't in a chunk's
// list: each frame the vehicle is checked against the sailboats nearby, and
// one hit rolls over and sinks (pos.sunk stops it being drawn), for the
// session. You pass straight through the ghost ship.

// How far a boat's middle can be from its chunk's (units)
const BOAT_RANGE = 1200;
const SAILBOAT_SCALE = 1.8;
// Sunk sailboats this session: chunk key + ':s' + index
const sunk = new Set();
let _sailboatShape = null;

// A sailboat's reach and height above its waterline, from its models
function sailboatShape() {
  if (_sailboatShape) return _sailboatShape;
  const hull = geoBox('boatHull0');
  const mast = geoBox('boatMast');
  _sailboatShape = {
    radius: Math.max(hull.h.x, hull.h.z) * SAILBOAT_SCALE * 0.7,
    top: (mast.c.y + mast.h.y) * SAILBOAT_SCALE,
  };
  return _sailboatShape;
}

// The models of sailboat `index` of a chunk, each with the mesh and instance
// drawing it: [[type, mesh, slot], ...]
function sailboatModels(ud, index) {
  const c = ud.boatColorIndices[index];
  return [
    ['boatHull' + c, ud.boatHulls[c], ud.boatInstIndices[index]],
    ['boatRim', ud.boatRims, index],
    ['boatDeck', ud.boatDecks, index],
    ['boatMast', ud.boatMasts, index],
    ['boatBoom', ud.boatBooms, index],
    ['boatSail', ud.boatSails, index],
  ];
}

function sinkBoat(group, index, dx, dz, mine, buggy) {
  const ud = group.userData;
  const pos = ud.sailboatPositions[index];
  pos.sunk = true;
  sunk.add(chunkKey(ud.chunkX, ud.chunkZ) + ':s' + index);
  const models = sailboatModels(ud, index);
  // Where it is now, from its mast's matrix
  const mast = models[3][1];
  const m0 = mast.instanceMatrix.array.slice(index * 16, index * 16 + 16);
  m0[12] += mast.position.x;
  m0[13] += mast.position.y;
  m0[14] += mast.position.z;
  const x = m0[12];
  const z = m0[14];
  // Rolls away from the hit, about its length
  const fx = m0[8];
  const fz = m0[10];
  const len = Math.hypot(fx, fz) || 1;
  const side = dx * -fz + dz * fx > 0 ? 1 : -1;
  const anim = {
    kind: 'sink',
    pivot: new THREE.Vector3(x, WATER_LEVEL, z),
    axis: new THREE.Vector3((fx / len) * side, 0, (fz / len) * side),
    t: 0,
    roll: 0,
    bob: 0,
    drop: 0,
    done: false,
    pieces: [],
  };
  // Stop drawing it now (flight-camera.js keeps it hidden while it moves
  // the rest)
  const hide = (mesh, slot) => {
    if (!mesh || slot < 0) return;
    mesh.instanceMatrix.array.fill(0, slot * 16, slot * 16 + 16);
    mesh.instanceMatrix.needsUpdate = true;
  };
  for (const [, mesh, slot] of models) hide(mesh, slot);
  hide(pos.moored ? ud.boatMooredReflections : ud.boatReflections, index);
  const sailM0 = pos.moored
    ? _m.fromArray(m0).multiply(SAIL_FURL).toArray(new Float32Array(16))
    : m0;
  for (const [type] of models) {
    const partM0 = type === 'boatSail' ? sailM0 : m0;
    const piece = addPiece(type, partM0.slice(), null, group);
    piece.m0 = partM0;
    piece.anim = anim;
    anim.pieces.push(piece);
    moving.add(piece);
  }
  const shape = sailboatShape();
  waterJet(
    x,
    WATER_LEVEL + 0.6,
    z,
    dx * 6,
    38,
    dz * 6,
    4.5,
    22,
    2.8,
    9.5,
    1.25,
    -28
  );
  bubbleRing(x, WATER_LEVEL + 0.2, z, Math.max(6, shape.radius * 0.9), 20);
  propPuffs(x, WATER_LEVEL, z, shape.radius, 4, SPRAY, 40, 7, 6);
  // Wave 4: Comical bubbling foam rings rising as the capsized sailboat sinks
  addEmitter(group, x, WATER_LEVEL + 0.2, z, 3.2, (e, dt) => {
    e.accum += dt;
    if (e.accum < 0.36) return;
    e.accum = 0;
    const shrink = Math.max(0.35, 1 - (e.age / e.duration) * 0.55);
    bubbleRing(
      e.x + rand(-2.5, 2.5),
      WATER_LEVEL + 0.2,
      e.z + rand(-2.5, 2.5),
      Math.max(4, shape.radius * 0.85 * shrink),
      14
    );
    waterJet(
      e.x + rand(-2, 2),
      WATER_LEVEL + 0.3,
      e.z + rand(-2, 2),
      0,
      14 + 12 * shrink,
      0,
      2.2,
      4,
      1.8,
      5.2,
      0.85,
      -26
    );
  });
  glide?.hits.push('house');
  if (mine) {
    const keep = speedKept('house', buggy);
    if (buggy) slowBuggy(keep);
    else state.flightSpeedMultiplier *= keep;
    state.impactShake = Math.max(state.impactShake || 0, SHAKE.house);
    smashHaptic(true);
    playSmashSound(true, 0.72, 0);
    playBoatGlug(1);
  } else {
    const d = getCameraWorldPosition().distanceTo(_v.set(x, WATER_LEVEL, z));
    if (d < HEAR_RANGE) {
      const loud = 1 - d / HEAR_RANGE;
      playSmashSound(true, loud * 0.72, 0);
      playBoatGlug(loud);
    }
  }
}

// Checks the sailboats a vehicle (radius r) touched moving from a to b
function sweepBoats(a, b, r, ux, uz, mine, buggy) {
  if (Math.min(a.y, b.y) - r > WATER_LEVEL + 120) return;
  for (const group of watercraftChunks) {
    const ud = group.userData;
    const list = ud.sailboatPositions;
    if (!list) continue;
    const wp = ud.worldPosition || group.position;
    if (Math.abs(wp.x - b.x) > BOAT_RANGE || Math.abs(wp.z - b.z) > BOAT_RANGE)
      continue;
    const shape = sailboatShape();
    list.forEach((pos, index) => {
      if (pos.sunk) return;
      const x = pos.worldX ?? wp.x + pos.x;
      const z = pos.worldZ ?? wp.z + pos.z;
      const top = pos.y + shape.top;
      if (sweptHit(a, b, r, x, z, shape.radius, WATER_LEVEL - 2, top)) {
        sinkBoat(group, index, ux, uz, mine, buggy);
      }
    });
  }
}

// Checks the props a vehicle (radius r) touched moving from a to b
function sweep(a, b, r, mine, buggy) {
  const wing = glide ? glide.wing : mine && !buggy ? planeWing() : null;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const step = Math.hypot(dx, dz);
  if (step < 1e-4 || step > BREAK.MAX_STEP) return;
  const dt = Math.max(1e-3, state.smoothedDelta || 1 / 60);
  const kts = mine
    ? BASE_FLIGHT_SPEED * Math.abs(state.flightSpeedMultiplier) * 60
    : (glide?.speed ?? step / dt); // 1 unit/s is about 1 knot
  const minY = Math.min(a.y, b.y) - Math.max(r, wing ? wing.drop : 0);
  // Well above the ground, nothing to hit (and no chunk to index)
  if (minY - getElevation(b.x, b.z) > HIGH_ABOVE_GROUND) return;
  const ux = dx / step;
  const uz = dz / step;
  // A plane looks a little further, for canopies it brushes through
  const reach = buggy ? r : r + SKIM_MARGIN;
  const x0 = Math.min(a.x, b.x) - reach;
  const x1 = Math.max(a.x, b.x) + reach;
  const z0 = Math.min(a.z, b.z) - reach;
  const z1 = Math.max(a.z, b.z) + reach;
  // A chunk's props can stand a little past its edge (a town's streets run
  // on), so neighbours close by are checked too
  const cx0 = Math.round((x0 - CHUNK_SPILL) / CHUNK_SIZE);
  const cx1 = Math.round((x1 + CHUNK_SPILL) / CHUNK_SIZE);
  const cz0 = Math.round((z0 - CHUNK_SPILL) / CHUNK_SIZE);
  const cz1 = Math.round((z1 + CHUNK_SPILL) / CHUNK_SIZE);
  _near.length = 0;
  for (let cx = cx0; cx <= cx1; cx++) {
    for (let cz = cz0; cz <= cz1; cz++) {
      const group = chunks.get(`${cx},${cz}`);
      if (group?.userData.breakables) _near.push(group);
    }
  }
  _near.push(...standaloneProps);
  sweepBoats(a, b, r, ux, uz, mine, buggy);
  // Sheep that have already bounded off or landed from a punt stay live at
  // their new spot (and can be punted mid-hop if the buggy catches them)
  for (const anim of sheepAnims) {
    if (
      Math.abs(anim.x - b.x) > BREAK.SHEEP_PLANE_SCARE + r + step ||
      Math.abs(anim.z - b.z) > BREAK.SHEEP_PLANE_SCARE + r + step
    ) {
      continue;
    }
    if (anim.mode === 'punt' && !anim.done) continue;
    if (
      buggy &&
      sweptHit(
        a,
        b,
        r,
        anim.x,
        anim.z,
        BREAK.SHEEP_HIT_RADIUS,
        anim.y - 3,
        anim.y + BREAK.SHEEP_HIT_HEIGHT
      )
    ) {
      puntSheep(anim, ux, uz, kts, mine, buggy);
    } else if (
      anim.done &&
      shouldScareSheep(a, b, r, ux, uz, anim.x, anim.y, anim.z, buggy)
    ) {
      hopSheep(anim, b.x, b.z, ux, uz);
    }
  }
  for (const group of _near) {
    const index = chunkIndex(group);
    if (!index || minY > index.maxTop) continue;
    for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++) {
      for (let gz = Math.floor(z0 / CELL); gz <= Math.floor(z1 / CELL); gz++) {
        const cell = index.cells.get(gx * 100003 + gz);
        if (!cell) continue;
        for (const i of cell) {
          if (index.broken.has(i)) continue;
          const critter = propKind(group.userData, i) === BREAKABLE.CRITTER;
          if (critter && LAND_CRITTER.test(propParts(group, i)[0].type)) {
            const sx = index.cx[i];
            const sy = index.base[i];
            const sz = index.cz[i];
            if (
              buggy &&
              sweptHit(
                a,
                b,
                r,
                sx,
                sz,
                BREAK.SHEEP_HIT_RADIUS,
                sy - 3,
                sy + BREAK.SHEEP_HIT_HEIGHT
              )
            ) {
              const anim = createSheepAnim(group, index, i);
              puntSheep(anim, ux, uz, kts, mine, buggy);
            } else if (shouldScareSheep(a, b, r, ux, uz, sx, sy, sz, buggy)) {
              const anim = createSheepAnim(group, index, i);
              hopSheep(anim, b.x, b.z, ux, uz);
            }
            continue;
          }
          const cap = glide && canopyOf(propParts(group, i)) === 'mushroomCap';
          if (
            cap
              ? touchesMushroom(
                  glide.points,
                  _move,
                  index.cx[i],
                  index.cz[i],
                  index.radius[i] / BREAK.TREE_REACH,
                  index.base[i],
                  index.top[i]
                )
              : sweptHit(
                  a,
                  b,
                  r,
                  index.cx[i],
                  index.cz[i],
                  index.radius[i],
                  index.base[i],
                  index.top[i]
                ) ||
                (wing && wingHitsProp(group, index, i, a, b, wing))
          ) {
            if (critter) {
              scatter(group, index, i, b.x, b.z, ux, uz);
              continue;
            }
            // Some props have gaps you can pass through (a rock arch) or thin
            // sloped runs (an Irish dry-stone pasture wall)
            const spec = propSpec(group.userData, i);
            if (spec?.hit && !spec.hit(b, r, a, wing)) continue;
            const firstPart = propParts(group, i)[0];
            if (
              firstPart &&
              /^stoneWall/.test(firstPart.type) &&
              !sweptWallHit(
                a,
                b,
                r,
                copyMatrix(firstPart),
                STONE_WALL_HALF_WIDTH,
                firstPart.type.endsWith('Ruined')
                  ? STONE_WALL_RUINED_HEIGHT
                  : STONE_WALL_HEIGHT
              )
            ) {
              continue;
            }
            // Falls the way it was pushed, give or take
            const jitter = rand(-0.3, 0.3);
            const c = Math.cos(jitter);
            const s = Math.sin(jitter);
            breakProp(
              group,
              index,
              i,
              ux * c - uz * s,
              ux * s + uz * c,
              kts,
              mine,
              buggy
            );
          } else if (
            !buggy &&
            !critter &&
            propKind(group.userData, i) === BREAKABLE.TREE &&
            sweptHit(
              a,
              b,
              r,
              index.cx[i],
              index.cz[i],
              index.radius[i] * SKIM_REACH,
              index.base[i] + (index.top[i] - index.base[i]) * SKIM_FROM,
              index.top[i]
            )
          ) {
            skimTree(group, index, i, b, ux, uz, kts);
          } else if (
            !buggy &&
            !critter &&
            kts > WASH_SPEED &&
            propKind(group.userData, i) === BREAKABLE.TREE &&
            sweptHit(
              a,
              b,
              r,
              index.cx[i],
              index.cz[i],
              WASH_REACH + index.radius[i],
              index.top[i] - 2,
              index.top[i] + WASH_ABOVE
            )
          ) {
            skimTree(group, index, i, b, ux, uz, kts, true);
          }
        }
      }
    }
  }
}

// Shakes leaves off a tree whose canopy the plane at `p` (heading along
// (ux, uz)) brushed through, on the side it went by, at most once every
// SKIM_AGAIN seconds per tree. With `wash`, the plane only flew low over it:
// a few leaves blow off the top.
function skimTree(group, index, i, p, ux, uz, kts, wash = false) {
  const key = `${group.userData.chunkX},${group.userData.chunkZ}:${i}`;
  const now = performance.now() / 1000;
  if (
    now - (skimmedAt.get(key) ?? -Infinity) <
    (wash ? WASH_AGAIN : SKIM_AGAIN)
  ) {
    return;
  }
  if (skimmedAt.size > 256) {
    for (const [k, t] of skimmedAt) {
      if (now - t > WASH_AGAIN) skimmedAt.delete(k);
    }
  }
  const canopyType = canopyOf(propParts(group, i));
  if (!canopyType || NO_LEAVES.test(canopyType)) return;
  skimmedAt.set(key, now);
  // Where the canopy's edge is nearest the plane
  const cx = index.cx[i];
  const cz = index.cz[i];
  const base = index.base[i];
  const top = index.top[i];
  const canopy = index.radius[i] / BREAK.TREE_REACH;
  const ox = p.x - cx;
  const oz = p.z - cz;
  const d = Math.hypot(ox, oz);
  const k = d > canopy * 0.6 ? (canopy * 0.6) / d : 1;
  const y = wash
    ? top - 3
    : Math.min(top - 1, Math.max(base + (top - base) * 0.5, p.y));
  leafBurst(
    cx + ox * k * (wash ? 0.5 : 1),
    y - 2,
    cz + oz * k * (wash ? 0.5 : 1),
    Math.max(2, canopy * (wash ? 0.4 : 0.3)),
    4,
    base,
    LEAF_PUFF,
    wash ? 6 + Math.floor(Math.random() * 5) : 12,
    leafShape(canopyType),
    leafSize(top - base),
    6,
    ux,
    uz,
    Math.min(40, kts * 0.12)
  );
}

function sweepVehicle(id, pos, buggy, mine) {
  _b.copy(pos);
  if (buggy) _b.y += BUGGY_CENTER;
  const last = lastPos.get(id);
  if (last) {
    _a.copy(last);
    sweep(_a, _b, buggy ? BREAK.BUGGY_RADIUS : BREAK.PLANE_RADIUS, mine, buggy);
    last.copy(_b);
  } else {
    lastPos.set(id, _b.clone());
  }
}

// --- EACH FRAME ---

function animate(delta) {
  for (const piece of moving) {
    const anim = piece.anim;
    if (anim.kind === 'topple') {
      // Pieces of one tree share it: step it once per frame
      if (anim.stepped !== frame) {
        anim.stepped = frame;
        stepTopple(anim, delta);
        if (anim.onLand && !anim.landed && anim.angle >= anim.rest - 1e-4) {
          anim.landed = true;
          anim.onLand();
        }
      }
      _r.makeRotationAxis(_axis.copy(anim.axis).normalize(), anim.angle);
    } else if (anim.kind === 'sink') {
      if (anim.stepped !== frame) {
        anim.stepped = frame;
        stepSink(anim, delta);
      }
      const pv = anim.pivot;
      _m.makeTranslation(pv.x, pv.y - anim.drop + (anim.bob || 0), pv.z);
      _m.multiply(_r.makeRotationAxis(anim.axis, anim.roll));
      _m.multiply(_t.makeTranslation(-pv.x, -pv.y, -pv.z));
      _m.multiply(_m0.fromArray(piece.m0));
      _m.toArray(piece.m);
      if (anim.done) removePiece(piece);
      continue;
    } else if (anim.kind === 'sheep') {
      if (anim.stepped !== frame) {
        anim.stepped = frame;
        if (anim.mode === 'sink') {
          // Settles under the surface, then it's gone
          anim.t += delta;
          anim.y -= delta * (1 + anim.t * 4);
          anim.done = anim.t > SHEEP_SINK_TIME;
        } else if (anim.mode === 'hop') {
          stepSheepHop(anim, delta);
        } else if (anim.mode === 'punt') {
          const prevBounces = anim.bounces;
          stepSheepPunt(anim, delta, (x, z) =>
            Math.max(getElevation(x, z), WATER_LEVEL - 0.5)
          );
          if (
            !anim.splashed &&
            getElevation(anim.x, anim.z) < WATER_LEVEL &&
            anim.y <= WATER_LEVEL
          ) {
            anim.splashed = true;
            propPuffs(anim.x, WATER_LEVEL, anim.z, 2, 2.5, SPRAY, 12, 4, 3);
            bubbleRing(anim.x, WATER_LEVEL + 0.15, anim.z, 3.2, 12);
          } else if (anim.bounces > prevBounces || anim.done) {
            const dust = sampleGroundColor(anim.x, anim.z, _dust)
              ? _dust.lerp(DUST, 0.5)
              : DUST;
            propPuffs(anim.x, anim.y, anim.z, 2, 1.5, dust, 6, 2.5, 1.5);
            if (anim.woolColor) {
              LEAF_PUFF.setRGB(
                anim.woolColor[0],
                anim.woolColor[1],
                anim.woolColor[2]
              );
            } else {
              LEAF_PUFF.copy(WOOL_CREAM);
            }
            cloudBurst(
              anim.x,
              anim.y + 1.2,
              anim.z,
              2.2,
              1.6,
              LEAF_PUFF,
              8,
              1.6,
              4.6,
              4,
              0.68,
              1.2
            );
          }
        }
        // Landed (or hopped) in a lake or the sea: under it goes
        if (
          anim.mode !== 'sink' &&
          anim.y <= WATER_LEVEL &&
          getElevation(anim.x, anim.z) < WATER_LEVEL - 0.5
        ) {
          sinkSheep(anim);
        }
      }
      const cy = 1.6 * anim.size;
      _m.makeTranslation(anim.x, anim.y + cy, anim.z);
      if (anim.angle) _m.multiply(_r.makeRotationAxis(anim.axis, anim.angle));
      _m.multiply(_t.makeTranslation(0, -cy, 0));
      _m.multiply(_r2.makeRotationY(anim.yaw));
      if (anim.pitch) _m.multiply(_r.makeRotationX(anim.pitch));
      _m.scale(_s.set(anim.size, anim.size, anim.size));
      _m.toArray(piece.m);
      if (anim.done && anim.mode === 'sink') {
        removePiece(piece);
      } else if (anim.done) {
        moving.delete(piece);
        pool(piece.type).dirty = true;
      }
      continue;
    } else if (anim.kind === 'scatter') {
      if (anim.stepped !== frame) {
        anim.stepped = frame;
        anim.t += delta;
      }
      const gone = scatterPose(anim);
      const pv = anim.p0;
      // Wave 4: Expressive belly-flop water entry with tall frothy splash
      // crown, bright concentric bubble rings, lingering ripples, and plop SFX
      if (!anim.splashed && pv.y + _p.y < WATER_LEVEL + 0.8) {
        anim.splashed = true;
        const sx = pv.x + _p.x;
        const sz = pv.z + _p.z;
        waterJet(
          sx,
          WATER_LEVEL + 0.5,
          sz,
          anim.ux * 3,
          58,
          anim.uz * 3,
          3.0,
          28,
          3.2,
          10.5,
          1.85,
          -24
        );
        cloudBurst(
          sx,
          WATER_LEVEL + 1.2,
          sz,
          3.6,
          3.8,
          SNOW,
          20,
          3.0,
          9.5,
          14,
          0.94,
          1.4
        );
        bubbleRing(sx, WATER_LEVEL + 0.2, sz, 5.5, 24);
        bubbleRing(sx, WATER_LEVEL + 0.2, sz, 2.8, 16);
        propPuffs(sx, WATER_LEVEL + 0.5, sz, 3.2, 3.6, SPRAY, 22, 4.8, 4.8);
        if (anim.group) {
          addEmitter(anim.group, sx, WATER_LEVEL + 0.2, sz, 2.2, (e, dt) => {
            e.accum += dt;
            if (e.accum < 0.38) return;
            e.accum = 0;
            bubbleRing(e.x, WATER_LEVEL + 0.2, e.z, 3.8 + e.age * 1.6, 20);
          });
        }
        const now = performance.now();
        if (now - lastCritterSoundAt > 240) {
          const loud = hearLoud(sx, WATER_LEVEL, sz, false);
          if (loud > 0.12) {
            lastCritterSoundAt = now;
            playPenguinSplash(loud);
          }
        }
      }
      _m.makeTranslation(pv.x + _p.x, pv.y + _p.y, pv.z + _p.z);
      _m.multiply(_r);
      _m.multiply(_t.makeTranslation(-pv.x, -pv.y, -pv.z));
      _m.multiply(_m0.fromArray(piece.m0));
      _m.multiply(_t.makeRotationZ(-anim.swayNow));
      _m.toArray(piece.m);
      if (gone) removePiece(piece);
      continue;
    } else if (anim.kind === 'fold') {
      stepFold(anim, delta);
      _r.makeRotationAxis(_axis.copy(anim.axis).normalize(), anim.lean);
      _r.multiply(_t.makeScale(1, anim.squash, 1));
    } else if (anim.kind === 'bounce') {
      stepBouncingDebris(anim, delta, anim.gravity, groundFloor);
      _m.makeTranslation(anim.x, anim.y, anim.z);
      if (anim.flipAxis && anim.flipAngle) {
        _m.multiply(_r2.makeRotationAxis(anim.flipAxis, anim.flipAngle));
      }
      _m.multiply(_r.makeRotationAxis(anim.axis, anim.angle));
      _m.multiply(_t.makeTranslation(-anim.from.x, -anim.from.y, -anim.from.z));
      _m.multiply(_m0.fromArray(piece.m0));
      _m.toArray(piece.m);
      piece.object?.matrix.fromArray(piece.m);
      anim.onStep?.(piece, delta);
      if (anim.justLanded) anim.onLand?.(piece, anim.impactSpeed);
      if (anim.done) moving.delete(piece);
      continue;
    } else if (anim.kind === 'runawayWheel') {
      stepRunawayWheel(anim, delta, groundFloor);
      _m.makeTranslation(anim.x, anim.y, anim.z);
      _m.multiply(_r.makeRotationAxis(anim.rollAxis, anim.tilt));
      _m.multiply(_r2.makeRotationAxis(anim.axle, anim.rollAngle));
      _m.multiply(_t.makeTranslation(-anim.from.x, -anim.from.y, -anim.from.z));
      _m.multiply(_m0.fromArray(piece.m0));
      _m.toArray(piece.m);
      piece.object?.matrix.fromArray(piece.m);
      anim.onStep?.(piece, delta);
      if (anim.justTouchdown) anim.onTouchdown?.(piece);
      if (anim.justTipped) anim.onLand?.(piece);
      if (anim.done) moving.delete(piece);
      continue;
    } else if (anim.kind === 'parachute') {
      stepParachuteFlutter(anim, delta, groundFloor);
      const sxz = anim.scaleXZ ?? 1;
      _m.makeTranslation(anim.x, anim.y, anim.z);
      _m.multiply(_r.makeRotationY(anim.yaw));
      _m.multiply(_r2.makeRotationX(anim.tiltX));
      _m.multiply(_t.makeRotationZ(anim.tiltZ));
      _m.multiply(_t.makeScale(sxz, anim.scaleY, sxz));
      _m.multiply(_t.makeTranslation(-anim.from.x, -anim.from.y, -anim.from.z));
      _m.multiply(_m0.fromArray(piece.m0));
      _m.toArray(piece.m);
      piece.object?.matrix.fromArray(piece.m);
      if (anim.justLanded) anim.onLand?.(piece);
      if (anim.done) moving.delete(piece);
      continue;
    } else {
      stepFlying(anim, delta, GRAVITY);
      _m.makeTranslation(anim.x, anim.y, anim.z);
      _m.multiply(_r.makeRotationAxis(anim.axis, anim.angle));
      _m.multiply(_t.makeTranslation(-anim.from.x, -anim.from.y, -anim.from.z));
      _m.multiply(_m0.fromArray(piece.m0));
      _m.toArray(piece.m);
      piece.object?.matrix.fromArray(piece.m);
      if (anim.burst) {
        anim.t += delta;
        if (anim.done || anim.t > anim.burst.at) burstSpire(piece);
        continue;
      }
      if (anim.done) moving.delete(piece);
      continue;
    }
    // Turn about the base: T(pivot) R T(-pivot) M0
    const pv = anim.pivot;
    _m.makeTranslation(pv.x, pv.y, pv.z);
    _m.multiply(_r);
    _m.multiply(_t.makeTranslation(-pv.x, -pv.y, -pv.z));
    _m.multiply(_m0.fromArray(piece.m0));
    _m.toArray(piece.m);
    piece.object?.matrix.fromArray(piece.m);
    if (anim.done) moving.delete(piece);
  }
  if (activeEmitters.length > 0) {
    for (const emitter of activeEmitters) {
      emitter.onStep?.(emitter, delta);
    }
    stepEmitters(activeEmitters, delta);
  }
}

// Shows the wrecks of chunks loaded again, and drops the pieces of chunks
// unloaded
function syncChunks() {
  const isGone = (entry) => {
    if (!entry.group) return true;
    const {chunkX, chunkZ, standalone} = entry.group.userData;
    return !standalone && chunks.get(`${chunkX},${chunkZ}`) !== entry.group;
  };
  // Clean up continuous emitters immediately on chunk unload so nothing keeps
  // spraying in empty air
  for (let i = activeEmitters.length - 1; i >= 0; i--) {
    if (isGone(activeEmitters[i])) {
      activeEmitters[i].done = true;
      activeEmitters[i].group = null;
      activeEmitters.splice(i, 1);
    }
  }
  for (const group of chunks.values()) {
    const ud = group.userData;
    if (ud.breakSynced || !ud.breakables || !ud.instanceData) continue;
    const n = propCount(ud);
    ud.breakSynced = true;
    const key = chunkKey(ud.chunkX, ud.chunkZ);
    ud.sailboatPositions?.forEach((pos, index) => {
      if (sunk.has(key + ':s' + index)) pos.sunk = true;
    });
    const list = wrecks.get(key);
    if (!list) continue;
    ud.breakBroken = new Set();
    for (const [i, wreck] of list) {
      if (i >= n) continue;
      const parts = propParts(group, i);
      // Only if the prop is where it was (a graphics setting can change
      // what a chunk holds)
      const m = parts[0] && copyMatrix(parts[0]);
      if (
        !m ||
        Math.abs(m[12] - wreck.x) > 0.5 ||
        Math.abs(m[14] - wreck.z) > 0.5
      )
        continue;
      ud.breakBroken.add(i);
      for (const part of parts) hidePart(part);
      if (hasChimney(parts)) hideChimneySmoke(group, wreck.x, wreck.z);
      propSpec(ud, i)?.onBreak?.(group);
      wreck.pieces = wreck.pieces.map((old) =>
        addPiece(old.type, old.m, old.color, group, {
          object: parts[old.k]?.object,
          k: old.k,
        })
      );
      if (wreck.sheepAnim) {
        wreck.sheepAnim.group = group;
        wreck.sheepAnim.pieces = wreck.pieces;
        for (const piece of wreck.pieces) piece.anim = wreck.sheepAnim;
        sheepAnims.add(wreck.sheepAnim);
      }
    }
  }
  // Pieces of chunks no longer loaded
  if (--sweepTimer > 0) return;
  sweepTimer = 30;
  for (const p of pools.values()) {
    for (let i = p.pieces.length - 1; i >= 0; i--) {
      const piece = p.pieces[i];
      if (isGone(piece)) {
        removePiece(piece);
        piece.group = null;
        piece.object = null;
        piece.anim = null;
      }
    }
  }
  for (const piece of objectPieces) {
    if (isGone(piece)) {
      removePiece(piece);
      piece.group = null;
      piece.object = null;
      piece.anim = null;
    }
  }
  for (const anim of sheepAnims) {
    if (isGone(anim)) {
      anim.group = null;
      anim.mode = 'idle';
      anim.done = true;
      sheepAnims.delete(anim);
    }
  }
}

hooks.onChunkDispose = (group) => {
  if (!group?.userData) return;
  for (let i = activeEmitters.length - 1; i >= 0; i--) {
    if (activeEmitters[i].group === group) {
      activeEmitters[i].done = true;
      activeEmitters[i].group = null;
      activeEmitters.splice(i, 1);
    }
  }
  const key = chunkKey(group.userData.chunkX, group.userData.chunkZ);
  const list = wrecks.get(key);
  if (list) {
    for (const wreck of list.values()) {
      if (wreck.pieces) {
        for (const piece of wreck.pieces) {
          if (piece.group === group) {
            removePiece(piece);
            piece.group = null;
            piece.object = null;
            piece.anim = null;
          }
        }
      }
      if (wreck.sheepAnim && wreck.sheepAnim.group === group) {
        sheepAnims.delete(wreck.sheepAnim);
        wreck.sheepAnim.group = null;
        wreck.sheepAnim.mode = 'idle';
        wreck.sheepAnim.done = true;
      }
    }
  }
  for (const p of pools.values()) {
    for (let i = p.pieces.length - 1; i >= 0; i--) {
      const piece = p.pieces[i];
      if (piece.group === group) {
        removePiece(piece);
        piece.group = null;
        piece.object = null;
        piece.anim = null;
      }
    }
  }
  for (const piece of objectPieces) {
    if (piece.group === group) {
      removePiece(piece);
      piece.group = null;
      piece.object = null;
      piece.anim = null;
    }
  }
  for (const anim of sheepAnims) {
    if (anim.group === group) {
      anim.group = null;
      anim.mode = 'idle';
      anim.done = true;
      sheepAnims.delete(anim);
    }
  }
};

/** Knocks over what a hang glider flew into since the last frame, as the plane
 * does (the plane itself is parked and out of sight while gliding). at and
 * from: where its middle is and was; points: its wing and pilot; wing:
 * {right, halfSpan, drop}. Returns what it hit: 'mushroom', 'tree', 'house',
 * 'snowman' or 'light'. */
export function sweepGlider(from, at, points, wing, speed) {
  if (!state._enableObjects) return [];
  const hits = [];
  _move.copy(at).sub(from);
  glide = {points, wing, speed, hits};
  sweep(from, at, GLIDER_RADIUS, false, false);
  glide = null;
  return hits;
}

/** Per frame: knocks over what the player and friends ran into, and moves
 * what's falling. */
export function updateBreakables(delta) {
  if (state.isPaused || delta <= 0) return;
  frame++;
  syncChunks();
  const live = state._enableObjects && !state.isFreeCamera;
  settle = live ? settle + delta : 0;
  if (settle > SETTLE) {
    sweepVehicle('me', planeGroup.position, activePlaneType === 'buggy', true);
    forEachPeerVehicle((id, pos, buggy) => sweepVehicle(id, pos, buggy, false));
  } else {
    lastPos.clear();
  }
  animate(delta);
  uploadPools();
}

const _seenProps = new Set();
/** Calls fn(x, z, radius, base, top, tree) once for each prop standing within
 *  `reach` of (x, z), for skiing into (ski.js) or a clear view (watch.js). */
export function forEachPropNear(x, z, reach, fn) {
  const cell = (v) => Math.floor(v / CELL);
  const chunk = (v) => Math.round(v / CHUNK_SIZE);
  const spill = reach + CHUNK_SPILL;
  for (let cx = chunk(x - spill); cx <= chunk(x + spill); cx++) {
    for (let cz = chunk(z - spill); cz <= chunk(z + spill); cz++) {
      const group = chunks.get(`${cx},${cz}`);
      const index = group?.userData.breakables && chunkIndex(group);
      if (!index) continue;
      _seenProps.clear(); // (one that spans cells is in each)
      for (let gx = cell(x - reach); gx <= cell(x + reach); gx++) {
        for (let gz = cell(z - reach); gz <= cell(z + reach); gz++) {
          for (const i of index.cells.get(gx * 100003 + gz) ?? []) {
            if (index.broken.has(i) || _seenProps.has(i)) continue;
            _seenProps.add(i);
            const dx = index.cx[i] - x;
            const dz = index.cz[i] - z;
            const near = reach + index.radius[i];
            if (dx * dx + dz * dz > near * near) continue;
            const kind = propKind(group.userData, i);
            if (kind === BREAKABLE.CRITTER) continue;
            fn(
              index.cx[i],
              index.cz[i],
              index.radius[i],
              index.base[i],
              index.top[i],
              kind === BREAKABLE.TREE
            );
          }
        }
      }
    }
  }
}

/** For tests & visual verification: breaks the nearest unbroken prop matching
 * `typePattern` (string or RegExp) within `maxDist` of (x, z), returning its
 * location and first part type, or null if none found. */
export function breakPropNear(
  x,
  z,
  typePattern = null,
  {
    maxDist = 1800,
    dx = 0.8,
    dz = -0.6,
    kts = 110,
    buggy = false,
    dryRun = false,
  } = {}
) {
  const re =
    typeof typePattern === 'string'
      ? new RegExp(`^${typePattern}$`)
      : typePattern;
  if (re && re.test('sailboat')) {
    let bestBoat = null;
    let bestSq = maxDist * maxDist;
    const shape = sailboatShape();
    for (const group of watercraftChunks) {
      const ud = group.userData;
      const list = ud.sailboatPositions;
      if (!list) continue;
      const wp = ud.worldPosition || group.position;
      list.forEach((pos, idx) => {
        if (pos.sunk) return;
        const bx = pos.worldX ?? wp.x + pos.x;
        const bz = pos.worldZ ?? wp.z + pos.z;
        const dSq = (bx - x) * (bx - x) + (bz - z) * (bz - z);
        if (dSq < bestSq) {
          bestSq = dSq;
          bestBoat = {group, idx, x: bx, z: bz};
        }
      });
    }
    if (!bestBoat) return null;
    if (!dryRun) {
      const len = Math.hypot(dx, dz) || 1;
      sinkBoat(bestBoat.group, bestBoat.idx, dx / len, dz / len, true, buggy);
    }
    return {
      type: 'sailboat',
      x: bestBoat.x,
      z: bestBoat.z,
      base: WATER_LEVEL,
      top: WATER_LEVEL + shape.top,
    };
  }
  const groups = [...chunks.values(), ...standaloneProps];
  let best = null;
  let bestDistSq = maxDist * maxDist;
  for (const group of groups) {
    const index = chunkIndex(group);
    if (!index) continue;
    const n = propCount(group.userData);
    for (let i = 0; i < n; i++) {
      if (index.broken.has(i)) continue;
      const px = index.cx[i];
      const pz = index.cz[i];
      const dSq = (px - x) * (px - x) + (pz - z) * (pz - z);
      if (dSq >= bestDistSq) continue;
      const parts = propParts(group, i);
      if (!parts.length) continue;
      const ft = parts[0].type;
      const spec = propSpec(group.userData, i);
      const tag =
        spec?.tag ||
        (parts.some((p) => p.discYaw !== undefined) ? 'ferris_wheel' : ft);
      if (re && !re.test(ft) && !re.test(tag)) continue;
      bestDistSq = dSq;
      best = {
        group,
        index,
        i,
        type: tag,
        firstType: ft,
        kind: propKind(group.userData, i),
        x: px,
        z: pz,
        base: index.base[i],
        top: index.top[i],
      };
    }
  }
  if (!best) return null;
  if (!dryRun) {
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len;
    const uz = dz / len;
    if (best.kind === BREAKABLE.CRITTER) {
      if (LAND_CRITTER.test(best.firstType)) {
        const anim = createSheepAnim(best.group, best.index, best.i);
        puntSheep(anim, ux, uz, kts, true, true);
      } else {
        scatter(
          best.group,
          best.index,
          best.i,
          best.x - ux * 15,
          best.z - uz * 15,
          ux,
          uz
        );
      }
    } else {
      breakProp(best.group, best.index, best.i, ux, uz, kts, true, buggy);
    }
  }
  return {
    type: best.type,
    x: best.x,
    z: best.z,
    base: best.base,
    top: best.top,
  };
}

/** For tests: how many props are down, how many pieces are drawn, and how many
 * continuous emitters are active. */
export function breakablesStats() {
  let wrecked = 0;
  for (const list of wrecks.values()) wrecked += list.size;
  return {
    wrecked,
    pieces: countPieces(),
    moving: moving.size,
    emitters: activeEmitters.length,
  };
}
