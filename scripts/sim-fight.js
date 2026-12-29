#!/usr/bin/env node
/**
 * scripts/sim-fight.js
 *
 * Deterministic headless combat balance simulator for Fight Flight.
 * Runs 2-minute simulated dogfights (1 scripted human player + 3 AI bots)
 * using the real bot steering (bot-logic.js) and combat math (fight-logic.js)
 * across aircraft and playstyles, printing a balance scorecard and failing if
 * key fairness or pacing thresholds are breached.
 *
 * Usage:
 *   node scripts/sim-fight.js
 *   node scripts/sim-fight.js --planes=biplane,jet --seeds=3
 */
import {PLANE_HANDLING} from '../constants.js';
import {forwardOf, headingToward} from '../traffic-logic.js';
import {newBot, stepBot, wrapAngle} from '../bot-logic.js';
import {
  FIGHT,
  applyDamage,
  canDamage,
  computeAimDirection,
  computeLeadPoint,
  fightSpeed,
  newHealthState,
  newLockState,
  newWeaponState,
  resetHealth,
  segmentPointDistSq,
  stepFlares,
  stepHealth,
  stepMachineGun,
  stepMissile,
  stepMissileCooldown,
  stepMissileLock,
} from '../fight-logic.js';

const DT = 0.05; // 20 Hz deterministic tick
const MATCH_SECONDS = 120; // 2-minute match window
const STEPS = Math.round(MATCH_SECONDS / DT);
const PLAYER_TURN_RATE = 0.92; // rad/s (typical banked human turn)
const WATER_LEVEL = 0;

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Gentle rolling terrain for deterministic height clearance
function elevationAt(x, z) {
  return (
    45 +
    Math.sin(x * 0.0007) * 35 +
    Math.cos(z * 0.0008) * 35 +
    Math.sin((x + z) * 0.00035) * 25
  );
}

function unitForwardOf(heading, pitch = 0) {
  const f = forwardOf(heading);
  const cp = Math.cos(pitch);
  return {x: f.x * cp, y: Math.sin(pitch), z: f.z * cp};
}

/**
 * Runs one deterministic 2-minute Fight Flight match:
 * - `plane`: aircraft type ('biplane', 'seaplane', 'twin', 'jet')
 * - `mode`: 'active' (average maneuvering player fighting back) or
 *           'evasive' (gently turning player not firing back, stress-testing AI pressure)
 */
function simulateMatch({plane, mode, seed}) {
  const rng = makeRng(seed);
  const topSpeed =
    (PLANE_HANDLING[plane]?.topKts ?? 280) *
    fightSpeed(PLANE_HANDLING[plane]?.topKts);
  const accel = PLANE_HANDLING[plane]?.accelKts ?? 45;
  const botConeCos = Math.cos((FIGHT.BOT_MG_CONE_DEG * Math.PI) / 180);
  const botMissileConeCos = Math.cos(
    (FIGHT.BOT_MISSILE_CONE_DEG * Math.PI) / 180
  );
  const playerConeCos = Math.cos((11 * Math.PI) / 180);

  const player = {
    id: 'player',
    isBot: false,
    team: null,
    x: 0,
    y: 320,
    z: 0,
    heading: 0,
    pitch: 0,
    speed: topSpeed * 0.88,
    vs: 0,
    crashedUntil: 0,
    health: newHealthState(0, true),
    weapons: newWeaponState(),
    lock: newLockState(),
    flareChecked: new Set(),
    targetId: null,
    retargetAt: 0,
  };

  // Fan 3 bots out ahead of the player just like setFight() in multiplayer.js
  const bots = [];
  for (let i = 0; i < 3; i++) {
    const side = [-260, 260, 0][i];
    const ahead = i === 2 ? 620 : 480;
    const b = newBot(i, player, plane);
    b.x = side;
    b.y = 360 + (i % 2) * 35;
    b.z = -ahead;
    b.heading = 0;
    b.speed = topSpeed * 0.82;
    bots.push({
      id: `bot-${i}`,
      isBot: true,
      team: null,
      bot: b,
      crashedUntil: 0,
      health: newHealthState(0, true),
      weapons: newWeaponState(),
      burstTimer: 0.9 + rng() * 1.1,
      burstOn: false,
      missileCd: 10 + rng() * 10,
      lockTargetId: null,
      lockTime: 0,
      flareChecked: new Set(),
      fightEvade: false,
    });
  }

  const tracers = [];
  const missiles = [];
  const activeFlares = new Map(); // ownerId -> {x, y, z, until}
  const center = {x: 0, y: 300, z: 0};

  const stats = {
    playerKills: 0,
    playerDeaths: 0,
    botKillsOnPlayer: 0,
    botKillsOnBots: 0,
    playerMissilesIncoming: 0,
    playerMissilesFlared: 0,
    playerMgHitsTaken: 0,
    playerMgHitsDealt: 0,
    allThreeFocusSteps: 0,
    inRangeSteps: 0,
    totalAliveSteps: 0,
    distSum: 0,
  };

  for (let step = 0; step < STEPS; step++) {
    const nowSec = step * DT;

    for (const [id, fl] of activeFlares) {
      if (nowSec >= fl.until) activeFlares.delete(id);
    }

    // --- RESPAWN & HEALTH REGEN ---
    if (player.crashedUntil && nowSec >= player.crashedUntil) {
      player.crashedUntil = 0;
      player.y = Math.max(elevationAt(player.x, player.z) + 180, 280);
      player.speed = topSpeed * 0.85;
      resetHealth(player.health, nowSec, true);
      player.weapons.heat = 0;
      player.weapons.overheated = false;
      player.lock.targetId = null;
      player.lock.progress = 0;
      player.lock.locked = false;
    }
    const playerAlive = !player.crashedUntil;
    if (playerAlive) stepHealth(player.health, DT, nowSec);

    for (const entry of bots) {
      if (entry.crashedUntil && nowSec >= entry.crashedUntil) {
        entry.crashedUntil = 0;
        const angle = (entry.bot.slot * 2.1 + nowSec) % (Math.PI * 2);
        const dist = 620 + (entry.bot.slot % 3) * 140;
        entry.bot.x = center.x + Math.cos(angle) * dist;
        entry.bot.z = center.z + Math.sin(angle) * dist;
        entry.bot.y = Math.max(
          center.y + 120,
          elevationAt(entry.bot.x, entry.bot.z) + 180
        );
        entry.bot.heading = Math.atan2(
          -(center.x - entry.bot.x),
          -(center.z - entry.bot.z)
        );
        entry.bot.pitch = 0;
        entry.bot.bank = 0;
        entry.bot.speed = topSpeed * 0.78;
        entry.bot.vs = 0;
        entry.bot.evadeFor = 0;
        entry.bot.chaseId = null;
        entry.bot.chaseFor = 0;
        resetHealth(entry.health, nowSec, true);
      }
      if (!entry.crashedUntil) stepHealth(entry.health, DT, nowSec);
    }

    // Gently pull skirmish center toward player (like stepMyBots)
    if (playerAlive) {
      const pull = Math.min(1, DT * 0.15);
      center.x += (player.x - center.x) * pull;
      center.y += (Math.max(player.y, 180) - center.y) * pull;
      center.z += (player.z - center.z) * pull;
    }

    // --- SCRIPTED PLAYER MOVEMENT ---
    const pFwd = unitForwardOf(player.heading, player.pitch);
    if (playerAlive) {
      let desiredHeading = player.heading;
      let targetY = 320;
      if (mode === 'evasive') {
        // Gentle figure-8 cruise with periodic evasive weaves
        desiredHeading = wrapAngle(
          player.heading + Math.sin(nowSec * 0.45) * 0.55 * DT
        );
        targetY = 300 + Math.sin(nowSec * 0.3) * 60;
      } else {
        // Active average player: pursue closest alive bot
        const aliveBots = bots.filter((b) => !b.crashedUntil);
        let tgt = aliveBots.find((b) => b.id === player.targetId) || null;
        if (!tgt || nowSec >= player.retargetAt) {
          let bestD = Infinity;
          for (const b of aliveBots) {
            const d = Math.hypot(b.bot.x - player.x, b.bot.z - player.z);
            if (d < bestD) {
              bestD = d;
              tgt = b;
            }
          }
          player.targetId = tgt?.id || null;
          player.retargetAt = nowSec + 6;
        }
        if (tgt) {
          desiredHeading = headingToward(
            player.x,
            player.z,
            tgt.bot.x,
            tgt.bot.z
          );
          targetY = tgt.bot.y;
        }
      }
      const diff = wrapAngle(desiredHeading - player.heading);
      const maxTurn = PLAYER_TURN_RATE * DT;
      player.heading = wrapAngle(
        player.heading + Math.max(-maxTurn, Math.min(maxTurn, diff))
      );
      const dy = Math.max(-55, Math.min(55, (targetY - player.y) * 0.9));
      player.vs = dy;
      const pf = forwardOf(player.heading);
      player.x += pf.x * player.speed * DT;
      player.z += pf.z * player.speed * DT;
      player.y = Math.max(
        elevationAt(player.x, player.z) + 55,
        player.y + player.vs * DT
      );
      player.pitch = Math.atan2(player.vs, Math.max(100, player.speed));
    }

    // --- STEP BOTS (REAL bot-logic.js) ---
    const pVel = {
      x: pFwd.x * player.speed,
      y: player.vs,
      z: pFwd.z * player.speed,
    };
    const allSpots = [];
    if (playerAlive) {
      allSpots.push({
        id: player.id,
        x: player.x,
        y: player.y,
        z: player.z,
        vx: pVel.x,
        vy: pVel.y,
        vz: pVel.z,
        bot: false,
      });
    }
    for (const e of bots) {
      if (e.crashedUntil) continue;
      const bf = forwardOf(e.bot.heading);
      allSpots.push({
        id: e.id,
        x: e.bot.x,
        y: e.bot.y,
        z: e.bot.z,
        vx: bf.x * e.bot.speed,
        vy: e.bot.vs || 0,
        vz: bf.z * e.bot.speed,
        bot: true,
      });
    }

    const leader = {
      x: player.x,
      y: player.y,
      z: player.z,
      heading: player.heading,
      speed: player.speed,
    };
    let botsTargetingPlayer = 0;
    for (const e of bots) {
      if (e.crashedUntil) continue;
      const targets = allSpots.filter((s) => s.id !== e.id);
      stepBot(e.bot, DT, {
        elevationAt,
        waterLevel: WATER_LEVEL,
        leader,
        topSpeed,
        accel,
        fight: {targets, evade: e.fightEvade, center},
      });
      if (e.bot.chaseId === player.id) botsTargetingPlayer++;
    }

    if (playerAlive) {
      stats.totalAliveSteps++;
      if (botsTargetingPlayer === 3) stats.allThreeFocusSteps++;
      let minDist = Infinity;
      for (const e of bots) {
        if (e.crashedUntil) continue;
        const d = Math.hypot(
          e.bot.x - player.x,
          e.bot.y - player.y,
          e.bot.z - player.z
        );
        if (d < minDist) minDist = d;
      }
      if (Number.isFinite(minDist)) {
        stats.distSum += minDist;
        if (minDist <= 1500) stats.inRangeSteps++;
      }
    }

    // Build unified combatant snapshot
    const combatants = [];
    if (playerAlive) {
      const f = unitForwardOf(player.heading, player.pitch);
      combatants.push({
        id: player.id,
        team: player.team,
        isBot: false,
        x: player.x,
        y: player.y,
        z: player.z,
        vx: f.x * player.speed,
        vy: player.vs,
        vz: f.z * player.speed,
        fx: f.x,
        fy: f.y,
        fz: f.z,
        speed: player.speed,
        crashed: false,
        away: false,
        ref: player,
      });
    }
    for (const e of bots) {
      if (e.crashedUntil) continue;
      const f = unitForwardOf(e.bot.heading, e.bot.pitch);
      combatants.push({
        id: e.id,
        team: e.team,
        isBot: true,
        x: e.bot.x,
        y: e.bot.y,
        z: e.bot.z,
        vx: f.x * e.bot.speed,
        vy: e.bot.vs || 0,
        vz: f.z * e.bot.speed,
        fx: f.x,
        fy: f.y,
        fz: f.z,
        speed: e.bot.speed,
        crashed: false,
        away: false,
        ref: e,
      });
    }

    // --- PLAYER WEAPONS & FLARES ---
    if (playerAlive) {
      const pSnap = combatants[0];
      const enemyTargets = combatants.slice(1);
      stepMissileCooldown(player.weapons, DT);

      // Player flare reaction to incoming missile
      let wantFlare = false;
      for (const m of missiles) {
        if (!m.active || m.decoyPos || m.targetId !== player.id) continue;
        const d = Math.hypot(m.x - player.x, m.y - player.y, m.z - player.z);
        if (d < 480 && !player.flareChecked.has(m)) {
          player.flareChecked.add(m);
          if (rng() < 0.85) wantFlare = true;
        }
      }
      if (stepFlares(player.weapons, wantFlare, DT)) {
        activeFlares.set(player.id, {
          x: player.x - pSnap.fx * 8,
          y: player.y - pSnap.fy * 8,
          z: player.z - pSnap.fz * 8,
          until: nowSec + FIGHT.FLARE_ACTIVE_TIME,
        });
      }

      if (mode === 'active') {
        if (player.weapons.missileCooldown <= 0) {
          stepMissileLock(
            player.lock,
            pSnap,
            {x: pSnap.fx, y: pSnap.fy, z: pSnap.fz},
            enemyTargets,
            DT,
            player.team
          );
        }
        if (player.lock.locked && player.weapons.missileCooldown <= 0) {
          player.weapons.missileCooldown = FIGHT.MISSILE_COOLDOWN;
          missiles.push({
            active: true,
            ownerId: player.id,
            ownerTeam: player.team,
            damage: FIGHT.MISSILE_DAMAGE,
            targetId: player.lock.targetId,
            decoyPos: null,
            x: player.x + pSnap.fx * 7,
            y: player.y + pSnap.fy * 7,
            z: player.z + pSnap.fz * 7,
            dx: pSnap.fx,
            dy: pSnap.fy,
            dz: pSnap.fz,
            speed: Math.max(
              FIGHT.MISSILE_SPEED,
              player.speed + FIGHT.MISSILE_SPEED_BOOST
            ),
            age: 0,
          });
          player.lock.targetId = null;
          player.lock.progress = 0;
          player.lock.locked = false;
        }

        // Fire MG if an enemy is within 11 deg & 1100 m
        let wantMg = false;
        for (const tg of enemyTargets) {
          const dx = tg.x - player.x;
          const dy = tg.y - player.y;
          const dz = tg.z - player.z;
          const d = Math.hypot(dx, dy, dz);
          if (d > 40 && d < 1100) {
            const dot = (dx * pSnap.fx + dy * pSnap.fy + dz * pSnap.fz) / d;
            if (dot > playerConeCos) {
              wantMg = true;
              break;
            }
          }
        }
        const mg = stepMachineGun(player.weapons, wantMg, DT);
        if (mg.fired) {
          const bSpd = Math.max(FIGHT.MG_SPEED, player.speed + 950);
          const aim = computeAimDirection(
            pSnap,
            {x: pSnap.fx, y: pSnap.fy, z: pSnap.fz},
            enemyTargets,
            player.team,
            bSpd
          );
          // Slight human aim jitter
          const jitter = 0.035;
          let dx = aim.x + (rng() - 0.5) * jitter;
          let dy = aim.y + (rng() - 0.5) * jitter;
          let dz = aim.z + (rng() - 0.5) * jitter;
          const len = Math.hypot(dx, dy, dz) || 1;
          tracers.push({
            active: true,
            ownerId: player.id,
            ownerTeam: player.team,
            damage: FIGHT.MG_DAMAGE,
            x: player.x + pSnap.fx * 6,
            y: player.y + pSnap.fy * 6,
            z: player.z + pSnap.fz * 6,
            vx: (dx / len) * bSpd,
            vy: (dy / len) * bSpd,
            vz: (dz / len) * bSpd,
            age: 0,
          });
        }
      }
    }

    // --- BOT WEAPONS & FLARES (EXACT MIRROR OF fight.js) ---
    for (const tg of combatants) {
      if (!tg.isBot) continue;
      const ai = tg.ref;
      ai.missileCd = Math.max(0, ai.missileCd - DT);
      stepFlares(ai.weapons, false, DT);

      let incoming = null;
      let incomingDist = Infinity;
      for (const m of missiles) {
        if (!m.active || m.decoyPos || m.targetId !== tg.id) continue;
        const d = Math.hypot(m.x - tg.x, m.y - tg.y, m.z - tg.z);
        if (d < incomingDist) {
          incomingDist = d;
          incoming = m;
        }
      }
      ai.fightEvade = Boolean(incoming && incomingDist < 1200);
      if (
        incoming &&
        incomingDist < 540 &&
        ai.weapons.flareCooldown <= 0 &&
        !ai.flareChecked.has(incoming)
      ) {
        ai.flareChecked.add(incoming);
        if (rng() < FIGHT.BOT_FLARE_CHANCE) {
          stepFlares(ai.weapons, true, 0);
          activeFlares.set(tg.id, {
            x: tg.x - tg.fx * 8,
            y: tg.y - tg.fy * 8,
            z: tg.z - tg.fz * 8,
            until: nowSec + FIGHT.FLARE_ACTIVE_TIME,
          });
        }
      }

      const botMgRange = Math.min(
        1500,
        Math.max(FIGHT.BOT_MG_RANGE, (tg.speed || 280) * 1.35)
      );
      let aimTarget = null;
      let aimDot = botConeCos;
      let missileTarget = null;
      let missileDot = botMissileConeCos;
      for (const other of combatants) {
        if (other.id === tg.id || !canDamage(tg.team, other.team)) continue;
        const dx = other.x - tg.x;
        const dy = other.y - tg.y;
        const dz = other.z - tg.z;
        const d = Math.hypot(dx, dy, dz);
        if (d < 80 || d > FIGHT.BOT_MISSILE_RANGE) continue;
        const dot = (dx * tg.fx + dy * tg.fy + dz * tg.fz) / d;
        if (d <= botMgRange && dot > aimDot) {
          aimDot = dot;
          aimTarget = other;
        }
        if (d >= 300 && dot > missileDot) {
          missileDot = dot;
          missileTarget = other;
        }
      }

      ai.burstTimer -= DT;
      if (ai.burstTimer <= 0) {
        ai.burstOn = !ai.burstOn;
        ai.burstTimer = ai.burstOn ? 0.55 + rng() * 0.35 : 0.85 + rng() * 0.55;
      }
      const bMg = stepMachineGun(
        ai.weapons,
        Boolean(aimTarget && ai.burstOn),
        DT
      );
      if (bMg.fired && aimTarget) {
        const bSpd = Math.max(FIGHT.MG_SPEED, tg.speed + 850);
        const lead = computeLeadPoint(tg, bSpd, aimTarget, {
          x: aimTarget.vx,
          y: aimTarget.vy,
          z: aimTarget.vz,
        });
        let dx = lead.x - tg.x;
        let dy = lead.y - tg.y;
        let dz = lead.z - tg.z;
        const len = Math.hypot(dx, dy, dz) || 1;
        dx = dx / len + (rng() - 0.5) * FIGHT.BOT_MG_SPREAD;
        dy = dy / len + (rng() - 0.5) * FIGHT.BOT_MG_SPREAD;
        dz = dz / len + (rng() - 0.5) * FIGHT.BOT_MG_SPREAD;
        const nLen = Math.hypot(dx, dy, dz) || 1;
        tracers.push({
          active: true,
          ownerId: tg.id,
          ownerTeam: tg.team,
          damage: FIGHT.BOT_MG_DAMAGE,
          x: tg.x + tg.fx * 7,
          y: tg.y + tg.fy * 7,
          z: tg.z + tg.fz * 7,
          vx: (dx / nLen) * bSpd,
          vy: (dy / nLen) * bSpd,
          vz: (dz / nLen) * bSpd,
          age: 0,
        });
      }

      if (missileTarget && ai.missileCd <= 0) {
        if (ai.lockTargetId !== missileTarget.id) {
          ai.lockTargetId = missileTarget.id;
          ai.lockTime = 0;
        }
        ai.lockTime += DT;
        const alreadyHunted = missiles.some(
          (m) => m.active && !m.decoyPos && m.targetId === missileTarget.id
        );
        if (ai.lockTime >= FIGHT.BOT_MISSILE_LOCK_TIME && !alreadyHunted) {
          ai.lockTime = 0;
          ai.missileCd = FIGHT.BOT_MISSILE_COOLDOWN + rng() * 6;
          if (missileTarget.id === player.id) stats.playerMissilesIncoming++;
          missiles.push({
            active: true,
            ownerId: tg.id,
            ownerTeam: tg.team,
            damage: FIGHT.BOT_MISSILE_DAMAGE,
            targetId: missileTarget.id,
            decoyPos: null,
            x: tg.x + tg.fx * 8,
            y: tg.y + tg.fy * 8 - 1.5,
            z: tg.z + tg.fz * 8,
            dx: tg.fx,
            dy: tg.fy,
            dz: tg.fz,
            speed: Math.max(
              FIGHT.MISSILE_SPEED,
              tg.speed + FIGHT.MISSILE_SPEED_BOOST
            ),
            age: 0,
          });
        }
      } else {
        ai.lockTime = Math.max(0, ai.lockTime - DT * 1.5);
        if (ai.lockTime <= 0) ai.lockTargetId = null;
      }
    }

    // --- STEP TRACERS ---
    const hitR2 = FIGHT.MG_HIT_RADIUS * FIGHT.MG_HIT_RADIUS;
    for (let i = tracers.length - 1; i >= 0; i--) {
      const b = tracers[i];
      b.age += DT;
      if (b.age >= FIGHT.MG_LIFETIME) {
        tracers.splice(i, 1);
        continue;
      }
      const px = b.x;
      const py = b.y;
      const pz = b.z;
      b.x += b.vx * DT;
      b.y += b.vy * DT;
      b.z += b.vz * DT;
      let hit = false;
      for (const tg of combatants) {
        if (tg.id === b.ownerId || !canDamage(b.ownerTeam, tg.team)) continue;
        if (
          segmentPointDistSq(px, py, pz, b.x, b.y, b.z, tg.x, tg.y, tg.z) <=
          hitR2
        ) {
          const res = applyDamage(tg.ref.health, b.damage, nowSec);
          if (res.damaged) {
            if (tg.id === player.id) stats.playerMgHitsTaken++;
            if (b.ownerId === player.id) stats.playerMgHitsDealt++;
            if (res.killed) {
              tg.ref.crashedUntil = nowSec + FIGHT.BOT_RESPAWN_TIME;
              if (tg.id === player.id) {
                stats.playerDeaths++;
                stats.botKillsOnPlayer++;
              } else if (b.ownerId === player.id) {
                stats.playerKills++;
              } else {
                stats.botKillsOnBots++;
              }
            }
          }
          hit = true;
          break;
        }
      }
      if (hit) tracers.splice(i, 1);
    }

    // --- STEP MISSILES ---
    for (let i = missiles.length - 1; i >= 0; i--) {
      const m = missiles[i];
      const target = combatants.find((c) => c.id === m.targetId) || null;
      const flarePos = m.targetId ? activeFlares.get(m.targetId) || null : null;
      const wasChasingPlayer = !m.decoyPos && m.targetId === player.id;
      const status = stepMissile(m, target, flarePos, DT);
      if (wasChasingPlayer && m.decoyPos) stats.playerMissilesFlared++;
      if (status === 'hit' && target) {
        const res = applyDamage(target.ref.health, m.damage, nowSec);
        if (res.killed) {
          target.ref.crashedUntil = nowSec + FIGHT.BOT_RESPAWN_TIME;
          if (target.id === player.id) {
            stats.playerDeaths++;
            stats.botKillsOnPlayer++;
          } else if (m.ownerId === player.id) {
            stats.playerKills++;
          } else {
            stats.botKillsOnBots++;
          }
        }
        missiles.splice(i, 1);
      } else if (status !== 'flying') {
        missiles.splice(i, 1);
      }
    }
  }

  return {
    ...stats,
    focusAll3Pct:
      stats.totalAliveSteps > 0
        ? (stats.allThreeFocusSteps / stats.totalAliveSteps) * 100
        : 0,
    combatDensityPct:
      stats.totalAliveSteps > 0
        ? (stats.inRangeSteps / stats.totalAliveSteps) * 100
        : 0,
    avgNearestDist:
      stats.totalAliveSteps > 0 ? stats.distSum / stats.totalAliveSteps : 0,
  };
}

// --- CLI RUNNER & BALANCE GATES ---

const args = process.argv.slice(2);
const planesArg = args.find((a) => a.startsWith('--planes='));
const seedsArg = args.find((a) => a.startsWith('--seeds='));
const planes = planesArg
  ? planesArg.split('=')[1].split(',').filter(Boolean)
  : ['biplane', 'jet'];
const seedCount = seedsArg ? Math.max(1, Number(seedsArg.split('=')[1])) : 4;

const failures = [];
console.log(
  `Fight Flight balance simulator (${MATCH_SECONDS}s matches, ${seedCount} seeds/plane)\n`
);

for (const plane of planes) {
  for (const mode of ['active', 'evasive']) {
    const runs = [];
    for (let s = 0; s < seedCount; s++) {
      runs.push(
        simulateMatch({
          plane,
          mode,
          seed: 1000 + s * 7919 + (plane === 'jet' ? 37 : 0),
        })
      );
    }
    const avg = (k) => runs.reduce((sum, r) => sum + r[k], 0) / runs.length;
    const deaths = avg('playerDeaths');
    const kills = avg('playerKills');
    const botVsBot = avg('botKillsOnBots');
    const mslPerMin = avg('playerMissilesIncoming') / (MATCH_SECONDS / 60);
    const focus3 = avg('focusAll3Pct');
    const density = avg('combatDensityPct');
    const dist = avg('avgNearestDist');

    console.log(
      `[${plane.padEnd(7)} | ${mode.padEnd(7)}] ` +
        `kills=${kills.toFixed(1)} deaths=${deaths.toFixed(1)} ` +
        `botVsBot=${botVsBot.toFixed(1)} msl/m=${mslPerMin.toFixed(2)} ` +
        `3v1=${focus3.toFixed(0)}% density=${density.toFixed(0)}% avgDist=${dist.toFixed(0)}m`
    );

    // Balance invariants ("gameplay slop list" thresholds)
    if (deaths > 3.5) {
      failures.push(
        `${plane}/${mode}: player deaths too high (${deaths.toFixed(1)} > 3.5 per 2m)`
      );
    }
    if (mslPerMin > 3.5) {
      failures.push(
        `${plane}/${mode}: incoming missile spam (${mslPerMin.toFixed(2)}/min > 3.5/min)`
      );
    }
    if (focus3 > 45) {
      failures.push(
        `${plane}/${mode}: bots dogpile player 3-on-1 too often (${focus3.toFixed(0)}% > 45%)`
      );
    }
    if (mode === 'active' && density < 55) {
      failures.push(
        `${plane}/${mode}: dogfight scattered too far apart (density ${density.toFixed(0)}% < 55%)`
      );
    }
    if (mode === 'active' && kills < deaths * 0.75) {
      failures.push(
        `${plane}/${mode}: active player losing badly to bots (kills ${kills.toFixed(1)} vs deaths ${deaths.toFixed(1)})`
      );
    }
  }
}

console.log('');
if (failures.length > 0) {
  console.error('FAIL Fight Flight balance checks:');
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('PASS Fight Flight balance simulator (all invariants green)');
