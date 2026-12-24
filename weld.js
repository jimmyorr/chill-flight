// Flat-shaded models come with every triangle's three corners stored on their
// own, each with its triangle's normal, so a phone works out a spot shared by
// six triangles six times. Flat shading takes its normals from the triangle
// being drawn, not from the corners, so these copies store each spot once:
// about a fifth of the corners for a tree, and the same picture. Anime's leaves
// are smooth, so there the shared corners' averaged normals round off a crown.
import * as THREE from 'three';

const _models = new WeakMap();
const _shadows = new WeakMap();
const _originals = new WeakMap();

function weld(geometry, keyNames, keptNames) {
  const corners = geometry.index;
  const count = corners?.count ?? geometry.attributes.position.count;
  const keys = keyNames.map((name) => geometry.attributes[name]);
  const spots = new Map();
  const from = []; // each spot's first corner
  const index = new Array(count);
  for (let i = 0; i < count; i++) {
    const corner = corners ? corners.getX(i) : i;
    let key = '';
    for (const {array, itemSize} of keys) {
      for (let k = 0; k < itemSize; k++)
        key += array[corner * itemSize + k] + ',';
    }
    let spot = spots.get(key);
    if (spot === undefined) {
      spot = from.length;
      spots.set(key, spot);
      from.push(corner);
    }
    index[i] = spot;
  }
  const welded = new THREE.BufferGeometry();
  for (const name of keptNames) {
    const {array, itemSize, normalized} = geometry.attributes[name];
    const kept = new array.constructor(from.length * itemSize);
    from.forEach((corner, spot) => {
      for (let k = 0; k < itemSize; k++) {
        kept[spot * itemSize + k] = array[corner * itemSize + k];
      }
    });
    welded.setAttribute(
      name,
      new THREE.BufferAttribute(kept, itemSize, normalized)
    );
  }
  welded.setIndex(index);
  for (const {start, count: length, materialIndex} of geometry.groups) {
    welded.addGroup(start, length, materialIndex);
  }
  _originals.set(welded, geometry);
  welded.name = geometry.name;
  welded.userData = geometry.userData;
  return welded;
}

// Shadows are looked up a little way out along a corner's normal
// (normalBias), so a spot gets the average of its triangles' normals
function averageNormals(geometry, welded) {
  const {normal} = geometry.attributes;
  const kept = welded.attributes.normal;
  const sum = new Float32Array(kept.count * 3);
  for (let i = 0; i < welded.index.count; i++) {
    const corner = geometry.index ? geometry.index.getX(i) : i;
    const spot = welded.index.getX(i) * 3;
    sum[spot] += normal.getX(corner);
    sum[spot + 1] += normal.getY(corner);
    sum[spot + 2] += normal.getZ(corner);
  }
  for (let i = 0; i < kept.count; i++) {
    const x = sum[i * 3];
    const y = sum[i * 3 + 1];
    const z = sum[i * 3 + 2];
    const length = Math.hypot(x, y, z);
    // Two sides of a leaf cancel out: the first one's normal stays
    if (length > 0.1) kept.setXYZ(i, x / length, y / length, z / length);
  }
}

const canWeld = ({attributes, morphAttributes}) =>
  !Object.values(attributes).some((a) => a.isInterleavedBufferAttribute) &&
  Object.keys(morphAttributes).length === 0;

/** The model to draw `geometry` with in `material` (createMaterial's). */
export function weldModel(geometry, material) {
  const {flatCorners, roundCorners} = material.userData;
  const shares = flatCorners && (material.flatShading || roundCorners);
  if (!shares || !canWeld(geometry)) return geometry;
  let welded = _models.get(geometry);
  if (!welded) {
    const names = Object.keys(geometry.attributes);
    welded = weld(
      geometry,
      names.filter((name) => name !== 'normal'),
      names
    );
    if (welded.attributes.normal) averageNormals(geometry, welded);
    _models.set(geometry, welded);
  }
  return welded;
}

/** The same for the shadow map, which only needs to know where corners are. */
export function weldShadow(geometry) {
  if (!canWeld(geometry)) return geometry;
  let welded = _shadows.get(geometry);
  if (!welded) {
    welded = weld(geometry, ['position'], ['position']);
    _shadows.set(geometry, welded);
  }
  return welded;
}

/** What a model from above was made from (for ?perf=test). */
export const originalModel = (welded) => _originals.get(welded);
