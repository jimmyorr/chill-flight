// Draws only the props on screen out of each tile of them. A tile is one draw
// call covering a few square kilometres, so with whole tiles four fifths of
// the triangles drawn stood just outside the view, more on an upright phone.
// Each tile's mesh keeps the list of everything in it (userData.all) and
// draws the ones inside a wedge a bit wider than the view, seen from above
// (so the water's mirror image, which looks up from below, shares it). The
// list is only gone through again once the view nears the edge of that wedge.
import * as THREE from 'three';

const TURN_MARGIN = 0.26; // radians the view can turn, each way
const MOVE_NEAR = 120; // units it can move, for tiles near the camera
const MOVE_FAR = 500; // and for tiles past FAR_FROM
const FAR_FROM = 3000;
const REFRESH_AFTER = 1200; // units flown before what's now behind is dropped
const WIDEST = 1.4; // a wedge wider than this (looking down) trims nothing
const MIN_TRIANGLES = 1000; // tiles with fewer than this are drawn whole
const EARLY_PER_FRAME = 4; // tiles done ahead of time, to spread the work

const _corner = new THREE.Vector3();
const _forward = new THREE.Vector3();

// The view from above: where from, which way (yaw) and how far to each side
export function viewWedge(camera, out) {
  const e = camera.projectionMatrix.elements;
  out.x = camera.matrixWorld.elements[12];
  out.z = camera.matrixWorld.elements[14];
  _forward.set(0, 0, -1).transformDirection(camera.matrixWorld);
  out.yaw = Math.atan2(_forward.z, _forward.x);
  out.half = 0;
  if (Math.hypot(_forward.x, _forward.z) < 0.1) out.half = Infinity;
  for (let i = 0; i < 4; i++) {
    _corner
      .set((i & 1 ? 1 : -1) / e[0], (i & 2 ? 1 : -1) / e[5], -1)
      .transformDirection(camera.matrixWorld);
    const side = angleBetween(Math.atan2(_corner.z, _corner.x), out.yaw);
    out.half = Math.max(out.half, side);
  }
  if (out.half > WIDEST) out.half = Infinity;
  return out;
}

function angleBetween(a, b) {
  const d = Math.abs(a - b) % (2 * Math.PI);
  return d > Math.PI ? 2 * Math.PI - d : d;
}

// Room for a tile's full list of `capacity` instances
export function keepFullList(mesh, capacity, useColor) {
  mesh.userData.all = {
    matrices: new Float32Array(capacity * 16),
    colors: useColor ? new Float32Array(capacity * 3) : null,
    count: 0,
    sphere: new THREE.Sphere(), // round all of them
    reach: 0, // how far one can stick out from its spot
    size: 0, // the biggest one, across
    from: null, // the nearest one's distance from here (scene-culling.js)
    distance: 0,
    wedge: null, // what's drawn covers this much (null: not worked out)
    move: 0,
  };
}

function markUpdated(attribute, length) {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, length);
  attribute.needsUpdate = true;
}

// Draws the tile's whole list
export function showAll(mesh) {
  const {all} = mesh.userData;
  mesh.instanceMatrix.array.set(all.matrices.subarray(0, all.count * 16));
  markUpdated(mesh.instanceMatrix, all.count * 16);
  if (all.colors) {
    mesh.instanceColor.array.set(all.colors.subarray(0, all.count * 3));
    markUpdated(mesh.instanceColor, all.count * 3);
  }
  mesh.count = all.count;
  mesh.boundingSphere.copy(all.sphere);
  all.wedge = null;
}

// One of the tile's props is gone (hideInstance)
export function removeFromTile(mesh, slot) {
  const {all} = mesh.userData;
  all.matrices.fill(0, slot * 16, slot * 16 + 16);
  if (mesh.count === all.count) {
    mesh.instanceMatrix.array.fill(0, slot * 16, slot * 16 + 16);
    mesh.instanceMatrix.addUpdateRange(slot * 16, 16);
    mesh.instanceMatrix.needsUpdate = true;
  } else all.wedge = null;
}

function trimTile(mesh, view) {
  const {all} = mesh.userData;
  const half = view.half + TURN_MARGIN;
  all.wedge ??= {x: 0, z: 0, yaw: 0, half: 0, ax: 0, az: 0, bx: 0, bz: 0};
  all.wedge.x = view.x;
  all.wedge.z = view.z;
  all.wedge.yaw = view.yaw;
  if (half > Math.PI / 2) {
    if (mesh.count !== all.count) {
      const {wedge} = all;
      showAll(mesh);
      all.wedge = wedge;
    }
    all.wedge.half = Infinity;
    return;
  }
  all.wedge.half = half;
  // Inward normals of the wedge's two sides
  const ax = -Math.sin(view.yaw - half);
  const az = Math.cos(view.yaw - half);
  const bx = Math.sin(view.yaw + half);
  const bz = -Math.cos(view.yaw + half);
  all.wedge.ax = ax;
  all.wedge.az = az;
  all.wedge.bx = bx;
  all.wedge.bz = bz;
  const pad = -(all.reach + all.move);
  const from = all.matrices;
  const to = mesh.instanceMatrix.array;
  const colorTo = mesh.instanceColor?.array;
  let n = 0;
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0, o = 0; i < all.count; i++, o += 16) {
    if (from[o + 15] === 0) continue;
    const x = from[o + 12];
    const z = from[o + 14];
    const dx = x - view.x;
    const dz = z - view.z;
    if (dx * ax + dz * az < pad || dx * bx + dz * bz < pad) continue;
    const y = from[o + 13];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    const t = n * 16;
    for (let k = 0; k < 16; k++) to[t + k] = from[o + k];
    if (all.colors) {
      colorTo[n * 3] = all.colors[i * 3];
      colorTo[n * 3 + 1] = all.colors[i * 3 + 1];
      colorTo[n * 3 + 2] = all.colors[i * 3 + 2];
    }
    n++;
  }
  mesh.count = n;
  if (n === 0) {
    mesh.boundingSphere.center.set(0, -1e9, 0); // never in view
    mesh.boundingSphere.radius = 0;
    return;
  }
  mesh.boundingSphere.center
    .set(minX + maxX, minY + maxY, minZ + maxZ)
    .multiplyScalar(0.5);
  mesh.boundingSphere.radius =
    Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) / 2 + all.reach;
  markUpdated(mesh.instanceMatrix, n * 16);
  if (all.colors) markUpdated(mesh.instanceColor, n * 3);
}

const _view = {x: 0, z: 0, yaw: 0, half: 0};

// Makes every tile that may be in the camera's view draw what's in it. Call
// before anything is drawn with it. `everything` draws whole tiles (in VR,
// whose headset sees wider than the camera says).
export function trimToView(camera, types, everything = false) {
  camera.updateMatrixWorld();
  viewWedge(camera, _view);
  if (everything) _view.half = Infinity;
  const {x, z, yaw, half} = _view;
  const open = half === Infinity;
  const ax = -Math.sin(yaw - half);
  const az = Math.cos(yaw - half);
  const bx = Math.sin(yaw + half);
  const bz = -Math.cos(yaw + half);
  let early = EARLY_PER_FRAME;
  for (const {tiles} of types.values()) {
    for (const mesh of tiles.values()) {
      const {all} = mesh.userData;
      const {geometry} = mesh;
      if (!all || all.count === 0) continue;
      const corners =
        geometry.index?.count ?? geometry.attributes.position.count;
      if (corners * all.count < MIN_TRIANGLES * 3) continue;
      const {center, radius} = all.sphere;
      const dx = center.x - x;
      const dz = center.z - z;
      if (
        !open &&
        (dx * ax + dz * az < -radius || dx * bx + dz * bz < -radius)
      ) {
        continue; // none of it is in view
      }
      const {wedge} = all;
      if (wedge) {
        if (wedge.half === Infinity) {
          if (open || early <= 0) continue;
          early--;
        } else if (!open) {
          // How far the view has come out of the wedge's sides (flying
          // straight ahead it stays inside)
          const mx = x - wedge.x;
          const mz = z - wedge.z;
          const out =
            -Math.min(
              mx * wedge.ax + mz * wedge.az,
              mx * wedge.bx + mz * wedge.bz
            ) / all.move;
          const spare = wedge.half - half - angleBetween(yaw, wedge.yaw);
          if (out <= 1 && spare >= 0) {
            if (early <= 0) continue;
            const fresh =
              out < 0.6 &&
              spare > TURN_MARGIN * 0.4 &&
              Math.abs(mx) + Math.abs(mz) < REFRESH_AFTER;
            if (fresh) continue;
            early--;
          }
        }
      }
      all.move = Math.hypot(dx, dz) - radius > FAR_FROM ? MOVE_FAR : MOVE_NEAR;
      trimTile(mesh, _view);
    }
  }
}
