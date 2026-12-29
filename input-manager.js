import {renderer} from './sky.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {hooks} from './hooks.js';
import {state} from './state.js';
import {
  STICK_DEADZONE,
  createStickFlickTracker,
  createVRButtonTracker,
  extractXRControllers,
  readCombinedThumbstick,
  readStandardStick,
  readXRTriggers,
  scaleThumbstickAxis,
} from './vr-controls-logic.js';

export class InputManager {
  constructor() {
    this.state = {
      keys: {
        ArrowUp: false,
        ArrowDown: false,
        ArrowLeft: false,
        ArrowRight: false,
        Shift: false,
        Plus: false,
        Minus: false,
        Q: false,
        E: false,
      },
      doubleTap: {
        ArrowUp: false,
        ArrowDown: false,
        ArrowLeft: false,
        ArrowRight: false,
      },
      tripleTap: {
        ArrowUp: false,
        ArrowDown: false,
        ArrowLeft: false,
        ArrowRight: false,
      },
      keyPressStartTime: {
        ArrowLeft: 0,
        ArrowRight: 0,
        ArrowUp: 0,
        ArrowDown: 0,
      },
      mouse: {
        x: 0,
        y: 0,
        controlActive: false,
      },
      joystick: {
        active: false,
        startX: 0,
        startY: 0,
        touchId: null,
      },
      freeCam: {
        dragging: false,
        deltaX: 0,
        deltaY: 0,
      },
      // In the cinematic camera the mouse drags the shot around instead of
      // steering (game-loop.js); pixels moved since last read
      cinematicDrag: {
        dragging: false,
        deltaX: 0,
        deltaY: 0,
      },
      touch: {
        steeringId: null,
      },
      // How far two fingers (or a trackpad) have pinched since the camera
      // last read it (game-loop.js): their distance apart now over before,
      // above 1 spreading them to zoom in
      pinch: 1,
      gyro: {
        active: false,
      },
      gamepad: {
        x: 0,
        y: 0,
        steeringActive: false,
        throttlingUp: false,
        throttlingDown: false,
        gripTurn: 0,
        gripRoll: 0,
      },
      combat: {
        mgKey: false,
        mgMouse: false,
        mgGamepad: false,
        mgTouch: false,
        missilePressed: false,
        flarePressed: false,
      },
      controlScheme: ChillFlightLogic.resolveControlScheme(
        localStorage.getItem('chill_flight_control_scheme'),
        typeof navigator !== 'undefined' ? navigator.userAgent : ''
      ),
      isPaused: false, // Updated every frame from game.js
      isFreeCamera: false, // Updated every frame from game.js
      isCinematic: false, // Updated every frame from game-loop.js
    };

    // Performance optimization: Pre-allocated steering result object returned by getSteering().
    // Returning this cached instance 60 times/sec avoids per-frame heap allocation and GC churn.
    this._steeringResult = {
      x: 0,
      y: 0,
      active: false,
    };

    // Internal timing for double-taps
    this._lastKeyUpTime = {
      ArrowLeft: 0,
      ArrowRight: 0,
      ArrowUp: 0,
      ArrowDown: 0,
    };
    this._lastArrowTap = {
      ArrowLeft: 0,
      ArrowRight: 0,
      ArrowUp: 0,
      ArrowDown: 0,
    };
    this._tapCount = {
      ArrowLeft: 0,
      ArrowRight: 0,
      ArrowUp: 0,
      ArrowDown: 0,
    };
    this.DOUBLE_TAP_MS = 400;
    // The joystick's throw, centre to rim (px): 70 (was 50) so a hard turn
    // takes more thumb travel and small moves are finer. ?stickRadius=50
    // brings back the old size. The ring drawn round it matches (style.css
    // sizes it for 70; other sizes set it on first touch)
    this.JOYSTICK_MAX_RADIUS = ChillFlightLogic.STICK_RADIUS_PARAM ?? 70;
    // Full stick reads 0.72 (the buggy's steering expects that). A plane
    // undoes it and uses joystickResponse (flight-physics-logic.js): gentle
    // in the middle, the keyboard's 75° of bank at the rim, the first ~10 px
    // dead (at the 70 px throw). With ?fullStick=0, stickResponse (game-loop.js) caps it at half
    // deflection: 37° of bank and 22° of pitch
    this.JOYSTICK_SENSITIVITY = 0.7167;
    this._windowJustFocused = false;
    this._isVRHeadset =
      typeof navigator !== 'undefined' &&
      ChillFlightLogic.isVRHeadsetUserAgent(navigator.userAgent);

    // Mobile gesture tracking (for on-screen swipe/double-tap zones)
    this._activeGestures = {}; // Maps touch.identifier -> action
    this._lastFreeCamTouchX = 0;
    this._lastFreeCamTouchY = 0;
    this._isTouchFreeCamDrag = false;
    // Touches on the view (not the UI): identifier -> {time, action}, the
    // zone it tapped
    this._viewTouches = {};
    // Two fingers coming down together pinch to zoom instead of steering or
    // tapping: {ids, distance} while they do. Fingers left down after it
    // do nothing until they lift (pinchDone)
    this._pinch = null;
    this._pinchDone = false;
    this.PINCH_START_MS = 250;

    // Gamepad and WebXR controller state latches
    this._gamepadPauseLatched = false;
    this._lastGamepadButtons = [];
    this._stickFlickTracker = createStickFlickTracker();
    this._stickFlickActive = false;
    this._virtualStickActive = false;
    this._gamepadDpadVertical = false;
    this._vrButtons = createVRButtonTracker();

    // Callbacks for high-level actions (hooked by game.js)
    this.onCameraToggle = null;
    this.onAutopilotToggle = null;
    this.onHeadlightToggle = null;
    this.onSmokeToggle = null;
    this.onPlaneToggle = null;
    this.onDebugToggle = null;
    this.onRainbowToggle = null;
    this.onShootingStarToggle = null;
    this.onWeatherToggle = null;
    this.onTimeToggle = null; // Time of day picker (game-ui.js)
    this.onPauseToggle = null;
    this.onMusicToggle = null;
    this.onZenToggle = null;
    this.onWave = null; // wing waggle (multiplayer.js)
    this.onCenterDoubleTap = null;
    this._lastCenterTap = 0;
    this.onThrottleChange = null; // function(deltaThrottle)
    this.onKeyRelease = null; // function(action, heldTime)
    this.onMenuToggle = null;
    this.onTripleTap = null; // function(action)

    this.initListeners();
  }

  initListeners() {
    window.addEventListener('keydown', this.handleKeyDown.bind(this));
    window.addEventListener('keyup', this.handleKeyUp.bind(this));
    window.addEventListener('blur', this.handleBlur.bind(this));
    window.addEventListener('focus', this.handleFocus.bind(this));

    // Mouse
    window.addEventListener('mousedown', this.handleMouseDown.bind(this));
    window.addEventListener('mouseup', this.handleMouseUp.bind(this));
    window.addEventListener('mousemove', this.handleMouseMove.bind(this));
    window.addEventListener('contextmenu', (e) => {
      if (
        e.target.tagName !== 'INPUT' ||
        e.target.type === 'range' ||
        e.target.type === 'checkbox'
      ) {
        e.preventDefault();
      }
    });

    // Touch (bind to document so iOS WebKit reliably delivers events inside iframes)
    document.addEventListener('touchstart', this.handleTouchStart.bind(this), {
      passive: false,
    });
    document.addEventListener('touchmove', this.handleTouchMove.bind(this), {
      passive: false,
    });
    document.addEventListener('touchend', this.handleTouchEnd.bind(this));
    document.addEventListener('touchcancel', this.handleTouchEnd.bind(this));

    // A trackpad pinch: a ctrl-wheel in most browsers (the plain wheel is
    // the throttle, game-state.js), gesture events in Safari. Kept from
    // zooming the page.
    window.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        if (this.state.isPaused || this.state.isFreeCamera) {
          return;
        }
        this.state.pinch *= Math.exp(
          -Math.max(-50, Math.min(50, e.deltaY)) * 0.006
        );
      },
      {passive: false}
    );
    let gestureScale = 1;
    window.addEventListener('gesturestart', (e) => {
      e.preventDefault();
      gestureScale = 1;
    });
    window.addEventListener('gesturechange', (e) => {
      e.preventDefault();
      if (this.state.isPaused || this.state.isFreeCamera) {
        return;
      }
      if (e.scale > 0) this.state.pinch *= e.scale / gestureScale;
      gestureScale = e.scale;
    });
  }

  // Lets go of the steering touch or joystick (for a pinch)
  releaseTouchSteering() {
    this.state.joystick.active = false;
    this.state.joystick.touchId = null;
    this.state.touch.steeringId = null;
    this.resetMouseSteering();
    const joystickBase = document.getElementById('virtual-joystick-base');
    if (joystickBase) {
      joystickBase.classList.remove('joystick-visible');
      joystickBase.classList.add('joystick-hidden');
    }
    const stick = document.getElementById('virtual-joystick-stick');
    if (stick) stick.style.transform = 'translate(-50%, -50%)';
  }

  // iOS can take a touch for a system swipe (Notification or Control Centre
  // from the top edge, the home bar) without sending touchend or
  // touchcancel. The joystick then stays drawn and held by a finger that is
  // gone, and new touches can't take it, so let go of it when its finger is
  // no longer on the screen.
  releaseLostJoystick(e) {
    if (!this.state.joystick.active) return;
    const id = this.state.joystick.touchId;
    for (let i = 0; i < e.touches.length; i++) {
      if (e.touches[i].identifier === id) return;
    }
    this.releaseTouchSteering();
  }

  releaseLostTouch(e) {
    if (this.state.touch.steeringId === null) return;
    const id = this.state.touch.steeringId;
    for (let i = 0; i < e.touches.length; i++) {
      if (e.touches[i].identifier === id) return;
    }
    this.releaseTouchSteering();
  }

  // Starts a pinch if this touch came down with another on the view: undoes
  // the other's tap (so pinching twice isn't a double tap) and the steering
  startPinch(touch, now) {
    const other = Object.keys(this._viewTouches).find(
      (id) =>
        Number(id) !== touch.identifier &&
        now - this._viewTouches[id].time < this.PINCH_START_MS
    );
    if (other === undefined) return false;
    const otherAction = this._viewTouches[other].action;
    if (otherAction) {
      this._tapCount[otherAction] = 0;
      this._lastArrowTap[otherAction] = 0;
    } else {
      this._lastCenterTap = 0;
    }
    const gesture = this._activeGestures[other];
    if (gesture) {
      this.state.doubleTap[gesture] = false;
      this.state.tripleTap[gesture] = false;
      this.state.keys[gesture] = false;
      delete this._activeGestures[other];
    }
    this.releaseTouchSteering();
    this._pinch = {ids: [Number(other), touch.identifier], distance: 0};
    return true;
  }

  resetMouseSteering() {
    this.state.mouse.controlActive = false;
    this.state.mouse.x = 0;
    this.state.mouse.y = 0;
  }

  isFlightKeyPressed() {
    return !!(
      this.state.keys.ArrowLeft ||
      this.state.keys.ArrowRight ||
      this.state.keys.ArrowUp ||
      this.state.keys.ArrowDown
    );
  }

  isThrottlingUp() {
    return !!(
      (this.state.keys.Shift &&
        (this.state.keys.ArrowUp || this.state.keys.KeyW)) ||
      this.state.gamepad.throttlingUp
    );
  }

  handleKeyDown(e) {
    // 1. Loading / Splash screen override: pressing Enter / Space clicks begin button
    const overlay = document.getElementById('loading-overlay');
    if (
      overlay &&
      overlay.style.display !== 'none' &&
      overlay.style.pointerEvents !== 'none'
    ) {
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const btnContainer = document.getElementById('splash-btn-container');
        const beginBtn = document.getElementById('begin-btn');
        if (
          beginBtn &&
          btnContainer &&
          btnContainer.style.visibility === 'visible'
        ) {
          beginBtn.click();
          e.preventDefault();
          return;
        }
      }
      return;
    }

    // 2. Escape steps back through the unified LIFO navigation stack
    if (e.key === 'Escape') {
      if (hooks.navigateBack) {
        if (hooks.navigateBack({source: 'escape'})) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
        return;
      }
      if (this.onPauseToggle) {
        this.onPauseToggle();
        return;
      }
    }

    if (this.state.isPaused) return;

    // Block flight controls if mobile action menu is expanded
    const menuContainer = document.getElementById('mobile-action-menu');
    if (menuContainer && menuContainer.classList.contains('expanded')) return;

    // Ignore flight keys if typing into an input field
    if (
      document.activeElement &&
      document.activeElement.tagName === 'INPUT' &&
      document.activeElement.type !== 'checkbox'
    ) {
      return;
    }

    const key = e.key.toLowerCase();

    // Specific Action Hotkeys
    if (key === 's' && e.shiftKey && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      if (this.onShootingStarToggle) this.onShootingStarToggle();
      return;
    }
    if (key === 'u' && e.shiftKey && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      if (this.onRainbowToggle) this.onRainbowToggle();
      return;
    }
    if (key === 'c' && !e.metaKey && !e.ctrlKey) {
      if (this.onCameraToggle) this.onCameraToggle();
      return;
    }
    if (key === 'a' && e.shiftKey) {
      e.preventDefault();
      if (this.onAutopilotToggle) this.onAutopilotToggle();
      return;
    }
    if (
      (e.key === 'l' || e.key === 'L') &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      if (this.onHeadlightToggle) this.onHeadlightToggle();
      return;
    }
    if (
      (e.key === 'd' || e.key === 'D') &&
      e.shiftKey &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      if (this.onDebugToggle) this.onDebugToggle();
      return;
    }
    if (key === 'x' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (this.onSmokeToggle) this.onSmokeToggle();
      return;
    }
    if (key === 'h' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (this.onWave) this.onWave();
      return;
    }
    if (key === 'g') {
      if (this.onWeatherToggle) this.onWeatherToggle();
      return;
    }
    if (key === 't' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (this.onTimeToggle) this.onTimeToggle();
      return;
    }
    if (key === 'z' && !e.metaKey && !e.ctrlKey) {
      if (this.onZenToggle) this.onZenToggle();
    }
    if (key === 'p') {
      if (this.onMusicToggle) this.onMusicToggle();
      return;
    }
    if (key === 'v') {
      if (this.onPlaneToggle) this.onPlaneToggle();
      return;
    }

    const keyMap = {
      arrowleft: 'ArrowLeft',
      a: 'ArrowLeft',
      arrowright: 'ArrowRight',
      d: 'ArrowRight',
      arrowup: 'ArrowUp',
      w: 'ArrowUp',
      arrowdown: 'ArrowDown',
      s: 'ArrowDown',
    };

    if (
      key === 'arrowup' ||
      key === 'arrowdown' ||
      key === 'arrowleft' ||
      key === 'arrowright'
    ) {
      e.preventDefault();
    }

    const action = keyMap[key];
    if (action) {
      const isConflict =
        (key === 'd' && e.shiftKey) ||
        (key === 'a' && e.shiftKey) ||
        e.metaKey ||
        e.ctrlKey;
      if (!isConflict) {
        this.resetMouseSteering();
        const wasKeyPressed = this.state.keys[action];
        this.state.keys[action] = true;
        if (action === 'ArrowDown') this.state.keys.ArrowUp = false;

        if (!wasKeyPressed) {
          const now = performance.now();
          this.state.keyPressStartTime[action] = now;

          if (now - (this._lastArrowTap[action] || 0) < this.DOUBLE_TAP_MS) {
            this._tapCount[action] = (this._tapCount[action] || 0) + 1;
          } else {
            this._tapCount[action] = 1;
          }

          if (this._tapCount[action] === 2) {
            this.state.doubleTap[action] = true;
            this.state.tripleTap[action] = false;
          } else if (this._tapCount[action] >= 3) {
            this.state.doubleTap[action] = false;
            this.state.tripleTap[action] = true;
            this._tapCount[action] = 0;
            if (this.onTripleTap) this.onTripleTap(action);
          }
          this._lastArrowTap[action] = now;
        }
      }
    }

    if (e.key === 'Shift') this.state.keys.Shift = true;
    if (e.key === '+' || e.key === '=') this.state.keys.Plus = true;
    if (e.key === '-' || e.key === '_') this.state.keys.Minus = true;
    if (key === 'q') this.state.keys.Q = true;
    if (key === 'e') this.state.keys.E = true;
    if (e.key === ' ' && !this.state.isPaused) {
      // Not a click on whichever button has focus
      e.preventDefault();
      if (state.fightActive) this.state.combat.mgKey = true;
    }
    if (
      state.fightActive &&
      !this.state.isPaused &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      if (key === 'f' && !e.repeat) this.state.combat.missilePressed = true;
      if (key === 'r' && !e.repeat) this.state.combat.flarePressed = true;
    }
  }

  handleKeyUp(e) {
    if (this.state.isPaused) return;

    const key = e.key.toLowerCase();
    const keyMap = {
      arrowleft: 'ArrowLeft',
      a: 'ArrowLeft',
      arrowright: 'ArrowRight',
      d: 'ArrowRight',
      arrowup: 'ArrowUp',
      w: 'ArrowUp',
      arrowdown: 'ArrowDown',
      s: 'ArrowDown',
    };

    if (
      key === 'arrowup' ||
      key === 'arrowdown' ||
      key === 'arrowleft' ||
      key === 'arrowright'
    ) {
      e.preventDefault();
    }

    const action = keyMap[key];
    if (action) {
      const now = performance.now();
      const heldTime = now - (this.state.keyPressStartTime[action] || 0);
      this.state.keys[action] = false;
      this.state.doubleTap[action] = false;
      this.state.tripleTap[action] = false;
      this._lastKeyUpTime[action] = now;
      if (this.onKeyRelease) {
        this.onKeyRelease(action, heldTime);
      }
    }

    if (e.key === 'Shift') this.state.keys.Shift = false;
    if (e.key === '+' || e.key === '=') this.state.keys.Plus = false;
    if (e.key === '-' || e.key === '_') this.state.keys.Minus = false;
    if (key === 'q') this.state.keys.Q = false;
    if (key === 'e') this.state.keys.E = false;
    if (e.key === ' ') this.state.combat.mgKey = false;
  }

  handleBlur() {
    this._windowJustFocused = false;
    for (const k in this.state.keys) this.state.keys[k] = false;
    for (const k in this.state.doubleTap) this.state.doubleTap[k] = false;
    for (const k in this.state.tripleTap) this.state.tripleTap[k] = false;
    for (const k in this._tapCount) this._tapCount[k] = 0;
    this.state.combat.mgKey = false;
    this.state.combat.mgMouse = false;
    this.state.combat.mgGamepad = false;
    this.state.combat.mgTouch = false;
    this.state.combat.missilePressed = false;
    this.state.combat.flarePressed = false;
    this.state.mouse.controlActive = false;
    this.state.mouse.x = 0;
    this.state.mouse.y = 0;
    this.state.freeCam.dragging = false;
    this._isTouchFreeCamDrag = false;
    this.state.gamepad.steeringActive = false;
    this.state.gamepad.x = 0;
    this.state.gamepad.y = 0;
    this.state.gamepad.throttlingUp = false;
    this.state.gamepad.throttlingDown = false;
    this.state.gamepad.gripTurn = 0;
    this.state.gamepad.gripRoll = 0;
    this._stickFlickTracker.reset();
    this._stickFlickActive = false;
    this._virtualStickActive = false;
    this._gamepadDpadVertical = false;
    this.releaseTouchSteering();
    this._activeGestures = {};
    this._viewTouches = {};
    this._pinch = null;
    this._pinchDone = false;
  }

  handleFocus() {
    this._windowJustFocused = true;
  }

  handleMouseDown(e) {
    if (this.state.isFreeCamera) {
      if (
        !e.target.closest('#loading-overlay') &&
        !e.target.closest('#cockpit-ui') &&
        !e.target.closest('#hud-vr-btn') &&
        !e.target.closest('#debug-menu') &&
        !e.target.closest('.title') &&
        !e.target.closest('#mobile-controls') &&
        !e.target.closest('#minimap-container')
      ) {
        this.state.freeCam.dragging = true;
        this._isTouchFreeCamDrag = false;
      }
    } else if (this.state.isCinematic && !this.isOverUI(e.target)) {
      this.state.cinematicDrag.dragging = true;
    } else if (
      state.fightActive &&
      !this.state.isPaused &&
      !this.isOverUI(e.target)
    ) {
      if (e.button === 0) this.state.combat.mgMouse = true;
      else if (e.button === 2) this.state.combat.missilePressed = true;
      else if (e.button === 1) {
        e.preventDefault();
        this.state.combat.flarePressed = true;
      }
    }
  }

  handleMouseUp(e) {
    this.state.freeCam.dragging = false;
    this._isTouchFreeCamDrag = false;
    this.state.cinematicDrag.dragging = false;
    if (!e || e.button === 0) this.state.combat.mgMouse = false;
  }

  // Whether the pointer is over a menu, button or panel rather than the view
  isOverUI(target) {
    return !!target.closest?.(
      '#loading-overlay, #cockpit-ui, #hud-vr-btn, #npc-dialog, #debug-menu, .title, ' +
        '#mobile-controls, #fight-touch-controls, #pause-overlay, ' +
        '#achievements-overlay, #help-overlay, #activities-overlay, #language-overlay, ' +
        '#fullscreen-map-overlay, #mobile-action-menu, #minimap-container, ' +
        '.mobile-btn, .sub-btn, button, input, select, a'
    );
  }

  handleMouseMove(e) {
    if (this.state.isPaused) return;

    // In VR, flight steering is controlled by VR motion controllers/gamepad, not mouse
    if (renderer && renderer.xr && renderer.xr.isPresenting) {
      if (this.state.mouse.controlActive) {
        this.resetMouseSteering();
      }
      return;
    }

    if (this.state.freeCam.dragging && this.state.isFreeCamera) {
      this.state.freeCam.deltaX += e.movementX || 0;
      this.state.freeCam.deltaY += e.movementY || 0;
      return;
    }

    // The cinematic camera: dragging swings the shot, and the cursor doesn't
    // steer
    if (this.state.isCinematic && !this.state.isFreeCamera) {
      if (this.state.cinematicDrag.dragging) {
        this.state.cinematicDrag.deltaX += e.movementX || 0;
        this.state.cinematicDrag.deltaY += e.movementY || 0;
      }
      if (this.state.mouse.controlActive && !this.state.joystick.active) {
        this.resetMouseSteering();
      }
      return;
    }

    // Mouse steering off: the cursor doesn't fly the plane
    if (state.disableMouse) {
      if (
        this.state.mouse.controlActive &&
        !this.state.joystick.active &&
        this.state.touch.steeringId === null
      ) {
        this.resetMouseSteering();
      }
      return;
    }

    if (this.isOverUI(e.target)) {
      this.resetMouseSteering();
      return;
    }

    if (this.isFlightKeyPressed()) {
      return;
    }

    if (!this.state.isFreeCamera) {
      if (this._windowJustFocused) {
        this._windowJustFocused = false;
        return;
      }
      this.state.mouse.controlActive = true;
      this.state.gamepad.steeringActive = false;

      // Compute normalized mouse position with deadzone logic
      if (ChillFlightLogic.computeInputPosition) {
        const pos = ChillFlightLogic.computeInputPosition(
          e.clientX,
          e.clientY,
          window.innerWidth,
          window.innerHeight
        );
        this.state.mouse.x = pos.x;
        this.state.mouse.y = pos.y;
      } else {
        const rect = document.body.getBoundingClientRect();
        this.state.mouse.x = (e.clientX / rect.width) * 2 - 1;
        this.state.mouse.y = -(e.clientY / rect.height) * 2 + 1;
      }
    }
  }

  handleTouchStart(e) {
    if (e.touches.length === 0) return;

    const target = e.target;
    const isUI =
      target.closest &&
      (target.closest('#cockpit-ui') ||
        target.closest('#hud-vr-btn') ||
        target.closest('#pause-overlay') ||
        target.closest('#achievements-overlay') ||
        target.closest('#help-overlay') ||
        target.closest('#activities-overlay') ||
        target.closest('#language-overlay') ||
        target.closest('#fullscreen-map-overlay') ||
        target.closest('#loading-overlay') ||
        target.closest('#debug-menu') ||
        target.closest('.title') ||
        target.closest('#mobile-controls') ||
        target.closest('#mobile-action-menu') ||
        target.closest('#minimap-container') ||
        target.closest('#npc-dialog') ||
        target.closest('.fight-card') ||
        target.closest('#perf-hud') ||
        target.closest('.color-swatch'));

    if (isUI) return;
    if (e.cancelable) e.preventDefault();

    if (this.state.isFreeCamera) {
      this.state.freeCam.dragging = true;
      this._isTouchFreeCamDrag = true;
      this._lastFreeCamTouchX = e.changedTouches[0].clientX;
      this._lastFreeCamTouchY = e.changedTouches[0].clientY;
      return;
    }

    if (this.state.isPaused) return;

    const touch = e.changedTouches[0];
    const now = performance.now();
    const x = touch.clientX / window.innerWidth;
    const y = touch.clientY / window.innerHeight;

    // (Two fingers landing together can come in one event)
    for (let i = 0; i < e.changedTouches.length; i++) {
      this._viewTouches[e.changedTouches[i].identifier] = {
        time: now,
        action: null,
      };
    }
    if (this._pinch || this._pinchDone) return;
    if (this.startPinch(touch, now)) return;

    // Gesture detection for screen zones (left/right/top/bottom third):
    // the planes' stunts and the buggy's double-tap moves. The touch still
    // works the joystick too, steering through the move. The chase camera
    // sits the buggy low, so its up zone reaches down to just above it and
    // its down zone starts at its roof.
    const zones = state.airplaneModel?.isBuggy
      ? ChillFlightLogic.BUGGY_TOUCH_ZONES
      : {UP_ABOVE: 0.33, DOWN_BELOW: 0.66};
    let action = null;
    if (x < 0.33) action = 'ArrowLeft';
    else if (x > 0.66) action = 'ArrowRight';
    else if (y < zones.UP_ABOVE) action = 'ArrowUp';
    else if (y > zones.DOWN_BELOW) action = 'ArrowDown';

    this._viewTouches[touch.identifier].action = action;
    if (action) {
      const timeSinceLastTap = now - (this._lastArrowTap[action] || 0);
      if (timeSinceLastTap < this.DOUBLE_TAP_MS) {
        this._tapCount[action] = (this._tapCount[action] || 0) + 1;
      } else {
        this._tapCount[action] = 1;
      }
      this._lastArrowTap[action] = now;

      if (this._tapCount[action] === 2) {
        this.state.doubleTap[action] = true;
        this.state.tripleTap[action] = false;
        this.state.keys[action] = true;
        this.state.keyPressStartTime[action] = now;
        this._activeGestures[touch.identifier] = action;
      } else if (this._tapCount[action] >= 3) {
        this.state.doubleTap[action] = false;
        this.state.tripleTap[action] = true;
        this.state.keys[action] = true;
        this.state.keyPressStartTime[action] = now;
        this._activeGestures[touch.identifier] = action;
        this._tapCount[action] = 0;
        if (this.onTripleTap) this.onTripleTap(action);
      }
    } else if (now - this._lastCenterTap < this.DOUBLE_TAP_MS) {
      // The center has no maneuver, so a double tap there is free (zen exit)
      this._lastCenterTap = 0;
      if (this.onCenterDoubleTap) this.onCenterDoubleTap();
    } else {
      this._lastCenterTap = now;
    }

    if (this.state.controlScheme === 'gyro') {
      // Gyro handles steering; gestures handle double/triple tap
      return;
    }

    if (this.state.controlScheme === 'joystick') {
      this.releaseLostJoystick(e);
      if (!this.state.joystick.active) {
        this.state.joystick.active = true;
        this.state.joystick.touchId = touch.identifier;
        this.state.joystick.startX = touch.clientX;
        this.state.joystick.startY = touch.clientY;
        this.state.mouse.controlActive = true;

        const joystickBase = document.getElementById('virtual-joystick-base');
        if (joystickBase) {
          if (this.JOYSTICK_MAX_RADIUS !== 70) {
            const size = `${this.JOYSTICK_MAX_RADIUS * 2}px`;
            joystickBase.style.width = size;
            joystickBase.style.height = size;
          }
          joystickBase.style.left = `${touch.clientX}px`;
          joystickBase.style.top = `${touch.clientY}px`;
          joystickBase.classList.remove('joystick-hidden');
          joystickBase.classList.add('joystick-visible');
        }
      }
    } else {
      // Touch mode (absolute screen position)
      this.state.touch.steeringId = touch.identifier;
      if (ChillFlightLogic.computeInputPosition) {
        const pos = ChillFlightLogic.computeInputPosition(
          touch.clientX,
          touch.clientY,
          window.innerWidth,
          window.innerHeight
        );
        this.state.mouse.x = pos.x;
        this.state.mouse.y = pos.y;
      }
      this.state.mouse.controlActive = true;

      if (Object.keys(this._activeGestures).length > 0) {
        this.state.mouse.controlActive = false;
        this.state.mouse.x = 0;
        this.state.mouse.y = 0;
      }
    }
  }

  handleTouchMove(e) {
    if (e.touches.length === 0) return;

    const target = e.target;
    const isUI =
      target.closest &&
      (target.closest('#cockpit-ui') ||
        target.closest('#hud-vr-btn') ||
        target.closest('#pause-overlay') ||
        target.closest('#achievements-overlay') ||
        target.closest('#help-overlay') ||
        target.closest('#activities-overlay') ||
        target.closest('#language-overlay') ||
        target.closest('#fullscreen-map-overlay') ||
        target.closest('#loading-overlay') ||
        target.closest('#debug-menu') ||
        target.closest('.title') ||
        target.closest('#mobile-controls') ||
        target.closest('#mobile-action-menu') ||
        target.closest('#minimap-container') ||
        target.closest('#npc-dialog') ||
        target.closest('#perf-hud') ||
        target.closest('.color-swatch'));

    if (!isUI && !this.state.isPaused) {
      e.preventDefault();
    }

    if (isUI) return;

    if (this.state.freeCam.dragging && this.state.isFreeCamera) {
      const touch = e.changedTouches[0];
      this.state.freeCam.deltaX += touch.clientX - this._lastFreeCamTouchX;
      this.state.freeCam.deltaY += touch.clientY - this._lastFreeCamTouchY;
      this._lastFreeCamTouchX = touch.clientX;
      this._lastFreeCamTouchY = touch.clientY;
      return;
    }

    if (this._pinch) {
      const [a, b] = this._pinch.ids.map((id) =>
        Array.from(e.touches).find((t) => t.identifier === id)
      );
      if (a && b) {
        const distance = Math.hypot(
          a.clientX - b.clientX,
          a.clientY - b.clientY
        );
        if (this._pinch.distance > 0 && distance > 0) {
          this.state.pinch *= distance / this._pinch.distance;
        }
        this._pinch.distance = distance;
        // Dragging both fingers swings the cinematic shot, like a mouse drag
        const midX = (a.clientX + b.clientX) / 2;
        const midY = (a.clientY + b.clientY) / 2;
        if (this._pinch.midX !== undefined && this.state.isCinematic) {
          this.state.cinematicDrag.deltaX += midX - this._pinch.midX;
          this.state.cinematicDrag.deltaY += midY - this._pinch.midY;
        }
        this._pinch.midX = midX;
        this._pinch.midY = midY;
      }
      return;
    }
    if (this._pinchDone) return;

    if (this.state.controlScheme === 'gyro') return;

    if (this.state.controlScheme === 'joystick') this.releaseLostJoystick(e);
    if (this.state.controlScheme === 'joystick' && this.state.joystick.active) {
      for (let i = 0; i < e.touches.length; i++) {
        if (e.touches[i].identifier === this.state.joystick.touchId) {
          const touch = e.touches[i];
          const dx = touch.clientX - this.state.joystick.startX;
          const dy = touch.clientY - this.state.joystick.startY;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const clampedDist = Math.min(dist, this.JOYSTICK_MAX_RADIUS);
          const angle = Math.atan2(dy, dx);
          const stickX = Math.cos(angle) * clampedDist;
          const stickY = Math.sin(angle) * clampedDist;

          const stick = document.getElementById('virtual-joystick-stick');
          if (stick) {
            stick.style.transform = `translate(calc(-50% + ${stickX}px), calc(-50% + ${stickY}px))`;
          }

          this.state.mouse.x =
            (stickX / this.JOYSTICK_MAX_RADIUS) * this.JOYSTICK_SENSITIVITY;
          this.state.mouse.y =
            -(stickY / this.JOYSTICK_MAX_RADIUS) * this.JOYSTICK_SENSITIVITY;
          this.state.mouse.controlActive = true;
          break;
        }
      }
    } else if (this.state.controlScheme === 'touch') {
      this.releaseLostTouch(e);
      let steeringTouch = null;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (
          e.changedTouches[i].identifier === this.state.touch.steeringId &&
          !this._activeGestures[e.changedTouches[i].identifier]
        ) {
          steeringTouch = e.changedTouches[i];
          break;
        }
      }
      if (steeringTouch) {
        if (ChillFlightLogic.computeInputPosition) {
          const pos = ChillFlightLogic.computeInputPosition(
            steeringTouch.clientX,
            steeringTouch.clientY,
            window.innerWidth,
            window.innerHeight
          );
          this.state.mouse.x = pos.x;
          this.state.mouse.y = pos.y;
        }
        this.state.mouse.controlActive = true;
      }
    }
  }

  handleTouchEnd(e) {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const id = e.changedTouches[i].identifier;
      delete this._viewTouches[id];
      if (this._pinch?.ids.includes(id)) {
        this._pinch = null;
        this._pinchDone = true;
      }
    }
    if (e.touches.length === 0) this._viewTouches = {};
    if (Object.keys(this._viewTouches).length === 0) this._pinchDone = false;

    // Joystick cleanup
    if (this.state.joystick.active) {
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.state.joystick.touchId) {
          this.state.joystick.active = false;
          this.state.joystick.touchId = null;
          this.state.mouse.controlActive = false;
          this.state.mouse.x = 0;
          this.state.mouse.y = 0;

          const joystickBase = document.getElementById('virtual-joystick-base');
          if (joystickBase) {
            joystickBase.classList.remove('joystick-visible');
            joystickBase.classList.add('joystick-hidden');
          }
          const stick = document.getElementById('virtual-joystick-stick');
          if (stick) {
            stick.style.transform = 'translate(-50%, -50%)';
          }
          break;
        }
      }
    }

    // Touch mode cleanup
    if (this.state.touch.steeringId !== null) {
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.state.touch.steeringId) {
          this.state.touch.steeringId = null;
          if (!this.state.joystick.active) {
            this.state.mouse.controlActive = false;
            this.state.mouse.x = 0;
            this.state.mouse.y = 0;
          }
          break;
        }
      }
    }

    // Gesture cleanup
    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      const action = this._activeGestures[touch.identifier];
      if (action) {
        this.state.doubleTap[action] = false;
        this.state.tripleTap[action] = false;
        this.state.keys[action] = false;
        delete this._activeGestures[touch.identifier];
      }
    }

    if (e.touches.length === 0) {
      if (this.state.joystick.active) this.releaseTouchSteering();
      this.state.mouse.controlActive = false;
      this.state.mouse.x = 0;
      this.state.mouse.y = 0;
      this.state.freeCam.dragging = false;
      this._isTouchFreeCamDrag = false;
    }
  }

  releaseStickFlick() {
    this._stickFlickActive = false;
    const released = this._stickFlickTracker.reset();
    if (!released) return;
    const act = released.action;
    const now = performance.now();
    const heldTime = now - (this.state.keyPressStartTime[act] || 0);
    this.state.keys[act] = false;
    this.state.doubleTap[act] = false;
    this.state.tripleTap[act] = false;
    this._lastKeyUpTime[act] = now;
    if (this.onKeyRelease) {
      this.onKeyRelease(act, heldTime);
    }
  }

  applyStickFlick(rawX, rawY) {
    const now = performance.now();
    const flick = this._stickFlickTracker.update(rawX, rawY, now);

    if (flick.released) {
      const act = flick.released.action;
      const heldTime = now - (this.state.keyPressStartTime[act] || 0);
      this.state.keys[act] = false;
      this.state.doubleTap[act] = false;
      this.state.tripleTap[act] = false;
      this._lastKeyUpTime[act] = now;
      if (this.onKeyRelease) {
        this.onKeyRelease(act, heldTime);
      }
    }

    this._stickFlickActive = Boolean(flick.activeAction);

    if (flick.started) {
      const {action, count} = flick.started;
      this.resetMouseSteering();
      this.state.keys[action] = true;
      if (action === 'ArrowDown') this.state.keys.ArrowUp = false;
      this.state.keyPressStartTime[action] = now;

      if (count === 2) {
        this.state.doubleTap[action] = true;
        this.state.tripleTap[action] = false;
      } else if (count >= 3) {
        this.state.doubleTap[action] = false;
        this.state.tripleTap[action] = true;
        if (this.onTripleTap) this.onTripleTap(action);
      }
    }

    return flick;
  }

  pollGamepad(delta = 1 / 60) {
    const gamepads = navigator.getGamepads
      ? navigator.getGamepads()
      : navigator.webkitGetGamepads
        ? navigator.webkitGetGamepads()
        : [];

    const isVR = Boolean(renderer && renderer.xr && renderer.xr.isPresenting);

    if (isVR) {
      this._gamepadDpadVertical = false;
      const session = renderer.xr.getSession ? renderer.xr.getSession() : null;
      const controllers = extractXRControllers(session, gamepads);

      // 1. Physical pause toggle (Left Y or fallback Start): sync latches and
      // return immediately so pause/resume presses never bleed into flight.
      if (
        (controllers.hasXRGamepad || controllers.standardGp) &&
        this._vrButtons.pollPause(controllers)
      ) {
        this.releaseStickFlick();
        this._vrButtons.syncFlightHeld(controllers);
        this._virtualStickActive = false;
        this.state.gamepad.gripTurn = 0;
        this.state.gamepad.gripRoll = 0;
        hooks.pollVRVirtualControls?.(delta, controllers, true);
        if (this.onPauseToggle) this.onPauseToggle();
        return;
      }

      // 2. While paused, vr-manager.js handles the 3D pause menu and keeps
      // hand meshes visible; keep flight latches synced across resume.
      if (this.state.isPaused || state.isPaused) {
        this.releaseStickFlick();
        this._vrButtons.syncFlightHeld(controllers);
        this._virtualStickActive = false;
        this.state.gamepad.steeringActive = false;
        this.state.gamepad.x = 0;
        this.state.gamepad.y = 0;
        this.state.gamepad.throttlingUp = false;
        this.state.gamepad.throttlingDown = false;
        this.state.gamepad.gripTurn = 0;
        this.state.gamepad.gripRoll = 0;
        hooks.pollVRVirtualControls?.(delta, controllers, true);
        return;
      }

      const vrVirtual = hooks.pollVRVirtualControls
        ? hooks.pollVRVirtualControls(delta, controllers, false)
        : null;

      // Bare-hand in-flight pause pill (direct fingertip tap or pinch-laser)
      if (vrVirtual?.pauseTriggered) {
        this.releaseStickFlick();
        this._vrButtons.syncFlightHeld(controllers);
        this._virtualStickActive = false;
        this.state.gamepad.steeringActive = false;
        this.state.gamepad.x = 0;
        this.state.gamepad.y = 0;
        this.state.gamepad.throttlingUp = false;
        this.state.gamepad.throttlingDown = false;
        this.state.gamepad.gripTurn = 0;
        this.state.gamepad.gripRoll = 0;
        if (this.onPauseToggle) this.onPauseToggle();
        return;
      }

      // Aboard a ride there's nothing to fly: the sticks turn your seat, and
      // the buttons do what the ride offers
      if (state.riding) {
        this.releaseStickFlick();
        this._virtualStickActive = false;
        Object.assign(this.state.gamepad, {
          steeringActive: false,
          x: 0,
          y: 0,
          throttlingUp: false,
          throttlingDown: false,
          gripTurn: 0,
          gripRoll: 0,
        });
        const events = this._vrButtons.pollRide(controllers);
        this._vrButtons.syncFlightHeld(controllers);
        hooks.rideControls?.(events);
        return;
      }

      if (
        !controllers.hasXRGamepad &&
        !controllers.hasHandInput &&
        !controllers.standardGp &&
        !vrVirtual?.stickActive &&
        vrVirtual?.throttleTarget === null
      ) {
        this.releaseStickFlick();
        this._vrButtons.reset();
        this._virtualStickActive = false;
        this._lastGamepadButtons = [];
        this.state.gamepad.steeringActive = false;
        this.state.gamepad.x = 0;
        this.state.gamepad.y = 0;
        this.state.gamepad.throttlingUp = false;
        this.state.gamepad.throttlingDown = false;
        this.state.gamepad.gripTurn = 0;
        this.state.gamepad.gripRoll = 0;
        return;
      }

      if (
        controllers.hasXRGamepad ||
        controllers.hasHandInput ||
        vrVirtual?.stickActive ||
        (vrVirtual && vrVirtual.throttleTarget !== null)
      ) {
        // 3. Steering: virtual flight stick when held, otherwise thumbsticks
        let rawX = 0;
        let rawY = 0;
        let scaledX = 0;
        let scaledY = 0;

        if (vrVirtual?.stickActive) {
          this._virtualStickActive = true;
          rawX = vrVirtual.rawX;
          rawY = vrVirtual.rawY;
          scaledX = vrVirtual.x;
          scaledY = vrVirtual.y;
        } else if (controllers.hasXRGamepad || controllers.standardGp) {
          this._virtualStickActive = false;
          const stick = readCombinedThumbstick(controllers, STICK_DEADZONE);
          rawX = stick.rawX;
          rawY = stick.rawY;
          scaledX = stick.x;
          scaledY = stick.y;
        } else {
          this._virtualStickActive = false;
        }

        const simStickOn = this.isVRSimStickActive();
        const flick = simStickOn
          ? (this.releaseStickFlick(),
            {activeCount: 0, activeAction: null, started: null, released: null})
          : this.applyStickFlick(rawX, rawY);
        const suppressHorizontal =
          !simStickOn &&
          flick.activeCount === 3 &&
          (flick.activeAction === 'ArrowLeft' ||
            flick.activeAction === 'ArrowRight');
        const effX = suppressHorizontal ? 0 : scaledX;
        const effY = scaledY;

        if (
          Number.isFinite(effX) &&
          Number.isFinite(effY) &&
          (effX !== 0 || effY !== 0)
        ) {
          this.state.gamepad.x = effX;
          this.state.gamepad.y = effY;
          this.state.gamepad.steeringActive = true;
        } else if (this.state.gamepad.steeringActive) {
          this.state.gamepad.x = 0;
          this.state.gamepad.y = 0;
          this.state.gamepad.steeringActive = false;
        }

        // 4. Throttle: virtual cruise-hold slider when held, else triggers
        if (vrVirtual && vrVirtual.throttleTarget !== null) {
          this.state.gamepad.throttlingUp = Boolean(vrVirtual.throttlingUp);
          this.state.gamepad.throttlingDown = false;
        } else if (controllers.hasXRGamepad || controllers.standardGp) {
          const {rt, lt} = readXRTriggers(controllers);
          this.state.gamepad.throttlingUp = rt > 0.1;
          this.state.gamepad.throttlingDown = lt > 0.1;
          if (this.onThrottleChange) {
            if (rt > 0.1) this.onThrottleChange((0.2 + rt * 1.0) * delta);
            if (lt > 0.1) this.onThrottleChange(-(0.2 + lt * 1.0) * delta);
          }
        } else {
          this.state.gamepad.throttlingUp = false;
          this.state.gamepad.throttlingDown = false;
        }

        // 5. Quest Touch face buttons and side grips (suppressing side-grip
        // turns/rolls on whichever controller is holding the virtual stick/throttle)
        if (controllers.hasXRGamepad) {
          const events = this._vrButtons.pollFlightButtons(
            controllers,
            performance.now(),
            {
              suppressLeftGrip: Boolean(vrVirtual?.gripConsumedLeft),
              suppressRightGrip: Boolean(vrVirtual?.gripConsumedRight),
            }
          );
          this.state.gamepad.gripTurn = events.gripTurn;
          this.state.gamepad.gripRoll = events.gripRoll;
          if (events.camera && this.onCameraToggle) this.onCameraToggle();
          if (events.headlight && this.onHeadlightToggle) {
            this.onHeadlightToggle();
          }
          if (events.plane && this.onPlaneToggle) this.onPlaneToggle();
          if (events.board) hooks.boardOffer?.();
        } else {
          this.state.gamepad.gripTurn = 0;
          this.state.gamepad.gripRoll = 0;
        }
        return;
      }
    }

    this._virtualStickActive = false;

    // Standard non-XR W3C Gamepad path
    this.state.gamepad.gripTurn = 0;
    this.state.gamepad.gripRoll = 0;
    let gp = null;
    for (let i = 0; i < gamepads.length; i++) {
      if (gamepads[i] && gamepads[i].connected) {
        gp = gamepads[i];
        break;
      }
    }

    if (!gp) {
      this.releaseStickFlick();
      this._gamepadDpadVertical = false;
      this._lastGamepadButtons = [];
      this.state.gamepad.steeringActive = false;
      this.state.gamepad.x = 0;
      this.state.gamepad.y = 0;
      this.state.gamepad.throttlingUp = false;
      this.state.gamepad.throttlingDown = false;
      return;
    }

    // Pause: Button 9 (Start/Menu)
    const isPausePressed = Boolean(gp.buttons?.[9]?.pressed);
    if (isPausePressed) {
      if (!this._gamepadPauseLatched) {
        this._gamepadPauseLatched = true;
        this.releaseStickFlick();
        if (this.onPauseToggle) this.onPauseToggle();
        if (gp.buttons) {
          for (let i = 0; i < gp.buttons.length; i++) {
            this._lastGamepadButtons[i] = Boolean(gp.buttons[i]?.pressed);
          }
        }
        return;
      }
    } else {
      this._gamepadPauseLatched = false;
    }

    // Map Button 0 (A) to Enter for splash/menu selection
    const aBtnPressed = Boolean(gp.buttons?.[0]?.pressed);
    if (aBtnPressed && !this._lastGamepadButtons[0]) {
      window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter'}));
    } else if (!aBtnPressed && this._lastGamepadButtons[0]) {
      window.dispatchEvent(new KeyboardEvent('keyup', {key: 'Enter'}));
    }

    // D-Pad: Map to Arrow keys
    this._gamepadDpadVertical = Boolean(
      gp.buttons?.[12]?.pressed || gp.buttons?.[13]?.pressed
    );
    const dpadMap = [
      {btn: 12, key: 'ArrowUp'},
      {btn: 13, key: 'ArrowDown'},
      {btn: 14, key: 'ArrowLeft'},
      {btn: 15, key: 'ArrowRight'},
    ];

    dpadMap.forEach((map) => {
      const isPressed = Boolean(gp.buttons?.[map.btn]?.pressed);
      const wasPressed = !!this._lastGamepadButtons[map.btn];
      if (isPressed && !wasPressed) {
        window.dispatchEvent(new KeyboardEvent('keydown', {key: map.key}));
      } else if (!isPressed && wasPressed) {
        window.dispatchEvent(new KeyboardEvent('keyup', {key: map.key}));
      }
    });

    if (this.state.isPaused || state.isPaused) {
      this.releaseStickFlick();
      this._gamepadDpadVertical = false;
      this.state.gamepad.steeringActive = false;
      this.state.gamepad.x = 0;
      this.state.gamepad.y = 0;
      this.state.gamepad.throttlingUp = false;
      this.state.gamepad.throttlingDown = false;
      if (gp.buttons) {
        for (let i = 0; i < gp.buttons.length; i++) {
          this._lastGamepadButtons[i] = Boolean(gp.buttons[i]?.pressed);
        }
      }
      return;
    }

    // 1. Flight Stick: Map either analog stick to Pitch and Roll (+Y = stick up)
    const rawStick = readStandardStick(gp);
    const flick = this.applyStickFlick(rawStick.x, rawStick.y);
    const suppressHorizontal =
      flick.activeCount === 3 &&
      (flick.activeAction === 'ArrowLeft' ||
        flick.activeAction === 'ArrowRight');
    const roll = suppressHorizontal
      ? 0
      : scaleThumbstickAxis(rawStick.x, STICK_DEADZONE);
    const pitch = scaleThumbstickAxis(rawStick.y, STICK_DEADZONE);

    if (roll !== 0 || pitch !== 0) {
      this.state.gamepad.x = roll;
      this.state.gamepad.y = pitch;
      this.state.gamepad.steeringActive = true;
    } else if (this.state.gamepad.steeringActive) {
      this.state.gamepad.x = 0;
      this.state.gamepad.y = 0;
      this.state.gamepad.steeringActive = false;
    }

    // 2. Throttle Triggers: RT (button 7) accelerates, LT (button 6) decelerates
    const {rt, lt} = readXRTriggers({
      leftGp: null,
      rightGp: null,
      standardGp: gp,
    });
    this.state.gamepad.throttlingUp = rt > 0.1;
    this.state.gamepad.throttlingDown = lt > 0.1;

    if (this.onThrottleChange) {
      if (rt > 0.1) {
        this.onThrottleChange((0.2 + rt * 1.0) * delta);
      }
      if (lt > 0.1) {
        this.onThrottleChange(-(0.2 + lt * 1.0) * delta);
      }
    }

    // 3. Toggle Action Menu: Map 'Select' or 'Back' button (Button 8)
    if (gp.buttons?.[8]?.pressed) {
      if (!this._gamepadSelectLatched) {
        if (this.onMenuToggle) this.onMenuToggle();
        this._gamepadSelectLatched = true;
      }
    } else {
      this._gamepadSelectLatched = false;
    }

    // 4. Bumpers: Map LB (4) and RB (5) to ArrowLeft/ArrowRight (with double-tap detection)
    const bumperMap = [
      {btn: 4, key: 'ArrowLeft'},
      {btn: 5, key: 'ArrowRight'},
    ];

    bumperMap.forEach((map) => {
      const isPressed = Boolean(gp.buttons?.[map.btn]?.pressed);
      const wasPressed = !!this._lastGamepadButtons[map.btn];

      if (isPressed && !wasPressed) {
        this.state.keys[map.key] = true;
        const now = performance.now();
        if (now - (this._lastArrowTap[map.key] || 0) < this.DOUBLE_TAP_MS) {
          this._tapCount[map.key] = (this._tapCount[map.key] || 0) + 1;
        } else {
          this._tapCount[map.key] = 1;
        }

        if (this._tapCount[map.key] === 2) {
          this.state.doubleTap[map.key] = true;
          this.state.tripleTap[map.key] = false;
        } else if (this._tapCount[map.key] >= 3) {
          this.state.doubleTap[map.key] = false;
          this.state.tripleTap[map.key] = true;
          this._tapCount[map.key] = 0;
          if (this.onTripleTap) this.onTripleTap(map.key);
        }

        this._lastArrowTap[map.key] = now;
        this.state.keyPressStartTime[map.key] = now;

        this.state.mouse.controlActive = false;
        this.state.mouse.x = 0;
        this.state.mouse.y = 0;
      } else if (!isPressed && wasPressed) {
        this.state.keys[map.key] = false;
        this.state.doubleTap[map.key] = false;
        this.state.tripleTap[map.key] = false;
      }
    });

    // 5. Fight Flight combat buttons while unpaused: A (0) MG, X (2) Missile, B (1) Flares
    if (state.fightActive) {
      const btnA = Boolean(gp.buttons?.[0]?.pressed);
      const btnB = Boolean(gp.buttons?.[1]?.pressed);
      const btnX = Boolean(gp.buttons?.[2]?.pressed);
      this.state.combat.mgGamepad = btnA;
      if (btnX && !this._lastGamepadButtons[2]) {
        this.state.combat.missilePressed = true;
      }
      if (btnB && !this._lastGamepadButtons[1]) {
        this.state.combat.flarePressed = true;
      }
    } else {
      this.state.combat.mgGamepad = false;
    }

    // Update tracked buttons
    if (gp.buttons) {
      for (let i = 0; i < gp.buttons.length; i++) {
        this._lastGamepadButtons[i] = Boolean(gp.buttons[i]?.pressed);
      }
    }
  }

  consumeDoubleTap(action) {
    if (this.state.doubleTap[action]) {
      this.state.doubleTap[action] = false;
      return true;
    }
    return false;
  }

  /**
   * Whether the current steering comes from a deliberate input: the touch
   * joystick, touch drag-steer or a gamepad stick. The desktop mouse steers
   * just by sitting off-center, so it doesn't count (keys are checked apart).
   */
  isDeliberateSteering() {
    return (
      this.state.gamepad.steeringActive ||
      this.state.joystick.active ||
      this.state.touch.steeringId !== null
    );
  }

  hasActiveTouchGesture() {
    for (const k in this._activeGestures) {
      if (Object.prototype.hasOwnProperty.call(this._activeGestures, k)) {
        return true;
      }
    }
    return false;
  }

  isHoldingVirtualStick() {
    return Boolean(this._virtualStickActive);
  }

  isVRSimStickActive() {
    const isVRPresenting = Boolean(
      renderer && renderer.xr && renderer.xr.isPresenting
    );
    return Boolean(
      isVRPresenting &&
      state.vrStickMode === 'sim' &&
      state.planeType !== 'buggy' &&
      !state.airplaneModel?.isBuggy &&
      !state.isFreeCamera &&
      state.cameraMode !== 'cinematic'
    );
  }

  shouldInvertYAxis() {
    const isVRPresenting = Boolean(
      renderer && renderer.xr && renderer.xr.isPresenting
    );
    const isTouchInput =
      this.state.touch.steeringId !== null ||
      this.hasActiveTouchGesture() ||
      this._isTouchFreeCamDrag;
    const gamepadActive =
      this.state.gamepad.steeringActive ||
      this._stickFlickActive ||
      this._gamepadDpadVertical;
    return ChillFlightLogic.shouldInvertYAxis({
      invertYAxis: state.invertYAxis,
      isVRPresenting,
      isVRHeadset: this._isVRHeadset,
      controlScheme: state.currentControlScheme || this.state.controlScheme,
      isTouchInput,
      gamepadActive,
      virtualStickActive: this._virtualStickActive,
    });
  }

  /**
   * Returns a unified steering vector {x, y, active} where x and y are between -1.0 and 1.0.
   * Resolves priority between Gamepad > Touch/Joystick/Mouse > Keyboard.
   */
  getSteering() {
    // Performance optimization: Mutate and return the pre-allocated this._steeringResult
    // reference to eliminate 60 object allocations per second in the animation loop.

    // 1. Gamepad takes highest priority
    if (this.state.gamepad.steeringActive) {
      this._steeringResult.x = this.state.gamepad.x;
      this._steeringResult.y = this.state.gamepad.y;
      this._steeringResult.active = true;
      return this._steeringResult;
    }

    // 2. Touch, Joystick, and Mouse use the unified mouse coordinates
    if (this.state.mouse.controlActive) {
      this._steeringResult.x = this.state.mouse.x;
      this._steeringResult.y = this.state.mouse.y;
      this._steeringResult.active = true;
      return this._steeringResult;
    }

    // 3. Keyboard (Arrow keys) return discrete 1/-1 values
    let kx = 0;
    let ky = 0;
    let kActive = false;

    if (this.state.keys.ArrowLeft) {
      kx = -1;
      kActive = true;
    }
    if (this.state.keys.ArrowRight) {
      kx = 1;
      kActive = true;
    }

    // Ignore vertical steering if Shift is held (throttle control)
    if (!this.state.keys.Shift) {
      if (this.state.keys.ArrowUp) {
        ky = 1;
        kActive = true;
      }
      if (this.state.keys.ArrowDown) {
        ky = -1;
        kActive = true;
      }
    }

    this._steeringResult.x = kx;
    this._steeringResult.y = ky;
    this._steeringResult.active = kActive;
    return this._steeringResult;
  }
}
