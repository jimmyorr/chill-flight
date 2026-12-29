#!/usr/bin/env node
/**
 * scripts/sim-keepaway.js
 *
 * How keepaway plays: whole rounds with the real bots (bot-logic.js) and
 * combat maths against a scripted player, printing how the star's time is
 * shared, how long anyone keeps it and how often it changes hands. Seeded,
 * so runs match.
 *
 * Usage:
 *   node scripts/sim-keepaway.js
 *   node scripts/sim-keepaway.js --planes=biplane,jet --seeds=6
 */
import {PLANE_HANDLING} from '../constants.js';
import {forwardOf, headingToward} from '../traffic-logic.js';
import {newBot, stepBot, wrapAngle} from '../bot-logic.js';
import {arenaRadius, passesNear} from '../balloon-logic.js';
import {
  DOGFIGHT,
  FIGHT,
  applyDamage,
  computeAimDirection,
  computeLeadPoint,
  fightSpeed,
  fightSpot,
  newHealthState,
  newWeaponState,
  outOfFight,
  resetHealth,
  segmentPointDistSq,
  stepHealth,
  stepMachineGun,
} from '../fight-logic.js';
import {
  KEEPAWAY,
  botOrder,
  dropStar,
  newStar,
  takeStar,
} from '../keepaway-logic.js';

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

// `skill`: the share of the time the player holds the trigger with someone in
// their sights, and how fast they turn (rad/s)
function play({plane, skill, seed}) {
  const rng = makeRng(seed);
  const full = PLANE_HANDLING[plane].topKts;
  const top = full * fightSpeed(full);
  const arena = {x: 0, z: 0, r: arenaRadius(top)};
  const cone = Math.cos((FIGHT.BOT_MG_CONE_DEG * Math.PI) / 180);
  let star = newStar({x: 0, y: 260, z: 0});
  const all = [0, 1, 2, 3].map((k) => ({
    id: `p${k}`,
    human: k === 0,
    bot: Object.assign(newBot(k, {x: 0, y: 0, z: 0, heading: 0}, plane), {
      ...fightSpot(arena, k, 4),
      y: 260,
      speed: top * 0.7,
    }),
    health: newHealthState(0, false),
    weapons: newWeaponState(),
    burst: rng(),
    on: false,
    down: 0,
    held: 0,
    downs: 0,
  }));
  let tracers = [];
  const spells = [];
  let since = 0;
  let free = 0;
  for (let step = 0; step * DT < DOGFIGHT.ROUND_MS / 1000; step++) {
    const now = step * DT;
    for (const b of all) {
      if (b.down && now >= b.down) {
        b.down = 0;
        const a = rng() * 7;
        Object.assign(b.bot, {
          x: Math.cos(a) * 700,
          z: Math.sin(a) * 700,
          y: 380,
        });
        resetHealth(b.health, now, true);
      }
    }
    const up = all.filter((b) => !b.down);
    const spots = new Map(
      up.map((b) => {
        const f = forwardOf(b.bot.heading);
        const cp = Math.cos(b.bot.pitch || 0);
        return [
          b.id,
          {
            id: b.id,
            x: b.bot.x,
            y: b.bot.y,
            z: b.bot.z,
            vx: f.x * b.bot.speed,
            vy: b.bot.vs || 0,
            vz: f.z * b.bot.speed,
            fx: f.x * cp,
            fy: Math.sin(b.bot.pitch || 0),
            fz: f.z * cp,
          },
        ];
      })
    );
    if (!star.by) free += DT;
    for (const b of up) {
      const me = spots.get(b.id);
      const others = up.filter((o) => o !== b).map((o) => spots.get(o.id));
      stepHealth(b.health, DT, now);
      const holds = star.by === b.id;
      if (holds && !outOfFight(arena, me.x, me.z)) b.held += DT;
      const speed = top * (holds ? KEEPAWAY.HOLDER_SPEED : 1);
      const order = botOrder(b.id, b.bot, star, [...spots.values()], arena);
      if (b.human) {
        // After the star or whoever has it; with it, away from the nearest
        let want;
        let toY;
        if (holds) {
          want = order.run
            ? headingToward(order.run.x, order.run.z, me.x, me.z) +
              Math.sin(now * 0.8) * skill.weave
            : headingToward(me.x, me.z, 0, 0);
          toY = 180;
        } else {
          const t = order.chase || star;
          want = headingToward(me.x, me.z, t.x, t.z);
          toY = t.y;
        }
        const turn = skill.turn * DT;
        b.bot.heading = wrapAngle(
          b.bot.heading +
            Math.max(-turn, Math.min(turn, wrapAngle(want - b.bot.heading)))
        );
        b.bot.speed = speed;
        b.bot.vs = Math.max(-55, Math.min(55, (toY - me.y) * 0.9));
        b.bot.pitch = Math.atan2(b.bot.vs, speed);
        const f = forwardOf(b.bot.heading);
        b.bot.x += f.x * speed * DT;
        b.bot.z += f.z * speed * DT;
        b.bot.y = Math.max(100, b.bot.y + b.bot.vs * DT);
      } else {
        if (order.fetch && b.gateV !== star.v) {
          b.gateV = star.v;
          b.gate = {
            x: star.x,
            y: star.y,
            z: star.z,
            heading: Math.atan2(me.x - star.x, me.z - star.z),
          };
          b.bot.lineUp = null;
        }
        stepBot(b.bot, DT, {
          elevationAt: ground,
          waterLevel: 0,
          leader: {x: 0, y: 260, z: 0, heading: 0, speed: top},
          topSpeed: speed,
          race: order.fetch
            ? {hold: false, gate: b.gate, road: null, speed: 1}
            : null,
          tag:
            'run' in order
              ? {it: false, chaser: order.run, centre: {x: 0, y: 260, z: 0}}
              : null,
          fight: order.chase
            ? {
                targets: [order.chase],
                evade: false,
                center: {x: 0, y: 260, z: 0},
              }
            : null,
        });
      }
      if (!star.by && passesNear(me, b.bot, star, KEEPAWAY.GRAB)) {
        star = takeStar(star, b.id);
        since = now;
        resetHealth(b.health, now, true);
      }
      // Shooting
      if (star.by === b.id || !star.by) continue;
      const aim = others.find((o) => o.id === star.by);
      let shoot = false;
      if (aim) {
        const range = b.human
          ? 1200
          : Math.min(1500, Math.max(FIGHT.BOT_MG_RANGE, b.bot.speed * 1.35));
        const d = Math.hypot(aim.x - me.x, aim.y - me.y, aim.z - me.z) || 1;
        const dot =
          ((aim.x - me.x) * me.fx +
            (aim.y - me.y) * me.fy +
            (aim.z - me.z) * me.fz) /
          d;
        shoot = d > 80 && d < range && dot > cone;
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
      if (!stepMachineGun(b.weapons, shoot && b.on, DT).fired) continue;
      const pace = Math.max(FIGHT.MG_SPEED, b.bot.speed + 850);
      let d;
      if (b.human) {
        d = computeAimDirection(
          me,
          {x: me.fx, y: me.fy, z: me.fz},
          [aim],
          null,
          pace
        );
      } else {
        const lead = computeLeadPoint(me, pace, aim, {
          x: aim.vx,
          y: aim.vy,
          z: aim.vz,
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
        vx: d.x * pace,
        vy: d.y * pace,
        vz: d.z * pace,
        age: 0,
        dmg: b.human ? FIGHT.MG_DAMAGE : FIGHT.BOT_MG_DAMAGE,
      });
    }
    tracers = tracers.filter((s) => {
      s.age += DT;
      if (s.age > FIGHT.MG_LIFETIME) return false;
      const {x, y, z} = s;
      s.x += s.vx * DT;
      s.y += s.vy * DT;
      s.z += s.vz * DT;
      for (const b of up) {
        if (b.down || b === s.by) continue;
        const {x: bx, y: by, z: bz} = b.bot;
        if (
          segmentPointDistSq(x, y, z, s.x, s.y, s.z, bx, by, bz) >
          FIGHT.MG_HIT_RADIUS ** 2
        ) {
          continue;
        }
        if (applyDamage(b.health, s.dmg, now).killed) {
          b.down = now + FIGHT.BOT_RESPAWN_TIME;
          b.downs++;
          if (star.by === b.id) {
            spells.push(now - since);
            star = dropStar(star, b.bot, arena, ground);
          }
        }
        return false;
      }
      return true;
    });
  }
  return {held: all.map((b) => b.held), spells, free, downs: all[0].downs};
}

const SKILLS = {
  casual: {turn: 0.6, hold: 0.45, weave: 0.3},
  good: {turn: 0.95, hold: 0.85, weave: 0.8},
};
const seeds = Number(arg('seeds', 6));
for (const plane of arg('planes', 'biplane,twin,jet').split(',')) {
  for (const [name, skill] of Object.entries(SKILLS)) {
    const runs = [];
    for (let s = 0; s < seeds; s++) {
      runs.push(play({plane, skill, seed: 500 + s * 7919}));
    }
    const mean = (fn) =>
      (runs.reduce((sum, r) => sum + fn(r), 0) / seeds).toFixed(1);
    const spells = runs.flatMap((r) => r.spells).sort((a, b) => a - b);
    console.log(
      `[${plane} | ${name}] you=${mean((r) => r.held[0])} s ` +
        `bots=${[1, 2, 3].map((k) => mean((r) => r.held[k])).join('/')} s ` +
        `free=${mean((r) => r.free)} s hands=${mean((r) => r.spells.length)} ` +
        `median hold=${spells[spells.length >> 1]?.toFixed(1)} s ` +
        `won ${runs.filter((r) => r.held[0] >= Math.max(...r.held)).length}/${seeds}`
    );
  }
}
