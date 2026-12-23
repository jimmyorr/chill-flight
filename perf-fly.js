// --- PHONE FLIGHT TEST (?perf=fly) ---
// The frame rate of an ordinary flight, everything on, adaptive sharpness
// too: what a player gets. ?perf=test (perf-test.js) finds the reasons.
// ?perfSeconds= sets its length.
import {ChillFlightLogic} from './chill-flight-logic.js';
import {hooks} from './hooks.js';
import {buildPerfReport} from './perf-hud.js';
import {summarizeFlight} from './perf-test-logic.js';
import {showPanel, sendResult} from './perf-test.js';
import {renderer} from './sky.js';
import {state} from './state.js';

const WARM_UP_MS = 6000; // after the last map chunk has loaded
const LOAD_MS = 30000; // longest wait for that: flying on keeps loading more
const AWAY_MS = 1500; // a longer gap (another app) isn't a slow frame

const gaps = [];
let readyAt = 0; // 0 while loading
let firstAt = 0;
let loadedAt = 0;
let lastAt = 0;
let done = false;

function finish() {
  done = true;
  const flight = summarizeFlight(gaps);
  sendResult({kind: 'fly', ...flight, report: buildPerfReport()});
  showPanel(
    [
      `Flight test · ${renderer.domElement.width}x${renderer.domElement.height}`,
      `${flight.fps} fps on average`,
      `Every 10 s: ${flight.every10s.join(' ')}`,
      `Slow frames (over 25 ms): ${flight.slow} of ${flight.frames}`,
      `Longest: ${flight.longest} ms`,
      'Done. Please send a screenshot.',
    ].join('\n')
  );
}

function countFrame(now) {
  if (done) return;
  const gap = lastAt ? now - lastAt : 0;
  lastAt = now;
  if (!readyAt) {
    const loading = state.isPaused || state.chunkQueue?.length > 0;
    if (!loadedAt || loading) loadedAt = now;
    if (!firstAt || state.isPaused) firstAt = now;
    if (now - loadedAt >= WARM_UP_MS || now - firstAt >= LOAD_MS) readyAt = now;
    return;
  }
  if (gap < AWAY_MS && !state.isPaused) gaps.push(gap);
  if (now - readyAt > ChillFlightLogic.PERF_SECONDS * 1000) finish();
}

if (ChillFlightLogic.PERF_FLY && renderer) {
  hooks.perfTest = {drawTwice: () => null, endFrame: countFrame};
}
