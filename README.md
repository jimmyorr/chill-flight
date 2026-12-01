# Performance log

Daily counts from `scripts/perf-track.js` on main, preset mid, 844x390, seed pinned. Counts, not frame rates: the runner has no GPU.

## Latest: 2026-12-01, fe7c219 Add a daily perf check that logs render counts to a perf-log branch

| View | calls | tris | shadowCalls | shadowTris | instances | lateCompiles | programs | heapMB |
|---|---|---|---|---|---|---|---|---|
| land | 578 | 1,241,677 | 102 | 299,927 | 64,188 | 0 | 81 | 49.4 |
| forest | 510 | 1,129,881 | 62 | 208,385 | 59,250 | 0 | 81 | 49.2 |
| swamp | 475 | 1,104,285 | 40 | 98,686 | 67,079 | 0 | 80 | 51.3 |
| sunset | 328 | 441,056 | 92 | 110,994 | 10,608 | 0 | 80 | 46.6 |

## History (main pass triangles / draw calls / heap MB per view)

| Date | Commit | land | forest | swamp | sunset |
|---|---|---|---|---|---|
| 2026-12-01 | fe7c219 | 1,241,677 / 578 / 49.4 | 1,129,881 / 510 / 49.2 | 1,104,285 / 475 / 51.3 | 441,056 / 328 / 46.6 |
