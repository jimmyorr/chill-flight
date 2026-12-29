#!/usr/bin/env node
/**
 * scripts/sim-waves.js
 *
 * How hard Waves is: whole games with the real raiders (bot-logic.js) and
 * combat maths (fight-logic.js, waves-logic.js) against a scripted player
 * and their bots, printing how far they get. Seeded, so runs match.
 *
 * Usage:
 *   node scripts/sim-waves.js
 *   node scripts/sim-waves.js --planes=biplane,jet --seeds=6
 */
import {PLANE_HANDLING} from '../constants.js';
import {forwardOf, headingToward} from '../traffic-logic.js';
import {newBot, stepBot, wrapAngle} from '../bot-logic.js';
import {
  FIGHT,
  applyDamage,
  computeAimDirection,
  computeLeadPoint,
  fightSpeed,
  newHealthState,
  newWeaponState,
  resetHealth,
  segmentPointDistSq,
  stepHealth,
  stepMachineGun,
} from '../fight-logic.js';
import {
  WAVES,
  defenderSpot,
  hitBase,
  isAce,
  newWaves,
  raiderSpot,
  stepWaves,
} from '../waves-logic.js';

const DT = 0.05;
const arg = (name, or) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? or;

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ground = () => 60;

// `skill`: how often (share of the time) the player holds the trigger with
// something in their sights, and how fast they turn (rad/s)
function play({plane, bots, skill, seed}) {
  const rng = makeRng(seed);
  const full = PLANE_HANDLING[plane].topKts;
  const top = full * fightSpeed(full);
  const base = {id: 'base', x: 0, y: 60 + WAVES.BASE_LIFT, z: 0, isBase: true};
  const ws = newWaves();
  const cone = Math.cos((FIGHT.BOT_MG_CONE_DEG * Math.PI) / 180);
  const mkBody = (id, spot, slot, team, extra = {}) => ({
    id,
    team,
    bot: Object.assign(newBot(slot, spot, plane), spot, {
      y: 260,
      speed: top * 0.7,
    }),
    health: newHealthState(0, false),
    weapons: newWeaponState(),
    burst: rng(),
    on: false,
    down: 0,
    kills: 0,
    ...extra,
  });
  const home = [];
  for (let k = 0; k <= bots; k++) {
    home.push(
      mkBody(`h${k}`, defenderSpot(base, 0, k, bots + 1, top), k, 'home', {
        human: k === 0,
      })
    );
  }
  let raiders = [];
  let tracers = [];
  let angle = Math.PI;
  let deaths = 0;
  let n = 0;
  for (let step = 0; step < 30 * 60 * 20; step++) {
    const now = step * DT;
    raiders = raiders.filter((r) => !r.down);
    const ev = stepWaves(ws, DT, raiders.length, home.length);
    if (ev === 'won' || ev === 'lost') {
      return {
        won: ev === 'won',
        wave: ws.wave,
        hp: ws.hp,
        minutes: now / 60,
        deaths,
        kills: home[0].kills,
      };
    }
    if (ev === 'wave' && ws.wave > 1) angle = rng() * Math.PI * 2;
    if (ev === 'raider') {
      const ace = isAce(ws.come - 1, ws.wave);
      raiders.push(
        mkBody(`r${n++}`, raiderSpot(base, angle, ws.come, top), n, 'raiders', {
          ace,
          frail: ace ? 1 : WAVES.RAIDER_FRAIL,
        })
      );
    }
    for (const h of home) {
      if (h.down && now >= h.down) {
        h.down = 0;
        h.bot.y = 260;
        resetHealth(h.health, now, true);
      }
    }
    const all = [...home, ...raiders].filter((b) => !b.down);
    const spot = (b) => {
      const f = forwardOf(b.bot.heading);
      const cp = Math.cos(b.bot.pitch || 0);
      return {
        id: b.id,
        body: b,
        x: b.bot.x,
        y: b.bot.y,
        z: b.bot.z,
        vx: f.x * b.bot.speed,
        vy: b.bot.vs || 0,
        vz: f.z * b.bot.speed,
        fx: f.x * cp,
        fy: Math.sin(b.bot.pitch || 0),
        fz: f.z * cp,
      };
    };
    const spots = new Map(all.map((b) => [b.id, spot(b)]));
    for (const b of all) {
      const me = spots.get(b.id);
      const foes = all
        .filter((o) => o.team !== b.team)
        .map((o) => spots.get(o.id));
      stepHealth(b.health, DT, now);
      if (b.human) {
        // After whoever's nearest, turning as people do
        const t = foes.sort(
          (p, q) =>
            Math.hypot(p.x - me.x, p.z - me.z) -
            Math.hypot(q.x - me.x, q.z - me.z)
        )[0];
        const want = t
          ? headingToward(me.x, me.z, t.x, t.z)
          : headingToward(me.x, me.z, base.x, base.z);
        const turn = skill.turn * DT;
        b.bot.heading = wrapAngle(
          b.bot.heading +
            Math.max(-turn, Math.min(turn, wrapAngle(want - b.bot.heading)))
        );
        b.bot.speed = top * 0.9;
        const climb = Math.max(
          -55,
          Math.min(55, ((t ? t.y : 260) - me.y) * 0.9)
        );
        b.bot.vs = climb;
        b.bot.pitch = Math.atan2(climb, b.bot.speed);
        const f = forwardOf(b.bot.heading);
        b.bot.x += f.x * b.bot.speed * DT;
        b.bot.z += f.z * b.bot.speed * DT;
        b.bot.y = Math.max(100, b.bot.y + climb * DT);
      } else {
        const raider = b.team === 'raiders' && !b.ace;
        stepBot(b.bot, DT, {
          elevationAt: ground,
          waterLevel: 0,
          leader: {x: 0, y: 260, z: 0, heading: 0, speed: top},
          topSpeed:
            top * (raider ? WAVES.RAIDER_SPEED : b.ace ? WAVES.ACE_SPEED : 1),
          fight: {
            targets: raider ? [] : foes,
            strike: raider ? base : null,
            evade: false,
            center: {x: 0, y: 260, z: 0},
          },
        });
      }
      // Shooting
      const shootAt = b.team === 'raiders' ? [...foes, base] : foes;
      const range = b.human
        ? 1200
        : Math.min(1500, Math.max(FIGHT.BOT_MG_RANGE, b.bot.speed * 1.35));
      let aim = null;
      let best = cone;
      for (const t of shootAt) {
        const d = Math.hypot(t.x - me.x, t.y - me.y, t.z - me.z);
        if (d < 80 || d > range) continue;
        const dot =
          ((t.x - me.x) * me.fx + (t.y - me.y) * me.fy + (t.z - me.z) * me.fz) /
          d;
        if (dot > best) {
          best = dot;
          aim = t;
        }
      }
      b.burst -= DT;
      if (b.burst <= 0) {
        b.on = !b.on;
        b.burst = b.human
          ? b.on
            ? skill.hold
            : 1 - skill.hold
          : b.on
            ? 0.55 + rng() * 0.35
            : 0.85 + rng() * 0.55;
      }
      const shot = stepMachineGun(b.weapons, !!aim && b.on, DT);
      if (shot.fired && aim) {
        const speed = Math.max(FIGHT.MG_SPEED, b.bot.speed + 850);
        let d;
        if (b.human) {
          d = computeAimDirection(
            me,
            {x: me.fx, y: me.fy, z: me.fz},
            foes,
            null,
            speed
          );
        } else {
          const lead = computeLeadPoint(me, speed, aim, {
            x: aim.vx || 0,
            y: aim.vy || 0,
            z: aim.vz || 0,
          });
          const len =
            Math.hypot(lead.x - me.x, lead.y - me.y, lead.z - me.z) || 1;
          const s = FIGHT.BOT_MG_SPREAD;
          d = {
            x: (lead.x - me.x) / len + (rng() - 0.5) * s,
            y: (lead.y - me.y) / len + (rng() - 0.5) * s,
            z: (lead.z - me.z) / len + (rng() - 0.5) * s,
          };
        }
        tracers.push({
          by: b,
          x: me.x,
          y: me.y,
          z: me.z,
          vx: d.x * speed,
          vy: d.y * speed,
          vz: d.z * speed,
          age: 0,
          dmg: b.human ? FIGHT.MG_DAMAGE : FIGHT.BOT_MG_DAMAGE,
        });
      }
    }
    tracers = tracers.filter((s) => {
      s.age += DT;
      if (s.age > FIGHT.MG_LIFETIME) return false;
      const {x, y, z} = s;
      s.x += s.vx * DT;
      s.y += s.vy * DT;
      s.z += s.vz * DT;
      if (
        s.by.team === 'raiders' &&
        segmentPointDistSq(x, y, z, s.x, s.y, s.z, base.x, base.y, base.z) <=
          WAVES.BASE_RADIUS ** 2
      ) {
        hitBase(ws, s.dmg);
        return false;
      }
      for (const b of all) {
        if (b.down || b.team === s.by.team) continue;
        const {x: bx, y: by, z: bz} = b.bot;
        if (
          segmentPointDistSq(x, y, z, s.x, s.y, s.z, bx, by, bz) >
          FIGHT.MG_HIT_RADIUS ** 2
        ) {
          continue;
        }
        if (applyDamage(b.health, s.dmg * (b.frail || 1), now).killed) {
          b.down = now + FIGHT.BOT_RESPAWN_TIME;
          s.by.kills++;
          if (b.human) deaths++;
        }
        return false;
      }
      return true;
    });
  }
  return {won: false, wave: ws.wave, hp: ws.hp, minutes: 30, deaths, kills: 0};
}

const SKILLS = {
  idle: {turn: 0.2, hold: 0},
  casual: {turn: 0.6, hold: 0.45},
  good: {turn: 0.95, hold: 0.85},
};
const seeds = Number(arg('seeds', 4));
for (const plane of arg('planes', 'biplane,jet').split(',')) {
  for (const bots of [0, 3]) {
    for (const [name, skill] of Object.entries(SKILLS)) {
      const runs = [];
      for (let s = 0; s < seeds; s++) {
        runs.push(play({plane, bots, skill, seed: 500 + s * 7919}));
      }
      const avg = (k) =>
        (runs.reduce((sum, r) => sum + r[k], 0) / seeds).toFixed(1);
      console.log(
        `[${plane} | ${bots} bots | ${name}] won ${runs.filter((r) => r.won).length}/${seeds} ` +
          `wave=${avg('wave')} hp=${avg('hp')} min=${avg('minutes')} deaths=${avg('deaths')} kills=${avg('kills')}`
      );
    }
  }
}
