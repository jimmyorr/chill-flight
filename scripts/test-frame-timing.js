// Motion must not depend on how long each frame takes. When a phone can't
// hold 60 fps, frames alternate between one and two screen refreshes; any
// step that assumes even frames makes the view lurch back and forth.
import {readFileSync} from 'node:fs';
import {followStep, FOLLOW_RATE} from '../follow-logic.js';
import {
  createFrameLimiter,
  createFramePacer,
  isFrameDue,
  paceFrame,
} from '../frame-pacing-logic.js';

let failed = false;
function check(name, ok, detail = '') {
  console.log(
    `  ${ok ? 'Passed' : 'FAILED'}: ${name}${detail ? ` (${detail})` : ''}`
  );
  if (!ok) failed = true;
}

console.log('Testing frame timing...');

// A target flying at a steady 77 m/s, followed through uneven frames: the
// camera's lag behind it must stay the same every frame
function lagSpread(step, frames) {
  const cur = {x: 0, y: 0, z: 0};
  const prev = {x: 0, y: 0, z: 0};
  let t = 0;
  const lags = [];
  for (let i = 0; i < 400; i++) {
    const dt = frames[i % frames.length];
    t += dt;
    const ideal = {x: 77 * t, y: 0, z: 0};
    step(cur, ideal, prev, dt);
    Object.assign(prev, ideal);
    if (i > 200) lags.push(ideal.x - cur.x);
  }
  return Math.max(...lags) - Math.min(...lags);
}
const exact = (cur, ideal, prev, dt) =>
  followStep(cur, ideal, prev, dt, FOLLOW_RATE);
// The old per-frame share, for comparison
const perFrame = (cur, ideal, _prev, dt) => {
  const a = 1 - Math.pow(0.75, dt * 60);
  cur.x += (ideal.x - cur.x) * a;
};
const uneven = [1 / 60, 1 / 30];
const exactSpread = lagSpread(exact, uneven);
check(
  'the chase camera keeps a steady lag through uneven frames',
  exactSpread < 1e-6,
  `${exactSpread.toExponential(1)} m`
);
const oldSpread = lagSpread(perFrame, uneven);
check(
  'the old per-frame share would have surged (the check can tell)',
  oldSpread > 0.05,
  `${oldSpread.toFixed(2)} m`
);
const evenLag = (() => {
  const cur = {x: 0, y: 0, z: 0};
  const prev = {x: 0, y: 0, z: 0};
  let t = 0;
  let lag = 0;
  for (let i = 0; i < 400; i++) {
    t += 1 / 60;
    const ideal = {x: 77 * t, y: 0, z: 0};
    exact(cur, ideal, prev, 1 / 60);
    Object.assign(prev, ideal);
    lag = ideal.x - cur.x;
  }
  return lag;
})();
check(
  'the lag at 60 fps is what it was (a quarter of the gap a frame)',
  Math.abs(evenLag - (77 / 60) * 3) < 0.05,
  `${evenLag.toFixed(2)} m`
);
const jumped = followStep(
  {x: 0, y: 0, z: 0},
  {x: 5000, y: 0, z: 0},
  {x: 0, y: 0, z: 0},
  1 / 60,
  FOLLOW_RATE
);
// The jet at full speed in a crystal rush (1500 units/s, 1875 for a frame
// on a kick) is still followed with its lag, not snapped onto like a
// teleport (that zoomed the camera in and out)
const fast = followStep(
  {x: 0, y: 0, z: 0},
  {x: 1875 / 60, y: 0, z: 0},
  {x: 0, y: 0, z: 0},
  1 / 60,
  FOLLOW_RATE
);
check(
  'the jet at rush speed is followed, not snapped onto',
  fast.x < 1875 / 60 - 1,
  `${fast.x.toFixed(1)}`
);
check(
  'a teleport carries the camera along, not swept across',
  Math.abs(jumped.x - 5000) < 1e-6,
  `${jumped.x.toFixed(0)}`
);

// Frame stamps that wobble a millisecond either side of an even 60 Hz screen
// (Chrome on a Mac) step the world by whole refreshes, and dropped frames by
// two; game time stays with the clock
{
  const pacer = createFramePacer();
  const P = 1000 / 60;
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let vsync = 0;
  let lastStamp = 0;
  let worst = 0;
  let stepped = 0;
  for (let i = 0; i < 600; i++) {
    vsync += P * (rnd() < 0.1 ? 2 : 1);
    const stamp = vsync + (rnd() - 0.5) * 2.2;
    const step = paceFrame(pacer, stamp - lastStamp);
    if (i > 40) {
      const n = Math.round(step / P);
      worst = Math.max(worst, Math.abs(step - n * P));
    }
    stepped += step;
    lastStamp = stamp;
  }
  check(
    'wobbly 60 Hz stamps step by whole refreshes',
    worst < 1e-9,
    `${worst.toFixed(3)} ms off`
  );
  check(
    'paced game time stays with the clock',
    Math.abs(stepped - lastStamp) < P,
    `${(stepped - lastStamp).toFixed(2)} ms`
  );
  const free = createFramePacer();
  const odd = [11, 23, 7, 31, 14, 19, 26, 9, 17, 22];
  let same = true;
  for (let i = 0; i < 60; i++) {
    const g = odd[i % odd.length];
    if (paceFrame(free, g) !== g) same = false;
  }
  check('frames with no steady refresh keep their own lengths', same);
}

// The game loop steps the world by each frame's own timestamp, not an
// average of recent frames (that lurched the view at 40 fps)
const loop = readFileSync(new URL('../game-loop.js', import.meta.url), 'utf8');
check(
  'the game loop times frames by their display timestamp',
  /clock\.update\(\s*typeof timestamp === 'number'/.test(loop) &&
    /function animate\(timestamp\)/.test(loop)
);
check(
  'the game loop does not average frame times',
  !/_deltaRing|DELTA_BUFFER_SIZE|deltaRingSum/.test(loop)
);
check(
  'weightedRoll uses exact closed-form critically damped decay across stalls',
  /Math\.exp\(-omega \* delta\)/.test(loop)
);

// The frame limit on screens of every speed: about 60 fps or the next step up,
// never a step below (a 90 Hz phone used to get 45)
function limitedFps(hz, busyMs = 0) {
  const limiter = createFrameLimiter();
  const refresh = 1000 / hz;
  let drawn = 0;
  let freeAt = 0;
  let from = 0;
  for (let i = 1; i <= hz * 12; i++) {
    const now = i * refresh + Math.sin(i * 7.3) * 0.8; // stamps wobble
    if (now < freeAt) continue; // still busy: the refresh is missed
    if (i > hz * 2) from ||= now;
    if (!isFrameDue(limiter, now)) continue;
    freeAt = now + busyMs;
    if (from) drawn++;
  }
  return Math.round(drawn / 10);
}
for (const [hz, fps] of [
  [50, 50],
  [60, 60],
  [75, 75],
  [90, 90],
  [120, 60],
  [144, 72],
  [165, 83],
  [240, 60],
]) {
  const got = limitedFps(hz);
  check(
    `a ${hz} Hz screen gets ${fps} fps`,
    Math.abs(got - fps) <= 1,
    `${got}`
  );
}
check('a busy 60 Hz phone still gets 60', limitedFps(60, 14) >= 59);
check(
  'a slow 120 Hz phone keeps every frame it can',
  limitedFps(120, 20) >= 39
);

if (failed) {
  console.error('Frame timing test failed');
  process.exit(1);
}
console.log('Frame timing test passed');
