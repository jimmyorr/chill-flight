// --- THE SNOW ON THE SKI RUN ---
// The run's jumps (ski-jumps.js) as they're seen: heaps of snow laid over the
// land, with a pennant either side of each lip, and the ground with them on
// it, for whoever skis there (cable-car.js, ski.js).
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {scene} from './scene.js';
import {boatMat} from './boat-models.js';
import {getElevation} from './terrain-geometry.js';
import {drawnGroundHeight} from './terrain-chunks.js';
import {onTopOfSnow} from './tire-tracks.js';
import {Builder} from './rail-models.js';
import {box} from './ferry-models.js';
import {runAt} from './cable-logic.js';
import {newBendy} from './ski-wreck-logic.js';
import {JUMP, jumpHeight, jumpsAt, jumpsOn} from './ski-jumps.js';

const SNOW = new THREE.Color(0xdadbe8);
const LINE = new THREE.Color(0x3f7fe0); // sprayed across the lip, as they do
// The grid each is drawn on: along it, and across
const ALONG = [
  -1.02, -0.86, -0.7, -0.55, -0.42, -0.3, -0.2, -0.11, -0.1, -0.04, -0.039, 0,
  0.6, 1.1,
];
const ACROSS = [-1.03, -0.86, -0.68, -0.4, 0, 0.4, 0.68, 0.86, 1.03];
const EACH = ALONG.length * ACROSS.length;

function pennant() {
  const b = new Builder();
  box(b, -0.17, 0.17, -3, 10.2, -0.17, 0.17, 0x5f3d29);
  for (const toward of [false, true]) {
    b.quad(
      [0, 10, 0],
      [0, 7, 0],
      [0, 8.5, 5],
      [0, 8.5, 5],
      0xff7a1f,
      [-5, 8, 0],
      toward
    );
  }
  return b.geometry();
}

let flag; // (the same on every run)

/** The snow on a cable car's run: {meshes, ground(x, z), update(delta)}. */
export function snowOn(line) {
  const jumps = jumpsOn(line, ChillFlightLogic.WORLD_SEED, getElevation);
  const count = jumps.length * EACH;
  const g = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const color = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  g.setAttribute('position', position);
  g.setAttribute('color', color);
  const index = [];
  const rise = new Float32Array(count); // over the land
  const flagSlot = [];
  let resortCount = 0;
  const at = {};
  const shade = new THREE.Color();
  const bounds = new THREE.Box3();
  const pt = new THREE.Vector3();
  let i = 0;
  for (const jump of jumps) {
    flagSlot.push(jump.natural ? -1 : resortCount++);
    const long = jump.long ?? JUMP.LONG;
    const drop = jump.drop ?? JUMP.DROP;
    const half = jump.half ?? JUMP.HALF;
    for (const a of ALONG) {
      const along = a < 0 ? a * long : a * drop;
      for (const c of ACROSS) {
        const aside = c * half;
        if (jump.natural) {
          at.x = jump.x + jump.dx * along + jump.dz * aside;
          at.z = jump.z + jump.dz * along - jump.dx * aside;
        } else {
          runAt(line, jump.down + along, jump.off + aside, at);
        }
        const h = jumpHeight(jump, along, aside);
        // (its edges a little under the snow around)
        rise[i] = h > 0.01 ? h + 0.1 : -0.6;
        position.setXYZ(i, at.x, 0, at.z);
        bounds.expandByPoint(pt.set(at.x, line.y0, at.z));
        bounds.expandByPoint(pt.set(at.x, line.y1, at.z));
        const dyed =
          !jump.natural && a >= -0.1 && a <= -0.04 && Math.abs(c) < 0.8;
        shade.copy(dyed ? LINE : SNOW);
        color.setXYZ(i, shade.r, shade.g, shade.b);
        i++;
      }
    }
  }
  const w = ACROSS.length;
  for (let j = 0; j < jumps.length; j++) {
    for (let a = 0; a < ALONG.length - 1; a++) {
      for (let c = 0; c < w - 1; c++) {
        const p = j * EACH + a * w + c;
        index.push(p, p + w, p + 1, p + 1, p + w, p + w + 1);
      }
    }
  }
  g.setIndex(index);
  const middle = runAt(line, line.length / 2, 0);
  const sphere = new THREE.Sphere(
    new THREE.Vector3(middle.x, (line.y0 + line.y1) / 2, middle.z),
    line.length
  );
  if (!bounds.isEmpty()) {
    bounds.getBoundingSphere(sphere);
    sphere.radius += 80;
  }
  g.boundingSphere = sphere;
  const heaps = new THREE.Mesh(g, boatMat);
  heaps.name = 'ski-jumps';
  const flags =
    resortCount > 0
      ? new THREE.InstancedMesh((flag ??= pennant()), boatMat, resortCount * 2)
      : null;
  if (flags) flags.boundingSphere = sphere;
  const meshes = flags ? [heaps, flags] : [heaps];
  for (const mesh of meshes) {
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.visible = false;
    mesh.userData.rail = true; // (drawn once while loading: train.js)
    mesh.userData.skipWaterReflection = true;
    scene.add(mesh);
  }

  const m = new THREE.Matrix4();
  // The pennants' poles, which give when you ski into them (ski-wreck.js)
  const poles = [];
  const turn = new THREE.Quaternion();
  const over = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const UP = new THREE.Vector3(0, 1, 0);
  function standPole(pole) {
    turn.setFromAxisAngle(UP, pole.yaw);
    over.setFromAxisAngle(axis.set(pole.uz, 0, -pole.ux), pole.angle);
    m.compose(pt.set(pole.a.x, pole.y, pole.a.z), over.multiply(turn), one);
    flags.setMatrixAt(pole.slot, m);
    flags.instanceMatrix.needsUpdate = true;
  }
  let next = 0;
  const last = []; // the heights each was laid at, added up
  // On to the land as it's drawn, which gets finer as you come nearer
  function layOne(j) {
    let sum = 0;
    for (let k = j * EACH; k < (j + 1) * EACH; k++) {
      const y = drawnGroundHeight(position.getX(k), position.getZ(k));
      position.setY(k, y + rise[k]);
      sum += y;
    }
    if (sum === last[j]) return;
    last[j] = sum;
    position.needsUpdate = true;
    g.computeVertexNormals();
    const slot = flagSlot[j];
    if (flags && slot >= 0) {
      const jump = jumps[j];
      for (const side of [0, 1]) {
        const off = jump.off + (side ? 1 : -1) * (JUMP.HALF + 1);
        runAt(line, jump.down, off, at);
        const n = slot * 2 + side;
        const foot = {x: at.x, z: at.z};
        const pole = (poles[n] ??= Object.assign(newBendy(foot, foot, 0, 10), {
          slot: n,
          yaw: line.yaw + (side ? 0.5 : -0.5) + Math.PI / 2,
          bend: standPole,
        }));
        pole.y = drawnGroundHeight(at.x, at.z);
        standPole(pole);
      }
    }
  }

  const add = (x, z) => jumpsAt(line, jumps, x, z);
  onTopOfSnow(add);
  return {
    meshes,
    jumps,
    poles,
    ground: (x, z) => drawnGroundHeight(x, z) + add(x, z),
    /** Called each frame while it's in sight: a jump each time. */
    update() {
      if (!jumps.length) return;
      layOne(next);
      next = (next + 1) % jumps.length;
    },
    lay() {
      jumps.forEach((jump, j) => layOne(j));
    },
  };
}
