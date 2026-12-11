// --- FLY TOGETHER: LOGIC ---
// The parts of flying together that don't touch the page (multiplayer.js has
// those): room codes, invite links, what goes in a position update, and
// smoothing other players' planes between updates. Pure, for Node tests
// (scripts/test-multiplayer.js).
//
// Smoothing: each player sends where they are ten times a second, stamped
// with their own clock. Their plane is drawn RENDER_DELAY_MS behind, on a
// curve through the updates either side of that moment (using each update's
// velocity and turn rate, so fast turns stay round), with a critically damped
// blend whenever a late update reshapes the curve. The delay covers late and
// bunched-up updates; past the last update it carries on for a moment, then
// waits.
import * as THREE from 'three';
import {readLed} from './follow-leader-logic.js';

// As the relay's (relay/src/rules.js; the test checks they match)
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 4;
export const MAX_PLAYERS = 4;
export const CLOSE = {
  full: 4001,
  notFound: 4004,
  taken: 4009,
  badRequest: 4000,
  tooFast: 4029,
};

// A ping to the relay, and its answer (the relay replies without waking the
// room; as the relay's, which the test checks)
export const PING = 'ping';
export const PONG = 'pong';

// How often a position update goes out (ms): 10 a second while flying, 1 a
// second while paused
export const SEND_INTERVAL_MS = 100;
export const PAUSED_SEND_INTERVAL_MS = 1000;
// How far behind other players are drawn (ms), so there's an update after
// the moment shown even when one is late
export const RENDER_DELAY_MS = 400;
// How long a plane carries on past its last update before it waits (ms)
const EXTRAPOLATE_MS = 1000;
// Faster than this between two updates is a warp, not flight (units/s; the
// jet tops out at 1100, about 1430 in a dive)
const WARP_SPEED = 3000;
const BUFFER_SIZE = 24;
// Time constant (s) for blending out any curve shift from a late update
const BLEND_TAU = 0.12;

// Bits of an update's `fl` (its `f` is the relay's: who sent it)
export const FLAGS = {
  smoke: 1,
  gear: 2,
  ground: 4,
  water: 8,
  paused: 16,
  crashed: 32,
  firing: 64,
};

/** A new room code from `rng` (Math.random or a seeded one). */
export function makeRoomCode(rng = Math.random) {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_ALPHABET[Math.floor(rng() * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

/** A typed code tidied up (case, spaces), or null if it can't be one. */
export function parseRoomCode(text) {
  const code = String(text || '')
    .replace(/[\s-]/g, '')
    .toUpperCase();
  if (code.length !== ROOM_CODE_LENGTH) return null;
  for (const c of code) if (!ROOM_CODE_ALPHABET.includes(c)) return null;
  return code;
}

/** A player's name as shown over their plane: up to 16 characters. */
export function cleanName(name) {
  return String(name || '')
    .replace(/\p{Cc}/gu, '')
    .trim()
    .slice(0, 16);
}

/** Default callsigns for pilots who haven't set a name. */
export const CALLSIGNS = [
  'Crane',
  'Egret',
  'Finch',
  'Flicker',
  'Gull',
  'Heron',
  'Jay',
  'Junco',
  'Kite',
  'Lark',
  'Magpie',
  'Merlin',
  'Piper',
  'Plover',
  'Puffin',
  'Robin',
  'Sparrow',
  'Starling',
  'Swift',
  'Tern',
  'Vesper',
  'Wren',
];

/** Picks a random callsign from the list. */
export function randomCallsign(random = Math.random) {
  return CALLSIGNS[Math.floor(random() * CALLSIGNS.length)];
}

/** The link that brings a friend into the room, in the same world. */
export function inviteUrl(base, code, seed) {
  const url = new URL(base);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', code);
  url.searchParams.set('seed', String(seed));
  return url.toString();
}

/**
 * The room an invite link (inviteUrl) brings you into, or null for any other
 * link. The app gets these when a chillflight.app link opens it.
 */
export function roomFromLink(link) {
  try {
    return parseRoomCode(new URL(link).searchParams.get('room'));
  } catch {
    return null;
  }
}

/** The relay address for a room. */
export function roomSocketUrl(relay, code, {mode, seed, name}) {
  const url = new URL(`${relay.replace(/\/+$/, '')}/room/${code}`);
  url.searchParams.set('mode', mode);
  url.searchParams.set('seed', String(seed));
  if (name) url.searchParams.set('name', name);
  return url.toString();
}

const round = (v, places) => {
  const k = 10 ** places;
  return Math.round(v * k) / k;
};

/** A position update: pos {x,y,z}, quat {x,y,z,w}, speed (multiplier). */
export function packState(ts, pos, quat, speed, flags) {
  return {
    t: 's',
    ts: Math.round(ts),
    p: [round(pos.x, 2), round(pos.y, 2), round(pos.z, 2)],
    q: [round(quat.x, 4), round(quat.y, 4), round(quat.z, 4), round(quat.w, 4)],
    v: round(speed, 3),
    fl: flags,
  };
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** An update as received, or null if it isn't a well-formed one. */
export function unpackState(msg) {
  if (!msg || msg.t !== 's' || !isNum(msg.ts) || !isNum(msg.v)) return null;
  if (!Array.isArray(msg.p) || msg.p.length !== 3 || !msg.p.every(isNum)) {
    return null;
  }
  if (!Array.isArray(msg.q) || msg.q.length !== 4 || !msg.q.every(isNum)) {
    return null;
  }
  const quat = new THREE.Quaternion(...msg.q);
  if (quat.lengthSq() < 0.5) return null;
  return {
    ts: msg.ts,
    pos: new THREE.Vector3(...msg.p),
    quat: quat.normalize(),
    speed: msg.v,
    flags: isNum(msg.fl) ? msg.fl : 0,
    vel: new THREE.Vector3(),
    angVel: new THREE.Vector3(),
  };
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _oldPos = new THREE.Vector3();
const _newPos = new THREE.Vector3();
const _oldVel = new THREE.Vector3();
const _newVel = new THREE.Vector3();
const _oldQuat = new THREE.Quaternion();
const _newQuat = new THREE.Quaternion();
const _dq = new THREE.Quaternion();
const _identityQuat = new THREE.Quaternion();

// Rotation vector (axis * angle, radians) from unit quaternion q0 to q1
function quatLog(q0, q1, out) {
  _dq.copy(q0).conjugate().multiply(q1);
  if (_dq.w < 0) _dq.set(-_dq.x, -_dq.y, -_dq.z, -_dq.w);
  const sinHalf = Math.hypot(_dq.x, _dq.y, _dq.z);
  const scale =
    sinHalf > 1e-6 ? (2 * Math.acos(Math.min(1, _dq.w))) / sinHalf : 2;
  return out.set(_dq.x * scale, _dq.y * scale, _dq.z * scale);
}

// Unit quaternion from rotation vector (axis * angle, radians)
function quatExp(vec, out) {
  const angle = vec.length();
  const half = angle * 0.5;
  const s = angle > 1e-6 ? Math.sin(half) / angle : 0.5;
  return out.set(vec.x * s, vec.y * s, vec.z * s, Math.cos(half));
}

/**
 * One other player's plane: their updates, and where to draw it now.
 * Times are ms; `localNow` is this device's clock (performance.now() or
 * Date.now(), the same one every call).
 */
export class PeerTrack {
  constructor() {
    this.buffer = [];
    // This device's clock minus theirs, plus the trip: targetOffset tracks the
    // smallest seen (creeping up slowly so a drifting clock is followed), and
    // offset slews smoothly toward it during sample() so playback never jumps
    this.offset = null;
    this.targetOffset = null;
    this.lastLocalNow = null;
    this.lastT = null;
    this.hasSampled = false;
    // Critically damped error offsets that absorb any curve change when an
    // update arrives late
    this.posOffset = new THREE.Vector3();
    this.velOffset = new THREE.Vector3();
    this.quatOffset = new THREE.Quaternion();
    this.sampledFlags = 0;
  }

  /** Adds an update (from unpackState) received at `localNow`. */
  push(s, localNow) {
    if (!s.angVel) s.angVel = new THREE.Vector3();
    const sample = localNow - s.ts;
    if (this.targetOffset === null) {
      this.targetOffset = sample;
      this.offset = sample;
    } else if (sample < this.targetOffset) {
      this.targetOffset = sample;
      if (!this.hasSampled) this.offset = sample;
    } else {
      this.targetOffset += (sample - this.targetOffset) * 0.01;
      if (!this.hasSampled) this.offset = this.targetOffset;
    }

    const last = this.buffer[this.buffer.length - 1];
    if (last) {
      if (s.ts <= last.ts) return; // late or repeated
      const dt = (s.ts - last.ts) / 1000;
      if (s.pos.distanceTo(last.pos) / dt > WARP_SPEED) {
        this.buffer.length = 0;
        this.posOffset.set(0, 0, 0);
        this.velOffset.set(0, 0, 0);
        this.quatOffset.identity();
        this.hasSampled = false;
      } else if (last.quat.dot(s.quat) < 0) {
        s.quat.set(-s.quat.x, -s.quat.y, -s.quat.z, -s.quat.w);
      }
    }

    const preserve = this.hasSampled && this.buffer.length > 0;
    if (preserve) {
      this.evalAt(this.lastT, _oldPos, _oldQuat, _oldVel);
      _oldPos.add(this.posOffset);
      _oldVel.add(this.velOffset);
      _oldQuat.multiply(this.quatOffset).normalize();
    }

    this.buffer.push(s);
    if (this.buffer.length > BUFFER_SIZE) this.buffer.shift();
    this.updateVelocities();

    if (preserve) {
      this.evalAt(this.lastT, _newPos, _newQuat, _newVel);
      this.posOffset.subVectors(_oldPos, _newPos);
      this.velOffset.subVectors(_oldVel, _newVel);
      this.quatOffset.copy(_newQuat).conjugate().multiply(_oldQuat).normalize();
      if (this.quatOffset.w < 0) {
        this.quatOffset.set(
          -this.quatOffset.x,
          -this.quatOffset.y,
          -this.quatOffset.z,
          -this.quatOffset.w
        );
      }
    }
  }

  // Each update's velocity (units/s) and angular velocity (rad/s) from its
  // neighbours: the curve's direction and turn rate through it
  updateVelocities() {
    const b = this.buffer;
    const n = b.length;
    for (let i = Math.max(0, n - 3); i < n; i++) {
      const cur = b[i];
      if (cur.flags & FLAGS.crashed) {
        cur.vel.set(0, 0, 0);
        cur.angVel.set(0, 0, 0);
        continue;
      }
      // Respawning out of FLAGS.crashed jumps to clear air overhead: don't
      // blend the crash site below into the post-respawn velocity
      const prev = i > 0 && !(b[i - 1].flags & FLAGS.crashed) ? b[i - 1] : cur;
      const next =
        i < n - 1 && !(b[i + 1].flags & FLAGS.crashed) ? b[i + 1] : cur;
      if (prev !== cur && next !== cur) {
        const dt0 = (cur.ts - prev.ts) / 1000;
        const dt1 = (next.ts - cur.ts) / 1000;
        const dt = dt0 + dt1;
        if (dt > 0 && dt0 > 0 && dt1 > 0) {
          _a.subVectors(cur.pos, prev.pos).divideScalar(dt0);
          _b.subVectors(next.pos, cur.pos).divideScalar(dt1);
          cur.vel
            .copy(_a)
            .multiplyScalar(dt1 / dt)
            .addScaledVector(_b, dt0 / dt);

          quatLog(prev.quat, cur.quat, _a).divideScalar(dt0);
          quatLog(cur.quat, next.quat, _b).divideScalar(dt1);
          cur.angVel
            .copy(_a)
            .multiplyScalar(dt1 / dt)
            .addScaledVector(_b, dt0 / dt);
        }
      } else {
        const dt = (next.ts - prev.ts) / 1000;
        if (dt > 0) {
          cur.vel.subVectors(next.pos, prev.pos).divideScalar(dt);
          quatLog(prev.quat, next.quat, cur.angVel).divideScalar(dt);
          if (i === n - 1 && prev !== cur && n >= 3) {
            const speed = cur.vel.length();
            if (speed > 0 && cur.vel.dot(prev.vel) > 0) {
              cur.vel.multiplyScalar(2).sub(prev.vel).setLength(speed);
            }
          }
        } else {
          cur.vel.set(0, 0, 0);
          cur.angVel.set(0, 0, 0);
        }
      }
    }
  }

  /** Whether any update has come in. */
  get ready() {
    return this.buffer.length > 0;
  }

  /** The newest update (for flags and speed). */
  get latest() {
    return this.buffer[this.buffer.length - 1] || null;
  }

  /**
   * Where the plane is at `localNow`: sets outPos and outQuat and returns
   * the speed then, or returns null before any update.
   */
  sample(localNow, outPos, outQuat) {
    const b = this.buffer;
    if (b.length === 0) return null;

    const dt = this.lastLocalNow === null ? 0 : localNow - this.lastLocalNow;
    this.lastLocalNow = localNow;

    if (!this.hasSampled || dt < 0 || dt > 500) {
      this.offset = this.targetOffset;
      this.lastT = localNow - this.offset - RENDER_DELAY_MS;
      this.hasSampled = true;
    } else if (dt > 0) {
      const offDiff = this.targetOffset - this.offset;
      if (Math.abs(offDiff) > 500) {
        this.offset = this.targetOffset;
      } else {
        const maxShift = dt * 0.03;
        this.offset += THREE.MathUtils.clamp(
          offDiff * 0.05,
          -maxShift,
          maxShift
        );
      }

      const dtSec = dt / 1000;
      const w = 1 / BLEND_TAU;
      const e = Math.exp(-w * dtSec);
      _a.copy(this.velOffset).addScaledVector(this.posOffset, w);
      this.posOffset.addScaledVector(_a, dtSec).multiplyScalar(e);
      this.velOffset.addScaledVector(_a, -w * dtSec).multiplyScalar(e);
      this.quatOffset.slerp(_identityQuat, 1 - e);
      this.lastT = localNow - this.offset - RENDER_DELAY_MS;
    }

    const prevCrashed = !!(this.sampledFlags & FLAGS.crashed);
    const speed = this.evalAt(this.lastT, outPos, outQuat);
    const nowCrashed = !!(this.sampledFlags & FLAGS.crashed);
    if (prevCrashed !== nowCrashed) {
      this.posOffset.set(0, 0, 0);
      this.velOffset.set(0, 0, 0);
      this.quatOffset.identity();
    }
    outPos.add(this.posOffset);
    outQuat.multiply(this.quatOffset).normalize();
    return speed;
  }

  evalAt(t, outPos, outQuat, outVel) {
    const b = this.buffer;
    if (t <= b[0].ts || b.length === 1) {
      const s = t <= b[0].ts ? b[0] : b[b.length - 1];
      this.sampledFlags = s.flags;
      return this.extrapolate(s, t, outPos, outQuat, outVel);
    }
    const last = b[b.length - 1];
    if (t >= last.ts) {
      this.sampledFlags = last.flags;
      return this.extrapolate(last, t, outPos, outQuat, outVel);
    }

    let i = b.length - 2;
    while (i > 0 && b[i].ts > t) i--;
    const s0 = b[i];
    const s1 = b[i + 1];
    this.sampledFlags = s0.flags;
    // Across the overhead respawn out of a crash, hold the crash site until
    // the respawn timestamp so the plane snaps overhead instead of rising up
    if (s0.flags & FLAGS.crashed && !(s1.flags & FLAGS.crashed)) {
      outPos.copy(s0.pos);
      outQuat.copy(s0.quat);
      if (outVel) outVel.set(0, 0, 0);
      return s0.speed;
    }
    const dt = (s1.ts - s0.ts) / 1000;
    const u = (t - s0.ts) / (s1.ts - s0.ts);
    // Cubic Hermite: through both updates, leaving and arriving at their
    // velocities and angular velocities
    const u2 = u * u;
    const u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1;
    const h10 = u3 - 2 * u2 + u;
    const h01 = -2 * u3 + 3 * u2;
    const h11 = u3 - u2;
    outPos
      .copy(s0.pos)
      .multiplyScalar(h00)
      .add(_a.copy(s0.vel).multiplyScalar(h10 * dt))
      .add(_b.copy(s1.pos).multiplyScalar(h01))
      .add(_a.copy(s1.vel).multiplyScalar(h11 * dt));

    if (outVel) {
      const dh00 = (6 * u2 - 6 * u) / dt;
      const dh10 = 3 * u2 - 4 * u + 1;
      const dh01 = (-6 * u2 + 6 * u) / dt;
      const dh11 = 3 * u2 - 2 * u;
      outVel
        .copy(s0.pos)
        .multiplyScalar(dh00)
        .addScaledVector(s0.vel, dh10)
        .addScaledVector(s1.pos, dh01)
        .addScaledVector(s1.vel, dh11);
    }

    quatLog(s0.quat, s1.quat, _c);
    _a.copy(_c)
      .multiplyScalar(h01)
      .addScaledVector(s0.angVel, h10 * dt)
      .addScaledVector(s1.angVel, h11 * dt);
    quatExp(_a, _dq);
    outQuat.copy(s0.quat).multiply(_dq).normalize();
    return s0.speed + (s1.speed - s0.speed) * u;
  }

  extrapolate(s, t, outPos, outQuat, outVel) {
    const rawAhead = (t - s.ts) / 1000;
    const ahead = THREE.MathUtils.clamp(rawAhead, 0, EXTRAPOLATE_MS / 1000);
    outPos.copy(s.pos).add(_a.copy(s.vel).multiplyScalar(ahead));
    if (outVel) {
      if (rawAhead >= 0 && rawAhead <= EXTRAPOLATE_MS / 1000) {
        outVel.copy(s.vel);
      } else {
        outVel.set(0, 0, 0);
      }
    }
    const rotAhead = Math.min(ahead, 0.25);
    quatExp(_a.copy(s.angVel).multiplyScalar(rotAhead), _dq);
    outQuat.copy(s.quat).multiply(_dq).normalize();
    return s.speed;
  }
}

// --- WING WAGGLE ---

// A wave to the others: the wings rock side to side a few times (H, or the
// wave button in the quick menu while in a room)
export const WAGGLE_MS = 1800;
const WAGGLE_PERIOD_MS = 600;
const WAGGLE_ROLL = 0.45; // radians at its widest

/** The waggle's roll (radians) `ms` after it started; 0 once it's over. */
export function waggleRoll(ms) {
  if (!(ms >= 0) || ms >= WAGGLE_MS) return 0;
  const swell = Math.sin((Math.PI * ms) / WAGGLE_MS);
  return WAGGLE_ROLL * swell * Math.sin((2 * Math.PI * ms) / WAGGLE_PERIOD_MS);
}

// --- TAG ---
// One player is "it" and chases the others; flying within TAG_RADIUS of one
// makes them it. A round lasts TAG_ROUND_MS, and everyone who isn't it
// scores points for each second they stay near whoever is (tagPointsRate):
// most points wins. Everyone flies the plane of whoever started the game,
// whoever is it can fly TAG_SPEED_BOOST faster, and everyone else has smoke
// forced on. Whoever is it decides the tag, on what their own screen shows,
// so nobody argues over lag; each player counts their own points and sends
// them with their position. Each change counts up `n`; a message with a
// lower count is old news, and two at once (two players starting a game) are
// settled by the sender's id, the same way on every screen.
//   {t: 'tag', it, plane, n, by, left, points}
//   it: who's it (null: game over); plane: locked plane; left: ms of the
//   round to go; points: {id: points} so far (at the end, the final score)
// mode: 'tag', 'pursuit' (reverse tag) or 'follow' (follow the leader,
// follow-leader-logic.js: `it` leads, and led lists who's had a turn)

// 117 m (1 unit is 1 m)
export const TAG_RADIUS = 117;
// After a tag, the new "it" waits this long before they can tag (ms), so
// the one who tagged them can get away
export const TAG_GRACE_MS = 4000;
// Top-speed multiplier for whoever is it (+15%)
export const TAG_SPEED_BOOST = 1.15;
// A friend not heard from for this long (a stalled connection) is drawn as
// a ghost and can't be tagged, until their updates come back (ms)
export const QUIET_MS = 3000;
// A round of tag (ms)
export const TAG_ROUND_MS = 2 * 60 * 1000;
// Points a second for staying within TAG_NEAR (583 m) of whoever's it, and
// fewer out to TAG_FAR (1,555 m)
export const TAG_NEAR = 583;
export const TAG_FAR = 1555;
export const TAG_NEAR_POINTS = 3;
export const TAG_FAR_POINTS = 1;
// When time's up, whoever's it ends the round this long after (ms), once
// everyone's last points have come in; anyone does, should they not have
export const TAG_END_MS = 1000;
export const TAG_END_LATE_MS = 4000;

// Reverse tag / police pursuit (#186): `it` is the lone fugitive (own livery,
// forced smoke) and everyone else is police in pursuit.
export const PURSUIT_GRACE_MS = 5000;
export const PURSUIT_BUST_POINTS = 60;
export const PURSUIT_EVADE_POINTS = 1;
export const PURSUIT_HEAT_POINTS = 3;
export const PURSUIT_PRESSURE_DIST = 650;
export const PURSUIT_PRESSURE_POINTS = 2;
export const PURSUIT_GETAWAY_BOOST = 1.12;
export const PURSUIT_CATCHUP_DIST = 1800;

export const NO_TAG = Object.freeze({
  mode: 'tag',
  it: null,
  plane: null,
  n: 0,
  by: '',
  bustedBy: '',
  road: null,
  dash: 0,
  led: Object.freeze([]),
  left: 0,
  points: Object.freeze({}),
});

// A buggy pursuit's highway (race-logic.js roadCourse's road: {n, a, d}), or
// null
function readRoad(road) {
  if (!road || typeof road !== 'object') return null;
  const {n, a, d} = road;
  if (!Number.isInteger(n) || n < 0 || !Number.isFinite(a)) return null;
  if (d !== 1 && d !== -1) return null;
  return {n, a, d};
}

// {id: points} from a message, keeping only sensible entries
function readPoints(map) {
  const out = {};
  if (map && typeof map === 'object' && !Array.isArray(map)) {
    for (const [k, v] of Object.entries(map)) {
      if (typeof v === 'number' && v >= 0 && Number.isFinite(v)) {
        out[k] = Math.floor(v);
      }
    }
  }
  return out;
}

/** A tag message tidied up, or null if it isn't one. */
export function readTag(msg) {
  if (!msg || !Number.isInteger(msg.n) || msg.n < 0) return null;
  if (msg.it !== null && typeof msg.it !== 'string') return null;
  const mode =
    msg.mode === 'pursuit' || msg.mode === 'follow' ? msg.mode : 'tag';
  const plane =
    msg.it && typeof msg.plane === 'string' && msg.plane
      ? tagPlane(msg.plane)
      : null;
  const left =
    typeof msg.left === 'number' && Number.isFinite(msg.left)
      ? Math.min(TAG_ROUND_MS, Math.max(0, Math.round(msg.left)))
      : msg.it
        ? TAG_ROUND_MS
        : 0;
  return {
    mode,
    it: msg.it,
    plane,
    n: msg.n,
    by: typeof msg.by === 'string' ? msg.by : '',
    bustedBy: typeof msg.bustedBy === 'string' ? msg.bustedBy : '',
    road: mode === 'pursuit' ? readRoad(msg.road) : null,
    // A pursuit starting from its dash to the crate: 1 someone got it, 2
    // nobody did (the closest goes on the run)
    dash:
      mode === 'pursuit' && (msg.dash === 1 || msg.dash === 2) ? msg.dash : 0,
    // Follow the leader: who's had their turn leading (follow-leader-logic.js)
    led: mode === 'follow' ? readLed(msg.led) : [],
    left,
    points: readPoints(msg.points),
  };
}

/**
 * The vehicle everyone uses in a game of tag started from `type`: the
 * starter's, so a game started from the buggy is played in buggies (planes
 * and buggies never mix, since a plane could swoop on a buggy at will).
 */
export function tagPlane(type) {
  return typeof type === 'string' ? type : 'biplane';
}

/**
 * Gentle spatial distance multiplier for faster aircraft (1.0 for biplane/buggy
 * up to 2.2 for jet) so Tag and Pursuit engagement rings stay playable at high speed.
 */
export function speedDistScale(topKts = 280) {
  return Math.min(2.2, Math.max(1, (topKts || 280) / 280));
}

/**
 * Tag / bust contact radius scaled gently by aircraft speed (117 m for
 * biplane/buggy up to 176 m for jet) so high-speed flybys register cleanly.
 */
export function tagRadiusFor(topKts = 280) {
  const s = Math.min(1.5, Math.max(1, Math.sqrt((topKts || 280) / 280)));
  return Math.round(TAG_RADIUS * s);
}

/** Points a second for being `dist` (units) from whoever's it. */
export function tagPointsRate(dist, topKts = 280) {
  const s = speedDistScale(topKts);
  if (dist <= TAG_NEAR * s) return TAG_NEAR_POINTS;
  if (dist <= TAG_FAR * s) return TAG_FAR_POINTS;
  return 0;
}

/**
 * Interceptor top-speed multiplier for police pursuers by active cop count:
 * brisk in 1v1 (+9%), gentler in 2v1 (+7%) and 3v1 (+6%) so packs cannot
 * swarm the fugitive on speed alone.
 */
export function pursuitCopBoost(copCount = 1) {
  if (copCount <= 1) return 1.09;
  if (copCount === 2) return 1.07;
  return 1.06;
}

/**
 * Top-speed multiplier in a pursuit round:
 * - Fugitive (`isRunner`): decaying getaway surge (1.12 -> 1.00) during the
 *   5 s grace window so a newly busted runner breaks clear of a scrum, then 1.0.
 * - Police (`!isRunner`): +15% catch-up tow only when stranded >1.8 km behind,
 *   else the pack-scaled interceptor boost (+6%..+9%).
 */
export function pursuitSpeedBoost({
  isRunner,
  sinceMs = Infinity,
  runnerDist = 0,
  copCount = 1,
}) {
  if (isRunner) {
    if (sinceMs >= 0 && sinceMs < PURSUIT_GRACE_MS) {
      const t = 1 - sinceMs / PURSUIT_GRACE_MS;
      return 1 + (PURSUIT_GETAWAY_BOOST - 1) * t;
    }
    return 1;
  }
  if (runnerDist > PURSUIT_CATCHUP_DIST) return TAG_SPEED_BOOST;
  return pursuitCopBoost(copCount);
}

/**
 * Points per second in a pursuit round:
 * - Fugitive (`isRunner`): +3 pts/s "under heat" when any cop is within
 *   TAG_FAR * scale, else +1 pt/s base; nothing off the highway in a
 *   buggy pursuit (`onRoad` false), so the chase stays on the road.
 * - Police (`!isRunner`): +2 pts/s hot-pursuit pressure within 650 m * scale.
 */
export function pursuitPointsRate({
  isRunner,
  nearestCopDist = Infinity,
  runnerDist = Infinity,
  onRoad = true,
  topKts = 280,
}) {
  const s = speedDistScale(topKts);
  if (isRunner) {
    if (!onRoad) return 0;
    return nearestCopDist <= TAG_FAR * s
      ? PURSUIT_HEAT_POINTS
      : PURSUIT_EVADE_POINTS;
  }
  return runnerDist <= PURSUIT_PRESSURE_DIST * s ? PURSUIT_PRESSURE_POINTS : 0;
}

/** Picks the starting fugitive deterministically from active seat `ids`. */
export function pickPursuitRunner(ids, random = Math.random) {
  const list = [...ids].sort();
  if (list.length === 0) return null;
  const idx = Math.min(
    list.length - 1,
    Math.max(0, Math.floor(random() * list.length))
  );
  return list[idx];
}

/** Formats milliseconds as m:ss (e.g. 0:14, 1:05), rounding up. */
export function formatTagTime(ms) {
  const sec = Math.max(0, Math.ceil((ms || 0) / 1000));
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

/**
 * Who won among `ids` ({id, ids, points}): the most points. Equal scores
 * share the win (`ids`); `id` is the first winner's. Null when fewer than
 * two players are there or nobody scored.
 */
export function tagWinner(points, ids) {
  const list = [...ids].sort();
  if (list.length < 2) return null;
  let best = 0;
  let winners = [];
  for (const id of list) {
    const p = points?.[id] || 0;
    if (p > best) {
      best = p;
      winners = [id];
    } else if (p === best && best > 0) {
      winners.push(id);
    }
  }
  if (winners.length === 0) return null;
  return {id: winners[0], ids: winners, points: best};
}

/** Whether tag state `next` replaces `cur`. */
export function isNewerTag(next, cur) {
  if (next.n !== cur.n) return next.n > cur.n;
  return next.by !== cur.by && next.by < cur.by;
}

/**
 * Who's it after `left` leaves while being it: the lowest id still here
 * (every screen picks the same one).
 */
export function nextIt(ids) {
  return [...ids].sort()[0] ?? null;
}

/**
 * The nearest player in reach of whoever is it, or null. `others` are
 * [{id, pos, paused?}], with `pos` as drawn on the tagger's screen. Paused
 * players are excluded.
 */
export function tagTarget(itPos, others, radius = TAG_RADIUS) {
  let best = null;
  let bestDist = radius;
  for (const o of others) {
    if (o.paused) continue;
    const d = itPos.distanceTo(o.pos);
    if (d < bestDist) {
      best = o.id;
      bestDist = d;
    }
  }
  return best;
}

/** Clamps a chosen local bot count to 1..MAX_PLAYERS - 1 (defaulting to full). */
export function clampBotCount(n) {
  const v = Number(n);
  return Number.isInteger(v) && v >= 1 && v < MAX_PLAYERS ? v : MAX_PLAYERS - 1;
}

/** How many bots to fly (0..MAX_PLAYERS - 1), capped by empty seats. */
export function wantedBotSeats(
  botsWanted,
  people,
  othersBots = 0,
  allowed = true
) {
  if (!allowed || !(botsWanted > 0)) return 0;
  return Math.min(botsWanted, Math.max(0, MAX_PLAYERS - people - othersBots));
}
