// --- THE GOLF ISLAND ---
// Nine holes on an island of their own, out in the eastern sea. Unlike the
// rest of the world it's designed by hand and the same every day: this file is
// all of it. Only maths here, the same in the terrain workers and in tests.
// golf-logic.js makes its holes of this, and getElevation its land.
// Everything's in meters from its middle, x east and y south, 4 units each.

export const M = 4; // Units a meter (as in golf-logic.js)
/** Its middle: X = 12000, Z = 0 (2.4 East, 0.0 North). */
export const MIDDLE = {x: 12000, z: 0};
const WATER = 40;

// The shore, clockwise from the west, joined by a curve
const SHORE = [
  [-585, 120],
  [-556, 40],
  [-534, -40],
  [-516, -120],
  [-486, -205],
  [-462, -290],
  [-428, -350],
  [-345, -374],
  [-262, -362],
  [-238, -306],
  [-203, -277],
  [-160, -306],
  [-84, -376],
  [-20, -388],
  [45, -378],
  [88, -362],
  [100, -325],
  [106, -290],
  [132, -264],
  [175, -262],
  [215, -278],
  [286, -286],
  [298, -250],
  [272, -206],
  [274, -164],
  [300, -128],
  [348, -100],
  [388, -88],
  [430, -80],
  [472, -98],
  [522, -90],
  [566, -40],
  [584, 30],
  [578, 95],
  [552, 158],
  [520, 208],
  [470, 268],
  [415, 312],
  [355, 345],
  [290, 354],
  [225, 338],
  [170, 312],
  [122, 306],
  [96, 276],
  [60, 262],
  [26, 276],
  [8, 312],
  [-28, 336],
  [-90, 336],
  [-165, 342],
  [-240, 336],
  [-310, 312],
  [-368, 300],
  [-410, 328],
  [-446, 334],
  [-476, 304],
  [-468, 264],
  [-452, 238],
  [-476, 222],
  [-508, 240],
  [-552, 242],
  [-588, 212],
  [-598, 165],
];
// The rock hole 5's green stands on
const ISLET = [
  [198, -383],
  [226, -374],
  [238, -346],
  [228, -318],
  [202, -308],
  [174, -316],
  [161, -342],
  [172, -372],
];

// A bunker or a pond: where, half its length and width, and how it's turned
const at = (x, y, a, b, turn = 0) => ({x, y, a, b, turn});
/** The holes in the order they're played. `line` is the middle of the hole
 *  from the tee to the green, and `up` how high those two are. */
export const HOLES = [
  {
    name: 'Harbor view',
    par: 4,
    line: [
      [-75, 262],
      [-215, 282],
      [-372, 235],
    ],
    green: at(0, 0, 15, 13),
    up: [6, 6],
    sand: [
      at(-228, 254, 9, 6, 10),
      at(-346, 212, 8, 5, 30),
      at(-352, 262, 10, 6, -20),
    ],
  },
  {
    name: 'The inlet',
    par: 3,
    line: [
      [-425, 285],
      [-540, 200],
    ],
    green: at(0, 0, 14, 12, -20),
    up: [8, 7],
    sand: [at(-556, 222, 7, 5, 10), at(-528, 172, 9, 6, -30)],
  },
  {
    name: 'The long shore',
    par: 5,
    line: [
      [-533, 122],
      [-478, -30],
      [-456, -160],
      [-408, -278],
    ],
    green: at(0, 0, 15, 12, -60),
    up: [6, 14],
    sand: [
      at(-482, -62, 8, 14, 10),
      at(-436, -70, 7, 12, -10),
      at(-452, -215, 7, 11, 15),
      at(-385, -258, 9, 6, 40),
      at(-432, -286, 6, 9),
    ],
  },
  {
    name: 'Clifftop',
    par: 4,
    line: [
      [-335, -326],
      [-184, -253],
      [-38, -338],
    ],
    green: at(0, 0, 14, 13),
    up: [20, 22],
    sand: [
      at(-65, -318, 9, 6, -20),
      at(-18, -320, 6, 8),
      at(-176, -219, 11, 6),
    ],
  },
  {
    name: 'The islet',
    par: 3,
    line: [
      [55, -330],
      [199, -345],
    ],
    green: at(0, 0, 17, 14),
    up: [18, 5],
    sand: [at(176, -332, 5, 7, 10), at(210, -324, 8, 4, 10)],
  },
  {
    name: 'Round the bay',
    par: 5,
    line: [
      [256, -248],
      [242, -165],
      [296, -90],
      [420, -34],
      [521, 46],
    ],
    green: at(0, 0, 15, 13, 40),
    up: [8, 6],
    sand: [
      at(276, -72, 8, 12, 40),
      at(432, -6, 12, 7, 25),
      at(498, 64, 8, 6, 30),
      at(537, 22, 7, 9),
    ],
  },
  {
    name: 'The dunes',
    par: 4,
    line: [
      [525, 116],
      [428, 226],
      [290, 300],
    ],
    green: at(0, 0, 14, 12, -30),
    up: [9, 6],
    sand: [
      at(468, 150, 13, 8, -50),
      at(452, 212, 16, 9, -45),
      at(404, 206, 12, 8, -40),
      at(424, 262, 18, 8, -40),
      at(350, 248, 14, 8, -30),
      at(352, 306, 17, 8, -25),
      at(302, 325, 9, 5),
      at(272, 278, 8, 6, 30),
      at(488, 196, 12, 7, -50),
    ],
  },
  {
    name: 'The climb',
    par: 4,
    line: [
      [222, 196],
      [212, 78],
      [70, -60],
    ],
    green: at(0, 0, 14, 13, 45),
    up: [8, 24],
    sand: [
      at(94, -32, 8, 6, 45),
      at(48, -44, 6, 9, 20),
      at(222, 30, 7, 12, -10),
    ],
    pond: [at(174, 106, 22, 15, 65)],
  },
  {
    name: 'Homeward',
    par: 4,
    line: [
      [-50, -126],
      [-78, 20],
      [-30, 160],
    ],
    green: at(0, 0, 17, 14, 20),
    up: [32, 8],
    sand: [at(-6, 146, 7, 9), at(-52, 40, 7, 12, 10), at(-104, 44, 8, 11)],
    pond: [at(-66, 126, 13, 20, -15)],
  },
];

// How high the land is between them, [x, y, height]: the hill in the middle,
// the cliffs in the north and the low ground round the lake
const HEIGHTS = [
  [-25, -140, 34],
  [40, -150, 27],
  [-25, -205, 23],
  [-105, -150, 23],
  [-100, -70, 21],
  [10, -20, 20],
  [-400, -335, 17],
  [-290, -340, 20],
  [-185, -265, 20],
  [-100, -330, 21],
  [40, -350, 19],
  [70, -270, 15],
  [150, -230, 10],
  [-330, -200, 13],
  [-250, 10, 9],
  [-330, 120, 7],
  [-200, 160, 7],
  [60, 90, 11],
  [150, 260, 6],
  [430, 100, 9],
  [370, -30, 8],
];
/** The lake, dug down to the sea's level. */
export const LAKE = at(-262, 10, 62, 36, 25);
/** The landing strip, end to end, and how high it lies. */
export const STRIP = {
  from: [188, -62],
  to: [350, 130],
  HALF: 5, // Half its width
  MOWN: 9, // And half of all that's mown
  HIGH: 8,
};
/** The clubhouse by the harbor, and its pier. */
export const CLUBHOUSE = {x: 34, y: 218, HIGH: 7};
export const PIER = {x: 60, from: 256, to: 318};
/** The footbridge from hole 5's green back to the island. */
export const BRIDGE = [
  [203, -311],
  [207, -273],
];

/** World places of the island's. */
export const toWorld = (x, y) => ({x: MIDDLE.x + x * M, z: MIDDLE.z + y * M});
/** Where the ferry's landing goes (ferry-logic.js): in place of the pier. */
export const HARBOR = {x: toWorld(PIER.x, 0).x, head: toWorld(0, PIER.to).z};

/** A curve through points, in `n` steps from each to the next. */
export function curveThrough(points, n, closed = false) {
  const last = points.length - 1;
  const p = (i) => {
    if (closed) return points[(i + points.length) % points.length];
    if (i < 0) return points[0].map((v, k) => 2 * v - points[1][k]);
    if (i > last)
      return points[last].map((v, k) => 2 * v - points[last - 1][k]);
    return points[i];
  };
  const out = [];
  for (let i = 0; i < (closed ? points.length : last); i++) {
    const [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push(
        b.map(
          (v, j) =>
            0.5 *
            (2 * v +
              (c[j] - a[j]) * t +
              (2 * a[j] - 5 * v + 4 * c[j] - d[j]) * t * t +
              (3 * v - a[j] - 3 * c[j] + d[j]) * t * t * t)
        )
      );
    }
  }
  if (!closed) out.push(points[last]);
  return out;
}

const smooth = (t) => {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
};

// --- HOW FAR FROM THE SHORE ---
// Worked out on a grid, each corner the first time it's asked for
const CELL = 10; // meters
const REACH = 350; // From the shore, beyond which the sea's as it was
const CLEARED = 170; // and nearer than this there's none of the day's land
const BOX = {x: -960, y: -750, w: 192, h: 148}; // (cells)
const rings = [SHORE, ISLET].map((points) => curveThrough(points, 3, true));
const known = new Float32Array(BOX.w * BOX.h).fill(NaN);
function cornerAt(i, j) {
  i = Math.max(0, Math.min(BOX.w - 1, i));
  j = Math.max(0, Math.min(BOX.h - 1, j));
  const k = j * BOX.w + i;
  if (known[k] === known[k]) return known[k];
  const x = BOX.x + i * CELL;
  const y = BOX.y + j * CELL;
  let most = -Infinity;
  for (const ring of rings) {
    let near = Infinity;
    let inside = false;
    let [ax, ay] = ring[ring.length - 1];
    for (const [bx, by] of ring) {
      const [dx, dy] = [bx - ax, by - ay];
      const t = Math.max(
        0,
        Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))
      );
      near = Math.min(near, (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2);
      if (ay > y !== by > y && x < ax + (dx * (y - ay)) / dy) inside = !inside;
      [ax, ay] = [bx, by];
    }
    most = Math.max(most, Math.sqrt(near) * (inside ? 1 : -1));
  }
  return (known[k] = most);
}
/** How far in from the shore a world place is (units), less than 0 out at
 *  sea, and -Infinity well away from it. */
export function inland(x, z) {
  const u = ((x - MIDDLE.x) / M - BOX.x) / CELL;
  const v = ((z - MIDDLE.z) / M - BOX.y) / CELL;
  if (u < 1 || v < 1 || u > BOX.w - 2 || v > BOX.h - 2) return -Infinity;
  // (a smooth curve near the corners, so there are no folds in the beach)
  const i = Math.round(u);
  const j = Math.round(v);
  const [p, q] = [u - i, v - j];
  let sum = 0;
  for (let b = -1; b <= 1; b++) {
    const wv = b ? 0.5 * (0.5 + b * q) ** 2 : 0.75 - q * q;
    for (let a = -1; a <= 1; a++) {
      const wu = a ? 0.5 * (0.5 + a * p) ** 2 : 0.75 - p * p;
      sum += wu * wv * cornerAt(i + a, j + b);
    }
  }
  return sum * M;
}

/** How much of a cliff the shore is there, 0 to 1. */
export const cliffAt = (x, z) =>
  smooth((MIDDLE.z - z) / M / 40 - 6.4) *
  smooth(((MIDDLE.x - x) / M + 262) / 30);

// --- THE LAND ---
const PLACES = [
  ...HEIGHTS,
  ...HOLES.flatMap(({line, up}) => [
    [...line[0], up[0]],
    [...line[line.length - 1], up[1]],
  ]),
];
function plainHeight(x, y) {
  let sum = 0;
  let all = 0;
  for (const [px, py, high] of PLACES) {
    const near = (x - px) ** 2 + (y - py) ** 2 + 500;
    const w = 1 / (near * near);
    sum += w * high;
    all += w;
  }
  return sum / all;
}
// How far (x, y) is outside a line's band, or an oval
function besideLine(x, y, [ax, ay], [bx, by], half) {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(
    0,
    Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))
  );
  return Math.hypot(x - ax - dx * t, y - ay - dy * t) - half;
}
function besideOval({x: ox, y: oy, a, b, turn}, x, y) {
  const r = (turn * Math.PI) / 180;
  const u = (x - ox) * Math.cos(r) + (y - oy) * Math.sin(r);
  const v = (y - oy) * Math.cos(r) - (x - ox) * Math.sin(r);
  return (Math.hypot(u / a, v / b) - 1) * Math.min(a, b);
}

/** The island's own height at a world place (units), the sea's bed round it
 *  too. The shore's `back` units further in than it is, where it's a cliff. */
export function islandHeight(x, z, back = 0) {
  const cliff = cliffAt(x, z);
  const d = inland(x, z) - back * cliff;
  if (d <= 0) return WATER - Math.min(30, -d * 0.2);
  const mx = (x - MIDDLE.x) / M;
  const my = (z - MIDDLE.z) / M;
  let high = plainHeight(mx, my);
  const field = besideLine(mx, my, STRIP.from, STRIP.to, 24);
  high += (STRIP.HIGH - high) * (1 - smooth(field / 40));
  const yard = Math.hypot(mx - CLUBHOUSE.x, my - CLUBHOUSE.y) - 24;
  high += (CLUBHOUSE.HIGH - high) * (1 - smooth(yard / 25));
  // Up from the beach, or the foot of the cliffs
  const wide = 190 + (60 - 190) * cliff;
  high = high * M * smooth(d / wide) + 1.5 * Math.min(1, d / 25);
  const lake = besideOval(LAKE, mx, my);
  if (lake < 30) high += (-12 - high) * (1 - smooth(lake / 36 + 0.17));
  return WATER + high;
}

/** The land at (x, z), `n` without the island. */
export function withIsland(n, x, z) {
  const d = inland(x, z);
  if (d < -REACH * M) return n;
  const own = islandHeight(x, z);
  if (d > -CLEARED * M) return own;
  return own + (n - own) * smooth((-d / M - CLEARED) / (REACH - CLEARED));
}

/** A box round it all, in the world. */
export const ISLAND_BOX = {
  minX: MIDDLE.x + BOX.x * M,
  maxX: MIDDLE.x + (BOX.x + BOX.w * CELL) * M,
  minZ: MIDDLE.z + BOX.y * M,
  maxZ: MIDDLE.z + (BOX.y + BOX.h * CELL) * M,
};
export const nearIsland = (x, z) =>
  x > ISLAND_BOX.minX &&
  x < ISLAND_BOX.maxX &&
  z > ISLAND_BOX.minZ &&
  z < ISLAND_BOX.maxZ;

/** How far a world place is outside what's kept clear of trees: the landing
 *  strip, the lake, the clubhouse and the way to the pier (units). */
export function clearings(x, z) {
  const mx = (x - MIDDLE.x) / M;
  const my = (z - MIDDLE.z) / M;
  return (
    Math.min(
      besideLine(mx, my, STRIP.from, STRIP.to, 30),
      besideOval(LAKE, mx, my) - 8,
      Math.hypot(mx - CLUBHOUSE.x, my - CLUBHOUSE.y) - 32,
      besideLine(mx, my, [CLUBHOUSE.x, CLUBHOUSE.y], [PIER.x, PIER.from], 10)
    ) * M
  );
}
