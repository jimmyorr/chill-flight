// Daily performance log (run by .github/workflows/perf-track.yml). Measures a
// few fixed views and appends the numbers to a log, flagging big jumps from
// the previous entry. Counts only, never frame rates: CI has no GPU, so
// timings there say nothing about a phone, but these numbers repeat exactly
// for the same code:
//   calls, tris         main pass draw calls and triangles
//   shadowCalls/Tris    shadow pass
//   programs            shader programs compiled for the view
//   lateCompiles        of those, compiled after the loading screen (a hitch
//                       the first time the player sees that view)
//   instances           instances re-uploaded on every chunk load or unload
//                       (globalInstancer.rebuildAll: a big cause of stutter)
//   takeoff             shapes sent to the graphics chip in the first frames of
//                       a flight, rather than while loading (a stutter)
//   heapMB              JS heap after a forced garbage collection
// Usage: node scripts/perf-track.js --log <dir>   (dev server on 5173)
//   <dir>/perf-log.jsonl  one line per run, appended
//   <dir>/README.md       latest numbers and history, rewritten
//   <dir>/alert.md        written only when something jumped
// env: VIEWS=land,forest PRESET=mid W=844 H=390
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {launch, openGame} from './dev-browser.js';
import {auditQuery, settleAuditView} from './views.js';
import {measureRender} from './render-audit.js';

const DEFAULT_VIEWS = ['land', 'forest', 'swamp', 'sunset'];
const TAKEOFF_FRAMES = 25;
const TAKEOFF_LIMIT = 20; // that many more than last time
// Rise over the previous entry that counts as a jump
const LIMITS = {
  calls: 0.1,
  tris: 0.1,
  shadowCalls: 0.15,
  shadowTris: 0.15,
  reflCalls: 0.15,
  reflTris: 0.15,
  instances: 0.1,
  heapMB: 0.15,
  lateCompiles: 0, // any new one
};
const METRICS = [
  'calls',
  'tris',
  'shadowCalls',
  'shadowTris',
  'reflCalls',
  'reflTris',
  'instances',
  'lateCompiles',
  'programs',
  'heapMB',
];

const logArg = process.argv.indexOf('--log');
const logDir = logArg > 0 ? process.argv[logArg + 1] : 'perf-log';
const views = process.env.VIEWS ? process.env.VIEWS.split(',') : DEFAULT_VIEWS;
const preset = process.env.PRESET || 'mid';
const W = +(process.env.W || 844);
const H = +(process.env.H || 390);

const git = (...args) => execFileSync('git', args, {encoding: 'utf8'}).trim();

async function measureView(browser, name) {
  const t0 = Date.now();
  const page = await openGame(browser, auditQuery(name, {preset}), {
    width: W,
    height: H,
    scale: 1,
    settleMs: 2000,
  });
  const programs = () =>
    page.evaluate(async () => {
      const {renderer} = await window.gameModule('sky.js');
      return renderer.info.programs.map((p) => p.cacheKey);
    });
  const programsAtStart = new Set(await programs());
  await settleAuditView(page);
  const r = await measureRender(page);
  const programsNow = await programs();
  // What identifies each late one: its defines and its material's own key
  const lateShaders = programsNow
    .filter((key) => !programsAtStart.has(key))
    .map((key) => key.replace(/\s+/g, ' '))
    .map((key) => `${key.slice(0, 80)} ... ${key.slice(-160)}`);
  for (const key of lateShaders)
    console.error(`late shader in ${name}: ${key}`);
  const instances = await page.evaluate(async () => {
    const tc = await window.gameModule('terrain-chunks.js');
    let n = 0;
    for (const [, info] of tc.globalInstancer.types) {
      for (const [, m] of info.tiles) n += m.count;
      if (info.shadowMesh) n += info.shadowMesh.count;
    }
    return n;
  });
  const cdp = await page.createCDPSession();
  await cdp.send('HeapProfiler.collectGarbage');
  const {usedSize} = await cdp.send('Runtime.getHeapUsage');
  await cdp.detach();
  // Main pass triangles per category, to see what moved
  const byCat = {};
  for (const [k, v] of Object.entries(r.cats)) {
    const [pass, cat] = k.split('|');
    if (pass === 'main') byCat[cat] = v.tris;
  }
  if (page.errors.length) console.error(name, page.errors.slice(0, 3));
  await page.close();
  console.error(`done ${name} in ${Math.round((Date.now() - t0) / 1000)} s`);
  return {
    calls: r.tot.main.calls,
    tris: r.tot.main.tris,
    shadowCalls: r.tot.shadow.calls,
    shadowTris: r.tot.shadow.tris,
    reflCalls: r.tot.reflection?.calls ?? 0,
    reflTris: r.tot.reflection?.tris ?? 0,
    instances,
    programs: programsNow.length,
    lateCompiles: lateShaders.length,
    heapMB: Math.round(usedSize / 1e5) / 10,
    chunks: r.chunks,
    byCat,
  };
}

// The shapes a flight's first frames send to the graphics chip: whatever the
// loading screen's warm-up (game-ui.js) missed
async function measureTakeoff(browser) {
  const page = await openGame(
    browser,
    `start=1&autopilot=1&hints=0&seed=20260928&weather=clear&clouds=0.2&tod=0.52&timeSpeed=0&xmas=off&preset=${preset}`,
    {width: W, height: H, scale: 1, waitForReady: false}
  );
  const shapes = await page.evaluate(async (frames) => {
    const {state} = await window.gameModule('state.js');
    const {renderer} = await window.gameModule('sky.js');
    while (state.isPaused || !state.warmUpMs)
      await new Promise((done) => setTimeout(done, 5));
    for (let i = 0; i < frames; i++)
      await new Promise((done) => requestAnimationFrame(done));
    return renderer.info.memory.geometries - state.warmUpMs.shapes;
  }, TAKEOFF_FRAMES);
  await page.close();
  return shapes;
}

const logFile = path.join(logDir, 'perf-log.jsonl');
fs.mkdirSync(logDir, {recursive: true});
const history = fs.existsSync(logFile)
  ? fs
      .readFileSync(logFile, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l))
  : [];
const prev = history[history.length - 1];

const browser = await launch({cleanProfile: true});
const entry = {
  date: new Date().toISOString().slice(0, 10),
  commit: git('rev-parse', '--short', 'HEAD'),
  subject: git('log', '-1', '--format=%s'),
  preset,
  views: {},
};
for (const name of views) entry.views[name] = await measureView(browser, name);
entry.takeoff = await measureTakeoff(browser);
await browser.close();

// Compare with the previous entry
const pct = (a, b) => (b ? (a - b) / b : a ? Infinity : 0);
const fmtPct = (x) =>
  x === Infinity ? 'new' : `${x > 0 ? '+' : ''}${(x * 100).toFixed(1)}%`;
const jumps = [];
for (const [name, v] of Object.entries(entry.views)) {
  const p = prev?.views?.[name];
  if (!p) continue;
  for (const [m, limit] of Object.entries(LIMITS)) {
    if (p[m] === undefined) continue;
    const rise = m === 'lateCompiles' ? v[m] - p[m] : pct(v[m], p[m]);
    if (rise > limit) {
      // Categories whose triangles grew the most
      const movers = Object.entries(v.byCat)
        .map(([c, t]) => [c, t - (p.byCat?.[c] || 0)])
        .filter(([, d]) => d > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([c, d]) => `${c} +${d.toLocaleString('en-US')}`)
        .join(', ');
      jumps.push({name, m, from: p[m], to: v[m], rise, movers});
    }
  }
}

if (entry.takeoff - (prev?.takeoff ?? Infinity) > TAKEOFF_LIMIT) {
  jumps.push({
    name: 'takeoff',
    m: 'shapes sent',
    from: prev.takeoff,
    to: entry.takeoff,
    rise: pct(entry.takeoff, prev.takeoff),
    movers: '',
  });
}

fs.appendFileSync(logFile, JSON.stringify(entry) + '\n');
history.push(entry);

// README: latest numbers against the previous entry, then the history
const num = (x) => x.toLocaleString('en-US');
let md = `# Performance log\n\nDaily counts from \`scripts/perf-track.js\` on main, preset ${preset}, ${W}x${H}, seed pinned. Counts, not frame rates: the runner has no GPU.\n\n`;
md += `## Latest: ${entry.date}, ${entry.commit} ${entry.subject}\n\n`;
md += `| View | ${METRICS.join(' | ')} |\n|${'---|'.repeat(METRICS.length + 1)}\n`;
for (const [name, v] of Object.entries(entry.views)) {
  const p = prev?.views?.[name];
  const cells = METRICS.map((m) => {
    const d =
      p && p[m] !== undefined && p[m] !== v[m]
        ? ` (${fmtPct(pct(v[m], p[m]))})`
        : '';
    return num(v[m]) + d;
  });
  md += `| ${name} | ${cells.join(' | ')} |\n`;
}
md += `\nShapes sent to the graphics chip in the first ${TAKEOFF_FRAMES} frames after takeoff: ${entry.takeoff}${prev?.takeoff === undefined ? '' : ` (was ${prev.takeoff})`}\n`;
md += `\n## History (main pass triangles / draw calls / heap MB per view)\n\n`;
md += `| Date | Commit | ${views.join(' | ')} |\n|${'---|'.repeat(views.length + 2)}\n`;
for (const e of [...history].reverse()) {
  const cells = views.map((n) => {
    const v = e.views[n];
    return v ? `${num(v.tris)} / ${v.calls} / ${v.heapMB}` : '';
  });
  md += `| ${e.date} | ${e.commit} | ${cells.join(' | ')} |\n`;
}
fs.writeFileSync(path.join(logDir, 'README.md'), md);

const alertFile = path.join(logDir, 'alert.md');
fs.rmSync(alertFile, {force: true});
if (jumps.length) {
  let a = `Daily perf check on ${entry.date} (${entry.commit}) found jumps since ${prev.date} (${prev.commit}):\n\n`;
  a += `| View | Metric | Was | Now | Change | Biggest triangle movers |\n|---|---|---|---|---|---|\n`;
  for (const j of jumps)
    a += `| ${j.name} | ${j.m} | ${num(j.from)} | ${num(j.to)} | ${j.m === 'lateCompiles' ? `+${j.to - j.from}` : fmtPct(j.rise)} | ${j.movers} |\n`;
  a += `\nCommits in between: \`git log --oneline ${prev.commit}..${entry.commit}\`\n`;
  fs.writeFileSync(alertFile, a);
}

const summary = md.split('\n## History')[0];
if (process.env.GITHUB_STEP_SUMMARY)
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
console.log(summary);
console.log(jumps.length ? `${jumps.length} jump(s) flagged` : 'No jumps');
