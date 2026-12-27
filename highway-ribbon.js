// --- HIGHWAY CONTINUOUS RIBBONS ---
// Extrudes chunk-streamed highways and slip roads as continuous vertex-colored
// ribbons with flush-baked lane markings and sloped gravel shoulders, then
// merges chunks per 4x4 tile so each highway tile renders in a single draw call
// with zero floating stripe planes, zero segment kinks, and zero grazing shimmer.
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {
  ROAD_EDGE_LINE_X,
  ROAD_LANE_LINE_X,
  ROAD_PAINT,
  SLIP_EDGE_LINE_X,
} from './terrain-geometry.js';

const DECK_HALF = ChillFlightLogic.ROAD_WIDTH + 2; // 32 (matches bridgeDeckGeo)
const DECK_TOP = 0.75; // Top surface height above segment y (matches sampleRoad)
const DECK_BOT = -0.75; // Bottom of concrete slab on bridges/joins
const CURB_IN = DECK_HALF - 1.5; // 30.5: outer dark curb bevel
const SHOULDER_IN = ROAD_EDGE_LINE_X + 0.45; // 28.95: outer edge of white edge line
const EDGE_IN = ROAD_EDGE_LINE_X - 0.45; // 28.05: inner edge of white edge line
const LANE_OUT = ROAD_LANE_LINE_X + 0.32; // 15.32
const LANE_IN = ROAD_LANE_LINE_X - 0.32; // 14.68
const CENTRE_OUT = 0.95; // Outer edge of double yellow centre lines (0.60 wide each)
const CENTRE_IN = 0.35; // Inner edge of double yellow centre lines
const DASH_HALF = 0.32; // Half-width of rural single yellow centre dash
const DASH_T0 = 0.3; // 12-unit dash centered in each 30-unit segment
const DASH_T1 = 0.7;

const VERGE_W = 10; // Sloped gravel shoulder width on ground stretches
const VERGE_DROP = 3.8; // Drop below segment y so verge embeds cleanly into terrain

const SLIP_DECK_HALF = ChillFlightLogic.SLIP.HALF + 2;
const SLIP_EDGE_OUT = SLIP_EDGE_LINE_X + 0.4;
const SLIP_EDGE_IN = SLIP_EDGE_LINE_X - 0.4;
const SLIP_VERGE_W = 8;

const _a = [0, 0, 0];
const _b = [0, 0, 0];
const _c = [0, 0, 0];
const _d = [0, 0, 0];
const _p0 = [0, 0, 0];
const _p1 = [0, 0, 0];
const _q0 = [0, 0, 0];
const _q1 = [0, 0, 0];
const _m0 = [0, 0, 0];
const _m1 = [0, 0, 0];
const _n0 = [0, 0, 0];
const _n1 = [0, 0, 0];
const _below = [0, 0, 0];
const _mid = [0, 0, 0];

const _curbCol = new THREE.Color();
const _shoulderCol = new THREE.Color();
const _slabCol = new THREE.Color();
const _asphaltCol = new THREE.Color();
const _vergeCol = new THREE.Color();
const _laneCol = new THREE.Color();
const _centreCol = new THREE.Color();
const _dashCol = new THREE.Color();
const _edgeCol = new THREE.Color();

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Lightweight vertex-colored ribbon builder for one chunk's highway geometry. */
export class RibbonBuilder {
  constructor() {
    this.pos = [];
    this.col = [];
    this.nrm = [];
  }

  get empty() {
    return this.pos.length === 0;
  }

  quad(a, b, c, d, color, from) {
    const ax = c[0] - a[0];
    const ay = c[1] - a[1];
    const az = c[2] - a[2];
    const bx = d[0] - b[0];
    const by = d[1] - b[1];
    const bz = d[2] - b[2];
    let nx = ay * bz - az * by;
    let ny = az * bx - ax * bz;
    let nz = ax * by - ay * bx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-6) return;
    nx /= len;
    ny /= len;
    nz /= len;
    const mx = (a[0] + c[0]) * 0.5 - from[0];
    const my = (a[1] + c[1]) * 0.5 - from[1];
    const mz = (a[2] + c[2]) * 0.5 - from[2];
    let p1 = b;
    let p3 = d;
    if (nx * mx + ny * my + nz * mz < 0) {
      p1 = d;
      p3 = b;
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const r = Math.round(clamp01(color.r) * 65535);
    const g = Math.round(clamp01(color.g) * 65535);
    const bl = Math.round(clamp01(color.b) * 65535);
    const qx = Math.round(Math.max(-1, Math.min(1, nx)) * 127);
    const qy = Math.round(Math.max(-1, Math.min(1, ny)) * 127);
    const qz = Math.round(Math.max(-1, Math.min(1, nz)) * 127);
    const verts = [a, p1, c, a, c, p3];
    for (let i = 0; i < 6; i++) {
      const v = verts[i];
      this.pos.push(v[0], v[1], v[2]);
      this.col.push(r, g, bl, 65535);
      this.nrm.push(qx, qy, qz, 0);
    }
  }

  /** Compact into typed arrays for tile merging (returns null if empty). */
  pack() {
    if (!this.pos.length) return null;
    return {
      pos: new Float32Array(this.pos),
      col: new Uint16Array(this.col),
      nrm: new Int8Array(this.nrm),
    };
  }
}

function setPt(out, x, y, z, rx, rz, s, dy) {
  out[0] = x + rx * s;
  out[1] = y + dy;
  out[2] = z + rz * s;
  return out;
}

function lerpPt(out, a, b, t) {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
  return out;
}

// Deterministic perpendicular right-hand unit vector on highway `n` at world
// coordinate `wa`, so neighbouring chunks share exact seam vertices.
function highwayRight(n, alongX, wa, out) {
  const dc =
    (ChillFlightLogic.roadCenter(n, wa + 15) -
      ChillFlightLogic.roadCenter(n, wa - 15)) /
    30;
  let tx;
  let tz;
  if (alongX) {
    tx = 1;
    tz = dc;
  } else {
    tx = dc;
    tz = 1;
  }
  const len = Math.hypot(tx, tz) || 1;
  tx /= len;
  tz /= len;
  out[0] = -tz;
  out[1] = tx;
}

function nearAccessRoad(wx, wz) {
  const roads = ChillFlightLogic.ACCESS_ROADS;
  for (let i = 0; i < roads.length; i++) {
    const r = roads[i];
    if (
      Math.abs(wz - r.z) < ChillFlightLogic.ACCESS_ROAD_WIDTH + 14 &&
      wx >= r.minX - 45 &&
      wx <= r.maxX + 45
    ) {
      return true;
    }
  }
  return false;
}

function emitBand(b, p, q, s0, s1, color, below) {
  setPt(_a, p.x, p.y, p.z, p.rx, p.rz, s0, DECK_TOP);
  setPt(_b, p.x, p.y, p.z, p.rx, p.rz, s1, DECK_TOP);
  setPt(_c, q.x, q.y, q.z, q.rx, q.rz, s1, DECK_TOP);
  setPt(_d, q.x, q.y, q.z, q.rx, q.rz, s0, DECK_TOP);
  b.quad(_a, _b, _c, _d, color, below);
}

function emitDashedBand(b, p, q, s0, s1, asphalt, paint, below) {
  setPt(_p0, p.x, p.y, p.z, p.rx, p.rz, s0, DECK_TOP);
  setPt(_p1, p.x, p.y, p.z, p.rx, p.rz, s1, DECK_TOP);
  setPt(_q0, q.x, q.y, q.z, q.rx, q.rz, s0, DECK_TOP);
  setPt(_q1, q.x, q.y, q.z, q.rx, q.rz, s1, DECK_TOP);
  lerpPt(_m0, _p0, _q0, DASH_T0);
  lerpPt(_m1, _p1, _q1, DASH_T0);
  lerpPt(_n0, _p0, _q0, DASH_T1);
  lerpPt(_n1, _p1, _q1, DASH_T1);
  b.quad(_p0, _p1, _m1, _m0, asphalt, below);
  b.quad(_m0, _m1, _n1, _n0, paint, below);
  b.quad(_n0, _n1, _q1, _q0, asphalt, below);
}

function emitSide(b, p, q, side, deckHalf, vergeW, sloped, verge, slab, below) {
  const edge = side * deckHalf;
  if (sloped) {
    const outer = side * (deckHalf + vergeW);
    setPt(_a, p.x, p.y, p.z, p.rx, p.rz, edge, DECK_TOP);
    setPt(_b, p.x, p.y, p.z, p.rx, p.rz, outer, -VERGE_DROP);
    setPt(_c, q.x, q.y, q.z, q.rx, q.rz, outer, -VERGE_DROP);
    setPt(_d, q.x, q.y, q.z, q.rx, q.rz, edge, DECK_TOP);
    b.quad(_a, _b, _c, _d, verge, below);
  } else {
    _mid[0] = (p.x + q.x) * 0.5;
    _mid[1] = (p.y + q.y) * 0.5;
    _mid[2] = (p.z + q.z) * 0.5;
    setPt(_a, p.x, p.y, p.z, p.rx, p.rz, edge, DECK_TOP);
    setPt(_b, p.x, p.y, p.z, p.rx, p.rz, edge, DECK_BOT);
    setPt(_c, q.x, q.y, q.z, q.rx, q.rz, edge, DECK_BOT);
    setPt(_d, q.x, q.y, q.z, q.rx, q.rz, edge, DECK_TOP);
    b.quad(_a, _b, _c, _d, slab, _mid);
  }
}

const _r0 = [0, 0];
const _r1 = [0, 0];
const _pJoint = {x: 0, y: 0, z: 0, rx: 0, rz: 0};
const _qJoint = {x: 0, y: 0, z: 0, rx: 0, rz: 0};

/** Appends one highway's segments in a chunk to `builder` in tile-local space. */
export function addHighwayRibbon(
  builder,
  {
    bridgePositions,
    roadIndex,
    alongX,
    worldOffsetX,
    worldOffsetZ,
    tileOriginX,
    tileOriginZ,
    sampleStep,
    roadAsphaltAt,
    roadVergeAt,
    roadPaintAt,
    inCrossingBox,
    isOnSlipRoad,
  }
) {
  const ox = worldOffsetX - tileOriginX;
  const oz = worldOffsetZ - tileOriginZ;
  for (let i = 0; i < bridgePositions.length; i++) {
    const pos = bridgePositions[i];
    const x0 = pos.x + worldOffsetX;
    const z0 = pos.z + worldOffsetZ;
    const x1 = pos.nextPos.x + worldOffsetX;
    const z1 = pos.nextPos.z + worldOffsetZ;
    const mx = (x0 + x1) * 0.5;
    const mz = (z0 + z1) * 0.5;
    const wa0 = alongX ? x0 : z0;
    const wa1 = alongX ? x1 : z1;
    highwayRight(roadIndex, alongX, wa0, _r0);
    highwayRight(roadIndex, alongX, wa1, _r1);

    _pJoint.x = pos.x + ox;
    _pJoint.y = pos.y;
    _pJoint.z = pos.z + oz;
    _pJoint.rx = _r0[0];
    _pJoint.rz = _r0[1];

    _qJoint.x = pos.nextPos.x + ox;
    _qJoint.y = pos.nextPos.y;
    _qJoint.z = pos.nextPos.z + oz;
    _qJoint.rx = _r1[0];
    _qJoint.rz = _r1[1];

    _below[0] = (_pJoint.x + _qJoint.x) * 0.5;
    _below[1] = (_pJoint.y + _qJoint.y) * 0.5 - 30;
    _below[2] = (_pJoint.z + _qJoint.z) * 0.5;

    _asphaltCol.copy(roadAsphaltAt(mx, mz));
    _curbCol.copy(_asphaltCol).multiplyScalar(0.86);
    _shoulderCol.copy(_asphaltCol).multiplyScalar(1.06);
    _slabCol.copy(_asphaltCol).multiplyScalar(0.76);
    _vergeCol.copy(roadVergeAt(mx, mz));

    const inBox = inCrossingBox(mx, mz, alongX, sampleStep / 2);
    const hasLanes = !inBox && pos.laneFade < 1;
    const hasCentreLines = !inBox && pos.centreLinesFade < 1;
    const hasCentreDash = !inBox && pos.centreDashFade < 1;

    const rmx = (_r0[0] + _r1[0]) * 0.5;
    const rmz = (_r0[1] + _r1[1]) * 0.5;
    const leftEdgeX = mx - rmx * ROAD_EDGE_LINE_X;
    const leftEdgeZ = mz - rmz * ROAD_EDGE_LINE_X;
    const rightEdgeX = mx + rmx * ROAD_EDGE_LINE_X;
    const rightEdgeZ = mz + rmz * ROAD_EDGE_LINE_X;
    const leftSlip = isOnSlipRoad(leftEdgeX, leftEdgeZ);
    const rightSlip = isOnSlipRoad(rightEdgeX, rightEdgeZ);

    // Outer bevel & paved shoulder bands (keeps clean curb definition on every road)
    emitBand(builder, _pJoint, _qJoint, -DECK_HALF, -CURB_IN, _curbCol, _below);
    emitBand(
      builder,
      _pJoint,
      _qJoint,
      -CURB_IN,
      -SHOULDER_IN,
      _shoulderCol,
      _below
    );

    if (!hasLanes && !hasCentreLines && !hasCentreDash) {
      // Bare road (crossing box, desert dirt, frontier): single wide deck quad
      emitBand(
        builder,
        _pJoint,
        _qJoint,
        -SHOULDER_IN,
        SHOULDER_IN,
        _asphaltCol,
        _below
      );
    } else {
      if (hasLanes) {
        _laneCol.copy(roadPaintAt(ROAD_PAINT.white, mx, mz, pos.laneFade));
        _edgeCol.copy(_laneCol);
      }
      // Left white edge line
      emitBand(
        builder,
        _pJoint,
        _qJoint,
        -SHOULDER_IN,
        -EDGE_IN,
        hasLanes && !leftSlip ? _edgeCol : _asphaltCol,
        _below
      );
      if (hasLanes) {
        emitBand(
          builder,
          _pJoint,
          _qJoint,
          -EDGE_IN,
          -LANE_OUT,
          _asphaltCol,
          _below
        );
        emitDashedBand(
          builder,
          _pJoint,
          _qJoint,
          -LANE_OUT,
          -LANE_IN,
          _asphaltCol,
          _laneCol,
          _below
        );
        emitBand(
          builder,
          _pJoint,
          _qJoint,
          -LANE_IN,
          -CENTRE_OUT,
          _asphaltCol,
          _below
        );
      } else {
        emitBand(
          builder,
          _pJoint,
          _qJoint,
          -EDGE_IN,
          -CENTRE_OUT,
          _asphaltCol,
          _below
        );
      }
      // Centre markings: double yellow (Heartland), single yellow dash (rural), or plain
      if (hasCentreLines) {
        _centreCol.copy(
          roadPaintAt(ROAD_PAINT.yellow, mx, mz, pos.centreLinesFade)
        );
        emitBand(
          builder,
          _pJoint,
          _qJoint,
          -CENTRE_OUT,
          -CENTRE_IN,
          _centreCol,
          _below
        );
        emitBand(
          builder,
          _pJoint,
          _qJoint,
          -CENTRE_IN,
          CENTRE_IN,
          _asphaltCol,
          _below
        );
        emitBand(
          builder,
          _pJoint,
          _qJoint,
          CENTRE_IN,
          CENTRE_OUT,
          _centreCol,
          _below
        );
      } else if (hasCentreDash) {
        _dashCol.copy(
          roadPaintAt(ROAD_PAINT.yellow, mx, mz, pos.centreDashFade)
        );
        emitBand(
          builder,
          _pJoint,
          _qJoint,
          -CENTRE_OUT,
          -DASH_HALF,
          _asphaltCol,
          _below
        );
        emitDashedBand(
          builder,
          _pJoint,
          _qJoint,
          -DASH_HALF,
          DASH_HALF,
          _asphaltCol,
          _dashCol,
          _below
        );
        emitBand(
          builder,
          _pJoint,
          _qJoint,
          DASH_HALF,
          CENTRE_OUT,
          _asphaltCol,
          _below
        );
      } else {
        emitBand(
          builder,
          _pJoint,
          _qJoint,
          -CENTRE_OUT,
          CENTRE_OUT,
          _asphaltCol,
          _below
        );
      }
      if (hasLanes) {
        emitBand(
          builder,
          _pJoint,
          _qJoint,
          CENTRE_OUT,
          LANE_IN,
          _asphaltCol,
          _below
        );
        emitDashedBand(
          builder,
          _pJoint,
          _qJoint,
          LANE_IN,
          LANE_OUT,
          _asphaltCol,
          _laneCol,
          _below
        );
        emitBand(
          builder,
          _pJoint,
          _qJoint,
          LANE_OUT,
          EDGE_IN,
          _asphaltCol,
          _below
        );
      } else {
        emitBand(
          builder,
          _pJoint,
          _qJoint,
          CENTRE_OUT,
          EDGE_IN,
          _asphaltCol,
          _below
        );
      }
      // Right white edge line
      emitBand(
        builder,
        _pJoint,
        _qJoint,
        EDGE_IN,
        SHOULDER_IN,
        hasLanes && !rightSlip ? _edgeCol : _asphaltCol,
        _below
      );
    }

    emitBand(
      builder,
      _pJoint,
      _qJoint,
      SHOULDER_IN,
      CURB_IN,
      _shoulderCol,
      _below
    );
    emitBand(builder, _pJoint, _qJoint, CURB_IN, DECK_HALF, _curbCol, _below);

    // Sloped gravel verge skirts on ground stretches (omitted at bridges,
    // crossing boxes, slip-road mouths, and airport access-road turnoffs)
    const groundOk = !pos.needsPilings && !inBox;
    const leftVerge =
      groundOk && !leftSlip && !nearAccessRoad(leftEdgeX, leftEdgeZ);
    const rightVerge =
      groundOk && !rightSlip && !nearAccessRoad(rightEdgeX, rightEdgeZ);
    emitSide(
      builder,
      _pJoint,
      _qJoint,
      -1,
      DECK_HALF,
      VERGE_W,
      leftVerge,
      _vergeCol,
      _slabCol,
      _below
    );
    emitSide(
      builder,
      _pJoint,
      _qJoint,
      1,
      DECK_HALF,
      VERGE_W,
      rightVerge,
      _vergeCol,
      _slabCol,
      _below
    );
  }
}

function polylineRight(pts, idx, out) {
  const prev = pts[Math.max(0, idx - 1)];
  const next = pts[Math.min(pts.length - 1, idx + 1)];
  const dx = next.x - prev.x;
  const dz = next.z - prev.z;
  const len = Math.hypot(dx, dz) || 1;
  out[0] = -dz / len;
  out[1] = dx / len;
}

/** Appends a chunk's slip-road segments to `builder` in tile-local space. */
export function addSlipRoadRibbon(
  builder,
  {
    pieces,
    tileOriginX,
    tileOriginZ,
    roadAsphaltAt,
    roadVergeAt,
    roadPaintAt,
    slipFadeAt,
    getElevation,
  }
) {
  for (let i = 0; i < pieces.length; i++) {
    const {pts, idx} = pieces[i];
    const a = pts[idx];
    const b = pts[idx + 1];
    const mx = (a.x + b.x) * 0.5;
    const mz = (a.z + b.z) * 0.5;
    const my = (a.y + b.y) * 0.5;
    polylineRight(pts, idx, _r0);
    polylineRight(pts, idx + 1, _r1);

    _pJoint.x = a.x - tileOriginX;
    _pJoint.y = a.y;
    _pJoint.z = a.z - tileOriginZ;
    _pJoint.rx = _r0[0];
    _pJoint.rz = _r0[1];

    _qJoint.x = b.x - tileOriginX;
    _qJoint.y = b.y;
    _qJoint.z = b.z - tileOriginZ;
    _qJoint.rx = _r1[0];
    _qJoint.rz = _r1[1];

    _below[0] = (_pJoint.x + _qJoint.x) * 0.5;
    _below[1] = (_pJoint.y + _qJoint.y) * 0.5 - 30;
    _below[2] = (_pJoint.z + _qJoint.z) * 0.5;

    _asphaltCol.copy(roadAsphaltAt(mx, mz));
    _curbCol.copy(_asphaltCol).multiplyScalar(0.86);
    _slabCol.copy(_asphaltCol).multiplyScalar(0.76);
    _vergeCol.copy(roadVergeAt(mx, mz));

    const fade = slipFadeAt(mx, mz);
    const hasLines = fade < 1;
    if (hasLines) {
      _edgeCol.copy(roadPaintAt(ROAD_PAINT.white, mx, mz, fade));
    }

    const rmx = (_r0[0] + _r1[0]) * 0.5;
    const rmz = (_r0[1] + _r1[1]) * 0.5;
    const lx = mx - rmx * SLIP_EDGE_LINE_X;
    const lz = mz - rmz * SLIP_EDGE_LINE_X;
    const rx = mx + rmx * SLIP_EDGE_LINE_X;
    const rz = mz + rmz * SLIP_EDGE_LINE_X;
    const leftOnHw =
      ChillFlightLogic.highwayDistance(lx, lz) <=
      ChillFlightLogic.ROAD_WIDTH + 1;
    const rightOnHw =
      ChillFlightLogic.highwayDistance(rx, rz) <=
      ChillFlightLogic.ROAD_WIDTH + 1;

    emitBand(
      builder,
      _pJoint,
      _qJoint,
      -SLIP_DECK_HALF,
      -SLIP_EDGE_OUT,
      _curbCol,
      _below
    );
    if (hasLines) {
      emitBand(
        builder,
        _pJoint,
        _qJoint,
        -SLIP_EDGE_OUT,
        -SLIP_EDGE_IN,
        leftOnHw ? _asphaltCol : _edgeCol,
        _below
      );
      emitBand(
        builder,
        _pJoint,
        _qJoint,
        -SLIP_EDGE_IN,
        SLIP_EDGE_IN,
        _asphaltCol,
        _below
      );
      emitBand(
        builder,
        _pJoint,
        _qJoint,
        SLIP_EDGE_IN,
        SLIP_EDGE_OUT,
        rightOnHw ? _asphaltCol : _edgeCol,
        _below
      );
    } else {
      emitBand(
        builder,
        _pJoint,
        _qJoint,
        -SLIP_EDGE_OUT,
        SLIP_EDGE_OUT,
        _asphaltCol,
        _below
      );
    }
    emitBand(
      builder,
      _pJoint,
      _qJoint,
      SLIP_EDGE_OUT,
      SLIP_DECK_HALF,
      _curbCol,
      _below
    );

    const onGround = !getElevation || my - getElevation(mx, mz) < 8;
    const leftVerge =
      onGround &&
      ChillFlightLogic.highwayDistance(
        mx - rmx * (SLIP_DECK_HALF + 3),
        mz - rmz * (SLIP_DECK_HALF + 3)
      ) >
        ChillFlightLogic.ROAD_WIDTH + 6;
    const rightVerge =
      onGround &&
      ChillFlightLogic.highwayDistance(
        mx + rmx * (SLIP_DECK_HALF + 3),
        mz + rmz * (SLIP_DECK_HALF + 3)
      ) >
        ChillFlightLogic.ROAD_WIDTH + 6;
    emitSide(
      builder,
      _pJoint,
      _qJoint,
      -1,
      SLIP_DECK_HALF,
      SLIP_VERGE_W,
      leftVerge,
      _vergeCol,
      _slabCol,
      _below
    );
    emitSide(
      builder,
      _pJoint,
      _qJoint,
      1,
      SLIP_DECK_HALF,
      SLIP_VERGE_W,
      rightVerge,
      _vergeCol,
      _slabCol,
      _below
    );
  }
}

/**
 * Merges chunk highway ribbons into 4x4-chunk tile meshes (one draw call per
 * active highway tile) and cleanly disposes geometries when chunks evict.
 */
export class HighwayRibbonBatch {
  constructor(material, tileSpan, chunkSize) {
    this.material = material;
    this.tileSpan = tileSpan;
    this.chunkSize = chunkSize;
    this.group = new THREE.Group();
    this.group.name = 'highway-ribbons';
    this.group.matrixAutoUpdate = false;
    this.group.updateMatrixWorld(true);
    this._chunks = new Map();
    this._tiles = new Map();
    this._dirty = new Set();
  }

  tileOrigin(cx, cz) {
    const tx = Math.floor(cx / this.tileSpan);
    const tz = Math.floor(cz / this.tileSpan);
    return {
      tx,
      tz,
      tileKey: `${tx},${tz}`,
      originX: tx * this.tileSpan * this.chunkSize,
      originZ: tz * this.tileSpan * this.chunkSize,
    };
  }

  setChunk(cx, cz, packed) {
    const chunkKey = `${cx},${cz}`;
    if (!packed) {
      this.removeChunk(cx, cz);
      return;
    }
    const {tx, tz, tileKey, originX, originZ} = this.tileOrigin(cx, cz);
    this._chunks.set(chunkKey, {tileKey, packed});
    let tile = this._tiles.get(tileKey);
    if (!tile) {
      tile = {
        tx,
        tz,
        originX,
        originZ,
        chunks: new Set(),
        mesh: null,
      };
      this._tiles.set(tileKey, tile);
    }
    tile.chunks.add(chunkKey);
    this._dirty.add(tileKey);
  }

  removeChunk(cx, cz) {
    const chunkKey = `${cx},${cz}`;
    const entry = this._chunks.get(chunkKey);
    if (!entry) return;
    this._chunks.delete(chunkKey);
    const tile = this._tiles.get(entry.tileKey);
    if (!tile) return;
    tile.chunks.delete(chunkKey);
    this._dirty.add(entry.tileKey);
  }

  flush() {
    if (this._dirty.size === 0) return;
    for (const tileKey of this._dirty) {
      const tile = this._tiles.get(tileKey);
      if (!tile) continue;
      if (tile.mesh) {
        this.group.remove(tile.mesh);
        tile.mesh.geometry.dispose();
        tile.mesh = null;
      }
      if (tile.chunks.size === 0) {
        this._tiles.delete(tileKey);
        continue;
      }
      let posLen = 0;
      let colLen = 0;
      for (const chunkKey of tile.chunks) {
        const {packed} = this._chunks.get(chunkKey);
        posLen += packed.pos.length;
        colLen += packed.col.length;
      }
      const pos = new Float32Array(posLen);
      const col = new Uint16Array(colLen);
      const nrm = new Int8Array(colLen);
      let pOff = 0;
      let cOff = 0;
      for (const chunkKey of tile.chunks) {
        const {packed} = this._chunks.get(chunkKey);
        pos.set(packed.pos, pOff);
        col.set(packed.col, cOff);
        nrm.set(packed.nrm, cOff);
        pOff += packed.pos.length;
        cOff += packed.col.length;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
      geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 4, true));
      geo.computeBoundingSphere();

      const mesh = new THREE.Mesh(geo, this.material);
      mesh.position.set(tile.originX, 0, tile.originZ);
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.frustumCulled = true;
      mesh.name = 'highway-ribbon-tile';
      this.group.add(mesh);
      // globalInstancer.group sets userData.staticMatrices = true, so
      // updateSceneMatrices skips it; compute matrixWorld explicitly here.
      mesh.updateMatrixWorld(true);
      tile.mesh = mesh;
    }
    this._dirty.clear();
  }

  clear() {
    for (const tile of this._tiles.values()) {
      if (tile.mesh) {
        this.group.remove(tile.mesh);
        tile.mesh.geometry.dispose();
        tile.mesh = null;
      }
    }
    this._chunks.clear();
    this._tiles.clear();
    this._dirty.clear();
  }
}
