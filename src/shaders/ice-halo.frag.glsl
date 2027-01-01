// 22-degree ice-crystal halo, sundogs (parhelia), and low-sun pillar for
// cold/snowy skies (adapted from dxu/wobble-fx/snow world/sky.mjs).
// Rendered on its own sun-centered billboard so non-snow skies pay 0 ms.
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uAlpha;
uniform float uNight;

varying vec3 vRayDir;

void main() {
  vec3 way = normalize(vRayDir);
  float cosA = clamp(dot(way, uSunDir), -1.0, 1.0);
  // Outside ~35 degrees from the sun or below the horizon: nothing to draw
  if (cosA < 0.81 || way.y < -0.025) discard;

  float horizonFade = smoothstep(-0.025, 0.08, way.y);
  float apart = degrees(acos(cosA));

  // Six-sided ice prisms bend light by at least 22 degrees: subtle warm
  // rusty inner edge washing softly to ice-white on the outside.
  vec3 past = vec3(apart) - vec3(21.45, 21.85, 22.25);
  vec3 ring = smoothstep(-0.75, 0.45, past) * exp(-max(past, vec3(0.0)) * 0.72);
  ring = mix(vec3(dot(ring, vec3(0.34))), ring, 0.56);

  // Azimuth and elevation relative to the sun for sundogs & sun pillar
  float elevDiff = degrees(
    asin(clamp(way.y, -1.0, 1.0)) - asin(clamp(uSunDir.y, -1.0, 1.0))
  );
  vec2 hWay = normalize(way.xz + vec2(1e-5, 0.0));
  vec2 hSun = normalize(uSunDir.xz + vec2(1e-5, 0.0));
  float azim = degrees(acos(clamp(dot(hWay, hSun), -1.0, 1.0)));
  float crossS = hWay.x * hSun.y - hWay.y * hSun.x;
  float sideAng = atan(elevDiff, azim * (crossS >= 0.0 ? 1.0 : -1.0));
  float patchy = 0.72 + 0.22 * sin(sideAng * 2.3 + 1.0) + 0.16 * sin(sideAng * 5.1);

  // Sundogs (parhelia): brightest when the sun is low, shifting slightly
  // outward from the 22-degree ring as the sun climbs higher.
  float lowSun = 1.0 - smoothstep(0.26, 0.62, uSunDir.y);
  float dogSpread = 1.0 / max(0.48, sqrt(max(0.01, 1.0 - uSunDir.y * uSunDir.y)));
  vec3 beyond = vec3(azim) - vec3(21.4, 22.1, 22.9) * dogSpread;
  float h2 = elevDiff / 1.4;
  vec3 dogs = smoothstep(-0.8, 0.45, beyond)
            * exp(-max(beyond, vec3(0.0)) * vec3(0.68, 0.52, 0.45))
            * exp(-(h2 * h2)) * (0.38 + 0.62 * lowSun);

  // Subtle vertical sun pillar from flat plate crystals near a low sun
  float a2 = azim / 0.9;
  float pillar = exp(-(a2 * a2)) * exp(-abs(elevDiff) * 0.20)
               * smoothstep(-2.0, 1.5, elevDiff) * lowSun;

  // Faint diamond-dust veil close to the sun
  float veil = 0.008 * exp(-apart * 0.05);

  vec3 sum = ring * 0.115 * patchy + dogs * 0.21 + pillar * 0.055 + veil;
  sum = mix(sum, vec3(dot(sum, vec3(0.33))) * 0.2, uNight);

  vec3 col = sum * uSunColor * uAlpha * horizonFade;
  if (max(col.r, max(col.g, col.b)) < 0.0005) discard;
  gl_FragColor = vec4(col, 0.0);
}
