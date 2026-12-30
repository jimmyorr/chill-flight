#!/usr/bin/env node
/**
 * scripts/test-glider.js
 *
 * Deterministic pure-Node verification of hang-gliding physics (glider-logic.js)
 * and sculpted 3D models (glider-models.js) across all three giant mountains:
 *  - Brisk cliff launch run transitions smoothly into gliding off every peak
 *  - Steering left/right banks cleanly and turns the expected direction
 *  - Diving builds speed and steeper sink; flaring slows speed and minimizes sink
 *  - Thermals lift the glider smoothly and stay capped beneath the cloud deck
 *  - Ridge lift activates gently near steep mountain walls
 *  - Cliff-wall cushion prevents crashes when steering straight toward sheer rock
 *  - Marine ground-effect water skim prevents splashdown over Stepped Rock's bay
 *  - Soft dry-land flare completes touchdown cleanly with zero failure states
 *  - Frame-rate independence (60 fps vs 20 fps)
 *  - All 8 plane liveries and all 3 mountain launch decks/thermals build valid geometry
 */
import * as THREE from 'three';
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {skierOutfit} from '../ski-models.js';
import {
  GLIDE,
  HAWKS,
  bumpGlider,
  gliderThermals,
  hawkHeight,
  hawkPose,
  landingResult,
  newGlider,
  ridgeLiftAt,
  stepGlider,
  thermalLiftAt,
} from '../glider-logic.js';
import {
  WING_KEEL_UNDER_Y,
  buildGliderPreview,
  chooseRestSpot,
  gliderParts,
  gliderWingModel,
  landingCircleModel,
  launchDeckModel,
  poseGliderPilot,
  thermalRibbonGeometry,
  windsockConeModel,
} from '../glider-models.js';

ChillFlightLogic.WORLD_SEED = 20260101;
simplex.seed(20260101);
ChillFlightLogic.setRoadNoise(simplex);

const CONSTANTS = {WATER_LEVEL: 40, MOUNTAIN_LEVEL: 180};
const ground = (x, z) =>
  ChillFlightLogic.getElevation(x, z, simplex, CONSTANTS);

let failed = false;
function check(ok, what, detail = '') {
  if (ok) {
    console.log(`  Passed: ${what}`);
  } else {
    console.error(`  FAILED: ${what}${detail ? ` (${detail})` : ''}`);
    failed = true;
  }
}

console.log('Testing hang gliding physics and models...');

const giants = ChillFlightLogic.worldGiants();
check(giants.length === 3, 'all 3 giant mountains available for hang gliding');

// 1. Launch, hands-off glide, and thermals on every giant mountain
for (const giant of giants) {
  const thermals = gliderThermals(giant, ground, 40);
  check(
    thermals.length === 6 &&
      thermals.every(
        (th) => Number.isFinite(th.x) && th.topY <= GLIDE.CEILING_MAX
      ),
    `${giant.NAME}: 6 deterministic thermal columns generated beneath cloud deck`
  );
  // (coming in to land shouldn't take you into one)
  const land = ChillFlightLogic.giantLanding(giant);
  const gap = Math.min(
    ...thermals.map(
      (th) => Math.hypot(th.x - land.x, th.z - land.z) - th.radius
    )
  );
  check(
    gap > 600,
    `${giant.NAME}: the air round the landing circle is clear of thermals (${Math.round(gap)} m)`
  );

  const g = newGlider(giant, ground, thermals);
  check(
    g.phase === 'run' && g.y > 2500,
    `${giant.NAME}: spawns on high launch deck (${Math.round(g.y)} m)`
  );

  let launched = false;
  for (let i = 0; i < 180; i++) {
    stepGlider(
      g,
      1 / 60,
      {steer: 0, dive: 0, flare: 0},
      giant,
      ground,
      thermals
    );
    if (g.justLaunched) launched = true;
  }
  check(
    launched && g.phase === 'glide' && g.agl > 400,
    `${giant.NAME}: cliff launch transitions into open-air soaring (agl=${Math.round(g.agl)} m, speed=${Math.round(g.speed)})`
  );
}

// 2. Steering sign, banking, diving vs flaring
const crest = giants[0];
const crestThermals = gliderThermals(crest, ground, 40);
const launchGlider = () => {
  const g = newGlider(crest, ground, crestThermals);
  for (let i = 0; i < 150; i++) {
    stepGlider(
      g,
      1 / 60,
      {steer: 0, dive: 0, flare: 0},
      crest,
      ground,
      crestThermals
    );
  }
  return g;
};

const gLeft = launchGlider();
const yaw0 = gLeft.yaw;
for (let i = 0; i < 120; i++) {
  stepGlider(
    gLeft,
    1 / 60,
    {steer: 1, dive: 0, flare: 0},
    crest,
    ground,
    crestThermals
  );
}
const leftDelta = Math.atan2(
  Math.sin(gLeft.yaw - yaw0),
  Math.cos(gLeft.yaw - yaw0)
);
check(
  leftDelta > 0.45 && gLeft.bank > 0.35,
  `steering left banks left and increases yaw cleanly (dYaw=${leftDelta.toFixed(2)}, bank=${gLeft.bank.toFixed(2)})`
);

const gRight = launchGlider();
for (let i = 0; i < 120; i++) {
  stepGlider(
    gRight,
    1 / 60,
    {steer: -1, dive: 0, flare: 0},
    crest,
    ground,
    crestThermals
  );
}
const rightDelta = Math.atan2(
  Math.sin(gRight.yaw - yaw0),
  Math.cos(gRight.yaw - yaw0)
);
check(
  rightDelta < -0.45 && gRight.bank < -0.35,
  `steering right banks right and decreases yaw cleanly (dYaw=${rightDelta.toFixed(2)}, bank=${gRight.bank.toFixed(2)})`
);

const gDive = launchGlider();
const gFlare = launchGlider();
for (let i = 0; i < 180; i++) {
  stepGlider(gDive, 1 / 60, {steer: 0, dive: 1, flare: 0}, crest, ground, []);
  stepGlider(gFlare, 1 / 60, {steer: 0, dive: 0, flare: 1}, crest, ground, []);
}
check(
  gDive.speed > 135 && gFlare.speed < 66 && gFlare.y > gDive.y + 80,
  `dive accelerates & descends faster (${Math.round(gDive.speed)} u/s) while flare slows & floats (${Math.round(gFlare.speed)} u/s, +${Math.round(gFlare.y - gDive.y)} m higher)`
);

// 3. Thermal climb & ceiling cap
const th = crestThermals[2];
const gThermal = launchGlider();
gThermal.x = th.x;
gThermal.z = th.z;
gThermal.y = 1400;
const startThY = gThermal.y;
let sawThermalEvent = false;
for (let i = 0; i < 240; i++) {
  // Circle tightly inside the thermal with gentle flare to climb
  stepGlider(
    gThermal,
    1 / 60,
    {steer: 0.75, dive: 0, flare: 0.85},
    crest,
    ground,
    crestThermals
  );
  if (gThermal.justEnteredThermal) sawThermalEvent = true;
}
check(
  sawThermalEvent &&
    gThermal.y > startThY + 25 &&
    gThermal.y <= GLIDE.CEILING_MAX + 5,
  `riding a thermal lifts the glider cleanly beneath the cloud deck (${Math.round(startThY)} -> ${Math.round(gThermal.y)} m)`
);

const atCap = thermalLiftAt(th.x, GLIDE.CEILING_MAX + 150, th.z, crestThermals);
check(
  atCap.strength === 0,
  'thermal updraft fades cleanly to zero above cloud ceiling'
);

// Keeping the wing over to one side in a thermal is enough to climb: no
// pulling back needed
const gCircle = launchGlider();
gCircle.x = th.x + 60;
gCircle.z = th.z;
gCircle.y = 1000;
for (let i = 0; i < 60 * 40; i++) {
  stepGlider(gCircle, 1 / 60, {steer: 1}, crest, ground, crestThermals);
}
check(
  gCircle.y > 1200,
  `just circling in a thermal climbs (1000 -> ${Math.round(gCircle.y)} m in 40 s)`
);

// Speed from a dive swoops the wing back up, but never earns height for free
const still = () => 0;
const heightAfter = (seconds, input) => {
  const g = launchGlider();
  g.y = 2600;
  let vy = -Infinity;
  for (let i = 0; i < seconds * 60; i++) {
    stepGlider(g, 1 / 60, input(i / 60), crest, still, []);
    vy = Math.max(vy, g.vy);
  }
  return {y: g.y, vy};
};
const swooped = heightAfter(5, (s) => (s < 2 ? {dive: 1} : {flare: 1}));
check(
  swooped.vy > 20,
  `pulling back out of a dive swoops up (${swooped.vy.toFixed(0)} u/s)`
);
const steady = heightAfter(24, () => ({flare: 1}));
for (const every of [1, 2, 4]) {
  const pumped = heightAfter(24, (s) =>
    s % every < every / 2 ? {dive: 1} : {flare: 1}
  );
  check(
    pumped.y < steady.y,
    `diving and pulling back every ${every} s gains no height (${Math.round(steady.y - pumped.y)} m lower than floating)`
  );
}

// Hawks circle inside the lift, facing the way they fly, and follow you
let hawksOk = true;
for (const column of crestThermals) {
  for (let i = 0; i < HAWKS; i++) {
    const a = hawkPose(column, i, 1500, 20, {});
    const b = hawkPose(column, i, 1500, 20.05, {});
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const ahead =
      (-Math.sin(a.yaw) * (b.x - a.x) - Math.cos(a.yaw) * (b.z - a.z)) / d;
    const out = Math.hypot(a.x - column.x, a.z - column.z);
    // (the wing on the inside of the turn is the low one)
    const rightX = Math.cos(a.yaw);
    const rightZ = -Math.sin(a.yaw);
    const inside = rightX * (column.x - a.x) + rightZ * (column.z - a.z);
    if (ahead < 0.99 || out > column.radius * 0.65) {
      hawksOk = false;
    }
    if (inside > 0 !== a.bank < 0) hawksOk = false;
  }
}
let hawksAt = hawkHeight(th, null, 1500);
for (let i = 0; i < 1200; i++) hawksAt = hawkHeight(th, hawksAt, 2000, 1 / 60);
check(
  hawksOk && Math.abs(hawksAt - 2022) < 5,
  'hawks circle inside each thermal, banked into the turn, and keep to your height'
);

// 4. Ridge lift beside steep terrain
const ridgeWall = (x) => (x > 0 ? x * 0.95 : 100);
const rl = ridgeLiftAt(100, 195, 0, ridgeWall);
check(
  rl > 3,
  `steep mountain slope generates gentle ridge lift (${rl.toFixed(1)} u/s)`
);

// 5. Cliff-wall safety cushion (steering directly into a vertical wall)
const steepWall = (x, z) => (z > 400 ? 120 + (z - 400) * 1.4 : 120);
const gWall = launchGlider();
gWall.x = 0;
gWall.z = 320;
gWall.y = 260;
gWall.yaw = 0; // straight +Z into the wall
let minWallClear = Infinity;
let cushioned = false;
for (let i = 0; i < 180; i++) {
  stepGlider(
    gWall,
    1 / 60,
    {steer: 0, dive: 0, flare: 0},
    crest,
    steepWall,
    []
  );
  const clear = gWall.y - steepWall(gWall.x, gWall.z);
  if (clear < minWallClear) minWallClear = clear;
  if (gWall.cushioned > 0.1) cushioned = true;
}
check(
  cushioned && minWallClear > 0 && gWall.phase === 'glide',
  `cliff-wall cushion deflects smoothly away from sheer rock (min clearance ${minWallClear.toFixed(1)} m)`
);

// 6. Soft water splashdown over open cyan sea (Stepped Rock)
const jade = giants[2];
const openSea = () => 10; // below WATER_LEVEL = 40
const gSea = launchGlider();
gSea.x = 0;
gSea.z = 0;
gSea.y = 85;
let skimmed = false;
let splashed = false;
for (let i = 0; i < 600 && !gSea.done; i++) {
  stepGlider(
    gSea,
    1 / 60,
    {steer: 0, dive: 0.4, flare: 0},
    jade,
    openSea,
    [],
    40
  );
  if (gSea.waterSkim > 0.2) skimmed = true;
  if (gSea.justTouchdown) splashed = true;
}
for (let i = 0; i < 120; i++) {
  stepGlider(
    gSea,
    1 / 60,
    {steer: 0, dive: 0, flare: 0},
    jade,
    openSea,
    [],
    40
  );
}
check(
  skimmed &&
    splashed &&
    gSea.done &&
    gSea.onWater &&
    gSea.phase === 'landed' &&
    gSea.y === 40 &&
    gSea.runAmp < 0.02 &&
    gSea.restBlend > 0.95,
  `glider skims and splashes down smoothly onto open water and settles into floating rest (y=${gSea.y.toFixed(1)} m, restBlend=${gSea.restBlend.toFixed(2)})`
);

// 7. Soft valley touchdown & flare completion
const flatValley = () => 112;
const gLand = launchGlider();
gLand.y = 240;
let touched = false;
for (let i = 0; i < 900 && !gLand.done; i++) {
  stepGlider(
    gLand,
    1 / 60,
    {steer: 0, dive: 0.3, flare: 0},
    crest,
    flatValley,
    [],
    40
  );
  if (gLand.justTouchdown) touched = true;
}
check(
  touched && gLand.done && gLand.phase === 'landed' && gLand.speed === 0,
  `glider flares and touches down smoothly to a stop on dry valley ground (t=${gLand.time.toFixed(1)}s)`
);

// The landing circle and how a glide ended
const landedAt = (off) =>
  landingResult({
    x: gLand.landing.x + off,
    z: gLand.landing.z,
    landing: gLand.landing,
    glideTime: 65,
  }).kind;
check(
  [0, 60, 400, 5000].map(landedAt).join() === 'middle,circle,near,far',
  'a landing counts as in the middle, in the circle, near it or far away'
);
for (const seed of [20260101, 20260704, 20261229]) {
  ChillFlightLogic.WORLD_SEED = seed;
  for (const giant of ChillFlightLogic.worldGiants()) {
    const {x, z} = ChillFlightLogic.giantLanding(giant);
    const heights = [];
    for (let a = 0; a < 6.28; a += 0.4) {
      for (const r of [0, 40, 95]) {
        heights.push(ground(x + Math.cos(a) * r, z + Math.sin(a) * r));
      }
    }
    const rough = Math.max(...heights) - Math.min(...heights);
    check(
      rough < 0.2 && heights[0] > 60,
      `${giant.NAME} (${seed}): the landing circle lies on flat, dry ground`
    );
  }
}
ChillFlightLogic.WORLD_SEED = 20260101;

// 8. Frame-rate independence (60 fps vs 20 fps)
const g60 = newGlider(crest, ground, crestThermals);
const g20 = newGlider(crest, ground, crestThermals);
for (let i = 0; i < 300; i++) {
  stepGlider(
    g60,
    1 / 60,
    {steer: 0.35, dive: 0.2, flare: 0},
    crest,
    ground,
    crestThermals
  );
}
for (let i = 0; i < 100; i++) {
  stepGlider(
    g20,
    1 / 20,
    {steer: 0.35, dive: 0.2, flare: 0},
    crest,
    ground,
    crestThermals
  );
}
const posDiff = Math.hypot(g60.x - g20.x, g60.y - g20.y, g60.z - g20.z);
check(
  posDiff < 1.5,
  `frame-rate independent flight across 60 fps and 20 fps (diff=${posDiff.toFixed(2)} u)`
);

// 9. Sculpted 3D models & all 8 plane liveries
const mat = new THREE.MeshBasicMaterial({vertexColors: true});
const liveries = [
  'red',
  'blue',
  'yellow',
  'green',
  'white',
  'orange',
  'purple',
  'black',
];
let modelsValid = true;
for (const liv of liveries) {
  const geo = gliderWingModel(skierOutfit(liv));
  const pos = geo.attributes.position.array;
  if (!pos.length || pos.some((v) => !Number.isFinite(v))) modelsValid = false;
  geo.dispose();
}
const preview = buildGliderPreview(mat, 'red');
if (preview.children.length !== Object.keys(gliderParts()).length)
  modelsValid = false;
for (const style of ['crest', 'prism', 'basalt']) {
  for (const geo of [
    launchDeckModel(style),
    landingCircleModel(style),
    windsockConeModel(style),
    thermalRibbonGeometry(style),
  ]) {
    const pos = geo.attributes.position.array;
    if (!pos.length || pos.some((v) => !Number.isFinite(v)))
      modelsValid = false;
    geo.dispose();
  }
}
check(
  modelsValid,
  'all 8 livery wing variants, preview rig, 3 launch decks, windsocks, and thermal ribbons build clean finite geometry'
);

// 10. Helmet clearance below wing canopy across every pose (launch run, prone
// flight, dive, flare, and standing rest)
const dummyGeo = new THREE.BufferGeometry();
const poseParts = {
  wing: new THREE.InstancedMesh(dummyGeo, mat, 1),
  body: new THREE.InstancedMesh(dummyGeo, mat, 1),
  head: new THREE.InstancedMesh(dummyGeo, mat, 1),
  hips: new THREE.InstancedMesh(dummyGeo, mat, 1),
  boots: new THREE.InstancedMesh(dummyGeo, mat, 2),
  limbs: new THREE.InstancedMesh(dummyGeo, mat, 12),
};
const idMat = new THREE.Matrix4();
const headMat = new THREE.Matrix4();
const crown = new THREE.Vector3();
let maxHelmetY = -Infinity;
const testPoses = [
  {airBlend: 0, landPrep: 1, stride: 0},
  {airBlend: 0, landPrep: 1, stride: Math.PI / 2},
  {airBlend: 0.35, landPrep: 0.65, stride: 1.2},
  {airBlend: 1, landPrep: 0, steer: 0, dive: 0, flare: 0},
  {airBlend: 1, landPrep: 0, steer: 1, dive: 1, flare: 0},
  {airBlend: 1, landPrep: 0, steer: -1, dive: 0, flare: 1},
  {airBlend: 0.5, landPrep: 0.5, steer: 0, dive: 0, flare: 1},
];
for (const p of testPoses) {
  poseGliderPilot(poseParts, idMat, p);
  poseParts.head.getMatrixAt(0, headMat);
  // skierHead crown sits at local (0, 1.26, -0.04)
  crown.set(0, 1.26, -0.04).applyMatrix4(headMat);
  if (crown.y > maxHelmetY) maxHelmetY = crown.y;
}
check(
  maxHelmetY <= WING_KEEL_UNDER_Y - 0.35,
  `pilot helmet stays clear below wing canopy in every pose (max crown y=${maxHelmetY.toFixed(2)} < wing under ${WING_KEEL_UNDER_Y})`
);

// 11. Ending rest stance: stride decays to 0, wing parks gently on its base bar,
// and pilot stands tall and grounded beside the wing
for (let i = 0; i < 120; i++) {
  stepGlider(
    gLand,
    1 / 60,
    {steer: 0, dive: 0, flare: 0},
    crest,
    flatValley,
    [],
    40
  );
}
check(
  gLand.runAmp < 0.02 && gLand.restBlend > 0.95,
  `landed state settles cleanly into rest stance (runAmp=${gLand.runAmp.toFixed(3)}, restBlend=${gLand.restBlend.toFixed(2)})`
);
poseGliderPilot(poseParts, idMat, {
  airBlend: 0,
  landPrep: 1,
  runAmp: 0,
  restBlend: 1,
  stride: 1.5,
});
const wingMat = new THREE.Matrix4();
const bodyMat = new THREE.Matrix4();
const bootMat = new THREE.Matrix4();
poseParts.wing.getMatrixAt(0, wingMat);
poseParts.body.getMatrixAt(0, bodyMat);
poseParts.boots.getMatrixAt(0, bootMat);
const baseBarPos = new THREE.Vector3(0, 2.55, 1.55).applyMatrix4(wingMat);
const rearTipPos = new THREE.Vector3(9.45, 5.9, -3.58).applyMatrix4(wingMat);
const hipPos = new THREE.Vector3().setFromMatrixPosition(bodyMat);
const bootPos = new THREE.Vector3(0, 0.33, 0).applyMatrix4(bootMat); // (its sole)
check(
  baseBarPos.y >= 0 &&
    baseBarPos.y <= 0.35 &&
    rearTipPos.y >= 0 &&
    rearTipPos.y <= 0.45 &&
    hipPos.y >= 3.2 &&
    bootPos.y >= 0 &&
    bootPos.y <= 0.35 &&
    Math.hypot(hipPos.x, hipPos.z) > 4.5,
  `parked wing rests in 3-point contact (bar y=${baseBarPos.y.toFixed(2)}, tip y=${rearTipPos.y.toFixed(2)}) and pilot stands tall beside it (hip y=${hipPos.y.toFixed(2)}, boot y=${bootPos.y.toFixed(2)})`
);

let allClear = true;
const spot = {x: 0, z: 0, yaw: 0};
for (let k = 0; k < 8; k++) {
  const rel = (k / 8) * Math.PI * 2 - Math.PI;
  chooseRestSpot(rel, spot);
  const towardCam = spot.x * -Math.sin(rel) + spot.z * -Math.cos(rel);
  if (towardCam <= 2.0) allClear = false;
}
check(
  allClear,
  'rest-spot selector places standing pilot cleanly on camera side of wing for all 360-degree landing headings'
);

// 12. Water-rest pose: sail floats cleanly on the waves and pilot head stays well above water
poseGliderPilot(poseParts, idMat, {
  airBlend: 0,
  landPrep: 1,
  runAmp: 0,
  restBlend: 1,
  onWater: true,
});
poseParts.wing.getMatrixAt(0, wingMat);
poseParts.head.getMatrixAt(0, headMat);
const floatSailPos = new THREE.Vector3(0, 6.81, 1.35).applyMatrix4(wingMat);
const floatCrownPos = new THREE.Vector3(0, 1.26, -0.04).applyMatrix4(headMat);
check(
  floatSailPos.y >= 0.3 &&
    floatSailPos.y <= 1.4 &&
    floatCrownPos.y >= 1.9 &&
    Math.hypot(floatCrownPos.x, floatCrownPos.z) > 4.5,
  `water-rest pose floats delta sail on waves (sail y=${floatSailPos.y.toFixed(2)}) with pilot chest-up beside it (crown y=${floatCrownPos.y.toFixed(2)})`
);

// Flying into things slows it a little and never stops it
{
  const g = {phase: 'glide', speed: GLIDE.SPEED_CRUISE, vy: -9};
  bumpGlider(g, 'mushroom');
  check(
    g.speed < GLIDE.SPEED_CRUISE && g.speed > 70 && g.vy === GLIDE.SPRING,
    'A mushroom slows the glider a little and springs it up'
  );
  for (let i = 0; i < 40; i++) bumpGlider(g, 'house');
  check(
    g.speed > 40 && g.vy <= GLIDE.SPRING && g.phase === 'glide',
    'A whole village in the way never stops it in the air'
  );
  const fly = (hit) => {
    const giant = ChillFlightLogic.worldGiants()[0];
    const f = newGlider(giant, ground, []);
    f.phase = 'glide';
    f.speed = GLIDE.SPEED_CRUISE;
    f.y = 1500;
    const flat = () => 100;
    if (hit) bumpGlider(f, hit);
    for (let i = 0; i < 180; i++) stepGlider(f, 1 / 60, {}, giant, flat, []);
    return f.y;
  };
  const sunk = fly(null) - fly('mushroom');
  check(
    sunk < 0 && sunk > -8,
    'Hitting a mushroom costs no height, and gains next to none',
    `${-sunk}`
  );
  const parked = {phase: 'landed', speed: 0, vy: 0};
  bumpGlider(parked, 'mushroom');
  check(parked.vy === 0, 'Nothing nudges it once it has landed');
}

if (failed) {
  console.error('\nSome hang gliding tests failed.');
  process.exit(1);
}
console.log('Hang gliding tests passed.');
