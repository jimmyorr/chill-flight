// Lightning flashes as real strokes rather than a random strobe (weather-
// manager.js draws them). After the Nightscape demo (github.com/WeebLabs/
// Nightscape): a ground strike is a short leader, then one to four return
// strokes 50-140 ms apart, each a sharp peak that fades in a few tens of
// milliseconds, some with a glowing continuing current. A flash deep in the
// cloud is a softer train of pulses. Pure functions, so the timing is the
// same at any frame rate and can be tested in Node (scripts/test-weather.js).

// A flash's timeline: {strokes: [{t, peak, tau, cc, ccDur}], dur, ground} in seconds.
// rnd() returns 0..1. With reduceMotion (the player's system setting) a flash
// is one slow, dim pulse with no flicker. inCloud forces the softer kind (a
// far storm's flashes are seen only as light in its cloud).
export function lightningTimeline(rnd, reduceMotion = false, inCloud = false) {
  const strokes = [];
  if (reduceMotion) {
    strokes.push({t: 0, peak: 0.5, tau: 0.2, cc: 0, ccDur: 0});
    return {strokes, dur: 1.2, ground: false};
  }
  if (!inCloud && rnd() < 0.55) {
    // Ground strike
    const r = rnd();
    const n = r < 0.3 ? 1 : r < 0.6 ? 2 : r < 0.85 ? 3 : 4;
    let t = 0.08 + rnd() * 0.12; // the stepped leader on its way down
    for (let k = 0; k < n; k++) {
      const cc = rnd() < 0.4 ? 0.1 + rnd() * 0.15 : 0;
      const ccDur = cc ? 0.06 + rnd() * 0.2 : 0;
      strokes.push({
        t,
        peak: k ? 0.45 + rnd() * 0.45 : 1,
        tau: 0.035 + rnd() * 0.035,
        cc,
        ccDur,
      });
      t += 0.05 + rnd() * 0.09 + ccDur;
    }
    return {strokes, dur: t + 0.5, ground: true};
  }
  // In-cloud flash: softer pulses wandering through the cloud
  const n = 2 + Math.floor(rnd() * 4);
  const spread = 0.3 + rnd() * 0.7;
  for (let k = 0; k < n; k++) {
    strokes.push({
      t: k === 0 ? 0.02 : 0.03 + rnd() * spread,
      peak: 0.25 + rnd() * 0.45,
      tau: 0.06 + rnd() * 0.1,
      cc: 0,
      ccDur: 0,
    });
  }
  strokes.sort((a, b) => a.t - b.t);
  return {strokes, dur: strokes[strokes.length - 1].t + 0.5, ground: false};
}

// Brightness (0..~1.2) of a flash `age` seconds in. dt is the frame time:
// every stroke gets one frame at full brightness even at a low frame rate,
// so a 35 ms stroke is never skipped between two frames.
export function lightningBrightness(timeline, age, dt = 0) {
  let v = 0;
  for (const st of timeline.strokes) {
    let a = age - st.t;
    if (a < 0) continue;
    if (a < dt) a = 0;
    v += st.peak * Math.exp(-a / st.tau);
    if (st.cc) {
      v += st.cc * (a < st.ccDur ? 1 : Math.exp(-(a - st.ccDur) / 0.06));
    }
  }
  return v;
}

// How far off a ground strike's bolt is drawn, in units. Nearly all are well
// off across the land, so a bolt close by stays a rare sight: one ground
// strike in CLOSE_ONE_IN, which is minutes of downpour apart, and most of
// those are behind the player.
export const BOLT = {
  CLOSE_ONE_IN: 40,
  CLOSE: [1300, 1900],
  FAR: [3200, 5600],
};

export function boltRange(distance, close) {
  const [lo, hi] = close ? BOLT.CLOSE : BOLT.FAR;
  return lo + (hi - lo) * distance;
}

// A crooked line from a to b: each half bends off by a share of its own
// length, so it's as jagged close up as from afar
function crooked(rnd, a, b, levels, bend) {
  let pts = [a, b];
  for (let level = 0; level < levels; level++) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i];
      const q = pts[i + 1];
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const off = (rnd() - 0.5) * 2 * bend;
      // (uneven steps: long runs between tight kinks)
      const t = 0.35 + rnd() * 0.3;
      next.push(
        {
          x: p.x + dx * t - dy * off,
          y: p.y + dy * t + dx * off,
          z: p.z + (q.z - p.z) * t + (rnd() - 0.5) * bend * Math.abs(dy),
        },
        q
      );
    }
    pts = next;
  }
  return pts;
}

// Builds a forked cloud-to-ground lightning channel in local bolt coordinates
// (X across the view, Y up from botY to topY, Z depth): a trunk, forks that
// split off downward and give out in the air, and twigs off those. Returns
// at most maxSegs of {x0, y0, z0, x1, y1, z1, width, fork, prog0, prog1}.
export function buildLightningBolt(
  rnd,
  {topY = 1200, botY = 0, maxSegs = 192} = {}
) {
  const span = Math.max(200, topY - botY);
  const segments = [];
  const add = (pts, fork, w0, w1, prog0, prog1) => {
    const n = pts.length - 1;
    for (let i = 0; i < n && segments.length < maxSegs; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      segments.push({
        x0: a.x,
        y0: a.y,
        z0: a.z,
        x1: b.x,
        y1: b.y,
        z1: b.z,
        width: w0 + (w1 - w0) * (i / n),
        fork,
        prog0: prog0 + (prog1 - prog0) * (i / n),
        prog1: prog0 + (prog1 - prog0) * ((i + 1) / n),
      });
    }
  };

  const trunk = crooked(
    rnd,
    {x: (rnd() - 0.5) * span * 0.35, y: topY, z: 0},
    {x: (rnd() - 0.5) * span * 0.15, y: botY, z: 0},
    6,
    0.17
  );
  add(trunk, 0, 1, 0.85, 0, 1);

  const progAt = (y) => Math.min(1, Math.max(0, (topY - y) / span));
  // A side channel from p, leaning `lean` (sideways per unit down)
  const branch = (p, lean, length, levels, fork, w0) => {
    const down = length / Math.hypot(1, lean);
    const end = {
      x: p.x + lean * down,
      y: Math.max(botY + span * 0.08, p.y - down),
      z: p.z + (rnd() - 0.5) * length * 0.3,
    };
    if (p.y - end.y < span * 0.02) return null;
    const pts = crooked(rnd, p, end, levels, 0.17);
    add(pts, fork, w0, w0 * 0.35, progAt(p.y), progAt(end.y));
    return pts;
  };
  const forks = 4 + Math.floor(rnd() * 4);
  let side = rnd() < 0.5 ? -1 : 1;
  for (let f = 0; f < forks; f++) {
    const at = 6 + Math.floor(rnd() * 42);
    const lean = side * (0.35 + rnd() * 0.75);
    if (rnd() < 0.7) side = -side;
    const length = span * (0.1 + rnd() * rnd() * 0.38);
    const pts = branch(trunk[at], lean, length, 4, 1, 0.6);
    if (!pts) continue;
    const twigs = Math.floor(rnd() * 3);
    for (let t = 0; t < twigs; t++) {
      const from = pts[3 + Math.floor(rnd() * 9)];
      const twigLean = lean + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.5);
      branch(from, twigLean, length * (0.2 + rnd() * 0.25), 2, 2, 0.35);
    }
  }
  return segments;
}
