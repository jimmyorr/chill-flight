// --- RIDING THE FERRY ---
// Fly near the ferry (ferry.js) and a button offers a seat on its open deck:
// a bench at the bow, looking ahead over the rail, or one under the striped
// awning at the stern, watching the wake. As on the train (train-ride.js),
// drag to look about. ?ride=ferry starts aboard.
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
import {ART_POST} from './art-style.js';
import {boatMat} from './boat-models.js';
import {ferry, shadeFerry, updateFerry} from './ferry.js';
import {FERRY_SEATS, awningLining, ferryDeck} from './ferry-models.js';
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

// The offer shows this near the ferry (units), and goes this far
const OFFER = 700;
const FORGET = 900;
const FOV = {WIDE: 60, TALL: 74};

let aboard = false;
let seat = 0;
let deck = null;
let lining = null;
// The awning's light, by day and by lamplight (times its colors)
const DAY = new THREE.Color(0.95, 0.93, 0.9);
const NIGHT = new THREE.Color(0.42, 0.33, 0.24);
const _q = new THREE.Quaternion();
const _turn = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');

if (ferry) {
  // The deck's planks, benches and so on, too fine to be seen from outside
  deck = new THREE.InstancedMesh(ferryDeck(ART_POST ? 1 : 1.4), boatMat, 1);
  deck.name = 'ferry-deck';
  deck.matrixAutoUpdate = false;
  deck.visible = false;
  deck.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 92);
  deck.userData.rail = true; // (drawn once while loading: train.js)
  deck.userData.skipWaterReflection = true;
  // (lit as the train's room is, train-ride.js)
  lining = new THREE.Mesh(
    awningLining(),
    new THREE.MeshBasicMaterial({vertexColors: true, fog: false})
  );
  lining.matrixAutoUpdate = false;
  lining.visible = false;
  lining.userData.rail = true;
  lining.userData.skipWaterReflection = true;
  scene.add(deck, lining);
}

const offer = offerButton(() => board());
const view = seatView({
  pitch: [-0.9, 0.9],
  leave: () => stepOff(),
  swap() {
    uiImpactHaptic('LIGHT');
    behindCurtain(() => aboard && sit(1 - seat));
  },
});

function sit(which) {
  seat = which;
  const {yaw, pitch} = FERRY_SEATS[seat];
  view.face(yaw, pitch);
}

/** Whether there's a ferry to ride today. */
export const ferryRuns = () => Boolean(ferry);

export function board() {
  if (!ferry || !canRide()) return;
  offer.show(false);
  uiImpactHaptic('LIGHT');
  behindCurtain(() => {
    if (!canRide()) return;
    aboard = true;
    getOn({kind: 'ferry', camera: rideAlong, stepOff}, leftIt);
    sit(0);
    deck.visible = lining.visible = true;
    shadeFerry(false);
    view.open(t('Leave the ferry'));
    log.info('[Ferry] Aboard');
  });
}

function leftIt() {
  aboard = false;
  deck.visible = lining.visible = false;
  shadeFerry(true);
  view.close();
  log.info('[Ferry] Off');
}

function stepOff() {
  if (!aboard) return;
  behindCurtain(() => {
    if (!aboard) return;
    getOff();
    // Over the ship, going its way, clear of the land ahead
    const dx = Math.sin(ferry.yaw);
    const dz = Math.cos(ferry.yaw);
    let y = WATER_LEVEL;
    for (let d = 0; d <= 1500; d += 100) {
      y = Math.max(y, getElevation(ferry.x + dx * d, ferry.z + dz * d));
    }
    backToVehicle({
      x: ferry.x,
      y: y + 120,
      z: ferry.z,
      yaw: Math.atan2(-dx, -dz),
    });
  });
}

const startAboard =
  new URLSearchParams(window.location.search).get('ride') === 'ferry';
let asked = false;

/** Shows or hides the offer; called once per frame while flying. */
export function updateFerryRide() {
  if (!ferry || aboard) return;
  const can = canRide();
  if (startAboard && can && !asked) {
    asked = true;
    board();
  }
  const {x, z} = planeGroup.position;
  const far = Math.hypot(ferry.x - x, ferry.z - z);
  offer.show(
    can && !isFading() && far < (offer.shown ? FORGET : OFFER),
    t('Ride')
  );
}

// The ship moves on here, not later in the frame, so the seat goes with it
function rideAlong(delta) {
  updateFerry(delta);
  view.update(delta);
  const at = FERRY_SEATS[seat];
  camera.position.set(at.x, at.y, at.z).applyMatrix4(ferry.matrix);
  _q.setFromRotationMatrix(ferry.matrix);
  // (the camera looks along -z, and the bow is +z)
  _e.set(view.pitch, Math.PI + view.yaw, 0);
  camera.quaternion.copy(_q).multiply(_turn.setFromEuler(_e));
  deck.setMatrixAt(0, ferry.matrix);
  deck.instanceMatrix.needsUpdate = true;
  deck.boundingSphere.center.set(ferry.x, WATER_LEVEL + 15, ferry.z);
  lining.matrix.copy(ferry.matrix);
  lining.matrixWorldNeedsUpdate = true;
  lining.material.color.lerpColors(
    NIGHT,
    DAY,
    Math.min(1, state.dayFactor ?? 1)
  );
  setFov(tall() ? FOV.TALL : FOV.WIDE);
  bringVehicle(ferry.x, WATER_LEVEL, ferry.z, ferry.yaw + Math.PI);
}

/** Whether you're on the ferry (for tests). */
export const isOnFerry = () => aboard;
/** Seats and turns you (for scripts). */
export function __sit(which, yaw, pitch) {
  sit(which);
  view.face(yaw ?? view.yaw, pitch ?? view.pitch);
}
