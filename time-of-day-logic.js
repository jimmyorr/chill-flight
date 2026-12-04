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
