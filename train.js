// --- THE COAST RAILWAY ---
// A steam train going up and down the east coast, from beside Meadow Field
// to the snow by Spruce Field, on the line rail-logic.js finds in each
// world (its timetable is there too; rail-models.js has the models). It
// stands a while at the station at each end. It's scenery, so each screen
// has its own train. ?train=0 leaves it out, ?trainAt=5000 stands it that
// many units up the line.
//
// For the phones it's a handful of draw calls: the line in reach is one, its
// sleepers near by another, then the engine, the carriages, their windows
// (the houses' material, so they light up with the houses) and the steam.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {state} from './state.js';
import {scene} from './scene.js';
import {hooks} from './hooks.js';
import {createMaterial, terrainUniforms} from './constants.js';
import {camera, getCameraWorldPosition} from './sky.js';
import {WIND_DIR_X, WIND_DIR_Z} from './terrain-gen.js';
import {
  houseWindowGlow,
  houseWindowMat,
  lighthouseBeamMat,
  useInstancedDepthMaterial,
} from './terrain-geometry.js';
import {
  borrowVolcanoGlow,
  globalInstancer,
  returnVolcanoGlow,
} from './terrain-chunks.js';
import {planeGroup} from './airplane.js';
import {boatMat} from './boat-models.js';
import {alphaTexture, headMat} from './road-traffic.js';
import {playChuff, playTrainWhistle} from './sfx-events.js';
import {RAIL, TRAIN, makeTrain, railAt, stepTrain} from './rail-logic.js';
import {
  CAR_GAP,
  CHIMNEY,
  COACHES,
  LAMP,
  lineGeometry,
  puffGeometry,
  trainModels,
} from './rail-models.js';

const params = new URLSearchParams(window.location.search);
const {STEP} = RAIL;
// Sleepers, the line's shadows and the train's are drawn this near (units)
const SLEEPERS_NEAR = 1000;
const SHADOWS_NEAR = 900;
// And the train on the water, this near
const MIRROR_NEAR = 1500;
const BEHIND = -900;
// The engine turns round, and the train is set down somewhere else, only
// with nobody this near
const UNSEEN = 3500;
// Takes to the line this far ahead of you at the start
const START_AHEAD = 1500;
// Its sounds are heard this far off, and it whistles to you this near
const HEAR = 900;
const GREET = 420;
// A chuff each this far along, and a puff of steam (units)
const CHUFF = 17;
const PUFF = 11;
const PUFFS = 48;
const PUFF_LIFE = 8.2;

// Its headlight's beam: as bright as this, this far, this wide (radians from
// its middle), aimed at the track this far ahead. It fades out with the
// train between these distances from the camera
const BEAM = {
  BRIGHT: 3.8,
  REACH: 700,
  WIDTH: 0.3,
  AIM: 170,
  SEEN: [2000, 2600],
  // How strongly it shows in the air, and that shaft's size
  HAZE: 0.42,
  HAZE_WIDTH: 60,
  HAZE_LENGTH: 300,
};

// The shaft of light in the air, widening and fading from the lamp (at the
// bottom row), soft at its sides
const beamTexture = () =>
  alphaTexture(64, 128, (x, y) => {
    const t = 1 - y / 128;
    const side = Math.abs(x - 32) / 32 / (0.06 + 0.9 * t);
    if (side >= 1) return 0;
    const soft = 1 - side * side;
    return soft * soft * Math.pow(1 - t, 1.6);
  });

const line =
  ChillFlightLogic.SHOW_OBJECTS !== false ? ChillFlightLogic.railLine() : null;
const running = line && params.get('train') !== '0';
const standAt = params.has('trainAt') ? Number(params.get('trainAt')) : null;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _look = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);
const _a = {};
const _b = {};

// --- THE LINE ---
let drawLine = () => {};
let drawnX = Infinity;
if (line) {
  const {all, near, sections} = lineGeometry(line);
  const last = sections.length - 1;
  const add = (geo, parent) => {
    const mesh = new THREE.Mesh(geo, boatMat);
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.visible = false;
    mesh.userData.rail = true;
    parent.add(mesh);
    return mesh;
  };
  const track = add(all, scene);
  track.name = 'railway';
  const sleepers = add(near, scene);
  sleepers.userData.skipWaterReflection = true;
  // The same corners again for the shadows, a shorter stretch of them
  const shadowGeo = new THREE.BufferGeometry();
  for (const name in all.attributes) {
    shadowGeo.setAttribute(name, all.attributes[name]);
  }
  const shadow = add(shadowGeo, globalInstancer.shadowGroup);
  shadow.castShadow = true;

  // Draws the sections within `reach` of (x, z), as one stretch
  const stretch = (mesh, which, x, z, reach) => {
    let from = -1;
    let to = -1;
    for (let i = 0; i < last; i++) {
      const s = sections[i];
      const dx = s.x - x;
      const dz = s.z - z;
      if (Math.hypot(dx, dz) > reach) continue;
      // (nor what's well behind you)
      if (which !== 'near' && dx * _look.x + dz * _look.z < BEHIND) continue;
      if (from < 0) from = i;
      to = i + 1;
    }
    mesh.visible = from >= 0;
    if (from < 0) return;
    const start = sections[from][which];
    mesh.geometry.setDrawRange(start, sections[to][which] - start);
    const a = sections[from];
    const b = sections[to - 1];
    const ball = mesh.geometry.boundingSphere ?? new THREE.Sphere();
    ball.center.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    // (whichever is furthest out: the line bends)
    ball.radius = 0;
    for (let i = from; i < to; i++) {
      _p.set(sections[i].x, sections[i].y, sections[i].z);
      ball.radius = Math.max(ball.radius, _p.distanceTo(ball.center));
    }
    ball.radius += 420;
    mesh.geometry.boundingSphere = ball;
  };
  const facing = new THREE.Vector3();
  let drawnZ = 0;
  let drawnReach = 0;
  drawLine = () => {
    const {x, z} = getCameraWorldPosition();
    const reach = terrainUniforms.uRenderRadius.value + 300;
    camera.getWorldDirection(_look).setY(0).normalize();
    if (
      _look.dot(facing) > 0.97 &&
      Math.hypot(x - drawnX, z - drawnZ) < 60 &&
      Math.abs(reach - drawnReach) < 1
    ) {
      return;
    }
    drawnX = x;
    drawnZ = z;
    drawnReach = reach;
    facing.copy(_look);
    stretch(track, 'all', x, z, reach);
    stretch(sleepers, 'near', x, z, SLEEPERS_NEAR);
    stretch(shadow, 'all', x, z, SHADOWS_NEAR);
  };
}

// --- THE TRAIN ---
/** The train as it is (rail-logic.js, makeTrain), null with none. */
export let train = null;
const cars = []; // {length, coach, x, y, z, matrix} from the front
let show = () => {};
let inView = false; // Near enough to be drawn
let engine;
let coaches;
let windows;
let lamp;
let beamHaze;
let lampMat; // The cars' headlights', but lit with or without cars about
let shadows;
let steam;
// The carriage you ride in (train-ride.js), drawn from inside instead
const RIDE = 2;
const _gone = new THREE.Matrix4().makeScale(0, 0, 0);
const chimney = new THREE.Vector3();
// Boxes that cast its shadow: [car (0 the engine), width, height, length, y, z]
const BOXES = [
  [0, 7, 9, 26, 7, 18], // Boiler
  [0, 9.5, 14, 12, 7, -2], // Cab
  [0, 9.5, 10, 23, 5, -22], // Tender
];
if (running) {
  const models = trainModels();
  train = makeTrain(line, models.length, 0);
  const instances = (geo, mat, count, parent = scene) => {
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.visible = false;
    mesh.boundingSphere = new THREE.Sphere();
    mesh.userData.rail = true;
    parent.add(mesh);
    return mesh;
  };
  engine = instances(models.engine, boatMat, 1);
  engine.name = 'train-engine';
  coaches = instances(models.coach, boatMat, COACHES);
  coaches.name = 'train-coaches';
  windows = instances(models.glass, houseWindowMat, COACHES);
  windows.instanceColor = new THREE.InstancedBufferAttribute(
    new Float32Array(COACHES * 3),
    3
  );
  windows.userData.skipWaterReflection = true;
  shadows = instances(
    new THREE.BoxGeometry(1, 1, 1),
    boatMat,
    BOXES.length + COACHES,
    globalInstancer.shadowGroup
  );
  shadows.castShadow = true;
  useInstancedDepthMaterial(shadows);
  steam = instances(
    puffGeometry(),
    createMaterial({
      color: 0xf4f4f4,
      roughness: 1,
      emissive: 0xc8d2e0,
      emissiveIntensity: 0.3,
      flatShading: false,
    }),
    PUFFS
  );
  steam.name = 'train-steam';
  steam.receiveShadow = false;
  lamp = new THREE.Sprite((lampMat = headMat.clone()));
  lamp.scale.set(0.022, 0.022, 1);
  lamp.visible = false;
  scene.add(lamp);
  // (blended as the lighthouses' beams, to go over the sea)
  const hazeMat = lighthouseBeamMat.clone();
  hazeMat.vertexColors = false;
  hazeMat.side = THREE.FrontSide;
  hazeMat.map = beamTexture();
  hazeMat.color.set(0xffdca8);
  beamHaze = new THREE.Mesh(
    new THREE.PlaneGeometry(BEAM.HAZE_WIDTH, BEAM.HAZE_LENGTH)
      .rotateX(Math.PI / 2)
      .translate(0, 0, BEAM.HAZE_LENGTH / 2),
    hazeMat
  );
  beamHaze.name = 'train-beam';
  beamHaze.renderOrder = 2;
  beamHaze.matrixAutoUpdate = false;
  beamHaze.userData.rail = true;
  beamHaze.userData.skipWaterReflection = true;
  beamHaze.visible = false;
  scene.add(beamHaze);
  for (const c of models.cars) {
    cars.push({...c, x: 0, y: 0, z: 0, matrix: new THREE.Matrix4()});
  }
  show = (on) => {
    for (const mesh of [engine, coaches, windows, shadows]) mesh.visible = on;
  };
}

// For the loading screen's warm-up (hooks.warmUps): all of it drawn then, so
// its shader compiles and its shapes reach the graphics chip before flight.
// So do the other things marked userData.rail (the ferry, the rides' seats
// and so on), railway or none
hooks.warmUps.push(async () => {
  const parts = [
    ...scene.children,
    ...globalInstancer.shadowGroup.children,
  ].filter((o) => o.userData.rail);
  const culled = parts.map((mesh) => mesh.frustumCulled);
  for (const mesh of parts) {
    mesh.visible = true;
    mesh.frustumCulled = false;
  }
  return () => {
    parts.forEach((mesh, i) => {
      mesh.visible = false;
      mesh.frustumCulled = culled[i];
    });
    // Shown again as each comes into reach
    drawnX = Infinity;
    inView = false;
  };
});

// Its headlight lights up the land, trees and track ahead: a real light, the
// volcano's (terrain-chunks.js says why), borrowed while you're near by night
let beam = null;
const _along = new THREE.Vector3();
const _across = new THREE.Vector3();
function updateBeam(far) {
  const bright =
    BEAM.BRIGHT *
    lampMat.opacity *
    (1 - THREE.MathUtils.smoothstep(far, ...BEAM.SEEN));
  if (bright < 0.01) {
    if (beam) returnVolcanoGlow();
    beam = null;
    beamHaze.visible = false;
    return;
  }
  if (!beam) {
    beam = borrowVolcanoGlow();
    beam.color.set(0xffe9c4);
    beam.distance = BEAM.REACH;
    beam.angle = BEAM.WIDTH;
    beam.penumbra = 0.9;
    beam.decay = 0;
  }
  beam.intensity = bright;
  beam.position.copy(lamp.position);
  const e = cars[0].matrix.elements;
  beam.target.position
    .set(cars[0].x, cars[0].y, cars[0].z)
    .addScaledVector(_p.set(e[8], e[9], e[10]), BEAM.AIM);
  // The shaft of light in the air: flat, turned about its length to face you
  _along.subVectors(beam.target.position, lamp.position).normalize();
  _across
    .crossVectors(
      _along,
      _p.subVectors(getCameraWorldPosition(), lamp.position)
    )
    .normalize();
  beamHaze.visible = true;
  beamHaze.matrix
    .makeBasis(_across, _p.crossVectors(_along, _across), _along)
    .setPosition(lamp.position);
  beamHaze.material.opacity = (BEAM.HAZE * bright) / BEAM.BRIGHT;
}

// Puts each car on the line, its two bogies on the track
function placeTrain() {
  const {m, facing, length} = train;
  let front = m + (facing * length) / 2;
  const box = shadows;
  let n = 0;
  let coach = 0;
  cars.forEach((car, k) => {
    railAt(line, (front - facing * car.length * 0.2) / STEP, _a);
    railAt(line, (front - facing * car.length * 0.8) / STEP, _b);
    car.x = (_a.x + _b.x) / 2;
    car.y = (_a.y + _b.y) / 2;
    car.z = (_a.z + _b.z) / 2;
    const dx = _a.x - _b.x;
    const dz = _a.z - _b.z;
    _e.set(
      -Math.atan2(_a.y - _b.y, Math.hypot(dx, dz)),
      Math.atan2(dx, dz),
      0,
      'YXZ'
    );
    car.matrix.compose(_p.copy(car), _q.setFromEuler(_e), _one);
    if (car.coach) {
      const drawn = state.riding === 'train' && k === RIDE ? _gone : car.matrix;
      coaches.setMatrixAt(coach, drawn);
      windows.setMatrixAt(coach, drawn);
      coach++;
      _m.makeScale(9.5, 11, car.length).setPosition(0, 6.5, 0);
      box.setMatrixAt(n++, _m.premultiply(car.matrix));
    } else {
      engine.setMatrixAt(0, car.matrix);
      for (const [of, w, h, l, y, z] of BOXES) {
        if (of !== k) continue;
        _m.makeScale(w, h, l).setPosition(0, y, z);
        box.setMatrixAt(n++, _m.premultiply(car.matrix));
      }
      chimney.set(0, CHIMNEY.y, CHIMNEY.z).applyMatrix4(car.matrix);
      lamp.position.set(0, LAMP.y, LAMP.z).applyMatrix4(car.matrix);
    }
    front -= facing * (car.length + CAR_GAP);
  });
  railAt(line, m / STEP, _a);
  for (const mesh of [engine, coaches, windows, box]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.boundingSphere.center.set(_a.x, _a.y, _a.z);
    mesh.boundingSphere.radius = length / 2 + 20;
  }
}

// --- ITS STEAM ---
// Puffs left where the chimney was, rolling up and off on the wind
const puffs = []; // {x, y, z, age, id}, the newest last
let puffId = 0;
let sincePuff = 0;
const windLength = Math.hypot(WIND_DIR_X, WIND_DIR_Z) || 1;
const hash = (n) => {
  const v = Math.sin(n * 127.1) * 43758.5453;
  return v - Math.floor(v);
};
const inTunnel = (m) =>
  line.kinds[Math.max(0, Math.min(line.n - 1, Math.round(m / STEP)))] ===
  'tunnel';
function puffAt(x, y, z, age) {
  puffs.push({x, y, z, age, id: puffId++});
  if (puffs.length > PUFFS) puffs.shift();
}
// Where the chimney is along the line
const chimneyAt = () =>
  train.m + train.facing * (train.length / 2 - cars[0].length / 2 + CHIMNEY.z);
// The trail it would have left by now, as it comes into view
function trailBehind() {
  puffs.length = 0;
  if (!train.speed) return;
  const from = chimneyAt();
  for (let k = PUFFS - 1; k >= 0; k--) {
    const at = from - train.dir * k * PUFF;
    if (at < 0 || at > line.length || inTunnel(at)) continue;
    railAt(line, at / STEP, _a);
    puffAt(_a.x, _a.y + CHIMNEY.y, _a.z, (k * PUFF) / train.speed);
  }
}
function updateSteam(delta) {
  // Standing, it breathes a little now and then
  sincePuff += train.speed ? train.speed * delta : delta * 7;
  if (sincePuff > PUFF) {
    sincePuff %= PUFF;
    if (!inTunnel(chimneyAt())) puffAt(chimney.x, chimney.y, chimney.z, 0);
  }
  let n = 0;
  const ball = steam.boundingSphere;
  ball.center.copy(chimney);
  ball.radius = 40;
  while (puffs.length && puffs[0].age > PUFF_LIFE) puffs.shift();
  for (const puff of puffs) {
    puff.age += delta;
    const {age, id} = puff;
    const t = age / PUFF_LIFE;
    if (t >= 1) continue;
    const grow = 3 + 10 * Math.pow(t, 0.45) * (0.75 + 0.5 * hash(id));
    const fade = t > 0.55 ? Math.pow(1 - (t - 0.55) / 0.45, 0.8) : 1;
    const r = Math.max(0.01, grow * fade);
    const drift = age * 7;
    _p.set(
      puff.x +
        (WIND_DIR_X / windLength) * drift +
        (hash(id + 0.3) - 0.5) * grow * 0.7,
      puff.y +
        15 * (1 - Math.exp(-age * 0.8)) +
        age * 2.2 +
        (hash(id + 0.6) - 0.5) * grow * 0.5,
      puff.z +
        (WIND_DIR_Z / windLength) * drift +
        (hash(id + 0.9) - 0.5) * grow * 0.7
    );
    ball.radius = Math.max(ball.radius, _p.distanceTo(ball.center) + 16);
    _e.set(hash(id) * 6, hash(id + 0.2) * 6, 0, 'XYZ');
    steam.setMatrixAt(
      n++,
      _m.compose(_p, _q.setFromEuler(_e), _s.set(r, r * 0.86, r))
    );
  }
  steam.count = n;
  steam.visible = n > 0;
  steam.instanceMatrix.needsUpdate = true;
}

// --- FRAME BY FRAME ---
/** Calls fn(key, x, y, z) for the middle of each part of the train in reach
 *  of (x, z), for bumps (bumps.js). */
export function forEachTrainPart(x, z, fn) {
  if (!train) return;
  for (let i = 0; i < cars.length; i++) {
    const car = cars[i];
    if (Math.abs(car.x - x) > 150 || Math.abs(car.z - z) > 150) continue;
    const e = car.matrix.elements;
    for (let k = -1; k <= 1; k++) {
      const d = (k * car.length) / 3;
      fn(
        `train~${i}~${k}`,
        car.x + e[8] * d,
        car.y + 7 + e[9] * d,
        car.z + e[10] * d
      );
    }
  }
}

/** The carriage you can ride in: {x, y, z, matrix}. */
export const rideCar = () => cars[RIDE];

// Near you as you set out, a little way ahead up the line
function setOut(at) {
  if (standAt !== null) {
    train.m = standAt;
    return;
  }
  const b = Math.round((line.z0 - at.z) / STEP);
  const i = line.byZ[Math.max(0, Math.min(line.byZ.length - 1, b))];
  train.m = Math.max(
    train.south,
    Math.min(train.north, i * STEP + START_AHEAD)
  );
  train.speed = TRAIN.SPEED;
}

let started = false;
let sinceChuff = 0;
let greeted = false;
/** Called once per frame while flying (not while paused). */
export function updateTrain(delta) {
  if (!line || state.isPaused) return;
  drawLine();
  if (!train) return;
  const at = state.isFreeCamera
    ? getCameraWorldPosition()
    : planeGroup.position;
  if (!started) {
    started = true;
    setOut(at);
    placeTrain();
  }
  const eye = getCameraWorldPosition();
  const middle = cars[2];
  const far = Math.hypot(middle.x - eye.x, middle.z - eye.z);
  let event = null;
  if (standAt === null) {
    event = stepTrain(train, delta, far > UNSEEN);
  } else {
    train.speed = TRAIN.SPEED;
  }
  placeTrain();
  const see = far < terrainUniforms.uRenderRadius.value + 400;
  if (see !== inView) {
    inView = see;
    show(see);
    lamp.visible = false;
    steam.visible = false;
    if (see) trailBehind();
    else updateBeam(Infinity);
  }
  if (!see) return;
  shadows.visible = far < SHADOWS_NEAR + train.length;
  for (const mesh of [engine, coaches, steam]) {
    mesh.userData.skipWaterReflection = far > MIRROR_NEAR;
  }
  if (standAt === null) updateSteam(delta);
  else {
    trailBehind();
    updateSteam(0);
  }
  // Its lamp, on at night as the cars' headlights are, and its windows with
  // whichever of the houses' are lit the brightest
  lampMat.opacity = 1 - THREE.MathUtils.smoothstep(state.dayFactor, 0.3, 0.8);
  lamp.visible = lampMat.opacity > 0.001;
  updateBeam(far);
  const glow = houseWindowGlow.value;
  const pool = glow.indexOf(Math.max(...glow)) / (glow.length - 1);
  if (windows.instanceColor.getX(0) !== pool) {
    for (let i = 0; i < COACHES; i++) windows.instanceColor.setX(i, pool);
    windows.instanceColor.needsUpdate = true;
  }

  // Heard from where you are
  const near = chimney.distanceTo(at);
  const loud = 1 - near / HEAR;
  if (standAt !== null || loud <= 0) return;
  if (state.isFreeCamera && state.riding !== 'train') return;
  sinceChuff += train.speed * delta;
  if (sinceChuff > CHUFF) {
    sinceChuff %= CHUFF;
    if (!inTunnel(chimneyAt())) {
      // (working hardest as it gets going)
      playChuff(loud * (1.2 - 0.5 * (train.speed / TRAIN.SPEED)));
    }
  }
  if (near > GREET * 2.5) greeted = false;
  if (event === 'leave' || (near < GREET && !greeted && train.speed > 0)) {
    greeted = true;
    playTrainWhistle(loud);
  }
}
