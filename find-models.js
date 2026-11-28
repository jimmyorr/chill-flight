// --- FIND MODELS ---
// How the hidden finds (finds.js) look: one builder for each kind's
// `model`, each a small low-poly group standing on the ground at its
// origin, facing +z, a little larger than life like the rest of the world.
// discoveries.js places them; debug/debug-models.html previews them.
// `smoke` on a group's userData marks where smoke or steam rises from
// (discoveries.js puffs it).
import * as THREE from 'three';
import {createMaterial} from './constants.js';

const mat = (color) => createMaterial({color, flatShading: true});
const M = {
  sand: mat(0xcdb68a),
  hull: mat(0xc7c2b4),
  hullRed: mat(0xa8473b),
  rust: mat(0x8a5a3c),
  glass: mat(0x5b7684),
  log: mat(0x7a5233),
  logDark: mat(0x5a3b22),
  roof: mat(0x4e5a3a),
  stone: mat(0x8d8a83),
  stoneDark: mat(0x6c6a66),
  moss: mat(0x6f8a4a),
  goat: mat(0xece6da),
  goatDark: mat(0x3b3530),
  wood: mat(0x9b7a52),
  plank: mat(0x6e5236),
  sail: mat(0xd9d0bc),
  steel: mat(0x7d8287),
  tower: mat(0xb3542f),
  spring: createMaterial({
    color: 0x5fc4c9,
    emissive: 0x1d5c66,
    flatShading: true,
  }),
  flower: mat(0xe8708a),
};

function box(w, h, d, m, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
function cyl(rt, rb, h, m, seg = 6) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// A high-wing seaplane sitting on its floats on the sand, nosed down and
// tipped over a little, the floats half buried, flowers growing in the
// cockpit
function seaplaneWreck() {
  const g = new THREE.Group();
  const plane = new THREE.Group();
  plane.rotation.set(0.1, 0, 0.12);
  plane.position.y = 0.6;
  // Floats, half in the sand, and their struts
  for (const sx of [-2, 2]) {
    plane.add(box(0.9, 0.9, 9, M.hull, sx, 0, 0.4));
    plane.add(box(0.2, 2, 0.2, M.steel, sx * 0.6, 1.3, 2));
    plane.add(box(0.2, 2, 0.2, M.steel, sx * 0.6, 1.3, -1.6));
  }
  // Fuselage with a red stripe, cabin windows, tail
  plane.add(box(2, 2.2, 7.5, M.hull, 0, 3.2, 0.6));
  plane.add(box(2.02, 0.5, 7.52, M.hullRed, 0, 2.6, 0.6));
  plane.add(box(1.6, 1.4, 4, M.hull, 0, 3.4, -4.6));
  plane.add(box(2.04, 0.9, 1.8, M.glass, 0, 3.9, 2.2));
  plane.add(box(0.25, 2.4, 1.6, M.hullRed, 0, 4.9, -6));
  plane.add(box(4.6, 0.2, 1.4, M.hull, 0, 3.7, -6));
  // The high wing on top, and a wing strut each side
  plane.add(box(14, 0.35, 2.2, M.hull, 0, 4.5, 1.4));
  plane.add(box(14.04, 0.37, 0.5, M.hullRed, 0, 4.5, 0.4));
  for (const sx of [-1, 1]) {
    const strut = box(0.15, 0.15, 4.2, M.steel, sx * 2.6, 3.3, 1.4);
    strut.rotation.set(0, Math.PI / 2, sx * 0.55);
    plane.add(strut);
  }
  // A stopped two-blade prop on the nose
  plane.add(box(0.5, 3, 0.2, M.steel, 0, 3.2, 4.45));
  // Flowers someone planted in the cockpit
  for (const [x, z] of [
    [-0.5, 2.1],
    [0.45, 2.5],
    [0, 1.7],
  ]) {
    plane.add(box(0.55, 0.55, 0.55, M.flower, x, 4.55, z));
  }
  g.add(plane);
  // Sand drifted up round the floats
  g.add(box(6, 0.8, 6, M.sand, 0.2, 0.1, 2.6));
  return g;
}

// A log cabin with a stone chimney (smoke rises from it), a woodpile and a
// goat watching you go by
function hermitCabin() {
  const g = new THREE.Group();
  g.add(box(12, 6.5, 9, M.log, 0, 3.25, 0));
  // Log ends at the corners
  for (const [x, z] of [
    [-6, -4.5],
    [6, -4.5],
    [-6, 4.5],
    [6, 4.5],
  ]) {
    g.add(box(1, 6.6, 1, M.logDark, x, 3.3, z));
  }
  // A pitched roof: two slabs meeting along the ridge
  for (const side of [-1, 1]) {
    const slab = box(13.5, 0.6, 6.4, M.roof, 0, 8.4, side * 2.55);
    slab.rotation.x = side * 0.62;
    g.add(slab);
  }
  // Gable ends
  const gable = new THREE.Shape();
  gable.moveTo(-6, 0);
  gable.lineTo(6, 0);
  gable.lineTo(0, 3.6);
  gable.closePath();
  const gableGeo = new THREE.ShapeGeometry(gable);
  for (const z of [4.51, -4.51]) {
    const end = new THREE.Mesh(gableGeo, M.log);
    end.position.set(0, 6.5, z);
    if (z < 0) end.rotation.y = Math.PI;
    g.add(end);
  }
  g.add(box(2, 4, 0.3, M.plank, -2.5, 2, 4.6));
  g.add(box(2, 1.6, 0.3, M.glass, 2.6, 3.6, 4.6));
  // The chimney
  g.add(box(1.8, 9, 1.8, M.stone, 4.5, 6.5, -1.5));
  g.userData.smoke = [{x: 4.5, y: 11.2, z: -1.5, kind: 'smoke'}];
  // Woodpile
  for (let i = 0; i < 3; i++) {
    const pile = cyl(0.5, 0.5, 4, M.wood, 6);
    pile.rotation.x = Math.PI / 2;
    pile.position.set(-8 - (i % 2) * 0.9, 0.5 + Math.floor(i / 2) * 0.9, 1);
    g.add(pile);
  }
  // The goat
  const goat = new THREE.Group();
  goat.position.set(-4, 0, 9);
  goat.rotation.y = 0.7;
  goat.add(box(1.2, 1.1, 2.4, M.goat, 0, 1.6, 0));
  goat.add(box(0.8, 0.9, 1, M.goat, 0, 2.4, 1.5));
  goat.add(box(0.2, 0.6, 0.2, M.goatDark, -0.25, 3.1, 1.3));
  goat.add(box(0.2, 0.6, 0.2, M.goatDark, 0.25, 3.1, 1.3));
  for (const [x, z] of [
    [-0.4, -0.9],
    [0.4, -0.9],
    [-0.4, 0.9],
    [0.4, 0.9],
  ]) {
    goat.add(box(0.3, 1.1, 0.3, M.goatDark, x, 0.55, z));
  }
  g.add(goat);
  return g;
}

// Nine old stones in a ring, leaning this way and that, one lying across
// the middle, with greener grass inside
function standingStones() {
  const g = new THREE.Group();
  const lawn = cyl(12, 12, 0.3, M.moss, 18);
  lawn.position.y = 0.05;
  lawn.castShadow = false;
  g.add(lawn);
  const heights = [6.5, 5.2, 7, 4.6, 6.1, 5.6, 6.8, 4.9, 5.9];
  heights.forEach((h, i) => {
    const a = (i / heights.length) * Math.PI * 2;
    const stone = box(2.4, h, 1.4, i % 3 ? M.stone : M.stoneDark);
    stone.position.set(Math.sin(a) * 10, h / 2 - 0.3, Math.cos(a) * 10);
    stone.rotation.set(((i * 7) % 5) * 0.03 - 0.06, a, ((i * 3) % 4) * 0.04);
    g.add(stone);
  });
  const altar = box(4.5, 1, 2, M.stoneDark, 0, 0.5, 0);
  altar.rotation.y = 0.4;
  g.add(altar);
  return g;
}

// An old wooden ship aground in the shallows, listing hard, her mast
// still up and a scrap of sail on it. Stands at the water's surface.
function shipwreck() {
  const g = new THREE.Group();
  const ship = new THREE.Group();
  ship.rotation.set(0.08, 0, 0.42);
  ship.position.y = -1.5;
  ship.add(box(7, 5, 20, M.plank, 0, 0, 0));
  ship.add(box(7.2, 1, 20.2, M.wood, 0, 2.6, 0));
  // Bow and stern
  const bow = box(5, 4.4, 5, M.plank, 0, 0.4, 11);
  bow.rotation.y = Math.PI / 4;
  ship.add(bow);
  ship.add(box(7, 3, 4, M.wood, 0, 4.4, -8));
  // The mast and its yard, with what's left of the sail
  const mast = cyl(0.35, 0.45, 16, M.wood, 6);
  mast.position.set(0, 10, 1);
  ship.add(mast);
  const yard = cyl(0.25, 0.25, 9, M.wood, 6);
  yard.rotation.z = Math.PI / 2;
  yard.position.set(0, 15, 1);
  ship.add(yard);
  const sail = box(6, 4.5, 0.15, M.sail, -0.6, 12.6, 1.2);
  sail.rotation.y = 0.2;
  ship.add(sail);
  // Missing planks: dark gaps along the side
  for (const z of [-4, 3])
    ship.add(box(0.3, 1.6, 2.4, M.logDark, 3.55, 0.6, z));
  g.add(ship);
  return g;
}

// A fire lookout: a little cabin on four tall braced legs, its roof a
// low pyramid, windows on every side
function fireLookout() {
  const g = new THREE.Group();
  const H = 16;
  for (const [x, z] of [
    [-3, -3],
    [3, -3],
    [-3, 3],
    [3, 3],
  ]) {
    const leg = box(0.5, H, 0.5, M.steel, x * 1.15, H / 2, z * 1.15);
    leg.rotation.set(-z * 0.012, 0, x * 0.012);
    g.add(leg);
  }
  // Cross braces on each side, two tiers
  for (const y of [5, 11]) {
    for (const [w, d, x, z] of [
      [7.6, 0.25, 0, 3.4],
      [7.6, 0.25, 0, -3.4],
      [0.25, 7.6, 3.4, 0],
      [0.25, 7.6, -3.4, 0],
    ]) {
      g.add(box(w, 0.3, d, M.steel, x, y, z));
    }
  }
  g.add(box(8, 0.5, 8, M.plank, 0, H, 0));
  g.add(box(6.4, 4, 6.4, M.tower, 0, H + 2.25, 0));
  for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const win = box(4.6, 1.6, 0.2, M.glass);
    win.position.set(Math.sin(r) * 3.25, H + 2.8, Math.cos(r) * 3.25);
    win.rotation.y = r;
    g.add(win);
  }
  const roof = cyl(0, 5.6, 2.4, M.roof, 4);
  roof.rotation.y = Math.PI / 4;
  roof.position.y = H + 5.4;
  g.add(roof);
  return g;
}

// A round steaming pool ringed with rocks, high in the mountains, with a
// folded towel on one of them
function hotSpring() {
  const g = new THREE.Group();
  const pool = cyl(7.5, 7.5, 0.4, M.spring, 12);
  pool.position.y = 0.25;
  pool.castShadow = false;
  g.add(pool);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const s = 1.4 + ((i * 5) % 3) * 0.5;
    const rock = box(s * 1.6, s, s * 1.3, i % 2 ? M.stone : M.stoneDark);
    rock.position.set(Math.sin(a) * 8.6, s / 2 - 0.2, Math.cos(a) * 8.6);
    rock.rotation.y = a + i;
    g.add(rock);
  }
  g.add(box(1.4, 0.4, 1, M.flower, 8.6, 2.1, 0.6));
  g.userData.smoke = [
    {x: -2, y: 1, z: 1, kind: 'steam'},
    {x: 2.5, y: 1, z: -2, kind: 'steam'},
  ];
  return g;
}

export const FIND_MODELS = {
  seaplaneWreck,
  hermitCabin,
  standingStones,
  shipwreck,
  fireLookout,
  hotSpring,
};

// A find's model (finds.js `model`), or an empty group if there's no
// such builder
export function buildFindModel(name) {
  const build = FIND_MODELS[name];
  const g = build ? build() : new THREE.Group();
  g.name = `find-${name}`;
  return g;
}
