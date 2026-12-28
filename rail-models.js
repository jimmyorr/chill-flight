// --- THE COAST RAILWAY: THE MODELS ---
// Its track, stone viaducts and tunnel mouths, built along the line
// rail-logic.js finds, and the train: Polyfork's countryside railway set,
// baked small into train-kit.js (scripts/bake-train.js).
// Everything is painted by corner, for the small boats' material. The whole
// line is one geometry in order from south to north, so train.js can draw
// just the stretch in reach as one draw call.
import * as THREE from 'three';
import {ART_PAINTED} from './art-style.js';
import {POLYFORK_SCALE} from './boat-models.js';
import {RAIL, archUnder, railAt, viaductSpans} from './rail-logic.js';
import {TRAIN_KIT} from './train-kit.js';

const {STEP, HALF, PIER} = RAIL;
const K = POLYFORK_SCALE;

const GAUGE = 0.72 * K;
const STONE = [0x9c9184, 0xa79b8c, 0x91877b, 0xada293];
const STONE_DARK = 0x7d746a;
const COPING = 0xbdb2a0;
const BALLAST = 0x87867f;
const BALLAST_SIDE = 0x787870;
const STEEL = 0x8d8782;
const SLEEPER = 0x5e4a38;
const BUFFER = 0xa83a30;

// --- BUILDING IN COLORS ---
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _n = new THREE.Vector3();
const _color = new THREE.Color();

// Collects painted faces. Each is wound to look away from a point behind it
// (`from`), or toward it (`toward`: the insides of arches and tunnels).
export class Builder {
  constructor() {
    this.pos = [];
    this.col = [];
    this.nrm = [];
  }

  get corners() {
    return this.pos.length / 3;
  }

  quad(a, b, c, d, hex, from, toward = false) {
    // (the longer of its two diagonals' halves gives the way it faces, as
    // arches start from nothing)
    _a.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    _b.set(d[0] - b[0], d[1] - b[1], d[2] - b[2]);
    _n.crossVectors(_a, _b).normalize();
    const out =
      _n.x * ((a[0] + c[0]) / 2 - from[0]) +
      _n.y * ((a[1] + c[1]) / 2 - from[1]) +
      _n.z * ((a[2] + c[2]) / 2 - from[2]);
    if (out < 0 !== toward) {
      [b, d] = [d, b];
      _n.negate();
    }
    _color.set(hex);
    for (const p of [a, b, c, a, c, d]) {
      this.pos.push(p[0], p[1], p[2]);
      this.col.push(_color.r, _color.g, _color.b);
      this.nrm.push(_n.x, _n.y, _n.z);
    }
  }

  tri(a, b, c, hex, from, toward = false) {
    _a.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    _b.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    _n.crossVectors(_a, _b).normalize();
    const out =
      _n.x * ((a[0] + b[0] + c[0]) / 3 - from[0]) +
      _n.y * ((a[1] + b[1] + c[1]) / 3 - from[1]) +
      _n.z * ((a[2] + b[2] + c[2]) / 3 - from[2]);
    if (out < 0 !== toward) {
      [b, c] = [c, b];
      _n.negate();
    }
    _color.set(hex);
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.col.push(_color.r, _color.g, _color.b);
      this.nrm.push(_n.x, _n.y, _n.z);
    }
  }

  // A model's geometry, moved and turned by `matrix`
  model(geo, matrix) {
    const g = geo.clone().applyMatrix4(matrix);
    for (const [to, from] of [
      [this.pos, g.attributes.position],
      [this.col, g.attributes.color],
      [this.nrm, g.attributes.normal],
    ]) {
      for (const v of from.array) to.push(v);
    }
  }

  geometry(compact = true) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    for (const [name, values, Type, top] of [
      ['color', this.col, Uint16Array, 65535],
      ['normal', this.nrm, Int8Array, 127],
    ]) {
      if (!compact) {
        g.setAttribute(name, new THREE.Float32BufferAttribute(values, 3));
        continue;
      }
      // Smaller numbers do for these. Each takes four, one unused, as the
      // graphics chip wants them in fours
      const out = new Type((values.length / 3) * 4);
      for (let i = 0, o = 0; i < values.length; i += 3, o += 4) {
        for (let k = 0; k < 3; k++) {
          out[o + k] = Math.round(values[i + k] * top);
        }
      }
      g.setAttribute(
        name,
        new THREE.InterleavedBufferAttribute(
          new THREE.InterleavedBuffer(out, 4),
          3,
          0,
          true
        )
      );
    }
    g.computeBoundingSphere();
    return g;
  }
}

// A point `side` to the right of the line and `up` over the rails there
const off = (p, side, up) => [p.x - p.tz * side, p.y + up, p.z + p.tx * side];

// Faces along the line between the points of a cross-section ([side, up,
// color to the next one, or null for a gap]), looking away from `core`
function strip(b, line, f0, f1, profile, core) {
  for (let f = f0; f < f1; f++) {
    const p = railAt(line, f, {});
    const q = railAt(line, f + 1, {});
    const from = off(p, core[0], core[1]);
    for (let k = 0; k < profile.length - 1; k++) {
      const [s0, u0, hex] = profile[k];
      const [s1, u1] = profile[k + 1];
      if (hex === null) continue;
      b.quad(
        off(p, s0, u0),
        off(p, s1, u1),
        off(q, s1, u1),
        off(q, s0, u0),
        hex,
        from
      );
    }
  }
}

function track(b, line, f0, f1) {
  for (let f = f0; f < f1; f++) {
    const land = line.kinds[f] !== 'bridge' || line.kinds[f + 1] !== 'bridge';
    if (land) {
      strip(
        b,
        line,
        f,
        f + 1,
        [
          [-9, -4.2, BALLAST_SIDE],
          [-5.6, -0.9, BALLAST],
          [5.6, -0.9, BALLAST_SIDE],
          [9, -4.2, null],
        ],
        [0, -20]
      );
    }
  }
  for (const s of [-GAUGE, GAUGE]) {
    strip(
      b,
      line,
      f0,
      f1,
      [
        [s - 0.3, -0.95, STEEL],
        [s - 0.3, 0, STEEL],
        [s + 0.3, 0, STEEL],
        [s + 0.3, -0.95, null],
      ],
      [s, -0.5]
    );
  }
}

function sleepers(b, line, f0, f1) {
  const each = 3.4 / STEP;
  for (let k = Math.ceil(f0 / each); k * each < f1; k++) {
    const p = railAt(line, k * each, {});
    const c = (s, a) => {
      const o = off(p, s, -0.55);
      return [o[0] + p.tx * a, o[1], o[2] + p.tz * a];
    };
    const L = 4.3;
    const w = 0.6;
    b.quad(c(-L, -w), c(L, -w), c(L, w), c(-L, w), SLEEPER, off(p, 0, -5));
  }
}

// One arch of a viaduct with half a pier at each end, open as high as
// there's room for
const COLS = 8;
function viaductSpan(b, line, span, k) {
  const at = (f) => railAt(line, f, {});
  const {f0: a, f1: end, rise} = span;
  const w = end - a;
  const from = a + PIER / 2 / STEP;
  const to = end - PIER / 2 / STEP;
  const len = to - from;
  const stone = STONE[(k * 7) % STONE.length];
  const middle = at(a + w / 2);
  // Down in the middle of the opening, which its inside faces
  const hollow = off(middle, 0, -4.4 - rise);
  const foot = (f) => {
    const i = Math.max(0, Math.min(line.n - 1, Math.round(f)));
    return Math.max(8, Math.min(line.ground[i], line.y[i] - 8) - 14);
  };
  for (let c = 0; c < COLS; c++) {
    // Closer together where the arch springs
    const u0 = -Math.cos((c / COLS) * Math.PI);
    const u1 = -Math.cos(((c + 1) / COLS) * Math.PI);
    const p = at(from + (len * (u0 + 1)) / 2);
    const q = at(from + (len * (u1 + 1)) / 2);
    const y0 = archUnder(rise, u0);
    const y1 = archUnder(rise, u1);
    for (const s of [-1, 1]) {
      // A ring of paler stone round the arch
      const r0 = off(p, s * HALF, Math.min(-1, y0 + 1.7));
      const r1 = off(q, s * HALF, Math.min(-1, y1 + 1.7));
      const back = off(p, 0, -4);
      b.quad(off(p, s * HALF, -1), off(q, s * HALF, -1), r1, r0, stone, back);
      b.quad(
        r0,
        r1,
        off(q, s * HALF, y1),
        off(p, s * HALF, y0),
        COPING,
        off(p, 0, y0)
      );
    }
    b.quad(
      off(p, -HALF, y0),
      off(p, HALF, y0),
      off(q, HALF, y1),
      off(q, -HALF, y1),
      STONE_DARK,
      hollow,
      true
    );
  }
  // Its piers: half of one at each end (the next span has the rest)
  for (const [e0, e1] of [
    [a, from],
    [to, end],
  ]) {
    const p = at(e0);
    const q = at(e1);
    const bottom = foot((e0 + e1) / 2);
    for (const s of [-1, 1]) {
      const A = off(p, s * HALF, -1);
      const B = off(q, s * HALF, -1);
      const C = off(q, s * (HALF + 0.6), 0);
      const D = off(p, s * (HALF + 0.6), 0);
      C[1] = bottom;
      D[1] = bottom;
      b.quad(A, B, C, D, STONE[(k * 5 + 1) % STONE.length], off(p, 0, -5));
    }
  }
  for (const e of [from, to]) {
    const p = at(e);
    const bottom = foot(e);
    const A = off(p, -HALF, archUnder(rise, 1));
    const B = off(p, HALF, archUnder(rise, 1));
    b.quad(
      A,
      B,
      [B[0], bottom, B[2]],
      [A[0], bottom, A[2]],
      STONE_DARK,
      hollow,
      true
    );
  }
  // Coping and low walls along the top, and the bed between
  const whole = [Math.round(a), Math.round(end)];
  for (const s of [-1, 1]) {
    strip(
      b,
      line,
      ...whole,
      [
        [s * (HALF - 1.4), -1, COPING],
        [s * (HALF - 1.4), 1.6, COPING],
        [s * (HALF + 0.7), 1.6, COPING],
        [s * (HALF + 0.7), -1.4, COPING],
        [s * HALF, -1.4, null],
      ],
      [s * (HALF - 0.4), 0]
    );
  }
  strip(
    b,
    line,
    ...whole,
    [
      [-HALF, -1, BALLAST],
      [HALF, -1, null],
    ],
    [0, -9]
  );
}

// A tunnel's mouth: a stone face with a round-headed opening, wings into
// the hill either side, and its lining a little way in
function portal(b, line, f, dir) {
  const W = 7.4;
  const SPRING = 9;
  const TOP = SPRING + W;
  const N = 10;
  // `a` units in from its face
  const inside = (a) => {
    const q = railAt(
      line,
      Math.max(0, Math.min(line.n - 1.01, f + (dir * a) / STEP)),
      {}
    );
    return (s, u) => off(q, s, u);
  };
  const deep = inside(60)(0, 8);
  const ring = [
    [-W, -4],
    [-W, SPRING],
  ];
  for (let k = 1; k < N; k++) {
    const t = Math.PI - (k / N) * Math.PI;
    ring.push([Math.cos(t) * W, SPRING + Math.sin(t) * W]);
  }
  ring.push([W, SPRING], [W, -4]);
  const E = W + 1.9;
  const outer = ring.map(([s, u]) =>
    u <= SPRING
      ? [Math.sign(s) * E, u]
      : [(s * E) / W, SPRING + ((u - SPRING) * E) / W]
  );
  const front = inside(-3.6);
  const face = inside(-3);
  const H = TOP + 9;
  const WING = 34;
  for (let k = 0; k < ring.length - 1; k++) {
    b.quad(
      front(...ring[k]),
      front(...ring[k + 1]),
      front(...outer[k + 1]),
      front(...outer[k]),
      COPING,
      deep
    );
    // The wall over it
    const [s0] = outer[k];
    const [s1] = outer[k + 1];
    if (Math.abs(s1 - s0) > 0.01) {
      b.quad(
        face(...outer[k]),
        face(...outer[k + 1]),
        face(s1, H),
        face(s0, H),
        STONE[1],
        deep
      );
    }
  }
  const back = inside(3);
  for (const s of [-1, 1]) {
    b.quad(
      face(s * E, -10),
      face(s * WING, -10),
      face(s * WING, H * 0.72),
      face(s * E, H),
      STONE[1],
      deep
    );
    b.quad(
      face(s * E, H),
      face(s * WING, H * 0.72),
      back(s * WING, H * 0.72),
      back(s * E, H),
      COPING,
      back(0, 0)
    );
  }
  // Its body back into the hill: roof and sides, where the ground is cut
  for (let d = 0; d < 3; d++) {
    const u = inside(-3 + d * 26);
    const v = inside(23 + d * 26);
    const core = u(0, 5);
    b.quad(u(-E, H), u(E, H), v(E, H), v(-E, H), STONE[2], core);
    for (const s of [-1, 1]) {
      b.quad(
        u(s * E, H),
        v(s * E, H),
        v(s * E, -6),
        u(s * E, -6),
        STONE[1],
        core
      );
    }
  }
  // The lining, dark from a little way in: the hill's own slope would come
  // through further on
  const end = inside(4);
  for (let k = 0; k < ring.length - 1; k++) {
    b.quad(
      front(...ring[k]),
      end(...ring[k]),
      end(...ring[k + 1]),
      front(...ring[k + 1]),
      0x3a3631,
      front(0, SPRING),
      true
    );
  }
  b.quad(end(-W, -4), end(W, -4), end(W, TOP), end(-W, TOP), 0x0c0b0a, deep);
}

// The end of the track: a beam with two buffers on posts
function bufferStop(b, line, f, dir) {
  const p = railAt(line, f, {});
  const at = (s, u, a) => {
    const o = off(p, s, u);
    return [o[0] + p.tx * a * dir, o[1], o[2] + p.tz * a * dir];
  };
  const box = (s0, s1, u0, u1, a0, a1, hex) => {
    const mid = at((s0 + s1) / 2, (u0 + u1) / 2, (a0 + a1) / 2);
    const c = (s, u, a) => at(s ? s1 : s0, u ? u1 : u0, a ? a1 : a0);
    b.quad(c(0, 0, 0), c(1, 0, 0), c(1, 1, 0), c(0, 1, 0), hex, mid);
    b.quad(c(0, 0, 1), c(1, 0, 1), c(1, 1, 1), c(0, 1, 1), hex, mid);
    b.quad(c(0, 0, 0), c(0, 0, 1), c(0, 1, 1), c(0, 1, 0), hex, mid);
    b.quad(c(1, 0, 0), c(1, 0, 1), c(1, 1, 1), c(1, 1, 0), hex, mid);
    b.quad(c(0, 1, 0), c(1, 1, 0), c(1, 1, 1), c(0, 1, 1), hex, mid);
  };
  for (const s of [-GAUGE, GAUGE]) {
    box(s - 0.6, s + 0.6, -1, 3.4, 0, 1.4, SLEEPER);
    box(s - 0.8, s + 0.8, 2.6, 4.2, 2.8, 4, STEEL);
  }
  box(-5, 5, 2.4, 4.4, 1.4, 2.8, BUFFER);
}

// One of the baked models as a geometry, `lower` metres lower
function kitGeometry(name, lower = 0) {
  const {corners, faces, paints, data} = TRAIN_KIT[name];
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer;
  const at = new Int16Array(bytes, 0, corners * 3);
  const ids = new Uint16Array(bytes, corners * 6, faces * 3);
  const paint = new Uint8Array(bytes, corners * 6 + faces * 6, faces);
  const colors = paints.map((hex) => new THREE.Color(hex));
  const pos = new Float32Array(faces * 9);
  const col = new Float32Array(faces * 9);
  for (let i = 0; i < faces * 3; i++) {
    const v = ids[i] * 3;
    pos[i * 3] = (at[v] / 500) * K;
    pos[i * 3 + 1] = (at[v + 1] / 500 - lower) * K;
    pos[i * 3 + 2] = (at[v + 2] / 500) * K;
    colors[paint[(i / 3) | 0]].toArray(col, i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

let stationGeo = null;
/** The station's building with its platform to either side. */
export function stationGeometry() {
  if (stationGeo) return stationGeo;
  const b = new Builder();
  b.model(kitGeometry('station'), new THREE.Matrix4());
  const platform = kitGeometry('platform');
  for (const z of [-12, -8, -4, 16, 20, 24]) {
    b.model(platform, new THREE.Matrix4().makeTranslation(0, 0, z * K));
  }
  stationGeo = b.geometry(false);
  return stationGeo;
}

/** Where a station stands, `f` points along the line (one at each end). */
export const stationPoints = (line) => [
  RAIL.STATION_AT,
  line.n - 1 - RAIL.STATION_AT,
];

/** Where the model of the one `f` points along goes: {x, y, z, yaw}. */
export function stationPlace(line, f) {
  const p = railAt(line, f, {});
  return {x: p.x, y: p.y - 0.55 * K, z: p.z, yaw: Math.atan2(p.tx, p.tz)};
}

/**
 * The whole line: {near (sleepers), all (everything else), sections}, both
 * geometries in order from the south, with sections[i] = {x, y, z (its
 * middle), near, all (its first corner in each)} and one more at the end
 * for where the last one stops.
 */
export const SECTION = 24; // Points in each
export function lineGeometry(line) {
  const all = new Builder();
  const near = new Builder();
  const spans = viaductSpans(line);
  const stations = stationPoints(line);
  const sections = [];
  let k = 0;
  for (let f = 0; f < line.n - 1; f += SECTION) {
    const f1 = Math.min(line.n - 1, f + SECTION);
    const m = railAt(line, (f + f1) / 2, {});
    sections.push({
      x: m.x,
      y: m.y,
      z: m.z,
      near: near.corners,
      all: all.corners,
    });
    track(all, line, f, f1);
    sleepers(near, line, f, f1);
    for (; k < spans.length && spans[k].f0 < f1; k++) {
      viaductSpan(all, line, spans[k], k);
    }
    for (let i = f; i < f1; i++) {
      if (line.kinds[i] !== 'tunnel') continue;
      if (line.kinds[i - 1] !== 'tunnel') portal(all, line, i, 1);
      if (line.kinds[i + 1] !== 'tunnel') portal(all, line, i, -1);
    }
    for (const at of stations) {
      if (at < f || at >= f1) continue;
      const {x, y, z, yaw} = stationPlace(line, at);
      all.model(
        stationGeometry(),
        new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z)
      );
    }
    if (f === 0) bufferStop(all, line, 0, 1);
    if (f1 === line.n - 1) bufferStop(all, line, f1, -1);
  }
  sections.push({near: near.corners, all: all.corners});
  return {near: near.geometry(), all: all.geometry(), sections};
}

// --- THE TRAIN ---
// Its middles stand on the origin, wheels at y = 0, facing +z.
const RAIL_TOP = 0.27; // The models' rails (m)
const ENGINE_LENGTH = 12;
const TENDER_LENGTH = 7.3;
const COACH_LENGTH = 15.5;
const COUPLING = 0.55;
export const COACHES = 4;
// The chimney and lamp, from the middle of the engine and tender
export const CHIMNEY = {y: 4.2 * K, z: 0};
export const LAMP = {y: 1.6 * K, z: 0};

/**
 * {engine (with its tender), coach, glass (one coach's windows, for the
 * houses' window material), shadow (a unit box), cars: [{length (units),
 * coach}] from the front, length}
 */
export function trainModels() {
  const b = new Builder();
  const gap = ENGINE_LENGTH + COUPLING + TENDER_LENGTH;
  const engineZ = (gap / 2 - ENGINE_LENGTH / 2) * K;
  const tenderZ = (-gap / 2 + TENDER_LENGTH / 2) * K;
  const put = (name, z) =>
    b.model(
      kitGeometry(name, RAIL_TOP),
      new THREE.Matrix4().makeTranslation(0, 0, z)
    );
  put('engine', engineZ);
  put('tender', tenderZ);
  CHIMNEY.z = engineZ + (ENGINE_LENGTH / 2 - 1.35) * K;
  LAMP.z = engineZ + 6.3 * K;

  const body = kitGeometry('coach', RAIL_TOP);
  const glass = kitGeometry('glass', RAIL_TOP);
  // All pane, no frame (terrain-geometry.js, houseWindowMat)
  const n = glass.attributes.position.count;
  const plain = (size, v) =>
    new THREE.BufferAttribute(new Float32Array(n * size).fill(v), size);
  glass.deleteAttribute('color');
  glass.setAttribute('aTrimMask', plain(1, 0));
  glass.setAttribute('aTrimColor', plain(3, 0));
  glass.setAttribute('aGlassUv', plain(2, 0.2));

  const cars = [{length: gap * K, coach: false}];
  for (let i = 0; i < COACHES; i++) {
    cars.push({length: COACH_LENGTH * K, coach: true});
  }
  const length =
    cars.reduce((sum, c) => sum + c.length, 0) + COACHES * COUPLING * K;
  return {engine: b.geometry(), coach: body, glass, cars, length};
}
export const CAR_GAP = COUPLING * K;

/** One puff of steam, about 1 in radius: a ball with a few lumps. */
export function puffGeometry() {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.attributes.position;
  const lumps = [
    [0.8, 0.5, 0.33],
    [-0.7, 0.6, -0.4],
    [0.1, -0.35, 0.93],
    [-0.3, 0.2, 0.93],
    [0.5, 0.1, -0.86],
  ].map((l) => new THREE.Vector3(...l).normalize());
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let r = 0.86;
    for (const l of lumps) r += 0.42 * Math.max(0, v.dot(l) - 0.62);
    v.multiplyScalar(r);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.deleteAttribute('uv');
  if (ART_PAINTED) {
    // Rounded, as the clouds are
    const nrm = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      nrm.setXYZ(i, v.x, v.y, v.z);
    }
  } else g.computeVertexNormals();
  return g;
}
