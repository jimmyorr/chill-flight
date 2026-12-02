#!/usr/bin/env node
/**
 * scripts/test-finds.js
 *
 * Checks finds.js (every kind is filled in, with a model find-models.js
 * builds, and lines that only use {dir}) and the rules in finds-logic.js:
 * a world's finds are the same every time for its seed, each on its kind
 * of ground and spaced apart, off the airports; flying within range finds
 * one, once; the logbook keeps kinds across days but today's finds only
 * for today; a rumour points at an unfound find near the airport, and
 * landing back there after finding it gets a reaction and clears it; props
 * are kept off the finds (clearingsNear, outsideClearings).
 */
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {PEOPLE} from '../people.js';
import {FIND_KINDS} from '../finds.js';
import {
  RUMOUR_RADIUS,
  RUMOUR_TIP,
  SPREAD,
  checkFinds,
  clearingsNear,
  directionOf,
  discover,
  findSites,
  fitsWhere,
  isFound,
  kindOf,
  newLog,
  outsideClearings,
  placeFinds,
  rangeOf,
  rumourFound,
  segueFor,
  spotted,
  talk,
  validLog,
} from '../finds-logic.js';

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);

let failures = 0;
function check(name, ok, detail = '') {
  if (ok) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.log(`  ✗ ${name}${detail ? `: ${detail}` : ''}`);
  }
}

console.log('Checking finds...');

// The builders find-models.js has (it needs a browser, so read from source)
const modelsSrc = fs.readFileSync(path.join(rootDir, 'find-models.js'), 'utf8');
const exported = modelsSrc.match(/FIND_MODELS = \{([^}]*)\}/)?.[1] || '';
const models = exported
  .split(',')
  .map((m) => m.trim())
  .filter(Boolean);
const problems = checkFinds(FIND_KINDS, models, PEOPLE);
check('finds.js is filled in', !problems.length, problems.join('; '));

// Pinned worlds
const SEEDS = [20260928, 20261128, 7];
const placed = {};
for (const seed of SEEDS) {
  ChillFlightLogic.WORLD_SEED = seed;
  simplex.seed(seed);
  placed[seed] = findSites();
}
ChillFlightLogic.WORLD_SEED = SEEDS[0];
simplex.seed(SEEDS[0]);
const sites = findSites();

check(
  'a world hides most of its finds',
  SEEDS.every((s) => placed[s].length >= 10),
  SEEDS.map((s) => placed[s].length).join(', ')
);
check(
  'the same seed places the same finds',
  JSON.stringify(sites) === JSON.stringify(placed[SEEDS[0]])
);
check(
  'another seed places them elsewhere',
  JSON.stringify(placed[SEEDS[1]]) !== JSON.stringify(placed[SEEDS[0]])
);
check(
  'each lies on its kind of ground',
  sites.every((s) => fitsWhere(kindOf(s.kind).where, s.x, s.z))
);
check(
  'finds are spaced apart',
  sites.every((a) =>
    sites.every((b) => a === b || Math.hypot(a.x - b.x, a.z - b.z) >= 2000)
  )
);
check(
  'finds are off the airports',
  sites.every((s) => !ChillFlightLogic.isOnAirport(s.x, s.z, 1200))
);
check(
  'each is within reach of an airport',
  sites.every((s) =>
    ChillFlightLogic.AIRPORTS.some(
      (a) => Math.hypot(a.x - s.x, a.z - s.z) <= SPREAD.MAX + 1
    )
  )
);

// Placement on made-up ground: flat land at 100 everywhere
const flat = placeFinds([{...FIND_KINDS[2], count: 3}], {
  rng: ChillFlightLogic.mulberry32(1),
  elevation: () => 100,
  open: () => true,
  anchors: [{x: 0, z: 0}],
  pool: 40,
});
check(
  'meadow finds go on flat low land',
  flat.length === 3 && flat.every((s) => s.kind === FIND_KINDS[2].id)
);
const none = placeFinds([{...FIND_KINDS[3], count: 2}], {
  rng: ChillFlightLogic.mulberry32(1),
  elevation: () => 100,
  open: () => true,
  anchors: [{x: 0, z: 0}],
  pool: 40,
});
check('no water, no shipwrecks', none.length === 0);
const noSnowBlocked = placeFinds([{...FIND_KINDS[2], count: 1, noSnow: true}], {
  rng: ChillFlightLogic.mulberry32(1),
  elevation: () => 100,
  open: () => true,
  climate: () => ({snow: 0.6, desert: 0}),
  anchors: [{x: 0, z: 0}],
  pool: 40,
});
check('noSnow keeps finds off snowy ground', noSnowBlocked.length === 0);
const noDesertBlocked = placeFinds(
  [{...FIND_KINDS[2], count: 1, noDesert: true}],
  {
    rng: ChillFlightLogic.mulberry32(1),
    elevation: () => 100,
    open: () => true,
    climate: () => ({snow: 0, desert: 0.5}),
    anchors: [{x: 0, z: 0}],
    pool: 40,
  }
);
check('noDesert keeps finds off desert ground', noDesertBlocked.length === 0);
const tilted = placeFinds([{...FIND_KINDS[2], count: 1, flat: [40, 2]}], {
  rng: ChillFlightLogic.mulberry32(1),
  elevation: (x) => 100 + x * 0.08,
  open: () => true,
  anchors: [{x: 0, z: 0}],
  pool: 40,
});
check('tight flat override rejects sloped ground', tilted.length === 0);

// --- Finding ---
const s0 = sites[0];
let log = newLog(SEEDS[0]);
check(
  'far off finds nothing',
  spotted(log, sites, s0.x + 5000, s0.h + 100, s0.z) === null
);
const range = rangeOf(kindOf(s0.kind));
check(
  'within range finds it',
  spotted(log, sites, s0.x + range * 0.5, s0.h + range * 0.5, s0.z)?.i === s0.i
);
check(
  'straight above, too high, does not',
  spotted(log, sites, s0.x, s0.h + range + 50, s0.z)?.i !== s0.i
);
log = discover(log, s0);
check('found is found', isFound(log, s0.i) && log.kinds[s0.kind] === 1);
check(
  'found once, not again',
  spotted(log, sites, s0.x, s0.h + 10, s0.z)?.i !== s0.i &&
    discover(log, s0) === log
);

// --- The logbook over days ---
const saved = JSON.parse(JSON.stringify(log));
const same = validLog(saved, SEEDS[0], sites);
check('saved today, kept today', isFound(same, s0.i));
const tomorrow = validLog(saved, SEEDS[1], placed[SEEDS[1]]);
check(
  'tomorrow starts a new day, keeping the kinds',
  !tomorrow.found.length && tomorrow.kinds[s0.kind] === 1
);
check(
  'a broken save starts over',
  validLog({kinds: 'x'}, SEEDS[0], sites).found.length === 0 &&
    validLog(null, SEEDS[0], sites).seed === SEEDS[0]
);
check(
  'found indices that are not finds are dropped',
  validLog({...saved, found: [0, 999, 'x']}, SEEDS[0], sites).found.length === 1
);

// --- Rumours ---
const ray = PEOPLE.find((p) => p.name === 'Ray');
const home = ChillFlightLogic.AIRPORTS.find((a) => a.name === ray.airport);
const rng = ChillFlightLogic.mulberry32(3);
let r = talk(newLog(SEEDS[0]), sites, ray, home, rng);
const rumour = r.log.rumour;
check('landing with no rumour on hears one', !!rumour && r.lines.length > 0);
check(
  'the first rumour comes with the map tip',
  r.tip === true && r.log.tipped && !r.lines.some((l) => l.text === RUMOUR_TIP)
);
const target = rumour && sites[rumour.site];
check(
  'the rumour is about the nearest unfound find',
  target &&
    sites.every(
      (s) =>
        Math.hypot(s.x - home.x, s.z - home.z) >=
        Math.hypot(target.x - home.x, target.z - home.z)
    )
);
check(
  'the find is inside its circle',
  target && Math.hypot(target.x - rumour.x, target.z - rumour.z) < rumour.r,
  rumour &&
    `${Math.round(Math.hypot(target.x - rumour.x, target.z - rumour.z))} of ${RUMOUR_RADIUS}`
);
check(
  '{dir} is the way the circle lies',
  r.lines[0].words.dir === directionOf(rumour.x - home.x, rumour.z - home.z)
);
let log2 = r.log;
check(
  'no second rumour while one is on',
  talk(log2, sites, ray, home, rng).lines.length === 0
);
const other = ChillFlightLogic.AIRPORTS.find((a) => a.name !== home.name);
log2 = discover(log2, target);
check('found the rumour', rumourFound(log2));
check(
  'landing elsewhere says nothing about it',
  talk(log2, sites, ray, other, rng).lines.length === 0
);
r = talk(log2, sites, ray, home, rng);
check(
  'landing back there gets a reaction and clears it',
  r.lines.length > 0 && !r.log.rumour && r.log.told === 1
);
const again = talk(r.log, sites, ray, home, rng);
check(
  'then the next rumour, without the tip',
  !!again.log.rumour && again.log.rumour.site !== target.i && !again.tip
);
const own = {
  ...ray,
  rumours: {[target.kind]: ['My own rumour {dir}.']},
  reactions: {[target.kind]: ['My own reaction.']},
};
const ownRumour = talk(newLog(SEEDS[0]), sites, own, home, rng);
check(
  "a person's own lines win",
  ownRumour.lines[0].text === 'My own rumour {dir}.' &&
    talk(discover(ownRumour.log, target), sites, own, home, rng).lines[0]
      .text === 'My own reaction.'
);
check(
  'a rumour that cannot be found nearby is not told',
  talk(newLog(SEEDS[0]), [], ray, home, rng).lines.length === 0
);

// --- Segues ---
const bonnie = PEOPLE.find((p) => p.name === 'Bonnie');
check(
  'a rumour starts with a segue, remembered for next time',
  !!again.segue && again.log.segue === again.segue.text
);
{
  const segRng = ChillFlightLogic.mulberry32(7);
  let last = null;
  let repeats = 0;
  let partnered = 0;
  for (let i = 0; i < 200; i++) {
    const sg = segueFor(bonnie, last, segRng);
    if (sg.text === last) repeats++;
    if (sg.words.partner) partnered++;
    last = sg.text;
  }
  check('never the same segue twice in a row', repeats === 0);
  check(
    'partners are named some of the time',
    partnered > 40 && partnered < 120,
    `${partnered} of 200`
  );
  check(
    'no partner, no partner segues',
    !segueFor({name: 'X'}, null, segRng).words.partner
  );
  check(
    "a person's own segues win",
    ray.segues.includes(segueFor({...ray, partner: null}, null, segRng).text)
  );
}

// --- Clearings ---
const cleared = clearingsNear(sites, s0.x + 500, s0.z, 750);
const kind0 = kindOf(s0.kind);
check(
  'props are kept off a find',
  kind0.clear === 0 ||
    (cleared.some((c) => c.x === s0.x) &&
      !outsideClearings(cleared, s0.x + 3, s0.z) &&
      outsideClearings(cleared, s0.x + kind0.clear + 5, s0.z))
);
check(
  'far chunks have none',
  clearingsNear(sites, 900000, 900000, 750).length === 0
);

if (failures) {
  console.log(`\n${failures} finds check(s) failed.`);
  process.exit(1);
}
console.log('Finds tests passed.');
