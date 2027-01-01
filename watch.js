// --- WATCHING THE NIGHT'S EVENT ---
// Fly near tonight's fireworks (fireworks.js) or lantern festival
// (lanterns.js) and a button offers a bench on a little lookout, a short way
// off with a clear view over it (viewpoint-logic.js finds the spot). As on
// the train and the ferry, drag to look about; the other button goes to a
// second spot round the other side. ?watch=1 starts there.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {state} from './state.js';
import {scene} from './scene.js';
import {WATER_LEVEL} from './constants.js';
import {planeGroup} from './airplane.js';
import {getElevation} from './terrain-geometry.js';
import {drawnGroundHeight, isGroundDrawn} from './terrain-chunks.js';
import {forEachPropNear} from './breakables.js';
import {t} from './i18n.js';
import {log} from './logger.js';
import {uiImpactHaptic} from './haptics.js';
import {
  activeFireworkShow,
  fireworksUp,
  getFireworkThump,
  tonightFireworkVenues,
} from './fireworks.js';
import {lanternSite, lanternsUp} from './lanterns.js';
import {viewSpots} from './viewpoint-logic.js';
import {nextNight} from './night-calendar.js';
import {
  DAY_CYCLE_MS,
  SHOW_START_SEC,
  nightClockState,
} from './fireworks-logic.js';
import {LANTERNS} from './lantern-logic.js';
import {LOOKOUT, lookoutModel} from './lookout-model.js';
import {seatView, tall} from './seat-view.js';
import {
  backToVehicle,
  behindCurtain,
  bringVehicle,
  canRide,
  getOff,
  getOn,
  isFading,
  lookFrom,
  offerButton,
  setFov,
} from './ride.js';

// The offer shows this near the place (units), and goes this far
const OFFER = 2600;
const FORGET = 3000;
const FOV = {WIDE: 62, TALL: 76};
// How far up over the place you look at first (units): the fireworks burst
// higher than the lanterns start
const OVER = {fireworks: 300, lanterns: 85};
// Chosen from the Activities screen, a show begins here (seconds from
// midnight): as the first shell goes up, and with some lanterns up already
const BEGIN = {fireworks: SHOW_START_SEC - 2, lanterns: LANTERNS.START + 30};

let seated = false;
let place = null; // {kind, x, y, z, name}
let spots = [];
let spot = 0;
let lookout = null;
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _p = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);

const params = new URLSearchParams(window.location.search);
const startThere = params.get('watch') === '1';
const running = ChillFlightLogic.SHOW_OBJECTS !== false;
if (running) {
  // (its light is painted on, as in the train's room, train-ride.js)
  lookout = new THREE.Mesh(
    lookoutModel(),
    new THREE.MeshBasicMaterial({vertexColors: true, fog: false})
  );
  lookout.name = 'lookout';
  lookout.matrixAutoUpdate = false;
  lookout.visible = false;
  lookout.userData.rail = true; // (drawn once while loading: train.js)
  lookout.userData.skipWaterReflection = true;
  scene.add(lookout);
}

// What's on now, if anything: {kind, x, y, z, name}
const now = {kind: '', x: 0, y: 0, z: 0, name: ''};
function onNow() {
  let kind = null;
  let site = null;
  if (fireworksUp()) {
    kind = 'fireworks';
    // (or one set off by hand, in tests)
    site =
      nearest(tonightFireworkVenues().venues) ?? activeFireworkShow()?.site;
  } else if (lanternsUp()) {
    kind = 'lanterns';
    site = lanternSite();
  }
  if (!site) return null;
  const {x, z, name} = site;
  return Object.assign(now, {kind, x, z, name, y: site.y ?? WATER_LEVEL});
}
/** Whether there are ever such shows this time (not with ?fireworks=0, say). */
export const canWatch = (kind) =>
  running &&
  (kind === 'fireworks'
    ? ChillFlightLogic.FIREWORKS_PARAM
    : ChillFlightLogic.LANTERNS_PARAM) !== false &&
  ChillFlightLogic.TRAFFIC_PARAM !== false;

// The next night of that kind, yours alone while you watch it
function startNight(kind) {
  const {nightIndex} = nightClockState(state.worldClockNow || Date.now());
  const midnight = nextNight(nightIndex, kind) * DAY_CYCLE_MS;
  const clock = midnight + BEGIN[kind] * 1000;
  state.show = {clock, waiting: true};
  state.worldClockNow = clock;
  const site =
    kind === 'fireworks'
      ? nearest(tonightFireworkVenues().venues)
      : lanternSite();
  if (!site) return null;
  const {x, z, name} = site;
  return {kind, x, z, name, y: site.y ?? WATER_LEVEL};
}
function nearest(venues) {
  const at = planeGroup.position;
  let best = null;
  let least = Infinity;
  for (const v of venues) {
    const d = Math.hypot(v.x - at.x, v.z - at.z);
    if (d < least) [best, least] = [v, d];
  }
  return best;
}

const offer = offerButton('lanterns', () => sitDown());
const view = seatView({
  pitch: [-0.8, 1.2],
  leave: () => getUp(),
  swap() {
    uiImpactHaptic('LIGHT');
    behindCurtain(() => seated && settle(spot + 1), landReady);
  },
});

// To a spot, facing the place
function settle(which) {
  spot = which % spots.length;
  const at = spots[spot];
  // (from where it was found, not from where the trees moved it to last time)
  at.found ??= {x: at.x, y: at.y, z: at.z};
  Object.assign(at, at.found);
  aim(at);
  at.ready = false;
}
function aim(at) {
  at.yaw = Math.atan2(place.x - at.x, place.z - at.z);
  const far = Math.hypot(place.x - at.x, place.z - at.z);
  view.face(0, Math.atan2(place.y + OVER[place.kind] - at.y, far) * 0.75);
}
// Roads, the railway and airfields aren't for benches
const inTheWay = (x, z) =>
  ChillFlightLogic.roadDistance(x, z) < 45 ||
  ChillFlightLogic.railDistance(x, z) < 45 ||
  ChillFlightLogic.isOnAirport(x, z, 40);

// How much stands between you and the view. Something tall off to the side
// frames it, so only what's near the middle counts.
const SIGHT = 180;
function blocked(at) {
  let n = 0;
  const sin = Math.sin(at.yaw);
  const cos = Math.cos(at.yaw);
  const eye = at.y + 4;
  forEachPropNear(
    at.x + (sin * SIGHT) / 2,
    at.z + (cos * SIGHT) / 2,
    SIGHT / 2,
    (px, pz, r, base, top) => {
      const ahead = (px - at.x) * sin + (pz - at.z) * cos;
      const aside = Math.abs((px - at.x) * cos - (pz - at.z) * sin);
      if (ahead < 5 || aside > 8 + r + ahead * 0.14) return;
      n += Math.max(0, Math.min(1, ((top - eye) / ahead) * 5));
    }
  );
  forEachPropNear(at.x, at.z, 9, () => (n += 3));
  return n;
}

// The curtain waits for the land there; then, if trees are in the way, a few
// steps to the side or nearer may be better
const landReady = () => {
  const at = spots[spot];
  if (!seated || !at) return true;
  if (!isGroundDrawn(at.x, at.z)) return false;
  if (at.ready) return true;
  let side = Math.cos(at.yaw);
  let across = -Math.sin(at.yaw);
  let best = null;
  for (const ahead of [0, 40, 80, 120]) {
    for (const step of [0, 24, -24, 48, -48, 72, -72, 96, -96]) {
      const x = at.x + side * step - across * ahead;
      const z = at.z + across * step + side * ahead;
      const y = getElevation(x, z);
      if (y < WATER_LEVEL + 3 || Math.abs(y - at.y) > 9) continue;
      if (inTheWay(x, z)) continue;
      const moved = Math.hypot(step, ahead);
      const worse = blocked({...at, x, z, y}) + moved / 120;
      if (!best || worse < best.worse) best = {x, z, y, worse};
    }
  }
  if (best) {
    Object.assign(at, {x: best.x, y: best.y, z: best.z});
    aim(at);
    side = Math.cos(at.yaw);
    across = -Math.sin(at.yaw);
  }
  // Its floor clears the ground all round, and the tall grass
  let y = -Infinity;
  for (const [dx, dz] of LOOKOUT.CORNERS) {
    const x = at.x + side * dx + Math.sin(at.yaw) * dz;
    const z = at.z + across * dx + Math.cos(at.yaw) * dz;
    y = Math.max(y, drawnGroundHeight(x, z));
  }
  at.y = y + 2.4;
  at.ready = true;
  return true;
};

/** Sits you down by what's on now, or by a show of that kind (fireworks,
 *  lanterns), on a night of its own. */
export function sitDown(kind = null) {
  if (!running || (!kind && !onNow()) || !canRide()) return;
  const on = {...now}; // (onNow's own is written over as you wait)
  offer.show(false);
  uiImpactHaptic('LIGHT');
  behindCurtain(() => {
    if (!canRide()) return;
    place = kind ? startNight(kind) : on;
    spots = place ? viewSpots(place, getElevation, inTheWay, WATER_LEVEL) : [];
    if (!spots.length) {
      state.show = null;
      return;
    }
    seated = true;
    getOn({kind: 'watch', camera: watch, stepOff: getUp, view}, gotUp);
    settle(0);
    lookout.visible = true;
    view.open(t('Back to flying'));
    log.info(
      `[Watch] ${place.kind}, ${place.name}: X = ${spots[0].x | 0}, Z = ${spots[0].z | 0}`
    );
  }, landReady);
}

function gotUp() {
  seated = false;
  state.show = null;
  lookout.visible = false;
  view.close();
  log.info('[Watch] Off again');
}

function getUp() {
  if (!seated) return;
  behindCurtain(() => {
    if (!seated) return;
    const at = spots[spot];
    getOff();
    // Over the bench, towards what you were watching, clear of the land
    const dx = Math.sin(at.yaw);
    const dz = Math.cos(at.yaw);
    let y = -Infinity;
    for (let d = 0; d <= 1500; d += 75) {
      y = Math.max(y, getElevation(at.x + dx * d, at.z + dz * d));
    }
    backToVehicle({
      x: at.x,
      y: Math.max(y, WATER_LEVEL) + 90,
      z: at.z,
      yaw: Math.atan2(-dx, -dz),
    });
  });
}

let asked = false;
let look = 0;

/** Shows or hides the offer; called once per frame while flying. */
export function updateWatch(delta) {
  if (!running || seated) return;
  if (offer.near && !canRide()) offer.show(false);
  // (a few times a second is plenty)
  look -= delta;
  if (look > 0) return;
  look = 0.25;
  const on = onNow();
  if (!on) {
    offer.show(false);
    return;
  }
  const can = canRide() && !isFading();
  if (startThere && can && !asked) {
    asked = true;
    sitDown();
    return;
  }
  const {x, z} = planeGroup.position;
  const far = Math.hypot(on.x - x, on.z - z);
  offer.show(
    can && far < (offer.near ? FORGET : OFFER),
    on.kind === 'fireworks'
      ? t('Watch the fireworks')
      : t('Watch the lanterns'),
    far,
    on.kind
  );
}

const reducedMotion =
  typeof window !== 'undefined' &&
  Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
const _thumpView = {yaw: 0, pitch: 0};

let time = 0;
function watch(delta) {
  time += delta;
  view.update(delta);
  const at = spots[spot];
  if (state.show && at.ready) state.show.waiting = false;
  _q.setFromEuler(_e.set(0, at.yaw, 0));
  lookout.matrix.compose(_p.set(at.x, at.y, at.z), _q, _one);
  lookout.matrixWorldNeedsUpdate = true;
  // (you do your own breathing in a headset)
  const breath = state.isVRPresenting ? 0 : Math.sin(time * 1.3) * 0.02;
  const {x, y, z} = LOOKOUT.EYE;
  const allowThump =
    place?.kind === 'fireworks' && !state.isVRPresenting && !reducedMotion;
  if (allowThump) {
    const thump = getFireworkThump();
    _thumpView.yaw = view.yaw;
    _thumpView.pitch = view.pitch + thump.strength * 0.0045;
    lookFrom(
      lookout.matrix,
      x,
      y + breath - thump.strength * 0.055,
      z,
      _thumpView,
      thump.roll
    );
  } else {
    lookFrom(lookout.matrix, x, y + breath, z, view);
  }
  setFov(tall() ? FOV.TALL : FOV.WIDE);
  bringVehicle(at.x, at.y, at.z, at.yaw + Math.PI);
}

/** Whether you're watching (for tests and scripts), and where from. */
export const isWatching = () => seated;
export const __watch = {view, spots: () => spots, place: () => place};
