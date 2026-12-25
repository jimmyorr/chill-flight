#!/usr/bin/env node
/**
 * scripts/bake-train.js
 *
 * Bakes the coast railway's models (Polyfork's countryside railway set,
 * sources unchanged in third-party/polyfork) into train-kit.js: painted for
 * the game, without the faces nobody sees, and packed small. Building them
 * while loading took most of a second. Run it again after changing a
 * livery, a size or a source:
 *
 *   node scripts/bake-train.js
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import * as engine from '../third-party/polyfork/tender-steam-locomotive-8e2a82.mjs';
import * as tender from '../third-party/polyfork/coal-tender-0e3647.mjs';
import * as carriage from '../third-party/polyfork/passenger-carriage-de9d58.mjs';
import * as station from '../third-party/polyfork/country-station-building-2d8f5e.mjs';
import * as platform from '../third-party/polyfork/platform-run-3738d0.mjs';

const LIVERY = {
  colorway: 'deep-green',
  body: '#2f5a47',
  lining: '#e8d9a8',
  beading: '#e8d9a8',
  frames: '#23211f',
  beam: '#a83a30',
  wear: 0,
};
const COACH = {
  era: 'maroon-cream',
  body: '#8c3a35',
  band: '#efe3c6',
  roof: '#d9d4c6',
  chassis: '#2d2925',
  glass: '#3f4140',
  length: 15.5, // m (COACH_LENGTH in rail-models.js)
  wear: 0,
};

// Triangles {corners: [Vector3 x 3], hex} of a built model, moved along by z
function triangles(asset, z = 0) {
  asset.updateMatrixWorld(true);
  const out = [];
  const c = new THREE.Color();
  asset.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const {position, color} = g.attributes;
    for (let i = 0; i < position.count; i += 3) {
      const corners = [0, 1, 2].map((k) => {
        const v = new THREE.Vector3().fromBufferAttribute(position, i + k);
        return v.applyMatrix4(o.matrixWorld).setZ(v.z + z);
      });
      c.setRGB(1, 1, 1);
      if (color) c.fromBufferAttribute(color, i);
      out.push({corners, hex: c.getHex()});
    }
  });
  return out;
}

// Only those seen from some way round it, level to overhead (the viaducts'
// walls and the track hide what's under it): each view is drawn with a depth
// buffer of its own, and what shows there stays
function seen(tris, size = 900) {
  const keep = new Set();
  let reach = 0;
  for (const t of tris) {
    for (const v of t.corners) reach = Math.max(reach, v.length());
  }
  for (const up of [2, 20, 45, 70, 89]) {
    for (let round = 0; round < 360; round += 45) {
      const e = THREE.MathUtils.degToRad(up);
      const a = THREE.MathUtils.degToRad(round + 7);
      const toward = new THREE.Vector3(
        Math.cos(e) * Math.sin(a),
        Math.sin(e),
        Math.cos(e) * Math.cos(a)
      );
      const right = new THREE.Vector3(0, 1, 0).cross(toward).normalize();
      const over = toward.clone().cross(right);
      const depth = new Float32Array(size * size).fill(-Infinity);
      const front = new Int32Array(size * size).fill(-1);
      tris.forEach(({corners}, id) => {
        const [A, B, C] = corners.map((v) => [
          ((v.dot(right) / reach + 1) * size) / 2,
          ((v.dot(over) / reach + 1) * size) / 2,
          v.dot(toward),
        ]);
        const area =
          (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
        if (area <= 1e-9) return;
        const x0 = Math.floor(Math.min(A[0], B[0], C[0]));
        const x1 = Math.ceil(Math.max(A[0], B[0], C[0]));
        const y0 = Math.floor(Math.min(A[1], B[1], C[1]));
        const y1 = Math.ceil(Math.max(A[1], B[1], C[1]));
        // (each a little fat, so thin ones aren't lost between pixels)
        const fat = -0.6 / Math.sqrt(area);
        for (let y = Math.max(0, y0); y <= Math.min(size - 1, y1); y++) {
          for (let x = Math.max(0, x0); x <= Math.min(size - 1, x1); x++) {
            const a0 =
              ((B[0] - x) * (C[1] - y) - (B[1] - y) * (C[0] - x)) / area;
            const b0 =
              ((C[0] - x) * (A[1] - y) - (C[1] - y) * (A[0] - x)) / area;
            const c0 = 1 - a0 - b0;
            if (a0 < fat || b0 < fat || c0 < fat) continue;
            const d = a0 * A[2] + b0 * B[2] + c0 * C[2];
            const at = y * size + x;
            if (d > depth[at]) {
              depth[at] = d;
              front[at] = id;
            }
          }
        }
      });
      for (const id of front) if (id >= 0) keep.add(id);
    }
  }
  return tris.filter((_, id) => keep.has(id));
}

// Packed: how many corners and faces, the paints, then each corner (three
// 16-bit numbers, mm / 2) and each face (three corners, 16-bit, and its
// paint, a byte), as base64
function pack(tris) {
  const corners = [];
  const at = new Map();
  const paints = [];
  const faces = [];
  const faceColors = [];
  for (const t of tris) {
    const ids = t.corners.map((v) => {
      const p = [v.x, v.y, v.z].map((n) => Math.round(n * 500));
      const key = p.join();
      if (!at.has(key)) {
        at.set(key, at.size);
        corners.push(...p);
      }
      return at.get(key);
    });
    if (new Set(ids).size < 3) continue;
    let paint = paints.indexOf(t.hex);
    if (paint < 0) paint = paints.push(t.hex) - 1;
    faces.push(...ids);
    faceColors.push(paint);
  }
  if (at.size > 65535 || paints.length > 255) throw new Error('Too big');
  const bytes = Buffer.concat([
    Buffer.from(Int16Array.from(corners).buffer),
    Buffer.from(Uint16Array.from(faces).buffer),
    Buffer.from(Uint8Array.from(faceColors)),
  ]);
  return {
    corners: at.size,
    faces: faceColors.length,
    paints,
    data: bytes.toString('base64'),
  };
}

const cut = (name, tris) => {
  const left = seen(tris);
  console.log(`  ${name}: ${left.length} of ${tris.length} triangles`);
  return left;
};
const glassHex = new THREE.Color(COACH.glass).getHex();
const coach = triangles(carriage.createAsset(COACH));
const coachSeen = cut('coach', coach);
const kit = {
  engine: pack(
    cut('engine', triangles(engine.createAsset({...LIVERY, roof: '#3b4042'})))
  ),
  tender: pack(cut('tender', triangles(tender.createAsset(LIVERY)))),
  coach: pack(coachSeen.filter((t) => t.hex !== glassHex)),
  glass: pack(coachSeen.filter((t) => t.hex === glassHex)),
  station: pack(
    cut(
      'station',
      triangles(station.createAsset({canopy: true, colorway: 'red-brick'}))
    )
  ),
  platform: pack(
    cut('platform', triangles(platform.createAsset({piece: 'straight'})))
  ),
};
const file = path.join(import.meta.dirname, '..', 'train-kit.js');
const text = `// Baked by scripts/bake-train.js: don't edit by hand.
// The coast railway's models, from Polyfork's countryside railway set
// (polyfork.dev, free licence; sources unchanged in third-party/polyfork).
export const TRAIN_KIT = ${JSON.stringify(kit, null, 2)};
`;
fs.writeFileSync(file, text);
console.log(`Wrote train-kit.js (${Math.round(text.length / 1024)} KB)`);
