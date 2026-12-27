// --- GAME STATE & PAUSE LOGIC ---
import {
  applyThrottleDelta,
  checkVRPresenting,
  inputManager,
} from './game-input-bindings.js';
import {MUSIC_PAUSED_VOLUME, MUSIC_VOLUME, setMusicVolume} from './audio.js';
import {syncSfxState} from './sfx.js';
import {updatePauseMenuMusicInfo} from './game-audio-integration.js';
import {state} from './state.js';
import {clock} from './sky.js';
import {hooks} from './hooks.js';
import {trackScreen} from './analytics.js';

export function clearInputState() {
  if (typeof state.mouseX !== 'undefined') state.mouseX = 0;
  if (typeof state.mouseY !== 'undefined') state.mouseY = 0;
  if (typeof state.mouseControlActive !== 'undefined')
    state.mouseControlActive = false;

  inputManager.handleBlur();

  if (typeof state.gyroBasePitch !== 'undefined') {
    state.gyroBasePitch = null;
    state.gyroBaseRoll = null;
  }
  const _joystickBase = document.getElementById('virtual-joystick-base');
  if (_joystickBase) {
    _joystickBase.classList.remove('joystick-visible');
    _joystickBase.classList.add('joystick-hidden');
  }
  const _joystickStick = document.getElementById('virtual-joystick-stick');
  if (_joystickStick) {
    _joystickStick.style.transform = 'translate(-50%, -50%)';
  }
}

var pauseOverlay = document.getElementById('pause-overlay');

export function togglePause() {
  if (state.isPaused && state.vrOnlyFlow && !checkVRPresenting()) {
    hooks.enterVR?.();
    return;
  }
  state.isPaused = !state.isPaused;
  syncSfxState();
  if (state.isPaused) {
    trackScreen('pause');
    if (pauseOverlay) pauseOverlay.style.display = 'flex';
    clearInputState();

    setMusicVolume(MUSIC_PAUSED_VOLUME);

    updatePauseMenuMusicInfo();
    hooks.syncTimeOfDayRow?.();
    hooks.warmMap?.(true);

    if (checkVRPresenting() && hooks.openVRPauseMenu) {
      hooks.openVRPauseMenu();
    }
  } else {
    trackScreen('flight');
    if (pauseOverlay) pauseOverlay.style.display = 'none';
    if (hooks.closeVRPauseMenu) {
      hooks.closeVRPauseMenu();
    }
    // Also close any sub-overlay if it was open
    for (const id of [
      'achievements-overlay',
      'help-overlay',
      'activities-overlay',
      'language-overlay',
    ]) {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    }
    if (
      typeof window !== 'undefined' &&
      hooks.fullscreenMap &&
      hooks.fullscreenMap.isOpen()
    ) {
      hooks.fullscreenMap.close();
    }

    setMusicVolume(MUSIC_VOLUME);

    // In WebXR, `performFrame` ticks `clock.update(xrTimestamp)` continuously
    // while paused using the XRSession clock; calling `clock.update()` with no
    // timestamp here would stamp `performance.now()` and create a large
    // negative delta on the next XR frame.
    if (clock.update && !checkVRPresenting()) clock.update();
    clearInputState(); // wipe any input that bled through from the pause overlay
    state.justResumed = true; // suppress the first animate frame's input application
    hooks.onResume?.();
  }
}

window.addEventListener(
  'wheel',
  (e) => {
    if (
      state.isPaused ||
      (typeof state.isFreeCamera !== 'undefined' && state.isFreeCamera)
    )
      return;
    // Scrolling inside the debug panel shouldn't change throttle speed
    if (e.target && typeof e.target.closest === 'function') {
      if (e.target.closest('#debug-menu')) return;
    }
    // A trackpad pinch zooms the camera instead (input-manager.js)
    if (e.ctrlKey) return;

    // Use e.deltaY to scale the throttle change.
    // This handles both fast trackpad scrolls (many small deltas)
    // and standard mouse wheels (few large deltas, e.g. 100 per notch).
    // e.deltaY > 0 -> scrolling down -> throttle down
    // e.deltaY < 0 -> scrolling up -> throttle up
    const throttleDelta = -e.deltaY * 0.005;

    applyThrottleDelta(throttleDelta);
  },
  {passive: true}
);

var resumeBtn = document.getElementById('resume-btn');
if (resumeBtn) {
  resumeBtn.addEventListener('click', () => {
    togglePause();
  });
}

var pauseVrCta = document.getElementById('pause-vr-cta');
if (pauseVrCta) {
  pauseVrCta.addEventListener('click', () => {
    togglePause();
  });
}

var suppressPauseClickUntil = 0;
export function suppressPauseClick(durationMs = 500) {
  suppressPauseClickUntil = Date.now() + durationMs;
}
export function isPauseClickSuppressed() {
  return Date.now() < suppressPauseClickUntil;
}

if (pauseOverlay) {
  pauseOverlay.addEventListener('click', (e) => {
    if (Date.now() < suppressPauseClickUntil) return;
    if (state.isPaused && state.vrOnlyFlow && !checkVRPresenting()) return;
    if (e.target === pauseOverlay) {
      togglePause();
    }
  });
}

var cockpitUI = document.getElementById('cockpit-ui');
if (cockpitUI) {
  cockpitUI.addEventListener('click', () => {
    // On phones the HUD sits under the map's ✕, so the click a tap sends
    // after closing the map would land here and pause again
    if (Date.now() < suppressPauseClickUntil) return;
    togglePause();
  });
}

// Pause key, and pausing from modules that load earlier (see hooks.js)
inputManager.onPauseToggle = () => {
  if (state.isPaused && state.vrOnlyFlow && !checkVRPresenting()) return;
  if (!state.isPaused && hooks.isRideFading?.()) return;
  togglePause();
};
hooks.togglePause = togglePause;
