// --- INTERACTIVE ANIMATION LAB (THREE.JS WORKBENCH) ---
// Renders birds through the exact production InstancedMesh + writeBirdMatrices
// pipeline, overlays velocity/nose/wingspan/ground-probe diagnostics, supports
// slow-motion & frame stepping, and exposes window.__ANIM_LAB__ for automated
// multi-frame contact-sheet rendering (scripts/anim-sheet.js).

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
  ACTOR_CATEGORIES,
  BIRD_CATALOG,
  BIRD_CATALOG_BY_KEY,
  DEFAULT_WATER_LEVEL,
  SCENARIO_LABELS,
  TESTBED_TERRAINS,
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
  {id: 'wingtip', label: 'Wingtip'},
  {id: 'orbit', label: 'Free orbit'},
];

const MAX_TRAIL_POINTS = 260;
const FIXED_DT = 1 / 60;

// --- THREE.JS SCENE SETUP ---
const viewerEl = document.getElementById('viewer');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x6ea6d8);
scene.fog = new THREE.Fog(0x7fb4e2, 420, 1450);

const camera = new THREE.PerspectiveCamera(
  46,
  viewerEl.clientWidth / Math.max(1, viewerEl.clientHeight),
  0.5,
  3000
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

// Warm golden daylight matching Chill Flight's outdoor readability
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

// --- TERRAIN & WATER MESH ---
const terrainGroup = new THREE.Group();
scene.add(terrainGroup);

let terrainMesh = null;
let waterMesh = null;

function buildTerrainVisual(terrain) {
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
      // Paint a waterfall ribbon down the canyon cliff face around z = 0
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
    opacity: 0.78,
    roughness: 0.25,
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

// Wingspan bar + wingtip spheres + 3 ground/cliff probe drop lines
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

// Trajectory ribbon with per-vertex color (cyan normal, amber warn, red clip)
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

// Scripted aircraft marker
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
  speciesKey: 'swallow',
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

function loadScenario(opts = {}) {
  if (opts.speciesKey) appState.speciesKey = opts.speciesKey;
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

  buildTerrainVisual(activeScenario.terrain);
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

  simElapsed = 0;
  simFrame = 0;
  trailCount = 0;
  trailGeo.setDrawRange(0, 0);
  historyRing = [];
  lastTelemetry = null;

  // Step 2 warm-up frames so pose & velocity vectors initialize cleanly
  stepSimulation(FIXED_DT);
  stepSimulation(FIXED_DT);
  syncSidebarUI();
  updateCamera(true);
  renderFrame();
}

function triggerManualAircraftPass() {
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

function stepSimulation(dt) {
  if (!activeScenario) return;
  simElapsed += dt;
  simFrame++;
  env.elapsed = simElapsed;
  env.windStrength = appState.windStrength;

  // Save compact snapshot for -1f rewind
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

  // Update scripted aircraft marker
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

const _vTmp = new THREE.Vector3();
const _origin = new THREE.Vector3();

function updateOverlays() {
  if (!lastTelemetry) return;
  const tel = lastTelemetry;
  const kin = tel.kin;
  const entry = BIRD_CATALOG_BY_KEY[appState.speciesKey] || BIRD_CATALOG[0];
  const arrowLen = Math.max(8, entry.camDist * 0.28);

  _origin.set(tel.x, tel.y, tel.z);

  // Velocity vector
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

  // Body nose + up axes
  noseArrow.visible = appState.overlays.axes;
  upArrow.visible = appState.overlays.axes;
  if (appState.overlays.axes) {
    noseArrow.position.copy(_origin);
    _vTmp.set(kin.forward.x, kin.forward.y, kin.forward.z).normalize();
    noseArrow.setDirection(_vTmp);
    noseArrow.setLength(arrowLen, 3.2, 1.8);

    upArrow.position.copy(_origin);
    _vTmp.set(kin.up.x, kin.up.y, kin.up.z).normalize();
    upArrow.setDirection(_vTmp);
    upArrow.setLength(arrowLen * 0.65, 2.4, 1.4);
  }

  // Wingspan bar + tip spheres + ground/cliff probe drop lines
  wingGroup.visible = appState.overlays.wings;
  if (appState.overlays.wings) {
    const clip = tel.minWingtipClear < -0.5;
    const tipScale = Math.max(0.32, Math.min(1.4, entry.camDist * 0.015));
    tipSphereR.scale.setScalar(tipScale);
    tipSphereL.scale.setScalar(tipScale);
    tipSphereR.material = clip ? tipMatClip : tipMatOk;
    tipSphereL.material = clip ? tipMatClip : tipMatOk;
    tipSphereR.position.set(kin.wingR.x, kin.wingR.y, kin.wingR.z);
    tipSphereL.position.set(kin.wingL.x, kin.wingL.y, kin.wingL.z);
    spanLine.material.color.setHex(clip ? 0xef4444 : 0xfacc15);
    setLineSegment(
      spanLine,
      kin.wingL.x,
      kin.wingL.y,
      kin.wingL.z,
      kin.wingR.x,
      kin.wingR.y,
      kin.wingR.z
    );

    const gC = Math.max(env.waterLevel, env.getElev(tel.x, tel.z));
    const gR = Math.max(env.waterLevel, env.getElev(kin.wingR.x, kin.wingR.z));
    const gL = Math.max(env.waterLevel, env.getElev(kin.wingL.x, kin.wingL.z));
    setLineSegment(probeCenterLine, tel.x, tel.y, tel.z, tel.x, gC, tel.z);
    setLineSegment(
      probeRLine,
      kin.wingR.x,
      kin.wingR.y,
      kin.wingR.z,
      kin.wingR.x,
      gR,
      kin.wingR.z
    );
    setLineSegment(
      probeLLine,
      kin.wingL.x,
      kin.wingL.y,
      kin.wingL.z,
      kin.wingL.x,
      gL,
      kin.wingL.z
    );
  }

  trailLine.visible = appState.overlays.trail;
  terrainGroup.visible = appState.overlays.terrain;
}

const _camTarget = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _prevOrbitAnchor = new THREE.Vector3();
let _hasOrbitAnchor = false;

function updateCamera(snap = false) {
  if (!lastTelemetry) return;
  const tel = lastTelemetry;
  const entry = BIRD_CATALOG_BY_KEY[appState.speciesKey] || BIRD_CATALOG[0];
  const dist =
    appState.scenarioId === 'goose_skein' ? entry.camDist * 2.1 : entry.camDist;

  _camTarget.set(tel.x, tel.y, tel.z);

  if (appState.cameraMode === 'orbit') {
    if (snap || !_hasOrbitAnchor) {
      controls.target.copy(_camTarget);
      camera.position.set(
        tel.x + dist * 0.72,
        tel.y + dist * 0.36,
        tel.z + dist * 0.72
      );
      _prevOrbitAnchor.copy(_camTarget);
      _hasOrbitAnchor = true;
    } else {
      // Gently follow bird translation while keeping user's manual orbit offset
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
  const yaw = (tel.yawDeg * Math.PI) / 180;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);

  if (appState.cameraMode === 'chase') {
    _camDesired.set(
      tel.x - fx * dist * 0.85 + rx * dist * 0.45,
      tel.y + dist * 0.32,
      tel.z - fz * dist * 0.85 + rz * dist * 0.45
    );
  } else if (appState.cameraMode === 'side') {
    _camDesired.set(
      tel.x + rx * dist * 1.05,
      tel.y + dist * 0.14,
      tel.z + rz * dist * 1.05
    );
  } else if (appState.cameraMode === 'top') {
    _camDesired.set(
      tel.x - fx * dist * 0.18,
      tel.y + dist * 1.25,
      tel.z - fz * dist * 0.18
    );
  } else if (appState.cameraMode === 'front') {
    _camDesired.set(
      tel.x + fx * dist * 0.95 + rx * dist * 0.25,
      tel.y + dist * 0.2,
      tel.z + fz * dist * 0.95 + rz * dist * 0.25
    );
  } else if (appState.cameraMode === 'wingtip') {
    _camDesired.set(
      tel.x + rx * dist * 0.62 - fx * dist * 0.35,
      tel.y + dist * 0.12,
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

  elChips.innerHTML = '';
  if (tel.flags.length === 0) {
    const ok = document.createElement('span');
    ok.className = 'flag-chip ok';
    ok.textContent = 'Clean frame';
    elChips.appendChild(ok);
  } else {
    for (const f of tel.flags) {
      const chip = document.createElement('span');
      chip.className = 'flag-chip';
      chip.textContent = f;
      elChips.appendChild(chip);
    }
  }

  elClock.textContent = `t=${simElapsed.toFixed(2)}s (f ${simFrame})`;
}

// --- SIDEBAR & TRANSPORT BINDINGS ---
const catTabsEl = document.getElementById('category-tabs');
const speciesListEl = document.getElementById('species-list');
const scenarioSelect = document.getElementById('scenario-select');
const terrainSelect = document.getElementById('terrain-select');
const windSlider = document.getElementById('wind-slider');
const windValEl = document.getElementById('wind-val');
const camButtonsEl = document.getElementById('camera-buttons');
const btnPlay = document.getElementById('btn-play');

function buildStaticUI() {
  for (const cat of ACTOR_CATEGORIES) {
    const btn = document.createElement('button');
    btn.className = `tab-btn${cat.enabled ? ' active' : ''}`;
    btn.textContent = cat.enabled ? 'Birds' : cat.label.split(' ')[0];
    btn.disabled = !cat.enabled;
    btn.title = cat.label;
    catTabsEl.appendChild(btn);
  }

  for (const entry of BIRD_CATALOG) {
    const btn = document.createElement('button');
    btn.className = 'chip-btn';
    btn.dataset.key = entry.key;
    btn.textContent = entry.label;
    btn.addEventListener('click', () => {
      loadScenario({speciesKey: entry.key});
    });
    speciesListEl.appendChild(btn);
  }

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

  document.getElementById('btn-aircraft').addEventListener('click', () => {
    triggerManualAircraftPass();
  });
  document.getElementById('btn-reset').addEventListener('click', () => {
    loadScenario({
      speciesKey: appState.speciesKey,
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

function syncSidebarUI() {
  for (const btn of speciesListEl.querySelectorAll('.chip-btn')) {
    btn.classList.toggle('active', btn.dataset.key === appState.speciesKey);
  }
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

function renderFrame() {
  renderer.render(scene, camera);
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
    species,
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
      speciesKey: species || appState.speciesKey,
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
    triggerManualAircraftPass();
  },
  getTelemetry() {
    return {
      speciesKey: appState.speciesKey,
      scenarioId: appState.scenarioId,
      terrainId: appState.terrainId,
      frame: simFrame,
      elapsed: simElapsed,
      telemetry: lastTelemetry,
      summary: trackers[0] ? summarizeBirdTracker(trackers[0]) : null,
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

loadScenario({
  speciesKey: params.get('species') || 'swallow',
  scenarioId: params.get('scenario') || 'cliff_wall',
  terrainId: params.get('terrain') || undefined,
});
window.__ANIM_LAB__.ready = true;
requestAnimationFrame(tick);
