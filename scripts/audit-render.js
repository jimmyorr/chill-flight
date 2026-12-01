// Per-category triangles and draw calls, main pass vs shadow pass.
// Usage: npm run audit:render  env: PRESET=mid VIEWS=a,b W=844 H=390 QUERY=...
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
console.log(JSON.stringify(out));
await browser.close();
