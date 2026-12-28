// Browser smoke test: loads the game and debug pages in headless Chrome,
// starts a flight, and fails if any JS errors or failed requests occur.
// Usage:
//   npm run test:browser  - against the dev server (`npm run dev` on port 5173)
//   npm run test:build    - builds to a temp dir (not docs/) and tests that
//   npm run test:browser:quick - only the flight and offline pages, on the
//                           low preset: for machines without a GPU (cloud
//                           containers), where the full run takes ~10 min
//   npm run test:rides    - only the start links of the rides, skiing and
//                           the bench (also part of the full run)
import {GL_ARGS, launch, serveDir} from './dev-browser.js';
import {execSync} from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {ChillFlightLogic} from '../chill-flight-logic.js';

const BUILD_MODE = process.argv.includes('--build');
// Software WebGL loads the low preset about 3x faster (~28 s vs ~90 s)
const QUICK = process.argv.includes('--quick');
const RIDES = process.argv.includes('--rides');
let BASE = process.env.SMOKE_URL || 'http://localhost:5173/';
let staticServer = null;
let outDir = null;

if (BUILD_MODE) {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chill-flight-build-'));
  console.log(`Building to ${outDir} ...`);
  execSync(`npx vite build --outDir "${outDir}" --emptyOutDir`, {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  staticServer = await serveDir(outDir);
  BASE = `http://localhost:${staticServer.address().port}/`;
}
const FLIGHT_MS = 8000;
// Loading polls and returns as soon as the game starts, so a generous deadline
// costs nothing on a fast machine. Software WebGL (cloud containers, CI) takes
// about 85 s to load the default page, which a 60 s deadline turned into a
// cascade of false failures.
const LOAD_TIMEOUT_MS = 150000;
const DEBUG_PAGE_MS = 3000;

// The game gets a full flight; debug pages only need to load cleanly.
const PAGES = [
  {path: '', fly: true, quick: true},
  // Switching low -> mid before dawn (while night shadow culling skips updates)
  // must allocate the shadow map and rebuild chunks without WebGL errors.
  {
    path: '?preset=low&tod=0.23&timeSpeed=0&start=1&music=0',
    presetSwitch: true,
  },
  // Non-standard material views: MeshNormalMaterial lacks .color and
  // <color_vertex> (CHILL-FLIGHT-4R), and MeshBasicMaterial omits vViewPosition
  // and guards <beginnormal_vertex> behind USE_ENVMAP. Ground-level buggy spawn
  // compiles tallGrass alongside water, smoke, and far tree trunks.
  {path: '?theme=normal&plane=buggy&start=1&music=0', waitForLoad: true},
  {path: '?theme=basic&plane=buggy&start=1&music=0', waitForLoad: true},
  // Anime post-pass, horizon tower slices, and above-cloud sheet deck shader.
  {
    path: '?style=anime&aboveClouds=sheet&y=3400&start=1&music=0',
    waitForLoad: true,
  },
  // Debug pages are dev-only (not in the production build).
  {path: 'debug/debug-models.html', devOnly: true},
  {path: 'debug/debug-faces.html', devOnly: true},
  {path: 'debug/debug-person.html', devOnly: true},
  {path: 'debug/debug-export-map.html', devOnly: true},
  {path: 'debug/debug-sound.html', devOnly: true},
  // Every third-party host drops every packet (e.g. a subway): the game must
  // still paint and start, and music must fall back to the bundled track
  // (issue #73).
  {path: '?seed=1', blackhole: true, quick: true},
];

// Each link that starts on something to ride, ski or watch: it must get you
// there, pause and go on with Escape, and ✕ must put you back in the plane.
const RIDE_LINKS = {
  'ski=1': 'ski',
  'ski=lift': 'ski',
  'glide=1': 'glide',
  'golf=1': 'golf',
  'fishing=1': 'fishing',
  'ride=1': 'train',
  'ride=ferry': 'ferry',
  'ride=balloon': 'balloon',
  'ride=airship': 'airship',
  // (midnight on a night of fireworks, held there)
  'watch=1&clock=1080000&timeSpeed=0': 'watch',
};
for (const [link, ride] of Object.entries(RIDE_LINKS)) {
  PAGES.push({
    path: `?${link}&preset=low&dpr=0.5&adaptive=0&start=1&music=0`,
    ride,
  });
}

// The bundled fallback music track.
const BUNDLED_TRACK = 'assets/purrple-cat-birds-of-a-feather.mp3';

const origin = new URL(BASE).origin;
const errors = [];

// Retry briefly: Vite restarts the dev server whenever vite.config.js changes.
for (let attempt = 1; ; attempt++) {
  try {
    await fetch(BASE);
    break;
  } catch {
    if (attempt === 10) {
      console.error(
        `Dev server not reachable at ${BASE}. Run \`npm run dev\`.`
      );
      process.exit(1);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

const failPage = (tag, msg) => errors.push(`[${tag}] ${msg}`);

// The world seed defaults to today's date; pin it so every run sees the same
// world (pages that set their own seed keep it).
const TEST_SEED = '20260101';

// Puppeteer's page.evaluate / page.waitForFunction sets userGesture: true in
// CDP Runtime.evaluate, which would unlock Web Audio before any real input.
// Poll with userGesture: false so loading and initial flight run under the
// same unactivated state a player's browser starts in.
async function waitForLoadWithoutGesture(page, timeoutMs = LOAD_TIMEOUT_MS) {
  const client = await page.createCDPSession();
  try {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const {result} = await client.send('Runtime.evaluate', {
        expression: `(() => {
          const el = document.getElementById('loading-overlay');
          return Boolean(el && getComputedStyle(el).display === 'none');
        })()`,
        returnByValue: true,
        userGesture: false,
      });
      if (result?.value === true) return;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`Waiting failed: ${timeoutMs}ms exceeded`);
  } finally {
    await client.detach().catch(() => {});
  }
}

async function checkGlErrors(page, tag) {
  const glErrs = await page.evaluate(() =>
    [...document.querySelectorAll('canvas')]
      .map((c) => c.getContext('webgl2'))
      .filter(Boolean)
      .map((gl) => gl.getError())
      .filter((err) => err !== 0)
  );
  if (glErrs.length) {
    failPage(tag, `WebGL error(s): ${glErrs.join(', ')}`);
  }
}

async function checkPage(
  browser,
  {path, fly, blackhole, presetSwitch, waitForLoad, ride}
) {
  const pageUrl = new URL(path, BASE);
  if (QUICK && !pageUrl.searchParams.has('preset')) {
    pageUrl.searchParams.set('preset', 'low');
  }
  let debugTurnedOn = pageUrl.searchParams.has('debug');
  if (!pageUrl.searchParams.has('seed')) {
    pageUrl.searchParams.set('seed', TEST_SEED);
  }
  // 20260101 is Jan 1, inside the Christmas season: keep it off so the
  // test sees the same world all year (specs/christmas-village.md)
  if (!pageUrl.searchParams.has('xmas')) {
    pageUrl.searchParams.set('xmas', 'off');
  }
  // No tap-move hints in the sky over the flight (tap-help.js)
  if (!pageUrl.searchParams.has('hints')) {
    pageUrl.searchParams.set('hints', '0');
  }
  const url = pageUrl.href;
  const tag = blackhole ? 'black-hole network' : path || 'index.html';
  const page = await browser.newPage();
  let closing = false;
  const closePage = async () => {
    closing = true;
    await page.close();
  };
  // Smallish viewport (software WebGL is slow on a busy machine), but wider
  // than 1024px so the game uses its desktop layout.
  await page.setViewport({width: 1100, height: 700});
  // Headless Chrome reports no fine pointer or hover, so answer as a desktop
  // with a mouse would (the Mouse steering switch and its default go by it)
  await page.evaluateOnNewDocument(() => {
    const realMatchMedia = window.matchMedia.bind(window);
    window.matchMedia = (q) => {
      if (/^\(\s*(pointer:\s*fine|hover:\s*hover)\s*\)$/.test(q)) {
        return {...realMatchMedia(q), matches: true, media: q};
      }
      return realMatchMedia(q);
    };
  });

  // Keep test runs out of analytics and the music host; only first-party
  // requests matter here. The music host is blocked so the test doesn't
  // depend on reaching it: audio.js starts loading a remote track on any page
  // that imports it, and a failed load would count as a console error.
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = req.url();
    if (
      !u.startsWith(origin) &&
      (/google-analytics|analytics\.google|googletagmanager|firebaseinstallations|firebaselogging/.test(
        u
      ) ||
        (!blackhole && /r2\.dev/.test(u)))
    ) {
      req.abort('blockedbyclient').catch(() => {});
    } else if (blackhole && !u.startsWith(origin)) {
      // Never answer: the request hangs like on a packet-dropping network.
    } else {
      req.continue().catch(() => {});
    }
  });

  page.on('pageerror', (err) =>
    errors.push(`[${tag}] pageerror: ${err.message}`)
  );
  page.on('console', (msg) => {
    const type = msg.type();
    const text = msg.text();
    // Ignore the noise from our own analytics and music-host blocking above.
    if (type === 'error' && !text.includes('ERR_BLOCKED_BY_CLIENT')) {
      errors.push(`[${tag}] console.error: ${text}`);
    } else if (
      type === 'warning' &&
      !text.startsWith('Error with Permissions-Policy header:') &&
      !text.includes('; switching to the bundled track')
    ) {
      errors.push(`[${tag}] console.warn: ${text}`);
    } else if (text.includes('AudioContext was not allowed to start')) {
      errors.push(`[${tag}] autoplay warning: ${text}`);
    } else if (text.includes('extension not supported')) {
      errors.push(`[${tag}] webgl warning: ${text}`);
    } else if (
      type === 'log' &&
      !path.startsWith('debug/') &&
      !debugTurnedOn &&
      !text.startsWith('✈️ Chill Flight')
    ) {
      errors.push(`[${tag}] unguarded console.log: ${text}`);
    }
  });
  page.on('requestfailed', (req) => {
    const err = req.failure()?.errorText;
    // A paused <audio> element (e.g. ?music=0) aborts its range request with
    // net::ERR_ABORTED once it has buffered enough metadata.
    if (
      !closing &&
      req.url().startsWith(origin) &&
      !(req.resourceType() === 'media' && err === 'net::ERR_ABORTED')
    ) {
      errors.push(`[${tag}] requestfailed: ${req.url()} (${err})`);
    }
  });
  page.on('workercreated', (worker) => {
    worker.on('console', (msg) => {
      if (msg.type() === 'error' || msg.type() === 'warning') {
        errors.push(`[${tag}] worker ${msg.type()}: ${msg.text()}`);
      }
    });
  });

  // Count worker replies, so a silent fallback to main-thread terrain
  // generation (workers crashing on load) fails the test.
  await page.evaluateOnNewDocument(() => {
    window.__smokeWorkerMessages = 0;
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args);
        this.addEventListener('message', () => window.__smokeWorkerMessages++);
      }
    };
  });

  if (blackhole) {
    // A returning player (first-time players always get the bundled track),
    // with music on, on a network that claims to be online. ?seed=1 starts on
    // a streamed track.
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'onLine', {get: () => true});
      localStorage.setItem('chill_flight_played_before', 'true');
      localStorage.setItem('chill_flight_music_enabled', 'true');
    });
  }
  const bundledRequested = new Promise((resolve) => {
    page.on('request', (req) => {
      if (req.url().includes(BUNDLED_TRACK)) resolve(true);
    });
  });

  console.log(`Loading ${url} ...`);
  if (blackhole) {
    // 'load' may never fire while third-party requests hang; don't wait for it.
    await page.goto(url, {waitUntil: 'domcontentloaded', timeout: 30000});
  } else {
    await page.goto(url, {waitUntil: 'load', timeout: 30000});
  }

  if (blackhole) {
    // Generous deadlines: a busy machine can be slow, but a real black
    // screen never paints at all.
    await waitForLoadWithoutGesture(page, LOAD_TIMEOUT_MS);
    // A screenshot needs a painted frame; if a render-blocking third-party
    // resource hangs, the page never paints (a black screen).
    const painted = await Promise.race([
      page
        .screenshot()
        .then(() => true)
        .catch(() => false),
      new Promise((r) => setTimeout(() => r(false), 30000)),
    ]);
    if (!painted) failPage(tag, 'page never painted (black screen)');
    // Steer once to give the browser a user gesture so music playback starts
    // and the stall guard falls back to the bundled track.
    await page.keyboard.press('ArrowLeft');
    const fellBack = await Promise.race([
      bundledRequested,
      new Promise((r) => setTimeout(() => r(false), 25000)),
    ]);
    if (!fellBack) failPage(tag, 'music never fell back to the bundled track');
    const musicSetting = await page.evaluate(() =>
      localStorage.getItem('chill_flight_music_enabled')
    );
    if (musicSetting === 'false') {
      failPage(tag, 'falling back turned the music setting off');
    }
    await closePage();
    console.log(
      `  black-hole network: painted ${painted ? 'ok' : 'NO'}, music ${fellBack ? 'fell back ok' : 'did NOT fall back'}`
    );
    return;
  }

  if (ride) {
    await waitForLoadWithoutGesture(page, LOAD_TIMEOUT_MS);
    const faded = (body) =>
      page.waitForFunction(
        (sel) => document.querySelector(`${sel} #ride-fade:not(.shut)`),
        {timeout: 30000},
        body
      );
    await faded(`body.riding[data-ride="${ride}"]`).catch(() => {
      throw new Error(`never got to the ${ride}`);
    });
    await new Promise((r) => setTimeout(r, 1500));
    const menu = () =>
      page.$eval('#pause-overlay', (el) => el.style.display === 'flex');
    for (const paused of [true, false]) {
      await page.keyboard.press('Escape');
      await new Promise((r) => setTimeout(r, 400));
      if ((await menu()) !== paused) {
        failPage(tag, `Escape did not ${paused ? 'pause' : 'go on'}`);
      }
    }
    const riding = `body.riding[data-ride="${ride}"]`;
    if (!(await page.$(riding))) failPage(tag, `pausing left the ${ride}`);
    await page.$$eval('.photo-close', (all) =>
      all.find((el) => el.getClientRects().length).click()
    );
    await faded('body:not(.riding)').catch(() => {
      throw new Error(`✕ did not leave the ${ride}`);
    });
    await new Promise((r) => setTimeout(r, 500));
    await checkGlErrors(page, tag);
    console.log(`  ${ride}: there and back ok`);
    await closePage();
    return;
  }

  if (presetSwitch) {
    await waitForLoadWithoutGesture(page, LOAD_TIMEOUT_MS);
    await new Promise((r) => setTimeout(r, 500));
    const beforeSwitch = await page.evaluate(() => {
      const gl = [...document.querySelectorAll('canvas')]
        .map((c) => c.getContext('webgl2'))
        .find(Boolean);
      if (gl) {
        while (gl.getError() !== 0) {
          // Drain any prior GL error before testing the preset switch.
        }
      }
      return {
        workers: window.__smokeWorkerMessages,
        search: window.location.search,
      };
    });
    if (beforeSwitch.search.includes('objects=none')) {
      failPage(tag, `low preset polluted URL (${beforeSwitch.search})`);
    }
    await page.keyboard.press('Escape');
    await new Promise((r) => setTimeout(r, 300));
    await page.click('.pause-tab[data-tab="settings"]');
    await page.click('#graphics-preset-group [data-preset="mid"]');
    await new Promise((r) => setTimeout(r, 500));
    await page.click('#resume-btn');
    await new Promise((r) => setTimeout(r, 2500));
    const afterSwitch = await page.evaluate(() => {
      const gl = [...document.querySelectorAll('canvas')]
        .map((c) => c.getContext('webgl2'))
        .find(Boolean);
      return {
        glErr: gl ? gl.getError() : -1,
        workers: window.__smokeWorkerMessages,
        preset: localStorage.getItem('chill_flight_graphics_preset'),
      };
    });
    if (afterSwitch.glErr !== 0) {
      failPage(
        tag,
        `WebGL error ${afterSwitch.glErr} after switching low -> mid`
      );
    }
    if (afterSwitch.preset !== 'mid') {
      failPage(tag, `expected preset mid, got ${afterSwitch.preset}`);
    }
    if (!(afterSwitch.workers > beforeSwitch.workers)) {
      failPage(tag, 'switching low -> mid did not rebuild terrain chunks');
    }
    await page.evaluate(() => {
      localStorage.removeItem('chill_flight_graphics_preset');
      localStorage.removeItem('chill_flight_graphics_preset_manual');
    });
    await closePage();
    console.log(
      `  preset switch low -> mid: gl ok, rebuilt (${beforeSwitch.workers} -> ${afterSwitch.workers} worker replies)`
    );
    return;
  }

  if (!fly) {
    if (waitForLoad) {
      await waitForLoadWithoutGesture(page, LOAD_TIMEOUT_MS);
    }
    await new Promise((r) => setTimeout(r, DEBUG_PAGE_MS));
    if (path === 'debug/debug-models.html') {
      const check = await page.evaluate(async () => {
        const btns = [...document.querySelectorAll('#sidebar .model-btn')];
        const missing = [];
        for (const btn of btns) {
          btn.click();
          if (!window.currentModel) {
            missing.push(btn.textContent.trim());
          }
          await new Promise((r) => requestAnimationFrame(r));
        }
        window.viewModel('mushroom');
        const stalkMesh = window.currentModel?.children?.[0];
        const pos = stalkMesh?.geometry?.attributes?.position;
        const nrm = stalkMesh?.geometry?.attributes?.normal;
        let downwardGillVerts = 0;
        let upwardGillVerts = 0;
        if (pos && nrm) {
          for (let i = 0; i < pos.count; i++) {
            const r = Math.hypot(pos.getX(i), pos.getZ(i));
            const y = pos.getY(i);
            if (r > 2.5 && y > 10.8 && y < 12.1) {
              if (nrm.getY(i) < -0.8) downwardGillVerts++;
              else if (nrm.getY(i) > 0) upwardGillVerts++;
            }
          }
        }
        return {
          canvases: document.querySelectorAll('canvas').length,
          sidebarW: document.getElementById('sidebar')?.offsetWidth || 0,
          viewerW: document.getElementById('viewer')?.offsetWidth || 0,
          hasModel: !!window.currentModel,
          modelCount: btns.length,
          missing,
          downwardGillVerts,
          upwardGillVerts,
        };
      });
      if (
        check.canvases !== 1 ||
        check.sidebarW < 250 ||
        check.viewerW < 600 ||
        !check.hasModel ||
        check.modelCount < 90 ||
        check.missing.length > 0 ||
        check.downwardGillVerts < 48 ||
        check.upwardGillVerts > 0
      ) {
        failPage(
          tag,
          `unexpected model viewer layout or missing models: ${JSON.stringify(check)}`
        );
      } else {
        console.log(`  debug-models: rendered ${check.modelCount} models ok`);
      }
    }
    await checkGlErrors(page, tag);
    await closePage();
    return;
  }

  // Wait for the loading screen to dismiss so flight begins.
  try {
    await waitForLoadWithoutGesture(page, LOAD_TIMEOUT_MS);
  } catch (err) {
    errors.push(`[${tag}] loading screen did not dismiss: ${err.message}`);
  }
  await new Promise((r) => setTimeout(r, FLIGHT_MS));

  const state = await page.evaluate(() => ({
    workerMessages: window.__smokeWorkerMessages,
    canvas: !!document.querySelector('canvas'),
    paused:
      getComputedStyle(document.getElementById('pause-overlay')).display !==
      'none',
  }));
  if (!state.canvas) {
    errors.push(`[${tag}] no <canvas> found: renderer never started`);
  }
  if (state.paused) errors.push(`[${tag}] still paused after loading`);
  if (!state.workerMessages) {
    errors.push(`[${tag}] terrain workers never replied`);
  }
  console.log(`  terrain worker replies: ${state.workerMessages}`);
  await exerciseControls(page, tag, () => {
    debugTurnedOn = true;
  });
  await checkGlErrors(page, tag);
  await closePage();
}

// Drive the game through the keyboard and check its effects through the DOM
// (HUD and debug panel), so this keeps working however the code is organized.
async function exerciseControls(page, tag, onDebugEnabled) {
  const errorsBefore = errors.length;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const fail = (msg) => errors.push(`[${tag}] ${msg}`);
  const readDebug = () =>
    page.evaluate(() => {
      const text = (id) => document.getElementById(id)?.textContent || '';
      const [x, y, z] = (text('debug-position').match(/-?\d+/g) || []).map(
        Number
      );
      const cam = text('debug-camera');
      const heading = parseFloat(cam.match(/@\s*(-?\d+)/)?.[1]);
      const camMode = cam.split('·')[0]?.trim() || '';
      const target = parseFloat(text('debug-vehicle').split('·')[1]);
      return {x, y, z, target, heading, camMode};
    });
  const hold = async (key, ms) => {
    await page.keyboard.down(key);
    await wait(ms);
    await page.keyboard.up(key);
  };
  const shifted = async (key) => {
    await page.keyboard.down('Shift');
    await page.keyboard.press(key);
    await page.keyboard.up('Shift');
  };
  const isPaused = () => isVisible('#pause-overlay');
  const isVisible = (sel) =>
    page.evaluate((s) => {
      const el = document.querySelector(s);
      if (!el) return false;
      const cs = getComputedStyle(el);
      return (
        cs.display !== 'none' &&
        cs.visibility !== 'hidden' &&
        !el.classList.contains('hidden') &&
        el.getClientRects().length > 0
      );
    }, sel);
  const clickAndCheck = async (sel, target, expectVisible, what) => {
    await page.click(sel).catch((err) => fail(`${what}: ${err.message}`));
    await wait(800);
    if ((await isVisible(target)) !== expectVisible) fail(`${what} failed`);
  };

  // Headless frame rates vary, so poll the debug readouts for a few seconds
  // instead of reading them once after a fixed delay.
  const readUntil = async (check, timeoutMs = 10000) => {
    const end = Date.now() + timeoutMs;
    let s = await readDebug();
    while (!check(s) && Date.now() < end) {
      await wait(250);
      s = await readDebug();
    }
    return s;
  };

  // Debug panel (Shift+D) exposes live flight values in the DOM and enables ?debug=true.
  onDebugEnabled?.();
  await shifted('D');
  const a = await readUntil(
    (s) => Number.isFinite(s.x) && Number.isFinite(s.z),
    20000
  );
  const b = await readUntil((s) => Math.hypot(s.x - a.x, s.z - a.z) > 1, 15000);
  if (!(Math.hypot(b.x - a.x, b.z - a.z) > 1)) {
    fail(`plane is not moving (${JSON.stringify(a)} -> ${JSON.stringify(b)})`);
  }

  // Controls are ignored during the intro camera transition, and under
  // software WebGL (~4s/frame) banking from wings-level takes 3-4 frames
  // before the smoothed follow-camera yaw crosses 1 degree.
  await page.keyboard.down('Shift'); // Shift+Up: throttle up
  await page.keyboard.down('ArrowUp');
  const c = await readUntil((s) => s.target > b.target, 15000);
  await page.keyboard.up('ArrowUp');
  await page.keyboard.up('Shift');
  if (!(c.target > b.target)) {
    fail(`throttle up did not raise target speed (${b.target} -> ${c.target})`);
  }

  await page.keyboard.down('ArrowLeft'); // bank left
  const d = await readUntil((s) => s.heading !== c.heading, 25000);
  await page.keyboard.up('ArrowLeft');
  if (d.heading === c.heading) fail(`steering did not change heading`);

  const cameraMoved = (s) => Boolean(s.camMode && s.camMode !== d.camMode);
  await page.keyboard.press('c'); // camera mode
  const e = await readUntil(cameraMoved, 10000);
  if (!cameraMoved(e)) {
    fail(`camera toggle did not move the camera relative to the plane`);
  }

  // Toggles without a simple DOM readout: these just need to not throw.
  for (const key of ['g', 'v', 'l']) {
    await page.keyboard.press(key);
    await wait(700);
  }
  await shifted('S'); // shooting star
  await shifted('U'); // rainbow
  await wait(1500);

  const minimapBefore = await isVisible('#minimap-container');
  await shifted('M');
  await wait(800);
  if ((await isVisible('#minimap-container')) === minimapBefore) {
    fail('Shift+M did not toggle the minimap');
  }

  // M opens the full map mid-flight (pausing), and closes it back to flight
  await page.keyboard.press('m');
  await wait(800);
  if (!(await isVisible('#fullscreen-map-overlay'))) {
    fail('m did not open the fullscreen map');
  }
  if (!(await isPaused())) fail('the map opened mid-flight did not pause');
  await page.keyboard.press('m');
  await wait(800);
  if (await isVisible('#fullscreen-map-overlay')) {
    fail('m did not close the fullscreen map');
  }
  if (await isPaused()) fail('closing the map did not return to flight');

  // A tap a few pixels from an airport's pin picks the airport: the panel
  // names it and who's there. Start a barrel roll first so warping mid-roll
  // also verifies movePlane resets active rollExit/maneuver state.
  await page.keyboard.press('ArrowLeft');
  await wait(60);
  await page.keyboard.press('ArrowLeft');
  await wait(60);
  await hold('ArrowLeft', 300);
  const vp = page.viewport() || {width: 1280, height: 720};
  await page.keyboard.press('m');
  await wait(800);
  const meadow = ChillFlightLogic.AIRPORTS.find(
    (a) => a.name === 'Meadow Field'
  );
  const view = await page.evaluate(() => {
    const q = new URLSearchParams(location.search);
    const coord = (v) => (parseFloat(v) || 0) * (/[SW]$/.test(v) ? -1 : 1);
    return {
      x: coord(q.get('mapLon') || '0') * 5000,
      z: -coord(q.get('mapLat') || '0') * 5000,
      radius: 7500 / parseFloat(q.get('mapZoom') || '1'),
    };
  });
  const unitsPerPixel = (view.radius * 2) / Math.min(vp.width, vp.height);
  await page.mouse.click(
    vp.width / 2 + (meadow.x - view.x) / unitsPerPixel + 6,
    vp.height / 2 + (meadow.z - view.z) / unitsPerPixel + 4
  );
  await wait(300);
  const picked = await page.evaluate(() => ({
    name: document.getElementById('fullscreen-map-warp-name')?.textContent,
    people: document.getElementById('fullscreen-map-warp-people')?.textContent,
  }));
  if (picked.name !== 'Meadow Field') {
    fail(`a tap by Meadow Field picked "${picked.name}"`);
  }
  if (!/ here$/.test(picked.people || '')) {
    fail(`Meadow Field's panel didn't say who's there ("${picked.people}")`);
  }
  // Warping there arrives on final approach: lined up with Meadow's runway
  // (which runs east), slowed to 61 knots (90 units/s)
  await page
    .click('#fullscreen-map-warp-btn')
    .catch((err) => fail(`warp to Meadow Field: ${err.message}`));
  // The readout only updates on a frame, and arriving in a new part of the
  // world builds its terrain, which can stall frames for a few seconds on a
  // busy machine, so allow a generous deadline
  let readout = {};
  for (let i = 0; i < 48; i++) {
    await wait(250);
    readout = await page.evaluate(() => ({
      heading: document.getElementById('cockpit-dir')?.textContent,
      speed: document.getElementById('cockpit-spd')?.textContent,
    }));
    if (readout.heading === 'E' && readout.speed === '61 KTS') break;
  }
  if (readout.heading !== 'E' || readout.speed !== '61 KTS') {
    fail(
      `warping to Meadow Field didn't line up for landing (${readout.heading}, ${readout.speed})`
    );
  }

  // Pick a spot on the map and set it as the waypoint: back to flight, with
  // the marker showing the way; then clear it from the map
  await page.keyboard.press('m');
  await wait(800);
  await page.mouse.click(vp.width / 2 + 200, vp.height / 2 - 120);
  await wait(300);
  await page
    .click('#fullscreen-map-waypoint-btn')
    .catch((err) => fail(`set waypoint: ${err.message}`));
  await wait(800);
  if (await isVisible('#fullscreen-map-overlay')) {
    fail('Set waypoint did not close the map');
  }
  if (await isPaused()) fail('Set waypoint did not return to flight');
  // The marker updates on the next frame, which can be slow under software
  // WebGL, so give it a few seconds
  const markerIs = async (shown) => {
    for (let i = 0; i < 12; i++) {
      if ((await isVisible('#waypoint-indicator')) === shown) return true;
      await wait(250);
    }
    return false;
  };
  if (!(await markerIs(true))) fail('the waypoint marker did not appear');
  await page.keyboard.press('m');
  await wait(800);
  await page
    .click('#fullscreen-map-waypoint-btn')
    .catch((err) => fail(`clear waypoint: ${err.message}`));
  await wait(300);
  if (await isVisible('#fullscreen-map-warp')) {
    fail('Clear waypoint left its panel on the map');
  }
  await page.keyboard.press('m');
  await wait(800);
  if (!(await markerIs(false))) {
    fail('Clear waypoint did not remove the marker');
  }

  await page.keyboard.press('Escape');
  await wait(500);
  if (!(await isPaused())) fail('Escape did not pause the game');
  if (!(await isVisible('#plane-stats'))) {
    fail('plane stats should be visible for airplane');
  }
  await page.click('.scheme-btn[data-plane="buggy"]');
  await wait(200);
  if (!(await isVisible('#plane-stats'))) {
    fail('vehicle stats should be visible for buggy');
  }
  const buggyStats = await page.evaluate(() => {
    const el = document.getElementById('plane-stats');
    return {
      speed: el
        ?.querySelector('[data-stat="speed"]')
        ?.style.getPropertyValue('--v'),
      agility: el
        ?.querySelector('[data-stat="agility"]')
        ?.style.getPropertyValue('--v'),
      hasFloat: !!el?.querySelector('[data-stat="float"]'),
      unit: document.getElementById('throttle-unit')?.textContent,
    };
  });
  if (
    buggyStats.speed !== '0.273' ||
    buggyStats.agility !== '0.769' ||
    buggyStats.hasFloat ||
    buggyStats.unit !== 'KM/H'
  ) {
    fail(`buggy stats mismatch: ${JSON.stringify(buggyStats)}`);
  }
  await page.click('.scheme-btn[data-plane="biplane"]');
  await wait(200);
  const biplaneStats = await page.evaluate(() => {
    const el = document.getElementById('plane-stats');
    return {
      speed: el
        ?.querySelector('[data-stat="speed"]')
        ?.style.getPropertyValue('--v'),
      agility: el
        ?.querySelector('[data-stat="agility"]')
        ?.style.getPropertyValue('--v'),
      unit: document.getElementById('throttle-unit')?.textContent,
    };
  });
  if (
    biplaneStats.speed !== '0.255' ||
    biplaneStats.agility !== '1.000' ||
    biplaneStats.unit !== 'KTS'
  ) {
    fail(`biplane stats mismatch: ${JSON.stringify(biplaneStats)}`);
  }

  // Settings: Music mode is hidden, and Mouse steering comes after Invert y
  // axis. It starts off on desktop: the cursor doesn't
  // steer, but the scroll wheel still works the throttle.
  await page.click('.pause-tab[data-tab="settings"]');
  await wait(200);
  const settingsLayout = await page.evaluate(() => {
    const visible = (el) => {
      if (!el) return false;
      const cs = getComputedStyle(el);
      return (
        cs.display !== 'none' &&
        cs.visibility !== 'hidden' &&
        el.getClientRects().length > 0
      );
    };
    const musicRow = document
      .getElementById('music-mode-select')
      ?.closest('.pause-row');
    const visibleIds = [
      ...document.querySelectorAll(
        '.pause-panel[data-panel="settings"] label.pause-row input'
      ),
    ]
      .filter((inp) => visible(inp.closest('.pause-row')))
      .map((inp) => inp.id);
    return {
      musicModeVisible: visible(musicRow),
      visibleSwitchIds: visibleIds,
    };
  });
  if (settingsLayout.musicModeVisible) {
    fail('Music mode row should be hidden in Settings');
  }
  if (
    settingsLayout.visibleSwitchIds.join(',') !==
    'invert-y-input,disable-mouse-input,racing-help-input'
  ) {
    fail(
      `unexpected Settings switch order: ${settingsLayout.visibleSwitchIds.join(',')}`
    );
  }
  const mouseSteeringOn = await page.evaluate(
    () => document.getElementById('disable-mouse-input')?.checked
  );
  if (mouseSteeringOn !== false) {
    fail('Mouse steering should start off on desktop');
  }
  const racingHelpOn = await page.evaluate(
    () => document.getElementById('racing-help-input')?.checked
  );
  if (racingHelpOn !== true) {
    fail('Racing help should start on by default');
  }
  await page.click('#resume-btn');
  const waitFrames = (n) =>
    page.evaluate(
      (count) =>
        new Promise((resolve) => {
          let left = count;
          const tick = () => {
            if (--left <= 0) resolve();
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
      n
    );
  await Promise.all([wait(500), waitFrames(5)]);
  const readMouseCheck = () =>
    page.evaluate(() => {
      const m = document
        .getElementById('debug-camera')
        ?.textContent?.match(/@\s*(-?\d+)/);
      return {
        throttleKts: document.getElementById('throttle-kts')?.textContent,
        heading: m ? Number(m[1]) : NaN,
      };
    });
  const beforeBlockedMouse = await readMouseCheck();
  // Move cursor horizontally over the canvas (outside #debug-menu) and scroll wheel
  await page.mouse.move(vp.width * 0.85, vp.height * 0.5);
  await page.mouse.wheel({deltaY: -300});
  await Promise.all([wait(500), waitFrames(2)]);
  const afterBlockedMouse = await readMouseCheck();
  if (afterBlockedMouse.throttleKts === beforeBlockedMouse.throttleKts) {
    fail(
      `scroll wheel didn't change throttle with Mouse steering off (${beforeBlockedMouse.throttleKts})`
    );
  }
  if (
    !Number.isFinite(beforeBlockedMouse.heading) ||
    !Number.isFinite(afterBlockedMouse.heading) ||
    Math.abs(afterBlockedMouse.heading - beforeBlockedMouse.heading) > 2
  ) {
    fail(
      `mouse move steered plane with Mouse steering off (${beforeBlockedMouse.heading} -> ${afterBlockedMouse.heading})`
    );
  }
  await page.keyboard.press('Escape');
  await wait(300);
  await page.click('.pause-tab[data-tab="settings"]');
  await wait(150);
  await page.click('.pause-tab[data-tab="flight"]');
  await wait(200);

  await clickAndCheck(
    '#achievements-btn',
    '#achievements-overlay',
    true,
    'open achievements'
  );
  await clickAndCheck(
    '#achievements-close-btn',
    '#achievements-overlay',
    false,
    'close achievements'
  );
  // The Journal's People tab
  await page.click('#achievements-btn');
  await wait(200);
  await clickAndCheck(
    '#journal-tabs [data-tab="people"]',
    '#people-grid',
    true,
    'show the People tab'
  );
  await clickAndCheck(
    '#achievements-close-btn',
    '#achievements-overlay',
    false,
    'close the Journal'
  );
  // Activities: a train ride, a ferry ride and back to where you were
  await clickAndCheck(
    '#activities-btn',
    '#activities-overlay',
    true,
    'open Activities'
  );
  const placeNow = () =>
    page.evaluate(async () => {
      // (the module the page already has, as Vite serves it: a production
      // build has no modules of its own to ask)
      const url = performance
        .getEntriesByType('resource')
        .find((e) => new URL(e.name).pathname === '/airplane.js')?.name;
      if (!url) return null;
      const {planeGroup} = await import(url);
      const {x, z} = planeGroup.position;
      return {x, z, riding: document.body.classList.contains('riding')};
    });
  const setOutFrom = await placeNow();
  const aboard = (ride) =>
    page.waitForFunction(
      (sel) => document.querySelector(`${sel} #ride-fade:not(.shut)`),
      {timeout: 20000},
      ride ? `body[data-ride="${ride}"]` : 'body:not(.riding)'
    );
  await page.click('.activity[data-activity="train"]');
  await aboard('train');
  // Straight on to the ferry, by the pause menu
  await page.keyboard.press('Escape');
  await wait(300);
  if (!(await isPaused())) fail('Escape did not pause the train ride');
  await page.click('#activities-btn');
  await page.click('.activity[data-activity="ferry"]');
  await aboard('ferry');
  await page.$$eval('.photo-close', (all) =>
    all.find((el) => el.getClientRects().length).click()
  );
  await aboard(null);
  const cameBackTo = await placeNow();
  const strayed = setOutFrom
    ? Math.hypot(cameBackTo.x - setOutFrom.x, cameBackTo.z - setOutFrom.z)
    : 0;
  if (strayed > 1500) {
    fail(`the rides ended ${strayed.toFixed(0)} units from its start`);
  }
  await page.keyboard.press('Escape');
  await wait(300);
  if (!(await isPaused())) fail('Escape did not pause after the rides');
  // Together -> Fly with bots supports choosing 1..3 bots and changing mid-flight
  await page.click('#fly-tab');
  await wait(200);
  const defaultBots = await page.$eval(
    '#fly-solo-bot-count .scheme-btn.active',
    (el) => el.dataset.bots
  );
  if (defaultBots !== '3') {
    fail(`expected default bot count 3, got "${defaultBots}"`);
  }
  await page.click('#fly-solo-bot-count [data-bots="1"]');
  await page.click('#fly-bots-btn');
  await wait(500);
  // Fly with bots stays in the menu on the new room (#192)
  if (!(await isPaused())) fail('Fly with bots left the menu');
  const chipAfterOne = await page.$$eval(
    '#room-chip-dots > span',
    (els) => els.length
  );
  if (chipAfterOne !== 2) {
    fail(`expected 2 planes in room chip with 1 bot, got ${chipAfterOne}`);
  }
  if (await page.$eval('#fly-games-block', (el) => el.hidden)) {
    fail('games not shown under the list in a flight with bots');
  }
  const oneBotState = await page.evaluate(() => ({
    bots: document.querySelectorAll('#fly-players > .fly-player').length,
    localRowVisible: !document.getElementById('fly-local-bots-row')?.hidden,
    onlineRowHidden: !!document.getElementById('fly-bots-row')?.hidden,
    active: document.querySelector('#fly-room-bot-count .scheme-btn.active')
      ?.dataset.bots,
  }));
  if (
    oneBotState.bots !== 1 ||
    !oneBotState.localRowVisible ||
    !oneBotState.onlineRowHidden ||
    oneBotState.active !== '1'
  ) {
    fail(`unexpected 1-bot room state: ${JSON.stringify(oneBotState)}`);
  }
  await page.click('#fly-room-bot-count [data-bots="2"]');
  await wait(200);
  const twoBotCount = await page.$$eval(
    '#fly-players > .fly-player',
    (els) => els.length
  );
  if (twoBotCount !== 2) {
    fail(`switching to 2 bots yielded ${twoBotCount} bot rows`);
  }
  await page.click('#fly-leave-btn');
  await wait(200);
  await page.click('#fly-solo-bot-count [data-bots="3"]');
  await page.click('.pause-tab[data-tab="flight"]');
  await wait(200);

  await page
    .click('#resume-btn')
    .catch((err) => fail(`resume: ${err.message}`));
  await wait(800);
  if (await isPaused()) fail('resume button did not unpause the game');

  await page.keyboard.press('Escape');
  await wait(300);
  await clickAndCheck(
    '#pause-map-btn',
    '#fullscreen-map-overlay',
    true,
    'open map from pause menu'
  );
  await clickAndCheck(
    '#fullscreen-map-resume-btn',
    '#fullscreen-map-overlay',
    false,
    'resume from pause-opened map'
  );
  if (await isPaused()) {
    fail("the pause-opened map's Resume did not unpause the game");
  }

  // The quick menu opens the map (pausing), and its Resume goes back to flying
  await page
    .click('#mobile-menu-trigger')
    .catch((err) => fail(`quick menu: ${err.message}`));
  await wait(500);
  await clickAndCheck(
    '#mobile-map-btn',
    '#fullscreen-map-overlay',
    true,
    'open map from the quick menu'
  );
  if (!(await isPaused())) fail('the map did not pause the game');
  await clickAndCheck(
    '#fullscreen-map-resume-btn',
    '#fullscreen-map-overlay',
    false,
    'resume from the map'
  );
  if (await isPaused()) fail("the map's Resume did not unpause the game");
  if (errors.length === errorsBefore) {
    console.log(
      '  controls: move, throttle, steer, camera, toggles, minimap, pause menu ok'
    );
  }
}

const browser = await launch({
  cleanProfile: true,
  args: [
    ...GL_ARGS,
    // Match real desktop/mobile Chrome so blocked autoplay on load (and
    // gesture-unlocked audio once steering begins) is exercised here too.
    '--autoplay-policy=document-user-activation-required',
  ],
  // Fail instead of hanging if a page stops responding (e.g. a stuck loop).
  protocolTimeout: 60000,
  onCleanup: () => {
    staticServer?.close();
    if (outDir) fs.rmSync(outDir, {recursive: true, force: true});
  },
});

// Each page's budget covers a slow load (LOAD_TIMEOUT_MS) plus its checks
const PAGE_TIMEOUT_MS = LOAD_TIMEOUT_MS + 90000;
const FLY_PAGE_TIMEOUT_MS = LOAD_TIMEOUT_MS + 150000;
try {
  for (const p of PAGES) {
    if (BUILD_MODE && p.devOnly) continue;
    if (QUICK && !p.quick) continue;
    if (RIDES && !p.ride) continue;
    const timeoutMs = p.fly ? FLY_PAGE_TIMEOUT_MS : PAGE_TIMEOUT_MS;
    let timer;
    await Promise.race([
      checkPage(browser, p),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`timed out after ${timeoutMs}ms`)),
          timeoutMs
        );
      }),
    ])
      .catch((err) => errors.push(`[${p.path || 'index.html'}] ${err.message}`))
      .finally(() => clearTimeout(timer));
  }
} finally {
  await browser.close();
  staticServer?.close();
  if (outDir) fs.rmSync(outDir, {recursive: true, force: true});
}

if (errors.length) {
  console.error(`\nSmoke test FAILED with ${errors.length} error(s):`);
  for (const e of [...new Set(errors)]) console.error(`  ${e}`);
  process.exit(1);
}
console.log('Smoke test passed: no JS errors.');
