#!/usr/bin/env node
/**
 * scripts/test-fight.js
 *
 * Deterministic unit tests for Fight Flight combat mechanics (fight-logic.js)
 * and bot dogfighting steering (bot-logic.js ctx.fight).
 */
import assert from 'node:assert/strict';
import {
  DOGFIGHT,
  FIGHT,
  NO_FIGHT,
  applyDamage,
  canDamage,
  computeAimDirection,
  computeLeadPoint,
  fightPlane,
  fightSpeed,
  fightSpot,
  fightStandings,
  isNewerFight,
  newHealthState,
  newLockState,
  newWeaponState,
  outOfFight,
  readFight,
  resetHealth,
  segmentPointDistSq,
  stepFlares,
  stepHealth,
  stepMachineGun,
  stepMissile,
  stepMissileCooldown,
  stepMissileLock,
} from '../fight-logic.js';
import {newBot, stepBot} from '../bot-logic.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
}

test('fightPlane locks flying aircraft and converts buggy to jet', () => {
  assert.equal(fightPlane('biplane'), 'biplane');
  assert.equal(fightPlane('seaplane'), 'seaplane');
  assert.equal(fightPlane('twin'), 'twin');
  assert.equal(fightPlane('jet'), 'jet');
  assert.equal(fightPlane('buggy'), 'jet');
  assert.equal(fightPlane(null), 'jet');
});

test('readFight validates session messages and tie-breaks newer states', () => {
  assert.equal(readFight(null), null);
  assert.equal(readFight({n: -1, active: true}), null);
  const a = readFight({
    n: 1,
    active: true,
    plane: 'buggy',
    mode: 'sandbox',
    by: 'bbb',
  });
  assert.deepEqual(a, {
    active: true,
    mode: 'sandbox',
    plane: 'jet',
    n: 1,
    by: 'bbb',
    arena: null,
    go: 0,
    kills: {},
    site: '',
    side: 0,
    result: null,
    star: null,
  });
  assert.equal(isNewerFight(a, NO_FIGHT), true);
  const b = readFight({n: 1, active: true, plane: 'twin', by: 'aaa'});
  assert.equal(isNewerFight(b, a), true);
  assert.equal(isNewerFight(a, b), false);
});

test('a dogfight carries its arena, clock and kills', () => {
  const f = readFight({
    n: 3,
    active: true,
    mode: 'dogfight',
    plane: 'jet',
    by: 'a',
    arena: {x: 10, z: -20, r: 1500},
    go: -4000,
    kills: {a: 2, b: 0, c: -1, d: 'x', 'a~1': 3},
  });
  assert.deepEqual(f.arena, {x: 10, z: -20, r: 1500});
  assert.equal(f.go, -4000);
  assert.deepEqual(f.kills, {a: 2, 'a~1': 3});
  // No proper arena: an old game's endless fight
  assert.equal(readFight({n: 1, active: true, arena: {x: 1}}).arena, null);
  // Over: the kills stay, for the results
  const over = readFight({n: 4, active: false, kills: {a: 2}});
  assert.deepEqual([over.active, over.kills], [false, {a: 2}]);
});

test('jets are held back in a fight, slower planes are not', () => {
  assert.equal(fightSpeed(280), 1);
  assert.equal(fightSpeed(1100) * 1100, DOGFIGHT.TOP_KTS);
});

test('everyone starts evenly round the arena, facing its middle', () => {
  const arena = {x: 500, z: -300, r: 1500};
  for (let k = 0; k < 4; k++) {
    const s = fightSpot(arena, k, 4);
    const d = Math.hypot(s.x - arena.x, s.z - arena.z);
    assert.ok(Math.abs(d - arena.r * DOGFIGHT.RING) < 1e-6);
    // Forward is (-sin, -cos)
    assert.ok(Math.abs(s.x - Math.sin(s.heading) * d - arena.x) < 1e-6);
    assert.ok(Math.abs(s.z - Math.cos(s.heading) * d - arena.z) < 1e-6);
    assert.equal(outOfFight(arena, s.x, s.z), false);
  }
  assert.equal(outOfFight(arena, 500 + 1500 * 1.6, -300), true);
  assert.equal(outOfFight(null, 1e6, 0), false);
});

test('standings put the most kills first, with ties sharing a place', () => {
  assert.deepEqual(fightStandings({b: 3, c: 3, a: 1}, ['a', 'b', 'c', 'd']), [
    {id: 'b', kills: 3, place: 1},
    {id: 'c', kills: 3, place: 1},
    {id: 'a', kills: 1, place: 3},
    {id: 'd', kills: 0, place: 4},
  ]);
});

test('canDamage supports FFA and blocks friendly fire on matching teams', () => {
  assert.equal(canDamage(null, null), true);
  assert.equal(canDamage('red', 'blue'), true);
  assert.equal(canDamage('red', 'red'), false);
  assert.equal(canDamage('blue', 'blue'), false);
});

test('health handles spawn invulnerability, lethal hits, and out-of-combat regen', () => {
  const hs = newHealthState(10, true);
  // Blocked during spawn invulnerability
  let r = applyDamage(hs, 40, 11);
  assert.equal(r.damaged, false);
  assert.equal(hs.hp, FIGHT.MAX_HP);

  // After invulnerability window, damage applies
  r = applyDamage(hs, 40, 14);
  assert.equal(r.damaged, true);
  assert.equal(r.killed, false);
  assert.equal(hs.hp, 60);

  // No regen before REGEN_DELAY
  stepHealth(hs, 1, 14 + FIGHT.REGEN_DELAY - 0.5);
  assert.equal(hs.hp, 60);
  assert.equal(hs.regenerating, false);

  // Regen kicks in after REGEN_DELAY and caps at MAX_HP
  stepHealth(hs, 2, 14 + FIGHT.REGEN_DELAY + 2);
  assert.equal(hs.hp, 60 + FIGHT.REGEN_RATE * 2);
  assert.equal(hs.regenerating, true);
  stepHealth(hs, 10, 14 + FIGHT.REGEN_DELAY + 12);
  assert.equal(hs.hp, FIGHT.MAX_HP);
  assert.equal(hs.regenerating, false);

  // Lethal missile + burst downs plane
  r = applyDamage(hs, FIGHT.MISSILE_DAMAGE, 40);
  assert.equal(r.killed, false);
  assert.equal(hs.hp, 40);
  r = applyDamage(hs, 45, 41);
  assert.equal(r.killed, true);
  assert.equal(hs.hp, 0);

  // Reset restores full HP and fresh invulnerability
  resetHealth(hs, 50, true);
  assert.equal(hs.hp, FIGHT.MAX_HP);
  assert.equal(applyDamage(hs, 20, 51).damaged, false);
});

test('machine gun obeys cadence, builds heat to overheat, and recovers cleanly', () => {
  const ws = newWeaponState();
  let shots = 0;
  for (let i = 0; i < 40; i++) {
    const res = stepMachineGun(ws, true, 0.1);
    if (res.fired) shots++;
  }
  assert.ok(shots >= 25 && shots <= 33, `expected ~30 shots, got ${shots}`);
  assert.equal(ws.overheated, true);

  // Cannot fire while locked in overheat
  const lockedRes = stepMachineGun(ws, true, 0.1);
  assert.equal(lockedRes.fired, false);
  assert.equal(ws.overheated, true);

  // Cools down and unlocks below MG_OVERHEAT_RESET
  for (let i = 0; i < 25; i++) stepMachineGun(ws, false, 0.1);
  assert.equal(ws.overheated, false);
  assert.equal(stepMachineGun(ws, true, 0.1).fired, true);
});

test('computeLeadPoint predicts moving intercept and computeAimDirection applies subtle assist', () => {
  const shooter = {x: 0, y: 200, z: 0};
  const target = {x: 0, y: 200, z: -900};
  const vel = {x: 300, y: 0, z: 0};
  const lead = computeLeadPoint(shooter, FIGHT.MG_SPEED, target, vel);
  assert.ok(lead.time > 0.4 && lead.time < 0.6);
  const distToLead = Math.hypot(
    lead.x - shooter.x,
    lead.y - shooter.y,
    lead.z - shooter.z
  );
  assert.ok(Math.abs(distToLead - FIGHT.MG_SPEED * lead.time) < 2);

  // Target slightly off nose (~2 deg) gets gentle assist
  const fwd = {x: 0, y: 0, z: -1};
  const closeEnemy = {
    id: 'e1',
    team: 'blue',
    x: 20,
    y: 200,
    z: -700,
    vx: 0,
    vy: 0,
    vz: 0,
    crashed: false,
    away: false,
  };
  const dir = computeAimDirection(shooter, fwd, [closeEnemy], 'red');
  assert.equal(dir.targetId, 'e1');
  assert.ok(dir.x > 0.02);

  // Same-team ally is never assisted
  const allyDir = computeAimDirection(shooter, fwd, [closeEnemy], 'blue');
  assert.equal(allyDir.targetId, null);
  assert.equal(allyDir.x, 0);
});

test('segmentPointDistSq catches fast bullets sweeping past a plane without tunneling', () => {
  const d2 = segmentPointDistSq(0, 100, 0, 0, 100, -180, 10, 100, -90);
  assert.equal(d2, 100);
  assert.ok(d2 <= FIGHT.MG_HIT_RADIUS * FIGHT.MG_HIT_RADIUS);
});

test('missile lock acquires in cone, ignores teammates, and decays out of cone', () => {
  const lock = newLockState();
  const origin = {x: 0, y: 300, z: 0};
  const fwd = {x: 0, y: 0, z: -1};
  const enemy = {
    id: 'p1',
    team: 'blue',
    x: 40,
    y: 300,
    z: -800,
    crashed: false,
    away: false,
  };

  // Same team ignored
  stepMissileLock(lock, origin, fwd, [enemy], 1.0, 'blue');
  assert.equal(lock.targetId, null);
  assert.equal(lock.locked, false);

  // Enemy acquires over MISSILE_LOCK_TIME
  stepMissileLock(lock, origin, fwd, [enemy], 0.8, 'red');
  assert.equal(lock.targetId, 'p1');
  assert.equal(lock.locked, false);
  stepMissileLock(lock, origin, fwd, [enemy], 0.8, 'red');
  assert.equal(lock.locked, true);

  // Turning away decays lock smoothly
  stepMissileLock(lock, origin, {x: 0, y: 0, z: 1}, [enemy], 0.5, 'red');
  assert.equal(lock.locked, false);
  assert.ok(lock.progress < 1 && lock.progress > 0);
});

test('homing missile hits target unless diverted by flares within decoy range', () => {
  // Unflared missile tracks and hits
  const m1 = {
    x: 0,
    y: 300,
    z: 0,
    dx: 0,
    dy: 0,
    dz: -1,
    speed: FIGHT.MISSILE_SPEED,
    age: 0,
    targetId: 't1',
    decoyPos: null,
  };
  const target = {x: 90, y: 300, z: -700};
  let status = 'flying';
  for (let i = 0; i < 60 && status === 'flying'; i++) {
    status = stepMissile(m1, target, null, 0.05);
  }
  assert.equal(status, 'hit');

  // Flared missile breaks lock and detonates harmlessly on decoy
  const m2 = {
    x: 0,
    y: 300,
    z: 0,
    dx: 0,
    dy: 0,
    dz: -1,
    speed: FIGHT.MISSILE_SPEED,
    age: 0,
    targetId: 't1',
    decoyPos: null,
  };
  const flare = {x: -80, y: 260, z: -420};
  let status2 = 'flying';
  for (let i = 0; i < 60 && status2 === 'flying'; i++) {
    status2 = stepMissile(m2, target, flare, 0.05);
  }
  assert.equal(status2, 'decoyed');
  assert.equal(m2.targetId, null);
});

test('flare and missile cooldowns decrement cleanly', () => {
  const ws = newWeaponState();
  assert.equal(stepFlares(ws, true, 0.05), true);
  assert.ok(ws.flareCooldown > 0);
  assert.ok(ws.flareActive > 0);
  assert.equal(stepFlares(ws, true, 0.05), false);
  stepFlares(ws, false, FIGHT.FLARE_COOLDOWN + 1);
  assert.equal(ws.flareCooldown, 0);
  assert.equal(ws.flareActive, 0);

  ws.missileCooldown = FIGHT.MISSILE_COOLDOWN;
  stepMissileCooldown(ws, 4);
  assert.equal(ws.missileCooldown, FIGHT.MISSILE_COOLDOWN - 4);
  stepMissileCooldown(ws, 10);
  assert.equal(ws.missileCooldown, 0);
});

test('stepBot dogfight mode pursues targets, keeps terrain clearance, and evades missiles', () => {
  const leader = {x: 0, y: 300, z: 0, heading: 0, speed: 300};
  const bot = newBot(0, leader, 'jet');
  bot.x = 0;
  bot.y = 300;
  bot.z = 0;
  bot.heading = 0; // north (-z)
  const target = {id: 'p', x: 700, y: 340, z: -700, vx: 0, vy: 0, vz: 0};

  for (let i = 0; i < 40; i++) {
    stepBot(bot, 0.05, {
      elevationAt: () => 120,
      waterLevel: 0,
      leader,
      topSpeed: 500,
      fight: {targets: [target], evade: false, center: leader},
    });
  }
  // Turned eastward (+x) toward target and stayed safely above elevation 120
  assert.ok(bot.x > 100, `expected bot to turn east toward target, x=${bot.x}`);
  assert.ok(bot.y > 155, `expected bot clear of terrain, y=${bot.y}`);

  // Evade trigger initiates break turn
  stepBot(bot, 0.05, {
    elevationAt: () => 120,
    waterLevel: 0,
    leader,
    topSpeed: 500,
    fight: {targets: [target], evade: true, center: leader},
  });
  assert.ok(bot.evadeFor > 1.0);
});

console.log(`PASS test-fight (${passed} checks)`);
