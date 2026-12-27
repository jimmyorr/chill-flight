#!/usr/bin/env node
/**
 * scripts/test-track.js
 *
 * Checks the race tracks (track-logic.js: the circuit, the rally and the alien one) on many
 * days' worlds: there is one of each,
 * it winds both ways and is never an oval, keeps clear of highways, the
 * railway, the ferry and airfields, isn't too steep, the ground stays under
 * its deck, and a worker given it makes the same ground. Then the pair of
 * cars on it (racers-logic.js): they stay on the tarmac, take turns in front
 * and hardly ever touch, and your own laps are timed, but not with a corner
 * cut off. The rally pair fly off its humps,
 * and the alien track leans into its bends. Each track is
 * tested in a process of its own, side by side (or only the one whose number's
 * given: 0 is the circuit).
 */
import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {simplex} from '../noise.js';
import {
  TRACK,
  TRACK_REGIONS,
  cornersOf,
  onTrack,
  trackAt,
  trackBarrierHit,
  trackGrid,
} from '../track-logic.js';
import {
  assistTrackDrive,
  gapBetween,
  makeLap,
  makeRace,
  stepLap,
  stepRace,
} from '../racers-logic.js';
import {trackModel} from '../track-models.js';
import {generateChunkData} from '../terrain-gen.js';

const ONLY = process.argv[2];
if (!ONLY) {
  const run = promisify(execFile);
  const done = await Promise.all(
    TRACK_REGIONS.map((_, region) =>
      run(process.execPath, [fileURLToPath(import.meta.url), String(region)])
        .then(({stdout}) => ({stdout, ok: true}))
        .catch(({stdout, stderr}) => ({stdout: stdout + stderr, ok: false}))
    )
  );
  for (const {stdout} of done) process.stdout.write(stdout);
  process.exit(done.every(({ok}) => ok) ? 0 : 1);
}

let failed = false;
function check(ok, what) {
  console.log(`  ${ok ? 'Passed' : 'FAILED'}: ${what}`);
  if (!ok) failed = true;
}

const elevParams = {
  WATER_LEVEL: 40,
  MOUNTAIN_LEVEL: 180,
  MAP_WORLD_SIZE: 10000,
  MAP_HEIGHT_SCALE: 400,
};
const height = (x, z) =>
  ChillFlightLogic.getElevation(x, z, simplex, elevParams);
const world = (seed, region) => {
  ChillFlightLogic.WORLD_SEED = seed;
  simplex.seed(seed);
  return ChillFlightLogic.raceTracks().find((t) => t.region === region);
};

console.log('Testing the race track...');
const SEEDS = [42, 7, 555];
for (let day = 0; day < 17; day++) {
  const date = new Date(Date.UTC(2026, 11, 20 + day * 11));
  SEEDS.push(Number(date.toISOString().slice(0, 10).replaceAll('-', '')));
}
TRACK_REGIONS.forEach((of, region) => {
  if (Number(ONLY) !== region) return;
  const kind = {...TRACK, ...of};
  console.log(` ${of.NAME}:`);
  {
    const none = [];
    const plain = [];
    const crossed = [];
    const steep = [];
    const buried = [];
    const shapes = new Set();
    for (const seed of SEEDS) {
      const track = world(seed, region);
      if (!track) {
        none.push(seed);
        continue;
      }
      shapes.add(`${Math.round(track.cx)} ${track.n}`);
      const corners = cornersOf([...track.bends]);
      const left = corners.filter((c) => c.turn < 0).length;
      if (track.crests.length < kind.CRESTS) plain.push(seed);
      if (
        corners.length < kind.CORNERS ||
        Math.min(left, corners.length - left) < kind.EACH_WAY
      ) {
        plain.push(seed);
      }
      for (let i = 0; i < track.n; i++) {
        const x = track.x[i];
        const z = track.z[i];
        if (
          ChillFlightLogic.roadDistance(x, z) < 130 ||
          ChillFlightLogic.railDistance(x, z) < 60 ||
          ChillFlightLogic.ferryDistance(x, z) < 60 ||
          ChillFlightLogic.isOnAirport(x, z, 200)
        ) {
          crossed.push(seed);
          break;
        }
      }
      for (let i = 0; i < track.n; i++) {
        const rise = track.y[(i + 1) % track.n] - track.y[i];
        if (
          Math.abs(rise) / TRACK.STEP >
          {circuit: kind.GRADE + 0.02, rally: 0.25, alien: 0.2}[kind.KIND]
        ) {
          steep.push(seed);
          break;
        }
      }
      const p = {};
      for (let i = 0; i < track.n; i += 3) {
        for (const across of [-track.half, 0, track.half]) {
          trackAt(track, i, across, p);
          if (height(p.x, p.z) > p.y - 0.5) buried.push(seed);
        }
      }
    }
    check(!none.length, `every world has one (${none.join(', ') || 'all do'})`);
    check(shapes.size === SEEDS.length - none.length, 'each day has its own');
    check(
      !plain.length,
      `at least ${kind.CORNERS} corners, ${kind.EACH_WAY} or more each way (${plain.join(', ') || 'all'})`
    );
    check(
      !crossed.length,
      `clear of highways, railway, ferry and airfields (${crossed.join(', ') || 'all'})`
    );
    check(!steep.length, `never too steep (${steep.join(', ') || 'none'})`);
    check(
      !buried.length,
      `the ground stays under it (${[...new Set(buried)].join(', ') || 'all'})`
    );
  }
  {
    // Nothing stands on it: every building, tree and rock around each track
    const CHUNK = 1500;
    const found = new Set();
    for (const seed of SEEDS) {
      const track = world(seed, region);
      // (the middle of each: a wall's or a house's half width further out)
      const reach = Math.max(44, track.half + track.shoulder + 2); // (more than its shoulders)
      const chunk = (v) => Math.round(v / CHUNK);
      for (let cx = chunk(track.minX); cx <= chunk(track.maxX); cx++) {
        for (let cz = chunk(track.minZ); cz <= chunk(track.maxZ); cz++) {
          // (a chunk the track doesn't come near has nothing on it)
          const half = CHUNK / 2 + reach + TRACK.STEP;
          if (
            !track.x.some(
              (x, i) =>
                Math.abs(x - cx * CHUNK) < half &&
                Math.abs(track.z[i] - cz * CHUNK) < half
            )
          ) {
            continue;
          }
          const {result} = generateChunkData({
            chunkX: cx,
            chunkZ: cz,
            chunkSize: CHUNK,
            segments: 30,
            elevParams,
            worldSeed: seed,
            enableObjects: true,
          });
          for (const [type, {matrices, count}] of Object.entries(
            result.instanceData
          )) {
            for (let i = 0; i < count; i++) {
              const x = matrices[i * 16 + 12];
              const z = matrices[i * 16 + 14];
              if (onTrack(track, x, z, reach)) found.add(`${type} ${seed}`);
            }
          }
        }
      }
    }
    check(
      !found.size,
      `nothing stands on it (${[...found].join(', ') || 'clear'})`
    );
  }
  {
    const track = world(20261226, region);
    const spots = [];
    for (let i = 0; i < 40; i++) {
      const k = (i * 37) % track.n;
      spots.push([track.x[k] + (i % 5) * 40 - 80, track.z[k]]);
    }
    const before = spots.map(([x, z]) => height(x, z));
    const given = {...ChillFlightLogic.railToGive(), world: null};
    ChillFlightLogic.giveRailLine(structuredClone(given));
    check(
      spots.every(([x, z], i) => height(x, z) === before[i]),
      'a worker given the track makes the same ground'
    );
  }
  {
    const track = world(20261226, region);
    const race = makeRace(track);
    const [a, b] = race.cars;
    let wide = 0;
    let touch = 0;
    let apart = 0;
    let lead = 0;
    let swaps = 0;
    let flew = 0;
    let high = 0;
    const STEPS = 60 * 240;
    for (let i = 0; i < STEPS; i++) {
      stepRace(race, 1 / 60);
      if (a.landed) flew++;
      high = Math.max(high, a.up);
      wide = Math.max(wide, Math.abs(a.across), Math.abs(b.across));
      if (Math.hypot(a.x - b.x, a.z - b.z) < 6) touch++;
      const gap = gapBetween(race, a, b);
      apart = Math.max(apart, Math.abs(gap));
      if (Math.sign(gap) !== lead) swaps++;
      lead = Math.sign(gap);
    }
    check(a.lap >= 3 && b.lap >= 3, `they lap it (${a.lap} in four minutes)`);
    check(
      wide < track.half,
      `and keep on it (${wide.toFixed(1)} from the middle)`
    );
    if (of.CRESTS) {
      check(
        flew / a.lap >= 2 && high > 0.5 && high < 20,
        `they jump (${(flew / a.lap).toFixed(1)} times a lap, ${high.toFixed(1)} high)`
      );
    } else if (kind.KIND === 'circuit') {
      check(!flew, 'their wheels stay on the tarmac');
    } else {
      check(high < 25, `never far off the ground (${high.toFixed(1)} at most)`);
    }
    check(swaps > 5, `the lead changes (${swaps} times)`);
    check(apart < 200, `they stay together (${apart.toFixed(0)} at most)`);
    check(touch / STEPS < 0.005, `hardly ever touching (${touch} steps)`);

    const {geometry, solid, barriers, glow, hurry} = trackModel(
      track,
      race.line
    );
    const ends = geometry.getAttribute('position').array;
    check(
      ends.every(Number.isFinite) && solid.length > 10 && barriers.length >= 2,
      `its model is whole (${ends.length / 9} faces, ${barriers.length} barriers)`
    );
    // The road itself is clear of barriers; driving into a barrier from either
    // side hits cleanly with an inward normal, and jumping above it clears it
    {
      const hit = {};
      let roadBlocked = 0;
      for (let i = 0; i < track.n; i += 2) {
        const p = trackAt(track, i, 0, {});
        if (trackBarrierHit(barriers, p.x, p.z, p.y, p.tx, p.tz, hit)) {
          roadBlocked++;
        }
      }
      check(roadBlocked === 0, 'barriers stay clear of the racing surface');
      const b0 = barriers[barriers.length - 1];
      const rx = -b0.tz;
      const rz = b0.tx;
      const onCenter = trackBarrierHit(
        barriers,
        b0.x,
        b0.z,
        b0.top - 2,
        rx,
        rz,
        hit
      );
      const fromIn = trackBarrierHit(
        barriers,
        b0.x - rx * (b0.halfSide + 4),
        b0.z - rz * (b0.halfSide + 4),
        b0.top - 2,
        rx,
        rz,
        hit
      );
      const normalIn = fromIn && hit.x * rx + hit.z * rz > 0.8;
      const fromOut = trackBarrierHit(
        barriers,
        b0.x + rx * (b0.halfSide + 4),
        b0.z + rz * (b0.halfSide + 4),
        b0.top - 2,
        -rx,
        -rz,
        hit
      );
      const normalOut = fromOut && hit.x * -rx + hit.z * -rz > 0.8;
      const overTop = trackBarrierHit(
        barriers,
        b0.x,
        b0.z,
        b0.top + 1,
        rx,
        rz,
        hit
      );
      check(
        onCenter && normalIn && normalOut && !overTop,
        'solid barriers block from both sides and clear overhead'
      );
      if (kind.KIND === 'circuit') {
        // Every adjacent pair of red/white barricade blocks stays sealed across
        // its seam so the buggy cannot wedge or clip between blocks
        const wallBars = barriers.filter(
          (b) => Math.abs(b.halfSide - 1.5) < 0.01
        );
        let seamGaps = 0;
        for (let i = 1; i < wallBars.length; i++) {
          const a = wallBars[i - 1];
          const b = wallBars[i];
          const d = Math.hypot(b.x - a.x, b.z - a.z);
          if (d > 22) continue;
          const mx = (a.x + b.x) * 0.5;
          const mz = (a.z + b.z) * 0.5;
          if (
            !trackBarrierHit(
              wallBars,
              mx,
              mz,
              Math.min(a.top, b.top) - 2,
              -a.tz,
              a.tx,
              hit
            )
          ) {
            seamGaps++;
          }
        }
        check(
          wallBars.length > 0 && seamGaps === 0,
          `red/white barricades have zero seam gaps (${wallBars.length} blocks)`
        );
      }
    }
    if (kind.KIND === 'alien') {
      check(
        glow.getAttribute('position').array.every(Number.isFinite) &&
          hurry.length >= 15 &&
          hurry.every((c) => Math.abs(c.across) < track.half - 4),
        `it glows, with crystals on it to take (${hurry.length})`
      );
      // The inside of each bend is lower, and what's driven on is what's drawn
      const f = track.bank.reduce((m, v, i, a) => (v > a[m] ? i : m), 0);
      const y = (across) => trackAt(track, f, across, {}).y;
      check(
        track.bank[f] > 0.1 && y(-track.half) - y(track.half) > 5,
        `it leans into its bends (${track.bank[f].toFixed(2)} at most)`
      );
      const p = trackAt(track, f, track.half - 6, {});
      const on = onTrack(track, p.x, p.z);
      check(Math.abs(on.y - p.y) < 0.4, 'and is driven on where it is drawn');
    }
  }
  {
    // ?track=1, and warping there in the buggy
    const track = world(20261226, region);
    const {x, y, z, yaw} = trackGrid(track);
    const on = {...onTrack(track, x, z, track.half)};
    const ahead = onTrack(
      track,
      x - Math.sin(yaw) * 70,
      z - Math.cos(yaw) * 70,
      9
    );
    check(
      Math.abs(on.across) < 1 && Math.abs(on.y - y) < 0.1 && on.f > track.n - 9,
      'you start on the grid'
    );
    check(ahead && (ahead.f < 2 || ahead.f > track.n - 1), 'facing the line');
  }
  {
    // You, driving round at 200 a second, to the right of the middle
    const track = world(20261226, region);
    const DT = 1 / 60;
    const drive = (from, points, skip) => {
      const lap = makeLap();
      const times = [];
      const p = {};
      for (let f = from; f < from + points; f += (200 * DT) / TRACK.STEP) {
        const g = ((f % track.n) + track.n) % track.n;
        trackAt(track, g, track.half - 7, p);
        const gone = skip && g > skip[0] && g < skip[1];
        const spot = gone ? null : onTrack(track, p.x, p.z, track.half + 30);
        const took = stepLap(lap, track, spot && {...spot}, DT);
        if (took) times.push(took);
      }
      return times;
    };
    const {n} = track;
    const whole = drive(-10, n * 2.2);
    const due = (n * TRACK.STEP) / 200;
    check(
      whole.length === 2 && whole.every((s) => Math.abs(s - due) < 0.1),
      `your laps are timed (${whole.map((s) => s.toFixed(2)).join(', ')}, due ${due.toFixed(2)})`
    );
    check(
      drive(-10, n * 1.2, [100, 160]).length === 0,
      "one with a corner cut off doesn't count"
    );
    check(
      drive(-10, n * 1.2, [100, 108]).length === 1,
      'one where you ran wide does'
    );
  }
  {
    // Racing help (assistTrackDrive): never adds hidden auto-pace, leaves the
    // inner corridor untouched, completes full laps cleanly hands-off at 100%
    // cruise, lets active driving beat hands-off decisively, and exits cleanly
    // when steering outward.
    const track = world(20261226, region);
    const grid = trackGrid(track);
    const out = {};
    assistTrackDrive(
      track,
      {
        x: grid.x,
        y: grid.y,
        z: grid.z,
        velX: 0,
        velZ: 0,
        yaw: grid.yaw,
        yawRate: 0,
        forward: 0,
        airborne: false,
      },
      {steerIn: 0, joyY: 0, cruise: 0, top: 300, hardBrake: false, mode: 'all'},
      out
    );
    check(
      out.active && out.cruise === 0 && out.brakeAccel === 0,
      'racing help never adds hidden auto-pace when cruise is 0'
    );

    const mid = trackAt(track, 0, 0, {});
    const midYaw = Math.atan2(-mid.tx, -mid.tz);
    assistTrackDrive(
      track,
      {
        x: mid.x,
        y: mid.y,
        z: mid.z,
        velX: mid.tx * 120,
        velZ: mid.tz * 120,
        yaw: midYaw,
        yawRate: 0,
        forward: 120,
        airborne: false,
      },
      {
        steerIn: 0.25,
        joyY: 0,
        cruise: 150,
        top: 300,
        hardBrake: false,
        mode: 'all',
      },
      out
    );
    check(
      out.active && out.steerIn === 0.25 && out.cruise <= 150,
      'racing help leaves inner-corridor steering untouched and respects cruise'
    );

    assistTrackDrive(
      track,
      {
        x: mid.x,
        y: mid.y,
        z: mid.z,
        velX: mid.tx * 120,
        velZ: mid.tz * 120,
        yaw: midYaw,
        yawRate: 0,
        forward: 120,
        airborne: false,
      },
      {
        steerIn: 0.25,
        joyY: 0,
        cruise: 150,
        top: 300,
        hardBrake: false,
        mode: 'off',
      },
      out
    );
    check(
      !out.active && out.steerIn === 0.25 && out.cruise === 150,
      'racing help off leaves inputs untouched'
    );

    const race = makeRace(track);
    const traction = ChillFlightLogic.sampleBuggyTraction({
      kind: 'road',
      roadDirt: track.dirt,
      roadLoose: track.dirt,
      hoverFold: 0,
    });
    const wrapAngle = (a) => {
      while (a > Math.PI) a -= Math.PI * 2;
      while (a < -Math.PI) a += Math.PI * 2;
      return a;
    };
    const GRAVITY = 40;
    const simulate = (mode, policy, cruiseSet, maxSec) => {
      const DT = 1 / 60;
      const car = {
        x: grid.x,
        y: grid.y,
        z: grid.z,
        velX: 0,
        velZ: 0,
        velY: 0,
        yaw: grid.yaw,
        yawRate: 0,
        steer: 0,
        lean: 0,
        slide: 0,
        catchTimer: 0,
        catchSign: 0,
        airborne: false,
      };
      const lap = makeLap();
      const laps = [];
      const aim = {};
      const aOut = {};
      let exitTime = null;
      let offTrack = false;
      let maxSpeed = 0;
      const steps = Math.round(maxSec / DT);
      for (let i = 0; i < steps; i++) {
        const t = i * DT;
        const fx = -Math.sin(car.yaw);
        const fz = -Math.cos(car.yaw);
        const rx = Math.cos(car.yaw);
        const rz = -Math.sin(car.yaw);
        let forward = car.velX * fx + car.velZ * fz;
        let side = car.velX * rx + car.velZ * rz;
        const hit = onTrack(track, car.x, car.z, track.half + 32);
        const spot = hit ? {...hit} : null;
        if (spot) {
          if (Math.abs(spot.across) > track.half + 6) offTrack = true;
        } else if (exitTime === null && t > 1) {
          exitTime = t;
          offTrack = true;
        }
        const groundY = spot ? spot.y : car.y;
        const slopeAlong = spot
          ? spot.slope * (fx * spot.tx + fz * spot.tz)
          : 0;
        const slopeAcross = spot
          ? -(spot.bank || 0) * (rx * -spot.tz + rz * spot.tx)
          : 0;

        let steerIn = 0;
        const joyY = policy === 'holdFwd' ? 1 : 0;
        if (policy === 'active' && spot) {
          const nf = (Math.floor(spot.f) + 5) % track.n;
          trackAt(track, spot.f + 5, race.line[nf] * 0.65, aim);
          const aimYaw = Math.atan2(-(aim.x - car.x), -(aim.z - car.z));
          steerIn = Math.max(
            -1,
            Math.min(1, wrapAngle(aimYaw - car.yaw) * 1.6)
          );
        } else if (policy === 'exit' && t >= 2) {
          steerIn = -1;
        }

        assistTrackDrive(
          track,
          {
            x: car.x,
            y: car.y,
            z: car.z,
            velX: car.velX,
            velZ: car.velZ,
            yaw: car.yaw,
            yawRate: car.yawRate,
            forward,
            airborne: car.airborne,
          },
          {steerIn, joyY, cruise: cruiseSet, top: 300, hardBrake: false, mode},
          aOut
        );
        const useSteer = aOut.active ? aOut.steerIn : steerIn;
        const useJoyY = aOut.active ? aOut.joyY : joyY;
        const useCruise = aOut.active ? aOut.cruise : cruiseSet;
        let netAccel = 0;
        if (!car.airborne) {
          const drag = ChillFlightLogic.buggyDrag(forward, traction.rollDrag);
          let driveAccel = ChillFlightLogic.buggyDriveAccel({
            forward,
            joyY: useJoyY,
            cruise: useCruise,
            top: 300,
            drag,
            hardBrake: false,
            accelScale: traction.accel,
            brakeScale: traction.brake,
          });
          if (aOut.brakeAccel > 0 && forward > 0) {
            driveAccel -= aOut.brakeAccel * traction.brake;
          }
          const prevFwd = forward;
          if (
            Math.abs(useJoyY) <= 0.05 &&
            useCruise <= 0.5 &&
            Math.abs(forward) < 0.5
          ) {
            forward = 0;
            side = 0;
          } else {
            forward += (driveAccel - GRAVITY * slopeAlong) * DT;
            forward -=
              Math.sign(forward) * Math.min(Math.abs(forward), drag * DT);
            if (aOut.brakeAccel > 0 && prevFwd > 0 && forward < 0) forward = 0;
            netAccel = (forward - prevFwd) / DT;
          }
          side += -GRAVITY * slopeAcross * DT;
        }
        ChillFlightLogic.stepBuggyHandling(car, {
          forward,
          side,
          steerIn: useSteer,
          kind: 'road',
          surface: traction.surface,
          traction,
          wetness: 0,
          roadSnow: 0,
          hoverFold: 0,
          driveAccel: netAccel,
          brake: 0,
          slide: false,
          hopHeld: false,
          airborne: car.airborne,
          wheelbase: 6.2,
          topSpeed: 300,
          dt: DT,
        });
        car.x += car.velX * DT;
        car.z += car.velZ * DT;
        const nextHit = onTrack(track, car.x, car.z, track.half + 32);
        const nextY = nextHit ? nextHit.y : groundY;
        const climb = (nextY - groundY) / DT;
        if (car.airborne) {
          car.velY -= GRAVITY * DT;
          car.y += car.velY * DT;
          if (car.y <= nextY) {
            car.y = nextY;
            car.velY = 0;
            car.airborne = false;
          }
        } else if (car.velY - climb > 12 && nextY < car.y - 0.15) {
          car.airborne = true;
          car.velY -= GRAVITY * DT;
          car.y += car.velY * DT;
        } else {
          car.velY = climb;
          car.y = nextY;
        }
        maxSpeed = Math.max(maxSpeed, Math.hypot(car.velX, car.velZ));
        const took = stepLap(lap, track, spot, DT);
        if (took) laps.push(took);
      }
      return {laps, exitTime, offTrack, maxSpeed};
    };

    const handsOff = simulate('all', 'handsOff', 300, 260);
    check(
      handsOff.laps.length >= 2 && !handsOff.offTrack,
      `100% cruise hands-off completes laps cleanly (${handsOff.laps
        .slice(0, 2)
        .map((s) => s.toFixed(1))
        .join(', ')}s)`
    );
    const active = simulate('all', 'active', 300, 220);
    check(
      active.laps.length >= 2 &&
        !active.offTrack &&
        active.laps[1] < handsOff.laps[1] * 0.9,
      `active steering beats hands-off (${active.laps[1]?.toFixed(1)}s vs ${handsOff.laps[1]?.toFixed(1)}s)`
    );
    const halfCruise = simulate('all', 'handsOff', 150, 40);
    check(
      halfCruise.maxSpeed <= 155,
      `half cruise obeys the slider (${halfCruise.maxSpeed.toFixed(0)} max)`
    );
    const exited = simulate('all', 'exit', 300, 10);
    check(
      exited.exitTime !== null && exited.exitTime < 5,
      `deliberate outward steering exits the track (${exited.exitTime?.toFixed(1)}s)`
    );
  }
});

if (failed) process.exit(1);
console.log('All race track tests passed.');
