// --- A SCARF ON THE WIND ---
// The skier's (ski.js), wrapped round the neck by skierBody (ski-models.js)
// with two loose ends down the back. Each end is a chain of points in the
// world, held at the neck: the air holds them back, so they stream out behind
// at speed, swing wide in a turn, float up on the way down from a jump and
// hang once you stop. Drawn as two strips of cloth in one small mesh, with a
// material the game already has.
import * as THREE from 'three';

const SCARF = {
  STEP: 1 / 120, // Seconds; the same swing at any frame rate
  MOST: 14, // Steps in a frame: longer ones slow it down instead
  GRAVITY: 38,
  AIR: 3.6, // How hard the air holds on to the cloth
  FLAP: 1.1, // How much it ripples, for how fast it's going
  CALM: 5, // How soon it stops swinging on the neck, stood still
  STILL: 0.16, // and how much sooner for each unit/s: the air steadies it
  BREEZE: 5, // What stirs it when nothing else does (units/s)
};
// The two ends: where they come out at the neck (as skierBody is measured),
// how many links, how long each and half how wide
const ENDS = [
  {from: [-0.22, 2.1, -0.56], links: 9, long: 0.36, wide: 0.19, phase: 0},
  {from: [0.18, 2.06, -0.58], links: 6, long: 0.35, wide: 0.17, phase: 2.1},
];
const APART = ENDS[0].wide + ENDS[1].wide + 0.05; // Side by side, not through
// What it lies over rather than going through: the head, the shoulders and the
// hips, as balls
const BODY = [
  [0, 2.8, 0, 0.72],
  [0, 1.6, 0, 0.82],
  [0, 0.1, 0, 0.8],
].map(([x, y, z, r]) => ({at: new THREE.Vector3(x, y, z), r}));
// and the pack, as a box with room round it for the cloth's width and ripples:
// half as wide, its top and its back
const PACK = {wide: 0.72, low: 0.3, top: 1.9, back: -1.3};

/** The scarf's points, with nowhere to be yet (stepScarf puts them). */
export const newScarf = () => ({
  ready: false, // Set it back to false after a jump cut
  time: 0,
  owed: 0,
  ends: ENDS.map(({links}) => ({
    held: new THREE.Vector3(),
    now: Array.from({length: links + 1}, () => new THREE.Vector3()),
    was: Array.from({length: links + 1}, () => new THREE.Vector3()),
  })),
});

const _held = new THREE.Vector3();
const _v = new THREE.Vector3();
const _d = new THREE.Vector3();
const _side = new THREE.Vector3();
const _unchest = new THREE.Matrix4();
const _balls = BODY.map(() => new THREE.Vector3());

// Moves p out of the pack, over its top or off its back, whichever's nearer
function clearPack(p, chest) {
  _d.copy(p).applyMatrix4(_unchest);
  if (Math.abs(_d.x) > PACK.wide || _d.y < PACK.low || _d.z > -0.3) return;
  const [up, out] = [PACK.top - _d.y, _d.z - PACK.back];
  if (up <= 0 || out <= 0) return;
  if (up < out) _d.y = PACK.top;
  else _d.z = PACK.back;
  p.copy(_d.applyMatrix4(chest));
}

// Moves p, on the second end, to the side of q, as far down the first
function clearOther(p, q, before, size) {
  _d.subVectors(p, before).normalize();
  _v.copy(_side).addScaledVector(_d, -_side.dot(_d)).normalize();
  _d.subVectors(p, q);
  const aside = _d.dot(_v);
  // (less so once one's well above the other)
  const over = Math.sqrt(Math.max(0, _d.lengthSq() - aside * aside));
  const gap = APART * size - over * 0.5;
  if (aside < gap) p.addScaledVector(_v, gap - aside);
}

/**
 * Moves it on by `delta` seconds. chest is skierBody's matrix in the world and
 * floor(x, z) the snow under it, if there's any near.
 */
export function stepScarf(scarf, delta, chest, floor = null) {
  const size = chest.getMaxScaleOnAxis();
  _side.setFromMatrixColumn(chest, 0).normalize();
  _unchest.copy(chest).invert();
  BODY.forEach(({at}, k) => _balls[k].copy(at).applyMatrix4(chest));
  if (!scarf.ready) {
    // Out over the pack and hanging down behind it
    scarf.ends.forEach((end, e) => {
      const {from, long} = ENDS[e];
      end.held.set(...from).applyMatrix4(chest);
      end.now.forEach((p, i) => {
        if (i) {
          _d.set(0, i < 4 ? -0.2 : -1, i < 4 ? -1 : 0);
          _d.transformDirection(chest);
          p.copy(end.now[i - 1]).addScaledVector(_d, long * size);
        } else p.copy(end.held);
        end.was[i].copy(p);
      });
    });
    scarf.ready = true;
    scarf.owed = 0;
  }
  scarf.owed += delta;
  const steps = Math.min(SCARF.MOST, Math.floor(scarf.owed / SCARF.STEP));
  scarf.owed = Math.min(SCARF.STEP, scarf.owed - steps * SCARF.STEP);
  if (!steps) return;
  const {STEP, GRAVITY, AIR, FLAP, BREEZE} = SCARF;
  const keep = Math.exp(-AIR * STEP);
  const {CALM, STILL} = SCARF;
  scarf.ends.forEach((end, e) => {
    const {from, long, phase} = ENDS[e];
    const {held, now, was} = end;
    _held.set(...from).applyMatrix4(chest);
    const link = long * size;
    const hx = (_held.x - held.x) / steps;
    const hy = (_held.y - held.y) / steps;
    const hz = (_held.z - held.z) / steps;
    const speed = Math.hypot(hx, hy, hz) / STEP;
    const gust = (BREEZE + Math.min(110, speed)) * FLAP * STEP * STEP;
    // (ripples run down it, quicker the faster it's going)
    const rate = 5 + Math.min(16, speed * 0.24);
    const calm = Math.exp(-(CALM + STILL * Math.min(110, speed)) * STEP);
    for (let n = 0; n < steps; n++) {
      if (!e) scarf.time += STEP;
      const t = scarf.time * rate + phase;
      held.x += hx;
      held.y += hy;
      held.z += hz;
      now[0].copy(held);
      for (let i = 1; i < now.length; i++) {
        const p = now[i];
        _v.subVectors(p, was[i]).multiplyScalar(keep);
        _v.x = hx + (_v.x - hx) * calm;
        _v.y = hy + (_v.y - hy) * calm;
        _v.z = hz + (_v.z - hz) * calm;
        was[i].copy(p);
        const wave = Math.sin(t - i * 0.95);
        const lift = Math.sin(t * 0.73 - i * 1.2 + 1.7);
        p.add(_v).addScaledVector(_side, wave * gust);
        p.y += lift * gust * 0.8 - GRAVITY * STEP * STEP;
      }
      for (let pass = 0; pass < 5; pass++) {
        for (let i = 1; i < now.length; i++) {
          const p = now[i];
          // Clear of them, and of the snow
          for (let k = 0; k < BODY.length; k++) {
            _d.subVectors(p, _balls[k]);
            const far = _d.length();
            const r = BODY[k].r * size;
            if (far < r && far > 1e-4) p.addScaledVector(_d, r / far - 1);
          }
          clearPack(p, chest);
          if (e) clearOther(p, scarf.ends[0].now[i], now[i - 1], size);
          if (floor) p.y = Math.max(p.y, floor(p.x, p.z) + 0.08);
          // Not folded back on itself, and no longer than it is
          if (i > 1) {
            _d.subVectors(p, now[i - 2]);
            const far = _d.length();
            const least = link * 1.35;
            if (far < least && far > 1e-4) {
              p.addScaledVector(_d, (least / far - 1) * 0.3);
            }
          }
          _d.subVectors(p, now[i - 1]);
          const far = _d.length();
          if (far < 1e-4) continue;
          // (each gives half way, but for the one held at the neck)
          const by = link / far - 1;
          p.addScaledVector(_d, i > 1 ? by / 2 : by);
          if (i > 1) now[i - 1].addScaledVector(_d, -by / 2);
        }
      }
    }
    held.copy(_held);
  });
}

const FRINGE = 3;
const triangles = ENDS.reduce((n, {links}) => n + (links * 2 + FRINGE) * 2, 0);

/** Its cloth: a mesh of `material`, drawn from its points by drawScarf. */
export function scarfMesh(material, outfit) {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const a = new THREE.BufferAttribute(new Float32Array(triangles * 9), 3);
    if (name !== 'color') a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(name, a);
  }
  g.attributes.normal.array.fill(0.577);
  const mesh = new THREE.Mesh(g, material);
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  dyeScarf(mesh, outfit);
  return mesh;
}

/** Dyes it to go with an outfit (skierOutfit), with a stripe near each end. */
export function dyeScarf(mesh, {scarf, scarfStripe}) {
  const {array} = mesh.geometry.attributes.color;
  const plain = new THREE.Color(scarf);
  const stripe = new THREE.Color(scarfStripe);
  let o = 0;
  for (const {links} of ENDS) {
    const faces = links * 2 + FRINGE;
    for (let f = 0; f < faces * 2; f++) {
      const i = (f % faces) >> 1;
      const c = f % faces < links * 2 && links - i === 2 ? stripe : plain;
      for (let k = 0; k < 3; k++, o += 3) c.toArray(array, o);
    }
  }
  mesh.geometry.attributes.color.needsUpdate = true;
}

const _edge = new THREE.Vector3();
const _along = new THREE.Vector3();
const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const LEFT = Array.from({length: 12}, () => new THREE.Vector3());
const RIGHT = LEFT.map((v) => v.clone());
const _tips = Array.from({length: FRINGE}, () => new THREE.Vector3());
const _w = [new THREE.Vector3(), new THREE.Vector3()];

/** Lays the cloth along its points, from their neck (chest: stepScarf). */
export function drawScarf(mesh, scarf, chest) {
  const size = chest.getMaxScaleOnAxis();
  const {position, normal} = mesh.geometry.attributes;
  const [out, nrm] = [position.array, normal.array];
  // (from the neck, as numbers this far out are too coarse for a graphics card)
  const o = scarf.ends[0].now[0];
  let at = 0;
  const tri = (a, b, c) => {
    _n.subVectors(b, a).cross(_p.subVectors(c, a)).normalize();
    for (const v of [a, b, c]) {
      v.toArray(out, at);
      _n.toArray(nrm, at);
      at += 3;
    }
  };
  scarf.ends.forEach(({now}, e) => {
    const {wide, phase} = ENDS[e];
    const last = now.length - 1;
    _edge.setFromMatrixColumn(chest, 0).normalize();
    for (let i = 0; i <= last; i++) {
      _along.subVectors(now[Math.min(last, i + 1)], now[Math.max(0, i - 1)]);
      _along.normalize();
      // (its edge carried down from the link before, rippling a little)
      _edge.addScaledVector(_along, -_edge.dot(_along)).normalize();
      _n.crossVectors(_along, _edge);
      const twist = Math.sin(scarf.time * 4 + phase - i * 0.7) * 0.09 * i;
      _d.copy(_edge).addScaledVector(_n, twist).normalize();
      _d.multiplyScalar(wide * size * (i ? 1 : 0.7));
      LEFT[i].subVectors(now[i], o).add(_d);
      RIGHT[i].subVectors(now[i], o).sub(_d);
    }
    const [a, b] = [LEFT[last], RIGHT[last]];
    _tips.forEach((tip, k) => {
      tip.lerpVectors(a, b, (k + 0.5) / FRINGE);
      tip.addScaledVector(_along, 0.2 * size);
    });
    for (const back of [false, true]) {
      const face = (p, q, r) => (back ? tri(p, r, q) : tri(p, q, r));
      for (let i = 0; i < last; i++) {
        face(LEFT[i], RIGHT[i], RIGHT[i + 1]);
        face(LEFT[i], RIGHT[i + 1], LEFT[i + 1]);
      }
      _tips.forEach((tip, k) => {
        _w[0].lerpVectors(a, b, k / FRINGE);
        _w[1].lerpVectors(a, b, (k + 1) / FRINGE);
        face(_w[0], _w[1], tip);
      });
    }
  });
  position.needsUpdate = normal.needsUpdate = true;
  mesh.matrix.makeTranslation(o.x, o.y, o.z);
  mesh.matrixWorldNeedsUpdate = true;
}
