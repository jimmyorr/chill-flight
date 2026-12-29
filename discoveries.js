// --- DISCOVERIES ---
// Plays the hidden finds (finds.js has the kinds, finds-logic.js the
// rules), unless ?explore=0. Each day's world hides a dozen or so out in the
// country; their models show as you come within a few km, and flying (or
// driving) close enough finds one: a chime, a toast, and it's in the
// Logbook (logbook-screen.js) and on the map (minimap.js). The cabin's
// chimney smokes and the hot spring steams, so they can be spotted.
// People at the airports pass on rumours of finds near them (jobs.js asks
// talkAbout when you land) and react when you come back having found one.
import * as THREE from 'three';
import {log} from './logger.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {state} from './state.js';
import {scene} from './scene.js';
import {planeGroup} from './airplane.js';
import {getCameraWorldPosition} from './sky.js';
import {sampleGround} from './terrain-geometry.js';
import {WATER_LEVEL} from './constants.js';
import {Achievements} from './achievements.js';
import {playChime} from './sfx-events.js';
import {notificationHaptic} from './haptics.js';
import {propPuffs} from './particles.js';
import {hooks} from './hooks.js';
import {t, NO_SPACES} from './i18n.js';
import {FIND_KINDS} from './finds.js';
import {buildFindModel} from './find-models.js';
import {fill} from './jobs-logic.js';
import {legendOf} from './fishing-logic.js';
import {isDialogOpen} from './dialog.js';
import {
  EXPLORE,
  RUMOUR_TIP,
  discover,
  findSites,
  isFound,
  kindOf,
  newLog,
  spotted,
  talk,
  validLog,
} from './finds-logic.js';

export {EXPLORE};
const LOG_KEY = 'chill_flight_logbook';
// Your photos of today's finds (photo-mode.js), by site, for the Logbook
// (photo-album.js keeps every photo)
const PHOTOS_KEY = 'chill_flight_photos';
// How big a find is for a photo (world units round its middle), at
// MODEL_SCALE
const PHOTO_RADIUS = 20;
// Models show within SHOW_RANGE (world units) of the camera and hide past
// HIDE_RANGE, MODEL_SCALE times their size in find-models.js
const SHOW_RANGE = 6000;
const HIDE_RANGE = 6500;
const MODEL_SCALE = 2;
// Smoke and steam rise from those within SMOKE_RANGE, a puff every
// SMOKE_EVERY seconds from each spot
const SMOKE_RANGE = 4000;
const SMOKE_EVERY = 0.3;
// Seconds between looks for a find in range
const LOOK_EVERY = 0.25;
const SMOKE = new THREE.Color(0.72, 0.72, 0.74);
const STEAM = new THREE.Color(0.97, 0.98, 1);

// This world's finds, and the logbook
export const sites = EXPLORE ? findSites() : [];
const seed = ChillFlightLogic.WORLD_SEED;
export let findLog = newLog(seed);

function load() {
  try {
    return JSON.parse(localStorage.getItem(LOG_KEY));
  } catch {
    return null; // nothing saved, or storage unavailable
  }
}
function save() {
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(findLog));
  } catch {
    /* storage unavailable: it lasts this visit */
  }
}
// ?logbook=reset starts over, as if you'd never found anything
if (EXPLORE && ChillFlightLogic.urlParams?.get('logbook') !== 'reset') {
  findLog = validLog(load(), seed, sites);
}

let photos = {seed, sites: {}};
function loadPhotos() {
  try {
    const saved = JSON.parse(localStorage.getItem(PHOTOS_KEY));
    if (!saved || typeof saved !== 'object') return;
    if (saved.seed !== seed || !saved.sites) return;
    if (typeof saved.sites !== 'object') return;
    photos = {seed, sites: saved.sites};
  } catch {
    /* nothing saved, or storage unavailable */
  }
}
function savePhotos() {
  try {
    localStorage.setItem(PHOTOS_KEY, JSON.stringify(photos));
  } catch {
    /* storage full or unavailable: they last this visit */
  }
}
if (EXPLORE && ChillFlightLogic.urlParams?.get('logbook') !== 'reset') {
  loadPhotos();
}
// Your photo of today's site i, or null
export function photoOf(i) {
  return photos.sites[i] || null;
}

function setLog(next) {
  if (next === findLog) return;
  findLog = next;
  save();
  hooks.onFindLog?.();
}

// --- MODELS ---
const models = new Map(); // site index → group
const _ground = {height: 0, slopeX: 0, slopeZ: 0};
const _p = new THREE.Vector3();

function modelFor(s) {
  let g = models.get(s.i);
  if (g) return g;
  const kind = kindOf(s.kind);
  g = buildFindModel(kind?.model);
  // In the water, at its surface; on land, a little into the ground
  const y =
    kind?.where === 'water'
      ? WATER_LEVEL
      : sampleGround(s.x, s.z, _ground).height - 0.3;
  g.position.set(s.x, y, s.z);
  g.scale.setScalar(MODEL_SCALE);
  // Turned its own way (the same every visit)
  g.rotation.y = (s.i * 2.399 + s.x * 0.001) % (Math.PI * 2);
  g.userData.smokeDue = 0;
  scene.add(g);
  g.updateMatrixWorld(true);
  // Drape terrain-conforming meshes (like the crop circle) onto the real
  // ground height at each vertex so they never clip into or float off hills
  g.traverse((obj) => {
    if (!obj.isMesh || !obj.userData.conformToGround) return;
    const pos = obj.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const baseY = pos.getY(i);
      _p.set(pos.getX(i), 0, pos.getZ(i)).applyMatrix4(obj.matrixWorld);
      const gy = sampleGround(_p.x, _p.z, _ground).height;
      pos.setY(i, (gy - y) / MODEL_SCALE + baseY);
    }
    pos.needsUpdate = true;
    obj.geometry.computeVertexNormals();
    obj.geometry.computeBoundingBox();
    obj.geometry.computeBoundingSphere();
  });
  models.set(s.i, g);
  return g;
}

function puff(g, delta) {
  const spots = g.userData.smoke;
  if (!spots) return;
  g.userData.smokeDue -= delta;
  if (g.userData.smokeDue > 0) return;
  g.userData.smokeDue = SMOKE_EVERY;
  for (const spot of spots) {
    _p.set(spot.x, spot.y, spot.z);
    g.localToWorld(_p);
    const steam = spot.kind === 'steam';
    propPuffs(
      _p.x,
      _p.y,
      _p.z,
      steam ? 2.5 : 0.4,
      0.5,
      steam ? STEAM : SMOKE,
      1,
      steam ? 5 : 3.5,
      steam ? 2.5 : 4
    );
  }
}

// --- FINDING ---
let lookDue = 0;
// The "take its photo" tip shows once ever, at the first find you come
// near: after that, finds are spotted by eye, rumours and the map
const PHOTO_TIP_KEY = 'chill_flight_photo_tip_shown';
let photoTipShown = (() => {
  try {
    return localStorage.getItem(PHOTO_TIP_KEY) === '1';
  } catch {
    return false;
  }
})();
// The first rumour's map tip: a toast once they've finished talking
let tipDue = false;

function found(s, photo = null) {
  const kind = kindOf(s.kind);
  if (photo) {
    photos.sites[s.i] = photo;
    savePhotos();
  }
  const wasRumour = findLog.rumour?.site === s.i;
  setLog(discover(findLog, s));
  // One toast, short enough not to be cut off; the Logbook (People
  // screen) lists it
  Achievements.toast({
    emoji: kind?.emoji || '✨',
    label: wasRumour ? t('RUMOR FOUND') : t('NEW LOGBOOK ENTRY'),
    title: kind ? t(kind.name) : '',
  });
  playChime();
  notificationHaptic('SUCCESS');
  log.info(`[Finds] Found ${s.kind} at ${s.x}, ${s.z}`);
}

export function updateDiscoveries(delta) {
  if (!EXPLORE || !planeGroup) return;
  // Models show round the camera (also in the free camera, paused)
  const {x: cx, z: cz} = getCameraWorldPosition();
  for (const s of sites) {
    const d = Math.hypot(s.x - cx, s.z - cz);
    let g = models.get(s.i);
    if (d < SHOW_RANGE) g = modelFor(s);
    if (!g) continue;
    if (d > HIDE_RANGE) g.visible = false;
    else if (d < SHOW_RANGE) g.visible = true;
    if (g.visible && d < SMOKE_RANGE && !state.isPaused) puff(g, delta);
  }
  if (state.isPaused) return;
  if (tipDue && !isDialogOpen()) {
    tipDue = false;
    Achievements.toast({
      emoji: '💬',
      label: t('NEW RUMOR'),
      title: t(RUMOUR_TIP),
    });
  }
  lookDue -= delta;
  if (lookDue > 0) return;
  lookDue = LOOK_EVERY;
  const {x, y, z} = planeGroup.position;
  // Close to one you haven't photographed, the first time ever (and not if
  // you've photographed one already): a nudge to take its picture
  if (photoTipShown || Object.keys(photos.sites).length) return;
  // Not while flying together: it waits for a solo flight
  if (hooks.inRoom?.()) return;
  const s = spotted(findLog, sites, x, y, z);
  if (s) {
    photoTipShown = true;
    try {
      localStorage.setItem(PHOTO_TIP_KEY, '1');
    } catch {
      /* storage unavailable: it shows again next visit */
    }
    Achievements.toast({
      emoji: '📷',
      label: t('SOMETHING NEARBY'),
      title: t('Take its photo'),
    });
  }
}

// --- PHOTOS ---
// What photo mode (photo-mode.js) can log from around (x, z): today's
// finds not yet found, as {site, x, y, z, radius} (y their middle)
export function photoTargets(x, z, reach) {
  if (!EXPLORE) return [];
  const out = [];
  for (const s of sites) {
    if (isFound(findLog, s.i)) continue;
    if (Math.abs(s.x - x) > reach || Math.abs(s.z - z) > reach) continue;
    const g = modelFor(s);
    out.push({
      site: s.i,
      x: s.x,
      y: g.position.y + PHOTO_RADIUS * 0.5,
      z: s.z,
      radius: PHOTO_RADIUS,
    });
  }
  return out;
}
// A photo (a small JPEG data URL, or null) logged site i
export function photographed(i, photo) {
  const s = sites[i];
  if (!s) return;
  // Shutterbug counts finds logged by a photo
  if (!isFound(findLog, s.i)) {
    found(s, photo);
    Achievements.addProgress('shutterbug');
  } else Achievements.unlock('shutterbug');
}

// --- RUMOURS ---
// What `person` says about finds, landing at the airport named field:
// their lines in the player's language (jobs.js adds them to what they
// say). Telling a rumour, or hearing about one you found, is saved.
export function talkAbout(person, field) {
  const said = talkOfFinds(person, field);
  if (said.length || !EXPLORE || !person) return said;
  // Nothing on finds: once a visit someone may know what's biting
  if (toldOfLegend || params.get('fishing') === '0') return said;
  if (Math.random() > 0.5) return said;
  toldOfLegend = true;
  return [t(legendOf(ChillFlightLogic.WORLD_SEED || 1).rumour)];
}
let toldOfLegend = false;
const params = new URLSearchParams(window.location.search);

function talkOfFinds(person, field) {
  if (!EXPLORE || !person) return [];
  const airport = ChillFlightLogic.AIRPORTS.find((a) => a.name === field);
  if (!airport) return [];
  const said = talk(findLog, sites, person, airport);
  setLog(said.log);
  if (said.tip) tipDue = true;
  if (said.lines.length) log.info(`[Finds] ${person.name} talked about finds`);
  const say = ({text, words}) =>
    fill(t(text), {
      ...(words.dir ? {dir: t(words.dir)} : {}),
      ...(words.partner ? {partner: t(words.partner)} : {}),
      name: t(person.name),
    });
  const out = said.lines.map(say);
  // "Did you hear? A fisherman told me..." in one box
  if (said.segue && out.length) {
    out[0] = say(said.segue) + (NO_SPACES ? '' : ' ') + out[0];
  }
  return out;
}

// --- ON THE MAP ---
// Draws today's finds and the rumour's circle onto the map's canvas (ctx),
// whose view starts at world (vMinX, vMinZ) with upp world units a pixel,
// screenW x screenH pixels; names too when zoomed in (full)
export function drawFinds(ctx, vMinX, vMinZ, upp, screenW, screenH, ui, full) {
  if (!EXPLORE) return;
  const r = findLog.rumour;
  if (r && !isFound(findLog, r.site)) {
    const cx = (r.x - vMinX) / upp;
    const cz = (r.z - vMinZ) / upp;
    const rad = Math.max(10 * ui, r.r / upp);
    ctx.save();
    ctx.setLineDash([6 * ui, 5 * ui]);
    ctx.lineWidth = 2 * ui;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.7)';
    ctx.shadowBlur = 4;
    ctx.beginPath();
    ctx.arc(cx, cz, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${Math.round(18 * ui)}px Inter, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', cx, cz);
    ctx.restore();
  }
  for (const s of foundToday()) {
    const kind = kindOf(s.kind);
    const px = (s.x - vMinX) / upp;
    const pz = (s.z - vMinZ) / upp;
    if (px < -40 || px > screenW + 40 || pz < -40 || pz > screenH + 40) {
      continue;
    }
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = 6;
    ctx.fillStyle = 'rgba(20, 28, 38, 0.85)';
    ctx.strokeStyle = '#ffe082';
    ctx.lineWidth = 1.5 * ui;
    ctx.beginPath();
    ctx.arc(px, pz, (full ? 11 : 8) * ui, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.font = `${Math.round((full ? 12 : 9) * ui)}px -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(kind?.emoji || '✨', px, pz + 0.5 * ui);
    if (full && kind) {
      ctx.fillStyle = '#ffe082';
      ctx.shadowBlur = 4;
      ctx.font = `600 ${Math.round(11 * ui)}px Inter, -apple-system, sans-serif`;
      ctx.fillText(t(kind.name), px, pz + 19 * ui);
    }
    ctx.restore();
  }
}

// Today's finds and the kinds, for the Logbook and the map
export function foundToday() {
  return findLog.found.map((i) => sites[i]).filter(Boolean);
}
export {FIND_KINDS};

if (EXPLORE) {
  log.info(
    `[Finds] ${sites.length} finds in this world, ${findLog.found.length} found`
  );
}
