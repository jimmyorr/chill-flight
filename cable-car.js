// --- THE CABLE CAR ---
// Red cabins going round on a rope from a valley up to a lodge by the summit
// of a snowy mountain: a different one in each day's world (cable-logic.js
// finds it; cable-models.js has the models), and more on the other mountains
// (peak-logic.js), each with a run beside it. The ropes, towers and stations
// are one mesh, the cabins another, and all their windows and bulbs, lit
// after dark, two more. Skiers carve down the ridge beside it from the lodge,
// a few of them through the slalom gates, throwing up snow in the turns, by
// day and, under the run's lamps (ski-lights.js), after dark. It's scenery, so
// each screen has its own. ?cable=0 leaves it out.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {state} from './state.js';
import {scene} from './scene.js';
import {createMaterial, terrainUniforms} from './constants.js';
import {getCameraWorldPosition} from './sky.js';
import {
  getElevation,
  houseWindowGlow,
  houseWindowMat,
  useInstancedDepthMaterial,
} from './terrain-geometry.js';
import {globalInstancer} from './terrain-chunks.js';
import {boatMat} from './boat-models.js';
import {CABLE, RUN, cabinAt, runLength} from './cable-logic.js';
import {moveSkier, newcomer} from './ski-crowd.js';
import {newBendy} from './ski-wreck-logic.js';
import {branchSigns} from './branch-logic.js';
import {forkSign, wayRoundLength} from './round-logic.js';
import {
  CABIN,
  backcountryCairnModel,
  backcountryHutModel,
  cabinModel,
  forkSignModel,
  gatesModel,
  lineModel,
  shadowBoxes,
  skierModel,
} from './cable-models.js';
import {puffGeometry} from './rail-models.js';
import {snowPuff} from './particles.js';
import {backcountryLandmarks} from './ski-jumps.js';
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
const FEW = 4; // on a wild mountain, down the middle, clear of its trees
const RACERS = 7; // of them, on the slalom course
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
  // Its run's snow (ski-snow.js), and its lamps (ski-lights.js)
  const snow = snowOn(line);
  const lights = lightsOn(line, snow.ground);

  let still;
  let cabins;
  let panes;
  let shadows;
  let middle;
  let roam = line.length / 2; // how far from there anyone skis
  let gates;
  const bendy = []; // the gates, which give (ski-wreck.js)
  let sign;
  let signAt; // {x, z, yaw}, where two runs part
  let signs; // where the branches leave them
  let branchesAt = [];
  let hutMesh;
  let cairnMesh;
  const landmarkList = backcountryLandmarks(
    line,
    ChillFlightLogic.WORLD_SEED,
    getElevation,
    snow.jumps
  );
  let skiers;
  let spray;
  const crowd = line.wild ? FEW : SKIERS;
  const racers = line.wild ? 0 : RACERS;
  const people = []; // (ski-crowd.js)
  {
    middle = new THREE.Vector3(
      (line.x0 + line.x1) / 2,
      (line.y0 + line.y1) / 2,
      (line.z0 + line.z1) / 2
    );
    const reach = Math.hypot(line.length, line.y1 - line.y0) / 2 + 120;
    const sphere = new THREE.Sphere(middle, reach);
    let wide = sphere; // (of the skiers)
    if (line.round) {
      const {x, z} = line.round;
      x.forEach((x, i) => {
        roam = Math.max(roam, Math.hypot(x - middle.x, z[i] - middle.z));
      });
    }
    for (const p of [...landmarkList.huts, ...landmarkList.cairns]) {
      roam = Math.max(roam, Math.hypot(p.x - middle.x, p.z - middle.z) + 40);
    }
    if (roam > line.length / 2) {
      const high = Math.hypot(roam, line.y1 - line.y0) + 120;
      wide = new THREE.Sphere(middle, high);
    }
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
    if (racers) {
      gates = instances(gatesModel(line, getElevation), boatMat, 1);
      gates.setMatrixAt(0, _m.makeTranslation(line.x0, line.y0, line.z0));
      const {position} = gates.geometry.attributes;
      const upright = position.array.slice();
      for (const {from, count, feet, y} of gates.geometry.userData.gates) {
        bendy.push(
          Object.assign(newBendy(...feet, y, 6.4), {
            bend: (gate) => bendGate(gate, position, upright, from, count),
          })
        );
      }
    }
    if (line.round) {
      sign = instances(forkSignModel(line.wild), boatMat, 1);
      sign.setMatrixAt(0, _m.makeScale(0, 0, 0));
      signAt = forkSign(line);
      branchesAt = branchSigns(line);
      if (branchesAt.length) {
        // (plain wood, as on a wild mountain)
        signs = instances(forkSignModel(true), boatMat, branchesAt.length);
        signs.name = 'ski-branch-signs';
        branchesAt.forEach((at, i) => {
          signs.setMatrixAt(i, _m.makeScale(0, 0, 0));
        });
        signs.boundingSphere = wide;
      }
    }
    if (landmarkList.huts.length) {
      hutMesh = instances(
        (models.backcountryHut ??= backcountryHutModel()),
        boatMat,
        landmarkList.huts.length
      );
      hutMesh.name = 'ski-backcountry-huts';
      for (let i = 0; i < landmarkList.huts.length; i++) {
        hutMesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
      }
      hutMesh.boundingSphere = wide;
    }
    if (landmarkList.cairns.length) {
      cairnMesh = instances(
        line.wild
          ? (models.wildCairn ??= backcountryCairnModel(true))
          : (models.backcountryCairn ??= backcountryCairnModel()),
        boatMat,
        landmarkList.cairns.length
      );
      cairnMesh.name = 'ski-backcountry-cairns';
      for (let i = 0; i < landmarkList.cairns.length; i++) {
        cairnMesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
      }
      cairnMesh.boundingSphere = wide;
    }
    skiers = instances((models.skier ??= skierModel()), boatMat, crowd);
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
      crowd * PUFFS
    );
    spray.receiveShadow = false;
    const color = new THREE.Color();
    for (let i = 0; i < crowd; i++) {
      const roll = (k) => {
        const v = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453;
        return v - Math.floor(v);
      };
      skiers.setColorAt(i, color.set(JACKETS[Math.floor(roll(7) * 8)]));
      const racer = i < racers;
      // (every other one goes round the mountain, where there's a run for it)
      const round = !racer && !!line.round && i % 2 === 0;
      people.push(
        newcomer({
          round,
          down:
            ((i + roll(1) * 0.7) / (racer ? racers : crowd - racers)) *
            (round ? wayRoundLength(line) : runLength(line)),
          speed: racer ? 37 : 20 + roll(2) * 13,
          off: racer ? RUN.COURSE : line.wild ? 0 : -34 + roll(3) * 38,
          swing: racer ? RUN.SWING : 6 + roll(4) * 8,
          wave: racer ? RUN.GATES * 2 : 62 + roll(5) * 60,
          phase: racer ? 0 : roll(6) * 6,
        })
      );
    }
    for (const mesh of [skiers, spray]) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    for (const mesh of [
      ...still,
      cabins,
      panes,
      shadows,
      ...(gates ? [gates] : []),
      ...(sign ? [sign] : []),
    ]) {
      mesh.boundingSphere = sphere;
    }
    skiers.boundingSphere = spray.boundingSphere = wide;
    for (const mesh of [cabins, panes, shadows]) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
  }

  // A gate's corners, turned about its feet as far as it's bent
  function bendGate(gate, position, upright, from, count) {
    const {a, ux, uz, y, angle} = gate;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle) - 1;
    for (let i = from * 3; i < (from + count) * 3; i += 3) {
      const up = upright[i + 1] + line.y0 - y;
      const along =
        (upright[i] + line.x0 - a.x) * ux +
        (upright[i + 2] + line.z0 - a.z) * uz;
      const push = along * cos + up * sin;
      position.array[i] = upright[i] + ux * push;
      position.array[i + 1] = upright[i + 1] + up * cos - along * sin;
      position.array[i + 2] = upright[i + 2] + uz * push;
    }
    position.addUpdateRange(from * 3, count * 3);
    position.needsUpdate = true;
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

  // The skiers, each carving from side to side as they come down
  const _ski = new THREE.Matrix4();
  const _none = new THREE.Matrix4().makeScale(0, 0, 0);
  const _vel = {x: 0, y: 0, z: 0};
  function updateSkiers(delta, eye) {
    people.forEach((p, i) => {
      const {hard} = moveSkier(line, p, delta, snow.ground, you);
      // (leaning into the turn)
      _q.setFromEuler(_e.set(p.pitch, p.yaw, hard * 0.5, 'YXZ'));
      const size = p.end * BIG;
      _m.compose(_p.set(p.x, p.y + 0.1, p.z), _q, _s.setScalar(size));
      skiers.setMatrixAt(i, _m);
      const dist = Math.hypot(p.x - eye.x, p.z - eye.z);
      // Up close (skiing nearby or overhead in the cabin), emit the same soft
      // snowPuff spray as the player; far away keep the cheap 3-sphere proxy
      const farProxy = THREE.MathUtils.smoothstep(dist, 280, 380);
      if (dist < 300 && p.end > 0.25 && delta > 0) {
        const edge = Math.max(0, Math.abs(hard) - 0.28);
        p.sprayOwed = Math.min(
          4,
          (p.sprayOwed || 0) + delta * edge * 36 * p.end
        );
        if (p.sprayOwed >= 1) {
          const sin = Math.sin(p.yaw);
          const cos = Math.cos(p.yaw);
          const out = Math.sign(hard) || 1;
          while (p.sprayOwed >= 1) {
            p.sprayOwed -= 1;
            const back = 0.6 + Math.random() * 2.2;
            const side =
              out * (0.8 + Math.random() * 0.75) + (Math.random() - 0.5) * 0.8;
            const fast = 9 + Math.random() * 11 * edge;
            _vel.x = sin * p.speed * 0.42 + cos * out * fast;
            _vel.y = 2.8 + Math.random() * 6.5 * edge;
            _vel.z = cos * p.speed * 0.42 - sin * out * fast;
            snowPuff(
              p.x - sin * back + cos * side,
              p.y + 0.25,
              p.z - cos * back - sin * side,
              _vel,
              0.95 + edge * Math.random() * 1.75,
              0.35 + Math.random() * 0.38
            );
          }
        }
      }
      if (farProxy <= 0.001) {
        for (let k = 0; k < PUFFS; k++) spray.setMatrixAt(i * PUFFS + k, _none);
        return;
      }
      // Snow off the skis' tails (distant aerial view)
      const puff = Math.max(0, Math.abs(hard) - 0.4) * 3 * size * farProxy;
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

  // On the land as it's drawn, which gets finer as you come nearer
  let signY = NaN;
  function standSign() {
    const y = snow.ground(signAt.x, signAt.z);
    if (y === signY) return;
    signY = y;
    _m.makeRotationY(signAt.yaw).setPosition(signAt.x, y, signAt.z);
    if (signAt.broken) _m.makeScale(0, 0, 0);
    sign.setMatrixAt(0, _m);
    sign.instanceMatrix.needsUpdate = true;
  }

  let signsSum = NaN;
  function standBranchSigns() {
    const heights = branchesAt.map(({x, z}) => snow.ground(x, z));
    const sum = heights.reduce((a, b) => a + b, 0);
    if (sum === signsSum) return;
    signsSum = sum;
    branchesAt.forEach(({x, z, yaw, broken}, i) => {
      _m.makeRotationY(yaw).setPosition(x, heights[i], z);
      if (broken) _m.makeScale(0, 0, 0);
      signs.setMatrixAt(i, _m);
    });
    signs.instanceMatrix.needsUpdate = true;
  }

  // Takes a sign down, for its pieces to fly (ski-wreck.js), or puts it back
  function breakSign(at, broken) {
    at.broken = broken;
    signY = signsSum = NaN;
    if (at === signAt) standSign();
    else standBranchSigns();
  }

  let landmarkSum = NaN;
  function standLandmarks() {
    if (!hutMesh && !cairnMesh) return;
    let sum = 0;
    const hutY = landmarkList.huts.map((h) => {
      const y = snow.ground(h.x, h.z) + 0.8;
      sum += y;
      return y;
    });
    const cairnY = landmarkList.cairns.map((c) => {
      const y = snow.ground(c.x, c.z);
      sum += y;
      return y;
    });
    if (sum === landmarkSum) return;
    landmarkSum = sum;
    if (hutMesh) {
      landmarkList.huts.forEach((h, i) => {
        _m.makeRotationY(h.yaw).setPosition(h.x, hutY[i], h.z);
        hutMesh.setMatrixAt(i, _m);
      });
      hutMesh.instanceMatrix.needsUpdate = true;
    }
    if (cairnMesh) {
      landmarkList.cairns.forEach((c, i) => {
        _m.makeRotationY(c.yaw).setPosition(c.x, cairnY[i], c.z);
        cairnMesh.setMatrixAt(i, _m);
      });
      cairnMesh.instanceMatrix.needsUpdate = true;
    }
  }

  function update(delta) {
    turned += delta;
    if (yours < 0) gone = (gone + CABLE.SPEED * delta) % line.total;
    const eye = getCameraWorldPosition();
    const away = Math.hypot(middle.x - eye.x, middle.z - eye.z) - 60;
    const far = away - line.length / 2;
    const see = far < terrainUniforms.uRenderRadius.value;
    for (const mesh of [...still, cabins, panes]) mesh.visible = see;
    shadows.visible = see && far < SHADOWS_NEAR;
    const skiing = see && away - roam < SKIERS_NEAR;
    const dark = 1 - THREE.MathUtils.smoothstep(state.dayFactor, 0.3, 0.8);
    if (gates) gates.visible = skiing;
    for (const mesh of [skiers, spray, ...snow.meshes]) mesh.visible = skiing;
    if (sign) {
      sign.visible = skiing;
      if (skiing) standSign();
    }
    if (signs) {
      signs.visible = skiing;
      if (skiing) standBranchSigns();
    }
    if (hutMesh) hutMesh.visible = skiing;
    if (cairnMesh) cairnMesh.visible = skiing;
    if (skiing) standLandmarks();
    if (skiing) snow.update();
    if (skiing) updateSkiers(delta, eye);
    if (see) lights.update(dark, skiing);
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

  const landmarks = {
    huts: landmarkList.huts,
    cairns: landmarkList.cairns,
    lay: standLandmarks,
  };
  return {
    ...{line, snow, lights, signAt, branchesAt, landmarks, update, forEachPart},
    ...{clearTheWay, boardCabin, moveCabin, breakSign, bendy, people},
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
