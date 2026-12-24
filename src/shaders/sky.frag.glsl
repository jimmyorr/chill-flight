    // Most of a phone held upright is sky, and on an iPhone even code that isn't
    // run takes time, so sky.js picks a version without what doesn't show:
    // DAY_SKY leaves out the night's lights, lightning and fireworks, and
    // FAIR_SKY anime's overcast bank along the horizon.
    uniform vec3 topColor;
    uniform vec3 bottomColor;
    uniform vec3 sunDirection;
    uniform float offset;
    uniform float uTime;
    uniform float uCloudDensity;
    uniform float uCloudHeight;
    uniform bool uShowClouds;
    uniform float uAuroraIntensity;
    uniform vec4 uFlash;
    uniform vec4 uFarStorm;
    uniform vec4 uFireworkPos;
    uniform vec3 uFireworkColor;
    uniform vec3 uCameraPos;
    varying vec3 vDirection;

    // High cloud layers: their planes' heights over the cumulus deck's, and
    // where view direction dir (h = dir.y > 0) meets the plane at height H,
    // in the same units the deck's clouds use from the ground
    const float CIRRUS_HEIGHT = 3.0;
    const float MACKEREL_HEIGHT = 2.0;
    vec2 highCloudUV(vec3 dir, float h, float H) {
        float t = max(H - uCameraPos.y, 1.0) / h;
        return (uCameraPos.xz + dir.xz * t) / H;
    }

    void main() {
        vec3 dir = normalize(vDirection + vec3(0.0, offset, 0.0));
        float h = dir.y;
        
        // Calculate sun influence (0 to 1) based on direction
        float baseSunIntensity = max(0.0, dot(dir, sunDirection));
        // Gradual fade for sun effects as sun dips below horizon
        float sunFade = smoothstep(-0.25, 0.0, sunDirection.y);
        float sunIntensity = baseSunIntensity * sunFade;
        
        // Horizon base color matches bottomColor 360 degrees around the player,
        // blending seamlessly with the directional fog, which uses the same
        // skyColorAt() (constants.js, prepended to this shader by sky.js).
        vec3 effectiveBottom = bottomColor;
        vec3 col = skyColorAt(dir, topColor, bottomColor, sunDirection, 1.0);

#ifndef DAY_SKY
        // Moonlit nights: a soft halo around the moon, fading into the sky.
        float moonAlign = max(dot(dir, uMoonDir), 0.0);
        col += vec3(0.5, 0.58, 0.75) * uMoonBright
             * (pow(moonAlign, 60.0) * 0.3 + pow(moonAlign, 8.0) * 0.06);
#endif
        
        // The Milky Way: a river of tiny stars across clear night skies,
        // in its own sky coordinates (lon along it, lat across) so nothing
        // stretches. How many stars a patch of sky has follows the band,
        // its clumps, a denser warmer core and a darker rift, so it reads
        // as starlight, not haze, with only a faint glow behind.
#ifndef DAY_SKY
        if (uMilkyWay > 0.001 && h > -0.05) {
            vec3 gp = normalize(vec3(0.42, 0.5, 0.76));
            float lat = dot(dir, gp);
            vec3 e1 = normalize(cross(gp, vec3(0.0, 1.0, 0.0)));
            vec3 e2 = cross(gp, e1);
            float lon = atan(dot(dir, e2), dot(dir, e1));
            float fade = smoothstep(-0.05, 0.25, h) * uMilkyWay;
            // A river of tiny stars: how many stars a patch of sky has
            // follows the band and its clumps, so it reads as starlight
            // rather than haze, with only a faint glow behind
            float latW = lat + (noise(vec2(lon * 1.1, 3.7)) - 0.5) * 0.07;
            float core = exp(-lon * lon * 1.0);
            float width = 0.12 * (1.0 + 0.7 * core);
            float body = exp(-latW * latW / (width * width));
            float clump = smoothstep(0.3, 0.8, noise(vec2(lon, latW) * 5.0) * 0.6 + noise(vec2(lon, latW) * 11.0 + 5.0) * 0.4);
            float rift = exp(-pow(latW - 0.02 * sin(lon * 3.0), 2.0) / 0.0015) * smoothstep(-1.6, -0.2, lon) * (1.0 - smoothstep(0.4, 1.4, lon));
            float dens = body * (0.25 + 0.75 * clump) * (1.0 + 0.6 * core) * (1.0 - 0.8 * rift);
            float stars = 0.0;
            // Two layers of star cells at different sizes, so no grid shows
            for (int k = 0; k < 2; k++) {
                float sz = k == 0 ? 450.0 : 800.0;
                vec2 sc = vec2(lon, lat) * sz + float(k) * 17.3;
                vec2 cell = floor(sc);
                float sh = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
                vec2 sp = vec2(fract(sh * 17.0), fract(sh * 29.0)) * 0.7 + 0.15;
                float sd = length(fract(sc) - sp);
                float on = step(1.0 - 0.8 * dens - 0.01, sh);
                stars += on * smoothstep(0.32, 0.0, sd) * (0.35 + 0.65 * fract(sh * 7.0));
            }
            vec3 tint = mix(vec3(0.6, 0.66, 1.0), vec3(1.0, 0.86, 0.75), core * body);
            col += (tint * dens * 0.05 + mix(vec3(0.85, 0.9, 1.0), tint, 0.4) * stars * 0.4) * fade;
        }
#endif

        // Interleaved gradient noise: jitters the volumetric aurora raymarch and
        // breaks up 8-bit night sky banding at the end of the shader.
        float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

        // --- AURORA BOREALIS ---
        // Volumetric folded curtains in the upper atmosphere, drawn behind the
        // cloud layers so night clouds silhouette cleanly in front of them.
#ifndef DAY_SKY
        if (uAuroraIntensity > 0.001 && h > 0.005) {
            vec3 aurora = auroraAlong(uCameraPos, dir, uTime, uAuroraIntensity, dither, 52);
            col += aurora * (vec3(1.0) - col * 0.35);
        }
#endif

        // A storm far past the horizon flickering: a soft glow low in the sky
        // toward it, drawn before the clouds so they stand dark against it
#ifndef DAY_SKY
        if (uFarStorm.w > 0.001) {
            float az = max(dot(normalize(dir.xz + vec2(1e-5)), uFarStorm.xz), 0.0);
            float band = exp(-max(h, 0.0) / uFarStorm.y) * smoothstep(-0.05, 0.0, h);
            col += vec3(0.72, 0.7, 0.95) * uFarStorm.w * pow(az, 24.0) * band * 0.7;
        }
#endif

        // --- PROCEDURAL CLOUDS: cirrus, mackerel sky and cumulus layers ---
        // The cirrus and mackerel sky are high clouds, on their own planes
        // well above the cumulus deck: from the ground they look the same,
        // but climbing toward the deck they stay far off rather than
        // swelling into huge straight streaks across the sky. They stay
        // overhead after climbing through the deck, since they're far above it
        float cloudHeight = uCloudHeight > 0.0 ? uCloudHeight : 3000.0;
        float distToPlane = cloudHeight - uCameraPos.y;
        // The cumulus deck shows looking up from below it or down from above
        bool seesDeck = (distToPlane * h) > 0.0;
        
        if (uShowClouds && (seesDeck || h > 0.0)) {
            float t = distToPlane / h;
            vec2 cloudUV = (uCameraPos.xz + dir.xz * t) / cloudHeight;
            vec2 sunDir2D = length(sunDirection.xz) > 0.001 ? normalize(sunDirection.xz) : vec2(1.0, 0.0);
            
            // Dim direct sun slightly in overcast conditions, but keep plenty of ambient scatter
            float stormDimming = 1.0 - uCloudDensity * 0.6;
            float sunProximity = pow(sunIntensity, 3.0) * stormDimming;
            
            // Soft, billowy base tones: bright crests remain luminous (0.75-0.95),
            // and shadows stay soft (0.42-0.55) instead of collapsing into harsh, pitch-black mud
            vec3 baseBright = mix(vec3(0.95, 0.96, 0.98), vec3(0.72, 0.75, 0.80), uCloudDensity * 0.6);
            vec3 baseShadow = mix(vec3(0.55, 0.58, 0.64), vec3(0.42, 0.45, 0.50), uCloudDensity * 0.5);
            // A storm deck is darker than the overcast sky in its gaps
            float storm = stormDeck(uCloudDensity);
            stormDeckShade(storm, baseBright, baseShadow);
            
            // Shadows are softly tinted by the ambient sky and horizon light rather than dropping to pure darkness
            vec3 ambientTint = mix(effectiveBottom, topColor, 0.35);
            vec3 shadowColor = mix(baseShadow, ambientTint * 1.1, 0.25);
            vec3 brightEdgeColor = mix(baseBright, cloudSunWarmTint(bottomColor, sunDirection.y), sunProximity * 0.65);
            
            // Sunrise/sunset lighting (gold toward the sun, pink away, cool shadows)
            float duskAmt = duskCloudLight(dir, sunDir2D, stormDimming, sunDirection, topColor, bottomColor, brightEdgeColor, shadowColor);
            
            // Widen the density range for clearer skies and thicker storms
            float densityOffset = (uCloudDensity - 0.5) * 0.6;
            float horizonFade = smoothstep(0.0, 0.15, abs(h));
            
            // Contrast softening at high density: multiple scattering in thick overcast softens sharp shadow boundaries
            float contrastFactor = mix(1.0, 0.65, uCloudDensity);
            float sunRim = pow(sunIntensity, 16.0) * stormDimming;

            // -- Layer 1: Cirrus streaks (highest, slowest) --
            // High clouds see the sun a little longer, so they keep their
            // sunset color after the lower ones have gone dark
            if (uCloudTypes.y > 0.0 && h > 0.0) {
                vec2 uvCirrus = (highCloudUV(dir, h, cloudHeight * CIRRUS_HEIGHT)
                                 + CLOUD_WIND * uTime * 0.012) * 2.0;
#ifdef ANIME_SKY
                vec2 animeCirrus = animeCirrusShape(uvCirrus);
                // Paint, not haze: even a light cirrus day draws solid strokes
                float alphaCirrus = animeCirrus.x * horizonFade * smoothstep(0.0, 0.35, uCloudTypes.y)
                                  * cirrusViewFade(dir);
#else
                float alphaCirrus = smoothstep(0.3, 0.55, cirrusShape(uvCirrus)) * horizonFade * uCloudTypes.y
                                  * cirrusViewFade(dir);
#endif
                if (alphaCirrus > 0.0) {
                    vec3 cirrusSun = normalize(sunDirection + vec3(0.0, 0.05, 0.0));
                    vec3 cirrusBright = mix(baseBright, cloudSunWarmTint(bottomColor, cirrusSun.y), sunProximity * 0.65);
                    vec3 cirrusShadow = mix(baseShadow, ambientTint * 1.1, 0.25);
                    duskCloudLight(dir, sunDir2D, stormDimming, cirrusSun, topColor, bottomColor, cirrusBright, cirrusShadow);
                    // Thin and bright: mostly lit, with a soft rim toward the sun
                    vec3 cirrusColor = addCloudSunRim(mix(cirrusShadow, cirrusBright, 0.8), bottomColor, cirrusSun.y, sunRim * 0.75);
#ifdef ANIME_SKY
                    // Opaque, like paint, with a lavender lower edge
                    float cirrusOpacity = 0.95;
                    float lowerEdge = smoothstep(0.55, 0.62, animeCirrus.y);
                    cirrusColor = mix(cirrusColor, cirrusShadow * vec3(0.86, 0.91, 1.08), lowerEdge * 0.7);
#else
                    float cirrusOpacity = 0.6;
#endif
                    col = mix(col, cirrusColor, alphaCirrus * cirrusOpacity);
                }
            }

            // -- Layer 2: Mackerel sky (rows of small puffs) --
            if (uCloudTypes.z > 0.0 && h > 0.0) {
                vec2 uvMackerel = (highCloudUV(dir, h, cloudHeight * MACKEREL_HEIGHT)
                                   + CLOUD_WIND * uTime * 0.02) * 4.5;
                // Fine rows shimmer near the horizon, so they fade out sooner.
                // A wide edge band: thin puffs are see-through at their edges
                float shapeMackerel = mackerelShape(uvMackerel);
#ifdef ANIME_SKY
                // Crisp puffs, with the edge softening as the rows shrink with
                // distance (fwidth: how much the shape changes per pixel)
                float aaMackerel = max(0.04, fwidth(shapeMackerel));
                float alphaMackerel = smoothstep(0.42 - aaMackerel, 0.42 + aaMackerel, shapeMackerel)
                                    * smoothstep(0.08, 0.35, abs(h)) * uCloudTypes.z;
#else
                float alphaMackerel = smoothstep(0.2, 0.6, shapeMackerel)
                                    * smoothstep(0.08, 0.35, abs(h)) * uCloudTypes.z;
#endif
                if (alphaMackerel > 0.0) {
                    // Thick centers are shaded from below; the sunward side
                    // and thin edges are lit
                    float thickness = smoothstep(0.35, 0.8, shapeMackerel);
                    float edge = smoothstep(0.2, 0.7, mackerelShape(uvMackerel + sunDir2D * 0.02));
                    float lit = mix(1.0, 0.55, max(thickness * 0.7, edge * 0.5));
#ifdef ANIME_SKY
                    // Two tones: lit, with a lavender rim on the side away
                    // from the sun (shading by thickness reads as rings)
                    float awayMackerel = mackerelShape(uvMackerel - sunDir2D * 0.03);
                    lit = mix(0.35, 1.0, smoothstep(0.3, 0.42, awayMackerel));
                    vec3 mackerelColor = mix(shadowColor * vec3(0.86, 0.91, 1.08), brightEdgeColor, lit);
                    float mackerelOpacity = 0.95;
#else
                    vec3 mackerelColor = mix(shadowColor, brightEdgeColor, lit);
                    float mackerelOpacity = 0.85;
#endif
                    mackerelColor = addCloudSunRim(mackerelColor, bottomColor, sunDirection.y, sunRim * 0.85);
                    col = mix(col, mackerelColor, alphaMackerel * mackerelOpacity);
                }
            }

#ifdef ANIME_SKY
            // -- Layer 3: Puffy cumulus (lowest, fastest) --
            // Warped noise curls the edges into billows; fine detail breaks
            // them up up close and fades with distance so it doesn't shimmer.
            // Multi-step sun optical depth, Nubis Beer-Powder / crevice
            // in-scatter (after Cloudscape) and fwidth edge AA (after web-ocean).
            if (seesDeck && uCloudTypes.x > 0.0) {
                vec2 uvLow = (cloudUV + CLOUD_WIND * uTime * 0.034) * 2.0;
                vec2 q;
                float detail = smoothstep(0.05, 0.3, abs(h));
                float nLow = cumulusShape(uvLow, detail, q);
                float aaLow = fwidth(nLow);
                // Crisp edges far away; softer up close, where a crisp edge
                // looks like a paper cutout
                float closeness = 1.0 - smoothstep(1200.0, 4000.0, t);
                float edgeStart = CUMULUS_EDGE - densityOffset - uCloudCover;
                float edgeWidth = mix(0.16, 0.32, closeness);
                // Crisp, cut-paper edges
                edgeWidth *= 0.5;
                edgeWidth = max(edgeWidth, aaLow * 1.35);
                float alphaLow = smoothstep(edgeStart, edgeStart + edgeWidth, nLow)
                               * horizonFade * uCloudTypes.x;
                
                if (alphaLow > 0.0) {
                    // Blend cloud light direction from sun to moon after sunset so
                    // night clouds cast directional shadows and silver rims from the moon.
#ifdef DAY_SKY
                    const float nightMix = 0.0;
#else
                    float nightMix = 1.0 - smoothstep(-0.18, -0.02, sunDirection.y);
#endif
                    vec2 moonDir2D = length(uMoonDir.xz) > 0.001 ? normalize(uMoonDir.xz) : sunDir2D;
                    vec2 lightDir2D = normalize(mix(sunDir2D, moonDir2D, nightMix));
                    float cosSun = dot(dir, sunDirection);
                    float cosMoon = dot(dir, uMoonDir);
                    float cosLight = mix(cosSun, cosMoon, nightMix);
                    float nLowMacro = fbmMacro(q);
                    // 3 stepped taps toward the active light (sun or moon): near for sharp
                    // billow rims, mid/far for volumetric belly self-shadowing
                    float s1 = fbmMacro(q + lightDir2D * 0.065);
                    float s2 = fbmMacro(q + lightDir2D * 0.19);
                    float s3 = fbmMacro(q + lightDir2D * 0.42);
                    float rimSlope = nLowMacro - s1;
                    float litEdgeLow = smoothstep(-0.10, 0.22, rimSlope);
                    float d1 = max(s1 - edgeStart, 0.0);
                    float d2 = max(s2 - edgeStart, 0.0);
                    float d3 = max(s3 - edgeStart, 0.0);
                    float sunOD = (d1 * 0.45 + d2 * 0.35 + d3 * 0.20) * (1.85 + uCloudDensity * 1.1);
                    float beerPow = cloudBeerPowder(sunOD, cosLight);
                    // Thick cores and billow crevices darken via Nubis in-scatter
                    // probability while sunlit faces and thin edges stay bright
                    float thickness = smoothstep(edgeStart + 0.08, edgeStart + 0.48, nLow);
                    float crease = smoothstep(0.28, 0.76, nLowMacro);
                    float inScat = mix(1.0, 0.62 + 0.38 * pow(crease, 0.85), 0.78 * (1.0 - storm * 0.30));
                    float lightFactorLow = mix(0.22, 1.0, litEdgeLow * 0.54 + beerPow * 0.46)
                                         * mix(1.0, 0.78, thickness) * inScat;
                    // Storm thunderheads keep brooding dark rain bellies beneath
                    // rolling luminous breaks rather than flattening into uniform grey
                    float stormBelly = smoothstep(edgeStart + 0.04, edgeStart + 0.44, nLow);
                    float stormRelief = clamp(
                        mix(0.88, 0.14, stormBelly) * (0.62 + 0.38 * litEdgeLow) + (1.0 - stormBelly) * 0.22,
                        0.06, 1.0);
                    lightFactorLow = mix(lightFactorLow, mix(lightFactorLow, stormRelief, 0.68), storm);
                    // Thin edges let light through, so they're bright rather
                    // than shadowed (no dark outline against the sky)
                    float thinEdge = 1.0 - smoothstep(edgeStart, edgeStart + edgeWidth * 1.5, nLow);
                    lightFactorLow = mix(lightFactorLow, 1.0, thinEdge * 0.78 * (1.0 - storm * 0.45));
                    
                    // Two tones: lush sunlit cream/white and crisp lavender shade;
                    // storms switch to smooth, wide-range sculpted shading so thunderheads
                    // stay dramatic without breaking into hard grey blotches
                    lightFactorLow = mix(mix(0.32, 1.0, smoothstep(0.34, 0.48, lightFactorLow)),
                                         mix(0.18, 1.0, lightFactorLow), storm);
                    float duskStorm = duskAmt * storm;
                    float dsMix = mix(lightFactorLow, smoothstep(0.24, 0.80, lightFactorLow), duskStorm * 0.72);
                    vec3 cloudColorLow = mix(shadowColor * vec3(0.84, 0.90, 1.10), brightEdgeColor, dsMix);
                    float dsBridge = 4.0 * dsMix * (1.0 - dsMix) * duskStorm;
                    cloudColorLow = clamp(cloudColorLow + vec3(0.06, -0.025, 0.055) * dsBridge, 0.0, 1.0);
                    // Dual-lobe HG forward-scattering silver/gold lining on
                    // sunlit and backlit billow rims (bounded by addCloudSunRim)
                    float phaseRim = cloudPhaseDual(cosSun) * sunFade * mix(stormDimming, 0.65, storm * 0.5);
                    float silverMask = max(litEdgeLow * 0.88, thinEdge * 0.98) * (0.38 + 0.62 * beerPow);
                    float rimAmt = max(sunRim * litEdgeLow * 1.15, phaseRim * silverMask * 0.80);
                    cloudColorLow = addCloudSunRim(cloudColorLow, bottomColor, sunDirection.y, rimAmt);
                    // Moonlit silver lining around cloud edges near the moon at night
#ifndef DAY_SKY
                    if (nightMix > 0.01 && uMoonBright > 0.01) {
                        float moonVis = smoothstep(0.01, 0.12, uMoonBright) * (0.42 + 0.58 * uMoonBright);
                        float nearMoonRim = pow(max(cosMoon, 0.0), 10.0) * 0.72 + cloudPhaseDual(cosMoon) * 0.55;
                        float moonEdge = max(thinEdge * 0.95, litEdgeLow * 0.85) * (0.30 + 0.70 * beerPow);
                        float moonRimAmt = clamp(nearMoonRim * nightMix * moonVis * moonEdge * 0.85, 0.0, 0.78);
                        cloudColorLow = mix(cloudColorLow, max(cloudColorLow, vec3(0.80, 0.88, 1.0)), moonRimAmt);
                    }
#endif
                    // Sheet lightning illuminates storm cloud billows and edges from within
#ifndef DAY_SKY
                    if (uFlash.w > 0.001) {
                        float fAlign = pow(max(dot(dir, uFlash.xyz), 0.0), 3.5);
                        float fEdge = 0.35 + 0.65 * max(thinEdge, litEdgeLow);
                        cloudColorLow += vec3(0.68, 0.78, 1.0) * uFlash.w * fAlign * fEdge * 0.55;
                    }
#endif
                    col = mix(col, cloudColorLow, alphaLow * 0.92);
                }
            }
#else
            // -- Layer 3: Cumulus (lowest, fastest; shapes in CLOUD_GLSL) --
            if (uCloudTypes.x > 0.0 && h > 0.012 && distToPlane > 0.0) {
                float edge = CUMULUS_EDGE - densityOffset - uCloudCover;
                CumulusHit hit = cumulusAlong(uCameraPos, dir, cloudHeight, edge, storm, uTime, length(fwidth(dir)));
                float alphaLow = cumulusAlpha(hit, storm, h);
                if (alphaLow > 0.0) {
                    // Lit by the sun by day and the moon by night
#ifdef DAY_SKY
                    const float nightMix = 0.0;
#else
                    float nightMix = 1.0 - smoothstep(-0.18, -0.02, sunDirection.y);
#endif
                    vec3 light = normalize(mix(sunDirection, uMoonDir, nightMix) + vec3(0.0, 0.1, 0.0));
                    float rise = max(light.y, 0.12) * 0.5 / CUMULUS_TALL;
                    float cosLight = dot(dir, light);
                    // How much cloud stands between here and the light
                    float od = 0.0;
                    float stepL = 0.10;
                    float gone = 0.0;
                    for (int k = 0; k < 3; k++) {
                        gone += stepL;
                        float c = textureLod(uCloudNoiseTex, (hit.q + light.xz * gone) / 32.0, hit.lodStep).r
                                - edge - cumulusSide(hit.height + rise * gone);
                        od += max(c, 0.0) * stepL;
                        stepL *= 1.9;
                    }
                    float puff = cumulusPuff(hit.q, hit.height, hit.lod);
                    float direct = exp(-od * 26.0);
                    float thin = 1.0 - smoothstep(0.0, 0.10, hit.depth);
                    float lit = direct * mix(0.72, 1.0, smoothstep(0.0, 0.35, hit.height));
                    lit += puff * 0.9 * smoothstep(0.0, 0.2, hit.height + thin * 0.2);
                    // Light scattered in from the sky reaches the tops first
                    float ambient = mix(0.40, 0.78, smoothstep(0.0, 0.4, hit.height));
                    lit = clamp(max(lit, 0.0) * (1.0 - ambient * 0.6) + ambient * 0.72, 0.0, 1.0);
                    // Thin edges let the light through
                    lit = mix(lit, 1.0, thin * 0.55 * (1.0 - storm * 0.5));
                    // Under storms the sky is all underside, so its light is what
                    // seeps through: dark rain bellies between luminous breaks
                    float duskStorm = duskAmt * storm;
                    if (storm > 0.0) {
                        float body = textureLod(uCloudNoiseTex, hit.q / 32.0, hit.lod).r;
                        float slope = body - fbmMacro(hit.q + light.xz * 0.25);
                        float belly = smoothstep(edge + 0.02, edge + 0.40, body);
                        float relief = mix(0.86, 0.12, belly) + slope * 1.3 + puff * 0.8;
                        lit = mix(lit, clamp(relief, 0.0, 1.0), storm * 0.85);
                        lit = mix(lit, smoothstep(0.24, 0.80, lit), duskStorm * 0.72);
                    }
                    vec3 deepShadow = mix(shadowColor * vec3(0.84, 0.92, 1.12), shadowColor, smoothstep(0.0, 0.55, lit));
                    vec3 cloudColorLow = mix(deepShadow, brightEdgeColor, lit);
                    // Pink and violet between the two, in a stormy sunset
                    cloudColorLow = clamp(cloudColorLow + vec3(0.06, -0.025, 0.055) * 4.0 * lit * (1.0 - lit) * duskStorm,
                                          0.0, 1.0);
                    // Bright linings toward the sun, and toward the moon at night
                    float lining = max(thin, direct * smoothstep(0.0, 0.3, hit.height) * 0.7);
                    float phaseRim = cloudPhaseDual(dot(dir, sunDirection)) * sunFade * stormDimming;
                    cloudColorLow = addCloudSunRim(cloudColorLow, bottomColor, sunDirection.y,
                                                   max(sunRim, phaseRim * 0.85) * lining);
#ifndef DAY_SKY
                    if (nightMix > 0.01 && uMoonBright > 0.01) {
                        float moonVis = smoothstep(0.01, 0.12, uMoonBright) * (0.42 + 0.58 * uMoonBright);
                        float nearMoon = pow(max(cosLight, 0.0), 10.0) * 0.72 + cloudPhaseDual(cosLight) * 0.55;
                        cloudColorLow = mix(cloudColorLow, max(cloudColorLow, vec3(0.80, 0.88, 1.0)),
                                            clamp(nearMoon * nightMix * moonVis * lining * 0.85, 0.0, 0.78));
                    }
#endif
                    // Lightning lights the billows and edges from within
#ifndef DAY_SKY
                    if (uFlash.w > 0.001) {
                        float fAlign = pow(max(dot(dir, uFlash.xyz), 0.0), 3.5);
                        cloudColorLow += vec3(0.68, 0.78, 1.0) * uFlash.w * fAlign * (0.35 + 0.65 * lining) * 0.55;
                    }
#endif
                    // Far clouds sink into the haze. Under a storm it's thick, so the
                    // deck dissolves into the fog below it instead of ending in a line
                    float haze = mix((1.0 - exp(-t / 55000.0)) * 0.8, 1.0 - exp(-t * t / 1.6e8), storm);
                    cloudColorLow = mix(cloudColorLow, col, haze);
                    col = mix(col, cloudColorLow, alphaLow);
                }
            }
#endif
        }

#if defined(ANIME_SKY) && !defined(FAIR_SKY)
        // --- HORIZON CUMULUS CLOUDS ---
        // Rendered on a cylindrical band hugging the horizon
        if (uShowClouds && h > -0.05 && h < 0.30) {
            float driftTime = uTime * 0.001;
            float angle = atan(dir.x, dir.z);
            
            // The atan function wraps from -PI to PI when looking North, causing a sharp vertical seam.
            // We fix this by crossfading to a shifted UV space (horizonUV2) right at the seam.
            // Using a very tight window (0.05 radians) prevents blurry smudges during overcast weather.
            float w = smoothstep(3.14159 - 0.05, 3.14159, abs(angle));
            
            vec2 uvScale = vec2(5.0, 15.0);
            // A slow vertical drift makes them convect upwards and slowly morph over time
            vec2 horizonUV1 = vec2(angle, h) * uvScale + vec2(driftTime, driftTime * 0.2);
            
            float nHorizon = fbm(horizonUV1);
            vec2 horizonUV2;
            
            // Branch to avoid calculating secondary noise octaves across 98.4% of the sky
            if (w > 0.0) {
                // Shift the second UV's seam to South (where w=0, so it's safely ignored)
                float angle2 = angle > 0.0 ? angle - 3.14159 : angle + 3.14159;
                horizonUV2 = vec2(angle2, h) * uvScale + vec2(driftTime, driftTime * 0.2);
                
                // Blend the two noise maps to completely eliminate the wrapping seam
                nHorizon = mix(nHorizon, fbm(horizonUV2), w);
            }
            
            // Fade out the upper bounds completely by 30 degrees up
            // Fade the bottom bounds softly into the horizon haze to eliminate hard cutoffs over water
            float vFade = (1.0 - smoothstep(0.15, 0.30, h)) * smoothstep(-0.02, 0.04, h);
            
            float densityOffset = (uCloudDensity - 0.5) * 0.4;
            
            // Elevation-based threshold:
            // Thick near the horizon (h=0), becoming sparse and puffy higher up,
            // and scaling with the day's cumulus mood (uCloudTypes.x) and cover
            float shapeThreshold = 0.34 - densityOffset - uCloudCover * 0.8 + (1.0 - uCloudTypes.x) * 0.22 + max(0.0, h) * 1.5;
            // Crisp, cut-paper edges
            float horizonEdge = 0.07;
            float aaHorizon = fwidth(nHorizon);
            horizonEdge = max(horizonEdge, aaHorizon * 1.35);
            float alphaHorizon = smoothstep(shapeThreshold, shapeThreshold + horizonEdge, nHorizon)
                               * vFade * uCloudTypes.x;
#ifdef ANIME_TOWERS
            // Let the sculpted Ghibli horizon towers stand cleanly in fair skies,
            // fading the noisy horizon band in only as overcast hides the towers
            alphaHorizon *= smoothstep(0.38, 0.68, uCloudDensity);
#endif
            // Above the deck these far clouds are below eye level, not up in
            // the sky (the deck itself shows from above)
            alphaHorizon *= 1.0 - smoothstep(0.0, 300.0, -distToPlane);
            
            if (alphaHorizon > 0.0) {
                float cosSunH = dot(dir, sunDirection);
                float stormDimming = 1.0 - uCloudDensity * 0.6;
                float sunProximity = pow(sunIntensity, 3.0) * stormDimming;
                
                vec3 baseBright = mix(vec3(0.95, 0.96, 0.98), vec3(0.72, 0.75, 0.80), uCloudDensity * 0.6);
                vec3 baseShadow = mix(vec3(0.55, 0.58, 0.64), vec3(0.42, 0.45, 0.50), uCloudDensity * 0.5);
                float stormHorizon = stormDeck(uCloudDensity);
                stormDeckShade(stormHorizon, baseBright, baseShadow);
                
                vec3 ambientTint = mix(effectiveBottom, topColor, 0.35);
                vec3 shadowColor = mix(baseShadow, ambientTint * 1.1, 0.25);
                vec3 brightEdgeColor = mix(baseBright, cloudSunWarmTint(bottomColor, sunDirection.y), sunProximity * 0.65);
                
                // Sunrise/sunset lighting (gold toward the sun, pink away, cool shadows)
                vec2 sunDirH = length(sunDirection.xz) > 0.001 ? normalize(sunDirection.xz) : vec2(1.0, 0.0);
                float duskAmtH = duskCloudLight(dir, sunDirH, stormDimming, sunDirection, topColor, bottomColor, brightEdgeColor, shadowColor);
                
                // Dynamic volumetric shadowing toward sun (or moon at night)
#ifdef DAY_SKY
                const float nightMixH = 0.0;
#else
                float nightMixH = 1.0 - smoothstep(-0.18, -0.02, sunDirection.y);
#endif
                vec3 activeLightH = normalize(mix(sunDirection, uMoonDir, nightMixH));
                float cosMoonH = dot(dir, uMoonDir);
                float cosLightH = mix(cosSunH, cosMoonH, nightMixH);
                vec3 tangentU = normalize(vec3(dir.z, 0.0, -dir.x));
                vec3 tangentV = cross(dir, tangentU);
                vec2 sunOffsetDir = vec2(dot(activeLightH, tangentU), dot(activeLightH, tangentV));
                
                vec2 dynamicOffset = sunOffsetDir * 0.055 * uvScale;
                vec2 farOffset = dynamicOffset * 2.4;
                
                // Use macro noise to prevent high-frequency ripple artifacts
                float nHorizonMacro = fbmMacro(horizonUV1);
                float nHorizon_offset = fbmMacro(horizonUV1 + dynamicOffset);
                float nHorizon_far = fbmMacro(horizonUV1 + farOffset);
                
                if (w > 0.0) {
                    nHorizonMacro = mix(nHorizonMacro, fbmMacro(horizonUV2), w);
                    nHorizon_offset = mix(nHorizon_offset, fbmMacro(horizonUV2 + dynamicOffset), w);
                    nHorizon_far = mix(nHorizon_far, fbmMacro(horizonUV2 + farOffset), w);
                }

                float slopeHorizon = nHorizonMacro - nHorizon_offset;
                float litEdgeHorizon = smoothstep(-0.12, 0.22, slopeHorizon);
                float odH = (max(nHorizon_offset - shapeThreshold, 0.0) * 0.6
                           + max(nHorizon_far - shapeThreshold, 0.0) * 0.4) * (2.2 + uCloudDensity);
                float beerH = cloudBeerPowder(odH, cosLightH);
                
                float lightFactorHorizon = mix(0.24, 1.0, litEdgeHorizon * 0.55 + beerH * 0.45);
                float stormBellyH = smoothstep(shapeThreshold + 0.04, shapeThreshold + 0.42, nHorizon);
                float stormReliefH = clamp(mix(0.85, 0.16, stormBellyH) * (0.62 + 0.38 * litEdgeHorizon), 0.08, 1.0);
                lightFactorHorizon = mix(lightFactorHorizon, mix(lightFactorHorizon, stormReliefH, 0.62), stormHorizon);
                float duskStormH = duskAmtH * stormHorizon;
                
                // Two tones in fair weather; smooth sculpted storm banks in storms
                lightFactorHorizon = mix(mix(0.3, 1.0, smoothstep(0.46, 0.58, lightFactorHorizon)),
                                         mix(0.20, 1.0, lightFactorHorizon), stormHorizon);
                float dsMixH = mix(lightFactorHorizon, smoothstep(0.24, 0.80, lightFactorHorizon), duskStormH * 0.72);
                vec3 cloudColorHorizon = mix(shadowColor * vec3(0.84, 0.90, 1.10), brightEdgeColor, dsMixH);
                cloudColorHorizon = clamp(cloudColorHorizon + vec3(0.06, -0.025, 0.055) * (4.0 * dsMixH * (1.0 - dsMixH) * duskStormH), 0.0, 1.0);
                
                float thinH = 1.0 - smoothstep(shapeThreshold, shapeThreshold + horizonEdge * 1.5, nHorizon);
                float phaseRimH = cloudPhaseDual(cosSunH) * sunFade * mix(stormDimming, 0.65, stormHorizon * 0.5);
                float silverMaskH = max(litEdgeHorizon * 0.8, thinH * 0.9) * (0.35 + 0.65 * beerH);
                float sunRimHorizon = max(pow(sunIntensity, 16.0) * litEdgeHorizon * stormDimming * 1.1,
                                          phaseRimH * silverMaskH * 0.68);
                cloudColorHorizon = addCloudSunRim(cloudColorHorizon, bottomColor, sunDirection.y, sunRimHorizon);
#ifndef DAY_SKY
                if (nightMixH > 0.01 && uMoonBright > 0.01) {
                    float moonVisH = smoothstep(0.01, 0.12, uMoonBright) * (0.42 + 0.58 * uMoonBright);
                    float nearMoonRimH = pow(max(cosMoonH, 0.0), 10.0) * 0.72 + cloudPhaseDual(cosMoonH) * 0.55;
                    float moonRimH = clamp(nearMoonRimH * nightMixH * moonVisH * silverMaskH * 0.78, 0.0, 0.74);
                    cloudColorHorizon = mix(cloudColorHorizon, max(cloudColorHorizon, vec3(0.80, 0.88, 1.0)), moonRimH);
                }
#endif
#ifndef DAY_SKY
                if (uFlash.w > 0.001) {
                    float fAlignH = pow(max(dot(dir, uFlash.xyz), 0.0), 3.5);
                    cloudColorHorizon += vec3(0.68, 0.78, 1.0) * uFlash.w * fAlignH * (0.35 + 0.65 * thinH) * 0.48;
                }
#endif
                
                // Blend them beautifully into the sky
                col = mix(col, cloudColorHorizon, alphaHorizon);
            }
        }
#endif

#ifdef ANIME_TOWERS
        // --- TOWERING CUMULUS (anime style; shapes in TOWER_GLSL) ---
        // Lavender bodies with bright rims along their tops and sunward
        // sides, like the backdrops of a Ghibli sky
        if (uShowClouds) {
            vec2 azHere = normalize(dir.xz + vec2(1e-5));
            vec2 sunAz = length(sunDirection.xz) > 0.001 ? normalize(sunDirection.xz) : vec2(1.0, 0.0);
            // The light's direction across the sky here: up, tipped toward
            // whichever side the sun is on
            float sunAcross = dot(vec2(azHere.y, -azHere.x), sunAz);
            vec2 lightDir = normalize(vec2(-sunAcross * 0.8, 1.0));
            // A point is lit when a step toward the light leaves the cloud: a
            // bright band along the tops and sunward sides of the whole
            // outline (shading each puff separately would notch the inside)
            float best = towerDistance(dir, uTime, vec2(0.0));
            // Lumpy, cauliflower outlines instead of smooth round puffs: near
            // a tower the outline is looked up a little off, by noise that
            // drifts with it, in rounded lobes with sharp creases between
            // (|2n - 1|). Moving the lookup, not the distance, keeps the
            // steep sides from shooting up into spikes. (48 slices x 8/3 =
            // 128 noise cells round the horizon, so the lumps wrap without
            // a seam.)
            vec2 lumpOff = vec2(0.0);
            if (best < 0.6) {
                vec2 lumpAt = vec2((atan(dir.x, dir.z) / 6.2831853 + 0.5) * TOWER_SLICES + uTime * TOWER_DRIFT,
                                   (h - uTowerHorizon) / TOWER_SLICE_W) * (8.0 / 3.0);
                float billow = abs(noise(lumpAt) * 2.0 - 1.0) * 0.7 + abs(noise(lumpAt * 2.3 + 17.0) * 2.0 - 1.0) * 0.3;
                lumpOff = vec2((noise(lumpAt * 0.5 + 31.0) - 0.5) * 0.5, 0.14 - billow * 0.36);
                best = towerDistance(dir, uTime, lumpOff);
            }
            float towerAlpha = towerAlphaAt(best, h, uCloudDensity);
            if (towerAlpha > 0.0) {
                float bestToward = towerDistance(dir, uTime, lumpOff + lightDir * 0.9);
                float stormDimming = 1.0 - uCloudDensity * 0.6;
                float sunProximity = pow(sunIntensity, 3.0) * stormDimming;
                vec3 baseBright = mix(vec3(0.95, 0.96, 0.98), vec3(0.72, 0.75, 0.80), uCloudDensity * 0.6);
                vec3 baseShadow = mix(vec3(0.55, 0.58, 0.64), vec3(0.42, 0.45, 0.50), uCloudDensity * 0.5);
                stormDeckShade(stormDeck(uCloudDensity), baseBright, baseShadow);
                vec3 ambientTint = mix(effectiveBottom, topColor, 0.35);
                vec3 shadowColor = mix(baseShadow, ambientTint * 1.1, 0.25);
                vec3 brightEdgeColor = mix(baseBright, cloudSunWarmTint(bottomColor, sunDirection.y), sunProximity * 0.65);
                duskCloudLight(dir, sunAz, stormDimming, sunDirection, topColor, bottomColor, brightEdgeColor, shadowColor);
                float lit = smoothstep(-0.03, 0.03, bestToward);
                // Two tones like a painted backdrop: brilliant sunlit tops,
                // soft blue-grey bodies that deepen toward their bases
                float towerBase = 1.0 - smoothstep(0.0, 0.14, h - uTowerHorizon);
                vec3 towerColor = mix(shadowColor * vec3(0.9, 0.95, 1.1), brightEdgeColor, mix(0.42, 1.0, lit));
                towerColor = mix(towerColor, shadowColor * vec3(0.85, 0.9, 1.08), towerBase * (1.0 - lit) * 0.6);
                towerColor = addCloudSunRim(towerColor, bottomColor, sunDirection.y, pow(sunIntensity, 16.0) * stormDimming * lit * 0.9);
                col = mix(col, towerColor, towerAlpha * 0.96);
            }
        }
#endif

        // --- LIGHTNING ---
        // A flash lights the sky and clouds around the strike, and the rest
        // of the sky a little
#ifndef DAY_SKY
        if (uFlash.w > 0.001) {
            float fa = max(dot(dir, uFlash.xyz), 0.0);
            col += vec3(0.72, 0.78, 1.0) * uFlash.w
                 * (pow(fa, 6.0) * 0.32 + pow(fa, 1.5) * 0.08 + 0.03);
        }
#endif

#ifndef DAY_SKY
        if (uFireworkPos.w > 0.001) {
            vec3 fwDir = normalize(uFireworkPos.xyz - uCameraPos);
            float fwDot = max(dot(dir, fwDir), 0.0);
            col += uFireworkColor * uFireworkPos.w
                 * (pow(fwDot, 36.0) * 0.42 + pow(fwDot, 5.0) * 0.07);
        }
#endif

        // A faint fixed dither (interleaved gradient noise computed above,
        // about one step of 255) keeps dark night gradients from banding
        col += (dither - 0.5) / 255.0;

        gl_FragColor = vec4(col, 1.0);
    }
