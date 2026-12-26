// The sky's color in every direction, without the sun's core, as a small table
// that haze on the land, the water, trees and buildings looks up
// (SKY_TABLE_GLSL in constants.js). Redrawn only when the light has changed.
import * as THREE from 'three';
import {
  atmosphereUniforms,
  SKY_COLOR_GLSL,
  SKY_TABLE_SIZE,
  terrainUniforms,
} from './constants.js';
import {renderer} from './sky.js';

// Half floats, as 8 bits show steps in a dim night sky
const target = new THREE.WebGLRenderTarget(...SKY_TABLE_SIZE, {
  type: THREE.HalfFloatType,
  depthBuffer: false,
  generateMipmaps: false,
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
});
atmosphereUniforms.uSkyTable.value = target.texture;

const {uTopColor, uBottomColor, uSunDirection, uStormSky} = terrainUniforms;
const material = new THREE.ShaderMaterial({
  uniforms: {uTopColor, uBottomColor, uSunDirection, uStormSky},
  vertexShader: /* glsl */ `
    void main() {
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,
  fragmentShader:
    SKY_COLOR_GLSL +
    /* glsl */ `
    uniform vec3 uTopColor;
    uniform vec3 uBottomColor;
    uniform vec3 uSunDirection;
    void main() {
      const vec2 size = vec2(${SKY_TABLE_SIZE.join('.0, ')}.0);
      vec2 at = (gl_FragCoord.xy - 0.5) / (size - 1.0);
      float across = 1.0 - 2.0 * at.x * at.x;
      float up = 2.0 * at.y - 1.0;
      float y = sign(up) * up * up;
      vec2 sunH = dot(uSunDirection.xz, uSunDirection.xz) > 1e-6
        ? normalize(uSunDirection.xz) : vec2(1.0, 0.0);
      vec2 dirH = sunH * across
        + vec2(-sunH.y, sunH.x) * sqrt(max(1.0 - across * across, 0.0));
      vec3 d = vec3(dirH * sqrt(max(1.0 - y * y, 0.0)), y).xzy;
      gl_FragColor = vec4(
        skyColorAt(d, uTopColor, uBottomColor, uSunDirection, 0.0), 1.0);
    }
  `,
  depthTest: false,
  depthWrite: false,
});
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
quad.frustumCulled = false;
const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

const CHANGE = 0.0005; // well under one step of the screen's 256
const drawn = new Array(10).fill(Infinity); // the light it was last drawn for
const now = new Array(10).fill(0);

/** Redraws the table if the sky's colors or the sun have changed. */
export function drawSkyTable() {
  if (!renderer) return;
  uTopColor.value.toArray(now, 0);
  uBottomColor.value.toArray(now, 3);
  uSunDirection.value.toArray(now, 6);
  now[9] = uStormSky.value;
  if (now.every((x, i) => Math.abs(x - drawn[i]) < CHANGE)) return;
  for (let i = 0; i < now.length; i++) drawn[i] = now[i];
  const before = renderer.getRenderTarget();
  // (or a headset would draw it as its two eyes see it)
  const xr = renderer.xr.enabled;
  renderer.xr.enabled = false;
  renderer.setRenderTarget(target);
  renderer.render(quad, quadCamera);
  renderer.setRenderTarget(before);
  renderer.xr.enabled = xr;
}

// A lost graphics context empties the table
renderer?.domElement.addEventListener('webglcontextrestored', () =>
  drawn.fill(Infinity)
);
