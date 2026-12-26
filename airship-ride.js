// --- RIDING THE AIRSHIP ---
// Fly near the airship (airship.js) and a button takes you aboard its gondola
// (airship-room.js): first on the bridge, looking ahead over the wheel, then
// at a window of the lounge on either side. It goes on with its tour of the
// sights, a little faster than it does for those outside. Looking about
// works as on the train (seat-view.js). ?ride=airship starts there.
import * as THREE from 'three';
import {state} from './state.js';
import {scene} from './scene.js';
import {camera} from './sky.js';
import {WATER_LEVEL} from './constants.js';
import {planeGroup} from './airplane.js';
import {getElevation} from './terrain-geometry.js';
import {AIRSHIP_ON, airship, openGondola, updateAirship} from './airship.js';
import {GONDOLA_SEATS, gondolaRoom} from './airship-room.js';
import {t} from './i18n.js';
import {log} from './logger.js';
import {uiImpactHaptic} from './haptics.js';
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

// The offer shows this near the ship (units), and goes this far
const OFFER = 750;
const FORGET = 950;
const FOV = {WIDE: 62, TALL: 78};
// The room's light by day and by lamplight
const DAY = new THREE.Color(1, 1, 1);
const NIGHT = new THREE.Color(0.86, 0.68, 0.5);

let aboard = false;
let seat = 0;
let room = null;
const _q = new THREE.Quaternion();
const _turn = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');

if (AIRSHIP_ON) {
  // (its light is painted on, as in the train's room, train-ride.js)
  room = new THREE.Mesh(
    gondolaRoom(),
    new THREE.MeshBasicMaterial({vertexColors: true, fog: false})
  );
  room.name = 'airship-room';
  room.matrixAutoUpdate = false;
  room.frustumCulled = false;
  room.visible = false;
  room.userData.rail = true; // (drawn once while loading: train.js)
  room.userData.skipWaterReflection = true;
  scene.add(room);
}

const offer = offerButton(() => board());
const view = seatView({
  pitch: [-1.1, 0.9],
  leave: () => stepOff(),
  swap() {
    uiImpactHaptic('LIGHT');
    behindCurtain(() => aboard && sit((seat + 1) % GONDOLA_SEATS.length));
  },
});

function sit(which) {
  seat = which;
  const {yaw, pitch} = GONDOLA_SEATS[seat];
  view.face(yaw, pitch);
}

/** Whether it's flying (its course takes a moment to work out at first). */
export const airshipFlies = () => airship !== null;

export function board() {
  if (!airship || !canRide()) return;
  offer.show(false);
  uiImpactHaptic('LIGHT');
  behindCurtain(() => {
    if (!canRide()) return;
    aboard = true;
    getOn({kind: 'airship', camera: rideAlong, stepOff}, leftIt);
    sit(0);
    room.visible = true;
    openGondola(true);
    view.open(t('Back to flying'));
    log.info('[Airship] Aboard');
  });
}

function leftIt() {
  aboard = false;
  room.visible = false;
  openGondola(false);
  view.close();
  log.info('[Airship] Off');
}

function stepOff() {
  if (!aboard) return;
  behindCurtain(() => {
    if (!aboard) return;
    getOff();
    // Out to one side, level with the gondola, going the ship's way
    const dx = Math.sin(airship.yaw);
    const dz = Math.cos(airship.yaw);
    const x = airship.x + dz * 170;
    const z = airship.z - dx * 170;
    let y = WATER_LEVEL;
    for (let d = 0; d <= 1500; d += 100) {
      y = Math.max(y, getElevation(x + dx * d, z + dz * d));
    }
    backToVehicle({
      x,
      y: Math.max(y + 90, airship.y - 40),
      z,
      yaw: Math.atan2(-dx, -dz),
    });
  });
}

const startAboard =
  new URLSearchParams(window.location.search).get('ride') === 'airship';
let asked = false;

/** Shows or hides the offer; called once per frame while flying. */
export function updateAirshipRide() {
  if (!airship || aboard) return;
  const can = canRide() && !isFading();
  if (startAboard && can && !asked) {
    asked = true;
    board();
  }
  const {x, y, z} = planeGroup.position;
  const far = Math.hypot(airship.x - x, airship.y - y, airship.z - z);
  offer.show(can && far < (offer.shown ? FORGET : OFFER), t('Ride'));
}

// The ship moves on here, not later in the frame, so the view goes along
function rideAlong(delta) {
  updateAirship(delta);
  view.update(delta);
  room.matrix.copy(airship.matrix);
  room.matrixWorldNeedsUpdate = true;
  _q.setFromRotationMatrix(airship.matrix);
  const at = GONDOLA_SEATS[seat];
  camera.position.set(at.x, at.y, at.z).applyMatrix4(airship.matrix);
  // (the camera looks along -z, and the ship's front is +z)
  _e.set(view.pitch, Math.PI + view.yaw, 0);
  camera.quaternion.copy(_q).multiply(_turn.setFromEuler(_e));
  room.material.color.lerpColors(NIGHT, DAY, Math.min(1, state.dayFactor ?? 1));
  setFov(tall() ? FOV.TALL : FOV.WIDE);
  bringVehicle(airship.x, airship.y, airship.z, airship.yaw + Math.PI);
}

/** Seats and turns you (for scripts). */
export function __sail(which, yaw, pitch) {
  sit(which);
  view.face(yaw ?? view.yaw, pitch ?? view.pitch);
}
