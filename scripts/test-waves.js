#!/usr/bin/env node
/**
 * scripts/test-waves.js
 *
 * Deterministic tests for Waves (waves-logic.js): the waves, the landmark's
 * health, what's sent, and a raider's passes at the landmark (bot-logic.js).
 */
import assert from 'node:assert/strict';
import {
  WAVES,
  basePercent,
  defenderSpot,
  hitBase,
  isAce,
  nearestSite,
  newWaves,
  packRaider,
  packWaves,
  raiderSpot,
  raidersIn,
  raidersUp,
  readRaider,
  readWaves,
  stepWaves,
} from '../waves-logic.js';
import {readFight} from '../fight-logic.js';
import {newBot, stepBot} from '../bot-logic.js';
import {forwardOf} from '../traffic-logic.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
}

// Plays with every raider shot down `life` seconds after it arrives
function play(life, onStep = () => {}) {
  const ws = newWaves();
  const up = [];
  const log = [];
  for (let s = 0; s < 60 * 60 * 10; s++) {
    while (up.length && up[0] <= s / 10) up.shift();
    const event = stepWaves(ws, 0.1, up.length, 4);
    if (event) log.push({event, wave: ws.wave});
    if (event === 'raider') up.push(s / 10 + life);
    assert.ok(up.length <= WAVES.MAX_UP);
    if (event === 'won' || event === 'lost') return {ws, log};
    onStep(ws, up.length);
  }
  assert.fail('never ended');
}

test('Every wave brings its raiders, and the last one down wins', () => {
  const {ws, log} = play(8);
  assert.equal(log.at(-1).event, 'won');
  assert.equal(ws.wave, WAVES.COUNT);
  for (let w = 1; w <= WAVES.COUNT; w++) {
    const came = log.filter((e) => e.event === 'raider' && e.wave === w);
    assert.equal(came.length, raidersIn(w, 4));
  }
  assert.equal(log.filter((e) => e.event === 'clear').length, WAVES.COUNT - 1);
});

test('Waves grow, with more defenders bringing more raiders', () => {
  for (let w = 1; w < WAVES.COUNT; w++) {
    assert.ok(raidersIn(w + 1, 4) >= raidersIn(w, 4));
    assert.ok(raidersIn(w, 4) >= raidersIn(w, 1));
    assert.ok(raidersIn(w, 1) >= 2);
    assert.ok(raidersUp(w, 4) <= WAVES.MAX_UP);
  }
  assert.ok(raidersIn(WAVES.COUNT, 4) > raidersIn(1, 4));
});

test('No aces in the first wave, some in the later ones', () => {
  for (let k = 0; k < 10; k++) assert.equal(isAce(k, 1), false);
  assert.ok(isAce(WAVES.ACE_EVERY - 1, WAVES.ACE_FROM));
  assert.equal(isAce(0, WAVES.COUNT), false);
});

test('The landmark lost ends it, and it is mended between waves', () => {
  const hit = play(30, (ws) => ws.wave >= 2 && hitBase(ws, 30));
  assert.equal(hit.log.at(-1).event, 'lost');
  assert.equal(hit.ws.hp, 0);
  const ws = {...newWaves(), wave: 1, hp: 500, breakS: 0};
  assert.equal(stepWaves(ws, 0.1, 0, 1), 'clear');
  assert.equal(ws.hp, 500 + WAVES.REPAIR);
  assert.equal(ws.breakS, WAVES.BREAK_S);
  hitBase(ws, -50);
  hitBase(ws, NaN);
  assert.equal(ws.hp, 500 + WAVES.REPAIR);
});

test('The health shown is only 0 once it is gone', () => {
  assert.equal(basePercent(WAVES.BASE_HP), 100);
  assert.equal(basePercent(1), 1);
  assert.equal(basePercent(0), 0);
});

test('Raiders arrive heading in, and defenders line up facing it', () => {
  const base = {x: 1000, z: -500};
  const faces = (spot) => {
    const f = forwardOf(spot.heading);
    const d = Math.hypot(base.x - spot.x, base.z - spot.z);
    return ((base.x - spot.x) * f.x + (base.z - spot.z) * f.z) / d;
  };
  for (let k = 0; k < 8; k++) {
    const spot = raiderSpot(base, 1.2, k, 280);
    assert.ok(faces(spot) > 0.999);
    assert.ok(
      Math.abs(Math.hypot(spot.x - base.x, spot.z - base.z) - 280 * 9) < 1
    );
  }
  const spots = [0, 1, 2, 3].map((k) => defenderSpot(base, 0.4, k, 4, 280));
  for (const s of spots) assert.ok(faces(s) > 0.97);
  for (let k = 1; k < 4; k++) {
    const gap = Math.hypot(
      spots[k].x - spots[k - 1].x,
      spots[k].z - spots[k - 1].z
    );
    assert.ok(gap > 60);
  }
});

test('The nearest place is the one defended', () => {
  const sites = [
    {name: 'a', x: 0, z: 0},
    {name: 'b', x: 900, z: 0},
  ];
  assert.equal(nearestSite(sites, 800, 10).name, 'b');
  assert.equal(nearestSite([], 0, 0), null);
});

test('What is sent reads back, and a full update fits the relay', () => {
  const ws = {...newWaves(), wave: 8, hp: 812.4, toCome: 5, breakS: 0};
  const w = packWaves(ws, 6);
  assert.deepEqual(readWaves(w), {wave: 8, hp: 813, left: 11, breakS: 0});
  assert.equal(readWaves([1, 2]), null);
  assert.equal(readWaves([1, -2, 0, 0]), null);
  const bot = {
    x: -123456.78,
    y: 1234.56,
    z: -123456.78,
    heading: -2.123456,
    pitch: -0.123456,
    bank: -0.654321,
    speed: 316.8,
  };
  const e = Array.from({length: WAVES.MAX_UP}, (_, k) =>
    packRaider(40 + k, bot, 64, k === 0)
  );
  assert.equal(readRaider(e[0]).ace, true);
  assert.equal(readRaider(e[1]).k, 41);
  assert.equal(readRaider(e[1]).x, -123456.8);
  assert.equal(readRaider([1, 2, 3]), null);
  assert.equal(readRaider(e[0].map(String)), null);
  // The starter's own update, with two bots in it
  const state = {
    p: [-123456.78, 1234.56, -123456.78],
    q: [-0.1234, -0.1234, -0.1234, -0.1234],
    v: 1.234,
    fl: 64,
  };
  const update = {
    t: 's',
    ts: 1234567890,
    ...state,
    b: [
      {k: '1', ...state},
      {k: '2', ...state},
    ],
    w,
    e,
  };
  assert.ok(JSON.stringify(update).length < 1000);
});

test('A Waves message carries the place, the side and how it ended', () => {
  const on = readFight({
    n: 1,
    active: true,
    mode: 'waves',
    plane: 'jet',
    by: 'a',
    arena: {x: 1, z: 2, r: 3},
    site: 'Lighthouse',
    side: 1.5,
    result: {won: true, wave: 3},
  });
  assert.equal(on.site, 'Lighthouse');
  assert.equal(on.side, 1.5);
  assert.equal(on.result, null);
  const over = readFight({n: 2, mode: 'waves', result: {won: true, wave: 8}});
  assert.deepEqual(over.result, {won: true, wave: 8});
  assert.equal(readFight({n: 2, result: {won: true}}).result, null);
});

test('A raider makes pass after pass, nose on the landmark', () => {
  for (const top of [280 * WAVES.RAIDER_SPEED, 440 * WAVES.RAIDER_SPEED]) {
    const strike = {x: 0, y: 100, z: 0};
    const start = raiderSpot(strike, 0.7, 1, top);
    const bot = Object.assign(newBot(1, start, 'biplane'), start, {
      y: 300,
      speed: top,
    });
    let passes = 0;
    let near = false;
    let aimed = 0;
    for (let s = 0; s < 120 * 20; s++) {
      stepBot(bot, 0.05, {
        elevationAt: () => 60,
        waterLevel: 0,
        leader: {x: 0, y: 300, z: 0, heading: 0, speed: top},
        topSpeed: top,
        fight: {targets: [], strike},
      });
      const d = Math.hypot(bot.x, bot.z);
      const f = forwardOf(bot.heading);
      if (d > 300 && d < 900 && (-bot.x * f.x - bot.z * f.z) / d > 0.99) {
        aimed++;
      }
      if (d < 450 && !near) passes++;
      near = d < 450;
      assert.ok(bot.y > 80, 'clear of the ground');
    }
    assert.ok(passes >= 4, `${passes} passes at ${top}`);
    assert.ok(aimed > 60, `${aimed} steps on target at ${top}`);
  }
});

console.log(`PASS test-waves: ${passed} checks`);
