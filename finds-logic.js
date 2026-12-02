// --- FINDS: LOGIC ---
// The rules for the hidden finds (finds.js has the kinds, discoveries.js
// plays them). Each day's world (its seed) hides its own: one each of
// DAILY kinds picked from them, out in the country 2 to 10 km from the
// airports, each on the kind
// of ground it needs (WHERE). Flying (or driving) within range of one finds
// it. The logbook keeps today's finds and, across days, how many of each
// kind you've ever found. People at the airports pass on one rumour at a
// time: a find near their airport you haven't found yet, roughly marked on
// the map. Find it, land back there, and they react.
// No DOM, three.js or i18n, so the terrain workers (which keep props off
// the finds: clearingsNear) and scripts/test-finds.js can run it.
import {ChillFlightLogic} from './chill-flight-logic.js';
import {simplex} from './noise.js';
import {FIND_KINDS, RUMOUR_SEGUES} from './finds.js';

// Finds and rumours are on unless ?explore=0 turns them off. The charted
// map (land hidden under cloud till you've flown over it, charting.js) is
// a separate prototype, off unless ?fog=1 asks for it.
export const EXPLORE = ChillFlightLogic.urlParams?.get('explore') !== '0';
export const FOG = EXPLORE && ChillFlightLogic.urlParams?.get('fog') === '1';

// The kinds of ground a find can lie on (finds.js `where`)
export const WHERE = ['shore', 'water', 'meadow', 'hills', 'peaks'];
// How many kinds each day's world hides, one of each (fewer if it can't
// find good spots for them)
export const DAILY = 10;
// How close (world units, in a straight line) you're told one's nearby
// (photographing it is what finds it), unless its kind says
export const RANGE = 700;
// Finds lie this far from the airport they're placed round (world units)
export const SPREAD = {MIN: 2200, MAX: 10000};
// And at least this far from each other
const SPACING = 2000;
// Spots tried for each world's finds
const POOL = 240;
// How far from an airport its people know of finds
export const RUMOUR_RANGE = 12000;
// A rumour's circle on the map (radius, world units): the find is inside
// it, not at its middle
export const RUMOUR_RADIUS = 1600;
// Said with the first rumour you ever hear (translated where it's said)
export const RUMOUR_TIP = 'Marked on your map';

const WATER = 40;
// The ground sampler: ChillFlightLogic's, for this world
const ELEV_PARAMS = {
  WATER_LEVEL: WATER,
  MOUNTAIN_LEVEL: 180,
  MAP_WORLD_SIZE: 10000 * ChillFlightLogic.SCALE,
  MAP_HEIGHT_SCALE: 400,
};
const lerp = (a, b, k) => a + (b - a) * k;
function worldElevation(x, z) {
  return ChillFlightLogic.getElevation(x, z, simplex, ELEV_PARAMS, lerp);
}
function worldClimate(x, z) {
  return {
    snow: ChillFlightLogic.snowFactorAt(
      z,
      ChillFlightLogic.snowNoiseShift(x, z, simplex)
    ),
    desert: ChillFlightLogic.desertLowlandAt(x, z, simplex),
  };
}
const MILD_CLIMATE = () => ({snow: 0, desert: 0});

const RING8 = Array.from({length: 8}, (_, i) => [
  Math.sin((i * Math.PI) / 4),
  -Math.cos((i * Math.PI) / 4),
]);

// Whether the ground round (x, z) stays within tolerance of height h
// (four points round it, or all eight with dry), and dry unless not `dry`
function level(elevation, x, z, h, reach, tolerance, dry = true) {
  return RING8.every(([dx, dz], i) => {
    if (!dry && i % 2) return true;
    const h2 = elevation(x + dx * reach, z + dz * reach);
    return (!dry || h2 > WATER + 0.5) && Math.abs(h2 - h) < tolerance;
  });
}
const ringHas = (elevation, x, z, reach, test) =>
  RING8.some(([dx, dz]) => test(elevation(x + dx * reach, z + dz * reach)));
const ringAll = (elevation, x, z, reach, test) =>
  RING8.every(([dx, dz]) => test(elevation(x + dx * reach, z + dz * reach)));

// The heights each kind of ground lies between (above the sea)
const BANDS = {
  shore: [0.8, 9],
  water: [-Infinity, -3],
  meadow: [4, 110],
  hills: [110, 420],
  peaks: [320, Infinity],
};
export function inBand(where, h) {
  const band = BANDS[where];
  return !!band && h - WATER > band[0] && h - WATER < band[1];
}

// Whether (x, z), with the ground at height h there, fits `where`, by the
// ground round it. Optional `flat` ([reach, tolerance]) tightens the
// flatness check for wide finds like the crop circle.
export function fitsWhere(where, x, z, elevation = worldElevation, h, flat) {
  if (h === undefined) h = elevation(x, z);
  if (!inBand(where, h)) return false;
  switch (where) {
    case 'shore':
      return (
        level(elevation, x, z, h, flat?.[0] ?? 10, flat?.[1] ?? 3, false) &&
        ringHas(elevation, x, z, 60, (h2) => h2 < WATER)
      );
    case 'water':
      return (
        ringAll(elevation, x, z, 40, (h2) => h2 < WATER - 1) &&
        ringHas(elevation, x, z, 280, (h2) => h2 > WATER + 1)
      );
    case 'meadow':
      return level(elevation, x, z, h, flat?.[0] ?? 22, flat?.[1] ?? 3);
    case 'hills':
      return level(elevation, x, z, h, flat?.[0] ?? 14, flat?.[1] ?? 5);
    case 'peaks':
      return level(elevation, x, z, h, flat?.[0] ?? 12, flat?.[1] ?? 7);
    default:
      return false;
  }
}

// Off the airports, roads, towns and alien lands (cheap, before any
// ground is sampled)
function openCountry(x, z) {
  if (ChillFlightLogic.isOnAirport(x, z, 1200)) return false;
  // (highwayDistance tops out at 150)
  if (ChillFlightLogic.highwayDistance(x, z) < 140) return false;
  if (ChillFlightLogic.getRoadFactor(x, z) > 0) return false;
  if (ChillFlightLogic.alienAt(x, z, simplex) > 0.2) return false;
  return true;
}

/**
 * The finds a world hides: [{i, kind, x, z, h, note}] (kind: its id in
 * kinds, h: the ground's height there, note: which of its notes). rng is
 * the world's (seeded), elevation(x, z) the ground, open(x, z) whether a
 * spot is clear of airports and roads, anchors the airports ({x, z}).
 * Spots are drawn first (POOL of them, round the anchors), then each kind
 * takes the first that fits it, so the ground is sampled as little as can
 * be (it's slow: startup waits on this).
 */
export function placeFinds(
  kinds,
  {
    rng,
    elevation = worldElevation,
    open = openCountry,
    climate = elevation === worldElevation ? worldClimate : MILD_CLIMATE,
    anchors,
    pool = POOL,
    max = Infinity,
  }
) {
  const spots = [];
  for (let n = 0; n < pool; n++) {
    const a = anchors[Math.floor(rng() * anchors.length)];
    const angle = rng() * Math.PI * 2;
    const r = SPREAD.MIN + rng() * (SPREAD.MAX - SPREAD.MIN);
    const x = Math.round(a.x + Math.sin(angle) * r);
    const z = Math.round(a.z - Math.cos(angle) * r);
    if (open(x, z)) {
      spots.push({x, z, h: elevation(x, z), climate: null, used: false});
    }
  }
  const climateOf = (p) => (p.climate ??= climate(p.x, p.z));
  const fitsClimate = (kind, p) => {
    if (!kind.noSnow && !kind.noDesert) return true;
    const c = climateOf(p);
    if (kind.noSnow && c.snow > 0.1) return false;
    if (kind.noDesert && c.desert > 0.1) return false;
    return true;
  };
  const sites = [];
  for (const kind of kinds) {
    if (sites.length >= max) break;
    for (let n = 0; n < (kind.count ?? 1) && sites.length < max; n++) {
      const spot = spots.find(
        (p) =>
          !p.used &&
          inBand(kind.where, p.h) &&
          fitsClimate(kind, p) &&
          sites.every((s) => Math.hypot(s.x - p.x, s.z - p.z) >= SPACING) &&
          fitsWhere(kind.where, p.x, p.z, elevation, p.h, kind.flat)
      );
      if (!spot) break;
      spot.used = true;
      sites.push({
        i: sites.length,
        kind: kind.id,
        x: spot.x,
        z: spot.z,
        h: Math.max(spot.h, WATER),
        note: Math.floor(rng() * (kind.notes?.length || 1)),
      });
    }
  }
  return sites;
}

// This world's finds, worked out once (the seed can change in a worker, so
// it's remembered by seed)
let cached = null;
export function findSites(kinds = FIND_KINDS) {
  const seed = ChillFlightLogic.WORLD_SEED;
  if (cached?.seed === seed && cached.kinds === kinds) return cached.sites;
  const rng = ChillFlightLogic.mulberry32((seed * 7919 + 4243) >>> 0);
  const anchors = ChillFlightLogic.AIRPORTS.filter(
    (a) => ChillFlightLogic.alienAt(a.x, a.z, simplex) < 0.2
  );
  // Today's kinds: all of them shuffled, then the first DAILY that find a
  // spot, one each
  const order = [...kinds];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const sites = placeFinds(order, {rng, anchors, max: DAILY});
  cached = {seed, kinds, sites};
  return sites;
}

export function kindOf(id, kinds = FIND_KINDS) {
  return kinds.find((k) => k.id === id) || null;
}

export function rangeOf(kind) {
  return kind?.range || RANGE;
}

/**
 * Where props are kept off near (x, z): [{x, z, r}] for the finds within
 * reach (world units) of it. For terrain-gen.js, a chunk at a time.
 */
export function clearingsNear(sites, x, z, reach, kinds = FIND_KINDS) {
  const out = [];
  for (const s of sites) {
    const r = kindOf(s.kind, kinds)?.clear || 0;
    if (!r) continue;
    if (Math.abs(s.x - x) > reach + r || Math.abs(s.z - z) > reach + r) {
      continue;
    }
    out.push({x: s.x, z: s.z, r});
  }
  return out;
}

// Whether (x, z) is clear of all the clearings
export function outsideClearings(clearings, x, z) {
  for (const c of clearings) {
    const dx = x - c.x;
    const dz = z - c.z;
    if (dx * dx + dz * dz < c.r * c.r) return false;
  }
  return true;
}

// --- THE LOGBOOK ---
// {seed, found: [site indices found today], kinds: {kind id: how many
// ever}, rumour: null or {site, person, airport, x, z, r}, tipped: whether
// you've had the rumour tip, told: rumours seen through, segue: how the
// last rumour started (English), so the next starts another way}
export function newLog(seed) {
  return {
    seed,
    found: [],
    kinds: {},
    rumour: null,
    tipped: false,
    told: 0,
    segue: null,
  };
}

const isCounts = (o) =>
  o && typeof o === 'object' && Object.values(o).every(Number.isFinite);

// A saved logbook, for the world with `seed` and its sites: another day's
// keeps only the kinds ever found (and the tip)
export function validLog(saved, seed, sites) {
  if (!saved || typeof saved !== 'object' || !isCounts(saved.kinds)) {
    return newLog(seed);
  }
  const base = {
    ...newLog(seed),
    kinds: {...saved.kinds},
    tipped: !!saved.tipped,
    told: Number.isFinite(saved.told) ? saved.told : 0,
    segue: typeof saved.segue === 'string' ? saved.segue : null,
  };
  if (saved.seed !== seed) return base;
  const found = Array.isArray(saved.found)
    ? saved.found.filter((i) => Number.isInteger(i) && sites[i])
    : [];
  const r = saved.rumour;
  const rumour =
    r && sites[r.site] && ['x', 'z', 'r'].every((k) => Number.isFinite(r[k]))
      ? r
      : null;
  return {...base, found: [...new Set(found)], rumour};
}

export const isFound = (log, i) => log.found.includes(i);

/**
 * The find you're close enough to now, flying at (x, y, z), or null:
 * within its range in a straight line, not found yet today.
 */
export function spotted(log, sites, x, y, z, kinds = FIND_KINDS) {
  for (const s of sites) {
    if (isFound(log, s.i)) continue;
    const range = rangeOf(kindOf(s.kind, kinds));
    const dx = s.x - x;
    const dz = s.z - z;
    if (Math.abs(dx) > range || Math.abs(dz) > range) continue;
    if (Math.hypot(dx, dz, y - s.h) <= range) return s;
  }
  return null;
}

// Found site s: the logbook after it
export function discover(log, s) {
  if (isFound(log, s.i)) return log;
  return {
    ...log,
    found: [...log.found, s.i],
    kinds: {...log.kinds, [s.kind]: (log.kinds[s.kind] || 0) + 1},
  };
}

// The rumour's find, once found: waiting to be told about
export function rumourFound(log) {
  return !!log.rumour && isFound(log, log.rumour.site);
}

// The way (dx, dz) points (+x east, +z south), for {dir}: as a retrieval
// job says it (jobs-logic.js)
export const DIRECTIONS = [
  'north',
  'northeast',
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
];
export function directionOf(dx, dz) {
  const turn = Math.atan2(dx, -dz) / (Math.PI / 4);
  return DIRECTIONS[(Math.round(turn) + 8) % 8];
}

// The nearest find to `airport` ({x, z}) not found yet and within
// RUMOUR_RANGE: null if none
export function rumourSite(log, sites, airport) {
  let best = null;
  let bestD = RUMOUR_RANGE;
  for (const s of sites) {
    if (isFound(log, s.i)) continue;
    const d = Math.hypot(s.x - airport.x, s.z - airport.z);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

const pick = (list, rng) =>
  list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
// A list of lines, or one of a list of choices (as in people.js)
const lines = (field, rng) =>
  !field?.length ? [] : Array.isArray(field[0]) ? pick(field, rng) : field;

/**
 * How `person` starts a rumour ({text, words: {partner}}, English): their
 * partner's name some of the time, never `last` (the previous one) when
 * there's another to say. null when they have nothing to say.
 */
export function segueFor(
  person,
  last,
  rng = Math.random,
  segues = RUMOUR_SEGUES
) {
  const plain = person.segues || segues.plain || [];
  const partner = person.partner ? segues.partner || [] : [];
  const fresh = (list) => {
    const other = list.filter((l) => l !== last);
    return other.length ? other : list;
  };
  const usePartner =
    partner.length && (!plain.length || rng() < segues.PARTNER_SHARE);
  const list = fresh(usePartner ? partner : plain);
  if (!list.length) return null;
  const text = pick(list, rng);
  return {text, words: usePartner ? {partner: person.partner} : {}};
}

/**
 * What `person` (from people.js) at `airport` (its name, x and z) says
 * about finds when you land: the reaction when the rumour they passed on
 * has been found, else a new rumour if there's none on and a find near
 * them, else nothing. Returns the logbook after it and the English lines
 * ([{text, words}]) for the caller to translate: {dir} in words is
 * English too.
 */
export function talk(
  log,
  sites,
  person,
  airport,
  rng = Math.random,
  kinds = FIND_KINDS
) {
  const none = {log, lines: []};
  if (!person) return none;
  if (log.rumour) {
    if (log.rumour.airport !== airport.name || !rumourFound(log)) return none;
    const s = sites[log.rumour.site];
    const kind = kindOf(s?.kind, kinds);
    const said = person.reactions?.[s?.kind] || kind?.reactions;
    return {
      log: {...log, rumour: null, told: (log.told || 0) + 1},
      lines: lines(said, rng).map((text) => ({text, words: {}})),
    };
  }
  const s = rumourSite(log, sites, airport);
  if (!s) return none;
  const kind = kindOf(s.kind, kinds);
  // The circle's middle is off the find by up to half its radius
  const angle = rng() * Math.PI * 2;
  const off = rng() * RUMOUR_RADIUS * 0.5;
  const x = Math.round(s.x + Math.sin(angle) * off);
  const z = Math.round(s.z - Math.cos(angle) * off);
  const dir = directionOf(x - airport.x, z - airport.z);
  const said = person.rumours?.[s.kind] || kind?.rumours;
  const out = lines(said, rng).map((text) => ({text, words: {dir}}));
  const segue = out.length ? segueFor(person, log.segue, rng) : null;
  return {
    // Goes in front of the first line (the caller joins them)
    segue,
    // The first rumour ever: show RUMOUR_TIP (a toast, not a line)
    tip: !log.tipped,
    log: {
      ...log,
      tipped: true,
      segue: segue?.text ?? log.segue,
      rumour: {
        site: s.i,
        person: person.name,
        airport: airport.name,
        x,
        z,
        r: RUMOUR_RADIUS,
      },
    },
    lines: out,
  };
}

// Problems with finds.js (and people's own lines in people.js), for
// scripts/test-finds.js: [] when it's all good. models: the builders
// find-models.js has.
export function checkFinds(kinds, models, people = [], segues = RUMOUR_SEGUES) {
  const problems = [];
  const ids = new Set();
  const lineSets = (field) =>
    !field?.length ? [] : Array.isArray(field[0]) ? field : [field];
  const checkLines = (who, what, field, allowed) => {
    const sets = lineSets(field);
    if (!sets.length) problems.push(`${who}: no ${what} lines`);
    for (const set of sets) {
      if (!set.length || !set.every((l) => typeof l === 'string' && l)) {
        problems.push(`${who}: ${what} has an empty or non-text line`);
      }
      for (const l of set) {
        for (const [, key] of String(l).matchAll(/\{(\w+)\}/g)) {
          if (!allowed.includes(key)) {
            problems.push(`${who}: ${what} uses unknown {${key}}`);
          }
        }
      }
    }
  };
  for (const k of kinds) {
    const who = k.id || '(no id)';
    if (!k.id || ids.has(k.id)) problems.push(`${who}: missing or repeated id`);
    ids.add(k.id);
    if (!k.name) problems.push(`${who}: no name`);
    if (!k.emoji) problems.push(`${who}: no emoji`);
    if (!WHERE.includes(k.where)) problems.push(`${who}: unknown where`);
    if (k.count !== undefined && !(k.count >= 1)) {
      problems.push(`${who}: count should be 1 or more`);
    }
    if (k.range !== undefined && !(k.range > 0)) {
      problems.push(`${who}: range should be above 0`);
    }
    if (!(k.clear >= 0)) problems.push(`${who}: clear should be 0 or more`);
    if (!models.includes(k.model)) {
      problems.push(`${who}: unknown model ${k.model}`);
    }
    if (!k.notes?.length || !k.notes.every((n) => typeof n === 'string')) {
      problems.push(`${who}: no notes`);
    }
    checkLines(who, 'rumours', k.rumours, ['dir']);
    checkLines(who, 'reactions', k.reactions, []);
  }
  for (const p of people) {
    for (const [field, allowed] of [
      ['rumours', ['dir']],
      ['reactions', []],
    ]) {
      for (const [id, said] of Object.entries(p[field] || {})) {
        if (!ids.has(id)) problems.push(`${p.name}'s ${field}: unknown ${id}`);
        checkLines(`${p.name}'s ${field} for ${id}`, field, said, allowed);
      }
    }
    if (p.segues) checkLines(`${p.name}'s segues`, 'segues', p.segues, []);
    if (p.partner) {
      const other = people.find((q) => q.name === p.partner);
      if (!other) problems.push(`${p.name}: unknown partner ${p.partner}`);
      else if (other.partner !== p.name) {
        problems.push(`${p.name}: ${p.partner}'s partner isn't ${p.name}`);
      }
    }
  }
  checkLines('segues', 'plain', segues.plain, []);
  checkLines('segues', 'partner', segues.partner, ['partner']);
  return problems;
}
