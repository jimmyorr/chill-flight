// --- FLY TOGETHER ---
// Flying with up to three friends: the Together tab on the pause menu starts a
// room and shares a link (or a 4-character code, for the apps), and friends
// who open it fly the same world and see each other's planes, names and
// smoke. Everyone's smoke takes their livery's colour while in a room.
// Friends out of view show at the screen's edge and on the maps; H (or the
// quick menu's 👋) waggles your wings at them; and the panel starts a game
// of tag or a race. Empty seats can be filled with bots (bot-logic.js): the player
// who turns them on flies them on their device, and sends them along with
// their own updates, so to everyone else they're players like any other.
//
// A small relay passes messages between the players in a room
// (relay/README.md); it knows nothing about the game. Each player sends
// where they are ten times a second, and draws everyone else a moment
// behind, smoothed between updates (multiplayer-logic.js). If the relay
// can't be reached, the game carries on solo. Messages:
//   {t: 'hello', name, plane, livery, tag}  who you are; on joining and on
//                                            change (tag: the game so far)
//   {t: 's', ts, p, q, v, fl, pt}      where you are (packState), and in
//                                      a game of tag, your points
//   {t: 'waggle'}                      a wave
//   {t: 'tag', it, n, left, points}    who's it (multiplayer-logic.js)
//   {t: 'race', n, plane, course, grid, go}  a race (race-logic.js); with
//                                      rg and rf (gates passed, finish ms)
//                                      in 's' while it's on
//                                      A pursuit opens with one: a dash
//                                      to a crate (course.dash), and the
//                                      'tag' that ends it has dash: 1 (got
//                                      it) or 2 (nobody did: the closest)
// A player's bots have ids "<their id>~<k>". {t: 'bot', k, hello} (as a
// hello's name, plane, livery), {t: 'bot', k, waggle: true} and {t: 'bot',
// k, bye: true} speak for one; their positions ride along in the player's
// own update as `b: [{k, p, q, v, fl, pt}]`; and {t: 'bots', on: false} asks
// whoever brought them to take them away. (Their own message type, so an
// older game in the room just doesn't see them.)
// and from the relay: welcome, joined, left (relay/src/index.js).
import * as THREE from 'three';
import {log} from './logger.js';
import {withTimeout} from './network.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {state} from './state.js';
import {hooks} from './hooks.js';
import {
  BASE_FLIGHT_SPEED,
  MOUNTAIN_LEVEL,
  PLANE_HANDLING,
  WATER_LEVEL,
} from './constants.js';
import {simplex} from './noise.js';
import {scene} from './scene.js';
import {getCameraWorldPosition} from './sky.js';
import {stepPoliceStrobes} from './biplane.js';
import {setGearExtension} from './twin.js';
import {setBuggyHoverFold} from './buggy-model.js';
import {PROP_SPIN, newPropSpin, stepPropSpin} from './prop-spin-logic.js';
import {inputManager} from './game-input-bindings.js';
import {formatDistance, screenPlacement} from './waypoint.js';
import {
  activePlaneType,
  getMaxFlightSpeedMult,
  planeGroup,
  planeHandling,
  setLockedPlane,
  setPoliceMode,
} from './airplane.js';
import {getElevation, sampleGround} from './terrain-geometry.js';
import {sampleRoad} from './terrain-chunks.js';
import {PLANE_BUILDERS, buildPlaneModel} from './plane-models.js';
import {Achievements} from './achievements.js';
import {isSmokeOn, setSmokeTint, smokeColor, trailSmoke} from './particles.js';
import {isPlaneWrecked, triggerPeerCrash} from './crash.js';
import {
  playChime,
  playFollowChime,
  playPoliceYelp,
  playRaceBeep,
} from './sfx-events.js';
import {notificationHaptic} from './haptics.js';
import {forEachTrafficPlane} from './traffic.js';
import {forwardOf} from './traffic-logic.js';
import {
  DASH_MAX_MS,
  NO_RACE,
  RACE_COUNT_MS,
  RACE_GATES,
  RACE_SETTLE_MS,
  SLIP,
  SLIP_HOLD,
  botRaceSpeed,
  closestToCrate,
  dashCourse,
  formatRaceTime,
  grabsCrate,
  roadAlong,
  roadDashCourse,
  gridSpot,
  inSlipstream,
  isNewerRace,
  missedGate,
  packCourse,
  packResults,
  passesGate,
  placeText,
  planeCourse,
  raceOver,
  raceStandings,
  readRace,
  pursuitRoadSpot,
  roadCourse,
} from './race-logic.js';
import {
  hideCourse,
  hideGateMarker,
  setNextGate,
  showCourse,
  updateGates,
} from './race-gates.js';
import {
  BOT_PLANES,
  REJOIN_DISTANCE,
  fanSpot,
  newBot,
  pursuitSpot,
  rejoin as rejoinBot,
  stepBot,
  wrapAngle,
} from './bot-logic.js';
import {
  CLOSE,
  FLAGS,
  MAX_PLAYERS,
  NO_TAG,
  PAUSED_SEND_INTERVAL_MS,
  PING,
  PONG,
  PURSUIT_BUST_POINTS,
  PURSUIT_GRACE_MS,
  PeerTrack,
  QUIET_MS,
  RENDER_DELAY_MS,
  SEND_INTERVAL_MS,
  TAG_END_LATE_MS,
  TAG_END_MS,
  TAG_GRACE_MS,
  TAG_RADIUS,
  TAG_ROUND_MS,
  TAG_SPEED_BOOST,
  WAGGLE_MS,
  clampBotCount,
  cleanName,
  formatTagTime,
  inviteUrl,
  isNewerTag,
  makeRoomCode,
  nextIt,
  packState,
  parseRoomCode,
  CALLSIGNS,
  pickPursuitRunner,
  pursuitPointsRate,
  pursuitSpeedBoost,
  randomCallsign,
  readTag,
  roomFromLink,
  roomSocketUrl,
  tagPlane,
  tagPointsRate,
  tagRadiusFor,
  tagTarget,
  tagWinner,
  unpackState,
  waggleRoll,
  wantedBotSeats,
} from './multiplayer-logic.js';
import {
  FOLLOW,
  Ribbon,
  botRing,
  botWobble,
  followPace,
  followScale,
  leadLine,
  nextLeader,
  reachedPoint,
  ringGate,
  ringPoints,
  ringSpacing,
  withLed,
} from './follow-leader-logic.js';
import {drawRings, hideRings} from './follow-leader.js';
import {
  DOGFIGHT,
  FIGHT,
  NO_FIGHT,
  fightPlane,
  fightSpeed,
  fightSpot,
  fightStandings,
  isNewerFight,
  outOfFight,
  readFight,
} from './fight-logic.js';
import {
  BALLOON,
  NO_BALLOONS,
  arenaCentre,
  arenaRadius,
  alongPath,
  balloonAt,
  balloonLayout,
  bumpSteals,
  balloonScores,
  balloonStandings,
  easeSlot,
  formatBalloonTime,
  isNewerBalloons,
  packPopped,
  passesNear,
  pickBalloon,
  popRadius,
  readBalloons,
  settlePop,
  trailDistance,
  trailOf,
  waveOut,
} from './balloon-logic.js';
import {
  hideBalloonMarker,
  hideBalloons,
  lostBalloon,
  popBalloon,
  showBalloons,
  updateBalloons,
} from './balloons.js';
import {
  WAVES,
  basePercent,
  defenderSpot,
  hitBase,
  isAce,
  nearestSite,
  newWaves,
  packRaider,
  packWaves,
  raiderSpot,
  readRaider,
  readWaves,
  stepWaves,
} from './waves-logic.js';
import {LANDMARKS} from './landmarks.js';
import {joinList, t} from './i18n.js';
import {trackShare} from './analytics.js';

// The relay (relay/README.md); empty hides flying together. ?relay= uses
// another one, e.g. ws://localhost:8787 for a local `wrangler dev`.
const DEFAULT_RELAY = 'wss://chill-flight-relay.jimmyorr.workers.dev';
const RELAY = ChillFlightLogic.RELAY_PARAM || DEFAULT_RELAY;
// Invite links from the apps point at the website
const WEB_URL = 'https://chillflight.app/';
const CONNECT_TIMEOUT_MS = 6000;
// Waits before trying to get back into the room after the connection drops,
// about two minutes in all (time offline doesn't count: that waits for the
// connection to come back, however long, as the room may still be there)
const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 15000, 30000, 30000];
// A ping goes to the relay this often, and a connection that's heard
// nothing back (not even the pong) for STALL_MS has stalled: a subway
// tunnel, or wifi that's gone without closing the socket
const PING_MS = 4000;
const STALL_MS = 12000;
// Back after a drop at least this long: say so
const BACK_TOAST_AFTER_MS = 5000;
// Hidden this long (another app, a locked phone), the connection is closed,
// and opened again on coming back
const HIDDEN_DISCONNECT_MS = 60 * 1000;
// Paused this long, the same, so a game left paused doesn't keep the room
// awake (and using up the relay's free allowance); flying on reconnects
const PAUSED_DISCONNECT_MS = 15 * 60 * 1000;
const NAME_KEY = 'chill_flight_name';
const BOTS_COUNT_KEY = 'chill_flight_bots';
const defaultCallsign = randomCallsign();

// The pause menu's Together tab, and its panel
const tabBtn = document.getElementById('fly-tab');
const tabDot = document.getElementById('fly-tab-dot');
const panel = document.querySelector('.pause-panel[data-panel="together"]');
const nameInput = document.getElementById('fly-name');
const selfRow = document.getElementById('fly-self');
const selfDot = document.getElementById('fly-self-dot');
const selfName = document.getElementById('fly-self-name');
const selfNote = document.getElementById('fly-self-note');
const roomChip = document.getElementById('room-chip');
const roomChipDots = document.getElementById('room-chip-dots');
const roomChipCode = document.getElementById('room-chip-code');
const codeInput = document.getElementById('fly-code');
const inviteBtn = document.getElementById('fly-invite-btn');
const joinBtn = document.getElementById('fly-join-btn');
const shareBtn = document.getElementById('fly-share-btn');
const leaveBtn = document.getElementById('fly-leave-btn');
const soloSection = document.getElementById('fly-solo');
const roomSection = document.getElementById('fly-room');
const roomCodeText = document.getElementById('fly-room-code');
const roomLabel = document.getElementById('fly-room-label');
const botsRow = document.getElementById('fly-bots-row');
const localBotsRow = document.getElementById('fly-local-bots-row');
const playersList = document.getElementById('fly-players');
const statusText = document.getElementById('fly-status');
const tagBtn = document.getElementById('fly-tag-btn');
const gamesBlock = document.getElementById('fly-games-block');
const gamesPicker = document.getElementById('fly-games');
const gameTagBtn = document.getElementById('fly-game-tag');
const gamePursuitBtn = document.getElementById('fly-game-pursuit');
const gameRaceBtn = document.getElementById('fly-game-race');
const gameFightBtn = document.getElementById('fly-game-fight');
const gameWavesBtn = document.getElementById('fly-game-waves');
const gameBalloonsBtn = document.getElementById('fly-game-balloons');
const gameFollowBtn = document.getElementById('fly-game-follow');
const raceCount = document.getElementById('race-count');
const tagChip = document.getElementById('tag-chip');
const gameBoard = document.getElementById('game-board');
const tagGlow = document.getElementById('tag-glow');
const botsInput = document.getElementById('fly-bots-input');
const botsBtn = document.getElementById('fly-bots-btn');
const soloBotCount = document.getElementById('fly-solo-bot-count');
const roomBotCount = document.getElementById('fly-room-bot-count');
const markersEl = document.getElementById('friend-markers');
const waveBtn = document.getElementById('mobile-wave-btn');

let socket = null;
// {code, id, seed, host} while in a room; or {local: true, id, seed} for a
// flight with bots on this device alone, which needs no connection and
// sends nothing until friends are invited
let room = null;
const peers = new Map();
let busy = false;
let leaving = false;
let reconnectTry = 0;
let reconnectTimer = null;
let linkTimer = null;
// When anything last came in, and the last ping went out (performance.now());
// whether this relay answers pings (an older one doesn't, so a quiet room
// can't be told from a stalled one there)
let heardAt = 0;
let pingedAt = 0;
let relayPongs = false;
// When the connection dropped (performance.now()), while getting back in
let droppedAt = null;
// This player's ids from before the connection dropped: the relay can
// still pass on what the old connection had sent, which isn't someone else
const oldIds = new Set();
let hiddenTimer = null;
let suspended = false;
let pausedSince = null;
// The Fly to button's icon: a small plane heading right
const PLANE_ICON =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
  '<path fill="currentColor" transform="rotate(90 12 12)" d="M21 16v-2l-8-5V3.5' +
  'c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 ' +
  '3.5 1v-1.5L13 19v-5.5l8 2.5z"/></svg>';
// Fly to a friend as soon as one is seen (after joining their flight)
let arriveOnJoin = false;
let sendTimer = null;
let lastSendAt = 0;
// Monotonic clock advancing by smoothed frame delta while flying, so sent
// timestamps and sampled positions match the local plane's physics step
let smoothNow = null;
let sentProfile = '';
// When your own last waggle started (performance.now())
let waggleAt = -Infinity;
// The game of tag ({it, plane, n, by, left, points}), when its "it" became
// it, and when the round ends (performance.now())
let tag = NO_TAG;
let tagSince = 0;
let tagEndsAt = 0;
// This player's points in the round, counted here (everyone else's come
// with their updates, as peer.points)
let myPoints = 0;
// Points a second being scored right now (for the glow), and the chip's text
let chipText = '';
let scoringRate = 0;
// On the run in pursuit: how far off the nearest cop is (for the glow)
let runnerCopDist = Infinity;
// On the run in a buggy pursuit, off the highway (scoring nothing)
let myOffRoad = false;
// When points were last added (performance.now()): they go by the clock,
// not the frame, so a slow device scores the same
let scoredAt = 0;
let gatherToId = null;
// Bots this player brought, by k ('1' to '3'): {bot (bot-logic.js), peer,
// name, livery, plane (out of games)}; and how many they want (0: none)
const myBots = new Map();
let botsWanted = 0;
let localBotCount = MAX_PLAYERS - 1;
try {
  localBotCount = clampBotCount(localStorage.getItem(BOTS_COUNT_KEY));
} catch {
  /* default */
}
// A game of tag just started: this player's bots are to gather for it
let gatherBotsPending = false;
// A buggy pursuit just started on a highway: lining up on it
let roadLineUpPending = false;
// Who was it before whoever's it now (a bot doesn't tag them straight back)
let tagBefore = null;
// The race ({n, by, plane, course, grid, go, results}, race-logic.js),
// and when it starts (performance.now())
let race = NO_RACE;
let raceGoAt = 0;
// This player's run: gates passed and finish time (ms from the start, or
// null); and where they were last frame, to see them pass through a gate
let myRace = {gates: 0, finish: null};
const racePrev = new THREE.Vector3();
let racePrevSet = false;
// The race has just started: everyone to the grid
let lineUpPending = false;
// When the race first looked over here (performance.now())
let raceOverSince = null;
// In someone's slipstream until then (performance.now())
let slipUntil = 0;
let countShown = '';
// Follow the leader (a mode of tag, follow-leader-logic.js): the leader's
// trail of rings as this device sees it, where each player and bot was
// last frame (to see them fly through a ring), and this player's run of
// rings in a row (for the chime) and when they last scored (for the glow)
const ribbon = new Ribbon();
const followPrev = new Map();
let followCombo = 0;
let followComboAt = -Infinity;
let followGlowRate = 0;
let followGlowUntil = 0;
// The dogfight ({active, mode, plane, n, by, arena, go, kills},
// fight-logic.js), when it starts (performance.now()), and its middle
let fight = NO_FIGHT;
let fightGoAt = 0;
let fightCenter = null;
let fightOverSince = null;
let fightSteppedAt = 0;
// The fight has just started: everyone to their places
let fightLineUpPending = false;
// The balloon pop game ({n, by, plane, seed, x, z, r, go, popped, results},
// balloon-logic.js) and, while a round is on, its balloons
let balloonGame = NO_BALLOONS;
let balloonList = null;
let balloonGoAt = 0;
let balloonOverSince = null;
const balloonPrev = new THREE.Vector3();
let balloonPrevSet = false;
// Waves out so far (a toast for each new one)
let balloonWaves = 1;
// The round has just started: anyone far off to the arena's edge
let balloonLineUpPending = false;
// Waves (waves-logic.js): how it's going, the landmark's middle, and the
// raiders this player's device flies, if they started it ({bot, peer} by
// number)
let waves = null;
let wavesBase = null;
const raiders = new Map();
let raiderCount = 0;
let waveAngle = 0;
let waveShown = 0;
let waveShownAt = -Infinity;
// Raiders shot down, to fly again: building a plane takes a moment
const raiderHangar = [];
// Everyone's kills this fight ({id: kills})
let fightKills = {};

function myName() {
  try {
    return cleanName(localStorage.getItem(NAME_KEY)) || defaultCallsign;
  } catch {
    return defaultCallsign;
  }
}

function myLivery() {
  return Math.max(0, ChillFlightLogic.PLANE_COLORS.indexOf(state.planeColor));
}

function isNativeApp() {
  return (
    (typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform()) ||
    window.__TAURI__ !== undefined
  );
}

// `rule`: how to play, on the toast that starts a game whose name doesn't say
function toast(title, rule) {
  Achievements.toast({emoji: '👋', label: t('FLY TOGETHER'), title, rule});
}

// What the panel says while the connection is down, getting back in
function linkNote() {
  if (!room || room.local || socket || suspended) return '';
  return navigator.onLine
    ? t('Reconnecting…')
    : t('Offline, waiting to reconnect…');
}

function setStatus(text) {
  if (!statusText) return;
  statusText.textContent = text;
  if (text && document.documentElement?.dataset.kbOpen === 'true') {
    statusText.scrollIntoView?.({block: 'nearest'});
  }
}

function send(msg) {
  if (socket?.readyState !== WebSocket.OPEN) return;
  // A connection that has stalled: skip rather than queue up old positions
  if (socket.bufferedAmount > 16 * 1024) return;
  socket.send(JSON.stringify(msg));
}

function sendHello() {
  const hello = {
    t: 'hello',
    name: myName(),
    plane: activePlaneType,
    livery: myLivery(),
  };
  if (tag.n > 0) {
    hello.tag = tag.it
      ? {...tag, left: timeLeft(), points: currentPoints()}
      : tag;
  }
  if (race.n > 0) hello.race = raceMessage();
  if (fight.n > 0) hello.fight = fightMessage();
  if (balloonGame.n > 0) hello.balloons = balloonMessage();
  sentProfile = `${hello.name}|${hello.plane}|${hello.livery}`;
  send(hello);
}

// --- OTHER PLAYERS' PLANES ---

function hexColor(livery) {
  const c = ChillFlightLogic.PLANE_COLORS[livery] ?? 0xffffff;
  return `#${c.toString(16).padStart(6, '0')}`;
}

function disposeGroup(group) {
  scene.remove(group);
  group.traverse((child) => {
    child.geometry?.dispose();
    const mat = child.material;
    if (mat) {
      mat.map?.dispose();
      mat.dispose();
    }
  });
}

// (Re)builds a player's plane for their plane type, livery and name
function buildPeer(peer) {
  if (peer.group) disposeGroup(peer.group);
  const type = PLANE_BUILDERS[peer.plane] ? peer.plane : 'biplane';
  const group = new THREE.Group();
  const model = buildPlaneModel(type, peer.livery, {
    police: !!peer.police,
    raider: peer.hostile ? (peer.ace ? 'ace' : 'raider') : null,
  });
  peer.materials = [];
  model.traverse((child) => {
    if (child.isMesh && child.material) {
      child.material = child.material.clone();
      peer.materials.push(child.material);
    }
  });
  peer.policeStrobeMats = peer.materials.filter(
    (m) => m.userData?.policeStrobe
  );
  group.add(model);
  group.visible = false;
  scene.add(group);
  peer.group = group;
  peer.model = model;
  peer.opacity = 1;
  peer.css = peer.hostile ? RAIDER_COLOR : hexColor(peer.livery);
  if (peer.marker) peer.marker.style.setProperty('--friend-color', peer.css);
  peer.props = model.propGroups || [model.propGroup];
  peer.smokeLast = new THREE.Vector3();
  peer.smokeColor = smokeColor(ChillFlightLogic.PLANE_COLORS[peer.livery]);
  peer.gear = 0;
  peer.hoverFold = 0;
}

// A friend's marker: at the screen's edge when they're out of view
function addMarker(peer) {
  if (!markersEl) return;
  const marker = document.createElement('div');
  marker.className = 'friend-marker';
  marker.hidden = true;
  const mark = document.createElement('div');
  mark.className = 'friend-mark';
  const text = document.createElement('div');
  text.className = 'friend-text';
  marker.append(mark, text);
  markersEl.append(marker);
  peer.marker = marker;
  peer.markerText = text;
  peer.markerKey = '';
}

function newPeer(id) {
  const peer = {
    id,
    name: '',
    plane: null,
    livery: 0,
    track: new PeerTrack(),
    group: null,
    marker: null,
    // When their waggle shows (performance.now(), after RENDER_DELAY_MS)
    waggleAt: -Infinity,
    // Their points in a game of tag (as they last said)
    points: 0,
  };
  addMarker(peer);
  peers.set(id, peer);
  return peer;
}

function addPeer(id) {
  if (peers.has(id)) return peers.get(id);
  const peer = newPeer(id);
  // Flying with someone, friend or bot: Squadron counts them
  Achievements.addProgress('squadron');
  return peer;
}

function removePeer(id) {
  const peer = peers.get(id);
  if (!peer) return;
  if (peer.group) disposeGroup(peer.group);
  peer.marker?.remove();
  peers.delete(id);
}

function onHello(peer, msg) {
  const name = cleanName(msg.name) || defaultCallsign;
  const homePlane = typeof msg.plane === 'string' ? msg.plane : 'biplane';
  const plane = gamePlane() || homePlane;
  const wantPolice =
    !!room && !!tag.it && tag.mode === 'pursuit' && tag.it !== peer.id;
  const livery =
    Number.isInteger(msg.livery) &&
    msg.livery >= 0 &&
    msg.livery < ChillFlightLogic.PLANE_COLORS.length
      ? msg.livery
      : 0;
  const isNew = !peer.name;
  peer.homePlane = homePlane;
  if (
    peer.name !== name ||
    peer.plane !== plane ||
    peer.livery !== livery ||
    Boolean(peer.police) !== wantPolice
  ) {
    Object.assign(peer, {name, plane, livery, police: wantPolice});
    buildPeer(peer);
  }
  if (isNew && peer.announce) toast(t('{name} joined', {name}));
  applyTag(readTag(msg.tag));
  if (msg.race) applyRace(readRace(msg.race));
  if (msg.fight) applyFight(readFight(msg.fight));
  if (msg.balloons) applyBalloons(readBalloons(msg.balloons));
  if (isNew && !ownerOf(peer.id)) syncBots();
  renderPanel();
}

function onMessage(event) {
  heardAt = performance.now();
  if (event.data === PONG) {
    relayPongs = true;
    return;
  }
  let msg;
  try {
    msg = JSON.parse(event.data);
  } catch {
    return;
  }
  if (!msg || typeof msg.f !== 'string' || msg.f === room?.id) return;
  if (oldIds.has(msg.f)) return;
  if (msg.t === 'joined') {
    addPeer(msg.f).announce = true;
    sendHello();
    // Someone's here: the bots say hello to them (and one makes room for
    // them once they've said theirs)
    for (const k of myBots.keys()) sendBotHello(k);
  } else if (msg.t === 'left') {
    const gone = [
      msg.f,
      ...[...peers.keys()].filter((id) => ownerOf(id) === msg.f),
    ];
    const name = peers.get(msg.f)?.name;
    for (const id of gone) removePeer(id);
    if (name) toast(t('{name} left', {name}));
    for (const id of gone) tagAfterLeaving(id);
    syncBots();
    renderPanel();
  } else if (msg.t === 'hello') {
    onHello(addPeer(msg.f), msg);
    syncBots();
  } else if (msg.t === 's') {
    // Stamped on arrival with the real clock: smoothNow stands still while
    // paused or hidden, and arrivals stamped with it then would put the
    // plane up to a second ahead for half a minute after
    const heardAt = performance.now();
    const s = unpackState(msg);
    if (s) {
      const peer = addPeer(msg.f);
      peer.heardAt = heardAt;
      peer.track.push(s, peer.heardAt);
      if (tag.it) peer.points = readPt(msg.pt, peer.points);
      if (race.course) readProgress(peer, msg);
    }
    // Their bots, at the same moment
    if (Array.isArray(msg.b)) {
      for (const b of msg.b.slice(0, MAX_PLAYERS)) {
        if (typeof b?.k !== 'string') continue;
        const bs = unpackState({...b, t: 's', ts: msg.ts});
        if (!bs) continue;
        const peer = addPeer(botId(msg.f, b.k));
        peer.isBot = true;
        peer.heardAt = heardAt;
        peer.track.push(bs, heardAt);
        if (tag.it) peer.points = readPt(b.pt, peer.points);
        if (race.course) readProgress(peer, b);
      }
    }
    readWaveUpdate(msg, heardAt);
  } else if (msg.t === 'waggle') {
    // Shown when their plane, drawn a moment behind, gets there
    addPeer(msg.f).waggleAt = performance.now() + RENDER_DELAY_MS;
    botsWaveBack(msg.f);
  } else if (msg.t === 'bot') {
    if (typeof msg.k !== 'string' || !msg.k) return;
    const id = botId(msg.f, msg.k);
    if (msg.bye) {
      botGone(id);
    } else if (msg.waggle) {
      addPeer(id).waggleAt = performance.now() + RENDER_DELAY_MS;
      botsWaveBack(id);
    } else if (msg.hello) {
      const peer = addPeer(id);
      peer.isBot = true;
      onHello(peer, {...msg.hello, tag: undefined});
      syncBots();
    }
  } else if (msg.t === 'bots') {
    if (msg.on === false && botsWanted) {
      botsWanted = 0;
      syncBots();
    }
    renderPanel();
  } else if (msg.t === 'tag') {
    applyTag(readTag({...msg, by: msg.f}));
  } else if (msg.t === 'race') {
    applyRace(readRace({...msg, by: msg.f}));
  } else if (msg.t === 'fight') {
    applyFight(readFight({...msg, by: msg.f}));
  } else if (msg.t === 'balloons') {
    applyBalloons(readBalloons({...msg, by: msg.f}));
  } else if (msg.t === 'pop') {
    readPop(msg);
  } else if (
    msg.t === 'hit' ||
    msg.t === 'down' ||
    msg.t === 'msl' ||
    msg.t === 'flr'
  ) {
    hooks.onCombatMessage?.(msg);
  }
}

// --- TAG ---

function nameOf(id) {
  return peers.get(id)?.name || t('A friend');
}

// The vehicle locked in for a game, as last set (applyBoost)
let appliedPlane = null;
// The last game's vehicle: after it, everyone stays in it (bots too)
// until this player picks another
let lastGamePlane = null;
let lastBustAward = null;
const _scorePos = new THREE.Vector3();

function isPursuitMode() {
  return !!tag.it && tag.mode === 'pursuit';
}

function isFollowMode() {
  return !!tag.it && tag.mode === 'follow';
}

function copCountNow() {
  if (!room || !tag.it) return 1;
  let count = tag.it !== room.id ? 1 : 0;
  for (const peer of peers.values()) {
    if (peer.name && peer.id !== tag.it) count++;
  }
  return Math.max(1, count);
}

function findItPosition(rawNow) {
  if (!room || !tag.it) return null;
  const mineIt = [...myBots.values()].find((m) => m.peer.id === tag.it);
  if (mineIt) {
    return _scorePos.set(mineIt.bot.x, mineIt.bot.y, mineIt.bot.z);
  }
  if (tag.it === room.id) {
    return !state.isPaused && !state.isCrashed ? planeGroup.position : null;
  }
  const peer = peers.get(tag.it);
  if (peer?.group?.visible && !peer.crashed && !isAway(peer, rawNow)) {
    return peer.group.position;
  }
  return null;
}

// The vehicle everyone's in for the game on (null: none)
function gamePlane() {
  if (!room) return null;
  return tag.it
    ? tag.plane
    : race.course
      ? race.plane
      : fight.active
        ? fight.plane
        : balloonList
          ? balloonGame.plane
          : null;
}

// The top-speed boost now: whoever's it in tag, police/runner in pursuit, a
// racer in a slipstream; and on the grid before a race, held to a slow
// formation (planes) or standing still (buggies)
function speedBoost() {
  if (!room) return 1;
  if (tag.it) {
    if (tag.mode === 'pursuit') {
      const now = performance.now();
      const isRunner = tag.it === room.id;
      const itPos = !isRunner ? findItPosition(now) : null;
      const runnerDist = itPos ? planeGroup.position.distanceTo(itPos) : 0;
      return pursuitSpeedBoost({
        isRunner,
        sinceMs: now - tagSince,
        runnerDist,
        copCount: copCountNow(),
      });
    }
    if (tag.mode === 'follow') return tag.it === room.id ? 1 : FOLLOW.SPEED;
    return tag.it === room.id ? TAG_SPEED_BOOST : 1;
  }
  if (fight.active) {
    const top = PLANE_HANDLING[fight.plane]?.topKts ?? 280;
    if (performance.now() < fightGoAt) return holdKts(fight.plane) / top;
    return fightSpeed(top);
  }
  if (!race.course || !race.grid.includes(room.id)) return 1;
  if (myRace.finish !== null) return 1;
  const now = performance.now();
  if (now < raceGoAt) {
    const top = PLANE_HANDLING[race.plane]?.topKts ?? 280;
    return Math.max(0.001, holdKts(race.plane) / top);
  }
  return now < slipUntil ? SLIP.BOOST : 1;
}

// Sets the boost (and the vehicle), keeping a full throttle full
function applyBoost() {
  const boost = speedBoost();
  const plane = gamePlane();
  if (
    Math.abs(boost - (state.mpSpeedBoost ?? 1)) < 0.002 &&
    plane === appliedPlane
  ) {
    return;
  }
  appliedPlane = plane;
  if (plane) lastGamePlane = plane;
  const prevMax = getMaxFlightSpeedMult();
  const wasAtMax = state.targetFlightSpeed >= prevMax - 0.02;
  setLockedPlane(plane);
  state.mpSpeedBoost = boost;
  const newMax = getMaxFlightSpeedMult();
  if (wasAtMax && plane) {
    state.targetFlightSpeed = newMax;
  } else if (state.targetFlightSpeed > newMax) {
    state.targetFlightSpeed = newMax;
  }
}

function refreshTag() {
  const inTag = !!room && !!tag.it;
  const pursuit = inTag && tag.mode === 'pursuit';
  const amIt = inTag && tag.it === room.id;
  appliedPlane = undefined;
  applyBoost();
  setPoliceMode(pursuit && !amIt);
  const follow = inTag && tag.mode === 'follow';
  state.mpForceSmoke = inTag && (pursuit || follow ? amIt : !amIt);
  hooks.syncSmokeUI?.();

  const locked = gamePlane();
  for (const peer of peers.values()) {
    peer.markerKey = '';
    const wantPolice = pursuit && tag.it !== peer.id;
    const wantPlane = locked || peer.homePlane || peer.plane;
    if (
      peer.name &&
      (Boolean(peer.police) !== wantPolice ||
        (wantPlane && peer.plane !== wantPlane))
    ) {
      peer.police = wantPolice;
      if (wantPlane) peer.plane = wantPlane;
      buildPeer(peer);
    }
  }
  if (!inTag) {
    scoringRate = 0;
    showGlow();
  }
  renderTagChip();
  renderPanel();
}

function killsText(n) {
  return n === 1 ? t('1 kill') : t('{n} kills', {n});
}

// The chip under the HUD in a game of tag, pursuit, race or fight
function renderTagChip() {
  if (!tagChip) return;
  if (room && race.course) {
    renderRaceChip();
    return;
  }
  if (room && balloonList) {
    renderBalloonChip();
    return;
  }
  if (room && fight.active) {
    renderFightChip();
    return;
  }
  const inTag = !!room && !!tag.it;
  const pursuit = inTag && tag.mode === 'pursuit';
  const amIt = inTag && tag.it === room.id;
  tagChip.hidden = !inTag;
  tagChip.classList.toggle('mine', amIt);
  if (!inTag) {
    chipText = '';
    return;
  }
  const left = timeLeft();
  const forming =
    tag.mode === 'follow' && performance.now() - tagSince < FOLLOW.GATHER_MS;
  const who =
    tag.mode === 'follow'
      ? amIt
        ? forming
          ? t('Get ready to lead')
          : t("You're leading")
        : forming
          ? t('Form up behind {name}', {name: nameOf(tag.it)})
          : t('Follow {name}', {name: nameOf(tag.it)})
      : pursuit
        ? amIt
          ? myOffRoad
            ? t('Off the highway')
            : t('On the run')
          : t('Chasing {name}', {name: nameOf(tag.it)})
        : amIt
          ? t("You're it")
          : t('{name} is it', {name: nameOf(tag.it)});
  const text =
    left > 0
      ? `${who} · ${pointsText(Math.floor(myPoints))} · ${formatTagTime(left)}`
      : t("Time's up · {points}", {points: pointsText(Math.floor(myPoints))});
  if (text === chipText) return;
  chipText = text;
  tagChip.textContent = text;
}

function pointsText(n) {
  return n === 1 ? t('1 point') : t('{n} points', {n});
}

// The round's time to go (ms)
function timeLeft() {
  return tag.it ? Math.max(0, tagEndsAt - performance.now()) : 0;
}

// A player's points as they sent them, or what we had
function readPt(pt, had) {
  return typeof pt === 'number' && pt >= 0 && Number.isFinite(pt)
    ? Math.floor(pt)
    : had;
}

// Everyone's points as this player knows them: {id: points}
function currentPoints() {
  const points = {};
  if (!room) return points;
  points[room.id] = Math.floor(myPoints);
  for (const peer of peers.values()) {
    if (peer.name) points[peer.id] = Math.floor(peer.points || 0);
  }
  return points;
}

// A friend whose updates have stopped (a stalled connection), or who has
// paused: drawn as a ghost, and can't be tagged
function isAway(peer, now) {
  if (peer.track.latest?.flags & FLAGS.paused) return true;
  return now - (peer.heardAt ?? now) > QUIET_MS;
}

function adjustOwnedPoints(id, delta) {
  if (!room || !id || !delta) return;
  if (id === room.id) {
    myPoints = Math.max(0, myPoints + delta);
    return;
  }
  const mine = [...myBots.values()].find((m) => m.peer.id === id);
  if (mine) mine.peer.points = Math.max(0, (mine.peer.points || 0) + delta);
}

function setTag(next) {
  const was = tag.it;
  const wasPursuit = tag.mode === 'pursuit';
  const wasFollow = tag.mode === 'follow';
  if (next.it !== was) tagBefore = was;
  const starting = !was && !!next.it;
  // Started by the dash to the crate this player was in: everyone's
  // already there, so nobody's lined up or gathered
  const fromDash = starting && !!next.dash && !!race.course?.dash;
  tag = next;
  myOffRoad = false;
  // A new leader (or none): their trail starts afresh
  if (tag.it !== was || tag.mode !== 'follow') {
    ribbon.reset(tag.mode === 'follow' ? tag.it : null);
    followPrev.clear();
    followCombo = 0;
  }
  tagSince = performance.now();
  if (tag.it) tagEndsAt = tagSince + tag.left;
  if (starting) {
    myPoints = 0;
    lastBustAward = null;
    for (const peer of peers.values()) peer.points = 0;
    // Any race or fight gives way (and its results go); a dash's crate is picked up
    if (fromDash && next.dash === 1) hideCourse(true);
    if (race.n > 0) clearRace();
    if (fight.active) clearFight();
    if (balloonGame.n > 0) clearBalloons();
  }
  // Award +25 bust bounty to whoever landed the catch in pursuit (rolling back
  // if a simultaneous optimistic local bust lost a tie-breaker on the same `n`).
  if (tag.mode === 'pursuit' && tag.bustedBy && tag.n > 0) {
    if (
      lastBustAward &&
      lastBustAward.n === tag.n &&
      lastBustAward.id !== tag.bustedBy
    ) {
      adjustOwnedPoints(lastBustAward.id, -PURSUIT_BUST_POINTS);
      lastBustAward = null;
    }
    if (
      !lastBustAward ||
      lastBustAward.n !== tag.n ||
      lastBustAward.id !== tag.bustedBy
    ) {
      adjustOwnedPoints(tag.bustedBy, PURSUIT_BUST_POINTS);
      lastBustAward = {n: tag.n, id: tag.bustedBy};
    }
  }
  // Whoever we hadn't heard from yet (arriving mid-game) starts from the
  // message's count
  if (tag.it) {
    for (const peer of peers.values()) {
      peer.points = Math.max(peer.points || 0, tag.points[peer.id] || 0);
    }
    if (room) myPoints = Math.max(myPoints, tag.points[room.id] || 0);
  }
  if (fromDash) {
    gatherToId = null;
    gatherBotsPending = false;
    roadLineUpPending = false;
  } else if (starting && tag.mode === 'pursuit' && tag.road) {
    // Everyone to their places on the highway (pursuitLineUp)
    gatherToId = null;
    gatherBotsPending = false;
    roadLineUpPending = true;
  } else if (starting && tag.mode === 'pursuit') {
    const mineIt = [...myBots.values()].find((m) => m.peer.id === tag.it);
    gatherToId = tag.it !== room?.id && !mineIt ? tag.it : null;
    gatherBotsPending = myBots.size > 0;
  } else if (tag.it && tag.mode === 'follow' && tag.it !== was) {
    // Each turn, everyone lines up behind the new leader
    const mineIt = [...myBots.values()].find((m) => m.peer.id === tag.it);
    gatherToId = tag.it !== room?.id && !mineIt ? tag.it : null;
    gatherBotsPending = myBots.size > 0;
  } else if (!was && tag.it && tag.it !== room?.id && tag.by === tag.it) {
    gatherToId = tag.it;
    gatherBotsPending = false;
  } else if (!tag.it) {
    gatherToId = null;
    gatherBotsPending = false;
  } else {
    gatherBotsPending = starting && tag.by === tag.it;
  }
  const followMsg = tag.it ? tag.mode === 'follow' : wasFollow;
  if (tag.it !== was && followMsg) {
    if (tag.it) {
      playRaceBeep(true);
      toast(
        tag.it === room?.id
          ? t('Your turn to lead')
          : t('{name} is leading', {name: nameOf(tag.it)}),
        starting && t('Take turns leading, fly through their smoke rings')
      );
    } else {
      const win = room
        ? tagWinner(tag.points, [room.id, ...peers.keys()])
        : null;
      if (win?.ids.length > 1) {
        const names = win.ids.map((id) =>
          id === room.id ? t('You') : nameOf(id)
        );
        toast(
          t('Follow the leader is over · {who} share the win', {
            who: joinList(names),
          })
        );
      } else if (win) {
        toast(
          t('Follow the leader is over · {who} won with {points}', {
            who: win.id === room.id ? t('You') : nameOf(win.id),
            points: pointsText(win.points),
          })
        );
      } else {
        toast(t('Follow the leader is over'));
      }
    }
  } else if (tag.it !== was) {
    const pursuitMsg = tag.it ? tag.mode === 'pursuit' : wasPursuit;
    if (tag.it && pursuitMsg) playPoliceYelp();
    if (!tag.it) {
      const win = room
        ? tagWinner(tag.points, [room.id, ...peers.keys()])
        : null;
      if (win?.ids.length > 1) {
        const names = win.ids.map((id) =>
          id === room.id ? t('You') : nameOf(id)
        );
        const who = joinList(names);
        toast(
          pursuitMsg
            ? t('Pursuit over · {who} share the win', {who})
            : t('Tag is over · {who} share the win', {who})
        );
      } else if (win) {
        const who = win.id === room.id ? t('You') : nameOf(win.id);
        toast(
          pursuitMsg
            ? t('Pursuit over · {who} won with {points}', {
                who,
                points: pointsText(win.points),
              })
            : t('Tag is over · {who} won with {points}', {
                who,
                points: pointsText(win.points),
              })
        );
      } else {
        toast(pursuitMsg ? t('Pursuit over') : t('Tag is over'));
      }
    } else if (pursuitMsg) {
      if (fromDash && next.dash === 1) {
        toast(
          tag.it === room?.id
            ? t("You got the crate! You're on the run")
            : t('{name} got the crate and is on the run', {
                name: nameOf(tag.it),
              })
        );
      } else if (tag.bustedBy === room?.id && was) {
        toast(t("Busted {name}! You're on the run", {name: nameOf(was)}));
      } else if (was === room?.id && tag.bustedBy) {
        toast(t('{name} busted you!', {name: nameOf(tag.bustedBy)}));
      } else {
        toast(
          tag.it === room?.id
            ? t("You're on the run!")
            : t('{name} is on the run', {name: nameOf(tag.it)}),
          starting && t('Cops chase one runner')
        );
      }
    } else if (tag.it === room?.id) toast(t("You're it"));
    else if (was === room?.id) {
      toast(t('You tagged {name}', {name: nameOf(tag.it)}));
    } else toast(t('{name} is it', {name: nameOf(tag.it)}));
  }
  refreshTag();
  // A pursuit starting, or this player just going on the run: full
  // throttle, or the cops (at their top speed) bust a cruising runner the
  // moment the head start's over
  if (
    room &&
    tag.it &&
    tag.mode === 'pursuit' &&
    (starting || (tag.it === room.id && was !== room.id))
  ) {
    state.targetFlightSpeed = getMaxFlightSpeedMult();
  }
  if (gatherToId && !state.isIntroTransitionActive) gatherForTag();
}

// A game of tag as someone else sent it: kept if it's newer than ours
function applyTag(next) {
  if (!next || !room || !isNewerTag(next, tag)) return;
  if (next.it && next.it !== room.id && !peers.has(next.it)) {
    // It's someone who's already gone
    setTag({
      ...next,
      it: nextIt([room.id, ...peers.keys()]),
      bustedBy: '',
      n: next.n + 1,
      by: '~',
    });
    return;
  }
  setTag(next);
}

// Says who's it now (null ends the game)
function sendTag(
  it,
  {
    mode = null,
    bustedBy = '',
    road = null,
    plane: startPlane = null,
    dash = 0,
  } = {}
) {
  if (!room) return;
  const starting = !tag.it && !!it;
  const gameMode = mode || (tag.mode === 'tag' ? 'tag' : tag.mode);
  const plane = it
    ? starting
      ? tagPlane(startPlane || activePlaneType)
      : tag.plane || tagPlane(activePlaneType)
    : null;
  const next = {
    mode: gameMode,
    it,
    plane,
    n: tag.n + 1,
    by: room.id,
    bustedBy: it ? bustedBy : '',
    road: it && gameMode === 'pursuit' ? (starting ? road : tag.road) : null,
    dash: starting && gameMode === 'pursuit' ? dash : 0,
    // Follow the leader: each new leader gets a whole turn
    led: gameMode === 'follow' ? withLed(starting ? [] : tag.led, it) : [],
    left:
      gameMode === 'follow' && it && it !== tag.it
        ? FOLLOW.TURN_MS
        : starting
          ? TAG_ROUND_MS
          : it
            ? Math.round(timeLeft())
            : 0,
    points: starting ? {} : currentPoints(),
  };
  setTag(next);
  send({t: 'tag', ...next});
}

// A pursuit starts with a dash to a red smoke crate: everyone on a race's
// grid behind this player, in their vehicle, and whoever gets to the crate
// first goes on the run (claimCrate). In buggies the crate's on the
// nearest highway, and the chase goes on along it; with none near, the
// runner's picked at random and the chase is anywhere.
function startPursuit() {
  if (!room) return;
  const plane = tagPlane(activePlaneType);
  const topKts = PLANE_HANDLING[plane]?.topKts ?? 280;
  const lead = leaderNow();
  const course =
    plane === 'buggy'
      ? roadDashCourse(lead, topKts, highwayRuns, undefined, highwayOnGround)
      : dashCourse(
          lead,
          topKts,
          Math.floor(Math.random() * 2 ** 31),
          getElevation,
          WATER_LEVEL
        );
  if (!course) {
    const ids = [room.id];
    for (const peer of peers.values()) if (peer.name) ids.push(peer.id);
    sendTag(pickPursuitRunner(ids) || room.id, {mode: 'pursuit'});
    return;
  }
  if (tag.it) sendTag(null);
  const grid = [room.id];
  for (const peer of peers.values()) if (peer.name) grid.push(peer.id);
  grid.sort();
  setRace({
    n: race.n + 1,
    by: room.id,
    plane,
    course,
    grid,
    go: RACE_SETTLE_MS + RACE_COUNT_MS,
    results: null,
  });
  send({t: 'race', ...raceMessage()});
}

// The crate's been got by `id` (this player or one of their bots; or with
// `closest`, nobody got it in time and they were nearest): they go on the
// run, the chase starting there. Two at once: the tag message with the
// lower sender wins on every screen (isNewerTag)
function claimCrate(id, closest = false) {
  if (!room || !race.course?.dash || tag.it) return;
  const {course} = race;
  const crate = course.gates[0];
  const road = course.road
    ? {
        n: course.road.n,
        a: roadAlong(course.road.n, crate.x, crate.z),
        d: course.road.d,
      }
    : null;
  sendTag(id, {
    mode: 'pursuit',
    road,
    plane: race.plane,
    dash: closest ? 2 : 1,
  });
}

// A buggy pursuit on a highway: whether (x, z) is on it (any highway counts)
function onHighway(x, z) {
  return ChillFlightLogic.getRoadFactor(x, z) >= 0.5;
}

// A buggy pursuit starting on its highway: this player and their bots to
// their places on it, the runner at the front and the cops behind
function pursuitLineUp() {
  roadLineUpPending = false;
  if (!room || !tag.it || !tag.road) return;
  const cops = [room.id, ...peers.keys()].filter((id) => id !== tag.it).sort();
  const place = (id) => {
    const spot = pursuitRoadSpot(
      tag.road,
      id === tag.it ? -1 : Math.max(0, cops.indexOf(id))
    );
    spot.y = Math.max(
      surfaceAt(spot.x, spot.z, Infinity),
      highwayDeckY(spot.x, spot.z)
    );
    return spot;
  };
  const me = place(room.id);
  if (hooks.movePlane) {
    hooks.movePlane(me.x, me.y, me.z, me.heading, getMaxFlightSpeedMult());
  }
  for (const {bot, peer} of myBots.values()) {
    Object.assign(bot, place(peer.id), {
      vs: 0,
      aim: null,
      pitch: 0,
      bank: 0,
      stuckFor: 0,
      escapeFor: 0,
      needsRescue: false,
      window: null,
      roadD: 0,
    });
  }
}

// Someone left: if they were it, the lowest id still here is (worked out
// the same on every screen); alone, the game's over
function tagAfterLeaving(id) {
  if (!tag.it) return;
  const points = currentPoints();
  if (peers.size === 0) {
    setTag({
      mode: tag.mode,
      it: null,
      plane: null,
      n: tag.n + 1,
      by: '~',
      bustedBy: '',
      road: null,
      left: 0,
      points,
    });
  } else if (tag.it === id && tag.mode === 'follow') {
    // Follow the leader: on to whoever's next to lead, or it's over
    const next = nextLeader(followSeats(), tag.led);
    setTag({
      ...tag,
      it: next,
      plane: next ? tag.plane : null,
      n: tag.n + 1,
      by: '~',
      led: withLed(tag.led, next),
      left: next ? FOLLOW.TURN_MS : 0,
      points,
    });
  } else if (tag.it === id) {
    setTag({
      mode: tag.mode,
      it: nextIt([room.id, ...peers.keys()]),
      plane: tag.plane,
      n: tag.n + 1,
      by: '~',
      bustedBy: '',
      road: tag.road,
      left: Math.round(timeLeft()),
      points,
    });
  }
}

// Scores a frame of the round: this player's points and their bots', and
// the glow round the screen while scoring. Once time's up, whoever's it
// ends the round, or anyone, should they not.
function scoreTag(rawNow) {
  scoringRate = 0;
  if (!room || !tag.it) {
    showGlow();
    return;
  }
  // Not across a pause, or past the end of the round
  const to = Math.min(rawNow, tagEndsAt);
  const dt = Math.min(1, Math.max(0, to - Math.max(scoredAt, tagSince)) / 1000);
  scoredAt = rawNow;
  if (rawNow < tagEndsAt) {
    const itPos = findItPosition(rawNow);
    const tagTopKts =
      PLANE_HANDLING[tag.plane || activePlaneType]?.topKts ?? 280;
    if (tag.mode === 'pursuit') {
      const spots = playerSpots(rawNow);
      const nearestCopTo = (rx, ry, rz) => {
        let best = Infinity;
        for (const p of spots) {
          if (p.id === tag.it || p.paused) continue;
          const d = Math.hypot(p.x - rx, p.y - ry, p.z - rz);
          if (d < best) best = d;
        }
        return best;
      };
      if (!state.isPaused && !state.isCrashed) {
        if (tag.it === room.id) {
          const {x, y, z} = planeGroup.position;
          runnerCopDist = nearestCopTo(x, y, z);
          myOffRoad = !!tag.road && (state.isOnWater || !onHighway(x, z));
          scoringRate = pursuitPointsRate({
            isRunner: true,
            nearestCopDist: runnerCopDist,
            onRoad: !myOffRoad,
            topKts: tagTopKts,
          });
          myPoints += scoringRate * dt;
        } else if (itPos) {
          scoringRate = pursuitPointsRate({
            isRunner: false,
            runnerDist: planeGroup.position.distanceTo(itPos),
            topKts: tagTopKts,
          });
          myPoints += scoringRate * dt;
        }
      }
      for (const {bot, peer} of myBots.values()) {
        if (peer.id === tag.it) {
          const rate = pursuitPointsRate({
            isRunner: true,
            nearestCopDist: nearestCopTo(bot.x, bot.y, bot.z),
            onRoad:
              !tag.road || (bot.y > WATER_LEVEL + 1 && onHighway(bot.x, bot.z)),
            topKts: tagTopKts,
          });
          peer.points = (peer.points || 0) + rate * dt;
        } else if (itPos) {
          const d = Math.hypot(
            bot.x - itPos.x,
            bot.y - itPos.y,
            bot.z - itPos.z
          );
          const rate = pursuitPointsRate({
            isRunner: false,
            runnerDist: d,
            topKts: tagTopKts,
          });
          peer.points = (peer.points || 0) + rate * dt;
        }
      }
    } else if (tag.mode === 'follow') {
      // Scored ring by ring (stepFollow); the glow shows the last ones
      scoringRate = rawNow < followGlowUntil ? followGlowRate : 0;
    } else if (itPos) {
      if (tag.it !== room.id && !state.isPaused && !state.isCrashed) {
        scoringRate = tagPointsRate(
          planeGroup.position.distanceTo(itPos),
          tagTopKts
        );
        myPoints += scoringRate * dt;
      }
      for (const {bot, peer} of myBots.values()) {
        if (peer.id === tag.it) continue;
        const d = Math.hypot(bot.x - itPos.x, bot.y - itPos.y, bot.z - itPos.z);
        peer.points = (peer.points || 0) + tagPointsRate(d, tagTopKts) * dt;
      }
    }
  } else {
    const late = rawNow - tagEndsAt;
    const mine = tag.it === room.id || ownerOf(tag.it) === room.id;
    if (late > (mine ? TAG_END_MS : TAG_END_LATE_MS)) {
      // Follow the leader: the next leader's turn, until everyone's led
      sendTag(
        tag.mode === 'follow' ? nextLeader(followSeats(), tag.led) : null
      );
    }
  }
  showGlow();
  renderTagChip();
}

// The soft glow round the screen's edge while scoring: gold in tag, red/blue
// strobe heat on the runner or blue pursuit glow on close cops in pursuit
const PURSUIT_FLASH_DIST = TAG_RADIUS * 3;
const PURSUIT_WARN_DIST = 800;

function showGlow() {
  if (!tagGlow) return;
  let level = '';
  let mode = '';
  if (isPursuitMode()) {
    if (tag.it === room?.id && !state.isPaused && !state.isCrashed) {
      // Red/blue flashing only once a cop is about to bust you, a steady
      // red glow as one closes in; nothing while they're far behind
      if (runnerCopDist < PURSUIT_FLASH_DIST) {
        level = 'near';
        mode = 'pursuit-heat';
      } else if (runnerCopDist < PURSUIT_WARN_DIST) {
        level = 'far';
        mode = 'pursuit-warn';
      }
    } else if (scoringRate > 0) {
      level = 'far';
      mode = 'pursuit-cop';
    }
  } else {
    level = scoringRate > 1 ? 'near' : scoringRate > 0 ? 'far' : '';
  }
  if (tagGlow.dataset.level !== level) tagGlow.dataset.level = level;
  if (tagGlow.dataset.mode !== mode) tagGlow.dataset.mode = mode;
}

// --- FOLLOW THE LEADER ---

// Everyone who can take a turn leading: this player and everyone here
function followSeats() {
  if (!room) return [];
  const seats = [room.id];
  for (const peer of peers.values()) if (peer.name) seats.push(peer.id);
  return seats;
}

// The smoke colour of whoever leads (THREE.Color)
const _leadColor = new THREE.Color();
function leaderColor(id) {
  if (id === room?.id) {
    return smokeColor(ChillFlightLogic.PLANE_COLORS[myLivery()], _leadColor);
  }
  return peers.get(id)?.smokeColor || _leadColor.set(0xffffff);
}

// A frame of follow the leader: the leader's rings laid (after the turn's
// gather) and drawn; this player and their bots scored for each ring they
// fly through; and, when the leader is this player or one of their bots,
// the leader's style points for each ring a follower gets through first
function stepFollow(rawNow) {
  if (!room || !isFollowMode()) {
    if (ribbon.leader !== null) ribbon.reset(null);
    hideRings();
    return;
  }
  const plane = tag.plane || activePlaneType;
  const topKts = PLANE_HANDLING[plane]?.topKts ?? 280;
  const driving = plane === 'buggy';
  const scale = followScale(topKts);
  const spots = playerSpots(rawNow);
  const lead = spots.find((p) => p.id === tag.it);
  const sinceTurn = rawNow - tagSince;
  if (
    lead &&
    !lead.paused &&
    sinceTurn >= FOLLOW.GATHER_MS &&
    rawNow < tagEndsAt
  ) {
    const ground = driving
      ? surfaceAt(lead.x, lead.z, lead.y + 1)
      : Math.max(getElevation(lead.x, lead.z), WATER_LEVEL);
    ribbon.lay(rawNow, lead, lead.y - ground, ringSpacing(topKts), driving);
  }
  ribbon.prune(rawNow);
  const leaderMine = tag.it === room.id || ownerOf(tag.it) === room.id;
  const leaderBot = [...myBots.values()].find((m) => m.peer.id === tag.it);
  for (const p of spots) {
    const prev = followPrev.get(p.id);
    followPrev.set(p.id, {x: p.x, y: p.y, z: p.z});
    if (p.id === tag.it || p.paused || !prev) continue;
    if (Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z) > FOLLOW.JUMP) {
      continue;
    }
    const isMe = p.id === room.id;
    const botEntry = isMe
      ? null
      : [...myBots.values()].find((m) => m.peer.id === p.id);
    if (!isMe && !botEntry && !leaderMine) continue;
    for (const ring of ribbon.rings) {
      if (ring.hits.has(p.id)) continue;
      const pts = ringPoints(ring, prev, p, scale, driving);
      if (!pts) continue;
      const first = ring.hits.size === 0;
      ring.hits.add(p.id);
      if (isMe) {
        myPoints += pts;
        followCombo =
          rawNow - followComboAt < FOLLOW.COMBO_MS ? followCombo + 1 : 1;
        followComboAt = rawNow;
        followGlowRate = pts;
        followGlowUntil = rawNow + 700;
        playFollowChime(followCombo, pts);
      } else if (botEntry) {
        botEntry.peer.points = (botEntry.peer.points || 0) + pts;
      }
      // The leader's style, paid once a follower makes it through
      if (first && leaderMine && ring.style > 0) {
        const bonus = ring.style * FOLLOW.STYLE_POINTS;
        if (tag.it === room.id) {
          myPoints += bonus;
          followGlowRate = 1;
          followGlowUntil = rawNow + 500;
        } else if (leaderBot) {
          leaderBot.peer.points = (leaderBot.peer.points || 0) + bonus;
        }
      }
    }
  }
  drawRings(
    ribbon.rings,
    rawNow,
    leaderColor(tag.it),
    (driving ? FOLLOW.BUGGY_RING : FOLLOW.RING) * (driving ? 1 : scale),
    driving ? FOLLOW.BUGGY_UP : 0,
    room.id,
    tag.it === room.id ? lead : null
  );
}

// --- RACE ---

// A plane holds its level speed on the grid; a buggy waits
function holdKts(plane) {
  return plane === 'buggy' ? 0 : (PLANE_HANDLING[plane]?.levelKts ?? 80);
}

function highwayRuns(n, along) {
  return ChillFlightLogic.highwayRunsAt(n, along, simplex, {
    WATER_LEVEL,
    MOUNTAIN_LEVEL,
  });
}

// Whether highway n is on the ground at `along`, not a bridge (its planned
// deck within 10 of the ground there, as terrain-chunks.js decides), so a
// road race doesn't start on one
function highwayOnGround(n, along) {
  const p = ChillFlightLogic.roadPoint(
    n,
    along,
    ChillFlightLogic.roadCenter(n, along)
  );
  return highwayDeckY(p.x, p.z) - 0.75 - getElevation(p.x, p.z) <= 10;
}

// The top of a highway's deck at (x, z) where it's on the ground, worked
// out from the road's plan, so it's right before its chunk has loaded
function highwayDeckY(x, z) {
  return (
    ChillFlightLogic.highwayY(
      x,
      z,
      simplex,
      {WATER_LEVEL, MOUNTAIN_LEVEL},
      null
    ) + 0.75
  );
}

// Where an arch stands: the road's deck, or the ground or water there
function gateHeight(x, z) {
  return surfaceAt(x, z, Infinity);
}

// The race as a message (for a hello, or starting it)
function raceMessage() {
  if (!race.course) {
    return {
      n: race.n,
      by: race.by,
      end: true,
      results: packResults(
        Object.entries(race.results || {}).map(([id, r]) => ({id, ...r}))
      ),
    };
  }
  return {
    n: race.n,
    by: race.by,
    plane: race.plane,
    course: packCourse(race.course),
    grid: race.grid,
    go: Math.round(raceGoAt - performance.now()),
  };
}

// A racer's gates and finish as they sent them
function readProgress(peer, msg) {
  if (typeof msg.rg === 'number' && msg.rg >= 0 && Number.isFinite(msg.rg)) {
    peer.raceGates = Math.max(peer.raceGates || 0, Math.floor(msg.rg));
  }
  if (typeof msg.rf === 'number' && msg.rf >= 0 && Number.isFinite(msg.rf)) {
    peer.raceFinish = Math.round(msg.rf);
  }
}

// Everyone on the grid who's still here: [{id, gates, finish}]
function racers() {
  const out = [];
  for (const id of race.grid) {
    if (id === room.id) {
      out.push({id, gates: myRace.gates, finish: myRace.finish});
    } else if (peers.has(id)) {
      const peer = peers.get(id);
      out.push({
        id,
        gates: peer.raceGates || 0,
        finish: peer.raceFinish ?? null,
      });
    }
  }
  return out;
}

// No race, and no results either (a game of tag starting, leaving)
function clearRace() {
  race = {...NO_RACE, n: race.n};
  hideCourse();
  lineUpPending = false;
  raceOverSince = null;
  showCount('');
}

function setRace(next) {
  const was = race;
  race = next;
  raceOverSince = null;
  if (race.course) {
    raceGoAt = performance.now() + race.go;
    // Any game of tag or fight gives way
    if (tag.it || tag.n) tag = {...NO_TAG, n: tag.n};
    if (fight.active) clearFight();
    if (balloonGame.n > 0) clearBalloons();
    myRace = {gates: 0, finish: null};
    racePrevSet = false;
    slipUntil = 0;
    for (const peer of peers.values()) {
      peer.raceGates = 0;
      peer.raceFinish = null;
    }
    showCourse(race.course);
    const racing = race.grid.includes(room.id);
    lineUpPending = racing && race.go > 0;
    if (race.course.dash) {
      toast(
        race.by === room.id
          ? t('First to the crate goes on the run')
          : t('{name} started a pursuit', {name: nameOf(race.by)}),
        t('Cops chase one runner')
      );
    } else if (!racing) toast(t('A race is on · join the next one'));
    else if (race.by === room.id) toast(t('Race! Get ready'));
    else toast(t('{name} started a race', {name: nameOf(race.by)}));
  } else {
    hideCourse();
    lineUpPending = false;
    showCount('');
    if (was.course?.dash) {
      toast(t('Pursuit over'));
    } else if (was.course) {
      const standings = raceStandings(
        Object.entries(race.results || {}).map(([id, r]) => ({id, ...r}))
      );
      const win = standings[0];
      if (win?.finish != null) {
        const who = win.id === room.id ? t('You') : nameOf(win.id);
        toast(
          t('Race over · {who} won in {time}', {
            who,
            time: formatRaceTime(win.finish),
          })
        );
      } else {
        toast(t('Race over'));
      }
    }
  }
  refreshTag();
}

// A race as someone else sent it: kept if it's newer than ours
function applyRace(next) {
  if (!next || !room || !isNewerRace(next, race)) return;
  setRace(next);
}

// Starts a race from here: everyone in the vehicle you're in, through a
// course ahead of you (rings), or along the nearest highway (buggies)
function startRace() {
  if (!room) return;
  const plane = tagPlane(activePlaneType);
  const topKts = PLANE_HANDLING[plane]?.topKts ?? 280;
  const lead = leaderNow();
  const course =
    plane === 'buggy'
      ? roadCourse(lead, topKts, highwayRuns, undefined, highwayOnGround)
      : planeCourse(
          lead,
          topKts,
          Math.floor(Math.random() * 2 ** 31),
          getElevation,
          WATER_LEVEL
        );
  if (!course) {
    toast(t('No highway near enough to race on'));
    return;
  }
  if (tag.it) sendTag(null);
  const grid = [room.id];
  for (const peer of peers.values()) if (peer.name) grid.push(peer.id);
  grid.sort();
  setRace({
    n: race.n + 1,
    by: room.id,
    plane,
    course,
    grid,
    go: RACE_SETTLE_MS + RACE_COUNT_MS,
    results: null,
  });
  send({t: 'race', ...raceMessage()});
}

// Over: everyone's results as this player has them
function endRace() {
  if (!room || !race.course) return;
  const results = packResults(racers());
  const next = readRace({n: race.n + 1, by: room.id, end: true, results});
  setRace(next);
  send({t: 'race', n: next.n, end: true, results});
}

// --- BALLOONS ---
// A balloon pop round (balloon-logic.js has the rules, balloons.js draws
// them): everyone in the starter's vehicle, roaming an arena just ahead of
// the starter for a minute and a half, popping what they can. A pop is
// sent as a claim {t: 'pop', n, i, at, by} (by: the player or one of their
// bots); every client settles claims the same way, so points agree.

// From the round's start to Go: a moment to get there, then 3, 2, 1
const BALLOON_SETTLE_MS = 1000;
const _balloonAt = {x: 0, y: 0, z: 0};

function balloonsOn() {
  return !!room && !!balloonList;
}

function balloonOut(wave) {
  return !!balloonList && waveOut(balloonList, balloonGame.popped, wave);
}

// The ground or water a balloon floats over
function balloonGround(x, z) {
  return Math.max(getElevation(x, z), WATER_LEVEL);
}

// The round as a message (for a hello, or starting it)
function balloonMessage() {
  const g = balloonGame;
  if (!balloonList) {
    return {n: g.n, by: g.by, end: true, results: g.results || {}};
  }
  return {
    n: g.n,
    by: g.by,
    plane: g.plane,
    seed: g.seed,
    x: g.x,
    z: g.z,
    r: g.r,
    go: Math.round(balloonGoAt - performance.now()),
    pp: packPopped(g.popped),
  };
}

// Everyone's points now: {id: points}, everyone playing listed
function balloonPoints() {
  const points = balloonList
    ? balloonScores(balloonList, balloonGame.popped)
    : {...(balloonGame.results || {})};
  if (!room) return points;
  if (balloonList) {
    points[room.id] ??= 0;
    for (const peer of peers.values()) if (peer.name) points[peer.id] ??= 0;
  }
  return points;
}

// No round, and no results either (another game starting, leaving)
function clearBalloons() {
  balloonGame = {...NO_BALLOONS, n: balloonGame.n};
  balloonList = null;
  balloonOverSince = null;
  balloonLineUpPending = false;
  hideBalloons();
  for (const {bot} of myBots.values()) bot.balloon = null;
}

function setBalloons(next) {
  const wasOn = !!balloonList;
  balloonGame = next;
  balloonOverSince = null;
  for (const {bot} of myBots.values()) bot.balloon = null;
  if (next.plane) {
    balloonGoAt = performance.now() + next.go;
    // Any other game gives way
    if (tag.it || tag.n) tag = {...NO_TAG, n: tag.n};
    if (race.n > 0) clearRace();
    if (fight.active) clearFight();
    balloonList = balloonLayout(
      {
        seed: next.seed,
        x: next.x,
        z: next.z,
        r: next.r,
        kind: next.plane === 'buggy' ? 'road' : 'air',
      },
      balloonGround
    );
    balloonPrevSet = false;
    balloonPaths.clear();
    balloonStoleAt.clear();
    balloonTrail = new Map();
    balloonWaves = 1;
    for (let w = 1; w < BALLOON.WAVES; w++) if (balloonOut(w)) balloonWaves++;
    showBalloons(balloonList, balloonGame.popped, balloonOut);
    // Lined up only at the start, not joining a round already going
    balloonLineUpPending = next.go > 0;
    if (!wasOn) {
      toast(
        next.by === room.id
          ? t('Balloons')
          : t('{name} started balloons', {name: nameOf(next.by)}),
        t('Grab the most, steal from trails')
      );
    }
  } else {
    balloonList = null;
    balloonLineUpPending = false;
    hideBalloons();
    showCount('');
    if (wasOn) {
      const win = room
        ? tagWinner(next.results, [room.id, ...peers.keys()])
        : null;
      if (win?.ids.length > 1) {
        const names = win.ids.map((id) =>
          id === room.id ? t('You') : nameOf(id)
        );
        toast(
          t('Balloons over · {who} share the win', {
            who: joinList(names),
          })
        );
      } else if (win) {
        toast(
          t('Balloons over · {who} won with {points}', {
            who: win.id === room.id ? t('You') : nameOf(win.id),
            points: pointsText(win.points),
          })
        );
      } else {
        toast(t('Balloons over'));
      }
    }
  }
  refreshTag();
}

// A round as someone else sent it: kept if it's newer than ours; the same
// round (a hello) brings any pops we missed
function applyBalloons(next) {
  if (!next || !room) return;
  if (next.n === balloonGame.n && next.plane && balloonList) {
    let changed = false;
    for (const [i, {by, at}] of Object.entries(next.popped)) {
      if (settlePop(balloonGame.popped, Number(i), by, at)) changed = true;
    }
    if (changed) renderTagChip();
    return;
  }
  if (!isNewerBalloons(next, balloonGame)) return;
  setBalloons(next);
}

// Starts a round from here: everyone in the vehicle you're in, in an arena
// just ahead of you
function startBalloons() {
  if (!room) return;
  const plane = tagPlane(activePlaneType);
  const topKts = PLANE_HANDLING[plane]?.topKts ?? 280;
  const lead = leaderNow();
  const r = arenaRadius(topKts);
  const c = arenaCentre(lead, r);
  if (tag.it) sendTag(null);
  if (race.course) endRace();
  if (fight.active) stopFight();
  setBalloons({
    ...NO_BALLOONS,
    n: balloonGame.n + 1,
    by: room.id,
    plane,
    seed: Math.floor(Math.random() * 2 ** 31),
    x: c.x,
    z: c.z,
    r,
    go: BALLOON_SETTLE_MS + BALLOON.COUNT_MS,
    popped: {},
  });
  send({t: 'balloons', ...balloonMessage()});
}

// Over: everyone's points as this player has them
function endBalloons() {
  if (!balloonsOn()) return;
  const results = balloonPoints();
  const next = readBalloons({
    n: balloonGame.n + 1,
    by: room.id,
    end: true,
    results,
  });
  setBalloons(next);
  send({t: 'balloons', n: next.n, end: true, results});
}

// Someone's take: theirs or one of their bots', in this round
function readPop(msg) {
  if (!balloonsOn() || msg.n !== balloonGame.n) return;
  const by = typeof msg.by === 'string' ? msg.by : msg.f;
  if (by !== msg.f && ownerOf(by) !== msg.f) return;
  const b = balloonList[msg.i];
  if (!b) return;
  const had = balloonGame.popped[msg.i];
  const v = Number.isInteger(msg.v) ? msg.v : 1;
  const hung = balloonTrail.get(msg.i);
  if (settlePop(balloonGame.popped, msg.i, by, msg.at, v)) {
    if (!had) {
      balloonAt(b, performance.now() - balloonGoAt, _balloonAt);
      popBalloon(b, _balloonAt, false);
    } else if (hung) {
      popBalloon(b, hung, false);
    }
    // One of this player's, gone to someone else
    if (had?.by === room.id && by !== room.id) lostBalloon();
  }
  renderTagChip();
}

// This player or one of their bots
function isMine(id) {
  return id === room?.id || ownerOf(id) === room?.id;
}

// Takes balloon i for `by` (a free one, or stealing it from a trail), with
// the confetti at `at`
function takeBalloon(by, i, sinceGo, at) {
  const had = balloonGame.popped[i];
  const v = had ? had.v + 1 : 1;
  const when = Math.round(sinceGo);
  if (!settlePop(balloonGame.popped, i, by, when, v)) return;
  send({t: 'pop', n: balloonGame.n, i, at: when, by, v});
  popBalloon(balloonList[i], at, by === room.id);
  if (had?.by === room.id && by !== room.id) lostBalloon();
}

// Whether a trailing balloon can be stolen now: not one just taken, so it
// can't be snatched straight back
function stealable(i, sinceGo) {
  const c = balloonGame.popped[i];
  return !!c && sinceGo - c.at > BALLOON_STEAL_GRACE_MS;
}

// Going from a to b took any balloon (by: this player or a bot of theirs):
// a free one, or one trailing behind a rival
function popAlong(by, a, b, sinceGo) {
  const radius = popRadius(balloonGame.plane);
  for (const bl of balloonList) {
    if (balloonGame.popped[bl.i] || !balloonOut(bl.wave)) continue;
    balloonAt(bl, sinceGo, _balloonAt);
    if (!passesNear(a, b, _balloonAt, radius)) continue;
    takeBalloon(by, bl.i, sinceGo, {..._balloonAt});
  }
  // One at a time from a trail, so following one along reels it in
  // rather than sweeping it all up at once
  if (sinceGo - (balloonStoleAt.get(by) ?? -Infinity) < BALLOON.STEAL_EVERY) {
    return;
  }
  for (const [i, p] of balloonTrail) {
    if (p.by === by || !stealable(i, sinceGo)) continue;
    if (!passesNear(a, b, p, BALLOON.STEAL_REACH)) continue;
    takeBalloon(by, i, sinceGo, {x: p.x, y: p.y, z: p.z});
    balloonStoleAt.set(by, sinceGo);
    return;
  }
}

// Everyone's path flown this round (newest first), for their trails
const balloonPaths = new Map();
// When each player or bot last stole (ms after Go)
const balloonStoleAt = new Map();
// Where each taken balloon hangs now: i -> {x, y, z, by, slot, drawn}, with
// `drawn` ({x, y, z, tie, scale}) where it's drawn and what its string is
// tied to: the balloon ahead, or for the first one the plane's tail
let balloonTrail = new Map();
const BALLOON_PATH_STEP = 8;
const BALLOON_STEAL_GRACE_MS = 2500;

// The paths flown and the trails behind them, a frame on
function stepTrails(spots, delta) {
  const seen = new Set();
  const longest = Math.ceil(
    trailDistance(BALLOON.TRAIL_DRAWN) / BALLOON_PATH_STEP + 8
  );
  for (const p of spots) {
    seen.add(p.id);
    let path = balloonPaths.get(p.id);
    if (!path) balloonPaths.set(p.id, (path = []));
    const head = path[0];
    // A jump (a warp, a respawn): start again
    if (head && Math.hypot(p.x - head.x, p.z - head.z) > 800) path.length = 0;
    if (
      !path.length ||
      Math.hypot(p.x - path[0].x, p.y - path[0].y, p.z - path[0].z) >=
        BALLOON_PATH_STEP
    ) {
      path.unshift({x: p.x, y: p.y, z: p.z});
    }
    if (path.length > longest) path.length = longest;
  }
  for (const id of balloonPaths.keys()) {
    if (!seen.has(id)) balloonPaths.delete(id);
  }
  const before = balloonTrail;
  balloonTrail = new Map();
  const buggy = balloonGame.plane === 'buggy';
  const lift = buggy ? BALLOON.TRAIL_FLOAT : BALLOON.TRAIL_DROP;
  const ownScale = buggy ? BALLOON.OWN_SCALE_ROAD : BALLOON.OWN_SCALE;
  const ownLift = buggy ? BALLOON.OWN_FLOAT : BALLOON.OWN_DROP;
  for (const from of spots) {
    const {id} = from;
    const path = balloonPaths.get(id);
    const line = trailOf(balloonGame.popped, id);
    if (!line.length || !path?.length) continue;
    const own = id === room.id;
    let tie = {...alongPath(path, BALLOON.TRAIL_TIE, from), tail: true};
    line.slice(0, BALLOON.TRAIL_DRAWN).forEach((i, k) => {
      // One taken from ahead of it: the rest move up, not jump
      const had = before.get(i);
      const slot = had?.by === id ? easeSlot(had.slot, k, delta) : k;
      const at = alongPath(path, trailDistance(slot), from);
      at.y += lift;
      const drawn = own
        ? alongPath(path, BALLOON.OWN_FIRST + slot * BALLOON.OWN_GAP, from)
        : {...at};
      if (own) drawn.y += ownLift;
      drawn.scale = own ? ownScale : BALLOON.TRAIL_SCALE;
      drawn.tie = tie;
      tie = drawn;
      balloonTrail.set(i, {...at, by: id, slot, drawn});
    });
  }
}

// A bump (bumps.js) between bodies keyed `a` and `b` ('me' for this
// player): whoever came up behind the other takes their newest balloon,
// decided here for this player and their bots
function balloonBump(a, b) {
  if (!balloonsOn()) return;
  const now = performance.now();
  const sinceGo = now - balloonGoAt;
  if (sinceGo < 0 || sinceGo > BALLOON.ROUND_MS) return;
  const idA = a === 'me' ? room.id : a;
  const idB = b === 'me' ? room.id : b;
  const spots = playerSpots(now);
  const spotA = spots.find((p) => p.id === idA);
  const spotB = spots.find((p) => p.id === idB);
  if (!spotA || !spotB) return;
  for (const [thief, victim] of [
    [spotA, spotB],
    [spotB, spotA],
  ]) {
    if (!isMine(thief.id) || !bumpSteals(thief, victim)) continue;
    const line = trailOf(balloonGame.popped, victim.id).filter((i) =>
      stealable(i, sinceGo)
    );
    const i = line[line.length - 1];
    if (i === undefined) continue;
    takeBalloon(thief.id, i, sinceGo, {x: victim.x, y: victim.y, z: victim.z});
  }
}
hooks.onBump = balloonBump;

// Where someone at (x, z) starts a round: where they are, inside the arena
// or near it; from further off, on its edge on their side, facing in
function balloonStartSpot(x, z, slot) {
  const g = balloonGame;
  if (Math.hypot(x - g.x, z - g.z) <= g.r * 1.15) return null;
  const a = Math.atan2(x - g.x, z - g.z) + ((slot % 5) - 2) * 0.05;
  const sx = g.x + Math.sin(a) * g.r;
  const sz = g.z + Math.cos(a) * g.r;
  const y =
    g.plane === 'buggy'
      ? surfaceAt(sx, sz, Infinity)
      : balloonGround(sx, sz) + 160;
  return {x: sx, y, z: sz, heading: Math.atan2(sx - g.x, sz - g.z)};
}

// The round starting: this player and their bots, if far off, to the edge
function balloonLineUp() {
  balloonLineUpPending = false;
  if (!balloonsOn()) return;
  const buggy = balloonGame.plane === 'buggy';
  const me = balloonStartSpot(planeGroup.position.x, planeGroup.position.z, 0);
  if (me && hooks.movePlane) {
    hooks.movePlane(
      me.x,
      me.y,
      me.z,
      me.heading,
      buggy ? 0 : getMaxFlightSpeedMult()
    );
    if (buggy) hooks.parkBuggy?.();
    balloonPrevSet = false;
  }
  const top = PLANE_HANDLING[balloonGame.plane]?.topKts ?? 280;
  for (const {bot} of myBots.values()) {
    const spot = balloonStartSpot(bot.x, bot.z, bot.slot + 1);
    if (!spot) continue;
    Object.assign(bot, spot, {
      plane: balloonGame.plane,
      speed: buggy ? 0 : top * 0.8,
      vs: 0,
      aim: null,
      pitch: 0,
      bank: 0,
      stuckFor: 0,
      escapeFor: 0,
      needsRescue: false,
      balloon: null,
      lineUp: null,
    });
  }
}

// A frame of the round: the countdown, this player's pops, a new wave,
// the balloons, and once it's over, ending it
function stepBalloons(rawNow, delta) {
  if (!balloonsOn()) return;
  const sinceGo = rawNow - balloonGoAt;
  const pos = planeGroup.position;
  if (sinceGo < -BALLOON.COUNT_MS) showCount(t('Get ready'));
  else if (sinceGo < 0) showCount(String(Math.ceil(-sinceGo / 1000)));
  else if (sinceGo < 900) showCount(GO);
  else showCount('');
  const left = BALLOON.ROUND_MS - sinceGo;
  stepTrails(playerSpots(rawNow), delta);
  if (
    sinceGo >= 0 &&
    left > 0 &&
    balloonPrevSet &&
    !state.isPaused &&
    !state.isCrashed &&
    !state.isFreeCamera
  ) {
    popAlong(room.id, balloonPrev, pos, sinceGo);
  }
  balloonPrev.copy(pos);
  balloonPrevSet = true;
  let waves = 1;
  for (let w = 1; w < BALLOON.WAVES; w++) if (balloonOut(w)) waves = w + 1;
  if (waves > balloonWaves) {
    balloonWaves = waves;
    if (left > 0) toast(t('More balloons!'));
  }
  updateBalloons(pos, sinceGo, balloonTrail, room.id);
  if (state.isVRPresenting || state.isPaused) hideBalloonMarker();
  // Over (time up, or none left): whoever started it ends it, or anyone
  // should they not
  const allGone = balloonList.every((b) => balloonGame.popped[b.i]);
  if (left <= 0 || allGone) {
    balloonOverSince ??= rawNow;
    const delay =
      balloonGame.by === room.id || !peers.has(balloonGame.by)
        ? TAG_END_MS
        : TAG_END_LATE_MS;
    if (rawNow - balloonOverSince > delay) endBalloons();
  }
  renderTagChip();
}

// The chip in a round: your points and the time to go
function renderBalloonChip() {
  const sinceGo = performance.now() - balloonGoAt;
  const mine = balloonPoints()[room.id] || 0;
  const left = BALLOON.ROUND_MS - sinceGo;
  const text =
    sinceGo < 0
      ? t("Grab balloons · fly through a rival's trail to steal")
      : left > 0
        ? `🎈 ${pointsText(mine)} · ${formatBalloonTime(left)}`
        : t("Time's up · {points}", {points: pointsText(mine)});
  tagChip.hidden = false;
  tagChip.classList.remove('mine');
  if (text === chipText) return;
  chipText = text;
  tagChip.textContent = text;
}

// A bot's balloon to head for: kept until it's popped, or a few seconds
// have gone and a better one may have come up; other bots' picks avoided
function botBalloon(bot, peer, rawNow) {
  const cur = bot.balloon != null ? balloonList[bot.balloon] : null;
  const held = cur ? balloonGame.popped[cur.i] : null;
  const chasing = cur && balloonTrail.get(cur.i);
  if (
    cur &&
    rawNow < (bot.balloonUntil || 0) &&
    (!held || (chasing && held.by !== peer.id))
  ) {
    // A trailing one moves: aim where it hangs now
    if (chasing) Object.assign(bot.balloonGate, chasing);
    return cur;
  }
  const trailing = [];
  for (const [i, p] of balloonTrail) {
    if (p.by === peer.id || !stealable(i, rawNow - balloonGoAt)) continue;
    trailing.push({i, x: p.x, y: p.y, z: p.z, gold: balloonList[i].gold});
  }
  const taken = new Set();
  for (const {bot: other} of myBots.values()) {
    if (other !== bot && other.balloon != null) taken.add(other.balloon);
  }
  const b = pickBalloon(
    bot,
    balloonList,
    balloonGame.popped,
    balloonOut,
    bot.slot,
    taken,
    trailing
  );
  bot.balloon = b ? b.i : null;
  // A little hesitation, different for each bot
  bot.balloonUntil = rawNow + 3000 + ((bot.slot * 700) % 2000);
  // Through it the way the bot's coming from (stepRacer's gate), one
  // object for as long as it's the target
  if (b && b !== cur) {
    bot.balloonGate = {
      x: b.x,
      y: b.y,
      z: b.z,
      heading: Math.atan2(bot.x - b.x, bot.z - b.z),
    };
    bot.lineUp = null;
  }
  return b;
}

// --- FIGHT FLIGHT ---

function clearFight() {
  fight = {...NO_FIGHT, n: fight.n};
  fightCenter = null;
  fightLineUpPending = false;
  fightOverSince = null;
  fightKills = {};
  if (state.fightActive) showCount('');
  clearWaves();
  hideFightCard();
  state.fightActive = false;
  state.fightFiring = false;
  for (const {bot} of myBots.values()) calmBot(bot);
  hooks.onFightChange?.(fight);
}

function setFight(next) {
  const wasActive = fight.active;
  fight = next;
  fightKills = {...next.kills};
  fightOverSince = null;
  fightLineUpPending = false;
  state.fightActive = Boolean(room && fight.active);
  state.fightFiring = false;
  for (const {bot} of myBots.values()) calmBot(bot);
  clearWaves();
  if (fight.active) {
    if (tag.it || tag.n) tag = {...NO_TAG, n: tag.n};
    if (race.n > 0) clearRace();
    if (balloonGame.n > 0) clearBalloons();
    hideFightCard();
    fightGoAt = performance.now() + (fight.arena ? fight.go : 0);
    fightSteppedAt = performance.now();
    if (fight.arena) {
      const {x, z} = fight.arena;
      fightCenter = {x, y: skyOver(x, z), z};
      // Lined up only at the start, not joining a fight already going
      fightLineUpPending = fight.go > 0;
      if (fight.mode === 'waves') {
        wavesBase = {
          x,
          y: fightCenter.y - DOGFIGHT.HEIGHT + WAVES.BASE_LIFT,
          z,
        };
        waves = newWaves();
        // The first come from beyond the landmark, ahead of everyone
        waveAngle = fight.side + Math.PI;
      }
    } else {
      const lead = leaderNow();
      fightCenter = {x: lead.x, y: Math.max(lead.y, 180), z: lead.z};
    }
    if (!wasActive) {
      const mine = fight.by === room?.id;
      if (waves) {
        toast(
          mine
            ? t('Waves')
            : t('{name} started Waves', {name: nameOf(fight.by)}),
          t('Defend {place}: shoot down the raiders', {place: t(fight.site)})
        );
      } else {
        toast(
          mine
            ? t('Dogfight')
            : t('{name} started a dogfight', {name: nameOf(fight.by)}),
          t('3 minutes, most kills wins')
        );
      }
    }
  } else {
    fightCenter = null;
    showCount('');
    if (wasActive) showFightCard();
  }
  refreshTag();
  hooks.onFightChange?.(fight);
}

// A bot out of any fighting it was doing
function calmBot(bot) {
  bot.crashedUntil = 0;
  bot.firing = false;
  bot.fightEvade = false;
  bot.evadeFor = 0;
  bot.chaseId = null;
  bot.chaseFor = 0;
}

// A height with room to fight in over (x, z)
function skyOver(x, z) {
  return Math.max(getElevation(x, z), WATER_LEVEL) + DOGFIGHT.HEIGHT;
}

// Between Go and time up (an old game's endless fight is always on)
function fightLive() {
  if (!fight.active) return false;
  if (!fight.arena) return true;
  const sinceGo = performance.now() - fightGoAt;
  return sinceGo >= 0 && (!!waves || sinceGo < DOGFIGHT.ROUND_MS);
}

// Everyone's places before Go: this player and their bots evenly round a
// ring, facing in; in Waves side by side, facing the landmark
function fightLineUp() {
  fightLineUpPending = false;
  if (!room || !fight.active || !fight.arena) return;
  const ids = fighterIds();
  const kts = holdKts(fight.plane);
  const place = (id) => {
    const k = ids.indexOf(id);
    const spot = waves
      ? defenderSpot(fight.arena, fight.side, k, ids.length, fightTop())
      : fightSpot(fight.arena, k, ids.length);
    // Clear of the ground on the way in too
    let y = 0;
    for (let k = 0; k <= 4; k++) {
      const s = 1 - (k / 4) * 0.7;
      const x = fight.arena.x + (spot.x - fight.arena.x) * s;
      const z = fight.arena.z + (spot.z - fight.arena.z) * s;
      y = Math.max(y, skyOver(x, z));
    }
    return {...spot, y};
  };
  const me = place(room.id);
  hooks.movePlane?.(
    me.x,
    me.y,
    me.z,
    me.heading,
    kts / (BASE_FLIGHT_SPEED * 60)
  );
  for (const {bot, peer} of myBots.values()) {
    calmBot(bot);
    Object.assign(bot, place(peer.id), {
      plane: fight.plane,
      speed: kts,
      vs: 0,
      aim: null,
      pitch: 0,
      bank: 0,
      needsRescue: false,
    });
  }
}

// The top speed in the fight (units/s)
function fightTop() {
  const top = PLANE_HANDLING[fight.plane]?.topKts ?? 280;
  return top * fightSpeed(top);
}

// Everyone in the fight, in an order every device agrees on
function fighterIds() {
  const ids = [room.id];
  for (const peer of peers.values()) {
    if (peer.name && !peer.hostile) ids.push(peer.id);
  }
  return ids.sort();
}

// A frame of the fight: the countdown, and once time's up, ending it
function stepFight(rawNow) {
  if (!room || !fight.active || !fight.arena) return;
  // On this device alone, the clock stops while paused
  if (room.local && rawNow - fightSteppedAt > 400) {
    fightGoAt += rawNow - fightSteppedAt;
  }
  fightSteppedAt = rawNow;
  applyBoost();
  const sinceGo = rawNow - fightGoAt;
  if (sinceGo < -DOGFIGHT.COUNT_MS) showCount(t('Get ready'));
  else if (sinceGo < 0) showCount(String(Math.ceil(-sinceGo / 1000)));
  else if (sinceGo < 900) showCount(GO);
  else if (waves && rawNow - waveShownAt < WAVE_TITLE_MS) {
    showCount(
      waves.wave === WAVES.COUNT
        ? t('Last wave')
        : t('Wave {n}', {n: waves.wave})
    );
  } else showCount('');
  if (waves) {
    if (waves.wave > waveShown) {
      waveShown = waves.wave;
      waveShownAt = rawNow;
    }
    // Whoever flew the raiders has left
    if (fight.by !== room.id && !peers.has(fight.by)) {
      stopFight();
      return;
    }
  } else if (sinceGo >= DOGFIGHT.ROUND_MS) {
    fightOverSince ??= rawNow;
    const delay =
      fight.by === room.id || !peers.has(fight.by)
        ? TAG_END_MS
        : TAG_END_LATE_MS;
    if (rawNow - fightOverSince > delay) {
      stopFight();
      return;
    }
  }
  renderTagChip();
}

// The chip in a fight: your place, your kills and the time to go
function renderFightChip() {
  if (waves) {
    renderWavesChip();
    return;
  }
  const mine = fightStandings(fightKills, fighterIds()).find(
    (r) => r.id === room.id
  );
  const sinceGo = performance.now() - fightGoAt;
  const left = DOGFIGHT.ROUND_MS - sinceGo;
  // No places until someone's scored
  const score = Object.keys(fightKills).length
    ? `${placeText(mine.place)} · ${killsText(mine.kills)}`
    : killsText(0);
  const {x, z} = planeGroup.position;
  const text = !fight.arena
    ? `${t('Dogfight')} · ${killsText(mine.kills)}`
    : sinceGo < 0
      ? t('3 minutes, most kills wins')
      : left <= 0
        ? t("Time's up · {points}", {points: killsText(mine.kills)})
        : outOfFight(fight.arena, x, z)
          ? t('Head back to the fight')
          : `${score} · ${formatBalloonTime(left)}`;
  showChip(text);
}

function showChip(text) {
  tagChip.hidden = false;
  tagChip.classList.remove('mine');
  if (text === chipText) return;
  chipText = text;
  tagChip.textContent = text;
}

// --- WAVES ---
// Whoever started it flies the raiders and keeps the landmark's health
// (their updates carry both: `w` and `e`); the shooting is fight.js's.

const RAIDER_COLOR = '#ff5a4f';
const WAVE_TITLE_MS = 1700;
// The landmark's marker, with its health
const siteMarker = {id: '~site', name: '', site: true};

// A raider's id, whoever flies it
function isRaider(id) {
  return /~r\d+$/.test(id);
}

function runsWaves() {
  return !!room && !!waves && fight.active && fight.by === room.id;
}

// Everywhere there is to defend: the lighthouse, and the middle of each town
function wavesSites() {
  const light = LANDMARKS.find((lm) => lm.name === 'Lighthouse');
  return [
    {name: light.name, x: light.x, z: light.z},
    ...ChillFlightLogic.townPlazaSites(simplex, {WATER_LEVEL, MOUNTAIN_LEVEL}),
  ];
}

function clearWaves() {
  waves = null;
  wavesBase = null;
  waveShown = 0;
  waveShownAt = -Infinity;
  raiders.clear();
  raiderCount = 0;
  for (const peer of [...peers.values()]) {
    if (peer.hostile) removePeer(peer.id);
  }
  for (const peer of raiderHangar) {
    disposeGroup(peer.group);
    peer.marker?.remove();
  }
  raiderHangar.length = 0;
  if (siteMarker.marker) siteMarker.marker.hidden = true;
}

function addRaider(id, ace) {
  const at = raiderHangar.findIndex((p) => p.ace === ace);
  if (at >= 0) {
    const [peer] = raiderHangar.splice(at, 1);
    Object.assign(peer, {
      id,
      track: new PeerTrack(),
      crashed: false,
      firing: false,
      markerKey: '',
    });
    peers.set(id, peer);
    return peer;
  }
  const peer = newPeer(id);
  Object.assign(peer, {
    isBot: true,
    hostile: true,
    ace,
    name: ace ? t('Ace') : t('Raider'),
    plane: fight.plane,
  });
  peer.marker?.classList.add('raider');
  buildPeer(peer);
  return peer;
}

// Gone, its plane kept for the next one
function putAwayRaider(peer) {
  peers.delete(peer.id);
  peer.group.visible = false;
  if (peer.marker) peer.marker.hidden = true;
  raiderHangar.push(peer);
}

// A frame of the game on the device that runs it: who arrives, and each
// raider's flying
function stepRaiders(delta, rawNow) {
  if (!runsWaves() || !fightLive()) return;
  const dt = Math.min(delta, 0.1);
  let up = 0;
  for (const [k, {bot, peer}] of raiders) {
    if (!bot.crashedUntil) up++;
    else if (rawNow >= bot.crashedUntil) {
      raiders.delete(k);
      putAwayRaider(peer);
    }
  }
  const event = stepWaves(waves, dt, up, fighterIds().length);
  if (event === 'won' || event === 'lost') {
    stopFight({won: event === 'won', wave: waves.wave});
    return;
  }
  const top = fightTop();
  if (event === 'wave' && waves.wave > 1) {
    waveAngle = Math.random() * Math.PI * 2;
  } else if (event === 'raider') {
    const k = raiderCount++;
    const ace = isAce(waves.come - 1, waves.wave);
    const spot = raiderSpot(wavesBase, waveAngle, waves.come, top);
    const bot = newBot(k, {...spot, y: 0, speed: top}, fight.plane);
    Object.assign(bot, spot, {
      y: Math.max(skyOver(spot.x, spot.z), fightCenter.y),
      speed: top * 0.7,
    });
    raiders.set(k, {bot, peer: addRaider(botId(room.id, `r${k}`), ace)});
  }
  if (!raiders.size) return;
  const spots = playerSpots(rawNow).filter(
    (p) =>
      !p.hostile &&
      !p.paused &&
      !(p.id === room.id && state.isCrashed) &&
      !peers.get(p.id)?.crashed
  );
  const others = bodiesAround();
  const leader = leaderNow();
  for (const {bot, peer} of raiders.values()) {
    if (bot.crashedUntil) continue;
    if (bot.needsRescue) {
      bot.y = skyOver(bot.x, bot.z);
      bot.needsRescue = false;
    }
    stepBot(bot, dt, {
      elevationAt: getElevation,
      waterLevel: WATER_LEVEL,
      leader,
      topSpeed: top * (peer.ace ? WAVES.ACE_SPEED : WAVES.RAIDER_SPEED),
      accel: PLANE_HANDLING[fight.plane]?.accelKts,
      tag: null,
      race: null,
      fight: {
        targets: spots,
        evade: Boolean(bot.fightEvade),
        center: fightCenter,
        strike: peer.ace ? null : wavesBase,
      },
      driving: false,
      surfaceAt,
      others: others.filter((o) => o.id !== peer.id),
    });
  }
}

// The raiders' positions, to go out with this player's update
function packRaiders(now) {
  const heardAt = performance.now();
  const out = [];
  for (const [k, {bot, peer}] of raiders) {
    let flags = 0;
    if (state.isPaused) flags |= FLAGS.paused;
    if (bot.crashedUntil) flags |= FLAGS.crashed;
    else if (bot.firing) flags |= FLAGS.firing;
    const packed = packRaider(k, bot, flags, peer.ace);
    trackRaider(peer, readRaider(packed), now, heardAt);
    out.push(packed);
  }
  return out;
}

function trackRaider(peer, r, ts, heardAt) {
  _botEuler.set(r.pitch, r.heading, r.bank, 'YXZ');
  _botQuat.setFromEuler(_botEuler);
  _botPos.set(r.x, r.y, r.z);
  const units = BASE_FLIGHT_SPEED * 60;
  const s = unpackState(
    packState(ts, _botPos, _botQuat, r.speed / units, r.flags)
  );
  if (!s) return;
  peer.heardAt = heardAt;
  peer.track.push(s, heardAt);
}

// How it's going and where the raiders are, from whoever runs the game
function readWaveUpdate(msg, heardAt) {
  if (!waves || msg.f !== fight.by || runsWaves()) return;
  waves = readWaves(msg.w) || waves;
  if (!Array.isArray(msg.e)) return;
  const here = new Set();
  for (const a of msg.e.slice(0, WAVES.MAX_UP * 2)) {
    const r = readRaider(a);
    if (!r) continue;
    const id = botId(msg.f, `r${r.k}`);
    here.add(id);
    trackRaider(peers.get(id) || addRaider(id, r.ace), r, msg.ts, heardAt);
  }
  for (const peer of [...peers.values()]) {
    if (peer.hostile && !here.has(peer.id)) putAwayRaider(peer);
  }
}

function renderWavesChip() {
  const place = t(fight.site);
  const health = `${place} ${basePercent(waves.hp)}%`;
  const {x, z} = planeGroup.position;
  if (performance.now() < fightGoAt || waves.wave === 0) {
    showChip(t('Defend {place}', {place}));
  } else if (outOfFight(fight.arena, x, z)) {
    showChip(t('Head back to the fight'));
  } else if (waves.breakS > 0) {
    showChip(
      `${health} · ${t('Next wave in {n}', {n: Math.ceil(waves.breakS)})}`
    );
  } else {
    let left = waves.left ?? waves.toCome;
    if (waves.left === undefined) {
      for (const {bot} of raiders.values()) if (!bot.crashedUntil) left++;
    }
    const wave = t('Wave {n} of {total}', {n: waves.wave, total: WAVES.COUNT});
    showChip(`${wave} · ${health} · ${t('{n} left', {n: left})}`);
  }
}

// Where the landmark is, and how it's doing
function placeSiteMarker() {
  if (!waves || !wavesBase) return;
  if (!siteMarker.marker) addMarker(siteMarker);
  if (!siteMarker.marker) return;
  siteMarker.marker.style.setProperty('--friend-color', '#fff');
  siteMarker.name = t(fight.site);
  _pos.set(wavesBase.x, wavesBase.y + WAVES.BASE_LIFT, wavesBase.z);
  placeMarker(siteMarker, getCameraWorldPosition().distanceTo(_pos));
}

/** The landmark takes a raider's shot (on the device that runs the game). */
export function damageLandmark(amount) {
  if (runsWaves()) hitBase(waves, amount);
}

// --- HOW A FIGHT ENDED ---
// A card over the view with everyone's kills and a rematch, gone after a
// while or once flying on

const FIGHT_CARD_MS = 20000;
const fightCard = document.getElementById('fight-card');
const fightCardTitle = document.getElementById('fight-card-title');
const fightCardRows = document.getElementById('fight-card-rows');
const fightCardAgain = document.getElementById('fight-card-again');
let fightCardTimer = 0;

function hideFightCard() {
  clearTimeout(fightCardTimer);
  if (fightCard) fightCard.hidden = true;
}

function showFightCard() {
  if (!fightCard || !room) return;
  const rows = fightStandings(fightKills, fighterIds());
  const top = rows.filter((r) => r.place === 1 && r.kills > 0);
  const who = (id) => (id === room.id ? t('You') : nameOf(id));
  const place = t(fight.site);
  const {result} = fight;
  if (fightCardAgain) {
    fightCardAgain.textContent =
      fight.mode === 'waves' ? t('Play again') : t('Rematch');
  }
  if (fight.mode === 'waves') {
    fightCardTitle.textContent = !result
      ? t('Waves over')
      : result.won
        ? t('{place} is safe!', {place})
        : t('{place} fell on wave {n}', {place, n: result.wave});
  } else
    fightCardTitle.textContent = !top.length
      ? t('Dogfight over')
      : top.length > 1
        ? t('{who} share the win', {who: joinList(top.map((r) => who(r.id)))})
        : top[0].id === room.id
          ? t('You won!')
          : t('{name} won', {name: nameOf(top[0].id)});
  fightCardRows.replaceChildren(
    ...rows.map((r) => {
      const el = document.createElement('div');
      el.className = 'fight-card-row';
      el.classList.toggle('mine', r.id === room.id);
      const cell = (text, name) => {
        const span = document.createElement('span');
        span.className = name;
        span.textContent = text;
        el.append(span);
        return span;
      };
      cell(String(r.place), 'fight-card-place');
      cell('', 'fight-card-dot').style.background = hexColor(
        r.id === room.id ? myLivery() : peers.get(r.id).livery
      );
      cell(r.id === room.id ? myName() : nameOf(r.id), 'fight-card-name');
      cell(killsText(r.kills), 'fight-card-kills');
      return el;
    })
  );
  fightCard.hidden = false;
  clearTimeout(fightCardTimer);
  fightCardTimer = setTimeout(hideFightCard, FIGHT_CARD_MS);
}

fightCardAgain?.addEventListener('click', () => {
  hideFightCard();
  if (room && !inGameMode()) {
    startFight(fight.mode === 'waves' ? 'waves' : 'dogfight');
  }
});
document
  .getElementById('fight-card-close')
  ?.addEventListener('click', hideFightCard);

function applyFight(next) {
  if (!next || !room || !isNewerFight(next, fight)) return;
  setFight(next);
}

function startFight(mode = 'dogfight') {
  if (!room) return;
  const plane = fightPlane(activePlaneType);
  if (tag.it) sendTag(null);
  if (race.course) endRace();
  if (balloonList) endBalloons();
  const lead = leaderNow();
  const top = PLANE_HANDLING[plane]?.topKts ?? 280;
  const r = arenaRadius(top * fightSpeed(top));
  let arena = {...arenaCentre(lead, r), r};
  let settle = DOGFIGHT.SETTLE_MS;
  const defend = {};
  if (mode === 'waves') {
    const site = nearestSite(wavesSites(), lead.x, lead.z);
    arena = {x: site.x, z: site.z, r: top * fightSpeed(top) * 7};
    settle = WAVES.SETTLE_MS;
    // On this player's side of it
    defend.site = site.name;
    defend.side = Math.atan2(lead.x - site.x, lead.z - site.z);
  }
  const next = {
    ...NO_FIGHT,
    ...defend,
    active: true,
    mode,
    plane,
    n: fight.n + 1,
    by: room.id,
    arena,
    go: settle + DOGFIGHT.COUNT_MS,
    kills: {},
  };
  setFight(next);
  send({t: 'fight', ...fightMessage()});
}

// The fight as a message (for a hello, or starting it)
function fightMessage() {
  if (!fight.active) return fight;
  return {
    ...fight,
    go: Math.round(fightGoAt - performance.now()),
    kills: fightKills,
  };
}

// Over: everyone's kills as this player has them, and how Waves went
function stopFight(result = null) {
  if (!room || !fight.active) return;
  const next = {
    ...NO_FIGHT,
    mode: fight.mode,
    n: fight.n + 1,
    by: room.id,
    kills: fightKills,
    site: fight.site,
    result,
  };
  setFight(next);
  send({t: 'fight', ...next});
}

// Everyone onto the grid: this player and their bots, each in their slot
// (race.grid's order), far enough back to reach the start line at the
// start
function lineUp() {
  lineUpPending = false;
  if (!room || !race.course) return;
  const holdMs = Math.max(0, raceGoAt - performance.now());
  const kts = holdKts(race.plane);
  const units = BASE_FLIGHT_SPEED * 60;
  const place = (id) => {
    const slot = race.grid.indexOf(id);
    if (slot < 0) return null;
    const spot = gridSpot(race.course, slot, kts, holdMs);
    // On the road's deck, even if its chunk hasn't loaded yet here (a
    // buggy put on the ground under it would stay under it)
    if (race.plane === 'buggy') {
      spot.y = Math.max(
        surfaceAt(spot.x, spot.z, Infinity),
        highwayDeckY(spot.x, spot.z)
      );
    }
    return spot;
  };
  const me = place(room.id);
  if (me && hooks.movePlane) {
    hooks.movePlane(me.x, me.y, me.z, me.heading, kts / units);
    // Stopped on the grid, however fast it was going: a line-up spot near
    // where it was (driving on the race's highway) is too short a hop to
    // read as a teleport, which would keep its speed
    if (race.plane === 'buggy') hooks.parkBuggy?.();
    racePrevSet = false;
  }
  for (const {bot, peer} of myBots.values()) {
    const spot = place(peer.id);
    if (!spot) continue;
    Object.assign(bot, spot, {
      plane: race.plane,
      speed: kts,
      vs: 0,
      aim: null,
      pitch: 0,
      bank: 0,
      stuckFor: 0,
      escapeFor: 0,
      needsRescue: false,
      window: null,
      racePrev: null,
    });
  }
}

// Whether going from a to b passed through the next gate: counts it, and
// on the last, the finish time. `progress` is {gates, finish}
function checkGate(progress, a, b, sinceGo) {
  const gates = race.course.gates;
  if (progress.finish !== null || progress.gates >= gates.length) return false;
  if (!passesGate(gates[progress.gates], race.course.kind, a, b)) return false;
  progress.gates++;
  if (progress.gates >= gates.length) progress.finish = Math.round(sinceGo);
  return true;
}

// Everyone else racing, where they are: [{x, y, z, heading}] (for the
// slipstream); spots from playerSpots
function slipOthers(spots, id) {
  return spots
    .filter((p) => p.id !== id && !p.paused)
    .map((p) => ({...p, heading: Math.atan2(-p.vx, -p.vz)}));
}

// A frame of the race: the countdown, this player's gates, the
// slipstream, and once it's over, ending it
function stepRace(rawNow) {
  if (!room || !race.course) return;
  const sinceGo = rawNow - raceGoAt;
  const dash = !!race.course.dash;
  // Anyone can go for a dash's crate, even arriving after it started
  const racing = dash || race.grid.includes(room.id);
  const pos = planeGroup.position;
  if (dash) {
    const crate = race.course.gates[0];
    if (
      sinceGo >= 0 &&
      racePrevSet &&
      !state.isPaused &&
      !state.isCrashed &&
      grabsCrate(crate, race.course.kind, racePrev, pos)
    ) {
      racePrev.copy(pos);
      claimCrate(room.id);
      return;
    }
  } else if (racing && sinceGo >= 0 && myRace.finish === null && racePrevSet) {
    if (checkGate(myRace, racePrev, pos, sinceGo)) {
      setNextGate(myRace.gates);
      playChime();
      if (myRace.finish !== null) {
        const place =
          1 +
          racers().filter(
            (r) =>
              r.id !== room.id && r.finish !== null && r.finish < myRace.finish
          ).length;
        toast(
          t('Finished {place} · {time}', {
            place: placeText(place),
            time: formatRaceTime(myRace.finish),
          })
        );
      }
    }
  }
  racePrev.copy(pos);
  racePrevSet = true;
  // Close behind another racer: a tow
  if (racing && sinceGo >= 0 && myRace.finish === null && !state.isPaused) {
    const me = leaderNow();
    const raceTopKts =
      PLANE_HANDLING[race.plane || activePlaneType]?.topKts ?? 280;
    if (
      inSlipstream(me, slipOthers(playerSpots(rawNow), room.id), raceTopKts)
    ) {
      slipUntil = rawNow + SLIP_HOLD * 1000;
    }
  }
  applyBoost();
  // 3, 2, 1, Go!
  if (!racing) showCount('');
  else if (sinceGo < -RACE_COUNT_MS) showCount(t('Get ready'));
  else if (sinceGo < 0) showCount(String(Math.ceil(-sinceGo / 1000)));
  else if (sinceGo < 900) showCount(GO);
  else showCount('');
  updateGates(pos, gateHeight, rawNow / 1000);
  if (state.isVRPresenting) hideGateMarker();
  // A dash nobody's won in time: whoever's closest goes on the run (sent by
  // the starter, or anyone should they not)
  if (dash) {
    if (sinceGo >= DASH_MAX_MS) {
      const late = sinceGo - DASH_MAX_MS;
      const delay =
        race.by === room.id || !peers.has(race.by)
          ? TAG_END_MS
          : TAG_END_LATE_MS;
      if (late > delay) {
        const id = closestToCrate(
          race.course.gates[0],
          race.course.kind,
          playerSpots(rawNow)
        );
        if (id) claimCrate(id, true);
      }
    }
    renderTagChip();
    return;
  }
  // Over: whoever started it ends it, or anyone should they not
  if (sinceGo >= 0 && raceOver(racers(), sinceGo)) {
    raceOverSince ??= rawNow;
    const late = rawNow - raceOverSince;
    const delay =
      race.by === room.id || !peers.has(race.by) ? TAG_END_MS : TAG_END_LATE_MS;
    if (late > delay) endRace();
  } else {
    raceOverSince = null;
  }
  renderTagChip();
}

const GO = t('Go!');

function showCount(text) {
  if (!raceCount || text === countShown) return;
  countShown = text;
  if (/^[123]$/.test(text)) playRaceBeep(false);
  else if (text === GO) playRaceBeep(true);
  raceCount.textContent = text;
  raceCount.hidden = !text;
  raceCount.classList.toggle('race-go', text === GO);
  // Restarts the pop for each new number
  raceCount.classList.remove('race-pop');
  void raceCount.offsetWidth;
  if (text) raceCount.classList.add('race-pop');
}

// The chip in a race: the next gate and the time; your place at the end
function renderRaceChip() {
  const n = race.course.gates.length;
  const sinceGo = performance.now() - raceGoAt;
  let text;
  if (race.course.dash) {
    text =
      sinceGo < 0
        ? t('First to the crate goes on the run')
        : `${t('Crate')} · ${formatRaceTime(sinceGo, true)}`;
  } else if (!race.grid.includes(room.id)) {
    text = t('Race on · join the next one');
  } else if (sinceGo < 0) {
    text = t('Race · {n} gates and the finish', {n: n - 1});
  } else if (myRace.finish !== null) {
    const place =
      1 +
      racers().filter(
        (r) => r.id !== room.id && r.finish !== null && r.finish < myRace.finish
      ).length;
    text = t('Finished {place} · {time}', {
      place: placeText(place),
      time: formatRaceTime(myRace.finish),
    });
  } else {
    const gate = race.course.gates[myRace.gates];
    const last = myRace.gates === n - 1;
    const what = last
      ? t('Finish')
      : t('Gate {n}/{total}', {n: myRace.gates + 1, total: n - 1});
    text = missedGate(gate, planeGroup.position.x, planeGroup.position.z)
      ? last
        ? t('Missed finish · turn back')
        : t('Missed gate {n} · turn back', {n: myRace.gates + 1})
      : `${what} · ${formatRaceTime(sinceGo, true)}`;
  }
  tagChip.hidden = false;
  tagChip.classList.remove('mine');
  if (text === chipText) return;
  chipText = text;
  tagChip.textContent = text;
}

// --- LEADERBOARD ---

// Live standings beside the game on desktop, where there's room for them
// (#194); phones keep just the chip. Redrawn a few times a second.
const BOARD_MS = 250;
const boardWide =
  typeof window !== 'undefined'
    ? window.matchMedia?.(
        '(hover: hover) and (pointer: fine) and (min-width: 1100px)'
      )
    : null;
let boardAt = 0;
let boardKey = '';

// The board's title and rows ({id, name, livery, value, note}) in the game
// on now, best first; null with none (or in a pursuit's crate dash)
function boardStandings() {
  if (!room) return null;
  const who = (id) =>
    id === room.id
      ? {name: myName(), livery: myLivery()}
      : peers.get(id)?.name
        ? {name: peers.get(id).name, livery: peers.get(id).livery}
        : null;
  const rows = [];
  if (race.course) {
    if (race.course.dash) return null;
    const total = race.course.gates.length - 1;
    for (const r of raceStandings(racers())) {
      const w = who(r.id);
      if (!w) continue;
      rows.push({
        id: r.id,
        ...w,
        value:
          r.finish !== null
            ? formatRaceTime(r.finish)
            : `${Math.min(r.gates, total)}/${total}`,
        note: '',
      });
    }
    return {title: t('Race'), rows};
  }
  if (balloonList) {
    for (const r of balloonStandings(balloonPoints())) {
      const w = who(r.id);
      if (w) rows.push({id: r.id, ...w, value: String(r.points), note: ''});
    }
    return {title: t('Balloons'), rows};
  }
  if (fight.active) {
    for (const id of fighterIds()) {
      const w = who(id);
      if (!w) continue;
      const kills = fightKills[id] || 0;
      rows.push({id, ...w, value: String(kills), note: '', n: kills});
    }
    rows.sort((a, b) => b.n - a.n);
    return {title: waves ? t('Waves') : t('Dogfight'), rows};
  }
  if (tag.it) {
    const pursuit = tag.mode === 'pursuit';
    const follow = tag.mode === 'follow';
    const points = currentPoints();
    for (const [id, n] of Object.entries(points)) {
      const w = who(id);
      if (!w) continue;
      const note =
        tag.it !== id
          ? ''
          : follow
            ? t('leading')
            : pursuit
              ? t('wanted')
              : t('it');
      rows.push({id, ...w, value: String(n), note, n, it: !follow});
    }
    rows.sort((a, b) => b.n - a.n);
    const title = follow
      ? t('Follow the leader')
      : pursuit
        ? t('Pursuit')
        : t('Tag');
    return {title, rows};
  }
  return null;
}

function renderBoard(now) {
  if (!gameBoard) return;
  if (now - boardAt < BOARD_MS) return;
  boardAt = now;
  const board = boardWide?.matches ? boardStandings() : null;
  if (!board || !board.rows.length) {
    if (!gameBoard.hidden) gameBoard.hidden = true;
    boardKey = '';
    return;
  }
  const key = JSON.stringify(board);
  gameBoard.hidden = false;
  if (key === boardKey) return;
  boardKey = key;
  const title = document.createElement('div');
  title.className = 'game-board-title';
  title.textContent = board.title;
  const rows = board.rows.map((r, i) => {
    const el = document.createElement('div');
    el.className = 'game-board-row';
    el.classList.toggle('mine', r.id === room.id);
    el.classList.toggle('it', !!r.note && !!r.it);
    const place = document.createElement('span');
    place.className = 'game-board-place';
    place.textContent = String(i + 1);
    const dot = document.createElement('span');
    dot.className = 'game-board-dot';
    dot.style.background = hexColor(r.livery);
    const name = document.createElement('span');
    name.className = 'game-board-name';
    name.textContent = r.name;
    el.append(place, dot, name);
    if (r.note) {
      const note = document.createElement('span');
      note.className = 'game-board-note';
      note.textContent = r.note;
      el.append(note);
    }
    const value = document.createElement('span');
    value.className = 'game-board-value';
    value.textContent = r.value;
    el.append(value);
    return el;
  });
  gameBoard.replaceChildren(title, ...rows);
}

// --- WAVING ---

function wave() {
  if (!room || state.isPaused) return;
  if (isPursuitMode() && tag.it !== room.id) playPoliceYelp();
  if (state.isOnGround || state.isOnWater) return;
  const now = performance.now();
  if (now - waggleAt < WAGGLE_MS) return;
  waggleAt = now;
  send({t: 'waggle'});
  botsWaveBack(room.id);
}

// --- BOTS ---

const BOT_MARK = ' 🤖';
// Bots wave back at a waggle within this distance, after a moment
const WAVE_BACK_DISTANCE = 1500;
// A buggy steps up onto a road's deck from this far below it (buggy.js)
const ROAD_STEP_UP = 12;

const _road = {};
const _ground = {};
// Whether the last surfaceAt was the water
let surfaceIsWater = false;

// Where a buggy at height y rests at (x, z), as buggy.js has it: a road's
// deck it's on, the drawn ground, or the water it hovers on
function surfaceAt(x, z, y) {
  surfaceIsWater = false;
  if (sampleRoad(x, z, _road, y) && y >= _road.height - ROAD_STEP_UP) {
    return _road.height;
  }
  sampleGround(x, z, _ground);
  if (
    ChillFlightLogic.buggyOverWater(
      _ground.height,
      getElevation(x, z),
      WATER_LEVEL
    )
  ) {
    surfaceIsWater = true;
    return Math.max(
      _ground.height,
      WATER_LEVEL - ChillFlightLogic.BUGGY_HOVER.FLOAT_DEPTH
    );
  }
  return _ground.height;
}

function botId(owner, k) {
  return `${owner}~${k}`;
}

// Who brought a bot (null for a player)
function ownerOf(id) {
  const i = id.indexOf('~');
  return i > 0 ? id.slice(0, i) : null;
}

// The player's own plane as a bot follows it: {x, y, z, heading, speed}
// (speed in units a second)
function leaderNow() {
  planeGroup.getWorldQuaternion(_botQuat);
  _botEuler.setFromQuaternion(_botQuat, 'YXZ');
  const p = planeGroup.position;
  return {
    x: p.x,
    y: p.y,
    z: p.z,
    heading: _botEuler.y,
    pitch: _botEuler.x,
    speed: (state.flightSpeedMultiplier || 0) * BASE_FLIGHT_SPEED * 60,
    turn: leaderTurn.rate,
  };
}

// How fast this player is turning (rad/s, + to the left), smoothed over
// about 0.15 s, for the bots flying with them (bot-logic.js)
const leaderTurn = {heading: null, rate: 0};
function trackLeaderTurn(delta) {
  planeGroup.getWorldQuaternion(_botQuat);
  _botEuler.setFromQuaternion(_botQuat, 'YXZ');
  const h = _botEuler.y;
  // Pointing nearly straight up or down, heading means little (a loop
  // flips it): hold the last rate
  if (Math.abs(_botEuler.x) > 1.15) {
    leaderTurn.heading = h;
    return;
  }
  if (leaderTurn.heading !== null && delta > 0) {
    const rate = Math.max(
      -4,
      Math.min(4, wrapAngle(h - leaderTurn.heading) / delta)
    );
    leaderTurn.rate += (rate - leaderTurn.rate) * Math.min(1, delta / 0.15);
  }
  leaderTurn.heading = h;
}

// Everyone in the room where they are now, for the bots' games of tag:
// [{id, x, y, z, vx, vy, vz, paused}]. Others are as drawn; this player's
// own bots as flown.
function playerSpots(rawNow) {
  const spots = [];
  const units = BASE_FLIGHT_SPEED * 60;
  const add = (id, pos, quat, speed, paused, hostile = false) => {
    _botFwd.set(0, 0, -1).applyQuaternion(quat).multiplyScalar(speed);
    spots.push({
      id,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      vx: _botFwd.x,
      vy: _botFwd.y,
      vz: _botFwd.z,
      paused,
      hostile,
    });
  };
  planeGroup.getWorldQuaternion(_botQuat);
  add(
    room.id,
    planeGroup.position,
    _botQuat,
    (state.flightSpeedMultiplier || 0) * units,
    !!state.isPaused || !!state.isCrashed
  );
  for (const peer of peers.values()) {
    if (ownerOf(peer.id) === room.id || !peer.group?.visible) continue;
    add(
      peer.id,
      peer.group.position,
      peer.group.quaternion,
      (peer.track.latest?.speed || 0) * units,
      isAway(peer, rawNow) || !!peer.crashed,
      !!peer.hostile
    );
  }
  for (const {bot, peer} of myBots.values()) {
    _botEuler.set(bot.pitch, bot.heading, bot.bank, 'YXZ');
    _botQuat.setFromEuler(_botEuler);
    _botPos.set(bot.x, bot.y, bot.z);
    add(peer.id, _botPos, _botQuat, bot.speed, !!state.isPaused);
  }
  for (const {bot, peer} of raiders.values()) {
    _botEuler.set(bot.pitch, bot.heading, bot.bank, 'YXZ');
    _botQuat.setFromEuler(_botEuler);
    _botPos.set(bot.x, bot.y, bot.z);
    add(peer.id, _botPos, _botQuat, bot.speed, !!bot.crashedUntil, true);
  }
  return spots;
}

function sendBotHello(k) {
  const mine = myBots.get(k);
  if (!mine) return;
  const hello = {name: mine.name, plane: mine.bot.plane, livery: mine.livery};
  onHello(mine.peer, hello);
  send({t: 'bot', k, hello});
}

// A name and livery no one in the room has
function botLook() {
  const names = new Set([myName(), ...[...peers.values()].map((p) => p.name)]);
  const free = CALLSIGNS.filter(
    (c) => !names.has(c) && !names.has(c + BOT_MARK)
  );
  const callsign = free.length
    ? free[Math.floor(Math.random() * free.length)]
    : randomCallsign();
  const used = new Set([
    myLivery(),
    ...[...peers.values()].map((p) => p.livery),
  ]);
  const colours = ChillFlightLogic.PLANE_COLORS.map((_, i) => i).filter(
    (i) => !used.has(i)
  );
  const livery = colours.length
    ? colours[Math.floor(Math.random() * colours.length)]
    : Math.floor(Math.random() * ChillFlightLogic.PLANE_COLORS.length);
  return {name: callsign + BOT_MARK, livery};
}

function addBot(k) {
  const home = BOT_PLANES[Math.floor(Math.random() * BOT_PLANES.length)];
  const bot = newBot(Number(k) - 1, leaderNow(), tag.it ? tag.plane : home);
  const peer = addPeer(botId(room.id, k));
  peer.isBot = true;
  peer.announce = true;
  myBots.set(k, {bot, peer, plane: home, ...botLook()});
  sendBotHello(k);
}

// One of this player's bots flies off
function dismissBot(k) {
  const mine = myBots.get(k);
  if (!mine) return;
  send({t: 'bot', k, bye: true});
  botGone(mine.peer.id);
}

function botGone(id) {
  const peer = peers.get(id);
  if (!peer) return;
  if (ownerOf(id) === room?.id) myBots.delete(id.slice(id.indexOf('~') + 1));
  removePeer(id);
  if (peer.name) toast(t('{name} flew off', {name: peer.name}));
  tagAfterLeaving(id);
  renderPanel();
}

// Fills the empty seats with this player's bots when they want them, a
// bot making room whenever someone arrives. Only one player in a room
// brings bots: should two turn them on at once, the lower id keeps theirs.
function syncBots() {
  if (!room) return;
  let people = 1;
  let othersBots = 0;
  let otherOwner = null;
  for (const [id, peer] of peers) {
    if (peer.hostile) continue;
    const owner = ownerOf(id);
    // Someone counts once they've said hello: after a dropped connection
    // the room can briefly hold this player's old connection, or a try at
    // getting back in that timed out, and those never do
    if (!owner) {
      if (peer.name) people++;
    } else if (owner !== room.id) {
      othersBots++;
      if (!otherOwner || owner < otherOwner) otherOwner = owner;
    }
  }
  const want = wantedBotSeats(
    botsWanted,
    people,
    othersBots,
    !(otherOwner && otherOwner < room.id)
  );
  // Someone arrived with a bot's name: the bot takes another
  for (const [k, mine] of myBots) {
    const clash = [...peers.values()].some(
      (p) => !ownerOf(p.id) && p.name + BOT_MARK === mine.name
    );
    if (clash || myName() + BOT_MARK === mine.name) {
      mine.name = botLook().name;
      sendBotHello(k);
    }
  }
  // The newest first
  const ks = [...myBots.keys()].sort().reverse();
  while (myBots.size > want) dismissBot(ks.shift());
  for (let k = 1; myBots.size < want && k <= MAX_PLAYERS; k++) {
    if (!myBots.has(String(k))) addBot(String(k));
  }
  renderPanel();
}

// Any bots in the room, this player's or someone else's
function botsInRoom() {
  for (const [id, peer] of peers) {
    if (ownerOf(id) && !peer.hostile) return true;
  }
  return false;
}

function setBotsWanted(on) {
  botsWanted = on ? MAX_PLAYERS - 1 : 0;
  // Someone else's bots: ask them to go
  if (!on) send({t: 'bots', on: false});
  syncBots();
}

function setLocalBotCount(n) {
  localBotCount = clampBotCount(n);
  try {
    localStorage.setItem(BOTS_COUNT_KEY, String(localBotCount));
  } catch {
    /* not saved */
  }
  if (room?.local) {
    botsWanted = localBotCount;
    syncBots();
  } else {
    renderPanel();
  }
}

// This player's bots near a friend who waggled wave back, a moment later
function botsWaveBack(id) {
  if (!room || ownerOf(id) || !myBots.size) return;
  const at =
    id === room.id ? planeGroup.position : peers.get(id)?.group?.position;
  if (!at) return;
  for (const [k, {bot, peer}] of myBots) {
    if (
      Math.hypot(bot.x - at.x, bot.y - at.y, bot.z - at.z) > WAVE_BACK_DISTANCE
    ) {
      continue;
    }
    setTimeout(
      () => {
        if (myBots.get(k)?.peer !== peer) return;
        peer.waggleAt = performance.now() + RENDER_DELAY_MS;
        send({t: 'bot', k, waggle: true});
      },
      500 + Math.random() * 700
    );
  }
}

// Flies this player's bots a frame
function stepMyBots(delta, rawNow) {
  if (!room || !myBots.size) return;
  trackLeaderTurn(delta);
  const leader = leaderNow();
  if (fight.active && !fight.arena && fightCenter && !state.isCrashed) {
    // Gently pull the sandbox skirmish center toward the player so the fight
    // follows you if you cruise to another valley
    const pull = Math.min(1, delta * 0.15);
    fightCenter.x += (leader.x - fightCenter.x) * pull;
    fightCenter.y += (Math.max(leader.y, 180) - fightCenter.y) * pull;
    fightCenter.z += (leader.z - fightCenter.z) * pull;
  }
  const spots =
    tag.it || race.course || fight.active || balloonList
      ? playerSpots(rawNow)
      : [];
  const sinceGo = rawNow - raceGoAt;
  const itSpot = spots.find((p) => p.id === tag.it) || null;
  let centre = null;
  if (spots.length) {
    centre = {x: 0, y: 0, z: 0};
    for (const p of spots) {
      centre.x += p.x / spots.length;
      centre.y += p.y / spots.length;
      centre.z += p.z / spots.length;
    }
  }
  const others = bodiesAround();
  // Out of games, bots stay in the last game's vehicle while this player
  // does, and drive with a player who's driving
  const kept = activePlaneType === lastGamePlane ? lastGamePlane : null;
  const free = activePlaneType === 'buggy' ? 'buggy' : null;
  for (const [k, {bot, peer, plane: home}] of myBots) {
    const plane = gamePlane() || kept || free || home;
    if (bot.plane !== plane) {
      bot.plane = plane;
      sendBotHello(k);
    }
    if (bot.crashedUntil) {
      if (rawNow < bot.crashedUntil) {
        bot.firing = false;
        continue;
      }
      // Respawn overhead in clear air around the combat center
      bot.crashedUntil = 0;
      const anchor = fightCenter || leader;
      const angle = (bot.slot * 2.1 + rawNow * 0.001) % (Math.PI * 2);
      const dist = 620 + (bot.slot % 3) * 140;
      const rx = anchor.x + Math.cos(angle) * dist;
      const rz = anchor.z + Math.sin(angle) * dist;
      const ry = Math.max(
        anchor.y + 120,
        getElevation(rx, rz) + 180,
        WATER_LEVEL + 160
      );
      const baseTop = PLANE_HANDLING[plane]?.topKts ?? 280;
      Object.assign(bot, {
        x: rx,
        y: ry,
        z: rz,
        heading: Math.atan2(-(anchor.x - rx), -(anchor.z - rz)),
        pitch: 0,
        bank: 0,
        speed: baseTop * fightSpeed(baseTop) * 0.78,
        vs: 0,
        aim: null,
        evadeFor: 0,
        chaseId: null,
        chaseFor: 0,
        firing: false,
        fightEvade: false,
      });
    }
    const driving = plane === 'buggy';
    const away = Math.hypot(bot.x - leader.x, bot.z - leader.z);
    const dash = !!race.course?.dash;
    const racing = !!race.course && (dash || race.grid.includes(peer.id));
    // Back beside the player after a warp, or when stuck in the terrain;
    // stuck in a race, back at the last gate it passed
    if (racing && bot.needsRescue) {
      backOnCourse(bot, peer);
    } else if (
      (!tag.it &&
        !racing &&
        !fight.active &&
        !balloonList &&
        away > REJOIN_DISTANCE) ||
      bot.needsRescue
    ) {
      rejoinBot(bot, leader, driving);
      if (driving) bot.y = surfaceAt(bot.x, bot.z, bot.y + ROAD_STEP_UP);
    }
    const isIt = tag.it === peer.id;
    const baseTop = PLANE_HANDLING[plane]?.topKts ?? 280;
    let topSpeed = baseTop;
    if (tag.it) {
      if (tag.mode === 'pursuit') {
        const runnerDist =
          !isIt && itSpot
            ? Math.hypot(bot.x - itSpot.x, bot.y - itSpot.y, bot.z - itSpot.z)
            : 0;
        topSpeed =
          baseTop *
          pursuitSpeedBoost({
            isRunner: isIt,
            sinceMs: rawNow - tagSince,
            runnerDist,
            copCount: copCountNow(),
          });
      } else if (tag.mode === 'follow') {
        if (!isIt) topSpeed = baseTop * FOLLOW.SPEED;
      } else if (isIt) {
        topSpeed = baseTop * TAG_SPEED_BOOST;
      }
    }
    if (fight.active) topSpeed = baseTop * fightSpeed(baseTop);
    let raceCtx = null;
    // Forming up before Go
    if (fight.active && rawNow < fightGoAt) {
      raceCtx = {
        hold: true,
        holdSpeed: holdKts(plane),
        gate: null,
        road: null,
        speed: 1,
      };
    }
    if (tag.it && tag.mode === 'follow') {
      raceCtx = followCtx(bot, peer, isIt, itSpot, plane, baseTop, rawNow);
    }
    if (racing) {
      const progress = {
        gates: peer.raceGates || 0,
        finish: peer.raceFinish ?? null,
      };
      const gate = dash
        ? race.course.gates[0]
        : progress.finish === null
          ? race.course.gates[progress.gates]
          : null;
      raceCtx = {
        hold: sinceGo < 0,
        holdSpeed: holdKts(plane),
        gate,
        road: race.course.road || null,
        speed: botRaceSpeed(bot.slot),
      };
      if (sinceGo >= 0 && gate) {
        const me = {x: bot.x, y: bot.y, z: bot.z, heading: bot.heading};
        if (inSlipstream(me, slipOthers(spots, peer.id), baseTop)) {
          bot.slipUntil = rawNow + SLIP_HOLD * 1000;
        }
        if (rawNow < (bot.slipUntil || 0)) topSpeed *= SLIP.BOOST;
      }
    }
    // In a balloon round: a race to one balloon at a time
    const ballooning = !!balloonList && !racing;
    const balloonSince = rawNow - balloonGoAt;
    if (ballooning) {
      const left = BALLOON.ROUND_MS - balloonSince;
      const target =
        balloonSince >= 0 && left > 0 ? botBalloon(bot, peer, rawNow) : null;
      raceCtx = {
        hold: balloonSince < 0,
        holdSpeed: holdKts(plane),
        gate: target ? bot.balloonGate : null,
        road: null,
        speed: botRaceSpeed(bot.slot),
      };
    }
    let tagCtx = null;
    if (tag.it) {
      if (tag.mode === 'pursuit') {
        if (isIt) {
          let nearestCop = null;
          let bestD = Infinity;
          for (const p of spots) {
            if (p.id === peer.id || p.paused) continue;
            const d = Math.hypot(p.x - bot.x, p.z - bot.z);
            if (d < bestD) {
              bestD = d;
              nearestCop = p;
            }
          }
          tagCtx = {
            it: false,
            pursuit: true,
            chaser: nearestCop,
            centre,
            // A buggy pursuit's runner keeps to the highways
            road: !!tag.road && driving,
            roadRuns: highwayRuns,
          };
        } else {
          const targets =
            itSpot && !itSpot.paused
              ? [{...itSpot, bot: !!ownerOf(itSpot.id), tagger: false}]
              : [];
          // Easing off in the new runner's head start, so the rest of the
          // pack doesn't bust them again the moment it ends
          const grace = rawNow - tagSince < PURSUIT_GRACE_MS;
          tagCtx = {it: true, pursuit: true, grace, targets};
        }
      } else {
        tagCtx = isIt
          ? {
              it: true,
              targets: spots
                .filter((p) => p.id !== peer.id && !p.paused)
                .map((p) => ({
                  ...p,
                  bot: !!ownerOf(p.id),
                  tagger: p.id === tagBefore,
                })),
            }
          : {it: false, chaser: itSpot, centre};
      }
    }
    let fightCtx = null;
    if (fight.active) {
      const targets = spots
        .filter((p) => {
          if (p.id === peer.id || p.paused) return false;
          // Everyone's on one side in Waves
          if (waves && !p.hostile) return false;
          if (p.id === room.id && state.isCrashed) return false;
          const tp = peers.get(p.id);
          if (tp?.crashed) return false;
          return true;
        })
        .map((p) => ({...p, bot: !!ownerOf(p.id)}));
      fightCtx = {
        targets,
        evade: Boolean(bot.fightEvade),
        center: fightCenter || leader,
      };
    }
    const prev = racing || ballooning ? {x: bot.x, y: bot.y, z: bot.z} : null;
    stepBot(bot, Math.min(delta, 0.1), {
      elevationAt: getElevation,
      waterLevel: WATER_LEVEL,
      leader,
      topSpeed,
      accel: PLANE_HANDLING[plane]?.accelKts,
      tag: raceCtx || fightCtx ? null : tagCtx,
      // (follow the leader flies its bots as racers: raceCtx)
      race: raceCtx,
      fight: raceCtx ? null : fightCtx,
      driving,
      surfaceAt,
      others: others.filter((o) => o.id !== peer.id),
    });
    if (ballooning) {
      if (balloonSince >= 0 && balloonSince < BALLOON.ROUND_MS) {
        popAlong(peer.id, prev, bot, balloonSince);
      }
      continue;
    }
    // To the crate first: on the run
    if (dash && sinceGo >= 0 && !tag.it) {
      if (grabsCrate(race.course.gates[0], race.course.kind, prev, bot)) {
        claimCrate(peer.id);
        return;
      }
    } else if (racing && sinceGo >= 0) {
      const progress = {
        gates: peer.raceGates || 0,
        finish: peer.raceFinish ?? null,
      };
      if (checkGate(progress, prev, bot, sinceGo)) {
        peer.raceGates = progress.gates;
        peer.raceFinish = progress.finish;
      }
    }
  }
}

// A bot in follow the leader, as a racer (bot-logic.js stepRacer): as the
// leader, along a weaving low line of its own (follow-leader-logic.js
// leadLine) once the turn's gather is over; as a follower, through the
// oldest ring still ahead of it, or after the leader when there's none
function followCtx(bot, peer, isIt, itSpot, plane, baseTop, rawNow) {
  let gate = null;
  let speed = 1;
  if (isIt) {
    speed = FOLLOW.BOT_LEAD;
    if (rawNow - tagSince >= FOLLOW.GATHER_MS) {
      const build = () => {
        bot.followLine = leadLine(
          {x: bot.x, z: bot.z, heading: bot.heading},
          baseTop,
          Math.floor(Math.random() * 2 ** 31),
          getElevation,
          WATER_LEVEL
        );
        bot.followAt = 0;
        bot.followKey = tag.n;
      };
      if (bot.followKey !== tag.n || !bot.followLine) build();
      while (
        bot.followAt < bot.followLine.length &&
        reachedPoint(bot, bot.followLine[bot.followAt])
      ) {
        bot.followAt++;
      }
      if (bot.followAt >= bot.followLine.length) build();
      gate = bot.followLine[bot.followAt];
    }
  } else {
    const ring = botRing(ribbon.rings, bot, peer.id, bot.speed * FOLLOW.LOOK_S);
    if (ring) {
      gate = ringGate(ring, botWobble(rawNow / 1000, bot.slot + 1));
    } else if (itSpot) {
      gate = {
        x: itSpot.x,
        y: itSpot.y,
        z: itSpot.z,
        heading: Math.atan2(-itSpot.vx, -itSpot.vz),
      };
    }
    // Keeping a little way behind the leader, rather than overtaking
    if (itSpot) {
      const gap = Math.hypot(
        bot.x - itSpot.x,
        bot.y - itSpot.y,
        bot.z - itSpot.z
      );
      const leadSpeed = Math.hypot(itSpot.vx, itSpot.vy, itSpot.vz);
      speed = followPace(gap, leadSpeed, baseTop * FOLLOW.SPEED);
    }
  }
  return {hold: false, holdSpeed: holdKts(plane), gate, road: null, speed};
}

// Everything flying or driving about, for bots to keep clear of (and not
// pass through, bumps.js): [{id, x, y, z, vx, vz}]
function bodiesAround() {
  const out = [];
  const units = BASE_FLIGHT_SPEED * 60;
  if (!state.isFreeCamera && !state.isCrashed) {
    planeGroup.getWorldQuaternion(_botQuat);
    _botFwd.set(0, 0, -1).applyQuaternion(_botQuat);
    const speed = (state.flightSpeedMultiplier || 0) * units;
    const {x, y, z} = planeGroup.position;
    out.push({
      id: room.id,
      x,
      y,
      z,
      vx: _botFwd.x * speed,
      vy: _botFwd.y * speed,
      vz: _botFwd.z * speed,
      turn: leaderTurn.rate,
    });
  }
  for (const peer of peers.values()) {
    const bot = ownBot(peer);
    if (bot) {
      const f = forwardOf(bot.heading);
      out.push({
        id: peer.id,
        x: bot.x,
        y: bot.y,
        z: bot.z,
        vx: f.x * bot.speed,
        vy: bot.vs || 0,
        vz: f.z * bot.speed,
        turn: bot.turn || 0,
      });
    } else if (peer.group?.visible && !peer.crashed && peer.track.latest) {
      _botFwd.set(0, 0, -1).applyQuaternion(peer.group.quaternion);
      const speed = (peer.track.latest.speed || 0) * units;
      const {x, y, z} = peer.group.position;
      out.push({
        id: peer.id,
        x,
        y,
        z,
        vx: _botFwd.x * speed,
        vy: _botFwd.y * speed,
        vz: _botFwd.z * speed,
      });
    }
  }
  forEachTrafficPlane((p) => {
    const f = forwardOf(p.heading);
    out.push({
      id: null,
      x: p.x,
      y: p.y,
      z: p.z,
      vx: f.x * p.speed,
      vz: f.z * p.speed,
    });
  });
  return out;
}

// Everyone else's plane or buggy shown this frame, for bumps (bumps.js):
// fn(id, position, isBuggy, bot), bot being this player's own bot there
// (to push about), else null. Anyone away (drawn faded) is left out
export function forEachBumpable(fn) {
  if (!room) return;
  for (const peer of peers.values()) {
    if (!peer.group?.visible || peer.crashed || peer.opacity < 0.99) continue;
    fn(peer.id, peer.group.position, !!peer.model?.isBuggy, ownBot(peer));
  }
}

// A racing bot stuck in the terrain: back at the last gate it passed (or
// the start), facing the next
function backOnCourse(bot, peer) {
  const {course} = race;
  const passed = peer.raceGates || 0;
  const from = passed > 0 ? course.gates[passed - 1] : course.start;
  const to = course.gates[Math.min(passed, course.gates.length - 1)];
  const heading = Math.atan2(-(to.x - from.x), -(to.z - from.z));
  Object.assign(bot, {
    x: from.x,
    z: from.z,
    y: race.plane === 'buggy' ? surfaceAt(from.x, from.z, Infinity) : from.y,
    heading,
    speed: 0,
    vs: 0,
    stuckFor: 0,
    escapeFor: 0,
    needsRescue: false,
    window: null,
  });
}

// When a game of tag starts, bots fan out ahead of whoever's it; in pursuit,
// police bots fan out behind the fugitive (and if one of this player's own
// bots rolled fugitive, it starts out ahead of the player!).
function gatherBots() {
  if (!room || !tag.it) return true;
  if (!myBots.size) return true;
  // Pursuit's police and follow the leader's followers line up behind
  const pursuit = tag.mode !== 'tag';
  let it;
  const mineIt = [...myBots.values()].find((m) => m.peer.id === tag.it);
  if (tag.it === room.id) {
    it = leaderNow();
  } else if (mineIt) {
    const lead = leaderNow();
    const f = forwardOf(lead.heading);
    const rx = lead.x + f.x * 290;
    const rz = lead.z + f.z * 290;
    const ry =
      tag.plane === 'buggy'
        ? surfaceAt(rx, rz, Infinity)
        : Math.max(lead.y + 15, getElevation(rx, rz) + 80);
    Object.assign(mineIt.bot, {
      x: rx,
      y: ry,
      z: rz,
      heading: lead.heading,
      vs: 0,
      aim: null,
    });
    it = {x: rx, y: ry, z: rz, heading: lead.heading};
  } else {
    const peer = peers.get(tag.it);
    if (!peer?.group?.visible) return false;
    _botEuler.setFromQuaternion(peer.group.quaternion, 'YXZ');
    const {x, y, z} = peer.group.position;
    it = {x, y, z, heading: _botEuler.y};
  }
  const nonIt = [room.id, ...peers.keys()].filter((id) => id !== tag.it).sort();
  for (const {bot, peer} of myBots.values()) {
    if (peer.id === tag.it) continue;
    const slot = Math.max(0, nonIt.indexOf(peer.id));
    const spot = pursuit ? pursuitSpot(it, slot) : fanSpot(it, slot);
    if (tag.plane === 'buggy') spot.y = surfaceAt(spot.x, spot.z, Infinity);
    else spot.y = Math.max(spot.y, getElevation(spot.x, spot.z) + 75);
    Object.assign(bot, spot, {heading: it.heading, vs: 0, aim: null});
  }
  return true;
}

// The bot that `peer` is, if it's one of this player's own
function ownBot(peer) {
  if (!peer.isBot) return null;
  for (const entry of myBots.values()) {
    if (entry.peer === peer) return entry.bot;
  }
  if (peer.hostile) {
    for (const entry of raiders.values()) {
      if (entry.peer === peer) return entry.bot;
    }
  }
  return null;
}

// This player's bots' positions, to go out with their own update; and
// drawn here like everyone else's
function packMyBots(now) {
  const out = [];
  const heardAt = performance.now();
  const units = BASE_FLIGHT_SPEED * 60;
  for (const [k, {bot, peer}] of myBots) {
    let flags = 0;
    const forceSmoke =
      tag.it && (tag.mode === 'tag' ? tag.it !== peer.id : tag.it === peer.id);
    if (forceSmoke) flags |= FLAGS.smoke;
    if (bot.plane === 'buggy') {
      flags |= FLAGS.ground;
      surfaceAt(bot.x, bot.z, bot.y + 1);
      if (surfaceIsWater) flags |= FLAGS.water;
    }
    if (state.isPaused) flags |= FLAGS.paused;
    if (bot.crashedUntil && heardAt < bot.crashedUntil) flags |= FLAGS.crashed;
    else if (bot.firing) flags |= FLAGS.firing;
    _botEuler.set(bot.pitch, bot.heading, bot.bank, 'YXZ');
    _botQuat.setFromEuler(_botEuler);
    _botPos.set(bot.x, bot.y, bot.z);
    const packed = packState(now, _botPos, _botQuat, bot.speed / units, flags);
    const s = unpackState(packed);
    if (s) {
      peer.heardAt = heardAt;
      peer.track.push(s, heardAt);
    }
    const entry = {k, p: packed.p, q: packed.q, v: packed.v, fl: packed.fl};
    if (tag.it) entry.pt = Math.floor(peer.points || 0);
    if (race.course && race.grid.includes(peer.id)) {
      entry.rg = peer.raceGates || 0;
      if (peer.raceFinish != null) entry.rf = peer.raceFinish;
    }
    out.push(entry);
  }
  return out;
}

// One of this player's bots tags or busts anyone in reach
function botTags(rawNow) {
  if (!tag.it || state.isPaused || tag.mode === 'follow') return;
  const pursuit = tag.mode === 'pursuit';
  const graceMs = pursuit ? PURSUIT_GRACE_MS : TAG_GRACE_MS;
  if (rawNow - tagSince <= graceMs || rawNow >= tagEndsAt) return;
  const tagTopKts = PLANE_HANDLING[tag.plane || activePlaneType]?.topKts ?? 280;
  const radius = tagRadiusFor(tagTopKts);
  if (pursuit) {
    const itSpot = playerSpots(rawNow).find((p) => p.id === tag.it);
    if (!itSpot || itSpot.paused) return;
    _botPos.set(itSpot.x, itSpot.y, itSpot.z);
    for (const {bot, peer} of myBots.values()) {
      if (peer.id === tag.it) continue;
      const d = Math.hypot(
        bot.x - _botPos.x,
        bot.y - _botPos.y,
        bot.z - _botPos.z
      );
      if (d < radius) {
        sendTag(peer.id, {mode: 'pursuit', bustedBy: peer.id});
        return;
      }
    }
    return;
  }
  if (ownerOf(tag.it) !== room.id) return;
  const mine = [...myBots.values()].find((m) => m.peer.id === tag.it);
  if (!mine) return;
  let spots = playerSpots(rawNow).filter((p) => p.id !== tag.it);
  // No tag-backs from a bot (as it chases, bot-logic.js)
  if (spots.some((p) => p.id !== tagBefore)) {
    spots = spots.filter((p) => p.id !== tagBefore);
  }
  const others = spots.map((p) => ({
    id: p.id,
    pos: new THREE.Vector3(p.x, p.y, p.z),
    paused: p.paused,
  }));
  _botPos.set(mine.bot.x, mine.bot.y, mine.bot.z);
  const target = tagTarget(_botPos, others, radius);
  if (target) sendTag(target);
}

const _botQuat = new THREE.Quaternion();
const _botEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _botPos = new THREE.Vector3();
const _botFwd = new THREE.Vector3();

// --- CONNECTING ---

// Opens the room: resolves with {ws, welcome}, or rejects with an error
// carrying the relay's close code (CLOSE) or a TimeoutError
function openRoom(code, mode) {
  const ws = new WebSocket(
    roomSocketUrl(RELAY, code, {
      mode,
      seed: ChillFlightLogic.WORLD_SEED,
      name: myName(),
    })
  );
  const opened = new Promise((resolve, reject) => {
    ws.onmessage = (event) => {
      try {
        const welcome = JSON.parse(event.data);
        if (welcome.t === 'welcome') resolve({ws, welcome});
      } catch {
        /* not the welcome */
      }
    };
    ws.onclose = (event) => {
      reject(Object.assign(new Error('closed'), {code: event.code}));
    };
  });
  return withTimeout(opened, CONNECT_TIMEOUT_MS, 'Joining a flight').catch(
    (err) => {
      ws.onclose = null;
      ws.close();
      throw err;
    }
  );
}

function enterRoom(ws, welcome, code) {
  if (state.firstFlightActive) {
    if (
      state.shownTimeOfDay === null &&
      state.manualTimeOfDay === undefined &&
      state.currentWarpedProgress !== undefined
    ) {
      state.shownTimeOfDay = state.currentWarpedProgress;
    }
    state.firstFlightActive = false;
  }
  if (room?.code === code) oldIds.add(room.id);
  socket = ws;
  room = {
    code,
    id: welcome.id,
    seed: welcome.seed,
    host: welcome.host,
  };
  reconnectTry = 0;
  heardAt = performance.now();
  pingedAt = 0;
  if (droppedAt !== null) {
    if (heardAt - droppedAt > BACK_TOAST_AFTER_MS)
      toast(t('Back in the flight'));
    droppedAt = null;
    setStatus('');
  }
  // This player's bots kept flying while the connection was down: they
  // take the new id
  for (const [k, mine] of myBots) {
    peers.delete(mine.peer.id);
    mine.peer.id = botId(welcome.id, k);
    peers.set(mine.peer.id, mine.peer);
  }
  for (const id of welcome.peers || []) if (!oldIds.has(id)) addPeer(id);
  // Back after a dropped connection (with a new id): the others' hellos
  // bring any game of tag, race or fight
  tag = NO_TAG;
  race = NO_RACE;
  clearRace();
  fight = NO_FIGHT;
  clearFight();
  balloonGame = NO_BALLOONS;
  clearBalloons();
  refreshTag();
  ws.onmessage = onMessage;
  ws.onclose = onDropped;
  sendHello();
  setSmokeTint(state.planeColor);
  if (!sendTimer) sendTimer = setInterval(sendState, SEND_INTERVAL_MS);
  clearInterval(linkTimer);
  linkTimer = setInterval(checkLink, 1000);
  // Reloading the page comes back to the room, in its world
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('room', code);
    url.searchParams.set('seed', String(room.seed));
    window.history.replaceState(null, '', url.toString());
  } catch {
    /* not on the page's own URL */
  }
  log.info(`[Fly together] In room ${code} as ${welcome.id}`);
  // Back after a dropped connection: bots again, under the new id
  for (const k of myBots.keys()) sendBotHello(k);
  syncBots();
  renderPanel();
}

// Anyone in the room besides this player and their bots
function hasOthers() {
  for (const id of peers.keys()) if (ownerOf(id) !== room?.id) return true;
  return false;
}

// Pings the relay, and drops a connection that has stalled
function checkLink() {
  if (socket?.readyState !== WebSocket.OPEN) return;
  const now = performance.now();
  if (now - pingedAt >= PING_MS) {
    pingedAt = now;
    try {
      socket.send(PING);
    } catch {
      /* closing */
    }
  }
  if (relayPongs && now - heardAt > STALL_MS) {
    log.warn('[Fly together] The connection stalled');
    dropSocket();
  }
}

// Closes this end of a connection that has stopped working, and tries to
// get back in
function dropSocket() {
  if (!socket) return;
  socket.onclose = null;
  try {
    socket.close();
  } catch {
    /* already closed */
  }
  onDropped();
}

// Everyone else goes when the connection does; this player's bots keep
// flying here
function dropOthers() {
  for (const id of [...peers.keys()]) {
    if (ownerOf(id) !== room?.id) removePeer(id);
  }
}

// A flight with bots on this device alone: no relay, nothing sent, and it
// works offline. Invite friends turns it into a room (invite above).
function flyWithBots() {
  if (busy || room) return;
  room = {local: true, id: 'solo', seed: ChillFlightLogic.WORLD_SEED};
  tag = NO_TAG;
  race = NO_RACE;
  clearRace();
  fight = NO_FIGHT;
  clearFight();
  balloonGame = NO_BALLOONS;
  clearBalloons();
  refreshTag();
  setSmokeTint(state.planeColor);
  if (!sendTimer) sendTimer = setInterval(sendState, SEND_INTERVAL_MS);
  setStatus('');
  botsWanted = localBotCount;
  syncBots();
}

function clearRoom() {
  for (const id of [...peers.keys()]) removePeer(id);
  myBots.clear();
  botsWanted = 0;
  gatherBotsPending = false;
  socket = null;
  room = null;
  arriveOnJoin = false;
  gatherToId = null;
  pausedSince = null;
  tag = NO_TAG;
  race = NO_RACE;
  clearRace();
  fight = NO_FIGHT;
  clearFight();
  balloonGame = NO_BALLOONS;
  clearBalloons();
  refreshTag();
  waggleAt = -Infinity;
  state.waggleRoll = 0;
  lastSendAt = 0;
  smoothNow = null;
  clearInterval(sendTimer);
  sendTimer = null;
  clearTimeout(reconnectTimer);
  clearInterval(linkTimer);
  linkTimer = null;
  droppedAt = null;
  oldIds.clear();
  setSmokeTint(null);
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState(null, '', url.toString());
  } catch {
    /* not on the page's own URL */
  }
  renderPanel();
}

function leaveRoom() {
  // Their bots go with them
  for (const k of [...myBots.keys()]) send({t: 'bot', k, bye: true});
  if (socket) {
    leaving = true;
    socket.onclose = null;
    socket.close(1000);
    leaving = false;
  }
  suspended = false;
  clearRoom();
  setStatus('');
}

// The connection dropped without leaving: try to get back in
function onDropped() {
  if (leaving || !room) return;
  socket = null;
  clearTimeout(reconnectTimer);
  droppedAt ??= performance.now();
  dropOthers();
  // Out of a game: whoever was it may not be back
  tag = NO_TAG;
  race = NO_RACE;
  clearRace();
  refreshTag();
  if (suspended) return;
  if (!navigator.onLine) {
    // No connection at all: wait for it ('online' rejoins), however long
    setStatus(linkNote());
    renderPanel();
    return;
  }
  if (reconnectTry >= RECONNECT_DELAYS_MS.length) {
    toast(t('Lost the flight, flying solo'));
    leaveRoom();
    return;
  }
  setStatus(linkNote());
  renderPanel();
  reconnectTimer = setTimeout(rejoin, RECONNECT_DELAYS_MS[reconnectTry++]);
}

async function rejoin() {
  if (!room || room.local || socket || busy) return;
  const {code} = room;
  try {
    const {ws, welcome} = await openRoom(code, 'join');
    if (!room || room.code !== code) {
      ws.close(1000);
      return;
    }
    enterRoom(ws, welcome, code);
  } catch (err) {
    log.warn(`[Fly together] Rejoining ${code} failed: ${err.message}`);
    if (err.code === CLOSE.full) {
      toast(t('The flight is full now, flying solo'));
      leaveRoom();
    } else if (err.code === CLOSE.notFound) {
      toast(t('The flight has ended, flying solo'));
      leaveRoom();
    } else {
      onDropped();
    }
  }
}

function refusal(err) {
  if (!navigator.onLine) return t('Offline. Try again when connected.');
  if (err.code === CLOSE.notFound) return t('No flight with that code');
  if (err.code === CLOSE.full)
    return t('That flight is full ({n})', {n: MAX_PLAYERS});
  return t("Couldn't reach the flight, try again in a moment");
}

async function invite() {
  if (busy || (room && !room.local)) return;
  if (!navigator.onLine) {
    setStatus(refusal({}));
    notificationHaptic('ERROR');
    return;
  }
  busy = true;
  setStatus(t('Starting a flight…'));
  renderPanel();
  try {
    // A new code is very rarely in use; pick another if so
    for (let tries = 0; ; tries++) {
      const code = makeRoomCode();
      try {
        const {ws, welcome} = await openRoom(code, 'create');
        // From a flight with bots, they come along into the room
        enterRoom(ws, welcome, code);
        setStatus(t('Share the link or the code with friends'));
        break;
      } catch (err) {
        if (err.code !== CLOSE.taken || tries >= 3) throw err;
      }
    }
  } catch (err) {
    log.warn(`[Fly together] Starting a flight failed: ${err.message}`);
    setStatus(refusal(err));
    notificationHaptic('ERROR');
  } finally {
    busy = false;
    renderPanel();
  }
}

// Joins a room by code (typed, or from an invite link). A friend flying a
// different world (another day's, or another time zone's) means reloading
// into theirs.
async function join(code, fromLink = false) {
  if (busy || room) return;
  if (!navigator.onLine) {
    setStatus(refusal({}));
    notificationHaptic('ERROR');
    if (fromLink) toast(t("You're offline, so you can't join the flight"));
    return;
  }
  busy = true;
  setStatus(t('Joining…'));
  renderPanel();
  try {
    const {ws, welcome} = await openRoom(code, 'join');
    if (welcome.seed !== ChillFlightLogic.WORLD_SEED) {
      ws.close(1000);
      setStatus(t('Loading their world…'));
      // Keeps this visit's other parameters (?relay=, ?plane=)
      const url = new URL(window.location.href);
      url.searchParams.set('room', code);
      url.searchParams.set('seed', String(welcome.seed));
      window.location.href = url.toString();
      return;
    }
    enterRoom(ws, welcome, code);
    arriveOnJoin = true;
    toast(
      welcome.host
        ? t("Joined {name}'s flight", {name: welcome.host})
        : t('Joined the flight')
    );
    setStatus('');
    if (!fromLink) closePanel();
  } catch (err) {
    log.warn(`[Fly together] Joining ${code} failed: ${err.message}`);
    setStatus(refusal(err));
    notificationHaptic('ERROR');
    if (fromLink)
      toast(
        err.code === CLOSE.notFound ? t('That flight has ended') : refusal(err)
      );
  } finally {
    busy = false;
    renderPanel();
  }
}

function linkToShare() {
  return inviteUrl(
    isNativeApp() ? WEB_URL : window.location.href,
    room.code,
    room.seed
  );
}

async function share() {
  if (!room) return;
  const url = linkToShare();
  const text = t('Fly with me in Chill Flight! Room code {code}', {
    code: room.code,
  });
  try {
    if (navigator.share) {
      await navigator.share({title: 'Chill Flight', text, url});
      trackShare('system_sheet', 'multiplayer_invite');
      return;
    }
  } catch (err) {
    if (err?.name === 'AbortError') return;
  }
  try {
    await navigator.clipboard.writeText(url);
    trackShare('clipboard_copy', 'multiplayer_invite');
    setStatus(t('Link copied'));
  } catch {
    setStatus(url);
  }
}

// --- SENDING ---

const _quat = new THREE.Quaternion();

// Away (hidden or paused a while): closes the connection, keeping the room
// to come back to
function suspend() {
  if (!room || !socket) return;
  suspended = true;
  socket.onclose = null;
  socket.close(1000);
  socket = null;
  dropOthers();
}

function resume() {
  if (!suspended) return;
  suspended = false;
  reconnectTry = 0;
  rejoin();
}

function sendState(frameClock) {
  if (!room) return;
  const rawNow = performance.now();
  if (state.isPaused) {
    pausedSince ??= rawNow;
    if (rawNow - pausedSince > PAUSED_DISCONNECT_MS) suspend();
  } else {
    pausedSince = null;
    if (!document.hidden) resume();
    // While actively flying, updateMultiplayer sends right after the physics
    // step so timestamps and positions stay locked to the frame
    if (typeof frameClock !== 'number' && !document.hidden) return;
  }
  const now = typeof frameClock === 'number' ? frameClock : rawNow;
  const interval = state.isPaused ? PAUSED_SEND_INTERVAL_MS : SEND_INTERVAL_MS;
  if (now - lastSendAt < interval - 5) return;
  // Set even when nothing goes out, so this player's own bots are drawn
  // from updates as far apart as anyone else's. Fed every frame, the 24
  // kept would span less than RENDER_DELAY_MS and the bots would judder
  lastSendAt = now;
  // This player's bots are drawn here even while the connection is down
  const bots = myBots.size ? packMyBots(now) : null;
  const flown = runsWaves() ? packRaiders(now) : null;
  // Kept fresh, connected or not: the chip's colours, and while showing,
  // tag points or race places, who's paused and who's ready to fly to
  if (((tag.it || race.course) && panelShown()) || rawNow - renderedAt > 1000) {
    renderPanel();
  }
  if (socket?.readyState !== WebSocket.OPEN) return;
  // Nobody else here to see it (the bots are this player's own): send
  // nothing. Someone arriving gets a hello straight away, then updates.
  if (!hasOthers()) return;
  // Changed plane, livery or name: tell the others, and retint the smoke
  const profile = `${myName()}|${activePlaneType}|${myLivery()}`;
  if (profile !== sentProfile) {
    sendHello();
    setSmokeTint(state.planeColor);
  }
  let flags = 0;
  if (isSmokeOn()) flags |= FLAGS.smoke;
  if (state.gearExtension > 0.5) flags |= FLAGS.gear;
  if (state.isOnGround) flags |= FLAGS.ground;
  if (state.isOnWater) flags |= FLAGS.water;
  if (state.isPaused) flags |= FLAGS.paused;
  if (isPlaneWrecked()) flags |= FLAGS.crashed;
  else if (state.fightFiring) flags |= FLAGS.firing;
  planeGroup.getWorldQuaternion(_quat);
  const update = packState(
    now,
    planeGroup.position,
    _quat,
    state.flightSpeedMultiplier || 0,
    flags
  );
  if (bots) update.b = bots;
  if (flown) {
    let up = 0;
    for (const {bot} of raiders.values()) if (!bot.crashedUntil) up++;
    update.w = packWaves(waves, up);
    update.e = flown;
  }
  if (tag.it) update.pt = Math.floor(myPoints);
  if (race.course && race.grid.includes(room.id)) {
    update.rg = myRace.gates;
    if (myRace.finish !== null) update.rf = myRace.finish;
  }
  send(update);
}

// --- FLYING TO A FRIEND ---

const _pos = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _side = new THREE.Vector3();

// Puts the plane just off a friend's wing, heading their way; or, when
// `gatherSlot >= 0`, fans runners out ahead of `it` in tag (`behind = false`)
// or fans police pursuers behind the fugitive in pursuit (`behind = true`)
function flyTo(peer, gatherSlot = -1, behind = false) {
  if (!peer.track.ready || !hooks.movePlane) return false;
  const now = state.isPaused
    ? performance.now()
    : (smoothNow ?? performance.now());
  const speed = peer.track.sample(now, _pos, _quat);
  _euler.setFromQuaternion(_quat, 'YXZ');
  const yaw = _euler.y;
  _side.set(Math.cos(yaw), 0, -Math.sin(yaw));
  const back = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const sideDist =
    gatherSlot >= 0
      ? (behind ? [-75, 75, 0] : [-80, 80, 0])[gatherSlot % 3]
      : 60;
  const backDist =
    gatherSlot >= 0
      ? behind
        ? gatherSlot % 3 === 2
          ? 340
          : 280
        : gatherSlot % 3 === 2
          ? -320
          : -260
      : 40;
  const x = _pos.x + _side.x * sideDist + back.x * backDist;
  const z = _pos.z + _side.z * sideDist + back.z * backDist;
  const latest = peer.track.latest;
  const parked = latest.flags & (FLAGS.ground | FLAGS.water);
  // A buggy is set down on the ground (or the water)
  const y =
    activePlaneType === 'buggy'
      ? surfaceAt(x, z, Infinity)
      : Math.max(_pos.y + (parked ? 150 : 15), getElevation(x, z) + 80);
  const levelSpeed = planeHandling().levelKts / (BASE_FLIGHT_SPEED * 60);
  hooks.movePlane(
    x,
    y,
    z,
    yaw,
    Math.min(getMaxFlightSpeedMult(), Math.max(speed, levelSpeed))
  );
  return true;
}

function gatherForTag() {
  if (!gatherToId || !room || tag.it !== gatherToId) {
    gatherToId = null;
    return;
  }
  const peer = peers.get(gatherToId);
  if (!peer?.track.ready) return;
  const nonIt = [room.id, ...peers.keys()]
    .filter((id) => id !== gatherToId)
    .sort();
  const slot = Math.max(0, nonIt.indexOf(room.id));
  if (flyTo(peer, slot, tag.mode !== 'tag')) gatherToId = null;
}

// --- MARKERS ---

const pendingMarkers = [];

// A friend's marker: over their plane when in view, at the screen's edge
// when they're out of view. Positioned in layoutMarkers() so nearby labels
// don't stack on top of each other or clip into the bottom throttle/combat bar.
function placeMarker(peer, dist) {
  const marker = peer.marker;
  if (!marker || state.isVRPresenting || (fight.active && peer.crashed)) {
    if (marker) marker.hidden = true;
    return;
  }
  const place = screenPlacement(_pos.x, _pos.y + 10, _pos.z);
  const h = window.innerHeight;
  const topSafe = 96;
  const bottomSafe = Math.max(topSafe + 40, h - (fight.active ? 156 : 104));
  const sy = THREE.MathUtils.clamp(place.sy, topSafe, bottomSafe);
  marker.hidden = false;
  marker.classList.toggle('offscreen', !place.onScreen);
  pendingMarkers.push({marker, sx: place.sx, sy, topSafe, bottomSafe});
  if (!place.onScreen) {
    marker.style.setProperty('--friend-angle', `${place.angle.toFixed(3)}rad`);
  }
  // The name sits centred, sliding to one side near the screen's edges so
  // it stays on screen
  const w = window.innerWidth;
  const along = THREE.MathUtils.clamp((place.sx - 80) / (w - 160), 0, 1);
  marker.style.setProperty('--friend-shift', `${(-100 * along).toFixed(0)}%`);
  const isPaused = !!(peer.track?.latest?.flags & FLAGS.paused);
  const distText = formatDistance(dist);
  const hpVal =
    fight.active && !peer.crashed ? hooks.getPeerHp?.(peer.id) : null;
  const hpPct = peer.site
    ? basePercent(waves.hp)
    : typeof hpVal === 'number'
      ? Math.max(0, Math.min(100, Math.round((hpVal / FIGHT.MAX_HP) * 100)))
      : -1;
  const key = `${peer.name}|${distText}|${tag.it === peer.id}|${tag.mode}|${isPaused}|${hpPct}`;
  if (key === peer.markerKey) return;
  peer.markerKey = key;
  peer.markerText.textContent =
    peer.hostile && !peer.ace ? distText : `${peer.name} · ${distText}`;
  if (tag.it === peer.id) {
    const it = document.createElement('span');
    it.className = 'friend-it';
    it.textContent =
      tag.mode === 'pursuit'
        ? t('wanted')
        : tag.mode === 'follow'
          ? t('leading')
          : t('it');
    peer.markerText.append(it);
  }
  if (isPaused) {
    const paused = document.createElement('span');
    paused.className = 'friend-paused';
    paused.textContent = t('paused');
    peer.markerText.append(paused);
  }
  if (hpPct >= 0) {
    const bar = document.createElement('span');
    bar.className = 'friend-hp';
    const fill = document.createElement('span');
    fill.className =
      hpPct <= 25
        ? 'friend-hp-fill low'
        : hpPct <= 55
          ? 'friend-hp-fill mid'
          : 'friend-hp-fill';
    fill.style.width = `${hpPct}%`;
    bar.append(fill);
    peer.markerText.append(bar);
  }
}

function layoutMarkers() {
  if (pendingMarkers.length === 0) return;
  pendingMarkers.sort((a, b) => a.sy - b.sy);
  const minDx = 116;
  const minDy = 22;
  for (let i = 1; i < pendingMarkers.length; i++) {
    const cur = pendingMarkers[i];
    for (let j = 0; j < i; j++) {
      const prev = pendingMarkers[j];
      if (Math.abs(cur.sx - prev.sx) < minDx && cur.sy - prev.sy < minDy) {
        cur.sy = Math.min(cur.bottomSafe, prev.sy + minDy);
      }
    }
  }
  // If pushed against bottomSafe, nudge earlier overlapping markers upward
  for (let i = pendingMarkers.length - 2; i >= 0; i--) {
    const cur = pendingMarkers[i];
    const next = pendingMarkers[i + 1];
    if (Math.abs(next.sx - cur.sx) < minDx && next.sy - cur.sy < minDy) {
      cur.sy = Math.max(cur.topSafe, next.sy - minDy);
    }
  }
  for (const m of pendingMarkers) {
    m.marker.style.transform = `translate(${m.sx.toFixed(1)}px, ${m.sy.toFixed(1)}px)`;
  }
  pendingMarkers.length = 0;
}

const _mapPos = new THREE.Vector3();
const _mapQuat = new THREE.Quaternion();
const mapFriends = [];

/**
 * Friends for the maps (minimap.js): [{x, y, z, yaw, color, name, it}],
 * where they're drawn now. Empty when flying solo.
 */
export function friendsOnMap() {
  mapFriends.length = 0;
  if (!room) return mapFriends;
  const now = state.isPaused
    ? performance.now()
    : (smoothNow ?? performance.now());
  for (const peer of peers.values()) {
    if (!peer.name || !peer.css) continue;
    if (peer.track.sample(now, _mapPos, _mapQuat) === null) continue;
    _euler.setFromQuaternion(_mapQuat, 'YXZ');
    mapFriends.push({
      x: _mapPos.x,
      y: _mapPos.y,
      z: _mapPos.z,
      yaw: _euler.y,
      color: peer.css,
      name: peer.name,
      it: tag.it === peer.id,
    });
  }
  return mapFriends;
}

/**
 * The race on (for tests and the maps): {course, plane, grid, goAt, gates,
 * finish} with this player's gates passed and finish time; null with none.
 */
export function raceNow() {
  if (!room || !race.course) return null;
  return {
    course: race.course,
    plane: race.plane,
    grid: race.grid,
    goAt: raceGoAt,
    gates: myRace.gates,
    finish: myRace.finish,
  };
}

/**
 * Follow the leader as this device sees it (for tests): {it, led, left,
 * rings, points} with points everyone's so far; null with no game on.
 */
export function followNow() {
  if (!room || !isFollowMode()) return null;
  return {
    it: tag.it,
    me: room.id,
    led: tag.led,
    left: timeLeft(),
    rings: ribbon.rings.length,
    points: currentPoints(),
  };
}

/**
 * The balloon battle on (for tests): {me, goAt, balloons, popped, trail}
 * with each taken balloon's owner and where it hangs; null with none.
 */
export function balloonsNow() {
  if (!balloonsOn()) return null;
  return {
    me: room.id,
    goAt: balloonGoAt,
    balloons: balloonList,
    popped: balloonGame.popped,
    trail: balloonTrail,
  };
}

/**
 * Whether a game (tag, race or fight) is on in this room. Warping is off while it is, since
 * it would skip the game (minimap.js); the game's own gathering still warps.
 */
export function inGameMode() {
  return (
    !!room && (!!tag.it || !!race.course || !!fight.active || !!balloonList)
  );
}
hooks.inGameMode = inGameMode;
hooks.inRoom = () => !!room;

// --- FIGHT FLIGHT BRIDGE (consumed by fight.js) ---

const _combatFwd = new THREE.Vector3();
const _combatTargets = [];

/** Current Fight Flight session info, or null if not active. */
export function getFightSession() {
  if (!room || !fight.active) return null;
  return {
    active: true,
    roomId: room.id,
    local: Boolean(room.local),
    mode: fight.mode,
    // In Waves everyone's on one side, and the landmark's with them
    team: waves ? HOME : null,
    landmark: waves ? landmarkTarget() : null,
    // Weapons only between Go and time up
    live: fightLive(),
    plane: fight.plane,
    name: myName(),
  };
}

const HOME = 'home';
const _landmark = {id: '~site', team: HOME, isLandmark: true};
function landmarkTarget() {
  Object.assign(_landmark, wavesBase, {
    vx: 0,
    vy: 0,
    vz: 0,
    r: WAVES.BASE_RADIUS,
    // Whether this device says what hits it
    mine: runsWaves(),
    share: waves.hp / WAVES.BASE_HP,
  });
  return _landmark;
}

/** Sends a combat event message ({t: 'hit'|'msl'|'flr', ...}) over the room relay. */
export function sendCombatMessage(msg) {
  if (!room || room.local) return;
  send(msg);
}

/** Looks up a player or bot display name by room id. */
export function getPeerName(id) {
  if (room && id === room.id) return myName();
  return peers.get(id)?.name || t('A friend');
}

/** Increments local kill counter shown in the top chip when this player scores a kill. */
export function recordFightKill(killerId) {
  if (!room || !fight.active || !killerId || isRaider(killerId)) return;
  fightKills[killerId] = (fightKills[killerId] || 0) + 1;
  renderTagChip();
}

/** Wrecks an owned bot for `durationMs` (triggers wreck pieces + overhead respawn). */
export function setBotCrashed(id, durationMs = FIGHT.BOT_RESPAWN_TIME * 1000) {
  const peer = peers.get(id);
  if (!peer) return false;
  const bot = ownBot(peer);
  if (!bot) return false;
  const now = performance.now();
  if (bot.crashedUntil && now < bot.crashedUntil) return false;
  bot.crashedUntil = now + durationMs;
  bot.firing = false;
  bot.fightEvade = false;
  if (peer.group?.visible && !peer.crashed && !peer.model?.isBuggy) {
    peer.group.updateMatrixWorld(true);
    triggerPeerCrash(peer.model, peer.group);
    peer.crashed = true;
    peer.model.visible = false;
  }
  return true;
}

/** Updates an owned bot's combat flags (tracer firing and missile evasion). */
export function setBotFightControl(id, {firing, evade}) {
  const peer = peers.get(id);
  if (!peer) return;
  const bot = ownBot(peer);
  if (!bot) return;
  if (typeof firing === 'boolean') bot.firing = firing;
  if (typeof evade === 'boolean') bot.fightEvade = evade;
}

/**
 * Active peers/bots for combat targeting and visuals this frame.
 * Returns a reused array of lightweight target descriptors.
 */
export function getCombatTargets() {
  _combatTargets.length = 0;
  if (!room || !fight.active) return _combatTargets;
  const rawNow = performance.now();
  const units = BASE_FLIGHT_SPEED * 60;
  for (const peer of peers.values()) {
    if (!peer.group?.visible || !peer.name) continue;
    const bot = ownBot(peer);
    let vx = 0;
    let vy = 0;
    let vz = 0;
    let fx = 0;
    let fy = 0;
    let fz = -1;
    let speed = 0;
    if (bot) {
      const f = forwardOf(bot.heading);
      const cp = Math.cos(bot.pitch);
      fx = f.x * cp;
      fy = Math.sin(bot.pitch);
      fz = f.z * cp;
      speed = bot.speed;
      vx = f.x * bot.speed;
      vy = bot.vs || 0;
      vz = f.z * bot.speed;
    } else if (peer.track.latest) {
      _combatFwd.set(0, 0, -1).applyQuaternion(peer.group.quaternion);
      fx = _combatFwd.x;
      fy = _combatFwd.y;
      fz = _combatFwd.z;
      speed = (peer.track.latest.speed || 0) * units;
      vx = fx * speed;
      vy = fy * speed;
      vz = fz * speed;
    }
    const pos = peer.group.position;
    _combatTargets.push({
      id: peer.id,
      name: peer.name,
      team: !waves ? null : peer.hostile ? 'raiders' : HOME,
      // A raider that only goes for the landmark: easier to shoot down, and
      // no missiles or flares
      raider: Boolean(peer.hostile && !peer.ace),
      frail: peer.hostile && !peer.ace ? WAVES.RAIDER_FRAIL : 1,
      isBot: Boolean(peer.isBot),
      isOwnedBot: Boolean(bot),
      x: pos.x,
      y: pos.y,
      z: pos.z,
      vx,
      vy,
      vz,
      fx,
      fy,
      fz,
      speed,
      crashed: Boolean(peer.crashed),
      away: isAway(peer, rawNow),
      firing: Boolean(peer.firing),
      group: peer.group,
      model: peer.model,
    });
  }
  return _combatTargets;
}

// --- EACH FRAME ---

/** Called once per frame while flying (not while paused). */
// Each friend's plane or buggy shown this frame, for knocking props over
// (breakables.js): fn(id, position, isBuggy)
export function forEachPeerVehicle(fn) {
  if (!room) return;
  for (const peer of peers.values()) {
    if (peer.group?.visible && !peer.crashed)
      fn(peer.id, peer.group.position, !!peer.model?.isBuggy);
  }
}

export function updateMultiplayer(delta) {
  const rawNow = performance.now();
  const strobeSec = rawNow * 0.001;
  if (state.airplaneModel?.policeStrobeMats) {
    stepPoliceStrobes(state.airplaneModel.policeStrobeMats, strobeSec);
  }
  renderBoard(rawNow);
  if (!room) return;
  if (isPursuitMode()) applyBoost();
  const dtMs = delta * 1000;
  if (smoothNow === null || Math.abs(rawNow - smoothNow) > 500) {
    smoothNow = rawNow;
  } else {
    smoothNow += dtMs + (rawNow - (smoothNow + dtMs)) * 0.02;
  }
  const now = smoothNow;
  // No autopilot or zen during tag, race or fight
  if (inGameMode()) {
    if (state.autopilotEnabled) hooks.toggleAutopilot?.(false);
    if (hooks.isZen?.()) hooks.setZen?.(false);
  }
  stepMyBots(delta, rawNow);
  stepRaiders(delta, rawNow);
  sendState(now);
  state.waggleRoll = waggleRoll(rawNow - waggleAt);
  for (const peer of peers.values()) {
    let speed = peer.group ? peer.track.sample(now, _pos, _quat) : null;
    // This player's own bots are drawn where they really are, not
    // RENDER_DELAY_MS behind like everyone else: a race is timed where
    // they are, so a bot drawn behind could beat a player who saw it trail
    const own = speed === null ? null : ownBot(peer);
    if (own) {
      _botEuler.set(own.pitch, own.heading, own.bank, 'YXZ');
      _quat.setFromEuler(_botEuler);
      _pos.set(own.x, own.y, own.z);
      speed = own.speed / (BASE_FLIGHT_SPEED * 60);
    }
    if (speed === null) {
      if (peer.marker) peer.marker.hidden = true;
      continue;
    }
    const g = peer.group;
    g.visible = true;
    g.position.copy(_pos);
    g.quaternion.copy(_quat);
    const flags = own ? peer.track.latest.flags : peer.track.sampledFlags;
    const isCrashed =
      !!(flags & FLAGS.crashed) ||
      Boolean(own && own.crashedUntil && rawNow < own.crashedUntil);
    if (isCrashed && !peer.crashed && !peer.model.isBuggy) {
      g.updateMatrixWorld(true);
      triggerPeerCrash(peer.model, g);
    }
    peer.crashed = isCrashed;
    peer.firing =
      !isCrashed && (own ? Boolean(own.firing) : !!(flags & FLAGS.firing));
    peer.model.visible = !isCrashed;
    const isPaused = isAway(peer, rawNow);

    // Fade to translucent ghost when paused
    const targetOpacity = isPaused ? 0.45 : 1.0;
    if (peer.opacity !== targetOpacity) {
      peer.opacity += THREE.MathUtils.clamp(
        targetOpacity - peer.opacity,
        -delta * 4,
        delta * 4
      );
      if (Math.abs(peer.opacity - targetOpacity) < 0.01) {
        peer.opacity = targetOpacity;
      }
      const trans = peer.opacity < 0.99;
      for (const mat of peer.materials || []) {
        mat.transparent = trans;
        mat.opacity = peer.opacity;
        mat.depthWrite = !trans || peer.opacity > 0.5;
      }
      peer.model.traverse((child) => {
        if (child.isMesh) child.castShadow = !trans;
      });
    }

    peer.model.rotation.z = waggleRoll(rawNow - peer.waggleAt);
    // Their prop coasts down and settles like the player's (prop-spin-logic.js)
    peer.propSpin ??= newPropSpin();
    const spinTarget =
      isPaused || isCrashed ? 0 : speed * BASE_FLIGHT_SPEED * 60 * 0.15;
    stepPropSpin(peer.propSpin, Math.min(PROP_SPIN.MAX, spinTarget), delta);
    for (const prop of peer.props)
      if (prop) prop.rotation.z = peer.propSpin.angle;
    if (peer.model.gearGroups) {
      const target = flags & FLAGS.gear ? 1 : 0;
      peer.gear += THREE.MathUtils.clamp(target - peer.gear, -delta, delta);
      setGearExtension(peer.model, 1 - Math.pow(1 - peer.gear, 3));
    }
    if (peer.model.isBuggy) {
      // A friend's buggy on the water hovers with its wheels folded flat
      peer.hoverFold = ChillFlightLogic.stepBuggyHoverFold(
        peer.hoverFold,
        !!(flags & FLAGS.water),
        delta
      );
      setBuggyHoverFold(peer.model, peer.hoverFold);
    }
    if (flags & FLAGS.smoke && !isPaused && !isCrashed) {
      g.updateMatrixWorld();
      trailSmoke(g, peer.smokeLast, speed, peer.smokeColor);
    } else {
      peer.smokeLast.valid = false;
    }
    if (peer.policeStrobeMats?.length) {
      stepPoliceStrobes(
        peer.policeStrobeMats,
        strobeSec + (peer.livery || 0) * 0.13
      );
    }
    const dist = getCameraWorldPosition().distanceTo(_pos);
    placeMarker(peer, dist);
  }
  placeSiteMarker();
  layoutMarkers();
  // In tag, whoever's it tags anyone in reach; in pursuit, any cop busts the
  // fugitive in reach (after the round's or handoff's grace window).
  const graceMs = isPursuitMode() ? PURSUIT_GRACE_MS : TAG_GRACE_MS;
  if (
    !state.isPaused &&
    !state.isCrashed &&
    rawNow - tagSince > graceMs &&
    rawNow < tagEndsAt
  ) {
    const tagTopKts =
      PLANE_HANDLING[tag.plane || activePlaneType]?.topKts ?? 280;
    const radius = tagRadiusFor(tagTopKts);
    if (isPursuitMode()) {
      if (tag.it !== room.id) {
        const itPos = findItPosition(rawNow);
        if (itPos && planeGroup.position.distanceTo(itPos) < radius) {
          sendTag(room.id, {mode: 'pursuit', bustedBy: room.id});
        }
      }
    } else if (tag.mode === 'tag' && tag.it === room.id) {
      const others = [];
      for (const peer of peers.values()) {
        if (peer.group?.visible)
          others.push({
            id: peer.id,
            pos: peer.group.position,
            paused: isAway(peer, rawNow) || !!peer.crashed,
          });
      }
      const target = tagTarget(planeGroup.position, others, radius);
      if (target) sendTag(target);
    }
  }
  botTags(rawNow);
  stepFollow(rawNow);
  scoreTag(rawNow);
  if (lineUpPending && !state.isIntroTransitionActive) lineUp();
  if (roadLineUpPending && !state.isIntroTransitionActive) pursuitLineUp();
  stepRace(rawNow);
  if (balloonLineUpPending && !state.isIntroTransitionActive) balloonLineUp();
  stepBalloons(rawNow, delta);
  if (fightLineUpPending && !state.isIntroTransitionActive) fightLineUp();
  stepFight(rawNow);
  if (gatherBotsPending && !state.isIntroTransitionActive) {
    gatherBotsPending = !gatherBots();
  }
  if (gatherToId && !state.isIntroTransitionActive) {
    gatherForTag();
  }
  if (arriveOnJoin && !state.isIntroTransitionActive) {
    for (const peer of peers.values()) {
      if (!peer.hostile && peer.track.ready && flyTo(peer, tag.it ? 0 : -1)) {
        arriveOnJoin = false;
        gatherToId = null;
        break;
      }
    }
  }
}

// --- THE PANEL ---

// Whether the Together tab is showing
function panelShown() {
  return !!state.isPaused && !!panel?.classList.contains('active');
}

// The room chip under the HUD: a dot per plane, and the code
function renderChip() {
  if (!roomChip) return;
  roomChip.hidden = !room;
  if (!room) return;
  // Getting back in after the connection dropped: dimmed, and says so
  const down = !room.local && !socket && !suspended;
  roomChip.classList.toggle('room-chip-down', down);
  roomChipCode.textContent = room.local
    ? ''
    : down
      ? t('Reconnecting')
      : room.code;
  const liveries = [myLivery()];
  for (const peer of peers.values()) {
    if (peer.name && !peer.hostile) liveries.push(peer.livery);
  }
  roomChipDots.replaceChildren(
    ...liveries.map((livery) => {
      const dot = document.createElement('span');
      dot.style.background = hexColor(livery);
      return dot;
    })
  );
  roomChip.setAttribute(
    'aria-label',
    room.local
      ? t('Flying with bots')
      : down
        ? t('Room {code}, reconnecting', {code: room.code})
        : t('Room {code}, {n} flying', {code: room.code, n: liveries.length})
  );
}

let renderedAt = 0;

function syncBotCountButtons(groupEl, count, disabled = false) {
  if (!groupEl) return;
  for (const btn of groupEl.querySelectorAll('[data-bots]')) {
    const active = Number(btn.dataset.bots) === count;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', String(active));
    btn.disabled = disabled;
  }
}

function renderPanel() {
  renderedAt = performance.now();
  if (waveBtn) waveBtn.hidden = !room;
  if (tabDot) tabDot.hidden = !room;
  renderChip();
  if (!panel) return;
  soloSection.hidden = !!room;
  roomSection.hidden = !room;
  inviteBtn.disabled = joinBtn.disabled = busy;
  if (botsBtn) botsBtn.disabled = busy;
  syncBotCountButtons(soloBotCount, localBotCount, busy);
  if (!room) return;
  if (botsInput) botsInput.checked = Boolean(botsWanted) || botsInRoom();
  syncBotCountButtons(roomBotCount, botsWanted || localBotCount);
  // A flight with bots has no code yet: Invite friends makes one
  roomCodeText.hidden = !!room.local;
  roomCodeText.textContent = room.code || '';
  if (roomLabel)
    roomLabel.textContent = room.local ? t('Flying with bots') : t('Room');
  shareBtn.textContent = room.local ? t('Invite friends') : t('Share link');
  shareBtn.disabled = busy;
  if (botsRow) botsRow.hidden = !!room.local;
  const gameOn = !!tag.it || !!race.course || !!fight.active || !!balloonList;
  // The games always sit under the list (greyed out until there's someone
  // to play with, so the tab isn't half empty while you wait for friends);
  // in one, a single Stop button takes the tiles' place
  const canPlay = peers.size > 0;
  if (gamesBlock) gamesBlock.hidden = false;
  if (gamesPicker) gamesPicker.hidden = gameOn;
  // Nobody to play with alone, or while the connection is down
  const offline = !socket && !room.local;
  for (const btn of [
    gameTagBtn,
    gamePursuitBtn,
    gameRaceBtn,
    gameFightBtn,
    gameWavesBtn,
    gameBalloonsBtn,
    gameFollowBtn,
  ]) {
    if (btn) btn.disabled = offline || !canPlay;
  }
  if (tagBtn) {
    tagBtn.hidden = !gameOn;
    tagBtn.textContent =
      tag.mode === 'pursuit' && tag.it
        ? t('Stop pursuit')
        : tag.mode === 'follow' && tag.it
          ? t('Stop follow the leader')
          : tag.it
            ? t('Stop tag')
            : fight.active
              ? fight.mode === 'waves'
                ? t('Stop waves')
                : t('Stop dogfight')
              : balloonList
                ? t('Stop balloons')
                : t('Stop race');
  }
  if (localBotsRow) localBotsRow.hidden = !room.local;
  // In a game, live points or race places; after one, how it ended
  const raceRows = raceListing();
  const balloonRows = !!balloonList || !!balloonGame.results;
  const showPoints =
    !raceRows &&
    (balloonRows || !!tag.it || Object.keys(tag.points).length > 0);
  const live = balloonRows
    ? balloonPoints()
    : tag.it
      ? currentPoints()
      : tag.points;
  const row = ({name, note, livery, peer, points}) => {
    const el = document.createElement('div');
    el.className = 'fly-player';
    el.dataset.playerKey = peer ? String(peer.id) : String(room.id);
    const dot = document.createElement('span');
    dot.className = 'fly-player-dot';
    dot.style.background = hexColor(livery);
    // The name, with "it, paused" in small grey under it, so a narrow
    // phone row still has room for the whole name
    const text = document.createElement('span');
    text.className = 'fly-player-text';
    const label = document.createElement('span');
    label.className = 'fly-player-name';
    label.textContent = name;
    text.append(label);
    if (note) {
      const noteEl = document.createElement('span');
      noteEl.className = 'fly-player-note';
      noteEl.textContent = note;
      text.append(noteEl);
    }
    el.append(dot, text);
    if (showPoints || raceRows) {
      const score = document.createElement('span');
      score.className = 'fly-player-time';
      score.textContent = raceRows ? points : t('{n} pts', {n: points});
      el.append(score);
    }
    // Your own row gets an invisible stand-in for Fly to, so every score
    // lines up in one column
    if (!peer && !gameOn && (showPoints || raceRows)) {
      const spacer = document.createElement('span');
      spacer.className = 'fly-btn fly-btn-icon fly-btn-spacer';
      spacer.setAttribute('aria-hidden', 'true');
      el.append(spacer);
    }
    if (peer && !gameOn) {
      const btn = document.createElement('button');
      btn.className = 'fly-btn fly-btn-icon';
      btn.innerHTML = PLANE_ICON;
      btn.title = t('Fly to');
      btn.setAttribute('aria-label', t('Fly to {name}', {name}));
      btn.disabled = !peer.track.ready;
      btn.addEventListener('click', () => {
        if (flyTo(peer)) closePanel();
      });
      el.append(btn);
    }
    return el;
  };
  // The small grey words under a name: "you, it" or "it, paused". You're
  // always paused while this menu shows, so your row doesn't say it
  const noteOf = (id, p) =>
    [
      !p && t('you'),
      tag.it === id &&
        (tag.mode === 'pursuit'
          ? t('wanted')
          : tag.mode === 'follow'
            ? t('leading')
            : t('it')),
      p?.track?.latest?.flags & FLAGS.paused && t('paused'),
    ]
      .filter(Boolean)
      .join(t(', '));
  // Out of tag games you're your own row at the top, with your name to tap
  // and change; in one, the list is sorted by points, you included
  selfRow.hidden = showPoints || !!raceRows;
  selfDot.style.background = hexColor(myLivery());
  if (document.activeElement !== selfName) selfName.value = myName();
  selfName.placeholder = defaultCallsign;
  selfNote.textContent = noteOf(room.id, null);
  const entries = showPoints
    ? [
        {
          name: myName(),
          note: noteOf(room.id, null),
          livery: myLivery(),
          peer: null,
          points: live[room.id] || 0,
        },
      ]
    : [];
  for (const peer of peers.values()) {
    if (peer.name && !peer.hostile) {
      entries.push({
        name: peer.name,
        note: noteOf(peer.id, peer),
        livery: peer.livery,
        peer,
        points: live[peer.id] || 0,
      });
    }
  }
  if (showPoints) entries.sort((a, b) => b.points - a.points);
  const canFlip =
    panelShown() &&
    typeof window !== 'undefined' &&
    !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const firstTops = new Map();
  if (canFlip) {
    for (const child of playersList.children) {
      const key = child.dataset?.playerKey;
      if (key) firstTops.set(key, child.getBoundingClientRect().top);
    }
  }
  playersList.replaceChildren(...(raceRows || entries).map(row));
  if (firstTops.size > 1) {
    const moved = [];
    for (const child of playersList.children) {
      const key = child.dataset?.playerKey;
      const prevTop = key ? firstTops.get(key) : undefined;
      if (prevTop === undefined) continue;
      const dy = prevTop - child.getBoundingClientRect().top;
      if (Math.abs(dy) >= 2) {
        child.style.transition = 'none';
        child.style.transform = `translateY(${dy.toFixed(1)}px)`;
        moved.push(child);
      }
    }
    if (moved.length) {
      // Force layout before playing the spring-like FLIP transition
      void playersList.offsetHeight;
      for (const child of moved) {
        child.style.transition =
          'transform 280ms cubic-bezier(0.32, 0.72, 0, 1)';
        child.style.transform = '';
      }
    }
  }
}

// The room list in a race, or after one: everyone in finishing order,
// with their time (or how far they got), then anyone who wasn't racing.
// Null with no race to show.
function raceListing() {
  if (!room || (!race.course && !race.results)) return null;
  const list = race.course
    ? racers()
    : Object.entries(race.results).map(([id, r]) => ({id, ...r}));
  const gates = race.course?.gates.length ?? RACE_GATES;
  const rows = [];
  const seen = new Set();
  const look = (id) =>
    id === room.id
      ? {name: myName(), livery: myLivery(), peer: null}
      : peers.has(id)
        ? {
            name: peers.get(id).name,
            livery: peers.get(id).livery,
            peer: peers.get(id),
          }
        : null;
  raceStandings(list).forEach((r, i) => {
    const who = look(r.id);
    if (!who?.name) return;
    seen.add(r.id);
    const finished = r.finish !== null;
    rows.push({
      ...who,
      note: [who.peer ? '' : t('you'), finished ? placeText(i + 1) : '']
        .filter(Boolean)
        .join(t(', ')),
      points: finished
        ? formatRaceTime(r.finish)
        : `${Math.min(r.gates, gates - 1)}/${gates - 1}`,
    });
  });
  for (const id of [room.id, ...peers.keys()]) {
    const who = look(id);
    if (seen.has(id) || !who?.name) continue;
    rows.push({
      ...who,
      note: who.peer ? t('watching') : t('you, watching'),
      points: '',
    });
  }
  return rows;
}

// The Together tab coming into view
function openPanel() {
  try {
    nameInput.value = localStorage.getItem(NAME_KEY) || '';
  } catch {
    nameInput.value = '';
  }
  nameInput.placeholder = defaultCallsign;
  if (!busy) setStatus(linkNote());
  renderPanel();
}

// Pauses onto the Together tab (from the room chip)
function showPanel() {
  if (!state.isPaused) hooks.togglePause?.();
  tabBtn.click();
}

// Back to flying
function closePanel() {
  if (state.isPaused) hooks.togglePause?.();
}

if (RELAY && tabBtn && panel) {
  tabBtn.hidden = false;
  openPanel();
  // After game-ui.js's own listener has switched the panel over
  tabBtn.addEventListener('click', openPanel);
  roomChip?.addEventListener('click', (e) => {
    e.stopPropagation();
    showPanel();
  });
  // Typing a name or code mustn't fly the plane (or toggle the smoke), while
  // Escape blurs the field and bubbles to the unified Back stack.
  for (const input of [nameInput, selfName, codeInput]) {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        input.blur();
        return;
      }
      e.stopPropagation();
      if (e.key === 'Enter') input.blur();
    });
    input.addEventListener('keyup', (e) => e.stopPropagation());
  }
  for (const input of [nameInput, selfName]) {
    input.addEventListener('change', () => {
      try {
        localStorage.setItem(NAME_KEY, cleanName(input.value));
      } catch {
        /* not saved */
      }
      if (room) sendHello();
      renderPanel();
    });
  }
  codeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinBtn.click();
  });
  inviteBtn.addEventListener('click', async () => {
    await invite();
    if (room) share();
  });
  joinBtn.addEventListener('click', () => {
    const code = parseRoomCode(codeInput.value);
    if (!code) {
      setStatus(t('A code is 4 letters and numbers'));
      notificationHaptic('ERROR');
      return;
    }
    join(code);
  });
  shareBtn.addEventListener('click', async () => {
    if (room?.local) await invite();
    if (room && !room.local) share();
  });
  botsInput?.addEventListener('change', () => {
    if (room) setBotsWanted(botsInput.checked);
  });
  for (const group of [soloBotCount, roomBotCount]) {
    group?.addEventListener('click', (e) => {
      const btn = e.target.closest?.('[data-bots]');
      if (btn && !btn.disabled) setLocalBotCount(btn.dataset.bots);
    });
  }
  // A flight of your own, with bots in the other seats, on this device
  // alone (Invite friends opens it up)
  botsBtn?.addEventListener('click', () => {
    // Stay in the menu: the room view shows who's flying, and the games
    flyWithBots();
  });
  // In a game, Stop ends it
  tagBtn?.addEventListener('click', () => {
    if (!room) return;
    if (tag.it) sendTag(null);
    else if (race.course) endRace();
    else if (fight.active) stopFight();
    else if (balloonList) endBalloons();
    renderPanel();
  });
  gameTagBtn?.addEventListener('click', () => {
    if (!room) return;
    // Whoever starts the game is it
    sendTag(room.id, {mode: 'tag'});
    closePanel();
  });
  gamePursuitBtn?.addEventListener('click', () => {
    if (!room) return;
    startPursuit();
    closePanel();
  });
  gameRaceBtn?.addEventListener('click', () => {
    if (!room) return;
    startRace();
    if (race.course) closePanel();
    else renderPanel();
  });
  gameFightBtn?.addEventListener('click', () => {
    if (!room) return;
    startFight();
    closePanel();
  });
  gameWavesBtn?.addEventListener('click', () => {
    if (!room) return;
    startFight('waves');
    closePanel();
  });
  gameBalloonsBtn?.addEventListener('click', () => {
    if (!room) return;
    startBalloons();
    closePanel();
  });
  gameFollowBtn?.addEventListener('click', () => {
    if (!room) return;
    // Whoever starts the game leads first
    sendTag(room.id, {mode: 'follow'});
    closePanel();
  });
  inputManager.onWave = wave;
  waveBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    wave();
  });
  leaveBtn.addEventListener('click', () => {
    leaveRoom();
    toast(t('Left the flight'));
  });

  // Away from the game a while: drop the connection, and come back on return
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenTimer = setTimeout(suspend, HIDDEN_DISCONNECT_MS);
    } else {
      clearTimeout(hiddenTimer);
      // Unless paused long enough to stay away (flying on reconnects)
      if (
        !pausedSince ||
        performance.now() - pausedSince <= PAUSED_DISCONNECT_MS
      ) {
        resume();
      }
    }
  });

  // The connection going and coming back (a subway, a flight): drop the
  // socket straight away rather than wait for it to time out, and get back
  // in as soon as there's a connection again
  window.addEventListener('offline', () => {
    if (socket) dropSocket();
  });
  window.addEventListener('online', () => {
    if (!room || socket || suspended) return;
    reconnectTry = 0;
    clearTimeout(reconnectTimer);
    setStatus(linkNote());
    rejoin();
  });

  // An invite link: join that room (the link's seed already chose its world)
  const linkCode = parseRoomCode(ChillFlightLogic.ROOM_PARAM);
  if (linkCode) {
    join(linkCode, true).then(() => {
      if (!room || fight.active) return;
      if (ChillFlightLogic.START_FIGHT) startFight();
      else if (ChillFlightLogic.START_WAVES) startFight('waves');
    });
  } else if (ChillFlightLogic.START_FIGHT) {
    flyWithBots();
    startFight();
  } else if (ChillFlightLogic.START_WAVES) {
    flyWithBots();
    startFight('waves');
  } else if (ChillFlightLogic.START_BALLOONS) {
    flyWithBots();
    startBalloons();
  }

  listenForAppLinks();
}

// The phone apps: a chillflight.app link opens the app (Android App Links,
// iOS Universal Links) rather than the web page, but the app always loads its
// own page, so ?room= never reaches ChillFlightLogic. The link comes here
// instead: at launch (getLaunchUrl) or while running (appUrlOpen).
const LAUNCH_LINK_KEY = 'chill-flight-launch-link';

function listenForAppLinks() {
  const App =
    typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform()
      ? Capacitor.Plugins?.App
      : null;
  if (!App) return;
  App.addListener('appUrlOpen', ({url}) => openAppLink(url));
  App.getLaunchUrl()
    .then((launch) => {
      if (!launch?.url) return;
      // The launch link stays the same after a reload into the friend's
      // world (and any later reload), so it's only followed once
      let seen = null;
      try {
        seen = sessionStorage.getItem(LAUNCH_LINK_KEY);
        sessionStorage.setItem(LAUNCH_LINK_KEY, launch.url);
      } catch {
        // No storage: a reload may follow the link again, which is harmless
      }
      if (seen !== launch.url) openAppLink(launch.url);
    })
    .catch(() => {});
}

// Into the link's room, leaving the one you're in. Joining a different world
// reloads into it (join).
function openAppLink(url) {
  const code = roomFromLink(url);
  if (!code || room?.code === code) return;
  log.info(`[Fly together] Opened by an invite link to ${code}`);
  if (room) leaveRoom();
  join(code, true);
}
