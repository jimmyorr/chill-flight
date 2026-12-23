// --- ADAPTIVE RESOLUTION RULES ---
// Decides how sharply to draw from how long frames take. Pure logic, so the
// rules can be tested without a renderer; game-performance.js applies the
// result.

export const RESOLUTION_SCALING = {
  CALM_MS: 17.34, // 60 fps with a little slack
  SLOW_MS: 19.2, // ~52 fps
  VERY_SLOW_MS: 33.33, // 30 fps
  // Discrete 0.125 tiers down to 0.75x (1.5x DPR on a 2x Retina screen,
  // matching Mid sharpness) avoid repeated MSAA canvas reallocations
  MIN: 0.75,
  STEP: 0.125,
  // A slow spell has to last this long (in frames): land loading in makes a
  // second or two slow whatever the resolution, and a Pixel that ran as fast
  // at full sharpness was kept at 0.75 by those
  SLOW_FRAMES: 120,
  FAILED_FRAMES: 75,
  STEP_UP_WAIT: 360, // ~6s at steady 60 FPS before stepping back up
  // Each resize stalls a frame for ~50-70 ms (Mac, 2x Retina), and under a
  // 60 fps cap a full-resolution frame always looks "calm", so a machine on
  // the edge stepped up and back down every ~30 s. Each failed step up
  // doubles the wait, up to 5 minutes
  MAX_WAIT: 18000,
  FAILED_WITHIN: 600, // a drop this soon after a step up means it failed
  // A step down has to earn its blur. Frames limited by something other than
  // pixels (draw calls, or iOS holding the page to 30 fps in Low Power Mode)
  // don't get faster at a lower resolution, so the step is undone when it
  // saves less than this share of what the missing pixels would
  MIN_PAYOFF: 0.4,
  TRIAL_FRAMES: 80,
  HOLD: 900, // ~15s without another try, doubling each time it doesn't pay
  // Frame times are capped at 50 ms, so before and after can't be compared
  // close to that
  COMPARABLE_MS: 45,
};

const R = RESOLUTION_SCALING;

export class ResolutionScaler {
  constructor() {
    this.reset();
  }

  reset() {
    this.multiplier = 1;
    this._calm = 0;
    this._slow = 0; // frames of this slow spell so far
    this._slowSum = 0; // and their times
    this._stepUpWait = R.STEP_UP_WAIT;
    this._sinceStepUp = Infinity;
    this._trial = null;
    this._hold = 0;
    this._holdWait = R.HOLD;
  }

  /** Counts a frame, including those spent settling after a resize. */
  tick() {
    this._sinceStepUp++;
    if (this._hold > 0) this._hold--;
  }

  /**
   * Takes the rolling average frame time (ms), once per settled frame.
   * Returns true when `multiplier` changed.
   */
  update(avgMs) {
    if (this._trial) return this._judge(avgMs);

    if (avgMs > R.SLOW_MS) {
      this._slow++;
      this._slowSum += avgMs;
      // (Right after a step up there's less doubt about the reason)
      const enough =
        this._sinceStepUp < R.FAILED_WITHIN ? R.FAILED_FRAMES : R.SLOW_FRAMES;
      if (this._slow < enough) return false;
      const before = this._slowSum / this._slow;
      this._calm = this._slow = this._slowSum = 0;
      if (this.multiplier <= R.MIN || this._hold > 0) return false;
      if (this._sinceStepUp < R.FAILED_WITHIN) {
        this._stepUpWait = Math.min(R.MAX_WAIT, this._stepUpWait * 2);
      }
      const from = this.multiplier;
      const steps = before > R.VERY_SLOW_MS ? 2 : 1;
      this.multiplier = Math.max(R.MIN, from - R.STEP * steps);
      if (before < R.COMPARABLE_MS) {
        this._trial = {from, before, sum: 0, frames: 0};
      }
      return true;
    }

    this._slow = this._slowSum = 0;
    if (this.multiplier >= 1) return false;
    // Between slow and calm there is some room, so sharpness comes back at
    // half the pace. Waiting for a steady 60 left a phone that runs at 55
    // blurry for good after one slow stretch
    this._calm += avgMs <= R.CALM_MS ? 1 : 0.5;
    if (this._calm < this._stepUpWait) return false;
    this._calm = 0;
    this._sinceStepUp = 0;
    this.multiplier = Math.min(1, this.multiplier + R.STEP);
    return true;
  }

  /** Did the last step down make frames faster? Undoes it if not. */
  _judge(avgMs) {
    const trial = this._trial;
    trial.sum += avgMs;
    if (++trial.frames < R.TRIAL_FRAMES) return false;
    this._trial = null;
    const saved = 1 - trial.sum / trial.frames / trial.before;
    const fewerPixels = 1 - (this.multiplier / trial.from) ** 2;
    if (saved >= fewerPixels * R.MIN_PAYOFF) {
      this._holdWait = R.HOLD;
      return false;
    }
    this.multiplier = trial.from;
    this._hold = this._holdWait;
    this._holdWait = Math.min(R.MAX_WAIT, this._holdWait * 2);
    return true;
  }
}
