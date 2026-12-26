#!/usr/bin/env node
/**
 * scripts/test-interiors.js
 *
 * Checks what you ride in or sit on, seen from its seats: no two surfaces of
 * different colors in one plane, one over the other, as they'd flicker
 * (coplanar.js). Each is checked with whatever of its vehicle is still drawn
 * when you're aboard.
 */
import {flickers} from './coplanar.js';
import {airshipModel} from '../airship-models.js';
import {GONDOLA_SEATS, gondolaRoom} from '../airship-room.js';
import {BASKET_SEATS, basketModel} from '../basket-model.js';
import {
  FERRY_SEATS,
  awningLining,
  ferryDeck,
  ferryModel,
} from '../ferry-models.js';
import {LIFT_SEATS, liftRoom} from '../lift-models.js';
import {LOOKOUT, lookoutModel} from '../lookout-model.js';
import {RIDER, carriageRoom} from '../ride-models.js';

const ferry = ferryModel();
const airship = airshipModel();
// What's drawn of a geometry with only its first `count` corners
const first = (geometry, count) => {
  geometry.setDrawRange(0, count);
  return geometry;
};

const across = {...RIDER, x: -RIDER.x};
let failed = false;
console.log('Testing the interiors for surfaces that would flicker...');
for (const [name, geometries, eyes] of [
  [
    "the airship's rooms, in the airship",
    [
      gondolaRoom(),
      first(airship.body, airship.open.body),
      first(airship.glass, airship.open.glass),
    ],
    GONDOLA_SEATS,
  ],
  ["the balloon's basket", [basketModel()], BASKET_SEATS],
  [
    "the ferry's deck, on the ferry",
    [ferryDeck(), awningLining(), ferry.body, ferry.glass],
    FERRY_SEATS,
  ],
  ["the cable car's cabin", [liftRoom()], LIFT_SEATS],
  ['the lookout', [lookoutModel()], [LOOKOUT.EYE]],
  ["the train's dining car", [carriageRoom()], [RIDER, across]],
]) {
  const found = flickers(geometries, eyes);
  console.log(`  ${found.length ? 'FAILED' : 'Passed'}: ${name}`);
  for (const {at, unit} of found.slice(0, 5)) {
    const spot = (v) => v.map((k) => k.toFixed(2)).join(', ');
    console.log(`    at ${spot(at)}, facing ${spot(unit)}`);
  }
  if (found.length) failed = true;
}
if (failed) process.exit(1);
console.log('All interior checks passed.');
