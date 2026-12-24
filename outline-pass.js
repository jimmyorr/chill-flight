// --- OUTLINE PASS ---
// The art styles' finish: the scene renders into an offscreen target with a
// depth texture, then one full-screen pass
// - (anime) softens distant detail into daubs of paint (a Kuwahara filter,
//   faded in with distance so nearby things stay crisp; on high and ultra),
// - darkens pixels on the near side of depth breaks into ink outlines
//   (silhouettes, ridges against what's behind), a little bolder close to
//   the camera, so the plane reads like a drawn character. Breaks are found
//   in 1/depth, which is linear across any plane in screen space, so slopes
//   seen at a grazing angle don't draw lines; ?outline=0 turns them off,
// - inks land and mountains boldly out to the haze, and the sharp changes
//   of light or paint in the middle distance,
// - fades distant land into the horizon's color (?haze=0 turns it off),
// - and (anime) lets bright pixels glow softly into their neighbors.
// ?brush=1 or ?brush=0 turns the Kuwahara filter on or off, and ?fxaa=1 or ?fxaa=0 turns edge
// smoothing on or off whatever the preset, for comparing.
// The classic style (and VR) renders straight to the screen as before.
import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {FXAAShader} from 'three/addons/shaders/FXAAShader.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {hooks} from './hooks.js';
import {ART_POST, ART_STYLE} from './art-style.js';
import {
  GROUND_FOG_GLSL,
  LEAF_ALPHA,
  atmosphereUniforms,
  terrainUniforms,
} from './constants.js';
import {isReversedDepth, pickSky, renderer} from './sky.js';
import {drawSkyTable} from './sky-table.js';
import {state} from './state.js';

const enabled = ART_POST;
const params = ChillFlightLogic.urlParams;
const outlines = ART_POST && params.get('outline') !== '0';
const brushParam = params.get('brush');
const brush =
  ART_STYLE === 'anime' && brushParam !== '0' && brushParam !== 'false';
const haze = ART_POST && params.get('haze') !== '0';
const forza = params.get('forza') === '1' || params.get('forza') === 'true';
const blurParam = params.get('blur');
// Only in a style that already has the post pass (anime): in low poly it
// would add a whole offscreen pass and FXAA, too costly on phones
const motionBlur =
  ART_POST && (blurParam ? blurParam !== '0' && blurParam !== 'false' : forza);
const fxaaParam = params.get('fxaa');

let target = null;
let quad = null;
// Smoothing jagged edges (FXAA) needs the finished frame, so with it the
// pass renders to this target first. Every preset but low, on purpose: it
// costs ~1.4 ms a frame on an M1 MacBook Air at mid, but without it the
// plane's edges and ink lines stair-step and crawl as it banks, and mid is
// what most phones run. Low skips it for speed; ?fxaa=0 turns it off.
let inkTarget = null;
let fxaaQuad = null;
const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const size = new THREE.Vector2();

const uniforms = {
  tColor: {value: null},
  tDepth: {value: null},
  uTexel: {value: new THREE.Vector2()},
  uNear: {value: 1},
  uFar: {value: 30000},
  uFogDensity: {value: 0},
  uBlur: {value: 0},
  uHaze: {value: new THREE.Color()},
  uSunDirection: terrainUniforms.uSunDirection,
  // For the valley mist, which the ink fades into like the surfaces
  uGroundFog: atmosphereUniforms.uGroundFog,
  uGroundFogShape: atmosphereUniforms.uGroundFogShape,
  uGroundFogAlien: atmosphereUniforms.uGroundFogAlien,
  uCamPos: {value: new THREE.Vector3()},
  uCamWorld: {value: new THREE.Matrix4()},
  uInvProj: {value: new THREE.Matrix4()},
};
// With only the steps that show now in its code, not skipped as it runs: on an
// iPhone the size of a shader costs time by itself. BRUSH is the Kuwahara
// filter, MIST has the ink fade into valley mist, and BLUR is the buggy's.
const finishMaterial = (...steps) =>
  new THREE.ShaderMaterial({
    uniforms,
    defines: {
      // How far toward the horizon's color distant land fades (aerial
      // perspective)
      HAZE_STRENGTH: '0.35',
      LEAF_ALPHA,
      // ANIME: the art style's own steps
      [ART_STYLE.toUpperCase()]: '',
      ...(outlines && {INK: ''}),
      ...(haze && {HAZE: ''}),
      ...Object.fromEntries(steps.map((step) => [step, ''])),
    },
    vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,
    fragmentShader: /* glsl */ `
    uniform vec3 uSunDirection;
    #ifdef MIST
    ${GROUND_FOG_GLSL}
    #endif
    uniform sampler2D tColor;
    uniform sampler2D tDepth;
    uniform vec2 uTexel;
    uniform float uNear;
    uniform float uFar;
    uniform float uFogDensity;
    uniform float uBlur;
    uniform vec3 uHaze;
    uniform vec3 uCamPos;
    uniform mat4 uCamWorld;
    uniform mat4 uInvProj;
    varying vec2 vUv;

    #ifdef BRUSH
    // Kuwahara: the mean of whichever of the four quadrants around the pixel
    // varies least, which flattens detail into daubs but keeps edges
    vec3 kuwahara(vec2 uv) {
      // A 5x5 grid 1.5 pixels apart, shared by the four quadrants: about the
      // footprint of 4x4 quadrants one pixel apart, in 25 reads, not 64
      const int R = 2;
      const float STEP = 1.5;
      vec3 sum[4];
      vec3 sum2[4];
      for (int q = 0; q < 4; q++) {
        sum[q] = vec3(0.0);
        sum2[q] = vec3(0.0);
      }
      for (int j = -R; j <= R; j++) {
        for (int i = -R; i <= R; i++) {
          vec3 c = texture2D(tColor, uv + vec2(float(i), float(j)) * STEP * uTexel).rgb;
          vec3 c2 = c * c;
          if (i <= 0 && j <= 0) { sum[0] += c; sum2[0] += c2; }
          if (i >= 0 && j <= 0) { sum[1] += c; sum2[1] += c2; }
          if (i <= 0 && j >= 0) { sum[2] += c; sum2[2] += c2; }
          if (i >= 0 && j >= 0) { sum[3] += c; sum2[3] += c2; }
        }
      }
      float n = float((R + 1) * (R + 1));
      vec3 bestMean = vec3(0.0);
      float bestVar = 1e9;
      for (int q = 0; q < 4; q++) {
        vec3 mean = sum[q] / n;
        vec3 v = max(sum2[q] / n - mean * mean, vec3(0.0));
        float variance = v.r + v.g + v.b;
        if (variance < bestVar) {
          bestVar = variance;
          bestMean = mean;
        }
      }
      return bestMean;
    }
    #endif

    // 1 / view distance, from the depth buffer of a perspective camera
    float invDepth(vec2 uv) {
      float d = texture2D(tDepth, uv).x;
    #ifdef USE_REVERSED_DEPTH_BUFFER
      return (uNear + d * (uFar - uNear)) / (uNear * uFar);
    #else
      return (uFar - d * (uFar - uNear)) / (uNear * uFar);
    #endif
    }

    float luma(vec3 c) {
      return dot(c, vec3(0.299, 0.587, 0.114));
    }

    void main() {
      vec2 uv = vUv;
      // Neighbors for the outlines: one CSS pixel away
      vec2 nb = uTexel;
      float c = invDepth(uv);
      float dist = 1.0 / c;
      bool sky = c <= 1.0 / (uFar * 0.99);
      vec4 base = texture2D(tColor, uv);
      vec3 color = base.rgb;
    #ifdef BRUSH
      // Brushwork fades in with distance: nearby trees, houses and roads stay
      // crisp, distant land softens into daubs like a painted backdrop (only
      // partway, so far hills keep their shapes)
      float brushAmt = smoothstep(600.0, 4000.0, dist) * 0.55;
      if (brushAmt > 0.0) color = mix(color, kuwahara(uv), brushAmt);
    #endif
      // Peripheral motion blur when driving at speed: streaks the outer road
      // and nearby roadside radially away from the vanishing point ahead,
      // leaving the buggy in the lower-middle, the road ahead and the sky
      // sharp
      float blurAmt = 0.0;
    #ifdef BLUR
      if (uBlur > 0.0 && !sky) {
        vec2 p = (uv - vec2(0.5, 0.36)) * vec2(1.45, 0.95);
        float periph = smoothstep(0.32, 0.72, length(p));
        blurAmt = uBlur * periph
                * smoothstep(8.0, 16.0, dist)
                * (1.0 - smoothstep(280.0, 900.0, dist));
        if (blurAmt > 0.005) {
          vec2 dir = uv - vec2(0.5, 0.54);
          float len = length(dir);
          vec2 tapStep = (len > 1e-4 ? dir / len : vec2(0.0)) * uTexel * (4.0 * blurAmt);
          vec3 acc = color;
          float wSum = 1.0;
          for (int i = 1; i <= 6; i++) {
            vec2 tapUv = clamp(uv - tapStep * float(i), vec2(0.001), vec2(0.999));
            float tapC = invDepth(tapUv);
            // Keep the sky and close cockpit geometry from bleeding into the
            // ground streak
            float w = tapC > 1.0 / (uFar * 0.99) && tapC < 1.0 / 8.0 ? 1.0 : 0.0;
            acc += texture2D(tColor, tapUv).rgb * w;
            wSum += w;
          }
          color = acc / wSum;
        }
      }
    #endif
    #ifdef INK
      // (The sky has no edges to ink: skip its neighbor reads)
      if (!sky) {
      // Close to the camera (the plane, nearby buildings): fine lines, one
      // CSS pixel, like a character drawn over a painted backdrop (wider
      // ones read heavy on a phone)
      float near = 1.0 - smoothstep(60.0, 400.0, dist);
      float l = invDepth(uv - vec2(nb.x, 0.0));
      float r = invDepth(uv + vec2(nb.x, 0.0));
      float d = invDepth(uv - vec2(0.0, nb.y));
      float u = invDepth(uv + vec2(0.0, nb.y));
      // How far this pixel stands in front of its neighbors, relative to its
      // own depth (positive only on the near side of a break)
      float bulge = max(c - 0.5 * (l + r), 0.0) + max(c - 0.5 * (d + u), 0.0);
      // (near breaks ink more easily)
      float edge = smoothstep(mix(0.04, 0.03, near), mix(0.12, 0.08, near), bulge / c);
      // Lines thin out with distance so far terrain doesn't turn to scribble
      edge *= mix(1.0, 0.35, smoothstep(1500.0, 9000.0, dist));
      // ...and fade out with the scene's fog, like the surfaces they ink.
      // Water and tall grass zero the target's alpha so their ripples and
      // blades stay uninked.
      float fog = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
      // (Leaves write LEAF_ALPHA)
      float inkable = min(base.a / LEAF_ALPHA, 1.0);
      edge *= (1.0 - fog) * (1.0 - fog) * inkable;
      // Ink: the surface's own color darkened, leaning toward indigo close up
      // Greenery is inked in a deep green of its own and lightly close by, as
      // foliage in a painted background is, not in black
      float leafy = smoothstep(0.02, 0.1, color.g - max(color.r, color.b));
      edge *= 1.0 - 0.45 * leafy * near;
      // (a little lighter close up, a warm dark rather than near black)
      vec3 ink = mix(color * vec3(0.32, 0.27, 0.36), color * vec3(0.4, 0.34, 0.4) + vec3(0.06, 0.04, 0.08), near);
      {
        // Land and mountains get bolder ink, like a comic: every ridge
        // against what's behind it inked out to the haze, in a dark indigo
        // (the plane and things close by keep the lighter lines above), and
        // where the light or the paint changes sharply in the middle
        // distance (sunlit faces against shadowed ones, snow against rock).
        // Not on water or tall grass (which zero the target's alpha), or
        // their glints and blades turn to scribble.
        float colorEdge = smoothstep(250.0, 600.0, dist) * (1.0 - smoothstep(2500.0, 5000.0, dist))
                        * smoothstep(LEAF_ALPHA, 0.95, base.a);
        if (colorEdge > 0.0) {
          vec2 tx = vec2(uTexel.x, 0.0);
          vec2 ty = vec2(0.0, uTexel.y);
          float gx = luma(texture2D(tColor, uv + tx).rgb) - luma(texture2D(tColor, uv - tx).rgb);
          float gy = luma(texture2D(tColor, uv + ty).rgb) - luma(texture2D(tColor, uv - ty).rgb);
          colorEdge *= smoothstep(0.1, 0.22, length(vec2(gx, gy)));
        }
        // (thinning a little toward the horizon, where the ridges crowd)
        float ridge = smoothstep(0.02, 0.06, bulge / c) * (1.0 - fog)
                    * mix(1.0, 0.5, smoothstep(6000.0, 14000.0, dist));
        float land = smoothstep(150.0, 400.0, dist) * inkable;
        float landEdge = max(ridge, colorEdge * 0.7) * land;
        // (trees and grassy ridges in their own deep green, see leafy)
        vec3 landInk = mix(vec3(0.13, 0.11, 0.19), color * vec3(0.3, 0.3, 0.38), mix(0.35, 0.85, leafy));
        ink = mix(ink, landInk, landEdge);
        edge = max(edge, landEdge);
      }
    #ifdef MIST
      // Lines fade into the valley mist too
      if (uGroundFog > 0.0) {
        vec4 ray = uInvProj * vec4(uv * 2.0 - 1.0, 0.5, 1.0);
        vec3 viewRay = ray.xyz / ray.w;
        viewRay /= -viewRay.z;
        vec3 wp = (uCamWorld * vec4(viewRay * dist, 1.0)).xyz;
        float mist = groundFogAlong(uCamPos, wp);
        edge *= (1.0 - mist) * (1.0 - mist);
      }
    #endif
      edge *= 1.0 - 0.75 * blurAmt;
      color = mix(color, ink, edge);
      }
    #endif
    #ifdef HAZE
      // Aerial perspective: distant land fades into soft layers of the
      // horizon's color, nudged toward lavender (not the sky itself, whose
      // depth is the far plane)
      if (!sky) {
        color = mix(color, uHaze, smoothstep(1200.0, 11000.0, dist) * HAZE_STRENGTH);
      }
    #endif
    #ifdef ANIME
      {
        // Soft glow: the brightest parts (sunlit cloud tops, white paint,
        // glints) bleed a little warm light into their neighbors; thresholded
        // by luminance and scaled by remaining channel headroom so saturated
        // sunset clouds don't self-bloom and clip their red channel
        float peak = max(color.r, max(color.g, color.b));
        float glowAmt = 1.0 - smoothstep(0.7, 0.9, max(luma(color), peak * 0.92));
        if (glowAmt > 0.0) {
          vec3 glow = vec3(0.0);
          for (int i = 0; i < 4; i++) {
            // Four turns of a quarter, so it spreads evenly
            vec2 to = (i & 1) == 0 ? vec2(5.0, 3.3) : vec2(-3.3, 5.0);
            vec3 s = texture2D(tColor, uv + (i < 2 ? to : -to) * uTexel).rgb;
            glow += s * max(luma(s) - 0.84, 0.0);
          }
          color += (glow / 4.0) * vec3(1.0, 0.92, 0.8) * 1.15 * glowAmt * (vec3(1.0) - color);
        }
      }
    #endif
      gl_FragColor = vec4(color, 1.0);
    }
  `,
    depthTest: false,
    depthWrite: false,
  });

const plainFinish = finishMaterial();
const more = motionBlur ? ['MIST', 'BLUR'] : ['MIST'];
const mistyFinish = finishMaterial(...more);
const brushedFinish = finishMaterial('BRUSH', ...more);

// Set for one frame by the loading screen's warm-up, which then draws both, so
// neither compiles in flight
let warming = false;
hooks.warmUps.push(async () => {
  warming = true;
  return () => {
    warming = false;
  };
});

function ensureTarget() {
  if (!renderer) return;
  renderer.getDrawingBufferSize(size);
  if (!target) {
    target = new THREE.WebGLRenderTarget(size.x, size.y, {
      // No antialiasing: multisampling this target (and resolving its depth)
      // cost ~3 ms a frame on an M1 MacBook Air at mid, for little gain at
      // Retina density. FloatType unlocks 32-bit float reversed depth precision.
      depthTexture: new THREE.DepthTexture(
        size.x,
        size.y,
        isReversedDepth ? THREE.FloatType : THREE.UnsignedIntType
      ),
    });
    quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), plainFinish);
    quad.frustumCulled = false;
  } else if (target.width !== size.x || target.height !== size.y) {
    target.setSize(size.x, size.y);
    if (inkTarget) inkTarget.setSize(size.x, size.y);
  }
}

// Edge smoothing in nine reads (the short version of FXAA made for consoles),
// for mid, which most phones run; high and ultra take three.js's fuller one
const shortFxaa = {
  uniforms: {
    tDiffuse: {value: null},
    resolution: {value: new THREE.Vector2()},
  },
  vertexShader: FXAAShader.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 resolution; // of one pixel
    varying vec2 vUv;
    vec3 at(vec2 offset) {
      return texture2D(tDiffuse, vUv + offset * resolution).rgb;
    }
    void main() {
      const vec3 LUMA = vec3(0.299, 0.587, 0.114);
      vec3 middle = at(vec2(0.0));
      float nw = dot(at(vec2(-1.0, 1.0)), LUMA);
      float ne = dot(at(vec2(1.0, 1.0)), LUMA);
      float sw = dot(at(vec2(-1.0, -1.0)), LUMA);
      float se = dot(at(vec2(1.0, -1.0)), LUMA);
      float m = dot(middle, LUMA);
      float low = min(m, min(min(nw, ne), min(sw, se)));
      float high = max(m, max(max(nw, ne), max(sw, se)));
      if (high - low > max(0.04, high * 0.125)) {
        // Along the edge
        vec2 dir = vec2(sw + se - nw - ne, ne + se - nw - sw);
        float least = max((nw + ne + sw + se) * 0.03125, 0.0078125);
        dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + least), -8.0, 8.0);
        vec3 near = 0.5 * (at(dir * (1.0 / 3.0 - 0.5)) + at(dir * (2.0 / 3.0 - 0.5)));
        vec3 wide = near * 0.5 + 0.25 * (at(dir * -0.5) + at(dir * 0.5));
        float l = dot(wide, LUMA);
        middle = l < low || l > high ? near : wide;
      }
      gl_FragColor = vec4(middle, 1.0);
    }
  `,
};
const fxaaMaterial = (shader) =>
  new THREE.ShaderMaterial({
    ...shader,
    uniforms: THREE.UniformsUtils.clone(shader.uniforms),
    depthTest: false,
    depthWrite: false,
  });
let fxaaMaterials = null;

function ensureFxaa() {
  if (!inkTarget) {
    fxaaMaterials = {
      short: fxaaMaterial(shortFxaa),
      full: fxaaMaterial(FXAAShader),
    };
    inkTarget = new THREE.WebGLRenderTarget(size.x, size.y, {
      depthBuffer: false,
    });
    fxaaQuad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      fxaaMaterials.short
    );
    fxaaQuad.frustumCulled = false;
  }
}

// Draws the scene into a texture with this many samples a pixel, then copies
// it to the screen: the browser's own smoothing always takes 4
let smoothTarget = null;
let copyQuad = null;
function renderSmoothed(scene, camera, samples) {
  renderer.getDrawingBufferSize(size);
  if (!smoothTarget) {
    smoothTarget = new THREE.WebGLRenderTarget(size.x, size.y, {
      samples,
      resolveDepthBuffer: false,
    });
    copyQuad = new FullScreenQuad(
      new THREE.ShaderMaterial({
        uniforms: {tDiffuse: {value: smoothTarget.texture}},
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }
        `,
        fragmentShader: `
          uniform sampler2D tDiffuse;
          varying vec2 vUv;
          void main() {
            gl_FragColor = vec4(texture2D(tDiffuse, vUv).rgb, 1.0);
          }
        `,
        depthTest: false,
        depthWrite: false,
      })
    );
  } else if (smoothTarget.width !== size.x || smoothTarget.height !== size.y) {
    smoothTarget.setSize(size.x, size.y);
  }
  renderer.setRenderTarget(smoothTarget);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  copyQuad.render(renderer);
}

// Renders one frame of the game, with outlines when the art style has them
// and (anime, ?blur=1) peripheral motion blur when driving at speed.
const _lavender = new THREE.Color();
const _forward = new THREE.Vector3();
// The color distant land fades to: the horizon's, nudged toward lavender.
// Around sunrise and sunset the horizon is warm only on the sun's side, so
// looking the other way it turns to dusk blue, or far islands go brown there
function updateHaze(camera) {
  const horizon = terrainUniforms.uBottomColor.value;
  const sun = terrainUniforms.uSunDirection.value;
  const {smoothstep} = THREE.MathUtils;
  const light = (horizon.r + horizon.g + horizon.b) / 3;
  const out = uniforms.uHaze.value.copy(horizon);
  out.lerp(_lavender.setRGB(0.86 * light, 0.88 * light, 1.05 * light), 0.3);
  const low = 1 - smoothstep(Math.abs(sun.y), 0.12, 0.34);
  if (low <= 0) return;
  camera.getWorldDirection(_forward);
  const across = Math.hypot(_forward.x, _forward.z) * Math.hypot(sun.x, sun.z);
  const toward =
    across > 1e-4 ? (_forward.x * sun.x + _forward.z * sun.z) / across : 1;
  const away = low * (1 - smoothstep(toward, -0.5, 0.7));
  out.lerp(_lavender.setRGB(0.62 * light, 0.74 * light, 1.1 * light), away);
}

export function renderFrame(scene, camera) {
  drawSkyTable();
  pickSky();
  hooks.beforeRender?.(camera);
  if (!renderer) return;
  if (
    !enabled ||
    renderer.xr.isPresenting ||
    hooks.perfTest?.finish === 'none'
  ) {
    if (
      ChillFlightLogic.MSAA &&
      state.graphicsPreset !== 'low' &&
      !renderer.xr.isPresenting &&
      !renderer.getRenderTarget()
    ) {
      renderSmoothed(scene, camera, ChillFlightLogic.MSAA);
    } else {
      renderer.render(scene, camera);
    }
    return;
  }
  const blur =
    motionBlur && state.graphicsPreset !== 'low'
      ? state.peripheralBlur || 0
      : 0;
  ensureTarget();
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  const u = uniforms;
  u.tColor.value = target.texture;
  u.tDepth.value = target.depthTexture;
  // One CSS pixel wide
  const px = renderer.getPixelRatio();
  u.uTexel.value.set(px / size.x, px / size.y);
  u.uBlur.value = blur;
  const fine =
    state.graphicsPreset === 'high' || state.graphicsPreset === 'ultra';
  // The brushstroke filter costs ~1.5 ms a frame on an M1 MacBook Air at mid,
  // and on a phone's small screen it only blurs the distance
  // (?perf=test leaves out or adds steps in turn)
  const test = hooks.perfTest?.finish;
  const brushed = (brush && (brushParam || fine)) || test === 'brush';
  quad.material = brushed
    ? brushedFinish
    : blur > 0 || u.uGroundFog.value > 0.001
      ? mistyFinish
      : plainFinish;
  if (haze) updateHaze(camera);
  u.uFogDensity.value = scene.fog ? scene.fog.density || 0 : 0;
  u.uNear.value = camera.near;
  u.uFar.value = camera.far;
  camera.getWorldPosition(u.uCamPos.value);
  u.uCamWorld.value.copy(camera.matrixWorld);
  u.uInvProj.value.copy(camera.projectionMatrixInverse);
  // Mid too, intentionally (see inkTarget above)
  const fxaa =
    test !== 'jagged' &&
    (fxaaParam ? fxaaParam !== '0' : state.graphicsPreset !== 'low');
  if (fxaa) {
    ensureFxaa();
    fxaaQuad.material =
      fxaaMaterials[fine || test === 'fullFxaa' ? 'full' : 'short'];
    renderer.setRenderTarget(inkTarget);
  }
  if (warming && !brushed) {
    const {material} = quad;
    for (quad.material of [plainFinish, mistyFinish]) {
      renderer.render(quad, quadCamera);
    }
    quad.material = material;
  }
  renderer.render(quad, quadCamera);
  if (!fxaa) return;
  renderer.setRenderTarget(null);
  const f = fxaaQuad.material.uniforms;
  f.tDiffuse.value = inkTarget.texture;
  f.resolution.value.set(1 / size.x, 1 / size.y);
  renderer.render(fxaaQuad, quadCamera);
}
