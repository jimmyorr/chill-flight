// Cheaper walks over the scene each frame. The world is a few thousand
// objects, and drawing it takes several walks over all of them (the water's
// mirror image, the main view and the shadow map), so:
// - updateSceneMatrices places every object once a frame, instead of
//   three.js doing it again for each walk, and leaves out what can't have
//   moved (map chunks and the shared props) or isn't shown;
// - hideUnseenChunks leaves whole map chunks out of a walk when neither the
//   camera nor the shadows can see them, instead of testing each object.
import * as THREE from 'three';
import {CHUNK_SIZE} from './constants.js';
import {chunks} from './terrain-geometry.js';

// Objects that have been placed at least once: a hidden one can wait until
// it's shown, but something shown mid-walk (a landmark's next level of
// detail) must not be at the world's origin for its first frame
const _placed = new WeakSet();

function placeObject(object, force) {
  if (!object.visible && _placed.has(object)) {
    if (force) object.matrixWorldNeedsUpdate = true;
    return;
  }
  if (object.matrixAutoUpdate) object.updateMatrix();
  if (object.matrixWorldNeedsUpdate || force) {
    if (object.matrixWorldAutoUpdate) {
      if (object.parent === null) object.matrixWorld.copy(object.matrix);
      else
        object.matrixWorld.multiplyMatrices(
          object.parent.matrixWorld,
          object.matrix
        );
    }
    object.matrixWorldNeedsUpdate = false;
    force = true;
  }
  if (!object.visible) _placed.add(object);
  const children = object.children;
  for (let i = 0, n = children.length; i < n; i++) {
    placeObject(children[i], force);
  }
}

// Updates the world matrices of everything in the scene that may have moved
// (the scene itself stays at the origin). Groups marked
// userData.staticMatrices are skipped: they're placed when they're built.
export function updateSceneMatrices(scene) {
  const children = scene.children;
  for (let i = 0, n = children.length; i < n; i++) {
    const child = children[i];
    if (child.userData.staticMatrices) continue;
    // An object with its own matrix (a tumbling piece of a plane) may have
    // had it rewritten without a flag
    placeObject(child, !child.matrixAutoUpdate);
  }
}

// Runs draw() with the scene's matrices already updated, so three.js
// doesn't redo them in each render call. In VR the headset moves the camera
// rig as it renders, so it's left to three.js there.
export function withSceneMatrices(scene, renderer, draw) {
  if (renderer.xr.isPresenting) {
    draw();
    return;
  }
  updateSceneMatrices(scene);
  scene.matrixWorldAutoUpdate = false;
  try {
    draw();
  } finally {
    scene.matrixWorldAutoUpdate = true;
  }
}

// How far a chunk's contents may reach past its square (bridges, smoke,
// drifting boats), and the lowest and highest anything in one gets
const CHUNK_SPILL = 500;
const CHUNK_LOW = -600;
const CHUNK_HIGH = 6000;
const _box = new THREE.Box3();
const _matrix = new THREE.Matrix4();
const _viewFrustum = new THREE.Frustum();
const _shadowFrustum = new THREE.Frustum();
const _shadowCam = new THREE.OrthographicCamera();

function frustumOf(camera, out) {
  _matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return out.setFromProjectionMatrix(
    _matrix,
    THREE.WebGLCoordinateSystem,
    camera.reversedDepth
  );
}

// Hides the chunks that camera can't see, adding them to `hidden` for
// showHidden. Pass the sun as shadowLight when the shadow map is drawn too,
// to keep the ones whose shadows may fall into view.
export function hideUnseenChunks(camera, hidden, shadowLight = null) {
  camera.updateMatrixWorld();
  frustumOf(camera, _viewFrustum);
  if (shadowLight) {
    // Where the light's shadow camera will be when the map is drawn
    const from = shadowLight.shadow.camera;
    _shadowCam.left = from.left;
    _shadowCam.right = from.right;
    _shadowCam.top = from.top;
    _shadowCam.bottom = from.bottom;
    _shadowCam.near = from.near;
    _shadowCam.far = from.far;
    _shadowCam.updateProjectionMatrix();
    _shadowCam.position.copy(shadowLight.position);
    _shadowCam.lookAt(shadowLight.target.position);
    _shadowCam.updateMatrixWorld();
    frustumOf(_shadowCam, _shadowFrustum);
  }
  const half = CHUNK_SIZE / 2 + CHUNK_SPILL;
  for (const chunk of chunks.values()) {
    if (!chunk.visible) continue;
    const x = chunk.userData.chunkX * CHUNK_SIZE;
    const z = chunk.userData.chunkZ * CHUNK_SIZE;
    _box.min.set(x - half, CHUNK_LOW, z - half);
    _box.max.set(x + half, CHUNK_HIGH, z + half);
    if (_viewFrustum.intersectsBox(_box)) continue;
    if (shadowLight && _shadowFrustum.intersectsBox(_box)) continue;
    chunk.visible = false;
    hidden.push(chunk);
  }
}

// Inside a cloud the fog closes in, and past this many fog lengths less than
// 1/500 of anything's own colour is left. (Rain never gets that thick within
// the draw distance: a tree 10 km off still shows faintly.)
const FOG_LENGTHS = 2.5;
const FOGGED_IN = 0.001; // density from which it's worth looking
const _viewDir = new THREE.Vector3();
const _toTile = new THREE.Vector3();

// Hides the tiles of props (globalInstancer.types) lost in fog
export function hideFoggedProps(camera, density, types, hidden) {
  if (density < FOGGED_IN) return;
  const lost = FOG_LENGTHS / density;
  camera.getWorldDirection(_viewDir);
  for (const {tiles} of types.values()) {
    for (const mesh of tiles.values()) {
      if (!mesh.visible) continue;
      const {center, radius} = mesh.boundingSphere;
      // (Fog goes by depth into the view, not by distance)
      const depth = _toTile.subVectors(center, camera.position).dot(_viewDir);
      if (depth - radius < lost) continue;
      mesh.visible = false;
      hidden.push(mesh);
    }
  }
}

export function showHidden(hidden) {
  for (let i = 0; i < hidden.length; i++) hidden[i].visible = true;
  hidden.length = 0;
}
