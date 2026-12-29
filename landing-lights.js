// --- LIGHTS ROUND THE HANG GLIDERS' LANDING CIRCLE ---
// After dark the lamps on its poles come on, and each lights the painted ring
// below it, so the circle can be found and landed in by night. None of it is a
// real light: it's the ski lamps' glow and pool of light (ski-lights.js), with
// the shaders already compiled for those.
import * as THREE from 'three';
import {scene} from './scene.js';
import {camera} from './sky.js';
import {LANDING_CIRCLE} from './giant-logic.js';
import {LANDING_LAMPS} from './glider-models.js';
import {glowAt, squares, tintSquare} from './ski-lights.js';

const COLOR = {
  crest: [1, 0.7, 0.3],
  prism: [1, 0.5, 0.72],
  basalt: [0.4, 1, 0.72],
};
const POOL = 46; // the radius each lamp lights, and the middle's
const GLOW = 8;
// (seen from the launch deck, three kilometers off and more)
const POOLS_FAR = [4500, 6000];
const GLOWS_FAR = [6500, 9000];

const _right = new THREE.Vector3();
const _up = new THREE.Vector3();

/** The lights of a landing circle at {x, y, z}: {meshes, update(dark)}. */
export function landingLights({x, y, z}, style) {
  const count = LANDING_LAMPS.length;
  const color = COLOR[style] || COLOR.crest;
  const pools = squares(count + 1, 1, POOLS_FAR, 0);
  const glows = squares(count, 1, GLOWS_FAR, 0.9);
  const lamps = LANDING_LAMPS.map(
    ([lx, ly, lz]) => new THREE.Vector3(x + lx, y + ly, z + lz)
  );
  const {position} = pools.mesh.geometry.attributes;
  const pool = (n, px, pz, bright) => {
    for (let k = 0; k < 4; k++) {
      position.setXYZ(
        n * 4 + k,
        px + (k % 2 ? POOL : -POOL),
        y + 0.2,
        pz + (k > 1 ? POOL : -POOL)
      );
    }
    tintSquare(pools, n, color, bright);
  };
  LANDING_LAMPS.forEach(([lx, , lz], n) => {
    // (a little in from its pole, over the painted ring)
    pool(n, x + lx * 0.85, z + lz * 0.85, 0.34);
    tintSquare(glows, n, color, 0.8);
  });
  pool(count, x, z, 0.3);

  const meshes = [pools.mesh, glows.mesh];
  const around = new THREE.Sphere(
    new THREE.Vector3(x, y, z),
    LANDING_CIRCLE.OUT + POOL + 30
  );
  for (const mesh of meshes) {
    mesh.geometry.boundingSphere = around;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    mesh.userData.skipWaterReflection = true;
    scene.add(mesh);
  }
  return {
    meshes,
    /** dark: 0 by day (or out of sight) to 1 by night. */
    update(dark) {
      const lit = dark > 0.01;
      for (const mesh of meshes) {
        mesh.visible = lit;
        mesh.material.uniforms.uBright.value = dark;
      }
      if (!lit) return;
      _right.setFromMatrixColumn(camera.matrixWorld, 0);
      _up.setFromMatrixColumn(camera.matrixWorld, 1);
      lamps.forEach((p, n) => glowAt(glows.mesh, n, p, GLOW, _right, _up));
      glows.mesh.geometry.attributes.position.needsUpdate = true;
    },
    dispose() {
      for (const mesh of meshes) {
        scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
