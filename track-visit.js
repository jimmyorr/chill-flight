// --- A GO ON THE RACE TRACK ---
// From the Activities screen: puts you on the grid of one of the day's tracks
// (race-track.js) in the buggy, whatever you were flying, and remembers what
// and where that was, so the same card can take you back.
import {ChillFlightLogic} from './chill-flight-logic.js';
import {state} from './state.js';
import {hooks} from './hooks.js';
import {activePlaneType, planeGroup, setActivePlane} from './airplane.js';
import {trackGrid} from './track-logic.js';
import {behindCurtain} from './ride.js';

/** The tracks there are to go to today. */
export const tracksOpen = () =>
  ChillFlightLogic.SHOW_OBJECTS === false ? [] : ChillFlightLogic.raceTracks();

const NEARBY = 1000; // Still there, this far from the track
let before = null; // {vehicle, x, y, z, yaw, speed}
let track = null; // the one you came to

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

export function goRacing(to) {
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
