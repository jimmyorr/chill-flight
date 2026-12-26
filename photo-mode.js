// --- PHOTO MODE ---
// The camera in the quick (caret) menu: time holds still for your
// vehicle (the world keeps moving: water, clouds, birds) while a camera
// floats free round it, on a leash, to frame a shot. Twin sticks on a
// phone: the left one moves, the right one looks; ▲ ▼ rise and sink, + −
// zoom (a pinch too); the round button takes the photo. On a keyboard:
// WASD or the arrows move, Q and E sink and rise, a mouse drag looks, the
// wheel zooms, Space or Enter takes the photo, Esc leaves. A photo that
// shows one of today's finds well (photo-logic.js) logs it, with the photo,
// in the Logbook (discoveries.js); one that doesn't says why.
import {state} from './state.js';
import {camera, renderer} from './sky.js';
import {planeGroup} from './airplane.js';
import {getElevation} from './terrain-geometry.js';
import {WATER_LEVEL} from './constants.js';
import {hooks} from './hooks.js';
import {LANG, t} from './i18n.js';
import {log} from './logger.js';
import {playShutter} from './sfx-events.js';
import {uiImpactHaptic} from './haptics.js';
import {collapseQuickMenu} from './game-ui.js';
import {photoTargets, photographed} from './discoveries.js';
import {addPhoto} from './photo-album.js';
import {FOV, MAX_DISTANCE, bestShot, stepCamera} from './photo-logic.js';

// How far a stick's knob travels (pixels) for full deflection
const STICK_REACH = 46;
// A mouse or one-finger drag on the view: radians a pixel
const DRAG_TURN = 0.004;
// Zoom buttons: degrees of field of view a second
const ZOOM_RATE = 30;
// The photo kept for the Logbook: this wide (pixels), as a JPEG
const THUMB_WIDTH = 360;
// The album's copy (photo-album.js): bigger, to look at on its own
const ALBUM_WIDTH = 640;
const THUMB_QUALITY = 0.72;

let active = false;
let cam = null;
let fov = FOV.START;
let savedFov = null;
const input = {move: {x: 0, y: 0}, look: {x: 0, y: 0}, climb: 0, zoom: 0};
const held = new Set(); // keys held
let shotDue = false;

const ground = (x, z) => {
  try {
    return Math.max(getElevation(x, z), WATER_LEVEL);
  } catch {
    return WATER_LEVEL;
  }
};

// --- THE OVERLAY ---
const root = document.createElement('div');
root.id = 'photo-mode';
root.hidden = true;
root.innerHTML = `
  <div class="photo-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
  <div class="photo-flash" aria-hidden="true"></div>
  <button type="button" class="photo-close"></button>
  <div class="photo-hint" aria-live="polite"></div>
  <div class="photo-stick photo-move" data-stick="move"><div class="photo-knob"></div></div>
  <div class="photo-stick photo-look" data-stick="look"><div class="photo-knob"></div></div>
  <div class="photo-buttons photo-climb">
    <button type="button" data-climb="1">▲</button>
    <button type="button" data-climb="-1">▼</button>
  </div>
  <div class="photo-buttons photo-zoom">
    <button type="button" data-zoom="-1">+</button>
    <button type="button" data-zoom="1">−</button>
  </div>
  <button type="button" class="photo-shutter"></button>
  <label class="photo-time">
    <input type="range" class="photo-time-range" min="0" max="1" step="0.001" />
    <span class="photo-time-val"></span>
  </label>
`;
document.body.appendChild(root);
const closeBtn = root.querySelector('.photo-close');
const shutterBtn = root.querySelector('.photo-shutter');
const hint = root.querySelector('.photo-hint');
const flash = root.querySelector('.photo-flash');
const timeRange = root.querySelector('.photo-time-range');
const timeVal = root.querySelector('.photo-time-val');

function label() {
  closeBtn.textContent = '✕';
  closeBtn.setAttribute('aria-label', t('Leave photo mode'));
  closeBtn.title = t('Leave photo mode');
  shutterBtn.setAttribute('aria-label', t('Take photo'));
  shutterBtn.title = t('Take photo');
  root.querySelector('[data-climb="1"]').setAttribute('aria-label', t('Rise'));
  root.querySelector('[data-climb="-1"]').setAttribute('aria-label', t('Sink'));
  root
    .querySelector('[data-zoom="-1"]')
    .setAttribute('aria-label', t('Zoom in'));
  root
    .querySelector('[data-zoom="1"]')
    .setAttribute('aria-label', t('Zoom out'));
  timeRange.setAttribute('aria-label', t('Time of day'));
}

// --- TIME SLIDER ---
// Lights the shot: drags the sun anywhere round the day (warped time of
// day, 0 midnight, 0.5 noon), over the pause menu's pick or the live sky,
// until photo mode is left
const timeFormat = new Intl.DateTimeFormat(LANG, {
  hour: 'numeric',
  minute: '2-digit',
});
function showTime(tod) {
  const minutes = Math.round(tod * 24 * 60) % (24 * 60);
  timeVal.textContent = timeFormat.format(
    new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60)
  );
}
timeRange.addEventListener('input', () => {
  state.photoTimeOfDay = parseFloat(timeRange.value);
  state.snapEnvironment = true;
  showTime(state.photoTimeOfDay);
});
// Arrow keys move the camera, not the slider
timeRange.addEventListener('change', () => timeRange.blur());
timeRange.addEventListener('keydown', (e) => e.preventDefault());

let hintTimer = 0;
let toldLeash = false;
function say(text, ms = 2600) {
  hint.textContent = text;
  hint.classList.add('show');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => hint.classList.remove('show'), ms);
}

// Nothing in photo mode reaches the flight controls (input-manager.js
// listens on the document and window, so stopping here keeps it out)
for (const type of [
  'touchstart',
  'touchmove',
  'touchend',
  'touchcancel',
  'mousedown',
  'mousemove',
  'mouseup',
  'click',
  'dblclick',
]) {
  root.addEventListener(type, (e) => e.stopPropagation());
}
root.addEventListener('contextmenu', (e) => e.preventDefault());

// --- STICKS ---
// Each stick follows the pointer that came down on it
for (const el of root.querySelectorAll('.photo-stick')) {
  const knob = el.querySelector('.photo-knob');
  const which = el.dataset.stick;
  let id = null;
  const moveTo = (e) => {
    const r = el.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > STICK_REACH) {
      dx *= STICK_REACH / d;
      dy *= STICK_REACH / d;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    input[which].x = dx / STICK_REACH;
    input[which].y = -dy / STICK_REACH;
  };
  const release = () => {
    id = null;
    knob.style.transform = '';
    input[which].x = 0;
    input[which].y = 0;
  };
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    id = e.pointerId;
    el.setPointerCapture?.(id);
    moveTo(e);
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId === id) moveTo(e);
  });
  el.addEventListener('pointerup', (e) => e.pointerId === id && release());
  el.addEventListener('pointercancel', (e) => e.pointerId === id && release());
}

// Hold-to-act buttons: rise and sink, zoom in and out
function holdButton(btn, start, stop) {
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    btn.setPointerCapture?.(e.pointerId);
    start();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    btn.addEventListener(type, stop);
  }
}
for (const btn of root.querySelectorAll('[data-climb]')) {
  const dir = Number(btn.dataset.climb);
  holdButton(
    btn,
    () => (input.climb = dir),
    () => (input.climb = 0)
  );
}
for (const btn of root.querySelectorAll('[data-zoom]')) {
  const dir = Number(btn.dataset.zoom);
  holdButton(
    btn,
    () => (input.zoom = dir),
    () => (input.zoom = 0)
  );
}

// --- DRAGGING AND PINCHING THE VIEW ---
// One pointer on the view (not a control) drags the look; two pinch zoom
const onView = new Map(); // pointerId -> {x, y}
let pinchFrom = null;
root.addEventListener('pointerdown', (e) => {
  if (e.target !== root && !e.target.classList?.contains('photo-frame')) return;
  onView.set(e.pointerId, {x: e.clientX, y: e.clientY});
  root.setPointerCapture?.(e.pointerId);
  if (onView.size === 2) {
    const [a, b] = [...onView.values()];
    pinchFrom = {distance: Math.hypot(a.x - b.x, a.y - b.y), fov};
  }
});
root.addEventListener('pointermove', (e) => {
  const was = onView.get(e.pointerId);
  if (!was || !cam) return;
  const now = {x: e.clientX, y: e.clientY};
  onView.set(e.pointerId, now);
  if (onView.size >= 2 && pinchFrom) {
    const [a, b] = [...onView.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d > 10) setFov((pinchFrom.fov * pinchFrom.distance) / d);
    return;
  }
  // Dragging the world: it moves with your finger
  const turn = DRAG_TURN * (fov / FOV.START);
  cam.yaw += (now.x - was.x) * turn;
  cam.pitch += (now.y - was.y) * turn;
});
const dropView = (e) => {
  onView.delete(e.pointerId);
  if (onView.size < 2) pinchFrom = null;
};
root.addEventListener('pointerup', dropView);
root.addEventListener('pointercancel', dropView);
root.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    e.stopPropagation();
    setFov(fov * Math.exp(Math.max(-50, Math.min(50, e.deltaY)) * 0.004));
  },
  {passive: false}
);

function setFov(v) {
  fov = Math.max(FOV.MIN, Math.min(FOV.MAX, v));
}

// --- KEYS ---
// While in photo mode the keys are photo mode's, before anything else
// (capture), so V doesn't swap the plane or Z go zen
const KEY_MOVE = {
  KeyW: ['move', 'y', 1],
  ArrowUp: ['move', 'y', 1],
  KeyS: ['move', 'y', -1],
  ArrowDown: ['move', 'y', -1],
  KeyA: ['move', 'x', -1],
  ArrowLeft: ['move', 'x', -1],
  KeyD: ['move', 'x', 1],
  ArrowRight: ['move', 'x', 1],
};
function keyInput() {
  const move = {x: 0, y: 0};
  for (const code of held) {
    const k = KEY_MOVE[code];
    if (k) move[k[1]] += k[2];
  }
  const climb = (held.has('KeyE') ? 1 : 0) - (held.has('KeyQ') ? 1 : 0);
  return {move, climb};
}
window.addEventListener(
  'keydown',
  (e) => {
    if (!active) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.key === 'Escape') leave();
    else if (e.code === 'Space' || e.key === 'Enter') takePhoto();
    else if (e.key === '+' || e.key === '=') setFov(fov - 5);
    else if (e.key === '-') setFov(fov + 5);
    else held.add(e.code);
  },
  {capture: true}
);
window.addEventListener(
  'keyup',
  (e) => {
    if (!active) return;
    held.delete(e.code);
    e.stopImmediatePropagation();
  },
  {capture: true}
);
window.addEventListener('blur', () => held.clear());

// --- IN AND OUT ---
export function isPhotoMode() {
  return active;
}

export function enter() {
  if (active || !planeGroup || state.isVRPresenting) return;
  if (state.isPaused || state.riding) return;
  active = true;
  state.photoMode = true;
  label();
  // From where the camera is, looking the way it looks, without its roll
  camera.updateMatrixWorld();
  const p = camera.getWorldPosition(camera.position.clone());
  const dir = camera.getWorldDirection(p.clone());
  cam = {
    x: p.x,
    y: p.y,
    z: p.z,
    yaw: Math.atan2(-dir.x, -dir.z),
    pitch: Math.asin(Math.max(-1, Math.min(1, dir.y))),
  };
  cam = stepCamera(cam, {}, 0, planeGroup.position, ground);
  savedFov = camera.fov;
  fov = Math.max(FOV.MIN, Math.min(FOV.MAX, camera.fov));
  held.clear();
  toldLeash = false;
  timeRange.value = String(state.currentWarpedProgress);
  showTime(state.currentWarpedProgress);
  document.body.classList.add('photo-mode');
  root.hidden = false;
  say(t('Find something worth a photo'));
  uiImpactHaptic('LIGHT');
  log.info('[Photo] Photo mode on');
}

export function leave() {
  if (!active) return;
  active = false;
  state.photoMode = false;
  root.hidden = true;
  document.body.classList.remove('photo-mode');
  held.clear();
  for (const k of ['move', 'look']) {
    input[k].x = 0;
    input[k].y = 0;
  }
  input.climb = 0;
  input.zoom = 0;
  if (state.photoTimeOfDay !== null) {
    // Back to the pause menu's pick or the live sky
    state.photoTimeOfDay = null;
    state.snapEnvironment = true;
  }
  if (savedFov !== null) {
    camera.fov = savedFov;
    camera.updateProjectionMatrix();
  }
  log.info('[Photo] Photo mode off');
}

// Turns the camera to look at (x, y, z) (for scripts and tests)
export function lookAt(x, y, z) {
  if (!cam) return;
  const dx = x - cam.x;
  const dy = y - cam.y;
  const dz = z - cam.z;
  cam.yaw = Math.atan2(-dx, -dz);
  cam.pitch = Math.atan2(dy, Math.hypot(dx, dz));
}

closeBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  leave();
});
shutterBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  takePhoto();
});

// The 📷 in the quick menu
const menuBtn = document.getElementById('mobile-photo-btn');
if (menuBtn) {
  menuBtn.hidden = false;
  menuBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    collapseQuickMenu();
    enter();
  });
}

// --- EACH FRAME ---
// flight-camera.js asks first: in photo mode the camera is ours
hooks.photoCamera = (delta) => {
  if (!active || !cam) return false;
  const keyed = keyInput();
  const move = {
    x: Math.max(-1, Math.min(1, input.move.x + keyed.move.x)),
    y: Math.max(-1, Math.min(1, input.move.y + keyed.move.y)),
  };
  const climb = Math.max(-1, Math.min(1, input.climb + keyed.climb));
  if (input.zoom) setFov(fov + input.zoom * ZOOM_RATE * delta);
  // Zoomed in, the sticks turn slower
  const slow = fov / FOV.START;
  cam = stepCamera(
    cam,
    {
      move,
      look: {x: input.look.x * slow, y: input.look.y * slow},
      climb,
    },
    delta,
    planeGroup.position,
    ground
  );
  // At the end of the leash, say so (once each time in photo mode) so it isn't a wall
  if (cam.leashed && !toldLeash) {
    toldLeash = true;
    say(t('The camera stays near your vehicle'));
  }
  camera.position.set(cam.x, cam.y, cam.z);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(cam.pitch, cam.yaw, 0);
  if (camera.fov !== fov) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  return true;
};

// --- TAKING A PHOTO ---
function takePhoto() {
  if (!active || !cam) return;
  playShutter();
  uiImpactHaptic('MEDIUM');
  flash.classList.remove('go');
  void flash.offsetWidth; // restart its animation
  flash.classList.add('go');
  // The frame is kept once it's drawn (game-loop.js calls afterRender)
  shotDue = true;
}

function thumbnail(width = THUMB_WIDTH) {
  const src = renderer.domElement;
  if (!src.width || !src.height) return null;
  const c = document.createElement('canvas');
  c.width = Math.min(width, src.width);
  c.height = Math.round((c.width * src.height) / src.width);
  try {
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', THUMB_QUALITY);
  } catch {
    return null;
  }
}

// Why a photo of something didn't log it
const WHY = {
  small: () => t('Get closer or zoom in'),
  far: () => t('Too far away'),
  hidden: () => t('Something is in the way'),
};

// What a photo from here now would log: {best, why} (photo-logic.js
// bestShot), with the camera and what's within reach
export function judgeNow() {
  if (!cam) return null;
  const view = {
    ...cam,
    fov,
    aspect: window.innerWidth / Math.max(1, window.innerHeight),
  };
  const targets = photoTargets(cam.x, cam.z, MAX_DISTANCE + 100);
  return {...bestShot(targets, view, ground), view, targets};
}

hooks.afterRender = () => {
  if (!shotDue) return;
  shotDue = false;
  const {best, why} = judgeNow();
  // Every photo goes in the album; one that shows a find logs it too
  const kept = addPhoto(thumbnail(ALBUM_WIDTH));
  if (best) {
    photographed(best.site, thumbnail());
  } else if (why) {
    say(WHY[why]());
  } else if (kept) {
    say(t('Saved to your Logbook'));
  }
};
