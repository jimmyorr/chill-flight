// --- THE CABLE CAR ---
// Red cabins going round on a rope from a valley up to a lodge by the summit
// of a snowy mountain: a different one in each day's world (cable-logic.js
// finds it; cable-models.js has the models), and more on the other mountains
// (peak-logic.js), each with a run beside it. The ropes, towers and stations
// are one mesh, the cabins another, and all their windows and bulbs, lit
// after dark, two more. Skiers carve down the ridge beside it from the lodge,
// a few of them through the slalom gates, throwing up snow in the turns. After
// dark they stay in, the run's lamps come on (ski-lights.js), and a line of
// skiers comes down with torches. It's scenery, so each screen has its own.
// ?cable=0 leaves it out.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {state} from './state.js';
import {scene} from './scene.js';
import {createMaterial, terrainUniforms} from './constants.js';
import {camera} from './sky.js';
import {
  getElevation,
  houseWindowGlow,
  houseWindowMat,
  useInstancedDepthMaterial,
} from './terrain-geometry.js';
import {globalInstancer} from './terrain-chunks.js';
import {boatMat} from './boat-models.js';
import {CABLE, RUN, cabinAt, runAt, runLength} from './cable-logic.js';
import {
  CABIN,
  cabinModel,
  gatesModel,
  lineModel,
  shadowBoxes,
  skierModel,
} from './cable-models.js';
import {puffGeometry} from './rail-models.js';
import {snowOn} from './ski-snow.js';
import {lightsOn} from './ski-lights.js';

const params = new URLSearchParams(window.location.search);
// Units from the camera: its shadows
const SHADOWS_NEAR = 1300;
// The cabins' own shrink away over this: from afar they're only dark spots on
// the snow, inked all round in the anime style
const CABIN_SHADOWS = [450, 800];
// and the skiers
const SKIERS_NEAR = 2600;
const SKIERS = 34;
const RACERS = 7; // of them, on the slalom course
// After dark, a line of them one behind another, all along the same track
const TORCHES = {
  COUNT: 14,
  APART: 19, // units
  SPEED: 21,
  OFF: -14, // from the run's middle, clear of the gates
  SWING: 20,
  WAVE: 300,
};
const EVERYONE = SKIERS + TORCHES.COUNT;
const PUFFS = 3; // of snow behind each
const BIG = 1.35; // drawn a little large, as the game's buggies are
const JACKETS = [
  0xe2452f, 0xf2b632, 0x2f7fd6, 0x35a56b, 0xe86fa0, 0x7a55c7, 0xf27a2a,
  0x27b3b8,
];

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);
const _at = {};

// (userData.rail: drawn once while loading, with the train: train.js)
const instances = (geo, mat, count, parent = scene) => {
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;
  mesh.visible = false;
  mesh.userData.rail = true;
  mesh.userData.skipWaterReflection = true;
  parent.add(mesh);
  return mesh;
};
// (Its color says which of the houses' windows it's lit with)
const glassOf = (geo, count) => {
  const mesh = instances(geo, houseWindowMat, count);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(
    new Float32Array(count * 3),
    3
  );
  return mesh;
};

const models = {}; // (the same on every line)

// The cable car on `line`, with the ski run and all on it
function cableCar(line) {
  // Its run's snow (ski-snow.js), and its lamps and torches (ski-lights.js)
  const snow = snowOn(line);
  const lights = lightsOn(line, snow.ground, TORCHES.COUNT);

  let still;
  let cabins;
  let panes;
  let shadows;
  let middle;
  let gates;
  let skiers;
  let spray;
  const people = []; // {down, speed, off, swing, wave, phase, aside, way}
  {
    middle = new THREE.Vector3(
      (line.x0 + line.x1) / 2,
      (line.y0 + line.y1) / 2,
      (line.z0 + line.z1) / 2
    );
    const reach = Math.hypot(line.length, line.y1 - line.y0) / 2 + 120;
    const sphere = new THREE.Sphere(middle, reach);
    const model = lineModel(line);
    still = [instances(model.body, boatMat, 1), glassOf(model.glass, 1)];
    still[0].name = 'cable-line';
    _m.makeTranslation(line.x0, line.y0, line.z0);
    for (const mesh of still) mesh.setMatrixAt(0, _m);
    const cabin = (models.cabin ??= cabinModel());
    cabins = instances(cabin.body, boatMat, line.cabins);
    cabins.name = 'cable-cabins';
    panes = glassOf(cabin.glass, line.cabins);
    // The cabins and what stands still, as plain boxes
    const boxes = shadowBoxes(line);
    shadows = instances(
      (models.block ??= new THREE.BoxGeometry(1, 1, 1)),
      boatMat,
      line.cabins + boxes.length,
      globalInstancer.shadowGroup
    );
    shadows.castShadow = true;
    useInstancedDepthMaterial(shadows);
    boxes.forEach((matrix, i) => shadows.setMatrixAt(line.cabins + i, matrix));
    gates = instances(gatesModel(line, getElevation), boatMat, 1);
    gates.setMatrixAt(0, _m.makeTranslation(line.x0, line.y0, line.z0));
    skiers = instances((models.skier ??= skierModel()), boatMat, EVERYONE);
    skiers.name = 'skiers';
    spray = instances(
      (models.puff ??= puffGeometry()),
      createMaterial({
        color: 0xffffff,
        roughness: 1,
        emissive: 0xc8d2e0,
        emissiveIntensity: 0.3,
        flatShading: false,
      }),
      EVERYONE * PUFFS
    );
    spray.receiveShadow = false;
    const color = new THREE.Color();
    for (let i = 0; i < EVERYONE; i++) {
      const roll = (k) => {
        const v = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453;
        return v - Math.floor(v);
      };
      skiers.setColorAt(i, color.set(JACKETS[Math.floor(roll(7) * 8)]));
      if (i >= SKIERS) {
        const {SPEED, OFF, SWING, WAVE} = TORCHES;
        people.push({
          ...{torch: i - SKIERS, down: 0, speed: SPEED, off: OFF, swing: SWING},
          ...{wave: WAVE, phase: 0, aside: 0, way: 0, out: false},
        });
        continue;
      }
      const racer = i < RACERS;
      people.push({
        out: true, // on the run, not waiting for the morning
        down:
          ((i + roll(1) * 0.7) / (racer ? RACERS : SKIERS - RACERS)) *
          runLength(line),
        speed: racer ? 37 : 20 + roll(2) * 13,
        off: racer ? RUN.COURSE : -34 + roll(3) * 38,
        swing: racer ? RUN.SWING : 6 + roll(4) * 8,
        wave: racer ? RUN.GATES * 2 : 62 + roll(5) * 60,
        phase: racer ? 0 : roll(6) * 6,
        aside: 0, // out of your way (stepAside)
        way: 0, // and to which side
      });
    }
    for (const mesh of [skiers, spray]) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    for (const mesh of [
      ...still,
      cabins,
      panes,
      shadows,
      gates,
      skiers,
      spray,
    ]) {
      mesh.boundingSphere = sphere;
    }
    for (const mesh of [cabins, panes, shadows]) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
  }

  function forEachPart(x, z, fn) {
    if (Math.hypot(x - middle.x, z - middle.z) > line.length / 2 + 200) return;
    const near = (px, pz) => Math.abs(px - x) < 90 && Math.abs(pz - z) < 90;
    for (let i = 0; i < line.cabins; i++) {
      cabinAt(line, gone + (i * line.total) / line.cabins, _at);
      if (!near(_at.x, _at.z)) continue;
      fn(
        `${line.name}~cabin~${i}`,
        _at.x,
        _at.y - (CABIN.TOP + CABIN.FLOOR) / 2,
        _at.z,
        5.5
      );
    }
    line.rope.slice(1, -1).forEach(({s, y, height}, i) => {
      const px = line.x0 + line.dx * s;
      const pz = line.z0 + line.dz * s;
      if (!near(px, pz)) return;
      for (let h = 3; h < height; h += 9) {
        fn(`${line.name}~mast~${i}~${h}`, px, y - h, pz, 4 + h * 0.05);
      }
    });
  }

  // They keep out of your way when you're skiing too (ski.js), as you come past
  let you = null; // {x, z, ...}
  function clearTheWay(skier) {
    you = skier;
  }
  const ROOM = 15; // units to each side
  function stepAside(p, x, z, delta) {
    let want = 0;
    if (you) {
      const dx = x - you.x;
      const dz = z - you.z;
      const along = dx * line.dx + dz * line.dz;
      const across = dz * line.dx - dx * line.dz;
      // (sooner for those below you, who you're coming up to)
      if (along > -75 && along < 30 && Math.abs(across - p.aside) < ROOM + 4) {
        if (!p.way) p.way = across < 0 ? -1 : 1;
        want = p.way * Math.max(0, ROOM - p.way * (across - p.aside));
      }
    }
    if (!want && Math.abs(p.aside) < 0.5) p.way = 0;
    p.aside += (want - p.aside) * (1 - Math.exp(-delta * (want ? 5 : 0.8)));
  }

  // The skiers, each carving from side to side as they come down
  const _next = {};
  const _ski = new THREE.Matrix4();
  const holders = Array.from(
    {length: TORCHES.COUNT},
    () => new THREE.Matrix4()
  );
  let started = false;
  let lead = -1; // How far down the first torch is, less than 0 with none out
  function updateSkiers(delta, dark) {
    const length = runLength(line);
    const night = dark > 0.6;
    const {COUNT, APART, SPEED} = TORCHES;
    if (!started) {
      started = true;
      // (well on their way, if it's night already)
      if (night) lead = length * 0.45;
      for (const p of people) p.out = p.torch === undefined && !night;
    }
    if (lead >= 0) lead += SPEED * delta;
    if (lead > length + COUNT * APART + 60) lead = -1;
    if (lead < 0 && night) lead = 0;
    people.forEach((p, i) => {
      if (p.torch === undefined) {
        p.down += p.speed * delta;
        if (p.down > length) {
          p.down -= length;
          p.out = !night;
        }
      } else {
        p.down = lead - p.torch * APART;
        p.out = lead >= 0 && p.down > 0 && p.down < length;
      }
      if (!p.out) {
        _m.makeScale(0, 0, 0);
        skiers.setMatrixAt(i, _m);
        if (p.torch !== undefined) holders[p.torch].copy(_m);
        for (let k = 0; k < PUFFS; k++) spray.setMatrixAt(i * PUFFS + k, _m);
        return;
      }
      // (a racer's furthest to each side at each gate)
      const turn = (d) =>
        ((d - RUN.GATE0) / p.wave) * Math.PI * 2 + p.phase - Math.PI / 2;
      const at = (d, out) =>
        runAt(line, d, p.off + p.aside + Math.sin(turn(d)) * p.swing, out);
      at(p.down, _at);
      stepAside(p, _at.x, _at.z, delta);
      at(p.down + 3, _next);
      const y = snow.ground(_at.x, _at.z);
      const y2 = snow.ground(_next.x, _next.z);
      const yaw = Math.atan2(_next.x - _at.x, _next.z - _at.z);
      const pitch = Math.atan2(
        y - y2,
        Math.hypot(_next.x - _at.x, _next.z - _at.z)
      );
      // Leaning into the turn
      const hard =
        Math.sin(turn(p.down)) * Math.min(1, (p.swing * 85) / p.wave / 9);
      _q.setFromEuler(_e.set(pitch, yaw, hard * 0.5, 'YXZ'));
      const size = _at.end * BIG;
      _m.compose(_p.set(_at.x, y + 0.1, _at.z), _q, _s.setScalar(size));
      skiers.setMatrixAt(i, _m);
      if (p.torch !== undefined) holders[p.torch].copy(_m);
      // Snow off the skis' tails
      const puff = Math.max(0, Math.abs(hard) - 0.4) * 3 * size;
      _ski.copy(_m);
      for (let k = 0; k < PUFFS; k++) {
        // (each swelling and falling behind in its own time)
        const t = (p.down / 9 + k / PUFFS + i * 0.37) % 1;
        const big = puff * (0.35 + 0.75 * t) * Math.min(1, (1 - t) * 3);
        _p.set(hard * (1.6 + t * 2.2), 0.5 + t * 1.3, -2.2 - t * 6);
        _p.applyMatrix4(_ski);
        _m.compose(_p, _q, _s.set(big, big * 0.75, big * 1.15));
        spray.setMatrixAt(i * PUFFS + k, _m);
      }
    });
    skiers.instanceMatrix.needsUpdate = true;
    spray.instanceMatrix.needsUpdate = true;
  }

  let gone = 0; // How far round the first cabin is
  let yours = -1; // The cabin you're in, going up (lift-ride.js)
  let turned = 0; // seconds the rope has run, for the cabins' sway

  // Puts you in a cabin `up` units along the line (null: out of it)
  function boardCabin(up) {
    yours = -1;
    if (up === null) return;
    const {cabins: n, total} = line;
    const apart = total / n;
    yours = Math.floor(((((up - gone) % total) + total) % total) / apart) % n;
  }

  // Moves the rope until yours is `up` units along. Gives where it hangs
  function moveCabin(up, matrix, at) {
    const {cabins: n, total} = line;
    gone = (((up - (yours * total) / n) % total) + total) % total;
    hang(yours, matrix, at);
  }

  function hang(i, matrix, at) {
    cabinAt(line, gone + (i * line.total) / line.cabins, at);
    const sway = Math.sin(turned * 1.1 + i * 2.4) * 0.025;
    _q.setFromEuler(_e.set(sway * 0.6, at.yaw, sway, 'YXZ'));
    matrix.compose(_p.set(at.x, at.y, at.z), _q, _one);
  }

  function update(delta) {
    turned += delta;
    if (yours < 0) gone = (gone + CABLE.SPEED * delta) % line.total;
    const eye = camera.position;
    const far =
      Math.hypot(middle.x - eye.x, middle.z - eye.z) - line.length / 2 - 60;
    const see = far < terrainUniforms.uRenderRadius.value;
    for (const mesh of [...still, cabins, panes]) mesh.visible = see;
    shadows.visible = see && far < SHADOWS_NEAR;
    const skiing = see && far < SKIERS_NEAR;
    const dark = 1 - THREE.MathUtils.smoothstep(state.dayFactor, 0.3, 0.8);
    for (const mesh of [gates, skiers, spray, ...snow.meshes]) {
      mesh.visible = skiing;
    }
    if (skiing) snow.update();
    // (their torches show from further off than they do)
    if (skiing || (see && dark > 0.01)) updateSkiers(delta, dark);
    if (see) lights.update(delta, dark, skiing, lead >= 0 && holders);
    else for (const mesh of lights.meshes) mesh.visible = false;
    if (!see) return;
    const lit = houseWindowGlow.value;
    const pool = lit.indexOf(Math.max(...lit)) / (lit.length - 1);
    for (const mesh of [still[1], panes]) {
      if (mesh.instanceColor.getX(0) === pool) continue;
      for (let i = 0; i < mesh.count; i++) mesh.instanceColor.setX(i, pool);
      mesh.instanceColor.needsUpdate = true;
    }
    const h = CABIN.FLOOR - CABIN.TOP;
    for (let i = 0; i < line.cabins; i++) {
      hang(i, _m, _at);
      // (yours is drawn from inside instead)
      if (i === yours) _m.makeScale(0, 0, 0);
      cabins.setMatrixAt(i, _m);
      panes.setMatrixAt(i, _m);
      _m.makeRotationY(_at.yaw);
      const size =
        1 - THREE.MathUtils.smoothstep(eye.distanceTo(_p), ...CABIN_SHADOWS);
      _m.scale(_s.set(CABIN.W * 1.8, h, CABIN.L * 1.8).multiplyScalar(size));
      _m.setPosition(_at.x, _at.y - CABIN.TOP - h / 2, _at.z);
      shadows.setMatrixAt(i, _m);
    }
    for (const mesh of [cabins, panes, shadows]) {
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  return {
    ...{line, snow, lights, update, forEachPart},
    ...{clearTheWay, boardCabin, moveCabin},
  };
}

/** This world's cable cars, the Great Peak's first: [{line (cable-logic.js),
 *  snow, lights, clearTheWay(skier), boardCabin(up), moveCabin(...)}]. */
export const cableCars =
  ChillFlightLogic.SHOW_OBJECTS !== false && params.get('cable') !== '0'
    ? ChillFlightLogic.cableLines().map(cableCar)
    : [];

/** Calls fn(key, x, y, z, radius) for each cabin and tower in reach of
 *  (x, z), for bumps (bumps.js). */
export function forEachCablePart(x, z, fn) {
  for (const car of cableCars) car.forEachPart(x, z, fn);
}

/** Called once per frame while flying (not while paused). */
export function updateCableCar(delta) {
  if (state.isPaused) return;
  for (const car of cableCars) car.update(delta);
}
