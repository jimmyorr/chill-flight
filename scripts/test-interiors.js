#!/usr/bin/env node
/**
 * scripts/test-interiors.js
 *
 * Checks what you ride in or sit on, seen from its seats: no two surfaces of
 * different colors in one plane, one over the other, as they'd flicker
 * (coplanar.js).
 */
import {flickers} from './coplanar.js';
import {GONDOLA_SEATS, gondolaRoom} from '../airship-room.js';
import {BASKET_SEATS, basketModel} from '../basket-model.js';
import {FERRY_SEATS, awningLining, ferryDeck} from '../ferry-models.js';
import {LIFT_SEATS, liftRoom} from '../lift-models.js';
import {LOOKOUT, lookoutModel} from '../lookout-model.js';
import {RIDER, carriageRoom} from '../ride-models.js';

const across = {...RIDER, x: -RIDER.x};
let failed = false;
console.log('Testing the interiors for surfaces that would flicker...');
for (const [name, geometry, eyes] of [
  ["the airship's rooms", gondolaRoom(), GONDOLA_SEATS],
  ["the balloon's basket", basketModel(), BASKET_SEATS],
  ["the ferry's deck", ferryDeck(), FERRY_SEATS],
  ["the ferry's awning", awningLining(), FERRY_SEATS],
  ["the cable car's cabin", liftRoom(), LIFT_SEATS],
  ['the lookout', lookoutModel(), [LOOKOUT.EYE]],
  ["the train's dining car", carriageRoom(), [RIDER, across]],
]) {
  const found = flickers(geometry, eyes);
  console.log(`  ${found.length ? 'FAILED' : 'Passed'}: ${name}`);
  for (const {at, unit} of found.slice(0, 5)) {
    const spot = (v) => v.map((k) => k.toFixed(2)).join(', ');
    console.log(`    at ${spot(at)}, facing ${spot(unit)}`);
  }
  if (found.length) failed = true;
}
if (failed) process.exit(1);
console.log('All interior checks passed.');
