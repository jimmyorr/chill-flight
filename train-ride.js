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
import {WATER_LEVEL} from './constants.js';
import {planeGroup} from './airplane.js';
import {getElevation} from './terrain-geometry.js';
import {t} from './i18n.js';
import {log} from './logger.js';
import {uiImpactHaptic} from './haptics.js';
import {playRailClack} from './sfx-events.js';
import {rideCar, train, updateTrain} from './train.js';
import {RIDER, ROOM, carriageRoom} from './ride-models.js';
import {seatView, tall} from './seat-view.js';
import {
  backToVehicle,
  behindCurtain,
  bringVehicle,
  canRide,
  getOff,
  getOn,
  isFading,
  offerButton,
  setFov,
} from './ride.js';

// The offer shows this near the train (units), and goes this far
const OFFER = 750;
const FORGET = 950;
// How far up and down you can look
const PITCH = [-0.75, 0.7];
// Looking out as you sit down: this far round from ahead to the window, wide
// screens a bit more ahead than tall ones
const LOOK = {WIDE: 0.8, TALL: 0.76, PITCH: -0.03};
// Upright phones see so little across that they get a wider view
const FOV = {WIDE: 62, TALL: 74};
// The rails' joints: a clack each this far (units)
const JOINT = 46;
// How bright the room is by day and by lamplight (times its colors)
const DAY = new THREE.Color(1, 0.98, 0.94);
const NIGHT = new THREE.Color(1, 0.78, 0.52);

let aboard = false;
let side = 1; // Which side of the carriage, as its x
let way = 1; // The way your seat faces along it: as the train went when you sat
let time = 0;
let sinceClack = 0;
let room = null;
const _q = new THREE.Quaternion();
const _turn = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');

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
const offer = offerButton(() => board());

// (its yaw is from the carriage's front, + to its left)
const view = seatView({
  pitch: PITCH,
  leave: () => stepOff(),
  swap: () => swapSeats(),
});

// --- ON AND OFF ---
// Looking out of the window of the seat you're in, the way the train goes
function lookOut() {
  way = train.facing * train.dir;
  const round = tall() ? LOOK.TALL : LOOK.WIDE;
  view.face(
    Math.atan2(side * Math.sin(round), way * Math.cos(round)),
    LOOK.PITCH
  );
}

function board() {
  if (!train || !canRide()) return;
  offer.show(false);
  uiImpactHaptic('LIGHT');
  behindCurtain(() => {
    if (!canRide()) return;
    aboard = true;
    getOn({kind: 'train', camera: rideAlong, stepOff}, leftIt);
    const car = rideCar();
    // The sea is to the east
    side = car.matrix.elements[0] > 0 ? 1 : -1;
    lookOut();
    room.visible = true;
    view.open(t('Step off the train'));
    log.info('[Train] Aboard');
  });
}

function leftIt() {
  aboard = false;
  room.visible = false;
  view.close();
  log.info('[Train] Stepped off');
}

function stepOff() {
  if (!aboard) return;
  behindCurtain(() => {
    if (!aboard) return;
    getOff();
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
    backToVehicle({x, y: y + 90, z, yaw: Math.atan2(-dx, -dz)});
  });
}

function swapSeats() {
  uiImpactHaptic('LIGHT');
  behindCurtain(() => {
    if (!aboard) return;
    side = -side;
    lookOut();
  });
}

// --- EACH FRAME ---
const startAboard =
  new URLSearchParams(window.location.search).get('ride') === '1';
let asked = false;

/** Shows or hides the offer; called once per frame while flying. */
export function updateTrainRide() {
  if (!train || aboard) return;
  const can = canRide();
  if (startAboard && can && !asked) {
    asked = true;
    board();
  }
  const car = rideCar();
  const {x, z} = planeGroup.position;
  const far = Math.hypot(car.x - x, car.z - z);
  offer.show(
    can && !isFading() && far < (offer.shown ? FORGET : OFFER),
    t('Ride')
  );
}

// Aboard, the camera is ours (ride.js). The train moves on here (not later in
// the frame, as otherwise), so the seat goes with it.
function rideAlong(delta) {
  time += delta;
  updateTrain(delta);
  const car = rideCar();
  const e = car.matrix.elements;

  view.update(delta);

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
  _e.set(view.pitch, Math.PI + view.yaw, sway * 0.0035 * go);
  camera.quaternion.copy(_q).multiply(_turn.setFromEuler(_e));

  room.matrix.copy(car.matrix);
  room.matrixWorldNeedsUpdate = true;
  room.material.color.lerpColors(NIGHT, DAY, Math.min(1, state.dayFactor ?? 1));

  setFov(tall() ? FOV.TALL : FOV.WIDE);
  bringVehicle(car.x, car.y, car.z, Math.atan2(-e[8] * way, -e[10] * way));

  sinceClack += train.speed * delta;
  if (sinceClack > JOINT) {
    sinceClack %= JOINT;
    playRailClack(0.35 + 0.65 * go);
  }
}

/** Whether you're on the train (for tests). */
export const isRiding = () => aboard;
export {board, stepOff};
/** Whether there's a train to ride today. */
export const trainRuns = () => Boolean(train);
/** Turns you to look out on a side or some way (for scripts). */
export function __pose(s, y, p) {
  side = s ?? side;
  lookOut();
  if (y !== undefined) view.yaw = y + (way < 0 ? Math.PI : 0);
  if (p !== undefined) view.pitch = p;
}
