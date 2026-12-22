// --- PHONE SPEED TEST: ORDER AND RESULTS ---
// Pure logic for perf-test.js. A phone gets hotter, and so slower, while a
// test runs, so every switched-off setting is measured between two runs with
// everything on, and compared with the average of those two. Each is measured
// twice, the second time in reverse order.

export const EVERYTHING_ON = 'on';

/** The runs, in order, for a list of settings to switch off. */
export function testOrder(ids) {
  const order = [EVERYTHING_ON];
  for (const id of [...ids, ...[...ids].reverse()]) {
    order.push(id, EVERYTHING_ON);
  }
  return order;
}

const mean = (list) => list.reduce((sum, x) => sum + x, 0) / list.length;

/**
 * Takes the finished runs ({id, ms, cpu}: average ms per frame and of CPU
 * work) in testOrder. Returns, for each setting, its frame time and how many
 * ms a frame switching it off saved, plus how much the everything-on runs
 * wandered: a saving smaller than that is noise.
 */
export function summarizeRuns(runs) {
  const base = runs.filter((run) => run.id === EVERYTHING_ON);
  const settings = new Map();
  runs.forEach((run, i) => {
    if (run.id === EVERYTHING_ON) return;
    const saved = (runs[i - 1].ms + runs[i + 1].ms) / 2 - run.ms;
    if (!settings.has(run.id)) settings.set(run.id, []);
    settings.get(run.id).push({...run, saved});
  });
  let noise = 0;
  for (let i = 1; i < base.length; i++) {
    noise = Math.max(noise, Math.abs(base[i].ms - base[i - 1].ms) / 2);
  }
  return {
    ms: mean(base.map((run) => run.ms)),
    cpu: mean(base.map((run) => run.cpu)),
    first: base[0].ms,
    last: base[base.length - 1].ms,
    noise,
    settings: [...settings].map(([id, list]) => ({
      id,
      ms: mean(list.map((run) => run.ms)),
      cpu: mean(list.map((run) => run.cpu)),
      saved: mean(list.map((run) => run.saved)),
    })),
  };
}
