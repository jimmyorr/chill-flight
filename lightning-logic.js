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

// Builds a jagged 3D cloud-to-ground forked lightning channel in local bolt
// coordinates (X across view, Y downward from topY to botY, Z depth).
// Returns capped segment list: [{x0, y0, z0, x1, y1, z1, width, fork, prog0, prog1}].
export function buildLightningBolt(
  rnd,
  {topY = 1200, botY = 0, jitter = 210, maxSegs = 96} = {}
) {
  const spanY = Math.max(200, topY - botY);
  const scale = spanY / 1200;
  const effJitter = jitter * scale;
  const segments = [];

  // 1. Primary cloud-to-ground trunk via 5-level midpoint displacement (32 segs)
  const mainPts = [
    {x: (rnd() - 0.5) * effJitter * 0.45, y: topY, z: 0},
    {x: (rnd() - 0.5) * effJitter * 0.95, y: botY, z: (rnd() - 0.5) * 90},
  ];
  let pts = mainPts;
  let disp = effJitter;
  for (let level = 0; level < 5; level++) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      next.push({
        x: (a.x + b.x) * 0.5 + (rnd() - 0.5) * disp,
        y: (a.y + b.y) * 0.5 + (rnd() - 0.5) * disp * 0.14,
        z: (a.z + b.z) * 0.5 + (rnd() - 0.5) * disp * 0.35,
      });
      next.push(b);
    }
    pts = next;
    disp *= 0.57;
  }

  const trunkCount = pts.length - 1;
  for (let i = 0; i < trunkCount && segments.length < maxSegs; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    segments.push({
      x0: a.x,
      y0: a.y,
      z0: a.z,
      x1: b.x,
      y1: b.y,
      z1: b.z,
      width: 1.0 - (i / trunkCount) * 0.18,
      fork: 0,
      prog0: i / trunkCount,
      prog1: (i + 1) / trunkCount,
    });
  }

  // 2. 4-6 jagged, crooked aborted-leader secondary forks + delicate twigs
  const forkCount = 4 + Math.floor(rnd() * 3);
  const minStopY = botY + spanY * 0.16;
  for (let f = 0; f < forkCount && segments.length < maxSegs - 4; f++) {
    const nodeIdx = 3 + Math.floor(rnd() * (trunkCount - 11));
    const root = pts[nodeIdx];
    const rootProg = nodeIdx / trunkCount;
    const baseSign = f % 2 === 0 ? 1 : -1;
    const steps = 4 + Math.floor(rnd() * 4);
    const stepLen = spanY * (0.04 + rnd() * 0.024);
    let cx = root.x;
    let cy = root.y;
    let cz = root.z;
    let dirX = baseSign * (0.45 + rnd() * 0.65);
    let dirZ = (rnd() - 0.5) * 0.45;
    for (let s = 0; s < steps && segments.length < maxSegs; s++) {
      const u = s / steps;
      // Sharp crooked kinks along each branch, gradually curving more downward
      dirX = dirX * 0.72 + (rnd() - 0.5) * 1.05 + baseSign * 0.12 * (1 - u);
      const nx = cx + dirX * stepLen;
      const ny = cy - stepLen * (0.72 + rnd() * 0.45);
      const nz = cz + dirZ * stepLen + (rnd() - 0.5) * effJitter * 0.12;
      const p0 = Math.min(1, rootProg + (s / trunkCount) * 1.3);
      const p1 = Math.min(1, rootProg + ((s + 1) / trunkCount) * 1.3);
      segments.push({
        x0: cx,
        y0: cy,
        z0: cz,
        x1: nx,
        y1: ny,
        z1: nz,
        width: 0.58 * (1 - u * 0.68),
        fork: 1,
        prog0: p0,
        prog1: p1,
      });

      // Delicate tertiary twig splitting off an early fork elbow
      if (s === 1 && rnd() < 0.72 && segments.length < maxSegs - 3) {
        let tx = nx;
        let ty = ny;
        let tz = nz;
        let tDirX = -Math.sign(dirX || baseSign) * (0.45 + rnd() * 0.55);
        for (let k = 0; k < 3 && segments.length < maxSegs; k++) {
          tDirX = tDirX * 0.75 + (rnd() - 0.5) * 0.9;
          const tnx = tx + tDirX * stepLen * 0.75;
          const tny = ty - stepLen * (0.52 + rnd() * 0.35);
          const tnz = tz + (rnd() - 0.5) * effJitter * 0.08;
          segments.push({
            x0: tx,
            y0: ty,
            z0: tz,
            x1: tnx,
            y1: tny,
            z1: tnz,
            width: 0.32 * (1 - (k / 3) * 0.64),
            fork: 2,
            prog0: p1,
            prog1: Math.min(1, p1 + 0.05),
          });
          tx = tnx;
          ty = tny;
          tz = tnz;
        }
      }

      cx = nx;
      cy = ny;
      cz = nz;
      if (ny <= minStopY) break;
    }
  }

  return segments;
}
