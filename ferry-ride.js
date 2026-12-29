// --- RIDING THE FERRY ---
// Fly near the ferry (ferry.js) and a button offers a seat on its open deck:
// a bench at the bow, looking ahead over the rail, or one under the striped
// awning at the stern, watching the wake. As on the train (train-ride.js),
// drag to look about. While it lies at the golf island, a button gets you off
// there and onto the first tee. ?ride=ferry starts aboard.
import * as THREE from 'three';
import {state} from './state.js';
import {scene} from './scene.js';
import {WATER_LEVEL} from './constants.js';
import {planeGroup} from './airplane.js';
import {getElevation} from './terrain-geometry.js';
import {t} from './i18n.js';
import {log} from './logger.js';
import {uiImpactHaptic} from './haptics.js';
import {ART_POST} from './art-style.js';
import {boatMat} from './boat-models.js';
import {ferry, ferryAtGolf, shadeFerry, updateFerry} from './ferry.js';
import {hooks} from './hooks.js';
import {FERRY_SEATS, awningLining, ferryDeck} from './ferry-models.js';
import {seatView, tall} from './seat-view.js';
import {
  backToVehicle,
  behindCurtain,
  bringVehicle,
  canRide,
  getOff,
  getOn,
  interior,
  isFading,
  lookFrom,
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

if (ferry) {
  // The deck's planks, benches and so on, too fine to be seen from outside:
  // made the first time you get on, as an interior is (ride.js)
  deck = new THREE.InstancedMesh(new THREE.BufferGeometry(), boatMat, 1);
  deck.name = 'ferry-deck';
  deck.matrixAutoUpdate = false;
  deck.visible = false;
  deck.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 92);
  deck.userData.skipWaterReflection = true;
  scene.add(deck);
  lining = interior('ferry-awning', awningLining);
}

const offer = offerButton('ferry', () => board());
const view = seatView({
  pitch: [-0.9, 0.9],
  leave: () => stepOff(),
  swap() {
    uiImpactHaptic('LIGHT');
    behindCurtain(() => aboard && sit(1 - seat));
  },
  skip() {
    if (aboard && ferryAtGolf()) hooks.golfIsland?.();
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
    getOn({kind: 'ferry', camera: rideAlong, stepOff, view}, leftIt);
    sit(0);
    if (!deck.geometry.attributes.position) {
      deck.geometry = ferryDeck(ART_POST ? 1 : 1.4);
    }
    deck.visible = true;
    lining.furnish();
    shadeFerry(false);
    view.open(t('Leave the ferry'));
    log.info('[Ferry] Aboard');
  });
}

function leftIt() {
  aboard = false;
  deck.visible = lining.mesh.visible = false;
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
    can && !isFading() && far < (offer.near ? FORGET : OFFER),
    t('Ride the ferry'),
    far
  );
}

// The ship moves on here, not later in the frame, so the seat goes with it
function rideAlong(delta) {
  updateFerry(delta);
  view.update(delta);
  // (golf isn't for headsets)
  const golf = ferryAtGolf() && !state.isVRPresenting && hooks.golfIsland;
  view.offer(golf ? t('Play golf') : '');
  const at = FERRY_SEATS[seat];
  lookFrom(ferry.matrix, at.x, at.y, at.z, view);
  deck.setMatrixAt(0, ferry.matrix);
  deck.instanceMatrix.needsUpdate = true;
  deck.boundingSphere.center.set(ferry.x, WATER_LEVEL + 15, ferry.z);
  lining.mesh.matrix.copy(ferry.matrix);
  lining.mesh.matrixWorldNeedsUpdate = true;
  lining.mesh.material.color.lerpColors(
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
