// Named camera views shared by the screenshot and audit scripts, so a
// before/after shot and a perf measurement can use the same spot by name:
//   node scripts/shot.js out.jpg forest swamp
//   VIEWS=land,swamp node scripts/audit-render.js
// Each is a set of the game's URL parameters (see README). With freecam the
// plane is placed there too, so full-detail terrain loads around the view.

// Pinned so numbers and shots compare across days (the seed defaults to the
// date). Pass seed= in a query to use another world.
export const AUDIT_SEED = 20260928;

export const VIEWS = {
  land: 'x=0&y=413&z=0&heading=45&pitch=-4&tod=0.614&clouds=0.2',
  landHigh: 'x=0&y=2500&z=0&heading=45&pitch=-15&tod=0.614&clouds=0.2',
  forest: 'x=-3000&y=330&z=-6000&heading=160&pitch=-8&tod=0.45&clouds=0.3',
  forestHigh:
    'x=-3000&y=2500&z=-6000&heading=160&pitch=-15&tod=0.45&clouds=0.3',
  mtn: 'x=-2000&y=600&z=-2500&heading=20&pitch=-3&tod=0.5&clouds=0.3',
  sunset: 'x=30000&y=420&z=3000&heading=-90&pitch=-3&tod=0.735&clouds=0.45',
  swamp: 'x=-9000&y=250&z=8000&heading=0&pitch=-6&tod=0.5&clouds=0.2',
  swampLow: 'x=-9000&y=60&z=8000&heading=90&pitch=-3&tod=0.5&clouds=0.2',
  down: 'x=-3000&y=1200&z=-6000&heading=160&pitch=-89&tod=0.45&clouds=0.3',
  // Snowy north forest: X = -3000, Z = -16500 (3.30 North, 0.60 West)
  snow: 'x=-3000&y=240&z=-16500&heading=20&pitch=-8&tod=0.48&clouds=0.25',
  // Far north pack ice margin (icebergs/floes/penguins): X = 0, Z = -39000 (7.80 North, 0.00 East)
  packIce: 'x=0&y=230&z=-39000&heading=15&pitch=-8&tod=0.45&clouds=0.2',
  // Arid south desert (cacti/joshua trees/adobe): X = -10500, Z = 19500 (3.90 South, 2.10 West)
  desert: 'x=-10500&y=280&z=19500&heading=140&pitch=-8&tod=0.55&clouds=0.1',
  // Grand Canyon gorge & river: X = 3000, Z = 18000 (3.60 South, 0.60 East)
  canyon: 'x=3000&y=480&z=18000&heading=165&pitch=-10&tod=0.58&clouds=0.15',
  // Midway market town (peak urban density): X = -3872, Z = 2163 (0.43 South, 0.77 West)
  town: 'x=-3872&y=270&z=2163&heading=45&pitch=-12&tod=0.52&clouds=0.2',
  // Lake District west: X = -18000, Z = 0 (0.00 North, 3.60 West)
  lakes: 'x=-18000&y=220&z=0&heading=-60&pitch=-8&tod=0.5&clouds=0.25',
  // Stone wall country & farmland: X = -6000, Z = 0 (0.00 North, 1.20 West)
  walls: 'x=-6000&y=580&z=0&heading=120&pitch=-10&tod=0.52&clouds=0.25',
  // Eastern alien basalt & mushrooms: X = 58500, Z = 0 (0.00 North, 11.70 East)
  alienEast: 'x=58500&y=540&z=0&heading=-110&pitch=-8&tod=0.5&clouds=0.2',
  // Western alien crystal spires: X = -61500, Z = 3000 (0.60 South, 12.30 West)
  alienWest: 'x=-61500&y=630&z=3000&heading=70&pitch=-10&tod=0.5&clouds=0.2',
  // Christmas village (xmas=full): X = -3250, Z = -18100 (3.62 North, 0.65 West)
  xmas: 'x=-3250&y=290&z=-18100&heading=30&pitch=-12&tod=0.55&clouds=0.2&xmas=full',
};

// Ordered single-tab multi-biome memory tour (starts and returns to land)
export const TOUR_VIEWS = [
  'land',
  'town',
  'forest',
  'snow',
  'packIce',
  'swamp',
  'desert',
  'alienEast',
  'alienWest',
  'land',
];

// A view name, or a query used as is
export function viewQuery(nameOrQuery) {
  return VIEWS[nameOrQuery] ?? nameOrQuery;
}

// The query an audit opens: frozen time, no weather or traffic, full preset
// quality (no adaptive scaling), the pinned seed, the preset, the view, then
// any extra parameters (later ones win).
export function auditQuery(view, {preset = 'mid', extra = ''} = {}) {
  const q = new URLSearchParams(
    `freecam=true&seed=${AUDIT_SEED}&timeSpeed=0&weather=none&traffic=0&adaptive=0&preset=${preset}`
  );
  for (const part of [viewQuery(view), extra]) {
    for (const [k, v] of new URLSearchParams(part)) q.set(k, v);
  }
  return q.toString();
}

// Moves the plane 30 units below the free camera (out of the shot, while
// centering prop LOD and the far-terrain ring on the view) and waits until
// chunks and the far-terrain ring finish loading.
export async function settleAuditView(page, checkMs = 1000) {
  await page.evaluate(async (ms) => {
    const {state} = await window.gameModule('state.js');
    const {planeGroup} = await window.gameModule('airplane.js');
    const {camera} = await window.gameModule('sky.js');
    const tg = await window.gameModule('terrain-geometry.js');
    const t0 = performance.now();
    let stable = 0;
    let last = -1;
    while (performance.now() - t0 < 300000) {
      planeGroup.position.set(
        camera.position.x,
        camera.position.y - 30,
        camera.position.z
      );
      await new Promise((r) => setTimeout(r, ms));
      const n = tg.chunks.size;
      const done =
        state.chunkQueue.length === 0 &&
        n === last &&
        document.body.dataset.farReady === '1';
      stable = done ? stable + 1 : 0;
      last = n;
      if (stable >= 4) break;
    }
  }, checkMs);
}
