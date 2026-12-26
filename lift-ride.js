// --- RIDING THE CABLE CAR BACK UP ---
// Skiing again (ski.js) starts with a sit in a cabin of the cable car
// (cable-car.js), up over the run you've just come down: drag to look about,
// ⇄ for the other bench, or skip it. The rope goes faster while you're on it.
import * as THREE from 'three';
import {state} from './state.js';
import {scene} from './scene.js';
import {camera} from './sky.js';
import {cableCars} from './cable-car.js';
import {LIFT_SEATS, liftRoom} from './lift-models.js';
import {seatView, tall} from './seat-view.js';
import {bringVehicle, isFading, setFov} from './ride.js';
import {t} from './i18n.js';

const FOV = {WIDE: 62, TALL: 76};
// Where along the rope you get on and off (units from each end), just
// outside the stations, and how fast it goes (units/s), easing at both ends
const ENDS = {ON: 44, OFF: 58};
const SPEED = {MOST: 32, LEAST: 13, EASE: 220};
// The room's light, by day and by its lamp
const DAY = new THREE.Color(1, 0.98, 0.95);
const NIGHT = new THREE.Color(0.62, 0.46, 0.3);

let car = null; // The one you're in a cabin of
let room = null;
let up = 0; // Units up the line
let aboard = false;
let seat = 0;
let ended = false;
const place = new THREE.Matrix4();
const at = {};
const _q = new THREE.Quaternion();
const _turn = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');

if (cableCars.length) {
  // (lit as the train's room is, train-ride.js)
  room = new THREE.Mesh(
    liftRoom(),
    new THREE.MeshBasicMaterial({vertexColors: true, fog: false})
  );
  room.name = 'lift-room';
  room.matrixAutoUpdate = false;
  room.visible = false;
  room.userData.rail = true; // (drawn once while loading: train.js)
  room.userData.skipWaterReflection = true;
  scene.add(room);
}

let handlers = null;
const view = seatView({
  pitch: [-1, 0.7],
  leave: () => handlers.leave(),
  swap: () => handlers.swap(() => aboard && sit(1 - seat)),
  skip: () => handlers.top(),
});

function sit(which) {
  seat = which;
  const {yaw, pitch} = LIFT_SEATS[seat];
  view.face(yaw, pitch);
}

/** Says what to do when: leave() to go back to flying, swap(fn) to do fn
 *  behind the curtain, top() to get off at the top. */
export function liftHandlers(all) {
  handlers = all;
}

/** Into a cabin of `which` (cableCars) at its valley station (behind the
 *  curtain). */
export function boardLift(which) {
  car = which;
  aboard = true;
  ended = false;
  up = ENDS.ON;
  car.boardCabin(up);
  sit(0);
  room.visible = true;
  view.open(t('Back to flying'), t('Skip to the top'));
  liftAlong(0);
}

/** Out of it, wherever it is. */
export function leaveLift() {
  if (!aboard) return;
  aboard = false;
  car.boardCabin(null);
  room.visible = false;
  view.close();
}

export const isOnLift = () => aboard;
/** Where the cabin is: {x, y, z, yaw}. */
export const liftPlace = () => at;

/** Each frame aboard: the rope and the view go on. */
export function liftAlong(delta) {
  if (!aboard) return;
  const {length} = car.line;
  const last = length - ENDS.OFF;
  if (!state.isPaused && !isFading()) {
    const near = Math.min(up - ENDS.ON, last - up) / SPEED.EASE;
    const fast = THREE.MathUtils.smoothstep(near, -0.1, 1);
    up += delta * THREE.MathUtils.lerp(SPEED.LEAST, SPEED.MOST, fast);
  }
  car.moveCabin(Math.min(up, last), place, at);
  view.update(delta);
  const eye = LIFT_SEATS[seat];
  camera.position.set(eye.x, eye.y, eye.z).applyMatrix4(place);
  _q.setFromRotationMatrix(place);
  // (the camera looks along -z, and the cabin's front is +z)
  _e.set(view.pitch, Math.PI + view.yaw, 0);
  camera.quaternion.copy(_q).multiply(_turn.setFromEuler(_e));
  room.matrix.copy(place);
  room.matrixWorldNeedsUpdate = true;
  room.material.color.lerpColors(NIGHT, DAY, Math.min(1, state.dayFactor ?? 1));
  setFov(tall() ? FOV.TALL : FOV.WIDE);
  bringVehicle(at.x, at.y, at.z, at.yaw + Math.PI);
  if (up >= last && !ended && !isFading()) {
    ended = true;
    handlers.top();
  }
}

/** For scripts: puts the cabin `units` up the line, on a bench, looking. */
export function __lift(units, which = seat, yaw, pitch) {
  up = units;
  sit(which);
  view.face(yaw ?? view.yaw, pitch ?? view.pitch);
}
