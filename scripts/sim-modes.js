#!/usr/bin/env node
/**
 * scripts/sim-modes.js
 *
 * Full-match deterministic gameplay simulator for Chill Flight's multiplayer
 * modes: Tag, Pursuit, and Race (pair with scripts/sim-fight.js for Fight
 * Flight). Simulates 4-player matches (1 scripted average human + 3 bots)
 * using the real game rules (multiplayer-logic.js, bot-logic.js, race-logic.js)
 * on seeded terrain and prints a gameplay-design scorecard covering pacing,
 * tension, lead changes, close finishes, and fairness.
 *
 * Usage:
 *   node scripts/sim-modes.js
 *   node scripts/sim-modes.js --modes=tag,pursuit,race --seeds=4
 */
import {PLANE_HANDLING} from '../constants.js';
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {forwardOf, headingToward} from '../traffic-logic.js';
import {
  TAG_FAR,
  TAG_GRACE_MS,
  TAG_ROUND_MS,
  TAG_SPEED_BOOST,
  PURSUIT_BUST_POINTS,
  PURSUIT_GRACE_MS,
  pursuitPointsRate,
  pursuitSpeedBoost,
  speedDistScale,
  tagPointsRate,
  tagRadiusFor,
} from '../multiplayer-logic.js';
import {
  fanSpot,
  newBot,
  pursuitSpot,
  stepBot,
  wrapAngle,
} from '../bot-logic.js';
import {
  SLIP,
  SLIP_HOLD,
  botRaceSpeed,
  gridSpot,
  inSlipstream,
  passesGate,
  planeCourse,
} from '../race-logic.js';

const DT = 0.05; // 20 Hz deterministic tick
const WATER_LEVEL = 40;
const ROUND_SEC = TAG_ROUND_MS / 1000;

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TERRAIN_CONSTS = {WATER_LEVEL, MOUNTAIN_LEVEL: 180};

function makeTerrain(seed) {
  ChillFlightLogic.WORLD_SEED = seed;
  simplex.seed(seed);
  return (x, z) => {
    const h = ChillFlightLogic.getElevation(x, z, simplex, TERRAIN_CONSTS);
    return Number.isFinite(h) ? h : 100;
  };
}

const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Matches game-loop.js agility + high-speed turn fade (biplane nimble, jet wider)
const humanTurnRate = (plane) =>
  plane === 'jet' ? 0.72 : plane === 'twin' ? 0.82 : 0.95;

function moveHuman(
  p,
  dt,
  desiredHeading,
  targetY,
  targetSpeed,
  turnRate,
  elevAt,
  accelKts = 45,
  decelKts = 45
) {
  const diff = wrapAngle(desiredHeading - p.heading);
  const step = Math.max(-turnRate * dt, Math.min(turnRate * dt, diff));
  p.heading = wrapAngle(p.heading + step);
  const f = forwardOf(p.heading);
  const deltaV = targetSpeed - p.speed;
  const maxDv = (deltaV >= 0 ? accelKts : decelKts) * dt;
  p.speed += Math.max(-maxDv, Math.min(maxDv, deltaV));
  p.vx = f.x * p.speed;
  p.vz = f.z * p.speed;
  p.vy = Math.max(-55, Math.min(55, (targetY - p.y) * 0.85));
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  const floor = Math.max(elevAt(p.x, p.z), WATER_LEVEL) + 60;
  p.y = Math.max(floor, p.y + p.vy * dt);
}

// =========================================================================
// 1. TAG FULL-MATCH SIMULATOR (2-minute round, 1 scripted human + 3 bots)
// =========================================================================

function simulateTagMatch({plane, seed}) {
  const rng = makeRng(seed);
  const elevAt = makeTerrain(seed);
  const handling = PLANE_HANDLING[plane] || {};
  const baseTop = handling.topKts ?? 280;
  const accelKts = handling.accelKts ?? 45;
  const decelKts = handling.decelKts ?? 45;
  const radius = tagRadiusFor(baseTop);
  const dScale = speedDistScale(baseTop);
  const startY = Math.max(elevAt(0, 0), WATER_LEVEL) + 220;

  const human = {
    id: 'human',
    x: 0,
    y: startY,
    z: 0,
    heading: 0,
    speed: baseTop * 0.9,
    vx: 0,
    vy: 0,
    vz: -baseTop * 0.9,
    points: 0,
  };

  const bots = [0, 1, 2].map((slot) => {
    const spot = fanSpot(human, slot);
    const b = newBot(slot, human, plane);
    b.x = spot.x;
    b.z = spot.z;
    b.y = Math.max(spot.y, elevAt(spot.x, spot.z) + 90);
    b.speed = baseTop * 0.85;
    return {id: `bot-${slot}`, bot: b, points: 0};
  });

  // Start with human or random bot as "it" depending on seed parity
  let itId = seed % 2 === 0 ? 'human' : `bot-${seed % 3}`;
  let tagBefore = null;
  let tagSince = 0;
  let tags = 0;
  let humanItSteps = 0;
  let humanNonItSteps = 0;
  let humanScoringSteps = 0;
  let humanNearSteps = 0;
  const totalSteps = Math.round(ROUND_SEC / DT);

  for (let step = 0; step < totalSteps; step++) {
    const nowSec = step * DT;
    const grace = (nowSec - tagSince) * 1000 < TAG_GRACE_MS;

    const spots = [
      {
        id: 'human',
        x: human.x,
        y: human.y,
        z: human.z,
        vx: human.vx,
        vy: human.vy,
        vz: human.vz,
        bot: false,
      },
      ...bots.map(({id, bot}) => {
        const f = forwardOf(bot.heading);
        return {
          id,
          x: bot.x,
          y: bot.y,
          z: bot.z,
          vx: f.x * bot.speed,
          vy: bot.vs || 0,
          vz: f.z * bot.speed,
          bot: true,
        };
      }),
    ];
    const itSpot = spots.find((s) => s.id === itId);
    const centre = {
      x: spots.reduce((s, p) => s + p.x, 0) / spots.length,
      y: spots.reduce((s, p) => s + p.y, 0) / spots.length,
      z: spots.reduce((s, p) => s + p.z, 0) / spots.length,
    };

    // Human AI: chases nearest runner when "it", else orbits at daring range and flees when close
    if (itId === 'human') {
      humanItSteps++;
      let best = null;
      let bestD = Infinity;
      for (const s of spots) {
        if (s.id === 'human') continue;
        const d = dist3(human, s);
        if (d < bestD) {
          bestD = d;
          best = s;
        }
      }
      const aimH = best
        ? headingToward(human.x, human.z, best.x, best.z)
        : human.heading;
      moveHuman(
        human,
        DT,
        aimH,
        best?.y ?? human.y,
        baseTop * TAG_SPEED_BOOST * 0.94,
        humanTurnRate(plane),
        elevAt,
        accelKts,
        decelKts
      );
    } else {
      humanNonItSteps++;
      const dIt = dist3(human, itSpot);
      let aimH;
      if (dIt < 240 * dScale) {
        // Break away from "it"
        aimH = wrapAngle(
          headingToward(itSpot.x, itSpot.z, human.x, human.z) +
            Math.sin(nowSec * 0.8) * 0.5
        );
      } else if (dIt > 540 * dScale) {
        // Turn back in to keep scoring near "it"
        aimH = headingToward(human.x, human.z, itSpot.x, itSpot.z);
      } else {
        // Orbit around "it"
        const toIt = headingToward(human.x, human.z, itSpot.x, itSpot.z);
        aimH = wrapAngle(toIt + Math.PI * 0.48);
      }
      moveHuman(
        human,
        DT,
        aimH,
        itSpot.y + 20,
        baseTop * 0.93,
        humanTurnRate(plane),
        elevAt,
        accelKts,
        decelKts
      );
    }

    // Bots step via real stepBot()
    const leader = {
      x: human.x,
      y: human.y,
      z: human.z,
      heading: human.heading,
      speed: human.speed,
    };
    for (const entry of bots) {
      const isIt = itId === entry.id;
      const topSpeed = isIt ? baseTop * TAG_SPEED_BOOST : baseTop;
      const tagCtx = isIt
        ? {
            it: true,
            targets: spots
              .filter((p) => p.id !== entry.id)
              .map((p) => ({...p, tagger: p.id === tagBefore})),
          }
        : {it: false, chaser: itSpot, centre};
      stepBot(entry.bot, DT, {
        elevationAt: elevAt,
        waterLevel: WATER_LEVEL,
        leader,
        topSpeed,
        accel: accelKts,
        tag: tagCtx,
      });
    }

    // Scoring
    const itNow =
      itId === 'human' ? human : bots.find((b) => b.id === itId).bot;
    if (itId !== 'human') {
      const rate = tagPointsRate(dist3(human, itNow), baseTop);
      human.points += rate * DT;
      if (rate > 0) humanScoringSteps++;
      if (rate >= 3) humanNearSteps++;
    }
    for (const entry of bots) {
      if (entry.id === itId) continue;
      entry.points += tagPointsRate(dist3(entry.bot, itNow), baseTop) * DT;
    }

    // Tag handoff check
    if (!grace) {
      const candidates = [
        {id: 'human', pos: human},
        ...bots.map((b) => ({id: b.id, pos: b.bot})),
      ].filter((c) => c.id !== itId);
      let tagged = null;
      let bestD = radius;
      for (const c of candidates) {
        if (itId !== 'human' && c.id === tagBefore) continue;
        const d = dist3(itNow, c.pos);
        if (d < bestD) {
          bestD = d;
          tagged = c.id;
        }
      }
      if (tagged) {
        tagBefore = itId;
        itId = tagged;
        tagSince = nowSec;
        tags++;
      }
    }
  }

  const allScores = [
    {id: 'human', pts: Math.floor(human.points)},
    ...bots.map((b) => ({id: b.id, pts: Math.floor(b.points)})),
  ].sort((a, b) => b.pts - a.pts);

  const humanRank = allScores.findIndex((s) => s.id === 'human') + 1;
  return {
    tags,
    humanWon: allScores[0].id === 'human' ? 1 : 0,
    humanRank,
    humanPts: Math.floor(human.points),
    winPts: allScores[0].pts,
    margin1v2: allScores[0].pts - allScores[1].pts,
    humanItPct: (humanItSteps / totalSteps) * 100,
    scoringPct:
      humanNonItSteps > 0 ? (humanScoringSteps / humanNonItSteps) * 100 : 0,
    nearPct: humanNonItSteps > 0 ? (humanNearSteps / humanNonItSteps) * 100 : 0,
    rngCheck: rng(),
  };
}

// =========================================================================
// 2. PURSUIT FULL-MATCH SIMULATOR (2-minute cops-and-runner, 1 human + 3 bots)
// =========================================================================

function simulatePursuitMatch({plane, seed}) {
  const elevAt = makeTerrain(seed);
  const handling = PLANE_HANDLING[plane] || {};
  const baseTop = handling.topKts ?? 280;
  const accelKts = handling.accelKts ?? 45;
  const decelKts = handling.decelKts ?? 45;
  const radius = tagRadiusFor(baseTop);
  const heatDist = TAG_FAR * speedDistScale(baseTop);
  const startY = Math.max(elevAt(0, 0), WATER_LEVEL) + 220;

  let runnerId = seed % 2 === 0 ? 'human' : `bot-${seed % 3}`;
  const human = {
    id: 'human',
    x: 0,
    y: startY,
    z: 0,
    heading: 0,
    speed: baseTop,
    vx: 0,
    vy: 0,
    vz: -baseTop,
    points: 0,
  };

  const bots = [0, 1, 2].map((slot) => {
    const spot = pursuitSpot(human, slot);
    const b = newBot(slot, human, plane);
    b.x = spot.x;
    b.z = spot.z;
    b.y = Math.max(spot.y, elevAt(spot.x, spot.z) + 90);
    b.speed = baseTop * 0.95;
    return {id: `bot-${slot}`, bot: b, points: 0};
  });

  // If a bot starts as runner, place it ahead of the pack
  if (runnerId !== 'human') {
    const rb = bots.find((b) => b.id === runnerId).bot;
    rb.x = 0;
    rb.z = -300;
    rb.y = Math.max(startY + 15, elevAt(0, -300) + 90);
  }

  let sinceSec = 0;
  let busts = 0;
  let runnerHeatSteps = 0;
  let runnerTotalSteps = 0;
  let copPressureSteps = 0;
  let copTotalSteps = 0;
  const runDurations = [];
  const totalSteps = Math.round(ROUND_SEC / DT);

  for (let step = 0; step < totalSteps; step++) {
    const nowSec = step * DT;
    const sinceMs = (nowSec - sinceSec) * 1000;
    const grace = sinceMs < PURSUIT_GRACE_MS;

    const spots = [
      {
        id: 'human',
        x: human.x,
        y: human.y,
        z: human.z,
        vx: human.vx,
        vy: human.vy,
        vz: human.vz,
        bot: false,
      },
      ...bots.map(({id, bot}) => {
        const f = forwardOf(bot.heading);
        return {
          id,
          x: bot.x,
          y: bot.y,
          z: bot.z,
          vx: f.x * bot.speed,
          vy: bot.vs || 0,
          vz: f.z * bot.speed,
          bot: true,
        };
      }),
    ];
    const runnerSpot = spots.find((s) => s.id === runnerId);
    const centre = {
      x: spots.reduce((s, p) => s + p.x, 0) / spots.length,
      y: spots.reduce((s, p) => s + p.y, 0) / spots.length,
      z: spots.reduce((s, p) => s + p.z, 0) / spots.length,
    };

    // Human movement
    const isHumanRunner = runnerId === 'human';
    const humanBoost = pursuitSpeedBoost({
      isRunner: isHumanRunner,
      sinceMs,
      runnerDist: isHumanRunner ? 0 : dist3(human, runnerSpot),
      copCount: 3,
    });
    if (isHumanRunner) {
      let nearestCop = null;
      let bestD = Infinity;
      for (const s of spots) {
        if (s.id === 'human') continue;
        const d = dist3(human, s);
        if (d < bestD) {
          bestD = d;
          nearestCop = s;
        }
      }
      const awayH = nearestCop
        ? wrapAngle(
            headingToward(nearestCop.x, nearestCop.z, human.x, human.z) +
              Math.sin(nowSec * 0.7) * 0.65
          )
        : human.heading;
      moveHuman(
        human,
        DT,
        awayH,
        startY + Math.sin(nowSec * 0.4) * 80,
        baseTop * humanBoost * 0.96,
        humanTurnRate(plane),
        elevAt,
        accelKts,
        decelKts
      );
    } else {
      const aimH = headingToward(
        human.x,
        human.z,
        runnerSpot.x + runnerSpot.vx * 0.4,
        runnerSpot.z + runnerSpot.vz * 0.4
      );
      moveHuman(
        human,
        DT,
        aimH,
        runnerSpot.y,
        baseTop * humanBoost * 0.96,
        humanTurnRate(plane),
        elevAt,
        accelKts,
        decelKts
      );
    }

    // Bots step via real stepBot()
    const leader = {
      x: human.x,
      y: human.y,
      z: human.z,
      heading: human.heading,
      speed: human.speed,
    };
    for (const entry of bots) {
      const isRunner = runnerId === entry.id;
      const rDist = isRunner ? 0 : dist3(entry.bot, runnerSpot);
      const topSpeed =
        baseTop *
        pursuitSpeedBoost({
          isRunner,
          sinceMs,
          runnerDist: rDist,
          copCount: 3,
        });
      let tagCtx;
      if (isRunner) {
        let nearestCop = null;
        let bestD = Infinity;
        for (const p of spots) {
          if (p.id === entry.id) continue;
          const d = dist2(p, entry.bot);
          if (d < bestD) {
            bestD = d;
            nearestCop = p;
          }
        }
        tagCtx = {
          it: false,
          pursuit: true,
          chaser: nearestCop,
          centre,
          road: false,
        };
      } else {
        tagCtx = {
          it: true,
          pursuit: true,
          grace,
          targets: [{...runnerSpot, tagger: false}],
        };
      }
      stepBot(entry.bot, DT, {
        elevationAt: elevAt,
        waterLevel: WATER_LEVEL,
        leader,
        topSpeed,
        accel: accelKts,
        tag: tagCtx,
      });
    }

    // Scoring
    const allEnts = [
      {id: 'human', pos: human, ref: human},
      ...bots.map((b) => ({id: b.id, pos: b.bot, ref: b})),
    ];
    const rEnt = allEnts.find((e) => e.id === runnerId);
    let nearestCopToRunner = Infinity;
    for (const e of allEnts) {
      if (e.id === runnerId) continue;
      const d = dist3(e.pos, rEnt.pos);
      if (d < nearestCopToRunner) nearestCopToRunner = d;
    }

    runnerTotalSteps++;
    if (nearestCopToRunner <= heatDist) runnerHeatSteps++;

    for (const e of allEnts) {
      const isR = e.id === runnerId;
      const rate = pursuitPointsRate({
        isRunner: isR,
        nearestCopDist: isR ? nearestCopToRunner : Infinity,
        runnerDist: isR ? 0 : dist3(e.pos, rEnt.pos),
        onRoad: true,
        topKts: baseTop,
      });
      e.ref.points += rate * DT;
      if (!isR) {
        copTotalSteps++;
        if (rate > 0) copPressureSteps++;
      }
    }

    // Bust check
    if (!grace) {
      let buster = null;
      let bestD = radius;
      for (const e of allEnts) {
        if (e.id === runnerId) continue;
        const d = dist3(e.pos, rEnt.pos);
        if (d < bestD) {
          bestD = d;
          buster = e;
        }
      }
      if (buster) {
        buster.ref.points += PURSUIT_BUST_POINTS;
        runDurations.push(nowSec - sinceSec);
        runnerId = buster.id;
        sinceSec = nowSec;
        busts++;
      }
    }
  }
  runDurations.push(ROUND_SEC - sinceSec);

  const allScores = [
    {id: 'human', pts: Math.floor(human.points)},
    ...bots.map((b) => ({id: b.id, pts: Math.floor(b.points)})),
  ].sort((a, b) => b.pts - a.pts);

  const avgRunSec =
    runDurations.reduce((a, b) => a + b, 0) / runDurations.length;

  return {
    busts,
    avgRunSec,
    humanWon: allScores[0].id === 'human' ? 1 : 0,
    humanRank: allScores.findIndex((s) => s.id === 'human') + 1,
    humanPts: Math.floor(human.points),
    winPts: allScores[0].pts,
    margin1v2: allScores[0].pts - allScores[1].pts,
    heatPct: (runnerHeatSteps / runnerTotalSteps) * 100,
    pressurePct: (copPressureSteps / copTotalSteps) * 100,
  };
}

// =========================================================================
// 3. RACE FULL-MATCH SIMULATOR (8-gate plane race, 1 human + 3 bots)
// =========================================================================

function simulateRaceMatch({plane, seed}) {
  const elevAt = makeTerrain(seed);
  const handling = PLANE_HANDLING[plane] || {};
  const topKts = handling.topKts ?? 280;
  const accelKts = handling.accelKts ?? 45;
  const decelKts = handling.decelKts ?? 45;
  const startY = Math.max(elevAt(0, 0), WATER_LEVEL) + 220;
  const course = planeCourse(
    {x: 0, y: startY, z: 0, heading: 0},
    topKts,
    seed,
    elevAt,
    WATER_LEVEL
  );

  const ids = ['human', 'bot-0', 'bot-1', 'bot-2'];
  const holdSpeed = (handling.levelKts ?? 180) * 0.7;

  const hSpot = gridSpot(course, 0, holdSpeed, 0);
  const human = {
    id: 'human',
    x: hSpot.x,
    y: hSpot.y,
    z: hSpot.z,
    heading: hSpot.heading,
    speed: holdSpeed,
    vx: 0,
    vy: 0,
    vz: 0,
    gates: 0,
    finish: null,
    slipUntil: 0,
    slipSteps: 0,
  };

  const bots = [0, 1, 2].map((slot) => {
    const sp = gridSpot(course, slot + 1, holdSpeed, 0);
    const b = newBot(slot, human, plane);
    Object.assign(b, {
      x: sp.x,
      y: sp.y,
      z: sp.z,
      heading: sp.heading,
      speed: holdSpeed,
      vs: 0,
      pitch: 0,
      bank: 0,
    });
    return {
      id: `bot-${slot}`,
      bot: b,
      gates: 0,
      finish: null,
      slipUntil: 0,
    };
  });

  const maxSec = 260;
  const maxSteps = Math.round(maxSec / DT);
  const totalGates = course.gates.length;

  for (let step = 0; step < maxSteps; step++) {
    const nowSec = step * DT;
    const allFinished =
      human.finish !== null && bots.every((b) => b.finish !== null);
    if (allFinished) break;

    const allPos = [
      {
        id: 'human',
        x: human.x,
        y: human.y,
        z: human.z,
        heading: human.heading,
      },
      ...bots.map((b) => ({
        id: b.id,
        x: b.bot.x,
        y: b.bot.y,
        z: b.bot.z,
        heading: b.bot.heading,
      })),
    ];

    // Human flies through gates at ~94% top speed (good average line), with slipstream
    if (human.finish === null) {
      if (
        inSlipstream(
          allPos[0],
          allPos.filter((p) => p.id !== 'human'),
          topKts
        )
      ) {
        human.slipUntil = nowSec + SLIP_HOLD;
      }
      const inSlip = nowSec < human.slipUntil;
      if (inSlip) human.slipSteps++;
      const gate = course.gates[human.gates];
      const prev = {x: human.x, y: human.y, z: human.z};
      const aimH = headingToward(human.x, human.z, gate.x, gate.z);
      moveHuman(
        human,
        DT,
        aimH,
        gate.y,
        topKts * 0.94 * (inSlip ? SLIP.BOOST : 1),
        humanTurnRate(plane),
        elevAt,
        accelKts,
        decelKts
      );
      if (passesGate(gate, course.kind, prev, human)) {
        human.gates++;
        if (human.gates >= totalGates) human.finish = nowSec;
      }
    }

    // Bots race via real stepBot()
    const leader = {
      x: human.x,
      y: human.y,
      z: human.z,
      heading: human.heading,
      speed: human.speed,
    };
    for (const entry of bots) {
      const gate = entry.finish === null ? course.gates[entry.gates] : null;
      let topSpeed = topKts;
      if (gate) {
        const me = {
          x: entry.bot.x,
          y: entry.bot.y,
          z: entry.bot.z,
          heading: entry.bot.heading,
        };
        if (
          inSlipstream(
            me,
            allPos.filter((p) => p.id !== entry.id),
            topKts
          )
        ) {
          entry.slipUntil = nowSec + SLIP_HOLD;
        }
        if (nowSec < entry.slipUntil) topSpeed *= SLIP.BOOST;
      }
      const prev = {x: entry.bot.x, y: entry.bot.y, z: entry.bot.z};
      stepBot(entry.bot, DT, {
        elevationAt: elevAt,
        waterLevel: WATER_LEVEL,
        leader,
        topSpeed,
        accel: accelKts,
        race: {
          hold: false,
          holdSpeed,
          gate,
          road: null,
          speed: botRaceSpeed(entry.bot.slot),
        },
      });
      if (gate && passesGate(gate, course.kind, prev, entry.bot)) {
        entry.gates++;
        if (entry.gates >= totalGates) entry.finish = nowSec;
      }
    }
  }

  const results = [
    {id: 'human', gates: human.gates, finish: human.finish},
    ...bots.map((b) => ({id: b.id, gates: b.gates, finish: b.finish})),
  ].sort((a, b) => {
    if (a.finish !== null && b.finish !== null) return a.finish - b.finish;
    if (a.finish !== null) return -1;
    if (b.finish !== null) return 1;
    return b.gates - a.gates;
  });

  const finished = results.filter((r) => r.finish !== null);
  return {
    finishedCount: finished.length,
    totalRacers: ids.length,
    winSec: finished[0]?.finish ?? maxSec,
    margin1v2:
      finished.length >= 2 ? finished[1].finish - finished[0].finish : maxSec,
    spread1v4:
      finished.length === 4 ? finished[3].finish - finished[0].finish : maxSec,
    humanWon: results[0].id === 'human' ? 1 : 0,
    humanRank: results.findIndex((r) => r.id === 'human') + 1,
    slipPct:
      human.finish !== null ? (human.slipSteps / (human.finish / DT)) * 100 : 0,
  };
}

// =========================================================================
// CLI RUNNER
// =========================================================================

const args = process.argv.slice(2);
const modesArg = args.find((a) => a.startsWith('--modes='));
const seedsArg = args.find((a) => a.startsWith('--seeds='));
const modes = modesArg
  ? modesArg.split('=')[1].split(',').filter(Boolean)
  : ['tag', 'pursuit', 'race'];
const seedCount = seedsArg ? Math.max(1, Number(seedsArg.split('=')[1])) : 4;

const avg = (arr, k) => arr.reduce((s, r) => s + r[k], 0) / arr.length;
const warnings = [];

console.log(
  `Multiplayer mode gameplay simulator (${seedCount} seeded matches per plane)\n`
);

if (modes.includes('tag')) {
  console.log('--- TAG (2 min) ---');
  for (const plane of ['biplane', 'jet']) {
    const runs = [];
    for (let s = 0; s < seedCount; s++) {
      runs.push(simulateTagMatch({plane, seed: 20260101 + s * 101}));
    }
    const tags = avg(runs, 'tags');
    const winRate = avg(runs, 'humanWon') * 100;
    const rank = avg(runs, 'humanRank');
    const winPts = avg(runs, 'winPts');
    const margin = avg(runs, 'margin1v2');
    const itPct = avg(runs, 'humanItPct');
    const scorePct = avg(runs, 'scoringPct');
    console.log(
      `[tag     | ${plane.padEnd(7)}] ` +
        `tags=${tags.toFixed(1)} humanWin=${winRate.toFixed(0)}% avgRank=${rank.toFixed(2)} ` +
        `winPts=${winPts.toFixed(0)} margin=${margin.toFixed(0)} ` +
        `itTime=${itPct.toFixed(0)}% scoring=${scorePct.toFixed(0)}%`
    );
    if (tags < 1.5)
      warnings.push(`tag/${plane}: too few tag handoffs (${tags.toFixed(1)})`);
    if (tags > 14)
      warnings.push(`tag/${plane}: chaotic tag ping-pong (${tags.toFixed(1)})`);
    if (scorePct < 45)
      warnings.push(
        `tag/${plane}: low scoring uptime (${scorePct.toFixed(0)}%)`
      );
  }
  console.log('');
}

if (modes.includes('pursuit')) {
  console.log('--- PURSUIT (2 min) ---');
  for (const plane of ['biplane', 'jet']) {
    const runs = [];
    for (let s = 0; s < seedCount; s++) {
      runs.push(simulatePursuitMatch({plane, seed: 20260201 + s * 101}));
    }
    const busts = avg(runs, 'busts');
    const avgRun = avg(runs, 'avgRunSec');
    const winRate = avg(runs, 'humanWon') * 100;
    const rank = avg(runs, 'humanRank');
    const winPts = avg(runs, 'winPts');
    const margin = avg(runs, 'margin1v2');
    const heat = avg(runs, 'heatPct');
    const pressure = avg(runs, 'pressurePct');
    console.log(
      `[pursuit | ${plane.padEnd(7)}] ` +
        `busts=${busts.toFixed(1)} avgRun=${avgRun.toFixed(0)}s humanWin=${winRate.toFixed(0)}% ` +
        `avgRank=${rank.toFixed(2)} winPts=${winPts.toFixed(0)} margin=${margin.toFixed(0)} ` +
        `heat=${heat.toFixed(0)}% pressure=${pressure.toFixed(0)}%`
    );
    if (busts < 1.0)
      warnings.push(
        `pursuit/${plane}: fugitive almost never caught (${busts.toFixed(1)} busts)`
      );
    if (busts > 10)
      warnings.push(
        `pursuit/${plane}: busts too rapid (${busts.toFixed(1)} busts)`
      );
    if (heat < 50)
      warnings.push(
        `pursuit/${plane}: runner escapes heat too easily (${heat.toFixed(0)}%)`
      );
  }
  console.log('');
}

if (modes.includes('race')) {
  console.log('--- RACE (8 gates + finish) ---');
  for (const plane of ['biplane', 'twin', 'jet']) {
    const runs = [];
    for (let s = 0; s < seedCount; s++) {
      runs.push(simulateRaceMatch({plane, seed: 20260301 + s * 101}));
    }
    const fin = (avg(runs, 'finishedCount') / 4) * 100;
    const winSec = avg(runs, 'winSec');
    const m12 = avg(runs, 'margin1v2');
    const s14 = avg(runs, 'spread1v4');
    const winRate = avg(runs, 'humanWon') * 100;
    const slip = avg(runs, 'slipPct');
    console.log(
      `[race    | ${plane.padEnd(7)}] ` +
        `finish=${fin.toFixed(0)}% time=${winSec.toFixed(0)}s ` +
        `1v2=${m12.toFixed(1)}s 1v4=${s14.toFixed(1)}s ` +
        `humanWin=${winRate.toFixed(0)}% slip=${slip.toFixed(0)}%`
    );
    if (fin < 100)
      warnings.push(
        `race/${plane}: not all racers finished (${fin.toFixed(0)}%)`
      );
    if (m12 > 18)
      warnings.push(
        `race/${plane}: runaway finishes (1v2 margin ${m12.toFixed(1)}s)`
      );
  }
  console.log('');
}

if (warnings.length > 0) {
  console.log('Gameplay critic flags:');
  for (const w of warnings) console.log(`  ! ${w}`);
} else {
  console.log('All mode gameplay checks within healthy bands.');
}
