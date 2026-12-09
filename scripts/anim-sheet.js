#!/usr/bin/env node
/**
 * scripts/anim-sheet.js
 *
 * Deterministic visual tracking contact-sheet generator for Chill Flight
 * animations (all 10 bird species, ocean wildlife, and animated world props).
 *
 * Drives the Animation Lab (debug/debug-animations.html) or the live game
 * world in a single headless Chrome tab (scripts/dev-browser.js) and
 * composites labeled multi-frame tracking tiles with live kinematic telemetry
 * badges onto a lightweight .jpg contact sheet (zero ffmpeg dependency).
 *
 * Usage:
 *   npm run anim:sheet -- out.jpg species
 *   npm run anim:sheet -- out.jpg cliff
 *   npm run anim:sheet -- out.jpg transitions
 *   npm run anim:sheet -- out.jpg wildlife
 *   npm run anim:sheet -- out.jpg props
 *   npm run anim:sheet -- out.jpg strip --species=swallow --scenario=cliff_wall --camera=side --frames=8 --step-ms=167 [--start-s=0 | --seek=anomaly]
 *   npm run anim:sheet -- out.jpg world [--spot=falls|canyon|coast|swamp] [--frames=6] [--step-ms=167]
 *
 * Env options:
 *   TILE=480x270   Per-tile CSS viewport (default 480x270)
 *   SCALE=1        Device pixel ratio (default 1)
 *   COLS=4         Override grid column count
 */

import fs from 'fs';
import path from 'path';
import {BASE, launch, openGame} from './dev-browser.js';
import {AUDIT_SEED} from './views.js';
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {BIRD_CATALOG, PROP_CATALOG} from '../src/anim-audit-core.js';

function parseArgs(argv) {
  const positional = [];
  const flags = {
    species: 'swallow',
    scenario: 'cliff_wall',
    terrain: '',
    camera: 'chase',
    frames: 6,
    stepMs: 167,
    startSec: 0,
    seek: '',
    overlays: true,
    cols: process.env.COLS ? Number(process.env.COLS) : 0,
    spot: 'falls',
    seed: AUDIT_SEED,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--species=')) flags.species = a.slice(10);
    else if (a.startsWith('--scenario=')) flags.scenario = a.slice(11);
    else if (a.startsWith('--terrain=')) flags.terrain = a.slice(10);
    else if (a.startsWith('--camera=')) flags.camera = a.slice(9);
    else if (a.startsWith('--frames='))
      flags.frames = Math.max(2, Number(a.slice(9)) || 6);
    else if (a.startsWith('--step-ms='))
      flags.stepMs = Math.max(16, Number(a.slice(10)) || 167);
    else if (a.startsWith('--start-s='))
      flags.startSec = Math.max(0, Number(a.slice(10)) || 0);
    else if (a.startsWith('--seek=')) flags.seek = a.slice(7);
    else if (a === '--no-overlays') flags.overlays = false;
    else if (a.startsWith('--cols=')) flags.cols = Number(a.slice(7)) || 0;
    else if (a.startsWith('--spot=')) flags.spot = a.slice(7);
    else if (a.startsWith('--seed='))
      flags.seed = Number(a.slice(7)) || AUDIT_SEED;
    else positional.push(a);
  }
  return {positional, flags};
}

const {positional, flags} = parseArgs(process.argv.slice(2));
const [outFile, mode = 'species'] = positional;
if (!outFile) {
  console.error(
    'Usage:\n' +
      '  npm run anim:sheet -- out.jpg species\n' +
      '  npm run anim:sheet -- out.jpg cliff\n' +
      '  npm run anim:sheet -- out.jpg transitions\n' +
      '  npm run anim:sheet -- out.jpg wildlife\n' +
      '  npm run anim:sheet -- out.jpg props\n' +
      '  npm run anim:sheet -- out.jpg strip --species=swallow --scenario=cliff_wall --camera=side --frames=8 --step-ms=167\n' +
      '  npm run anim:sheet -- out.jpg world --spot=falls --frames=6 --step-ms=167'
  );
  process.exit(1);
}

const [tileW, tileH] = (process.env.TILE || '480x270').split('x').map(Number);
const scale = Number(process.env.SCALE || 1);

function formatBadge(tel, category = 'birds') {
  if (!tel) return {text: 'no telemetry', tone: 'neutral'};
  if (category === 'wildlife') {
    const tone = tel.pitchSlipDeg > 55 ? 'warn' : 'ok';
    const text =
      `${tel.state} | v=${tel.spd.toFixed(1)} vy=${tel.vy >= 0 ? '+' : ''}${tel.vy.toFixed(1)} | ` +
      `pitch=${tel.pitchDeg.toFixed(0)}d | y=${tel.agl >= 0 ? '+' : ''}${tel.agl.toFixed(1)}u` +
      (tel.extra ? ` | ${tel.extra}` : '');
    return {text, tone};
  }
  if (category === 'props') {
    const parts = [tel.state || 'active'];
    if (tel.metricA) parts.push(tel.metricA);
    if (tel.metricB) parts.push(tel.metricB);
    return {text: parts.join(' | '), tone: 'ok'};
  }
  const flags = tel.flags || [];
  const hasErr =
    flags.includes('GROUND_CLIP') ||
    flags.includes('CLIFF_WINGTIP_CLIP') ||
    flags.includes('VERTICAL_SPIKE') ||
    flags.includes('UPSIDE_DOWN');
  const hasWarn =
    flags.includes('PITCH_MISMATCH') ||
    flags.includes('YAW_CRABBING') ||
    flags.includes('ATTITUDE_SNAP') ||
    flags.includes('AIRSPEED_STALL');
  const tone = hasErr ? 'err' : hasWarn ? 'warn' : 'ok';
  const text =
    `${tel.state} | v=${tel.spd.toFixed(0)} vy=${tel.vy >= 0 ? '+' : ''}${tel.vy.toFixed(0)} | ` +
    `pSlip=${tel.pitchSlipDeg.toFixed(0)}d ySlip=${tel.yawSlipDeg.toFixed(0)}d | ` +
    `AGL=${tel.agl.toFixed(1)} tip=${tel.minWingtipClear.toFixed(1)}` +
    (flags.length ? ` | ${flags.slice(0, 2).join(',')}` : '');
  return {text, tone};
}

async function openLabPage(browser) {
  const page = await browser.newPage();
  await page.setViewport({
    width: tileW,
    height: tileH,
    deviceScaleFactor: scale,
  });
  const url = new URL('debug/debug-animations.html?hud=0&paused=1', BASE).href;
  await page.goto(url, {waitUntil: 'load', timeout: 120000});
  await page.waitForFunction(() => window.__ANIM_LAB__?.ready === true, {
    timeout: 30000,
  });
  return page;
}

// Finds the worst anomaly timestamp in a scenario (within maxSec) so a strip
// can automatically center around the exact bug moment.
async function findWorstAnomalyFrame(page, scenarioCfg, maxSec = 16) {
  return await page.evaluate(
    ({cfg, totalFrames}) => {
      const lab = window.__ANIM_LAB__;
      lab.setScenario({...cfg, hud: false, paused: true});
      let bestFrame = Math.round(totalFrames * 0.25);
      let bestScore = -1;
      for (let f = 0; f < totalFrames; f++) {
        const res = lab.stepFrames(1);
        const t = res.telemetry;
        if (!t) continue;
        let score = 0;
        if (t.minWingtipClear < 0) score += 80 - t.minWingtipClear * 3;
        if (t.agl < 0) score += 120 - t.agl * 5;
        if (t.pitchSlipDeg > 25) score += t.pitchSlipDeg * 1.4;
        if (t.yawSlipDeg > 28) score += t.yawSlipDeg * 1.1;
        if (Math.abs(t.vy) > 60) score += Math.min(200, Math.abs(t.vy) * 0.5);
        if (f > 18 && score > bestScore) {
          bestScore = score;
          bestFrame = f;
        }
      }
      return {bestFrame, bestScore};
    },
    {cfg: scenarioCfg, totalFrames: Math.round(maxSec * 60)}
  );
}

async function captureLabStrip(
  page,
  scenarioCfg,
  {framesCount, stepMs, startSec = 0, seek = '', rowLabel = ''}
) {
  const stepFrames = Math.max(1, Math.round((stepMs / 1000) * 60));
  let startFrame = Math.round(startSec * 60);

  if (seek === 'anomaly') {
    const {bestFrame} = await findWorstAnomalyFrame(page, scenarioCfg, 16);
    const leadFrames = Math.floor(framesCount * 0.4) * stepFrames;
    startFrame = Math.max(6, bestFrame - leadFrames);
  }

  await page.evaluate(
    ({cfg, initFrames}) => {
      const lab = window.__ANIM_LAB__;
      lab.setScenario({...cfg, hud: false, paused: true});
      if (initFrames > 0) lab.stepFrames(initFrames);
    },
    {cfg: scenarioCfg, initFrames: startFrame}
  );

  const tiles = [];
  for (let i = 0; i < framesCount; i++) {
    const res = await page.evaluate(
      (n) => {
        const lab = window.__ANIM_LAB__;
        return n > 0 ? lab.stepFrames(n) : lab.getTelemetry();
      },
      i === 0 ? 0 : stepFrames
    );
    const pngBuf = await page.screenshot({type: 'png'});
    const badge = formatBadge(
      res.telemetry,
      res.category || scenarioCfg.category
    );
    tiles.push({
      label: `${rowLabel ? `${rowLabel} · ` : ''}#${i + 1} t=${res.elapsed.toFixed(2)}s`,
      sublabel: badge.text,
      tone: badge.tone,
      base64: Buffer.from(pngBuf).toString('base64'),
    });
  }
  return tiles;
}

const canyonMid = ChillFlightLogic.CANYON_PATH[2];
const WORLD_SPOTS = {
  falls: `x=${Math.round(ChillFlightLogic.FALLS_X)}&y=230&z=${Math.round(ChillFlightLogic.FALLS_Z + 380)}&heading=0&pitch=-8&tod=0.35&clouds=0.25`,
  canyon: `x=${Math.round(canyonMid[0] * 5000)}&y=240&z=${Math.round(-canyonMid[1] * 5000)}&heading=180&pitch=-10&tod=0.36&clouds=0.2`,
  coast: 'x=7500&y=180&z=3000&heading=45&pitch=-8&tod=0.45&clouds=0.25',
  swamp: 'x=-9000&y=110&z=8000&heading=30&pitch=-6&tod=0.42&clouds=0.2',
};

async function captureWorldBirdStrip(browser) {
  const spotQuery = WORLD_SPOTS[flags.spot] || WORLD_SPOTS.falls;
  const fullQuery =
    `freecam=true&seed=${flags.seed}&timeSpeed=0&weather=none&traffic=1&adaptive=0` +
    `&preset=${process.env.PRESET || 'low'}&xmas=off&${spotQuery}`;
  const page = await openGame(browser, fullQuery, {
    width: tileW,
    height: tileH,
    scale,
    settleMs: 300,
  });

  const tiles = [];
  const stepSubframes = Math.max(1, Math.round(flags.stepMs / (1000 / 60)));
  try {
    // Pause main loop, step birds a few frames to initialize, then lock onto nearest bird
    const picked = await page.evaluate(
      async (wantSpecies) => {
        const {state} = await window.gameModule('state.js');
        const {birdChunks, getElevation} = await window.gameModule(
          'terrain-geometry.js'
        );
        const {updateBirds} = await window.gameModule('birds.js');
        const {camera} = await window.gameModule('sky.js');
        state.isPaused = true;

        let simTime = 1.0;
        for (let i = 0; i < 12; i++) {
          simTime += 1 / 60;
          updateBirds(1 / 60, simTime, camera.position);
        }

        let best = null;
        let bestDistSq = Infinity;
        for (const ch of birdChunks) {
          const list = ch.userData.birds;
          if (!list) continue;
          for (let i = 0; i < list.length; i++) {
            const b = list[i];
            if (!b.visible) continue;
            if (wantSpecies && b.type !== wantSpecies) continue;
            const dx = b.x - camera.position.x;
            const dy = b.y - camera.position.y;
            const dz = b.z - camera.position.z;
            const dSq = dx * dx + dy * dy + dz * dz;
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              best = b;
            }
          }
        }
        if (!best) return null;
        window.__TRACKED_BIRD__ = best;
        window.__TRACKED_SIM_T__ = simTime;
        const elev = getElevation(best.x, best.z);
        return {
          type: best.type,
          state: best.state,
          x: best.x,
          y: best.y,
          z: best.z,
          agl: best.y - Math.max(40, elev),
        };
      },
      process.argv.some((a) => a.startsWith('--species=')) ? flags.species : ''
    );

    if (!picked) {
      throw new Error(`No visible bird found near world spot "${flags.spot}"`);
    }

    for (let f = 0; f < flags.frames; f++) {
      const info = await page.evaluate(
        async (substeps) => {
          const b = window.__TRACKED_BIRD__;
          const {updateBirds} = await window.gameModule('birds.js');
          const {camera, renderer} = await window.gameModule('sky.js');
          const {getElevation} = await window.gameModule('terrain-geometry.js');
          const {scene} = await window.gameModule('scene.js');
          if (!b) return null;

          let t = window.__TRACKED_SIM_T__ || 1.0;
          for (let s = 0; s < substeps; s++) {
            t += 1 / 60;
            updateBirds(1 / 60, t, camera.position);
          }
          window.__TRACKED_SIM_T__ = t;

          const yaw = b.yaw || 0;
          const dist = Math.max(24, (b.scale || 3) * 14);
          const fx = -Math.sin(yaw);
          const fz = -Math.cos(yaw);
          const rx = Math.cos(yaw);
          const rz = -Math.sin(yaw);
          camera.position.set(
            b.x - fx * dist * 0.75 + rx * dist * 0.55,
            b.y + dist * 0.28,
            b.z - fz * dist * 0.75 + rz * dist * 0.55
          );
          camera.lookAt(b.x, b.y, b.z);
          // Refresh instanced matrices once with updated camera frustum
          updateBirds(0.0001, t, camera.position);
          renderer.render(scene, camera);

          const elev = getElevation(b.x, b.z);
          return {
            type: b.type,
            state: b.state || 'air',
            x: b.x,
            y: b.y,
            z: b.z,
            pitchDeg: ((b.pitch || 0) * 180) / Math.PI,
            bankDeg: ((b.bank || 0) * 180) / Math.PI,
            agl: b.y - Math.max(40, elev),
          };
        },
        f === 0 ? 0 : stepSubframes
      );

      const pngBuf = await page.screenshot({type: 'png'});
      const tSec = ((f * stepSubframes) / 60).toFixed(2);
      tiles.push({
        label: `${info.type} (${info.state}) · #${f + 1} t=+${tSec}s`,
        sublabel: `pitch=${info.pitchDeg.toFixed(0)}d bank=${info.bankDeg.toFixed(0)}d | AGL=${info.agl.toFixed(1)}u | X=${Math.round(info.x)} Z=${Math.round(info.z)}`,
        tone: info.agl < 2 ? 'err' : 'ok',
        base64: Buffer.from(pngBuf).toString('base64'),
      });
    }
  } finally {
    await page.close().catch(() => {});
  }
  return {
    title: `Chill Flight World Bird Tracking · spot=${flags.spot} seed=${flags.seed}`,
    tiles,
    defaultCols: Math.min(3, flags.frames),
  };
}

async function composeSheet(browser, {title, tiles, cols}) {
  const composePage = await browser.newPage();
  const isPng = outFile.toLowerCase().endsWith('.png');
  try {
    const base64Out = await composePage.evaluate(
      async ({items, gridCols, pw, ph, dpr, heading, wantPng}) => {
        const barH = Math.round(38 * dpr);
        const headerH = Math.round(34 * dpr);
        const pad = Math.round(8 * dpr);
        const rows = Math.ceil(items.length / gridCols);
        const totalW = pad + gridCols * (pw + pad);
        const totalH = headerH + rows * (ph + barH + pad) + pad;

        const canvas = document.createElement('canvas');
        canvas.width = totalW;
        canvas.height = totalH;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#0d1117';
        ctx.fillRect(0, 0, totalW, totalH);

        ctx.fillStyle = '#e6edf3';
        ctx.font = `600 ${Math.round(14 * dpr)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.fillText(heading, pad + Math.round(4 * dpr), headerH * 0.52);

        const toneColor = {
          ok: '#34d399',
          warn: '#fbbf24',
          err: '#f87171',
          neutral: '#94a3b8',
        };

        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          const col = i % gridCols;
          const row = Math.floor(i / gridCols);
          const x = pad + col * (pw + pad);
          const y = headerH + row * (ph + barH + pad);

          const img = new Image();
          await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = reject;
            img.src = `data:image/png;base64,${item.base64}`;
          });
          ctx.drawImage(img, x, y, pw, ph);

          ctx.fillStyle = '#161b22';
          ctx.fillRect(x, y + ph, pw, barH);

          // Colored left status strip
          ctx.fillStyle = toneColor[item.tone] || toneColor.neutral;
          ctx.fillRect(x, y + ph, Math.round(4 * dpr), barH);

          ctx.fillStyle = '#f1f5f9';
          ctx.font = `600 ${Math.round(11 * dpr)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
          ctx.fillText(
            item.label,
            x + Math.round(10 * dpr),
            y + ph + Math.round(12 * dpr)
          );

          ctx.fillStyle = toneColor[item.tone] || '#cbd5e1';
          ctx.font = `500 ${Math.round(10 * dpr)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
          ctx.fillText(
            item.sublabel || '',
            x + Math.round(10 * dpr),
            y + ph + Math.round(27 * dpr),
            pw - Math.round(16 * dpr)
          );
        }

        const mime = wantPng ? 'image/png' : 'image/jpeg';
        const dataUrl = wantPng
          ? canvas.toDataURL(mime)
          : canvas.toDataURL(mime, 0.88);
        return dataUrl.split(',')[1];
      },
      {
        items: tiles,
        gridCols: cols,
        pw: Math.round(tileW * scale),
        ph: Math.round(tileH * scale),
        dpr: scale,
        heading: title,
        wantPng: isPng,
      }
    );

    fs.mkdirSync(path.dirname(path.resolve(outFile)), {recursive: true});
    fs.writeFileSync(outFile, Buffer.from(base64Out, 'base64'));
  } finally {
    await composePage.close().catch(() => {});
  }
}

const browser = await launch();
try {
  let result;
  if (mode === 'world') {
    result = await captureWorldBirdStrip(browser);
  } else {
    const page = await openLabPage(browser);
    try {
      const ov = {
        vel: flags.overlays,
        axes: flags.overlays,
        wings: flags.overlays,
        trail: flags.overlays,
        terrain: true,
      };
      if (mode === 'species') {
        const tiles = [];
        for (const entry of BIRD_CATALOG) {
          const res = await page.evaluate(
            ({key, overlays}) => {
              const lab = window.__ANIM_LAB__;
              lab.setScenario({
                species: key,
                scenario: 'natural',
                camera: 'chase',
                overlays,
                paused: true,
                hud: false,
              });
              return lab.stepFrames(45);
            },
            {key: entry.key, overlays: ov}
          );
          const pngBuf = await page.screenshot({type: 'png'});
          const badge = formatBadge(res.telemetry);
          tiles.push({
            label: `${entry.label} (${entry.key})`,
            sublabel: badge.text,
            tone: badge.tone,
            base64: Buffer.from(pngBuf).toString('base64'),
          });
        }
        result = {
          title:
            'Chill Flight Bird Roster · 3/4 chase tracking + diagnostic vectors',
          tiles,
          defaultCols: 4,
        };
      } else if (mode === 'cliff') {
        const rows = [
          {
            label: 'Swallow cliff',
            cfg: {
              species: 'swallow',
              scenario: 'cliff_wall',
              camera: 'side',
              overlays: ov,
            },
          },
          {
            label: 'Raven cliff',
            cfg: {
              species: 'raven',
              scenario: 'cliff_wall',
              camera: 'side',
              overlays: ov,
            },
          },
          {
            label: 'Seagull cliff',
            cfg: {
              species: 'seagull',
              scenario: 'cliff_wall',
              camera: 'side',
              overlays: ov,
            },
          },
        ];
        const perRow = 4;
        const tiles = [];
        for (const r of rows) {
          const rowTiles = await captureLabStrip(page, r.cfg, {
            framesCount: perRow,
            stepMs: 167,
            seek: 'anomaly',
            rowLabel: r.label,
          });
          tiles.push(...rowTiles);
        }
        result = {
          title:
            'Chill Flight Cliff Wall Audit · auto-sought worst cliff frames (green=vel, cyan=nose, red=wingtip clip)',
          tiles,
          defaultCols: perRow,
        };
      } else if (mode === 'transitions') {
        const rows = [
          {
            label: 'Gull kite->dive',
            cfg: {
              species: 'seagull',
              scenario: 'kite_dive',
              camera: 'side',
              overlays: ov,
            },
            startSec: 1.4,
            stepMs: 300,
          },
          {
            label: 'Raven 360 roll',
            cfg: {
              species: 'raven',
              scenario: 'barrel_roll',
              camera: 'chase',
              overlays: ov,
            },
            startSec: 0.9,
            stepMs: 220,
          },
          {
            label: 'Duck roost->flush',
            cfg: {
              species: 'duck',
              scenario: 'roost_flush',
              camera: 'chase',
              overlays: ov,
            },
            startSec: 2.8,
            stepMs: 420,
          },
          {
            label: 'Hawk glide->therm',
            cfg: {
              species: 'hawk',
              scenario: 'natural',
              camera: 'top',
              overlays: ov,
            },
            seek: 'anomaly',
            stepMs: 250,
          },
        ];
        const perRow = 4;
        const tiles = [];
        for (const r of rows) {
          const rowTiles = await captureLabStrip(page, r.cfg, {
            framesCount: perRow,
            stepMs: r.stepMs,
            startSec: r.startSec || 0,
            seek: r.seek || '',
            rowLabel: r.label,
          });
          tiles.push(...rowTiles);
        }
        result = {
          title:
            'Chill Flight Bird State Transitions · slow-motion tracking strips',
          tiles,
          defaultCols: perRow,
        };
      } else if (mode === 'wildlife') {
        const rows = [
          {
            label: 'Humpback whale',
            cfg: {
              category: 'wildlife',
              wildlife: 'whale',
              camera: 'side',
              overlays: ov,
            },
            startSec: 1.4,
            stepMs: 2300,
          },
          {
            label: 'Dolphin pod',
            cfg: {
              category: 'wildlife',
              wildlife: 'dolphin_pod',
              camera: 'side',
              overlays: ov,
            },
            startSec: 1.55,
            stepMs: 320,
          },
        ];
        const perRow = 4;
        const tiles = [];
        for (const r of rows) {
          const rowTiles = await captureLabStrip(page, r.cfg, {
            framesCount: perRow,
            stepMs: r.stepMs,
            startSec: r.startSec,
            rowLabel: r.label,
          });
          tiles.push(...rowTiles);
        }
        result = {
          title:
            'Chill Flight Ocean Wildlife · whale surfacing/fluke dive & dolphin pod leaps',
          tiles,
          defaultCols: perRow,
        };
      } else if (mode === 'props') {
        const propOv = {
          vel: false,
          axes: false,
          wings: false,
          trail: false,
          terrain: true,
        };
        const tiles = [];
        for (const entry of PROP_CATALOG) {
          const res = await page.evaluate(
            ({key, overlays}) => {
              const lab = window.__ANIM_LAB__;
              lab.setScenario({
                category: 'props',
                prop: key,
                camera: 'chase',
                wind: 1.2,
                overlays,
                paused: true,
                hud: false,
              });
              return lab.stepFrames(90);
            },
            {key: entry.key, overlays: propOv}
          );
          const pngBuf = await page.screenshot({type: 'png'});
          const badge = formatBadge(res.telemetry, 'props');
          tiles.push({
            label: `${entry.label} (${entry.key})`,
            sublabel: badge.text,
            tone: badge.tone,
            base64: Buffer.from(pngBuf).toString('base64'),
          });
        }
        result = {
          title:
            'Chill Flight Animated World Props · windsock, Ferris wheel, town plazas & windmill',
          tiles,
          defaultCols: 4,
        };
      } else {
        // Custom 'strip' mode
        const cfg = {
          species: flags.species,
          scenario: flags.scenario,
          terrain: flags.terrain || undefined,
          camera: flags.camera,
          overlays: ov,
        };
        const tiles = await captureLabStrip(page, cfg, {
          framesCount: flags.frames,
          stepMs: flags.stepMs,
          startSec: flags.startSec,
          seek: flags.seek,
          rowLabel: `${flags.species}/${flags.scenario}`,
        });
        result = {
          title: `Chill Flight Animation Strip · ${flags.species} / ${flags.scenario} (${flags.camera}, step=${flags.stepMs}ms)`,
          tiles,
          defaultCols: Math.min(4, flags.frames),
        };
      }
    } finally {
      await page.close().catch(() => {});
    }
  }

  const cols = flags.cols > 0 ? flags.cols : result.defaultCols;
  await composeSheet(browser, {
    title: result.title,
    tiles: result.tiles,
    cols,
  });
  console.log(
    `Saved animation contact sheet (${result.tiles.length} tiles, ${cols} cols) -> ${outFile}`
  );
} finally {
  await browser.close();
}
