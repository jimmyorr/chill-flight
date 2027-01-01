// --- CHILL FLIGHT LOGIC ---
// Pure, side-effect-free functions extracted for testability.
// ES module shared by the game, the terrain worker, and Node tests.

import {FERRY, ferryNear, traceFerry} from './ferry-logic.js';
import {PEAK, dayPeaks, peakSnow, raisePeak} from './peak-logic.js';
import {
  dayGiants,
  giantHold,
  giantLanding,
  giantLaunch,
  giantPropClear,
  giantSummit,
  raiseGiant,
} from './giant-logic.js';
import {CABLE, cableNear, traceCable} from './cable-logic.js';
import {carveRail, railNear, traceRail} from './rail-logic.js';
import {ROUND, carveRound, roundDistance, traceRound} from './round-logic.js';
import {carveBranches, traceBranches} from './branch-logic.js';
import {
  TRACK,
  TRACK_REGIONS,
  carveTrack,
  traceTrack,
  trackDistance,
  trackGrid,
} from './track-logic.js';
import {
  COURSES,
  carveHole,
  courseReach,
  fromHole,
  outsideHole,
  traceCourse,
  layIsland,
} from './golf-logic.js';
import {
  HARBOR,
  ISLAND_BOX,
  inland,
  nearIsland,
  withIsland,
} from './golf-island.js';
export const ChillFlightLogic = {};

(function (exports) {
  // --- WORLD SEED ---
  // Controls all procedural world generation. Can be overridden via ?seed=N URL param.
  // Defaults to current date in YYYYMMDD format.
  const getTodaySeed = () => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return parseInt(year + month + day, 10);
  };

  const urlParams =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search)
      : null;

  // Helper to get parameters safely in both Browser and Node (for tests)
  const getParam = (key, defaultValue) => {
    if (!urlParams) return defaultValue;
    const val = urlParams.get(key);
    return val === null ? defaultValue : val;
  };

  // Parse a coordinate parameter which can be a number (e.g. 1.5, -2) or string (e.g. 1S, 2E, 1.5N, 2.3W)
  function parseCoordinate(val, isLatitude) {
    if (val === null || val === undefined || val === '') return null;
    const cleaned = val.trim();
    // Match number and optional direction suffix (N, S, E, W, n, s, e, w)
    const match = cleaned.match(
      /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*([NnSsEeWw][a-zA-Z]*)?$/
    );
    if (!match) {
      const parsed = parseFloat(cleaned);
      return isNaN(parsed) ? null : parsed;
    }
    const num = parseFloat(match[1]);
    const suffix = match[2] ? match[2].charAt(0).toUpperCase() : null;
    if (isNaN(num)) return null;
    if (suffix) {
      if (isLatitude) {
        if (suffix === 'S') return -Math.abs(num);
        if (suffix === 'N') return Math.abs(num);
      } else {
        if (suffix === 'W') return -Math.abs(num);
        if (suffix === 'E') return Math.abs(num);
      }
    }
    return num;
  }

  const parsedLat = parseCoordinate(getParam('lat', null), true);
  const parsedLon = parseCoordinate(
    getParam('long', getParam('lon', null)),
    false
  );

  const altParamVal = getParam('alt', null);
  const parsedAlt =
    altParamVal !== null && altParamVal !== '' ? parseFloat(altParamVal) : null;
  const validAlt = parsedAlt !== null && !isNaN(parsedAlt) ? parsedAlt : null;

  const WORLD_SEED = parseInt(getParam('seed', getTodaySeed()), 10);

  // --- SEASONS ---
  // Christmas (specs/christmas-village.md) runs Nov 1 to Jan 6, read from
  // the world seed (today's date, YYYYMMDD) rather than the clock, so a
  // pinned seed always gets the same world. November is 'setup' (the village
  // getting ready), December to Twelfth Night is 'full'. `day` is the day of
  // the month; Jan 1 to 6 count as Dec 31, so everything stays fully lit.
  // Seeds that aren't dates have no season.
  function seasonOf(seed) {
    const none = {xmas: null, day: 0};
    if (!Number.isInteger(seed) || seed < 10000101 || seed > 99991231)
      return none;
    const month = Math.floor(seed / 100) % 100;
    const day = seed % 100;
    if (day < 1 || day > 31) return none;
    if (month === 11) return {xmas: 'setup', day};
    if (month === 12) return {xmas: 'full', day};
    if (month === 1 && day <= 6) return {xmas: 'full', day: 31};
    return none;
  }
  const XMAS_PHASES = ['setup', 'full'];
  // The season in play: from the seed (byDate) in the browser, off in Node
  // (so the tests pinned to 20260101 keep their world) and in workers until
  // a chunk job brings the main thread's (terrain-gen.js generateChunkData).
  // ?xmas= forces it: off, setup or full (on picks full); ?xmasDay= sets the
  // day.
  function resolveSeason(seed, xmasParam, dayParam, byDate) {
    let season = byDate ? seasonOf(seed) : {xmas: null, day: 0};
    if (xmasParam !== null && xmasParam !== '') {
      const v = String(xmasParam).trim().toLowerCase();
      if (XMAS_PHASES.includes(v)) {
        season = {xmas: v, day: season.xmas === v ? season.day : 1};
      } else if (v === 'on' || v === '1' || v === 'true') {
        season = season.xmas ? season : {xmas: 'full', day: 1};
      } else {
        season = {xmas: null, day: 0};
      }
    }
    const day = parseInt(dayParam, 10);
    if (season.xmas && day >= 1 && day <= 31) season = {...season, day};
    return season;
  }
  const SEASON = resolveSeason(
    WORLD_SEED,
    getParam('xmas', null),
    getParam('xmasDay', null),
    urlParams !== null
  );
  const THEME = getParam('theme', 'standard');

  const rawCloudParam = getParam(
    'cloud',
    getParam('clouds', getParam('cloudCover', getParam('overcast', null)))
  );
  let SHOW_CLOUDS = true;
  let START_CLOUD_COVER = null; // null = auto / procedural noise

  if (rawCloudParam !== null && rawCloudParam !== '') {
    const cloudStr = rawCloudParam.trim().toLowerCase();
    if (['none', 'false', 'off'].includes(cloudStr)) {
      SHOW_CLOUDS = false;
      START_CLOUD_COVER = 0.0;
    } else if (cloudStr === 'auto') {
      SHOW_CLOUDS = true;
      START_CLOUD_COVER = null;
    } else if (cloudStr === 'clear') {
      SHOW_CLOUDS = true;
      START_CLOUD_COVER = 0.0;
    } else if (cloudStr === 'scattered') {
      SHOW_CLOUDS = true;
      START_CLOUD_COVER = 0.3;
    } else if (cloudStr === 'broken') {
      SHOW_CLOUDS = true;
      START_CLOUD_COVER = 0.6;
    } else if (cloudStr === 'overcast') {
      SHOW_CLOUDS = true;
      START_CLOUD_COVER = 1.0;
    } else {
      const parsedDensity = parseFloat(cloudStr);
      if (!isNaN(parsedDensity)) {
        SHOW_CLOUDS = true;
        START_CLOUD_COVER = Math.max(0, Math.min(1, parsedDensity));
      }
    }
  }

  const rawCloudHeight = getParam(
    'cloudHeight',
    getParam('cloudAlt', getParam('cloudCeiling', null))
  );
  const parsedCloudHeight =
    rawCloudHeight !== null && rawCloudHeight !== ''
      ? parseFloat(rawCloudHeight)
      : null;
  const START_CLOUD_HEIGHT =
    parsedCloudHeight !== null && !isNaN(parsedCloudHeight)
      ? Math.max(500, Math.min(10000, parsedCloudHeight))
      : 3000.0;

  const rawCloudSpeed = getParam('cloudSpeed', null);
  const parsedCloudSpeed =
    rawCloudSpeed !== null && rawCloudSpeed !== ''
      ? parseFloat(rawCloudSpeed)
      : null;
  const START_CLOUD_SPEED =
    parsedCloudSpeed !== null && !isNaN(parsedCloudSpeed)
      ? Math.max(0, Math.min(20, parsedCloudSpeed))
      : 1.0;

  // Procedural objects (trees, houses, airports...) are always on at load:
  // only ?objects=none turns them off. The debug menu's toggle lasts for the
  // visit; it used to be saved, so a toggle left off hid the world's props
  // on every later visit. Clear that old saved choice.
  const SHOW_OBJECTS = getParam('objects', null) !== 'none';
  try {
    window.localStorage?.removeItem('chill_flight_show_objects');
  } catch {
    /* storage blocked or no window (workers, Node) */
  }

  const MAP_NAME = getParam('map', null);
  const PALETTE_INDEX = getParam('palette', null);
  const ZENITH_COLOR = getParam('zenith', null);
  const HORIZON_COLOR = getParam('horizon', null);
  const DAY_COLOR = getParam(
    'day',
    getParam(
      'dayBlue',
      getParam('dayblue', getParam('day_blue', getParam('dayColor', null)))
    )
  );
  const SCALE = parseFloat(getParam('scale', '1.0'));
  const START_FREE_CAM =
    getParam('freecam', 'false') === 'true' ||
    getParam('freeCamera', 'false') === 'true';
  // On/off switches: "0", "false" or "off" is off; anything else (including
  // a bare ?name) is on; null when the parameter isn't there.
  // An on/off URL switch: null when absent; ?x, ?x=1 or ?x=true are on,
  // ?x=0, ?x=false or ?x=off are off
  const parseSwitch = (v) =>
    v === null ? null : !['0', 'false', 'off'].includes(v.trim().toLowerCase());
  exports.parseSwitch = parseSwitch;
  const getSwitchParam = (name) => parseSwitch(getParam(name, null));
  // Mostly for scripted screenshots and benchmarks (see README): ?start=1
  // skips the title screen, ?ui=0 hides all interface, and ?music=0/1 sets
  // music for this visit only.
  const START_NOW = getSwitchParam('start') === true;
  const SHOW_UI = getSwitchParam('ui') !== false;
  // ?adaptive=0: hold the preset's full quality instead of lowering detail and
  // resolution when frames run slow (for renders, whose frames are stepped)
  const ADAPTIVE_QUALITY =
    getSwitchParam('adaptive') !== false && getParam('perf', null) !== 'test';
  // ?traffic=0/1: other planes off or on for this visit (traffic.js)
  const TRAFFIC_PARAM = getSwitchParam('traffic');
  // ?hotair=0/1: no hot air balloons, or some straight ahead whatever the hour
  // and weather (hot-air-balloons.js)
  const HOT_AIR_PARAM = getSwitchParam('hotair');
  // ?fireworks=0/1: night fireworks off or forced on for this visit (fireworks.js)
  const FIREWORKS_PARAM = getSwitchParam('fireworks');
  // ?lanterns=1 or 0, the same for the lantern festival (lanterns.js)
  const LANTERNS_PARAM = getSwitchParam('lanterns');
  // ?hints=0: no tap-move hints in the sky this visit, whatever the setting
  // (tap-help.js); scripted runs (smoke tests, promos) pass it
  const HINTS_PARAM = getSwitchParam('hints');
  // ?weightedRoll=0/1: the weighted roll off or on (game-loop.js)
  const WEIGHTED_ROLL_PARAM = getSwitchParam('weightedRoll');
  // ?fullStick=0: the phone joystick's old gentle response, capped at half
  // the keyboard's bank (joystickResponse in flight-physics-logic.js)
  const FULL_STICK_PARAM = getSwitchParam('fullStick');
  // ?stickRadius=50: the phone joystick's throw in px, centre to rim
  // (input-manager.js), 30 to 120; 70 unless given
  const _stickRadius = parseFloat(getParam('stickRadius', ''));
  const STICK_RADIUS_PARAM = Number.isFinite(_stickRadius)
    ? Math.min(120, Math.max(30, _stickRadius))
    : null;
  // ?stickBank=60: the plane's bank with the phone joystick at its rim, in
  // degrees, 20 to 75 (75 is what an arrow key asks for); 60 unless given
  // (game-loop.js). Pitch at the rim scales with it
  const _stickBank = parseFloat(getParam('stickBank', ''));
  const STICK_BANK_PARAM = Number.isFinite(_stickBank)
    ? Math.min(75, Math.max(20, _stickBank))
    : null;
  // ?vrStick=chill or ?vrStick=sim: VR flight stick handling mode
  const _vrStickRaw = getParam('vrStick', getParam('vrstick', null));
  const VR_STICK_PARAM =
    _vrStickRaw && ['chill', 'sim'].includes(_vrStickRaw.trim().toLowerCase())
      ? _vrStickRaw.trim().toLowerCase()
      : null;
  // ?vrOnly=0/1: override VR-only headset flow (defaults to true on VR headsets)
  const VR_ONLY_PARAM = getSwitchParam('vrOnly');
  // ?assist=0/1/brake/edge: override Racing help on race tracks
  const _assistRaw = getParam('assist', getParam('racingHelp', null));
  const RACING_HELP_PARAM = (() => {
    if (_assistRaw === null) return null;
    const v = _assistRaw.trim().toLowerCase();
    if (['0', 'false', 'off', 'none'].includes(v)) return 'off';
    if (['edge', 'brake'].includes(v)) return v;
    return 'all';
  })();
  // ?perf=1: one-line FPS / draw call readout (perf-hud.js)
  const PERF_HUD = getSwitchParam('perf') === true;
  // ?perf=test: a one-minute test of what limits this device (perf-test.js)
  const PERF_TEST = getParam('perf', null) === 'test';
  // ?perf=fly: the frame rate of an ordinary flight (perf-fly.js)
  const PERF_FLY = getParam('perf', null) === 'fly';
  // ?perfSeconds=: how long either measures, and ?perfOnly=shadows,props: only
  // these settings of ?perf=test, for more rounds of each
  const PERF_SECONDS = Math.min(
    1800,
    Math.max(5, parseFloat(getParam('perfSeconds', '')) || 80)
  );
  const PERF_ONLY = getParam('perfOnly', null);
  // ?perfCalls=1: ?perf=fly also finds which call held a long frame up
  const PERF_CALLS = getSwitchParam('perfCalls') === true;
  // ?perfStacks=1: and what the game was doing in them (Chrome, on the phone
  // lab's builds only)
  const PERF_STACKS = getSwitchParam('perfStacks') === true;
  // ?perfShaders=1: and how long each shader took to set up (perf-shaders.js)
  const PERF_SHADERS = getSwitchParam('perfShaders') === true;
  // ?cold=1 changes every shader a little, or a phone that has flown this build
  // before takes them from its cache and the loading time means nothing
  const COLD = getSwitchParam('cold') === true;
  // ?msaa=0 turns antialiasing off, and 2 or 4 smooths edges with that many
  // samples in a texture (outline-pass.js) instead of leaving it to the
  // browser, to time them on a phone. Null leaves it to the browser
  const MSAA = getParam('msaa', null) && parseInt(getParam('msaa', null), 10);
  // ?dpr=1.75 draws that many pixels per CSS pixel, whatever the preset says
  const DPR = parseFloat(getParam('dpr', null)) || null;
  // Flying together (multiplayer.js): ?room= a room code to join (an invite
  // link), ?relay= a relay to use instead of the game's own (local testing)
  const ROOM_PARAM = getParam('room', null);
  const RELAY_PARAM = getParam('relay', null);
  // ?fight=1: auto-enter Fight Flight sandbox mode with bots (multiplayer.js)
  const START_FIGHT = getSwitchParam('fight') === true;
  const START_WAVES = getSwitchParam('waves') === true;
  const START_KEEPAWAY = getSwitchParam('keepaway') === true;
  // ?balloons=1: start a balloon pop round with bots (multiplayer.js)
  const START_BALLOONS = getSwitchParam('balloons') === true;
  const MUSIC_PARAM = getSwitchParam('music');
  const _musicModeRaw = getParam('musicMode', getParam('musicmode', null));
  const MUSIC_MODE_PARAM =
    _musicModeRaw &&
    ['album', 'vibe'].includes(_musicModeRaw.trim().toLowerCase())
      ? _musicModeRaw.trim().toLowerCase()
      : null;
  const _albumRaw = getParam('album', null);
  const ALBUM_PARAM = _albumRaw ? _albumRaw.trim() : null;
  const SFX_PARAM = getSwitchParam('sfx');
  const _debugParam = getParam('debug', null);
  const START_DEBUG =
    _debugParam === '' ||
    _debugParam === '1' ||
    (_debugParam !== null && _debugParam.trim().toLowerCase() === 'true');

  const _autopilotParam = getParam(
    'autopilot',
    getParam('autoPilot', getParam('auto', null))
  );
  const START_AUTOPILOT =
    _autopilotParam === '' ||
    _autopilotParam === '1' ||
    (_autopilotParam !== null &&
      ['true', 'yes', 'on', '1'].includes(
        _autopilotParam.trim().toLowerCase()
      ));

  const _minimapParam = getParam(
    'minimap',
    getParam('miniMap', getParam('mapOverlay', null))
  );
  const START_MINIMAP =
    _minimapParam === '' ||
    _minimapParam === '1' ||
    (_minimapParam !== null &&
      ['true', 'yes', 'on', '1'].includes(_minimapParam.trim().toLowerCase()));

  const _fullscreenMapParam = getParam(
    'fullscreenmap',
    getParam(
      'fullscreenMap',
      getParam(
        'fullscreen-map',
        getParam('worldmap', getParam('worldMap', getParam('world-map', null)))
      )
    )
  );
  const _mapParamVal = getParam('map', null);
  const _mapLatParam = getParam('mapLat', getParam('maplat', null));
  const parsedMapLat = parseCoordinate(_mapLatParam, true);

  const _mapLonParam = getParam(
    'mapLon',
    getParam('maplon', getParam('mapLong', getParam('maplong', null)))
  );
  const parsedMapLon = parseCoordinate(_mapLonParam, false);

  // ?waypoint=<lat>,<long> sets a waypoint (waypoint.js), e.g. 4S,1E
  const _waypointParam = getParam('waypoint', null);
  const waypointParts = _waypointParam ? _waypointParam.split(',') : [];
  const parsedWaypoint =
    waypointParts.length === 2
      ? [
          parseCoordinate(waypointParts[0], true),
          parseCoordinate(waypointParts[1], false),
        ]
      : null;

  const _mapXParam = getParam('mapX', getParam('mapx', null));
  const START_MAP_X =
    _mapXParam !== null && _mapXParam !== '' ? parseFloat(_mapXParam) : null;

  const _mapZParam = getParam('mapZ', getParam('mapz', null));
  const START_MAP_Z =
    _mapZParam !== null && _mapZParam !== '' ? parseFloat(_mapZParam) : null;

  const _mapZoomParam = getParam(
    'mapZoom',
    getParam('mapzoom', getParam('zoom', getParam('mapRadius', null)))
  );
  const parsedMapZoomVal =
    _mapZoomParam !== null && _mapZoomParam !== ''
      ? parseFloat(_mapZoomParam)
      : null;
  const START_MAP_ZOOM =
    parsedMapZoomVal !== null &&
    !isNaN(parsedMapZoomVal) &&
    parsedMapZoomVal > 0
      ? parsedMapZoomVal
      : null;

  const hasMapUrlParams =
    parsedMapLat !== null ||
    parsedMapLon !== null ||
    (START_MAP_X !== null && !isNaN(START_MAP_X)) ||
    (START_MAP_Z !== null && !isNaN(START_MAP_Z)) ||
    START_MAP_ZOOM !== null;

  const isFullscreenMapExplicitlyDisabled =
    _fullscreenMapParam !== null &&
    ['false', 'off', '0', 'no'].includes(
      _fullscreenMapParam.trim().toLowerCase()
    );

  const START_FULLSCREEN_MAP =
    (!isFullscreenMapExplicitlyDisabled && hasMapUrlParams) ||
    _fullscreenMapParam === '' ||
    _fullscreenMapParam === '1' ||
    (_fullscreenMapParam !== null &&
      ['true', 'yes', 'on', '1'].includes(
        _fullscreenMapParam.trim().toLowerCase()
      )) ||
    (_mapParamVal !== null &&
      ['fullscreen', 'full', 'world'].includes(
        _mapParamVal.trim().toLowerCase()
      ));

  const _xParam = getParam('x', null);
  const START_X =
    _xParam !== null && _xParam !== '' ? parseFloat(_xParam) : null;
  const _yParam = getParam('y', null);
  const START_Y =
    _yParam !== null && _yParam !== '' ? parseFloat(_yParam) : null;
  const _zParam = getParam('z', null);
  const START_Z =
    _zParam !== null && _zParam !== '' ? parseFloat(_zParam) : null;

  const _headingParam = getParam('heading', null);
  const START_HEADING =
    _headingParam !== null && _headingParam !== ''
      ? parseFloat(_headingParam)
      : null;
  const _pitchParam = getParam('pitch', null);
  const START_PITCH =
    _pitchParam !== null && _pitchParam !== '' ? parseFloat(_pitchParam) : null;

  const _speedParam = getParam('speed', null);
  const START_SPEED =
    _speedParam !== null && _speedParam !== '' ? parseFloat(_speedParam) : null;

  // --- Shot parameters (camera, lights and clocks), for reproducible views:
  // the debug menu's "copy URL" buttons write them (see README).
  const parseNumberParam = (name) => {
    const v = getParam(name, null);
    if (v === null || v === '') return null;
    const n = parseFloat(v);
    return isNaN(n) ? null : n;
  };
  // "x,y,z" -> [x, y, z], or null
  const parseVec3Param = (name) => {
    const v = getParam(name, null);
    if (v === null) return null;
    const parts = v.split(',').map((p) => parseFloat(p));
    return parts.length === 3 && parts.every((n) => !isNaN(n)) ? parts : null;
  };
  const CAMERA_MODES = ['follow', 'first-person', 'birds-eye', 'cinematic'];
  // The bird's eye view used to come in two heights; their old names still
  // start it at those heights, 500 and 2000 above the plane (CAMERA_ZOOM)
  const OLD_CAMERA_MODES = {
    'birds-eye-close': {mode: 'birds-eye', zoom: 1.25},
    'birds-eye-far': {mode: 'birds-eye', zoom: 5},
  };
  const _cameraArg = (getParam('camera', '') || '').trim().toLowerCase();
  const _cameraParam = OLD_CAMERA_MODES[_cameraArg]?.mode || _cameraArg;
  const CAM_FRAMES = ['yaw', 'yaw-lock', 'plane', 'world-track'];
  const _camFrameArg = (getParam('camFrame', '') || '').trim().toLowerCase();
  const START_CAM_FRAME = CAM_FRAMES.includes(_camFrameArg)
    ? _camFrameArg
    : null;
  // A chase offset relative to the plane (right, up, behind) is a custom
  // cinematic view; camLook is the point it looks at, also relative.
  // ?camFrame= also starts in cinematic mode (e.g. ?camFrame=world-track&camX=...).
  const START_CAM_OFFSET = parseVec3Param('camOffset');
  const START_CAM_LOOK = parseVec3Param('camLook');
  const START_CAMERA =
    START_CAM_OFFSET || START_CAM_FRAME
      ? 'cinematic'
      : CAMERA_MODES.includes(_cameraParam)
        ? _cameraParam
        : null;
  // Which of the cinematic mode's preset angles (game.js CINEMATIC_CONFIGS)
  const _angleParam = parseNumberParam('angle');
  const START_CAM_ANGLE =
    _angleParam !== null && _angleParam >= 0 ? Math.floor(_angleParam) : null;
  const START_FOV = parseNumberParam('fov');
  const START_HEADLIGHT = getSwitchParam('headlight');
  const START_GEAR = getSwitchParam('gear');
  const START_RECORD = getSwitchParam('record');
  // The plane's bank, in degrees (holds while the free camera freezes the
  // plane; in flight the flight model takes over)
  const START_ROLL = parseNumberParam('roll');
  // With the free camera, camX/camY/camZ/camHeading/camPitch place the camera
  // and x/y/z/heading/pitch/roll the plane. Without them x/y/z/heading/pitch
  // place the free camera, as before.
  const START_CAM_X = parseNumberParam('camX');
  const START_CAM_Y = parseNumberParam('camY');
  const START_CAM_Z = parseNumberParam('camZ');
  const START_CAM_HEADING = parseNumberParam('camHeading');
  const START_CAM_PITCH = parseNumberParam('camPitch');
  const HAS_CAM_PLACEMENT = [
    START_CAM_X,
    START_CAM_Y,
    START_CAM_Z,
    START_CAM_HEADING,
    START_CAM_PITCH,
  ].some((v) => v !== null);
  // The world clock (ms since 1970) sets the moon phase, aurora, procedural
  // weather and the day's sky palette; cloudTime (seconds) is how far the
  // clouds have drifted. With timeSpeed=0 both stay put.
  const START_CLOCK = parseNumberParam('clock');
  const START_CLOUD_TIME = parseNumberParam('cloudTime');
  // Forces the day's cloud mood (see cloudMoodForDay) and day offset
  const START_CLOUD_MOOD = getParam('cloudMood', null) || null;
  const _cloudDayParam = parseNumberParam('cloudDay');
  const START_CLOUD_DAY =
    _cloudDayParam !== null ? Math.round(_cloudDayParam) : 0;

  const _todParam = getParam('tod', null);
  const START_TOD =
    _todParam !== null && _todParam !== '' ? parseFloat(_todParam) : null;

  const _timeSpeedParam = getParam('timeSpeed', null);
  const START_TIME_SPEED =
    _timeSpeedParam !== null && _timeSpeedParam !== ''
      ? parseFloat(_timeSpeedParam)
      : null;

  const _weatherParam = getParam('weather', null);
  let START_WEATHER = null;
  if (_weatherParam !== null && _weatherParam !== '') {
    const norm = _weatherParam.trim().toLowerCase();
    if (norm === 'clear') {
      START_WEATHER = 'none';
    } else if (['auto', 'none', 'snow', 'rain'].includes(norm)) {
      START_WEATHER = norm;
    }
  }

  const _propLodParam = getParam('propLod', getParam('lod', null));
  const START_PROP_LOD =
    _propLodParam !== null && _propLodParam !== ''
      ? parseFloat(_propLodParam)
      : null;

  const _benchmarkParam = getParam('benchmark', null);
  const START_BENCHMARK =
    _benchmarkParam !== null && _benchmarkParam !== ''
      ? parseFloat(_benchmarkParam)
      : null;

  const _presetParam = getParam('preset', getParam('graphics', null));
  const GRAPHICS_PRESET =
    _presetParam !== null && _presetParam !== ''
      ? _presetParam.toLowerCase()
      : null;

  function isVRHeadsetUserAgent(ua) {
    if (typeof ua !== 'string' || !ua) return false;
    return /OculusBrowser|Quest|Pico|Wolvic|\bVR\b/i.test(ua);
  }

  function shouldEnforceVROnly({
    ua = '',
    xrSupported = false,
    vrOnlyParam = VR_ONLY_PARAM,
  } = {}) {
    if (vrOnlyParam === false) return false;
    if (vrOnlyParam === true) return Boolean(xrSupported);
    return Boolean(xrSupported && isVRHeadsetUserAgent(ua));
  }

  function resolveControlScheme(storedScheme, ua) {
    // VR headset 2D browser windows use a 6DoF spatial laser ray (which
    // reports pointerType: 'touch' and fires touchstart on trigger press),
    // not a thumb on glass or phone screen tilt. Always use screen-position
    // 'touch' steering on headsets so pulling the trigger banks toward the
    // laser spot without spawning the 50 px virtual joystick puck.
    if (isVRHeadsetUserAgent(ua)) return 'touch';
    if (
      storedScheme === 'touch' ||
      storedScheme === 'joystick' ||
      storedScheme === 'gyro'
    ) {
      return storedScheme;
    }
    return 'joystick';
  }

  function shouldInvertYAxis({
    invertYAxis = false,
    isVRPresenting = false,
    isVRHeadset = false,
    controlScheme = 'joystick',
    isTouchInput = false,
    gamepadActive = false,
    virtualStickActive = false,
  } = {}) {
    if (!invertYAxis) return false;
    if (virtualStickActive) return false;
    if (isVRPresenting || gamepadActive) return true;
    if (isVRHeadset) return false;
    if (isTouchInput && controlScheme === 'touch') return false;
    return true;
  }

  function shouldShowDisableMouseSetting({
    ua = '',
    isNative = false,
    hasFinePointer = false,
    hasHover = false,
    keyboardDetected = false,
  } = {}) {
    if (isVRHeadsetUserAgent(ua)) return false;
    if (keyboardDetected) return true;
    if (isNative) return false;
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false;
    return Boolean(hasFinePointer && hasHover);
  }

  function chooseAutoGraphicsPreset({
    cores = 4,
    memory = null,
    ua = '',
    isCoarsePointer = false,
    isNative = false,
    nativePlatform = '',
    nativeModel = '',
  } = {}) {
    const safeCores = Number.isFinite(cores) && cores > 0 ? cores : 4;
    const safeMemory = Number.isFinite(memory) && memory > 0 ? memory : null;
    const safeUa = typeof ua === 'string' ? ua : '';
    let isLow = false;
    let context;

    if (isNative) {
      context = `Native ${nativePlatform || 'Device'}`;
      if (nativePlatform === 'ios' && nativeModel) {
        context += ` (${nativeModel})`;
        const iphoneMatch = nativeModel.match(/^iPhone(\d+)/i);
        const ipadMatch = nativeModel.match(/^iPad(\d+)/i);
        if (iphoneMatch) {
          // iPhone 11 and older (iPhone12,x and below) default to low;
          // iPhone 12+ (iPhone13,x+) default to mid.
          isLow = parseInt(iphoneMatch[1], 10) <= 12;
        } else if (ipadMatch) {
          // Older A8X/A9/A10 iPads (iPad5..iPad7) default to low;
          // iPad8+ (A12/A12X and Apple Silicon M-series) default to mid.
          isLow = parseInt(ipadMatch[1], 10) <= 7;
        }
      } else {
        isLow = safeCores <= 4 || (safeMemory !== null && safeMemory <= 2);
      }
    } else if (/iPhone|iPad|iPod/i.test(safeUa)) {
      // iOS Safari clamps hardwareConcurrency to 2 for privacy; default modern iOS web to mid.
      isLow = false;
      context = 'iOS Web';
    } else if (isVRHeadsetUserAgent(safeUa)) {
      // Quest 2 reports 4 usable CPU cores (OS reserves the rest) and buckets
      // 6 GB RAM down to deviceMemory=4; default standalone VR headsets to mid.
      isLow = false;
      context = 'VR Headset';
    } else {
      const isMobileWeb =
        Boolean(isCoarsePointer) ||
        /Android|webOS|BlackBerry|IEMobile|Opera Mini/i.test(safeUa);
      context = isMobileWeb ? 'Mobile Web' : 'Desktop Web';
      // W3C deviceMemory buckets are 0.25, 0.5, 1, 2, 4, 8 (6 GB devices report 4),
      // so only <= 2 GB RAM triggers low. Only treat <= 4 cores as low on mobile,
      // avoiding false positives on 4-core desktops or privacy-clamped browsers.
      const lowMemory = safeMemory !== null && safeMemory <= 2;
      const lowCores = isMobileWeb ? safeCores <= 4 : safeCores <= 2;
      isLow = lowCores || lowMemory;
    }

    return {
      preset: isLow ? 'low' : 'mid',
      context,
    };
  }

  // Frame rate cap; 0 lifts it (null: the preset's)
  const _fpsParam = parseFloat(getParam('fps', ''));
  const MAX_FPS = _fpsParam >= 0 ? _fpsParam : null;

  const _islandTypeParam = getParam('islandType', getParam('island', null));
  let START_ISLAND_TYPE = 'auto';
  if (_islandTypeParam !== null && _islandTypeParam !== '') {
    const norm = _islandTypeParam.trim().toLowerCase();
    if (['auto', 'karst', 'caldera', 'atoll'].includes(norm)) {
      START_ISLAND_TYPE = norm;
    }
  }

  // The buggy is offered by default (disable with ?buggy=0)
  const PLANE_TYPES = ['biplane', 'seaplane', 'twin', 'jet'];
  const buggyDisabled = getSwitchParam('buggy') === false;
  if (!buggyDisabled) PLANE_TYPES.push('buggy');
  // A plane type from a URL or saved setting, or null if it isn't one.
  // "classic" was the seaplane's old name, so old links and saves still work.
  function normalizePlaneType(type) {
    if (!type) return null;
    const norm = String(type).trim().toLowerCase();
    if (norm === 'classic') return 'seaplane';
    if (
      norm === 'rally' ||
      norm === 'compact' ||
      norm === 'coupe' ||
      norm === 'car'
    ) {
      return PLANE_TYPES.includes('buggy') ? 'buggy' : null;
    }
    return PLANE_TYPES.includes(norm) ? norm : null;
  }
  // (?track=1 starts on the race track's grid, in the buggy)
  // (1 is the first, 2 the second and so on)
  const START_ON_TRACK = Number(getParam('track', null)) || 0;
  const START_PLANE =
    normalizePlaneType(getParam('plane', getParam('vehicle', null))) ??
    (START_ON_TRACK ? 'buggy' : null);
  // Reads exports.FORCE_ISLAND_TYPE, which the debug UI changes at runtime and
  // terrain workers set from each job (they can't see the page URL).
  function getIslandArchetype(x, z, simplexInstance) {
    const forced = exports.FORCE_ISLAND_TYPE;
    if (forced && forced !== 'auto') {
      return forced;
    }
    if (x <= 3000) return 'none';
    if (!simplexInstance) return 'standard';
    const noise = simplexInstance.noise2D(
      x * 0.00004 + 8191,
      z * 0.00004 + 8191
    );
    if (noise < -0.15) return 'karst';
    if (noise > 0.15) return 'atoll';
    return 'caldera';
  }

  // --- SEEDED PRNG: Mulberry32 ---
  // Returns a closure that produces deterministic floats in [0, 1).
  // Usage: const rng = mulberry32(seed); rng(); // next value
  function mulberry32(seed) {
    return function () {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // --- CLOUD MOODS ---
  // Each in-game day picks a mix of the sky's cloud types (puffy cumulus,
  // cirrus streaks, mackerel sky), seeded by the world seed and the day, so a
  // given clock always shows the same sky. On some days the mackerel and
  // cirrus build up around sunrise and sunset (duskBoost), giving the low
  // sun more cloud to light. The weather still sets overcast on top.
  const CLOUD_MOODS = [
    // [name, weight, cumulus, cirrus, mackerel, cover]: amounts as [min, max]
    // ranges; cover is extra cumulus cover on top of the weather's
    ['fair', 0.25, [0.9, 1.0], [0.0, 0.15], [0.0, 0.1], 0],
    ['mixed', 0.25, [0.8, 1.0], [0.3, 0.5], [0.15, 0.35], 0.03],
    ['mackerel', 0.15, [0.3, 0.5], [0.1, 0.3], [0.8, 1.0], -0.05],
    ['high', 0.15, [0.15, 0.35], [0.5, 0.7], [0.0, 0.2], -0.12],
    ['busy', 0.2, [0.9, 1.0], [0.35, 0.55], [0.5, 0.7], 0.12],
  ];
  const CLOUD_MOOD_NAMES = CLOUD_MOODS.map((m) => m[0]);

  function cloudMoodForDay(worldSeed, day, forcedName = null) {
    const rng = mulberry32((worldSeed * 7919 + day * 104729 + 31337) | 0);
    let mood = CLOUD_MOODS.find((m) => m[0] === forcedName);
    let pick = rng();
    if (!mood) {
      mood = CLOUD_MOODS[CLOUD_MOODS.length - 1];
      for (const m of CLOUD_MOODS) {
        if (pick < m[1]) {
          mood = m;
          break;
        }
        pick -= m[1];
      }
    }
    const inRange = ([min, max]) => min + (max - min) * rng();
    return {
      name: mood[0],
      cumulus: inRange(mood[2]),
      cirrus: inRange(mood[3]),
      mackerel: inRange(mood[4]),
      cover: mood[5],
      duskBoost: rng() < 0.6 ? 0.35 + 0.25 * rng() : 0,
    };
  }

  // Per-chunk seeded PRNG. Derives a unique seed from (WORLD_SEED, chunkX, chunkZ) so
  // each chunk's detail generation (trees, clouds, birds) is identical regardless of
  // which order chunks are loaded - critical for world consistency.
  // Reads exports.WORLD_SEED, not the local constant: terrain workers can't
  // see the page URL's ?seed=, so they set the seed they're given there.
  function chunkRng(chunkX, chunkZ) {
    const s =
      (exports.WORLD_SEED * 1000003) ^
      (chunkX * 374761393 + chunkZ * 1234567891);
    return mulberry32(s);
  }

  // Where the world's one giant dead oak stands in the swamp (between the
  // 1.0 West and 3.0 West highways), and which way it faces: for placing it
  // (terrain-gen.js) and its solid trunk (arches.js)
  function giantSwampOak() {
    const r = mulberry32((exports.WORLD_SEED ^ 0x57a490a4) >>> 0);
    const x = -11200 + r() * 2600;
    const z = 7800 + r() * 1400;
    return {x, z, rotY: r() * Math.PI * 2};
  }

  // --- PLANE LIVERIES ---
  // Each livery pairs a fuselage/wing body color, an accent color (cheatlines,
  // wingtips, tail, cowl), a contrasting twin-engine pinstripe color, and a
  // signature paint color (Jet markings, Buggy body, smoke tint, map dots).
  const PLANE_LIVERIES = [
    {
      name: 'coral',
      accent: 0xd16d6a,
      body: 0xffffff,
      pinstripe: 0x222c3a,
      paint: 0xd16d6a,
    },
    {
      name: 'teal',
      accent: 0x2e8790,
      body: 0xffffff,
      pinstripe: 0x222c3a,
      paint: 0x2e8790,
    },
    {
      name: 'spruce',
      aliases: ['sage'],
      accent: 0xf2e5c6,
      body: 0x346c57,
      pinstripe: 0x1e3a30,
      paint: 0x346c57,
    },
    {
      name: 'cobalt',
      aliases: ['purple'],
      accent: 0xf5efe2,
      body: 0x32629e,
      pinstripe: 0x1c3352,
      paint: 0x32629e,
    },
    {
      name: 'coastal',
      aliases: ['slate'],
      accent: 0xdf7348,
      body: 0x6296be,
      pinstripe: 0x223240,
      paint: 0x6296be,
    },
    {
      name: 'sand',
      aliases: ['gold'],
      accent: 0xe8c382,
      body: 0x1c3144,
      pinstripe: 0xf5d99b,
      paint: 0xe5dbc3,
    },
    {
      name: 'burgundy',
      aliases: ['rose'],
      accent: 0xf2d8e0,
      body: 0x642940,
      pinstripe: 0xe3a8bc,
      paint: 0x823554,
    },
    {
      name: 'ochre',
      aliases: ['black'],
      accent: 0x2a2f38,
      body: 0xeab53a,
      pinstripe: 0x1f242c,
      paint: 0xeab53a,
    },
  ];

  // Derived arrays kept for compatibility (URL params, saved colors,
  // multiplayer indices, traffic, smoke, dots, and tests).
  const PLANE_COLORS = PLANE_LIVERIES.map((l) => l.paint);
  const LIVERY_NAMES = PLANE_LIVERIES.map((l) => l.name);

  // The single colors saved (localStorage chill_flight_color) before the
  // two-tone liveries, in livery order, so a returning player keeps their pick
  const LEGACY_PLANE_COLORS = [
    0xd16d6a, 0x47949b, 0x7a9e7e, 0x8675a9, 0x5c8092, 0xe8c382, 0xa75a7a,
    0x333333,
  ];

  // A saved color (current or pre-two-tone) as today's livery color, or null
  function savedLiveryColor(value) {
    if (!Number.isInteger(value)) return null;
    if (PLANE_COLORS.includes(value)) return value;
    const idx = LEGACY_PLANE_COLORS.indexOf(value);
    return idx >= 0 ? PLANE_COLORS[idx] : null;
  }

  function resolveLiveryIndex(value) {
    if (typeof value === 'number' && Number.isInteger(value)) {
      return value >= 0 && value < PLANE_LIVERIES.length ? value : -1;
    }
    if (typeof value !== 'string') return -1;
    const s = value.trim().toLowerCase();
    if (!s) return -1;
    if (/^\d+$/.test(s)) {
      const idx = parseInt(s, 10);
      return idx >= 0 && idx < PLANE_LIVERIES.length ? idx : -1;
    }
    return PLANE_LIVERIES.findIndex(
      (l) => l.name === s || l.aliases?.includes(s)
    );
  }

  function getLiveryByColor(color) {
    return (
      PLANE_LIVERIES.find((l) => l.paint === color || l.accent === color) ||
      null
    );
  }

  function getPlaneAccentColor(color, fallback = color) {
    return getLiveryByColor(color)?.accent ?? fallback;
  }

  function getPlaneBodyColor(color, fallback = 0xffffff) {
    return getLiveryByColor(color)?.body ?? fallback;
  }

  function getPlanePinstripeColor(color, fallback = 0x222c3a) {
    return getLiveryByColor(color)?.pinstripe ?? fallback;
  }

  const JET_SLATE_UPPER = 0x6f7c8a;
  const JET_SLATE_LOWER = 0x9aa6b4;
  const CAR_OFF_WHITE = 0xf5f2eb;

  function getJetColors(color) {
    const l = getLiveryByColor(color);
    if (!l) {
      return {
        upper: JET_SLATE_UPPER,
        lower: JET_SLATE_LOWER,
        accent: color,
      };
    }
    const useSlate = l.body === 0xffffff;
    return {
      upper: l.jetUpper ?? (useSlate ? JET_SLATE_UPPER : l.body),
      lower: l.jetLower ?? (useSlate ? JET_SLATE_LOWER : l.body),
      accent: l.jetAccent ?? l.accent,
    };
  }

  function getCarColors(color) {
    const l = getLiveryByColor(color);
    if (!l) return {body: color, accent: CAR_OFF_WHITE};
    const flipWhite = l.body === 0xffffff;
    return {
      body: l.carBody ?? (flipWhite ? l.accent : l.body),
      accent: l.carAccent ?? (flipWhite ? CAR_OFF_WHITE : l.accent),
    };
  }

  function getPlanePaintColor(color, fallback = color) {
    return getLiveryByColor(color)?.paint ?? fallback;
  }

  // Deterministic color picker based on a hash of the user's UID.
  function getPlaneColor(uid) {
    if (!uid) return PLANE_COLORS[0];
    let hash = 0;
    for (let i = 0; i < uid.length; i++) {
      hash = uid.charCodeAt(i) + ((hash << 5) - hash);
    }
    const index = Math.abs(hash) % PLANE_COLORS.length;
    return PLANE_COLORS[index];
  }

  // ?livery= an index (0-7) or name (or legacy alias), for this visit only
  const _liveryParam = (getParam('livery', '') || '').trim().toLowerCase();
  const _liveryIndex = resolveLiveryIndex(_liveryParam);
  const START_LIVERY = _liveryIndex >= 0 ? PLANE_COLORS[_liveryIndex] : null;

  // --- DAY / NIGHT WARP ---
  // Maps raw cycle progress [0,1) to a warped time of day [0,1) (0 midnight,
  // 0.5 noon), so the 6-minute (360 s) day spends its time where the sky is
  // most beautiful. The day is split into phases by sun height (sunY, the sine
  // of its elevation; see flight-camera.js), each given a share of real time:
  //   night            sunY < -0.5        23 s each side of midnight
  //   twilight glow    -0.5 to -0.1       40 s at dawn, 40 s at dusk
  //   peak color       -0.1 to 0.1        45 s each (gold and pink sky,
  //                                       belt of Venus, cloud afterglow)
  //   golden light     0.1 to 0.4         40 s each
  //   full day         above 0.4          65 s
  // Within a phase the sun moves at a constant speed. Linear segments avoid
  // the phantom pauses an S-curve has at its knots. The phase edges are
  // computed for the equator (where sunrise is at 6:00) and shift by a few
  // minutes of clock time across the map's latitudes.
  const DAY_PHASE_SECONDS = [22.5, 40, 45, 40, 65];
  const DAY_PHASE_SUN_Y = [-0.5, -0.1, 0.1, 0.4];
  const SUN_DECLINATION = 0.409; // flight-camera.js
  const DAY_WARP_KNOTS = (() => {
    // The time of day (0-0.5, morning) at which the sun reaches height y
    const timeAtSunY = (y) =>
      Math.acos(-y / Math.cos(SUN_DECLINATION)) / (2 * Math.PI);
    const knots = [[0, 0]];
    let seconds = 0;
    DAY_PHASE_SUN_Y.forEach((y, i) => {
      seconds += DAY_PHASE_SECONDS[i];
      knots.push([seconds / 360, timeAtSunY(y)]);
    });
    knots.push([0.5, 0.5]);
    // The afternoon mirrors the morning
    for (let i = knots.length - 2; i >= 0; i--) {
      knots.push([1 - knots[i][0], 1 - knots[i][1]]);
    }
    return knots;
  })();

  function computeTimeOfDay(secondsInCycle) {
    const CYCLE_DURATION_S = 360;
    const p = (secondsInCycle % CYCLE_DURATION_S) / CYCLE_DURATION_S;
    for (let i = 0; i < DAY_WARP_KNOTS.length - 1; i++) {
      const [p0, w0] = DAY_WARP_KNOTS[i];
      const [p1, w1] = DAY_WARP_KNOTS[i + 1];
      if (p >= p0 && p <= p1) {
        return w0 + ((p - p0) / (p1 - p0)) * (w1 - w0);
      }
    }
    return p; // fallback (should never reach here)
  }

  // Inverse of computeTimeOfDay: returns the seconds into the 360 s cycle
  // that map to a target warped time of day in [0, 1).
  function secondsInCycleForTimeOfDay(targetTod) {
    const CYCLE_DURATION_S = 360;
    const w = ((targetTod % 1) + 1) % 1;
    for (let i = 0; i < DAY_WARP_KNOTS.length - 1; i++) {
      const [p0, w0] = DAY_WARP_KNOTS[i];
      const [p1, w1] = DAY_WARP_KNOTS[i + 1];
      if (w >= w0 && w <= w1) {
        const span = w1 - w0;
        const frac = span > 0 ? (w - w0) / span : 0;
        return (p0 + frac * (p1 - p0)) * CYCLE_DURATION_S;
      }
    }
    return w * CYCLE_DURATION_S;
  }

  // --- INPUT NORMALIZATION ---
  // Maps client pixel coordinates to a normalized range:
  //   x: [-1 (left), +1 (right)]
  //   y: [+1 (top),  -1 (bottom)]
  function computeInputPosition(clientX, clientY, width, height) {
    return {
      x: (clientX / width) * 2 - 1,
      y: -(clientY / height) * 2 + 1,
    };
  }

  // --- COMPASS HEADING ---
  // Converts a plane's Y-rotation (radians) to one of 8 compass direction strings.
  function computeHeadingDirection(rotationY) {
    const dirs = ['N', 'NW', 'W', 'SW', 'S', 'SE', 'E', 'NE'];
    let heading = rotationY % (Math.PI * 2);
    if (heading < 0) heading += Math.PI * 2;
    const deg = heading * (180 / Math.PI);
    const sector = Math.floor(((deg + 22.5) % 360) / 45);
    return dirs[sector];
  }

  const MAP_WIDTH = 120000;
  const wrapRadius = MAP_WIDTH / (Math.PI * 2);

  function noiseEpoch(s) {
    return s.seedEpoch !== undefined ? s.seedEpoch : s.noise2D(0.123, 0.456);
  }

  // Small answers getElevation needs again and again, kept for the noise and
  // world they were worked out for: each latitude's terrain type, each
  // tributary's place, and the highways' sweep at the last few places along
  // each (a chunk's rows and columns ask for the same ones over and over)
  const SWEEP_SLOTS = 128;
  const SWEEP_ROADS = 16;
  const _memo = {
    simplex: null,
    epoch: null,
    seed: null,
    types: new Map(),
    tributaries: new Map(),
    sweepAt: new Float64Array(SWEEP_SLOTS * SWEEP_ROADS).fill(NaN),
    sweep: new Float64Array(SWEEP_SLOTS * SWEEP_ROADS),
  };
  function memoFor(simplex) {
    const epoch = noiseEpoch(simplex);
    if (
      _memo.simplex !== simplex ||
      _memo.epoch !== epoch ||
      _memo.seed !== exports.WORLD_SEED
    ) {
      _memo.simplex = simplex;
      _memo.epoch = epoch;
      _memo.seed = exports.WORLD_SEED;
      _memo.types.clear();
      _memo.tributaries.clear();
      _memo.sweepAt.fill(NaN);
    }
    return _memo;
  }

  let _lastBasaltSaltSimplex = null;
  let _lastBasaltSaltEpoch = -1;
  let _lastBasaltSalt = 0;
  function getBasaltSalt(simplex) {
    const epoch = noiseEpoch(simplex);
    if (simplex === _lastBasaltSaltSimplex && epoch === _lastBasaltSaltEpoch) {
      return _lastBasaltSalt;
    }
    const salt = Math.floor((simplex.noise2D(12.34, 56.78) + 1) * 1e6);
    _lastBasaltSaltSimplex = simplex;
    _lastBasaltSaltEpoch = epoch;
    _lastBasaltSalt = salt;
    return salt;
  }

  // --- SNOW COVER ---
  // How snowy the north is, 0 to 1: none south of SNOW_START_LAT, full north
  // of SNOW_FULL_LAT, rising smoothly between (degrees north, 5000 units
  // each). Ground, water ice, trees and snowfall all use this, so they agree
  // where the snow starts. noiseShift (from snowNoiseShift) wobbles the edge.
  const SNOW_START_LAT = 1.5;
  const SNOW_FULL_LAT = 2.5;
  function snowFactorAt(z, noiseShift) {
    const lat = -z / 5000 + noiseShift;
    const t = Math.max(
      0,
      Math.min(1, (lat - SNOW_START_LAT) / (SNOW_FULL_LAT - SNOW_START_LAT))
    );
    return t * t * (3 - 2 * t);
  }
  // Fall color as you head north, like driving from Long Island up to the
  // Adirondacks in October. fallTurnAt is how far the broadleaf trees have
  // turned, 0 to 1: none south of FALL_START_LAT, all by FALL_FULL_LAT.
  // fallBareAt is how many have dropped their leaves: none south of
  // FALL_BARE_LAT, all by SNOW_START_LAT, where the snow takes over. Higher
  // ground turns a little earlier, and a slow wobble keeps the front from
  // being a straight line.
  const FALL_START_LAT = 0.2;
  const FALL_FULL_LAT = 1.0;
  const FALL_BARE_LAT = 1.3;
  function fallLat(x, z, height, simplex) {
    return (
      -z / 5000 +
      simplex.noise2D(x * 0.00015 + 300, z * 0.00015 - 300) * 0.12 +
      (Math.max(0, height - 40) / 150) * 0.15
    );
  }
  function smoothRamp(v, from, to) {
    const t = Math.max(0, Math.min(1, (v - from) / (to - from)));
    return t * t * (3 - 2 * t);
  }
  function fallTurnAt(x, z, height, simplex) {
    return smoothRamp(
      fallLat(x, z, height, simplex),
      FALL_START_LAT,
      FALL_FULL_LAT
    );
  }
  function fallBareAt(x, z, height, simplex) {
    return smoothRamp(
      fallLat(x, z, height, simplex),
      FALL_BARE_LAT,
      SNOW_START_LAT
    );
  }

  // --- REGION EDGES ---
  // Where the snow, the desert, the main continent's east coast and the
  // alien lands begin wanders in long, lazy curves (about a degree either
  // way, k picking the noise), so no region follows a line of latitude or
  // longitude.
  function regionWobble(x, z, simplex, k) {
    return (
      simplex.noise2D(x * 0.00004 + k * 31, z * 0.00004 - k * 17) * 0.75 +
      simplex.noise2D(x * 0.0001 - k * 13, z * 0.0001 + k * 7) * 0.25
    );
  }
  // The snow line and the desert's edge hold still near spawn's longitudes
  // (so the falls stay clear of the snow), wandering from 2.5 degrees
  // either side of 1 West
  function climateFade(x) {
    const t = Math.max(0, Math.min(1, (Math.abs(x + 5000) - 12500) / 10000));
    return t * t * (3 - 2 * t);
  }
  // This world's great mountains (peak-logic.js), the Great Peak first
  let peaks = [PEAK];
  let peaksSeed = null;
  function worldPeaks() {
    const seed = exports.WORLD_SEED | 0;
    if (peaksSeed !== seed) {
      peaksSeed = seed;
      peaks = [PEAK, ...dayPeaks(mulberry32(seed ^ 0x5eabed))];
    }
    return peaks;
  }
  exports.worldPeaks = worldPeaks;
  /** The one whose land (x, z) is on, or null. */
  exports.peakAt = (x, z) => {
    for (const p of worldPeaks()) {
      if (Math.hypot(x - p.X, z - p.Z) <= p.RADIUS) return p;
    }
    return null;
  };
  // How far on to one of them (x, z) is, 0 past its foot to 1
  function peaksHold(x, z) {
    const p = exports.peakAt(x, z);
    return p
      ? smoothRamp(p.RADIUS - Math.hypot(x - p.X, z - p.Z), 200, 1700)
      : 0;
  }
  // This world's three colossal hang-gliding mountains (giant-logic.js)
  let giants = [];
  let giantsSeed = null;
  function worldGiants() {
    const seed = exports.WORLD_SEED | 0;
    if (giantsSeed !== seed) {
      giantsSeed = seed;
      giants = dayGiants(mulberry32(seed ^ 0x91a47e));
    }
    return giants;
  }
  exports.worldGiants = worldGiants;
  /** The giant mountain whose reach contains (x, z), or null. */
  exports.giantAt = (x, z) => {
    for (const g of worldGiants()) {
      if (Math.abs(x - g.X) <= g.REACH && Math.abs(z - g.Z) <= g.REACH) {
        return g;
      }
    }
    return null;
  };
  exports.giantPropClearAt = (x, z) => {
    const g = exports.giantAt(x, z);
    return g ? giantPropClear(x, z, g) : false;
  };
  exports.giantSummit = giantSummit;
  exports.giantLaunch = giantLaunch;
  exports.giantLanding = giantLanding;
  function giantsHold(x, z) {
    const g = exports.giantAt(x, z);
    return g ? giantHold(x, z, g) : 0;
  }
  function peaksSnow(x, z) {
    let most = 0;
    for (const p of worldPeaks()) most = Math.max(most, peakSnow(x, z, p));
    return most;
  }
  // How far (degrees) the snow line is pushed south at (x, z)
  function snowWobble(x, z, simplex) {
    // (and round the great peak it's snowy however far south: peak-logic.js)
    const fade = climateFade(x);
    return (
      (fade > 0 ? regionWobble(x, z, simplex, 1) * 0.9 * fade : 0) +
      peaksSnow(x, z)
    );
  }
  // How far (degrees) the desert is pushed north at (x, z)
  function desertShift(x, z, simplex) {
    const fade = climateFade(x);
    return fade > 0 ? regionWobble(x, z, simplex, 2) * 0.9 * fade : 0;
  }
  // How far (units) the main continent's east coast (around 0 longitude) is
  // pushed east at latitude z; it holds still in the heartland
  function eastCoastShift(z, simplex) {
    const fade = heartlandFade(0, z);
    return fade > 0 ? regionWobble(0, z, simplex, 3) * 6000 * fade : 0;
  }
  // Where the western alien land begins: a longitude (units, negative)
  // around 10 West that wanders with latitude
  function westAlienEdge(z, simplex) {
    return -(10 + regionWobble(-50000, z, simplex, 4) * 1.4) * 5000;
  }
  // Neither alien land comes nearer than this, however its edge wanders, so
  // nearer in there's no need to work out where that is
  const ALIEN_FROM = 38000;
  // How alien (x, z) is, 0 to 1: rising over 15000 units past where the
  // eastern land (eastLandLon) or the western alien land begins
  function alienAt(x, z, simplex) {
    if (Math.abs(x) < ALIEN_FROM) return 0;
    const past =
      x > 0
        ? x - eastLandLon(-z / 5000, simplex) * 5000
        : westAlienEdge(z, simplex) - x;
    const t = Math.max(0, Math.min(1, past / 15000));
    return t * t * (3 - 2 * t);
  }

  // The terrain generator computes the first two noise values anyway and
  // passes their sum, plus snowWobble, straight to snowFactorAt; this is for
  // everything else.
  function snowNoiseShift(x, z, simplex) {
    return (
      simplex.noise2D(x * 0.0001, z * 0.0001) * 0.05 +
      simplex.noise2D(x * 0.0005, z * 0.0005) * 0.1 +
      snowWobble(x, z, simplex)
    );
  }

  // --- BIOME ---
  // Returns a biome value in [-1, 1] for a given world (x, z) position.
  // Requires a simplex noise object with a noise2D(x, y) method.
  function getBiome(x, z, simplex, preNx, preNy) {
    let nx0 = preNx;
    let ny0 = preNy;
    if (nx0 === undefined) {
      const angle0 = (x / MAP_WIDTH) * Math.PI * 2;
      nx0 = Math.cos(angle0) * wrapRadius;
      ny0 = Math.sin(angle0) * wrapRadius;
    }
    let noise =
      simplex.noise3D(
        nx0 * 0.00005 + 1000,
        z * 0.00005 + 1000,
        ny0 * 0.00005 + 1000
      ) * 0.5;
    const mapScale = 10000;
    let biomeBase = 0;
    // The east coast wanders with latitude (see eastCoastShift); everything
    // east-west below measures from it
    const westX = x;
    x -= eastCoastShift(z, simplex);

    if (x > 0) biomeBase -= Math.min(1, x / mapScale);

    if (z > 0) {
      let mtnInf = Math.min(1, z / mapScale);
      if (x < 0) {
        const westDamp = Math.max(0, Math.min(1, 1 + westX / 5000));
        mtnInf *= westDamp;
      } else if (x > 0) {
        // South-East transition zone starts much further south (Z > 8000)
        const zFade = Math.max(0, Math.min(1, (z - 8000) / 4000)); // Fades in from Z=8000 to Z=12000

        // Montauk Peninsula bulge: peaks at Z=3000, pushes coast out to X=8000
        const montaukDistZ = Math.abs(z - 3000);
        const montaukBulge = Math.max(0, 1 - montaukDistZ / 2500); // 1 at Z=3000, 0 at Z=500 and 5500

        // The land extends to 5,000 normally, stretches to 30,000 in the deep South-East, and bulges to 8,000 for Montauk
        const landExtent = 5000 + zFade * 25000 + montaukBulge * 3000;
        let eastDamp = Math.max(0, Math.min(1, 1 - x / landExtent));

        // Fracture noise only applies in the extended South-East zone
        const xFade = Math.min(1, x / 5000);
        const angle1 = (x / MAP_WIDTH) * Math.PI * 2;
        const nx1 = Math.cos(angle1) * wrapRadius;
        const ny1 = Math.sin(angle1) * wrapRadius;
        const fractureNoise =
          simplex.noise3D(nx1 * 0.00015, z * 0.00015, ny1 * 0.00015) *
          0.5 *
          xFade *
          zFade;

        eastDamp = Math.max(0, Math.min(1, eastDamp + fractureNoise));

        mtnInf *= eastDamp;
      }
      biomeBase += mtnInf;
    }

    return Math.max(-1, Math.min(1, biomeBase + noise));
  }

  const MAX_HIGHWAY_HEIGHT = 40 + 400; // Maximum altitude before carving a trench (WATER_LEVEL + 400)

  // --- ELEVATION ---
  // Returns the terrain height (always >= WATER_LEVEL) for a given world (x, z) position.
  // Requires a simplex noise object and a constants object { WATER_LEVEL, MOUNTAIN_LEVEL }.
  // --- AIRPORTS ---
  // A few fixed airfields, rare landmarks like the volcano and the
  // lighthouse (marked on the map). Each is a runway along \`angle\`
  // (radians from +X toward +Z) with the tower and hangar to its +v side.
  // `access` (-1 west, 1 east) gives it a road to the nearest highway
  // (ACCESS_ROADS), on a side where the road leaves the apron away from the
  // runway. Meadow Field's road is the cross-country highway's east end
  // (`crossCountry`); the other eastern airports have no highway to reach.
  const AIRPORTS = [
    {
      name: 'Meadow Field',
      x: 1500,
      z: 2400,
      angle: 0,
      access: -1,
      crossCountry: true,
    },
    {name: 'Mesa Field', x: -4800, z: 16200, angle: Math.PI / 4, access: -1},
    {name: 'Spruce Field', x: -4000, z: -17200, angle: 0, access: -1},
    {name: 'Lagoon Field', x: 5000, z: 4800, angle: (3 * Math.PI) / 4},
    {name: 'Dune Field', x: 10000, z: 25000, angle: Math.PI / 2},
    {
      name: 'Sagebrush Field',
      x: -25000,
      z: 10000,
      angle: -Math.PI / 4,
      access: 1,
    },
    {name: 'Frost Field', x: -22500, z: -20000, angle: 0, access: -1},
    {name: 'Coral Field', x: 17500, z: 15000, angle: Math.PI / 4},
    // Far out in the eastern alien land, among the basalt columns: Purrple
    // Cat's
    {name: 'Basalt Field', x: 57000, z: -5000, angle: Math.PI / 6},
  ];
  const RUNWAY_LENGTH = 800;
  const RUNWAY_WIDTH = 40;
  // The flat field around the runway (half sizes along and across it)
  const AIRFIELD_HALF_LENGTH = 470;
  const AIRFIELD_HALF_WIDTH = 120;
  const AIRPORT_FALLOFF = 380;
  // Clearance corridors along runway approach and departure headings (#137)
  const CORRIDOR_LENGTH = 3000;
  const CORRIDOR_BASE_WIDTH = 100;
  const CORRIDOR_EXPANSION = 0.08;
  const CORRIDOR_FALLOFF = 160;
  const CORRIDOR_SLOPE = 0.06;

  // How far (x, z) is outside an airport's flat field (0 inside), and its
  // position in the airport's frame: u along the runway, v across it
  function airportLocal(a, x, z) {
    const dx = x - a.x;
    const dz = z - a.z;
    const c = Math.cos(a.angle);
    const sn = Math.sin(a.angle);
    return {u: dx * c + dz * sn, v: -dx * sn + dz * c};
  }
  function airportDistance(a, x, z) {
    if (Math.abs(x - a.x) > 1200 || Math.abs(z - a.z) > 1200) return 1e9;
    const {u, v} = airportLocal(a, x, z);
    const du = Math.max(0, Math.abs(u) - AIRFIELD_HALF_LENGTH);
    const dv = Math.max(0, Math.abs(v) - AIRFIELD_HALF_WIDTH);
    return Math.sqrt(du * du + dv * dv);
  }
  // The airfield's height: the natural ground at its center, kept above the
  // water and below the high hills. Cached per noise, keyed by a sample of
  // it (reseeding changes the same noise object). null while it's being
  // worked out: getElevation calls itself (the highway's centerline), and
  // those calls skip the airports instead of recursing.
  const _airportHeights = new WeakMap();
  function airportFieldHeight(i, simplex, constants, lerp) {
    const epoch = noiseEpoch(simplex);
    let cache = _airportHeights.get(simplex);
    if (
      !cache ||
      cache.epoch !== epoch ||
      cache.continent !== exports.CONTINENT ||
      cache.worldSeed !== exports.WORLD_SEED
    ) {
      cache = {
        epoch,
        continent: exports.CONTINENT,
        worldSeed: exports.WORLD_SEED,
        heights: [],
      };
      _airportHeights.set(simplex, cache);
    }
    const heights = cache.heights;
    if (heights[i] === undefined) {
      heights[i] = null;
      const a = AIRPORTS[i];
      const natural = getElevation(a.x, a.z, simplex, constants, lerp, {
        ignoreAirports: true,
      });
      const water = constants.WATER_LEVEL || 40;
      heights[i] = Math.min(220, Math.max(water + 15, natural));
    }
    return heights[i];
  }
  // Whether (x, z) is on an airfield, plus margin: props stay off it
  function isOnAirport(x, z, margin = 0) {
    for (let i = 0; i < AIRPORTS.length; i++) {
      if (airportDistance(AIRPORTS[i], x, z) <= margin) return true;
    }
    return false;
  }

  // --- LANDFORMS ---
  // How much (x, z) is open plain and how much plateau, each 0 to 1, from
  // one slow field: low values are plains, high ones plateaus (with a
  // steep, wandering edge, the escarpment)
  const PLAINS_FLOOR = 85;
  const PLATEAU_RISE = 300;
  function landformAt(x, z, simplex, forRoad = false, preNx, preNy) {
    let nx = preNx;
    let ny = preNy;
    if (nx === undefined) {
      const angle = (x / MAP_WIDTH) * Math.PI * 2;
      nx = Math.cos(angle) * wrapRadius;
      ny = Math.sin(angle) * wrapRadius;
    }
    const slow = simplex.noise3D(
      nx * 0.00006 + 311,
      z * 0.00006 - 207,
      ny * 0.00006 + 311
    );
    const f = simplex.noise3D(
      nx * 0.0002 - 173,
      z * 0.0002 + 419,
      ny * 0.0002 - 173
    );
    const b = simplex.noise3D(
      nx * 0.00018 + 523,
      z * 0.00018 - 389,
      ny * 0.00018 + 523
    );
    const dip = smoothRamp(b, -0.18, 0.24);
    if (forRoad) {
      return {
        plains: smoothRamp(-slow, 0.18, 0.38),
        plateau: smoothRamp(f, -0.12, 0.24) * smoothRamp(b, -0.22, 0.3),
      };
    }
    const edge =
      simplex.noise3D(nx * 0.0008 - 51, z * 0.0008 + 19, ny * 0.0008 - 51) *
      0.055;
    return {
      plains: smoothRamp(-slow, 0.18, 0.38),
      plateau: smoothRamp(f + edge, 0.04, 0.075) * dip,
    };
  }

  // --- DOMAIN WARPING ---
  // getElevation samples the land at warped coordinates, which makes
  // coastlines and rivers organic. Each returns the offset to add to x or z
  // (both from the unwarped x and z). The fine layers (hills, crags, the
  // mountains' spurs, the coast's islets) take only DETAIL_WARP of it: the
  // full warp stretches them into streaks and fingerprint whorls.
  const DETAIL_WARP = 0.25;
  function domainWarpX(x, z, simplex) {
    const angle = (x / MAP_WIDTH) * Math.PI * 2;
    const nx = Math.cos(angle) * wrapRadius;
    const ny = Math.sin(angle) * wrapRadius;
    return simplex.noise3D(nx * 0.0002, z * 0.0002, ny * 0.0002) * 1000;
  }
  function domainWarpZ(x, z, simplex) {
    const angle = (x / MAP_WIDTH) * Math.PI * 2;
    const nx = Math.cos(angle) * wrapRadius;
    const ny = Math.sin(angle) * wrapRadius;
    return simplex.noise3D(nx * 0.0002, z * 0.0002 + 123.4, ny * 0.0002) * 1000;
  }

  // --- PROCEDURAL TERRAIN TYPE ---
  // What runs along latitude band latIndex (1 lat = 5000 units): a
  // mountain range, a major or minor river, or nothing (buffer)
  function proceduralTerrainType(latIndex, simplex, terrainFrequency = 0.8) {
    if (latIndex === 0) return 'major_river'; // Equator override
    // The first ranges north and south (1 North, 1 South) are always there,
    // so every flight meets mountains early (#76). Later ones vary by seed.
    if (latIndex === 1 || latIndex === -1) return 'mountain';
    if (terrainFrequency !== 0.8) {
      return seededTerrainType(latIndex, simplex, terrainFrequency);
    }
    const {types} = memoFor(simplex);
    let type = types.get(latIndex);
    if (type === undefined) {
      type = seededTerrainType(latIndex, simplex, terrainFrequency);
      types.set(latIndex, type);
    }
    return type;
  }
  function seededTerrainType(latIndex, simplex, terrainFrequency) {
    // Use a non-zero Y coordinate so we don't sample along an axis (which can be 0)
    // Multiply by 1.5 to stretch the Simplex noise output closer to the [-1.0, 1.0] range
    const tNoise = simplex.noise2D(latIndex * terrainFrequency, 1234.5) * 1.5;
    if (tNoise > 0.4) return 'mountain';
    if (tNoise < -0.4) return 'minor_river';
    return 'buffer';
  }

  // --- RIVER CHANNELS ---
  // How strongly the rivers and their tributaries carve the land at warped
  // (x, z) (origX: unwarped): river and tributary, 0 to 1 (1 in the channel,
  // easing out across the banks). `offset` gives the strongest channel's
  // signed distance across it at any warped point, and `downstream` which
  // way its water runs (see getRiverFlow). Shared by getElevation's carving
  // and the flow.
  const TRIBUTARY_SPACING = 7000;
  // The tributary at spot k along latitude l's river: which side it's on,
  // where (baseX) and at what z it joins, and how long it is; or null
  function tributaryAt(k, l, simplex) {
    const {tributaries} = memoFor(simplex);
    const key = k * 1000 + l;
    let spot = tributaries.get(key);
    if (spot !== undefined) return spot;
    spot = null;
    const presence = simplex.noise2D(k * 0.731 + l * 17.3, 911.1);
    if (Math.abs(presence) >= 0.15) {
      const baseX =
        k * TRIBUTARY_SPACING +
        simplex.noise2D(k * 0.577 + l * 7.9, 222.2) * 2000;
      spot = {
        side: presence > 0 ? 1 : -1,
        baseX,
        length: 2500 + (simplex.noise2D(k * 0.419 + l * 3.3, 333.3) + 1) * 1250,
        riverZ: getRiverCenterZ(baseX, 0, simplex, l),
      };
    }
    tributaries.set(key, spot);
    return spot;
  }
  function riverChannelAt(
    x,
    z,
    origX,
    simplex,
    terrainFrequency = 0.8,
    preNx,
    preNy
  ) {
    const latScale = 5000;
    const currentLat = Math.round(z / latScale);
    const _lerp = (a, b, t) => a + (b - a) * t;
    let maxRiverFactor = 0;
    let maxTributaryFactor = 0;
    // The strongest river and tributary, for getRiverFlow
    let riverChannel = null;
    let tribChannel = null;
    // Estuaries: rivers widen over the last 6 km before the east coast
    // (1.0 West to 0.2 East), up to 4.5x at the mouth.
    const estuary = Math.min(1, Math.max(0, (origX + 5000) / 6000));
    const estuaryWiden = estuary * estuary * (3 - 2 * estuary);
    let rNx = preNx;
    let rNy = preNy;

    // Check adjacent latitudes to find any nearby rivers (since they meander up to 5000 units)
    for (let l = currentLat - 1; l <= currentLat + 1; l++) {
      const type = proceduralTerrainType(l, simplex, terrainFrequency);
      if (type === 'major_river' || type === 'minor_river') {
        if (rNx === undefined) {
          const rAngle = (x / MAP_WIDTH) * Math.PI * 2;
          rNx = Math.cos(rAngle) * wrapRadius;
          rNy = Math.sin(rAngle) * wrapRadius;
        }
        const riverCenterZ = exports.getRiverCenterZ
          ? exports.getRiverCenterZ(x, z, simplex, l)
          : l * latScale; // Fallback

        const distToRiver = Math.abs(z - riverCenterZ);

        let riverWidth, riverBankWidth;
        if (type === 'major_river') {
          const widthNoise = simplex.noise3D(rNx * 0.0005, 200, rNy * 0.0005);
          const widthVariation = (widthNoise + 1) * 0.5; // Map from [-1, 1] to [0, 1]
          riverWidth = 120 + widthVariation * 180; // Min 120, max 300
          riverBankWidth = 100 + widthVariation * 100;
        } else {
          // Smaller rivers
          const widthNoise = simplex.noise3D(
            rNx * 0.0008,
            l * 10.0,
            rNy * 0.0008
          );
          const widthVariation = (widthNoise + 1) * 0.5;
          riverWidth = 100 + widthVariation * 100; // Min 100, max 200
          riverBankWidth = 60 + widthVariation * 40;
        }
        riverWidth *= 1 + 3.5 * estuaryWiden;
        riverBankWidth *= 1 + 1.5 * estuaryWiden;

        // Tributaries: side streams joining the river from the north or
        // south at irregular spots (up to one per 7 km of river), running
        // 2.5 to 5 km, meandering and narrowing toward their source. Only
        // inland: near the sea they would braid the estuary.
        if (estuary < 0.3) {
          const k0 = Math.round(x / TRIBUTARY_SPACING);
          const k1 = x > k0 * TRIBUTARY_SPACING ? k0 + 1 : k0 - 1;
          for (const k of [k0, k1]) {
            const spot = tributaryAt(k, l, simplex);
            if (!spot) continue; // some spots have none
            const {side, baseX, length} = spot;
            const along = (z - spot.riverZ) * side;
            if (along < 0 || along > length) continue;
            const t = along / length;
            const centerX =
              baseX +
              simplex.noise2D(along * 0.0006 + k * 5.1, l * 9.7 + 444) *
                450 *
                Math.min(1, along / 400);
            const tribWidth = _lerp(riverWidth * 0.45, 18, t);
            const tribBank = _lerp(riverBankWidth * 0.6, 30, t);
            const d = Math.abs(x - centerX);
            let f = 0;
            if (d <= tribWidth) {
              f = 1;
            } else if (d < tribWidth + tribBank) {
              const u = (d - tribWidth) / tribBank;
              f = 1 - u * u * (3 - 2 * u);
            }
            f *= Math.min(1, (1 - t) / 0.15); // taper out at the source
            if (f > maxTributaryFactor) {
              maxTributaryFactor = f;
              tribChannel = {l, k, side, baseX};
            }
          }
        }

        let riverFactor = 0;
        if (distToRiver <= riverWidth) {
          riverFactor = 1.0;
        } else if (distToRiver < riverWidth + riverBankWidth) {
          // Smooth transition zone
          const t = (distToRiver - riverWidth) / riverBankWidth;
          // Smoothstep curve for natural banks
          riverFactor = 1.0 - t * t * (3 - 2 * t);
        }

        if (riverFactor > maxRiverFactor) {
          maxRiverFactor = riverFactor;
          riverChannel = {l};
        }
      }
    }

    return {
      river: maxRiverFactor,
      tributary: maxTributaryFactor,
      riverChannel,
      tribChannel,
      estuary: estuaryWiden,
    };
  }

  // A channel's signed distance across it at warped (x, z): north/south of a
  // river's centerline, east/west of a tributary's
  function channelOffset(channel, x, z, simplex) {
    const {l} = channel;
    if (channel.k === undefined) {
      return z - getRiverCenterZ(x, z, simplex, l);
    }
    const {k, side, baseX} = channel;
    const along = (z - getRiverCenterZ(baseX, z, simplex, l)) * side;
    const centerX =
      baseX +
      simplex.noise2D(along * 0.0006 + k * 5.1, l * 9.7 + 444) *
        450 *
        Math.min(1, along / 400);
    return x - centerX;
  }

  // --- RIVER FLOW ---
  // Which way the water runs at (x, z), scaled by how much it's in a
  // channel: [x, z] up to unit length, or null off the rivers. Rivers run
  // east to the sea (slowing through the estuaries), tributaries toward the
  // river they join. The direction follows the channel through the domain
  // warp: along the lines of equal distance across it.
  function getRiverFlow(x, z, simplex) {
    const warped = (px, pz) => [
      px + domainWarpX(px, pz, simplex),
      pz + domainWarpZ(px, pz, simplex),
    ];
    const [wx, wz] = warped(x, z);
    const c = riverChannelAt(wx, wz, x, simplex);
    const trib = c.tributary > c.river;
    let strength = trib ? c.tributary : c.river * (1 - 0.6 * c.estuary);
    if (strength <= 0) return null;
    const channel = trib ? c.tribChannel : c.riverChannel;
    const offsetAt = (px, pz) =>
      channelOffset(channel, ...warped(px, pz), simplex);
    const e = 2;
    const o = offsetAt(x, z);
    const gx = (offsetAt(x + e, z) - o) / e;
    const gz = (offsetAt(x, z + e) - o) / e;
    const len = Math.hypot(gx, gz);
    if (len < 1e-6) return null;
    let fx = -gz / len;
    let fz = gx / len;
    // Rivers run east; tributaries back toward their river
    if (trib ? fz * channel.side > 0 : fx < 0) {
      fx = -fx;
      fz = -fz;
    }
    return [fx * strength, fz * strength];
  }

  // --- COAST DETAIL ---
  // A rugged, intricate coast: coves and spits (domain warping), broad bights
  // and promontories, fjords, island chains, barrier islands and lagoons.
  // Returns the ground height at (x, z) across a coast, where t runs from 0
  // (the land's edge of the coast) to 1 (open sea). `o` holds noise offsets,
  // so each coast differs, and macroAmp how far the broad shape moves the
  // shore. Every coast of the continent's outline uses it.
  const COAST_OUTLINE = {
    warpX: 88,
    warpZ: -44,
    macro: 0,
    fjord: 200,
    region: 555,
    island: 111,
    barrier: 333,
    rough: 0,
  };
  function coastDetail(x, z, t, o, simplex, waterLevel, macroAmp = 80) {
    // Intense domain warping for micro edges (coves, spits, tombolos)
    const dwScale = 800;
    const xAngle = (x / MAP_WIDTH) * Math.PI * 2;
    const xNx = Math.cos(xAngle) * wrapRadius;
    const xNy = Math.sin(xAngle) * wrapRadius;
    const qx =
      x +
      simplex.noise3D(
        xNx * 0.0006 + o.warpX,
        z * 0.0006 + o.warpX,
        xNy * 0.0006 + o.warpX
      ) *
        dwScale;
    const qz =
      z +
      simplex.noise3D(
        xNx * 0.0006 + o.warpZ,
        z * 0.0006 + o.warpZ,
        xNy * 0.0006 + o.warpZ
      ) *
        dwScale;
    // The islets and roughness take only part of the warp (DETAIL_WARP)
    const fx = x + (qx - x) * DETAIL_WARP;
    const fz = z + (qz - z) * DETAIL_WARP;

    // How broken this stretch of coast is: slow noise turns the fjords and
    // island chains down to smooth shores in places (0.15 to 1)
    const r = Math.max(
      0,
      Math.min(
        1,
        (simplex.noise2D(x * 0.00005 + 70, z * 0.00005 - 40) + 0.2) / 0.6
      )
    );
    const rugged = 0.15 + 0.85 * r * r * (3 - 2 * r);

    const qxAngle = (qx / MAP_WIDTH) * Math.PI * 2;
    const qxNx = Math.cos(qxAngle) * wrapRadius;
    const qxNy = Math.sin(qxAngle) * wrapRadius;

    // Macro shape (bights and promontories)
    const macroNoise = simplex.noise3D(
      qxNx * 0.0001 + o.macro,
      qz * 0.0001 + o.macro,
      qxNy * 0.0001 + o.macro
    );

    // Base elevation drops off into the deep ocean
    let h = 120 - t * 160 + macroNoise * macroAmp;

    // Fjords (rias): deep, narrow cuts into the land
    const fjordNoise =
      1.0 -
      Math.abs(
        simplex.noise3D(
          qxNx * 0.0003 + o.fjord,
          qz * 0.0003 + o.fjord,
          qxNy * 0.0003 + o.fjord
        )
      );
    if (fjordNoise > 0.7) {
      const carveT = (fjordNoise - 0.7) / 0.3;
      h -= Math.pow(carveT, 2.0) * 200 * rugged; // Deep steep trenches
    }

    let fxNx;
    let fxNy;

    // Archipelagos: island clusters breaking off from the land
    const islandRegion = simplex.noise3D(
      xNx * 0.0002 + o.region,
      z * 0.0002 + o.region,
      xNy * 0.0002 + o.region
    );
    if (islandRegion > 0.3) {
      const fxAngle = (fx / MAP_WIDTH) * Math.PI * 2;
      fxNx = Math.cos(fxAngle) * wrapRadius;
      fxNy = Math.sin(fxAngle) * wrapRadius;
      const islandNoise = simplex.noise3D(
        fxNx * 0.0015 + o.island,
        fz * 0.0015 + o.island,
        fxNy * 0.0015 + o.island
      );
      if (islandNoise > 0.3) {
        h += Math.pow((islandNoise - 0.3) / 0.7, 1.5) * 300 * rugged;
      }
    }

    // Transitional geometries: barrier islands and lagoons / tidal flats
    const distToSeaLevel = Math.abs(h - waterLevel);
    if (distToSeaLevel < 15) {
      const flatT = 1.0 - distToSeaLevel / 15;
      const flatSmooth = flatT * flatT * (3 - 2 * flatT);
      h += (waterLevel - 2 - h) * flatSmooth * 0.6;

      const barrierNoise =
        1.0 -
        Math.abs(
          simplex.noise3D(
            qxNx * 0.001 + o.barrier,
            qz * 0.001 + o.barrier,
            qxNy * 0.001 + o.barrier
          )
        );
      if (barrierNoise > 0.85) {
        h += Math.pow((barrierNoise - 0.85) / 0.15, 2.0) * 12 * flatSmooth;
      }
    }

    // Surface roughness
    if (h > waterLevel - 5) {
      if (fxNx === undefined) {
        const fxAngle = (fx / MAP_WIDTH) * Math.PI * 2;
        fxNx = Math.cos(fxAngle) * wrapRadius;
        fxNy = Math.sin(fxAngle) * wrapRadius;
      }
      h +=
        simplex.noise3D(
          fxNx * 0.004 + o.rough,
          fz * 0.004 + o.rough,
          fxNy * 0.004 + o.rough
        ) * 30;
    }
    return h;
  }

  // --- THE CONTINENT'S OUTLINE ---
  // The land ends in sea on every side. Each outline is a few overlapping,
  // tilted ellipses, [lon, lat, lon radius, lat radius, degrees turned
  // counter-clockwise] in degrees: `main` for the main continent, `east` for
  // the eastern land. Every outline also keeps the island sea (ISLAND_SEA):
  // coasts only cut into land, never build it, so its islands survive. The
  // world seed picks one (or ?continent=<name>).
  const CONTINENTS = [
    {
      // The body tilts from north-west to south-east, with a long peninsula
      // running south-west and a cape in the north.
      name: 'leaning',
      main: [
        [-6, 0, 10.5, 4.6, -14],
        [-14.5, -6.5, 5.5, 1.7, 55],
        [-2.5, 4.8, 3.2, 1.4, 70],
      ],
      east: [[15, 0, 4.6, 7.5, 18]],
    },
    {
      // Wide in the north, narrowing south to a point (like Africa or South
      // America).
      name: 'taper',
      main: [
        [-7.5, 1.5, 10.5, 4.2, 4],
        [-6.5, -3.5, 6, 3.6, -18],
        [-5, -7.5, 3, 3.2, -25],
      ],
      east: [[14.5, 1, 4, 6.5, -15]],
    },
    {
      // A western arm curves south and hooks round toward the east, sheltering
      // a bay.
      name: 'crescent',
      main: [
        [-5.5, 0.5, 9, 4.2, 3],
        [-15, -2.5, 3.5, 2.2, 65],
        [-13.5, -7.5, 3.4, 1.6, 25],
        [-8.5, -9.8, 3.2, 1.4, -5],
      ],
      east: [[15, -1, 4.5, 6, 0]],
    },
    {
      // Two big lobes on a diagonal, a high north-west and a low south-east,
      // joined at the waist.
      name: 'lobes',
      main: [
        [-13, 2.5, 6.5, 4.2, 28],
        [-3.5, -2.5, 7.5, 4.4, 28],
        [-7.5, 0, 4, 3.6, 0],
      ],
      east: [[15.5, -2, 5, 5.5, -30]],
    },
    {
      // A long leg runs south-east from the west, ending in a toe and a heel,
      // with a deep gulf inside it.
      name: 'boot',
      main: [
        [-7, 1, 9.5, 4.2, 0],
        [-11, -6, 6.5, 1.9, -48],
        [-6.2, -10.6, 2.3, 1.1, 20],
        [-9.5, -10, 1.6, 1.4, 0],
      ],
      east: [[15, 0, 4.4, 7, 10]],
    },
  ];
  const ISLAND_SEA = [5, -1, 7.5, 7, 0];
  // Each outline's ellipses, ready to measure: centre, radii and rotation
  for (const c of CONTINENTS) {
    c.ellipses = [...c.main, ...c.east, ISLAND_SEA].map(
      ([lon, lat, rLon, rLat, turn]) => ({
        lon,
        lat,
        rLon,
        rLat,
        cos: Math.cos((turn * Math.PI) / 180),
        sin: Math.sin((turn * Math.PI) / 180),
      })
    );
  }
  // The eastern land rises out of the island sea over this many units
  const EAST_LAND_RISE = 6000;

  // --- BASALT HONEYCOMB (the eastern alien land) ---
  // How much land the eastern land has at (x, z), from swirling,
  // domain-warped noise: above 0.05 is land (the higher, the taller the
  // columns), below is sea.
  function eastLandBase(x, z, simplex) {
    const eastEdge = eastLandLon(-z / 5000, simplex) * 5000;
    const t = Math.max(0, Math.min(1, (x - eastEdge) / EAST_LAND_RISE));
    const warpStrength = Math.max(0.3, t * t * (3 - 2 * t)) * 3000;
    const a0 = (x / MAP_WIDTH) * Math.PI * 2;
    const nx0 = Math.cos(a0) * wrapRadius;
    const ny0 = Math.sin(a0) * wrapRadius;
    const wx1 =
      simplex.noise3D(nx0 * 0.0002, z * 0.0002 + 77.3, ny0 * 0.0002) *
      warpStrength;
    const wz1 =
      simplex.noise3D(nx0 * 0.0002 + 33.1, z * 0.0002, ny0 * 0.0002 + 33.1) *
      warpStrength;
    const a1 = ((x + wx1) / MAP_WIDTH) * Math.PI * 2;
    const nx1 = Math.cos(a1) * wrapRadius;
    const ny1 = Math.sin(a1) * wrapRadius;
    const z1 = z + wz1;
    const wx2 =
      simplex.noise3D(nx1 * 0.00015, z1 * 0.00015 + 11.5, ny1 * 0.00015) *
      warpStrength *
      0.5;
    const wz2 =
      simplex.noise3D(
        nx1 * 0.00015 + 55.2,
        z1 * 0.00015,
        ny1 * 0.00015 + 55.2
      ) *
      warpStrength *
      0.5;
    const xw = x + wx1 + wx2;
    const zw = z + wz1 + wz2;
    const aw = (xw / MAP_WIDTH) * Math.PI * 2;
    const nxw = Math.cos(aw) * wrapRadius;
    const nyw = Math.sin(aw) * wrapRadius;
    return simplex.noise3D(nxw * 0.0003, zw * 0.0003, nyw * 0.0003);
  }
  // Columns sit on a hexagonal grid this far apart, nudged off it a little
  const BASALT_CELL = 1000;
  // How far an organ pipe rises above its ledge, at most (deep in the land)
  const BASALT_SPIRE = 2000;
  // An organ pipe stands this far in from its column's edge, on a ledge
  const SPIRE_INSET = 220;
  const BASALT_ROW = (BASALT_CELL * Math.sqrt(3)) / 2;
  // A hash of a column (0 to 1), different for each world seed (salt)
  function basaltHash(col, row, salt) {
    let h =
      Math.imul(col, 374761393) ^
      Math.imul(row, 668265263) ^
      Math.imul(salt, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  // Each column's land base and top height, per noise instance (world seed)
  const basaltCache = new WeakMap();
  function basaltColumn(col, row, salt, simplex) {
    const epoch = noiseEpoch(simplex);
    let entry = basaltCache.get(simplex);
    if (!entry) {
      entry = {salt, epoch, map: new Map()};
      basaltCache.set(simplex, entry);
    } else if (
      entry.salt !== salt ||
      entry.epoch !== epoch ||
      entry.map.size > 8192
    ) {
      entry.salt = salt;
      entry.epoch = epoch;
      entry.map.clear();
    }
    const cache = entry.map;
    const key = col * 100003 + row;
    let cell = cache.get(key);
    if (!cell) {
      const jx = (basaltHash(col, row, salt) - 0.5) * BASALT_CELL * 0.3;
      const jz = (basaltHash(row, col, salt + 1) - 0.5) * BASALT_CELL * 0.3;
      const cx = (col + (row & 1) * 0.5) * BASALT_CELL + jx;
      const cz = row * BASALT_ROW + jz;
      const base = eastLandBase(cx, cz, simplex);
      const eastEdge = eastLandLon(-cz / 5000, simplex) * 5000;
      const rise = Math.min(1, Math.max(0, (cx - eastEdge) / EAST_LAND_RISE));
      // Land columns: taller toward the middle of the land, and each its
      // own height, so neighbors step up and down; tops lean a little
      let top = 0;
      if (base > 0.05) {
        const inland = Math.min(1, (base - 0.05) * 4);
        const tall = 220 + 340 * rise;
        top =
          30 +
          (0.25 + 0.75 * inland) *
            (0.2 + 0.8 * basaltHash(col + 7, row - 3, salt)) *
            tall;
      }
      // Organ pipes: in scattered clusters (a slow noise field), some land
      // columns shoot up far above the rest from a ledge at their usual
      // height, so there are towers to fly between and see from afar
      let spire = 0;
      if (top > 0) {
        const clump = simplex.noise2D(cx * 0.00015 + 91.7, cz * 0.00015 - 23.4);
        if (basaltHash(col - 13, row + 17, salt) < (clump - 0.3) * 1.5) {
          spire =
            (0.35 + 0.65 * basaltHash(col + 19, row - 7, salt)) *
            BASALT_SPIRE *
            rise;
        }
      }
      cell = {
        cx,
        cz,
        top,
        spire,
        // Picks the colour of its top and whether mushrooms crowd it (see
        // basaltColumnAt)
        tint: basaltHash(col + 23, row + 29, salt),
        tiltX: (basaltHash(col - 5, row + 9, salt) - 0.5) * 0.12,
        tiltZ: (basaltHash(col + 11, row + 2, salt) - 0.5) * 0.12,
      };
      cache.set(key, cell);
    }
    return cell;
  }
  // The honeycomb at (x, z): the column it's on (h1 is its top there, 0 for
  // sea) and the ground height h, which drops into a
  // ravine near the column's edge. A ravine's floor is set by the lower of
  // the two columns either side, so low ground floods into channels and the
  // coast falls straight into the sea.
  const RAVINE_FLOOR = 35;
  const RAVINE_TOP = 90;
  function basaltAt(x, z, simplex, waterLevel) {
    const salt = getBasaltSalt(simplex);
    const row0 = Math.round(z / BASALT_ROW);
    let c1 = null;
    let c2 = null;
    let d1 = Infinity;
    let d2 = Infinity;
    for (let row = row0 - 1; row <= row0 + 1; row++) {
      const col0 = Math.round(x / BASALT_CELL - (row & 1) * 0.5);
      for (let col = col0 - 1; col <= col0 + 1; col++) {
        const c = basaltColumn(col, row, salt, simplex);
        const d = (x - c.cx) ** 2 + (z - c.cz) ** 2;
        if (d < d1) {
          d2 = d1;
          c2 = c1;
          d1 = d;
          c1 = c;
        } else if (d < d2) {
          d2 = d;
          c2 = c;
        }
      }
    }
    // Distance to the edge shared with the next nearest column
    const gap = Math.hypot(c2.cx - c1.cx, c2.cz - c1.cz);
    const edge = (d2 - d1) / (2 * gap);
    const tilt = (c) => (x - c.cx) * c.tiltX + (z - c.cz) * c.tiltZ;
    const h1 = c1.top > 0 ? waterLevel + c1.top + tilt(c1) : 0;
    const h2 = c2.top > 0 ? waterLevel + c2.top + tilt(c2) : 0;
    const floor = Math.max(waterLevel - 10, Math.min(h1, h2) * 0.45);
    const t = Math.max(
      0,
      Math.min(1, (edge - RAVINE_FLOOR) / (RAVINE_TOP - RAVINE_FLOOR))
    );
    let h = h1 > 0 ? floor + (h1 - floor) * t * t * (3 - 2 * t) : 0;
    if (c1.spire > 0) {
      const s = Math.max(0, Math.min(1, (edge - SPIRE_INSET) / 50));
      h += c1.spire * s * s * (3 - 2 * s);
    }
    return {h, h1};
  }
  // The column nearest (x, z) in the eastern land's honeycomb, for its top's
  // colour and props: {top (0 for sea), spire, tint (0 to 1)}
  function basaltColumnAt(x, z, simplex) {
    const salt = getBasaltSalt(simplex);
    const row0 = Math.round(z / BASALT_ROW);
    let best = null;
    let bestD = Infinity;
    for (let row = row0 - 1; row <= row0 + 1; row++) {
      const col0 = Math.round(x / BASALT_CELL - (row & 1) * 0.5);
      for (let col = col0 - 1; col <= col0 + 1; col++) {
        const c = basaltColumn(col, row, salt, simplex);
        const d = (x - c.cx) ** 2 + (z - c.cz) ** 2;
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
    }
    return best;
  }
  let continent = CONTINENTS[0];
  // ?continent=<name> forces an outline; otherwise the world seed picks one.
  // Workers can't see the URL, so it travels with each chunk job.
  exports.CONTINENT = getParam('continent', null);
  // Tall grass and wheat round the camera when it's low (grass.js); ?grass=0
  // turns it off
  exports.GRASS = getParam('grass', '1') !== '0';
  // Tyre tracks and skid marks (tire-tracks.js), on unless ?tracks=0
  exports.TIRE_TRACKS = getParam('tracks', '1') !== '0';
  // Procedural surface detail on roads, runways, aprons and close-range ground
  // (constants.js, terrain-geometry.js); ?textures=0 turns it off
  exports.TEXTURES =
    (getSwitchParam('textures') ?? getSwitchParam('texture')) !== false;
  let continentSeed = null;
  let continentForced = null;
  // Sets `continent` for the current seed (and forced name), when they change
  function pickContinent() {
    if (
      continentSeed === exports.WORLD_SEED &&
      continentForced === exports.CONTINENT
    ) {
      return;
    }
    continentSeed = exports.WORLD_SEED;
    continentForced = exports.CONTINENT;
    const forced = CONTINENTS.find((c) => c.name === continentForced);
    const pick = Math.floor(
      mulberry32(continentSeed ^ 0x51ed27)() * CONTINENTS.length
    );
    continent = forced || CONTINENTS[pick];
  }
  // How much the nearest coast to the last point continentPast measured
  // faces south (the warm south coast), 0 to 1
  let coastSouthness = 0;
  // How far (degrees, roughly) the last point continentPast measured lies
  // outside the land's own ellipses (the outline without the island sea):
  // above 0 is the island sea or open sea, not a lake on the land
  let coastLandPast = 0;
  // How far past the coast (x, z) lies, seaward, in units (negative inland):
  // a smooth union of the outline's ellipses (rounded where they meet),
  // warped at the 1-3 degree scale so no edge stays a clean curve, and
  // roughened so the shore isn't smooth either.
  const CONTINENT_BLEND = 1.2; // degrees
  const _ellipseDist = new Float64Array(16);
  function continentPast(x, z, simplex) {
    const lon =
      x / 5000 +
      simplex.noise2D(x * 0.000044 + 300, -z * 0.000044) * 1.1 +
      simplex.noise2D(x * 0.00012 + 310, -z * 0.00012) * 0.45;
    const lat =
      -z / 5000 +
      simplex.noise2D(x * 0.000044 - 300, -z * 0.000044 + 9) * 1.1 +
      simplex.noise2D(x * 0.00012 - 310, -z * 0.00012 + 9) * 0.45;
    // Distance outside each ellipse (degrees, roughly), then a smooth min
    const ellipses = continent.ellipses;
    let m = Infinity;
    for (let i = 0; i < ellipses.length; i++) {
      const e = ellipses[i];
      const dx = lon - e.lon;
      const dy = lat - e.lat;
      const u = (dx * e.cos + dy * e.sin) / e.rLon;
      const v = (-dx * e.sin + dy * e.cos) / e.rLat;
      const d = (Math.hypot(u, v) - 1) * Math.min(e.rLon, e.rLat);
      _ellipseDist[i] = d;
      if (d < m) m = d;
    }
    let sum = 0;
    let land = Infinity;
    for (let i = 0; i < ellipses.length; i++) {
      sum += Math.exp(-(_ellipseDist[i] - m) / CONTINENT_BLEND);
      // The island sea is always the last ellipse
      if (i < ellipses.length - 1 && _ellipseDist[i] < land) {
        land = _ellipseDist[i];
      }
    }
    coastLandPast = land;
    const past = (m - CONTINENT_BLEND * Math.log(sum)) * 5000;
    coastSouthness = Math.max(0, Math.min(1, (-lat - 2.5) / 2.5));
    return (
      past +
      simplex.noise2D(x * 0.00035, z * 0.00035) * 1400 +
      simplex.noise2D(x * 0.0012, z * 0.0012) * 450
    );
  }
  // Where the eastern land rises out of the island sea: a longitude
  // (degrees) around 10 East that wanders with latitude, with a cape at 1.5
  // North and a bay at 4.5 South
  const bump = (v, centre, width) => Math.exp(-(((v - centre) / width) ** 2));
  function eastLandLon(lat, simplex) {
    return (
      10.3 -
      bump(lat, 1.5, 1.8) * 1.6 +
      bump(lat, -4.5, 1.5) * 1.4 +
      (simplex.noise2D(lat * 0.22 + 250, 65.5) * 0.7 +
        simplex.noise2D(lat * 0.7 + 350, 18.5) * 0.3) *
        0.8
    );
  }
  // The coast (coastDetail) spans this many units across the outline,
  // centred on it, and blends in from the land over COAST_BLEND more
  const COAST_BAND = 10000;
  const COAST_BLEND = 2500;
  // The heartland around spawn, the falls, the volcano and the nearest
  // airports: no coast touches it, whatever the outline, within
  // HEARTLAND_INNER units of (1 West, 0), and coasts fade in out to
  // HEARTLAND_OUTER
  const HEARTLAND_X = -5000;
  const HEARTLAND_INNER = 12500;
  const HEARTLAND_OUTER = 20000;
  // How much coasts may shape (x, z), 0 in the heartland to 1 beyond it
  function heartlandFade(x, z) {
    const d = Math.hypot(x - HEARTLAND_X, z);
    const t = Math.max(
      0,
      Math.min(1, (d - HEARTLAND_INNER) / (HEARTLAND_OUTER - HEARTLAND_INNER))
    );
    return t * t * (3 - 2 * t);
  }
  // How far past the coast (x, z) lies, as continentPast, but -Infinity in
  // the heartland, which no coast touches, to skip the work there
  function continentPastFar(x, z, simplex) {
    if (Math.hypot(x - HEARTLAND_X, z) < HEARTLAND_INNER) {
      coastSouthness = 0;
      coastLandPast = -Infinity;
      return -Infinity;
    }
    return continentPast(x, z, simplex);
  }
  // The warm south coast: where it drowns land, the sea floor is a shallow
  // sandy shelf (turquoise water) instead of deep, out to about this far past
  // the outline, with reefs just under the surface and low sand cays
  const SOUTH_SHELF = 5000;
  function southShelfFloor(x, z, simplex, waterLevel) {
    // Sandy floor 2 to 4.5 units down, rippled
    let h =
      waterLevel - 3.2 + simplex.noise2D(x * 0.0007 + 31, z * 0.0007) * 1.3;
    // Reefs: ridged lines just under the surface
    const reef = 1 - Math.abs(simplex.noise2D(x * 0.0011 - 7, z * 0.0011 + 5));
    if (reef > 0.8) h = Math.max(h, waterLevel - 1.6 + (reef - 0.8) * 4);
    // Sand cays, a few units high
    const cay = simplex.noise2D(x * 0.0008 + 91, z * 0.0008 - 17);
    if (cay > 0.72) h = Math.max(h, waterLevel - 1 + (cay - 0.72) * 30);
    return h;
  }

  // Whether the northern sea at (x, z), coastPast units out from the coast,
  // is frozen. Open water runs along the shore in a lane that wanders from
  // nothing (ice frozen to the shore, in among the islands) to about 9000
  // units (open bays), with a ragged edge. Past it lies a band of floes that
  // grow larger and closer together over ICE_FLOE_BAND units, until they
  // join into solid pack.
  const ICE_FLOE_BAND = 12500;
  function seaIceAt(x, z, coastPast, simplex) {
    const lane = Math.max(
      0,
      Math.min(
        9000,
        3500 + simplex.noise2D(x * 0.00006 + 17, z * 0.00006 - 5) * 7000
      )
    );
    const ragged = simplex.noise2D(x * 0.0007 + 3, z * 0.0007 + 9) * 1200;
    const into = (coastPast - lane - ragged) / ICE_FLOE_BAND;
    if (into <= 0) return false;
    if (into >= 1) return true;
    const floe =
      simplex.noise2D(x * 0.0011 + 41, z * 0.0011 - 23) * 0.6 +
      simplex.noise2D(x * 0.003 - 7, z * 0.003 + 11) * 0.4;
    return floe > 0.9 - into * 1.9;
  }

  // How frozen the island sea is at (x, z), 0 to 1, at latitude lat (with
  // the frozen lakes' wobble): drift ice from about 3.9 North, scattered
  // floes (the same noise as seaIceAt's) that crowd together over the next
  // ISLAND_SEA_ICE_BAND degrees, with a wide wobble of their own so their
  // southern edge wanders. Never quite solid, so leads of open water run
  // through it out to the coast. Edges ramp over a little height, not a
  // step on the terrain grid.
  const ISLAND_SEA_ICE_BAND = 2.2;
  function islandSeaIceAt(x, z, lat, simplex) {
    const into =
      (lat + simplex.noise2D(x * 0.00008 + 71, z * 0.00008 - 3) * 0.5 - 3.9) /
      ISLAND_SEA_ICE_BAND;
    if (into <= 0) return 0;
    const floe =
      simplex.noise2D(x * 0.0011 + 41, z * 0.0011 - 23) * 0.6 +
      simplex.noise2D(x * 0.003 - 7, z * 0.003 + 11) * 0.4;
    const threshold = 0.9 - Math.min(into, 1) * 1.2;
    // Not south of 3.85 North, where the ground no longer colours as ice
    return (
      smoothRamp(floe - threshold, 0, 0.06) * smoothRamp(-z / 5000, 3.85, 4)
    );
  }

  // --- THE CANYON (landmark, south-east of spawn) ---
  // A Grand Canyon: a deep, meandering gorge cut into a raised desert
  // plateau, its walls stepped in tiers of cliffs and benches, buttes
  // standing inside it and side canyons scalloping its rims, with a river at
  // the bottom that opens into the island sea. It runs south from about 0.6
  // East, 2.3 South and turns east to its mouth near 2.8 East, 5.4 South:
  // land in every continent outline, clear of the airports, and far enough
  // inland to leave room along the coast for the east coast highway. Its
  // plateau eases down beside every highway (roadClear). Points are
  // [lon, lat] in degrees.
  // Its shape is laid out at [lon, lat] 0.6 East of where it stands and
  // moved west by CANYON_SHIFT, noise and all, so the gorge keeps the shape
  // (and the bridges) it had before the move
  const CANYON_SHIFT = 3000;
  const _canyonShape = [
    [1.0, -2.3],
    [1.4, -3.4],
    [1.0, -4.4],
    [1.6, -5.1],
    [2.6, -5.4],
    // The river runs on out to open water, past the plateau's end
    [4.4, -5.6],
  ];
  const CANYON_PATH = _canyonShape.map(([lon, lat]) => [
    lon - CANYON_SHIFT / 5000,
    lat,
  ]);
  // Where along the path the plateau ends (the rest is the river's mouth)
  const CANYON_PLATEAU_END = 4;
  const CANYON_PLATEAU = 300; // Rim height
  const CANYON_TIERS = 5; // Cliff-and-bench steps from river to rim
  // How far the table dips away from the rim: this share of the rim's
  // height above the water, over this many units out from the gorge
  const CANYON_DIP = 0.27;
  const CANYON_DIP_RUN = 1000;
  // How far the table reaches past the gorge's rim (on average), and how
  // wide its edge's cliff is
  const CANYON_SHELF = 650;
  const CANYON_CLIFF = 70;
  const _canyonPts = _canyonShape.map(([lon, lat]) => [
    lon * 5000,
    -lat * 5000,
  ]);
  const _canyonLen = [0];
  for (let i = 1; i < _canyonPts.length; i++) {
    _canyonLen.push(
      _canyonLen[i - 1] +
        Math.hypot(
          _canyonPts[i][0] - _canyonPts[i - 1][0],
          _canyonPts[i][1] - _canyonPts[i - 1][1]
        )
    );
  }
  const CANYON_LENGTH = _canyonLen[CANYON_PLATEAU_END];
  const CANYON_RIVER_END = _canyonLen[_canyonLen.length - 1];
  // Its bounding box, padded by the plateau's reach, to skip the work
  // everywhere else
  const CANYON_REACH = 6000;
  const _canyonBox = [
    Math.min(..._canyonPts.map((p) => p[0])) - CANYON_REACH - CANYON_SHIFT,
    Math.max(..._canyonPts.map((p) => p[0])) + CANYON_REACH - CANYON_SHIFT,
    Math.min(..._canyonPts.map((p) => p[1])) - CANYON_REACH,
    Math.max(..._canyonPts.map((p) => p[1])) + CANYON_REACH,
  ];
  // How strongly (x, z) is part of the canyon's landform, 0 to 1 (for its
  // rock colours), and its ground height there. Returns null outside it.
  const _canyonOut = {weight: 0, height: 0};
  function canyonAt(x, z, simplex, waterLevel) {
    if (
      x < _canyonBox[0] ||
      x > _canyonBox[1] ||
      z < _canyonBox[2] ||
      z > _canyonBox[3]
    ) {
      return null;
    }
    // Into the shape's own frame (see CANYON_SHIFT)
    x += CANYON_SHIFT;
    // Meanders: the course bends back and forth around the path
    const qx = x + simplex.noise2D(x * 0.00035 + 61, z * 0.00035) * 900;
    const qz = z + simplex.noise2D(x * 0.00035 - 61, z * 0.00035 + 4) * 900;
    // Nearest point on the path: distance across, and how far along
    let d = Infinity;
    let along = 0;
    for (let i = 1; i < _canyonPts.length; i++) {
      const [ax, az] = _canyonPts[i - 1];
      const [bx, bz] = _canyonPts[i];
      const sx = bx - ax;
      const sz = bz - az;
      const len2 = sx * sx + sz * sz;
      const t = Math.max(
        0,
        Math.min(1, ((qx - ax) * sx + (qz - az) * sz) / len2)
      );
      const dist = Math.hypot(qx - ax - sx * t, qz - az - sz * t);
      if (dist < d) {
        d = dist;
        along = _canyonLen[i - 1] + t * Math.sqrt(len2);
      }
    }
    // Half width at the rim, scalloped by side canyons
    const halfWidth =
      1500 +
      simplex.noise2D(along * 0.0005 + 13, 2.5) * 450 +
      Math.abs(simplex.noise2D(x * 0.0011 - 33, z * 0.0011 + 8)) * 650;
    // The plateau: solid around the canyon, then easing back into the
    // desert over what land is already there (landWeight), so it doesn't
    // fill in the coast's inlets and islands
    // (core: the old, wider reach, which the east coast highway keeps clear of)
    const plateauReach = halfWidth + 1200;
    // The table ends at a ragged cliff (CANYON_SHELF out past the gorge's
    // rim, wandering in and out in promontories and bays), with lone mesas
    // and buttes left standing off it, then the desert below
    const edge =
      halfWidth +
      CANYON_SHELF +
      simplex.noise2D(x * 0.0011 - 71, z * 0.0011 + 23) * 380 +
      simplex.noise2D(x * 0.004 + 5, z * 0.004 - 13) * 90;
    const table = 1 - smoothRamp(d, edge, edge + CANYON_CLIFF);
    const outlier =
      d < edge + 2200
        ? smoothRamp(
            simplex.noise2D(x * 0.0017 + 211, z * 0.0017 - 97) +
              simplex.noise2D(x * 0.006 - 7, z * 0.006 + 59) * 0.08,
            0.58,
            0.62
          ) *
          (1 - smoothRamp(d, edge + 1400, edge + 2200))
        : 0;
    // ... and lowering toward the mouth, where it meets the sea
    const mouth = Math.max(0, Math.min(1, (CANYON_LENGTH - along) / 5000));
    const core = d < plateauReach ? 1 : 0;
    const weight = Math.max(table, outlier) * mouth;
    // Past the plateau's end only the river's channel remains
    const channel = Math.max(0, 1 - d / 320);
    if (weight <= 0 && channel <= 0) return null;
    const rim =
      waterLevel +
      (CANYON_PLATEAU - waterLevel) * (0.35 + 0.65 * mouth) +
      simplex.noise2D(x * 0.0004 + 9, z * 0.0004 - 9) * 25;
    // Out on the table: highest at the rim, dipping gently away from the
    // gorge (CANYON_DIP of the rim's height above the water, over
    // CANYON_DIP_RUN), rolling, and drifted over with the desert's dunes in
    // patches. The rim itself stays a crisp level edge (lip).
    let top = rim;
    if (d > halfWidth) {
      const out = d - halfWidth;
      top -=
        (rim - waterLevel) * CANYON_DIP * Math.min(1, out / CANYON_DIP_RUN);
      const lip = smoothRamp(out, 80, 500);
      const rolling =
        simplex.noise2D(x * 0.0022 + 17, z * 0.0022 - 29) * 14 +
        simplex.noise2D(x * 0.006 - 41, z * 0.006 + 3) * 5;
      top += lip * (rolling + duneAt(x - CANYON_SHIFT, z, simplex) * 0.7);
    }
    // The gorge, shallow at its head and full depth further down
    const head = Math.max(0, Math.min(1, along / 4000));
    let h = top;
    // How much (x, z) is inside the gorge (for its rock colours), easing out
    // just past the rim
    const gorgeIn =
      Math.max(0, Math.min(1, (halfWidth + 150 - d) / 300)) * head;
    if (d < halfWidth) {
      const river = waterLevel - 4;
      // Inner gorge: the river, then a narrow floor
      const inner = 260;
      let gorge;
      if (d < inner) {
        const f = d / inner;
        gorge = river + (waterLevel + 14 - river) * f * f;
      } else {
        // Tiers of cliffs and benches up to the rim; noise wobbles the tier
        // lines so the cliffs aren't neat contours
        const u = Math.max(
          0,
          Math.min(
            1,
            (d - inner) / (halfWidth - inner) +
              simplex.noise2D(x * 0.0018 + 5, z * 0.0018 - 5) * 0.06
          )
        );
        const tier = Math.min(CANYON_TIERS - 1, Math.floor(u * CANYON_TIERS));
        const f = u * CANYON_TIERS - tier;
        const cliff = Math.min(1, f / 0.35);
        const step = (tier + cliff * cliff * (3 - 2 * cliff)) / CANYON_TIERS;
        gorge = waterLevel + 14 + (rim - waterLevel - 14) * step;
        // Buttes: flat-topped towers left standing inside the canyon
        const butte = simplex.noise2D(x * 0.0013 + 77, z * 0.0013 - 31);
        if (butte > 0.55 && d > inner + 200) {
          const top = rim - 30 - (1 - u) * 60;
          const b = Math.min(1, (butte - 0.55) / 0.08);
          gorge = Math.max(gorge, gorge + (top - gorge) * b);
        }
      }
      h = rim + (gorge - rim) * head;
    }
    // The river's channel, down to the sea past the plateau's end
    if (along > CANYON_LENGTH - 2500 && along < CANYON_RIVER_END) {
      const ch = waterLevel - 4 + (d / 320) ** 2 * 20;
      if (weight <= 0) {
        h = ch;
      } else {
        h = Math.min(h, ch);
      }
    }
    _canyonOut.weight = Math.max(
      weight,
      channel * (along > CANYON_LENGTH - 2500 ? 1 : 0)
    );
    _canyonOut.core = core;
    _canyonOut.gorge = gorgeIn * mouth;
    _canyonOut.height = h;
    return _canyonOut;
  }
  // How much (x, z) is inside the canyon's gorge, 0 to 1 (its rock colours)
  function canyonRockAt(x, z, simplex) {
    const c = canyonAt(x, z, simplex, 40);
    return c ? c.gorge : 0;
  }
  // The height of each tier of the gorge's walls, river to rim
  const CANYON_TIER_HEIGHT = (CANYON_PLATEAU - 40 - 14) / CANYON_TIERS;

  // --- THE FALLS (landmark, north of spawn) ---
  // An asymmetric cuesta headland rising to sheer south-southeast and east
  // escarpments (~360 units above sea level) while tilting gently down a
  // northern dip slope and tapering west-northwest into the 1N foothills.
  // A stream winds south from a pond hollow and leaps from a cove-warped bay
  // at (0, -4500) into a plunge tarn/bay, with room to fly behind the curtain.
  // fallsAt returns the blended height for unwarped world coordinates.
  const FALLS_X = 0;
  const FALLS_Z = -4750;
  // The plane starts at spawn turned this far (radians) north-west, so the
  // Falls pass about 1200 units off the right wing instead of dead ahead
  // (unless the URL sets a position; heading still sets the turn)
  const SPAWN_YAW = (15 * Math.PI) / 180;
  function spawnYaw() {
    const placed = [parsedLat, parsedLon, START_X, START_Z].some(
      (v) => v !== null && v !== undefined
    );
    return placed ? 0 : SPAWN_YAW;
  }
  const FALLS_RADIUS = 420; // to the south bay's rim from FALLS_Z
  const FALLS_LIP = 396; // height of the valley floor where it falls off
  const FALLS_BAY = 205; // the bay's radius
  const FALLS_BAY_DEPTH = 170; // how far it cuts into the wall
  const FALLS_LIP_Z = FALLS_Z + FALLS_RADIUS - FALLS_BAY_DEPTH;
  const FALLS_POND = 260; // how far north of the lip the pond is
  const FALLS_POND_RADIUS = 60;
  const FALLS_TREND = (14 * Math.PI) / 180; // WNW cuesta trend toward 1N range
  const FALLS_TREND_CA = Math.cos(FALLS_TREND);
  const FALLS_TREND_SA = Math.sin(FALLS_TREND);
  const FALLS_SPUR_LENGTH = 2950;
  // How far east of the lip the valley floor is, s units north of the lip:
  // an S-bend, back in line at the lip and at the pond, and running straight
  // out to the lip
  function fallsValleyX(s) {
    const bend = Math.sin((Math.PI * Math.min(s, FALLS_POND)) / 130);
    return 40 * bend * Math.min(1, s / 60);
  }
  // Cuesta spine coordinates (u along the WNW ridge, v across it toward SSW)
  const _fallsCoords = {u: 0, v: 0};
  function fallsSpineCoords(x, z, simplex) {
    const dx = x - FALLS_X;
    const dz = z - FALLS_Z;
    const u = -dx * FALLS_TREND_CA - dz * FALLS_TREND_SA;
    const wander =
      230 * simplex.noise2D(u * 0.00085 + 301, 17) * smoothRamp(u, 260, 980);
    _fallsCoords.u = u;
    _fallsCoords.v = -dx * FALLS_TREND_SA + dz * FALLS_TREND_CA - wander;
    return _fallsCoords;
  }
  // The crown and dip-slope surface: near the lip and pond it holds the stream
  // valley, pond hollow, and rocky crags; north-northwest across the backslope
  // and west-northwest toward the 1N range it tapers naturally into wooded
  // foothills (passing under 200 units across spawn's flight path). Sets _fallsTop.
  const _fallsTop = {crag: 0, valley: 0, crown: 0};
  const FALLS_CRAG = 26; // a crag's height
  function fallsTopShape(x, z, simplex) {
    const dx = x - FALLS_X;
    const s = FALLS_LIP_Z - z; // distance north of the lip
    const {u, v} = fallsSpineCoords(x, z, simplex);
    const across = dx - fallsValleyX(s);

    // Crown plateau around the stream, pond, and headland brink
    const crownU = 1 - smoothRamp(u, 180, 640);
    const crownNorth = 1 - smoothRamp(-v, 110, 480);
    const crown = crownU * crownNorth;

    let crownTop = FALLS_LIP + 0.08 * Math.min(Math.max(0, s), 200);
    crownTop += 0.02 * Math.min(140, Math.max(0, s - 200));
    crownTop += 0.025 * Math.min(260, Math.abs(across));
    const valley =
      Math.exp(-(across * across) / (2 * 90 * 90)) *
      smoothRamp(s, -40, 20) *
      (1 - smoothRamp(s, FALLS_POND + 50, FALLS_POND + 190));
    crownTop +=
      8 *
      (simplex.noise2D(x * 0.005 + 13, z * 0.005 + 13) * 0.5 + 0.5) *
      (1 - valley);
    const fromPond = Math.hypot(across, s - FALLS_POND) / FALLS_POND_RADIUS;
    if (fromPond < 1) crownTop -= 4.5 * (1 - fromPond * fromPond);

    const clear =
      smoothRamp(Math.abs(across), 85, 150) * smoothRamp(fromPond, 1.5, 2.5);
    const knob =
      simplex.noise2D(x * 0.0036 + 211, z * 0.0036 - 87) * 0.7 +
      simplex.noise2D(x * 0.0075 - 41, z * 0.0075 + 53) * 0.3;
    const crag =
      smoothRamp(knob, 0.18, 0.46) *
      clear *
      crown *
      (0.65 + 0.35 * simplex.noise2D(x * 0.0018 - 5, z * 0.0018 + 9));
    crownTop += FALLS_CRAG * crag;

    // Monotonic WNW cuesta taper: drops below 200 by u = 1150 (spawn's path)
    // and fades gradually into rolling hills and the 1N range without a bulb
    const westShoulder = smoothRamp(u, 160, 1100);
    const westTail = smoothRamp(u, 1000, FALLS_SPUR_LENGTH);
    const tailCrest =
      136 * (1 - westTail) +
      34 * (1 - smoothRamp(u, FALLS_SPUR_LENGTH - 500, FALLS_SPUR_LENGTH));
    const ridgeNoise =
      (simplex.noise2D(x * 0.0014 - 61, z * 0.0014 + 97) * 24 +
        simplex.noise2D(x * 0.0034 + 19, z * 0.0034 - 43) * 11) *
      (1 - crown * 0.85) *
      (1 - westTail * 0.55);
    const spineCrest = crownTop * (1 - westShoulder) + tailCrest * westShoulder;

    // Northern dip slope: tilts gently down toward the northern lakes and
    // valleys, broken by 2D foothill spurs instead of a vertical back cliff
    const northPast = Math.max(0, -v - (115 - 65 * westShoulder));
    const northSpan =
      1120 -
      540 * westShoulder +
      220 * simplex.noise2D(x * 0.0013 + 141, z * 0.0013 - 83);
    const northT = Math.min(1, northPast / Math.max(260, northSpan));
    const northEase = 1 - northT * northT * (3 - 2 * northT);

    const dipH = Math.max(0, spineCrest + ridgeNoise) * northEase;
    _fallsTop.crag = crag;
    _fallsTop.valley = valley * crown;
    _fallsTop.crown = crown;
    return crown > 0 ? dipH + (crownTop - dipH) * crown : dipH;
  }
  // Signed distance (world units) outside the south-southeast and east
  // cuesta headland rim (negative on the plateau and northern dip slope), plus
  // mid-wall shelf factor _fallsShelf (0 to 1, suppressed beside the bay)
  let _fallsShelf = 0;
  function fallsOut(x, z, simplex) {
    const dx = x - FALLS_X;
    const {u, v} = fallsSpineCoords(x, z, simplex);
    const u0 = -90;
    const vc = -150;
    const R =
      515 -
      220 * smoothRamp(u, 160, 1300) -
      120 * smoothRamp(u, 1300, FALLS_SPUR_LENGTH);

    // Suppressed right at the waterfall lip so the stream lip stays exact
    const nearLip =
      Math.exp(-(dx * dx) / (2 * 95 * 95)) *
      Math.exp(-((z - FALLS_LIP_Z) * (z - FALLS_LIP_Z)) / (2 * 95 * 95));
    const edgeWarp =
      (simplex.noise2D(x * 0.0014 + 31, z * 0.0014 - 47) * 105 +
        simplex.noise2D(x * 0.0034 - 19, z * 0.0034 + 63) * 44 +
        simplex.noise2D(x * 0.0072 + 83, z * 0.0072 - 29) * 15) *
      (1 - nearLip * 0.92);

    const du = Math.max(0, u0 - u);
    const dv =
      v >= vc ? v - vc : (vc - v) * (1 - 0.88 * smoothRamp(u, u0, 460));
    const rimOut = Math.hypot(du, dv) - (R + edgeWarp);

    // Asymmetric cove warp on the bay jaws while keeping the lip at (0, FALLS_LIP_Z) fixed
    const jawWarp =
      (simplex.noise2D(x * 0.0026 - 11, z * 0.0026 + 39) * 34 +
        simplex.noise2D(x * 0.006 + 51, z * 0.006 - 23) * 14) *
      (1 - nearLip);
    const bayDist =
      FALLS_BAY +
      jawWarp -
      Math.hypot(dx * 0.92, z - (FALLS_LIP_Z + FALLS_BAY));
    const inBay = smoothRamp(bayDist, -140, -10);
    _fallsShelf =
      smoothRamp(
        simplex.noise2D(x * 0.0019 + 71, z * 0.0019 - 113),
        -0.08,
        0.28
      ) *
      (1 - inBay) *
      (1 - smoothRamp(u, 420, 900));
    return Math.max(rimOut, bayDist);
  }
  function fallsAt(x, z, simplex, waterLevel, baseElev) {
    if (
      x < FALLS_X - 3200 ||
      x > FALLS_X + 1450 ||
      z < FALLS_Z - 1900 ||
      z > FALLS_Z + 1350
    ) {
      return baseElev;
    }
    const top = fallsTopShape(x, z, simplex);
    const out = fallsOut(x, z, simplex);
    const shelf = _fallsShelf;
    const {u} = _fallsCoords;

    // Plunge tarn nestled solely along the south-southeast foot of the scarp,
    // warped into an irregular natural cove without any landward moat
    const lx = x - (FALLS_X + 45);
    const lz = z - (FALLS_LIP_Z + 225);
    const wx =
      lx +
      simplex.noise2D(x * 0.0017 - 91, z * 0.0017 + 53) * 145 +
      simplex.noise2D(x * 0.0041 + 37, z * 0.0041 - 79) * 55;
    const wz =
      lz +
      simplex.noise2D(x * 0.0019 + 67, z * 0.0019 - 29) * 95 +
      simplex.noise2D(x * 0.0044 - 53, z * 0.0044 + 19) * 38;
    const lakeD = Math.hypot(wx / 490, wz / 285);
    const inTarn = 1 - smoothRamp(lakeD, 0.65, 1.08);

    // Wall steepness softens westward as the cuesta lowers into the WNW ridge
    const gentleWest = smoothRamp(u, 260, 1150);
    const cliffSpan = 30 + 300 * gentleWest;
    const apronSpan = 55 + 140 * gentleWest;

    const base = waterLevel + 28;
    const floor = waterLevel - 15;
    // Dry inland bluffs meet hillsides at their natural height without carving
    // a sand-level trench, while coastal cliffs plunge into the sea and the
    // south bay plunges into the tarn.
    const dryLand = smoothRamp(baseElev, waterLevel, waterLevel + 10);
    const dryFoot =
      baseElev + (Math.max(waterLevel + 14, baseElev) - baseElev) * dryLand;
    const targetBase = Math.min(
      top,
      base + (Math.max(base, dryFoot) - base) * (1 - inTarn)
    );
    const targetFloor = Math.min(
      targetBase,
      dryFoot + (floor - dryFoot) * inTarn
    );
    const ledge =
      targetBase +
      Math.max(0, top - FALLS_CRAG * _fallsTop.crag - targetBase) * 0.45;
    const wide =
      95 * shelf * (1 - gentleWest) * smoothRamp(top - targetBase, 90, 180);

    let scarpH;
    if (out <= 0) {
      scarpH = top;
    } else if (wide > 1 && out < 12) {
      scarpH = top + (ledge - top) * (out / 12);
    } else if (wide > 1 && out < 12 + wide) {
      scarpH = Math.max(targetBase, ledge - 12 * ((out - 12) / 95));
    } else if (out < cliffSpan + wide) {
      const dropStart = wide > 1 ? 12 + wide : 0;
      const dropSpan = Math.max(18, cliffSpan + wide - dropStart);
      const startH =
        wide > 1
          ? Math.max(targetBase, ledge - 12 * shelf * (1 - gentleWest))
          : top;
      scarpH = startH + (targetBase - startH) * ((out - dropStart) / dropSpan);
    } else if (out < cliffSpan + apronSpan + wide) {
      const tApron = (out - cliffSpan - wide) / apronSpan;
      scarpH = targetBase + (targetFloor - targetBase) * tApron;
    } else {
      scarpH = targetFloor;
    }

    // Dip-slope and WNW cuesta ridge floor: merges organically into rolling
    // hills and the 1N range while letting lakes and ponds keep crisp shores
    let spurH = 0;
    const spurSpan = 42 + 300 * gentleWest + wide;
    if (out < spurSpan && top > 42) {
      const tOut = out <= 0 ? 0 : out / spurSpan;
      spurH = top * (1 - tOut * tOut * (3 - 2 * tOut));
      if (baseElev < 58 && spurH < 155) {
        const wetSpur = 35 + (spurH - 35) * smoothRamp(spurH, 95, 155);
        spurH = wetSpur + (spurH - wetSpur) * smoothRamp(baseElev, 34, 58);
      }
    }
    const spurBase = Math.max(baseElev, spurH);

    // Authoritative on the high crown (valley, pond, crags) and down the sheer
    // SSE/east scarp face; outside the cliff base, tarnW carves the plunge tarn
    const insideCrown = _fallsTop.crown * (1 - smoothRamp(out, -5, 45));
    const onScarpFace =
      smoothRamp(out, -45, -10) *
      (1 - smoothRamp(out, 45 + wide, 115 + wide)) *
      (1 - smoothRamp(u, 260, 620)) *
      smoothRamp(top, waterLevel + 40, waterLevel + 150);
    const coreW = Math.max(insideCrown, onScarpFace);
    const tarnW =
      inTarn * smoothRamp(out, cliffSpan + 5, cliffSpan + apronSpan);

    const afterLand = spurBase + (scarpH - spurBase) * coreW;
    return afterLand + (floor - afterLand) * tarnW;
  }
  // For terrain-gen.js's colours and props, near the mountain's high crown
  // and sheer scarp walls (unwarped world coordinates)
  const _fallsSite = {out: 0, crag: 0, valley: 0};
  function fallsSiteAt(x, z, simplex) {
    if (
      x < FALLS_X - 1300 ||
      x > FALLS_X + 900 ||
      z < FALLS_Z - 950 ||
      z > FALLS_Z + 800
    ) {
      return null;
    }
    const top = fallsTopShape(x, z, simplex);
    const out = fallsOut(x, z, simplex);
    if (out > 120 || (out < -20 && _fallsTop.crown < 0.25)) return null;
    if (top < 140 && out < 0) return null;
    _fallsSite.out = out;
    const onTop = out < 0;
    _fallsSite.crag = onTop ? _fallsTop.crag : 0;
    _fallsSite.valley = onTop ? _fallsTop.valley : 0;
    return _fallsSite;
  }

  // --- THE SWAMP / BAYOU LOWLAND ---
  // A broad lowland basin between the heartland (1 South) and the southern
  // desert (2.2 South), spanning from 3.8 West to 0.24 East (X = -19000 to
  // 1200, Z = 6000 to 10800). Kept clear of the volcano at (-5000, 5000),
  // the canyon head at (2000, 11500), and well inland of the east coast
  // beach and highway.
  function swampFactorAt(x, z, simplex) {
    if (x < -21500 || x > 3500 || z < 4500 || z > 12500) return 0;
    const wx =
      simplex.noise2D(x * 0.00018 + 41, z * 0.00018 - 19) * 1400 +
      simplex.noise2D(x * 0.00055 - 73, z * 0.00055 + 29) * 500;
    const wz =
      simplex.noise2D(x * 0.00022 - 17, z * 0.00022 + 53) * 900 +
      simplex.noise2D(x * 0.0006 + 89, z * 0.0006 - 37) * 350;
    const sx = x + wx;
    const sz = z + wz;
    const west = smoothRamp(sx, -19500, -16000);
    const east = 1 - smoothRamp(sx, -800, 1200);
    const north = smoothRamp(sz, 5800, 7000);
    const south = 1 - smoothRamp(sz, 9400, 10800);
    let f = west * east * north * south;
    if (f <= 0) return 0;
    // Keep clear of the volcano (X = -5000, Z = 5000) and canyon head (X = 2000, Z = 11500)
    const distV = Math.hypot(x + 5000, z - 5000);
    f *= smoothRamp(distV, 2100, 2900);
    const distC = Math.hypot(x - 2000, z - 11500);
    f *= smoothRamp(distC, 2200, 3200);
    const desert = desertLowlandAt(x, z, simplex);
    f *= 1 - smoothRamp(desert, 0.05, 0.35);
    return f;
  }

  // --- THE DESERT LOWLAND ---
  // How deep in the desert (x, z) is, 0 to 1: from about 2.2 South (where
  // the sand has taken over) to full by 3.2 South, following the desert's
  // wandering edge (desertShift)
  function desertLowlandAt(x, z, simplex) {
    return smoothRamp(z / 5000 + desertShift(x, z, simplex), 2.2, 3.2);
  }
  // How far a highway at (x, z) has worn to packed dirt, 0 to 1: deep in
  // the desert, away from the heartland, easing in over several kilometres
  function roadDirtAt(x, z, simplex) {
    return (
      smoothRamp(z / 5000 + desertShift(x, z, simplex), 2.5, 3.5) *
      smoothRamp(Math.abs(z), 13500, 18500)
    );
  }
  // How a highway's surface weathers at (x, z), each 0 to 1: sun-bleached
  // and dusty in the desert (and wearing to packed dirt further out),
  // snow-dusted in the north, a little strange in the alien lands
  // (terrain-chunks.js tints the road and its markings by these)
  function roadWeatherAt(x, z, simplex) {
    return {
      dust: desertLowlandAt(x, z, simplex),
      dirt: roadDirtAt(x, z, simplex),
      snow: snowFactorAt(z, snowNoiseShift(x, z, simplex)),
      alien: alienAt(x, z, simplex),
    };
  }
  // Dunes: long ridges across the prevailing wind (from the west-south-west),
  // with a gentle windward slope and a steep lee face, in dune fields that
  // cover most of the desert. Height above the ground, 0 to about 44.
  // Salt pans sit this far above the water
  const SALT_PAN_RISE = 0.8;
  // How far the desert's lakes have dried to salt pan here, 0 to 1 (see THE
  // DESERT'S SALT PANS in getElevation). origX/origZ unwarped, biome from the
  // warped point.
  function saltPanDry(origX, origZ, biome, simplex) {
    const desert = desertLowlandAt(origX, origZ, simplex);
    if (desert <= 0.15) return 0;
    const dryness =
      desert -
      0.05 +
      simplex.noise2D(origX * 0.0004 + 83, origZ * 0.0004 - 51) * 0.3 +
      simplex.noise2D(origX * 0.0015 - 19, origZ * 0.0015 + 37) * 0.1;
    return smoothRamp(biome, -0.08, 0.06) * smoothRamp(dryness, 0.45, 0.85);
  }
  // The same for a world point, for colouring the pans (terrain-gen.js)
  function saltPanAt(x, z, simplex) {
    pickContinent();
    const wx = x + domainWarpX(x, z, simplex);
    const wz = z + domainWarpZ(x, z, simplex);
    return saltPanDry(x, z, getBiome(wx, wz, simplex), simplex);
  }
  // And the frozen lakes of the far north
  const LAKE_ICE_RISE = 0.6;
  const DUNE_WIND = 0.35;
  const DUNE_SPACING = 400;
  // How much of a dune field the last duneAt call was in, 0 to 1
  let _duneField = 0;
  function duneAt(x, z, simplex) {
    const field = smoothRamp(
      simplex.noise2D(x * 0.00025 + 610, z * 0.00025 - 240),
      -0.35,
      0.05
    );
    _duneField = field;
    if (field <= 0) return 0;
    const cos = Math.cos(DUNE_WIND);
    const sin = Math.sin(DUNE_WIND);
    const u = x * cos + z * sin;
    const v = -x * sin + z * cos;
    // Crests wander, split and rejoin along their length
    const phase =
      u / DUNE_SPACING + simplex.noise2D(v * 0.0007 + 7.7, u * 0.0002) * 0.6;
    const p = phase - Math.floor(phase);
    const s = p < 0.7 ? p / 0.7 : (1 - p) / 0.3;
    const amp = 30 + 14 * simplex.noise2D(x * 0.001 - 33, z * 0.001 + 91);
    return s * s * (3 - 2 * s) * amp * field;
  }
  // Mesas and buttes standing alone out on the flats: one in most 2.5 km
  // cells, with a flat top at a fixed height, sheer walls with a wobbly
  // outline and a talus skirt, some with a smaller butte on top. Not near
  // the airfields or the canyon. mesaAt fills _mesa (wall and skirt 0 to 1,
  // top and skirt height in units) and returns whether there's one here.
  const MESA_CELL = 2500;
  const _mesa = {wall: 0, skirt: 0, top: 0, skirtHeight: 0};
  function mesaHash(a, b, c) {
    let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ c;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function mesaAt(x, z, simplex) {
    const ci = Math.floor(x / MESA_CELL);
    const cj = Math.floor(z / MESA_CELL);
    if (mesaHash(ci, cj, 1) > 0.65) return false;
    const cx = (ci + 0.3 + 0.4 * mesaHash(ci, cj, 2)) * MESA_CELL;
    const cz = (cj + 0.3 + 0.4 * mesaHash(ci, cj, 3)) * MESA_CELL;
    const dx = x - cx;
    const dz = z - cz;
    const radius = 160 + 340 * mesaHash(ci, cj, 4);
    if (dx * dx + dz * dz > radius * radius * 2.6) return false;
    if (isOnAirport(cx, cz, 2500)) return false;
    if (
      cx > _canyonBox[0] &&
      cx < _canyonBox[1] &&
      cz > _canyonBox[2] &&
      cz < _canyonBox[3]
    ) {
      return false;
    }
    const ang = Math.atan2(dz, dx);
    const r =
      radius *
      (1 +
        0.16 *
          simplex.noise2D(
            Math.cos(ang) * 0.8 + ci * 7.1,
            Math.sin(ang) * 0.8 + cj * 5.3
          ));
    const d = Math.sqrt(dx * dx + dz * dz) / r;
    const height = 80 + 140 * mesaHash(ci, cj, 5);
    const cap = mesaHash(ci, cj, 6) < 0.4 ? 1 - smoothRamp(d, 0.4, 0.5) : 0;
    _mesa.wall = 1 - smoothRamp(d, 0.88, 1);
    _mesa.skirt = 1 - smoothRamp(d, 0.9, 1.5);
    _mesa.top = 110 + height + cap * height * 0.4;
    _mesa.skirtHeight = height * 0.18;
    return true;
  }

  // Tors in the far north: steep, lumpy rock knobs 45 to 115 units high and
  // 70 to 190 across, one in most 900-unit cells of the districts that
  // have them. Height above the ground.
  const TOR_CELL = 900;
  function torAt(x, z, simplex) {
    const district = smoothRamp(
      simplex.noise2D(x * 0.0004 - 55, z * 0.0004 + 12),
      -0.1,
      0.3
    );
    if (district <= 0) return 0;
    const ci = Math.floor(x / TOR_CELL);
    const cj = Math.floor(z / TOR_CELL);
    if (mesaHash(ci, cj, 11) > 0.7) return 0;
    const cx = (ci + 0.25 + 0.5 * mesaHash(ci, cj, 12)) * TOR_CELL;
    const cz = (cj + 0.25 + 0.5 * mesaHash(ci, cj, 13)) * TOR_CELL;
    const dx = x - cx;
    const dz = z - cz;
    const size = mesaHash(ci, cj, 14);
    const radius = 70 + 120 * size;
    if (dx * dx + dz * dz > radius * radius * 1.7) return 0;
    const ang = Math.atan2(dz, dx);
    const r =
      radius *
      (1 +
        0.25 *
          simplex.noise2D(
            Math.cos(ang) * 1.2 + ci * 3.7,
            Math.sin(ang) * 1.2 + cj * 2.9
          ));
    const d = Math.sqrt(dx * dx + dz * dz) / r;
    const body = 1 - smoothRamp(d, 0.5, 1);
    const lumps = 0.8 + 0.2 * simplex.noise2D(x * 0.02 + ci, z * 0.02 + cj);
    return (45 + 70 * size) * body * lumps * district;
  }

  // Sea stacks off the rocky stretches of the shores: sheer rock columns
  // 70 to 200 units high and 110 to 260 across, with flat grassy
  // tops, one in most 650-unit cells of the districts that have them.
  // Height above the water (0 where there's none).
  const STACK_CELL = 650;
  // The cell of the last stack seaStackAt found, and whether each cell's
  // stack has land near it (stackNearLand)
  const _stack = {key: 0, x: 0, z: 0};
  const _stackNearLand = {
    simplex: null,
    epoch: -1,
    continent: null,
    worldSeed: null,
    map: new Map(),
  };
  function seaStackAt(x, z, simplex) {
    const district = smoothRamp(
      simplex.noise2D(x * 0.0003 + 141, z * 0.0003 - 87),
      -0.15,
      0.25
    );
    if (district <= 0) return 0;
    const ci = Math.floor(x / STACK_CELL);
    const cj = Math.floor(z / STACK_CELL);
    if (mesaHash(ci, cj, 21) > 0.55 * district) return 0;
    const cx = (ci + 0.2 + 0.6 * mesaHash(ci, cj, 22)) * STACK_CELL;
    const cz = (cj + 0.2 + 0.6 * mesaHash(ci, cj, 23)) * STACK_CELL;
    const dx = x - cx;
    const dz = z - cz;
    const size = mesaHash(ci, cj, 24);
    const radius = 55 + 75 * size;
    if (dx * dx + dz * dz > radius * radius * 1.7) return 0;
    if (isOnAirport(cx, cz, 1200)) return 0;
    _stack.key = ci * 100003 + cj;
    _stack.x = cx;
    _stack.z = cz;
    const ang = Math.atan2(dz, dx);
    const r =
      radius *
      (1 +
        0.3 *
          simplex.noise2D(
            Math.cos(ang) * 1.5 + ci * 3.1,
            Math.sin(ang) * 1.5 + cj * 4.3
          ));
    const d = Math.sqrt(dx * dx + dz * dz) / r;
    const body = 1 - smoothRamp(d, 0.8, 1);
    if (body <= 0) return 0;
    const tall = 70 + 130 * mesaHash(ci, cj, 25) * (0.5 + 0.5 * size);
    const lumps = 0.9 + 0.1 * simplex.noise2D(x * 0.03 + ci, z * 0.03 + cj);
    return tall * lumps * body;
  }

  // Whether a stack's cell has land within about 400 units of its centre
  // (two to four of eight points round it above the water), so stacks
  // stand off the shore rather than out at sea, and not in a river or a
  // narrow lake. Remembered per cell.
  function stackNearLand(stack, simplex, constants, lerp, options) {
    // A new world (seed) or continent outline starts the memory afresh
    const epoch = noiseEpoch(simplex);
    if (
      _stackNearLand.simplex !== simplex ||
      _stackNearLand.epoch !== epoch ||
      _stackNearLand.continent !== exports.CONTINENT ||
      _stackNearLand.worldSeed !== exports.WORLD_SEED ||
      _stackNearLand.map.size > 8192
    ) {
      _stackNearLand.simplex = simplex;
      _stackNearLand.epoch = epoch;
      _stackNearLand.continent = exports.CONTINENT;
      _stackNearLand.worldSeed = exports.WORLD_SEED;
      _stackNearLand.map.clear();
    }
    let near = _stackNearLand.map.get(stack.key);
    if (near === undefined) {
      const wl = constants.WATER_LEVEL;
      const probe = {...options, noStacks: true};
      let land = 0;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const h = getElevation(
          stack.x + Math.cos(a) * 400,
          stack.z + Math.sin(a) * 400,
          simplex,
          constants,
          lerp,
          probe
        );
        if (h > wl + 2) land++;
      }
      near =
        land >= 2 &&
        land <= 4 &&
        !getRiverFlow(stack.x, stack.z, simplex) &&
        swampFactorAt(stack.x, stack.z, simplex) < 0.05;
      _stackNearLand.map.set(stack.key, near);
    }
    return near;
  }

  // The western alien land's spires, chasms and terraces stay this far off
  // the highways (roadClear)
  const WEST_ROAD_NEAR = 120;
  const WEST_ROAD_FAR = 1000;

  // 0 on and beside the highway (out to `near`), rising to 1 by `far`
  // units out, so dunes, mesas and tors don't bury it
  function roadClear(x, z, near = 150, far = 400) {
    let clear = 1;
    const i = Math.round((x - ROAD_BASE_X) / ROAD_SPACING);
    if (i >= 0 && i <= ROAD_LAST) {
      clear = smoothRamp(Math.abs(x - getRoadCenterX(z, i)), near, far);
    }
    if (x > ROAD_EW_WEST && x < ROAD_EW_EAST) {
      clear = Math.min(
        clear,
        smoothRamp(Math.abs(z - getRoadCenterZ(x)), near, far)
      );
    }
    const east = eastRoadOffset(x, z, far);
    if (east < far) clear = Math.min(clear, smoothRamp(east, near, far));
    const coast = coastRoadsOffset(x, z, far);
    if (coast < far) clear = Math.min(clear, smoothRamp(coast, near, far));
    return clear;
  }

  // Height h at a point `across` from road n's line at `along` (see
  // roadPoint), cut down into a trench where the land rises above the road
  function carveRoadTrench(h, n, along, across, simplex, constants, lerp) {
    const WATER_LEVEL = constants.WATER_LEVEL || 40;
    const center = roadCenter(n, along);
    const distToRoad = Math.abs(across - center);

    const CANYON_FLOOR_WIDTH = 50; // Flat area at the bottom for the road to sit in

    // Conservative check to avoid computing center elevation for far away points
    const MAX_POSSIBLE_WALL_WIDTH = 3500;
    if (distToRoad >= CANYON_FLOOR_WIDTH + MAX_POSSIBLE_WALL_WIDTH) return h;

    // Find the intended natural height of the road center
    // We MUST ignore roads and rivers here to avoid recursion and hitting trenches
    roadPoint(n, along, center, _roadXZ);
    const centerNaturalH = highwayLand(
      _roadXZ.x,
      _roadXZ.z,
      simplex,
      constants,
      lerp
    );

    const roadY = highwayHeight(centerNaturalH, WATER_LEVEL);

    // Dynamically scale wall width based on depth of the cut to maintain a smooth slope
    const canyonDepth = Math.max(0, centerNaturalH - roadY);
    const CANYON_WALL_WIDTH = 250 + canyonDepth * 1.5;

    // If the terrain is higher than the road, carve a canyon
    if (distToRoad >= CANYON_FLOOR_WIDTH + CANYON_WALL_WIDTH || h <= roadY) {
      return h;
    }
    let carveFactor;
    if (distToRoad <= CANYON_FLOOR_WIDTH) {
      carveFactor = 1.0;
    } else {
      // Smoothly slope the canyon walls up to the natural terrain
      const t = (distToRoad - CANYON_FLOOR_WIDTH) / CANYON_WALL_WIDTH;
      carveFactor = 1.0 - t * t * (3 - 2 * t);
    }
    // roadY - 2.5 avoids clipping and z-fighting with the road deck
    return carveFactor > 0 ? lerp(h, roadY - 2.5, carveFactor) : h;
  }

  // --- THE PYRAMIDS ---
  // Three giant pyramids out in the southern desert, a landmark seen from
  // far off, laid out like Giza's: the great one, a middle one and a small
  // one in a line to the south-west, on a plaza of flat sand. Where depends
  // on the world: the first spot in PYRAMID_SITES (nearest the desert's
  // heart first) that's dry, low desert clear of the highways, the airfields
  // and the canyon. The terrain grid can't draw their edges straight, so
  // pyramids.js draws them, and the ground here (for landing and crashing
  // into) sits PYRAMID_SINK inside, out of sight.
  const PYRAMID_SLOPE = 1.27; // Giza's 52 degree faces
  const PYRAMID_SINK = 3;
  const PYRAMIDS = [
    {dx: 1275, dz: -1275, half: 600}, // 620 m base, 390 m high
    {dx: 0, dz: 0, half: 450},
    {dx: -1125, dz: 1275, half: 262.5},
  ];
  // The plaza: flat sand out to this far around the pyramids, easing back
  // into the land by PYRAMID_PLAZA_EDGE
  const PYRAMID_PLAZA = 400;
  const PYRAMID_PLAZA_EDGE = 1100;
  const PYRAMID_HEART = [-10000, 21000];
  // How far (dx, dz) from the middle pyramid is outside the nearest one's
  // base (0 on a pyramid)
  function pyramidFootDistance(dx, dz) {
    let best = Infinity;
    for (const p of PYRAMIDS) {
      const r = Math.max(Math.abs(dx - p.dx), Math.abs(dz - p.dz)) - p.half;
      if (r < best) best = r;
    }
    return Math.max(0, best);
  }
  // Where the plaza is looked at to choose a site: every 500 units over it
  const PYRAMID_PROBES = [];
  for (let dx = -2400; dx <= 2400; dx += 500) {
    for (let dz = -2400; dz <= 2400; dz += 500) {
      if (pyramidFootDistance(dx, dz) < PYRAMID_PLAZA_EDGE) {
        PYRAMID_PROBES.push([dx, dz]);
      }
    }
  }
  // Of those, how many can be water (or hills)
  const PYRAMID_MAX_WET = Math.round(PYRAMID_PROBES.length * 0.2);
  const PYRAMID_SITES = [];
  for (let x = -24000; x <= -3000; x += 750) {
    for (let z = 16500; z <= 27000; z += 750) PYRAMID_SITES.push([x, z]);
  }
  PYRAMID_SITES.sort(
    (a, b) =>
      Math.hypot(a[0] - PYRAMID_HEART[0], a[1] - PYRAMID_HEART[1]) -
      Math.hypot(b[0] - PYRAMID_HEART[0], b[1] - PYRAMID_HEART[1])
  );
  const _pyramidSites = new WeakMap();
  let _findingPyramids = false;
  // The pyramids' plaza for this world: {x, z, base} (x, z: the middle
  // pyramid; base: the plaza's height), worked out once per world
  function pyramidSite(simplex, constants, lerp) {
    const epoch = noiseEpoch(simplex);
    const continentVal = exports.CONTINENT;
    const worldSeed = exports.WORLD_SEED;
    const cached = _pyramidSites.get(simplex);
    if (
      cached &&
      cached.epoch === epoch &&
      cached.continent === continentVal &&
      cached.worldSeed === worldSeed
    ) {
      return cached.site;
    }
    const water = constants.WATER_LEVEL || 40;
    _findingPyramids = true;
    // Chosen without the coast roads, which keep clear of them instead
    // (coastRawZ)
    coastRoadsOff++;
    // The first good site, or failing that the driest (on its own island,
    // in a world with little desert)
    let site = null;
    let bestWet = Infinity;
    try {
      for (const [cx, cz] of PYRAMID_SITES) {
        if (isOnAirport(cx, cz, 6000)) continue;
        if (
          cx > _canyonBox[0] - 4000 &&
          cx < _canyonBox[1] + 4000 &&
          cz > _canyonBox[2] - 4000 &&
          cz < _canyonBox[3] + 4000
        ) {
          continue;
        }
        if (desertLowlandAt(cx, cz, simplex) < 0.9) continue;
        let sum = 0;
        let count = 0;
        let wet = 0;
        for (const [dx, dz] of PYRAMID_PROBES) {
          const x = cx + dx;
          const z = cz + dz;
          if (roadClear(x, z) < 1) {
            wet = Infinity;
            break;
          }
          const h = getElevation(x, z, simplex, constants, lerp);
          // The odd pond is filled in by the plaza, and the odd hill cut down
          if (h < water + 4 || h > 200) {
            if (++wet >= bestWet) break;
          } else {
            sum += h;
            count++;
          }
        }
        if (wet < bestWet) {
          bestWet = wet;
          site = {
            x: cx,
            z: cz,
            base: Math.max(water + 6, count ? sum / count : 0),
          };
          if (wet <= PYRAMID_MAX_WET) break;
        }
      }
    } finally {
      _findingPyramids = false;
      coastRoadsOff--;
    }
    _pyramidSites.set(simplex, {
      epoch,
      continent: continentVal,
      worldSeed,
      site,
    });
    return site;
  }
  // The pyramids at (x, z), for getElevation and the terrain's colours:
  // fills _pyramid (plaza 0 to 1, base height, the height of the stone
  // above the plaza, 0 off the pyramids) and returns whether it's near them
  const _pyramid = {plaza: 0, plazaWet: 0, base: 0, stone: 0};
  // How far the plaza reaches over water, from the bases (it always
  // fills right round them, so the stone stands on dry sand)
  const PYRAMID_PLAZA_WET = 120;
  const PYRAMID_PLAZA_WET_EDGE = 520;
  // How far (dx, dz) is from the pyramids' bases for the plaza: round
  // rather than square (the squares' corners made a stepped, square edge
  // to the plaza, and a square shore where it reached the sea), merged
  // into one blob round all three, with a wobble so its edge wanders
  const PYRAMID_PLAZA_BLEND = 400;
  function pyramidPlazaDistance(dx, dz, x, z, simplex) {
    let sum = 0;
    for (const p of PYRAMIDS) {
      const ox = Math.max(0, Math.abs(dx - p.dx) - p.half);
      const oz = Math.max(0, Math.abs(dz - p.dz) - p.half);
      sum += Math.exp(-Math.hypot(ox, oz) / PYRAMID_PLAZA_BLEND);
    }
    // A soft minimum: a little under the nearest base's distance between
    // the pyramids, filling the notches between their squares
    const d = Math.max(0, -PYRAMID_PLAZA_BLEND * Math.log(sum));
    const wobble =
      simplex.noise2D(x * 0.0007 + 31.7, z * 0.0007 - 12.3) * 300 +
      simplex.noise2D(x * 0.0023 - 4.1, z * 0.0023 + 8.9) * 90 +
      simplex.noise2D(x * 0.007 + 2.3, z * 0.007 - 6.7) * 35;
    // None at the bases, full by 250 out (at most 425 either way)
    return Math.max(0, d + wobble * smoothRamp(d, 0, 250));
  }
  function pyramidAt(x, z, simplex, constants, lerp) {
    _pyramid.plaza = 0;
    _pyramid.plazaWet = 0;
    _pyramid.stone = 0;
    if (_findingPyramids || x > -1000 || z < 12000) return false;
    const site = pyramidSite(simplex, constants || {}, lerp);
    if (!site) return false;
    const dx = x - site.x;
    const dz = z - site.z;
    if (Math.abs(dx) > 3600 || Math.abs(dz) > 3600) return false;
    const foot = pyramidPlazaDistance(dx, dz, x, z, simplex);
    if (foot >= PYRAMID_PLAZA_EDGE) return false;
    _pyramid.plaza = 1 - smoothRamp(foot, PYRAMID_PLAZA, PYRAMID_PLAZA_EDGE);
    // Sea and lakes are only filled in close round the stone, so the plaza
    // meets the water in a ragged shore rather than a square one
    _pyramid.plazaWet =
      1 - smoothRamp(foot, PYRAMID_PLAZA_WET, PYRAMID_PLAZA_WET_EDGE);
    _pyramid.base = site.base;
    for (const p of PYRAMIDS) {
      const r = Math.max(Math.abs(dx - p.dx), Math.abs(dz - p.dz));
      if (r < p.half) {
        _pyramid.stone = Math.max(
          _pyramid.stone,
          (p.half - r) * PYRAMID_SLOPE - PYRAMID_SINK
        );
      }
    }
    return true;
  }

  // --- THE DRAGON SKELETON ---
  // The bleached bones of a giant dragon curled in a wind-scoured hollow in
  // the northern tundra between Spruce Field and Frost Field. Where
  // depends on the world: the first spot in DRAGON_SITES (nearest
  // DRAGON_HEART first) that sits on dry, level tundra clear of the
  // highways and airfields.
  const DRAGON_BED = 180;
  const DRAGON_BED_EDGE = 420;
  const DRAGON_HEART = [-13500, -18000];
  const DRAGON_PROBES = [
    [-300, -300],
    [0, -300],
    [300, -300],
    [-300, 0],
    [0, 0],
    [300, 0],
    [-300, 300],
    [0, 300],
    [300, 300],
  ];
  const DRAGON_SITES = [];
  for (let x = -21000; x <= -6000; x += 750) {
    for (let z = -22500; z <= -14250; z += 750) DRAGON_SITES.push([x, z]);
  }
  DRAGON_SITES.sort(
    (a, b) =>
      Math.hypot(a[0] - DRAGON_HEART[0], a[1] - DRAGON_HEART[1]) -
      Math.hypot(b[0] - DRAGON_HEART[0], b[1] - DRAGON_HEART[1])
  );
  const _dragonSites = new WeakMap();
  let _findingDragon = false;
  // The dragon skeleton's hollow for this world: {x, z, base, yaw}, worked
  // out once per world
  function dragonSite(simplex, constants, lerp) {
    const epoch = noiseEpoch(simplex);
    const continentVal = exports.CONTINENT;
    const worldSeed = exports.WORLD_SEED;
    const cached = _dragonSites.get(simplex);
    if (
      cached &&
      cached.epoch === epoch &&
      cached.continent === continentVal &&
      cached.worldSeed === worldSeed
    ) {
      return cached.site;
    }
    const water = constants.WATER_LEVEL || 40;
    _findingDragon = true;
    coastRoadsOff++;
    let site = null;
    let bestScore = Infinity;
    try {
      for (const [cx, cz] of DRAGON_SITES) {
        if (isOnAirport(cx, cz, 4500)) continue;
        let sum = 0;
        let count = 0;
        let wet = 0;
        let minH = Infinity;
        let maxH = -Infinity;
        for (const [dx, dz] of DRAGON_PROBES) {
          const x = cx + dx;
          const z = cz + dz;
          if (roadClear(x, z) < 1) {
            wet = Infinity;
            break;
          }
          const h = getElevation(x, z, simplex, constants, lerp, {
            ignoreRoads: true,
            ignoreAirports: true,
          });
          if (h < water + 6 || h > 220) {
            wet++;
          } else {
            sum += h;
            count++;
            if (h < minH) minH = h;
            if (h > maxH) maxH = h;
          }
        }
        if (!Number.isFinite(wet)) continue;
        const spread = count > 1 ? maxH - minH : 200;
        const score = wet * 1000 + Math.max(0, spread - 40);
        if (score < bestScore) {
          bestScore = score;
          site = {
            x: cx,
            z: cz,
            base: Math.max(water + 8, count ? sum / count : water + 12),
            yaw: 0.55,
          };
          if (wet === 0 && spread <= 60) break;
        }
      }
    } finally {
      _findingDragon = false;
      coastRoadsOff--;
    }
    _dragonSites.set(simplex, {
      epoch,
      continent: continentVal,
      worldSeed,
      site,
    });
    return site;
  }
  const _dragon = {bed: 0, base: 0};
  function dragonAt(x, z, simplex, constants, lerp) {
    _dragon.bed = 0;
    if (_findingDragon || x > -4000 || z > -12000) return false;
    const site = dragonSite(simplex, constants || {}, lerp);
    if (!site) return false;
    const dx = x - site.x;
    const dz = z - site.z;
    if (Math.abs(dx) > DRAGON_BED_EDGE || Math.abs(dz) > DRAGON_BED_EDGE) {
      return false;
    }
    const r = Math.hypot(dx, dz);
    if (r >= DRAGON_BED_EDGE) return false;
    _dragon.bed = 1 - smoothRamp(r, DRAGON_BED, DRAGON_BED_EDGE);
    _dragon.base = site.base;
    return true;
  }

  // --- THE CHRISTMAS VILLAGE ---
  // In the Christmas season (exports.XMAS, seasonOf), a little village stands
  // in the snow beside Spruce Field (specs/christmas-village.md; layout in
  // xmas-village-logic.js, drawn by terrain-gen.js). Its ground is eased flat
  // out to XMAS_BED, blending back into the land by XMAS_BED_EDGE. The spot
  // is the first in XMAS_SITES (nearest the runway first, on the side away
  // from the tower and its road) that's dry, clear of the highways and level
  // enough; the village's entrance faces the airport.
  const XMAS_AIRPORT = 'Spruce Field';
  const XMAS_BED = 170;
  const XMAS_BED_EDGE = 300;
  const XMAS_PROBES = [[0, 0]];
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    XMAS_PROBES.push([Math.cos(a) * XMAS_BED, Math.sin(a) * XMAS_BED]);
  }
  // Candidate spots in the airport's frame (u along the runway, v across it,
  // the tower at +v), nearest the airfield first and the side away from the
  // tower before the rest: far enough off the airfield (its falloff plus
  // the bed's) that the two don't fight over the ground, and not on the
  // tower's side toward its access road (-u)
  const XMAS_OFF_FIELD = 680;
  // A spot whose ground rises and falls no more than this (units) across the
  // bed is taken at once
  const XMAS_LEVEL = 25;
  const XMAS_SITES = [];
  for (let v = -1500; v <= 1500; v += 150) {
    if (Math.abs(v) < 550) continue;
    for (let u = -1650; u <= 1650; u += 150) {
      const du = Math.max(0, Math.abs(u) - AIRFIELD_HALF_LENGTH);
      const dv = Math.max(0, Math.abs(v) - AIRFIELD_HALF_WIDTH);
      const off = Math.hypot(du, dv);
      if (off < XMAS_OFF_FIELD || (v > 0 && u < 0)) continue;
      XMAS_SITES.push([u, v, off + (v > 0 ? 400 : 0)]);
    }
  }
  XMAS_SITES.sort((a, b) => a[2] - b[2]);
  const _xmasSites = new WeakMap();
  let _findingXmas = false;
  // The village's spot for this world: {x, z, base, yaw} (yaw as three.js
  // turns things, so its -z faces the airport), or null if there's nowhere
  // fit for it. Whether it's the season doesn't matter here.
  function xmasVillageSite(simplex, constants, lerp) {
    const epoch = noiseEpoch(simplex);
    const continentVal = exports.CONTINENT;
    const worldSeed = exports.WORLD_SEED;
    const cached = _xmasSites.get(simplex);
    if (
      cached &&
      cached.epoch === epoch &&
      cached.continent === continentVal &&
      cached.worldSeed === worldSeed
    ) {
      return cached.site;
    }
    const water = constants.WATER_LEVEL || 40;
    const a = AIRPORTS.find((p) => p.name === XMAS_AIRPORT);
    const c = Math.cos(a.angle);
    const sn = Math.sin(a.angle);
    _findingXmas = true;
    coastRoadsOff++;
    let site = null;
    let bestSpread = Infinity;
    try {
      for (const [u, v] of XMAS_SITES) {
        const cx = a.x + u * c - v * sn;
        const cz = a.z + u * sn + v * c;
        // Off the highways first (cheap), then dry and level
        if (XMAS_PROBES.some(([dx, dz]) => roadClear(cx + dx, cz + dz) < 1))
          continue;
        let sum = 0;
        let minH = Infinity;
        let maxH = -Infinity;
        let ok = true;
        for (const [dx, dz] of XMAS_PROBES) {
          const x = cx + dx;
          const z = cz + dz;
          const h = getElevation(x, z, simplex, constants, lerp, {
            ignoreRoads: true,
            ignoreAirports: true,
          });
          if (h < water + 4) {
            ok = false;
            break;
          }
          sum += h;
          minH = Math.min(minH, h);
          maxH = Math.max(maxH, h);
          if (maxH - minH > bestSpread) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        const spread = maxH - minH;
        if (spread < bestSpread) {
          bestSpread = spread;
          site = {
            x: cx,
            z: cz,
            base: sum / XMAS_PROBES.length,
            yaw: Math.atan2(-(a.x - cx), -(a.z - cz)),
          };
          if (spread <= XMAS_LEVEL) break;
        }
      }
    } finally {
      _findingXmas = false;
      coastRoadsOff--;
    }
    _xmasSites.set(simplex, {
      epoch,
      continent: continentVal,
      worldSeed,
      site,
    });
    return site;
  }
  const XMAS_NEAR = (() => {
    const a = AIRPORTS.find((p) => p.name === XMAS_AIRPORT);
    return {x: a.x, z: a.z, reach: 1600 + XMAS_BED_EDGE};
  })();
  const _xmas = {bed: 0, base: 0, r: Infinity};
  // Whether (x, z) is on the village's ground this season, filling in _xmas
  // (bed: how flat, 0 to 1; base: its height; r: how far from its middle)
  function xmasAt(x, z, simplex, constants, lerp) {
    _xmas.bed = 0;
    _xmas.r = Infinity;
    if (!exports.XMAS || _findingXmas) return false;
    if (
      Math.abs(x - XMAS_NEAR.x) > XMAS_NEAR.reach ||
      Math.abs(z - XMAS_NEAR.z) > XMAS_NEAR.reach
    ) {
      return false;
    }
    const site = xmasVillageSite(simplex, constants || {}, lerp);
    if (!site) return false;
    const dx = x - site.x;
    const dz = z - site.z;
    if (Math.abs(dx) > XMAS_BED_EDGE || Math.abs(dz) > XMAS_BED_EDGE) {
      return false;
    }
    const r = Math.hypot(dx, dz);
    if (r >= XMAS_BED_EDGE) return false;
    _xmas.bed = 1 - smoothRamp(r, XMAS_BED, XMAS_BED_EDGE);
    _xmas.base = site.base;
    _xmas.r = r;
    return true;
  }

  // --- THE ALIEN PORTALS ---
  // A pair of megalithic rune gates linked by a wormhole across the world:
  // the east portal standing on a flat basalt column top in Xen (near Basalt
  // Field) and the west portal on a stepped plateau in Westworld. Flying or
  // driving through either opening warps straight out of the other at the
  // same relative offset, attitude and airspeed (checkPortalCrossing).
  const PORTAL_SCALE = 60;
  const PORTAL_BED = 130;
  const PORTAL_BED_EDGE = 250;
  const PORTAL_OPEN_U_MIN = -30;
  const PORTAL_OPEN_U_MAX = 36;
  const PORTAL_OPEN_HEIGHT = 160;
  const PORTAL_EXIT_PUSH = 16;
  const PORTAL_PROBES = [[0, 0]];
  for (const rad of [85, 175]) {
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      PORTAL_PROBES.push([Math.cos(a) * rad, Math.sin(a) * rad]);
    }
  }
  const _portalSites = new WeakMap();
  let _findingPortals = false;

  function pickPortalYaw(cx, cz, base, simplex, constants, lerp) {
    let bestYaw = 0;
    let bestObstruction = Infinity;
    for (let k = 0; k < 8; k++) {
      const yaw = (k * Math.PI) / 8;
      const nx = Math.sin(yaw);
      const nz = Math.cos(yaw);
      let maxH = -Infinity;
      for (const d of [-900, -680, -460, -250, 250, 460, 680, 900]) {
        const h = getElevation(
          cx + nx * d,
          cz + nz * d,
          simplex,
          constants,
          lerp,
          {ignoreRoads: true, ignoreAirports: true}
        );
        if (h > maxH) maxH = h;
      }
      const obs = Math.max(0, maxH - (base + 10));
      if (obs < bestObstruction) {
        bestObstruction = obs;
        bestYaw = yaw;
      }
    }
    return {yaw: bestYaw, obstruction: bestObstruction};
  }

  function portalSites(simplex, constants = {}, lerp) {
    const epoch = noiseEpoch(simplex);
    const continentVal = exports.CONTINENT;
    const worldSeed = exports.WORLD_SEED;
    const cached = _portalSites.get(simplex);
    if (
      cached &&
      cached.epoch === epoch &&
      cached.continent === continentVal &&
      cached.worldSeed === worldSeed
    ) {
      return cached.sites;
    }
    const water = constants.WATER_LEVEL || 40;
    const salt = getBasaltSalt(simplex);
    _findingPortals = true;
    coastRoadsOff++;
    let east = null;
    let west = null;
    try {
      // 1. East portal: on a tall, spire-free basalt column in Xen
      let bestEastScore = Infinity;
      for (let row = -14; row <= 10; row++) {
        for (let col = 55; col <= 68; col++) {
          const c = basaltColumn(col, row, salt, simplex);
          if (!(c.top > 220) || c.spire > 0) continue;
          // Unwarp (c.cx, c.cz) so (wx, wz) lands on the column's middle
          let wx = c.cx;
          let wz = c.cz;
          for (let i = 0; i < 3; i++) {
            wx = c.cx - domainWarpX(wx, wz, simplex);
            wz = c.cz - domainWarpZ(wx, wz, simplex);
          }
          wx = Math.round(wx);
          wz = Math.round(wz);
          if (Math.hypot(wx - 57000, wz - -5000) < 2200) continue;
          if (
            worldGiants().some(
              (g) => Math.hypot(wx - g.X, wz - g.Z) < g.REACH + 800
            )
          ) {
            continue;
          }
          if (alienAt(wx, wz, simplex) < 0.7) continue;
          let minH = Infinity;
          let maxH = -Infinity;
          let sum = 0;
          for (const [dx, dz] of PORTAL_PROBES) {
            const h = getElevation(wx + dx, wz + dz, simplex, constants, lerp, {
              ignoreRoads: true,
              ignoreAirports: true,
            });
            sum += h;
            if (h < minH) minH = h;
            if (h > maxH) maxH = h;
            if (minH < water + 140 || maxH > 650 || maxH - minH > 28) break;
          }
          if (minH < water + 140 || maxH > 650) continue;
          const spread = maxH - minH;
          if (spread > 28) continue;
          const base = sum / PORTAL_PROBES.length;
          const {yaw, obstruction} = pickPortalYaw(
            wx,
            wz,
            base,
            simplex,
            constants,
            lerp
          );
          const distHeart = Math.hypot(wx - 58500, wz - -3500);
          const score = obstruction * 12 + spread * 2 + distHeart * 0.002;
          if (score < bestEastScore) {
            bestEastScore = score;
            east = {
              name: 'East portal',
              x: wx,
              z: wz,
              base,
              yaw,
              colorway: 'black-basalt',
            };
          }
        }
      }

      // 2. West portal: on a stepped plateau in Westworld
      let bestWestScore = Infinity;
      for (let z = -12000; z <= 12000; z += 1000) {
        for (let x = -54000; x >= -74000; x -= 1000) {
          if (alienAt(x, z, simplex) < 0.7) continue;
          if (roadClear(x, z) < 1) continue;
          if (
            worldGiants().some(
              (g) => Math.hypot(x - g.X, z - g.Z) < g.REACH + 800
            )
          ) {
            continue;
          }
          let minH = Infinity;
          let maxH = -Infinity;
          let sum = 0;
          for (const [dx, dz] of PORTAL_PROBES) {
            const h = getElevation(x + dx, z + dz, simplex, constants, lerp, {
              ignoreRoads: true,
              ignoreAirports: true,
            });
            sum += h;
            if (h < minH) minH = h;
            if (h > maxH) maxH = h;
            if (minH < water + 40 || maxH > 580 || maxH - minH > 26) break;
          }
          if (minH < water + 40 || maxH > 580) continue;
          const spread = maxH - minH;
          if (spread > 26) continue;
          const base = sum / PORTAL_PROBES.length;
          const {yaw, obstruction} = pickPortalYaw(
            x,
            z,
            base,
            simplex,
            constants,
            lerp
          );
          const distHeart = Math.hypot(x - -60000, z);
          const score = obstruction * 12 + spread * 2 + distHeart * 0.002;
          if (score < bestWestScore) {
            bestWestScore = score;
            west = {
              name: 'West portal',
              x,
              z,
              base,
              yaw,
              colorway: 'grave-slate',
            };
          }
        }
      }
    } finally {
      _findingPortals = false;
      coastRoadsOff--;
    }
    const sites = {east, west};
    _portalSites.set(simplex, {
      epoch,
      continent: continentVal,
      worldSeed,
      sites,
    });
    return sites;
  }

  const _portal = {bed: 0, base: 0, r: Infinity};
  function portalAt(x, z, simplex, constants, lerp) {
    _portal.bed = 0;
    _portal.r = Infinity;
    if (_findingPortals || Math.abs(x) < 50000 || Math.abs(z) > 20000) {
      return false;
    }
    const sites = portalSites(simplex, constants || {}, lerp);
    const site = x > 0 ? sites.east : sites.west;
    if (!site) return false;
    const dx = x - site.x;
    const dz = z - site.z;
    if (Math.abs(dx) > PORTAL_BED_EDGE || Math.abs(dz) > PORTAL_BED_EDGE) {
      return false;
    }
    const r = Math.hypot(dx, dz);
    if (r >= PORTAL_BED_EDGE) return false;
    _portal.bed = 1 - smoothRamp(r, PORTAL_BED, PORTAL_BED_EDGE);
    _portal.base = site.base;
    _portal.r = r;
    return true;
  }

  // Whether the segment from prevPos to nextPos crosses through the clear
  // opening of either portal, returning the exit pose at its twin portal:
  // {from, to, x, y, z, turn} or null.
  function checkPortalCrossing(prevPos, nextPos, portals) {
    if (!prevPos || !nextPos || !portals?.east || !portals?.west) return null;
    const stepSq =
      (nextPos.x - prevPos.x) ** 2 +
      (nextPos.y - prevPos.y) ** 2 +
      (nextPos.z - prevPos.z) ** 2;
    if (stepSq < 1e-8 || stepSq > 300 * 300) return null;
    for (const [from, to] of [
      [portals.east, portals.west],
      [portals.west, portals.east],
    ]) {
      if (
        Math.abs(nextPos.x - from.x) > 160 ||
        Math.abs(nextPos.z - from.z) > 160
      ) {
        continue;
      }
      const c = Math.cos(from.yaw);
      const s = Math.sin(from.yaw);
      const dx0 = prevPos.x - from.x;
      const dz0 = prevPos.z - from.z;
      const u0 = dx0 * c - dz0 * s;
      const v0 = dx0 * s + dz0 * c;
      const h0 = prevPos.y - from.base;

      const dx1 = nextPos.x - from.x;
      const dz1 = nextPos.z - from.z;
      const u1 = dx1 * c - dz1 * s;
      const v1 = dx1 * s + dz1 * c;
      const h1 = nextPos.y - from.base;

      if ((v0 <= 0 && v1 <= 0) || (v0 >= 0 && v1 >= 0)) continue;
      const denom = Math.abs(v0) + Math.abs(v1);
      if (denom < 1e-5) continue;
      const t = Math.abs(v0) / denom;
      const uc = u0 + (u1 - u0) * t;
      const hc = h0 + (h1 - h0) * t;
      if (
        uc < PORTAL_OPEN_U_MIN ||
        uc > PORTAL_OPEN_U_MAX ||
        hc < -2 ||
        hc > PORTAL_OPEN_HEIGHT
      ) {
        continue;
      }
      const sign = v1 >= 0 ? 1 : -1;
      const vOut = v1 + sign * PORTAL_EXIT_PUSH;
      const tc = Math.cos(to.yaw);
      const ts = Math.sin(to.yaw);
      return {
        from,
        to,
        x: to.x + u1 * tc + vOut * ts,
        y: to.base + Math.max(0, h1),
        z: to.z - u1 * ts + vOut * tc,
        turn: to.yaw - from.yaw,
      };
    }
    return null;
  }

  // --- THE COAST RAILWAY (rail-logic.js) ---
  // This world's line, found once: the workers are given the main thread's
  // (giveRailLine), so they needn't look for it as well
  const RAIL_CONSTANTS = {WATER_LEVEL: 40, MOUNTAIN_LEVEL: 180};
  const RAIL_OPTIONS = {ignoreRoads: true};
  // (`world` is a new object for each world looked at, line or no line)
  const rail = {
    line: null,
    seed: null,
    continent: null,
    epoch: null,
    world: null,
  };
  let tracingRail = false;
  function railLine() {
    if (tracingRail || coastRoadsOff > 0 || !roadNoise || exports.customMap) {
      return null;
    }
    const epoch = noiseEpoch(roadNoise);
    if (
      rail.seed === exports.WORLD_SEED &&
      rail.continent === exports.CONTINENT &&
      (rail.epoch === epoch || rail.epoch === null)
    ) {
      return rail.line;
    }
    tracingRail = true;
    try {
      rail.line = traceRail(
        (x, z) =>
          getElevation(
            x,
            z,
            roadNoise,
            RAIL_CONSTANTS,
            undefined,
            RAIL_OPTIONS
          ),
        (z) => getRoadCenterX(z, 0),
        RAIL_CONSTANTS.WATER_LEVEL
      );
      rail.seed = exports.WORLD_SEED;
      rail.continent = exports.CONTINENT;
      rail.epoch = epoch;
      rail.world = {};
    } finally {
      tracingRail = false;
    }
    return rail.line;
  }
  // What the ferry's and the cable cars' ways are kept by: they come after the
  // railway, and there may be a world without one. Null while it's looked for
  function railWorld() {
    if (tracingRail || coastRoadsOff > 0 || !roadNoise || exports.customMap) {
      return null;
    }
    railLine();
    return rail.world;
  }
  exports.giveRailLine = function (given) {
    takeWorldFacts(given);
    rail.line = given.line;
    rail.seed = given.seed;
    rail.continent = given.continent;
    rail.epoch = null; // whatever this thread's noise is on
    rail.world = {};
    ferry.world = rail.world;
    ferry.course = given.ferry;
    cable.world = rail.world;
    cable.ways = given.cables;
    circuits.world = rail.world;
    circuits.tracks = given.tracks;
    links.world = rail.world;
    links.courses = given.golf;
    links.holes = given.golf.flatMap((course) => course.holes);
  };
  // What else is worked out once for each world and takes a while: the coast
  // roads, the airfields' heights, the landmarks' places, the slip roads.
  // Without these every worker found them all again before its first chunk,
  // which took as long as a third of the land
  function worldFacts() {
    const s = roadNoise;
    const c = RAIL_CONSTANTS;
    for (let i = 0; i < AIRPORTS.length; i++) airportFieldHeight(i, s, c);
    for (let i = 0; i < ACCESS_ROADS.length; i++) accessRoadEnds(i, s, c);
    portalSites(s, c);
    townPlazaSites(s, c);
    const roads = slipRoads(s, c);
    const sites = [];
    for (const cache of WORLD_SITES) sites.push(cache.get(s) ?? null);
    return {
      sites,
      eastLine: eastRoadLine(),
      coastLines: COAST_ROADS.map((n) => [n, coastRoadLine(n)]),
      routeLand,
      routeOn,
      highwayLand: _highwayLand,
      slipRoads: roads,
    };
  }
  function takeWorldFacts({seed, continent, facts}) {
    if (!facts || !roadNoise?.seed) return;
    exports.WORLD_SEED = seed;
    exports.CONTINENT = continent;
    if (roadNoise.currentSeed !== seed) roadNoise.seed(seed);
    const epoch = noiseEpoch(roadNoise);
    WORLD_SITES.forEach((cache, i) => {
      if (facts.sites[i]) cache.set(roadNoise, {...facts.sites[i], epoch});
    });
    eastLine = facts.eastLine;
    eastLineSeed = seed;
    eastLineContinent = continent;
    eastLineNoise = roadNoise;
    eastLineEpoch = epoch;
    coastLines.clear();
    for (const [n, line] of facts.coastLines) {
      coastLines.set(n, {seed, continent, noise: roadNoise, epoch, line});
    }
    const refill = (map, from) => {
      if (map === from) return;
      map.clear();
      for (const [k, v] of from) map.set(k, v);
    };
    refill(routeLand, facts.routeLand);
    refill(routeOn, facts.routeOn);
    routeSeed = seed;
    routeContinent = continent;
    routeSimplex = roadNoise;
    routeEpoch = epoch;
    refill(_highwayLand, facts.highwayLand);
    _highwayLandSimplex = roadNoise;
    _highwayLandEpoch = epoch;
    _highwayLandSeed = seed;
    _highwayLandContinent = continent;
    _slipRoads = facts.slipRoads;
    _slipRoadsSimplex = roadNoise;
    _slipRoadsEpoch = epoch;
    _slipRoadsSeed = seed;
    _slipRoadsContinent = continent;
  }
  let railGift = null;
  /** What to send a worker for giveRailLine: the same object until the world
   *  changes, or null on a map of its own. */
  exports.railToGive = function () {
    const world = railWorld();
    if (!world) return null;
    if (railGift?.world !== world) {
      railGift = {
        world,
        line: rail.line,
        seed: rail.seed,
        continent: rail.continent,
        ferry: ferryCourse(),
        cables: cableLines(),
        tracks: raceTracks(),
        golf: golfCourses(),
        facts: worldFacts(),
      };
    }
    return railGift;
  };
  exports.railLine = railLine;

  // --- THE FERRY (ferry-logic.js) ---
  // This world's course (or null), found once the railway is, and given to the
  // workers with it
  const ferry = {world: null, course: null};
  // (more than 0 while it or the cable cars' ways are looked for: raceTracks)
  let coursesOff = 0;
  function ferryCourse() {
    const world = railWorld();
    if (!world || ferry.world === world) return world && ferry.course;
    const {HOME_Z0, HOME_Z1} = FERRY;
    // The old rock arch in the sea there (landmarks.js)
    const archZ = mulberry32(exports.WORLD_SEED)() * 10000 - 5000;
    ferry.course = null;
    ferry.world = world;
    coursesOff++;
    ferry.course = traceFerry(
      (x, z) => getElevation(x, z, roadNoise, RAIL_CONSTANTS),
      (x, z) =>
        (archZ > HOME_Z0 - 900 &&
          archZ < HOME_Z1 + 900 &&
          Math.hypot(x - 3000, z - archZ) < 280) ||
        isOnAirport(x, z, 60) ||
        railDistance(x, z) < 100 ||
        roadDistance(x, z) < 130,
      RAIL_CONSTANTS.WATER_LEVEL,
      GOLF_ON ? HARBOR : null
    );
    coursesOff--;
    return ferry.course;
  }
  exports.ferryCourse = ferryCourse;
  // How far (x, z) is from where the ferry goes and its landings, up to 150
  function ferryDistance(x, z) {
    if (x < FERRY.X0 || x > FERRY.X1 || z < FERRY.Z0 || z > FERRY.Z1)
      return 150;
    const c = ferryCourse();
    if (!c || x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) return 150;
    return ferryNear(c, x, z, 150);
  }
  exports.ferryDistance = ferryDistance;

  // --- THE CABLE CARS (cable-logic.js) ---
  // This world's lines up its great mountains, found and given to the workers
  // the same way: [{...line, name (the mountain's), wild,
  // round (the run round it, round-logic.js, or null), branches
  // (branch-logic.js)}], the Great Peak's first
  const cable = {world: null, ways: []};
  function cableLines() {
    const world = railWorld();
    if (!world) return [];
    if (cable.world === world) return cable.ways;
    cable.ways = []; // (while they're being worked out)
    cable.world = world;
    const ways = [];
    coursesOff++;
    for (const peak of worldPeaks()) {
      const height = (x, z) => getElevation(x, z, roadNoise, RAIL_CONSTANTS);
      const way = traceCable(
        peak,
        height,
        (x, z, r) =>
          roadDistance(x, z) < Math.min(150, r + 20) ||
          isOnAirport(x, z, r + 400),
        RAIL_CONSTANTS.WATER_LEVEL
      );
      if (!way) continue;
      const avoid = (x, z) =>
        roadDistance(x, z) < 149 || isOnAirport(x, z, 400);
      const round = peak.ROUND ? traceRound(way, peak, height, avoid) : null;
      const line = {...way, name: peak.NAME, wild: !!peak.WILD, round};
      line.branches = round
        ? traceBranches(
            line,
            (x, z) => carveRound(line, height(x, z), x, z),
            avoid
          )
        : [];
      // (where the land's changed for any of them)
      for (const branch of line.branches) {
        round.x0 = Math.min(round.x0, branch.x0);
        round.x1 = Math.max(round.x1, branch.x1);
        round.z0 = Math.min(round.z0, branch.z0);
        round.z1 = Math.max(round.z1, branch.z1);
      }
      ways.push(line);
    }
    coursesOff--;
    cable.ways = ways;
    return ways;
  }
  exports.cableLines = cableLines;
  // The line whose run round the mountain has (x, z) anywhere near it, or
  // within `more` of that, or null
  function roundNearby(x, z, more = 0) {
    if (!worldPeaks().some((p) => nearRound(p, x, z, more))) return null;
    for (const line of cableLines()) {
      const {round} = line;
      if (
        round &&
        x > round.x0 - more &&
        x < round.x1 + more &&
        z > round.z0 - more &&
        z < round.z1 + more
      ) {
        return line;
      }
    }
    return null;
  }
  exports.roundNearby = roundNearby;
  // (it keeps to the mountain, give or take the land changed for it)
  const nearRound = ({ROUND: has, X, Z, RADIUS}, x, z, more) =>
    has &&
    Math.abs(x - X) < RADIUS + ROUND.REACH + more &&
    Math.abs(z - Z) < RADIUS + ROUND.REACH + more;
  // The line with (x, z) anywhere near it, or null
  function cableNearby(x, z) {
    const reach = CABLE.LONGEST + 1000;
    if (!worldPeaks().some((p) => Math.hypot(x - p.X, z - p.Z) < reach)) {
      return null;
    }
    let near = null;
    let least = 1800;
    for (const way of cableLines()) {
      const s = Math.max(
        0,
        Math.min(way.length, (x - way.x0) * way.dx + (z - way.z0) * way.dz)
      );
      const d = Math.hypot(x - way.x0 - way.dx * s, z - way.z0 - way.dz * s);
      if (d < least) {
        least = d;
        near = way;
      }
    }
    return near;
  }
  exports.cableNearby = cableNearby;
  // How far (x, z) is from the strip kept clear under the ropes and round
  // the stations, up to 150
  function cableDistance(x, z) {
    const line = cableNearby(x, z);
    const near = line ? cableNear(line, x, z, 150) : 150;
    const lift = near > 0 && roundNearby(x, z);
    if (!lift) return near;
    return Math.min(near, Math.max(0, roundDistance(lift, x, z)));
  }
  exports.cableDistance = cableDistance;

  // --- THE RACE TRACKS (track-logic.js) ---
  // This world's, found once the railway is, and given to the workers with it
  const circuits = {world: null, tracks: []};
  const NO_TRACKS = [];
  const TRACK_CLEAR = 270; // Between one and a highway, and the houses there
  // Whether a highway, a town, an airport or the like is in the way at (x, z)
  function builtOn() {
    const towns = townSites(roadNoise, RAIL_CONSTANTS);
    const r = TRACK_CLEAR - 150;
    return (x, z) =>
      highwayDistance(x, z) < 150 ||
      roadDistance(x - r, z) < 150 ||
      roadDistance(x + r, z) < 150 ||
      roadDistance(x, z - r) < 150 ||
      roadDistance(x, z + r) < 150 ||
      ferryDistance(x, z) < 150 ||
      isOnAirport(x, z, 500) ||
      towns.some((t) => Math.hypot(x - t.x, z - t.z) < TOWN_RADIUS + 300);
  }
  // Sand, away from the pyramids
  function openDesert(x, z) {
    if (desertLowlandAt(x, z, roadNoise) < 0.75) return false;
    const site = pyramidSite(roadNoise, RAIL_CONSTANTS);
    if (!site) return true;
    return pyramidFootDistance(x - site.x, z - site.z) > PYRAMID_PLAZA + 400;
  }
  // Well into the western alien land, away from its portal and giant mountain
  function openAlien(x, z) {
    if (alienAt(x, z, roadNoise) < 0.6) return false;
    if (
      worldGiants().some((g) => Math.hypot(x - g.X, z - g.Z) < g.REACH + 600)
    ) {
      return false;
    }
    const {west} = portalSites(roadNoise, RAIL_CONSTANTS);
    return !west || Math.hypot(x - west.x, z - west.z) > 1000;
  }
  function raceTracks() {
    const world = railWorld();
    if (!world || getParam('track', '1') === '0') return NO_TRACKS;
    if (circuits.world === world) return circuits.tracks;
    // The ferry and the cable cars first: a track keeps clear of them, and
    // they know nothing of it
    if (coursesOff > 0) return NO_TRACKS;
    ferryCourse();
    cableLines();
    circuits.tracks = []; // (while they're looked for)
    circuits.world = world;
    const blocked = builtOn();
    coursesOff++; // (golf comes after them, too)
    const tracks = TRACK_REGIONS.map((region, i) =>
      traceTrack(
        region,
        mulberry32(exports.WORLD_SEED ^ (0x7ac3 + i * 7919)),
        (x, z) => getElevation(x, z, roadNoise, RAIL_CONSTANTS),
        region.DESERT
          ? (x, z) => blocked(x, z) || !openDesert(x, z)
          : region.ALIEN
            ? (x, z) => blocked(x, z) || !openAlien(x, z)
            : blocked,
        RAIL_CONSTANTS.WATER_LEVEL,
        i
      )
    ).filter(Boolean);
    coursesOff--;
    circuits.tracks = tracks;
    return tracks;
  }
  exports.raceTracks = raceTracks;
  // The one that could be within TRACK.REACH of (x, z), or null (found
  // without looking for them where there can't be any)
  function raceTrackNear(x, z) {
    for (const {X, Z, SPREAD = TRACK.SPREAD} of TRACK_REGIONS) {
      const r = SPREAD + 500;
      if (x < X[0] - r || x > X[1] + r || z < Z[0] - r || z > Z[1] + r) {
        continue;
      }
      for (const t of raceTracks()) {
        if (
          x > t.minX - TRACK.REACH &&
          x < t.maxX + TRACK.REACH &&
          z > t.minZ - TRACK.REACH &&
          z < t.maxZ + TRACK.REACH
        ) {
          return t;
        }
      }
    }
    return null;
  }
  exports.raceTrackNear = raceTrackNear;
  // How far (x, z) is from one's middle line, up to 150
  function raceTrackDistance(x, z) {
    const track = raceTrackNear(x, z);
    return track ? trackDistance(track, x, z) : 150;
  }
  exports.raceTrackDistance = raceTrackDistance;

  // --- GOLF (golf-logic.js) ---
  // This world's courses, found after the race tracks and given to the workers
  // the same way. ?golf=0 leaves them out
  const NO_HOLES = [];
  const links = {world: null, courses: NO_HOLES, holes: NO_HOLES};
  const GOLF_ON = getSwitchParam('golf') !== false;
  // How far (x, z) is from the nearest railway, ferry or ski run, up to `most`
  const QUIET = 1700; // Further apart than this, only one's offered at a time
  function thingsToDo(x, z, most) {
    const line = railLine();
    const course = ferryCourse();
    let far = most;
    if (line) far = railNear(line, x, z, far)?.dist ?? far;
    if (course) far = Math.min(far, ferryNear(course, x, z, far));
    for (const {x0, z0, dx, dz, length} of cableLines()) {
      const s = Math.max(0, Math.min(length, (x - x0) * dx + (z - z0) * dz));
      far = Math.min(far, Math.hypot(x - x0 - dx * s, z - z0 - dz * s));
    }
    return far;
  }
  exports.thingsToDo = thingsToDo;
  // Whether a landmark or a great mountain is in the way at (x, z)
  function sightsNear() {
    const sites = [
      pyramidSite(roadNoise, RAIL_CONSTANTS),
      dragonSite(roadNoise, RAIL_CONSTANTS),
      xmasVillageSite(roadNoise, RAIL_CONSTANTS),
      ...Object.values(portalSites(roadNoise, RAIL_CONSTANTS) ?? {}),
    ].filter(Boolean);
    return (x, z) =>
      sites.some((s) => Math.hypot(x - s.x, z - s.z) < 2600) ||
      worldPeaks().some((p) => Math.hypot(x - p.X, z - p.Z) < p.RADIUS * 0.8) ||
      worldGiants().some((g) => Math.hypot(x - g.X, z - g.Z) < g.REACH + 400);
  }
  /** Today's golf courses: {name, look, holes, and the box they're in}. */
  function golfCourses() {
    const world = railWorld();
    // (nor while the coast roads or the landmarks are being placed: those
    // know nothing of it, and it keeps off them)
    if (!world || coursesOff > 0 || coastRoadsOff > 0 || tracingCoast.size) {
      return NO_HOLES;
    }
    if (links.world === world) return links.courses;
    raceTracks();
    links.courses = links.holes = NO_HOLES; // (while they're looked for)
    links.world = world;
    if (!GOLF_ON) return NO_HOLES;
    const built = builtOn();
    const sights = sightsNear();
    const courses = COURSES.map((region, i) => {
      const holes = traceCourse(
        region,
        mulberry32(exports.WORLD_SEED ^ (0x601f + i * 6101)),
        (x, z) => getElevation(x, z, roadNoise, RAIL_CONSTANTS),
        (x, z) => sights(x, z) || built(x, z),
        RAIL_CONSTANTS.WATER_LEVEL,
        // (so that there's one thing to do at a time)
        (x, z) => 1 - thingsToDo(x, z, QUIET) / QUIET,
        // (the roads' own cuttings are most of the work, and in the way anyway)
        (x, z) => getElevation(x, z, roadNoise, RAIL_CONSTANTS, null, BARE)
      );
      const ends = holes.flatMap((h) => [h, fromHole(h, h.length, 0)]);
      const xs = ends.map((p) => p.x);
      const zs = ends.map((p) => p.z);
      return {
        name: region.name,
        look: region.look,
        holes,
        minX: Math.min(...xs) - GOLF_EDGE,
        maxX: Math.max(...xs) + GOLF_EDGE,
        minZ: Math.min(...zs) - GOLF_EDGE,
        maxZ: Math.max(...zs) + GOLF_EDGE,
      };
    }).filter((course) => course.holes.length);
    courses.push({
      name: 'Golf island',
      look: 'island',
      island: true,
      holes: layIsland(mulberry32(exports.WORLD_SEED ^ 0x15a4d)),
      ...ISLAND_BOX,
    });
    links.courses = courses;
    links.holes = courses.flatMap((course) => course.holes);
    return courses;
  }
  const BARE = {ignoreRoads: true, ignoreAirports: true};
  const GOLF_EDGE = 720; // Past this there's none of it (outsideHole)
  exports.golfCourses = golfCourses;
  /** The holes of them all. */
  function golfCourse() {
    return golfCourses().length ? links.holes : NO_HOLES;
  }
  exports.golfCourse = golfCourse;
  const GOLF_REGIONS = COURSES.map((region) => {
    const {X, Z} = region;
    const r = courseReach(region);
    return [X[0] - r, X[1] + r, Z[0] - r, Z[1] + r];
  });
  // The holes, if (x, z) could be on the ground laid for one, else none
  // (found without looking for them where there can't be any)
  function golfNear(x, z) {
    let could = nearIsland(x, z);
    for (const [x0, x1, z0, z1] of GOLF_REGIONS) {
      if (x > x0 && x < x1 && z > z0 && z < z1) could = true;
    }
    if (!could) return NO_HOLES;
    let near = null;
    for (const c of golfCourses()) {
      if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
      if (near) return links.holes;
      near = c.holes;
    }
    return near ?? NO_HOLES;
  }
  exports.golfNear = golfNear;
  // How far (x, z) is from them, as from the middle of a road beside them, up
  // to 150
  function golfDistance(x, z) {
    let far = 150;
    // (nothing's put on the island but what's its own)
    if (GOLF_ON && nearIsland(x, z)) far = Math.min(far, -inland(x, z) - 40);
    if (far <= 0) return 0;
    for (const hole of golfNear(x, z)) {
      const out = outsideHole(hole, x, z);
      far = Math.min(far, out < 0 ? 0 : out + 14);
    }
    return far;
  }
  exports.golfDistance = golfDistance;

  // How far (x, z) is from the railway, up to 150 (that in tunnels)
  function railDistance(x, z) {
    if (x < -5000 || x > 6500 || z < -16700 || z > 2300) return 150;
    const line = railLine();
    const p = line && railNear(line, x, z, 150);
    return p && p.kind !== 'tunnel' ? p.dist : 150;
  }
  exports.railDistance = railDistance;

  function getElevation(x, z, simplex, constants, lerp, options = {}) {
    const WATER_LEVEL = constants.WATER_LEVEL || 40;

    const {MAP_WORLD_SIZE = 5000} = constants;
    const _lerp =
      lerp ||
      function (a, b, t) {
        return a + (b - a) * t;
      };

    // --- CUSTOM MAP INGESTION ---
    if (exports.customMap) {
      const {data, width, height} = exports.customMap;

      // u, v should map from world coords (-worldWidth/2 to +worldWidth/2)
      // to image coords (0 to 1)
      const mapWidth = exports.customMap.worldWidth || MAP_WORLD_SIZE;
      const mapHeight = exports.customMap.worldHeight || MAP_WORLD_SIZE;

      const u = x / mapWidth + 0.5;
      const v = z / mapHeight + 0.5;

      if (u < 0 || u > 1 || v < 0 || v > 1) {
        // Out of bounds is deep ocean (well below WATER_LEVEL=40)
        // to avoid Z-fighting and "patchwork" effects.
        return 30.0;
      }

      // For a 1024x1024 image, max index is 1023
      const px = u * (width - 1);
      const py = v * (height - 1);

      let x1 = Math.floor(px);
      let x2 = Math.min(x1 + 1, width - 1);
      let y1 = Math.floor(py);
      let y2 = Math.min(y1 + 1, height - 1);

      // Saftey clamp if math precision errors push us slightly out of bounds
      x1 = Math.max(0, Math.min(x1, width - 1));
      x2 = Math.max(0, Math.min(x2, width - 1));
      y1 = Math.max(0, Math.min(y1, height - 1));
      y2 = Math.max(0, Math.min(y2, height - 1));

      const dx = px - x1;
      const dy = py - y1;

      // Float32Array is row-major: index = (y * width) + x
      const h11 = data[y1 * width + x1];
      const h21 = data[y1 * width + x2];
      const h12 = data[y2 * width + x1];
      const h22 = data[y2 * width + x2];

      // Handle undefined cases gracefully if somehow OOB
      if (
        h11 === undefined ||
        h21 === undefined ||
        h12 === undefined ||
        h22 === undefined
      ) {
        return WATER_LEVEL;
      }

      const r1 = _lerp(h11, h21, dx);
      const r2 = _lerp(h12, h22, dx);

      const normalizedHeight = _lerp(r1, r2, dy) / 255.0;
      // --- ALTITUDE-BASED MAPPING ---
      // Map 0-255 luminance to a world Y range of 38.0 -> 125.5.
      // Starting at 38.0 ensures that luminance 0 is slightly underwater (WATER_LEVEL=40).
      return 38.0 + normalizedHeight * 87.5;
    }

    // =========================================================================
    // CRITICAL ARCHITECTURE RULE: NEVER EARLY-RETURN FROM getElevation()
    // Procedural terrain generation is an accumulative sequential pipeline.
    // Any intermediate `return n;` aborts all subsequent feature passes (e.g.
    // alien biomes, frozen north pack ice shelf, continental beaches), causing
    // massive world-scale tears and horizontal/vertical striping artifacts.
    // Always skip feature blocks using conditional checks instead of returning early.
    // =========================================================================

    pickContinent();

    // --- DOMAIN WARPING ---
    // Warp coordinates for terrain noise sampling - creates organic coastlines
    // and natural-looking terrain by distorting the noise grid.
    const origX = x;
    const origZ = z;
    const origAngle = (origX / MAP_WIDTH) * Math.PI * 2;
    const origNx = Math.cos(origAngle) * wrapRadius;
    const origNy = Math.sin(origAngle) * wrapRadius;
    x += simplex.noise3D(origNx * 0.0002, z * 0.0002, origNy * 0.0002) * 1000;
    z +=
      simplex.noise3D(origNx * 0.0002, z * 0.0002 + 123.4, origNy * 0.0002) *
      1000;
    // Where the fine noise layers sample (see DETAIL_WARP)
    const dx = origX + (x - origX) * DETAIL_WARP;
    const dz = origZ + (z - origZ) * DETAIL_WARP;
    const xAngle = (x / MAP_WIDTH) * Math.PI * 2;
    const xNx = Math.cos(xAngle) * wrapRadius;
    const xNy = Math.sin(xAngle) * wrapRadius;
    const dxAngle = (dx / MAP_WIDTH) * Math.PI * 2;
    const dxNx = Math.cos(dxAngle) * wrapRadius;
    const dxNy = Math.sin(dxAngle) * wrapRadius;

    const biome = getBiome(x, z, simplex, xNx, xNy);

    let heightScale = 150;
    let offset = 60;
    let roughness = 50;
    let rockiness = 10;

    const westFactor = Math.max(0, Math.min(1, -x / 4500));

    // Noise damping for Ocean Biomes (biome < -0.1)
    // This makes the water perfectly flat by reducing the amplitude of terrain noise.
    let oceanDamping = 1.0;
    if (biome < -0.1) {
      oceanDamping = Math.max(0, 1.0 - (-0.1 - biome) * 4);
      oceanDamping = Math.pow(oceanDamping, 2); // Sharper transition
    }

    // East coast beach flattening
    const eastCoastFactor = Math.max(0, Math.min(1, (x + 2000) / 2000));
    if (eastCoastFactor > 0) {
      if (biome < 0.1 && biome > -0.3) {
        // Peek flattening around biome = -0.1 (the shoreline)
        const shoreDist = 1.0 - Math.abs(biome + 0.1) / 0.2;
        const beachDamping = 1.0 - shoreDist * 0.8 * eastCoastFactor;
        heightScale *= beachDamping;
        roughness *= beachDamping;
        rockiness *= beachDamping;
      }
    }

    if (biome < -0.2) {
      const t = Math.min(1, (-0.2 - biome) * 3);
      offset = _lerp(60, -55, t);
      heightScale = _lerp(150, 100, t);
      roughness = _lerp(50, 20, t);
    } else if (biome > 0.2) {
      const t = Math.min(1, (biome - 0.2) * 3);
      offset = _lerp(60, 20, t);
      heightScale = _lerp(150, 250, t);
      roughness = _lerp(50, 100, t);
      rockiness = _lerp(10, 30, t);
    }

    if (x < 0) {
      // 1. Reduce the dampening of the main height scale to retain more verticality
      heightScale *= 1 - westFactor * 0.4; // Was 0.8

      // 2. Increase the base altitude in the west (was 65, now 120)
      offset = _lerp(offset, 120, westFactor);

      // 3. Inject new, low-frequency noise specifically for broad rolling hills
      const rollingHills =
        simplex.noise3D(xNx * 0.0003, z * 0.0003, xNy * 0.0003) * 140;
      offset += rollingHills * westFactor;

      // 4. Heavily dampen roughness and rockiness so the hills are smooth, not jagged
      roughness *= 1 - westFactor * 0.85; // Was 0.7
      rockiness *= 1 - westFactor * 0.95; // Was 0.9
    }

    let n =
      simplex.noise3D(dxNx * 0.001, dz * 0.001, dxNy * 0.001) *
      heightScale *
      oceanDamping;

    if (biome > 0.2) {
      const t = Math.min(1, (biome - 0.2) * 3);
      let ridge =
        1.0 -
        Math.abs(simplex.noise3D(dxNx * 0.0008, dz * 0.0008, dxNy * 0.0008));
      n += (ridge * 220 - 100) * t * (1 - westFactor);
    }

    n +=
      simplex.noise3D(dxNx * 0.003, dz * 0.003, dxNy * 0.003) *
      roughness *
      oceanDamping;
    n +=
      simplex.noise3D(dxNx * 0.01, dz * 0.01, dxNy * 0.01) *
      rockiness *
      oceanDamping;

    if (biome < -0.4) {
      const clusterChance = simplex.noise3D(
        xNx * 0.0002,
        z * 0.0002,
        xNy * 0.0002
      );
      if (clusterChance > 0.4) {
        const islandNoise = simplex.noise3D(
          xNx * 0.005,
          z * 0.005,
          xNy * 0.005
        );
        if (islandNoise > 0) {
          n += islandNoise * 80 * (clusterChance - 0.4) * 2 * oceanDamping;
        }
      }
    }

    n += offset;

    // --- LANDFORMS ---
    // Cuesta ridges and open plains give the land varied character between
    // the mountains: open plains, where the hills settle into gentle lowland,
    // and plateaus behind steep, winding escarpments whose back slopes ease
    // down into rolling upland. Kept clear of the spawn-to-Falls sightline,
    // volcano, swamp, alien lands, and airfields. Land only (not the sea).
    let plateauBoost = 0;
    const landform = landformAt(x, z, simplex, options.forRoad, xNx, xNy);
    const onLand = smoothRamp(biome, -0.1, 0.05);
    if (onLand > 0 && (landform.plains > 0 || landform.plateau > 0)) {
      const plains = landform.plains * onLand;
      let plateau = landform.plateau * onLand;
      if (plateau > 0) {
        plateau *=
          (1 - alienAt(origX, origZ, simplex)) *
          (1 - swampFactorAt(origX, origZ, simplex)) *
          smoothRamp(Math.hypot(x, z + 2400), 3400, 6800) *
          smoothRamp(Math.hypot(x + 5000, z - 5000), 3000, 6200);
        for (let i = 0; i < AIRPORTS.length && plateau > 0; i++) {
          const a = AIRPORTS[i];
          const adx = origX - a.x;
          const adz = origZ - a.z;
          if (Math.abs(adx) < 7200 && Math.abs(adz) < 7200) {
            const rawD = Math.hypot(adx, adz);
            if (rawD <= 2200) {
              plateau = 0;
            } else {
              plateau *= smoothRamp(
                Math.max(rawD, Math.hypot(x - a.x, z - a.z)),
                2200,
                6000
              );
            }
          }
        }
      }
      let shaped = offset + (n - offset) * (1 - 0.75 * plains);
      shaped += plains * Math.max(0, PLAINS_FLOOR - offset);
      if (plateau > 0) {
        const beforePlateau = shaped;
        const base = offset - Math.max(0, offset - 130) * 0.65;
        const tableTop = Math.max(
          shaped,
          base + PLATEAU_RISE + (shaped - offset) * 0.3
        );
        shaped = _lerp(shaped, tableTop, plateau);
        plateauBoost = shaped - beforePlateau;
      }
      n = shaped;
    }

    // --- LARGE ISLANDS LOGIC (East) ---
    if (x > 3000) {
      // Smoothly fade in the islands as the biome becomes more ocean-like
      // 0 at biome >= 0.0, 1 at biome <= -0.2
      const biomeFade = Math.max(0, Math.min(1, -biome * 5));

      // Suppress large islands near the Montauk lighthouse (X=7500, Z=3000)
      const distToLighthouseSq =
        (x - 7500) * (x - 7500) + (z - 3000) * (z - 3000);
      const suppressionRadius = 4000; // Keep a 4000 unit radius clear
      let suppressionFactor = 1.0;
      if (distToLighthouseSq < suppressionRadius * suppressionRadius) {
        // Use smoothstep for a softer suppression transition
        const dist = Math.sqrt(distToLighthouseSq);
        const t = dist / suppressionRadius;
        suppressionFactor = t * t * (3 - 2 * t);
      }
      const finalFade = biomeFade * suppressionFactor;

      if (finalFade > 0) {
        let islandRegion = simplex.noise3D(
          xNx * 0.0001 + 500,
          z * 0.0001 + 500,
          xNy * 0.0001 + 500
        );
        // Mid-sea (about 2.5 to 9.5 East) a second, independent field of
        // clusters fills the gaps, so the crossing to the alien land isn't
        // long empty water on some seeds
        const midSea =
          Math.max(0, Math.min(1, (x - 12500) / 5000)) *
          Math.max(0, Math.min(1, (47500 - x) / 5000));
        if (midSea > 0) {
          islandRegion = Math.max(
            islandRegion,
            simplex.noise3D(
              xNx * 0.0001 + 900,
              z * 0.0001 + 900,
              xNy * 0.0001 + 900
            ) * midSea
          );
        }
        // 0.1 keeps plenty of open ocean, but increases cluster frequency
        if (islandRegion > 0.1) {
          // Domain warping to create organic, jagged coastlines instead of round blobs
          const warpX =
            simplex.noise3D(xNx * 0.0005, z * 0.0005, xNy * 0.0005) * 500;
          const warpZ =
            simplex.noise3D(
              xNx * 0.0005 + 100,
              z * 0.0005 + 100,
              xNy * 0.0005 + 100
            ) * 500;

          const islandShape = simplex.noise3D(
            (xNx + warpX) * 0.0003 + 1000,
            (z + warpZ) * 0.0003 + 1000,
            (xNy + warpX) * 0.0003 + 1000
          );

          // -0.2 makes the islands slightly larger within their clusters
          if (islandShape > -0.2) {
            const eastIntensity = Math.min(1, (x - 3000) / 7000);
            const shapeFactor = Math.max(0, islandShape + 0.2);
            const baseFactor =
              shapeFactor * (islandRegion - 0.1) * eastIntensity * finalFade;
            // Mid-sea, the faintest rises are lifted out of the water too
            // (up to 0.15), without making the tall islands any taller
            const heightFactor = Math.min(
              baseFactor * (1 + 2 * midSea),
              Math.max(baseFactor, 0.15)
            );

            // Islands are steep
            if (heightFactor > 0) {
              const archetype = getIslandArchetype(x, z, simplex);

              if (archetype === 'karst') {
                // --- 1. KARST LIMESTONE TOWERS (Halong Bay style) ---
                // Low-lying coastal shelf and beach foundation
                const baseShelf =
                  Math.min(1.0, shapeFactor * 3.0) * 50 * heightFactor;

                // Domain warping for organic, jagged tower contours
                const kWarpX =
                  simplex.noise3D(xNx * 0.0012, z * 0.0012, xNy * 0.0012) * 160;
                const kWarpZ =
                  simplex.noise3D(
                    xNx * 0.0012 + 45.6,
                    z * 0.0012 + 45.6,
                    xNy * 0.0012 + 45.6
                  ) * 160;

                // Tower noise defines the locations of individual monolithic pillars
                const towerNoise = simplex.noise3D(
                  (xNx + kWarpX) * 0.00075 + 300,
                  (z + kWarpZ) * 0.00075 + 300,
                  (xNy + kWarpX) * 0.00075 + 300
                );

                let towerHeight = 0;
                if (towerNoise > 0.02) {
                  // Normalize [0.02, 1.0] -> [0, 1]
                  const tNorm = Math.min(1.0, (towerNoise - 0.02) / 0.98);

                  // Steep rise for sheer vertical cliff walls
                  const cliffProfile = Math.pow(tNorm, 0.42);

                  // Domed summit cap: plateau/rounded crest instead of sharp cone
                  const domeCap =
                    1.0 -
                    Math.pow(Math.max(0, tNorm - 0.65) / 0.35, 2.0) * 0.28;

                  towerHeight = cliffProfile * domeCap * 1250 * heightFactor;

                  // Horizontal stratified rock ridges along cliff faces
                  const strata =
                    Math.sin(towerHeight * 0.05) * 14 * (1.0 - tNorm);
                  towerHeight += strata;
                }

                // Secondary solitary sea stacks in the nearby water
                const stackNoise = simplex.noise3D(
                  xNx * 0.002 + 777,
                  z * 0.002 + 777,
                  xNy * 0.002 + 777
                );
                if (stackNoise > 0.42) {
                  const stackNorm = (stackNoise - 0.42) / 0.58;
                  towerHeight +=
                    Math.pow(stackNorm, 0.35) *
                    380 *
                    heightFactor *
                    Math.max(0, islandRegion - 0.05) *
                    4;
                }

                // Fine surface crag & jungle canopy roughness
                const canopy =
                  simplex.noise3D(xNx * 0.0035, z * 0.0035, xNy * 0.0035) *
                  45 *
                  heightFactor;

                n += baseShelf + towerHeight + canopy;
              } else if (archetype === 'caldera') {
                // --- 2. MASSIVE VOLCANIC CALDERAS ---
                // Imposing volcanic island with broad flanks rising to an undulating crater rim,
                // plunging inside into a sunken caldera lagoon with a central resurgent cone.
                const rimCenter = 0.46;
                const maxRimElevation = 950 * heightFactor;

                // Volcanic radial erosion fluting
                const gullyNoise =
                  1.0 -
                  Math.abs(
                    simplex.noise3D(xNx * 0.0014, z * 0.0014, xNy * 0.0014)
                  );
                const gully = gullyNoise * gullyNoise * 140 * heightFactor;

                // Organic rim variation
                const rimWobble =
                  simplex.noise3D(
                    xNx * 0.00075 + 111,
                    z * 0.00075 + 111,
                    xNy * 0.00075 + 111
                  ) *
                  110 *
                  heightFactor;

                // Natural sea breach on one side
                const breachNoise = simplex.noise3D(
                  xNx * 0.00045 + 500,
                  z * 0.00045 + 500,
                  xNy * 0.00045 + 500
                );
                const breachDip =
                  Math.max(0, breachNoise - 0.28) * 350 * heightFactor;

                // Base mountain volume: ensures the volcano has solid, wide land flanks
                const mountainBase =
                  Math.min(1.0, shapeFactor * 2.2) * 220 * heightFactor;

                let calderaHeight;
                if (shapeFactor <= rimCenter) {
                  // Outer volcanic slopes: smooth power rise up to the rim crest
                  const flankNorm = shapeFactor / rimCenter;
                  const flankProfile = Math.pow(flankNorm, 1.25);
                  calderaHeight =
                    flankProfile * (maxRimElevation + rimWobble) +
                    gully * flankNorm -
                    breachDip * flankNorm;
                } else {
                  // Inside the caldera: steep inner cliff walls plunging down into the caldera bowl
                  const innerNorm = Math.min(
                    1.0,
                    (shapeFactor - rimCenter) / (0.85 - rimCenter)
                  );
                  const peakHeight = maxRimElevation + rimWobble - breachDip;

                  // Carve down to the caldera floor (so it forms a deep bowl dipping slightly into sea level)
                  const craterFloorTarget = -30 * heightFactor;
                  const totalDrop = peakHeight - craterFloorTarget;

                  // Steep inner cliff walls that flatten out onto the caldera floor
                  const dropProfile = Math.pow(innerNorm, 1.15);
                  calderaHeight = peakHeight - dropProfile * totalDrop;

                  // Central resurgent volcanic cone in the heart of the caldera
                  if (innerNorm > 0.55) {
                    const coneNorm = (innerNorm - 0.55) / 0.45;
                    const resurgentPeak =
                      Math.pow(coneNorm, 1.8) * 180 * heightFactor;
                    calderaHeight += resurgentPeak;
                  }
                }

                const ashDetail =
                  simplex.noise3D(xNx * 0.003, z * 0.003, xNy * 0.003) *
                  35 *
                  heightFactor;
                n += mountainBase + calderaHeight + ashDetail;
              } else if (archetype === 'atoll') {
                // --- 3. SUNKEN ATOLLS / BARRIER RINGS ---
                // Low-lying coral barrier reef and sand motus (islets) surrounding a shallow turquoise lagoon.
                // Low profile: sand beaches, palm trees, dune crests (elevation 10-35m above sea level).

                // Outer reef platform foundation: smoothly lifts the deep ocean floor (-55)
                // up to the shallow reef flat (~36-38, just 2-4 units below water level 40).
                const platformEdge = Math.min(1.0, shapeFactor / 0.16);
                const platformSmooth =
                  platformEdge * platformEdge * (3 - 2 * platformEdge);
                const clusterIntensity =
                  (islandRegion - 0.1) * eastIntensity * finalFade;
                const depthBelowReef = Math.max(0, WATER_LEVEL - 2.0 - n);
                const reefPlatform =
                  platformSmooth *
                  depthBelowReef *
                  Math.min(1.0, clusterIntensity * 3.0);

                // Barrier ring: defined around shapeFactor ~ 0.40 - 0.45
                const ringCenter = 0.42;
                const ringWidth = 0.35;
                const distFromRing = Math.abs(shapeFactor - ringCenter);
                const ringT = Math.max(0, 1.0 - distFromRing / ringWidth);
                const ringMask = ringT * ringT * (3 - 2 * ringT);

                // Tidal passes / channels breaking the ring into distinct tropical motus (islets)
                const passNoise = simplex.noise3D(
                  xNx * 0.0018 + 444,
                  z * 0.0018 + 444,
                  xNy * 0.0018 + 444
                );
                const motuFactor = Math.max(0, passNoise + 0.15);

                // Motu dry land elevation: base shelf bringing land above water
                const motuElevation =
                  ringMask *
                  (10 + motuFactor * 24) *
                  Math.min(1.0, clusterIntensity * 2.5);

                // Interior motu ridge: rugged jungle spine scaled by heightFactor (same
                // approach as karst/caldera) so it actually reaches green-zone elevations.
                // Uses ridged noise (1 - |n|) for steep sheer sides.
                const ridgeRaw = simplex.noise3D(
                  xNx * 0.0032 + 222,
                  z * 0.0032 + 222,
                  xNy * 0.0032 + 222
                );
                const ridgeNoise = 1.0 - Math.abs(ridgeRaw);
                const ridgeSharp = Math.pow(
                  Math.max(0, ridgeNoise - 0.22) / 0.78,
                  1.2
                );
                const motuRidge =
                  ridgeSharp *
                  ringMask *
                  Math.max(0, motuFactor - 0.05) *
                  650 *
                  heightFactor;

                // Remnant volcanic peak: the drowned original volcano at the atoll center
                // (Bora Bora / Moorea style - Mt. Otemanu rising from inside the lagoon).
                // Only appears at high shapeFactor (deep inside the ring) with ridged noise.
                let volcanicPeak = 0;
                if (shapeFactor > 0.54) {
                  const peakNorm = Math.min(1.0, (shapeFactor - 0.54) / 0.38);
                  const peakRaw = simplex.noise3D(
                    xNx * 0.003 + 555,
                    z * 0.003 + 555,
                    xNy * 0.003 + 555
                  );
                  const peakNoise = 1.0 - Math.abs(peakRaw);
                  if (peakNoise > 0.28) {
                    const peakSharp = Math.pow((peakNoise - 0.28) / 0.72, 0.7);
                    volcanicPeak =
                      peakSharp *
                      Math.pow(peakNorm, 0.75) *
                      1150 *
                      heightFactor;
                  }
                }

                // Lagoon: broad, shallow protected waters inside the barrier ring (shapeFactor > ringCenter)
                let lagoonCarve = 0;
                if (shapeFactor > ringCenter) {
                  const innerLagoon = Math.min(
                    1.0,
                    (shapeFactor - ringCenter) / 0.15
                  );
                  // Carves down by 5-6 units so the lagoon bed sits at elevation 31-33 (shallow turquoise water)
                  // Suppress carve wherever the volcanic peak erupts through
                  const peakSuppression = Math.min(1.0, volcanicPeak / 80);
                  lagoonCarve =
                    innerLagoon * innerLagoon * 5.5 * (1.0 - peakSuppression);

                  // Isolated sandbanks or small coral pinnacles (bommies) in the center of the lagoon
                  if (shapeFactor > 0.65) {
                    const pinnacleNoise = simplex.noise3D(
                      xNx * 0.0025 + 888,
                      z * 0.0025 + 888,
                      xNy * 0.0025 + 888
                    );
                    if (pinnacleNoise > 0.25) {
                      lagoonCarve -=
                        Math.pow((pinnacleNoise - 0.25) / 0.75, 1.5) * 11;
                    }
                  }
                }

                // Fine sand dunes and beach berms
                const sandDunes =
                  simplex.noise3D(xNx * 0.006, z * 0.006, xNy * 0.006) *
                  3.0 *
                  ringMask;

                n +=
                  reefPlatform +
                  motuElevation +
                  motuRidge +
                  volcanicPeak -
                  lagoonCarve +
                  sandDunes;
              } else {
                // Standard ridged mountain islands (fallback until Caldera & Atoll are implemented)
                // Add ridged noise for jagged peaks
                const ridgeNoise =
                  1.0 -
                  Math.abs(
                    simplex.noise3D(xNx * 0.001, z * 0.001, xNy * 0.001)
                  );
                const ruggedness = ridgeNoise * ridgeNoise; // Sharpen ridges

                // Base height + mountain peaks
                let islandHeight = heightFactor * 600; // Base land
                islandHeight += ruggedness * 1200 * heightFactor; // Sharp peaks

                // Small scale surface roughness
                islandHeight +=
                  simplex.noise3D(xNx * 0.003, z * 0.003, xNy * 0.003) *
                  150 *
                  heightFactor;

                n += islandHeight;
              }
            }
          }
        }
      }
    }

    // --- LARGE LAKES LOGIC (West) ---
    // (Left out for tracing the north coast road, which looks for the sea)
    if (x < -3000 && !options.ignoreLakes) {
      const lakeRegion = simplex.noise3D(
        xNx * 0.0001 + 200,
        z * 0.0001 + 200,
        xNy * 0.0001 + 200
      );
      if (lakeRegion > 0.2) {
        const lakeShape = simplex.noise3D(
          xNx * 0.0003 + 300,
          z * 0.0003 + 300,
          xNy * 0.0003 + 300
        );
        if (lakeShape > -0.1) {
          const westIntensity = Math.min(1, (-x - 3000) / 7000);
          const shapeFactor = Math.max(0, lakeShape + 0.1);
          let depthFactor = shapeFactor * (lakeRegion - 0.2) * westIntensity;
          if (depthFactor > 0) {
            let carveAmount = depthFactor * 800;

            // --- ISLAND LOGIC ---
            // Only potential islands in deeper parts of the lake (towards the middle)
            if (depthFactor > 0.1) {
              // Not all large lakes have them
              const islandRegion = simplex.noise3D(
                xNx * 0.0001 + 500,
                z * 0.0001 + 500,
                xNy * 0.0001 + 500
              );
              if (islandRegion > 0.2) {
                const islandNoise = simplex.noise3D(
                  xNx * 0.002 + 600,
                  z * 0.002 + 600,
                  xNy * 0.002 + 600
                );
                if (islandNoise > 0.5) {
                  // Pull the terrain up to form an island, back to at most the
                  // land around the lake: uncapped, these rose up to 2,000
                  // units as thin grey needles all over the west.
                  const islandHeight = Math.min(
                    (islandNoise - 0.5) * 4000,
                    carveAmount
                  );
                  carveAmount -= islandHeight;
                }
              }
            }

            n -= carveAmount; // Carve down
          }
        }
      }
    }

    // Strict water level clamping
    if (n < WATER_LEVEL - 10) {
      n = WATER_LEVEL - 10;
    }

    // Apply Massive Mountain Range - Procedural
    const latScale = 5000;
    const currentLat = Math.round(z / latScale);
    const terrainFrequency = 0.8; // Tunable variable for feature density
    const swamp = swampFactorAt(origX, origZ, simplex);

    // Check center latitude and adjacent ones to handle meander overlap
    for (let l = currentLat - 1; l <= currentLat + 1; l++) {
      if (proceduralTerrainType(l, simplex, terrainFrequency) !== 'mountain')
        continue;

      const xStart = -2500;
      const zCenterBase = l * latScale;
      const rangeLat = l;
      const maxHeight = 1600;

      if (x < xStart) {
        // Low-frequency meandering for the range center
        const ridgeMeander = simplex.noise3D(
          xNx * 0.0001 + rangeLat * 100,
          123,
          xNy * 0.0001 + rangeLat * 100
        );
        const currentZCenter = zCenterBase + ridgeMeander * 2000;

        // Vary mountain presence - some areas have peaks, others are just foothills
        const presenceMod =
          0.5 +
          simplex.noise3D(
            xNx * 0.0002 + rangeLat * 50,
            789,
            xNy * 0.0002 + rangeLat * 50
          ) *
            0.5; // [0, 1]

        const dxRange = xStart - x;
        const fadeIn = Math.min(1, dxRange / 5000);

        const dz = z - currentZCenter;
        const dist = Math.abs(dz);

        // 1. Broad base "mass" with lateral branching spurs and cirque bowls
        const side = dz >= 0 ? 1 : -1;
        // Angled spur coordinate branches out at ~37 degrees from the central spine
        const spurCoord = dx * 0.8 + side * dist * 0.6;
        const spurFreq = 0.0009;
        const spurAngle = (spurCoord / MAP_WIDTH) * Math.PI * 2;
        const spurNx = Math.cos(spurAngle) * wrapRadius;
        const spurNy = Math.sin(spurAngle) * wrapRadius;
        const spurRidge =
          1.0 -
          Math.abs(
            simplex.noise3D(
              spurNx * spurFreq + rangeLat * 23.7,
              dist * 0.0004 + 127.3,
              spurNy * spurFreq + rangeLat * 23.7
            )
          );
        const spurStrength = Math.pow(spurRidge, 1.4);

        // Lateral reach: spurs push peaks outward into buttresses, while hollows pull inward into cirques
        const spurReach = options.forRoad
          ? 0
          : (spurStrength - 0.45) * 650 * Math.min(1, dist / 800);
        const effectiveDist = Math.max(0, dist - spurReach);

        // Gaussian base mass using effective distance
        const baseRadius = 2600;
        const baseFalloff = Math.exp(
          -(effectiveDist * effectiveDist) / (2 * baseRadius * baseRadius)
        );

        if (baseFalloff > 0.01) {
          // 2. Sharper alpine peaks with natural taper
          const peakRadius = 2200;
          const peakDist = Math.min(peakRadius, effectiveDist);
          const peakShape = Math.pow(1.0 - peakDist / peakRadius, 1.7);

          // 3. Glacial cirque bowls: concave basins hollowed between lateral spurs
          let cirqueScoop = 0;
          if (!options.forRoad && dist > 600 && dist < 2200) {
            const cirqueMask = Math.sin(((dist - 600) / 1600) * Math.PI);
            const valleyHollow = Math.max(0, 0.45 - spurStrength) * 2.2;
            cirqueScoop = cirqueMask * valleyHollow * 160;
          }

          // 4. Lateral spur ridge elevation (buttresses jutting down the flanks)
          let spurElev = 0;
          if (!options.forRoad && dist > 400 && dist < 2500) {
            const flankEnvelope = Math.sin(((dist - 400) / 2100) * Math.PI);
            spurElev = spurStrength * 200 * flankEnvelope;
          }

          // 5. Rolling foothills bridging the mountain massif into surrounding plains
          let foothillHeight = 0;
          if (dist > 1000 && dist < 3800) {
            const foothillT = (3800 - dist) / 2800;
            const foothillEnvelope =
              foothillT * foothillT * (3 - 2 * foothillT);
            const foothillNoise =
              simplex.noise3D(
                dxNx * 0.0008 + rangeLat * 31.2,
                dz * 0.0008 + rangeLat * 54.1,
                dxNy * 0.0008 + rangeLat * 31.2
              ) *
                0.65 +
              simplex.noise3D(
                dxNx * 0.0018 + 73.1,
                dz * 0.0018 + 89.2,
                dxNy * 0.0018 + 73.1
              ) *
                0.35;
            foothillHeight =
              Math.max(0, foothillNoise + 0.15) * 150 * foothillEnvelope;
          }

          // 6. Ridged Multi-Fractal ruggedness (Pyramidal Alpine Horns & Arêtes)
          let ruggedness;
          if (options.forRoad) {
            // Smooth mountain pass grade for highway without knife-edge crag spikes
            ruggedness = 0.25;
          } else {
            // Domain warping curves ridges into natural serpentine mountain crests
            const warpX =
              simplex.noise3D(
                xNx * 0.0004 + rangeLat * 12.3,
                z * 0.0004,
                xNy * 0.0004 + rangeLat * 12.3
              ) * 120;
            const warpZ =
              simplex.noise3D(
                xNx * 0.0004,
                z * 0.0004 + rangeLat * 34.5,
                xNy * 0.0004
              ) * 120;
            const qx = dx + warpX;
            const qz = dz + warpZ;
            const qxAngle = (qx / MAP_WIDTH) * Math.PI * 2;
            const qxNx = Math.cos(qxAngle) * wrapRadius;
            const qxNy = Math.sin(qxAngle) * wrapRadius;

            // 3-octave ridged multifractal: broad massifs -> arêtes -> crags
            let r1 =
              1.0 -
              Math.abs(
                simplex.noise3D(qxNx * 0.0007, qz * 0.0007, qxNy * 0.0007)
              );
            r1 = Math.pow(r1, 1.3);

            let r2 =
              1.0 -
              Math.abs(
                simplex.noise3D(
                  qxNx * 0.0016 + 127.1,
                  qz * 0.0016 + 311.7,
                  qxNy * 0.0016 + 127.1
                )
              );
            r2 = Math.pow(r2, 1.4);

            let r3 =
              1.0 -
              Math.abs(
                simplex.noise3D(
                  qxNx * 0.0035 + 241.3,
                  qz * 0.0035 + 189.5,
                  qxNy * 0.0035 + 241.3
                )
              );

            // Multifractal modulation: fine arête gullies crest along the main peaks
            ruggedness =
              r1 * 0.6 + r2 * 0.28 * r1 + r3 * 0.12 * (r1 * 0.5 + 0.5);
          }

          // Combine: Foothills and base mass supporting alpine peaks and buttresses
          const baseHeight = 240 * baseFalloff + foothillHeight;
          const peakHeight = Math.max(
            0,
            maxHeight * peakShape * ruggedness * (0.4 + 0.6 * presenceMod) +
              spurElev -
              cirqueScoop
          );

          let totalContribution =
            (baseHeight + peakHeight) * fadeIn * (1 - swamp);

          // Land/Water Protection
          const landFactor = Math.min(1, Math.max(0, n - WATER_LEVEL) / 15);

          // --- VALLEY LOGIC ---
          // Introduced occasional valleys using low-frequency noise.
          const valleyNoise = simplex.noise3D(
            xNx * 0.00012 + rangeLat * 77,
            z * 0.00012 + rangeLat * 88,
            xNy * 0.00012 + rangeLat * 77
          );
          // Map noise [-1, 1] to a factor where most of the noise (above -0.5) is 1.0 (mountain present),
          // and values below -0.5 dip into valleys (mountain absent).
          const valleyFactor = Math.max(
            0,
            Math.min(1, (valleyNoise + 0.5) * 5.0)
          );

          // Eased in over the land's first 15 above the water rather than
          // switched on at 4.5: that cut left a cliff (up to 25 high) along
          // the coasts by the ranges, drawn as a bank too steep for the
          // buggy to climb. A mountain of more than 25 still rises out of
          // the water, eased in over 25-30.
          const protect = Math.max(
            landFactor,
            Math.min(1, Math.max(0, (totalContribution - 25) / 5))
          );
          if (protect > 0) {
            const mtnAdd = totalContribution * valleyFactor * protect;
            if (plateauBoost > 0) {
              const absorb = Math.min(plateauBoost, mtnAdd * 0.75);
              n -= absorb;
              plateauBoost -= absorb;
            }
            n += mtnAdd;
          }
        }
      }
    }

    // --- VOLCANO INJECTION (Volcano at 1W, 1S) ---
    const vX = -5000;
    const vZ = 5000;
    const dxV = origX - vX;
    const dzV = origZ - vZ;
    const distSqV = dxV * dxV + dzV * dzV;
    const vRadius = 1200; // Increased radius for check area

    if (distSqV < vRadius * vRadius * 4) {
      // Check wide area
      const distV = Math.sqrt(distSqV);

      // Add noise to the distance to make the shape irregular (domain warping)
      const warpNoise =
        simplex.noise3D(origNx * 0.0005, origZ * 0.0005, origNy * 0.0005) * 200;
      const warpedDistSq = Math.pow(distV + warpNoise, 2);

      // Main Peak (Gaussian) - Wider base (sigma = 700 instead of 500)
      let vHeight = 1400 * Math.exp(-warpedDistSq / (2 * 700 * 700));

      // Add ridged noise for the gullies/ridges on the sides
      // Based on angle from center to create vertical ridges
      const angle = Math.atan2(dzV, dxV);
      const ridgeNoise =
        1.0 -
        Math.abs(simplex.noise2D(Math.cos(angle) * 5, Math.sin(angle) * 5));

      // Apply ridges more strongly on the slopes (scaled with sigma)
      const slopeFactor =
        Math.exp(-warpedDistSq / (2 * 560 * 560)) *
        (1.0 - Math.exp(-warpedDistSq / (2 * 140 * 140)));
      vHeight += ridgeNoise * 150 * slopeFactor;

      // Crater Subtraction (Sharper Gaussian)
      const vCrater = 400 * Math.exp(-distSqV / (2 * 80 * 80));

      // Flatten the base terrain near the peak so the crater isn't tilted sideways.
      // This ensures the lava surface can sit level inside the rim.
      const flattenFactor = Math.exp(-distSqV / (2 * 120 * 120));
      n = _lerp(n, 0, flattenFactor);

      n += vHeight - vCrater;

      // Fix glitchy water by preventing extremely shallow shelves at the volcano base.
      if (n > WATER_LEVEL && n < WATER_LEVEL + 1.5) {
        n = WATER_LEVEL;
      }
    }

    // --- VALLEY LAKES (the lake district, west) ---
    // Floods the valley floors of the temperate west, so lakes take the shape
    // of the valleys: long lakes fingering between the hills and ranges, like
    // the English Lake District. Land up to a flood level goes under water
    // and the bank above it eases down to a gentle shore. The flood level
    // varies slowly, so there are lake-filled districts and dry ones. Runs
    // after the mountains and volcano (so the valleys are final) and before
    // the rivers and highway, which still carve their way through.
    if (origX < -3500 && origX > -48000) {
      const westIn = Math.min(1, (-origX - 3500) / 4000);
      const westOut = Math.min(1, (origX + 48000) / 6000);
      const absZ = Math.abs(origZ);
      const band = 1 - Math.min(1, Math.max(0, (absZ - 9000) / 4000));
      const district = simplex.noise3D(
        origNx * 0.00008 + 4100,
        origZ * 0.00008 + 4100,
        origNy * 0.00008 + 4100
      );
      const strength = Math.min(1, Math.max(0, (district + 0.15) / 0.5));
      const floodRise = 150 * westIn * westOut * band * strength;
      if (floodRise > 1) {
        const floodLevel = WATER_LEVEL + floodRise;
        const bank = 60;
        if (n < floodLevel) {
          n = WATER_LEVEL - (floodLevel - n) * 0.6;
        } else if (n < floodLevel + bank) {
          const t = (n - floodLevel) / bank;
          n = WATER_LEVEL + (n - WATER_LEVEL) * t * t * (3 - 2 * t);
        }
      }
    }

    // --- THE SWAMP / BAYOU BASIN ---
    // Settles the terrain into a flat, braided wetland hovering around
    // WATER_LEVEL: shallow backwater sloughs and pools interleaved with low
    // mudbanks and mossy hummocks. Road route checks (forRoad) see continuous
    // low ground above water so highways cross on causeways without breaking.
    if (swamp > 0 && biome > -0.08) {
      const landMask = smoothRamp(biome, -0.08, 0.05);
      let swampH = WATER_LEVEL + 2.5;
      if (!options.forRoad) {
        const ch1 = Math.abs(
          simplex.noise2D(origX * 0.0014 + 31.7, origZ * 0.0014 - 18.3)
        );
        const ch2 = Math.abs(
          simplex.noise2D(origX * 0.0029 - 53.1, origZ * 0.0029 + 41.9)
        );
        const hummock =
          simplex.noise2D(origX * 0.0009 + 11.4, origZ * 0.0009 + 67.2) * 2.4 +
          simplex.noise2D(origX * 0.0042 - 23.8, origZ * 0.0042 - 14.6) * 1.4;
        const slough = smoothRamp(ch1, 0.0, 0.22) * smoothRamp(ch2, 0.0, 0.18);
        swampH = WATER_LEVEL - 2.4 + slough * 5.2 + hummock;
      }
      n = _lerp(n, swampH, swamp * landMask);
    }

    // --- THE DESERT'S SALT PANS ---
    // The desert's inland lakes dry to salt pans (just above the water, dead
    // flat; terrain-gen.js colours them). Away from the sea (biome) the lake
    // floors rise to the pan, so where a lake reaches toward the coast it
    // keeps water at its seaward end, with a smooth shore between. Before
    // the rivers and highway, which still cut through. How dry wanders at
    // the scale of the lakes themselves, so the last lakes with water don't
    // all stop along one line of latitude.
    const desert = desertLowlandAt(origX, origZ, simplex);
    const dry = saltPanDry(origX, origZ, biome, simplex);
    if (dry > 0 && n < WATER_LEVEL + SALT_PAN_RISE) {
      n = _lerp(n, WATER_LEVEL + SALT_PAN_RISE, dry);
    }

    // --- RIVER CARVING LOGIC ---
    // Runs after all additive terrain passes (mountains, volcano) so it always wins.
    if (!options.ignoreRivers) {
      const channel = riverChannelAt(
        x,
        z,
        origX,
        simplex,
        terrainFrequency,
        xNx,
        xNy
      );
      let maxRiverFactor = channel.river;
      let maxTributaryFactor = channel.tributary;

      // Tributaries stop at the foot of mountains rather than cutting canyons.
      maxTributaryFactor *= 1 - Math.min(1, Math.max(0, (n - 250) / 200));
      maxRiverFactor = Math.max(maxRiverFactor, maxTributaryFactor);

      if (maxRiverFactor > 0 && n > WATER_LEVEL - 5) {
        // Carve down to well below wave troughs (WATER_LEVEL - 5), but never raise existing seabed
        const riverBed = WATER_LEVEL - 5;
        n = Math.min(n, _lerp(n, riverBed, maxRiverFactor));
      }
    }

    // --- THE GREAT PEAKS (peak-logic.js) ---
    // After the rivers, so none cuts through one: they end at its foot
    for (const p of worldPeaks()) n = raisePeak(n, origX, origZ, simplex, p);

    // --- HIGHWAY TRENCH CARVING LOGIC ---
    // GEOGRAPHIC GUARD: the north-south highways only exist on the West
    // Coast (X < 0), and the cross-country one only between ROAD_EW_WEST and
    // ROAD_EW_EAST, so no phantom road canyons are carved elsewhere.
    if (!options.ignoreRoads) {
      if (origX < 0) {
        // The closest north-south highway, found mathematically
        const highwayIndex = Math.min(
          ROAD_LAST,
          Math.max(0, Math.round((origX - ROAD_BASE_X) / ROAD_SPACING))
        );
        if (getRoadCenterX(origZ, highwayIndex) < 0) {
          n = carveRoadTrench(
            n,
            highwayIndex,
            origZ,
            origX,
            simplex,
            constants,
            _lerp
          );
        }
      }
      if (origX > ROAD_EW_WEST && origX < ROAD_EW_EAST) {
        n = carveRoadTrench(
          n,
          ROAD_EW,
          origX,
          origZ,
          simplex,
          constants,
          _lerp
        );
      }
      // The east coast highway, along its traced stretch
      if (eastRoadOffset(origX, origZ, 3600) < 3600) {
        n = carveRoadTrench(
          n,
          ROAD_EAST,
          origZ,
          origX,
          simplex,
          constants,
          _lerp
        );
      }
      // The coast ones, along their traced stretches
      for (const road of COAST_ROADS) {
        if (coastRoadOffset(road, origX, origZ, 3600) < 3600) {
          n = carveRoadTrench(n, road, origX, origZ, simplex, constants, _lerp);
        }
      }
    }

    // --- EASTERN ALIEN BIOME (the eastern land, from about 10 East) ---
    // Basalt honeycomb columns on swirling, domain-warped islands. It rises
    // out of the island sea along the outline's eastLand line (which
    // wanders, with bays and capes), out to the outline's east coast.
    const eastEdge =
      x > ALIEN_FROM ? eastLandLon(-z / 5000, simplex) * 5000 : Infinity;
    if (x > eastEdge) {
      const extremeFactor = Math.min(1.0, (x - eastEdge) / EAST_LAND_RISE);
      const ef = extremeFactor * extremeFactor * (3 - 2 * extremeFactor);

      // Basalt honeycomb: the land is hexagonal columns of different
      // heights, flat-topped, with sheer sides and ravines between them
      // (basaltAt). Whole columns are land or sea, so the swirling coasts
      // (eastLandBase) are stepped out of hexagons.
      const c = basaltAt(x, z, simplex, WATER_LEVEL);
      n = _lerp(n, c.h1 > 0 ? c.h : WATER_LEVEL - 10, ef);

      if (n < WATER_LEVEL - 10) n = WATER_LEVEL - 10;
    }
    // --- WESTERN ALIEN BIOME (from about 10 West, to the west coast) ---
    // Massive geometric stepped plateaus, jagged crystal spires, and deep
    // fractured chasms, from a wandering edge (westAlienEdge) out to the
    // continent's west coast
    // (Not for a highway's own samples, forRoad: it follows the land under
    // the spires, which are kept off it)
    else if (
      !options.forRoad &&
      x < -ALIEN_FROM &&
      x < westAlienEdge(z, simplex)
    ) {
      const extremeFactor = Math.min(
        1.0,
        (westAlienEdge(z, simplex) - x) / 15000
      );
      // Kept off the highways (out to WEST_ROAD_NEAR, back in full by
      // WEST_ROAD_FAR), so they run along drivable valleys instead of up
      // spires and across chasms
      const ef =
        extremeFactor *
        extremeFactor *
        (3 - 2 * extremeFactor) *
        roadClear(origX, origZ, WEST_ROAD_NEAR, WEST_ROAD_FAR);

      // 1. Stepped Plateaus (Terracing)
      // We quantize the terrain height to create flat tiers
      const terraceHeight = 120;
      let terracedN = Math.floor(n / terraceHeight) * terraceHeight;
      // Smooth the edges of the steps slightly
      const stepAlpha = Math.min(
        1,
        Math.max(0, (n % terraceHeight) / (terraceHeight * 0.1))
      );
      terracedN += stepAlpha * terraceHeight;

      n = _lerp(n, terracedN, ef * 0.8);

      // 2. Giant Crystalline Spires (High-frequency, sharp, tall)
      const spireNoise = simplex.noise3D(
        xNx * 0.0015,
        z * 0.0015,
        xNy * 0.0015
      );
      if (spireNoise > 0.5) {
        // Square the noise to make the peaks very narrow and sharp
        const spikeHeight = Math.pow((spireNoise - 0.5) * 2.0, 3) * 3000;
        n += spikeHeight * ef;
      }

      // 3. Endless Chasms (Deep, narrow fractures intersecting)
      const chasm1 = Math.abs(
        simplex.noise3D(xNx * 0.0008, z * 0.0008, xNy * 0.0008)
      );
      const chasm2 = Math.abs(
        simplex.noise3D(
          xNx * 0.0008 + 100,
          z * 0.0008 + 100,
          xNy * 0.0008 + 100
        )
      );
      const minChasm = Math.min(chasm1, chasm2);

      if (minChasm < 0.05) {
        const depth = Math.pow(1.0 - minChasm / 0.05, 3) * 800;
        n -= depth * ef;
      }

      if (n < WATER_LEVEL - 10) n = WATER_LEVEL - 10;
    }

    // --- THE GIANT MOUNTAINS (giant-logic.js) ---
    // After the eastern and western alien biomes so Stepped Rock rises cleanly
    // out of Xen's basalt archipelago and Glass Peak rises cleanly out of
    // Westworld's plateaus without random spires or chasms cutting their launch
    // cliffs or landing terraces.
    for (const g of worldGiants()) {
      n = raiseGiant(n, origX, origZ, simplex, g, WATER_LEVEL);
    }

    // Final water level clamp
    if (n < WATER_LEVEL - 10) {
      n = WATER_LEVEL - 10;
    }

    // --- THE CONTINENT'S COASTS ---
    // Across the outline the land gives way to coast (coastDetail), then
    // deep sea (before the ice shelf, which freezes that sea in the north)
    const coastPast = continentPastFar(origX, origZ, simplex);
    const landPast = coastLandPast;
    const coastIn = coastPast + COAST_BAND / 2 + COAST_BLEND;
    if (coastIn > 0) {
      const t = Math.min(1, (coastPast + COAST_BAND / 2) / COAST_BAND);
      let coastHeight = coastDetail(
        origX,
        origZ,
        Math.max(0, t),
        COAST_OUTLINE,
        simplex,
        WATER_LEVEL,
        40
      );
      // Open sea past the coast
      const deep = Math.min(1, (coastPast - COAST_BAND / 2) / 10000);
      if (deep > 0) coastHeight = _lerp(coastHeight, WATER_LEVEL - 10, deep);
      const b = Math.min(1, coastIn / COAST_BLEND);
      // The coast only cuts into the land, never raises any: where the
      // outline crosses open sea (the island sea), it stays sea
      let coastTarget = Math.min(n, coastHeight);
      // Drowned land on the south coast becomes a shallow shelf
      if (coastSouthness > 0 && n > WATER_LEVEL - 4) {
        const out = (coastPast - SOUTH_SHELF) / 2500;
        const shelf = coastSouthness * Math.max(0, Math.min(1, 1 - out));
        if (shelf > 0) {
          const floor = southShelfFloor(origX, origZ, simplex, WATER_LEVEL);
          coastTarget = _lerp(
            coastTarget,
            Math.max(coastTarget, Math.min(n, floor)),
            shelf * shelf * (3 - 2 * shelf)
          );
        }
      }
      // (a great or giant mountain there runs out into the sea instead)
      const fade =
        heartlandFade(origX, origZ) *
        (1 - Math.max(peaksHold(origX, origZ), giantsHold(origX, origZ)));
      n = _lerp(n, coastTarget, b * b * (3 - 2 * b) * fade);
      if (n < WATER_LEVEL - 10) n = WATER_LEVEL - 10;
    }

    // --- THE DESERT LOWLAND ---
    // Dune fields and lone mesas on the desert flats. After the coasts (whose
    // coastal terrain would otherwise replace them across the south), kept
    // off the rivers by the height gates and off the highway.
    if (desert > 0) {
      const road = roadClear(origX, origZ);
      const flats =
        Math.max(0, Math.min(1, (n - WATER_LEVEL - 2) / 10)) *
        Math.max(0, Math.min(1, (220 - n) / 80)) *
        road;
      if (flats > 0) {
        // Dune fields: the hills under them flatten out into a sand sea
        const dunes = duneAt(origX, origZ, simplex);
        if (dunes > 0 && n > WATER_LEVEL + 8) {
          const sea = _duneField * flats * desert;
          n = WATER_LEVEL + 8 + (n - WATER_LEVEL - 8) * (1 - 0.6 * sea);
        }
        n += dunes * flats * desert;
      }
      if (
        desert > 0.5 &&
        road > 0 &&
        n > WATER_LEVEL - 5 &&
        n < 260 &&
        mesaAt(origX, origZ, simplex)
      ) {
        n += _mesa.skirt * _mesa.skirtHeight * road;
        n = Math.max(n, _lerp(n, _mesa.top, _mesa.wall * road));
      }
    }

    // --- THE FAR NORTH'S OUTCROPS ---
    // From about 3 North, tors (steep rock knobs) break through the snow of
    // the low ground, in scattered districts (torAt; terrain-gen.js bares
    // their rock). After the coasts, like the desert's dunes, and kept off
    // the highway.
    const farNorth = smoothRamp(-origZ / 5000, 3, 4);
    if (farNorth > 0 && n > WATER_LEVEL + 3 && n < 260) {
      const tor = torAt(origX, origZ, simplex);
      if (tor > 0) {
        const land = Math.min(1, (n - WATER_LEVEL - 3) / 12);
        n += tor * farNorth * land * roadClear(origX, origZ);
      }
    }

    // --- SEA STACKS ---
    // Sea stacks stand in the water and on the beaches just off the shores
    // (seaStackAt). After the coasts, and kept off the highway and the
    // airfields.
    if (
      !options.forRoad &&
      !options.noStacks &&
      n < WATER_LEVEL + 4 &&
      farNorth < 1
    ) {
      const stack = seaStackAt(origX, origZ, simplex);
      if (
        stack > 0 &&
        stackNearLand(_stack, simplex, constants, lerp, options)
      ) {
        n = Math.max(
          n,
          WATER_LEVEL - 10 + (stack + 10) * roadClear(origX, origZ)
        );
      }
    }

    // --- THE CANYON ---
    // After the coasts, so it stands the same in every continent outline
    const canyon = canyonAt(origX, origZ, simplex, WATER_LEVEL);
    if (canyon) {
      // Outside its core, the plateau only builds on land, and the river's
      // channel only cuts
      const land = Math.max(0, Math.min(1, (n - WATER_LEVEL) / 15));
      const w = canyon.core ? canyon.weight : canyon.weight * land;
      // Where it would raise the land, not over the highways (it only cuts
      // there: they bridge the gorge)
      const raise = canyon.height < n ? 1 : roadClear(origX, origZ, 300, 1500);
      const target =
        canyon.height < n ? canyon.height : _lerp(n, canyon.height, w * raise);
      n = canyon.height < n ? _lerp(n, target, canyon.weight) : target;
    }

    // --- FROZEN NORTH ICE SHELF ---
    let isIceShelf = false;
    // Start freezing around 4°N (Z=-20000), fully frozen ~5000 units later
    const freezeBoundaryZ =
      -20000 + simplex.noise3D(xNx * 0.0002, z * 0.0002, xNy * 0.0002) * 2000;
    // Only the sea past the north coast freezes (seaIceAt), not the land's
    // lakes. Highways see it as sea (forRoad), so they end at the coast.
    if (
      !options.forRoad &&
      z < freezeBoundaryZ &&
      coastPast > 0 &&
      seaIceAt(origX, origZ, coastPast, simplex)
    ) {
      const freezeFactor = Math.min(1, (freezeBoundaryZ - z) / 3000);
      if (freezeFactor > 0) {
        const iceEdgeRaw = simplex.noise3D(
          xNx * 0.0005,
          z * 0.0005,
          xNy * 0.0005
        );
        // Create an ice shelf that is strictly above water (WATER_LEVEL + 3 to WATER_LEVEL + 7)
        const targetIceLevel = WATER_LEVEL + 3 + Math.abs(iceEdgeRaw) * 4;

        // Instead of lerping the height (which creates a gentle slope that z-fights with waves),
        // we use a noise threshold to create an organic, sharp ice cliff.
        // We use a low-frequency noise (0.0005) so the boundary doesn't alias/flicker on low-LOD chunks.
        const edgeNoise = iceEdgeRaw * 0.5 + 0.5; // 0 to 1

        if (freezeFactor > edgeNoise) {
          if (n < targetIceLevel) {
            n = targetIceLevel;
            isIceShelf = true;

            // Arctic pack ice terrain relief: pressure ridges, hummocks, and sastrugi
            // Gives the vast frozen northern shelf natural texture and height variation instead of being flat
            const hummock =
              Math.abs(
                simplex.noise3D(xNx * 0.0012, z * 0.0012, xNy * 0.0012)
              ) * 6.0;
            const ridgeRaw = simplex.noise3D(
              xNx * 0.0028 + 314,
              z * 0.0028 + 159,
              xNy * 0.0028 + 314
            );
            const pressureRidge =
              Math.pow(
                Math.max(0, 1.0 - Math.abs(ridgeRaw) - 0.25) / 0.75,
                1.4
              ) * 14.0;
            const sastrugi =
              simplex.noise3D(xNx * 0.006, z * 0.006, xNy * 0.006) * 2.0;

            n += (hummock + pressureRidge + sastrugi) * freezeFactor;
          }
        }
      }
    }

    // East coast beach widening: stretch the slope near the water level to create wider beaches on the continent's coast
    // Restrict to the main continental coastline (x <= 8000, biome >= -0.2) and bypass if ice shelf
    if (
      !isIceShelf &&
      x <= 8000 &&
      biome >= -0.2 &&
      eastCoastFactor > 0 &&
      n > WATER_LEVEL &&
      n < WATER_LEVEL + 15.0
    ) {
      const t = (n - WATER_LEVEL) / 15.0;
      const easedT = Math.pow(t, 1.3);
      n = WATER_LEVEL + easedT * 15.0;
    }

    // Shoreline steepening removed

    // Montauk lighthouse island at chunk 5,2 (world 7500, 3000): raise the
    // terrain to at least WATER_LEVEL + 20 in the center, with an irregular edge.
    // Uses the unwarped coordinates (x and z are domain-warped above).
    const islandDx = origX - 7500;
    const islandDz = origZ - 3000;
    const islandDistSq = islandDx * islandDx + islandDz * islandDz;
    const islandRadius = 400;
    if (islandDistSq < islandRadius * islandRadius) {
      const factor = 1.0 - Math.sqrt(islandDistSq) / islandRadius;
      const sFactor = factor * factor * (3 - 2 * factor); // Smoothstep
      const noise = simplex.noise2D(origX * 0.002, origZ * 0.002) * 0.5 + 0.5; // [0, 1]
      const irregularFactor = sFactor * (0.7 + noise * 0.3);
      n = Math.max(n, WATER_LEVEL + 20 * irregularFactor);
    }

    // Frozen lakes and rivers: north of about 4.4 North (wandering a little),
    // the land's lakes and rivers freeze over, a flat sheet of ice just
    // above the water (terrain-gen.js colours it as ice). Toward open water
    // the ice slopes down under it, so the edge is a smooth, ragged line
    // rather than a step on the terrain grid. Highways still see the water,
    // so their bridges stay.
    if (!options.forRoad && n < WATER_LEVEL + LAKE_ICE_RISE) {
      const lat =
        -origZ / 5000 +
        regionWobble(origX, origZ, simplex, 5) * 0.3 +
        simplex.noise2D(origX * 0.0008 - 21, origZ * 0.0008 + 44) * 0.12;
      const inland =
        (simplex.noise2D(origX * 0.002 + 5, origZ * 0.002) - 0.2) * 800 -
        coastPast;
      let ice = smoothRamp(lat, 4.4, 4.45) * smoothRamp(inland, 0, 250);
      // Out in the island sea it isn't one sheet with a straight edge but
      // drift ice: floes that grow larger and closer heading north
      // (and in the channels between the eastern land's columns, which are
      // sea too). Past the outline it fades out, into the open lane along
      // the north coast (seaIceAt).
      const sea = Math.max(
        smoothRamp(landPast, 0.15, 0.6),
        smoothRamp(origX / 5000 - eastLandLon(-origZ / 5000, simplex), -1, -0.5)
      );
      if (sea > 0) {
        const drift =
          islandSeaIceAt(origX, origZ, lat, simplex) *
          (1 - smoothRamp(coastPast, -2500, 1500));
        ice = _lerp(ice, drift, sea);
      }
      if (ice > 0) n = _lerp(n, WATER_LEVEL + LAKE_ICE_RISE, ice);
    }

    // The falls: after the rivers and the island passes, so nothing cuts
    // into the cuesta headland
    n = fallsAt(origX, origZ, simplex, WATER_LEVEL, n);

    // The pyramids on their plaza (after the rivers, so none run through)
    if (pyramidAt(origX, origZ, simplex, constants, _lerp)) {
      // Ground below the water (or just above it, eased) takes the tighter
      // wet reach, so the plaza doesn't build out into the sea
      const wet = smoothRamp(n, WATER_LEVEL + 25, WATER_LEVEL - 2);
      n = _lerp(
        n,
        _pyramid.base,
        _lerp(_pyramid.plaza, Math.min(_pyramid.plaza, _pyramid.plazaWet), wet)
      );
      n = Math.max(n, _pyramid.base + _pyramid.stone);
    }

    // The dragon skeleton's wind-scoured hollow in the northern tundra
    if (dragonAt(origX, origZ, simplex, constants, _lerp)) {
      n = _lerp(n, _dragon.base, _dragon.bed);
    }

    // Airports: the ground inside each airfield is flat at its field height,
    // easing into the surrounding land over AIRPORT_FALLOFF (an island
    // where the field is over water, a plateau where it cuts into hills).
    // Last, so no other pass undoes it.
    // Before them, the slip roads at the highway crossings, cut and filled
    // to their height (not for the highways' own samples, forRoad)
    if (!options.ignoreRoads && !options.forRoad && !options.ignoreSlipRoads) {
      n = carveSlipRoads(n, origX, origZ, simplex, constants, _lerp);
    }
    if (!options.ignoreAirports) {
      // First their access roads, at their own height across the falloff
      // and on to the highway, in a cutting or on an embankment with sides
      // as wide as it is deep. Not for the highway's own samples (forRoad):
      // its height where the road meets it is where the road ends up.
      if (!options.forRoad) {
        for (let i = 0; i < ACCESS_ROADS.length; i++) {
          const r = ACCESS_ROADS[i];
          const dist = accessRoadDistance(r, origX, origZ);
          if (dist < ACCESS_ROAD_CORE + ACCESS_ROAD_MAX_WALL) {
            const ends = accessRoadEnds(i, simplex, constants, _lerp);
            if (ends && ends.built) {
              const wall = accessRoadWall(r, ends, origX);
              const k =
                1 - smoothRamp(dist, ACCESS_ROAD_CORE, ACCESS_ROAD_CORE + wall);
              if (k > 0) n = _lerp(n, accessRoadGround(r, ends, origX), k);
            }
          }
        }
      }
      for (let i = 0; i < AIRPORTS.length; i++) {
        const a = AIRPORTS[i];
        if (Math.abs(origX - a.x) > 3600 || Math.abs(origZ - a.z) > 3600) {
          continue;
        }
        const dist = airportDistance(a, origX, origZ);
        const h = airportFieldHeight(i, simplex, constants, _lerp);
        if (h !== null) {
          if (dist < AIRPORT_FALLOFF) {
            const t = 1 - dist / AIRPORT_FALLOFF;
            n = _lerp(n, h, t * t * (3 - 2 * t));
          }
          // Clearance corridors extending past the runway ends
          const {u, v} = airportLocal(a, origX, origZ);
          const absU = Math.abs(u);
          if (
            absU > RUNWAY_LENGTH / 2 &&
            absU < RUNWAY_LENGTH / 2 + CORRIDOR_LENGTH
          ) {
            const d = absU - RUNWAY_LENGTH / 2;
            const ceiling = h + d * CORRIDOR_SLOPE;
            if (n > ceiling) {
              const halfWidth = CORRIDOR_BASE_WIDTH + d * CORRIDOR_EXPANSION;
              const absV = Math.abs(v);
              if (absV < halfWidth + CORRIDOR_FALLOFF) {
                const latFactor =
                  1 - smoothRamp(absV, halfWidth, halfWidth + CORRIDOR_FALLOFF);
                const longFactor =
                  1 - smoothRamp(d, CORRIDOR_LENGTH - 500, CORRIDOR_LENGTH);
                n -= (n - ceiling) * latFactor * longFactor;
              }
            }
          }
        }
      }
    }

    // The Christmas village's level ground beside Spruce Field, in the season
    if (xmasAt(origX, origZ, simplex, constants, _lerp)) {
      n = _lerp(n, _xmas.base, _xmas.bed);
    }

    // The alien portals' level stone beds in Xen and Westworld
    if (portalAt(origX, origZ, simplex, constants, _lerp)) {
      n = _lerp(n, _portal.base, _portal.bed);
    }

    // The market towns' level civic plazas and Midway fairground green
    if (!options.forRoad && !options.ignoreRoads && !options.ignoreAirports) {
      n = applyTownPlazaBed(n, origX, origZ, simplex, constants, _lerp);
    }

    // The coast railway's cuttings and embankments
    if (
      !options.forRoad &&
      !options.ignoreRoads &&
      !options.ignoreAirports &&
      origX > -5000 &&
      origX < 6500 &&
      origZ > -16700 &&
      origZ < 2300
    ) {
      const rail = railLine();
      if (rail) n = carveRail(rail, n, origX, origZ);
    }

    // The shelf of the ski run round a mountain
    if (!options.forRoad && !options.ignoreRoads && !options.ignoreAirports) {
      const lift = roundNearby(origX, origZ);
      if (lift) {
        n = carveRound(lift, n, origX, origZ);
        n = carveBranches(lift, n, origX, origZ);
      }
    }

    // The race tracks' cuttings and embankments
    if (!options.forRoad && !options.ignoreRoads && !options.ignoreAirports) {
      const track = raceTrackNear(origX, origZ);
      if (track) n = carveTrack(track, n, origX, origZ);
    }
    // The golf island, there whatever the day's sea has in it
    if (GOLF_ON && nearIsland(origX, origZ)) n = withIsland(n, origX, origZ);
    if (!options.forRoad && !options.ignoreRoads && !options.ignoreAirports) {
      for (const hole of golfNear(origX, origZ)) {
        n = carveHole(hole, n, origX, origZ);
      }
    }

    return n;
  }

  // --- EXPORTS ---
  exports.customMap = null;
  exports.WORLD_SEED = WORLD_SEED;
  exports.seasonOf = seasonOf;
  exports.resolveSeason = resolveSeason;
  exports.XMAS_PHASES = XMAS_PHASES;
  // 'setup', 'full' or null, and the day of the month for the Advent ramp.
  // Workers get the main thread's with each chunk job.
  exports.XMAS = SEASON.xmas;
  exports.XMAS_DAY = SEASON.day;
  exports.PLANE_TYPES = PLANE_TYPES;
  exports.normalizePlaneType = normalizePlaneType;
  exports.mulberry32 = mulberry32;
  exports.FALLS_X = FALLS_X;
  exports.SPAWN_YAW = SPAWN_YAW;
  exports.spawnYaw = spawnYaw;
  exports.CANYON_PATH = CANYON_PATH;
  exports.canyonRockAt = canyonRockAt;
  exports.PYRAMIDS = PYRAMIDS;
  exports.PYRAMID_SLOPE = PYRAMID_SLOPE;
  exports.desertLowlandAt = desertLowlandAt;
  exports.roadWeatherAt = roadWeatherAt;
  exports.roadDirtAt = roadDirtAt;
  exports.pyramidSite = pyramidSite;
  // How high the pyramids' stone stands above their plaza at (x, z), 0 off
  // them (terrain-gen.js colours it)
  exports.pyramidStoneAt = (x, z, simplex, constants) =>
    pyramidAt(x, z, simplex, constants) ? _pyramid.stone : 0;
  // How far (x, z) is outside the nearest pyramid's base, 0 on one and
  // Infinity away from them (terrain-gen.js keeps props off them)
  exports.pyramidFootAt = (x, z, simplex, constants) => {
    if (!pyramidAt(x, z, simplex, constants)) return Infinity;
    const site = pyramidSite(simplex, constants || {});
    return pyramidFootDistance(x - site.x, z - site.z);
  };
  exports.dragonSite = dragonSite;
  exports.xmasVillageSite = xmasVillageSite;
  exports.XMAS_BED = XMAS_BED;
  // How far (x, z) is from the Christmas village's middle, this season
  // (Infinity out of season, or beyond its ground)
  exports.xmasVillageDistance = (x, z, simplex, constants) =>
    xmasAt(x, z, simplex, constants) ? _xmas.r : Infinity;
  exports.dragonBedAt = (x, z, simplex, constants) =>
    dragonAt(x, z, simplex, constants) ? _dragon.bed : 0;
  exports.dragonFootAt = (x, z, simplex, constants) => {
    if (!dragonAt(x, z, simplex, constants)) return Infinity;
    const site = dragonSite(simplex, constants || {});
    return Math.max(0, Math.hypot(x - site.x, z - site.z) - DRAGON_BED);
  };
  exports.PORTAL_SCALE = PORTAL_SCALE;
  exports.portalSites = portalSites;
  exports.portalFootAt = (x, z, simplex, constants) =>
    portalAt(x, z, simplex, constants)
      ? Math.max(0, _portal.r - PORTAL_BED)
      : Infinity;
  exports.checkPortalCrossing = checkPortalCrossing;
  exports.CANYON_TIER_HEIGHT = CANYON_TIER_HEIGHT;
  exports.FALLS_Z = FALLS_Z;
  exports.FALLS_LIP_Z = FALLS_LIP_Z;
  exports.FALLS_POND = FALLS_POND;
  exports.fallsValleyX = fallsValleyX;
  exports.fallsSiteAt = fallsSiteAt;
  exports.chunkRng = chunkRng;
  exports.giantSwampOak = giantSwampOak;
  exports.PLANE_LIVERIES = PLANE_LIVERIES;
  exports.PLANE_COLORS = PLANE_COLORS;
  exports.LIVERY_NAMES = LIVERY_NAMES;
  exports.resolveLiveryIndex = resolveLiveryIndex;
  exports.savedLiveryColor = savedLiveryColor;
  exports.getLiveryByColor = getLiveryByColor;
  exports.getPlaneAccentColor = getPlaneAccentColor;
  exports.getPlaneBodyColor = getPlaneBodyColor;
  exports.getPlanePinstripeColor = getPlanePinstripeColor;
  exports.getPlanePaintColor = getPlanePaintColor;
  exports.getJetColors = getJetColors;
  exports.getCarColors = getCarColors;
  exports.getPlaneColor = getPlaneColor;
  exports.computeTimeOfDay = computeTimeOfDay;
  exports.secondsInCycleForTimeOfDay = secondsInCycleForTimeOfDay;
  exports.computeInputPosition = computeInputPosition;
  exports.computeHeadingDirection = computeHeadingDirection;

  // --- DAILY SCENIC SPAWN ---
  // First-time players always start at (0, 445.5, 0) in the heartland valley
  // with the Falls off the right wing. Returning players (once
  // chill_flight_played_before is set, and when no URL coordinates or custom
  // island override the start) rotate through eight scenic corridors across
  // the continent, one per calendar day from WORLD_SEED.
  const SCENIC_SPAWNS = [
    'Falls',
    'Volcano',
    'Lighthouse',
    'Canyon',
    'Pyramids',
    'Skeleton',
    'Swamp',
    'Rock Arch',
  ];

  function dailySpawnIndex(seed, count = SCENIC_SPAWNS.length) {
    if (Number.isInteger(seed) && seed >= 10000101 && seed <= 99991231) {
      const y = Math.floor(seed / 10000);
      const m = Math.floor(seed / 100) % 100;
      const d = seed % 100;
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        const days = Math.floor(Date.UTC(y, m - 1, d) / 86400000);
        return ((days % count) + count) % count;
      }
    }
    const n = Number.isFinite(seed) ? Math.trunc(seed) : 0;
    return ((n % count) + count) % count;
  }

  function corridorAltitude(
    x,
    z,
    yaw,
    clearance,
    minY,
    simplex,
    constants,
    maxD = 4500
  ) {
    const water = (constants && constants.WATER_LEVEL) || 40;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    let highest = water;
    for (let d = -200; d <= maxD; d += 100) {
      for (const side of [-120, 0, 120]) {
        const px = x + fx * d - fz * side;
        const pz = z + fz * d + fx * side;
        const h = Math.max(water, getElevation(px, pz, simplex, constants));
        if (h > highest) highest = h;
      }
    }
    return Math.max(minY, Math.round(highest + clearance));
  }

  function scenicSpawnAt(nameOrIndex, simplex, constants = {}) {
    const deg = (d) => (d * Math.PI) / 180;
    const name =
      typeof nameOrIndex === 'number'
        ? SCENIC_SPAWNS[
            ((Math.trunc(nameOrIndex) % SCENIC_SPAWNS.length) +
              SCENIC_SPAWNS.length) %
              SCENIC_SPAWNS.length
          ]
        : SCENIC_SPAWNS.includes(nameOrIndex)
          ? nameOrIndex
          : 'Falls';
    if (name === 'Falls' || !simplex) {
      return {name: 'Falls', x: 0, y: 445.5, z: 0, yaw: SPAWN_YAW};
    }
    let x = 0;
    let z = 0;
    let yaw = SPAWN_YAW;
    let clearance = 180;
    let minY = 320;
    let maxD = 4500;
    if (name === 'Volcano') {
      x = -2200;
      z = 2200;
      yaw = Math.atan2(2800, -2800) + deg(24);
      clearance = 220;
      minY = 460;
    } else if (name === 'Lighthouse') {
      x = 8400;
      z = 5200;
      yaw = Math.atan2(900, 2200) - deg(10);
      clearance = 180;
      minY = 280;
    } else if (name === 'Canyon') {
      x = 3200;
      z = 17500;
      yaw = Math.atan2(1200, -4500);
      clearance = 180;
      minY = 420;
    } else if (name === 'Pyramids') {
      const pyr = pyramidSite(simplex, constants);
      if (!pyr) return {name: 'Falls', x: 0, y: 445.5, z: 0, yaw: SPAWN_YAW};
      x = pyr.x + 1800;
      z = pyr.z + 2800;
      yaw = Math.atan2(2450, 2070);
      clearance = 180;
      minY = 320;
    } else if (name === 'Skeleton') {
      const drg = dragonSite(simplex, constants);
      if (!drg) return {name: 'Falls', x: 0, y: 445.5, z: 0, yaw: SPAWN_YAW};
      let bestAngle = Math.PI * 0.25;
      let bestOccluder = Infinity;
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI * 2) / 16;
        const dx = Math.cos(a);
        const dz = Math.sin(a);
        let maxBetween = -Infinity;
        for (let r = 200; r <= 1100; r += 100) {
          const h = getElevation(
            drg.x + dx * r,
            drg.z + dz * r,
            simplex,
            constants
          );
          if (h > maxBetween) maxBetween = h;
        }
        if (maxBetween < bestOccluder) {
          bestOccluder = maxBetween;
          bestAngle = a;
        }
      }
      x = Math.round(drg.x + Math.cos(bestAngle) * 900);
      z = Math.round(drg.z + Math.sin(bestAngle) * 900);
      yaw = Math.atan2(x - drg.x, z - drg.z) + deg(15);
      clearance = 125;
      minY = 180;
      maxD = 2200;
    } else if (name === 'Swamp') {
      const oak = giantSwampOak();
      x = Math.round(oak.x + 1600);
      z = Math.round(oak.z + 600);
      yaw = Math.atan2(1600, 600) + deg(8);
      clearance = 170;
      minY = 240;
    } else if (name === 'Rock Arch') {
      const archZ = exports.WORLD_SEED
        ? mulberry32(exports.WORLD_SEED)() * 10000 - 5000
        : 0;
      x = 2100;
      z = Math.round(archZ + 2000);
      yaw = Math.atan2(-900, 2000) - deg(12);
      clearance = 180;
      minY = 360;
    }
    const y = corridorAltitude(
      x,
      z,
      yaw,
      clearance,
      minY,
      simplex,
      constants,
      maxD
    );
    return {name, x, y, z, yaw};
  }

  function hasUrlPlacement() {
    return (
      START_FREE_CAM ||
      HAS_CAM_PLACEMENT ||
      (START_ISLAND_TYPE && START_ISLAND_TYPE !== 'auto') ||
      (exports.FORCE_ISLAND_TYPE && exports.FORCE_ISLAND_TYPE !== 'auto') ||
      Boolean(exports.customMap) ||
      [
        parsedLat,
        parsedLon,
        validAlt,
        START_X,
        START_Y,
        START_Z,
        START_HEADING,
      ].some((v) => v !== null && v !== undefined && !Number.isNaN(v))
    );
  }

  // Read before audio.js sets chill_flight_played_before on first load
  let PLAYED_BEFORE = false;
  try {
    PLAYED_BEFORE =
      typeof localStorage !== 'undefined' &&
      localStorage.getItem('chill_flight_played_before') === 'true';
  } catch {
    /* storage blocked */
  }

  function dailySpawn(
    simplex,
    constants = {},
    {playedBefore = exports.PLAYED_BEFORE, seed = exports.WORLD_SEED} = {}
  ) {
    const track =
      START_ON_TRACK &&
      !hasUrlPlacement() &&
      raceTracks().find((t) => t.region === START_ON_TRACK - 1);
    if (track) {
      // On the grid, or in a plane, low over it
      const {x, y, z, yaw} = trackGrid(track);
      const up = START_PLANE === 'buggy' ? 0 : 250;
      return {name: track.name, x, y: y + up, z, yaw};
    }
    if (!playedBefore || hasUrlPlacement()) {
      return {name: 'Falls', x: 0, y: 445.5, z: 0, yaw: spawnYaw()};
    }
    const idx = dailySpawnIndex(seed, SCENIC_SPAWNS.length);
    return scenicSpawnAt(idx, simplex, constants);
  }

  exports.PLAYED_BEFORE = PLAYED_BEFORE;
  exports.SCENIC_SPAWNS = SCENIC_SPAWNS;
  exports.dailySpawnIndex = dailySpawnIndex;
  exports.scenicSpawnAt = scenicSpawnAt;
  exports.dailySpawn = dailySpawn;
  // --- RIVER CENTER ---
  // Returns the absolute Z coordinate of the center of the river at a given X.
  // Updated to take Z and return the center of the nearest river.
  function getRiverCenterZ(x, z, simplex, latIndex = null) {
    const latScale = 5000;
    const l = latIndex !== null ? latIndex : Math.round(z / latScale);
    let baseRiverZ = l * latScale;

    const noiseOffset = l * 12.34;
    const angle = (x / MAP_WIDTH) * Math.PI * 2;
    const nx = Math.cos(angle) * wrapRadius;
    const ny = Math.sin(angle) * wrapRadius;

    // Macro-meander: Massive, slow north/south shifting to break horizontal lines
    // Frequency 0.00002 means a wavelength of 50,000 units. Very smooth.
    const macroMeander =
      simplex.noise3D(nx * 0.00002, noiseOffset + 50, ny * 0.00002) * 5000;
    baseRiverZ += macroMeander;

    // Squiggle intensity factor: Changes slowly over 20,000 units
    const squiggleFactor =
      (simplex.noise3D(nx * 0.00005, noiseOffset + 100, ny * 0.00005) + 1) *
      0.5; // [0, 1]

    if (l === 0) {
      // Equator river (massive main river)
      const freq1 = 0.0001;
      const amp1 = 1500 + squiggleFactor * 2500; // Large sweeping curves

      const freq2 = 0.0002;
      const amp2 = 500 + squiggleFactor * 800; // Medium detail

      return (
        baseRiverZ +
        simplex.noise3D(nx * freq1, 0, ny * freq1) * amp1 +
        simplex.noise3D(nx * freq2, 100, ny * freq2) * amp2
      );
    } else {
      // Additional rivers
      const freq1 = 0.00015;
      const amp1 = 1000 + squiggleFactor * 2000;

      const freq2 = 0.0003;
      const amp2 = 300 + squiggleFactor * 600;

      return (
        baseRiverZ +
        simplex.noise3D(nx * freq1, noiseOffset, ny * freq1) * amp1 +
        simplex.noise3D(nx * freq2, noiseOffset + 50, ny * freq2) * amp2
      );
    }
  }

  // --- ANGLE INTERPOLATION ---
  function lerpAngle(a, b, t) {
    let diff = (b - a) % (Math.PI * 2);
    if (diff < -Math.PI) diff += Math.PI * 2;
    if (diff > Math.PI) diff -= Math.PI * 2;
    return a + diff * t;
  }

  // --- WEST COAST HIGHWAY ---
  // Returns the X coordinate of the road center for a given Z position.
  // The road winds along the west coast using layered simplex noise.
  const ROAD_BASE_X = -5000; // Base X position (center of 0.5W and 1.5W)
  const ROAD_SPACING = -10000; // 2 degrees West
  // The westmost highway (n = 7, 15W). Past it the west coast breaks up into
  // archipelago and open ocean, where a highway would be a bridge to nowhere.
  const ROAD_LAST = 7;
  // Highways bridge water up to this long between land along them, so they
  // cross lakes and inlets but end at an open-sea coast (highwayRunsAt)
  const ROAD_MAX_BRIDGE = 6000;
  // and skip stretches with less land than this, so a few islets out at sea
  // don't get a road of their own
  const ROAD_MIN_LAND = 3000;
  const ROAD_WIDTH = 30; // Half-width of the paved road surface
  const ROAD_SHOULDER = 10; // Width of the shoulder/blend zone on each side

  // Highways always follow the default world noise, even when getElevation()
  // is given another noise instance (e.g. the map export page's custom seed).
  // noise.js registers it via setRoadNoise() when it loads, since it can't be
  // imported here without a cycle.
  let roadNoise = null;
  exports.setRoadNoise = (noise) => {
    roadNoise = noise;
  };

  const PEAK_AVOID = 5600; // units north and south of a great peak
  function getRoadSweepOffset(z, n = 0) {
    const {sweepAt, sweep} = memoFor(roadNoise);
    const slot =
      (n % SWEEP_ROADS) * SWEEP_SLOTS +
      (Math.floor(z * 0.04) & (SWEEP_SLOTS - 1));
    if (sweepAt[slot] !== z) {
      sweep[slot] = roadSweepAt(z, n);
      sweepAt[slot] = z;
    }
    return sweep[slot];
  }
  function roadSweepAt(z, n) {
    // --- VOLCANO AVOIDANCE (CONTINUOUS DOMAIN WARPING) ---
    // The volcano is located exactly at X = -5000, Z = 5000.
    // Instead of a radial repulsion field (which creates a massive teleportation discontinuity if the road crosses X=-5000),
    // we smoothly warp the base sweep noise to steer the road predictably East (X = -2500) as it approaches Z = 5000.
    const VOLCANO_Z = 5000;
    const AVOID_Z_RADIUS = 3000; // Start veering 3000 units north/south of the volcano

    // Offset Z significantly based on highway index 'n' to ensure each highway is totally unique
    const zNoise = z + n * 99999;

    let baseSweep = roadNoise.noise2D(zNoise * 0.0001, 777);
    let detailAmplitude = 500;

    // Only apply volcano avoidance to highway n = 0
    if (n === 0) {
      const distZ = Math.abs(z - VOLCANO_Z);
      if (distZ < AVOID_Z_RADIUS) {
        const t = 1.0 - distZ / AVOID_Z_RADIUS;
        const avoidFactor = t * t * (3 - 2 * t); // Smoothstep

        // Force the base sweep towards +1.0 (East) using the smooth factor
        baseSweep = (1 - avoidFactor) * baseSweep + avoidFactor * 1.0;

        // Suppress medium wobbles near the volcano so they don't accidentally swing the road back in
        detailAmplitude = (1 - avoidFactor) * 500 + avoidFactor * 100;
      }
    }

    // The great peaks (peak-logic.js) stand between highways 0 and 1, 1 and
    // 2, and 2 and 3: those swing wide of them the same way, each to the west
    // but for highway 0
    if (n < 4) {
      let avoid = 0;
      const all = worldPeaks();
      for (const p of [all[n - 1], all[n]]) {
        const t = p ? 1 - Math.abs(z - p.Z) / PEAK_AVOID : 0;
        if (t > 0) avoid = Math.max(avoid, smoothRamp(t, 0, 0.5));
      }
      baseSweep += ((n === 0 ? 0.6 : -0.9) - baseSweep) * avoid;
      detailAmplitude += (150 - detailAmplitude) * avoid;
    }

    // The giant mountains (giant-logic.js) Table Mountain (between highways 3
    // and 4) and Glass Peak (between highways 6 and 7): the bordering
    // highways swing smoothly outward around each massif
    if (n === 3 || n === 4 || n === 6 || n === 7) {
      for (const g of worldGiants()) {
        if (!g.HIGHWAYS) continue;
        const [eastN, westN] = g.HIGHWAYS;
        if (n !== eastN && n !== westN) continue;
        const t = 1 - Math.abs(z - g.Z) / PEAK_AVOID;
        if (t > 0) {
          const avoid = smoothRamp(t, 0, 0.5);
          const dir = n === eastN ? 0.85 : -0.85;
          baseSweep += (dir - baseSweep) * avoid;
          detailAmplitude += (150 - detailAmplitude) * avoid;
        }
      }
    }

    // Layer 1: Large sweeping curves
    // Amplified to 2500 so it swings +/- 2500
    const sweep = baseSweep * 2500;

    // Layer 2: Medium detail curves (wavelength ~3,000 units)
    const detail = roadNoise.noise2D(zNoise * 0.0003, 888) * detailAmplitude;

    // Layer 3: Small wobbles (wavelength ~1,000 units)
    const wobble = roadNoise.noise2D(zNoise * 0.001, 999) * 100;

    return sweep + detail + wobble;
  }

  function getRoadCenterX(z, n = 0) {
    if (n === ROAD_EAST) return eastRoadX(z);
    const x = ROAD_BASE_X + n * ROAD_SPACING + getRoadSweepOffset(z, n);
    // Past an airport's access road, the highway runs straight north-south
    // through the road's end, bending back to its own course further out
    for (let i = 0; i < ACCESS_ROADS.length; i++) {
      const r = ACCESS_ROADS[i];
      if (r.n !== n) continue;
      const dz = Math.abs(z - r.z);
      if (dz < ACCESS_ROAD_STRAIGHT + ACCESS_ROAD_BEND) {
        const t = smoothRamp(
          dz,
          ACCESS_ROAD_STRAIGHT,
          ACCESS_ROAD_STRAIGHT + ACCESS_ROAD_BEND
        );
        return r.x1 + (x - r.x1) * t;
      }
    }
    return x;
  }

  // --- THE CROSS-COUNTRY HIGHWAY ---
  // Highway ROAD_EW runs east-west across the continent, crossing all the
  // north-south ones: the same winding course as theirs with x and z
  // swapped, about ROAD_EW_BASE_Z (0.3° S), between ROAD_EW_WEST and
  // ROAD_EW_EAST, where it meets Meadow Field's access road (where it runs
  // inside that is up to highwayRunsAt)
  const ROAD_EW = ROAD_LAST + 1;
  const ROAD_EW_BASE_Z = 1500;
  const ROAD_EW_WEST = ROAD_BASE_X + ROAD_LAST * ROAD_SPACING - 5000;

  // Places the road keeps clear of: the volcano (X -5000, Z 5000) and the
  // airports near its line. Within 2,500 units (in x) of one, the road keeps
  // at least `clear` north or south of it (whichever side its line is on),
  // easing in from 7,000 units out rather than turning sharply.
  const ROAD_EW_OBSTACLES = [
    {x: -5000, z: 5000, clear: 2700},
    ...AIRPORTS.filter(
      (a) => !a.crossCountry && Math.abs(a.z - ROAD_EW_BASE_Z) < 6000
    ).map((a) => ({x: a.x, z: a.z, clear: 1300})),
  ];

  function getRoadCenterZ(x) {
    let z = ROAD_EW_BASE_Z + getRoadSweepOffset(x, ROAD_EW);
    for (const o of ROAD_EW_OBSTACLES) {
      const near = 1 - smoothRamp(Math.abs(x - o.x), 2500, 7000);
      if (near === 0) continue;
      // How far past the limit, smoothed so the bend has no corner
      const side = o.z > ROAD_EW_BASE_Z ? 1 : -1;
      const over = (z - o.z) * side + o.clear;
      const excess = 0.5 * (over + Math.sqrt(over * over + 500 * 500));
      z -= excess * near * side;
    }
    // Toward its east end it runs straight into Meadow Field's access road,
    // the way the north-south ones run past theirs
    const t = smoothRamp(
      ROAD_EW_EAST - x,
      ACCESS_ROAD_STRAIGHT,
      ACCESS_ROAD_STRAIGHT + ACCESS_ROAD_BEND
    );
    return MEADOW_ROAD.z + (z - MEADOW_ROAD.z) * t;
  }

  // --- THE EAST COAST HIGHWAY ---
  // Highway ROAD_EAST runs north-south down the main continent's east coast
  // (around 1 East), a little inland of the shore. Unlike the others its
  // line isn't laid out from noise: it's traced from the land itself, once
  // per world. Every EAST.STEP of z it finds the coast (the last land
  // looking east before EAST.OPEN of open water, so it doesn't hop out
  // along the islands), takes a low percentile of the coast within
  // EAST.WINDOW (so a stray inlet or headland doesn't swing it), keeps
  // EAST.INSET inland of that and smooths it.
  // Short gaps with no coast (bays) are bridged across; the longest run
  // that's left is the road (where it runs inside that is
  // up to highwayRunsAt, as for the others).
  const ROAD_EAST = ROAD_EW + 1;
  const EAST = {
    STEP: 500,
    SCAN: 250, // Between the samples looking east for the coast
    OPEN: 2500,
    INSET: 2000,
    PERCENTILE: 0.25,
    WINDOW: 4000,
    GAP: 4000, // Gaps in the coast up to this long are bridged
    CANYON_CLEAR: 500,
    WEST_CLEAR: 2000,
    MIN_LAND: 2000, // Of land before the coast, or there's no coast there
    START_X: -5000, // Where each look east starts
    Z_MIN: -50000,
    Z_MAX: 50000,
    // The line moves at most this much x per unit z (about 50 degrees)
    MAX_SLOPE: 1.2,
  };
  // Airports near the line, which it keeps `clear` of (easing in from 7000
  // units out along z), on whichever side of them it runs. Meadow Field
  // further, and always to the west, so it meets the cross-country highway
  // (below) on its last straight, short of where Meadow Field's access road
  // carries on from it.
  const ROAD_EAST_AIRPORT_CLEAR = 1300;
  const ROAD_EAST_MEADOW_CLEAR = 2300;
  let eastLine = null;
  let eastLineSeed = null;
  let eastLineContinent = null;
  let eastLineNoise = null;
  let eastLineEpoch = -1;
  let tracingEast = false;
  function eastRoadLine() {
    if (exports.customMap) return null;
    const epoch = roadNoise ? noiseEpoch(roadNoise) : -1;
    if (
      eastLine &&
      eastLineSeed === exports.WORLD_SEED &&
      eastLineContinent === exports.CONTINENT &&
      eastLineNoise === roadNoise &&
      eastLineEpoch === epoch
    ) {
      return eastLine;
    }
    if (tracingEast || !roadNoise) return null;
    tracingEast = true;
    try {
      eastLine = traceEastCoast(roadNoise);
      if (eastLine) eastRoadJoin(eastLine);
      eastLineSeed = exports.WORLD_SEED;
      eastLineContinent = exports.CONTINENT;
      eastLineNoise = roadNoise;
      eastLineEpoch = epoch;
    } finally {
      tracingEast = false;
    }
    return eastLine;
  }
  function traceEastCoast(simplex) {
    const constants = {WATER_LEVEL: 40, MOUNTAIN_LEVEL: 180};
    const land = (x, z) =>
      getElevation(x, z, simplex, constants, null, {
        ignoreRivers: true,
        ignoreRoads: true,
        forRoad: true,
      }) > constants.WATER_LEVEL;
    const count = Math.round((EAST.Z_MAX - EAST.Z_MIN) / EAST.STEP) + 1;
    const open = EAST.OPEN / EAST.SCAN;
    // The coast's x at each step, or null
    const coast = [];
    for (let k = 0; k < count; k++) {
      const z = EAST.Z_MIN + k * EAST.STEP;
      let last = null;
      let landRun = 0;
      let water = 0;
      for (let i = 0; i < 400; i++) {
        const x = EAST.START_X + i * EAST.SCAN;
        if (land(x, z)) {
          last = x;
          water = 0;
          landRun++;
        } else if (last !== null) {
          if (++water >= open) break;
        } else if (i > 40) {
          break;
        }
      }
      coast.push(
        last !== null && landRun * EAST.SCAN >= EAST.MIN_LAND ? last : null
      );
    }
    // Inland of a low percentile of the coast nearby
    const win = Math.round(EAST.WINDOW / EAST.STEP);
    const inland = coast.map((c, k) => {
      if (c === null) return null;
      const near = [];
      for (
        let j = Math.max(0, k - win);
        j <= Math.min(count - 1, k + win);
        j++
      ) {
        if (coast[j] !== null) near.push(coast[j]);
      }
      near.sort((a, b) => a - b);
      return near[Math.floor((near.length - 1) * EAST.PERCENTILE)] - EAST.INSET;
    });
    // Kept east of the canyon's gorge, between it and the sea: on each row
    // where the gorge runs north-south with coast beyond it, at least
    // EAST.CANYON_CLEAR east of its rim (canyonEdge, a least x), even
    // after smoothing. Where it turns east to the sea, the road crosses it.
    const canyonEdge = new Float64Array(count).fill(-Infinity);
    for (let k = 0; k < count; k++) {
      if (inland[k] === null) continue;
      const z = EAST.Z_MIN + k * EAST.STEP;
      if (z < _canyonBox[2] || z > _canyonBox[3]) continue;
      // The coast here, as the line has it (before the inset)
      const shore = inland[k] + EAST.INSET;
      let rim = null;
      for (let x = _canyonBox[0]; x <= shore; x += EAST.SCAN) {
        if (canyonAt(x, z, simplex, constants.WATER_LEVEL)?.core) rim = x;
      }
      // (Where that would put it in the sea, it crosses the gorge instead)
      if (rim === null || shore - rim < EAST.CANYON_CLEAR + 1000) continue;
      canyonEdge[k] = rim + EAST.CANYON_CLEAR;
      inland[k] = Math.max(inland[k], canyonEdge[k]);
    }
    // And at least EAST.WEST_CLEAR east of highway 0, so where the coast
    // runs close to it the two don't crowd each other (or its crossing
    // with the cross-country highway, and the slip roads there)
    for (let k = 0; k < count; k++) {
      if (inland[k] === null) continue;
      const z = EAST.Z_MIN + k * EAST.STEP;
      inland[k] = Math.max(inland[k], getRoadCenterX(z, 0) + EAST.WEST_CLEAR);
    }
    // Short gaps (a bay, a sound) are bridged straight across
    for (let k = 0; k < count;) {
      if (inland[k] !== null) {
        k++;
        continue;
      }
      let e = k;
      while (e + 1 < count && inland[e + 1] === null) e++;
      const a = inland[k - 1];
      const b = inland[e + 1];
      if (
        a !== undefined &&
        b !== undefined &&
        b !== null &&
        e - k + 1 <= EAST.GAP / EAST.STEP
      ) {
        for (let j = k; j <= e; j++) {
          inland[j] = a + ((b - a) * (j - k + 1)) / (e - k + 2);
        }
      }
      k = e + 1;
    }
    // The longest run without a gap
    let best = [0, -1];
    for (let k = 0; k < count;) {
      if (inland[k] === null) {
        k++;
        continue;
      }
      let e = k;
      while (e + 1 < count && inland[e + 1] !== null) e++;
      if (e - k > best[1] - best[0]) best = [k, e];
      k = e + 1;
    }
    if (best[1] - best[0] < 8) return null;
    let xs = inland.slice(best[0], best[1] + 1);
    // Smoothed (twice, a box each time), then the steepest stretches eased
    const smooth = (arr) =>
      arr.map((_, k) => {
        let sum = 0;
        let n = 0;
        for (let j = k - win; j <= k + win; j++) {
          const v = arr[Math.max(0, Math.min(arr.length - 1, j))];
          sum += v;
          n++;
        }
        return sum / n;
      });
    xs = smooth(smooth(xs));
    const edge = canyonEdge.subarray(best[0], best[1] + 1);
    const clampCanyon = () => {
      for (let k = 0; k < xs.length; k++) xs[k] = Math.max(xs[k], edge[k]);
    };
    clampCanyon();
    const maxStep = EAST.MAX_SLOPE * EAST.STEP;
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 1; k < xs.length; k++) {
        xs[k] = Math.max(
          xs[k - 1] - maxStep,
          Math.min(xs[k - 1] + maxStep, xs[k])
        );
      }
      for (let k = xs.length - 2; k >= 0; k--) {
        xs[k] = Math.max(
          xs[k + 1] - maxStep,
          Math.min(xs[k + 1] + maxStep, xs[k])
        );
      }
    }
    // Clamping again can leave steps where the rim's limit starts and
    // ends: ease them out eastward (never back into the limit), lightly
    // smooth, and once more
    const ease = () => {
      clampCanyon();
      for (let k = 1; k < xs.length; k++) {
        xs[k] = Math.max(xs[k], xs[k - 1] - maxStep);
      }
      for (let k = xs.length - 2; k >= 0; k--) {
        xs[k] = Math.max(xs[k], xs[k + 1] - maxStep);
      }
    };
    ease();
    for (let pass = 0; pass < 3; pass++) {
      xs = xs.map(
        (v, k) =>
          (xs[Math.max(0, k - 1)] +
            2 * v +
            xs[Math.min(xs.length - 1, k + 1)]) /
          4
      );
      ease();
    }
    return {
      // How far it can be pushed aside by an airport (eastRawX)
      minX: Math.min(...xs) - ROAD_EAST_MEADOW_CLEAR - 1000,
      maxX: Math.max(...xs) + ROAD_EAST_MEADOW_CLEAR + 1000,
      // Where the table starts; the road runs from zStart (moved south to
      // where it meets the cross-country highway) to zEnd
      z0: EAST.Z_MIN + best[0] * EAST.STEP,
      zStart: EAST.Z_MIN + best[0] * EAST.STEP,
      zEnd: EAST.Z_MIN + best[1] * EAST.STEP,
      xs: Float64Array.from(xs),
    };
  }
  // The traced line at z, through its points as a smooth (Catmull-Rom)
  // curve
  function eastLineX(line, z) {
    const {xs, z0} = line;
    const f = Math.max(0, Math.min(xs.length - 1, (z - z0) / EAST.STEP));
    const k = Math.min(xs.length - 2, Math.floor(f));
    const t = f - k;
    const p = (j) => xs[Math.max(0, Math.min(xs.length - 1, j))];
    const p0 = p(k - 1);
    const p1 = p(k);
    const p2 = p(k + 1);
    const p3 = p(k + 2);
    return (
      0.5 *
      (2 * p1 +
        (p2 - p0) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t +
        (3 * p1 - p0 - 3 * p2 + p3) * t * t * t)
    );
  }
  // The east coast highway's centre x at z: the traced line, kept clear of
  // the airports near it (on the side of each that the line runs)
  function eastRoadX(z) {
    const line = eastRoadLine();
    return line ? eastRawX(line, z) : 1e9;
  }
  // The traced line, kept clear of the airports near it (on the side of
  // each that the line runs)
  function eastRawX(line, z) {
    // (eastRoadX, before the line is cached)
    let x = eastLineX(line, z);
    if (!line.obstacles) {
      line.obstacles = AIRPORTS.filter(
        (a) => Math.abs(eastLineX(line, a.z) - a.x) < 6000
      ).map((a) => ({
        a,
        // Always west of Meadow Field, toward the cross-country highway
        side: a.crossCountry || eastLineX(line, a.z) < a.x ? -1 : 1,
        clear: a.crossCountry
          ? ROAD_EAST_MEADOW_CLEAR
          : ROAD_EAST_AIRPORT_CLEAR,
      }));
    }
    for (const {a, side, clear} of line.obstacles) {
      const near = 1 - smoothRamp(Math.abs(z - a.z), 2500, 7000);
      if (near === 0) continue;
      const over = (a.x - x) * side + clear;
      const excess = 0.5 * (over + Math.sqrt(over * over + 500 * 500));
      x += excess * near * side;
    }
    return x;
  }
  // Where it meets the cross-country highway, if it does: looking north
  // from its south end for where it reaches that road's line, it ends
  // there (its new zStart), a T junction
  function eastRoadJoin(line) {
    const ewZ = (z) => {
      const x = eastRawX(line, z);
      return x > ROAD_EW_WEST && x < ROAD_EW_END ? getRoadCenterZ(x) : null;
    };
    for (let z = line.zEnd; z - EAST.STEP >= line.zStart; z -= EAST.STEP) {
      const a = ewZ(z);
      const b = ewZ(z - EAST.STEP);
      if (a === null || b === null || z - EAST.STEP > b || z < a) continue;
      // Between z - STEP and z: halve the step down to the crossing
      let lo = z - EAST.STEP;
      let hi = z;
      for (let i = 0; i < 30; i++) {
        const mid = (lo + hi) / 2;
        if (mid > ewZ(mid)) hi = mid;
        else lo = mid;
      }
      line.zStart = hi;
      line.joinsEW = true;
      return;
    }
  }
  // Where along z the east coast highway's traced line reaches, or null
  function eastRoadSpan() {
    const line = eastRoadLine();
    return line ? [line.zStart, line.zEnd] : null;
  }
  // The east coast highway as the code finding highways near (x, z) wants
  // it: {n, along, off} (off: how far across from its line), or null where
  // it's more than `reach` away
  function eastRoadNear(x, z, reach = 6000) {
    const off = eastRoadOffset(x, z, reach);
    return off < reach ? {n: ROAD_EAST, along: z, off} : null;
  }
  function onEastSpan(z) {
    const line = eastRoadLine();
    return !!line && z >= line.zStart && z <= line.zEnd;
  }
  // How far (x, z) is from the east coast highway's centre line, across
  // (along x), or Infinity where it's nowhere near
  function eastRoadOffset(x, z, reach) {
    const line = eastRoadLine();
    if (!line || z < line.zStart || z > line.zEnd) return Infinity;
    if (x < line.minX - reach || x > line.maxX + reach) return Infinity;
    return Math.abs(x - eastRoadX(z));
  }

  // --- THE NORTH AND SOUTH COAST ROADS ---
  // Highway ROAD_NORTH runs east-west along the main continent's north
  // shore, a little inland, the east coast one's trace turned on its side:
  // every STEP of x it finds the coast looking north (the last land before
  // OPEN of open water, so lakes and the drift ice don't stop it), keeps
  // INSET inland of a percentile of that nearby toward the land, and
  // smooths it. It runs from a T junction on highway 0 west to one on the
  // last highway short of the western alien land, crossing the others
  // (coastRoadJoin). ROAD_SOUTH is the same along the south shore, looking
  // south from the desert.
  const ROAD_NORTH = ROAD_EAST + 1;
  const ROAD_SOUTH = ROAD_NORTH + 1;
  const COAST_ROADS = [ROAD_NORTH, ROAD_SOUTH];
  const COAST_TRACE = {
    STEP: 500,
    SCAN: 250,
    OPEN: 3000,
    ISLAND: 1000,
    INSET: 2000,
    WINDOW: 4000,
    GAP: 4000,
    MIN_LAND: 2000,
    X_MIN: -70000,
    X_MAX: 10000,
    MAX_SLOPE: 1.2,
    JUMP: Infinity,
    END_LEVEL: 8000,
    END_SLOPE: 0.5,
  };
  const COAST = {
    // DIR: which way it looks for the sea (z); START_Z: where each look
    // starts; PERCENTILE: of the coast's z nearby, toward the land
    [ROAD_NORTH]: {...COAST_TRACE, DIR: -1, START_Z: -6000, PERCENTILE: 0.75},
    [ROAD_SOUTH]: {...COAST_TRACE, DIR: 1, START_Z: 6000, PERCENTILE: 0.25},
  };
  const COAST_AIRPORT_CLEAR = 1300;
  // How far past its traced east end it can carry on level to meet highway
  // 0 (where the end is a bay's, and the coast jumps away)
  const COAST_END_REACH = 3000;
  // From the middle pyramid: past the plaza's edge round the great one
  const COAST_PYRAMID_CLEAR = 3400;
  const COAST_DRAGON_CLEAR = 900;
  const coastLines = new Map();
  const tracingCoast = new Set();
  // While above 0 there are none (the pyramids are placed without them)
  let coastRoadsOff = 0;
  function coastRoadLine(n) {
    if (coastRoadsOff > 0) return null;
    if (exports.customMap) return null;
    const epoch = roadNoise ? noiseEpoch(roadNoise) : -1;
    const cached = coastLines.get(n);
    if (
      cached &&
      cached.seed === exports.WORLD_SEED &&
      cached.continent === exports.CONTINENT &&
      cached.noise === roadNoise &&
      cached.epoch === epoch
    ) {
      return cached.line;
    }
    if (tracingCoast.has(n) || !roadNoise) return null;
    tracingCoast.add(n);
    try {
      let line = traceCoast(n, roadNoise);
      if (line && !coastRoadJoin(line, roadNoise)) line = null;
      coastLines.set(n, {
        seed: exports.WORLD_SEED,
        continent: exports.CONTINENT,
        noise: roadNoise,
        epoch,
        line,
      });
      return line;
    } finally {
      tracingCoast.delete(n);
    }
  }
  function traceCoast(road, simplex) {
    const C = COAST[road];
    const constants = {WATER_LEVEL: 40, MOUNTAIN_LEVEL: 180};
    // Its big lakes as land, so the coast is the sea's
    const land = (x, z) =>
      getElevation(x, z, simplex, constants, null, {
        ignoreRivers: true,
        ignoreRoads: true,
        ignoreLakes: true,
        forRoad: true,
      }) > constants.WATER_LEVEL;
    const count = Math.round((C.X_MAX - C.X_MIN) / C.STEP) + 1;
    const open = C.OPEN / C.SCAN;
    const coast = [];
    for (let k = 0; k < count; k++) {
      const x = C.X_MIN + k * C.STEP;
      let last = null;
      let landRun = 0;
      let water = 0;
      // Land counts as the coast only C.ISLAND or more across (z), so
      // the islands and skerries off the shore don't lead it out to sea
      let run = 0;
      for (let i = 0; i < 400; i++) {
        const z = C.START_Z + C.DIR * i * C.SCAN;
        if (land(x, z)) {
          run++;
          if (last === null || run * C.SCAN >= C.ISLAND) {
            last = z;
            water = 0;
          }
          landRun++;
        } else if (last !== null) {
          run = 0;
          if (++water >= open) break;
        } else if (i > 40) {
          break;
        }
      }
      coast.push(last !== null && landRun * C.SCAN >= C.MIN_LAND ? last : null);
    }
    // Where the coast jumps (C.JUMP or more between neighbours: the end of
    // a bay, where the land runs on out along a peninsula) the line is
    // split, each side traced on its own
    const part = new Int32Array(count);
    let lastCoast = null;
    for (let k = 0; k < count; k++) {
      part[k] = k ? part[k - 1] : 0;
      if (coast[k] === null) continue;
      if (lastCoast !== null && Math.abs(coast[k] - lastCoast) >= C.JUMP) {
        part[k]++;
      }
      lastCoast = coast[k];
    }
    const win = Math.round(C.WINDOW / C.STEP);
    const inland = coast.map((c, k) => {
      if (c === null) return null;
      const near = [];
      for (
        let j = Math.max(0, k - win);
        j <= Math.min(count - 1, k + win);
        j++
      ) {
        if (coast[j] !== null && part[j] === part[k]) near.push(coast[j]);
      }
      near.sort((a, b) => a - b);
      return (
        near[Math.floor((near.length - 1) * C.PERCENTILE)] - C.DIR * C.INSET
      );
    });
    // Short gaps (a bay, a sound) are bridged straight across
    for (let k = 0; k < count;) {
      if (inland[k] !== null) {
        k++;
        continue;
      }
      let e = k;
      while (e + 1 < count && inland[e + 1] === null) e++;
      const a = inland[k - 1];
      const b = inland[e + 1];
      if (
        a !== undefined &&
        b !== undefined &&
        b !== null &&
        part[k - 1] === part[e + 1] &&
        e - k + 1 <= C.GAP / C.STEP
      ) {
        for (let j = k; j <= e; j++) {
          inland[j] = a + ((b - a) * (j - k + 1)) / (e - k + 2);
        }
      }
      k = e + 1;
    }
    let best = [0, -1];
    for (let k = 0; k < count;) {
      if (inland[k] === null) {
        k++;
        continue;
      }
      let e = k;
      while (
        e + 1 < count &&
        inland[e + 1] !== null &&
        part[e + 1] === part[k]
      ) {
        e++;
      }
      if (e - k > best[1] - best[0]) best = [k, e];
      k = e + 1;
    }
    if (best[1] - best[0] < 8) return null;
    let zs = inland.slice(best[0], best[1] + 1);
    const smooth = (arr) =>
      arr.map((_, k) => {
        let sum = 0;
        let n = 0;
        for (let j = k - win; j <= k + win; j++) {
          sum += arr[Math.max(0, Math.min(arr.length - 1, j))];
          n++;
        }
        return sum / n;
      });
    zs = smooth(smooth(zs));
    const maxStep = C.MAX_SLOPE * C.STEP;
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 1; k < zs.length; k++) {
        zs[k] = Math.max(
          zs[k - 1] - maxStep,
          Math.min(zs[k - 1] + maxStep, zs[k])
        );
      }
      for (let k = zs.length - 2; k >= 0; k--) {
        zs[k] = Math.max(
          zs[k + 1] - maxStep,
          Math.min(zs[k + 1] + maxStep, zs[k])
        );
      }
    }
    const line = {
      step: C.STEP,
      x0: C.X_MIN + best[0] * C.STEP,
      xStart: C.X_MIN + best[0] * C.STEP,
      xEnd: C.X_MIN + best[1] * C.STEP,
      zs: Float64Array.from(zs),
    };
    // Its swerves round the airfields and pyramids made part of the line
    // (coastRawZ), so its ends can be eased with them in
    zs = zs.map((_, k) => coastRawZ(line, line.x0 + k * C.STEP));
    line.obstacles = [];
    line.zs = Float64Array.from(zs);
    line.minZ = Math.min(...zs) - 1000;
    line.maxZ = Math.max(...zs) + 1000;
    return line;
  }
  // The traced line at x, through its points as a smooth (Catmull-Rom)
  // curve
  function coastLineZ(line, x) {
    const {zs, x0, step} = line;
    const f = Math.max(0, Math.min(zs.length - 1, (x - x0) / step));
    const k = Math.min(zs.length - 2, Math.floor(f));
    const t = f - k;
    const p = (j) => zs[Math.max(0, Math.min(zs.length - 1, j))];
    const p0 = p(k - 1);
    const p1 = p(k);
    const p2 = p(k + 1);
    const p3 = p(k + 2);
    return (
      0.5 *
      (2 * p1 +
        (p2 - p0) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t +
        (3 * p1 - p0 - 3 * p2 + p3) * t * t * t)
    );
  }
  // The traced line, kept clear of the airports near it (on the side of
  // each that the line runs)
  function coastRawZ(line, x) {
    let z = coastLineZ(line, x);
    if (!line.obstacles) {
      const places = AIRPORTS.map((a) => ({
        x: a.x,
        z: a.z,
        clear: COAST_AIRPORT_CLEAR,
      }));
      // And the pyramids' plaza, the dragon skeleton's hollow, and the giant
      // mountains
      const p = pyramidSite(roadNoise, {WATER_LEVEL: 40}, null);
      if (p) places.push({x: p.x, z: p.z, clear: COAST_PYRAMID_CLEAR});
      const d = dragonSite(roadNoise, {WATER_LEVEL: 40}, null);
      if (d) places.push({x: d.x, z: d.z, clear: COAST_DRAGON_CLEAR});
      for (const g of worldGiants()) {
        places.push({x: g.X, z: g.Z, clear: g.RADIUS + 400});
      }
      line.obstacles = places
        .filter((a) => Math.abs(coastLineZ(line, a.x) - a.z) < 6000)
        .map((a) => ({a, side: coastLineZ(line, a.x) < a.z ? -1 : 1}));
    }
    for (const {a, side} of line.obstacles) {
      const near = 1 - smoothRamp(Math.abs(x - a.x), 2500, 7000);
      if (near === 0) continue;
      const over = (a.z - z) * side + a.clear;
      const excess = 0.5 * (over + Math.sqrt(over * over + 500 * 500));
      z += excess * near * side;
    }
    return z;
  }
  // Coast road n's centre z at x
  function coastRoadZ(n, x) {
    const line = coastRoadLine(n);
    return line ? coastRawZ(line, x) : -1e9 * COAST[n].DIR;
  }
  // Where it crosses the north-south highways: it runs from highway 0
  // (its east end, a T junction; or the next one west, where highway 0
  // ends short of it) west to the last one it crosses short of the western
  // alien land (another). False if it doesn't reach two of them.
  function coastRoadJoin(line, simplex) {
    const constants = {WATER_LEVEL: 40, MOUNTAIN_LEVEL: 180};
    const crossings = [];
    for (let n = 0; n <= ROAD_LAST; n++) {
      let x = ROAD_BASE_X + n * ROAD_SPACING;
      let z = 0;
      for (let i = 0; i < 20; i++) {
        z = coastRawZ(line, x);
        x = getRoadCenterX(z, n);
      }
      if (
        x <= line.xStart + 200 ||
        x >= line.xEnd + COAST_END_REACH ||
        x < westAlienEdge(z, simplex)
      ) {
        if (n === 0) return false;
        break;
      }
      // (One that ends short of it, at a bay, it passes by)
      if (highwayRunsAt(n, z, simplex, constants)) crossings[n] = x;
    }
    const ends = [];
    crossings.forEach((x, n) => ends.push(n));
    if (ends.length < 2) return false;
    // Toward each T, it runs on level from its last steep stretch (within
    // COAST_TRACE.END_LEVEL of it), so it meets the highway square on
    // rather than sliding along beside it
    levelCoastEnd(line, ends[0], 1, crossings, simplex, constants);
    levelCoastEnd(
      line,
      ends[ends.length - 1],
      -1,
      crossings,
      simplex,
      constants
    );
    const xs = crossings.filter((x) => x !== undefined);
    line.xEnd = xs[0];
    line.xStart = xs[xs.length - 1];
    // By highway (sparse where one doesn't reach it)
    line.crossings = crossings;
    return true;
  }
  // (coastRoadJoin) Levels the line from its T on highway n (its east end
  // if side is 1, else its west end) back to its last steep stretch, and
  // moves the T to where the levelled line meets the highway
  function levelCoastEnd(line, n, side, crossings, simplex, constants) {
    const {step} = line;
    const old = line.zs;
    const zs = Array.from(old);
    const kT = Math.round((crossings[n] - line.x0) / step);
    const reach = Math.round(COAST_TRACE.END_LEVEL / step);
    const steep = (k) =>
      k > 0 &&
      k < zs.length &&
      Math.abs(zs[k] - zs[k - 1]) > COAST_TRACE.END_SLOPE * step;
    let cut = null;
    for (let i = 0; i <= reach; i++) {
      const k = kT - side * i;
      if (side > 0 ? steep(k) : steep(k + 1)) cut = k;
    }
    if (cut === null) return;
    const level = side > 0 ? zs[cut - 1] : zs[cut + 1];
    for (let k = cut; k >= 0 && k < zs.length; k += side) zs[k] = level;
    let eased = zs;
    for (let pass = 0; pass < 3; pass++) {
      eased = eased.map(
        (v, k) =>
          (eased[Math.max(0, k - 1)] +
            2 * v +
            eased[Math.min(eased.length - 1, k + 1)]) /
          4
      );
    }
    line.zs = Float64Array.from(eased);
    let x = crossings[n];
    let z = 0;
    for (let i = 0; i < 20; i++) {
      z = coastRawZ(line, x);
      x = getRoadCenterX(z, n);
    }
    if (!highwayRunsAt(n, z, simplex, constants)) {
      line.zs = old;
      return;
    }
    crossings[n] = x;
  }
  // Where along x coast road n runs, or null
  function coastRoadSpan(n) {
    const line = coastRoadLine(n);
    return line ? [line.xStart, line.xEnd] : null;
  }
  // Where highway n ends in a T on another highway: [{along, road,
  // roadAlong}] (along: where on n; road: the highway it meets, at its own
  // `along` roadAlong)
  function roadTJunctions(n) {
    if (n === ROAD_EAST) {
      const line = eastRoadLine();
      if (!line || !line.joinsEW) return [];
      return [
        {
          along: line.zStart,
          road: ROAD_EW,
          roadAlong: getRoadCenterX(line.zStart, ROAD_EAST),
        },
      ];
    }
    if (COAST[n]) {
      const line = coastRoadLine(n);
      if (!line) return [];
      const ends = [];
      line.crossings.forEach((x, road) => {
        if (x === line.xStart || x === line.xEnd) {
          ends.push({along: x, road, roadAlong: coastRoadZ(n, x)});
        }
      });
      return ends;
    }
    return [];
  }
  function onCoastSpan(n, x) {
    const line = coastRoadLine(n);
    return !!line && x >= line.xStart && x <= line.xEnd;
  }
  // How far (x, z) is from coast road n's centre line, across (along z),
  // or Infinity where it's nowhere near
  function coastRoadOffset(n, x, z, reach) {
    const line = coastRoadLine(n);
    if (!line || x < line.xStart || x > line.xEnd) return Infinity;
    if (z < line.minZ - reach || z > line.maxZ + reach) return Infinity;
    return Math.abs(z - coastRawZ(line, x));
  }
  // The nearer of the two
  function coastRoadsOffset(x, z, reach) {
    let best = Infinity;
    for (const n of COAST_ROADS) {
      best = Math.min(best, coastRoadOffset(n, x, z, reach));
    }
    return best;
  }
  // As eastRoadNear, for each coast road within `reach`: [{n, along, off}]
  function coastRoadsNear(x, z, reach = 6000) {
    const out = [];
    for (const n of COAST_ROADS) {
      const off = coastRoadOffset(n, x, z, reach);
      if (off < reach) out.push({n, along: x, off});
    }
    return out;
  }
  // Does road n run along x (the cross-country and coast ones), or along
  // z (the rest)?
  function roadAlongX(n) {
    return n === ROAD_EW || n === ROAD_NORTH || n === ROAD_SOUTH;
  }

  // A highway's line, for code that handles them all alike: `along` is the
  // coordinate it runs along (z for the north-south ones, x for ROAD_EW) and
  // roadCenter gives the other one, `across`, at its centre
  function roadCenter(n, along) {
    if (n === ROAD_NORTH || n === ROAD_SOUTH) return coastRoadZ(n, along);
    return n === ROAD_EW ? getRoadCenterZ(along) : getRoadCenterX(along, n);
  }

  // The world point (out.x, out.z) at `along`, `across` on road n
  function roadPoint(n, along, across, out = {}) {
    out.x = roadAlongX(n) ? along : across;
    out.z = roadAlongX(n) ? across : along;
    return out;
  }
  const _roadXZ = {x: 0, z: 0};

  // --- WHERE THE HIGHWAYS RUN ---
  // Land or water along highway n on a 500-unit grid fixed in its `along`, so
  // every chunk and map tile agrees; cached per seed
  const ROUTE_STEP = 500;
  const routeLand = new Map();
  const routeOn = new Map();
  let routeSeed = null;
  let routeContinent = null;
  let routeSimplex = null;
  let routeEpoch = -1;

  function routeLandAt(n, k, simplex, constants) {
    const key = n * 1e7 + k;
    let land = routeLand.get(key);
    if (land === undefined) {
      const along = k * ROUTE_STEP;
      const p = roadPoint(n, along, roadCenter(n, along));
      land =
        tJunctionCell(n, k) ||
        ((n !== ROAD_EW || (along > ROAD_EW_WEST && along < ROAD_EW_EAST)) &&
          (n !== ROAD_EAST || onEastSpan(along)) &&
          (!COAST[n] || onCoastSpan(n, along)) &&
          getElevation(p.x, p.z, simplex, constants, null, {
            ignoreRivers: true,
            ignoreRoads: true,
            forRoad: true,
          }) > constants.WATER_LEVEL);
      if (routeLand.size > 32768) routeLand.clear();
      routeLand.set(key, land);
    }
    return land;
  }

  // Is grid point k the one at a T junction where highway n meets another
  // highway? It counts as land: the road carries on into the other one
  // there, so a stretch that starts at a T over water is a bridge from it,
  // not a bridge from nowhere (which the route would drop, leaving the deck
  // sloping down to the water as at a dead end)
  function tJunctionCell(n, k) {
    if (n === ROAD_EAST) {
      const line = eastRoadLine();
      return (
        !!line && line.joinsEW && k === Math.floor(line.zStart / ROUTE_STEP)
      );
    }
    if (COAST[n]) {
      const line = coastRoadLine(n);
      return (
        !!line &&
        (k === Math.floor(line.xStart / ROUTE_STEP) ||
          k === Math.ceil(line.xEnd / ROUTE_STEP))
      );
    }
    return false;
  }

  // Is grid point k on highway n's route: on land, or on a bridge of at most
  // ROAD_MAX_BRIDGE between land, with at least ROAD_MIN_LAND of land along
  // the stretch it belongs to?
  function routeOnAt(n, k, simplex, constants) {
    const key = n * 1e7 + k;
    let on = routeOn.get(key);
    if (on !== undefined) return on;
    const land = (j) => routeLandAt(n, j, simplex, constants);
    const maxWater = ROAD_MAX_BRIDGE / ROUTE_STEP;
    const minLand = ROAD_MIN_LAND / ROUTE_STEP;
    // Water samples between land north and south, counting k itself
    let water = 0;
    if (!land(k)) {
      water = 1;
      for (const dir of [-1, 1]) {
        let j = k + dir;
        while (!land(j) && water <= maxWater) {
          water++;
          j += dir;
        }
      }
    }
    on = water <= maxWater;
    if (on) {
      // Count land out along the stretch both ways, as far as it's bridged
      let count = land(k) ? 1 : 0;
      for (const dir of [-1, 1]) {
        let run = 0;
        for (let j = k + dir; count < minLand && run <= maxWater; j += dir) {
          if (land(j)) {
            count++;
            run = 0;
          } else {
            run++;
          }
        }
      }
      on = count >= minLand;
    }
    if (routeOn.size > 32768) routeOn.clear();
    routeOn.set(key, on);
    return on;
  }

  // Does highway n run at `along` (see roadCenter)? Out to the grid point
  // past the last on the route, so it ends just past the shore; but the
  // cross-country one stops at ROAD_EW_END, where Meadow Field's access road
  // carries on, and the east coast one only runs along its traced stretch.
  function highwayRunsAt(n, along, simplex, constants) {
    if (n === ROAD_EW && along > ROAD_EW_END) return false;
    // The east coast one starts where it meets the cross-country one
    if (n === ROAD_EAST && !onEastSpan(along)) return false;
    // The north coast one runs between its two T junctions
    if (COAST[n] && !onCoastSpan(n, along)) return false;
    const epoch = noiseEpoch(simplex);
    if (
      routeSeed !== exports.WORLD_SEED ||
      routeContinent !== exports.CONTINENT ||
      routeSimplex !== simplex ||
      routeEpoch !== epoch ||
      routeLand.size > 32768
    ) {
      routeLand.clear();
      routeOn.clear();
      routeSeed = exports.WORLD_SEED;
      routeContinent = exports.CONTINENT;
      routeSimplex = simplex;
      routeEpoch = epoch;
    }
    const k = Math.floor(along / ROUTE_STEP);
    return (
      routeOnAt(n, k, simplex, constants) ||
      routeOnAt(n, k + 1, simplex, constants)
    );
  }

  // The highway deck's height over ground of natural height naturalH: a
  // gentler version of the land, kept above the water and below the peaks
  // (where it cuts a trench)
  function highwayHeight(naturalH, waterLevel) {
    const low = waterLevel + 60;
    const y = low + (naturalH - low) * 0.35;
    return Math.min(MAX_HIGHWAY_HEIGHT, Math.max(low, y));
  }

  // The land a highway at (x, z) follows: the natural height (no roads or
  // rivers, lakes as sea) averaged over HIGHWAY_BLUR.RINGS around it, so a
  // cliff it crosses becomes a long slope instead of a ramp as steep as the
  // cliff. A function of the spot alone, so two highways crossing agree.
  // Worked out on a HIGHWAY_BLUR.CELL grid (cached) and blended between
  const HIGHWAY_BLUR = {CELL: 50, RINGS: [200, 400], PER_RING: 8};
  const _highwayLand = new Map();
  let _highwayLandSimplex = null;
  let _highwayLandEpoch = -1;
  let _highwayLandSeed = null;
  let _highwayLandContinent = null;
  function highwayLandAt(ix, iz, simplex, constants, lerp) {
    const key = ix * 100003 + iz;
    let v = _highwayLand.get(key);
    if (v !== undefined) return v;
    const x = ix * HIGHWAY_BLUR.CELL;
    const z = iz * HIGHWAY_BLUR.CELL;
    const natural = (px, pz) =>
      getElevation(px, pz, simplex, constants, lerp, {
        ignoreRivers: true,
        ignoreRoads: true,
        forRoad: true,
      });
    let sum = natural(x, z);
    let count = 1;
    for (const r of HIGHWAY_BLUR.RINGS) {
      for (let k = 0; k < HIGHWAY_BLUR.PER_RING; k++) {
        const a = ((k + 0.5) / HIGHWAY_BLUR.PER_RING) * Math.PI * 2;
        sum += natural(x + Math.sin(a) * r, z + Math.cos(a) * r);
        count++;
      }
    }
    v = sum / count;
    if (_highwayLand.size > 32768) _highwayLand.clear();
    _highwayLand.set(key, v);
    return v;
  }
  function highwayLand(x, z, simplex, constants, lerp) {
    const epoch = noiseEpoch(simplex);
    if (
      _highwayLandSimplex !== simplex ||
      _highwayLandEpoch !== epoch ||
      _highwayLandSeed !== exports.WORLD_SEED ||
      _highwayLandContinent !== exports.CONTINENT
    ) {
      _highwayLand.clear();
      _highwayLandSimplex = simplex;
      _highwayLandEpoch = epoch;
      _highwayLandSeed = exports.WORLD_SEED;
      _highwayLandContinent = exports.CONTINENT;
    }
    const fx = x / HIGHWAY_BLUR.CELL;
    const fz = z / HIGHWAY_BLUR.CELL;
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const at = (i, j) => highwayLandAt(i, j, simplex, constants, lerp);
    const top = at(ix, iz) * (1 - tx) + at(ix + 1, iz) * tx;
    const bottom = at(ix, iz + 1) * (1 - tx) + at(ix + 1, iz + 1) * tx;
    return top * (1 - tz) + bottom * tz;
  }

  // A highway's deck height at (x, z) on its line (highwayHeight over
  // highwayLand)
  function highwayY(x, z, simplex, constants, lerp) {
    return highwayHeight(
      highwayLand(x, z, simplex, constants, lerp),
      constants.WATER_LEVEL || 40
    );
  }

  // --- AIRPORT ACCESS ROADS ---
  // From the end of the apron (airports.js), straight along x to the
  // nearest highway, which runs straight past its end (getRoadCenterX) clear
  // of the airfield. The road is flat at the field height across the field,
  // then climbs or falls evenly to the highway's height, the ground cut and
  // filled to it (getElevation).
  const ACCESS_ROAD_WIDTH = 8; // Half-width of the paved road
  const ACCESS_ROAD_CORE = 60; // The ground is at the road's height out to here
  // Then eases back to the land over 200, plus 1.5 per unit of cut or fill
  const ACCESS_ROAD_MAX_WALL = 1000;
  // How far it climbs or falls to the highway, past the airfield's falloff
  // (which keeps the highway this far clear of it, too)
  const ACCESS_ROAD_GRADE = 600;
  // The highway is straight this far north and south of the road, and bends
  // back to its course over the next ACCESS_ROAD_BEND
  const ACCESS_ROAD_STRAIGHT = 1000;
  const ACCESS_ROAD_BEND = 7000;
  // Where the road starts: the apron's end and middle, in the airport frame
  const APRON_END_U = 85;
  const APRON_MID_V = 48;
  const ACCESS_ROADS = [];
  AIRPORTS.forEach((a, index) => {
    if (!a.access) return;
    const c = Math.cos(a.angle);
    const s = Math.sin(a.angle);
    const u = APRON_END_U * (a.access * c < 0 ? -1 : 1);
    const x0 = a.x + u * c - APRON_MID_V * s;
    const z = a.z + u * s + APRON_MID_V * c;
    // Where the road leaves the flat field, and its falloff (where the road
    // starts to climb or fall to the highway: the falloff only eases the
    // ground toward the field height, so a road falling away from the field
    // would end up under it)
    let xEdge = x0;
    while (airportDistance(a, xEdge, z) === 0) xEdge += a.access;
    let xGrade = xEdge;
    while (airportDistance(a, xGrade, z) < AIRPORT_FALLOFF) {
      xGrade += a.access;
    }
    const x1 = xGrade + a.access * ACCESS_ROAD_GRADE;
    ACCESS_ROADS.push({
      index,
      crossCountry: !!a.crossCountry,
      n: a.crossCountry
        ? ROAD_EW
        : Math.min(
            ROAD_LAST,
            Math.max(0, Math.round((x1 - ROAD_BASE_X) / ROAD_SPACING))
          ),
      z,
      x0,
      x1,
      xEdge,
      xGrade,
      minX: Math.min(x0, x1),
      maxX: Math.max(x0, x1),
    });
  });

  const MEADOW_ROAD = ACCESS_ROADS.find((r) => r.n === ROAD_EW);
  const ROAD_EW_EAST = MEADOW_ROAD.x1;
  // Where its deck ends, at the start of Meadow Field's access road
  // (airports.js createAccessRoad)
  const ROAD_EW_END = ROAD_EW_EAST + ROAD_WIDTH + 1;

  // How far (x, z) is from an access road's centre line
  function accessRoadDistance(r, x, z) {
    const dz = Math.abs(z - r.z);
    if (dz >= ACCESS_ROAD_CORE + ACCESS_ROAD_MAX_WALL) return Infinity;
    const dx = x < r.minX ? r.minX - x : x > r.maxX ? x - r.maxX : 0;
    return Math.sqrt(dx * dx + dz * dz);
  }

  // Whether (x, z) is on a built access road, plus margin: props stay off it
  function isOnAccessRoad(x, z, margin, simplex, constants) {
    for (let i = 0; i < ACCESS_ROADS.length; i++) {
      const dist = accessRoadDistance(ACCESS_ROADS[i], x, z);
      if (
        dist <= ACCESS_ROAD_WIDTH + margin &&
        accessRoadEnds(i, simplex, constants)?.built
      ) {
        return true;
      }
    }
    return false;
  }

  // An access road's heights at each end: the airfield's, and the highway
  // deck's where it meets the road; whether it's built (not where it would
  // cross open water: an island airfield keeps to itself, except Meadow
  // Field, the cross-country highway's end); and how deep it
  // cuts into or stands over the land, every ACCESS_ROAD_SAMPLE along it.
  // Cached like airportFieldHeight, and null while being worked out.
  const ACCESS_ROAD_SAMPLE = 20;
  const _accessRoadEnds = new WeakMap();
  function accessRoadEnds(i, simplex, constants, lerp) {
    const epoch = noiseEpoch(simplex);
    let cache = _accessRoadEnds.get(simplex);
    if (
      !cache ||
      cache.epoch !== epoch ||
      cache.continent !== exports.CONTINENT ||
      cache.worldSeed !== exports.WORLD_SEED
    ) {
      cache = {
        epoch,
        continent: exports.CONTINENT,
        worldSeed: exports.WORLD_SEED,
        ends: [],
      };
      _accessRoadEnds.set(simplex, cache);
    }
    const ends = cache.ends;
    if (ends[i] === undefined) {
      ends[i] = null;
      const r = ACCESS_ROADS[i];
      const field = airportFieldHeight(r.index, simplex, constants, lerp);
      if (field === null) {
        ends[i] = undefined;
        return null;
      }
      const water = constants.WATER_LEVEL || 40;
      const e = {
        field,
        highway: highwayY(r.x1, r.z, simplex, constants, lerp),
        built: true,
      };
      const count = Math.ceil((r.maxX - r.minX) / ACCESS_ROAD_SAMPLE) + 1;
      e.depth = new Float32Array(count);
      for (let k = 0; k < count; k++) {
        const x = r.minX + k * ACCESS_ROAD_SAMPLE;
        const land = getElevation(x, r.z, simplex, constants, lerp, {
          ignoreRivers: true,
          ignoreRoads: true,
          forRoad: true,
        });
        const outside = (x - r.xEdge) * Math.sign(r.x1 - r.x0) > 0;
        // Meadow Field's road is the cross-country highway's end, so it's
        // always built, on a causeway where it crosses water
        if (outside && land < water + 1 && !r.crossCountry) e.built = false;
        e.depth[k] = Math.abs(land - accessRoadGround(r, e, x));
      }
      ends[i] = e;
    }
    return ends[i];
  }

  // How wide an access road's cutting or embankment sides are at x
  function accessRoadWall(r, ends, x) {
    const k = Math.round((x - r.minX) / ACCESS_ROAD_SAMPLE);
    const depth = ends.depth[Math.max(0, Math.min(ends.depth.length - 1, k))];
    return Math.min(ACCESS_ROAD_MAX_WALL, 200 + depth * 1.5);
  }

  // The access road's line at x: the field height across the field and its
  // falloff, then an even grade to the highway's height at its edge
  function accessRoadLine(r, ends, x) {
    const edge = r.x1 - Math.sign(r.x1 - r.x0) * (ROAD_WIDTH + 2);
    const t = Math.max(0, Math.min(1, (x - r.xGrade) / (edge - r.xGrade)));
    return ends.field + (ends.highway - ends.field) * t;
  }

  // The ground under it: past the field, it sinks 1.5 below the line over
  // 60 units, so the terrain mesh (straight between its vertices, up to 75
  // apart) stays under the deck where the grade bends, and the highway
  // isn't lifted where it crosses (as on its own trench floor)
  function accessRoadGround(r, ends, x) {
    const past = (x - r.xEdge) * Math.sign(r.x1 - r.x0);
    return accessRoadLine(r, ends, x) - 1.5 * smoothRamp(past, 0, 60);
  }

  // The top of its deck: just above the line, rising a little more over
  // its last 60 units to meet the top of the highway's deck at its edge
  function accessRoadDeck(r, ends, x) {
    const beforeHighway = Math.abs(r.x1 - x) - ROAD_WIDTH - 2;
    return (
      accessRoadLine(r, ends, x) +
      0.75 -
      0.35 * smoothRamp(beforeHighway, 0, 60)
    );
  }

  // --- SLIP ROADS AT THE CROSSINGS ---
  // Where the cross-country highway crosses a north-south one, a slip road
  // curves round each of the four corners from one to the other, so a
  // buggy can turn off without braking. Each leaves a highway's outer lane
  // (its outer edge on the highway's) running along it, then curves round
  // SLIP.RADIUS onto the other; driven either way, so the four cover every
  // turn. It runs at the highways' own height there (highwayY), with the
  // ground cut and filled to it. Not where any of it would cross water.
  const SLIP = {
    RADIUS: 320, // Of its centre line (a buggy holds about 185 kts round it)
    // Where the roads bend, it comes out tighter in places; not this tight
    MIN_RADIUS: 100,
    HALF: 12, // Half-width of the paving
    // But at most this far along a highway from where their lanes' lines
    // meet to where it curves off (a sharp corner gets a tighter curve)
    MAX_TANGENT: 600,
    LEAD: 60, // Runs along inside the highway's lane this far first
    STEP: 15, // Between the points of its centre line
    // The ground is at its height out to CORE, then eases back to the land
    // over WALL, plus 1.5 per unit of cut or fill, up to MAX_WALL
    CORE: 50,
    WALL: 150,
    MAX_WALL: 600,
    // Its deck sits this far under the highways', so where it runs inside
    // one's lane the highway's shows
    DIP: 0.3,
  };
  const SLIP_OFFSET = ROAD_WIDTH - SLIP.HALF;

  // Where the cross-country highway crosses highway n: {x, z}
  function highwayCrossing(n) {
    let x = ROAD_BASE_X + n * ROAD_SPACING;
    let z;
    // Each road's centre at the other's: settles on the crossing in a few
    // steps (as terrain-gen.js townAt)
    for (let i = 0; i < 20; i++) {
      z = getRoadCenterZ(x);
      x = getRoadCenterX(z, n);
    }
    return {x, z: getRoadCenterZ(x)};
  }

  // Road m's unit direction at `along`, toward rising `along`, as {x, z}
  function roadDirection(m, along) {
    const a = roadPoint(m, along - 5, roadCenter(m, along - 5));
    const b = roadPoint(m, along + 5, roadCenter(m, along + 5));
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    return {x: (b.x - a.x) / len, z: (b.z - a.z) / len};
  }

  // One corner's slip road, from highway n on its `sa` side (+1 south of
  // the crossing c) to the cross-country one (or the east-west road ew) on
  // its `sb` side (+1 east):
  // its centre line as [{x, y, z}] (y the middle of its deck, as for a
  // highway's segments), or null where it can't be built
  function buildSlipRoad(n, c, sa, sb, simplex, constants, ew = ROAD_EW) {
    const water = constants.WATER_LEVEL || 40;
    // The two roads' directions out of the crossing into this corner
    const dn = roadDirection(n, c.z);
    const de = roadDirection(ew, c.x);
    const u = {x: dn.x * sa, z: dn.z * sa};
    const v = {x: de.x * sb, z: de.z * sb};
    const cos = u.x * v.x + u.z * v.z;
    const phi = Math.acos(Math.max(-0.95, Math.min(0.95, cos)));
    // Where the two outer lanes' lines meet, then out along each to where
    // the curve meets it, at first as if the roads ran straight
    const k = SLIP_OFFSET / Math.sin(phi);
    const tangent = Math.min(SLIP.MAX_TANGENT, SLIP.RADIUS / Math.tan(phi / 2));
    // Those ends' places along each road (z for n, x for the cross-country
    // one), from that meeting point, c + k (u + v)
    let endN = c.z + (u.z * (k + tangent) + v.z * k);
    let endE = c.x + (v.x * (k + tangent) + u.x * k);
    const lane = (m, along, toward) => {
      const p = roadPoint(m, along, roadCenter(m, along));
      const d = roadDirection(m, along);
      // Off the centre line toward the corner (the side `toward` points)
      let nx = -d.z;
      let nz = d.x;
      if (nx * toward.x + nz * toward.z < 0) {
        nx = -nx;
        nz = -nz;
      }
      return {x: p.x + nx * SLIP_OFFSET, z: p.z + nz * SLIP_OFFSET, d};
    };
    // The roads bend, so the ends' own directions set the curve: a cubic
    // Bezier with its handles along them toward where their lines meet
    // (da and db from each end), as near a circle's arc as it gets when
    // that's the same distance from both. So the ends are moved along the
    // roads until it is, a radius's worth for the turn (tighter where the
    // corner is sharp, a turn back on itself, so it doesn't run alongside
    // the highway for kilometres first). Not where their lines never meet
    // ahead (an S-bend).
    let a, b, ta, tb, da, db, turn;
    for (let i = 0; i < 8; i++) {
      a = lane(n, endN, v);
      b = lane(ew, endE, u);
      // Into the crossing along n, out of it along the cross-country one
      ta = {x: a.d.x * -sa, z: a.d.z * -sa};
      tb = {x: b.d.x * sb, z: b.d.z * sb};
      const cross = ta.x * tb.z - ta.z * tb.x;
      if (Math.abs(cross) < 0.05) return null;
      da = ((b.x - a.x) * tb.z - (b.z - a.z) * tb.x) / cross;
      db = (ta.x * (b.z - a.z) - ta.z * (b.x - a.x)) / cross;
      if (da <= 0 || db <= 0) return null;
      turn = Math.acos(Math.max(-1, Math.min(1, ta.x * tb.x + ta.z * tb.z)));
      const want = Math.min(SLIP.MAX_TANGENT, SLIP.RADIUS * Math.tan(turn / 2));
      endN += (want - da) * u.z;
      endE += (want - db) * v.x;
    }
    if (
      !highwayRunsAt(n, endN + sa * SLIP.LEAD, simplex, constants) ||
      !highwayRunsAt(ew, endE + sb * SLIP.LEAD, simplex, constants)
    ) {
      return null;
    }
    const w = ((4 / 3) * Math.tan(turn / 4)) / Math.tan(turn / 2);
    const p1 = {x: a.x + ta.x * da * w, z: a.z + ta.z * da * w};
    const p2 = {x: b.x - tb.x * db * w, z: b.z - tb.z * db * w};
    const curve = (t) => {
      const s = 1 - t;
      const w0 = s * s * s;
      const w1 = 3 * s * s * t;
      const w2 = 3 * s * t * t;
      const w3 = t * t * t;
      return {
        x: w0 * a.x + w1 * p1.x + w2 * p2.x + w3 * b.x,
        z: w0 * a.z + w1 * p1.z + w2 * p2.z + w3 * b.z,
      };
    };
    const pts = [{x: a.x - ta.x * SLIP.LEAD, z: a.z - ta.z * SLIP.LEAD}];
    const steps = Math.max(4, Math.round((da + db) / SLIP.STEP));
    for (let i = 0; i <= steps; i++) pts.push(curve(i / steps));
    pts.push({x: b.x + tb.x * SLIP.LEAD, z: b.z + tb.z * SLIP.LEAD});
    // Where the roads bend hard just there, the curve can come out kinked
    // or cut back across a highway: no slip road at that corner
    let heading = null;
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[i - 1];
      const hd = Math.atan2(p.x - q.x, p.z - q.z);
      if (heading !== null) {
        let turnBy = Math.abs(hd - heading);
        if (turnBy > Math.PI) turnBy = Math.PI * 2 - turnBy;
        if (turnBy * SLIP.MIN_RADIUS > Math.hypot(p.x - q.x, p.z - q.z)) {
          return null;
        }
      }
      heading = hd;
      if (i > 2 && i < pts.length - 3) {
        const offN = Math.abs(p.x - getRoadCenterX(p.z, n));
        const offE = Math.abs(p.z - roadCenter(ew, p.x));
        if (Math.min(offN, offE) < SLIP_OFFSET - 1) return null;
      }
    }
    for (const p of pts) {
      const land = getElevation(p.x, p.z, simplex, constants, null, {
        ignoreRivers: true,
        ignoreRoads: true,
        forRoad: true,
      });
      if (land < water + 2) return null;
      // Nor over an airfield's ground or across its access road, which
      // are shaped after them
      if (isOnAirport(p.x, p.z, AIRPORT_FALLOFF + SLIP.MAX_WALL)) return null;
      for (const r of ACCESS_ROADS) {
        if (
          Math.abs(p.z - r.z) < ACCESS_ROAD_CORE + SLIP.MAX_WALL &&
          p.x > r.minX - 1500 &&
          p.x < r.maxX + 1500
        ) {
          return null;
        }
      }
      p.y = highwayY(p.x, p.z, simplex, constants, null) - SLIP.DIP;
    }
    return pts;
  }

  // Every slip road ({pts, minX, maxX, minZ, maxZ}), cached per world
  let _slipRoads = null;
  let _slipRoadsSimplex = null;
  let _slipRoadsEpoch = -1;
  let _slipRoadsSeed = null;
  let _slipRoadsContinent = null;
  function slipRoads(simplex, constants) {
    const epoch = noiseEpoch(simplex);
    if (
      _slipRoadsSimplex === simplex &&
      _slipRoadsEpoch === epoch &&
      _slipRoadsSeed === exports.WORLD_SEED &&
      _slipRoadsContinent === exports.CONTINENT
    ) {
      return _slipRoads;
    }
    _slipRoadsSimplex = simplex;
    _slipRoadsEpoch = epoch;
    _slipRoadsSeed = exports.WORLD_SEED;
    _slipRoadsContinent = exports.CONTINENT;
    _slipRoads = [];
    // Where each east-west road crosses the north-south ones
    const crossings = [];
    for (let n = 0; n <= ROAD_LAST; n++) {
      const c = highwayCrossing(n);
      if (
        c.x <= ROAD_EW_WEST ||
        c.x >= ROAD_EW_EAST ||
        !highwayRunsAt(n, c.z, simplex, constants) ||
        !highwayRunsAt(ROAD_EW, c.x, simplex, constants)
      ) {
        continue;
      }
      crossings.push({n, c, ew: ROAD_EW});
    }
    // The coast ones' (two of each one's its ends, T junctions: only the
    // corners on its side get one, as it doesn't run past them)
    for (const road of COAST_ROADS) {
      const line = coastRoadLine(road);
      if (line) {
        line.crossings.forEach((x, n) => {
          crossings.push({n, c: {x, z: coastRoadZ(road, x)}, ew: road});
        });
      }
    }
    // Not kept while a coast road is still being traced (its trace
    // reaches here through the airfields' heights), nor while they're off
    // as the landmarks are placed (pyramidSite and the rest look at the
    // ground, which reaches here), or they'd be left without its own: the
    // terrain workers, which place no landmarks first, would then fill the
    // ground up to slip roads the main thread never drew, burying the coast
    // road at the crossing
    if (tracingCoast.size || coastRoadsOff > 0) _slipRoadsSimplex = null;
    for (const {n, c, ew} of crossings) {
      for (const sa of [-1, 1]) {
        for (const sb of [-1, 1]) {
          const pts = buildSlipRoad(n, c, sa, sb, simplex, constants, ew);
          if (!pts) continue;
          const xs = pts.map((p) => p.x);
          const zs = pts.map((p) => p.z);
          _slipRoads.push({
            n,
            pts,
            minX: Math.min(...xs),
            maxX: Math.max(...xs),
            minZ: Math.min(...zs),
            maxZ: Math.max(...zs),
          });
        }
      }
    }
    return _slipRoads;
  }

  // How far (x, z) is from slip road s's centre line, if within `reach` of
  // its bounds (else Infinity)
  function slipRoadDistance(s, x, z, reach) {
    if (
      x < s.minX - reach ||
      x > s.maxX + reach ||
      z < s.minZ - reach ||
      z > s.maxZ + reach
    ) {
      return Infinity;
    }
    let best = Infinity;
    const pts = s.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.max(
        0,
        Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz))
      );
      const ex = x - (a.x + dx * t);
      const ez = z - (a.z + dz * t);
      best = Math.min(best, ex * ex + ez * ez);
    }
    return Math.sqrt(best);
  }

  // Slip roads can only be near the cross-country highway's line, where
  // it crosses the north-south ones (x < 0), or the coast ones'
  function nearSlipRoads(x, z) {
    if (x >= 2000) return false;
    if (Math.abs(z - ROAD_EW_BASE_Z) < 7000) return true;
    for (const road of COAST_ROADS) {
      const line = coastRoadLine(road);
      if (
        line &&
        x > line.xStart - 2000 &&
        x < line.xEnd + 2000 &&
        z > line.minZ - 2000 &&
        z < line.maxZ + 2000
      ) {
        return true;
      }
    }
    return false;
  }

  // Whether (x, z) is on a slip road, plus margin: props stay off it
  function isOnSlipRoad(x, z, margin, simplex, constants) {
    if (!nearSlipRoads(x, z)) return false;
    const reach = SLIP.HALF + margin;
    for (const s of slipRoads(simplex, constants)) {
      if (slipRoadDistance(s, x, z, reach) <= reach) return true;
    }
    return false;
  }

  // The ground at (x, z), natural height h, cut or filled to the slip
  // roads' height near them (getElevation)
  function carveSlipRoads(h, x, z, simplex, constants, lerp) {
    if (!nearSlipRoads(x, z)) return h;
    const reach = SLIP.CORE + SLIP.MAX_WALL;
    for (const s of slipRoads(simplex, constants)) {
      const d = slipRoadDistance(s, x, z, reach);
      if (d >= reach) continue;
      // Just under the deck, as on an access road
      const target = highwayY(x, z, simplex, constants, lerp) - 1.5;
      const wall = Math.min(
        SLIP.MAX_WALL,
        SLIP.WALL + 1.5 * Math.abs(h - target)
      );
      const k = 1 - smoothRamp(d, SLIP.CORE, SLIP.CORE + wall);
      if (k > 0) h = lerp(h, target, k);
    }
    return h;
  }

  // --- CROSSROADS TOWNS & THE FERRIS WHEEL ---
  // Market towns where the cross-country highway (ROAD_EW) crosses a
  // north-south highway (0..5), named from east to west (#195). Crossings in
  // the western alien land or out in open lakes where houses cannot stand are
  // left out so the map and terrain-gen.js agree on which towns exist.
  const TOWN_NAMES = [
    'Midway',
    'Spindle',
    'Cadence',
    'Terrace',
    'Haven',
    'Quarry',
  ];
  const TOWN_RADIUS = 650;
  const TOWN_RADIUS_MIN = 380;
  const TOWN_LOT_OFFSETS = [-330, -210, -90, 90, 210, 330];
  const TOWN_MIN_VIABLE_LOTS = 6;
  const _townSites = new WeakMap();
  let _findingTowns = false;

  function townFieldHash(a, b, c) {
    let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ c;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function townSites(simplex, constants) {
    if (!simplex || exports.customMap) return [];
    const epoch = noiseEpoch(simplex);
    const worldSeed = exports.WORLD_SEED;
    const continentVal = exports.CONTINENT;
    const cached = _townSites.get(simplex);
    if (
      cached &&
      cached.epoch === epoch &&
      cached.worldSeed === worldSeed &&
      cached.continent === continentVal
    ) {
      return cached.list;
    }
    const consts = constants || {WATER_LEVEL: 40, MOUNTAIN_LEVEL: 180};
    const water = consts.WATER_LEVEL || 40;
    const hadRoadNoise = roadNoise;
    if (!roadNoise) roadNoise = simplex;
    _findingTowns = true;
    coastRoadsOff++;
    const byRoad = new Map();
    const list = [];
    try {
      for (let n = 0; n < TOWN_NAMES.length && n <= ROAD_LAST; n++) {
        const c = highwayCrossing(n);
        if (
          c.x <= ROAD_EW_WEST ||
          c.x >= ROAD_EW_EAST ||
          !highwayRunsAt(n, c.z, simplex, consts) ||
          !highwayRunsAt(ROAD_EW, c.x, simplex, consts)
        ) {
          continue;
        }
        let viable = 0;
        for (const dx of TOWN_LOT_OFFSETS) {
          for (const dz of TOWN_LOT_OFFSETS) {
            const px = c.x + dx;
            const pz = c.z + dz;
            if (
              alienAt(px, pz, simplex) > 0.3 ||
              swampFactorAt(px, pz, simplex) > 0.2
            ) {
              continue;
            }
            const h0 = getElevation(px, pz, simplex, consts, null, {
              ignoreRoads: true,
              ignoreAirports: true,
            });
            if (h0 < water + 3 || h0 > 460) continue;
            const hx = getElevation(px + 12, pz, simplex, consts, null, {
              ignoreRoads: true,
              ignoreAirports: true,
            });
            const hz = getElevation(px, pz + 12, simplex, consts, null, {
              ignoreRoads: true,
              ignoreAirports: true,
            });
            if (Math.max(Math.abs(hx - h0), Math.abs(hz - h0)) <= 4.5) {
              viable++;
            }
          }
        }
        if (viable < TOWN_MIN_VIABLE_LOTS) continue;
        const dxdz =
          (getRoadCenterX(c.z + 50, n) - getRoadCenterX(c.z - 50, n)) / 100;
        const seedInt = exports.WORLD_SEED | 0;
        const town = {
          n,
          name: TOWN_NAMES[n],
          x: c.x,
          z: c.z,
          angle: Math.atan(dxdz),
          seed: Math.floor(townFieldHash(seedInt, n, 8101) * 4294967296),
          radius:
            n === 0
              ? TOWN_RADIUS
              : TOWN_RADIUS_MIN +
                townFieldHash(seedInt, n, 8102) *
                  (TOWN_RADIUS - 60 - TOWN_RADIUS_MIN),
        };
        byRoad.set(n, town);
        list.push(town);
      }
    } finally {
      _findingTowns = false;
      coastRoadsOff--;
      if (!hadRoadNoise) roadNoise = null;
    }
    _townSites.set(simplex, {
      epoch,
      worldSeed,
      continent: continentVal,
      byRoad,
      list,
    });
    return list;
  }

  function townAt(n, simplex, constants) {
    if (!simplex || exports.customMap || n < 0 || n >= TOWN_NAMES.length) {
      return null;
    }
    townSites(simplex, constants);
    return _townSites.get(simplex)?.byRoad.get(n) || null;
  }

  // Shared civic plaza / town green placement across the six market towns:
  // - 0 Midway: fairground green & Ferris wheel
  // - 1 Spindle: giant 10-blade folk-art wind-spinner & pinwheel plaza
  // - 2 Cadence: live 4-faced civic clock tower & promenade bandstand green
  // - 3 Terrace: three-tier turquoise fountain & 3-storey glass conservatory
  // - 4 Haven: copper mooring dome & wind-tethered patchwork airship
  // - 5 Quarry: 3-lift braced timber mine headframe & shaft collar square
  const FERRIS_BED = 84;
  const FERRIS_BED_EDGE = 135;
  const FERRIS_CLEAR_RADIUS = 58;
  const TOWN_PLAZA_SPECS = [
    {
      kind: 'ferris',
      bed: FERRIS_BED,
      bedEdge: FERRIS_BED_EDGE,
      probeRadius: 52,
      clearRadius: FERRIS_CLEAR_RADIUS,
      streetStop: 46,
      grassClear: 0,
      sideBiasU: 1,
      elevWeight: 0.22,
    },
    {
      kind: 'spindle',
      bed: 78,
      bedEdge: 126,
      probeRadius: 48,
      clearRadius: 54,
      streetStop: 44,
      grassClear: 45,
      sideBiasU: -1,
      elevWeight: 0.06,
    },
    {
      kind: 'cadence',
      bed: 82,
      bedEdge: 130,
      probeRadius: 50,
      clearRadius: 56,
      streetStop: 46,
      grassClear: 47,
      sideBiasU: 1,
      elevWeight: 0.05,
    },
    {
      kind: 'terrace',
      bed: 80,
      bedEdge: 128,
      probeRadius: 50,
      clearRadius: 56,
      streetStop: 46,
      grassClear: 47,
      sideBiasU: -1,
      elevWeight: 0.06,
    },
    {
      kind: 'haven',
      bed: 80,
      bedEdge: 128,
      probeRadius: 48,
      clearRadius: 55,
      streetStop: 45,
      grassClear: 46,
      sideBiasU: -1,
      elevWeight: 0.05,
    },
    {
      kind: 'quarry',
      bed: 78,
      bedEdge: 126,
      probeRadius: 48,
      clearRadius: 54,
      streetStop: 44,
      grassClear: 45,
      sideBiasU: 1,
      elevWeight: 0.03,
    },
  ];
  const TOWN_PLAZA_MAX_SPREAD = 26;
  const TOWN_PLAZA_DIRS = [[0, 0]];
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    TOWN_PLAZA_DIRS.push([Math.cos(a), Math.sin(a)]);
  }
  const FERRIS_CANDIDATES = [];
  for (let u = -520; u <= 560; u += 80) {
    for (let v = -520; v <= 520; v += 80) {
      const r = Math.hypot(u, v);
      if (r < 220 || r > 560) continue;
      FERRIS_CANDIDATES.push([u, v, r]);
    }
  }
  const TOWN_PLAZA_GRID = [];
  for (let u = -520; u <= 520; u += 80) {
    for (let v = -520; v <= 520; v += 80) {
      const r = Math.hypot(u, v);
      if (r < 185 || r > 560) continue;
      TOWN_PLAZA_GRID.push([u, v, r]);
    }
  }
  const _townPlazaCache = new WeakMap();
  const _plazaHit = {bed: 0, base: 0, r: Infinity, clear: Infinity};
  let _findingTownPlazas = false;
  // The WeakMaps that keep one entry for each world (see worldFacts)
  const WORLD_SITES = [
    _airportHeights,
    _accessRoadEnds,
    _pyramidSites,
    _dragonSites,
    _xmasSites,
    _portalSites,
    _townSites,
    _townPlazaCache,
  ];

  function findSingleTownPlaza(town, spec, simplex, consts, water, lerp) {
    const townSlips = [];
    for (const sa of [-1, 1]) {
      for (const sb of [-1, 1]) {
        const pts = buildSlipRoad(
          town.n,
          {x: town.x, z: town.z},
          sa,
          sb,
          simplex,
          consts
        );
        if (!pts) continue;
        const xs = pts.map((p) => p.x);
        const zs = pts.map((p) => p.z);
        townSlips.push({
          pts,
          minX: Math.min(...xs),
          maxX: Math.max(...xs),
          minZ: Math.min(...zs),
          maxZ: Math.max(...zs),
        });
      }
    }
    const slipReach = SLIP.HALF + spec.bedEdge;
    const roadClearMin = town.n === 0 ? 145 : 132;
    const maxAlien = town.n === 0 ? 0.2 : 0.3;
    const minAboveWater = town.n === 0 ? 4 : 3;
    const cos = Math.cos(town.angle);
    const sin = Math.sin(town.angle);
    const candidates = town.n === 0 ? FERRIS_CANDIDATES : TOWN_PLAZA_GRID;
    const innerLimit =
      town.n === 0 ? 560 : Math.max(255, Math.min(355, town.radius * 0.66));
    const targetR = town.n === 0 ? 290 : Math.min(240, town.radius * 0.48);
    const outerSlope = town.n === 0 ? 0.45 : 0.95;
    const radialWeight = town.n === 0 ? 0.08 : 0.25;
    let bestCost = Infinity;
    let site = null;
    let fallback = null;
    let bestFallbackSpread = Infinity;

    for (const [u, v, r] of candidates) {
      const cx = town.x + u * cos + v * sin;
      const cz = town.z - u * sin + v * cos;
      if (
        Math.abs(cx - getRoadCenterX(cz, town.n)) < roadClearMin ||
        Math.abs(cz - getRoadCenterZ(cx)) < roadClearMin ||
        isOnAirport(cx, cz, 160) ||
        townSlips.some(
          (s) => slipRoadDistance(s, cx, cz, slipReach) <= slipReach
        )
      ) {
        continue;
      }
      let ok = true;
      let minH = Infinity;
      let maxH = -Infinity;
      let sum = 0;
      for (const [ux, uz] of TOWN_PLAZA_DIRS) {
        const px = cx + ux * spec.probeRadius;
        const pz = cz + uz * spec.probeRadius;
        if (
          alienAt(px, pz, simplex) > maxAlien ||
          swampFactorAt(px, pz, simplex) > 0.18
        ) {
          ok = false;
          break;
        }
        const h = getElevation(px, pz, simplex, consts, lerp, {
          ignoreSlipRoads: true,
        });
        if (h < water + minAboveWater || h > 520) {
          ok = false;
          break;
        }
        minH = Math.min(minH, h);
        maxH = Math.max(maxH, h);
        sum += h;
      }
      if (!ok) continue;
      const spread = maxH - minH;
      const avgH = sum / TOWN_PLAZA_DIRS.length;
      const cand = {
        n: town.n,
        name: town.name,
        kind: spec.kind,
        x: cx,
        z: cz,
        base: avgH,
        yaw: Math.atan2(town.x - cx, town.z - cz),
        bed: spec.bed,
        bedEdge: spec.bedEdge,
        clearRadius: spec.clearRadius,
        streetStop: spec.streetStop,
        grassClear: spec.grassClear,
      };
      const outerPenalty = r > innerLimit ? (r - innerLimit) * outerSlope : 0;
      if (spread + outerPenalty * 0.25 < bestFallbackSpread) {
        bestFallbackSpread = spread + outerPenalty * 0.25;
        fallback = cand;
      }
      if (spread > TOWN_PLAZA_MAX_SPREAD) continue;

      let framingBonus = 0;
      if (town.n > 0) {
        for (const [fu, fv] of [
          [-96, 0],
          [96, 0],
          [0, -80],
          [0, 80],
        ]) {
          const nx = cx + fu * cos + fv * sin;
          const nz = cz - fu * sin + fv * cos;
          if (
            Math.abs(nx - getRoadCenterX(nz, town.n)) > 55 &&
            Math.abs(nz - getRoadCenterZ(nx)) > 55
          ) {
            const nh = getElevation(nx, nz, simplex, consts, lerp, {
              ignoreSlipRoads: true,
            });
            if (nh >= water + 3 && Math.abs(nh - avgH) < 18) framingBonus += 5;
          }
        }
      }

      const sidePenalty =
        town.n === 0 ? (u > 0 ? 0 : 35) : u * spec.sideBiasU > 0 ? 0 : 18;
      const cost =
        spread * 2.8 +
        (avgH - water) * spec.elevWeight +
        Math.abs(r - targetR) * radialWeight +
        outerPenalty +
        sidePenalty -
        framingBonus;
      if (cost < bestCost) {
        bestCost = cost;
        site = cand;
      }
    }
    return site ?? fallback;
  }

  function townPlazaSites(simplex, constants, lerp) {
    if (!simplex || exports.customMap) return [];
    const epoch = noiseEpoch(simplex);
    const worldSeed = exports.WORLD_SEED;
    const continentVal = exports.CONTINENT;
    const cached = _townPlazaCache.get(simplex);
    if (
      cached &&
      cached.epoch === epoch &&
      cached.worldSeed === worldSeed &&
      cached.continent === continentVal
    ) {
      return cached.list;
    }
    const consts =
      constants && constants.WATER_LEVEL !== undefined
        ? constants
        : {WATER_LEVEL: 40, MOUNTAIN_LEVEL: 180};
    const lerpFn = lerp || ((a, b, t) => a + (b - a) * t);
    const towns = townSites(simplex, consts);
    if (!towns.length) {
      const empty = {
        epoch,
        worldSeed,
        continent: continentVal,
        list: [],
        byTown: new Map(),
        minX: 0,
        maxX: -1,
        minZ: 0,
        maxZ: -1,
      };
      _townPlazaCache.set(simplex, empty);
      return empty.list;
    }
    const water = consts.WATER_LEVEL || 40;
    const hadRoadNoise = roadNoise;
    if (!roadNoise) roadNoise = simplex;
    _findingTownPlazas = true;
    coastRoadsOff++;
    const list = [];
    const byTown = new Map();
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    try {
      for (const town of towns) {
        const spec = TOWN_PLAZA_SPECS[town.n];
        if (!spec) continue;
        const site = findSingleTownPlaza(
          town,
          spec,
          simplex,
          consts,
          water,
          lerpFn
        );
        if (!site) continue;
        list.push(site);
        byTown.set(town.n, site);
        minX = Math.min(minX, site.x - site.bedEdge);
        maxX = Math.max(maxX, site.x + site.bedEdge);
        minZ = Math.min(minZ, site.z - site.bedEdge);
        maxZ = Math.max(maxZ, site.z + site.bedEdge);
      }
    } finally {
      _findingTownPlazas = false;
      coastRoadsOff--;
      if (!hadRoadNoise) roadNoise = null;
    }
    _townPlazaCache.set(simplex, {
      epoch,
      worldSeed,
      continent: continentVal,
      list,
      byTown,
      minX,
      maxX,
      minZ,
      maxZ,
    });
    return list;
  }

  function townPlazaSite(n, simplex, constants, lerp) {
    if (
      !simplex ||
      exports.customMap ||
      n < 0 ||
      n >= TOWN_PLAZA_SPECS.length
    ) {
      return null;
    }
    townPlazaSites(simplex, constants, lerp);
    return _townPlazaCache.get(simplex)?.byTown.get(n) || null;
  }

  function ferrisWheelSite(simplex, constants, lerp) {
    return townPlazaSite(0, simplex, constants, lerp);
  }

  function townPlazaAt(x, z, simplex, constants, lerp) {
    _plazaHit.bed = 0;
    _plazaHit.r = Infinity;
    _plazaHit.clear = Infinity;
    if (_findingTownPlazas || _findingTowns) return false;
    if (x < -62000 || x > -500 || z < -4500 || z > 6500) return false;
    const list = townPlazaSites(simplex, constants, lerp);
    const cached = _townPlazaCache.get(simplex);
    if (
      !list.length ||
      x < cached.minX ||
      x > cached.maxX ||
      z < cached.minZ ||
      z > cached.maxZ
    ) {
      return false;
    }
    for (let i = 0; i < list.length; i++) {
      const site = list[i];
      const dx = x - site.x;
      if (Math.abs(dx) > site.bedEdge) continue;
      const dz = z - site.z;
      if (Math.abs(dz) > site.bedEdge) continue;
      const r = Math.hypot(dx, dz);
      if (r >= site.bedEdge) continue;
      _plazaHit.bed = 1 - smoothRamp(r, site.bed, site.bedEdge);
      _plazaHit.base = site.base;
      _plazaHit.r = r;
      _plazaHit.clear = r - site.clearRadius;
      return true;
    }
    return false;
  }

  function applyTownPlazaBed(n, x, z, simplex, constants, lerp) {
    return townPlazaAt(x, z, simplex, constants, lerp)
      ? lerp(n, _plazaHit.base, _plazaHit.bed)
      : n;
  }

  function townPlazaClearance(x, z, simplex, constants) {
    return townPlazaAt(x, z, simplex, constants) ? _plazaHit.clear : Infinity;
  }

  function ferrisWheelDistance(x, z, simplex, constants) {
    const site = ferrisWheelSite(simplex, constants);
    if (!site) return Infinity;
    const dx = x - site.x;
    const dz = z - site.z;
    if (Math.abs(dx) > site.bedEdge || Math.abs(dz) > site.bedEdge) {
      return Infinity;
    }
    const r = Math.hypot(dx, dz);
    return r < site.bedEdge ? r : Infinity;
  }

  function sampleRoadSegment(
    seg,
    x,
    z,
    out,
    vehicleY = null,
    sampleState = null
  ) {
    const dx = seg.x1 - seg.x0;
    const dz = seg.z1 - seg.z0;
    const lengthSq = dx * dx + dz * dz;
    const length = Math.sqrt(lengthSq);
    const halfWidth = (seg.halfWidth ?? ROAD_WIDTH) + 2;
    const along = ((x - seg.x0) * dx + (z - seg.z0) * dz) / lengthSq;
    const pad = halfWidth / length;
    if (along < -pad || along > 1 + pad) return false;
    const t = Math.min(1, Math.max(0, along));
    const across = Math.hypot(x - (seg.x0 + dx * t), z - (seg.z0 + dz * t));
    if (across > halfWidth) return false;

    const grade = (seg.y1 - seg.y0) / length;
    const height =
      seg.y0 + (seg.y1 - seg.y0) * t + 0.75 * Math.sqrt(1 + grade * grade);
    const slopeX = (grade * dx) / length;
    const slopeZ = (grade * dz) / length;
    const isInside = along >= 0 && along <= 1;

    if (vehicleY !== null && sampleState) {
      const dist = Math.abs(height - vehicleY);
      if (sampleState.found) {
        if (
          !sampleState.bestInside &&
          isInside &&
          dist < sampleState.bestDist + 5
        ) {
          // Upgrade to interior segment match
        } else if (
          sampleState.bestInside &&
          !isInside &&
          sampleState.bestDist < dist + 5
        ) {
          return false;
        } else if (dist >= sampleState.bestDist) {
          return false;
        }
      }
      sampleState.bestDist = dist;
      sampleState.bestInside = isInside;
    } else if (sampleState && sampleState.found && height <= out.height) {
      return false;
    }

    out.height = height;
    out.slopeX = slopeX;
    out.slopeZ = slopeZ;
    // Which side of the centre line, and the way across the road (unit
    // normal), for keeping the buggy inside a bridge's railings
    out.normalX = -dz / length;
    out.normalZ = dx / length;
    out.across =
      (x - (seg.x0 + dx * t)) * out.normalX +
      (z - (seg.z0 + dz * t)) * out.normalZ;
    out.halfWidth = seg.halfWidth ?? ROAD_WIDTH;
    out.rails = !!seg.rails;
    out.dirt = !!seg.dirt;
    if (sampleState) sampleState.found = true;
    return true;
  }

  // Distance from (x, z) to the nearest highway's centre line, measured
  // square to the road (getRoadFactor measures straight along x or z, which
  // reads too far wherever the road runs at an angle), capped at 150: plenty
  // for keeping things off the road. The roads turn up to about 70° off
  // their axis (a slope of 2.5), so 400 along the axis is always past that.
  function highwayDistance(x, z) {
    // The coast railway too, as wide as a highway from its middle less a bit
    // (and the cable car's strip, narrower still, and the race track)
    return Math.min(
      roadDistance(x, z),
      railDistance(x, z) + 12,
      cableDistance(x, z) + 16,
      raceTrackDistance(x, z),
      golfDistance(x, z)
    );
  }

  // The same for the highways alone
  function roadDistance(x, z) {
    let dist = 150;
    const n = Math.round((x - ROAD_BASE_X) / ROAD_SPACING);
    // The neighbouring highways too: one can swing past the halfway line
    for (let m = n - 1; m <= n + 1; m++) {
      if (m < 0 || m > ROAD_LAST) continue;
      const off = Math.abs(x - getRoadCenterX(z, m));
      if (off >= 400) continue;
      const slope = (getRoadCenterX(z + 2, m) - getRoadCenterX(z - 2, m)) / 4;
      dist = Math.min(dist, off / Math.hypot(1, slope));
    }
    if (x > ROAD_EW_WEST && x < ROAD_EW_EAST) {
      const off = Math.abs(z - getRoadCenterZ(x));
      if (off < 400) {
        const slope = (getRoadCenterZ(x + 2) - getRoadCenterZ(x - 2)) / 4;
        dist = Math.min(dist, off / Math.hypot(1, slope));
      }
    }
    const east = eastRoadOffset(x, z, 400);
    if (east < 400) {
      const slope = (eastRoadX(z + 2) - eastRoadX(z - 2)) / 4;
      dist = Math.min(dist, east / Math.hypot(1, slope));
    }
    for (const m of COAST_ROADS) {
      const off = coastRoadOffset(m, x, z, 400);
      if (off >= 400) continue;
      const slope = (coastRoadZ(m, x + 2) - coastRoadZ(m, x - 2)) / 4;
      dist = Math.min(dist, off / Math.hypot(1, slope));
    }
    return dist;
  }

  // Conservative chunk-level AABB test for whether any point in
  // [minX, maxX] x [minZ, maxZ] can have highwayDistance(x, z) < 150.
  function boxNearHighway(minX, maxX, minZ, maxZ) {
    if (!roadNoise) return false;
    const rail = railLine();
    if (rail && maxZ > -16700 && minZ < 2300) {
      for (let i = 0; i < rail.n; i += 4) {
        if (
          rail.x[i] > minX - 300 &&
          rail.x[i] < maxX + 300 &&
          rail.z[i] > minZ - 300 &&
          rail.z[i] < maxZ + 300
        ) {
          return true;
        }
      }
    }
    for (const track of raceTracks()) {
      if (
        maxX > track.minX - 200 &&
        minX < track.maxX + 200 &&
        maxZ > track.minZ - 200 &&
        minZ < track.maxZ + 200
      ) {
        return true;
      }
    }
    if (
      GOLF_ON &&
      maxX > ISLAND_BOX.minX &&
      minX < ISLAND_BOX.maxX &&
      maxZ > ISLAND_BOX.minZ &&
      minZ < ISLAND_BOX.maxZ
    ) {
      return true;
    }
    for (const hole of golfCourse()) {
      const x1 = hole.x + hole.dx * hole.length;
      const z1 = hole.z + hole.dz * hole.length;
      if (
        maxX > Math.min(hole.x, x1) - 620 &&
        minX < Math.max(hole.x, x1) + 620 &&
        maxZ > Math.min(hole.z, z1) - 620 &&
        minZ < Math.max(hole.z, z1) + 620
      ) {
        return true;
      }
    }
    for (const way of cableLines()) {
      if (
        maxX > Math.min(way.x0, way.x1) - 200 &&
        minX < Math.max(way.x0, way.x1) + 200 &&
        maxZ > Math.min(way.z0, way.z1) - 200 &&
        minZ < Math.max(way.z0, way.z1) + 200
      ) {
        return true;
      }
      const {round} = way;
      if (
        round &&
        maxX > round.x0 &&
        minX < round.x1 &&
        maxZ > round.z0 &&
        minZ < round.z1
      ) {
        return true;
      }
    }
    const mStart = Math.max(
      0,
      Math.round((maxX - ROAD_BASE_X) / ROAD_SPACING) - 1
    );
    const mEnd = Math.min(
      ROAD_LAST,
      Math.round((minX - ROAD_BASE_X) / ROAD_SPACING) + 1
    );
    for (let m = mStart; m <= mEnd; m++) {
      for (let z = minZ; ; z += 200) {
        const sz = z < maxZ ? z : maxZ;
        const cx = getRoadCenterX(sz, m);
        if (cx >= minX - 1000 && cx <= maxX + 1000) return true;
        if (sz >= maxZ) break;
      }
    }
    if (maxX > ROAD_EW_WEST && minX < ROAD_EW_EAST) {
      const x0 = Math.max(minX, ROAD_EW_WEST);
      const x1 = Math.min(maxX, ROAD_EW_EAST);
      for (let x = x0; ; x += 200) {
        const sx = x < x1 ? x : x1;
        const cz = getRoadCenterZ(sx);
        if (cz >= minZ - 1000 && cz <= maxZ + 1000) return true;
        if (sx >= x1) break;
      }
    }
    const eLine = eastRoadLine();
    if (
      eLine &&
      maxZ >= eLine.zStart &&
      minZ <= eLine.zEnd &&
      maxX >= eLine.minX - 400 &&
      minX <= eLine.maxX + 400
    ) {
      const z0 = Math.max(minZ, eLine.zStart);
      const z1 = Math.min(maxZ, eLine.zEnd);
      for (let z = z0; ; z += 250) {
        const sz = z < z1 ? z : z1;
        const cx = eastRawX(eLine, sz);
        if (cx >= minX - 800 && cx <= maxX + 800) return true;
        if (sz >= z1) break;
      }
    }
    for (const m of COAST_ROADS) {
      const cLine = coastRoadLine(m);
      if (
        cLine &&
        maxX >= cLine.xStart &&
        minX <= cLine.xEnd &&
        maxZ >= cLine.minZ - 400 &&
        minZ <= cLine.maxZ + 400
      ) {
        const x0 = Math.max(minX, cLine.xStart);
        const x1 = Math.min(maxX, cLine.xEnd);
        for (let x = x0; ; x += 250) {
          const sx = x < x1 ? x : x1;
          const cz = coastRawZ(cLine, sx);
          if (cz >= minZ - 800 && cz <= maxZ + 800) return true;
          if (sx >= x1) break;
        }
      }
    }
    return false;
  }

  // Conservative chunk-level AABB test for whether any point in
  // [minX, maxX] x [minZ, maxZ] can trigger isOnSlipRoad(x, z, margin, ...).
  function boxNearSlipRoad(
    minX,
    maxX,
    minZ,
    maxZ,
    maxMargin,
    simplex,
    constants
  ) {
    if (minX >= 2000) return false;
    let maybe = maxZ > ROAD_EW_BASE_Z - 7000 && minZ < ROAD_EW_BASE_Z + 7000;
    if (!maybe) {
      for (const road of COAST_ROADS) {
        const line = coastRoadLine(road);
        if (
          line &&
          maxX > line.xStart - 2000 &&
          minX < line.xEnd + 2000 &&
          maxZ > line.minZ - 2000 &&
          minZ < line.maxZ + 2000
        ) {
          maybe = true;
          break;
        }
      }
    }
    if (!maybe) return false;
    const reach = SLIP.HALF + maxMargin;
    for (const s of slipRoads(simplex, constants)) {
      if (
        maxX >= s.minX - reach &&
        minX <= s.maxX + reach &&
        maxZ >= s.minZ - reach &&
        minZ <= s.maxZ + reach
      ) {
        return true;
      }
    }
    return false;
  }

  // Returns a [0, 1] factor indicating how much a point is on the road.
  // 1.0 = fully on road, 0.0 = outside road + shoulder.
  function getRoadFactor(x, z) {
    // Determine the closest highway index `n` mathematically.
    // The road is at ROAD_BASE_X + n * ROAD_SPACING + sweep.
    // We can estimate `n` by ignoring the sweep first (which is max +/- 3000).
    const n = Math.round((x - ROAD_BASE_X) / ROAD_SPACING);
    let dist = Infinity;
    // Now get the exact center X of the closest highway
    if (n >= 0 && n <= ROAD_LAST) dist = Math.abs(x - getRoadCenterX(z, n));
    // And the cross-country one
    if (x > ROAD_EW_WEST && x < ROAD_EW_EAST) {
      dist = Math.min(dist, Math.abs(z - getRoadCenterZ(x)));
    }
    dist = Math.min(dist, eastRoadOffset(x, z, ROAD_WIDTH + ROAD_SHOULDER));
    dist = Math.min(dist, coastRoadsOffset(x, z, ROAD_WIDTH + ROAD_SHOULDER));

    if (dist <= ROAD_WIDTH) {
      return 1.0;
    } else if (dist <= ROAD_WIDTH + ROAD_SHOULDER) {
      // Smooth shoulder falloff
      const t = (dist - ROAD_WIDTH) / ROAD_SHOULDER;
      return 1.0 - t * t * (3 - 2 * t); // Smoothstep
    }
    return 0.0;
  }

  exports.getBiome = getBiome;
  exports.SNOW_START_LAT = SNOW_START_LAT;
  exports.SNOW_FULL_LAT = SNOW_FULL_LAT;
  exports.FALL_START_LAT = FALL_START_LAT;
  exports.FALL_FULL_LAT = FALL_FULL_LAT;
  exports.FALL_BARE_LAT = FALL_BARE_LAT;
  exports.fallTurnAt = fallTurnAt;
  exports.fallBareAt = fallBareAt;
  exports.snowFactorAt = snowFactorAt;
  exports.CONTINENT_NAMES = CONTINENTS.map((c) => c.name);
  exports.snowNoiseShift = snowNoiseShift;
  exports.snowWobble = snowWobble;
  exports.desertShift = desertShift;
  exports.swampFactorAt = swampFactorAt;
  exports.PLATEAU_RISE = PLATEAU_RISE;
  exports.landformAt = landformAt;
  exports.SALT_PAN_RISE = SALT_PAN_RISE;
  exports.saltPanAt = saltPanAt;
  exports.LAKE_ICE_RISE = LAKE_ICE_RISE;
  exports.alienAt = alienAt;
  exports.basaltColumnAt = basaltColumnAt;
  // One column of the honeycomb by its place in it (arches-logic.js looks
  // for neighbours of the same height to lay a fallen column across)
  exports.basaltCell = (col, row, simplex) =>
    basaltColumn(col, row, getBasaltSalt(simplex), simplex);
  exports.BASALT_CELL = BASALT_CELL;
  exports.BASALT_ROW = BASALT_ROW;
  exports.roadClear = roadClear;
  exports.MAP_WIDTH = MAP_WIDTH;
  exports.getElevation = getElevation;
  exports.getRiverCenterZ = getRiverCenterZ;
  exports.getRiverFlow = getRiverFlow;
  exports.getRoadCenterX = getRoadCenterX;
  exports.getRoadCenterZ = getRoadCenterZ;
  exports.roadCenter = roadCenter;
  exports.roadPoint = roadPoint;
  exports.ROAD_EW = ROAD_EW;
  exports.ROAD_EW_BASE_Z = ROAD_EW_BASE_Z;
  exports.ROAD_EW_WEST = ROAD_EW_WEST;
  exports.ROAD_EW_EAST = ROAD_EW_EAST;
  exports.ROAD_EW_END = ROAD_EW_END;
  exports.ROAD_EAST = ROAD_EAST;
  exports.eastRoadSpan = eastRoadSpan;
  exports.eastRoadNear = eastRoadNear;
  exports.ROAD_NORTH = ROAD_NORTH;
  exports.ROAD_SOUTH = ROAD_SOUTH;
  exports.COAST_ROADS = COAST_ROADS;
  exports.coastRoadSpan = coastRoadSpan;
  exports.roadTJunctions = roadTJunctions;
  exports.coastRoadsNear = coastRoadsNear;
  exports.roadAlongX = roadAlongX;
  exports.AIRPORTS = AIRPORTS;
  exports.RUNWAY_LENGTH = RUNWAY_LENGTH;
  exports.RUNWAY_WIDTH = RUNWAY_WIDTH;
  exports.airportLocal = airportLocal;
  exports.isOnAirport = isOnAirport;
  exports.airportDistance = airportDistance;
  exports.getRoadFactor = getRoadFactor;
  exports.highwayDistance = highwayDistance;
  exports.roadDistance = roadDistance;
  exports.boxNearHighway = boxNearHighway;
  exports.boxNearSlipRoad = boxNearSlipRoad;
  exports.highwayHeight = highwayHeight;
  exports.highwayY = highwayY;
  exports.ACCESS_ROADS = ACCESS_ROADS;
  exports.ACCESS_ROAD_WIDTH = ACCESS_ROAD_WIDTH;
  exports.isOnAccessRoad = isOnAccessRoad;
  exports.accessRoadEnds = accessRoadEnds;
  exports.accessRoadDeck = accessRoadDeck;
  exports.sampleRoadSegment = sampleRoadSegment;
  exports.SLIP = SLIP;
  exports.slipRoads = slipRoads;
  exports.isOnSlipRoad = isOnSlipRoad;
  exports.highwayCrossing = highwayCrossing;
  exports.TOWN_NAMES = TOWN_NAMES;
  exports.TOWN_RADIUS = TOWN_RADIUS;
  exports.TOWN_RADIUS_MIN = TOWN_RADIUS_MIN;
  exports.townSites = townSites;
  exports.townAt = townAt;
  exports.FERRIS_BED = FERRIS_BED;
  exports.FERRIS_CLEAR_RADIUS = FERRIS_CLEAR_RADIUS;
  exports.TOWN_PLAZA_SPECS = TOWN_PLAZA_SPECS;
  exports.townPlazaSites = townPlazaSites;
  exports.townPlazaSite = townPlazaSite;
  exports.townPlazaClearance = townPlazaClearance;
  exports.ferrisWheelSite = ferrisWheelSite;
  exports.ferrisWheelDistance = ferrisWheelDistance;
  exports.ROAD_BASE_X = ROAD_BASE_X;
  exports.ROAD_SPACING = ROAD_SPACING;
  exports.ROAD_LAST = ROAD_LAST;
  exports.highwayRunsAt = highwayRunsAt;
  exports.ROAD_WIDTH = ROAD_WIDTH;
  exports.ROAD_SHOULDER = ROAD_SHOULDER;
  exports.lerpAngle = lerpAngle;

  // Export centralized URL parameters
  exports.urlParams = urlParams;
  exports.THEME = THEME;
  exports.SHOW_CLOUDS = SHOW_CLOUDS;
  exports.START_CLOUD_COVER = START_CLOUD_COVER;
  exports.START_CLOUD_HEIGHT = START_CLOUD_HEIGHT;
  exports.START_CLOUD_SPEED = START_CLOUD_SPEED;

  exports.SHOW_OBJECTS = SHOW_OBJECTS;
  exports.setShowObjects = (val) => {
    exports.SHOW_OBJECTS = val;
  };
  exports.MAP_NAME = MAP_NAME;
  exports.PALETTE_INDEX = PALETTE_INDEX;
  exports.SCALE = SCALE;
  exports.parsedLat = parsedLat;
  exports.parsedLon = parsedLon;
  exports.parsedAlt = validAlt;
  exports.START_FREE_CAM = START_FREE_CAM;
  exports.START_X = START_X;
  exports.START_Y = START_Y;
  exports.START_Z = START_Z;
  exports.START_HEADING = START_HEADING;
  exports.START_PITCH = START_PITCH;
  // (standing on the race track's grid)
  exports.START_SPEED =
    START_SPEED ?? (START_ON_TRACK && START_PLANE === 'buggy' ? 0 : null);
  exports.START_TOD = START_TOD;
  exports.START_TIME_SPEED = START_TIME_SPEED;
  exports.START_WEATHER = START_WEATHER;
  exports.START_PROP_LOD = START_PROP_LOD;
  exports.START_DEBUG = START_DEBUG;
  exports.START_AUTOPILOT = START_AUTOPILOT;
  exports.START_MINIMAP = START_MINIMAP;
  exports.START_FULLSCREEN_MAP = START_FULLSCREEN_MAP;
  exports.parsedMapLat = parsedMapLat;
  exports.parsedMapLon = parsedMapLon;
  // [lat, long] in degrees from ?waypoint=, or null
  exports.WAYPOINT =
    parsedWaypoint && parsedWaypoint.every(Number.isFinite)
      ? parsedWaypoint
      : null;
  exports.START_MAP_X = START_MAP_X;
  exports.START_MAP_Z = START_MAP_Z;
  exports.START_MAP_ZOOM = START_MAP_ZOOM;
  exports.START_BENCHMARK = START_BENCHMARK;
  exports.ADAPTIVE_QUALITY = ADAPTIVE_QUALITY;
  exports.TRAFFIC_PARAM = TRAFFIC_PARAM;
  exports.HOT_AIR_PARAM = HOT_AIR_PARAM;
  exports.FIREWORKS_PARAM = FIREWORKS_PARAM;
  exports.LANTERNS_PARAM = LANTERNS_PARAM;
  exports.WEIGHTED_ROLL_PARAM = WEIGHTED_ROLL_PARAM;
  exports.FULL_STICK_PARAM = FULL_STICK_PARAM;
  exports.STICK_RADIUS_PARAM = STICK_RADIUS_PARAM;
  exports.STICK_BANK_PARAM = STICK_BANK_PARAM;
  exports.VR_STICK_PARAM = VR_STICK_PARAM;
  exports.VR_ONLY_PARAM = VR_ONLY_PARAM;
  exports.RACING_HELP_PARAM = RACING_HELP_PARAM;
  exports.PERF_HUD = PERF_HUD;
  exports.PERF_TEST = PERF_TEST;
  exports.PERF_FLY = PERF_FLY;
  exports.COLD = COLD;
  exports.PERF_SHADERS = PERF_SHADERS;
  exports.PERF_SECONDS = PERF_SECONDS;
  exports.PERF_ONLY = PERF_ONLY;
  exports.PERF_CALLS = PERF_CALLS;
  exports.PERF_STACKS = PERF_STACKS;
  exports.MSAA = MSAA;
  exports.DPR = DPR;
  exports.ROOM_PARAM = ROOM_PARAM;
  exports.RELAY_PARAM = RELAY_PARAM;
  exports.START_FIGHT = START_FIGHT;
  exports.START_WAVES = START_WAVES;
  exports.START_KEEPAWAY = START_KEEPAWAY;
  exports.START_BALLOONS = START_BALLOONS;
  exports.GRAPHICS_PRESET = GRAPHICS_PRESET;
  exports.isVRHeadsetUserAgent = isVRHeadsetUserAgent;
  exports.shouldEnforceVROnly = shouldEnforceVROnly;
  exports.resolveControlScheme = resolveControlScheme;
  exports.shouldInvertYAxis = shouldInvertYAxis;
  exports.shouldShowDisableMouseSetting = shouldShowDisableMouseSetting;
  exports.chooseAutoGraphicsPreset = chooseAutoGraphicsPreset;
  exports.MAX_FPS = MAX_FPS;
  exports.ZENITH_COLOR = ZENITH_COLOR;
  exports.HORIZON_COLOR = HORIZON_COLOR;
  exports.DAY_COLOR = DAY_COLOR;
  exports.START_NOW = START_NOW;
  exports.SHOW_UI = SHOW_UI;
  exports.HINTS_PARAM = HINTS_PARAM;
  exports.MUSIC_PARAM = MUSIC_PARAM;
  exports.MUSIC_MODE_PARAM = MUSIC_MODE_PARAM;
  exports.ALBUM_PARAM = ALBUM_PARAM;
  exports.SFX_PARAM = SFX_PARAM;
  exports.START_ISLAND_TYPE = START_ISLAND_TYPE;
  exports.FORCE_ISLAND_TYPE = START_ISLAND_TYPE;
  exports.getIslandArchetype = getIslandArchetype;
  exports.START_PLANE = START_PLANE;
  exports.START_CAMERA = START_CAMERA;
  exports.CAM_FRAMES = CAM_FRAMES;
  exports.START_CAM_FRAME = START_CAM_FRAME;
  exports.START_CAMERA_ZOOM =
    START_CAM_OFFSET || START_CAM_FRAME
      ? null
      : (OLD_CAMERA_MODES[_cameraArg]?.zoom ?? null);
  exports.START_CAM_OFFSET = START_CAM_OFFSET;
  exports.START_CAM_LOOK = START_CAM_LOOK;
  exports.START_CAM_ANGLE = START_CAM_ANGLE;
  exports.START_FOV = START_FOV;
  exports.START_HEADLIGHT = START_HEADLIGHT;
  exports.START_GEAR = START_GEAR;
  exports.START_RECORD = START_RECORD;
  exports.START_ROLL = START_ROLL;
  exports.START_CAM_X = START_CAM_X;
  exports.START_CAM_Y = START_CAM_Y;
  exports.START_CAM_Z = START_CAM_Z;
  exports.START_CAM_HEADING = START_CAM_HEADING;
  exports.START_CAM_PITCH = START_CAM_PITCH;
  exports.HAS_CAM_PLACEMENT = HAS_CAM_PLACEMENT;
  exports.START_CLOCK = START_CLOCK;
  exports.START_CLOUD_TIME = START_CLOUD_TIME;
  exports.START_CLOUD_MOOD = START_CLOUD_MOOD;
  exports.START_CLOUD_DAY = START_CLOUD_DAY;
  exports.CLOUD_MOOD_NAMES = CLOUD_MOOD_NAMES;
  exports.cloudMoodForDay = cloudMoodForDay;

  // How thick the valley mist is on a given in-game day (GROUND_FOG_GLSL in
  // constants.js): about a third of mornings have none, the rest anywhere
  // from a light veil to a thick blanket. Fixed by the world seed and the
  // day, like the cloud mood.
  function mistForDay(worldSeed, day) {
    const rng = mulberry32((worldSeed * 6151 + day * 92821 + 4271) | 0);
    return rng() < 0.33 ? 0 : 0.45 + 0.85 * rng();
  }
  exports.mistForDay = mistForDay;

  // Whether the ice ring round the sun (sky.js) can show on a given in-game
  // day: about one in four, so it stays a treat. Fixed by the world seed and
  // the day, like the mist.
  function haloForDay(worldSeed, day) {
    return mulberry32((worldSeed * 7411 + day * 68917 + 1523) | 0)() < 0.25;
  }
  exports.haloForDay = haloForDay;

  // Where valley mist makes sense, 0 to 1: the green lowlands, lakes,
  // forests and swamp. None in the desert (too dry) or the alien lands,
  // half in the snow country.
  function mistBiomeAt(x, z, simplex) {
    const desert = desertLowlandAt(x, z, simplex);
    const alien = Math.min(1, alienAt(x, z, simplex) * 20);
    const snow = snowFactorAt(z, snowNoiseShift(x, z, simplex));
    return (1 - desert) * (1 - alien) * (1 - 0.5 * snow);
  }
  exports.mistBiomeAt = mistBiomeAt;
  // The east alien land's own haze among the basalt spires, 0 to 1 (none in
  // the western alien land, which is dry like the desert)
  function alienMistAt(x, z, simplex) {
    return x > 0 ? alienAt(x, z, simplex) : 0;
  }
  exports.alienMistAt = alienMistAt;
  exports.START_LIVERY = START_LIVERY;
  exports.PLANE_TYPES = PLANE_TYPES;
  const MAX_DIVE_ANGLE = -(75 * Math.PI) / 180;
  const MAX_CLIMB_ANGLE = (75 * Math.PI) / 180;
  exports.MAX_DIVE_ANGLE = MAX_DIVE_ANGLE;
  exports.MAX_CLIMB_ANGLE = MAX_CLIMB_ANGLE;

  // --- FLIGHT AERODYNAMICS ---
  // Calculates the updated pitch, roll, and yaw for the airplane.
  // Uses frame-rate independent exponential smoothing.
  function computeFlightRotation({
    currentPitch,
    currentRoll,
    currentYaw,
    targetPitch,
    targetRoll,
    turningRoll,
    isBarrelRolling,
    isLooping,
    isClampedRoll,
    turnSpeed,
    delta,
    yawMultiplier = 1.0,
    manualYaw = 0,
    minPitch = MAX_DIVE_ANGLE,
    maxPitch = MAX_CLIMB_ANGLE,
  }) {
    let newPitch = currentPitch;
    let newRoll = currentRoll;
    let newYaw = currentYaw;

    // Helper: Wrap angle to [-PI, PI] range
    const wrapAngle = (angle, target) => {
      let wrapped = angle;
      while (wrapped > target + Math.PI) wrapped -= 2 * Math.PI;
      while (wrapped < target - Math.PI) wrapped += 2 * Math.PI;
      return wrapped;
    };

    // Frame-rate independent exponential decay: 1 - exp(-k * dt)
    // TURN_SPEED in game.js is historically applied at 60fps, so we multiply delta by 60
    const smoothingFactor = 1.0 - Math.exp(-turnSpeed * 60 * delta);

    if (!isLooping) {
      newPitch = wrapAngle(newPitch, targetPitch);
      newPitch = newPitch + (targetPitch - newPitch) * smoothingFactor;
      if (minPitch !== undefined) newPitch = Math.max(minPitch, newPitch);
      if (maxPitch !== undefined) newPitch = Math.min(maxPitch, newPitch);
    }

    if (!isBarrelRolling) {
      newRoll = wrapAngle(newRoll, targetRoll);
      newRoll = newRoll + (targetRoll - newRoll) * smoothingFactor;
    }

    // Yaw logic
    let safeTurningRoll = turningRoll;
    if (isBarrelRolling && !isClampedRoll) {
      safeTurningRoll = 0;
    }
    // Prevent wildly sharp yawing when the plane is upside down
    safeTurningRoll = Math.max(-Math.PI, Math.min(Math.PI, safeTurningRoll));

    const turnFactor = 0.025;
    newYaw +=
      (safeTurningRoll * yawMultiplier + manualYaw) * turnFactor * delta * 60;

    return {pitch: newPitch, roll: newRoll, yaw: newYaw};
  }

  exports.computeFlightRotation = computeFlightRotation;

  // --- FOG DENSITY ---
  // Exponential-squared fog density for the current conditions (issue #72).
  // Each condition sets a floor and the thickest one wins, so e.g. an
  // overcast morning isn't doubly foggy. Tuned from in-game screenshots:
  // clear noon 0.00005, clear 07:00 0.00011, overcast (0.8) 0.00015, rain
  // 0.0002.
  const FOG = {
    CLEAR: 0.00005, // clear sky, midday
    MORNING_EXTRA: 0.00006, // morning fog added on top of CLEAR
    OVERCAST: 0.000175, // full cloud cover
    PRECIP: 0.0002, // full rain or snow
    AFTER_RAIN: 0.00016, // mist right after precipitation stops
    AFTER_RAIN_FADE_SECONDS: 40, // mist time constant (~gone after 2 min)
    // Morning fog (hours, 0-24): builds from START to FULL, holds until
    // BURN_OFF, and is gone by CLEAR_BY.
    MORNING_START: 4,
    MORNING_FULL: 5.5,
    MORNING_BURN_OFF: 7.5,
    MORNING_CLEAR_BY: 10,
  };

  function smoothstep01(edge0, edge1, x) {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  // 0..1: how much morning fog there is at `hour` (0-24).
  function morningFogFactor(hour) {
    const rise = smoothstep01(FOG.MORNING_START, FOG.MORNING_FULL, hour);
    const burn = smoothstep01(FOG.MORNING_BURN_OFF, FOG.MORNING_CLEAR_BY, hour);
    return rise * (1 - burn);
  }

  // conditions: {overcast 0..1, precipIntensity 0..1, hour 0-24,
  // afterRain 0..1 (lingering mist, 1 = rain just stopped), clearDensity
  // (optional override for FOG.CLEAR, e.g. from the debug fog slider)}
  function computeFogDensity({
    overcast = 0,
    precipIntensity = 0,
    hour = 12,
    afterRain = 0,
    clearDensity = FOG.CLEAR,
  }) {
    const lerp = (a, b, t) => a + (b - a) * Math.max(0, Math.min(1, t));
    const morning = clearDensity + FOG.MORNING_EXTRA * morningFogFactor(hour);
    const clouds = lerp(clearDensity, FOG.OVERCAST, overcast);
    const precip = lerp(clearDensity, FOG.PRECIP, precipIntensity);
    const mist = lerp(clearDensity, FOG.AFTER_RAIN, afterRain);
    return Math.max(clearDensity, morning, clouds, precip, mist);
  }

  exports.FOG = FOG;
  exports.morningFogFactor = morningFogFactor;
  exports.computeFogDensity = computeFogDensity;

  // --- WEATHER ---
  // Clouds and precipitation at (x, z) at world clock time clockMs. Three
  // noise fields drift over the world. The cloud field is small and quick:
  // patches of cloud come and go every minute or two. The storm field is
  // bigger and slower, so a storm is a system you fly into: the sky clouds
  // over first, rain builds from a drizzle, lasts about a minute (rarely
  // over two), and eases off (3 or 4 storms an hour at cruise, raining
  // about 6% of the time and thickly overcast about 12%, against 6% for the
  // cloud patches alone; see scripts/test-weather.js). In the north the
  // storms bring snow, and the snow field, bigger and slower still, brings
  // the light, frequent snow that makes the snow country peaceful to fly
  // in, in spells of a few minutes. Amounts are particle opacities (rain up
  // to RAIN_FULL, snow up to SNOW_STORM); weather-manager.js eases toward
  // them.
  const WEATHER = {
    CLOUD_SCALE: 15000, // units per noise unit (about 4 km patches)
    CLOUD_DRIFT_MS: 100000, // world clock ms per noise unit of drift
    STORM_SCALE: 35000, // units per noise unit (systems about 10 km wide)
    STORM_DRIFT_MS: 500000,
    // The snow country's light snow follows a bigger, slower field, so its
    // spells last a few minutes
    SNOW_SCALE: 60000,
    SNOW_DRIFT_MS: 900000,
    // Storm noise (0 to 1) where each thing starts and is full
    STORM_CLOUD: [0.78, 0.85], // overcast, ahead of the rain
    STORM_PRECIP: [0.8, 0.92], // drizzle to downpour
    LIGHT_SNOW: [0.52, 0.64], // in the snow field (0 to 1)
    LIGHT_SNOW_CLOUD: [0.47, 0.6],
    SNOW_CLOUD_HEADSTART: 0.15, // cloud patches build sooner over the snow
    RAIN_FULL: 0.5,
    SNOW_STORM: 0.45,
    LIGHT_SNOW_EDGE: 0.15, // light snow where the snow cover is full
    LIGHT_SNOW_DEEP: 0.25, // and 1.5 degrees farther north
    DESERT_CLEAR: 0.65, // share of the cloud cover that clears deep in the desert
    // It always snows around the skeleton (dragonSite), so there's a place
    // to count on seeing snow: steady snow under a grey sky out to
    // SKELETON_SNOW_FULL units, easing off by SKELETON_SNOW_EDGE
    SKELETON_SNOW: 0.45, // as heavy as a snowstorm
    SKELETON_CLOUD: 0.6,
    SKELETON_SNOW_FULL: 3000, // about 1.5 km
    SKELETON_SNOW_EDGE: 7000, // about 3.5 km
  };

  // How much the skeleton's own snow holds at (x, z): 1 near it, easing to 0
  // at SKELETON_SNOW_EDGE (0 on a world with no skeleton)
  function skeletonSnowAt(x, z, simplex) {
    if (_findingDragon) return 0;
    const site = dragonSite(simplex, {WATER_LEVEL: 40});
    if (!site) return 0;
    const dx = x - site.x;
    const dz = z - site.z;
    const edge = WEATHER.SKELETON_SNOW_EDGE;
    if (Math.abs(dx) > edge || Math.abs(dz) > edge) return 0;
    return 1 - smoothRamp(Math.hypot(dx, dz), WEATHER.SKELETON_SNOW_FULL, edge);
  }

  // Snow settling on the roads, 0 bare to 1 white (weather-manager.js,
  // roadSnowUniforms): `snow` is what's falling, 0 to 1 of full snow. Full
  // snow whitens them over about BUILD_SECONDS, lighter snow more slowly and
  // only so far, and once it stops they clear over MELT_SECONDS.
  const ROAD_SNOW = {BUILD_SECONDS: 35, MELT_SECONDS: 70, FALLING: 0.05};
  function settleRoadSnow(roadSnow, snow, delta) {
    if (snow <= ROAD_SNOW.FALLING) {
      return Math.max(0, roadSnow - delta / ROAD_SNOW.MELT_SECONDS);
    }
    const most = Math.min(1, 0.3 + snow);
    if (roadSnow >= most) return roadSnow;
    return Math.min(most, roadSnow + (delta * snow) / ROAD_SNOW.BUILD_SECONDS);
  }

  // Rain wetting the roads, 0 dry to 1 soaked with puddles (weather-manager.js,
  // roadSnowUniforms): `rain` is what's falling, 0 to 1 of full rain. Full rain
  // soaks pavement over BUILD_SECONDS, drizzle dampens it more slowly and only
  // so far, and once rain stops it dries gradually over DRY_SECONDS so puddles
  // linger into clearing skies.
  const ROAD_WET = {BUILD_SECONDS: 15, DRY_SECONDS: 60, FALLING: 0.05};
  function settleRoadWet(roadWet, rain, delta) {
    if (rain <= ROAD_WET.FALLING) {
      return Math.max(0, roadWet - delta / ROAD_WET.DRY_SECONDS);
    }
    const most = Math.min(1, 0.35 + rain * 0.85);
    if (roadWet >= most) return roadWet;
    return Math.min(most, roadWet + (delta * rain) / ROAD_WET.BUILD_SECONDS);
  }

  function weatherAt(x, z, clockMs, simplex) {
    // Latitude as the climate sees it: the snow line wanders (snowWobble)
    const lat = -z / 5000 + snowWobble(x, z, simplex);
    const cloudT = clockMs / WEATHER.CLOUD_DRIFT_MS;
    const cloudNoise =
      (simplex.noise2D(
        x / WEATHER.CLOUD_SCALE + 500 + cloudT,
        z / WEATHER.CLOUD_SCALE + cloudT
      ) +
        1) /
      2;
    const stormT = clockMs / WEATHER.STORM_DRIFT_MS;
    const stormNoise =
      (simplex.noise2D(
        x / WEATHER.STORM_SCALE - 300 + stormT,
        z / WEATHER.STORM_SCALE + 700 - stormT * 0.6
      ) +
        1) /
      2;
    const snowT = clockMs / WEATHER.SNOW_DRIFT_MS;
    const snowNoise =
      (simplex.noise2D(
        x / WEATHER.SNOW_SCALE + 900 - snowT * 0.7,
        z / WEATHER.SNOW_SCALE - 400 + snowT
      ) +
        1) /
      2;
    const ramp = (v, [from, to]) => smoothRamp(v, from, to);
    // Around the skeleton it always snows
    const skeleton = skeletonSnowAt(x, z, simplex);
    const snowZone = smoothRamp(lat, SNOW_START_LAT, SNOW_FULL_LAT);
    const storm = ramp(stormNoise, WEATHER.STORM_PRECIP);

    // Cloud cover: the cloud patches (clear below about 0.65), the storms'
    // overcast, and over the snow the light snow's cloud (reaching a little
    // south of the snow, so the first flakes fall from cloud too)
    // The desert, from its edge (2.0 South) to deep in (3.0 South): the sky
    // there stays mostly clear, storms and cloud patches thinning to a veil
    const dry = smoothRamp(z / 5000 + desertShift(x, z, simplex), 2.0, 3.0);
    const snowCloudZone = smoothRamp(
      lat,
      SNOW_START_LAT - 0.3,
      SNOW_START_LAT + 0.2
    );
    const cloud =
      Math.max(
        smoothRamp(
          cloudNoise,
          0.65 - WEATHER.SNOW_CLOUD_HEADSTART * snowZone,
          1
        ),
        ramp(stormNoise, WEATHER.STORM_CLOUD),
        0.75 * snowCloudZone * ramp(snowNoise, WEATHER.LIGHT_SNOW_CLOUD),
        // (the grey sky reaching out past where the flakes thin out)
        WEATHER.SKELETON_CLOUD * smoothRamp(skeleton, 0, 0.15)
      ) *
      (1 - WEATHER.DESERT_CLEAR * dry);

    // Light snow from where the snow cover starts, heavier farther north
    const lightSnow =
      ramp(snowNoise, WEATHER.LIGHT_SNOW) *
      (snowZone * WEATHER.LIGHT_SNOW_EDGE +
        smoothRamp(lat, SNOW_FULL_LAT, SNOW_FULL_LAT + 1.5) *
          (WEATHER.LIGHT_SNOW_DEEP - WEATHER.LIGHT_SNOW_EDGE));
    // Storms bring rain in the south, snow in the north, and sleet between;
    // the rain dries up toward the desert
    const rain =
      storm * WEATHER.RAIN_FULL * (1 - snowZone) * (1 - dry) * (1 - skeleton);
    const snow = Math.max(
      lightSnow,
      storm * WEATHER.SNOW_STORM * snowZone,
      skeleton * WEATHER.SKELETON_SNOW
    );
    const zone =
      snowZone >= 1
        ? 'Snow'
        : snowZone > 0
          ? 'Sleet'
          : dry >= 1
            ? 'Desert'
            : dry > 0
              ? 'Dry edge'
              : 'Rain';
    return {cloud, rain, snow, cloudNoise, stormNoise, lat, zone, skeleton};
  }

  // How hard the wind blows loose snow about, 0 to 1, `seconds` into the
  // flight: in gusts of a few seconds, oftener and harder the windier it is
  // (`wind` runs 0.7 on a fair day to 1.6 under full overcast) or the more it
  // snows, and nothing at all on a calm day.
  function snowGust(seconds, wind, snow = 0) {
    const windy = smoothRamp(Math.max(wind, 0.95 + snow * 1.5), 0.95, 1.6);
    if (windy <= 0) return 0;
    const swell =
      0.6 * Math.sin(seconds * 0.27) + 0.4 * Math.sin(seconds * 0.65 + 1.3);
    const lull = 0.5 - 0.5 * windy;
    return smoothRamp(swell, lull, lull + 0.45) * (0.5 + 0.5 * windy);
  }

  exports.WEATHER = WEATHER;
  exports.weatherAt = weatherAt;
  exports.snowGust = snowGust;
  exports.skeletonSnowAt = skeletonSnowAt;
  exports.ROAD_SNOW = ROAD_SNOW;
  exports.settleRoadSnow = settleRoadSnow;
  exports.settleRoadWet = settleRoadWet;

  // --- BUGGY VERTICAL PHYSICS & INCLINE LAUNCH ---
  // A buggy climbing an incline at speed develops upward momentum
  // (velX * slopeX + velZ * slopeZ). When the terrain levels out, crests,
  // or drops off, this upward momentum carries the buggy off the ground
  // into a natural ballistic flight.
  const BUGGY_AIR = {
    GRAVITY: 40,
    // Minimum upward velocity (units/s) needed to launch off a crest
    MIN_LAUNCH_VEL: 6.0,
    // How fast (units/s) the wheels must be rising away from the ground
    // before they leave it: 0.25 units over a 60 fps frame. Rates rather
    // than distances per frame, so crests launch the same at any frame rate.
    SEPARATION_RATE: 15,
    // How fast (units/s) the ground may fall away under the wheels before
    // it's a ledge to drive off: 1.2 units over a 60 fps frame
    LEDGE_DROP_RATE: 72,
    // Minimum discrete vertical drop (units) required for a ledge drop so
    // tiny high-FPS wheel-overhang dips (e.g. 0.5 u at 144 fps on a ramp
    // deck) never trigger false ledge drops
    LEDGE_MIN_DROP: 1.2,
    // The fastest the ground can throw it upward (units/s): a 30 m jump at
    // most. Hitting a steep bank flat out otherwise fired it hundreds of
    // metres up.
    MAX_RAMP_VEL: 80,
    // Maximum upward acceleration (units/s^2) the tyres and springs can
    // impart to the chassis (4 G), giving the buggy weight so 1-2 frame
    // bumps are absorbed by the suspension instead of launching it.
    MAX_UP_ACCEL: 160,
    // ...but only for a bump this short (seconds of the ground climbing):
    // past it the climb is a ramp, and throws it at the ground's full rate,
    // so kickers still send it into the air
    BUMP_GRACE: 0.05,
  };

  /**
   * Updates buggy vertical position, vertical velocity and airborne state.
   *
   * @param {Object} p
   * @param {number} p.y - Current vertical position
   * @param {number} p.velY - Current vertical velocity
   * @param {boolean} p.airborne - Whether currently in the air
   * @param {number} p.surfaceHeight - Ground / road elevation under vehicle
   * @param {number} p.groundVelY - Vertical rate of terrain change (velX * slopeX + velZ * slopeZ)
   * @param {boolean} p.onWater - Whether vehicle is on water
   * @param {boolean} [p.onRoad] - Whether vehicle is on a continuous road deck
   * @param {boolean} [p.hop] - Double-tapped up: hop off the ground or water
   * @param {boolean} [p.float] - Holding up after a hop: lighter on the way up
   * @param {number} [p.rampTime] - How long the ground has been climbing
   *   under it (seconds; the last call's rampTime)
   * @param {number} p.dt - Timestep in seconds
   * @param {Object} [out] - Optional pre-allocated output object for zero-GC callers
   * @returns {{y: number, velY: number, airborne: boolean, impact: number,
   *   rampTime: number}}
   */
  function stepBuggyVertical(
    {
      y,
      velY,
      airborne,
      surfaceHeight,
      groundVelY,
      onWater,
      onRoad = false,
      hop = false,
      float = false,
      rampTime = 0,
      dt,
    },
    out = null
  ) {
    const res = out || {y: 0, velY: 0, airborne: false, impact: 0, rampTime: 0};
    let impact = 0;
    if (hop) {
      // A hop: up off the ground, as off a crest (or just after leaving it,
      // over a bump). Midpoint gravity integration keeps peak height identical
      // across 30/60/120/144 fps.
      velY = Math.max(velY, BUGGY_MOVES.HOP_VEL);
      const g = float
        ? BUGGY_AIR.GRAVITY * BUGGY_MOVES.HOP_FLOAT_GRAVITY
        : BUGGY_AIR.GRAVITY;
      const nextVelY = Math.max(-400, velY - g * dt);
      res.y = y + 0.5 * (velY + nextVelY) * dt;
      res.velY = nextVelY;
      res.airborne = true;
      res.impact = 0;
      res.rampTime = 0;
      return res;
    }
    // Floating; jumping in from the bank falls the rest of the way below
    if (onWater && !airborne) {
      res.y = surfaceHeight;
      res.velY = 0;
      res.airborne = false;
      res.impact = 0;
      res.rampTime = 0;
      return res;
    }

    const rampVelY = Math.min(groundVelY, BUGGY_AIR.MAX_RAMP_VEL);
    rampTime =
      !airborne && rampVelY > BUGGY_AIR.MIN_LAUNCH_VEL ? rampTime + dt : 0;
    if (!airborne) {
      // While wheels are in contact with the ground:
      // Terrain pushes upward when climbing. Over a short bump that push is
      // bounded by chassis mass (MAX_UP_ACCEL) so it doesn't launch the
      // buggy; once the climb lasts past BUMP_GRACE it's a ramp, and pushes
      // at its full rate. When the slope crests downward, only gravity pulls
      // velY down (never magnetic ground suction) so 30/60/120/144 fps all
      // preserve upward momentum across smoothed wheel-fit crests.
      if (rampVelY > velY) {
        if (velY < 0) velY = 0;
        velY =
          rampTime > BUGGY_AIR.BUMP_GRACE
            ? rampVelY
            : Math.min(rampVelY, velY + BUGGY_AIR.MAX_UP_ACCEL * dt);
      } else {
        // Cresting or slope flattening: gravity pulls downward toward ground support
        velY = Math.max(rampVelY, velY - BUGGY_AIR.GRAVITY * dt);
      }

      const candidateY = y + velY * dt;
      // Launch off crest when ballistic trajectory carries wheels above ground
      // and the slope itself is dropping away faster than SEPARATION_RATE,
      // or when driving off a sudden off-road cliff / drop-off (requiring at
      // least LEDGE_MIN_DROP so fine high-FPS steps never false-trigger on
      // sub-unit ramp-lip overhangs).
      const crestLaunch =
        candidateY - surfaceHeight > BUGGY_AIR.SEPARATION_RATE * dt &&
        velY - rampVelY > BUGGY_AIR.SEPARATION_RATE &&
        velY > BUGGY_AIR.MIN_LAUNCH_VEL;
      const ledgeThreshold = Math.max(
        BUGGY_AIR.LEDGE_MIN_DROP,
        BUGGY_AIR.LEDGE_DROP_RATE * dt
      );
      const ledgeDrop = !onRoad && y - surfaceHeight > ledgeThreshold;
      if (crestLaunch || ledgeDrop) {
        if (!crestLaunch && velY > 0) velY = 0;
        airborne = true;
        y = y + velY * dt;
      } else {
        y = surfaceHeight;
      }
    } else {
      // Free ballistic trajectory under gravity, lighter rising from a hop
      // with up held. Midpoint integration makes parabolic arcs exact across FPS.
      const g =
        float && velY > 0
          ? BUGGY_AIR.GRAVITY * BUGGY_MOVES.HOP_FLOAT_GRAVITY
          : BUGGY_AIR.GRAVITY;
      const nextVelY = Math.max(-400, velY - g * dt);
      y += 0.5 * (velY + nextVelY) * dt;
      velY = nextVelY;
      if (y <= surfaceHeight) {
        airborne = false;
        impact = Math.max(0, groundVelY - velY);
        y = surfaceHeight;
        velY = Math.min(0, rampVelY);
      }
    }

    res.y = y;
    res.velY = velY;
    res.airborne = airborne;
    res.impact = impact;
    res.rampTime = rampTime;
    return res;
  }

  exports.BUGGY_AIR = BUGGY_AIR;
  exports.stepBuggyVertical = stepBuggyVertical;

  // --- BUGGY AND BRIDGE RAILINGS ---
  // A raised bridge's railings (terrain-chunks.js) stand ROAD_WIDTH + 1.4
  // either side of the centre line, 1.2 thick and 2.6 above the deck. The
  // buggy's body reaches 3.35 either side (the rear tyres' outer faces) and
  // 4.6 ahead and behind (the tyres' front and back)
  const BUGGY_RAIL = {
    INNER: ROAD_WIDTH + 0.8,
    TOP: 2.6,
    HALF_WIDTH: 3.35,
    HALF_LENGTH: 4.6,
    // Of the speed into the rail, how much it bounces back with
    BOUNCE: 0.2,
    // Of the speed along the rail, how much a hit scrubs off per unit of
    // speed into it
    SCRUB: 0.003,
  };

  // Keeps the buggy (car: x, z, velX, velZ, y; yaw) inside a railed deck's
  // railings (road: rails, across, normalX, normalZ, height, as
  // sampleRoadSegment fills it). Its reach across the road grows as it turns
  // toward the rail, so the nose stops at the rail too. Above the rails' top
  // it flies over. Changes car in place; returns the speed it hit with (0
  // when it didn't touch).
  function stepBuggyRails(car, road, yaw) {
    if (!road.rails || car.y > road.height + BUGGY_RAIL.TOP) return 0;
    // The buggy's forward and the road's normal: cos of the angle between
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const cosToNormal = Math.abs(fx * road.normalX + fz * road.normalZ);
    const sinToNormal = Math.sqrt(Math.max(0, 1 - cosToNormal * cosToNormal));
    const reach =
      BUGGY_RAIL.HALF_WIDTH * sinToNormal +
      BUGGY_RAIL.HALF_LENGTH * cosToNormal;
    const limit = BUGGY_RAIL.INNER - reach;
    const over = Math.abs(road.across) - limit;
    if (over <= 0) return 0;
    // Outward along the normal
    const side = Math.sign(road.across);
    const nx = road.normalX * side;
    const nz = road.normalZ * side;
    car.x -= nx * over;
    car.z -= nz * over;
    const into = car.velX * nx + car.velZ * nz;
    if (into <= 0) return 0;
    car.velX -= nx * into * (1 + BUGGY_RAIL.BOUNCE);
    car.velZ -= nz * into * (1 + BUGGY_RAIL.BOUNCE);
    const keep = Math.max(0.5, 1 - into * BUGGY_RAIL.SCRUB);
    car.velX *= keep;
    car.velZ *= keep;
    return into;
  }

  exports.BUGGY_RAIL = BUGGY_RAIL;

  // --- BUGGY GLANCING COLLISIONS ---
  // Smooth normal-based glancing off barriers, arches, ramp sides, and steep
  // walls. (nx, nz) points INTO the barrier. Shallow grazes keep ~95% of
  // tangential speed and gently push away from the face instead of dead-stopping.
  function resolveBuggyGlance(velX, velZ, nx, nz, out = {}) {
    const nLen = Math.hypot(nx, nz);
    if (nLen < 1e-6) {
      out.velX = velX;
      out.velZ = velZ;
      out.impact = 0;
      out.sinAngle = 0;
      out.tx = 0;
      out.tz = 0;
      out.tang = 0;
      return out;
    }
    const ux = nx / nLen;
    const uz = nz / nLen;
    const into = velX * ux + velZ * uz;
    const tx = -uz;
    const tz = ux;
    const tang = velX * tx + velZ * tz;
    if (into <= 0) {
      out.velX = velX;
      out.velZ = velZ;
      out.impact = 0;
      out.sinAngle = 0;
      out.tx = tx;
      out.tz = tz;
      out.tang = tang;
      return out;
    }
    const speed = Math.hypot(velX, velZ) || 1;
    const sinAngle = Math.min(1, into / speed);
    const tangKeep = 1 - 0.14 * sinAngle;
    const bounceOut = Math.min(18, into * (0.18 + 0.12 * sinAngle));
    out.velX = tx * tang * tangKeep - ux * bounceOut;
    out.velZ = tz * tang * tangKeep - uz * bounceOut;
    out.impact = into;
    out.sinAngle = sinAngle;
    out.tx = tx;
    out.tz = tz;
    out.tang = tang;
    return out;
  }
  exports.resolveBuggyGlance = resolveBuggyGlance;

  // --- BUGGY 4-WHEEL SUSPENSION ---
  const BUGGY_SUSPENSION = {
    MAX_COMP: 0.38,
    MAX_DROOP: 0.42,
    AIR_DROOP: -0.38,
    EASE_SECONDS: 0.055,
  };

  // Updates per-wheel vertical travel offsets [FL, FR, RL, RR] and contact
  // loads [0..1] in place. FPS-invariant exponential tracking with zero
  // allocations.
  function stepBuggySuspension(offsets, contacts, p) {
    const S = BUGGY_SUSPENSION;
    const ease = 1 - Math.exp(-(p.dt || 0) / S.EASE_SECONDS);
    const airborne = !!p.airborne;
    const onWater = !!p.onWater;
    const wheelHeights = p.wheelHeights;
    const axles = p.axles;
    const contact = p.contact;
    const throttleLoad = p.throttleLoad || 0;
    const cornerLoad = p.cornerLoad || 0;
    const heaveComp = Math.max(0, -(p.bounce || 0) * 0.45);

    for (let i = 0; i < 4; i++) {
      let targetY = 0;
      let load = 0;
      if (onWater) {
        targetY = 0;
        load = 0;
      } else if (airborne) {
        targetY = S.AIR_DROOP;
        load = 0;
      } else if (wheelHeights && axles && contact) {
        const isFront = i < 2;
        const isRight = i % 2 === 1;
        const ahead = -(isFront ? axles.front : axles.rear);
        const side = (isRight ? 1 : -1) * axles.halfTrack;
        const planeH =
          contact.height + contact.along * ahead + contact.across * side;
        const raw = wheelHeights[i] - planeH + heaveComp;
        targetY = Math.max(-S.MAX_DROOP, Math.min(S.MAX_COMP, raw));
        // Weight transfer shifts contact load fore/aft and left/right
        const foreShift = isFront ? -throttleLoad * 0.25 : throttleLoad * 0.25;
        const latShift = isRight ? cornerLoad * 0.25 : -cornerLoad * 0.25;
        const groundGap = planeH - wheelHeights[i];
        const onGround = groundGap < S.MAX_DROOP ? 1 : 0;
        load = onGround
          ? Math.max(0.15, Math.min(1.5, 1 + foreShift + latShift))
          : 0;
      }
      offsets[i] += (targetY - offsets[i]) * ease;
      if (contacts) contacts[i] = load;
    }
  }
  exports.BUGGY_SUSPENSION = BUGGY_SUSPENSION;
  exports.stepBuggySuspension = stepBuggySuspension;

  // --- BUGGY RESTING ON ALL FOUR WHEELS ---
  // How far a bump under the middle can rise into the gap under the body
  // before it lifts the buggy
  const BUGGY_BELLY_CLEARANCE = 1.0;

  // The ground as the four tyres feel it: h holds the surface heights under
  // the front left, front right, rear left and rear right tyres, axles their
  // places (front and rear z, negative ahead, and halfTrack either side),
  // and centre the height under the middle. Fits a plane through the four
  // and lifts it until no tyre is below its ground, so on a lumpy or creased
  // bank (the terrain's triangles), a road's edge or a kerb, the wheels stay
  // on top. Returns, at the buggy's origin, the height and the rise per unit
  // forward (along) and to the right (across).
  function buggyWheelContact(h, axles, centre, out = {}) {
    const fFront = -axles.front;
    const fRear = -axles.rear;
    const ht = axles.halfTrack;
    const along = (h[0] + h[1] - h[2] - h[3]) / 2 / (fFront - fRear);
    const across = (h[1] + h[3] - h[0] - h[2]) / 2 / (2 * ht);
    const meanFwd = (fFront + fRear) / 2;
    let height = (h[0] + h[1] + h[2] + h[3]) / 4 - along * meanFwd;
    let lift = 0;
    const l0 = h[0] - (height + along * fFront - across * ht);
    const l1 = h[1] - (height + along * fFront + across * ht);
    const l2 = h[2] - (height + along * fRear - across * ht);
    const l3 = h[3] - (height + along * fRear + across * ht);
    if (l0 > lift) lift = l0;
    if (l1 > lift) lift = l1;
    if (l2 > lift) lift = l2;
    if (l3 > lift) lift = l3;
    height = Math.max(height + lift, centre - BUGGY_BELLY_CLEARANCE);
    out.height = height;
    out.along = along;
    out.across = across;
    return out;
  }

  exports.BUGGY_BELLY_CLEARANCE = BUGGY_BELLY_CLEARANCE;
  exports.buggyWheelContact = buggyWheelContact;
  exports.stepBuggyRails = stepBuggyRails;

  // --- BUGGY STEERING & DRIVING ---
  // Speeds in units per second, which read as knots; accelerations in units
  // per second squared (buggy.js)
  // Double-tap moves, like the planes' (a double-tap and hold is a stronger
  // version of the same input). Up: a hop, and holding on floats it and
  // carves the path in the air. Left or right, held: a power slide. Down,
  // held: a hard brake to a halt (steering too swings the tail round).
  const BUGGY_MOVES = {
    // Leaving the ground at this (units/s): about a 6 m hop, 1.5 s up and
    // down
    HOP_VEL: 31,
    // Holding up after the hop: gravity on the way up, as a share (it rises
    // higher, to about 9 m), and for how long at most (seconds)
    HOP_FLOAT_GRAVITY: 0.6,
    HOP_FLOAT_SECONDS: 1.2,
    // Holding up after the hop: the stick turns it this much faster in the
    // air, and the path follows where it points at this rate (per second)
    HOP_AIR_YAW: 2.2,
    HOP_CARVE_RATE: 2.5,
    // Over bumpy ground the wheels are often just off it: a double-tap up
    // waits this long for them to touch (seconds), and still hops this
    // soon after they've left it
    HOP_BUFFER_SECONDS: 0.35,
    HOP_COYOTE_SECONDS: 0.25,
    // Power slide: fully on from SLIDE_FULL_SPEED (from nothing at
    // SLIDE_MIN_SPEED), building over SLIDE_SECONDS, swinging this much
    // wider than leaning in (0.15 is 15% more)
    SLIDE_MIN_SPEED: 30,
    SLIDE_FULL_SPEED: 70,
    SLIDE_SECONDS: 0.1,
    SLIDE_EXTRA: 0.15,
    // and the tyres let go: their grip falls by this share
    SLIDE_LOOSEN: 0.5,
    // Hard brake (units/s^2): twice the ordinary brakes
    HARD_BRAKE_DECEL: 90,
  };

  /**
   * Whether the buggy hops this frame. timer ({buffer, airTime}, updated
   * in place) remembers a double-tap up for a moment and how long the
   * wheels have been off the ground, so a tap over bumps still hops.
   *
   * @param {Object} timer
   * @param {Object} p
   * @param {boolean} p.tapped - Double-tapped up this frame
   * @param {boolean} p.airborne
   * @param {boolean} p.hopping - Already in the air from a hop
   * @param {number} p.dt
   * @returns {boolean}
   */
  function stepBuggyHop(timer, {tapped, airborne, hopping, dt}) {
    const M = BUGGY_MOVES;
    if (tapped) timer.buffer = M.HOP_BUFFER_SECONDS;
    timer.airTime = airborne ? timer.airTime + dt : 0;
    if (timer.buffer > 0 && !hopping && timer.airTime <= M.HOP_COYOTE_SECONDS) {
      timer.buffer = 0;
      return true;
    }
    timer.buffer = Math.max(0, timer.buffer - dt);
    return false;
  }

  exports.stepBuggyHop = stepBuggyHop;

  // Touch: the middle column's double-tap zones for the buggy, as shares of
  // the screen's height (up above UP_ABOVE, down below DOWN_BELOW). The
  // chase camera puts the buggy at about 60-74% in portrait and landscape,
  // so up covers the road ahead and the horizon, and a double-tap on the
  // buggy itself brakes. The planes split the column in thirds.
  const BUGGY_TOUCH_ZONES = {UP_ABOVE: 0.48, DOWN_BELOW: 0.6};
  exports.BUGGY_TOUCH_ZONES = BUGGY_TOUCH_ZONES;

  // How far a pinch (or a trackpad pinch) can zoom each camera: the camera's
  // distance from the plane times this, 1 as it starts. The bird's eye view
  // is BIRDS_EYE_HEIGHT above the plane at 1 (times the vehicle's
  // birdsEyeScale: the buggy's is lower), so on a phone the plane starts big
  // enough to see which way it points, 50 to 2000 up as it zooms (past that
  // the fog hides the ground). A vehicle can stop closer in further out
  // (birdsEyeZoomMin). The first-person view doesn't zoom.
  const CAMERA_ZOOM = {
    follow: {min: 0.6, max: 2.5},
    'birds-eye': {min: 0.125, max: 5},
    cinematic: {min: 0.4, max: 3},
  };
  const BIRDS_EYE_HEIGHT = 400;
  // A camera's zoom after a pinch that spread the fingers by `spread` (the
  // fingers' distance apart now over before: above 1 zooms in, closer),
  // stopping at `min` where the vehicle sets one further out. Where the
  // camera starts `scale` times further back than its usual distance (the
  // chase camera behind a plane on a phone, chaseDist), it can still zoom
  // in as close as before: the range's min is of the usual distance
  function zoomCamera(mode, zoom, spread, min = 0, scale = 1) {
    const range = CAMERA_ZOOM[mode];
    if (!range || !(spread > 0)) return zoom;
    const lo = Math.max(range.min / (scale > 0 ? scale : 1), min);
    return Math.min(range.max, Math.max(lo, Math.max(lo, zoom) / spread));
  }
  exports.CAMERA_ZOOM = CAMERA_ZOOM;
  exports.BIRDS_EYE_HEIGHT = BIRDS_EYE_HEIGHT;
  exports.zoomCamera = zoomCamera;

  const BUGGY_DRIVE = {
    REVERSE_TOP: 20,
    // About 0 to 60 knots in 2.5 seconds, 100 in 5
    ENGINE_ACCEL: 45,
    REVERSE_ACCEL: 14,
    BRAKE_DECEL: 45,
    // Rolling resistance, and drag growing with the square of the speed
    ROLL_DRAG: 3,
    AIR_DRAG: 0.0007,
    // Front wheel lock, and the yaw rate and sideways grip that cap it at speed
    MAX_STEER: 0.5,
    MAX_YAW_RATE: 1.15,
    MAX_CORNERING: 115,
    // Past the speed where that grip gives this radius (~240 units/s), the
    // turn stays this wide and the grip grows to hold it
    MAX_TURN_RADIUS: 500,
  };

  function _buggyClamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function _buggyClamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function _buggyEngineAccel(v, max, accel, drag) {
    return v >= max ? 0 : accel * (1 - (v / max) ** 2) + drag;
  }

  // The front wheel angle allowed at a forward speed: full lock for parking,
  // opening up with speed so the turn radius grows with the square of the
  // speed on the highway (grip-limited), up to MAX_TURN_RADIUS
  function buggySteerLimit(forward, wheelbase) {
    const v = Math.max(0.1, Math.abs(forward));
    return Math.atan(
      Math.max(
        Math.min(
          Math.tan(BUGGY_DRIVE.MAX_STEER),
          (wheelbase * BUGGY_DRIVE.MAX_YAW_RATE) / Math.max(5.8, v),
          (wheelbase * BUGGY_DRIVE.MAX_CORNERING) / (v * v)
        ),
        wheelbase / BUGGY_DRIVE.MAX_TURN_RADIUS
      )
    );
  }

  // How much more grip the tyres have past the speed where turns stop
  // widening (1 below it), so steering there still tracks on rails
  function buggyGripScale(speed) {
    return Math.max(
      1,
      (speed * speed) /
        (BUGGY_DRIVE.MAX_CORNERING * BUGGY_DRIVE.MAX_TURN_RADIUS)
    );
  }

  // Stick to steering, -1 to 1: a deadzone, then a curve that keeps small
  // thumb motions gentle for lane keeping. The virtual joystick's full throw
  // is 0.7167 (InputManager.JOYSTICK_SENSITIVITY); a mouse's or gyro's is 1.
  const BUGGY_JOYSTICK_THROW = 0.7167;
  function buggySteerAxis(value, isJoystick) {
    const maxRange = isJoystick ? BUGGY_JOYSTICK_THROW : 1.0;
    const deadzone = isJoystick ? 0.08 : 0.12;
    const abs = Math.abs(value);
    if (abs <= deadzone) return 0;
    const norm = Math.min(1, (abs - deadzone) / (maxRange - deadzone));
    return Math.sign(value) * norm * norm;
  }

  // Stick to throttle, -1 to 1 (up boosts, down brakes then reverses): a
  // deadzone, then linear. On the circular virtual joystick, pushing forward
  // reaches full throttle by ~60% upward throw so holding up-left or up-right
  // to steer stays on the gas, and the downward brake deadzone widens while
  // steering hard sideways so slight thumb drift doesn't tap the brakes.
  function buggyThrottleAxis(value, isJoystick, steerRaw = 0) {
    if (!isJoystick) {
      const deadzone = 0.15;
      const abs = Math.abs(value);
      if (abs <= deadzone) return 0;
      return (
        Math.sign(value) * Math.min(1, (abs - deadzone) / (1.0 - deadzone))
      );
    }
    const maxRange = BUGGY_JOYSTICK_THROW;
    if (value > 0) {
      const deadzone = 0.08;
      if (value <= deadzone) return 0;
      const upFull = maxRange * 0.6;
      return Math.min(1, (value - deadzone) / (upFull - deadzone));
    }
    if (value < 0) {
      const sideFrac = Math.min(1, Math.abs(steerRaw) / maxRange);
      const deadzone = 0.1 + 0.12 * Math.max(0, (sideFrac - 0.35) / 0.65);
      const abs = -value;
      if (abs <= deadzone) return 0;
      return -Math.min(1, (abs - deadzone) / (maxRange - deadzone));
    }
    return 0;
  }

  // The engine's or brakes' pull along the buggy (units/s^2) on the ground.
  // forward: speed along the buggy (negative reversing); joyY: throttle axis;
  // cruise: the throttle slider's set speed; top: top speed here; drag: the
  // rolling and air drag at this speed, which holding a speed makes up for.
  // hardBrake: double-tap down and hold, braking harder to a halt and
  // holding it there, never reversing. Optional accelScale/brakeScale let
  // surface traction profiles differentiate surfaces cleanly.
  function buggyDriveAccel({
    forward,
    joyY,
    cruise,
    top,
    drag,
    hardBrake,
    accelScale = 1,
    brakeScale = 1,
  }) {
    const D = BUGGY_DRIVE;
    const engAccel = D.ENGINE_ACCEL * accelScale;
    const revAccel = D.REVERSE_ACCEL * accelScale;
    const brkDecel = D.BRAKE_DECEL * brakeScale;
    if (hardBrake) {
      const stop = BUGGY_MOVES.HARD_BRAKE_DECEL * (0.45 + 0.55 * brakeScale);
      return _buggyClamp(-forward * 8, -stop, stop);
    }
    if (joyY > 0.05) {
      // Pushing up: a boost above cruise, up to top speed
      const boostTarget = cruise + (top - cruise) * joyY;
      return _buggyClamp(
        (boostTarget - forward) * 2.0 + drag,
        -brkDecel * 0.3,
        _buggyEngineAccel(Math.max(0, forward), top, engAccel, drag)
      );
    }
    if (joyY < -0.05) {
      // Pulling down: brakes to a halt, then holding on reverses
      const down = -joyY;
      if (forward > 0.5) return -brkDecel * down;
      return _buggyClamp(
        (-D.REVERSE_TOP * down - forward) * 2.0 - drag,
        -_buggyEngineAccel(
          Math.max(0, -forward),
          D.REVERSE_TOP,
          revAccel,
          drag
        ),
        brkDecel * 0.5
      );
    }
    if (cruise > 0.5) {
      // Stick at rest: holds the set speed, braking out of reverse first
      if (forward < -0.5) return brkDecel;
      return _buggyClamp(
        (cruise - forward) * 1.5 + drag,
        -brkDecel * 0.3,
        _buggyEngineAccel(Math.max(0, forward), top, engAccel, drag)
      );
    }
    // No cruise and the stick at rest: coasts to a stop
    return forward > 0.5 ? -D.ROLL_DRAG : forward < -0.5 ? D.ROLL_DRAG : 0;
  }

  // On water the buggy turns into a hovercraft: its wheels fold flat like
  // pontoons and it carries on at land speeds, sliding a little wider in
  // the turns. Driving out onto land folds the wheels back down.
  const BUGGY_HOVER = {
    // Sideways grip (per second; tyres on the ground have 18)
    GRIP: 7,
    // Seconds for the wheels to fold flat, or back down
    FOLD_SECONDS: 0.5,
    // How far its origin sits below the water's surface as it hovers, so
    // the folded wheels skim it
    FLOAT_DEPTH: 0.3,
  };

  // Whether the buggy hovers at a spot: the ground as drawn (groundHeight)
  // is under the water's surface, or the terrain (elevation) counts it as
  // sea. Shallows off a beach can count as land yet be drawn several units
  // under the water: judged by elevation alone, the water's surface beside
  // them stood up as a wall and tipped the buggy onto its side.
  function buggyOverWater(groundHeight, elevation, waterLevel) {
    return (
      groundHeight < waterLevel - BUGGY_HOVER.FLOAT_DEPTH ||
      elevation <= waterLevel + 0.1
    );
  }

  // The drag slowing the buggy (units/s^2) at a forward speed: rolling
  // resistance (differentiated by surface when rollDrag is given) and air drag
  function buggyDrag(forward, rollDrag = BUGGY_DRIVE.ROLL_DRAG) {
    return rollDrag + BUGGY_DRIVE.AIR_DRAG * forward * forward;
  }

  // Moves the wheels' fold (0 down, 1 flat) toward flat over water and down
  // over land
  function stepBuggyHoverFold(fold, overWater, dt) {
    const target = overWater ? 1 : 0;
    const step = dt / BUGGY_HOVER.FOLD_SECONDS;
    return fold + Math.min(step, Math.max(-step, target - fold));
  }

  // --- BUGGY SURFACE, BIOME & WEATHER TRACTION PROFILES ---
  // Distinct, responsive rally-arcade surface profiles across paved, wet,
  // snowy, loose off-road, ice, swamp, salt-pan, and hovercraft water.
  const BUGGY_SURFACES = {
    tarmac: {
      gripRate: 25,
      maxGrip: 150,
      alphaPeak: 0.13,
      driftAngle: 0.34,
      rollDrag: 2.8,
      accel: 1.0,
      brake: 1.0,
      scrub: 0.52,
    },
    wet_tarmac: {
      gripRate: 19,
      maxGrip: 124,
      alphaPeak: 0.16,
      driftAngle: 0.41,
      rollDrag: 3.1,
      accel: 0.95,
      brake: 0.84,
      scrub: 0.44,
    },
    snow_road: {
      gripRate: 15,
      maxGrip: 108,
      alphaPeak: 0.18,
      driftAngle: 0.5,
      rollDrag: 3.8,
      accel: 0.88,
      brake: 0.74,
      scrub: 0.4,
    },
    dirt: {
      gripRate: 18,
      maxGrip: 125,
      alphaPeak: 0.18,
      driftAngle: 0.5,
      rollDrag: 4.0,
      accel: 0.95,
      brake: 0.88,
      scrub: 0.58,
    },
    // (the rally track: its tail comes round easily, and is easily held)
    gravel: {
      gripRate: 15,
      maxGrip: 114,
      alphaPeak: 0.2,
      driftAngle: 0.6,
      rollDrag: 4.0,
      accel: 0.97,
      brake: 0.8,
      scrub: 0.46,
    },
    salt_pan: {
      gripRate: 21,
      maxGrip: 136,
      alphaPeak: 0.15,
      driftAngle: 0.42,
      rollDrag: 2.4,
      accel: 0.99,
      brake: 0.92,
      scrub: 0.44,
    },
    sand: {
      gripRate: 15,
      maxGrip: 110,
      alphaPeak: 0.21,
      driftAngle: 0.56,
      rollDrag: 6.0,
      accel: 0.9,
      brake: 0.85,
      scrub: 0.62,
    },
    snow: {
      gripRate: 13,
      maxGrip: 98,
      alphaPeak: 0.22,
      driftAngle: 0.6,
      rollDrag: 5.0,
      accel: 0.86,
      brake: 0.75,
      scrub: 0.42,
    },
    swamp: {
      gripRate: 14,
      maxGrip: 104,
      alphaPeak: 0.2,
      driftAngle: 0.48,
      rollDrag: 6.4,
      accel: 0.85,
      brake: 0.82,
      scrub: 0.66,
    },
    ice: {
      gripRate: 9.5,
      maxGrip: 78,
      alphaPeak: 0.24,
      driftAngle: 0.66,
      rollDrag: 2.1,
      accel: 0.78,
      brake: 0.6,
      scrub: 0.28,
    },
    water: {
      gripRate: 7.5,
      maxGrip: 92,
      alphaPeak: 0.24,
      driftAngle: 0.6,
      rollDrag: 3.4,
      accel: 0.96,
      brake: 0.78,
      scrub: 0.36,
    },
  };

  function _blendTraction(out, target, w) {
    if (w <= 0) return;
    if (w >= 1) {
      out.gripRate = target.gripRate;
      out.maxGrip = target.maxGrip;
      out.alphaPeak = target.alphaPeak;
      out.driftAngle = target.driftAngle;
      out.rollDrag = target.rollDrag;
      out.accel = target.accel;
      out.brake = target.brake;
      out.scrub = target.scrub;
      return;
    }
    out.gripRate += (target.gripRate - out.gripRate) * w;
    out.maxGrip += (target.maxGrip - out.maxGrip) * w;
    out.alphaPeak += (target.alphaPeak - out.alphaPeak) * w;
    out.driftAngle += (target.driftAngle - out.driftAngle) * w;
    out.rollDrag += (target.rollDrag - out.rollDrag) * w;
    out.accel += (target.accel - out.accel) * w;
    out.brake += (target.brake - out.brake) * w;
    out.scrub += (target.scrub - out.scrub) * w;
  }

  // Lightweight frozen northern sea-ice shelf & frozen lake detector (0..1)
  // matching getElevation's ~4.0 N sea-ice shelf and ~4.4 N frozen lakes
  // without running full 3D terrain relief noise on every physics tick.
  function iceFactorAt(x, z, height, simplex, waterLevel = 40) {
    if (z > -17000) return 0;
    const wobble = simplex ? regionWobble(x, z, simplex, 5) * 0.3 : 0;
    const lat = -z / 5000 + wobble;
    let lakeIce = 0;
    if (
      height >= waterLevel + LAKE_ICE_RISE - 0.35 &&
      height <= waterLevel + LAKE_ICE_RISE + 0.35
    ) {
      lakeIce = smoothRamp(lat, 4.35, 4.5);
    }
    let shelfIce = 0;
    if (
      simplex &&
      z < -18000 &&
      height >= waterLevel + 0.3 &&
      height <= waterLevel + 28.0
    ) {
      const coastPast = continentPastFar(x, z, simplex);
      if (coastPast > 0 && seaIceAt(x, z, coastPast, simplex)) {
        shelfIce =
          smoothRamp(lat, 3.9, 4.4) *
          smoothRamp(waterLevel + 28.0 - height, 0, 12.0);
      }
    }
    return lakeIce > shelfIce ? lakeIce : shelfIce;
  }

  // Resolves surface classification and blended traction/drag parameters into
  // `out` (zero-alloc when `out` is provided). Blends smoothly across road
  // wetness/snow, biome boundaries, and amphibious hoverFold transitions.
  function sampleBuggyTraction(input = {}, out = null) {
    const res = out || {
      surface: 'dirt',
      wetness: 0,
      roadSnow: 0,
      gripRate: 18,
      maxGrip: 125,
      alphaPeak: 0.18,
      driftAngle: 0.5,
      rollDrag: 4.0,
      accel: 0.95,
      brake: 0.88,
      scrub: 0.58,
    };
    const kind = input.kind || 'ground';
    const explicit = input.surface || null;
    const roadDirt = !!input.roadDirt;
    const pavedAirport = !!input.pavedAirport;
    const snow = _buggyClamp01(input.snow || 0);
    const desert = _buggyClamp01(input.desert || 0);
    const swamp = _buggyClamp01(input.swamp || 0);
    const saltPan = _buggyClamp01(input.saltPan || 0);
    const beach = _buggyClamp01(input.beach || 0);
    const ice = _buggyClamp01(input.ice || 0);
    const roadWet = _buggyClamp01(input.roadWet || 0);
    const roadSnow = _buggyClamp01(input.roadSnow || 0);
    const isWater = kind === 'water' || explicit === 'water';
    const fold =
      input.hoverFold === undefined
        ? isWater
          ? 1
          : 0
        : _buggyClamp01(input.hoverFold);

    let label;
    if (explicit && explicit !== 'water' && BUGGY_SURFACES[explicit]) {
      _blendTraction(res, BUGGY_SURFACES[explicit], 1);
      label = explicit;
      if (explicit === 'tarmac') {
        if (roadWet > 0)
          _blendTraction(res, BUGGY_SURFACES.wet_tarmac, roadWet);
        if (roadSnow > 0) {
          _blendTraction(res, BUGGY_SURFACES.snow_road, roadSnow);
        }
        if (roadSnow > 0.35) label = 'snow_road';
        else if (roadWet > 0.25) label = 'wet_tarmac';
      }
    } else if ((kind === 'road' && !roadDirt) || pavedAirport) {
      _blendTraction(res, BUGGY_SURFACES.tarmac, 1);
      if (roadWet > 0) _blendTraction(res, BUGGY_SURFACES.wet_tarmac, roadWet);
      if (roadSnow > 0) _blendTraction(res, BUGGY_SURFACES.snow_road, roadSnow);
      label =
        roadSnow > 0.35
          ? 'snow_road'
          : roadWet > 0.25
            ? 'wet_tarmac'
            : 'tarmac';
    } else if (kind === 'road' && roadDirt) {
      const loose = !!input.roadLoose;
      _blendTraction(res, BUGGY_SURFACES[loose ? 'gravel' : 'dirt'], 1);
      if (roadSnow > 0)
        _blendTraction(res, BUGGY_SURFACES.snow, roadSnow * 0.7);
      label = roadSnow > 0.45 ? 'snow' : loose ? 'gravel' : 'dirt';
    } else {
      _blendTraction(res, BUGGY_SURFACES.dirt, 1);
      const sandW = desert > beach ? desert : beach;
      if (sandW > 0) _blendTraction(res, BUGGY_SURFACES.sand, sandW);
      if (saltPan > 0) _blendTraction(res, BUGGY_SURFACES.salt_pan, saltPan);
      if (swamp > 0) _blendTraction(res, BUGGY_SURFACES.swamp, swamp);
      if (snow > 0) _blendTraction(res, BUGGY_SURFACES.snow, snow);
      if (ice > 0) _blendTraction(res, BUGGY_SURFACES.ice, ice);
      if (ice > 0.45) label = 'ice';
      else if (snow > 0.35) label = 'snow';
      else if (swamp > 0.35) label = 'swamp';
      else if (saltPan > 0.45) label = 'salt_pan';
      else if (sandW > 0.35) label = 'sand';
      else label = 'dirt';
    }

    // Blend smoothly between land tyres and water hovercraft by hoverFold
    if (isWater) {
      const waterBlend = input.hoverFold === undefined ? 1 : 0.25 + 0.75 * fold;
      _blendTraction(res, BUGGY_SURFACES.water, waterBlend);
      label = 'water';
    } else if (fold > 0.001) {
      _blendTraction(res, BUGGY_SURFACES.water, fold * 0.75);
    }

    const isPaved =
      explicit === 'tarmac' ||
      explicit === 'wet_tarmac' ||
      explicit === 'snow_road' ||
      (kind === 'road' && !roadDirt) ||
      pavedAirport;
    res.surface = label;
    res.wetness = isWater ? 1 : roadWet;
    res.roadSnow = isWater ? 0 : isPaved ? roadSnow : Math.max(roadSnow, snow);
    return res;
  }

  // --- BUGGY TURNING, GRIP & PROGRESSIVE DRIFT ---
  // Progressive rally-arcade lateral grip, longitudinal weight transfer, and
  // natural counter-steering. Ordinary highway steering (|steerIn| < 0.75)
  // stays cleanly inside the tire grip envelope, while holding hard steering
  // past the knee, trail-braking, or triggering power slide progressively
  // loosens the rear. Counter-steering (steerIn opposing active slip) adds
  // stabilizing yaw torque to balance and modulate the slide or catch it
  // straight without any synthetic sign-flip whip.
  const BUGGY_TURN = {
    // Legacy per-kind constants retained for external/test compatibility;
    // stepBuggyHandling reads resolved per-surface values from BUGGY_SURFACES.
    GRIP_RATE: {road: 25, ground: 18, water: BUGGY_HOVER.GRIP},
    MAX_GRIP: {road: 150, ground: 125, water: 90},
    // Leaning in: the stick past LEAN_STEER, held, above LEAN_MIN_SPEED
    // (fully from LEAN_FULL_SPEED), builds over LEAN_SECONDS and lets go
    // over LEAN_RELEASE_SECONDS
    LEAN_STEER: 0.75,
    LEAN_MIN_SPEED: 90,
    LEAN_FULL_SPEED: 150,
    LEAN_SECONDS: 0.35,
    LEAN_RELEASE_SECONDS: 0.2,
    // Leaning in fully: the drift angle (radians), and how much more the
    // grip and the front wheels turn it (0.35 is 35% more)
    DRIFT_ANGLE: {road: 0.38, ground: 0.52, water: 0.6},
    LEAN_EXTRA: 0.35,
    // Past WILD_SPEED the drift swings wider, up to WILD_EXTRA more at top
    // speed
    WILD_SPEED: 180,
    WILD_EXTRA: 0.5,
    // How quickly the tail swings toward the drift angle, or back in line
    // (per second), slowing to KICK_RATE / (1 + KICK_FADE) at top speed
    KICK_RATE: 5,
    KICK_FADE: 3,
    // Speed lost to the sideways scrub, as a share of the grip at work
    SCRUB: 0.5,
    // How fast the front wheels turn toward the stick, and back to centre
    // (radians per second)
    STEER_RATE: 2.8,
    STEER_RETURN_RATE: 5.0,
    // In the air the stick turns the buggy (radians per second) to line up
    // the landing, though it carries on the way it was going
    AIR_YAW_RATE: 0.6,
    AIR_YAW_SECONDS: 0.3,
  };

  const _handlingTraction = {
    surface: 'dirt',
    wetness: 0,
    roadSnow: 0,
    gripRate: 18,
    maxGrip: 125,
    alphaPeak: 0.18,
    driftAngle: 0.5,
    rollDrag: 4.0,
    accel: 0.95,
    brake: 0.88,
    scrub: 0.58,
  };
  const _handlingTractionInput = {
    kind: 'ground',
    surface: null,
    roadWet: 0,
    roadSnow: 0,
    hoverFold: undefined,
  };
  const BUGGY_HANDLING_MAX_DT = 1 / 120;

  /**
   * One step of the buggy's steering, turning and progressive tire grip.
   * Updates car in place: velX/velZ (world, units/s), yaw, yawRate, steer
   * (front wheel angle), lean (0 to 1) and slide (0 to 1). Substeps internally
   * to <= 1/120 s for tight 30/60/120/144 fps invariance.
   *
   * @param {Object} car
   * @param {Object} p
   * @param {number} p.forward
   * @param {number} p.side
   * @param {number} p.steerIn - Stick, -1 (right) to 1 (left)
   * @param {string} p.kind - 'road', 'ground' or 'water'
   * @param {string|null} [p.surface] - Optional surface key in BUGGY_SURFACES
   * @param {Object|null} [p.traction] - Optional pre-computed traction from sampleBuggyTraction
   * @param {number} [p.wetness] - Surface wetness 0..1
   * @param {number} [p.roadSnow] - Road snow 0..1
   * @param {number} [p.hoverFold] - Amphibious hover fold 0..1
   * @param {number} [p.driveAccel] - Net longitudinal acceleration (units/s^2)
   * @param {number} [p.brake] - Normalized braking input 0..1
   * @param {boolean} [p.slide] - Power sliding (double-tap L/R or hard brake + steer)
   * @param {boolean} [p.hopHeld] - Holding up after a hop: more air control
   * @param {boolean} p.airborne
   * @param {number} p.wheelbase
   * @param {number} p.topSpeed
   * @param {number} p.dt
   * @returns {number} Slip angle (radians; positive with nose left of path)
   */
  function stepBuggyHandling(
    car,
    {
      forward,
      side,
      steerIn,
      kind,
      surface = null,
      traction = null,
      wetness = 0,
      roadSnow = 0,
      hoverFold = undefined,
      driveAccel = 0,
      brake = 0,
      slide = false,
      hopHeld = false,
      airborne,
      wheelbase,
      topSpeed,
      dt,
    }
  ) {
    const T = BUGGY_TURN;
    const M = BUGGY_MOVES;
    let tr = traction;
    if (!tr) {
      _handlingTractionInput.kind = kind || 'ground';
      _handlingTractionInput.surface =
        surface && BUGGY_SURFACES[surface] ? surface : null;
      _handlingTractionInput.roadWet = wetness;
      _handlingTractionInput.roadSnow = roadSnow;
      _handlingTractionInput.hoverFold = hoverFold;
      tr = sampleBuggyTraction(_handlingTractionInput, _handlingTraction);
    }

    // Longitudinal weight transfer: braking loads front & unloads rear for
    // natural trail-brake turn-in; throttle adds gentle power-oversteer bias
    // once already cornering/drifting.
    const brakeAmt = _buggyClamp01(brake);
    const accelNorm = _buggyClamp(driveAccel / 55, -1, 1);
    const wt = _buggyClamp(accelNorm - brakeAmt * 0.45, -0.85, 0.75);
    const rearGripTransfer = wt < 0 ? 1 + wt * 0.32 : 1 - wt * 0.06;
    const frontTurnTransfer = wt < 0 ? 1 - wt * 0.14 : 1;
    const trailBrakeKneeShift = wt < -0.2 ? (-wt - 0.2) * 0.2 : 0;
    const leanSteerKnee = Math.max(0.62, T.LEAN_STEER - trailBrakeKneeShift);

    const substeps =
      dt > BUGGY_HANDLING_MAX_DT + 1e-6
        ? Math.ceil(dt / BUGGY_HANDLING_MAX_DT)
        : 1;
    const hdt = dt / substeps;

    let fwd = forward;
    let lat = side;

    for (let step = 0; step < substeps; step++) {
      const speed = Math.hypot(fwd, lat);
      const slipNow = speed < 1 || fwd < 0 ? 0 : Math.atan2(lat, Math.abs(fwd));
      const absSlip = Math.abs(slipNow);
      const slipSign = absSlip > 0.03 ? Math.sign(slipNow) : 0;
      // Counter-steering applies only while opposing an active slide (>= ~6.9
      // deg, or >= ~3.5 deg during an established drift). Ordinary low-slip
      // S-curve transitions on water/ice never trigger drift-hold inflation.
      const inActiveSlide =
        absSlip > 0.12 || (absSlip > 0.06 && (car.lean || 0) > 0.15);
      const countering =
        !airborne &&
        fwd > 1 &&
        inActiveSlide &&
        slipSign !== 0 &&
        steerIn * slipSign < -0.02;
      const counterAmt = countering ? _buggyClamp01(-steerIn * slipSign) : 0;

      // Direction-aware catch window during firm opposite-lock counter-steering
      // so catching a slide straight doesn't immediately snap into an opposite
      // drift, while steering back the other way clears it immediately.
      let catchTimer = car.catchTimer || 0;
      let catchSign = car.catchSign || 0;
      const catchThreshold = Math.min(0.7, leanSteerKnee - 0.05);
      if (countering && counterAmt >= catchThreshold) {
        catchTimer = 0.22;
        catchSign = Math.sign(steerIn);
      } else if (catchTimer > 0) {
        if (steerIn * catchSign <= 0) {
          catchTimer = 0;
          catchSign = 0;
        } else {
          catchTimer = Math.max(0, catchTimer - hdt);
          if (catchTimer === 0) catchSign = 0;
        }
      }
      car.catchTimer = catchTimer;
      car.catchSign = catchSign;
      const catchActive = catchTimer > 0 && steerIn * catchSign > 0;

      // Progressive lean-in buildup when steering INTO a turn past the grip
      // knee. Counter-steering eases lean smoothly instead of flipping sign!
      const hardInto =
        !airborne &&
        !countering &&
        !catchActive &&
        Math.abs(steerIn) >= leanSteerKnee &&
        fwd > T.LEAN_MIN_SPEED;
      let leanRate;
      if (hardInto) {
        leanRate = 1 / T.LEAN_SECONDS;
      } else if (countering && absSlip > 0.08) {
        leanRate =
          counterAmt >= 0.7
            ? -1 / T.LEAN_RELEASE_SECONDS
            : -(0.7 + 2.2 * counterAmt);
      } else {
        leanRate = -1 / T.LEAN_RELEASE_SECONDS;
      }
      car.lean = _buggyClamp01((car.lean || 0) + leanRate * hdt);

      // Power slide (double-tap L/R or hard brake + steer) loosens the rear
      // quickly even at 40-70 kts, gated against counter-steer catch snaps
      const sliding =
        slide &&
        !airborne &&
        !countering &&
        !catchActive &&
        fwd > M.SLIDE_MIN_SPEED;
      const slideRate = sliding
        ? 1 / M.SLIDE_SECONDS
        : -1 / T.LEAN_RELEASE_SECONDS;
      car.slide = _buggyClamp01((car.slide || 0) + slideRate * hdt);

      const slideDrift =
        car.slide *
        _buggyClamp01(
          (fwd - M.SLIDE_MIN_SPEED) / (M.SLIDE_FULL_SPEED - M.SLIDE_MIN_SPEED)
        );
      const leanDrift =
        car.lean *
        _buggyClamp01(
          (fwd - T.LEAN_MIN_SPEED) / (T.LEAN_FULL_SPEED - T.LEAN_MIN_SPEED)
        );
      const drift = slideDrift > leanDrift ? slideDrift : leanDrift;
      const boost = 1 + T.LEAN_EXTRA * drift;

      // Front wheel lock: grip-limited with speed, gently boosted in a drift
      // and under trail-brake front load
      const limit = Math.min(
        BUGGY_DRIVE.MAX_STEER,
        Math.atan(
          Math.tan(buggySteerLimit(speed, wheelbase)) *
            boost *
            frontTurnTransfer
        )
      );
      const targetSteer = steerIn * limit;
      const returning =
        targetSteer === 0 || Math.sign(targetSteer) !== Math.sign(car.steer);
      const sRate = returning ? T.STEER_RETURN_RATE : T.STEER_RATE;
      car.steer += _buggyClamp(
        targetSteer - car.steer,
        -sRate * hdt,
        sRate * hdt
      );

      if (!airborne && speed >= 1) {
        // Progressive tire lateral force curve: crisp linear grip inside
        // alphaPeak, then smooth saturation and gentle post-peak softening so
        // slides break away and recover organically.
        const alphaExcess =
          Math.max(0, absSlip - tr.alphaPeak) / Math.max(0.05, tr.alphaPeak);
        const tireSat = 1 / (1 + 0.25 * alphaExcess);
        const slideLoose = 1 - M.SLIDE_LOOSEN * car.slide;
        const transferBlend = Math.max(
          _buggyClamp01((drift - 0.02) / 0.06),
          _buggyClamp01((absSlip - 0.04) / 0.06)
        );
        const transferScale = 1 + (rearGripTransfer - 1) * transferBlend;
        const loose = slideLoose * transferScale;
        const gripRateEff = tr.gripRate * loose * (0.62 + 0.38 * tireSat);
        const maxGripEff =
          tr.maxGrip *
          buggyGripScale(speed) *
          boost *
          loose *
          (0.76 + 0.24 * tireSat);
        const quick = Math.abs(lat) * (1 - Math.exp(-gripRateEff * hdt));
        const lateral = Math.min(quick, maxGripEff * hdt);

        const along = fwd < 0 ? -1 : 1;
        let slipAfter = Math.atan2(lat, Math.abs(fwd));
        const pathTurnMag = Math.min(Math.abs(slipAfter), lateral / speed);
        const pathYawRate =
          hdt > 1e-6 ? (Math.sign(slipAfter) * pathTurnMag) / hdt : 0;
        slipAfter -= Math.sign(slipAfter) * pathTurnMag;
        const scrubbed = Math.max(
          0,
          speed - tr.scrub * lateral * Math.abs(Math.sin(slipAfter))
        );
        fwd = along * scrubbed * Math.cos(slipAfter);
        lat = scrubbed * Math.sin(slipAfter);

        const kick = T.KICK_RATE / (1 + T.KICK_FADE * (speed / topSpeed) ** 2);
        const wild =
          1 +
          T.WILD_EXTRA *
            _buggyClamp01((speed - T.WILD_SPEED) / (topSpeed - T.WILD_SPEED));
        const steerYaw = (fwd * Math.tan(car.steer)) / wheelbase;

        let wantYaw;
        if (fwd <= 0) {
          wantYaw = steerYaw;
        } else if (countering) {
          // Natural counter-steering: opposite lock NEVER inflates slip above
          // current absSlip or flips wantSlip to the opposite side. Tiny
          // nudges decay smoothly; moderate opposite lock balances an active
          // high-speed drift; firm opposite lock (>= 0.74) catches straight.
          const holdEngage = _buggyClamp01((counterAmt - 0.02) / 0.16);
          const holdFrac = _buggyClamp01((0.74 - counterAmt) / 0.44);
          const speedScale = _buggyClamp01(
            (fwd - 55) / (T.LEAN_FULL_SPEED - 55)
          );
          const powerSustain =
            wt > 0.1 ? 1 + wt * 0.12 : wt < -0.1 ? 0.78 : 0.9;
          const maxHold =
            tr.driftAngle *
            wild *
            powerSustain *
            0.9 *
            holdFrac *
            holdEngage *
            speedScale;
          const holdMag = Math.min(absSlip, maxHold);
          const holdSlip = slipSign * holdMag;
          const slipErr = holdSlip - slipNow;
          const catchGain = kick * (0.9 + 0.4 * counterAmt);
          const excessOverHold = Math.max(0, absSlip - holdMag);
          const checkDamp = _buggyClamp01(excessOverHold / 0.12) * counterAmt;
          wantYaw = pathYawRate * (1 - 1.1 * checkDamp) + catchGain * slipErr;
        } else {
          // Steering into a turn or releasing stick: smooth progressive drift
          // envelope (with weight-transfer bonus on trail-brake / power-on) or
          // natural self-aligning caster torque back to straight.
          const wtDriftBonus =
            wt < -0.15
              ? -wt * 0.16
              : wt > 0.15 && (drift > 0.1 || absSlip > 0.08)
                ? wt * 0.12
                : 0;
          const dirSign =
            Math.abs(steerIn) > 0.05 ? Math.sign(steerIn) : slipSign;
          const wantSlip =
            dirSign *
            tr.driftAngle *
            wild *
            (1 + M.SLIDE_EXTRA * car.slide) *
            (1 + wtDriftBonus) *
            drift;
          wantYaw = steerYaw + kick * (wantSlip - slipNow);
        }

        const ease = 0.08 + 0.06 * Math.min(1, Math.abs(fwd) / topSpeed);
        car.yawRate += (wantYaw - car.yawRate) * (1 - Math.exp(-hdt / ease));
      } else if (airborne) {
        // In the air the stick turns it, and the spin dies away without it.
        // Holding up after a hop it turns faster, and carves its path round.
        const want = steerIn * T.AIR_YAW_RATE * (hopHeld ? M.HOP_AIR_YAW : 1);
        car.yawRate +=
          (want - car.yawRate) * (1 - Math.exp(-hdt / T.AIR_YAW_SECONDS));
        if (hopHeld && fwd > 1) {
          // The path's angle off the nose, closing
          const off = Math.atan2(lat, fwd);
          const turn = off * (1 - Math.exp(-M.HOP_CARVE_RATE * hdt));
          const ct = Math.cos(turn);
          const st = Math.sin(turn);
          const f2 = fwd * ct + lat * st;
          const s2 = lat * ct - fwd * st;
          fwd = f2;
          lat = s2;
        }
      } else {
        car.yawRate = 0;
      }

      const fx = -Math.sin(car.yaw);
      const fz = -Math.cos(car.yaw);
      const rx = Math.cos(car.yaw);
      const rz = -Math.sin(car.yaw);
      car.velX = fx * fwd + rx * lat;
      car.velZ = fz * fwd + rz * lat;
      car.yaw += car.yawRate * hdt;

      const nfx = -Math.sin(car.yaw);
      const nfz = -Math.cos(car.yaw);
      const nrx = Math.cos(car.yaw);
      const nrz = -Math.sin(car.yaw);
      fwd = nfx * car.velX + nfz * car.velZ;
      lat = nrx * car.velX + nrz * car.velZ;
    }

    return Math.hypot(fwd, lat) < 1 || fwd < 0 ? 0 : Math.atan2(lat, fwd);
  }

  // The buggy's chase camera (flight-camera.js, outline-pass.js): in a drift
  // it swings partway toward the velocity path so the tail steps out in the
  // frame (on by default, ?driftCam=0 turns it off). Opt in with ?speedCam=1
  // and the camera stays low to the road and only pulls back a little while
  // the field of view widens up to top speed; with ?blur=1 (anime) the
  // periphery streaks radially outward from the vanishing point.
  const BUGGY_CAMERA = {
    Z_START: 40,
    Z_END: 46,
    Y_START: 12,
    Y_END: 10.5,
    FOV_START: 60,
    FOV_END: 80,
    FOV_MOBILE_EXTRA: 5,
    // No wider than this, phones and a crystal's rush included: past it the
    // edges of the view stretch
    MAX_FOV: 80,
    SLIP_FOLLOW: 0.55,
    MAX_SLIP_YAW: 0.35,
    SLIP_EASE_SECONDS: 0.18,
    BLUR_START: 0.45,
  };

  // How far the chase camera swings toward the buggy's path in a drift
  // (radians about the vertical, applied to its anchor): partway toward the
  // velocity so the tail steps out in the frame, none from the driver's seat
  function buggySlipYaw(slip, seatLock = 0) {
    const C = BUGGY_CAMERA;
    const yaw = Math.min(
      C.MAX_SLIP_YAW,
      Math.max(-C.MAX_SLIP_YAW, -slip * C.SLIP_FOLLOW)
    );
    return yaw * (1 - Math.min(1, Math.max(0, seatLock)));
  }

  function buggyCameraVisuals({
    speedFactor = 0,
    slip = 0,
    seatLock = 0,
    mobile = false,
    topDown = 0,
  } = {}) {
    const C = BUGGY_CAMERA;
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const smoothstep = (e0, e1, x) => {
      const t = clamp((x - e0) / (e1 - e0), 0, 1);
      return t * t * (3 - 2 * t);
    };
    const sf = clamp(speedFactor, 0, 1);
    const seat = clamp(seatLock, 0, 1);
    const chase = 1 - seat;
    const view = 1 - clamp(topDown, 0, 1);
    const zBase = C.Z_START + (C.Z_END - C.Z_START) * sf;
    const yBase = C.Y_START + (C.Y_END - C.Y_START) * sf;
    const fov = Math.min(
      C.MAX_FOV,
      C.FOV_START +
        (C.FOV_END - C.FOV_START) * sf * chase +
        (mobile ? C.FOV_MOBILE_EXTRA : 0)
    );
    const slipYaw = buggySlipYaw(slip, seat);
    const peripheralBlur = smoothstep(C.BLUR_START, 1, sf) * view;
    return {zBase, yBase, fov, slipYaw, peripheralBlur};
  }

  exports.BUGGY_SURFACES = BUGGY_SURFACES;
  exports.sampleBuggyTraction = sampleBuggyTraction;
  exports.iceFactorAt = iceFactorAt;
  exports.BUGGY_TURN = BUGGY_TURN;
  exports.stepBuggyHandling = stepBuggyHandling;
  exports.BUGGY_CAMERA = BUGGY_CAMERA;
  exports.buggyCameraVisuals = buggyCameraVisuals;
  exports.buggySlipYaw = buggySlipYaw;
  exports.BUGGY_DRIVE = BUGGY_DRIVE;
  exports.BUGGY_MOVES = BUGGY_MOVES;
  exports.BUGGY_HOVER = BUGGY_HOVER;
  exports.buggyOverWater = buggyOverWater;
  exports.buggyDrag = buggyDrag;
  exports.stepBuggyHoverFold = stepBuggyHoverFold;
  exports.buggySteerLimit = buggySteerLimit;
  exports.buggySteerAxis = buggySteerAxis;
  exports.buggyThrottleAxis = buggyThrottleAxis;
  exports.buggyDriveAccel = buggyDriveAccel;
})(ChillFlightLogic);
