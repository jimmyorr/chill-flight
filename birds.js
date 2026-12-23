// --- BIRDS RUNTIME UPDATER (GLOBAL INSTANCED POOL) ---
// Animates all active chunk-resident and cross-chunk stray birds each frame
// using the allocation-free state machines in `birds-logic.js` and renders all
// species through a single global `InstancedMesh` pool (zero per-bird Object3D
// hierarchies in the scene graph and ~12-21 instanced draw calls total).
import * as THREE from 'three';
import {BASE_FLIGHT_SPEED, WATER_LEVEL} from './constants.js';
import {scene} from './scene.js';
import {camera} from './sky.js';
import {state} from './state.js';
import {hooks} from './hooks.js';
import {WIND_DIR_X, WIND_DIR_Z} from './terrain-gen.js';
import {BIRD_SPECIES, computeWingFlap, stepBirdState} from './birds-logic.js';
import {
  BIRD_RIG_LIST,
  birdVertexColorMat,
  getBirdRigIndex,
  writeBirdMatrices,
} from './bird-models.js';
import {
  birdChunks,
  getElevation,
  strayBirds,
  windUniforms,
} from './terrain-geometry.js';
import {drawnGroundHeight} from './terrain-chunks.js';
import {performanceMonitor} from './game-performance.js';
import {Achievements} from './achievements.js';
import {precipitation} from './weather-manager.js';
import {activePlaneType, planeGroup} from './airplane.js';
import {whaleSplash} from './particles.js';
import {playGooseStartle} from './sfx-events.js';

// Max squared distance from camera before stray migratory geese despawn (15 km)
const STRAY_MAX_DIST_SQ = 15000 * 15000;
// Max distance from camera at which diving seabirds emit water-splash particles
const SPLASH_VISIBLE_DIST_SQ = 900 * 900;
// Max distance from camera at which startled geese honk audibly
const GOOSE_AUDIO_DIST = 520;
const GOOSE_AUDIO_DIST_SQ = GOOSE_AUDIO_DIST * GOOSE_AUDIO_DIST;
// Chunk bounding radius around the player aircraft within which startle/wake
// checks run; chunks farther away skip per-bird threat math completely
const CHUNK_THREAT_RADIUS_SQ = 1150 * 1150;
// Birds nearer the camera than this probe the ground under them every 0.12 s,
// farther ones every FLOOR_FAR_INTERVAL s (birds-logic.js keeps them above it)
const FLOOR_NEAR_DIST_SQ = 1500 * 1500;
const FLOOR_FAR_INTERVAL = 0.6;
// Birds out of view and not near the plane take a step this often (in seconds,
// under stepBirdState's 0.1 s limit) instead of every frame, and aren't drawn
const UNSEEN_STEP = 0.08;
// Resident birds well out of view (this far past its edge) move even less
// often. Those steps are capped at 0.1 s too, so they live in slow motion
// till they're nearly in view. Migrating geese keep time with their flock.
const IDLE_STEP = 0.4;
const IDLE_MARGIN = 400;
// Initial instance capacity per species rig (doubles automatically on demand)
const INITIAL_RIG_CAPACITY = 128;

const birdInstancedGroup = new THREE.Group();
birdInstancedGroup.name = 'birdsInstanced';
birdInstancedGroup.matrixAutoUpdate = false;
// Birds are specks in the low-res water mirror but cost a draw call per rig
birdInstancedGroup.userData.skipWaterReflection = true;
scene.add(birdInstancedGroup);

function makePartInstancedMesh(geo, capacity) {
  const m = new THREE.InstancedMesh(geo, birdVertexColorMat, capacity);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false;
  m.castShadow = false;
  m.receiveShadow = false;
  m.matrixAutoUpdate = false;
  m.count = 0;
  m.visible = false;
  return m;
}

const _rigBuckets = BIRD_RIG_LIST.map((rig) => {
  const bodyMesh = makePartInstancedMesh(rig.bodyGeo, INITIAL_RIG_CAPACITY);
  const wingRMesh = makePartInstancedMesh(rig.wingRGeo, INITIAL_RIG_CAPACITY);
  const wingLMesh = makePartInstancedMesh(rig.wingLGeo, INITIAL_RIG_CAPACITY);
  birdInstancedGroup.add(bodyMesh, wingRMesh, wingLMesh);
  return {
    rig,
    capacity: INITIAL_RIG_CAPACITY,
    count: 0,
    bodyMesh,
    wingRMesh,
    wingLMesh,
  };
});

// For the loading screen's warm-up (hooks.warmUps): all bird buckets start
// hidden with count 0, so temporarily show a single instance by the plane to
// compile birdVertexColorMat's instanced vertex-color shader before flight.
const _warmMatrix = new THREE.Matrix4();
hooks.warmUps.push(async (at) => {
  const mesh = _rigBuckets[0]?.bodyMesh;
  if (!mesh) return null;
  const prevCount = mesh.count;
  const prevVisible = mesh.visible;
  _warmMatrix.makeTranslation(at.x, at.y, at.z);
  mesh.setMatrixAt(0, _warmMatrix);
  mesh.count = Math.max(1, prevCount);
  mesh.visible = true;
  mesh.instanceMatrix.clearUpdateRanges();
  mesh.instanceMatrix.addUpdateRange(0, 16);
  mesh.instanceMatrix.needsUpdate = true;
  return () => {
    mesh.count = prevCount;
    mesh.visible = prevVisible;
    mesh.instanceMatrix.needsUpdate = true;
  };
});

function growRigBucket(bucket) {
  const nextCap = bucket.capacity * 2;
  const usedFloats = bucket.count * 16;

  const nextBody = makePartInstancedMesh(bucket.rig.bodyGeo, nextCap);
  const nextWingR = makePartInstancedMesh(bucket.rig.wingRGeo, nextCap);
  const nextWingL = makePartInstancedMesh(bucket.rig.wingLGeo, nextCap);

  nextBody.instanceMatrix.array.set(
    bucket.bodyMesh.instanceMatrix.array.subarray(0, usedFloats)
  );
  nextWingR.instanceMatrix.array.set(
    bucket.wingRMesh.instanceMatrix.array.subarray(0, usedFloats)
  );
  nextWingL.instanceMatrix.array.set(
    bucket.wingLMesh.instanceMatrix.array.subarray(0, usedFloats)
  );

  birdInstancedGroup.remove(
    bucket.bodyMesh,
    bucket.wingRMesh,
    bucket.wingLMesh
  );
  bucket.bodyMesh.dispose();
  bucket.wingRMesh.dispose();
  bucket.wingLMesh.dispose();

  birdInstancedGroup.add(nextBody, nextWingR, nextWingL);
  bucket.bodyMesh = nextBody;
  bucket.wingRMesh = nextWingR;
  bucket.wingLMesh = nextWingL;
  bucket.capacity = nextCap;
}

const _lastPlanePos = new THREE.Vector3();
let _hasLastPlane = false;
const _fallbackFwd = new THREE.Vector3();
const _camRight = new THREE.Vector3(1, 0, 0);
const _camFwd = new THREE.Vector3(0, 0, -1);

const _aircraft = {
  active: false,
  x: 0,
  y: 0,
  z: 0,
  fx: 0,
  fy: 0,
  fz: -1,
  speed: 0,
  isJet: false,
};

const _env = {
  elapsed: 0,
  dayFactor: 1,
  rain: 0,
  windDirX: WIND_DIR_X,
  windDirZ: WIND_DIR_Z,
  windStrength: 1,
  waterLevel: WATER_LEVEL,
  getElev: getElevation,
  getGround: drawnGroundHeight, // for staying above the ground, asked often
  aircraft: _aircraft,
  checkAircraft: false,
  floorProbeInterval: 0.12,
};

const _pose = {
  x: 0,
  y: 0,
  z: 0,
  pitch: 0,
  yaw: 0,
  bank: 0,
  flap: 0,
  wingFold: 0,
  splash: false,
  flushed: false,
  gooseStartled: false,
  visible: true,
};

function updateAircraftSnapshot(delta) {
  const p = planeGroup.position;
  _aircraft.active = !state.isFreeCamera && !state.isCrashed;
  _aircraft.x = p.x;
  _aircraft.y = p.y;
  _aircraft.z = p.z;
  _aircraft.isJet = activePlaneType === 'jet';

  let vx = 0;
  let vy = 0;
  let vz = 0;
  let spd = 0;
  if (_hasLastPlane && delta > 1e-4) {
    const dx = p.x - _lastPlanePos.x;
    const dy = p.y - _lastPlanePos.y;
    const dz = p.z - _lastPlanePos.z;
    const dSq = dx * dx + dy * dy + dz * dz;
    // Ignore teleports (> 350 units in a single frame)
    if (dSq < 350 * 350) {
      vx = dx / delta;
      vy = dy / delta;
      vz = dz / delta;
      spd = Math.sqrt(dSq) / delta;
    }
  }
  _lastPlanePos.copy(p);
  _hasLastPlane = true;

  if (spd > 1.5) {
    _aircraft.fx = vx / spd;
    _aircraft.fy = vy / spd;
    _aircraft.fz = vz / spd;
    _aircraft.speed = spd;
  } else {
    _fallbackFwd.set(0, 0, -1).applyQuaternion(planeGroup.quaternion);
    _aircraft.fx = _fallbackFwd.x;
    _aircraft.fy = _fallbackFwd.y;
    _aircraft.fz = _fallbackFwd.z;
    _aircraft.speed =
      Math.abs(state.flightSpeedMultiplier || 0) * BASE_FLIGHT_SPEED * 60;
  }
}

const _birdDebugStats = {
  visible: 0,
  loaded: 0,
  drawCalls: 0,
};

export function getBirdDebugStats() {
  return _birdDebugStats;
}

// Geese police counts gaggles startled: geese startled within GAGGLE_GAP
// seconds of the last one are the same gaggle
const GAGGLE_GAP = 4;
let lastGooseAt = -Infinity;
function startledGoose(elapsed) {
  if (elapsed - lastGooseAt > GAGGLE_GAP) {
    Achievements.addProgress('geese_police');
  }
  lastGooseAt = elapsed;
}

export function updateBirds(delta, elapsed, camPos) {
  updateAircraftSnapshot(delta);

  _env.elapsed = elapsed;
  _env.dayFactor = state.dayFactor ?? 1;
  _env.rain = precipitation.rain || 0;
  _env.windStrength = windUniforms.uWindStrength.value;

  const propLod = performanceMonitor.getEffectiveLOD();
  const propLodSq = propLod * propLod;
  const chunkCullDistSq = (propLod + 950) * (propLod + 950);
  const objectsEnabled = Boolean(state._enableObjects);
  const camX = camPos.x;
  const camY = camPos.y;
  const camZ = camPos.z;
  _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
  // The view as a cone round the whole screen, a little wider for the turn the
  // camera may still make this frame. (VR sees wider: everything's in view)
  camera.getWorldDirection(_camFwd);
  const viewSlope = state.isVRPresenting
    ? Infinity
    : Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) *
        Math.hypot(1, camera.aspect) +
      0.2;

  for (let r = 0; r < _rigBuckets.length; r++) {
    _rigBuckets[r].count = 0;
  }

  let loadedCount = 0;
  for (const chunkGroup of birdChunks) {
    const birds = chunkGroup.userData.birds;
    if (!birds || birds.length === 0) continue;
    loadedCount += birds.length;

    const isStrayGroup = chunkGroup === strayBirds;
    const checkPos = chunkGroup.userData.worldPosition || chunkGroup.position;
    const cdx = checkPos.x - camX;
    const cdy = checkPos.y - camY;
    const cdz = checkPos.z - camZ;
    const chunkCamDistSq = cdx * cdx + cdy * cdy + cdz * cdz;

    // Non-stray chunks beyond prop LOD + chunk margin can skip all resident
    // non-goose birds immediately without iterating their state machines
    const chunkBeyondAllLocal =
      !isStrayGroup && chunkCamDistSq > chunkCullDistSq;

    // Spatial early-out for resident birds' aircraft proximity/wake checks
    let chunkNearPlane = isStrayGroup && _aircraft.active;
    if (!isStrayGroup && _aircraft.active) {
      const pdx = checkPos.x - _aircraft.x;
      const pdz = checkPos.z - _aircraft.z;
      chunkNearPlane = pdx * pdx + pdz * pdz < CHUNK_THREAT_RADIUS_SQ;
    }

    for (let i = 0; i < birds.length; i++) {
      const data = birds[i];
      const isMigratoryGoose = data.type === 'goose' && !data.homeRoost;

      if (!objectsEnabled) {
        data.visible = false;
        if (!isMigratoryGoose) continue;
      }

      if (chunkBeyondAllLocal && !isMigratoryGoose) {
        data.visible = false;
        continue;
      }

      // Migratory V-geese roam kilometers away from their spawn chunk before
      // it unloads, so test their live position rather than the spawn chunk's
      if (isMigratoryGoose) {
        if (_aircraft.active) {
          const gpx = data.x - _aircraft.x;
          const gpz = data.z - _aircraft.z;
          _env.checkAircraft = gpx * gpx + gpz * gpz < CHUNK_THREAT_RADIUS_SQ;
        } else {
          _env.checkAircraft = false;
        }
      } else {
        _env.checkAircraft = chunkNearPlane;
      }

      const bdx = data.x - camX;
      const bdy = data.y - camY;
      const bdz = data.z - camZ;
      const birdDistSq = bdx * bdx + bdy * bdy + bdz * bdz;

      const spec = BIRD_SPECIES[data.type] || BIRD_SPECIES.seagull;
      const maxDistSq = isMigratoryGoose
        ? propLodSq
        : Math.min(spec.drawDistSq, propLodSq);

      if (!isMigratoryGoose && birdDistSq > maxDistSq) {
        data.visible = false;
        continue;
      }

      const ahead = bdx * _camFwd.x + bdy * _camFwd.y + bdz * _camFwd.z;
      const viewRadius = ahead * viewSlope + 50;
      const inView =
        viewSlope === Infinity ||
        (viewRadius > 0 &&
          birdDistSq - ahead * ahead < viewRadius * viewRadius);
      const step = delta + (data.unseenTime || 0);
      const idleRadius = viewRadius + IDLE_MARGIN;
      const idle =
        hooks.perfTest?.oldWay !== 'birds' &&
        !inView &&
        !isMigratoryGoose &&
        (idleRadius < 0 ||
          birdDistSq - ahead * ahead > idleRadius * idleRadius);
      const wait = idle ? IDLE_STEP : UNSEEN_STEP;
      if (!inView && !_env.checkAircraft && step < wait) {
        data.unseenTime = step;
        data.visible = false;
        continue;
      }
      data.unseenTime = 0;

      // Near birds check the ground under them often (they'd be seen going
      // through a hill); far and unseen ones now and then
      _env.floorProbeInterval =
        inView && birdDistSq < FLOOR_NEAR_DIST_SQ ? 0.12 : FLOOR_FAR_INTERVAL;

      // Step behavioral state machine & trajectory
      stepBirdState(data, data.x, data.y, data.z, _env, step, _pose);

      data.x = _pose.x;
      data.y = _pose.y;
      data.z = _pose.z;

      const visibleNow =
        objectsEnabled && inView && _pose.visible && birdDistSq <= maxDistSq;
      data.visible = visibleNow;

      if (visibleNow) {
        const fold = _pose.wingFold || 0;
        const rigIdx =
          fold > 0.55
            ? getBirdRigIndex(data.type, data.variant, fold)
            : (data.rigIndex ?? getBirdRigIndex(data.type, data.variant));
        const bucket = _rigBuckets[rigIdx];
        if (bucket.count >= bucket.capacity) {
          growRigBucket(bucket);
        }
        const flap = _pose.flap ?? computeWingFlap(data, elapsed);
        const effScale = data.homeRoost
          ? (data.scale || 2.0) * (1 + 0.38 * (1 - fold))
          : data.scale || 3.5;
        writeBirdMatrices(
          bucket.bodyMesh.instanceMatrix.array,
          bucket.wingRMesh.instanceMatrix.array,
          bucket.wingLMesh.instanceMatrix.array,
          bucket.count,
          _pose.x,
          _pose.y,
          _pose.z,
          _pose.pitch,
          _pose.yaw,
          _pose.bank,
          flap,
          effScale,
          fold
        );
        bucket.count++;

        // Surface spray puff when seabirds plunge-fish or ducks flush off water
        if (_pose.splash && birdDistSq < SPLASH_VISIBLE_DIST_SQ) {
          whaleSplash(
            _pose.x,
            _pose.z,
            data.type === 'pelican' ? 0.36 : data.type === 'duck' ? 0.2 : 0.24
          );
        }
      }

      // Startled geese honk and count for 'geese_police' ('Startle a goose')
      if (_pose.gooseStartled && _aircraft.active) {
        startledGoose(elapsed);
        if (birdDistSq < GOOSE_AUDIO_DIST_SQ) {
          const dist = Math.sqrt(birdDistSq) || 1;
          const pan =
            ((_pose.x - camX) * _camRight.x +
              (_pose.y - camY) * _camRight.y +
              (_pose.z - camZ) * _camRight.z) /
            dist;
          playGooseStartle(dist / GOOSE_AUDIO_DIST, false, pan);
        }
      } else if (isMigratoryGoose && _aircraft.active) {
        const gdx = _pose.x - _aircraft.x;
        const gdy = _pose.y - _aircraft.y;
        const gdz = _pose.z - _aircraft.z;
        if (gdx * gdx + gdy * gdy + gdz * gdz < 625) startledGoose(elapsed);
      }
    }
  }

  birdInstancedGroup.visible = objectsEnabled;
  let visibleTotal = 0;
  let activeDrawCalls = 0;
  for (let r = 0; r < _rigBuckets.length; r++) {
    const b = _rigBuckets[r];
    const c = b.count;
    visibleTotal += c;
    const vis = objectsEnabled && c > 0;
    if (vis) activeDrawCalls += 3;
    b.bodyMesh.count = c;
    b.wingRMesh.count = c;
    b.wingLMesh.count = c;
    b.bodyMesh.visible = vis;
    b.wingRMesh.visible = vis;
    b.wingLMesh.visible = vis;
    if (vis) {
      const floatCount = c * 16;
      b.bodyMesh.instanceMatrix.clearUpdateRanges();
      b.bodyMesh.instanceMatrix.addUpdateRange(0, floatCount);
      b.bodyMesh.instanceMatrix.needsUpdate = true;

      b.wingRMesh.instanceMatrix.clearUpdateRanges();
      b.wingRMesh.instanceMatrix.addUpdateRange(0, floatCount);
      b.wingRMesh.instanceMatrix.needsUpdate = true;

      b.wingLMesh.instanceMatrix.clearUpdateRanges();
      b.wingLMesh.instanceMatrix.addUpdateRange(0, floatCount);
      b.wingLMesh.instanceMatrix.needsUpdate = true;
    }
  }
  _birdDebugStats.visible = visibleTotal;
  _birdDebugStats.loaded = loadedCount;
  _birdDebugStats.drawCalls = activeDrawCalls;

  // Prune stray geese once they fly more than 15 km from the camera
  const strays = strayBirds.userData.birds;
  for (let i = strays.length - 1; i >= 0; i--) {
    const sb = strays[i];
    const sdx = sb.x - camX;
    const sdy = sb.y - camY;
    const sdz = sb.z - camZ;
    if (sdx * sdx + sdy * sdy + sdz * sdz > STRAY_MAX_DIST_SQ) {
      strays.splice(i, 1);
    }
  }
}
