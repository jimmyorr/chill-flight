#!/usr/bin/env node
/**
 * scripts/test-perf-test.js
 *
 * The phone speed test's order and sums (perf-test-logic.js) on a made-up
 * phone that slows down as it warms up.
 */
import assert from 'node:assert/strict';
import {summarizeRuns, testOrder} from '../perf-test-logic.js';

const ids = ['a', 'b', 'c'];
const order = testOrder(ids);
assert.equal(order.length, 13);
order.forEach((id, i) => assert.equal(id === 'on', i % 2 === 0));
for (const id of ids) assert.equal(order.filter((x) => x === id).length, 2);
console.log('ok - each setting runs twice, with everything on around it');

const SAVES = {on: 0, a: 0, b: 3, c: -1};
const runs = order.map((id, i) => ({id, ms: 18 + i * 0.2 - SAVES[id], cpu: 4}));
const result = summarizeRuns(runs);
for (const {id, saved} of result.settings) {
  assert.ok(Math.abs(saved - SAVES[id]) < 1e-9, `${id} saved ${saved}`);
}
assert.ok(result.last - result.first > 2, 'the warming up shows');
assert.ok(result.noise < 0.3);
console.log('ok - warming up does not pass for a saving');
