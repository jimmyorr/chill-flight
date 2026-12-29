// --- FIGHT FLIGHT: COMBAT LOGIC ---
// Pure math and state machines for aerial combat (fight.js runs the 3D
// visuals, HUD, audio and bot wiring): aircraft locking, health and
// regeneration, machine gun heat and fire cadence, lead-aim intercept and
// gimbaled assist, lock-on missile tracking, flare countermeasures, and
// swept-segment hit checks. Zero DOM or Three.js dependencies so
// scripts/test-fight.js can run it directly in Node.

import {readStar} from './keepaway-logic.js';

export const FIGHT = Object.freeze({
  MAX_HP: 100,
  REGEN_DELAY: 6.0, // seconds out of fire before health starts regenerating
  REGEN_RATE: 12, // HP per second once regenerating
  SPAWN_INVULN: 3.0, // seconds of post-respawn protection

  MG_FIRE_INTERVAL: 0.1, // 10 rounds/s
  MG_DAMAGE: 9,
  MG_SPEED: 1800, // units/s
  MG_LIFETIME: 1.2, // seconds (~2160 m reach)
  MG_HEAT_PER_SEC: 0.32, // ~3.1 s continuous fire to overheat
  MG_COOL_PER_SEC: 0.42,
  MG_OVERHEAT_RESET: 0.35, // locked out until cooled down to 35%
  MG_HIT_RADIUS: 22, // arcade aircraft fuselage + wing radius (units)
  MG_ASSIST_ANGLE_DEG: 7.0, // subtle nose-cone gimbal assist
  MG_ASSIST_RANGE: 1450,

  MISSILE_LOCK_ANGLE_DEG: 16,
  MISSILE_LOCK_MIN_RANGE: 140,
  MISSILE_LOCK_MAX_RANGE: 2200,
  MISSILE_LOCK_TIME: 1.4, // seconds in cone to reach solid lock
  MISSILE_LOCK_DECAY: 1.2, // lock decay per second when target slips out
  MISSILE_COOLDOWN: 9.0, // seconds between launches
  MISSILE_SPEED: 1450, // floor speed (units/s)
  MISSILE_SPEED_BOOST: 550, // added over shooter speed so diving jets outpace cleanly
  MISSILE_TURN_RATE: 2.4, // rad/s max homing turn rate
  MISSILE_LIFETIME: 6.5, // seconds
  MISSILE_HIT_RADIUS: 24,
  MISSILE_DAMAGE: 60,

  FLARE_COOLDOWN: 10.0, // seconds
  FLARE_ACTIVE_TIME: 1.8, // decoy window (seconds)
  FLARE_DECOY_RANGE: 650, // incoming missiles within this distance break lock

  BOT_RESPAWN_TIME: 2.3, // matches CRASH.DURATION (crash-logic.js)
  BOT_MG_RANGE: 950,
  BOT_MG_CONE_DEG: 10,
  BOT_MG_SPREAD: 0.075, // readable tracer scatter that punishes flying straight without laser-beaming
  BOT_MG_DAMAGE: 6,
  BOT_MISSILE_RANGE: 1750,
  BOT_MISSILE_CONE_DEG: 15,
  BOT_MISSILE_DAMAGE: 40,
  BOT_MISSILE_LOCK_TIME: 1.5, // bots must hold a target in missile cone before firing
  BOT_MISSILE_COOLDOWN: 14.0,
  BOT_FLARE_CHANCE: 0.35,
});

// Dogfight: a timed deathmatch in an arena
export const DOGFIGHT = Object.freeze({
  // A moment to get there, then 3, 2, 1
  SETTLE_MS: 1000,
  COUNT_MS: 3000,
  ROUND_MS: 180 * 1000,
  // Everyone starts on a ring this share of the arena's radius out, facing in
  RING: 0.6,
  // This much of the radius out counts as having left the fight
  LEFT: 1.5,
  // How high over the ground everyone starts, and the least the arena's
  // middle is above it
  HEIGHT: 200,
  // The fastest anyone flies in a fight (units/s)
  TOP_KTS: 440,
});

const DEG2RAD = Math.PI / 180;
export const MG_ASSIST_COS = Math.cos(FIGHT.MG_ASSIST_ANGLE_DEG * DEG2RAD);
export const MISSILE_LOCK_COS = Math.cos(
  FIGHT.MISSILE_LOCK_ANGLE_DEG * DEG2RAD
);

/**
 * The share of its top speed a plane has in a fight: jets are held to
 * DOGFIGHT.TOP_KTS, or their turns are so wide that nobody meets anybody.
 */
export function fightSpeed(topKts = 280) {
  return Math.min(1, DOGFIGHT.TOP_KTS / topKts);
}

export const NO_FIGHT = Object.freeze({
  active: false,
  mode: 'sandbox',
  plane: null,
  n: 0,
  by: '',
  // The arena: its middle and radius (null: none, an old game's endless fight)
  arena: null,
  // ms from when the message was read to Go
  go: 0,
  // Kills so far, or how it ended: {id: kills}
  kills: Object.freeze({}),
  // Waves: the place defended, which way from it the defenders line up
  // (rad), and how it ended ({won, wave})
  site: '',
  side: 0,
  result: null,
  // Keepaway: the star, for whoever joins partway (keepaway-logic.js)
  star: null,
});

// {id: kills} as someone sent them, with anything odd left out
function readKills(kills) {
  const out = {};
  if (!kills || typeof kills !== 'object') return out;
  for (const [id, n] of Object.entries(kills)) {
    if (Number.isInteger(n) && n > 0) out[id] = n;
  }
  return out;
}

function readArena(a) {
  if (!a || ![a.x, a.z, a.r].every(Number.isFinite) || a.r <= 0) return null;
  return {x: a.x, z: a.z, r: a.r};
}

/**
 * Where player `k` of `count` starts a dogfight: evenly round a ring, facing
 * the middle. {x, z, heading} (heading as the game has it: forward is
 * (-sin, -cos)).
 */
export function fightSpot(arena, k, count) {
  const a = (k / Math.max(1, count)) * Math.PI * 2;
  const d = arena.r * DOGFIGHT.RING;
  return {
    x: arena.x + Math.sin(a) * d,
    z: arena.z + Math.cos(a) * d,
    heading: a,
  };
}

/** Whether (x, z) is far enough out to have left the fight. */
export function outOfFight(arena, x, z) {
  return (
    !!arena && Math.hypot(x - arena.x, z - arena.z) > arena.r * DOGFIGHT.LEFT
  );
}

/** Standings from kills: [{id, kills, place}], most first; ties share a place. */
export function fightStandings(kills, ids) {
  const rows = ids
    .map((id) => ({id, kills: kills[id] || 0}))
    .sort((a, b) => b.kills - a.kills || (a.id < b.id ? -1 : 1));
  for (const r of rows) {
    r.place = 1 + rows.filter((o) => o.kills > r.kills).length;
  }
  return rows;
}

/**
 * Aircraft everyone uses in Fight Flight, locked to the starter's plane
 * like Race. Buggies switch to the jet so combat stays airborne.
 */
export function fightPlane(type) {
  if (typeof type !== 'string' || !type || type === 'buggy') return 'jet';
  return type;
}

/** Tidies an incoming fight session message, or returns null if invalid. */
export function readFight(msg) {
  if (!msg || !Number.isInteger(msg.n) || msg.n < 0) return null;
  const active = Boolean(msg.active);
  const mode = typeof msg.mode === 'string' && msg.mode ? msg.mode : 'sandbox';
  const plane = active ? fightPlane(msg.plane) : null;
  return {
    active,
    mode,
    plane,
    n: msg.n,
    by: typeof msg.by === 'string' ? msg.by : '',
    arena: active ? readArena(msg.arena) : null,
    go: active && Number.isFinite(msg.go) ? msg.go : 0,
    kills: readKills(msg.kills),
    site: typeof msg.site === 'string' ? msg.site.slice(0, 40) : '',
    side: Number.isFinite(msg.side) ? msg.side : 0,
    result:
      !active && msg.result && Number.isInteger(msg.result.wave)
        ? {won: msg.result.won === true, wave: msg.result.wave}
        : null,
    star: active ? readStar(msg.star) : null,
  };
}

/** Whether fight session state `next` supersedes `cur` (same tie-break as tag/race). */
export function isNewerFight(next, cur) {
  if (next.n !== cur.n) return next.n > cur.n;
  return next.by !== cur.by && next.by < cur.by;
}

/** Whether `attackerTeam` may damage `targetTeam` (null teams are free-for-all). */
export function canDamage(attackerTeam, targetTeam) {
  if (!attackerTeam || !targetTeam) return true;
  return attackerTeam !== targetTeam;
}

// --- HEALTH & REGENERATION ---

export function newHealthState(nowSec = 0, withInvuln = false) {
  return {
    hp: FIGHT.MAX_HP,
    lastHitAt: -Infinity,
    invulnUntil: withInvuln ? nowSec + FIGHT.SPAWN_INVULN : -Infinity,
    regenerating: false,
  };
}

export function resetHealth(hs, nowSec = 0, withInvuln = true) {
  hs.hp = FIGHT.MAX_HP;
  hs.lastHitAt = -Infinity;
  hs.invulnUntil = withInvuln ? nowSec + FIGHT.SPAWN_INVULN : -Infinity;
  hs.regenerating = false;
  return hs;
}

/**
 * Applies `amount` damage at `nowSec`. Ignored while invulnerable or already
 * at 0 HP. Returns {damaged, killed, hp}.
 */
export function applyDamage(hs, amount, nowSec) {
  if (!hs || !(amount > 0) || hs.hp <= 0 || nowSec < hs.invulnUntil) {
    return {damaged: false, killed: false, hp: hs ? hs.hp : 0};
  }
  hs.hp = Math.max(0, hs.hp - amount);
  hs.lastHitAt = nowSec;
  hs.regenerating = false;
  return {damaged: true, killed: hs.hp <= 0, hp: hs.hp};
}

/** Advances out-of-combat health regeneration by `dt` seconds. */
export function stepHealth(hs, dt, nowSec) {
  if (!hs || !(dt > 0) || hs.hp <= 0 || hs.hp >= FIGHT.MAX_HP) {
    if (hs) hs.regenerating = false;
    return hs?.hp ?? 0;
  }
  if (nowSec - hs.lastHitAt >= FIGHT.REGEN_DELAY) {
    hs.hp = Math.min(FIGHT.MAX_HP, hs.hp + FIGHT.REGEN_RATE * dt);
    hs.regenerating = hs.hp < FIGHT.MAX_HP;
  } else {
    hs.regenerating = false;
  }
  return hs.hp;
}

// --- WEAPONS & COUNTERMEASURES ---

export function newWeaponState() {
  return {
    heat: 0,
    overheated: false,
    mgCooldown: 0,
    missileCooldown: 0,
    flareCooldown: 0,
    flareActive: 0,
  };
}

/**
 * Advances machine gun cadence and heat by `dt`. Returns {fired, heat,
 * overheated}. `firing` is whether the trigger is held this frame.
 */
export function stepMachineGun(ws, firing, dt) {
  ws.mgCooldown = Math.max(0, ws.mgCooldown - dt);
  let fired = false;
  const wantFire = Boolean(firing) && !ws.overheated;
  if (wantFire) {
    ws.heat = Math.min(1, ws.heat + FIGHT.MG_HEAT_PER_SEC * dt);
    if (ws.heat >= 1) {
      ws.overheated = true;
    } else if (ws.mgCooldown <= 0) {
      ws.mgCooldown = FIGHT.MG_FIRE_INTERVAL;
      fired = true;
    }
  } else {
    ws.heat = Math.max(0, ws.heat - FIGHT.MG_COOL_PER_SEC * dt);
    if (ws.overheated && ws.heat <= FIGHT.MG_OVERHEAT_RESET) {
      ws.overheated = false;
    }
  }
  return {fired, heat: ws.heat, overheated: ws.overheated};
}

/**
 * Advances flare cooldown and active decoy window by `dt`. Returns true on
 * the frame flares deploy.
 */
export function stepFlares(ws, trigger, dt) {
  ws.flareCooldown = Math.max(0, ws.flareCooldown - dt);
  ws.flareActive = Math.max(0, ws.flareActive - dt);
  if (trigger && ws.flareCooldown <= 0) {
    ws.flareCooldown = FIGHT.FLARE_COOLDOWN;
    ws.flareActive = FIGHT.FLARE_ACTIVE_TIME;
    return true;
  }
  return false;
}

/** Advances missile cooldown timer. */
export function stepMissileCooldown(ws, dt) {
  ws.missileCooldown = Math.max(0, ws.missileCooldown - dt);
  return ws.missileCooldown;
}

// --- AIMING, LEAD PIP & MISSILE LOCK ---

/**
 * First-order intercept lead point for a bullet travelling at `bulletSpeed`
 * from `shooterPos` toward a target at `targetPos` moving at `targetVel`.
 */
export function computeLeadPoint(
  shooterPos,
  bulletSpeed,
  targetPos,
  targetVel
) {
  const rx = targetPos.x - shooterPos.x;
  const ry = targetPos.y - shooterPos.y;
  const rz = targetPos.z - shooterPos.z;
  const dist = Math.hypot(rx, ry, rz);
  if (dist < 1 || !(bulletSpeed > 1)) {
    return {x: targetPos.x, y: targetPos.y, z: targetPos.z, time: 0};
  }
  const vx = targetVel?.x || 0;
  const vy = targetVel?.y || 0;
  const vz = targetVel?.z || 0;
  // Solve |r + v*t|^2 = (s*t)^2 -> (v.v - s^2)t^2 + 2(r.v)t + r.r = 0
  const a = vx * vx + vy * vy + vz * vz - bulletSpeed * bulletSpeed;
  const b = 2 * (rx * vx + ry * vy + rz * vz);
  const c = rx * rx + ry * ry + rz * rz;
  let t = dist / bulletSpeed;
  if (Math.abs(a) < 1e-4) {
    if (b < -1e-4) t = -c / b;
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const sqrtD = Math.sqrt(disc);
      const t1 = (-b - sqrtD) / (2 * a);
      const t2 = (-b + sqrtD) / (2 * a);
      if (t1 > 0 && t2 > 0) t = Math.min(t1, t2);
      else if (t1 > 0) t = t1;
      else if (t2 > 0) t = t2;
    }
  }
  t = Math.max(0, Math.min(FIGHT.MG_LIFETIME, t));
  return {
    x: targetPos.x + vx * t,
    y: targetPos.y + vy * t,
    z: targetPos.z + vz * t,
    time: t,
  };
}

/**
 * Subtle gimbaled aim assist: if an enemy target's intercept point sits inside
 * the small nose cone (`assistCos`, `maxRange`), gently aims toward it;
 * otherwise returns the plane's straight `forward` unit vector.
 */
export function computeAimDirection(
  origin,
  forward,
  targets,
  shooterTeam = null,
  bulletSpeed = FIGHT.MG_SPEED,
  assistCos = MG_ASSIST_COS,
  maxRange = FIGHT.MG_ASSIST_RANGE
) {
  let bestDot = assistCos;
  let bestDir = null;
  for (const t of targets) {
    if (t.crashed || t.away || !canDamage(shooterTeam, t.team)) continue;
    const dx = t.x - origin.x;
    const dy = t.y - origin.y;
    const dz = t.z - origin.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 10 || dist > maxRange) continue;
    const lead = computeLeadPoint(origin, bulletSpeed, t, {
      x: t.vx || 0,
      y: t.vy || 0,
      z: t.vz || 0,
    });
    const lx = lead.x - origin.x;
    const ly = lead.y - origin.y;
    const lz = lead.z - origin.z;
    const lLen = Math.hypot(lx, ly, lz);
    if (lLen < 1) continue;
    const nx = lx / lLen;
    const ny = ly / lLen;
    const nz = lz / lLen;
    const dot = nx * forward.x + ny * forward.y + nz * forward.z;
    if (dot > bestDot) {
      bestDot = dot;
      bestDir = {x: nx, y: ny, z: nz, targetId: t.id};
    }
  }
  return bestDir || {x: forward.x, y: forward.y, z: forward.z, targetId: null};
}

export function newLockState() {
  return {
    targetId: null,
    progress: 0,
    locked: false,
  };
}

/**
 * Advances missile target acquisition by `dt`. Picks the enemy closest to the
 * boresight inside the lock cone and range, holding hysteresis on the current
 * target so lock progress doesn't flicker between two nearby planes.
 */
export function stepMissileLock(
  lockState,
  origin,
  forward,
  targets,
  dt,
  shooterTeam = null
) {
  let bestId = null;
  let bestScore = -Infinity;
  for (const t of targets) {
    if (t.crashed || t.away || !canDamage(shooterTeam, t.team)) continue;
    const dx = t.x - origin.x;
    const dy = t.y - origin.y;
    const dz = t.z - origin.z;
    const dist = Math.hypot(dx, dy, dz);
    if (
      dist < FIGHT.MISSILE_LOCK_MIN_RANGE ||
      dist > FIGHT.MISSILE_LOCK_MAX_RANGE
    ) {
      continue;
    }
    const dot = (dx * forward.x + dy * forward.y + dz * forward.z) / dist;
    if (dot < MISSILE_LOCK_COS) continue;
    // Slight preference for the target we're already locking
    const sticky = t.id === lockState.targetId ? 0.015 : 0;
    const score = dot + sticky;
    if (score > bestScore) {
      bestScore = score;
      bestId = t.id;
    }
  }

  if (bestId) {
    if (bestId !== lockState.targetId) {
      lockState.targetId = bestId;
      lockState.progress = 0;
    }
    lockState.progress = Math.min(
      1,
      lockState.progress + dt / FIGHT.MISSILE_LOCK_TIME
    );
  } else {
    lockState.progress = Math.max(
      0,
      lockState.progress - FIGHT.MISSILE_LOCK_DECAY * dt
    );
    if (lockState.progress <= 0) lockState.targetId = null;
  }
  lockState.locked = Boolean(lockState.targetId && lockState.progress >= 1);
  return lockState;
}

// --- SWEPT HIT DETECTION & HOMING MISSILE STEP ---

/** Squared shortest distance from point P to segment AB. */
export function segmentPointDistSq(ax, ay, az, bx, by, bz, px, py, pz) {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const lenSq = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (lenSq > 1e-8) {
    t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq;
    t = Math.max(0, Math.min(1, t));
  }
  const cx = ax + abx * t - px;
  const cy = ay + aby * t - py;
  const cz = az + abz * t - pz;
  return cx * cx + cy * cy + cz * cz;
}

/**
 * Advances a homing missile by `dt` seconds.
 * `missile`: {x, y, z, dx, dy, dz, speed, age, targetId, decoyPos}
 * `targetPos`: {x, y, z} or null if target is gone/crashed
 * `flarePos`: {x, y, z} or null if the target currently has active flares
 * Returns 'flying' | 'hit' | 'decoyed' | 'expired'.
 */
export function stepMissile(missile, targetPos, flarePos, dt) {
  missile.age += dt;
  if (missile.age >= FIGHT.MISSILE_LIFETIME) return 'expired';

  // Flare distraction: once a target pops flares within range, the missile
  // locks onto that decoy point and flies into it harmlessly
  if (!missile.decoyPos && flarePos) {
    const fdx = flarePos.x - missile.x;
    const fdy = flarePos.y - missile.y;
    const fdz = flarePos.z - missile.z;
    if (
      fdx * fdx + fdy * fdy + fdz * fdz <=
      FIGHT.FLARE_DECOY_RANGE * FIGHT.FLARE_DECOY_RANGE
    ) {
      missile.decoyPos = {x: flarePos.x, y: flarePos.y, z: flarePos.z};
      missile.targetId = null;
    }
  }

  const aim = missile.decoyPos || targetPos;
  if (aim) {
    const tx = aim.x - missile.x;
    const ty = aim.y - missile.y;
    const tz = aim.z - missile.z;
    const dist = Math.hypot(tx, ty, tz);
    if (dist > 1e-4) {
      const gx = tx / dist;
      const gy = ty / dist;
      const gz = tz / dist;
      const dot = Math.max(
        -1,
        Math.min(1, missile.dx * gx + missile.dy * gy + missile.dz * gz)
      );
      const angle = Math.acos(dot);
      const maxStep = FIGHT.MISSILE_TURN_RATE * dt;
      if (angle > 1e-4) {
        const blend = Math.min(1, maxStep / angle);
        const sinA = Math.sin(angle);
        const w0 = Math.sin((1 - blend) * angle) / sinA;
        const w1 = Math.sin(blend * angle) / sinA;
        const nx = missile.dx * w0 + gx * w1;
        const ny = missile.dy * w0 + gy * w1;
        const nz = missile.dz * w0 + gz * w1;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        missile.dx = nx / nLen;
        missile.dy = ny / nLen;
        missile.dz = nz / nLen;
      }
    }
  }

  const prevX = missile.x;
  const prevY = missile.y;
  const prevZ = missile.z;
  missile.x += missile.dx * missile.speed * dt;
  missile.y += missile.dy * missile.speed * dt;
  missile.z += missile.dz * missile.speed * dt;

  const hitR2 = FIGHT.MISSILE_HIT_RADIUS * FIGHT.MISSILE_HIT_RADIUS;
  if (missile.decoyPos) {
    if (
      segmentPointDistSq(
        prevX,
        prevY,
        prevZ,
        missile.x,
        missile.y,
        missile.z,
        missile.decoyPos.x,
        missile.decoyPos.y,
        missile.decoyPos.z
      ) <= hitR2
    ) {
      return 'decoyed';
    }
    return 'flying';
  }

  if (
    targetPos &&
    segmentPointDistSq(
      prevX,
      prevY,
      prevZ,
      missile.x,
      missile.y,
      missile.z,
      targetPos.x,
      targetPos.y,
      targetPos.z
    ) <= hitR2
  ) {
    return 'hit';
  }
  return 'flying';
}
