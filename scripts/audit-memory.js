// Where the memory goes for a view: instanced-mesh buffers (shadow meshes,
// per-tile meshes, others), geometry buffers, chunk CPU typed arrays, pools,
// and the JS heap, in MB.
// Usage:
//   npm run audit:memory               env: VIEWS=land,swamp PRESET=mid W=844 H=390 QUERY=...
//   npm run audit:memory -- --tour     single-tab multi-biome + night + preset switch tour
// (views in scripts/views.js; GAME_URL points at another dev server)
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch, openGame, waitForWorldReady, warpGame} from './dev-browser.js';
import {AUDIT_SEED, TOUR_VIEWS, auditQuery, settleAuditView} from './views.js';

const round2 = (x) => Number(x.toFixed(2));
const mb = (bytes) => Number((bytes / 1e6).toFixed(2));

async function collectHeapUsageMB(page) {
  const cdp = await page.createCDPSession();
  try {
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.collectGarbage');
    const {usedSize} = await cdp.send('Runtime.getHeapUsage');
    return mb(usedSize);
  } finally {
    await cdp.detach().catch(() => {});
  }
}

export async function installWebGLBufferTracker(page) {
  return page.evaluate(async () => {
    const {renderer} = await window.gameModule('sky.js');
    const gl = renderer?.getContext?.();
    if (!gl) return null;
    const key = Symbol.for('chillFlight.glBufStats');
    if (gl[key]) {
      return {
        created: gl[key].created,
        deleted: gl[key].deleted,
        netDelta: gl[key].created - gl[key].deleted,
      };
    }
    const stats = {
      created: 0,
      deleted: 0,
      deletedSet: new WeakSet(),
    };
    const origCreate = gl.createBuffer.bind(gl);
    const origDelete = gl.deleteBuffer.bind(gl);
    gl.createBuffer = function () {
      const b = origCreate();
      if (b) stats.created++;
      return b;
    };
    gl.deleteBuffer = function (b) {
      if (b && !stats.deletedSet.has(b)) {
        stats.deletedSet.add(b);
        stats.deleted++;
      }
      return origDelete(b);
    };
    gl[key] = stats;
    return {created: 0, deleted: 0, netDelta: 0};
  });
}

export async function measureMemory(page) {
  const heapMB = await collectHeapUsageMB(page);
  const metrics = await page.evaluate(async () => {
    const {scene} = await window.gameModule('scene.js');
    const {state} = await window.gameModule('state.js');
    const {renderer, dirLight} = await window.gameModule('sky.js');
    const tc = await window.gameModule('terrain-chunks.js');
    const tg = await window.gameModule('terrain-geometry.js');

    const toMB = (bytes) => Number((bytes / 1e6).toFixed(2));
    const gi = tc.globalInstancer;
    const shadowMeshes = new Set(
      [...gi.types.values()].map((t) => t.shadowMesh).filter(Boolean)
    );

    const inst = {shadow: 0, tiles: 0, other: 0};
    const geometries = new Set();
    const arrays = new Set();
    let geoBytes = 0;
    const addArray = (arr) => {
      if (!arr || arrays.has(arr)) return;
      arrays.add(arr);
      geoBytes += arr.byteLength;
    };

    scene.traverse((o) => {
      if (o.isInstancedMesh) {
        const bytes =
          (o.instanceMatrix?.array?.byteLength || 0) +
          (o.instanceColor?.array ? o.instanceColor.array.byteLength : 0);
        if (shadowMeshes.has(o)) inst.shadow += bytes;
        else if (o.parent === gi.group || o.parent === gi.farGroup)
          inst.tiles += bytes;
        else inst.other += bytes;
      }
      if (o.geometry && !geometries.has(o.geometry)) {
        geometries.add(o.geometry);
        for (const a of Object.values(o.geometry.attributes || {})) {
          addArray(a.array || a.data?.array);
        }
        addArray(o.geometry.index?.array);
      }
    });

    // Chunk CPU typed arrays (matrices, colors, breakables) & water depth textures
    const seenChunkArrs = new Set();
    let chunkMatBytes = 0;
    let chunkColBytes = 0;
    let chunkDeadColorBuffers = 0;
    let chunkDeadColorBytes = 0;
    let chunkBreakBytes = 0;
    let waterDepthTexCount = 0;
    for (const chunk of tg.chunks.values()) {
      const ud = chunk.userData || {};
      if (ud.water?.userData?.depthTex) waterDepthTexCount++;
      if (ud.instanceData) {
        for (const [type, d] of Object.entries(ud.instanceData)) {
          if (d?.matrices && !seenChunkArrs.has(d.matrices)) {
            seenChunkArrs.add(d.matrices);
            chunkMatBytes += d.matrices.byteLength;
          }
          if (d?.colors && !seenChunkArrs.has(d.colors)) {
            seenChunkArrs.add(d.colors);
            chunkColBytes += d.colors.byteLength;
            // houseWindow legitimately uses _windowPools[0] = {r: 0, g: 0, b: 0}
            if (type !== 'houseWindow' && d.colors.length > 0) {
              let hasNonZero = false;
              for (let i = 0; i < d.colors.length; i++) {
                if (d.colors[i] !== 0) {
                  hasNonZero = true;
                  break;
                }
              }
              if (!hasNonZero) {
                chunkDeadColorBuffers++;
                chunkDeadColorBytes += d.colors.byteLength;
              }
            }
          }
        }
      }
      const b = ud.breakables;
      if (b) {
        chunkBreakBytes +=
          (b.kinds?.byteLength || 0) +
          (b.propStarts?.byteLength || 0) +
          (b.partTypes?.byteLength || 0) +
          (b.partIndices?.byteLength || 0);
      }
    }

    // Pooled geometries & instanced meshes (null-safe when unexported)
    const geoListBytes = (list) => {
      if (!Array.isArray(list)) return 0;
      const seen = new Set();
      let bytes = 0;
      for (const g of list) {
        if (!g) continue;
        for (const a of Object.values(g.attributes || {})) {
          const arr = a.array || a.data?.array;
          if (arr && !seen.has(arr)) {
            seen.add(arr);
            bytes += arr.byteLength;
          }
        }
        const idxArr = g.index?.array;
        if (idxArr && !seen.has(idxArr)) {
          seen.add(idxArr);
          bytes += idxArr.byteLength;
        }
      }
      return bytes;
    };

    let pooledInstMB = null;
    if (typeof tg.getInstancedMeshPoolStats === 'function') {
      const stats = tg.getInstancedMeshPoolStats();
      if (stats && typeof stats.bytes === 'number') {
        pooledInstMB = toMB(stats.bytes);
      }
    } else if (tg._instancedMeshPool instanceof Map) {
      let pooledBytes = 0;
      for (const list of tg._instancedMeshPool.values()) {
        if (!Array.isArray(list)) continue;
        for (const m of list) {
          if (!m?.instanceMatrix?.array) continue;
          pooledBytes +=
            m.instanceMatrix.array.byteLength +
            (m.instanceColor?.array ? m.instanceColor.array.byteLength : 0);
        }
      }
      pooledInstMB = toMB(pooledBytes);
    }

    // Capacity vs used slots across tile & shadow meshes
    let tileMeshCount = 0;
    let tileCapSlots = 0;
    let tileUsedSlots = 0;
    let tileAllocBytes = 0;
    let tileUsedBytes = 0;
    let shadowMeshCount = 0;
    let shadowActiveMeshes = 0;
    let shadowCapSlots = 0;
    let shadowUsedSlots = 0;
    let shadowAllocBytes = 0;
    let shadowUsedBytes = 0;

    for (const info of gi.types.values()) {
      for (const m of info.tiles.values()) {
        tileMeshCount++;
        const cap = m.instanceMatrix?.count || 0;
        const used = m.count || 0;
        tileCapSlots += cap;
        tileUsedSlots += used;
        const hasCol = Boolean(m.instanceColor?.array);
        tileAllocBytes +=
          (m.instanceMatrix?.array?.byteLength || 0) +
          (hasCol ? m.instanceColor.array.byteLength : 0);
        tileUsedBytes += used * (64 + (hasCol ? 12 : 0));
      }
      if (info.shadowMesh) {
        const sm = info.shadowMesh;
        shadowMeshCount++;
        const cap = sm.instanceMatrix?.count || 0;
        const used = sm.count || 0;
        if (used > 0) shadowActiveMeshes++;
        shadowCapSlots += cap;
        shadowUsedSlots += used;
        const hasCol = Boolean(sm.instanceColor?.array);
        shadowAllocBytes +=
          (sm.instanceMatrix?.array?.byteLength || 0) +
          (hasCol ? sm.instanceColor.array.byteLength : 0);
        shadowUsedBytes += used * (64 + (hasCol ? 12 : 0));
      }
    }

    const totalAllocBytes = tileAllocBytes + shadowAllocBytes;
    const totalUsedBytes = tileUsedBytes + shadowUsedBytes;
    const instCapacityWastePct =
      totalAllocBytes > 0
        ? Number(
            (
              ((totalAllocBytes - totalUsedBytes) / totalAllocBytes) *
              100
            ).toFixed(1)
          )
        : 0;
    const tileCapacityWastePct =
      tileAllocBytes > 0
        ? Number(
            (((tileAllocBytes - tileUsedBytes) / tileAllocBytes) * 100).toFixed(
              1
            )
          )
        : 0;

    const gl = renderer?.getContext?.();
    const glBufStats = gl?.[Symbol.for('chillFlight.glBufStats')] || null;
    const grassMesh = scene.getObjectByName('tallGrass');
    return {
      instShadowMB: toMB(inst.shadow),
      instTilesMB: toMB(inst.tiles),
      instOtherMB: toMB(inst.other),
      geometryMB: toMB(geoBytes),
      geometries: geometries.size,
      chunkInstanceMatMB: toMB(chunkMatBytes),
      chunkInstanceColMB: toMB(chunkColBytes),
      chunkDeadColorBuffers,
      chunkDeadColorMB: toMB(chunkDeadColorBytes),
      chunkBreakablesMB: toMB(chunkBreakBytes),
      pooledInstMB,
      pooledTerrainGeoMB: toMB(geoListBytes(tg._terrainGeometryPool)),
      pooledWaterGeoMB: toMB(geoListBytes(tg._waterGeometryPool)),
      instCapacityWastePct,
      tileCapacityWastePct,
      shadowMeshCount,
      shadowActiveMeshes,
      shadowCapSlots,
      shadowUsedSlots,
      tileMeshCount,
      tileCapSlots,
      tileUsedSlots,
      chunks: tg.chunks.size,
      rendererGeometries: renderer.info.memory.geometries,
      rendererTextures: renderer.info.memory.textures,
      glCreatedBuffers: glBufStats ? glBufStats.created : null,
      glDeletedBuffers: glBufStats ? glBufStats.deleted : null,
      glNetBufferDelta: glBufStats
        ? glBufStats.created - glBufStats.deleted
        : null,
      waterDepthTexCount,
      grassMeshPresent: Boolean(grassMesh),
      grassVisible: Boolean(grassMesh?.visible),
      sunLightFactor: Number((state.sunLightFactor ?? 1).toFixed(3)),
      dirLightCastShadow: Boolean(dirLight.castShadow),
      preset: state.graphicsPreset,
      segments: state.SEGMENTS,
    };
  });

  return {
    instShadowMB: metrics.instShadowMB,
    instTilesMB: metrics.instTilesMB,
    instOtherMB: metrics.instOtherMB,
    geometryMB: metrics.geometryMB,
    geometries: metrics.geometries,
    heapMB,
    chunkInstanceMatMB: metrics.chunkInstanceMatMB,
    chunkInstanceColMB: metrics.chunkInstanceColMB,
    chunkDeadColorBuffers: metrics.chunkDeadColorBuffers,
    chunkDeadColorMB: metrics.chunkDeadColorMB,
    chunkBreakablesMB: metrics.chunkBreakablesMB,
    pooledInstMB: metrics.pooledInstMB,
    pooledTerrainGeoMB: metrics.pooledTerrainGeoMB,
    pooledWaterGeoMB: metrics.pooledWaterGeoMB,
    instCapacityWastePct: metrics.instCapacityWastePct,
    tileCapacityWastePct: metrics.tileCapacityWastePct,
    shadowMeshCount: metrics.shadowMeshCount,
    shadowActiveMeshes: metrics.shadowActiveMeshes,
    shadowCapSlots: metrics.shadowCapSlots,
    shadowUsedSlots: metrics.shadowUsedSlots,
    tileMeshCount: metrics.tileMeshCount,
    tileCapSlots: metrics.tileCapSlots,
    tileUsedSlots: metrics.tileUsedSlots,
    chunks: metrics.chunks,
    rendererGeometries: metrics.rendererGeometries,
    rendererTextures: metrics.rendererTextures,
    glCreatedBuffers: metrics.glCreatedBuffers,
    glDeletedBuffers: metrics.glDeletedBuffers,
    glNetBufferDelta: metrics.glNetBufferDelta,
    waterDepthTexCount: metrics.waterDepthTexCount,
    grassMeshPresent: metrics.grassMeshPresent,
    grassVisible: metrics.grassVisible,
    sunLightFactor: metrics.sunLightFactor,
    dirLightCastShadow: metrics.dirLightCastShadow,
    preset: metrics.preset,
    segments: metrics.segments,
  };
}

async function ensureUnpausedReady(page, timeoutMs = 120000) {
  await waitForWorldReady(page, {settleMs: 150, timeoutMs});
}

async function withFastChunkPump(page, fn) {
  const timerId = await page.evaluate(async () => {
    const tc = await window.gameModule('terrain-chunks.js');
    const ft = await window.gameModule('far-terrain.js');
    const {camera} = await window.gameModule('sky.js');
    const {planeGroup} = await window.gameModule('airplane.js');
    const {state} = await window.gameModule('state.js');
    return setInterval(() => {
      if (state.isPaused) return;
      tc.processChunkQueue(200);
      ft.updateFarTerrain(
        state.isFreeCamera ? camera.position : planeGroup.position
      );
    }, 50);
  });
  try {
    return await fn();
  } finally {
    await page.evaluate((id) => clearInterval(id), timerId).catch(() => {});
  }
}

function diffStops(after, before) {
  return {
    instShadowMB: round2(after.instShadowMB - before.instShadowMB),
    instTilesMB: round2(after.instTilesMB - before.instTilesMB),
    instOtherMB: round2(after.instOtherMB - before.instOtherMB),
    geometryMB: round2(after.geometryMB - before.geometryMB),
    geometries: after.geometries - before.geometries,
    rendererGeometries: after.rendererGeometries - before.rendererGeometries,
    rendererTextures: after.rendererTextures - before.rendererTextures,
    glDeletedBuffers:
      after.glDeletedBuffers != null && before.glDeletedBuffers != null
        ? after.glDeletedBuffers - before.glDeletedBuffers
        : null,
    glNetBufferDelta:
      after.glNetBufferDelta != null && before.glNetBufferDelta != null
        ? after.glNetBufferDelta - before.glNetBufferDelta
        : null,
    heapMB: round2(after.heapMB - before.heapMB),
  };
}

export async function runTour(
  browser,
  {
    preset = 'mid',
    width = process.platform === 'darwin' ? 844 : 320,
    height = process.platform === 'darwin' ? 390 : 180,
    extra = '',
    views = TOUR_VIEWS,
    onBeforeClose = null,
  } = {}
) {
  const startView = views[0] || 'land';
  const page = await openGame(browser, auditQuery(startView, {preset, extra}), {
    width,
    height,
    scale: 1,
    settleMs: 150,
  });
  const stops = {};
  try {
    await installWebGLBufferTracker(page);
    await withFastChunkPump(page, () => ensureUnpausedReady(page, 120000));
    stops[`${startView}_start`] = await measureMemory(page);

    for (let i = 1; i < views.length; i++) {
      const view = views[i];
      const stopKey =
        i === views.length - 1 && view === startView ? `${view}_return` : view;
      await withFastChunkPump(page, () =>
        warpGame(page, auditQuery(view, {preset, extra}), {
          settleMs: 100,
          timeoutMs: 90000,
        })
      );
      stops[stopKey] = await measureMemory(page);
    }

    // Night (tod=0.05) on land: wait for sunLightFactor < 0.05, then requestRebuild()
    const nightExtra = extra ? `${extra}&tod=0.05` : 'tod=0.05';
    await withFastChunkPump(page, () =>
      warpGame(page, auditQuery('land', {preset, extra: nightExtra}), {
        settleMs: 100,
        timeoutMs: 90000,
      })
    );
    await page.evaluate(async () => {
      const {state} = await window.gameModule('state.js');
      const tc = await window.gameModule('terrain-chunks.js');
      const raf = () => new Promise((r) => requestAnimationFrame(r));
      for (let i = 0; i < 10; i++) {
        await raf();
        if (i >= 2 && (state.sunLightFactor ?? 1) < 0.05) break;
      }
      tc.globalInstancer.requestRebuild();
      await raf();
      await raf();
    });
    stops.land_night = await measureMemory(page);

    // Restore daytime land before in-tab preset switch (mid -> low -> mid)
    await withFastChunkPump(page, () =>
      warpGame(page, auditQuery('land', {preset, extra}), {
        settleMs: 100,
        timeoutMs: 90000,
      })
    );
    await page.evaluate(async () => {
      const {state} = await window.gameModule('state.js');
      const raf = () => new Promise((r) => requestAnimationFrame(r));
      for (let i = 0; i < 6; i++) {
        if ((state.sunLightFactor ?? 0) >= 0.05) break;
        await raf();
      }
    });

    await withFastChunkPump(page, async () => {
      await page.evaluate(async () => {
        const {state} = await window.gameModule('state.js');
        const {applyGraphicsPreset} = await window.gameModule('debug-ui.js');
        state.isPaused = false;
        state.fastChunkDrain = true;
        applyGraphicsPreset('low');
        state.fastChunkDrain = true;
      });
      await waitForWorldReady(page, {settleMs: 120, timeoutMs: 90000});
    });
    stops.preset_low = await measureMemory(page);

    const returnPreset = preset === 'low' ? 'mid' : preset;
    await withFastChunkPump(page, async () => {
      await page.evaluate(async (targetPreset) => {
        const {state} = await window.gameModule('state.js');
        const {applyGraphicsPreset} = await window.gameModule('debug-ui.js');
        state.isPaused = false;
        state.fastChunkDrain = true;
        applyGraphicsPreset(targetPreset);
        state.fastChunkDrain = true;
      }, returnPreset);
      await waitForWorldReady(page, {settleMs: 120, timeoutMs: 90000});
    });
    stops.preset_mid_return = await measureMemory(page);

    if (typeof onBeforeClose === 'function') {
      await onBeforeClose(page, stops);
    }
  } finally {
    try {
      await page.evaluate(() => {
        localStorage.removeItem('chill_flight_graphics_preset');
        localStorage.removeItem('chill_flight_quality');
      });
    } catch {
      // Ignore cleanup errors if page already closed
    }
    await page.close();
  }

  const startStop = stops[`${startView}_start`];
  const returnStop = stops[`${startView}_return`] || startStop;
  const allStops = Object.values(stops);
  const peak = (field) => Math.max(...allStops.map((s) => s[field] ?? 0));

  const summary = {
    returnDelta: diffStops(returnStop, startStop),
    lowShadowMB: stops.preset_low.instShadowMB,
    nightShadowMB: stops.land_night.instShadowMB,
    peakInstShadowMB: peak('instShadowMB'),
    peakInstTilesMB: peak('instTilesMB'),
    peakHeapMB: peak('heapMB'),
    presetReturnDelta: diffStops(stops.preset_mid_return, returnStop),
  };

  return {
    mode: 'tour',
    preset,
    seed: AUDIT_SEED,
    stops,
    summary,
  };
}

const isMain =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const isTour = process.argv.includes('--tour') || process.env.TOUR === '1';
  const preset = process.env.PRESET || 'mid';
  const extra = process.env.QUERY || '';

  const browser = await launch();
  try {
    if (isTour) {
      const tourOpts = {preset, extra};
      if (process.env.W) tourOpts.width = +process.env.W;
      if (process.env.H) tourOpts.height = +process.env.H;
      const report = await runTour(browser, tourOpts);
      console.log(JSON.stringify(report, null, 2));
    } else {
      const W = +(process.env.W || 844);
      const H = +(process.env.H || 390);
      const names = (process.env.VIEWS || 'land').split(',');
      const out = {};
      for (const name of names) {
        const page = await openGame(
          browser,
          auditQuery(name, {preset, extra}),
          {width: W, height: H, scale: 1, settleMs: 250}
        );
        try {
          await installWebGLBufferTracker(page);
          await ensureUnpausedReady(page, 120000);
          await settleAuditView(page, 250);
          out[name] = await measureMemory(page);
        } finally {
          await page.close();
        }
      }
      console.log(JSON.stringify(out, null, 2));
    }
  } finally {
    await browser.close();
  }
}
