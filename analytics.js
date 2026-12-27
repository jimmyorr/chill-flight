// analytics.js
// Central telemetry and event tracking across web (GA4) and native (Firebase Analytics).
import {log} from './logger.js';
import {hooks} from './hooks.js';
import {state} from './state.js';
import {ART_STYLE} from './art-style.js';

let currentScreen = 'splash';
let flightStartTime = null;
let flightStartDistance = 0;
let flightCrashCount = 0;
let flightSessionActive = false;
// Whether a flight has started this visit (so one resumes after backgrounding)
let flightStarted = false;
let milestoneTimers = [];

// --- Stutter tracking (frame gaps while flying) ---
// A frame that takes over SMALL_HITCH_MS to reach the screen is a small
// hitch, over BIG_HITCH_MS a big one. Each big one also sends a `stutter`
// event (at most MAX_STUTTER_EVENTS per flight) with what was going on, and
// flight_end carries the counts, so GA can give hitches per minute flown and
// the share of players who see any, by app version.
const SMALL_HITCH_MS = 100;
const BIG_HITCH_MS = 250;
const MAX_STUTTER_EVENTS = 5;
let smallHitches = 0;
let bigHitches = 0;
let worstHitchMs = 0;
let stutterEventsSent = 0;
// Time spent paused this flight, left out of duration_sec
let pausedMs = 0;
let pauseStartedAt = null;
// The next frame's gap covers a pause, a hidden tab or the flight starting,
// so it isn't a hitch
let skipNextFrame = true;
let lastVisibilityChange = -Infinity;

/**
 * Dispatches an event to Google Analytics (web) and Firebase Analytics (native).
 * Safe to call in any environment; no-op if gtag is not available or analytics is disabled.
 */
export function trackEvent(name, params = {}) {
  try {
    if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
      window.gtag('event', name, params);
    }
  } catch (err) {
    log.warn('[Analytics] Failed to send event:', name, err);
  }
}

/**
 * Updates the active screen name.
 * On native, this maps to Firebase setCurrentScreen to prevent raw
 * UIViewController/MainActivity class names from overtaking screen metrics.
 */
export function trackScreen(screenName) {
  if (!screenName || screenName === currentScreen) return;
  currentScreen = screenName;
  trackEvent('screen_view', {
    screen_name: screenName,
    screen_class: screenName,
  });
}

function clearMilestones() {
  for (const timer of milestoneTimers) {
    clearTimeout(timer);
  }
  milestoneTimers = [];
}

function scheduleMilestones() {
  clearMilestones();
  const intervals = [
    {label: '30s', sec: 30},
    {label: '2m', sec: 120},
    {label: '5m', sec: 300},
    {label: '10m', sec: 600},
  ];
  for (const {label, sec} of intervals) {
    const id = setTimeout(() => {
      if (flightSessionActive) {
        trackEvent('flight_milestone', {
          milestone: label,
          // Not duration_sec: GA sums that across events for "Flight
          // seconds", which should count flight_end's only
          milestone_sec: sec,
        });
      }
    }, sec * 1000);
    milestoneTimers.push(id);
  }
}

/**
 * Triggered when the player leaves the splash screen and begins flying.
 */
export function trackFlightStart(extraParams = {}) {
  flightStarted = true;
  flightStartTime = performance.now();
  flightStartDistance = state.lifetimeDistanceTravelled || 0;
  flightCrashCount = 0;
  flightSessionActive = true;
  smallHitches = 0;
  bigHitches = 0;
  worstHitchMs = 0;
  stutterEventsSent = 0;
  pausedMs = 0;
  pauseStartedAt = null;
  skipNextFrame = true;

  const planeType = state.planeType || 'biplane';
  const artStyle = ART_STYLE;
  // The preset in use, whether picked or auto-detected
  const preset = state.graphicsPreset || 'auto';
  const controlScheme = state.currentControlScheme || 'joystick';

  trackScreen('flight');
  trackEvent('flight_start', {
    plane_type: planeType,
    art_style: artStyle,
    graphics_preset: preset,
    control_scheme: controlScheme,
    ...extraParams,
  });

  scheduleMilestones();
}

/**
 * Triggered when a flight concludes (e.g. unload, backgrounding, crash, or pause).
 */
export function trackFlightEnd(reason = 'unload') {
  if (!flightSessionActive || flightStartTime === null) return;

  const now = performance.now();
  const durationSec = Math.max(0, Math.round(flightActiveMs(now) / 1000));
  const currentLifetime = state.lifetimeDistanceTravelled || 0;
  const sessionDistance = state.sessionDistanceTravelled || 0;
  const deltaDistance = Math.max(
    0,
    currentLifetime > flightStartDistance
      ? currentLifetime - flightStartDistance
      : sessionDistance
  );
  const distanceKm = Math.round((deltaDistance / 1000) * 10) / 10;

  trackEvent('flight_end', {
    reason,
    duration_sec: durationSec,
    distance_km: distanceKm,
    crash_count: flightCrashCount,
    hitch_small_count: smallHitches,
    hitch_big_count: bigHitches,
    hitch_worst_ms: Math.round(worstHitchMs),
    app_version: appVersion(),
    transport_type: 'beacon',
  });

  clearMilestones();
  flightSessionActive = false;
  flightStartTime = null;
}

function flightActiveMs(now) {
  const pausedNow = pauseStartedAt === null ? 0 : now - pauseStartedAt;
  return Math.max(0, now - flightStartTime - pausedMs - pausedNow);
}

function appVersion() {
  return (typeof window !== 'undefined' && window.__APP_VERSION__) || 'dev';
}

function mapState() {
  if (hooks.fullscreenMap?.isOpen?.()) return 'full';
  if (hooks.minimap?.isVisible?.()) return 'mini';
  return 'none';
}

/**
 * Called by the game loop once per drawn frame with the time since the last
 * one (ms, from the browser's frame timestamps, before any clamping).
 * Counts hitches while flying; ignores the loading screen and pause (both
 * paused), the frame after a pause or a hidden tab, and time outside a flight.
 */
export function trackFrameGap(gapMs) {
  const now = performance.now();
  if (state.isPaused) {
    if (pauseStartedAt === null) pauseStartedAt = now;
    skipNextFrame = true;
    return;
  }
  if (pauseStartedAt !== null) {
    if (flightSessionActive) pausedMs += now - pauseStartedAt;
    pauseStartedAt = null;
  }
  // Dev tools drain chunks with no frame budget on purpose
  if (!flightSessionActive || state.fastChunkDrain) return;
  if (skipNextFrame) {
    skipNextFrame = false;
    return;
  }
  if (!(gapMs > SMALL_HITCH_MS)) return;
  // The browser stops drawing a hidden tab, so the first frame back has a
  // long gap that the player never saw
  if (
    (typeof document !== 'undefined' && document.hidden) ||
    now - lastVisibilityChange < gapMs + 50
  ) {
    return;
  }

  if (gapMs > worstHitchMs) worstHitchMs = gapMs;
  if (gapMs <= BIG_HITCH_MS) {
    smallHitches++;
    return;
  }
  bigHitches++;
  if (stutterEventsSent >= MAX_STUTTER_EVENTS) return;
  stutterEventsSent++;
  const queued = state.chunkQueue ? state.chunkQueue.length : 0;
  trackEvent('stutter', {
    frame_ms: Math.round(gapMs),
    flight_sec: Math.round(flightActiveMs(now) / 1000),
    chunks_queued: queued,
    loading_chunks: queued > 0 ? 1 : 0,
    intro: state.isIntroTransitionActive ? 1 : 0,
    map_open: mapState(),
    vehicle: state.planeType || 'biplane',
    camera_mode: state.cameraMode || 'unknown',
    graphics_preset: state.graphicsPreset || 'auto',
    art_style: ART_STYLE,
    app_version: appVersion(),
  });
}

/**
 * Tracks a crash event and increments the session crash counter.
 */
export function trackFlightCrash(details = {}) {
  flightCrashCount++;
  trackEvent('plane_crash', {
    crash_number: flightCrashCount,
    ...details,
  });
}

/**
 * Standard GA4 recommended event for achievements: unlock_achievement.
 */
export function trackAchievement(achievementId, title) {
  trackEvent('unlock_achievement', {
    achievement_id: achievementId,
    achievement_name: title,
  });
}

/**
 * Tracks vehicle/plane switching.
 */
export function trackVehicleSelect(vehicleType) {
  trackEvent('select_vehicle', {
    vehicle_type: vehicleType,
  });
}

/**
 * Tracks clicks on the App Store badge or download links on web.
 */
export function trackAppStoreClick(placement = 'settings_footer') {
  trackEvent('app_store_click', {
    placement,
    destination: 'ios_app_store',
  });
}

/**
 * Tracks clicks on the splash screen's About link (chillflight.app/about).
 */
export function trackAboutClick(placement = 'splash') {
  trackEvent('about_click', {placement});
}

/**
 * Tracks social/multiplayer sharing actions.
 */
export function trackShare(method, contentType = 'multiplayer_invite') {
  trackEvent('share', {
    method,
    content_type: contentType,
  });
}

// --- Before the first flight ---
// Whether the loading screen finished (START showing), and when
let loadingDoneAt = null;
let leftBeforeStartSent = false;

/**
 * The loading screen finished: START is showing (or the flight starts now).
 */
export function trackLoadingDone(loadMs) {
  if (loadingDoneAt !== null) return;
  loadingDoneAt = performance.now();
  trackEvent('loading_done', {
    load_sec: Math.round(loadMs / 100) / 10,
    graphics_preset: state.graphicsPreset || 'auto',
    app_version: appVersion(),
  });
}

// The page closed (or the app went to the background) before any flight:
// still loading, or sitting on the START screen
function trackLeftBeforeStart() {
  if (flightStarted || leftBeforeStartSent) return;
  leftBeforeStartSent = true;
  trackEvent('left_before_start', {
    stage: loadingDoneAt === null ? 'loading' : 'start_screen',
    wait_sec: Math.round(performance.now() / 1000),
    app_version: appVersion(),
    transport_type: 'beacon',
  });
}

// --- Jobs, warps and settings ---
/**
 * A job offer answered, finished or dropped (jobs.js).
 */
export function trackJob(action, job = {}) {
  trackEvent(`job_${action}`, {
    job_id: job.id || 'unknown',
    person: job.person || 'unknown',
  });
}

/**
 * A warp from the map (minimap.js): to a named place, or a dropped pin.
 */
export function trackWarp(placeName) {
  trackEvent('map_warp', {
    warp_to: placeName || 'pin',
    vehicle: state.planeType || 'biplane',
  });
}

// Settings picked in the pause menu, the splash settings or the language
// picker: segmented buttons by their data attribute, switches by id
const SETTING_BUTTONS = {
  'data-appearance': 'appearance',
  'data-preset': 'graphics_preset',
  'data-art-style': 'art_style',
  'data-scheme': 'control_scheme',
  'data-sensitivity': 'sensitivity',
  'data-lang': 'language',
};
const SETTING_SWITCHES = {
  'music-toggle-input': 'music',
  'sfx-toggle-input': 'sfx',
  'zen-toggle-input': 'zen',
  'invert-y-input': 'invert_y',
  'disable-mouse-input': 'disable_mouse',
  'racing-help-input': 'racing_help',
  'haptics-input': 'haptics',
  'music-mode-select': 'music_mode',
};

function trackSetting(setting, value) {
  trackEvent('settings_change', {setting, setting_value: String(value)});
}

if (typeof document !== 'undefined') {
  // Capture, so the button's own handler hasn't marked it active yet
  document.addEventListener(
    'click',
    (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      for (const [attr, setting] of Object.entries(SETTING_BUTTONS)) {
        const btn = target.closest(`[${attr}]`);
        if (!btn) continue;
        const already =
          btn.classList.contains('active') ||
          btn.getAttribute('aria-checked') === 'true' ||
          btn.getAttribute('aria-pressed') === 'true';
        if (!already) trackSetting(setting, btn.getAttribute(attr));
        return;
      }
    },
    true
  );
  document.addEventListener('change', (e) => {
    const el = e.target;
    const setting = el && SETTING_SWITCHES[el.id];
    if (!setting) return;
    trackSetting(
      setting,
      el.type === 'checkbox' ? (el.checked ? 'on' : 'off') : el.value
    );
  });
}

// A flight that ended because the app was backgrounded (or the page hidden
// into the back/forward cache) starts again when the player comes back
function resumeFlight() {
  if (flightStarted && !flightSessionActive) trackFlightStart({resumed: true});
}

// Hooks for native backgrounding from native-adapter.js
hooks.onBackground = () => {
  trackLeftBeforeStart();
  trackFlightEnd('backgrounded');
};
hooks.onForeground = resumeFlight;

// Global lifecycle listeners for session end on web
if (typeof window !== 'undefined') {
  const handleUnload = () => {
    trackLeftBeforeStart();
    trackFlightEnd('pagehide');
  };
  window.addEventListener('pagehide', handleUnload);
  window.addEventListener('beforeunload', handleUnload);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      lastVisibilityChange = performance.now();
      skipNextFrame = true;
    });
  }
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) resumeFlight();
  });
}
