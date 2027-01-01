// --- PROCEDURAL TERRAIN & CHUNKS ---
// chunkQueue and _enableObjects live in state.js (terrain-chunks.js writes them).
import * as THREE from 'three';
import {mergeGeometries as mergeBufferGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {
  HOUSE_BODY_COLORS,
  HOUSE_ROOF_COLORS,
  HOUSE_WINDOW_POOLS,
  LIGHTHOUSE_PALETTES,
  ONE_STORY_WINDOWS,
  TWO_STORY_WINDOWS,
  WIND_DIR_X,
  WIND_DIR_Z,
  WINDMILL_ROT_Y,
} from './terrain-gen.js';
import {ART_PAINTED, ART_POST} from './art-style.js';
import {fillVertexColor} from './low-poly.js';
import {holeHeight, outsideHole, toHole} from './golf-logic.js';
import {RAMP, rampProfile} from './ramp-logic.js';
import {getBirdPropParts} from './bird-models.js';
import * as polyforkLighthouse from './third-party/polyfork/old-lighthouse-48ca6c.mjs';
import * as polyforkCottage from './third-party/polyfork/porch-front-cottage-620c29.mjs';
import {createAsset as createPolyforkDolphin} from './third-party/polyfork/dolphin-base.mjs';
import * as polyforkSnowman from './third-party/polyfork/snowman-18c02d.mjs';
import {
  buildCastleRuinsGeo,
  buildChapelGeos,
  buildHouseGeos,
  buildIceHutGeos,
  buildPierGeo,
  buildSailboatGeos,
  buildStrawHutGeos,
  buildTentGeos,
  buildingMat,
} from './building-models.js';
import {
  PIRATE_SHIP_LOOKS,
  POLYFORK_SCALE,
  buildPirateShipGeos,
  foamRing,
  mergeAsset,
  withFoam,
} from './boat-models.js';
import {
  buildBarnGeos,
  buildBuoyGeos,
  buildCampfireGeos,
  buildPenguinGeo,
  buildSealGeo,
  buildSheepGeos,
  buildSiloGeos,
  buildWindmillGeos,
} from './farm-models.js';
import {
  buildAppleTreeGeos,
  buildBirchGeos,
  buildBroadleafOakGeos,
  buildCactusGeos,
  buildCherryBlossomGeos,
  buildDeadCottonwoodGeo,
  buildFruitTreeGeos,
  buildJapaneseMapleGeos,
  buildJoshuaTreeGeos,
  buildMagnoliaGeos,
  buildMountainRowanGeos,
  buildOakGeos,
  buildOrchardAppleGeos,
  buildPalmGeos,
  buildPlumTreeGeos,
  buildSculptedPineGeos,
  buildSnowSpruceGeos,
  buildStumpGeo,
  buildTwistedDeadOakGeo,
  paintGeometry,
} from './tree-models.js';
import {
  AURORA_GLSL,
  CHUNK_SIZE,
  CLOUD_GLSL,
  moonlightUniforms,
  LIGHTHOUSE_BEAM_OPACITY_MAX,
  MAP_HEIGHT_SCALE,
  MAP_WORLD_SIZE,
  MOUNTAIN_LEVEL,
  FAR_SEA_GLSL,
  FOG_SKY_FRAGMENT_GLSL,
  FOG_SKY_VERTEX_GLSL,
  SETTLED_SNOW_GLSL,
  SKY_TABLE_GLSL,
  HAZE_SUN_GLSL,
  UNSHADED_GLSL,
  addDayLight,
  unlessByDay,
  TERRAIN_NOISE_SIZE,
  TRIP_GROUND_VERTEX_GLSL,
  WATER_LEVEL,
  addHeadlightPool,
  headlightPoolUniforms,
  addRoadSnow,
  roadSnowUniforms,
  addSettlingSnow,
  addRoadSurface,
  createMaterial,
  terrainNoiseTex,
  terrainUniforms,
  CLOUD_SHADOW_GLSL,
  GROUND_FOG_GLSL,
  HAZE_VERTEX_GLSL,
  addAtmosphereUniforms,
  withCloudShade,
} from './constants.js';
import {scene} from './scene.js';
import {skyUniforms} from './sky-uniforms.js';
import {log} from './logger.js';
import {simplex} from './noise.js';
import {state} from './state.js';

export var yAxis = new THREE.Vector3(0, 1, 0);

export var chunks = new Map();
// Registry of active terrain chunks that contain animated watercraft (sailboats, pirate ships).
// Allows animate() in game.js to skip iterating dozens of dry land chunks every frame.
export var watercraftChunks = new Set();
export var birdChunks = new Set();
// Loaded chunks with a headland lighthouse (its beam to sweep)
export var headlandLighthouseChunks = new Set();
// Geese that have outlived their chunk: a flock flies far from where it
// spawned, so when its chunk unloads it moves here and keeps flying until
// it's too far away to see (terrain-chunks.js, flight-camera.js)
export var strayBirds = new THREE.Group();
strayBirds.userData.birds = [];
export var _terrainGeometryPool = [];
export var _waterGeometryPool = [];

var _instancedMeshPool = new Map();
const MAX_INSTANCED_POOL_PER_KEY = 12;

// Shadow depth materials for instanced meshes. By default three.js renders
// every shadow caster with one shared depth material, which then keeps
// switching shader variants between instanced and regular meshes (and
// instanced meshes with and without per-instance colors), re-deriving its
// program ~30 times per frame. One material per variant keeps each stable.
const _instancedDepthMat = new THREE.MeshDepthMaterial();
const _instancedColorDepthMat = new THREE.MeshDepthMaterial();

export function useInstancedDepthMaterial(mesh) {
  let override;
  Object.defineProperty(mesh, 'customDepthMaterial', {
    get() {
      if (override) return override;
      return this.instanceColor ? _instancedColorDepthMat : _instancedDepthMat;
    },
    // A mesh can still set its own (e.g. the windmill blades).
    set(material) {
      override = material;
    },
    configurable: true,
  });
}

export function getInstancedMesh(geometry, material, count) {
  const key =
    geometry.uuid +
    '_' +
    (Array.isArray(material)
      ? material.map((m) => m.uuid).join()
      : material.uuid);

  if (!_instancedMeshPool.has(key)) {
    _instancedMeshPool.set(key, []);
  }
  const pool = _instancedMeshPool.get(key);

  // Best-fit scan bounded at max(count * 4, 16) so small requests don't pin
  // oversized buffers while still reusing default 16-slot allocations.
  let bestIdx = -1;
  let bestCap = Infinity;
  const maxCap = Math.max(count * 4, 16);
  for (let i = 0; i < pool.length; i++) {
    const cap = pool[i].instanceMatrix.count;
    if (cap >= count && cap <= maxCap && cap < bestCap) {
      bestCap = cap;
      bestIdx = i;
      if (cap === count) break;
    }
  }
  if (bestIdx !== -1) {
    const mesh = pool.splice(bestIdx, 1)[0];
    mesh.count = count;
    mesh.visible = true;
    mesh.matrixAutoUpdate = true;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
  }

  // Allocate with extra capacity to prevent frequent resizing
  const allocCount = Math.max(count, 16);
  const mesh = new THREE.InstancedMesh(geometry, material, allocCount);
  useInstancedDepthMaterial(mesh);
  mesh.frustumCulled = false;
  mesh.count = count;
  return mesh;
}

export function releaseInstancedMesh(mesh) {
  if (!mesh.geometry || !mesh.material) {
    if (mesh.dispose) mesh.dispose();
    return;
  }
  const key =
    mesh.geometry.uuid +
    '_' +
    (Array.isArray(mesh.material)
      ? mesh.material.map((m) => m.uuid).join()
      : mesh.material.uuid);
  if (!_instancedMeshPool.has(key)) {
    _instancedMeshPool.set(key, []);
  }

  mesh.userData = {};
  mesh.visible = true;
  if (mesh.parent) mesh.parent.remove(mesh);

  const pool = _instancedMeshPool.get(key);
  if (pool.includes(mesh)) return;
  if (pool.length >= MAX_INSTANCED_POOL_PER_KEY) {
    mesh.dispose();
    return;
  }
  pool.push(mesh);
}

export function clearInstancedMeshPool() {
  for (const pool of _instancedMeshPool.values()) {
    for (let i = 0; i < pool.length; i++) {
      pool[i].dispose();
    }
  }
  _instancedMeshPool.clear();
}

export function getInstancedMeshPoolStats() {
  let keys = 0;
  let meshes = 0;
  let bytes = 0;
  for (const pool of _instancedMeshPool.values()) {
    if (pool.length === 0) continue;
    keys++;
    for (let i = 0; i < pool.length; i++) {
      const m = pool[i];
      meshes++;
      if (m.instanceMatrix?.array) bytes += m.instanceMatrix.array.byteLength;
      if (m.instanceColor?.array) bytes += m.instanceColor.array.byteLength;
    }
  }
  return {keys, meshes, bytes};
}

export var chunkQueueSet = new Set();

// The geometry side of clearing the queue; see clearChunkQueue() in
// terrain-chunks.js, which also cancels pending worker jobs.
export function resetChunkQueue() {
  state.chunkQueue = [];
  chunkQueueSet.clear();
}

const _dummyWaterReflTex = new THREE.DataTexture(
  new Uint8Array([0, 0, 0, 0]),
  1,
  1
);
_dummyWaterReflTex.needsUpdate = true;

// GPU water uniform - shared globally so game.js animate() can update uTime
export const waterUniforms = {
  uTime: {value: 0.0},
  // Defaults only; each water chunk's material has its own (terrain-chunks.js)
  uDepthTex: {value: null},
  uDepthGridSize: {value: 31},
  uSpecularDir: {value: new THREE.Vector3(0, 1, 0)},
  uSunColor: {value: new THREE.Color(0xffffff)},
  // 1 when the glitter path is the sun's (gold when it's low), 0 for the moon's
  uGlitterWarm: {value: 1},
  // How whipped up the open sea is, 0 calm to 1 storm: whitecaps on the
  // swell's crests (set from the weather in game-loop.js)
  uWhitecaps: {value: 0},
  // Planar reflection pass (water-reflection.js; mid/high/ultra when near water)
  uWaterReflTex: {value: _dummyWaterReflTex},
  uWaterReflMatrix: {value: new THREE.Matrix4()},
  uWaterReflAmt: {value: 0},
  // Player vehicle near-water calm & wake fade: (planeX, planeZ, wakeFade, calmAmt)
  uPlaneReflWake: {value: new THREE.Vector4(0, 0, 0, 0)},
};

var _initPresetForTerrain =
  ChillFlightLogic.GRAPHICS_PRESET ||
  localStorage.getItem('chill_flight_graphics_preset');
var _legacyQualityForTerrain = localStorage.getItem('chill_flight_quality');
var _isLowQualityInitial =
  _initPresetForTerrain === 'low' ||
  (!_initPresetForTerrain &&
    _legacyQualityForTerrain &&
    parseInt(_legacyQualityForTerrain) <= 20);

// Volcano center - single source of truth for all coloring and landmark placement
export var VOLCANO_X = -5000;
export var VOLCANO_Z = 5000;

// Tall grass (grass.js; off with ?grass=0). Its gusts: bands that roll downwind
// across the land, shared by the grass blades (how far they lean) and the
// terrain (a sheen on green ground where a gust passes, seen from the air).
export const GRASS_ON = !!ChillFlightLogic.GRASS;
export const GRASS_WAVE_GLSL = `
  #define GRASS_WIND_DIR normalize(vec2(${WIND_DIR_X.toFixed(2)}, ${WIND_DIR_Z.toFixed(2)}))
  float grassGust(vec2 p, float time) {
    vec2 wd = GRASS_WIND_DIR;
    float along = dot(p, wd);
    float across = dot(p, vec2(-wd.y, wd.x));
    float w = sin(along * 0.03 - time * 0.75 + sin(across * 0.006) * 2.5 + sin(across * 0.017 + along * 0.004) * 1.2);
    float g = 0.5 + 0.5 * w;
    return g * g * (0.55 + 0.45 * sin(along * 0.0023 + across * 0.0031 - time * 0.11));
  }
`;

// Soft shade on the ground round what stands on it (ground-shade.js): a map
// of the chunks round the plane that wraps round the world, and whether it's on
export const GROUND_SHADE_SPAN = 4; // chunks across the map
export const groundShadeUniforms = {
  uGroundShade: {value: 0},
  uGroundShadeMap: {value: null},
};

// The sun on matte ground: three.js's rough diffuse light and highlight with
// the parts that hardly show at this roughness as constants (light bounced
// inside the surface, the Fresnel curve, exact self-shadowing)
const GROUND_LIGHT_GLSL = `
#include <lights_physical_pars_fragment>
void RE_Direct_Ground(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  float NL = saturate(dot(geometryNormal, directLight.direction));
  if (NL <= 0.0) return;
  float NV = saturate(dot(geometryNormal, geometryViewDir));
  vec3 light = NL * directLight.color;
  float s = dot(directLight.direction, geometryViewDir) - NL * NV;
  if (s > 0.0) s /= max(NL, NV);
  vec3 rho = saturate(material.diffuseColor);
  const float A = 0.8424; // for a diffuseRoughness of 0.65
  reflectedLight.directDiffuse += light * 0.96 * rho * (RECIPROCAL_PI * A * (1.0 + 0.65 * s) + 0.034 * rho);
  float NH = dot(geometryNormal, normalize(directLight.direction + geometryViewDir));
  const float A2 = 0.4096; // roughness 0.8, to the fourth power
  float d = NH * NH * (A2 - 1.0) + 1.0;
  reflectedLight.directSpecular += light * (0.04 * A2 * RECIPROCAL_PI * 0.5)
    / (d * d * max(mix(2.0 * NL * NV, NL + NV, 0.64), 1e-4));
}
#undef RE_Direct
#define RE_Direct RE_Direct_Ground
`;

// Materials for terrain
export var terrainMaterial = createMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.8,
  diffuseRoughness: 0.65,
});

export var waterMaterial = createMaterial({
  vertexColors: true,
  transparent: !_isLowQualityInitial,
  opacity: _isLowQualityInitial ? 1.0 : 0.85,
  metalness: 0.1,
  // Rough enough that three.js's own sun highlight doesn't draw a hard
  // streak; the water shader adds its own sun glitter path.
  roughness: 0.7,
  flatShading: true,
  depthWrite: false,
});
// The art styles' post pass needs to know where the water is (it leaves its
// glints and swell uninked): see-through water blends its
// color as usual but zeroes the target's alpha, which everything else leaves
// at 1
if (ART_POST) {
  waterMaterial.blending = THREE.CustomBlending;
  waterMaterial.blendSrc = THREE.SrcAlphaFactor;
  waterMaterial.blendDst = THREE.OneMinusSrcAlphaFactor;
  waterMaterial.blendSrcAlpha = THREE.ZeroFactor;
  waterMaterial.blendDstAlpha = THREE.ZeroFactor;
}

terrainMaterial.onBeforeCompile = (shader) => {
  shader.uniforms.uCameraPosXZ = terrainUniforms.uCameraPosXZ;
  shader.uniforms.uRenderRadius = terrainUniforms.uRenderRadius;
  shader.uniforms.uNearEdgeFade = terrainUniforms.uNearEdgeFade;
  shader.uniforms.uSunDirection = terrainUniforms.uSunDirection;
  shader.uniforms.uTopColor = terrainUniforms.uTopColor;
  shader.uniforms.uBottomColor = terrainUniforms.uBottomColor;
  shader.uniforms.uStormSky = terrainUniforms.uStormSky;
  shader.uniforms.uSnowExposure = terrainUniforms.uSnowExposure;
  shader.uniforms.uTripGround = terrainUniforms.uTripGround;
  Object.assign(shader.uniforms, groundShadeUniforms);
  shader.uniforms.uRoadSnow = roadSnowUniforms.uRoadSnow;
  shader.uniforms.uTerrainNoiseTex = {value: terrainNoiseTex};
  addAtmosphereUniforms(shader);

  // In the anime style all land takes its haze by corner, plain or not: it's
  // painted flatter, and the shorter code gets a phone flying sooner
  const cornerHaze = `
    #if ${ART_PAINTED ? 1 : 0} || defined(PLAIN_LAND)
      #define CORNER_HAZE
    #endif
  `;
  shader.vertexShader =
    cornerHaze +
    `
    uniform vec2 uCameraPosXZ;
    uniform float uRenderRadius;
    uniform vec3 uSunDirection;
    uniform vec3 uTopColor;
    uniform vec3 uBottomColor;
    uniform float uNearEdgeFade;
    attribute float morphY;
    varying float vDistanceXZ;
    varying vec3 vWorldPosition;
    varying float vSnowFwd;
  ` +
    TRIP_GROUND_VERTEX_GLSL +
    `
    #ifdef CORNER_HAZE
      // Haze and cloud shade by corner, 37.5 units apart, not by pixel
      varying vec4 vHaze;
      varying float vCloudShade;
      ${CLOUD_SHADOW_GLSL}
      ${HAZE_VERTEX_GLSL}
    #else
      ${SKY_TABLE_GLSL}
      ${FOG_SKY_VERTEX_GLSL}
    #endif
  ` +
    shader.vertexShader;

  // Toward the draw distance, ease the ground onto the distant terrain
  // ring's coarser shape (morphY, see terrain-gen.js), so where the ring
  // takes over nothing jumps, and flying closer grows the detail in
  // gradually instead of popping it in a chunk at a time (#81). Only while
  // the ring is there to continue the land (uNearEdgeFade 0).
  shader.vertexShader = shader.vertexShader.replace(
    `#include <begin_vertex>`,
    `#include <begin_vertex>
     float morphDist = length((modelMatrix * vec4(transformed, 1.0)).xz - uCameraPosXZ);
     float morph = smoothstep(uRenderRadius * 0.55, uRenderRadius * 0.9, morphDist) * (1.0 - uNearEdgeFade);
     transformed.y = mix(transformed.y, morphY, morph);`
  );

  shader.vertexShader = shader.vertexShader.replace(
    `#include <worldpos_vertex>`,
    `#include <worldpos_vertex>
     vec4 customWorldPosition = modelMatrix * vec4( transformed, 1.0 );
     vDistanceXZ = length(customWorldPosition.xz - uCameraPosXZ);
     vWorldPosition = customWorldPosition.xyz;
     {
       vec3 viewToSurf = normalize(vWorldPosition - cameraPosition);
       float toward = max(0.0, dot(viewToSurf, uSunDirection));
       float lowSun = smoothstep(-0.02, 0.22, uSunDirection.y) * (1.0 - smoothstep(0.32, 0.68, uSunDirection.y));
       float t2 = toward * toward;
       vSnowFwd = t2 * t2 * lowSun * (1.0 - smoothstep(1400.0, 4200.0, vDistanceXZ));
     }
     float tripLift = tripGroundLiftAt(vWorldPosition.xz, vDistanceXZ);
     if (tripLift != 0.0) {
       gl_Position += projectionMatrix * (viewMatrix * vec4(0.0, tripLift, 0.0, 0.0));
     }
     #ifdef CORNER_HAZE
       vCloudShade = cloudShadowAt(vWorldPosition);
       #ifdef USE_FOG
         vHaze = hazeAt(vWorldPosition, -mvPosition.z,
           smoothstep(0.9, 0.99, vDistanceXZ / uRenderRadius) * uNearEdgeFade);
       #endif
     #elif defined(USE_FOG)
       fogSkyVertex(vWorldPosition + vec3(0.0, tripLift, 0.0));
     #endif`
  );

  if (GRASS_ON) {
    shader.uniforms.uTime = animationUniforms.uTime;
    shader.fragmentShader =
      `#define GRASS_SHEEN
      uniform float uTime;
      ${GRASS_WAVE_GLSL}
    ` + shader.fragmentShader;
  }

  shader.fragmentShader =
    (ART_PAINTED ? '#define ANIME_TERRAIN\n' : '') +
    cornerHaze +
    `
    // The way the drawn triangle faces (up), set first thing in main
    vec3 landFace;
    uniform float uRenderRadius;
    uniform float uNearEdgeFade;
    varying float vDistanceXZ;
    varying float vSnowFwd;
    uniform vec3 uSunDirection;
    uniform vec3 uTopColor;
    uniform vec3 uBottomColor;
    uniform vec3 uSnowExposure;
    uniform vec3 uTripGround;
    uniform float uRoadSnow;
    #define SETTLED_SNOW ${SETTLED_SNOW_GLSL}
    uniform float uGroundShade;
    uniform sampler2D uGroundShadeMap;
    varying vec3 vWorldPosition;
    #ifdef CORNER_HAZE
      varying vec4 vHaze;
      varying float vCloudShade;
      #define cloudShadowAt(p) vCloudShade
    #else
      ${HAZE_SUN_GLSL}
      ${FOG_SKY_FRAGMENT_GLSL}
      ${CLOUD_SHADOW_GLSL}
      ${GROUND_FOG_GLSL}
    #endif
  ` +
    shader.fragmentShader;

  // (anime's matte light is in art-style.js)
  if (!ART_PAINTED && terrainMaterial.diffuseRoughness > 0) {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_physical_pars_fragment>',
      GROUND_LIGHT_GLSL
    );
  }

  // The sea floor under shallow see-through water shows the sun's shadows
  // through the water, which takes the same shadows on its surface: a plane
  // over the shallows cast two copies, one on the water and one on the floor,
  // offset by the depth. The floor's fade out by 2.5 units under the surface
  // (the water's own copy stays)
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <lights_fragment_begin>',
    // (and clouds shade the ground from the sun)
    withCloudShade(
      THREE.ShaderChunk.lights_fragment_begin.replace(
        'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;',
        `directLight.color *= ( directLight.visible && receiveShadow ) ? mix( 1.0, getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ), 1.0 - smoothstep( 0.3, 2.5, ${WATER_LEVEL.toFixed(1)} - vWorldPosition.y ) ) : 1.0;`
      )
    )
  );

  // Shade under trees and round buildings: they shut out the sky's light more
  // than the sun's, which casts its own shadows. On snow, multi-bounce light
  // loses red first (wobble-fx snow/ground.mjs) so tree hollows stay glacial
  // blue rather than flat grey.
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <aomap_fragment>',
    `#include <aomap_fragment>
     if (uGroundShade > 0.0 && vDistanceXZ < 2200.0) {
       float shade = texture2D(uGroundShadeMap, (vWorldPosition.xz + ${(CHUNK_SIZE / 2).toFixed(1)}) / ${(CHUNK_SIZE * GROUND_SHADE_SPAN).toFixed(1)}).r
                   * uGroundShade * (1.0 - smoothstep(1400.0, 2200.0, vDistanceXZ));
       float open = 1.0 - 0.6 * shade;
       vec3 snowOpen = vec3(open) / (1.0 - vec3(0.45, 0.68, 0.90) * (1.0 - open));
       float snowAo = smoothstep(0.55, 0.82, min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)));
       reflectedLight.indirectDiffuse *= mix(vec3(open), snowOpen, snowAo);
       reflectedLight.directDiffuse *= 1.0 - 0.35 * shade;
     }`
  );

  // Near-white terrain (snow, ice) is dimmed in bright light so its shading
  // stays visible instead of clipping to flat white (#74).
  shader.fragmentShader = shader.fragmentShader.replace(
    `#include <color_fragment>`,
    `#include <color_fragment>
     #ifdef GRASS_BLADES
     // (grass.js: an upright blade isn't a cliff)
     landFace = vec3(0.0, 1.0, 0.0);
     #else
     landFace = normalize(cross(dFdx(vWorldPosition), dFdy(vWorldPosition)));
     if (landFace.y < 0.0) landFace = -landFace;
     #endif
     // Snow settling on the ground as it does on the roads, from a little
     // south of the plane on northward (it always snows more to the north)
     if (uRoadSnow > 0.001) {
       float settled = smoothstep(0.0, 1.0, uRoadSnow)
                     * smoothstep(0.35, 0.8, landFace.y)
                     * smoothstep(${(WATER_LEVEL + 1).toFixed(1)}, ${(WATER_LEVEL + 5).toFixed(1)}, vWorldPosition.y)
                     * (1.0 - smoothstep(1500.0, 5000.0, vWorldPosition.z - cameraPosition.z))
                     * (1.0 - smoothstep(6000.0, 9500.0, vDistanceXZ));
       diffuseColor.rgb = mix(diffuseColor.rgb, SETTLED_SNOW, 0.9 * settled);
     }
     float snowWhiteness = smoothstep(0.55, 0.85, min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)));
     diffuseColor.rgb *= mix(vec3(1.0), uSnowExposure, snowWhiteness);
     ${ChillFlightLogic.TEXTURES !== false ? 'terrainSurfaceDetail(diffuseColor.rgb, snowWhiteness);' : ''}
     #ifdef GRASS_SHEEN
     {
       // Grass (green) and wheat fields (yellow, as in grass.js)
       vec3 sc = diffuseColor.rgb;
       float sheenRatio = sc.g / max(sc.r, 1e-3);
       float sheenGreen = max(
         smoothstep(0.015, 0.06, sc.g - max(sc.r, sc.b)),
         smoothstep(0.22, 0.32, min(sc.r, sc.g) - sc.b) * smoothstep(0.75, 0.82, sheenRatio) * smoothstep(1.16, 1.1, sheenRatio));
       float sheenFade = 1.0 - smoothstep(2500.0, 6000.0, vDistanceXZ);
       diffuseColor.rgb *= 1.0 + 0.12 * grassGust(vWorldPosition.xz, uTime) * sheenGreen * sheenFade;
     }
     #endif
     #ifdef ANIME_TERRAIN
       animeTerrainColor(diffuseColor.rgb);
     #endif`
  );

  shader.fragmentShader = shader.fragmentShader.replace(
    'void main() {',
    `uniform highp sampler2D uTerrainNoiseTex;
    float terrainHash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    float terrainNoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return texture2D(uTerrainNoiseTex, (i + f + 0.5) / ${TERRAIN_NOISE_SIZE}.0).r;
    }
    float terrainFbm2(vec2 p) {
      float v = terrainNoise(p) * 0.62;
      p = mat2(0.8, -0.6, 0.6, 0.8) * p * 2.07 + vec2(17.3, 9.1);
      return v + terrainNoise(p) * 0.38;
    }
    #if !defined(PLAIN_LAND) && !defined(ANIME_TERRAIN)
    float terrainPlaya(vec2 p) {
      vec2 ip = floor(p);
      vec2 fp = fract(p);
      float d1 = 8.0;
      float d2 = 8.0;
      for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
          vec2 g = vec2(float(i), float(j));
          vec2 cell = ip + g;
          vec2 o = vec2(terrainHash(cell), terrainHash(cell + vec2(37.2, 11.7)));
          vec2 r = g + (0.14 + 0.72 * o) - fp;
          float d = dot(r, r);
          if (d < d1) {
            d2 = d1;
            d1 = d;
          } else if (d < d2) {
            d2 = d;
          }
        }
      }
      return sqrt(d2) - sqrt(d1);
    }
    #endif
    // Surface detail for temperate ground, desert landforms, steep rock cliffs,
    // and wind-sculpted snow, faded out with distance and clamped by screen-space
    // derivatives so distant terrain stays clean.
    void terrainSurfaceDetail(inout vec3 c, float snowW) {
      vec2 wp = vWorldPosition.xz;
      vec3 faceN = landFace;
      float upY = faceN.y;
      float nonSnow = 1.0 - snowW;
      float desertSand = smoothstep(0.06, 0.14, c.r - c.g) * smoothstep(0.06, 0.14, c.g - c.b) * smoothstep(0.45, 0.65, c.r)
                       * smoothstep(7500.0, 9000.0, wp.y); // not on beaches elsewhere
      float nonDesert = (1.0 - smoothstep(7500.0, 12000.0, wp.y)) * (1.0 - desertSand);
      float green = smoothstep(0.015, 0.08, c.g - max(c.r, c.b));
      float foot = length(fwidth(wp));
      float yFoot = length(vec2(dFdx(vWorldPosition.y), dFdy(vWorldPosition.y)));

      // Close-range temperate ground mottling (soil, rock & meadow patches)
      float groundFade = (1.0 - smoothstep(350.0, 1800.0, vDistanceXZ)) * smoothstep(0.55, 0.80, upY) * nonSnow;
      #ifndef ANIME_TERRAIN
        groundFade *= nonDesert;
      #endif
      if (groundFade > 0.005) {
        float fineAA = 1.0 - smoothstep(0.8, 3.2, foot);
        #ifdef ANIME_TERRAIN
          // Brush strokes: long one way, short across
          vec2 brush = mat2(0.8, -0.6, 0.6, 0.8) * wp;
          float medPatch = terrainNoise(brush * vec2(0.011, 0.04)) * 0.6 + terrainNoise(brush * vec2(0.04, 0.13) + 5.7) * 0.4 - 0.5;
        #else
          float medPatch = terrainNoise(wp * 0.028) * 0.6 + terrainNoise(wp * 0.095 + 5.7) * 0.4 - 0.5;
        #endif
        float fineGrain = (terrainNoise(wp * 0.32 + 13.4) - 0.5) * fineAA;
        #ifndef ANIME_TERRAIN
          vec3 meadowTint = mix(vec3(0.93, 0.98, 1.04), vec3(1.07, 1.03, 0.91), smoothstep(-0.25, 0.25, medPatch));
          c = mix(c, c * meadowTint, green * groundFade * 0.45);
        #endif
        #ifdef ANIME_TERRAIN
          // (bolder, or a big bare slope is one flat green)
          float modAmt = medPatch * 0.34 + fineGrain * 0.12;
        #else
          float modAmt = medPatch * 0.13 + fineGrain * 0.10;
        #endif
        c *= 1.0 + modAmt * groundFade;
      }

      #ifndef ANIME_TERRAIN
      // Macro rolling-hill hue modulation across temperate grasslands (~300-1200 m):
      // sunlit ridges lean warm olive-gold, valley hollows lean cool emerald-teal.
      float grassMacroFade = (1.0 - smoothstep(2600.0, 5800.0, vDistanceXZ)) * green * nonSnow * nonDesert;
      if (grassMacroFade > 0.005) {
        float macroNoise = terrainFbm2(wp * 0.0014 + vec2(3.7, 11.2)) * 0.72
                         + terrainNoise(wp * 0.0042 + vec2(19.1, 6.4)) * 0.28;
        float crestBias = smoothstep(55.0, 260.0, vWorldPosition.y) * 0.26 - 0.11;
        float hueShift = clamp(macroNoise + crestBias, 0.0, 1.0);
        vec3 coolHollow = vec3(0.83, 0.99, 1.13);
        vec3 warmCrest = vec3(1.14, 1.06, 0.78);
        c = mix(c, c * mix(coolHollow, warmCrest, smoothstep(0.20, 0.80, hueShift)), grassMacroFade * 0.65);
        c *= 1.0 + (macroNoise - 0.5) * 0.09 * grassMacroFade;
      }
      #endif

      // Desert detail across landforms & ~3 km regions (excludes snow, green
      // vegetation, and neutral grey roadbeds)
      float desertAmt = (1.0 - nonDesert) * nonSnow * (1.0 - green) * smoothstep(0.04, 0.10, c.r - c.b);
      #if defined(ANIME_TERRAIN) && !defined(PLAIN_LAND)
      // (anime's desert: broad warm and cool washes, and the red walls' layers)
      float desertFade = (1.0 - smoothstep(1500.0, 3600.0, vDistanceXZ)) * desertAmt;
      if (desertFade > 0.004) {
        float broad = (terrainFbm2(wp * 0.011 + 3.1) - 0.5) * (1.0 - smoothstep(8.0, 26.0, foot));
        c *= mix(vec3(1.0), mix(vec3(0.92, 0.948, 1.012), vec3(1.08, 1.038, 0.945), smoothstep(-0.27, 0.27, broad)), desertFade * 0.8);
        float looseSand = smoothstep(0.30, 0.42, c.g / max(c.r, 1e-3)) * smoothstep(0.58, 0.82, upY);
        float slopeRock = (1.0 - looseSand) * (1.0 - 0.78 * smoothstep(0.78, 0.95, upY));
        float strataY = vWorldPosition.y * 0.14 + broad * 3.0;
        float strata = (sin(strataY) * 0.68 + sin(strataY * 2.6 + 1.1) * 0.32) * (1.0 - smoothstep(2.5, 8.5, yFoot));
        c *= mix(vec3(1.0), mix(vec3(0.915, 0.94, 0.98), vec3(1.085, 1.045, 0.97), 0.5 + 0.5 * strata), slopeRock * desertFade * 0.78);
      }
      #elif !defined(PLAIN_LAND)
      float desertMidFade = (1.0 - smoothstep(1500.0, 3600.0, vDistanceXZ)) * desertAmt;
      if (desertMidFade > 0.004) {
        float gRatio = c.g / max(c.r, 1e-3);
        float bRatio = c.b / max(c.r, 1e-3);
        float looseSand = smoothstep(0.30, 0.42, gRatio) * smoothstep(0.58, 0.82, upY);
        float paleBasin = smoothstep(0.28, 0.36, bRatio) * smoothstep(0.988, 0.998, upY) * smoothstep(40.8, 41.4, vWorldPosition.y);
        float desertNearFade = (1.0 - smoothstep(220.0, 850.0, vDistanceXZ)) * desertAmt;

        // 1. Regional shift (~3 km scale) between sun-baked mineral scrubland (0)
        //    and gently wind-drifted sand seas (1)
        float duneRegion = smoothstep(0.32, 0.68, terrainFbm2(wp * 0.00032 + vec2(5.3, 11.7)));

        float broadAA = 1.0 - smoothstep(8.0, 26.0, foot);
        float medAA = 1.0 - smoothstep(1.8, 6.0, foot);
        float mineralBroad = (terrainFbm2(wp * 0.011 + 3.1) - 0.5) * broadAA;
        float mineralMed = (terrainFbm2(mat2(0.8, -0.6, 0.6, 0.8) * wp * 0.042 + 19.4) - 0.5) * medAA;

        vec2 wd = normalize(vec2(0.86, 0.51));
        vec2 wpPerp = vec2(-wd.y, wd.x);
        float warp = (terrainFbm2(wp * 0.0045) - 0.5) * 75.0;
        float windWash = (terrainFbm2(vec2(dot(wp, wd) * 0.006, (dot(wp, wpPerp) + warp) * 0.024)) - 0.5) * broadAA;

        float sandWash = mix(mineralBroad, windWash, duneRegion * looseSand);
        vec3 warmCool = mix(vec3(0.92, 0.948, 1.012), vec3(1.08, 1.038, 0.945), smoothstep(-0.27, 0.27, sandWash));
        float flatShare = mix(0.55, 1.0, smoothstep(0.55, 0.88, upY));
        c = mix(c, c * warmCool, desertMidFade * flatShare * 0.85);
        c *= 1.0 + mineralMed * 0.075 * (1.0 - 0.55 * duneRegion * looseSand) * flatShare * desertMidFade;

        // 2. Sedimentary sandstone strata on steeper red-rock canyon & mesa walls
        float slopeRock = (1.0 - looseSand) * (1.0 - 0.78 * smoothstep(0.78, 0.95, upY));
        if (slopeRock > 0.01) {
          float strataAA = 1.0 - smoothstep(2.5, 8.5, yFoot);
          float strataY = vWorldPosition.y * 0.14 + (terrainFbm2(wp * 0.005 + 11.2) - 0.5) * 3.4;
          float strata = (sin(strataY) * 0.68 + sin(strataY * 2.6 + 1.1) * 0.32) * strataAA;
          vec3 rockTint = mix(vec3(0.915, 0.94, 0.98), vec3(1.085, 1.045, 0.97), 0.5 + 0.5 * strata);
          c = mix(c, c * rockTint, slopeRock * desertMidFade * 0.78);
        }

        // 3. Two-scale hairline mud-cracks strictly on flat pale alkali/playa basins
        if (paleBasin > 0.01) {
          float midCellAA = 1.0 - smoothstep(1.3, 4.2, foot);
          float nearCellAA = 1.0 - smoothstep(0.38, 1.25, foot);
          vec2 warpWp = wp + (terrainFbm2(wp * 0.03) - 0.5) * 6.5;
          float midSeam = 1.0 - smoothstep(0.0, 0.085, terrainPlaya(warpWp * 0.075));
          float nearSeam = 1.0 - smoothstep(0.0, 0.10, terrainPlaya(warpWp * 0.22 + 8.4));
          float seam = midSeam * 0.06 * midCellAA * desertMidFade + nearSeam * 0.07 * nearCellAA * desertNearFade;
          c *= 1.0 - seam * paleBasin;
        }

        // 4. Crisp sub-meter mineral sand micro-grain up close (no corduroy stripes)
        if (desertNearFade > 0.004) {
          float fineAA = 1.0 - smoothstep(0.22, 0.72, foot);
          float sandGrain = (terrainFbm2(wp * 1.45 + 7.7) - 0.5) * fineAA;
          c *= 1.0 + sandGrain * 0.08 * mix(0.6, 1.0, looseSand) * desertNearFade;
        }
      }

      #endif

      // (Anime paints ordinary cliffs its own way, in animeTerrainColor, and
      // keeps its snow plain)
      #if !defined(ANIME_TERRAIN) || !defined(PLAIN_LAND)
      // Steep non-desert rock cliffs (Falls, Volcano basalt, alpine crags,
      // coastal headlands, alien walls): subtle weathered crags, shifting to
      // vertical columnar basalt flutes inside East Alien (X > 42000).
      float nonDesertRock = (1.0 - smoothstep(0.58, 0.84, upY)) * nonSnow * (1.0 - green) * (1.0 - desertAmt);
      float rockFade = (1.0 - smoothstep(1400.0, 3800.0, vDistanceXZ)) * nonDesertRock;
      #ifdef ANIME_TERRAIN
        rockFade *= smoothstep(42000.0, 50000.0, wp.x);
      #endif
      if (rockFade > 0.005) {
        float cragAA = 1.0 - smoothstep(2.0, 7.5, max(foot, yFoot));
        // Along the wall: world x or z, whichever the face runs closer to
        // (following the face itself sparkles far from the world's middle)
        float alongWall = abs(faceN.x) > abs(faceN.z) ? wp.y : wp.x;
        #ifdef ANIME_TERRAIN
        vec3 rockTint = vec3(1.0);
        float rockMod = 0.0;
        #else
        vec2 wallUV = vec2(alongWall, vWorldPosition.y);
        float crag = (terrainFbm2(wallUV * 0.022 + vec2(3.1, 13.7)) - 0.5) * cragAA;
        vec3 rockTint = mix(vec3(0.88, 0.93, 1.05), vec3(1.10, 1.04, 0.94), clamp(0.5 + 0.55 * crag, 0.0, 1.0));
        float rockMod = crag * 0.14;
        #endif
        #ifndef PLAIN_LAND
        float eastAlien = smoothstep(42000.0, 50000.0, wp.x);
        if (eastAlien > 0.005) {
          float colAA = 1.0 - smoothstep(1.8, 7.2, foot);
          float jointAA = 1.0 - smoothstep(2.4, 8.5, yFoot);
          float along = mod(alongWall, 1024.0);
          float phase = along * 0.22 + sin(along * 0.045) * 0.35;
          float column = floor(phase / 3.14159);
          float flute = abs(sin(phase));
          float groove = 1.0 - smoothstep(0.06, 0.28, flute);
          float colFace = smoothstep(0.24, 0.90, flute) * (0.54 + 0.46 * terrainHash(vec2(column, 7.3)));
          float joint = 1.0 - smoothstep(0.04, 0.16, abs(sin(vWorldPosition.y * 0.15 + terrainHash(vec2(column, 19.1)) * 2.4)));
          vec3 basaltTint = mix(vec3(0.72, 0.86, 1.05), vec3(0.95, 1.08, 1.15), colFace);
          float basaltMod = (colFace - 0.42) * 0.24 * colAA - (groove * 0.26 * colAA + joint * 0.11 * jointAA);
          rockTint = mix(rockTint, basaltTint, eastAlien);
          rockMod = mix(rockMod, basaltMod, eastAlien);
        }
        #endif
        c = mix(c, c * rockTint, rockFade * 0.74);
        c *= 1.0 + rockMod * rockFade;
      }
      #endif

      #ifndef ANIME_TERRAIN
      // Wind-sculpted snow sastrugi & frost grain across alpine snowfields and
      // the frozen north: windward ramps lean downwind (adapted from wobble-fx
      // drifts.mjs) with steeper cool-shaded leeward ridges at 0 extra taps.
      float snowFade = snowW * (1.0 - smoothstep(1100.0, 3200.0, vDistanceXZ)) * smoothstep(0.42, 0.78, upY);
      if (snowFade > 0.005) {
        float driftAA = 1.0 - smoothstep(4.5, 16.0, foot);
        float fineSnowAA = 1.0 - smoothstep(1.2, 4.2, foot);
        vec2 swd = normalize(vec2(0.89, 0.45));
        vec2 swp = vec2(-swd.y, swd.x);
        float sWarpRaw = terrainFbm2(wp * 0.0038 + vec2(4.2, 8.6)) - 0.5;
        float sastrugi = (terrainFbm2(vec2(dot(wp, swd) * 0.0055 - sWarpRaw * 0.55, (dot(wp, swp) + sWarpRaw * 58.0) * 0.022)) - 0.5) * driftAA;
        float shaped = sastrugi + sastrugi * abs(sastrugi) * 1.15 - 0.04 * driftAA;
        float frost = (terrainNoise(wp * 0.16 + 21.3) - 0.5) * fineSnowAA;
        vec3 snowTint = mix(vec3(0.84, 0.92, 1.11), vec3(1.07, 1.04, 0.95), smoothstep(-0.28, 0.28, shaped));
        c = mix(c, c * snowTint, snowFade * 0.95);
        c *= 1.0 + (shaped * 0.14 + frost * 0.05) * snowFade;
      }
      #endif
    }
    void main() {`
  );

  // Anime style: painterly variation in the greens
  if (ART_PAINTED) {
    shader.fragmentShader = shader.fragmentShader.replace(
      'void main() {',
      `// Greens drift between warm yellow-green and cool blue-green in broad
      // washes, with smaller lighter and darker patches like uneven paint.
      // Only vegetation (green-dominant colors) changes, and the variation
      // fades out with distance before the distant terrain ring.
      void animeTerrainColor(inout vec3 c) {
        vec2 wp = vWorldPosition.xz;
        float fade = 1.0 - smoothstep(3000.0, 7000.0, vDistanceXZ);
        float green = smoothstep(0.02, 0.1, c.g - max(c.r, c.b)) * fade;
        float wash = terrainNoise(wp / 900.0) * 0.65 + terrainNoise(wp / 330.0 + 7.3) * 0.35;
        // (deep, rich greens with darker values, not lime: sun-warmed
        // yellow-greens and shaded blue-greens)
        vec3 warm = c * vec3(1.03, 1.03, 0.78);
        vec3 cool = c * vec3(0.72, 0.9, 0.94);
        c = mix(c, mix(cool, warm, smoothstep(0.25, 0.75, wash)), green * 0.85);
        c *= mix(1.0, mix(0.74, 1.08, terrainNoise(wp / 180.0 + 31.7)), green);
        // Beaches pale toward warm ivory instead of glowing orange in sun
        float shore = 1.0 - smoothstep(${(WATER_LEVEL + 6).toFixed(1)}, ${(WATER_LEVEL + 22).toFixed(1)}, vWorldPosition.y);
        float beach = smoothstep(0.08, 0.2, c.r - c.b) * smoothstep(0.0, 0.06, c.g - c.b) * (1.0 - green) * shore;
        // Sand and bare earth drift between ochre and umber in the same broad
        // washes, or a desert is one flat sheet of orange
        float earth = smoothstep(0.08, 0.2, c.r - c.b) * (1.0 - green) * (1.0 - beach) * fade;
        c = mix(c, c * mix(vec3(0.84, 0.91, 1.0), vec3(0.95, 1.05, 1.02), smoothstep(0.3, 0.7, wash)), earth);
        // (and toward dusty cream and clay: pure orange blows out in sun)
        float earthLuma = dot(c, vec3(0.299, 0.587, 0.114));
        c = mix(c, earthLuma * mix(vec3(1.12, 0.9, 0.55), vec3(1.05, 0.97, 0.56), smoothstep(0.3, 0.7, wash)), earth * 0.7);
        // Dry, yellow meadows calm to a soft gold-green instead of glowing
        // lemon in sun (not sand or plowed earth, which are redder)
        float dry = smoothstep(0.1, 0.25, min(c.r, c.g) - c.b) * (1.0 - smoothstep(0.04, 0.12, c.r - c.g))
                  * (1.0 - shore) * fade;
        c = mix(c, c * vec3(0.76, 0.86, 1.05), dry);
        c = mix(c, dot(c, vec3(0.299, 0.587, 0.114)) * vec3(1.1, 1.03, 0.86) + 0.04, beach * 0.6);
        // Pale mauve ground by the water (swamp islets) goes to dry reed
        // instead of candy pink. Only round the swamp: snowy shores and the
        // alien coasts' purple rock are just as mauve
        float bayou = smoothstep(-20000.0, -19000.0, wp.x) * (1.0 - smoothstep(1200.0, 2200.0, wp.x))
                    * smoothstep(6000.0, 6600.0, wp.y) * (1.0 - smoothstep(10800.0, 11800.0, wp.y));
        float mauve = smoothstep(-0.02, 0.02, c.r - c.g) * (1.0 - smoothstep(0.12, 0.2, c.r - c.g))
                    * (1.0 - smoothstep(0.02, 0.1, c.g - c.b)) * shore * bayou;
        c = mix(c, dot(c, vec3(0.299, 0.587, 0.114)) * vec3(0.96, 0.98, 0.72), mauve);
        // Pale sand sits a little darker, so its washes and shadows show in
        // full sun instead of clipping to white
        float pale = smoothstep(0.6, 0.85, dot(c, vec3(0.299, 0.587, 0.114)));
        c *= 1.0 - 0.18 * pale * max(beach, earth);
        #ifndef GRASS_BLADES
        // Cliffs read as painted rock: the grass and sand colors that smear
        // down a steep face from its brink and foot turn to a warm stone
        // (rock keeps a little of its own hue, so red canyon walls stay red),
        // in tall brush strokes running down the face
        float cliff = (1.0 - smoothstep(0.5, 0.7, landFace.y))
                    * (1.0 - smoothstep(0.55, 0.8, min(c.r, min(c.g, c.b))))
                    // (dark rock stays as it is: the volcano's charcoal, the
                    // alien lands' purple basalt)
                    * smoothstep(0.24, 0.42, dot(c, vec3(0.299, 0.587, 0.114)));
        if (cliff > 0.01) {
          // (along the wall: world x or z, whichever it runs closer to,
          // wrapped to the noise's own repeat; big coordinates sparkle)
          float alongWall = abs(landFace.x) > abs(landFace.z) ? wp.y : wp.x;
          float stroke = terrainNoise(vec2(mod(alongWall, ${TERRAIN_NOISE_SIZE * 9}.0) / 9.0,
                                           mod(vWorldPosition.y, ${TERRAIN_NOISE_SIZE * 80}.0) / 80.0));
          // (far off, strokes this fine would shimmer)
          stroke = mix(stroke, 0.5, smoothstep(1500.0, 4000.0, vDistanceXZ));
          float l = dot(c, vec3(0.299, 0.587, 0.114));
          float keepHue = mix(0.45, 0.1, smoothstep(0.0, 0.08, c.g - max(c.r, c.b)));
          vec3 stone = mix(vec3(l) * vec3(1.08, 0.99, 0.86), c, keepHue) * (0.86 + 0.28 * stroke);
          c = mix(c, stone, cliff * 0.9);
        }
        #endif
      }
      void main() {`
    );
    // Rock planes: the facets' own directions shade bare rock on top of the
    // smooth stepped lighting, continuously, so ridges and gullies read in
    // sun and in shade alike (smooth shading alone made mountains blobs);
    // sunlit rock a touch warm, shaded rock a touch cool
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      #ifndef GRASS_BLADES
      {
        vec3 faceN = landFace;
        // Bare rock only: steep, and neither vegetation (green-dominant)
        // nor snow (near-white)
        vec3 albedo = diffuseColor.rgb;
        float green = smoothstep(0.02, 0.1, albedo.g - max(albedo.r, albedo.b));
        float white = smoothstep(0.55, 0.8, min(albedo.r, min(albedo.g, albedo.b)));
        float rock = (1.0 - smoothstep(0.72, 0.86, faceN.y)) * (1.0 - green) * (1.0 - white);
        float sunFace = dot(faceN, uSunDirection);
        float lit = 0.78 + 0.34 * smoothstep(-0.3, 0.7, sunFace);
        float sky = 0.86 + 0.32 * smoothstep(-0.2, 0.8, faceN.y * 0.6 + sunFace * 0.4);
        reflectedLight.directDiffuse *= mix(vec3(1.0), vec3(1.1, 1.02, 0.88) * lit, rock);
        reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(0.92, 0.94, 1.1) * sky, rock);
      }
      #endif`
    );
  } else {
    // Low-poly style: keep shadowed volcanic/alpine cliffs sculpted with cool
    // sky-bounce facet readability (instead of flat charcoal silhouettes) and
    // lift shadowed snow & ice toward crisp glacial powder-blue against warm
    // sunlit crests.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      {
        vec3 faceN = landFace;
        vec3 albedo = diffuseColor.rgb;
        float green = smoothstep(0.02, 0.10, albedo.g - max(albedo.r, albedo.b));
        float white = smoothstep(0.55, 0.82, min(albedo.r, min(albedo.g, albedo.b)));
        float rock = (1.0 - smoothstep(0.64, 0.84, faceN.y)) * (1.0 - green) * (1.0 - white);
        float dayFac = smoothstep(-0.18, 0.12, uSunDirection.y);
        if (rock > 0.005) {
          vec3 skyBiasDir = normalize(vec3(uSunDirection.x, 0.42, uSunDirection.z));
          float facetSky = 0.76 + 0.46 * smoothstep(-0.35, 0.75, faceN.y * 0.48 + dot(faceN, skyBiasDir) * 0.52);
          float sunlit = smoothstep(-0.15, 0.65, dot(faceN, uSunDirection));
          reflectedLight.directDiffuse *= mix(vec3(1.0), vec3(1.07, 1.01, 0.91), rock * sunlit * 0.75);
          reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(0.90, 0.95, 1.12) * facetSky, rock * 0.85);
        }
        if (white > 0.005) {
          float snowSun = smoothstep(-0.10, 0.65, dot(faceN, uSunDirection));
          vec3 coolSnowBounce = mix(vec3(0.84, 0.94, 1.18), vec3(0.80, 0.95, 1.22), dayFac);
          float snowRelief = 0.88 + 0.26 * smoothstep(0.25, 0.95, faceN.y);
          // Forward-scattering sheen on snow viewed toward a low sun (direction evaluated per vertex)
          float fwd = vSnowFwd * (0.35 + 0.65 * snowSun);
          reflectedLight.directDiffuse *= mix(vec3(1.0), vec3(1.05, 1.02, 0.94) + vec3(0.42, 0.34, 0.18) * fwd, white * snowSun * dayFac * 0.65);
          reflectedLight.indirectDiffuse *= mix(vec3(1.0), coolSnowBounce * snowRelief, white * 0.80);
          reflectedLight.indirectDiffuse += albedo * vec3(0.14, 0.12, 0.07) * fwd * white * dayFac;
        }
        // Wet-rock & shoreline-to-cliff base contact AO so steep headlands
        // sit solidly anchored in coves and valleys (zero effect on flat beaches).
        float steepness = 1.0 - smoothstep(0.52, 0.86, faceN.y);
        float shoreBase = (1.0 - smoothstep(${WATER_LEVEL.toFixed(1)}, ${(WATER_LEVEL + 26.0).toFixed(1)}, vWorldPosition.y))
                        * smoothstep(${(WATER_LEVEL - 2.0).toFixed(1)}, ${(WATER_LEVEL + 1.5).toFixed(1)}, vWorldPosition.y);
        if (steepness * shoreBase > 0.005) {
          float baseW = steepness * shoreBase;
          reflectedLight.indirectDiffuse *= 1.0 - 0.30 * baseW;
          reflectedLight.directDiffuse *= 1.0 - 0.16 * baseW;
        }
        // Warm golden-hour grazing rim on sunlit elevated ridges and cliffs
        // (strictly gated to low-sun dawn/dusk; zero at noon and night).
        float goldenHour = smoothstep(-0.04, 0.14, uSunDirection.y) * (1.0 - smoothstep(0.24, 0.50, uSunDirection.y));
        if (goldenHour > 0.005) {
          vec3 vDir = normalize(cameraPosition - vWorldPosition);
          float grazing = pow(1.0 - clamp(dot(faceN, vDir), 0.0, 1.0), 2.1);
          float sunFace = smoothstep(-0.12, 0.60, dot(faceN, uSunDirection));
          float ridgeLift = smoothstep(55.0, 210.0, vWorldPosition.y);
          float rimAmt = goldenHour * grazing * sunFace * ridgeLift * (0.45 + 0.55 * steepness);
          reflectedLight.directDiffuse += albedo * vec3(1.25, 0.72, 0.32) * rimAmt * 0.42;
        }
      }`
    );
  }

  shader.fragmentShader = shader.fragmentShader.replace(
    `#include <fog_fragment>`,
    `
     #if !defined(PLAIN_LAND) || defined(GRASS_BLADES)
     #ifndef GRASS_BLADES
     // Volcano caldera twilight & night ember glow around (-5000, 5000):
     // upward magma bounce inside the crater throat, warm rim halo along the
     // summit crest, and glowing radial volcanic fissures at dusk and night.
     {
       vec2 vd = vWorldPosition.xz - vec2(-5000.0, 5000.0);
       float vDistSq = dot(vd, vd);
       if (vDistSq < 340000.0 && vWorldPosition.y > 950.0) {
         float emberNight = 1.0 - smoothstep(-0.08, 0.22, uSunDirection.y);
         if (emberNight > 0.005) {
           float vDist = sqrt(vDistSq);
           vec3 toCrater = normalize(vec3(-vd.x, 0.0, -vd.y) + vec3(1e-4, 0.0, 0.0));
           float inward = smoothstep(-0.15, 0.65, dot(toCrater, landFace));
           float throatGlow = smoothstep(280.0, 55.0, vDist) * (0.42 + 0.58 * inward);
           float rimHalo = smoothstep(420.0, 130.0, vDist) * smoothstep(1380.0, 1820.0, vWorldPosition.y) * 0.52;
           float ang = atan(vd.y, vd.x);
           float veinA = terrainFbm2(vec2(ang * 3.0, vDist * 0.0085) + vec2(3.1, 7.4));
           float veinB = terrainFbm2(vec2(ang * 6.5 + 4.2, vDist * 0.017) + vec2(11.3, 2.9));
           float fissureMask = smoothstep(0.60, 0.84, veinA * 0.65 + veinB * 0.35);
           float fissures = fissureMask * smoothstep(550.0, 140.0, vDist) * smoothstep(1120.0, 1620.0, vWorldPosition.y) * 0.78;
           float emberAmt = clamp(max(throatGlow, max(rimHalo, fissures)), 0.0, 1.0) * emberNight;
           vec3 emberCol = mix(vec3(0.95, 0.16, 0.02), vec3(1.55, 0.56, 0.08), clamp(throatGlow * 1.15 + fissures * 0.45, 0.0, 1.0));
           gl_FragColor.rgb += emberCol * emberAmt * 0.82;
         }
       }
     }
     #endif
     // Mushroom-trip iridescent breeze sheen (mushroom-trip.js): lazy, soft
     // seafoam / orchid / warm-gold gusts drifting slowly across dry land
     if (uTripGround.y > 0.001 && vDistanceXZ < 8500.0) {
       float dryLand = smoothstep(${(WATER_LEVEL + 0.2).toFixed(1)}, ${(WATER_LEVEL + 3.2).toFixed(1)}, vWorldPosition.y);
       if (dryLand > 0.005) {
         float sFade = (1.0 - smoothstep(4500.0, 8500.0, vDistanceXZ)) * dryLand * min(uTripGround.y, 2.5);
         vec2 wp = vWorldPosition.xz;
         float t = uTripGround.z;
         float gust = sin(dot(wp, vec2(0.0026, 0.0015)) - t * 0.28
                        + terrainFbm2(wp * 0.0015 + t * 0.015) * 4.0);
         float palT = 0.5 + 0.5 * sin(dot(wp, vec2(-0.0014, 0.0023)) + t * 0.14);
         vec3 sheenA = vec3(0.18, 1.30, 1.20);
         vec3 sheenB = vec3(1.30, 0.58, 1.36);
         vec3 sheenC = vec3(1.28, 1.20, 0.44);
         vec3 tint = palT < 0.5
           ? mix(sheenA, sheenB, palT * 2.0)
           : mix(sheenB, sheenC, (palT - 0.5) * 2.0);
         float luma = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
         vec3 vivid = clamp(vec3(luma) * tint * 1.14, 0.0, 1.0);
         float amt = (0.28 + 0.72 * smoothstep(-0.85, 0.85, gust)) * sFade;
         gl_FragColor.rgb = mix(gl_FragColor.rgb, vivid, clamp(amt * 0.8, 0.0, 0.92));
       }
     }
     #endif
     #if defined(USE_FOG) && defined(CORNER_HAZE)
       gl_FragColor.rgb = gl_FragColor.rgb * vHaze.a + vHaze.rgb;
     #elif defined(USE_FOG)
       vec3 fogSkyColor = fogSkyColorAt(vWorldPosition);
       
       #ifdef FOG_EXP2
           float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
       #else
           float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
       #endif
       
       float distRatio = vDistanceXZ / uRenderRadius;
       float xzFogFactor = smoothstep(0.9, 0.99, distRatio) * uNearEdgeFade;
       
       float finalFogFactor = max(fogFactor, xzFogFactor);

       float mistHere = groundFogAlong(cameraPosition, vWorldPosition);
       gl_FragColor.rgb = mix(gl_FragColor.rgb,
         groundFogColor(fogSkyColor, cameraPosition, vWorldPosition), mistHere);
       gl_FragColor.rgb = mix(gl_FragColor.rgb, fogSkyColor, finalFogFactor);
     #endif
    `
  );

  shader.vertexShader = UNSHADED_GLSL + shader.vertexShader;
  shader.fragmentShader = UNSHADED_GLSL + shader.fragmentShader;
};

addHeadlightPool(terrainMaterial);

// The same land without the code for what most of it never shows: the
// desert, the eastern alien lands, the volcano, the mushroom trip and lamps.
// The code's sheer size slows an iPhone's graphics chip, even where it isn't
// run. landMaterialAt (terrain-chunks.js) picks one of the two
export const plainTerrainMaterial = terrainMaterial.clone();
plainTerrainMaterial.defines = {
  ...terrainMaterial.defines,
  PLAIN_LAND: '',
  BY_DAY: '',
};
plainTerrainMaterial.onBeforeCompile = terrainMaterial.onBeforeCompile;
plainTerrainMaterial.customProgramCacheKey =
  terrainMaterial.customProgramCacheKey;

// And plain land the shadow map doesn't reach: most of what's in view
export const unshadedTerrainMaterial = plainTerrainMaterial.clone();
unshadedTerrainMaterial.defines = {
  ...plainTerrainMaterial.defines,
  UNSHADED: '',
};
unshadedTerrainMaterial.onBeforeCompile = terrainMaterial.onBeforeCompile;
unshadedTerrainMaterial.customProgramCacheKey =
  terrainMaterial.customProgramCacheKey;

// The water's swell (GLSL), shared with the foam in particles.js so it
// rides the same waves
export const WATER_SWELL_GLSL = `
  // Swell: three waves in different directions with wavelengths that
  // don't line up, so the surface doesn't read as regular stripes.
  // Returns (height, dh/dx, dh/dz), scaled by a slow large-scale
  // variation so different stretches of water differ.
  vec3 swell(vec2 p, float t) {
    float amp = 0.8 + sin(p.x * 0.0002) * cos(p.y * 0.00025) * 0.4;
    vec3 h = vec3(0.0);
    // direction (normalized), wavenumber, speed, amplitude
    vec2 d1 = vec2(0.944, 0.33);  float k1 = 0.018; float a1 = 0.8;
    vec2 d2 = vec2(-0.371, 0.928); float k2 = 0.013; float a2 = 0.6;
    vec2 d3 = vec2(0.664, -0.747); float k3 = 0.031; float a3 = 0.35;
    float p1 = dot(p, d1) * k1 + t;
    float p2 = dot(p, d2) * k2 + t * 0.8;
    float p3 = dot(p, d3) * k3 + t * 1.3;
    h.x = a1 * sin(p1) + a2 * sin(p2) + a3 * sin(p3);
    vec2 grad = a1 * k1 * cos(p1) * d1 + a2 * k2 * cos(p2) * d2 + a3 * k3 * cos(p3) * d3;
    h.yz = grad;
    return h * amp;
  }
`;

// Inject GPU wave math into the water material's vertex shader.
// This replaces the CPU-side per-vertex loop and computeVertexNormals().
waterMaterial.userData.isWater = true;
// A regular function: `this` is the material being compiled. Each water chunk
// has its own clone carrying its depth texture (see attachWaterDepthTexture).
waterMaterial.onBeforeCompile = function (shader) {
  shader.uniforms.uTime = waterUniforms.uTime;
  // The sky's cloud layers, reflected on the water
  shader.uniforms.uNoiseTex = skyUniforms.uNoiseTex;
  shader.uniforms.uCloudNoiseTex = skyUniforms.uCloudNoiseTex;
  shader.uniforms.uSkyTime = skyUniforms.uTime;
  shader.uniforms.uCloudDensity = skyUniforms.uCloudDensity;
  shader.uniforms.uCloudHeight = skyUniforms.uCloudHeight;
  shader.uniforms.uShowClouds = skyUniforms.uShowClouds;
  shader.uniforms.uCloudTypes = skyUniforms.uCloudTypes;
  shader.uniforms.uCloudCover = skyUniforms.uCloudCover;
  shader.uniforms.uSnowDeck = skyUniforms.uSnowDeck;
  shader.uniforms.uAuroraIntensity = skyUniforms.uAuroraIntensity;
  shader.uniforms.uFireworkPos = skyUniforms.uFireworkPos;
  shader.uniforms.uFireworkColor = skyUniforms.uFireworkColor;
  shader.uniforms.uMoonDir = moonlightUniforms.uMoonDir;
  shader.uniforms.uMoonBright = moonlightUniforms.uMoonBright;
  shader.uniforms.uGlitterWarm = waterUniforms.uGlitterWarm;
  shader.uniforms.uWhitecaps = waterUniforms.uWhitecaps;
  shader.uniforms.uWaterReflTex = waterUniforms.uWaterReflTex;
  Object.assign(shader.uniforms, headlightPoolUniforms);
  shader.uniforms.uWaterReflMatrix = waterUniforms.uWaterReflMatrix;
  shader.uniforms.uWaterReflAmt = waterUniforms.uWaterReflAmt;
  shader.uniforms.uPlaneReflWake = waterUniforms.uPlaneReflWake;
  const depth = this.userData.depthUniforms || waterUniforms;
  shader.uniforms.uDepthTex = depth.uDepthTex;
  shader.uniforms.uDepthGridSize = depth.uDepthGridSize;
  shader.uniforms.uCameraPosXZ = terrainUniforms.uCameraPosXZ;
  shader.uniforms.uRenderRadius = terrainUniforms.uRenderRadius;
  shader.uniforms.uNearEdgeFade = terrainUniforms.uNearEdgeFade;

  shader.uniforms.uSunDirection = terrainUniforms.uSunDirection;
  shader.uniforms.uSpecularDir = waterUniforms.uSpecularDir;
  shader.uniforms.uSunColor = waterUniforms.uSunColor;
  shader.uniforms.uTopColor = terrainUniforms.uTopColor;
  shader.uniforms.uBottomColor = terrainUniforms.uBottomColor;
  shader.uniforms.uStormSky = terrainUniforms.uStormSky;
  shader.uniforms.uTripGround = terrainUniforms.uTripGround;
  addAtmosphereUniforms(shader);

  // Add time uniform declaration to the top of the vertex shader
  shader.vertexShader =
    `
        uniform float uDepthGridSize;
        uniform sampler2D uDepthTex;
        varying vec2 vDepthUV;
        uniform vec2 uCameraPosXZ;
        uniform float uRenderRadius;
        varying float vDistanceXZ;
        uniform float uTime;
        uniform vec3 uSunDirection;
        uniform vec3 uTopColor;
        uniform vec3 uBottomColor;
        varying vec3 vWorldPosition;
        varying vec3 vSmoothNormal;
        varying float vSwellHeight;
        // Which way a river runs here, scaled by how much it's in the
        // channel (getRiverFlow; zero on the sea and lakes), then how swampy
        // the water is, 0 to 1 (terrain-gen.js)
        attribute vec3 flow;
        varying vec2 vFlow;
        varying float vSwamp;

        ${WATER_SWELL_GLSL}
    ` +
    TRIP_GROUND_VERTEX_GLSL +
    SKY_TABLE_GLSL +
    FOG_SKY_VERTEX_GLSL +
    shader.vertexShader;

  // Compute swell at the start of main() so MeshBasicMaterial (?theme=basic,
  // ?theme=wireframe), which guards <beginnormal_vertex> behind USE_ENVMAP,
  // still defines swellN and vDepthUV before <begin_vertex>.
  shader.vertexShader = shader.vertexShader
    .replace(
      'void main() {',
      `void main() {
        // Get world position for seamless tiling across chunks
        vec4 worldPosN = modelMatrix * vec4(position, 1.0);

        // Texel centers of the chunk's height grid (vertices span the chunk)
        vec2 gridT = position.xz / ${CHUNK_SIZE.toFixed(1)} + 0.5;
        vDepthUV = (gridT * (uDepthGridSize - 1.0) + 0.5) / uDepthGridSize;
        // Calm the swell in shallow water, so it doesn't rise above low-lying
        // land in thin slivers along the shore.
        float swellCalm = smoothstep(1.0, 6.0, texture2D(uDepthTex, vDepthUV).g * 40.0 - 30.0);

        // Analytical normal from the swell's slope, for correct lighting
        vec3 swellN = swell(worldPosN.xz, uTime) * swellCalm;
        vec3 swellObjNormal = normalize(vec3(-swellN.y, 1.0, -swellN.z));
        vSmoothNormal = normalize(mat3(modelMatrix) * swellObjNormal);`
    )
    .replace(
      `#include <beginnormal_vertex>`,
      `vec3 objectNormal = swellObjNormal;`
    );

  // Inject wave height displacement (replaces the CPU position array modification)
  shader.vertexShader = shader.vertexShader.replace(
    `#include <begin_vertex>`,
    `
        vec3 transformed = vec3(position);
        // (Same vertex as the normal above: reuse its swell)
        transformed.y += swellN.x;
        vSwellHeight = swellN.x;
        vWorldPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vDistanceXZ = length(vWorldPosition.xz - uCameraPosXZ);
        vFlow = flow.xy;
        vSwamp = flow.z;
        float tripWaterLift = tripGroundLiftAt(vWorldPosition.xz, vDistanceXZ);
        #ifdef USE_FOG
          fogSkyVertex(vWorldPosition + vec3(0.0, tripWaterLift, 0.0));
        #endif
        `
  );
  shader.vertexShader = shader.vertexShader.replace(
    `#include <worldpos_vertex>`,
    `#include <worldpos_vertex>
     {
       float tripWLift = tripGroundLiftAt(vWorldPosition.xz, vDistanceXZ);
       if (tripWLift != 0.0) {
         gl_Position += projectionMatrix * (viewMatrix * vec4(0.0, tripWLift, 0.0, 0.0));
       }
     }`
  );

  shader.fragmentShader =
    `
        // By day its short light (addDayLight) has no steps or tint in the anime
        // style, so the full one mustn't either, or it changes as they swap
        #define ANIME_PLAIN_LIGHT
        varying vec2 vDepthUV;
        varying vec2 vFlow;
        varying float vSwamp;
        uniform sampler2D uDepthTex;
        uniform float uTime;
        uniform vec3 uSunDirection;
        uniform vec3 uSpecularDir;
        uniform vec3 uSunColor;
        uniform float uGlitterWarm;
        uniform float uWhitecaps;
        uniform vec3 uTopColor;
        uniform vec3 uBottomColor;
        varying vec3 vWorldPosition;
        varying vec3 vSmoothNormal;
        varying float vSwellHeight;
        uniform float uRenderRadius;
        uniform float uNearEdgeFade;
        varying float vDistanceXZ;
        uniform float uSkyTime;
        uniform float uCloudDensity;
        uniform float uCloudHeight;
        uniform bool uShowClouds;
        uniform float uAuroraIntensity;
        uniform vec4 uFireworkPos;
        uniform vec3 uFireworkColor;
        uniform sampler2D uWaterReflTex;
        uniform mat4 uWaterReflMatrix;
        uniform float uWaterReflAmt;
        uniform vec4 uPlaneReflWake;
        uniform vec3 uHeadlightPos;
        uniform vec3 uHeadlightDir;
        uniform vec3 uHeadlightColor;
        uniform vec2 uHeadlightCone;
        uniform vec2 uHeadlightRange;
    ` +
    HAZE_SUN_GLSL +
    SKY_TABLE_GLSL +
    FAR_SEA_GLSL +
    FOG_SKY_FRAGMENT_GLSL +
    CLOUD_GLSL +
    unlessByDay(AURORA_GLSL) +
    CLOUD_SHADOW_GLSL +
    GROUND_FOG_GLSL +
    `
        // Smith geometric masking for Gaussian wave slopes (after web-ocean):
        // damps grazing-angle specular grazing-lobe spikes physically.
        float lambdaSmith(vec3 w, float sig2) {
          float xz2 = max(dot(w.xz, w.xz), 1e-6);
          float cotT = max(w.y, 0.001) * inversesqrt(xz2);
          float a = cotT / sqrt(2.0 * max(sig2, 1e-6));
          if (a >= 1.6) return 0.0;
          return (1.0 - 1.259 * a + 0.396 * a * a) / (3.535 * a + 2.181 * a * a);
        }
        // Glints: finer, faster ripples that break the sun's path into
        // bright sparkles near the camera
        float waterGlint(vec2 p, float gt, vec3 n, vec3 halfVector) {
          vec2 gp = p * 0.45;
          vec3 glintNormal = normalize(n + vec3(
            sin(dot(gp, vec2(0.7, 0.7)) + gt) + sin(dot(gp, vec2(-0.9, 0.3)) + gt * 1.7),
            0.0,
            sin(dot(gp, vec2(0.2, -0.95)) + gt * 1.3) + sin(dot(gp, vec2(0.6, -0.5)) + gt * 0.9)
          ) * 0.06);
          return pow(max(dot(glintNormal, halfVector), 0.0), 900.0);
        }
        // Flecks of foam on a river, drawn out into short streaks along the
        // current (dir) by sampling the noise a few times upstream
        float flowFlecks(vec2 p, vec2 dir) {
          float s = 0.0;
          for (int i = 0; i < 6; i++) {
            s += noise((p - dir * float(i) * 1.6) * 0.22);
          }
          return smoothstep(0.68, 0.8, s / 6.0);
        }
    ` +
    addDayLight(shader.fragmentShader, '1.0', true, ART_PAINTED);

  // Inject sky reflection, depth color, the sun's glitter path and foam.
  // Runs before the fog (the fog_fragment marker is kept for the fog
  // injection below), so distant water fades into the haze like the land.
  shader.fragmentShader = shader.fragmentShader.replace(
    `#include <fog_fragment>`,
    `
        vec3 viewDir = normalize(cameraPosition - vWorldPosition);
        // Depth below the surface, per pixel from the terrain height grid:
        // exact (foam) and softened over ~200 units (color, transparency).
        vec2 depthSample = texture2D(uDepthTex, vDepthUV).rg * 40.0 - 30.0;
        float vWaterDepth = depthSample.x;
        float softDepth = depthSample.y;

        // Fade opacity near shore based on water depth
        float depthOpacity = smoothstep(0.0, 4.0, softDepth);
        gl_FragColor.a *= depthOpacity;
        // Keep water visibly tinted right up to the true waterline (where
        // the foam is), so the shallows don't vanish and leave the foam line
        // floating on what looks like dry sand.
        gl_FragColor.a = max(gl_FragColor.a, smoothstep(0.05, 1.2, vWaterDepth) * 0.45);

        #if defined(ANIME_WATER) && !defined(BY_DAY)
        // The headlight's pool (addHeadlightPool in constants.js), the only
        // lamp on anime's water: the full code for lamps is long
        {
          vec3 toLamp = uHeadlightPos - vWorldPosition;
          float d = length(toLamp);
          float beam = smoothstep(uHeadlightCone.x, uHeadlightCone.y, dot(-toLamp / max(d, 1e-3), uHeadlightDir));
          gl_FragColor.rgb += vColor.rgb * uHeadlightColor
            * (0.5 * beam * (1.0 - smoothstep(uHeadlightRange.x, uHeadlightRange.y, d)));
        }
        #endif

        // Deep water (open ocean is ~10 units deep) is opaque and deeper blue;
        // the shallows stay clear turquoise.
        float deep = smoothstep(2.0, 9.0, softDepth);
        float shallow = smoothstep(0.3, 1.5, softDepth) * (1.0 - deep);
        vec3 waterLit = gl_FragColor.rgb;
        gl_FragColor.rgb = mix(waterLit, waterLit * vec3(0.24, 0.46, 0.82), deep * 0.7);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, waterLit * vec3(0.55, 1.05, 0.9), shallow * 0.6);
        gl_FragColor.a = mix(gl_FragColor.a, 1.0, deep * 0.9);
        // Swamp water is still and murky: nearly opaque however shallow, and
        // no shore foam. Eased in over the same width as its tea colour, so
        // clear water fades into the swamp rather than meeting it in a line
        float swampWater = smoothstep(0.0, 1.0, vSwamp);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, waterLit, swampWater);
        gl_FragColor.a = mix(gl_FragColor.a, 0.93, swampWater);
        // Under heavy storm overcast the open sea cools and desaturates into
        // moody steel-teal; at night it deepens into midnight ink-navy so the
        // sea matches the sky and lets the moon's silver path stand out.
        float stormSea = smoothstep(0.42, 0.88, uCloudDensity) * deep * (1.0 - swampWater);
        float seaLum = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(seaLum) * vec3(0.56, 0.72, 0.84), stormSea * 0.72);
        float nightSea = (1.0 - smoothstep(-0.18, 0.08, uSunDirection.y)) * deep * (1.0 - swampWater);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * vec3(0.32, 0.44, 0.64), nightSea * 0.68);
        // Coral reefs in the warm shallows (terrain-gen.js reefWeights): as
        // seen from the air, broad soft blotches of dark blue-green under the
        // bright shallow water, mottled inside, a little bluer where
        // the reef weight says so. Colours come from the water's own lit
        // colour so they follow the time of day.
        vec2 reef = texture2D(uDepthTex, vDepthUV).ba;
        // Shallow water out to ~10 deep. Exact depth, not the softened one:
        // that is softened per chunk and steps at chunk edges
        float reefAmount = (reef.x + reef.y)
          * smoothstep(0.0, 0.3, vWaterDepth) * (1.0 - smoothstep(4.0, 10.0, vWaterDepth));
        if (reefAmount > 0.004) {
          vec2 rp = vWorldPosition.xz;
          // Blotches a few hundred units across (smaller read as speckle
          // from the air), their edges wavy
          vec2 warp = vec2(noise(rp * 0.002 + 3.1), noise(rp * 0.002 - 7.4)) * 160.0;
          float n = noise((rp + warp) * 0.006) * 0.68
                  + noise((rp - warp) * 0.022) * 0.32;
          // Separate soft blotches, never a carpet: at most about a third
          // of the shallows even where the reef weight is full
          // (A fixed threshold: one from the reef weight steps with the
          // depth texture's texels and gives the blotches blocky edges)
          const float edge = 0.5;
          float blot = smoothstep(edge, edge + 0.2, n) * smoothstep(0.0, 0.5, reefAmount);
          float core = smoothstep(edge + 0.08, edge + 0.32, n);
          // A darker, deeper shade of the water's own colour (a fixed navy
          // greyed out over green shallows)
          vec3 shallowTint = waterLit * vec3(0.72, 0.86, 0.92);
          vec3 deepTint = waterLit * mix(vec3(0.42, 0.6, 0.7), vec3(0.5, 0.52, 0.72), smoothstep(0.45, 0.75, reef.y / max(reef.x + reef.y, 0.004)));
          vec3 reefColor = mix(shallowTint, deepTint, core);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, reefColor, blot * 0.7);
          gl_FragColor.a = max(gl_FragColor.a, blot * 0.6);
        }

        // Distance and pixel-footprint fades for high-frequency normal ripples
        // (derivatives run outside branches so 2x2 pixel quads stay uniform)
        float nearFade = 1.0 - smoothstep(0.0, 1500.0, vDistanceXZ);
        vec2 dWpX = dFdx(vWorldPosition.xz);
        vec2 dWpY = dFdy(vWorldPosition.xz);
        float footprint = length(abs(dWpX) + abs(dWpY));
        float rippleAA = 1.0 - smoothstep(3.0, 12.0, footprint);
        float rippleFade = nearFade * rippleAA;

        // Wind gusts ("cat's paws", after web-ocean): organic downwind-drifting
        // patches where short ripples and surface roughness are stronger or calmer.
        vec2 windDir = vec2(0.944, 0.33);
        vec2 windCross = vec2(-0.33, 0.944);
        float openSea = deep * (1.0 - swampWater);
        vec2 gustUV = vec2(dot(vWorldPosition.xz, windDir), dot(vWorldPosition.xz, windCross));
        float gustN = noise(gustUV * vec2(0.0014, 0.0026) - vec2(uTime * 0.012, 0.0)) * 0.65
                    + noise(gustUV * vec2(0.0046, 0.0078) - vec2(uTime * 0.022, 3.7)) * 0.35;
        float gust = mix(1.0, mix(0.38, 1.48, smoothstep(0.24, 0.74, gustN)), openSea);
        float chopFade = (1.0 - smoothstep(10.0, 32.0, footprint)) * nearFade * openSea;

        vec3 rippleNormal = vec3(0.0);
        float waveCrestBoost = 0.0;
        if (max(rippleFade, chopFade) > 0.001) {
          // Constant ripple frequency: varying it across space bunches the
          // ripple phases into visible bands. Only their strength varies with
          // wind gusts and sea state.
          const float rippleScale = 0.1;
          const float timeScale = 1.5;
          float perturbStrength = (0.068 + 0.030 * uWhitecaps) * gust;

          // Multi-scale wind waves: medium chop + short capillary ripples
          vec2 pos = vWorldPosition.xz * rippleScale;
          float t = uTime * timeScale;

          float w1 = sin(dot(pos, vec2(0.8, 0.6)) + t);
          float w2 = sin(dot(pos, vec2(-0.6, 0.8)) + t * 1.3);
          float w3 = sin(dot(pos, vec2(0.9, -0.4)) + t * 0.7);
          float w4 = sin(dot(pos * 1.73, vec2(0.41, 0.91)) - t * 1.65);
          // Longer mid-scale chop (~30m wavelength) breaks up glassy flats at mid range
          vec2 cpos = vWorldPosition.xz * 0.032;
          float c1 = sin(dot(cpos, vec2(0.92, 0.39)) + t * 0.55);
          float c2 = sin(dot(cpos, vec2(0.54, -0.84)) + t * 0.42);
          float dx = (w1 * 0.75 - w2 * 0.55 + w3 * 0.85 + w4 * 0.38) * rippleAA
                   + (c1 * 0.62 + c2 * 0.38) * chopFade;
          float dz = (w1 * 0.55 + w2 * 0.75 - w3 * 0.38 + w4 * 0.74) * rippleAA
                   + (c1 * 0.26 - c2 * 0.58) * chopFade;
          rippleNormal = vec3(dx, 0.0, dz) * (perturbStrength * nearFade);
          waveCrestBoost = max(0.0, (c1 * 0.55 + c2 * 0.45) * 0.35) * chopFade;
        }
        vec3 n = normalize(vSmoothNormal + rippleNormal);

        // Specular anti-aliasing: slope variation across the pixel widens the
        // glitter lobe (after web-ocean; derivatives stay outside branches).
        vec2 surfSlope = -n.xz / max(n.y, 0.15);
        vec2 dSlopeX = dFdx(surfSlope);
        vec2 dSlopeY = dFdy(surfSlope);
        float slopeAA = min((dot(dSlopeX, dSlopeX) + dot(dSlopeY, dSlopeY)) * 0.35, 0.055);

        // Under a cloud the water body is duller, SSS dims, and the sun's path goes out
        float waterCloudShade = cloudShadowAt(vWorldPosition);

        #ifndef ANIME_WATER
        // Backlit wave-crest subsurface scattering glow (after web-ocean):
        // sunlight transmitted through thin upper swell crests adds a jewel-like
        // turquoise-emerald glow to the water body underneath the sky reflection.
        float sssSun = smoothstep(0.01, 0.16, uSunDirection.y);
        if (openSea > 0.01 && sssSun > 0.001 && vDistanceXZ < 2400.0) {
          float crest = clamp((vSwellHeight + waveCrestBoost + 0.25) / 1.25, 0.0, 1.0);
          float toSun = max(dot(uSunDirection, -viewDir), 0.0);
          float thin = pow(clamp(0.55 - 0.45 * dot(uSunDirection, n), 0.0, 1.0), 1.8);
          float sssK = crest * crest * (0.30 + 0.70 * pow(toSun, 2.5)) * thin
                     * exp(-vDistanceXZ / 1600.0) * openSea * sssSun;
          vec3 sssCol = mix(vec3(0.05, 0.42, 0.42), vec3(0.10, 0.56, 0.50),
                            smoothstep(0.05, 0.35, uSunDirection.y));
          gl_FragColor.rgb += sssCol * uSunColor * sssK * 1.25 * waterCloudShade;
        }
        #endif

        // Sky reflection (Fresnel): looking down you see the water's color;
        // toward the horizon it mirrors the sky, so the sea takes on the
        // sunset's colors.
        // At grazing angles the visible wave facets are biased toward the viewer
        // (after web-ocean), tilting the effective reflection slightly upward
        // so the horizon line stays crisp and readable.
        vec3 vh = normalize(vec3(viewDir.x, 0.0, viewDir.z) + vec3(1e-5, 0.0, 0.0));
        float sigV = 0.10 + 0.07 * gust * openSea + 0.04 * uWhitecaps;
        float sinV = sqrt(max(1.0 - viewDir.y * viewDir.y, 1e-6));
        float aV = max(viewDir.y, 0.001) / sinV / (1.4142 * sigV);
        float reflTilt = 0.25 * sigV * (1.0 - smoothstep(0.0, 2.5, aV));
        // The large vertex waves have a regular period; tilting the reflection
        // by their full slope shows up as stripes, so they count for less here.
        vec3 reflNormal = normalize(mix(vec3(0.0, 1.0, 0.0), vSmoothNormal, 0.38) + rippleNormal * 0.85 + vh * reflTilt);
        vec3 reflDir = reflect(-viewDir, reflNormal);
        reflDir.y = abs(reflDir.y) * 0.4 + max(reflDir.y, 0.0) * 0.6;
        reflDir = normalize(reflDir);
        // Fresnel from a partially smoothed normal (after web-ocean): keeps
        // grazing reflections coherent instead of breaking into dark flecks,
        // while still capping grazing reflectivity so the horizon reads cleanly.
        vec3 nF = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.45));
        float cosTheta = max(dot(viewDir, nF), 0.06);
        float skyFresnel = 0.04 + 0.96 * pow(1.0 - cosTheta, 5.0);
        vec3 reflected = skyFromTable(reflDir, uSunDirection);
#ifndef BY_DAY
        if (uAuroraIntensity > 0.001 && skyFresnel > 0.04) {
          float auroraReflFade = 1.0 - smoothstep(6000.0, 9500.0, vDistanceXZ);
          if (auroraReflFade > 0.005) {
            float wDither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            vec3 reflAurora = auroraAlong(vWorldPosition, reflDir, uSkyTime, uAuroraIntensity, wDither, 20);
            reflected += reflAurora * (0.95 * auroraReflFade);
          }
        }
#endif
        // Only where the reflection is strong and near enough to resolve clouds
        // before distant water blends into horizon haze and farSeaColor
        float cloudReflFade = 1.0 - smoothstep(5000.0, 7500.0, vDistanceXZ);
        if (uShowClouds && skyFresnel > 0.08 && cloudReflFade > 0.005) {
          vec4 reflClouds = cloudsAlong(vWorldPosition, reflDir, uCloudHeight, uCloudDensity, uSkyTime,
                                        uSunDirection, uTopColor, uBottomColor);
          reflected = mix(reflected, reflClouds.rgb, reflClouds.a * cloudReflFade);
        }
#ifndef BY_DAY
        if (uFireworkPos.w > 0.001) {
          vec3 toFw = uFireworkPos.xyz - vWorldPosition;
          float fwDist2 = dot(toFw.xz, toFw.xz);
          if (fwDist2 < 4500000.0) {
            vec3 fwDirW = normalize(toFw);
            float fwSpec = pow(max(dot(reflDir, fwDirW), 0.0), 22.0);
            float fwFall = exp(-fwDist2 / 1400000.0);
            reflected += uFireworkColor * (uFireworkPos.w * fwFall * (fwSpec * 1.35 + 0.12));
          }
        }
#endif
        float planarStrength = 0.0;
        if (uWaterReflAmt > 0.001) {
          vec4 planarClip = uWaterReflMatrix * vec4(vWorldPosition.x, ${WATER_LEVEL.toFixed(1)}, vWorldPosition.z, 1.0);
          if (planarClip.w > 0.01) {
            vec2 planarUV = (planarClip.xy / planarClip.w) * 0.5 + 0.5;
            // Taper only ripple perturbation near viewport edges so reflections
            // run seamlessly to screen borders without a rectangular edge box
            vec2 edgeTaper = smoothstep(vec2(0.0), vec2(0.06), planarUV)
                           * smoothstep(vec2(1.0), vec2(0.94), planarUV);
            // Horizontal-biased ripple breakup tied to the water's own swell and
            // ripples, calmed right at the waterline so shoreline contact stays tight
            float shoreCalm = smoothstep(0.25, 4.0, softDepth);
            // Damp both swell and fine ripples tightly around the player vehicle
            // when floating or landing so its reflection stays steady instead of
            // shearing sideways as waves pass underneath
            float planeDist = length(vWorldPosition.xz - uPlaneReflWake.xy);
            float vehCalm = 1.0 - uPlaneReflWake.w * (1.0 - smoothstep(14.0, 42.0, planeDist));
            float nearCalm = mix(0.2, 1.0, smoothstep(25.0, 140.0, vDistanceXZ));
            vec2 waveTilt = vSmoothNormal.xz * (0.55 * vehCalm)
                          + rippleNormal.xz * (1.45 * nearCalm * vehCalm);
            vec2 rippleOff = vec2(waveTilt.x * 0.24, waveTilt.y * 0.085)
                           * (0.35 + 0.65 * nearFade) * shoreCalm * edgeTaper;
            vec2 sampleUV = clamp(planarUV + rippleOff, vec2(0.002), vec2(0.998));
            vec4 planarSample = texture2D(uWaterReflTex, sampleUV);
            if (planarSample.a > 0.02) {
              // Un-premultiply against the (0,0,0,0) sky clear so bilinear-filtered
              // distant ridge silhouettes never pick up a dark halo
              vec3 planarRGB = min(planarSample.rgb / planarSample.a, vec3(1.5));
              float edgeAlpha = smoothstep(0.05, 0.75, planarSample.a);
              float calm = (1.0 - uWhitecaps * 0.55) * (1.0 - swampWater * 0.65);
              float distFade = 1.0 - smoothstep(uRenderRadius * 0.65, uRenderRadius * 0.90, vDistanceXZ);
              // Dissolve the vehicle's own reflection smoothly into its wake as
              // water speed builds, keeping distant landscape reflections intact
              float wakeClear = 1.0 - uPlaneReflWake.z * (1.0 - smoothstep(12.0, 28.0, planeDist));
              float pMask = edgeAlpha * uWaterReflAmt * calm * distFade * wakeClear;
              reflected = mix(reflected, planarRGB, pMask);
              planarStrength = pMask;
            }
          }
        }
        float reflMix = max(skyFresnel * 0.85, planarStrength * (0.04 + 0.88 * pow(1.0 - cosTheta, 2.6)));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, reflected, clamp(reflMix, 0.0, 0.88));
        gl_FragColor.a = max(gl_FragColor.a, max(skyFresnel, planarStrength * 0.45) * depthOpacity);

        // Sun glitter path (after web-ocean's anisotropic Gaussian slope
        // distribution with Smith masking and derivative specular AA):
        // steeper slopes along the wind than across crests widen the path
        // organically across wind gusts and keep distant sheen alias-free.
        vec3 halfVector = normalize(uSpecularDir + viewDir);
        vec2 hs = -halfVector.xz / max(halfVector.y, 0.01);
        vec2 dsl = hs - surfSlope;
        float dAlong = dot(dsl, windDir);
        float dCross = dot(dsl, windCross);
        float gustNorm = clamp((gust - 0.38) / 1.10, 0.0, 1.0);
        float baseVar = (0.028 + 0.016 * (1.0 - rippleFade) + 0.014 * uWhitecaps) * mix(0.62, 1.42, gustNorm) * mix(0.84, 1.0, uGlitterWarm) + slopeAA;
        float varAlong = baseVar * 1.45;
        float varCross = baseVar * 0.72;
        float slopeExp = (dAlong * dAlong) / max(varAlong, 1e-5) + (dCross * dCross) / max(varCross, 1e-5);
        float hy2 = max(halfVector.y * halfVector.y, 1e-4);
        float slopePdf = exp(-0.5 * slopeExp) / (6.2831853 * sqrt(max(varAlong * varCross, 1e-8)));
        float Dm = slopePdf / (hy2 * hy2);
        float varMean = 0.5 * (varAlong + varCross);
        float G = 1.0 / (1.0 + lambdaSmith(viewDir, varMean) + lambdaSmith(uSpecularDir, varMean));

        // Glints: finer, faster ripples break the path into bright sparkles
        // near the camera (faded out before they'd alias), modulated by wind gusts.
        float glintFade = 1.0 - smoothstep(250.0, 2600.0, vDistanceXZ);
        // On a river the glints and foam drift downstream with the current
        float flowAmt = length(vFlow);
        vec2 flowOff0 = vec2(0.0), flowOff1 = vec2(0.0);
        float flowW0 = 1.0;
        if (flowAmt > 0.02 && vDistanceXZ < 2500.0) {
          // A flow map: two copies of a pattern, each sliding downstream for
          // a while and then jumping back, cross-faded so neither jump shows
          // (sliding forever would smear the pattern where the river bends)
          float ph = fract(uTime * 0.12);
          flowOff0 = vFlow * ph * 45.0;
          flowOff1 = vFlow * fract(ph + 0.5) * 45.0 + vec2(37.0, 91.0);
          flowW0 = 1.0 - abs(1.0 - 2.0 * ph);
        }
        float sparkle = 1.0;
        if (glintFade > 0.001) {
          float gt = uTime * 2.3;
          float glint;
          #ifndef ANIME_WATER
          if (flowAmt > 0.02) {
            glint = mix(waterGlint(vWorldPosition.xz - flowOff1, gt, n, halfVector),
                        waterGlint(vWorldPosition.xz - flowOff0, gt, n, halfVector), flowW0);
          } else
          #endif
          {
            glint = waterGlint(vWorldPosition.xz, gt, n, halfVector);
          }
          sparkle = mix(1.0, 0.45 + glint * (7.5 + 3.5 * gust), glintFade);
        }

        float pathFresnel = 0.02 + 0.98 * pow(1.0 - max(dot(viewDir, halfVector), 0.0), 5.0);
        float glitter = (Dm * G * pathFresnel / (4.0 * max(viewDir.y, 0.06))) * sparkle * mix(0.24, 0.18, uGlitterWarm);
        #ifdef ANIME_WATER
          // (a gentle shimmer: at full strength it's confetti on calm lakes)
          glitter *= 0.5;
        #endif
        // Low sun: rich gold-amber path; night moon: cool luminous silver ribbon.
        float lowSun = (1.0 - smoothstep(0.04, 0.35, uSpecularDir.y)) * uGlitterWarm;
        vec3 glitterTint = mix(vec3(0.86, 0.93, 1.0), mix(vec3(1.0), vec3(1.0, 0.70, 0.34), lowSun), uGlitterWarm);
        vec3 glitterColor = uSunColor * glitterTint;
        gl_FragColor.rgb *= mix(1.0, waterCloudShade, 0.35);
        gl_FragColor.rgb += glitterColor * min(glitter, 2.8) * waterCloudShade * waterCloudShade;

        // Whitecaps and downwind foam streaks (after web-ocean): stormy seas
        // break into foaming crests and trailing windrow streaks over a subtle
        // submerged bubble halo, dimmed naturally at night.
#ifndef BY_DAY
        #ifdef ANIME_WATER
        // (flat dabs of foam that come and go)
        if (uWhitecaps > 0.01 && vDistanceXZ < 4500.0) {
          vec2 wp = vWorldPosition.xz - windDir * (uTime * 2.2);
          float capN = noise(wp * 0.05) * 0.45 + noise(wp * 0.22) * 0.55;
          float life = fract(uTime / 12.0 + noise(wp * 0.008 + 17.3) * 3.0);
          float bloom = smoothstep(0.0, 0.08, life) * (1.0 - smoothstep(0.2, 0.95, life));
          float capEdge = 0.83 - uWhitecaps * 0.11 + (1.0 - bloom) * 0.10;
          float cap = smoothstep(capEdge, capEdge + 0.05, capN) * bloom * openSea
                    * (1.0 - smoothstep(1400.0, 4500.0, vDistanceXZ));
          float dayFoam = max(smoothstep(-0.14, 0.12, uSunDirection.y), 0.18 + uMoonBright * 0.42);
          float capLight = clamp(dot(waterLit, vec3(0.333)) / max(dot(vColor.rgb, vec3(0.333)), 0.05), 0.0, 1.15) * dayFoam;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.88, 0.93, 0.98) * capLight, cap * 0.62);
        }
        #else
        if (uWhitecaps > 0.01 && vDistanceXZ < 4500.0) {
          vec2 wp = vWorldPosition.xz - windDir * (uTime * 2.2);
          float foamDetailAA = 1.0 - smoothstep(1.2, 4.8, footprint);
          float fineFoam = noise(wp * 0.68 + vec2(3.1, 7.4));
          float capN = noise(wp * 0.05) * 0.38 + noise(wp * 0.22) * 0.44
                     + mix(0.5, fineFoam, foamDetailAA) * 0.18;
          vec2 streakWarp = vec2(noise(wp * 0.018 + 2.3), noise(wp * 0.018 - 5.1)) * 18.0;
          vec2 wpS = wp + streakWarp;
          vec2 streakUV = vec2(dot(wpS, windDir) * 0.022, dot(wpS, windCross) * 0.075);
          float streakN = noise(streakUV) * 0.55 + noise(streakUV * 2.4 + vec2(4.1, 1.7)) * 0.45;
          float life = fract(uTime / 12.0 + noise(wp * 0.008 + 17.3) * 3.0);
          float bloom = smoothstep(0.0, 0.08, life) * (1.0 - smoothstep(0.2, 0.95, life));
          float capEdge = 0.80 - uWhitecaps * 0.11 + (1.0 - bloom) * 0.10;
          float capDist = 1.0 - smoothstep(1400.0, 4500.0, vDistanceXZ);
          // Up close, carve fine lacy pockets inside breaking whitecaps so they
          // read as aerated sea-spray froth rather than smooth round puddles
          float laceMask = mix(1.0, smoothstep(0.24, 0.62, fineFoam) * 0.88 + 0.12, foamDetailAA);
          float crestCap = smoothstep(capEdge, capEdge + 0.06, capN) * bloom * laceMask;
          float lacyBreak = smoothstep(0.38, 0.74, capN) * laceMask;
          float windStreak = smoothstep(0.75 - uWhitecaps * 0.10, 0.90 - uWhitecaps * 0.08, streakN)
                           * lacyBreak * 0.48 * uWhitecaps;
          float cap = clamp(max(crestCap, windStreak), 0.0, 1.0) * openSea * capDist;
          float subBubbles = smoothstep(capEdge - 0.14, capEdge + 0.02, capN) * bloom * openSea * capDist;
          float dayFoam = max(smoothstep(-0.14, 0.12, uSunDirection.y), 0.18 + uMoonBright * 0.42);
          float capLight = clamp(dot(waterLit, vec3(0.333)) / max(dot(vColor.rgb, vec3(0.333)), 0.05), 0.0, 1.15) * dayFoam;
          // Submerged bubbles brighten and tint the water just beneath foam
          gl_FragColor.rgb += vec3(0.07, 0.24, 0.28) * capLight * subBubbles * 0.26;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.88, 0.93, 0.98) * capLight, cap * 0.72);
        }
        #endif

#endif
        // River current: flecks of foam drifting downstream, faded out
        // before they'd shimmer in the distance
        if (flowAmt > 0.02 && vDistanceXZ < 1600.0) {
          vec2 dir = vFlow / flowAmt;
          float flecks = mix(flowFlecks(vWorldPosition.xz - flowOff1, dir),
                             flowFlecks(vWorldPosition.xz - flowOff0, dir), flowW0);
          float fleckFade = (1.0 - smoothstep(250.0, 1600.0, vDistanceXZ)) * smoothstep(0.02, 0.5, flowAmt);
          float fleckLight = clamp(dot(waterLit, vec3(0.333)) / max(dot(vColor.rgb, vec3(0.333)), 0.05), 0.0, 1.2);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.92, 0.96, 1.0) * fleckLight, flecks * fleckFade * 0.4);
        }

        #ifdef ANIME_WATER
        // Painted wave strokes: short light dashes along the crests of the
        // main swell, broken up by noise and drifting with the waves, faded
        // out before they'd shimmer in the distance. Open sea only: the
        // strokes fade in with depth (the open ocean is ~10 units deep;
        // rivers, ponds and most of a lake are shallower), so calm inland
        // water stays calm. Softened in storms and dimmed to moonlight at night.
        if (vDistanceXZ < 2800.0 && softDepth > 8.0) {
          vec2 swellDir = vec2(0.944, 0.33);
          vec2 crestDir = vec2(-0.33, 0.944);
          vec2 wp = vWorldPosition.xz;
          float phase = dot(wp, swellDir) * 0.018 + uTime;
          float strokeDay = max(smoothstep(-0.14, 0.12, uSunDirection.y), 0.14 + uMoonBright * 0.30);
          float strokeFade = (1.0 - smoothstep(600.0, 2800.0, vDistanceXZ))
                           * smoothstep(8.0, 9.5, softDepth)
                           * strokeDay * (1.0 - stormSea * 0.42);
          vec2 sp = vec2(dot(wp, crestDir) / 22.0, dot(wp, swellDir) / 3.0 - uTime * 0.15);
          // (in loose drifts with calm water between, not an even pattern)
          float drift = sin(dot(wp, vec2(0.0061, 0.0023)) + 2.0 * sin(wp.y * 0.0034))
                      + sin(dot(wp, vec2(-0.0027, 0.0074)) + 2.0 * sin(wp.x * 0.0029));
          float crest = smoothstep(0.35, 0.9, sin(phase)) * smoothstep(-0.3, 0.9, drift);
          float lightStroke = smoothstep(0.66, 0.71, noise(sp)) * crest * strokeFade;
          float strokeLight = clamp(dot(waterLit, vec3(0.333)) / max(dot(vColor.rgb, vec3(0.333)), 0.05), 0.0, 1.15);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.88, 0.94, 1.0) * strokeLight, lightStroke * 0.45);
        }
        #endif

        // Shore foam: a white band in the shallowest water that pulses toward
        // the shore, lit like the water so it dims at night. Applied last:
        // foam sits on the surface and doesn't reflect the sky.
        // Distance to shore from depth and how fast depth changes across the
        // surface, so foam hugs every shoreline at the same width whether the
        // bottom drops steeply (islands) or gently (lakes).
        float depthSlope = length(vec2(dFdx(vWaterDepth), dFdy(vWaterDepth)))
                         / max(length(vec2(length(dWpX), length(dWpY))), 0.001);
        float shoreDist = max(vWaterDepth, 0.0) / max(depthSlope, 0.02);
        if (vWaterDepth > 0.0 && swampWater < 0.999 && shoreDist < 34.0) {
          float lightLevel = clamp(dot(waterLit, vec3(0.333)) / max(dot(vColor.rgb, vec3(0.333)), 0.05), 0.0, 1.2);
          float steepCoast = smoothstep(0.14, 0.48, depthSlope);
          float foamNoise = sin(vWorldPosition.x * 0.09 + vWorldPosition.z * 0.07) * 0.5
                          + sin(vWorldPosition.x * -0.05 + vWorldPosition.z * 0.11 + uTime * 0.7) * 0.5;
          float laceNoise = noise(vWorldPosition.xz * 0.065 + vec2(uTime * 0.12, -uTime * 0.08));
          // Rings of foam that move toward the shore (phase rises with distance).
          // Steep rocky headlands get crisper lacy breakers and a subtle aerated
          // seafoam-turquoise wash right behind the surf line.
          float reach = mix(28.0, 34.0, steepCoast);
          float ringWave = 0.5 + 0.5 * sin(uTime * 1.3 + shoreDist * mix(0.30, 0.25, steepCoast) + foamNoise * 1.5);
          float foamRings = smoothstep(mix(0.35, 0.26, steepCoast), 0.78, ringWave)
                          * mix(1.0, 0.55 + 0.65 * laceNoise, steepCoast);
          float foamEdge = 1.0 - smoothstep(mix(3.0, 5.2, steepCoast), mix(8.0, 13.0, steepCoast), shoreDist);
          float foam = (1.0 - smoothstep(mix(12.0, 16.0, steepCoast), reach, shoreDist)) * smoothstep(0.0, 0.05, vWaterDepth)
                     * max(foamRings * mix(0.8, 0.95, steepCoast), foamEdge) * (1.0 - swampWater);
          float surfWash = (1.0 - smoothstep(5.0, 26.0, shoreDist)) * smoothstep(0.05, 0.35, vWaterDepth)
                         * steepCoast * (1.0 - swampWater) * (0.55 + 0.45 * laceNoise);
          vec3 washCol = vec3(0.36, 0.84, 0.88) * lightLevel;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, washCol, surfWash * 0.38);
          vec3 foamCol = vec3(0.95, 0.98, 1.0) * min(lightLevel * mix(1.0, 1.15, steepCoast), 1.25);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, foamCol, clamp(foam * 0.94, 0.0, 0.96));
          gl_FragColor.a = max(gl_FragColor.a, clamp(max(foam * 0.94, surfWash * 0.55), 0.0, 0.98));
        }

        // Where the terrain is right at the surface, the swell pokes the water
        // just above the ground in thin slivers; fade them out so they don't
        // draw lines along the water-level contour across the land.
        gl_FragColor.a *= smoothstep(0.05, 0.6, vWaterDepth);

        // Approaching the draw distance, blend into the distant ring's sea so
        // there's no line where it takes over.
        float farSeaBlend = smoothstep(uRenderRadius * 0.8, uRenderRadius * 0.97, vDistanceXZ) * (1.0 - uNearEdgeFade);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, farSeaColor(viewDir, uSunDirection), farSeaBlend);
        gl_FragColor.a = mix(gl_FragColor.a, 1.0, farSeaBlend * smoothstep(0.05, 0.6, vWaterDepth));

        #ifdef OPAQUE
        // Opaque water (Low): nothing blends, so the fades above can't hide
        // the water where it ends. Cut it off where it would have faded out
        // over land, and write full alpha: the low alpha went straight into
        // the frame and showed up as black rims and speckled shallows along
        // the shores on some GPUs (Macs)
        if (smoothstep(0.05, 0.6, vWaterDepth) < 0.5) discard;
        gl_FragColor.a = 1.0;
        #endif

        #include <fog_fragment>
        `
  );

  shader.fragmentShader = shader.fragmentShader.replace(
    `#include <fog_fragment>`,
    `
     #ifdef USE_FOG
       vec3 fogSkyColor = fogSkyColorAt(vWorldPosition);
       
       #ifdef FOG_EXP2
           float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
       #else
           float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
       #endif
       
       float distRatio = vDistanceXZ / uRenderRadius;
       float xzFogFactor = smoothstep(0.9, 0.99, distRatio) * uNearEdgeFade;
       
       float finalFogFactor = max(fogFactor, xzFogFactor);

       float mistHere = groundFogAlong(cameraPosition, vWorldPosition);
       gl_FragColor.rgb = mix(gl_FragColor.rgb,
         groundFogColor(fogSkyColor, cameraPosition, vWorldPosition), mistHere);
       gl_FragColor.rgb = mix(gl_FragColor.rgb, fogSkyColor, finalFogFactor);
     #endif
    `
  );

  // Anime style: painted wave strokes
  if (ART_PAINTED) {
    shader.fragmentShader = '#define ANIME_WATER\n' + shader.fragmentShader;
  }
};

// Reusable tree geometries for forest instances
export var treeTrunkGeo = paintGeometry(
  new THREE.CylinderGeometry(1.5, 2.5, 14, 6),
  0x5d4037
);
treeTrunkGeo.translate(0, 7, 0);

// Pine tier: a cone whose skirt alternates drooping branch tips
// and notches pulled in and up between them, so each tier reads as a brushy
// fringe rather than a smooth cone
function createPineTier(radius, height, segs, y) {
  const cone = new THREE.ConeGeometry(radius, height, segs);
  const pos = cone.attributes.position;
  const step = (Math.PI * 2) / segs;
  for (let i = 0; i < pos.count; i++) {
    const vy = pos.getY(i);
    const vx = pos.getX(i);
    const vz = pos.getZ(i);
    if (vy > -height / 2 + 1e-4 || vx * vx + vz * vz < 1e-6) continue;
    const k = Math.round(Math.atan2(vz, vx) / step);
    if (Math.abs(k) % 2 === 1) {
      pos.setXYZ(i, vx * 0.62, vy + height * 0.22, vz * 0.62);
    } else {
      pos.setXYZ(i, vx * 1.15, vy - height * 0.12, vz * 1.15);
    }
  }
  cone.computeVertexNormals();
  cone.translate(0, y, 0);
  return cone;
}

function createPineGeometry() {
  // 4 tiers whose skirts end in drooping branch tips (createPineTier), each
  // sinking into the one below so no gaps show; widest at the bottom
  const segs = 8;
  const tiers = [
    [10.5, 12, 14],
    [8.2, 11, 19],
    [6, 10, 24],
    [3.6, 8, 28.5],
  ];
  const parts = tiers.map(([r, h, y]) => createPineTier(r, h, segs, y));
  const pos = [],
    norm = [],
    idx = [];
  let offset = 0;
  for (const g of parts) {
    pos.push(...g.attributes.position.array);
    norm.push(...g.attributes.normal.array);
    for (let i = 0; i < g.index.array.length; i++)
      idx.push(g.index.array[i] + offset);
    offset += g.attributes.position.count;
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geom.setIndex(idx);
  return paintGeometry(geom);
}
export var treeLeavesGeo = createPineGeometry();

// Broadleaf canopy: a core plus smaller lumps spread over a dome, like the
// cloud-shaped trees in Ghibli backgrounds. Each lump keeps its own smooth
// normals, so it catches light and shadow on its own. center and radii (x, y,
// z) describe the dome; lumps of about lumpR sit on its surface, more toward
// the top.
function createLumpCanopy(center, radii, count, lumpR) {
  const parts = [];
  // Few segments: trees are drawn by the thousand (~150 triangles a canopy)
  const core = new THREE.SphereGeometry(1, 6, 3);
  core.scale(radii.x * 0.78, radii.y * 0.78, radii.z * 0.78);
  core.translate(center.x, center.y, center.z);
  parts.push(core);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    // Spread over most of the dome (golden spiral), down its sides so the
    // canopy hangs low around the trunk
    const t = (i + 0.5) / count;
    const y = 1 - t * 1.7;
    const ring = Math.sqrt(Math.max(0, 1 - y * y));
    const a = i * golden;
    // Lumps vary a little in size, bigger near the crown
    const r = lumpR * (0.85 + 0.3 * ((i * 0.618) % 1)) * (1.1 - t * 0.25);
    const lump = new THREE.SphereGeometry(r, 4, 3);
    lump.translate(
      center.x + Math.cos(a) * ring * radii.x * 0.82,
      center.y + y * radii.y * 0.82,
      center.z + Math.sin(a) * ring * radii.z * 0.82
    );
    parts.push(lump);
  }
  const pos = [],
    norm = [],
    idx = [];
  let offset = 0;
  for (const g of parts) {
    pos.push(...g.attributes.position.array);
    norm.push(...g.attributes.normal.array);
    for (let i = 0; i < g.index.array.length; i++)
      idx.push(g.index.array[i] + offset);
    offset += g.attributes.position.count;
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geom.setIndex(idx);
  return paintGeometry(geom);
}

function createDeciduousGeometry() {
  const trunk = paintGeometry(
    new THREE.CylinderGeometry(1.2, 1.8, 12, 6),
    0x5d4037
  );
  trunk.translate(0, 6, 0);

  return {
    trunk,
    leaves: createLumpCanopy(
      new THREE.Vector3(0, 12.5, 0),
      new THREE.Vector3(7, 6.2, 7),
      8,
      3.4
    ),
  };
}
export var deciduousGeos = createDeciduousGeometry();

function createTallDeciduousGeometry() {
  const trunk = paintGeometry(
    new THREE.CylinderGeometry(1.5, 2.2, 16, 6),
    0x5d4037
  );
  trunk.translate(0, 8, 0);

  return {
    trunk,
    leaves: createLumpCanopy(
      new THREE.Vector3(0, 19, 0),
      new THREE.Vector3(5.2, 10.5, 5.2),
      8,
      3.3
    ),
  };
}
export var tallDeciduousGeos = createTallDeciduousGeometry();

export var japaneseMapleGeos = buildJapaneseMapleGeos();
export var cherryBlossomGeos = buildCherryBlossomGeos();
export var sculptedPineGeos = buildSculptedPineGeos();
export var birchGeos = buildBirchGeos();
export var broadleafOakGeos = buildBroadleafOakGeos();
export var oakGeos = buildOakGeos();
export var magnoliaGeos = buildMagnoliaGeos();
export var appleTreeGeos = buildAppleTreeGeos();
export var orchardAppleGeos = buildOrchardAppleGeos();
export var plumTreeGeos = buildPlumTreeGeos();
export var fruitTreeGeos = buildFruitTreeGeos();
export var snowSpruceGeos = buildSnowSpruceGeos();
export var mountainRowanGeos = buildMountainRowanGeos();
export var deadCottonwoodGeo = buildDeadCottonwoodGeo();
export var twistedDeadOakGeo = buildTwistedDeadOakGeo();
const _palmGeos = buildPalmGeos();
export var palmGeos = {
  trunk: _palmGeos.trunk,
  leaves: _palmGeos.leaves,
  fullTrunk: _palmGeos.fullTrunk,
  fullLeaves: _palmGeos.fullLeaves,
};

function createDeadTreeGeometry() {
  const trunk = new THREE.CylinderGeometry(0.5, 1.8, 14, 5);
  trunk.translate(0, 7, 0);

  const b1 = new THREE.CylinderGeometry(0.3, 0.6, 8, 4);
  b1.rotateZ(0.8);
  b1.translate(3, 10, 0);

  const b2 = new THREE.CylinderGeometry(0.3, 0.5, 6, 4);
  b2.rotateZ(-1.1);
  b2.translate(-2, 8, 1);

  const geometries = [trunk, b1, b2];
  const pos = [],
    norm = [],
    idx = [];
  let offset = 0;
  for (const g of geometries) {
    pos.push(...g.attributes.position.array);
    norm.push(...g.attributes.normal.array);
    for (let i = 0; i < g.index.array.length; i++)
      idx.push(g.index.array[i] + offset);
    offset += g.attributes.position.count;
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geom.setIndex(idx);
  return geom;
}
export var deadTreeGeo = createDeadTreeGeometry();

export var treeTrunkMat = createMaterial({
  color: 0xffffff,
  vertexColors: true,
  flatShading: true,
});
// Leaf materials use WHITE as the base color so per-instance colors control the actual appearance
// (Three.js multiplies instance color × material color, so white = identity / no tint)
export var treeLeavesBaseMat = createMaterial({
  color: 0xffffff,
  vertexColors: true,
  flatShading: true,
  foliage: true,
});
export var deadTreeMat = createMaterial({color: 0x8d6e63, flatShading: true});

// Rock geometries and materials
// Big rounded granite boulders on beaches, in the shallows and out on the
// lowlands: a lumpy, weathered ball of radius about 1 with a flattish base
// sunk into the ground (its base is 0.35 below its origin)
function graniteBoulderGeometry(detail, base = -0.35) {
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // The same lump for each copy of a corner, so the faces stay joined
    const h =
      Math.sin(
        Math.round(v.x * 1000) * 0.0129898 +
          Math.round(v.y * 1000) * 0.078233 +
          Math.round(v.z * 1000) * 0.037719
      ) * 43758.5453;
    v.multiplyScalar(0.86 + 0.26 * (h - Math.floor(h)));
    if (v.y < base) v.y = base + (v.y - base) * 0.25;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}
// Anime's rocks are lumpy and shaded round; sharing corners, they have fewer
// than the flat-faced one
export var rockGeo = ART_PAINTED
  ? graniteBoulderGeometry(1, -0.7).scale(3, 3, 3)
  : new THREE.DodecahedronGeometry(3, 0); // Base flat shaded rock
const ROCK_LOOK = {
  color: 0x888888,
  flatShading: true,
  rounded: true,
  diffuseRoughness: 0.65,
};
export var rockMat = createMaterial(ROCK_LOOK);
export var snowRockMat = createMaterial({
  color: 0xdddddd,
  flatShading: true,
  rounded: true,
  diffuseRoughness: 0.65,
});
export var desertRockMat = createMaterial({
  color: 0xd2b48c,
  flatShading: true,
  rounded: true,
  diffuseRoughness: 0.65,
});
export var graniteGeo = graniteBoulderGeometry(1); // 80 triangles
export var graniteFarGeo = graniteBoulderGeometry(0); // 20 triangles
export var graniteMat = createMaterial({
  color: 0x9c8b77,
  flatShading: true,
  rounded: true,
  diffuseRoughness: 0.65,
});

// Sonoran saguaro cactus geometries and vertex-colored material (tree-models.js)
var _cactusGeos = buildCactusGeos();
export var cactusGeo = _cactusGeos.cactusGeo;
export var cactusNearGeo = _cactusGeos.cactusNearGeo;
export var cactusShadowGeo = _cactusGeos.cactusShadowGeo;
export var cactusFarGeo = _cactusGeos.cactusFarGeo;
export var cactusMat = createMaterial({
  color: 0xffffff,
  vertexColors: true,
  flatShading: true,
  roughness: 0.82,
});

// Round hay bale, lying on its side (its axis along x), 5.2 units across
export var hayBaleGeo = (() => {
  const g = new THREE.CylinderGeometry(2.6, 2.6, 3.4, 10);
  g.rotateZ(Math.PI / 2);
  g.translate(0, 2.4, 0);
  return g;
})();
export var hayBaleMat = createMaterial({color: 0xead283, flatShading: true});

// Fallen log, lying along x with a broken branch stub, and a tree stump.
// One bark material for both
export var fallenLogGeo = (() => {
  const log = new THREE.CylinderGeometry(1.1, 1.4, 16, 6);
  log.rotateZ(Math.PI / 2);
  log.translate(0, 1.1, 0);
  const stub = new THREE.CylinderGeometry(0.25, 0.45, 3.2, 4);
  stub.rotateX(-0.9);
  stub.translate(2.5, 2.4, 1);
  return mergeGeometries([log.toNonIndexed(), stub.toNonIndexed()]);
})();
export var stumpGeo = buildStumpGeo();
export var fallenLogMat = createMaterial({color: 0x6e5841, flatShading: true});

// Basking harbour seal hauled out on an ice floe (farm-models.js)
export var sealGeo = buildSealGeo();
export var sealMat = createMaterial({
  color: 0xffffff,
  vertexColors: true,
  flatShading: true,
  roughness: 0.62,
});

// A radio mast on a summit (beacons.js): slim, tapering, in red and white
// bands, its foot sunk a little into the rock
export const MAST_HEIGHT = 70;
export function mastGeometry() {
  const bands = 7;
  const geo = new THREE.CylinderGeometry(
    0.35,
    1.8,
    MAST_HEIGHT,
    3,
    bands,
    true
  );
  geo.translate(0, MAST_HEIGHT / 2 - 3, 0);
  const g = geo.toNonIndexed();
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  // As written (not converted from sRGB; see sky.js colour management)
  const red = new THREE.Color().setHex(0xc23a2e, THREE.LinearSRGBColorSpace);
  const white = new THREE.Color().setHex(0xe8e4dc, THREE.LinearSRGBColorSpace);
  for (let i = 0; i < pos.count; i += 3) {
    const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3 + 3;
    const c = Math.floor((y / MAST_HEIGHT) * bands) % 2 ? white : red;
    for (let j = 0; j < 3; j++) c.toArray(col, (i + j) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// Coastal navigation channel buoy with open 4-leg lattice daymark (farm-models.js)
export var buoyGeos = buildBuoyGeos();
export var buoyTopMat = createMaterial({color: 0x2d3033, flatShading: true});

// Vertex colour a rubble part (one shade a triangle, a little darker where
// wet; under water the rocks keep their own colour and the clear water
// tints them) and add it to parts
function paintRubble(parts, geo, hex) {
  geo = geo.index ? geo.toNonIndexed() : geo;
  // As written (not converted from sRGB; see sky.js colour management)
  const c = new THREE.Color().setHex(hex, THREE.LinearSRGBColorSpace);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const wet = y < 0.1 ? 0.84 : y < 0.8 ? 0.92 : 1;
    for (let j = 0; j < 3; j++) {
      col[(i + j) * 3] = c.r * wet * 0.95;
      col[(i + j) * 3 + 1] = c.g * wet;
      col[(i + j) * 3 + 2] = c.b * wet * 0.93;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.deleteAttribute('uv');
  parts.push(geo);
}
const RUBBLE_PALETTE = [
  0x9b958b, 0xaba395, 0x8a857c, 0xb3a893, 0x7f7a71, 0xa09482,
];
const RUBBLE_CORE = 0x857f75;
// A seeded random function for a rubble variant
function rubbleRand(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}
// One boulder of radius about `size` at (x, y, z), squashed and turned
function rubbleBoulder(parts, rand, size, x, y, z) {
  const r = size * (0.8 + rand() * 0.45);
  const b = new THREE.IcosahedronGeometry(r, 0);
  b.deleteAttribute('normal');
  b.scale(1 + rand() * 0.4, 0.6 + rand() * 0.3, 1 + rand() * 0.4);
  b.rotateY(rand() * Math.PI);
  b.rotateX((rand() - 0.5) * 0.5);
  b.translate(x, y, z);
  paintRubble(
    parts,
    b,
    RUBBLE_PALETTE[Math.floor(rand() * RUBBLE_PALETTE.length)]
  );
}
// Rubble rows: [across, height, jitter, radius]: a crown row, a flank row
// each side at the waterline, a row half under water, then two rows each
// side down the slope toward the sea floor
const RUBBLE_ROWS = [
  [0, 1.8, 0.6, 2.4],
  [5.6, 0.6, 0.7, 2.2],
  [8.6, -0.6, 0.6, 1.8],
  [10.8, -3.2, 0.6, 2.3],
  [14.2, -6, 0.6, 2.6],
];
// A weathered timber jump ramp for the buggy (ramp-logic.js, terrain-gen.js
// findJumpRamp): RAMP.LENGTH long along +z from its front edge at the
// origin, its deck curving up to the lip RAMP.HEIGHT up. Cross planks in a
// few greys and browns, boarded sides and end down into the ground, posts
// along the sides and a dark lip board. Vertex coloured, about 400
// triangles.
function paintWood(parts, geo, hex, shade = 1) {
  geo = geo.index ? geo.toNonIndexed() : geo;
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  const c = new THREE.Color().setHex(hex, THREE.LinearSRGBColorSpace);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    col[i * 3] = c.r * shade;
    col[i * 3 + 1] = c.g * shade;
    col[i * 3 + 2] = c.b * shade;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  parts.push(geo);
}
const RAMP_PLANKS = [0x9a8468, 0x8a7560, 0xa8937a, 0x7f6d5a, 0x968a7a];
const RAMP_BOARD = 0x6f5c49;
const RAMP_POST = 0x56463a;
export var jumpRampGeo = (() => {
  const {LENGTH: L, HALF_WIDTH: W, HEIGHT: H} = RAMP;
  const deck = (z) => H * rampProfile(Math.min(1, Math.max(0, z / L)));
  const slope = (z) => (deck(z + 0.5) - deck(z - 0.5)) / 1;
  const parts = [];
  // Cross planks, their tops on the deck's curve
  const planks = 14;
  const pitch = L / planks;
  for (let k = 0; k < planks; k++) {
    const zm = (k + 0.5) * pitch;
    const s = slope(zm);
    const len = (pitch - 0.22) * Math.sqrt(1 + s * s);
    const b = new THREE.BoxGeometry(W * 2 + 0.4, 0.5, len);
    b.rotateX(-Math.atan(s));
    b.translate(0, deck(zm) - 0.25, zm);
    const hex = RAMP_PLANKS[(k * 7 + (k >> 1)) % RAMP_PLANKS.length];
    paintWood(parts, b, hex, 0.94 + 0.06 * Math.sin(k * 2.3));
  }
  // Boarded sides down into the ground, and the tall end under the lip
  const SEG = 8;
  const FOOT = -2;
  const side = [];
  for (const sx of [-1, 1]) {
    const x = sx * (W + 0.05);
    for (let k = 0; k < SEG; k++) {
      const z0 = (k / SEG) * L;
      const z1 = ((k + 1) / SEG) * L;
      const a = [x, FOOT, z0];
      const b = [x, FOOT, z1];
      const c = [x, deck(z1) - 0.45, z1];
      const d = [x, Math.max(FOOT, deck(z0) - 0.45), z0];
      // Both windings, so it shows from either side
      side.push(...a, ...b, ...c, ...a, ...c, ...d);
      side.push(...a, ...c, ...b, ...a, ...d, ...c);
    }
  }
  const sideGeo = new THREE.BufferGeometry();
  sideGeo.setAttribute('position', new THREE.Float32BufferAttribute(side, 3));
  paintWood(parts, sideGeo, RAMP_BOARD);
  const end = new THREE.BoxGeometry(W * 2 + 0.2, H - 0.45 - FOOT, 0.5);
  end.translate(0, (H - 0.45 + FOOT) / 2, L - 0.25);
  paintWood(parts, end, RAMP_BOARD, 0.9);
  // Boards across the sides and end, a little proud, so they read as planks
  for (let r = 1; r < 3; r++) {
    const y = FOOT + ((H - FOOT) * r) / 3 - 0.3;
    // From where the side under the deck is tall enough to hold it
    let zStart = 0;
    while (zStart < L && deck(zStart) - 0.45 < y + 0.4) zStart += 0.25;
    for (const sx of [-1, 1]) {
      const len = L - zStart;
      if (len < 3) continue;
      const bb = new THREE.BoxGeometry(0.2, 0.35, len);
      bb.translate(sx * (W + 0.15), y, zStart + len / 2);
      paintWood(parts, bb, RAMP_POST, 1.1);
    }
    const eb = new THREE.BoxGeometry(W * 2 + 0.4, 0.35, 0.2);
    eb.translate(0, y, L + 0.05);
    paintWood(parts, eb, RAMP_POST, 1.1);
  }
  // Posts up the sides to the deck, the tallest at the lip's corners
  for (const f of [0.45, 0.72, 1]) {
    const z = f * L - 0.45;
    const top = deck(z) + 0.15;
    for (const sx of [-1, 1]) {
      const p = new THREE.BoxGeometry(0.9, top - FOOT, 0.9);
      p.translate(sx * (W + 0.35), (top + FOOT) / 2, z);
      paintWood(parts, p, RAMP_POST);
    }
  }
  // The lip board, dark with wear
  const lip = new THREE.BoxGeometry(W * 2 + 0.6, 0.35, 0.9);
  lip.rotateX(-Math.atan(slope(L)));
  lip.translate(0, H - 0.05, L - 0.45);
  paintWood(parts, lip, 0x463a30);
  const geo = mergeBufferGeometries(parts);
  geo.computeVertexNormals();
  return geo;
})();

// Breakwater rubble (terrain-gen.js findBreakwater): one stretch of the
// mound, 9 units of it along +z with its waterline at y = 0. A rough
// trapezoid core down to the sea floor and 23 boulders piled on its
// crown, along its flanks at the waterline and down its slopes, vertex
// coloured grey and brown, a little darker where wet. Three variants so the
// stretches don't repeat. About 470 triangles a stretch, 20 or so units wide
// at the waterline and 34 at the foot.
export var breakwaterRockGeos = (() => {
  const variants = [];
  const counts = [3, 3, 2, 3, 2];
  for (let v = 0; v < 3; v++) {
    const rand = rubbleRand(97 + v * 131);
    const parts = [];
    // Core: a mound down to the sea floor, base 34 wide 10 down, crown 8
    // wide 1.4 up (inside the boulders, so no straight edge shows through
    // clear water; deeper than 10 the water hides it anyway)
    const core = new THREE.BoxGeometry(1, 1, 9.4, 1, 1, 1);
    const cp = core.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      const top = cp.getY(i) > 0;
      cp.setX(i, cp.getX(i) * (top ? 8 : 34));
      cp.setY(i, top ? 1.4 : -10);
    }
    core.deleteAttribute('normal');
    paintRubble(parts, core, RUBBLE_CORE);
    RUBBLE_ROWS.forEach(([x0, y0, jit, size], row) => {
      for (const side of x0 ? [-1, 1] : [1]) {
        const count = counts[row];
        for (let k = 0; k < count; k++) {
          rubbleBoulder(
            parts,
            rand,
            size,
            side * x0 + (rand() - 0.5) * 2 * jit * 2,
            y0 + (rand() - 0.5) * jit,
            -4.5 + (k + 0.5) * (9 / count) + (rand() - 0.5) * 1.2
          );
        }
      }
    });
    const geo = mergeBufferGeometries(parts);
    geo.computeVertexNormals();
    variants.push(geo);
  }
  return variants;
})();
// The round end of a breakwater, under its beacon: a cone of core and the
// same rows of boulders in rings, so the mound rounds off past the last
// stretch down to the sea floor instead of ending in a flat face.
// About 700 triangles, one a breakwater.
export var breakwaterHeadGeo = (() => {
  const rand = rubbleRand(4211);
  const parts = [];
  const core = new THREE.CylinderGeometry(4, 19, 11.4, 12, 1, true);
  core.translate(0, -4.3, 0);
  core.deleteAttribute('normal');
  paintRubble(parts, core, RUBBLE_CORE);
  const ringCounts = [0, 6, 8, 10, 12];
  RUBBLE_ROWS.forEach(([r0, y0, jit, size], row) => {
    const count = ringCounts[row];
    for (let k = 0; k < count; k++) {
      const a = ((k + rand() * 0.5) / count) * Math.PI * 2;
      const r = r0 + (rand() - 0.5) * jit * 2;
      rubbleBoulder(
        parts,
        rand,
        size,
        Math.sin(a) * r,
        y0 + (rand() - 0.5) * jit,
        Math.cos(a) * r
      );
    }
  });
  const geo = mergeBufferGeometries(parts);
  geo.computeVertexNormals();
  return geo;
})();
// Surf along both flanks of a rubble stretch, where the rocks meet the
// water, so the mound sits in the sea: thin broken strips like the boats'
// foam rings, starting under the waterline boulders (which break up the
// inner edge) with a ragged outer edge and a gap here and there
export var breakwaterSurfGeo = (() => {
  const foam = [];
  const N = 8;
  for (const side of [-1, 1]) {
    const edge = [];
    for (let k = 0; k <= N; k++) {
      edge.push(9.2 + 1.6 * Math.abs(Math.sin(k * 2.9 + side)));
    }
    for (let k = 0; k < N; k++) {
      if (Math.sin(k * 1.9 + side * 2.2) > 0.8) continue;
      const z0 = -4.7 + (k / N) * 9.4;
      const z1 = -4.7 + ((k + 1) / N) * 9.4;
      const a0 = [side * 7, 0.3, z0];
      const a1 = [side * 7, 0.3, z1];
      const b0 = [side * edge[k], 0.3, z0];
      const b1 = [side * edge[k + 1], 0.3, z1];
      const tris =
        side > 0 ? [a0, a1, b1, a0, b1, b0] : [a0, b1, a1, a0, b0, b1];
      for (const v of tris) foam.push(...v);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(foam, 3));
  geo.computeVertexNormals();
  return geo;
})();
// Breakwater surf: the boats' foam white, drawn after the water (which writes no depth when
// see-through) so the swell, interpolated across the water's coarse grid,
// never hides it; riding the swell itself so it moves with the waves. Each
// instance's colour red channel carries how much the swell is calmed where
// it stands (as the water shader calms it in the shallows); it doesn't tint.
export var breakwaterSurfMat = createMaterial({
  color: 0xffffff,
  // Transparent only to be drawn after the water; fully opaque, so the
  // stretches' overlapping strips don't stack up brighter
  transparent: true,
  opacity: 1,
  depthWrite: false,
  flatShading: true,
  roughness: 0.9,
});
{
  const base = breakwaterSurfMat.onBeforeCompile;
  breakwaterSurfMat.onBeforeCompile = (shader) => {
    base.call(breakwaterSurfMat, shader);
    shader.uniforms.uWaterTime = waterUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        'void main() {',
        `uniform float uWaterTime;
        ${WATER_SWELL_GLSL}
        void main() {`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING_COLOR
          vec4 surfWorld = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
          transformed.y += swell(surfWorld.xz, uWaterTime).x * instanceColor.r;
        #endif`
      )
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
        #ifdef USE_INSTANCING_COLOR
          vColor.xyz = vec3(0.8, 0.9, 0.93);
        #endif`
      );
  };
  breakwaterSurfMat.customProgramCacheKey = () => 'breakwaterSurf';
}
// The beacon at a breakwater's head: a concrete footing and a post (tinted
// red or green per breakwater), with a dark lamp on top
// A marina's floating dock (terrain-gen.js findMarina): one box a unit
// across and a unit along, scaled to each walkway, finger and T-head
// piece: a weathered plank deck (top 1.2 above the water) on white
// floats a little narrower, sunk to below the waterline. 24 triangles.
export var marinaDockGeo = (() => {
  const box = (w, y0, y1, hex) => {
    const g = new THREE.BoxGeometry(w, y1 - y0, w).toNonIndexed();
    g.translate(0, (y0 + y1) / 2, 0);
    const c = new THREE.Color(hex);
    const col = [];
    for (let i = 0; i < g.attributes.position.count; i++) {
      col.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    return g;
  };
  return mergeBufferGeometries([
    box(1, 0.85, 1.2, 0x9a8468),
    box(0.94, -0.6, 0.85, 0xdcd8cf),
  ]);
})();

export var breakwaterBeaconGeos = (() => {
  const foot = new THREE.CylinderGeometry(2.6, 3.2, 2.2, 8);
  foot.translate(0, 2.6, 0);
  const post = new THREE.CylinderGeometry(0.8, 1.1, 10, 6);
  post.translate(0, 8.7, 0);
  const lamp = new THREE.CylinderGeometry(1.0, 1.0, 1.6, 6);
  lamp.translate(0, 14.5, 0);
  // Surf round the head (the rubble's own surf runs along its sides only)
  const foam = [];
  const N = 14;
  const outer = [];
  for (let k = 0; k <= N; k++)
    outer.push(10.6 + 2 * Math.abs(Math.sin(k * 2.3)));
  for (let k = 0; k < N; k++) {
    if (Math.sin(k * 1.7 + 0.4) > 0.6) continue;
    const a0 = (k / N) * Math.PI * 2;
    const a1 = ((k + 1) / N) * Math.PI * 2;
    const p = (r, a) => [Math.sin(a) * r, 0.3, Math.cos(a) * r];
    for (const v of [
      p(9, a0),
      p(outer[k], a0),
      p(outer[k + 1], a1),
      p(9, a0),
      p(outer[k + 1], a1),
      p(9, a1),
    ]) {
      foam.push(...v);
    }
  }
  const surf = new THREE.BufferGeometry();
  surf.setAttribute('position', new THREE.Float32BufferAttribute(foam, 3));
  surf.computeVertexNormals();
  return {
    body: mergeGeometries([foot.toNonIndexed(), post.toNonIndexed()]),
    lamp,
    surf,
  };
})();

// Grazing pasture sheep: scalloped fleece (`wool`) and blackface/legs (`dark`)
export var sheepGeos = buildSheepGeos();
export var sheepDarkMat = createMaterial({color: 0x2f2a27, flatShading: true});

// Mountain goat and forest deer, built like the sheep: a coat (tinted per
// animal) and dark parts (legs, horns or antlers, nose) sharing the sheep's
// dark material, facing +z with feet at y 0. Goat ~3 units long, about 110
// triangles; deer ~3.6 long and 4.4 tall to the antler tips, about 140.
function boxAt(w, h, d, x, y, z, rx = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return g.toNonIndexed();
}
function hornAt(r, h, x, y, z, rx, rz) {
  const g = new THREE.ConeGeometry(r, h, 3, 1, true);
  g.translate(0, h / 2, 0);
  g.rotateX(rx);
  g.rotateZ(rz);
  g.translate(x, y, z);
  return g.toNonIndexed();
}
function legsAt(w, h, x, z) {
  const legs = [];
  for (const [sx, sz] of [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ]) {
    legs.push(boxAt(w, h, w, sx * x, h / 2, sz * z));
  }
  return legs;
}
export var goatGeos = (() => {
  const coat = mergeGeometries([
    boxAt(0.85, 0.85, 1.7, 0, 1.55, 0),
    // Neck up from the shoulders, head held up and forward
    boxAt(0.45, 0.8, 0.5, 0, 2.05, 0.8, 0.5),
    boxAt(0.42, 0.45, 0.85, 0, 2.45, 1.15, 0.35),
    // Short tail cocked up
    boxAt(0.18, 0.35, 0.15, 0, 2.0, -0.85, -0.5),
  ]);
  const dark = mergeGeometries([
    ...legsAt(0.18, 1.15, 0.28, 0.62),
    // Horns sweeping back off the crown, a beard under the chin
    hornAt(0.12, 1.0, 0.14, 2.6, 1.05, -1.05, 0.2),
    hornAt(0.12, 1.0, -0.14, 2.6, 1.05, -1.05, -0.2),
    hornAt(0.1, 0.4, 0, 2.3, 1.45, Math.PI, 0),
    boxAt(0.3, 0.2, 0.12, 0, 2.38, 1.6),
  ]);
  return {coat, dark};
})();
export var deerGeos = (() => {
  const coat = mergeGeometries([
    boxAt(0.8, 0.95, 2.0, 0, 2.15, 0),
    boxAt(0.4, 1.1, 0.45, 0, 2.85, 0.9, 0.45),
    boxAt(0.38, 0.42, 0.95, 0, 3.4, 1.3, 0.25),
    // Ears out to the sides
    boxAt(0.45, 0.12, 0.18, 0.32, 3.62, 1.05),
    boxAt(0.45, 0.12, 0.18, -0.32, 3.62, 1.05),
  ]);
  const dark = mergeGeometries([
    ...legsAt(0.15, 1.75, 0.26, 0.72),
    boxAt(0.22, 0.2, 0.12, 0, 3.3, 1.8),
    // Antlers: a beam up and back each side with a forward tine
    hornAt(0.07, 1.0, 0.18, 3.6, 1.15, -0.35, -0.45),
    hornAt(0.07, 1.0, -0.18, 3.6, 1.15, -0.35, 0.45),
    hornAt(0.05, 0.5, 0.42, 4.1, 1.0, 0.5, -0.2),
    hornAt(0.05, 0.5, -0.42, 4.1, 1.0, 0.5, 0.2),
  ]);
  return {coat, dark};
})();

// Ice fishing hut (the far north's frozen lakes): painted Nordic shanty on
// wooden sled runners with snow-drifted roof, stovepipe, firewood & auger hole
export var iceHutGeos = buildIceHutGeos();
export var iceHutRoofMat = createMaterial({
  color: 0xffffff,
  vertexColors: true,
  flatShading: true,
  roughness: 0.86,
});
export var joshuaGeos = buildJoshuaTreeGeos();
export var joshuaTrunkMat = createMaterial({
  color: 0xffffff,
  vertexColors: true,
  flatShading: true,
  roughness: 0.9,
});

// Mushroom geometry and materials, shaped like the cap on Polyfork's
// Mushroom Cottage (building-models.js): a stout stalk that swells at the
// foot, a round domed cap whose rim curls under, and pale spots and gills.
// The spots and gills go with the stalk (its own pale colour); the cap
// alone takes each mushroom's colour.
const lathe = (pts, segs) =>
  new THREE.LatheGeometry(
    pts.map(([r, y]) => new THREE.Vector2(r, y)),
    segs
  ).toNonIndexed();
// The cap's outline, rim to crown ([distance out, height]), and its
// spots ([distance out, angle around, size])
const CAP_OUTLINE = [
  [6.4, 10.9],
  [7.1, 11.6],
  [7.2, 12.6],
  [6.6, 14.0],
  [5.4, 15.4],
  [3.6, 16.5],
  [1.6, 17.0],
  [0, 17.1],
];
const CAP_SPOTS = [
  [0.4, 0, 1.1],
  [3.2, 0.4, 0.9],
  [3.0, 2.4, 0.85],
  [3.4, 4.3, 0.9],
  [5.4, 1.3, 0.75],
  [5.6, 3.3, 0.7],
  [5.3, 5.3, 0.75],
  [6.4, 0.2, 0.6],
  [6.3, 2.3, 0.6],
  [6.5, 4.4, 0.6],
];
function createMushroomGeometry() {
  const stalk = lathe(
    [
      [0, -1.3],
      [2.2, -1.3],
      [2.0, 1.2],
      [1.5, 3.5],
      [1.3, 7],
      [1.45, 10.5],
      [1.7, 12.1],
    ],
    8
  );
  // The gills: the cap's underside, from the stalk out to the rim
  const gills = lathe(
    [
      [1.3, 12.0],
      [4.5, 11.6],
      [6.4, 10.9],
    ],
    12
  );
  // Pale spots set into the dome, each at its height on the cap's
  // outline (by its distance out from the middle, and around)
  const dome = CAP_OUTLINE.slice(3).reverse();
  const domeY = (d) => {
    for (let i = 1; i < dome.length; i++) {
      const [r0, y0] = dome[i - 1];
      const [r1, y1] = dome[i];
      if (d <= r1) return y0 + ((d - r0) / (r1 - r0)) * (y1 - y0);
    }
    return dome[dome.length - 1][1];
  };
  const spots = [];
  for (const [d, a, r] of CAP_SPOTS) {
    const spot = new THREE.OctahedronGeometry(r * 1.35, 0);
    spot.scale(1, 0.4, 1);
    const y = domeY(d);
    // Tilted to lie along the dome
    const slope = (domeY(d - 0.3) - domeY(d + 0.3)) / 0.6;
    const out = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    const n = out.clone().multiplyScalar(slope).setY(1).normalize();
    spot.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n)
    );
    spot.translate(out.x * d, y - 0.05, out.z * d);
    spots.push(spot.index ? spot.toNonIndexed() : spot);
  }
  const cap = lathe(CAP_OUTLINE, 12);
  return {
    trunk: mergeGeometries([stalk, gills, ...spots]),
    leaves: paintGeometry(cap),
  };
}
export var mushroomGeos = createMushroomGeometry();
export var mushroomStalkMat = createMaterial({
  color: 0xfff7e6,
  flatShading: true,
});

// Lily pad geometry and material
function createLilyPadGeometry() {
  // A flat cylinder with a slice removed (pacman shape)
  const padGeo = new THREE.CylinderGeometry(
    1.5,
    1.5,
    0.2,
    8,
    1,
    false,
    0,
    Math.PI * 1.8
  );
  return padGeo;
}
export var lilyPadGeo = createLilyPadGeometry();
export var lilyPadMat = createMaterial({color: 0x4caf50, flatShading: true});

// Bush geometry and material
function createBushGeometry() {
  const geometries = [];

  // A lush, organic low-poly cluster
  const clumps = [
    {r: 1.6, x: 0, y: 1.4, z: 0},
    {r: 1.2, x: 1.1, y: 1.0, z: 0.8},
    {r: 1.3, x: -1.0, y: 0.9, z: 0.9},
    {r: 1.1, x: 0.8, y: 0.8, z: -1.0},
    {r: 1.2, x: -0.9, y: 1.1, z: -0.8},
    {r: 0.9, x: 0.2, y: 2.2, z: 0.3},
  ];

  for (const c of clumps) {
    // 20 triangles a clump (bushes are drawn by the hundred)
    const geo = new THREE.IcosahedronGeometry(c.r, 0);
    // Add varying rotations to catch the light beautifully
    geo.rotateX(c.x * 2.5);
    geo.rotateY(c.y * 2.5);
    geo.rotateZ(c.z * 2.5);
    // Squish it slightly on the Y axis to look softer and bush-like
    geo.scale(1, 0.8, 1);
    geo.translate(c.x, c.y, c.z);
    geometries.push(geo);
  }

  let pos = [],
    norm = [],
    idx = [];
  let offset = 0;

  for (const g of geometries) {
    pos.push(...g.attributes.position.array);
    if (g.attributes.normal) {
      norm.push(...g.attributes.normal.array);
    }
    const count = g.attributes.position.count;
    if (g.index) {
      for (let i = 0; i < g.index.array.length; i++) {
        idx.push(g.index.array[i] + offset);
      }
    } else {
      for (let i = 0; i < count; i++) {
        idx.push(i + offset);
      }
    }
    offset += count;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (norm.length === pos.length) {
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  } else {
    geom.computeVertexNormals();
  }
  geom.setIndex(idx);
  return geom;
}
// (White corners, so it can share the trees' leaf shader)
export var bushGeo = fillVertexColor(createBushGeometry(), 1, 1, 1);
export var bushBaseMat = createMaterial({
  color: 0xffffff,
  vertexColors: true,
  flatShading: true,
  foliage: true,
}); // For instance coloring

// Snowmen: Polyfork's Snowman (1.43 m, red scarf, stick arms raised, carrot
// nose toward +z), merged into one vertex-coloured geometry and drawn at
// twice the other Polyfork props' scale, about the 11 units tall of our old
// three-ball snowman, so it reads from the air
const SNOWMAN_SCALE = POLYFORK_SCALE * 2;
export var snowmanGeo = mergeAsset(
  polyforkSnowman.createAsset({colorway: 'classic-red'}),
  0,
  SNOWMAN_SCALE
);
export var snowmanMat = createMaterial({
  vertexColors: true,
  flatShading: true,
});

// Zero-idle-cost 3-ball snowman split (registered only in debrisTypes when
// knocked over): bottom ball, torso with full twig arms & scarf, and head with
// carrot nose/hat. Each tier merges a snug solid snow core so tumbling balls
// never show hollow cut holes.
let _snowmanDebrisGeos = null;
function capSnowball(shellGeo, cy, rx, ry) {
  const core = new THREE.IcosahedronGeometry(1, 2).toNonIndexed();
  core.scale(rx * 0.992, ry * 0.992, rx * 0.992);
  core.translate(0, cy, 0);
  const sPos = shellGeo.attributes.position.array;
  const sCol = shellGeo.attributes.color.array;
  const cPos = core.attributes.position.array;
  const pos = new Float32Array(sPos.length + cPos.length);
  pos.set(sPos, 0);
  pos.set(cPos, sPos.length);
  const col = new Float32Array(sCol.length + cPos.length);
  col.set(sCol, 0);
  // Match polyforkSnowman's packed-snow linear RGB (#e9edf0 -> 0.815, 0.847, 0.871)
  for (let i = 0; i < cPos.length; i += 3) {
    col[sCol.length + i] = 0.815;
    col[sCol.length + i + 1] = 0.847;
    col[sCol.length + i + 2] = 0.871;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeVertexNormals();
  out.computeBoundingSphere();
  return out;
}
export function buildSnowmanDebrisGeos() {
  if (_snowmanDebrisGeos) return _snowmanDebrisGeos;
  const asset = polyforkSnowman.createAsset({colorway: 'classic-red'});
  const isBot = (low, hex, _rad, high) =>
    hex !== 'c2362f' && (low + high) * 0.5 < 0.54;
  // Head keeps 100% of carrot nose ('f0a03c'), coal face, and crown; torso
  // keeps 100% of stick arms ('644024'), arm snow ridges (rad >= 0.30), and
  // the entire knitted red scarf collar + tail ('c2362f').
  const isHead = (low, hex, rad, high) =>
    hex === 'f0a03c' ||
    (hex !== '644024' &&
      hex !== 'c2362f' &&
      (low + high) * 0.5 >= 1.01 &&
      rad < 0.3);
  const isMid = (low, hex, rad, high) =>
    !isBot(low, hex, rad, high) && !isHead(low, hex, rad, high);
  _snowmanDebrisGeos = {
    snowmanBottom: capSnowball(
      mergeAsset(asset, 0, SNOWMAN_SCALE, 0, isBot),
      0.27 * SNOWMAN_SCALE,
      0.35 * SNOWMAN_SCALE,
      0.3 * SNOWMAN_SCALE
    ),
    snowmanMid: capSnowball(
      mergeAsset(asset, 0, SNOWMAN_SCALE, 0, isMid),
      0.76 * SNOWMAN_SCALE,
      0.28 * SNOWMAN_SCALE,
      0.25 * SNOWMAN_SCALE
    ),
    snowmanHead: capSnowball(
      mergeAsset(asset, 0, SNOWMAN_SCALE, 0, isHead),
      1.18 * SNOWMAN_SCALE,
      0.21 * SNOWMAN_SCALE,
      0.22 * SNOWMAN_SCALE
    ),
  };
  return _snowmanDebrisGeos;
}

// Reusable house & two-story house geometries (building-models.js)
var _houseGeos = buildHouseGeos();
export var houseBodyGeo = _houseGeos.houseBody;
export var houseAdobeBodyGeo = _houseGeos.houseAdobeBody;
export var houseRoofGeo = _houseGeos.houseRoof;
export var houseWindowGeo = _houseGeos.houseWindow;
export var houseDoorGeo = _houseGeos.houseDoor;
export var houseChimneyGeo = _houseGeos.houseChimney;

export var twoStoryBodyGeo = _houseGeos.twoStoryBody;
export var twoStoryAdobeBodyGeo = _houseGeos.twoStoryAdobeBody;
export var twoStoryRoofGeo = _houseGeos.twoStoryRoof;
export var twoStoryChimneyGeo = _houseGeos.twoStoryChimney;

export var farHouseBodyGeo = _houseGeos.farHouseBody;
export var farHouseRoofGeo = _houseGeos.farHouseRoof;
export var farTwoStoryBodyGeo = _houseGeos.farTwoStoryBody;
export var farTwoStoryRoofGeo = _houseGeos.farTwoStoryRoof;
export var farHouseWindowGeo = _houseGeos.farHouseWindow;

export var houseDoorMat = createMaterial({
  color: 0xffffff,
  vertexColors: true,
  flatShading: true,
  roughness: 0.86,
});
export var houseChimneyMat = createMaterial({
  color: 0xffffff,
  vertexColors: true,
  flatShading: true,
  roughness: 0.88,
});

// Straw hut geometries (tropical island wattle-and-bamboo hut + 3-tier palm thatch roof)
var _strawHutGeos = buildStrawHutGeos();
export var strawHutBodyGeo = _strawHutGeos.body;
export var strawHutRoofGeo = _strawHutGeos.roof;
export var strawHutMat = createMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.88,
});

// Iceberg & Ice floe geometries & materials
export var icebergMainGeo = new THREE.CylinderGeometry(8, 16, 20, 6, 2);
icebergMainGeo.translate(0, 10, 0);
var posMain = icebergMainGeo.attributes.position.array;
for (let i = 0; i < posMain.length; i += 3) {
  const px = posMain[i];
  const pz = posMain[i + 2];
  const angle = Math.atan2(pz, px);
  posMain[i] += Math.cos(angle * 3) * 2.0;
  posMain[i + 2] += Math.sin(angle * 3) * 2.0;
  posMain[i + 1] += Math.sin(px * 0.5) * 1.5;
}
icebergMainGeo.computeVertexNormals();

export var iceFloeMainGeo = new THREE.CylinderGeometry(15, 18, 4, 7, 1);
iceFloeMainGeo.translate(0, 2, 0);
var posFloe = iceFloeMainGeo.attributes.position.array;
for (let i = 0; i < posFloe.length; i += 3) {
  const px = posFloe[i];
  const pz = posFloe[i + 2];
  const angle = Math.atan2(pz, px);
  posFloe[i] += Math.cos(angle * 4) * 1.5;
  posFloe[i + 2] += Math.sin(angle * 4) * 1.5;
  posFloe[i + 1] += Math.sin(px * 0.3) * 0.3;
}
iceFloeMainGeo.computeVertexNormals();

export var icebergMat = createMaterial({
  color: 0xeaf9ff,
  emissive: 0x04121b,
  roughness: 0.42,
  metalness: 0.0,
  flatShading: true,
});
icebergMat.userData.flatCorners = false;
const baseIcebergCompile = icebergMat.onBeforeCompile;
icebergMat.customProgramCacheKey = () => 'iceberg-glacial-sss';
icebergMat.onBeforeCompile = (shader, renderer) => {
  if (baseIcebergCompile) baseIcebergCompile(shader, renderer);
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      varying float vIceLocalY;
      varying float vIceNormalY;`
    )
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vIceLocalY = position.y;
      vIceNormalY = abs(normal.y);`
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      varying float vIceLocalY;
      varying float vIceNormalY;`
    )
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      // Snow-capped flat tops stay crisp icy white; steep flanks and waterline
      // edges show compressed translucent glacial aquamarine.
      float iceTop = max(smoothstep(0.45, 0.80, vIceNormalY), smoothstep(8.0, 16.5, vIceLocalY));
      diffuseColor.rgb *= mix(vec3(0.56, 0.89, 0.99), vec3(0.96, 0.99, 1.0), iceTop);`
    )
    .replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      // Gentle polar sky bounce and subtle cyan subsurface scatter on steep
      // glacial flanks (daytime-gated; never neon on flat floe tops or at night).
      float iceDay = smoothstep(-0.14, 0.16, uSunDirection.y);
      float iceFlank = 1.0 - max(smoothstep(0.45, 0.80, vIceNormalY), smoothstep(9.0, 17.0, vIceLocalY));
      vec3 sssTint = vec3(0.28, 0.78, 0.96);
      reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(1.05, 1.22, 1.42), iceDay * (0.35 + 0.55 * iceFlank));
      reflectedLight.indirectDiffuse += diffuseColor.rgb * sssTint * 0.14 * iceFlank * iceDay;`
    );
};

// Emperor penguin geometry & vertex-colored material (farm-models.js)
export var penguinGeo = buildPenguinGeo();
export var penguinMat = createMaterial({
  color: 0xffffff,
  vertexColors: true,
  flatShading: true,
});

// Waddling shader animation
var penguinShaderInject = (shader) => {
  shader.uniforms.uTime = animationUniforms.uTime;
  shader.vertexShader = shader.vertexShader.replace(
    '#include <common>',
    `#include <common>\nuniform float uTime;`
  );
  shader.vertexShader = shader.vertexShader.replace(
    '#include <begin_vertex>',
    `
        #include <begin_vertex>
        #ifdef USE_INSTANCING
        float phase = instanceMatrix[3][0] + instanceMatrix[3][2];
        #else
        float phase = 0.0;
        #endif
        // Waddling flag (e.g., 60% waddle, 40% stand still)
        float isWaddling = step(0.4, fract(phase * 1.543));
        
        // Waddling animation: sway side to side (rotation around Z axis)
        float waddleCycle = uTime * 4.0 + phase;
        float sway = sin(waddleCycle) * 0.15 * isWaddling;
        float bob = abs(cos(waddleCycle)) * 0.2 * isWaddling;
        
        // Calculate circular walk path
        float walkAngle = uTime * 0.8 + phase * 2.5;
        float walkRadius = 2.5; // Walk in a small 2.5-unit circle
        
        // Walk rotation around Y-axis (tangent to circle: walkAngle + PI/2)
        float ry = (walkAngle + 1.5708) * isWaddling;
        float cy = cos(ry);
        float sy = sin(ry);
        mat3 rotY = mat3(
          cy,  0.0, sy,
          0.0, 1.0, 0.0,
          -sy, 0.0, cy
        );
        
        // Apply waddle sway (Z rotation)
        float cz = cos(sway);
        float sz = sin(sway);
        mat3 rotZ = mat3(
          cz, -sz, 0.0,
          sz,  cz, 0.0,
          0.0, 0.0, 1.0
        );
        
        // Apply local rotations
        transformed = rotY * rotZ * transformed;
        
        // Add vertical bobbing and circular XZ translation
        transformed.y += bob;
        transformed.x += cos(walkAngle) * walkRadius * isWaddling;
        transformed.z += sin(walkAngle) * walkRadius * isWaddling;
    `
  );
};
penguinMat.onBeforeCompile = penguinShaderInject;
// The same, without the waddle: for penguins scared off their floe
// (breakables.js), which move by their own matrices. The waddle is worked
// out from where each penguin stands, so on one that's moving it would jump
// about every frame.
export var penguinStillMats = new Map([
  [
    penguinMat,
    createMaterial({color: 0xffffff, vertexColors: true, flatShading: true}),
  ],
]);

// Where the waddle above has a penguin standing at (x, z) at time t: its
// step off its spot and turn, into `target` (in its own space), and its
// sway (rad, about its own z). In float32 like the shader, which it follows.
export function penguinWaddlePose(x, z, t, target) {
  const f = Math.fround;
  const fract = (v) => v - Math.floor(v);
  const phase = f(f(x) + f(z));
  const waddling = fract(f(phase * 1.543)) >= 0.4 ? 1 : 0;
  const cycle = f(f(t * 4) + phase);
  const sway = Math.sin(cycle) * 0.15 * waddling;
  const bob = Math.abs(Math.cos(cycle)) * 0.2 * waddling;
  const walk = f(f(t * 0.8) + f(phase * 2.5));
  const ry = (walk + 1.5708) * waddling;
  // The shader's rotY turns the other way from three's
  target.makeRotationY(-ry);
  target.setPosition(
    Math.cos(walk) * 2.5 * waddling,
    bob,
    Math.sin(walk) * 2.5 * waddling
  );
  return sway;
}

// House color palettes, for the model debug page; the game tints one white
// vertex-colored material per house instead (houseVertexTintMat)
export var houseBodyPalette = HOUSE_BODY_COLORS.map((color) =>
  createMaterial({
    color,
    vertexColors: true,
    flatShading: true,
    roughness: 0.88,
  })
);
export var houseRoofPalette = HOUSE_ROOF_COLORS.map((color) =>
  createMaterial({
    color,
    vertexColors: true,
    flatShading: true,
    roughness: 0.85,
  })
);
export var houseTintMat = createMaterial({color: 0xffffff, flatShading: true});
export var houseVertexTintMat = createMaterial({
  color: 0xffffff,
  vertexColors: true,
  flatShading: true,
  roughness: 0.88,
});

// Window Materials (variations for staggered lighting)
export var houseWindowMats = [];
for (let i = 0; i < HOUSE_WINDOW_POOLS; i++) {
  houseWindowMats.push(
    createMaterial({
      color: 0x4a6a8a, // Soft glassy blue instead of black
      emissive: 0xffd54f,
      emissiveIntensity: 0.0,
      roughness: 0.2, // Slightly rough instead of perfectly smooth for better lighting capture
    })
  );
}

// Every house window in one instanced mesh (one draw a tile, not eight):
// each instance's colour carries its pool (red = pool / 7, set in
// terrain-gen.js), whose glow is uHouseWindowGlow[pool] (game-loop.js).
// Frame, sill, and mullion vertices carry aTrimMask = 1 + aTrimColor so only
// the recessed glass panes glow at night.
export var houseWindowGlow = {value: new Array(HOUSE_WINDOW_POOLS).fill(0)};
export var houseWindowMat = createMaterial({
  color: 0x4a6a8a,
  emissive: 0xffd54f,
  emissiveIntensity: 1.0,
  roughness: 0.2,
  flatShading: true,
});
{
  const base = houseWindowMat.onBeforeCompile;
  houseWindowMat.onBeforeCompile = (shader, renderer) => {
    base?.(shader, renderer);
    shader.uniforms.uHouseWindowGlow = houseWindowGlow;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aTrimMask;
        attribute vec3 aTrimColor;
        attribute vec2 aGlassUv;
        uniform float uHouseWindowGlow[${HOUSE_WINDOW_POOLS}];
        varying float vWindowGlow;
        varying float vTrimMask;
        varying vec3 vTrimColor;
        varying vec2 vGlassUv;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTrimMask = aTrimMask;
        vTrimColor = aTrimColor;
        vGlassUv = aGlassUv;`
      )
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
        #ifdef USE_INSTANCING_COLOR
        vWindowGlow = uHouseWindowGlow[int(instanceColor.r * ${(HOUSE_WINDOW_POOLS - 1).toFixed(1)} + 0.5)];
        #else
        vWindowGlow = uHouseWindowGlow[0];
        #endif`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vWindowGlow;
        varying float vTrimMask;
        varying vec3 vTrimColor;
        varying vec2 vGlassUv;`
      )
      .replace(
        '#include <color_fragment>',
        `float winMullion = (1.0 - vTrimMask) * max(
          1.0 - step(0.044, abs(vGlassUv.x - 0.5)),
          1.0 - step(0.038, abs(vGlassUv.y - 0.54))
        );
        float winTrim = max(vTrimMask, winMullion);
        diffuseColor.rgb = mix(diffuseColor.rgb, vTrimColor, winTrim);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.86, winTrim);`
      )
      .replace(
        'vec3 totalEmissiveRadiance = emissive;',
        `float emissiveMullion = (1.0 - vTrimMask) * max(
          1.0 - step(0.044, abs(vGlassUv.x - 0.5)),
          1.0 - step(0.038, abs(vGlassUv.y - 0.54))
        );
        vec3 totalEmissiveRadiance = emissive * vWindowGlow * (1.0 - max(vTrimMask, emissiveMullion));`
      );
  };
}

// --- BARN ---
// Polyfork barns (farm-models.js), walls and roof: the red barn (barn...),
// and up north the timber barn and the alpine hay barn
var barnGeos = buildBarnGeos();
export var barnBodyGeo = barnGeos.barnBody;
export var barnRoofGeo = barnGeos.barnRoof;
export var timberBarnBodyGeo = barnGeos.timberBarnBody;
export var timberBarnRoofGeo = barnGeos.timberBarnRoof;
export var hayBarnBodyGeo = barnGeos.hayBarnBody;
export var hayBarnRoofGeo = barnGeos.hayBarnRoof;

// The red barns' silo (farm-models.js), drum and cap
var siloGeos = buildSiloGeos();
export var barnSiloBodyGeo = siloGeos.body;
export var barnSiloRoofGeo = siloGeos.roof;
// Painted in vertex colours, walls and roof alike
export var barnMat = createMaterial({vertexColors: true, flatShading: true});
export var barnSiloMat = barnMat;
export var barnSiloRoofMat = barnMat;

// Polyfork's stone chapel stands where the monasteries were
// (building-models.js), walls and roof
const chapelGeos = buildChapelGeos();
export var monasteryBodyGeo = chapelGeos.body;
export var monasteryRoofGeo = chapelGeos.roof;
export var monasteryBodyMat = buildingMat;
export var monasteryRoofMat = buildingMat;

// --- CASTLE RUINS ---
export function createRockArchGeometries(rng) {
  const rockGeos = [];
  const grassGeos = [];
  // Each block's middle and size, in the arch's own space, for knocking it
  // down (breakables.js): [x, y, z, size, grass (0 or 1)]
  const blocks = [];

  // We'll build the arch by placing blocks along a parabolic curve
  // that is thick at the base and thins out at the top.
  const numBlocks = 40;
  for (let i = 0; i < numBlocks; i++) {
    // t goes from -1 to 1 (left to right)
    const t = (i / (numBlocks - 1)) * 2 - 1;

    // Parabolic arch equation: y = h * (1 - t^2)
    // We want the base at y=0, peak at y=135
    const peakHeight = 270;
    const archWidth = 500; // Total width increased for wider opening

    const x = (t * archWidth) / 2;
    // We can make the curve a bit steeper to open up the inside more
    // y = peakHeight * (1 - t^2)
    const y = peakHeight * (1 - Math.pow(Math.abs(t), 1.8)) + 10;

    // Thickness decreases towards the top, but base thickness reduced
    const thickness = 50 + Math.pow(Math.abs(t), 2) * 60;

    // Add multiple jittered blocks at this position for volume
    const blocksPerPos = 2 + Math.floor(Math.abs(t) * 2);

    for (let j = 0; j < blocksPerPos; j++) {
      const w = thickness * (0.6 + rng() * 0.8);
      const h = thickness * (0.6 + rng() * 0.8);
      const d = thickness * (0.6 + rng() * 0.8);

      const box = new THREE.BoxGeometry(w, h, d);
      box.rotateY(rng() * Math.PI);
      box.rotateZ((rng() - 0.5) * 0.8);
      box.rotateX((rng() - 0.5) * 0.8);

      const jx = x + (rng() - 0.5) * thickness * 0.3;
      const jy = y + (rng() - 0.5) * thickness * 0.3;
      const jz = (rng() - 0.5) * 30;

      box.translate(jx, jy, jz);
      rockGeos.push(box);
      blocks.push([jx, jy, jz, (w + h + d) / 3, 0]);

      // Grass logic - only add grass on the top-facing blocks of the arch
      // We check if this block is relatively high up, or just add a grass block slightly above it
      if (jy > 60) {
        // Only top layer of grass, maybe probability based on height
        if (rng() > 0.3) {
          const grassBox = new THREE.BoxGeometry(
            w * 0.9,
            8 + rng() * 6,
            d * 0.9
          );
          grassBox.rotateY(rng() * Math.PI);
          grassBox.rotateZ((rng() - 0.5) * 0.2);
          grassBox.rotateX((rng() - 0.5) * 0.2);
          grassBox.translate(jx, jy + h / 2, jz);
          grassGeos.push(grassBox);
          blocks.push([jx, jy + h / 2, jz, w * 0.9, 1]);
        }
      }
    }
  }

  function merge(geometries) {
    const pos = [],
      norm = [],
      idx = [],
      uv = [];
    let offset = 0;
    for (const g of geometries) {
      if (g.attributes.position) pos.push(...g.attributes.position.array);
      if (g.attributes.normal) norm.push(...g.attributes.normal.array);
      if (g.attributes.uv) uv.push(...g.attributes.uv.array);
      if (g.index) {
        for (let i = 0; i < g.index.array.length; i++) {
          idx.push(g.index.array[i] + offset);
        }
      } else {
        // Fallback for unindexed geometries
        for (let i = 0; i < g.attributes.position.count; i++) {
          idx.push(i + offset);
        }
      }
      offset += g.attributes.position.count;
    }
    const geom = new THREE.BufferGeometry();
    if (pos.length > 0)
      geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (norm.length > 0)
      geom.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    if (uv.length > 0)
      geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (idx.length > 0) geom.setIndex(idx);
    return geom;
  }

  const mergedRock = merge(rockGeos);
  const mergedGrass = merge(grassGeos);

  // Clean up
  rockGeos.forEach((g) => g.dispose());
  grassGeos.forEach((g) => g.dispose());

  return {rock: mergedRock, grass: mergedGrass, blocks};
}
if (typeof window !== 'undefined')
  window.createRockArchGeometries = createRockArchGeometries;

// The boulders' look in a material of its own: theirs has shorter code
// (shortenPropLight in terrain-chunks.js), so an arch, which isn't instanced,
// needed another shader for it in flight
export var rockArchMat = createMaterial(ROCK_LOOK);
export var rockArchGrassMat = createMaterial({color: 0x7cb342});

export var castleRuinsGeo = buildCastleRuinsGeo();
export var castleRuinsMat = createMaterial({
  color: 0xffffff,
  vertexColors: true,
  flatShading: true,
  roughness: 0.88,
});

// Windmill geometries
// Windmills: Polyfork's Windmill (farm-models.js), the tower and its sails
// about their hub, drawn at 1.5 times these sizes
var windmillGeos = buildWindmillGeos();
export var windmillBaseGeo = windmillGeos.base;
export var windmillBladesGeo = windmillGeos.blades;
// The hub's place on the tower (units, at full size)
export var windmillHub = windmillGeos.hub;
export var windmillBaseMat = createMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.9,
});
export var windmillBladesMat = createMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.9,
});
// The same, still: for sails knocked off (breakables.js)
export var windmillBladesStillMat = createMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.9,
});
export var windmillBladesDepthMat = new THREE.MeshDepthMaterial({
  depthPacking: THREE.RGBADepthPacking,
});

// Lighthouse: Polyfork's Old Lighthouse (polyfork.dev, free licence; the
// model's source is vendored unchanged in third-party/polyfork). Built once at
// load and split by paint into the parts the game treats differently: the
// rock islet stays put when the tower is knocked down, the lantern panes glow
// like our old lamp and the small windows light up with the houses'.
var lighthouseVertexMat = createMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.85,
});
// Pale frosted glass by day; game-loop.js lights it up at dusk with the
// streetlights
export var lighthouseLampMat = createMaterial({
  color: 0xd2cfbc,
  emissive: 0xffd98a,
  emissiveIntensity: 0.0,
});
// Lantern centre height in the model's own frame, matched to our old tower
// (the beam and spotlight hang at 63 before the chunk's 2x scale)
const LIGHTHOUSE_LANTERN_Y = 63;
var lighthouseParts = buildPolyforkLighthouse();

// Splits a Polyfork asset's triangles into zones by their exact vertex colour
// (zones: name -> THREE.Color; anything else goes to `rest`), in the asset's
// own frame. Returns arrays of x, y, z, r, g, b per vertex.
function splitPolyforkAsset(asset, zones, rest) {
  asset.updateMatrixWorld(true);
  const key = (c) => c.getHexString();
  const buckets = {[rest]: []};
  const zoneOf = new Map();
  for (const [name, color] of Object.entries(zones)) {
    buckets[name] = [];
    zoneOf.set(key(color), name);
  }
  const c = new THREE.Color();
  const v = new THREE.Vector3();
  asset.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const pos = g.attributes.position;
    const col = g.attributes.color;
    for (let t = 0; t < pos.count; t += 3) {
      c.fromBufferAttribute(col, t);
      const zone = zoneOf.get(key(c)) || rest;
      for (let i = t; i < t + 3; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        c.fromBufferAttribute(col, i);
        buckets[zone].push(v.x, v.y, v.z, c.r, c.g, c.b);
      }
    }
  });
  return buckets;
}

// A zone's arrays as a vertex-coloured geometry, scaled
function polyforkZoneGeo(arr, scale) {
  const n = arr.length / 6;
  const p = new Float32Array(n * 3);
  const cc = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      p[i * 3 + k] = arr[i * 6 + k] * scale;
      cc[i * 3 + k] = arr[i * 6 + 3 + k];
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

// A Polyfork colour option as resolved by its createAsset (an explicit
// option, else the colourway preset's, else the default)
function polyforkColor(module, S, name) {
  return new THREE.Color(
    S[name] ?? module.presets[S.colorway]?.[name] ?? module.params[name].default
  );
}

function buildPolyforkLighthouse() {
  const S = {
    colorway: 'harbour-red',
    bands: 5,
    jetty: false,
    antenna: false,
  };
  const pick = (name) => polyforkColor(polyforkLighthouse, S, name);
  const buckets = splitPolyforkAsset(
    polyforkLighthouse.createAsset(S),
    {glass: pick('glass'), window: pick('window'), rock: pick('rock')},
    'tower'
  );
  // Scale so the lantern sits where our old one did
  let gy0 = Infinity;
  let gy1 = -Infinity;
  for (let i = 1; i < buckets.glass.length; i += 6) {
    gy0 = Math.min(gy0, buckets.glass[i]);
    gy1 = Math.max(gy1, buckets.glass[i]);
  }
  const scale = LIGHTHOUSE_LANTERN_Y / ((gy0 + gy1) / 2);
  return {
    tower: polyforkZoneGeo(buckets.tower, scale),
    glass: polyforkZoneGeo(buckets.glass, scale),
    window: polyforkZoneGeo(buckets.window, scale),
    rock: polyforkZoneGeo(buckets.rock, scale),
  };
}

// The keeper's cottage: Polyfork's Porch-Front Cottage, white boards and a
// slate roof, about the size of our old 10 x 10 keeper's house. Its windows
// light up with the village houses'.
const KEEPER_COTTAGE_SCALE = 1.6;
var keeperCottageParts = buildKeeperCottage();

function buildKeeperCottage() {
  const S = {colorway: 'slate-white', windows: 2};
  const buckets = splitPolyforkAsset(
    polyforkCottage.createAsset(S),
    {pane: polyforkColor(polyforkCottage, S, 'pane')},
    'body'
  );
  return {
    body: polyforkZoneGeo(buckets.body, KEEPER_COTTAGE_SCALE),
    pane: polyforkZoneGeo(buckets.pane, KEEPER_COTTAGE_SCALE),
  };
}

// A dolphin: Polyfork's Dolphin, a skinned mesh (about 2.5 m long, head
// toward +z, belly at y = 0) with spine bones for swimming. Each call builds
// its own skeleton; `variant` (0 to 1) varies its length and shading a little.
// No shadow: from a leap it made big soft blots on the water.
var dolphinMat = createMaterial({vertexColors: true, flatShading: true});
export function createDolphinModel(variant = 0.5) {
  const asset = createPolyforkDolphin({
    length: 2.3 + variant * 0.5,
    build: 0.3 + variant * 0.4,
    pale: 0.9 + variant * 0.25,
  });
  const bones = {};
  asset.traverse((o) => {
    if (o.isSkinnedMesh) {
      o.material = dolphinMat;
      o.castShadow = false;
    }
    if (o.isBone) bones[o.name] = o;
  });
  return {group: asset, bones};
}

// How many of the lighthouse structure's first parts make up the tower (they
// topple together); the rest are the rock, the keeper's house and the
// flagpole
export const LIGHTHOUSE_TOWER_PARTS = 3;

var flagpoleGeo = new THREE.CylinderGeometry(0.2, 0.2, 20, 4);

function recolorLighthouseTower(baseGeo, baseStripeHex, baseBandHex, palette) {
  const src = baseGeo.getAttribute('color');
  const dst = new Float32Array(src.array.length);
  dst.set(src.array);
  const stripeCol = new THREE.Color(palette.stripe);
  const bandCol = new THREE.Color(palette.band);
  const tmp = new THREE.Color();
  for (let i = 0; i < src.count; i++) {
    tmp.fromBufferAttribute(src, i);
    const hex = tmp.getHexString();
    if (hex === baseStripeHex) {
      dst[i * 3] = stripeCol.r;
      dst[i * 3 + 1] = stripeCol.g;
      dst[i * 3 + 2] = stripeCol.b;
    } else if (hex === baseBandHex) {
      dst[i * 3] = bandCol.r;
      dst[i * 3 + 1] = bandCol.g;
      dst[i * 3 + 2] = bandCol.b;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', baseGeo.getAttribute('position'));
  geo.setAttribute('normal', baseGeo.getAttribute('normal'));
  geo.setAttribute('color', new THREE.BufferAttribute(dst, 3));
  geo.boundingSphere = baseGeo.boundingSphere;
  return geo;
}

function buildLighthouseFlagGeo(hex) {
  const geo = new THREE.BoxGeometry(4, 3, 0.1);
  const count = geo.attributes.position.count;
  const col = new THREE.Color(hex);
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = col.r;
    arr[i * 3 + 1] = col.g;
    arr[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

var _baseLighthouseStripeHex = new THREE.Color(
  LIGHTHOUSE_PALETTES[0].stripe
).getHexString();
var _baseLighthouseBandHex = new THREE.Color(
  LIGHTHOUSE_PALETTES[0].band
).getHexString();
var lighthouseTowerGeos = LIGHTHOUSE_PALETTES.map((palette, idx) =>
  idx === 0
    ? lighthouseParts.tower
    : recolorLighthouseTower(
        lighthouseParts.tower,
        _baseLighthouseStripeHex,
        _baseLighthouseBandHex,
        palette
      )
);
var lighthouseFlagGeos = LIGHTHOUSE_PALETTES.map((palette) =>
  buildLighthouseFlagGeo(palette.flag)
);

// Polyfork's pier deck sections (building-models.js), in buildingMat
export var pierDeckGeo = buildPierGeo();
export var pierDeckLGeo = buildPierGeo(true);
export var pierDeckMat = buildingMat;
export var pierPostGeo = new THREE.CylinderGeometry(1, 1, 10, 6);
export var woodMat = createMaterial({color: 0x5d4037, flatShading: true});

// Bridge geometries (for West Coast Highway elevated viaducts)
export var BRIDGE_SEGMENT_LENGTH = 30; // Z-length of each road/bridge segment

// 1. Road deck: thin 1.5-unit slab (used for all road segments, keeping ground roads paper-thin)
export var bridgeDeckGeo = new THREE.BoxGeometry(
  ChillFlightLogic.ROAD_WIDTH * 2 + 4,
  1.5, // Deck thickness
  BRIDGE_SEGMENT_LENGTH
);

// Lane marking offsets and paint colours baked directly into the continuous
// highway and slip-road ribbons (highway-ribbon.js).
export const ROAD_LANE_LINE_X = ChillFlightLogic.ROAD_WIDTH / 2;
export const ROAD_EDGE_LINE_X = ChillFlightLogic.ROAD_WIDTH - 1.5;
export const SLIP_EDGE_LINE_X = ChillFlightLogic.SLIP.HALF - 1.2;
export var ROAD_PAINT = {
  white: new THREE.Color(0xf2f0e6),
  yellow: new THREE.Color(0xe8c24a),
};

// 2. Box girder: trapezoidal underside attached ONLY under elevated bridge spans
function createBridgeGirderGeometry() {
  const shape = new THREE.Shape();
  const wTop = ChillFlightLogic.ROAD_WIDTH + 1.5; // 31.5 -> total width 63
  const wBot = ChillFlightLogic.ROAD_WIDTH - 9; // 21 -> total width 42
  const yTop = -0.75; // Flush against bottom of deck
  const yBot = -4.75; // Depth of 4.0 units
  shape.moveTo(-wTop, yTop);
  shape.lineTo(wTop, yTop);
  shape.lineTo(wBot, yBot);
  shape.lineTo(-wBot, yBot);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: BRIDGE_SEGMENT_LENGTH,
    bevelEnabled: false,
  });
  geo.translate(0, 0, -BRIDGE_SEGMENT_LENGTH / 2);
  geo.computeVertexNormals();
  return geo;
}
export var bridgeGirderGeo = createBridgeGirderGeometry();

// 3. Modern parapet railings for bridge spans
export var bridgeRailGeo = new THREE.BoxGeometry(
  1.2,
  2.6,
  BRIDGE_SEGMENT_LENGTH
);

// 4. Hammerhead pier cap (sculpted concrete bracket supporting the deck)
function createBridgePierCapGeometry() {
  const shape = new THREE.Shape();
  const wTop = ChillFlightLogic.ROAD_WIDTH - 2; // 28 -> spans 56 units under the deck
  const wSeat = 6.5; // Shaft seat width 13 units
  const yTop = -0.75; // Flush with deck bottom
  const yTip = -2.2; // Tapered outer cantilever wings
  const ySeat = -7.0; // Seat for pylon shaft
  shape.moveTo(-wTop, yTop);
  shape.lineTo(wTop, yTop);
  shape.lineTo(wTop, yTip);
  shape.lineTo(wSeat, ySeat);
  shape.lineTo(-wSeat, ySeat);
  shape.lineTo(-wTop, yTip);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 8,
    bevelEnabled: false,
  });
  geo.translate(0, 0, -4);
  geo.computeVertexNormals();
  return geo;
}
export var bridgePierCapGeo = createBridgePierCapGeometry();

// 5. Faceted octagonal pylon shaft (scalable Y)
function createBridgePierShaftGeometry() {
  // Octagonal column, width 10, depth 8, height 1.0 (from Y=0 down to Y=-1)
  const geo = new THREE.CylinderGeometry(1, 1, 1, 8);
  geo.scale(5.0, 1, 4.0);
  geo.translate(0, -0.5, 0); // Origin at top so scaling Y stretches downward
  geo.computeVertexNormals();
  return geo;
}
export var bridgePierShaftGeo = createBridgePierShaftGeometry();

// 6. Foundation caisson footing (anchors pier into terrain/water)
function createBridgePierFootingGeometry() {
  const geo = new THREE.CylinderGeometry(1, 1, 4.5, 8);
  geo.scale(7.5, 1, 6.5); // Width 15, depth 13, height 4.5
  geo.computeVertexNormals();
  return geo;
}
export var bridgePierFootingGeo = createBridgePierFootingGeometry();

// Expose geometries for debug model viewer and global access
if (typeof window !== 'undefined') {
  window.bridgeGirderGeo = bridgeGirderGeo;
  window.bridgePierCapGeo = bridgePierCapGeo;
  window.bridgePierShaftGeo = bridgePierShaftGeo;
  window.bridgePierFootingGeo = bridgePierFootingGeo;
}

export var bridgeDeckMat = addRoadSnow(
  addHeadlightPool(
    addRoadSurface(
      createMaterial({
        color: 0x4a4a4a,
        flatShading: true,
        diffuseRoughness: 0.6,
      }),
      {
        street: true,
      }
    ),
    2.2
  )
); // Asphalt gray
// Continuous vertex-colored highway & slip-road ribbons (highway-ribbon.js):
// replaces both the instanced deck planks and floating paint strips with one
// shader that keeps world-space asphalt grain, headlights, and settling snow.
export var highwayRibbonMat = addRoadSnow(
  addHeadlightPool(
    addRoadSurface(
      createMaterial({
        color: 0xffffff,
        vertexColors: true,
        flatShading: true,
        diffuseRoughness: 0.6,
      })
    ),
    2.2
  )
);
// (Colours made while the module loads are converted from sRGB, as the
// heartland asphalt's is; the much lighter dusty and snowy ones are taken
// as they are, the way the prototypes looked)
export var ROAD_ASPHALT = {
  base: new THREE.Color(0x4a4a4a),
  dust: new THREE.Color().setHex(0x6f665a, THREE.LinearSRGBColorSpace), // Sun-bleached, sand-dusted
  snow: new THREE.Color().setHex(0x8d939b, THREE.LinearSRGBColorSpace), // Snow-dusted pale grey
  alien: new THREE.Color(0x504658), // A faint purple-grey
  dirt: new THREE.Color().setHex(0xa88c64, THREE.LinearSRGBColorSpace), // Packed desert dirt
};
// Sloped gravel/earth verges along ground stretches of the highways
export var ROAD_VERGE = {
  base: new THREE.Color(0x8a826c),
  dust: new THREE.Color().setHex(0x8e7c62, THREE.LinearSRGBColorSpace),
  dirt: new THREE.Color().setHex(0xb0946a, THREE.LinearSRGBColorSpace),
  snow: new THREE.Color().setHex(0xb8c0ca, THREE.LinearSRGBColorSpace),
  alien: new THREE.Color(0x5c5166),
};
// The highways' railings: white, coloured per piece like the decks. Grey
// concrete, sun-bleached to sandstone in the desert and frosted in the north.
export var highwayRailMat = addRoadSurface(
  createMaterial({
    color: 0xffffff,
    flatShading: true,
  }),
  {structure: true}
);
export var ROAD_RAIL = {
  base: new THREE.Color(0x626262),
  dust: new THREE.Color().setHex(0xb39d7c, THREE.LinearSRGBColorSpace),
  snow: new THREE.Color().setHex(0xa3a8ae, THREE.LinearSRGBColorSpace),
  alien: new THREE.Color(0x665a70),
};
// A town street's slab of asphalt (a unit box, scaled to each piece)
export var townStreetGeo = new THREE.BoxGeometry(1, 1, 1);
export var bridgePilingMat = addRoadSurface(
  createMaterial({
    color: 0x626262,
    flatShading: true,
  }),
  {structure: true}
); // Concrete gray
export var bridgeGirderMat = addRoadSurface(
  createMaterial({
    color: 0x555555,
    flatShading: true,
  }),
  {structure: true}
); // Girder concrete gray
if (typeof window !== 'undefined') {
  window.bridgeGirderMat = bridgeGirderMat;
}

// Streetlight geometries
export var streetlightPoleGeo = new THREE.CylinderGeometry(0.5, 0.8, 25, 6);
streetlightPoleGeo.translate(0, 12.5, 0); // Origin at base
export var streetlightArmGeo = new THREE.CylinderGeometry(0.3, 0.5, 18, 6);
streetlightArmGeo.rotateZ(Math.PI / 2);
streetlightArmGeo.translate(8.5, 24, 0);
export var streetlightBulbGeo = new THREE.BoxGeometry(1.5, 0.5, 1);
streetlightBulbGeo.translate(17, 23.8, 0);

export var streetlightPoleMat = createMaterial({
  color: 0x222222,
  flatShading: true,
});
export const streetlightBulbMat = createMaterial({
  color: 0xffffff,
  emissive: 0xffeebb,
  emissiveIntensity: 2.0,
  flatShading: true,
});

// Streetlight Decal
export var streetlightDecalGeo = new THREE.PlaneGeometry(40, 40);
streetlightDecalGeo.rotateX(-Math.PI / 2);
var decalCanvas = document.createElement('canvas');
decalCanvas.width = 128;
decalCanvas.height = 128;
var decalCtx = decalCanvas.getContext('2d');
var decalGradient = decalCtx.createRadialGradient(64, 64, 0, 64, 64, 64);
decalGradient.addColorStop(0, 'rgba(120, 110, 60, 0.4)');
decalGradient.addColorStop(0.2, 'rgba(100, 90, 45, 0.25)');
decalGradient.addColorStop(0.5, 'rgba(60, 50, 25, 0.1)');
decalGradient.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
decalCtx.fillStyle = decalGradient;
decalCtx.fillRect(0, 0, 128, 128);
var decalTex = new THREE.CanvasTexture(decalCanvas);
export const streetlightDecalMat = new THREE.MeshBasicMaterial({
  map: decalTex,
  transparent: true,
  opacity: 1.0,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});
// Pools of light on the ground fade out near the edge of the render radius.
// flicker: the pool breathes like firelight, each at its own phase.
function decalFade(shader, flicker) {
  if (terrainUniforms) {
    shader.uniforms.uCameraPosXZ = terrainUniforms.uCameraPosXZ;
    shader.uniforms.uRenderRadius = terrainUniforms.uRenderRadius;
  }
  shader.vertexShader =
    `
    uniform vec2 uCameraPosXZ;
    varying float vDistanceXZ;
  ` + shader.vertexShader;
  if (flicker) {
    shader.uniforms.uTime = animationUniforms.uTime;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
       uniform float uTime;
       varying float vFlicker;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       #ifdef USE_INSTANCING
       float phase = instanceMatrix[3][0] + instanceMatrix[3][2];
       #else
       float phase = 0.0;
       #endif
       vFlicker = 0.85 + 0.1 * sin(uTime * 7.0 + phase)
         + 0.05 * sin(uTime * 17.0 + phase * 1.7);`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
       varying float vFlicker;`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_fragment>',
      `#include <fog_fragment>
       gl_FragColor.rgb *= vFlicker;`
    );
  }
  shader.vertexShader = shader.vertexShader.replace(
    `#include <worldpos_vertex>`,
    `#include <worldpos_vertex>
     vec4 customWorldPosition = vec4( transformed, 1.0 );
     #ifdef USE_INSTANCING
       customWorldPosition = instanceMatrix * customWorldPosition;
     #endif
     customWorldPosition = modelMatrix * customWorldPosition;
     vDistanceXZ = length(customWorldPosition.xz - uCameraPosXZ);`
  );
  shader.fragmentShader =
    `
    uniform float uRenderRadius;
    varying float vDistanceXZ;
  ` + shader.fragmentShader;
  shader.fragmentShader = shader.fragmentShader.replace(
    `#include <fog_fragment>`,
    `#include <fog_fragment>
     if (uRenderRadius > 0.0) {
       float distRatio = vDistanceXZ / uRenderRadius;
       gl_FragColor.a *= (1.0 - smoothstep(0.9, 0.99, distRatio));
     }`
  );
}
streetlightDecalMat.onBeforeCompile = (shader) => decalFade(shader, false);

// Tents (Polyfork's Camp Tent, building-models.js): one vertex-coloured
// geometry per colour, all drawn in buildingMat
export var tentGeos = buildTentGeos();
export var tentMat = buildingMat;

// Stone-ring campfire geometries and materials (farm-models.js)
var _campfireGeos = buildCampfireGeos();
export var fireLogGeo = _campfireGeos.fireLogGeo;
export var fireCoreGeo = _campfireGeos.fireCoreGeo;
export var fireLogMat = createMaterial({
  color: 0xffffff,
  vertexColors: true,
  flatShading: true,
  roughness: 0.88,
});
export var fireMat = createMaterial({
  color: 0xffffff,
  vertexColors: true,
  emissive: 0xff5500,
  emissiveIntensity: 2.0,
  flatShading: true,
});
// At night a campfire throws a warm, flickering pool of light on the ground
// around it: a soft decal added over the ground (no real light, so it costs
// one draw per chunk with campfires). The game loop fades it in after dusk.
var fireGlowCanvas = document.createElement('canvas');
fireGlowCanvas.width = 128;
fireGlowCanvas.height = 128;
var fireGlowCtx = fireGlowCanvas.getContext('2d');
var fireGlowGradient = fireGlowCtx.createRadialGradient(64, 64, 0, 64, 64, 64);
fireGlowGradient.addColorStop(0, 'rgba(255, 150, 60, 0.7)');
fireGlowGradient.addColorStop(0.25, 'rgba(220, 100, 35, 0.4)');
fireGlowGradient.addColorStop(0.6, 'rgba(120, 50, 15, 0.14)');
fireGlowGradient.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
fireGlowCtx.fillStyle = fireGlowGradient;
fireGlowCtx.fillRect(0, 0, 128, 128);
export const fireGlowMat = new THREE.MeshBasicMaterial({
  map: new THREE.CanvasTexture(fireGlowCanvas),
  transparent: true,
  opacity: 0.0,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});
fireGlowMat.onBeforeCompile = (shader) => decalFade(shader, true);

// Smoke geometry and material community
export var smokeGeo = new THREE.BoxGeometry(2, 2, 2);
export var smokeMat = createMaterial({
  color: 0x888888,
  transparent: true,
  opacity: 0.4,
  flatShading: true,
});

export var whiteSmokeMat = createMaterial({
  color: 0xdddddd,
  transparent: true,
  opacity: 0.6,
  flatShading: true,
});

// --- GPU ANIMATION SHADER INJECTIONS ---
export const animationUniforms = {uTime: {value: 0}};

// Trees sway in the wind: canopies lean downwind in slow, uneven gusts, more
// in overcast weather (uWindStrength, set by the game loop). The sway grows
// with height above the trunk top, so trunks stay put, and each tree has its
// own phase. The wind blows one way across the world: the offset is turned
// into each instance's rotated, scaled space. Shadows don't sway.
export const windUniforms = {uWindStrength: {value: 1}};
// The direction the wind blows toward (WIND_DIR_X, WIND_DIR_Z in
// terrain-gen.js, which also turns the windmills into it)
export const WIND_DIR_GLSL = `normalize(vec3(${WIND_DIR_X.toFixed(1)}, 0.0, ${WIND_DIR_Z.toFixed(1)}))`;
export {WINDMILL_ROT_Y};

// How a crown bends: from what height up, and by how much a unit above it (the
// numbers are uniforms, so trees and bushes share a shader)
function addWindSway(material, {bendStart, bendPerUnit}) {
  const base = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    base(shader, renderer);
    shader.uniforms.uTime = animationUniforms.uTime;
    shader.uniforms.uWindStrength = windUniforms.uWindStrength;
    shader.uniforms.uWindBend = {
      value: new THREE.Vector2(bendStart, bendPerUnit),
    };
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
       uniform vec2 uWindBend;
       uniform float uTime;
       uniform float uWindStrength;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       #ifdef USE_INSTANCING
         mat3 treeBasis = mat3(instanceMatrix);
         vec2 treePos = instanceMatrix[3].xz;
       #else
         mat3 treeBasis = mat3(1.0);
         vec2 treePos = vec2(0.0);
       #endif
       float swayPhase = dot(treePos, vec2(0.013, 0.017));
       float gust = 0.55 + 0.45 * sin(uTime * 0.31 + treePos.x * 0.0021 + treePos.y * 0.0013);
       float sway = (0.6 + sin(uTime * 1.25 + swayPhase) + 0.3 * sin(uTime * 2.7 + swayPhase * 1.7))
                  * gust * uWindStrength;
       float bend = max(transformed.y - uWindBend.x, 0.0) * uWindBend.y;
       // World-space offset, in this instance's space (rotation and uniform scale).
       vec3 swayWorld = ${WIND_DIR_GLSL} * sway * bend;
       transformed += transpose(treeBasis) * swayWorld / max(dot(treeBasis[0], treeBasis[0]), 1e-4);`
    );
  };
  material.customProgramCacheKey = () => 'windSway';
}

// Canopies start ~4 units up (pines lower, but their trunks are short).
addWindSway(treeLeavesBaseMat, {bendStart: 4, bendPerUnit: 0.08});

// A low plane's prop wash pushes treetops and bushes aside (tree-wash.js):
// uWash is where it lands (x, z), the plane's height, and its strength (0
// when nothing's near, which skips it all). Each crown leans away from that
// spot as a whole, more the higher up the tree and the nearer the plane,
// with a quick shiver. Trees further than WASH_RADIUS across bail out after
// one distance check, so leaves far from the plane cost next to nothing.
export const WASH_RADIUS = 45;
// How high above a leaf the plane can be and still stir it (units)
export const WASH_HEIGHT = 45;
export const washUniforms = {uWash: {value: new THREE.Vector4()}};
function addPropWash(material, {bendStart, bendPerUnit, push}) {
  const base = material.onBeforeCompile;
  const key = material.customProgramCacheKey?.() || '';
  material.onBeforeCompile = (shader, renderer) => {
    base(shader, renderer);
    shader.uniforms.uTime = animationUniforms.uTime;
    shader.uniforms.uWash = washUniforms.uWash;
    shader.uniforms.uWashBend = {
      value: new THREE.Vector2(bendStart, bendPerUnit * push),
    };
    const needsTime = !/uniform float uTime;/.test(shader.vertexShader);
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
       uniform vec4 uWash;
       uniform vec2 uWashBend;
       ${needsTime ? 'uniform float uTime;' : ''}`
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       #ifdef USE_INSTANCING
       if (uWash.w > 0.0) {
         // Measured from the trunk, so the crown leans as one
         vec2 washDv = instanceMatrix[3].xz - uWash.xy;
         float washD2 = dot(washDv, washDv);
         if (washD2 < ${(WASH_RADIUS * WASH_RADIUS).toFixed(1)}) {
           mat3 washBasis = mat3(instanceMatrix);
           float washY = dot(vec3(washBasis[0].y, washBasis[1].y, washBasis[2].y), transformed) + instanceMatrix[3].y;
           float washD = sqrt(washD2);
           float above = uWash.z - washY;
           float s = uWash.w * (1.0 - smoothstep(${(WASH_RADIUS * 0.3).toFixed(1)}, ${WASH_RADIUS.toFixed(1)}, washD))
                         * (1.0 - smoothstep(${(WASH_HEIGHT * 0.4).toFixed(1)}, ${WASH_HEIGHT.toFixed(1)}, above))
                         * step(-20.0, above);
           // Right under the plane it's pressed down more than aside
           vec2 washPush = washDv / max(washD, 10.0) * s;
           float washPhase = dot(instanceMatrix[3].xz, vec2(0.031, 0.023));
           washPush += vec2(-washPush.y, washPush.x) * sin(uTime * 13.0 + washPhase) * 0.3;
           float washBend = max(transformed.y - uWashBend.x, 0.0) * uWashBend.y
                          * (1.0 + 0.25 * sin(uTime * 9.0 + washPhase * 2.0));
           vec3 washWorld = vec3(washPush.x, -0.3 * s, washPush.y) * washBend;
           transformed += transpose(washBasis) * washWorld / max(dot(washBasis[0], washBasis[0]), 1e-4);
         }
       }
       #endif`
    );
  };
  material.customProgramCacheKey = () => key + 'propWash';
}
addPropWash(treeLeavesBaseMat, {bendStart: 4, bendPerUnit: 0.08, push: 3.2});
addWindSway(bushBaseMat, {bendStart: 0, bendPerUnit: 0.05});
addPropWash(bushBaseMat, {bendStart: 0, bendPerUnit: 0.25, push: 3.2});

// While a mushroom trip is on (mushroom-trip.js), the mushrooms near the
// camera dance: each bobs (squash and stretch from its foot), sways its cap
// side to side and twists, on its own phase. x = strength 0-1 (0 skips it
// all, so it costs nothing the rest of the time), y = dance clock (s).
// Stalk and cap run the same maths so they stay joined. Only the drawn shape
// moves: hits still use the standing mushroom, and shadows stay still.
export const mushroomDanceUniforms = {
  uMushroomDance: {value: new THREE.Vector2()},
};
const MUSHROOM_DANCE_RADIUS = 1200; // under the 1-chunk far-model swap
function addMushroomDance(material) {
  const base = material.onBeforeCompile;
  const key = material.customProgramCacheKey?.() || '';
  material.onBeforeCompile = (shader, renderer) => {
    base(shader, renderer);
    shader.uniforms.uMushroomDance = mushroomDanceUniforms.uMushroomDance;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
       uniform vec2 uMushroomDance;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       #ifdef USE_INSTANCING
       if (uMushroomDance.x > 0.001) {
         vec2 danceDv = instanceMatrix[3].xz - uCameraPosXZ;
         float danceD = length(danceDv);
         if (danceD < ${MUSHROOM_DANCE_RADIUS.toFixed(1)}) {
           float amt = uMushroomDance.x * (1.0 - smoothstep(${(MUSHROOM_DANCE_RADIUS * 0.6).toFixed(1)}, ${MUSHROOM_DANCE_RADIUS.toFixed(1)}, danceD));
           float ph = dot(instanceMatrix[3].xz, vec2(0.031, 0.047));
           float t = uMushroomDance.y;
           // 0 at the foot (y -1.3), 1 at the crown (y 17.1)
           float up = transformed.y + 1.3;
           float h = clamp(up / 18.4, 0.0, 1.0);
           // Bob ~1.6 times a second, squashing wide as it drops
           float stretch = 0.16 * amt * sin(t * 10.0 + ph);
           transformed.y = up * (1.0 + stretch) - 1.3;
           transformed.xz *= 1.0 - 0.5 * stretch * h;
           // Twist back and forth, more toward the cap
           float tw = 0.7 * amt * sin(t * 2.5 + ph * 1.7) * h;
           float tc = cos(tw);
           float ts = sin(tw);
           transformed.xz = vec2(tc * transformed.x - ts * transformed.z, ts * transformed.x + tc * transformed.z);
           // Sway the cap side to side on the half beat, bending like a noodle
           float lean = 6.0 * amt * sin(t * 5.0 + ph * 1.3) * h * h;
           transformed.xz += vec2(cos(ph * 3.0), sin(ph * 3.0)) * lean;
           transformed.y -= 0.12 * abs(lean) * h;
         }
       }
       #endif`
    );
  };
  material.customProgramCacheKey = () => key + 'mushroomDance';
}
// The caps used to share treeLeavesBaseMat; they get their own copy (same
// look, same wind and prop wash) so only mushrooms dance. Instanced caps and
// stalks are their own draw calls anyway, so this adds a shader, not calls.
export var mushroomCapMat = createMaterial({
  color: 0xffffff,
  vertexColors: true,
  flatShading: true,
  foliage: true,
});
addWindSway(mushroomCapMat, {bendStart: 4, bendPerUnit: 0.08});
addPropWash(mushroomCapMat, {bendStart: 4, bendPerUnit: 0.08, push: 3.2});
addMushroomDance(mushroomCapMat);
addMushroomDance(mushroomStalkMat);

// Snow settles on trees, bushes, rocks and roofs while it falls, as it does
// on the roads, and melts after (weather-manager.js)
for (const mat of [treeLeavesBaseMat, bushBaseMat]) addSettlingSnow(mat, 0.8);
for (const mat of [
  rockMat,
  graniteMat,
  houseTintMat, // distant houses, and pale wool and coats
  houseVertexTintMat,
  houseChimneyMat,
  strawHutMat,
  barnMat,
  buildingMat,
  castleRuinsMat,
  windmillBaseMat,
  hayBaleMat,
  fallenLogMat,
]) {
  addSettlingSnow(mat);
}

windmillBladesMat.onBeforeCompile = (shader) => {
  shader.uniforms.uTime = animationUniforms.uTime;
  shader.vertexShader = shader.vertexShader.replace(
    '#include <common>',
    `#include <common>\nuniform float uTime;`
  );
  shader.vertexShader = shader.vertexShader.replace(
    '#include <begin_vertex>',
    `
        #include <begin_vertex>
        float c = cos(uTime * 1.5);
        float s = sin(uTime * 1.5);
        mat3 rotZ = mat3(c, -s, 0.0, s, c, 0.0, 0.0, 0.0, 1.0);
        transformed = rotZ * transformed;
    `
  );
};
windmillBladesDepthMat.onBeforeCompile = windmillBladesMat.onBeforeCompile;

fireMat.onBeforeCompile = (shader) => {
  shader.uniforms.uTime = animationUniforms.uTime;
  shader.vertexShader = shader.vertexShader.replace(
    '#include <common>',
    `#include <common>\nuniform float uTime;`
  );
  shader.vertexShader = shader.vertexShader.replace(
    '#include <begin_vertex>',
    `
        #include <begin_vertex>
        #ifdef USE_INSTANCING
        float phase = instanceMatrix[3][0] + instanceMatrix[3][2];
        #else
        float phase = 0.0;
        #endif
        float pulse = 1.0 + sin(uTime * 10.0 + phase) * 0.2;
        transformed *= pulse;
    `
  );
};

var smokeShaderInject = (shader, isChimney) => {
  shader.uniforms.uTime = animationUniforms.uTime;
  shader.uniforms.uWindStrength = windUniforms.uWindStrength;
  shader.vertexShader = shader.vertexShader.replace(
    '#include <common>',
    `#include <common>\nuniform float uTime;\nuniform float uWindStrength;\nvarying float vFade;\nvarying vec3 vSmokeViewPos;`
  );
  shader.vertexShader = shader.vertexShader.replace(
    '#include <begin_vertex>',
    `
        #include <begin_vertex>
        #ifdef USE_INSTANCING
        float particleIndex = float(gl_InstanceID % ${isChimney ? 4 : 5});
        float phase = mod(instanceMatrix[3][0] + instanceMatrix[3][2], 10.0);
        #else
        float particleIndex = 0.0;
        float phase = 0.0;
        #endif
        
        float maxLifetime = ${isChimney ? '2.4' : '2.0'};
        float offsetTime = mod(uTime * 0.5 + particleIndex * ${isChimney ? '0.6' : '0.4'} + phase, maxLifetime);
        float age = offsetTime / maxLifetime;
        
        // Emitter angle combines phase-based unique direction with slow global sway
        float emitterAngle = phase * 1.34 + sin(uTime * 0.2 + phase) * 0.5;
        
        // Dynamic fanning out / cone-spread per particle
        float particleAngle = emitterAngle + (particleIndex - ${isChimney ? '1.5' : '2.0'}) * 0.35;
        
        // Turbulence sways that grow larger as the particle rises
        float turbulence = offsetTime * 0.5;
        float swayX = sin(uTime * 1.2 + particleIndex * 2.3 + phase) * turbulence * 3.5;
        float swayZ = cos(uTime * 1.0 + particleIndex * 1.7 + phase * 1.3) * turbulence * 3.5;
        
        float rise = offsetTime * ${isChimney ? '45.0' : '60.0'};
        // A little wander of its own, but mostly carried downwind, the
        // same way as the trees lean and the clouds drift
        float driftX = cos(particleAngle) * offsetTime * ${isChimney ? '4.0' : '5.0'} + swayX;
        float driftZ = sin(particleAngle) * offsetTime * ${isChimney ? '4.0' : '5.0'} + swayZ;
        #ifdef USE_INSTANCING
          mat3 smokeBasis = mat3(instanceMatrix);
        #else
          mat3 smokeBasis = mat3(1.0);
        #endif
        vec3 smokeWind = transpose(smokeBasis) * (${WIND_DIR_GLSL} *
          offsetTime * ${isChimney ? '13.0' : '15.0'} * uWindStrength) /
          max(dot(smokeBasis[0], smokeBasis[0]), 1e-4);
        driftX += smokeWind.x;
        driftZ += smokeWind.z;
        
        float smokeScale = (${isChimney ? '0.8' : '1.0'} + particleIndex * ${isChimney ? '0.3' : '0.5'}) * (1.0 + offsetTime * ${isChimney ? '0.6' : '0.5'});
        
        float st = sin(offsetTime * ${isChimney ? '0.5' : '1.0'});
        float ct = cos(offsetTime * ${isChimney ? '0.5' : '1.0'});
        mat3 rotY = mat3(ct, 0.0, st, 0.0, 1.0, 0.0, -st, 0.0, ct);
        mat3 rotZ = mat3(ct, -st, 0.0, st, ct, 0.0, 0.0, 0.0, 1.0);
        
        transformed = rotY * rotZ * transformed * smokeScale;
        transformed.x += driftX;
        transformed.y += rise;
        transformed.z += driftZ;
        
        // Smoothstep fade in at start and fade out at end
        float fadeIn = smoothstep(0.0, 0.15, age);
        float fadeOut = 1.0 - smoothstep(0.4, 1.0, age);
        vFade = fadeIn * fadeOut;
    `
  );
  shader.vertexShader = shader.vertexShader.replace(
    '#include <project_vertex>',
    `#include <project_vertex>\nvSmokeViewPos = -mvPosition.xyz;`
  );

  shader.fragmentShader =
    `varying float vFade;\nvarying vec3 vSmokeViewPos;\n` +
    shader.fragmentShader;
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <color_fragment>',
    // Puffs fade out right by the camera: flying or looking through one
    // would otherwise fill the screen with a flat see-through box
    `#include <color_fragment>
    diffuseColor.a *= vFade * smoothstep(6.0, 30.0, length(vSmokeViewPos));`
  );
};

smokeMat.onBeforeCompile = (shader) => smokeShaderInject(shader, false);
whiteSmokeMat.onBeforeCompile = (shader) => smokeShaderInject(shader, true);

// Sailboat geometries (building-models.js)
var _sailboatGeos = buildSailboatGeos();
export var boatHullGeo = _sailboatGeos.hull;
export var boatRimGeo = _sailboatGeos.rim;
// The rim with a ring of foam merged in round the hull where it meets the
// water, both white, so the boat sits in the water rather than over its
// shadow in clear shallows. Drawn in the rim's mesh, so it bobs with the boat
// (boat units, 1.8 times smaller than the world).
export var boatRimFoamGeo = (() => {
  const rim = boatRimGeo.index ? boatRimGeo.toNonIndexed() : boatRimGeo;
  const pos = Array.from(rim.attributes.position.array).concat(
    foamRing(1.92, -8.5, 4.6, 0.08, 0.55)
  );
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
})();

export var boatDeckGeo = _sailboatGeos.deck;
export var boatMastGeo = _sailboatGeos.mast;
export var boatBoomGeo = _sailboatGeos.boom;
export var boatSailGeo = _sailboatGeos.sail;

// A steady hash of a boat's index in its chunk, so its drift and look stay
// the same frame to frame (flight-camera.js animates boats with it)
export function boatHash(index, seed) {
  const val = Math.sin(index * 12.9898 + seed * 78.233) * 43758.5453;
  return val - Math.floor(val);
}

// About one sailboat in five is moored: it never drifts, and its sails are
// down, flaked along the boom (#163). Picked by where the boat is in the
// world (x, z), since a boat's index in its chunk is rarely above 2.
export function sailboatMoored(x, z) {
  return boatHash(Math.round(x) * 0.0731 + Math.round(z) * 0.0419, 3) >= 0.8;
}

// The sails of a moored boat, multiplied after the boat's matrix: squashed
// flat down to just above the boom (y 3.12) and drawn in toward it along the
// boat, so the jib bundles onto the cabin roof instead of reaching the bow
const SAIL_FURL_Y = 3.18;
const SAIL_FURL_Z = 2.1;
export const SAIL_FURL = new THREE.Matrix4()
  .makeTranslation(0, SAIL_FURL_Y, SAIL_FURL_Z)
  .multiply(new THREE.Matrix4().makeScale(0.5, 0.05, 0.48))
  .multiply(new THREE.Matrix4().makeTranslation(0, -SAIL_FURL_Y, -SAIL_FURL_Z));

export var boatHullPalette = [
  createMaterial({
    color: 0x9e2426,
    vertexColors: true,
    flatShading: true,
    roughness: 0.72,
  }), // Claret Red
  createMaterial({
    color: 0x1b5241,
    vertexColors: true,
    flatShading: true,
    roughness: 0.72,
  }), // Classic Racing Green
  createMaterial({
    color: 0x1b365d,
    vertexColors: true,
    flatShading: true,
    roughness: 0.72,
  }), // Oxford Navy
];
export var boatRimMat = createMaterial({color: 0xf7f6f2, flatShading: true});
export var boatDeckMat = createMaterial({
  color: 0xffffff,
  vertexColors: true,
  flatShading: true,
  roughness: 0.82,
});
export var boatSailMat = createMaterial({
  color: 0xffffff,
  vertexColors: true,
  flatShading: true,
  roughness: 0.78,
  side: THREE.DoubleSide,
});

function mergeGeometries(geos) {
  let pos = [];
  let norm = [];
  let idx = [];
  let offset = 0;
  for (const g of geos) {
    pos.push(...g.attributes.position.array);
    if (g.attributes.normal) norm.push(...g.attributes.normal.array);
    if (g.index) {
      for (let i = 0; i < g.index.array.length; i++) {
        idx.push(g.index.array[i] + offset);
      }
    } else {
      const count = g.attributes.position.count;
      for (let i = 0; i < count; i++) {
        idx.push(i + offset);
      }
    }
    offset += g.attributes.position.count;
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (norm.length > 0)
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geom.setIndex(idx);
  return geom;
}

// Crystal cluster (western alien land): six-sided prisms with pointed tips,
// a tall one in the middle and shorter ones leaning out around it
// The spires of a crystal cluster: [height, radius, lean (radians),
// direction (radians), offset out from the middle]
export const CRYSTAL_SPIRES = [
  [20, 2.2, 0, 0, 0],
  [13, 1.6, 0.45, 0.3, 2.2],
  [10, 1.4, 0.55, 2.2, 2.0],
  [15, 1.8, 0.35, 4.1, 2.4],
  [7, 1.1, 0.7, 5.3, 2.6],
];
// One spire (prism and tip) where it stands in the cluster
function createCrystalSpireGeometry([h, r, lean, dir, off]) {
  const prism = new THREE.CylinderGeometry(r, r * 1.15, h, 6);
  prism.translate(0, h / 2, 0);
  const tip = new THREE.ConeGeometry(r, r * 2.4, 6);
  tip.translate(0, h + r * 1.2, 0);
  const g = mergeGeometries([prism, tip]);
  g.rotateZ(-lean);
  g.rotateY(dir);
  g.translate(Math.cos(dir) * off, 0, -Math.sin(dir) * off);
  return g;
}
// Each spire by itself, for a cluster shattering (breakables.js)
export var crystalSpireGeos = CRYSTAL_SPIRES.map(createCrystalSpireGeometry);
function createCrystalClusterGeometry() {
  return mergeGeometries(crystalSpireGeos);
}
export var crystalClusterGeo = createCrystalClusterGeometry();
// White, so each cluster's instance colour shows; a faint glow keeps the
// shaded sides from going dark
export var crystalMat = createMaterial({
  color: 0xffffff,
  emissive: 0x2a0a24,
  flatShading: true,
});
// A shard of a shattered crystal: a long thin diamond, unlit so it glows
// its cluster's colour (instance colour), day or night
export var crystalShardGeo = new THREE.OctahedronGeometry(1, 0).scale(
  0.45,
  1.4,
  0.45
);
export var crystalShardMat = new THREE.MeshBasicMaterial({color: 0xffffff});

// Pirate ships: Polyfork's ghost galleon, one geometry per look
// (boat-models.js), indexed by a ship's bodyId, each with a
// ring of foam at its waterline. Their water reflections are the same
// geometries without the foam, flipped, in reflectionMat.
const GHOST_SHIP_GLOW = 0x6fe3cf;
export var pirateShipReflectionGeos = buildPirateShipGeos();
export var pirateShipGeos = pirateShipReflectionGeos.map((geo) =>
  withFoam(geo, 0.8)
);
// Its own copy of the boats' material, glowing a faint sea green after
// dark (flight-camera.js turns the glow up with the night)
export var pirateShipMat = createMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.85,
  emissive: GHOST_SHIP_GLOW,
  emissiveIntensity: 0,
});

export var reflectionMat = new THREE.MeshBasicMaterial({
  color: 0x07151e,
  transparent: true,
  opacity: 0.35,
  side: THREE.DoubleSide,
  // Without this, three.js draws transparent double-sided meshes in two
  // passes and flags the material changed before each, re-deriving its shader
  // program on every draw (~100x per frame here). One flat color blends the
  // same in any order, so a single pass looks identical.
  forceSinglePass: true,
  // The art styles' post pass inks depth breaks; a see-through
  // reflection shouldn't draw them
  depthWrite: !ART_POST,
});

export var sailboatReflectionGeo = mergeGeometries([
  boatHullGeo,
  boatRimGeo,
  boatDeckGeo,
  boatMastGeo,
  boatBoomGeo,
  boatSailGeo,
]);

// The same for a moored boat, sails down
export var sailboatMooredReflectionGeo = mergeGeometries([
  boatHullGeo,
  boatRimGeo,
  boatDeckGeo,
  boatMastGeo,
  boatBoomGeo,
  boatSailGeo.clone().applyMatrix4(SAIL_FURL),
]);

// Lighthouse Beam geometry - wider and longer
export var lighthouseBeamGeo = new THREE.CylinderGeometry(
  40,
  2,
  500,
  16,
  1,
  true
);
lighthouseBeamGeo.rotateX(Math.PI / 2);
lighthouseBeamGeo.translate(0, 0, 250);

// Add vertex colors for a volumetric fade out
var count = lighthouseBeamGeo.attributes.position.count;
var colors = new Float32Array(count * 3);
var posArray = lighthouseBeamGeo.attributes.position.array;
var baseColor = new THREE.Color(0xffffaa);

for (let i = 0; i < count; i++) {
  const z = posArray[i * 3 + 2]; // Z goes from 0 to 500
  // Non-linear fade: keeps core bright, fades tail out smoothly
  const intensity = Math.pow(Math.max(0, 1.0 - z / 500), 1.5);
  colors[i * 3] = baseColor.r * intensity;
  colors[i * 3 + 1] = baseColor.g * intensity;
  colors[i * 3 + 2] = baseColor.b * intensity;
}
lighthouseBeamGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

export var lighthouseBeamMat = new THREE.MeshBasicMaterial({
  vertexColors: true,
  transparent: true,
  opacity: LIGHTHOUSE_BEAM_OPACITY_MAX,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  forceSinglePass: true,
  depthWrite: false,
});
// Keep the art-style post pass's water alpha (0) intact when drawn over water
if (ART_POST) {
  lighthouseBeamMat.blending = THREE.CustomBlending;
  lighthouseBeamMat.blendSrc = THREE.SrcAlphaFactor;
  lighthouseBeamMat.blendDst = THREE.OneFactor;
  lighthouseBeamMat.blendSrcAlpha = THREE.ZeroFactor;
  lighthouseBeamMat.blendDstAlpha = THREE.OneFactor;
}

// The headland lighthouses' beams (Montauk's has the persistent one and the
// spotlight): their own material, faded by flight-camera.js
export var lighthouseHeadlandBeamMat = lighthouseBeamMat.clone();

export var persistentLighthouseLight = null;
export var persistentLighthouseBeam = null;

export function initLighthouse() {
  if (persistentLighthouseLight) return; // Already initialized

  // Create spotlight
  persistentLighthouseLight = new THREE.SpotLight(
    0xffffaa,
    0,
    3000,
    Math.PI / 6,
    0.8,
    2
  );
  scene.add(persistentLighthouseLight);
  scene.add(persistentLighthouseLight.target);

  // Create beam (render after transparent water chunks at renderOrder 0 so
  // chunk-origin depth sorting never paints ocean over the additive cone)
  persistentLighthouseBeam = new THREE.Mesh(
    lighthouseBeamGeo,
    lighthouseBeamMat
  );
  persistentLighthouseBeam.renderOrder = 2;
  persistentLighthouseBeam.visible = false;
  scene.add(persistentLighthouseBeam);

  log.info('[Lighthouse] Persistent light and beam initialized.');
}

// --- VOLCANO ACTIVE ELEMENTS (pre-allocated, shared via ModelAssembler) ---
var volcanoLavaGeo = new THREE.CylinderGeometry(60, 60, 15, 16);
var volcanoLavaMat = new THREE.MeshBasicMaterial({color: 0xff4500});

// --- MODEL ASSEMBLER: SINGLE SOURCE OF TRUTH ---
// This object defines how complex multi-part models are constructed.
// Both terrain.js (during world gen) and debug/debug-models.html (during preview)
// use this to ensure they stay in perfect sync.
export const ModelAssembler = {
  getStructure: function (id, rotY = 0, opts = {}) {
    switch (id) {
      case 'streetlight': {
        return [
          {
            geo: streetlightPoleGeo,
            mat: streetlightPoleMat,
            pos: [0, 0, 0],
            rot: [0, rotY, 0],
          },
          {
            geo: streetlightArmGeo,
            mat: streetlightPoleMat,
            pos: [0, 0, 0],
            rot: [0, rotY, 0],
          },
          {
            geo: streetlightBulbGeo,
            mat: streetlightBulbMat,
            pos: [0, 0, 0],
            rot: [0, rotY, 0],
          },
        ];
      }
      case 'house':
      case 'two_story_house': {
        const twoStory = id === 'two_story_house';
        const bodyId = (opts.bodyId || 0) % houseBodyPalette.length;
        const adobe = bodyId >= 9;
        const roofId = adobe
          ? 6
          : bodyId >= 6
            ? 4 + ((opts.roofId ?? bodyId) % 2)
            : (opts.roofId ?? bodyId) % 4;
        const eaves = twoStory ? 14 : 8;
        const doorOffset = new THREE.Vector3(0, 2.25, 5.1).applyAxisAngle(
          yAxis,
          rotY
        );
        const chimneyOffset = new THREE.Vector3(2.5, 0, -2.5).applyAxisAngle(
          yAxis,
          rotY
        );
        const parts = [
          {
            geo: twoStory
              ? adobe
                ? twoStoryAdobeBodyGeo
                : twoStoryBodyGeo
              : adobe
                ? houseAdobeBodyGeo
                : houseBodyGeo,
            mat: houseBodyPalette[bodyId],
            pos: [0, 0, 0],
            rot: [0, rotY, 0],
          },
          {
            geo: twoStory ? twoStoryRoofGeo : houseRoofGeo,
            mat: houseRoofPalette[roofId],
            pos: [0, adobe ? eaves * 0.88 + 0.08 : 0, 0],
            rot: [0, rotY, 0],
            ...(adobe ? {scale: [0.82, 0.12, 0.82]} : {}),
          },
          {
            geo: houseDoorGeo,
            mat: houseDoorMat,
            pos: [doorOffset.x, doorOffset.y, doorOffset.z],
            rot: [0, rotY, 0],
          },
        ];
        if (!adobe) {
          parts.push({
            geo: twoStory ? twoStoryChimneyGeo : houseChimneyGeo,
            mat: houseChimneyMat,
            pos: [chimneyOffset.x, chimneyOffset.y, chimneyOffset.z],
            rot: [0, rotY, 0],
          });
        }
        const winList = twoStory ? TWO_STORY_WINDOWS : ONE_STORY_WINDOWS;
        for (const [wx, wy, wz] of winList) {
          const wOff = new THREE.Vector3(wx, wy, wz).applyAxisAngle(
            yAxis,
            rotY
          );
          const winRot =
            wz < 0
              ? rotY + Math.PI
              : wz > 0
                ? rotY
                : rotY + Math.sign(wx) * (Math.PI / 2);
          parts.push({
            geo: houseWindowGeo,
            mat: houseWindowMat,
            pos: [wOff.x, wOff.y, wOff.z],
            rot: [0, winRot, 0],
          });
        }
        return parts;
      }
      case 'straw_hut':
        return [
          {
            geo: strawHutBodyGeo,
            mat: strawHutMat,
            pos: [0, 0, 0],
            rot: [0, rotY, 0],
          },
          {
            geo: strawHutRoofGeo,
            mat: strawHutMat,
            pos: [0, 0, 0],
            rot: [0, rotY, 0],
          },
        ];
      case 'barn': {
        const siloOffset = new THREE.Vector3(12, 0, 0).applyAxisAngle(
          yAxis,
          rotY
        );

        return [
          {geo: barnBodyGeo, mat: barnMat, pos: [0, 0, 0], rot: [0, rotY, 0]},
          {geo: barnRoofGeo, mat: barnMat, pos: [0, 0, 0], rot: [0, rotY, 0]},
          // Silo
          {
            geo: barnSiloBodyGeo,
            mat: barnSiloMat,
            pos: [siloOffset.x, siloOffset.y, siloOffset.z],
            rot: [0, rotY, 0],
          },
          {
            geo: barnSiloRoofGeo,
            mat: barnSiloRoofMat,
            pos: [siloOffset.x, siloOffset.y, siloOffset.z],
            rot: [0, rotY, 0],
          },
        ];
      }
      case 'monastery':
        return [
          {
            geo: monasteryBodyGeo,
            mat: monasteryBodyMat,
            pos: [0, 0, 0],
            rot: [0, rotY, 0],
          },
          {
            geo: monasteryRoofGeo,
            mat: monasteryRoofMat,
            pos: [0, 0, 0],
            rot: [0, rotY, 0],
          },
        ];
      case 'windmill': {
        const hub = windmillHub.clone().applyAxisAngle(yAxis, rotY);
        return [
          {
            geo: windmillBaseGeo,
            mat: windmillBaseMat,
            pos: [0, 0, 0],
            rot: [0, rotY, 0],
            scale: [1.5, 1.5, 1.5],
          },
          {
            geo: windmillBladesGeo,
            mat: windmillBladesMat,
            pos: [hub.x, hub.y, hub.z],
            rot: [0, rotY, 0],
            scale: [1.5, 1.5, 1.5],
          },
        ];
      }
      case 'lighthouse': {
        const n = LIGHTHOUSE_PALETTES.length;
        const colorIndex =
          (((opts.colorIndex ?? opts.bodyId ?? 0) % n) + n) % n;
        // Keeper's house and flagpole stand clear of the rock islet
        const houseOffset = new THREE.Vector3(26, 0, 0).applyAxisAngle(
          yAxis,
          rotY
        );
        const flagpoleOffset = new THREE.Vector3(-20, 0, 16).applyAxisAngle(
          yAxis,
          rotY
        );
        const at = [0, 0, 0];
        const rot = [0, rotY, 0];
        return [
          // Tower (LIGHTHOUSE_TOWER_PARTS)
          {
            geo: lighthouseTowerGeos[colorIndex],
            mat: lighthouseVertexMat,
            pos: at,
            rot,
          },
          {geo: lighthouseParts.glass, mat: lighthouseLampMat, pos: at, rot},
          {geo: lighthouseParts.window, mat: houseWindowMats[0], pos: at, rot},
          // Rock islet
          {geo: lighthouseParts.rock, mat: lighthouseVertexMat, pos: at, rot},
          // Keeper's cottage, door toward the tower
          {
            geo: keeperCottageParts.body,
            mat: lighthouseVertexMat,
            pos: [houseOffset.x, 0, houseOffset.z],
            rot: [0, rotY - Math.PI / 2, 0],
          },
          {
            geo: keeperCottageParts.pane,
            mat: houseWindowMats[1],
            pos: [houseOffset.x, 0, houseOffset.z],
            rot: [0, rotY - Math.PI / 2, 0],
          },
          // Flagpole
          {
            geo: flagpoleGeo,
            mat: woodMat,
            pos: [flagpoleOffset.x, 10, flagpoleOffset.z],
            rot: [0, rotY, 0],
          },
          {
            geo: lighthouseFlagGeos[colorIndex],
            mat: lighthouseVertexMat,
            pos: [flagpoleOffset.x, 20, flagpoleOffset.z],
            rot: [0, rotY, 0],
          },
        ];
      }
      case 'campfire':
        return [
          {
            geo: fireLogGeo,
            mat: fireLogMat,
            pos: [0, 0, 0],
            rot: [0, rotY, 0],
          },
          {
            geo: fireLogGeo,
            mat: fireLogMat,
            pos: [0, 0, 0],
            rot: [0, rotY + (2 * Math.PI) / 3, 0],
          },
          {
            geo: fireLogGeo,
            mat: fireLogMat,
            pos: [0, 0, 0],
            rot: [0, rotY + (4 * Math.PI) / 3, 0],
          },
          {geo: fireCoreGeo, mat: fireMat, pos: [0, 1.2, 0], rot: [0, rotY, 0]},
        ];
      case 'hawk':
      case 'seagull':
      case 'goose':
      case 'heron':
      case 'egret':
      case 'pelican':
      case 'swallow':
      case 'raven':
      case 'albatross':
      case 'duck':
      case 'duck_hen':
      case 'plover':
      case 'sparrow':
        return getBirdPropParts(
          id === 'duck' && (opts.bodyId || 0) % 2 === 1 ? 'duck_hen' : id,
          rotY
        );
      case 'sailboat': {
        const bodyId = (opts.bodyId || 0) % boatHullPalette.length;
        return [
          {
            geo: boatHullGeo,
            mat: boatHullPalette[bodyId],
            pos: [0, 0, 0],
            rot: [0, rotY, 0],
          },
          {geo: boatRimGeo, mat: boatRimMat, pos: [0, 0, 0], rot: [0, rotY, 0]},
          {
            geo: boatDeckGeo,
            mat: boatDeckMat,
            pos: [0, 0, 0],
            rot: [0, rotY, 0],
          },
          {geo: boatMastGeo, mat: woodMat, pos: [0, 0, 0], rot: [0, rotY, 0]},
          {geo: boatBoomGeo, mat: woodMat, pos: [0, 0, 0], rot: [0, rotY, 0]},
          {
            geo: boatSailGeo,
            mat: boatSailMat,
            pos: [0, 0, 0],
            rot: [0, rotY, 0],
          },
        ];
      }
      case 'pirateship':
        return [
          {
            geo: pirateShipGeos[(opts.bodyId || 0) % PIRATE_SHIP_LOOKS],
            mat: pirateShipMat,
            pos: [0, 0, 0],
            rot: [0, rotY, 0],
          },
        ];
      case 'volcano_active_elements':
        return [
          {
            geo: volcanoLavaGeo,
            mat: volcanoLavaMat,
            pos: [0, 0, 0],
            rot: [0, rotY, 0],
          },
        ];
      case 'iceberg':
        return [
          {
            geo: icebergMainGeo,
            mat: icebergMat,
            pos: [0, -4, 0],
            rot: [0, rotY, 0],
          },
          {
            geo: icebergMainGeo,
            mat: icebergMat,
            pos: [14, -8, 6],
            rot: [0, rotY + 1.2, 0],
            scale: [0.5, 0.4, 0.5],
          },
          {
            geo: icebergMainGeo,
            mat: icebergMat,
            pos: [-12, -9, -8],
            rot: [0, rotY - 0.8, 0],
            scale: [0.4, 0.3, 0.4],
          },
        ];
      case 'iceFloe':
        return [
          {
            geo: iceFloeMainGeo,
            mat: icebergMat,
            pos: [0, -1, 0],
            rot: [0, rotY, 0],
          },
          {
            geo: iceFloeMainGeo,
            mat: icebergMat,
            pos: [16, -1.8, 4],
            rot: [0, rotY + 0.5, 0],
            scale: [0.5, 0.6, 0.5],
          },
          {
            geo: iceFloeMainGeo,
            mat: icebergMat,
            pos: [-15, -2, -6],
            rot: [0, rotY - 0.5, 0],
            scale: [0.4, 0.5, 0.4],
          },
        ];
      case 'penguin':
        return [
          {
            geo: penguinGeo,
            mat: penguinMat,
            pos: [0, 0, 0],
            rot: [0, rotY, 0],
          },
        ];
      default:
        return null;
    }
  },
};

export function getBiome(x, z) {
  return ChillFlightLogic.getBiome(x, z, simplex);
}

// Performance optimization: Direct-mapped typed array cache for procedural elevation queries.
// Quantizes coordinates to 0.5 units (~18 inches) to memoize redundant procedural noise calculations
// from flight collision, camera ground clearance, and geese flocking within and across frames.
// Uses pre-allocated typed arrays and integer bitwise hashing to eliminate GC allocations entirely.
var _ELEV_CACHE_SIZE = 512;
var _ELEV_CACHE_MASK = _ELEV_CACHE_SIZE - 1;
var _elevCacheKeyX = new Float32Array(_ELEV_CACHE_SIZE);
var _elevCacheKeyZ = new Float32Array(_ELEV_CACHE_SIZE);
var _elevCacheVal = new Float32Array(_ELEV_CACHE_SIZE);
var _elevCacheValid = new Uint8Array(_ELEV_CACHE_SIZE);

export function clearElevationCache() {
  _elevCacheValid.fill(0);
}

var _ELEV_PARAMS = {
  WATER_LEVEL,
  MOUNTAIN_LEVEL,
  MAP_WORLD_SIZE,
  MAP_HEIGHT_SCALE,
};

export function getElevation(x, z) {
  // Quantize coordinates to 0.5 units for spatial memoization
  const ix = Math.round(x * 2);
  const iz = Math.round(z * 2);
  const qx = ix * 0.5;
  const qz = iz * 0.5;

  const slot = (((ix * 73856093) ^ (iz * 19349663)) >>> 0) & _ELEV_CACHE_MASK;

  if (
    _elevCacheValid[slot] &&
    _elevCacheKeyX[slot] === qx &&
    _elevCacheKeyZ[slot] === qz
  ) {
    return _elevCacheVal[slot];
  }

  const n = ChillFlightLogic.getElevation(
    x,
    z,
    simplex,
    _ELEV_PARAMS,
    THREE.MathUtils.lerp
  );

  _elevCacheKeyX[slot] = qx;
  _elevCacheKeyZ[slot] = qz;
  _elevCacheVal[slot] = n;
  _elevCacheValid[slot] = 1;

  return n;
}

// The ground as drawn, rather than the elevation noise it's built from: the
// terrain mesh is a PlaneGeometry grid of getElevation samples (CHUNK_SIZE /
// state.SEGMENTS apart) split into triangles along the same diagonal, and
// between samples the noise can be several units off the flat triangles. For
// planes landing on their wheels (flight-physics.js). Fills out.height and
// out.slopeX / out.slopeZ (rise per unit along x and z).
export function sampleGround(x, z, out) {
  sampleLand(x, z, out);
  const lawn = golfTop(x, z);
  if (lawn > out.height) {
    out.height = lawn;
    out.slopeX = golfTop(x + 1, z) - lawn;
    out.slopeZ = golfTop(x, z + 1) - lawn;
    // (just past its edge)
    if (!Number.isFinite(out.slopeX)) out.slopeX = 0;
    if (!Number.isFinite(out.slopeZ)) out.slopeZ = 0;
  }
  return out;
}

/** The height of the golf course as it's drawn, over the land laid level
 *  under it, or -Infinity off it. */
export function golfTop(x, z) {
  for (const hole of ChillFlightLogic.golfNear(x, z)) {
    if (outsideHole(hole, x, z) > 22) continue;
    const {s, c} = toHole(hole, x, z, _onHole);
    return holeHeight(hole, s, c);
  }
  return -Infinity;
}
const _onHole = {s: 0, c: 0};

function sampleLand(x, z, out) {
  const step = CHUNK_SIZE / state.SEGMENTS;
  const half = CHUNK_SIZE / 2;
  const gx = (x + half) / step;
  const gz = (z + half) / step;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const u = gx - ix;
  const v = gz - iz;
  const x0 = ix * step - half;
  const z0 = iz * step - half;
  // Corners: a (x0, z0), b (x0, z1), c (x1, z1), d (x1, z0); triangles abd
  // and bcd, split along b-d
  const a = getElevation(x0, z0);
  const b = getElevation(x0, z0 + step);
  const c = getElevation(x0 + step, z0 + step);
  const d = getElevation(x0 + step, z0);
  if (u + v <= 1) {
    out.height = a + (d - a) * u + (b - a) * v;
    out.slopeX = (d - a) / step;
    out.slopeZ = (b - a) / step;
  } else {
    out.height = c + (b - c) * (1 - u) + (d - c) * (1 - v);
    out.slopeX = (c - b) / step;
    out.slopeZ = (c - d) / step;
  }
  return out;
}
