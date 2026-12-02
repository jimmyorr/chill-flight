// Screenshots (and optional 0.25x slow-motion motion strips) of the game from
// the dev server, for checking visual and animation changes.
// Usage:
//   node scripts/shot.js out.jpg "x=0&y=413&z=0&heading=45&tod=0.61"
//   node scripts/shot.js out.jpg "<query>" "<query 2>" ...  (out-1.jpg, ...)
//   node scripts/shot.js out.jpg forest "swamp&preset=mid"  (named views from
//     scripts/views.js; anything after & is added to the view)
//   node scripts/shot.js strip.jpg "<query>" --strip[=6] [--step-ms=83]
//     (virtual-clock 0.25x slow-motion contact strip for clouds, water, birds,
//     and camera motion; pass freecam=false or traffic=1 to inspect live flight
//     or wildlife)
// Queries take the game's URL parameters (see README). freecam=true is added
// so the camera stays where x/y/z/heading/pitch put it; timeSpeed=0 freezes
// the time of day, traffic=0 hides planes, cars and moving wildlife,
// adaptive=0 holds full preset resolution, and xmas=off (dev-browser.js
// gameUrl) keeps Christmas out unless the query sets xmas. Options (env):
// SIZE=1600x900, SCALE=1, SETTLE_MS=150, STRIP=6, STEP_MS=83, TILE=480x270,
// COLS=3.
import fs from 'fs';
import path from 'path';
import {
  canReuseTab,
  gameUrl,
  launch,
  openGame,
  openPromoWorld,
  stepPromoFrame,
  warpGame,
} from './dev-browser.js';
import {viewQuery} from './views.js';

function parseArgs(argv) {
  const positional = [];
  let stripFrames = process.env.STRIP ? Number(process.env.STRIP) : 0;
  let stepMs = process.env.STEP_MS ? Number(process.env.STEP_MS) : 83;
  let colsOverride = process.env.COLS ? Number(process.env.COLS) : 0;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--strip') {
      stripFrames = 6;
    } else if (arg.startsWith('--strip=')) {
      stripFrames = Number(arg.slice('--strip='.length)) || 6;
    } else if (arg.startsWith('--step-ms=')) {
      stepMs = Number(arg.slice('--step-ms='.length)) || 83;
    } else if (arg === '--step-ms' && argv[i + 1]) {
      stepMs = Number(argv[++i]) || 83;
    } else if (arg.startsWith('--cols=')) {
      colsOverride = Number(arg.slice('--cols='.length)) || 0;
    } else {
      positional.push(arg);
    }
  }
  return {positional, stripFrames, stepMs, colsOverride};
}

const {positional, stripFrames, stepMs, colsOverride} = parseArgs(
  process.argv.slice(2)
);
const [out, ...queries] = positional;
if (!out || queries.length === 0) {
  console.error(
    'Usage:\n' +
      '  node scripts/shot.js out.jpg "<query>" [...]\n' +
      '  node scripts/shot.js strip.jpg "<query>" --strip[=6] [--step-ms=83]'
  );
  process.exit(1);
}

const [width, height] = (
  stripFrames > 0
    ? process.env.TILE || process.env.SIZE || '480x270'
    : process.env.SIZE || '1600x900'
)
  .split('x')
  .map(Number);
const scale = Number(process.env.SCALE || 1);
const settleMs =
  process.env.SETTLE_MS !== undefined ? Number(process.env.SETTLE_MS) : 150;

function normalizeQuery(query) {
  const [name, ...rest] = query.split('&');
  const q = new URLSearchParams([viewQuery(name), ...rest].join('&'));
  if (!q.has('freecam')) q.set('freecam', 'true');
  if (!q.has('timeSpeed')) q.set('timeSpeed', '0');
  if (!q.has('traffic')) q.set('traffic', '0');
  if (!q.has('adaptive')) q.set('adaptive', '0');
  return q.toString();
}

async function captureStrip(browser, fullQuery, outFile, framesCount, dtMs) {
  const frameSubstepMs = 1000 / 60;
  const substeps = Math.max(1, Math.round(dtMs / frameSubstepMs));
  const actualStepMs = substeps * frameSubstepMs;

  const page = await openPromoWorld(browser, gameUrl(fullQuery), {
    width,
    height,
    scale,
    mobile: false,
    settleMs: Math.max(settleMs, 250),
    prerollSec: 0,
  });

  const captured = [];
  const errors = [];
  try {
    for (let f = 0; f < framesCount; f++) {
      if (f > 0) {
        for (let s = 0; s < substeps; s++) {
          await stepPromoFrame(page, frameSubstepMs);
        }
      }
      const pngBuf = await page.screenshot({type: 'png'});
      captured.push({
        label: `#${f + 1} · t=+${((f * actualStepMs) / 1000).toFixed(2)}s`,
        base64: Buffer.from(pngBuf).toString('base64'),
      });
    }
    errors.push(...page.errors);
  } finally {
    await page.close().catch(() => {});
  }

  const cols =
    colsOverride > 0 ? colsOverride : Math.min(3, Math.max(1, framesCount));
  const composePage = await browser.newPage();
  const isPng = outFile.toLowerCase().endsWith('.png');
  const {base64Out, diffs} = await composePage.evaluate(
    async ({items, cols: gridCols, tileW, tileH, dpr, title, wantPng}) => {
      const pw = Math.round(tileW * dpr);
      const ph = Math.round(tileH * dpr);
      const barH = Math.round(24 * dpr);
      const headerH = Math.round(32 * dpr);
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
      ctx.fillText(
        title,
        pad + Math.round(4 * dpr),
        Math.round(headerH * 0.54)
      );

      const scratch = document.createElement('canvas');
      scratch.width = pw;
      scratch.height = ph;
      const sCtx = scratch.getContext('2d', {willReadFrequently: true});
      let prevData = null;
      const frameDiffs = [];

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
          img.src = 'data:image/png;base64,' + item.base64;
        });

        sCtx.drawImage(img, 0, 0, pw, ph);
        const currData = sCtx.getImageData(0, 0, pw, ph).data;
        let diffBadge = '';
        if (prevData) {
          let sumAbs = 0;
          const pixels = pw * ph;
          for (let p = 0; p < currData.length; p += 4) {
            sumAbs +=
              Math.abs(currData[p] - prevData[p]) +
              Math.abs(currData[p + 1] - prevData[p + 1]) +
              Math.abs(currData[p + 2] - prevData[p + 2]);
          }
          const deltaPct = (sumAbs / (pixels * 3 * 255)) * 100;
          frameDiffs.push(deltaPct);
          diffBadge = `Δ ${deltaPct.toFixed(2)}%`;
        }
        prevData = new Uint8ClampedArray(currData);

        ctx.fillStyle = '#161b22';
        ctx.fillRect(x, y, pw, barH);
        ctx.drawImage(img, x, y + barH, pw, ph);
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, pw - 1, barH + ph - 1);

        ctx.font = `500 ${Math.round(11 * dpr)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        ctx.fillStyle = '#c9d1d9';
        ctx.textAlign = 'left';
        ctx.fillText(
          item.label,
          x + Math.round(8 * dpr),
          y + Math.round(barH * 0.52)
        );
        if (diffBadge) {
          ctx.font = `500 ${Math.round(10.5 * dpr)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
          ctx.fillStyle = '#8b949e';
          ctx.textAlign = 'right';
          ctx.fillText(
            diffBadge,
            x + pw - Math.round(8 * dpr),
            y + Math.round(barH * 0.52)
          );
          ctx.textAlign = 'left';
        }
      }

      const mime = wantPng ? 'image/png' : 'image/jpeg';
      const dataUrl = canvas.toDataURL(mime, wantPng ? undefined : 0.88);
      return {base64Out: dataUrl.split(',')[1], diffs: frameDiffs};
    },
    {
      items: captured,
      cols,
      tileW: width,
      tileH: height,
      dpr: scale,
      title: `Chill Flight · Motion strip (${framesCount} frames · ${(actualStepMs / 1000).toFixed(2)}s step)`,
      wantPng: isPng,
    }
  );
  await composePage.close();

  fs.mkdirSync(path.dirname(path.resolve(outFile)), {recursive: true});
  fs.writeFileSync(outFile, Buffer.from(base64Out, 'base64'));
  return {errors, diffs};
}

const browser = await launch();
let page = null;
let failed = false;
try {
  for (const [i, query] of queries.entries()) {
    const fullQuery = normalizeQuery(query);
    const file =
      queries.length === 1 ? out : out.replace(/(\.\w+)$/, `-${i + 1}$1`);

    if (stripFrames > 0) {
      const {errors, diffs} = await captureStrip(
        browser,
        fullQuery,
        file,
        stripFrames,
        stepMs
      );
      const meanDelta =
        diffs.length > 0 ? diffs.reduce((a, b) => a + b, 0) / diffs.length : 0;
      console.log(
        `${file} (${stripFrames} frames, mean Δ ${meanDelta.toFixed(2)}%)`
      );
      if (errors.length) {
        failed = true;
        console.error(`  errors:\n  ${errors.join('\n  ')}`);
      }
      continue;
    }

    if (page && canReuseTab(page._loadedQuery, fullQuery)) {
      page.errors.length = 0;
      await warpGame(page, fullQuery, {settleMs});
    } else {
      if (page) await page.close();
      page = await openGame(browser, fullQuery, {
        width,
        height,
        scale,
        settleMs,
      });
    }
    await page.screenshot({
      path: file,
      ...(file.endsWith('.jpg') ? {type: 'jpeg', quality: 85} : {}),
    });
    console.log(file);
    if (page.errors.length) {
      failed = true;
      console.error(`  errors:\n  ${page.errors.join('\n  ')}`);
    }
  }
} finally {
  if (page) await page.close().catch(() => {});
  await browser.close();
}
process.exit(failed ? 1 : 0);
