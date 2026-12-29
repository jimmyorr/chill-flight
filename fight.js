// --- FIGHT FLIGHT: COMBAT RUNTIME ---
// Weapons, health, lock-on missiles, flare countermeasures, 3D tracers,
// tactical HUD overlay, touch combat buttons, and bot weapon AI.
// Pure math and state machines live in fight-logic.js; room sync lives in
// multiplayer.js.
import * as THREE from 'three';
import {state} from './state.js';
import {hooks} from './hooks.js';
import {scene} from './scene.js';
import {camera, getCameraWorldPosition} from './sky.js';
import {BASE_FLIGHT_SPEED} from './constants.js';
import {planeGroup} from './airplane.js';
import {inputManager} from './game-input-bindings.js';
import {flareSmoke, propPuffs, scrapeSparks} from './particles.js';
import {
  playCombatExplosion,
  playFlarePop,
  playGunShot,
  playHitMarker,
  playLockTone,
  playMissileLaunch,
  playMissileWarning,
} from './sfx-events.js';
import {uiImpactHaptic, smashHaptic} from './haptics.js';
import {triggerCombatCrash} from './crash.js';
import {t} from './i18n.js';
import {
  FIGHT,
  applyDamage,
  canDamage,
  computeAimDirection,
  computeLeadPoint,
  newHealthState,
  newLockState,
  newWeaponState,
  resetHealth,
  segmentPointDistSq,
  stepFlares,
  stepHealth,
  stepMachineGun,
  stepMissile,
  stepMissileCooldown,
  stepMissileLock,
} from './fight-logic.js';
import {
  damageLandmark,
  getCombatTargets,
  getFightSession,
  getPeerName,
  recordFightKill,
  sendCombatMessage,
  setBotCrashed,
  setBotFightControl,
} from './multiplayer.js';

// --- POOLED 3D VISUALS ---

const MAX_TRACERS = 64;
const MAX_MISSILES = 16;
const MAX_FLARES = 36;
const FLARES_PER_BURST = 6;

const COLOR_SMOKE_DARK = new THREE.Color(0.24, 0.24, 0.26);
const COLOR_SMOKE_MISSILE = new THREE.Color(0.92, 0.93, 0.96);
const COLOR_FIRE_ORANGE = new THREE.Color(1.0, 0.52, 0.16);
const COLOR_FIRE_YELLOW = new THREE.Color(1.0, 0.85, 0.35);

const tracerGeo = new THREE.BoxGeometry(0.55, 0.55, 18);
const tracerFriendlyMat = new THREE.MeshBasicMaterial({
  color: 0xffe078,
  transparent: true,
  opacity: 0.95,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});
const tracerEnemyMat = new THREE.MeshBasicMaterial({
  color: 0xff6b45,
  transparent: true,
  opacity: 0.95,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});

const missileBodyGeo = new THREE.CylinderGeometry(0.45, 0.45, 6.2, 6);
missileBodyGeo.rotateX(Math.PI / 2);
const missileNoseGeo = new THREE.ConeGeometry(0.46, 1.8, 6);
missileNoseGeo.rotateX(-Math.PI / 2);
const missileFinGeo = new THREE.BoxGeometry(2.0, 0.14, 1.3);
const missileExhaustGeo = new THREE.ConeGeometry(0.75, 4.2, 6);
missileExhaustGeo.rotateX(Math.PI / 2);
const missileBodyMat = new THREE.MeshBasicMaterial({color: 0xf0f4f8});
const missileNoseMat = new THREE.MeshBasicMaterial({color: 0xe84848});
const missileFinMat = new THREE.MeshBasicMaterial({color: 0x303846});
const missileExhaustMat = new THREE.MeshBasicMaterial({
  color: 0xff9d3b,
  transparent: true,
  opacity: 0.9,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});

const flareGeo = new THREE.SphereGeometry(1.15, 6, 5);
const flareMat = new THREE.MeshBasicMaterial({
  color: 0xfff1c4,
  transparent: true,
  opacity: 0.96,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});

const combatRoot = new THREE.Group();
combatRoot.name = 'fightCombatRoot';
scene.add(combatRoot);

const tracerPool = [];
for (let i = 0; i < MAX_TRACERS; i++) {
  const mesh = new THREE.Mesh(tracerGeo, tracerFriendlyMat);
  mesh.visible = false;
  mesh.frustumCulled = false;
  combatRoot.add(mesh);
  tracerPool.push({
    active: false,
    mesh,
    ownerId: null,
    ownerTeam: null,
    isLocalAuth: false,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 0,
  });
}

function buildMissileMesh() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(missileBodyGeo, missileBodyMat);
  const nose = new THREE.Mesh(missileNoseGeo, missileNoseMat);
  nose.position.z = -4.0;
  const finH = new THREE.Mesh(missileFinGeo, missileFinMat);
  finH.position.z = 2.3;
  const finV = new THREE.Mesh(missileFinGeo, missileFinMat);
  finV.rotation.z = Math.PI / 2;
  finV.position.z = 2.3;
  const exhaust = new THREE.Mesh(missileExhaustGeo, missileExhaustMat);
  exhaust.position.z = 5.1;
  g.add(body, nose, finH, finV, exhaust);
  g.visible = false;
  g.frustumCulled = false;
  combatRoot.add(g);
  return g;
}

const missilePool = [];
for (let i = 0; i < MAX_MISSILES; i++) {
  missilePool.push({
    active: false,
    mesh: buildMissileMesh(),
    ownerId: null,
    ownerTeam: null,
    isLocalAuth: false,
    targetId: null,
    decoyPos: null,
    x: 0,
    y: 0,
    z: 0,
    dx: 0,
    dy: 0,
    dz: -1,
    speed: FIGHT.MISSILE_SPEED,
    age: 0,
    smokeAcc: 0,
  });
}

const flarePool = [];
for (let i = 0; i < MAX_FLARES; i++) {
  const mesh = new THREE.Mesh(flareGeo, flareMat);
  mesh.visible = false;
  mesh.frustumCulled = false;
  combatRoot.add(mesh);
  flarePool.push({
    active: false,
    mesh,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 0,
    life: 2.0,
    smokeAcc: 0,
  });
}

// --- HUD DOM ELEMENTS ---

const hudRoot = document.getElementById('fight-hud');
const crosshairEl = document.getElementById('fight-crosshair');
const hitMarkerEl = document.getElementById('fight-hitmarker');
const lockBoxEl = document.getElementById('fight-lock-box');
const lockRingEl = document.getElementById('fight-lock-ring');
const lockLabelEl = document.getElementById('fight-lock-label');
const leadPipEl = document.getElementById('fight-lead-pip');
const warningEl = document.getElementById('fight-missile-warning');
const vignetteEl = document.getElementById('fight-vignette');
const hpFillEl = document.getElementById('fight-hp-fill');
const hpTextEl = document.getElementById('fight-hp-text');
const heatFillEl = document.getElementById('fight-heat-fill');
const heatLabelEl = document.getElementById('fight-heat-label');
const mslPillEl = document.getElementById('fight-msl-pill');
const mslStateEl = document.getElementById('fight-msl-state');
const flrPillEl = document.getElementById('fight-flr-pill');
const flrStateEl = document.getElementById('fight-flr-state');
const feedEl = document.getElementById('fight-kill-feed');
const touchControlsEl = document.getElementById('fight-touch-controls');
const touchMgBtn = document.getElementById('fight-btn-mg');
const touchMslBtn = document.getElementById('fight-btn-msl');
const touchFlrBtn = document.getElementById('fight-btn-flr');

// --- RUNTIME STATE ---

const myHealth = newHealthState();
const myWeapons = newWeaponState();
const myLock = newLockState();
const peerHealth = new Map(); // id -> HealthState
const botAI = new Map(); // id -> {weapons, burstTimer, burstOn, missileCd, flareChecked}
const remoteFireTimers = new Map(); // id -> seconds until next remote tracer visual
const activeFlares = new Map(); // ownerId -> {x, y, z, until}
const damageSmokeTimers = new Map(); // id -> seconds until next smoke puff

let myTeam = null;
let wasLocalCrashed = false;
let gunSide = 1; // alternates left/right wing muzzle
let hitMarkerTimer = 0;
let hitMarkerKill = false;
let damageFlash = 0;
let lockToneTimer = 0;
let warnBeepTimer = 0;
let mySmokeTimer = 0;
let landmarkSmokeTimer = 0;

// Reusable scratch vectors (zero per-frame heap churn)
const _quat = new THREE.Quaternion();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _tmp = new THREE.Vector3();
const _proj = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _mDir = new THREE.Vector3();
const _zAxis = new THREE.Vector3(0, 0, -1);

function nowSeconds() {
  return performance.now() * 0.001;
}

function getOrCreateHealth(id, nowSec) {
  let hs = peerHealth.get(id);
  if (!hs) {
    hs = newHealthState(nowSec, false);
    peerHealth.set(id, hs);
  }
  return hs;
}

function getOrCreateBotAI(id) {
  let ai = botAI.get(id);
  if (!ai) {
    ai = {
      weapons: newWeaponState(),
      burstTimer: 0.9 + Math.random() * 1.1,
      burstOn: false,
      missileCd: 10 + Math.random() * 10,
      lockTargetId: null,
      lockTime: 0,
      flareChecked: new Set(),
    };
    botAI.set(id, ai);
  }
  return ai;
}

function clearCombatVisuals() {
  for (const b of tracerPool) {
    b.active = false;
    b.mesh.visible = false;
  }
  for (const m of missilePool) {
    m.active = false;
    m.mesh.visible = false;
  }
  for (const f of flarePool) {
    f.active = false;
    f.mesh.visible = false;
  }
  peerHealth.clear();
  botAI.clear();
  remoteFireTimers.clear();
  activeFlares.clear();
  damageSmokeTimers.clear();
  hitMarkerTimer = 0;
  damageFlash = 0;
  lockToneTimer = 0;
  warnBeepTimer = 0;
  state.fightFiring = false;
  if (feedEl) feedEl.replaceChildren();
}

function resetCombatSession() {
  clearCombatVisuals();
  const nowSec = nowSeconds();
  resetHealth(myHealth, nowSec, true);
  Object.assign(myWeapons, newWeaponState());
  Object.assign(myLock, newLockState());
  myTeam = null;
  wasLocalCrashed = state.isCrashed;
  if (hudRoot) hudRoot.hidden = !state.fightActive;
  if (touchControlsEl) touchControlsEl.hidden = !state.fightActive;
}

function pushKillFeed(killerName, victimName, isMyKill) {
  if (!feedEl) return;
  const item = document.createElement('div');
  item.className = isMyKill ? 'fight-feed-item mine' : 'fight-feed-item';
  item.textContent = t('{killer} downed {victim}', {
    killer: killerName,
    victim: victimName,
  });
  feedEl.prepend(item);
  while (feedEl.children.length > 3) feedEl.lastElementChild?.remove();
  setTimeout(() => {
    item.classList.add('fade');
    setTimeout(() => item.remove(), 350);
  }, 4000);
}

// --- SPAWNERS ---

function spawnTracer({
  ownerId,
  ownerTeam,
  isLocalAuth,
  damage = FIGHT.MG_DAMAGE,
  x,
  y,
  z,
  dx,
  dy,
  dz,
  speed = FIGHT.MG_SPEED,
  friendlyVisual = false,
}) {
  let slot = null;
  for (let i = 0; i < tracerPool.length; i++) {
    if (!tracerPool[i].active) {
      slot = tracerPool[i];
      break;
    }
  }
  if (!slot) slot = tracerPool[0];
  slot.active = true;
  slot.ownerId = ownerId;
  slot.ownerTeam = ownerTeam;
  slot.isLocalAuth = isLocalAuth;
  slot.damage = damage;
  slot.x = x;
  slot.y = y;
  slot.z = z;
  slot.vx = dx * speed;
  slot.vy = dy * speed;
  slot.vz = dz * speed;
  slot.age = 0;
  slot.mesh.material = friendlyVisual ? tracerFriendlyMat : tracerEnemyMat;
  slot.mesh.position.set(x, y, z);
  _mDir.set(dx, dy, dz).normalize();
  slot.mesh.quaternion.setFromUnitVectors(_zAxis, _mDir);
  slot.mesh.visible = true;
}

function spawnMissile({
  ownerId,
  ownerTeam,
  isLocalAuth,
  damage = FIGHT.MISSILE_DAMAGE,
  targetId,
  x,
  y,
  z,
  dx,
  dy,
  dz,
  speed,
}) {
  let slot = null;
  for (let i = 0; i < missilePool.length; i++) {
    if (!missilePool[i].active) {
      slot = missilePool[i];
      break;
    }
  }
  if (!slot) slot = missilePool[0];
  const len = Math.hypot(dx, dy, dz) || 1;
  slot.active = true;
  slot.ownerId = ownerId;
  slot.ownerTeam = ownerTeam;
  slot.isLocalAuth = isLocalAuth;
  slot.damage = damage;
  slot.targetId = targetId;
  slot.decoyPos = null;
  slot.x = x;
  slot.y = y;
  slot.z = z;
  slot.dx = dx / len;
  slot.dy = dy / len;
  slot.dz = dz / len;
  slot.speed = speed;
  slot.age = 0;
  slot.smokeAcc = 0;
  slot.mesh.position.set(x, y, z);
  _mDir.set(slot.dx, slot.dy, slot.dz);
  slot.mesh.quaternion.setFromUnitVectors(_zAxis, _mDir);
  slot.mesh.visible = true;
}

function spawnFlareBurst(ownerId, x, y, z, vx, vy, vz, nowSec, audible) {
  activeFlares.set(ownerId, {
    x,
    y,
    z,
    until: nowSec + FIGHT.FLARE_ACTIVE_TIME,
  });
  let spawned = 0;
  for (let i = 0; i < flarePool.length && spawned < FLARES_PER_BURST; i++) {
    const f = flarePool[i];
    if (f.active) continue;
    const spread = (spawned / (FLARES_PER_BURST - 1) - 0.5) * 2;
    const angle = spread * 1.15;
    const speedOut = 32 + Math.abs(spread) * 22;
    f.active = true;
    f.x = x;
    f.y = y - 1.2;
    f.z = z;
    f.vx =
      vx * 0.35 + Math.cos(angle) * speedOut * (spawned % 2 === 0 ? 1 : -1);
    f.vy = vy * 0.25 - 14 - (spawned % 3) * 6;
    f.vz = vz * 0.35 + Math.sin(angle) * speedOut;
    f.age = 0;
    f.life = 1.65 + (spawned % 3) * 0.25;
    f.smokeAcc = 0;
    f.mesh.position.set(f.x, f.y, f.z);
    f.mesh.scale.setScalar(1);
    f.mesh.visible = true;
    spawned++;
  }
  if (audible) {
    const dist = getCameraWorldPosition().distanceTo(_tmp.set(x, y, z));
    if (dist < 1400) playFlarePop(dist > 80);
  }
}

function spawnHitEffects(x, y, z, big) {
  scrapeSparks(x, y, z, 0, 1, 0, 0, big ? 110 : 55, big ? 36 : 12);
  if (big) {
    propPuffs(x, y, z, 7, 6, COLOR_FIRE_ORANGE, 28, 12, 4.5);
    propPuffs(x, y + 1, z, 5, 4, COLOR_FIRE_YELLOW, 20, 9, 3.2);
    propPuffs(x, y + 2, z, 6, 5, COLOR_SMOKE_DARK, 16, 11, 6.5);
    const dist = getCameraWorldPosition().distanceTo(_tmp.set(x, y, z));
    playCombatExplosion(dist);
  } else {
    propPuffs(x, y, z, 2, 2, COLOR_SMOKE_DARK, 12, 5, 3.5);
  }
}

// --- DAMAGE APPLICATION ---

function applyLocalDamage(amount, attackerId, weapon, nowSec) {
  if (state.isCrashed || state.isFreeCamera) return;
  if (!getFightSession()?.live) return;
  const res = applyDamage(myHealth, amount, nowSec);
  if (!res.damaged) return;
  damageFlash = Math.min(1, damageFlash + (weapon === 'msl' ? 0.95 : 0.42));
  state.impactShake = Math.max(
    state.impactShake || 0,
    weapon === 'msl' ? 1.8 : 0.45
  );
  if (weapon === 'msl') smashHaptic(true);
  else uiImpactHaptic('MEDIUM');

  if (res.killed) {
    const pos = planeGroup.position;
    spawnHitEffects(pos.x, pos.y, pos.z, true);
    triggerCombatCrash();
    const id = getFightSession().roomId;
    countDown(id, attackerId);
    sendCombatMessage({t: 'down', id, by: attackerId});
  }
}

// Someone's down: the kill counts, on every device, when the one flying them
// says so, so everyone has the same score
function countDown(victimId, killerId) {
  const me = getFightSession()?.roomId;
  const mine = killerId === me;
  const name = (id) => (id === me ? t('You') : getPeerName(id));
  recordFightKill(killerId);
  pushKillFeed(name(killerId), name(victimId), mine);
  if (mine) {
    hitMarkerTimer = 0.34;
    hitMarkerKill = true;
    playHitMarker(true);
    uiImpactHaptic('HEAVY');
  }
}

// One of this player's bots is down
function downBot(bot, hs, killerId, nowSec) {
  setBotCrashed(bot.id);
  resetHealth(hs, nowSec + FIGHT.BOT_RESPAWN_TIME, true);
  countDown(bot.id, killerId);
  sendCombatMessage({t: 'down', id: bot.id, by: killerId});
}

function registerHitOnTarget(
  target,
  amount,
  attackerId,
  weapon,
  session,
  nowSec
) {
  if (!session.live) return;
  const isMyShot = attackerId === session.roomId;
  const hs = getOrCreateHealth(target.id, nowSec);
  const res = target.isOwnedBot
    ? applyDamage(hs, amount * target.frail, nowSec)
    : guessDamage(hs, amount * target.frail, nowSec);
  if (!res.damaged) return;

  spawnHitEffects(target.x, target.y, target.z, weapon === 'msl' || res.killed);
  if (isMyShot && !res.killed) {
    hitMarkerTimer = 0.16;
    hitMarkerKill = false;
    playHitMarker(false);
    uiImpactHaptic('LIGHT');
  }

  if (target.isOwnedBot) {
    if (res.killed) downBot(target, hs, attackerId, nowSec);
  } else {
    // Remote player or remote bot: notify over relay (shooter-authoritative)
    sendCombatMessage({
      t: 'hit',
      to: target.id,
      from: attackerId,
      dmg: Math.round(amount),
      w: weapon,
    });
  }
}

// Damage to someone flown on another device: a guess, for their health bar.
// It never takes the last of it, since only they can say they're down
function guessDamage(hs, amount, nowSec) {
  if (hs.hp <= 0 || nowSec < hs.invulnUntil) return NO_DAMAGE;
  hs.hp = Math.max(1, hs.hp - amount);
  hs.lastHitAt = nowSec;
  hs.regenerating = false;
  return SOME_DAMAGE;
}
const NO_DAMAGE = Object.freeze({damaged: false, killed: false});
const SOME_DAMAGE = Object.freeze({damaged: true, killed: false});

// --- NETWORK MESSAGE HANDLER ---

function handleCombatMessage(msg) {
  const session = getFightSession();
  if (!session) return;
  const nowSec = nowSeconds();
  const targets = getCombatTargets();

  if (msg.t === 'hit') {
    const dmg = Number(msg.dmg);
    if (!Number.isFinite(dmg) || dmg <= 0 || dmg > 150) return;
    const attackerId = typeof msg.from === 'string' ? msg.from : msg.f;
    const weapon = msg.w === 'msl' ? 'msl' : 'mg';
    if (msg.to === session.roomId) {
      applyLocalDamage(dmg, attackerId, weapon, nowSec);
      return;
    }
    const owned = targets.find((tg) => tg.id === msg.to && tg.isOwnedBot);
    if (owned) {
      const hs = getOrCreateHealth(owned.id, nowSec);
      const res = applyDamage(hs, dmg * owned.frail, nowSec);
      if (res.damaged) {
        spawnHitEffects(
          owned.x,
          owned.y,
          owned.z,
          weapon === 'msl' || res.killed
        );
      }
      if (res.killed) downBot(owned, hs, attackerId, nowSec);
      return;
    }
    // Remote-on-remote hit: update local HP bar estimate
    const remote = targets.find((tg) => tg.id === msg.to);
    if (remote) {
      const hs = getOrCreateHealth(remote.id, nowSec);
      guessDamage(hs, dmg * remote.frail, nowSec);
    }
  } else if (msg.t === 'down') {
    // Only whoever flies them can say so
    if (typeof msg.id !== 'string' || typeof msg.by !== 'string') return;
    if (msg.id !== msg.f && !msg.id.startsWith(`${msg.f}~`)) return;
    const victim = targets.find((tg) => tg.id === msg.id);
    if (victim) spawnHitEffects(victim.x, victim.y, victim.z, true);
    countDown(msg.id, msg.by);
  } else if (msg.t === 'msl') {
    if (
      !Array.isArray(msg.p) ||
      msg.p.length !== 3 ||
      !Array.isArray(msg.d) ||
      msg.d.length !== 3
    ) {
      return;
    }
    const [x, y, z] = msg.p;
    const [dx, dy, dz] = msg.d;
    if (![x, y, z, dx, dy, dz].every(Number.isFinite)) return;
    const spd =
      Number.isFinite(msg.v) && msg.v > 200 ? msg.v : FIGHT.MISSILE_SPEED;
    const ownerId = typeof msg.from === 'string' ? msg.from : msg.f;
    spawnMissile({
      ownerId,
      ownerTeam: null,
      isLocalAuth: false,
      targetId: typeof msg.to === 'string' ? msg.to : null,
      x,
      y,
      z,
      dx,
      dy,
      dz,
      speed: spd,
    });
    const dist = getCameraWorldPosition().distanceTo(_tmp.set(x, y, z));
    if (dist < 1600) playMissileLaunch(true);
  } else if (msg.t === 'flr') {
    if (!Array.isArray(msg.p) || msg.p.length !== 3) return;
    const [x, y, z] = msg.p;
    const [vx, vy, vz] = Array.isArray(msg.v) ? msg.v : [0, 0, 0];
    if (![x, y, z].every(Number.isFinite)) return;
    const ownerId = typeof msg.from === 'string' ? msg.from : msg.f;
    spawnFlareBurst(
      ownerId,
      x,
      y,
      z,
      Number(vx) || 0,
      Number(vy) || 0,
      Number(vz) || 0,
      nowSec,
      true
    );
  }
}

hooks.onCombatMessage = handleCombatMessage;
hooks.onFightChange = () => resetCombatSession();
hooks.onStarTaken = (id) => {
  const me = id === getFightSession()?.roomId;
  resetHealth(me ? myHealth : getOrCreateHealth(id, 0), nowSeconds(), true);
};
hooks.getPeerHp = (id) => {
  if (!state.fightActive) return null;
  const hs = peerHealth.get(id);
  return hs ? hs.hp : FIGHT.MAX_HP;
};

// --- SCREEN PROJECTION HELPER ---

function projectToScreen(x, y, z) {
  _proj.set(x, y, z).project(camera);
  if (_proj.z > 1) return null; // behind camera
  const sx = (_proj.x * 0.5 + 0.5) * window.innerWidth;
  const sy = (-_proj.y * 0.5 + 0.5) * window.innerHeight;
  return {sx, sy};
}

// --- TOUCH BUTTON WIRING ---

if (touchMgBtn) {
  const startMg = (e) => {
    e.preventDefault();
    e.stopPropagation();
    inputManager.state.combat.mgTouch = true;
    touchMgBtn.classList.add('pressed');
  };
  const endMg = (e) => {
    e.preventDefault();
    e.stopPropagation();
    inputManager.state.combat.mgTouch = false;
    touchMgBtn.classList.remove('pressed');
  };
  touchMgBtn.addEventListener('pointerdown', startMg);
  touchMgBtn.addEventListener('pointerup', endMg);
  touchMgBtn.addEventListener('pointercancel', endMg);
  touchMgBtn.addEventListener('pointerleave', endMg);
}
if (touchMslBtn) {
  touchMslBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    inputManager.state.combat.missilePressed = true;
  });
}
if (touchFlrBtn) {
  touchFlrBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    inputManager.state.combat.flarePressed = true;
  });
}

// Sync initial state if ?fight=1 already started Fight Flight during module load
if (getFightSession()) resetCombatSession();

// --- PER-FRAME UPDATE ---

export function updateFight(delta) {
  const session = getFightSession();
  const active = Boolean(session && state.fightActive);

  if (!active) {
    if (hudRoot && !hudRoot.hidden) hudRoot.hidden = true;
    if (touchControlsEl && !touchControlsEl.hidden) {
      touchControlsEl.hidden = true;
    }
    state.fightFiring = false;
    return;
  }

  const dt = Math.min(delta, 0.1);
  const nowSec = nowSeconds();
  myTeam = session.team;
  const {landmark} = session;
  const hideHud = state.isVRPresenting || state.photoMode || state.isFreeCamera;
  if (hudRoot) hudRoot.hidden = hideHud;
  if (touchControlsEl) {
    touchControlsEl.hidden = hideHud || state.isPaused;
  }

  // Detect respawn completion -> restore full HP + spawn invulnerability
  if (wasLocalCrashed && !state.isCrashed) {
    resetHealth(myHealth, nowSec, true);
    myWeapons.heat = 0;
    myWeapons.overheated = false;
    myLock.targetId = null;
    myLock.progress = 0;
    myLock.locked = false;
  }
  wasLocalCrashed = state.isCrashed;

  // Step local health regeneration & clean expired flare decoys
  if (!state.isCrashed) stepHealth(myHealth, dt, nowSec);
  for (const [id, fl] of activeFlares) {
    if (nowSec >= fl.until) activeFlares.delete(id);
  }

  // Local aircraft pose and velocity
  const pos = planeGroup.position;
  planeGroup.getWorldQuaternion(_quat);
  _fwd.set(0, 0, -1).applyQuaternion(_quat).normalize();
  _right.set(1, 0, 0).applyQuaternion(_quat).normalize();
  _up.set(0, 1, 0).applyQuaternion(_quat).normalize();
  const units = BASE_FLIGHT_SPEED * 60;
  const mySpeed = (state.flightSpeedMultiplier || 0) * units;
  _vel.copy(_fwd).multiplyScalar(mySpeed);

  const targets = getCombatTargets();

  // Keep peer health states synced and regenerating
  for (const tg of targets) {
    const hs = getOrCreateHealth(tg.id, nowSec);
    if (tg.crashed) {
      hs.hp = 0;
    } else {
      if (hs.hp <= 0) resetHealth(hs, nowSec, true);
      else stepHealth(hs, dt, nowSec);
    }
  }

  // --- LOCAL WEAPONS & LOCK-ON ---

  const canAct =
    session.live && !state.isPaused && !state.isCrashed && !state.isFreeCamera;
  const combatIn = inputManager.state.combat;
  const armed = canAct && !session.unarmed;
  const wantMg =
    armed &&
    Boolean(
      combatIn.mgKey ||
      combatIn.mgMouse ||
      combatIn.mgGamepad ||
      combatIn.mgTouch
    );
  const wantMissile = armed && combatIn.missilePressed;
  const wantFlare = canAct && combatIn.flarePressed;
  combatIn.missilePressed = false;
  combatIn.flarePressed = false;

  // Machine gun
  const mg = stepMachineGun(myWeapons, wantMg, dt);
  state.fightFiring = wantMg && !myWeapons.overheated;
  if (mg.fired) {
    gunSide = -gunSide;
    const mx = pos.x + _right.x * (gunSide * 3.8) + _fwd.x * 6;
    const my = pos.y + _right.y * (gunSide * 3.8) + _fwd.y * 6;
    const mz = pos.z + _right.z * (gunSide * 3.8) + _fwd.z * 6;
    const bulletSpeed = Math.max(FIGHT.MG_SPEED, mySpeed + 950);
    const aim = computeAimDirection(
      {x: mx, y: my, z: mz},
      _fwd,
      targets,
      myTeam,
      bulletSpeed
    );
    spawnTracer({
      ownerId: session.roomId,
      ownerTeam: myTeam,
      isLocalAuth: true,
      x: mx,
      y: my,
      z: mz,
      dx: aim.x,
      dy: aim.y,
      dz: aim.z,
      speed: bulletSpeed,
      friendlyVisual: true,
    });
    playGunShot(false);
  }

  // Missile lock-on & launch
  stepMissileCooldown(myWeapons, dt);
  if (armed && myWeapons.missileCooldown <= 0) {
    stepMissileLock(myLock, pos, _fwd, targets, dt, myTeam);
  } else {
    myLock.targetId = null;
    myLock.progress = 0;
    myLock.locked = false;
  }

  // Subtle lock tone while acquiring / locked
  lockToneTimer = Math.max(0, lockToneTimer - dt);
  if (myLock.targetId && lockToneTimer <= 0) {
    playLockTone(myLock.locked);
    lockToneTimer = myLock.locked ? 0.19 : 0.36;
  }

  if (wantMissile && myLock.locked && myWeapons.missileCooldown <= 0) {
    myWeapons.missileCooldown = FIGHT.MISSILE_COOLDOWN;
    const mSpeed = Math.max(
      FIGHT.MISSILE_SPEED,
      mySpeed + FIGHT.MISSILE_SPEED_BOOST
    );
    const sx = pos.x + _fwd.x * 7 - _up.x * 2.2;
    const sy = pos.y + _fwd.y * 7 - _up.y * 2.2;
    const sz = pos.z + _fwd.z * 7 - _up.z * 2.2;
    spawnMissile({
      ownerId: session.roomId,
      ownerTeam: myTeam,
      isLocalAuth: true,
      targetId: myLock.targetId,
      x: sx,
      y: sy,
      z: sz,
      dx: _fwd.x,
      dy: _fwd.y,
      dz: _fwd.z,
      speed: mSpeed,
    });
    sendCombatMessage({
      t: 'msl',
      from: session.roomId,
      to: myLock.targetId,
      p: [
        Math.round(sx * 10) / 10,
        Math.round(sy * 10) / 10,
        Math.round(sz * 10) / 10,
      ],
      d: [
        Math.round(_fwd.x * 1000) / 1000,
        Math.round(_fwd.y * 1000) / 1000,
        Math.round(_fwd.z * 1000) / 1000,
      ],
      v: Math.round(mSpeed),
    });
    playMissileLaunch(false);
    uiImpactHaptic('MEDIUM');
    myLock.targetId = null;
    myLock.progress = 0;
    myLock.locked = false;
  }

  // Flares
  if (stepFlares(myWeapons, wantFlare, dt)) {
    const fx = pos.x - _fwd.x * 8;
    const fy = pos.y - _fwd.y * 8;
    const fz = pos.z - _fwd.z * 8;
    spawnFlareBurst(
      session.roomId,
      fx,
      fy,
      fz,
      _vel.x,
      _vel.y,
      _vel.z,
      nowSec,
      true
    );
    sendCombatMessage({
      t: 'flr',
      from: session.roomId,
      p: [
        Math.round(fx * 10) / 10,
        Math.round(fy * 10) / 10,
        Math.round(fz * 10) / 10,
      ],
      v: [Math.round(_vel.x), Math.round(_vel.y), Math.round(_vel.z)],
    });
    uiImpactHaptic('LIGHT');
  }

  // --- REMOTE TRACERS & OWNED BOT WEAPON AI ---

  const allTargetsWithMe = state.isCrashed
    ? targets
    : [
        ...targets,
        {
          id: session.roomId,
          name: session.name,
          team: myTeam,
          isBot: false,
          isOwnedBot: false,
          isLocalPlayer: true,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          vx: _vel.x,
          vy: _vel.y,
          vz: _vel.z,
          crashed: false,
          away: false,
        },
      ];

  // A raider's guns are for the landmark too
  const withLandmark = landmark
    ? [...allTargetsWithMe, landmark]
    : allTargetsWithMe;

  const botConeCos = Math.cos((FIGHT.BOT_MG_CONE_DEG * Math.PI) / 180);
  const botMissileConeCos = Math.cos(
    (FIGHT.BOT_MISSILE_CONE_DEG * Math.PI) / 180
  );

  for (const tg of targets) {
    if (tg.crashed || tg.away || !session.live) {
      if (tg.isOwnedBot) {
        setBotFightControl(tg.id, {firing: false, evade: false});
      }
      continue;
    }

    if (tg.isOwnedBot) {
      const ai = getOrCreateBotAI(tg.id);
      ai.missileCd = Math.max(0, ai.missileCd - dt);
      stepFlares(ai.weapons, false, dt);

      // Check incoming enemy missiles targeting this bot
      let incomingMissile = null;
      let incomingDist = Infinity;
      for (const m of missilePool) {
        if (!m.active || m.decoyPos || m.targetId !== tg.id) continue;
        const d = Math.hypot(m.x - tg.x, m.y - tg.y, m.z - tg.z);
        if (d < incomingDist) {
          incomingDist = d;
          incomingMissile = m;
        }
      }
      const evade = Boolean(incomingMissile && incomingDist < 1200);
      if (
        incomingMissile &&
        incomingDist < 540 &&
        ai.weapons.flareCooldown <= 0 &&
        !tg.raider &&
        !ai.flareChecked.has(incomingMissile)
      ) {
        ai.flareChecked.add(incomingMissile);
        if (ai.flareChecked.size > 16) ai.flareChecked.clear();
        if (Math.random() < FIGHT.BOT_FLARE_CHANCE) {
          stepFlares(ai.weapons, true, 0);
          spawnFlareBurst(
            tg.id,
            tg.x - tg.fx * 8,
            tg.y - tg.fy * 8,
            tg.z - tg.fz * 8,
            tg.vx,
            tg.vy,
            tg.vz,
            nowSec,
            true
          );
          sendCombatMessage({
            t: 'flr',
            from: tg.id,
            p: [Math.round(tg.x), Math.round(tg.y), Math.round(tg.z)],
            v: [Math.round(tg.vx), Math.round(tg.vy), Math.round(tg.vz)],
          });
        }
      }

      // Look for an enemy target inside forward MG cone and wider missile cone
      const botMgRange = Math.min(
        1500,
        Math.max(FIGHT.BOT_MG_RANGE, (tg.speed || 280) * 1.35)
      );
      let aimTarget = null;
      let aimDot = botConeCos;
      let missileTarget = null;
      let missileDot = botMissileConeCos;
      for (const other of withLandmark) {
        if (
          other.id === tg.id ||
          other.crashed ||
          other.away ||
          (session.prey !== null && other.id !== session.prey) ||
          !canDamage(tg.team, other.team)
        ) {
          continue;
        }
        const dx = other.x - tg.x;
        const dy = other.y - tg.y;
        const dz = other.z - tg.z;
        const d = Math.hypot(dx, dy, dz);
        if (d < 80 || d > FIGHT.BOT_MISSILE_RANGE) continue;
        const dot = (dx * tg.fx + dy * tg.fy + dz * tg.fz) / d;
        if (d <= botMgRange && dot > aimDot) {
          aimDot = dot;
          aimTarget = other;
        }
        if (d >= 300 && dot > missileDot && !tg.raider && !other.isLandmark) {
          missileDot = dot;
          missileTarget = other;
        }
      }

      // Burst cadence so bots fire readable bursts that punish flying straight
      ai.burstTimer -= dt;
      if (ai.burstTimer <= 0) {
        ai.burstOn = !ai.burstOn;
        ai.burstTimer = ai.burstOn
          ? 0.55 + Math.random() * 0.35
          : 0.85 + Math.random() * 0.55;
      }
      const botWantFire = Boolean(aimTarget && ai.burstOn);
      const bMg = stepMachineGun(ai.weapons, botWantFire, dt);
      setBotFightControl(tg.id, {
        firing: botWantFire && !ai.weapons.overheated,
        evade,
      });

      if (bMg.fired && aimTarget) {
        const bSpd = Math.max(FIGHT.MG_SPEED, tg.speed + 850);
        const lead = computeLeadPoint(tg, bSpd, aimTarget, {
          x: aimTarget.vx || 0,
          y: aimTarget.vy || 0,
          z: aimTarget.vz || 0,
        });
        // Readable scatter so enemy tracers streak past while rewarding evasion
        const spread = FIGHT.BOT_MG_SPREAD;
        let dx = lead.x - tg.x;
        let dy = lead.y - tg.y;
        let dz = lead.z - tg.z;
        const len = Math.hypot(dx, dy, dz) || 1;
        dx = dx / len + (Math.random() - 0.5) * spread;
        dy = dy / len + (Math.random() - 0.5) * spread;
        dz = dz / len + (Math.random() - 0.5) * spread;
        const nLen = Math.hypot(dx, dy, dz) || 1;
        spawnTracer({
          ownerId: tg.id,
          ownerTeam: tg.team,
          isLocalAuth: true,
          damage: FIGHT.BOT_MG_DAMAGE,
          x: tg.x + tg.fx * 7,
          y: tg.y + tg.fy * 7,
          z: tg.z + tg.fz * 7,
          dx: dx / nLen,
          dy: dy / nLen,
          dz: dz / nLen,
          speed: bSpd,
          friendlyVisual: !!myTeam && tg.team === myTeam,
        });
        const camD = getCameraWorldPosition().distanceTo(
          _tmp.set(tg.x, tg.y, tg.z)
        );
        if (camD < 650) playGunShot(true);
      }

      // Bots must hold a target in their missile cone for BOT_MISSILE_LOCK_TIME
      // before firing, and never pile a second missile onto a target that
      // already has one incoming
      if (missileTarget && ai.missileCd <= 0) {
        if (ai.lockTargetId !== missileTarget.id) {
          ai.lockTargetId = missileTarget.id;
          ai.lockTime = 0;
        }
        ai.lockTime += dt;
        const targetAlreadyHunted = missilePool.some(
          (m) => m.active && !m.decoyPos && m.targetId === missileTarget.id
        );
        if (
          ai.lockTime >= FIGHT.BOT_MISSILE_LOCK_TIME &&
          !targetAlreadyHunted
        ) {
          ai.lockTime = 0;
          ai.missileCd = FIGHT.BOT_MISSILE_COOLDOWN + Math.random() * 6;
          const mSpd = Math.max(
            FIGHT.MISSILE_SPEED,
            tg.speed + FIGHT.MISSILE_SPEED_BOOST
          );
          spawnMissile({
            ownerId: tg.id,
            ownerTeam: tg.team,
            isLocalAuth: true,
            damage: FIGHT.BOT_MISSILE_DAMAGE,
            targetId: missileTarget.id,
            x: tg.x + tg.fx * 8,
            y: tg.y + tg.fy * 8 - 1.5,
            z: tg.z + tg.fz * 8,
            dx: tg.fx,
            dy: tg.fy,
            dz: tg.fz,
            speed: mSpd,
          });
          sendCombatMessage({
            t: 'msl',
            from: tg.id,
            to: missileTarget.id,
            p: [Math.round(tg.x), Math.round(tg.y), Math.round(tg.z)],
            d: [
              Math.round(tg.fx * 1000) / 1000,
              Math.round(tg.fy * 1000) / 1000,
              Math.round(tg.fz * 1000) / 1000,
            ],
            v: Math.round(mSpd),
          });
          const camD = getCameraWorldPosition().distanceTo(
            _tmp.set(tg.x, tg.y, tg.z)
          );
          if (camD < 1400) playMissileLaunch(true);
        }
      } else {
        ai.lockTime = Math.max(0, ai.lockTime - dt * 1.5);
        if (ai.lockTime <= 0) ai.lockTargetId = null;
      }
    } else if (tg.firing) {
      // Remote player's visual tracer stream driven by FLAGS.firing bit
      let rem = (remoteFireTimers.get(tg.id) || 0) - dt;
      if (rem <= 0) {
        rem = FIGHT.MG_FIRE_INTERVAL;
        spawnTracer({
          ownerId: tg.id,
          ownerTeam: tg.team,
          isLocalAuth: false,
          x: tg.x + tg.fx * 7,
          y: tg.y + tg.fy * 7,
          z: tg.z + tg.fz * 7,
          dx: tg.fx,
          dy: tg.fy,
          dz: tg.fz,
          speed: Math.max(FIGHT.MG_SPEED, tg.speed + 900),
          friendlyVisual: !!myTeam && tg.team === myTeam,
        });
        const camD = getCameraWorldPosition().distanceTo(
          _tmp.set(tg.x, tg.y, tg.z)
        );
        if (camD < 650) playGunShot(true);
      }
      remoteFireTimers.set(tg.id, rem);
    }
  }

  // --- STEP TRACERS & HIT CHECKS ---

  const hitR2 = FIGHT.MG_HIT_RADIUS * FIGHT.MG_HIT_RADIUS;
  for (const b of tracerPool) {
    if (!b.active) continue;
    b.age += dt;
    if (b.age >= FIGHT.MG_LIFETIME) {
      b.active = false;
      b.mesh.visible = false;
      continue;
    }
    const prevX = b.x;
    const prevY = b.y;
    const prevZ = b.z;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    b.mesh.position.set(b.x, b.y, b.z);

    // Into the landmark: whoever runs the game says what it cost
    if (
      landmark &&
      canDamage(b.ownerTeam, landmark.team) &&
      segmentPointDistSq(
        prevX,
        prevY,
        prevZ,
        b.x,
        b.y,
        b.z,
        landmark.x,
        landmark.y,
        landmark.z
      ) <=
        landmark.r * landmark.r
    ) {
      if (landmark.mine && b.isLocalAuth) damageLandmark(b.damage);
      spawnHitEffects(b.x, b.y, b.z, false);
      b.active = false;
      b.mesh.visible = false;
      continue;
    }

    if (!b.isLocalAuth) continue;

    // Swept hit test against all eligible targets
    let hit = false;
    for (const tg of allTargetsWithMe) {
      if (
        tg.id === b.ownerId ||
        tg.crashed ||
        tg.away ||
        !canDamage(b.ownerTeam, tg.team)
      ) {
        continue;
      }
      if (
        segmentPointDistSq(
          prevX,
          prevY,
          prevZ,
          b.x,
          b.y,
          b.z,
          tg.x,
          tg.y,
          tg.z
        ) <= hitR2
      ) {
        const dmg = b.damage ?? FIGHT.MG_DAMAGE;
        if (tg.isLocalPlayer) {
          applyLocalDamage(dmg, b.ownerId, 'mg', nowSec);
          spawnHitEffects(b.x, b.y, b.z, false);
        } else {
          registerHitOnTarget(tg, dmg, b.ownerId, 'mg', session, nowSec);
        }
        hit = true;
        break;
      }
    }
    if (hit) {
      b.active = false;
      b.mesh.visible = false;
    }
  }

  // --- STEP MISSILES ---

  let incomingMissileToMe = false;
  for (const m of missilePool) {
    if (!m.active) continue;
    let targetObj = null;
    if (m.targetId) {
      targetObj = allTargetsWithMe.find((tg) => tg.id === m.targetId) || null;
      if (targetObj?.crashed) targetObj = null;
    }
    if (!m.decoyPos && m.targetId === session.roomId && !state.isCrashed) {
      incomingMissileToMe = true;
    }

    const flarePos = m.targetId ? activeFlares.get(m.targetId) || null : null;
    const status = stepMissile(m, targetObj, flarePos, dt);

    m.mesh.position.set(m.x, m.y, m.z);
    _mDir.set(m.dx, m.dy, m.dz);
    m.mesh.quaternion.setFromUnitVectors(_zAxis, _mDir);

    // Continuous white rocket smoke trail
    m.smokeAcc += dt;
    if (m.smokeAcc >= 0.032) {
      m.smokeAcc = 0;
      propPuffs(
        m.x - m.dx * 5,
        m.y - m.dy * 5,
        m.z - m.dz * 5,
        1,
        1.2,
        COLOR_SMOKE_MISSILE,
        4,
        3.2,
        2.2
      );
    }

    if (status === 'hit') {
      if (m.isLocalAuth && targetObj) {
        const dmg = m.damage ?? FIGHT.MISSILE_DAMAGE;
        if (targetObj.isLocalPlayer) {
          applyLocalDamage(dmg, m.ownerId, 'msl', nowSec);
          spawnHitEffects(m.x, m.y, m.z, true);
        } else {
          registerHitOnTarget(
            targetObj,
            dmg,
            m.ownerId,
            'msl',
            session,
            nowSec
          );
        }
      } else {
        spawnHitEffects(m.x, m.y, m.z, true);
      }
      m.active = false;
      m.mesh.visible = false;
    } else if (status === 'decoyed') {
      spawnHitEffects(m.x, m.y, m.z, false);
      m.active = false;
      m.mesh.visible = false;
    } else if (status === 'expired') {
      m.active = false;
      m.mesh.visible = false;
    }
  }

  // --- STEP FLARE DECOYS ---

  for (const f of flarePool) {
    if (!f.active) continue;
    f.age += dt;
    if (f.age >= f.life) {
      f.active = false;
      f.mesh.visible = false;
      continue;
    }
    const drag = Math.exp(-1.15 * dt);
    f.vx *= drag;
    f.vz *= drag;
    f.vy = f.vy * drag - 18 * dt;
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.z += f.vz * dt;
    f.mesh.position.set(f.x, f.y, f.z);
    const fade = 1 - f.age / f.life;
    f.mesh.scale.setScalar(0.5 + fade * 0.9);
    f.smokeAcc += dt;
    if (f.smokeAcc >= 0.055) {
      f.smokeAcc = 0;
      flareSmoke(f.x, f.y, f.z);
    }
  }

  // --- DAMAGE SMOKE ON LOW-HP PLANES ---

  if (!state.isCrashed && myHealth.hp < 50) {
    mySmokeTimer -= dt;
    if (mySmokeTimer <= 0) {
      mySmokeTimer = myHealth.hp < 25 ? 0.065 : 0.12;
      const sx = pos.x - _fwd.x * 5;
      const sy = pos.y - _fwd.y * 5;
      const sz = pos.z - _fwd.z * 5;
      propPuffs(sx, sy, sz, 1, 1.5, COLOR_SMOKE_DARK, 8, 4.5, 3.0);
      if (myHealth.hp < 25) {
        propPuffs(sx, sy, sz, 1, 1.0, COLOR_FIRE_ORANGE, 6, 2.8, 1.6);
      }
    }
  }
  for (const tg of targets) {
    if (tg.crashed) continue;
    const hs = peerHealth.get(tg.id);
    if (!hs || hs.hp >= 50) continue;
    let timer = (damageSmokeTimers.get(tg.id) || 0) - dt;
    if (timer <= 0) {
      timer = hs.hp < 25 ? 0.08 : 0.14;
      const sx = tg.x - tg.fx * 5;
      const sy = tg.y - tg.fy * 5;
      const sz = tg.z - tg.fz * 5;
      propPuffs(sx, sy, sz, 1, 1.5, COLOR_SMOKE_DARK, 8, 4.5, 3.0);
      if (hs.hp < 25) {
        propPuffs(sx, sy, sz, 1, 1.0, COLOR_FIRE_ORANGE, 6, 2.8, 1.6);
      }
    }
    damageSmokeTimers.set(tg.id, timer);
  }

  // The landmark smokes once it's hurt, and burns when it's nearly gone
  if (landmark && landmark.share < 0.6) {
    landmarkSmokeTimer -= dt;
    if (landmarkSmokeTimer <= 0) {
      const {x, y, z, share} = landmark;
      landmarkSmokeTimer = share < 0.3 ? 0.12 : 0.25;
      propPuffs(x, y, z, 1, 10, COLOR_SMOKE_DARK, 14, 14, 9);
      if (share < 0.3) {
        propPuffs(x, y - 8, z, 1, 10, COLOR_FIRE_ORANGE, 12, 9, 5);
      }
    }
  }

  // --- INCOMING MISSILE WARNING BEEP ---

  warnBeepTimer = Math.max(0, warnBeepTimer - dt);
  if (incomingMissileToMe && warnBeepTimer <= 0) {
    playMissileWarning();
    warnBeepTimer = 0.36;
  }

  // --- UPDATE TACTICAL HUD ---

  if (hideHud) return;

  // Boresight crosshair projected 450 units along nose
  if (crosshairEl) {
    _lookTarget.copy(pos).addScaledVector(_fwd, 450);
    const ch = projectToScreen(_lookTarget.x, _lookTarget.y, _lookTarget.z);
    if (ch && !state.isCrashed && !session.unarmed) {
      crosshairEl.hidden = false;
      crosshairEl.style.transform = `translate(${ch.sx.toFixed(1)}px, ${ch.sy.toFixed(1)}px)`;
    } else {
      crosshairEl.hidden = true;
    }
  }

  // Hit marker fade
  hitMarkerTimer = Math.max(0, hitMarkerTimer - dt);
  if (hitMarkerEl) {
    hitMarkerEl.hidden = hitMarkerTimer <= 0;
    hitMarkerEl.classList.toggle('kill', hitMarkerKill);
  }

  // Target lock bracket & lead-aim pip
  let lockedTarget = myLock.targetId
    ? targets.find((tg) => tg.id === myLock.targetId && !tg.crashed) || null
    : null;

  if (lockBoxEl) {
    if (lockedTarget && myLock.progress > 0.02) {
      const sp = projectToScreen(
        lockedTarget.x,
        lockedTarget.y,
        lockedTarget.z
      );
      if (sp) {
        lockBoxEl.hidden = false;
        lockBoxEl.style.transform = `translate(${sp.sx.toFixed(1)}px, ${sp.sy.toFixed(1)}px)`;
        lockBoxEl.classList.toggle('locked', myLock.locked);
        if (lockRingEl) {
          const scale = 1.45 - myLock.progress * 0.45;
          const rot = (1 - myLock.progress) * 45;
          lockRingEl.style.transform = `scale(${scale.toFixed(3)}) rotate(${rot.toFixed(1)}deg)`;
        }
        if (lockLabelEl) {
          lockLabelEl.textContent = myLock.locked ? t('LOCK') : '';
        }
      } else {
        lockBoxEl.hidden = true;
      }
    } else {
      lockBoxEl.hidden = true;
    }
  }

  // Lead pip: show on locked target, or closest enemy inside a forward 28 deg cone
  let leadTarget = lockedTarget;
  if (!leadTarget && !state.isCrashed && !session.unarmed) {
    let bestDot = Math.cos((28 * Math.PI) / 180);
    for (const tg of targets) {
      if (tg.crashed || tg.away || !canDamage(myTeam, tg.team)) continue;
      const d = Math.hypot(tg.x - pos.x, tg.y - pos.y, tg.z - pos.z);
      if (d < 40 || d > FIGHT.MG_ASSIST_RANGE) continue;
      const dot =
        ((tg.x - pos.x) * _fwd.x +
          (tg.y - pos.y) * _fwd.y +
          (tg.z - pos.z) * _fwd.z) /
        d;
      if (dot > bestDot) {
        bestDot = dot;
        leadTarget = tg;
      }
    }
  }
  if (leadPipEl) {
    if (leadTarget && !state.isCrashed) {
      const bulletSpeed = Math.max(FIGHT.MG_SPEED, mySpeed + 950);
      const lead = computeLeadPoint(pos, bulletSpeed, leadTarget, {
        x: leadTarget.vx || 0,
        y: leadTarget.vy || 0,
        z: leadTarget.vz || 0,
      });
      const lp = projectToScreen(lead.x, lead.y, lead.z);
      const dist = Math.hypot(
        leadTarget.x - pos.x,
        leadTarget.y - pos.y,
        leadTarget.z - pos.z
      );
      if (lp && dist <= FIGHT.MG_ASSIST_RANGE) {
        leadPipEl.hidden = false;
        leadPipEl.style.transform = `translate(${lp.sx.toFixed(1)}px, ${lp.sy.toFixed(1)}px)`;
      } else {
        leadPipEl.hidden = true;
      }
    } else {
      leadPipEl.hidden = true;
    }
  }

  // Incoming missile alert & vignette
  if (warningEl) warningEl.hidden = !incomingMissileToMe;
  damageFlash = Math.max(0, damageFlash - dt * 2.4);
  if (vignetteEl) {
    vignetteEl.classList.toggle('missile', incomingMissileToMe);
    vignetteEl.style.setProperty('--damage-flash', damageFlash.toFixed(3));
  }

  // Health bar
  const hpPct = Math.max(0, Math.min(100, Math.round(myHealth.hp)));
  const invuln = nowSec < myHealth.invulnUntil;
  if (hpFillEl) {
    hpFillEl.style.width = `${hpPct}%`;
    hpFillEl.classList.toggle('low', hpPct <= 25);
    hpFillEl.classList.toggle('mid', hpPct > 25 && hpPct <= 55);
    hpFillEl.classList.toggle('regen', myHealth.regenerating);
    hpFillEl.classList.toggle('invuln', invuln);
  }
  if (hpTextEl) hpTextEl.textContent = `${hpPct}`;

  // Gun heat bar
  const heatPct = Math.round(myWeapons.heat * 100);
  if (heatFillEl) {
    heatFillEl.style.width = `${heatPct}%`;
    heatFillEl.classList.toggle('overheat', myWeapons.overheated);
  }
  if (heatLabelEl) {
    heatLabelEl.textContent = myWeapons.overheated ? t('OVERHEAT') : t('GUN');
    heatLabelEl.classList.toggle('overheat', myWeapons.overheated);
  }

  // Missile status pill & touch button
  const mslReady = myWeapons.missileCooldown <= 0;
  if (mslPillEl && mslStateEl) {
    mslPillEl.classList.toggle('ready', mslReady && myLock.locked);
    mslPillEl.classList.toggle('cooling', !mslReady || session.unarmed);
    mslStateEl.textContent = session.unarmed
      ? '✕'
      : !mslReady
        ? `${Math.ceil(myWeapons.missileCooldown)}s`
        : myLock.locked
          ? t('LOCK')
          : t('READY');
  }
  if (touchMslBtn) {
    touchMslBtn.classList.toggle('ready', mslReady && myLock.locked);
    touchMslBtn.classList.toggle('cooling', !mslReady || session.unarmed);
  }
  touchMgBtn?.classList.toggle('cooling', session.unarmed);

  // Flare status pill & touch button
  const flrReady = myWeapons.flareCooldown <= 0;
  if (flrPillEl && flrStateEl) {
    flrPillEl.classList.toggle('urgent', incomingMissileToMe && flrReady);
    flrPillEl.classList.toggle('cooling', !flrReady);
    flrStateEl.textContent = flrReady
      ? t('READY')
      : `${Math.ceil(myWeapons.flareCooldown)}s`;
  }
  if (touchFlrBtn) {
    touchFlrBtn.classList.toggle('urgent', incomingMissileToMe && flrReady);
    touchFlrBtn.classList.toggle('cooling', !flrReady);
  }
}
