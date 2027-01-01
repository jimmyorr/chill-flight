// --- CAMERA, RENDERER, LIGHTS, SKY ---
// The scene itself lives in scene.js. timeOfDay and daySpeedMultiplier live
// in state.js (other files write them).

import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {log} from './logger.js';
import {ART_CLOUDS, ART_PAINTED, ART_POST} from './art-style.js';
import {timeShaders} from './perf-shaders.js';
import {hooks} from './hooks.js';
import {
  AURORA_GLSL,
  CLOUD_GLSL,
  moonlightUniforms,
  SKY_COLOR_GLSL,
  TOWER_GLSL,
} from './constants.js';
import {scene} from './scene.js';
import skyVertexShader from './src/shaders/sky.vert.glsl?raw';
import skyFragmentShader from './src/shaders/sky.frag.glsl?raw';
import moonVertShader from './src/shaders/moon.vert.glsl?raw';
import moonFragShader from './src/shaders/moon.frag.glsl?raw';
import rainbowVertShader from './src/shaders/rainbow.vert.glsl?raw';
import rainbowFragShader from './src/shaders/rainbow.frag.glsl?raw';
import iceHaloVertShader from './src/shaders/ice-halo.vert.glsl?raw';
import iceHaloFragShader from './src/shaders/ice-halo.frag.glsl?raw';
import moonMapUrl from './assets/moon-lroc-512.jpg';
import {state} from './state.js';
import {skyNoiseTexture, skyUniforms} from './sky-uniforms.js';
import {t} from './i18n.js';

export {skyUniforms};

// --- SKY SHADER MATERIAL ---

// --- DYNAMIC ATMOSPHERE PALETTE GENERATOR ---
// Replaces the static ATMOSPHERE_PALETTES array

// Curated horizon colors grouped by complementary atmospheric twilight-blue zenith families
const CURATED_HORIZONS = {
  coastal: [
    {name: 'Coral', color: 0xff7a5c}, // Vibrant coastal sunset coral-orange
    {name: 'Peach', color: 0xffa878}, // Luminous warm golden-peach
    {name: 'Apricot', color: 0xffb672}, // Sunlit warm honey-apricot
  ],
  azure: [
    {name: 'Sunset', color: 0xff7d54}, // Classic warm sunset coral-orange
    {name: 'Mango', color: 0xffad42}, // Rich golden amber-orange
    {name: 'Cowneck', color: 0xff8838}, // Bold, fiery tangerine-orange
  ],
  indigo: [
    {name: 'Ember', color: 0xf06848}, // Deep vermilion-terracotta dusk
    {name: 'Alpenglow', color: 0xf48b74}, // Warm alpine salmon-coral dusk
  ],
};

function generateDynamicPalette(rng) {
  // Helper to get random value between min and max using the seeded RNG
  const rand = (min, max) => min + rng() * (max - min);

  // --- ZENITH (Top Color) ---
  // Realistic atmospheric twilight blues only (avoiding violet/magenta > 0.67).
  // HSL Hue in Three.js is 0.0 to 1.0 (0=Red, 0.33=Green, 0.66=Blue, 1.0=Red).
  // 0.545 to 0.665 spans coastal slate-cerulean -> twilight cobalt -> deep dusk navy-indigo.
  const topHue = rand(0.545, 0.665);

  // Pick Top Names and matching horizon category based on Top Hue
  let tNames;
  let horizonCategory;
  if (topHue < 0.585) {
    // Coastal slate-cerulean
    tNames = ['Stormy', 'Coastal', 'Slate'];
    horizonCategory = 'coastal';
  } else if (topHue < 0.63) {
    // Classic twilight cobalt / azure
    tNames = ['Midnight', 'Cobalt', 'Deep', 'Abyss'];
    horizonCategory = 'azure';
  } else {
    // Deep dusk navy-indigo (strictly blue-indigo, never purple)
    tNames = ['Twilight', 'Dusk', 'Velvet', 'Starry'];
    horizonCategory = 'indigo';
  }

  const topSat = rand(0.54, 0.76); // Rich, clear atmospheric twilight blue without neon or grey
  const topLight = rand(0.14, 0.26); // Deep twilight tone for dramatic warm-cool contrast

  const topColor = new THREE.Color().setHSL(topHue, topSat, topLight);

  // --- HORIZON (Bottom Color) ---
  // Curated warm sunset tones that stay natural across all solar elevations
  const horizons = CURATED_HORIZONS[horizonCategory];
  const selectedHorizon = horizons[Math.floor(rng() * horizons.length)];
  const bottomColor = selectedHorizon.color;
  const bName = selectedHorizon.name;

  // --- DAY BLUE (Day Sky Base Color) ---
  // Harmonize day hue with the zenith family within natural sky-blue tones:
  // coastal: fresh cerulean / alpine sky (0.550 - 0.575)
  // azure: vibrant azure / classic sky blue (0.575 - 0.598)
  // indigo: rich cobalt / cornflower blue (0.598 - 0.614)
  let dayHue;
  if (horizonCategory === 'coastal') {
    dayHue = rand(0.55, 0.575);
  } else if (horizonCategory === 'azure') {
    dayHue = rand(0.575, 0.598);
  } else {
    dayHue = rand(0.598, 0.614);
  }

  const daySat = rand(0.7, 0.85);
  const dayLight = rand(0.6, 0.68);
  const dayColor = new THREE.Color().setHSL(dayHue, daySat, dayLight);

  // Use the RNG again to pick names from the narrowed categories
  const tName = tNames[Math.floor(rng() * tNames.length)];

  return {
    name: `${tName} ${bName}`,
    top: topColor.getHex(),
    bottom: bottomColor,
    day: dayColor.getHex(),
  };
}

// Standard parameters are handled by ChillFlightLogic
export let selectedPalette;
// Daytime sky color; final value is set once the initial palette is chosen.
export const _daySky = new THREE.Color(0x4ca1f0);
export let isCustomPalette = false;
export let isManualPalette = false;
export let currentPaletteSeed;

function parseHexColor(val) {
  if (val === undefined || val === null || val === '') return null;
  if (typeof val === 'number') return isNaN(val) ? null : val;
  const parsed = parseInt(String(val).trim().replace(/^#/, ''), 16);
  return isNaN(parsed) ? null : parsed;
}

export function applyCustomSkyColors(top, bottom, day) {
  isCustomPalette = true;
  isManualPalette = false;

  const topHex = parseHexColor(top) ?? selectedPalette?.top ?? 0x1a2b3c;
  const bottomHex =
    parseHexColor(bottom) ?? selectedPalette?.bottom ?? 0xff8260;
  const dayHex = parseHexColor(day) ?? selectedPalette?.day ?? _daySky.getHex();

  selectedPalette = {
    name: 'Custom',
    top: topHex,
    bottom: bottomHex,
    day: dayHex,
  };
  _daySky.setHex(dayHex);

  skyUniforms.topColor.value.setHex(selectedPalette.top);
  skyUniforms.bottomColor.value.setHex(selectedPalette.bottom);
  state.snapEnvironment = true;

  window.dispatchEvent(
    new CustomEvent('paletteChanged', {detail: selectedPalette})
  );
}

export function nextSkyPalette() {
  if (currentPaletteSeed === undefined) {
    const CYCLE_DURATION_MS = 300000;
    const clockNow =
      state.worldClockNow || ChillFlightLogic.START_CLOCK || Date.now();
    const cycleNumber = Math.floor(clockNow / CYCLE_DURATION_MS);
    currentPaletteSeed = ChillFlightLogic.WORLD_SEED + cycleNumber;
  }
  currentPaletteSeed++;
  isCustomPalette = false;
  isManualPalette = true;

  const rng = ChillFlightLogic.mulberry32(currentPaletteSeed);
  selectedPalette = generateDynamicPalette(rng);
  selectedPalette.seed = currentPaletteSeed;
  _daySky.setHex(selectedPalette.day);

  skyUniforms.topColor.value.setHex(selectedPalette.top);
  skyUniforms.bottomColor.value.setHex(selectedPalette.bottom);
  state.snapEnvironment = true;

  window.dispatchEvent(
    new CustomEvent('paletteChanged', {detail: selectedPalette})
  );
}

export function applyPaletteParams({
  palette = null,
  zenith = null,
  horizon = null,
  day = null,
  clockNow = Date.now(),
} = {}) {
  const CYCLE_DURATION_MS = 300000;
  const cycleNumber = Math.floor(clockNow / CYCLE_DURATION_MS);
  const autoSeed = ChillFlightLogic.WORLD_SEED + cycleNumber;
  const basePalette = generateDynamicPalette(
    ChillFlightLogic.mulberry32(autoSeed)
  );
  const dayOverride = parseHexColor(day);

  if (palette !== null && palette !== undefined && String(palette).trim()) {
    const rawPalette = String(palette).trim();
    if (rawPalette.includes(',')) {
      const parts = rawPalette.split(',');
      const topHex = parseHexColor(parts[0]);
      const bottomHex = parseHexColor(parts[1]);
      const dayHex = parseHexColor(parts[2]) ?? dayOverride ?? basePalette.day;
      if (topHex !== null && bottomHex !== null) {
        currentPaletteSeed = autoSeed;
        applyCustomSkyColors(topHex, bottomHex, dayHex);
        return;
      }
    } else {
      const parsedSeed = parseInt(rawPalette, 10);
      if (!isNaN(parsedSeed)) {
        isCustomPalette = false;
        isManualPalette = true;
        currentPaletteSeed = parsedSeed;
        selectedPalette = generateDynamicPalette(
          ChillFlightLogic.mulberry32(parsedSeed)
        );
        selectedPalette.seed = parsedSeed;
        if (dayOverride !== null) selectedPalette.day = dayOverride;
        _daySky.setHex(selectedPalette.day);
        skyUniforms.topColor.value.setHex(selectedPalette.top);
        skyUniforms.bottomColor.value.setHex(selectedPalette.bottom);
        state.snapEnvironment = true;
        window.dispatchEvent(
          new CustomEvent('paletteChanged', {detail: selectedPalette})
        );
        return;
      }
    }
  }

  const topOverride = parseHexColor(zenith);
  const bottomOverride = parseHexColor(horizon);
  if (topOverride !== null || bottomOverride !== null) {
    currentPaletteSeed = autoSeed;
    applyCustomSkyColors(
      topOverride ?? basePalette.top,
      bottomOverride ?? basePalette.bottom,
      dayOverride ?? basePalette.day
    );
    return;
  }

  isCustomPalette = false;
  isManualPalette = false;
  currentPaletteSeed = autoSeed;
  selectedPalette = basePalette;
  selectedPalette.seed = autoSeed;
  if (dayOverride !== null) selectedPalette.day = dayOverride;
  _daySky.setHex(selectedPalette.day);

  log.info(
    `Atmosphere Palette Updated (Cycle ${cycleNumber}, Seed ${currentPaletteSeed}): ${selectedPalette.name}`
  );

  skyUniforms.topColor.value.setHex(selectedPalette.top);
  skyUniforms.bottomColor.value.setHex(selectedPalette.bottom);
  state.snapEnvironment = true;

  window.dispatchEvent(
    new CustomEvent('paletteChanged', {detail: selectedPalette})
  );
}

export function updateSkyPalette(clockNow) {
  if (isCustomPalette) return;
  // Once initialized (or locked to a manual preset), keep the palette steady for the visit
  if (currentPaletteSeed !== undefined && selectedPalette) return;

  applyPaletteParams({
    palette: ChillFlightLogic.PALETTE_INDEX,
    zenith: ChillFlightLogic.ZENITH_COLOR,
    horizon: ChillFlightLogic.HORIZON_COLOR,
    day: ChillFlightLogic.DAY_COLOR,
    clockNow,
  });
}

// Initial calculation: the palette follows the world clock (?clock= when
// given), then stays for the visit
updateSkyPalette(ChillFlightLogic.START_CLOCK ?? Date.now());

const skyMaterial = (...names) =>
  new THREE.ShaderMaterial({
    defines: Object.fromEntries(names.map((name) => [name, ''])),
    vertexShader: skyVertexShader,
    fragmentShader:
      SKY_COLOR_GLSL +
      CLOUD_GLSL +
      AURORA_GLSL +
      'uniform float uMilkyWay;\n' +
      TOWER_GLSL +
      skyFragmentShader,
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false, // Don't block stars/celestials
    fog: false,
  });
const nightSky = skyMaterial(); // everything
const daySky = skyMaterial('DAY_SKY');
const fairSky = ART_CLOUDS ? skyMaterial('DAY_SKY', 'FAIR_SKY') : daySky;

scene.fog.color.set(selectedPalette.bottom);

const _initialWidth =
  typeof window !== 'undefined' ? window.innerWidth || 1 : 1;
const _initialHeight =
  typeof window !== 'undefined' ? window.innerHeight || 1 : 1;

export const camera = new THREE.PerspectiveCamera(
  60,
  _initialWidth / _initialHeight,
  1,
  30000
);
camera.rotation.order = 'YXZ';

const _worldCamPos = new THREE.Vector3();

// In WebXR, `camera` is parented to `cameraDolly` near local (0, 0, 0) while
// the dolly moves through the world; resolve the world-space eye position.
export function getCameraWorldPosition(target = _worldCamPos) {
  if (camera && camera.parent) {
    return camera.getWorldPosition(target);
  }
  if (camera) {
    return target.copy(camera.position);
  }
  return target;
}

// Antialiasing is expensive; disable it on the 'Low' preset (SEGMENTS <= 20) to prioritize performance.
// Since AA belongs to the WebGL context, this won't change until the next page load.
const _initPreset =
  ChillFlightLogic.GRAPHICS_PRESET ||
  localStorage.getItem('chill_flight_graphics_preset');
const _legacyQuality = localStorage.getItem('chill_flight_quality');
const _isLowQuality =
  _initPreset === 'low' ||
  (!_initPreset && _legacyQuality && parseInt(_legacyQuality) <= 20);

// Update uniforms for initial load
skyUniforms.uShowClouds.value = ChillFlightLogic.SHOW_CLOUDS;

function showWebGLErrorNotice() {
  const container = document.getElementById('splash-interactive-area');
  if (!container) return;

  const progress = document.getElementById('splash-progress-container');
  if (progress) progress.style.display = 'none';

  const btnContainer = document.getElementById('splash-btn-container');
  if (btnContainer) btnContainer.style.display = 'none';

  const errorEl = document.createElement('div');
  errorEl.id = 'webgl-error-notice';
  errorEl.setAttribute('role', 'alert');
  errorEl.style.cssText =
    'display: flex; flex-direction: column; align-items: center; justify-content: center; max-width: 320px; margin: 0 auto; padding: 16px; text-align: center; color: #ffffff;';

  const titleEl = document.createElement('div');
  titleEl.style.cssText =
    'font-size: 14px; font-weight: 700; letter-spacing: 1px; margin-bottom: 8px; color: #ff6b6b; font-family: Inter, -apple-system, sans-serif;';
  titleEl.textContent = t('WebGL 2 not supported');

  const msgEl = document.createElement('div');
  msgEl.style.cssText =
    'font-size: 12px; line-height: 18px; color: rgba(255, 255, 255, 0.8); font-family: Inter, -apple-system, sans-serif; margin-bottom: 16px;';
  msgEl.textContent = t(
    'Chill Flight requires WebGL 2, which is unavailable or disabled in your browser. Please try enabling hardware acceleration or updating your browser.'
  );

  const reloadBtn = document.createElement('button');
  reloadBtn.className = 'btn';
  reloadBtn.style.cssText = 'font-size: 12px; padding: 8px 18px;';
  reloadBtn.textContent = t('Try again');
  reloadBtn.onclick = () => window.location.reload();

  errorEl.appendChild(titleEl);
  errorEl.appendChild(msgEl);
  errorEl.appendChild(reloadBtn);
  container.appendChild(errorEl);
}

function initRenderer() {
  let r = null;
  // In the anime style the screen only takes a finished picture, so smoothing
  // edges there does nothing but cost time. Only a headset's own picture has
  // any use for it, so it stays on wherever there may be one
  const agent = navigator.userAgent;
  const mayHaveHeadset =
    'xr' in navigator &&
    (!/Android/.test(agent) || /OculusBrowser|Quest|Pico/.test(agent));
  const paintsLast = ART_POST && !mayHaveHeadset;
  const opts = {
    antialias: !_isLowQuality && ChillFlightLogic.MSAA === null && !paintsLast,
    alpha: false,
    powerPreference: 'high-performance',
    reversedDepthBuffer: true,
  };
  try {
    r = new THREE.WebGLRenderer(opts);
  } catch (err) {
    if (!_isLowQuality) {
      try {
        r = new THREE.WebGLRenderer({
          antialias: false,
          alpha: false,
          powerPreference: 'high-performance',
          reversedDepthBuffer: true,
        });
      } catch {
        // Fallback also failed
      }
    }
    if (!r) {
      log.warn('WebGL 2 context creation failed:', err);
    }
  }
  if (r && ChillFlightLogic.COLD) keepOutOfCache(r.getContext());
  if (r && ChillFlightLogic.PERF_SHADERS) timeShaders(r.getContext());
  return r;
}

// (?cold=1: a change too small to see, different every time)
function keepOutOfCache(gl) {
  const shift = (Math.random() * 1e-6).toExponential(9);
  const {shaderSource} = gl;
  gl.shaderSource = (shader, code) => {
    const end = code.lastIndexOf('}');
    const into = code.includes('gl_Position')
      ? 'gl_Position.x'
      : code.includes('gl_FragColor')
        ? 'gl_FragColor.r'
        : null;
    shaderSource.call(
      gl,
      shader,
      into && end > 0 ? `${code.slice(0, end)}${into} += ${shift};\n}` : code
    );
  };
}

export const renderer = initRenderer();
export const isReversedDepth = Boolean(
  renderer?.capabilities?.reversedDepthBuffer
);
if (isReversedDepth) {
  camera._reversedDepth = true;
  camera.updateProjectionMatrix();
}
if (renderer) {
  // This project was tuned against the three.js r128 rendering pipeline. r152+
  // enables color management and sRGB output by default; restore the legacy
  // behavior so the established art direction is preserved.
  THREE.ColorManagement.enabled = false;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setSize(_initialWidth, _initialHeight);
  renderer.setPixelRatio(
    _isLowQuality ? 1 : Math.min(window.devicePixelRatio, 2)
  );
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  if (renderer.xr) {
    renderer.xr.enabled = true;
    if (typeof renderer.xr.setReferenceSpaceType === 'function') {
      renderer.xr.setReferenceSpaceType('local');
    }
  }
  renderer.domElement.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    log.warn('WebGL context lost');
  });
  document.body.appendChild(renderer.domElement);
} else {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', showWebGLErrorNotice);
  } else {
    showWebGLErrorNotice();
  }
}

// Lights
export const hemiLight = new THREE.HemisphereLight(
  0xffffff,
  0x444444,
  0.6 * Math.PI
);
hemiLight.position.set(0, 500, 0);
scene.add(hemiLight);

export const dirLight = new THREE.DirectionalLight(0xfff0dd, 0.8 * Math.PI);
dirLight.castShadow = true;
dirLight.shadow.mapSize.width = 2048;
dirLight.shadow.mapSize.height = 2048;
// How far toward the sun of the shadowed ground (updateShadowSnapping) a peak
// still casts its shadow there. With the sun at its lowest (0.15 up) the
// volcano's reaches some 12 km; with less, its shadow blinked on and off as
// the plane turned and moved the shadowed ground nearer or further.
export const SHADOW_SUN_DISTANCE = 12000;
const SHADOW_FAR = SHADOW_SUN_DISTANCE + 4000;
dirLight.shadow.camera.near = 10;
dirLight.shadow.camera.far = SHADOW_FAR;
dirLight.shadow.camera.left = -2048; // Massively expanded coverage
dirLight.shadow.camera.right = 2048;
dirLight.shadow.camera.top = 2048;
dirLight.shadow.camera.bottom = -2048;
dirLight.shadow.bias = -5.6 / SHADOW_FAR; // 5.6 units
dirLight.shadow.normalBias = 2.0;
scene.add(dirLight);
scene.add(dirLight.target);

// Fade directional shadows out near the edge of the shadow map, so shadows
// grow in gradually as terrain enters it instead of popping into existence.
// Patches three.js's directional getShadow() (point light shadows untouched).
export let slowShadowGlsl = ''; // for ?perf=test
{
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  const split = chunk.indexOf('float getPointShadow');
  const head = split < 0 ? chunk : chunk.slice(0, split);
  const tail = split < 0 ? '' : chunk.slice(split);
  const faded = head.replaceAll(
    'return mix( 1.0, shadow, shadowIntensity );',
    `vec2 shadowEdge = abs( shadowCoord.xy * 2.0 - 1.0 );
			float shadowFade = 1.0 - smoothstep( 0.8, 1.0, max( shadowEdge.x, shadowEdge.y ) );
			return mix( 1.0, shadow, shadowIntensity * shadowFade );`
  );
  if (faded === head) {
    log.warn('Shadow edge fade not applied: three.js shadow shader changed');
  }
  // three.js softens shadows with five lookups on a disk, turned by a random
  // angle at every pixel, and works out a sine and a cosine for each. Turning
  // five fixed points gives the same shadows for one of each.
  const turned = faded
    .replaceAll(
      /float phi = interleavedGradientNoise\([^;]*;/g,
      // Anime turns them all the same way: the per-pixel turn left a grain
      // of dots in the shade on slopes the sun grazes, magnified on phones
      // drawing at reduced sharpness, and painted shade is clean
      (phi) => `${ART_PAINTED ? 'float phi = 0.0;' : phi}
			vec2 turn = vec2( cos( phi ), sin( phi ) );
			mat2 turned = mat2( turn.x, turn.y, - turn.y, turn.x );`
    )
    .replaceAll(/vogelDiskSample\( (\d), 5, phi \)/g, (_, i) => {
      const angle = i * 2.399963229728653;
      const far = Math.sqrt((Number(i) + 0.5) / 5);
      const x = (Math.cos(angle) * far).toFixed(6);
      const y = (Math.sin(angle) * far).toFixed(6);
      return `( turned * vec2( ${x}, ${y} ) )`;
    });
  if (turned === faded) {
    log.warn(
      'Shorter soft shadows not applied: three.js shadow shader changed'
    );
  }
  slowShadowGlsl = faded + tail;
  THREE.ShaderChunk.shadowmap_pars_fragment = turned + tail;
}

export const moonLight = new THREE.DirectionalLight(0xbad2ff, 0.3 * Math.PI); // Cool moonlight
scene.add(moonLight);

// --- DAY / NIGHT CYCLE SETUP ---

// Sky Objects Group (follows player, hosts celestial bodies)
export const skyGroup = new THREE.Group();
scene.add(skyGroup);

// Skysphere (Backdrop)
const skySphereGeo = new THREE.SphereGeometry(25000, 32, 12);
const skySphereMesh = new THREE.Mesh(skySphereGeo, fairSky);
// Drawn after every solid object: the world covers 55-60% of the screen, so
// drawing the costly sky shader first wasted those pixels. The vertex shader
// pins it to the far plane so the depth test hides it behind the world.
skySphereMesh.renderOrder = 1000;
skyGroup.add(skySphereMesh);

/** Before each drawing: the shortest shader that has all that shows now. */
export function pickSky() {
  const u = skyUniforms;
  const isDay =
    hooks.perfTest?.sky !== 'full' &&
    u.sunDirection.value.y > -0.02 &&
    u.uMoonBright.value <= 0.001 &&
    u.uMilkyWay.value <= 0.001 &&
    u.uAuroraIntensity.value <= 0.001 &&
    u.uFarStorm.value.w <= 0.001 &&
    u.uFlash.value.w <= 0.001 &&
    u.uFireworkPos.value.w <= 0.001;
  // (The bank fades in from a density of 0.38)
  const isFair = u.uCloudDensity.value <= 0.38;
  skySphereMesh.material = isDay ? (isFair ? fairSky : daySky) : nightSky;
}

// For the loading screen's warm-up, so none compiles at dusk or in a storm
hooks.warmUps.push(async () => {
  const others = [...new Set([nightSky, daySky, fairSky])].map(
    (material) => new THREE.Mesh(skySphereGeo, material)
  );
  for (const mesh of others) mesh.renderOrder = skySphereMesh.renderOrder;
  skyGroup.add(...others);
  return () => skyGroup.remove(...others);
});

// --- CELESTIAL SHADERS ---

export const moonUniforms = {
  uTime: {value: 0.0},
  overcast: {value: 0.0},
  dayFactor: {value: 1.0},
  uSunDirectionWorld: {value: new THREE.Vector3(1, 0, 0)},
  uMoonRotMat: {value: new THREE.Matrix3()},
  uNoiseTex: {value: skyNoiseTexture},
  uCloudNoiseTex: skyUniforms.uCloudNoiseTex,
  uCloudDensity: {value: 0.5},
  uCloudHeight: skyUniforms.uCloudHeight,
  uCloudTypes: skyUniforms.uCloudTypes,
  uCloudCover: skyUniforms.uCloudCover,
  uSnowDeck: skyUniforms.uSnowDeck,
  uMoonDir: moonlightUniforms.uMoonDir,
  uMoonBright: moonlightUniforms.uMoonBright,
  uMoonSkyDir: {value: new THREE.Vector3(0, 0.2, -1)},
  uCameraPos: {value: new THREE.Vector3()},
  // For hiding behind the anime style's horizon towers (TOWER_GLSL)
  uShowClouds: skyUniforms.uShowClouds,
  offset: skyUniforms.offset,
  uSkyTime: skyUniforms.uTime,
  uTowerProfile: skyUniforms.uTowerProfile,
  uTowerHorizon: skyUniforms.uTowerHorizon,
  // The real near side (NASA's LRO albedo map, public domain; via the
  // Nightscape demo), once loaded: until then the moon is procedural
  uMoonMap: {value: null},
  uHasMoonMap: {value: 0},
};
// Bundled with the game, so it never waits on the network
new THREE.TextureLoader().load(moonMapUrl, (tex) => {
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  moonUniforms.uMoonMap.value = tex;
  moonUniforms.uHasMoonMap.value = 1;
});

// Moon (paired with moonOrbitRadius = 27500 in flight-camera.js so it sits
// beyond the 27 km far-terrain ring at the same apparent size; 64x48 keeps
// the limb smooth when mushroom-trip.js swells it 5-10x)
const moonGeo = new THREE.SphereGeometry(440, 64, 48);
const moonMat = new THREE.ShaderMaterial({
  vertexShader: moonVertShader,
  fragmentShader: CLOUD_GLSL + TOWER_GLSL + moonFragShader,
  uniforms: moonUniforms,
  transparent: true,
  // In the art styles the post pass inks breaks in the depth buffer, so
  // a moon written there gets an ink ring even when it's nearly invisible by
  // day. It stays out of the depth buffer and is drawn after the other see-
  // through sky objects (the stars), so none of them show through it.
  depthWrite: !ART_POST,
  fog: false,
});
export const moonMesh = new THREE.Mesh(moonGeo, moonMat);
if (ART_POST) moonMesh.renderOrder = 1;
skyGroup.add(moonMesh);

// Stars
const starsGeo = new THREE.BufferGeometry();
const starsCount = 4000;
const starsPos = new Float32Array(starsCount * 3);
const starsColors = new Float32Array(starsCount * 3);
const starsSizes = new Float32Array(starsCount);
const starsPhases = new Float32Array(starsCount);
const _starsRng = ChillFlightLogic.mulberry32(ChillFlightLogic.WORLD_SEED + 1);
for (let i = 0; i < starsCount; i++) {
  const i3 = i * 3;
  const u = _starsRng();
  const v = _starsRng();
  const theta = u * 2.0 * Math.PI;
  const phi = Math.acos(2.0 * v - 1.0);
  const r = 28200 + _starsRng() * 1200;
  starsPos[i3] = r * Math.sin(phi) * Math.cos(theta);
  starsPos[i3 + 1] = r * Math.sin(phi) * Math.sin(theta);
  starsPos[i3 + 2] = r * Math.cos(phi);

  const sizeRand = _starsRng();
  if (sizeRand < 0.8) starsSizes[i] = 1.0 + _starsRng() * 1.5;
  else if (sizeRand < 0.98) starsSizes[i] = 3.0 + _starsRng() * 2.0;
  else starsSizes[i] = 6.0 + _starsRng() * 4.0;

  const colorType = _starsRng();
  let rC, gC, bC;
  if (colorType < 0.6) {
    rC = 1;
    gC = 1;
    bC = 1;
  } else if (colorType < 0.8) {
    rC = 0.8;
    gC = 0.9;
    bC = 1;
  } else if (colorType < 0.95) {
    rC = 1;
    gC = 0.9;
    bC = 0.8;
  } else {
    rC = 1;
    gC = 0.8;
    bC = 0.8;
  }

  const brightness = 0.5 + _starsRng() * 0.5;
  starsColors[i3] = rC * brightness;
  starsColors[i3 + 1] = gC * brightness;
  starsColors[i3 + 2] = bC * brightness;

  starsPhases[i] = _starsRng() * Math.PI * 2.0;
}
// The last one is a planet like Mars: low in the sky, reddish and steady (a
// negative phase stops it twinkling)
{
  const i3 = (starsCount - 1) * 3;
  const theta = _starsRng() * 2.0 * Math.PI;
  const elev = 0.12 + _starsRng() * 0.08;
  const r = 28500;
  starsPos[i3] = r * Math.cos(elev) * Math.cos(theta);
  starsPos[i3 + 1] = r * Math.sin(elev);
  starsPos[i3 + 2] = r * Math.cos(elev) * Math.sin(theta);
  starsSizes[starsCount - 1] = 7.0;
  starsColors[i3] = 1.0;
  starsColors[i3 + 1] = 0.72;
  starsColors[i3 + 2] = 0.55;
  starsPhases[starsCount - 1] = -1;
}
starsGeo.setAttribute('position', new THREE.BufferAttribute(starsPos, 3));
starsGeo.setAttribute('color', new THREE.BufferAttribute(starsColors, 3));
starsGeo.setAttribute('size', new THREE.BufferAttribute(starsSizes, 1));
starsGeo.setAttribute('phase', new THREE.BufferAttribute(starsPhases, 1));

export const starsMat = new THREE.ShaderMaterial({
  uniforms: {
    uOpacity: {value: 1.0},
    // Seconds, wrapped every 1000 s so the sines keep their precision (the
    // jump is lost in the flicker); set in game-loop.js
    uTime: {value: 0},
    uMoonDir: moonlightUniforms.uMoonDir,
    uMoonBright: moonlightUniforms.uMoonBright,
    uMoonCos: moonlightUniforms.uMoonCos,
  },
  vertexShader: `
    uniform float uTime;
    uniform vec3 uMoonDir;
    uniform float uMoonBright;
    uniform float uMoonCos;
    attribute float size;
    attribute vec3 color;
    attribute float phase;
    varying vec3 vColor;
    void main() {
      vec3 d = normalize(position);
      // Low stars shine through more air: dimmer, warmer and twinkling more
      float air = 1.0 - smoothstep(0.0, 0.35, d.y);
      vec3 c = color * mix(vec3(1.0), vec3(1.0, 0.72, 0.52), air * 0.6)
             * (1.0 - air * 0.4);
      // Twinkling: air turbulence flickers each star a few times a second,
      // irregularly (three sines at the star's own rates), deeper low down.
      // Planets (phase < 0) shine steadily.
      if (phase >= 0.0) {
        float s = phase;
        float n = 0.5 * sin(uTime * (11.0 + 7.0 * fract(s * 1.37)) + s * 40.0)
                + 0.3 * sin(uTime * (17.0 + 9.0 * fract(s * 2.11)) + s * 13.0)
                + 0.2 * sin(uTime * (5.0 + 3.0 * fract(s * 3.70)) + s * 7.0);
        c *= 1.0 - mix(0.22, 0.5, air) * (0.5 + 0.5 * n);
      }
      // The moon's glare hides faint stars near it, and its solid disc hides
      // all stars behind its dark limb (even when swollen 5-10x on a trip)
      float moonDot = dot(d, uMoonDir);
      float glare = smoothstep(min(0.94, uMoonCos - 0.04), uMoonCos, moonDot) * uMoonBright;
      c *= (1.0 - min(glare * 1.2, 0.9))
         * (1.0 - smoothstep(uMoonCos - 0.002, uMoonCos, moonDot));
      vColor = c;
      vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = size;
      gl_Position = projectionMatrix * mvPosition;
    }
  `,
  fragmentShader: `
    uniform float uOpacity;
    varying vec3 vColor;
    void main() {
      float dist = length(gl_PointCoord - vec2(0.5));
      if (dist > 0.5) discard;
      float alpha = pow((0.5 - dist) * 2.0, 1.5);
      gl_FragColor = vec4(vColor, alpha * uOpacity);
    }
  `,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  fog: false,
});
Object.defineProperty(starsMat, 'opacity', {
  get: function () {
    return this.uniforms.uOpacity.value;
  },
  set: function (v) {
    this.uniforms.uOpacity.value = v;
  },
});
const starsMesh = new THREE.Points(starsGeo, starsMat);
skyGroup.add(starsMesh);

// Shooting stars (after the Nightscape demo, github.com/WeebLabs/Nightscape):
// both ends of the path are picked on screen so the whole streak is seen,
// clear of the moon and above the horizon. Speed and length vary (0.3-2 s),
// and about one in twelve is a brighter, longer fireball with a faint 4-point
// star glint and emerald-cyan ionization flare. Rendered as ONE tapered GPU
// ribbon mesh (24 triangles, 0 draw calls when idle, zero per-vertex CPU loop).
const METEOR_SEGS = 12;
const METEOR_RADIUS = 15000;
const METEOR_HEAD_Y = (METEOR_SEGS - 1) / METEOR_SEGS;
// The ribbon's half-width, and how far it goes ahead of the head, in the
// meteor's half-widths
const METEOR_REACH = 2.4;
const shootingStarGeo = new THREE.PlaneGeometry(1, 1, 1, METEOR_SEGS);
const meteorUniforms = {
  uStart: {value: new THREE.Vector3(0, 1, 0)},
  uTangent: {value: new THREE.Vector3(1, 0, 0)},
  // x: total arc radians, y: head fraction (0..1), z: trail fraction, w: world half-width
  uParams: {value: new THREE.Vector4(0.2, 0.5, 0.25, 42)},
  // x: brightness, y: fireball (0 or 1), z: elapsed time, w: cyan-vs-gold ionization tint
  uLife: {value: new THREE.Vector4(0, 0, 0, 0)},
};
const shootingStarMat = new THREE.ShaderMaterial({
  uniforms: meteorUniforms,
  transparent: true,
  depthWrite: false,
  depthTest: true,
  side: THREE.DoubleSide,
  forceSinglePass: true,
  // Pure additive RGB; leave destination alpha untouched for anime sky/outline safety
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
  fog: false,
  vertexShader: /* glsl */ `
    uniform vec3 uStart;
    uniform vec3 uTangent;
    uniform vec4 uParams;
    uniform vec4 uLife;
    // Where a point is from the head, across and ahead, in half-widths
    varying vec2 vAt;
    varying float vTail; // 1 at the head, 0 at the tail's end
    varying float vArcPos;

    const float HEAD_Y = ${METEOR_HEAD_Y.toFixed(6)};
    const float RADIUS = ${METEOR_RADIUS.toFixed(1)};
    const float REACH = ${METEOR_REACH.toFixed(2)};

    void main() {
      float arcLen = uParams.x;
      float headF = uParams.y;
      float halfW = uParams.w;

      // The top row is just ahead of the head; rows below HEAD_Y trace back
      // along the exact great-circle arc on the sky dome
      float back = max(0.0, 1.0 - uv.y / HEAD_Y);
      float f = max(0.0, headF - back * uParams.z);
      // (while it's young the wake fades out where the path began)
      vTail = min(1.0 - back, f / max(headF, 0.001));
      float a = arcLen * f;
      vec3 dir = uStart * cos(a) + uTangent * sin(a);
      vec3 tanDir = uTangent * cos(a) - uStart * sin(a);

      vec4 mv = modelViewMatrix * vec4(dir * RADIUS, 1.0);
      vec2 along = mat3(modelViewMatrix)[0].xy * tanDir.x
        + mat3(modelViewMatrix)[1].xy * tanDir.y
        + mat3(modelViewMatrix)[2].xy * tanDir.z;
      float len = length(along);
      along = len > 0.001 ? along / len : vec2(1.0, 0.0);

      float ahead = uv.y > HEAD_Y + 0.01 ? REACH : 0.0;
      vAt = vec2(position.x * 2.0 * REACH, ahead - (headF - f) * arcLen * RADIUS * len / halfW);
      mv.xy += (vec2(along.y, -along.x) * vAt.x + along * ahead) * halfW;
      gl_Position = projectionMatrix * mv;
      vArcPos = f * 120.0;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec4 uLife;
    varying vec2 vAt;
    varying float vTail;
    varying float vArcPos;

    const float REACH = ${METEOR_REACH.toFixed(2)};

    void main() {
      float bright = uLife.x;
      float fireball = uLife.y;

      // A round head, by true distance, with a faint 4-point glint on
      // fireballs; it has faded out by the ribbon's edge
      vec2 at = abs(vAt);
      float r2 = dot(vAt, vAt);
      float headWin = 1.0 - smoothstep(0.5 * REACH, REACH, sqrt(r2));
      float core = exp(-r2 * 3.4);
      float halo = exp(-r2 * 0.9) * 0.3;
      float glint = fireball * 0.4
        * (exp(-at.x * 7.0 - at.y * 1.3) + exp(-at.y * 7.0 - at.x * 1.3));
      float head = (core + halo + glint) * headWin;

      // The wake: narrower and fainter away from the head, but never so
      // narrow that it breaks up into dots
      float w = mix(0.42 - 0.2 * fireball, 0.72, vTail * vTail);
      float tail = exp(-vAt.x * vAt.x / (w * w)) * vTail * sqrt(vTail)
        * smoothstep(0.0, 0.2, vTail) * step(vAt.y, 0.0) * 0.8;
      // Fireballs' wakes sparkle a little, in place in the sky
      float cell = floor(vArcPos * 2.2);
      float h = fract(sin(cell * 127.1 + uLife.w * 311.7) * 43758.5453);
      tail *= 1.0 + fireball * 0.3 * smoothstep(0.55, 0.95, h) * sin(uLife.z * 28.0 + h * 6.28);

      float a = max(head, tail) * bright;
      if (a < 0.003) discard;

      // White-blue (or a faint emerald-cyan flash) near the head, cooling to
      // a warm gold wake
      vec3 ion = mix(vec3(0.76, 0.9, 1.0), vec3(0.42, 0.98, 0.88), uLife.w);
      vec3 col = mix(vec3(1.0, 0.66, 0.3), ion, smoothstep(0.24, 0.88, vTail));
      col = mix(col, vec3(1.0, 0.99, 0.96), min(core + glint, 0.96));
      gl_FragColor = vec4(col * a, 0.0);
    }
  `,
});
const shootingStarMesh = new THREE.Mesh(shootingStarGeo, shootingStarMat);
shootingStarMesh.name = 'shootingStar';
shootingStarMesh.visible = false;
shootingStarMesh.frustumCulled = false;
shootingStarMesh.renderOrder = 3;
skyGroup.add(shootingStarMesh);

const meteor = {
  on: false,
  t: 0,
  dur: 1,
  L: 0.2,
  trail: 0.25,
  bright: 1,
  fireball: false,
  tint: 0,
};
const _metA = new THREE.Vector3();
const _metT = new THREE.Vector3();
const _metP = new THREE.Vector3();
const _metE = new THREE.Vector3();
const _metU = new THREE.Vector3();
const _metNdc = new THREE.Vector3();
const _metCam = new THREE.Vector3();

const _metFwd = new THREE.Vector3();

function onScreen(dir) {
  camera.getWorldDirection(_metFwd);
  if (dir.dot(_metFwd) <= 0.1) return false;
  _metNdc.copy(dir).multiplyScalar(METEOR_RADIUS).add(_metCam).project(camera);
  return Math.abs(_metNdc.x) < 0.92 && Math.abs(_metNdc.y) < 0.92;
}

// The point on the path at fraction f (0 start, 1 end), as a unit vector
function meteorAt(f, out) {
  const a = meteor.L * f;
  return out
    .copy(_metA)
    .multiplyScalar(Math.cos(a))
    .addScaledVector(_metT, Math.sin(a));
}

// Try to launch a meteor across the view; false if too little sky shows
function launchMeteor(moonDir, fireball) {
  camera.getWorldPosition(_metCam);
  for (let i = 0; i < 40; i++) {
    _metNdc.set(Math.random() * 1.7 - 0.85, Math.random() * 1.7 - 0.85, 0.5);
    _metA.copy(_metNdc).unproject(camera).sub(_metCam).normalize();
    if (_metA.y < 0.1 || _metA.dot(moonDir) > Math.cos(0.25)) continue;
    // Heading: always somewhat downward across the sky
    _metE.set(_metA.z, 0, -_metA.x).normalize();
    _metU.crossVectors(_metA, _metE);
    const th = -Math.PI * (0.12 + Math.random() * 0.76);
    _metT
      .copy(_metE)
      .multiplyScalar(Math.cos(th))
      .addScaledVector(_metU, Math.sin(th));
    meteor.L = (fireball ? 0.3 : 0.16) + Math.random() * 0.26;
    meteorAt(1, _metP);
    if (
      _metP.y > 0.04 &&
      _metP.dot(moonDir) < Math.cos(0.15) &&
      onScreen(_metP)
    ) {
      meteor.dur = meteor.L * (2.5 + Math.random() * 3) * (fireball ? 1.5 : 1);
      meteor.trail = fireball ? 0.52 : 0.3 + Math.random() * 0.14;
      meteor.bright = fireball ? 1.85 : 0.9 + Math.random() * 0.55;
      meteor.fireball = fireball;
      // Rare fireballs often flash faint emerald-cyan from ionized magnesium/oxygen
      meteor.tint = fireball
        ? 0.45 + Math.random() * 0.55
        : Math.random() * 0.35;
      meteor.t = 0;
      meteor.on = true;
      meteorUniforms.uStart.value.copy(_metA);
      meteorUniforms.uTangent.value.copy(_metT);
      meteorUniforms.uParams.value.set(
        meteor.L,
        0,
        meteor.trail,
        fireball ? 92 : 48 + Math.random() * 18
      );
      return true;
    }
  }
  return false;
}

// Called every frame: launches a meteor now and then (about every 30 s) while
// the stars show (sky 0..1), or right away with force, and moves it along.
// Returns whether one is in flight.
export function updateShootingStar(delta, moonDir, sky, force = false) {
  if (!meteor.on) {
    if (force || (sky > 0.5 && Math.random() < delta / 30)) {
      launchMeteor(moonDir, force === 'fireball' || Math.random() < 1 / 12);
    }
    if (!meteor.on) return false;
  }
  meteor.t += delta;
  const p = meteor.t / meteor.dur;
  if (p >= 1) {
    meteor.on = false;
    shootingStarMesh.visible = false;
    return false;
  }
  // Flares up quickly, burns out toward the end
  const life =
    Math.min(1, p / 0.08) * (1 - Math.pow(p, 3)) * meteor.bright * sky;
  meteorUniforms.uParams.value.y = p;
  meteorUniforms.uLife.value.set(
    life,
    meteor.fireball ? 1 : 0,
    meteor.t,
    meteor.tint
  );
  shootingStarMesh.visible = life > 0.004;
  return true;
}

// Rainbow

export const rainbowUniforms = {
  uAlpha: {value: 0.0},
  // Mushroom trip (mushroom-trip.js): 0-1 brighter, shimmering, wobbling
  uTrip: {value: 0.0},
  uTripTime: {value: 0.0},
};

const rainbowGeo = new THREE.RingGeometry(9000, 15200, 128, 1, 0, Math.PI * 2);
const rainbowMat = new THREE.ShaderMaterial({
  vertexShader: rainbowVertShader,
  fragmentShader: rainbowFragShader,
  uniforms: rainbowUniforms,
  transparent: true,
  // Standard alpha RGB blend while leaving destination alpha untouched for anime
  blending: THREE.CustomBlending,
  blendSrc: THREE.SrcAlphaFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
  depthWrite: false,
  depthTest: true,
  fog: false,
  side: THREE.DoubleSide,
  forceSinglePass: true,
});

export const rainbowMesh = new THREE.Mesh(rainbowGeo, rainbowMat);
rainbowMesh.name = 'rainbow';
rainbowMesh.visible = false;
rainbowMesh.frustumCulled = false;
skyGroup.add(rainbowMesh);

// 22-degree ice halo, sundogs, and low-sun pillar for cold/snowy skies
// (adapted from dxu/wobble-fx/snow world/sky.mjs; zero cost outside snow)
export const iceHaloUniforms = {
  uSunDir: skyUniforms.sunDirection,
  uSunColor: {value: new THREE.Color(1, 0.96, 0.88)},
  uAlpha: {value: 0.0},
  uNight: {value: 0.0},
};

const iceHaloGeo = new THREE.PlaneGeometry(15600, 15600);
const iceHaloMat = new THREE.ShaderMaterial({
  vertexShader: iceHaloVertShader,
  fragmentShader: iceHaloFragShader,
  uniforms: iceHaloUniforms,
  transparent: true,
  // Pure additive RGB while leaving destination alpha untouched for anime
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
  depthWrite: false,
  depthTest: true,
  fog: false,
  side: THREE.DoubleSide,
  forceSinglePass: true,
});

export const iceHaloMesh = new THREE.Mesh(iceHaloGeo, iceHaloMat);
iceHaloMesh.name = 'iceHalo';
iceHaloMesh.visible = false;
iceHaloMesh.frustumCulled = false;
iceHaloMesh.renderOrder = 1;
skyGroup.add(iceHaloMesh);

// Warm up shooting star, rainbow and (on mid+ presets) ice halo shaders during
// boot so none hitch when first appearing in flight on phones
hooks.warmUps.push(async () => {
  const starVis = shootingStarMesh.visible;
  const bowVis = rainbowMesh.visible;
  const bowAlpha = rainbowUniforms.uAlpha.value;
  const haloVis = iceHaloMesh.visible;
  const haloAlpha = iceHaloUniforms.uAlpha.value;
  const warmHalo = state.SEGMENTS > 20;
  shootingStarMesh.visible = true;
  rainbowMesh.visible = true;
  if (warmHalo) iceHaloMesh.visible = true;
  if (!bowVis) rainbowUniforms.uAlpha.value = 0;
  if (warmHalo && !haloVis) iceHaloUniforms.uAlpha.value = 0;
  return () => {
    shootingStarMesh.visible = starVis;
    rainbowMesh.visible = bowVis;
    rainbowUniforms.uAlpha.value = bowAlpha;
    iceHaloMesh.visible = haloVis;
    iceHaloUniforms.uAlpha.value = haloAlpha;
  };
});

// Daytime sky color: the palette's, overridable via URL param.
_daySky.setHex(
  selectedPalette.day !== undefined ? selectedPalette.day : 0x4ca1f0
);
if (ChillFlightLogic.DAY_COLOR) {
  const dayHex = parseInt(ChillFlightLogic.DAY_COLOR.replace('#', ''), 16);
  if (!isNaN(dayHex)) {
    _daySky.setHex(dayHex);
  }
}

// Frame timer for the game loop.
export const clock = new THREE.Timer();
