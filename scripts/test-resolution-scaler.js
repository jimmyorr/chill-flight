#!/usr/bin/env node
/**
 * scripts/test-resolution-scaler.js
 *
 * Adaptive resolution (resolution-scaler.js) on made-up phones: sharpness is
 * only given up where it buys speed.
 */
import assert from 'node:assert/strict';
import {ResolutionScaler} from '../resolution-scaler.js';

const COOLDOWN = 60;

/** Runs `seconds` of flight; frameMs(multiplier, second) is the phone. */
function fly(frameMs, seconds, scaler = new ResolutionScaler()) {
  let resizes = 0;
  let cooldown = 0;
  const seen = [];
  for (let t = 0; t < seconds;) {
    const ms = Math.min(50, frameMs(scaler.multiplier, t));
    t += ms / 1000;
    scaler.tick();
    if (cooldown > 0) cooldown--;
    else if (scaler.update(ms)) {
      resizes++;
      cooldown = COOLDOWN;
    }
    seen.push(scaler.multiplier);
  }
  const sharp = seen.filter((m) => m === 1).length / seen.length;
  return {scaler, resizes, sharp, lowest: Math.min(...seen)};
}

function check(name, run) {
  run();
  console.log(`ok - ${name}`);
}

check('a fast phone never resizes', () => {
  assert.equal(fly(() => 16.7, 60).resizes, 0);
});

check('a phone limited by pixels settles at a lower resolution', () => {
  const {scaler, sharp} = fly((m) => 4 + 24 * m * m, 60);
  assert.equal(scaler.multiplier, 0.75);
  assert.ok(sharp < 0.1);
});

check('a very slow phone drops even past the frame time cap', () => {
  assert.equal(fly((m) => 100 * m * m, 30).scaler.multiplier, 0.75);
});

check('a phone limited by draw calls stays sharp', () => {
  // 20.2 ms sharp, 19.8 ms at the lowest: what an iPhone measured
  const {scaler, sharp, resizes} = fly((m) => 19.3 + 0.9 * m * m, 300);
  assert.equal(scaler.multiplier, 1);
  assert.ok(sharp > 0.95, `sharp for ${sharp}`);
  assert.ok(resizes <= 12, `${resizes} resizes`);
});

check('a 30 fps limit does not blur the picture', () => {
  const {scaler, sharp} = fly(() => 33.4, 300);
  assert.equal(scaler.multiplier, 1);
  assert.ok(sharp > 0.9, `sharp for ${sharp}`);
});

check('sharpness comes back at 55 fps after a slow stretch', () => {
  const {scaler} = fly((m, t) => (t < 10 ? 10 + 25 * m * m : 18.2), 120);
  assert.equal(scaler.multiplier, 1);
});

check('a phone on the edge does not keep resizing', () => {
  const {resizes} = fly((m) => Math.max(16.7, 21 * m * m), 600);
  assert.ok(resizes <= 14, `${resizes} resizes in 10 minutes`);
});

check('short slow spells do not blur a phone limited by draw calls', () => {
  // A Pixel: 1.5 s in every 8 slow while land loads in, pixels cost nothing
  const spells = (m, t) => (t % 8 < 1.5 ? 24 : 15 + 0.5 * m * m);
  const {scaler, sharp} = fly(spells, 300);
  assert.equal(scaler.multiplier, 1);
  assert.ok(sharp > 0.95, `sharp for ${sharp}`);
});

check('sharpness comes back between slow spells', () => {
  const slowStart = (m, t) => (t < 30 ? 6 + 24 * m * m : t % 8 < 1.5 ? 24 : 15);
  assert.equal(fly(slowStart, 200).scaler.multiplier, 1);
});
