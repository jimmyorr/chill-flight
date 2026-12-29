#!/usr/bin/env node
/**
 * scripts/test-follow.js
 *
 * Checks follow the leader (follow-leader-logic.js, issue #188): turns go
 * round every seat once in a fixed order; rings go down at the spacing,
 * a teleport starts the trail afresh, and low or turning rings carry
 * style; a ring scores 3, 2 or 1 by how near its middle you fly, only
 * when flown through the right way; a tag message keeps the follow mode
 * and who's led; and, flown by bot-logic.js on real terrain, a bot leader
 * weaves low along its line and bot followers thread its rings.
 */
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {
  FOLLOW,
  Ribbon,
  botRing,
  botWobble,
  followPace,
  leadLine,
  nextLeader,
  ownRingSize,
  reachedPoint,
  readLed,
  ringGate,
  ringPoints,
  ringSpacing,
  withLed,
} from '../follow-leader-logic.js';
import {readTag} from '../multiplayer-logic.js';
import {newBot, stepBot} from '../bot-logic.js';

let failed = false;
function check(name, ok, detail = '') {
  if (ok) {
    console.log(`  Passed: ${name}`);
  } else {
    failed = true;
    console.log(`FAIL: ${name} ${detail}`);
  }
}

const SEED = 20260101;
ChillFlightLogic.WORLD_SEED = SEED;
simplex.seed(SEED);
const WATER = 40;
const CONSTANTS = {WATER_LEVEL: WATER, MOUNTAIN_LEVEL: 180};
const elevationAt = (x, z) =>
  ChillFlightLogic.getElevation(x, z, simplex, CONSTANTS);

console.log('Follow the leader');

// --- THE LEADER'S OWN RINGS ---
{
  // Flying straight on: a ring laid at the vehicle, the camera camDist
  // behind it (a desktop, a phone, a phone zoomed out behind a jet)
  for (const [camDist, radius] of [
    [45, 32],
    [130, 32],
    [170, 70],
    [30, 16],
  ]) {
    let most = 0;
    for (let ahead = camDist; ahead > -camDist; ahead -= 5) {
      most = Math.max(most, ownRingSize(Math.abs(ahead), camDist, radius));
    }
    check(
      `no own ring sweeps past a camera ${camDist} back`,
      most === 0,
      `size ${most}`
    );
    check(
      `the trail still shows from far off (camera ${camDist} back)`,
      ownRingSize(500, camDist, radius) === 1
    );
  }
  check("bird's eye still shows the trail", ownRingSize(620, 600, 32) === 1);
}

// --- TURNS ---
{
  const seats = ['c', 'a', 'b~1', 'b'];
  check('first leader is the lowest id', nextLeader(seats) === 'a');
  let led = withLed([], 'a');
  const order = ['a'];
  for (;;) {
    const next = nextLeader(seats, led);
    if (!next) break;
    order.push(next);
    led = withLed(led, next);
  }
  check(
    'every seat leads once, in order',
    order.join() === 'a,b,b~1,c',
    order.join()
  );
  check('withLed adds once', withLed(['a'], 'a').length === 1);
  check(
    'readLed keeps strings only',
    readLed(['a', 3, null, 'a', 'b']).join() === 'a,b'
  );
  const msg = readTag({mode: 'follow', it: 'a', n: 2, led: ['a'], left: 9000});
  check(
    'a follow tag message keeps its mode and led',
    msg.mode === 'follow' && msg.led.join() === 'a' && msg.left === 9000
  );
  check(
    'other games have no led',
    readTag({mode: 'tag', it: 'a', n: 2, led: ['a']}).led.length === 0
  );
}

// --- RINGS ---
{
  const ribbon = new Ribbon();
  const spacing = ringSpacing(280);
  check('biplane rings about 80 m apart', spacing > 70 && spacing < 90);
  // Straight and level, high up: rings at the spacing, no style
  let laid = 0;
  for (let x = 0; x <= 2000; x += 10) {
    if (ribbon.lay(x, {x, y: 500, z: 0}, 400, spacing)) laid++;
  }
  check(
    'a ring every spacing',
    Math.abs(laid - Math.floor(2000 / spacing)) <= 1,
    `${laid}`
  );
  check(
    'high and straight has no style',
    ribbon.rings.every((r) => r.style === 0)
  );
  // A teleport starts afresh rather than laying a ring across the gap
  const before = ribbon.rings.length;
  ribbon.lay(3000, {x: 9000, y: 500, z: 0}, 400, spacing);
  check('a teleport lays no ring', ribbon.rings.length === before);
  // Low and turning: style
  const low = new Ribbon();
  let a = 0;
  let px = 0;
  let pz = 0;
  for (let i = 0; i < 400; i++) {
    a += 0.03;
    px += Math.sin(a) * 10;
    pz -= Math.cos(a) * 10;
    low.lay(i * 30, {x: px, y: 60, z: pz}, 20, spacing);
  }
  check(
    'low hard turns carry both styles',
    low.rings.slice(1).every((r) => r.style === 2),
    low.rings.map((r) => r.style).join('')
  );
  // Rings go after LINGER_MS
  low.prune(400 * 30 + FOLLOW.LINGER_MS - 2000);
  check(
    'old rings are dropped',
    low.rings.length > 0 &&
      low.rings.every((r) => 400 * 30 - r.at <= FOLLOW.LINGER_MS)
  );
  check('at most MAX_RINGS', ribbon.rings.length <= FOLLOW.MAX_RINGS);
  // Vertical climb / float overshoot (>1) must clamp Math.asin instead of NaN
  const loop = new Ribbon();
  loop.lay(0, {x: 0, y: 500, z: 0}, 400, spacing);
  loop.lay(100, {x: 0, y: 500 + spacing, z: 0}, 400, spacing);
  loop.lastDir = {x: 0, y: 1.0000000000000002, z: 0};
  const diveRing = loop.lay(
    200,
    {x: spacing, y: 500 + spacing, z: 0},
    400,
    spacing
  );
  check(
    'vertical pitch change with float overshoot still awards style',
    diveRing && diveRing.style === 1
  );
}

// --- SCORING ---
{
  const ring = {x: 0, y: 100, z: 0, dx: 0, dy: 0, dz: -1, hits: new Set()};
  const through = (ox, oy) =>
    ringPoints(ring, {x: ox, y: 100 + oy, z: 20}, {x: ox, y: 100 + oy, z: -20});
  check('dead centre scores 3', through(0, 0) === 3);
  check('a bit off scores 2', through(45, 0) === 2);
  check('the edge scores 1', through(0, -80) === 1);
  check('a miss scores 0', through(150, 0) === 0);
  check(
    'flying through backwards scores nothing',
    ringPoints(ring, {x: 0, y: 100, z: -20}, {x: 0, y: 100, z: 20}) === 0
  );
  check(
    'faster planes have bigger rings',
    ringPoints(ring, {x: 150, y: 100, z: 20}, {x: 150, y: 100, z: -20}, 2) === 1
  );
  // Buggies are judged across the ground
  const road = {x: 0, y: 50, z: 0, dx: 1, dy: 0, dz: 0, hits: new Set()};
  check(
    'a buggy right on the line scores 3',
    ringPoints(road, {x: -10, y: 50, z: 5}, {x: 10, y: 52, z: 5}, 1, true) === 3
  );
  check(
    'a buggy off to the side misses',
    ringPoints(road, {x: -10, y: 50, z: 60}, {x: 10, y: 50, z: 60}, 1, true) ===
      0
  );
}

// --- BOTS ---
{
  const DT = 1 / 30;
  const from = {x: 2000, z: 10000, heading: 0.4};
  const line = leadLine(from, 280, 11, elevationAt, WATER);
  check('lead line has its legs', line.length === FOLLOW.LEGS);
  check(
    'lead line hangs low over the ground',
    line.every(
      (p) =>
        p.y - Math.max(elevationAt(p.x, p.z), WATER) >= FOLLOW.LOW_CLEAR - 1 &&
        p.y - Math.max(elevationAt(p.x, p.z), WATER) < 600
    )
  );
  const start = {x: from.x, y: line[0].y, z: from.z, heading: from.heading};
  const leader = newBot(0, {...start, speed: 200}, 'biplane');
  Object.assign(leader, {x: start.x, y: start.y + 40, z: start.z, speed: 200});
  const followers = [1, 2].map((slot) => {
    const b = newBot(slot, {...start, speed: 200}, 'biplane');
    // Lined up behind, as a turn's gather puts them
    Object.assign(b, {
      x: start.x - Math.sin(start.heading) * -300 + (slot - 1.5) * 120,
      z: start.z - Math.cos(start.heading) * -300,
      y: start.y + 40,
      heading: start.heading,
      speed: 200,
    });
    return b;
  });
  const ribbon = new Ribbon();
  const points = {f1: 0, f2: 0};
  let style = 0;
  let at = 0;
  let crashed = false;
  const ctxFor = (bot, gate, top, speed) => ({
    elevationAt,
    waterLevel: WATER,
    leader: {x: leader.x, y: leader.y, z: leader.z, heading: 0, speed: 0},
    topSpeed: top,
    race: {hold: false, holdSpeed: 80, gate, road: null, speed},
    tag: null,
    others: [],
  });
  const prev = new Map();
  for (let i = 0; i < 32 / DT; i++) {
    const now = i * DT * 1000;
    while (at < line.length && reachedPoint(leader, line[at])) at++;
    stepBot(leader, DT, ctxFor(leader, line[at] ?? null, 280, FOLLOW.BOT_LEAD));
    const ground = Math.max(elevationAt(leader.x, leader.z), WATER);
    if (leader.y < ground) crashed = true;
    ribbon.lay(now, leader, leader.y - ground, ringSpacing(280));
    ribbon.prune(now);
    followers.forEach((b, k) => {
      const id = `f${k + 1}`;
      const ring = botRing(ribbon.rings, b, id, b.speed * FOLLOW.LOOK_S);
      const gate = ring
        ? ringGate(ring, botWobble(i * DT, k + 1))
        : {x: leader.x, y: leader.y, z: leader.z, heading: leader.heading};
      const gap = Math.hypot(b.x - leader.x, b.y - leader.y, b.z - leader.z);
      if (process.env.FOLLOW_DEBUG && i % 60 === 0) {
        console.log(
          id,
          Math.round(Math.hypot(b.x - leader.x, b.z - leader.z)),
          Math.round(b.y - leader.y),
          ring ? 'ring' : 'lead',
          Math.round(b.speed),
          Math.round(leader.speed)
        );
      }
      const top = 280 * FOLLOW.SPEED;
      stepBot(b, DT, ctxFor(b, gate, top, followPace(gap, leader.speed, top)));
      const p = prev.get(id);
      prev.set(id, {x: b.x, y: b.y, z: b.z});
      if (!p) return;
      for (const r of ribbon.rings) {
        if (r.hits.has(id)) continue;
        const pts = ringPoints(r, p, b);
        if (!pts) continue;
        if (r.hits.size === 0) style += r.style * FOLLOW.STYLE_POINTS;
        r.hits.add(id);
        points[id] += pts;
      }
    });
  }
  if (process.env.FOLLOW_DEBUG) {
    console.log(`    rings laid ${ribbon.seq}`);
  }
  console.log(
    `    bot leader reached ${at} points; followers ${points.f1}, ${points.f2}; leader style ${style}`
  );
  check('bot leader stays off the ground', !crashed);
  check('bot leader gets along its line', at >= 4, `${at}`);
  check(
    'bot followers thread its rings',
    points.f1 > 60 && points.f2 > 60,
    JSON.stringify(points)
  );
  check('a bot leader earns some style', style > 0, `${style}`);
}

if (failed) {
  console.log('\nFollow the leader tests FAILED');
  process.exit(1);
}
console.log('\nFollow the leader tests passed');
