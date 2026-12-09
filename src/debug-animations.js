// --- INTERACTIVE ANIMATION LAB (THREE.JS WORKBENCH) ---
// Renders birds, ocean wildlife (whales and dolphins), and animated world props
// through their exact production models and animation math, overlays diagnostic
// vectors, supports slow-motion and frame stepping, and exposes
// window.__ANIM_LAB__ for automated contact-sheet rendering (scripts/anim-sheet.js).

import '../storage-polyfill.js';
import '../logger.js';
import '../chill-flight-logic.js';
import '../state.js';
import '../constants.js';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {stepBirdState} from '../birds-logic.js';
import {
  BIRD_RIG_KEYS,
  BIRD_RIG_LIST,
  birdVertexColorMat,
  getBirdRigIndex,
  writeBirdMatrices,
} from '../bird-models.js';
import {
  DOLPHIN_SCALE,
  DOLPHIN_SPINE,
  POD_DURATION,
  WHALE_DURATION,
  WHALE_SCALE,
  evaluateWhalePose,
  stepDolphinPose,
} from '../wildlife-logic.js';
import {createDolphinModel} from '../terrain-geometry.js';
import {
  FERRIS_PERIOD_SEC,
  WINDSOCK_FILL_BASE,
  WINDSOCK_FILL_GALE,
  WINDSOCK_FILL_LIGHT,
  WINDSOCK_SWIVEL_Y,
  buildingMesh,
  ferrisWheelGroup,
  windsockMastGeo,
  windsockSockGeo,
} from '../building-models.js';
import {createTownPlazaGroup} from '../town-models.js';
import {buildWindmillGeos} from '../farm-models.js';
import {
  ACTOR_CATEGORIES,
  BIRD_CATALOG,
  BIRD_CATALOG_BY_KEY,
  DEFAULT_WATER_LEVEL,
  PROP_CATALOG,
  PROP_CATALOG_BY_KEY,
  SCENARIO_LABELS,
  TESTBED_TERRAINS,
  WILDLIFE_CATALOG,
  WILDLIFE_CATALOG_BY_KEY,
  createBirdAuditTracker,
  createBirdScenario,
  evaluateAircraftScript,
  recordBirdAuditFrame,
  summarizeBirdTracker,
} from './anim-audit-core.js';

const CAMERA_MODES = [
  {id: 'chase', label: 'Chase 3/4'},
  {id: 'side', label: 'Side'},
  {id: 'top', label: 'Top'},
  {id: 'front', label: 'Front'},
  {id: 'wingtip', label: 'Close-up'},
  {id: 'orbit', label: 'Free orbit'},
];

const MAX_TRAIL_POINTS = 260;
const FIXED_DT = 1 / 60;
const TAU = Math.PI * 2;
const RAD2DEG = 180 / Math.PI;
const DEG = Math.PI / 180;

// --- THREE.JS SCENE SETUP ---
const viewerEl = document.getElementById('viewer');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x6ea6d8);
scene.fog = new THREE.Fog(0x7fb4e2, 420, 1650);

const camera = new THREE.PerspectiveCamera(
  46,
  viewerEl.clientWidth / Math.max(1, viewerEl.clientHeight),
  0.5,
  3200
);
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(viewerEl.clientWidth, viewerEl.clientHeight);
viewerEl.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

const hemi = new THREE.HemisphereLight(0xdbeafe, 0x475569, 0.95);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff4d6, 1.45);
sun.position.set(220, 340, 160);
scene.add(sun);
const rim = new THREE.DirectionalLight(0x93c5fd, 0.45);
rim.position.set(-180, 110, -210);
scene.add(rim);

// --- PRODUCTION BIRD INSTANCED POOL ---
const birdGroup = new THREE.Group();
scene.add(birdGroup);

const RIG_CAP = 32;
function makeBucketMesh(geo) {
  const m = new THREE.InstancedMesh(geo, birdVertexColorMat, RIG_CAP);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false;
  m.count = 0;
  m.visible = false;
  return m;
}

const rigBuckets = BIRD_RIG_LIST.map((rig) => {
  const bodyMesh = makeBucketMesh(rig.bodyGeo);
  const wingRMesh = makeBucketMesh(rig.wingRGeo);
  const wingLMesh = makeBucketMesh(rig.wingLGeo);
  birdGroup.add(bodyMesh, wingRMesh, wingLMesh);
  return {count: 0, bodyMesh, wingRMesh, wingLMesh};
});

// --- WILDLIFE & PROP STAGE GROUPS ---
const wildlifeGroup = new THREE.Group();
scene.add(wildlifeGroup);
const propGroup = new THREE.Group();
scene.add(propGroup);

// Humpback whale geometry (identical to whales.js)
function buildWhaleMesh() {
  const parts = [];
  const body = new THREE.SphereGeometry(1, 10, 6);
  body.scale(4.5, 3.6, 15);
  parts.push(body);
  const stock = new THREE.CylinderGeometry(1.8, 0.7, 7, 6);
  stock.rotateX(Math.PI / 2);
  stock.translate(0, 0.3, -16);
  parts.push(stock);
  const fluke = new THREE.BoxGeometry(13, 0.5, 4);
  const pos = fluke.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    pos.setZ(i, pos.getZ(i) - Math.abs(x) * 0.35);
  }
  fluke.translate(0, 0.5, -20);
  parts.push(fluke);
  for (const side of [-1, 1]) {
    const flipper = new THREE.BoxGeometry(9, 0.4, 2.4);
    flipper.translate(side * 4.5, 0, 0);
    flipper.rotateZ(side * -0.45);
    flipper.rotateY(side * -0.4);
    flipper.translate(side * 3, -1.6, 6);
    parts.push(flipper);
  }
  const merged = new THREE.BufferGeometry();
  const positions = [];
  for (const g of parts) {
    const ng = g.index ? g.toNonIndexed() : g;
    positions.push(...ng.attributes.position.array);
  }
  merged.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  merged.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    color: 0x3a4a5e,
    flatShading: true,
    roughness: 0.72,
  });
  const m = new THREE.Mesh(merged, mat);
  m.rotation.order = 'YXZ';
  m.scale.setScalar(WHALE_SCALE);
  return m;
}

const whaleMesh = buildWhaleMesh();
whaleMesh.visible = false;
wildlifeGroup.add(whaleMesh);

const DOLPHIN_BODY_Y = 0.47;
const dolphinRig = Array.from({length: 5}, (_, i) => {
  const {group, bones} = createDolphinModel(i / 4);
  group.position.y = -DOLPHIN_BODY_Y;
  const holder = new THREE.Group();
  holder.add(group);
  holder.rotation.order = 'YXZ';
  holder.scale.setScalar(DOLPHIN_SCALE);
  holder.visible = false;
  wildlifeGroup.add(holder);
  return {
    holder,
    bones,
    along: 0,
    across: 0,
    nextLeap: 0,
    leap: -1,
    pitch: 0,
    beat: i,
  };
});

// Splash ring pulse marker for whales and dolphins
const splashRing = new THREE.Mesh(
  new THREE.RingGeometry(2.2, 4.5, 24),
  new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
  })
);
splashRing.rotation.x = -Math.PI / 2;
splashRing.visible = false;
wildlifeGroup.add(splashRing);
let splashRingT = 0;

// --- TERRAIN & WATER MESH ---
const terrainGroup = new THREE.Group();
scene.add(terrainGroup);

let terrainMesh = null;
let waterMesh = null;
let propPadMesh = null;

function buildTerrainVisual(terrain, isPropStage = false) {
  if (terrainMesh) {
    terrainGroup.remove(terrainMesh);
    terrainMesh.geometry.dispose();
    terrainMesh.material.dispose();
    terrainMesh = null;
  }
  if (waterMesh) {
    terrainGroup.remove(waterMesh);
    waterMesh.geometry.dispose();
    waterMesh.material.dispose();
    waterMesh = null;
  }
  if (propPadMesh) {
    terrainGroup.remove(propPadMesh);
    propPadMesh.geometry.dispose();
    propPadMesh.material.dispose();
    propPadMesh = null;
  }

  if (isPropStage) {
    const padGeo = new THREE.CircleGeometry(260, 48);
    padGeo.rotateX(-Math.PI / 2);
    const padMat = new THREE.MeshStandardMaterial({
      color: 0x4d7c43,
      roughness: 0.92,
    });
    propPadMesh = new THREE.Mesh(padGeo, padMat);
    propPadMesh.position.y = -0.05;
    terrainGroup.add(propPadMesh);
    return;
  }

  const size = 900;
  const segs = 90;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = terrain.getElev(x, z);
    pos.setY(i, y);

    if (terrain.id === 'canyon_cliff') {
      const slope = Math.abs(terrain.getElev(x + 4, z) - y) / 4;
      if (slope > 1.2 && Math.abs(z) < 16 && y > terrain.waterLevel + 4) {
        c.setHex(0xbae6fd);
      } else if (slope > 0.9 || y > 130) {
        c.setHex(0xc25b32);
      } else {
        c.setHex(0x8a874c);
      }
    } else if (terrain.id === 'alpine_ridge') {
      if (y > 235) c.setHex(0xf1f5f9);
      else if (y > 165) c.setHex(0x64748b);
      else c.setHex(0x4d7c43);
    } else if (terrain.id === 'shoreline') {
      if (y < terrain.waterLevel + 0.2) c.setHex(0x3b6e8c);
      else if (y < terrain.waterLevel + 7) c.setHex(0xe5cfa0);
      else c.setHex(0x5b8a47);
    } else if (terrain.id === 'marsh') {
      c.setHex(y < terrain.waterLevel ? 0x2d5b54 : 0x567d46);
    } else {
      c.setHex(0x1e4e6e);
    }
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.88,
  });
  terrainMesh = new THREE.Mesh(geo, mat);
  terrainGroup.add(terrainMesh);

  const waterGeo = new THREE.PlaneGeometry(size, size);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x2980b9,
    transparent: true,
    opacity: 0.62,
    roughness: 0.25,
    side: THREE.DoubleSide,
  });
  waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = terrain.waterLevel;
  terrainGroup.add(waterMesh);
}

// --- DIAGNOSTIC OVERLAYS ---
const overlayGroup = new THREE.Group();
scene.add(overlayGroup);

const velArrow = new THREE.ArrowHelper(
  new THREE.Vector3(0, 0, -1),
  new THREE.Vector3(),
  15,
  0x22c55e,
  3.5,
  2.0
);
const noseArrow = new THREE.ArrowHelper(
  new THREE.Vector3(0, 0, -1),
  new THREE.Vector3(),
  15,
  0x38bdf8,
  3.5,
  2.0
);
const upArrow = new THREE.ArrowHelper(
  new THREE.Vector3(0, 1, 0),
  new THREE.Vector3(),
  10,
  0x818cf8,
  2.5,
  1.6
);
overlayGroup.add(velArrow, noseArrow, upArrow);

const wingGroup = new THREE.Group();
overlayGroup.add(wingGroup);
const tipGeo = new THREE.SphereGeometry(0.9, 10, 8);
const tipMatOk = new THREE.MeshBasicMaterial({color: 0xfacc15});
const tipMatClip = new THREE.MeshBasicMaterial({color: 0xef4444});
const tipSphereR = new THREE.Mesh(tipGeo, tipMatOk);
const tipSphereL = new THREE.Mesh(tipGeo, tipMatOk);
wingGroup.add(tipSphereR, tipSphereL);

function makeLine(hex, maxVerts = 2) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array(maxVerts * 3), 3)
  );
  const mat = new THREE.LineBasicMaterial({color: hex});
  return new THREE.Line(geo, mat);
}

const spanLine = makeLine(0xfacc15, 2);
const probeCenterLine = makeLine(0x94a3b8, 2);
const probeRLine = makeLine(0xf59e0b, 2);
const probeLLine = makeLine(0xf59e0b, 2);
wingGroup.add(spanLine, probeCenterLine, probeRLine, probeLLine);

const trailGeo = new THREE.BufferGeometry();
const trailPosArr = new Float32Array(MAX_TRAIL_POINTS * 3);
const trailColArr = new Float32Array(MAX_TRAIL_POINTS * 3);
trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPosArr, 3));
trailGeo.setAttribute('color', new THREE.BufferAttribute(trailColArr, 3));
trailGeo.setDrawRange(0, 0);
const trailLine = new THREE.Line(
  trailGeo,
  new THREE.LineBasicMaterial({vertexColors: true})
);
trailLine.frustumCulled = false;
overlayGroup.add(trailLine);

const planeMarker = new THREE.Group();
const planeBody = new THREE.Mesh(
  new THREE.ConeGeometry(3.2, 14, 6),
  new THREE.MeshStandardMaterial({color: 0xf43f5e, flatShading: true})
);
planeBody.rotation.x = -Math.PI / 2;
const planeWing = new THREE.Mesh(
  new THREE.BoxGeometry(16, 0.5, 3.2),
  new THREE.MeshStandardMaterial({color: 0xfda4af, flatShading: true})
);
planeMarker.add(planeBody, planeWing);
planeMarker.visible = false;
scene.add(planeMarker);

// --- SIMULATION STATE ---
const appState = {
  category: 'birds',
  speciesKey: 'swallow',
  wildlifeKey: 'whale',
  propKey: 'windsock',
  scenarioId: 'cliff_wall',
  terrainId: 'canyon_cliff',
  windStrength: 1.0,
  cameraMode: 'chase',
  paused: false,
  speed: 1.0,
  overlays: {
    vel: true,
    axes: true,
    wings: true,
    trail: true,
    terrain: true,
  },
};

let activeScenario = null;
let trackers = [];
let poses = [];
let simElapsed = 0;
let simFrame = 0;
let trailCount = 0;
let lastTelemetry = null;
let historyRing = [];
const MAX_HISTORY = 360;

// Wildlife runtime state
let wildlifeRandSeed = 12345;
const wildlifeRand = () => {
  wildlifeRandSeed = (wildlifeRandSeed * 1664525 + 1013904223) >>> 0;
  return wildlifeRandSeed / 4294967296;
};
const dolphinPod = {startX: 0, startZ: -80, dirX: 0, dirZ: 1};
let prevWildlifePos = null;
let whaleFlukeRose = false;
let whaleSplashed = false;

// Animated prop runtime state
let activePropNode = null;
let activePropStep = null;
let propAdriftAt = null;
let propWindRunSec = 0;

const aircraft = {
  active: false,
  x: 0,
  y: 0,
  z: 0,
  fx: 1,
  fy: 0,
  fz: 0,
  speed: 0,
  isJet: false,
};

const env = {
  elapsed: 0,
  dayFactor: 1,
  rain: 0,
  windDirX: 0.8,
  windDirZ: 0.6,
  windStrength: 1.0,
  waterLevel: DEFAULT_WATER_LEVEL,
  getElev: () => DEFAULT_WATER_LEVEL - 10,
  aircraft,
  checkAircraft: false,
  floorProbeInterval: 0.12,
};

function clearBirds() {
  for (let r = 0; r < rigBuckets.length; r++) {
    const bk = rigBuckets[r];
    bk.count = 0;
    bk.bodyMesh.count = 0;
    bk.wingRMesh.count = 0;
    bk.wingLMesh.count = 0;
    bk.bodyMesh.visible = false;
    bk.wingRMesh.visible = false;
    bk.wingLMesh.visible = false;
  }
}

function clearWildlife() {
  whaleMesh.visible = false;
  for (const d of dolphinRig) d.holder.visible = false;
  splashRing.visible = false;
}

function clearProp() {
  if (activePropNode) {
    propGroup.remove(activePropNode);
    activePropNode = null;
    activePropStep = null;
  }
}

function buildPropActor(propKey) {
  clearProp();
  propAdriftAt = null;
  propWindRunSec = 0;

  if (propKey === 'windsock') {
    const g = new THREE.Group();
    g.add(buildingMesh(windsockMastGeo()));
    const swivel = new THREE.Group();
    swivel.position.y = WINDSOCK_SWIVEL_Y;
    const sock = buildingMesh(windsockSockGeo());
    swivel.add(sock);
    g.add(swivel);
    propGroup.add(g);
    activePropNode = g;
    activePropStep = (t, dt, wind) => {
      const strength = THREE.MathUtils.clamp((wind - 0.3) / 1.4, 0, 1);
      const gust = 0.65 * Math.sin(t * 0.63) + 0.35 * Math.sin(t * 1.71 + 1.3);
      const fill = THREE.MathUtils.clamp(
        0.44 + 0.5 * strength + 0.14 * gust,
        WINDSOCK_FILL_LIGHT,
        WINDSOCK_FILL_GALE
      );
      const inf = sock.morphTargetInfluences;
      if (fill < WINDSOCK_FILL_BASE) {
        inf[0] =
          (WINDSOCK_FILL_BASE - fill) /
          (WINDSOCK_FILL_BASE - WINDSOCK_FILL_LIGHT);
        inf[1] = 0;
      } else {
        inf[0] = 0;
        inf[1] =
          (fill - WINDSOCK_FILL_BASE) /
          (WINDSOCK_FILL_GALE - WINDSOCK_FILL_BASE);
      }
      const slack = 1.25 - 0.5 * fill;
      const swing =
        (7 * Math.sin(t * 0.9) + 3 * Math.sin(t * 2.3 + 0.7)) * slack +
        2.5 * Math.sin(t * 7.1) * (0.4 + 0.6 * strength);
      swivel.rotation.y = Math.atan2(0.8, 0.6) + swing * DEG;
      swivel.rotation.x = 1.5 * Math.sin(t * 3.3) * DEG * slack;
      return {
        state: fill > 0.75 ? 'taut' : fill < 0.45 ? 'droop' : 'gusting',
        pitchDeg: swivel.rotation.x * RAD2DEG,
        yawDeg: swivel.rotation.y * RAD2DEG,
        bankDeg: 0,
        metricA: `fill ${(fill * 100).toFixed(0)}%`,
        metricB: `swing ${swing.toFixed(1)} deg`,
      };
    };
  } else if (propKey === 'ferris_wheel') {
    const g = ferrisWheelGroup();
    propGroup.add(g);
    activePropNode = g;
    activePropStep = (t, dt, wind) => {
      const angle = ((t % FERRIS_PERIOD_SEC) / FERRIS_PERIOD_SEC) * TAU;
      g.userData.animateFerris(angle, wind, t);
      return {
        state: 'rotating',
        pitchDeg: 0,
        yawDeg: 0,
        bankDeg: (angle * RAD2DEG) % 360,
        metricA: `wheel ${((angle * RAD2DEG) % 360).toFixed(0)} deg`,
        metricB: `period ${FERRIS_PERIOD_SEC}s`,
      };
    };
  } else if (propKey === 'stone_windmill') {
    const {base, blades, hub} = buildWindmillGeos();
    const g = new THREE.Group();
    const tower = buildingMesh(base);
    tower.scale.setScalar(1.5);
    const bladeMesh = buildingMesh(blades);
    bladeMesh.scale.setScalar(1.5);
    bladeMesh.position.copy(hub);
    g.add(tower, bladeMesh);
    propGroup.add(g);
    activePropNode = g;
    activePropStep = (t, dt, wind) => {
      propWindRunSec += dt * (0.55 + wind * 0.65);
      bladeMesh.rotation.z = -(propWindRunSec * 0.9) % TAU;
      return {
        state: 'spinning',
        pitchDeg: 0,
        yawDeg: 0,
        bankDeg: (bladeMesh.rotation.z * RAD2DEG) % 360,
        metricA: `rpm ${(((0.55 + wind * 0.65) * 0.9 * 60) / TAU).toFixed(1)}`,
        metricB: `wind ${wind.toFixed(1)}x`,
      };
    };
  } else {
    const g = createTownPlazaGroup(propKey, {detail: true});
    if (g) {
      propGroup.add(g);
      activePropNode = g;
      activePropStep = (t, dt, wind) => {
        propWindRunSec = (propWindRunSec + dt * (0.65 + wind * 0.5)) % 86400;
        const adriftSec =
          propAdriftAt === null ? null : Math.max(0, t - propAdriftAt);
        const dayProgress = (((t * 0.04) % 1) + 1) % 1;
        g.userData.animatePlaza?.({
          timeSec: t,
          windTimeSec: propWindRunSec,
          windStrength: wind,
          windYaw: Math.atan2(0.8, 0.6),
          parentYaw: 0,
          dayProgress,
          adriftSec,
        });
        return {
          state: adriftSec !== null ? 'adrift' : 'active',
          pitchDeg: 0,
          yawDeg: 0,
          bankDeg: 0,
          metricA:
            propKey === 'oakridge'
              ? `tod ${(dayProgress * 24).toFixed(1)}h`
              : `wind ${wind.toFixed(1)}x`,
          metricB:
            adriftSec !== null ? `adrift +${adriftSec.toFixed(1)}s` : 'nominal',
        };
      };
    }
  }
}

function setLineSegment(line, ax, ay, az, bx, by, bz) {
  const arr = line.geometry.attributes.position.array;
  arr[0] = ax;
  arr[1] = ay;
  arr[2] = az;
  arr[3] = bx;
  arr[4] = by;
  arr[5] = bz;
  line.geometry.attributes.position.needsUpdate = true;
}

function pushTrailSample(x, y, z, flags) {
  let r = 0.22;
  let g = 0.74;
  let b = 0.97;
  if (
    flags.includes('GROUND_CLIP') ||
    flags.includes('CLIFF_WINGTIP_CLIP') ||
    flags.includes('VERTICAL_SPIKE')
  ) {
    r = 0.97;
    g = 0.35;
    b = 0.35;
  } else if (
    flags.includes('PITCH_MISMATCH') ||
    flags.includes('YAW_CRABBING') ||
    flags.includes('ATTITUDE_SNAP')
  ) {
    r = 0.98;
    g = 0.75;
    b = 0.14;
  }

  if (trailCount < MAX_TRAIL_POINTS) {
    const o = trailCount * 3;
    trailPosArr[o] = x;
    trailPosArr[o + 1] = y;
    trailPosArr[o + 2] = z;
    trailColArr[o] = r;
    trailColArr[o + 1] = g;
    trailColArr[o + 2] = b;
    trailCount++;
  } else {
    trailPosArr.copyWithin(0, 3);
    trailColArr.copyWithin(0, 3);
    const o = (MAX_TRAIL_POINTS - 1) * 3;
    trailPosArr[o] = x;
    trailPosArr[o + 1] = y;
    trailPosArr[o + 2] = z;
    trailColArr[o] = r;
    trailColArr[o + 1] = g;
    trailColArr[o + 2] = b;
  }
  trailGeo.setDrawRange(0, trailCount);
  trailGeo.attributes.position.needsUpdate = true;
  trailGeo.attributes.color.needsUpdate = true;
}

const _vTmp = new THREE.Vector3();
const _origin = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _prevOrbitAnchor = new THREE.Vector3();
let _hasOrbitAnchor = false;

function renderFrame() {
  renderer.render(scene, camera);
}

function updateOverlays() {
  if (!lastTelemetry) return;
  const tel = lastTelemetry;
  const isBird = appState.category === 'birds';
  const isWildlife = appState.category === 'wildlife';

  if (!isBird && !isWildlife) {
    velArrow.visible = false;
    noseArrow.visible = false;
    upArrow.visible = false;
    wingGroup.visible = false;
    trailLine.visible = false;
    terrainGroup.visible = appState.overlays.terrain;
    return;
  }

  const camDist = isBird
    ? (BIRD_CATALOG_BY_KEY[appState.speciesKey] || BIRD_CATALOG[0]).camDist
    : (WILDLIFE_CATALOG_BY_KEY[appState.wildlifeKey] || WILDLIFE_CATALOG[0])
        .camDist;
  const arrowLen = Math.max(8, camDist * 0.28);

  _origin.set(tel.x, tel.y, tel.z);

  velArrow.visible = appState.overlays.vel && tel.spd > 1;
  if (velArrow.visible) {
    velArrow.position.copy(_origin);
    _vTmp.set(tel.vx, tel.vy, tel.vz).normalize();
    velArrow.setDirection(_vTmp);
    velArrow.setLength(
      Math.max(7, Math.min(arrowLen * 1.4, tel.spd * 0.35)),
      3.2,
      1.8
    );
  }

  noseArrow.visible = appState.overlays.axes && Boolean(tel.kin);
  upArrow.visible = appState.overlays.axes && Boolean(tel.kin);
  if (appState.overlays.axes && tel.kin) {
    noseArrow.position.copy(_origin);
    _vTmp
      .set(tel.kin.forward.x, tel.kin.forward.y, tel.kin.forward.z)
      .normalize();
    noseArrow.setDirection(_vTmp);
    noseArrow.setLength(arrowLen, 3.2, 1.8);

    upArrow.position.copy(_origin);
    _vTmp.set(tel.kin.up.x, tel.kin.up.y, tel.kin.up.z).normalize();
    upArrow.setDirection(_vTmp);
    upArrow.setLength(arrowLen * 0.65, 2.4, 1.4);
  }

  wingGroup.visible = isBird && appState.overlays.wings && Boolean(tel.kin);
  if (wingGroup.visible) {
    const clip = tel.minWingtipClear < -0.5;
    const tipScale = Math.max(0.32, Math.min(1.4, camDist * 0.015));
    tipSphereR.scale.setScalar(tipScale);
    tipSphereL.scale.setScalar(tipScale);
    tipSphereR.material = clip ? tipMatClip : tipMatOk;
    tipSphereL.material = clip ? tipMatClip : tipMatOk;
    tipSphereR.position.set(tel.kin.wingR.x, tel.kin.wingR.y, tel.kin.wingR.z);
    tipSphereL.position.set(tel.kin.wingL.x, tel.kin.wingL.y, tel.kin.wingL.z);
    spanLine.material.color.setHex(clip ? 0xef4444 : 0xfacc15);
    setLineSegment(
      spanLine,
      tel.kin.wingL.x,
      tel.kin.wingL.y,
      tel.kin.wingL.z,
      tel.kin.wingR.x,
      tel.kin.wingR.y,
      tel.kin.wingR.z
    );

    const gC = Math.max(env.waterLevel, env.getElev(tel.x, tel.z));
    const gR = Math.max(
      env.waterLevel,
      env.getElev(tel.kin.wingR.x, tel.kin.wingR.z)
    );
    const gL = Math.max(
      env.waterLevel,
      env.getElev(tel.kin.wingL.x, tel.kin.wingL.z)
    );
    setLineSegment(probeCenterLine, tel.x, tel.y, tel.z, tel.x, gC, tel.z);
    setLineSegment(
      probeRLine,
      tel.kin.wingR.x,
      tel.kin.wingR.y,
      tel.kin.wingR.z,
      tel.kin.wingR.x,
      gR,
      tel.kin.wingR.z
    );
    setLineSegment(
      probeLLine,
      tel.kin.wingL.x,
      tel.kin.wingL.y,
      tel.kin.wingL.z,
      tel.kin.wingL.x,
      gL,
      tel.kin.wingL.z
    );
  }

  trailLine.visible = appState.overlays.trail;
  terrainGroup.visible = appState.overlays.terrain;
}

function updateCamera(snap = false) {
  if (!lastTelemetry) return;
  const tel = lastTelemetry;

  let dist;
  let targetY = tel.y;
  if (appState.category === 'birds') {
    const entry = BIRD_CATALOG_BY_KEY[appState.speciesKey] || BIRD_CATALOG[0];
    dist =
      appState.scenarioId === 'goose_skein'
        ? entry.camDist * 2.1
        : entry.camDist;
  } else if (appState.category === 'wildlife') {
    const entry =
      WILDLIFE_CATALOG_BY_KEY[appState.wildlifeKey] || WILDLIFE_CATALOG[0];
    dist = entry.camDist;
    targetY = Math.max(DEFAULT_WATER_LEVEL - 4, tel.y);
  } else {
    const entry = PROP_CATALOG_BY_KEY[appState.propKey] || PROP_CATALOG[0];
    dist = entry.camDist;
    targetY = entry.targetY;
  }

  _camTarget.set(tel.x, targetY, tel.z);

  if (appState.cameraMode === 'orbit') {
    if (snap || !_hasOrbitAnchor) {
      controls.target.copy(_camTarget);
      camera.position.set(
        tel.x + dist * 0.72,
        targetY + dist * 0.36,
        tel.z + dist * 0.72
      );
      _prevOrbitAnchor.copy(_camTarget);
      _hasOrbitAnchor = true;
    } else {
      const dx = _camTarget.x - _prevOrbitAnchor.x;
      const dy = _camTarget.y - _prevOrbitAnchor.y;
      const dz = _camTarget.z - _prevOrbitAnchor.z;
      camera.position.x += dx;
      camera.position.y += dy;
      camera.position.z += dz;
      controls.target.add({x: dx, y: dy, z: dz});
      _prevOrbitAnchor.copy(_camTarget);
    }
    controls.update();
    return;
  }

  _hasOrbitAnchor = false;
  // Birds face -Z at yaw=0; whales/dolphins face +Z at yaw=0; props sit at yaw=0.
  const yaw = (tel.yawDeg * Math.PI) / 180;
  const sign = appState.category === 'wildlife' ? -1 : 1;
  const fx = -Math.sin(yaw) * sign;
  const fz = -Math.cos(yaw) * sign;
  const rx = Math.cos(yaw) * sign;
  const rz = -Math.sin(yaw) * sign;

  if (appState.cameraMode === 'chase') {
    _camDesired.set(
      tel.x - fx * dist * 0.85 + rx * dist * 0.45,
      targetY + dist * 0.32,
      tel.z - fz * dist * 0.85 + rz * dist * 0.45
    );
  } else if (appState.cameraMode === 'side') {
    _camDesired.set(
      tel.x + rx * dist * 1.05,
      targetY + dist * 0.16,
      tel.z + rz * dist * 1.05
    );
  } else if (appState.cameraMode === 'top') {
    _camDesired.set(
      tel.x - fx * dist * 0.18,
      targetY + dist * 1.25,
      tel.z - fz * dist * 0.18
    );
  } else if (appState.cameraMode === 'front') {
    _camDesired.set(
      tel.x + fx * dist * 0.95 + rx * dist * 0.25,
      targetY + dist * 0.22,
      tel.z + fz * dist * 0.95 + rz * dist * 0.25
    );
  } else if (appState.cameraMode === 'wingtip') {
    _camDesired.set(
      tel.x + rx * dist * 0.62 - fx * dist * 0.35,
      targetY + dist * 0.14,
      tel.z + rz * dist * 0.62 - fz * dist * 0.35
    );
  }

  if (snap) {
    camera.position.copy(_camDesired);
    controls.target.copy(_camTarget);
  } else {
    camera.position.lerp(_camDesired, 0.18);
    controls.target.lerp(_camTarget, 0.28);
  }
  camera.lookAt(controls.target);
}

// --- HUD UPDATES ---
const elSpecies = document.getElementById('tel-species');
const elState = document.getElementById('tel-state');
const elSpeed = document.getElementById('tel-speed');
const elVy = document.getElementById('tel-vy');
const elAtt = document.getElementById('tel-att');
const elPslip = document.getElementById('tel-pslip');
const elYslip = document.getElementById('tel-yslip');
const elAgl = document.getElementById('tel-agl');
const elTip = document.getElementById('tel-tip');
const elWing = document.getElementById('tel-wing');
const elRig = document.getElementById('tel-rig');
const elChips = document.getElementById('anomaly-chips');
const elClock = document.getElementById('clock-readout');

function clsSeverity(val, warnAt, errAt, invert = false) {
  if (invert) {
    if (val < errAt) return 'tel-v err';
    if (val < warnAt) return 'tel-v warn';
    return 'tel-v ok';
  }
  if (val > errAt) return 'tel-v err';
  if (val > warnAt) return 'tel-v warn';
  return 'tel-v ok';
}

function updateTelemetryHUD() {
  if (!lastTelemetry) return;
  const tel = lastTelemetry;

  if (appState.category === 'birds') {
    const entry = BIRD_CATALOG_BY_KEY[appState.speciesKey] || BIRD_CATALOG[0];
    elSpecies.textContent = entry.label;
    elState.textContent = tel.state;
    elSpeed.textContent = `${tel.spd.toFixed(1)} u/s`;
    elVy.textContent = `${tel.vy >= 0 ? '+' : ''}${tel.vy.toFixed(1)} u/s`;
    elVy.className = clsSeverity(
      Math.abs(tel.vy),
      entry.maxClimbRate,
      entry.maxClimbRate * 1.5
    );
    elAtt.textContent = `${tel.pitchDeg.toFixed(0)} / ${tel.bankDeg.toFixed(0)} deg`;
    elPslip.textContent = `${tel.pitchSlipDeg.toFixed(1)} deg`;
    elPslip.className = clsSeverity(tel.pitchSlipDeg, 25, 42);
    elYslip.textContent = `${tel.yawSlipDeg.toFixed(1)} deg`;
    elYslip.className = clsSeverity(tel.yawSlipDeg, 28, 50);
    elAgl.textContent = `${tel.agl.toFixed(1)} u`;
    elAgl.className = clsSeverity(tel.agl, 3, 0.25, true);
    elTip.textContent = `${tel.minWingtipClear.toFixed(1)} u`;
    elTip.className = clsSeverity(tel.minWingtipClear, 2, -0.5, true);
    elWing.textContent = `${tel.flapDeg.toFixed(0)} deg / ${tel.wingFold.toFixed(2)}`;
    elRig.textContent = tel.rigKey || entry.key;
  } else if (appState.category === 'wildlife') {
    const entry =
      WILDLIFE_CATALOG_BY_KEY[appState.wildlifeKey] || WILDLIFE_CATALOG[0];
    elSpecies.textContent = entry.label;
    elState.textContent = tel.state;
    elSpeed.textContent = `${tel.spd.toFixed(1)} u/s`;
    elVy.textContent = `${tel.vy >= 0 ? '+' : ''}${tel.vy.toFixed(1)} u/s`;
    elVy.className = 'tel-v ok';
    elAtt.textContent = `${tel.pitchDeg.toFixed(0)} / ${tel.bankDeg.toFixed(0)} deg`;
    elPslip.textContent = `${tel.pitchSlipDeg.toFixed(1)} deg`;
    elPslip.className = clsSeverity(tel.pitchSlipDeg, 35, 55);
    elYslip.textContent = `${tel.yawSlipDeg.toFixed(1)} deg`;
    elYslip.className = clsSeverity(tel.yawSlipDeg, 25, 45);
    elAgl.textContent = `${tel.agl >= 0 ? '+' : ''}${tel.agl.toFixed(1)} u`;
    elAgl.className = 'tel-v ok';
    elTip.textContent = `${tel.minWingtipClear >= 0 ? '+' : ''}${tel.minWingtipClear.toFixed(1)} u`;
    elTip.className = 'tel-v ok';
    elWing.textContent = tel.extra || 'ok';
    elRig.textContent = entry.key;
  } else {
    const entry = PROP_CATALOG_BY_KEY[appState.propKey] || PROP_CATALOG[0];
    elSpecies.textContent = entry.label;
    elState.textContent = tel.state;
    elSpeed.textContent = tel.metricA || 'active';
    elVy.textContent = tel.metricB || 'nominal';
    elVy.className = 'tel-v ok';
    elAtt.textContent = `${tel.pitchDeg.toFixed(0)} / ${tel.bankDeg.toFixed(0)} deg`;
    elPslip.textContent = 'n/a';
    elPslip.className = 'tel-v ok';
    elYslip.textContent = 'n/a';
    elYslip.className = 'tel-v ok';
    elAgl.textContent = 'grounded';
    elAgl.className = 'tel-v ok';
    elTip.textContent = 'n/a';
    elTip.className = 'tel-v ok';
    elWing.textContent = `wind ${appState.windStrength.toFixed(1)}x`;
    elRig.textContent = entry.key;
  }

  elChips.innerHTML = '';
  const flags = tel.flags || [];
  if (flags.length === 0) {
    const ok = document.createElement('span');
    ok.className = 'flag-chip ok';
    ok.textContent = 'Clean frame';
    elChips.appendChild(ok);
  } else {
    for (const f of flags) {
      const chip = document.createElement('span');
      chip.className = 'flag-chip';
      chip.textContent = f;
      elChips.appendChild(chip);
    }
  }

  elClock.textContent = `t=${simElapsed.toFixed(2)}s (f ${simFrame})`;
}

// --- SIMULATION STEPPERS ---
function stepWildlifeSimulation(dt) {
  const cycleDur =
    appState.wildlifeKey === 'whale' ? WHALE_DURATION : POD_DURATION;
  const localT = simElapsed % cycleDur;
  if (localT < dt * 1.5 && simFrame > 2) {
    // Cleanly reset loop markers
    prevWildlifePos = null;
    whaleFlukeRose = false;
    whaleSplashed = false;
    trailCount = 0;
    trailGeo.setDrawRange(0, 0);
    if (appState.wildlifeKey === 'dolphin_pod') {
      wildlifeRandSeed = 12345;
      dolphinRig.forEach((d, i) => {
        d.along = (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 7;
        d.across = (i % 2 ? 1 : -1) * 6;
        d.nextLeap = 1.5 + i * 0.45;
        d.leap = -1;
        d.pitch = 0;
        d._prevY = undefined;
      });
    }
  }

  if (splashRingT > 0) {
    splashRingT = Math.max(0, splashRingT - dt);
    const u = 1 - splashRingT / 0.7;
    splashRing.scale.setScalar(0.6 + u * 2.2);
    splashRing.material.opacity = (1 - u) * 0.85;
    splashRing.visible = splashRingT > 0;
  }

  if (appState.wildlifeKey === 'whale') {
    const p = {};
    evaluateWhalePose(localT, 0, -40, 0, 1, DEFAULT_WATER_LEVEL, p);
    whaleMesh.visible = true;
    whaleMesh.position.set(p.x, p.y, p.z);
    whaleMesh.rotation.set(p.pitch, p.yaw, 0);

    if (localT > 6.0 && p.flukeY > DEFAULT_WATER_LEVEL + 1.5) {
      whaleFlukeRose = true;
    }
    if (
      !whaleSplashed &&
      whaleFlukeRose &&
      p.flukeY <= DEFAULT_WATER_LEVEL + 0.5
    ) {
      whaleSplashed = true;
      splashRing.position.set(p.flukeX, DEFAULT_WATER_LEVEL + 0.15, p.flukeZ);
      splashRingT = 0.7;
    }

    const vx = prevWildlifePos ? (p.x - prevWildlifePos.x) / dt : 0;
    const vy = prevWildlifePos ? (p.y - prevWildlifePos.y) / dt : 0;
    const vz = prevWildlifePos ? (p.z - prevWildlifePos.z) / dt : 7;
    const hSpd = Math.hypot(vx, vz);
    const spd = Math.hypot(hSpd, vy);
    // Whale head faces +Z; Rx(pitch) pitches nose DOWN when pitch > 0
    const fwd = {
      x: Math.sin(p.yaw) * Math.cos(p.pitch),
      y: -Math.sin(p.pitch),
      z: Math.cos(p.yaw) * Math.cos(p.pitch),
    };
    const up = {
      x: Math.sin(p.yaw) * Math.sin(p.pitch),
      y: Math.cos(p.pitch),
      z: Math.cos(p.yaw) * Math.sin(p.pitch),
    };
    const phaseLabel =
      localT < 2.2
        ? 'surfacing'
        : localT < 5.0
          ? 'surface roll'
          : localT < 8.4
            ? 'fluke arch'
            : 'deep dive';
    const pitchSlipDeg =
      spd > 2
        ? Math.abs(Math.atan2(vy, Math.max(0.5, hSpd)) - -p.pitch) * RAD2DEG
        : 0;
    prevWildlifePos = {x: p.x, y: p.y, z: p.z};
    pushTrailSample(p.x, p.y, p.z, []);
    lastTelemetry = {
      t: localT,
      state: phaseLabel,
      x: p.x,
      y: p.y,
      z: p.z,
      vx,
      vy,
      vz,
      spd,
      pitchDeg: -p.pitch * RAD2DEG,
      yawDeg: p.yaw * RAD2DEG,
      bankDeg: 0,
      pitchSlipDeg,
      yawSlipDeg: 0,
      agl: p.y - DEFAULT_WATER_LEVEL,
      minWingtipClear: p.flukeY - DEFAULT_WATER_LEVEL,
      extra: `fluke ${(p.flukeY - DEFAULT_WATER_LEVEL).toFixed(1)} u`,
      kin: {forward: fwd, up},
      flags: [],
    };
  } else {
    const p = {};
    let lead = null;
    for (let i = 0; i < dolphinRig.length; i++) {
      const d = dolphinRig[i];
      d.holder.visible = true;
      stepDolphinPose(
        d,
        i,
        dolphinPod,
        localT,
        dt,
        DEFAULT_WATER_LEVEL,
        wildlifeRand,
        p
      );
      d.holder.position.set(p.x, p.y, p.z);
      d.holder.rotation.set(p.pitch, p.yaw, p.roll);
      for (let k = 0; k < DOLPHIN_SPINE.length; k++) {
        const [name, amp] = DOLPHIN_SPINE[k];
        const b = d.bones[name];
        if (b) b.rotation.x = Math.sin(p.beat - k * 0.6) * amp;
      }
      if (p.splashScale > 0) {
        splashRing.position.set(p.x, DEFAULT_WATER_LEVEL + 0.15, p.z);
        splashRingT = 0.65;
      }
      if (i === 0) lead = {...p};
    }

    if (lead) {
      const vx = prevWildlifePos ? (lead.x - prevWildlifePos.x) / dt : 0;
      const vy = prevWildlifePos ? (lead.y - prevWildlifePos.y) / dt : 0;
      const vz = prevWildlifePos ? (lead.z - prevWildlifePos.z) / dt : 16;
      const hSpd = Math.hypot(vx, vz);
      const spd = Math.hypot(hSpd, vy);
      const fwd = {
        x: Math.sin(lead.yaw) * Math.cos(lead.pitch),
        y: -Math.sin(lead.pitch),
        z: Math.cos(lead.yaw) * Math.cos(lead.pitch),
      };
      const up = {
        x: Math.sin(lead.yaw) * Math.sin(lead.pitch),
        y: Math.cos(lead.pitch),
        z: Math.cos(lead.yaw) * Math.sin(lead.pitch),
      };
      const pathPitch = Math.atan2(vy, Math.max(0.5, hSpd));
      const pitchSlipDeg =
        spd > 3 ? Math.abs(pathPitch - -lead.pitch) * RAD2DEG : 0;
      const pathYaw = Math.atan2(vx, vz);
      const yawSlipDeg =
        hSpd > 3
          ? Math.abs(
              Math.atan2(
                Math.sin(pathYaw - lead.yaw),
                Math.cos(pathYaw - lead.yaw)
              )
            ) * RAD2DEG
          : 0;
      prevWildlifePos = {x: lead.x, y: lead.y, z: lead.z};
      pushTrailSample(lead.x, lead.y, lead.z, []);
      lastTelemetry = {
        t: localT,
        state: lead.leaping ? 'leaping' : 'swimming',
        x: lead.x,
        y: lead.y,
        z: lead.z,
        vx,
        vy,
        vz,
        spd,
        pitchDeg: -lead.pitch * RAD2DEG,
        yawDeg: lead.yaw * RAD2DEG,
        bankDeg: lead.roll * RAD2DEG,
        pitchSlipDeg,
        yawSlipDeg,
        agl: lead.y - DEFAULT_WATER_LEVEL,
        minWingtipClear: lead.y - DEFAULT_WATER_LEVEL,
        extra: `pod 5 | beat ${(lead.beat % TAU).toFixed(1)}`,
        kin: {forward: fwd, up},
        flags: [],
      };
    }
  }
}

function stepPropSimulation(dt) {
  if (!activePropStep) return;
  const info = activePropStep(simElapsed, dt, appState.windStrength);
  const entry = PROP_CATALOG_BY_KEY[appState.propKey] || PROP_CATALOG[0];
  lastTelemetry = {
    t: simElapsed,
    state: info.state || 'active',
    x: 0,
    y: entry.targetY,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    spd: 0,
    pitchDeg: info.pitchDeg || 0,
    yawDeg: info.yawDeg || 0,
    bankDeg: info.bankDeg || 0,
    pitchSlipDeg: 0,
    yawSlipDeg: 0,
    agl: 0,
    minWingtipClear: 0,
    metricA: info.metricA,
    metricB: info.metricB,
    flags: [],
  };
}

function stepSimulation(dt) {
  simElapsed += dt;
  simFrame++;

  if (appState.category === 'wildlife') {
    stepWildlifeSimulation(dt);
    updateOverlays();
    updateTelemetryHUD();
    return;
  }
  if (appState.category === 'props') {
    stepPropSimulation(dt);
    updateOverlays();
    updateTelemetryHUD();
    return;
  }

  if (!activeScenario) return;
  env.elapsed = simElapsed;
  env.windStrength = appState.windStrength;

  if (historyRing.length >= MAX_HISTORY) historyRing.shift();
  historyRing.push({
    simElapsed,
    simFrame,
    birds: activeScenario.birds.map((b) => ({...b})),
  });

  if (activeScenario.aircraftScript) {
    env.checkAircraft = evaluateAircraftScript(
      activeScenario.aircraftScript,
      simElapsed,
      activeScenario.birds[0],
      aircraft
    );
  } else {
    env.checkAircraft = false;
    aircraft.active = false;
  }

  for (let r = 0; r < rigBuckets.length; r++) rigBuckets[r].count = 0;

  for (let i = 0; i < activeScenario.birds.length; i++) {
    const b = activeScenario.birds[i];
    const pose = poses[i];
    stepBirdState(b, b.x, b.y, b.z, env, dt, pose);
    b.x = pose.x;
    b.y = pose.y;
    b.z = pose.z;

    const tel = recordBirdAuditFrame(
      trackers[i],
      b,
      pose,
      dt,
      simElapsed,
      env.getElev,
      env.waterLevel,
      4
    );

    const fold = pose.wingFold || 0;
    const rigIdx = getBirdRigIndex(b.type, b.variant, fold);
    const bucket = rigBuckets[rigIdx];
    const effScale = b.homeRoost
      ? (b.scale || 2.0) * (1 + 0.38 * (1 - fold))
      : b.scale || 3.5;

    if (bucket.count < RIG_CAP) {
      writeBirdMatrices(
        bucket.bodyMesh.instanceMatrix.array,
        bucket.wingRMesh.instanceMatrix.array,
        bucket.wingLMesh.instanceMatrix.array,
        bucket.count,
        pose.x,
        pose.y,
        pose.z,
        pose.pitch,
        pose.yaw,
        pose.bank,
        pose.flap,
        effScale,
        fold
      );
      bucket.count++;
    }

    if (i === 0 && tel) {
      lastTelemetry = tel;
      lastTelemetry.rigKey = BIRD_RIG_KEYS[rigIdx] || b.type;
      pushTrailSample(pose.x, pose.y, pose.z, tel.flags);
    }
  }

  for (let r = 0; r < rigBuckets.length; r++) {
    const bk = rigBuckets[r];
    bk.bodyMesh.count = bk.count;
    bk.wingRMesh.count = bk.count;
    bk.wingLMesh.count = bk.count;
    const vis = bk.count > 0;
    bk.bodyMesh.visible = vis;
    bk.wingRMesh.visible = vis;
    bk.wingLMesh.visible = vis;
    if (vis) {
      bk.bodyMesh.instanceMatrix.needsUpdate = true;
      bk.wingRMesh.instanceMatrix.needsUpdate = true;
      bk.wingLMesh.instanceMatrix.needsUpdate = true;
    }
  }

  planeMarker.visible = aircraft.active;
  if (aircraft.active) {
    planeMarker.position.set(aircraft.x, aircraft.y, aircraft.z);
    planeMarker.lookAt(
      aircraft.x + aircraft.fx * 10,
      aircraft.y + aircraft.fy * 10,
      aircraft.z + aircraft.fz * 10
    );
  }

  updateOverlays();
  updateTelemetryHUD();
}

function stepBackOneFrame() {
  if (appState.category !== 'birds') return;
  if (historyRing.length < 2 || !activeScenario) return;
  historyRing.pop();
  const snap = historyRing.pop();
  if (!snap) return;
  activeScenario.birds.forEach((b, idx) => {
    Object.assign(b, snap.birds[idx]);
  });
  simElapsed = Math.max(0, snap.simElapsed - FIXED_DT);
  simFrame = Math.max(0, snap.simFrame - 1);
  stepSimulation(FIXED_DT);
  updateCamera(false);
  renderFrame();
}

// --- SIDEBAR & TRANSPORT ---
const catTabsEl = document.getElementById('category-tabs');
const actorTitleEl = document.getElementById('actor-section-title');
const speciesListEl = document.getElementById('species-list');
const fieldScenarioEl = document.getElementById('field-scenario');
const fieldTerrainEl = document.getElementById('field-terrain');
const scenarioSelect = document.getElementById('scenario-select');
const terrainSelect = document.getElementById('terrain-select');
const windSlider = document.getElementById('wind-slider');
const windValEl = document.getElementById('wind-val');
const camButtonsEl = document.getElementById('camera-buttons');
const btnAction = document.getElementById('btn-aircraft');
const btnPlay = document.getElementById('btn-play');

function rebuildActorButtons() {
  speciesListEl.innerHTML = '';
  const list =
    appState.category === 'birds'
      ? BIRD_CATALOG
      : appState.category === 'wildlife'
        ? WILDLIFE_CATALOG
        : PROP_CATALOG;
  actorTitleEl.textContent =
    appState.category === 'birds'
      ? 'Bird species'
      : appState.category === 'wildlife'
        ? 'Ocean wildlife'
        : 'Animated world props';

  for (const entry of list) {
    const btn = document.createElement('button');
    btn.className = 'chip-btn';
    btn.dataset.key = entry.key;
    btn.textContent = entry.label;
    btn.addEventListener('click', () => {
      if (appState.category === 'birds') loadScenario({speciesKey: entry.key});
      else if (appState.category === 'wildlife')
        loadScenario({wildlifeKey: entry.key});
      else loadScenario({propKey: entry.key});
    });
    speciesListEl.appendChild(btn);
  }
}

function syncSidebarUI() {
  for (const btn of catTabsEl.querySelectorAll('.tab-btn')) {
    btn.classList.toggle('active', btn.dataset.cat === appState.category);
  }
  const activeKey =
    appState.category === 'birds'
      ? appState.speciesKey
      : appState.category === 'wildlife'
        ? appState.wildlifeKey
        : appState.propKey;
  for (const btn of speciesListEl.querySelectorAll('.chip-btn')) {
    btn.classList.toggle('active', btn.dataset.key === activeKey);
  }

  const isBirds = appState.category === 'birds';
  fieldScenarioEl.style.display = isBirds ? '' : 'none';
  fieldTerrainEl.style.display = isBirds ? '' : 'none';

  if (isBirds) {
    const entry =
      BIRD_CATALOG_BY_KEY[appState.speciesKey] || BIRD_CATALOG_BY_KEY.swallow;
    scenarioSelect.innerHTML = '';
    for (const sId of entry.scenarios) {
      const opt = document.createElement('option');
      opt.value = sId;
      opt.textContent = SCENARIO_LABELS[sId] || sId;
      scenarioSelect.appendChild(opt);
    }
    scenarioSelect.value = appState.scenarioId;
    terrainSelect.value = appState.terrainId;
    btnAction.textContent = 'Aircraft pass';
  } else if (appState.category === 'wildlife') {
    btnAction.textContent =
      appState.wildlifeKey === 'dolphin_pod' ? 'Trigger leap' : 'Jump to arch';
  } else {
    btnAction.textContent =
      appState.propKey === 'westgate' ? 'Cut airship loose' : 'Gust wind';
  }

  windSlider.value = String(appState.windStrength);
  windValEl.textContent = `${appState.windStrength.toFixed(1)}x`;
  for (const btn of camButtonsEl.querySelectorAll('.chip-btn')) {
    btn.classList.toggle('active', btn.dataset.cam === appState.cameraMode);
  }
  btnPlay.textContent = appState.paused ? 'Play' : 'Pause';
  document.getElementById('ov-vel').checked = appState.overlays.vel;
  document.getElementById('ov-axes').checked = appState.overlays.axes;
  document.getElementById('ov-wings').checked = appState.overlays.wings;
  document.getElementById('ov-trail').checked = appState.overlays.trail;
  document.getElementById('ov-terrain').checked = appState.overlays.terrain;
}

function loadScenario(opts = {}) {
  if (opts.category && opts.category !== appState.category) {
    appState.category = opts.category;
    rebuildActorButtons();
  }
  if (opts.speciesKey) appState.speciesKey = opts.speciesKey;
  if (opts.wildlifeKey) appState.wildlifeKey = opts.wildlifeKey;
  if (opts.propKey) appState.propKey = opts.propKey;

  clearBirds();
  clearWildlife();
  clearProp();
  planeMarker.visible = false;

  simElapsed = 0;
  simFrame = 0;
  trailCount = 0;
  trailGeo.setDrawRange(0, 0);
  historyRing = [];
  lastTelemetry = null;
  prevWildlifePos = null;
  whaleFlukeRose = false;
  whaleSplashed = false;

  if (appState.category === 'birds') {
    const entry =
      BIRD_CATALOG_BY_KEY[appState.speciesKey] || BIRD_CATALOG_BY_KEY.swallow;
    if (opts.scenarioId) {
      appState.scenarioId = opts.scenarioId;
    } else if (!entry.scenarios.includes(appState.scenarioId)) {
      appState.scenarioId = entry.scenarios[0];
    }

    activeScenario = createBirdScenario(
      appState.speciesKey,
      appState.scenarioId,
      {
        terrainId: opts.terrainId || undefined,
        windStrength: appState.windStrength,
      }
    );
    appState.terrainId = activeScenario.terrain.id;
    env.waterLevel = activeScenario.terrain.waterLevel;
    env.getElev = activeScenario.terrain.getElev;
    env.windDirX = activeScenario.windDirX;
    env.windDirZ = activeScenario.windDirZ;
    env.windStrength = appState.windStrength;

    buildTerrainVisual(activeScenario.terrain, false);
    terrainGroup.visible = appState.overlays.terrain;

    trackers = activeScenario.birds.map((b) => createBirdAuditTracker(b));
    poses = activeScenario.birds.map((b) => ({
      x: b.x,
      y: b.y,
      z: b.z,
      pitch: 0,
      yaw: b.rotY || 0,
      bank: 0,
      flap: 0,
      wingFold: b.wingFold || 0,
      splash: false,
      flushed: false,
      gooseStartled: false,
      visible: true,
    }));
  } else if (appState.category === 'wildlife') {
    activeScenario = null;
    buildTerrainVisual(TESTBED_TERRAINS.open_sky, false);
    terrainGroup.visible = appState.overlays.terrain;
    wildlifeRandSeed = 12345;
    dolphinRig.forEach((d, i) => {
      d.along = (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 7;
      d.across = (i % 2 ? 1 : -1) * 6;
      d.nextLeap = 1.5 + i * 0.45;
      d.leap = -1;
      d.pitch = 0;
      d._prevY = undefined;
    });
  } else {
    activeScenario = null;
    buildTerrainVisual(TESTBED_TERRAINS.open_sky, true);
    terrainGroup.visible = appState.overlays.terrain;
    buildPropActor(appState.propKey);
  }

  stepSimulation(FIXED_DT);
  stepSimulation(FIXED_DT);
  syncSidebarUI();
  updateCamera(true);
  renderFrame();
}

function triggerPrimaryAction() {
  if (appState.category === 'birds') {
    if (!activeScenario || !poses[0]) return;
    const p = poses[0];
    activeScenario.aircraftScript = {
      triggerAt: simElapsed,
      duration: 2.6,
      startX: p.x - 210,
      startY: p.y + 10,
      startZ: p.z + 10,
      vx: 205,
      vy: 0,
      vz: 0,
      isJet: false,
    };
  } else if (appState.category === 'wildlife') {
    if (appState.wildlifeKey === 'dolphin_pod') {
      dolphinRig[0].nextLeap = 0;
    } else {
      simElapsed = 5.4;
      stepSimulation(FIXED_DT);
      updateCamera(true);
    }
  } else if (appState.propKey === 'westgate') {
    propAdriftAt = propAdriftAt === null ? simElapsed : null;
  } else {
    appState.windStrength = appState.windStrength > 1.5 ? 0.6 : 1.9;
    syncSidebarUI();
  }
}

function buildStaticUI() {
  for (const cat of ACTOR_CATEGORIES) {
    const btn = document.createElement('button');
    btn.className = `tab-btn${cat.id === appState.category ? ' active' : ''}`;
    btn.dataset.cat = cat.id;
    btn.textContent =
      cat.id === 'birds'
        ? 'Birds'
        : cat.id === 'wildlife'
          ? 'Wildlife'
          : 'Props';
    btn.disabled = !cat.enabled;
    btn.title = cat.label;
    btn.addEventListener('click', () => {
      if (!cat.enabled) return;
      loadScenario({category: cat.id});
    });
    catTabsEl.appendChild(btn);
  }

  rebuildActorButtons();

  for (const t of Object.values(TESTBED_TERRAINS)) {
    const opt = document.createElement('option');
    opt.value = t.id;
    opt.textContent = t.label;
    terrainSelect.appendChild(opt);
  }

  for (const cm of CAMERA_MODES) {
    const btn = document.createElement('button');
    btn.className = 'chip-btn';
    btn.dataset.cam = cm.id;
    btn.textContent = cm.label;
    btn.addEventListener('click', () => {
      appState.cameraMode = cm.id;
      syncSidebarUI();
      updateCamera(true);
      renderFrame();
    });
    camButtonsEl.appendChild(btn);
  }

  scenarioSelect.addEventListener('change', () => {
    loadScenario({scenarioId: scenarioSelect.value});
  });

  terrainSelect.addEventListener('change', () => {
    loadScenario({terrainId: terrainSelect.value});
  });

  windSlider.addEventListener('input', () => {
    appState.windStrength = Number(windSlider.value);
    windValEl.textContent = `${appState.windStrength.toFixed(1)}x`;
  });

  btnAction.addEventListener('click', () => {
    triggerPrimaryAction();
  });
  document.getElementById('btn-reset').addEventListener('click', () => {
    loadScenario({
      category: appState.category,
      speciesKey: appState.speciesKey,
      wildlifeKey: appState.wildlifeKey,
      propKey: appState.propKey,
      scenarioId: appState.scenarioId,
      terrainId: appState.terrainId,
    });
  });

  const bindOv = (id, key) => {
    const cb = document.getElementById(id);
    cb.addEventListener('change', () => {
      appState.overlays[key] = cb.checked;
      updateOverlays();
      renderFrame();
    });
  };
  bindOv('ov-vel', 'vel');
  bindOv('ov-axes', 'axes');
  bindOv('ov-wings', 'wings');
  bindOv('ov-trail', 'trail');
  bindOv('ov-terrain', 'terrain');

  btnPlay.addEventListener('click', () => {
    appState.paused = !appState.paused;
    btnPlay.textContent = appState.paused ? 'Play' : 'Pause';
  });

  document.getElementById('btn-step-fwd').addEventListener('click', () => {
    appState.paused = true;
    btnPlay.textContent = 'Play';
    stepSimulation(FIXED_DT);
    updateCamera(false);
    renderFrame();
  });

  document.getElementById('btn-step-back').addEventListener('click', () => {
    appState.paused = true;
    btnPlay.textContent = 'Play';
    stepBackOneFrame();
  });

  for (const btn of document.querySelectorAll('.speed-btn')) {
    btn.addEventListener('click', () => {
      appState.speed = Number(btn.dataset.speed) || 1;
      for (const b of document.querySelectorAll('.speed-btn')) {
        b.classList.toggle('active', b === btn);
      }
    });
  }

  window.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName))
      return;
    if (e.code === 'Space') {
      e.preventDefault();
      appState.paused = !appState.paused;
      btnPlay.textContent = appState.paused ? 'Play' : 'Pause';
    } else if (e.key === '.') {
      appState.paused = true;
      btnPlay.textContent = 'Play';
      stepSimulation(FIXED_DT);
      updateCamera(false);
      renderFrame();
    } else if (e.key === ',') {
      appState.paused = true;
      btnPlay.textContent = 'Play';
      stepBackOneFrame();
    }
  });
}

// --- MAIN LOOP ---
let lastNow = performance.now();
let accumulator = 0;

function tick(now) {
  requestAnimationFrame(tick);
  const rawDt = Math.min(0.05, (now - lastNow) * 0.001);
  lastNow = now;

  if (!appState.paused) {
    accumulator += rawDt * appState.speed;
    let steps = 0;
    while (accumulator >= FIXED_DT && steps < 6) {
      stepSimulation(FIXED_DT);
      accumulator -= FIXED_DT;
      steps++;
    }
    if (steps > 0) updateCamera(false);
  } else if (appState.cameraMode === 'orbit') {
    controls.update();
  }
  renderFrame();
}

window.addEventListener('resize', () => {
  const w = viewerEl.clientWidth;
  const h = Math.max(1, viewerEl.clientHeight);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  renderFrame();
});

// --- AUTOMATION API FOR scripts/anim-sheet.js ---
window.__ANIM_LAB__ = {
  ready: false,
  setHudVisible(visible) {
    document.body.classList.toggle('hud-hidden', !visible);
    const w = viewerEl.clientWidth;
    const h = Math.max(1, viewerEl.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    renderFrame();
  },
  setScenario({
    category,
    species,
    wildlife,
    prop,
    scenario,
    terrain,
    wind,
    camera: camMode,
    overlays,
    paused,
    hud,
  } = {}) {
    if (hud !== undefined) this.setHudVisible(Boolean(hud));
    if (wind !== undefined) appState.windStrength = Number(wind);
    if (camMode) appState.cameraMode = camMode;
    if (overlays) Object.assign(appState.overlays, overlays);
    if (paused !== undefined) appState.paused = Boolean(paused);
    loadScenario({
      category: category || (wildlife ? 'wildlife' : prop ? 'props' : 'birds'),
      speciesKey: species || appState.speciesKey,
      wildlifeKey: wildlife || appState.wildlifeKey,
      propKey: prop || appState.propKey,
      scenarioId: scenario || undefined,
      terrainId: terrain || undefined,
    });
    return this.getTelemetry();
  },
  stepFrames(count = 1, dt = FIXED_DT) {
    const n = Math.max(0, Math.round(count));
    for (let i = 0; i < n; i++) {
      stepSimulation(dt);
    }
    updateCamera(true);
    renderFrame();
    return this.getTelemetry();
  },
  triggerAircraftPass() {
    triggerPrimaryAction();
  },
  getTelemetry() {
    return {
      category: appState.category,
      speciesKey: appState.speciesKey,
      wildlifeKey: appState.wildlifeKey,
      propKey: appState.propKey,
      scenarioId: appState.scenarioId,
      terrainId: appState.terrainId,
      frame: simFrame,
      elapsed: simElapsed,
      telemetry: lastTelemetry,
      summary:
        appState.category === 'birds' && trackers[0]
          ? summarizeBirdTracker(trackers[0])
          : null,
    };
  },
};

// --- BOOT FROM URL PARAMS ---
buildStaticUI();
const params = new URLSearchParams(window.location.search);
if (params.get('hud') === '0') {
  document.body.classList.add('hud-hidden');
}
if (params.get('paused') === '1') appState.paused = true;
if (params.get('camera')) appState.cameraMode = params.get('camera');
if (params.get('wind')) appState.windStrength = Number(params.get('wind')) || 1;
if (params.get('overlays') === '0') {
  appState.overlays.vel = false;
  appState.overlays.axes = false;
  appState.overlays.wings = false;
  appState.overlays.trail = false;
}

const initCategory =
  params.get('category') ||
  (params.get('wildlife')
    ? 'wildlife'
    : params.get('prop')
      ? 'props'
      : 'birds');
loadScenario({
  category: initCategory,
  speciesKey: params.get('species') || 'swallow',
  wildlifeKey: params.get('wildlife') || 'whale',
  propKey: params.get('prop') || 'windsock',
  scenarioId: params.get('scenario') || 'cliff_wall',
  terrainId: params.get('terrain') || undefined,
});
window.__ANIM_LAB__.ready = true;
requestAnimationFrame(tick);
