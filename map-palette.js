// map-palette.js
// Map colours for a height: the minimap, the fullscreen map and the map
// export page (debug/debug-export-map.html) all draw with these.
//
// PALETTE SYNC RULE: Whenever adding elevation passes or regional biomes to
// ChillFlightLogic.getElevation(), ensure corresponding coordinate/altitude
// colour mapping is added here (e.g. frozen north pack ice vs beach sand).
import {ChillFlightLogic} from './chill-flight-logic.js';

// The frozen north pack ice shelf (chill-flight-logic.js) draws as ice, not
// land, and so do the frozen lakes and the island sea's drift ice (flat at
// LAKE_ICE_RISE), which reach a little further south
function isPackIce(elev, wz) {
  if (wz < -20000) return elev <= 72;
  return (
    wz < -19000 && Math.abs(elev - 40 - ChillFlightLogic.LAKE_ICE_RISE) < 0.02
  );
}

// Region colours over the height colours, for land: the snowy north, the
// red-rock south and the alien lands from about 10 degrees East and West.
// Uses the terrain's own noise and region edges (snowFactorAt, snowWobble,
// desertShift and alienAt in chill-flight-logic.js), so the map matches the
// ground.
function tintForRegion(out, wx, wz, elev, simplex) {
  let [r, g, b] = out;
  const noisePath = simplex.noise2D(wx * 0.0001, wz * 0.0001);
  const biomeNoise = simplex.noise2D(wx * 0.0005, wz * 0.0005) * 0.1;

  const snow = ChillFlightLogic.snowFactorAt(
    wz,
    noisePath * 0.05 + biomeNoise + ChillFlightLogic.snowWobble(wx, wz, simplex)
  );
  if (snow > 0) {
    const k = snow * 0.8;
    r += (238 - r) * k;
    g += (242 - g) * k;
    b += (246 - b) * k;
  }

  const desertRaw = Math.max(
    0,
    Math.min(
      1,
      Math.max(0, wz / 5000) +
        ChillFlightLogic.desertShift(wx, wz, simplex) +
        noisePath * 0.05 -
        biomeNoise -
        2.0
    )
  );
  const desert = desertRaw * desertRaw * (3 - 2 * desertRaw);
  if (desert > 0) {
    // Sand on the flats, red rock up high
    const rock = Math.max(0, Math.min(1, (elev - 150) / 250));
    const k = desert * 0.75;
    r += (226 - 50 * rock - r) * k;
    g += (168 - 76 * rock - g) * k;
    b += (110 - 48 * rock - b) * k;
  }

  const alien = ChillFlightLogic.alienAt(wx, wz, simplex);
  if (alien > 0) {
    const k = alien * 0.6;
    const east = wx > 0;
    r += ((east ? 70 : 200) - r) * k;
    g += ((east ? 200 : 90) - g) * k;
    b += ((east ? 210 : 190) - b) * k;
  }

  const swamp = ChillFlightLogic.swampFactorAt(wx, wz, simplex);
  if (swamp > 0) {
    // Peaty mud along water margins (40..41.2), mossy olive-green on hummocks
    const hummock = Math.max(0, Math.min(1, (elev - 40.2) / 2.2));
    const tr = 66 + hummock * 12;
    const tg = 60 + hummock * 40;
    const tb = 44 + hummock * 12;
    const k = swamp * 0.88;
    r += (tr - r) * k;
    g += (tg - g) * k;
    b += (tb - b) * k;
  }

  // Giant hang-gliding mountains (giant-logic.js): distinct cartographic hues
  // so Table Mountain doesn't read as a snowy ski peak and the alien peaks pop
  const giant = ChillFlightLogic.giantAt(wx, wz);
  if (giant && elev > 180) {
    const dist = Math.hypot(wx - giant.X, wz - giant.Z);
    const inMtn = Math.max(0, Math.min(1, (giant.RADIUS - dist) / 1100));
    if (inMtn > 0) {
      const high = Math.max(0, Math.min(1, (elev - 650) / 2200));
      if (giant.STYLE === 'crest') {
        // Warm golden granite & terracotta strata, faint frost only on top
        const frost = Math.max(0, Math.min(1, (elev - 2900) / 400));
        const tr = 184 + frost * 44;
        const tg = 136 + frost * 96;
        const tb = 98 + frost * 138;
        const k = inMtn * Math.min(1, (elev - 450) / 450) * 0.85;
        if (k > 0) {
          r += (tr - r) * k;
          g += (tg - g) * k;
          b += (tb - b) * k;
        }
      } else if (giant.STYLE === 'prism') {
        // Deep plum-obsidian rising to luminous rose-quartz crystal crown
        const tr = 96 + high * 150;
        const tg = 28 + high * 158;
        const tb = 88 + high * 144;
        const k = inMtn * 0.82;
        r += (tr - r) * k;
        g += (tg - g) * k;
        b += (tb - b) * k;
      } else {
        // Deep indigo-jade basalt rising to glowing seafoam-chartreuse crown
        const tr = 34 + high * 138;
        const tg = 102 + high * 130;
        const tb = 98 + high * 14;
        const k = inMtn * 0.82;
        r += (tr - r) * k;
        g += (tg - g) * k;
        b += (tb - b) * k;
      }
    }
  }

  out[0] = r;
  out[1] = g;
  out[2] = b;
}

// The map colour for ground at height elev at (wx, wz), written to out as
// [r, g, b] (0-255, not rounded once tinted). Returns out.
export function mapColor(elev, wx, wz, simplex, out = [0, 0, 0]) {
  if (elev <= 40) {
    // Bathymetry depth variation for crisp, clean coastlines
    const depth = Math.min(1.0, (40 - elev) / 22);
    let r = 38 - depth * 18;
    let g = 74 - depth * 32;
    let b = 128 - depth * 44;
    // Warm tropical turquoise coastal shelf south of 1.2 South (Z > 6000)
    if (wz > 6000 && elev > 28) {
      const south = Math.min(1.0, (wz - 6000) / 4000);
      const shoal = Math.min(1.0, (elev - 28) / 12);
      const tk = south * shoal * 0.72;
      r += (44 - r) * tk;
      g += (144 - g) * tk;
      b += (166 - b) * tk;
    }
    const swamp = ChillFlightLogic.swampFactorAt(wx, wz, simplex);
    if (swamp > 0) {
      const k = swamp * 0.78;
      r += (43 - depth * 10 - r) * k;
      g += (74 - depth * 16 - g) * k;
      b += (56 - depth * 14 - b) * k;
    }
    out[0] = Math.round(r);
    out[1] = Math.round(g);
    out[2] = Math.round(b);
    return out;
  }
  if (isPackIce(elev, wz)) {
    // Frozen north pack ice shelf (slate-blue to crisp snow white)
    const t = Math.min(1.0, (elev - 40) / 32);
    out[0] = Math.round(180 + t * 65);
    out[1] = Math.round(196 + t * 52);
    out[2] = Math.round(212 + t * 40);
    return out;
  }
  if (elev <= 44) {
    // Sand beach
    out[0] = 223;
    out[1] = 204;
    out[2] = 173;
  } else if (elev <= 120) {
    const t = (elev - 44) / 76;
    out[0] = Math.round(223 - t * 133);
    out[1] = Math.round(204 - t * 66);
    out[2] = Math.round(173 - t * 77);
  } else if (elev <= 250) {
    const t = (elev - 120) / 130;
    out[0] = Math.round(90 + t * 49);
    out[1] = Math.round(138 - t * 10);
    out[2] = Math.round(96 + t * 5);
  } else if (elev <= 500) {
    const t = (elev - 250) / 250;
    out[0] = Math.round(139 - t * 47);
    out[1] = Math.round(128 - t * 43);
    out[2] = Math.round(101 - t * 27);
  } else {
    const t = Math.min(1.0, (elev - 500) / 300);
    out[0] = Math.round(92 + t * 148);
    out[1] = Math.round(85 + t * 158);
    out[2] = Math.round(74 + t * 171);
  }
  tintForRegion(out, wx, wz, elev, simplex);
  return out;
}

// Northwest hillshade for land at idx in a gridW-wide height grid whose
// samples are `spacing` world units apart: a brightness offset (-32 to 32)
// from the slope, so it looks the same at every zoom; 0 on water and the
// grid's edge
const SHADE_PER_SLOPE = 57;
export function mapShade(heights, idx, gridW, gridH, spacing) {
  const gx = idx % gridW;
  const gz = (idx - gx) / gridW;
  if (heights[idx] <= 40 || gx === 0 || gz === 0) return 0;
  if (gx === gridW - 1 || gz === gridH - 1) return 0;
  const dz = heights[idx + gridW] - heights[idx - gridW];
  const dx = heights[idx + 1] - heights[idx - 1];
  const slope = (-dx - dz) / (2 * spacing);
  return Math.max(-32, Math.min(32, slope * SHADE_PER_SLOPE));
}

// Cartographic relief shading applied in-place to RGB `out` using the already-
// sampled height grid (zero extra getElevation calls):
// - Water bordering land gets a crisp coastal surf/shoal highlight rim
// - Land gets Swiss-style warm sunlit NW / cool slate-blue SE hillshade
//   (keeping snow and sand shadows crisp rather than muddy brown-grey)
// - Regional and close-up zooms (spacing < 90) add subtle 100 m / 500 m
//   topographic contour hairlines
export function shadeMapPixel(out, heights, idx, gridW, gridH, spacing) {
  const gx = idx % gridW;
  const gz = (idx - gx) / gridW;
  if (gx === 0 || gz === 0 || gx === gridW - 1 || gz === gridH - 1) return out;

  const h = heights[idx];
  const hN = heights[idx - gridW];
  const hS = heights[idx + gridW];
  const hW = heights[idx - 1];
  const hE = heights[idx + 1];

  if (h <= 40) {
    if (hN > 40 || hS > 40 || hW > 40 || hE > 40) {
      out[0] = Math.min(255, out[0] + 22);
      out[1] = Math.min(255, out[1] + 34);
      out[2] = Math.min(255, out[2] + 36);
    }
    return out;
  }

  const slope = (-(hE - hW) - (hS - hN)) / (2 * spacing);
  const shade = Math.max(-32, Math.min(32, slope * SHADE_PER_SLOPE));
  let r = out[0];
  let g = out[1];
  let b = out[2];
  if (shade >= 0) {
    r += shade * 1.1;
    g += shade * 1.0;
    b += shade * 0.74;
  } else {
    r += shade * 1.16;
    g += shade * 0.96;
    b += shade * 0.64;
  }

  if (h > 46 && spacing < 90) {
    const cFade = Math.min(1, (90 - spacing) / 50);
    const b0 = Math.floor(h / 100);
    const crossN = hN > 44 && Math.floor(hN / 100) !== b0;
    const crossW = hW > 44 && Math.floor(hW / 100) !== b0;
    if (crossN || crossW) {
      const isMajor =
        b0 % 5 === 0 ||
        (crossN && Math.floor(hN / 100) % 5 === 0) ||
        (crossW && Math.floor(hW / 100) % 5 === 0);
      const k = (isMajor ? 0.22 : 0.1) * cFade;
      r += (34 - r) * k;
      g += (42 - g) * k;
      b += (54 - b) * k;
    }
  }

  out[0] = Math.max(0, Math.min(255, r));
  out[1] = Math.max(0, Math.min(255, g));
  out[2] = Math.max(0, Math.min(255, b));
  return out;
}
