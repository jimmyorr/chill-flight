// terrain-worker-manager.js
// Pool of terrain workers that generate chunk data off the main thread.
import {log} from './logger.js';

// A chunk takes tens of milliseconds once a worker is warm; a warm worker that
// hasn't answered in JOB_TIMEOUT_MS is treated as stuck and replaced. Before
// ANY worker has answered, allow extra cold-start headroom while the worker
// script downloads (longer in unbundled dev mode where 100+ main-thread modules
// queue ahead of it; shorter than the 40s splash watchdog in production so a
// stalled connection falls back to main-thread generation instead of hanging).
const JOB_TIMEOUT_MS = 10000;
const IS_DEV = typeof window !== 'undefined' && Boolean(window.__IS_DEV__);
const COLD_START_TIMEOUT_MS = IS_DEV ? 60000 : 20000;

// Vite recognizes this pattern and bundles the worker in production.
const createTerrainWorker = () =>
  new Worker(new URL('./terrain-worker.js', import.meta.url), {
    type: 'module',
  });

function defaultWorkerPoolSize() {
  const cores =
    (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
  const isMobile =
    typeof window !== 'undefined' &&
    ((typeof window.matchMedia === 'function' &&
      window.matchMedia('(any-pointer: coarse)').matches) ||
      (typeof navigator !== 'undefined' &&
        /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '')));
  // Phones typically have 2 performance + 4 efficiency cores, and each worker
  // compiles its own copy of terrain-gen.js + chill-flight-logic.js; 3 workers
  // keep mobile main thread smooth while finishing chunk queues 50% faster than 2.
  const maxPool = isMobile ? 3 : 4;
  return Math.max(1, Math.min(maxPool, cores - 1));
}

export class TerrainWorkerManager {
  // Tests pass a fake createWorker and a short jobTimeoutMs.
  constructor(
    workerCount = null,
    {
      createWorker = createTerrainWorker,
      jobTimeoutMs = JOB_TIMEOUT_MS,
      coldStartTimeoutMs = null,
    } = {}
  ) {
    this.createWorker = createWorker;
    this.jobTimeoutMs = jobTimeoutMs;
    this.coldStartTimeoutMs =
      coldStartTimeoutMs !== null
        ? coldStartTimeoutMs
        : jobTimeoutMs === JOB_TIMEOUT_MS
          ? COLD_START_TIMEOUT_MS
          : jobTimeoutMs;
    // Determine number of workers based on hardware (1-2 on mobile, 1-4 on desktop)
    this.poolSize = workerCount || defaultWorkerPoolSize();
    this.workers = [];
    this.idleWorkers = []; // with room for another job
    this.busyWorkers = new Map(); // worker -> its jobs, in the order sent
    // How many jobs each worker may have at once (see setJobsEach)
    this.jobsEach = 1;
    this.jobQueue = [];
    this.activeJobs = new Map();
    this.nextJobId = 0;
    // Until some worker has answered, repeated failures mean workers can't
    // run here at all (rather than one worker having died).
    this.hasReplied = false;
    this.failedWorkers = 0;
    this.completedJobs = 0;
    this.timedOutJobs = 0;
    // When the first job went out and came back (since the page opened)
    this.firstSentAt = 0;
    this.firstDoneAt = 0;
    // The custom heightmap the workers generate from (see setCustomMap)
    this.customMap = null;
    // The coast railway's line, found here for all of them (see setRail)
    this.rail = null;
    this.isSupported =
      createWorker !== createTerrainWorker ||
      (typeof window !== 'undefined' && window.Worker !== undefined);
    this.fallbackReason = this.isSupported ? null : 'unsupported';

    if (this.isSupported) {
      for (let i = 0; i < this.poolSize && this.isSupported; i++) {
        this._spawnWorker();
      }
    } else {
      log.warn(
        'Web Workers are not supported in this environment. Terrain generation will fall back to main thread.'
      );
    }
  }

  _spawnWorker() {
    try {
      const worker = this.createWorker();
      worker.onmessage = this._handleMessage.bind(this, worker);
      worker.onerror = this._handleError.bind(this, worker);
      if (this.customMap) {
        worker.postMessage({type: 'customMap', customMap: this.customMap});
      }
      if (this.rail) worker.postMessage({type: 'rail', rail: this.rail});
      this.workers.push(worker);
      this.idleWorkers.push(worker);
    } catch (err) {
      log.error('Failed to initialize terrain worker:', err);
      this._disable('init-error');
    }
  }

  _handleMessage(worker, e) {
    const {id, status, error} = e.data;
    const job = this.activeJobs.get(id);
    this.hasReplied = true;
    if (status === 'success') this.completedJobs++;
    this.firstDoneAt ||= performance.now();
    if (job) {
      this._releaseWorker(worker, job);
      this._watchWorker(worker);
      if (!job.cancelled) {
        if (status === 'success') {
          job.resolve(e.data);
        } else {
          job.reject(new Error(error || 'Worker job failed'));
        }
      }
    }
    this._processQueue();
  }

  _handleError(worker, err) {
    log.error('Terrain worker error:', err.message || err);
    this._failWorker(worker, new Error('Terrain worker error'), 'error');
  }

  // Rejects the worker's current job and puts any others it had been sent back
  // in the queue, then replaces the worker (or gives up on workers entirely if
  // none has ever answered).
  _failWorker(worker, reason, tag = 'error') {
    const [job, ...waiting] = this.busyWorkers.get(worker) ?? [];
    if (job) {
      this._releaseWorker(worker, job);
      if (!job.cancelled) job.reject(reason);
    }
    for (const next of waiting) {
      this._releaseWorker(worker, next);
      if (!next.cancelled) this.jobQueue.push(next);
    }
    worker.terminate();
    this.workers = this.workers.filter((w) => w !== worker);
    this.idleWorkers = this.idleWorkers.filter((w) => w !== worker);
    this.failedWorkers++;
    if (!this.hasReplied) {
      if (this.failedWorkers >= this.poolSize || this.workers.length === 0) {
        log.warn('Terrain workers never responded; generating on main thread.');
        this._disable(tag);
        return;
      }
      this._processQueue();
      return;
    }
    this._spawnWorker();
    this._processQueue();
  }

  _releaseWorker(worker, job) {
    clearTimeout(job.timer);
    this.activeJobs.delete(job.id);
    const jobs = (this.busyWorkers.get(worker) ?? []).filter((j) => j !== job);
    if (jobs.length) this.busyWorkers.set(worker, jobs);
    else this.busyWorkers.delete(worker);
    if (
      this.workers.includes(worker) &&
      !this.idleWorkers.includes(worker) &&
      jobs.length < this.jobsEach
    ) {
      this.idleWorkers.push(worker);
    }
  }

  // Gives the worker's current job (the first it was sent) its deadline
  _watchWorker(worker) {
    const job = this.busyWorkers.get(worker)?.[0];
    if (!job) return;
    clearTimeout(job.timer);
    job.timer = setTimeout(
      () => {
        this.timedOutJobs++;
        log.warn('Terrain worker timed out; replacing it.');
        this._failWorker(
          worker,
          new Error('Terrain worker timed out'),
          'timeout'
        );
      },
      this.hasReplied ? this.jobTimeoutMs : this.coldStartTimeoutMs
    );
  }

  // More than one job each keeps the workers going while the page itself is
  // too busy to hand out the next one, as it is while loading. In flight it
  // stays at one: a job sent can't be put off for a nearer piece of land
  setJobsEach(count) {
    if (count === this.jobsEach) return;
    this.jobsEach = count;
    this.idleWorkers = this.workers.filter(
      (w) => (this.busyWorkers.get(w)?.length ?? 0) < count
    );
    this._processQueue();
  }

  // The worker with the fewest jobs of those with room
  _takeWorker() {
    const load = (w) => this.busyWorkers.get(w)?.length ?? 0;
    let best = this.idleWorkers.length - 1;
    for (let i = best - 1; i >= 0; i--) {
      if (load(this.idleWorkers[i]) < load(this.idleWorkers[best])) best = i;
    }
    const worker = this.idleWorkers[best];
    if (load(worker) + 1 >= this.jobsEach) this.idleWorkers.splice(best, 1);
    return worker;
  }

  // Stops using workers: rejects every pending job so callers fall back.
  _disable(reasonTag = 'unavailable') {
    this.isSupported = false;
    if (!this.fallbackReason) this.fallbackReason = reasonTag;
    const reason = new Error('Terrain workers unavailable');
    const jobs = [...this.jobQueue, ...this.activeJobs.values()];
    this.jobQueue = [];
    this.activeJobs.clear();
    this.busyWorkers.clear();
    this.workers.forEach((w) => w.terminate());
    this.workers = [];
    this.idleWorkers = [];
    for (const job of jobs) {
      clearTimeout(job.timer);
      if (!job.cancelled) job.reject(reason);
    }
  }

  _processQueue() {
    if (this.jobQueue.length > 1 && this.idleWorkers.length > 0) {
      // Highest priority chunk first
      this.jobQueue.sort((a, b) => b.priority - a.priority);
    }
    while (this.jobQueue.length > 0 && this.idleWorkers.length > 0) {
      const job = this.jobQueue.shift();
      const worker = this._takeWorker();

      this.activeJobs.set(job.id, job);
      const jobs = this.busyWorkers.get(worker);
      this.busyWorkers.set(worker, [...(jobs ?? []), job]);
      if (!jobs) this._watchWorker(worker);
      this.firstSentAt ||= performance.now();
      worker.postMessage(job.payload, job.transferables);
    }
  }

  getDiagnostics() {
    return {
      supported: this.isSupported,
      hasReplied: this.hasReplied,
      poolSize: this.poolSize,
      active: this.workers.length,
      busy: this.busyWorkers.size,
      queued: this.jobQueue.length,
      completed: this.completedJobs,
      timeouts: this.timedOutJobs,
      fallbackReason: this.fallbackReason,
    };
  }

  // Workers have their own copy of ChillFlightLogic, so a custom heightmap
  // loaded on the main thread is sent to each (and to replacements). Chunks
  // requested after this call use it; cancel earlier requests.
  setCustomMap(customMap) {
    this.customMap = customMap;
    for (const worker of this.workers) {
      worker.postMessage({type: 'customMap', customMap});
    }
  }

  // The coast railway (ChillFlightLogic.railToGive), sent the same way
  setRail(rail) {
    if (!rail || rail === this.rail) return;
    this.rail = rail;
    for (const worker of this.workers) worker.postMessage({type: 'rail', rail});
  }

  requestChunk(chunkX, chunkZ, options = {}) {
    if (!this.isSupported) {
      return Promise.reject(new Error('Web Workers not supported'));
    }

    return new Promise((resolve, reject) => {
      const jobId = this.nextJobId++;

      const payload = {
        id: jobId,
        chunkX,
        chunkZ,
        segments: options.segments !== undefined ? options.segments : 40,
        chunkSize: options.chunkSize !== undefined ? options.chunkSize : 1500,
        elevParams: options.elevParams || {
          WATER_LEVEL: 40,
          MOUNTAIN_LEVEL: 180,
          MAP_WORLD_SIZE: 10000,
          MAP_HEIGHT_SCALE: 400,
        },
        worldSeed: options.worldSeed !== undefined ? options.worldSeed : 1,
        forceIslandType: options.forceIslandType,
        forceContinent: options.forceContinent,
        xmas: options.xmas,
        xmasDay: options.xmasDay,
        enableObjects: options.enableObjects !== false,
        morphGrid: options.morphGrid,
        findClearings: options.findClearings,
        terrainOnly: Boolean(options.terrainOnly),
      };

      const job = {
        id: jobId,
        // 'near' for regular chunks; 'far' for the distant terrain ring,
        // whose jobs keep their own priority and aren't cancelled with near
        // chunks that share their coordinates.
        kind: options.kind || 'near',
        priority: options.priority !== undefined ? options.priority : 0,
        payload,
        transferables: options.transferables || [],
        resolve,
        reject,
        cancelled: false,
        timer: null,
      };

      this.jobQueue.push(job);
      this._processQueue();
    });
  }

  // Update priorities of pending near-chunk jobs
  updatePriorities(scoringFn) {
    for (let i = 0; i < this.jobQueue.length; i++) {
      const job = this.jobQueue[i];
      if (job.kind !== 'near') continue;
      job.priority = scoringFn(job.payload.chunkX, job.payload.chunkZ);
    }
  }

  // Cancel pending or active requests for a specific chunk
  cancelJob(chunkX, chunkZ, kind = 'near') {
    this.cancelRequests((x, z) => x === chunkX && z === chunkZ, kind);
  }

  // Cancel pending or active requests of one kind matching a predicate
  cancelRequests(predicate, kind = 'near') {
    const matches = (job) =>
      job.kind === kind && predicate(job.payload.chunkX, job.payload.chunkZ);
    this.jobQueue = this.jobQueue.filter((job) => {
      if (matches(job)) {
        job.cancelled = true;
        return false;
      }
      return true;
    });
    for (const job of this.activeJobs.values()) {
      if (matches(job)) job.cancelled = true;
    }
  }
}

export const terrainWorkerManager = new TerrainWorkerManager();
