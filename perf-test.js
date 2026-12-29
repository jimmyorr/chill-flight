// --- PHONE SPEED TEST (?perf=test) ---
// Finds what limits the frame rate on the phone in your hand. Comparing two
// links by hand mixes in the place, the time of day, how warm the phone is
// and how long the page has been open; this holds the view still and switches
// one thing off at a time, a few times a second (perf-test-logic.js). Each
// frame is drawn at least twice, and more often on a faster phone: one that
// reaches its screen's 60 fps would otherwise show the same 60 for any saving,
// big or small. Use the link in the README, which pins the view.
import * as THREE from 'three';
import {scene} from './scene.js';
import {dirLight, renderer, skyGroup, slowShadowGlsl} from './sky.js';
import {
  chunks,
  plainTerrainMaterial,
  terrainMaterial,
  unshadedTerrainMaterial,
  waterMaterial,
} from './terrain-geometry.js';
import {state} from './state.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {performanceMonitor} from './game-performance.js';
import {ONE_SHADOW_GLSL, SOFT_SHADOW_GLSL} from './constants.js';
import {hooks} from './hooks.js';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {originalModel} from './weld.js';
import {
  EVERYTHING_ON,
  seededRandom,
  shuffledRound,
  summarizeRounds,
} from './perf-test-logic.js';

const WARM_UP_MS = 6000; // after the last map chunk has loaded
const TEST_MS = ChillFlightLogic.PERF_SECONDS * 1000;
const SETTLE_FRAMES = 4; // after each switch, while old frames finish
const MEASURE_FRAMES = 10;
const AWAY_MS = 1500; // a longer gap (another app) restarts the round
const BUSY_MS = 30; // draw each frame more often until it takes this long
const MAX_DRAWS = 8;

// Each of these goes through the scene once, up front, and returns what
// switches the setting off, which returns what switches it back on: switching
// happens a few times a second, so it has to be quick

/** Hides objects by layer, so nothing that manages `visible` shows them. */
function hideObjects(matches) {
  const found = [];
  scene.traverse((object) => {
    if (object === scene || object.isLight || !matches(object)) return;
    found.push([object, object.layers.mask]);
  });
  return () => {
    for (const [object] of found) object.layers.mask = 0;
    return () => {
      for (const [object, mask] of found) object.layers.mask = mask;
    };
  };
}

const landMaterials = [
  terrainMaterial,
  plainTerrainMaterial,
  unshadedTerrainMaterial,
];
const isLand = (m) => landMaterials.includes(m);

/** Draws objects with other materials; `swaps` is [mesh, its own, other]. */
const swapMaterials = (swaps) => () => {
  for (const [mesh, , other] of swaps) mesh.material = other;
  return () => {
    for (const [mesh, own] of swaps) mesh.material = own;
  };
};

function isWithin(object, group) {
  for (let o = object; o; o = o.parent) if (o === group) return true;
  return false;
}

function propObjects() {
  const props = new Set();
  for (const chunk of chunks.values()) {
    chunk.userData.objectsGroup?.traverse((object) => props.add(object));
  }
  return props;
}

// Draws the same shapes with no light, shadow, fog or sway worked out
function flattenProps() {
  const flat = new THREE.MeshBasicMaterial({color: 0x4a7a3a});
  const swaps = [];
  const props = propObjects();
  scene.traverse((o) => {
    if (!o.isMesh || !(o.isInstancedMesh || props.has(o))) return;
    swaps.push([o, o.material, flat]);
  });
  return swapMaterials(swaps);
}

const isProp = (o) => o.isInstancedMesh && !isLand(o.material);

// Objects with their materials changed by change(shader)
function changeMaterials(name, change, matches = isProp) {
  const clones = new Map();
  const swaps = [];
  scene.traverse((o) => {
    const m = o.material;
    if (!m?.isMeshStandardMaterial || !matches(o)) return;
    if (!clones.has(m)) {
      const clone = m.clone();
      clone.defines = {...m.defines};
      if (name === 'full') delete clone.defines.BY_DAY;
      clone.onBeforeCompile = (shader, r) => {
        m.onBeforeCompile(shader, r);
        change?.(shader);
      };
      clone.customProgramCacheKey = () => `${m.customProgramCacheKey()}${name}`;
      clones.set(m, clone);
    }
    swaps.push([o, m, clones.get(m)]);
  });
  return swapMaterials(swaps);
}

// Parts of the props' shader to leave out
const cut = (code, from, to, by) => {
  const start = code.indexOf(from);
  const end = code.indexOf(to, start);
  return start < 0 || end < 0
    ? code
    : code.slice(0, start) + by + code.slice(end + to.length);
};
const PROP_CUTS = {
  // Phones can skip hidden surfaces only if no pixel is thrown away
  solid(shader) {
    shader.fragmentShader = cut(
      shader.fragmentShader,
      'if (vThin > 0.0',
      'discard;',
      ''
    );
  },
  shadow(shader) {
    shader.fragmentShader = cut(
      shader.fragmentShader,
      'if (receiveShadow) beam *=',
      ';',
      ''
    );
  },
  // Five lookups into the shadow map, as on land, not one
  soft(shader) {
    shader.fragmentShader = shader.fragmentShader.replace(
      ONE_SHADOW_GLSL,
      SOFT_SHADOW_GLSL
    );
  },
  haze(shader) {
    shader.vertexShader = cut(
      shader.vertexShader,
      'vCloudShade = cloudShadowAt(vWorldPosition);',
      'edge * uNearEdgeFade);\n  }\n  #endif',
      'vCloudShade = 1.0; vThin = 0.0; vHaze = vec4(0.0, 0.0, 0.0, 1.0);'
    );
  },
};

// Whether an object lies wholly outside the area the shadow map covers
function isUnshaded(o) {
  const {camera} = dirLight.shadow;
  o.updateWorldMatrix(true, false);
  if (!o.boundingSphere) {
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
  }
  const {center, radius} = o.boundingSphere ?? o.geometry.boundingSphere;
  const at = center
    .clone()
    .applyMatrix4(o.matrixWorld)
    .applyMatrix4(camera.matrixWorldInverse);
  return Math.max(Math.abs(at.x), Math.abs(at.y)) > camera.right + radius;
}

const noShadowCode = (shader) => {
  for (const part of ['vertexShader', 'fragmentShader']) {
    shader[part] = `#undef USE_SHADOWMAP\n${shader[part]}`;
  }
};

const propsWithout = (...parts) =>
  changeMaterials(parts.join(), (shader) => {
    for (const part of parts) PROP_CUTS[part](shader);
  });

// Draws props with three corners of its own for every triangle (weld.js)
function unshareCorners() {
  const swaps = [];
  scene.traverse((o) => {
    const original = o.isInstancedMesh && originalModel(o.geometry);
    if (original) swaps.push([o, o.geometry, original]);
  });
  return () => {
    for (const [mesh, , original] of swaps) mesh.geometry = original;
    return () => {
      for (const [mesh, shared] of swaps) mesh.geometry = shared;
    };
  };
}

// Draws the land's shapes in one colour
function flattenLand() {
  return swapLand(new THREE.MeshBasicMaterial({color: 0x5a7a4a}));
}

function swapLand(material, from) {
  const swaps = [];
  scene.traverse((o) => {
    if (from ? o.material === from : isLand(o.material)) {
      swaps.push([o, o.material, material]);
    }
  });
  return swapMaterials(swaps);
}

// Every water tile's material has its own depth map, which `make` hands on
const isWater = (m) => m?.onBeforeCompile === waterMaterial.onBeforeCompile;
function swapWater(make) {
  const swaps = [];
  scene.traverse((o) => {
    if (isWater(o.material)) swaps.push([o, o.material, make(o.material)]);
  });
  return swapMaterials(swaps);
}

function flattenWater() {
  const flat = new THREE.MeshBasicMaterial({
    color: 0x2a6aa8,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  return swapWater(() => flat);
}

// With the code for lamps, northern lights, fireworks and whitecaps
function waterWithAll() {
  return swapWater((own) => {
    const full = own.clone();
    full.userData = own.userData;
    delete full.defines.BY_DAY;
    full.onBeforeCompile = own.onBeforeCompile;
    return full;
  });
}

// The water with parts of its shader changed: [what, by what] pairs
function changeWater(name, changes) {
  return swapWater((own) => {
    const changed = own.clone();
    changed.userData = own.userData;
    changed.onBeforeCompile = (shader, r) => {
      own.onBeforeCompile.call(changed, shader, r);
      for (const [from, to] of changes) {
        if (!shader.fragmentShader.includes(from)) {
          throw new Error(`The water's shader has no "${from}"`);
        }
        shader.fragmentShader = shader.fragmentShader.replace(from, to);
      }
    };
    changed.customProgramCacheKey = () =>
      `${own.customProgramCacheKey()}${name}`;
    return changed;
  });
}
const WATER_CHANGES = {
  clouds: [['if (uShowClouds && skyFresnel', 'if (false && skyFresnel']],
  glints: [['if (glintFade > 0.001)', 'if (false)']],
  reefs: [['if (reefAmount > 0.004)', 'if (false)']],
  foam: [['if (vWaterDepth > 0.0 && swampWater', 'if (false && swampWater']],
};
const waterWithout = (...parts) =>
  changeWater(
    parts.join(),
    parts.flatMap((id) => WATER_CHANGES[id])
  );

// The water you fish in (fishing.js), as a flat colour or with parts of its
// shader changed. Nothing to swap when you aren't fishing.
function swapFishingWater(make) {
  const mesh = scene.getObjectByName('fishing-water');
  return swapMaterials(
    mesh ? [[mesh, mesh.material, make(mesh.material)]] : []
  );
}
function flattenFishingWater() {
  return swapFishingWater(
    () =>
      new THREE.MeshBasicMaterial({
        color: 0x2a6aa8,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      })
  );
}
const FISHING_CHANGES = {
  clouds: [['if (uShowClouds && ', 'if (false && ']],
  rings: [
    [
      'if (uRippleCount > 0 && vRadial < uLocalRadius && rippleAA',
      'if (false && rippleAA',
    ],
  ],
  posts: [['if (uPilingCount > 0.5 &&', 'if (false &&']],
  near: [
    ['if (uBoatHull.z > 0.5 &&', 'if (false &&'],
    ['if (uSpotClarity > 0.05 &&', 'if (false &&'],
    ['if (uLanternGlow > 0.01 &&', 'if (false &&'],
    ['if (outsideLocal < 0.95 && shoreDist', 'if (false && shoreDist'],
  ],
};
const fishingWithout = (...parts) =>
  swapFishingWater((own) => {
    const changed = own.clone();
    changed.uniforms = own.uniforms;
    for (const [from, to] of parts.flatMap((id) => FISHING_CHANGES[id])) {
      if (!changed.fragmentShader.includes(from)) {
        throw new Error(`The fishing water's shader has no "${from}"`);
      }
      changed.fragmentShader = changed.fragmentShader.replace(from, to);
    }
    return changed;
  });

// Parts of the land's shader to leave out, each as [what, by what] pairs
const LAND_CHANGES = {
  detail: [['terrainSurfaceDetail(diffuseColor.rgb, snowWhiteness);', '']],
  shortDetail: [
    [
      'terrainSurfaceDetail(diffuseColor.rgb, snowWhiteness);',
      `{
        vec2 wp = vWorldPosition.xz;
        float near = 1.0 - smoothstep(350.0, 1800.0, vDistanceXZ);
        float patches = terrainNoise(wp * 0.028) - 0.5;
        float hills = terrainNoise(wp * 0.0014 + vec2(3.7, 11.2)) - 0.5;
        diffuseColor.rgb *= 1.0 + patches * 0.13 * near + hills * vec3(0.2, 0.08, -0.2);
      }`,
    ],
  ],
  mist: [['groundFogAlong(cameraPosition, vWorldPosition)', '0.0']],
  rock: [['{\n        vec3 faceN = ', 'if (false) {\n        vec3 faceN = ']],
  // The sky's light without its faint highlight
  sky: [
    [
      '#include <lights_fragment_end>',
      'reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert(material.diffuseColor);',
    ],
  ],
  sun: [
    [
      'vec3 light = NL * directLight.color;',
      `reflectedLight.directDiffuse += NL * directLight.color * RECIPROCAL_PI * material.diffuseColor;
      return;
      vec3 light = NL * directLight.color;`,
    ],
  ],
  // Shade from clouds and under trees
  shade: [
    [
      'float cloudShade = cloudShadowAt(vWorldPosition);',
      'float cloudShade = 1.0;',
    ],
    ['if (uGroundShade > 0.0 &&', 'if (false &&'],
  ],
};

// The land with parts of its shader changed: [what, by what] pairs
function changeLand(name, changes) {
  const material = plainTerrainMaterial.clone();
  material.defines = {...plainTerrainMaterial.defines};
  material.onBeforeCompile = (shader, r) => {
    terrainMaterial.onBeforeCompile(shader, r);
    for (const [from, to] of changes) {
      if (!shader.fragmentShader.includes(from)) {
        throw new Error(`The land's shader has no "${from}"`);
      }
      shader.fragmentShader = shader.fragmentShader.replace(from, to);
    }
  };
  material.customProgramCacheKey = () => name;
  return swapLand(material);
}

// Shadows are still drawn, but no surface looks up whether it's in one
function ignoreShadows() {
  const meshes = [];
  scene.traverse((o) => o.receiveShadow && meshes.push(o));
  const set = (on) => {
    for (const mesh of meshes) mesh.receiveShadow = on;
  };
  return () => {
    set(false);
    return () => set(true);
  };
}

// The blurred glass behind the buttons and readouts
function clearGlass() {
  const style = document.createElement('style');
  style.textContent =
    '*, *::before, *::after {backdrop-filter: none !important;' +
    '-webkit-backdrop-filter: none !important}';
  document.head.appendChild(style);
  style.disabled = true;
  return () => {
    style.disabled = false;
    return () => {
      style.disabled = true;
    };
  };
}

// Draws the picture into a texture that smooths edges with this many samples:
// a canvas keeps its own setting for good, and two flights can't be compared
// as the phone's heat makes a bigger difference
let showOffscreen = null; // without it the browser doesn't wait for the drawing
const setTarget = renderer?.setRenderTarget.bind(renderer);
function drawOffscreen(samples) {
  const {x: w, y: h} = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(w, h, {samples});
  const quad = new FullScreenQuad(
    new THREE.MeshBasicMaterial({map: target.texture})
  );
  return () => {
    showOffscreen = () => {
      setTarget(null);
      quad.render(renderer);
      setTarget(target);
    };
    renderer.setRenderTarget = (to, ...rest) =>
      setTarget(to ?? target, ...rest);
    setTarget(target);
    return () => {
      showOffscreen = null;
      renderer.setRenderTarget = setTarget;
      setTarget(null);
    };
  };
}

const finishWith = (steps) => () => {
  hooks.perfTest.finish = steps;
  return () => {
    hooks.perfTest.finish = null;
  };
};

let passBreak = null;

const SETTINGS = {
  // Into a quarter of the picture: resizing it would cost time of its own
  sharpness: {
    label: 'Half sharpness',
    prepare: () => () => {
      const {x: w, y: h} = renderer.getSize(new THREE.Vector2());
      renderer.setViewport(0, 0, w / 2, h / 2);
      return () => renderer.setViewport(0, 0, w, h);
    },
  },
  props: {
    label: 'No trees or buildings',
    prepare() {
      const props = propObjects();
      return hideObjects((o) => o.isInstancedMesh || props.has(o));
    },
  },
  flatProps: {label: 'Props in flat colour', prepare: flattenProps},
  // With the code for lamps and shine, as at night
  propsFull: {
    label: 'Props with lamp code',
    prepare: () => changeMaterials('full'),
  },
  propsSolid: {
    label: 'Props, no edge dither',
    prepare: () => propsWithout('solid'),
  },
  propsShadow: {
    label: 'Props, no shadow on them',
    prepare: () => propsWithout('shadow'),
  },
  propsFar: {
    label: 'Far props, no shadow code',
    prepare: () =>
      changeMaterials(
        'propsFar',
        noShadowCode,
        (o) => isProp(o) && isUnshaded(o)
      ),
  },
  propsNoShadow: {
    label: 'Props, no shadow code',
    prepare: () => changeMaterials('propsNoShadow', noShadowCode),
  },
  landShadow: {
    label: 'Far land with shadow code',
    prepare: () => swapLand(plainTerrainMaterial, unshadedTerrainMaterial),
  },
  propsSoft: {
    label: 'Props with soft shadows',
    prepare: () => propsWithout('soft'),
  },
  propsHaze: {
    label: 'Props without haze',
    prepare: () => propsWithout('haze'),
  },
  propsBare: {
    label: 'Props without all these',
    prepare: () => propsWithout('solid', 'shadow', 'haze'),
  },
  corners: {label: 'Props the old way', prepare: unshareCorners},
  shadows: {
    label: 'Shadows not redrawn',
    prepare: () => () => {
      performanceMonitor.shouldUpdateShadows = () => false;
      return () => delete performanceMonitor.shouldUpdateShadows;
    },
  },
  lookups: {label: 'No shadows on things', prepare: ignoreShadows},
  // With three.js's own sums for soft shadows
  lookupsOld: {
    label: 'Shadows the old way',
    prepare: () =>
      changeMaterials(
        'lookupsOld',
        (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <shadowmap_pars_fragment>',
            slowShadowGlsl
          );
        },
        (o) => o.receiveShadow
      ),
  },
  land: {label: 'Land in flat colour', prepare: flattenLand},
  landDetail: {
    label: 'Land without texture',
    prepare: () => changeLand('landDetail', LAND_CHANGES.detail),
  },
  // With the code for the desert, the alien lands, the volcano, the mushroom
  // trip and lamps everywhere, as it was before plainTerrainMaterial
  landFull: {
    label: 'Land with all its code',
    prepare: () => swapLand(terrainMaterial),
  },
  landShort: {
    label: 'Land with less texture',
    prepare: () => changeLand('landShort', LAND_CHANGES.shortDetail),
  },
  landBare: {
    label: 'Land without all these',
    prepare: () => {
      const parts = 'detail mist rock sky sun shade'.split(' ');
      return changeLand(
        'landBare',
        parts.flatMap((id) => LAND_CHANGES[id])
      );
    },
  },
  grass: {
    label: 'No tall grass',
    prepare: () => hideObjects((o) => o.name === 'tallGrass'),
  },
  water: {label: 'Water in flat colour', prepare: flattenWater},
  waterNone: {
    label: 'No water',
    prepare: () => hideObjects((o) => isWater(o.material)),
  },
  waterFull: {label: 'Water with all its code', prepare: waterWithAll},
  waterClouds: {
    label: 'No clouds in water',
    prepare: () => waterWithout('clouds'),
  },
  waterBare: {
    label: 'Water without details',
    prepare: () => waterWithout(...Object.keys(WATER_CHANGES)),
  },
  fish: {label: 'Fishing water, flat', prepare: flattenFishingWater},
  fishClouds: {
    label: 'Fishing, no clouds',
    prepare: () => fishingWithout('clouds'),
  },
  fishRings: {
    label: 'Fishing, no rings',
    prepare: () => fishingWithout('rings', 'posts'),
  },
  fishBare: {
    label: 'Fishing, none of it',
    prepare: () => fishingWithout(...Object.keys(FISHING_CHANGES)),
  },
  // Compare these three with each other, not with everything on
  smooth0: {label: 'Jagged edges', prepare: () => drawOffscreen(0)},
  smooth2: {label: 'Edges, 2 samples', prepare: () => drawOffscreen(2)},
  smooth4: {label: 'Edges, 4 samples', prepare: () => drawOffscreen(4)},
  // The anime style's full-screen steps (outline-pass.js)
  finishNone: {label: 'Straight to screen', prepare: () => finishWith('none')},
  finishJagged: {label: 'Anime, no FXAA', prepare: () => finishWith('jagged')},
  finishFxaa: {
    label: 'Anime, full FXAA',
    prepare: () => finishWith('fullFxaa'),
  },
  finishBrush: {label: 'Anime, brush', prepare: () => finishWith('brush')},
  sky: {
    label: 'No sky or clouds',
    prepare: () => hideObjects((o) => isWithin(o, skyGroup)),
  },
  skyFull: {
    label: 'Sky with night code',
    prepare: () => () => {
      hooks.perfTest.sky = 'full';
      return () => {
        hooks.perfTest.sky = null;
      };
    },
  },
  // The browser blurs once a frame, however often the game draws it
  glass: {label: 'No blurred glass', prepare: clearGlass, once: true},
  scene: {label: 'Empty picture', prepare: () => hideObjects(() => true)},
};

const only = ChillFlightLogic.PERF_ONLY?.split(',');
const ids = Object.keys(SETTINGS).filter((id) => !only || only.includes(id));
const random = seededRandom(1);
const rounds = [];
const switches = {};
let panel = null;
let restore = null;
let order = null; // this round's bursts (null while loading and warming up)
let step = 0;
let current = null; // this round's results
let draws = 2; // of each frame
let practiced = false; // one round first, so every shader is compiled
let frames = 0;
let from = 0;
let testAt = 0;
let loadedAt = 0;
let lastAt = 0;
let done = false;
let cpuStart = 0;

// Milliseconds for a fixed sum: tells a slowed-down processor (heat, Low
// Power Mode) or browser from a slow game
function cpuProbe() {
  let best = Infinity;
  for (let i = 0; i < 3; i++) {
    const t = performance.now();
    let x = 0;
    for (let n = 1; n < 3e6; n++) x += Math.sqrt(n) % 1.7;
    if (x > 0) best = Math.min(best, performance.now() - t);
  }
  return best;
}

export function showPanel(text) {
  if (!panel) {
    panel = document.createElement('div');
    panel.id = 'perf-test';
    panel.setAttribute('data-no-translate', '');
    panel.style.cssText =
      'position:fixed;left:8px;right:8px;z-index:100000;' +
      'top:calc(env(safe-area-inset-top, 0px) + 76px);' +
      'max-width:420px;box-sizing:border-box;padding:10px 12px;' +
      'font:12px/1.5 ui-monospace,Menlo,monospace;white-space:pre;' +
      'color:#fff;background:#10141c;border-radius:8px;user-select:text;' +
      '-webkit-user-select:text';
    document.body.appendChild(panel);
    // Nobody touches the phone for the length of the test: keep it awake
    navigator.wakeLock?.request('screen').catch(() => {});
    // The free camera, which holds the view still, opens the debug panel
    const debugMenu = document.getElementById('debug-menu');
    if (debugMenu) debugMenu.style.visibility = 'hidden';
  }
  panel.textContent = text;
}

function browserName() {
  const ua = navigator.userAgent;
  if (window.Capacitor?.isNativePlatform?.()) return 'app';
  if (navigator.standalone) return 'home screen';
  if (/CriOS|Chrome/.test(ua)) return 'Chrome';
  if (/FxiOS|Firefox/.test(ua)) return 'Firefox';
  return /Safari/.test(ua) ? 'Safari' : 'web view';
}

/** On a phone in the lab (lab/README.md), hands the numbers in. */
export function sendResult(result) {
  if (!window.phoneLab) return;
  // Called just after the frame is drawn, while the canvas still holds it
  const {width, height} = renderer.domElement;
  const small = document.createElement('canvas');
  small.width = 300;
  small.height = Math.round((300 * height) / width);
  small
    .getContext('2d')
    .drawImage(renderer.domElement, 0, 0, small.width, small.height);
  window.phoneLab.send(
    {
      commit: window.__COMMIT_HASH__,
      size: `${width}x${height}`,
      preset: state.graphicsPreset,
      ...result,
    },
    small.toDataURL('image/jpeg', 0.7)
  );
}

function finish() {
  done = true;
  const result = summarizeRounds(rounds, ids);
  const cpu = [cpuStart, cpuProbe()];
  // Whole frames, drawn `draws` times: the panel below divides by that
  // (all but `once` settings, such as glass)
  sendResult({kind: 'test', rounds: rounds.length, draws, cpu, ...result});
  const ms = (x, times = draws) =>
    `${x < 0 ? '-' : ''}${Math.abs(x / times).toFixed(1)}`;
  showPanel(
    [
      `Speed test 7 · ${browserName()} · ${window.__COMMIT_HASH__ || 'dev'}`,
      `${renderer.domElement.width}x${renderer.domElement.height} · ` +
        `${state.graphicsPreset} · processor ` +
        `${cpuStart.toFixed(0)} then ${cpu[1].toFixed(0)} ms`,
      '',
      `A frame takes ${ms(result.ms)} ms`,
      `(${ms(result.first)} at the start, ${ms(result.last)} at the end)`,
      'Saved by switching off:',
      ...result.settings.map(({id, saved, error}) => {
        const times = SETTINGS[id].once ? 1 : draws;
        return (
          `${SETTINGS[id].label.padEnd(22)}${ms(saved, times).padStart(5)} ` +
          `± ${ms(error, times)} ms`
        );
      }),
      '',
      `${rounds.length} rounds. Done. Please send a screenshot.`,
    ].join('\n')
  );
}

function startBurst() {
  restore?.();
  restore = switches[order[step]]?.() ?? null;
  frames = 0;
}

function startRound(now) {
  order = shuffledRound(ids, random);
  step = 0;
  current = new Map();
  // Written once a round, before the frames that count
  const left = Math.max(0, Math.ceil((testAt + TEST_MS - now) / 1000));
  showPanel(
    `Speed test, about ${left} s left\n` +
      'It flickers while it switches things on and off.\n' +
      "Keep the screen on and don't touch it"
  );
  startBurst();
}

function countFrame(now) {
  if (done) return;
  const gap = lastAt ? now - lastAt : 0;
  lastAt = now;
  if (!order) {
    const loading =
      state.isPaused || state.chunkQueue?.length > 0 || gap > AWAY_MS;
    if (!loadedAt || loading) loadedAt = now;
    if (!panel) showPanel('Speed test: loading the world');
    if (now - loadedAt < WARM_UP_MS) return;
    cpuStart = cpuProbe();
    for (const id of ids) switches[id] = SETTINGS[id].prepare();
    testAt = now;
    startRound(now);
    return;
  }
  if (practiced && (gap > AWAY_MS || state.isPaused)) {
    startRound(now);
    return;
  }
  frames++;
  if (frames === SETTLE_FRAMES) from = now;
  if (frames < SETTLE_FRAMES + MEASURE_FRAMES) return;
  current.set(order[step], (now - from) / MEASURE_FRAMES);
  step++;
  if (step < order.length) {
    startBurst();
    return;
  }
  if (practiced) {
    rounds.push(current);
  } else {
    testAt = now;
    const enough = current.get(EVERYTHING_ON) >= BUSY_MS || draws >= MAX_DRAWS;
    if (enough) practiced = true;
    else draws++;
  }
  if (now - testAt > TEST_MS && rounds.length > 0) {
    restore?.();
    finish();
    return;
  }
  startRound(now);
}

if (ChillFlightLogic.PERF_TEST && renderer && dirLight) {
  hooks.perfTest = {
    /** Wraps the frame's drawing so it happens `draws` times. */
    drawAgain: (draw) => () => {
      const shadows = renderer.shadowMap.needsUpdate;
      draw();
      passBreak ??= new THREE.WebGLRenderTarget(1, 1);
      for (let i = 1; i < draws; i++) {
        // Something small drawn elsewhere in between, or the phone's graphics
        // chip skips the first picture, seeing it gets covered
        renderer.setRenderTarget(passBreak);
        renderer.clear();
        renderer.setRenderTarget(null);
        renderer.shadowMap.needsUpdate = shadows;
        draw();
      }
      showOffscreen?.();
    },
    endFrame: countFrame,
  };
}
