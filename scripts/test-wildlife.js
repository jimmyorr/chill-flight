#!/usr/bin/env node
/**
 * scripts/test-wildlife.js
 *
 * Deterministic kinematic tests & audit summary for Chill Flight's ocean
 * wildlife animations (wildlife-logic.js: humpback whale sightings and
 * bottlenose dolphin pod leaps/weaves).
 */
import {auditDolphinPodCycle, auditWhaleCycle} from '../src/anim-audit-core.js';

console.log('Testing ocean wildlife kinematics (whales & dolphins)...');

let failed = false;
function check(name, cond, detail = '') {
  if (cond) {
    console.log(`  Passed: ${name}`);
  } else {
    console.error(`  FAIL: ${name}${detail ? ` (${detail})` : ''}`);
    failed = true;
  }
}

const whale = auditWhaleCycle(40);
check(
  'Whale sighting produces finite poses with smooth pitch and vertical motion',
  whale.nanCount === 0 && whale.maxPitchRateDeg < 40 && whale.maxVertSpeed < 16,
  `maxPitchRate=${whale.maxPitchRateDeg.toFixed(1)} deg/s, maxVy=${whale.maxVertSpeed.toFixed(1)} u/s`
);
check(
  'Whale arches fluke cleanly above water and triggers tail splash on re-entry',
  whale.peakFlukeAboveWater > 6 &&
    whale.flukeCrossedDown &&
    whale.flukeSplashAt > 7.5 &&
    whale.flukeSplashAt < 10.8,
  `peakFluke=+${whale.peakFlukeAboveWater.toFixed(1)} u, splashAt=${whale.flukeSplashAt.toFixed(2)}s`
);

const pod = auditDolphinPodCycle(40);
check(
  'Dolphin pod leaps smoothly with zero +/-59 deg single-frame pitch snaps',
  pod.nanCount === 0 && pod.maxPitchRateDeg < 420 && pod.maxVertJump < 0.85,
  `maxPitchRate=${pod.maxPitchRateDeg.toFixed(1)} deg/s, maxVertJump=${pod.maxVertJump.toFixed(2)} u/f`
);
check(
  'Dolphins breach clear of water and trigger splashes strictly at surface crossing',
  pod.peakLeapAboveWater > 2.5 &&
    pod.totalSplashes >= 10 &&
    pod.underwaterSplashes === 0,
  `peak=+${pod.peakLeapAboveWater.toFixed(1)} u, splashes=${pod.totalSplashes}, underwater=${pod.underwaterSplashes}`
);

if (failed) {
  console.error('\nOcean wildlife tests failed!');
  process.exit(1);
}
console.log('\nAll ocean wildlife kinematic tests passed!');
