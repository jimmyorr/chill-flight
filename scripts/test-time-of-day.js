// Time of day picker logic (time-of-day-logic.js): the sun sweeps forward
// to a pick and lands on it, Live catches the clock without going round the
// day, and the row shows the right choice.
import assert from 'assert';
import {
  HELD_TIMES,
  TIME_CHOICES,
  forwardGap,
  pickedTimeChoice,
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

console.log('✅ Time of day picker');
