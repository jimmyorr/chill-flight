#!/usr/bin/env node
// Renders a single-image contact sheet of Chill Flight skies, clouds, and
// sunrise/sunset transitions by warping one headless Chrome tab in place
// (scripts/dev-browser.js) and compositing labeled tiles onto a 2D <canvas>
// (no ffmpeg or native image libraries required).
//
// Usage:
//   node scripts/sky-sheet.js out.jpg [arc|moods|palettes|styles|climb|all] [--stats] [--refs=dir] [--query="..."]
//   node scripts/sky-sheet.js out.jpg "Label 1|tod=0.74&clouds=0.3" "Label 2|..." [--stats] [--refs=dir]
//
// Options (CLI flags or env):
//   --stats / STATS=1        Print & badge sky highlight clipping, saturation, and muddiness
//   --refs=DIR / REFS=DIR    Append a Reference strip below the tiles (from DIR/<preset>/ or DIR/)
//   --query="..." / QUERY=   Extra URL parameters merged onto every tile (e.g. style=anime)
//   --cols=N / COLS=N        Override grid column count
//   TILE=640x360             Per-tile CSS viewport size (default 640x360)
//   SCALE=1                  Device pixel ratio (default 1)
//   SETTLE_MS=120            Extra settle wait after world chunks/shaders ready
import fs from 'fs';
import path from 'path';
import {canReuseTab, launch, openGame, warpGame} from './dev-browser.js';
import {AUDIT_SEED} from './views.js';

const DECLINATION = 0.409; // Matches flight-camera.js summer solar tilt
const BASE_X = 11000; // 2.2 East, 0.4 South: open sea + distant island silhouettes
const BASE_Y = 320;
const BASE_Z = 2000;

const DEFAULT_PRESET = process.env.PRESET || 'mid';
const COMMON_DEFAULTS =
  `freecam=true&seed=${AUDIT_SEED}&clock=1790000000000&cloudTime=420` +
  `&timeSpeed=0&weather=none&traffic=0&adaptive=0&preset=${DEFAULT_PRESET}&xmas=off` +
  `&x=${BASE_X}&y=${BASE_Y}&z=${BASE_Z}&pitch=8`;

// Exact solar vector and compass heading matching flight-camera.js
function sunAt(tod, z = BASE_Z) {
  const latRad = ((-z / 5000) * Math.PI) / 180;
  const hourAngle = tod * Math.PI * 2 + Math.PI;
  const sunY =
    Math.sin(latRad) * Math.sin(DECLINATION) +
    Math.cos(latRad) * Math.cos(DECLINATION) * Math.cos(hourAngle);
  const sunX = -Math.cos(DECLINATION) * Math.sin(hourAngle);
  const sunZ =
    Math.cos(latRad) * Math.sin(DECLINATION) -
    Math.sin(latRad) * Math.cos(DECLINATION) * Math.cos(hourAngle);
  // Camera forward at rotation.y = theta is (-sin(theta), 0, -cos(theta))
  const headingDeg = (Math.atan2(-sunX, -sunZ) * 180) / Math.PI;
  const elevDeg = (Math.asin(Math.max(-1, Math.min(1, sunY))) * 180) / Math.PI;
  return {sunX, sunY, sunZ, headingDeg, elevDeg};
}

// Solves evening tod in [0.5, 1.0] for a desired solar elevation sin (sunY)
function eveningTodForSunY(targetSunY, z = BASE_Z) {
  const latRad = ((-z / 5000) * Math.PI) / 180;
  const sinTerm = Math.sin(latRad) * Math.sin(DECLINATION);
  const cosTerm = Math.cos(latRad) * Math.cos(DECLINATION);
  const cosH = Math.max(-1, Math.min(1, (targetSunY - sinTerm) / cosTerm));
  return 0.5 + Math.acos(cosH) / (Math.PI * 2);
}

// Solves morning tod in [0.0, 0.5] for a desired solar elevation sin (sunY)
function morningTodForSunY(targetSunY, z = BASE_Z) {
  return 1 - eveningTodForSunY(targetSunY, z);
}

function wrapDeg(deg) {
  let d = ((((deg + 180) % 360) + 360) % 360) - 180;
  if (Object.is(d, -0)) d = 0;
  return Math.round(d * 10) / 10;
}

function buildPresets() {
  // 1. arc: 6 solar elevations x 3 compass bearings (toward, 90 deg across, 180 deg away)
  const arcStages = [
    ['Golden hour', 0.24],
    ['Low sun', 0.09],
    ['Horizon peak', 0.018],
    ['Belt of Venus', -0.044],
    ['Ember afterglow', -0.105],
    ['Moonlit night', -0.26],
  ];
  const arcBearings = [
    ['Toward sun', 0],
    ['Across 90 deg', -90],
    ['Opposite 180 deg', 180],
  ];
  const arcTiles = [];
  for (const [stageName, targetSunY] of arcStages) {
    const tod = eveningTodForSunY(targetSunY);
    const {headingDeg, elevDeg} = sunAt(tod);
    const sign = elevDeg >= 0 ? '+' : '';
    for (const [bearingName, offset] of arcBearings) {
      const hdg = wrapDeg(headingDeg + offset);
      arcTiles.push({
        label: `${stageName} (${sign}${elevDeg.toFixed(1)}°) · ${bearingName}`,
        query: `tod=${tod.toFixed(4)}&heading=${hdg}&cloudMood=busy&clouds=0.35`,
      });
    }
  }

  // 2. moods: all 5 cloud moods + storm overcast + under-base + above-deck 3D domes
  const sunsetTod = eveningTodForSunY(0.03);
  const sunsetHdg = wrapDeg(sunAt(sunsetTod).headingDeg - 22);
  const moodsTiles = [
    {
      label: 'Fair · scattered cumulus',
      query: `tod=${sunsetTod.toFixed(4)}&heading=${sunsetHdg}&cloudMood=fair&clouds=0.28`,
    },
    {
      label: 'Mixed · cumulus + cirrus',
      query: `tod=${sunsetTod.toFixed(4)}&heading=${sunsetHdg}&cloudMood=mixed&clouds=0.32`,
    },
    {
      label: 'Mackerel · rippled rows',
      query: `tod=${sunsetTod.toFixed(4)}&heading=${sunsetHdg}&cloudMood=mackerel&clouds=0.30&pitch=14`,
    },
    {
      label: 'High · wispy cirrus',
      query: `tod=${sunsetTod.toFixed(4)}&heading=${sunsetHdg}&cloudMood=high&clouds=0.22&pitch=12`,
    },
    {
      label: 'Busy · all 3 cloud layers',
      query: `tod=${sunsetTod.toFixed(4)}&heading=${sunsetHdg}&cloudMood=busy&clouds=0.38`,
    },
    {
      label: 'Overcast · storm rain deck',
      query: `tod=${sunsetTod.toFixed(4)}&heading=${sunsetHdg}&cloudMood=busy&clouds=0.88`,
    },
    {
      label: 'Under cloud base (Y = 2820)',
      query: `tod=${sunsetTod.toFixed(4)}&heading=${sunsetHdg}&cloudMood=busy&clouds=0.45&y=2820&pitch=4`,
    },
    {
      label: 'Above cloud deck · 3D domes (Y = 3480)',
      query: `tod=${sunsetTod.toFixed(4)}&heading=${sunsetHdg}&cloudMood=fair&clouds=0.52&y=3480&pitch=-12`,
    },
  ];

  // 3. palettes: deterministic seeds covering all 8 curated horizons in sky.js
  const paletteTod = eveningTodForSunY(0.025);
  const paletteHdg = wrapDeg(sunAt(paletteTod).headingDeg - 20);
  const paletteSeeds = [
    [23, 'Cyan · Slate Coral (#ff7e67)'],
    [15, 'Cyan · Stormy Peach (#ffb08a)'],
    [7, 'Cyan · Stormy Rose (#ffa3af)'],
    [6, 'Blue · Abyss Sunset (#ff8260)'],
    [5, 'Blue · Abyssal Mango (#ffb347)'],
    [1, 'Blue · Deep Cowneck (#ff9542)'],
    [3, 'Purple · Twilight Tropical (#e27a5e)'],
    [2, 'Purple · Cosmic Lavender (#e2b6cf)'],
  ];
  const palettesTiles = paletteSeeds.map(([pSeed, name]) => ({
    label: `${name} [palette=${pSeed}]`,
    query: `tod=${paletteTod.toFixed(4)}&heading=${paletteHdg}&cloudMood=mixed&clouds=0.32&palette=${pSeed}`,
  }));

  // 4. styles: low-poly vs anime side by side across 4 key sky lighting moments
  const goldenTod = eveningTodForSunY(0.2);
  const beltTod = eveningTodForSunY(-0.044);
  const emberTod = eveningTodForSunY(-0.1);
  const styleMoments = [
    [
      'Golden hour cumulus',
      `tod=${goldenTod.toFixed(4)}&heading=${wrapDeg(sunAt(goldenTod).headingDeg - 20)}&cloudMood=fair&clouds=0.32`,
    ],
    [
      'Horizon sunset + towers',
      `tod=${sunsetTod.toFixed(4)}&heading=${sunsetHdg}&cloudMood=busy&clouds=0.35`,
    ],
    [
      'Belt of Venus (180 deg)',
      `tod=${beltTod.toFixed(4)}&heading=${wrapDeg(sunAt(beltTod).headingDeg + 180)}&cloudMood=mixed&clouds=0.30`,
    ],
    [
      'Ember afterglow cirrus',
      `tod=${emberTod.toFixed(4)}&heading=${wrapDeg(sunAt(emberTod).headingDeg)}&cloudMood=high&clouds=0.25`,
    ],
  ];
  const stylesTiles = [];
  for (const [styleParam, styleTitle] of [
    ['lowpoly', 'Low poly'],
    ['anime', 'Anime'],
  ]) {
    for (const [momentLabel, momentQuery] of styleMoments) {
      stylesTiles.push({
        label: `${styleTitle} · ${momentLabel}`,
        query: `${momentQuery}&style=${styleParam}`,
      });
    }
  }

  // 5. climb: sunrise mist, water cloud reflections, snow-storm dusk, in-cloud
  // whiteout veil, wing-level 3D dome skimming, and anime dome haze
  const sunriseTod = morningTodForSunY(0.055, 1200);
  const sunriseHdg = wrapDeg(sunAt(sunriseTod, 1200).headingDeg + 12);
  const snowTod = eveningTodForSunY(0.03, -17000);
  const snowHdg = wrapDeg(sunAt(snowTod, -17000).headingDeg - 18);
  const nightTod = eveningTodForSunY(-0.26);
  const nightHdg = wrapDeg(sunAt(nightTod).headingDeg);
  const climbTiles = [
    {
      label: 'Sunrise + valley mist (0.3W, 0.24S)',
      query: `clock=1790000640000&tod=${sunriseTod.toFixed(4)}&x=-1500&y=240&z=1200&heading=${sunriseHdg}&pitch=4&cloudMood=mixed&clouds=0.30`,
    },
    {
      label: 'Water cloud reflection (low poly)',
      query: `tod=${sunsetTod.toFixed(4)}&y=48&heading=${sunsetHdg}&pitch=-5&cloudMood=busy&clouds=0.38`,
    },
    {
      label: 'Snow-storm dusk (0.8W, 3.4N)',
      query: `tod=${snowTod.toFixed(4)}&x=-4000&y=380&z=-17000&heading=${snowHdg}&pitch=8&cloudMood=busy&clouds=0.85`,
    },
    {
      label: 'In-cloud sunset veil (Y = 2950)',
      query: `tod=${sunsetTod.toFixed(4)}&heading=${sunsetHdg}&cloudMood=fair&clouds=0.55&y=2950&pitch=4`,
    },
    {
      label: 'Skimming 3D domes (Y = 3180 · low poly)',
      query: `tod=${sunsetTod.toFixed(4)}&heading=${sunsetHdg}&cloudMood=fair&clouds=0.55&y=3180&pitch=-6`,
    },
    {
      label: 'Moonlit 3D domes (Y = 3480)',
      query: `tod=${nightTod.toFixed(4)}&heading=${nightHdg}&cloudMood=fair&clouds=0.52&y=3480&pitch=-12`,
    },
    {
      label: 'Water cloud reflection (anime)',
      query: `tod=${sunsetTod.toFixed(4)}&y=48&heading=${sunsetHdg}&pitch=-5&cloudMood=busy&clouds=0.38&style=anime`,
    },
    {
      label: '3D dome wisps & haze (Y = 3480 · anime)',
      query: `tod=${sunsetTod.toFixed(4)}&heading=${sunsetHdg}&cloudMood=fair&clouds=0.58&y=3480&pitch=-12&style=anime`,
    },
  ];

  return {
    arc: {cols: 3, title: 'Sunset arc x compass bearing', tiles: arcTiles},
    moods: {cols: 4, title: 'Cloud moods & deck altitudes', tiles: moodsTiles},
    palettes: {
      cols: 4,
      title: 'Curated sunset horizon palettes',
      tiles: palettesTiles,
    },
    styles: {
      cols: 4,
      title: 'Art style sky comparison (low poly vs anime)',
      tiles: stylesTiles,
    },
    climb: {
      cols: 4,
      title: 'Deck climb, water reflections & regional skies',
      tiles: climbTiles,
    },
  };
}

function parseCli(argv) {
  const positional = [];
  let stats = process.env.STATS === '1';
  let extraQuery = process.env.QUERY || '';
  let colsOverride = process.env.COLS ? Number(process.env.COLS) : null;
  let refsDir = process.env.REFS || '';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--stats') {
      stats = true;
    } else if (arg.startsWith('--query=')) {
      extraQuery = arg.slice('--query='.length);
    } else if (arg.startsWith('--cols=')) {
      colsOverride = Number(arg.slice('--cols='.length));
    } else if (arg.startsWith('--refs=')) {
      refsDir = arg.slice('--refs='.length);
    } else if (arg === '--refs' && argv[i + 1]) {
      refsDir = argv[++i];
    } else if (arg === '--help' || arg === '-h') {
      positional.length = 0;
      break;
    } else {
      positional.push(arg);
    }
  }
  return {positional, stats, extraQuery, colsOverride, refsDir};
}

const REF_MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

function loadRefImages(refsDir, presetName) {
  if (!refsDir) return {sourceDir: '', items: []};
  const baseDir = path.resolve(refsDir);
  if (!fs.existsSync(baseDir)) {
    console.warn(`Warning: --refs directory not found: ${refsDir}`);
    return {sourceDir: '', items: []};
  }
  const presetDir = presetName ? path.join(baseDir, presetName) : null;
  const pickDir =
    presetDir &&
    fs.existsSync(presetDir) &&
    fs.statSync(presetDir).isDirectory()
      ? presetDir
      : baseDir;
  const files = fs
    .readdirSync(pickDir)
    .filter((f) => REF_MIME[path.extname(f).toLowerCase()])
    .sort((a, b) => a.localeCompare(b, undefined, {numeric: true}));
  const items = files.map((file) => {
    const ext = path.extname(file).toLowerCase();
    const buf = fs.readFileSync(path.join(pickDir, file));
    return {
      label: `ref · ${file}`,
      dataUrl: `data:${REF_MIME[ext]};base64,${buf.toString('base64')}`,
    };
  });
  const rel = path.relative(process.cwd(), pickDir);
  const sourceDir = !rel || rel.startsWith('..') ? path.basename(pickDir) : rel;
  return {sourceDir, items};
}

function mergeQueries(...parts) {
  const out = new URLSearchParams();
  for (const part of parts) {
    if (!part) continue;
    for (const [k, v] of new URLSearchParams(part.replace(/^\?/, ''))) {
      out.set(k, v);
    }
  }
  return out.toString();
}

const {positional, stats, extraQuery, colsOverride, refsDir} = parseCli(
  process.argv.slice(2)
);
const presets = buildPresets();

if (positional.length === 0) {
  console.error(
    'Usage:\n' +
      '  node scripts/sky-sheet.js out.jpg [arc|moods|palettes|styles|climb|all ...] [--stats] [--refs=dir] [--query="..."]\n' +
      '  node scripts/sky-sheet.js out.jpg "Label|query" "Label 2|query2" [--stats] [--refs=dir]'
  );
  process.exit(1);
}

const [outFile, ...specArgs] = positional;
const presetNames =
  specArgs.length === 0
    ? ['arc']
    : specArgs.length === 1 && specArgs[0] === 'all'
      ? Object.keys(presets)
      : specArgs.every((s) => Boolean(presets[s]))
        ? specArgs
        : null;

const jobs = presetNames
  ? presetNames.map((name) => ({
      presetName: name,
      file:
        presetNames.length === 1
          ? outFile
          : outFile.replace(/(\.\w+)$/, `-${name}$1`),
      title: presets[name].title,
      cols:
        colsOverride && colsOverride > 0 ? colsOverride : presets[name].cols,
      tiles: presets[name].tiles,
    }))
  : [
      {
        presetName: '',
        file: outFile,
        title: 'Custom sky sheet',
        cols:
          colsOverride && colsOverride > 0
            ? colsOverride
            : Math.min(4, Math.max(1, specArgs.length)),
        tiles: specArgs.map((raw, i) => {
          const sep = raw.indexOf('|');
          return sep >= 0
            ? {
                label: raw.slice(0, sep).trim(),
                query: raw.slice(sep + 1).trim(),
              }
            : {label: `View ${i + 1}`, query: raw.trim()};
        }),
      },
    ];

const [tileW, tileH] = (process.env.TILE || '640x360').split('x').map(Number);
const scale = Number(process.env.SCALE || 1);
const settleMs =
  process.env.SETTLE_MS !== undefined ? Number(process.env.SETTLE_MS) : 120;

const browser = await launch();
let page = null;
let failed = false;

try {
  for (const job of jobs) {
    const captured = [];
    for (const [idx, tile] of job.tiles.entries()) {
      const fullQuery = mergeQueries(COMMON_DEFAULTS, tile.query, extraQuery);
      if (page && canReuseTab(page._loadedQuery, fullQuery)) {
        page.errors.length = 0;
        await warpGame(page, fullQuery, {settleMs});
      } else {
        if (page) await page.close();
        page = await openGame(browser, fullQuery, {
          width: tileW,
          height: tileH,
          scale,
          settleMs,
        });
      }

      // Read live projected sun & horizon positions for accurate sky-only metrics
      const meta = await page.evaluate(async () => {
        const {camera, selectedPalette, skyUniforms} =
          await window.gameModule('sky.js');
        camera.updateMatrixWorld();
        const camPos = camera.position.clone();
        camera.getWorldPosition(camPos);
        const fwd = camera.position.clone();
        camera.getWorldDirection(fwd);

        // Project horizontal look point to find screen-space horizon row (0=top..1=bottom)
        const horizDir = camera.position.clone().set(fwd.x, 0, fwd.z);
        if (horizDir.lengthSq() < 1e-6) horizDir.set(0, 0, -1);
        horizDir.normalize();
        const horizPt = camPos
          .clone()
          .addScaledVector(horizDir, 5000)
          .project(camera);
        const horizonV = 0.5 - horizPt.y * 0.5;

        // Project sun direction if in front of the camera
        const sunDir = skyUniforms.sunDirection.value.clone().normalize();
        const sunInFront = sunDir.dot(fwd) > 0.05;
        let sunU = null;
        let sunV = null;
        if (sunInFront) {
          const sunPt = camPos
            .clone()
            .addScaledVector(sunDir, 5000)
            .project(camera);
          sunU = sunPt.x * 0.5 + 0.5;
          sunV = 0.5 - sunPt.y * 0.5;
        }
        const cloudH = skyUniforms.uCloudHeight.value || 3000;
        return {
          horizonV,
          sunU,
          sunV,
          sunY: sunDir.y,
          aboveDeck: camPos.y > cloudH - 200,
          paletteName: selectedPalette?.name || '',
        };
      });

      const pngBuf = await page.screenshot({type: 'png'});
      if (page.errors.length) {
        failed = true;
        console.error(
          `  [${idx + 1}/${job.tiles.length}] ${tile.label} errors:\n  ${page.errors.join('\n  ')}`
        );
      }
      captured.push({
        label: tile.label,
        base64: Buffer.from(pngBuf).toString('base64'),
        meta,
      });
      process.stdout.write(
        `  [${idx + 1}/${job.tiles.length}] ${tile.label}${meta.paletteName ? ` (${meta.paletteName})` : ''}\n`
      );
    }

    const refPack = loadRefImages(refsDir, job.presetName);

    // Composite contact sheet and optionally compute sky pixel stats on an HTML canvas
    const composePage = await browser.newPage();
    const result = await composePage.evaluate(
      async ({
        items,
        refItems,
        refSourceDir,
        cols,
        tileW,
        tileH,
        scale,
        sheetTitle,
        wantStats,
        isPng,
      }) => {
        const pw = Math.round(tileW * scale);
        const ph = Math.round(tileH * scale);
        const barH = Math.round(26 * scale);
        const headerH = Math.round(34 * scale);
        const pad = Math.round(8 * scale);
        const rows = Math.ceil(items.length / cols);
        const refHeaderH = refItems.length > 0 ? Math.round(30 * scale) : 0;
        const refRows =
          refItems.length > 0 ? Math.ceil(refItems.length / cols) : 0;
        const totalW = pad + cols * (pw + pad);
        const totalH =
          headerH +
          rows * (ph + barH + pad) +
          (refRows > 0 ? refHeaderH + refRows * (ph + barH + pad) : 0) +
          pad;

        const canvas = document.createElement('canvas');
        canvas.width = totalW;
        canvas.height = totalH;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#0d1117';
        ctx.fillRect(0, 0, totalW, totalH);

        // Sheet title header
        ctx.fillStyle = '#e6edf3';
        ctx.font = `600 ${Math.round(15 * scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.fillText(
          `Chill Flight · ${sheetTitle}`,
          pad + Math.round(4 * scale),
          Math.round(headerH * 0.54)
        );

        // Scratch canvas for per-tile pixel analysis
        const tileCanvas = document.createElement('canvas');
        tileCanvas.width = pw;
        tileCanvas.height = ph;
        const tCtx = tileCanvas.getContext('2d', {willReadFrequently: true});

        const statsRows = [];
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          const col = i % cols;
          const row = Math.floor(i / cols);
          const x = pad + col * (pw + pad);
          const y = headerH + row * (ph + barH + pad);

          const img = new Image();
          await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = reject;
            img.src = 'data:image/png;base64,' + item.base64;
          });

          let statBadge = '';
          if (wantStats) {
            tCtx.drawImage(img, 0, 0, pw, ph);
            const data = tCtx.getImageData(0, 0, pw, ph).data;
            // Sample pure sky/cloud region above the geometric horizon (or full
            // frame when flying above the cloud deck), masking a small radius
            // around the hot solar disc core so sunCoreAt doesn't skew cloud clip%
            const yEnd = item.meta.aboveDeck
              ? Math.floor(ph * 0.96)
              : Math.max(
                  Math.floor(ph * 0.2),
                  Math.min(
                    Math.floor(ph * 0.88),
                    Math.floor((item.meta.horizonV - 0.035) * ph)
                  )
                );
            const sunPxX = item.meta.sunU !== null ? item.meta.sunU * pw : -1e6;
            const sunPxY = item.meta.sunV !== null ? item.meta.sunV * ph : -1e6;
            const sunCoreR2 = Math.pow(ph * 0.085, 2);

            let count = 0;
            let clipped = 0;
            let muddy = 0;
            let midCount = 0;
            let satSum = 0;
            const lumaHist = new Uint32Array(256);

            for (let py = Math.floor(ph * 0.02); py < yEnd; py++) {
              const dy = py - sunPxY;
              for (let px = 0; px < pw; px++) {
                if (item.meta.sunY > -0.02) {
                  const dx = px - sunPxX;
                  if (dx * dx + dy * dy < sunCoreR2) continue;
                }
                const o = (py * pw + px) * 4;
                const r = data[o];
                const g = data[o + 1];
                const b = data[o + 2];
                const maxC = Math.max(r, g, b);
                const minC = Math.min(r, g, b);
                const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
                const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

                count++;
                if (maxC >= 253) clipped++;
                satSum += sat;
                if (lum >= 0.22 && lum <= 0.78) {
                  midCount++;
                  if (sat < 0.08) muddy++;
                }
                lumaHist[Math.min(255, Math.max(0, Math.round(lum * 255)))]++;
              }
            }

            const pctAt = (q) => {
              const target = count * q;
              let acc = 0;
              for (let k = 0; k < 256; k++) {
                acc += lumaHist[k];
                if (acc >= target) return k / 255;
              }
              return 1;
            };
            const clipPct = count > 0 ? (clipped / count) * 100 : 0;
            const meanSatPct = count > 0 ? (satSum / count) * 100 : 0;
            const mudPct = midCount > 0 ? (muddy / midCount) * 100 : 0;
            const span = count > 0 ? pctAt(0.9) - pctAt(0.1) : 0;

            statBadge = `clip ${clipPct.toFixed(1)}% · sat ${Math.round(meanSatPct)}%`;
            statsRows.push({
              label: item.label,
              clipPct,
              meanSatPct,
              mudPct,
              span,
            });
          }

          // Tile label bar + image
          ctx.fillStyle = '#161b22';
          ctx.fillRect(x, y, pw, barH);
          ctx.drawImage(img, x, y + barH, pw, ph);
          ctx.strokeStyle = 'rgba(255,255,255,0.12)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, pw - 1, barH + ph - 1);

          ctx.font = `500 ${Math.round(11.5 * scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
          ctx.fillStyle = '#c9d1d9';
          ctx.textAlign = 'left';
          ctx.fillText(
            item.label,
            x + Math.round(8 * scale),
            y + Math.round(barH * 0.52)
          );

          if (statBadge) {
            ctx.font = `500 ${Math.round(10.5 * scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
            ctx.fillStyle = '#8b949e';
            ctx.textAlign = 'right';
            ctx.fillText(
              statBadge,
              x + pw - Math.round(8 * scale),
              y + Math.round(barH * 0.52)
            );
            ctx.textAlign = 'left';
          }
        }

        // Optional local reference strip directly beneath rendered tiles
        if (refItems.length > 0) {
          const refTop = headerH + rows * (ph + barH + pad);
          ctx.fillStyle = '#f0b86c';
          ctx.font = `600 ${Math.round(13.5 * scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
          ctx.textAlign = 'left';
          ctx.fillText(
            `References · ${refSourceDir}`,
            pad + Math.round(4 * scale),
            refTop + Math.round(refHeaderH * 0.54)
          );

          for (let i = 0; i < refItems.length; i++) {
            const ref = refItems[i];
            const col = i % cols;
            const row = Math.floor(i / cols);
            const x = pad + col * (pw + pad);
            const y = refTop + refHeaderH + row * (ph + barH + pad);

            const img = new Image();
            await new Promise((resolve, reject) => {
              img.onload = resolve;
              img.onerror = reject;
              img.src = ref.dataUrl;
            });

            // Center-crop ("cover") so arbitrary reference aspect ratios never stretch
            const srcAspect = img.width / Math.max(1, img.height);
            const dstAspect = pw / Math.max(1, ph);
            let sx = 0;
            let sy = 0;
            let sw = img.width;
            let sh = img.height;
            if (srcAspect > dstAspect) {
              sw = img.height * dstAspect;
              sx = (img.width - sw) * 0.5;
            } else {
              sh = img.width / dstAspect;
              sy = (img.height - sh) * 0.5;
            }

            ctx.fillStyle = '#241e16';
            ctx.fillRect(x, y, pw, barH);
            ctx.drawImage(img, sx, sy, sw, sh, x, y + barH, pw, ph);
            ctx.strokeStyle = 'rgba(240,184,108,0.32)';
            ctx.lineWidth = 1;
            ctx.strokeRect(x + 0.5, y + 0.5, pw - 1, barH + ph - 1);

            ctx.font = `500 ${Math.round(11.5 * scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
            ctx.fillStyle = '#f0b86c';
            ctx.fillText(
              ref.label,
              x + Math.round(8 * scale),
              y + Math.round(barH * 0.52)
            );
          }
        }

        const mime = isPng ? 'image/png' : 'image/jpeg';
        const dataUrl = canvas.toDataURL(mime, isPng ? undefined : 0.88);
        return {
          base64Out: dataUrl.split(',')[1],
          statsRows,
        };
      },
      {
        items: captured,
        refItems: refPack.items,
        refSourceDir: refPack.sourceDir,
        cols: job.cols,
        tileW,
        tileH,
        scale,
        sheetTitle:
          extraQuery.trim().length > 0
            ? `${job.title} (${extraQuery.trim()})`
            : job.title,
        wantStats: stats,
        isPng: job.file.toLowerCase().endsWith('.png'),
      }
    );
    await composePage.close();

    fs.mkdirSync(path.dirname(path.resolve(job.file)), {recursive: true});
    fs.writeFileSync(job.file, Buffer.from(result.base64Out, 'base64'));
    console.log(
      `Saved ${job.file} (${job.tiles.length} tiles${refPack.items.length ? ` + ${refPack.items.length} refs` : ''})`
    );

    if (stats && result.statsRows.length > 0) {
      console.log(
        '\nSky & cloud pixel metrics (above horizon, sun core masked):'
      );
      const padR = (s, n) => String(s).padEnd(n);
      const padL = (s, n) => String(s).padStart(n);
      const labelW = Math.max(
        24,
        ...result.statsRows.map((r) => r.label.length)
      );
      console.log(
        `  ${padR('Tile', labelW)}  ${padL('clip%', 6)}  ${padL('sat%', 5)}  ${padL('mud%', 6)}  ${padL('lumaSpan', 8)}`
      );
      for (const r of result.statsRows) {
        console.log(
          `  ${padR(r.label, labelW)}  ${padL(r.clipPct.toFixed(1) + '%', 6)}  ${padL(Math.round(r.meanSatPct) + '%', 5)}  ${padL(r.mudPct.toFixed(1) + '%', 6)}  ${padL(r.span.toFixed(2), 8)}`
        );
      }
    }
  }
} finally {
  if (page) await page.close().catch(() => {});
  await browser.close();
}

process.exit(failed ? 1 : 0);
