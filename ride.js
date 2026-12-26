// --- RIDES ---
// What riding the train (train-ride.js), the ferry (ferry-ride.js) or a
// balloon (balloon-ride.js) and skiing (ski.js) share: getting on
// and off behind a dark curtain, while your own vehicle waits out of sight
// and the world loads round the camera, as in the debug free camera.
// A ride is {kind, camera(delta) (moves the camera), stepOff()}.
import * as THREE from 'three';
import {state} from './state.js';
import {scene} from './scene.js';
import {camera} from './sky.js';
import {hooks} from './hooks.js';
import {t} from './i18n.js';
import {uiImpactHaptic} from './haptics.js';
import {
  activePlaneType,
  planeGroup,
  planeHandling,
  headlight,
  headlightGlow,
} from './airplane.js';
import {isGroundDrawn, updateChunks} from './terrain-chunks.js';

// The fade as you get on and off (ms), and the longest it waits for the land
const FADE = 450;
const LONGEST = 8000;
// Your vehicle waits this far above
const PARKED = 500;

let ride = null;
let left = null; // called once you're off
let before = null; // What to put back
let busy = false; // Fading
let looked = false; // The ride's camera has been where it goes
let andBack = false; // The next ride brings you back to where you set out
const _lastChunks = new THREE.Vector3(Infinity, 0, 0);

const curtain = document.createElement('div');
curtain.id = 'ride-fade';
document.body.appendChild(curtain);

export const isFading = () => busy;

// Whether the land is there, where you are now
const landed = () => {
  if (ride && !looked) return false;
  const {x, z} = ride ? camera.position : planeGroup.position;
  return isGroundDrawn(x, z);
};

// What an interior is until it's needed: one triangle of no size
const SHELL = new THREE.BufferGeometry();
for (const name of ['position', 'color', 'normal']) {
  SHELL.setAttribute(name, new THREE.BufferAttribute(new Float32Array(9), 3));
}

/**
 * The inside of something to ride, as a mesh. build() makes its model the
 * first time you get on (call furnish() behind the curtain), so players who
 * never do don't pay for it. Its light is painted on, in the model's colors;
 * tint them with the hour through its material's color. The loading screen
 * draws its shell, so its shader is ready (userData.rail: train.js).
 */
export function interior(name, build) {
  const mesh = new THREE.Mesh(
    SHELL,
    new THREE.MeshBasicMaterial({vertexColors: true, fog: false})
  );
  mesh.name = name;
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.userData.rail = true;
  mesh.userData.skipWaterReflection = true;
  scene.add(mesh);
  const furnish = () => {
    if (mesh.geometry === SHELL) mesh.geometry = build();
    mesh.visible = true;
  };
  return {mesh, furnish};
}

/** Fades out, does fn unseen, waits for the land (and ready(), if given), and
 *  fades in. */
export function behindCurtain(fn, ready = null) {
  if (busy) return;
  busy = true;
  curtain.classList.add('shut');
  const open = () => {
    curtain.classList.remove('shut');
    busy = andBack = false;
  };
  setTimeout(() => {
    try {
      fn();
    } finally {
      const since = performance.now();
      const wait = () => {
        if (
          (!landed() || ready?.() === false) &&
          performance.now() - since < LONGEST
        ) {
          setTimeout(wait, 100);
        } else {
          open();
        }
      };
      setTimeout(wait, 120);
    }
  }, FADE);
}

/** Whether you could get on something now. */
export const canRide = () =>
  !ride &&
  !state.isPaused &&
  !state.isCrashed &&
  !state.photoMode &&
  !state.isFreeCamera &&
  !state.isVRPresenting &&
  !state.isIntroTransitionActive &&
  !hooks.inGameMode?.() &&
  !hooks.isZen?.();

/** Gets on by fn(), as from the Activities screen: however far away that ride
 *  is, getting off takes you back to where you were. */
export function thereAndBack(fn) {
  andBack = true;
  fn();
  if (!busy) andBack = false;
}

/** On to a ride; onLeft() is called once you're off it, however that is. */
export function getOn(next, onLeft) {
  ride = next;
  left = onLeft;
  looked = false;
  before = {
    andBack,
    vehicle: activePlaneType,
    still: state.isOnGround || state.isOnWater,
    at: planeGroup.position.clone(),
    turned: planeGroup.rotation.clone(),
    yaw: planeGroup.rotation.y,
    eye: camera.position.clone(),
    look: camera.quaternion.clone(),
    speed: state.flightSpeedMultiplier,
    fov: camera.fov,
    lamps: [headlight.intensity, headlightGlow.intensity],
  };
  // (it comes along out of sight, and would light the land from up there)
  headlight.intensity = headlightGlow.intensity = 0;
  state.riding = ride.kind;
  state.isFreeCamera = true;
  if (state.airplaneModel) state.airplaneModel.visible = false;
  document.body.classList.add('riding');
  document.body.dataset.ride = ride.kind;
  _lastChunks.setX(Infinity);
}

/** Back to the vehicle, where it was as you got on, with the camera behind it
 *  as it was: whatever moves it next (movePlane) takes the camera along. */
export function getOff() {
  if (!ride) return;
  ride = null;
  state.riding = false;
  state.isFreeCamera = false;
  if (state.airplaneModel) state.airplaneModel.visible = true;
  document.body.classList.remove('riding');
  delete document.body.dataset.ride;
  [headlight.intensity, headlightGlow.intensity] = before.lamps;
  planeGroup.position.copy(before.at);
  planeGroup.rotation.copy(before.turned);
  planeGroup.updateMatrixWorld();
  camera.position.copy(before.eye);
  camera.quaternion.copy(before.look);
  camera.fov = before.fov;
  camera.updateProjectionMatrix();
  left();
}

/** Once off: a buggy goes back where it was left, a plane to {x, y, z, yaw},
 *  flying (or where it was, too, if you came by thereAndBack). */
export function backToVehicle(air) {
  // (you may have swapped vehicles in the pause menu meanwhile)
  if (activePlaneType === 'buggy') {
    const {x, y, z} = before.at;
    hooks.movePlane(x, y, z, before.yaw, 0);
    hooks.parkBuggy?.();
    return;
  }
  const flying = Math.max(before.speed, planeHandling().levelKts / 100);
  if (before.andBack && before.vehicle === activePlaneType) {
    const {x, y, z} = before.at;
    hooks.movePlane(x, y, z, before.yaw, before.still ? before.speed : flying);
    return;
  }
  hooks.movePlane(air.x, air.y, air.z, air.yaw, flying);
}

/** Each frame aboard: the vehicle goes along, out of sight, and the land
 *  loads. */
export function bringVehicle(x, y, z, yaw) {
  if (state.airplaneModel) state.airplaneModel.visible = false;
  planeGroup.position.set(x, y + PARKED, z);
  planeGroup.rotation.set(0, yaw, 0);
  planeGroup.updateMatrixWorld();
  if (camera.position.distanceToSquared(_lastChunks) > 10000) {
    updateChunks();
    _lastChunks.copy(camera.position);
  }
}

/** The view's angle, for a phone that may be turned on the way. */
export function setFov(fov) {
  if (Math.abs(camera.fov - fov) < 0.01) return;
  camera.fov = fov;
  camera.updateProjectionMatrix();
}

/** Keeps a control's touches and clicks from the flight controls, as in
 *  photo mode. */
export function keepTouches(element) {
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
    element.addEventListener(type, (e) => e.stopPropagation(), {passive: true});
  }
}

/** The button that pauses a ride, for its screen: returns {name()}, which
 *  names it in the language chosen. Esc pauses too (call pauseRide). */
export function pauseButton(root) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ride-pause';
  button.innerHTML =
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 6v12M15 6v12"></path></svg>';
  button.addEventListener('click', pauseRide);
  root.appendChild(button);
  return {
    name() {
      button.title = t('Pause');
      button.setAttribute('aria-label', t('Pause'));
    },
  };
}

/** Opens the pause menu on a ride (not while it fades: the land is loading). */
export function pauseRide() {
  if (!ride || busy || state.isPaused) return;
  uiImpactHaptic('LIGHT');
  hooks.togglePause();
}

// The offer on show (they share one place on the screen, so the first of two
// near you keeps it)
let offered = null;

/** The button that offers a ride. Returns {show(on, text)}. */
export function offerButton(board) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ride-offer';
  let on = false;
  document.body.appendChild(button);
  keepTouches(button);
  button.addEventListener('click', board);
  return {
    get shown() {
      return on;
    },
    /** It fades in and out (style.css), and can't be tapped on the way out. */
    show(want, text) {
      if (want && offered && offered !== button) want = false;
      if (want) offered = button;
      else if (offered === button) offered = null;
      if (want && button.textContent !== text) button.textContent = text;
      if (want === on) return;
      on = want;
      button.classList.toggle('on', on);
    },
  };
}

// (warping somewhere from the map leaves the ride: minimap.js, movePlane)
hooks.leaveRide = getOff;

// flight-camera.js asks first: on a ride, the camera is the ride's
hooks.rideCamera = (delta) => {
  if (!ride) return false;
  // A game starting (tag, a race) or VR needs you back at the controls now
  if (state.isVRPresenting || hooks.inGameMode?.()) {
    getOff();
    return false;
  }
  ride.camera(delta);
  looked = true;
  return true;
};
