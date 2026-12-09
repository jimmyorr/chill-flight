// Per-category and per-shader triangles and draw calls across all render
// passes (main, shadow, water reflection, cloud shadow, post-process).
// Usage: npm run audit:render [-- --table]  env: PRESET=mid VIEWS=a,b W=844 H=390 QUERY=...
// (views in scripts/views.js; GAME_URL points at another dev server)
import {launch, openGame} from './dev-browser.js';
import {VIEWS, auditQuery, settleAuditView} from './views.js';
import {measureRender} from './render-audit.js';

const names = process.env.VIEWS
  ? process.env.VIEWS.split(',')
  : Object.keys(VIEWS);
const preset = process.env.PRESET || 'mid';
const W = +(process.env.W || 844);
const H = +(process.env.H || 390);
const asTable =
  process.argv.includes('--table') || process.env.FORMAT === 'table';

const browser = await launch();
const out = {};
for (const name of names) {
  const page = await openGame(
    browser,
    auditQuery(name, {preset, extra: process.env.QUERY || ''}),
    {width: W, height: H, scale: 1, settleMs: 2000}
  );
  await settleAuditView(page);
  out[name] = await measureRender(page);
  if (page.errors.length) console.error(name, page.errors.slice(0, 3));
  await page.close();
  console.error('done', name);
}
if (asTable) {
  const fmt = (p) => `${p.calls} / ${p.tris.toLocaleString('en-US')}`;
  const passRows = {};
  for (const [name, r] of Object.entries(out)) {
    const t = r.tot;
    const allCalls = Object.values(t).reduce((a, b) => a + b.calls, 0);
    const allTris = Object.values(t).reduce((a, b) => a + b.tris, 0);
    passRows[name] = {
      total: `${allCalls} / ${allTris.toLocaleString('en-US')}`,
      main: fmt(t.main),
      shadow: fmt(t.shadow),
      reflection: fmt(t.reflection),
      post: fmt(t.post),
      programs: r.programs,
    };
  }
  console.log('\nRender passes (draw calls / triangles):');
  console.table(passRows);
  for (const [name, r] of Object.entries(out)) {
    console.log(`\nTop categories (${name}):`);
    console.table(
      Object.entries(r.cats)
        .sort((a, b) => b[1].tris - a[1].tris)
        .slice(0, 12)
        .map(([k, v]) => ({category: k, calls: v.calls, tris: v.tris}))
    );
  }
} else {
  console.log(JSON.stringify(out));
}
await browser.close();
