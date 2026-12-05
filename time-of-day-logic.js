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

// A new pick sweeps the sun forward like a cinematic time-lapse (never
// backward): smooth acceleration from standstill, a capped cruise speed so
// sunrises, sunsets and starry nights remain readable instead of strobing past
// in two frames, and an unhurried ease-out landing (~2.3-3.0 s for 4-7 h,
// scaling smoothly to ~5.3-5.6 s for an 18-20 h wrap).
export const SWEEP_MAX_SPEED = 0.2; // day/s (~4.8 in-game hours/s peak)
const SWEEP_ACCEL = 0.16; // day/s^2 (~1.25 s ease-in to full cruise)
const SWEEP_DECEL = 0.1; // day/s^2 (~2.0 s ease-out settle)
const SWEEP_MIN_SPEED = 0.012; // day/s (clean landing, still >3x live clock)
const SETTLED = 0.0005;
// Extra cloud-drift multiplier per unit of sweep speed (at peak 0.20 day/s,
// clouds glide ~4.6x normal speed in lockstep with the sweeping sun)
export const SWEEP_CLOUD_BOOST = 18;

// How far forward (0..1) from time a to time b, round the day
export function forwardGap(a, b) {
  return (((b - a) % 1) + 1) % 1;
}

// Moves the shown time of day forward toward target with smooth ease-in,
// capped cruise speed, and ease-out braking. Pass the previous frame's
// `speed` (default 0) so mid-sweep retargeting stays velocity-continuous.
export function sweepTimeOfDay(shown, target, delta, speed = 0) {
  const gap = forwardGap(shown, target);
  // A pick just behind (a moment ago, e.g. Live catching its own clock) is
  // reached by standing still, not by going round the whole day
  if (gap < SETTLED || gap > 1 - SETTLED) {
    return {tod: target, speed: 0, done: true};
  }
  const dt = Math.max(0, Math.min(0.1, delta));
  if (dt === 0) return {tod: shown, speed: Math.max(0, speed), done: false};
  const v0 = Math.max(0, speed);
  // Braking envelope: sqrt(2 * decel * gap) lands smoothly at 0 right on target
  const brakeSpeed = Math.max(
    SWEEP_MIN_SPEED,
    Math.sqrt(2 * SWEEP_DECEL * gap)
  );
  const desired = Math.min(SWEEP_MAX_SPEED, brakeSpeed);
  let nextSpeed;
  if (desired >= v0) {
    nextSpeed = Math.min(desired, v0 + SWEEP_ACCEL * dt);
  } else {
    // If retargeted close in while already cruising, brake smoothly over the
    // exact remaining distance instead of clamping speed abruptly
    const neededDecel = Math.max(
      SWEEP_DECEL * 1.5,
      (v0 * v0) / Math.max(2 * gap, 1e-4)
    );
    nextSpeed = Math.max(desired, v0 - neededDecel * dt);
  }
  const step = 0.5 * (v0 + nextSpeed) * dt;
  if (step >= gap) return {tod: target, speed: 0, done: true};
  return {tod: (shown + step) % 1, speed: nextSpeed, done: false};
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
