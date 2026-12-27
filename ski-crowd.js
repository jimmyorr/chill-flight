// --- THE OTHER SKIERS: THE MATHS ---
// How the skiers on a mountain's runs come down (cable-car.js draws them):
// each along its own winding line, on the snow or for a moment over it, and
// out of your way. All of it eased, since the snow is drawn in flat faces and
// they'd jerk from one to the next. No THREE.js here (npm run test:ski).
import {RUN, runAt, runLength} from './cable-logic.js';
import {wayRoundAt, wayRoundLength} from './round-logic.js';

export const CROWD = {
  ROOM: 15, // units they leave you, to each side
  AHEAD: 95, // how far below you they start to move over
  BEHIND: 30,
  // How eagerly they move over, and back again (1/s)
  ASIDE: 3.2,
  BACK: 1.1,
  PUSH: 60, // and how hard, at most (units/s2)
  GRAVITY: 46, // as yours (SKI.GRAVITY)
  LEGS: 7, // How eagerly their skis tip to the slope (1/s)
  AIR: 1.5, // and off the snow
  FEEL: 4.5, // units either way that they feel the slope over
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** A skier: {round (whether on the run round the mountain), down, speed, off,
 *  swing, wave, phase} say which way it goes; the rest is moveSkier's. */
export const newcomer = (way) => ({
  ...way,
  aside: 0, // out of your way
  sideways: 0, // and how fast that's changing
  way: 0, // to which side
  x: 0,
  y: NaN, // (not there yet)
  z: 0,
  rise: 0, // how fast y changes
  yaw: 0,
  pitch: 0,
  hard: 0, // -1 to 1, how hard they turn
  end: 0, // 0 to 1, their size as they come and go
});

const lengthOf = (line, p) =>
  p.round ? wayRoundLength(line) : runLength(line);
const at = (line, p, down, off, out) =>
  (p.round ? wayRoundAt : runAt)(line, down, off, out);

const _here = {};
const _next = {};
const _run = {};
const _run2 = {};

function stepAside(line, p, you, delta) {
  // Which way the run goes there, without their own turns
  at(line, p, p.down, p.off, _run);
  at(line, p, p.down + 20, p.off, _run2);
  const long = Math.hypot(_run2.x - _run.x, _run2.z - _run.z) || 1;
  const ux = (_run2.x - _run.x) / long;
  const uz = (_run2.z - _run.z) / long;
  let want = 0;
  if (you) {
    const dx = _here.x - you.x;
    const dz = _here.z - you.z;
    const below = dx * ux + dz * uz;
    // (to your left, if they hadn't moved)
    const left = dx * uz - dz * ux - p.aside;
    const {ROOM, AHEAD, BEHIND} = CROWD;
    if (
      below < AHEAD &&
      below > -BEHIND &&
      Math.abs(left) < ROOM + (p.way ? 14 : 4)
    ) {
      p.way ||= left < 0 ? -1 : 1;
      want = p.way * Math.max(0, ROOM - p.way * left);
    }
  }
  if (!want && Math.abs(p.aside) < 0.5) p.way = 0;
  const k = want ? CROWD.ASIDE : CROWD.BACK;
  const push = (want - p.aside) * k * k - 2 * k * p.sideways;
  p.sideways += clamp(push, -CROWD.PUSH, CROWD.PUSH) * delta;
  p.aside += p.sideways * delta;
}

/** Moves one on by `delta` seconds; ground(x, z) is the snow's height, `you`
 *  ({x, z}) who to keep clear of, or null. */
export function moveSkier(line, p, delta, ground, you) {
  delta = Math.min(delta, 0.1);
  const length = lengthOf(line, p);
  p.down += p.speed * delta;
  if (p.down >= length) {
    p.down %= length;
    p.y = NaN;
    p.aside = p.sideways = p.way = 0;
  }
  // (a racer's furthest to each side at each gate)
  const turn = (d) =>
    ((d - RUN.GATE0) / p.wave) * Math.PI * 2 + p.phase - Math.PI / 2;
  const own = (d) => p.off + Math.sin(turn(d)) * p.swing;
  at(line, p, p.down, own(p.down) + p.aside, _here);
  stepAside(line, p, you, delta);
  at(line, p, p.down, own(p.down) + p.aside, _here);
  // (as they go, moving over too)
  const SOON = 3;
  const over = p.aside + (p.sideways * SOON) / p.speed;
  at(line, p, p.down + SOON, own(p.down + SOON) + over, _next);
  const {x, z} = _here;
  const long = Math.hypot(_next.x - x, _next.z - z) || 1;
  const ux = (_next.x - x) / long;
  const uz = (_next.z - z) / long;
  p.x = x;
  p.z = z;
  p.end = _here.end;
  p.yaw = Math.atan2(ux, uz);
  p.hard = Math.sin(turn(p.down)) * Math.min(1, (p.swing * 85) / p.wave / 9);

  // On the snow, or in the air where it falls away quicker than they do
  const {FEEL, GRAVITY, LEGS, AIR} = CROWD;
  const y = ground(x, z);
  const slope =
    (ground(x + ux * FEEL, z + uz * FEEL) -
      ground(x - ux * FEEL, z - uz * FEEL)) /
    (2 * FEEL);
  const climb = (slope * p.speed * long) / SOON;
  // (put there at once if they've just come, or the land's detail changed)
  const fresh = !(Math.abs(p.y - y) < 30);
  p.rise -= GRAVITY * delta;
  p.y += p.rise * delta;
  const flying = !fresh && p.y > y + 0.05;
  if (!flying) {
    p.y = y;
    p.rise = Math.min(climb, 12);
  }
  const tip = -Math.atan(slope);
  const ease = 1 - Math.exp(-delta * (flying ? AIR : LEGS));
  p.pitch = fresh ? tip : p.pitch + (tip - p.pitch) * ease;
  return p;
}
