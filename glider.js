// --- HANG GLIDING ---
// Launch off any of the three colossal procedural giant mountains (Table Mountain,
// Glass Peak, Stepped Rock) via the Activities picker, an in-flight proximity
// offer near a launch terrace, or ?glide=1/2/3 (or ?glide=table-mountain etc.).
// One thumb (or arrow/WASD keys) steers with gentle bank-to-turn weight shift,
// pushes up to flare/soar slowly in rising thermals and cliff ridge lift, and
// pulls down to dive faster, as in the planes (swapped by Invert y axis): zero
// failure states, soft valley touchdown.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {LANDING_CIRCLE, giantLanding, giantLaunch} from './giant-logic.js';
import {WATER_LEVEL, waterSwell} from './constants.js';
import {state} from './state.js';
import {scene} from './scene.js';
import {camera} from './sky.js';
import {planeGroup} from './airplane.js';
import {
  birdVertexColorMat,
  getBirdRig,
  writeBirdMatrices,
} from './bird-models.js';
import {boatMat} from './boat-models.js';
import {getElevation, waterUniforms} from './terrain-geometry.js';
import {
  breakwaterTop,
  drawnGroundHeight,
  isGroundDrawn,
  rampTop,
  sampleRoad,
} from './terrain-chunks.js';
import {sweepGlider} from './breakables.js';
import {precipitation} from './weather-manager.js';
import {snowPuff, throwUp} from './particles.js';
import {laySoftShadow, softShadow} from './tire-tracks.js';
import {
  backToVehicle,
  behindCurtain,
  bringVehicle,
  canRide,
  getOff,
  getOn,
  isFading,
  keepTouches,
  offerButton,
  pauseButton,
  pauseRide,
  setFov,
} from './ride.js';
import {landingLights} from './landing-lights.js';
import {lookAbout} from './seat-view.js';
import {limbModel, skierBody, skierHead, skierOutfit} from './ski-models.js';
import {formatDistance} from './waypoint.js';
import {t} from './i18n.js';
import {log} from './logger.js';
import {uiImpactHaptic} from './haptics.js';
import {
  playGlideLaunch,
  playGlideTouchdown,
  playSplash,
  playThermalLift,
} from './sfx-events.js';
import {
  HAWKS,
  bumpGlider,
  gliderDeckOrigin,
  gliderThermals,
  hawkHeight,
  hawkPose,
  landingResult,
  newGlider,
  stepGlider,
} from './glider-logic.js';
import {
  GLIDER_LIMB_COUNT,
  LANDING_SOCK,
  REST_PILOT_OFFSET,
  WING_TIP_Y,
  WINDSOCK_LOCAL,
  chooseRestSpot,
  gliderLimbColor,
  gliderWingModel,
  landingCircleModel,
  launchDeckModel,
  poseGliderPilot,
  thermalRibbonGeometry,
  windsockConeModel,
} from './glider-models.js';

// Proximity offer range around each giant mountain's launch terrace (units)
const OFFER = 1500;
const FORGET = 1900;
const DECK_DRAW_DIST = 6500;
const BIG = 1.35; // heroic pilot & wing scale matching skiing
const THUMB = {REACH: 80, DEAD: 5, PITCH: 78};
const FOV = {WIDE: 60, TALL: 74, FAST: 8, THERMAL: 3};
const ROUND = {PITCH: [-0.85, 0.78]};

const params = new URLSearchParams(window.location.search);
const glideParam = params.get('glide');
const enabled =
  ChillFlightLogic.SHOW_OBJECTS !== false &&
  glideParam !== '0' &&
  glideParam !== 'false';

function parseStartGiant(raw) {
  if (!raw || raw === '0' || raw === 'false') return null;
  const s = raw.toLowerCase();
  if (
    s === '1' ||
    s === 'true' ||
    s === 'table-mountain' ||
    s === 'table' ||
    s === 'crest'
  ) {
    return 0;
  }
  if (s === '2' || s === 'glass-peak' || s === 'glass' || s === 'prism') {
    return 1;
  }
  if (s === '3' || s === 'stepped-rock' || s === 'stepped' || s === 'basalt') {
    return 2;
  }
  return 0;
}
const startGiantIndex = parseStartGiant(glideParam);

let on = false;
let activeGiant = null;
let glider = null;
let thermals = [];
let over = false;
let time = 0;
let steer = 0;
let dive = 0;
let flare = 0;
let trailOwed = 0;
let sparkleOwed = 0;
let skimOwed = 0;
let asked = false;
let fixed = null;
let hold = false;

const noise = {wind: 0, thermal: 0};
const eye = {
  yaw: 0,
  x: 0,
  y: 0,
  z: 0,
  roll: 0,
  pitch: 0,
  ready: false,
};
const round = lookAbout(ROUND.PITCH);
const reveal = {active: false, targetYaw: Math.PI, pull: 0};
const restSpot = {x: REST_PILOT_OFFSET.x, z: REST_PILOT_OFFSET.z, yaw: -0.45};

// Scratch math objects (zero hot-loop allocations)
const _base = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _x0 = new THREE.Vector3();
const _y0 = new THREE.Vector3();
const _look = new THREE.Vector3();
const _tipL = new THREE.Vector3();
const _tipR = new THREE.Vector3();
const _e = new THREE.Euler();
const _none = new THREE.Matrix4().makeScale(0, 0, 0);
const _outfitColor = new THREE.Color();
const _sparkColor = new THREE.Color();
const _dustColor = new THREE.Color(0xc8be9e);
const _sprayColor = new THREE.Color(0xdaf8ff);
const _v = {x: 0, y: 0, z: 0};

const around = new THREE.Sphere(new THREE.Vector3(), 110);

function instances(geo, mat, count) {
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.matrixAutoUpdate = false;
  mesh.boundingSphere = around;
  mesh.receiveShadow = true;
  mesh.visible = false;
  mesh.userData.rail = true;
  mesh.userData.skipWaterReflection = true;
  for (let i = 0; i < count; i++) mesh.setMatrixAt(i, _none);
  scene.add(mesh);
  return mesh;
}

// --- GLIDER + PILOT MESHES ---
let parts = null;
let shadow = null;
let dressedColor = null;

function dressGlider(livery) {
  if (!parts || dressedColor === livery) return;
  dressedColor = livery;
  const outfit = skierOutfit(livery);
  const next = {
    wing: gliderWingModel(outfit),
    body: skierBody(outfit),
    head: skierHead(outfit),
  };
  for (const key of ['wing', 'body', 'head']) {
    parts[key].geometry.dispose();
    parts[key].geometry = next[key];
  }
  for (let i = 0; i < GLIDER_LIMB_COUNT; i++) {
    parts.limbs.setColorAt(i, _outfitColor.set(gliderLimbColor(i, outfit)));
  }
  if (parts.limbs.instanceColor) parts.limbs.instanceColor.needsUpdate = true;
}

if (enabled) {
  dressedColor = state.planeColor;
  const outfit = skierOutfit(dressedColor);
  parts = {
    wing: instances(gliderWingModel(outfit), boatMat, 1),
    body: instances(skierBody(outfit), boatMat, 1),
    head: instances(skierHead(outfit), boatMat, 1),
    limbs: instances(limbModel(), boatMat, GLIDER_LIMB_COUNT),
  };
  parts.wing.name = 'you-hang-gliding';
  for (let i = 0; i < GLIDER_LIMB_COUNT; i++) {
    parts.limbs.setColorAt(i, _outfitColor.set(gliderLimbColor(i, outfit)));
  }
  shadow = softShadow();
}
const gliderMeshes = parts ? [...Object.values(parts), shadow] : [];

// --- WORLD LAUNCH DECKS & WINDSOCKS ---
// Built lazily per mountain only when the player flies within DECK_DRAW_DIST
// (or starts hang gliding), so distant flights pay zero geometry or elevation cost.
let decksSeed = null;
let deckEntries = []; // [{giant, launch, group, deckMesh, sockMesh, circle}]

function clearDecks() {
  for (const d of deckEntries) {
    if (d.group) {
      scene.remove(d.group);
      d.deckMesh.geometry.dispose();
      d.sockMesh.geometry.dispose();
      scene.remove(d.circle);
      d.circle.geometry.dispose();
      d.lights.dispose();
    }
  }
  deckEntries = [];
}

function ensureDeckSlots() {
  if (!enabled) return;
  const seed = ChillFlightLogic.WORLD_SEED | 0;
  if (decksSeed === seed && deckEntries.length) return;
  decksSeed = seed;
  clearDecks();
  for (const giant of ChillFlightLogic.worldGiants()) {
    deckEntries.push({
      giant,
      launch: giantLaunch(giant),
      group: null,
      deckMesh: null,
      sockMesh: null,
      circle: null,
      circleSock: null,
      lights: null,
    });
  }
}

function furnishDeck(entry) {
  if (entry.group) return;
  const {giant} = entry;
  const deck = gliderDeckOrigin(giant, getElevation);
  const group = new THREE.Group();
  group.name = `glider-deck-${giant.ID}`;
  group.position.set(deck.x, deck.y, deck.z);
  group.rotation.y = deck.yaw;
  group.visible = false;

  const deckMesh = new THREE.Mesh(launchDeckModel(giant.STYLE), boatMat);
  deckMesh.receiveShadow = true;
  deckMesh.castShadow = true;
  deckMesh.userData.skipWaterReflection = true;
  group.add(deckMesh);

  const sockMesh = new THREE.Mesh(windsockConeModel(giant.STYLE), boatMat);
  sockMesh.position.set(WINDSOCK_LOCAL.x, WINDSOCK_LOCAL.y, WINDSOCK_LOCAL.z);
  sockMesh.userData.skipWaterReflection = true;
  group.add(sockMesh);

  scene.add(group);
  // And the circle on the valley floor below, to aim for
  const land = giantLanding(giant);
  const circle = new THREE.Mesh(landingCircleModel(giant.STYLE), boatMat);
  circle.name = `glider-landing-${giant.ID}`;
  circle.position.set(land.x, getElevation(land.x, land.z) + 0.35, land.z);
  circle.receiveShadow = true;
  circle.userData.skipWaterReflection = true;
  circle.visible = false;
  const circleSock = new THREE.Mesh(sockMesh.geometry, boatMat);
  circleSock.position.set(LANDING_SOCK.x, LANDING_SOCK.y, LANDING_SOCK.z);
  circleSock.userData.skipWaterReflection = true;
  circle.add(circleSock);
  scene.add(circle);

  entry.circle = circle;
  entry.lights = landingLights(circle.position, giant.STYLE);
  entry.circleSock = circleSock;
  entry.group = group;
  entry.deckMesh = deckMesh;
  entry.sockMesh = sockMesh;
}

// --- THERMAL SPIRAL RIBBONS ---
// One lightweight translucent material warmed at startup with a zero-size shell
// (`userData.rail`); full helix geometries build lazily on first glide.
const THERMAL_SHELL = new THREE.BufferGeometry();
THERMAL_SHELL.setAttribute(
  'position',
  new THREE.BufferAttribute(new Float32Array(9), 3)
);
THERMAL_SHELL.setAttribute(
  'color',
  new THREE.BufferAttribute(new Float32Array(9), 3)
);

const thermalMat = new THREE.MeshBasicMaterial({
  vertexColors: true,
  transparent: true,
  opacity: 0.22,
  depthWrite: false,
  side: THREE.DoubleSide,
  forceSinglePass: true,
});
const thermalGeos = {};
const thermalMeshes = [];

if (enabled) {
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(THERMAL_SHELL, thermalMat);
    m.name = `glider-thermal-${i}`;
    m.visible = false;
    m.frustumCulled = false;
    if (i === 0) m.userData.rail = true;
    m.userData.skipWaterReflection = true;
    scene.add(m);
    thermalMeshes.push(m);
  }
}

// --- HAWKS IN THE THERMALS ---
// They circle at about your height, so they show where the lift is. Only over
// ordinary land (Table Mountain): the alien lands have no birds. Their material
// is birds.js's, compiled on the loading screen.
const HAWK_SCALE = 2.6;
const hawks = [];
const hawkY = [];
const _hawk = {x: 0, y: 0, z: 0, yaw: 0, bank: 0, flap: 0};
if (enabled) {
  const {bodyGeo, wingRGeo, wingLGeo} = getBirdRig('hawk');
  for (const geo of [bodyGeo, wingRGeo, wingLGeo]) {
    const m = new THREE.InstancedMesh(geo, birdVertexColorMat, 6 * HAWKS);
    m.name = 'glider-hawks';
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.matrixAutoUpdate = false;
    m.frustumCulled = false;
    m.visible = false;
    m.userData.skipWaterReflection = true;
    scene.add(m);
    hawks.push(m);
  }
}

function drawHawks(delta) {
  const [body, wingR, wingL] = hawks.map((m) => m.instanceMatrix.array);
  let n = 0;
  thermals.forEach((th, i) => {
    hawkY[i] = hawkHeight(th, hawkY[i] ?? null, glider.y, delta);
    for (let j = 0; j < HAWKS; j++) {
      const {x, y, z, yaw, bank, flap} = hawkPose(th, j, hawkY[i], time, _hawk);
      writeBirdMatrices(
        body,
        wingR,
        wingL,
        n++,
        x,
        y,
        z,
        0.03,
        yaw,
        bank,
        flap,
        HAWK_SCALE
      );
    }
  });
  for (const m of hawks) {
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
  }
}

function showThermals(visible, style = 'crest') {
  if (visible && !thermalGeos[style]) {
    thermalGeos[style] = thermalRibbonGeometry(style);
  }
  hawkY.length = 0;
  for (const m of hawks) m.visible = visible && style === 'crest';
  const geo = thermalGeos[style] || THERMAL_SHELL;
  for (let i = 0; i < thermalMeshes.length; i++) {
    const m = thermalMeshes[i];
    const th = thermals[i];
    if (visible && th) {
      if (m.geometry !== geo) m.geometry = geo;
      m.position.set(th.x, th.baseY, th.z);
      m.scale.set(th.radius, Math.max(200, th.topY - th.baseY), th.radius);
      m.visible = true;
    } else {
      m.visible = false;
    }
  }
}

// --- UI OVERLAY & ONE-THUMB CONTROLS ---
const offer = offerButton('glider', () => goGliding());

const root = document.createElement('div');
root.id = 'gliding';
root.hidden = true;
root.innerHTML = `
  <button type="button" class="photo-close"></button>
  <button type="button" class="ski-restart">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  </button>
  <div class="photo-hint" aria-live="polite"></div>
  <div class="ski-thumb" hidden><i></i></div>
  <div class="golf-card" aria-live="polite" hidden><b></b><span></span></div>
  <div class="ski-end" hidden>
    <button type="button" class="ski-again"></button>
    <button type="button" class="ski-back"></button>
  </div>
`;
document.body.appendChild(root);
keepTouches(root);
root.addEventListener('contextmenu', (e) => e.preventDefault());
const closeBtn = root.querySelector('.photo-close');
const restartBtn = root.querySelector('.ski-restart');
const hint = root.querySelector('.photo-hint');
const pause = pauseButton(root);
const thumb = root.querySelector('.ski-thumb');
const knob = thumb.querySelector('i');
const card = root.querySelector('.golf-card');
const cardTop = card.querySelector('b');
const cardLine = card.querySelector('span');
const end = root.querySelector('.ski-end');
const againBtn = root.querySelector('.ski-again');
const backBtn = root.querySelector('.ski-back');

let hintTimer = 0;
function say(text, ms = 5400) {
  hint.textContent = text;
  hint.classList.add('show');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => hint.classList.remove('show'), ms);
}

function label() {
  againBtn.textContent = t('Glide again');
  backBtn.textContent = t('Back to flying');
  restartBtn.setAttribute('aria-label', t('Glide again'));
  restartBtn.title = t('Glide again');
  closeBtn.textContent = '✕';
  closeBtn.setAttribute('aria-label', t('Back to flying'));
  closeBtn.title = t('Back to flying');
  pause.name();
}

// How the glide went: where it came down, and how long it lasted
function showResult() {
  const {away, kind, airTime} = landingResult(glider);
  const s = Math.round(airTime);
  const time = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  cardTop.textContent = t('{time} in the air', {time});
  cardLine.hidden = kind === 'far';
  cardLine.textContent =
    kind === 'middle'
      ? t('Right in the middle!')
      : kind === 'circle'
        ? t('In the landing circle!')
        : t('{distance} from the landing circle', {
            distance: formatDistance(away - LANDING_CIRCLE.OUT),
          });
  hint.classList.remove('show');
  card.hidden = false;
}

let finger = null;
function showThumb() {
  thumb.hidden = !finger || over;
  if (thumb.hidden) return;
  const {x0, y0, x, y} = finger;
  thumb.style.transform = `translate(${x0}px, ${y0}px)`;
  knob.style.transform = `translate(${x - x0}px, ${y - y0}px)`;
}

root.addEventListener('pointerdown', (e) => {
  if (e.target !== root || finger) return;
  finger = {
    id: e.pointerId,
    x0: e.clientX,
    y0: e.clientY,
    x: e.clientX,
    y: e.clientY,
  };
  root.setPointerCapture?.(e.pointerId);
  showThumb();
});
root.addEventListener('pointermove', (e) => {
  if (e.pointerId !== finger?.id) return;
  const f = finger;
  if (over) {
    reveal.active = false;
    round.drag(e.clientX - f.x, e.clientY - f.y);
  }
  f.x = e.clientX;
  f.y = e.clientY;
  f.x0 = THREE.MathUtils.clamp(f.x0, f.x - THUMB.REACH, f.x + THUMB.REACH);
  f.y0 = THREE.MathUtils.clamp(f.y0, f.y - THUMB.PITCH, f.y + THUMB.PITCH);
  showThumb();
});
const letGo = (e) => {
  if (e.pointerId !== finger?.id) return;
  finger = null;
  showThumb();
};
root.addEventListener('pointerup', letGo);
root.addEventListener('pointercancel', letGo);

const held = new Set();
window.addEventListener(
  'keydown',
  (e) => {
    if (!on || state.isPaused || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Tab') return;
    const onButton = e.target?.closest?.('#gliding button');
    if (onButton && (e.key === 'Enter' || e.key === ' ')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.key === 'Escape') pauseRide();
    else if (e.code === 'KeyR') restartLaunch();
    else held.add(e.code);
  },
  {capture: true}
);
window.addEventListener(
  'keyup',
  (e) => {
    if (!on) return;
    held.delete(e.code);
    if (!state.isPaused) e.stopImmediatePropagation();
  },
  {capture: true}
);
window.addEventListener('blur', () => held.clear());

const key = (...codes) => codes.some((c) => held.has(c));

function readInput(delta) {
  if (over) {
    if (
      reveal.active &&
      key(
        'ArrowLeft',
        'ArrowRight',
        'ArrowUp',
        'ArrowDown',
        'KeyA',
        'KeyD',
        'KeyW',
        'KeyS'
      )
    ) {
      reveal.active = false;
    }
    if (reveal.active) {
      const ease = 1 - Math.exp(-delta * 1.45);
      round.yaw += (reveal.targetYaw - round.yaw) * ease;
      round.pitch += (0.14 - round.pitch) * ease;
      reveal.pull += (1 - reveal.pull) * ease;
      if (Math.abs(reveal.targetYaw - round.yaw) < 0.02) reveal.active = false;
    } else {
      round.update(delta, key);
    }
    steer = dive = flare = 0;
    return;
  }

  let side = 0;
  let up = 0;
  let down = 0;
  if (finger) {
    const x = finger.x0 - finger.x;
    side = Math.sign(x) * Math.max(0, Math.abs(x) - THUMB.DEAD);
    side /= THUMB.REACH - THUMB.DEAD;
    up = Math.max(0, finger.y0 - finger.y - 16) / (THUMB.PITCH - 16);
    down = Math.max(0, finger.y - finger.y0 - 16) / (THUMB.PITCH - 16);
  }
  if (key('ArrowLeft', 'KeyA')) side += 1;
  if (key('ArrowRight', 'KeyD')) side -= 1;
  if (key('ArrowUp', 'KeyW')) up = 1;
  if (key('ArrowDown', 'KeyS')) down = 1;

  // Up floats and down dives, like the planes, or the other way round
  if (state.invertYAxis) [up, down] = [down, up];

  const quick = finger ? 18 : 6.8;
  steer +=
    (THREE.MathUtils.clamp(side, -1, 1) - steer) *
    (1 - Math.exp(-delta * quick));
  dive += (Math.min(1, down) - dive) * (1 - Math.exp(-delta * 7));
  flare += (Math.min(1, up) - flare) * (1 - Math.exp(-delta * 7));
}

// --- ENTER / RESTART / EXIT ---
function nearestGiant() {
  const giants = ChillFlightLogic.worldGiants();
  if (!giants.length) return null;
  const {x, z} = planeGroup.position;
  let best = giants[0];
  let bestD = Infinity;
  for (const g of giants) {
    const l = giantLaunch(g);
    const d = Math.hypot(x - l.x, z - l.z);
    if (d < bestD) {
      bestD = d;
      best = g;
    }
  }
  return {giant: best, dist: bestD};
}

function toLaunchDeck() {
  thermals = gliderThermals(activeGiant, getElevation, WATER_LEVEL);
  glider = newGlider(activeGiant, getElevation, thermals);
  over = false;
  steer = dive = flare = 0;
  trailOwed = sparkleOwed = skimOwed = 0;
  finger = null;
  showThumb();
  held.clear();
  end.hidden = card.hidden = true;
  restartBtn.hidden = false;
  eye.ready = false;
  round.face(0, 0);
  reveal.active = false;
  reveal.pull = 0;
  noise.wind = 0.08;
  noise.thermal = 0;
  showThermals(true, activeGiant.STYLE);
}

const landReady = () => {
  if (!glider) return true;
  if (!isGroundDrawn(glider.x, glider.z)) return false;
  ensureDeckSlots();
  for (const d of deckEntries) {
    if (d.giant === activeGiant) furnishDeck(d);
  }
  eye.ready = false;
  return true;
};

function showGlider(visible) {
  for (const m of gliderMeshes) m.visible = visible;
  root.hidden = !visible;
  finger = null;
  held.clear();
  if (!visible) showThermals(false);
}

export function goGliding(which = nearestGiant()?.giant) {
  if (!enabled || !which || !canRide(false)) return;
  offer.show(false);
  uiImpactHaptic('LIGHT');
  behindCurtain(() => {
    if (!canRide(false)) return;
    ensureDeckSlots();
    activeGiant = which;
    on = true;
    getOn({kind: 'glide', camera: glideAlong, stepOff}, leftIt);
    toLaunchDeck();
    showGlider(true);
    state.gliderNoise = noise;
    label();
    say(
      state.invertYAxis
        ? t('Drag to steer, push up to dive, pull down to soar')
        : t('Drag to steer, push up to soar, pull down to dive')
    );
    log.info(`[Glider] Launching from ${which.NAME}`);
  }, landReady);
}

function restartLaunch() {
  if (!on) return;
  uiImpactHaptic('LIGHT');
  behindCurtain(() => {
    if (!on) return;
    toLaunchDeck();
    showGlider(true);
  }, landReady);
}

function leftIt() {
  on = false;
  showGlider(false);
  state.gliderNoise = null;
  log.info('[Glider] Wing packed');
}

function stepOff() {
  if (!on) return;
  behindCurtain(() => {
    if (!on) return;
    const {x, y, z, yaw} = glider;
    getOff();
    const dx = Math.sin(yaw);
    const dz = Math.cos(yaw);
    let safeY = Math.max(y, WATER_LEVEL + 140);
    for (let d = 0; d <= 1400; d += 100) {
      safeY = Math.max(
        safeY,
        Math.max(WATER_LEVEL, getElevation(x + dx * d, z + dz * d)) +
          140 -
          d * 0.08
      );
    }
    backToVehicle({x, y: safeY, z, yaw: Math.atan2(-dx, -dz)});
  });
}

closeBtn.addEventListener('click', stepOff);
restartBtn.addEventListener('click', restartLaunch);
backBtn.addEventListener('click', stepOff);
againBtn.addEventListener('click', restartLaunch);

// Exact drawn surface height at (x, z): matches the visible terrain mesh,
// raised highway / bridge decks, access roads, race tracks, breakwaters, and
// ramps so landing anywhere plants boots cleanly on top of the surface.
const _roadSample = {};
function surfaceHeight(x, z) {
  let y = drawnGroundHeight(x, z);
  if (sampleRoad(x, z, _roadSample)) y = Math.max(y, _roadSample.height);
  return Math.max(y, breakwaterTop(x, z), rampTop(x, z));
}

// --- RENDERING: GLIDER, PILOT, DECKS, THERMALS & PARTICLES ---
const pose = {
  airBlend: 0,
  landPrep: 0,
  runAmp: 0,
  restBlend: 0,
  onWater: false,
  pilotGroundDy: 0,
  restX: REST_PILOT_OFFSET.x,
  restZ: REST_PILOT_OFFSET.z,
  restYaw: -0.45,
  steer: 0,
  dive: 0,
  flare: 0,
  stride: 0,
  sway: 0,
};
const _pilotWorld = new THREE.Vector3();
const _swell = {height: 0, slopeX: 0, slopeZ: 0};

function drawGlider() {
  dressGlider(state.planeColor);
  const g = glider;
  around.center.set(g.x, g.y, g.z);

  const sinY = Math.sin(g.yaw);
  const cosY = Math.cos(g.yaw);
  const grounded = g.phase === 'flare' || g.phase === 'landed';

  // Gentle organic mountain-breeze motion while soaring (matching the living
  // air drift of Chill Flight's airplanes: livelier in thermals & rain, fading
  // cleanly to zero on the launch deck and ground).
  const airAmt = g.phase === 'glide' ? g.airBlend : 0;
  const airMult =
    airAmt *
    (1 +
      (precipitation?.rain || 0) * 1.15 +
      Math.max(g.thermal, g.ridge * 0.6) * 0.45);
  const breezeRoll =
    (Math.sin(time * 0.72) * 0.032 + Math.sin(time * 1.48 + 1.1) * 0.016) *
    airMult;
  const breezePitch =
    (Math.cos(time * 0.85 + 0.4) * 0.018 + Math.sin(time * 1.73) * 0.009) *
    airMult;
  const breezeBobY =
    (Math.sin(time * 0.68) * 0.36 + Math.sin(time * 1.37 + 0.7) * 0.16) *
    airMult;
  const breezeDriftX = Math.sin(time * 0.54 + 2.0) * 0.32 * airMult;

  if (grounded && g.onWater) {
    // Ride the real ocean / lake swell while skimming and floating on water
    const wTime = waterUniforms.uTime.value;
    const depth = Math.max(4, WATER_LEVEL - getElevation(g.x, g.z));
    waterSwell(g.x, g.z, wTime, depth, _swell);
    const gx = THREE.MathUtils.clamp(_swell.slopeX * 0.55, -0.22, 0.22);
    const gz = THREE.MathUtils.clamp(_swell.slopeZ * 0.55, -0.22, 0.22);
    _y.set(-gx, 1, -gz).normalize();
    _z.set(sinY, 0, cosY);
    _z.addScaledVector(_y, -_z.dot(_y)).normalize();
    _x.crossVectors(_y, _z).normalize();
    _base.makeBasis(_x, _y, _z).scale(_s.setScalar(BIG));
    _base.setPosition(g.x, WATER_LEVEL + _swell.height, g.z);
  } else if (grounded) {
    // Align parked wing & boots cleanly to the drawn ground / road slope so
    // nothing floats or sinks on hillsides, viaducts, or highway shoulders
    let gx;
    let gz;
    if (
      sampleRoad(g.x, g.z, _roadSample) &&
      _roadSample.height >= drawnGroundHeight(g.x, g.z) - 0.1
    ) {
      gx = THREE.MathUtils.clamp(_roadSample.slopeX, -0.42, 0.42);
      gz = THREE.MathUtils.clamp(_roadSample.slopeZ, -0.42, 0.42);
    } else {
      const span = 7;
      gx = THREE.MathUtils.clamp(
        (surfaceHeight(g.x + span, g.z) - surfaceHeight(g.x - span, g.z)) /
          (2 * span),
        -0.42,
        0.42
      );
      gz = THREE.MathUtils.clamp(
        (surfaceHeight(g.x, g.z + span) - surfaceHeight(g.x, g.z - span)) /
          (2 * span),
        -0.42,
        0.42
      );
    }
    _y.set(-gx, 1, -gz).normalize();
    _z.set(sinY, 0, cosY);
    _z.addScaledVector(_y, -_z.dot(_y)).normalize();
    _x.crossVectors(_y, _z).normalize();
    _base.makeBasis(_x, _y, _z).scale(_s.setScalar(BIG));
    _base.setPosition(g.x, g.y, g.z);
  } else {
    const pitch = g.pitch + breezePitch;
    const bank = g.bank + breezeRoll;
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    // Forward (+Z), pilot-left (+X), and up (+Y) basis pitched and banked
    _z.set(sinY * cosP, sinP, cosY * cosP).normalize();
    _x0.set(cosY, 0, -sinY);
    _y0.crossVectors(_z, _x0).normalize();
    const cb = Math.cos(bank);
    const sb = Math.sin(bank);
    // Positive bank (left turn) dips +X (left wingtip) down toward -Y
    _x.copy(_x0).multiplyScalar(cb).addScaledVector(_y0, -sb);
    _y.copy(_y0).multiplyScalar(cb).addScaledVector(_x0, sb);

    _base.makeBasis(_x, _y, _z).scale(_s.setScalar(BIG));
    _base.setPosition(
      g.x + _x0.x * breezeDriftX,
      g.y + breezeBobY,
      g.z + _x0.z * breezeDriftX
    );
  }

  // Ground (or float) the stepped-out resting pilot precisely onto the visible
  // surface at their standing/floating spot
  let pilotGroundDy = 0;
  if (g.restBlend > 0.001) {
    _pilotWorld.set(restSpot.x, 0, restSpot.z).applyMatrix4(_base);
    let targetSurface;
    if (g.onWater) {
      const pDepth = Math.max(
        4,
        WATER_LEVEL - getElevation(_pilotWorld.x, _pilotWorld.z)
      );
      waterSwell(
        _pilotWorld.x,
        _pilotWorld.z,
        waterUniforms.uTime.value,
        pDepth,
        _swell
      );
      targetSurface = WATER_LEVEL + _swell.height;
    } else {
      targetSurface = surfaceHeight(_pilotWorld.x, _pilotWorld.z);
    }
    pilotGroundDy = THREE.MathUtils.clamp(
      (targetSurface - _pilotWorld.y) / BIG,
      -2.2,
      2.2
    );
  }

  pose.airBlend = g.airBlend;
  pose.landPrep = g.landPrep;
  pose.runAmp = g.runAmp;
  pose.restBlend = g.restBlend;
  pose.onWater = g.onWater;
  pose.pilotGroundDy = pilotGroundDy;
  pose.restX = restSpot.x;
  pose.restZ = restSpot.z;
  pose.restYaw = restSpot.yaw;
  pose.steer = g.steer;
  pose.dive = g.dive;
  pose.flare = g.flare;
  pose.stride = g.runStride;
  pose.sway = Math.sin(time * 1.45);
  poseGliderPilot(parts, _base, pose);
  for (const m of Object.values(parts)) m.instanceMatrix.needsUpdate = true;

  // Soft shadow on dry ground below when within visible range
  const {sunX, sunY, sunZ} = state;
  const flat = Math.hypot(sunX, sunZ) || 1;
  const away = Math.min(2.4, flat / Math.max(0.08, sunY));
  const groundHere = surfaceHeight(g.x, g.z);
  const high = Math.max(0, g.y - groundHere);
  const fade = THREE.MathUtils.clamp(1 - high / 260, 0, 1);
  if (!g.onWater && groundHere > WATER_LEVEL + 1 && fade > 0.02) {
    shadow.visible = true;
    laySoftShadow(
      shadow,
      g.x - (sunX / flat) * high * away,
      g.z - (sunZ / flat) * high * away,
      sinY,
      cosY,
      11 * (1 + high * 0.004),
      19 * (1 + high * 0.004),
      0.55 * fade * (0.35 + 0.65 * (state.sunLightFactor ?? 1))
    );
  } else {
    shadow.visible = false;
  }
}

const spread = (by) => (Math.random() - 0.5) * by;

function emitParticles(delta) {
  const g = glider;

  // Delicate white air ribbons streaming off both swept wingtips on dives or
  // banked turns
  const tipRate =
    g.phase === 'glide'
      ? Math.max(
          THREE.MathUtils.smoothstep(g.speed, 102, 150) * 28,
          THREE.MathUtils.smoothstep(Math.abs(g.bank), 0.28, 0.6) * 22
        )
      : 0;
  trailOwed = Math.min(8, trailOwed + delta * tipRate);
  if (trailOwed >= 1) {
    _tipL.set(10.2, WING_TIP_Y, -3.3).applyMatrix4(_base);
    _tipR.set(-10.2, WING_TIP_Y, -3.3).applyMatrix4(_base);
    while (trailOwed >= 1) {
      trailOwed -= 1;
      _v.x = g.vx * 0.08 + spread(1.5);
      _v.y = g.vy * 0.08 + spread(1.2);
      _v.z = g.vz * 0.08 + spread(1.5);
      snowPuff(_tipL.x, _tipL.y, _tipL.z, _v, 1.35, 0.65);
      snowPuff(_tipR.x, _tipR.y, _tipR.z, _v, 1.35, 0.65);
    }
  }

  // Luminous rising breeze motes when inside a thermal or ridge updraft
  const liftAmt = Math.max(g.thermal, g.ridge * 0.65);
  sparkleOwed = Math.min(10, sparkleOwed + delta * liftAmt * 26);
  if (sparkleOwed >= 1) {
    const style = activeGiant?.STYLE;
    _sparkColor.setHex(
      style === 'basalt' ? 0x80ffdc : style === 'prism' ? 0xffb8dc : 0xfff0b8
    );
    while (sparkleOwed >= 1) {
      sparkleOwed -= 1;
      throwUp(
        g.x + spread(34),
        g.y - 6 + spread(12),
        g.z + spread(34),
        _sparkColor,
        1,
        1.6,
        18 + liftAmt * 18,
        0,
        0,
        true
      );
    }
  }

  // Sparkling marine spray mist when skimming over Stepped Rock's cyan sea
  skimOwed = Math.min(8, skimOwed + delta * g.waterSkim * 24);
  while (skimOwed >= 1) {
    skimOwed -= 1;
    throwUp(
      g.x + spread(14),
      WATER_LEVEL + 0.8,
      g.z + spread(14),
      _sprayColor,
      2,
      1.9,
      12,
      -g.vx * 0.02,
      -g.vz * 0.02,
      true
    );
  }

  // Soft dust puffs on dry touchdown, or sparkling spray burst on water splashdown
  if (g.justTouchdown) {
    if (g.onWater) {
      throwUp(
        g.x,
        WATER_LEVEL + 0.6,
        g.z,
        _sprayColor,
        22,
        2.5,
        16,
        0,
        0,
        true
      );
    } else {
      throwUp(g.x, g.y + 0.6, g.z, _dustColor, 12, 2.2, 10, 0, 0, true);
    }
  }
}

function animateDecksAndThermals(delta) {
  const focus = on ? glider : planeGroup.position;
  const dark = 1 - THREE.MathUtils.smoothstep(state.dayFactor, 0.3, 0.8);
  for (const d of deckEntries) {
    const dist = Math.hypot(focus.x - d.launch.x, focus.z - d.launch.z);
    const vis = dist < DECK_DRAW_DIST;
    if (vis && !d.group) furnishDeck(d);
    if (d.group) {
      d.group.visible = d.circle.visible = vis;
      d.lights.update(vis ? dark : 0);
      if (vis) {
        const breeze = time * 2.5 + d.launch.x * 0.001;
        d.sockMesh.rotation.y = Math.sin(breeze) * 0.16;
        d.sockMesh.rotation.x = -0.14 + Math.sin(breeze * 1.9) * 0.09;
        d.circleSock.rotation.copy(d.sockMesh.rotation);
      }
    }
  }
  if (on) {
    if (hawks[0].visible) drawHawks(delta);
    for (let i = 0; i < thermals.length; i++) {
      const m = thermalMeshes[i];
      const th = thermals[i];
      if (!m || !th || !m.visible) continue;
      m.rotation.y += th.spin * delta * 0.55;
      m.position.y = th.baseY + Math.sin(time * 0.9 + th.phase) * 28;
    }
  }
}

// --- CINEMATIC CHASE & LOOK-BACK CAMERA ---
const tall = () => window.innerHeight > window.innerWidth;
const turnTo = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function lookAfter(delta) {
  const g = glider;
  if (!eye.ready) {
    eye.yaw = g.yaw;
    eye.x = g.x;
    eye.y = g.y + 4;
    eye.z = g.z;
    eye.roll = 0;
    eye.pitch = 0;
    eye.ready = true;
  }

  eye.yaw += turnTo(g.yaw - eye.yaw) * (1 - Math.exp(-delta * 4.2));
  eye.x += (g.x - eye.x) * (1 - Math.exp(-delta * 10));
  eye.y += (g.y - eye.y) * (1 - Math.exp(-delta * 8));
  eye.z += (g.z - eye.z) * (1 - Math.exp(-delta * 10));
  const wantRoll = over ? 0 : g.bank * 0.22;
  eye.roll += (wantRoll - eye.roll) * (1 - Math.exp(-delta * 4.5));

  const viewYaw = eye.yaw + round.yaw;
  const sin = Math.sin(viewYaw);
  const cos = Math.cos(viewYaw);

  let back;
  let up;
  let ahead;
  let rise;
  if (over) {
    // Cinematic look-back reveal framing the parked delta wing and standing
    // pilot comfortably above bottom buttons while gazing up at the peak
    back = 25 + reveal.pull * 7;
    up = 7.5 + reveal.pull * 2.5;
    ahead = 65;
    rise = (g.onWater ? 5.2 : 7.0) + reveal.pull * (g.onWater ? 4.3 : 5.0);
    const c = Math.cos(round.pitch);
    const d = Math.sin(round.pitch);
    [back, up] = [back * c + up * d, up * c - back * d];
    [ahead, rise] = [ahead * c - rise * d, rise * c + ahead * d];
  } else if (g.phase === 'run') {
    back = 25;
    up = 15.0;
    ahead = 62;
    rise = -4.5;
  } else {
    // Elevated sweeping follow camera showcasing the full sunlit delta wing top
    // surface against the dramatic canyon and valley floor below
    back = 31 + g.dive * 3.5 + g.thermal * 2.5;
    up = 24.5 - g.dive * 2.2 + g.flare * 1.4;
    ahead = 64;
    rise = -13 - g.dive * 5 + g.thermal * 4;
  }

  const cx = eye.x - sin * back;
  const cz = eye.z - cos * back;
  const floorY = Math.max(WATER_LEVEL + 3.5, surfaceHeight(cx, cz) + 4.5);
  const cy = Math.max(eye.y + up, floorY);

  camera.position.set(cx, cy, cz);
  _look.set(eye.x + sin * ahead, eye.y + rise, eye.z + cos * ahead);
  camera.up.set(0, 1, 0);
  camera.lookAt(_look);
  camera.quaternion.multiply(_q.setFromEuler(_e.set(0, 0, eye.roll)));

  const fast = THREE.MathUtils.smoothstep(g.speed, 85, 152);
  setFov(
    (tall() ? FOV.TALL : FOV.WIDE) + FOV.FAST * fast + FOV.THERMAL * g.thermal
  );
}

// --- FLYING INTO THINGS ---
// The wing's nose, along to its tips, and the pilot
const BODY = [
  [0, 6.6, 5.3],
  [5, 6.3, 1],
  [-5, 6.3, 1],
  [10.2, WING_TIP_Y, -3.3],
  [-10.2, WING_TIP_Y, -3.3],
  [0, 2, 0],
].map((p) => new THREE.Vector3(...p));
const _body = BODY.map(() => new THREE.Vector3());
const _mid = new THREE.Vector3();
const _wasMid = new THREE.Vector3();
const _wing = {right: new THREE.Vector3(), halfSpan: 10.2 * BIG, drop: 0};
let wasGlider = null;

function hitThings() {
  const g = glider;
  _mid.set(g.x, g.y + 5 * BIG, g.z);
  if (wasGlider === g && g.phase !== 'landed') {
    BODY.forEach((p, i) => _body[i].copy(p).applyMatrix4(_base));
    _wing.right.setFromMatrixColumn(_base, 0).normalize();
    _wing.drop = _wing.halfSpan * Math.abs(_wing.right.y);
    for (const hit of sweepGlider(_wasMid, _mid, _body, _wing, g.speed)) {
      bumpGlider(g, hit);
    }
  }
  _wasMid.copy(_mid);
  wasGlider = g;
}

// --- PER-FRAME FLIGHT LOOP ---
const input = {steer: 0, dive: 0, flare: 0};

function glideAlong(delta) {
  const dt = Math.min(delta, 0.1);
  if (!state.isPaused && !isFading() && !hold) {
    time += dt;
    readInput(dt);
    if (fixed) {
      steer = fixed.steer ?? 0;
      dive = fixed.dive ?? 0;
      flare = fixed.flare ?? 0;
    }
    input.steer = steer;
    input.dive = dive;
    input.flare = flare;
    stepGlider(
      glider,
      dt,
      input,
      activeGiant,
      surfaceHeight,
      thermals,
      WATER_LEVEL
    );

    if (glider.justLaunched) {
      playGlideLaunch();
      uiImpactHaptic('LIGHT');
    }
    if (glider.justEnteredThermal) {
      playThermalLift();
      uiImpactHaptic('LIGHT');
    }
    if (glider.justTouchdown) {
      if (glider.onWater) playSplash(0.85);
      else playGlideTouchdown();
      uiImpactHaptic('LIGHT');
    }

    noise.wind =
      glider.phase === 'landed'
        ? 0
        : THREE.MathUtils.smoothstep(glider.speed, 40, 152);
    noise.thermal = glider.thermal;

    emitParticles(dt);

    if (!over && glider.done) {
      over = true;
      // Pan gently around to gaze back up at the mountain launch summit, and
      // step the pilot into the open camera-side pocket beside the parked wing
      const toPeakYaw = Math.atan2(
        activeGiant.X - glider.x,
        activeGiant.Z - glider.z
      );
      reveal.targetYaw = turnTo(toPeakYaw - eye.yaw);
      reveal.active = true;
      chooseRestSpot(turnTo(toPeakYaw - glider.yaw), restSpot);
      finger = null;
      showThumb();
      end.hidden = false;
      showResult();
      restartBtn.hidden = true;
    }
  }

  animateDecksAndThermals(dt);
  drawGlider();
  hitThings();
  lookAfter(dt);
  bringVehicle(glider.x, glider.y, glider.z, glider.yaw + Math.PI);
}

/** Called once per frame from game-loop.js while flying. */
export function updateGliding(delta = 0.016) {
  if (!enabled) return;
  ensureDeckSlots();
  if (!on) {
    time += Math.min(delta, 0.1);
    animateDecksAndThermals(Math.min(delta, 0.1));
  }
  if (on) return;

  const can = canRide(false);
  const giants = ChillFlightLogic.worldGiants();
  if (startGiantIndex !== null && can && !asked && giants.length) {
    asked = true;
    goGliding(giants[startGiantIndex] || giants[0]);
  }
  const near = nearestGiant();
  if (!near) {
    offer.show(false);
    return;
  }
  offer.show(
    can && !isFading() && near.dist < (offer.near ? FORGET : OFFER),
    t('Hang glide'),
    near.dist
  );
}

/** Activities screen integration (activities.js). */
export const gliderOpen = () =>
  enabled && ChillFlightLogic.worldGiants().length > 0;
export const gliderPlaces = () =>
  ChillFlightLogic.worldGiants().map((g) => ({
    name: t(g.NAME),
    go: () => goGliding(g),
  }));

/** Inspection & deterministic script helpers for tests and screenshots. */
export const isGliding = () => on;
export const __glider = () => glider;
export const __look = (yaw, pitch) => {
  reveal.active = false;
  round.face(yaw, pitch);
};

/** Advances the hang glider deterministically for `seconds` (for screenshots/tests). */
export async function __glideFor(seconds, inputAt = null, still = true) {
  hold = false;
  finger = null;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const steps = Math.max(1, Math.round(seconds * 60));
  for (let i = 0; i < steps && !glider.done; i++) {
    const sec = i / 60;
    const u = typeof inputAt === 'function' ? inputAt(sec, glider) : inputAt;
    fixed =
      typeof u === 'object' && u !== null
        ? {steer: u.steer ?? 0, dive: u.dive ?? 0, flare: u.flare ?? 0}
        : {steer: u ?? 0, dive: 0, flare: 0};
    glideAlong(1 / 60);
    if (i % 40 === 0 || i === steps - 1) await wait(20);
  }
  hold = still;
  if (!still) fixed = null;
  await wait(220);
  const {x, y, z, speed, bank, pitch, agl, phase, thermal, done} = glider;
  return {x, y, z, speed, bank, pitch, agl, phase, thermal, done};
}
