#!/usr/bin/env node
/**
 * scripts/test-worker-manager.js
 *
 * Checks that the terrain worker pool never leaves a chunk request hanging:
 * dead or erroring workers get their jobs rejected (so the game can build the
 * chunk itself) and are replaced, and a pool where no worker ever answers
 * gives up on workers entirely.
 */

// Keep the manager's expected warnings out of the test output (including the
// one its shared instance prints on import, since Node has no workers).
console.warn = () => {};
console.error = () => {};
const {TerrainWorkerManager} = await import('../terrain-worker-manager.js');

console.log('Testing terrain worker manager...');

let failed = false;
function check(name, ok, detail = '') {
  if (ok) {
    console.log(`  Passed: ${name}`);
  } else {
    failed = true;
    console.log(`FAIL: ${name} ${detail}`);
  }
}

// A fake worker: 'ok' answers each job, 'dead' never answers, 'error' fires
// onerror when it gets a job. Workers past the listed ones (replacements)
// behave like `rest`.
function makeFactory(behaviors, rest = 'ok') {
  const made = [];
  const factory = () => {
    const behavior = behaviors[made.length] || rest;
    const worker = {
      behavior,
      terminated: false,
      jobs: 0,
      messages: [],
      postMessage(payload) {
        this.messages.push(payload);
        if (payload.type === 'customMap') return; // not a job
        this.jobs++;
        this.lastPayload = payload;
        if (behavior === 'ok') {
          setTimeout(() =>
            this.onmessage({data: {id: payload.id, status: 'success'}})
          );
        } else if (behavior === 'error') {
          setTimeout(() => this.onerror({message: 'boom'}));
        }
      },
      terminate() {
        this.terminated = true;
      },
    };
    made.push(worker);
    return worker;
  };
  return {factory, made};
}

const settle = (promise) =>
  promise.then(
    () => 'resolved',
    (err) => `rejected: ${err.message}`
  );

// 1. Healthy pool: every request resolves.
{
  const {factory} = makeFactory(['ok', 'ok']);
  const m = new TerrainWorkerManager(2, {
    createWorker: factory,
    jobTimeoutMs: 50,
  });
  const results = await Promise.all(
    [0, 1, 2, 3, 4].map((i) => settle(m.requestChunk(i, 0)))
  );
  check(
    'healthy workers resolve every request',
    results.every((r) => r === 'resolved'),
    JSON.stringify(results)
  );
}

// 2. One dead worker: its job times out and is rejected, the worker is
// replaced, and later requests still resolve.
{
  const {factory, made} = makeFactory(['dead', 'ok']);
  const m = new TerrainWorkerManager(2, {
    createWorker: factory,
    jobTimeoutMs: 50,
  });
  const first = await Promise.all([
    settle(m.requestChunk(0, 0)),
    settle(m.requestChunk(1, 0)),
  ]);
  check(
    'a dead worker’s job is rejected instead of hanging',
    first.filter((r) => r.startsWith('rejected')).length === 1,
    JSON.stringify(first)
  );
  check(
    'the dead worker is terminated and replaced',
    made[0].terminated && m.workers.length === 2 && m.isSupported
  );
  const later = await Promise.all(
    [2, 3, 4].map((i) => settle(m.requestChunk(i, 0)))
  );
  check(
    'requests after a replacement resolve',
    later.every((r) => r === 'resolved'),
    JSON.stringify(later)
  );
  check(
    'no worker is listed idle twice',
    new Set(m.idleWorkers).size === m.idleWorkers.length
  );
}

// 3. A worker error rejects that worker's job.
{
  const {factory} = makeFactory(['error']);
  const m = new TerrainWorkerManager(1, {
    createWorker: factory,
    jobTimeoutMs: 1000,
  });
  const r = await settle(m.requestChunk(0, 0));
  check('a worker error rejects its job', r.startsWith('rejected'), r);
}

// 4. No worker ever answers: give up on workers so the game falls back.
{
  const {factory} = makeFactory(['dead', 'dead'], 'dead');
  const m = new TerrainWorkerManager(2, {
    createWorker: factory,
    jobTimeoutMs: 50,
  });
  const results = await Promise.all(
    [0, 1, 2].map((i) => settle(m.requestChunk(i, 0)))
  );
  check(
    'a pool that never answers disables workers',
    !m.isSupported && results.every((r) => r.startsWith('rejected')),
    JSON.stringify(results)
  );
  check(
    'requests after disabling are rejected immediately',
    (await settle(m.requestChunk(9, 9))).startsWith('rejected')
  );
}

// 5. The worker reads enableObjects from the top level of the message.
{
  const {factory, made} = makeFactory(['ok']);
  const m = new TerrainWorkerManager(1, {createWorker: factory});
  await m.requestChunk(0, 0, {enableObjects: false});
  check(
    'the procedural objects setting reaches the worker',
    made[0].lastPayload.enableObjects === false
  );
}

// 6. Workers can't see the page URL, so a forced island type travels with the job.
{
  const {factory, made} = makeFactory(['ok']);
  const m = new TerrainWorkerManager(1, {createWorker: factory});
  await m.requestChunk(0, 0, {forceIslandType: 'karst'});
  check(
    'the forced island type reaches the worker',
    made[0].lastPayload.forceIslandType === 'karst'
  );
}

// 6b. Likewise the forced continent and the season (?xmas= or the date)
{
  const {factory, made} = makeFactory(['ok']);
  const m = new TerrainWorkerManager(1, {createWorker: factory});
  await m.requestChunk(0, 0, {
    forceContinent: 'boot',
    xmas: 'full',
    xmasDay: 12,
  });
  const p = made[0].lastPayload;
  check('the forced continent reaches the worker', p.forceContinent === 'boot');
  check('the season reaches the worker', p.xmas === 'full' && p.xmasDay === 12);
}

// 7. Workers have their own ChillFlightLogic, so a custom map is sent to each,
// including a replacement for a worker that died.
{
  const {factory, made} = makeFactory(['dead', 'ok']);
  const m = new TerrainWorkerManager(2, {
    createWorker: factory,
    jobTimeoutMs: 50,
  });
  const customMap = {data: new Float32Array(4), width: 2, height: 2};
  m.setCustomMap(customMap);
  const isMap = (msg) =>
    msg.type === 'customMap' && msg.customMap === customMap;
  check(
    'a custom map reaches every worker',
    made.every((w) => w.messages.some(isMap))
  );
  // The dead worker (taken first) times out and is replaced
  await Promise.all([0, 1].map((i) => settle(m.requestChunk(i, 0))));
  const replacement = made[2];
  check(
    'a replacement worker gets the custom map before any job',
    replacement !== undefined && isMap(replacement.messages[0])
  );
  const diag = m.getDiagnostics();
  check(
    'getDiagnostics tracks timeouts and completed jobs on a surviving pool',
    diag.supported && diag.timeouts === 1 && diag.completed === 1,
    JSON.stringify(diag)
  );
}

// 8. Pool fallback reason is surfaced for perf debug readouts when all workers time out
{
  const {factory} = makeFactory(['dead', 'dead'], 'dead');
  const m = new TerrainWorkerManager(2, {
    createWorker: factory,
    jobTimeoutMs: 30,
  });
  await Promise.all([0, 1].map((i) => settle(m.requestChunk(i, 0))));
  const diag = m.getDiagnostics();
  check(
    'getDiagnostics surfaces timeout fallbackReason when workers never answer',
    !diag.supported && diag.fallbackReason === 'timeout' && diag.timeouts === 2,
    JSON.stringify(diag)
  );
}

// 9. Cold-start timeout gives workers extra headroom while scripts load over slow Wi-Fi
{
  const slowColdFactory = () => ({
    postMessage(payload) {
      if (payload.type === 'customMap') return;
      setTimeout(
        () => this.onmessage({data: {id: payload.id, status: 'success'}}),
        60
      );
    },
    terminate() {},
  });
  const m = new TerrainWorkerManager(1, {
    createWorker: slowColdFactory,
    jobTimeoutMs: 25,
    coldStartTimeoutMs: 120,
  });
  const first = await settle(m.requestChunk(0, 0));
  check(
    'slow cold-start worker survives within coldStartTimeoutMs instead of falling back',
    first === 'resolved' && m.isSupported && m.hasReplied,
    first
  );
  // Once warm (hasReplied === true), normal jobTimeoutMs (25ms) applies again
  const second = await settle(m.requestChunk(1, 0));
  check(
    'after first reply, warm jobTimeoutMs catches stuck jobs promptly',
    second.startsWith('rejected:'),
    second
  );
}

// 10. Cold-start failures before any worker replies don't spawn extra doomed fetches
{
  const {factory, made} = makeFactory(['error', 'error', 'error'], 'error');
  const m = new TerrainWorkerManager(3, {
    createWorker: factory,
    jobTimeoutMs: 50,
  });
  const results = await Promise.all(
    [0, 1, 2].map((i) => settle(m.requestChunk(i, 0)))
  );
  check(
    'cold-start failures disable pool without spawning extra replacement workers',
    !m.isSupported &&
      made.length === 3 &&
      results.every((r) => r.startsWith('rejected')),
    `made=${made.length}, supported=${m.isSupported}`
  );
}

// 11. Several jobs each while loading (setJobsEach), one each in flight
{
  const {factory, made} = makeFactory(['ok', 'ok']);
  const m = new TerrainWorkerManager(2, {
    createWorker: factory,
    jobTimeoutMs: 1000,
  });
  m.setJobsEach(3);
  const all = [];
  for (let i = 0; i < 10; i++) all.push(settle(m.requestChunk(i, 0)));
  check(
    'each worker is sent its share ahead of time, taking turns',
    made.every((w) => w.jobs === 3) &&
      m.jobQueue.length === 4 &&
      made[0].messages[0].chunkX + made[1].messages[0].chunkX === 1,
    made.map((w) => w.jobs).join()
  );
  m.setJobsEach(1);
  made[0].onmessage({
    data: {id: made[0].messages[0].id, status: 'success'},
  });
  check(
    'back at one each, a worker finishes what it has first',
    made[0].jobs === 3 && m.jobQueue.length === 4
  );
  const results = await Promise.all(all);
  check(
    'and every request resolves',
    results.every((r) => r === 'resolved') &&
      m.idleWorkers.length === 2 &&
      m.busyWorkers.size === 0,
    JSON.stringify(results)
  );
}

// 12. A worker that dies with several jobs loses only the one it was on
{
  const {factory} = makeFactory(['ok', 'dead']);
  const m = new TerrainWorkerManager(2, {
    createWorker: factory,
    jobTimeoutMs: 50,
  });
  m.setJobsEach(3);
  const results = await Promise.all(
    [0, 1, 2, 3, 4, 5, 6].map((i) => settle(m.requestChunk(i, 0)))
  );
  check(
    'a dead worker with several jobs loses one, and the rest are done',
    results.filter((r) => r.startsWith('rejected')).length === 1,
    JSON.stringify(results)
  );
}

if (failed) process.exit(1);
console.log('All terrain worker manager tests passed.');
