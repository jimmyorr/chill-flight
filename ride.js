// --- RIDES ---
// What riding the train (train-ride.js), the ferry (ferry-ride.js) or a
// balloon (balloon-ride.js) and skiing (ski.js) share: getting on
// and off behind a dark curtain, while your own vehicle waits out of sight
// and the world loads round the camera, as in the debug free camera.
// A ride is {kind, camera(delta) (moves the camera), stepOff()}.
import * as THREE from 'three';
import {state} from './state.js';
import {camera} from './sky.js';
import {hooks} from './hooks.js';
import {
  activePlaneType,
  planeGroup,
  planeHandling,
  headlight,
  headlightGlow,
} from './airplane.js';
import {updateChunks} from './terrain-chunks.js';

// The fade as you get on and off (ms), and the longest it waits for the land
const FADE = 450;
const LONGEST = 6000;
// Your vehicle waits this far above
const PARKED = 500;

let ride = null;
let left = null; // called once you're off
let before = null; // What to put back
let busy = false; // Fading
const _lastChunks = new THREE.Vector3(Infinity, 0, 0);

const curtain = document.createElement('div');
curtain.id = 'ride-fade';
document.body.appendChild(curtain);

export const isFading = () => busy;

/** Fades out, does fn unseen, waits for ready() if given, and fades in. */
export function behindCurtain(fn, ready = null) {
  if (busy) return;
  busy = true;
  curtain.classList.add('shut');
  const open = () => {
    curtain.classList.remove('shut');
    busy = false;
  };
  setTimeout(() => {
    try {
      fn();
    } finally {
      const since = performance.now();
      const wait = () => {
        if (ready?.() === false && performance.now() - since < LONGEST) {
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

/** On to a ride; onLeft() is called once you're off it, however that is. */
export function getOn(next, onLeft) {
  ride = next;
  left = onLeft;
  before = {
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
 *  flying. */
export function backToVehicle(air) {
  // (you may have swapped vehicles in the pause menu meanwhile)
  if (activePlaneType === 'buggy') {
    const {x, y, z} = before.at;
    hooks.movePlane(x, y, z, before.yaw, 0);
    hooks.parkBuggy?.();
    return;
  }
  hooks.movePlane(
    air.x,
    air.y,
    air.z,
    air.yaw,
    Math.max(before.speed, planeHandling().levelKts / 100)
  );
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
  return true;
};
