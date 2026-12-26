// --- HOT AIR BALLOONS: THE MODEL ---
// One shape for every balloon, drawn all together in a single draw call: a
// tall envelope of puffed gores, its skirt, a wicker basket on ropes with
// three people aboard, and the burner's flame. The envelope's panels can be
// laid out in four patterns (stripes, a ring of colours, zigzags, a swirl)
// and each balloon has three paints of its own, both picked in the vertex
// shader. So are the light of the flame through the cloth at night, the low
// sun glowing through it by day, and a passenger's waving arm: all per
// corner, so it costs little more than a tree.
//
// Its middle is the envelope's, sized by HOT_AIR in hot-air-logic.js.
import * as THREE from 'three';
import {ART_PAINTED} from './art-style.js';
import {createMaterial} from './constants.js';

const GORES = 12;
// The envelope's outline from the crown to the mouth: [radius, height]
const OUTLINE = [
  [0, 27.5],
  [8, 26.6],
  [15.5, 23.6],
  [21.4, 18.4],
  [25, 11.6],
  [26, 4],
  [24.7, -4],
  [21.4, -12],
  [16.8, -20],
  [11.8, -27.5],
  [7.4, -34],
];
const RINGS = OUTLINE.length - 1;
// The seams between gores are drawn in this much, so each one puffs out
const SEAM = 0.945;
const SKIRT = [
  [7.4, -34],
  [6.1, -37.6],
];

// What a corner belongs to (aPart): fixed colours, cloth, flame or an arm
const PART = {solid: 0, cloth: 1, flame: 2, arm: 3};
// Where the flame starts, and the shoulder of the arm that waves
const FLAME_Y = -42;
const FLAME_HEIGHT = 11;
const SHOULDER = [1.35, -44.1, 1.2];

export const HOT_AIR_PATTERNS = 4;
// Set as the wave, leaves only the cloth and the flame: you're in its basket,
// which has a model of its own (basket-model.js)
export const CLOTH_ONLY = -1;

// Three paints each: [main, second, trim]
export const HOT_AIR_PAINTS = [
  [0xd8432f, 0xf7e9cb, 0xf0b23c], // red and cream
  [0x2a939c, 0xf7e9cb, 0xf07a55], // teal, cream and coral
  [0xf08a2e, 0xf9cf4a, 0xd8432f], // orange and yellow
  [0x3565b8, 0x8ecbe8, 0xf9f1dc], // blues
  [0xe5719b, 0xf9e3d3, 0x8657a8], // pink and plum
  [0xf4c33f, 0x3f9a68, 0xf7e9cb], // yellow and green
  [0x8457ab, 0xf6a65b, 0xf7e9cb], // plum and apricot
  [0xc93a48, 0x2f4f86, 0xf9cf4a], // crimson, navy and gold
].map((trio) => trio.map((hex) => new THREE.Color(hex)));

const WICKER = 0xa9743c;
const WICKER_DARK = 0x74491f;
const ROPE = 0x5a4630;
const STEEL = 0x767b82;
const SKIN = [0xf0c39a, 0xb97a50, 0xe3ab7e];
const COATS = [0x3f6fb0, 0xd9604a, 0xe8b93f];
const HAIR = [0x3a2a20, 0x241a16, 0xb5673a];

// Which paint (0, 1 or 2) each pattern gives the panel at gore g, ring k,
// `below` its diagonal or above
function panelPaints(g, k, below) {
  const crown = k === 0;
  const mouth = k >= RINGS - 1;
  const stripes = crown || mouth ? 2 : g % 2;
  const ring = crown ? 0 : [0, 1, 2, 1][g % 4];
  const step = k + (below ? 1 : 0);
  const zigzag = [2, 0, 0, 1, 2, 1, 0, 0, 1, 2, 0][step];
  const swirl = crown ? 2 : (g + k) % 4 < 2 ? 0 : 1;
  return [stripes, ring, zigzag, swirl];
}

function buildGeometry() {
  const position = [];
  const normal = [];
  const color = [];
  const slots = [];
  const part = [];
  const c = new THREE.Color();

  const add = (points, normals, hex, kind, paints = [0, 0, 0, 0]) => {
    c.set(hex);
    points.forEach((p, i) => {
      position.push(...p);
      normal.push(...normals[i]);
      color.push(c.r, c.g, c.b);
      slots.push(...paints);
      part.push(kind);
    });
  };

  // --- The envelope: each gore is two halves, from seam to middle to seam
  const columns = GORES * 2;
  const at = ([r, y], col) => {
    const a = ((col % columns) / columns) * Math.PI * 2;
    const reach = r * (col % 2 ? 1 : SEAM);
    return [Math.sin(a) * reach, y, Math.cos(a) * reach];
  };
  // A corner's normal: out from the outline, turned a little toward the
  // middle of its own gore so the puffs show when it's drawn smooth
  const normalAt = (line, k, col, toward) => {
    const before = line[Math.max(0, k - 1)];
    const after = line[Math.min(line.length - 1, k + 1)];
    const dr = after[0] - before[0];
    const dy = after[1] - before[1];
    const len = Math.hypot(dr, dy);
    const a = ((col + (col % 2 ? 0 : toward * 0.55)) / columns) * Math.PI * 2;
    const out = k === 0 && line === OUTLINE ? 0 : -dy / len;
    const up = k === 0 && line === OUTLINE ? 1 : dr / len;
    return [Math.sin(a) * out, up, Math.cos(a) * out];
  };
  const cloth = (line, paintsAt) => {
    for (let k = 0; k < line.length - 1; k++) {
      for (let col = 0; col < columns; col++) {
        const g = Math.floor(col / 2);
        const left = col % 2 === 0;
        const toward = (i) => (i === col ? 1 : -1);
        const corner = (kk, i) => [
          at(line[kk], i),
          normalAt(line, kk, i, toward(i)),
        ];
        const a = corner(k, col);
        const b = corner(k, col + 1);
        const d = corner(k + 1, col);
        const e = corner(k + 1, col + 1);
        // The two halves' diagonals mirror each other, which makes zigzags
        const tris = left
          ? [
              [[a, d, b], false],
              [[b, d, e], true],
            ]
          : [
              [[a, e, b], false],
              [[a, d, e], true],
            ];
        for (const [tri, below] of tris) {
          if (line === OUTLINE && k === 0 && tri.includes(a) && tri.includes(b))
            continue; // (the crown comes to a point)
          add(
            tri.map((v) => v[0]),
            tri.map((v) => v[1]),
            0xffffff,
            PART.cloth,
            paintsAt(g, k, below)
          );
        }
      }
    }
  };
  cloth(OUTLINE, panelPaints);
  cloth(SKIRT, () => [0, 2, 1, 2]);

  // --- Solid parts, from three's own shapes
  const place = (geo, hex, kind = PART.solid) => {
    const flat = geo.index ? geo.toNonIndexed() : geo;
    const p = flat.attributes.position;
    const n = flat.attributes.normal;
    for (let i = 0; i < p.count; i += 3) {
      const ids = [i, i + 1, i + 2];
      add(
        ids.map((j) => [p.getX(j), p.getY(j), p.getZ(j)]),
        ids.map((j) => [n.getX(j), n.getY(j), n.getZ(j)]),
        hex,
        kind
      );
    }
    flat.dispose();
    geo.dispose();
  };
  const box = (w, h, d, x, y, z) =>
    new THREE.BoxGeometry(w, h, d).translate(x, y, z);

  // The basket, wider at its rim: a wicker body with a darker foot and rim
  const taper = new THREE.CylinderGeometry(4.1, 3.5, 4.4, 4, 1);
  taper.rotateY(Math.PI / 4).translate(0, -48.4, 0);
  place(taper.toNonIndexed(), WICKER);
  place(box(5.5, 0.7, 5.5, 0, -50.5, 0), WICKER_DARK);
  for (const s of [-1, 1]) {
    place(box(6.4, 0.7, 0.7, 0, -46.1, s * 2.85), WICKER_DARK);
    place(box(0.7, 0.7, 6.4, s * 2.85, -46.1, 0), WICKER_DARK);
  }
  // Ropes from its corners up to the mouth, and the burner on its frame
  const rope = (from, to, thick, hex) => {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const geo = new THREE.CylinderGeometry(
      thick,
      thick,
      a.distanceTo(b),
      3,
      1,
      true
    );
    geo.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        b.clone().sub(a).normalize()
      )
    );
    a.lerp(b, 0.5);
    place(geo.translate(a.x, a.y, a.z), hex);
  };
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      rope([x * 2.7, -46, z * 2.7], [x * 4.3, -37.4, z * 4.3], 0.16, ROPE);
    }
    rope([x * 3.4, -42.4, 0], [0, -42.4, 0], 0.14, STEEL);
  }
  place(
    new THREE.CylinderGeometry(0.9, 0.7, 1.4, 6).translate(0, -42.6, 0),
    STEEL
  );

  // The flame: a slim teardrop, coloured by height in the shader
  const teardrop = [
    [0.5, 0],
    [1.7, 2.6],
    [1.2, 5.5],
    [0.01, FLAME_HEIGHT],
  ].map(([r, y]) => new THREE.Vector2(r, FLAME_Y + y));
  place(new THREE.LatheGeometry(teardrop, 6), 0x000000, PART.flame);

  // Three people looking out over the rim, one with an arm to wave
  [
    [1, 1.2],
    [-1.4, 0.7],
    [0, -1.5],
  ].forEach(([x, z], i) => {
    place(
      new THREE.CylinderGeometry(0.6, 0.85, 2.8, 5).translate(x, -44.9, z),
      COATS[i]
    );
    place(
      new THREE.IcosahedronGeometry(0.72, 0).translate(x, -42.9, z),
      SKIN[i]
    );
    const hair = new THREE.ConeGeometry(0.8, 0.8, 6);
    place(hair.translate(x, -42.15, z), HAIR[i]);
  });
  const arm = box(0.42, 2.2, 0.42, 0, 1.1, 0);
  arm.translate(...SHOULDER);
  place(arm, COATS[0], PART.arm);

  const geo = new THREE.BufferGeometry();
  const set = (name, data, size) =>
    geo.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  set('position', position, 3);
  set('normal', normal, 3);
  set('color', color, 3);
  set('aSlots', slots, 4);
  set('aPart', part, 1);
  return geo;
}

// Shared by every balloon: time (s), how dark it is (0 to 1), and how much
// low, clear sun there is to shine through the cloth
export const hotAirUniforms = {
  uHotAirTime: {value: 0},
  uHotAirNight: {value: 0},
  uHotAirSun: {value: 0},
};

const VERTEX_PARS = `
  attribute vec4 aSlots;
  attribute float aPart;
  attribute vec3 aPaintA;
  attribute vec3 aPaintB;
  attribute vec3 aPaintC;
  attribute vec4 aPattern;
  attribute vec3 aState; // how bright the flame is, a wave (0 to 1), phase
  uniform float uHotAirTime;
  uniform float uHotAirNight;
  uniform float uHotAirSun;
  varying vec3 vCloth;
`;

const glsl = (v) => `vec3(${v.map((n) => n.toFixed(2)).join(', ')})`;

function hotAirMaterial() {
  const mat = createMaterial({vertexColors: true, flatShading: true});
  mat.side = THREE.DoubleSide;
  // The short light that props use, whatever the hour (dayLight in
  // constants.js)
  if (mat.isMeshStandardMaterial) {
    mat.defines.BY_DAY = '';
    // Anime's softer light steps, as on the planes, or a hard line of shade
    // cuts across the cloth
    if (ART_PAINTED) mat.defines.ANIME_SOFT_LIGHT = '';
  }
  const base = mat.onBeforeCompile;
  mat.customProgramCacheKey = () => 'hotAirBalloon';
  mat.onBeforeCompile = function (shader, renderer) {
    base.call(this, shader, renderer);
    Object.assign(shader.uniforms, hotAirUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${VERTEX_PARS}\nvoid main() {`)
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
        if (aPart > 0.5 && aPart < 1.5) {
          float slot = dot(aSlots, aPattern);
          vColor.rgb = slot < 0.5 ? aPaintA : slot < 1.5 ? aPaintB : aPaintC;
        }`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (aState.y < -0.5 && (aPart < 0.5 || aPart > 2.5)) {
          transformed = vec3(0.0, ${FLAME_Y.toFixed(1)}, 0.0);
        } else if (aPart > 2.5) {
          // Down out of sight in the basket until there's someone to wave to
          float a = 0.35 + 0.5 * sin(uHotAirTime * 9.0 + aState.z);
          vec3 q = transformed - ${glsl(SHOULDER)};
          q.xy = mat2(cos(a), -sin(a), sin(a), cos(a)) * q.xy;
          transformed = ${glsl(SHOULDER)} + q * aState.y;
        } else if (aPart > 1.5) {
          float t = uHotAirTime * 23.0 + aState.z * 7.0;
          float up = transformed.y - ${FLAME_Y.toFixed(1)};
          // (over the burner you stand by, slimmer and higher)
          float own = step(aState.y, -0.5);
          transformed.xz *= aState.x * (1.0 - 0.5 * own);
          transformed.y = ${FLAME_Y.toFixed(1)} + 1.3 * own
            + up * aState.x * (0.9 + 0.14 * sin(t) + 0.08 * sin(t * 2.3));
        }`
      )
      // The haze takes care of the distance: they're seen from further off
      // than the near land's edge, where other props are thinned away
      .replace(
        'vDistanceXZ = length(customWorldPosition.xz - uCameraPosXZ);',
        `vDistanceXZ = 0.0;
        vCloth = vec3(0.0);
        if (aPart > 1.5 && aPart < 2.5) {
          vCloth = mix(vec3(1.0, 0.93, 0.62), vec3(1.0, 0.45, 0.1),
            smoothstep(0.1, 0.75, (position.y - ${FLAME_Y.toFixed(1)}) / ${FLAME_HEIGHT.toFixed(1)}));
        } else if (aPart > 0.5 && aPart < 1.5) {
          // Lit from inside by the flame, brightest down by the mouth
          float low = 1.0 - smoothstep(-34.0, 26.0, position.y);
          float lit = uHotAirNight * (0.3 + 0.9 * aState.x * (0.55 + 0.45 * low))
            * (0.3 + 0.7 * low);
          vCloth = vColor.rgb * vec3(1.0, 0.7, 0.42) * lit * 1.35;
          // The sun behind it shines through
          vec3 out3 = normalize(mat3(instanceMatrix) * normal);
          vec3 look = normalize(customWorldPosition.xyz - cameraPosition);
          float through = max(0.0, -dot(out3, uSunDirection));
          float toward = max(0.0, dot(look, uSunDirection));
          vCloth += vColor.rgb * vec3(1.0, 0.86, 0.62) * uHotAirSun
            * through * (0.24 + 0.36 * toward * toward);
        }`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'varying vec3 vCloth;\nvoid main() {')
      .replace(
        'vec3 totalEmissiveRadiance = emissive;',
        'vec3 totalEmissiveRadiance = vCloth;'
      );
  };
  return mat;
}

/** A mesh that draws up to `max` balloons (setHotAirBalloon each, then count). */
export function createHotAirMesh(max) {
  const geo = buildGeometry();
  const own = (name, size) => {
    const attr = new THREE.InstancedBufferAttribute(
      new Float32Array(max * size),
      size
    );
    attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute(name, attr);
  };
  own('aPaintA', 3);
  own('aPaintB', 3);
  own('aPaintC', 3);
  own('aPattern', 4);
  own('aState', 3);
  const mesh = new THREE.InstancedMesh(geo, hotAirMaterial(), max);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.name = 'hotAirBalloons';
  mesh.count = 0;
  return mesh;
}

/** The i-th balloon drawn: its matrix, paints and pattern, and its state. */
export function setHotAirBalloon(mesh, i, matrix, look) {
  const a = mesh.geometry.attributes;
  const paints = HOT_AIR_PAINTS[look.paint % HOT_AIR_PAINTS.length];
  mesh.setMatrixAt(i, matrix);
  a.aPaintA.setXYZ(i, paints[0].r, paints[0].g, paints[0].b);
  a.aPaintB.setXYZ(i, paints[1].r, paints[1].g, paints[1].b);
  a.aPaintC.setXYZ(i, paints[2].r, paints[2].g, paints[2].b);
  for (let k = 0; k < 4; k++) {
    a.aPattern.setComponent(i, k, look.pattern === k ? 1 : 0);
  }
  a.aState.setXYZ(i, look.flame, look.wave, look.phase);
}

/** Shows the first `count` balloons set. */
export function showHotAirBalloons(mesh, count) {
  mesh.count = count;
  if (!count) return;
  mesh.instanceMatrix.needsUpdate = true;
  const a = mesh.geometry.attributes;
  for (const name of ['aPaintA', 'aPaintB', 'aPaintC', 'aPattern', 'aState']) {
    a[name].needsUpdate = true;
  }
}

/** Every pattern and paint side by side, for the model debug page. */
export function buildHotAirPreview() {
  const n = HOT_AIR_PAINTS.length;
  const mesh = createHotAirMesh(n);
  const m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    m.makeTranslation(((i % 4) - 1.5) * 62, 51 + Math.floor(i / 4) * 86, 0);
    setHotAirBalloon(mesh, i, m, {
      paint: i,
      pattern: i % HOT_AIR_PATTERNS,
      flame: i % 2,
      wave: 1,
      phase: i,
    });
  }
  showHotAirBalloons(mesh, n);
  return mesh;
}
