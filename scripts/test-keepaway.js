#!/usr/bin/env node
/**
 * scripts/test-keepaway.js
 *
 * Deterministic tests for keepaway (keepaway-logic.js): who has the star,
 * where it's left, what's sent, and what the bots do about it.
 */
import assert from 'node:assert/strict';
import {
  KEEPAWAY,
  botOrder,
  dropStar,
  isNewerStar,
  newStar,
  packStar,
  readStar,
  takeStar,
} from '../keepaway-logic.js';
import {readFight} from '../fight-logic.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ok ${name}`);
}

const arena = {x: 1000, z: -500, r: 2000};
const flat = () => 100;
const hanging = newStar({x: 1000, y: 700, z: -500});

test('every change of hands is a newer star', () => {
  const held = takeStar(hanging, 'b');
  assert.equal(held.by, 'b');
  assert.ok(isNewerStar(held, hanging));
  assert.ok(!isNewerStar(hanging, held));
  const dropped = dropStar(held, {x: 1200, y: 600, z: 0}, arena, flat);
  assert.equal(dropped.by, '');
  assert.ok(isNewerStar(dropped, held));
  assert.ok(!isNewerStar(held, held));
});

test('two taking it at once end up the same everywhere', () => {
  const a = takeStar(hanging, 'a');
  const b = takeStar(hanging, 'b');
  const settle = (first, second) =>
    isNewerStar(second, first) ? second : first;
  assert.equal(settle(a, b).by, 'a');
  assert.equal(settle(b, a).by, 'a');
  // Taken beats dropped at the same version
  const free = {...a, by: ''};
  assert.equal(settle(free, b).by, 'b');
  assert.equal(settle(b, free).by, 'b');
});

test('it hangs where its holder went down', () => {
  const held = takeStar(hanging, 'a');
  const at = {x: 1500, y: 640, z: -200};
  const {x, y, z} = dropStar(held, at, arena, flat);
  assert.deepEqual({x, y, z}, at);
});

test('clear of the ground, and inside the arena', () => {
  const held = takeStar(hanging, 'a');
  const low = dropStar(held, {x: 1500, y: 90, z: -200}, arena, flat);
  assert.equal(low.y, 100 + KEEPAWAY.CLEAR);
  const far = dropStar(held, {x: 9000, y: 600, z: -500}, arena, flat);
  assert.ok(Math.abs(far.x - (1000 + 2000 * KEEPAWAY.WITHIN)) < 1e-6);
  assert.equal(far.z, -500);
});

test('it reads back as it was sent, and nonsense is refused', () => {
  const held = takeStar(hanging, 'a~1');
  const sent = JSON.parse(JSON.stringify(packStar(held)));
  assert.deepEqual(readStar(sent), held);
  for (const bad of [
    null,
    {},
    {...sent, v: -1},
    {...sent, v: 1.5},
    {...sent, by: 7},
    {...sent, p: [1, 2]},
    {...sent, p: [1, 2, null]},
  ]) {
    assert.equal(readStar(bad), null);
  }
});

test('whoever joins partway gets it with the game', () => {
  const msg = {
    active: true,
    mode: 'keepaway',
    plane: 'biplane',
    n: 3,
    by: 'a',
    arena,
    go: -4000,
    kills: {a: 12},
    star: packStar(takeStar(hanging, 'a')),
  };
  const read = readFight(JSON.parse(JSON.stringify(msg)));
  assert.equal(read.mode, 'keepaway');
  assert.equal(read.star.by, 'a');
  assert.equal(read.kills.a, 12);
});

test('bots fetch it, chase whoever has it, and run with it', () => {
  const spots = [
    {id: 'a', x: 900, y: 700, z: 0},
    {id: 'b', x: 1100, y: 700, z: 0},
    {id: 'c', x: 2500, y: 700, z: 0},
  ];
  const b = spots[1];
  assert.ok(botOrder('b', b, hanging, spots, arena).fetch);
  const theirs = takeStar(hanging, 'c');
  assert.equal(botOrder('b', b, theirs, spots, arena).chase.id, 'c');
  const mine = takeStar(hanging, 'b');
  assert.equal(botOrder('b', b, mine, spots, arena).run.id, 'a');
  // Too far out: back to the middle first
  const out = {...b, x: arena.x + arena.r + 100};
  assert.equal(botOrder('b', out, mine, spots, arena).run, null);
  // Whoever has it is down or away: nobody to shoot, nothing to fetch
  const gone = botOrder('b', b, takeStar(hanging, 'z'), spots, arena);
  assert.ok(!gone.fetch && !gone.chase);
});

console.log(`PASS test-keepaway (${passed} checks)`);
