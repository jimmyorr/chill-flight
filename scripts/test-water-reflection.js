import * as THREE from 'three';
import {
  WATER_REFL_ALT_MIN,
  WATER_REFL_TIERS,
  computePlayerWaterReflection,
  computeReflectionCamera,
  parseWaterReflParam,
  resolveWaterReflectionPlan,
  waterReflectionStrength,
} from '../water-reflection-logic.js';

let passed = 0;
let failed = 0;
function check(label, ok, detail = '') {
  if (ok) {
    console.log(`  Passed: ${label}`);
    passed++;
  } else {
    console.error(`  FAILED: ${label}${detail ? ` (${detail})` : ''}`);
    failed++;
  }
}

console.log('Testing planar water reflection logic...');

// 1. URL parameter parsing
check(
  'parseWaterReflParam handles 0/1/true/false/on/off/null cleanly',
  parseWaterReflParam(null) === null &&
    parseWaterReflParam('') === null &&
    parseWaterReflParam('0') === false &&
    parseWaterReflParam('false') === false &&
    parseWaterReflParam('off') === false &&
    parseWaterReflParam('1') === true &&
    parseWaterReflParam('true') === true &&
    parseWaterReflParam('on') === true &&
    parseWaterReflParam('maybe') === null
);

// 2. Altitude strength fade
{
  const H = 40;
  check(
    'skips reflections underwater or flush on the surface',
    waterReflectionStrength(H - 5, H, 240, 450) === 0 &&
      waterReflectionStrength(H + WATER_REFL_ALT_MIN, H, 240, 450) === 0
  );
  check(
    'full strength across low-altitude band',
    waterReflectionStrength(H + 10, H, 240, 450) === 1 &&
      waterReflectionStrength(H + 200, H, 240, 450) === 1
  );
  const midFade = waterReflectionStrength(H + 345, H, 240, 450);
  check(
    `fades smoothly toward high altitude (${midFade.toFixed(2)} halfway)`,
    midFade > 0.35 && midFade < 0.65
  );
  check(
    'zero at or above cruise cutoff',
    waterReflectionStrength(H + 450, H, 240, 450) === 0 &&
      waterReflectionStrength(H + 900, H, 240, 450) === 0
  );
}

// 3. Preset tiering, VR and URL overrides
{
  const base = {
    camY: 120,
    waterLevel: 40,
    hasVisibleWater: true,
    isVR: false,
    pixelRatioMultiplier: 1,
  };
  check(
    'low preset skips reflections by default',
    resolveWaterReflectionPlan({...base, preset: 'low'}) === null
  );
  const midPlan = resolveWaterReflectionPlan({...base, preset: 'mid'});
  check(
    'mid preset uses lightweight 0.25x terrain-only reflection tier',
    midPlan !== null &&
      midPlan.tier === WATER_REFL_TIERS.mid &&
      midPlan.tier.scale === 0.25 &&
      midPlan.tier.includeInstances === false &&
      midPlan.strength === 1
  );
  check(
    'mid keeps planar reflections when DRS hits its 0.75 floor',
    resolveWaterReflectionPlan({
      ...base,
      preset: 'mid',
      pixelRatioMultiplier: 0.75,
    }) !== null
  );
  const highPlan = resolveWaterReflectionPlan({...base, preset: 'high'});
  const ultraPlan = resolveWaterReflectionPlan({...base, preset: 'ultra'});
  check(
    'high and ultra include instanced props at 0.40x and 0.50x resolution',
    highPlan?.tier.includeInstances === true &&
      highPlan?.tier.scale === 0.4 &&
      ultraPlan?.tier.includeInstances === true &&
      ultraPlan?.tier.scale === 0.5
  );
  check(
    'VR, waterRefl=0, and dry chunks without water always skip reflections',
    resolveWaterReflectionPlan({...base, preset: 'ultra', isVR: true}) ===
      null &&
      resolveWaterReflectionPlan({
        ...base,
        preset: 'ultra',
        urlOverride: false,
      }) === null &&
      resolveWaterReflectionPlan({
        ...base,
        preset: 'ultra',
        hasVisibleWater: false,
      }) === null
  );
  const forcedLow = resolveWaterReflectionPlan({
    ...base,
    preset: 'low',
    urlOverride: true,
  });
  check(
    'waterRefl=1 overrides low preset for debugging/screenshots',
    forcedLow !== null && forcedLow.tier === WATER_REFL_TIERS.high
  );
}

// 4. Mirrored camera projective UV match & oblique near-plane clipping
//    Verified across pitched, yawed, and 30-degree banked camera orientations
{
  const H = 40;
  const poses = [
    {label: 'level pitched', pos: [0, 100, 0], rot: [-0.2, 0, 0]},
    {
      label: 'yawed + 30 deg bank',
      pos: [120, 140, -50],
      rot: [-0.18, 0.65, 0.52],
    },
  ];
  for (const reversed of [false, true]) {
    const mode = reversed ? 'reversed depth' : 'standard depth';
    for (const pose of poses) {
      const mainCam = new THREE.PerspectiveCamera(65, 16 / 9, 1, 30000);
      if (reversed) mainCam._reversedDepth = true;
      mainCam.position.fromArray(pose.pos);
      mainCam.rotation.order = 'YXZ';
      mainCam.rotation.fromArray(pose.rot);
      mainCam.updateMatrixWorld(true);
      mainCam.updateProjectionMatrix();

      const reflCam = new THREE.PerspectiveCamera();
      const reflMatrix = new THREE.Matrix4();
      computeReflectionCamera(mainCam, reflCam, reflMatrix, H);

      // Pick a point on the water surface ahead of the camera and a point above
      // water lying along the true reflected ray from the camera off that water point
      const fwd = new THREE.Vector3(0, 0, -1).transformDirection(
        mainCam.matrixWorld
      );
      const tHit = (H - mainCam.position.y) / fwd.y;
      const waterPt = mainCam.position.clone().addScaledVector(fwd, tHit);
      const reflRay = new THREE.Vector3(fwd.x, -fwd.y, fwd.z);
      const abovePt = waterPt.clone().addScaledVector(reflRay, 250);
      const underPt = waterPt.clone().add(new THREE.Vector3(0, -25, 0));

      const wClip = waterPt.clone().applyMatrix4(reflMatrix);
      const aClip = abovePt.clone().applyMatrix4(reflMatrix);
      const uvErr = Math.hypot(wClip.x - aClip.x, wClip.y - aClip.y);

      const aOblique = abovePt
        .clone()
        .applyMatrix4(reflCam.matrixWorldInverse)
        .applyMatrix4(reflCam.projectionMatrix);
      const uOblique = underPt
        .clone()
        .applyMatrix4(reflCam.matrixWorldInverse)
        .applyMatrix4(reflCam.projectionMatrix);

      check(
        `${pose.label} (${mode}): water point and reflected peak project to identical UV`,
        uvErr < 1e-4 && reflCam.reversedDepth === reversed,
        `uvErr=${uvErr.toExponential(2)} reflReversed=${reflCam.reversedDepth}`
      );
      const obliqueOk = reversed
        ? aOblique.z > 0 && aOblique.z < 1 && uOblique.z > 1
        : aOblique.z > -1 && aOblique.z < 1 && uOblique.z < -1;
      check(
        `${pose.label} (${mode}): oblique near plane keeps above-water peaks and clips underwater terrain`,
        obliqueOk,
        `aboveZ=${aOblique.z.toFixed(3)} underZ=${uOblique.z.toFixed(3)}`
      );
    }
  }
}

// 5. Player vehicle near-water calm, speed-based wake fade, and high-speed handoff
{
  const H = 40;
  const parked = computePlayerWaterReflection({
    isOnWater: true,
    planeY: H + 4.8,
    waterLevel: H,
    speedKts: 0,
  });
  check(
    'parked on water calms ripples strongly around the vehicle without hiding it',
    parked.calmAmt > 0.85 && parked.wakeFade === 0 && !parked.hidePlayer,
    `calm=${parked.calmAmt.toFixed(2)} wake=${parked.wakeFade.toFixed(2)}`
  );

  const midAccel = computePlayerWaterReflection({
    isOnWater: true,
    planeY: H + 2.0,
    waterLevel: H,
    speedKts: 23,
    isBuggy: true,
  });
  check(
    'accelerating on water dissolves reflection smoothly into the wake before hiding planeGroup',
    midAccel.wakeFade > 0.35 &&
      midAccel.wakeFade < 0.65 &&
      !midAccel.hidePlayer,
    `wake=${midAccel.wakeFade.toFixed(2)} hide=${midAccel.hidePlayer}`
  );

  const handoff = computePlayerWaterReflection({
    isOnWater: true,
    planeY: H + 2.0,
    waterLevel: H,
    speedKts: 36,
    isBuggy: true,
  });
  check(
    'at handoff speed (36 kts) wake fade reaches 1.0 right as planeGroup hides (zero pop)',
    handoff.wakeFade >= 0.99 && handoff.hidePlayer === true,
    `wake=${handoff.wakeFade.toFixed(2)} hide=${handoff.hidePlayer}`
  );

  const fastRun = computePlayerWaterReflection({
    isOnWater: true,
    planeY: H + 4.8,
    waterLevel: H,
    speedKts: 90,
  });
  check(
    'at high water speed planeGroup stays hidden and wake mask relaxes to preserve nearby mountain reflections',
    fastRun.hidePlayer === true &&
      fastRun.wakeFade > 0.25 &&
      fastRun.wakeFade < 0.45,
    `wake=${fastRun.wakeFade.toFixed(2)} hide=${fastRun.hidePlayer}`
  );

  const lowPass = computePlayerWaterReflection({
    isOnWater: false,
    planeY: H + 25,
    waterLevel: H,
    speedKts: 120,
  });
  check(
    'airborne low overflight preserves full vehicle reflection with zero wake fade',
    lowPass.wakeFade === 0 && !lowPass.hidePlayer && lowPass.calmAmt === 0,
    `calm=${lowPass.calmAmt.toFixed(2)} wake=${lowPass.wakeFade.toFixed(2)}`
  );

  const coastalRoad = computePlayerWaterReflection({
    isOnWater: false,
    isOnGround: true,
    planeY: H + 2.5,
    waterLevel: H,
    speedKts: 100,
    isBuggy: true,
  });
  check(
    'driving fast on a dry coastal road near water leaves reflections untouched',
    coastalRoad.calmAmt === 0 &&
      coastalRoad.wakeFade === 0 &&
      !coastalRoad.hidePlayer
  );
}

console.log(`Water reflection tests: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
