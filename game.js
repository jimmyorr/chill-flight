import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {hooks} from './hooks.js';
import {t} from './i18n.js';
import {
  _daySky,
  applyCustomSkyColors,
  camera,
  currentPaletteSeed,
  isCustomPalette,
  isManualPalette,
  nextSkyPalette,
  renderer,
  selectedPalette,
} from './sky.js';
import {
  activePlaneType,
  applyPlayerLivery,
  planeGroup,
  setActivePlane,
} from './airplane.js';
import {updateChunks} from './terrain-chunks.js';
import {
  _lastChunkUpdatePos,
  currentCinematicIndex,
  inputManager,
} from './game-input-bindings.js';
import {
  applyGraphicsPreset,
  initDebugUI,
  syncGraphicsPresetUI,
} from './debug-ui.js';
import {trackVehicleSelect} from './analytics.js';
import {state} from './state.js';
import {updateUrlParams} from './constants.js';
import {detectGraphicsPreset} from './native-adapter.js';
import {
  hapticsAvailable,
  isHapticsEnabled,
  setHapticsEnabled,
} from './haptics.js';
import {boatHash, initLighthouse} from './terrain-geometry.js';
import {
  FIRST_FLIGHT,
  shouldUseFirstFlightAtmosphere,
} from './time-of-day-logic.js';

typeof state.daySpeedMultiplier !== 'undefined' ? state.daySpeedMultiplier : 1;

// --- GAME LOOP, INPUT & CONTROLS ---
// Dependencies: THREE, scene, camera, renderer, planeGroup, propGroup, skyGroup,
//               moonMesh, dirLight, hemiLight, starsMat, timeOfDay, daySpeedMultiplier,
//               houseWindowMats, chunks, updateChunks, getElevation,
//               CHUNK_SIZE, WATER_LEVEL, BASE_FLIGHT_SPEED, TURN_SPEED, flightSpeedMultiplier,
//               pontoonGroup, pontoonL, pontoonR, hingeLF, hingeLB, hingeRF, hingeRB,
//               headlight, headlightGlow,
//               musicEnabled, setMusicEnabled

// --- Distance Tracking ---
state.lifetimeDistanceTravelled = parseFloat(
  localStorage.getItem('chill_flight_lifetime_distance') || '0'
);

// Intro Cinematic Transition
export var _introCameraPosStart = new THREE.Vector3();
export var _introLookTargetStart = new THREE.Vector3();
export var _virtualCameraPos = new THREE.Vector3();
export var _virtualLookTarget = new THREE.Vector3();

export const CINEMATIC_CONFIGS = [
  {
    offset: new THREE.Vector3(40, 10, 40),
    lookOffset: new THREE.Vector3(0, 5, -10),
    fov: 65,
  }, // Side-on follow
  {
    offset: new THREE.Vector3(0, -15, -60),
    lookOffset: new THREE.Vector3(0, 0, 5),
    fov: 80,
  }, // From below-front (low angle)
  {
    offset: new THREE.Vector3(-50, 20, 30),
    lookOffset: new THREE.Vector3(0, 0, -20),
    fov: 60,
  }, // Front-quarter
  {
    offset: new THREE.Vector3(0, 80, 20),
    lookOffset: new THREE.Vector3(0, 0, -30),
    fov: 75,
  }, // High-angle vertical
  {
    offset: new THREE.Vector3(80, 5, -20),
    lookOffset: new THREE.Vector3(0, 0, 10),
    fov: 50,
  }, // Wing-tip view
];

// ?camOffset= (with optional camLook and fov), or ?camFrame= (such as
// world-track with camX/camY/camZ), prepends a custom cinematic view so
// cinematic mode starts on it.
const startWorldTrackPos =
  ChillFlightLogic.START_CAM_FRAME === 'world-track'
    ? [
        ChillFlightLogic.START_CAM_X ??
          planeGroup.position.x +
            (ChillFlightLogic.START_CAM_OFFSET?.[0] ??
              CINEMATIC_CONFIGS[0].offset.x),
        ChillFlightLogic.START_CAM_Y ??
          planeGroup.position.y +
            (ChillFlightLogic.START_CAM_OFFSET?.[1] ??
              CINEMATIC_CONFIGS[0].offset.y),
        ChillFlightLogic.START_CAM_Z ??
          planeGroup.position.z +
            (ChillFlightLogic.START_CAM_OFFSET?.[2] ??
              CINEMATIC_CONFIGS[0].offset.z),
      ]
    : null;
if (ChillFlightLogic.START_CAM_OFFSET || ChillFlightLogic.START_CAM_FRAME) {
  const fallbackOffset = CINEMATIC_CONFIGS[0].offset;
  CINEMATIC_CONFIGS.unshift({
    offset: startWorldTrackPos
      ? new THREE.Vector3(...startWorldTrackPos)
      : ChillFlightLogic.START_CAM_OFFSET
        ? new THREE.Vector3(...ChillFlightLogic.START_CAM_OFFSET)
        : fallbackOffset.clone(),
    lookOffset: new THREE.Vector3(
      ...(ChillFlightLogic.START_CAM_LOOK || [0, 0, 0])
    ),
    fov: ChillFlightLogic.START_FOV ?? 65,
    isWorldPos: Boolean(startWorldTrackPos),
  });
}
const startCinematicConfig =
  CINEMATIC_CONFIGS[currentCinematicIndex] || CINEMATIC_CONFIGS[0];

export const _idealCameraPos_Cinematic = new THREE.Vector3();
export const _idealLookTarget_Cinematic = new THREE.Vector3();

export const _cinematicOffsetCurrent = new THREE.Vector3().copy(
  startCinematicConfig.offset
);
export const _cinematicLookTargetCurrent = new THREE.Vector3().copy(
  startCinematicConfig.lookOffset
);
export const _cinematicStableMatrix = new THREE.Matrix4();
export const _cinematicStableQuat = new THREE.Quaternion();

let _lastResizeW = typeof window !== 'undefined' ? window.innerWidth || 1 : 1;
let _lastResizeH = typeof window !== 'undefined' ? window.innerHeight || 1 : 1;

function onWindowResize() {
  if (!camera || !renderer) return;
  const width = window.innerWidth || 1;
  const height = window.innerHeight || 1;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  if (!renderer.xr || !renderer.xr.isPresenting) {
    if (width !== _lastResizeW || height !== _lastResizeH) {
      _lastResizeW = width;
      _lastResizeH = height;
      renderer.setSize(width, height);
    }
  }
}

window.addEventListener('resize', onWindowResize);

// --- EXPLOSIONS ---

// --- WEBXR VR SESSION CONTROLS ---
export var vrBtn = document.getElementById('vr-btn');
export var hudVrBtn = document.getElementById('hud-vr-btn');
export var hudVrBtnLabel = document.getElementById('hud-vr-btn-label');
export var mapVrBtn = document.getElementById('fullscreen-map-vr-btn');
export var vrBtnLabel = document.getElementById('vr-btn-label');

if (
  typeof navigator !== 'undefined' &&
  navigator.xr &&
  typeof navigator.xr.isSessionSupported === 'function'
) {
  navigator.xr
    .isSessionSupported('immersive-vr')
    .then((supported) => {
      // Phones report immersive VR too (Android Chrome's Cardboard-style
      // phone VR), which this game doesn't support well; only offer VR in
      // headset browsers, whose user agents also say Android
      const ua = navigator.userAgent || '';
      const isHeadset = ChillFlightLogic.isVRHeadsetUserAgent(ua);
      const isPhone =
        navigator.userAgentData?.mobile === true ||
        /Android|iPhone|iPad|Mobi/i.test(ua);
      const enforceVROnly = ChillFlightLogic.shouldEnforceVROnly({
        ua,
        xrSupported: supported,
      });
      state.vrOnlyFlow = enforceVROnly;
      if (!enforceVROnly) {
        state.vrSplashSkipRender = false;
      }
      if (enforceVROnly) {
        const beginBtnEl = document.getElementById('begin-btn');
        if (beginBtnEl) beginBtnEl.textContent = t('Enter VR');
        const splashSettingsEl = document.getElementById('splash-settings-btn');
        if (splashSettingsEl) splashSettingsEl.hidden = false;
        const resumeBtnEl = document.getElementById('resume-btn');
        if (resumeBtnEl) resumeBtnEl.hidden = true;
        const pauseVrCtaEl = document.getElementById('pause-vr-cta');
        if (pauseVrCtaEl) pauseVrCtaEl.hidden = false;
        const mapResumeBtnEl = document.getElementById(
          'fullscreen-map-resume-btn'
        );
        if (mapResumeBtnEl) {
          mapResumeBtnEl.textContent = t('Enter VR');
          mapResumeBtnEl.classList.add('vr-enter-cta');
        }
        if (vrBtn) vrBtn.style.display = 'none';
        if (hudVrBtn) hudVrBtn.style.display = 'none';
        if (mapVrBtn) mapVrBtn.style.display = 'none';
      } else if (supported && (isHeadset || !isPhone)) {
        if (vrBtn) vrBtn.style.display = '';
        if (hudVrBtn) hudVrBtn.style.display = '';
        if (mapVrBtn) mapVrBtn.style.display = '';
      }
    })
    .catch(() => {});
}

// --- MAIN GAME LOOP ---
// The last frame's time step (game-loop.js), before the first frame
state.smoothedDelta = 1 / 60;

// --- PERSISTENCE ---
const planeSelectGroupInit = document.getElementById('plane-select-group');
if (planeSelectGroupInit) {
  const currentPlane = activePlaneType || 'biplane';
  planeSelectGroupInit.querySelectorAll('.scheme-btn').forEach((btn) => {
    const active = btn.getAttribute('data-plane') === currentPlane;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', String(active));
  });

  planeSelectGroupInit.addEventListener('click', (e) => {
    const btn = e.target.closest('.scheme-btn');
    if (btn) {
      const planeType = btn.getAttribute('data-plane');

      // (you're back in it, where you got on)
      hooks.leaveRide?.();
      setActivePlane(planeType);
      trackVehicleSelect(planeType);
    }
  });
}

function liveryColorLabel(index) {
  switch (index) {
    case 0:
      return t('Coral');
    case 1:
      return t('Teal');
    case 2:
      return t('Spruce');
    case 3:
      return t('Cobalt');
    case 4:
      return t('Coastal');
    case 5:
      return t('Sand');
    case 6:
      return t('Burgundy');
    default:
      return t('Ochre');
  }
}

const colorOptionsInit = document.getElementById('plane-color-options');
if (colorOptionsInit && typeof state.planeColor !== 'undefined') {
  colorOptionsInit.innerHTML = ''; // Clear fallback or existing content
  ChillFlightLogic.PLANE_LIVERIES.forEach((livery, idx) => {
    const color = livery.paint;
    const sw = document.createElement('button');
    sw.type = 'button';
    const active = color === state.planeColor;
    sw.className = 'color-swatch' + (active ? ' active' : '');
    sw.setAttribute('role', 'radio');
    sw.setAttribute('aria-checked', String(active));
    const label = liveryColorLabel(idx);
    sw.setAttribute('aria-label', label);
    sw.setAttribute('title', label);
    sw.tabIndex = active ? 0 : -1;
    sw.setAttribute('data-color', color);
    const bodyHex = '#' + livery.body.toString(16).padStart(6, '0');
    const accentHex = '#' + livery.accent.toString(16).padStart(6, '0');
    sw.style.background = `linear-gradient(135deg, ${bodyHex} 50%, ${accentHex} 50%) border-box`;
    colorOptionsInit.appendChild(sw);
  });

  colorOptionsInit.addEventListener('click', (e) => {
    const target = e.target.closest('.color-swatch');
    if (target) {
      state.planeColor = parseInt(target.getAttribute('data-color'));
      localStorage.setItem('chill_flight_color', state.planeColor.toString());
      applyPlayerLivery(state.planeColor);
      colorOptionsInit.querySelectorAll('.color-swatch').forEach((sw) => {
        const active =
          parseInt(sw.getAttribute('data-color')) === state.planeColor;
        sw.classList.toggle('active', active);
        sw.setAttribute('aria-checked', String(active));
        sw.tabIndex = active ? 0 : -1;
      });
    }
  });
}

const isNativeApp =
  typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();

const savedInvertY = localStorage.getItem('chill_flight_invert_y');
if (savedInvertY !== null) {
  state.invertYAxis = savedInvertY === 'true';
}
const invertYInput = document.getElementById('invert-y-input');
if (invertYInput) {
  invertYInput.checked = state.invertYAxis;
  invertYInput.addEventListener('change', (e) => {
    state.invertYAxis = e.target.checked;
    localStorage.setItem('chill_flight_invert_y', state.invertYAxis);
  });
}

// Mouse steering (the cursor flies the plane). Stored as
// chill_flight_disable_mouse = 'true' when off, so the old "Disable mouse"
// choice carries over. Off by default where the switch shows from the start
// (desktop), so clicking menus doesn't swing the plane; phones, tablets and
// the apps keep their old default.
const savedDisableMouse = localStorage.getItem('chill_flight_disable_mouse');
if (savedDisableMouse !== null) {
  state.disableMouse = savedDisableMouse === 'true';
}
const disableMouseRow = document.getElementById('disable-mouse-row');
const disableMouseInput = document.getElementById('disable-mouse-input');
if (disableMouseRow && disableMouseInput) {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const hasFinePointer = Boolean(
    typeof window !== 'undefined' &&
    window.matchMedia?.('(pointer: fine)').matches
  );
  const hasHover = Boolean(
    typeof window !== 'undefined' &&
    window.matchMedia?.('(hover: hover)').matches
  );
  const showInitially = ChillFlightLogic.shouldShowDisableMouseSetting({
    ua,
    isNative: isNativeApp,
    hasFinePointer,
    hasHover,
    keyboardDetected: state.disableMouse,
  });
  if (showInitially) {
    if (savedDisableMouse === null) state.disableMouse = true;
    disableMouseRow.style.display = '';
  } else if (!ChillFlightLogic.isVRHeadsetUserAgent(ua)) {
    const revealDisableMouseOnKey = (e) => {
      if (
        e.isTrusted &&
        e.key &&
        e.key !== 'Unidentified' &&
        e.keyCode !== 229 &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName)
      ) {
        disableMouseRow.style.display = '';
        window.removeEventListener('keydown', revealDisableMouseOnKey);
      }
    };
    window.addEventListener('keydown', revealDisableMouseOnKey);
  }
  // The switch reads "Mouse steering", so checked = steering on
  disableMouseInput.checked = !state.disableMouse;
  disableMouseInput.addEventListener('change', (e) => {
    state.disableMouse = !e.target.checked;
    localStorage.setItem('chill_flight_disable_mouse', state.disableMouse);
    if (state.disableMouse) {
      state.mouseX = 0;
      state.mouseY = 0;
      state.mouseControlActive = false;
      inputManager.resetMouseSteering();
    }
  });
}

// Racing help on tracks (buggy.js, race-track.js)
const racingHelpInput = document.getElementById('racing-help-input');
if (racingHelpInput) {
  racingHelpInput.checked = state.racingHelp;
  racingHelpInput.addEventListener('change', (e) => {
    state.racingHelp = e.target.checked;
    state.racingHelpMode = state.racingHelp ? 'all' : 'off';
    try {
      localStorage.setItem(
        'chill_flight_racing_help',
        String(state.racingHelp)
      );
    } catch {
      // Storage unavailable
    }
    if (!state.racingHelp) hooks.resetTrackAssist?.();
  });
}

// Haptics only work in the iOS/Android apps, so the switch hides elsewhere
const hapticsRow = document.getElementById('haptics-row');
const hapticsInput = document.getElementById('haptics-input');
if (hapticsRow && hapticsInput && hapticsAvailable()) {
  hapticsRow.style.display = '';
  hapticsInput.checked = isHapticsEnabled();
  hapticsInput.addEventListener('change', (e) => {
    setHapticsEnabled(e.target.checked);
  });
}

state.gyroEnabled = state.currentControlScheme === 'gyro';

export var gyroSensitivity = 60.0; // Hardcoded to low sensitivity (60 degrees for max control response) as requested

export var controlSchemeToggle = document.getElementById(
  'control-scheme-toggle'
);
export var gyroSchemeBtn = document.getElementById('gyro-scheme-btn');

// --- PERFORMANCE SETTINGS ---
state.frameMinDelay = 1000 / 60;

// Apply initial graphics preset
const urlPreset =
  ChillFlightLogic.GRAPHICS_PRESET &&
  ['low', 'mid', 'high', 'ultra'].includes(ChillFlightLogic.GRAPHICS_PRESET)
    ? ChillFlightLogic.GRAPHICS_PRESET
    : null;

const savedPresetRaw = localStorage.getItem('chill_flight_graphics_preset');
const savedPreset =
  isNativeApp &&
  savedPresetRaw === 'low' &&
  !localStorage.getItem('chill_flight_graphics_preset_manual') &&
  localStorage.getItem('chill_flight_graphics_autodetect_v') !== '2'
    ? null
    : savedPresetRaw;
export var initialPreset = urlPreset || savedPreset;
if (typeof window !== 'undefined') window.initialPreset = initialPreset;

if (initialPreset) {
  syncGraphicsPresetUI(initialPreset);
  applyGraphicsPreset(initialPreset);
} else if (detectGraphicsPreset) {
  detectGraphicsPreset().then((detected) => {
    syncGraphicsPresetUI(detected);
    applyGraphicsPreset(detected);
  });
} else {
  const defaultPreset = 'mid';
  syncGraphicsPresetUI(defaultPreset);
  applyGraphicsPreset(defaultPreset);
}

// Setup timeOfDay before chunk gen. First-ever solo players start at Sunrise
// (0.268) with dry partly-cloudy skies, anchored again on loading dismissal.
state.firstFlightActive = shouldUseFirstFlightAtmosphere({
  playedBefore: ChillFlightLogic.PLAYED_BEFORE,
  roomParam: ChillFlightLogic.ROOM_PARAM,
  startTod: ChillFlightLogic.START_TOD,
  startClock: ChillFlightLogic.START_CLOCK,
});
if (state.firstFlightActive) {
  state.timeOfDay = FIRST_FLIGHT.tod * Math.PI * 2;
} else {
  const secondsInCycleFirst = (Date.now() % 360000) / 1000;
  const currentWarpedProgressFirst =
    ChillFlightLogic.computeTimeOfDay(secondsInCycleFirst);
  state.timeOfDay = currentWarpedProgressFirst * Math.PI * 2;
}

initLighthouse();

// Optimization: Pre-allocate reusable objects for the animate loop to prevent GC stutter
export const _cameraOffset = new THREE.Vector3(0, 0, 0);
export const _cameraAnchorQuat = new THREE.Quaternion();
export const _cameraAnchorMatrix = new THREE.Matrix4();
export var _idealCameraPos = new THREE.Vector3(0, 0, 0);
export const _lookOffset = new THREE.Vector3(0, 0, -20);
export const _idealLookTarget = new THREE.Vector3(0, 0, 0);
export var _currentLookTarget = new THREE.Vector3(0, 0, 0);
export const _idealUp = new THREE.Vector3(0, 1, 0);
export const _upVector = new THREE.Vector3(0, 1, 0);
export const _yAxis = new THREE.Vector3(0, 1, 0);
export const _idealCameraPos_Follow = new THREE.Vector3();
export const _idealCameraPos_FirstPerson = new THREE.Vector3();
export const _idealCameraPos_TopDown = new THREE.Vector3();
export const _idealLookTarget_Follow = new THREE.Vector3();
export const _idealLookTarget_FirstPerson = new THREE.Vector3();
export const _idealLookTarget_TopDown = new THREE.Vector3();
export const _up_Follow = new THREE.Vector3();
export const _up_FirstPerson = new THREE.Vector3();
export const _up_TopDown = new THREE.Vector3();
export const _freeCamFwd = new THREE.Vector3();
export const _freeCamSide = new THREE.Vector3();

// Optimization: Pre-allocate colors for sky gradients
export const _uncloudedSkyColor = new THREE.Color();
export const _uncloudedFogColor = new THREE.Color();
export const _sunriseSky = new THREE.Color();
export const _goldenSky = new THREE.Color();
export const _sunsetSky = new THREE.Color();
export const _goldenSunsetSky = new THREE.Color();

let splashPaletteInitialized = false;

function updateSkyBaseColors(palette) {
  if (palette && palette.day !== undefined) {
    _daySky.setHex(palette.day);
  }
  const top = new THREE.Color(palette.top);
  const bottom = new THREE.Color(palette.bottom);

  // Sunrise/sunset zenith: the palette's zenith color. Mixing in the warm
  // horizon color (complementary to the blue zenith) turns it grey, so the
  // warm colors stay at the horizon (see skyColorAt in constants.js).
  _sunriseSky.copy(top);
  _sunsetSky.copy(top);

  // Golden hour keeps the zenith a clean atmospheric blue (mixing the
  // complementary orange horizon into the blue zenith muddied it to taupe):
  // slightly airier cerulean at dawn, deeper cobalt at dusk.
  _goldenSky.copy(top).lerp(new THREE.Color(0x5288c8), 0.22);
  _goldenSunsetSky.copy(top).lerp(new THREE.Color(0x1b3668), 0.18);

  // Update Splash Screen Background
  const overlay = document.getElementById('loading-overlay');
  if (overlay) {
    if (
      !splashPaletteInitialized &&
      !isCustomPalette &&
      overlay.style.getPropertyValue('--splash-bg-top')
    ) {
      splashPaletteInitialized = true;
      return;
    }
    splashPaletteInitialized = true;

    // Keep it dark but clearly influenced by the current colors
    const topHSL = {};
    top.getHSL(topHSL);
    const bottomHSL = {};
    bottom.getHSL(bottomHSL);

    // Keep saturation relatively high, but drastically drop lightness for background
    const darkTop = new THREE.Color()
      .setHSL(topHSL.h, Math.max(topHSL.s, 0.5), 0.18)
      .getStyle();
    const darkBottom = new THREE.Color()
      .setHSL(bottomHSL.h, Math.max(bottomHSL.s, 0.5), 0.08)
      .getStyle();

    // Set Dynamic Accent Colors for the Button
    const accentColor = bottom.clone().multiplyScalar(1.2).getStyle();
    const accentGlow = bottom.clone().multiplyScalar(1.2);
    const glowStyle = `rgba(${Math.round(accentGlow.r * 255)}, ${Math.round(accentGlow.g * 255)}, ${Math.round(accentGlow.b * 255)}, 0.4)`;

    overlay.style.setProperty('--splash-bg-top', darkTop);
    overlay.style.setProperty('--splash-bg-bottom', darkBottom);
    overlay.style.setProperty('--accent-color', accentColor);
    overlay.style.setProperty('--accent-glow', glowStyle);
  }
}
updateSkyBaseColors(selectedPalette);

export var targetPaletteTop = new THREE.Color(selectedPalette.top);
export var targetPaletteBottom = new THREE.Color(selectedPalette.bottom);

const zenithPicker = document.getElementById('sky-zenith-picker');
const dayPicker = document.getElementById('sky-day-picker');
const horizonPicker = document.getElementById('sky-horizon-picker');

function updateColorPickers(palette) {
  if (zenithPicker)
    zenithPicker.value = '#' + palette.top.toString(16).padStart(6, '0');
  if (horizonPicker)
    horizonPicker.value = '#' + palette.bottom.toString(16).padStart(6, '0');
  if (dayPicker) dayPicker.value = '#' + _daySky.getHexString();
}

// Initial sync
updateColorPickers(selectedPalette);

if (zenithPicker && horizonPicker) {
  const handlePickerChange = () => {
    applyCustomSkyColors(
      zenithPicker.value,
      horizonPicker.value,
      dayPicker ? dayPicker.value : undefined
    );
  };
  const handlePickerCommit = () => {
    const topHex = zenithPicker.value.replace('#', '');
    const bottomHex = horizonPicker.value.replace('#', '');
    const dayHex = dayPicker ? dayPicker.value.replace('#', '') : '';
    const paletteStr = dayHex
      ? `${topHex},${bottomHex},${dayHex}`
      : `${topHex},${bottomHex}`;
    updateUrlParams({palette: paletteStr}, [
      'zenith',
      'horizon',
      'day',
      'dayBlue',
    ]);
  };
  zenithPicker.addEventListener('input', handlePickerChange);
  horizonPicker.addEventListener('input', handlePickerChange);
  zenithPicker.addEventListener('change', handlePickerCommit);
  horizonPicker.addEventListener('change', handlePickerCommit);
  if (dayPicker) {
    dayPicker.addEventListener('input', handlePickerChange);
    dayPicker.addEventListener('change', handlePickerCommit);
  }
}

const nextPaletteBtn = document.getElementById('debug-next-palette-btn');
if (nextPaletteBtn) {
  nextPaletteBtn.addEventListener('click', () => {
    nextSkyPalette();
  });
}

window.addEventListener('paletteChanged', (e) => {
  updateSkyBaseColors(e.detail);
  targetPaletteTop.setHex(e.detail.top);
  targetPaletteBottom.setHex(e.detail.bottom);

  const activeEl = typeof document !== 'undefined' && document.activeElement;
  const editingPicker =
    activeEl === zenithPicker ||
    activeEl === horizonPicker ||
    activeEl === dayPicker;
  if (!editingPicker) {
    updateColorPickers(e.detail);
  }

  if (!isCustomPalette) {
    if (isManualPalette && currentPaletteSeed !== undefined) {
      updateUrlParams({palette: currentPaletteSeed}, [
        'zenith',
        'horizon',
        'day',
        'dayBlue',
      ]);
    } else {
      updateUrlParams({}, ['palette', 'zenith', 'horizon', 'day', 'dayBlue']);
    }
  }
});

export const _twilightSky = new THREE.Color(0x2c3e50);

export const _currentSunriseSky = new THREE.Color();
export const _currentGoldenSky = new THREE.Color();
export const _cloudyColor = new THREE.Color();
export const _finalSkyColor = new THREE.Color();
export const _finalFogColor = new THREE.Color();
export const _tempVec = new THREE.Vector3();

// Pre-allocated colors and vectors for updateTimeOfDay() hot path
export const _targetShadowPos = new THREE.Vector3();
export const _dayLightColor = new THREE.Color(0xfff0dd);
export const _sunriseLightColor = new THREE.Color(0xffd5a0);
export const _sunsetLightColor = new THREE.Color(0xffad60);
export const _stormColor = new THREE.Color(0x5a6b7c);

// --- PRE-ALLOCATED SCRATCH OBJECTS FOR SHADOW TEXEL SNAPPING ---
// These must live outside animate() to avoid GC pressure at 60fps.
export const _shadowSunDir = new THREE.Vector3();
export const _shadowRight = new THREE.Vector3();
export const _shadowUp = new THREE.Vector3();
export const _worldUp = new THREE.Vector3(0, 1, 0);
export const _boatDummy = new THREE.Object3D();
// Deterministic hash hoisted out of per-frame boat loops to eliminate GC closure allocations
export const _boatHash = boatHash;

// --- PRE-ALLOCATED SCRATCH OBJECTS FOR ANIMATE() LOOP TO PREVENT GC CHURN ---
export const _immelmannForward = new THREE.Vector3();
export const _volcanoPos = new THREE.Vector3(-5000, 0, 5000);
export const _lighthouseBeamWorldPos = new THREE.Vector3();
export const _rainbowSunDir = new THREE.Vector3();
export const _rainbowAntiSunDir = new THREE.Vector3();
export const _waterMoonDirNorm = new THREE.Vector3();
export const _moonVMoonDir = new THREE.Vector3();
export const _moonVZ = new THREE.Vector3();
export const _moonVX = new THREE.Vector3();
export const _moonVY = new THREE.Vector3();
export const _moonMRot = new THREE.Matrix4();
export const _moonRotMat = new THREE.Matrix3();
export const _moonDirNorm = new THREE.Vector3();
export const _moonPhaseX = new THREE.Vector3();
export const _moonPhaseSunDir = new THREE.Vector3();
export const _skyBottomCol = new THREE.Color();
export const _warmHorizonColor = new THREE.Color();

initDebugUI();

// Initial chunk generation: only now is the plane (or free camera) where the
// link puts it. Loaded round the usual start instead, the land there had to be
// built in the first seconds of flight, which stuttered
updateChunks();
_lastChunkUpdatePos.copy(
  state.isFreeCamera ? camera.position : planeGroup.position
);
