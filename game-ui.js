import {log} from './logger.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {
  clearInputState,
  isPauseClickSuppressed,
  togglePause,
} from './game-state.js';
import {
  HEADLIGHT_GLOW_INTENSITY,
  HEADLIGHT_INTENSITY,
  activePlaneType,
  getMaxFlightSpeedMult,
  headlight,
  headlightGlow,
  planeGroup,
  planeHandling,
} from './airplane.js';
import {hdgtSub, inputManager} from './game-input-bindings.js';
import {
  _currentLookTarget,
  _introCameraPosStart,
  _introLookTargetStart,
  _virtualCameraPos,
  _virtualLookTarget,
} from './game.js';
import {SHADOW_SUN_DISTANCE, camera, clock, dirLight, renderer} from './sky.js';
import {
  trackAboutClick,
  trackAppStoreClick,
  trackFlightStart,
  trackLoadingDone,
} from './analytics.js';
import {scene} from './scene.js';
import {renderFrame} from './outline-pass.js';
import {
  MUSIC_PAUSED_VOLUME,
  musicEnabled,
  setMusicEnabled,
  setMusicVolume,
} from './audio.js';
import {
  initAudioContext,
  prebakeSfxBuffers,
  setSfxEnabled,
  sfxEnabled,
} from './sfx.js';
import {updatePauseMenuMusicInfo} from './game-audio-integration.js';
import {state} from './state.js';
import {
  BASE_FLIGHT_SPEED,
  displaySpeed,
  speedUnit,
  updateDOM,
  updateUrlParams,
} from './constants.js';
import {hooks} from './hooks.js';
import {getChunkLoadingProgress, globalInstancer} from './terrain-chunks.js';
import {terrainWorkerManager} from './terrain-worker-manager.js';
import {warmWaterReflection} from './water-reflection.js';
import {warmCloudShadows} from './cloud-shadow.js';
import {performanceMonitor} from './game-performance.js';
import {resetAutopilot} from './autopilot.js';
import {isSmokeOn, toggleSmoke} from './particles.js';
import {t} from './i18n.js';
import {refreshThemeChrome} from './ui-theme.js';
import {uiImpactHaptic} from './haptics.js';
import {TIME_CHOICES, pickedTimeChoice} from './time-of-day-logic.js';

/* --- MOBILE ACTION MENU --- */
const menuContainer = document.getElementById('mobile-action-menu');
const subMenu = document.getElementById('mobile-sub-menu');
const menuTrigger = document.getElementById('mobile-menu-trigger');
const pauseTrigger = document.getElementById('mobile-pause-trigger');
const camToggle = document.getElementById('mobile-cam-toggle');
const mapBtn = document.getElementById('mobile-map-btn');
const pauseMapBtn = document.getElementById('pause-map-btn');

const autoToggle = document.getElementById('mobile-auto-toggle');

function setQuickMenuExpanded(expanded, {haptic = false} = {}) {
  if (!menuContainer) return false;
  const wasExpanded = menuContainer.classList.contains('expanded');
  if (wasExpanded === expanded) return false;
  menuContainer.classList.toggle('expanded', expanded);
  menuTrigger?.setAttribute('aria-expanded', String(expanded));
  if (subMenu) subMenu.inert = !expanded;
  if (haptic) uiImpactHaptic('LIGHT');
  return true;
}

export function isQuickMenuExpanded() {
  return Boolean(menuContainer?.classList.contains('expanded'));
}

export function collapseQuickMenu({restoreFocus = false} = {}) {
  const changed = setQuickMenuExpanded(false, {haptic: true});
  if (changed && restoreFocus) menuTrigger?.focus();
  return changed;
}

export function toggleAutopilot(forceState) {
  const want =
    forceState !== undefined ? !!forceState : !state.autopilotEnabled;
  // Not during a pursuit or a race: it's too easy to turn on by accident there
  // (multiplayer.js turns it off when one starts)
  if (want && hooks.inGameMode?.()) return;
  state.autopilotEnabled = want;
  if (!state.autopilotEnabled) resetAutopilot();
  const msg = state.autopilotEnabled
    ? 'AUTOPILOT ENABLED'
    : 'AUTOPILOT DISABLED';
  log.info(msg);

  const autoToggle = document.getElementById('mobile-auto-toggle');
  if (autoToggle) {
    autoToggle.classList.toggle('active', state.autopilotEnabled);
    autoToggle.setAttribute('aria-pressed', String(state.autopilotEnabled));
  }

  const flightStatusEl = document.getElementById('flight-status');
  if (flightStatusEl) {
    if (state.autopilotEnabled) {
      flightStatusEl.textContent = t('Autopilot');
    } else {
      flightStatusEl.textContent = 'Chill-Flight';
    }
    flightStatusEl.style.color = '';
    // Phones on their side show the line only for AUTOPILOT (style.css)
    flightStatusEl.parentElement?.classList.toggle(
      'autopilot',
      state.autopilotEnabled
    );
  }

  const centerMsg =
    document.getElementById('debug-fps') || document.querySelector('.title');
  if (centerMsg) {
    const oldText = centerMsg.textContent;
    centerMsg.textContent = msg;
    setTimeout(() => {
      if (centerMsg.textContent === msg) centerMsg.textContent = oldText;
    }, 2000);
  }

  if (state.autopilotEnabled) {
    updateUrlParams({autopilot: 'true'}, ['auto', 'autoPilot']);
  } else {
    updateUrlParams({}, ['autopilot', 'auto', 'autoPilot']);
  }
}

if (ChillFlightLogic.START_AUTOPILOT && !state.isFreeCamera) {
  toggleAutopilot(true);
}

if (menuTrigger && menuContainer) {
  menuTrigger.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    // The map's close button sits over this one: don't let the click its tap
    // sends after closing the map open the menu
    if (isPauseClickSuppressed()) return;
    setQuickMenuExpanded(!menuContainer.classList.contains('expanded'), {
      haptic: true,
    });
  });
  document.addEventListener('pointerdown', (e) => {
    if (
      menuContainer.classList.contains('expanded') &&
      !menuContainer.contains(e.target)
    ) {
      setQuickMenuExpanded(false, {haptic: true});
    }
  });
}

if (pauseTrigger) {
  pauseTrigger.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    setQuickMenuExpanded(false);
    togglePause();
  });
}

if (mapBtn) {
  mapBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    setQuickMenuExpanded(false);
    hooks.fullscreenMap?.open();
  });
}

if (pauseMapBtn) {
  pauseMapBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    hooks.fullscreenMap?.open();
  });
}

if (camToggle) {
  camToggle.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    inputManager.onCameraToggle();
  });
}

if (hdgtSub) {
  hdgtSub.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (state.riding) return; // (as the key: game-input-bindings.js)
    if (headlight.intensity === 0) {
      headlight.intensity = HEADLIGHT_INTENSITY;
      headlightGlow.intensity = HEADLIGHT_GLOW_INTENSITY;
      hdgtSub.classList.add('active');
      hdgtSub.setAttribute('aria-pressed', 'true');
    } else {
      headlight.intensity = 0;
      headlightGlow.intensity = 0;
      hdgtSub.classList.remove('active');
      hdgtSub.setAttribute('aria-pressed', 'false');
    }
  });
}

// Airshow smoke: X, or the smoke button in the quick menu
const smokeToggle = document.getElementById('mobile-smoke-toggle');
function syncSmokeUI() {
  if (!smokeToggle) return;
  const on = isSmokeOn();
  smokeToggle.classList.toggle('active', on);
  smokeToggle.setAttribute('aria-pressed', String(on));
  smokeToggle.disabled = !!state.mpForceSmoke;
}
function toggleSmokeTrail() {
  if (state.mpForceSmoke) return;
  toggleSmoke();
  syncSmokeUI();
}
hooks.syncSmokeUI = syncSmokeUI;
hooks.toggleAutopilot = toggleAutopilot;
inputManager.onSmokeToggle = toggleSmokeTrail;
if (smokeToggle) {
  smokeToggle.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleSmokeTrail();
  });
}

if (autoToggle) {
  autoToggle.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleAutopilot();
  });
}

// --- INPUT SAFETY GUARD ---
export function resetSteering() {
  state.mouseX = 0;
  state.mouseY = 0;
  state.mouseControlActive = false;
  if (inputManager.resetMouseSteering) {
    inputManager.resetMouseSteering();
  }
}

document
  .querySelectorAll(
    '.mobile-btn, #throttle, .sub-btn, #debug-menu, #cockpit-ui, #npc-dialog, #mobile-action-menu, #pause-overlay, #achievements-overlay, #help-overlay, #activities-overlay, #language-overlay, #fullscreen-map-overlay, #minimap-container, button, input, select, a'
  )
  .forEach((btn) => {
    btn.addEventListener('mouseenter', resetSteering);
    btn.addEventListener(
      'touchstart',
      () => {
        resetSteering();
      },
      {passive: true}
    );
  });

// Synthetic events (e.g. Facebook's in-app browser) can target the document
// itself, which has no closest()
document.addEventListener('mouseover', (e) => {
  if (
    e.target.closest?.(
      '.mobile-btn, #throttle, .sub-btn, #debug-menu, #cockpit-ui, #npc-dialog, #mobile-action-menu, #pause-overlay, #achievements-overlay, #help-overlay, #activities-overlay, #language-overlay, #fullscreen-map-overlay, #minimap-container, button, input, select, a'
    )
  ) {
    resetSteering();
  }
});

/* --- THROTTLE --- */
// Dragging anywhere on the throttle sets the target speed from where the
// finger is; keys, gamepad and the scroll wheel move the knob through
// updateThrottle(), which reads the same target each frame.
const throttleEl = document.getElementById('throttle');
const throttleKts = document.getElementById('throttle-kts');
const throttleUnit = document.getElementById('throttle-unit');
const throttleBoost = throttleEl?.querySelector('.throttle-boost');

function setThrottleFromPointer(e) {
  const rect = throttleEl.getBoundingClientRect();
  const style = getComputedStyle(throttleEl);
  const knobW = parseFloat(style.getPropertyValue('--knob-w')) || 66;
  const pad = parseFloat(style.getPropertyValue('--pad')) || 5;
  const span = rect.width - knobW - 2 * pad;
  if (span <= 0) return;
  const frac = Math.min(
    1,
    Math.max(0, (e.clientX - rect.left - pad - knobW / 2) / span)
  );
  const target = frac * getMaxFlightSpeedMult();
  // Snap to a stop near rest, like the other throttle inputs
  state.targetFlightSpeed = target < 0.05 ? 0 : target;
}

let throttleDragPointerId = null;

if (throttleEl) {
  const endThrottleDrag = (e) => {
    if (throttleDragPointerId !== e.pointerId) return;
    throttleDragPointerId = null;
  };
  throttleEl.addEventListener('pointerdown', (e) => {
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    resetSteering();
    throttleDragPointerId = e.pointerId;
    try {
      throttleEl.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events may not have an active browser pointer id.
    }
    setThrottleFromPointer(e);
  });
  // No haptic ticks while dragging (no continuous haptics)
  throttleEl.addEventListener('pointermove', (e) => {
    if (
      !throttleEl.hasPointerCapture(e.pointerId) &&
      throttleDragPointerId !== e.pointerId
    ) {
      return;
    }
    e.stopPropagation();
    setThrottleFromPointer(e);
  });
  throttleEl.addEventListener('pointerup', endThrottleDrag);
  throttleEl.addEventListener('pointercancel', endThrottleDrag);
  throttleEl.addEventListener('lostpointercapture', endThrottleDrag);
  throttleEl.addEventListener('keydown', (e) => {
    const max = getMaxFlightSpeedMult();
    let next = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      next = Math.min(max, state.targetFlightSpeed + max * 0.05);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      next = Math.max(0, state.targetFlightSpeed - max * 0.05);
    } else if (e.key === 'PageUp') {
      next = Math.min(max, state.targetFlightSpeed + max * 0.2);
    } else if (e.key === 'PageDown') {
      next = Math.max(0, state.targetFlightSpeed - max * 0.2);
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = max;
    }
    if (next !== null) {
      e.preventDefault();
      e.stopPropagation();
      state.targetFlightSpeed = next < 0.03 ? 0 : next;
      updateThrottle(performance.now());
    }
  });
  // Keep touches on the throttle from steering the plane
  throttleEl.addEventListener('touchstart', (e) => e.stopPropagation(), {
    passive: true,
  });
  throttleEl.addEventListener('contextmenu', (e) => e.preventDefault());
}

// The knob warns of slow flight: red where the plane falls out of the sky
// (from 5 knots under its stall speed), amber where it sinks (under its level
// speed). Left alone for a while, the throttle fades back (unless it's at
// zero).
const THROTTLE_IDLE_MS = 4000;

let lastThrottleTarget = -1;
let lastThrottleMax = -1;
let lastThrottlePlane = '';
let lastThrottleZone = '';
let throttleActiveAt = 0;
let throttleIdle = false;
let lastThrottleBoost = 1;
let boostChangeTimer = null;

const cockpitHudEl = document.getElementById('cockpit-ui');

function wakeThrottle(now) {
  throttleActiveAt = now;
  if (throttleIdle) {
    throttleIdle = false;
    throttleEl?.classList.remove('idle');
    menuTrigger?.classList.remove('idle');
    cockpitHudEl?.classList.remove('idle');
  }
}

for (const el of [throttleEl, menuContainer, cockpitHudEl]) {
  if (!el) continue;
  for (const evt of ['pointerdown', 'mouseenter', 'focusin']) {
    el.addEventListener(evt, () => wakeThrottle(performance.now()));
  }
}

export function updateThrottle(now) {
  if (!throttleEl) return;
  const max = getMaxFlightSpeedMult();
  const target = state.targetFlightSpeed;
  const menuExpanded = menuContainer?.classList.contains('expanded');
  if (menuExpanded && throttleIdle) {
    wakeThrottle(now);
  }
  if (
    target === lastThrottleTarget &&
    max === lastThrottleMax &&
    activePlaneType === lastThrottlePlane
  ) {
    // Never while stopped, in slow/stall warning, or with the quick menu open
    if (
      !throttleIdle &&
      target > 0 &&
      lastThrottleZone === '' &&
      !menuExpanded &&
      now - throttleActiveAt > THROTTLE_IDLE_MS
    ) {
      throttleIdle = true;
      throttleEl.classList.add('idle');
      menuTrigger?.classList.add('idle');
      cockpitHudEl?.classList.add('idle');
    }
    return;
  }
  lastThrottleTarget = target;
  lastThrottleMax = max;
  lastThrottlePlane = activePlaneType;
  wakeThrottle(now);
  // Pursuit's speed boost (multiplayer.js): a gold stretch past the usual top
  // speed, which the knob glides into at full throttle
  const boost = state.mpSpeedBoost || 1;
  if (boost !== lastThrottleBoost) {
    lastThrottleBoost = boost;
    throttleEl.classList.toggle('boosted', boost > 1);
    if (boost > 1) {
      throttleBoost?.style.setProperty('--boost-from', (1 / boost).toFixed(4));
    }
    throttleEl.classList.add('boost-change');
    clearTimeout(boostChangeTimer);
    boostChangeTimer = setTimeout(
      () => throttleEl.classList.remove('boost-change'),
      800
    );
  }
  throttleEl.classList.toggle(
    'in-boost',
    boost > 1 && target > max / boost + 1e-6
  );
  const ktsPerMult = BASE_FLIGHT_SPEED * 60;
  const kts = Math.round(target * ktsPerMult);
  const shownSpeed = displaySpeed(target * ktsPerMult, activePlaneType);
  const maxShownSpeed = displaySpeed(max * ktsPerMult, activePlaneType);
  const {stallKts, levelKts} = planeHandling();
  throttleEl.style.setProperty('--thr', Math.min(1, target / max).toFixed(4));
  // The buggy can't stall: no stall mark or warning colours for it
  const stalls = activePlaneType !== 'buggy';
  throttleEl.classList.toggle('no-stall', !stalls);
  throttleEl.style.setProperty(
    '--stall',
    (stallKts / (max * ktsPerMult)).toFixed(4)
  );
  const unit = speedUnit(activePlaneType);
  throttleEl.setAttribute('aria-valuemax', maxShownSpeed);
  throttleEl.setAttribute('aria-valuenow', shownSpeed);
  throttleEl.setAttribute('aria-valuetext', `${shownSpeed} ${unit}`);
  updateDOM(throttleKts, shownSpeed);
  updateDOM(throttleUnit, unit);
  const zone = !stalls
    ? ''
    : kts < stallKts - 5
      ? 'red'
      : kts < levelKts
        ? 'amber'
        : '';
  if (zone !== lastThrottleZone) {
    if (lastThrottleZone) throttleEl.classList.remove(lastThrottleZone);
    if (zone) throttleEl.classList.add(zone);
    lastThrottleZone = zone;
  }
}

window.addEventListener('blur', () => {
  state.windowJustFocused = false;
  clearInputState();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearInputState();
  }
});

window.addEventListener('focus', () => {
  state.windowJustFocused = true;

  clock.update(); // This "consumes" the time passed while the tab was hidden
});

// Debug menu speed buttons
const speedBtns = document.querySelectorAll('.speed-btn');
speedBtns.forEach((btn) => {
  btn.addEventListener('click', (e) => {
    speedBtns.forEach((b) => b.classList.remove('active'));
    e.target.classList.add('active');
    state.daySpeedMultiplier = parseFloat(e.target.getAttribute('data-speed'));
    updateUrlParams({timeSpeed: state.daySpeedMultiplier});
  });
});

if (typeof state.daySpeedMultiplier !== 'undefined') {
  speedBtns.forEach((b) => {
    if (parseFloat(b.getAttribute('data-speed')) === state.daySpeedMultiplier) {
      b.classList.add('active');
    } else {
      b.classList.remove('active');
    }
  });
}

// Time of day slider
const timeSlider = document.getElementById('debug-time-slider');
const timeSliderVal = document.getElementById('debug-time-val');
if (timeSlider) {
  if (state.manualTimeOfDay !== undefined) {
    timeSlider.value = state.manualTimeOfDay;
    if (timeSliderVal) {
      const hours = state.manualTimeOfDay * 24;
      const hh = Math.floor(hours).toString().padStart(2, '0');
      const mm = Math.floor((hours % 1) * 60)
        .toString()
        .padStart(2, '0');
      timeSliderVal.textContent = `${hh}:${mm}`;
    }
  }

  timeSlider.addEventListener('input', (e) => {
    state.manualTimeOfDay = parseFloat(e.target.value);
    state.heldTimeOfDay = null;
    state.shownTimeOfDay = null;
    state.snapEnvironment = true;

    // Automatically pause time so the user can observe the time they set
    speedBtns.forEach((b) => b.classList.remove('active'));
    const zeroBtn = document.querySelector('.speed-btn[data-speed="0"]');
    if (zeroBtn) zeroBtn.classList.add('active');
    state.daySpeedMultiplier = 0;

    if (timeSliderVal) {
      const hours = state.manualTimeOfDay * 24;
      const hh = Math.floor(hours).toString().padStart(2, '0');
      const mm = Math.floor((hours % 1) * 60)
        .toString()
        .padStart(2, '0');
      timeSliderVal.textContent = `${hh}:${mm}`;
    }
  });

  timeSlider.addEventListener('change', () => {
    updateUrlParams({
      tod: state.manualTimeOfDay.toFixed(4),
      timeSpeed: 0,
    });
  });
}

// --- TIME OF DAY (pause menu Flight tab, T key) ---
// Live is the shared sky; Dawn, Day, Sunset and Night sweep the sun there
// and hold it (game-loop.js updateDayNightCycle). Not saved: each launch
// starts on Live.
const timeOfDayGroup = document.getElementById('time-of-day-group');

function syncTimeOfDayRow() {
  if (!timeOfDayGroup) return;
  const picked = pickedTimeChoice(state.heldTimeOfDay, state.manualTimeOfDay);
  timeOfDayGroup.querySelectorAll('.scheme-btn').forEach((btn) => {
    const active = btn.dataset.time === picked;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', String(active));
    btn.disabled = Boolean(state.show); // (a show has a night of its own)
  });
}
hooks.syncTimeOfDayRow = syncTimeOfDayRow;

function pickTimeOfDay(choice) {
  const held = choice === 'live' ? null : choice;
  if (state.manualTimeOfDay !== undefined) {
    // Takes over from the debug panel's slider or a ?tod= link
    state.shownTimeOfDay = state.manualTimeOfDay;
    state.manualTimeOfDay = undefined;
    state.daySpeedMultiplier = 1;
    speedBtns.forEach((b) =>
      b.classList.toggle('active', b.getAttribute('data-speed') === '1')
    );
  } else if (state.shownTimeOfDay === null && held !== null) {
    // Sweep on from where the live sun is now
    state.shownTimeOfDay = state.currentWarpedProgress;
  }
  if (held === null && state.firstFlightActive) {
    state.firstFlightActive = false;
  }
  state.heldTimeOfDay = held;
  syncTimeOfDayRow();
}

if (timeOfDayGroup) {
  timeOfDayGroup.querySelectorAll('.scheme-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      uiImpactHaptic();
      pickTimeOfDay(btn.dataset.time);
    });
  });
  syncTimeOfDayRow();
}

// T steps through the row's choices in order
inputManager.onTimeToggle = () => {
  const picked = pickedTimeChoice(state.heldTimeOfDay, state.manualTimeOfDay);
  const i = TIME_CHOICES.indexOf(picked ?? 'live');
  pickTimeOfDay(TIME_CHOICES[(i + 1) % TIME_CHOICES.length]);
};

// --- PAUSE MENU TABS (Flight / Settings / Together) ---
const pausePanelsWrap = document.querySelector('#pause-overlay .pause-panels');
// Scoped to Pause: the Journal reuses .pause-tab for its own tabs, and a
// Journal tab click used to switch every Pause panel off (blank Pause menu)
const pauseTabs = document.querySelectorAll('#pause-overlay .pause-tab');
const pausePanels = document.querySelectorAll('#pause-overlay .pause-panel');

function syncPauseScrollCue() {
  if (!pausePanelsWrap) return;
  const active = pausePanelsWrap.querySelector('.pause-panel.active');
  const canScrollDown = Boolean(
    active &&
    active.clientHeight > 0 &&
    active.scrollHeight - active.scrollTop - active.clientHeight > 6
  );
  if (canScrollDown) {
    pausePanelsWrap.dataset.canScrollDown = 'true';
  } else {
    delete pausePanelsWrap.dataset.canScrollDown;
  }
}

pausePanels.forEach((panel) => {
  panel.inert = !panel.classList.contains('active');
  panel.addEventListener('scroll', syncPauseScrollCue, {passive: true});
});
if (pausePanelsWrap && typeof ResizeObserver !== 'undefined') {
  const ro = new ResizeObserver(syncPauseScrollCue);
  ro.observe(pausePanelsWrap);
  pausePanels.forEach((panel) => ro.observe(panel));
}
pauseTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    pauseTabs.forEach((t) => {
      const active = t === tab;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', String(active));
      t.tabIndex = active ? 0 : -1;
    });
    pausePanels.forEach((panel) => {
      const active = panel.dataset.panel === tab.dataset.tab;
      panel.classList.toggle('active', active);
      panel.inert = !active;
    });
    syncPauseScrollCue();
    requestAnimationFrame(syncPauseScrollCue);
  });
});

// ?ui=0: nothing on screen but the game view (see .ui-hidden in style.css).
if (!ChillFlightLogic.SHOW_UI) document.body.classList.add('ui-hidden');

// --- DISMISS LOADING SCREEN ---
const GRAPHICS_WAIT_MS = 15000; // at most (graphicsCaughtUp)
const overlay = document.getElementById('loading-overlay');
if (overlay && renderer) {
  const beginBtn = document.getElementById('begin-btn');
  // Whether START begins with music. The title screen's music toggle changes
  // it; nothing plays or is saved until the game starts.
  let startWithMusic = musicEnabled;
  // Whether the player turned sound off with that toggle (not ?music=0),
  // which silences sound effects too
  let mutedOnTitle = false;

  state.dismissLoadingScreen = (instant = false) => {
    const reducedMotion = Boolean(
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    );
    if (instant) {
      overlay.style.display = 'none';
      refreshThemeChrome();
    } else if (reducedMotion) {
      overlay.style.transition = 'opacity 0.15s ease';
      overlay.style.opacity = '0';
      overlay.style.pointerEvents = 'none';
      requestAnimationFrame(() => refreshThemeChrome());
      setTimeout(() => {
        overlay.style.display = 'none';
        refreshThemeChrome();
      }, 160);
    } else {
      overlay.style.transition = 'opacity 1.25s ease-in-out';
      overlay.style.opacity = '0';
      overlay.style.pointerEvents = 'none';
      requestAnimationFrame(() => refreshThemeChrome());
      setTimeout(() => {
        overlay.style.display = 'none';
        refreshThemeChrome();
      }, 1250);

      // Trigger cinematic camera transition
      if (!state.isFreeCamera) {
        state.isIntroTransitionActive = true;
        state.introTransitionStartTime = performance.now();
        _introCameraPosStart.copy(camera.position);
        _introLookTargetStart.copy(_currentLookTarget);
        _virtualCameraPos.copy(camera.position);
        _virtualLookTarget.copy(_currentLookTarget);
      }
    }

    // Start first-ever solo flight right at Sunrise on launch so slow loads
    // or waiting on Enter VR never burn through sunrise before flight begins
    if (state.firstFlightActive && !state.firstFlightStarted) {
      state.firstFlightStarted = true;
      state.firstFlightElapsed = 0;
    }

    // Unpause the game and clear the clock delta
    state.isPaused = false;
    inputManager.state.isPaused = false;
    state.justResumed = true;
    clock.update();
    hooks.onResume?.();

    // Start music (or not, per the title screen's sound toggle)
    setMusicEnabled(startWithMusic);
    if (mutedOnTitle) setSfxEnabled(false);

    // Initialize sound effects audio graph (defers until first gesture if blocked)
    if (sfxEnabled) initAudioContext();

    // Telemetry: track flight start and transition active screen to flight
    trackFlightStart({start_with_music: startWithMusic});
  };

  const progressContainer = document.getElementById(
    'splash-progress-container'
  );
  const progressBar = document.getElementById('splash-progress-bar');
  const loadingAttrEl = document.getElementById('loading-music-attribution');

  const musicToggle = document.getElementById('splash-music-toggle');
  if (musicToggle) {
    musicToggle.addEventListener('click', () => {
      startWithMusic = !startWithMusic;
      mutedOnTitle = !startWithMusic;
      musicToggle.setAttribute('aria-pressed', String(startWithMusic));
      if (loadingAttrEl) {
        loadingAttrEl.classList.toggle('dimmed', !startWithMusic);
      }
    });
  }

  if (beginBtn) {
    beginBtn.addEventListener('click', () => {
      if (state.vrOnlyFlow) {
        hooks.enterVR?.();
        return;
      }
      state.dismissLoadingScreen(false);
    });
  }

  const splashSettingsBtn = document.getElementById('splash-settings-btn');
  if (splashSettingsBtn) {
    splashSettingsBtn.addEventListener('click', () => {
      overlay.style.display = 'none';
      state.isPaused = true;
      setMusicEnabled(startWithMusic);
      if (mutedOnTitle) setSfxEnabled(false);
      setMusicVolume(MUSIC_PAUSED_VOLUME);
      if (sfxEnabled) initAudioContext();
      updatePauseMenuMusicInfo();
      const pauseOverlayEl = document.getElementById('pause-overlay');
      if (pauseOverlayEl) pauseOverlayEl.style.display = 'flex';
    });
  }

  // The loading screen's last step, so the switch to flying doesn't hitch:
  // - compiles every shader in the scene. three.js otherwise compiles one
  //   the first time something drawn with it is on screen, and START used to
  //   compile ~30 at once (props out of the intro camera's view, hidden
  //   effects). getUniforms() waits for each to finish linking, a step
  //   compileAsync doesn't wait for on browsers without parallel compiling
  // - lets the frame rate monitor start fresh, at full resolution
  // - generates the sound effects' noise loops
  // - starts drawing the map around the plane (minimap.js)
  // Waits until the graphics side has done all it was given, looking now and
  // then. Without parallel compiling, asking after a shader instead stops the
  // page until every shader before it is done too: 4 seconds in all on a
  // Pixel, with the land's workers left waiting for their next piece
  const graphicsCaughtUp = async () => {
    const gl = renderer.getContext();
    const fence = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    const from = performance.now();
    if (fence) gl.flush();
    do {
      await new Promise((r) => setTimeout(r, 10));
    } while (
      fence &&
      !gl.isContextLost() &&
      gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED &&
      performance.now() - from < GRAPHICS_WAIT_MS
    );
    if (fence) gl.deleteSync(fence);
  };
  // Compiles every shader in the scene, then waits for each to link. It
  // runs over and over while the terrain loads (compileWhileLoading), so what
  // each chunk brings is under way at once, then at the end for anything new
  const compileAll = async () => {
    try {
      if (renderer.extensions.has('KHR_parallel_shader_compile')) {
        await renderer.compileAsync(scene, camera);
      } else {
        renderer.compile(scene, camera);
        await graphicsCaughtUp();
      }
      let sliceStart = performance.now();
      for (const program of renderer.info.programs) {
        program.getUniforms();
        if (performance.now() - sliceStart > 30) {
          await new Promise((r) => setTimeout(r, 0));
          sliceStart = performance.now();
        }
      }
    } catch (e) {
      log.warn('Shader warm-up failed', e);
    }
  };
  const loadedShare = () => getChunkLoadingProgress?.() ?? 1;
  const compileWhileLoading = async () => {
    while (loadedShare() < 1) {
      if (!setOutEarly && loadedShare() >= 0.25) {
        setOutEarly = await setUpWarmUps(true);
      }
      await compileAll();
      await new Promise((r) => setTimeout(r, 200));
    }
  };
  let compiling = null;
  let compileFrom = 0;
  let earlyWarmUps = null;
  let setOutEarly = null; // How to put away what was set out early
  // Things that only appear later in flight (road cars, other planes, the
  // lens flare) set out by the plane (hooks.warmUps): once while the terrain
  // loads, so their shaders are prepared meanwhile, and again for the final
  // warm-up pass, as the game may have hidden some of them since
  const setUpWarmUps = async (early = false) => {
    const undos = [];
    for (const warm of hooks.warmUps) {
      try {
        const undo = await warm(planeGroup.position, early);
        if (undo) undos.push(undo);
      } catch (e) {
        log.warn('Warm-up step failed', e);
      }
    }
    return undos;
  };
  const drawAllRound = () => {
    const {fov, aspect} = camera;
    const {order} = camera.rotation;
    const facing = camera.quaternion.clone();
    camera.fov = 100;
    camera.aspect = 1;
    camera.updateProjectionMatrix();
    try {
      for (let quarter = 0; quarter < 4; quarter++) {
        camera.rotation.set(-0.15, (quarter * Math.PI) / 2, 0, 'YXZ');
        camera.updateMatrixWorld();
        renderFrame(scene, camera);
      }
    } finally {
      camera.rotation.order = order;
      camera.quaternion.copy(facing);
      camera.fov = fov;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    }
  };
  const warmUp = async () => {
    const t0 = performance.now();
    await Promise.all([compiling, earlyWarmUps]);
    const tEarly = performance.now();
    const early = renderer.info.programs.length;
    state.isWarmingUp = true;
    let undos = [];
    let tCompiled;
    try {
      // (put away in the opposite order)
      undos = [...(await setUpWarmUps()), ...(setOutEarly ?? [])];
      // Anything the later chunks added, and those
      await compileAll();
      tCompiled = performance.now();
      // One frame drawn with them, shadows included: compileAll doesn't reach
      // the shadow pass's shaders, or the flare's (drawn inside its own
      // onBeforeRender). Snap the sun's shadow box to the plane (and keep it
      // there) and flush globalInstancer first so shadow-casting instanced
      // props compile here instead of rebuilding on the opening flight frames.
      try {
        // As far sunward as updateShadowSnapping (game-loop.js) puts it
        const toSun = dirLight.position.clone().sub(dirLight.target.position);
        if (toSun.lengthSq() < 1e-6) toSun.set(0, 1, 0);
        dirLight.target.position.copy(planeGroup.position);
        dirLight.position
          .copy(planeGroup.position)
          .addScaledVector(toSun.normalize(), SHADOW_SUN_DISTANCE);
        dirLight.updateMatrixWorld();
        dirLight.target.updateMatrixWorld();
        if (globalInstancer) globalInstancer.rebuildAll();
        warmCloudShadows(camera.position);
        renderer.shadowMap.needsUpdate = true;
        renderFrame(scene, camera);
      } catch (e) {
        log.warn('Warm-up frame failed', e);
      } finally {
        for (const undo of undos) undo();
        undos = [];
      }
      // The land and props all round, a quarter at a time: whatever isn't drawn
      // here is sent to the graphics chip when it first comes into view, and
      // most of it did as the camera swung round at takeoff
      try {
        drawAllRound();
      } catch (e) {
        log.warn('Warm-up of the view all round failed', e);
      }
      // Allocate the planar water reflection FBO and run one inverted pass
      // after the shadow map exists (on mid, the boot orbit camera sits above
      // altMax so updateWaterReflection would otherwise wait until intro swoop).
      try {
        warmWaterReflection(scene, camera);
      } catch (e) {
        log.warn('Water reflection warm-up failed', e);
      }
    } finally {
      for (const undo of undos) undo();
      state.isWarmingUp = false;
    }
    const tShaders = performance.now();
    try {
      prebakeSfxBuffers();
    } catch (e) {
      log.warn('Sound warm-up failed', e);
    }
    hooks.warmMap?.();
    // Let the compositor/GPU retire the warm-up frame (and present a clean
    // post-undo frame behind the overlay) before dismissing, then reset DRS so
    // the warm-up delta doesn't carry into the opening flight window.
    await new Promise((r) => requestAnimationFrame(r));
    performanceMonitor.reset();
    state.warmUpMs = {
      from: Math.round(compileFrom), // since the page opened, as is land
      sent: Math.round(terrainWorkerManager.firstSentAt), // the first of the land
      first: Math.round(terrainWorkerManager.firstDoneAt), // and it was done
      land: Math.round(t0),
      early: Math.round(tEarly - t0),
      rest: Math.round(tCompiled - tEarly),
      draw: Math.round(tShaders - tCompiled),
      shaders: renderer.info.programs.length,
      shapes: renderer.info.memory.geometries,
    };
    log.info(
      `Warm-up: shaders ${Math.round(tShaders - t0)} ms (${Math.round(tEarly - t0)} ms waiting for the early ${early}, ${renderer.info.programs.length} in all), sound and map ${Math.round(performance.now() - tShaders)} ms`
    );
  };

  // Always run the progress bar animation first
  if (progressContainer && progressBar) {
    overlay.dataset.booted = '1';
    delete overlay.dataset.failed;
    const stuckEl = document.getElementById('splash-stuck');
    if (stuckEl) stuckEl.hidden = true;
    progressContainer.classList.remove('hidden');
    progressContainer.classList.add('visible');
    // No frames until all is ready: the screen is covered, and the first one
    // held the page up while it set up every shader it needed, one by one
    state.isLoadingUnseen = true;

    const msgEl = document.getElementById('splash-loading-msg');
    const messages = [
      t('Generating terrain chunks...'),
      t('Reticulating splines...'),
      t('Calculating flight paths...'),
      t('Have a chill flight.'),
    ];

    let messageIndex = 0;
    if (msgEl) msgEl.textContent = messages[messageIndex];

    const loadInterval = setInterval(() => {
      const progress = loadedShare();

      // Terrain fills the bar to 90%, the warm-up the rest
      progressBar.style.width = `${progress * 90}%`;

      // Update messages based on progress
      if (msgEl) {
        if (progress > 0.25 && messageIndex === 0) {
          messageIndex = 1;
          msgEl.textContent = messages[messageIndex];
        } else if (progress > 0.5 && messageIndex === 1) {
          messageIndex = 2;
          msgEl.textContent = messages[messageIndex];
        }
      }

      if (!compiling) {
        compileFrom = performance.now();
        compiling = compileWhileLoading();
      }
      if (progress >= 0.25 && !earlyWarmUps) {
        earlyWarmUps = Promise.all(
          hooks.earlyWarmUps.map((fn) =>
            fn().catch((e) => log.warn('Early warm-up step failed', e))
          )
        );
      }

      if (progress >= 1.0) {
        clearInterval(loadInterval);
        warmUp().then(() => {
          state.isLoadingUnseen = false;
          progressBar.style.width = '100%';
          if (msgEl) msgEl.textContent = messages[3];
          onLoaded();
        });
      }
    }, 50);

    const onLoaded = () => {
      if (state.startupReadyMs === null) {
        state.startupReadyMs = Math.round(performance.now());
      }
      trackLoadingDone(state.startupReadyMs);
      // Wait a tiny bit so the progress bar visually reaches 100%
      setTimeout(() => {
        if (state.vrOnlyFlow && !ChillFlightLogic.START_NOW) {
          // Draw a single static 2D backdrop frame for the paused menu, then
          // wait at zero 2D GPU cost for the player to click Enter VR.
          renderFrame(scene, camera);
          const area = document.getElementById('splash-interactive-area');
          if (area) area.classList.add('crossfading');
          progressContainer.classList.remove('visible');
          progressContainer.classList.add('hidden');
          const btnContainer = document.getElementById('splash-btn-container');
          if (btnContainer) {
            btnContainer.classList.remove('hidden');
            btnContainer.classList.add('visible');
          }
          return;
        }
        state.dismissLoadingScreen(ChillFlightLogic.START_NOW);
      }, 150);
    };
  } else {
    // Fallback if elements are missing
    state.dismissLoadingScreen(true);
  }
} else {
  state.dismissLoadingScreen = () => {};
}

inputManager.onAutopilotToggle = () => toggleAutopilot();
hooks.resetSteering = resetSteering;
hooks.updateThrottle = () => updateThrottle(performance.now());

// Track store link clicks on web
const pauseAppStoreLink = document.getElementById('pause-app-store-link');
pauseAppStoreLink?.addEventListener('click', () => {
  trackAppStoreClick('pause_footer');
});

const splashAboutLink = document.getElementById('splash-about-link');
splashAboutLink?.addEventListener('click', () => {
  trackAboutClick('splash');
});
