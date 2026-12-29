// --- FOLLOW THE LEADER: SMOKE RINGS ---
// The leader's trail of rings in the world (follow-leader-logic.js has the
// rules; multiplayer.js lays them): solid rings in the leader's livery
// smoke colour, facing the way the leader flew, popping in as they're laid
// and shrinking away as they go. A ring this player has flown through
// shrinks away at once, so the next one to aim for stands out.
import * as THREE from 'three';
import {scene} from './scene.js';
import {getCameraWorldPosition} from './sky.js';
import {FOLLOW, ownRingSize} from './follow-leader-logic.js';

// A ring of radius 1, facing +z (scaled to the ring's size when drawn)
const ringGeo = new THREE.TorusGeometry(1, 0.085, 6, 40);
const ringMat = new THREE.MeshBasicMaterial({color: 0xffffff});
let mesh = null;
const POP_MS = 220;
const HIT_MS = 350;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1);
const _eye = new THREE.Vector3();
const _color = new THREE.Color();
const _white = new THREE.Color(0xffffff);

function ensureMesh() {
  if (mesh) return mesh;
  mesh = new THREE.InstancedMesh(ringGeo, ringMat, FOLLOW.MAX_RINGS);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.name = 'follow-rings';
  mesh.setColorAt(0, _color.set(0xffffff));
  scene.add(mesh);
  return mesh;
}

/**
 * Draws `rings` (Ribbon.rings) at time `now`: `color` the leader's smoke
 * colour (THREE.Color), `radius` the ring size, `up` how far over the
 * laid point its middle is (buggies), `mine` the id whose hits shrink a
 * ring away at once (this player's). `own` is where this player's vehicle
 * is while they lead, else null: their own rings keep clear of their view.
 */
export function drawRings(
  rings,
  now,
  color,
  radius,
  up = 0,
  mine = null,
  own = null
) {
  const m = ensureMesh();
  let camDist = 0;
  if (own) {
    getCameraWorldPosition(_eye);
    camDist = _eye.distanceTo(own);
  }
  let n = 0;
  for (const ring of rings) {
    const age = now - ring.at;
    let k = Math.min(1, age / POP_MS);
    k = Math.min(k, (FOLLOW.LINGER_MS - age) / FOLLOW.SHRINK_MS);
    if (mine && ring.hits.has(mine)) {
      ring.mineAt ??= now;
      k = Math.min(k, 1 - (now - ring.mineAt) / HIT_MS);
    }
    if (k <= 0.02) continue;
    _dir.set(ring.dx, ring.dy, ring.dz);
    _q.setFromUnitVectors(_z, _dir);
    _p.set(ring.x, ring.y + up, ring.z);
    let r = radius * (0.35 + 0.65 * k);
    if (own) {
      r *= ownRingSize(_eye.distanceTo(_p), camDist, radius);
      if (r <= 0.5) continue;
    }
    _s.set(r, r, r * (0.4 + 0.6 * k));
    _m.compose(_p, _q, _s);
    m.setMatrixAt(n, _m);
    // Faintly brighter for a ring laid in style
    _color.copy(color);
    if (ring.style > 0) _color.lerp(_white, 0.15 * ring.style);
    m.setColorAt(n, _color);
    n++;
    if (n >= FOLLOW.MAX_RINGS) break;
  }
  m.count = n;
  m.visible = n > 0;
  m.instanceMatrix.needsUpdate = true;
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
}
/** Hides the rings (no game on). */
export function hideRings() {
  if (!mesh) return;
  mesh.count = 0;
  mesh.visible = false;
}
