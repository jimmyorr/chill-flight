// One paused render of the current view, counted per category and shader:
// draw calls and triangles for the main, shadow, water reflection, cloud
// shadow, and post-process passes. Shared by scripts/audit-render.js and
// scripts/perf-track.js.
export function measureRender(page) {
  return page.evaluate(async () => {
    const {state} = await window.gameModule('state.js');
    const {scene} = await window.gameModule('scene.js');
    const {renderer, camera, dirLight, skyGroup} =
      await window.gameModule('sky.js');
    const {planeGroup} = await window.gameModule('airplane.js');
    const {renderFrame} = await window.gameModule('outline-pass.js');
    const {updateWaterReflection} = await window.gameModule(
      'water-reflection.js'
    );
    const {updateCloudShadows} = await window.gameModule('cloud-shadow.js');
    const tc = await window.gameModule('terrain-chunks.js');
    const tg = await window.gameModule('terrain-geometry.js');
    state.isPaused = true;
    await new Promise((r) => setTimeout(r, 300));

    // Label instancer meshes
    const label = new Map();
    for (const [type, info] of tc.globalInstancer.types) {
      if (info.shadowMesh)
        label.set(info.shadowMesh, ['inst-shadowOnly', type]);
      for (const [key, m] of info.tiles)
        label.set(m, [key.endsWith('|far') ? 'inst-far' : 'inst-near', type]);
    }
    const chunkSet = new Set(tg.chunks.values());
    const classify = (obj, mat, pass) => {
      if (pass === 'cloudShadow') return ['sky-clouds', 'cloud-shadow-map'];
      if (label.has(obj)) return label.get(obj);
      if (obj.parent === null && obj.geometry?.type === 'PlaneGeometry') {
        if (mat?.uniforms?.tDepth) return ['post-fx', 'outline-kuwahara-bloom'];
        if (mat?.uniforms?.tDiffuse) return ['post-fx', 'fxaa'];
        return ['post-fx', mat?.type || 'quad'];
      }
      let o = obj;
      let inObjects = false;
      while (o) {
        if (o === skyGroup) {
          return [
            'sky-clouds',
            obj.name ||
              (mat?.uniforms?.uCloudCover ? 'sky-clouds-dome' : obj.type),
          ];
        }
        if (o === planeGroup) return ['plane-fx', 'player-plane'];
        if (o.isLOD && o.parent && chunkSet.has(o.parent)) inObjects = true;
        if (chunkSet.has(o)) {
          if (inObjects)
            return [
              'chunk-props',
              obj.material?.name || obj.geometry?.type || '',
            ];
          if (obj.material === tg.terrainMaterial) return ['terrain-near', ''];
          if (obj.material?.userData?.isWater) return ['water-near', ''];
          const _d = Math.hypot(
            o.userData.chunkX * 1500 - camera.position.x,
            o.userData.chunkZ * 1500 - camera.position.z
          );
          return [
            'chunk-other',
            (_d > 4000 ? 'FAR ' : 'near ') +
              (obj.parent?.name || '') +
              (obj.isInstancedMesh ? 'I:' : 'M:') +
              (obj.name || obj.geometry?.type || '') +
              ':' +
              (obj.material?.type || '') +
              ':' +
              (o.children.indexOf(obj) >= 0
                ? 'direct'
                : obj.parent?.name || obj.parent?.type),
          ];
        }
        if (o.parent === scene) {
          const name = o.name || '';
          if (
            o.isMesh &&
            o.userData?.skipWaterReflection &&
            !name &&
            mat?.type === 'MeshLambertMaterial'
          ) {
            return ['terrain-far', 'far-terrain-cell'];
          }
          if (o.isMesh && mat?.isShaderMaterial && mat.uniforms?.uDeckHeight) {
            if (mat.uniforms?.uBand) return ['sky-clouds', 'cloud-veil'];
            const segs = obj.geometry?.parameters?.widthSegments || 0;
            return [
              'sky-clouds',
              segs > 1 ? 'cloud-deck-domes' : 'cloud-deck-plane',
            ];
          }
          if (name === 'tallGrass') return ['grass', 'tallGrass'];
          if (name === 'birdsInstanced' || o === tg.strayBirds)
            return ['wildlife', name || 'strayBirds'];
          if (o.isLOD && name) return ['airport', name];
          if (
            name.startsWith('arch-') ||
            name.startsWith('find-') ||
            name === 'pyramids' ||
            name === 'dragon-skeleton' ||
            name.endsWith('-plaza')
          ) {
            return ['landmarks', name];
          }
          return ['top:' + (name || o.type), obj.name || ''];
        }
        o = o.parent;
      }
      return ['detached', ''];
    };

    const classifyShader = (mat, pass) => {
      if (pass === 'cloudShadow') return 'Shader: Cloud Shadow Map';
      if (!mat) return 'unknown';
      if (pass === 'shadow') {
        if (mat.isMeshDepthMaterial || mat.type === 'MeshDepthMaterial') {
          const custom =
            typeof mat.onBeforeCompile === 'function' &&
            mat.onBeforeCompile.toString().length > 40;
          return custom ? 'Shadow Depth (custom GLSL)' : 'Shadow DepthMaterial';
        }
        return `Shadow:${mat.type}`;
      }
      if (mat === tg.terrainMaterial) return 'Terrain (Standard + GLSL)';
      if (mat.userData?.isWater) return 'Water (Standard + GLSL)';
      if (mat.isShaderMaterial) {
        if (mat.uniforms?.uCloudCover) return 'Shader: Sky + Clouds';
        if (mat.uniforms?.tDepth) return 'Shader: Outline + Kuwahara + Bloom';
        if (mat.uniforms?.tDiffuse) return 'Shader: FXAA';
        if (mat.uniforms?.uDeckHeight) return 'Shader: Cloud Deck / Veil';
        if (mat.uniforms?.uTime && mat.uniforms?.uDrag)
          return 'Shader: Particles';
        if (mat.uniforms?.tMap && mat.uniforms?.shadowMatrix)
          return 'Shader: Plane Shadow Decal';
        return `ShaderMaterial:${mat.name || 'custom'}`;
      }
      const hasCustom =
        typeof mat.onBeforeCompile === 'function' &&
        mat.onBeforeCompile.toString().length > 40;
      return hasCustom ? `${mat.type} + GLSL` : mat.type;
    };

    // Make sure the directional shadow map exists before reflection runs
    if (dirLight.castShadow && !dirLight.shadow.map) {
      renderer.shadowMap.needsUpdate = true;
      renderFrame(scene, camera);
    }

    const orig = renderer.renderBufferDirect.bind(renderer);
    let acc = null;
    let phase = null;
    renderer.renderBufferDirect = function (cam, sc, geo, mat, obj, group) {
      const t0 = renderer.info.render.triangles;
      orig(cam, sc, geo, mat, obj, group);
      if (!acc) return;
      const tris = renderer.info.render.triangles - t0;
      let pass = phase;
      if (phase === 'renderFrame') {
        if (cam === dirLight.shadow.camera) pass = 'shadow';
        else if (cam.isOrthographicCamera) pass = 'post';
        else pass = 'main';
      }
      const [cat, sub] = classify(obj, mat, pass);
      const shader = classifyShader(mat, pass);
      const k = pass + '|' + cat;
      acc.cats[k] ??= {calls: 0, tris: 0};
      acc.cats[k].calls++;
      acc.cats[k].tris += tris;
      const ks = pass + '|' + shader;
      acc.shaders[ks] ??= {calls: 0, tris: 0};
      acc.shaders[ks].calls++;
      acc.shaders[ks].tris += tris;
      if (
        cat.startsWith('inst') ||
        cat.startsWith('chunk') ||
        cat === 'airport' ||
        cat === 'landmarks' ||
        cat === 'sky-clouds' ||
        cat === 'post-fx' ||
        cat.startsWith('top')
      ) {
        const k2 = pass + '|' + cat + '|' + sub;
        acc.subs[k2] ??= {calls: 0, tris: 0};
        acc.subs[k2].calls++;
        acc.subs[k2].tris += tris;
      }
    };
    renderer.info.autoReset = false;
    renderer.info.reset();
    acc = {cats: {}, subs: {}, shaders: {}};
    phase = 'cloudShadow';
    updateCloudShadows(camera.position);
    phase = 'reflection';
    // From high up the mirror image is only drawn every other frame, so this
    // one may be a frame without
    updateWaterReflection(scene, camera);
    if (!Object.keys(acc.cats).some((k) => k.startsWith('reflection|')))
      updateWaterReflection(scene, camera);
    phase = 'renderFrame';
    renderer.shadowMap.needsUpdate = true;
    renderFrame(scene, camera);
    const res = acc;
    acc = null;
    phase = null;
    renderer.renderBufferDirect = orig;
    renderer.info.autoReset = true;
    const tot = {
      main: {calls: 0, tris: 0},
      shadow: {calls: 0, tris: 0},
      reflection: {calls: 0, tris: 0},
      post: {calls: 0, tris: 0},
      cloudShadow: {calls: 0, tris: 0},
    };
    for (const [k, v] of Object.entries(res.cats)) {
      const p = k.split('|')[0];
      if (!tot[p]) tot[p] = {calls: 0, tris: 0};
      tot[p].calls += v.calls;
      tot[p].tris += v.tris;
    }
    // Prop-chunk counts
    let lodVisible = 0;
    let lodTotal = 0;
    tg.chunks.forEach((c) => {
      const l = c.userData.objectsGroup;
      if (l) {
        lodTotal++;
        if (l.levels[0].object.visible) lodVisible++;
      }
    });
    return {
      chunks: tg.chunks.size,
      lodVisible,
      lodTotal,
      renderDist: state.RENDER_DISTANCE,
      propLod: state.PROP_LOD_DISTANCE,
      programs: (renderer.info.programs || []).length,
      tot,
      cats: res.cats,
      subs: res.subs,
      shaders: res.shaders,
    };
  });
}
