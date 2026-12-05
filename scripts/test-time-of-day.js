// Time of day picker logic (time-of-day-logic.js): the sun sweeps forward
// to a pick and lands on it, Live catches the clock without going round the
// day, and the row shows the right choice.
import assert from 'assert';
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {
  FIRST_FLIGHT,
  HELD_TIMES,
  HORIZON_HAZE_AT,
  SWEEP_MAX_SPEED,
  TIME_CHOICES,
  firstFlightSecondsInCycle,
  firstFlightWeatherWeight,
  forwardGap,
  pickedTimeChoice,
  shouldUseFirstFlightAtmosphere,
  sweepTimeOfDay,
  warmHorizonHSL,
} from '../time-of-day-logic.js';

console.log('Checking time of day picker...');

// Every held choice has a time, and Live has none
for (const c of TIME_CHOICES) {
  if (c === 'live') assert.strictEqual(HELD_TIMES[c], undefined);
  else assert.ok(HELD_TIMES[c] > 0 && HELD_TIMES[c] < 1, c);
}

assert.ok(Math.abs(forwardGap(0.9, 0.1) - 0.2) < 1e-9);
assert.ok(Math.abs(forwardGap(0.1, 0.9) - 0.8) < 1e-9);

// Sweeps forward only (noon to dawn goes through the night) with smooth
// ease-in, capped cruise speed, and silky ease-out landing
function sweep(from, to, maxSeconds, fps = 60, initialSpeed = 0) {
  let tod = from;
  let speed = initialSpeed;
  let peakSpeed = initialSpeed;
  let passedMidnight = false;
  let progressAtHalfSec = 0;
  const totalGap = forwardGap(from, to);
  const dt = 1 / fps;
  for (let s = 0; s < maxSeconds; s += dt) {
    const prev = tod;
    const r = sweepTimeOfDay(tod, to, dt, speed);
    if (r.tod < prev) passedMidnight = true;
    else assert.ok(r.tod >= prev, 'never backward');
    tod = r.tod;
    speed = r.speed;
    if (speed > peakSpeed) peakSpeed = speed;
    if (Math.abs(s + dt - 0.5) < dt / 2 && totalGap > 0) {
      progressAtHalfSec = 1 - forwardGap(tod, to) / totalGap;
    }
    if (r.done) {
      return {
        tod,
        seconds: s + dt,
        passedMidnight,
        peakSpeed,
        progressAtHalfSec,
      };
    }
  }
  throw new Error(`no landing from ${from} to ${to}`);
}
const toDawn = sweep(0.5, HELD_TIMES.dawn, 10);
assert.strictEqual(toDawn.tod, HELD_TIMES.dawn);
assert.ok(toDawn.passedMidnight, 'noon to dawn runs on through the night');
assert.ok(
  toDawn.seconds >= 4.5 && toDawn.seconds <= 6.2,
  `18.3h sweep should be cinematic 4.5-6.2s, got ${toDawn.seconds.toFixed(2)}s`
);
assert.ok(
  toDawn.peakSpeed <= SWEEP_MAX_SPEED + 1e-6,
  `peak speed ${toDawn.peakSpeed} must stay capped at ${SWEEP_MAX_SPEED}`
);
assert.ok(
  toDawn.progressAtHalfSec < 0.15,
  `ease-in should keep first 0.5s gentle (<15%), got ${(toDawn.progressAtHalfSec * 100).toFixed(1)}%`
);
const dawnToDay = sweep(HELD_TIMES.dawn, HELD_TIMES.day, 10);
assert.ok(
  dawnToDay.seconds >= 1.9 && dawnToDay.seconds <= 3.0,
  `4.5h hop should take ~2.0-3.0s, got ${dawnToDay.seconds.toFixed(2)}s`
);
const toSunset = sweep(0.5, HELD_TIMES.sunset, 10);
assert.ok(toSunset.seconds >= 2.2 && toSunset.seconds <= 3.5);
// Framerate independence: 20 fps lands within 0.15 s of 60 fps
const toDawn20 = sweep(0.5, HELD_TIMES.dawn, 10, 20);
assert.ok(
  Math.abs(toDawn20.seconds - toDawn.seconds) < 0.15,
  `20fps (${toDawn20.seconds.toFixed(2)}s) vs 60fps (${toDawn.seconds.toFixed(2)}s)`
);
// Mid-sweep retargeting close ahead brakes smoothly without overshooting
const retargeted = sweep(0.4, 0.45, 5, 60, SWEEP_MAX_SPEED);
assert.strictEqual(retargeted.tod, 0.45);
assert.ok(!retargeted.passedMidnight, 'close retarget must not overshoot');
assert.ok(retargeted.seconds > 0.3 && retargeted.seconds < 2.0);

// A target a moment behind (Live's clock just ahead of a held time that
// has crept past it) is reached at once, not by going round the day
const r = sweepTimeOfDay(0.5002, 0.5, 1 / 60);
assert.ok(r.done && r.tod === 0.5 && r.speed === 0);

// Which choice the row shows
assert.strictEqual(pickedTimeChoice(null, undefined), 'live');
assert.strictEqual(pickedTimeChoice('sunset', undefined), 'sunset');
assert.strictEqual(pickedTimeChoice('sunset', 0.3), null);

// Inverse of computeTimeOfDay round-trips cleanly across the 24h cycle
for (const tod of [
  0,
  0.1,
  HELD_TIMES.dawn,
  FIRST_FLIGHT.tod,
  0.35,
  0.5,
  HELD_TIMES.sunset,
  0.85,
  0.96,
]) {
  const sec = ChillFlightLogic.secondsInCycleForTimeOfDay(tod);
  const back = ChillFlightLogic.computeTimeOfDay(sec);
  assert.ok(
    Math.abs(back - tod) < 1e-9,
    `round-trip failed for tod=${tod}: sec=${sec}, back=${back}`
  );
}

// First-ever flight atmosphere gating
assert.strictEqual(shouldUseFirstFlightAtmosphere({playedBefore: false}), true);
assert.strictEqual(shouldUseFirstFlightAtmosphere({playedBefore: true}), false);
assert.strictEqual(
  shouldUseFirstFlightAtmosphere({playedBefore: false, roomParam: 'ABCD'}),
  false
);
assert.strictEqual(
  shouldUseFirstFlightAtmosphere({playedBefore: false, startTod: 0.74}),
  false
);
assert.strictEqual(
  shouldUseFirstFlightAtmosphere({
    playedBefore: false,
    startClock: 1790000000000,
  }),
  false
);

// First-flight sun starts at exact Sunrise and flows forward with elapsed flight time
{
  const targetSec = ChillFlightLogic.secondsInCycleForTimeOfDay(
    FIRST_FLIGHT.tod
  );
  const sec0 = firstFlightSecondsInCycle(targetSec, 0, 360);
  const tod0 = ChillFlightLogic.computeTimeOfDay(sec0);
  assert.ok(Math.abs(tod0 - FIRST_FLIGHT.tod) < 1e-9);
  const secLater = firstFlightSecondsInCycle(targetSec, 30, 360);
  const todLater = ChillFlightLogic.computeTimeOfDay(secLater);
  assert.ok(todLater > tod0, 'first-flight sun flows forward after launch');
  const secWrapped = firstFlightSecondsInCycle(targetSec, 360, 360);
  assert.ok(Math.abs(secWrapped - sec0) < 1e-9, 'wraps cleanly after 360 s');
}

// Weather/cloud weight holds at 1 while loading and for holdSeconds, then eases smoothly to 0
assert.strictEqual(firstFlightWeatherWeight(null), 1);
assert.strictEqual(firstFlightWeatherWeight(0), 1);
assert.strictEqual(firstFlightWeatherWeight(FIRST_FLIGHT.holdSeconds), 1);
const midFade = firstFlightWeatherWeight(
  FIRST_FLIGHT.holdSeconds + FIRST_FLIGHT.fadeSeconds * 0.5
);
assert.ok(Math.abs(midFade - 0.5) < 1e-9);
assert.strictEqual(
  firstFlightWeatherWeight(FIRST_FLIGHT.holdSeconds + FIRST_FLIGHT.fadeSeconds),
  0
);
assert.strictEqual(firstFlightWeatherWeight(999), 0);

// warmHorizonHSL stays C1-continuous across HORIZON_HAZE_AT (no lightswitch
// jump at dusk 18:36->18:37, pre-dawn 05:21->05:22, or golden hour)
{
  const hslToRgb = ({h, s, l}) => {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h * 6) % 2) - 1));
    const m = l - c / 2;
    const seg = Math.floor(h * 6) % 6;
    const [r, g, b] = [
      [c, x, 0],
      [x, c, 0],
      [0, c, x],
      [0, x, c],
      [x, 0, c],
      [c, 0, x],
    ][seg];
    return [r + m, g + m, b + m];
  };
  const coolDusk = {h: 0.62, s: 0.6, l: 0.25};
  const coolDay = {h: 0.58, s: 0.85, l: 0.62};
  const warmCoral = {h: 0.06, s: 0.9, l: 0.62};
  for (const [label, a, shift] of [
    ['dusk', coolDusk, -18],
    ['golden', coolDay, 0],
  ]) {
    // Both sides of HORIZON_HAZE_AT converge to exact 0 saturation
    const justBelow = warmHorizonHSL(
      a,
      warmCoral,
      HORIZON_HAZE_AT - 1e-4,
      shift
    );
    const justAbove = warmHorizonHSL(
      a,
      warmCoral,
      HORIZON_HAZE_AT + 1e-4,
      shift
    );
    assert.ok(justBelow.s < 1e-4, `${label} cool side hits 0 sat at crossover`);
    assert.ok(
      justAbove.s < 1e-4,
      `${label} warm side starts at 0 sat at crossover`
    );
    const rgbB = hslToRgb(justBelow);
    const rgbA = hslToRgb(justAbove);
    const crossJump = Math.hypot(
      rgbA[0] - rgbB[0],
      rgbA[1] - rgbB[1],
      rgbA[2] - rgbB[2]
    );
    assert.ok(
      crossJump < 0.002,
      `${label} crossover jump ${crossJump.toFixed(5)} must be negligible`
    );

    // Bounded max RGB change per 0.005 step across the full [0, 1] curve
    let prev = null;
    let maxStep = 0;
    for (let i = 0; i <= 200; i++) {
      const rgb = hslToRgb(warmHorizonHSL(a, warmCoral, i / 200, shift));
      if (prev) {
        maxStep = Math.max(
          maxStep,
          Math.hypot(rgb[0] - prev[0], rgb[1] - prev[1], rgb[2] - prev[2])
        );
      }
      prev = rgb;
    }
    assert.ok(
      maxStep < 0.04,
      `${label} max 0.005-step RGB delta ${maxStep.toFixed(4)} must stay smooth`
    );
  }
}

console.log('✅ Time of day picker');
