// --- DEBUG MODEL DESTRUCTION PREVIEW ---
// Simulates destruction animations for previewing destructible models in
// debug/debug-models.html. Shares physics, steppers, and matrix transformations
// directly from breakables-logic.js (stepFlying, stepTopple, stepFold, stepSink,
// stepScatter) without re-implementing them.

import * as THREE from 'three';
import {
  BREAK,
  restAngle,
  stepBouncingDebris,
  stepFlareArc,
  stepFlying,
  stepFold,
  stepParachuteFlutter,
  stepRunawayWheel,
  stepScatter,
  stepSink,
  stepTopple,
  toppleSpin,
} from '../breakables-logic.js';
import {buildLandmarkDebrisGeos} from '../building-models.js';
import {createMaterial} from '../constants.js';
import {
  barnBodyGeo,
  barnRoofGeo,
  buildSnowmanDebrisGeos,
  houseAdobeBodyGeo,
  houseBodyGeo,
  houseChimneyGeo,
  houseRoofGeo,
  icebergMat,
  snowmanMat,
  twoStoryAdobeBodyGeo,
  twoStoryBodyGeo,
  twoStoryChimneyGeo,
  twoStoryRoofGeo,
  windmillBaseGeo,
} from '../terrain-geometry.js';

export const destructibleTypes = new Set([
  // Nature
  'pine',
  'deciduous',
  'tall_deciduous',
  'yellow_cortez',
  'cherry_blossom',
  'japanese_maple',
  'sculpted_pine',
  'birch',
  'broadleaf_oak',
  'oak',
  'magnolia',
  'fruit_trees',
  'snow_spruce',
  'mountain_rowan',
  'palm',
  'dead_tree',
  'bush',
  'mushroom',
  'crystal',
  'cactus',
  'rock',
  'granite',
  'snowman',
  'dinosaur_skull',
  // Structures
  'house',
  'two_story_house',
  'straw_hut',
  'barn',
  'north_barns',
  'monastery',
  'castle',
  'windmill',
  'landmark_towers',
  'camp_trailers',
  'tractors',
  'rock_arch',
  'rock_arch_grass',
  'control_tower',
  'hangar',
  'windsock',
  'airport_sign',
  'lighthouse',
  'pier',
  'streetlight',
  'tent',
  'campfire',
  'ferris_wheel',
  // Other
  'sailboat',
  'iceberg',
  'iceFloe',
  'penguin',
]);

const KTS = 110;
const _m = new THREE.Matrix4();
const _r = new THREE.Matrix4();
const _r2 = new THREE.Matrix4();
const _t = new THREE.Matrix4();
const _m0 = new THREE.Matrix4();
const _axis = new THREE.Vector3();

export function startDestruction(type, previewGroup, mats = {}) {
  if (!previewGroup) return null;

  const s = previewGroup.scale.x;
  const localGroundY = previewGroup.worldToLocal(new THREE.Vector3(0, 0, 0)).y;
  const hitDir = new THREE.Vector3(0.8, 0, -0.6).normalize();
  const dx = hitDir.x;
  const dz = hitDir.z;
  const axis = new THREE.Vector3(dz, 0, -dx).normalize();
  const fwd = (KTS * 0.12) / s;
  const gravity = BREAK.GRAVITY / s;

  const pieces = [];

  function addPiece(mesh, anim) {
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    const m0 = mesh.matrix.elements.slice();
    const m = m0.slice();
    const piece = {mesh, m0, m, anim};
    pieces.push(piece);
    return piece;
  }

  function addFling(
    mesh,
    vx,
    vy,
    vz,
    spin = 2,
    rest = localGroundY,
    spinAxis = null
  ) {
    previewGroup.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mesh);
    const from = box.isEmpty()
      ? mesh.position.clone()
      : previewGroup.worldToLocal(box.getCenter(new THREE.Vector3()));
    const anim = {
      kind: 'fly',
      from,
      axis:
        spinAxis ||
        new THREE.Vector3(
          Math.random() - 0.5,
          Math.random() - 0.5,
          Math.random() - 0.5
        ).normalize(),
      x: from.x,
      y: from.y,
      z: from.z,
      vx,
      vy,
      vz,
      angle: 0,
      spin,
      rest,
      done: false,
    };
    return addPiece(mesh, anim);
  }

  function addTopple(
    meshes,
    pivot,
    toppleAxis = axis,
    spin = toppleSpin(KTS),
    rest = restAngle(10, 1, () => 0)
  ) {
    const anim = {
      kind: 'topple',
      pivot,
      axis: toppleAxis,
      angle: 0,
      spin,
      rest,
      stepped: null,
      done: false,
    };
    meshes.forEach((m) => addPiece(m, anim));
  }

  function addFold(
    mesh,
    pivot = new THREE.Vector3(0, localGroundY, 0),
    foldAxis = axis
  ) {
    const anim = {
      kind: 'fold',
      pivot,
      axis: foldAxis,
      t: 0,
      lean: 0,
      squash: 1,
      done: false,
    };
    return addPiece(mesh, anim);
  }

  function addRubble(
    count,
    spread,
    mat,
    geo = null,
    speedMult = 1,
    yOffset = 0.5
  ) {
    let rGeo = geo;
    if (!rGeo) {
      rGeo = new THREE.BoxGeometry(1, 1, 1);
      if (mat?.vertexColors) {
        const n = rGeo.attributes.position.count;
        rGeo.setAttribute(
          'color',
          new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3)
        );
      }
    }
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(rGeo, mat);
      const sz = 0.8 + Math.random();
      const h = sz * (0.5 + Math.random() * 0.5);
      m.scale.set(sz, h, sz);
      m.position.set(
        (Math.random() - 0.5) * spread,
        localGroundY + yOffset + Math.random() * 2,
        (Math.random() - 0.5) * spread
      );
      previewGroup.add(m);
      const ang = Math.random() * Math.PI * 2;
      const spd = ((4 + Math.random() * 8) * speedMult) / s;
      addFling(
        m,
        Math.cos(ang) * spd + dx * fwd * 0.3,
        (4 + Math.random() * 7) / s,
        Math.sin(ang) * spd + dz * fwd * 0.3,
        2 + Math.random() * 4,
        localGroundY + h * 0.5
      );
    }
  }

  function addBounce(mesh, opts) {
    previewGroup.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mesh);
    const localCenter = box.isEmpty()
      ? mesh.position.clone()
      : previewGroup.worldToLocal(box.getCenter(new THREE.Vector3()));
    const anim = {
      kind: 'bounce',
      from: localCenter,
      axis: opts.axis || new THREE.Vector3(1, 0, 0),
      flipAxis: opts.flipAxis || null,
      flipTarget: opts.flipTarget ?? 0,
      flipTime: opts.flipTime ?? 0.35,
      flipAngle: 0,
      settleAngle: opts.settleAngle,
      delay: opts.delay ?? 0,
      age: 0,
      x: localCenter.x,
      y: localCenter.y,
      z: localCenter.z,
      vx: opts.vx ?? 0,
      vy: opts.vy ?? 0,
      vz: opts.vz ?? 0,
      angle: 0,
      spin: opts.spin ?? 2,
      bounces: 0,
      maxBounces: opts.maxBounces ?? 1,
      restitution: opts.restitution ?? 0.34,
      friction: opts.friction ?? 0.6,
      spinDrag: opts.spinDrag ?? 0.72,
      drag: opts.drag ?? 0,
      gravity: opts.gravity ?? gravity,
      restOffset: opts.restOffset ?? 1,
      minBounceVy: opts.minBounceVy ?? 3.5,
      done: false,
    };
    return addPiece(mesh, anim);
  }

  // 1. Boats
  if (type === 'sailboat') {
    const anim = {
      kind: 'sink',
      pivot: new THREE.Vector3(0, 0, 0),
      axis: new THREE.Vector3(0, 0, 1),
      t: 0,
      roll: 0,
      drop: 0,
      done: false,
    };
    addPiece(previewGroup, anim);
  }

  // 2. Penguin
  else if (type === 'penguin') {
    const anim = {
      kind: 'scatter',
      pivot: new THREE.Vector3(0, 0, 0),
      ux: 0,
      uz: 1,
      turn: Math.PI * 0.45,
      t: 0,
      done: false,
    };
    addPiece(previewGroup, anim);
  }

  // 3. Bush
  else if (type === 'bush') {
    previewGroup.children.filter((c) => c.isMesh).forEach((m) => addFold(m));
  }

  // 4. Campfire
  else if (type === 'campfire') {
    previewGroup.children.forEach((c, idx) => {
      if (c.material !== mats.woodMat) {
        c.visible = false;
      } else {
        const ang = (idx / 4) * Math.PI * 2 + 0.3;
        addBounce(c, {
          vx: (Math.cos(ang) * 9 + dx * 5) / s,
          vy: (12 + (idx % 2) * 3) / s,
          vz: (Math.sin(ang) * 9 + dz * 5) / s,
          spin: 6,
          gravity,
          maxBounces: 2,
          restitution: 0.42,
          restOffset: 0.4 / s,
        });
      }
    });
    const emberMat = createMaterial({
      color: 0xff6622,
      emissive: 0xff4400,
    });
    addRubble(
      12,
      3,
      emberMat,
      new THREE.BoxGeometry(0.35, 0.35, 0.35),
      1.0,
      1.2
    );
  }

  // 4a. Snowman: playful 3-ball pop-apart + flying snowballs
  else if (type === 'snowman') {
    previewGroup.children.forEach((c) => {
      c.visible = false;
    });
    const parts = buildSnowmanDebrisGeos();
    const specs = [
      ['snowmanBottom', dx * 6, 8, dz * 6, 3.5, 1, 0.32, 2.05],
      ['snowmanMid', dx * 12 - dz * 6, 16, dz * 12 + dx * 6, 6.5, 2, 0.44, 1.9],
      [
        'snowmanHead',
        dx * 10 + dz * 5,
        22,
        dz * 10 - dx * 5,
        8.5,
        2,
        0.48,
        1.65,
      ],
    ];
    for (const [k, vx, vy, vz, spin, maxB, rest, off] of specs) {
      const m = new THREE.Mesh(parts[k], snowmanMat);
      previewGroup.add(m);
      addBounce(m, {
        vx: vx / s,
        vy: vy / s,
        vz: vz / s,
        spin,
        gravity: gravity * 0.82,
        maxBounces: maxB,
        restitution: rest,
        restOffset: off / s,
      });
    }
    const snowMat = createMaterial({color: 0xf4f7ff, flatShading: true});
    const ballGeo = new THREE.IcosahedronGeometry(0.85, 0);
    for (let k = 0; k < 7; k++) {
      const ang = (k / 7) * Math.PI * 2 + 0.35;
      const m = new THREE.Mesh(ballGeo, snowMat);
      m.position.set(
        Math.cos(ang) * 4.2,
        localGroundY + 4.0 + (k % 3) * 1.4,
        Math.sin(ang) * 4.2
      );
      previewGroup.add(m);
      addBounce(m, {
        vx: (Math.cos(ang) * 12 + dx * 8) / s,
        vy: (12 + (k % 3) * 2.5) / s,
        vz: (Math.sin(ang) * 12 + dz * 8) / s,
        spin: 7,
        gravity: gravity * 0.85,
        maxBounces: 2,
        restitution: 0.4,
        restOffset: 0.85 / s,
      });
    }
  }

  // 4a2. Cactus: juicy green succulent chunks bouncing apart
  else if (type === 'cactus') {
    previewGroup.children.forEach((c) => {
      c.visible = false;
    });
    const chunkMat = createMaterial({color: 0x5aa648, flatShading: true});
    const chunkGeo = new THREE.CylinderGeometry(0.82, 0.95, 1.5, 6);
    for (let k = 0; k < 7; k++) {
      const m = new THREE.Mesh(chunkGeo, chunkMat);
      const ang = (k / 7) * Math.PI * 2;
      m.position.set(
        Math.cos(ang) * 1.2,
        localGroundY + 1.5 + k * 1.4,
        Math.sin(ang) * 1.2
      );
      previewGroup.add(m);
      addBounce(m, {
        vx: (Math.cos(ang) * 10 + dx * 12) / s,
        vy: (12 + (k % 3) * 3) / s,
        vz: (Math.sin(ang) * 10 + dz * 12) / s,
        spin: 6.5,
        gravity: gravity * 0.82,
        maxBounces: 2,
        restitution: 0.45,
        restOffset: 0.9 / s,
      });
    }
  }

  // 4a3. Dinosaur skulls: bouncing fossil skulls + tapered bone tooth shards
  else if (type === 'dinosaur_skull') {
    const meshes = previewGroup.children.filter((c) => c.isMesh);
    meshes.forEach((m, i) => {
      addBounce(m, {
        vx: (dx * 16 + (i - 1) * 5) / s,
        vy: (15 + (i % 2) * 3) / s,
        vz: (dz * 16) / s,
        axis: axis.clone(),
        spin: 4.2,
        settleAngle: Math.PI * 0.45,
        gravity: gravity * 1.1,
        maxBounces: 2,
        restitution: 0.34,
        restOffset: 4.4 / s,
      });
    });
    const boneMat = createMaterial({color: 0xebe3cf, flatShading: true});
    addRubble(10, 12, boneMat, new THREE.ConeGeometry(0.62, 2.2, 5), 1.3, 2.0);
  }

  // 4a4. Tent: upward pop + billowing parachute flutter descent + popping stakes
  else if (type === 'tent') {
    previewGroup.updateMatrixWorld(true);
    const meshes = previewGroup.children.filter((c) => c.isMesh);
    meshes.forEach((m, i) => {
      const box = new THREE.Box3().setFromObject(m);
      const center = previewGroup.worldToLocal(
        box.getCenter(new THREE.Vector3())
      );
      const localH = (box.max.y - box.min.y) / s;
      addPiece(m, {
        kind: 'parachute',
        from: center,
        x: center.x,
        y: center.y,
        z: center.z,
        vx: (dx * 14 + (i - 1) * 4) / s,
        vy: 23 / s,
        vz: (dz * 14) / s,
        perpX: -dz,
        perpZ: dx,
        age: 0,
        swayPhase: i * 1.4,
        swayRate: 5.8,
        swayAmp: 0.46,
        swayDrift: 8.5 / s,
        yaw: 0,
        yawSpin: 1.4 * (i % 2 ? 1 : -1),
        tiltX: 0,
        tiltZ: 0,
        scaleY: 1.2,
        scaleXZ: 1.15,
        drag: 2.2,
        gravity: -16 / s,
        terminalVy: -8.5 / s,
        restOffset: Math.max(0.8 / s, localH * 0.28),
        done: false,
      });
    });
    const stakeMat = createMaterial({color: 0x85603d, flatShading: true});
    addRubble(6, 6, stakeMat, new THREE.BoxGeometry(0.28, 1.1, 0.28), 1.0, 0.6);
  }

  // 4b. Landmark towers (fireLookout, waterTower, windpump side by side)
  else if (type === 'landmark_towers') {
    const debrisGeos = buildLandmarkDebrisGeos();
    const bMat = mats.buildingMat || createMaterial({vertexColors: true});
    const nearMeshes = previewGroup.children.filter(
      (c) => c.isMesh && c.userData.lodBand !== 'far'
    );
    nearMeshes.forEach((mesh, idx) => {
      const px = mesh.position.x;
      const pz = mesh.position.z;
      if (idx === 0 && debrisGeos.fireLookoutCab) {
        // Fire lookout: folding timber legs + bouncing cab + skyward red flare
        mesh.visible = false;
        const legs = new THREE.Mesh(debrisGeos.fireLookoutLegs, bMat);
        legs.position.set(px, 0, pz);
        previewGroup.add(legs);
        addFold(legs, new THREE.Vector3(px, localGroundY, pz));
        const cab = new THREE.Mesh(debrisGeos.fireLookoutCab, bMat);
        cab.position.set(px, 0, pz);
        previewGroup.add(cab);
        addBounce(cab, {
          vx: dx * 18,
          vy: 9,
          vz: dz * 18,
          axis: axis.clone(),
          spin: 2.8,
          gravity: BREAK.GRAVITY,
          maxBounces: 2,
          restitution: 0.34,
          restOffset: 4.5,
          minBounceVy: 3.5,
        });
        const flareMesh = new THREE.Mesh(
          new THREE.IcosahedronGeometry(1.1, 0),
          createMaterial({color: 0xff3828, emissive: 0xff2211})
        );
        flareMesh.position.set(px, 36, pz);
        previewGroup.add(flareMesh);
        addPiece(flareMesh, {
          kind: 'flare',
          from: new THREE.Vector3(px, 36, pz),
          x: px,
          y: 36,
          z: pz,
          vx: dx * 10,
          vy: 52,
          vz: dz * 10,
          age: 0,
          duration: 2.9,
          drag: 0.52,
          gravity: -14,
          done: false,
        });
      } else if (idx === 1 && debrisGeos.waterTowerTank) {
        // Water tower: planted pad + buckling trestle legs + belly-settling tank
        mesh.visible = false;
        const pad = new THREE.Mesh(debrisGeos.waterTowerPad, bMat);
        pad.position.set(px, 0, pz);
        previewGroup.add(pad);
        const legs = new THREE.Mesh(debrisGeos.waterTowerLegs, bMat);
        legs.position.set(px, 0, pz);
        previewGroup.add(legs);
        addFold(legs, new THREE.Vector3(px, localGroundY, pz));
        const tank = new THREE.Mesh(debrisGeos.waterTowerTank, bMat);
        tank.position.set(px, 0, pz);
        previewGroup.add(tank);
        addBounce(tank, {
          vx: dx * 20,
          vy: 9,
          vz: dz * 20,
          axis: axis.clone(),
          spin: 2.2,
          settleAngle: Math.PI / 2,
          gravity: BREAK.GRAVITY,
          maxBounces: 1,
          restitution: 0.22,
          restOffset: 9.8,
          minBounceVy: 3.5,
        });
      } else if (idx === 2 && debrisGeos.windpumpWheel) {
        // Windpump: planted wellhead pad + buckling tower + horizontal Frisbee rotor
        mesh.visible = false;
        if (debrisGeos.windpumpPad) {
          const pad = new THREE.Mesh(debrisGeos.windpumpPad, bMat);
          pad.position.set(px, 0, pz);
          previewGroup.add(pad);
        }
        const tower = new THREE.Mesh(debrisGeos.windpumpTower, bMat);
        tower.position.set(px, 0, pz);
        previewGroup.add(tower);
        addTopple([tower], new THREE.Vector3(px, localGroundY, pz));
        const wheel = new THREE.Mesh(debrisGeos.windpumpWheel, bMat);
        wheel.position.set(px, 0, pz);
        previewGroup.add(wheel);
        addBounce(wheel, {
          vx: dx * 18,
          vy: 10,
          vz: dz * 18,
          axis: new THREE.Vector3(-0.4226, 0, 0.9063).normalize(),
          flipAxis: new THREE.Vector3(0.9063, 0, 0.4226).normalize(),
          flipTarget: Math.PI * 0.34,
          flipTime: 0.28,
          spin: 17,
          gravity: BREAK.GRAVITY * 0.62,
          drag: 0.34,
          maxBounces: 2,
          restitution: 0.44,
          restOffset: 1.5,
          minBounceVy: 3.5,
        });
      } else {
        addTopple([mesh], new THREE.Vector3(px, localGroundY, pz));
      }
    });
  }

  // 4c. Camper trailers & tractors: tin-can end-over-end tumble
  else if (type === 'camp_trailers' || type === 'tractors') {
    const meshes = previewGroup.children.filter(
      (c) => c.isMesh && c.userData.lodBand !== 'far'
    );
    meshes.forEach((m, i) => {
      const spread = (i - (meshes.length - 1) / 2) * 0.14;
      addBounce(m, {
        vx: (dx * 22 + spread * 8) / s,
        vy: (14 + (i % 2) * 3) / s,
        vz: (dz * 22 - spread * 8) / s,
        axis: new THREE.Vector3(dz, spread, -dx).normalize(),
        spin: 5.8 + (i % 3) * 0.7,
        gravity,
        maxBounces: 3,
        restitution: 0.48,
        friction: 0.7,
        spinDrag: 0.72,
        restOffset: type === 'camp_trailers' ? 3.0 / s : 1.8 / s,
        minBounceVy: 3.0 / s,
      });
    });
  }

  // 5. Rocks, pier, ice, rock arch
  else if (
    [
      'rock',
      'granite',
      'pier',
      'iceberg',
      'iceFloe',
      'rock_arch',
      'rock_arch_grass',
    ].includes(type)
  ) {
    previewGroup.updateMatrixWorld(true);
    const intactBox = new THREE.Box3().setFromObject(previewGroup);
    const intactMin = previewGroup.worldToLocal(intactBox.min.clone());
    const intactMax = previewGroup.worldToLocal(intactBox.max.clone());
    previewGroup.children.forEach((c) => {
      c.visible = false;
    });
    const rockMat = mats.rockMat || createMaterial({color: 0x888888});
    if (type.startsWith('rock_arch') && previewGroup.userData.blocks) {
      const grassMat = createMaterial({color: 0x7cb342});
      previewGroup.userData.blocks.forEach(([bx, by, bz, sz, isGrass]) => {
        const bm = new THREE.Mesh(
          new THREE.BoxGeometry(sz, sz * 0.7, sz),
          isGrass ? grassMat : rockMat
        );
        bm.position.set(bx, by, bz);
        previewGroup.add(bm);
        addFling(
          bm,
          (dx * 12 + (Math.random() - 0.5) * 16) / s,
          (-2 + Math.random() * 8) / s,
          (dz * 12 + (Math.random() - 0.5) * 16) / s,
          1.5,
          localGroundY + sz * 0.35
        );
      });
    } else if (type === 'pier') {
      const spanX = Math.max(4, intactMax.x - intactMin.x);
      const spanZ = Math.max(4, intactMax.z - intactMin.z);
      const alongX = spanX >= spanZ;
      const mainSpan = alongX ? spanX : spanZ;
      const crossSpan = alongX ? spanZ : spanX;
      const midX = (intactMin.x + intactMax.x) * 0.5;
      const midZ = (intactMin.z + intactMax.z) * 0.5;
      const deckY = Math.max(localGroundY + 1.4, intactMax.y - 0.4);
      const plankMat = createMaterial({color: 0xc49456, flatShading: true});
      const pilingMat = createMaterial({color: 0x5c3a1d, flatShading: true});
      const count = 14;
      const plankStep = (mainSpan / count) * 0.88;
      const plankLen = crossSpan * 0.86;
      const plankGeo = alongX
        ? new THREE.BoxGeometry(plankStep, 0.55, plankLen)
        : new THREE.BoxGeometry(plankLen, 0.55, plankStep);
      for (let i = 0; i < count; i++) {
        const u = (i + 0.5) / count;
        const m = new THREE.Mesh(plankGeo, plankMat);
        const px = alongX
          ? THREE.MathUtils.lerp(intactMin.x, intactMax.x, u)
          : midX;
        const pz = alongX
          ? midZ
          : THREE.MathUtils.lerp(intactMin.z, intactMax.z, u);
        m.position.set(px, deckY, pz);
        previewGroup.add(m);
        const side = (i % 2 === 0 ? 1 : -1) * (3 + (i % 3) * 1.8);
        addBounce(m, {
          delay: u * 0.42,
          vx: (dx * (7 + u * 6) - dz * side) / s,
          vy: (11 + (i % 4) * 2.4 + u * 4) / s,
          vz: (dz * (7 + u * 6) + dx * side) / s,
          axis: new THREE.Vector3(alongX ? 0 : 1, 0, alongX ? 1 : 0),
          spin: (6 + (i % 4)) * (i % 2 === 0 ? 1 : -1),
          settleAngle: 0,
          gravity: gravity * 0.88,
          maxBounces: 1,
          restitution: 0.24,
          restOffset: 0.35 / s,
        });
      }
      const postH = Math.max(2.2, deckY - localGroundY + 0.6);
      const postGeo = new THREE.BoxGeometry(1.0, postH, 1.0);
      for (let k = 0; k < 6; k++) {
        const u = (k + 0.5) / 6;
        const sideSign = k % 2 === 0 ? -1 : 1;
        const m = new THREE.Mesh(postGeo, pilingMat);
        const px = alongX
          ? THREE.MathUtils.lerp(intactMin.x + 1, intactMax.x - 1, u)
          : midX + sideSign * crossSpan * 0.42;
        const pz = alongX
          ? midZ + sideSign * crossSpan * 0.42
          : THREE.MathUtils.lerp(intactMin.z + 1, intactMax.z - 1, u);
        m.position.set(px, localGroundY + postH * 0.5, pz);
        previewGroup.add(m);
        addBounce(m, {
          delay: u * 0.35,
          vx: ((alongX ? 0 : sideSign * 6) + dx * 4) / s,
          vy: (7 + (k % 3) * 2) / s,
          vz: ((alongX ? sideSign * 6 : 0) + dz * 4) / s,
          axis: new THREE.Vector3(alongX ? 1 : 0, 0, alongX ? 0 : 1),
          spin: 4.5 * sideSign,
          settleAngle: Math.PI / 2,
          gravity: gravity * 0.9,
          maxBounces: 1,
          restitution: 0.22,
          restOffset: 0.5 / s,
        });
      }
    } else if (type === 'iceberg' || type === 'iceFloe') {
      const isFloe = type === 'iceFloe';
      addRubble(
        isFloe ? BREAK.RUBBLE.iceFloe : BREAK.RUBBLE.iceberg,
        isFloe ? 16 : 10,
        icebergMat,
        isFloe
          ? new THREE.BoxGeometry(2.5, 0.3, 2.0)
          : new THREE.IcosahedronGeometry(1.0, 0),
        1.0,
        isFloe ? 0.3 : 1.5
      );
    } else {
      const firstMesh = previewGroup.children.find((c) => c.isMesh);
      const mat = firstMesh?.material || rockMat;
      const rGeo = new THREE.BoxGeometry(1, 1, 1);
      for (let i = 0; i < BREAK.RUBBLE.rock; i++) {
        const ang = (i / BREAK.RUBBLE.rock) * Math.PI * 2;
        const m = new THREE.Mesh(rGeo, mat);
        const sz = 0.9 + (i % 3) * 0.35;
        m.scale.set(sz, sz * 0.75, sz);
        m.position.set(
          Math.cos(ang) * 2.2,
          localGroundY + 1.2 + (i % 3) * 0.6,
          Math.sin(ang) * 2.2
        );
        previewGroup.add(m);
        addBounce(m, {
          vx: (Math.cos(ang) * 9 + dx * 10) / s,
          vy: (10 + (i % 3) * 2.5) / s,
          vz: (Math.sin(ang) * 9 + dz * 10) / s,
          spin: 6.5,
          gravity,
          maxBounces: 2,
          restitution: 0.44,
          restOffset: (sz * 0.4) / s,
        });
      }
    }
  }

  // 6. Buildings & structures
  else if (
    [
      'house',
      'two_story_house',
      'straw_hut',
      'barn',
      'north_barns',
      'monastery',
      'castle',
      'windmill',
      'hangar',
      'lighthouse',
      'ferris_wheel',
    ].includes(type)
  ) {
    const allMeshes = [];
    previewGroup.traverse((c) => {
      if (c.isMesh) allMeshes.push(c);
    });
    const bodyMat = allMeshes[0]?.material;
    const roofMat = allMeshes[1]?.material;

    if (type === 'ferris_wheel') {
      previewGroup.updateMatrixWorld(true);
      let ferrisParts = null;
      previewGroup.traverse((c) => {
        if (c.userData?.parts) ferrisParts = c.userData.parts;
      });
      if (ferrisParts) {
        const {frameStructure, wheelRim, gondolas} = ferrisParts;
        wheelRim.traverse((o) => {
          if (o.userData?.goesDark && mats.buildingMat) {
            o.material = mats.buildingMat;
          }
        });
        previewGroup.attach(frameStructure);
        addFold(frameStructure, new THREE.Vector3(0, localGroundY, 0));
        previewGroup.attach(wheelRim);
        const wBox = new THREE.Box3().setFromObject(wheelRim);
        const wCenter = previewGroup.worldToLocal(
          wBox.getCenter(new THREE.Vector3())
        );
        const wheelR = (wBox.max.y - wBox.min.y) / (2 * s);
        addPiece(wheelRim, {
          kind: 'runawayWheel',
          from: wCenter,
          x: wCenter.x,
          y: wCenter.y,
          z: wCenter.z,
          ux: 1,
          uz: 0,
          axle: new THREE.Vector3(0, 0, -1),
          rollAxis: new THREE.Vector3(1, 0, 0),
          speed: 52,
          vy: 3,
          radius: wheelR,
          thickness: 5.5,
          rollAngle: 0,
          tilt: 0,
          tiltVel: 0,
          wobblePhase: 0,
          tipDir: 1,
          phase: 'roll',
          rollTime: 0,
          maxRollTime: 2.0,
          drag: 8.5,
          gravity: BREAK.GRAVITY,
          done: false,
        });
        gondolas.forEach((g, idx) => {
          previewGroup.attach(g);
          const ang = (idx / Math.max(1, gondolas.length)) * Math.PI * 2;
          const out = 12 + Math.random() * 8;
          addBounce(g, {
            vx: Math.cos(ang) * out + dx * 10,
            vy: 8 + Math.random() * 7,
            vz: Math.sin(ang) * out + dz * 10,
            axis: new THREE.Vector3(
              Math.random() - 0.5,
              Math.random() - 0.5,
              Math.random() - 0.5
            ).normalize(),
            spin: 2.5 + Math.random() * 2,
            gravity: BREAK.GRAVITY,
            maxBounces: 1,
            restitution: 0.34,
            restOffset: 2.5,
            minBounceVy: 3.5,
          });
        });
      }
    } else if (type === 'lighthouse') {
      const tower = allMeshes.filter((m) => Math.abs(m.position.x) < 2);
      const keeperHouse = allMeshes.filter((m) => m.position.x > 10);
      const flag = allMeshes.filter((m) => m.position.x < -10);

      // Light turns off
      const light = tower.find((m) => m.position.y > 60);
      if (light) light.visible = false;

      addTopple(tower, new THREE.Vector3(0, localGroundY, 0));
      if (flag.length) {
        addTopple(flag, new THREE.Vector3(-14, localGroundY, 0));
      }
      const khBody = keeperHouse.find((m) => m.position.y < 5);
      const khRoof = keeperHouse.find((m) => m.position.y >= 5);
      if (khBody) addFold(khBody, new THREE.Vector3(16, localGroundY, 0));
      if (khRoof) {
        addFling(
          khRoof,
          (dx * 12) / s,
          6 / s,
          (dz * 12) / s,
          2,
          localGroundY + 1
        );
      }
    } else if (type === 'windmill') {
      const base =
        allMeshes.find((m) => m.geometry === windmillBaseGeo) || allMeshes[0];
      const blades = allMeshes.filter((m) => m !== base);
      if (base) addFold(base);
      blades.forEach((b) => {
        addBounce(b, {
          vx: dx * 18,
          vy: 13,
          vz: dz * 18,
          axis: new THREE.Vector3(0, 0, 1),
          flipAxis: new THREE.Vector3(1, 0, 0),
          flipTarget: Math.PI / 2,
          flipTime: 0.95,
          spin: -13,
          gravity: BREAK.GRAVITY * 0.68,
          drag: 0.15,
          maxBounces: 2,
          restitution: 0.34,
          restOffset: 1.4,
          minBounceVy: 3.5,
        });
      });
    } else if (type === 'hangar') {
      if (allMeshes[0]) addFold(allMeshes[0]);
      allMeshes.slice(1, 3).forEach((r, i) => {
        addFling(
          r,
          (dx * 14 + (i === 0 ? -4 : 4)) / s,
          6 / s,
          (dz * 14) / s,
          2,
          localGroundY + 1
        );
      });
    } else if (type === 'castle') {
      if (allMeshes[0]) addFold(allMeshes[0]);
    } else if (type === 'barn' || type === 'north_barns') {
      const body =
        allMeshes.find((m) => m.geometry === barnBodyGeo) || allMeshes[0];
      const roof =
        allMeshes.find((m) => m.geometry === barnRoofGeo) || allMeshes[1];
      const silo = allMeshes.filter((m) => m.position.x > 10);
      if (body) addFold(body);
      if (roof) {
        addBounce(roof, {
          vx: (-dx * 10) / s,
          vy: 7 / s,
          vz: (dz * 8) / s,
          axis: new THREE.Vector3(0, 0, 1),
          spin: 1.8,
          settleAngle: 0.32,
          gravity,
          maxBounces: 1,
          restitution: 0.25,
          restOffset: 2.0 / s,
        });
      }
      allMeshes.forEach((m) => {
        if (m !== body && m !== roof && !silo.includes(m)) {
          m.visible = false;
        }
      });
      if (silo.length) {
        const siloBody = silo[0];
        const siloRoof = silo[1];
        if (siloBody) addFold(siloBody, new THREE.Vector3(12, localGroundY, 0));
        if (siloRoof) {
          addBounce(siloRoof, {
            vx: (dx * 7) / s,
            vy: 12 / s,
            vz: (dz * 7) / s,
            axis: axis.clone(),
            spin: 4.2,
            gravity,
            maxBounces: 2,
            restitution: 0.4,
            restOffset: 1.5 / s,
          });
        }
      }
      const strawMat = createMaterial({color: 0xead283, flatShading: true});
      addRubble(10, 12, strawMat, null, 1.3, 2.5);
    } else {
      // house, two_story_house, straw_hut, monastery
      const isHouse = type === 'house' || type === 'two_story_house';
      const body =
        allMeshes.find(
          (m) =>
            m.geometry === houseBodyGeo ||
            m.geometry === houseAdobeBodyGeo ||
            m.geometry === twoStoryBodyGeo ||
            m.geometry === twoStoryAdobeBodyGeo
        ) || allMeshes[0];
      const roof =
        allMeshes.find(
          (m) => m.geometry === houseRoofGeo || m.geometry === twoStoryRoofGeo
        ) || allMeshes[1];
      const chimney = isHouse
        ? allMeshes.find(
            (m) =>
              m.geometry === houseChimneyGeo ||
              m.geometry === twoStoryChimneyGeo
          )
        : null;

      if (body) addFold(body);
      if (roof) {
        addBounce(roof, {
          vx: (dx * 12) / s,
          vy: 7 / s,
          vz: (dz * 12) / s,
          axis: axis.clone(),
          spin: 1.2,
          settleAngle: 0.16,
          gravity,
          maxBounces: 1,
          restitution: 0.24,
          restOffset: 2.6 / s,
        });
      }
      if (chimney) {
        // Wave 4: Champagne-cork chimney pop offset cleanly left/back from the
        // falling roof so it lands 100% visible beside the ruins at t=3.00s
        addBounce(chimney, {
          vx: (-dx * 5.5 + dz * 4.5) / s,
          vy: 26 / s,
          vz: (-dz * 5.5 - dx * 4.5) / s,
          spin: 9.0,
          settleAngle: Math.PI * 0.48,
          gravity: gravity * 0.94,
          maxBounces: 2,
          restitution: 0.38,
          restOffset: 1.8 / s,
        });
      }
      allMeshes.forEach((m) => {
        if (m !== body && m !== roof && m !== chimney) {
          m.visible = false;
        }
      });
    }

    const rubbleCount = BREAK.RUBBLE[type] || 12;
    const spread = Math.max(
      6,
      (new THREE.Box3().setFromObject(previewGroup).getSize(new THREE.Vector3())
        .x /
        s) *
        0.7
    );
    const rubbleMat =
      type === 'castle' && mats.rockMat
        ? mats.rockMat
        : bodyMat && !bodyMat.vertexColors
          ? bodyMat
          : roofMat && !roofMat.vertexColors
            ? roofMat
            : createMaterial({
                color: type === 'ferris_wheel' ? 0x619cad : 0x998877,
                flatShading: true,
              });
    addRubble(rubbleCount, spread, rubbleMat, null, 1.1, 1.0);
  }

  // 7. Trees, cactus, snowmen, mushrooms, crystals, streetlights, tents, airport props
  else {
    const allMeshes = [];
    previewGroup.traverse((c) => {
      if (c.isMesh) allMeshes.push(c);
    });
    if (type === 'streetlight' && allMeshes[2]) {
      allMeshes[2].material = createMaterial({color: 0x333333});
    }
    const clusters = [];
    allMeshes.forEach((mesh) => {
      let found = clusters.find((c) => Math.abs(c.x - mesh.position.x) < 4);
      if (!found) {
        found = {x: mesh.position.x, meshes: []};
        clusters.push(found);
      }
      found.meshes.push(mesh);
    });
    const spin = (type === 'snowman' ? 2 : 1) * toppleSpin(KTS);
    clusters.forEach((c, i) => {
      const jitter = (i - (clusters.length - 1) / 2) * 0.15;
      const clusterAxis = axis
        .clone()
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), jitter);
      addTopple(
        c.meshes,
        new THREE.Vector3(c.x, localGroundY, 0),
        clusterAxis,
        spin * (0.95 + Math.random() * 0.1)
      );
    });
  }

  let frameStep = 0;
  return {
    update(dt) {
      frameStep++;
      for (const piece of pieces) {
        const anim = piece.anim;
        if (anim.kind === 'topple') {
          if (anim.stepped !== frameStep) {
            anim.stepped = frameStep;
            stepTopple(anim, dt);
          }
          _r.makeRotationAxis(_axis.copy(anim.axis).normalize(), anim.angle);
          const pv = anim.pivot;
          _m.makeTranslation(pv.x, pv.y, pv.z);
          _m.multiply(_r);
          _m.multiply(_t.makeTranslation(-pv.x, -pv.y, -pv.z));
          _m.multiply(_m0.fromArray(piece.m0));
          _m.toArray(piece.m);
          piece.mesh.matrix.fromArray(piece.m);
        } else if (anim.kind === 'fold') {
          stepFold(anim, dt);
          _r.makeRotationAxis(_axis.copy(anim.axis).normalize(), anim.lean);
          _r.multiply(_t.makeScale(1, anim.squash, 1));
          const pv = anim.pivot;
          _m.makeTranslation(pv.x, pv.y, pv.z);
          _m.multiply(_r);
          _m.multiply(_t.makeTranslation(-pv.x, -pv.y, -pv.z));
          _m.multiply(_m0.fromArray(piece.m0));
          _m.toArray(piece.m);
          piece.mesh.matrix.fromArray(piece.m);
        } else if (anim.kind === 'bounce') {
          stepBouncingDebris(anim, dt, anim.gravity, () => localGroundY);
          _m.makeTranslation(anim.x, anim.y, anim.z);
          if (anim.flipAxis && anim.flipAngle) {
            _m.multiply(_r2.makeRotationAxis(anim.flipAxis, anim.flipAngle));
          }
          _m.multiply(_r.makeRotationAxis(anim.axis, anim.angle));
          _m.multiply(
            _t.makeTranslation(-anim.from.x, -anim.from.y, -anim.from.z)
          );
          _m.multiply(_m0.fromArray(piece.m0));
          _m.toArray(piece.m);
          piece.mesh.matrix.fromArray(piece.m);
        } else if (anim.kind === 'parachute') {
          stepParachuteFlutter(anim, dt, () => localGroundY);
          const sxz = anim.scaleXZ ?? 1;
          _m.makeTranslation(anim.x, anim.y, anim.z);
          _m.multiply(_r.makeRotationY(anim.yaw));
          _m.multiply(_r2.makeRotationX(anim.tiltX));
          _m.multiply(_t.makeRotationZ(anim.tiltZ));
          _m.multiply(_t.makeScale(sxz, anim.scaleY, sxz));
          _m.multiply(
            _t.makeTranslation(-anim.from.x, -anim.from.y, -anim.from.z)
          );
          _m.multiply(_m0.fromArray(piece.m0));
          _m.toArray(piece.m);
          piece.mesh.matrix.fromArray(piece.m);
        } else if (anim.kind === 'flare') {
          stepFlareArc(anim, dt);
          _m.makeTranslation(anim.x, anim.y, anim.z);
          _m.multiply(
            _t.makeTranslation(-anim.from.x, -anim.from.y, -anim.from.z)
          );
          _m.multiply(_m0.fromArray(piece.m0));
          _m.toArray(piece.m);
          piece.mesh.matrix.fromArray(piece.m);
          if (anim.done) piece.mesh.visible = false;
        } else if (anim.kind === 'runawayWheel') {
          stepRunawayWheel(anim, dt, () => localGroundY);
          _m.makeTranslation(anim.x, anim.y, anim.z);
          _m.multiply(_r.makeRotationAxis(anim.rollAxis, anim.tilt));
          _m.multiply(_r2.makeRotationAxis(anim.axle, anim.rollAngle));
          _m.multiply(
            _t.makeTranslation(-anim.from.x, -anim.from.y, -anim.from.z)
          );
          _m.multiply(_m0.fromArray(piece.m0));
          _m.toArray(piece.m);
          piece.mesh.matrix.fromArray(piece.m);
        } else if (anim.kind === 'fly') {
          stepFlying(anim, dt, gravity);
          _m.makeTranslation(anim.x, anim.y, anim.z);
          _m.multiply(_r.makeRotationAxis(anim.axis, anim.angle));
          _m.multiply(
            _t.makeTranslation(-anim.from.x, -anim.from.y, -anim.from.z)
          );
          _m.multiply(_m0.fromArray(piece.m0));
          _m.toArray(piece.m);
          piece.mesh.matrix.fromArray(piece.m);
        } else if (anim.kind === 'sink') {
          stepSink(anim, dt);
          const pv = anim.pivot;
          _m.makeTranslation(
            pv.x,
            pv.y - (anim.drop - (anim.bob || 0)) * s,
            pv.z
          );
          _m.multiply(_r.makeRotationAxis(anim.axis, anim.roll));
          _m.multiply(_t.makeTranslation(-pv.x, -pv.y, -pv.z));
          _m.multiply(_m0.fromArray(piece.m0));
          _m.toArray(piece.m);
          piece.mesh.matrix.fromArray(piece.m);
          if (anim.t > BREAK.SINK_GONE) piece.mesh.visible = false;
        } else if (anim.kind === 'scatter') {
          stepScatter(anim, dt);
          _r.makeRotationY(anim.turnAngle);
          _r.premultiply(
            _r2.makeRotationAxis(_axis.set(anim.uz, 0, -anim.ux), anim.pitch)
          );
          _r.premultiply(
            _r2.makeRotationAxis(_axis.set(anim.ux, 0, anim.uz), anim.roll)
          );
          const pv = anim.pivot;
          _m.makeTranslation(
            pv.x + anim.ux * anim.along * s,
            pv.y + anim.up * s,
            pv.z + anim.uz * anim.along * s
          );
          _m.multiply(_r);
          _m.multiply(_t.makeTranslation(-pv.x, -pv.y, -pv.z));
          _m.multiply(_m0.fromArray(piece.m0));
          _m.toArray(piece.m);
          piece.mesh.matrix.fromArray(piece.m);
          if (anim.done) piece.mesh.visible = false;
        }
      }
    },
  };
}
