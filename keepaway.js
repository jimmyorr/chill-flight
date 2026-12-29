// --- KEEPAWAY: THE STAR ---
// The golden star everyone's after (keepaway-logic.js has the rules,
// multiplayer.js runs the game): big and slowly turning where it hangs, and
// small, in tow behind whoever has it, leaving a trail of gold sparks to
// follow.
import * as THREE from 'three';
import {scene} from './scene.js';
import {propPuffs, sparkBurst} from './particles.js';

const GOLD = new THREE.Color(0xffc23d);
const PALE = new THREE.Color(0xfff1b8);
// Its size (units, middle to tip), hanging and in tow
const FREE_SIZE = 15;
const HELD_SIZE = 5;
const OWN_SIZE = 2.4;
// Seconds between two puffs of its trail
const TRAIL_EVERY = 0.05;

// A five-pointed star, thick in the middle, 1 from its middle to a tip
function starGeometry() {
  const rim = [];
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2 + Math.PI / 2;
    const r = k % 2 ? 0.48 : 1;
    rim.push([Math.cos(a) * r, Math.sin(a) * r, 0]);
  }
  const pos = [];
  for (const side of [1, -1]) {
    for (let k = 0; k < 10; k++) {
      const a = rim[k];
      const b = rim[(k + 1) % 10];
      const [p, q] = side > 0 ? [a, b] : [b, a];
      pos.push(0, 0, 0.34 * side, ...p, ...q);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

/** The star, `size` from its middle to a tip (also on the model debug page). */
export function buildStar(size = 1) {
  const mesh = new THREE.Mesh(
    starGeometry(),
    new THREE.MeshLambertMaterial({
      color: GOLD,
      emissive: 0xa86a00,
      flatShading: true,
      // Seen through haze from across the arena, as a race's next gate is
      fog: false,
    })
  );
  mesh.scale.setScalar(size);
  return mesh;
}

let mesh = null;
let turn = 0;
let trailDue = 0;

/**
 * Places the star for this frame at (x, y, z), `held` in tow or not, smaller
 * for this player's `own`.
 */
export function showStar(x, y, z, held, delta, own = false) {
  if (!mesh) {
    mesh = buildStar();
    mesh.name = 'keepaway-star';
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
  turn += delta * (held ? 3.2 : 1.1);
  mesh.visible = true;
  mesh.position.set(x, held ? y : y + Math.sin(turn * 1.4) * 3, z);
  mesh.rotation.y = turn;
  mesh.scale.setScalar(own ? OWN_SIZE : held ? HELD_SIZE : FREE_SIZE);
  // One's own trail would only be in the way
  if (!held || own) return;
  trailDue -= delta;
  if (trailDue > 0) return;
  trailDue = TRAIL_EVERY;
  propPuffs(x, y, z, 1, 1, GOLD, 1, 5, 1);
}

/** Taken, or let go: a burst of gold there. */
export function starBurst(x, y, z) {
  sparkBurst(x, y, z, 34, GOLD, PALE, 30, -25, 1.8);
}

/** Takes the star away (the game over). */
export function hideStar() {
  if (mesh) mesh.visible = false;
}
