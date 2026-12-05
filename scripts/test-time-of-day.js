// Time of day picker logic (time-of-day-logic.js): the sun sweeps forward
// to a pick and lands on it, Live catches the clock without going round the
// day, and the row shows the right choice.
import assert from 'assert';
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {
  FIRST_FLIGHT,
  HELD_TIMES,
  TIME_CHOICES,
  firstFlightSecondsInCycle,
  firstFlightWeatherWeight,
  forwardGap,
  pickedTimeChoice,
  shouldUseFirstFlightAtmosphere,
  sweepTimeOfDay,
} from '../time-of-day-logic.js';

console.log('Checking time of day picker...');

// Every held choice has a time, and Live has none
for (const c of TIME_CHOICES) {
  if (c === 'live') assert.strictEqual(HELD_TIMES[c], undefined);
  else assert.ok(HELD_TIMES[c] > 0 && HELD_TIMES[c] < 1, c);
}

assert.ok(Math.abs(forwardGap(0.9, 0.1) - 0.2) < 1e-9);
assert.ok(Math.abs(forwardGap(0.1, 0.9) - 0.8) < 1e-9);

// Sweeps forward only (noon to dawn goes through the night) and lands
function sweep(from, to, maxSeconds) {
  let tod = from;
  let passedMidnight = false;
  for (let s = 0; s < maxSeconds; s += 1 / 60) {
    const prev = tod;
    const r = sweepTimeOfDay(tod, to, 1 / 60);
    if (r.tod < prev) passedMidnight = true;
    else assert.ok(r.tod >= prev, 'never backward');
    tod = r.tod;
    if (r.done) return {tod, seconds: s, passedMidnight};
  }
  throw new Error(`no landing from ${from} to ${to}`);
}
const toDawn = sweep(0.5, HELD_TIMES.dawn, 10);
assert.strictEqual(toDawn.tod, HELD_TIMES.dawn);
assert.ok(toDawn.passedMidnight, 'noon to dawn runs on through the night');
assert.ok(toDawn.seconds < 6, `whole-day sweep took ${toDawn.seconds}s`);
const toSunset = sweep(0.5, HELD_TIMES.sunset, 10);
assert.ok(toSunset.seconds < 6);

// A target a moment behind (Live's clock just ahead of a held time that
// has crept past it) is reached at once, not by going round the day
const r = sweepTimeOfDay(0.5002, 0.5, 1 / 60);
assert.ok(r.done && r.tod === 0.5);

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

console.log('✅ Time of day picker');
