  uniform float uAlpha;
  uniform float uTrip;
  uniform float uTripTime;
  varying vec3 vLocalPosition;
  varying vec3 vSkyDir;

  // (pow() of a negative number is undefined: black or NaN on some phones)
  float bump(float x) {
    return exp(-x * x);
  }

  // Smooth atmospheric spectral dispersion (u = 0 violet .. u = 1 red),
  // avoiding the harsh neon cyan/magenta stripes of raw HSV ramps.
  vec3 spectralColor(float u) {
    float wV = bump((u - 0.07) / 0.13);
    float wB = bump((u - 0.24) / 0.14);
    float wC = bump((u - 0.41) / 0.13);
    float wG = bump((u - 0.56) / 0.14);
    float wY = bump((u - 0.72) / 0.13);
    float wO = bump((u - 0.85) / 0.12);
    float wR = bump((u - 0.96) / 0.13);
    vec3 sum = wV * vec3(0.48, 0.30, 0.96)
             + wB * vec3(0.24, 0.58, 1.00)
             + wC * vec3(0.22, 0.86, 0.76)
             + wG * vec3(0.40, 0.92, 0.36)
             + wY * vec3(1.00, 0.90, 0.28)
             + wO * vec3(1.00, 0.56, 0.18)
             + wR * vec3(0.98, 0.26, 0.24);
    return sum / max(wV + wB + wC + wG + wY + wO + wR, 0.001);
  }

  // Safe HSV for psychedelic mushroom trip rolling spectrum
  vec3 hsv2rgb(vec3 c) {
    vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
    vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
    return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
  }

  void main() {
    float dist = length(vLocalPosition.xy);
    // Feather both feet smoothly into coastal mist near the horizon
    float elev = normalize(vSkyDir).y;
    float horizonFade = smoothstep(-0.025, 0.095, elev);
    horizonFade = mix(horizonFade, smoothstep(-0.08, 0.04, elev), uTrip);
    if (horizonFade <= 0.001) discard;

    // Primary bow (42 deg: r = 10300..11800, violet inside -> red outside)
    float u1 = (dist - 10300.0) / 1500.0;
    float band1 = smoothstep(0.0, 0.26, u1) * smoothstep(1.0, 0.74, u1);
    vec3 col1 = spectralColor(clamp(u1, 0.0, 1.0));
    float a1 = band1 * 0.27;

    // Brighter sunlit sky inside the primary cone + delicate supernumerary glow
    float innerMask = smoothstep(9000.0, 9950.0, dist) * (1.0 - smoothstep(10150.0, 10850.0, dist));
    float superWave = 0.5 + 0.5 * sin((10450.0 - dist) * 0.018);
    vec3 innerCol = mix(vec3(0.95, 0.97, 1.0), vec3(0.84, 0.94, 1.0), superWave * 0.35);
    float aInner = innerMask * 0.048;

    // Secondary double rainbow (51 deg: r = 13200..15050, REVERSED red inside -> violet outside)
    float u2 = 1.0 - (dist - 13200.0) / 1850.0;
    float band2 = smoothstep(0.0, 0.28, u2) * smoothstep(1.0, 0.72, u2);
    vec3 col2 = spectralColor(clamp(u2, 0.0, 1.0));
    float a2 = band2 * 0.12;

    // Subtle Alexander's dark band between primary and secondary arcs
    float alex = smoothstep(11550.0, 12100.0, dist) * (1.0 - smoothstep(12900.0, 13450.0, dist));
    float aAlex = alex * 0.042 * (1.0 - uTrip);

    vec3 color = vec3(0.0);
    float alpha = 0.0;
    if (aInner > 0.0005) {
      color += innerCol * aInner;
      alpha += aInner;
    }
    if (a1 > 0.0005) {
      color += col1 * a1;
      alpha += a1;
    }
    if (a2 > 0.0005) {
      color += col2 * a2;
      alpha += a2;
    }
    if (aAlex > 0.0005) {
      color += vec3(0.16, 0.22, 0.36) * aAlex;
      alpha += aAlex;
    }

    if (uTrip > 0.001) {
      // Mushroom trip: vivid rolling spectrum across both primary & double arcs
      float a = atan(vLocalPosition.y, vLocalPosition.x);
      float roll = uTrip * (0.08 * sin(a * 3.0 - uTripTime * 0.7) + uTripTime * 0.045);
      float wave = 0.86 + 0.14 * sin(uTripTime * 1.3 + a * 2.0);
      vec3 trip1 = hsv2rgb(vec3(fract((1.0 - clamp(u1, 0.0, 1.0)) * 0.82 + roll), 0.94, 1.0));
      vec3 trip2 = hsv2rgb(vec3(fract(clamp(u2, 0.0, 1.0) * 0.82 - roll * 0.8), 0.9, 1.0));
      float ta1 = smoothstep(0.0, 0.18, u1) * smoothstep(1.0, 0.82, u1) * 0.44 * wave;
      float ta2 = smoothstep(0.0, 0.22, u2) * smoothstep(1.0, 0.78, u2) * 0.22 * wave;
      vec3 tripCol = (trip1 * ta1 + trip2 * ta2) / max(ta1 + ta2, 0.001);
      float tripAlpha = ta1 + ta2;
      vec3 baseCol = alpha > 0.0005 ? color / alpha : tripCol;
      color = mix(baseCol, tripCol, uTrip) * mix(alpha, tripAlpha, uTrip);
      alpha = mix(alpha, tripAlpha, uTrip);
    }

    if (alpha <= 0.001) discard;
    gl_FragColor = vec4(color / alpha, clamp(uAlpha * horizonFade * alpha, 0.0, 0.85));
  }
