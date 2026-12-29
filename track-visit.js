// --- A GO ON THE RACE TRACK ---
// From the Activities screen or the in-flight offer when flying near a track:
// puts you on the grid of one of the day's tracks (race-track.js) in the
// buggy, whatever you were flying, and remembers what and where that was, so
// the Activities card can take you back.
import {ChillFlightLogic} from './chill-flight-logic.js';
import {state} from './state.js';
import {hooks} from './hooks.js';
import {t} from './i18n.js';
import {uiImpactHaptic} from './haptics.js';
import {activePlaneType, planeGroup, setActivePlane} from './airplane.js';
import {trackGrid} from './track-logic.js';
import {behindCurtain, canRide, isFading, offerButton} from './ride.js';

/** The tracks there are to go to today. */
export const tracksOpen = () =>
  ChillFlightLogic.SHOW_OBJECTS === false ? [] : ChillFlightLogic.raceTracks();

const NEARBY = 1000; // Still there, this far from the track
// The in-flight offer shows this near a track (units), and goes this far
const OFFER = 800;
const FORGET = 1050;
let before = null; // {vehicle, x, y, z, yaw, speed}
let track = null; // the one you came to
let nearest = null;

/** Whether you came by the card, and are still about there in the buggy. */
export function isVisiting() {
  if (!before || activePlaneType !== 'buggy') return false;
  const {minX, maxX, minZ, maxZ} = track;
  const {x, z} = planeGroup.position;
  return (
    x > minX - NEARBY &&
    x < maxX + NEARBY &&
    z > minZ - NEARBY &&
    z < maxZ + NEARBY
  );
}

function setDown({x, y, z, yaw, speed}) {
  hooks.movePlane(x, y, z, yaw, speed);
  if (activePlaneType === 'buggy') hooks.parkBuggy?.();
}

const offer = offerButton('race', () => {
  if (!nearest) return;
  uiImpactHaptic('LIGHT');
  offer.show(false);
  goRacing(nearest);
});

export function goRacing(to) {
  offer.show(false);
  behindCurtain(() => {
    track = to;
    const {x, y, z} = planeGroup.position;
    before = {
      vehicle: activePlaneType,
      x,
      y,
      z,
      yaw: planeGroup.rotation.y,
      speed: state.flightSpeedMultiplier,
    };
    // (for now: the vehicle you chose is still the one you start with)
    if (activePlaneType !== 'buggy') setActivePlane('buggy', true);
    setDown({...trackGrid(track), speed: 0});
  });
}

export function goBack() {
  behindCurtain(() => {
    const was = before;
    before = null;
    if (was.vehicle !== activePlaneType) setActivePlane(was.vehicle, true);
    setDown(was);
  });
}

/** Shows or hides the in-flight offer near a race track; called once a frame. */
export function updateTrackVisit() {
  const can =
    state._enableObjects &&
    activePlaneType !== 'buggy' &&
    canRide(false) &&
    !isFading();
  if (!can) {
    offer.show(false);
    return;
  }
  const list = tracksOpen();
  const {x, z} = planeGroup.position;
  const limit = offer.near ? FORGET : OFFER;
  let away = Infinity;
  nearest = null;
  for (const tr of list) {
    if (
      x < tr.minX - limit ||
      x > tr.maxX + limit ||
      z < tr.minZ - limit ||
      z > tr.maxZ + limit
    ) {
      continue;
    }
    let bestSq = Infinity;
    for (let i = 0; i < tr.n; i += 8) {
      const dx = x - tr.x[i];
      const dz = z - tr.z[i];
      const d2 = dx * dx + dz * dz;
      if (d2 < bestSq) bestSq = d2;
    }
    const far = Math.sqrt(bestSq);
    if (far < away) {
      away = far;
      nearest = tr;
    }
  }
  offer.show(away < limit && nearest !== null, t('Drive the track'), away);
}
