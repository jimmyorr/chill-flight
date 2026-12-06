# Performance log

Daily counts from `scripts/perf-track.js` on main, preset mid, 844x390, seed pinned. Counts, not frame rates: the runner has no GPU.

## Latest: 2026-12-06, fb60234 Rebalance multiplayer modes across aircraft speeds and polish shared HUD markers

| View | calls | tris | shadowCalls | shadowTris | instances | lateCompiles | programs | heapMB |
|---|---|---|---|---|---|---|---|---|
| land | 586 | 1,247,833 | 102 | 299,927 | 64,311 | 0 | 83 (+1.2%) | 50 (+2.2%) |
| forest | 514 | 1,137,909 | 62 | 208,367 | 59,407 | 0 | 83 (+1.2%) | 50 (+1.0%) |
| swamp | 475 | 1,107,065 | 40 | 98,884 | 67,115 | 0 | 82 (+1.2%) | 51.9 (+1.2%) |
| sunset | 328 | 441,014 | 92 | 110,994 | 10,608 | 0 | 82 (+1.2%) | 47.3 (+0.9%) |

## History (main pass triangles / draw calls / heap MB per view)

| Date | Commit | land | forest | swamp | sunset |
|---|---|---|---|---|---|
| 2026-12-06 | fb60234 | 1,247,833 / 586 / 50 | 1,137,909 / 514 / 50 | 1,107,065 / 475 / 51.9 | 441,014 / 328 / 47.3 |
| 2026-12-05 | a96e8a7 | 1,247,833 / 586 / 48.9 | 1,137,909 / 514 / 49.5 | 1,107,065 / 475 / 51.3 | 441,014 / 328 / 46.9 |
| 2026-12-04 | 2624401 | 1,247,833 / 586 / 49.6 | 1,137,951 / 515 / 49.6 | 1,107,107 / 475 / 51.5 | 441,056 / 328 / 46.8 |
| 2026-12-03 | d36c886 | 1,247,833 / 586 / 49.6 | 1,137,909 / 514 / 49.4 | 1,109,597 / 477 / 51.5 | 441,056 / 328 / 46.9 |
| 2026-12-01 | fe7c219 | 1,241,677 / 578 / 49.4 | 1,129,881 / 510 / 49.2 | 1,104,285 / 475 / 51.3 | 441,056 / 328 / 46.6 |
