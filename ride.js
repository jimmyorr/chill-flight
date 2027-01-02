// --- RIDES ---
// What riding the train (train-ride.js), the ferry (ferry-ride.js) or a
// balloon (balloon-ride.js) and skiing (ski.js) share: getting on
// and off behind a dark curtain, while your own vehicle waits out of sight
// and the world loads round the camera, as in the debug free camera.
// A ride is {kind, camera(delta) (moves the camera), stepOff()}, and `view`
// (seat-view.js) if you sit on it: those work in a VR headset too.
import * as THREE from 'three';
import {state} from './state.js';
import {scene} from './scene.js';
import {camera, getCameraWorldPosition, renderer} from './sky.js';
import {hooks} from './hooks.js';
import {t} from './i18n.js';
import {offerIcon} from './offer-icons.js';
import {uiImpactHaptic} from './haptics.js';
import {
  activePlaneType,
  planeGroup,
  planeHandling,
  headlight,
  headlightGlow,
} from './airplane.js';
import {isGroundDrawn, updateChunks} from './terrain-chunks.js';
import {cameraDolly, vrRig} from './game-input-bindings.js';

// The fade as you get on and off (ms), and the longest it waits for the land
const FADE = 450;
const LONGEST = 8000;
// Your vehicle waits this far above
const PARKED = 500;
// The rooms, decks and baskets are built at about this many units a meter. In
// a headset your head and the space between your eyes grow to match, or you'd
// sit there like a doll. (Flying, a unit is a meter, as it always was.)
const UNITS_PER_METER = 4;
// A push of the stick in a headset turns the seat this far, at once: turning
// smoothly is what makes people queasy
const TURN_STEP = Math.PI / 6;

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
  const {x, z} = ride ? getCameraWorldPosition() : planeGroup.position;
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
  busy = shut = true;
  curtain.classList.add('shut');
  const open = () => {
    curtain.classList.remove('shut');
    busy = shut = andBack = false;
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

/** Whether you could get on something now (`inVR`: if it works in a headset). */
export const canRide = (inVR = true) =>
  !ride &&
  !state.isPaused &&
  !state.isCrashed &&
  !state.photoMode &&
  !state.isFreeCamera &&
  (inVR || !state.isVRPresenting) &&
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
  const eye = state.isVRPresenting ? cameraDolly : camera;
  before = {
    andBack,
    vehicle: activePlaneType,
    still: state.isOnGround || state.isOnWater,
    at: planeGroup.position.clone(),
    turned: planeGroup.rotation.clone(),
    yaw: planeGroup.rotation.y,
    eye: eye.position.clone(),
    look: eye.quaternion.clone(),
    speed: state.flightSpeedMultiplier,
    // (a headset has its own)
    fov: state.isVRPresenting ? null : camera.fov,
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
  const eye = state.isVRPresenting ? cameraDolly : camera;
  eye.position.copy(before.eye);
  eye.quaternion.copy(before.look);
  if (before.fov && !state.isVRPresenting) setFov(before.fov);
  setHeadScale(1);
  // (never a jump in plain sight in a headset)
  dark = 1;
  updateBlackout(0);
  left();
}

/** Off one ride to get straight on another (behind the curtain): if this one
 *  was to take you back to where you were, so will that. */
export function changeRide() {
  andBack = Boolean(before?.andBack);
  getOff();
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
  const eye = getCameraWorldPosition();
  if (eye.distanceToSquared(_lastChunks) > 10000) {
    _lastChunks.copy(eye);
    updateChunks();
  }
}

/** The view's angle, for a phone that may be turned on the way. */
export function setFov(fov) {
  if (state.isVRPresenting || Math.abs(camera.fov - fov) < 0.01) return;
  camera.fov = fov;
  camera.updateProjectionMatrix();
}

/** Keeps a control's touches and clicks from the flight controls, as in
 *  photo mode, and guards full-screen ride overlays against iOS double-tap zoom. */
export function keepTouches(element) {
  const isButton = element.tagName === 'BUTTON';
  let lastTouchEnd = 0;
  for (const type of [
    'touchmove',
    'touchcancel',
    'mousedown',
    'mousemove',
    'mouseup',
    'click',
    'wheel',
  ]) {
    element.addEventListener(type, (e) => e.stopPropagation(), {passive: true});
  }
  element.addEventListener(
    'touchstart',
    (e) => {
      e.stopPropagation();
      // Guard multi-finger pinch anywhere and direct touches on non-button
      // activity overlays (which use Pointer Events) against Safari zoom.
      if (
        e.cancelable &&
        (e.touches.length > 1 || (!isButton && e.target === element))
      ) {
        e.preventDefault();
      }
    },
    {passive: false}
  );
  element.addEventListener(
    'touchend',
    (e) => {
      e.stopPropagation();
      const now = performance.now();
      if (
        e.cancelable &&
        !isButton &&
        e.target === element &&
        now - lastTouchEnd < 380
      ) {
        e.preventDefault();
      }
      lastTouchEnd = now;
    },
    {passive: false}
  );
  element.addEventListener(
    'dblclick',
    (e) => {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
    },
    {passive: false}
  );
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

// --- WHERE YOU LOOK FROM ---
const _q = new THREE.Quaternion();
const _turn = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _eye = new THREE.Vector3();

/** Puts your eyes at x, y, z in something whose place is `matrix` and whose
 *  front is +z, looking as `view` (seat-view.js) says, with `roll` for a
 *  carriage's sway. */
export function lookFrom(matrix, x, y, z, view, roll = 0) {
  _eye.set(x, y, z).applyMatrix4(matrix);
  if (state.isVRPresenting) {
    seatHead(matrix, view);
    return;
  }
  camera.position.copy(_eye);
  // (the camera looks along -z)
  _e.set(view.pitch, Math.PI + view.yaw, roll);
  _q.setFromRotationMatrix(matrix);
  camera.quaternion.copy(_q).multiply(_turn.setFromEuler(_e));
}

// --- IN A HEADSET ---
// Your head sits where the ride's camera would be. The seat turns with the
// ride, but stays level: a horizon that tilts, bobs or sways while you sit
// still is what makes people queasy, so the ferry rocks around you a little
// instead. Looking up, down and about is all up to you.
const head = {
  seen: false, // whether the headset has said where it is yet
  at: new THREE.Vector3(), // meters, from where it counts from
  yaw: 0,
};
const seat = {
  at: new THREE.Vector3(), // the head as you sat down: that's the seat's eye
  yaw: 0,
  turned: 0, // by the stick
  settled: false,
};
const _eyes = new THREE.Vector3();
const _ahead = new THREE.Vector3();
let headScale = 1;

function setHeadScale(scale) {
  headScale = scale;
  vrRig.scale.setScalar(scale);
}
/** Units a meter of yours is now, in a headset. */
export const unitsPerMeter = () => headScale;

/** First thing each frame in a headset: notes where your head is, sets your
 *  eyes as far apart as the ride needs, and works the curtain. */
export function updateHeadset(delta) {
  const {cameras} = renderer.xr.getCamera();
  if (cameras.length) {
    head.at.set(0, 0, 0);
    for (const eye of cameras) {
      // (a pose that has been scaled already is an old one: tracking is lost)
      const old = eye.userData.scaled?.equals(eye.matrix);
      if (old) return updateBlackout(delta);
      head.at.add(_eyes.setFromMatrixPosition(eye.matrix));
    }
    head.at.divideScalar(cameras.length);
    _ahead.setFromMatrixColumn(cameras[0].matrix, 2);
    // (looking straight up or down says nothing about the way you face)
    if (Math.hypot(_ahead.x, _ahead.z) > 0.2) {
      head.yaw = Math.atan2(_ahead.x, _ahead.z);
    }
    head.seen = true;
    if (headScale !== 1) {
      // Scaled here, not by the dolly, so that distances into the view (fog,
      // the size of points) stay in units
      for (const eye of [renderer.xr.getCamera(), ...cameras]) {
        const e = eye.matrix.elements;
        for (let i = 12; i < 15; i++) e[i] *= headScale;
        eye.userData.scaled = (eye.userData.scaled ?? new THREE.Matrix4()).copy(
          eye.matrix
        );
      }
    }
  }
  updateBlackout(delta);
}

function seatHead(matrix, view) {
  if (view.fresh || !seat.settled) {
    seat.at.copy(head.at);
    seat.yaw = head.yaw;
    seat.turned = 0;
    seat.settled = head.seen;
    view.fresh = false;
  }
  setHeadScale(UNITS_PER_METER);
  const e = matrix.elements;
  const yaw =
    Math.atan2(e[8], e[10]) + Math.PI + view.ahead + seat.turned - seat.yaw;
  cameraDolly.rotation.set(0, yaw, 0);
  cameraDolly.position
    .copy(seat.at)
    .multiplyScalar(-headScale)
    .applyQuaternion(cameraDolly.quaternion)
    .add(_eye);
  cameraDolly.updateMatrixWorld();
}

// The curtain, all round your head: the page's own can't be seen there
const blackout = new THREE.Mesh(
  // (inside out, so its sides face you)
  new THREE.BoxGeometry(8, 8, 8).scale(-1, 1, 1),
  new THREE.MeshBasicMaterial({
    color: 0x14100d,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  })
);
blackout.name = 'ride-blackout';
blackout.renderOrder = 2000;
blackout.frustumCulled = false;
blackout.visible = false;
blackout.userData.skipWaterReflection = true;
let shut = false;
let dark = 0;

function updateBlackout(delta) {
  const step = (delta * 1000) / (FADE * 0.9);
  dark = THREE.MathUtils.clamp(dark + (shut ? step : -step), 0, 1);
  blackout.material.opacity = dark;
  blackout.visible = dark > 0;
}

renderer?.xr?.addEventListener('sessionstart', () => {
  head.seen = seat.settled = false;
  dark = 0;
  camera.add(blackout);
  // (holding down the Meta button faces you forwards again)
  renderer.xr.getReferenceSpace()?.addEventListener?.('reset', () => {
    seat.settled = false;
  });
});
renderer?.xr?.addEventListener('sessionend', () => {
  camera.remove(blackout);
  setHeadScale(1);
});

/** What the headset's menu shows aboard, or null: {swap, leave, leaveText,
 *  skip, skipText}. */
export const rideMenu = () => ride?.view ?? null;

// The headset's buttons, aboard (input-manager.js)
hooks.rideControls = ({swap, act, turn}) => {
  if (!ride?.view || busy) return;
  if (turn) seat.turned -= turn * TURN_STEP;
  if (swap) ride.view.swap();
  if (act) ride.view.skip?.();
};
hooks.isRideFading = () => busy;

// What's near enough to get on (or play, or watch) now. They share one place on
// the screen, so only the nearest is on show: settleOffers picks it. It comes up
// quietly at the edge with its name, then folds down to a faint icon that stays while you're near
const offers = [];
let offered = null;
/** What there is to get on just here, for a headset: {text, board} or null. */
export const rideOffer = () => (busy ? null : offered);
hooks.boardOffer = () => rideOffer()?.board();
// Another takes its place only when it's this much nearer, so that the button
// doesn't change back and forth under your thumb
const NEARER = 0.75;
// How long it shows its name (longer the first time you ever meet its kind),
// before it's the icon alone, in seconds
const NAMED = 3;
const FIRST_NAMED = 7;
// You have to be away from it this long before it says its name afresh (s), so
// circling near its edge doesn't nag
const AWAY = 30;

// The kinds you've been offered before, kept on the device
const MET_KEY = 'chill_flight_offers_met';
let met = [];
try {
  const kept = JSON.parse(localStorage.getItem(MET_KEY));
  if (Array.isArray(kept)) met = kept;
} catch {
  // (none kept, or no storage)
}

function meet(kind) {
  if (met.includes(kind)) return;
  met.push(kind);
  try {
    localStorage.setItem(MET_KEY, JSON.stringify(met));
  } catch {
    // (no storage)
  }
}

/** The button that offers something to do. `kind` picks its icon
 *  (offer-icons.js). Returns {near, show(want, text, far, kind)}. */
export function offerButton(kind, board) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ride-offer';
  const name = document.createElement('span');
  const icon = document.createElement('i');
  button.append(name, icon);
  document.body.appendChild(button);
  keepTouches(button);
  button.addEventListener('click', board);
  const offer = {
    button,
    name,
    icon,
    board,
    kind,
    drawn: '', // the kind whose icon it has
    text: '',
    far: 0,
    near: false,
    named: NAMED,
    shown: 0, // for how long so far (s)
    away: 0, // since you were near (s)
  };
  offers.push(offer);
  return {
    /** Whether it's near enough, on show or not. */
    get near() {
      return offer.near;
    },
    /** `far` is how far off it is, in units. */
    show(want, text = offer.text, far = 0, kind = offer.kind) {
      offer.near = want;
      offer.text = text;
      offer.far = far;
      offer.kind = kind;
      // (gone at once, but only settleOffers brings one up)
      if (!want && offered === offer) present(null);
    },
  };
}

// It fades in and out (style.css), and can't be tapped on the way out
function present(offer) {
  offered?.button.classList.remove('on');
  offered = offer;
  if (!offer) return;
  if (!offer.shown) {
    offer.named = met.includes(offer.kind) ? NAMED : FIRST_NAMED;
  }
  offer.button.classList.add('on');
}

/** Shows the nearest offer; once per frame, after they've all been asked. */
export function settleOffers(delta) {
  for (const offer of offers) {
    if (offer.near) offer.away = 0;
    else if ((offer.away += delta) > AWAY) offer.shown = 0;
  }
  let best = offered;
  for (const offer of offers) {
    if (!offer.near || offer === offered) continue;
    const limit = best === offered && best ? best.far * NEARER : best?.far;
    if (!best || offer.far < limit) best = offer;
  }
  if (best !== offered) present(best);
  if (!best) return;
  const {button, name, icon} = best;
  if (name.textContent !== best.text) {
    name.textContent = best.text;
    button.setAttribute('aria-label', best.text);
  }
  if (best.drawn !== best.kind) {
    best.drawn = best.kind;
    icon.innerHTML = offerIcon(best.kind);
  }
  // (its name waits while you point at it)
  if (!button.matches(':hover, :focus-visible')) best.shown += delta;
  button.classList.toggle('folded', best.shown >= best.named);
  if (best.shown >= best.named) meet(best.kind);
}

// (warping somewhere from the map leaves the ride: minimap.js, movePlane)
hooks.leaveRide = getOff;

// flight-camera.js asks first: on a ride, the camera is the ride's
hooks.rideCamera = (delta) => {
  if (!ride) return false;
  // A game starting (tag, a race) needs you back at the controls now, and you
  // can't ski in a headset
  if ((state.isVRPresenting && !ride.view) || hooks.inGameMode?.()) {
    getOff();
    return false;
  }
  ride.camera(delta);
  looked = true;
  return true;
};
