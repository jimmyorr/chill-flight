// --- SKIING SNOW SURFACE EFFECTS (SPARKLES & SPINDRIFT) ---
// Close-range snow effects adapted from dxu/wobble-fx/snow (sparkle.mjs and
// stream.mjs) reserved for skiing (mid/high/ultra presets):
// - Sun-glinting snow sparkles: a single vertex-culled additive Points draw
//   call on a 2-ring world-snapped lattice. ~97% of vertices reject before
//   rasterization; only crystal faces aligned with the sun+view half-vector
//   flash as tiny glints.
// - Low spindrift: an instanced batch of thin, faint, wind-aligned snow wisps
//   hugging the snow, mostly along crests. They come in gusts while the
//   weather is windy or it snows, and never on a calm day
//   (ChillFlightLogic.snowGust), so the skis' own spray stands out.
//
// Both share a 12x12 terrain vertex grid (same pattern as grass.js) and are
// created and warmed lazily on the first skiing frame behind ski.js's black
// transition curtain: 0 s boot load penalty, 0 VRAM and 0 draw calls during
// flight, and zero mid-run shader hitches.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {state} from './state.js';
import {CHUNK_SIZE, WATER_LEVEL, roadSnowUniforms} from './constants.js';
import {WIND_DIR_X, WIND_DIR_Z} from './terrain-gen.js';
import {scene} from './scene.js';
import {skyUniforms} from './sky-uniforms.js';
import {camera, dirLight, hemiLight, renderer} from './sky.js';
import {
  animationUniforms,
  chunks,
  getElevation,
  windUniforms,
} from './terrain-geometry.js';
import {sampleGroundColor} from './terrain-chunks.js';
import {precipitation} from './weather-manager.js';
import {extraSnowHeight} from './tire-tracks.js';
import {isSkiing} from './ski.js';

const GRID = 12;
const FADE_LOW = 65;
const FADE_HIGH = 155;

const _windLen = Math.hypot(WIND_DIR_X, WIND_DIR_Z) || 1;
const _windX = WIND_DIR_X / _windLen;
const _windZ = WIND_DIR_Z / _windLen;

// Shared 12x12 terrain vertex height + colour grid (exact low-poly triangles)
const groundData = new Float32Array(GRID * GRID * 4);
const groundTex = new THREE.DataTexture(
  groundData,
  GRID,
  GRID,
  THREE.RGBAFormat,
  THREE.FloatType
);
groundTex.magFilter = THREE.NearestFilter;
groundTex.minFilter = THREE.NearestFilter;

const sharedUniforms = {
  uGround: {value: groundTex},
  uGroundOrigin: {value: new THREE.Vector2()},
  uGroundStep: {value: 50},
  uRoadSnow: roadSnowUniforms.uRoadSnow,
  uSunDir: skyUniforms.sunDirection,
  uSunColor: {value: new THREE.Color(1, 0.96, 0.88)},
  uSkyColor: {value: new THREE.Color(0.55, 0.72, 0.95)},
  uTime: animationUniforms.uTime,
  uCamAhead: {value: new THREE.Vector2(0, -1)},
  uPxScale: {value: 1},
  uSparkleFade: {value: 0},
  uSpindriftFade: {value: 0},
};

const GROUND_SAMPLE_GLSL = /* glsl */ `
  uniform sampler2D uGround;
  uniform vec2 uGroundOrigin;
  uniform float uGroundStep;
  uniform float uRoadSnow;

  // Triangle-interpolated ground height, colour and normal matching grass.js
  bool sampleSnowGround(vec2 wxz, out float h, out vec3 n, out float snowW) {
    vec2 g = (wxz - uGroundOrigin) / uGroundStep;
    if (g.x < 0.0 || g.y < 0.0 || g.x >= ${(GRID - 1).toFixed(1)} || g.y >= ${(GRID - 1).toFixed(1)}) {
      h = 0.0;
      n = vec3(0.0, 1.0, 0.0);
      snowW = 0.0;
      return false;
    }
    vec2 cell = floor(g);
    vec2 f = g - cell;
    vec2 baseUv = (cell + 0.5) / ${GRID}.0;
    float du = 1.0 / ${GRID}.0;
    vec4 gA = texture2D(uGround, baseUv);
    vec4 gB = texture2D(uGround, baseUv + vec2(0.0, du));
    vec4 gC = texture2D(uGround, baseUv + vec2(du, du));
    vec4 gD = texture2D(uGround, baseUv + vec2(du, 0.0));
    vec4 ground;
    vec2 slope;
    if (f.x + f.y <= 1.0) {
      ground = gA + (gD - gA) * f.x + (gB - gA) * f.y;
      slope = vec2(gD.x - gA.x, gB.x - gA.x) / uGroundStep;
    } else {
      ground = gC + (gB - gC) * (1.0 - f.x) + (gD - gC) * (1.0 - f.y);
      slope = vec2(gC.x - gB.x, gC.x - gD.x) / uGroundStep;
    }
    h = ground.x;
    n = normalize(vec3(-slope.x, 1.0, -slope.y));
    vec3 c = ground.yzw;
    float loaded = step(0.01, c.r + c.g + c.b);
    float white = smoothstep(0.54, 0.80, min(c.r, min(c.g, c.b)));
    float settled = smoothstep(0.22, 0.72, uRoadSnow) * smoothstep(0.35, 0.75, n.y);
    snowW = max(white, settled) * loaded
          * step(${(WATER_LEVEL + 1.5).toFixed(1)}, h)
          * smoothstep(0.40, 0.68, n.y);
    return snowW > 0.02;
  }
`;

// --- CANDIDATE 4: VERTEX-CULLED SUN-GLINTING SNOW SPARKLES ---
const SPARKLE_ACROSS = {low: 0, mid: 44, high: 56, ultra: 64};

const SPARKLE_VERTEX = /* glsl */ `
  attribute float aIndex;
  uniform float uSparkleFade;
  uniform float uPxScale;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec2 uCamAhead;
  varying vec3 vColor;
  varying float vSize;
  varying float vPrism;
  ${GROUND_SAMPLE_GLSL}

  // Float-safe Dave Hoskins hash (no sin precision drift far north)
  vec3 hash32(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yzz) * p3.zyx);
  }

  vec3 rainbow(float x) {
    return clamp(1.5 - abs(4.0 * vec3(x) - vec3(1.0, 2.0, 3.0)), 0.0, 1.0);
  }

  void main() {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vColor = vec3(0.0);
    vSize = 0.0;
    vPrism = 0.0;
    if (uSparkleFade <= 0.002) return;

    float across = ACROSS;
    float perRing = across * across;
    float ring = floor(aIndex / perRing);
    float local = aIndex - ring * perRing;
    float row = floor(local / across);
    float col = local - row * across;

    // Two world-snapped rings ahead of the camera so glints stay locked to snow
    float spacing = ring < 0.5 ? 1.5 : 3.1;
    float ahead = ring < 0.5 ? 30.0 : 84.0;
    vec2 center = cameraPosition.xz + uCamAhead * ahead;
    vec2 baseCell = floor(center / spacing);
    vec2 cell = baseCell + vec2(col, row) - 0.5 * across;

    // Wrap cell coordinates before hashing so precision stays sharp far north
    vec2 wrapped = mod(cell, 4096.0);
    vec3 r0 = hash32(wrapped + ring * 137.0);
    vec2 wxz = (cell + r0.xy) * spacing;

    // Keep ring 0 and ring 1 cleanly separated without doubling up in the center
    float distXZ = length(wxz - cameraPosition.xz);
    if (ring < 0.5 && distXZ > 62.0) return;
    if (ring >= 0.5 && (distXZ < 46.0 || distXZ > 135.0)) return;

    float h;
    vec3 up;
    float snowW;
    if (!sampleSnowGround(wxz, h, up, snowW)) return;

    // Allow sunlit and gently grazing slopes to glint
    float sunFace = smoothstep(-0.08, 0.22, dot(up, uSunDir));
    if (sunFace <= 0.001) return;

    vec3 place = vec3(wxz.x, h + 0.36, wxz.y);
    vec3 viewVec = cameraPosition - place;
    float far = length(viewVec);
    if (far < 4.0) return;
    vec3 viewDir = viewVec / far;

    // Reject behind camera quickly before facet tests
    vec4 clip = projectionMatrix * viewMatrix * vec4(place, 1.0);
    if (clip.w <= 0.0 || abs(clip.x) > clip.w * 1.05 || abs(clip.y) > clip.w * 1.05) {
      return;
    }

    // Test 4 random ice-crystal facet normals against half-vector (sun + view).
    // ~96-98% of points reject here before any fragment work runs.
    vec3 aim = normalize(uSunDir + viewDir);
    float best = 0.0;
    for (int i = 0; i < 4; i++) {
      vec3 rv = hash32(wrapped + vec2(float(i) * 41.3, ring * 73.1 + 19.7));
      float ang = 6.2831853 * rv.x;
      float upTilt = rv.y * 2.0 - 1.0;
      float sideR = sqrt(max(0.0, 1.0 - upTilt * upTilt));
      vec3 facet = normalize(up * 0.90 + vec3(cos(ang) * sideR, upTilt, sin(ang) * sideR));
      best = max(best, dot(facet, aim));
    }
    float exact = 0.978;
    float flash = smoothstep(exact, 0.998, best);
    if (flash <= 0.002) return;

    // Heavy-tailed brightness from wobble-fx sparkle.mjs: a few blaze, most twinkle
    float luck = r0.z;
    float l2 = luck * luck;
    float l6 = l2 * l2 * l2;
    float l14 = l6 * l6 * l2;
    float strength = (0.42 + 0.68 * luck + 1.85 * l6 + 3.0 * l14)
                   * clamp(56.0 / far, 0.55, 1.35);

    float ringFade = ring < 0.5
      ? smoothstep(62.0, 42.0, distXZ) * smoothstep(4.0, 11.0, distXZ)
      : smoothstep(44.0, 60.0, distXZ) * smoothstep(135.0, 92.0, distXZ);

    vec3 r1 = hash32(wrapped + vec2(17.9, 91.3));
    float prism = step(0.68, r1.x);
    vec3 glint = uSunColor * vec3(0.95, 0.99, 1.10) * strength * flash * sunFace
               * snowW * ringFade * uSparkleFade * 2.1;
    if (prism > 0.5) {
      float shift = fract(r1.y + (1.0 - best) / (1.0 - exact));
      glint *= mix(vec3(1.0), 1.85 * rainbow(shift), 0.52);
    }
    if (max(glint.r, max(glint.g, glint.b)) < 0.018) return;

    float ptPx = clamp((2.5 + 3.8 * l6) * clamp(48.0 / far, 0.72, 1.35) * uPxScale, 2.2, 8.0 * uPxScale);
    vColor = glint;
    vSize = ptPx;
    vPrism = prism;
    gl_Position = clip;
    gl_PointSize = ptPx + 2.0;
  }
`;

const SPARKLE_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vSize;
  varying float vPrism;

  void main() {
    vec2 q = (gl_PointCoord - 0.5) * 2.0;
    float r2 = dot(q, q);
    if (r2 >= 1.0) discard;
    // Crisp pinpoint glint core with a delicate cross-star gleam on bright crystals
    float core = exp(-r2 * 10.5);
    float crossGleam = exp(-abs(q.x) * 13.0 - abs(q.y) * 2.5)
                     + exp(-abs(q.y) * 13.0 - abs(q.x) * 2.5);
    float body = core * 1.35 + crossGleam * 0.26 * (1.0 - r2);
    gl_FragColor = vec4(vColor * body, 0.0);
  }
`;

// --- LOW SPINDRIFT WISPS ---
const SPINDRIFT_COUNT = {low: 0, mid: 200, high: 260, ultra: 320};
const SPINDRIFT_SPAN = 148;

const SPINDRIFT_VERTEX = /* glsl */ `
  attribute vec4 aSeed; // homeX, homeZ, luck, phase
  uniform float uTime;
  uniform float uSpindriftFade;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyColor;
  uniform vec2 uCamAhead;
  varying vec2 vAt;
  varying vec3 vLit;
  varying float vFade;
  varying float vPhase;
  ${GROUND_SAMPLE_GLSL}

  const vec2 WIND = vec2(${_windX.toFixed(5)}, ${_windZ.toFixed(5)});

  // Organic meandering wind lanes adapted from wobble-fx snow/stream.mjs
  float windLane(vec2 p, float gone) {
    vec2 q = vec2(dot(p, WIND), dot(p, vec2(-WIND.y, WIND.x)));
    float bend = 0.55 * sin((q.x - gone) * 0.032 + q.y * 0.045)
               + 0.32 * sin((q.x - gone * 0.85) * 0.075 - q.y * 0.06 + 2.1);
    float lanes = sin((q.x - gone) * 0.022 + (q.y + bend * 14.0) * 0.14)
                + 0.5 * sin((q.x - gone * 1.15) * 0.055 + (q.y + bend * 14.0) * 0.31 + 1.3);
    return smoothstep(-0.2, 1.0, lanes);
  }

  void main() {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vFade = 0.0;
    vAt = vec2(0.0);
    vLit = vec3(1.0);
    vPhase = 0.0;
    if (uSpindriftFade <= 0.002) return;

    float luck = aSeed.z;
    float pace = 16.0 + 10.0 * luck;
    float gone = uTime * pace;
    vec2 middle = cameraPosition.xz + uCamAhead * 42.0;
    vec2 corner = middle - 0.5 * ${SPINDRIFT_SPAN.toFixed(1)};
    vec2 p = corner + mod(aSeed.xy * ${SPINDRIFT_SPAN.toFixed(1)} + WIND * gone - corner, ${SPINDRIFT_SPAN.toFixed(1)});

    float lane = windLane(p, uTime * 18.0);
    if (lane < 0.08) return;

    float h0;
    vec3 n0;
    float snow0;
    if (!sampleSnowGround(p, h0, n0, snow0)) return;

    float h1;
    vec3 n1;
    float snow1;
    bool hasNext = sampleSnowGround(p + WIND * 8.0, h1, n1, snow1);
    float slopeY = hasNext ? (h1 - h0) / 8.0 : 0.0;
    // Snow lifts off the crests: ground that stands above the land up and
    // down the wind from it. Elsewhere only a trace of it blows by
    float h2;
    vec3 n2;
    float snow2;
    float h3;
    vec3 n3;
    float snow3;
    float crest = 0.0;
    if (sampleSnowGround(p + WIND * 24.0, h2, n2, snow2)
        && sampleSnowGround(p - WIND * 24.0, h3, n3, snow3)) {
      crest = smoothstep(0.3, 3.0, h0 - 0.5 * (h2 + h3));
    }

    // Let wisps skim horizontally over ridges without turning vertical on cliffs
    vec3 wind3 = normalize(vec3(WIND.x, clamp(slopeY, -0.22, 0.24), WIND.y));

    float len = 9.0 + 13.0 * luck;
    float tall = 0.35 + 0.4 * fract(luck * 7.13);
    vec3 basePos = vec3(p.x, h0 + tall * 0.5 + 0.1, p.y);
    vec3 toCam = cameraPosition - basePos;
    float far = length(toCam);
    if (far < 18.0) return;
    vec3 viewDir = toCam / far;

    // Build ribbon in 3D world space: length follows wind3, width stays low
    // and gently tilts toward the camera so it reads cleanly from both eye
    // level (skiing) and above (low flight) without ever flipping vertical.
    vec3 worldUp = normalize(vec3(0.0, 1.0, 0.0) - wind3 * wind3.y);
    vec3 crossCam = cross(wind3, viewDir);
    float crossLen = length(crossCam);
    vec3 billboardUp = crossLen > 0.05 ? crossCam / crossLen : worldUp;
    if (dot(billboardUp, worldUp) < 0.0) billboardUp = -billboardUp;
    vec3 ribbonUp = normalize(mix(worldUp, billboardUp, 0.45));

    vec2 local = position.xy * 2.0; // -1..1
    vec3 worldPos = basePos
      + wind3 * (local.x * len * 0.5)
      + ribbonUp * (local.y * tall * 0.5);
    vec4 mvPos = viewMatrix * vec4(worldPos, 1.0);
    if (mvPos.z > -3.0) return;

    vec2 edge = abs(p - middle) / (0.5 * ${SPINDRIFT_SPAN.toFixed(1)});
    float boxFade = smoothstep(1.0, 0.62, max(edge.x, edge.y));
    // None close by, where a wisp grows into a long scratch over the slope
    float nearFade = smoothstep(18.0, 48.0, far);
    // Fade ribbons viewed strictly edge-on so they stay soft wisps
    float sideView = smoothstep(0.14, 0.48, crossLen);

    // Henyey-Greenstein forward scattering from wobble-fx airborne.mjs
    vec3 ray = -viewDir;
    float toward = dot(ray, uSunDir);
    float g = 0.68;
    float denom = max(0.08, 1.0 + g * g - 2.0 * g * toward);
    float phase = min(1.45, (1.0 - g * g) / (denom * sqrt(denom)) * 0.16 + 0.28);
    float lowSun = smoothstep(-0.04, 0.35, uSunDir.y) * (1.0 - smoothstep(0.3, 0.65, uSunDir.y));
    vec3 sunTint = mix(vec3(0.95, 0.97, 1.04), vec3(1.12, 0.94, 0.74), lowSun * max(0.0, toward));
    vLit = uSunColor * sunTint * phase + uSkyColor * 0.88;

    vAt = local;
    vPhase = aSeed.w * 40.0 + uTime * 0.9;
    vFade = 0.36 * lane * (0.3 + 0.7 * crest) * snow0 * boxFade * nearFade * sideView * uSpindriftFade;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const SPINDRIFT_FRAGMENT = /* glsl */ `
  varying vec2 vAt;
  varying vec3 vLit;
  varying float vFade;
  varying float vPhase;

  void main() {
    float ends = 1.0 - vAt.x * vAt.x;
    float vert = 1.0 - vAt.y * vAt.y;
    float body = ends * ends * vert;
    if (body <= 0.002) discard;
    float wisp = 0.60 + 0.40 * sin(vAt.x * 4.5 + vPhase) * cos(vAt.y * 2.2 - vPhase * 0.5);
    float a = clamp(body * wisp * vFade, 0.0, 0.3);
    if (a <= 0.003) discard;
    gl_FragColor = vec4(vLit, a);
  }
`;

let sparklePoints = null;
let spindriftMesh = null;
let builtPreset = null;
let lastOriginKey = '';
let lastComplete = false;
let framesSinceGrid = 0;
let hasSnowInGrid = false;

const _color = new THREE.Color();
const _camDir = new THREE.Vector3();

function presetKey() {
  if (state.SEGMENTS <= 20) return 'low';
  if (state.SEGMENTS <= 40) return 'mid';
  if (state.SEGMENTS <= 70) return 'high';
  return 'ultra';
}

function disposeMeshes() {
  if (sparklePoints) {
    scene.remove(sparklePoints);
    sparklePoints.geometry.dispose();
    sparklePoints.material.dispose();
    sparklePoints = null;
  }
  if (spindriftMesh) {
    scene.remove(spindriftMesh);
    spindriftMesh.geometry.dispose();
    spindriftMesh.material.dispose();
    spindriftMesh = null;
  }
}

function buildMeshes(key) {
  disposeMeshes();
  builtPreset = key;

  const across = SPARKLE_ACROSS[key] || 0;
  if (across > 0) {
    const total = across * across * 2;
    const pos = new Float32Array(total * 3);
    const indices = new Float32Array(total);
    for (let i = 0; i < total; i++) indices[i] = i;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aIndex', new THREE.BufferAttribute(indices, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: sharedUniforms,
      defines: {ACROSS: `${across.toFixed(1)}`},
      vertexShader: SPARKLE_VERTEX,
      fragmentShader: SPARKLE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      // Additive RGB while preserving destination alpha for anime outline-pass
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      fog: false,
    });
    sparklePoints = new THREE.Points(geo, mat);
    sparklePoints.name = 'snowSparkles';
    sparklePoints.frustumCulled = false;
    sparklePoints.renderOrder = 4;
    sparklePoints.visible = false;
    sparklePoints.userData.skipWaterReflection = true;
    scene.add(sparklePoints);
  }

  const driftCount = SPINDRIFT_COUNT[key] || 0;
  if (driftCount > 0) {
    const quad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    const rng = ChillFlightLogic.mulberry32(9091);
    const seeds = new Float32Array(driftCount * 4);
    for (let i = 0; i < driftCount; i++) {
      seeds[i * 4] = rng();
      seeds[i * 4 + 1] = rng();
      seeds[i * 4 + 2] = rng();
      seeds[i * 4 + 3] = rng();
    }
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    geo.instanceCount = driftCount;
    const mat = new THREE.ShaderMaterial({
      uniforms: sharedUniforms,
      vertexShader: SPINDRIFT_VERTEX,
      fragmentShader: SPINDRIFT_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      // Alpha blend RGB while keeping destination alpha intact for anime
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      fog: false,
    });
    spindriftMesh = new THREE.Mesh(geo, mat);
    spindriftMesh.name = 'snowSpindrift';
    spindriftMesh.frustumCulled = false;
    spindriftMesh.renderOrder = 4;
    spindriftMesh.visible = false;
    spindriftMesh.userData.skipWaterReflection = true;
    scene.add(spindriftMesh);
  }
}

function updateGroundGrid(cx, cz) {
  const step = CHUNK_SIZE / Math.max(1, state.SEGMENTS);
  const half = CHUNK_SIZE / 2;
  const ix0 = Math.floor((cx + half) / step) - GRID / 2 + 1;
  const iz0 = Math.floor((cz + half) / step) - GRID / 2 + 1;
  const key = `${ix0},${iz0},${step}`;
  framesSinceGrid++;
  if (key === lastOriginKey && lastComplete && framesSinceGrid < 30) {
    return;
  }
  lastOriginKey = key;
  framesSinceGrid = 0;
  let ready = true;
  let snowFound = false;
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const x = (ix0 + i) * step - half;
      const z = (iz0 + j) * step - half;
      if (
        !chunks.has(
          `${Math.round(x / CHUNK_SIZE)},${Math.round(z / CHUNK_SIZE)}`
        )
      ) {
        ready = false;
      }
      const k = (j * GRID + i) * 4;
      // The land alone: a jump is far smaller than a grid step, so its height
      // at one corner would lift the glints off the snow all round it
      groundData[k] = getElevation(x, z);
      if (sampleGroundColor(x, z, _color)) {
        groundData[k + 1] = _color.r;
        groundData[k + 2] = _color.g;
        groundData[k + 3] = _color.b;
        if (_color.r > 0.56 && _color.g > 0.56 && _color.b > 0.58) {
          snowFound = true;
        }
      } else {
        groundData[k + 1] = groundData[k + 2] = groundData[k + 3] = 0;
      }
    }
  }
  lastComplete = ready;
  hasSnowInGrid = snowFound;
  groundTex.needsUpdate = true;
  sharedUniforms.uGroundOrigin.value.set(ix0 * step - half, iz0 * step - half);
  sharedUniforms.uGroundStep.value = step;
}

let warmedKey = null;

export function updateSnowSurface() {
  if (!isSkiing()) {
    if (sparklePoints) sparklePoints.visible = false;
    if (spindriftMesh) spindriftMesh.visible = false;
    return;
  }

  const key = presetKey();
  if (key !== builtPreset) buildMeshes(key);
  if (!sparklePoints && !spindriftMesh) return;

  // On the first skiing frame for this preset (hidden behind ski.js's black
  // transition curtain), draw both meshes once even if fade is 0 (e.g. night)
  // so both shaders compile cleanly with 0 boot cost and zero mid-run hitches.
  const warming = warmedKey !== key;
  if (warming) warmedKey = key;

  const cam = camera.position;
  camera.getWorldDirection(_camDir);
  const aheadLen = Math.hypot(_camDir.x, _camDir.z);
  const ax = aheadLen > 0.001 ? _camDir.x / aheadLen : 0;
  const az = aheadLen > 0.001 ? _camDir.z / aheadLen : -1;
  sharedUniforms.uCamAhead.value.set(ax, az);

  const groundHere = getElevation(cam.x, cam.z) + extraSnowHeight(cam.x, cam.z);
  const agl = cam.y - groundHere;
  const altFade = 1 - THREE.MathUtils.smoothstep(agl, FADE_LOW, FADE_HIGH);

  if (altFade <= 0.002 && !warming) {
    if (sparklePoints) sparklePoints.visible = false;
    if (spindriftMesh) spindriftMesh.visible = false;
    return;
  }

  // Center the 12x12 terrain grid slightly ahead of the camera so the visible
  // forward cone (up to ~135 units) stays well inside the grid
  updateGroundGrid(cam.x + ax * 48, cam.z + az * 48);

  const snowPresent = hasSnowInGrid || roadSnowUniforms.uRoadSnow.value > 0.2;
  if (!snowPresent && !warming) {
    if (sparklePoints) sparklePoints.visible = false;
    if (spindriftMesh) spindriftMesh.visible = false;
    return;
  }

  const sunUp = THREE.MathUtils.smoothstep(state.sunY, 0.02, 0.16);
  const clearSky =
    1 - THREE.MathUtils.smoothstep(skyUniforms.uCloudDensity.value, 0.45, 0.85);
  sharedUniforms.uSunColor.value.copy(dirLight.color);
  sharedUniforms.uSkyColor.value
    .copy(hemiLight.color)
    .multiplyScalar(0.35 + 0.65 * THREE.MathUtils.clamp(state.dayFactor, 0, 1));
  sharedUniforms.uPxScale.value = renderer ? renderer.getPixelRatio() : 1;

  if (sparklePoints) {
    const fade = snowPresent ? altFade * sunUp * clearSky : 0;
    sharedUniforms.uSparkleFade.value = fade;
    sparklePoints.visible = warming || fade > 0.01;
  }

  if (spindriftMesh) {
    const gust = ChillFlightLogic.snowGust(
      animationUniforms.uTime.value,
      windUniforms.uWindStrength.value,
      precipitation.snow
    );
    const dayLit = 0.28 + 0.72 * THREE.MathUtils.clamp(state.dayFactor, 0, 1);
    const fade = snowPresent ? altFade * gust * dayLit : 0;
    sharedUniforms.uSpindriftFade.value = fade;
    spindriftMesh.visible = warming || fade > 0.01;
  }
}
