// --- THE AIRSHIP'S MODEL ---
// Built here, not baked: a silver airship about 330 units long, its hull in
// long panels with a red band and a sunburst on the nose, four fins, a
// gondola slung beneath it with a lounge of tall windows, and an engine pod
// on each quarter. Bulbs run along its keel. The panes and bulbs are a
// second geometry for the houses' window material, which lights them by
// night; the propellers are a third, to turn.
import {Builder} from './rail-models.js';
import {box, bulb, glassGeometry, panes, post} from './ferry-models.js';

const SILVER = 0xf6eedc;
const SILVER_DARK = 0xe8dcc2;
const RED = 0xc4402f;
const GOLD = 0xe9b04a;
const TEAL = 0x2d6f78;
const DARK = 0x2e2c2b;
const WOOD = 0x8d5b38;
const CREAM = 0xf3e8cf;

export const SHIP = {
  LENGTH: 330,
  R: 37,
  KEEL: -44, // the gondola's floor
  // Each engine's propeller: [x, y, z]
  PROPS: [
    [47, -19, 32],
    [-47, -19, 32],
    [43, -17, -62],
    [-43, -17, -62],
  ],
  PROP_R: 11,
  // Balls that make it solid: [x, y, z, radius]
  BALLS: [
    [0, 0, 140, 20],
    [0, 0, 112, 30],
    ...[80, 46, 12, -22, -56].map((z) => [0, 0, z, 36]),
    [0, 0, -92, 29],
    [0, 0, -122, 20],
    [0, -38, 34, 9],
    [0, -38, 14, 9],
  ],
};

const SIDES = 20;
// The hull's radius along it, t from 0 (tail) to 1 (nose)
function girth(t) {
  const nose = Math.sqrt(Math.max(0, 1 - ((t - 0.6) / 0.4) ** 2));
  const tail = 1 - Math.max(0, (0.6 - t) / 0.6) ** 2.1;
  return SHIP.R * (t > 0.6 ? nose : tail);
}

/** {body, glass, prop, open}, its middle at the origin, facing +z. `open` has
 *  how many corners of the body and glass to draw from aboard. */
export function airshipModel() {
  const b = new Builder();
  const g = new Builder();
  const {LENGTH, KEEL, PROPS, PROP_R} = SHIP;
  const RINGS = 22;
  const at = (i, k) => {
    // (closer together at the nose, where it rounds off)
    const u = i / RINGS;
    const t = 1 - (1 - u) ** 1.35;
    const r = girth(t);
    const a = ((k + 0.5) / SIDES) * Math.PI * 2;
    return [Math.sin(a) * r, Math.cos(a) * r, (t - 0.5) * LENGTH];
  };
  const plate = (i, k) => {
    // k 0 is just right of the top; the band runs along each side
    const side = Math.min(k, SIDES - 1 - k);
    let hex = k % 2 ? SILVER : SILVER_DARK;
    if (side === 5) hex = RED;
    if (side === 6 && i > 3) hex = CREAM;
    if (i >= RINGS - 5) hex = k % 2 ? RED : GOLD;
    if (i >= RINGS - 2) hex = CREAM;
    if (i < 3) hex = side === 5 ? GOLD : TEAL;
    const [p, q, r, s] = [
      at(i, k),
      at(i + 1, k),
      at(i + 1, k + 1),
      at(i, k + 1),
    ];
    b.quad(p, q, r, s, hex, [0, 0, (p[2] + q[2]) / 2]);
  };
  // (the ones over the gondola's rooms, and ahead of them)
  const above = (i, k) => k > 7 && k < 11 && at(i + 1, k)[2] > 5;
  const hull = (wanted) => {
    for (let i = 0; i < RINGS; i++) {
      for (let k = 0; k < SIDES; k++) if (above(i, k) === wanted) plate(i, k);
    }
  };
  hull(false);
  // Four fins, each a tapering slab with a red rudder
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const turn = ([out, w, z]) => [
      Math.sin(a) * out + Math.cos(a) * w,
      Math.cos(a) * out - Math.sin(a) * w,
      z,
    ];
    const slab = (line, thick, hex) => {
      const c = turn([40, 0, -128]);
      for (const s of [-1, 1]) {
        b.quad(...line.map(([o, z, t]) => turn([o, s * thick * t, z])), hex, c);
      }
      line.forEach((p, i) => {
        const q = line[(i + 1) % line.length];
        b.quad(
          turn([p[0], -thick * p[2], p[1]]),
          turn([q[0], -thick * q[2], q[1]]),
          turn([q[0], thick * q[2], q[1]]),
          turn([p[0], thick * p[2], p[1]]),
          hex,
          c
        );
      });
    };
    slab(
      [
        [20, -76, 1],
        [58, -122, 0.5],
        [58, -146, 0.5],
        [8, -146, 1],
      ],
      1.8,
      SILVER
    );
    slab(
      [
        [57, -146, 0.6],
        [52, -166, 0.3],
        [14, -164, 0.4],
        [10, -146, 1],
      ],
      1.6,
      RED
    );
  }
  // Engine pods, on struts
  for (const [x, y, z] of PROPS) {
    const s = Math.sign(x);
    const cap = 4.2;
    box(b, x - cap, x + cap, y - cap, y + cap, z + 2, z + 17, TEAL);
    box(b, x - 3, x + 3, y - 3, y + 3, z + 17, z + 20, GOLD);
    box(b, x - 2.4, x + 2.4, y - 2.4, y + 2.4, z - 0.6, z + 2, DARK);
    const inner = s * 28;
    for (const [z0, h] of [
      [z + 5, 0.9],
      [z + 13, 0.9],
    ]) {
      b.quad(
        [x, y + h, z0],
        [x, y + h, z0 + 2.4],
        [inner, y + 10, z0 + 2.4],
        [inner, y + 10, z0],
        DARK,
        [x, y - 20, z0]
      );
      b.quad(
        [x, y - h, z0],
        [x, y - h, z0 + 2.4],
        [inner, y + 8, z0 + 2.4],
        [inner, y + 8, z0],
        DARK,
        [x, y + 40, z0]
      );
      for (const o of [z0, z0 + 2.4]) {
        b.quad(
          [x, y + h, o],
          [x, y - h, o],
          [inner, y + 8, o],
          [inner, y + 10, o],
          DARK,
          [x, y, z0 + 1.2]
        );
      }
    }
  }
  // A mast on the nose, and bulbs along the keel and round the fins' edge
  post(b, 0, 0, 36, 43, 0.5, 0.3, DARK);
  const keelBulb = (z) => bulb(g, 0, -girth(z / LENGTH + 0.5) - 1, z, 1.15);
  for (let z = -108; z <= 118; z += 9) {
    if (z < -34) keelBulb(z);
  }
  for (let z = -96; z <= 120; z += 12) {
    const r = girth(z / LENGTH + 0.5) + 0.8;
    for (const s of [-1, 1]) {
      const a = 1.97;
      bulb(g, s * Math.sin(a) * r, Math.cos(a) * r, z, 1);
    }
  }
  // The gondola, and the hull and bulbs that would hang in its view, come last:
  // aboard, they're left out (airship.js), as its room is drawn instead
  const open = {body: b.pos.length / 3, glass: g.pos.length / 3};
  hull(true);
  for (let z = 72; z <= 118; z += 9) keelBulb(z);
  // The gondola: a bridge with raked windows ahead of a long lounge
  const top = -33;
  const lounge = {w: 8.5, z0: -30, z1: 48, y0: KEEL, y1: top};
  box(b, -lounge.w, lounge.w, KEEL, top, lounge.z0, lounge.z1, CREAM);
  box(b, -9, 9, KEEL - 1.4, KEEL, lounge.z0 - 1, lounge.z1 + 1, TEAL, WOOD);
  box(b, -9, 9, top - 0.8, top, lounge.z0 - 1, lounge.z1 + 1, TEAL);
  panes(b, g, lounge, KEEL + 2.6, KEEL + 8.4, 6, 4.4);
  const bridge = {w: 6.4, z0: 48, z1: 62};
  box(b, -bridge.w, bridge.w, KEEL + 1, top + 1, bridge.z0, bridge.z1, TEAL);
  panes(b, g, bridge, KEEL + 4.4, KEEL + 9, 4, 3);
  // Up into the hull
  box(b, -6, 6, top, -26, -24, 56, SILVER_DARK);
  // A propeller, turning about z
  const p = new Builder();
  box(p, -1.6, 1.6, -1.6, 1.6, -1.6, 0.6, GOLD);
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI * 2) / 3;
    const spot = (out, w, z) => [
      Math.sin(a) * out + Math.cos(a) * w,
      Math.cos(a) * out - Math.sin(a) * w,
      z,
    ];
    for (const toward of [false, true]) {
      p.quad(
        spot(1, -0.8, 0.3),
        spot(PROP_R, -1.1, 0.4),
        spot(PROP_R, 1.1, -0.8),
        spot(1, 0.8, -0.5),
        WOOD,
        spot(5, 0, -9),
        toward
      );
    }
  }
  return {
    body: b.geometry(),
    glass: glassGeometry(g),
    prop: p.geometry(),
    open,
  };
}
