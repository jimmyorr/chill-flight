import {ChillFlightLogic} from './chill-flight-logic.js';
import {log} from './logger.js';
import {
  MAP_HEIGHT_SCALE,
  MAP_WORLD_SIZE,
  M_TO_MI,
  WATER_LEVEL,
  updateUrlParams,
} from './constants.js';
import {simplex} from './noise.js';
import {activePlaneType, planeGroup, planeHandling} from './airplane.js';
import {suppressPauseClick, togglePause} from './game-state.js';
import {hooks} from './hooks.js';
import {resetSteering} from './game-ui.js';
import {mapColor, shadeMapPixel} from './map-palette.js';
import {MapTiles, MAX_LEVEL, TILE_PX} from './map-tiles.js';
import {updateChunks} from './terrain-chunks.js';
import {cameraDolly} from './game-input-bindings.js';
import {camera} from './sky.js';
import {syncCameraAfterTeleport} from './flight-camera.js';
import {
  _currentLookTarget,
  _virtualCameraPos,
  _virtualLookTarget,
} from './game.js';
import {state} from './state.js';
import {
  clearWaypoint,
  formatDistance,
  getWaypoint,
  setWaypoint,
} from './waypoint.js';
import {
  AIRPORT_COLOR,
  LANDMARKS,
  TOWN_COLOR,
  arrivalAt,
  buggyArrivalAt,
  nearestLandmark,
} from './landmarks.js';
import {cancelJob, progress} from './jobs.js';
import {drawFinds} from './discoveries.js';
import {drawCharting, isCharted} from './charting.js';
import {PEOPLE} from './people.js';
import {friendsOnMap, inGameMode} from './multiplayer.js';
import {trackScreen, trackWarp} from './analytics.js';
import {IMPERIAL, joinList, t} from './i18n.js';
import {uiImpactHaptic} from './haptics.js';

/* global WATER_LEVEL, MAP_WORLD_SIZE, MAP_HEIGHT_SCALE, simplex, ChillFlightLogic, planeGroup */
// minimap.js - Simple lightweight scrolling minimap overlay
(function () {
  let minimapContainer = null;
  let canvas = null;
  let ctx = null;

  // Offscreen canvas for cached heightmap background
  let bgCanvas = null;
  let bgCtx = null;

  let viewRadius = 2000; // in world coordinate units
  let gridSize = 60; // 60x60 grid is extremely lightweight but looks great

  let lastUpdateX = Infinity;
  let lastUpdateZ = Infinity;
  let lastUpdateZoom = 0;
  let lastUpdateTime = 0;
  let minimapVisible = false; // Hidden by default!

  const constants = {
    WATER_LEVEL: 40,
    MOUNTAIN_LEVEL: 180,
    MAP_WORLD_SIZE: 10000,
    MAP_HEIGHT_SCALE: 400,
  };

  // Scratch [r, g, b] for mapColor and reusable height grid for relief shading
  const _color = [0, 0, 0];
  const bgHeights = new Float32Array(gridSize * gridSize);

  // A friend flying with you (friendsOnMap): the player's arrow, smaller,
  // in their livery colour; `scale` 1 is the world map's size
  function drawFriend(c, x, y, friend, scale) {
    c.save();
    c.translate(x, y);
    c.rotate(-friend.yaw - Math.PI / 2);
    c.scale(scale, scale);
    c.shadowColor = 'rgba(0, 0, 0, 0.8)';
    c.shadowBlur = 6;
    c.fillStyle = friend.color;
    c.beginPath();
    c.moveTo(12, 0);
    c.lineTo(-9, -9);
    c.lineTo(-5, 0);
    c.lineTo(-9, 9);
    c.closePath();
    c.fill();
    c.strokeStyle = friend.it ? '#e8505b' : '#ffffff';
    c.lineWidth = 1.75;
    c.stroke();
    c.restore();
  }

  function initMinimap() {
    // Create background canvas for offscreen heightmap caching
    bgCanvas = document.createElement('canvas');
    bgCanvas.width = gridSize;
    bgCanvas.height = gridSize;
    bgCtx = bgCanvas.getContext('2d');

    minimapContainer = document.createElement('div');
    minimapContainer.id = 'minimap-container';
    minimapContainer.className = 'desktop-only';
    minimapContainer.style.display = 'none'; // Hidden by default!

    const handleMinimapEnter = () => {
      resetSteering();
    };
    minimapContainer.addEventListener('mouseenter', handleMinimapEnter);
    minimapContainer.addEventListener('touchstart', handleMinimapEnter, {
      passive: true,
    });

    const header = document.createElement('div');
    header.id = 'minimap-header';

    const title = document.createElement('span');
    title.textContent = t('Minimap'); // Sentence case!
    header.appendChild(title);

    const controls = document.createElement('div');
    controls.style.display = 'flex';
    controls.style.gap = '6px';
    controls.style.pointerEvents = 'auto';

    const zoomInBtn = document.createElement('button');
    zoomInBtn.className = 'minimap-btn';
    zoomInBtn.textContent = '+';
    zoomInBtn.title = t('Zoom in');
    zoomInBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (viewRadius > 1000) {
        viewRadius = Math.max(1000, viewRadius - 1000);
        forceRedraw();
      }
    });

    const zoomOutBtn = document.createElement('button');
    zoomOutBtn.className = 'minimap-btn';
    zoomOutBtn.textContent = '-';
    zoomOutBtn.title = t('Zoom out');
    zoomOutBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (viewRadius < 5000) {
        viewRadius = Math.min(5000, viewRadius + 1000);
        forceRedraw();
      }
    });

    controls.appendChild(zoomOutBtn);
    controls.appendChild(zoomInBtn);
    header.appendChild(controls);
    minimapContainer.appendChild(header);

    canvas = document.createElement('canvas');
    canvas.id = 'minimap-canvas';
    canvas.width = 180;
    canvas.height = 180;
    ctx = canvas.getContext('2d');
    minimapContainer.appendChild(canvas);

    // Append to ui-layer
    const uiLayer = document.getElementById('ui-layer');
    if (uiLayer) {
      uiLayer.appendChild(minimapContainer);
    } else {
      document.body.appendChild(minimapContainer);
    }

    log.info('🗺️ Minimap successfully loaded and initialized.');

    // Start game loop updater
    updateLoop();

    // Check if minimap should start enabled from URL parameter
    if (ChillFlightLogic.START_MINIMAP) {
      toggleMinimap(true);
    }
  }

  function forceRedraw() {
    lastUpdateX = Infinity;
    lastUpdateZ = Infinity;
  }

  function drawBackgroundHeightmap(px, pz) {
    // Re-read constants if they exist in environment
    constants.WATER_LEVEL = WATER_LEVEL;
    constants.MAP_WORLD_SIZE = MAP_WORLD_SIZE;
    constants.MAP_HEIGHT_SCALE = MAP_HEIGHT_SCALE;

    const imgData = bgCtx.createImageData(gridSize, gridSize);
    const data = imgData.data;

    const simplexInstance = simplex;
    if (!simplexInstance) return;

    const spacing = (viewRadius * 2) / (gridSize - 1);
    for (let gz = 0; gz < gridSize; gz++) {
      const wz = pz + (gz / (gridSize - 1) - 0.5) * viewRadius * 2;
      for (let gx = 0; gx < gridSize; gx++) {
        // Map grid coordinates to world coordinates (centered around player position)
        const wx = px + (gx / (gridSize - 1) - 0.5) * viewRadius * 2;
        let h;
        try {
          h = ChillFlightLogic.getElevation(wx, wz, simplexInstance, constants);
        } catch {
          h = 40;
        }
        bgHeights[gz * gridSize + gx] = h;
      }
    }

    for (let gz = 0; gz < gridSize; gz++) {
      const wz = pz + (gz / (gridSize - 1) - 0.5) * viewRadius * 2;
      for (let gx = 0; gx < gridSize; gx++) {
        const wx = px + (gx / (gridSize - 1) - 0.5) * viewRadius * 2;
        const cellIdx = gz * gridSize + gx;
        mapColor(bgHeights[cellIdx], wx, wz, simplexInstance, _color);
        shadeMapPixel(_color, bgHeights, cellIdx, gridSize, gridSize, spacing);

        const idx = cellIdx * 4;
        data[idx] = _color[0];
        data[idx + 1] = _color[1];
        data[idx + 2] = _color[2];
        data[idx + 3] = 255; // fully opaque
      }
    }

    bgCtx.putImageData(imgData, 0, 0);
  }

  function toggleMinimap(forceState) {
    if (typeof forceState === 'boolean') {
      minimapVisible = forceState;
    } else {
      minimapVisible = !minimapVisible;
    }

    if (minimapContainer) {
      if (minimapVisible && window.innerWidth > 1024) {
        minimapContainer.style.display = 'block';
        forceRedraw(); // Rebuild offscreen canvas immediately when shown
      } else {
        minimapContainer.style.display = 'none';
      }
    }

    if (minimapVisible) {
      updateUrlParams({minimap: 'true'}, ['miniMap', 'mapOverlay']);
    } else {
      updateUrlParams({}, ['minimap', 'miniMap', 'mapOverlay']);
    }
  }

  // Toggle minimap with the M shortcut key & handle fullscreen map keys
  window.addEventListener('keydown', (e) => {
    const active = document.activeElement;
    if (
      active &&
      (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')
    ) {
      return;
    }

    if (fsVisible) {
      if (e.key === 'm' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        closeFullscreenMap();
        return;
      }
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        fsViewRadius = Math.max(FS_MIN_RADIUS, fsViewRadius / 1.25);
        updateCoordsDisplay();
        renderFullscreenMap();
        updateFsMapUrlParams(true);
        return;
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        fsViewRadius = Math.min(FS_MAX_RADIUS, fsViewRadius * 1.25);
        updateCoordsDisplay();
        renderFullscreenMap();
        updateFsMapUrlParams(true);
        return;
      }
      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown'
      ) {
        e.preventDefault();
        stopPanInertia();
        const step = fsViewRadius * 0.2;
        if (e.key === 'ArrowLeft') fsViewCenterX -= step;
        else if (e.key === 'ArrowRight') fsViewCenterX += step;
        else if (e.key === 'ArrowUp') fsViewCenterZ -= step;
        else if (e.key === 'ArrowDown') fsViewCenterZ += step;
        updateCoordsDisplay();
        renderFullscreenMap();
        updateFsMapUrlParams(true);
        return;
      }
      if (active === fsCanvas && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        const minDim = Math.min(window.innerWidth, window.innerHeight);
        const unitsPerPixel = (fsViewRadius * 2) / minDim;
        const place = nearestLandmark(
          fsViewCenterX,
          fsViewCenterZ,
          SNAP_MOUSE * unitsPerPixel,
          onMap
        );
        setWarpPin(
          place
            ? {x: place.x, z: place.z, name: place.name}
            : {x: fsViewCenterX, z: fsViewCenterZ}
        );
        const warpBtn = document.getElementById('fullscreen-map-warp-btn');
        const waypointBtn = document.getElementById(
          'fullscreen-map-waypoint-btn'
        );
        const nextFocus = warpBtn && !warpBtn.hidden ? warpBtn : waypointBtn;
        nextFocus?.focus();
        return;
      }
    }

    // M opens the full map (closing it above); Shift+M toggles the minimap
    if (e.key === 'M' || (e.key === 'm' && e.shiftKey)) {
      toggleMinimap();
    } else if (e.key === 'm' && !fsVisible) {
      openFullscreenMap();
    }
  });

  function updateLoop() {
    requestAnimationFrame(updateLoop);

    // If minimap is hidden, skip all calculations to save CPU
    if (!minimapVisible) return;

    // Safety check: is game running and player spawned?
    if (!planeGroup) return;

    const px = planeGroup.position.x;
    const pz = planeGroup.position.z;
    const rotY = planeGroup.rotation.y;

    const now = performance.now();
    const distSq =
      (px - lastUpdateX) * (px - lastUpdateX) +
      (pz - lastUpdateZ) * (pz - lastUpdateZ);

    // Redraw heightmap if player moved > 40 units, zoom changed, or 300ms elapsed
    if (
      distSq > 1600 ||
      viewRadius !== lastUpdateZoom ||
      now - lastUpdateTime > 300
    ) {
      drawBackgroundHeightmap(px, pz);
      lastUpdateX = px;
      lastUpdateZ = pz;
      lastUpdateZoom = viewRadius;
      lastUpdateTime = now;
    }

    // Draw on visible canvas
    ctx.clearRect(0, 0, 180, 180);

    // Draw heightmap background, scaled up with smooth styling
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(bgCanvas, 0, 0, 180, 180);

    // Draw Grid Lines (subtle transparent overlay for retro-aviation style)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = 1;
    for (let i = 30; i < 180; i += 30) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 180);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(180, i);
      ctx.stroke();
    }

    // Draw landmarks if in range
    LANDMARKS.forEach((landmark) => {
      const dx = landmark.x - px;
      const dz = landmark.z - pz;
      if (Math.abs(dx) <= viewRadius && Math.abs(dz) <= viewRadius) {
        const cx = 90 + (dx / viewRadius) * 90;
        const cy = 90 + (dz / viewRadius) * 90;

        ctx.save();
        ctx.shadowColor = 'black';
        ctx.shadowBlur = 4;

        // Draw symbol shape background circle
        ctx.fillStyle = landmark.color;
        ctx.beginPath();
        ctx.arc(cx, cy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.25;
        ctx.stroke();

        // Draw symbol character inside the circle
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 8px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(landmark.symbol, cx, cy);

        // Draw name label below circle (Sentence case for UI labels)
        ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.font = '8px "Segoe UI", sans-serif';
        ctx.fillText(t(landmark.name), cx, cy - 8);
        ctx.restore();
      }
    });

    // The waypoint, held at the edge when it's further than the view
    const waypoint = getWaypoint();
    if (waypoint) {
      const dx = waypoint.x - px;
      const dz = waypoint.z - pz;
      const k = Math.min(
        1,
        (viewRadius * 0.92) / Math.max(Math.abs(dx), Math.abs(dz), 1)
      );
      const cx = 90 + ((dx * k) / viewRadius) * 90;
      const cy = 90 + ((dz * k) / viewRadius) * 90;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(8, 14, 24, 0.72)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(90, 90);
      ctx.lineTo(cx, cy);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 215, 0, 0.88)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.shadowColor = 'black';
      ctx.shadowBlur = 4;
      ctx.fillStyle = '#ffd700';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 6);
      ctx.lineTo(cx + 5, cy);
      ctx.lineTo(cx, cy + 6);
      ctx.lineTo(cx - 5, cy);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Friends flying with you, held at the edge like the waypoint
    for (const friend of friendsOnMap()) {
      const dx = friend.x - px;
      const dz = friend.z - pz;
      const k = Math.min(
        1,
        (viewRadius * 0.92) / Math.max(Math.abs(dx), Math.abs(dz), 1)
      );
      drawFriend(
        ctx,
        90 + ((dx * k) / viewRadius) * 90,
        90 + ((dz * k) / viewRadius) * 90,
        friend,
        0.6
      );
    }

    // Draw local player indicator in the center
    const canvasAngle = -rotY - Math.PI / 2;
    ctx.save();
    ctx.translate(90, 90);
    ctx.rotate(canvasAngle);

    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = 5;

    // Stylized paper airplane/flight icon
    ctx.fillStyle = '#ffd700'; // matching gold accent theme
    ctx.beginPath();
    ctx.moveTo(9, 0); // nose
    ctx.lineTo(-7, -7); // left wing tip
    ctx.lineTo(-4, 0); // tail inner
    ctx.lineTo(-7, 7); // right wing tip
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.restore();
  }

  // ============================================================
  // FULLSCREEN WORLD MAP IMPLEMENTATION
  // ============================================================

  const pauseOverlay = document.getElementById('pause-overlay');
  let fsOverlay = null;
  let fsCanvas = null;
  let fsCtx = null;
  let fsCoordsEl = null;

  let fsVisible = false;
  let fsViewCenterX = 0;
  let fsViewCenterZ = 0;
  let fsViewRadius = 7500;
  const FS_MIN_RADIUS = 1000;
  // Out to the whole world (the continent and the seas around it)
  const FS_MAX_RADIUS = 75000;

  const hasCustomMapCenter =
    ChillFlightLogic.START_MAP_X !== null ||
    ChillFlightLogic.START_MAP_Z !== null ||
    ChillFlightLogic.parsedMapLat !== null ||
    ChillFlightLogic.parsedMapLon !== null;

  const hasCustomMapZoom =
    ChillFlightLogic.START_MAP_ZOOM !== null &&
    !isNaN(ChillFlightLogic.START_MAP_ZOOM) &&
    ChillFlightLogic.START_MAP_ZOOM > 0;

  if (hasCustomMapZoom) {
    const rawZoom = ChillFlightLogic.START_MAP_ZOOM;
    if (rawZoom >= 100) {
      fsViewRadius = Math.max(FS_MIN_RADIUS, Math.min(FS_MAX_RADIUS, rawZoom));
    } else {
      fsViewRadius = Math.max(
        FS_MIN_RADIUS,
        Math.min(FS_MAX_RADIUS, 7500 / rawZoom)
      );
    }
  }

  if (hasCustomMapCenter) {
    if (
      ChillFlightLogic.START_MAP_X !== null &&
      !isNaN(ChillFlightLogic.START_MAP_X)
    ) {
      fsViewCenterX = ChillFlightLogic.START_MAP_X;
    } else if (ChillFlightLogic.parsedMapLon !== null) {
      fsViewCenterX = ChillFlightLogic.parsedMapLon * 5000;
    }

    if (
      ChillFlightLogic.START_MAP_Z !== null &&
      !isNaN(ChillFlightLogic.START_MAP_Z)
    ) {
      fsViewCenterZ = ChillFlightLogic.START_MAP_Z;
    } else if (ChillFlightLogic.parsedMapLat !== null) {
      fsViewCenterZ = -ChillFlightLogic.parsedMapLat * 5000;
    }
  }

  let fsAnimFrameId = null;
  let fsUrlUpdateTimer = null;

  function updateFsMapUrlParams(immediate = false) {
    if (!fsVisible) return;

    const performUpdate = () => {
      if (!fsVisible) return;
      const lat = -fsViewCenterZ / 5000;
      const lon = fsViewCenterX / 5000;

      const formatCoord = (val, isLatitude) => {
        const rounded = parseFloat(Math.abs(val).toFixed(3));
        if (rounded === 0) return '0';
        const dir = isLatitude ? (val >= 0 ? 'N' : 'S') : val >= 0 ? 'E' : 'W';
        return `${rounded}${dir}`;
      };

      const zoomLevel = parseFloat((7500 / fsViewRadius).toFixed(2));

      updateUrlParams(
        {
          fullscreenmap: 'true',
          mapLat: formatCoord(lat, true),
          mapLon: formatCoord(lon, false),
          mapZoom: zoomLevel.toString(),
        },
        [
          'fullscreenMap',
          'worldmap',
          'worldMap',
          'fullscreen-map',
          'world-map',
          'maplat',
          'maplon',
          'maplong',
          'mapLong',
          'mapX',
          'mapx',
          'mapZ',
          'mapz',
          'mapzoom',
          'zoom',
        ]
      );
    };

    if (immediate) {
      if (fsUrlUpdateTimer) {
        clearTimeout(fsUrlUpdateTimer);
        fsUrlUpdateTimer = null;
      }
      performUpdate();
    } else {
      if (fsUrlUpdateTimer) clearTimeout(fsUrlUpdateTimer);
      fsUrlUpdateTimer = setTimeout(() => {
        fsUrlUpdateTimer = null;
        performUpdate();
      }, 150);
    }
  }

  const activePointers = new Map();
  let prevPinchDist = null;
  let prevPanX = 0;
  let prevPanY = 0;
  let isDragging = false;

  // Inertial (kinetic) panning for the fullscreen world map
  const INERTIA_WINDOW_MS = 75;
  const INERTIA_STALE_MS = 60;
  const INERTIA_DECEL = 4.6; // exponential decay rate (1/s), ~0.926 per 60Hz frame
  const INERTIA_MIN_LAUNCH_SPEED = 80; // px/s
  const INERTIA_STOP_SPEED = 10; // px/s
  const INERTIA_MAX_SPEED = 3600; // px/s
  const INERTIA_CATCH_SPEED = 60; // px/s above which tapping catches glide without dropping a pin

  const panSamples = [];
  let panVelX = 0; // screen px/s
  let panVelY = 0; // screen px/s
  let fsLastFrameTime = 0;

  function stopPanInertia() {
    panVelX = 0;
    panVelY = 0;
  }

  function isPanCoasting() {
    return Math.hypot(panVelX, panVelY) > INERTIA_STOP_SPEED;
  }

  function recordPanSample(x, y, now) {
    panSamples.push({x, y, t: now});
    const cutoff = now - INERTIA_WINDOW_MS;
    while (panSamples.length > 2 && panSamples[0].t < cutoff) {
      panSamples.shift();
    }
  }

  function computeFlingVelocity(now) {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return null;
    }
    if (panSamples.length < 2) return null;
    const last = panSamples[panSamples.length - 1];
    if (now - last.t > INERTIA_STALE_MS) return null;

    const cutoff = now - INERTIA_WINDOW_MS;
    let first = panSamples[0];
    for (let i = 0; i < panSamples.length - 1; i++) {
      first = panSamples[i];
      if (first.t >= cutoff) break;
    }

    const dtMs = Math.max(now - first.t, 16);
    const vx = ((last.x - first.x) / dtMs) * 1000;
    const vy = ((last.y - first.y) / dtMs) * 1000;
    const speed = Math.hypot(vx, vy);
    if (speed < INERTIA_MIN_LAUNCH_SPEED) return null;
    if (speed > INERTIA_MAX_SPEED) {
      const scale = INERTIA_MAX_SPEED / speed;
      return {vx: vx * scale, vy: vy * scale};
    }
    return {vx, vy};
  }

  function formatLatLon(x, z) {
    const lat = -z / 5000;
    const lon = x / 5000;
    const latStr =
      lat === 0
        ? '0.0° Lat'
        : lat > 0
          ? `${lat.toFixed(1)}° N`
          : `${Math.abs(lat).toFixed(1)}° S`;
    const lonStr =
      lon === 0
        ? '0.0° Lon'
        : lon > 0
          ? `${lon.toFixed(1)}° E`
          : `${Math.abs(lon).toFixed(1)}° W`;
    return `${latStr}, ${lonStr}`;
  }

  function updateCoordsDisplay() {
    if (!fsCoordsEl) return;
    fsCoordsEl.textContent = formatLatLon(fsViewCenterX, fsViewCenterZ);
  }

  function resizeFsCanvas() {
    if (!fsCanvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (
      fsCanvas.width !== Math.round(w * dpr) ||
      fsCanvas.height !== Math.round(h * dpr)
    ) {
      fsCanvas.width = Math.round(w * dpr);
      fsCanvas.height = Math.round(h * dpr);
    }
  }

  const mapTiles = new MapTiles();
  // How many levels coarser than the sharp one can stand in for a tile
  // that isn't drawn yet
  const FALLBACK_LEVELS = 4;

  // Draws the map from cached tiles: each tile of the sharp level for this
  // zoom if it's drawn, else the matching piece of the nearest coarser tile
  // that is, so the view fills at once and sharpens as tiles arrive. Asks
  // for what's missing: a quick coarse level first, then the sharp tiles
  // from the middle out.
  function drawMapTiles(
    targetCtx,
    vMinX,
    vMinZ,
    unitsPerPixel,
    screenW,
    screenH,
    pixelRatio = 1
  ) {
    const level = MapTiles.levelFor(unitsPerPixel / pixelRatio);
    const tileWorld = TILE_PX * MapTiles.upp(level);
    const centerX = vMinX + (screenW * unitsPerPixel) / 2;
    const centerZ = vMinZ + (screenH * unitsPerPixel) / 2;
    const coarse = Math.min(MAX_LEVEL, level + 2);
    const wanted = [];
    const coarseWanted = new Map();
    let allCovered = true;
    targetCtx.imageSmoothingEnabled = true;
    targetCtx.imageSmoothingQuality = 'low';
    const tx0 = Math.floor(vMinX / tileWorld);
    const tz0 = Math.floor(vMinZ / tileWorld);
    const tx1 = Math.floor((vMinX + screenW * unitsPerPixel) / tileWorld);
    const tz1 = Math.floor((vMinZ + screenH * unitsPerPixel) / tileWorld);
    for (let tz = tz0; tz <= tz1; tz++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        // Whole screen pixels, each tile meeting the next, so no seams
        const x = Math.floor((tx * tileWorld - vMinX) / unitsPerPixel);
        const y = Math.floor((tz * tileWorld - vMinZ) / unitsPerPixel);
        const w =
          Math.floor(((tx + 1) * tileWorld - vMinX) / unitsPerPixel) - x;
        const h =
          Math.floor(((tz + 1) * tileWorld - vMinZ) / unitsPerPixel) - y;
        const tile = mapTiles.get(level, tx, tz);
        if (tile) {
          targetCtx.drawImage(tile, x, y, w, h);
          continue;
        }
        let hadFallback = false;
        const top = Math.min(MAX_LEVEL, level + FALLBACK_LEVELS);
        for (let up = level + 1; up <= top; up++) {
          const k = 2 ** (up - level);
          const atx = Math.floor(tx / k);
          const atz = Math.floor(tz / k);
          const parent = mapTiles.get(up, atx, atz);
          if (parent) {
            const sub = TILE_PX / k;
            targetCtx.drawImage(
              parent,
              (tx - atx * k) * sub,
              (tz - atz * k) * sub,
              sub,
              sub,
              x,
              y,
              w,
              h
            );
            hadFallback = true;
            break;
          }
        }
        if (!hadFallback) allCovered = false;
        const d = Math.hypot(
          (tx + 0.5) * tileWorld - centerX,
          (tz + 0.5) * tileWorld - centerZ
        );
        wanted.push([d, level, tx, tz]);
        const k = 2 ** (coarse - level);
        const ck = `${Math.floor(tx / k)}:${Math.floor(tz / k)}`;
        if (coarse > level && !coarseWanted.has(ck)) {
          coarseWanted.set(ck, [
            coarse,
            Math.floor(tx / k),
            Math.floor(tz / k),
          ]);
        }
      }
    }
    wanted.sort((a, b) => a[0] - b[0]);
    mapTiles.want([
      ...coarseWanted.values(),
      ...wanted.map(([, lvl, tx, tz]) => [lvl, tx, tz]),
    ]);
    return allCovered;
  }

  // Lightweight instant viewport preview shown underneath drawMapTiles on a
  // cold map open (before workers finish the first coarse/sharp tiles), so the
  // player never stares at a blank dark-blue screen. Rendered once on open
  // (~20 ms) only when at least one visible tile has neither a sharp nor coarse
  // cached tile, and cleared automatically as soon as tiles cover the view.
  const FS_PREVIEW_MAX_DIM = 64;
  const FS_PREVIEW_ELEV_OPTS = {ignoreRoads: true};
  let fsPreview = null; // {canvas, x0, z0, worldW, worldH, worldKey}
  let fsOpening = false;

  function currentMapWorldKey() {
    return `${ChillFlightLogic.WORLD_SEED}:${ChillFlightLogic.CONTINENT}:${ChillFlightLogic.customMap ? ChillFlightLogic.customMap.width : 0}`;
  }

  function hasTileCoverage(vMinX, vMinZ, unitsPerPixel, screenW, screenH) {
    const level = MapTiles.levelFor(unitsPerPixel);
    const tileWorld = TILE_PX * MapTiles.upp(level);
    const tx0 = Math.floor(vMinX / tileWorld);
    const tz0 = Math.floor(vMinZ / tileWorld);
    const tx1 = Math.floor((vMinX + screenW * unitsPerPixel) / tileWorld);
    const tz1 = Math.floor((vMinZ + screenH * unitsPerPixel) / tileWorld);
    const top = Math.min(MAX_LEVEL, level + FALLBACK_LEVELS);
    for (let tz = tz0; tz <= tz1; tz++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (mapTiles.get(level, tx, tz)) continue;
        let found = false;
        for (let up = level + 1; up <= top; up++) {
          const k = 2 ** (up - level);
          if (mapTiles.get(up, Math.floor(tx / k), Math.floor(tz / k))) {
            found = true;
            break;
          }
        }
        if (!found) return false;
      }
    }
    return true;
  }

  function buildFsPreview(centerX, centerZ, currentRadius, screenW, screenH) {
    if (!simplex || screenW <= 0 || screenH <= 0) {
      fsPreview = null;
      return;
    }
    const minDim = Math.min(screenW, screenH);
    const upp = (currentRadius * 2) / minDim;
    const visW = screenW * upp;
    const visH = screenH * upp;
    const vMinX = centerX - visW / 2;
    const vMinZ = centerZ - visH / 2;
    if (hasTileCoverage(vMinX, vMinZ, upp, screenW, screenH)) {
      fsPreview = null;
      return;
    }

    // Pad slightly so an immediate small pan stays covered while tiles stream in
    const pad = 1.15;
    const worldW = visW * pad;
    const worldH = visH * pad;
    const x0 = centerX - worldW / 2;
    const z0 = centerZ - worldH / 2;
    const scale = FS_PREVIEW_MAX_DIM / Math.max(screenW, screenH);
    const pw = Math.max(16, Math.round(screenW * scale));
    const ph = Math.max(16, Math.round(screenH * scale));
    const stepX = worldW / pw;
    const stepZ = worldH / ph;
    const spacing = (stepX + stepZ) * 0.5;

    constants.WATER_LEVEL = WATER_LEVEL;
    constants.MAP_WORLD_SIZE = MAP_WORLD_SIZE;
    constants.MAP_HEIGHT_SCALE = MAP_HEIGHT_SCALE;

    const previewCanvas = fsPreview?.canvas || document.createElement('canvas');
    previewCanvas.width = pw;
    previewCanvas.height = ph;
    const pCtx = previewCanvas.getContext('2d');
    const imgData = pCtx.createImageData(pw, ph);
    const data = imgData.data;

    // 1-px border all round for seamless relief hillshade
    const gw = pw + 2;
    const gh = ph + 2;
    const heights = new Float32Array(gw * gh);
    for (let r = 0; r < gh; r++) {
      const wz = z0 + (r - 0.5) * stepZ;
      for (let c = 0; c < gw; c++) {
        const wx = x0 + (c - 0.5) * stepX;
        let h;
        try {
          h = ChillFlightLogic.getElevation(
            wx,
            wz,
            simplex,
            constants,
            null,
            FS_PREVIEW_ELEV_OPTS
          );
        } catch {
          h = WATER_LEVEL;
        }
        heights[r * gw + c] = h;
      }
    }

    for (let r = 1; r < gh - 1; r++) {
      const wz = z0 + (r - 0.5) * stepZ;
      for (let c = 1; c < gw - 1; c++) {
        const wx = x0 + (c - 0.5) * stepX;
        const hIdx = r * gw + c;
        mapColor(heights[hIdx], wx, wz, simplex, _color);
        shadeMapPixel(_color, heights, hIdx, gw, gh, spacing);
        const out = ((r - 1) * pw + (c - 1)) * 4;
        data[out] = _color[0];
        data[out + 1] = _color[1];
        data[out + 2] = _color[2];
        data[out + 3] = 255;
      }
    }
    pCtx.putImageData(imgData, 0, 0);
    fsPreview = {
      canvas: previewCanvas,
      x0,
      z0,
      worldW,
      worldH,
      worldKey: currentMapWorldKey(),
    };
  }

  // Draws the tiles the map would open on now (around the plane, at the
  // current zoom) ahead of time, so the first open shows the map at once
  // instead of every map worker starting up and drawing while you wait.
  // Deferred until after the opening intro swoop so spawning the map worker
  // pool never competes with the first seconds of flight (unless the player
  // pauses, when CPU cores are idle), then runs every 10 seconds; cached tiles
  // cost nothing, and opening the map early still draws immediately on demand.
  const MAP_WARM_DELAY_MS = 6000;
  let mapWarmTimer = null;
  let mapWarmDelayTimer = null;
  function warmMapView() {
    if (fsVisible || fsOpening || !planeGroup || state.isLoadingUnseen) return;
    if (!mapWarmTimer) {
      mapWarmTimer = setInterval(warmMapView, 10000);
      // Size the canvas now too: it's a large allocation
      resizeFsCanvas();
    }
    const screenW = window.innerWidth;
    const screenH = window.innerHeight;
    const upp = (fsViewRadius * 2) / Math.min(screenW, screenH);
    const cx = planeGroup.position.x;
    const cz = planeGroup.position.z;
    // A level's tiles on screen, nearest the middle first
    const tilesAt = (level) => {
      const tileWorld = TILE_PX * MapTiles.upp(level);
      const tiles = [];
      const tx0 = Math.floor((cx - (screenW * upp) / 2) / tileWorld);
      const tx1 = Math.floor((cx + (screenW * upp) / 2) / tileWorld);
      const tz0 = Math.floor((cz - (screenH * upp) / 2) / tileWorld);
      const tz1 = Math.floor((cz + (screenH * upp) / 2) / tileWorld);
      for (let tz = tz0; tz <= tz1; tz++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          const d = Math.hypot(
            (tx + 0.5) * tileWorld - cx,
            (tz + 0.5) * tileWorld - cz
          );
          tiles.push([d, level, tx, tz]);
        }
      }
      return tiles.sort((a, b) => a[0] - b[0]).map((t) => t.slice(1));
    };
    // As drawMapTiles asks: a coarse level first, then the sharp one
    const level = MapTiles.levelFor(upp);
    const coarse = Math.min(MAX_LEVEL, level + 2);
    mapTiles.want([
      ...(coarse > level ? tilesAt(coarse) : []),
      ...tilesAt(level),
    ]);
  }
  hooks.warmMap = (immediate = false) => {
    if (immediate) {
      if (mapWarmDelayTimer) {
        clearTimeout(mapWarmDelayTimer);
        mapWarmDelayTimer = null;
      }
      warmMapView();
      return;
    }
    if (mapWarmTimer || mapWarmDelayTimer) return;
    mapWarmDelayTimer = setTimeout(() => {
      mapWarmDelayTimer = null;
      warmMapView();
    }, MAP_WARM_DELAY_MS);
  };

  function drawWorldMapViewport(
    targetCtx,
    screenW,
    screenH,
    centerX,
    centerZ,
    currentRadius,
    activePin,
    {uiScale = 1, lonLabelTop = 72, pixelRatio = 1, animatePulse = true} = {}
  ) {
    const minDim = Math.min(screenW, screenH);
    const worldUnitsPerPixel = (currentRadius * 2) / minDim;

    const visibleWorldW = screenW * worldUnitsPerPixel;
    const visibleWorldH = screenH * worldUnitsPerPixel;
    const vMinX = centerX - visibleWorldW / 2;
    const vMinZ = centerZ - visibleWorldH / 2;

    targetCtx.fillStyle = '#142a54';
    targetCtx.fillRect(0, 0, screenW, screenH);

    // 0.5 Instant cold-open preview underneath streaming tiles (cleared once
    // every visible tile has a sharp or coarse cached tile)
    if (
      pixelRatio === 1 &&
      fsPreview &&
      fsPreview.worldKey === currentMapWorldKey()
    ) {
      targetCtx.imageSmoothingEnabled = true;
      targetCtx.imageSmoothingQuality = 'low';
      targetCtx.drawImage(
        fsPreview.canvas,
        (fsPreview.x0 - vMinX) / worldUnitsPerPixel,
        (fsPreview.z0 - vMinZ) / worldUnitsPerPixel,
        fsPreview.worldW / worldUnitsPerPixel,
        fsPreview.worldH / worldUnitsPerPixel
      );
    }

    // 1. The map itself, from cached tiles (map-tiles.js): coarser levels
    // first, then the sharp level over them, so the view fills in at once
    // and sharpens as tiles arrive
    const allCovered = drawMapTiles(
      targetCtx,
      vMinX,
      vMinZ,
      worldUnitsPerPixel,
      screenW,
      screenH,
      pixelRatio
    );
    if (allCovered && pixelRatio === 1 && fsPreview) {
      fsPreview = null;
    }

    // 1.5 Land not yet charted today (?fog=1)
    drawCharting(
      targetCtx,
      vMinX,
      vMinZ,
      worldUnitsPerPixel,
      screenW,
      screenH,
      uiScale
    );

    // 2. Coordinate Grid Lines & Lat/Long Labels with Dynamic Step Scaling
    const LAT_SCALE = 5000;
    let gridStepDeg;
    if (visibleWorldW > 60000) {
      gridStepDeg = 5.0;
    } else if (visibleWorldW > 25000) {
      gridStepDeg = 2.0;
    } else if (visibleWorldW > 10000) {
      gridStepDeg = 1.0;
    } else if (visibleWorldW > 4000) {
      gridStepDeg = 0.5;
    } else {
      gridStepDeg = 0.2;
    }

    const stepUnits = gridStepDeg * LAT_SCALE;
    const prec = gridStepDeg < 0.5 ? 2 : gridStepDeg < 1 ? 1 : 0;
    const gridFontPx = Math.round(10 * uiScale);
    const gridHaloW = Math.max(2, 2.5 * uiScale);

    targetCtx.font = `${gridFontPx}px SFMono-Regular, Consolas, "Liberation Mono", Menlo, monospace`;
    targetCtx.lineJoin = 'round';

    // Horizontal latitude lines
    const startLatStep = Math.floor(vMinZ / stepUnits);
    const endLatStep = Math.ceil((vMinZ + visibleWorldH) / stepUnits);

    for (let s = startLatStep; s <= endLatStep; s++) {
      const lineZ = s * stepUnits;
      const lineY = (lineZ - vMinZ) / worldUnitsPerPixel;
      const lat = -s * gridStepDeg;

      const isEquator = Math.abs(lat) < 0.0001;
      targetCtx.lineWidth = 1;
      targetCtx.strokeStyle = isEquator
        ? 'rgba(255, 215, 0, 0.34)'
        : 'rgba(255, 255, 255, 0.1)';
      targetCtx.beginPath();
      targetCtx.moveTo(0, lineY);
      targetCtx.lineTo(screenW, lineY);
      targetCtx.stroke();

      const latLabel = isEquator
        ? t('0.0° (Equator)')
        : lat > 0
          ? `${lat.toFixed(prec)}° N`
          : `${Math.abs(lat).toFixed(prec)}° S`;
      targetCtx.textAlign = 'left';
      targetCtx.textBaseline = 'bottom';
      targetCtx.lineWidth = gridHaloW;
      targetCtx.strokeStyle = 'rgba(8, 14, 24, 0.8)';
      targetCtx.strokeText(latLabel, 14, lineY - 4);
      targetCtx.fillStyle = isEquator
        ? 'rgba(255, 220, 64, 0.9)'
        : 'rgba(255, 255, 255, 0.78)';
      targetCtx.fillText(latLabel, 14, lineY - 4);
    }

    // Vertical longitude lines
    const startLonStep = Math.floor(vMinX / stepUnits);
    const endLonStep = Math.ceil((vMinX + visibleWorldW) / stepUnits);

    for (let s = startLonStep; s <= endLonStep; s++) {
      const lineX = s * stepUnits;
      const screenX = (lineX - vMinX) / worldUnitsPerPixel;
      const lon = s * gridStepDeg;

      const isPrime = Math.abs(lon) < 0.0001;
      targetCtx.lineWidth = 1;
      targetCtx.strokeStyle = isPrime
        ? 'rgba(52, 152, 219, 0.34)'
        : 'rgba(255, 255, 255, 0.1)';
      targetCtx.beginPath();
      targetCtx.moveTo(screenX, 0);
      targetCtx.lineTo(screenX, screenH);
      targetCtx.stroke();

      const lonLabel = isPrime
        ? '0.0°'
        : lon > 0
          ? `${lon.toFixed(prec)}° E`
          : `${Math.abs(lon).toFixed(prec)}° W`;
      targetCtx.textAlign = 'center';
      targetCtx.textBaseline = 'top';
      targetCtx.lineWidth = gridHaloW;
      targetCtx.strokeStyle = 'rgba(8, 14, 24, 0.8)';
      targetCtx.strokeText(lonLabel, screenX, lonLabelTop);
      targetCtx.fillStyle = isPrime
        ? 'rgba(116, 198, 255, 0.9)'
        : 'rgba(255, 255, 255, 0.78)';
      targetCtx.fillText(lonLabel, screenX, lonLabelTop);
    }

    // 3. Landmarks (with LOD: compact pins at distance, full cards when zoomed in)
    const showFullLandmarks = visibleWorldW <= 30000;
    LANDMARKS.forEach((lm) => {
      // Hidden under the uncharted cloud (?fog=1), airports aside
      if (!onMap(lm)) return;
      const lx = (lm.x - vMinX) / worldUnitsPerPixel;
      const lz = (lm.z - vMinZ) / worldUnitsPerPixel;

      if (lx >= -60 && lx <= screenW + 60 && lz >= -60 && lz <= screenH + 60) {
        targetCtx.save();
        targetCtx.shadowColor = 'rgba(0, 0, 0, 0.8)';
        targetCtx.shadowBlur = 6;

        const pinRadius = (showFullLandmarks ? 10 : 7) * uiScale;
        targetCtx.fillStyle = lm.color;
        targetCtx.beginPath();
        targetCtx.arc(lx, lz, pinRadius, 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.strokeStyle = '#ffffff';
        targetCtx.lineWidth = (showFullLandmarks ? 1.75 : 1.25) * uiScale;
        targetCtx.stroke();

        if (showFullLandmarks) {
          targetCtx.fillStyle = '#ffffff';
          targetCtx.font = `bold ${Math.round(11 * uiScale)}px -apple-system, sans-serif`;
          targetCtx.textAlign = 'center';
          targetCtx.textBaseline = 'middle';
          targetCtx.fillText(lm.symbol, lx, lz);

          targetCtx.lineJoin = 'round';
          targetCtx.strokeStyle = 'rgba(8, 14, 24, 0.88)';
          targetCtx.lineWidth = 3 * uiScale;
          targetCtx.fillStyle = '#ffffff';
          targetCtx.font = `600 ${Math.round(12 * uiScale)}px Inter, -apple-system, sans-serif`;
          const lmName = t(lm.name);
          targetCtx.strokeText(lmName, lx, lz + 18 * uiScale);
          targetCtx.fillText(lmName, lx, lz + 18 * uiScale);

          const lmLat = -lm.z / 5000;
          const lmLon = lm.x / 5000;
          const lmCoordStr = `${Math.abs(lmLat).toFixed(1)}° ${lmLat >= 0 ? 'N' : 'S'}, ${Math.abs(lmLon).toFixed(1)}° ${lmLon >= 0 ? 'E' : 'W'}`;
          targetCtx.lineWidth = 2.5 * uiScale;
          targetCtx.fillStyle = 'rgba(255, 255, 255, 0.85)';
          targetCtx.font = `${gridFontPx}px SFMono-Regular, Consolas, "Liberation Mono", Menlo, monospace`;
          targetCtx.strokeText(lmCoordStr, lx, lz + 32 * uiScale);
          targetCtx.fillText(lmCoordStr, lx, lz + 32 * uiScale);
        }

        targetCtx.restore();
      }
    });

    // 3.2 Today's finds and the rumour's circle (unless ?explore=0)
    drawFinds(
      targetCtx,
      vMinX,
      vMinZ,
      worldUnitsPerPixel,
      screenW,
      screenH,
      uiScale,
      showFullLandmarks
    );

    // 3.3 Aviation route preview line from plane to waypoint / dropped pin
    const waypoint = getWaypoint();
    if (planeGroup && (waypoint || activePin)) {
      const px = planeGroup.position.x;
      const pz = planeGroup.position.z;
      const spx = (px - vMinX) / worldUnitsPerPixel;
      const spz = (pz - vMinZ) / worldUnitsPerPixel;
      const drawCourseLine = (dest, color, dash, badgeColor) => {
        const ddx = dest.x - px;
        const ddz = dest.z - pz;
        const worldDist = Math.hypot(ddx, ddz);
        if (worldDist < 50) return;
        const tx = (dest.x - vMinX) / worldUnitsPerPixel;
        const tz = (dest.z - vMinZ) / worldUnitsPerPixel;
        targetCtx.save();
        targetCtx.lineCap = 'round';
        targetCtx.setLineDash(dash.map((d) => d * uiScale));
        targetCtx.strokeStyle = 'rgba(8, 14, 24, 0.78)';
        targetCtx.lineWidth = 4.2 * uiScale;
        targetCtx.beginPath();
        targetCtx.moveTo(spx, spz);
        targetCtx.lineTo(tx, tz);
        targetCtx.stroke();
        targetCtx.strokeStyle = color;
        targetCtx.lineWidth = 2.0 * uiScale;
        targetCtx.stroke();
        targetCtx.setLineDash([]);

        // Clip segment into safe viewport interior so midpoint badge stays readable
        let t0 = 0;
        let t1 = 1;
        const sx = tx - spx;
        const sy = tz - spz;
        const padX = 56 * uiScale;
        const minY = Math.max(lonLabelTop + 22 * uiScale, 86 * uiScale);
        const maxY = screenH - 128 * uiScale;
        const clip = (p, q) => {
          if (Math.abs(p) < 1e-6) return q >= 0;
          const r = q / p;
          if (p < 0) {
            if (r > t1) return false;
            if (r > t0) t0 = r;
          } else {
            if (r < t0) return false;
            if (r < t1) t1 = r;
          }
          return true;
        };
        if (
          clip(-sx, spx - padX) &&
          clip(sx, screenW - padX - spx) &&
          clip(-sy, spz - minY) &&
          clip(sy, maxY - spz)
        ) {
          const visLen = Math.hypot(sx * (t1 - t0), sy * (t1 - t0));
          if (visLen > 78 * uiScale) {
            const tm = (t0 + t1) * 0.5;
            const mx = spx + sx * tm;
            const my = spz + sy * tm;
            const hdg =
              ((Math.round((Math.atan2(ddx, -ddz) * 180) / Math.PI) % 360) +
                360) %
              360;
            const hdgStr = String(hdg).padStart(3, '0');
            const label = `${formatDistance(worldDist)} · ${hdgStr}°`;
            targetCtx.font = `600 ${Math.round(11 * uiScale)}px SFMono-Regular, Consolas, "Liberation Mono", Menlo, monospace`;
            const tw = targetCtx.measureText(label).width;
            const bw = tw + 14 * uiScale;
            const bh = 20 * uiScale;
            const br = bh * 0.5;
            const bx = mx - bw * 0.5;
            const by = my - bh * 0.5;
            targetCtx.fillStyle = 'rgba(10, 18, 32, 0.84)';
            targetCtx.strokeStyle = badgeColor;
            targetCtx.lineWidth = 1.25 * uiScale;
            targetCtx.beginPath();
            targetCtx.roundRect(bx, by, bw, bh, br);
            targetCtx.fill();
            targetCtx.stroke();
            targetCtx.fillStyle = badgeColor;
            targetCtx.textAlign = 'center';
            targetCtx.textBaseline = 'middle';
            targetCtx.fillText(label, mx, my + 0.5 * uiScale);
          }
        }
        targetCtx.restore();
      };

      if (waypoint) {
        drawCourseLine(waypoint, 'rgba(255, 215, 0, 0.92)', [7, 5], '#ffd700');
      }
      if (
        activePin &&
        (!waypoint ||
          Math.hypot(activePin.x - waypoint.x, activePin.z - waypoint.z) > 25)
      ) {
        drawCourseLine(
          activePin,
          'rgba(255, 236, 158, 0.85)',
          [3, 5],
          '#ffec9e'
        );
      }
    }

    // 3.4 The waypoint: a gold diamond
    if (waypoint) {
      const wx = (waypoint.x - vMinX) / worldUnitsPerPixel;
      const wz = (waypoint.z - vMinZ) / worldUnitsPerPixel;
      const dy = 10 * uiScale;
      const dx = 8 * uiScale;
      targetCtx.save();
      targetCtx.shadowColor = 'rgba(0, 0, 0, 0.8)';
      targetCtx.shadowBlur = 6;
      targetCtx.fillStyle = '#ffd700';
      targetCtx.strokeStyle = '#1a1a1a';
      targetCtx.lineWidth = 1.5 * uiScale;
      targetCtx.beginPath();
      targetCtx.moveTo(wx, wz - dy);
      targetCtx.lineTo(wx + dx, wz);
      targetCtx.lineTo(wx, wz + dy);
      targetCtx.lineTo(wx - dx, wz);
      targetCtx.closePath();
      targetCtx.fill();
      targetCtx.stroke();
      targetCtx.restore();
    }

    // 3.5 The picked spot (warp or waypoint)
    if (activePin) {
      const wx = (activePin.x - vMinX) / worldUnitsPerPixel;
      const wz = (activePin.z - vMinZ) / worldUnitsPerPixel;
      const r = 11 * uiScale;
      const inner = 5 * uiScale;
      const outer = 17 * uiScale;
      targetCtx.save();
      targetCtx.shadowColor = 'rgba(0, 0, 0, 0.8)';
      targetCtx.shadowBlur = 6;
      targetCtx.strokeStyle = '#ffd700';
      targetCtx.lineWidth = 2.5 * uiScale;
      targetCtx.beginPath();
      targetCtx.arc(wx, wz, r, 0, Math.PI * 2);
      targetCtx.stroke();
      targetCtx.beginPath();
      targetCtx.moveTo(wx - outer, wz);
      targetCtx.lineTo(wx - inner, wz);
      targetCtx.moveTo(wx + inner, wz);
      targetCtx.lineTo(wx + outer, wz);
      targetCtx.moveTo(wx, wz - outer);
      targetCtx.lineTo(wx, wz - inner);
      targetCtx.moveTo(wx, wz + inner);
      targetCtx.lineTo(wx, wz + outer);
      targetCtx.stroke();
      targetCtx.restore();
    }

    // 3.6 Friends flying with you, with their names
    for (const friend of friendsOnMap()) {
      const fx = (friend.x - vMinX) / worldUnitsPerPixel;
      const fz = (friend.z - vMinZ) / worldUnitsPerPixel;
      if (fx < -20 || fx > screenW + 20 || fz < -20 || fz > screenH + 20) {
        continue;
      }
      drawFriend(targetCtx, fx, fz, friend, uiScale);
      targetCtx.save();
      targetCtx.font = `bold ${Math.round(10 * uiScale)}px Inter, -apple-system, sans-serif`;
      targetCtx.textAlign = 'center';
      targetCtx.fillStyle = '#ffffff';
      targetCtx.shadowColor = 'rgba(0,0,0,0.9)';
      targetCtx.shadowBlur = 4;
      targetCtx.fillText(
        friend.it ? t('{name} (it)', {name: friend.name}) : friend.name,
        fx,
        fz - 18 * uiScale
      );
      targetCtx.restore();
    }

    // 4. Player Plane Indicator
    if (planeGroup) {
      const px = planeGroup.position.x;
      const pz = planeGroup.position.z;
      const rotY = planeGroup.rotation.y;

      const screenPx = (px - vMinX) / worldUnitsPerPixel;
      const screenPz = (pz - vMinZ) / worldUnitsPerPixel;

      const isOnScreen =
        screenPx >= 20 &&
        screenPx <= screenW - 20 &&
        screenPz >= 20 &&
        screenPz <= screenH - 20;

      if (isOnScreen) {
        const pulseT = animatePulse ? (Date.now() % 1600) / 1600 : 0.35;
        const pulseR = (14 + pulseT * 26) * uiScale;
        const pulseAlpha = Math.max(0, 1 - pulseT) * 0.7;

        targetCtx.save();
        targetCtx.strokeStyle = `rgba(255, 215, 0, ${pulseAlpha})`;
        targetCtx.lineWidth = 2 * uiScale;
        targetCtx.beginPath();
        targetCtx.arc(screenPx, screenPz, pulseR, 0, Math.PI * 2);
        targetCtx.stroke();
        targetCtx.restore();

        const canvasAngle = -rotY - Math.PI / 2;
        targetCtx.save();
        targetCtx.translate(screenPx, screenPz);
        targetCtx.rotate(canvasAngle);
        targetCtx.scale(uiScale, uiScale);
        targetCtx.shadowColor = 'rgba(0, 0, 0, 0.8)';
        targetCtx.shadowBlur = 8;

        targetCtx.fillStyle = '#ffd700';
        targetCtx.beginPath();
        targetCtx.moveTo(14, 0);
        targetCtx.lineTo(-11, -11);
        targetCtx.lineTo(-6, 0);
        targetCtx.lineTo(-11, 11);
        targetCtx.closePath();
        targetCtx.fill();

        targetCtx.strokeStyle = '#ffffff';
        targetCtx.lineWidth = 1.75;
        targetCtx.stroke();
        targetCtx.restore();

        targetCtx.save();
        targetCtx.font = `bold ${Math.round(10 * uiScale)}px Inter, -apple-system, sans-serif`;
        targetCtx.textAlign = 'center';
        targetCtx.fillStyle = '#ffd700';
        targetCtx.shadowColor = 'rgba(0,0,0,0.9)';
        targetCtx.shadowBlur = 4;
        targetCtx.fillText(t('YOU'), screenPx, screenPz - 18 * uiScale);
        targetCtx.restore();
      } else {
        const dx = screenPx - screenW / 2;
        const dy = screenPz - screenH / 2;
        const angle = Math.atan2(dy, dx);
        const margin = 40;

        let edgeX = screenW / 2;
        let edgeY = screenH / 2;
        const halfW = screenW / 2 - margin;
        const halfH = screenH / 2 - margin;

        if (Math.abs(dx * halfH) > Math.abs(dy * halfW)) {
          edgeX += dx > 0 ? halfW : -halfW;
          edgeY += (dx > 0 ? halfW : -halfW) * (dy / dx);
        } else {
          edgeY += dy > 0 ? halfH : -halfH;
          edgeX += (dy > 0 ? halfH : -halfH) * (dx / dy);
        }

        targetCtx.save();
        targetCtx.translate(edgeX, edgeY);
        targetCtx.rotate(angle);
        targetCtx.scale(uiScale, uiScale);

        targetCtx.fillStyle = '#ffd700';
        targetCtx.shadowColor = 'rgba(0, 0, 0, 0.7)';
        targetCtx.shadowBlur = 6;
        targetCtx.beginPath();
        targetCtx.moveTo(10, 0);
        targetCtx.lineTo(-8, -7);
        targetCtx.lineTo(-4, 0);
        targetCtx.lineTo(-8, 7);
        targetCtx.closePath();
        targetCtx.fill();
        targetCtx.strokeStyle = '#ffffff';
        targetCtx.lineWidth = 1.5;
        targetCtx.stroke();
        targetCtx.restore();

        const distUnits = Math.hypot(px - centerX, pz - centerZ);
        const distLabel = IMPERIAL
          ? `${(distUnits * M_TO_MI).toFixed(1)} mi`
          : `${(distUnits / 1000).toFixed(1)} km`;
        targetCtx.save();
        targetCtx.font = `bold ${Math.round(9 * uiScale)}px Inter, -apple-system, sans-serif`;
        targetCtx.textAlign = 'center';
        targetCtx.fillStyle = '#ffd700';
        targetCtx.fillText(distLabel, edgeX, edgeY + 16 * uiScale);
        targetCtx.restore();
      }
    }
  }

  function renderFullscreenMap() {
    if (!fsVisible || !fsCtx) return;

    resizeFsCanvas();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const screenW = window.innerWidth;
    const screenH = window.innerHeight;

    fsCtx.save();
    fsCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawWorldMapViewport(
      fsCtx,
      screenW,
      screenH,
      fsViewCenterX,
      fsViewCenterZ,
      fsViewRadius,
      warpPin
    );
    fsCtx.restore();
  }

  let fsHasCenteredOnPlane = hasCustomMapCenter;

  function fsAnimationLoop(now) {
    if (!fsVisible) return;
    const frameTime = typeof now === 'number' ? now : performance.now();
    const dt =
      fsLastFrameTime > 0
        ? Math.min(Math.max((frameTime - fsLastFrameTime) / 1000, 0), 0.1)
        : 0;
    fsLastFrameTime = frameTime;

    if (!fsHasCenteredOnPlane && planeGroup) {
      fsViewCenterX = planeGroup.position.x;
      fsViewCenterZ = planeGroup.position.z;
      fsHasCenteredOnPlane = true;
      stopPanInertia();
      buildFsPreview(
        fsViewCenterX,
        fsViewCenterZ,
        fsViewRadius,
        window.innerWidth,
        window.innerHeight
      );
      updateCoordsDisplay();
      updateFsMapUrlParams(true);
    }

    if (!isDragging && activePointers.size === 0 && dt > 0) {
      const speed = Math.hypot(panVelX, panVelY);
      if (speed > INERTIA_STOP_SPEED) {
        const decay = Math.exp(-INERTIA_DECEL * dt);
        const factor = (1 - decay) / INERTIA_DECEL;
        const stepPxX = panVelX * factor;
        const stepPxY = panVelY * factor;
        const minDim = Math.min(window.innerWidth, window.innerHeight);
        if (minDim > 0) {
          const worldUnitsPerPixel = (fsViewRadius * 2) / minDim;
          fsViewCenterX -= stepPxX * worldUnitsPerPixel;
          fsViewCenterZ -= stepPxY * worldUnitsPerPixel;
        }
        panVelX *= decay;
        panVelY *= decay;
        if (Math.hypot(panVelX, panVelY) <= INERTIA_STOP_SPEED) {
          stopPanInertia();
          updateFsMapUrlParams(true);
        }
        updateCoordsDisplay();
      } else if (speed > 0) {
        stopPanInertia();
        updateFsMapUrlParams(true);
      }
    }

    renderFullscreenMap();
    fsAnimFrameId = requestAnimationFrame(fsAnimationLoop);
  }

  let fsOpenedFromPause = false;

  // The game pauses while the map is open, and closing it goes back to
  // flying (or back to #pause-overlay when closed via Back after opening from
  // Pause).
  function openFullscreenMap() {
    if (fsVisible) return;
    fsOpenedFromPause = Boolean(
      state.isPaused &&
      pauseOverlay &&
      getComputedStyle(pauseOverlay).display !== 'none'
    );
    trackScreen('map');
    fsOpening = true;
    try {
      if (!state.isPaused) togglePause();
    } finally {
      fsOpening = false;
    }
    // The pause menu sits under the map, and its blurred backdrop would
    // still be redrawn every frame
    if (pauseOverlay) pauseOverlay.classList.add('under-map');
    initFullscreenMap();
    fsVisible = true;
    stopPanInertia();
    panSamples.length = 0;
    fsLastFrameTime = performance.now();
    if (fsOverlay) {
      fsOverlay.style.display = 'block';
    }
    if (!hasCustomMapCenter) {
      if (planeGroup) {
        fsViewCenterX = planeGroup.position.x;
        fsViewCenterZ = planeGroup.position.z;
        fsHasCenteredOnPlane = true;
      } else {
        fsHasCenteredOnPlane = false;
      }
    } else {
      fsHasCenteredOnPlane = true;
    }
    updateCoordsDisplay();
    updateWarpPanel();
    resizeFsCanvas();
    buildFsPreview(
      fsViewCenterX,
      fsViewCenterZ,
      fsViewRadius,
      window.innerWidth,
      window.innerHeight
    );
    renderFullscreenMap();
    if (fsAnimFrameId) cancelAnimationFrame(fsAnimFrameId);
    fsAnimFrameId = requestAnimationFrame(fsAnimationLoop);

    updateFsMapUrlParams(true);
  }

  // --- WARP AND WAYPOINT ---
  // Tap a spot on the map to pin it, then "Warp here" moves the plane there,
  // 400 units above the ground, keeping its heading and speed, or "Set
  // waypoint" marks it to fly to (waypoint.js). A tap near a landmark or
  // airport picks that place, by name (and for an airport, who's there), and
  // warping there arrives in view of it: lined up on final approach to an
  // airport, or back from a landmark, facing it (arrivalAt in landmarks.js).
  // With no pin, the panel offers to clear the waypoint.
  let warpPin = null; // {x, z, name}
  // How far (pixels) a tap may move and still count as one: fingers wobble
  // more than a mouse
  const TAP_SLOP_MOUSE = 6;
  const TAP_SLOP_TOUCH = 14;
  const TAP_TIME = 400; // ms
  // How close (pixels) to a place's pin a tap picks the place
  const SNAP_MOUSE = 14;
  const SNAP_TOUCH = 24;
  let tapStart = null;

  // "Doug is here", "Ray is here · one more to meet", "Someone to meet
  // here": who's at the airport called name, by name once you've met them
  // (as on the People screen)
  function whoIsHere(name) {
    const here = PEOPLE.filter((p) => p.airport === name);
    const names = here
      .filter((p) => progress.met[p.name])
      .map((p) => t(p.name));
    const unmet = here.length - names.length;
    if (!names.length) {
      if (!unmet) return '';
      return unmet === 1
        ? t('Someone to meet here')
        : t('{n} people to meet here', {n: unmet});
    }
    const list = joinList(names);
    const who = `${list[0].toUpperCase()}${list.slice(1)}`;
    const met =
      names.length === 1
        ? t('{who} is here', {who})
        : t('{who} are here', {who});
    if (!unmet) return met;
    const more =
      unmet === 1 ? t('one more to meet') : t('{n} more to meet', {n: unmet});
    return `${met} · ${more}`;
  }

  // Category filters toggled from the fullscreen map header legend chips
  const mapFilters = {airport: true, town: true, landmark: true};
  function landmarkKind(lm) {
    if (lm.color === AIRPORT_COLOR) return 'airport';
    if (lm.color === TOWN_COLOR) return 'town';
    return 'landmark';
  }

  // Whether the map shows a landmark: respects header category filters and,
  // under the uncharted cloud (?fog=1), keeps only airports visible
  function onMap(lm) {
    if (!mapFilters[landmarkKind(lm)]) return false;
    return lm.color === AIRPORT_COLOR || isCharted(lm.x, lm.z);
  }
  // With ?fog=1 you can only warp to land you've charted today
  function canWarpTo(spot) {
    return !!spot && !inGameMode() && isCharted(spot.x, spot.z);
  }

  function setWarpPin(pin) {
    warpPin = pin;
    if (pin) uiImpactHaptic('LIGHT');
    updateWarpPanel();
    renderFullscreenMap();
  }

  function updateWarpPanel() {
    const waypoint = getWaypoint();
    const spot = warpPin || waypoint;
    const panel = document.getElementById('fullscreen-map-warp');
    if (panel) panel.hidden = !spot;
    if (!spot) return;
    const name = document.getElementById('fullscreen-map-warp-name');
    if (name) {
      name.hidden = !spot.name;
      name.textContent = spot.name ? t(spot.name) : '';
    }
    const coords = document.getElementById('fullscreen-map-warp-coords');
    if (coords) {
      const baseWhere = formatLatLon(spot.x, spot.z);
      const dist = planeGroup
        ? Math.hypot(
            spot.x - planeGroup.position.x,
            spot.z - planeGroup.position.z
          )
        : 0;
      const where =
        dist >= 50 ? `${baseWhere} · ${formatDistance(dist)}` : baseWhere;
      coords.textContent = warpPin ? where : t('Waypoint {where}', {where});
    }
    const people = document.getElementById('fullscreen-map-warp-people');
    if (people) {
      people.textContent =
        warpPin && !inGameMode() && !canWarpTo(warpPin)
          ? t('Fly there first to warp here')
          : spot.name
            ? whoIsHere(spot.name)
            : '';
      people.hidden = !people.textContent;
    }
    const waypointBtn = document.getElementById('fullscreen-map-waypoint-btn');
    if (waypointBtn) {
      waypointBtn.textContent = warpPin
        ? t('Set waypoint')
        : t('Clear waypoint');
    }
    for (const id of [
      'fullscreen-map-warp-btn',
      'fullscreen-map-warp-cancel',
    ]) {
      const btn = document.getElementById(id);
      if (btn) btn.hidden = !warpPin;
    }
    // No warping during a multiplayer game; the pin can still be a waypoint
    const warpBtn = document.getElementById('fullscreen-map-warp-btn');
    if (warpBtn && inGameMode()) warpBtn.hidden = true;
    // Uncharted land (?fog=1): greyed out
    if (warpBtn) warpBtn.disabled = !!warpPin && !canWarpTo(warpPin);
  }

  function groundAt(x, z) {
    try {
      return Math.max(
        WATER_LEVEL,
        ChillFlightLogic.getElevation(x, z, simplex, constants)
      );
    } catch {
      return WATER_LEVEL;
    }
  }

  function warpTo(place) {
    uiImpactHaptic('MEDIUM');
    trackWarp(place.name);
    const from = planeGroup.position;
    // A buggy parks close by instead (buggyArrivalAt)
    if (activePlaneType === 'buggy') {
      const at = buggyArrivalAt(
        place,
        from.x,
        from.z,
        planeGroup.rotation.y,
        groundAt
      );
      movePlane(at.x, at.y, at.z, at.yaw, 0);
      hooks.parkBuggy?.();
      log.info(
        `[Warp] Buggy to ${place.name ? `${place.name}, ` : ''}X = ${at.x.toFixed(0)}, Z = ${at.z.toFixed(0)}`
      );
      return;
    }
    const {x, y, z, yaw, speed} = arrivalAt(place, from.x, from.z, groundAt);
    // The approach speed suits the seaplane; others fly it in proportion to
    // the speed they hold their height at
    const approach =
      speed === undefined
        ? undefined
        : (speed * planeHandling().levelKts) / 100;
    movePlane(x, y, z, yaw, approach);
    log.info(
      `[Warp] To ${place.name ? `${place.name}, ` : ''}X = ${x.toFixed(0)}, Z = ${z.toFixed(0)} (${formatLatLon(x, z)})`
    );
  }

  // Moves the plane to x, y, z, facing `yaw` and flying at `speed` (a speed
  // multiplier) when given; also flying to a friend (multiplayer.js) or
  // through an alien portal wormhole (`keepAttitude` preserves pitch & roll).
  function movePlane(x, y, z, yaw, speed, keepAttitude = false) {
    hooks.leaveRide?.();
    const from = planeGroup.position.clone();
    const turn = yaw === undefined ? 0 : yaw - planeGroup.rotation.y;
    planeGroup.position.set(x, y, z);
    if (yaw !== undefined) {
      if (keepAttitude) {
        planeGroup.rotation.y = yaw;
      } else {
        planeGroup.rotation.set(0, yaw, 0);
      }
      state._nextYaw = yaw;
    }
    if (!keepAttitude) {
      hooks.resetManeuvers?.();
    }
    if (speed !== undefined) {
      state.flightSpeedMultiplier = speed;
      state.targetFlightSpeed = speed;
    }
    // Move the camera and its tracking targets with the plane (turning with
    // it), so it doesn't sweep across the world to catch up
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const activeCam = state.isVRPresenting ? cameraDolly : camera;
    for (const v of [
      activeCam.position,
      _currentLookTarget,
      _virtualCameraPos,
      _virtualLookTarget,
    ]) {
      const ox = v.x - from.x;
      const oz = v.z - from.z;
      v.x = x + ox * cos + oz * sin;
      v.y += y - from.y;
      v.z = z - ox * sin + oz * cos;
    }
    if (state.isVRPresenting) {
      cameraDolly.up.set(0, 1, 0);
      cameraDolly.lookAt(_currentLookTarget);
    } else {
      camera.lookAt(_currentLookTarget);
    }
    if (state._cinematicStableHeading !== null) {
      state._cinematicStableHeading += turn;
    }
    syncCameraAfterTeleport();
    // The jump isn't distance flown
    if (state.previousPosition)
      state.previousPosition.copy(planeGroup.position);
    updateChunks();
  }
  hooks.movePlane = movePlane;

  function closeFullscreenMap(options = {}) {
    if (!fsVisible) return;

    const vrOnly = Boolean(state.vrOnlyFlow && !state.isVRPresenting);
    const quiet = Boolean(options?.quiet);
    const returnToPause = Boolean(options?.returnToPause && fsOpenedFromPause);
    const shouldEnterVR =
      !quiet && !returnToPause && Boolean(options?.enterVR || vrOnly);

    suppressPauseClick(500);

    fsVisible = false;
    fsOpenedFromPause = false;
    trackScreen(returnToPause || vrOnly ? 'pause' : 'flight');
    setWarpPin(null);
    if (pauseOverlay) {
      pauseOverlay.classList.remove('under-map');
      if (returnToPause) pauseOverlay.style.display = 'flex';
    }
    if (state.isPaused && !vrOnly && !quiet && !returnToPause) togglePause();
    if (fsOverlay) {
      fsOverlay.style.display = 'none';
    }
    if (fsAnimFrameId) {
      cancelAnimationFrame(fsAnimFrameId);
      fsAnimFrameId = null;
    }
    if (fsUrlUpdateTimer) {
      clearTimeout(fsUrlUpdateTimer);
      fsUrlUpdateTimer = null;
    }
    activePointers.clear();
    isDragging = false;
    prevPinchDist = null;
    stopPanInertia();
    panSamples.length = 0;
    fsLastFrameTime = 0;
    fsPreview = null;

    updateUrlParams({}, [
      'fullscreenmap',
      'fullscreenMap',
      'worldmap',
      'worldMap',
      'fullscreen-map',
      'world-map',
      'mapLat',
      'maplat',
      'mapLon',
      'maplon',
      'mapLong',
      'maplong',
      'mapX',
      'mapx',
      'mapZ',
      'mapz',
      'mapZoom',
      'mapzoom',
      'zoom',
    ]);

    if (shouldEnterVR) {
      hooks.enterVR?.();
    }
  }

  let fsInitialized = false;
  function initFullscreenMap() {
    if (fsInitialized) return;
    fsOverlay = document.getElementById('fullscreen-map-overlay');
    fsCanvas = document.getElementById('fullscreen-map-canvas');
    fsCoordsEl = document.getElementById('fullscreen-map-coords');
    if (!fsOverlay || !fsCanvas) return;

    fsCtx = fsCanvas.getContext('2d');

    const attachButtonAction = (btn, action) => {
      if (!btn) return;
      let lastTrigger = 0;
      const handleAction = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const now = Date.now();
        if (now - lastTrigger < 350) return;
        lastTrigger = now;
        action(e);
      };
      btn.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
      });
      btn.addEventListener(
        'touchstart',
        (e) => {
          e.stopPropagation();
        },
        {passive: true}
      );
      btn.addEventListener('touchend', handleAction);
      btn.addEventListener('click', handleAction);
    };

    attachButtonAction(
      document.getElementById('fullscreen-map-resume-btn'),
      () => closeFullscreenMap()
    );
    attachButtonAction(document.getElementById('fullscreen-map-vr-btn'), () =>
      closeFullscreenMap({enterVR: true})
    );

    attachButtonAction(
      document.getElementById('fullscreen-map-warp-btn'),
      () => {
        if (!canWarpTo(warpPin)) return;
        warpTo(warpPin);
        // Straight into flight at the new spot
        closeFullscreenMap();
      }
    );
    attachButtonAction(
      document.getElementById('fullscreen-map-waypoint-btn'),
      () => {
        if (!warpPin) {
          // Clearing a job's waypoint drops the job
          cancelJob();
          clearWaypoint();
          updateWarpPanel();
          renderFullscreenMap();
          return;
        }
        const {x, z, name} = warpPin;
        setWaypoint(x, groundAt(x, z), z, {name});
        // Back to flight to head there
        closeFullscreenMap();
      }
    );
    attachButtonAction(
      document.getElementById('fullscreen-map-warp-cancel'),
      () => setWarpPin(null)
    );

    const recenterBtn = document.getElementById('fullscreen-map-recenter-btn');
    attachButtonAction(recenterBtn, () => {
      if (planeGroup) {
        stopPanInertia();
        fsViewCenterX = planeGroup.position.x;
        fsViewCenterZ = planeGroup.position.z;
        updateCoordsDisplay();
        renderFullscreenMap();
        updateFsMapUrlParams(true);
      }
    });

    const filterGroup = document.getElementById('fullscreen-map-filters');
    if (filterGroup) {
      filterGroup.querySelectorAll('[data-map-filter]').forEach((chip) => {
        const kind = chip.getAttribute('data-map-filter');
        if (!kind || !(kind in mapFilters)) return;
        attachButtonAction(chip, () => {
          mapFilters[kind] = !mapFilters[kind];
          chip.classList.toggle('active', mapFilters[kind]);
          chip.setAttribute('aria-pressed', String(mapFilters[kind]));
          uiImpactHaptic('LIGHT');
          renderFullscreenMap();
        });
      });
    }

    // Pointer events for mobile pinch-zoom and drag-to-pan (with inertial fling)
    fsCanvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const now = performance.now();
      const caughtInertia = Math.hypot(panVelX, panVelY) > INERTIA_CATCH_SPEED;
      stopPanInertia();
      panSamples.length = 0;

      activePointers.set(e.pointerId, {x: e.clientX, y: e.clientY});
      if (typeof fsCanvas.setPointerCapture === 'function') {
        try {
          fsCanvas.setPointerCapture(e.pointerId);
        } catch (err) {
          console.debug('Pointer capture not available', err);
        }
      }
      fsCanvas.classList.add('dragging');
      tapStart =
        activePointers.size === 1 && !caughtInertia
          ? {
              x: e.clientX,
              y: e.clientY,
              t: now,
              slop: e.pointerType === 'mouse' ? TAP_SLOP_MOUSE : TAP_SLOP_TOUCH,
              snap: e.pointerType === 'mouse' ? SNAP_MOUSE : SNAP_TOUCH,
            }
          : null;

      if (activePointers.size === 1) {
        isDragging = true;
        prevPanX = e.clientX;
        prevPanY = e.clientY;
        recordPanSample(e.clientX, e.clientY, now);
      } else if (activePointers.size === 2) {
        isDragging = false;
        const pts = Array.from(activePointers.values());
        prevPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        prevPanX = (pts[0].x + pts[1].x) / 2;
        prevPanY = (pts[0].y + pts[1].y) / 2;
      }
    });

    const handlePointerMove = (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, {x: e.clientX, y: e.clientY});

      const screenW = window.innerWidth;
      const screenH = window.innerHeight;
      const minDim = Math.min(screenW, screenH);
      const worldUnitsPerPixel = (fsViewRadius * 2) / minDim;

      if (activePointers.size === 1 && isDragging) {
        const dx = e.clientX - prevPanX;
        const dy = e.clientY - prevPanY;
        prevPanX = e.clientX;
        prevPanY = e.clientY;

        fsViewCenterX -= dx * worldUnitsPerPixel;
        fsViewCenterZ -= dy * worldUnitsPerPixel;
        recordPanSample(e.clientX, e.clientY, performance.now());

        updateCoordsDisplay();

        renderFullscreenMap();
        updateFsMapUrlParams(false);
      } else if (activePointers.size >= 2) {
        panSamples.length = 0;
        const pts = Array.from(activePointers.values());
        const currDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);

        if (prevPinchDist && prevPinchDist > 0 && currDist > 0) {
          const zoomRatio = currDist / prevPinchDist;
          fsViewRadius = Math.max(
            FS_MIN_RADIUS,
            Math.min(FS_MAX_RADIUS, fsViewRadius / zoomRatio)
          );
        }
        prevPinchDist = currDist;

        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const dx = midX - prevPanX;
        const dy = midY - prevPanY;
        prevPanX = midX;
        prevPanY = midY;

        fsViewCenterX -= dx * worldUnitsPerPixel;
        fsViewCenterZ -= dy * worldUnitsPerPixel;

        updateCoordsDisplay();
        renderFullscreenMap();
        updateFsMapUrlParams(false);
      }
    };

    const handlePointerUp = (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.delete(e.pointerId);
      if (typeof fsCanvas.releasePointerCapture === 'function') {
        try {
          fsCanvas.releasePointerCapture(e.pointerId);
        } catch (err) {
          console.debug('Release pointer capture not available', err);
        }
      }

      if (activePointers.size === 1) {
        const p = activePointers.values().next().value;
        prevPanX = p.x;
        prevPanY = p.y;
        isDragging = true;
        prevPinchDist = null;
        stopPanInertia();
        panSamples.length = 0;
        recordPanSample(p.x, p.y, performance.now());
      } else if (activePointers.size === 0) {
        isDragging = false;
        prevPinchDist = null;
        fsCanvas.classList.remove('dragging');
        const now = performance.now();
        // A tap (not a drag or cancel) pins that spot
        const wasTap =
          e.type !== 'pointercancel' &&
          Boolean(
            tapStart &&
            Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) <
              tapStart.slop &&
            now - tapStart.t < TAP_TIME
          );
        if (wasTap) {
          const vpW = window.innerWidth;
          const vpH = window.innerHeight;
          const minDim = Math.min(vpW, vpH);
          const unitsPerPixel = (fsViewRadius * 2) / minDim;
          const x = fsViewCenterX + (e.clientX - vpW / 2) * unitsPerPixel;
          const z = fsViewCenterZ + (e.clientY - vpH / 2) * unitsPerPixel;
          const place = nearestLandmark(
            x,
            z,
            tapStart.snap * unitsPerPixel,
            onMap
          );
          setWarpPin(
            place ? {x: place.x, z: place.z, name: place.name} : {x, z}
          );
          stopPanInertia();
        } else if (e.type === 'pointerup') {
          const vel = computeFlingVelocity(now);
          if (vel) {
            panVelX = vel.vx;
            panVelY = vel.vy;
            fsLastFrameTime = now;
          } else {
            stopPanInertia();
          }
        } else {
          stopPanInertia();
        }
        panSamples.length = 0;
        tapStart = null;
        renderFullscreenMap();
        updateFsMapUrlParams(!isPanCoasting());
      }
    };

    fsCanvas.addEventListener('pointermove', handlePointerMove);
    fsCanvas.addEventListener('pointerup', handlePointerUp);
    fsCanvas.addEventListener('pointercancel', handlePointerUp);

    // Desktop mouse wheel zoom
    fsCanvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY > 0 ? 1.15 : 0.87;
        fsViewRadius = Math.max(
          FS_MIN_RADIUS,
          Math.min(FS_MAX_RADIUS, fsViewRadius * factor)
        );
        updateCoordsDisplay();
        renderFullscreenMap();
        updateFsMapUrlParams(false);
      },
      {passive: false}
    );

    // Double-click/tap zoom in
    fsCanvas.addEventListener('dblclick', (e) => {
      e.preventDefault();
      stopPanInertia();
      const screenW = window.innerWidth;
      const screenH = window.innerHeight;
      const minDim = Math.min(screenW, screenH);
      const worldUnitsPerPixel = (fsViewRadius * 2) / minDim;

      const clickDx = e.clientX - screenW / 2;
      const clickDy = e.clientY - screenH / 2;
      fsViewCenterX += clickDx * worldUnitsPerPixel * 0.4;
      fsViewCenterZ += clickDy * worldUnitsPerPixel * 0.4;

      fsViewRadius = Math.max(FS_MIN_RADIUS, fsViewRadius / 1.5);
      updateCoordsDisplay();
      renderFullscreenMap();
      updateFsMapUrlParams(true);
    });

    window.addEventListener('resize', () => {
      if (fsVisible) {
        resizeFsCanvas();
        renderFullscreenMap();
      }
    });

    fsInitialized = true;
  }

  // --- IN-VR 3D WORLD MAP ---
  // Draws onto the floating 3D VR pause card (vr-manager.js) so Quest / WebXR
  // players can pan, zoom, pick landmarks, warp, and set or clear waypoints
  // without ending their immersive XR session.
  let vrCenterX = 0;
  let vrCenterZ = 0;
  let vrViewRadius = 7500;
  let vrPin = null; // {x, z, name?}
  const SNAP_VR = 26;

  hooks.vrMap = {
    open() {
      if (planeGroup) {
        vrCenterX = planeGroup.position.x;
        vrCenterZ = planeGroup.position.z;
      }
      vrPin = null;
      trackScreen('map');
    },
    close() {
      vrPin = null;
    },
    pan(nx, ny, dt) {
      if (!nx && !ny) return false;
      const step = vrViewRadius * 1.65 * dt;
      vrCenterX += nx * step;
      vrCenterZ -= ny * step;
      return true;
    },
    zoomByFactor(factor) {
      const next = Math.max(
        FS_MIN_RADIUS,
        Math.min(FS_MAX_RADIUS, vrViewRadius * factor)
      );
      if (Math.abs(next - vrViewRadius) < 1e-3) return false;
      vrViewRadius = next;
      return true;
    },
    recenter() {
      if (!planeGroup) return false;
      vrCenterX = planeGroup.position.x;
      vrCenterZ = planeGroup.position.z;
      return true;
    },
    pickViewport(normX, normY, vpW, vpH) {
      const minDim = Math.min(vpW, vpH);
      const unitsPerPixel = (vrViewRadius * 2) / minDim;
      const x = vrCenterX + normX * vpW * unitsPerPixel;
      const z = vrCenterZ + normY * vpH * unitsPerPixel;
      const place = nearestLandmark(x, z, SNAP_VR * unitsPerPixel, onMap);
      vrPin = place ? {x: place.x, z: place.z, name: place.name} : {x, z};
      return true;
    },
    clearPin() {
      if (!vrPin) return false;
      vrPin = null;
      return true;
    },
    applyWarp() {
      if (!canWarpTo(vrPin)) return false;
      warpTo(vrPin);
      vrPin = null;
      return true;
    },
    applyWaypoint() {
      if (!vrPin) {
        if (!getWaypoint()) return {acted: false, resumeFlight: false};
        cancelJob();
        clearWaypoint();
        return {acted: true, resumeFlight: false};
      }
      const {x, z, name} = vrPin;
      setWaypoint(x, groundAt(x, z), z, {name});
      vrPin = null;
      return {acted: true, resumeFlight: true};
    },
    getHitContext() {
      return {
        hasPin: Boolean(vrPin),
        hasWaypoint: Boolean(getWaypoint()),
        canWarp: !inGameMode(),
      };
    },
    getRenderSignature() {
      const wp = getWaypoint();
      return {
        sig: `${mapTiles.version}:${vrPin ? `${vrPin.x.toFixed(1)},${vrPin.z.toFixed(1)}` : ''}:${wp ? `${wp.x.toFixed(1)},${wp.z.toFixed(1)}` : ''}:${!inGameMode()}`,
        hasFriends: friendsOnMap().length > 0,
      };
    },
    getOverlayInfo() {
      const waypoint = getWaypoint();
      const spot = vrPin || waypoint;
      const canWarp = !inGameMode();
      if (!spot) {
        return {
          centerCoords: formatLatLon(vrCenterX, vrCenterZ),
          hasPin: false,
          hasWaypoint: false,
          canWarp,
          spotName: '',
          spotCoords: '',
          spotPeople: '',
        };
      }
      const where = formatLatLon(spot.x, spot.z);
      return {
        centerCoords: formatLatLon(vrCenterX, vrCenterZ),
        hasPin: Boolean(vrPin),
        hasWaypoint: Boolean(waypoint),
        canWarp,
        spotName: spot.name ? t(spot.name) : '',
        spotCoords: vrPin ? where : t('Waypoint {where}', {where}),
        spotPeople: spot.name ? whoIsHere(spot.name) : '',
      };
    },
    drawViewport(targetCtx, vpW, vpH, pixelRatio = 1.25) {
      drawWorldMapViewport(
        targetCtx,
        vpW,
        vpH,
        vrCenterX,
        vrCenterZ,
        vrViewRadius,
        vrPin,
        {
          uiScale: 1.28,
          lonLabelTop: 10,
          pixelRatio,
          animatePulse: false,
        }
      );
    },
  };

  // APIs for modules that load earlier (see hooks.js)
  hooks.fullscreenMap = {
    open: openFullscreenMap,
    close: closeFullscreenMap,
    toggle: function () {
      if (fsVisible) closeFullscreenMap();
      else openFullscreenMap();
    },
    isOpen: function () {
      return fsVisible;
    },
    hasPin: function () {
      return Boolean(warpPin);
    },
    wasOpenedFromPause: function () {
      return fsOpenedFromPause;
    },
    clearPin: function ({restoreFocus = false} = {}) {
      if (!warpPin) return false;
      const warpCard = document.getElementById('fullscreen-map-warp');
      const restoreToCanvas =
        restoreFocus || warpCard?.contains(document.activeElement);
      setWarpPin(null);
      if (restoreToCanvas) fsCanvas?.focus();
      return true;
    },
    syncUrlParams: function () {
      updateFsMapUrlParams(true);
    },
  };

  hooks.minimap = {
    toggle: toggleMinimap,
    isVisible: function () {
      return minimapVisible;
    },
  };

  // Wait for the DOM and standard game scripts to be loaded before initializing
  function startInit() {
    initMinimap();
    initFullscreenMap();
    if (ChillFlightLogic.START_FULLSCREEN_MAP) {
      openFullscreenMap();
    }
  }

  if (document.readyState === 'complete') {
    startInit();
  } else {
    window.addEventListener('load', startInit);
  }
})();
