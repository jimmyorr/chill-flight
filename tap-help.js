// --- TAP HELP ---
// Teaches the double- and triple-tap moves (tap-moves.js) without getting in
// the way of the start:
// - Pointer: once ever, after a few minutes of calm flying, a quiet line in
//   the sky says there are stunts to try in Help. Not if Help was already
//   opened. Off with the Disable hints setting, and for the visit with
//   ?hints=0 or ?ui=0 (scripted runs).
// - Help: the Help button on the pause menu opens two tabs. Basics: how to
//   steer, set speed, land and find the rest, for touch or keyboard. Stunts:
//   the moves for the plane and the buggy, with the screen zones on touch
//   screens and a Try button that goes back to flying with the hint showing
//   until the move is done.
import {ChillFlightLogic} from './chill-flight-logic.js';
import {Achievements} from './achievements.js';
import {hooks} from './hooks.js';
import {state} from './state.js';
import {t} from './i18n.js';
import {trackScreen} from './analytics.js';
import {togglePause} from './game-state.js';
import {
  MOVES,
  howTo,
  invertForMoves,
  isTouch,
  moveById,
  movesDone,
  onMove,
  placeOf,
} from './tap-moves.js';

// Seconds of play before the pointer to Help, and of calm needed right
// before it
const POINTER_AFTER_S = 180;
const CALM_S = 15;
// How long a hint shows (its CSS animation) and a practice waits
const HINT_MS = 7000;
const PRACTICE_MS = 45000;
// The ripples' rhythm: a ring per tap, then the held dot (style.css)
const RIPPLE_REPEAT_MS = 2600;

const OFF_KEY = 'chill_flight_hints_off';
// Set once the pointer has shown or Help has been opened
const POINTED_KEY = 'chill_flight_help_pointed';

const hintEl = document.getElementById('move-hint');
const ripplesEl = document.getElementById('move-ripples');
const offInput = document.getElementById('hints-off-input');
const overlay = document.getElementById('help-overlay');
const openBtn = document.getElementById('help-btn');
const closeBtn = document.getElementById('help-close-btn');
const vehicleGroup = document.getElementById('help-vehicle');
const zonesEl = document.getElementById('help-zones');
const listEl = document.getElementById('help-moves');
const basicsEl = document.getElementById('help-basics');
const legendEl = document.getElementById('help-legend');
const tabsEl = document.getElementById('help-tabs');
const dialogEl = document.getElementById('npc-dialog');

const load = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const save = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable
  }
};

let hintsOff = load(OFF_KEY, false) === true;
const isDone = (move) =>
  !!movesDone()[move.id] ||
  (move.achievement && Achievements.isUnlocked(move.achievement));

let pointed = load(POINTED_KEY, false) === true;
const markPointed = () => {
  if (pointed) return;
  pointed = true;
  save(POINTED_KEY, true);
};

const vehicleNow = () =>
  state.airplaneModel?.isBuggy || state.planeType === 'buggy'
    ? 'buggy'
    : 'plane';

// --- THE HINT AND ITS RIPPLES ---
let current = null; // {move, practice}, {throttle: true} or {pointer: true}
let hideTimer = null;
let rippleTimer = null;

// Where the ripples go, as a share of the screen: the middle of the zone,
// kept clear of the HUD at the top and the throttle at the bottom
function ripplePoints(move) {
  const zones =
    move.vehicle === 'buggy'
      ? ChillFlightLogic.BUGGY_TOUCH_ZONES
      : {UP_ABOVE: 0.33, DOWN_BELOW: 0.66};
  const place = placeOf(move, invertForMoves());
  if (place === 'side') {
    return [
      [0.12, 0.5],
      [0.88, 0.5],
    ];
  }
  if (place === 'top') return [[0.5, zones.UP_ABOVE - 0.08]];
  return [[0.5, zones.DOWN_BELOW + 0.06]];
}

function playRipples(move) {
  if (!ripplesEl) return;
  ripplesEl.replaceChildren();
  if (!isTouch()) return;
  for (const [x, y] of ripplePoints(move)) {
    const spot = document.createElement('div');
    spot.className = 'move-ripple' + (move.hold ? ' hold' : '');
    spot.style.left = `${x * 100}%`;
    spot.style.top = `${y * 100}%`;
    for (let i = 0; i < move.taps; i++) {
      const ring = document.createElement('i');
      ring.style.animationDelay = `${i * 0.18}s`;
      spot.appendChild(ring);
    }
    if (move.hold) {
      const dot = document.createElement('b');
      dot.style.animationDelay = `${(move.taps - 1) * 0.18}s`;
      spot.appendChild(dot);
    }
    ripplesEl.appendChild(spot);
  }
}

function stopHint() {
  clearTimeout(hideTimer);
  clearInterval(rippleTimer);
  hideTimer = rippleTimer = null;
  current = null;
  hintEl?.classList.remove('show', 'practice', 'low');
  ripplesEl?.replaceChildren();
}

function showText(lines, {practice = false, low = false} = {}) {
  if (!hintEl) return;
  const [title, how] = lines;
  const b = document.createElement('b');
  b.textContent = title;
  hintEl.replaceChildren(b);
  if (how) {
    const span = document.createElement('span');
    span.textContent = how;
    hintEl.append(span);
  }
  hintEl.classList.remove('show', 'practice', 'low');
  void hintEl.offsetWidth; // restart the animation
  hintEl.classList.toggle('practice', practice);
  hintEl.classList.toggle('low', low);
  hintEl.classList.add('show');
}

function showHint(move, practice) {
  stopHint();
  current = {move, practice};
  const touch = isTouch();
  const invert = invertForMoves();
  // A hint about the top of the screen sits lower, away from its ripples
  const low = touch && placeOf(move, invert) === 'top';
  showText([move.name(), howTo(move, {touch, invert})], {
    practice,
    low,
  });
  playRipples(move);
  rippleTimer = setInterval(() => playRipples(move), RIPPLE_REPEAT_MS);
  hideTimer = setTimeout(stopHint, practice ? PRACTICE_MS : HINT_MS);
}

// The move just happened: a hint for it goes, and a practice says well done
onMove((id) => {
  if (current?.move?.id !== id) return;
  const practice = current.practice;
  stopHint();
  if (practice) {
    showText([t('Nice!')]);
    hideTimer = setTimeout(stopHint, 2500);
  }
});

// --- WHEN A HINT MAY SHOW ---
const hintsAllowed = () =>
  !hintsOff &&
  ChillFlightLogic.HINTS_PARAM !== false &&
  ChillFlightLogic.SHOW_UI &&
  !state.isVRPresenting;

// Flying along with nothing else going on
function calm() {
  if (
    state.isPaused ||
    document.hidden ||
    state.isIntroTransitionActive ||
    state.isFreeCamera ||
    state.photoMode ||
    state.isCrashed ||
    state.autopilotEnabled ||
    state.scriptedFlight ||
    hooks.isZen?.() ||
    hooks.inGameMode?.() ||
    hooks.fullscreenMap?.isOpen() ||
    (dialogEl && !dialogEl.hidden)
  ) {
    return false;
  }
  if (vehicleNow() === 'buggy') return true;
  return (
    !state.isOnGround &&
    !state.isOnWater &&
    state.flightSpeedMultiplier > 0 &&
    !state.isLooping &&
    !state.isBarrelRolling &&
    !state.isDoingImmelmann
  );
}

let playSeconds = 0;
let calmSeconds = 0;
let practiceWaiting = null;

const TICK_S = 0.5;
setInterval(() => {
  // A practice starts once flying again, and ends if the game pauses
  if (practiceWaiting && !state.isPaused) {
    showHint(practiceWaiting, true);
    practiceWaiting = null;
    return;
  }
  if (current?.practice && state.isPaused) stopHint();
  // Photo mode (photo-mode.js) puts any hint away
  if (current && state.photoMode) stopHint();
  // Calm has to be unbroken: a pause (to switch vehicle, say) starts it over
  if (state.isPaused || document.hidden) {
    calmSeconds = 0;
    return;
  }
  playSeconds += TICK_S;
  if (checkStuck()) return;
  calmSeconds = calm() ? calmSeconds + TICK_S : 0;
  if (
    pointed ||
    current ||
    !hintsAllowed() ||
    playSeconds < POINTER_AFTER_S ||
    calmSeconds < CALM_S
  ) {
    return;
  }
  markPointed();
  stopHint();
  current = {pointer: true};
  showText([t('Stunts to try'), t('Find them in Help, on the pause menu')]);
  hideTimer = setTimeout(stopHint, HINT_MS);
}, TICK_S * 1000);

// --- STARTING AGAIN AFTER A STOP ---
// After landing the throttle eases back to idle, and a new player may not
// know how to get going again: tapping the view, or tapping the throttle's
// knob (which sets it to where the tap is: zero). Stopped a few seconds with
// those signs, or a long while with nothing, a line above the throttle says
// to drag it, with a dot sliding along it. Once the player has got going by
// dragging it a couple of times, it stops for good.
const THROTTLE_KEY = 'chill_flight_throttle_learned';
const STUCK_SIGNS_S = 4;
const STUCK_WAIT_S = 20;
const THROTTLE_LEARNED_STARTS = 2;
const THROTTLE_HINT_MS = 15000;

const throttleEl = document.getElementById('throttle');
let throttleStarts = Number(load(THROTTLE_KEY, 0)) || 0;
let stoppedSeconds = 0;
let stuckSigns = 0;
let throttleHintedThisStop = false;

const stopped = () =>
  state.targetFlightSpeed === 0 && state.flightSpeedMultiplier < 0.02;

// Sitting still with nothing else going on
function stoppedCalmly() {
  return (
    stopped() &&
    !state.isPaused &&
    !document.hidden &&
    !state.isIntroTransitionActive &&
    !state.isFreeCamera &&
    !state.photoMode &&
    !state.isCrashed &&
    !state.autopilotEnabled &&
    !state.scriptedFlight &&
    !hooks.isZen?.() &&
    !hooks.fullscreenMap?.isOpen() &&
    !(dialogEl && !dialogEl.hidden)
  );
}

function playDrag() {
  if (!ripplesEl || !throttleEl || !isTouch()) return;
  ripplesEl.replaceChildren();
  const rect = throttleEl.getBoundingClientRect();
  if (!rect.width) return;
  const style = getComputedStyle(throttleEl);
  const knobW = parseFloat(style.getPropertyValue('--knob-w')) || 68;
  const pad = parseFloat(style.getPropertyValue('--pad')) || 6;
  const spot = document.createElement('div');
  spot.className = 'move-drag';
  spot.style.left = `${rect.left + pad + knobW / 2}px`;
  spot.style.top = `${rect.top + rect.height / 2}px`;
  spot.style.setProperty('--dx', `${rect.width - knobW - 2 * pad}px`);
  spot.appendChild(document.createElement('b'));
  ripplesEl.appendChild(spot);
}

function showThrottleHint() {
  stopHint();
  throttleHintedThisStop = true;
  current = {throttle: true};
  const buggy = vehicleNow() === 'buggy';
  let line;
  if (isTouch()) {
    line = buggy
      ? t('Drag the throttle right to drive')
      : t('Drag the throttle right to take off');
  } else {
    line = buggy
      ? t('Press Shift + ↑ or scroll to drive')
      : t('Press Shift + ↑ or scroll to take off');
  }
  // (practice: it stays up rather than fading on its own)
  showText([line], {practice: true, low: true});
  playDrag();
  rippleTimer = setInterval(playDrag, RIPPLE_REPEAT_MS);
  hideTimer = setTimeout(stopHint, THROTTLE_HINT_MS);
}

// Each tick: true while the throttle hint has the stage
function checkStuck() {
  if (!stoppedCalmly()) {
    stoppedSeconds = 0;
    stuckSigns = 0;
    throttleHintedThisStop = false;
    if (current?.throttle) stopHint();
    return false;
  }
  stoppedSeconds += TICK_S;
  if (current?.throttle) return true;
  if (
    current ||
    throttleHintedThisStop ||
    !hintsAllowed() ||
    throttleStarts >= THROTTLE_LEARNED_STARTS
  ) {
    return false;
  }
  if (
    (stoppedSeconds >= STUCK_SIGNS_S && stuckSigns >= 2) ||
    stoppedSeconds >= STUCK_WAIT_S
  ) {
    showThrottleHint();
    return true;
  }
  return false;
}

// The signs: a tap on the view, an arrow key without Shift, or a tap on the
// throttle that leaves it at zero (counts double)
document.addEventListener('pointerdown', (e) => {
  if (e.target?.tagName === 'CANVAS' && stopped()) stuckSigns++;
});
document.addEventListener('keydown', (e) => {
  if (e.key.startsWith('Arrow') && !e.shiftKey && stopped()) stuckSigns++;
});
let throttleDown = null; // {id, x, wasStopped}
throttleEl?.addEventListener('pointerdown', (e) => {
  throttleDown = {id: e.pointerId, x: e.clientX, wasStopped: stopped()};
});
window.addEventListener('pointerup', (e) => {
  if (!throttleDown || e.pointerId !== throttleDown.id) return;
  const {x, wasStopped} = throttleDown;
  throttleDown = null;
  if (!wasStopped) return;
  if (state.targetFlightSpeed === 0) {
    stuckSigns += 2;
  } else if (Math.abs(e.clientX - x) > 12) {
    // Got going by dragging it
    throttleStarts++;
    save(THROTTLE_KEY, throttleStarts);
  }
});

// --- SETTING ---
if (offInput) {
  offInput.checked = hintsOff;
  offInput.addEventListener('change', () => {
    hintsOff = offInput.checked;
    save(OFF_KEY, hintsOff);
    if (hintsOff && current && !current.practice) stopHint();
  });
}

// --- HELP SCREEN ---
let helpVehicle = 'plane';

// A dot per tap: open for a tap, filled for the last one when it's held
function tapDots(move) {
  const el = document.createElement('small');
  for (let i = 0; i < move.taps; i++) {
    const dot = document.createElement('i');
    dot.className =
      'help-dot' + (move.hold && i === move.taps - 1 ? ' held' : '');
    el.appendChild(dot);
  }
  return el;
}

// What the dots mean, under the picture
function renderLegend() {
  if (!legendEl) return;
  const item = (held, text) => {
    const span = document.createElement('span');
    const dot = document.createElement('i');
    dot.className = 'help-dot' + (held ? ' held' : '');
    span.append(dot, document.createTextNode(text));
    return span;
  };
  legendEl.replaceChildren(
    item(false, t('Tap')),
    item(true, t('Tap and hold'))
  );
}

// The screen as the player holds it, cut into its tap zones, each listing
// what its taps do
function renderZones() {
  if (!zonesEl) return;
  const touch = isTouch();
  // (Desktops have keys, not zones)
  zonesEl.style.display = touch ? '' : 'none';
  if (legendEl) legendEl.style.display = touch ? '' : 'none';
  if (!touch) return;
  renderLegend();
  const zones =
    helpVehicle === 'buggy'
      ? ChillFlightLogic.BUGGY_TOUCH_ZONES
      : {UP_ABOVE: 0.33, DOWN_BELOW: 0.66};
  const aspect = Math.min(
    2.2,
    Math.max(0.5, window.innerWidth / window.innerHeight)
  );
  // As wide as fits, but no taller than about half the screen
  zonesEl.style.aspectRatio = String(aspect);
  zonesEl.style.width = `min(100%, 420px, ${(46 * aspect).toFixed(1)}vh)`;
  const row = (share) => `minmax(0, ${share.toFixed(2)}fr)`;
  zonesEl.style.gridTemplateRows = [
    zones.UP_ABOVE,
    zones.DOWN_BELOW - zones.UP_ABOVE,
    1 - zones.DOWN_BELOW,
  ]
    .map(row)
    .join(' ');
  const cells = {
    side: [],
    top: [],
    bottom: [],
  };
  const invert = invertForMoves();
  for (const move of MOVES) {
    if (move.vehicle !== helpVehicle) continue;
    cells[placeOf(move, invert)].push(move);
  }
  // Double-taps above triple-taps in every zone
  for (const list of Object.values(cells)) list.sort((a, b) => a.taps - b.taps);
  const zone = (cls, moves) => {
    const el = document.createElement('div');
    el.className = `help-zone ${cls}`;
    for (const move of moves) {
      const line = document.createElement('div');
      line.append(tapDots(move), document.createTextNode(move.name()));
      el.appendChild(line);
    }
    return el;
  };
  zonesEl.replaceChildren(
    zone('left', cells.side),
    zone('top', cells.top),
    zone('middle', []),
    zone('bottom', cells.bottom),
    zone('right', cells.side)
  );
}

function renderList(vehicle = helpVehicle) {
  if (!listEl) return;
  const touch = isTouch();
  const invert = invertForMoves();
  const here = vehicle === vehicleNow();
  listEl.replaceChildren(
    ...MOVES.filter((m) => m.vehicle === vehicle).map((move) => {
      const row = document.createElement('div');
      row.className = 'help-move';
      const text = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'help-move-name';
      name.textContent = move.name();
      if (isDone(move)) {
        const tick = document.createElement('span');
        tick.className = 'help-move-done';
        tick.textContent = '✓';
        name.appendChild(tick);
      }
      const how = document.createElement('div');
      how.className = 'help-move-how';
      how.textContent = howTo(move, {touch, invert});
      text.append(name, how);
      row.appendChild(text);
      // Practice: back to flying with the hint up until it's done
      if (here) {
        const tryBtn = document.createElement('button');
        tryBtn.className = 'help-try-btn';
        tryBtn.textContent = t('Try');
        tryBtn.addEventListener('click', () => practice(move.id));
        row.appendChild(tryBtn);
      }
      return row;
    })
  );
}

// --- BASICS ---
// {label, how} or {label, keys}: labels and sentences go through t(), key
// names don't. Keys show as key caps on the right.
function basicsRows() {
  if (isTouch()) {
    const scheme = state.currentControlScheme;
    const steer =
      scheme === 'touch'
        ? t('Touch where you want to go')
        : scheme === 'gyro'
          ? t('Tilt your phone')
          : t('Drag anywhere on the screen');
    return [
      {label: t('Steer'), how: steer},
      {label: t('Speed'), how: t('Drag the throttle at the bottom')},
      {label: t('Land'), how: t('Slow down and glide down gently')},
      {
        label: t('Menu'),
        how: t('The button at the bottom left: map, camera, photos and more'),
      },
      {label: t('Zoom'), how: t('Pinch with two fingers')},
      {
        label: t('Stunts'),
        how: t('Double- and triple-taps on the screen edges, see Stunts'),
      },
    ];
  }
  return [
    {label: t('Steer'), how: t('Arrow keys or WASD, or the mouse')},
    {label: t('Speed'), how: t('Shift with ↑ or ↓, or the mouse wheel')},
    {label: t('Land'), how: t('Slow down and glide down gently')},
    {
      label: t('Zoom'),
      how: t('Ctrl with the mouse wheel, or pinch the trackpad'),
    },
    {
      label: t('Stunts'),
      how: t('Arrow keys, double- and triple-tapped, see Stunts'),
    },
    {label: t('Camera'), keys: ['C']},
    {label: t('Map'), keys: ['M']},
    {label: t('Autopilot'), keys: ['Shift', 'A']},
    {label: t('Lights'), keys: ['L']},
    {label: t('Vehicle'), keys: ['V']},
    {label: t('Zen'), keys: ['Z']},
    {label: t('Music'), keys: ['P']},
    {label: t('Pause'), keys: ['Esc']},
  ];
}

function renderBasics() {
  if (!basicsEl) return;
  basicsEl.replaceChildren(
    ...basicsRows().map(({label, how, keys}) => {
      const row = document.createElement('div');
      row.className = 'help-move' + (keys ? ' help-key-row' : '');
      const text = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'help-move-name';
      name.textContent = label;
      text.appendChild(name);
      if (how) {
        const howEl = document.createElement('div');
        howEl.className = 'help-move-how';
        howEl.textContent = how;
        text.appendChild(howEl);
      }
      row.appendChild(text);
      if (keys) {
        const caps = document.createElement('div');
        caps.className = 'help-keys';
        for (const k of keys) {
          const kbd = document.createElement('kbd');
          kbd.textContent = k;
          caps.appendChild(kbd);
        }
        row.appendChild(caps);
      }
      return row;
    })
  );
}

// --- TABS ---
// Basics first; then the tab last looked at this visit
let helpTab = 'basics';

function showTab(which) {
  helpTab = which;
  for (const b of tabsEl?.querySelectorAll('.pause-tab') || []) {
    const on = b.dataset.tab === which;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  for (const el of overlay?.querySelectorAll('[data-help-tab]') || []) {
    el.hidden = el.dataset.helpTab !== which;
  }
  overlay?.querySelector('.achievements-content')?.scrollTo?.(0, 0);
}

// The sheet keeps the height of its taller tab, so the tabs and close
// button don't move when switching
function holdHeight() {
  const content = overlay?.querySelector('.achievements-content');
  if (!content) return;
  content.style.minHeight = '';
  let tallest = 0;
  for (const tab of ['stunts', 'basics']) {
    showTab(tab);
    tallest = Math.max(tallest, content.offsetHeight);
  }
  content.style.minHeight = `${tallest}px`;
}

function render() {
  for (const btn of vehicleGroup?.querySelectorAll('[data-vehicle]') || []) {
    const active = btn.dataset.vehicle === helpVehicle;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
    btn.tabIndex = active ? 0 : -1;
  }
  renderZones();
  // The list keeps the height of the longest one (the plane's), so the
  // dialog doesn't change size and move its buttons when switching vehicle
  if (listEl) {
    listEl.style.minHeight = '';
    renderList(longestListVehicle());
    listEl.style.minHeight = `${listEl.offsetHeight}px`;
  }
  renderList();
}

function longestListVehicle() {
  const count = (v) => MOVES.filter((m) => m.vehicle === v).length;
  return count('plane') >= count('buggy') ? 'plane' : 'buggy';
}

function closeHelp() {
  if (overlay) overlay.style.display = 'none';
  trackScreen(state.isPaused ? 'pause' : 'flight');
}

function practice(id) {
  const move = moveById(id);
  if (!move) return;
  closeHelp();
  stopHint();
  practiceWaiting = move;
  if (state.isPaused) togglePause();
}

openBtn?.addEventListener('click', () => {
  markPointed();
  helpVehicle = vehicleNow();
  // Shown first, so render() can measure the list
  if (overlay) overlay.style.display = 'flex';
  renderBasics();
  showTab('stunts');
  render();
  holdHeight();
  showTab(helpTab);
  trackScreen('help');
});
closeBtn?.addEventListener('click', closeHelp);
overlay?.addEventListener('click', (e) => {
  if (e.target === overlay) closeHelp();
});
tabsEl?.addEventListener('click', (e) => {
  const b = e.target.closest('.pause-tab');
  if (b) showTab(b.dataset.tab);
});
vehicleGroup?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-vehicle]');
  if (!btn) return;
  helpVehicle = btn.dataset.vehicle;
  render();
});
