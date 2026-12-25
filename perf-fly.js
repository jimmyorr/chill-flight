// --- PHONE FLIGHT TEST (?perf=fly) ---
// The frame rate of an ordinary flight, everything on, adaptive sharpness
// too: what a player gets. ?perf=test (perf-test.js) finds the reasons.
// ?perfSeconds= sets its length. ?perfOnly=specks,mirror also turns those
// savings off in turn, a few frames at a time (hooks.perfTest.oldWay, checked
// where each is made), and shows what each one saves: between flights the
// phone's own heat makes a bigger difference.
import {planeGroup} from './airplane.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {hooks} from './hooks.js';
import {buildPerfReport} from './perf-hud.js';
import {
  EVERYTHING_ON,
  seededRandom,
  shuffledRound,
  summarizeFlight,
  summarizeRounds,
} from './perf-test-logic.js';
import {showPanel, sendResult} from './perf-test.js';
import {shaderTimes} from './perf-shaders.js';
import {renderer} from './sky.js';
import {state} from './state.js';

const WARM_UP_MS = 6000; // after the last map chunk has loaded
const LOAD_MS = 30000; // longest wait for that: flying on keeps loading more
const AWAY_MS = 1500; // a longer gap (another app) isn't a slow frame

const SETTLE_FRAMES = 5; // after a change, before it's measured
const MEASURE_FRAMES = 25;

const gaps = [];
const ids = ChillFlightLogic.PERF_ONLY?.split(',') ?? [];
const random = seededRandom(1);
const rounds = {ms: [], cpu: []}; // see summarizeRounds
let order = [];
let burst = {frames: 0, ms: 0, cpu: 0};
let round = null;
let readyAt = 0; // 0 while loading
let firstAt = 0;
let loadedAt = 0;
let lastAt = 0;
let done = false;

// The first seconds' long frames, which the averages below leave out: when, how
// long, how much of it was the game's own work, and what was new in it
const EARLY_MS = 25000;
const EARLY_LONG_MS = 40;
const early = [];
let earlyFrom = 0;
let known = null;
// Between frames, a message sent round and round shows whether the page itself
// was busy: the longest it was kept waiting. If it wasn't, a long frame waited
// for the graphics chip or its driver
let tickAt = 0;
let blocked = 0;
const ticker = new MessageChannel();
ticker.port1.onmessage = () => {
  const now = performance.now();
  if (tickAt) blocked = Math.max(blocked, now - tickAt);
  tickAt = now;
  if (!done && now - (earlyFrom || now) < EARLY_MS) ticker.port2.postMessage(0);
};
// ?perfCalls=1 times each WebGL call too (which slows every frame a little): a
// long frame's slowest one, and where in the game it was made. On a phone the
// driver may still be preparing something then
let slowest = null;
const CALL_LONG_MS = 8;
// And what else ran in long frames, where the browser tells (Chrome)
const scripts = [];
function watchScripts() {
  if (
    !PerformanceObserver.supportedEntryTypes?.includes('long-animation-frame')
  )
    return;
  new PerformanceObserver((list) => {
    for (const frame of list.getEntries()) {
      if (!earlyFrom || frame.startTime - earlyFrom > EARLY_MS) continue;
      for (const script of frame.scripts) {
        if (script.duration < EARLY_LONG_MS) continue;
        scripts.push({
          at: Math.round(script.startTime - earlyFrom),
          ms: Math.round(script.duration),
          by: `${script.invoker} ${script.sourceFunctionName}`,
        });
      }
    }
  }).observe({type: 'long-animation-frame'});
}
function timeCalls(gl) {
  for (const name in gl) {
    if (typeof gl[name] !== 'function') continue;
    const call = gl[name];
    gl[name] = function (...args) {
      const from = performance.now();
      const result = call.apply(gl, args);
      const ms = performance.now() - from;
      if (ms > CALL_LONG_MS && !(slowest?.ms > ms)) {
        const stack = new Error().stack.split('\n').slice(2, 9);
        slowest = {name, ms: Math.round(ms), args: args.length, stack};
      }
      return result;
    };
  }
}
// ?perfStacks=1 has the browser look every 10 ms at which function is running,
// and tells the ones running in long frames. (Needs a header only the phone
// lab's builds are served with)
let profiler = null;
const longFrames = []; // [from, to]
function watchStacks() {
  if (typeof Profiler === 'undefined') return;
  try {
    profiler = new Profiler({sampleInterval: 10, maxBufferSize: 20000});
  } catch {
    // Served without the header
  }
}
async function longFrameStacks() {
  if (!profiler) return null;
  const {frames, stacks, samples} = await profiler.stop();
  const count = {};
  for (const {timestamp, stackId} of samples) {
    const seen = longFrames.some(
      ([from, to]) => timestamp >= from && timestamp <= to
    );
    if (!seen) continue;
    if (stackId === undefined) {
      count.nothing = (count.nothing ?? 0) + 1;
      continue;
    }
    const path = [];
    for (let id = stackId; id !== undefined; id = stacks[id].parentId)
      path.unshift(frames[stacks[id].frameId].name || '?');
    const key = path.slice(-7).join(' > ');
    count[key] = (count[key] ?? 0) + 1;
  }
  return Object.entries(count)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 60);
}

// The browser clears the whole memory up now and then, which can stop the page.
// To tell, an object kept long enough to count as an old one and then let go:
// once it's gone, that just happened. Young objects are cleared up all the
// time, which one never kept shows
const CANARY_MS = 1500;
let canary = null;
let clearUps = 0; // in the whole flight
function wasClearedUp(now) {
  const gone = canary !== null && !canary.kept && !canary.ref.deref();
  if (canary === null || gone) {
    const kept = {};
    canary = {kept, ref: new WeakRef(kept), from: now};
  } else if (now - canary.from > CANARY_MS) {
    canary.kept = null;
  }
  return gone;
}
let young = null;
let youngClearUps = 0;
function wasYoungClearedUp() {
  const gone = young !== null && !young.deref();
  if (young === null || gone) young = new WeakRef({});
  return gone;
}
function noteEarly(now, gap, cpu, drawing, land) {
  const {programs, memory} = renderer.info;
  const clearedUp = wasClearedUp(now);
  if (clearedUp && earlyFrom) clearUps++;
  const youngClearedUp = wasYoungClearedUp();
  if (youngClearedUp && earlyFrom) youngClearUps++;
  const has = [programs.length, memory.geometries, memory.textures];
  if (!earlyFrom) {
    earlyFrom = now;
    ticker.port2.postMessage(0);
  } else if (gap > EARLY_LONG_MS && now - earlyFrom < EARLY_MS) {
    early.push({
      at: Math.round(now - earlyFrom),
      ms: Math.round(gap),
      cpu: Math.round(cpu),
      drawing: Math.round(drawing),
      land: Math.round(land),
      blocked: Math.round(blocked),
      // shaders, shapes, pictures
      more: has.map((count, i) => count - known[i]).join(' '),
      chunks: state.chunkQueue?.length ?? 0,
      ...(slowest && {slowest}),
      ...(clearedUp && {clearedUp}),
      ...(youngClearedUp && {youngClearedUp}),
    });
  }
  known = has;
  slowest = null;
  blocked = 0;
  tickAt = performance.now();
}

// Goes through the rounds of bursts, a frame at a time
function compare(gap, cpu) {
  if (!(gap < AWAY_MS) || !order.length) {
    order = shuffledRound(ids, random);
    round = {ms: new Map(), cpu: new Map()};
    burst = {frames: 0, ms: 0, cpu: 0};
  }
  burst.frames++;
  if (burst.frames > SETTLE_FRAMES) {
    burst.ms += gap / MEASURE_FRAMES;
    burst.cpu += cpu / MEASURE_FRAMES;
  }
  if (burst.frames === SETTLE_FRAMES + MEASURE_FRAMES) {
    const id = order.shift();
    round.ms.set(id, burst.ms);
    round.cpu.set(id, burst.cpu);
    burst = {frames: 0, ms: 0, cpu: 0};
    if (!order.length) {
      rounds.ms.push(round.ms);
      rounds.cpu.push(round.cpu);
      round = null;
    }
  }
  const next = order[0];
  hooks.perfTest.oldWay = next === EVERYTHING_ON ? null : (next ?? null);
}

// What each saving saves: "mirror 0.6 ±0.3 ms a frame, 0.7 ±0.1 processor"
function savings() {
  if (!ids.length || !rounds.ms.length) return [];
  const ms = summarizeRounds(rounds.ms, ids).settings;
  const cpu = summarizeRounds(rounds.cpu, ids).settings;
  const give = ({saved, error}) =>
    `${(-saved).toFixed(2)} ±${error.toFixed(2)}`;
  return ids.map(
    (id, i) => `${id} ${give(ms[i])} ms a frame, ${give(cpu[i])} processor`
  );
}

// A line a minute, to show what builds up in a long flight
const minutes = [];
let minute = null;
function countMinute(now, gap, cpu, drawing, land) {
  if (!minute) minute = {from: now, frames: 0, slow: 0, worst: null};
  minute.frames++;
  if (gap > 25) minute.slow++;
  if (!(minute.worst?.ms > gap)) {
    minute.worst = {ms: gap, cpu, drawing, land};
    for (const key in minute.worst)
      minute.worst[key] = Math.round(minute.worst[key]);
  }
  if (now - minute.from < 60000) return;
  const {programs, memory} = renderer.info;
  const {x, z} = planeGroup.position;
  minutes.push({
    fps: Math.round((minute.frames * 10000) / (now - minute.from)) / 10,
    slow: minute.slow,
    worst: minute.worst,
    shaders: programs.length,
    shapes: memory.geometries,
    pictures: memory.textures,
    heap: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6),
    clearUps,
    at: `${Math.round(x)},${Math.round(z)}`,
  });
  minute = null;
}

async function finish() {
  done = true;
  const stacks = await longFrameStacks();
  const flight = summarizeFlight(gaps);
  const saves = savings();
  hooks.perfTest.oldWay = null;
  sendResult({
    kind: 'fly',
    ...flight,
    saves,
    rounds: rounds.ms.length,
    early,
    clearUps,
    youngClearUps,
    ...(stacks && {stacks}),
    ...(minutes.length && {minutes}),
    ...(scripts.length && {scripts}),
    warmUp: state.warmUpMs,
    shaders: ChillFlightLogic.PERF_SHADERS ? shaderTimes() : undefined,
    report: buildPerfReport(),
  });
  showPanel(
    [
      `Flight test · ${renderer.domElement.width}x${renderer.domElement.height}`,
      `${flight.fps} fps on average`,
      `Every 10 s: ${flight.every10s.join(' ')}`,
      `Slow frames (over 25 ms): ${flight.slow} of ${flight.frames}`,
      `Longest: ${flight.longest} ms`,
      ...saves,
      'Done. Please send a screenshot.',
    ].join('\n')
  );
}

function countFrame(now, cpu, drawing, land) {
  if (done) return;
  const gap = lastAt ? now - lastAt : 0;
  lastAt = now;
  if (!state.isPaused) noteEarly(now, gap, cpu, drawing, land);
  if (!readyAt) {
    const loading = state.isPaused || state.chunkQueue?.length > 0;
    if (!loadedAt || loading) loadedAt = now;
    if (!firstAt || state.isPaused) firstAt = now;
    if (now - loadedAt >= WARM_UP_MS || now - firstAt >= LOAD_MS) readyAt = now;
    return;
  }
  if (profiler && gap > EARLY_LONG_MS && !state.isPaused)
    longFrames.push([now - gap, now]);
  if (gap < AWAY_MS && !state.isPaused) {
    gaps.push(gap);
    countMinute(now, gap, cpu, drawing, land);
  }
  if (ids.length) compare(state.isPaused ? Infinity : gap, cpu);
  if (now - readyAt > ChillFlightLogic.PERF_SECONDS * 1000) finish();
}

if (ChillFlightLogic.PERF_FLY && renderer) {
  if (ChillFlightLogic.PERF_CALLS) {
    timeCalls(renderer.getContext());
    watchScripts();
  }
  if (ChillFlightLogic.PERF_STACKS) watchStacks();
  hooks.perfTest = {
    drawAgain: () => null,
    endFrame: countFrame,
    oldWay: null,
  };
}
