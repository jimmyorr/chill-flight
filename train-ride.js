// --- RIDING THE TRAIN ---
// Fly near the steam train (train.js) and a button offers a ride: you sit by
// a window in its dining car (ride-models.js), look about by dragging, and
// watch the coast go by. The other button swaps to the seat across the aisle
// (sea on one side, hills on the other). Stepping off, your plane is back in
// the air beside the train; a buggy is where you left it. Meanwhile the
// vehicle is out of sight, and the world loads round the camera, as in the
// debug free camera. ?ride=1 starts aboard.
import * as THREE from 'three';
import {state} from './state.js';
import {scene} from './scene.js';
import {camera} from './sky.js';
import {hooks} from './hooks.js';
import {WATER_LEVEL} from './constants.js';
import {activePlaneType, planeGroup, planeHandling} from './airplane.js';
import {getElevation} from './terrain-geometry.js';
import {updateChunks} from './terrain-chunks.js';
import {t} from './i18n.js';
import {log} from './logger.js';
import {uiImpactHaptic} from './haptics.js';
import {playRailClack} from './sfx-events.js';
import {rideCar, train, updateTrain} from './train.js';
import {RIDER, ROOM, carriageRoom} from './ride-models.js';

// The offer shows this near the train (units), and goes this far
const OFFER = 750;
const FORGET = 950;
// Radians a pixel dragged; how far up and down you can look
const DRAG_TURN = 0.0045;
const PITCH = [-0.75, 0.7];
// Looking out as you sit down: this far round from ahead to the window, wide
// screens a bit more ahead than tall ones
const LOOK = {WIDE: 0.8, TALL: 0.76, PITCH: -0.03};
// Upright phones see so little across that they get a wider view
const FOV = {WIDE: 62, TALL: 74};
// The fade as you board, swap and step off (ms)
const FADE = 450;
// Your vehicle waits out of sight this far above the train
const PARKED = 500;
// The rails' joints: a clack each this far (units)
const JOINT = 46;
// How bright the room is by day and by lamplight (times its colors)
const DAY = new THREE.Color(1, 0.98, 0.94);
const NIGHT = new THREE.Color(1, 0.78, 0.52);

let aboard = false;
let busy = false; // Fading
let side = 1; // Which side of the carriage, as its x
let way = 1; // The way your seat faces along it: as the train went when you sat
let yaw = 0; // From the carriage's front, + to its left
let pitch = 0;
let turned = 0; // Drag still to ease in: [yaw, pitch]
let tipped = 0;
let before = null; // What to put back
let time = 0;
let sinceClack = 0;
let room = null;
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _turn = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _lastChunks = new THREE.Vector3(Infinity, 0, 0);

if (train) {
  // (its light is painted on, ride-models.js; the tint goes with the hour)
  room = new THREE.Mesh(
    carriageRoom(),
    new THREE.MeshBasicMaterial({vertexColors: true, fog: false})
  );
  room.name = 'train-room';
  room.matrixAutoUpdate = false;
  room.frustumCulled = false;
  room.visible = false;
  // (the loading screen draws it once with the rest of the railway)
  room.userData.rail = true;
  room.userData.skipWaterReflection = true;
  scene.add(room);
}

// --- THE BUTTONS ---
const offer = document.createElement('button');
offer.type = 'button';
offer.id = 'ride-offer';
offer.hidden = true;
document.body.appendChild(offer);

const root = document.createElement('div');
root.id = 'train-ride';
root.hidden = true;
root.innerHTML = `
  <button type="button" class="photo-close"></button>
  <div class="photo-hint" aria-live="polite"></div>
  <button type="button" class="ride-swap" aria-hidden="false">
    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7"></path></svg>
  </button>
`;
document.body.appendChild(root);
const curtain = document.createElement('div');
curtain.id = 'ride-fade';
document.body.appendChild(curtain);
const closeBtn = root.querySelector('.photo-close');
const swapBtn = root.querySelector('.ride-swap');
const hint = root.querySelector('.photo-hint');

let hintTimer = 0;
function say(text, ms = 4200) {
  hint.textContent = text;
  hint.classList.add('show');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => hint.classList.remove('show'), ms);
}

// Fades out, does `fn` unseen, and back in
function behindCurtain(fn) {
  if (busy) return;
  busy = true;
  curtain.classList.add('shut');
  setTimeout(() => {
    try {
      fn();
    } finally {
      setTimeout(() => {
        curtain.classList.remove('shut');
        busy = false;
      }, 120);
    }
  }, FADE);
}

// Nothing here reaches the flight controls, as in photo mode
for (const type of [
  'touchstart',
  'touchmove',
  'touchend',
  'touchcancel',
  'mousedown',
  'mousemove',
  'mouseup',
  'click',
  'dblclick',
  'wheel',
]) {
  root.addEventListener(type, (e) => e.stopPropagation(), {passive: true});
  offer.addEventListener(type, (e) => e.stopPropagation(), {passive: true});
}
root.addEventListener('contextmenu', (e) => e.preventDefault());

// One finger or the mouse looks about: the view moves with it
let finger = null;
root.addEventListener('pointerdown', (e) => {
  if (e.target !== root || finger) return;
  finger = {id: e.pointerId, x: e.clientX, y: e.clientY};
  root.setPointerCapture?.(e.pointerId);
});
root.addEventListener('pointermove', (e) => {
  if (e.pointerId !== finger?.id) return;
  turned += (e.clientX - finger.x) * DRAG_TURN;
  tipped += (e.clientY - finger.y) * DRAG_TURN;
  finger.x = e.clientX;
  finger.y = e.clientY;
});
const letGo = (e) => {
  if (e.pointerId === finger?.id) finger = null;
};
root.addEventListener('pointerup', letGo);
root.addEventListener('pointercancel', letGo);

// The arrows look about too, and Esc steps off
const held = new Set();
window.addEventListener(
  'keydown',
  (e) => {
    if (!aboard || state.isPaused || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Tab') return;
    const onButton = e.target?.closest?.('#train-ride button');
    if (onButton && (e.key === 'Enter' || e.key === ' ')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.key === 'Escape') stepOff();
    else held.add(e.code);
  },
  {capture: true}
);
window.addEventListener(
  'keyup',
  (e) => {
    if (!aboard || state.isPaused) return;
    held.delete(e.code);
    e.stopImmediatePropagation();
  },
  {capture: true}
);
window.addEventListener('blur', () => held.clear());

// --- ON AND OFF ---
const tall = () => window.innerHeight > window.innerWidth;

// Looking out of the window of the seat you're in, the way the train goes
function lookOut() {
  way = train.facing * train.dir;
  const round = tall() ? LOOK.TALL : LOOK.WIDE;
  yaw = Math.atan2(side * Math.sin(round), way * Math.cos(round));
  pitch = LOOK.PITCH;
  turned = tipped = 0;
}

function board() {
  if (aboard || !canBoard()) return;
  offer.hidden = true;
  uiImpactHaptic('LIGHT');
  behindCurtain(() => {
    if (!canBoard()) return;
    aboard = true;
    before = {
      at: planeGroup.position.clone(),
      yaw: planeGroup.rotation.y,
      speed: state.flightSpeedMultiplier,
      fov: camera.fov,
    };
    state.riding = true;
    state.isFreeCamera = true;
    state.airplaneModel.visible = false;
    const car = rideCar();
    // The sea is to the east
    side = car.matrix.elements[0] > 0 ? 1 : -1;
    lookOut();
    room.visible = true;
    label();
    root.hidden = false;
    document.body.classList.add('train-ride');
    held.clear();
    _lastChunks.setX(Infinity);
    say(t('Drag to look around'));
    log.info('[Train] Aboard');
  });
}

// Back to the vehicle, wherever it's put next
function letOff() {
  if (!aboard) return;
  aboard = false;
  state.riding = false;
  state.isFreeCamera = false;
  if (state.airplaneModel) state.airplaneModel.visible = true;
  room.visible = false;
  root.hidden = true;
  finger = null;
  held.clear();
  document.body.classList.remove('train-ride');
  camera.fov = before.fov;
  camera.updateProjectionMatrix();
  log.info('[Train] Stepped off');
}
// (warping somewhere from the map leaves the train: minimap.js, movePlane)
hooks.leaveTrain = letOff;

function stepOff() {
  if (!aboard) return;
  behindCurtain(() => {
    if (!aboard) return;
    letOff();
    // (you may have swapped vehicles in the pause menu meanwhile)
    if (activePlaneType === 'buggy') {
      const {x, y, z} = before.at;
      hooks.movePlane(x, y, z, before.yaw, 0);
      hooks.parkBuggy?.();
    } else {
      // Beside the train on the sea's side, going its way, clear of the land
      // for a good while ahead
      const e = rideCar().matrix.elements;
      const going = train.facing * train.dir;
      const dx = e[8] * going;
      const dz = e[10] * going;
      const x = rideCar().x + 160;
      const z = rideCar().z;
      let y = rideCar().y;
      for (let d = 0; d <= 1500; d += 100) {
        y = Math.max(y, getElevation(x + dx * d, z + dz * d), WATER_LEVEL);
      }
      hooks.movePlane(
        x,
        y + 90,
        z,
        Math.atan2(-dx, -dz),
        Math.max(before.speed, planeHandling().levelKts / 100)
      );
    }
  });
}

function swapSeats() {
  uiImpactHaptic('LIGHT');
  behindCurtain(() => {
    side = -side;
    lookOut();
  });
}

const canBoard = () =>
  !!train &&
  !state.isPaused &&
  !state.isCrashed &&
  !state.photoMode &&
  !state.isFreeCamera &&
  !state.isVRPresenting &&
  !state.isIntroTransitionActive &&
  !hooks.inGameMode?.() &&
  !hooks.isZen?.();

function label() {
  offer.textContent = t('Ride the train');
  for (const [btn, text] of [
    [closeBtn, t('Step off the train')],
    [swapBtn, t('Swap seats')],
  ]) {
    btn.setAttribute('aria-label', text);
    btn.title = text;
  }
  closeBtn.textContent = '✕';
}
label();
offer.addEventListener('click', board);
closeBtn.addEventListener('click', stepOff);
swapBtn.addEventListener('click', swapSeats);

// --- EACH FRAME ---
const startAboard =
  new URLSearchParams(window.location.search).get('ride') === '1';
let asked = false;

/** Shows or hides the offer; called once per frame while flying. */
export function updateTrainRide() {
  if (!train || aboard) return;
  const can = canBoard();
  if (startAboard && can && !asked) {
    asked = true;
    board();
  }
  const car = rideCar();
  const {x, z} = planeGroup.position;
  const far = Math.hypot(car.x - x, car.z - z);
  const show = can && !busy && far < (offer.hidden ? OFFER : FORGET);
  if (offer.hidden === show) {
    if (show) label();
    offer.hidden = !show;
  }
}

// flight-camera.js asks first: aboard, the camera is ours. The train moves on
// here (not later in the frame, as otherwise), so the seat goes with it.
hooks.rideCamera = (delta) => {
  if (!aboard) return false;
  // A game starting (tag, a race) or VR needs you back at the controls
  if (state.isVRPresenting || hooks.inGameMode?.()) stepOff();
  time += delta;
  updateTrain(delta);
  const car = rideCar();
  const e = car.matrix.elements;

  const keyed = delta * 1.2;
  if (held.has('ArrowLeft') || held.has('KeyA')) turned += keyed;
  if (held.has('ArrowRight') || held.has('KeyD')) turned -= keyed;
  if (held.has('ArrowUp') || held.has('KeyW')) tipped += keyed;
  if (held.has('ArrowDown') || held.has('KeyS')) tipped -= keyed;
  // (easing after the finger, so it turns softly)
  const ease = 1 - Math.exp(-delta * 14);
  yaw += turned * ease;
  turned -= turned * ease;
  pitch = THREE.MathUtils.clamp(pitch + tipped * ease, ...PITCH);
  tipped -= tipped * ease;

  // The gentlest sway, more at speed
  const go = train.speed / 62;
  const sway = Math.sin(time * 1.7) * 0.5 + Math.sin(time * 2.9 + 1) * 0.5;
  const nod = Math.sin(time * 5.3) * 0.6 + Math.sin(time * 7.9 + 2) * 0.4;
  camera.position
    .set(
      side * RIDER.x + sway * 0.03 * go,
      ROOM.FLOOR + RIDER.y + nod * 0.018 * go,
      // The seat faces the way the train goes, its back behind you
      way * RIDER.z
    )
    .applyMatrix4(car.matrix);
  _q.setFromRotationMatrix(car.matrix);
  // The camera looks along -z, and the carriage's front is +z
  _e.set(pitch, Math.PI + yaw, sway * 0.0035 * go);
  camera.quaternion.copy(_q).multiply(_turn.setFromEuler(_e));

  room.matrix.copy(car.matrix);
  room.matrixWorldNeedsUpdate = true;
  room.material.color.lerpColors(NIGHT, DAY, Math.min(1, state.dayFactor ?? 1));

  // (the phone may be turned on the way)
  const fov = tall() ? FOV.TALL : FOV.WIDE;
  if (camera.fov !== fov) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }

  // Your vehicle goes along, out of sight
  if (state.airplaneModel) state.airplaneModel.visible = false;
  planeGroup.position.set(car.x, car.y + PARKED, car.z);
  _p.set(e[8] * way, 0, e[10] * way);
  planeGroup.rotation.set(0, Math.atan2(-_p.x, -_p.z), 0);
  planeGroup.updateMatrixWorld();
  if (camera.position.distanceToSquared(_lastChunks) > 10000) {
    updateChunks();
    _lastChunks.copy(camera.position);
  }

  sinceClack += train.speed * delta;
  if (sinceClack > JOINT) {
    sinceClack %= JOINT;
    playRailClack(0.35 + 0.65 * go);
  }
  return true;
};

/** Whether you're on the train (for tests). */
export const isRiding = () => aboard;
export {board, stepOff};
/** Turns you to look out on a side or some way (for scripts). */
export function __pose(s, y, p) {
  side = s ?? side;
  lookOut();
  if (y !== undefined) yaw = y + (way < 0 ? Math.PI : 0);
  if (p !== undefined) pitch = p;
}
