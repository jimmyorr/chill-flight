// map-render.js
// Renders rows of a map image: heights from getElevation, colours and
// hillshade from map-palette.js. The in-game map's tile workers
// (map-worker.js, or the main thread if workers can't run) and the map
// export page (debug/debug-export-map.html) draw with it.
import {STRIP, toWorld} from './golf-island.js';
import {
  fairwayHalf,
  middleAt,
  outsideBlob,
  outsideHole,
  toHole,
} from './golf-logic.js';
import {cliffAt, inland} from './golf-island.js';
import {railXAt} from './rail-logic.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {simplex as defaultSimplex} from './noise.js';
import {mapColor, shadeMapPixel} from './map-palette.js';

const CONSTANTS = {
  WATER_LEVEL: 40,
  MOUNTAIN_LEVEL: 180,
  MAP_HEIGHT_SCALE: 400,
  MAP_WORLD_SIZE: 10000,
};

// At regional/overview map scales (upp >= 8), 3D road trenches and track cuts
// are sub-pixel and drawRoads() paints every highway, slip road, track, and
// railway cleanly over the relief. Skipping per-pixel road grading avoids
// thousands of multi-sample highway profile lookups on coarse tiles.
const MAP_ELEV_OPTIONS = {ignoreRoads: true};

// Workers reuse noise.js's simplex (which ChillFlightLogic.giveRailLine()
// attaches precomputed worldFacts caches to), only re-seeding when the seed
// actually changes so those caches stay hot on the first tile.
function simplexFor(seed) {
  if (ChillFlightLogic.WORLD_SEED !== seed) {
    ChillFlightLogic.WORLD_SEED = seed;
  }
  if (defaultSimplex.currentSeed !== seed) {
    defaultSimplex.seed(seed);
  }
  return defaultSimplex;
}

// RGBA pixels for rows rowStart to rowEnd of an image `width` pixels wide,
// whose top-left pixel's corner is world (x0, z0), `upp` units per pixel.
// Pixels sample their centres. mode 'gray' gives the plain heightmap (-100
// to 700 as black to white). Pass `simplex` to use that noise as it is (the
// main thread's); otherwise one is made for `seed`, and `continent` sets the
// forced outline, as a worker has neither.
export function renderMapRows({
  seed,
  continent = null,
  x0,
  z0,
  upp,
  width,
  rowStart,
  rowEnd,
  mode = 'color',
  simplex = null,
}) {
  if (!simplex) {
    ChillFlightLogic.CONTINENT = continent;
    simplex = simplexFor(seed);
  }

  // Heights with a one-pixel border all round, for the hillshade, so
  // neighbouring tiles and bands shade seamlessly
  const w = width + 2;
  const rows = rowEnd - rowStart + 2;
  const heights = new Float32Array(w * rows);
  const elevOptions =
    mode !== 'gray' && upp >= 8 ? MAP_ELEV_OPTIONS : undefined;
  for (let r = 0; r < rows; r++) {
    const wz = z0 + (rowStart - 1 + r + 0.5) * upp;
    for (let c = 0; c < w; c++) {
      heights[r * w + c] = ChillFlightLogic.getElevation(
        x0 + (c - 1 + 0.5) * upp,
        wz,
        simplex,
        CONSTANTS,
        null,
        elevOptions
      );
    }
  }

  const pixels = new Uint8ClampedArray(width * (rows - 2) * 4);
  const color = [0, 0, 0];
  for (let r = 1; r < rows - 1; r++) {
    const wz = z0 + (rowStart - 1 + r + 0.5) * upp;
    for (let c = 1; c < w - 1; c++) {
      const idx = r * w + c;
      const h = heights[idx];
      const out = ((r - 1) * width + (c - 1)) * 4;
      if (mode === 'gray') {
        const v = ((h + 100) / 800) * 255;
        pixels[out] = pixels[out + 1] = pixels[out + 2] = v;
      } else {
        mapColor(h, x0 + (c - 1 + 0.5) * upp, wz, simplex, color);
        shadeMapPixel(color, heights, idx, w, rows, upp);
        pixels[out] = color[0];
        pixels[out + 1] = color[1];
        pixels[out + 2] = color[2];
      }
      pixels[out + 3] = 255;
    }
  }
  if (mode !== 'gray' && !ChillFlightLogic.customMap) {
    drawRoads(pixels, simplex, x0, z0, upp, width, rowStart, rowEnd);
    drawHoles(pixels, x0, z0, upp, width, rowStart, rowEnd);
    drawStrip(pixels, simplex, x0, z0, upp, width, rowStart, rowEnd);
  }
  return pixels;
}

// --- ROADS ---
// The highways and the airports' access roads, painted over the land as
// dark lines at least a pixel and a half wide, so they still show (fainter)
// zoomed out. A highway runs where ChillFlightLogic.highwayRunsAt says, as
// terrain-chunks.js builds it.
const ROAD_COLOR = [64, 64, 68];
// The coast railway, thinner than the roads and fainter through its tunnels
const RAIL_COLOR = [96, 48, 42];
const RAIL_HALF = 7;

// Blends the road colour into pixels from x = left to right (world units)
// on one row
function paintSpan(
  pixels,
  row,
  width,
  x0,
  upp,
  left,
  right,
  alpha,
  color = ROAD_COLOR
) {
  const c0 = Math.max(0, Math.floor((left - x0) / upp));
  const c1 = Math.min(width - 1, Math.floor((right - x0) / upp));
  for (let c = c0; c <= c1; c++) {
    // Partial coverage at the span's ends, for smooth edges
    const px0 = x0 + c * upp;
    const cover = Math.max(
      0,
      Math.min(1, (Math.min(right, px0 + upp) - Math.max(left, px0)) / upp)
    );
    const a = alpha * cover;
    const out = (row * width + c) * 4;
    for (let i = 0; i < 3; i++) {
      pixels[out + i] += (color[i] - pixels[out + i]) * a;
    }
  }
}

function drawRoads(pixels, simplex, x0, z0, upp, width, rowStart, rowEnd) {
  // At least a pixel and a half wide, fading as it gets thinner than that
  const minHalf = upp * 0.75;
  const x1 = x0 + width * upp;
  const roadHalf = ChillFlightLogic.ROAD_WIDTH + 2;
  const highwayAlpha = Math.min(1, (roadHalf / minHalf) ** 0.5 + 0.35);
  const accessHalf = ChillFlightLogic.ACCESS_ROAD_WIDTH;
  const accessAlpha = Math.min(1, (accessHalf / minHalf) ** 0.5 + 0.2);
  const slipHalf = Math.max(minHalf, ChillFlightLogic.SLIP.HALF);
  // (a race track is drawn as they are)
  const tracks = ChillFlightLogic.raceTracks().map((t) => ({
    ...t,
    pts: Array.from({length: t.n + 1}, (_, i) => ({
      x: t.x[i % t.n],
      z: t.z[i % t.n],
    })),
  }));
  const slips = [
    ...ChillFlightLogic.slipRoads(simplex, CONSTANTS),
    ...tracks,
  ].filter(
    (s) =>
      s.maxX + slipHalf >= x0 &&
      s.minX - slipHalf <= x1 &&
      s.maxZ + slipHalf >= z0 + rowStart * upp &&
      s.minZ - slipHalf <= z0 + rowEnd * upp
  );
  // The cross-country and north coast highways run along x, so they're
  // drawn down the columns: each one's centre z at each column's left edge,
  // and whether it runs there
  const alongX = [];
  const rowsMidZ = z0 + ((rowStart + rowEnd) / 2) * upp;
  const rowsHalf = ((rowEnd - rowStart) / 2) * upp;
  const addAlongX = (n, from, to) => {
    if (x1 <= from || x0 >= to) return;
    const zs = new Float32Array(width + 1);
    const runs = new Uint8Array(width);
    let any = false;
    for (let c = 0; c <= width; c++) {
      const x = Math.max(from, Math.min(to, x0 + c * upp));
      zs[c] = ChillFlightLogic.roadCenter(n, x);
    }
    for (let c = 0; c < width; c++) {
      const x = x0 + (c + 0.5) * upp;
      if (x < from || x > to) continue;
      if (Math.abs(zs[c] - rowsMidZ) > rowsHalf + 500) continue;
      if (ChillFlightLogic.highwayRunsAt(n, x, simplex, CONSTANTS)) {
        runs[c] = 1;
        any = true;
      }
    }
    if (any) alongX.push({zs, runs});
  };
  if (Math.abs(rowsMidZ - ChillFlightLogic.ROAD_EW_BASE_Z) < rowsHalf + 5000) {
    addAlongX(
      ChillFlightLogic.ROAD_EW,
      ChillFlightLogic.ROAD_EW_WEST,
      ChillFlightLogic.ROAD_EW_EAST
    );
  }
  for (const coast of ChillFlightLogic.COAST_ROADS) {
    const span = ChillFlightLogic.coastRoadSpan(coast);
    if (span) addAlongX(coast, span[0], span[1]);
  }
  // The north-south highways, the east coast one last (where it's traced)
  const northSouth = [];
  for (let n = 0; n <= ChillFlightLogic.ROAD_LAST; n++) northSouth.push(n);
  const eastSpan = ChillFlightLogic.eastRoadSpan();
  if (eastSpan) northSouth.push(ChillFlightLogic.ROAD_EAST);
  const rail = ChillFlightLogic.railLine();
  const railHalf = Math.max(upp * 0.6, RAIL_HALF);
  const railAlpha = Math.min(1, (RAIL_HALF / railHalf) ** 0.5 + 0.3);
  for (let r = rowStart; r < rowEnd; r++) {
    const row = r - rowStart;
    const zTop = z0 + r * upp;
    const zMid = zTop + upp / 2;
    if (rail && zTop < rail.z0 && zTop + upp > rail.z1) {
      const a = railXAt(rail, zTop);
      const b = railXAt(rail, zTop + upp);
      const slope = (b.x - a.x) / upp;
      const half = railHalf * Math.sqrt(1 + slope * slope);
      paintSpan(
        pixels,
        row,
        width,
        x0,
        upp,
        Math.min(a.x, b.x) - half,
        Math.max(a.x, b.x) + half,
        railAlpha * (a.kind === 'tunnel' ? 0.3 : 1),
        RAIL_COLOR
      );
    }
    for (const n of northSouth) {
      const east = n === ChillFlightLogic.ROAD_EAST;
      if (east && (zMid < eastSpan[0] || zMid > eastSpan[1])) continue;
      // Highways keep within about 5000 units of their base line
      const base = east
        ? null
        : ChillFlightLogic.ROAD_BASE_X + n * ChillFlightLogic.ROAD_SPACING;
      if (!east && (base + 6000 < x0 || base - 6000 > x1)) continue;
      // The road's centre across the row, top to bottom, so steep bends
      // stay joined up
      const a = ChillFlightLogic.getRoadCenterX(zTop, n);
      const b = ChillFlightLogic.getRoadCenterX(zTop + upp, n);
      // The western ones are only west of 0 longitude
      if (!east && Math.max(a, b) >= 0) continue;
      if (Math.max(a, b) + roadHalf < x0 || Math.min(a, b) - roadHalf > x1) {
        continue;
      }
      if (!ChillFlightLogic.highwayRunsAt(n, zMid, simplex, CONSTANTS)) {
        continue;
      }
      const slope = (b - a) / upp;
      const half = Math.max(minHalf, roadHalf * Math.sqrt(1 + slope * slope));
      paintSpan(
        pixels,
        row,
        width,
        x0,
        upp,
        Math.min(a, b) - half,
        Math.max(a, b) + half,
        highwayAlpha
      );
    }
    for (const {zs, runs} of alongX) {
      for (let c = 0; c < width; c++) {
        if (!runs[c]) continue;
        const a = zs[c];
        const b = zs[c + 1];
        const slope = (b - a) / upp;
        const half = Math.max(minHalf, roadHalf * Math.sqrt(1 + slope * slope));
        // How much of this pixel's height the road covers
        const top = Math.max(zTop, Math.min(a, b) - half);
        const bottom = Math.min(zTop + upp, Math.max(a, b) + half);
        if (bottom <= top) continue;
        const alpha = (highwayAlpha * (bottom - top)) / upp;
        const out = (row * width + c) * 4;
        for (let i = 0; i < 3; i++) {
          pixels[out + i] += (ROAD_COLOR[i] - pixels[out + i]) * alpha;
        }
      }
    }
    // The slip roads round the crossings: each piece's stretch across the
    // row, widened by its half-width
    for (const s of slips) {
      if (s.maxZ + slipHalf < zTop || s.minZ - slipHalf >= zTop + upp) {
        continue;
      }
      for (let i = 0; i < s.pts.length - 1; i++) {
        const a = s.pts[i];
        const b = s.pts[i + 1];
        const zLo = Math.max(zTop, Math.min(a.z, b.z) - slipHalf);
        const zHi = Math.min(zTop + upp, Math.max(a.z, b.z) + slipHalf);
        if (zHi <= zLo) continue;
        const dz = b.z - a.z;
        const at = (zz) =>
          Math.abs(dz) < 1e-6
            ? null
            : a.x +
              ((Math.max(Math.min(zz, Math.max(a.z, b.z)), Math.min(a.z, b.z)) -
                a.z) /
                dz) *
                (b.x - a.x);
        const x0s = at(zLo) ?? Math.min(a.x, b.x);
        const x1s = at(zHi) ?? Math.max(a.x, b.x);
        paintSpan(
          pixels,
          row,
          width,
          x0,
          upp,
          Math.min(x0s, x1s) - slipHalf,
          Math.max(x0s, x1s) + slipHalf,
          accessAlpha
        );
      }
    }
    ChillFlightLogic.ACCESS_ROADS.forEach((road, i) => {
      // The row the road runs along (or, zoomed in, every row it covers)
      const half = Math.max(minHalf, accessHalf);
      if (road.z + half < zTop || road.z - half >= zTop + upp) return;
      if (road.maxX < x0 || road.minX > x1) return;
      if (!ChillFlightLogic.accessRoadEnds(i, simplex, CONSTANTS)?.built) {
        return;
      }
      paintSpan(pixels, row, width, x0, upp, road.minX, road.maxX, accessAlpha);
    });
  }
}

// --- THE GOLF HOLES ---
// Every course's fairways, greens, tees, sand and ponds, as they're mown and
// dug (lieAt in golf-logic.js), with soft edges a pixel wide
const HOLE_COLORS = {
  fairway: [142, 194, 98],
  green: [190, 232, 128],
  tee: [168, 212, 116],
  sand: [246, 230, 184],
  water: [52, 104, 160],
  ice: [214, 232, 242],
};
const _spot = {s: 0, c: 0};

function drawHoles(pixels, x0, z0, upp, width, rowStart, rowEnd) {
  const [z1, z2] = [z0 + rowStart * upp, z0 + rowEnd * upp];
  const x1 = x0 + width * upp;
  for (const course of ChillFlightLogic.golfCourses()) {
    if (course.maxX < x0 || course.minX > x1) continue;
    if (course.maxZ < z1 || course.minZ > z2) continue;
    for (const hole of course.holes) {
      drawHole(pixels, hole, x0, z0, upp, width, rowStart, rowEnd);
    }
  }
}

function drawHole(pixels, hole, x0, z0, upp, width, rowStart, rowEnd) {
  // The box round it: its line, and how far it strays from that
  const REACH = 260;
  const EDGE = 24; // (past the hole's, bunkers and all: golf-models.js)
  const bend = hole.mid ?? [middleAt(hole, hole.length / 2), 0];
  const wide = REACH + Math.max(...bend.map(Math.abs));
  const endX = hole.x + hole.dx * hole.length;
  const endZ = hole.z + hole.dz * hole.length;
  const col = (x) => Math.floor((x - x0) / upp);
  const row = (z) => Math.floor((z - z0) / upp);
  const c0 = Math.max(0, col(Math.min(hole.x, endX) - wide));
  const c1 = Math.min(width - 1, col(Math.max(hole.x, endX) + wide));
  const r0 = Math.max(rowStart, row(Math.min(hole.z, endZ) - wide));
  const r1 = Math.min(rowEnd - 1, row(Math.max(hole.z, endZ) + wide));
  for (let r = r0; r <= r1; r++) {
    const z = z0 + (r + 0.5) * upp;
    for (let c = c0; c <= c1; c++) {
      const x = x0 + (c + 0.5) * upp;
      const past = outsideHole(hole, x, z);
      if (past > EDGE) continue;
      // (the sea and the beach by it stay as they are: lieAt)
      if (hole.island) {
        const d = inland(x, z);
        if (d < 1 || (d < 58 && past > -26 && cliffAt(x, z) < 0.3)) continue;
      }
      const {s, c: across} = toHole(hole, x, z, _spot);
      const out = ((r - rowStart) * width + c) * 4;
      // (how much of the pixel is inside an edge `d` away, less than 0 in it)
      const paint = (d, [red, green, blue], alpha = 1) => {
        const a = alpha * Math.max(0, Math.min(1, 0.5 - d / upp));
        if (!a) return;
        pixels[out] += (red - pixels[out]) * a;
        pixels[out + 1] += (green - pixels[out + 1]) * a;
        pixels[out + 2] += (blue - pixels[out + 2]) * a;
      };
      const blob = (b) => outsideBlob(b, s, across);
      const half = fairwayHalf(hole, s);
      const green = blob(hole.green);
      if (half > 0) {
        const off = Math.abs(across - middleAt(hole, s)) - half;
        paint(off, HOLE_COLORS.fairway, 0.85);
      }
      // (with the apron, mown round the green)
      paint(green - 14, HOLE_COLORS.fairway, 0.85);
      paint(green, HOLE_COLORS.green);
      paint(blob(hole.tee), HOLE_COLORS.tee);
      for (const b of hole.bunkers) paint(blob(b), HOLE_COLORS.sand);
      for (const p of hole.ponds) {
        paint(blob(p), HOLE_COLORS[hole.look === 'snow' ? 'ice' : 'water']);
      }
    }
  }
}

// --- THE GOLF ISLAND'S RUNWAY ---
// The dirt strip you land on, on its mown grass: a slanting bar from end to
// end (golf-island.js), as wide as it lies there
const DIRT_COLOR = [146, 108, 72];
const MOWN_COLOR = [203, 211, 158];
const SLICES = 4; // of a pixel's height, for smooth edges

function drawStrip(pixels, simplex, x0, z0, upp, width, rowStart, rowEnd) {
  const from = toWorld(...STRIP.from);
  const to = toWorld(...STRIP.to);
  const long = Math.hypot(to.x - from.x, to.z - from.z);
  const ux = (to.x - from.x) / long;
  const uz = (to.z - from.z) / long;
  const minHalf = upp * 0.75;
  const [z1, z2] = [z0 + rowStart * upp, z0 + rowEnd * upp];
  if (from.x - 60 > x0 + width * upp || to.x + 60 < x0) return;
  if (from.z - 60 > z2 || to.z + 60 < z1) return;
  // (it's open sea there with golf turned off)
  const [mx, mz] = [(from.x + to.x) / 2, (from.z + to.z) / 2];
  const high = ChillFlightLogic.getElevation(mx, mz, simplex, CONSTANTS);
  if (high < CONSTANTS.WATER_LEVEL) return;
  for (const [half, over, color, alpha] of [
    [36, 14, MOWN_COLOR, 0.65],
    [16, 0, DIRT_COLOR, 0.95],
  ]) {
    const wide = Math.max(half, minHalf);
    // (blended in slices, which come to `alpha` together)
    const part = 1 - (1 - alpha) ** (1 / SLICES);
    for (let r = 0; r < rowEnd - rowStart; r++) {
      for (let i = 0; i < SLICES; i++) {
        const z = z0 + (rowStart + r + (i + 0.5) / SLICES) * upp - from.z;
        // Where this slice is between its sides, and between its ends
        const sides = [(z * ux - wide) / uz, (z * ux + wide) / uz];
        const ends = [(-over - z * uz) / ux, (long + over - z * uz) / ux];
        const left = Math.max(sides[0], ends[0]);
        const right = Math.min(sides[1], ends[1]);
        if (left >= right) continue;
        const [a, b] = [from.x + left, from.x + right];
        paintSpan(pixels, r, width, x0, upp, a, b, part, color);
      }
    }
  }
}
