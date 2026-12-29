// --- FIND MODELS ---
// How the hidden finds (finds.js) look: one builder for each kind's
// `model`, each a small low-poly group standing on the ground at its
// origin, facing +z, a little larger than life like the rest of the world.
// discoveries.js places them; debug/debug-models.html previews them.
// `smoke` on a group's userData marks where smoke or steam rises from
// (discoveries.js puffs it).
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {createMaterial} from './constants.js';

const mergedFindMat = createMaterial({vertexColors: true, flatShading: true});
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
  leaf: mat(0x4f7a3a),
  soil: mat(0x5e4630),
  sky: mat(0x5b8fc4),
  bone: mat(0xf2eee3),
  gold: createMaterial({
    color: 0xe0b23c,
    emissive: 0x3a2a05,
    flatShading: true,
  }),
  chest: mat(0x6b4426),
  balloonRed: mat(0xc9463b),
  balloonYellow: mat(0xe8c04a),
  basket: mat(0x9a7444),
  bus: mat(0xd7a43c),
  headlight: createMaterial({
    color: 0xfff3c4,
    emissive: 0x665522,
    flatShading: true,
  }),
  dark: mat(0x2b2724),
  shrine: mat(0xa9372c),
  flagBlue: mat(0x3d6fb5),
  flagWhite: mat(0xece8df),
  flagRed: mat(0xc2433a),
  flagGreen: mat(0x4f9a5a),
  flagYellow: mat(0xe5c24a),
  slate: mat(0x4d5560),
  concrete: mat(0xb8b5ae),
  dish: createMaterial({
    color: 0xf7f9fc,
    emissive: 0x161a20,
    flatShading: true,
  }),
  foam: createMaterial({
    color: 0xdff2f6,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  }),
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

// A hermit's log cabin, nothing like a village house: walls of round
// stacked logs, a grass roof with a little pine growing out of it and the
// goat standing on top, a crooked stone chimney (smoke rises from it), a
// red door, a fenced vegetable patch, washing on a line and a woodpile
function hermitCabin() {
  const g = new THREE.Group();
  const W = 12;
  const D = 9;
  // A stone footing, and the wall's core behind the logs
  g.add(box(W + 1, 0.8, D + 1, M.stoneDark, 0, 0.4, 0));
  g.add(box(W - 0.6, 6, D - 0.6, M.logDark, 0, 3.8, 0));
  // Round logs, crossing at the corners with their ends sticking out
  const R = 0.55;
  for (let row = 0; row < 6; row++) {
    const y = 1.3 + row * 1.0;
    const lift = (row % 2) * 0.5;
    for (const side of [-1, 1]) {
      const front = cyl(R, R, W + 1.6, row % 3 ? M.log : M.wood, 7);
      front.rotation.z = Math.PI / 2;
      front.position.set(0, y + lift, side * (D / 2));
      g.add(front);
      const end = cyl(R, R, D + 1.6, row % 3 ? M.wood : M.log, 7);
      end.rotation.x = Math.PI / 2;
      end.position.set(side * (W / 2), y + 0.5 - lift, 0);
      g.add(end);
    }
  }
  // A thick grass roof, sagging a little, with tufts
  for (const side of [-1, 1]) {
    const slab = box(W + 2.4, 1, 6.6, M.moss, 0, 9.1, side * 2.6);
    slab.rotation.x = side * 0.58;
    g.add(slab);
    for (const [x, z] of [
      [-4, 1.6],
      [1.5, 3.2],
      [4.5, 1.2],
    ]) {
      const tuft = cyl(0, 0.6, 1, M.leaf, 5);
      tuft.position.set(x, 9.6 + (3.6 - z) * 0.62, side * z);
      g.add(tuft);
    }
  }
  // A little pine growing out of the roof
  const trunk = cyl(0.2, 0.25, 1.4, M.logDark, 5);
  trunk.position.set(-3.6, 10.6, 1.4);
  g.add(trunk);
  for (const [r, y] of [
    [1.4, 11.6],
    [1, 12.6],
  ]) {
    const cone = cyl(0, r, 1.6, M.leaf, 6);
    cone.position.set(-3.6, y, 1.4);
    g.add(cone);
  }
  // The goat, up on the ridge
  const goat = new THREE.Group();
  goat.position.set(2, 10.9, 0);
  goat.rotation.y = 0.35;
  goat.add(box(1.2, 1.1, 2.4, M.goat, 0, 1.6, 0));
  goat.add(box(0.8, 0.9, 1, M.goat, 0, 2.4, 1.5));
  goat.add(box(0.2, 0.6, 0.2, M.goatDark, -0.25, 3.1, 1.3));
  goat.add(box(0.2, 0.6, 0.2, M.goatDark, 0.25, 3.1, 1.3));
  goat.add(box(0.3, 0.5, 0.3, M.goat, 0, 1.7, 2.1));
  for (const [x, z] of [
    [-0.4, -0.9],
    [0.4, -0.9],
    [-0.4, 0.9],
    [0.4, 0.9],
  ]) {
    goat.add(box(0.3, 1.1, 0.3, M.goatDark, x, 0.55, z));
  }
  g.add(goat);
  // A crooked stone chimney up the east end
  const chimney = new THREE.Group();
  chimney.position.set(W / 2 + 0.9, 0, -1.5);
  chimney.rotation.z = -0.06;
  for (let i = 0; i < 6; i++) {
    const w = 2.4 - i * 0.18;
    const stones = box(w, 2, w, i % 2 ? M.stone : M.stoneDark);
    stones.position.set(((i * 5) % 3) * 0.12 - 0.12, 1 + i * 2, 0);
    stones.rotation.y = i * 0.25;
    chimney.add(stones);
  }
  g.add(chimney);
  g.userData.smoke = [{x: W / 2 + 0.2, y: 12.4, z: -1.5, kind: 'smoke'}];
  // A red door and a round window
  g.add(box(2.2, 4, 0.3, M.hullRed, -2.6, 2.8, D / 2 + 0.6));
  const porthole = cyl(0.9, 0.9, 0.3, M.glass, 8);
  porthole.rotation.x = Math.PI / 2;
  porthole.position.set(2.6, 4.2, D / 2 + 0.65);
  g.add(porthole);
  // The vegetable patch, fenced
  const patch = new THREE.Group();
  patch.position.set(-1, 0, D / 2 + 7);
  patch.add(box(10, 0.3, 6, M.soil, 0, 0.15, 0));
  for (let i = 0; i < 4; i++) {
    patch.add(box(8.4, 0.7, 0.7, M.leaf, 0, 0.6, -2.1 + i * 1.4));
  }
  for (const [x, z, w, d] of [
    [0, -3.2, 10.4, 0.2],
    [0, 3.2, 10.4, 0.2],
    [-5.2, 0, 0.2, 6.4],
    [5.2, 0, 0.2, 6.4],
  ]) {
    patch.add(box(w, 0.2, d, M.plank, x, 1.2, z));
  }
  for (const x of [-5.2, 0, 5.2]) {
    for (const z of [-3.2, 3.2]) {
      patch.add(box(0.35, 1.6, 0.35, M.plank, x, 0.8, z));
    }
  }
  g.add(patch);
  // Washing on a line
  for (const x of [-12, -4]) {
    g.add(box(0.3, 4.5, 0.3, M.plank, x, 2.25, -D / 2 - 4));
  }
  g.add(box(8, 0.08, 0.08, M.goatDark, -8, 4.2, -D / 2 - 4));
  for (const [x, m, h] of [
    [-10.6, M.hullRed, 2],
    [-8.8, M.goat, 1.6],
    [-6.9, M.sky, 2.2],
    [-5.3, M.flower, 1.4],
  ]) {
    g.add(box(1.3, h, 0.15, m, x, 4.15 - h / 2, -D / 2 - 4));
  }
  // The woodpile against the west wall, and a chopping block
  for (let i = 0; i < 7; i++) {
    const log = cyl(0.5, 0.5, 4, M.wood, 6);
    log.rotation.x = Math.PI / 2;
    log.position.set(
      -W / 2 - 1.2 - (i % 3) * 1,
      0.5 + Math.floor(i / 3) * 0.9,
      1.5
    );
    g.add(log);
  }
  const block = cyl(0.8, 0.9, 1.2, M.logDark, 7);
  block.position.set(-W / 2 - 3, 0.6, 5);
  g.add(block);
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

// A whale's skeleton bleached on the beach: a long spine, ribs arching up
// over it, and the great jaw lying open at the front (sits directly on the
// real shore, with lower tips sunk below y=0 so slopes don't expose gaps)
function whaleBones() {
  const g = new THREE.Group();
  const L = 24;
  // The spine, its bones getting smaller towards the tail
  for (let i = 0; i < 14; i++) {
    const k = 1 - i / 18;
    const z = L / 2 - 4 - i * 1.6;
    g.add(box(1.6 * k, 1.3 * k + 0.8, 1.1, M.bone, 0, 0.8 * k, z));
  }
  // Ribs: each side a leaning bar up and over, in two pieces
  for (let i = 0; i < 7; i++) {
    const z = L / 2 - 5 - i * 1.7;
    const h = 8 - i * 0.7;
    for (const side of [-1, 1]) {
      const low = box(0.75, h + 1.4, 0.75, M.bone, side * 3.5, h / 2 - 0.5, z);
      low.rotation.z = side * 0.25;
      g.add(low);
      const top = box(0.65, 3.6, 0.65, M.bone, side * 1.6, h + 0.2, z);
      top.rotation.z = side * 1.1;
      g.add(top);
    }
  }
  // The skull and the two halves of the jaw, lying open
  g.add(box(3.8, 2.8, 4.6, M.bone, 0, 0.9, L / 2 - 1));
  for (const side of [-1, 1]) {
    const jaw = box(0.85, 1.3, 7.2, M.bone, side * 1.8, 0.25, L / 2 + 3.4);
    jaw.rotation.y = side * 0.18;
    g.add(jaw);
  }
  return g;
}

// A pirate's chest half dug out of the ground, its lid thrown open on a
// heap of gold, a spade stuck beside it and an X of driftwood (no baked-in
// sand disc so it blends with the real beach)
function pirateChest() {
  const g = new THREE.Group();
  // Small dark dug-earth rim tightly round the chest itself
  const pit = cyl(2.9, 3.6, 1.2, M.soil, 8);
  pit.position.y = -0.35;
  pit.castShadow = false;
  g.add(pit);
  const chest = new THREE.Group();
  chest.position.set(0, 0.2, 0);
  chest.rotation.set(0.12, 0.5, -0.08);
  chest.add(box(4.4, 3.6, 2.8, M.chest, 0, 0.2, 0));
  for (const x of [-1.6, 1.6]) chest.add(box(0.3, 3.7, 2.9, M.gold, x, 0.2, 0));
  // The lid, open and leaning back
  const lid = box(4.4, 0.5, 2.8, M.chest, 0, 2.7, -1.9);
  lid.rotation.x = -1.2;
  chest.add(lid);
  // Gold heaped up inside and spilling over the front
  chest.add(box(3.8, 0.8, 2.2, M.gold, 0, 2.2, 0));
  for (const [x, y, z] of [
    [-0.8, 0.2, 1.9],
    [0.6, -0.1, 2.4],
    [1.4, -0.2, 2.9],
  ]) {
    chest.add(box(0.75, 0.5, 0.75, M.gold, x, y, z));
  }
  g.add(chest);
  // A spade stuck into the ground
  const spade = new THREE.Group();
  spade.position.set(-4.0, 0.2, 1);
  spade.rotation.z = 0.25;
  spade.add(box(0.25, 5.2, 0.25, M.wood, 0, 2.0, 0));
  spade.add(box(1.1, 1.8, 0.15, M.steel, 0, -0.8, 0));
  g.add(spade);
  // X marks the spot: two flat weathered driftwood planks beside the pit
  const [x1, x2] = [0.15, 0.15 + Math.PI / 2];
  const p1 = box(5.6, 0.24, 0.65, M.wood, 4.2, 0.08, 4.2);
  p1.rotation.y = x1;
  g.add(p1);
  const p2 = box(5.6, 0.24, 0.65, M.wood, 4.2, 0.22, 4.2);
  p2.rotation.y = x2;
  g.add(p2);
  return g;
}

// A little houseboat moored in the shallows: a flat hull, a cabin with
// windows and a tin chimney (smoke rises from it), pot plants on the deck
// and a rowing boat tied alongside. Stands at the water's surface.
function houseboat() {
  const g = new THREE.Group();
  g.add(box(8, 1.6, 16, M.plank, 0, 0, 0));
  g.add(box(8.2, 0.4, 16.2, M.wood, 0, 0.9, 0));
  // The cabin, its roof and windows
  g.add(box(6.4, 4.4, 9, M.sky, 0, 3.3, -1.5));
  const roof = box(7.4, 0.5, 10.2, M.hullRed, 0, 5.7, -1.5);
  g.add(roof);
  for (const z of [-4, 1]) {
    g.add(box(6.5, 1.4, 1.6, M.glass, 0, 3.8, z));
  }
  g.add(box(1.6, 3, 0.2, M.hullRed, 0, 2.6, 3.05));
  // Tin chimney
  const chimney = cyl(0.45, 0.45, 2.6, M.steel, 6);
  chimney.position.set(2, 7.2, -4);
  g.add(chimney);
  // Pot plants on the front deck
  for (const [x, z] of [
    [-2.6, 5.6],
    [-1.2, 6.6],
    [2.6, 5.8],
  ]) {
    g.add(box(1, 0.9, 1, M.tower, x, 1.5, z));
    g.add(box(1.2, 1.2, 1.2, M.leaf, x, 2.5, z));
  }
  // A proper rowing boat tied up alongside (tapered hull, dark interior,
  // two wooden thwarts and a pair of oars)
  const dinghy = new THREE.Group();
  dinghy.position.set(5.8, -0.1, 2);
  dinghy.rotation.y = 0.08;
  dinghy.add(box(2.2, 0.7, 3.8, M.hull, 0, 0, 0));
  const bowGeo = new THREE.CylinderGeometry(0.15, 1.55, 1.6, 4);
  bowGeo.rotateY(Math.PI / 4);
  bowGeo.rotateX(Math.PI / 2);
  bowGeo.scale(1, 0.32, 1);
  const bow = new THREE.Mesh(bowGeo, M.hull);
  bow.position.set(0, 0, 2.7);
  bow.castShadow = true;
  dinghy.add(bow);
  const sternGeo = new THREE.CylinderGeometry(0.65, 1.55, 1.2, 4);
  sternGeo.rotateY(Math.PI / 4);
  sternGeo.rotateX(-Math.PI / 2);
  sternGeo.scale(1, 0.32, 1);
  const stern = new THREE.Mesh(sternGeo, M.hull);
  stern.position.set(0, 0, -2.5);
  stern.castShadow = true;
  dinghy.add(stern);
  dinghy.add(box(1.7, 0.2, 3.6, M.plank, 0, 0.3, 0));
  for (const z of [-0.9, 0.8]) {
    dinghy.add(box(1.9, 0.16, 0.5, M.wood, 0, 0.45, z));
  }
  for (const x of [-0.6, 0.6]) {
    dinghy.add(box(0.12, 0.1, 3.4, M.wood, x, 0.55, -0.2));
  }
  g.add(dinghy);
  g.userData.smoke = [{x: 2, y: 8.6, z: -4}];
  return g;
}

// The top of a bell tower poking out of a lake that drowned its village:
// the belfry with its bell, a slate spire leaning a little, a weathercock
// on top and a quiet foam ring at the waterline.
function sunkenSpire() {
  const g = new THREE.Group();
  const t = new THREE.Group();
  t.rotation.set(0.06, 0.3, 0.09);
  // The tower, from under the water up to the belfry
  t.add(box(7, 12, 7, M.stone, 0, -3, 0));
  t.add(box(7.6, 0.9, 7.6, M.stoneDark, 0, 3.2, 0));
  // Belfry: four corner posts, open between, and the bell
  for (const [x, z] of [
    [-3, -3],
    [3, -3],
    [-3, 3],
    [3, 3],
  ]) {
    t.add(box(1.2, 5, 1.2, M.stone, x, 6, z));
  }
  t.add(box(7.4, 0.8, 7.4, M.stoneDark, 0, 8.8, 0));
  const bell = cyl(0.9, 1.7, 2.2, M.gold, 8);
  bell.position.y = 6.4;
  t.add(bell);
  // The spire and the weathercock on top
  const spire = cyl(0, 5, 11, M.slate, 4);
  spire.rotation.y = Math.PI / 4;
  spire.position.y = 14.7;
  t.add(spire);
  t.add(box(0.2, 2.4, 0.2, M.steel, 0, 21.2, 0));
  t.add(box(0.2, 1, 2, M.steel, 0, 22.2, 0.3));
  g.add(t);
  // Subtle waterline ripple ring
  const foam = new THREE.Mesh(new THREE.RingGeometry(4.6, 6.2, 16), M.foam);
  foam.rotation.x = -Math.PI / 2;
  foam.position.y = 0.08;
  g.add(foam);
  return g;
}

let _cropMat = null;
function cropCircleMaterial() {
  if (_cropMat) return _cropMat;
  if (typeof document === 'undefined') {
    _cropMat = mat(0xcbb560);
    return _cropMat;
  }
  const size = 256;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d');
  // Warm golden wheat base with subtle mowing rows
  ctx.fillStyle = '#cbb560';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = 'rgba(170, 145, 65, 0.16)';
  for (let y = 0; y < size; y += 8) ctx.fillRect(0, y, size, 3);
  const cx = size / 2;
  const cy = size / 2;
  const px = (u) => (u / 40) * size;
  // Pressed-down crop circle pattern
  ctx.strokeStyle = '#8b7532';
  ctx.lineWidth = px(2.2);
  ctx.beginPath();
  ctx.arc(cx, cy, px(9.6), 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#8b7532';
  ctx.beginPath();
  ctx.arc(cx, cy, px(3.6), 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const r = px(i % 2 ? 1.8 : 2.5);
    ctx.beginPath();
    ctx.arc(
      cx + Math.sin(a) * px(14.5),
      cy + Math.cos(a) * px(14.5),
      r,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  _cropMat = createMaterial({map: tex, roughness: 0.95});
  return _cropMat;
}

// A crop circle stamped into a golden wheat field: a single subdivided
// sheet that drapes onto the real terrain height in discoveries.js so it
// never clips into a rise or floats off a slope.
function cropCircle() {
  const g = new THREE.Group();
  const S = 40;
  const segs = 24;
  const geo = new THREE.PlaneGeometry(S, S, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const half = S / 2;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    // Taper perimeter vertices smoothly down into the ground
    const edgeDist = Math.min(half - Math.abs(x), half - Math.abs(z));
    const edgeT = Math.min(1, edgeDist / 2.8);
    pos.setY(i, -0.35 + edgeT * 0.85);
  }
  geo.computeVertexNormals();
  const field = new THREE.Mesh(geo, cropCircleMaterial());
  field.castShadow = false;
  field.receiveShadow = true;
  field.userData.conformToGround = true;
  g.add(field);
  return g;
}

// A hot air balloon tethered in a field, hanging still a few metres up,
// red with a yellow band, its basket empty and its rope pegged down
function tetheredBalloon() {
  const g = new THREE.Group();
  const Y = 6;
  const envelope = new THREE.Mesh(
    new THREE.IcosahedronGeometry(7, 1),
    M.balloonRed
  );
  envelope.scale.set(1, 1.15, 1);
  envelope.position.y = Y + 15;
  envelope.castShadow = true;
  g.add(envelope);
  const band = cyl(7.05, 7.05, 2.4, M.balloonYellow, 12);
  band.position.y = Y + 14;
  g.add(band);
  const skirt = cyl(4.6, 1.6, 5, M.balloonYellow, 12);
  skirt.position.y = Y + 7.4;
  g.add(skirt);
  // The basket and its ropes up to the skirt
  g.add(box(2.6, 2, 2.6, M.basket, 0, Y, 0));
  for (const [x, z] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const rope = box(0.1, 4.4, 0.1, M.dark, x * 1.3, Y + 3, z * 1.3);
    rope.rotation.set(-z * 0.07, 0, x * 0.07);
    g.add(rope);
  }
  // The tether down to a deeply driven peg so it stays grounded on slopes
  const tether = box(0.12, Y + 1.0, 0.12, M.dark, 1.5, Y / 2 - 0.8, 1.5);
  tether.rotation.set(-0.25, 0, 0.25);
  g.add(tether);
  g.add(box(0.55, 2.4, 0.55, M.wood, 2.4, -0.7, 2.4));
  return g;
}

// An old bus left in a field long ago: faded yellow, flat tyres sunk in
// the grass, rust down its side and a young tree growing up by the door
function oldBus() {
  const g = new THREE.Group();
  const bus = new THREE.Group();
  bus.rotation.set(0, 0.4, 0.04);
  bus.add(box(4.6, 4, 15, M.bus, 0, 2.9, 0));
  bus.add(box(4.7, 0.6, 15.1, M.rust, 0, 1.1, 0));
  bus.add(box(4.4, 0.6, 14.4, M.bus, 0, 5.1, 0));
  // Front bumper and headlights
  bus.add(box(4.8, 0.5, 0.6, M.steel, 0, 1.0, 7.6));
  for (const x of [-1.5, 1.5]) {
    bus.add(box(0.7, 0.5, 0.2, M.headlight, x, 1.9, 7.55));
  }
  // Windows down both sides and the windscreen
  for (let i = 0; i < 6; i++) {
    bus.add(box(4.7, 1.4, 1.6, M.glass, 0, 3.6, -5.5 + i * 2.1));
  }
  bus.add(box(3.8, 1.8, 0.2, M.glass, 0, 3.4, 7.5));
  // Rust patches, and the wheels pushed out slightly so they read cleanly
  bus.add(box(4.72, 1.2, 2.4, M.rust, 0, 2, -3));
  for (const z of [-4.8, 4.6]) {
    for (const x of [-2.35, 2.35]) {
      const wheel = cyl(1.05, 1.05, 0.65, M.dark, 8);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, 0.6, z);
      bus.add(wheel);
    }
  }
  g.add(bus);
  // A young low-poly tree growing up beside it (trunk extended below y=0)
  const trunk = cyl(0.3, 0.45, 5.5, M.log, 6);
  trunk.position.set(7.5, 1.3, 1);
  g.add(trunk);
  for (const [ox, oy, oz, r] of [
    [0, 5.2, 0, 2.2],
    [1.1, 4.6, 0.7, 1.5],
    [-1.0, 4.7, -0.6, 1.5],
  ]) {
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), M.leaf);
    crown.position.set(7.5 + ox, oy, 1 + oz);
    crown.castShadow = true;
    crown.receiveShadow = true;
    g.add(crown);
  }
  return g;
}

// A hilltop radio telescope: concrete plinth, pedestal and yoke holding a
// giant tilted white parabolic dish aimed skyward, with a 3-strut receiver
// horn and a little equipment shed below.
function radioDish() {
  const g = new THREE.Group();
  // Concrete foundation plinth extending deep below y=0 for sloped hills
  const plinth = cyl(5.2, 6.2, 5.2, M.concrete, 8);
  plinth.position.y = -1.6;
  g.add(plinth);
  // Pedestal tower and steel yoke
  const ped = cyl(2.0, 2.6, 7.5, M.concrete, 8);
  ped.position.y = 4.6;
  g.add(ped);
  g.add(box(5.6, 1.1, 2.4, M.steel, 0, 8.6, 0));
  for (const x of [-2.4, 2.4]) {
    g.add(box(0.9, 3.4, 2.0, M.steel, x, 10.6, 0));
  }
  // Tilted parabolic dish assembly
  const head = new THREE.Group();
  head.position.set(0, 12.2, 0);
  head.rotation.x = -0.78;
  // Parabolic bowl via LatheGeometry (open concave dish)
  const profile = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    profile.push(new THREE.Vector2(t * 9.5, t * t * 3.2));
  }
  // Its inside and outside as faces of their own: a DoubleSide material would
  // be one more shader, set up as the dish first comes into view
  const inside = new THREE.LatheGeometry(profile, 16);
  const outside = inside.clone();
  outside.index.array.reverse();
  for (let i = 0; i < outside.attributes.normal.array.length; i++)
    outside.attributes.normal.array[i] *= -1;
  const dishGeo = mergeGeometries([inside, outside]);
  const dishMesh = new THREE.Mesh(dishGeo, M.dish);
  dishMesh.castShadow = true;
  dishMesh.receiveShadow = true;
  head.add(dishMesh);
  // Back hub housing
  const hub = cyl(2.6, 2.2, 1.4, M.steel, 10);
  hub.position.y = -0.6;
  head.add(hub);
  // Three tripod struts converging accurately onto the focal feed horn
  const up = new THREE.Vector3(0, 1, 0);
  const tip = new THREE.Vector3(0, 8.1, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const base = new THREE.Vector3(Math.sin(a) * 5.6, 1.1, Math.cos(a) * 5.6);
    const dir = new THREE.Vector3().subVectors(tip, base);
    const strut = box(0.28, dir.length(), 0.28, M.steel);
    strut.position.addVectors(base, tip).multiplyScalar(0.5);
    strut.quaternion.setFromUnitVectors(up, dir.normalize());
    head.add(strut);
  }
  const feed = cyl(0.9, 0.5, 1.4, M.balloonRed, 8);
  feed.position.y = 8.4;
  head.add(feed);
  g.add(head);
  // Small equipment shed beside the plinth (foundation sunk below y=0)
  g.add(box(4.6, 5.0, 3.6, M.steel, 7.6, 0.5, 2.2));
  g.add(box(5.0, 0.4, 4.0, M.slate, 7.6, 3.1, 2.2));
  g.add(box(0.5, 0.5, 0.2, M.headlight, 7.6, 2.2, 4.05));
  return g;
}

// An old mine dug into a rocky outcrop: layered boulders, a timber-framed
// dark portal, compact rails on a stone embankment with an ore cart, and
// a lit lantern.
function oldMine() {
  const g = new THREE.Group();
  // Overlapping rocky outcrop masses sunk below y=0 to blend with hillside
  for (const [x, y, z, r, sx, sy, sz] of [
    [0, 1.2, -6.5, 8.2, 1.25, 0.85, 0.95],
    [-6.2, 0.2, -5.2, 5.2, 1.1, 0.75, 1.0],
    [5.8, 0.0, -5.8, 5.4, 1.0, 0.7, 0.95],
  ]) {
    const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), M.stone);
    rock.scale.set(sx, sy, sz);
    rock.position.set(x, y, z);
    rock.castShadow = true;
    rock.receiveShadow = true;
    g.add(rock);
  }
  // Stone/earth embankment under portal and rails so track never floats
  g.add(box(5.2, 3.0, 10.5, M.stoneDark, 0, -1.5, 4.2));
  // The entrance and its timbers
  g.add(box(4.4, 5, 2, M.dark, 0, 2.5, 0.8));
  for (const x of [-2.6, 2.6]) g.add(box(0.8, 7.5, 0.8, M.log, x, 2.2, 1.8));
  g.add(box(6.6, 0.9, 1, M.log, 0, 6.2, 1.8));
  // Compact rails out of the tunnel, sleepers under them, and the cart
  for (const x of [-0.9, 0.9]) g.add(box(0.2, 0.25, 8.0, M.steel, x, 0.3, 5.5));
  for (let i = 0; i < 5; i++) {
    g.add(box(2.8, 0.2, 0.5, M.plank, 0, 0.1, 2.2 + i * 1.7));
  }
  const cart = new THREE.Group();
  cart.position.set(0, 0.5, 6.8);
  cart.add(box(2.6, 1.6, 3.2, M.rust, 0, 1.2, 0));
  cart.add(box(2.2, 0.6, 2.8, M.stoneDark, 0, 2.1, 0));
  for (const z of [-1.0, 1.0]) {
    for (const x of [-1.2, 1.2]) {
      const w = cyl(0.45, 0.45, 0.3, M.dark, 8);
      w.rotation.z = Math.PI / 2;
      w.position.set(x, 0.4, z);
      cart.add(w);
    }
  }
  g.add(cart);
  // A lantern hung on the frame
  g.add(box(0.5, 0.8, 0.5, M.gold, 2.6, 5, 2.4));
  return g;
}

// A little shrine high in the mountains: a deep stone plinth, red posts
// under a steep roof with a bell, and compact strings of coloured prayer
// flags anchored to poles sunk deep for steep peaks
function mountainShrine() {
  const g = new THREE.Group();
  // Deep stone foundation skirt so peaks never expose floating corners
  g.add(box(7, 4.5, 6, M.stoneDark, 0, -1.25, 0));
  for (const [x, z] of [
    [-2.4, -2],
    [2.4, -2],
    [-2.4, 2],
    [2.4, 2],
  ]) {
    g.add(box(0.6, 5, 0.6, M.shrine, x, 3.5, z));
  }
  g.add(box(4.4, 2.2, 0.4, M.wood, 0, 2.2, -2));
  const roof = cyl(0, 5.6, 3.4, M.slate, 4);
  roof.rotation.y = Math.PI / 4;
  roof.position.y = 7.6;
  g.add(roof);
  const bell = cyl(0.4, 0.8, 1, M.gold, 8);
  bell.position.set(0, 5.3, 1.2);
  g.add(bell);
  // Prayer flags out to four compact poles (radius 8.5, anchored to y=-4)
  const colours = [
    M.flagBlue,
    M.flagWhite,
    M.flagRed,
    M.flagGreen,
    M.flagYellow,
  ];
  for (const a of [0.6, 2.2, 3.8, 5.4]) {
    const px = Math.sin(a) * 8.5;
    const pz = Math.cos(a) * 8.5;
    g.add(box(0.32, 11, 0.32, M.wood, px, 1.5, pz));
    for (let i = 1; i <= 5; i++) {
      const k = i / 6;
      const sag = Math.sin(k * Math.PI) * 1.0;
      const flag = box(0.9, 1.1, 0.08, colours[i % colours.length]);
      flag.position.set(px * k, 8.5 - (8.5 - 6.8) * k - sag, pz * k);
      flag.rotation.y = a + Math.PI / 2;
      flag.castShadow = false;
      g.add(flag);
    }
  }
  return g;
}

export const FIND_MODELS = {
  seaplaneWreck,
  hermitCabin,
  standingStones,
  shipwreck,
  fireLookout,
  hotSpring,
  whaleBones,
  pirateChest,
  houseboat,
  sunkenSpire,
  cropCircle,
  tetheredBalloon,
  oldBus,
  radioDish,
  oldMine,
  mountainShrine,
};

function canMergeFindMesh(obj) {
  if (!obj.isMesh || !obj.geometry || obj.userData?.conformToGround) {
    return false;
  }
  const m = obj.material;
  if (!m || Array.isArray(m) || !m.color) return false;
  if (m.transparent || m.opacity < 1 || m.map) return false;
  if (m.side !== THREE.FrontSide) return false;
  if (
    m.emissive &&
    (m.emissive.r > 0 || m.emissive.g > 0 || m.emissive.b > 0)
  ) {
    return false;
  }
  return Boolean(obj.castShadow && obj.receiveShadow);
}

function mergeStaticFindMeshes(root) {
  root.updateMatrixWorld(true);
  const candidates = [];
  root.traverse((obj) => {
    if (canMergeFindMesh(obj)) candidates.push(obj);
  });
  if (candidates.length < 2) return;

  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const relMatrix = new THREE.Matrix4();
  const geos = [];
  const merged = [];

  for (const mesh of candidates) {
    const src = mesh.geometry;
    if (!src.attributes?.position) continue;
    const g = src.index ? src.toNonIndexed() : src.clone();
    relMatrix.multiplyMatrices(rootInv, mesh.matrixWorld);
    g.applyMatrix4(relMatrix);
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const attr of Object.keys(g.attributes)) {
      if (attr !== 'position' && attr !== 'normal') g.deleteAttribute(attr);
    }
    const count = g.attributes.position.count;
    const col = new Float32Array(count * 3);
    const {r, g: cg, b} = mesh.material.color;
    for (let i = 0; i < count; i++) {
      col[i * 3] = r;
      col[i * 3 + 1] = cg;
      col[i * 3 + 2] = b;
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geos.push(g);
    merged.push(mesh);
  }

  if (geos.length < 2) {
    for (const g of geos) g.dispose();
    return;
  }

  const combined = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  if (!combined) return;

  const keptGeos = new Set();
  const mergedSet = new Set(merged);
  root.traverse((obj) => {
    if (obj.isMesh && !mergedSet.has(obj) && obj.geometry) {
      keptGeos.add(obj.geometry);
    }
  });
  for (const mesh of merged) {
    mesh.parent?.remove(mesh);
    if (!keptGeos.has(mesh.geometry)) mesh.geometry.dispose();
  }

  // Prune child groups left empty after merging their meshes
  const prune = (node) => {
    for (let i = node.children.length - 1; i >= 0; i--) {
      const child = node.children[i];
      prune(child);
      if (
        !child.isMesh &&
        child.children.length === 0 &&
        Object.keys(child.userData || {}).length === 0
      ) {
        node.remove(child);
      }
    }
  };
  prune(root);

  const out = new THREE.Mesh(combined, mergedFindMat);
  out.castShadow = true;
  out.receiveShadow = true;
  root.add(out);
}

// A find's model (finds.js `model`), or an empty group if there's no
// such builder
export function buildFindModel(name) {
  const build = FIND_MODELS[name];
  const g = build ? build() : new THREE.Group();
  mergeStaticFindMeshes(g);
  g.name = `find-${name}`;
  return g;
}
