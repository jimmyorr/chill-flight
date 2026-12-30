// --- GOLF ---
// The day's three courses, on foot, with one thumb: drag sideways to aim, pull back
// and let go to swing. The further back, the further it goes; dots show where
// it would land in still air. golf-logic.js lays the holes out and moves the
// ball, golf-models.js has the models, and ride.js gets you on and off.
// The golf island (golf-island.js) has nine more, the same every day.
// ?golf=1 starts on the first tee (2 in the desert, 3 in the snow, 4 on the island), ?golf=0
// leaves it out.
import * as THREE from 'three';
import {state} from './state.js';
import {hooks} from './hooks.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {WATER_LEVEL, terrainUniforms} from './constants.js';
import {scene} from './scene.js';
import {camera, getCameraWorldPosition} from './sky.js';
import {planeGroup} from './airplane.js';
import {sampleGround} from './terrain-geometry.js';
import {isGroundDrawn} from './terrain-chunks.js';
import {forEachPropNear} from './breakables.js';
import {laySoftShadow, onTopOfSnow, softShadow} from './tire-tracks.js';
import {boatMat} from './boat-models.js';
import {
  CLUBS,
  GOLF,
  M,
  canPutt,
  clubFor,
  fromHole,
  fromLine,
  PAST,
  hit,
  pastFull,
  hitTree,
  holeHeight,
  lieAt,
  mownToCup,
  middleAt,
  newBall,
  outsideHole,
  reachOf,
  stepBall,
  toHole,
  tryShot,
} from './golf-logic.js';
import {
  WOODS,
  ballModel,
  clubHeadModel,
  clubStance,
  cupModel,
  flagModel,
  greenGridGeometry,
  holeModel,
  teeMarkers,
} from './golf-models.js';
import {
  GOLFER_LIMBS,
  fidget,
  golferBody,
  golferColor,
  golferHead,
  golferOutfit,
  golferParts,
  newPose,
  poseGolfer,
  react,
  swingBack,
  swingDown,
  swingThrough,
} from './golfer-models.js';
import {
  backToVehicle,
  behindCurtain,
  bringVehicle,
  canRide,
  changeRide,
  getOff,
  getOn,
  isFading,
  keepTouches,
  offerButton,
  pauseButton,
  pauseRide,
  setFov,
} from './ride.js';
import {tall} from './seat-view.js';
import {IMPERIAL, t} from './i18n.js';
import {inland} from './golf-island.js';
import {
  clubhouseModel,
  clubhousePlace,
  islandWorksModel,
} from './golf-island-models.js';
import {log} from './logger.js';
import {notificationHaptic, uiImpactHaptic} from './haptics.js';
import {throwUp} from './particles.js';
import {
  playApplause,
  playBallDrop,
  playBallLand,
  playPinHit,
  playChime,
  playGolfHit,
  playSplash,
} from './sfx-events.js';

const OFFER = 700;
const FORGET = 950;
const BIG = 1.35; // as the skiers are drawn
// Pixels: a dead spot, and a full swing's pull (or this share of the screen)
const PULL = {DEAD: 14, FULL: 320, SHARE: 0.44};
// Past a full swing: a bit more where it stays full, so you don't go over
// without meaning to, then how far on there is to pull
const BEYOND = {REST: 16, MORE: 56};
// Radians a pixel, looking round for a line and once you're pulling back
const TURN = {FREE: 0.0042, FINE: 0.0009};
// (`PAST`: how much longer the sweep is with Shift held, to go past full)
// Relaxed, steady keyboard meter: ~4.5s full sweep on shots, ~7s on putts
const KEYS = {
  TURN: 0.55,
  FINE: 0.12,
  CHARGE: 0.45, // (full in 2.2 s)
  PUTT_CHARGE: 0.36, // (2.8 s)
  PAST: 0.25,
};
// The swing (seconds): down to the ball, and on through
const DOWN = 0.17;
const THROUGH = 0.7;
// Once it's in: a beat to watch it drop, then the golfer sets off for the hole.
// How far beside it they stop, how near they needn't move, how fast they go
// (units a second) and for how long at most, and from how far off if they're
// out of sight
const COME = {
  BEAT: 0.9,
  BESIDE: 6.5,
  STAY: 7,
  PACE: 12,
  LONGEST: 2.4,
  FROM: 24,
};
const SEEN = 50; // They're in view as it drops if they're this near
// Seconds from when they're there: the name of the score, then the scorecard
const TELL = {NAME: 0.7, CARD: 2.4};
const FINISH = 0.5; // How long the camera stays to see it before it's off after the ball
const WALK = {FROM: 12, TIME: 1.5, STRIDE: 5.3}; // (units two steps cover)
// How far the camera is behind the ball, over it, and how far ahead it looks
const VIEW = {
  shot: {back: 27, up: 10.5, ahead: 60, rise: 4},
  putt: {back: 19, up: 9.5, ahead: 22, rise: 0},
  flight: {back: 44, up: 15},
};
// The way back from the green to the tee before you play a hole: seconds, how
// far short of the cup it starts and how high, and how high it goes between
const SHOW = {TIME: 3.6, SHORT: 85, UP: 34, OVER: 62};
const FOV = {WIDE: 48, TALL: 62};
const DOTS = 72; // (28 for the way it goes, 16 the ring, 28 its drift)
const RIBBON_MAX = 96;
// (brighter than white: the picture is toned down after)
const WHITE = new THREE.Color(1.9, 1.9, 1.9);
const GOLD = new THREE.Color(0xffd257);
const ORANGE = new THREE.Color(0xff6a1f); // (white's lost on snow)
const RIM = new THREE.Color(0x24303c);
const DUSK = new THREE.Color(0x3b5c86);
// What's thrown up off the ground or leaves
const SAND = new THREE.Color(0xe6cf98);
const SNOW = new THREE.Color(0xf4f8fd);
const TURF = new THREE.Color(0x5b8a3a);
const LEAF = new THREE.Color(0x4b8a3f);

const courses = ChillFlightLogic.golfCourses();
// Whether the ferry calls at the golf island (its landing's the pier, then)
const harbored = ChillFlightLogic.ferryCourse()?.landings.length === 3;
let course = courses[0]; // The one being played, and its hole
let hole = course?.holes[0];

// The ground under your feet: the hole as it's drawn, or the land beyond it
const _sample = {height: 0, slopeX: 0, slopeZ: 0};
const _at = {s: 0, c: 0};
function ground(x, z) {
  // (the sea round the island stops a ball at its top)
  if (hole.island && inland(x, z) < 1) return WATER_LEVEL;
  const out = outsideHole(hole, x, z);
  if (out < 22) {
    toHole(hole, x, z, _at);
    const y = holeHeight(hole, _at.s, _at.c);
    if (out < -20) return y;
    sampleGround(x, z, _sample);
    return Math.max(y, _sample.height);
  }
  sampleGround(x, z, _sample);
  return _sample.height;
}

// --- WHAT'S DRAWN ---
// What lies there all the time, once you've been near enough to see it:
// course -> {holes: [{hole, meshes, flag, grid, windYaw, top}], woods}
const laid = new Map();
let lay = null; // (the next hole of a course, or all of them)
let parts = null; // The golfer
let clubHeadGeos = null;
let ballMesh = null;
let dots = null;
let tracer = null;
let tracerPos = null;
let tracerCol = null;
let shadow = null;
let greenGridMat = null;
const around = new THREE.Sphere(new THREE.Vector3(), 60);
const _m = new THREE.Matrix4();
const _base = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _v = new THREE.Vector3();
const _look = new THREE.Vector3();
const _tDir = new THREE.Vector3();
const _tSide = new THREE.Vector3();
const _tCam = new THREE.Vector3();
const _none = new THREE.Matrix4().makeScale(0, 0, 0);

const _turn = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
function treeAt({x, y, z, size, turn}, share = 1) {
  _turn.setFromAxisAngle(UP, turn);
  return _m.compose(_v.set(x, y, z), _turn, _s.setScalar(size * share));
}
// Trees between you and the ball would hide it. In the air the camera goes
// over them; as you aim, the ones still in the way are left out till you've hit
// it. (Never one by the ball: it would vanish just as it's hit)
const BY_BALL = 26; // from its trunk
function eachInTheWay(from, fn) {
  const dx = ball.x - from.x;
  const dz = ball.z - from.z;
  const long = dx * dx + dz * dz || 1;
  for (const {mesh, list, CROWN, HIGH} of laid.get(course).woods) {
    list.forEach((tree, i) => {
      const t = ((tree.x - from.x) * dx + (tree.z - from.z) * dz) / long;
      const u = Math.max(0, Math.min(1, t));
      const off = Math.hypot(
        tree.x - from.x - dx * u,
        tree.z - from.z - dz * u
      );
      const near = off < CROWN * tree.size + 2;
      const byBall =
        Math.hypot(tree.x - ball.x, tree.z - ball.z) < BY_BALL && t > 0.5;
      fn(tree, near && !byBall, u, mesh, i, tree.y + HIGH * tree.size);
    });
  }
}
// How high `from` has to be to see over them, within reason
function overTrees(from) {
  let y = from.y;
  eachInTheWay(from, (tree, inTheWay, u, mesh, i, top) => {
    if (!inTheWay || u > 0.8) return;
    y = Math.max(y, (top + 4 - ball.y * u) / (1 - u));
  });
  return Math.min(y, from.y + 60);
}
function clearView() {
  const aiming = (mode === 'aim' && !scout) || mode === 'walk';
  eachInTheWay(camera.position, (tree, inTheWay, u, mesh, i) => {
    // (back once it's well behind)
    const hide = aiming
      ? inTheWay
      : tree.hidden &&
        Math.hypot(tree.x - camera.position.x, tree.z - camera.position.z) < 90;
    if (Boolean(hide) === Boolean(tree.hidden)) return;
    tree.hidden = Boolean(hide);
    mesh.setMatrixAt(i, treeAt(tree, hide ? 0 : 1));
    mesh.instanceMatrix.needsUpdate = true;
  });
}
function showWoods() {
  for (const {mesh, list} of laid.get(course).woods) {
    list.forEach((tree, i) => {
      if (!tree.hidden) return;
      tree.hidden = false;
      mesh.setMatrixAt(i, treeAt(tree));
      mesh.instanceMatrix.needsUpdate = true;
    });
  }
}

let dressedColor = null;
let dressedClub = null;
const _outfitColor = new THREE.Color();
function dressGolfer(livery, clubId = 'long') {
  if (!parts || (dressedColor === livery && dressedClub === clubId)) return;
  const outfit = golferOutfit(livery);
  if (dressedColor !== livery) {
    dressedColor = livery;
    const next = {
      body: golferBody(outfit),
      head: golferHead(outfit),
    };
    for (const key of ['body', 'head']) {
      parts[key].geometry.dispose();
      parts[key].geometry = next[key];
    }
  }
  if (dressedClub !== clubId && clubHeadGeos) {
    dressedClub = clubId;
    parts.clubHead.geometry = clubHeadGeos[clubId] ?? clubHeadGeos.long;
  }
  for (let i = 0; i < GOLFER_LIMBS; i++) {
    parts.limbs.setColorAt(i, _outfitColor.set(golferColor(i, outfit, clubId)));
  }
  if (parts.limbs.instanceColor) parts.limbs.instanceColor.needsUpdate = true;
}

if (courses.length && ChillFlightLogic.SHOW_OBJECTS !== false) {
  // (userData.rail: drawn once while loading, with the train: train.js)
  const add = (mesh, name) => {
    mesh.name = name;
    mesh.visible = false;
    mesh.userData.rail = true;
    scene.add(mesh);
    return mesh;
  };
  const still = (geo, name, x, y, z, yaw = 0) => {
    const mesh = add(new THREE.Mesh(geo, boatMat), name);
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    return mesh;
  };
  // Green-reading contour grid: subtle white grid + animated downhill slope beads
  // (alpha-preserving CustomBlending keeps anime ink outlines clean over the green)
  greenGridMat = new THREE.ShaderMaterial({
    uniforms: {uTime: {value: 0}, uLight: {value: 1}},
    vertexShader: `
      attribute vec2 aGrid;
      attribute vec2 aSlope;
      attribute float aMask;
      varying vec2 vGrid;
      varying vec2 vSlope;
      varying float vMask;
      void main() {
        vGrid = aGrid;
        vSlope = aSlope;
        vMask = aMask;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uLight;
      varying vec2 vGrid;
      varying vec2 vSlope;
      varying float vMask;
      void main() {
        if (vMask < 0.01) discard;
        vec2 f = fract(vGrid);
        vec2 d = min(f, 1.0 - f);
        float line = 1.0 - smoothstep(0.014, 0.036, min(d.x, d.y));
        // Gentle, slow shear-free downhill beads gliding calmly along grid lines
        vec2 off = fract(vGrid + 0.5) - 0.5;
        float sx = vSlope.x > 0.0 ? -1.0 : 1.0;
        float sy = vSlope.y > 0.0 ? -1.0 : 1.0;
        float bxPos = fract(vGrid.x - sx * uTime * 0.16) - 0.5;
        float byPos = fract(vGrid.y - sy * uTime * 0.16) - 0.5;
        float bx = (1.0 - smoothstep(0.036, 0.072, length(vec2(bxPos, off.y)))) *
          smoothstep(0.005, 0.024, abs(vSlope.x));
        float by = (1.0 - smoothstep(0.036, 0.072, length(vec2(off.x, byPos)))) *
          smoothstep(0.005, 0.024, abs(vSlope.y));
        float bead = max(bx, by);
        float mag = length(vSlope);
        float steep = smoothstep(0.014, 0.058, mag);
        vec3 cFlat = vec3(0.92, 0.98, 0.95);
        vec3 cMid = vec3(1.0, 0.87, 0.36);
        vec3 cSteep = vec3(1.0, 0.48, 0.3);
        vec3 beadCol = mix(
          mix(cFlat, cMid, smoothstep(0.0, 0.55, steep)),
          cSteep,
          smoothstep(0.45, 1.0, steep)
        );
        vec3 col = mix(vec3(0.92, 0.97, 0.95), beadCol, clamp(bead * 1.3, 0.0, 1.0));
        float alpha = (line * 0.17 + bead * 0.58) * vMask * uLight;
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  const [cupGeo, flagGeo, teeGeo] = [cupModel(), flagModel(), teeMarkers(11)];
  const layHole = (hole) => {
    const {cup, wind} = hole;
    toHole(hole, cup.x, cup.z, _at);
    const cupY = holeHeight(hole, _at.s, _at.c) + 0.12;
    const back = fromHole(hole, 5, 0);
    const backY = holeHeight(hole, 5, 0);
    const across = Math.atan2(hole.dx, hole.dz);
    const downwind = Math.atan2(-wind.z, wind.x);
    const land = still(holeModel(hole), 'golf-hole', hole.x, 0, hole.z);
    land.receiveShadow = true;
    land.userData.skipWaterReflection = true;
    const flag = still(flagGeo, 'golf-flag', cup.x, cupY, cup.z, downwind);
    const grid = add(
      new THREE.Mesh(greenGridGeometry(hole), greenGridMat),
      'golf-grid'
    );
    grid.position.set(hole.x, 0, hole.z);
    grid.updateMatrix();
    grid.matrixAutoUpdate = false;
    grid.renderOrder = 2;
    grid.userData.skipWaterReflection = true;
    const meshes = [
      land,
      still(cupGeo, 'golf-cup', cup.x, cupY, cup.z),
      flag,
      still(teeGeo, 'golf-tee', back.x, backY, back.z, across),
    ];
    return {hole, meshes, flag, grid, windYaw: downwind, top: cupY + 17};
  };

  // Its trees: all the holes' in one draw call for each kind
  const plant = ({holes, look}) => {
    const trees = holes.flatMap((hole) =>
      hole.trees.map((tree) => {
        toHole(hole, tree.x, tree.z, _at);
        const y =
          outsideHole(hole, tree.x, tree.z) < 12
            ? holeHeight(hole, _at.s, _at.c)
            : sampleGround(tree.x, tree.z, _sample).height;
        return Object.assign(tree, {y});
      })
    );
    return WOODS[look].map(({model, CROWN, HIGH}, kind) => {
      const list = trees.filter((tree) => tree.kind === kind);
      const mesh = add(
        new THREE.InstancedMesh(model(), boatMat, Math.max(1, list.length)),
        'golf-trees'
      );
      mesh.count = list.length;
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = true;
      mesh.userData.skipWaterReflection = true;
      list.forEach((tree, i) => mesh.setMatrixAt(i, treeAt(tree)));
      mesh.computeBoundingSphere();
      return {mesh, list, CROWN, HIGH};
    });
  };
  lay = (course, all) => {
    let it = laid.get(course);
    if (!it) {
      laid.set(course, (it = {holes: [], woods: [], built: []}));
      if (course.island) {
        const {x, y, z} = clubhousePlace();
        it.built = [clubhouseModel(), islandWorksModel(!harbored)].map(
          (geo) => {
            const mesh = still(geo, 'golf-clubhouse', x, y, z);
            mesh.castShadow = mesh.receiveShadow = true;
            return mesh;
          }
        );
      }
    }
    do {
      if (it.holes.length < course.holes.length) {
        it.holes.push(layHole(course.holes[it.holes.length]));
      } else if (!it.woods.length) it.woods = plant(course);
    } while (all && !it.woods.length);
  };
  // (the first now, so that everything's been drawn once while loading)
  lay(courses[0], true);

  const instances = (geo, name, count, mat = boatMat) => {
    const mesh = add(new THREE.InstancedMesh(geo, mat, count), name);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.matrixAutoUpdate = false;
    mesh.boundingSphere = around;
    mesh.userData.skipWaterReflection = true;
    for (let i = 0; i < count; i++) mesh.setMatrixAt(i, _none);
    return mesh;
  };
  clubHeadGeos = Object.fromEntries(
    CLUBS.map(({id}) => [id, clubHeadModel(id)])
  );
  const outfit = golferOutfit(state.planeColor);
  dressedColor = state.planeColor;
  dressedClub = 'long';
  parts = {
    ...Object.fromEntries(
      Object.entries(golferParts(outfit)).map(([name, [geo, count]]) => [
        name,
        instances(geo, `golfer-${name}`, count),
      ])
    ),
    clubHead: instances(clubHeadGeos.long, 'golfer-club', 1),
  };
  for (let i = 0; i < GOLFER_LIMBS; i++) {
    parts.limbs.setColorAt(i, _outfitColor.set(golferColor(i, outfit, 'long')));
  }
  // (bright whatever the light, so they can always be seen, and left out of
  // the depths that the anime style draws its ink lines from)
  const bright = new THREE.MeshBasicMaterial({
    vertexColors: true,
    fog: false,
    transparent: true,
    depthWrite: false,
  });
  ballMesh = instances(ballModel(), 'golf-ball', 2, bright.clone());
  dots = instances(ballModel(), 'golf-dots', DOTS, bright);
  for (let i = 0; i < DOTS; i++) dots.setColorAt(i, WHITE);
  ballMesh.setColorAt(0, RIM); // (a dark rim behind it)
  ballMesh.setColorAt(1, WHITE);
  ballMesh.frustumCulled = dots.frustumCulled = false;

  // Tapered airborne ball-flight tracer ribbon (standard MeshBasicMaterial,
  // alpha-preserving CustomBlending so anime ink outlines stay clean)
  const tGeo = new THREE.BufferGeometry();
  tracerPos = new Float32Array(RIBBON_MAX * 2 * 3);
  tracerCol = new Float32Array(RIBBON_MAX * 2 * 3);
  const tIdx = [];
  for (let i = 0; i < RIBBON_MAX - 1; i++) {
    const a = i * 2;
    tIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  tGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(tracerPos, 3).setUsage(THREE.DynamicDrawUsage)
  );
  tGeo.setAttribute(
    'color',
    new THREE.BufferAttribute(tracerCol, 3).setUsage(THREE.DynamicDrawUsage)
  );
  tGeo.setIndex(tIdx);
  tGeo.setDrawRange(0, 0);
  const tracerMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    fog: false,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  tracer = add(new THREE.Mesh(tGeo, tracerMat), 'golf-tracer');
  tracer.frustumCulled = false;
  tracer.renderOrder = 5;
  tracer.userData.skipWaterReflection = true;
  hooks.warmUps.push(async () => {
    tracer.geometry.setDrawRange(0, 6);
    return () => {
      tracer.geometry.setDrawRange(0, 0);
    };
  });

  shadow = softShadow();
  // (shadows lie on the grass, not on the land under it)
  onTopOfSnow((x, z) => {
    if (!on || outsideHole(hole, x, z) > 22) return 0;
    const y = ground(x, z);
    sampleGround(x, z, _sample);
    return y - _sample.height + 0.12;
  });
}
const mine = parts
  ? [...Object.values(parts), ballMesh, dots, tracer, shadow]
  : [];

// --- THE SCREEN ---
const offer = offerButton('golf', () => goGolfing(nearest));
const root = document.createElement('div');
root.id = 'golf';
root.hidden = true;
root.innerHTML = `
  <button type="button" class="photo-close"></button>
  <div class="golf-card" aria-live="polite"><b></b><span></span></div>
  <div class="golf-wind"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 21V4M6 10l6-6 6 6"></path></svg><span></span></div>
  <div class="golf-flag"><span></span></div>
  <div class="golf-target"><span></span></div>
  <div class="photo-hint" aria-live="polite"></div>
  <div class="golf-pull" hidden><u></u><i></i><em>⚑</em><b></b></div>
  <div class="golf-bar">
    <button type="button" class="golf-club"></button>
    <button type="button" class="golf-slopes" aria-pressed="false" hidden></button>
    <button type="button" class="golf-scout" aria-pressed="false"></button>
  </div>
  <div class="golf-result" hidden><b></b><em></em><span></span><table></table></div>
  <div class="ski-end" hidden>
    <button type="button" class="ski-again"></button>
    <button type="button" class="ski-back"></button>
  </div>
`;
document.body.appendChild(root);
keepTouches(root);
root.addEventListener('contextmenu', (e) => e.preventDefault());
const find = (s) => root.querySelector(s);
const closeBtn = find('.photo-close');
const cardTop = find('.golf-card b');
const cardLine = find('.golf-card span');
const windEl = find('.golf-wind');
const windArrow = find('.golf-wind svg');
const flagTag = find('.golf-flag');
const targetTag = find('.golf-target');
const hint = find('.photo-hint');
const pullEl = find('.golf-pull');
const pullKnob = find('.golf-pull i');
const pullText = find('.golf-pull b');
const pullFlag = find('.golf-pull em');
const barEl = find('.golf-bar');
const clubBtn = find('.golf-club');
const slopesBtn = find('.golf-slopes');
const scoutBtn = find('.golf-scout');
const resultEl = find('.golf-result');
const resultTop = find('.golf-result b');
const resultHow = find('.golf-result em');
const resultLine = find('.golf-result span');
const resultTable = find('.golf-result table');
const end = find('.ski-end');
const againBtn = find('.ski-again');
const backBtn = find('.ski-back');
const pause = pauseButton(root);

let hintTimer = 0;
function say(text, ms = 5200) {
  hint.textContent = text;
  hint.classList.add('show');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => hint.classList.remove('show'), ms);
}

// Short distances want a decimal
function length(units) {
  const m = units / M;
  if (IMPERIAL) {
    return m < 15
      ? `${Math.round(m * 3.281)} ft`
      : `${Math.round(m * 1.094)} yd`;
  }
  return m < 10 ? `${m.toFixed(1)} m` : `${Math.round(m)} m`;
}
const clubName = (id) =>
  ({
    driver: () => t('Driver'),
    long: () => t('Long iron'),
    short: () => t('Short iron'),
    wedge: () => t('Wedge'),
    putter: () => t('Putter'),
  })[id]();
const lieName = (lie) =>
  ({
    tee: () => t('Tee'),
    fairway: () => t('Fairway'),
    rough: () => t('Rough'),
    out: () => t('Rough'),
    sand: () => t('Sand'),
    ice: () => t('Ice'),
    green: () => t('Green'),
  })[lie]();
function resultName(strokes, par) {
  if (strokes === 1) return t('Hole in one!');
  const over = strokes - par;
  if (over <= -2) return t('Eagle!');
  if (over === -1) return t('Birdie!');
  if (over === 0) return t('Par!');
  if (over === 1) return t('Bogey');
  return t('In the hole!');
}

// What was special about how it went in, whatever the score, if anything was
const LONG_PUTT = 8 * M;
const struckFrom = {far: 0, lie: '', rang: false};
function howItWentIn() {
  const {far, rang} = struckFrom;
  if (rang) return t('In off the pin!');
  if (CLUBS[club].putts) {
    return far < LONG_PUTT ? '' : t('Long putt: {far}!', {far: length(far)});
  }
  if (shots === 1) return ''; // (that's a hole in one)
  if (struckFrom.lie === 'sand') return t('In from the sand!');
  return far < 40 * M
    ? t('Chip-in: {far}!', {far: length(far)})
    : t('Holed out: {far}!', {far: length(far)});
}

// --- THE ROUND ---
// Shots taken on each hole so far, on each course
const rounds = new Map(courses.map((c) => [c, []]));
let scores = [];
const sum = (list) => list.reduce((a, b) => a + b, 0);
// Over or under par on the holes played so far: +2, −1 or ±0
function toPar() {
  const over = sum(scores.map((n, i) => n - course.holes[i].par));
  return over > 0 ? `+${over}` : over ? `−${-over}` : '±0';
}

// The island's the same every day, so its bests are kept for good
const kept = (c = course) => (c.island ? '_island' : '');
const todays = (best, c = course) =>
  Boolean(best && (c.island || best.seed === seed));
// The fewest shots for a round on each of this day's courses, by its look:
// {seed, shots (the meadow's), desert, snow}
const BEST_KEY = 'chill_flight_golf';
const seed = ChillFlightLogic.WORLD_SEED;
const bestName = (c = course) => (c.look === 'meadow' ? 'shots' : c.look);
function bests(c = course) {
  try {
    const best = JSON.parse(localStorage.getItem(BEST_KEY + kept(c)));
    if (todays(best, c)) return best;
  } catch {
    // (nothing kept, or storage unavailable)
  }
  return {seed};
}
const bestRound = (c = course) => bests(c)[bestName(c)] || null;
function keepRound(shots) {
  try {
    const best = {...bests(), [bestName()]: shots};
    localStorage.setItem(BEST_KEY + kept(), JSON.stringify(best));
  } catch {
    // (storage unavailable)
  }
}

// Closest to the pin: how near the flag (units) the best tee shot of the day
// came to rest on each course's par 3, by its look: {seed, meadow, ...}
const PIN_KEY = 'chill_flight_golf_pin';
function pins() {
  try {
    const best = JSON.parse(localStorage.getItem(PIN_KEY + kept()));
    if (todays(best)) return best;
  } catch {
    // (nothing kept, or storage unavailable)
  }
  return {seed};
}
// (the island has two par 3s, each with its own)
const pinName = () =>
  course.island ? `hole${course.holes.indexOf(hole) + 1}` : course.look;
const bestPin = () => pins()[pinName()];
const bestIs = (shots, c = course) =>
  c.island ? t('Best: {shots}', {shots}) : t('Best today: {shots}', {shots});
const forPin = () => hole.par === 3 && shots === 1;
// One that stopped `far` units off: what to say of it, next to the best
function countPin(far) {
  const best = bestPin();
  if (best !== undefined && far >= best) {
    return bestIs(length(best));
  }
  try {
    localStorage.setItem(
      PIN_KEY + kept(),
      JSON.stringify({...pins(), [pinName()]: far})
    );
  } catch {
    // (storage unavailable)
  }
  // (the first has nothing to beat)
  if (best === undefined) return '';
  return course.island ? t('Closest yet!') : t('Closest today!');
}

// What you've done so far, hole by hole
function fillCard() {
  const {holes} = course;
  const pars = holes.map((h) => h.par);
  const row = (name, cells, total) => {
    const tr = document.createElement('tr');
    const head = document.createElement('th');
    head.textContent = name;
    tr.append(head);
    for (const text of [...cells, total]) {
      const td = document.createElement('td');
      td.textContent = text;
      tr.append(td);
    }
    return tr;
  };
  resultTable.replaceChildren(
    row(
      t('Hole'),
      holes.map((_, i) => i + 1),
      t('Total')
    ),
    row(t('Par'), pars, sum(pars)),
    row(
      t('Shots'),
      holes.map((_, i) => scores[i] ?? '·'),
      `${sum(scores)} (${toPar()})`
    )
  );
}

// --- THE GAME ---
let on = false;
let ball = null;
// 'aim' (yours to hit), 'swing' (the club on its way), 'fly' (watching it),
// 'walk' (up to it) and 'done'. 'show' comes first, back down the hole
let mode = 'aim';
let toTell = ''; // What to say once you're on the tee
let clock = 0; // Seconds in this mode
let time = 0;
let shots = 0;
let club = 0;
let lie = 'tee';
let toGo = 0;
let yaw = 0; // The way you're aiming
let power = 0;
let past = 0; // How far past full (0 to 1), once power's 1
let toldOfPast = false;
let scout = false; // Safe overhead inspection & aim mode
let showSlopes = false; // Temporary green contour toggle (off by default)
let scoutPan = 0; // Forward/back pan offset while scouting (units)
let toldOfScout = false;
const scoutTarget = {x: 0, z: 0, dist: 0};
let struck = null; // {far, yaw} of the shot being played
let spot = null; // Where it was hit from
let landed = false;
let restedAt = 0; // When it stopped
let quiet = false; // (while it's hurried on)
let toldOfHurry = false;
let clubUp = 0; // How far back the club is (0 to 1), eased
let leafRustleAt = -10;
const stand = {x: 0, z: 0, yaw: 0}; // The golfer's place
const eye = {at: new THREE.Vector3(), to: new THREE.Vector3(), ready: false};
const trail = [];
let trailOwed = 0;
const ribbonPts = [];
let ribbonFade = 0;

function clearRibbon() {
  ribbonPts.length = 0;
  ribbonFade = 0;
  if (tracer) tracer.geometry.setDrawRange(0, 0);
}

function toMode(next) {
  mode = next;
  clock = 0;
  if (next !== 'aim') {
    scout = false;
    scoutPan = 0;
  }
  if (next === 'done' || next === 'show' || next === 'walk') showSlopes = false;
}

function aimWell() {
  const {cup} = hole;
  lie = lieAt(hole, ball.x, ball.z);
  toGo = Math.hypot(cup.x - ball.x, cup.z - ball.z);
  club = clubFor(lie, toGo, lie === 'fairway' && mownToCup(hole, ball));
  yaw = Math.atan2(cup.x - ball.x, cup.z - ball.z);
  const reach = reachOf(CLUBS[club], lie, toGo);
  if (!CLUBS[club].putts && toGo > reach * 1.15) {
    // Round the bend: for the middle of the fairway, that far on
    const {s} = toHole(hole, ball.x, ball.z, _at);
    const on = fromHole(hole, s + reach, middleAt(hole, s + reach));
    yaw = Math.atan2(on.x - ball.x, on.z - ball.z);
  }
  power = 0;
  finger = null;
  charge = 0;
  scout = false;
  scoutPan = 0;
  showSlopes = false;
}

const gone = () => Math.hypot(ball.x - spot.x, ball.z - spot.z);
function tellCard() {
  cardTop.textContent = t('Hole {hole} · Par {par} · Shot {shot}', {
    hole: course.holes.indexOf(hole) + 1,
    par: hole.par,
    shot: mode === 'swing' || mode === 'fly' ? shots : shots + 1,
  });
  if (scores.length) cardTop.textContent += ` · ${toPar()}`;
  // (how far it's gone, while it's on its way)
  cardLine.textContent =
    mode === 'fly' ? length(gone()) : `${lieName(lie)} · ⚑ ${length(toGo)}`;
  // (the island's holes have names, up while you're flown over them)
  if (mode === 'show' && hole.name) cardLine.textContent = t(hole.name);
  const c = CLUBS[club];
  clubBtn.textContent = `${clubName(c.id)} · ${length(reachOf(c, lie, toGo))}`;
}

// On the next tee, or the first once they've all been played
function teeOff() {
  const {holes} = course;
  scores = rounds.get(course);
  if (scores.length >= holes.length) scores.length = 0;
  hole = holes[scores.length];
  ball = newBall(hole.x, ground(hole.x, hole.z) + 0.12, hole.z);
  shots = 0;
  trail.length = 0;
  clearRibbon();
  end.hidden = resultEl.hidden = true;
  aimWell();
  toMode('show');
  clubUp = 0;
  eye.ready = false;
  tellCard();
}

// On the tee, whether you've been shown the hole or couldn't wait
function toTee() {
  if (clock < SHOW.TIME) eye.ready = false;
  toMode('aim');
  hint.classList.remove('show');
  const pin = hole.par === 3 ? bestPin() : undefined;
  // (who's been here before knows how to swing: here's what to beat)
  if (pin !== undefined) {
    say(`⚑ ${bestIs(length(pin))}`);
  } else if (toTell) say(toTell, 8000);
  toTell = '';
}

// As far as this much of a full swing would send it
const farOf = (p) => reachOf(CLUBS[club], lie, toGo) * p;
const pastNow = () => (power < 1 || CLUBS[club].putts ? 0 : past);

// How far past full you've pulled (0 to 1)
function goPast(share) {
  const was = pastNow();
  past = THREE.MathUtils.clamp(share, 0, 1);
  if (was || !pastNow()) return;
  uiImpactHaptic('LIGHT');
  if (toldOfPast) return;
  toldOfPast = true;
  say(t('Past full goes farther, but may drift.'), 5200);
}

function swing() {
  const luck = Math.random() * 2 - 1;
  struck = {...pastFull(farOf(power), pastNow(), luck), yaw, power};
  struck.far = Math.max(2, struck.far);
  spot = {x: ball.x, y: ball.y, z: ball.z};
  landed = false;
  power = 0;
  scout = false;
  hint.classList.remove('show');
  toMode('swing');
}

// Off what it lies on or comes down on: sand, snow, or bits of turf
function throwGround(where, hard, dx, dz) {
  if (where === 'water' || where === 'ice' || hard < 0.12) return;
  const beyond =
    where === 'out' && (course.look === 'desert' || course.look === 'snow');
  const loose = where === 'sand' || beyond;
  if (where === 'green') hard *= 0.4;
  throwUp(
    ball.x,
    ball.y,
    ball.z,
    !loose ? TURF : where === 'out' && course.look === 'snow' ? SNOW : SAND,
    Math.round((loose ? 26 : 11) * hard) + 2,
    loose ? 1.1 : 0.55,
    (loose ? 22 : 17) * (0.45 + 0.55 * hard),
    dx,
    dz,
    loose
  );
}

function strike() {
  const c = CLUBS[club];
  Object.assign(struckFrom, {
    far: Math.hypot(hole.cup.x - ball.x, hole.cup.z - ball.z),
    lie,
    rang: false,
  });
  hit(ball, c, struck.far, struck.yaw, struck.drift, hole);
  shots++;
  trail.length = 0;
  clearRibbon();
  if (!c.putts) {
    ribbonFade = 1;
    ribbonPts.push({x: ball.x, y: ball.y + 0.3, z: ball.z});
  }
  // (off a tee there's nothing to dig up)
  if (!c.putts && lie !== 'tee') {
    throwGround(lie, struck.power, Math.sin(struck.yaw), Math.cos(struck.yaw));
  }
  playGolfHit(
    c.putts ? 'putt' : lie === 'sand' ? 'sand' : 'shot',
    struck.power
  );
  uiImpactHaptic(c.putts ? 'LIGHT' : 'MEDIUM');
  toMode('fly');
  tellCard();
}

// Over to the hole once it's in, beside the flag where you'll see how they
// take it: from where they stood, or from nearer if that's out of sight
const come = {x: 0, z: 0, time: 0, yaw: 0, far: 0};
function comeOver() {
  const {cup} = hole;
  const x = cup.x + Math.cos(stand.yaw) * COME.BESIDE;
  const z = cup.z - Math.sin(stand.yaw) * COME.BESIDE;
  let [dx, dz] = [x - stand.x, z - stand.z];
  const far = Math.hypot(dx, dz);
  const from = far < COME.STAY ? 0 : far < SEEN ? far : COME.FROM;
  [dx, dz] = from ? [dx / far, dz / far] : [0, 0];
  if (from) Object.assign(stand, {x, z});
  const time = COME.BEAT + Math.min(COME.LONGEST, from / COME.PACE);
  Object.assign(come, {x: dx, z: dz, far: from, time});
  come.yaw = Math.atan2(dx, dz) + Math.PI / 2;
}

function finish() {
  toMode('done');
  comeOver();
  told = 0;
  playBallDrop();
  notificationHaptic('SUCCESS');
  toGo = 0;
  if (forPin()) countPin(0);
  scores.push(shots);
  const over = scores.length >= course.holes.length;
  resultTop.textContent = resultName(shots, hole.par);
  const how = howItWentIn();
  resultHow.textContent = how;
  resultHow.hidden = !how;
  resultLine.textContent = '';
  if (over) {
    const round = sum(scores);
    const best = bestRound();
    if (!best || round < best) keepRound(round);
    // (the first round of the day has nothing to beat)
    resultLine.textContent =
      best && round < best
        ? course.island
          ? t('Your best round yet!')
          : t('Your best round today!')
        : bestIs(best ?? round);
  }
  resultLine.hidden = !over;
  fillCard();
  againBtn.textContent = over ? t('Play again') : t('Next hole');
}

// The good news a piece at a time: applause, the name of the score, and the
// scorecard with what's next. A tap brings it all up
let told = 0;
function tellResult(all = false) {
  if (told < 1 && (all || clock > COME.BEAT * 0.6)) {
    told = 1;
    playApplause(shots <= hole.par || !resultHow.hidden ? 1 : 0.6);
  }
  if (told < 2 && (all || clock > come.time + TELL.NAME)) {
    told = 2;
    playChime();
    resultEl.classList.remove('card');
    resultEl.hidden = false;
  }
  if (told < 3 && (all || clock > come.time + TELL.CARD)) {
    told = 3;
    resultEl.classList.add('card');
    end.hidden = false;
  }
}
const canTell = () => mode === 'done' && told < 3 && clock > 0.4;

// How far that one went, and what it's come to rest on, or on the green how
// far from the flag
function sayHowFar() {
  const where = lieAt(hole, ball.x, ball.z);
  if (CLUBS[club].putts || where === 'out' || where === 'water') return;
  if (where !== 'green') {
    say(`${length(gone())} · ${lieName(where)}`, 2600);
    return;
  }
  const left = Math.hypot(hole.cup.x - ball.x, hole.cup.z - ball.z);
  const pin = forPin() ? countPin(left) : '';
  say(`⚑ ${length(left)}${pin && ` · ${pin}`}`, pin ? 4200 : 2600);
}

// Over to where it lies, for the next one
function walkUp() {
  const where = lieAt(hole, ball.x, ball.z);
  if (where === 'out' || where === 'water') {
    Object.assign(ball, newBall(spot.x, spot.y, spot.z));
    say(
      where === 'out'
        ? t('Out of bounds. Have another go from the same place.')
        : t('In the water. Have another go from the same place.')
    );
  }
  aimWell();
  trail.length = 0;
  clearRibbon();
  toMode('walk');
  tellCard();
}

// No need to watch it roll once it's down (or a putt that's on its way): a tap
// takes you to where it ends up
const canHurry = () =>
  mode === 'fly' && (landed || (CLUBS[club].putts && clock > 0.4));
function hurryOn() {
  quiet = true;
  for (let i = 0; i < 1800 && ball.moving && !ball.holed; i++) moveBall(1 / 60);
  quiet = false;
  restedAt = 0;
  if (ball.holed) {
    finish();
    return;
  }
  sayHowFar();
  walkUp();
  toMode('aim');
}

function seedScoutTarget() {
  scoutPan = 0;
  if (CLUBS[club].putts) {
    scoutTarget.x = (ball.x + hole.cup.x) * 0.5;
    scoutTarget.z = (ball.z + hole.cup.z) * 0.5;
    scoutTarget.dist = toGo;
    return;
  }
  const maxFar = Math.max(1, farOf(1));
  const preview = toGo < maxFar ? Math.max(0.35, toGo / maxFar) : 1;
  const dist = farOf(preview);
  scoutTarget.x = ball.x + Math.sin(yaw) * dist;
  scoutTarget.z = ball.z + Math.cos(yaw) * dist;
  scoutTarget.dist = dist;
}

function panScout(deltaUnits) {
  if (!scout) return;
  if (CLUBS[club].putts) {
    const lim = Math.max(12, toGo * 0.55);
    scoutPan = THREE.MathUtils.clamp(scoutPan + deltaUnits, -lim, lim);
    return;
  }
  const fromBall = Math.hypot(scoutTarget.x - ball.x, scoutTarget.z - ball.z);
  const toCup = Math.hypot(
    hole.cup.x - scoutTarget.x,
    hole.cup.z - scoutTarget.z
  );
  scoutPan = THREE.MathUtils.clamp(
    scoutPan + deltaUnits,
    -fromBall * 0.75,
    toCup
  );
}

function toggleScout(force) {
  if (mode !== 'aim' || power > 0.03) return;
  const next = typeof force === 'boolean' ? force : !scout;
  if (next === scout) return;
  uiImpactHaptic('LIGHT');
  scout = next;
  scoutPan = 0;
  if (scout) {
    seedScoutTarget();
    if (!toldOfScout) {
      toldOfScout = true;
      say(
        t(
          'Drag sideways to aim, up or down to look ahead. Tap Scout to return.'
        ),
        5400
      );
    }
  }
}

function toggleSlopes() {
  if (mode !== 'aim' || power > 0.03) return;
  uiImpactHaptic('LIGHT');
  showSlopes = !showSlopes;
}

function nextClub() {
  if (mode !== 'aim') return;
  uiImpactHaptic('LIGHT');
  // (the putter only on the green or by it)
  const count = canPutt(lie, toGo) ? CLUBS.length : CLUBS.length - 1;
  club = (club + 1) % count;
  if (scout) seedScoutTarget();
  tellCard();
}
clubBtn.addEventListener('click', nextClub);
slopesBtn.addEventListener('click', toggleSlopes);
scoutBtn.addEventListener('click', () => toggleScout());

// --- THE THUMB AND THE KEYS ---
let finger = null;
let charge = 0; // Seconds the key has been held
const pullOf = () =>
  Math.min(PULL.FULL, Math.max(120, window.innerHeight * PULL.SHARE));

root.addEventListener('pointerdown', (e) => {
  if (e.target !== root || finger) return;
  // (no need to wait for them to walk up)
  if (mode === 'walk') toMode('aim');
  if (mode === 'show') toTee();
  if (canTell()) tellResult(true);
  if (canHurry()) {
    hurryOn();
    return;
  }
  if (mode !== 'aim') return;
  finger = {id: e.pointerId, x: e.clientX, y: e.clientY, y0: e.clientY};
  finger.x0 = e.clientX;
  root.setPointerCapture?.(e.pointerId);
});
root.addEventListener('pointermove', (e) => {
  if (e.pointerId !== finger?.id || mode !== 'aim') return;
  if (scout) {
    // Safe inspection mode: aim sideways, pan up/down toward the green, never swing
    yaw -= (e.clientX - finger.x) * TURN.FREE;
    const scale = CLUBS[club].putts ? 0.25 : 1.4;
    panScout((finger.y - e.clientY) * scale);
    finger.x = e.clientX;
    finger.y = e.clientY;
    power = 0;
    return;
  }
  const down = e.clientY - finger.y0;
  // (pushing up first only moves the start)
  if (down < 0) finger.y0 = e.clientY;
  const pulled = down - PULL.DEAD;
  power = THREE.MathUtils.clamp(pulled / pullOf(), 0, 1);
  goPast((pulled - pullOf() - BEYOND.REST) / BEYOND.MORE);
  yaw -=
    (e.clientX - finger.x) *
    THREE.MathUtils.lerp(TURN.FREE, TURN.FINE, Math.min(1, power * 12));
  finger.x = e.clientX;
  finger.y = e.clientY;
});
const letGo = (e) => {
  if (e.pointerId !== finger?.id) return;
  finger = null;
  if (!scout && mode === 'aim' && e.type === 'pointerup' && power > 0.03) {
    swing();
  }
  power = 0;
};
root.addEventListener('pointerup', letGo);
root.addEventListener('pointercancel', letGo);

const held = new Set();
const key = (...codes) => codes.some((c) => held.has(c));
const CHARGERS = ['Space', 'ArrowDown', 'KeyS'];
window.addEventListener(
  'keydown',
  (e) => {
    if (!on || state.isPaused || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Tab') return;
    const onButton = e.target?.closest?.('#golf button');
    if (onButton && (e.key === 'Enter' || e.key === ' ')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.key === 'Escape') {
      if (scout) toggleScout(false);
      else pauseRide();
      return;
    }
    if (e.code === 'KeyC') nextClub();
    if (e.code === 'KeyG') toggleSlopes();
    if (e.code === 'KeyV') toggleScout();
    if ((e.code === 'ArrowUp' || e.code === 'KeyW') && !scout) {
      toggleScout(true);
    }
    if (scout && (e.code === 'Space' || e.code === 'Enter')) {
      toggleScout(false);
      return;
    }
    if (!scout && CHARGERS.includes(e.code)) {
      if (canHurry()) {
        hurryOn();
        return;
      }
      if (canTell()) tellResult(true);
      if (mode === 'walk') toMode('aim');
      charge = 0;
    }
    if (mode === 'show') toTee();
    held.add(e.code);
  },
  {capture: true}
);
window.addEventListener(
  'keyup',
  (e) => {
    if (!on) return;
    const swung = held.delete(e.code) && CHARGERS.includes(e.code);
    if (state.isPaused) return;
    e.stopImmediatePropagation();
    if (!scout && swung && !finger && mode === 'aim' && power > 0.03) swing();
  },
  {capture: true}
);
window.addEventListener('blur', () => {
  held.clear();
  if (!finger) power = 0;
});

function readKeys(delta) {
  if (finger) return;
  if (scout) {
    const turn = KEYS.TURN * delta;
    if (key('ArrowLeft', 'KeyA')) yaw += turn;
    if (key('ArrowRight', 'KeyD')) yaw -= turn;
    const panRate = CLUBS[club].putts ? 48 : 260;
    if (key('ArrowUp', 'KeyW')) panScout(delta * panRate);
    if (key('ArrowDown', 'KeyS')) panScout(-delta * panRate);
    power = 0;
    return;
  }
  const charging = key(...CHARGERS);
  const turn = (charging ? KEYS.FINE : KEYS.TURN) * delta;
  if (key('ArrowLeft', 'KeyA')) yaw += turn;
  if (key('ArrowRight', 'KeyD')) yaw -= turn;
  if (!charging) {
    power = 0;
    return;
  }
  // Steady, unhurried linear sweep up to full and back down (never speeds up mid-bar)
  const rate = CLUBS[club].putts ? KEYS.PUTT_CHARGE : KEYS.CHARGE;
  charge += delta * rate;
  const top = 1 + (key('ShiftLeft', 'ShiftRight') ? KEYS.PAST : 0);
  const swept = top - Math.abs(top - (charge % (2 * top)));
  power = Math.min(1, swept);
  goPast((swept - 1) / KEYS.PAST);
}

// --- ON AND OFF ---
const landReady = () => {
  if (!on || !isGroundDrawn(hole.x, hole.z)) return !on;
  const {cup} = hole;
  return (
    isGroundDrawn((hole.x + cup.x) / 2, (hole.z + cup.z) / 2) &&
    isGroundDrawn(cup.x, cup.z)
  );
};

function label() {
  backBtn.textContent = t('Back to flying');
  closeBtn.textContent = '✕';
  closeBtn.title = t('Back to flying');
  closeBtn.setAttribute('aria-label', t('Back to flying'));
  clubBtn.title = t('Change club');
  slopesBtn.textContent = t('Slopes');
  slopesBtn.title = t('Slopes');
  scoutBtn.textContent = t('Scout');
  scoutBtn.title = t('Scout');
  windEl.lastChild.textContent = IMPERIAL
    ? `${Math.round(hole.wind.speed * 2.237)} mph`
    : `${Math.round(hole.wind.speed)} m/s`;
  pause.name();
}

/** On to the next tee of a course (one of golfCourses). */
export function goGolfing(to = courses[0], offFerry = false) {
  if (!parts || !(offFerry || canRide(false))) return;
  offer.show(false);
  uiImpactHaptic('LIGHT');
  behindCurtain(() => {
    if (offFerry) changeRide();
    if (!canRide(false)) return;
    on = true;
    course = to;
    lay(course, true);
    getOn({kind: 'golf', camera: golfAlong, stepOff}, leftIt);
    label();
    teeOff();
    for (const mesh of mine) mesh.visible = true;
    root.hidden = false;
    held.clear();
    toTell = t('Drag sideways to aim. Pull back and let go to swing.');
    say(t('Tap to skip'), 4200);
    log.info('[Golf] On the tee');
  }, landReady);
}

// Off the ferry at the harbor (ferry-ride.js)
const islandCourse = courses.find((c) => c.island);
if (islandCourse) hooks.golfIsland = () => goGolfing(islandCourse, true);

function leftIt() {
  on = false;
  scout = false;
  showSlopes = false;
  finger = null;
  held.clear();
  clearRibbon();
  for (const mesh of mine) mesh.visible = false;
  root.hidden = true;
  showWoods();
  log.info('[Golf] Clubs away');
}

function stepOff() {
  if (!on) return;
  behindCurtain(() => {
    if (!on) return;
    const {x, z} = ball;
    getOff();
    backToVehicle({x, y: ground(x, z) + 170, z, yaw: yaw + Math.PI});
  });
}
closeBtn.addEventListener('click', stepOff);
backBtn.addEventListener('click', stepOff);
againBtn.addEventListener('click', () => {
  uiImpactHaptic('LIGHT');
  behindCurtain(() => {
    if (on) teeOff();
  }, landReady);
});

const startAt = Number(ChillFlightLogic.urlParams?.get('golf'));
const startHere = startAt === 4 ? islandCourse : courses[startAt - 1];
let asked = false;
let nearest = courses[0]; // (the course the button's for)
const _cam = new THREE.Vector3();
/** Draws the holes in reach, and shows or hides the offer; called
 *  once per frame while flying. */
export function updateGolf() {
  if (!parts) return;
  if (greenGridMat) {
    greenGridMat.uniforms.uTime.value = time;
    greenGridMat.uniforms.uLight.value =
      0.42 + 0.58 * (state.sunLightFactor ?? 1);
  }
  const eyeAt = getCameraWorldPosition(_cam);
  const reach = terrainUniforms.uRenderRadius.value;
  for (const c of courses) {
    const near = (margin) =>
      c.holes.some((h) => fromLine(h, eyeAt.x, eyeAt.z) < reach + margin);
    // (laid a piece at a time, before it comes in sight)
    if (!laid.get(c)?.woods.length && near(1500)) lay(c, false);
    if (!laid.has(c)) continue;
    let any = false;
    const {holes, woods, built} = laid.get(c);
    for (const {hole: h, meshes, flag, grid, windYaw} of holes) {
      const far = fromLine(h, eyeAt.x, eyeAt.z);
      const seen = state._enableObjects && far < reach;
      for (const mesh of meshes) mesh.visible = seen;
      any ||= seen;
      const active = on && h === hole;
      // (the flag's taken out for a short putt)
      if (active && CLUBS[club].putts && toGo < 9 * M) {
        flag.visible = false;
      } else if (seen && active && flag.visible) {
        const spd = h.wind.speed;
        flag.rotation.y =
          windYaw +
          Math.sin(time * (3.2 + spd * 0.55)) *
            (0.045 + Math.min(0.16, spd * 0.018));
        // (and shakes when the ball's hit the pole)
        const since = time - shaken.at;
        const shake = since < 2.5 ? shaken.hard * Math.exp(-since * 2.4) : 0;
        flag.rotation.x = shake * Math.sin(since * 25);
        flag.rotation.z = shake * Math.sin(since * 21 + 1);
        flag.updateMatrix();
      }
      if (grid) {
        grid.visible =
          seen &&
          active &&
          mode !== 'done' &&
          mode !== 'show' &&
          (showSlopes || scout);
      }
    }
    for (const {mesh} of woods) mesh.visible = any && mesh.count > 0;
    for (const mesh of built) mesh.visible = any;
  }
  if (on) return;
  const can = canRide(false);
  if (startHere && can && !asked) {
    asked = true;
    goGolfing(startHere);
  }
  const {x, z} = planeGroup.position;
  // (from anywhere along a hole, not only by the first tee)
  let away = Infinity;
  for (const c of courses) {
    for (const h of c.holes) {
      const far = fromLine(h, x, z);
      if (far >= away) continue;
      away = far;
      nearest = c;
    }
  }
  offer.show(
    can && !isFading() && away < (offer.near ? FORGET : OFFER),
    t('Golf'),
    away
  );
}

// --- EACH FRAME ---
// Trunks bounce solidly; leafy canopies slow the ball as it rustles through
function hitThings(delta) {
  if (Math.hypot(ball.vx, ball.vz) < 4) return;
  const onTreeHit = (res, burst = 10) => {
    if (res === 'trunk') {
      if (!quiet) playBallLand('tree', 0.85);
    } else if (res === 'leaves' && !quiet && time - leafRustleAt > 0.22) {
      leafRustleAt = time;
      playBallLand('rough', 0.4);
      const pace = Math.hypot(ball.vx, ball.vz) || 1;
      throwUp(
        ball.x,
        ball.y,
        ball.z,
        course.look === 'snow' ? SNOW : LEAF,
        burst,
        0.7,
        16,
        ball.vx / pace,
        ball.vz / pace,
        true
      );
    }
  };
  forEachPropNear(ball.x, ball.z, 12, (px, pz, r, base, top) => {
    const lowTop = base + (top - base) * 0.35;
    const trunkR = Math.min(r * 0.22, 2.8);
    const crownR = Math.min(r * 0.65, 14);
    onTreeHit(
      hitTree(ball, px, pz, base, lowTop, top, trunkR, crownR, delta),
      8
    );
  });
  for (const {x, z, y, size, kind} of hole.trees) {
    if (Math.abs(x - ball.x) > 22 || Math.abs(z - ball.z) > 22) continue;
    const {HIGH, CROWN, LOW} = WOODS[course.look][kind];
    const lowTop = y + LOW * size;
    const highTop = y + HIGH * size;
    const trunkR = Math.min(2.6, Math.max(1.4, size * 1.65));
    const crownR = CROWN * size;
    onTreeHit(
      hitTree(ball, x, z, y, lowTop, highTop, trunkR, crownR, delta),
      10
    );
  }
}

const shaken = {at: -9, hard: 0}; // The flag, when the ball last hit it
function hitFlag() {
  const hard = Math.min(1, ball.rang / 90);
  struckFrom.rang = true;
  Object.assign(shaken, {at: time, hard: 0.03 + 0.06 * hard});
  if (quiet) return;
  playPinHit(0.4 + 0.6 * hard);
  uiImpactHaptic('MEDIUM');
  if (!ball.holed) say(t('Hit the pin!'), 2200);
}

function moveBall(delta) {
  // Beyond the hole, the land isn't level with what's under it
  stepBall(ball, hole, ground, delta);
  if (ball.rang) hitFlag();
  hitThings(delta);
  if (ball.bounced > 2 && !quiet) {
    const how = lieAt(hole, ball.x, ball.z);
    if (how === 'water') {
      playSplash(0.5);
      // (drops thrown up round it)
      for (let k = 0; k < 14; k++) {
        const [a, r] = [k * 2.4, 0.6 + (k % 4) * 0.7];
        const [x, z] = [ball.x + Math.cos(a) * r, ball.z + Math.sin(a) * r];
        trail.push({x, y: ball.y + 0.5 + ((k * 7) % 5) * 0.7, z, age: 0});
      }
      while (trail.length > DOTS) trail.shift();
    } else {
      const hard = Math.min(1, ball.bounced / 60);
      playBallLand(how, hard);
      const pace = Math.hypot(ball.vx, ball.vz) || 1;
      if (!CLUBS[club].putts) {
        throwGround(how, hard, ball.vx / pace, ball.vz / pace);
      }
    }
    if (!landed) {
      landed = true;
      if (!CLUBS[club].putts) uiImpactHaptic('LIGHT');
      if (!toldOfHurry && !CLUBS[club].putts) say(t('Tap to go to the ball'));
      toldOfHurry = true;
    }
  }
  trailOwed += delta;
  if (ball.air && trailOwed > 0.05) {
    trailOwed = 0;
    trail.push({x: ball.x, y: ball.y, z: ball.z, age: 0});
    if (trail.length > DOTS) trail.shift();
  }
  if (!CLUBS[club].putts && ball.air) {
    const prev = ribbonPts[ribbonPts.length - 1];
    const dist = prev
      ? Math.hypot(ball.x - prev.x, ball.y + 0.3 - prev.y, ball.z - prev.z)
      : Infinity;
    if (dist >= 2.2) {
      ribbonPts.push({x: ball.x, y: ball.y + 0.3, z: ball.z});
      if (ribbonPts.length > RIBBON_MAX) ribbonPts.shift();
    }
  }
}

const place = (mesh, i, x, y, z, size) =>
  mesh.setMatrixAt(i, _m.makeScale(size, size, size).setPosition(x, y, z));
// As big as `at least` this share of how far off it is, so it can be seen
const bigEnough = (x, y, z, size, share) =>
  Math.max(size, camera.position.distanceTo(_v.set(x, y, z)) * share);

let shown = 0;
const putDot = (x, y, z, size, share, color = WHITE) => {
  // (by night it's the white that shows)
  const bright = course.look === 'snow' && (state.sunLightFactor ?? 1) > 0.4;
  if (color === WHITE && bright) color = DUSK;
  if (shown < DOTS) {
    dots.setColorAt(shown, color);
    place(dots, shown++, x, y, z, bigEnough(x, y, z, size, share));
  }
};
// Where this pull would send it, or the way you're facing before you pull
function drawAim() {
  const c = CLUBS[club];
  const showScoutArc = scout && !c.putts;
  if (power <= 0.03 && !showScoutArc) {
    const reach = Math.min(c.putts ? toGo : 90, 90);
    for (let d = 6; d < reach; d += Math.max(4, reach / 14)) {
      const x = ball.x + Math.sin(yaw) * d;
      const z = ball.z + Math.cos(yaw) * d;
      putDot(x, ground(x, z) + 0.35, z, 0.08, 0.0022);
    }
    if (scout && c.putts) {
      scoutTarget.x = (ball.x + hole.cup.x) * 0.5;
      scoutTarget.z = (ball.z + hole.cup.z) * 0.5;
    }
    return;
  }
  const maxFar = Math.max(1, farOf(1));
  const usePower =
    power > 0.03 ? power : toGo < maxFar ? Math.max(0.35, toGo / maxFar) : 1;
  const over = pastNow();
  const {far} = pastFull(farOf(usePower), over);
  // (a dot every so often, with some kept for the ring)
  let next = 0;
  const every = c.putts ? Math.max(1.5, far / 40) : Math.max(5, far / 24);
  let gone = 0;
  let px = ball.x;
  let pz = ball.z;
  const last = tryShot(ball, hole, ground, c, far, yaw, 0.55, (x, y, z) => {
    gone += Math.hypot(x - px, z - pz);
    px = x;
    pz = z;
    if (gone < next) return;
    next = gone + every;
    if (shown < DOTS - 44) putDot(x, y + 0.3, z, 0.09, 0.0024);
  });
  if (showScoutArc) {
    scoutTarget.x = last.x;
    scoutTarget.z = last.z;
    scoutTarget.dist = Math.hypot(last.x - ball.x, last.z - ball.z);
  }
  if (c.putts) return;
  // (past full it's as wide as the ball may drift)
  const r = Math.max(4, far * 0.03);
  const wide = Math.max(r, far * PAST.DRIFT * over);
  for (let k = 0; k < 16; k++) {
    const on = Math.cos((k / 16) * Math.PI * 2) * r;
    const side = Math.sin((k / 16) * Math.PI * 2) * wide;
    const x = last.x + Math.sin(yaw) * on + Math.cos(yaw) * side;
    const z = last.z + Math.cos(yaw) * on - Math.sin(yaw) * side;
    putDot(x, ground(x, z) + 0.5, z, 0.12, 0.003, over ? ORANGE : GOLD);
  }
  if (!over) return;
  // How far to either side it may bend
  for (const luck of [-1, 1]) {
    const {drift} = pastFull(farOf(usePower), over, luck);
    let on = 0;
    let due = 0.25;
    const dot = (x, y, z) => {
      on = Math.hypot(x - ball.x, z - ball.z) / far;
      if (on < due) return;
      due += 0.06;
      putDot(x, y + 0.3, z, 0.09, 0.0024, ORANGE);
    };
    tryShot(ball, hole, ground, c, far, yaw, 1, dot, drift);
  }
}

function updateTracer(delta) {
  if (!tracer) return;
  const flying = mode === 'fly' && !CLUBS[club].putts;
  if (flying && ball.air) {
    ribbonFade = 1;
  } else if (ribbonFade > 0) {
    ribbonFade = Math.max(0, ribbonFade - delta * (flying ? 0.85 : 4));
  }
  const count = ribbonPts.length + (flying && ball.air ? 1 : 0);
  if (count < 2 || ribbonFade <= 0.01) {
    tracer.geometry.setDrawRange(0, 0);
    return;
  }
  const n = Math.min(RIBBON_MAX, count);
  const start = count - n;
  const ptAt = (idx) => {
    const raw = start + idx;
    if (raw < ribbonPts.length) return ribbonPts[raw];
    return {x: ball.x, y: ball.y + 0.3, z: ball.z};
  };
  const snowy = course.look === 'snow';
  for (let i = 0; i < n; i++) {
    const p = ptAt(i);
    const p0 = ptAt(Math.max(0, i - 1));
    const p1 = ptAt(Math.min(n - 1, i + 1));
    _tDir.set(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z);
    if (_tDir.lengthSq() < 1e-6) _tDir.set(0, 1, 0);
    else _tDir.normalize();
    _tCam.set(
      camera.position.x - p.x,
      camera.position.y - p.y,
      camera.position.z - p.z
    );
    const dist = _tCam.length();
    _tSide.crossVectors(_tDir, _tCam);
    if (_tSide.lengthSq() < 1e-6) _tSide.set(1, 0, 0);
    else _tSide.normalize();
    const u = i / (n - 1);
    const w =
      Math.max(0.24, Math.min(1.85, dist * 0.0046)) * u * (1.18 - 0.36 * u);
    const vIdx = i * 6;
    tracerPos[vIdx] = p.x + _tSide.x * w;
    tracerPos[vIdx + 1] = p.y + _tSide.y * w;
    tracerPos[vIdx + 2] = p.z + _tSide.z * w;
    tracerPos[vIdx + 3] = p.x - _tSide.x * w;
    tracerPos[vIdx + 4] = p.y - _tSide.y * w;
    tracerPos[vIdx + 5] = p.z - _tSide.z * w;
    const r = snowy ? 1.0 : 1.0 + 0.55 * u;
    const g = snowy ? 0.45 + 0.45 * u : 0.86 + 0.65 * u;
    const b = snowy ? 0.14 + 0.22 * u : 0.35 + 1.15 * u;
    tracerCol[vIdx] = tracerCol[vIdx + 3] = r;
    tracerCol[vIdx + 1] = tracerCol[vIdx + 4] = g;
    tracerCol[vIdx + 2] = tracerCol[vIdx + 5] = b;
  }
  tracer.geometry.attributes.position.needsUpdate = true;
  tracer.geometry.attributes.color.needsUpdate = true;
  tracer.geometry.setDrawRange(0, (n - 1) * 6);
  tracer.material.opacity = 0.78 * ribbonFade;
}

function drawBall(delta) {
  const sink = mode === 'done' ? -Math.min(1.2, clock * clock * 9) : GOLF.BALL;
  const flying = mode === 'fly' && !CLUBS[club].putts;
  const share = flying ? 0.0082 : 0.0052;
  const size = bigEnough(ball.x, ball.y, ball.z, 0.2, share);
  const y = ball.y + (mode === 'done' ? sink : size);
  const drawn = mode === 'done' && clock > 0.45 ? 0 : size;
  place(ballMesh, 0, ball.x, y, ball.z, drawn * 1.35);
  place(ballMesh, 1, ball.x, y, ball.z, drawn);
  // (seen through leaves and over a rise while you follow it)
  ballMesh.material.depthTest = !flying;
  ballMesh.instanceMatrix.needsUpdate = true;
  ballMesh.setColorAt(1, course.look === 'snow' ? ORANGE : WHITE);
  ballMesh.instanceColor.needsUpdate = true;
  shown = 0;
  if (mode === 'aim' && !state.isPaused) drawAim();
  for (const p of trail) {
    p.age += delta;
    const left = 1 - p.age / 2;
    if (left > 0) putDot(p.x, p.y, p.z, 0.12 * left, 0.0045 * left);
  }
  for (let i = shown; i < DOTS; i++) dots.setMatrixAt(i, _none);
  dots.instanceMatrix.needsUpdate = dots.instanceColor.needsUpdate = true;
  updateTracer(delta);
}

const pose = newPose();
function drawGolfer(delta) {
  const clubId = CLUBS[club].id;
  dressGolfer(state.planeColor, clubId);
  const putting = Boolean(CLUBS[club].putts);
  // (even a short one goes back a little way)
  const want = mode === 'aim' ? (power > 0 ? 0.14 + 0.86 * power : 0) : 0;
  pose.walk = pose.stride = 0;
  pose.club = clubId;
  const upright = mode === 'walk' || mode === 'done' ? 1 : 0;
  const head = pose.look;
  if (mode === 'aim' || mode === 'walk' || mode === 'show') {
    react(pose, 0, 0);
    clubUp += (want - clubUp) * (1 - Math.exp(-delta * 16));
    swingBack(pose, clubUp, putting);
    pose.look = 0;
    if (!power && mode === 'aim') fidget(pose, clock, putting);
    pose.look = head + (pose.look - head) * (1 - Math.exp(-delta * 9));
  } else if (mode === 'swing') {
    swingDown(pose, clubUp, Math.min(1, clock / DOWN), putting);
    pose.look = head * Math.exp(-delta * 20);
  } else if (mode === 'done') {
    // Out of the follow-through and upright, to take it in
    const settle = 1 - Math.exp(-delta * 6);
    for (const joint of ['swing', 'hinge', 'hips', 'chest', 'heel', 'rise']) {
      pose[joint] -= pose[joint] * settle;
    }
    pose.look = 0.45;
    // (arms up for a good one, whatever the score)
    const over = resultHow.hidden ? shots - hole.par : -1;
    react(pose, Math.max(0, clock - come.time), over);
    pose.look = head + (pose.look - head) * (1 - Math.exp(-delta * 7));
    clubUp = 0;
  } else {
    const u = Math.min(1, clock / THROUGH);
    swingThrough(pose, struck?.power ?? 0, u, putting);
    // (the head stays down till it's well away)
    if (u > 0.2) pose.look += (1 - pose.look) * (1 - Math.exp(-delta * 5));
    clubUp = 0;
  }

  // Where they are: by the ball, or on their way there
  const stance = clubStance(clubId) * BIG;
  if (mode !== 'fly' && mode !== 'done') {
    stand.yaw = yaw;
    stand.x = ball.x + Math.cos(yaw) * stance;
    stand.z = ball.z - Math.sin(yaw) * stance;
  }
  let facing = stand.yaw;
  let {x, z} = stand;
  if (mode === 'walk') {
    const u = Math.min(1, clock / WALK.TIME);
    const left = (1 - u) * WALK.FROM;
    x -= Math.sin(yaw) * left;
    z -= Math.cos(yaw) * left;
    pose.walk = (-left / WALK.STRIDE) * Math.PI * 2;
    pose.stride = Math.min(1, (1 - u) * 5);
    // Facing the way they walk, then round to the ball
    facing += (Math.PI / 2) * THREE.MathUtils.smoothstep(left, 0, 4);
  }
  if (mode === 'done') {
    const u = THREE.MathUtils.clamp(
      (clock - COME.BEAT) / (come.time - COME.BEAT || 1),
      0,
      1
    );
    const left = come.far * (1 - THREE.MathUtils.smoothstep(u, 0, 1));
    x -= come.x * left;
    z -= come.z * left;
    pose.walk = (-left / WALK.STRIDE) * Math.PI * 2;
    pose.stride = come.far ? Math.min(1, u * 5, (1 - u) * 5) : 0;
    // Then half round to you
    const here = THREE.MathUtils.smoothstep(clock - come.time, -0.2, 0.4);
    const turn = Math.atan2(
      Math.sin(come.yaw - stand.yaw),
      Math.cos(come.yaw - stand.yaw)
    );
    const off = THREE.MathUtils.smoothstep(clock - COME.BEAT, -0.3, 0.15);
    facing += come.far ? turn * off * (1 - here) : 0;
    facing -= 0.95 * here;
  }
  pose.stand += (upright - pose.stand) * (1 - Math.exp(-delta * 9));
  if (mode === 'walk' && clock < 0.05) pose.stand = 1;
  const y = ground(x, z);
  pose.ballDy = mode === 'fly' || mode === 'done' ? 0 : (ball.y - y) / BIG;
  // (x towards the green, z towards the ball: to the right of that)
  _base.makeRotationY(facing - Math.PI / 2);
  _base.scale(_s.setScalar(BIG)).setPosition(x, y, z);
  poseGolfer(parts, _base, pose);
  for (const mesh of Object.values(parts)) {
    mesh.instanceMatrix.needsUpdate = true;
  }
  around.center.set(x, y, z);
  const {sunX, sunY, sunZ} = state;
  const flat = Math.hypot(sunX, sunZ) || 1;
  const long = 1.9 + 2.1 * Math.min(2.6, flat / Math.max(0.05, sunY));
  laySoftShadow(
    shadow,
    x - (sunX / flat) * (long - 1.6),
    z - (sunZ / flat) * (long - 1.6),
    sunX / flat,
    sunZ / flat,
    long,
    1.9,
    0.6 * (0.35 + 0.65 * (state.sunLightFactor ?? 1))
  );
}

// From the green back to the tee, over the middle of the hole, watching the
// flag, and into the view you play from (`from` and `to` as they come)
const _along = new THREE.Vector3();
function backDownTheHole(from, to) {
  const {smoothstep, smootherstep, lerp} = THREE.MathUtils;
  const u = smoothstep(clock / SHOW.TIME, 0, 1);
  const {cup} = hole;
  const cupY = laid.get(course).holes[course.holes.indexOf(hole)].top - 17;
  const s = (hole.length - SHOW.SHORT) * (1 - u);
  const at = fromHole(hole, s, middleAt(hole, s));
  const over = SHOW.UP + SHOW.OVER * Math.sin(Math.PI * u) ** 2;
  _along.set(at.x, lerp(cupY, ball.y, u) + over, at.z);
  const home = smootherstep(u, 0.6, 1);
  from.lerpVectors(_along, from, home);
  to.lerpVectors(_along.set(cup.x, cupY + 6, cup.z), to, home);
}

function lookOn(delta) {
  const putting = Boolean(CLUBS[club].putts);
  const watching = mode === 'fly' && !putting && clock > FINISH;
  const v = putting ? VIEW.putt : VIEW.shot;
  const way = mode === 'fly' || mode === 'swing' ? struck.yaw : yaw;
  const sin = Math.sin(way);
  const cos = Math.cos(way);
  if (mode === 'done' && clock < COME.BEAT && eye.ready) {
    // Still, while it drops
    _v.copy(eye.at);
    _look.set(ball.x, ball.y + 1, ball.z);
  } else if (mode === 'done') {
    // Slowly round the flag
    const a = yaw + Math.PI + clock * 0.12;
    _v.set(ball.x + Math.sin(a) * 34, ball.y + 13, ball.z + Math.cos(a) * 34);
    // (lower on a phone, clear of the scorecard)
    _look.set(ball.x, ball.y + (tall() ? 9 : 5), ball.z);
  } else if (mode === 'aim' && scout) {
    if (putting) {
      // Overhead green-reading vantage with optional forward/back pan along the putt
      const fx = scoutTarget.x + sin * scoutPan;
      const fz = scoutTarget.z + cos * scoutPan;
      const fy = ground(fx, fz);
      const span = Math.max(24, Math.min(54, toGo * 0.65 + 22));
      _v.set(fx - sin * span * 0.85, fy + span * 1.1, fz - cos * span * 0.85);
      _look.set(fx, fy + 0.5, fz);
    } else {
      // High 3/4 overhead scout camera: starts over the gold landing ring,
      // pans forward straight along the hole to the green/flag or back toward ball
      let fx = scoutTarget.x;
      let fz = scoutTarget.z;
      let dirX = sin;
      let dirZ = cos;
      if (scoutPan > 0) {
        const dx = hole.cup.x - scoutTarget.x;
        const dz = hole.cup.z - scoutTarget.z;
        const d = Math.hypot(dx, dz) || 1;
        const step = Math.min(scoutPan, d);
        fx += (dx / d) * step;
        fz += (dz / d) * step;
        const blend = Math.min(1, step / Math.max(80, d));
        dirX = THREE.MathUtils.lerp(sin, dx / d, blend * 0.75);
        dirZ = THREE.MathUtils.lerp(cos, dz / d, blend * 0.75);
        const dl = Math.hypot(dirX, dirZ) || 1;
        dirX /= dl;
        dirZ /= dl;
      } else if (scoutPan < 0) {
        const dx = scoutTarget.x - ball.x;
        const dz = scoutTarget.z - ball.z;
        const d = Math.hypot(dx, dz) || 1;
        const step = Math.min(-scoutPan, d * 0.75);
        fx -= (dx / d) * step;
        fz -= (dz / d) * step;
      }
      const fy = ground(fx, fz);
      _v.set(fx - dirX * 128, fy + 78, fz - dirZ * 128);
      _look.set(fx + dirX * 48, fy + 2, fz + dirZ * 48);
    }
  } else if (watching) {
    const {back, up} = VIEW.flight;
    _v.set(ball.x - sin * back, ball.y + up, ball.z - cos * back);
    _v.y = overTrees(_v);
    _look.set(ball.x + sin * 16, ball.y - 1, ball.z + cos * 16);
  } else {
    // (further back for a long putt, to see the cup)
    const more = putting ? Math.min(16, toGo * 0.12) : 0;
    const ahead = putting ? Math.min(toGo * 0.5, 40) + 4 : v.ahead;
    const at = mode === 'fly' ? spot : ball;
    _v.set(
      at.x - sin * (v.back + more),
      at.y + v.up + more * 0.45,
      at.z - cos * (v.back + more)
    );
    _look.set(at.x + sin * ahead, at.y + v.rise, at.z + cos * ahead);
  }
  if (mode === 'show') {
    backDownTheHole(_v, _look);
    eye.ready = false;
  }
  _v.y = Math.max(_v.y, ground(_v.x, _v.z) + 5);
  if (!eye.ready) {
    eye.at.copy(_v);
    eye.to.copy(_look);
    eye.ready = true;
  }
  // It lets the ball get away a little at first
  const quick =
    mode === 'aim' && (finger || held.size)
      ? 18
      : mode === 'aim' && scout
        ? 5.5
        : watching
          ? 1.4 + Math.min(4, (clock - FINISH) * 3)
          : mode === 'fly'
            ? 4
            : mode === 'done'
              ? 0.4 + THREE.MathUtils.clamp(clock - COME.BEAT, 0, 2)
              : 3.4;
  const ease = 1 - Math.exp(-delta * quick);
  eye.at.lerp(_v, ease);
  // (up over the trees sooner than it follows)
  if (watching && _v.y > eye.at.y) {
    eye.at.y += (_v.y - eye.at.y) * (1 - Math.exp(-delta * 7));
  }
  eye.to.lerp(_look, 1 - Math.exp(-delta * (watching ? 7 : quick)));
  eye.at.y = Math.max(eye.at.y, ground(eye.at.x, eye.at.z) + 4);
  camera.position.copy(eye.at);
  camera.up.set(0, 1, 0);
  camera.lookAt(eye.to);
  camera.updateMatrixWorld();
  clearView();
  setFov(tall() ? FOV.TALL : FOV.WIDE);
}

// The tag over the flag, the wind's arrow, and what's under your thumb
function showScreen() {
  const {cup, wind} = hole;
  _v.set(cup.x, ball.y, cup.z);
  _v.y = laid.get(course).holes[course.holes.indexOf(hole)].top;
  const far = camera.position.distanceTo(_v);
  _v.project(camera);
  const see = far > 90 && Math.abs(_v.x) < 0.95 && Math.abs(_v.y) < 0.95;
  // (its depth runs the other way round: whether it's behind is asked so)
  camera.getWorldDirection(_look);
  const ahead =
    _look.x * (cup.x - camera.position.x) +
    _look.z * (cup.z - camera.position.z);
  flagTag.classList.toggle('show', see && ahead > 0 && mode !== 'done');
  if (see) {
    const x = ((_v.x + 1) / 2) * window.innerWidth;
    const y = ((1 - _v.y) / 2) * window.innerHeight;
    flagTag.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    const left = Math.hypot(cup.x - ball.x, cup.z - ball.z);
    const text = `⚑ ${length(left)}`;
    if (flagTag.firstChild.textContent !== text) {
      flagTag.firstChild.textContent = text;
    }
  }
  const showTarget = mode === 'aim' && scout && !CLUBS[club].putts;
  if (showTarget) {
    const ty = ground(scoutTarget.x, scoutTarget.z) + 4.5;
    _v.set(scoutTarget.x, ty, scoutTarget.z);
    const tAhead =
      _look.x * (scoutTarget.x - camera.position.x) +
      _look.z * (scoutTarget.z - camera.position.z);
    _v.project(camera);
    const onScreen =
      tAhead > 0 && Math.abs(_v.x) < 0.94 && Math.abs(_v.y) < 0.92;
    targetTag.classList.toggle('show', onScreen);
    if (onScreen) {
      const tx = ((_v.x + 1) / 2) * window.innerWidth;
      const tpy = ((1 - _v.y) / 2) * window.innerHeight;
      targetTag.style.transform = `translate(${tx.toFixed(1)}px, ${tpy.toFixed(1)}px)`;
      const tText = length(scoutTarget.dist || farOf(1));
      if (targetTag.firstChild.textContent !== tText) {
        targetTag.firstChild.textContent = tText;
      }
    }
  } else {
    targetTag.classList.remove('show');
  }
  const facing = Math.atan2(_look.x, _look.z);
  const blows = facing - Math.atan2(wind.x, wind.z);
  windArrow.style.transform = `rotate(${blows.toFixed(3)}rad)`;
  cardTop.parentNode.hidden = mode === 'done';
  windEl.hidden = Boolean(CLUBS[club].putts) || mode === 'done';
  barEl.hidden = mode !== 'aim';
  barEl.classList.toggle('away', power > 0);
  const nearGreen =
    Boolean(CLUBS[club].putts) || lie === 'green' || toGo < 35 * M;
  slopesBtn.hidden = !nearGreen;
  slopesBtn.classList.toggle('active', showSlopes);
  slopesBtn.setAttribute('aria-pressed', showSlopes ? 'true' : 'false');
  scoutBtn.classList.toggle('active', scout);
  scoutBtn.setAttribute('aria-pressed', scout ? 'true' : 'false');
  pullEl.hidden = mode !== 'aim' || power <= 0;
  if (pullEl.hidden) return;
  const full = pullOf();
  // Keep the meter off the ball itself (with the keys, stand it to the right;
  // with a drag near the ball, sidestep so the ball never looks like a target dot)
  let x = finger
    ? finger.x0
    : Math.min(window.innerWidth - 130, window.innerWidth / 2 + 84);
  const y = finger ? finger.y0 + PULL.DEAD : window.innerHeight * 0.6;
  _v.set(ball.x, ball.y, ball.z).project(camera);
  if (_v.z < 1) {
    const ballX = ((_v.x + 1) / 2) * window.innerWidth;
    const ballY = ((1 - _v.y) / 2) * window.innerHeight;
    if (Math.abs(x - ballX) < 34 && ballY >= y - 20 && ballY <= y + full + 20) {
      const right = ballX + 56;
      x = right < window.innerWidth - 90 ? right : ballX - 56;
    }
  }
  pullEl.style.transform = `translate(${x}px, ${y}px)`;
  pullEl.style.setProperty('--full', `${full}px`);
  // (past full the bar goes on, after the bit where it stays full)
  const over = pastNow();
  const downTo = (p, more) =>
    p * full + (more > 0 ? BEYOND.REST + BEYOND.MORE * more : 0);
  pullEl.style.setProperty('--past', `${BEYOND.REST + BEYOND.MORE}px`);
  pullEl.classList.toggle('putts', Boolean(CLUBS[club].putts));
  pullEl.classList.toggle('past', over > 0);
  pullKnob.style.height = `${downTo(power, over)}px`;
  pullEl.classList.toggle('left', x > window.innerWidth * 0.65);
  const goes = pastFull(farOf(power), over).far;
  pullText.textContent = length(goes);
  // (a mark where it's as far as the flag, if this club gets there)
  const needs = toGo / farOf(1);
  const more = (needs - 1) / PAST.FARTHER;
  const reaches = needs <= 1 || (more <= 1 && !CLUBS[club].putts);
  pullFlag.hidden = !reaches;
  pullFlag.style.top = `${downTo(Math.min(1, needs), more)}px`;
  pullEl.classList.toggle(
    'sweet',
    reaches && Math.abs(goes / farOf(1) - needs) < 0.035
  );
}

let hold = false; // (for scripts)
function golfAlong(delta) {
  if (!state.isPaused && !isFading() && !hold) {
    const step = Math.min(delta, 0.1);
    clock += step;
    time += step;
    if (mode === 'show' && clock >= SHOW.TIME) toTee();
    if (mode === 'aim') readKeys(step);
    else if (mode === 'swing' && clock >= DOWN) strike();
    else if (mode === 'fly') {
      moveBall(step);
      toGo = Math.hypot(hole.cup.x - ball.x, hole.cup.z - ball.z);
      tellCard();
      if (ball.holed) finish();
      else if (!ball.moving) {
        if (!restedAt) {
          restedAt = clock;
          sayHowFar();
        }
        if (clock - restedAt > 0.7) walkUp();
      }
      if (mode !== 'fly') restedAt = 0;
    } else if (mode === 'walk' && clock > WALK.TIME) toMode('aim');
    else if (mode === 'done') tellResult();
  }
  drawGolfer(Math.min(delta, 0.1));
  lookOn(Math.min(delta, 0.1));
  drawBall(delta);
  showScreen();
  bringVehicle(ball.x, ball.y, ball.z, yaw + Math.PI);
}

/** Whether there's a course in this world, and where: [{name, go()}]. */
export const golfOpen = () => Boolean(parts);
// (for the Activities screen: the islands large, then the day's own)
const golfPlace = (c) => {
  const best = bestRound(c);
  return {
    name: t(c.name),
    about: t('{holes} holes · Par {par}', {
      holes: c.holes.length,
      par: sum(c.holes.map(({par}) => par)),
    }),
    best: best ? bestIs(best, c) : '',
    picture: c.look === 'meadow' ? 'golf' : `golf-${c.look}`,
    go: () => goGolfing(c),
  };
};
export const golfPlaces = () =>
  [
    {
      title: t('Islands'),
      large: true,
      places: courses.filter((c) => c.island).map(golfPlace),
    },
    {
      title: t('New every day'),
      places: courses.filter((c) => !c.island).map(golfPlace),
    },
  ].filter(({places}) => places.length);
/** Whether you're playing (for tests and scripts). */
export const isGolfing = () => on;
export const __golf = () => ({
  mode,
  shots,
  club,
  lie,
  toGo,
  yaw,
  power,
  past: pastNow(),
  struck,
  scout,
  scoutPan,
  showSlopes,
  ball,
  hole,
  scores,
  clock,
});
/** Steps the game by itself, for scripts: the clock's held till then. */
export function __stepGolf(seconds, frame = 1 / 60) {
  hold = false;
  for (let s = 0; s < seconds; s += frame) golfAlong(frame);
  hold = true;
}
