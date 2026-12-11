// What one globalInstancer.rebuildAll() costs (it runs after every chunk load
// or unload), the render right after it and a plain render, as medians of 12,
// plus how many instanced meshes and instances it uploads.
// Usage: npm run audit:rebuild  env: VIEWS=land PRESET=mid W=844 H=390
// QUERY=... (views in scripts/views.js; GAME_URL points at another dev server)
// CPU timings only: SwiftShader's render times are not a phone's.
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch, openGame} from './dev-browser.js';
import {auditQuery, settleAuditView} from './views.js';

export async function measureRebuild(page) {
  return page.evaluate(async () => {
    const {state} = await window.gameModule('state.js');
    const {scene} = await window.gameModule('scene.js');
    const {renderer, camera, dirLight} = await window.gameModule('sky.js');
    const {renderFrame} = await window.gameModule('outline-pass.js');
    const tc = await window.gameModule('terrain-chunks.js');
    const tg = await window.gameModule('terrain-geometry.js');

    state.isPaused = true;
    try {
      await new Promise((r) => setTimeout(r, 300));
      const gi = tc.globalInstancer;
      const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
      const gl = renderer.getContext();
      const px = new Uint8Array(4);
      const shadowsActive = Boolean(
        dirLight.castShadow && (state.sunLightFactor ?? 1) >= 0.05
      );
      // readPixels waits for the GPU, so the time covers the whole render
      const timedRender = () => {
        if (shadowsActive) renderer.shadowMap.needsUpdate = true;
        const t0 = performance.now();
        renderFrame(scene, camera);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return performance.now() - t0;
      };
      const rebuild = [];
      const afterRebuild = [];
      const plain = [];
      for (let i = 0; i < 12; i++) {
        // Bump _configVersion so both tile-level and per-type signature guards
        // invalidate and force a real full tile + shadow copy and upload.
        gi._configVersion++;
        gi._dirty = true;
        const t0 = performance.now();
        gi.rebuildAll();
        rebuild.push(performance.now() - t0);
        afterRebuild.push(timedRender());
        plain.push(timedRender());
      }
      let meshes = 0;
      let instances = 0;
      let tileInstances = 0;
      let tintedTileInstances = 0;
      let shadowInstances = 0;
      let uploadBytes = 0;
      for (const [, info] of gi.types) {
        for (const [, m] of info.tiles) {
          if (!m.count) continue;
          meshes++;
          instances += m.count;
          tileInstances += m.count;
          uploadBytes += m.count * 64;
          if (info.useColor && m.instanceColor) {
            tintedTileInstances += m.count;
            uploadBytes += m.count * 12;
          }
        }
        if (info.shadowMesh && info.shadowMesh.count) {
          meshes++;
          instances += info.shadowMesh.count;
          shadowInstances += info.shadowMesh.count;
          uploadBytes += info.shadowMesh.count * 64;
        }
      }
      let chunks = 0;
      let typesPerChunk = 0;
      tg.chunks.forEach((c) => {
        const d = c.userData?.instanceData;
        if (!d) return;
        chunks++;
        typesPerChunk += Object.keys(d).length;
      });
      const round = (x, d = 1) => Number(x.toFixed(d));
      return {
        rebuildMs: round(median(rebuild)),
        renderAfterRebuildMs: round(median(afterRebuild)),
        renderMs: round(median(plain)),
        meshes,
        instances,
        tileInstances,
        tintedTileInstances,
        shadowInstances,
        uploadMB: round(uploadBytes / 1e6, 2),
        uploadColorMB: round((tintedTileInstances * 12) / 1e6, 2),
        chunks: tg.chunks.size,
        avgTypesPerChunk: chunks ? round(typesPerChunk / chunks) : 0,
      };
    } finally {
      state.isPaused = false;
    }
  });
}

const isMain =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const names = (process.env.VIEWS || 'land').split(',');
  const preset = process.env.PRESET || 'mid';
  const W = +(process.env.W || 844);
  const H = +(process.env.H || 390);
  const extra = process.env.QUERY || '';

  const browser = await launch();
  try {
    const out = {};
    for (const name of names) {
      const page = await openGame(browser, auditQuery(name, {preset, extra}), {
        width: W,
        height: H,
        scale: 1,
        settleMs: 2000,
      });
      try {
        await settleAuditView(page);
        out[name] = await measureRebuild(page);
      } finally {
        await page.close();
      }
    }
    console.log(JSON.stringify(out, null, 2));
  } finally {
    await browser.close();
  }
}
