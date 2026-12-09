// --- OCEAN WILDLIFE KINEMATICS (WHALES & DOLPHINS) ---
// Pure math and state steppers (no Three.js or DOM), shared by the runtime
// updaters (whales.js, dolphins.js), the Animation Lab (src/debug-animations.js),
// and the headless wildlife audit/test suites (scripts/audit-wildlife.js,
// scripts/test-wildlife.js).

export const WHALE_SPEED = 7;
export const WHALE_DURATION = 11;
export const WHALE_SCALE = 1.3;
export const WHALE_FLUKE_Z = -20;

export const POD_SPEED = 16;
export const POD_DURATION = 16;
export const POD_MAX = 5;
export const DOLPHIN_SCALE = 2.6;
export const LEAP_TIME = 1.1;
export const LEAP_HEIGHT = 1.6;
export const LEAP_GAP_MIN = 1.6;
export const LEAP_GAP_MAX = 3.2;
export const SWIM_DEPTH = 1.2;
export const HIDDEN_DEPTH = 8;

// Tail beat: a wave down the spine, stronger toward the flukes
export const DOLPHIN_SPINE = [
  ['Spine1', 0.05],
  ['Spine2', 0.08],
  ['Spine3', 0.12],
  ['Tail', 0.18],
  ['TailEnd', 0.24],
];

const smooth = (t) => t * t * (3 - 2 * t);
const ramp = (t, a, b) => smooth(Math.max(0, Math.min(1, (t - a) / (b - a))));

// Evaluates a humpback whale's pose at elapsed time `t` (0..WHALE_DURATION)
// along its sighting swim starting at (startX, startZ) heading (dirX, dirZ).
// Model head faces +Z, so negative pitch tilts nose UP and positive pitch tilts
// nose DOWN into the dive (lifting the fluke at local z = -20 clear of water).
export function evaluateWhalePose(
  t,
  startX,
  startZ,
  dirX,
  dirZ,
  waterLevel,
  out = {}
) {
  // Rises smoothly (0..2.2 s), rolls along the surface (2.2..5 s), arches
  // nose-down lifting its tail fluke (5..8.5 s), and sinks away (8.2..11 s).
  const rise = ramp(t, 0, 2.2);
  const archDive = ramp(t, 4.8, 8.6);
  const deepSink = ramp(t, 8.0, WHALE_DURATION);
  const depth = -14 + 11.5 * rise - 5.5 * archDive - 20 * deepSink;

  // Gentle surface roll that smoothly decays out as the whale arches to dive
  // (avoiding a frozen bob offset after t = 5 s).
  const bobEnv = ramp(t, 2.0, 3.0) * (1 - ramp(t, 4.4, 5.6));
  const bob = Math.sin(t * 1.6) * 0.45 * bobEnv;

  // Nose pitches smoothly up while surfacing, levels during surface roll, then
  // arches nose-down to lift the tail fluke cleanly out of the water.
  const risePitch = -0.34 * Math.sin(rise * Math.PI);
  const divePitch = 0.96 * ramp(t, 5.0, 8.4);
  const pitch = risePitch + divePitch;

  const s = WHALE_SPEED * t;
  const x = startX + dirX * s;
  const y = waterLevel + depth + bob;
  const z = startZ + dirZ * s;
  const yaw = Math.atan2(dirX, dirZ);

  // World height of the tail fluke (local (0, 0.5, WHALE_FLUKE_Z) rotated by Rx(pitch))
  const localFlukeY = 0.5 * Math.cos(pitch) - WHALE_FLUKE_Z * Math.sin(pitch);
  const flukeY = y + localFlukeY * WHALE_SCALE;
  const localFlukeZ = 0.5 * Math.sin(pitch) + WHALE_FLUKE_Z * Math.cos(pitch);
  const flukeX = x + dirX * localFlukeZ * WHALE_SCALE;
  const flukeZ = z + dirZ * localFlukeZ * WHALE_SCALE;

  out.x = x;
  out.y = y;
  out.z = z;
  out.yaw = yaw;
  out.pitch = pitch;
  out.flukeX = flukeX;
  out.flukeY = flukeY;
  out.flukeZ = flukeZ;
  out.blowX = x + dirX * 9 * WHALE_SCALE;
  out.blowZ = z + dirZ * 9 * WHALE_SCALE;
  out.done = t >= WHALE_DURATION;
  return out;
}

// Steps one dolphin's state and computes smooth 3D pose, weave yaw/roll,
// breach/re-entry surface splashes, and spine tail-beat phase.
export function stepDolphinPose(
  d,
  index,
  pod,
  t,
  dt,
  waterLevel,
  randFn,
  out = {}
) {
  // Rise from the deep at the start, sink away at the end
  const riseRamp = ramp(t, 0, 1.5);
  const sinkRamp = ramp(t, POD_DURATION - 1.8, POD_DURATION);
  const surface = riseRamp * (1 - sinkRamp);
  const swimY = -HIDDEN_DEPTH + (HIDDEN_DEPTH - SWIM_DEPTH) * surface;

  // Only start new leaps while surfaced AND with enough time left to finish
  // the leap before the pod dives back into the deep (prevents mid-leap snaps).
  const canStartLeap = surface > 0.95 && t < POD_DURATION - LEAP_TIME - 1.9;
  let splashScale = 0;

  if (d.leap < 0) {
    d.nextLeap -= dt;
    if (d.nextLeap <= 0 && canStartLeap) {
      d.leap = 0;
      d.breached = false;
      d.reentered = false;
    }
  }

  let y = swimY;
  let targetPitch;
  const prevWorldY = d._prevY ?? swimY;

  if (d.leap >= 0) {
    d.leap += dt;
    const u = d.leap / LEAP_TIME;
    if (u >= 1) {
      d.leap = -1;
      d.nextLeap = LEAP_GAP_MIN + randFn() * (LEAP_GAP_MAX - LEAP_GAP_MIN);
      y = swimY;
      targetPitch = 0;
    } else {
      // Smooth C1-ish bell-shaped leap arc from swimY up through the surface and
      // back, tapering cleanly at u = 0 and u = 1 so pitch eases smoothly
      // without +/-59 deg single-frame snaps.
      const top = LEAP_HEIGHT + SWIM_DEPTH;
      const arc = 0.5 - 0.5 * Math.cos(u * Math.PI * 2);
      const dArcDu = Math.PI * Math.sin(u * Math.PI * 2);
      y = swimY + top * arc;
      const vyLocal = (top * dArcDu) / LEAP_TIME;
      targetPitch = -Math.atan2(vyLocal * DOLPHIN_SCALE, POD_SPEED);

      // Fire breach splash as the dolphin actually breaks the surface going up,
      // and re-entry splash as it plunges back through y = 0 going down.
      if (!d.breached && prevWorldY <= 0 && y > 0) {
        d.breached = true;
        splashScale = 0.35;
      } else if (d.breached && !d.reentered && prevWorldY > 0 && y <= 0) {
        d.reentered = true;
        splashScale = 0.45;
      }
    }
  } else {
    // Pitch gently nose-up during initial surfacing and nose-down during final sink
    const dSurf = dt > 1e-4 ? ((y - prevWorldY) * DOLPHIN_SCALE) / dt : 0;
    targetPitch = -Math.atan2(dSurf, POD_SPEED);
  }

  d._prevY = y;

  // Smooth pitch filter guarantees zero single-frame attitude pops
  const prevPitch = d.pitch ?? targetPitch;
  const pitchEase = (14 * dt) / (1 + 14 * dt);
  d.pitch = prevPitch + (targetPitch - prevPitch) * pitchEase;

  // Gentle lateral swim weave with matching heading yaw and subtle roll
  const weavePhase = t * 0.7 + index * 1.3;
  const weave = Math.sin(weavePhase) * 2.0;
  const dWeaveDt = Math.cos(weavePhase) * 2.0 * 0.7;
  const baseYaw = Math.atan2(pod.dirX, pod.dirZ);
  // Across vector in world XZ is (-dirZ, +dirX) = left of forward (+Z -> -X)
  const yawOffset = Math.atan2(-dWeaveDt, POD_SPEED);
  const roll = Math.max(-0.22, Math.min(0.22, -dWeaveDt * 0.08));

  const along = POD_SPEED * t + d.along;
  const across = d.across + weave;
  const x = pod.startX + pod.dirX * along - pod.dirZ * across;
  const z = pod.startZ + pod.dirZ * along + pod.dirX * across;

  d.beat = (d.beat || 0) + dt * (d.leap >= 0 ? 4 : 9);

  out.x = x;
  out.y = waterLevel + y * DOLPHIN_SCALE;
  out.z = z;
  out.localY = y;
  out.pitch = d.pitch;
  out.yaw = baseYaw + yawOffset;
  out.roll = roll;
  out.leaping = d.leap >= 0;
  out.splashScale = splashScale;
  out.beat = d.beat;
  return out;
}
