// --- PHONE SPEED TEST (?perf=test) ---
// Finds what limits the frame rate on the phone in your hand. Comparing two
// links by hand mixes in the place, the time of day, how warm the phone is
// and how long the page has been open; this holds the view still and switches
// one thing off at a time, with everything on in between (perf-test-logic.js).
// Each frame is drawn twice: a phone that nearly reaches its screen's 60 fps
// would otherwise show the same 60 for any saving, big or small. Use the link in the README, which pins the view.
import * as THREE from 'three';
import {scene} from './scene.js';
import {dirLight, renderer} from './sky.js';
import {chunks} from './terrain-geometry.js';
import {state} from './state.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {globalInstancer} from './terrain-chunks.js';
import {hooks} from './hooks.js';
import {EVERYTHING_ON, summarizeRuns, testOrder} from './perf-test-logic.js';

const WARM_UP_MS = 6000; // after the last map chunk has loaded
const SETTLE_MS = 700; // after each switch
const MEASURE_MS = 2500;
const AWAY_MS = 500; // a longer gap (another app) restarts the run

/** Hides objects by layer, so nothing that manages `visible` shows them. */
function hideObjects(matches) {
  const hidden = [];
  scene.traverse((object) => {
    if (object === scene || object.isLight || !matches(object)) return;
    hidden.push([object, object.layers.mask]);
    object.layers.mask = 0;
  });
  return () => {
    for (const [object, mask] of hidden) object.layers.mask = mask;
  };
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
  const changed = [];
  const props = propObjects();
  scene.traverse((o) => {
    if (!o.isMesh || !(o.isInstancedMesh || props.has(o))) return;
    changed.push([o, o.material]);
    o.material = flat;
  });
  return () => {
    for (const [o, material] of changed) o.material = material;
    flat.dispose();
  };
}

// The same look, from shaders that could discard pixels but never do
function discardableProps() {
  const twins = new Map();
  const changed = [];
  for (const {mat, tiles} of globalInstancer.types.values()) {
    if (!twins.has(mat)) {
      const twin = mat.clone();
      twin.onBeforeCompile = (shader, r) => {
        mat.onBeforeCompile(shader, r);
        shader.fragmentShader = shader.fragmentShader.replace(
          'void main() {',
          'void main() {\nif (gl_FragCoord.x < -1.0) discard;'
        );
      };
      const key = `discard:${mat.customProgramCacheKey()}`;
      twin.customProgramCacheKey = () => key;
      twins.set(mat, twin);
    }
    for (const mesh of tiles.values()) {
      changed.push([mesh, mat]);
      mesh.material = twins.get(mat);
    }
  }
  return () => {
    for (const [mesh, mat] of changed) mesh.material = mat;
    for (const twin of twins.values()) twin.dispose();
  };
}

let pageOnly = false;
let passBreak = null;

// Each switches something off and returns how to switch it back on
const SETTINGS = {
  sharpness: {
    label: 'Half sharpness',
    off() {
      const ratio = renderer.getPixelRatio();
      renderer.setPixelRatio(ratio / 2);
      return () => renderer.setPixelRatio(ratio);
    },
  },
  props: {
    label: 'No trees or buildings',
    off() {
      const props = propObjects();
      return hideObjects((o) => o.isInstancedMesh || props.has(o));
    },
  },
  flatProps: {
    label: 'Props in flat colour',
    off: flattenProps,
  },
  // Before Dec 22 2026 every prop's shader could discard pixels, for its fade
  // at the edge of the land (createMaterial): a minus here is what that cost
  discard: {
    label: 'Props with old fade',
    off: discardableProps,
  },
  scene: {
    label: 'Empty picture',
    off: () => hideObjects(() => true),
  },
  page: {
    label: 'Game stopped',
    off() {
      pageOnly = true;
      return () => (pageOnly = false);
    },
  },
};

const order = testOrder(Object.keys(SETTINGS));
const runs = [];
let panel = null;
let restore = null;
let step = -1; // -1 while loading and warming up
let stepAt = 0;
let lastAt = 0;
let sums = null;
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

function showPanel(text) {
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

function finish() {
  done = true;
  const result = summarizeRuns(runs);
  const fps = (ms) => `${Math.round(1000 / ms)}`.padStart(3);
  const lines = [
    `Speed test · ${browserName()} · v${window.__APP_VERSION__ || 'dev'} ` +
      `(${window.__COMMIT_HASH__ || 'dev'})`,
    `${renderer.domElement.width}x${renderer.domElement.height} · ` +
      `${state.graphicsPreset} · processor ` +
      `${cpuStart.toFixed(0)} then ${cpuProbe().toFixed(0)} ms`,
    '',
    `${'Everything, twice'.padEnd(22)}${result.ms.toFixed(1)} ms  cpu ${result.cpu.toFixed(1)}`,
    'Saved per frame, drawn once:',
    ...result.settings
      .filter(({id}) => id !== 'page')
      .map(
        ({id, saved}) =>
          SETTINGS[id].label.padEnd(22) +
          `${saved < 0 ? '-' : ' '}${Math.abs(saved / 2).toFixed(1)} ms`
      ),
    `Game stopped: ${fps(result.settings.find(({id}) => id === 'page').ms).trim()} fps`,
    '',
    `Start ${fps(result.first).trim()} fps, end ${fps(result.last).trim()}. ` +
      `Under ${Math.max(0.1, result.noise / 2).toFixed(1)} ms is noise.`,
    'Done. Please send a screenshot.',
  ];
  showPanel(lines.join('\n'));
}

function startRun(now) {
  stepAt = now;
  sums = {frames: 0, cpu: 0, from: 0};
}

function nextStep(now) {
  restore?.();
  restore = null;
  step++;
  if (step >= order.length) {
    finish();
    return;
  }
  const id = order[step];
  const label = id === EVERYTHING_ON ? 'Everything on' : SETTINGS[id].label;
  if (id !== EVERYTHING_ON) restore = SETTINGS[id].off();
  const left = Math.ceil(
    ((order.length - step) * (SETTLE_MS + MEASURE_MS)) / 1000
  );
  // Written once a run, so the panel itself costs nothing while measuring
  showPanel(
    `Speed test ${step + 1} of ${order.length}, about ${left} s left\n` +
      `${label}\nKeep the screen on and don't touch it`
  );
  startRun(now);
}

/** Counts a frame; cpu is what the game itself spent on it, in ms. */
function countFrame(now, cpu) {
  if (done) return;
  const gap = lastAt ? now - lastAt : 0;
  lastAt = now;
  if (step < 0) {
    const loading =
      state.isPaused || state.chunkQueue?.length > 0 || gap > AWAY_MS;
    if (!stepAt || loading) stepAt = now;
    if (!panel) showPanel('Speed test: loading the world');
    if (now - stepAt < WARM_UP_MS) return;
    cpuStart = cpuProbe();
    nextStep(performance.now());
    lastAt = 0;
    return;
  }
  if (gap > AWAY_MS || state.isPaused) {
    startRun(now);
    return;
  }
  if (now - stepAt < SETTLE_MS) return;
  if (!sums.from) {
    sums.from = now;
    return;
  }
  sums.frames++;
  sums.cpu += cpu;
  const span = now - sums.from;
  if (span < MEASURE_MS) return;
  runs.push({
    id: order[step],
    ms: span / sums.frames,
    cpu: sums.cpu / sums.frames,
  });
  nextStep(performance.now());
}

if (ChillFlightLogic.PERF_TEST && renderer && dirLight) {
  hooks.perfTest = {
    /** Before a frame: true when the game should do nothing this time. */
    skipFrame() {
      if (pageOnly) countFrame(performance.now(), 0);
      return pageOnly;
    },
    /** Wraps the frame's drawing so it happens twice. */
    drawTwice: (draw) => () => {
      const shadows = renderer.shadowMap.needsUpdate;
      draw();
      // Something small drawn elsewhere in between, or the phone's graphics
      // chip skips the first picture, seeing it gets covered
      passBreak ??= new THREE.WebGLRenderTarget(1, 1);
      renderer.setRenderTarget(passBreak);
      renderer.clear();
      renderer.setRenderTarget(null);
      renderer.shadowMap.needsUpdate = shadows;
      draw();
    },
    endFrame: countFrame,
  };
}
