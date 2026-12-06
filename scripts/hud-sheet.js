#!/usr/bin/env node
/**
 * scripts/hud-sheet.js
 *
 * Multi-viewport HUD and layout auditor for Chill Flight multiplayer modes
 * (fight, tag, pursuit, race). Reuses a single headless Chrome tab across
 * Desktop, iPhone Portrait (dark & light), and iPad Landscape, checks
 * deterministic DOM bounding-box overlap and viewport-clipping invariants,
 * and saves a labeled 2x2 JPEG contact sheet for visual critique.
 *
 * Usage:
 *   node scripts/hud-sheet.js out.jpg fight
 *   node scripts/hud-sheet.js out.jpg fight --plane=jet
 *   node scripts/hud-sheet.js out.jpg tag
 *   node scripts/hud-sheet.js out.jpg pursuit
 *   node scripts/hud-sheet.js out.jpg race
 */
import fs from 'node:fs';
import path from 'node:path';
import {BASE, launch} from './dev-browser.js';

const args = process.argv.slice(2);
const positional = args.filter((a) => !a.startsWith('--'));
const outFile = positional[0] || 'hud-sheet.jpg';
const mode = (positional[1] || 'fight').toLowerCase();
const planeArg = args.find((a) => a.startsWith('--plane='));
const plane = planeArg ? planeArg.split('=')[1] : 'biplane';
const seedArg = args.find((a) => a.startsWith('--seed='));
const seed = seedArg ? seedArg.split('=')[1] : '20260101';

const VALID_MODES = ['fight', 'tag', 'pursuit', 'race'];
if (!VALID_MODES.includes(mode)) {
  console.error(
    `Unknown mode "${mode}". Expected one of: ${VALID_MODES.join(', ')}`
  );
  process.exit(1);
}

const VIEWPORTS = [
  {
    name: 'Desktop 1280x720',
    width: 1280,
    height: 720,
    dpr: 1,
    mobile: false,
    scheme: 'dark',
  },
  {
    name: 'iPhone Dark 390x844',
    width: 390,
    height: 844,
    dpr: 2,
    mobile: true,
    scheme: 'dark',
  },
  {
    name: 'iPhone Light 390x844',
    width: 390,
    height: 844,
    dpr: 2,
    mobile: true,
    scheme: 'light',
  },
  {
    name: 'iPad 1024x768',
    width: 1024,
    height: 768,
    dpr: 1,
    mobile: true,
    scheme: 'dark',
  },
];

// Independent HUD elements checked for clipping and pairwise overlap
const HUD_IDS = [
  'cockpit-ui',
  'tag-chip',
  'room-chip',
  'fight-status-bar',
  'fight-touch-controls',
  'throttle',
  'fight-kill-feed',
  'fight-missile-warning',
];

// Intentional parent-child or docked relationships that are allowed to touch/nest
const ALLOWED_NESTING = new Set([
  'cockpit-ui|tag-chip',
  'cockpit-ui|room-chip',
]);

function buildUrl() {
  const url = new URL(BASE);
  url.searchParams.set('seed', seed);
  url.searchParams.set('preset', 'low');
  url.searchParams.set('plane', plane);
  url.searchParams.set('start', '1');
  url.searchParams.set('music', '0');
  url.searchParams.set('hints', '0');
  if (mode === 'fight') url.searchParams.set('fight', '1');
  return url.toString();
}

async function startModeViaUI(page, targetMode) {
  // Open pause menu -> Together tab -> Fly with bots -> pick game
  await page.keyboard.press('Escape');
  await page.waitForSelector('#fly-tab:not([hidden])', {timeout: 15000});
  await page.click('#fly-tab');
  await page.waitForSelector('#fly-bots-btn', {timeout: 10000});
  await page.click('#fly-bots-btn');
  const gameBtnId = `#fly-game-${targetMode}`;
  await page.waitForFunction(
    (sel) => {
      const btn = document.querySelector(sel);
      return btn && !btn.disabled;
    },
    {timeout: 10000},
    gameBtnId
  );
  await page.click(gameBtnId);
  // Wait for unpause
  await page.waitForFunction(
    () => {
      const overlay = document.getElementById('pause-overlay');
      return !overlay || getComputedStyle(overlay).display === 'none';
    },
    {timeout: 15000}
  );
}

const browser = await launch({size: [1280, 720]});
const errors = [];
const captures = [];
let totalViolations = 0;

try {
  const page = await browser.newPage();
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  const targetUrl = buildUrl();
  console.log(`Opening ${targetUrl} (mode=${mode}) ...`);
  await page.goto(targetUrl, {waitUntil: 'domcontentloaded', timeout: 60000});

  await page.waitForFunction(
    () => {
      const load = document.getElementById('loading-overlay');
      return (
        !load ||
        load.style.display === 'none' ||
        getComputedStyle(load).opacity === '0' ||
        load.classList.contains('hidden')
      );
    },
    {timeout: 150000}
  );

  if (mode !== 'fight') {
    await startModeViaUI(page, mode);
  } else {
    await page.waitForFunction(
      () => {
        const ch = document.getElementById('fight-crosshair');
        return ch && !ch.hidden;
      },
      {timeout: 30000}
    );
  }

  for (const vp of VIEWPORTS) {
    await page.setViewport({
      width: vp.width,
      height: vp.height,
      deviceScaleFactor: vp.dpr,
    });
    await page.emulateMediaFeatures([
      {name: 'prefers-color-scheme', value: vp.scheme},
    ]);

    // Sync touch combat controls visibility with emulated mobile state
    await page.evaluate((isMobile) => {
      const touch = document.getElementById('fight-touch-controls');
      if (touch && !touch.hidden) {
        touch.style.display = isMobile ? 'flex' : 'none';
      }
      window.dispatchEvent(new Event('resize'));
    }, vp.mobile);

    // Ensure loading overlay never reappeared and let one render frame settle
    await page.waitForFunction(
      () => {
        const load = document.getElementById('loading-overlay');
        return (
          !load ||
          load.style.display === 'none' ||
          getComputedStyle(load).opacity === '0' ||
          load.classList.contains('hidden')
        );
      },
      {timeout: 30000}
    );
    await new Promise((r) => setTimeout(r, 450));

    const audit = await page.evaluate(
      (ids, allowedList) => {
        const allowed = new Set(allowedList);
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const rects = [];
        const issues = [];

        for (const id of ids) {
          const el = document.getElementById(id);
          if (!el || el.hidden) continue;
          const style = getComputedStyle(el);
          if (
            style.display === 'none' ||
            style.visibility === 'hidden' ||
            parseFloat(style.opacity) === 0
          ) {
            continue;
          }
          const r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) continue;
          rects.push({
            id,
            left: Math.round(r.left),
            top: Math.round(r.top),
            right: Math.round(r.right),
            bottom: Math.round(r.bottom),
            width: Math.round(r.width),
            height: Math.round(r.height),
          });
          if (
            r.left < -2 ||
            r.top < -2 ||
            r.right > vw + 2 ||
            r.bottom > vh + 2
          ) {
            issues.push(
              `clipped: #${id} (${Math.round(r.left)},${Math.round(r.top)}..${Math.round(r.right)},${Math.round(r.bottom)}) vs ${vw}x${vh}`
            );
          }
          if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 4) {
            issues.push(
              `overflow-x: #${id} (scrollWidth=${el.scrollWidth} > clientWidth=${el.clientWidth})`
            );
          }
        }

        for (let i = 0; i < rects.length; i++) {
          for (let j = i + 1; j < rects.length; j++) {
            const a = rects[i];
            const b = rects[j];
            const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
            if (allowed.has(key)) continue;
            const overlapX =
              Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const overlapY =
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (overlapX > 2 && overlapY > 2) {
              issues.push(
                `overlap: #${a.id} & #${b.id} (${overlapX}x${overlapY}px)`
              );
            }
          }
        }

        return {rects, issues};
      },
      HUD_IDS,
      [...ALLOWED_NESTING]
    );

    const shotB64 = await page.screenshot({
      type: 'jpeg',
      quality: 85,
      encoding: 'base64',
    });

    totalViolations += audit.issues.length;
    const status =
      audit.issues.length === 0 ? 'OK' : `FAIL (${audit.issues.length})`;
    console.log(`  [${vp.name}] ${status}`);
    for (const issue of audit.issues) console.log(`    - ${issue}`);

    captures.push({
      name: vp.name,
      status,
      ok: audit.issues.length === 0,
      dataUrl: `data:image/jpeg;base64,${shotB64}`,
    });
  }

  // Composite 2x2 contact sheet inside the browser canvas
  await page.setViewport({width: 1280, height: 800, deviceScaleFactor: 1});
  const sheetB64 = await page.evaluate(async (items) => {
    const tileW = 640;
    const tileH = 420;
    const barH = 28;
    const pad = 12;
    const cols = 2;
    const rows = Math.ceil(items.length / cols);
    const canvas = document.createElement('canvas');
    canvas.width = cols * tileW + (cols + 1) * pad;
    canvas.height = rows * (tileH + barH) + (rows + 1) * pad;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = pad + col * (tileW + pad);
      const y = pad + row * (tileH + barH + pad);

      ctx.fillStyle = '#1e293b';
      ctx.fillRect(x, y, tileW, barH);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 13px Inter, sans-serif';
      ctx.fillText(item.name, x + 10, y + 18);
      ctx.fillStyle = item.ok ? '#40c057' : '#ff6b6b';
      const badgeW = ctx.measureText(item.status).width;
      ctx.fillText(item.status, x + tileW - badgeW - 10, y + 18);

      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = item.dataUrl;
      });

      // Fit preserving aspect ratio inside tileW x tileH
      ctx.fillStyle = '#020617';
      ctx.fillRect(x, y + barH, tileW, tileH);
      const scale = Math.min(tileW / img.width, tileH / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      const dx = x + (tileW - dw) / 2;
      const dy = y + barH + (tileH - dh) / 2;
      ctx.drawImage(img, dx, dy, dw, dh);
    }
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
  }, captures);

  const absOut = path.resolve(outFile);
  fs.mkdirSync(path.dirname(absOut), {recursive: true});
  fs.writeFileSync(absOut, Buffer.from(sheetB64, 'base64'));
  console.log(`Saved HUD contact sheet to ${absOut}`);

  if (errors.length > 0) {
    console.error('Browser errors:\n' + errors.join('\n'));
    process.exit(1);
  }
  if (totalViolations > 0) {
    console.error(`FAIL hud-sheet (${totalViolations} layout violation(s))`);
    process.exit(1);
  }
  console.log(`PASS hud-sheet (${mode}, ${VIEWPORTS.length} viewports)`);
} finally {
  await browser.close();
}
