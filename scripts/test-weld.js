#!/usr/bin/env node
/**
 * scripts/test-weld.js
 *
 * Shared corners for flat-shaded models (weld.js): fewer corners, the same
 * triangles.
 */
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {originalModel, weldModel, weldShadow} from '../weld.js';

const flat = {flatShading: true, userData: {flatCorners: true}};

/** Each triangle's corners in drawing order, for one attribute. */
function triangles(geometry, name) {
  const {array, itemSize} = geometry.attributes[name];
  const {index} = geometry;
  const count = index?.count ?? geometry.attributes.position.count;
  const out = [];
  for (let i = 0; i < count; i++) {
    const corner = index ? index.getX(i) : i;
    out.push(...array.slice(corner * itemSize, (corner + 1) * itemSize));
  }
  return out;
}

const cube = new THREE.BoxGeometry().toNonIndexed();
cube.deleteAttribute('uv');
// One red face: its corners can't be shared with the white ones
const colors = new Float32Array(36 * 3).fill(1);
for (let i = 0; i < 6; i++) colors.set([1, 0, 0], i * 3);
cube.setAttribute('color', new THREE.BufferAttribute(colors, 3));

const model = weldModel(cube, flat);
assert.equal(model.attributes.position.count, 12, '8 corners + 4 red ones');
for (const name of ['position', 'color']) {
  assert.deepEqual(triangles(model, name), triangles(cube, name), name);
}
const {normal} = model.attributes;
for (let i = 0; i < normal.count; i++) {
  const length = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i));
  assert(Math.abs(length - 1) < 1e-5, 'normals stay unit length');
}
assert.equal(weldModel(cube, flat), model, 'made once');
assert.equal(originalModel(model), cube);

const shadow = weldShadow(cube);
assert.equal(shadow.attributes.position.count, 8, 'shadows ignore colour');
assert.deepEqual(triangles(shadow, 'position'), triangles(cube, 'position'));
assert.deepEqual(Object.keys(shadow.attributes), ['position']);

// Materials that read the corners' normals keep the model as it is
for (const material of [
  {flatShading: true, userData: {flatCorners: false}},
  {flatShading: false, userData: {flatCorners: true}},
  {flatShading: true, userData: {}},
]) {
  assert.equal(weldModel(cube, material), cube);
}

console.log('✓ weld: fewer corners, same triangles');
