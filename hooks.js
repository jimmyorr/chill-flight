// --- LATE-BOUND HOOKS ---
// Lets a module call into one that loads after it, without an import cycle.
// The later module assigns its implementation here when it loads; callers
// check for it before use, e.g. `hooks.fullscreenMap?.isOpen()`.
export const hooks = {
  togglePause: null, // game-state.js
  enterVR: null, // vr-manager.js
  openVRPauseMenu: null, // vr-manager.js
  closeVRPauseMenu: null, // vr-manager.js
  pollVRVirtualControls: null, // vr-manager.js: (delta, controllers) => object
  resetSteering: null, // game-ui.js
  resetManeuvers: null, // game-loop.js: clears barrel roll, rollExit, loop, and Immelmann state
  onTrackChange: null, // game-audio-integration.js: (trackName) => void
  onAudioUnlocked: null, // sfx.js: called when media autoplay succeeds on load
  fullscreenMap: null, // minimap.js: {open, close, toggle, isOpen, syncUrlParams}
  vrMap: null, // minimap.js: in-VR 3D world map controller
  minimap: null, // minimap.js: {toggle, isVisible}
  warmMap: null, // minimap.js: (immediate?) => void, pre-renders map tiles around plane
  beforeRender: null, // terrain-chunks.js: (camera) => void, trims prop tiles to its view
  clearFarTerrain: null, // far-terrain.js: drops the distant terrain ring
  perfTest: null, // perf-test.js: {drawAgain, endFrame} in ?perf=test, {oldWay} in ?perf=fly
  onChunkDispose: null, // breakables.js: (group) => void, clears chunk refs on chunk eviction
  syncGrassPreset: null, // grass.js: disposes tall grass mesh when low preset or VR clears chunks
  onResume: null, // zen.js: called when flight starts or the game unpauses
  onJobProgress: null, // journal-screen.js: called by jobs.js when progress changes
  onStarTaken: null, // fight.js: (id) mends and shields whoever took the star
  movePlane: null, // minimap.js: (x, y, z, yaw?, speed?) moves the plane there
  golfIsland: null, // golf.js: from the ferry to the golf island's first tee
  leaveRide: null, // ride.js: off the train, ferry or skis, if you're on one
  rideCamera: null, // ride.js: (delta) => whether you're on a ride
  rideControls: null, // ride.js: ({swap, act, turn}) => void, a headset's buttons aboard
  boardOffer: null, // ride.js: gets on what's offered, if anything
  vrActivities: null, // activities.js: () => [{id, name, picture, go}] for the VR menu
  isRideFading: null, // ride.js: () => whether you're getting on or off
  parkBuggy: null, // buggy.js: sets the buggy down where it is, stopped
  trackAssist: null, // race-track.js: (car, input, out) => Racing help result on a nearby track
  trackBarrier: null, // race-track.js: (x, z, y, fx, fz, out) => solid track barrier hit for buggy
  syncSmokeUI: null, // game-ui.js: updates the smoke button when forced on/off
  inGameMode: null, // multiplayer.js: () => whether a pursuit, race or fight is on
  inRoom: null, // multiplayer.js: () => whether you're flying together (friends or bots)
  onFightChange: null, // fight.js: (fightState) => void
  onCombatMessage: null, // fight.js: (msg) => void
  getPeerHp: null, // fight.js: (id) => number | null
  toggleAutopilot: null, // game-ui.js: (on?) => void
  setZen: null, // zen.js: (on) => void
  isZen: null, // zen.js: () => whether zen is on
  checkDiveCrash: null, // crash.js: (pitch, kts, verticalVelocity) => boolean
  onBackground: null, // analytics.js: called when mobile app is backgrounded
  onForeground: null, // analytics.js: called when mobile app comes back
  navigateBack: null, // ui-a11y.js: ({source}) => 'handled' | 'exit' | false
  onSheetDismiss: null, // haptics.js: called when a bottom sheet dismisses by drag/flick
  onSheetSnap: null, // haptics.js: called when a dragged bottom sheet snaps back open
  // Background CPU prep steps started at 25% terrain load without touching scene
  earlyWarmUps: [],
  // Loading screen warm-up steps (game-ui.js): each async (at, early) => undo
  // or null. They run twice, `early` while the terrain still loads (nothing may
  // be drawn then) and then for good; what an early one set out stays out until
  // the end. Each sets out something that only appears later in flight (road
  // cars, other planes, the lens flare) by the plane (at, a Vector3) for one
  // drawn frame, so its shaders compile on the loading screen, not mid-flight
  warmUps: [],
};
