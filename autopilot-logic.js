// --- AUTOPILOT: FLIGHT LOGIC ---
// How the autopilot flies (autopilot.js picks where to): steering toward a
// target or round a circle, and keeping a safe height over the ground ahead,
// climbing only as early as the terrain needs and coming back down after.
// No three.js or DOM, so scripts/flight-sim.js flies this same code in Node.
// In the buggy it drives instead (DrivingAutopilotCore).
import {DRIVE, driveHeading, scanTick, watchStuck} from './bot-logic.js';

export const AUTOPILOT = {
  // Height to keep over the ground ahead (units, 160 m), and the lowest
  // it cruises (y, about 285 m on the altitude readout), so it flies high
  // over low country too
  CLEARANCE: 160,
  CRUISE_FLOOR: 330,
  // Look this far ahead for high ground (units), every SCAN_STEP (locked to
  // world distance along the track so samples stay on crests instead of
  // stepping on and off them), and over the first NEAR_AHEAD also SIDE_OFFSET
  // either side of the track (tapering out by SIDE_FADE_AHEAD) so a turn or
  // flank shoulder eases in without climbing over far peaks beside the course
  LOOK_AHEAD: 9000,
  SCAN_STEP: 100,
  NEAR_AHEAD: 1500,
  NEAR_STEP: 150,
  SIDE_FADE_AHEAD: 3000,
  SIDE_OFFSET: 250,
  // While turning onto the course, how far along the current heading to look
  TURN_LOOK_AHEAD: 2500,
  // Climb no steeper than this toward high ground ahead (rise per unit
  // flown, about 7 degrees): gentle, and started early thanks to LOOK_AHEAD
  CLIMB_SLOPE: 0.12,
  // Rescan the ground this often (s): sampling the terrain isn't free;
  // between scans the distance to the limiting peak advances each frame
  SCAN_INTERVAL: 0.25,
  // Once past high ground, stay up until the held height is this much more
  // than needed (units), then come down no faster than DESCENT_RATE
  // (units/s, a gentle 7 degrees at cruise), so it doesn't dip into every
  // valley
  DESCENT_MARGIN: 100,
  DESCENT_RATE: 18,
  // Critically-damped smoothing rate (rad/s) for the held height and its
  // climb/descent rate, so climbs, crest round-outs and descents ease in
  // and out smoothly instead of stepping the target pitch on each scan
  ALT_SMOOTH_OMEGA: 1.2,
  // A jump further than this in a frame is a warp (units)
  WARP: 500,
  // Pitch toward the held height: so much per unit of height to go, less so
  // much per unit/s faster or slower than the held climb rate, so it holds
  // steady on ramps and eases onto level heights without bobbing
  PITCH_PER_UNIT: 0.006,
  PITCH_DAMPING: 0.012,
  MAX_CLIMB: Math.PI / 6,
  MAX_DESCENT: Math.PI / 25,
  MAX_ROLL: Math.PI / 4,
  // Circle the spot at this radius (units), starting once this close
  ORBIT_RADIUS: 700,
  // Speeds (150 kts = 1.0): a little slower while circling
  CRUISE_SPEED: 1.0,
  ORBIT_SPEED: 0.8,
  // Height over the highest ground around the circle
  ORBIT_CLEARANCE: 120,
  ORBIT_SAMPLES: 12,
  // With no waypoint, follow the sun across the day and the moon by night,
  // easing from one to the other across twilight (sunY from TWILIGHT_LOW to
  // TWILIGHT_HIGH) and nudging gently back toward the equator (z = 0) so the
  // summer sun doesn't carry the plane off into the southern sea
  TWILIGHT_LOW: -0.38,
  TWILIGHT_HIGH: -0.02,
  LAT_PULL: 0.00004,
  MAX_LAT_PULL: 0.85,
  // ...but always heading west, at most this far (radians) either side of
  // due west. With a 6 minute day, flying straight at the sun meant east all
  // morning and a U-turn back west after noon: a big loop over the same
  // ground every day. Mirrored west, the morning sun's south or north lean
  // still steers it and the sunset and moon sit ahead
  MAX_FROM_WEST: Math.PI / 3,
};

const A = AUTOPILOT;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// The heading (rotation.y) that points from (x, z) toward (tx, tz): heading
// 0 looks down -Z
export function headingTo(x, z, tx, tz) {
  return Math.atan2(-(tx - x), -(tz - z));
}

/**
 * The heading with no waypoint: toward the sun while it's up (and through the
 * horizon glow), easing across twilight to the moon by night, with a gentle
 * pull back toward z = 0 so it stays over the middle of the world instead of
 * drifting south with the summer sun, and always westward (MAX_FROM_WEST) so
 * it carries on around the world instead of turning back each noon. Returns null before the sky has been
 * placed on the first frame.
 */
export function skyHeading(z, sunX, sunY, sunZ, moonX, moonZ) {
  if (sunX === 0 && sunY === 0 && sunZ === 0 && moonX === 0 && moonZ === 0) {
    return null;
  }
  const sunH = headingTo(0, 0, sunX, sunZ);
  const moonH = headingTo(0, 0, moonX, moonZ);
  const u = clamp(
    (sunY - A.TWILIGHT_LOW) / (A.TWILIGHT_HIGH - A.TWILIGHT_LOW),
    0,
    1
  );
  const w = u * u * (3 - 2 * u);
  const skyH = moonH + wrapAngle(sunH - moonH) * w;
  // Toward the sky's light, mirrored west when it's in the east
  const west = Math.abs(Math.sin(skyH));
  const dz =
    -Math.cos(skyH) - clamp(z * A.LAT_PULL, -A.MAX_LAT_PULL, A.MAX_LAT_PULL);
  const fromWest = clamp(
    Math.atan2(dz, west),
    -A.MAX_FROM_WEST,
    A.MAX_FROM_WEST
  );
  return headingTo(0, 0, -Math.cos(fromWest), Math.sin(fromWest));
}

/**
 * The autopilot's flying: the circle it's on, the height it's holding, and
 * its vertical speed. `groundAt(x, z)` is the height to clear there (the
 * water's surface over water).
 */
export class AutopilotCore {
  constructor(groundAt) {
    this.groundAt = groundAt;
    this.reset();
  }

  // Forgets the route
  reset() {
    this.rawAlt = null; // Unsmoothed envelope height (bridges valleys, eases down)
    this.heldAlt = null; // Smoothed height flown to (y), with continuous rate
    this.heldRate = 0;
    this.peak = null; // Limiting obstacle {x, z, top} tracked between scans
    this.lastX = null;
    this.lastZ = null;
    this.lastY = null; // For the vertical speed
    this.verticalSpeed = 0;
    this.scanTimer = 0;
    this.orbit = null; // The circle being flown (startOrbit)
  }

  /** Whether (x, z) is close enough to `target` to start circling it. */
  reached(x, z, target) {
    return (
      !this.orbit &&
      !!target &&
      !target.flyby &&
      Math.hypot(target.x - x, target.z - z) < A.ORBIT_RADIUS
    );
  }

  // Effective climb-ramp distance for a point `d` ahead (`side` = true on the
  // flank rays): full weight inside NEAR_AHEAD, tapering out smoothly by
  // SIDE_FADE_AHEAD so a flank shoulder eases in instead of stepping at
  // d = NEAR_AHEAD
  effectiveDist(d, side) {
    const posD = Math.max(0, d);
    if (!side || posD <= A.NEAR_AHEAD) return posD;
    const span = Math.max(1, A.SIDE_FADE_AHEAD - A.NEAR_AHEAD);
    return posD + ((posD - A.NEAR_AHEAD) * (2 * A.NEAR_AHEAD)) / span;
  }

  // World-phase-locked scan along `heading`, returning {needed, peak}
  scanAlong(x, z, heading, range = A.LOOK_AHEAD) {
    const fx = -Math.sin(heading);
    const fz = -Math.cos(heading);
    // Across the track (to the right)
    const sx = -fz;
    const sz = fx;
    const along = x * fx + z * fz;
    const centerPhase = ((along % A.SCAN_STEP) + A.SCAN_STEP) % A.SCAN_STEP;
    const sidePhase = ((along % A.NEAR_STEP) + A.NEAR_STEP) % A.NEAR_STEP;

    let needed = A.CRUISE_FLOOR;
    let peak = null;
    const consider = (px, pz, d, side) => {
      const top = this.groundAt(px, pz) + A.CLEARANCE;
      const h = top - this.effectiveDist(d, side) * A.CLIMB_SLOPE;
      if (h > needed) {
        needed = h;
        peak = {x: px, z: pz, top};
      }
    };

    consider(x, z, 0, false);
    consider(x + sx * A.SIDE_OFFSET, z + sz * A.SIDE_OFFSET, 0, true);
    consider(x - sx * A.SIDE_OFFSET, z - sz * A.SIDE_OFFSET, 0, true);

    for (let d = A.SCAN_STEP - centerPhase; d <= range; d += A.SCAN_STEP) {
      consider(x + fx * d, z + fz * d, d, false);
    }
    const sideLimit = Math.min(range, A.SIDE_FADE_AHEAD);
    for (let d = A.NEAR_STEP - sidePhase; d <= sideLimit; d += A.NEAR_STEP) {
      const cx = x + fx * d;
      const cz = z + fz * d;
      consider(cx + sx * A.SIDE_OFFSET, cz + sz * A.SIDE_OFFSET, d, true);
      consider(cx - sx * A.SIDE_OFFSET, cz - sz * A.SIDE_OFFSET, d, true);
    }
    return {needed, peak};
  }

  // The height needed now at (x, z) to clear the ground along a heading, at
  // the climb slope: a peak far ahead needs less height now than one close by
  heightAlong(x, z, heading, range = A.LOOK_AHEAD) {
    return this.scanAlong(x, z, heading, range).needed;
  }

  /** Starts circling `spot` from a plane at (x, z) heading `yaw`. */
  startOrbit(spot, x, z, yaw) {
    // Turn the way that's closer to the current heading
    const out = headingTo(spot.x, spot.z, x, z);
    const dir =
      Math.abs(wrapAngle(yaw - (out + Math.PI / 2))) <
      Math.abs(wrapAngle(yaw - (out - Math.PI / 2)))
        ? 1
        : -1;
    // One height all the way around, over the highest ground on the circle
    let top = this.groundAt(spot.x, spot.z);
    for (let i = 0; i < A.ORBIT_SAMPLES; i++) {
      const a = (i / A.ORBIT_SAMPLES) * Math.PI * 2;
      top = Math.max(
        top,
        this.groundAt(
          spot.x + Math.cos(a) * A.ORBIT_RADIUS,
          spot.z + Math.sin(a) * A.ORBIT_RADIUS
        )
      );
    }
    this.orbit = {
      x: spot.x,
      z: spot.z,
      alt: top + A.ORBIT_CLEARANCE,
      dir,
      swept: 0, // How far around it's flown (radians)
      lastOut: out,
    };
    this.peak = null;
  }

  /**
   * One frame of flying, for a plane at {x, y, z} heading `yaw` at
   * `speedKts` with the agility of its handling, toward `target` ({x, z}),
   * along `course` (a heading, when `target` is null), or straight on
   * unless circling. Returns the roll, pitch and speed (multiplier) to aim
   * for.
   */
  update({x, y, z, yaw, speedKts, agility, target, course = null, delta}) {
    if (
      this.lastX !== null &&
      Math.hypot(x - this.lastX, z - this.lastZ) > A.WARP
    ) {
      this.reset();
    }
    this.lastX = x;
    this.lastZ = z;

    // Heading, and the roll toward it plus a steady bank to hold a turn
    let heading = yaw;
    let roll = 0;
    const steer = (h, bank = 0) =>
      clamp(wrapAngle(h - yaw) * 1.5 + bank, -A.MAX_ROLL, A.MAX_ROLL);
    const orbit = this.orbit;
    if (orbit) {
      const out = headingTo(orbit.x, orbit.z, x, z);
      orbit.swept += wrapAngle(out - orbit.lastOut) * orbit.dir;
      orbit.lastOut = out;
      // Along the circle, leaning in or out to hold its radius
      const dist = Math.hypot(x - orbit.x, z - orbit.z);
      const correction = clamp(
        (dist - A.ORBIT_RADIUS) / A.ORBIT_RADIUS,
        -0.8,
        0.8
      );
      heading = out + orbit.dir * (Math.PI / 2 + correction);
      // The bank that turns at the circle's rate (the flight model yaws 1.5
      // radians per second for each radian of roll, scaled by the plane's
      // agility; the orbit is slow enough to turn at full rate)
      const bank = (orbit.dir * speedKts) / A.ORBIT_RADIUS / (1.5 * agility);
      roll = steer(heading, bank);
    } else if (target) {
      heading = headingTo(x, z, target.x, target.z);
      roll = steer(heading);
    } else if (course !== null) {
      heading = course;
      roll = steer(heading);
    }

    // Advance distance to the remembered limiting peak every frame so the
    // climb target rises continuously at 60+ fps instead of stepping on scans
    const fx = -Math.sin(heading);
    const fz = -Math.cos(heading);
    const sx = -fz;
    const sz = fx;
    let peakNeeded = A.CRUISE_FLOOR;
    if (!orbit && this.peak) {
      const d = (this.peak.x - x) * fx + (this.peak.z - z) * fz;
      const across = Math.abs((this.peak.x - x) * sx + (this.peak.z - z) * sz);
      if (d >= -A.SCAN_STEP && across <= A.SIDE_OFFSET * 1.5) {
        const effD = this.effectiveDist(d, across > A.SIDE_OFFSET * 0.5);
        peakNeeded = Math.max(
          A.CRUISE_FLOOR,
          this.peak.top - effD * A.CLIMB_SLOPE
        );
      } else {
        this.peak = null;
      }
    }

    // Height: over the ground ahead, or the circle's set height
    this.scanTimer -= delta;
    if (this.heldAlt === null || this.scanTimer <= 0) {
      this.scanTimer = A.SCAN_INTERVAL;
      if (orbit) {
        this.peak = null;
      } else {
        // Far ahead along the course to the target, where it's going; along
        // the current heading only as far as it flies before turning onto
        // that course (a glance down a heading mid-turn would otherwise
        // climb over the volcano across the bay)
        let best = this.scanAlong(x, z, heading);
        if (Math.abs(wrapAngle(heading - yaw)) > 0.2) {
          const turnScan = this.scanAlong(x, z, yaw, A.TURN_LOOK_AHEAD);
          if (turnScan.needed > best.needed) best = turnScan;
        }
        if (best.needed >= peakNeeded) {
          this.peak = best.peak;
          peakNeeded = best.needed;
        }
      }
    }
    const needed = orbit ? orbit.alt : peakNeeded;

    // Climb as needed; come down only once well clear, and gradually each
    // frame, then filter (heldAlt, heldRate) critically damped so climbs,
    // crest round-outs and descents never step the target pitch
    if (this.heldAlt === null) {
      this.rawAlt = needed;
      this.heldAlt = needed;
      this.heldRate = 0;
    } else {
      if (this.rawAlt === null) this.rawAlt = this.heldAlt;
      if (needed > this.rawAlt) {
        this.rawAlt = needed;
      } else if (this.rawAlt - needed > A.DESCENT_MARGIN) {
        this.rawAlt = Math.max(needed, this.rawAlt - A.DESCENT_RATE * delta);
      }
      if (delta > 0) {
        const w = A.ALT_SMOOTH_OMEGA;
        const e = Math.exp(-w * delta);
        const err = this.heldAlt - this.rawAlt;
        const c2 = this.heldRate + w * err;
        this.heldAlt = this.rawAlt + (err + c2 * delta) * e;
        this.heldRate = (this.heldRate - w * c2 * delta) * e;
      }
    }

    if (this.lastY !== null && delta > 0) {
      // Smoothed, so a frame's jitter doesn't twitch the pitch
      const k = 1 - Math.exp(-delta * 6);
      this.verticalSpeed += ((y - this.lastY) / delta - this.verticalSpeed) * k;
    }
    this.lastY = y;

    const climbPitch =
      speedKts > 1
        ? Math.asin(clamp(this.heldRate / Math.max(speedKts, 60), -0.5, 0.5))
        : 0;
    const pitch = clamp(
      climbPitch +
        (this.heldAlt - y) * A.PITCH_PER_UNIT -
        (this.verticalSpeed - this.heldRate) * A.PITCH_DAMPING,
      -A.MAX_DESCENT,
      A.MAX_CLIMB
    );

    return {roll, pitch, speed: orbit ? A.ORBIT_SPEED : A.CRUISE_SPEED};
  }
}

// Driving the buggy: speeds in units/s (read as knots)
export const DRIVE_AUTOPILOT = {
  CRUISE: 100,
  // Slows from this far out from the waypoint, down to SLOWEST of cruise,
  // and parks once ARRIVE away (or once the waypoint clears on arrival,
  // waypoint.js, within PARK_NEAR)
  SLOW_FROM: 700,
  SLOWEST: 0.25,
  ARRIVE: 40,
  PARK_NEAR: 500,
  // On a road it keeps to the right of the centre line, this much of the
  // way to the edge, steering back in by LANE_STEER radians per unit off
  LANE: 0.4,
  LANE_STEER: 0.03,
  // A road running within this of the way to the waypoint (radians) is
  // followed rather than cut across
  ROAD_FOLLOW: 0.7,
  // The stick: so much per radian off course, less so much per rad/s
  // already turning, and no harder than MAX_STEER (a hard turn at speed
  // leans in and drifts), but full lock slower than LOCK_BELOW
  STEER_PER_RAD: 2,
  STEER_DAMPING: 0.35,
  MAX_STEER: 0.7,
  LOCK_BELOW: 40,
  // Slower round a bend: down to TURN_SLOWEST of cruise at TURN_SLOW off
  TURN_SLOW: 1.2,
  TURN_SLOWEST: 0.35,
  // Freeing itself (bot-logic.js watchStuck) from something in front:
  // backs up for this long first
  REVERSE_FOR: 1.2,
  // A jump further than this in a frame is a warp (units)
  WARP: 300,
  // Touring (no waypoint): once this close to a landmark it drives a lap
  // round it at LAP_RADIUS and LAP_SPEED, aiming LAP_LEAD radians ahead
  // round the circle; it gives up on one it's got no closer to (by
  // GIVE_UP_GAIN) in GIVE_UP_AFTER seconds, or whose lap takes longer than
  // that (one on a peak, or across ground it can't drive)
  LAP_REACH: 450,
  LAP_RADIUS: 300,
  LAP_SPEED: 60,
  LAP_LEAD: 0.6,
  GIVE_UP_GAIN: 200,
  GIVE_UP_AFTER: 90,
};

const D = DRIVE_AUTOPILOT;

/**
 * The autopilot's driving: heads for the waypoint and parks there, or
 * without one tours the landmark it's given (a lap round it), following a
 * road going its way; round ground too steep to drive, and turning off toward open ground
 * when it's held up (bot-logic.js, as the bots drive). `surfaceAt(x, z, y)`
 * is the height a buggy at height y would rest on there (as buggy.js).
 */
export class DrivingAutopilotCore {
  constructor(surfaceAt) {
    this.ctx = {surfaceAt};
    this.reset();
  }

  // Forgets the course
  reset() {
    // As a bot, for bot-logic.js's driving
    this.car = {x: 0, y: 0, z: 0, heading: 0, speed: 0};
    this.car.stuckFor = this.car.escapeFor = this.car.escapeHeading = 0;
    this.course = null; // The heading held with nowhere to go
    this.goal = null; // The waypoint last driven to
    this.parked = false;
    this.tour = null; // The landmark being toured, and the lap round it
    this.lastYaw = null;
    this.yawRate = 0;
  }

  /**
   * One frame of driving, for a buggy at {x, y, z} heading `yaw` at
   * `speed`, toward `target` ({x, z}, or null), on `road` or null: {dirX,
   * dirZ} the way along it, `across` how far right of its centre line
   * facing that way, and its `halfWidth`. Returns the stick (`steer`, 1
   * full left; `throttle`, -1 to brake or back up) and the speed to cruise
   * at. With no `target`, it tours `stop` ({x, z}, a landmark) instead: to
   * it and a lap round it, after which `done` turns true for the next.
   */
  update({x, y, z, yaw, speed, target, stop = null, road, delta}) {
    // Warped (the map's click-to-fly): starts afresh from there
    if (
      this.lastYaw !== null &&
      Math.hypot(x - this.car.x, z - this.car.z) > D.WARP
    ) {
      this.reset();
    }
    const car = this.car;
    Object.assign(car, {x, y, z, heading: yaw, speed: Math.abs(speed)});
    scanTick(car, delta);
    if (this.lastYaw !== null && delta > 0) {
      const k = 1 - Math.exp(-delta * 10);
      this.yawRate +=
        (wrapAngle(yaw - this.lastYaw) / delta - this.yawRate) * k;
    }
    this.lastYaw = yaw;

    // Parks at the waypoint, until there's a new one
    const dist = target ? Math.hypot(target.x - x, target.z - z) : Infinity;
    const goal = this.goal;
    if (target && goal && (target.x !== goal.x || target.z !== goal.z)) {
      this.parked = false;
    }
    if (target && dist < D.ARRIVE) this.parked = true;
    if (!target && goal && Math.hypot(goal.x - x, goal.z - z) < D.PARK_NEAR) {
      this.parked = true;
    }
    this.goal = target ? {x: target.x, z: target.z} : this.parked ? goal : null;
    if (this.parked) {
      this.course = null;
      return {steer: 0, throttle: car.speed > 1 ? -1 : 0, cruise: 0};
    }
    // Touring: on to the landmark, then round it
    const lapAim = target ? null : this.touring(stop, x, z, delta);
    if (lapAim?.done)
      return {steer: 0, throttle: 0, cruise: D.CRUISE, done: true};
    if (lapAim) target = lapAim;

    // The way to go: the road's, if it's on one going about the right way;
    // else the waypoint's, or straight on
    const bearing = target ? headingTo(x, z, target.x, target.z) : null;
    // A lap keeps off the road (it'd carry it away)
    if (lapAim?.lap) road = null;
    let want = bearing ?? (this.course ??= yaw);
    let onRoad = false;
    if (road) {
      // Along the road the way nearer where it's going
      let along = headingTo(0, 0, road.dirX, road.dirZ);
      let side = road.across;
      if (Math.abs(wrapAngle(along - want)) > Math.PI / 2) {
        along = wrapAngle(along + Math.PI);
        side = -side;
      }
      if (
        bearing === null ||
        Math.abs(wrapAngle(along - bearing)) < D.ROAD_FOLLOW
      ) {
        onRoad = true;
        // Toward its lane, right of the centre line
        const off = D.LANE * road.halfWidth - side;
        want = wrapAngle(along - clamp(off * D.LANE_STEER, -0.4, 0.4));
        if (bearing === null) this.course = along;
      }
    }
    // Round steep ground (a road's built to drive); held up, off toward
    // open ground
    const heading =
      onRoad && car.escapeFor === 0 ? want : driveHeading(car, this.ctx, want);
    let cruise = D.CRUISE;
    if (lapAim?.lap) cruise = D.LAP_SPEED;
    else if (target && !lapAim) {
      cruise *= clamp(dist / D.SLOW_FROM, D.SLOWEST, 1);
    }
    watchStuck(car, this.ctx, delta, cruise);

    const err = wrapAngle(heading - yaw);
    // Freeing itself from something in front: backs up first, the wheels
    // turned the other way to swing the nose round toward open ground
    if (car.escapeFor > DRIVE.ESCAPE_FOR - D.REVERSE_FOR) {
      return {steer: -Math.sign(err), throttle: -1, cruise: 0};
    }
    cruise *= clamp(1 - Math.abs(err) / D.TURN_SLOW, D.TURN_SLOWEST, 1);
    const lock = car.speed < D.LOCK_BELOW ? 1 : D.MAX_STEER;
    const steer = clamp(
      err * D.STEER_PER_RAD - this.yawRate * D.STEER_DAMPING,
      -lock,
      lock
    );
    return {steer, throttle: 0, cruise};
  }

  // Where to aim touring `stop` ({x, z} and the aim, plus `lap` while
  // going round it), or {done} once round it or given up; null with none
  touring(stop, x, z, delta) {
    if (!stop) {
      this.tour = null;
      return null;
    }
    let t = this.tour;
    if (!t || t.x !== stop.x || t.z !== stop.z) {
      t = this.tour = {x: stop.x, z: stop.z, lap: null, best: Infinity, for: 0};
    }
    const dist = Math.hypot(stop.x - x, stop.z - z);
    t.for += delta;
    if (dist < t.best - D.GIVE_UP_GAIN) {
      t.best = dist;
      t.for = 0;
    }
    if (t.for > D.GIVE_UP_AFTER) return {done: true};
    if (!t.lap && dist < D.LAP_REACH) {
      t.lap = {swept: 0, last: Math.atan2(z - stop.z, x - stop.x)};
      t.for = 0;
    }
    if (!t.lap) return {x: stop.x, z: stop.z};
    // Round the circle (anticlockwise from above), pulled in or out to it
    const around = Math.atan2(z - stop.z, x - stop.x);
    t.lap.swept += wrapAngle(around - t.lap.last);
    t.lap.last = around;
    if (Math.abs(t.lap.swept) >= Math.PI * 2) return {done: true};
    const a = around + D.LAP_LEAD;
    return {
      x: stop.x + Math.cos(a) * D.LAP_RADIUS,
      z: stop.z + Math.sin(a) * D.LAP_RADIUS,
      lap: true,
    };
  }
}
