// --- WAVES: THE RULES ---
// Defend a landmark together (multiplayer.js runs it, fight.js does the
// shooting): raiders come in waves to shoot it up, aces among them go for
// the defenders, and it's won once the last wave is down with the landmark
// still standing. Whoever started the game flies the raiders and keeps the
// landmark's health; everyone else hears how it's going in their updates.
// No DOM or Three.js, so scripts/test-waves.js runs it in Node.

export const WAVES = Object.freeze({
  COUNT: 8,
  // The landmark's health, and how much is mended after each wave
  BASE_HP: 1000,
  REPAIR: 200,
  // The share of a raider's shot that it feels
  BASE_TAKES: 0.45,
  // Everyone's shots count as hitting it within this of its middle, which
  // is this far above the ground
  BASE_RADIUS: 60,
  BASE_LIFT: 40,
  // Before Go: a while to get there (it may be across the map), then 3, 2, 1
  SETTLE_MS: 3000,
  COUNT_MS: 3000,
  // Seconds before the first wave, and between waves
  FIRST_S: 2,
  BREAK_S: 6,
  // Raiders in the air at once, at most, and the seconds between two arriving
  MAX_UP: 6,
  SPAWN_EVERY_S: 1.6,
  // They arrive this many seconds' flight out, spread this wide
  SPAWN_S: 9,
  SPREAD: 0.5,
  // Their share of the defenders' top speed, and how much harder shots hit
  // a raider (an ace takes as much as anyone)
  RAIDER_SPEED: 0.72,
  ACE_SPEED: 0.88,
  RAIDER_FRAIL: 1.6,
  // Every so many raiders is an ace, from this wave on
  ACE_EVERY: 4,
  ACE_FROM: 2,
  // The defenders start this many seconds' flight back from the landmark
  LINE_UP_S: 3.5,
});

/** How many raiders come in wave w (1 on) against this many defenders. */
export function raidersIn(w, defenders) {
  return Math.round((2 + w * 0.8) * (0.7 + 0.15 * defenders));
}

/** How many of them are in the air at once. */
export function raidersUp(w, defenders) {
  return Math.min(WAVES.MAX_UP, 2 + Math.floor((w + defenders - 1) / 3));
}

/** Whether the k-th raider (0 on) of wave w is an ace, after the defenders. */
export function isAce(k, w) {
  return w >= WAVES.ACE_FROM && k % WAVES.ACE_EVERY === WAVES.ACE_EVERY - 1;
}

/** A new game's state: before the first wave. */
export function newWaves() {
  return {
    wave: 0,
    hp: WAVES.BASE_HP,
    // Raiders of this wave still to arrive, how many have, and the seconds
    // to the next one
    toCome: 0,
    come: 0,
    nextIn: 0,
    // Seconds to the next wave (0: one's on)
    breakS: WAVES.FIRST_S,
  };
}

/**
 * Moves the game on by dt seconds, with `up` raiders in the air. Returns
 * what happens: 'wave' (a new one starts), 'raider' (one arrives), 'clear'
 * (the wave's down), 'won', 'lost' or null.
 */
export function stepWaves(ws, dt, up, defenders) {
  if (ws.hp <= 0) return 'lost';
  if (ws.breakS > 0) {
    ws.breakS = Math.max(0, ws.breakS - dt);
    if (ws.breakS > 0) return null;
    ws.wave++;
    ws.toCome = raidersIn(ws.wave, defenders);
    ws.come = 0;
    ws.nextIn = 0;
    return 'wave';
  }
  ws.nextIn = Math.max(0, ws.nextIn - dt);
  if (ws.toCome > 0) {
    if (ws.nextIn > 0 || up >= raidersUp(ws.wave, defenders)) return null;
    ws.toCome--;
    ws.come++;
    ws.nextIn = WAVES.SPAWN_EVERY_S;
    return 'raider';
  }
  if (up > 0) return null;
  if (ws.wave >= WAVES.COUNT) return 'won';
  ws.hp = Math.min(WAVES.BASE_HP, ws.hp + WAVES.REPAIR);
  ws.breakS = WAVES.BREAK_S;
  return 'clear';
}

/** The landmark takes a hit. */
export function hitBase(ws, amount) {
  if (amount > 0) ws.hp = Math.max(0, ws.hp - amount * WAVES.BASE_TAKES);
}

/** The landmark's health, in whole percent (1 until it's really gone). */
export function basePercent(hp) {
  return hp <= 0
    ? 0
    : Math.max(1, Math.min(100, Math.round((hp / WAVES.BASE_HP) * 100)));
}

/**
 * Where a raider arrives: `angle` is the way its wave comes from, k its
 * number in the wave. {x, z, heading}, heading for the landmark.
 */
export function raiderSpot(base, angle, k, topKts) {
  const a = angle + (((k * 0.618) % 1) - 0.5) * 2 * WAVES.SPREAD;
  const d = topKts * WAVES.SPAWN_S;
  return {
    x: base.x + Math.sin(a) * d,
    z: base.z + Math.cos(a) * d,
    heading: a,
  };
}

/**
 * Where defender k of `count` starts: side by side, back from the landmark
 * on the side `angle`, facing it.
 */
export function defenderSpot(base, angle, k, count, topKts) {
  const d = topKts * WAVES.LINE_UP_S;
  const side = (k - (count - 1) / 2) * 90;
  return {
    x: base.x + Math.sin(angle) * d + Math.cos(angle) * side,
    z: base.z + Math.cos(angle) * d - Math.sin(angle) * side,
    heading: angle,
  };
}

/** The place to defend ({name, x, z}) nearest to (x, z), or null. */
export function nearestSite(sites, x, z) {
  let best = null;
  let bestD = Infinity;
  for (const s of sites) {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d < bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

// --- SENT ---

/** How it's going, for an update: [wave, hp, raiders to come and up, break]. */
export function packWaves(ws, up) {
  return [
    ws.wave,
    Math.ceil(ws.hp),
    ws.toCome + up,
    Math.round(ws.breakS * 10) / 10,
  ];
}

export function readWaves(a) {
  if (!Array.isArray(a) || a.length < 4) return null;
  if (!a.every((v) => Number.isFinite(v) && v >= 0)) return null;
  const [wave, hp, left, breakS] = a;
  return {wave, hp: Math.min(hp, WAVES.BASE_HP), left, breakS};
}

const r1 = (v) => Math.round(v * 10) / 10;
const r3 = (v) => Math.round(v * 1000) / 1000;

/**
 * A raider in few enough bytes for six in an update (the relay takes 1 KB):
 * [k, x, y, z, heading, pitch, bank, speed (units/s), flags, ace].
 */
export function packRaider(k, bot, flags, ace) {
  return [
    k,
    r1(bot.x),
    r1(bot.y),
    r1(bot.z),
    r3(bot.heading),
    r3(bot.pitch),
    r3(bot.bank),
    Math.round(bot.speed),
    flags,
    ace ? 1 : 0,
  ];
}

export function readRaider(a) {
  if (!Array.isArray(a) || a.length !== 10 || !a.every(Number.isFinite)) {
    return null;
  }
  const [k, x, y, z, heading, pitch, bank, speed, flags, ace] = a;
  if (!Number.isInteger(k) || k < 0) return null;
  return {k, x, y, z, heading, pitch, bank, speed, flags, ace: ace === 1};
}
