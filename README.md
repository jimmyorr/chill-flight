# Performance log

Daily counts from `scripts/perf-track.js` on main, preset mid, 844x390, seed pinned. Counts, not frame rates: the runner has no GPU.

## Latest: 2026-12-04, 2624401 Add a time slider to photo mode

| View | calls | tris | shadowCalls | shadowTris | instances | lateCompiles | programs | heapMB |
|---|---|---|---|---|---|---|---|---|
| land | 586 | 1,247,833 | 102 | 299,927 | 64,311 | 0 | 82 | 49.6 |
| forest | 515 (+0.2%) | 1,137,951 (+0.0%) | 62 | 208,367 | 59,407 | 0 | 82 | 49.6 (+0.4%) |
| swamp | 475 (-0.4%) | 1,107,107 (-0.2%) | 40 | 98,884 | 67,115 | 0 | 81 | 51.5 |
| sunset | 328 | 441,056 | 92 | 110,994 | 10,608 | 0 | 81 | 46.8 (-0.2%) |

## History (main pass triangles / draw calls / heap MB per view)

| Date | Commit | land | forest | swamp | sunset |
|---|---|---|---|---|---|
| 2026-12-04 | 2624401 | 1,247,833 / 586 / 49.6 | 1,137,951 / 515 / 49.6 | 1,107,107 / 475 / 51.5 | 441,056 / 328 / 46.8 |
| 2026-12-03 | d36c886 | 1,247,833 / 586 / 49.6 | 1,137,909 / 514 / 49.4 | 1,109,597 / 477 / 51.5 | 441,056 / 328 / 46.9 |
| 2026-12-01 | fe7c219 | 1,241,677 / 578 / 49.4 | 1,129,881 / 510 / 49.2 | 1,104,285 / 475 / 51.3 | 441,056 / 328 / 46.6 |
