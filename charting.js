// --- CHARTING ---
// The map fills in as you fly (with ?explore=1): land you haven't seen
// today is hidden under cloud on the full map, and flying (or driving) over it
// charts a swath round you, wider the higher you are, so the blank parts
// invite you to go and look. Your route today draws on the map as a trail.
// Warping charts only where you arrive; the land skipped stays blank, and
// the trail breaks there. Both are kept for the day (each day's world
// starts uncharted, round where you start aside). minimap.js draws them
// (drawCharting) under the pins: uncharted land is hidden under cloud,
// with only the airports' pins showing through (isCharted).
import {ChillFlightLogic} from './chill-flight-logic.js';
import {state} from './state.js';
import {planeGroup} from './airplane.js';
import {getElevation} from './terrain-geometry.js';
import {WATER_LEVEL} from './constants.js';
import {EXPLORE} from './finds-logic.js';

const CHART_KEY = 'chill_flight_chart';
// The chart: CELL-unit squares over the world from MIN to MIN + N * CELL
// on both axes
const CELL = 250;
const N = 1280;
const MIN = -(N * CELL) / 2;
// Round where you start, charted as the game begins (world units)
const START_CHART = 2500;
// The swath charted round you: REACH_MIN low down, growing with height
// above the ground, up to REACH_MAX
const REACH_MIN = 400;
const REACH_PER_HEIGHT = 0.9;
const REACH_MAX = 2200;
// Seconds between charting where you are
const CHART_EVERY = 0.5;
// The trail: a point every TRAIL_EVERY seconds once you've moved
// TRAIL_STEP, broken where you jump more than TRAIL_BREAK (a warp, a
// respawn), at most TRAIL_MAX points (the oldest go first)
const TRAIL_EVERY = 2;
const TRAIL_STEP = 120;
const TRAIL_BREAK = 3000;
const TRAIL_MAX = 3000;
// Seconds between saves while something's changed
const SAVE_EVERY = 15;
// Square km in a cell
export const CELL_KM2 = (CELL / 1000) ** 2;

const charted = new Uint8Array(N * N);
let chartedCount = 0;
// The trail: [x, z, x, z, ...], with null, null at a break
let trail = [];
const seed = ChillFlightLogic.WORLD_SEED;

// The fog drawn over the map: an N x N mask, solid where uncharted and
// clear where charted, scaled up (and so softened) to the map's view,
// then filled with a cloudy texture
let fog = null;
let fogCtx = null;
let fogImage = null;
let fogDirty = true;
const FOG_RGB = [255, 255, 255];
// The cloud the fog's made of: a small tile, drawn over the map's view
// (layer) through the mask
const FOG_BASE = '#2e3944';
let cloudTile = null;
let layer = null;
let layerCtx = null;

function makeCloud() {
  const size = 256;
  cloudTile = document.createElement('canvas');
  cloudTile.width = size;
  cloudTile.height = size;
  const c = cloudTile.getContext('2d');
  c.fillStyle = FOG_BASE;
  c.fillRect(0, 0, size, size);
  // Soft lighter and darker blobs, wrapped so the tile repeats seamlessly
  const rng = ChillFlightLogic.mulberry32(97);
  for (let i = 0; i < 90; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 12 + rng() * 40;
    const light = rng() < 0.6;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const g = c.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        g.addColorStop(
          0,
          light ? 'rgba(120, 140, 160, 0.10)' : 'rgba(10, 16, 24, 0.12)'
        );
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        c.fillStyle = g;
        c.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
  }
}

function makeFog() {
  if (fog || typeof document === 'undefined') return;
  fog = document.createElement('canvas');
  fog.width = N;
  fog.height = N;
  fogCtx = fog.getContext('2d');
  fogImage = fogCtx.createImageData(N, N);
  const d = fogImage.data;
  for (let i = 0; i < N * N; i++) {
    d[i * 4] = FOG_RGB[0];
    d[i * 4 + 1] = FOG_RGB[1];
    d[i * 4 + 2] = FOG_RGB[2];
    d[i * 4 + 3] = charted[i] ? 0 : 255;
  }
  fogDirty = true;
}

function mark(i) {
  if (charted[i]) return false;
  charted[i] = 1;
  chartedCount++;
  if (fogImage) fogImage.data[i * 4 + 3] = 0;
  return true;
}

// Charts everything within r of (x, z); whether anything new was
function reveal(x, z, r) {
  const c0 = Math.max(0, Math.floor((x - r - MIN) / CELL));
  const c1 = Math.min(N - 1, Math.floor((x + r - MIN) / CELL));
  const r0 = Math.max(0, Math.floor((z - r - MIN) / CELL));
  const r1 = Math.min(N - 1, Math.floor((z + r - MIN) / CELL));
  let any = false;
  for (let row = r0; row <= r1; row++) {
    const cz = MIN + (row + 0.5) * CELL;
    for (let col = c0; col <= c1; col++) {
      const cx = MIN + (col + 0.5) * CELL;
      if (Math.hypot(cx - x, cz - z) > r) continue;
      if (mark(row * N + col)) any = true;
    }
  }
  if (any) fogDirty = true;
  return any;
}

// --- SAVING ---
// The chart is saved as runs: lengths of alternating uncharted and
// charted cells, starting uncharted
function encode() {
  const runs = [];
  let cur = 0;
  let n = 0;
  for (let i = 0; i < charted.length; i++) {
    if (charted[i] === cur) n++;
    else {
      runs.push(n);
      cur = charted[i];
      n = 1;
    }
  }
  runs.push(n);
  return runs;
}
function decode(runs) {
  if (!Array.isArray(runs)) return;
  let i = 0;
  let cur = 0;
  for (const n of runs) {
    if (!Number.isInteger(n) || n < 0 || i + n > charted.length) return;
    if (cur) for (let k = i; k < i + n; k++) mark(k);
    i += n;
    cur = 1 - cur;
  }
}

let changed = false;
let saveDue = SAVE_EVERY;
function save() {
  changed = false;
  saveDue = SAVE_EVERY;
  try {
    localStorage.setItem(
      CHART_KEY,
      JSON.stringify({seed, runs: encode(), trail})
    );
  } catch {
    /* storage unavailable or full: it lasts this visit */
  }
}

function load() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(CHART_KEY));
  } catch {
    return; // nothing saved, or storage unavailable
  }
  // Another day's world starts over
  if (!saved || saved.seed !== seed) return;
  decode(saved.runs);
  if (Array.isArray(saved.trail) && saved.trail.length % 2 === 0) {
    trail = saved.trail.filter((v) => v === null || Number.isFinite(v));
  }
}

if (EXPLORE) {
  if (ChillFlightLogic.urlParams?.get('logbook') !== 'reset') load();
  const flush = () => changed && save();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
  window.addEventListener('pagehide', flush);
}

// --- FLYING ---
let chartDue = 0;
let trailDue = 0;
let started = false;

function addTrailPoint(x, z) {
  const n = trail.length;
  const lastX = trail[n - 2];
  const lastZ = trail[n - 1];
  if (n && lastX !== null) {
    const d = Math.hypot(x - lastX, z - lastZ);
    if (d < TRAIL_STEP) return;
    if (d > TRAIL_BREAK) trail.push(null, null);
  }
  trail.push(Math.round(x), Math.round(z));
  if (trail.length > TRAIL_MAX * 2)
    trail.splice(0, trail.length - TRAIL_MAX * 2);
  changed = true;
}

export function updateCharting(delta) {
  if (!EXPLORE || !planeGroup || state.isPaused) return;
  const {x, y, z} = planeGroup.position;
  // Where you start (usually an airport) is charted
  if (!started) {
    started = true;
    if (reveal(x, z, START_CHART)) changed = true;
  }
  chartDue -= delta;
  if (chartDue <= 0) {
    chartDue = CHART_EVERY;
    const ground = Math.max(getElevation(x, z), WATER_LEVEL);
    const reach = Math.min(
      REACH_MAX,
      REACH_MIN + Math.max(0, y - ground) * REACH_PER_HEIGHT
    );
    if (reveal(x, z, reach)) changed = true;
  }
  trailDue -= delta;
  if (trailDue <= 0) {
    trailDue = TRAIL_EVERY;
    addTrailPoint(x, z);
  }
  saveDue -= delta;
  if (changed && saveDue <= 0) save();
}

// Whether (x, z) is charted today (always, without ?explore=1)
export function isCharted(x, z) {
  if (!EXPLORE) return true;
  const col = Math.floor((x - MIN) / CELL);
  const row = Math.floor((z - MIN) / CELL);
  if (col < 0 || row < 0 || col >= N || row >= N) return false;
  return charted[row * N + col] === 1;
}

// How much of today's world you've charted (square km)
export function chartedKm2() {
  return Math.round(chartedCount * CELL_KM2);
}

/**
 * Draws the fog over uncharted land and today's trail onto the map's
 * canvas (ctx), whose view starts at world (vMinX, vMinZ) with upp world
 * units a pixel, screenW x screenH pixels.
 */
export function drawCharting(ctx, vMinX, vMinZ, upp, screenW, screenH, ui = 1) {
  if (!EXPLORE) return;
  makeFog();
  if (fogDirty) {
    fogCtx.putImageData(fogImage, 0, 0);
    fogDirty = false;
  }
  // The part of the chart in view, in its cells
  // Uncharted land: hidden under cloud. The mask, scaled up softly, then
  // the cloud texture kept only where the mask is (source-in); the
  // texture moves with the map so panning doesn't slide it.
  if (!cloudTile) makeCloud();
  if (!layer) {
    layer = document.createElement('canvas');
    layerCtx = layer.getContext('2d');
  }
  if (layer.width !== screenW || layer.height !== screenH) {
    layer.width = screenW;
    layer.height = screenH;
  }
  const lc = layerCtx;
  lc.save();
  lc.globalCompositeOperation = 'copy';
  lc.imageSmoothingEnabled = true;
  lc.imageSmoothingQuality = 'high';
  // Past the chart's edge counts as uncharted: solid, then the chart's
  // own square cut out and its mask drawn in
  lc.fillStyle = '#fff';
  lc.fillRect(0, 0, screenW, screenH);
  const gx = (MIN - vMinX) / upp;
  const gy = (MIN - vMinZ) / upp;
  const gw = (N * CELL) / upp;
  lc.clearRect(gx, gy, gw, gw);
  lc.globalCompositeOperation = 'source-over';
  lc.drawImage(fog, gx, gy, gw, gw);
  lc.globalCompositeOperation = 'source-in';
  const pattern = lc.createPattern(cloudTile, 'repeat');
  // One tile spans 8 km of world, but never under 400 pixels, so zoomed
  // out it doesn't shrink to a visible repeat
  const scale = Math.max(8000 / upp, 400 * ui) / cloudTile.width;
  pattern.setTransform(
    new DOMMatrix([scale, 0, 0, scale, -vMinX / upp, -vMinZ / upp])
  );
  lc.fillStyle = pattern;
  lc.fillRect(0, 0, screenW, screenH);
  lc.restore();
  ctx.drawImage(layer, 0, 0);

  // Today's trail
  if (trail.length < 4) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 224, 130, 0.8)';
  ctx.lineWidth = 2 * ui;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  ctx.shadowBlur = 3;
  ctx.beginPath();
  let pen = false;
  for (let i = 0; i < trail.length; i += 2) {
    if (trail[i] === null) {
      pen = false;
      continue;
    }
    const px = (trail[i] - vMinX) / upp;
    const pz = (trail[i + 1] - vMinZ) / upp;
    if (pen) ctx.lineTo(px, pz);
    else ctx.moveTo(px, pz);
    pen = true;
  }
  // On to where you are now (unless you've just warped)
  const n = trail.length;
  if (
    pen &&
    planeGroup &&
    Math.hypot(
      planeGroup.position.x - trail[n - 2],
      planeGroup.position.z - trail[n - 1]
    ) < TRAIL_BREAK
  ) {
    ctx.lineTo(
      (planeGroup.position.x - vMinX) / upp,
      (planeGroup.position.z - vMinZ) / upp
    );
  }
  ctx.stroke();
  ctx.restore();
}
