// --- SHARED MUTABLE STATE ---
// Values that several files both read and write. ES modules can't reassign
// each other's exports, so shared mutable values live on this one object:
// modules import `state` and write `state.SEGMENTS = 20` directly.
import {ChillFlightLogic} from './chill-flight-logic.js';

let storedColor = null;
let storedVRStickMode = null;
let storedStickSensitivity = 'normal';
let storedRacingHelp = null;
try {
  const rawSensitivity = localStorage.getItem('chill_flight_stick_sensitivity');
  if (['gentle', 'normal', 'sharp'].includes(rawSensitivity)) {
    storedStickSensitivity = rawSensitivity;
  }
  storedColor = localStorage.getItem('chill_flight_color');
  const rawVRStick = localStorage.getItem('chill_flight_vr_stick_mode');
  if (rawVRStick === 'sim' || rawVRStick === 'chill') {
    storedVRStickMode = rawVRStick;
  }
  const rawRacingHelp = localStorage.getItem('chill_flight_racing_help');
  if (rawRacingHelp !== null) {
    storedRacingHelp = rawRacingHelp === 'true';
  }
  // Re-evaluate web browsers whose earlier v1 hardware auto-detect saved 'low'
  // (Quest 2, 4-6 GB Android phones, 4-core desktops) before sky.js creates the
  // WebGL context, unless the user manually chose a preset in Settings.
  const isNativeApp =
    typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
  const savedWebPreset = localStorage.getItem('chill_flight_graphics_preset');
  if (
    !isNativeApp &&
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    !ChillFlightLogic.GRAPHICS_PRESET &&
    !localStorage.getItem('chill_flight_graphics_preset_manual') &&
    (savedWebPreset === null ||
      (savedWebPreset === 'low' &&
        localStorage.getItem('chill_flight_graphics_autodetect_v') !== '2'))
  ) {
    const isCoarsePointer =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(any-pointer: coarse)').matches;
    const {preset} = ChillFlightLogic.chooseAutoGraphicsPreset({
      cores: navigator.hardwareConcurrency,
      memory: navigator.deviceMemory,
      ua: navigator.userAgent,
      isCoarsePointer,
      isNative: false,
    });
    if (savedWebPreset === null || preset !== 'low') {
      localStorage.setItem('chill_flight_graphics_preset', preset);
      localStorage.setItem(
        'chill_flight_quality',
        preset === 'low' ? '20' : '30'
      );
    }
    localStorage.setItem('chill_flight_graphics_autodetect_v', '2');
  }
} catch {
  // Storage unavailable or in Node environment
}

const startSpeed = ChillFlightLogic.START_SPEED;
const initialFlightSpeed =
  startSpeed !== null && !isNaN(startSpeed)
    ? Math.max(0, Math.min(10, startSpeed))
    : 1.0;

const initialVRSplashSkipRender = Boolean(
  ChillFlightLogic.VR_ONLY_PARAM !== false &&
  typeof navigator !== 'undefined' &&
  navigator.xr &&
  (ChillFlightLogic.VR_ONLY_PARAM === true ||
    ChillFlightLogic.isVRHeadsetUserAgent(navigator.userAgent || ''))
);

const initialRacingHelpMode =
  ChillFlightLogic.RACING_HELP_PARAM ??
  (storedRacingHelp === false ? 'off' : 'all');

export const state = {
  // Graphics settings (graphics presets in debug-ui.js change these)
  SEGMENTS: 40,
  RENDER_DISTANCE: 2,
  farTerrainEnabled: true, // distant terrain ring (far-terrain.js)
  graphicsPreset: 'mid', // the applied preset's name (debug-ui.js)
  // Debug menu cloud controls (weather-manager.js; read by updateCloudMood
  // in game-loop.js): a mood name forcing the day's cloud mood (null: the
  // day's own), and days to step the cloud day forward or back
  cloudMoodOverride: ChillFlightLogic.START_CLOUD_MOOD,
  // The weighted roll (game-loop.js), on unless ?weightedRoll=0
  weightedRoll: ChillFlightLogic.WEIGHTED_ROLL_PARAM ?? true,
  // The phone joystick reaching the keyboard's full bank at its rim
  // (game-loop.js), on unless ?fullStick=0
  fullStick: ChillFlightLogic.FULL_STICK_PARAM ?? true,
  // Settings > Controls on touch: how hard the joystick, drag-steer and
  // gyro turn (STICK_SENSITIVITY in game-loop.js)
  stickSensitivity: storedStickSensitivity,
  cloudDayOffset: ChillFlightLogic.START_CLOUD_DAY,
  PROP_LOD_DISTANCE: 4200,

  // Day/night cycle (0..2PI: 0 = midnight, PI = noon). Starts at 05:30 to
  // catch the heart of the sunrise transition.
  timeOfDay: Math.PI * (5.5 / 12),
  // How far the clouds have drifted, in seconds (game-loop.js); ?cloudTime=
  cloudTime: ChillFlightLogic.START_CLOUD_TIME,
  daySpeedMultiplier:
    ChillFlightLogic.START_TIME_SPEED !== null
      ? ChillFlightLogic.START_TIME_SPEED
      : 1,

  // Airplane (game.js changes the color; physics/debug drive the pontoons)
  planeType: undefined, // active plane type: 'biplane', 'twin', 'jet', 'buggy', 'seaplane'
  planeColor: (() => {
    if (ChillFlightLogic.START_LIVERY !== null) {
      return ChillFlightLogic.START_LIVERY;
    }
    const parsed = storedColor !== null ? parseInt(storedColor, 10) : NaN;
    return (
      ChillFlightLogic.savedLiveryColor(parsed) ??
      ChillFlightLogic.PLANE_COLORS[0]
    );
  })(),
  // Landing gear (the seaplane's pontoons, the twin's and jet's wheels):
  // whether it should be down (set in flight-physics.js), and how far down it
  // is, 0 to 1 (eased toward that in game-loop.js; poseGear in airplane.js)
  gearWanted: ChillFlightLogic.START_GEAR === true,
  gearExtension: ChillFlightLogic.START_GEAR === true ? 1 : 0,
  // Wing waggle roll (radians) on top of the flying wobble: a wave to
  // friends flying with you (multiplayer.js)
  waggleRoll: 0,
  // A bump's wobble (rad of roll, fading; bumps.js)
  bumpRoll: 0,
  // Multiplayer game rules (multiplayer.js): locked plane type, top-speed
  // multiplier, and forced airshow smoke
  mpLockedPlane: null,
  mpSpeedBoost: 1,
  mpForceSmoke: false,
  mpPolice: false,
  // Fight Flight combat state (multiplayer.js, fight.js)
  fightActive: false,
  fightFiring: false,
  isOnWater: false,
  isOnGround: false,
  // While the plane is wrecked and the camera orbits the crash site (crash.js)
  isCrashed: false,
  // How hard the buggy is sliding, 0-1 (buggy.js; tyre smoke in particles.js)
  buggySlide: 0,
  // The same on water, for spray sounds (sfx-events.js)
  buggySpray: 0,
  // The buggy's drift angle (radians, nose left of path > 0; buggy.js,
  // flight-camera.js)
  buggySlip: 0,
  // Pre-allocated buggy physics telemetry mutated in place each step by
  // buggy.js (zero per-frame allocations; consumed by Phase 3-4 visuals/audio)
  buggyTelemetry: {
    surface: 'tarmac',
    wetness: 0,
    roadSnow: 0,
    wheelContact: new Float32Array(4),
    wheelSlip: new Float32Array(4),
    wheelOffsetY: new Float32Array(4),
    braking: 0,
    throttleLoad: 0,
    cornerLoad: 0,
    hoverFold: 0,
    airborne: false,
    velX: 0,
    velZ: 0,
    velY: 0,
  },
  // Peripheral radial motion blur strength when driving fast, 0-1.25
  // (flight-camera.js, outline-pass.js)
  peripheralBlur: 0,

  // Next frame's yaw, computed in game-loop.js and applied by flight-physics.js
  _nextYaw: undefined,

  // Terrain chunk loading
  chunkQueue: [],
  _enableObjects: ChillFlightLogic.SHOW_OBJECTS, // procedural props toggle
  leanProps: false, // low preset: cheapest prop models only (terrain-chunks.js)

  // Flight dynamics
  flightSpeedMultiplier: initialFlightSpeed,
  targetFlightSpeed: initialFlightSpeed,
  verticalVelocity: 0,

  // Input and flight controls (game-input-bindings.js)
  dismissLoadingScreen: undefined, // Hoisted for early XR events
  startupReadyMs: null, // performance.now() when initial chunk load finished
  mouseX: 0,
  mouseY: 0,
  mouseControlActive: false, // becomes true once the mouse moves; cleared by arrow-key presses
  windowJustFocused: false, // absorbs the first mousemove after returning to the tab
  currentControlScheme: undefined, // set in game-input-bindings.js
  joystickActive: false,
  joystickTouchId: null,
  targetPitch: 0,
  targetRoll: 0,
  // Promo clip scripting hooks (promo-script.js, promo-director.js)
  scriptedFlight: null,
  scriptedPilot: null,
  scriptedCamera: null,
  scriptedDrive: null,
  scriptedReplay: null,
  scriptedSpeed: null,
  lastRecordedReplay: null,
  smoothedManeuverFactor: 0, // Normalized 0..1 maneuver intensity for music vibe energy
  maneuverBaseSpeed: null, // Entry speed during loops/Immelmanns so apex speed dip never zooms camera in
  manualPitch: 0,
  // A ?camera= mode starts in place rather than easing in from follow.
  cameraMode: ChillFlightLogic.START_CAMERA || 'follow', // 'follow', 'first-person', 'birds-eye', or 'cinematic'
  // Cinematic reference frame: 'yaw', 'yaw-lock', 'plane' (rigid GoPro), or
  // 'world-track' (stationary/keyframed world tripod tracking the plane)
  camFrame: ChillFlightLogic.START_CAM_FRAME || 'yaw',
  cameraTransitionProgress:
    {'first-person': 0.5, 'birds-eye': 1}[ChillFlightLogic.START_CAMERA] || 0, // 0 = follow/cinematic, 1 = bird's eye
  // Each camera's pinch zoom (ChillFlightLogic.CAMERA_ZOOM): its distance
  // from the plane times this
  cameraZoom: {
    follow: 1,
    'birds-eye': ChillFlightLogic.START_CAMERA_ZOOM ?? 1,
    cinematic: 1,
  },
  // How many times further back than usual the chase camera sits
  // (flight-camera.js chaseDist: 1.6 on a phone)
  chaseDist: 1,
  currentBirdEyeHeight:
    ChillFlightLogic.BIRDS_EYE_HEIGHT *
    (ChillFlightLogic.START_CAMERA_ZOOM ?? 1),
  _cinematicStableHeading: null, // set to the plane's heading on first use
  // In the cinematic camera a stick or touch steer swings the camera around
  // the plane instead of flying it (game-loop.js, flight-camera.js): the
  // stick this frame (-1 to 1), and how far the shot has been swung (radians)
  cinematicSteerX: 0,
  cinematicSteerY: 0,
  cinematicOrbitYaw: 0,
  cinematicOrbitPitch: 0,
  isDoingImmelmann: false,
  immelmannProgress: 0,
  wasLooping: false,
  wasDoingFullLoop: false,
  wasBarrelRolling: false,
  wasDoingFullBarrelRoll: false,
  wasDoingImmelmann: false,

  // Pause state (game-state.js)
  isPaused: true,
  justResumed: false, // one-frame guard to suppress any input that bled through from the pause menu

  // Game session, flight, sky, and effects (game.js)
  isVRPresenting: false,
  vrOnlyFlow: false,
  vrSplashSkipRender: initialVRSplashSkipRender,
  vrStickMode: ChillFlightLogic.VR_STICK_PARAM || storedVRStickMode || 'chill',
  latScale: 5000,
  currentLatDeg: 0,
  currentLatRad: 0,
  sunX: 0,
  sunY: 0,
  sunZ: 0,
  moonX: 0,
  moonY: 0,
  moonZ: 0,
  moonPhase: undefined, // 0 new to 1 full (game-loop.js)
  dayFactor: 0,
  // Near the top of the sky (#176), both 0..1: how thin the air is at the
  // plane, and how thick the cloud base's mist is at the camera
  thinAir: 0,
  cloudBaseMist: 0,
  // Flying through the cloud deck (ABOVE_CLOUDS): how far inside it the
  // camera is, 0..1
  inCloud: 0,
  sunLightFactor: 0, // The direct sun: 0 below the horizon, 1 once it's up
  worldClockNow: 0, // ms; the wall clock, or the debug virtual clock
  // A night of its own while you watch a show from the Activities screen
  // (watch.js): {clock (ms, in place of the world clock), waiting}, or null
  show: null,
  secondsInCycle: 0,
  currentWarpedProgress: 0,
  isBarrelRolling: false,
  isDoingFullBarrelRoll: false,
  isClampedRoll: false,
  isLooping: false,
  // How far into a sharp turn (0-1), for the wingtip vapour (particles.js)
  sharpTurnAmount: 0,
  // Steep climb or dive (double-tap and hold): holds its pitch like a loop,
  // but the camera follows as in normal flight
  isSteepPitch: false,
  isDoingFullLoop: false,
  manualRollSpeed: 2.8,
  sessionDistanceTravelled: 0,
  previousPosition: null,
  lifetimeDistanceTravelled: undefined, // set in game.js
  distanceSinceLastSave: 0,
  isIntroTransitionActive: false,
  // The loading screen's shader warm-up is running (game-ui.js)
  isWarmingUp: false,
  warmUpMs: null, // how long the loading screen's warm-up took (game-ui.js)
  isLoadingUnseen: false, // the loading screen covers the first load: no frames
  introTransitionStartTime: 0,
  freeCamDeltaX: 0,
  freeCamDeltaY: 0,
  lastY: 250, // track for ascent/descent detection
  smoothedDelta: undefined, // set in game.js
  gyroEnabled: undefined, // set in game.js
  gyroBasePitch: null,
  gyroBaseRoll: null,
  maxFPS: 60,
  frameMinDelay: undefined, // set in game.js
  lastFrameTime: 0,
  _auroraSessionMax: 0, // tracks highest aurora intensity seen this session
  isShootingStarActive: false,
  forceShootingStar: false,
  shootingStarProgress: 0,
  shootingStarDuration: 1.0,
  forceRainbow: false,
  rainbowTimer: 0,
  rainbowIntensity: 0,
  wasRainClearing: true,

  // Values previously stored directly on window
  _basePixelRatio: undefined,
  _unfadedRainOpacity: undefined,
  _unfadedSnowOpacity: undefined,
  _weatherDebug: undefined,
  airplaneModel: undefined,
  propGroup: undefined,
  propGroups: undefined,
  propSpin: undefined,
  autopilotEnabled: undefined,
  // The buggy's stick on autopilot, {steer, throttle} (autopilot.js)
  autopilotDrive: null,
  manualBaseFogDensity: undefined,
  manualPropLOD: undefined,
  manualTimeOfDay: undefined,
  // The pause menu's Time of day pick (time-of-day-logic.js): null = Live,
  // else 'dawn', 'day', 'sunset' or 'night', held until Live is picked.
  // shownTimeOfDay is the sun's time while it sweeps to or holds a pick
  // (null once back on the live clock)
  heldTimeOfDay: null,
  shownTimeOfDay: null,
  timeSweepSpeed: 0,
  // Photo mode's time slider (photo-mode.js): the sun's time while it's
  // been moved, over everything else; null otherwise
  photoTimeOfDay: null,
  // First-ever solo flight curated Sunrise + calm weather (time-of-day-logic.js):
  // anchored on loading dismissal, flowing forward at 1x, cleared on Fly Together
  firstFlightActive: false,
  firstFlightStarted: false,
  firstFlightElapsed: null,

  // Free camera (debug-ui.js)
  isFreeCamera: false,
  // Photo mode (photo-mode.js): the vehicle holds still, the camera's free
  photoMode: false,
  // On a ride (ride.js), 'train', 'ferry' or 'ski': so does it, and the camera goes along
  riding: false,
  // How loud your skis are (ski.js): {edge, wind}, 0 to 1
  skiNoise: null,
  // Hang-gliding wind & thermal breeze levels (glider.js): {wind, thermal}
  gliderNoise: null,
  // Scripted post-warp chunk drain & instant sky/fog snap (dev-browser.js)
  fastChunkDrain: false,
  snapEnvironment: false,
  pendingClockOverride: null,
  // Camera jolt from knocking something over (breakables.js), dying away in
  // flight-camera.js
  impactShake: 0,

  // Controls settings (game.js)
  invertYAxis: false,
  // true = the cursor doesn't steer (the Mouse steering switch is off). Only
  // steering: scroll throttle, pinch zoom and camera drags always work.
  disableMouse: false,
  // Corner braking and edge-only smart steering on race tracks
  // (buggy.js, race-track.js, racers-logic.js); overridden by ?assist=
  racingHelp: initialRacingHelpMode !== 'off',
  racingHelpMode: initialRacingHelpMode,
};
