#!/usr/bin/env node
/**
 * scripts/test-e2e-chunk-memory.js
 *
 * Opaque-box 4-tier E2E test suite for chunk generation and instanced prop
 * memory across all biomes and graphics presets.
 *
 * Usage:
 *   node scripts/test-e2e-chunk-memory.js                # all 4 tiers
 *   node scripts/test-e2e-chunk-memory.js --tier=1       # pure Node feature coverage
 *   node scripts/test-e2e-chunk-memory.js --tier=2       # pure Node boundary/corner cases
 *   node scripts/test-e2e-chunk-memory.js --tier=3       # pure Node pairwise & determinism
 *   node scripts/test-e2e-chunk-memory.js --tier=4       # single-tab headless Chrome tour
 *   node scripts/test-e2e-chunk-memory.js --tier=1 --json
 */
import * as THREE from 'three';
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {SimplexNoise, simplex} from '../noise.js';
import {
  BREAKABLE,
  InstanceCollector,
  generateChunkData,
} from '../terrain-gen.js';
import {buildSwampGeos, createSwampFarCanopy} from '../swamp-models.js';
import {clearingsNear, findSites} from '../finds-logic.js';
import {AUDIT_SEED} from './views.js';
import {launch} from './dev-browser.js';
import {runTour} from './audit-memory.js';
import {measureRebuild} from './audit-rebuild.js';

// Silence the expected Node warning from terrain-worker-manager's module-level
// singleton when Web Workers are unavailable, then restore immediately.
const origWarn = console.warn;
const origError = console.error;
console.warn = () => {};
console.error = () => {};
let TerrainWorkerManager;
try {
  ({TerrainWorkerManager} = await import('../terrain-worker-manager.js'));
} finally {
  console.warn = origWarn;
  console.error = origError;
}

const ELEV_PARAMS = {
  WATER_LEVEL: 40,
  MOUNTAIN_LEVEL: 180,
  MAP_WORLD_SIZE: 10000,
  MAP_HEIGHT_SCALE: 400,
};
const CHUNK_SIZE = 1500;
const DEFAULT_MORPH_GRID = {cell: 9000, segments: 54};
const DEAD_CHUNK_PROP_ARRAYS = [
  'housePositions',
  'twoStoryHousePositions',
  'strawHutPositions',
  'barnPositions',
  'monasteryPositions',
  'castleRuinsPositions',
  'windmillPositions',
];
// houseWindow legitimately uses _windowPools[0] = {r: 0, g: 0, b: 0} in terrain-gen.js
const ZERO_COLOR_EXEMPT_TYPES = new Set(['houseWindow']);
const REQUIRED_TINTED_PROPS = [
  ['land', 'pineLeaves'],
  ['forest', 'pineLeaves'],
  ['town', 'houseBody'],
  ['town', 'houseRoof'],
  ['alienWest', 'crystal'],
  ['alienEast', 'mushroomCap'],
  ['swamp', 'bush'],
];

function parseArgs(argv) {
  let tier = 'all';
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') {
      json = true;
    } else if (arg.startsWith('--tier=')) {
      tier = arg.slice('--tier='.length);
    } else if (arg === '--tier') {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) {
        throw new Error('Missing value for --tier (expected 1|2|3|4|all)');
      }
      tier = argv[++i];
    } else {
      throw new Error(`Unknown CLI argument "${arg}"`);
    }
  }
  if (!['1', '2', '3', '4', 'all'].includes(tier)) {
    throw new Error(`Invalid --tier value "${tier}" (expected 1|2|3|4|all)`);
  }
  return {tier, json};
}

function useSeed(seed = AUDIT_SEED, xmas = null) {
  ChillFlightLogic.WORLD_SEED = seed;
  ChillFlightLogic.CONTINENT = null;
  ChillFlightLogic.FORCE_ISLAND_TYPE = null;
  ChillFlightLogic.XMAS = xmas;
  ChillFlightLogic.customMap = null;
  simplex.seed(seed);
}

function genChunk(chunkX, chunkZ, opts = {}) {
  const params = {
    chunkX,
    chunkZ,
    chunkSize: opts.chunkSize ?? CHUNK_SIZE,
    segments: opts.segments ?? 30,
    elevParams: ELEV_PARAMS,
    worldSeed: 'worldSeed' in opts ? opts.worldSeed : AUDIT_SEED,
    forceIslandType: opts.forceIslandType ?? null,
    forceContinent: opts.forceContinent ?? null,
    xmas: opts.xmas ?? null,
    xmasDay: null,
    enableObjects: opts.enableObjects ?? true,
    morphGrid:
      opts.morphGrid !== undefined ? opts.morphGrid : DEFAULT_MORPH_GRID,
    findClearings: opts.findClearings ?? null,
  };
  if (opts.terrainOnly !== undefined) {
    params.terrainOnly = opts.terrainOnly;
  }
  return generateChunkData(params);
}

function allFinite(arr) {
  if (!arr || typeof arr.length !== 'number') return false;
  for (let i = 0; i < arr.length; i++) {
    if (!Number.isFinite(arr[i])) return false;
  }
  return true;
}

function hasNonZeroFloat(arr) {
  if (!arr) return false;
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] !== 0) return true;
  }
  return false;
}

function totalInstances(instanceData) {
  if (!instanceData) return 0;
  let sum = 0;
  for (const d of Object.values(instanceData)) {
    sum += d?.count || 0;
  }
  return sum;
}

function typedArraysEqual(a, b) {
  if (a === null && b === null) return true;
  if (!a || !b) return false;
  if (a.constructor !== b.constructor || a.byteLength !== b.byteLength) {
    return false;
  }
  const va = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const vb = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  for (let i = 0; i < va.length; i++) {
    if (va[i] !== vb[i]) return false;
  }
  return true;
}

function inspectBreakables(result) {
  const b = result.breakables;
  if (!b) {
    return {valid: true, compact: true, reason: ''};
  }
  if (b.propStarts.length !== b.kinds.length + 1) {
    return {
      valid: false,
      compact: false,
      reason: `propStarts.length=${b.propStarts.length} expected ${b.kinds.length + 1}`,
    };
  }
  if (b.propStarts[b.kinds.length] !== b.partTypes.length) {
    return {
      valid: false,
      compact: false,
      reason: `sentinel=${b.propStarts[b.kinds.length]} expected ${b.partTypes.length}`,
    };
  }
  let maxStart = 0;
  for (let i = 0; i < b.propStarts.length; i++) {
    if (b.propStarts[i] > maxStart) maxStart = b.propStarts[i];
  }
  let maxPartIdx = 0;
  for (let i = 0; i < b.kinds.length; i++) {
    const start = b.propStarts[i];
    const end = b.propStarts[i + 1];
    if (end < start) {
      return {
        valid: false,
        compact: false,
        reason: `prop ${i} reversed range ${start}..${end}`,
      };
    }
    for (let j = start; j < end; j++) {
      const type = b.types[b.partTypes[j]];
      const d = result.instanceData?.[type];
      const idx = b.partIndices[j];
      if (!d || idx >= d.count) {
        return {
          valid: false,
          compact: false,
          reason: `part ${j} type=${type} idx=${idx} count=${d?.count}`,
        };
      }
      if (idx > maxPartIdx) maxPartIdx = idx;
    }
  }
  const needs32Starts = maxStart >= 65536;
  const needs32Parts = maxPartIdx >= 65536;
  const startsCompact = needs32Starts
    ? b.propStarts instanceof Uint32Array
    : b.propStarts instanceof Uint16Array;
  const partsCompact = needs32Parts
    ? b.partIndices instanceof Uint32Array
    : b.partIndices instanceof Uint16Array;
  return {
    valid: true,
    compact: startsCompact && partsCompact,
    reason:
      startsCompact && partsCompact
        ? ''
        : `propStarts=${b.propStarts.constructor.name} (max=${maxStart}), partIndices=${b.partIndices.constructor.name} (max=${maxPartIdx}); expected Uint16Array when < 65536`,
  };
}

function inspectTransferables(transferables) {
  if (!Array.isArray(transferables)) {
    return {ok: false, reason: 'transferables is not an array'};
  }
  const seen = new Set();
  for (let i = 0; i < transferables.length; i++) {
    const buf = transferables[i];
    if (!(buf instanceof ArrayBuffer)) {
      return {
        ok: false,
        reason: `entry ${i} is not an ArrayBuffer (${String(buf)})`,
      };
    }
    if (seen.has(buf)) {
      return {ok: false, reason: `duplicate ArrayBuffer at index ${i}`};
    }
    seen.add(buf);
  }
  return {ok: true, reason: ''};
}

function createTierRecorder(tierNum, title, quiet) {
  const checks = [];
  let passed = 0;
  let failed = 0;
  if (!quiet) {
    console.log(`\n=== Tier ${tierNum}: ${title} ===`);
  }
  return {
    tier: tierNum,
    title,
    checks,
    check(name, ok, detail = '') {
      const pass = Boolean(ok);
      checks.push({name, ok: pass, detail});
      if (pass) {
        passed++;
        if (!quiet) console.log(`  PASS: ${name}`);
      } else {
        failed++;
        if (!quiet) {
          console.log(`  FAIL: ${name}${detail ? ` -- ${detail}` : ''}`);
        }
      }
      return pass;
    },
    summary() {
      if (!quiet) {
        console.log(
          `Tier ${tierNum} summary: Passed: ${passed}, Failed: ${failed}`
        );
      }
      return {tier: tierNum, title, passed, failed, checks};
    },
  };
}

function makeManualWorkerFactory() {
  const workers = [];
  const dispatched = [];
  const pending = [];
  const factory = () => {
    const worker = {
      terminated: false,
      messages: [],
      lastPayload: null,
      lastTransferables: null,
      postMessage(payload, transferables) {
        this.messages.push({payload, transferables});
        if (payload.type === 'customMap') return;
        this.lastPayload = payload;
        this.lastTransferables = transferables;
        dispatched.push({worker, payload, transferables});
        pending.push({
          worker,
          payload,
          resolve: () =>
            worker.onmessage({
              data: {id: payload.id, status: 'success', result: {ok: true}},
            }),
        });
      },
      terminate() {
        this.terminated = true;
      },
    };
    workers.push(worker);
    return worker;
  };
  return {factory, workers, dispatched, pending};
}

// --- TIER 1: Feature Coverage (Pure Node, pinned AUDIT_SEED) ---
async function runTier1(quiet) {
  const rec = createTierRecorder(
    1,
    'Feature coverage (pure Node, AUDIT_SEED=20260928)',
    quiet
  );

  // 1. Multi-biome chunk generation across 15 chunks
  const biomeChunks = [
    {name: 'land', cx: 0, cz: 0},
    {name: 'town', cx: -3, cz: 1},
    {name: 'forest', cx: -2, cz: -4},
    {name: 'mtn', cx: -1, cz: -2},
    {name: 'swamp', cx: -6, cz: 5},
    {name: 'snow', cx: -2, cz: -11},
    {name: 'packIce', cx: 0, cz: -26},
    {name: 'desert', cx: -7, cz: 13},
    {name: 'canyon', cx: 2, cz: 12},
    {name: 'lakes', cx: -12, cz: 0},
    {name: 'walls', cx: -4, cz: 0},
    {name: 'alienEast', cx: 39, cz: 0},
    {name: 'alienWest', cx: -41, cz: 2},
    {name: 'xmas', cx: -2, cz: -12, xmas: 'full'},
    {name: 'oasis', cx: 4, cz: 13},
  ];

  const expectedVertFloats = (30 + 1) * (30 + 1) * 3;
  const vertexIssues = [];
  const matrixIssues = [];
  const deadColorIssues = [];
  const colorFormatIssues = [];
  const transferableIssues = [];
  const breakableValidityIssues = [];
  const breakableCompactIssues = [];
  let oasisOutput = null;
  let landOutput = null;
  let townOutput = null;
  const biomeOutputs = new Map();

  try {
    for (const spec of biomeChunks) {
      const xmasMode = spec.xmas ?? null;
      useSeed(AUDIT_SEED, xmasMode);
      const {result, transferables} = genChunk(spec.cx, spec.cz, {
        segments: 30,
        xmas: xmasMode,
      });
      biomeOutputs.set(spec.name, result);
      if (spec.name === 'oasis') oasisOutput = result;
      if (spec.name === 'land') landOutput = result;
      if (spec.name === 'town') townOutput = result;

      const pos = result.buffers.terrainPositions;
      const col = result.buffers.terrainColors;
      if (
        pos.length !== expectedVertFloats ||
        col.length !== expectedVertFloats ||
        !allFinite(pos) ||
        !allFinite(col)
      ) {
        vertexIssues.push(
          `${spec.name}(${spec.cx},${spec.cz}) pos=${pos.length} col=${col.length}`
        );
      }

      const tfCheck = inspectTransferables(transferables);
      if (!tfCheck.ok) {
        transferableIssues.push(`${spec.name}: ${tfCheck.reason}`);
      }

      const tfSet = new Set(transferables);
      let deadZeroCols = 0;
      for (const [type, d] of Object.entries(result.instanceData || {})) {
        if (
          !(d.matrices instanceof Float32Array) ||
          d.matrices.byteLength !== d.count * 16 * 4 ||
          !allFinite(d.matrices)
        ) {
          matrixIssues.push(
            `${spec.name}.${type} count=${d.count} byteLength=${d.matrices?.byteLength}`
          );
        } else if (!tfSet.has(d.matrices.buffer)) {
          transferableIssues.push(
            `${spec.name}.${type} matrices buffer missing from transferables`
          );
        }
        if (d.colors !== null && d.colors !== undefined) {
          if (
            !(d.colors instanceof Float32Array) ||
            d.colors.byteLength !== d.count * 3 * 4 ||
            !allFinite(d.colors)
          ) {
            colorFormatIssues.push(
              `${spec.name}.${type} count=${d.count} colBytes=${d.colors?.byteLength}`
            );
          } else if (
            !ZERO_COLOR_EXEMPT_TYPES.has(type) &&
            !hasNonZeroFloat(d.colors)
          ) {
            deadZeroCols++;
          }
          if (!tfSet.has(d.colors.buffer)) {
            transferableIssues.push(
              `${spec.name}.${type} non-null colors buffer missing from transferables`
            );
          }
        }
      }
      if (deadZeroCols > 0) {
        deadColorIssues.push(`${spec.name}:${deadZeroCols} untinted types`);
      }

      const bk = inspectBreakables(result);
      if (!bk.valid) {
        breakableValidityIssues.push(`${spec.name}: ${bk.reason}`);
      } else if (!bk.compact) {
        breakableCompactIssues.push(`${spec.name}: ${bk.reason}`);
      }
    }
  } finally {
    useSeed(AUDIT_SEED, null);
  }

  const missingTintedIssues = [];
  for (const [biomeName, propType] of REQUIRED_TINTED_PROPS) {
    const d = biomeOutputs.get(biomeName)?.instanceData?.[propType];
    if (
      !d ||
      d.count <= 0 ||
      !(d.colors instanceof Float32Array) ||
      d.colors.length !== d.count * 3 ||
      !hasNonZeroFloat(d.colors)
    ) {
      missingTintedIssues.push(
        `${biomeName}.${propType} (count=${d?.count ?? 0}, colors=${d?.colors ? d.colors.length : null})`
      );
    }
  }

  rec.check(
    '15-biome vertex buffer lengths and finiteness',
    vertexIssues.length === 0,
    vertexIssues.join('; ')
  );
  rec.check(
    '15-biome instance matrix byteLengths and finiteness',
    matrixIssues.length === 0,
    matrixIssues.join('; ')
  );
  rec.check(
    '15-biome non-null color buffer byteLengths and finiteness',
    colorFormatIssues.length === 0,
    colorFormatIssues.join('; ')
  );
  rec.check(
    '15-biome known tinted prop types retain non-null non-zero colors',
    missingTintedIssues.length === 0,
    missingTintedIssues.join('; ')
  );
  rec.check(
    '15-biome zero dead zero-filled colors buffers on untinted types',
    deadColorIssues.length === 0,
    `expected d.colors === null on untinted types; found zero-filled buffers in ${deadColorIssues.length}/15 chunks (${deadColorIssues.slice(0, 5).join(', ')})`
  );
  rec.check(
    '15-biome transferables hygiene (ArrayBuffer, no nulls, no duplicates)',
    transferableIssues.length === 0,
    transferableIssues.join('; ')
  );
  rec.check(
    '15-biome breakables index validity',
    breakableValidityIssues.length === 0,
    breakableValidityIssues.join('; ')
  );
  rec.check(
    '15-biome breakables compact Uint16Array when < 65536',
    breakableCompactIssues.length === 0,
    `found non-compact breakables in ${breakableCompactIssues.length}/15 chunks (e.g. ${breakableCompactIssues[0] || ''})`
  );

  // 2. Desert oasis reed type names on (4, 13)
  const oasisInst = oasisOutput?.instanceData || {};
  const singularReeds =
    (oasisInst.swampCattail?.count || 0) + (oasisInst.swampReed?.count || 0);
  const pluralReeds =
    (oasisInst.swampCattails?.count || 0) + (oasisInst.swampReeds?.count || 0);
  rec.check(
    'desert oasis (4,13) has zero singular swampCattail/swampReed keys',
    singularReeds === 0 &&
      !('swampCattail' in oasisInst) &&
      !('swampReed' in oasisInst),
    `actual swampCattail=${oasisInst.swampCattail?.count || 0}, swampReed=${oasisInst.swampReed?.count || 0}; expected 0`
  );
  rec.check(
    'desert oasis (4,13) emits >= 6 plural swampCattails/swampReeds',
    pluralReeds >= 6,
    `actual plural=${pluralReeds} (swampCattails=${oasisInst.swampCattails?.count || 0}, swampReeds=${oasisInst.swampReeds?.count || 0}); expected >= 6`
  );

  // 3. findClearings prop removal + TerrainWorkerManager payload forwarding
  useSeed(AUDIT_SEED, null);
  const sites = findSites();
  const realClearings = clearingsNear(
    sites,
    -20 * CHUNK_SIZE,
    8 * CHUNK_SIZE,
    750
  );
  const withoutReal = genChunk(-20, 8, {findClearings: null}).result;
  const withReal = genChunk(-20, 8, {findClearings: realClearings}).result;
  const withoutRealTotal = totalInstances(withoutReal.instanceData);
  const withRealTotal = totalInstances(withReal.instanceData);
  rec.check(
    'findClearings real findSites() clearing removes props on (-20,8)',
    realClearings.length >= 1 && withRealTotal < withoutRealTotal,
    `clearings=${realClearings.length}, without=${withoutRealTotal}, with=${withRealTotal}`
  );

  const syntheticClearings = [{x: 0, z: 0, r: 400}];
  const withoutSynth = genChunk(0, 0, {findClearings: null}).result;
  const withSynth = genChunk(0, 0, {findClearings: syntheticClearings}).result;
  const removedSynth =
    totalInstances(withoutSynth.instanceData) -
    totalInstances(withSynth.instanceData);
  rec.check(
    'findClearings synthetic clearing removes >= 50 props on (0,0)',
    removedSynth >= 50,
    `removed=${removedSynth}; expected >= 50`
  );

  {
    const {factory, workers, pending} = makeManualWorkerFactory();
    const mgr = new TerrainWorkerManager(1, {
      createWorker: factory,
      jobTimeoutMs: 500,
    });
    const promise = mgr.requestChunk(-20, 8, {
      segments: 30,
      chunkSize: CHUNK_SIZE,
      elevParams: ELEV_PARAMS,
      worldSeed: AUDIT_SEED,
      findClearings: realClearings,
    });
    const forwarded = workers[0]?.lastPayload?.findClearings;
    pending.shift()?.resolve();
    await promise;
    rec.check(
      'TerrainWorkerManager.requestChunk forwards findClearings payload',
      Array.isArray(forwarded) && forwarded.length === realClearings.length,
      `actual payload.findClearings=${JSON.stringify(forwarded)}; expected ${JSON.stringify(realClearings)}`
    );
  }

  // 4. Worker-packed waterDepthRGBA (water chunks vs dry chunks)
  const expectedRgbaLen = (30 + 1) * (30 + 1) * 4;
  const waterChunkSpecs = [
    {name: 'land', cx: 0, cz: 0},
    {name: 'lakes', cx: -12, cz: 0},
    {name: 'ocean', cx: 20, cz: 2},
  ];
  const waterIssues = [];
  let rgbaMismatches = 0;
  let sawClampedZero = false;
  let sawClampedMax = false;
  let softDiffVerts = 0;
  let reefNonZeroVerts = 0;
  const gridX1 = 30 + 1;
  const halfSize = CHUNK_SIZE / 2;
  const step = CHUNK_SIZE / 30;
  for (const spec of waterChunkSpecs) {
    useSeed(AUDIT_SEED, null);
    const {result, transferables} = genChunk(spec.cx, spec.cz, {segments: 30});
    const b = result.buffers;
    const hasRgba =
      b.waterDepthRGBA instanceof Uint8Array &&
      b.waterDepthRGBA.length === expectedRgbaLen &&
      transferables.includes(b.waterDepthRGBA.buffer);
    const legacyGone =
      b.heightGrid == null && b.softWaterDepth == null && b.reefGrid == null;
    if (!result.hasWater || !hasRgba || !legacyGone) {
      waterIssues.push(
        `${spec.name}(${spec.cx},${spec.cz}): hasWater=${result.hasWater}, waterDepthRGBA=${b.waterDepthRGBA ? b.waterDepthRGBA.length : null}, legacyPresent=[heightGrid:${b.heightGrid != null},soft:${b.softWaterDepth != null},reef:${b.reefGrid != null}]`
      );
      continue;
    }
    const rgba = b.waterDepthRGBA;
    const worldOffsetX = spec.cx * CHUNK_SIZE;
    const worldOffsetZ = spec.cz * CHUNK_SIZE;
    for (let iz = 0; iz < gridX1; iz++) {
      const wz = worldOffsetZ - halfSize + iz * step;
      for (let ix = 0; ix < gridX1; ix++) {
        const wx = worldOffsetX - halfSize + ix * step;
        const i = iz * gridX1 + ix;
        const elev = ChillFlightLogic.getElevation(
          wx,
          wz,
          simplex,
          ELEV_PARAMS
        );
        const exactDepth = ELEV_PARAMS.WATER_LEVEL - elev;
        const expectedR = Math.max(
          0,
          Math.min(255, Math.round(((exactDepth - -30) / 40) * 255))
        );
        const r = rgba[i * 4];
        const g = rgba[i * 4 + 1];
        const bb = rgba[i * 4 + 2];
        const a = rgba[i * 4 + 3];
        if (r !== expectedR) rgbaMismatches++;
        if (r === 0) sawClampedZero = true;
        if (r === 255) sawClampedMax = true;
        if (g !== r) softDiffVerts++;
        if (bb > 0 || a > 0) reefNonZeroVerts++;
      }
    }
  }
  // Check a known coastal reef chunk (4, 13) if none of the 3 base chunks hit reefs
  if (reefNonZeroVerts === 0) {
    useSeed(AUDIT_SEED, null);
    const reefRes = genChunk(4, 13, {segments: 30}).result;
    const rgba = reefRes.buffers.waterDepthRGBA;
    if (rgba) {
      for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i + 2] > 0 || rgba[i + 3] > 0) reefNonZeroVerts++;
      }
    }
  }
  rec.check(
    'water chunks pack waterDepthRGBA (Uint8Array) and omit legacy grids',
    waterIssues.length === 0,
    waterIssues.join('; ')
  );
  rec.check(
    'waterDepthRGBA byte parity: exact R depth, 0/255 clamps, softened G, non-zero reef B/A',
    rgbaMismatches === 0 &&
      sawClampedZero &&
      sawClampedMax &&
      softDiffVerts > 0 &&
      reefNonZeroVerts > 0,
    `mismatches=${rgbaMismatches}, sawZero=${sawClampedZero}, sawMax=${sawClampedMax}, softDiff=${softDiffVerts}, reefVerts=${reefNonZeroVerts}`
  );

  const dryChunkSpecs = [
    {name: 'desertDry', cx: -10, cz: 14},
    {name: 'polarShelf', cx: 0, cz: -60},
  ];
  const dryIssues = [];
  for (const spec of dryChunkSpecs) {
    const {result} = genChunk(spec.cx, spec.cz, {segments: 30});
    const b = result.buffers;
    const allWaterNull =
      !result.hasWater &&
      b.waterDepthRGBA == null &&
      b.waterPositions == null &&
      b.softWaterDepth == null &&
      b.reefGrid == null;
    if (!allWaterNull) {
      dryIssues.push(
        `${spec.name}(${spec.cx},${spec.cz}): hasWater=${result.hasWater}, waterDepthRGBA=${b.waterDepthRGBA != null}, waterPos=${b.waterPositions != null}`
      );
    }
  }
  rec.check(
    'dry chunks omit all water buffers',
    dryIssues.length === 0,
    dryIssues.join('; ')
  );

  // 5. Slim chunkProps (no dead building position arrays, live props intact)
  const deadFound = [];
  let liveIntact = true;
  for (const [label, out] of [
    ['land', landOutput],
    ['town', townOutput],
  ]) {
    const cp = out?.chunkProps || {};
    for (const key of DEAD_CHUNK_PROP_ARRAYS) {
      if (cp[key] !== undefined) deadFound.push(`${label}.${key}`);
    }
    if (
      !cp.counts ||
      typeof cp.counts !== 'object' ||
      !Array.isArray(cp.sailboatPositions) ||
      !Array.isArray(cp.pirateShipPositions) ||
      !Array.isArray(cp.birds)
    ) {
      liveIntact = false;
    }
  }
  rec.check(
    'slim chunkProps omits dead building position arrays and keeps counts/live props',
    deadFound.length === 0 && liveIntact,
    deadFound.length > 0
      ? `dead arrays still present: ${deadFound.slice(0, 7).join(', ')}`
      : 'missing live chunkProps fields'
  );

  // 6. Far-terrain terrainOnly: true fast path (direct + TerrainWorkerManager)
  useSeed(AUDIT_SEED, null);
  const farBaseline = genChunk(0, 0, {
    chunkSize: 9000,
    segments: 54,
    enableObjects: false,
    morphGrid: null,
    terrainOnly: false,
  });
  const farDirect = genChunk(0, 0, {
    chunkSize: 9000,
    segments: 54,
    enableObjects: false,
    morphGrid: null,
    terrainOnly: true,
  });
  const farBufs = farDirect.result.buffers;
  const farVertFloats = 55 * 55 * 3;
  const farTfCheck = inspectTransferables(farDirect.transferables);
  const farPosParity = typedArraysEqual(
    farBufs.terrainPositions,
    farBaseline.result.buffers.terrainPositions
  );
  const farColParity = typedArraysEqual(
    farBufs.terrainColors,
    farBaseline.result.buffers.terrainColors
  );
  const farFastOk =
    farDirect.transferables.length === 2 &&
    farTfCheck.ok &&
    farBufs.terrainPositions?.length === farVertFloats &&
    farBufs.terrainColors?.length === farVertFloats &&
    allFinite(farBufs.terrainPositions) &&
    allFinite(farBufs.terrainColors) &&
    farPosParity &&
    farColParity &&
    farBufs.waterPositions == null &&
    farBufs.waterDepthRGBA == null &&
    farBufs.heightGrid == null &&
    totalInstances(farDirect.result.instanceData) === 0 &&
    (!farDirect.result.breakables ||
      farDirect.result.breakables.kinds.length === 0);
  rec.check(
    'generateChunkData terrainOnly:true returns 2 valid transferables, skips water/props/breakables, and matches terrain parity',
    farFastOk,
    `actual transferables=${farDirect.transferables.length} (tfOk=${farTfCheck.ok}), posParity=${farPosParity}, colParity=${farColParity}, hasWater=${farDirect.result.hasWater}, heightGrid=${farBufs.heightGrid != null}, breakables=${farDirect.result.breakables != null}`
  );

  {
    const {factory, workers, pending} = makeManualWorkerFactory();
    const mgr = new TerrainWorkerManager(1, {
      createWorker: factory,
      jobTimeoutMs: 500,
    });
    const promise = mgr.requestChunk(0, 0, {
      kind: 'far',
      chunkSize: 9000,
      segments: 54,
      elevParams: ELEV_PARAMS,
      worldSeed: AUDIT_SEED,
      enableObjects: false,
      terrainOnly: true,
    });
    const forwardedTerrainOnly = workers[0]?.lastPayload?.terrainOnly;
    pending.shift()?.resolve();
    await promise;
    rec.check(
      'TerrainWorkerManager.requestChunk forwards terrainOnly:true for far terrain',
      forwardedTerrainOnly === true,
      `actual payload.terrainOnly=${String(forwardedTerrainOnly)}; expected true`
    );
  }

  // 7. simplex.seedEpoch monotonic increment & no redundant epoch bump
  const hasSeedEpoch = typeof simplex.seedEpoch === 'number';
  let epochMonotonic = false;
  let noRedundantBump = false;
  let epochDetail;
  if (hasSeedEpoch) {
    simplex.seed(AUDIT_SEED + 1);
    const e1 = simplex.seedEpoch;
    simplex.seed(AUDIT_SEED);
    const e2 = simplex.seedEpoch;
    epochMonotonic = e2 > e1;
    ChillFlightLogic.WORLD_SEED = AUDIT_SEED;
    genChunk(0, 0, {worldSeed: AUDIT_SEED});
    const afterFirst = simplex.seedEpoch;
    genChunk(-3, 1, {worldSeed: AUDIT_SEED});
    const afterSecond = simplex.seedEpoch;
    noRedundantBump = afterSecond === afterFirst;
    epochDetail = `e1=${e1}, e2=${e2}, afterFirst=${afterFirst}, afterSecond=${afterSecond}`;
  } else {
    epochDetail = `actual typeof simplex.seedEpoch=${typeof simplex.seedEpoch}; expected number`;
  }
  rec.check(
    'simplex.seedEpoch exists and increments monotonically on seed changes',
    hasSeedEpoch && epochMonotonic,
    epochDetail
  );
  rec.check(
    'generateChunkData avoids redundant simplex.seed() epoch bump for same worldSeed',
    hasSeedEpoch && noRedundantBump,
    epochDetail
  );

  // 8. swamp-models.js createSwampFarCanopy attribute stripping & 20-triangle parity
  {
    const swampGeos = buildSwampGeos();
    const canopyIssues = [];
    const targets = ['swampCypress', 'swampCypressMoss', 'swampTupelo'];
    try {
      for (const name of targets) {
        const src = swampGeos[name];
        const proxy = createSwampFarCanopy(src);
        try {
          src.computeBoundingBox();
          proxy.computeBoundingBox();
          const srcCenter = src.boundingBox.getCenter(new THREE.Vector3());
          const proxyCenter = proxy.boundingBox.getCenter(new THREE.Vector3());
          const centerErr = srcCenter.distanceTo(proxyCenter);
          const contained =
            proxy.boundingBox.min.x >= src.boundingBox.min.x - 1e-4 &&
            proxy.boundingBox.min.y >= src.boundingBox.min.y - 1e-4 &&
            proxy.boundingBox.min.z >= src.boundingBox.min.z - 1e-4 &&
            proxy.boundingBox.max.x <= src.boundingBox.max.x + 1e-4 &&
            proxy.boundingBox.max.y <= src.boundingBox.max.y + 1e-4 &&
            proxy.boundingBox.max.z <= src.boundingBox.max.z + 1e-4;
          if (
            proxy.index !== null ||
            proxy.attributes.position?.count !== 60 ||
            !proxy.attributes.normal ||
            proxy.attributes.normal.count !== 60 ||
            proxy.attributes.color !== undefined ||
            proxy.attributes.uv !== undefined ||
            !(
              proxy.boundingSphere &&
              Number.isFinite(proxy.boundingSphere.radius) &&
              proxy.boundingSphere.radius > 0
            ) ||
            centerErr > 1e-3 ||
            !contained
          ) {
            canopyIssues.push(
              `${name}(idx=${proxy.index !== null}, pos=${proxy.attributes.position?.count}, norm=${Boolean(proxy.attributes.normal)}, col=${proxy.attributes.color !== undefined}, uv=${proxy.attributes.uv !== undefined}, r=${proxy.boundingSphere?.radius}, centerErr=${centerErr.toFixed(5)}, contained=${contained})`
            );
          }
        } finally {
          proxy.dispose();
        }
      }
    } finally {
      for (const g of Object.values(swampGeos)) {
        if (g && typeof g.dispose === 'function') g.dispose();
      }
    }
    rec.check(
      'createSwampFarCanopy emits 20-tri non-indexed proxy with no uv/color and fitted bounds',
      canopyIssues.length === 0,
      canopyIssues.join('; ')
    );
  }

  return rec.summary();
}

// --- TIER 2: Boundary & Corner Cases (Pure Node) ---
async function runTier2(quiet) {
  const rec = createTierRecorder(
    2,
    'Boundary & corner cases (pure Node)',
    quiet
  );
  useSeed(AUDIT_SEED, null);

  // 1. 0-instance dry polar shelf (0, -60) and 0-instance open ocean (20, 2)
  const polar = genChunk(0, -60, {segments: 30});
  const ocean = genChunk(20, 2, {segments: 30});
  rec.check(
    '0-instance dry polar shelf (0,-60) has valid terrain, no water, 0 props',
    !polar.result.hasWater &&
      totalInstances(polar.result.instanceData) === 0 &&
      Object.keys(polar.result.instanceData).length === 0 &&
      polar.result.breakables.kinds.length === 0 &&
      allFinite(polar.result.buffers.terrainPositions) &&
      inspectTransferables(polar.transferables).ok,
    `hasWater=${polar.result.hasWater}, inst=${totalInstances(polar.result.instanceData)}, tf=${polar.transferables.length}`
  );
  rec.check(
    '0-instance open ocean (20,2) has water, valid terrain, 0 props',
    ocean.result.hasWater &&
      totalInstances(ocean.result.instanceData) === 0 &&
      Object.keys(ocean.result.instanceData).length === 0 &&
      ocean.result.breakables.kinds.length === 0 &&
      allFinite(ocean.result.buffers.terrainPositions) &&
      inspectTransferables(ocean.transferables).ok,
    `hasWater=${ocean.result.hasWater}, inst=${totalInstances(ocean.result.instanceData)}, tf=${ocean.transferables.length}`
  );

  // 2. Peak-density urban chunks Midway (-3, 1) and Haven (-30, 0)
  const midway = genChunk(-3, 1, {segments: 30});
  const haven = genChunk(-30, 0, {segments: 30});
  const midwayCount = totalInstances(midway.result.instanceData);
  const havenCount = totalInstances(haven.result.instanceData);
  const midwayBk = inspectBreakables(midway.result);
  const havenBk = inspectBreakables(haven.result);
  rec.check(
    'peak urban chunks Midway (-3,1) and Haven (-30,0) have high density and valid breakables',
    midwayCount >= 1500 &&
      havenCount >= 2000 &&
      midwayBk.valid &&
      havenBk.valid &&
      inspectTransferables(midway.transferables).ok &&
      inspectTransferables(haven.transferables).ok,
    `midway=${midwayCount} (valid=${midwayBk.valid}), haven=${havenCount} (valid=${havenBk.valid})`
  );
  rec.check(
    'peak urban chunks Midway (-3,1) and Haven (-30,0) use compact Uint16Array breakables',
    midwayBk.compact && havenBk.compact,
    `midway: ${midwayBk.reason || 'ok'}; haven: ${havenBk.reason || 'ok'}`
  );

  // 3. Preset segments = 20, 30, 50 across (0,0), (-6,5), (4,13)
  const presetVertIssues = [];
  const oasisPresetIssues = [];
  const treeCountBySeg = {};
  for (const seg of [20, 30, 50]) {
    const expVerts = (seg + 1) * (seg + 1) * 3;
    for (const [label, cx, cz] of [
      ['land', 0, 0],
      ['swamp', -6, 5],
      ['oasis', 4, 13],
    ]) {
      const {result} = genChunk(cx, cz, {segments: seg});
      if (
        result.buffers.terrainPositions.length !== expVerts ||
        result.buffers.terrainColors.length !== expVerts ||
        !allFinite(result.buffers.terrainPositions)
      ) {
        presetVertIssues.push(`${label}@seg${seg}`);
      }
      if (label === 'land') {
        const c = result.chunkProps.counts;
        treeCountBySeg[seg] = (c.trees_pine || 0) + (c.trees_decid || 0);
      }
      if (label === 'oasis') {
        const id = result.instanceData;
        const singular =
          (id.swampCattail?.count || 0) + (id.swampReed?.count || 0);
        const plural =
          (id.swampCattails?.count || 0) + (id.swampReeds?.count || 0);
        if (singular !== 0 || plural < 6) {
          oasisPresetIssues.push(
            `seg=${seg}: singular=${singular}, plural=${plural}`
          );
        }
      }
    }
  }
  rec.check(
    'preset segments 20/30/50 produce exact vertex counts on (0,0), (-6,5), (4,13)',
    presetVertIssues.length === 0,
    presetVertIssues.join('; ')
  );
  rec.check(
    'Low preset (segments=20) reduces tree density vs Mid (segments=30) on (0,0)',
    treeCountBySeg[20] < treeCountBySeg[30],
    `seg20=${treeCountBySeg[20]}, seg30=${treeCountBySeg[30]}, seg50=${treeCountBySeg[50]}`
  );
  rec.check(
    'desert oasis (4,13) emits plural swampCattails/swampReeds across segments 20/30/50',
    oasisPresetIssues.length === 0,
    oasisPresetIssues.join('; ')
  );

  // 4. xmas='full' vs xmas=null on (-2, -12), restoring ChillFlightLogic.XMAS cleanly
  let xmasFullTypes;
  let xmasOffTypes;
  let xmasOffSeasonalKeys;
  let xmasFullSeasonalKeys;
  try {
    useSeed(AUDIT_SEED, null);
    const offRes = genChunk(-2, -12, {segments: 30, xmas: null}).result;
    const offKeys = Object.keys(offRes.instanceData);
    xmasOffTypes = offKeys.length;
    xmasOffSeasonalKeys = offKeys.filter((k) => k.startsWith('xmas'));

    useSeed(AUDIT_SEED, 'full');
    const fullRes = genChunk(-2, -12, {segments: 30, xmas: 'full'}).result;
    const fullKeys = Object.keys(fullRes.instanceData);
    xmasFullTypes = fullKeys.length;
    xmasFullSeasonalKeys = fullKeys.filter((k) => k.startsWith('xmas'));
  } finally {
    useSeed(AUDIT_SEED, null);
  }
  rec.check(
    'xmas=full adds seasonal xmas* prop types on (-2,-12) vs xmas=null and restores XMAS=null',
    xmasOffSeasonalKeys.length === 0 &&
      xmasFullSeasonalKeys.length > 0 &&
      xmasFullTypes > xmasOffTypes &&
      ChillFlightLogic.XMAS === null,
    `xmasOffSeasonal=${xmasOffSeasonalKeys.length}, xmasFullSeasonal=${xmasFullSeasonalKeys.length}, xmasFullTypes=${xmasFullTypes}, xmasOffTypes=${xmasOffTypes}, restoredXmas=${String(ChillFlightLogic.XMAS)}`
  );

  // 5. TerrainWorkerManager cancelJob / cancelRequests isolation (near vs far)
  {
    const {factory, pending} = makeManualWorkerFactory();
    const mgr = new TerrainWorkerManager(1, {
      createWorker: factory,
      jobTimeoutMs: 500,
    });
    let nearInFlightResolved = false;
    let nearQueuedResolved = false;
    let far0Resolved = false;
    let far1Resolved = false;

    const pNear0 = mgr.requestChunk(0, 0, {kind: 'near', priority: 10});
    pNear0.then(() => {
      nearInFlightResolved = true;
    });
    const pNear1 = mgr.requestChunk(1, 0, {kind: 'near', priority: 9});
    pNear1.then(() => {
      nearQueuedResolved = true;
    });
    const pFar0 = mgr.requestChunk(0, 0, {kind: 'far', priority: 8});
    pFar0.then(() => {
      far0Resolved = true;
    });
    const pFar1 = mgr.requestChunk(1, 0, {kind: 'far', priority: 7});
    pFar1.then(() => {
      far1Resolved = true;
    });

    // Cancel queued near (1,0): far (1,0) must remain queued
    mgr.cancelJob(1, 0, 'near');
    const far1StillQueued = mgr.jobQueue.some(
      (j) =>
        j.kind === 'far' && j.payload.chunkX === 1 && j.payload.chunkZ === 0
    );
    const near1Removed = !mgr.jobQueue.some(
      (j) =>
        j.kind === 'near' && j.payload.chunkX === 1 && j.payload.chunkZ === 0
    );

    // Cancel all remaining near requests: far (0,0) and far (1,0) must still finish
    mgr.cancelRequests(() => true, 'near');
    while (pending.length > 0) {
      pending.shift().resolve();
      await Promise.resolve();
    }
    await Promise.all([pFar0, pFar1]);
    await new Promise((r) => setTimeout(r, 10));

    rec.check(
      'TerrainWorkerManager cancelJob/cancelRequests isolates kind:near from kind:far',
      far1StillQueued &&
        near1Removed &&
        far0Resolved &&
        far1Resolved &&
        !nearInFlightResolved &&
        !nearQueuedResolved,
      `far1StillQueued=${far1StillQueued}, near1Removed=${near1Removed}, far0=${far0Resolved}, far1=${far1Resolved}, near0=${nearInFlightResolved}, near1=${nearQueuedResolved}`
    );
  }

  // 6. AABB early-out soundness: boxNearHighway, boxNearSlipRoad, landmark footprints
  {
    useSeed(AUDIT_SEED, null);
    // Warm roadNoise via one getElevation call so road functions use AUDIT_SEED
    ChillFlightLogic.getElevation(0, 0, simplex, ELEV_PARAMS);

    const boxes = [];
    // N-S highways (0..7)
    for (let m = 0; m <= 7; m++) {
      const baseX = -5000 - m * 10000;
      for (const z of [-24000, -12000, 0, 12000, 24000]) {
        for (const dx of [-CHUNK_SIZE, 0, CHUNK_SIZE]) {
          boxes.push([
            baseX + dx - 750,
            baseX + dx + 750,
            z - 750,
            z + 750,
            `ns${m}`,
          ]);
        }
      }
    }
    // EW highway
    for (let x = -76000; x <= 2000; x += 4500) {
      for (const dz of [-CHUNK_SIZE, 0, CHUNK_SIZE]) {
        boxes.push([x - 750, x + 750, 2000 + dz - 750, 2000 + dz + 750, 'ew']);
      }
    }
    // East coast road
    const eastSpan = ChillFlightLogic.eastRoadSpan();
    if (eastSpan) {
      for (let z = eastSpan[0]; z <= eastSpan[1]; z += 4500) {
        for (const x of [0, 3000, 6000, 9000, 12000]) {
          boxes.push([x - 750, x + 750, z - 750, z + 750, 'east']);
        }
      }
    }
    // North/South coast roads
    for (let x = -70000; x <= -5000; x += 6500) {
      for (const z of [-22000, -18000, 18000, 22000]) {
        boxes.push([x - 750, x + 750, z - 750, z + 750, 'coast']);
      }
    }
    // World wrap seam X = +/- 60000
    for (const wx of [-60000, 60000]) {
      for (const wz of [-15000, 0, 15000]) {
        boxes.push([wx - 750, wx + 750, wz - 750, wz + 750, 'seam']);
      }
    }

    let hwFalseNegatives = 0;
    let hwTruePositives = 0;
    let slipFalseNegatives = 0;
    let slipTruePositives = 0;
    for (const [minX, maxX, minZ, maxZ] of boxes) {
      const nearHw = ChillFlightLogic.boxNearHighway(minX, maxX, minZ, maxZ);
      if (nearHw) {
        hwTruePositives++;
      } else {
        for (let sx = minX; sx <= maxX; sx += 250) {
          for (let sz = minZ; sz <= maxZ; sz += 250) {
            if (ChillFlightLogic.highwayDistance(sx, sz) < 150) {
              hwFalseNegatives++;
            }
          }
        }
      }
      const nearSlip = ChillFlightLogic.boxNearSlipRoad(
        minX,
        maxX,
        minZ,
        maxZ,
        100,
        simplex,
        ELEV_PARAMS
      );
      if (nearSlip) {
        slipTruePositives++;
      } else {
        for (let sx = minX; sx <= maxX; sx += 250) {
          for (let sz = minZ; sz <= maxZ; sz += 250) {
            if (
              ChillFlightLogic.isOnSlipRoad(sx, sz, 100, simplex, ELEV_PARAMS)
            ) {
              slipFalseNegatives++;
            }
          }
        }
      }
    }
    rec.check(
      'boxNearHighway and boxNearSlipRoad AABB early-outs have 0 false negatives across highways/coasts/seam',
      hwFalseNegatives === 0 &&
        slipFalseNegatives === 0 &&
        hwTruePositives > 0 &&
        slipTruePositives > 0,
      `hwFN=${hwFalseNegatives} (TP=${hwTruePositives}), slipFN=${slipFalseNegatives} (TP=${slipTruePositives}), boxes=${boxes.length}`
    );

    // Generated chunks overlapping pyramidSite, dragonSite, and townPlazaSites
    // must emit zero trees/houses inside their exclusion footprints.
    const checkedPropTypes = [
      'pineTrunk',
      'snowTrunk',
      'decidTrunk',
      'tallDecidTrunk',
      'palmTrunk',
      'deadTrunk',
      'joshuaTrunk',
      'houseBody',
      'twoStoryHouseBody',
      'strawHutBody',
      'barnBody',
    ];
    const landmarkViolations = [];
    const pSite = ChillFlightLogic.pyramidSite(simplex, ELEV_PARAMS);
    const dSite = ChillFlightLogic.dragonSite(simplex, ELEV_PARAMS);
    const plazas = ChillFlightLogic.townPlazaSites(simplex, ELEV_PARAMS);
    const sitesToCheck = [];
    if (pSite) {
      sitesToCheck.push({
        label: 'pyramid',
        cx: Math.round(pSite.x / CHUNK_SIZE),
        cz: Math.round(pSite.z / CHUNK_SIZE),
        inside: (wx, wz) =>
          ChillFlightLogic.pyramidFootAt(wx, wz, simplex, ELEV_PARAMS) < 30,
      });
    }
    if (dSite) {
      sitesToCheck.push({
        label: 'dragon',
        cx: Math.round(dSite.x / CHUNK_SIZE),
        cz: Math.round(dSite.z / CHUNK_SIZE),
        inside: (wx, wz) =>
          ChillFlightLogic.dragonFootAt(wx, wz, simplex, ELEV_PARAMS) < 30,
      });
    }
    for (const pl of plazas.slice(0, 2)) {
      sitesToCheck.push({
        label: `plaza(${pl.x.toFixed(0)},${pl.z.toFixed(0)})`,
        cx: Math.round(pl.x / CHUNK_SIZE),
        cz: Math.round(pl.z / CHUNK_SIZE),
        inside: (wx, wz) =>
          ChillFlightLogic.townPlazaClearance(wx, wz, simplex, ELEV_PARAMS) < 0,
      });
    }
    for (const site of sitesToCheck) {
      const {result} = genChunk(site.cx, site.cz, {segments: 30});
      for (const type of checkedPropTypes) {
        const d = result.instanceData[type];
        if (!d) continue;
        for (let i = 0; i < d.count; i++) {
          const wx = d.matrices[i * 16 + 12];
          const wz = d.matrices[i * 16 + 14];
          if (site.inside(wx, wz)) {
            landmarkViolations.push(
              `${site.label}:${type}@(${wx.toFixed(1)},${wz.toFixed(1)})`
            );
          }
        }
      }
    }
    rec.check(
      'generated chunks over pyramidSite, dragonSite, and townPlazaSites emit 0 trees/houses in exclusion footprints',
      sitesToCheck.length >= 3 && landmarkViolations.length === 0,
      `checked=${sitesToCheck.length}, violations=${landmarkViolations.slice(0, 5).join('; ')}`
    );
  }

  // 7. InstanceCollector mixed untinted-then-tinted growth + breakables() 65535/65536 boundary
  {
    const idMat = new Float32Array([
      1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
    ]);
    const c = new InstanceCollector();
    for (let i = 0; i < 20; i++) {
      c.add('mixedType', idMat, null);
    }
    const untintedCap = c.data.mixedType.capacity;
    const untintedColorsNull = c.data.mixedType.colors === null;
    for (let i = 0; i < 20; i++) {
      c.add('mixedType', idMat, {
        r: 0.1 + i * 0.02,
        g: 0.25,
        b: 0.3 + i * 0.01,
      });
    }
    const finished = c.finish().mixedType;
    let zeroBackfillOk = true;
    for (let i = 0; i < 20 * 3; i++) {
      if (finished.colors[i] !== 0) {
        zeroBackfillOk = false;
        break;
      }
    }
    let rgbExactOk = true;
    for (let i = 0; i < 20; i++) {
      const o = (20 + i) * 3;
      if (
        finished.colors[o] !== Math.fround(0.1 + i * 0.02) ||
        finished.colors[o + 1] !== Math.fround(0.25) ||
        finished.colors[o + 2] !== Math.fround(0.3 + i * 0.01)
      ) {
        rgbExactOk = false;
        break;
      }
    }
    rec.check(
      'InstanceCollector mixed untinted (16->32) then tinted (32->64) preserves zero-backfill and exact RGB',
      untintedCap === 32 &&
        untintedColorsNull &&
        finished.count === 40 &&
        finished.colors instanceof Float32Array &&
        finished.colors.length === 120 &&
        zeroBackfillOk &&
        rgbExactOk,
      `untintedCap=${untintedCap}, untintedColorsNull=${untintedColorsNull}, count=${finished.count}, zeroBackfillOk=${zeroBackfillOk}, rgbExactOk=${rgbExactOk}`
    );

    // breakables() 65535 -> Uint16Array, 65536 -> independent Uint32Array upgrades
    const makeBreakableCollector = (partCount, maxIdx) => {
      const col = new InstanceCollector();
      col.typeIds.set('p0', 0);
      col.propKinds.push(BREAKABLE.SMALL);
      col.propStarts.push(0);
      col.partTypes = new Array(partCount).fill(0);
      col.partIndices = new Array(partCount).fill(0);
      if (partCount > 0) col.partIndices[partCount - 1] = maxIdx;
      return col.breakables();
    };
    const b65535 = makeBreakableCollector(65535, 65535);
    const bStarts32Only = makeBreakableCollector(65536, 65535);
    const bParts32Only = makeBreakableCollector(1, 65536);
    rec.check(
      'InstanceCollector.breakables() uses Uint16Array at 65535 and independently upgrades propStarts/partIndices at 65536',
      b65535.propStarts instanceof Uint16Array &&
        b65535.partIndices instanceof Uint16Array &&
        b65535.propStarts[1] === 65535 &&
        b65535.partIndices[65534] === 65535 &&
        bStarts32Only.propStarts instanceof Uint32Array &&
        bStarts32Only.propStarts[1] === 65536 &&
        bStarts32Only.partIndices instanceof Uint16Array &&
        bParts32Only.propStarts instanceof Uint16Array &&
        bParts32Only.partIndices instanceof Uint32Array &&
        bParts32Only.partIndices[0] === 65536,
      `65535=(${b65535.propStarts.constructor.name},${b65535.partIndices.constructor.name}), starts32=(${bStarts32Only.propStarts.constructor.name},${bStarts32Only.partIndices.constructor.name}), parts32=(${bParts32Only.propStarts.constructor.name},${bParts32Only.partIndices.constructor.name})`
    );
  }

  // 8. terrain-geometry.js _instancedMeshPool cap, duplicate guard, best-fit, and clear
  {
    const prevLocalStorage = Object.getOwnPropertyDescriptor(
      globalThis,
      'localStorage'
    );
    const prevDocument = Object.getOwnPropertyDescriptor(
      globalThis,
      'document'
    );
    const fakeCtx = {
      fillStyle: '',
      createRadialGradient: () => ({addColorStop: () => {}}),
      fillRect: () => {},
    };
    globalThis.localStorage = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    };
    globalThis.document = {
      createElement: () => ({width: 0, height: 0, getContext: () => fakeCtx}),
      getElementById: () => null,
    };
    let tg;
    try {
      tg = await import('../terrain-geometry.js');
    } finally {
      if (prevLocalStorage) {
        Object.defineProperty(globalThis, 'localStorage', prevLocalStorage);
      } else {
        delete globalThis.localStorage;
      }
      if (prevDocument) {
        Object.defineProperty(globalThis, 'document', prevDocument);
      } else {
        delete globalThis.document;
      }
    }

    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial();
    let poolCapOk;
    let dupReleaseOk;
    let bestFitOk;
    let clearPoolOk;
    let poolDetail;
    try {
      tg.clearInstancedMeshPool();
      let disposedCount = 0;
      const makeMesh = (cap) => {
        const m = new THREE.InstancedMesh(geo, mat, cap);
        const origDispose = m.dispose.bind(m);
        m._disposeCalls = 0;
        m.dispose = () => {
          m._disposeCalls++;
          disposedCount++;
          origDispose();
        };
        return m;
      };

      const twenty = [];
      for (let i = 0; i < 20; i++) {
        const m = makeMesh(16);
        twenty.push(m);
        tg.releaseInstancedMesh(m);
      }
      const statsCap = tg.getInstancedMeshPoolStats();
      poolCapOk =
        statsCap.keys === 1 &&
        statsCap.meshes === 12 &&
        disposedCount === 8 &&
        twenty.slice(0, 12).every((m) => m._disposeCalls === 0) &&
        twenty.slice(12).every((m) => m._disposeCalls === 1);

      // Duplicate release of an already-pooled mesh while at cap 12
      const dupTarget = twenty[0];
      tg.releaseInstancedMesh(dupTarget);
      const statsAfterDup = tg.getInstancedMeshPoolStats();
      dupReleaseOk =
        statsAfterDup.meshes === 12 &&
        dupTarget._disposeCalls === 0 &&
        disposedCount === 8;

      tg.clearInstancedMeshPool();
      const afterClear1 = tg.getInstancedMeshPoolStats();

      // Best-fit bounded at Math.max(count * 4, 16)
      const m16 = makeMesh(16);
      const m32 = makeMesh(32);
      const m128 = makeMesh(128);
      const m512 = makeMesh(512);
      m32.frustumCulled = true;
      m32.matrixAutoUpdate = false;
      tg.releaseInstancedMesh(m16);
      tg.releaseInstancedMesh(m32);
      m32.visible = false;
      tg.releaseInstancedMesh(m128);
      tg.releaseInstancedMesh(m512);

      const got20 = tg.getInstancedMesh(geo, mat, 20);
      const got16 = tg.getInstancedMesh(geo, mat, 16);
      // Only [128, 512] remain in pool; count=10 has maxCap=40 < 128 -> fresh 16-cap
      const got10 = tg.getInstancedMesh(geo, mat, 10);
      bestFitOk =
        got20 === m32 &&
        got20.count === 20 &&
        got20.frustumCulled === false &&
        got20.visible === true &&
        got20.matrixAutoUpdate === true &&
        got16 === m16 &&
        got10 !== m128 &&
        got10 !== m512 &&
        got10.instanceMatrix.count === 16 &&
        tg.getInstancedMeshPoolStats().meshes === 2;

      got20.dispose();
      got16.dispose();
      got10.dispose();
      const dispBeforeClear = disposedCount;
      tg.clearInstancedMeshPool();
      const afterClear2 = tg.getInstancedMeshPoolStats();
      clearPoolOk =
        afterClear1.keys === 0 &&
        afterClear1.meshes === 0 &&
        afterClear1.bytes === 0 &&
        disposedCount - dispBeforeClear === 2 &&
        m128._disposeCalls === 1 &&
        m512._disposeCalls === 1 &&
        afterClear2.keys === 0 &&
        afterClear2.meshes === 0 &&
        afterClear2.bytes === 0;
      poolDetail = `capOk=${poolCapOk} (meshes=${statsCap.meshes}), dupOk=${dupReleaseOk}, bestFitOk=${bestFitOk}, clearOk=${clearPoolOk}`;
    } finally {
      tg.clearInstancedMeshPool();
      geo.dispose();
      mat.dispose();
    }
    rec.check(
      'terrain-geometry.js _instancedMeshPool enforces cap=12, duplicate guard, best-fit<=4x, and clear disposal',
      poolCapOk && dupReleaseOk && bestFitOk && clearPoolOk,
      poolDetail
    );
  }

  return rec.summary();
}

// --- TIER 3: Cross-Feature Pairwise (Pure Node) ---
async function runTier3(quiet) {
  const rec = createTierRecorder(
    3,
    'Cross-feature pairwise & determinism (pure Node)',
    quiet
  );
  useSeed(AUDIT_SEED, null);

  // 1. Pairwise matrix: 7 biomes x segments {20, 30, 50} x enableObjects {true, false} + terrainOnly:true
  const matrixBiomes = [
    {name: 'land', cx: 0, cz: 0},
    {name: 'swamp', cx: -6, cz: 5},
    {name: 'desert', cx: -7, cz: 13},
    {name: 'snow', cx: -2, cz: -11},
    {name: 'packIce', cx: 0, cz: -26},
    {name: 'alienEast', cx: 39, cz: 0},
    {name: 'alienWest', cx: -41, cz: 2},
  ];
  const matrixStructIssues = [];
  const matrixDeadColorIssues = [];
  const matrixTerrainOnlyIssues = [];

  for (const b of matrixBiomes) {
    for (const seg of [20, 30, 50]) {
      const expVerts = (seg + 1) * (seg + 1) * 3;
      const withObj = genChunk(b.cx, b.cz, {
        segments: seg,
        enableObjects: true,
      });
      const noObj = genChunk(b.cx, b.cz, {segments: seg, enableObjects: false});

      if (
        withObj.result.buffers.terrainPositions.length !== expVerts ||
        noObj.result.buffers.terrainPositions.length !== expVerts ||
        totalInstances(noObj.result.instanceData) !== 0 ||
        !inspectTransferables(withObj.transferables).ok ||
        !inspectTransferables(noObj.transferables).ok
      ) {
        matrixStructIssues.push(`${b.name}@seg${seg}`);
      }
      for (const [type, d] of Object.entries(withObj.result.instanceData)) {
        if (d.matrices.byteLength !== d.count * 16 * 4) {
          matrixStructIssues.push(`${b.name}@seg${seg}.${type} matBytes`);
        }
        if (d.colors !== null && d.colors !== undefined) {
          if (d.colors.byteLength !== d.count * 3 * 4) {
            matrixStructIssues.push(`${b.name}@seg${seg}.${type} colBytes`);
          } else if (
            !ZERO_COLOR_EXEMPT_TYPES.has(type) &&
            !hasNonZeroFloat(d.colors)
          ) {
            matrixDeadColorIssues.push(`${b.name}@seg${seg}.${type}`);
          }
        }
      }
    }
    const tBase = genChunk(b.cx, b.cz, {
      segments: 30,
      enableObjects: false,
      morphGrid: null,
      terrainOnly: false,
    });
    const tOnly = genChunk(b.cx, b.cz, {
      segments: 30,
      enableObjects: false,
      morphGrid: null,
      terrainOnly: true,
    });
    if (
      tOnly.transferables.length !== 2 ||
      !inspectTransferables(tOnly.transferables).ok ||
      tOnly.result.buffers.waterDepthRGBA != null ||
      tOnly.result.buffers.waterPositions != null ||
      totalInstances(tOnly.result.instanceData) !== 0 ||
      !typedArraysEqual(
        tOnly.result.buffers.terrainPositions,
        tBase.result.buffers.terrainPositions
      ) ||
      !typedArraysEqual(
        tOnly.result.buffers.terrainColors,
        tBase.result.buffers.terrainColors
      ) ||
      tOnly.result.maxChunkHeight !== tBase.result.maxChunkHeight
    ) {
      matrixTerrainOnlyIssues.push(
        `${b.name}: tf=${tOnly.transferables.length}`
      );
    }
  }
  // Extra terrainOnly parity checks: forceContinent='boot' and xmas='full'
  try {
    for (const extra of [
      {
        label: 'boot',
        cx: 0,
        cz: 0,
        opts: {forceContinent: 'boot', xmas: null},
      },
      {
        label: 'xmasFull',
        cx: -2,
        cz: -12,
        opts: {forceContinent: null, xmas: 'full'},
      },
    ]) {
      useSeed(AUDIT_SEED, extra.opts.xmas);
      ChillFlightLogic.CONTINENT = extra.opts.forceContinent;
      const base = genChunk(extra.cx, extra.cz, {
        segments: 30,
        enableObjects: false,
        morphGrid: null,
        terrainOnly: false,
        ...extra.opts,
      });
      const fast = genChunk(extra.cx, extra.cz, {
        segments: 30,
        enableObjects: false,
        morphGrid: null,
        terrainOnly: true,
        ...extra.opts,
      });
      if (
        fast.transferables.length !== 2 ||
        !typedArraysEqual(
          fast.result.buffers.terrainPositions,
          base.result.buffers.terrainPositions
        ) ||
        !typedArraysEqual(
          fast.result.buffers.terrainColors,
          base.result.buffers.terrainColors
        ) ||
        fast.result.maxChunkHeight !== base.result.maxChunkHeight
      ) {
        matrixTerrainOnlyIssues.push(extra.label);
      }
    }
  } finally {
    useSeed(AUDIT_SEED, null);
  }

  rec.check(
    '7-biome x 3-preset x enableObjects matrix structure & transferable hygiene',
    matrixStructIssues.length === 0,
    matrixStructIssues.slice(0, 6).join('; ')
  );
  rec.check(
    '7-biome x 3-preset matrix has zero dead zero-filled colors buffers',
    matrixDeadColorIssues.length === 0,
    `found ${matrixDeadColorIssues.length} zero-filled color buffers (e.g. ${matrixDeadColorIssues.slice(0, 4).join(', ')})`
  );
  rec.check(
    '7-biome + forceContinent:boot + xmas:full terrainOnly:true bit-exact parity (pos, col, maxChunkHeight)',
    matrixTerrainOnlyIssues.length === 0,
    matrixTerrainOnlyIssues.join('; ')
  );

  // 2. Breakables + untinted colors === null compatibility check
  const bkColorIssues = [];
  let untintedBreakablesNullCount = 0;
  let untintedBreakablesZeroBufCount = 0;
  let tintedBreakablesValidCount = 0;
  for (const [label, cx, cz] of [
    ['land', 0, 0],
    ['town', -3, 1],
    ['swamp', -6, 5],
    ['desert', -7, 13],
  ]) {
    const {result} = genChunk(cx, cz, {segments: 30});
    const bk = result.breakables;
    const checkedTypes = new Set();
    for (let j = 0; j < bk.partTypes.length; j++) {
      const type = bk.types[bk.partTypes[j]];
      const idx = bk.partIndices[j];
      const d = result.instanceData[type];
      if (!d || idx >= d.count) {
        bkColorIssues.push(`${label}.${type}[${idx}] out of bounds`);
        continue;
      }
      if (d.colors === null) {
        if (!checkedTypes.has(type)) {
          checkedTypes.add(type);
          untintedBreakablesNullCount++;
        }
      } else {
        const c0 = d.colors[idx * 3];
        const c1 = d.colors[idx * 3 + 1];
        const c2 = d.colors[idx * 3 + 2];
        if (
          !Number.isFinite(c0) ||
          !Number.isFinite(c1) ||
          !Number.isFinite(c2)
        ) {
          bkColorIssues.push(`${label}.${type}[${idx}] non-finite color`);
        }
        if (!checkedTypes.has(type)) {
          checkedTypes.add(type);
          if (ZERO_COLOR_EXEMPT_TYPES.has(type) || hasNonZeroFloat(d.colors)) {
            tintedBreakablesValidCount++;
          } else {
            untintedBreakablesZeroBufCount++;
          }
        }
      }
    }
  }
  rec.check(
    'breakables compatibility with lazy null colors (tinted valid, untinted null)',
    bkColorIssues.length === 0 &&
      tintedBreakablesValidCount > 0 &&
      untintedBreakablesNullCount > 0 &&
      untintedBreakablesZeroBufCount === 0,
    `issues=${bkColorIssues.length}, tintedValid=${tintedBreakablesValidCount}, untintedNull=${untintedBreakablesNullCount}, untintedZeroFilled=${untintedBreakablesZeroBufCount}`
  );

  // 3. Determinism across repeated runs & seed epoch switch (20260928 -> 20260101 -> 20260928)
  const snapshotChunk = (cx, cz, seed) => {
    useSeed(seed, null);
    return genChunk(cx, cz, {segments: 30, worldSeed: seed}).result;
  };
  const compareChunks = (a, b) => {
    if (
      !typedArraysEqual(a.buffers.terrainPositions, b.buffers.terrainPositions)
    ) {
      return 'terrainPositions mismatch';
    }
    if (!typedArraysEqual(a.buffers.terrainColors, b.buffers.terrainColors)) {
      return 'terrainColors mismatch';
    }
    const keysA = Object.keys(a.instanceData).sort();
    const keysB = Object.keys(b.instanceData).sort();
    if (keysA.join(',') !== keysB.join(',')) {
      return `instanceData keys mismatch (${keysA.length} vs ${keysB.length})`;
    }
    for (const k of keysA) {
      const da = a.instanceData[k];
      const db = b.instanceData[k];
      if (da.count !== db.count) return `${k} count mismatch`;
      if (!typedArraysEqual(da.matrices, db.matrices))
        return `${k} matrices mismatch`;
      if (!typedArraysEqual(da.colors, db.colors))
        return `${k} colors mismatch`;
    }
    if (
      !typedArraysEqual(a.breakables.kinds, b.breakables.kinds) ||
      !typedArraysEqual(a.breakables.propStarts, b.breakables.propStarts) ||
      !typedArraysEqual(a.breakables.partTypes, b.breakables.partTypes) ||
      !typedArraysEqual(a.breakables.partIndices, b.breakables.partIndices) ||
      a.breakables.types.join(',') !== b.breakables.types.join(',')
    ) {
      return 'breakables mismatch';
    }
    return '';
  };

  let diffSeedChanged;
  let landDiff;
  let townDiff;
  try {
    const landA = snapshotChunk(0, 0, AUDIT_SEED);
    const townA = snapshotChunk(-3, 1, AUDIT_SEED);
    const landOther = snapshotChunk(0, 0, 20260101);
    const landB = snapshotChunk(0, 0, AUDIT_SEED);
    const townB = snapshotChunk(-3, 1, AUDIT_SEED);
    diffSeedChanged = !typedArraysEqual(
      landA.buffers.terrainPositions,
      landOther.buffers.terrainPositions
    );
    landDiff = compareChunks(landA, landB);
    townDiff = compareChunks(townA, townB);
  } finally {
    useSeed(AUDIT_SEED, null);
  }
  rec.check(
    'bit-exact determinism across seed switch 20260928 -> 20260101 -> 20260928',
    diffSeedChanged && !landDiff && !townDiff,
    `diffSeedChanged=${diffSeedChanged}, land=${landDiff || 'ok'}, town=${townDiff || 'ok'}`
  );

  // 4. Worker priority queue ordering under backpressure (20 mixed near+far jobs)
  {
    const {factory, dispatched, pending} = makeManualWorkerFactory();
    const mgr = new TerrainWorkerManager(1, {
      createWorker: factory,
      jobTimeoutMs: 500,
    });
    const promises = [];
    // Blocker job occupies the sole worker
    promises.push(mgr.requestChunk(99, 99, {kind: 'near', priority: 100}));

    // Deterministic shuffled order of priorities 1..20 mixing near & far
    const priorities = [
      7, 19, 3, 14, 1, 20, 11, 5, 16, 9, 2, 18, 12, 6, 15, 4, 17, 8, 13, 10,
    ];
    for (let i = 0; i < priorities.length; i++) {
      const p = priorities[i];
      promises.push(
        mgr.requestChunk(i, p, {
          kind: i % 2 === 0 ? 'near' : 'far',
          priority: p,
        })
      );
    }
    while (pending.length > 0) {
      pending.shift().resolve();
      await Promise.resolve();
    }
    await Promise.all(promises);

    // Jobs 1..20 (after blocker at index 0) must be dispatched with chunkZ == priority descending
    const order = dispatched.slice(1).map((d) => d.payload.chunkZ);
    let descending = order.length === 20;
    for (let i = 0; i < order.length; i++) {
      if (order[i] !== 20 - i) {
        descending = false;
        break;
      }
    }
    rec.check(
      'TerrainWorkerManager dispatches 20 backpressured near+far jobs in strict priority order',
      descending,
      `actual order=[${order.join(',')}]`
    );
  }

  // 5. Epoch & cache invalidation edge cases (CONTINENT switch, same-epoch instances, external seed, customMap)
  {
    const cacheIssues = [];
    try {
      // (a) Switch CONTINENT without reseeding simplex
      useSeed(AUDIT_SEED, null);
      const continents = [
        'leaning',
        'taper',
        'crescent',
        'lobes',
        'boot',
        null,
      ];
      for (const cont of continents) {
        ChillFlightLogic.CONTINENT = cont;
        const fresh = new SimplexNoise();
        fresh.seed(AUDIT_SEED);
        const pyrCached = ChillFlightLogic.pyramidSite(simplex, ELEV_PARAMS);
        const pyrFresh = ChillFlightLogic.pyramidSite(fresh, ELEV_PARAMS);
        const hwCached = ChillFlightLogic.highwayY(
          -5000,
          0,
          simplex,
          ELEV_PARAMS
        );
        const hwFresh = ChillFlightLogic.highwayY(-5000, 0, fresh, ELEV_PARAMS);
        const plzCached = ChillFlightLogic.townPlazaSites(simplex, ELEV_PARAMS);
        const plzFresh = ChillFlightLogic.townPlazaSites(fresh, ELEV_PARAMS);
        if (
          JSON.stringify(pyrCached) !== JSON.stringify(pyrFresh) ||
          hwCached !== hwFresh ||
          JSON.stringify(plzCached) !== JSON.stringify(plzFresh)
        ) {
          cacheIssues.push(`continent=${String(cont)} stale cache`);
        }
      }

      // (b) Interleave two SimplexNoise instances with identical seedEpoch === 1
      useSeed(AUDIT_SEED, null);
      const sA = new SimplexNoise();
      const sB = new SimplexNoise();
      sA.seed(AUDIT_SEED);
      sB.seed(20260101);
      if (sA.seedEpoch !== 1 || sB.seedEpoch !== 1) {
        cacheIssues.push(
          `expected seedEpoch=1 (got ${sA.seedEpoch},${sB.seedEpoch})`
        );
      }
      const hwA1 = ChillFlightLogic.highwayY(-5000, 1000, sA, ELEV_PARAMS);
      const hwB1 = ChillFlightLogic.highwayY(-5000, 1000, sB, ELEV_PARAMS);
      const hwA2 = ChillFlightLogic.highwayY(-5000, 1000, sA, ELEV_PARAMS);
      const hwB2 = ChillFlightLogic.highwayY(-5000, 1000, sB, ELEV_PARAMS);
      const bcA1 = ChillFlightLogic.basaltCell(3, 5, sA);
      const bcB1 = ChillFlightLogic.basaltCell(3, 5, sB);
      const bcA2 = ChillFlightLogic.basaltCell(3, 5, sA);
      const bcB2 = ChillFlightLogic.basaltCell(3, 5, sB);
      if (
        hwA1 !== hwA2 ||
        hwB1 !== hwB2 ||
        hwA1 === hwB1 ||
        JSON.stringify(bcA1) !== JSON.stringify(bcA2) ||
        JSON.stringify(bcB1) !== JSON.stringify(bcB2) ||
        JSON.stringify(bcA1) === JSON.stringify(bcB1)
      ) {
        cacheIssues.push(
          'same-epoch cross-contamination between SimplexNoise instances'
        );
      }

      // (c) External simplex.seed(777777) between chunks: explicit worldSeed re-syncs, undefined respects external seed
      useSeed(AUDIT_SEED, null);
      const baselineAudit = genChunk(0, 0, {
        segments: 20,
        worldSeed: AUDIT_SEED,
        terrainOnly: true,
        enableObjects: false,
        morphGrid: null,
      }).result.buffers.terrainPositions;
      simplex.seed(777777);
      const externalRef = genChunk(0, 0, {
        segments: 20,
        worldSeed: undefined,
        terrainOnly: true,
        enableObjects: false,
        morphGrid: null,
      }).result.buffers.terrainPositions;
      const resyncedAudit = genChunk(0, 0, {
        segments: 20,
        worldSeed: AUDIT_SEED,
        terrainOnly: true,
        enableObjects: false,
        morphGrid: null,
      }).result.buffers.terrainPositions;
      simplex.seed(777777);
      const externalAgain = genChunk(0, 0, {
        segments: 20,
        worldSeed: undefined,
        terrainOnly: true,
        enableObjects: false,
        morphGrid: null,
      }).result.buffers.terrainPositions;
      if (
        !typedArraysEqual(resyncedAudit, baselineAudit) ||
        !typedArraysEqual(externalAgain, externalRef) ||
        typedArraysEqual(externalRef, baselineAudit)
      ) {
        cacheIssues.push(
          'external simplex.seed re-sync / undefined worldSeed mismatch'
        );
      }

      // (d) customMap activation post-cache without reseeding invalidates eastRoadLine & coastRoadLine (Bug #1 regression)
      useSeed(AUDIT_SEED, null);
      ChillFlightLogic.getElevation(0, 0, simplex, ELEV_PARAMS);
      const spanBefore = ChillFlightLogic.eastRoadSpan();
      const coastBefore = ChillFlightLogic.COAST_ROADS.map((m) =>
        ChillFlightLogic.coastRoadSpan(m)
      );
      const rfBefore = ChillFlightLogic.getRoadFactor(8121.94, 21224.0);
      ChillFlightLogic.customMap = {
        width: 64,
        height: 64,
        data: new Float32Array(64 * 64).fill(0.5),
      };
      const spanAfter = ChillFlightLogic.eastRoadSpan();
      const coastAfter = ChillFlightLogic.COAST_ROADS.map((m) =>
        ChillFlightLogic.coastRoadSpan(m)
      );
      const rfAfter = ChillFlightLogic.getRoadFactor(8121.94, 21224.0);
      const nearAfter = ChillFlightLogic.boxNearHighway(
        8072,
        8172,
        21174,
        21274
      );
      if (
        !spanBefore ||
        !coastBefore.some(Boolean) ||
        rfBefore <= 0 ||
        spanAfter !== null ||
        coastAfter.some((s) => s !== null) ||
        rfAfter !== 0 ||
        nearAfter !== false
      ) {
        cacheIssues.push(
          `customMap post-cache leak (spanBefore=${JSON.stringify(spanBefore)}, coastBefore=${JSON.stringify(coastBefore)}, rfBefore=${rfBefore}, spanAfter=${JSON.stringify(spanAfter)}, coastAfter=${JSON.stringify(coastAfter)}, rfAfter=${rfAfter}, nearAfter=${nearAfter})`
        );
      }
    } finally {
      useSeed(AUDIT_SEED, null);
    }
    rec.check(
      'epoch & cache invalidation (CONTINENT switch, same-epoch instances, external seed, customMap post-cache)',
      cacheIssues.length === 0,
      cacheIssues.join('; ')
    );
  }

  // 6. TerrainWorkerManager updatePriorities(), poolSize=3 single-sort FIFO tie-break, and worldSeed:0 forwarding
  {
    const {factory, dispatched, pending} = makeManualWorkerFactory();
    const mgr = new TerrainWorkerManager(3, {
      createWorker: factory,
      jobTimeoutMs: 500,
    });
    const promises = [];
    // 3 blocker jobs fill all 3 workers
    promises.push(mgr.requestChunk(90, 0, {kind: 'near', priority: 100}));
    promises.push(mgr.requestChunk(91, 0, {kind: 'near', priority: 100}));
    promises.push(mgr.requestChunk(92, 0, {kind: 'near', priority: 100}));

    // Queue mixed near & far jobs under backpressure (with intentional tie on cx=2 and cx=3)
    promises.push(mgr.requestChunk(1, 0, {kind: 'near', priority: 1}));
    promises.push(mgr.requestChunk(10, 0, {kind: 'far', priority: 50}));
    promises.push(mgr.requestChunk(2, 0, {kind: 'near', priority: 2}));
    promises.push(mgr.requestChunk(3, 0, {kind: 'near', priority: 3}));
    promises.push(mgr.requestChunk(11, 0, {kind: 'far', priority: 5}));
    promises.push(mgr.requestChunk(4, 0, {kind: 'near', priority: 4}));

    // Reprioritize near jobs: cx=1 -> 40, cx=2 -> 30, cx=3 -> 30 (tie: cx=2 queued first), cx=4 -> 20
    const newPrio = {1: 40, 2: 30, 3: 30, 4: 20};
    mgr.updatePriorities((cx) => newPrio[cx] ?? 0);
    const far10Prio = mgr.jobQueue.find(
      (j) => j.kind === 'far' && j.payload.chunkX === 10
    )?.priority;
    const far11Prio = mgr.jobQueue.find(
      (j) => j.kind === 'far' && j.payload.chunkX === 11
    )?.priority;

    // Also test worldSeed: 0 forwarding (Bug #2 regression)
    promises.push(
      mgr.requestChunk(5, 0, {kind: 'near', priority: 1, worldSeed: 0})
    );

    while (pending.length > 0) {
      pending.shift().resolve();
      await Promise.resolve();
    }
    await Promise.all(promises);

    const afterBlockers = dispatched.slice(3).map((d) => d.payload.chunkX);
    const expectedOrder = [10, 1, 2, 3, 4, 11, 5];
    const orderOk = afterBlockers.join(',') === expectedOrder.join(',');
    const seed0Payload = dispatched.find(
      (d) => d.payload.chunkX === 5
    )?.payload;
    const seed0Distinct = !typedArraysEqual(
      genChunk(0, 0, {
        segments: 10,
        worldSeed: 0,
        terrainOnly: true,
        enableObjects: false,
        morphGrid: null,
      }).result.buffers.terrainPositions,
      genChunk(0, 0, {
        segments: 10,
        worldSeed: 1,
        terrainOnly: true,
        enableObjects: false,
        morphGrid: null,
      }).result.buffers.terrainPositions
    );
    useSeed(AUDIT_SEED, null);

    rec.check(
      'TerrainWorkerManager poolSize=3 updatePriorities() keeps far intact, FIFO tie-breaks, and preserves worldSeed:0',
      far10Prio === 50 &&
        far11Prio === 5 &&
        orderOk &&
        seed0Payload?.worldSeed === 0 &&
        seed0Distinct,
      `farPrios=(${far10Prio},${far11Prio}), order=[${afterBlockers.join(',')}], worldSeed=${String(seed0Payload?.worldSeed)}, seed0Distinct=${seed0Distinct}`
    );
  }

  return rec.summary();
}

// --- TIER 4: Real-World Application Scenarios (Single-Tab Headless Chrome) ---
async function runTier4(quiet) {
  const rec = createTierRecorder(
    4,
    'Real-world single-tab Chrome multi-biome tour & preset switch',
    quiet
  );

  const browser = await launch();
  let tour;
  let pageErrors = [];
  let geoAudit = null;
  let poolExportAudit = null;
  let rebuild = null;
  let vboGrowthAudit = null;
  let instancerAudit = null;
  let breakablesRuntimeAudit = null;
  let updateChunksAudit = null;

  try {
    tour = await runTour(browser, {
      preset: 'mid',
      onBeforeClose: async (page) => {
        pageErrors = [...(page.errors || [])];
        geoAudit = await page.evaluate(async () => {
          const {scene} = await window.gameModule('scene.js');
          const {state} = await window.gameModule('state.js');
          const tg = await window.gameModule('terrain-geometry.js');

          let nearCount = 0;
          let nearUvCount = 0;
          const nearIndices = new Set();
          for (const chunk of tg.chunks.values()) {
            for (const child of chunk.children) {
              if (
                child.isMesh &&
                !child.isInstancedMesh &&
                child.geometry?.userData?.poolType === 'terrain'
              ) {
                nearCount++;
                if (child.geometry.attributes?.uv) nearUvCount++;
                if (child.geometry.index) nearIndices.add(child.geometry.index);
              }
            }
          }

          let farCount = 0;
          let farUvCount = 0;
          const farIndices = new Set();
          for (const child of scene.children) {
            if (
              child.isMesh &&
              !child.isInstancedMesh &&
              !child.name &&
              child.userData?.skipWaterReflection &&
              child.material?.type === 'MeshLambertMaterial' &&
              child.geometry?.attributes?.position &&
              child.geometry?.attributes?.color
            ) {
              farCount++;
              if (child.geometry.attributes?.uv) farUvCount++;
              if (child.geometry.index) farIndices.add(child.geometry.index);
            }
          }

          return {
            segments: state.SEGMENTS,
            nearCount,
            nearUvCount,
            uniqueNearIndices: nearIndices.size,
            farCount,
            farUvCount,
            uniqueFarIndices: farIndices.size,
          };
        });

        poolExportAudit = await page.evaluate(async () => {
          const tg = await window.gameModule('terrain-geometry.js');
          return {
            hasClearInstancedMeshPool:
              typeof tg.clearInstancedMeshPool === 'function',
          };
        });

        rebuild = await measureRebuild(page);

        // Direct Feature #10 check: grow an already-rendered tile mesh via
        // _tileMesh() and verify gl.deleteBuffer() is called for the replaced
        // instanceMatrix (and instanceColor) VBOs. Runs last right before tab close.
        vboGrowthAudit = await page.evaluate(async () => {
          const {scene} = await window.gameModule('scene.js');
          const {renderer, camera} = await window.gameModule('sky.js');
          const {renderFrame} = await window.gameModule('outline-pass.js');
          const tc = await window.gameModule('terrain-chunks.js');
          const gi = tc.globalInstancer;
          const gl = renderer?.getContext?.();
          const stats = gl?.[Symbol.for('chillFlight.glBufStats')];
          if (!stats) {
            return {ok: false, reason: 'glBufStats tracker not attached'};
          }

          let target = null;
          for (const [type, info] of gi.types) {
            for (const [meshKey, m] of info.tiles) {
              const cap = m.instanceMatrix?.count || 0;
              if (
                !m.parent ||
                !m.parent.visible ||
                !m.visible ||
                m.count <= 0 ||
                cap <= 0 ||
                cap >= (info.maxInstances || Infinity)
              ) {
                continue;
              }
              const candidate = {type, info, meshKey, mesh: m, cap};
              if (m.parent === gi.group && m.instanceColor) {
                target = candidate;
                break;
              }
              if (!target) target = candidate;
            }
            if (
              target &&
              target.mesh.parent === gi.group &&
              target.mesh.instanceColor
            ) {
              break;
            }
          }
          if (!target) {
            return {ok: false, reason: 'no active growable tile mesh found'};
          }

          const {type, info, meshKey, mesh: oldMesh, cap: oldCap} = target;
          const isFar = meshKey.endsWith('|far');
          const [tileX, tileZ] = meshKey.split('|')[0].split(',').map(Number);
          const hadColor = Boolean(oldMesh.instanceColor);
          const expectedDeletes = hadColor ? 2 : 1;

          // Guarantee Three.js has allocated GPU VBOs for oldMesh before growing.
          const prevCulled = oldMesh.frustumCulled;
          oldMesh.frustumCulled = false;
          renderFrame(scene, camera);
          oldMesh.frustumCulled = prevCulled;

          const deletedBefore = stats.deleted;
          const newMesh = gi._tileMesh(
            info,
            meshKey,
            tileX,
            tileZ,
            oldCap + 1,
            oldMesh.geometry,
            isFar
          );
          const deletedAfter = stats.deleted;
          const deletedDelta = deletedAfter - deletedBefore;

          return {
            ok: newMesh !== oldMesh && deletedDelta >= expectedDeletes,
            type,
            meshKey,
            oldCap,
            newCap: newMesh?.instanceMatrix?.count || 0,
            replaced: newMesh !== oldMesh,
            hadColor,
            expectedDeletes,
            deletedBefore,
            deletedAfter,
            deletedDelta,
          };
        });

        // Tier 5 Gap 3: GlobalInstanceManager shrink hysteresis VBO disposal,
        // no ping-pong, windmillBladesDepthMat retention across dispose -> recreate,
        // and mixed colors===null + non-null colors tile merge (both orders).
        instancerAudit = await page.evaluate(async () => {
          const {scene} = await window.gameModule('scene.js');
          const {renderer, camera, dirLight} =
            await window.gameModule('sky.js');
          const {renderFrame} = await window.gameModule('outline-pass.js');
          const tg = await window.gameModule('terrain-geometry.js');
          const tc = await window.gameModule('terrain-chunks.js');
          const gi = tc.globalInstancer;
          const gl = renderer?.getContext?.();
          const stats = gl?.[Symbol.for('chillFlight.glBufStats')];
          if (!stats) {
            return {ok: false, reason: 'glBufStats tracker not attached'};
          }
          const baseGeo = tg.townStreetGeo;
          const baseMat = gi.types.get('pineLeaves')?.mat || tg.windmillBaseMat;

          // (a) Shrink hysteresis + no ping-pong + cap === 16 floor guard
          let shrinkOk;
          let noPingPongOk;
          let floor16Ok;
          let shrinkDetail;
          const tmpGeo = baseGeo.clone();
          const tmpMat = baseMat.clone();
          const tmpType = '__tier5_shrink_test';
          gi.registerType(tmpType, tmpGeo, tmpMat, 512, true, false, {
            alwaysVisible: true,
          });
          try {
            const info = gi.types.get(tmpType);
            const mKey = '0,0';
            const mBig = gi._tileMesh(info, mKey, 0, 0, 48, tmpGeo, false);
            mBig.count = 48;
            mBig.frustumCulled = false;
            renderFrame(scene, camera);
            const cap = mBig.instanceMatrix.count;

            // Above 0.33 threshold -> reuse without reallocation (no ping-pong)
            const delBeforeNoShrink = stats.deleted;
            const mReuse = gi._tileMesh(
              info,
              mKey,
              0,
              0,
              Math.ceil(cap * 0.33) + 1,
              tmpGeo,
              false
            );
            noPingPongOk =
              mReuse === mBig && stats.deleted - delBeforeNoShrink === 0;

            // Below 0.33 threshold -> shrink + gl.deleteBuffer for matrix & color
            const delBeforeShrink = stats.deleted;
            const mShrunk = gi._tileMesh(
              info,
              mKey,
              0,
              0,
              Math.floor(cap * 0.33) - 1,
              tmpGeo,
              false
            );
            const shrinkDeletes = stats.deleted - delBeforeShrink;
            const shrunkCap = mShrunk.instanceMatrix.count;
            shrinkOk =
              cap >= 32 &&
              mShrunk !== mBig &&
              shrunkCap < cap &&
              shrinkDeletes >= 2;

            // Allocate a tile at exact capacity 16 and verify curCap > 16 guard
            // prevents shrinking to cap=8 when count drops to 1
            const m16Key = '1,0';
            const m16 = gi._tileMesh(info, m16Key, 1, 0, 16, tmpGeo, false);
            m16.count = 16;
            m16.frustumCulled = false;
            renderFrame(scene, camera);
            const m16Cap = m16.instanceMatrix.count;
            const delBeforeFloor16 = stats.deleted;
            const m16Reuse = gi._tileMesh(info, m16Key, 1, 0, 1, tmpGeo, false);
            const floor16Deletes = stats.deleted - delBeforeFloor16;
            floor16Ok =
              m16Cap === 16 && m16Reuse === m16 && floor16Deletes === 0;
            shrinkDetail = `cap=${cap}, shrunkCap=${shrunkCap}, shrinkDeletes=${shrinkDeletes}, m16=${m16Cap}, floor16Deletes=${floor16Deletes}`;
          } finally {
            const info = gi.types.get(tmpType);
            if (info) {
              for (const k of [...info.tiles.keys()]) {
                gi._removeTileMesh(info, k);
              }
              if (info.shadowMesh) {
                gi.shadowGroup.remove(info.shadowMesh);
                info.shadowMesh.dispose();
                info.shadowMesh = null;
              }
              gi.types.delete(tmpType);
            }
            tmpGeo.dispose();
            tmpMat.dispose();
          }

          // (b) windmillBladesDepthMat retention across lazy shadow dispose -> recreate
          const wbInfo = gi.types.get('windmillBlades');
          const wbDepthMatOk =
            wbInfo?.customDepthMaterial === tg.windmillBladesDepthMat;
          let wbDisposed;
          let wbRecreated;
          let wbRecreateOk;
          const synthKey = '__tier5_wb_chunk';
          const synthGroup = {
            userData: {
              chunkX: 0,
              chunkZ: 0,
              instanceData: {
                windmillBlades: {
                  count: 1,
                  matrices: new Float32Array([
                    1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 100, 0, 1,
                  ]),
                  colors: null,
                },
              },
            },
          };
          const prevCastShadow = dirLight.castShadow;
          try {
            // Ensure a live shadowMesh exists with customDepthMaterial
            dirLight.castShadow = true;
            tg.chunks.set(synthKey, synthGroup);
            gi.requestRebuild();
            gi.rebuildAll();
            const created1 =
              wbInfo.shadowMesh !== null &&
              wbInfo.shadowMesh.customDepthMaterial ===
                tg.windmillBladesDepthMat;

            // Disable shadows -> rebuildAll() must lazily dispose wbInfo.shadowMesh
            dirLight.castShadow = false;
            gi.requestRebuild();
            gi.rebuildAll();
            wbDisposed = wbInfo.shadowMesh === null;

            // Re-enable shadows -> rebuildAll() must recreate shadowMesh with windmillBladesDepthMat
            dirLight.castShadow = true;
            gi.requestRebuild();
            gi.rebuildAll();
            wbRecreated =
              wbInfo.shadowMesh !== null &&
              wbInfo.shadowMesh.customDepthMaterial ===
                tg.windmillBladesDepthMat;
            wbRecreateOk = created1 && wbDisposed && wbRecreated;
          } finally {
            dirLight.castShadow = prevCastShadow;
            tg.chunks.delete(synthKey);
            gi.requestRebuild();
            gi.rebuildAll();
          }

          // (c) Mixed colors===null + non-null colors merged into same useColor tile (normal + reversed order on reused mesh)
          let mixedTileOk;
          let mixedDetail;
          const mixGeo = baseGeo.clone();
          const mixMat = baseMat.clone();
          const mixType = '__tier5_mixed_color_test';
          const chunkAKey = '__tier5_mix_a';
          const chunkBKey = '__tier5_mix_b';
          gi.registerType(mixType, mixGeo, mixMat, 64, true, false, {
            alwaysVisible: true,
          });
          try {
            const matA = new Float32Array([
              1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 80, 0, 1,
            ]);
            const matB = new Float32Array([
              1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 20, 80, 0, 1,
            ]);
            const rgbB = new Float32Array([0.2, 0.4, 0.8]);
            const gA = {
              userData: {
                chunkX: 0,
                chunkZ: 0,
                instanceData: {
                  [mixType]: {count: 1, matrices: matA, colors: null},
                },
              },
            };
            const gB = {
              userData: {
                chunkX: 1,
                chunkZ: 0,
                instanceData: {
                  [mixType]: {count: 1, matrices: matB, colors: rgbB},
                },
              },
            };
            tg.chunks.set(chunkAKey, gA);
            tg.chunks.set(chunkBKey, gB);
            gi.requestRebuild();
            gi.rebuildAll();

            const mixInfo = gi.types.get(mixType);
            const tileMesh1 = [...mixInfo.tiles.values()][0];
            const c1 = tileMesh1?.instanceColor?.array;
            const pass1Ok =
              mixInfo.shadowMesh === null &&
              tileMesh1?.count === 2 &&
              c1 &&
              c1[0] === 1 &&
              c1[1] === 1 &&
              c1[2] === 1 &&
              Math.abs(c1[3] - 0.2) < 1e-5 &&
              Math.abs(c1[4] - 0.4) < 1e-5 &&
              Math.abs(c1[5] - 0.8) < 1e-5;

            // Reverse order on the SAME reused tile mesh: chunk A tinted, chunk B null
            gA.userData.instanceData[mixType].colors = new Float32Array([
              0.7, 0.3, 0.1,
            ]);
            gB.userData.instanceData[mixType].colors = null;
            mixInfo.tileSigs.clear();
            gi._tileSigs.clear();
            gi.requestRebuild();
            gi.rebuildAll();
            const tileMesh2 = [...mixInfo.tiles.values()][0];
            const c2 = tileMesh2?.instanceColor?.array;
            const pass2Ok =
              mixInfo.shadowMesh === null &&
              tileMesh2 === tileMesh1 &&
              tileMesh2?.count === 2 &&
              c2 &&
              Math.abs(c2[0] - 0.7) < 1e-5 &&
              Math.abs(c2[1] - 0.3) < 1e-5 &&
              Math.abs(c2[2] - 0.1) < 1e-5 &&
              c2[3] === 1 &&
              c2[4] === 1 &&
              c2[5] === 1;
            mixedTileOk = Boolean(pass1Ok && pass2Ok);
            mixedDetail = `pass1Ok=${Boolean(pass1Ok)}, pass2Ok=${Boolean(pass2Ok)}, reused=${tileMesh2 === tileMesh1}`;
          } finally {
            tg.chunks.delete(chunkAKey);
            tg.chunks.delete(chunkBKey);
            const mixInfo = gi.types.get(mixType);
            if (mixInfo) {
              for (const k of [...mixInfo.tiles.keys()]) {
                gi._removeTileMesh(mixInfo, k);
              }
              if (mixInfo.shadowMesh) {
                gi.shadowGroup.remove(mixInfo.shadowMesh);
                mixInfo.shadowMesh.dispose();
                mixInfo.shadowMesh = null;
              }
              gi.types.delete(mixType);
            }
            mixGeo.dispose();
            mixMat.dispose();
            gi.requestRebuild();
            gi.rebuildAll();
          }

          const registeredShadowMeshes = new Set();
          for (const ti of gi.types.values()) {
            if (ti.shadowMesh) registeredShadowMeshes.add(ti.shadowMesh);
          }
          const leakedShadowMeshes = gi.shadowGroup.children.filter(
            (m) => !registeredShadowMeshes.has(m)
          ).length;

          return {
            ok:
              shrinkOk &&
              noPingPongOk &&
              floor16Ok &&
              wbDepthMatOk &&
              wbDisposed &&
              wbRecreated &&
              wbRecreateOk &&
              mixedTileOk &&
              leakedShadowMeshes === 0,
            shrinkOk,
            noPingPongOk,
            floor16Ok,
            shrinkDetail,
            wbDepthMatOk,
            wbDisposed,
            wbRecreated,
            wbRecreateOk,
            mixedTileOk,
            mixedDetail,
            leakedShadowMeshes,
          };
        });

        // Tier 5 Gap 5: breakables.js runtime null-color white-fill (uploadPools)
        // and hooks.onChunkDispose immediate cleanup on clearAllChunks().
        breakablesRuntimeAudit = await page.evaluate(async () => {
          const {scene} = await window.gameModule('scene.js');
          const {state} = await window.gameModule('state.js');
          const tg = await window.gameModule('terrain-geometry.js');
          const tc = await window.gameModule('terrain-chunks.js');
          const bk = await window.gameModule('breakables.js');

          const prevPaused = state.isPaused;
          state.isPaused = false;
          let targetType = null;
          let hit = null;
          let whiteFillOk = false;
          let beforeClearStats = null;
          let afterClearStats = null;
          let threw = null;
          try {
            // Find a loaded chunk with a breakable useColor prop (e.g. pineLeaves)
            // and force its colors buffer to null before breaking it.
            let targetChunk = null;
            for (const group of tg.chunks.values()) {
              const id = group.userData?.instanceData;
              if (id?.pineLeaves?.count > 0 && id?.pineTrunk?.count > 0) {
                targetChunk = group;
                targetType = 'pineLeaves';
                break;
              }
            }
            if (targetChunk && targetType) {
              targetChunk.userData.instanceData[targetType].colors = null;
              const wx = targetChunk.userData.chunkX * 1500;
              const wz = targetChunk.userData.chunkZ * 1500;
              hit = bk.breakPropNear(wx, wz, /^pineTrunk$/, {maxDist: 1500});
              bk.updateBreakables(0.016);
              beforeClearStats = bk.breakablesStats();
              const debrisMesh = scene.children.find(
                (c) => c.name === 'Breakable ' + targetType
              );
              const colArr = debrisMesh?.instanceColor?.array;
              if (debrisMesh && debrisMesh.count > 0 && colArr) {
                whiteFillOk = true;
                for (let i = 0; i < debrisMesh.count * 3; i++) {
                  if (colArr[i] !== 1) {
                    whiteFillOk = false;
                    break;
                  }
                }
              }
            }
            tc.clearAllChunks();
            afterClearStats = bk.breakablesStats();
          } catch (err) {
            threw = String(err);
          } finally {
            state.isPaused = prevPaused;
          }
          return {
            ok:
              !threw &&
              Boolean(hit) &&
              whiteFillOk &&
              beforeClearStats?.pieces > 0 &&
              afterClearStats?.pieces === 0 &&
              afterClearStats?.moving === 0 &&
              afterClearStats?.emitters === 0,
            threw,
            targetType,
            hitType: hit?.type || null,
            whiteFillOk,
            beforeClearStats,
            afterClearStats,
          };
        });

        // Tier 5 Gap 4: Feature #14 updateChunks() circular corner-chunk filter
        // and priority-sorted worker dispatch across RENDER_DISTANCE in [4, 5, 6, 8].
        updateChunksAudit = await page.evaluate(async () => {
          const {state} = await window.gameModule('state.js');
          const {planeGroup} = await window.gameModule('airplane.js');
          const tc = await window.gameModule('terrain-chunks.js');
          const twm = await window.gameModule('terrain-worker-manager.js');
          const mgr = twm.terrainWorkerManager;
          const origRequest = mgr.requestChunk.bind(mgr);
          const origUpdatePrio = mgr.updatePriorities.bind(mgr);
          const origCancelJob = mgr.cancelJob.bind(mgr);
          const origCancelReq = mgr.cancelRequests.bind(mgr);
          const origRenderDist = state.RENDER_DISTANCE;
          const origFreeCam = state.isFreeCamera;

          const expectedCorners = {4: 0, 5: 4, 6: 4, 8: 12};
          const details = [];
          let allOk = true;
          try {
            state.isFreeCamera = false;
            const anchorX = Math.round(planeGroup.position.x / 1500);
            const anchorZ = Math.round(planeGroup.position.z / 1500);
            mgr.updatePriorities = () => {};
            mgr.cancelJob = () => {};
            mgr.cancelRequests = () => {};

            for (const R of [4, 5, 6, 8]) {
              const dispatched = [];
              mgr.requestChunk = (cx, cz, opts = {}) => {
                dispatched.push({cx, cz, priority: opts.priority});
                return new Promise(() => {});
              };
              state.RENDER_DISTANCE = R;
              tc.clearAllChunks();
              tc.updateChunks();

              const expectedTotal = (2 * R + 1) ** 2 - expectedCorners[R];
              const maxDistSq = (R + 2) * (R + 2);
              let outOfCircle = 0;
              let monotonic = true;
              for (let i = 0; i < dispatched.length; i++) {
                const dx = dispatched[i].cx - anchorX;
                const dz = dispatched[i].cz - anchorZ;
                if (dx * dx + dz * dz > maxDistSq) outOfCircle++;
                if (
                  i > 0 &&
                  dispatched[i].priority > dispatched[i - 1].priority
                ) {
                  monotonic = false;
                }
              }
              const firstIsAnchor =
                dispatched.length > 0 &&
                dispatched[0].cx === anchorX &&
                dispatched[0].cz === anchorZ;
              const rOk =
                dispatched.length === expectedTotal &&
                outOfCircle === 0 &&
                monotonic &&
                firstIsAnchor;
              if (!rOk) allOk = false;
              details.push(
                `R=${R}:count=${dispatched.length}/${expectedTotal},out=${outOfCircle},mono=${monotonic},anchor=${firstIsAnchor}`
              );
            }
          } finally {
            mgr.requestChunk = origRequest;
            mgr.updatePriorities = origUpdatePrio;
            mgr.cancelJob = origCancelJob;
            mgr.cancelRequests = origCancelReq;
            state.RENDER_DISTANCE = origRenderDist;
            state.isFreeCamera = origFreeCam;
          }
          return {ok: allOk, details: details.join(' | ')};
        });
      },
    });
  } finally {
    await browser.close();
  }

  const {stops, summary} = tour;

  rec.check(
    'zero page/console errors during entire multi-biome tour and preset switch',
    pageErrors.length === 0,
    pageErrors.join(' | ')
  );

  rec.check(
    'swamp chunkInstanceColMB <= 0.65 MB (untinted props omit colors)',
    stops.swamp.chunkInstanceColMB <= 0.65,
    `actual swamp.chunkInstanceColMB=${stops.swamp.chunkInstanceColMB} MB; expected <= 0.65 MB`
  );
  rec.check(
    'land_start chunkInstanceColMB <= 0.48 MB (untinted props omit colors)',
    stops.land_start.chunkInstanceColMB <= 0.48,
    `actual land_start.chunkInstanceColMB=${stops.land_start.chunkInstanceColMB} MB; expected <= 0.48 MB`
  );
  rec.check(
    'zero dead zero-filled untinted CPU color buffers on swamp and land_start',
    stops.swamp.chunkDeadColorBuffers === 0 &&
      stops.land_start.chunkDeadColorBuffers === 0,
    `actual swamp=${stops.swamp.chunkDeadColorBuffers} (${stops.swamp.chunkDeadColorMB} MB), land_start=${stops.land_start.chunkDeadColorBuffers} (${stops.land_start.chunkDeadColorMB} MB); expected 0`
  );

  rec.check(
    'return-to-land instShadowMB delta <= 1.5 MB',
    summary.returnDelta.instShadowMB <= 1.5,
    `actual delta=${summary.returnDelta.instShadowMB} MB (start=${stops.land_start.instShadowMB}, return=${stops.land_return.instShadowMB}); expected <= 1.5 MB`
  );
  rec.check(
    'return-to-land geometries delta <= 5',
    summary.returnDelta.geometries <= 5,
    `actual delta=${summary.returnDelta.geometries} (start=${stops.land_start.geometries}, return=${stops.land_return.geometries}); expected <= 5`
  );
  rec.check(
    'warmed preset-return rendererGeometries delta <= 10',
    summary.presetReturnDelta.rendererGeometries <= 10,
    `actual delta=${summary.presetReturnDelta.rendererGeometries} (land_return=${stops.land_return.rendererGeometries}, preset_mid_return=${stops.preset_mid_return.rendererGeometries}); expected <= 10`
  );
  rec.check(
    'tile growth in _tileMesh disposes replaced WebGL VBOs via gl.deleteBuffer',
    Boolean(vboGrowthAudit?.ok),
    `actual ${JSON.stringify(vboGrowthAudit)}`
  );
  rec.check(
    'return-to-land heapMB delta <= 25 MB',
    summary.returnDelta.heapMB <= 25,
    `actual delta=${summary.returnDelta.heapMB} MB (start=${stops.land_start.heapMB}, return=${stops.land_return.heapMB}); expected <= 25 MB`
  );

  rec.check(
    'shadow lazy allocation / idle disposal on packIce (shadowMeshCount <= 6)',
    stops.packIce.shadowMeshCount <= 6,
    `actual packIce.shadowMeshCount=${stops.packIce.shadowMeshCount}; expected <= 6`
  );
  rec.check(
    'shadow lazy allocation / idle disposal on alienEast (shadowMeshCount <= 6)',
    stops.alienEast.shadowMeshCount <= 6,
    `actual alienEast.shadowMeshCount=${stops.alienEast.shadowMeshCount}; expected <= 6`
  );

  rec.check(
    'instCapacityWastePct <= 45% on land',
    stops.land_start.instCapacityWastePct <= 45,
    `actual land_start.instCapacityWastePct=${stops.land_start.instCapacityWastePct}% (tileWaste=${stops.land_start.tileCapacityWastePct}%); expected <= 45%`
  );
  rec.check(
    'instCapacityWastePct <= 45% on forest',
    stops.forest.instCapacityWastePct <= 45,
    `actual forest.instCapacityWastePct=${stops.forest.instCapacityWastePct}% (tileWaste=${stops.forest.tileCapacityWastePct}%); expected <= 45%`
  );

  rec.check(
    'night (tod=0.05) zeroes shadow memory and shadowCapSlots',
    stops.land_night.sunLightFactor < 0.05 &&
      stops.land_night.instShadowMB === 0 &&
      stops.land_night.shadowCapSlots === 0,
    `actual sunLightFactor=${stops.land_night.sunLightFactor}, instShadowMB=${stops.land_night.instShadowMB}, shadowCapSlots=${stops.land_night.shadowCapSlots}; expected sunLightFactor < 0.05, instShadowMB=0, shadowCapSlots=0`
  );

  rec.check(
    'low preset (mid -> low) disables shadows and zeroes shadow memory',
    stops.preset_low.preset === 'low' &&
      stops.preset_low.segments === 20 &&
      stops.preset_low.dirLightCastShadow === false &&
      stops.preset_low.instShadowMB === 0 &&
      stops.preset_low.shadowCapSlots === 0,
    `actual preset=${stops.preset_low.preset}, seg=${stops.preset_low.segments}, castShadow=${stops.preset_low.dirLightCastShadow}, instShadowMB=${stops.preset_low.instShadowMB}, shadowCapSlots=${stops.preset_low.shadowCapSlots}`
  );
  rec.check(
    'low preset (mid -> low) disposes tallGrass mesh',
    stops.preset_low.grassMeshPresent === false,
    `actual grassMeshPresent=${stops.preset_low.grassMeshPresent}, grassVisible=${stops.preset_low.grassVisible}; expected false`
  );

  rec.check(
    'return to mid (low -> mid) restores shadows, grass, and bounds textures/geometries',
    stops.preset_mid_return.preset === 'mid' &&
      stops.preset_mid_return.segments === 30 &&
      stops.preset_mid_return.dirLightCastShadow === true &&
      stops.preset_mid_return.grassMeshPresent === true &&
      summary.presetReturnDelta.rendererTextures <= 10 &&
      summary.presetReturnDelta.geometries <= 10,
    `actual preset=${stops.preset_mid_return.preset}, castShadow=${stops.preset_mid_return.dirLightCastShadow}, grass=${stops.preset_mid_return.grassMeshPresent}, texDelta=${summary.presetReturnDelta.rendererTextures}, geoDelta=${summary.presetReturnDelta.geometries}`
  );

  rec.check(
    'near terrain PlaneGeometry strips unused uv and shares one index BufferAttribute',
    geoAudit.nearCount > 0 &&
      geoAudit.nearUvCount === 0 &&
      geoAudit.uniqueNearIndices === 1,
    `actual nearCount=${geoAudit.nearCount}, nearUvCount=${geoAudit.nearUvCount}, uniqueNearIndices=${geoAudit.uniqueNearIndices}; expected uv=0, uniqueIndices=1`
  );
  rec.check(
    'far terrain PlaneGeometry strips unused uv and shares one index BufferAttribute',
    geoAudit.farCount > 0 &&
      geoAudit.farUvCount === 0 &&
      geoAudit.uniqueFarIndices === 1,
    `actual farCount=${geoAudit.farCount}, farUvCount=${geoAudit.farUvCount}, uniqueFarIndices=${geoAudit.uniqueFarIndices}; expected uv=0, uniqueIndices=1`
  );

  rec.check(
    'terrain-geometry.js exports clearInstancedMeshPool and bounds pooledInstMB',
    poolExportAudit.hasClearInstancedMeshPool &&
      (stops.land_return.pooledInstMB === null ||
        stops.land_return.pooledInstMB <= 2.0),
    `actual hasClearInstancedMeshPool=${poolExportAudit.hasClearInstancedMeshPool}, pooledInstMB=${stops.land_return.pooledInstMB}; expected true and <= 2.0 MB`
  );

  rec.check(
    'measureRebuild reports positive instances, uploadMB, uploadColorMB, and rebuildMs',
    rebuild &&
      rebuild.instances > 0 &&
      rebuild.uploadMB > 0 &&
      rebuild.uploadColorMB > 0 &&
      rebuild.rebuildMs > 0,
    `actual ${JSON.stringify(rebuild)}`
  );

  rec.check(
    'GlobalInstanceManager shrink hysteresis VBO disposal, no ping-pong, windmillBladesDepthMat retention, and mixed null/tinted tile merge',
    Boolean(instancerAudit?.ok),
    `actual ${JSON.stringify(instancerAudit)}`
  );
  rec.check(
    'breakables.js null-color white-fill in uploadPools() and hooks.onChunkDispose immediate cleanup',
    Boolean(breakablesRuntimeAudit?.ok),
    `actual ${JSON.stringify(breakablesRuntimeAudit)}`
  );
  rec.check(
    'updateChunks() filters circular corners [0,4,4,12] for R=[4,5,6,8] and dispatches workers highest-priority-first from anchor',
    Boolean(updateChunksAudit?.ok),
    `actual ${JSON.stringify(updateChunksAudit)}`
  );

  return {
    ...rec.summary(),
    tourSummary: summary,
    geoAudit,
    rebuild,
    vboGrowthAudit,
    instancerAudit,
    breakablesRuntimeAudit,
    updateChunksAudit,
  };
}

// --- Main Entry ---
const {tier, json} = parseArgs(process.argv.slice(2));
const results = [];

if (tier === '1' || tier === 'all') results.push(await runTier1(json));
if (tier === '2' || tier === 'all') results.push(await runTier2(json));
if (tier === '3' || tier === 'all') results.push(await runTier3(json));
if (tier === '4' || tier === 'all') results.push(await runTier4(json));

const totalPassed = results.reduce((s, r) => s + r.passed, 0);
const totalFailed = results.reduce((s, r) => s + r.failed, 0);

if (json) {
  console.log(
    JSON.stringify(
      {
        seed: AUDIT_SEED,
        tier,
        passed: totalPassed,
        failed: totalFailed,
        tiers: results,
      },
      null,
      2
    )
  );
} else {
  console.log(`\nTotal: Passed: ${totalPassed}, Failed: ${totalFailed}`);
}

if (totalFailed > 0) {
  process.exit(1);
}
