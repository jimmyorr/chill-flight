// --- ART STYLE ---
// Opt-in looks besides low poly (called "classic" in code, untouched by the
// others):
// - anime (?style=anime): patches three.js's shared lighting shader chunks
//   once at load, so every lit material picks it up: smooth shading, sun and
//   moon light in three soft steps, lavender (not grey) shadows, no
//   near-black or blown-out white colors, fewer plastic highlights and a
//   gentle color grade; plus its clouds, sky and post pass (outline-pass.js).
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';

const STORAGE_KEY = 'chill_flight_art_style';

const STYLES = ['anime'];
// (the retired comic style, the closest, carries on as anime)
const known = (style) =>
  style === 'comic' ? 'anime' : STYLES.includes(style) ? style : 'classic';

// The Settings choice, unless ?style= overrides it: anime, or lowpoly (also low-poly or classic) for the low-poly look
function loadStyle() {
  const param = ChillFlightLogic.urlParams?.get('style');
  if (param) return known(param);
  try {
    return known(localStorage.getItem(STORAGE_KEY));
  } catch {
    return 'classic';
  }
}

export const ART_STYLE = loadStyle();

// Settings' art style segmented control. The style is applied as the game
// loads, so choosing the other look saves it and reloads (dropping ?style=,
// which would override it).
const artStyleGroup =
  typeof document !== 'undefined'
    ? document.getElementById('art-style-group')
    : null;
if (artStyleGroup) {
  for (const btn of artStyleGroup.querySelectorAll('[data-art-style]')) {
    const active = btn.dataset.artStyle === ART_STYLE;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', String(active));
  }
  artStyleGroup.addEventListener('click', (e) => {
    const btn = e.target.closest?.('[data-art-style]');
    if (!btn) return;
    const chosen = known(btn.dataset.artStyle);
    if (chosen === ART_STYLE) return;
    let saved = true;
    try {
      localStorage.setItem(STORAGE_KEY, chosen);
    } catch {
      saved = false;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('style');
    // Without storage, carry the choice in the URL instead
    if (!saved && chosen !== 'classic') url.searchParams.set('style', chosen);
    window.location.assign(url.toString());
  });
}

// Anime's lighting, terrain, water and clouds
export const ART_PAINTED = ART_STYLE === 'anime';

// The post pass (outline-pass.js) draws the frame from an offscreen target,
// inking breaks in the depth buffer
export const ART_POST = ART_STYLE !== 'classic';

// Smooth shading for materials that would otherwise be flat-shaded
export const ART_SMOOTH = ART_PAINTED;

// Anime clouds (bigger, rounder, crisp-edged and two-toned; constants.js and
// sky.frag.glsl) and a deeper sky, unless ?cloudStyle=classic keeps the
// classic ones
export const ART_CLOUDS =
  ART_PAINTED && ChillFlightLogic.urlParams.get('cloudStyle') !== 'classic';

function patch(chunkName, from, to) {
  const chunk = THREE.ShaderChunk[chunkName];
  if (!chunk.includes(from)) {
    throw new Error(`art-style: ${chunkName} has no "${from}"`);
  }
  THREE.ShaderChunk[chunkName] = chunk.replace(from, to);
}

if (ART_PAINTED) {
  THREE.ShaderChunk.common += `
    // Three light levels: shadow, half lit and lit, with soft edges.
    // Vehicles (ANIME_SOFT_LIGHT, see softenAnimeLight) get much wider
    // edges: a wing is one big flat face, so a narrow edge flipped the whole
    // wing from half lit to lit within a few degrees of bank, and the lit
    // edge sits where a level wing faces a sun ~20 deg up
    float animeStep(float d) {
    // (water, ANIME_PLAIN_LIGHT, isn't stepped or tinted)
    #if defined(ANIME_PLAIN_LIGHT)
      return saturate(d);
    #elif defined(ANIME_SOFT_LIGHT)
      return 0.35 * smoothstep(-0.2, 0.2, d) + 0.65 * smoothstep(0.05, 0.75, d);
    #else
      return 0.35 * smoothstep(-0.05, 0.05, d) + 0.65 * smoothstep(0.32, 0.42, d);
    #endif
    }
    // Brighter lavender light in the shade, warmer sun, fewer plastic
    // highlights. On near-white surfaces (snow) the shade is a cool blue
    // instead, or snow turns candy pink, and on greenery a blue-green, or
    // meadows and leaves fade to grey.
    #define ANIME_SUN vec3(1.05, 1.0, 0.92)
    #define ANIME_SHINE 0.15
    vec3 animeShade(vec3 c) {
      float white = smoothstep(0.45, 0.6, min(c.r, min(c.g, c.b)));
      vec3 shade = mix(vec3(0.86, 0.8, 1.12), vec3(0.84, 0.96, 1.09), white);
      float green = smoothstep(0.02, 0.14, c.g - max(c.r, c.b));
      // (wood and dark earth keep their warmth, or tree trunks go purple)
      float brown = smoothstep(0.06, 0.2, c.r - c.b) * (1.0 - smoothstep(0.45, 0.65, c.r));
      shade = mix(shade, vec3(1.0, 0.86, 0.86), brown * 0.8);
      return mix(shade, vec3(0.79, 0.91, 0.91), green) * 1.4;
    }
    // A little more saturation, with blacks lifted toward lavender
    vec3 animeGrade(vec3 c) {
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, 1.12);
      return c + vec3(0.03, 0.02, 0.04) * (1.0 - c);
    }
  `;
  // Stepped sun and moon light (MeshStandardMaterial and MeshLambertMaterial)
  const dotNL =
    'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );';
  const stepped =
    'float dotNL = animeStep( dot( geometryNormal, directLight.direction ) );';
  patch('lights_physical_pars_fragment', dotNL, stepped);
  patch('lights_lambert_pars_fragment', dotNL, stepped);
  // Everything but water is matte: the sun in its three soft steps and the
  // sky's light, without the shine, of which this style would keep only
  // ANIME_SHINE (the 0.95 is what it takes from the light). Its code took a
  // phone longer to set up than all the rest, in each of some 40 shaders
  THREE.ShaderChunk.lights_physical_pars_fragment = `
    #ifdef ANIME_PLAIN_LIGHT
    ${THREE.ShaderChunk.lights_physical_pars_fragment}
    #else
    struct PhysicalMaterial {
      vec3 diffuseColor;
    };
    void RE_Direct_Matte(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
      reflectedLight.directDiffuse += 0.95 * animeStep(dot(geometryNormal, directLight.direction))
        * directLight.color * BRDF_Lambert(material.diffuseColor);
    }
    void RE_IndirectDiffuse_Matte(const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
      reflectedLight.indirectDiffuse += 0.95 * irradiance * BRDF_Lambert(material.diffuseColor);
    }
    #define MATTE_LIGHT
    #define RE_Direct RE_Direct_Matte
    #define RE_IndirectDiffuse RE_IndirectDiffuse_Matte
    #endif
  `;
  THREE.ShaderChunk.lights_physical_fragment = `
    #ifdef ANIME_PLAIN_LIGHT
    ${THREE.ShaderChunk.lights_physical_fragment}
    #else
    PhysicalMaterial material;
    material.diffuseColor = diffuseColor.rgb * (1.0 - metalnessFactor);
    #endif
  `;
  patch(
    'lights_fragment_begin',
    '#ifdef STANDARD',
    '#if defined( STANDARD ) && !defined( MATTE_LIGHT )'
  );
  // The lamps in one loop each, where three.js repeats the code for every lamp
  for (const lamp of ['POINT', 'SPOT']) {
    const start = `#if ( NUM_${lamp}_LIGHTS > 0 ) && defined( RE_Direct )`;
    const name = lamp === 'POINT' ? 'Point' : 'Spot';
    patch(
      'lights_fragment_begin',
      start,
      `#if ( NUM_${lamp}_LIGHTS > 0 ) && defined( MATTE_LIGHT ) && !defined( BY_DAY )
      for (int i = 0; i < NUM_${lamp}_LIGHTS; i++) {
        get${name}LightInfo(${name.toLowerCase()}Lights[i], geometryPosition, directLight);
        RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
      }
      #endif
      ${start} && !defined( MATTE_LIGHT )`
    );
  }
  THREE.ShaderChunk.lights_fragment_end += `
    #ifndef ANIME_PLAIN_LIGHT
    reflectedLight.indirectDiffuse *= animeShade(diffuseColor.rgb);
    reflectedLight.directDiffuse *= ANIME_SUN;
    reflectedLight.directSpecular *= ANIME_SHINE;
    reflectedLight.indirectSpecular *= ANIME_SHINE;
    #endif
  `;
  // No near-black surfaces: dark colors lift toward lavender grey, strongly
  // colored ones partly toward their own hue (or the eastern lands' deep
  // purple rock fades to grey)
  THREE.ShaderChunk.color_fragment += `
    {
      float hi = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
      float lo = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
      float sat = hi > 0.001 ? 1.0 - lo / hi : 0.0;
      vec3 hue = diffuseColor.rgb / max(hi, 0.001);
      vec3 lavender = vec3(0.9, 0.9, 1.1) * (1.0 - diffuseColor.rgb) * (1.0 - diffuseColor.rgb);
      diffuseColor.rgb += 0.08 * mix(lavender, hue * (1.0 - hi) * (1.0 - hi), 0.6 * sat);
    }
    // Calm bright yellow-green meadows toward sage/olive so cobalt skies,
    // turquoise bays, and crimson autumn trees carry the saturation punch
    {
      float gDom = smoothstep(0.02, 0.22, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));
      float warmG = smoothstep(0.0, 0.16, diffuseColor.r - diffuseColor.b);
      float meadow = gDom * warmG;
      if (meadow > 0.001) {
        float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(l), meadow * 0.34);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.84, 0.93, 1.06), meadow);
      }
    }
    // Near-white surfaces start a little darker, so they keep their shading
    // in full sun instead of saturating to flat white (white paint at noon)
    diffuseColor.rgb *= mix(1.0, 0.75, smoothstep(0.75, 0.95,
      min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b))));
  `;
  patch(
    'opaque_fragment',
    'gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
    'gl_FragColor = vec4( animeGrade( outgoingLight ), diffuseColor.a );'
  );
}

// Gives a vehicle model's materials anime's softer light steps (above). The
// materials are only shared with other vehicles, so this marks them in place.
export function softenAnimeLight(object) {
  if (!ART_PAINTED) return;
  object.traverse((child) => {
    if (!child.isMesh) return;
    for (const m of Array.isArray(child.material)
      ? child.material
      : [child.material]) {
      if (!m || m.defines?.ANIME_SOFT_LIGHT !== undefined) continue;
      m.defines = {...m.defines, ANIME_SOFT_LIGHT: ''};
      m.needsUpdate = true;
    }
  });
}
