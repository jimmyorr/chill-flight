#!/usr/bin/env node
/**
 * scripts/test-lanterns.js
 *
 * Checks the lantern festival (lantern-logic.js) and the calendar that
 * keeps it, the fireworks and the hot air balloons apart (night-calendar.js):
 * never two on one night, every place gets a turn, the same lanterns for
 * everyone, none through the ground, all burnt out before dawn, and no
 * jumps as they rise.
 */
import {
  DAY_CYCLE_MS,
  FIREWORK_MODES,
  nightClockState,
  scheduledVenuesForNight,
} from '../fireworks-logic.js';
import {nightKind} from '../night-calendar.js';
import {
  LANTERNS,
  lanternAt,
  lanternVenue,
  planLanterns,
} from '../lantern-logic.js';

let failed = false;
function check(ok, what) {
  console.log(`  ${ok ? 'Passed' : 'FAILED'}: ${what}`);
  if (!ok) failed = true;
}

console.log('Testing the lantern festival...');
const venues = Array.from({length: 8}, (_, i) => ({
  id: `v${i}`,
  x: i * 1000,
  y: 50,
  z: 0,
}));
const SEED = 20261225;
const {SCHEDULED, HOLIDAY} = FIREWORK_MODES;

{
  let both = 0;
  let bare = 0;
  let twice = 0;
  const turns = {};
  let last = null;
  for (let night = -120; night < 120; night++) {
    const lanterns = lanternVenue(venues, SEED, night, SCHEDULED);
    const fireworks = scheduledVenuesForNight(venues, SEED, night, SCHEDULED);
    const balloons = nightKind(night) === 'balloons';
    const events = !!lanterns + fireworks.length + balloons;
    if (events > 1) both++;
    if (events < 1) bare++;
    if (!lanterns) continue;
    turns[lanterns.id] = (turns[lanterns.id] || 0) + 1;
    if (lanterns === last) twice++;
    last = lanterns;
  }
  check(both === 0, 'lanterns, fireworks and balloons never share a night');
  check(bare === 0, 'and every night is one of them');
  check(
    venues.every((v) => turns[v.id] === 10) && twice === 0,
    'every place has its turn, never twice running'
  );
  check(
    [0, 1, 2].every((n) => !lanternVenue(venues, SEED, n, HOLIDAY)),
    "a holiday's nights are all the fireworks'"
  );
  check(
    [0, 1, 2].every((n) => lanternVenue(venues, SEED, n, SCHEDULED, true)),
    '?lanterns=1 holds it every night'
  );
}

const ground = (x) => 50 + Math.max(0, x) * 0.1;
const plan = planLanterns(venues[3], SEED, 1, ground);
check(
  JSON.stringify(plan) ===
    JSON.stringify(planLanterns(venues[3], SEED, 1, ground)) &&
    JSON.stringify(plan) !==
      JSON.stringify(planLanterns(venues[3], SEED, 4, ground)),
  'the same lanterns for everyone, others the next time'
);
{
  const length = LANTERNS.END - LANTERNS.START;
  let low = Infinity;
  let high = 0;
  let jump = 0;
  const now = {};
  const was = {};
  const up = new Map();
  for (const l of plan) {
    let had = false;
    for (let age = 0; age <= length + 1; age += 0.5) {
      lanternAt(l, age, 0.6, 0.8, now);
      if (now.size > 0) {
        up.set(age, (up.get(age) || 0) + 1);
        low = Math.min(low, now.y - ground(l.x));
        high = Math.max(high, now.y - ground(l.x));
        if (had) {
          jump = Math.max(
            jump,
            Math.hypot(now.x - was.x, now.y - was.y, now.z - was.z) * 2
          );
        }
        Object.assign(was, now);
      }
      had = now.size > 0;
    }
    if (lanternAt(l, length + 0.01, 0.6, 0.8, {}).size > 0) low = -1;
  }
  const most = Math.max(...up.values());
  check(low > 4, 'they set off from just over the ground');
  check(high > 300 && high < 800, `and rise high (${Math.round(high)} units)`);
  check(jump < 16, `smoothly (${jump.toFixed(1)} units/s at most)`);
  check(most > 200, `with ${most} in the sky at once`);
}
{
  const at = (hours) => nightClockState((hours / 24) * DAY_CYCLE_MS);
  const start = at(24).secFromMidnight + LANTERNS.START;
  const hour = 15;
  check(
    start > -5.5 * hour && start < -4 * hour && LANTERNS.END < 4 * hour,
    'from dusk to the small hours'
  );
}

if (failed) process.exit(1);
console.log('All lantern checks passed.');
