// --- SKIING ---
// Fly near the great peak and a button offers skis: you start by the lodge
// at the top of the cable car (cable-car.js) and carve down the run to the
// valley. One thumb does it all: left and right point the skis across the
// hill, pushing up tucks you in to go faster (ski-logic.js has the maths).
// At the bottom, drag to look around, go again, riding the cable car back up (lift-ride.js), or
// get back to your plane.
// ?ski=1 (or 2 or 3, for another mountain) starts at the top, ?ski=lift in the cable car.
import * as THREE from 'three';
import {state} from './state.js';
import {scene} from './scene.js';
import {camera} from './sky.js';
import {planeGroup} from './airplane.js';
import {getElevation} from './terrain-geometry.js';
import {isGroundDrawn} from './terrain-chunks.js';
import {forEachPropNear} from './breakables.js';
import {
  laySkiTrack,
  laySoftShadow,
  newSkiRun,
  showSkiTracks,
  skiRibbons,
  softShadow,
  updateSkiTracks,
} from './tire-tracks.js';
import {snowPuff} from './particles.js';
import {precipitation} from './weather-manager.js';
import {boatMat} from './boat-models.js';
import {cableCars} from './cable-car.js';
import {SKI, courseOf, newSkier, stepSkier, tumble} from './ski-logic.js';
import {
  LIMB_COUNT,
  limbColor,
  limbModel,
  poseSkier,
  skiModel,
  skierBody,
  skierHead,
  skierOutfit,
} from './ski-models.js';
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
  setFov,
  pauseButton,
  pauseRide,
} from './ride.js';
import {
  boardLift,
  isOnLift,
  leaveLift,
  liftAlong,
  liftHandlers,
  liftPlace,
} from './lift-ride.js';
import {lookAbout} from './seat-view.js';
import {t} from './i18n.js';
import {roundCoords} from './round-logic.js';
import {log} from './logger.js';
import {uiImpactHaptic} from './haptics.js';
import {playSkiPop, playSnowBrush, playSnowThump} from './sfx-events.js';

// The offer shows this near the run (units), and goes this far
const OFFER = 1100;
const FORGET = 1400;
const BIG = 1.35; // as the others on the run are drawn
// The thumb's reach either way (pixels), a dead spot in the middle, and how
// far up (tuck) or down (brake) is full
const THUMB = {REACH: 78, DEAD: 5, TUCK: 80, BRAKE: 76};
// The camera: behind, above, and how far ahead it looks; how far round it
// swings after the skis
const VIEW = {BACK: 28, UP: 13.5, AHEAD: 34, FOLLOW: 0.36};
// Round them once the run is over: how far down and up you can look, and what
// the camera keeps clear of, and never comes nearer than (units)
const ROUND = {PITCH: [-0.9, 0.8], CLEAR: 3, NEAREST: 9, SLOPE: 0.25};
const FOV = {WIDE: 58, TALL: 72, FAST: 9};

// The mountain you're on (one of cableCars), its run (ski-logic.js), and the
// snow there
let car = null;
let course = null;
let ground = null;
function goTo(which) {
  car = which;
  course = car.course ??= courseOf(car.line);
  ground = car.snow.ground;
}

// Off the run the snow lies deep, from this far to one side of its middle
const DEEP = [44, 62];
const WILD = [-60, 34]; // (on a wild mountain, nearly everywhere)

let on = false;
let skier = null;
let over = false; // The end's buttons are showing
let time = 0;
let stillFor = 0;
let steer = 0; // As the thumb has it, eased
let tuck = 0;
let brake = 0;
const eye = {
  yaw: 0,
  y: 0,
  slope: 0,
  roll: 0,
  near: 1,
  tip: 0,
  airLift: 0,
  ready: false,
};
const round = lookAbout(ROUND.PITCH); // (from behind them)
const reveal = {active: false, dir: 1, pull: 0}; // uphill track reveal on finish
const noise = {edge: 0, wind: 0, deep: 0, air: 0};
let deep = 0; // 0 on the run, 1 in the powder

// --- WHAT'S DRAWN ---
let parts = null;
let shadow = null;
let ribbons = null;
const _m = new THREE.Matrix4();
const _base = new THREE.Matrix4();
const _spin = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _look = new THREE.Vector3();
const _e = new THREE.Euler();
const _none = new THREE.Matrix4().makeScale(0, 0, 0);

// Where it all is, for whether it's in view
const around = new THREE.Sphere(new THREE.Vector3(), 70);
// (userData.rail: drawn once while loading, with the train: train.js)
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

let dressedColor = null;
const _outfitColor = new THREE.Color();
function dressSkier(livery) {
  if (!parts || dressedColor === livery) return;
  dressedColor = livery;
  const outfit = skierOutfit(livery);
  const next = {
    body: skierBody(outfit),
    head: skierHead(outfit),
    skis: skiModel(outfit),
  };
  for (const key of ['body', 'head', 'skis']) {
    parts[key].geometry.dispose();
    parts[key].geometry = next[key];
  }
  for (let i = 0; i < LIMB_COUNT; i++) {
    parts.limbs.setColorAt(i, _outfitColor.set(limbColor(i, outfit)));
  }
  if (parts.limbs.instanceColor) parts.limbs.instanceColor.needsUpdate = true;
}

if (cableCars.length) {
  dressedColor = state.planeColor;
  const outfit = skierOutfit(dressedColor);
  parts = {
    body: instances(skierBody(outfit), boatMat, 1),
    head: instances(skierHead(outfit), boatMat, 1),
    skis: instances(skiModel(outfit), boatMat, 2),
    limbs: instances(limbModel(), boatMat, LIMB_COUNT),
  };
  parts.body.name = 'you-skiing';
  for (let i = 0; i < LIMB_COUNT; i++) {
    parts.limbs.setColorAt(i, _outfitColor.set(limbColor(i, outfit)));
  }
  shadow = softShadow();
  ribbons = skiRibbons();
}
const meshes = parts ? [...Object.values(parts), shadow] : [];

// --- THE BUTTONS ---
const offer = offerButton(() => goSkiing());

const root = document.createElement('div');
root.id = 'skiing';
root.hidden = true;
root.innerHTML = `
  <button type="button" class="photo-close"></button>
  <button type="button" class="ski-restart">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  </button>
  <button type="button" class="ski-restart ski-retry" hidden>
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
      <circle cx="12" cy="12" r="2" />
    </svg>
  </button>
  <div class="photo-hint" aria-live="polite"></div>
  <div class="ski-thumb" hidden><i></i></div>
  <div class="ski-end" hidden>
    <button type="button" class="ski-again"></button>
    <button type="button" class="ski-lift"></button>
    <button type="button" class="ski-back"></button>
  </div>
`;
document.body.appendChild(root);
keepTouches(root);
root.addEventListener('contextmenu', (e) => e.preventDefault());
const closeBtn = root.querySelector('.photo-close');
const restartBtn = root.querySelector('.ski-restart');
const retryBtn = root.querySelector('.ski-retry');
const hint = root.querySelector('.photo-hint');
const pause = pauseButton(root);
const thumb = root.querySelector('.ski-thumb');
const knob = thumb.querySelector('i');
const end = root.querySelector('.ski-end');
const againBtn = root.querySelector('.ski-again');
const liftBtn = root.querySelector('.ski-lift');
const backBtn = root.querySelector('.ski-back');

let hintTimer = 0;
function say(text, ms = 5200) {
  hint.textContent = text;
  hint.classList.add('show');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => hint.classList.remove('show'), ms);
}

function label() {
  againBtn.textContent = t('Ski again');
  liftBtn.textContent = t('Ride the cable car');
  backBtn.textContent = t('Back to flying');
  restartBtn.setAttribute('aria-label', t('Ski again'));
  restartBtn.title = t('Ski again');
  retryBtn.setAttribute('aria-label', t('Back to your last stop'));
  retryBtn.title = t('Back to your last stop');
  closeBtn.textContent = '✕';
  closeBtn.setAttribute('aria-label', t('Back to flying'));
  closeBtn.title = t('Back to flying');
  pause.name();
}

// The thumb: from where it's put down. Past its reach the middle comes after
// it, so turning back is always felt at once. Once the run is over, a drag
// swings the view round you instead, as it turns it on the train.
let finger = null;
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
  f.y0 = THREE.MathUtils.clamp(f.y0, f.y - THUMB.BRAKE, f.y + THUMB.TUCK);
  showThumb();
});
const letGo = (e) => {
  if (e.pointerId !== finger?.id) return;
  finger = null;
  showThumb();
};
root.addEventListener('pointerup', letGo);
root.addEventListener('pointercancel', letGo);

function showThumb() {
  thumb.hidden = !finger || over;
  if (thumb.hidden) return;
  const {x0, y0, x, y} = finger;
  thumb.style.transform = `translate(${x0}px, ${y0}px)`;
  knob.style.transform = `translate(${x - x0}px, ${y - y0}px)`;
}

const held = new Set();
window.addEventListener(
  'keydown',
  (e) => {
    if (
      !on ||
      isOnLift() ||
      state.isPaused ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey
    )
      return;
    if (e.key === 'Tab') return;
    const onButton = e.target?.closest?.('#skiing button');
    if (onButton && (e.key === 'Enter' || e.key === ' ')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.key === 'Escape') pauseRide();
    else if (e.code === 'KeyR') restartTop();
    else if (e.code === 'KeyT') retry();
    else held.add(e.code);
  },
  {capture: true}
);
window.addEventListener(
  'keyup',
  (e) => {
    if (!on) return;
    held.delete(e.code);
    if (!isOnLift() && !state.isPaused) e.stopImmediatePropagation();
  },
  {capture: true}
);
window.addEventListener('blur', () => held.clear());

// (a script's hands: __runTo)
let fixed = null;
let hold = false;

const key = (...codes) => codes.some((c) => held.has(c));
function readThumb(delta) {
  let side = 0;
  let up = 0;
  let down = 0;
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
      const targetYaw = reveal.dir * 2.72;
      const targetPitch = 0.05;
      const ease = 1 - Math.exp(-delta * 1.55);
      round.yaw += (targetYaw - round.yaw) * ease;
      round.pitch += (targetPitch - round.pitch) * ease;
      reveal.pull += (1 - reveal.pull) * ease;
      if (Math.abs(targetYaw - round.yaw) < 0.015) reveal.active = false;
    } else {
      // (the finger and the keys are for looking about)
      round.update(delta, key);
    }
    steer = tuck = brake = 0;
    return;
  }
  if (finger) {
    const x = finger.x0 - finger.x;
    side = Math.sign(x) * Math.max(0, Math.abs(x) - THUMB.DEAD);
    side /= THUMB.REACH - THUMB.DEAD;
    up = Math.max(0, finger.y0 - finger.y - 18) / (THUMB.TUCK - 18);
    down = Math.max(0, finger.y - finger.y0 - 18) / (THUMB.BRAKE - 18);
  }
  if (key('ArrowLeft', 'KeyA')) side += 1;
  if (key('ArrowRight', 'KeyD')) side -= 1;
  if (key('ArrowUp', 'KeyW')) up = 1;
  if (key('ArrowDown', 'KeyS')) down = 1;
  // (a finger is smooth already; keys need more easing)
  const quick = finger ? 22 : 7.5;
  steer +=
    (THREE.MathUtils.clamp(side, -1, 1) - steer) *
    (1 - Math.exp(-delta * quick));
  tuck += (Math.min(1, up) - tuck) * (1 - Math.exp(-delta * 8));
  brake += (Math.min(1, down) - brake) * (1 - Math.exp(-delta * 12));
}

// --- ON AND OFF ---
const _near = {};
const nearRun = ({line}, x, z) => {
  const {x0, z0, x1, z1, dx, dz, length, round} = line;
  if (round) {
    const off = Math.abs(roundCoords(round, x, z, _near).off);
    if (off < Infinity) return off;
  }
  const s = (x - x0) * dx + (z - z0) * dz;
  if (s < 0) return Math.hypot(x - x0, z - z0);
  if (s > length) return Math.hypot(x - x1, z - z1);
  return Math.abs((z - z0) * dx - (x - x0) * dz);
};

// Where you last came to a stop on the way down, to try the next bit again
let stop = null; // {x, z}
let toldOfStop = false;
const APART = 60; // (from the top, and from one stop to the next)
function noticeStop() {
  const {x, z, speed, fallen, air} = skier;
  if (over || speed > 2 || stillFor < 0.4 || fallen > 0 || air) return;
  const from = stop ?? course.start();
  if (Math.hypot(x - from.x, z - from.z) < APART) return;
  stop = {x, z};
  retryBtn.hidden = false;
  if (toldOfStop) return;
  toldOfStop = true;
  say(t('A good place to stop. The new button brings you back here.'));
}

function toTheTop(at) {
  skier = newSkier(course, ground, at);
  if (!at) {
    stop = null;
    newSkiRun();
  }
  retryBtn.hidden = !stop;
  over = false;
  stillFor = steer = tuck = brake = 0;
  finger = null;
  showThumb();
  held.clear();
  end.hidden = true;
  restartBtn.hidden = false;
  eye.ready = false;
  eye.near = 1;
  eye.tip = 0;
  eye.airLift = 0;
  round.face(0, 0);
  reveal.active = false;
  reveal.pull = 0;
  deep = 0;
  noise.edge = noise.wind = noise.deep = noise.air = 0;
  for (const r of ribbons) r.valid = false;
}

// The curtain waits for the land up there, close up
const landReady = () => {
  if (!skier || isOnLift()) return true;
  const {x, z} = skier;
  if (!isGroundDrawn(x, z)) return false;
  skier.y = ground(x, z);
  eye.ready = false;
  car.snow.lay();
  car.lights.lay();
  car.landmarks?.lay?.();
  return true;
};

const nearest = () => {
  const {x, z} = planeGroup.position;
  let best = cableCars[0];
  for (const c of cableCars)
    if (nearRun(c, x, z) < nearRun(best, x, z)) best = c;
  return best;
};

function goSkiing(which = nearest()) {
  if (!which || !canRide(false)) return;
  offer.show(false);
  uiImpactHaptic('LIGHT');
  behindCurtain(() => {
    if (!canRide(false)) return;
    goTo(which);
    showSkiTracks(true);
    on = true;
    getOn({kind: 'ski', camera: skiAlong, stepOff}, leftIt);
    toTheTop();
    show(true);
    state.skiNoise = noise;
    label();
    if (start === 'lift' && !lifted) {
      lifted = true;
      ride();
    }
    say(t('Drag left and right to steer, push up to go faster'));
    log.info('[Ski] Off we go');
  }, landReady);
}

// Instant return to the summit to try another line down the mountain
function restartTop() {
  if (!on || isOnLift()) return;
  uiImpactHaptic('LIGHT');
  behindCurtain(() => {
    if (!on) return;
    toTheTop();
    show(true);
  }, landReady);
}

// Back to where you last stopped
function retry() {
  if (!on || isOnLift() || !stop) return;
  uiImpactHaptic('LIGHT');
  behindCurtain(() => {
    if (!on || !stop) return;
    toTheTop(stop);
    show(true);
  }, landReady);
}

function goAgain() {
  uiImpactHaptic('LIGHT');
  behindCurtain(() => {
    if (on) ride();
  });
}

function ride() {
  car.clearTheWay(null);
  show(false);
  noise.edge = 0;
  noise.wind = 0.12;
  noise.air = 0;
  boardLift(car);
}

// Off the cable car, and on to the snow
function getOffLift() {
  uiImpactHaptic('LIGHT');
  behindCurtain(() => {
    if (!on) return;
    leaveLift();
    toTheTop();
    show(true);
  }, landReady);
}
liftHandlers({leave: stepOff, swap: behindCurtain, top: getOffLift});

// The skier and the thumb, or neither while you sit in the cable car
function show(skiing) {
  for (const mesh of meshes) mesh.visible = skiing;
  root.hidden = !skiing;
  finger = null;
  held.clear();
}

function leftIt() {
  on = false;
  showSkiTracks(false);
  car.clearTheWay(null);
  leaveLift();
  show(false);
  state.skiNoise = null;
  log.info('[Ski] Skis off');
}

function stepOff() {
  if (!on) return;
  behindCurtain(() => {
    if (!on) return;
    const lift = isOnLift() && liftPlace();
    const {x, z} = lift || skier;
    const way = lift ? lift.yaw + Math.PI : skier.way;
    getOff();
    // Over where you stopped, going on down the valley, clear of the land
    const dx = Math.sin(way);
    const dz = Math.cos(way);
    let y = -Infinity;
    for (let d = 0; d <= 1500; d += 75) {
      y = Math.max(y, getElevation(x + dx * d, z + dz * d) - d * 0.12);
    }
    backToVehicle({x, y: y + 130, z, yaw: Math.atan2(-dx, -dz)});
  });
}

closeBtn.addEventListener('click', stepOff);
restartBtn.addEventListener('click', restartTop);
retryBtn.addEventListener('click', retry);
backBtn.addEventListener('click', stepOff);
againBtn.addEventListener('click', restartTop);
liftBtn.addEventListener('click', goAgain);

// --- EACH FRAME ---
const start = new URLSearchParams(window.location.search).get('ski');
let asked = false;
let lifted = false;

/** Shows or hides the offer; called once per frame while flying. */
export function updateSkiing() {
  if (!cableCars.length || on) return;
  const can = canRide(false);
  if (start && can && !asked) {
    asked = true;
    goSkiing(cableCars[start - 1]);
  }
  const {x, z} = planeGroup.position;
  const away = nearRun(nearest(), x, z);
  offer.show(
    can && !isFading() && away < (offer.near ? FORGET : OFFER),
    t('Ski'),
    away
  );
}

const spread = (by) => (Math.random() - 0.5) * by;
const _v = {x: 0, y: 0, z: 0};
function puff(x, y, z, vx, vy, vz, size, life) {
  _v.x = vx;
  _v.y = vy;
  _v.z = vz;
  snowPuff(x, y, z, _v, size, life);
}

// Into trees, the lift's towers and what else stands about: glance smoothly
// around them with a snow burst, only tumbling on hard dead-on impacts
function bumpInto(x, z, r, top = Infinity) {
  const s = skier;
  const dx = s.x - x;
  const dz = s.z - z;
  const far = Math.hypot(dx, dz);
  const reach = r + 1.2;
  if (far > reach || s.y > top) return;
  const ux = far > 0.01 ? dx / far : Math.cos(s.yaw);
  const uz = far > 0.01 ? dz / far : -Math.sin(s.yaw);
  s.x = x + ux * reach;
  s.z = z + uz * reach;
  const into = -(s.vx * ux + s.vz * uz);
  const tx = -uz;
  const tz = ux;
  const tang = s.vx * tx + s.vz * tz;
  const downSign = Math.sin(s.way) * tx + Math.cos(s.way) * tz >= 0 ? 1 : -1;
  const slideDir = Math.abs(tang) > 3 ? Math.sign(tang) : downSign;
  if (into > 28 && into / Math.max(1, s.speed) > 0.65) {
    s.vx += ux * into * 1.25 + tx * slideDir * 6;
    s.vz += uz * into * 1.25 + tz * slideDir * 6;
    tumble(s);
    return;
  }
  // Deflect around the obstacle along the downhill tangent so you never wedge
  const keepSpeed = Math.max(12, s.speed * 0.75);
  const outPush = Math.max(4, into * 0.45);
  s.vx = ux * outPush + tx * slideDir * keepSpeed;
  s.vz = uz * outPush + tz * slideDir * keepSpeed;
  if (into > 6) {
    playSnowBrush(Math.min(1, into / 22));
    uiImpactHaptic('LIGHT');
    for (let k = 0; k < 7; k++) {
      puff(
        s.x + spread(2.5),
        s.y + 1.5 + Math.random() * 2,
        s.z + spread(2.5),
        s.vx * 0.4 + spread(14),
        4 + Math.random() * 9,
        s.vz * 0.4 + spread(14),
        1.8 + Math.random() * 2.2,
        0.5 + Math.random() * 0.5
      );
    }
  }
}
function hitThings() {
  const {x, z} = skier;
  forEachPropNear(x, z, 12, (px, pz, r, base, top) =>
    // (the trunk and the boughs by it, not the tips)
    bumpInto(px, pz, Math.min(r * 0.55, 14), top)
  );
  const {line} = car;
  const s = (x - line.x0) * line.dx + (z - line.z0) * line.dz;
  for (const at of line.rope) {
    if (at.height && Math.abs(at.s - s) < 24) {
      bumpInto(line.x0 + line.dx * at.s, line.z0 + line.dz * at.s, 7.5);
    }
  }
  for (const lamp of car.lights.lamps) bumpInto(lamp.x, lamp.z, 0.6);
  bumpInto(line.x0, line.z0, 26);
  bumpInto(line.x1, line.z1, 34);
  if (car.signAt) bumpInto(car.signAt.x, car.signAt.z, 1);
  if (car.landmarks) {
    for (const h of car.landmarks.huts) bumpInto(h.x, h.z, 10.5);
    for (const c of car.landmarks.cairns) bumpInto(c.x, c.z, 2.2);
  }
}

let owed = 0;
function throwSnow(delta) {
  const s = skier;
  if (s.fell || s.landed > 11) {
    const hard = s.fell ? 1 : Math.min(1, s.landed / 42);
    const burst = Math.round(10 + hard * 20);
    for (let k = 0; k < burst; k++) {
      puff(
        s.x + spread(4.0),
        s.y + 0.5,
        s.z + spread(4.0),
        s.vx * 0.45 + spread(24),
        3.5 + Math.random() * (8 + deep * 3.5) * hard,
        s.vz * 0.45 + spread(24),
        1.4 + hard * (0.9 + Math.random() * 2.2),
        0.4 + Math.random() * (0.5 + deep * 0.3)
      );
    }
  }
  // A crisp lateral plume off the skis' outside edge, plus waist-high powder
  // wakes off-piste (clamped so spray never floats into the camera lens)
  const edge = s.air
    ? 0
    : s.fallen > 0.45
      ? 0.85
      : Math.min(
          1.25,
          0.08 + s.skid * 1.05 + deep * (0.48 + 0.35 * s.skid) + s.brake * 0.65
        );
  owed = Math.min(16, owed + delta * edge * Math.min(1, s.speed / 24) * 140);
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  const leanOut = -Math.sign(s.lean);
  while (owed > 1) {
    owed -= 1;
    const braking = s.brake > 0.35;
    const out = braking || !leanOut ? (Math.random() < 0.5 ? 1 : -1) : leanOut;
    const back = braking
      ? 0.2 + Math.random() * 1.8
      : 0.4 + Math.random() * 2.8;
    const side = out * (0.75 + Math.random() * 0.8) + spread(1.0);
    const fast = braking
      ? 7 + Math.random() * 9 * edge
      : 11 + Math.random() * 14 * edge;
    puff(
      s.x - sin * back + cos * side,
      s.y + 0.25,
      s.z - cos * back - sin * side,
      s.vx * 0.45 + cos * out * fast,
      3.2 + Math.random() * 8.5 * edge + deep * Math.random() * 3.5,
      s.vz * 0.45 - sin * out * fast,
      1.0 + edge * Math.random() * 2.0 + deep * Math.random() * 1.0,
      0.35 + Math.random() * (0.45 + deep * 0.35)
    );
  }
}

const pose = {
  lean: 0,
  crouch: 0,
  tuck: 0,
  spread: 0,
  steer: 0,
  sway: 0,
  air: 0,
  brake: 0,
};
let arms = 0;
function drawSkier(delta) {
  dressSkier(state.planeColor);
  const s = skier;
  around.center.set(s.x, s.y, s.z);
  // Standing square to the slope, along the skis
  _y.set(-s.gx, 1, -s.gz).normalize();
  if (s.air) _y.lerp(_x.set(0, 1, 0), 0.35).normalize();
  _z.set(Math.sin(s.yaw), 0, Math.cos(s.yaw));
  _z.addScaledVector(_y, -_z.dot(_y)).normalize();
  _x.crossVectors(_y, _z);
  _base.makeBasis(_x, _y, _z).scale(_s.setScalar(BIG));
  // (sinking in a little where it's deep)
  _base.setPosition(s.x, s.y + 0.05 - (s.air ? 0 : deep * 0.45), s.z);
  const down = s.fallen > 0 ? 1 - s.fallen / SKI.TUMBLE : 0;
  if (s.fallen > 0) {
    // Head over heels once, then sitting up out of the snow
    const over = Math.min(1, down / 0.6);
    const angle = Math.PI * 2 * over * (2 - over);
    _spin.makeRotationX(angle);
    _m.makeTranslation(0, 2.2 - Math.sin(over * Math.PI) * 0.6, 0);
    _base.multiply(_m).multiply(_spin);
    _base.multiply(_m.makeTranslation(0, -2.2, 0));
  }
  const loose = s.air > 0.12 || s.fallen > 0 ? 1 : 0;
  arms += (loose - arms) * Math.min(1, delta * 7);
  const airPose = THREE.MathUtils.clamp(s.air * 3.5, 0, 1);
  pose.lean = s.lean;
  pose.crouch = THREE.MathUtils.clamp(
    0.22 +
      s.tuck * 0.5 +
      s.bend * 0.7 +
      s.brake * 0.28 +
      Math.abs(s.lean) * 0.25 +
      airPose * 0.42 +
      (s.fallen > 0 ? Math.min(1, (1 - down) * 2) * 0.6 : 0),
    0,
    1
  );
  pose.tuck = s.tuck;
  pose.spread = arms;
  pose.steer = steer;
  pose.sway = Math.sin(time * 2.1);
  pose.air = airPose;
  pose.brake = s.brake;
  poseSkier(parts, _base, pose);
  for (const mesh of Object.values(parts)) {
    mesh.instanceMatrix.needsUpdate = true;
  }
  // Their shadow: away from the sun, further off the higher they are
  const {sunX, sunY, sunZ} = state;
  const flat = Math.hypot(sunX, sunZ) || 1;
  const away = Math.min(2.6, flat / Math.max(0.05, sunY));
  const high = Math.max(0, s.y - ground(s.x, s.z));
  const long = 2.1 + 2.3 * away;
  laySoftShadow(
    shadow,
    s.x - (sunX / flat) * (high * away + long - 2),
    s.z - (sunZ / flat) * (high * away + long - 2),
    sunX / flat,
    sunZ / flat,
    long,
    2,
    0.7 * (0.35 + 0.65 * (state.sunLightFactor ?? 1))
  );

  // Twin glacial ski tracks: kept distinct (never merging into a dark slab),
  // widening cleanly on hard brakes, and still there on the next run
  const mark =
    s.air || s.fallen > 0 ? 0 : 0.42 + 0.24 * Math.max(s.skid, deep * 0.75);
  const wide =
    0.22 +
    0.14 * deep +
    0.16 * Math.abs(s.lean) +
    0.62 * Math.max(s.scrape * s.skid, s.brake * 0.65);
  ribbons.forEach((r, k) => {
    const side =
      (k ? -1 : 1) * (0.62 + Math.abs(s.lean) * 0.25 + s.brake * 0.44) * BIG;
    laySkiTrack(
      r,
      s.x + _x.x * side - _z.x * 2,
      s.z + _x.z * side - _z.z * 2,
      -Math.cos(s.yaw),
      Math.sin(s.yaw),
      wide,
      mark
    );
  });
}

// How much of the way out from the skier to (x, y, z) is clear of stations,
// cable towers, overhanging lamp heads and trees so nothing blocks the lens.
function clearTo(x, y, z) {
  const s = skier;
  const far = Math.hypot(x - s.x, z - s.z);
  if (far < 0.01) return 1;
  const ux = (x - s.x) / far;
  const uz = (z - s.z) / far;
  let clear = far;
  const stopAt = (px, pz, r) => {
    const along = (px - s.x) * ux + (pz - s.z) * uz;
    const aside = Math.abs((px - s.x) * uz - (pz - s.z) * ux);
    if (along < 0 || aside >= r) return;
    const half = Math.sqrt(r * r - aside * aside);
    if (clear > along - half && clear < along + half) clear = along - half;
  };
  const {line} = car;
  stopAt(line.x0, line.z0, 26 + ROUND.CLEAR);
  stopAt(line.x1, line.z1, 34 + ROUND.CLEAR);
  const alongLine = (s.x - line.x0) * line.dx + (s.z - line.z0) * line.dz;
  for (const at of line.rope) {
    if (at.height && Math.abs(at.s - alongLine) < far + 20) {
      stopAt(
        line.x0 + line.dx * at.s,
        line.z0 + line.dz * at.s,
        8 + ROUND.CLEAR
      );
    }
  }
  for (const lamp of car.lights.lamps) {
    if (lamp.bulb && Math.abs(y - lamp.bulb.y) < 6) {
      stopAt(lamp.bulb.x, lamp.bulb.z, 4.2);
    }
  }
  if (car.landmarks) {
    for (const h of car.landmarks.huts) stopAt(h.x, h.z, 10.5 + ROUND.CLEAR);
  }
  forEachPropNear(s.x, s.z, far + 12, (px, pz, r, base, top) => {
    if (y < top + ROUND.CLEAR) stopAt(px, pz, r + ROUND.CLEAR);
  });
  return Math.max(ROUND.NEAREST, clear) / far;
}

const turnTo = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const tall = () => window.innerHeight > window.innerWidth;
function lookAfter(delta) {
  const s = skier;
  const follow = VIEW.FOLLOW + (0.64 - VIEW.FOLLOW) * deep;
  const to = s.way + turnTo(s.yaw - s.way) * follow;
  // Look ahead down the mountain so crests and drops tilt into view early
  const way = s.way + round.yaw;
  const wSin = Math.sin(way);
  const wCos = Math.cos(way);
  const localSlope = s.gx * wSin + s.gz * wCos;
  let rawSlope = localSlope;
  if (!over) {
    const h0 = ground(s.x, s.z);
    const h1 = ground(s.x + wSin * 26, s.z + wCos * 26);
    const h2 = ground(s.x + wSin * 68, s.z + wCos * 68);
    const aheadSlope = Math.min((h1 - h0) / 26, (h2 - h0) / 68);
    rawSlope = Math.min(localSlope, aheadSlope * 0.85 + localSlope * 0.15);
  }
  const slope = THREE.MathUtils.clamp(
    rawSlope,
    // (hardly tipping by itself as you swing round)
    over ? -ROUND.SLOPE : -1.45,
    over ? ROUND.SLOPE : 0.25
  );
  if (!eye.ready) {
    Object.assign(eye, {
      yaw: to,
      y: s.y,
      slope,
      roll: 0,
      airLift: 0,
      ready: true,
    });
  }
  eye.yaw += turnTo(to - eye.yaw) * (1 - Math.exp(-delta * 3.4));
  eye.slope += (slope - eye.slope) * (1 - Math.exp(-delta * 3.2));
  eye.airLift +=
    (Math.min(1, s.air * 1.6) - eye.airLift) *
    (1 - Math.exp(-delta * (s.air > 0 ? 5 : 2.8)));
  // (going down with them, so it doesn't trail; the bumps are eased out)
  eye.y += s.vy * delta;
  eye.y += (s.y - eye.y) * (1 - Math.exp(-delta * 7));
  eye.roll += (s.lean * 0.07 - eye.roll) * (1 - Math.exp(-delta * 4));
  const sin = Math.sin(eye.yaw + round.yaw);
  const cos = Math.cos(eye.yaw + round.yaw);
  let back;
  let up;
  let ahead;
  let rise;
  if (over) {
    back = VIEW.BACK + reveal.pull * 7;
    up = VIEW.UP + reveal.pull * 4 - eye.slope * back * 0.6;
    ahead = VIEW.AHEAD;
    rise = 8.5 + eye.slope * ahead * 0.6;
    // Up over the hill, where that's behind the camera
    const hill = ground(s.x - sin * back, s.z - cos * back) + 4.5 - eye.y;
    const climb = Math.atan2(hill, back) - Math.atan2(up, back);
    eye.tip += (Math.max(0, climb) - eye.tip) * (1 - Math.exp(-delta * 9));
    // Tipped about the skier, all of a piece, so they stay put on the screen
    const c = Math.cos(round.pitch - eye.tip);
    const d = Math.sin(round.pitch - eye.tip);
    [back, up] = [back * c + up * d, up * c - back * d];
    [ahead, rise] = [ahead * c - rise * d, rise * c + ahead * d];
  } else {
    // Constant-distance arc boom: swings smoothly over steep chutes and drops
    // while keeping the skier hero-sized on every slope
    const dist = 26 + deep * 2 + eye.airLift * 4;
    const pitch = THREE.MathUtils.clamp(
      0.42 - eye.slope * 0.56 + eye.airLift * 0.14,
      0.34,
      1.04
    );
    back = Math.cos(pitch) * dist;
    up = Math.sin(pitch) * dist;
    ahead = VIEW.AHEAD + deep * 4;
    rise = 5.5 + eye.slope * ahead * 0.62 - eye.airLift * 4.5;
  }
  const near = clearTo(s.x - sin * back, eye.y + up, s.z - cos * back);
  // (in at once past towers/lamps/trees, and out again gently)
  const quick = near < eye.near ? 12 : 2.5;
  eye.near += (near - eye.near) * (1 - Math.exp(-delta * quick));
  back *= eye.near;
  up *= eye.near;
  const x = s.x - sin * back;
  const z = s.z - cos * back;
  // Clear both the ground under the camera and any ridge crest halfway to the skier
  const midY = ground(s.x - sin * back * 0.5, s.z - cos * back * 0.5);
  const crestNeed = Math.min(eye.y + up + 16, 2 * (midY + 4.0) - eye.y);
  const y = Math.max(eye.y + up, ground(x, z) + 5.0, crestNeed);
  // (over a rise in the way, still looking as far up or down)
  if (over) rise += y - eye.y - up;
  camera.position.set(x, y, z);
  _look.set(s.x + sin * ahead, eye.y + rise, s.z + cos * ahead);
  camera.up.set(0, 1, 0);
  camera.lookAt(_look);
  camera.quaternion.multiply(_q.setFromEuler(_e.set(0, 0, eye.roll)));
  const fast = THREE.MathUtils.smoothstep(s.speed, 35, 95);
  setFov((tall() ? FOV.TALL : FOV.WIDE) + FOV.FAST * fast);
}

// The camera is ours (ride.js), and everything else moves with it
const input = {steer: 0, tuck: 0, brake: 0};
function skiAlong(delta) {
  if (isOnLift()) {
    liftAlong(delta);
    return;
  }
  if (!state.isPaused && !isFading() && !hold) {
    time += delta;
    readThumb(delta);
    if (fixed) {
      steer = fixed.steer ?? 0;
      tuck = fixed.tuck ?? 0;
      brake = fixed.brake ?? 0;
    }
    input.steer = steer;
    input.tuck = tuck;
    input.brake = brake;
    stepSkier(skier, Math.min(delta, 0.1), input, course, ground);
    hitThings();
    car.clearTheWay(skier);
    const off = Math.abs(skier.off);
    const {smoothstep} = THREE.MathUtils;
    const wantDeep = Math.max(
      1 - (skier.onTrail ?? 1),
      smoothstep(off, ...(car.line.wild ? WILD : DEEP))
    );
    deep += (wantDeep - deep) * Math.min(1, delta * 5);
    noise.deep = deep;
    throwSnow(delta);
    if (skier.fell) {
      playSnowThump(1);
      uiImpactHaptic('MEDIUM');
    } else if (skier.landed > 12) {
      playSnowThump(skier.landed / 50);
      if (skier.landed > 22) uiImpactHaptic('LIGHT');
    } else if (skier.tookOff > 10) {
      playSkiPop(Math.min(1, skier.tookOff / 30));
    }
    noise.edge =
      skier.air || skier.fallen > 0
        ? 0
        : 0.12 + 0.6 * skier.skid + 0.3 * deep + 0.22 * skier.brake;
    noise.edge *= Math.min(1, skier.speed / 25);
    noise.wind = THREE.MathUtils.smoothstep(skier.speed, 25, 110);
    noise.air = THREE.MathUtils.clamp(skier.air * 1.4, 0, 1);
    // Down, or come to rest somewhere else with hands off
    stillFor = skier.speed < 2 && !finger && !held.size ? stillFor + delta : 0;
    if (!over && ((skier.done && skier.speed < 6) || stillFor > 5)) {
      over = true;
      reveal.active = true;
      const scoreDir = (dir) => {
        const a = eye.yaw + dir * 2.72;
        const cx = skier.x - Math.sin(a) * 34;
        const cz = skier.z - Math.cos(a) * 34;
        return (
          Math.hypot(cx - car.line.x0, cz - car.line.z0) - ground(cx, cz) * 1.4
        );
      };
      reveal.dir = scoreDir(1) >= scoreDir(-1) ? 1 : -1;
      finger = null; // (a new touch looks about, not the one that steered)
      showThumb();
      end.hidden = false;
      restartBtn.hidden = true;
    }
  }
  noticeStop();
  drawSkier(delta);
  if (!state.isPaused) updateSkiTracks(delta, precipitation.snow);
  lookAfter(delta);
  bringVehicle(skier.x, skier.y, skier.z, skier.way + Math.PI);
}

/** Whether you're skiing, and the skier (for tests and scripts). */
export const isSkiing = () => on;
export const __skier = () => skier;
export const __look = (yaw, pitch) => {
  reveal.active = false;
  round.face(yaw, pitch);
};
export {goAgain, goSkiing};

/** Skis on, without waiting, until `down` units of the run are done or a
 *  minute has gone, steering by steerAt(seconds); then holds still, or goes
 *  on by itself if not `still` (for scripts' pictures). */
export async function __runTo(down, steerAt, tucked = 0, still = true) {
  hold = false;
  finger = null;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 3600 && course.length - skier.left < down; i++) {
    fixed = {steer: steerAt(i / 60), tuck: tucked, brake: 0};
    skiAlong(1 / 60);
    if (i % 40 === 0 || course.length - skier.left > down - 25) await wait(20);
  }
  hold = still;
  if (!still) fixed = null;
  await wait(150);
  const {x, y, z, speed, air, off, lean, skid} = skier;
  return {x, y, z, speed, air, off, lean, skid};
}

/** Skis on for `seconds` of simulated time (works on any run or off-piste). */
export async function __runFor(seconds, steerAt, tucked = 0, still = true) {
  hold = false;
  finger = null;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const steps = Math.max(1, Math.round(seconds * 60));
  for (let i = 0; i < steps && !skier.done; i++) {
    const t = i / 60;
    const u = typeof steerAt === 'function' ? steerAt(t, skier) : steerAt;
    fixed =
      typeof u === 'object' && u !== null
        ? {steer: u.steer ?? 0, tuck: u.tuck ?? tucked, brake: u.brake ?? 0}
        : {steer: u ?? 0, tuck: tucked, brake: 0};
    skiAlong(1 / 60);
    if (i % 40 === 0 || i === steps - 1) await wait(25);
  }
  hold = still;
  if (!still) fixed = null;
  await wait(250);
  const {x, y, z, speed, air, off, lean, skid, onTrail, fallen, done} = skier;
  return {x, y, z, speed, air, off, lean, skid, onTrail, fallen, done, deep};
}
