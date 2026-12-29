// --- LOOKING ABOUT FROM A SEAT ---
// What you see and touch when you're only along for the view, on the train
// (train-ride.js), the ferry (ferry-ride.js), the cable car (lift-ride.js) or
// in a balloon (balloon-ride.js): drag or use the arrow keys to look about, ⇄
// for another seat, ❚❚ or Esc for the pause menu, ✕ to leave.
import * as THREE from 'three';
import {state} from './state.js';
import {t} from './i18n.js';
import {keepTouches, pauseButton, pauseRide} from './ride.js';

// Radians a pixel dragged, and a second with a key held
const DRAG_TURN = 0.0045;
const KEY_TURN = 1.2;
const EASE = 14; // How soon the view catches up with the finger

/** Where a drag or the keys turn the view: yaw (+ to the left) and pitch,
 *  kept from `lowest` to `highest`. The view moves with the finger. */
export function lookAbout([lowest, highest]) {
  let turned = 0; // Still to ease in: across, and up
  let tipped = 0;
  return {
    yaw: 0,
    pitch: 0,
    face(yaw, pitch) {
      this.yaw = yaw;
      this.pitch = pitch;
      turned = tipped = 0;
    },
    drag(dx, dy) {
      turned += dx * DRAG_TURN;
      tipped += dy * DRAG_TURN;
    },
    /** Each frame; key(...codes) says whether one of them is held. */
    update(delta, key) {
      const keyed = delta * KEY_TURN;
      if (key('ArrowLeft', 'KeyA')) turned += keyed;
      if (key('ArrowRight', 'KeyD')) turned -= keyed;
      if (key('ArrowUp', 'KeyW')) tipped += keyed;
      if (key('ArrowDown', 'KeyS')) tipped -= keyed;
      const ease = 1 - Math.exp(-delta * EASE);
      this.yaw += turned * ease;
      turned -= turned * ease;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch + tipped * ease,
        lowest,
        highest
      );
      tipped -= tipped * ease;
    },
  };
}

/** Whether the screen is held upright. */
export const tall = () => window.innerHeight > window.innerWidth;

/** pitch is how far down and up you can look; leave and swap are called when
 *  asked for, and skip, if given, by a button at the bottom. */
export function seatView({pitch, leave, swap, skip}) {
  const root = document.createElement('div');
  root.className = 'seat-view';
  root.hidden = true;
  root.innerHTML = `
    <button type="button" class="photo-close">✕</button>
    <div class="photo-hint" aria-live="polite"></div>
    <button type="button" class="ride-swap">
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7"></path></svg>
    </button>
  `;
  document.body.appendChild(root);
  keepTouches(root);
  root.addEventListener('contextmenu', (e) => e.preventDefault());
  const closeBtn = root.querySelector('.photo-close');
  const swapBtn = root.querySelector('.ride-swap');
  const hint = root.querySelector('.photo-hint');
  const pause = pauseButton(root);
  const skipBtn = document.createElement('button');
  skipBtn.hidden = true;
  if (skip) {
    skipBtn.type = 'button';
    skipBtn.className = 'ride-skip';
    skipBtn.addEventListener('click', skip);
    root.appendChild(skipBtn);
  }
  closeBtn.addEventListener('click', leave);
  swapBtn.addEventListener('click', swap);

  let hintTimer = 0;
  const look = lookAbout(pitch);
  const {face, update} = look;

  // One finger or the mouse: the view moves with it
  let finger = null;
  root.addEventListener('pointerdown', (e) => {
    if (e.target !== root || finger) return;
    finger = {id: e.pointerId, x: e.clientX, y: e.clientY};
    root.setPointerCapture?.(e.pointerId);
  });
  root.addEventListener('pointermove', (e) => {
    if (e.pointerId !== finger?.id) return;
    look.drag(e.clientX - finger.x, e.clientY - finger.y);
    finger.x = e.clientX;
    finger.y = e.clientY;
  });
  const letGo = (e) => {
    if (e.pointerId === finger?.id) finger = null;
  };
  root.addEventListener('pointerup', letGo);
  root.addEventListener('pointercancel', letGo);

  const held = new Set();
  const key = (...codes) => codes.some((c) => held.has(c));
  window.addEventListener(
    'keydown',
    (e) => {
      if (root.hidden || state.isPaused) return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.key === 'Tab') return;
      const onButton = e.target?.closest?.('.seat-view button');
      if (onButton && (e.key === 'Enter' || e.key === ' ')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.key === 'Escape') pauseRide();
      else held.add(e.code);
    },
    {capture: true}
  );
  window.addEventListener(
    'keyup',
    (e) => {
      if (root.hidden) return;
      held.delete(e.code);
      if (!state.isPaused) e.stopImmediatePropagation();
    },
    {capture: true}
  );
  window.addEventListener('blur', () => held.clear());

  return Object.assign(look, {
    // The way the seat faces, and whether you've only just sat down in it: in
    // a headset the seat faces that way, and your head does the rest (ride.js)
    ahead: 0,
    fresh: true,
    // What its buttons do, for the headset's menu
    leave,
    swap,
    skip,
    leaveText: '',
    skipText: '',
    /** Shows it; leaveText says what ✕ does, skipText what skip does. */
    open(leaveText, skipText = '') {
      this.leaveText = leaveText;
      this.offer(skipText);
      for (const [btn, text] of [
        [closeBtn, leaveText],
        [swapBtn, t('Swap seats')],
      ]) {
        btn.setAttribute('aria-label', text);
        btn.title = text;
      }
      pause.name();
      root.hidden = false;
      held.clear();
      hint.textContent = t('Drag to look around');
      hint.classList.add('show');
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => hint.classList.remove('show'), 4200);
    },
    /** Changes what skip does as you go, '' for nothing just now. */
    offer(skipText) {
      if (this.skipText === skipText) return;
      this.skipText = skipText;
      skipBtn.textContent = skipText;
      skipBtn.hidden = !skipText;
    },
    close() {
      root.hidden = true;
      finger = null;
      held.clear();
    },
    face(yaw, pitch) {
      face.call(this, yaw, pitch);
      this.ahead = yaw;
      this.fresh = true;
    },
    /** Each frame: brings yaw and pitch on. */
    update(delta) {
      update.call(this, delta, key);
    },
  });
}
