// --- LIGHTS ON THE SKI RUN ---
// After dark, lamps down both sides of the run (cable-car.js) light the snow.
// None of it is a real light: each has a soft pool of light laid over the
// snow and a glow round it, all drawn with one small shader.
import * as THREE from 'three';
import {scene} from './scene.js';
import {camera} from './sky.js';
import {boatMat} from './boat-models.js';
import {Builder} from './rail-models.js';
import {beam} from './cable-models.js';
import {box} from './ferry-models.js';
import {runLamps} from './round-logic.js';

const LAMP = {
  BULB: [4.2, 14.2], // over the run from the post, and up
  POOL: 60, // its light's radius on the snow
};
const POOL_CELLS = 14; // of that, across, following the ground
const AMBER = [1, 0.7, 0.3];
const GLOW = 9; // units
// The posts shrink away over this: any further and they're thinner than a
// pixel, and break up into dots
const POSTS_FAR = [800, 1300];
const POOLS_FAR = [1900, 2600]; // units over which the light on snow fades
const CLOSE = 320;
const GLOWS_FAR = [5500, 8000];

/** A lamp's post, its foot at 0 and its arm to +x, and its bulb. */
export function lampModel() {
  const POST = 0x3d4150;
  const post = new Builder();
  const bulb = new Builder();
  const [x, y] = LAMP.BULB;
  beam(post, [0, -5, 0], [0, 15.4, 0], 0.5, POST);
  beam(post, [0, 15.2, 0], [x, 15.9, 0], 0.36, POST);
  beam(post, [0, 12.6, 0], [x * 0.5, 15.5, 0], 0.26, POST);
  box(post, x - 1, x + 1, y + 0.75, y + 1.3, -1, 1, POST);
  box(post, x - 0.6, x + 0.6, y + 1.3, y + 1.8, -0.6, 0.6, POST);
  // (snow on top of both)
  box(post, x - 0.9, x + 0.9, y + 1.3, y + 1.55, -0.9, 0.9, 0xf4f7ff);
  box(post, -0.4, 0.4, 15.4, 15.8, -0.4, 0.4, 0xf4f7ff);
  box(bulb, x - 0.65, x + 0.65, y - 0.7, y + 0.75, -0.65, 0.65, 0xffe3a3);
  return {post: post.geometry(), bulb: bulb.geometry()};
}

const uniforms = (far, core) => ({
  uBright: {value: 0},
  uCore: {value: core}, // how much brighter its very middle is
  uFar: {value: new THREE.Vector2(...far)},
});
const glowMat = (far, core) => {
  const isPool = core === 0;
  return new THREE.ShaderMaterial({
    uniforms: uniforms(far, core),
    transparent: true,
    depthWrite: false,
    // Snow pools face strictly upward (+Y) with polygonOffset so they hug the
    // snow without z-fighting or hovering over crests; bulb halos face the eye
    side: isPool ? THREE.FrontSide : THREE.DoubleSide,
    forceSinglePass: !isPool,
    polygonOffset: isPool,
    polygonOffsetFactor: isPool ? -2 : 0,
    polygonOffsetUnits: isPool ? -4 : 0,
    // (added on, leaving the art style's alpha as it is)
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */ `
      attribute vec2 at; // -1 to 1 across it
      attribute vec3 tint;
      uniform vec2 uFar;
      uniform float uBright;
      varying vec2 vAt;
      varying vec3 vTint;
      void main() {
        vAt = at;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vTint = tint * uBright * (1.0 - smoothstep(uFar.x, uFar.y, -mv.z));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uCore;
      varying vec2 vAt;
      varying vec3 vTint;
      void main() {
        float d = max(0.0, 1.0 - dot(vAt, vAt));
        gl_FragColor = vec4(vTint * (d * d + uCore * pow(d, 24.0)), 1.0);
      }`,
  });
};

/**
 * Lays the `n`th of a mesh of one-celled squares round p, facing the camera
 * (`right` and `up` are its axes): `size` across, never smaller than a spark.
 */
export function glowAt(mesh, n, p, size, right, up) {
  const {position} = mesh.geometry.attributes;
  const far = Number.isNaN(p.y) ? 0 : camera.position.distanceTo(p);
  const s = far && size && Math.max(size, far * 0.0045);
  for (let k = 0; k < 4; k++) {
    const a = (k % 2 ? 1 : -1) * s;
    const b = (k > 1 ? 1 : -1) * s;
    position.setXYZ(
      n * 4 + k,
      p.x + right.x * a + up.x * b,
      (s && p.y) + right.y * a + up.y * b,
      p.z + right.z * a + up.z * b
    );
  }
}

/** Colours the `n`th square. */
export function tintSquare({mesh, each}, n, [r, g, b], bright) {
  const {tint} = mesh.geometry.attributes;
  for (let k = n * each; k < (n + 1) * each; k++) {
    tint.setXYZ(k, r * bright, g * bright, b * bright);
  }
}

// A mesh of squares of `cells` by `cells`, `count` of them
export function squares(count, cells, far, core) {
  const row = cells + 1;
  const each = row * row;
  const g = new THREE.BufferGeometry();
  const attribute = (size) =>
    new THREE.BufferAttribute(new Float32Array(count * each * size), size);
  g.setAttribute('position', attribute(3));
  g.setAttribute('at', attribute(2));
  g.setAttribute('tint', attribute(3));
  const index = [];
  for (let n = 0; n < count; n++) {
    for (let j = 0; j < row; j++) {
      for (let i = 0; i < row; i++) {
        const p = n * each + j * row + i;
        g.attributes.at.setXY(p, (i / cells) * 2 - 1, (j / cells) * 2 - 1);
        if (i < cells && j < cells) {
          index.push(p, p + row, p + 1, p + 1, p + row, p + row + 1);
        }
      }
    }
  }
  g.setIndex(index);
  const mesh = new THREE.Mesh(g, glowMat(far, core));
  mesh.renderOrder = 4;
  return {mesh, each, row};
}

let models; // (the same on every run)

/**
 * The lamps on a cable car's run: {lamps, meshes, lay(), update(dark, near)}.
 * ground(x, z) is the snow's height (ski-snow.js); dark: 0 by day to 1; near:
 * whether to draw more than the glows.
 */
export function lightsOn(line, ground) {
  const lamps = runLamps(line);
  if (!lamps.length) return {lamps, meshes: [], lay() {}, update() {}};
  const sphere = new THREE.Sphere().setFromPoints(
    lamps.flatMap(({x, z}) =>
      [line.y0, line.y1].map((y) => new THREE.Vector3(x, y, z))
    )
  );
  sphere.radius += LAMP.POOL + 20;
  const add = (mesh) => {
    mesh.boundingSphere = sphere;
    if (!mesh.isInstancedMesh) mesh.geometry.boundingSphere = sphere;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    mesh.userData.rail = true; // (drawn once while loading: train.js)
    mesh.userData.skipWaterReflection = true;
    scene.add(mesh);
    return mesh;
  };
  models ??= {
    ...lampModel(),
    bright: new THREE.MeshBasicMaterial({vertexColors: true}),
  };
  const {bright} = models;
  const posts = add(
    new THREE.InstancedMesh(models.post, boatMat, lamps.length)
  );
  const bulbs = add(new THREE.InstancedMesh(models.bulb, bright, lamps.length));
  const pools = squares(lamps.length, POOL_CELLS, POOLS_FAR, 0);
  const glows = squares(lamps.length, 1, GLOWS_FAR, 0.9);
  add(pools.mesh).name = 'ski-lamp-light';
  add(glows.mesh);

  const m = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  lamps.forEach((lamp, n) => {
    // The way its arm points, over the run
    lamp.yaw = Math.atan2(-(lamp.tz - lamp.z), lamp.tx - lamp.x);
    lamp.bulb = new THREE.Vector3(
      lamp.x + Math.cos(lamp.yaw) * LAMP.BULB[0],
      NaN,
      lamp.z - Math.sin(lamp.yaw) * LAMP.BULB[0]
    );
    // (the light falls a little further over the run)
    lamp.px = lamp.x + Math.cos(lamp.yaw) * 14;
    lamp.pz = lamp.z - Math.sin(lamp.yaw) * 14;
    tintSquare(pools, n, AMBER, 0.42);
    tintSquare(glows, n, AMBER, 0.75);
  });

  // How much higher the light has to lie at a corner of its squares, the `i`th
  // of a row with `step` between them, to clear a brow in the snow that comes
  // between two corners
  const heights = new Float32Array(pools.each);
  const bend = (k, i, step) =>
    i > 0 && i < POOL_CELLS
      ? Math.max(0, 2 * heights[k] - heights[k - step] - heights[k + step])
      : 0;
  const brow = (k, i, step) =>
    (bend(k, i, step) +
      Math.max(bend(k - step, i - 1, step), bend(k + step, i + 1, step))) /
    4;

  // A lamp and its light on to the snow as it's drawn
  function lay(n) {
    const lamp = lamps[n];
    const y = ground(lamp.x, lamp.z);
    lamp.bulb.y = y + LAMP.BULB[1];
    const {x, z} = camera.position;
    const far = Math.hypot(lamp.x - x, y - camera.position.y, lamp.z - z);
    const size = 1 - THREE.MathUtils.smoothstep(far, ...POSTS_FAR);
    m.makeRotationY(lamp.yaw).scale(scale.setScalar(size));
    m.setPosition(lamp.x, y, lamp.z);
    posts.setMatrixAt(n, m);
    bulbs.setMatrixAt(n, m);
    posts.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    const {position} = pools.mesh.geometry.attributes;
    const {row} = pools;
    for (let k = 0; k < pools.each; k++) {
      const i = k % row;
      const j = (k - i) / row;
      const x = lamp.px + ((i / POOL_CELLS) * 2 - 1) * LAMP.POOL;
      const z = lamp.pz + ((j / POOL_CELLS) * 2 - 1) * LAMP.POOL;
      heights[k] = ground(x, z);
      position.setXYZ(n * pools.each + k, x, 0, z);
    }
    for (let k = 0; k < pools.each; k++) {
      const i = k % row;
      const over = Math.min(
        0.35,
        (brow(k, i, 1) + brow(k, (k - i) / row, row)) * 0.25
      );
      position.setY(n * pools.each + k, heights[k] + 0.14 + over);
    }
    position.needsUpdate = true;
  }

  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  let next = 0;
  let close = 0;
  return {
    lamps,
    meshes: [posts, bulbs, pools.mesh, glows.mesh],
    /** All the lamps at once, for behind the curtain. */
    lay() {
      for (let n = 0; n < lamps.length; n++) lay(n);
    },
    update(dark, near) {
      posts.visible = bulbs.visible = near;
      // One lamp a frame, for when the land's detail changes
      // (and one of those close by, whose snow you'd see it on)
      if (near || dark > 0) {
        lay(next);
        next = (next + 1) % lamps.length;
        const {x, z} = camera.position;
        for (let k = 1; k <= lamps.length; k++) {
          const n = (close + k) % lamps.length;
          if (Math.hypot(lamps[n].x - x, lamps[n].z - z) > CLOSE) continue;
          lay((close = n));
          break;
        }
      }
      const lit = dark > 0.01;
      pools.mesh.visible = lit && near;
      glows.mesh.visible = lit;
      if (!lit) return;
      pools.mesh.material.uniforms.uBright.value = dark;
      glows.mesh.material.uniforms.uBright.value = dark;
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1);
      lamps.forEach((lamp, n) =>
        glowAt(glows.mesh, n, lamp.bulb, GLOW, right, up)
      );
      glows.mesh.geometry.attributes.position.needsUpdate = true;
    },
  };
}
