// --- PHONE SPEED TEST: ORDER AND RESULTS ---
// Pure logic for perf-test.js. A phone that gets hot runs at less than half
// its speed within a minute, and in jumps, which hid every difference between
// runs of a few seconds. So each setting is on for only a burst of frames at a
// time, in rounds: every round has a burst of each in a new shuffled order,
// and is compared only with the everything-on burst of the same round.

export const EVERYTHING_ON = 'on';

/** The bursts of one round, shuffled; `random` returns 0 to 1. */
export function shuffledRound(ids, random) {
  const round = [EVERYTHING_ON, ...ids];
  for (let i = round.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [round[i], round[j]] = [round[j], round[i]];
  }
  return round;
}

/** Seeded random numbers, so every phone gets the same order. */
export function seededRandom(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function median(list) {
  const sorted = [...list].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[half]
    : (sorted[half - 1] + sorted[half]) / 2;
}

/**
 * Takes the finished rounds (each a Map of setting to ms per frame). Returns
 * the everything-on frame time, at the start and end too, and for each
 * setting the ms a frame it saved, give or take `error` (about 95% sure).
 * Medians, so a round in which the phone changed speed doesn't count for much.
 */
export function summarizeRounds(rounds, ids) {
  const base = rounds.map((round) => round.get(EVERYTHING_ON));
  const edge = Math.min(3, base.length);
  return {
    ms: median(base),
    first: median(base.slice(0, edge)),
    last: median(base.slice(-edge)),
    settings: ids.map((id) => {
      const saved = rounds.map((round, i) => base[i] - round.get(id));
      const middle = median(saved);
      const spread = 1.48 * median(saved.map((x) => Math.abs(x - middle)));
      return {
        id,
        saved: middle,
        error: (2 * 1.25 * spread) / Math.sqrt(saved.length),
      };
    }),
  };
}

/** An ordinary flight's frame times (ms between frames), summed up. */
export function summarizeFlight(gaps) {
  const sorted = [...gaps].sort((a, b) => a - b);
  const at = (share) =>
    Math.round((sorted[Math.floor((sorted.length - 1) * share)] ?? 0) * 10) /
    10;
  const every10s = [];
  let total = 0;
  let ms = 0;
  let frames = 0;
  for (const gap of gaps) {
    total += gap;
    ms += gap;
    frames++;
    if (ms < 10000) continue;
    every10s.push(Math.round((frames * 1000) / ms));
    ms = frames = 0;
  }
  return {
    frames: gaps.length,
    fps: total ? Math.round((gaps.length * 10000) / total) / 10 : 0,
    every10s,
    median: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    longest: Math.round(at(1)),
    slow: gaps.filter((gap) => gap > 25).length, // missed a 60 fps screen's beat
  };
}
