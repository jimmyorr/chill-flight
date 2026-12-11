#!/usr/bin/env node
/**
 * scripts/test-bots.js
 *
 * Checks the bots' flying (bot-logic.js): out of games they settle on their
 * leader's wing, keep clear of hills, rejoin after a warp and circle over a
 * parked leader; in tag a bot that's it catches a player flying straight
 * and gives up a hopeless chase for someone else, and a bot running can be
 * caught. In a buggy round they drive: beside their leader past a cliff
 * without sticking or climbing it, calling for rescue from a pit they
 * can't leave, and catching a player who drives straight.
 */
import {
  TAG_FAR,
  TAG_NEAR,
  TAG_RADIUS,
  TAG_ROUND_MS,
  TAG_SPEED_BOOST,
  pursuitCopBoost,
  tagPointsRate,
} from '../multiplayer-logic.js';
import {forwardOf, headingToward} from '../traffic-logic.js';
import {
  CHASE_GIVE_UP,
  DRIVE,
  driveSpot,
  MIN_CLEARANCE,
  ORBIT_RADIUS,
  REJOIN_DISTANCE,
  newBot,
  driveYawLimit,
  pursuitDriveChase,
  pursuitFlyChase,
  pursuitSpot,
  rejoin,
  stepBot,
  wingSpot,
  wrapAngle,
} from '../bot-logic.js';
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {COMPANY, IN_THE_WAY, flyAll} from './bot-company.js';
import {simplex} from '../noise.js';
import {
  DASH_SECONDS,
  RACE_SECONDS,
  botRaceSpeed,
  dashCourse,
  grabsCrate,
  gridSpot,
  roadDashCourse,
  passesGate,
  planeCourse,
  roadCourse,
} from '../race-logic.js';

console.log('Testing bots...');

let failed = false;
function check(name, ok, detail = '') {
  if (ok) {
    console.log(`  Passed: ${name}`);
  } else {
    failed = true;
    console.log(`FAIL: ${name} ${detail}`);
  }
}

const DT = 1 / 60;
const WATER = 40;
const flat = () => 100;
// Rolling hills up to ~700 high
const hills = (x, z) =>
  100 +
  300 * (1 + Math.sin(x / 1300) * Math.cos(z / 1700)) +
  100 * Math.sin(x / 450 + z / 600);

// A player flying along: turnRate rad/s, speed units/s
function player(x, y, z, heading, speed, turnRate = 0) {
  return {x, y, z, heading, speed, turnRate, vx: 0, vy: 0, vz: 0};
}
function stepPlayer(p, dt, elevationAt = flat) {
  p.heading = wrapAngle(p.heading + p.turnRate * dt);
  const f = forwardOf(p.heading);
  p.vx = f.x * p.speed;
  p.vz = f.z * p.speed;
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  const floor = elevationAt(p.x, p.z) + 150;
  if (p.y < floor) p.y = floor;
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// --- Wingman ---
{
  const lead = player(0, 600, 0, 0.3, 150);
  const bots = [0, 1, 2].map((slot) => newBot(slot, lead, 'biplane'));
  // Start them off their spots
  bots[0].x -= 600;
  bots[1].z += 900;
  bots[2].heading += 1.5;
  let worst = 0;
  for (let i = 0; i < 60 * 60; i++) {
    stepPlayer(lead, DT);
    const ctx = {
      elevationAt: flat,
      waterLevel: WATER,
      leader: lead,
      topSpeed: 280,
      tag: null,
    };
    for (const b of bots) stepBot(b, DT, ctx);
    if (i > 30 * 60) {
      for (const b of bots)
        worst = Math.max(worst, dist(b, wingSpot(lead, b.slot)));
    }
  }
  check(
    'wingmen settle on their spots flying straight',
    worst < 40,
    `worst ${worst.toFixed(1)}`
  );

  lead.turnRate = 0.25;
  worst = 0;
  for (let i = 0; i < 40 * 60; i++) {
    stepPlayer(lead, DT);
    const ctx = {
      elevationAt: flat,
      waterLevel: WATER,
      leader: lead,
      topSpeed: 280,
      tag: null,
    };
    for (const b of bots) stepBot(b, DT, ctx);
    if (i > 10 * 60) {
      for (const b of bots)
        worst = Math.max(worst, dist(b, wingSpot(lead, b.slot)));
    }
  }
  check(
    'wingmen keep up through a steady turn',
    worst < 200,
    `worst ${worst.toFixed(1)}`
  );
  const apart = Math.min(
    dist(bots[0], bots[1]),
    dist(bots[0], bots[2]),
    dist(bots[1], bots[2])
  );
  check('wingmen keep apart', apart > 60, `closest ${apart.toFixed(1)}`);
}

// --- Hills ---
{
  const lead = player(0, 900, 0, 0, 200, 0.1);
  const bots = [0, 1, 2].map((slot) => newBot(slot, lead, 'jet'));
  let low = Infinity;
  let jump = 0;
  for (let i = 0; i < 120 * 60; i++) {
    // The leader skims the hills
    stepPlayer(lead, DT, hills);
    lead.y = hills(lead.x, lead.z) + 60;
    const ctx = {
      elevationAt: hills,
      waterLevel: WATER,
      leader: lead,
      topSpeed: 450,
      tag: null,
    };
    for (const b of bots) {
      const y = b.y;
      stepBot(b, DT, ctx);
      low = Math.min(low, b.y - hills(b.x, b.z));
      jump = Math.max(jump, Math.abs(b.y - y));
    }
  }
  check(
    'bots stay clear of hills with a low-flying leader',
    low >= MIN_CLEARANCE - 1e-6,
    `lowest ${low.toFixed(1)}`
  );
  check(
    'bots climb over hills smoothly',
    jump < 2,
    `largest step ${jump.toFixed(2)}`
  );
}

// --- Warp and parking ---
{
  const lead = player(0, 600, 0, 0, 150);
  const bot = newBot(0, lead, 'seaplane');
  lead.x += REJOIN_DISTANCE * 2;
  rejoin(bot, lead);
  check(
    'a bot rejoins its leader after a warp',
    dist(bot, wingSpot(lead, 0)) < 1
  );

  lead.speed = 0;
  lead.y = 100;
  let out = 0;
  for (let i = 0; i < 90 * 60; i++) {
    stepBot(bot, DT, {
      elevationAt: flat,
      waterLevel: WATER,
      leader: lead,
      topSpeed: 380,
      tag: null,
    });
    if (i > 45 * 60) {
      const r = Math.hypot(bot.x - lead.x, bot.z - lead.z);
      out = Math.max(out, Math.abs(r - ORBIT_RADIUS));
    }
  }
  check(
    'bots circle over a parked leader',
    out < 150,
    `off the circle by ${out.toFixed(0)}`
  );
}

// --- Tag: a bot that's it ---
function chase(targets, seconds, moveTargets) {
  const lead = player(0, 600, 0, 0, 150);
  const bot = newBot(0, lead, 'biplane');
  bot.x = 0;
  bot.z = 1500;
  bot.y = 600;
  bot.heading = 0;
  const caught = [];
  for (let i = 0; i < seconds * 60 && !caught.length; i++) {
    for (const t of targets) moveTargets(t, DT);
    stepBot(bot, DT, {
      elevationAt: flat,
      waterLevel: WATER,
      leader: lead,
      topSpeed: 280 * TAG_SPEED_BOOST,
      tag: {it: true, targets},
    });
    for (const t of targets)
      if (dist(bot, t) < TAG_RADIUS) caught.push({id: t.id, at: i / 60});
  }
  return {bot, caught};
}
{
  const runner = {id: 'a', ...player(800, 600, -400, Math.PI / 2, 280)};
  const {caught} = chase([runner], 120, (t, dt) => stepPlayer(t, dt));
  check(
    'a bot that is it catches a player flying straight at full speed',
    caught.length === 1,
    'not caught in 2 min'
  );
  if (caught.length) console.log(`    (in ${caught[0].at.toFixed(0)} s)`);
}
{
  // One player outrunning it (a faster plane) can't be caught; the bot
  // gives up for another
  const circler = {id: 'a', ...player(0, 600, 0, 0, 380)};
  const cruiser = {id: 'b', ...player(3000, 600, 3000, 1, 150, 0.05)};
  const {caught, bot} = chase([circler, cruiser], 240, (t, dt) =>
    stepPlayer(t, dt)
  );
  check(
    'a bot gives up a hopeless chase for someone else',
    caught.length === 1 && caught[0].id === 'b' && caught[0].at > CHASE_GIVE_UP,
    JSON.stringify(caught) + ` chasing ${bot.chaseId}`
  );
}

{
  // People before bots, and no tag-backs
  const lead = player(0, 600, 0, 0, 150);
  const pick = (targets) => {
    const bot = newBot(0, lead, 'biplane');
    stepBot(bot, DT, {
      elevationAt: flat,
      waterLevel: WATER,
      leader: lead,
      topSpeed: 300,
      tag: {it: true, targets},
    });
    return bot.chaseId;
  };
  const near = {id: 'bot', ...player(0, 600, -300, 0, 0), bot: true};
  const person = {id: 'you', ...player(0, 600, -700, 0, 0)};
  check(
    'a bot that is it goes after people before bots',
    pick([near, person]) === 'you'
  );
  check(
    'a bot that is it does not tag straight back',
    pick([
      {...person, tagger: true},
      {...near, id: 'b2', x: 900},
    ]) === 'b2'
  );
  check(
    'a tag-back is fine with no one else',
    pick([{...person, tagger: true}]) === 'you'
  );
}

// --- Tag: a bot running ---
{
  const lead = player(0, 600, 0, 0, 150);
  const bot = newBot(0, lead, 'biplane');
  // A player who's it, chasing straight at the bot
  const it = player(0, 600, 2000, 0, 280 * TAG_SPEED_BOOST);
  let at = null;
  for (let i = 0; i < 180 * 60 && at === null; i++) {
    it.heading = headingToward(it.x, it.z, bot.x, bot.z);
    stepPlayer(it, DT);
    it.y += Math.sign(bot.y - it.y) * Math.min(Math.abs(bot.y - it.y), 60 * DT);
    stepBot(bot, DT, {
      elevationAt: hills,
      waterLevel: WATER,
      leader: lead,
      topSpeed: 280,
      tag: {it: false, chaser: it, centre: {x: 0, y: 600, z: 0}},
    });
    if (dist(bot, it) < TAG_RADIUS) at = i / 60;
  }
  check('a bot running can be caught', at !== null, 'not caught in 3 min');
  if (at !== null) console.log(`    (in ${at.toFixed(0)} s)`);
  check(
    "a bot running isn't caught at once",
    at === null || at > 8,
    `caught in ${at?.toFixed(1)} s`
  );

  // Whoever's it cruising about: the bot hangs about near them to score,
  // in and out, without getting caught
  for (const [name, turn] of [
    ['straight', 0],
    ['circling', 0.12],
  ]) {
    const hoverer = newBot(1, lead, 'biplane');
    const cruiser = player(0, 600, 1200, 0, 220, turn);
    let near = 0;
    let inRange = 0;
    let points = 0;
    let closest = Infinity;
    const steps = (TAG_ROUND_MS / 1000) * 60;
    for (let i = 0; i < steps; i++) {
      stepPlayer(cruiser, DT, hills);
      stepBot(hoverer, DT, {
        elevationAt: hills,
        waterLevel: WATER,
        leader: lead,
        topSpeed: 280,
        tag: {it: false, chaser: cruiser, centre: null},
      });
      const d = dist(hoverer, cruiser);
      closest = Math.min(closest, d);
      if (d <= TAG_NEAR) near++;
      if (d <= TAG_FAR) inRange++;
      points += tagPointsRate(d) * DT;
    }
    const detail = `near ${((100 * near) / steps).toFixed(0)}%, in range ${((100 * inRange) / steps).toFixed(0)}%, ${points.toFixed(0)} points, closest ${closest.toFixed(0)}`;
    check(
      `a bot running hangs about near whoever's it (${name})`,
      inRange / steps > 0.75 &&
        near / steps > 0.2 &&
        near / steps < 0.85 &&
        closest > TAG_RADIUS,
      detail
    );
    console.log(`    (${detail})`);
  }

  // Left alone far from the others, it comes back
  const far = newBot(1, lead, 'biplane');
  far.x = 8000;
  for (let i = 0; i < 90 * 60; i++) {
    stepBot(far, DT, {
      elevationAt: flat,
      waterLevel: WATER,
      leader: lead,
      topSpeed: 280,
      tag: {it: false, chaser: null, centre: {x: 0, y: 600, z: 0}},
    });
  }
  const back = Math.hypot(far.x, far.z);
  check(
    'a bot running drifts back toward the others',
    back < 2500,
    `${back.toFixed(0)} away`
  );
}

// --- Driving (a buggy round) ---
// A mesa with cliffs (radius 800 round (0, -3000)), on gentle ground
const mesa = (x, z) => {
  const r = Math.hypot(x, z + 3000);
  const cliff = Math.min(1, Math.max(0, (840 - r) / 40));
  return 100 + 20 * Math.sin(x / 700) + 300 * cliff;
};
const driving = (surface, leader, tag = null, topSpeed = 240) => ({
  elevationAt: surface,
  waterLevel: WATER,
  driving: true,
  surfaceAt: (x, z) => Math.max(surface(x, z), WATER),
  leader,
  topSpeed,
  tag,
});
{
  const lead = player(900, 100, 0, 0, 150);
  const bots = [0, 1, 2].map((slot) => newBot(slot, lead, 'buggy'));
  for (const b of bots) Object.assign(b, driveSpot(lead, b.slot));
  let stuck = 0;
  let climbed = 0;
  let rescue = false;
  for (let i = 0; i < 50 * 60; i++) {
    stepPlayer(lead, DT, () => -Infinity);
    lead.y = mesa(lead.x, lead.z);
    for (const b of bots) {
      stepBot(b, DT, driving(mesa, lead));
      stuck = Math.max(stuck, b.stuckFor);
      climbed = Math.max(climbed, b.y - (100 + 20 * Math.sin(b.x / 700)));
      rescue ||= b.needsRescue;
    }
  }
  const behind = Math.max(...bots.map((b) => dist(b, driveSpot(lead, b.slot))));
  check(
    'buggy bots drive past a cliff without sticking',
    stuck < DRIVE.STUCK_AFTER && !rescue,
    `stuck ${stuck.toFixed(1)} s`
  );
  check(
    'buggy bots steer round a cliff, not up it',
    climbed < 60,
    `climbed ${climbed.toFixed(0)}`
  );
  check(
    'buggy bots keep up beside their leader',
    behind < 120,
    `${behind.toFixed(0)} off`
  );

  // Parked: they pull up beside
  lead.speed = 0;
  for (let i = 0; i < 20 * 60; i++)
    for (const b of bots) stepBot(b, DT, driving(mesa, lead));
  const parked = Math.max(...bots.map((b) => b.speed));
  const near = Math.max(...bots.map((b) => dist(b, driveSpot(lead, b.slot))));
  check(
    'buggy bots park beside a stopped leader',
    parked < 1 && near < DRIVE.PARK_RADIUS + 10,
    `speed ${parked.toFixed(1)}, ${near.toFixed(0)} off`
  );
}
{
  // Walled in a pit: it asks to be rescued
  const pit = (x, z) => (Math.hypot(x, z) < 100 ? 0 : 600);
  const lead = player(0, 600, -3000, 0, 150);
  const bot = newBot(0, lead, 'buggy');
  Object.assign(bot, {x: 0, y: 0, z: 0});
  let at = null;
  for (let i = 0; i < 30 * 60 && at === null; i++) {
    stepBot(bot, DT, driving(pit, lead));
    if (bot.needsRescue) at = i / 60;
  }
  check(
    'a buggy bot walled in asks to be rescued',
    at !== null && at < DRIVE.RESCUE_AFTER + 4,
    `at ${at}`
  );
  rejoin(bot, lead, true);
  check(
    'a rescued buggy bot is put back beside its leader',
    !bot.needsRescue && dist(bot, driveSpot(lead, 0)) < 1
  );
}
{
  // Over the sea it hovers on
  const sea = (x, z) =>
    100 - 100 * Math.min(1, Math.max(0, Math.min(-1000 - z, z + 4000) / 300));
  const lead = player(0, 100, 0, 0, 150);
  const bot = newBot(0, lead, 'buggy');
  Object.assign(bot, driveSpot(lead, 0));
  let stuck = 0;
  for (let i = 0; i < 40 * 60; i++) {
    stepPlayer(lead, DT, () => -Infinity);
    lead.y = Math.max(sea(lead.x, lead.z), WATER);
    stepBot(bot, DT, driving(sea, lead));
    stuck = Math.max(stuck, bot.stuckFor);
  }
  check(
    'buggy bots cross water with their leader',
    stuck < 0.5 && dist(bot, driveSpot(lead, 0)) < 120,
    `stuck ${stuck.toFixed(1)}`
  );
}
{
  // As it, catching a player driving straight at 200
  const lead = player(0, 100, 0, 0, 0);
  const bot = newBot(0, lead, 'buggy');
  Object.assign(bot, {x: 0, y: 100, z: 1200, heading: 0});
  const runner = {id: 'a', ...player(400, 100, -200, Math.PI / 2, 200)};
  let at = null;
  for (let i = 0; i < 120 * 60 && at === null; i++) {
    stepPlayer(runner, DT, () => -Infinity);
    runner.y = 100 + 20 * Math.sin(runner.x / 700);
    stepBot(
      bot,
      DT,
      driving(mesa, lead, {it: true, targets: [runner]}, 240 * TAG_SPEED_BOOST)
    );
    if (dist(bot, runner) < TAG_RADIUS) at = i / 60;
  }
  check(
    'a buggy bot that is it catches a player driving straight',
    at !== null,
    'not caught in 2 min'
  );
}
{
  // Pursuit (#186): police bots line up behind the fugitive, catch a straight-flying
  // runner with their gentle interceptor boost, and a player cop can bust a bot fugitive
  const lead = player(0, 260, 0, 0, 280);
  const p0 = pursuitSpot(lead, 0);
  const p2 = pursuitSpot(lead, 2);
  check(
    'pursuitSpot fans police pursuers behind the fugitive',
    p0.z > lead.z + 250 && p2.z > p0.z && p0.x < lead.x
  );

  const copBot = newBot(0, lead, 'biplane');
  Object.assign(copBot, {...p0, heading: 0, speed: 280});
  const fug = {id: 'runner', ...player(0, 260, 0, 0, 280)};
  let caughtAt = null;
  for (let i = 0; i < 60 * 60 && caughtAt === null; i++) {
    stepPlayer(fug, DT, flat);
    stepBot(copBot, DT, {
      elevationAt: flat,
      waterLevel: WATER,
      leader: lead,
      topSpeed: 280 * pursuitCopBoost(1),
      tag: {it: true, pursuit: true, targets: [fug]},
    });
    if (dist(copBot, fug) < TAG_RADIUS) caughtAt = i / 60;
  }
  check(
    'a police bot in pursuit catches a runner flying straight',
    caughtAt !== null && caughtAt < 45,
    caughtAt === null ? 'not caught in 60 s' : `(${caughtAt.toFixed(1)} s)`
  );

  {
    // A pack left 1.5 km behind (the dash to the crate) is back on a
    // runner flying flat out within the round, three cops' boost
    const cop = newBot(0, lead, 'biplane');
    Object.assign(cop, {x: 0, y: 260, z: 1500, heading: 0, speed: 260});
    const runner = {id: 'runner', ...player(0, 260, 0, 0, 280)};
    let at = null;
    for (let i = 0; i < 120 * 60 && at === null; i++) {
      stepPlayer(runner, DT, flat);
      stepBot(cop, DT, {
        elevationAt: flat,
        waterLevel: WATER,
        leader: lead,
        topSpeed: 280 * pursuitCopBoost(3),
        tag: {it: true, pursuit: true, targets: [runner]},
      });
      if (dist(cop, runner) < TAG_RADIUS) at = i / 60;
    }
    check(
      'plane bot cops left far behind catch a runner flying straight',
      at !== null && at < 60,
      at === null ? 'not caught in 120 s' : `(${at.toFixed(1)} s)`
    );
    check(
      'plane bot cops rubber-band: fast far back, settling close in',
      pursuitFlyChase(100) === pursuitFlyChase(250) &&
        pursuitFlyChase(2000) * pursuitCopBoost(3) > 1.15 &&
        pursuitFlyChase(600) > pursuitFlyChase(250)
    );
  }

  const runnerBot = newBot(1, lead, 'biplane');
  Object.assign(runnerBot, {x: 0, y: 260, z: -280, heading: 0, speed: 260});
  const humanCop = {
    id: 'cop',
    ...player(0, 260, 0, 0, 280 * pursuitCopBoost(1)),
  };
  let bustedAt = null;
  for (let i = 0; i < 60 * 60 && bustedAt === null; i++) {
    humanCop.heading = headingToward(
      humanCop.x,
      humanCop.z,
      runnerBot.x,
      runnerBot.z
    );
    stepPlayer(humanCop, DT, flat);
    humanCop.y = runnerBot.y;
    stepBot(runnerBot, DT, {
      elevationAt: flat,
      waterLevel: WATER,
      leader: humanCop,
      topSpeed: 280,
      tag: {it: false, pursuit: true, chaser: humanCop, centre: humanCop},
    });
    if (dist(humanCop, runnerBot) < TAG_RADIUS) bustedAt = i / 60;
  }
  check(
    'a human cop can catch a weaving bot fugitive in pursuit',
    bustedAt !== null && bustedAt < 45,
    bustedAt === null ? 'not caught in 60 s' : `(${bustedAt.toFixed(1)} s)`
  );

  check(
    'bot cop buggies close in from far back and settle under top speed near',
    pursuitDriveChase(100) < 0.9 &&
      pursuitDriveChase(2000) * pursuitCopBoost(3) > 1.02 &&
      pursuitDriveChase(550) > pursuitDriveChase(300)
  );

  check(
    "a bot buggy in pursuit turns no tighter than a player's buggy",
    Math.abs(driveYawLimit(300) - 0.6) < 1e-9 &&
      Math.abs(driveYawLimit(240) - 0.48) < 1e-9 &&
      driveYawLimit(40) === 1.15
  );
}

// --- RACES ---
// A bot runs a whole course, gate by gate: seconds it took, or null
function runRace(course, plane, ctxFor, limit) {
  const spot = gridSpot(course, 0, 0, 0);
  const bot = newBot(0, {...spot, speed: 0}, plane);
  Object.assign(bot, spot, {speed: plane === 'buggy' ? 0 : 100});
  let gates = 0;
  for (let i = 0; i < limit * 60; i++) {
    const prev = {x: bot.x, y: bot.y, z: bot.z};
    const gate = course.gates[gates];
    stepBot(bot, DT, ctxFor(gate));
    if (passesGate(gate, course.kind, prev, bot)) {
      gates++;
      if (gates === course.gates.length) return i / 60;
    }
  }
  return null;
}
{
  // Through every ring over the hills, at about race pace
  const course = planeCourse({x: 0, z: 0, heading: 0.3}, 280, 11, hills, WATER);
  const took = runRace(
    course,
    'biplane',
    (gate) => ({
      elevationAt: hills,
      waterLevel: WATER,
      leader: player(0, 0, 0, 0, 0),
      topSpeed: 280,
      tag: null,
      race: {
        hold: false,
        holdSpeed: 80,
        gate,
        road: null,
        speed: botRaceSpeed(0),
      },
    }),
    RACE_SECONDS * 2
  );
  check(
    'a racing bot flies through every ring',
    took !== null && took < RACE_SECONDS * 1.25,
    took === null ? 'missed a ring' : `(${took.toFixed(0)} s)`
  );
}
{
  // Real terrain, every plane, courses all over the map: no ring flown
  // past (each would cost a turn back), so every course takes about
  // race pace
  ChillFlightLogic.WORLD_SEED = 20260101;
  simplex.seed(20260101);
  const consts = {WATER_LEVEL: 40, MOUNTAIN_LEVEL: 180};
  const ground = (x, z) => ChillFlightLogic.getElevation(x, z, simplex, consts);
  const tops = {biplane: 280, seaplane: 380, twin: 480, jet: 1100};
  for (const [plane, top] of Object.entries(tops)) {
    let slowest = 0;
    let where = '';
    for (let k = 0; k < 12; k++) {
      const a = k * 2.39996;
      const r = 4000 + k * 2500;
      const from = {x: Math.sin(a) * r, z: Math.cos(a) * r, heading: a * 3};
      const course = planeCourse(from, top, k + 1, ground, 40);
      const took = runRace(
        course,
        plane,
        (gate) => ({
          elevationAt: ground,
          waterLevel: 40,
          leader: player(0, 0, 0, 0, 0),
          topSpeed: top,
          tag: null,
          race: {
            hold: false,
            holdSpeed: 80,
            gate,
            road: null,
            speed: botRaceSpeed(k),
          },
        }),
        RACE_SECONDS * 2
      );
      if (took === null || took > slowest) {
        slowest = took ?? Infinity;
        where = `course ${k}`;
      }
    }
    check(
      `a racing ${plane} bot makes every ring on real terrain`,
      slowest < RACE_SECONDS * 1.05,
      `(slowest ${slowest.toFixed(0)} s, ${where})`
    );
  }
}
{
  // Along a real highway, under every arch
  ChillFlightLogic.WORLD_SEED = 20260101;
  simplex.seed(20260101);
  const consts = {WATER_LEVEL: 40, MOUNTAIN_LEVEL: 180};
  const ground = (x, z) => ChillFlightLogic.getElevation(x, z, simplex, consts);
  const course = roadCourse(
    {x: ChillFlightLogic.getRoadCenterX(10000, 0), z: 10000, heading: 0},
    240,
    (n, a) => ChillFlightLogic.highwayRunsAt(n, a, simplex, consts)
  );
  const took = runRace(
    course,
    'buggy',
    (gate) => ({
      elevationAt: ground,
      waterLevel: 40,
      driving: true,
      surfaceAt: (x, z) => Math.max(ground(x, z), 40),
      leader: player(0, 0, 0, 0, 0),
      topSpeed: 240,
      tag: null,
      race: {
        hold: false,
        holdSpeed: 0,
        gate,
        road: course.road,
        speed: botRaceSpeed(0),
      },
    }),
    RACE_SECONDS * 2
  );
  check(
    'a racing buggy bot drives the highway under every arch',
    took !== null && took < RACE_SECONDS * 1.4,
    took === null ? 'missed an arch' : `(${took.toFixed(0)} s)`
  );
}
// A bot off the grid to a dash's crate: seconds it took to grab it, or null
function runDash(course, plane, ctx, limit) {
  const spot = gridSpot(course, 0, 0, 0);
  const bot = newBot(0, {...spot, speed: 0}, plane);
  Object.assign(bot, spot, {speed: plane === 'buggy' ? 0 : 100});
  const gate = course.gates[0];
  for (let i = 0; i < limit * 60; i++) {
    const prev = {x: bot.x, y: bot.y, z: bot.z};
    stepBot(bot, DT, {...ctx, race: {...ctx.race, gate}});
    if (grabsCrate(gate, course.kind, prev, bot)) return i / 60;
  }
  return null;
}
{
  // Real terrain, every plane: a racing bot gets to the crate in about the
  // dash's time
  ChillFlightLogic.WORLD_SEED = 20260101;
  simplex.seed(20260101);
  const consts = {WATER_LEVEL: 40, MOUNTAIN_LEVEL: 180};
  const ground = (x, z) => ChillFlightLogic.getElevation(x, z, simplex, consts);
  const tops = {biplane: 280, seaplane: 380, twin: 480, jet: 1100};
  for (const [plane, top] of Object.entries(tops)) {
    let slowest = 0;
    let where = '';
    for (let k = 0; k < 12; k++) {
      const a = k * 2.39996;
      const r = 4000 + k * 2500;
      const from = {x: Math.sin(a) * r, z: Math.cos(a) * r, heading: a * 3};
      const course = dashCourse(from, top, k + 1, ground, 40);
      const took = runDash(
        course,
        plane,
        {
          elevationAt: ground,
          waterLevel: 40,
          leader: player(0, 0, 0, 0, 0),
          topSpeed: top,
          tag: null,
          race: {
            hold: false,
            holdSpeed: 80,
            road: null,
            speed: botRaceSpeed(k),
          },
        },
        DASH_SECONDS * 4
      );
      if (took === null || took > slowest) {
        slowest = took ?? Infinity;
        where = `dash ${k}`;
      }
    }
    check(
      `a racing ${plane} bot gets to a dash's crate on real terrain`,
      slowest < DASH_SECONDS * 2,
      `(slowest ${slowest.toFixed(1)} s, ${where})`
    );
  }
  const z0 = 10000;
  const x0 = ChillFlightLogic.getRoadCenterX(z0, 0);
  const course = roadDashCourse({x: x0, z: z0, heading: 0}, 300, (n, a) =>
    ChillFlightLogic.highwayRunsAt(n, a, simplex, consts)
  );
  const took = runDash(
    course,
    'buggy',
    {
      elevationAt: ground,
      waterLevel: 40,
      driving: true,
      surfaceAt: (x, z) => Math.max(ground(x, z), 40),
      leader: player(0, 0, 0, 0, 0),
      topSpeed: 300,
      tag: null,
      race: {
        hold: false,
        holdSpeed: 0,
        road: course.road,
        speed: botRaceSpeed(0),
      },
    },
    DASH_SECONDS * 4
  );
  check(
    "a racing buggy bot drives the highway to a dash's crate",
    took !== null && took < DASH_SECONDS * 2,
    took === null ? 'never got there' : `(${took.toFixed(1)} s)`
  );
}
{
  // A buggy pursuit's runner bot heads for the highway and keeps to it,
  // with a cop on its tail
  ChillFlightLogic.WORLD_SEED = 20260101;
  simplex.seed(20260101);
  const consts = {WATER_LEVEL: 40, MOUNTAIN_LEVEL: 180};
  const ground = (x, z) => ChillFlightLogic.getElevation(x, z, simplex, consts);
  const runs = (n, a) => ChillFlightLogic.highwayRunsAt(n, a, simplex, consts);
  const z0 = 10000;
  const x0 = ChillFlightLogic.getRoadCenterX(z0, 0) + 400;
  const lead = player(x0, ground(x0, z0), z0, 0, 0);
  const bot = newBot(0, lead, 'buggy');
  Object.assign(bot, {x: x0, y: Math.max(40, ground(x0, z0)), z: z0});
  Object.assign(bot, {heading: 1, speed: 100});
  const cop = {x: x0, y: 0, z: z0 + 300, vx: 0, vy: 0, vz: 0};
  let on = 0;
  let count = 0;
  for (let i = 0; i < 60 * 60; i++) {
    const h = headingToward(cop.x, cop.z, bot.x, bot.z);
    cop.x -= Math.sin(h) * 230 * DT;
    cop.z -= Math.cos(h) * 230 * DT;
    cop.y = bot.y;
    stepBot(bot, DT, {
      ...driving(ground, lead, null, 300),
      tag: {
        it: false,
        pursuit: true,
        chaser: cop,
        centre: cop,
        road: true,
        roadRuns: runs,
      },
    });
    if (i < 10 * 60) continue;
    count++;
    if (ChillFlightLogic.getRoadFactor(bot.x, bot.z) >= 0.5) on++;
  }
  check(
    'a runner bot in a buggy pursuit keeps to the highway',
    on / count > 0.75,
    `(on it ${Math.round((100 * on) / count)}% of the time)`
  );
}

// Flying with a player through turns, rolls, loops and jinks
// (scripts/bot-company.js): bots keep out of the way and close by
{
  const rows = flyAll();
  const sum = (c) => rows.reduce((t, r) => t + r[c], 0);
  check(
    'wingman bots never bump the player or each other',
    sum('touchesPlayer') + sum('touchesBots') === 0,
    `(${sum('touchesPlayer')} with the player, ${sum('touchesBots')} between bots)`
  );
  check(
    'wingman bots are almost never in the way',
    sum('inTheWay') < 1,
    `(${sum('inTheWay').toFixed(1)} s within ${IN_THE_WAY} units)`
  );
  const cruise = rows.find((r) => r.id === 'cruise');
  check(
    'wingman bots stay close while the player cruises',
    cruise.company === 100 && cruise.meanGap < 150,
    `(${cruise.company}% within ${COMPANY}, mean ${cruise.meanGap})`
  );
  check(
    'wingman bots keep up through gentle turns',
    rows.find((r) => r.id === 's-turns').company >= 70
  );
}

// Balloons countdown & gate-less stepRacer regressions
{
  const ground50 = () => 50;
  const lead = player(0, 50, 0, 0, 0);

  // (a) Buggy bot held on countdown stays parked on the ground with zero displacement
  const parkedBuggy = newBot(0, lead, 'buggy');
  Object.assign(parkedBuggy, {x: 100, y: 50, z: 200, heading: 0, speed: 0});
  for (let i = 0; i < 60; i++) {
    stepBot(parkedBuggy, 1 / 30, {
      ...driving(ground50, lead, null, 150),
      race: {hold: true, holdSpeed: 0, gate: null, road: null, speed: 0.9},
    });
  }
  check(
    'a buggy bot held on countdown stays parked on the ground',
    parkedBuggy.speed === 0 &&
      parkedBuggy.y === 50 &&
      parkedBuggy.x === 100 &&
      parkedBuggy.z === 200,
    `(speed ${parkedBuggy.speed}, pos ${parkedBuggy.x},${parkedBuggy.y},${parkedBuggy.z})`
  );

  // (a2) Buggy bot held on countdown with nearby others (DRIVE_SLOTS & cliff) stays put for 4 s
  const spot0 = driveSpot(lead, 0);
  const spot1 = driveSpot(lead, 1);
  const cliffGround = (x) => (x < -35 ? 250 : 50);
  const heldWithOthers = newBot(0, lead, 'buggy');
  Object.assign(heldWithOthers, {
    x: spot0.x,
    y: 50,
    z: spot0.z,
    heading: 0,
    speed: 0,
    vs: 0,
  });
  const nearbyOthers = [
    {id: 'leader', x: lead.x, y: 50, z: lead.z, vx: 0, vy: 0, vz: 0},
    {id: 'bot1', x: spot1.x, y: 50, z: spot1.z, vx: 0, vy: 0, vz: 0},
  ];
  for (let i = 0; i < 120; i++) {
    stepBot(heldWithOthers, 1 / 30, {
      ...driving(cliffGround, lead, null, 300),
      race: {hold: true, holdSpeed: 0, gate: null, road: null, speed: 0.9},
      others: nearbyOthers,
    });
  }
  const heldDrift = Math.hypot(
    heldWithOthers.x - spot0.x,
    heldWithOthers.z - spot0.z
  );
  check(
    'a buggy bot held on countdown ignores nearby others and stays off adjacent cliffs',
    heldDrift === 0 &&
      heldWithOthers.x === spot0.x &&
      heldWithOthers.z === spot0.z &&
      heldWithOthers.y === 50 &&
      heldWithOthers.speed === 0,
    `(drift ${heldDrift.toFixed(2)}, pos ${heldWithOthers.x.toFixed(2)},${heldWithOthers.y.toFixed(2)},${heldWithOthers.z.toFixed(2)}, speed ${heldWithOthers.speed})`
  );

  // (a3) Buggy bot held on a road-race grid (28 units apart) stays put for 4 s
  const gridBuggy = newBot(0, lead, 'buggy');
  Object.assign(gridBuggy, {x: -14, y: 50, z: 20, heading: 0, speed: 0, vs: 0});
  for (let i = 0; i < 120; i++) {
    stepBot(gridBuggy, 1 / 30, {
      ...driving(ground50, lead, null, 300),
      race: {hold: true, holdSpeed: 0, gate: null, road: null, speed: 0.9},
      others: [{id: 'grid1', x: 14, y: 50, z: 20, vx: 0, vy: 0, vz: 0}],
    });
  }
  const gridDrift = Math.hypot(gridBuggy.x - -14, gridBuggy.z - 20);
  check(
    'a buggy bot held on a road-race grid stays put beside adjacent grid cars',
    gridDrift === 0 &&
      gridBuggy.x === -14 &&
      gridBuggy.z === 20 &&
      gridBuggy.y === 50 &&
      gridBuggy.speed === 0,
    `(drift ${gridDrift.toFixed(2)}, pos ${gridBuggy.x.toFixed(2)},${gridBuggy.y.toFixed(2)},${gridBuggy.z.toFixed(2)}, speed ${gridBuggy.speed})`
  );

  // (b) Buggy bot with hold: false, gate: null stays on the ground while cruising <= top * 0.5
  const cruiseBuggy = newBot(1, lead, 'buggy');
  Object.assign(cruiseBuggy, {x: 0, y: 50, z: 0, heading: 0, speed: 0});
  let maxY = -Infinity;
  let maxSpeed = 0;
  const top = 150 * 0.9;
  for (let i = 0; i < 60; i++) {
    stepBot(cruiseBuggy, 1 / 30, {
      ...driving(ground50, lead, null, 150),
      race: {hold: false, holdSpeed: 0, gate: null, road: null, speed: 0.9},
    });
    maxY = Math.max(maxY, cruiseBuggy.y);
    maxSpeed = Math.max(maxSpeed, cruiseBuggy.speed);
  }
  check(
    'a gate-less buggy bot stays on the ground and cruises at half race speed',
    maxY === 50 &&
      cruiseBuggy.y === 50 &&
      maxSpeed > 0 &&
      maxSpeed <= top * 0.5 + 1e-6,
    `(maxY ${maxY}, maxSpeed ${maxSpeed.toFixed(1)}, limit ${(top * 0.5).toFixed(1)})`
  );

  // (c) Plane bot held on countdown with holdSpeed: 80 holds airspeed near 80
  const holdPlane = newBot(2, player(0, 300, 0, 0, 80), 'biplane');
  Object.assign(holdPlane, {x: 0, y: 300, z: 0, heading: 0, speed: 80});
  for (let i = 0; i < 60; i++) {
    stepBot(holdPlane, 1 / 30, {
      elevationAt: ground50,
      waterLevel: WATER,
      leader: lead,
      topSpeed: 280,
      race: {hold: true, holdSpeed: 80, gate: null, road: null, speed: 0.9},
    });
  }
  check(
    'a plane bot held on countdown maintains holdSpeed instead of stalling',
    Math.abs(holdPlane.speed - 80) < 2,
    `(speed ${holdPlane.speed.toFixed(1)})`
  );
}

if (failed) {
  console.error('Bot tests failed.');
  process.exit(1);
}
console.log('All bot tests passed.');
