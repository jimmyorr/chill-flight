// --- TIME OF DAY PICKER (logic) ---
// The pause menu's Time of day row (game-ui.js): Live follows the shared
// world clock (every player sees the same sky), and the other four hold the
// sun at one time until Live is picked again. Only the sun is held: the
// world clock runs on, so the moon's phase, aurora, cloud moods and the
// nightly fireworks schedule carry on as for everyone else. Times are the
// warped time of day (0 midnight, 0.5 noon; see computeTimeOfDay in
// chill-flight-logic.js), picked from sky sheets for each one's best light.

export const TIME_CHOICES = ['live', 'dawn', 'day', 'sunset', 'night'];

export const HELD_TIMES = {
  dawn: 0.262, // 06:17, pink sky and gold light, sun just up
  day: 0.45, // 10:48, high sun, full colour
  sunset: 0.738, // 17:43, warm horizon, long shadows
  night: 0.96, // 23:02, stars and moon, windows still lit
};

// A new pick sweeps the sun there forward in time (never backward), like a
// time-lapse, rather than snapping: about 3 s for any distance.
const SWEEP_RATE = 1.6; // per second, of the distance left
const SWEEP_MIN_SPEED = 0.03; // of a day per second, so it lands
const SETTLED = 0.0005;

// How far forward (0..1) from time a to time b, round the day
export function forwardGap(a, b) {
  return (((b - a) % 1) + 1) % 1;
}

// Moves the shown time of day toward target, forward only. Returns the new
// shown time and whether it has arrived.
export function sweepTimeOfDay(shown, target, delta) {
  const gap = forwardGap(shown, target);
  // A pick just behind (a moment ago, e.g. Live catching its own clock) is
  // reached by standing still, not by going round the whole day
  if (gap < SETTLED || gap > 1 - SETTLED) return {tod: target, done: true};
  const step = Math.max(
    gap * (1 - Math.exp(-SWEEP_RATE * delta)),
    SWEEP_MIN_SPEED * delta
  );
  if (step >= gap) return {tod: target, done: true};
  return {tod: (shown + step) % 1, done: false};
}

// Which choice the row shows as picked: null (none) when the debug panel or
// a ?tod= link has set the time instead
export function pickedTimeChoice(held, manualTimeOfDay) {
  if (manualTimeOfDay !== undefined) return null;
  return held || 'live';
}

// --- FIRST-EVER FLIGHT ATMOSPHERE ---
// Brand-new players (before chill_flight_played_before is set) always spawn at
// the Falls heading 15 deg NNW with "Birds of a Feather" playing. Starting at
// Sunrise (0.268, ~06:26) puts a warm golden glow behind the Falls and ocean
// on the right while crisp blue fills the left, then flows naturally forward
// into bright day and sunset. Weather starts dry with scattered mixed clouds
// for holdSeconds, then eases smoothly into live procedural weather over
// fadeSeconds.
export const FIRST_FLIGHT = {
  tod: 0.268,
  cloudMood: 'mixed',
  cloudCover: 0.28,
  holdSeconds: 45,
  fadeSeconds: 90,
};

export function shouldUseFirstFlightAtmosphere({
  playedBefore = false,
  roomParam = null,
  startTod = null,
  startClock = null,
} = {}) {
  return (
    !playedBefore &&
    !roomParam &&
    (startTod === null || startTod === undefined || Number.isNaN(startTod)) &&
    (startClock === null ||
      startClock === undefined ||
      Number.isNaN(startClock))
  );
}

// Cycle position (seconds in [0, cycleDurationS)) for a first-ever flight
// starting at targetCycleSeconds and flowing forward with unpaused flight time
// (so slow initial shader compiles or pausing never skip past Sunrise).
export function firstFlightSecondsInCycle(
  targetCycleSeconds,
  elapsedSeconds = 0,
  cycleDurationS = 360
) {
  const s = targetCycleSeconds + Math.max(0, elapsedSeconds || 0);
  return ((s % cycleDurationS) + cycleDurationS) % cycleDurationS;
}

// Weight in [0, 1] for the curated first-flight clouds and dry weather:
// 1 while on the loading screen (elapsed == null) and for the first
// holdSeconds of flight, then smoothstepped down to 0 over fadeSeconds.
export function firstFlightWeatherWeight(elapsedSeconds) {
  if (elapsedSeconds === null || elapsedSeconds === undefined) return 1;
  if (elapsedSeconds <= FIRST_FLIGHT.holdSeconds) return 1;
  const t =
    (elapsedSeconds - FIRST_FLIGHT.holdSeconds) / FIRST_FLIGHT.fadeSeconds;
  if (t >= 1) return 0;
  return 1 - t * t * (3 - 2 * t);
}

// --- SMOOTH HORIZON WARMING ---
// Warms a cool horizon color (hslA: daytime or twilight blue) toward a sunset
// target (hslB: coral/orange/gold) through a neutral mist crossover at
// HORIZON_HAZE_AT. Both sides meet at exact 0 saturation with zero slope
// (C1 continuous) so twilight transitions (such as 18:36->18:37 and
// 05:21->05:22) never snap across the color wheel like a switch.
export const HORIZON_HAZE_AT = 0.16;
const HORIZON_HAZE_LIFT = 0.025;
const HORIZON_GOLD_DEGREES = 12;

export function warmHorizonHSL(
  hslA,
  hslB,
  t,
  hueShift = 0,
  out = {h: 0, s: 0, l: 0}
) {
  const ct = Math.max(0, Math.min(1, t));
  let l = hslA.l + (hslB.l - hslA.l) * ct;
  if (ct < 2 * HORIZON_HAZE_AT) {
    const s = Math.sin((Math.PI * ct) / (2 * HORIZON_HAZE_AT));
    l += HORIZON_HAZE_LIFT * s * s;
  }
  const clampedL = Math.min(0.92, l);
  if (ct < HORIZON_HAZE_AT) {
    const u = ct / HORIZON_HAZE_AT;
    const cool = (1 - u) * (1 - u);
    out.h = hslA.h;
    out.s = hslA.s * cool;
    out.l = clampedL;
    return out;
  }
  const v = (ct - HORIZON_HAZE_AT) / (1 - HORIZON_HAZE_AT);
  let h = hslB.h + ((1 - v) * HORIZON_GOLD_DEGREES + hueShift) / 360;
  // Warm sunset horizons (red-orange-gold) deepen toward crimson, never wrapping into magenta
  if (hslB.h <= 0.18 && h < 0.014) {
    h = 0.014;
  }
  const omv = 1 - v;
  const warmSat = (v * v) / (v * v + 0.18 * omv * omv);
  out.h = (h + 1) % 1;
  out.s = hslB.s * warmSat;
  out.l = clampedL;
  return out;
}
