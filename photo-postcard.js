// --- PHOTO POSTCARD & SHARING ---
// Composites a Logbook photo (photo-album.js) into an optional retro postcard
// overlay frame (public/assets/postcards/*.webp, with landscape 3:2 and
// portrait 2:3 variants) and shares or saves the JPEG.

const JPEG_QUALITY = 0.92;
const OVERLAY_TIMEOUT_MS = 8000;

// Illustrated retro postcard frames (transparent-window WebP: 1200x800
// landscape and 800x1200 portrait). `window` is the normalized inner photo
// opening (x, y, w, h) tucked a few pixels under the border so there is
// never a seam.
export const POSTCARD_STYLES = [
  {
    id: 'airmail',
    landscape: {
      src: './assets/postcards/airmail.webp',
      window: {x: 0.0545, y: 0.0793, w: 0.8902, h: 0.5925},
    },
    portrait: {
      src: './assets/postcards/airmail-portrait.webp',
      window: {x: 0.0817, y: 0.0529, w: 0.8353, h: 0.7236},
    },
  },
  {
    id: 'poster',
    landscape: {
      src: './assets/postcards/poster.webp',
      window: {x: 0.0769, y: 0.1094, w: 0.8454, h: 0.6334},
    },
    portrait: {
      src: './assets/postcards/poster-portrait.webp',
      window: {x: 0.1154, y: 0.0721, w: 0.768, h: 0.6811},
    },
  },
  {
    id: 'coastal',
    landscape: {
      src: './assets/postcards/coastal.webp',
      window: {x: 0.0713, y: 0.107, w: 0.8566, h: 0.6599},
    },
    portrait: {
      src: './assets/postcards/coastal-portrait.webp',
      window: {x: 0.1082, y: 0.0721, w: 0.7825, h: 0.7204},
    },
  },
  {
    id: 'alpine',
    landscape: {
      src: './assets/postcards/alpine.webp',
      window: {x: 0.0817, y: 0.1226, w: 0.8357, h: 0.5865},
    },
    portrait: {
      src: './assets/postcards/alpine-portrait.webp',
      window: {x: 0.1226, y: 0.0841, w: 0.7536, h: 0.6426},
    },
  },
];

const STYLE_BY_ID = new Map(POSTCARD_STYLES.map((s) => [s.id, s]));
const overlayCache = new Map();

export function getPostcardStyle(id) {
  return STYLE_BY_ID.get(id) || null;
}

// Picks the portrait overlay for tall photos and the landscape one otherwise
export function pickPostcardVariant(style, srcW, srcH) {
  if (!style) return null;
  return srcH > srcW ? style.portrait : style.landscape;
}

// Centered object-fit: cover crop rectangle in source pixels so any photo
// aspect ratio fills the postcard window cleanly without stretching
export function computeCoverCrop(srcW, srcH, dstW, dstH) {
  const sw0 = Math.max(1, srcW);
  const sh0 = Math.max(1, srcH);
  const dw = Math.max(1, dstW);
  const dh = Math.max(1, dstH);
  const srcAspect = sw0 / sh0;
  const dstAspect = dw / dh;
  if (srcAspect > dstAspect) {
    const sw = sh0 * dstAspect;
    return {sx: (sw0 - sw) / 2, sy: 0, sw, sh: sh0};
  }
  const sh = sw0 / dstAspect;
  return {sx: 0, sy: (sh0 - sh) / 2, sw: sw0, sh};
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

// Composites a photo image inside the chosen postcard overlay canvas
export function compositePostcardCanvas(photoImg, overlayImg, variant) {
  const width = overlayImg.naturalWidth || overlayImg.width || 1200;
  const height = overlayImg.naturalHeight || overlayImg.height || 800;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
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
  const {sx, sy, sw, sh} = computeCoverCrop(srcW, srcH, ww, wh);

  // Neutral dark matte behind the window, then cover-cropped photo, then frame
  ctx.fillStyle = '#181818';
  ctx.fillRect(wx, wy, ww, wh);
  ctx.drawImage(photoImg, sx, sy, sw, sh, wx, wy, ww, wh);
  ctx.drawImage(overlayImg, 0, 0, width, height);
  return canvas;
}

// Renders a photo data URL with the matching landscape/portrait postcard frame
export async function renderPostcardBlob(photoUrl, styleId) {
  const style = getPostcardStyle(styleId);
  if (!style) return dataUrlToBlob(photoUrl);
  const photoImg = await loadImage(photoUrl);
  const variant = pickPostcardVariant(
    style,
    photoImg.naturalWidth || photoImg.width,
    photoImg.naturalHeight || photoImg.height
  );
  const overlayImg = await loadOverlay(variant.src);
  const canvas = compositePostcardCanvas(photoImg, overlayImg, variant);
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
