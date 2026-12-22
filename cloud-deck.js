// The cloud deck seen from above (ABOVE_CLOUDS in flight-physics-logic.js,
// off with ?aboveClouds=0). The sky paints its clouds looking up, so above
// the deck they'd vanish; this is one big flat sheet at the deck's height
// under the camera, drawing the same cumulus the sky shows from below (so
// the gaps match), lit from above: sunny sides bright, shadow sides soft
// and sky-tinted, fading into the horizon far off. Only drawn above the deck.
import * as THREE from 'three';
import {scene} from './scene.js';
import {skyUniforms} from './sky-uniforms.js';
import {camera} from './sky.js';
import {CLOUD_GLSL, SKY_COLOR_GLSL} from './constants.js';
import {ART_POST} from './art-style.js';
import {state} from './state.js';
import {hooks} from './hooks.js';
import {ABOVE_CLOUDS} from './flight-physics-logic.js';
import {headlight, HEADLIGHT_COLOR} from './airplane.js';

const RADIUS = 26000;
// The landing light on the cloud: cos of the beam's outer and inner
// half-angles (its spotlight is 30 degrees across), where it fades out,
// and how far the glow round the plane reaches
const LAMP_CONE = {x: '0.866', y: '0.97'};
const LAMP_RANGE = {x: '300.0', y: '1500.0'};
const LAMP_GLOW = 160;
const deckUniforms = {
  sunDirection: skyUniforms.sunDirection,
  uCloudDensity: skyUniforms.uCloudDensity,
  uTime: skyUniforms.uTime,
  topColor: skyUniforms.topColor,
  bottomColor: skyUniforms.bottomColor,
  uStormSky: skyUniforms.uStormSky,
  uNoiseTex: skyUniforms.uNoiseTex,
  uCloudNoiseTex: skyUniforms.uCloudNoiseTex,
  uMoonDir: skyUniforms.uMoonDir,
  uMoonBright: skyUniforms.uMoonBright,
  uCloudCover: skyUniforms.uCloudCover,
  uSnowDeck: skyUniforms.uSnowDeck,
  uCameraPos: skyUniforms.uCameraPos,
  // Cumulus only: the high cirrus and mackerel aren't in the deck
  uCloudTypes: {value: new THREE.Vector3(1, 0, 0)},
  uDeckHeight: {value: 3000},
  uDeckCenter: {value: new THREE.Vector2()},
  // The plane's landing light (black when off): its beam lights the
  // cloud ahead, and a soft glow lights the cloud right around the plane
  uLampPos: {value: new THREE.Vector3()},
  uLampDir: {value: new THREE.Vector3(0, 0, -1)},
  uLampColor: {value: new THREE.Color(0, 0, 0)},
};

// Domes (#176 follow-up): near the camera the deck is a grid raised into
// the clouds' tops, so skimming over it the billows stand up as rounded
// domes with real silhouettes and parallax instead of a painted floor.
// The cloud's thickness lifts each vertex up to DOME_HEIGHT; the grid is
// snapped to its cells so the shapes don't swim as the camera moves, and
// flattens out toward DOME_RADIUS, where the flat sheet takes over.
const DOME_HEIGHT = 380;
const DOME_RADIUS = 7000;
const DOME_CELLS = 128;
const DOME_CELL = (DOME_RADIUS * 2) / DOME_CELLS;
// Where the domes end and the flat sheet starts (inside the grid's edge,
// so the snapping never leaves a gap)
const DOME_SEAM = DOME_RADIUS - 2 * DOME_CELL;

// Shared by the domes (in the vertex shader, which has no derivatives:
// the anime cirrus in CLOUD_GLSL uses fwidth, unused here) and the veil
const DOME_GLSL = /* glsl */ `
  uniform float uCloudDensity;
  uniform float uTime;
  uniform float uDeckHeight;
  float cloudEdge() {
    return CUMULUS_EDGE - (uCloudDensity - 0.5) * 0.6 - uCloudCover;
  }
  // The sky's cumulus noise (cloudsAlong in CLOUD_GLSL) at world xz, with
  // the fine detail scaled by detail: the cloud's thickness
  float cumulusAt(vec2 xz, float detail) {
    vec2 q;
    vec2 uv = xz / uDeckHeight;
    return cumulusShape((uv + CLOUD_WIND * uTime * 0.034) * 2.0, detail, q);
  }
  // How high the cloud's top stands over the deck there: starts just inside
  // the soft outer rim so small clouds stay 3D billows, then builds into
  // lumpy tops so the thick middles tower over the rest
  float domeHeight(vec2 xz) {
    float d = cumulusAt(xz, 0.0) - cloudEdge() - 0.08;
    float side = smoothstep(0.0, 0.14, d);
    float top = clamp(d / 0.52, 0.0, 1.0);
    // Cauliflower lumps a few hundred metres across on top
    float lumps = fbmMacro(xz / 420.0 + 5.0) - 0.55;
    return ${DOME_HEIGHT.toFixed(1)} * uCloudTypes.x
      * max(0.0, 0.3 * side + 0.7 * top + lumps * 0.45 * side);
  }
`;

function deckMaterial(domes) {
  return new THREE.ShaderMaterial({
    uniforms: deckUniforms,
    defines: domes ? {DOMES: ''} : {},
    vertexShader:
      (domes ? '#define fwidth(x) 0.0\n' + CLOUD_GLSL + DOME_GLSL : '') +
      /* glsl */ `
    uniform vec2 uDeckCenter;
    varying vec3 vWorld;
    varying vec3 vNormal2;
    varying float vLift;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vNormal2 = vec3(0.0, 1.0, 0.0);
      vLift = 0.0;
#ifdef DOMES
      float rim = 1.0 - smoothstep(0.55, 1.0,
        length(w.xz - uDeckCenter) / ${DOME_SEAM.toFixed(1)});
      float e = ${(DOME_CELL * 0.75).toFixed(1)};
      float h0 = domeHeight(w.xz) * rim;
      float hx = domeHeight(w.xz + vec2(e, 0.0)) * rim;
      float hz = domeHeight(w.xz + vec2(0.0, e)) * rim;
      w.y += h0;
      vNormal2 = normalize(vec3(h0 - hx, e, h0 - hz));
      vLift = h0 / ${DOME_HEIGHT.toFixed(1)};
#endif
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }
  `,
    fragmentShader:
      SKY_COLOR_GLSL +
      CLOUD_GLSL +
      DOME_GLSL +
      /* glsl */ `
    uniform vec3 sunDirection;
    uniform vec3 topColor;
    uniform vec3 bottomColor;
    uniform vec3 uCameraPos;
    uniform vec2 uDeckCenter;
    uniform vec3 uLampPos;
    uniform vec3 uLampDir;
    uniform vec3 uLampColor;
    varying vec3 vWorld;
    varying vec3 vNormal2;
    varying float vLift;

    void main() {
      float dist = length(vWorld.xz - uDeckCenter);
#ifdef DOMES
      if (dist > ${DOME_SEAM.toFixed(1)}) discard;
#endif
      float far = dist / ${RADIUS.toFixed(1)};
      float edge = cloudEdge();
      float n = cumulusAt(vWorld.xz, 1.0);
      float here = smoothstep(edge, edge + 0.16, n) * 0.92 * uCloudTypes.x;
      // The flat sheet (depthWrite: false) draws translucent wisps (here < 0.70)
      // without overwriting distant sea/land depth for aerial haze, and stays
      // unbroken beneath lifted 3D domes so parallax never opens a floor gap;
      // solid 3D domes (here >= 0.70, alpha == 1.0) overwrite it cleanly.
      if (here < 0.004) discard;
      // The noise as the height of the tops, well past where the cloud
      // turns solid: 2 stepped taps toward the sun give sharp billow rims
      // and deeper volumetric self-shadowing across the deck, plus cauliflower
      // micro-relief so 3D domes read as billowing cumulus rather than snowdrifts.
      vec2 sun2D = length(sunDirection.xz) > 0.001
        ? normalize(sunDirection.xz) : vec2(1.0, 0.0);
      vec3 viewDir = normalize(vWorld - uCameraPos);
      float cosSun = dot(viewDir, sunDirection);
      float towardSun1 = cumulusAt(vWorld.xz + sun2D * 0.007 * uDeckHeight, 1.0);
      float towardSun2 = cumulusAt(vWorld.xz + sun2D * 0.022 * uDeckHeight, 0.0);
      float slopeLit = clamp(0.58 + (n - towardSun1) * 14.0, 0.0, 1.0);
      float sunOD = (max(towardSun1 - edge, 0.0) * 0.6 + max(towardSun2 - edge, 0.0) * 0.4)
                  * (1.55 + uCloudDensity * 0.85);
      float beerPow = cloudBeerPowder(sunOD, cosSun);
      // Two-octave cauliflower billow micro-detail on tops (fades smoothly with
      // distance to prevent shimmer while giving close 3D domes puffy relief)
      float lumpFade = 1.0 - smoothstep(0.08, 0.42, far);
      float fineFade = 1.0 - smoothstep(0.03, 0.18, far);
      vec2 lumpP = vWorld.xz / 320.0 + vec2(5.0, 2.3);
      float lump0 = fbmMacro(lumpP);
      float lumpSun = fbmMacro(lumpP + sun2D * 0.16);
      vec2 fineP = vWorld.xz / 140.0 + vec2(11.7, 4.1);
      float fine0 = fbmMacro(fineP);
      float fineSun = fbmMacro(fineP + sun2D * 0.18);
      float billowLit = smoothstep(-0.14, 0.18, (lump0 - lumpSun) * 0.72 + (fine0 - fineSun) * 0.36 * fineFade);
      float billowCrease = smoothstep(0.26, 0.74, mix(lump0, lump0 * 0.72 + fine0 * 0.28, fineFade));
      float lit = mix(slopeLit * 0.62 + beerPow * 0.38,
                      (slopeLit * 0.42 + beerPow * 0.26 + billowLit * 0.32),
                      lumpFade * 0.90);
      float hollow = smoothstep(edge, edge + 0.45, n);
      // Nubis dark creases between cauliflower billows (faded with distance)
      hollow *= mix(1.0, 0.60 + 0.40 * billowCrease, lumpFade * 0.88);
      // Low sun: longer shadows across the billows
      float lowSun = 1.0 - smoothstep(0.05, 0.5, sunDirection.y);
#ifdef DOMES
      // A dome's own sides: lit by the sun (soft, as cloud scatters it),
      // with the billow detail on top; flat ground at the seam matches the
      // sheet beyond
      vec3 nrm = normalize(vNormal2);
      if (!gl_FrontFacing) nrm = -nrm;
      float sunSide = clamp(dot(nrm, normalize(sunDirection)) * 0.85 + 0.52, 0.0, 1.0);
      float slopeSteep = smoothstep(0.01, 0.15, 1.0 - nrm.y);
      lit = mix(lit, lit * mix(0.48, 1.18, sunSide), slopeSteep);
      // Dome bases sit in their own Nubis in-scatter shadow
      float baseHollow = min(hollow, mix(0.36, 1.0, smoothstep(0.0, 0.50, vLift)));
      hollow = mix(hollow, baseHollow, slopeSteep);
      // Thick 3D cloud volume is optically solid even when its 2D footprint is
      // small, so dome walls aren't hollow arches or front-to-back depth cutouts
      here = max(here, smoothstep(0.002, 0.03, vLift) * 0.75);
      if (here < 0.70) discard;
#endif
      lit = mix(lit, lit * lit, lowSun * 0.22);
      // Hollows and dome bases shift toward sky-tinted/plum shade rather than
      // multiplying RGB toward cold grey
      lit = clamp(lit * mix(0.64, 1.08, hollow), 0.0, 1.0);

      // From above, even an overcast storm deck has its tops in the sun
      float stormDimming = 1.0 - uCloudDensity * 0.35;
      float sunVis = smoothstep(-0.08, 0.05, sunDirection.y) * stormDimming;
      float sunForward = pow(max(0.0, cosSun), 10.0) * sunVis;
      float phaseFwd = cloudPhaseDual(cosSun) * sunVis;
      vec3 sunlit = mix(vec3(0.99, 0.98, 0.96),
                        cloudSunWarmTint(bottomColor, sunDirection.y),
                        pow(max(sunForward, phaseFwd * 0.55), 0.45) * 0.55);
      vec3 shade = mix(vec3(0.68, 0.73, 0.84), topColor, 0.28);
      duskCloudLight(viewDir, sun2D, stormDimming, sunDirection,
                     topColor, bottomColor, sunlit, shade);
#ifdef ANIME_SKY
      float storm = stormDeck(uCloudDensity);
      float animeLit = mix(mix(0.30, 1.0, smoothstep(0.28, 0.44, lit)),
                           mix(0.68, 1.0, lit), storm);
      vec3 col = mix(shade * vec3(0.86, 0.91, 1.08), sunlit, animeLit);
#else
      vec3 col = mix(shade, sunlit, lit);
#endif
      float rimBoost = max(sunForward, phaseFwd * 0.62) * (0.42 + 0.58 * lit);
#ifdef DOMES
      rimBoost += smoothstep(0.50, 0.92, sunSide) * slopeSteep
                * smoothstep(-0.05, 0.25, sunDirection.y)
                * (1.0 - smoothstep(0.25, 0.55, sunDirection.y))
                * stormDimming * 0.52;
#endif
      col = addCloudSunRim(col, bottomColor, sunDirection.y, rimBoost);
      if (uLampColor.r + uLampColor.g + uLampColor.b > 0.0) {
        vec3 toCloud = vWorld - uLampPos;
        float d = length(toCloud);
        float beam = smoothstep(${LAMP_CONE.x}, ${LAMP_CONE.y},
          dot(toCloud / max(d, 1e-3), uLampDir));
        float reach = 1.0 - smoothstep(${LAMP_RANGE.x}, ${LAMP_RANGE.y}, d);
        float glow = 1.0 - smoothstep(0.0, ${LAMP_GLOW.toFixed(1)}, d);
        col += uLampColor * mix(0.8, 1.0, lit) * (beam * reach * 0.55 + glow * 0.35);
      }
      vec3 skyDir = normalize(viewDir + vec3(0.0, 33.0 / 10000.0, 0.0));
      vec3 horizonSky = skyColorAt(skyDir, topColor, bottomColor, sunDirection, 0.0);
      col = mix(col, horizonSky, smoothstep(0.28, 0.95, far));
      // Solid where the sky would show thick cloud, so no ground shows through
      float a = smoothstep(0.0, 0.7, here) * (1.0 - smoothstep(0.85, 1.0, far));
      gl_FragColor = vec4(col, a);
    }
  `,
    transparent: true,
    // The domes hide those behind them
    depthWrite: domes,
    fog: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
}
const material = deckMaterial(false);
const domeMaterial = deckMaterial(true);

const geometry = new THREE.PlaneGeometry(RADIUS * 2, RADIUS * 2, 1, 1);
geometry.rotateX(-Math.PI / 2);
const deck = new THREE.Mesh(geometry, material);
deck.frustumCulled = false;
deck.visible = false;
deck.renderOrder = 1;
if (ABOVE_CLOUDS) scene.add(deck);
const domeGeometry = new THREE.PlaneGeometry(
  DOME_RADIUS * 2,
  DOME_RADIUS * 2,
  DOME_CELLS,
  DOME_CELLS
);
domeGeometry.rotateX(-Math.PI / 2);
const domes = new THREE.Mesh(domeGeometry, domeMaterial);
domes.frustumCulled = false;
domes.visible = false;
domes.renderOrder = 2;
if (ABOVE_CLOUDS) scene.add(domes);

export function updateCloudDeck(camPos) {
  if (!ABOVE_CLOUDS) return;
  const h = skyUniforms.uCloudHeight.value;
  deck.visible = skyUniforms.uShowClouds.value && camPos.y > h + 5;
  domes.visible = deck.visible;
  if (!deck.visible) return;
  deck.position.set(camPos.x, h, camPos.z);
  domes.position.set(
    Math.round(camPos.x / DOME_CELL) * DOME_CELL,
    h,
    Math.round(camPos.z / DOME_CELL) * DOME_CELL
  );
  deckUniforms.uDeckHeight.value = h;
  deckUniforms.uDeckCenter.value.set(camPos.x, camPos.z);
  deckUniforms.uCloudTypes.value.set(skyUniforms.uCloudTypes.value.x, 0, 0);
  updateLamp();
}

const _lampTarget = new THREE.Vector3();
// The landing light, from the spotlight itself (airplane.js aims it); it
// shows mostly at night, against the dark cloud
function updateLamp() {
  const u = deckUniforms;
  if (headlight.intensity === 0) {
    u.uLampColor.value.setRGB(0, 0, 0);
    return;
  }
  headlight.getWorldPosition(u.uLampPos.value);
  headlight.target.getWorldPosition(_lampTarget);
  u.uLampDir.value.subVectors(_lampTarget, u.uLampPos.value).normalize();
  const night = 1 - Math.min(1, state.dayFactor);
  u.uLampColor.value.copy(HEADLIGHT_COLOR).multiplyScalar(0.15 + 0.85 * night);
}

// Inside the deck: a whiteout over the whole view (the fog alone doesn't
// reach the sky), as thick as the cloud the camera is in. The sky's own
// cumulus at the camera says whether that's a cloud or a gap, so climbing
// through a gap stays clear and through a cloud goes white. Only drawn
// within the deck's band (uBand), so the noise costs nothing elsewhere.
const veilMaterial = new THREE.ShaderMaterial({
  uniforms: {
    uColor: {value: new THREE.Color()},
    uBand: {value: 0},
    uCamXZ: {value: new THREE.Vector2()},
    uCamY: {value: 0},
    uCamFwd: {value: new THREE.Vector3(0, 0, -1)},
    uCamRight: {value: new THREE.Vector3(1, 0, 0)},
    uCamUp: {value: new THREE.Vector3(0, 1, 0)},
    sunDirection: skyUniforms.sunDirection,
    topColor: skyUniforms.topColor,
    uDeckHeight: deckUniforms.uDeckHeight,
    uCloudDensity: skyUniforms.uCloudDensity,
    uTime: skyUniforms.uTime,
    uNoiseTex: skyUniforms.uNoiseTex,
    uCloudNoiseTex: skyUniforms.uCloudNoiseTex,
    uMoonDir: skyUniforms.uMoonDir,
    uMoonBright: skyUniforms.uMoonBright,
    uCloudCover: skyUniforms.uCloudCover,
    uSnowDeck: skyUniforms.uSnowDeck,
    uCloudTypes: deckUniforms.uCloudTypes,
  },
  vertexShader: /* glsl */ `
    uniform vec3 uCamFwd;
    uniform vec3 uCamRight;
    uniform vec3 uCamUp;
    varying vec3 vRay;
    void main() {
      vec2 ndc = position.xy * 2.0;
      vRay = uCamFwd + uCamRight * ndc.x + uCamUp * ndc.y;
      gl_Position = vec4(ndc, 0.0, 1.0);
    }
  `,
  fragmentShader:
    CLOUD_GLSL +
    DOME_GLSL +
    /* glsl */ `
    uniform vec3 uColor;
    uniform float uBand;
    uniform vec2 uCamXZ;
    uniform float uCamY;
    uniform vec3 sunDirection;
    uniform vec3 topColor;
    varying vec3 vRay;
    void main() {
      float edge = cloudEdge();
      // Thicker toward the middle of a cloud, so the mist builds and clears
      float inside = smoothstep(edge, edge + 0.12, cumulusAt(uCamXZ, 0.0))
        * uCloudTypes.x;
      // Over the deck, misty only inside a dome, thickening past its skin
      float under = uDeckHeight + domeHeight(uCamXZ) - uCamY;
      float band = uCamY > uDeckHeight ? smoothstep(-20.0, 60.0, under) : uBand;
      vec3 dir = normalize(vRay);
      float dayLit = smoothstep(-0.16, 0.06, sunDirection.y);
      float sunAlign = max(0.0, dot(dir, sunDirection)) * dayLit;
      // Soft drifting mist density breaks up a flat uniform screen fill
      vec2 wispUV = dir.xz * 2.4 + vec2(dir.y * 1.5, -dir.y * 0.9)
                  + uCamXZ * 0.0008 + CLOUD_WIND * uTime * 0.05;
      float wisp = fbmMacro(wispUV);
      // Slightly deeper shade toward the cloud belly and away from the sun;
      // warm forward-scattered glow toward the sun (capped cleanly below 0.95)
      vec3 coolShade = mix(uColor * 0.82, mix(uColor, topColor, 0.28), 0.55);
      vec3 litCol = mix(coolShade, uColor, smoothstep(-0.35, 0.45, dir.y) * 0.65 + 0.35);
      vec3 sunGlowCol = min(uColor * 1.15 + vec3(0.08, 0.07, 0.03), vec3(0.95, 0.91, 0.82));
      float forward = pow(sunAlign, 2.5) * 0.42 + pow(sunAlign, 10.0) * 0.32;
      litCol = mix(litCol, sunGlowCol, clamp(forward, 0.0, 0.72));
      litCol *= mix(0.94, 1.04, wisp);
      litCol = min(litCol, vec3(0.95));
      float alpha = min(0.94, band * inside * 1.12 * mix(0.86, 1.0, wisp));
      gl_FragColor = vec4(litCol, alpha);
    }
  `,
  transparent: true,
  depthTest: false,
  depthWrite: false,
  fog: false,
});
const veil = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), veilMaterial);
veil.frustumCulled = false;
veil.renderOrder = 1000;
veil.visible = false;
if (ABOVE_CLOUDS) scene.add(veil);

// With the art style's post pass, attenuate the target's alpha where the
// cloud sheet or veil covers the view so ridge and plane ink don't bleed
// through thick cloud, while gaps between clouds keep their ink. Domes write
// depth even on their soft outer fringe, so they zero alpha like water does
// rather than letting the discard cliff get inked as a mountain ridge.
if (ART_POST) {
  for (const mat of [material, domeMaterial, veilMaterial]) {
    mat.blending = THREE.CustomBlending;
    mat.blendSrc = THREE.SrcAlphaFactor;
    mat.blendDst = THREE.OneMinusSrcAlphaFactor;
    mat.blendSrcAlpha = THREE.ZeroFactor;
    mat.blendDstAlpha =
      mat === domeMaterial ? THREE.ZeroFactor : THREE.OneMinusSrcAlphaFactor;
  }
}

const _dayMist = new THREE.Color(0xedf1f6);
const _stormMist = new THREE.Color(0x8893a2);
const _duskCream = new THREE.Color(0xffd8b4);
const _afterglowMist = new THREE.Color(0xc4806e);
const _nightMist = new THREE.Color(0x28303d);
const _moonMist = new THREE.Color(0x58657c);
const _litCloud = new THREE.Color(0x9a9286);
const _mistWork = new THREE.Color();

// Shared color for cloud-base fog (game-loop.js) and the in-cloud whiteout
// veil: sunlit white-blue by day, warm apricot-coral at sunrise and sunset,
// warm ember-coral in the afterglow, and moonlit slate-silver at night.
export function cloudMistColor(out) {
  const sy = state.sunY ?? skyUniforms.sunDirection.value.y;
  const density = skyUniforms.uCloudDensity.value;
  const snow = skyUniforms.uSnowDeck.value;
  const bottom = skyUniforms.bottomColor.value;
  const storm = THREE.MathUtils.smoothstep(density, 0.45, 0.85);

  out
    .copy(_dayMist)
    .lerp(_stormMist, storm * THREE.MathUtils.lerp(0.55, 0.25, snow));

  const dusk =
    (1 - THREE.MathUtils.smoothstep(sy, 0.05, 0.35)) *
    THREE.MathUtils.smoothstep(sy, -0.16, -0.01);
  if (dusk > 0) {
    _mistWork.copy(bottom).lerp(_duskCream, 0.42);
    out.lerp(_mistWork, dusk * (1 - storm * 0.35));
  }

  const afterglow =
    (1 - THREE.MathUtils.smoothstep(sy, -0.03, 0.02)) *
    THREE.MathUtils.smoothstep(sy, -0.18, -0.06);
  if (afterglow > 0) {
    _mistWork.copy(_afterglowMist).lerp(bottom, 0.3);
    out.lerp(_mistWork, afterglow * 0.85 * (1 - storm * 0.35));
  }

  const daylight = THREE.MathUtils.smoothstep(sy, -0.22, -0.08);
  if (daylight < 1) {
    const moonFade = THREE.MathUtils.clamp(-sy * 5.0, 0, 1);
    const moonBright =
      moonFade * (0.3 + 0.7 * (state.moonPhase ?? 0.5)) * (1 - 0.6 * density);
    _mistWork.copy(_nightMist).lerp(_moonMist, moonBright * 0.75);
    if (headlight.intensity > 0) {
      _mistWork.lerp(_litCloud, 0.55);
    }
    out.lerp(_mistWork, 1 - daylight);
  }
  return out;
}

const _veilRight = new THREE.Vector3();
const _veilUp = new THREE.Vector3();
const _veilFwd = new THREE.Vector3();

export function updateCloudVeil(camPos) {
  if (!ABOVE_CLOUDS) return;
  const h = skyUniforms.uCloudHeight.value;
  const band = skyUniforms.uShowClouds.value
    ? 1 - THREE.MathUtils.smoothstep(Math.abs(camPos.y - h), 60, 260)
    : 0;
  // Over the deck the shader checks the dome under the camera
  veil.visible =
    band > 0.01 ||
    (skyUniforms.uShowClouds.value &&
      camPos.y > h &&
      camPos.y < h + DOME_HEIGHT + 30);
  if (!veil.visible) return;
  const u = veilMaterial.uniforms;
  u.uBand.value = band;
  u.uCamXZ.value.set(camPos.x, camPos.z);
  u.uCamY.value = camPos.y;
  camera.updateMatrixWorld();
  camera.matrixWorld.extractBasis(_veilRight, _veilUp, _veilFwd);
  const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
  const halfW = halfH * (camera.aspect || 1);
  u.uCamFwd.value.copy(_veilFwd).negate();
  u.uCamRight.value.copy(_veilRight).multiplyScalar(halfW);
  u.uCamUp.value.copy(_veilUp).multiplyScalar(halfH);
  u.uDeckHeight.value = h;
  deckUniforms.uCloudTypes.value.set(skyUniforms.uCloudTypes.value.x, 0, 0);
  cloudMistColor(u.uColor.value);
}

if (ABOVE_CLOUDS) {
  hooks.warmUps.push(async () => {
    if (!skyUniforms.uShowClouds.value) return null;
    const deckWas = deck.visible;
    const domesWas = domes.visible;
    const veilWas = veil.visible;
    const prevTypesX = deckUniforms.uCloudTypes.value.x;
    const prevBand = veilMaterial.uniforms.uBand.value;
    if (!deckWas) deckUniforms.uCloudTypes.value.x = 0;
    if (!veilWas) veilMaterial.uniforms.uBand.value = 0;
    deck.visible = true;
    domes.visible = true;
    veil.visible = true;
    return () => {
      deckUniforms.uCloudTypes.value.x = prevTypesX;
      veilMaterial.uniforms.uBand.value = prevBand;
      deck.visible = deckWas;
      domes.visible = domesWas;
      veil.visible = veilWas;
    };
  });
}
