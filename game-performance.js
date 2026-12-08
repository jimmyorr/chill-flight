// --- DYNAMIC PERFORMANCE SCALING ---
import {renderer} from './sky.js';
import {chunks} from './terrain-geometry.js';
import {state} from './state.js';
import {ChillFlightLogic} from './chill-flight-logic.js';

class DynamicPerformanceMonitor {
  constructor() {
    this.windowSize = 30;
    this.frameTimeRing = new Float32Array(this.windowSize);
    this.ringIndex = 0;
    this.ringSum = 0;
    this.ringCount = 0;

    // Config (in ms/frame)
    this.targetFrameTime = 16.67; // 60 FPS
    this.slightlyOverloaded = 19.2; // ~52 FPS
    this.moderatelyOverloaded = 25; // 40 FPS
    this.severelyOverloaded = 33.33; // 30 FPS

    // Prop distances (houses, barns, boats) aren't scaled under load:
    // pulling them in made houses visibly pop in close by (#81)
    this.cooldownFrames = 0;
    this.cooldownMax = 60; // Wait ~1s after resizing so swapchain reallocation settles

    // Dynamic resolution scaling (DRS) state: discrete 0.125 tiers down to
    // 0.75x (1.5x DPR on a 2x Retina screen, matching Mid sharpness) avoid
    // repeated MSAA canvas reallocations while eliminating the 40-52 FPS dead zone
    this.pixelRatioMultiplier = 1.0;
    this._minPixelRatioMult = 0.75;
    this._calmFrames = 0;
    this._stepUpWait = 360; // ~6s at steady 60 FPS before stepping back up
    this._sinceLastStepUp = Infinity;
    // Each resize stalls a frame for ~50-70 ms (Mac, 2x Retina), and under a
    // 60 fps cap a full-resolution frame always looks "calm", so a machine on
    // the edge stepped up and back down every ~30 s. Each failed step up
    // doubles the wait, up to 5 minutes
    this._maxStepUpWait = 18000;

    // Shadows update every frame while the sun is up (0 = off at night). They
    // aren't throttled under load: the plane's shadow visibly steps along
    // when the map is only redrawn every few frames
    this.shadowCadence = 1;
    this._frameCount = 0;
    this._nightCulling = false; // True while the sun is down (sunLightFactor < 0.05)

    // Chunk budget state
    this._chunkBudgetMs = 4.0; // Default 4ms per frame
  }

  update(delta) {
    // One long hitch (a chunk build, a shader compile, GC) is capped so it
    // can't lift the 30-frame average past slightlyOverloaded on its own:
    // dropping resolution doesn't help a hitch, and stepping back up takes
    // seconds. Sustained load (every frame slow) still reads in full.
    const frameTimeMs = Math.min(delta * 1000, 50);
    this._frameCount++;

    if (this.ringCount < this.windowSize) {
      this.ringSum += frameTimeMs;
      this.ringCount++;
    } else {
      this.ringSum += frameTimeMs - this.frameTimeRing[this.ringIndex];
    }
    this.frameTimeRing[this.ringIndex] = frameTimeMs;
    this.ringIndex = (this.ringIndex + 1) % this.windowSize;

    if (this._sinceLastStepUp < 1e6) this._sinceLastStepUp++;

    if (this.cooldownFrames > 0) {
      this.cooldownFrames--;
      return;
    }
    if (!ChillFlightLogic.ADAPTIVE_QUALITY) return;

    if (this.ringCount >= this.windowSize) {
      const avgFrameTime = this.ringSum / this.ringCount;
      let changed = false;

      // --- Dynamic resolution scaling (DRS) ---
      if (avgFrameTime > this.severelyOverloaded) {
        this._calmFrames = 0;
        if (this.pixelRatioMultiplier > this._minPixelRatioMult) {
          if (this._sinceLastStepUp < 600) {
            this._stepUpWait = Math.min(
              this._maxStepUpWait,
              this._stepUpWait * 2
            );
          }
          this.pixelRatioMultiplier = Math.max(
            this._minPixelRatioMult,
            this.pixelRatioMultiplier - 0.25
          );
          changed = true;
        }
      } else if (avgFrameTime > this.slightlyOverloaded) {
        this._calmFrames = 0;
        if (this.pixelRatioMultiplier > this._minPixelRatioMult) {
          if (this._sinceLastStepUp < 600) {
            this._stepUpWait = Math.min(
              this._maxStepUpWait,
              this._stepUpWait * 2
            );
          }
          this.pixelRatioMultiplier = Math.max(
            this._minPixelRatioMult,
            this.pixelRatioMultiplier - 0.125
          );
          changed = true;
        }
      } else if (avgFrameTime <= this.targetFrameTime * 1.04) {
        if (this.pixelRatioMultiplier < 1.0) {
          this._calmFrames++;
          if (this._calmFrames >= this._stepUpWait) {
            this._calmFrames = 0;
            this._sinceLastStepUp = 0;
            this.pixelRatioMultiplier = Math.min(
              1.0,
              this.pixelRatioMultiplier + 0.125
            );
            changed = true;
          }
        }
      } else {
        this._calmFrames = 0;
      }

      // --- Chunk budget scaling ---
      if (avgFrameTime > this.severelyOverloaded) {
        this._chunkBudgetMs = 1.0;
      } else if (avgFrameTime > this.moderatelyOverloaded) {
        this._chunkBudgetMs = 2.0;
      } else if (avgFrameTime > this.slightlyOverloaded) {
        this._chunkBudgetMs = 3.0;
      } else {
        this._chunkBudgetMs = 4.0;
      }

      if (changed) {
        // Flush the ring so the one-time WebGL canvas reallocation frame
        // doesn't poison the rolling average into cascading extra steps
        this.ringIndex = 0;
        this.ringSum = 0;
        this.ringCount = 0;
        this.applyDRS();
        this.cooldownFrames = this.cooldownMax;
      }
    }
  }

  /**
   * Forgets the frame times so far and goes back to full resolution. Called
   * when loading finishes: generating terrain makes loading frames slow, so
   * resolution had dropped, and stepping it back up resized the canvas a few
   * times in the first seconds of flight.
   */
  reset() {
    this.ringIndex = 0;
    this.ringSum = 0;
    this.ringCount = 0;
    this.cooldownFrames = 0;
    this._calmFrames = 0;
    this._stepUpWait = 360;
    this._sinceLastStepUp = Infinity;
    this._chunkBudgetMs = 4.0;
    if (this.pixelRatioMultiplier !== 1.0) {
      this.pixelRatioMultiplier = 1.0;
      this.applyDRS();
    }
  }

  /**
   * Update night culling state. Call each frame with the current sunLightFactor.
   * When it is < 0.05, shadows are entirely skipped (no shadow pass at all).
   */
  updateSunLight(sunLightFactor) {
    this._nightCulling = sunLightFactor < 0.05;
    this.shadowCadence = this._nightCulling ? 0 : 1;
  }

  /**
   * Returns true if the shadow map should be updated this frame.
   * When cadence is 0 (night culling), always returns false.
   */
  shouldUpdateShadows() {
    if (this.shadowCadence === 0) return false;
    return this._frameCount % this.shadowCadence === 0;
  }

  /**
   * Returns the chunk generation time budget in ms for this frame.
   * During the loading screen, the caller should use 33ms instead.
   */
  getChunkBudget() {
    return this._chunkBudgetMs;
  }

  /**
   * Apply DRS by adjusting the renderer's pixel ratio relative to the base.
   */
  applyDRS() {
    if (renderer && renderer.xr && renderer.xr.isPresenting) {
      return; // Do not manipulate pixel ratio while WebXR manages stereo framebuffers
    }
    const baseRatio =
      typeof state._basePixelRatio !== 'undefined'
        ? state._basePixelRatio
        : 1.0;
    const effectiveRatio = baseRatio * this.pixelRatioMultiplier;
    if (renderer) {
      renderer.setPixelRatio(effectiveRatio);
    }
  }

  getEffectiveLOD() {
    const baseLOD =
      state.manualPropLOD !== undefined
        ? state.manualPropLOD
        : typeof state.PROP_LOD_DISTANCE !== 'undefined'
          ? state.PROP_LOD_DISTANCE
          : 4200;
    return baseLOD;
  }

  getSmoothedFrameTime() {
    return this.ringCount > 0 ? this.ringSum / this.ringCount : 0;
  }

  getAvgFPS() {
    if (this.ringCount === 0) return 0;
    const avgMs = this.ringSum / this.ringCount;
    return avgMs > 0 ? Math.round(1000 / avgMs) : 0;
  }

  get1PercentLowFPS() {
    if (this.ringCount === 0) return 0;
    const count = this.ringCount;
    const slice = new Float32Array(count);
    slice.set(this.frameTimeRing.subarray(0, count));
    slice.sort();
    const p1Count = Math.max(1, Math.floor(count * 0.05));
    let sum = 0;
    for (let i = count - p1Count; i < count; i++) {
      sum += slice[i];
    }
    const worstMs = sum / p1Count;
    return worstMs > 0 ? Math.round(1000 / worstMs) : 0;
  }

  applyEffectiveLOD() {
    const newLOD = this.getEffectiveLOD();
    // Apply to every loaded chunk (the chunks map from terrain-geometry.js)
    const chunkMap = chunks;
    if (chunkMap) {
      chunkMap.forEach((chunk) => {
        if (
          chunk.userData.objectsGroup &&
          chunk.userData.objectsGroup.levels &&
          chunk.userData.objectsGroup.levels.length > 1
        ) {
          chunk.userData.objectsGroup.levels[1].distance = newLOD;
        }
      });
    }
  }
}

export const performanceMonitor = new DynamicPerformanceMonitor();

// Disable automatic shadow map updates; DynamicPerformanceMonitor controls the cadence
if (renderer) {
  renderer.shadowMap.autoUpdate = false;
}

// Start loop
