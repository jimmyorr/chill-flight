// --- RIDING A HOT AIR BALLOON ---
// Fly near a hot air balloon (hot-air-balloons.js) and a button offers a
// place in its basket, drifting along with the others: from the back of it
// looking ahead, or the other way about. As on the train (train-ride.js),
// drag to look about; one button lights the burner, to go up a little.
// ?ride=balloon starts aboard.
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
import {
  HOT_AIR_ON,
  balloonAboard,
  bringBalloons,
  balloonPlace,
  boardBalloon,
  burnAboard,
  nearestBalloon,
  otherBalloons,
  updateHotAirBalloons,
} from './hot-air-balloons.js';
import {BASKET_SEATS, basketModel} from './basket-model.js';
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

// The offer shows this near a balloon (units), and goes this far
const OFFER = 600;
const FORGET = 800;
const FOV = {WIDE: 62, TALL: 78};
// The basket's light by day and by its lanterns, and by the burner's flame
const DAY = new THREE.Color(1, 0.98, 0.95);
const NIGHT = new THREE.Color(0.5, 0.38, 0.27);
const FLAME = new THREE.Color(1, 0.74, 0.46);

let aboard = false;
let seat = 0;
let basket = null;
const found = {balloon: null, far: Infinity};
const _q = new THREE.Quaternion();
const _turn = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');

if (HOT_AIR_ON) {
  // (lit as the train's room is, train-ride.js)
  basket = new THREE.Mesh(
    basketModel(),
    new THREE.MeshBasicMaterial({vertexColors: true, fog: false})
  );
  basket.name = 'balloon-basket';
  basket.matrixAutoUpdate = false;
  basket.visible = false;
  basket.userData.rail = true; // (drawn once while loading: train.js)
  basket.userData.skipWaterReflection = true;
  scene.add(basket);
}

const offer = offerButton(() => board());
const view = seatView({
  pitch: [-1.1, 1.35],
  leave: () => stepOff(),
  swap() {
    uiImpactHaptic('LIGHT');
    behindCurtain(() => aboard && sit(1 - seat));
  },
  skip() {
    uiImpactHaptic('LIGHT');
    burnAboard();
  },
});

function sit(which) {
  seat = which;
  const {yaw, pitch} = BASKET_SEATS[seat];
  view.face(yaw, pitch);
}

/** Gets in the nearest balloon, or a new one if `bring` and none is near. */
export function board(bring = false) {
  if (!HOT_AIR_ON || !canRide()) return;
  offer.show(false);
  uiImpactHaptic('LIGHT');
  behindCurtain(() => {
    if (!canRide()) return;
    if (bring) bringBalloons();
    const {balloon} = nearestBalloon(planeGroup.position, found);
    if (!balloon) return;
    aboard = asked = true;
    getOn({kind: 'balloon', camera: rideAlong, stepOff}, leftIt);
    boardBalloon(balloon);
    // Looking towards the rest of the flight, to begin with
    let x = 0;
    let z = 0;
    otherBalloons((b) => {
      const dx = b.x - balloon.x;
      const dz = b.z - balloon.z;
      const near = 1 / Math.max(120, Math.hypot(dx, dz)) ** 2;
      x += dx * near;
      z += dz * near;
    });
    if (x || z) balloon.heading = Math.atan2(x, z);
    sit(0);
    basket.visible = true;
    view.open(t('Back to flying'), t('Light the burner'));
    log.info('[Balloon ride] Aboard');
  });
}

function leftIt() {
  aboard = false;
  basket.visible = false;
  boardBalloon(null);
  view.close();
  log.info('[Balloon ride] Off');
}

// Which way to fly off: the way you're looking, or the nearest to it with no
// balloon in the way
function wayOff(from) {
  const want = from.heading + view.yaw;
  for (const turn of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7]) {
    const dx = Math.sin(want + turn);
    const dz = Math.cos(want + turn);
    let clear = true;
    otherBalloons((b) => {
      const ahead = (b.x - from.x) * dx + (b.z - from.z) * dz;
      const aside = Math.abs((b.x - from.x) * dz - (b.z - from.z) * dx);
      if (ahead > 0 && ahead < 900 && aside < 70) clear = false;
    });
    if (clear) return {dx, dz};
  }
  return {dx: Math.sin(want), dz: Math.cos(want)};
}

function stepOff() {
  if (!aboard) return;
  behindCurtain(() => {
    if (!aboard) return;
    const from = balloonAboard();
    const {dx, dz} = wayOff(from);
    getOff();
    // A little way off, level with the basket or clear of the land ahead
    let y = WATER_LEVEL;
    for (let d = 0; d <= 1500; d += 100) {
      y = Math.max(y, getElevation(from.x + dx * d, from.z + dz * d));
    }
    backToVehicle({
      x: from.x + dx * 80,
      y: Math.max(y + 90, from.y - 30),
      z: from.z + dz * 80,
      yaw: Math.atan2(-dx, -dz),
    });
  });
}

const startAboard =
  new URLSearchParams(window.location.search).get('ride') === 'balloon';
let asked = false;

/** Shows or hides the offer; called once per frame while flying. */
export function updateBalloonRide() {
  if (!HOT_AIR_ON || aboard) return;
  nearestBalloon(planeGroup.position, found);
  const can = canRide() && found.balloon !== null;
  // (until you're aboard: something may be in the way at first)
  if (startAboard && can && !asked && !isFading()) board();
  offer.show(
    can && !isFading() && found.far < (offer.shown ? FORGET : OFFER),
    t('Ride')
  );
}

// The balloons move on here, not later in the frame, so the view goes along
function rideAlong(delta) {
  updateHotAirBalloons(delta);
  const b = balloonAboard();
  if (!b) return;
  view.update(delta);
  basket.matrix.copy(balloonPlace());
  _q.setFromRotationMatrix(basket.matrix);
  basket.matrixWorldNeedsUpdate = true;
  const at = BASKET_SEATS[seat];
  camera.position.set(at.x, at.y, at.z).applyMatrix4(basket.matrix);
  // (the camera looks along -z, and the basket's front is +z)
  _e.set(view.pitch, Math.PI + view.yaw, 0);
  camera.quaternion.copy(_q).multiply(_turn.setFromEuler(_e));
  const day = Math.min(1, state.dayFactor ?? 1);
  basket.material.color
    .lerpColors(NIGHT, DAY, day)
    .lerp(FLAME, b.flame * 0.7 * (1 - day));
  setFov(tall() ? FOV.TALL : FOV.WIDE);
  bringVehicle(b.x, b.y, b.z, b.heading + Math.PI);
}

/** Whether you're in a balloon (for tests). */
export const isInBalloon = () => aboard;
/** Seats and turns you (for scripts). */
export function __float(which, yaw, pitch) {
  sit(which);
  view.face(yaw ?? view.yaw, pitch ?? view.pitch);
}
