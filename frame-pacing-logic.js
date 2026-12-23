// --- FRAME PACING ---
// The browser stamps each frame with the time of the screen refresh it
// starts on, but on Macs (and some phones) the stamps wobble by a
// millisecond or so either side while the screen itself still shows a new
// picture exactly every refresh. Stepping the world by the stamps then moves
// it 15.7 ms one frame and 17.6 ms the next while each picture stays up for
// 16.7 ms, so nearby trees and ground judder a little at a steady speed.
// This learns the screen's refresh time from recent frames and rounds each
// frame's length to a whole number of refreshes when it is that close,
// carrying any leftover into the next frame so game time never drifts from
// the clock. Frames that aren't near a whole number of refreshes (an uneven
// screen, a stall) keep their own length.

// Refresh rates a screen might run at (Hz)
const RATES = [30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 240];
// How many recent frame lengths the refresh estimate looks at
const WINDOW = 31;
// A frame within this share of a refresh of a whole number of refreshes is
// rounded to it
const SNAP = 0.15;
// The median frame must be within this share of a known rate's refresh
const MATCH = 0.06;

export function createFramePacer() {
  return {gaps: [], period: 0, carry: 0};
}

function estimatePeriod(gaps) {
  if (gaps.length < 8) return 0;
  const sorted = [...gaps].sort((a, b) => a - b);
  const median = sorted[sorted.length >> 1];
  for (const hz of RATES) {
    const p = 1000 / hz;
    if (Math.abs(median - p) >= p * MATCH) continue;
    // Most frames must land near whole refreshes, or the screen isn't
    // keeping a steady beat (a variable refresh display) and nothing snaps
    let near = 0;
    for (const g of gaps) {
      const n = Math.round(g / p);
      if (n >= 1 && Math.abs(g - n * p) <= p * SNAP) near++;
    }
    return near * 3 >= gaps.length * 2 ? p : 0;
  }
  return 0;
}

/**
 * The length (ms) to step the world by for a frame that came `rawMs` after
 * the last one (by the browser's timestamps).
 */
export function paceFrame(pacer, rawMs) {
  if (!(rawMs > 0)) return rawMs;
  pacer.gaps.push(rawMs);
  if (pacer.gaps.length > WINDOW) pacer.gaps.shift();
  pacer.period = estimatePeriod(pacer.gaps);
  const p = pacer.period;
  if (!p) {
    pacer.carry = 0;
    return rawMs;
  }
  const want = rawMs + pacer.carry;
  const n = Math.round(want / p);
  if (n < 1 || n > 4 || Math.abs(want - n * p) > p * SNAP) {
    pacer.carry = 0;
    return rawMs;
  }
  const snapped = n * p;
  pacer.carry = want - snapped;
  return snapped;
}

export function resetFramePacer(pacer) {
  pacer.gaps.length = 0;
  pacer.period = 0;
  pacer.carry = 0;
}

// --- FRAME LIMIT ---
// Fast screens don't need every refresh drawn: 60 fps looks smooth and spares
// the battery. But a limit can only skip whole refreshes, and dropping every
// other one of a 90 Hz screen leaves 45. So it draws every refresh, every
// second one and so on, whichever is the fewest that still gives about 60.
const ENOUGH_FPS = 58;

export function createFrameLimiter() {
  return {gaps: [], last: 0, drawn: 0};
}

/** Whether to draw at this refresh (ms, the browser's timestamp). */
export function isFrameDue(limiter, now) {
  const gap = now - limiter.last;
  limiter.last = now;
  if (gap > 0) limiter.gaps.push(gap);
  if (limiter.gaps.length > WINDOW) limiter.gaps.shift();
  // On a phone too slow for its screen this reads long, and nothing is skipped
  const sorted = [...limiter.gaps].sort((a, b) => a - b);
  const refresh = sorted[sorted.length >> 1] ?? 0;
  const every = Math.max(1, Math.floor(1000 / ENOUGH_FPS / (refresh || 1000)));
  const since = now - limiter.drawn;
  // Half a refresh of slack either way for stamps that wobble
  if (since > 0 && since < (every - 0.5) * refresh) return false;
  limiter.drawn = now;
  return true;
}
