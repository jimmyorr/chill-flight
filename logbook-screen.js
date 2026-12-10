// --- LOGBOOK SCREEN ---
// The Journal's (journal-screen.js) Logbook tab: your photos and (unless
// ?explore=0) how much of today's world you've found (and, with ?fog=1,
// charted), a card for each of today's
// finds (found, or "???" still out there; a found one shows ×n once you've
// found that kind more than once, over all days), and your photos (tap one
// to see it big, frame it as a postcard, share it, or delete it).
// discoveries.js keeps the logbook, charting.js the chart, photo-album.js
// the photos, photo-postcard.js the postcard frames and sharing.
import {EXPLORE, findLog, photoOf, sites} from './discoveries.js';
import {album, deletePhoto} from './photo-album.js';
import {
  POSTCARD_STYLES,
  blobToBase64,
  dataUrlToBlob,
  photoFilename,
  renderPostcardBlob,
  sharePhotoBlob,
} from './photo-postcard.js';
import {chartedPercent} from './charting.js';
import {FOG, isFound, kindOf} from './finds-logic.js';
import {LANG, t} from './i18n.js';
import {trackShare} from './analytics.js';
import {uiImpactHaptic} from './haptics.js';
import {isNativePlatform, shareNativePhoto} from './native-adapter.js';
import {log} from './logger.js';

const overlay = document.getElementById('achievements-overlay');
const panel = document.querySelector('.journal-panel[data-panel="logbook"]');

const STYLE_LABELS = {
  none: () => t('None'),
  airmail: () => t('Airmail'),
  poster: () => t('Poster'),
  coastal: () => t('Coastal'),
  alpine: () => t('Alpine'),
};

// Crisp minimal inline SVG icons for the photo viewer controls
const ICONS = {
  close:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  share:
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M12 3v12M8 7l4-4 4 4"/>' +
    '<path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
  trash:
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M4 7h16M10 11v6M14 11v6"/>' +
    '<path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/>' +
    '<path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/></svg>',
  plain:
    '<svg viewBox="0 0 36 24" aria-hidden="true">' +
    '<rect x="3" y="3" width="30" height="18" rx="2.5"/>' +
    '<circle cx="12" cy="9.5" r="2"/>' +
    '<path d="M6 19l7-6.5 5 4.5 4.5-4L30 19"/></svg>',
};

function chartedText() {
  return t('{n}% charted', {n: chartedPercent()});
}

// photo: your photo of it (a data URL), shown in place of the emoji
function card(emoji, name, hint, unlocked, photo = null) {
  const el = document.createElement('div');
  el.className = `achievement-card ${unlocked ? 'unlocked' : 'locked'}`;
  let e;
  if (unlocked && photo) {
    e = document.createElement('img');
    e.className = 'logbook-photo';
    e.src = photo;
    e.alt = name;
  } else {
    e = document.createElement('div');
    e.className = 'achievement-card-emoji';
    e.textContent = unlocked ? emoji : '❔';
  }
  const n = document.createElement('div');
  n.className = 'achievement-card-title';
  n.textContent = unlocked ? name : '???';
  const h = document.createElement('div');
  h.className = 'achievement-card-hint';
  h.textContent = hint;
  el.append(e, n, h);
  return el;
}

function heading(text) {
  const el = document.createElement('div');
  el.className = 'logbook-heading';
  el.textContent = text;
  return el;
}

export function renderLogbook() {
  if (!panel) return;
  const progress = document.createElement('div');
  progress.className = 'achievements-progress';
  const counts = {n: findLog.found.length, total: sites.length};
  progress.textContent = FOG
    ? t('Today: {n} of {total} found · {charted}', {
        ...counts,
        charted: chartedText(),
      })
    : t('Today: {n} of {total} found', counts);
  const today = document.createElement('div');
  today.className = 'logbook-grid';
  // Found ones first, in the order you found them
  const order = [
    ...findLog.found.map((i) => sites[i]).filter(Boolean),
    ...sites.filter((s) => !isFound(findLog, s.i)),
  ];
  for (const s of order) {
    const kind = kindOf(s.kind);
    const found = isFound(findLog, s.i);
    const note = kind?.notes?.[s.note];
    // How many of this kind you've ever found, when it's more than this one
    const ever = findLog.kinds[s.kind] || 0;
    const name = kind ? t(kind.name) : '';
    today.append(
      card(
        kind?.emoji,
        found && ever > 1 ? `${name} ×${ever}` : name,
        found && note ? t(note) : t('Somewhere out there'),
        found,
        photoOf(s.i)
      )
    );
  }
  const shots = document.createElement('div');
  shots.className = 'logbook-album';
  for (const p of album) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'logbook-shot';
    b.setAttribute('aria-label', t('Open photo'));
    const img = document.createElement('img');
    img.src = p.url;
    img.alt = '';
    img.loading = 'lazy';
    b.append(img);
    b.addEventListener('click', () => view(p));
    shots.append(b);
  }
  if (!album.length) {
    const none = document.createElement('div');
    none.className = 'achievement-card-hint';
    none.textContent = t('Photos you take show up here');
    shots.append(none);
  }
  // With ?explore=0 there are no finds: just your photos
  if (!EXPLORE) {
    panel.replaceChildren(heading(t('Photos')), shots);
    return;
  }
  panel.replaceChildren(
    progress,
    heading(t('Photos')),
    shots,
    heading(t("Today's finds")),
    today
  );
}

// One photo, big, over the Logbook: when you took it, optional retro
// postcard frames, share/save, and the one before or after it (the arrows
// beside Share, Delete and Close, arrow keys or a swipe; newest first)
let viewer = null;
let shown = -1; // its place in the album
let frameStyle = 'none';
let previewUrl = null;
let cachedBlob = null; // {at, style, blob} ready synchronously for Share
let pendingRender = null;
let renderToken = 0;
let sharing = false;
let statusTimer = 0;

// e.g. "Nov 29, 2026, 10:38 PM", in the game's language (plain English
// follows the device's own date order)
function takenAt(ms) {
  const opts = {dateStyle: 'medium', timeStyle: 'short'};
  try {
    return new Date(ms).toLocaleString(LANG === 'en' ? undefined : LANG, opts);
  } catch {
    return new Date(ms).toLocaleString(undefined, opts);
  }
}

function revokePreview() {
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
    previewUrl = null;
  }
}

function clearStatus() {
  clearTimeout(statusTimer);
  statusTimer = 0;
  if (viewer) {
    const el = viewer.querySelector('.photo-viewer-status');
    el.textContent = '';
    el.hidden = true;
  }
}

function showStatus(text) {
  if (!viewer) return;
  const el = viewer.querySelector('.photo-viewer-status');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(clearStatus, 2600);
}

function closeViewer() {
  renderToken++;
  revokePreview();
  cachedBlob = null;
  pendingRender = null;
  clearStatus();
  if (viewer) viewer.hidden = true;
}

function syncFrameButtons() {
  if (!viewer) return;
  for (const btn of viewer.querySelectorAll('.photo-viewer-style')) {
    btn.setAttribute(
      'aria-pressed',
      btn.dataset.style === frameStyle ? 'true' : 'false'
    );
  }
  viewer
    .querySelector('.photo-viewer-frame')
    .classList.toggle('is-postcard', frameStyle !== 'none');
}

function updatePreview() {
  const p = album[shown];
  if (!viewer || !p) return;
  const token = ++renderToken;
  const style = frameStyle;
  const img = viewer.querySelector('.photo-viewer-frame img');
  syncFrameButtons();

  if (style === 'none') {
    revokePreview();
    cachedBlob = null;
    pendingRender = null;
    img.src = p.url;
    return;
  }

  if (cachedBlob && cachedBlob.at === p.at && cachedBlob.style === style) {
    return;
  }

  // Show the raw photo right away if the first overlay is still decoding
  if (!previewUrl) img.src = p.url;
  const job = renderPostcardBlob(p.url, style);
  pendingRender = job;
  job
    .then((blob) => {
      if (token !== renderToken || !viewer || viewer.hidden) return;
      const nextUrl = URL.createObjectURL(blob);
      img.src = nextUrl;
      revokePreview();
      previewUrl = nextUrl;
      cachedBlob = {at: p.at, style, blob};
      if (pendingRender === job) pendingRender = null;
    })
    .catch((err) => {
      if (token !== renderToken) return;
      log.warn('[Logbook] Failed to render postcard overlay:', err);
      if (pendingRender === job) pendingRender = null;
      frameStyle = 'none';
      revokePreview();
      cachedBlob = null;
      syncFrameButtons();
      img.src = p.url;
    });
}

async function shareCurrent() {
  const p = album[shown];
  if (!p || sharing) return;
  sharing = true;
  const shareBtn = viewer.querySelector('.photo-viewer-share');
  shareBtn.disabled = true;
  const style = frameStyle;
  try {
    let blob;
    if (style === 'none') {
      blob = dataUrlToBlob(p.url);
    } else if (
      cachedBlob &&
      cachedBlob.at === p.at &&
      cachedBlob.style === style
    ) {
      blob = cachedBlob.blob;
    } else {
      blob = await (pendingRender || renderPostcardBlob(p.url, style));
    }
    const filename = photoFilename(p.at, style);
    let result = null;
    if (isNativePlatform()) {
      const base64 = await blobToBase64(blob);
      result = await shareNativePhoto(base64, {
        filename,
        title: 'Chill Flight',
      });
    }
    if (!result) {
      result = await sharePhotoBlob(blob, {filename, title: 'Chill Flight'});
    }
    const contentType =
      style === 'none' ? 'logbook_photo' : `logbook_postcard_${style}`;
    if (result.outcome === 'shared') {
      uiImpactHaptic('LIGHT');
      trackShare('system_sheet', contentType);
    } else if (result.outcome === 'downloaded') {
      uiImpactHaptic('LIGHT');
      trackShare('download', contentType);
      showStatus(style === 'none' ? t('Photo saved') : t('Postcard saved'));
    }
  } catch (err) {
    log.warn('[Logbook] Failed to share photo:', err);
  } finally {
    sharing = false;
    shareBtn.disabled = false;
  }
}

function show(i) {
  if (!album.length) {
    closeViewer();
    return;
  }
  shown = Math.max(0, Math.min(album.length - 1, i));
  const p = album[shown];
  clearStatus();
  viewer.querySelector('.photo-viewer-when').textContent = takenAt(p.at);
  viewer.querySelector('.photo-viewer-count').textContent =
    album.length > 1 ? `${shown + 1} / ${album.length}` : '';
  viewer.querySelector('.photo-viewer-prev').hidden = shown === 0;
  viewer.querySelector('.photo-viewer-next').hidden =
    shown === album.length - 1;
  updatePreview();
}

function step(d) {
  const i = shown + d;
  if (i >= 0 && i < album.length) show(i);
}

function build() {
  viewer = document.createElement('div');
  viewer.className = 'photo-viewer';
  viewer.hidden = true;
  const styleButtons = [
    `<button type="button" class="photo-viewer-style" ` +
      `data-style="none" aria-pressed="false">${ICONS.plain}</button>`,
    ...POSTCARD_STYLES.map(
      (s) =>
        `<button type="button" class="photo-viewer-style" ` +
        `data-style="${s.id}" aria-pressed="false">` +
        `<img src="${s.landscape.src}" alt="" loading="lazy"></button>`
    ),
  ].join('');
  viewer.innerHTML =
    `<button type="button" class="photo-viewer-close">${ICONS.close}</button>` +
    '<div class="photo-viewer-frame"><img alt=""></div>' +
    '<div class="photo-viewer-caption"><span class="photo-viewer-when">' +
    '</span><span class="photo-viewer-count"></span>' +
    '<span class="photo-viewer-status" aria-live="polite" hidden></span></div>' +
    `<div class="photo-viewer-frames" role="group">${styleButtons}</div>` +
    '<div class="photo-viewer-bar">' +
    `<button type="button" class="photo-viewer-step photo-viewer-prev">${ICONS.prev}</button>` +
    `<button type="button" class="photo-viewer-share">${ICONS.share}</button>` +
    `<button type="button" class="photo-viewer-delete">${ICONS.trash}</button>` +
    `<button type="button" class="photo-viewer-step photo-viewer-next">${ICONS.next}</button></div>`;
  const on = (sel, fn) =>
    viewer.querySelector(sel).addEventListener('click', fn);
  viewer.addEventListener('click', (e) => {
    if (e.target === viewer) closeViewer();
  });
  on('.photo-viewer-close', closeViewer);
  on('.photo-viewer-share', shareCurrent);
  // Then the next older one (or the one before, if it was the last)
  on('.photo-viewer-delete', () => {
    const i = shown;
    deletePhoto(album[i].at);
    show(i);
  });
  on('.photo-viewer-prev', () => step(-1));
  on('.photo-viewer-next', () => step(1));
  for (const btn of viewer.querySelectorAll('.photo-viewer-style')) {
    btn.addEventListener('click', () => {
      const next = btn.dataset.style;
      if (next === frameStyle) return;
      frameStyle = next;
      uiImpactHaptic('LIGHT');
      updatePreview();
    });
  }
  document.addEventListener(
    'keydown',
    (e) => {
      if (viewer.hidden) return;
      const d = {ArrowLeft: -1, ArrowRight: 1}[e.key];
      if (e.key !== 'Escape' && !d) return;
      e.stopPropagation();
      e.preventDefault();
      if (d) step(d);
      else closeViewer();
    },
    true
  );
  // Swipe left for the next (older) photo, right for the one before
  const frame = viewer.querySelector('.photo-viewer-frame');
  let x0 = null;
  let y0 = 0;
  frame.addEventListener(
    'touchstart',
    (e) => {
      x0 = e.touches.length === 1 ? e.touches[0].clientX : null;
      y0 = e.touches[0].clientY;
    },
    {passive: true}
  );
  frame.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    const dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      step(dx < 0 ? 1 : -1);
    }
  });
  overlay.append(viewer);
}

function labelIcon(sel, text) {
  const el = viewer.querySelector(sel);
  el.setAttribute('aria-label', text);
  el.title = text;
}

function view(p) {
  if (!viewer) build();
  labelIcon('.photo-viewer-share', t('Share'));
  labelIcon('.photo-viewer-delete', t('Delete'));
  labelIcon('.photo-viewer-close', t('Close'));
  labelIcon('.photo-viewer-prev', t('Previous photo'));
  labelIcon('.photo-viewer-next', t('Next photo'));
  viewer
    .querySelector('.photo-viewer-frames')
    .setAttribute('aria-label', t('Postcard frame'));
  for (const btn of viewer.querySelectorAll('.photo-viewer-style')) {
    const label = STYLE_LABELS[btn.dataset.style];
    if (label) {
      const text = label();
      btn.setAttribute('aria-label', text);
      btn.title = text;
    }
  }
  viewer.hidden = false;
  show(album.indexOf(p));
}
