// --- LATE SHADERS ---
// Sets up the shaders in hooks.lateShaders after takeoff, a second apart: first
// compiled (the browser does that on the side), then drawn once at no size,
// which has the graphics driver do its own part.
import {hooks} from './hooks.js';
import {log} from './logger.js';
import {scene} from './scene.js';
import {camera, renderer} from './sky.js';

const START_MS = 3000;
const GAP_MS = 700;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
let isRunning = false;

export async function setUpLateShaders() {
  if (isRunning || !renderer) return;
  isRunning = true;
  await wait(START_MS);
  while (hooks.lateShaders.length) {
    const {object, onReady} = hooks.lateShaders.shift();
    try {
      object.scale.setScalar(0);
      object.frustumCulled = false;
      if (renderer.extensions.has('KHR_parallel_shader_compile')) {
        await renderer.compileAsync(object, camera, scene);
      } else {
        renderer.compile(object, camera, scene);
      }
      scene.add(object);
      // (one frame may be drawn already when this one starts)
      await nextFrame();
      await nextFrame();
    } catch (e) {
      log.warn('Late shader failed', e);
    }
    scene.remove(object);
    object.dispose?.();
    onReady();
    await wait(GAP_MS);
  }
  isRunning = false;
}
