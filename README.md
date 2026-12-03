# Performance log

Daily counts from `scripts/perf-track.js` on main, preset mid, 844x390, seed pinned. Counts, not frame rates: the runner has no GPU.

## Latest: 2026-12-03, d36c886 Release v1.3.2

| View | calls | tris | shadowCalls | shadowTris | instances | lateCompiles | programs | heapMB |
|---|---|---|---|---|---|---|---|---|
| land | 586 (+1.4%) | 1,247,833 (+0.5%) | 102 | 299,927 | 64,311 (+0.2%) | 0 | 82 (+1.2%) | 49.6 (+0.4%) |
| forest | 514 (+0.8%) | 1,137,909 (+0.7%) | 62 | 208,367 (-0.0%) | 59,407 (+0.3%) | 0 | 82 (+1.2%) | 49.4 (+0.4%) |
| swamp | 477 (+0.4%) | 1,109,597 (+0.5%) | 40 | 98,884 (+0.2%) | 67,115 (+0.1%) | 0 | 81 (+1.3%) | 51.5 (+0.4%) |
| sunset | 328 | 441,056 | 92 | 110,994 | 10,608 | 0 | 81 (+1.3%) | 46.9 (+0.6%) |

## History (main pass triangles / draw calls / heap MB per view)

| Date | Commit | land | forest | swamp | sunset |
|---|---|---|---|---|---|
| 2026-12-03 | d36c886 | 1,247,833 / 586 / 49.6 | 1,137,909 / 514 / 49.4 | 1,109,597 / 477 / 51.5 | 441,056 / 328 / 46.9 |
| 2026-12-01 | fe7c219 | 1,241,677 / 578 / 49.4 | 1,129,881 / 510 / 49.2 | 1,104,285 / 475 / 51.3 | 441,056 / 328 / 46.6 |
