#!/usr/bin/env node
/**
 * scripts/test-perf-test.js
 *
 * The phone speed test's order and sums (perf-test-logic.js) on a made-up
 * phone that slows down by more than half, in jumps, as a real one did.
 */
import assert from 'node:assert/strict';
import {
  EVERYTHING_ON,
  seededRandom,
  shuffledRound,
  summarizeRounds,
} from '../perf-test-logic.js';

const SAVES = {small: 0.05, big: 0.2, none: 0, worse: -0.06};
const ids = Object.keys(SAVES);
const random = seededRandom(1);

const firsts = new Set();
for (let i = 0; i < 60; i++) {
  const round = shuffledRound(ids, random);
  assert.deepEqual([...round].sort(), [EVERYTHING_ON, ...ids].sort());
  firsts.add(round[0]);
}
assert.equal(firsts.size, ids.length + 1);
console.log('ok - every round has each setting once, in changing order');

// 24 ms a frame at first, 62 ms at the end, in four jumps, 4% jitter
const rounds = [];
const ROUNDS = 24;
let burst = 0;
for (let r = 0; r < ROUNDS; r++) {
  const round = new Map();
  for (const id of shuffledRound(ids, random)) {
    const heat = Math.floor((burst++ / (ROUNDS * (ids.length + 1))) * 5) / 4;
    const ms = 24 + 38 * heat;
    const jitter = 1 + (random() - 0.5) * 0.08;
    round.set(id, ms * (1 - (SAVES[id] ?? 0)) * jitter);
  }
  rounds.push(round);
}
const result = summarizeRounds(rounds, ids);
const by = Object.fromEntries(result.settings.map((s) => [s.id, s]));
assert.ok(result.last > result.first * 2, 'the slowing down shows');
assert.ok(by.big.saved > 6 && by.big.saved - by.big.error > 3);
assert.ok(by.small.saved - by.small.error > 0, 'a 5% saving stands out');
assert.ok(by.worse.saved + by.worse.error < 0, 'so does a 6% cost');
assert.ok(Math.abs(by.none.saved) <= by.none.error + 0.3, 'nothing is nothing');
console.log('ok - small savings show on a phone that slows by half');
