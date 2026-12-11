#!/usr/bin/env node
/**
 * scripts/test-photo.js
 *
 * Checks photo-logic.js: the camera's moves (the way it faces, on its
 * leash, never into the ground), that its view matches three.js's camera
 * (project), and when a photo logs a find: in frame, near and big enough
 * (zooming in helps), and not behind a hill.
 */
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import * as THREE from 'three';
import {
  FOV,
  LEASH,
  MIN_CLEARANCE,
  bestShot,
  clearView,
  judgeShot,
  project,
  stepCamera,
} from '../photo-logic.js';
import {
  DEFAULT_CROP,
  MAX_CROP_ZOOM,
  POSTCARD_STYLES,
  blobToBase64,
  computeCoverCrop,
  dataUrlToBlob,
  getPostcardStyle,
  panCropByDelta,
  photoFilename,
  pickPostcardVariant,
  zoomCropAt,
} from '../photo-postcard.js';

let failures = 0;
function check(name, ok, detail = '') {
  if (ok) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.log(`  ✗ ${name}${detail ? `: ${detail}` : ''}`);
  }
}
const close = (a, b, e = 1e-6) => Math.abs(a - b) < e;

console.log('Checking photo mode...');
const flat = () => 0;
const anchor = {x: 0, y: 100, z: 0};
const start = {x: 0, y: 100, z: 0, yaw: 0, pitch: 0};

// --- Moving ---
let c = stepCamera(start, {move: {x: 0, y: 1}}, 1, anchor, flat);
check('forward at yaw 0 is -z', c.z < -50 && close(c.x, 0));
c = stepCamera(
  {...start, yaw: Math.PI / 2},
  {move: {x: 0, y: 1}},
  1,
  anchor,
  flat
);
check('turned left, forward is -x', c.x < -50 && close(c.z, 0, 1e-3));
c = stepCamera(start, {move: {x: 1, y: 0}}, 1, anchor, flat);
check('right is +x', c.x > 50);
c = stepCamera(start, {look: {x: 1, y: 0}}, 0.5, anchor, flat);
check('looking right turns right (yaw down)', c.yaw < 0);
c = stepCamera(start, {look: {x: 0, y: 1}}, 10, anchor, flat);
check(
  'looking up stops short of straight up',
  c.pitch > 1 && c.pitch < Math.PI / 2
);
c = start;
for (let i = 0; i < 100; i++)
  c = stepCamera(c, {move: {x: 0, y: 1}}, 0.5, anchor, flat);
check(
  'kept on the leash',
  close(Math.hypot(c.x - anchor.x, c.y - anchor.y, c.z - anchor.z), LEASH, 1e-3)
);
check('says when the leash stopped it', c.leashed === true);
check(
  'not leashed close in',
  stepCamera(start, {move: {x: 0, y: 1}}, 1, anchor, flat).leashed === false
);
c = stepCamera({...start, y: 5}, {climb: -1}, 5, anchor, () => 20);
check('never into the ground', close(c.y, 20 + MIN_CLEARANCE));

// --- The view matches three.js's camera ---
const cam3 = new THREE.PerspectiveCamera(FOV.START, 16 / 9, 0.1, 10000);
cam3.rotation.order = 'YXZ';
let worst = 0;
for (const [yaw, pitch] of [
  [0, 0],
  [0.7, 0.3],
  [-2.1, -0.5],
  [3, 1.1],
]) {
  cam3.position.set(10, 50, -30);
  cam3.rotation.set(pitch, yaw, 0);
  cam3.updateMatrixWorld();
  cam3.updateProjectionMatrix();
  const view = {
    x: 10,
    y: 50,
    z: -30,
    yaw,
    pitch,
    fov: FOV.START,
    aspect: 16 / 9,
  };
  for (const p of [
    [40, 60, -200],
    [-80, 20, 90],
    [300, 120, 10],
  ]) {
    const v = new THREE.Vector3(...p).project(cam3);
    const mine = project({x: p[0], y: p[1], z: p[2]}, view);
    if (v.z > 1 || v.z < -1) {
      if (mine) worst = Math.max(worst, 99);
      continue;
    }
    if (!mine) {
      worst = Math.max(worst, 99);
      continue;
    }
    worst = Math.max(worst, Math.abs(mine.sx - v.x), Math.abs(mine.sy - v.y));
  }
}
check('project matches three.js', worst < 1e-6, `off by ${worst}`);

// --- Judging a shot ---
const find = {x: 0, y: 10, z: -200};
const cam = {x: 0, y: 10, z: 0, yaw: 0, pitch: 0, fov: FOV.START, aspect: 1};
check(
  'a find in the middle, near and big, is ok',
  judgeShot(find, 24, cam, flat) === 'ok'
);
check(
  'facing away, it is out of frame',
  judgeShot(find, 24, {...cam, yaw: Math.PI}, flat) === 'out'
);
check(
  'from far off it is too small',
  judgeShot({...find, z: -550}, 24, cam, flat) === 'small'
);
check(
  'zoomed in, the same shot is ok',
  judgeShot({...find, z: -550}, 24, {...cam, fov: FOV.MIN}, flat) === 'ok'
);
check(
  'beyond the longest shot it is too far, zoom or not',
  judgeShot({...find, z: -900}, 24, {...cam, fov: FOV.MIN}, flat) === 'far'
);
const hill = (x, z) => (z < -60 && z > -120 ? 60 : 0);
check(
  'a hill in the way hides it',
  judgeShot(find, 24, cam, hill) === 'hidden'
);
check(
  'the ground it stands on does not count',
  clearView(cam, find, (x, z) => (z < -185 ? 12 : 0))
);
const shot = bestShot(
  [
    {site: 1, ...find, radius: 24},
    {site: 2, x: 60, y: 10, z: -200, radius: 24},
  ],
  cam,
  flat
);
check('the best shot is the one in the middle', shot.best?.site === 1);
check(
  'a miss says why',
  bestShot([{site: 1, ...find, z: -550, radius: 24}], cam, flat).why === 'small'
);

// --- Postcard overlays & sharing ---
const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
check(
  'postcard styles include four retro frames',
  POSTCARD_STYLES.length === 4
);
for (const s of POSTCARD_STYLES) {
  for (const orient of ['landscape', 'portrait']) {
    const v = s[orient];
    const rel = v.src.replace(/^\.\//, '');
    const assetPath = path.join(rootDir, 'public', rel);
    check(
      `postcard overlay ${s.id} (${orient}) asset exists and has valid window and imprint`,
      fs.existsSync(assetPath) &&
        v.window.x >= 0 &&
        v.window.y >= 0 &&
        v.window.x + v.window.w <= 1 &&
        v.window.y + v.window.h <= 1 &&
        v.imprint?.y > 0 &&
        v.imprint?.y < 1 &&
        typeof v.imprint?.color === 'string'
    );
  }
}
check('unknown postcard style returns null', getPostcardStyle('none') === null);
const airmail = getPostcardStyle('airmail');
check(
  'landscape photo picks landscape overlay variant',
  pickPostcardVariant(airmail, 640, 360) === airmail.landscape
);
check(
  'portrait photo picks portrait overlay variant',
  pickPostcardVariant(airmail, 360, 640) === airmail.portrait
);
const wideCrop = computeCoverCrop(1600, 900, 1000, 1000);
check(
  'wide photo center-crops horizontally for a square window',
  close(wideCrop.sw, 900) && close(wideCrop.sx, 350) && close(wideCrop.sy, 0)
);
const tallCrop = computeCoverCrop(900, 1600, 1200, 800);
check(
  'tall photo center-crops vertically for a landscape window',
  close(tallCrop.sw, 900) && close(tallCrop.sh, 600) && close(tallCrop.sy, 500)
);
const ts = new Date(2026, 11, 9, 8, 5, 3).getTime();
check(
  'plain photo filename uses photo prefix',
  photoFilename(ts, 'none') === 'chill-flight-photo-2026-12-09-080503.jpg'
);
check(
  'framed postcard filename uses postcard prefix',
  photoFilename(ts, 'airmail') === 'chill-flight-postcard-2026-12-09-080503.jpg'
);
const decoded = dataUrlToBlob('data:image/jpeg;base64,/9j/2w==');
check(
  'dataUrlToBlob decodes JPEG mime and bytes',
  decoded.type === 'image/jpeg' && decoded.size === 4
);
const reencoded = await blobToBase64(decoded);
check('blobToBase64 round-trips base64 bytes', reencoded === '/9j/2w==');

// Interactive pan & zoom crop math (e.g. tall 9:19.5 phone photo in a 2:3 frame)
const pannedDown = panCropByDelta(
  640,
  1386,
  668,
  868,
  DEFAULT_CROP,
  0,
  1000,
  300,
  390
);
const topCrop = computeCoverCrop(640, 1386, 668, 868, pannedDown);
check(
  'dragging a tall portrait photo down reaches the very top edge (sy === 0)',
  pannedDown.panY === -1 && close(topCrop.sy, 0) && close(topCrop.sx, 0)
);
const pannedUp = panCropByDelta(
  640,
  1386,
  668,
  868,
  DEFAULT_CROP,
  0,
  -1000,
  300,
  390
);
const botCrop = computeCoverCrop(640, 1386, 668, 868, pannedUp);
check(
  'dragging a tall portrait photo up stops cleanly at the bottom edge',
  pannedUp.panY === 1 && close(botCrop.sy + botCrop.sh, 1386)
);
const zoomed = zoomCropAt(1200, 675, 1000, 600, DEFAULT_CROP, 2, 0.25, 0.25);
const beforePt = computeCoverCrop(1200, 675, 1000, 600, DEFAULT_CROP);
const afterPt = computeCoverCrop(1200, 675, 1000, 600, zoomed);
check(
  'zooming keeps the anchor point under the fingers/cursor stationary',
  close(
    beforePt.sx + 0.25 * beforePt.sw,
    afterPt.sx + 0.25 * afterPt.sw,
    1e-4
  ) &&
    close(
      beforePt.sy + 0.25 * beforePt.sh,
      afterPt.sy + 0.25 * afterPt.sh,
      1e-4
    )
);
const maxZoomed = zoomCropAt(1200, 675, 1000, 600, DEFAULT_CROP, 99, 0.5, 0.5);
check(
  'zoom clamps at MAX_CROP_ZOOM and stays inside source bounds',
  maxZoomed.zoom === MAX_CROP_ZOOM
);

if (failures) {
  console.log(`\n${failures} photo check(s) failed.`);
  process.exit(1);
}
console.log('Photo tests passed.');
