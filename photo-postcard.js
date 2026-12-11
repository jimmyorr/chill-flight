// --- PHOTO POSTCARD & SHARING ---
// Composites a Logbook photo (photo-album.js) into an optional retro postcard
// overlay frame (public/assets/postcards/*.webp, with landscape 3:2 and
// portrait 2:3 variants), supports interactive pan/zoom framing, and shares
// or saves the JPEG.

const JPEG_QUALITY = 0.92;
const OVERLAY_TIMEOUT_MS = 8000;

export const MAX_CROP_ZOOM = 3;
export const DEFAULT_CROP = Object.freeze({zoom: 1, panX: 0, panY: 0});
export const POSTCARD_URL = 'CHILLFLIGHT.APP';

// Illustrated retro postcard frames (transparent-window WebP: 1200x800
// landscape and 800x1200 portrait). `window` is the normalized inner photo
// opening (x, y, w, h) tucked a few pixels under the border so there is
// never a seam. `imprint` places a subtle vintage publisher URL in each
// frame's quiet top margin using that card's ink palette.
export const POSTCARD_STYLES = [
  {
    id: 'airmail',
    landscape: {
      src: './assets/postcards/airmail.webp',
      window: {x: 0.0545, y: 0.0793, w: 0.8902, h: 0.5925},
      imprint: {y: 0.051, color: 'rgba(35, 64, 90, 0.74)'},
    },
    portrait: {
      src: './assets/postcards/airmail-portrait.webp',
      window: {x: 0.0817, y: 0.0529, w: 0.8353, h: 0.7236},
      imprint: {y: 0.0345, color: 'rgba(35, 64, 90, 0.74)'},
    },
  },
  {
    id: 'poster',
    landscape: {
      src: './assets/postcards/poster.webp',
      window: {x: 0.0769, y: 0.1094, w: 0.8454, h: 0.6334},
      imprint: {y: 0.078, color: 'rgba(248, 240, 220, 0.78)'},
    },
    portrait: {
      src: './assets/postcards/poster-portrait.webp',
      window: {x: 0.1154, y: 0.0721, w: 0.768, h: 0.6811},
      imprint: {y: 0.0515, color: 'rgba(248, 240, 220, 0.78)'},
    },
  },
  {
    id: 'coastal',
    landscape: {
      src: './assets/postcards/coastal.webp',
      window: {x: 0.0713, y: 0.107, w: 0.8566, h: 0.6599},
      imprint: {y: 0.065, color: 'rgba(46, 82, 108, 0.74)'},
    },
    portrait: {
      src: './assets/postcards/coastal-portrait.webp',
      window: {x: 0.1082, y: 0.0721, w: 0.7825, h: 0.7204},
      imprint: {y: 0.044, color: 'rgba(46, 82, 108, 0.74)'},
    },
  },
  {
    id: 'alpine',
    landscape: {
      src: './assets/postcards/alpine.webp',
      window: {x: 0.0817, y: 0.1226, w: 0.8357, h: 0.5865},
      imprint: {y: 0.087, color: 'rgba(72, 46, 62, 0.74)'},
    },
    portrait: {
      src: './assets/postcards/alpine-portrait.webp',
      window: {x: 0.1226, y: 0.0841, w: 0.7536, h: 0.6426},
      imprint: {y: 0.059, color: 'rgba(72, 46, 62, 0.74)'},
    },
  },
];

const STYLE_BY_ID = new Map(POSTCARD_STYLES.map((s) => [s.id, s]));
const overlayCache = new Map();

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function getPostcardStyle(id) {
  return STYLE_BY_ID.get(id) || null;
}

// Picks the portrait overlay for tall photos and the landscape one otherwise
export function pickPostcardVariant(style, srcW, srcH) {
  if (!style) return null;
  return srcH > srcW ? style.portrait : style.landscape;
}

export function clampCrop(crop = DEFAULT_CROP) {
  const zoom = Number.isFinite(crop?.zoom)
    ? clamp(crop.zoom, 1, MAX_CROP_ZOOM)
    : 1;
  const panX = Number.isFinite(crop?.panX) ? clamp(crop.panX, -1, 1) : 0;
  const panY = Number.isFinite(crop?.panY) ? clamp(crop.panY, -1, 1) : 0;
  return {zoom, panX, panY};
}

// Cover-fit crop rectangle in source pixels with optional zoom (1..3) and
// normalized pan (-1..1). Always stays strictly inside the source photo so
// no empty bars can ever appear inside the postcard window.
export function computeCoverCrop(srcW, srcH, dstW, dstH, crop = DEFAULT_CROP) {
  const sw0 = Math.max(1, srcW);
  const sh0 = Math.max(1, srcH);
  const dw = Math.max(1, dstW);
  const dh = Math.max(1, dstH);
  const {zoom, panX, panY} = clampCrop(crop);
  const srcAspect = sw0 / sh0;
  const dstAspect = dw / dh;
  let baseW;
  let baseH;
  if (srcAspect > dstAspect) {
    baseW = sh0 * dstAspect;
    baseH = sh0;
  } else {
    baseW = sw0;
    baseH = sw0 / dstAspect;
  }
  const sw = baseW / zoom;
  const sh = baseH / zoom;
  const slackX = Math.max(0, sw0 - sw);
  const slackY = Math.max(0, sh0 - sh);
  const sx = (slackX / 2) * (1 + panX);
  const sy = (slackY / 2) * (1 + panY);
  return {sx, sy, sw, sh, slackX, slackY};
}

// Applies a 1:1 screen-pixel drag (dx, dy) over a window of size (winW, winH)
export function panCropByDelta(
  srcW,
  srcH,
  dstW,
  dstH,
  crop,
  dx,
  dy,
  winW,
  winH
) {
  const c = clampCrop(crop);
  const {sw, sh, slackX, slackY} = computeCoverCrop(srcW, srcH, dstW, dstH, c);
  const srcDx = (-dx * sw) / Math.max(1, winW);
  const srcDy = (-dy * sh) / Math.max(1, winH);
  const panX = slackX > 1e-6 ? clamp(c.panX + (2 * srcDx) / slackX, -1, 1) : 0;
  const panY = slackY > 1e-6 ? clamp(c.panY + (2 * srcDy) / slackY, -1, 1) : 0;
  return {zoom: c.zoom, panX, panY};
}

// Zooms toward normalized window point (anchorU, anchorV) in [0, 1] while
// keeping the point under the user's fingers/cursor stationary
export function zoomCropAt(
  srcW,
  srcH,
  dstW,
  dstH,
  crop,
  nextZoom,
  anchorU = 0.5,
  anchorV = 0.5
) {
  const sw0 = Math.max(1, srcW);
  const sh0 = Math.max(1, srcH);
  const cur = computeCoverCrop(sw0, sh0, dstW, dstH, crop);
  const u = clamp(anchorU, 0, 1);
  const v = clamp(anchorV, 0, 1);
  const focusX = cur.sx + u * cur.sw;
  const focusY = cur.sy + v * cur.sh;
  const z = clamp(nextZoom, 1, MAX_CROP_ZOOM);
  const next = computeCoverCrop(sw0, sh0, dstW, dstH, {
    zoom: z,
    panX: 0,
    panY: 0,
  });
  const sx1 = clamp(focusX - u * next.sw, 0, next.slackX);
  const sy1 = clamp(focusY - v * next.sh, 0, next.slackY);
  const panX =
    next.slackX > 1e-6 ? clamp((2 * sx1) / next.slackX - 1, -1, 1) : 0;
  const panY =
    next.slackY > 1e-6 ? clamp((2 * sy1) / next.slackY - 1, -1, 1) : 0;
  return {zoom: z, panX, panY};
}

// Filename for sharing or downloading a Logbook photo
export function photoFilename(at, styleId = null) {
  const d = new Date(Number.isFinite(at) ? at : Date.now());
  const p2 = (n) => String(n).padStart(2, '0');
  const stamp =
    `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}` +
    `-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
  const kind = getPostcardStyle(styleId) ? 'postcard' : 'photo';
  return `chill-flight-${kind}-${stamp}.jpg`;
}

// Synchronous data-URL -> Blob conversion (avoids fetch/CSP issues and keeps
// Web Share calls inside the user-activation window)
export function dataUrlToBlob(dataUrl) {
  const comma = dataUrl.indexOf(',');
  const header = dataUrl.slice(0, comma);
  const mimeMatch = header.match(/data:([^;]+)/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const raw = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Blob([bytes], {type: mime});
}

// Converts a Blob into raw base64 (without the data: prefix) for native
// Capacitor Filesystem writes
export async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function loadImage(url, timeoutMs = OVERLAY_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      reject(new Error(`Timed out loading image: ${url}`));
    }, timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      reject(new Error(`Failed to load image: ${url}`));
    };
    img.src = url;
  });
}

function loadOverlay(src) {
  let pending = overlayCache.get(src);
  if (!pending) {
    pending = loadImage(src).catch((err) => {
      overlayCache.delete(src);
      throw err;
    });
    overlayCache.set(src, pending);
  }
  return pending;
}

// Loads the photo and matching landscape/portrait overlay image for live drawing
export async function loadPostcardAssets(photoUrl, styleId) {
  const style = getPostcardStyle(styleId);
  if (!style) return null;
  const photoImg = await loadImage(photoUrl);
  const variant = pickPostcardVariant(
    style,
    photoImg.naturalWidth || photoImg.width,
    photoImg.naturalHeight || photoImg.height
  );
  const overlayImg = await loadOverlay(variant.src);
  return {photoImg, overlayImg, variant};
}

// Draws a subtle, tracked vintage publisher imprint ("chillflight.app") in
// each frame's top margin using explicit character stepping so letter spacing
// is consistent across browsers.
function drawPostcardImprint(ctx, width, height, imprint) {
  if (!imprint) return;
  const shortEdge = Math.min(width, height);
  const size = Math.max(13, Math.round(shortEdge * 0.02));
  const tracking = size * 0.18;
  ctx.save();
  ctx.font = `700 ${size}px Inter, -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.fillStyle = imprint.color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  let totalW = 0;
  for (let i = 0; i < POSTCARD_URL.length; i++) {
    totalW += ctx.measureText(POSTCARD_URL[i]).width;
    if (i < POSTCARD_URL.length - 1) totalW += tracking;
  }
  let cursor = (width - totalW) / 2;
  const y = Math.round(imprint.y * height);
  for (let i = 0; i < POSTCARD_URL.length; i++) {
    const ch = POSTCARD_URL[i];
    ctx.fillText(ch, cursor, y);
    cursor += ctx.measureText(ch).width + tracking;
  }
  ctx.restore();
}

// Draws the photo (with crop) and postcard overlay onto an existing <canvas>
export function drawPostcardCanvas(
  canvas,
  photoImg,
  overlayImg,
  variant,
  crop = DEFAULT_CROP
) {
  const width = overlayImg.naturalWidth || overlayImg.width || 1200;
  const height = overlayImg.naturalHeight || overlayImg.height || 800;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const {x, y, w, h} = variant.window;
  const wx = Math.round(x * width);
  const wy = Math.round(y * height);
  const ww = Math.round(w * width);
  const wh = Math.round(h * height);
  const srcW = photoImg.naturalWidth || photoImg.width || 640;
  const srcH = photoImg.naturalHeight || photoImg.height || 360;
  const {sx, sy, sw, sh} = computeCoverCrop(srcW, srcH, ww, wh, crop);

  // Neutral dark matte behind the window, then cropped photo, then frame
  ctx.fillStyle = '#181818';
  ctx.fillRect(wx, wy, ww, wh);
  ctx.drawImage(photoImg, sx, sy, sw, sh, wx, wy, ww, wh);
  ctx.drawImage(overlayImg, 0, 0, width, height);
  drawPostcardImprint(ctx, width, height, variant.imprint);
  return canvas;
}

// Composites a photo image inside a fresh postcard <canvas>
export function compositePostcardCanvas(
  photoImg,
  overlayImg,
  variant,
  crop = DEFAULT_CROP
) {
  return drawPostcardCanvas(
    document.createElement('canvas'),
    photoImg,
    overlayImg,
    variant,
    crop
  );
}

export function canvasToJpegBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode postcard'));
      },
      'image/jpeg',
      JPEG_QUALITY
    );
  });
}

// Renders a photo data URL with the matching landscape/portrait postcard frame
export async function renderPostcardBlob(
  photoUrl,
  styleId,
  crop = DEFAULT_CROP
) {
  const assets = await loadPostcardAssets(photoUrl, styleId);
  if (!assets) return dataUrlToBlob(photoUrl);
  const canvas = compositePostcardCanvas(
    assets.photoImg,
    assets.overlayImg,
    assets.variant,
    crop
  );
  return canvasToJpegBlob(canvas);
}

// Shares a photo Blob through the native/Web Share sheet when file sharing is
// supported, falling back to downloading the JPEG file directly.
export async function sharePhotoBlob(
  blob,
  {filename = 'chill-flight-photo.jpg', title = 'Chill Flight'} = {}
) {
  const file = new File([blob], filename, {type: blob.type || 'image/jpeg'});
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function'
  ) {
    const canShareFiles =
      typeof navigator.canShare !== 'function' ||
      navigator.canShare({files: [file]});
    if (canShareFiles) {
      try {
        await navigator.share({files: [file], title});
        return {outcome: 'shared'};
      } catch (err) {
        if (err?.name === 'AbortError') return {outcome: 'cancelled'};
        // Fall through to file download if Web Share rejects
      }
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return {outcome: 'downloaded'};
}
