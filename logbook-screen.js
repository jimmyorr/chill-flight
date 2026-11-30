// --- LOGBOOK SCREEN ---
// The Journal's (journal-screen.js) Logbook tab: your photos and (unless
// ?explore=0) how much of today's world you've found (and, with ?fog=1,
// charted), a card for each of today's
// finds (found, or "???" still out there; a found one shows ×n once you've
// found that kind more than once, over all days), and your photos (tap one
// to see it big, or delete it). discoveries.js keeps the logbook, charting.js the
// chart, photo-album.js the photos.
import {EXPLORE, findLog, photoOf, sites} from './discoveries.js';
import {album, deletePhoto} from './photo-album.js';
import {chartedPercent} from './charting.js';
import {FOG, isFound, kindOf} from './finds-logic.js';
import {LANG, t} from './i18n.js';

const overlay = document.getElementById('achievements-overlay');
const panel = document.querySelector('.journal-panel[data-panel="logbook"]');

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

// One photo, big, over the Logbook: when you took it, and the one before
// or after it (the arrows beside Delete and Close, arrow keys or a swipe;
// newest first, like the grid)
let viewer = null;
let shown = -1; // its place in the album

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

function show(i) {
  if (!album.length) {
    viewer.hidden = true;
    return;
  }
  shown = Math.max(0, Math.min(album.length - 1, i));
  const p = album[shown];
  viewer.querySelector('img').src = p.url;
  viewer.querySelector('.photo-viewer-when').textContent = takenAt(p.at);
  viewer.querySelector('.photo-viewer-count').textContent =
    album.length > 1 ? `${shown + 1} / ${album.length}` : '';
  viewer.querySelector('.photo-viewer-prev').hidden = shown === 0;
  viewer.querySelector('.photo-viewer-next').hidden =
    shown === album.length - 1;
}

function step(d) {
  const i = shown + d;
  if (i >= 0 && i < album.length) show(i);
}

function build() {
  viewer = document.createElement('div');
  viewer.className = 'photo-viewer';
  viewer.hidden = true;
  viewer.innerHTML =
    '<div class="photo-viewer-frame"><img alt=""></div>' +
    '<div class="photo-viewer-caption"><span class="photo-viewer-when">' +
    '</span><span class="photo-viewer-count"></span></div>' +
    '<div class="photo-viewer-bar">' +
    '<button type="button" class="photo-viewer-step photo-viewer-prev">' +
    '\u2039</button>' +
    '<button type="button" class="photo-viewer-delete"></button>' +
    '<button type="button" class="photo-viewer-close"></button>' +
    '<button type="button" class="photo-viewer-step photo-viewer-next">' +
    '\u203A</button></div>';
  const on = (sel, fn) =>
    viewer.querySelector(sel).addEventListener('click', fn);
  viewer.addEventListener('click', (e) => {
    if (e.target === viewer) viewer.hidden = true;
  });
  on('.photo-viewer-close', () => {
    viewer.hidden = true;
  });
  // Then the next older one (or the one before, if it was the last)
  on('.photo-viewer-delete', () => {
    const i = shown;
    deletePhoto(album[i].at);
    show(i);
  });
  on('.photo-viewer-prev', () => step(-1));
  on('.photo-viewer-next', () => step(1));
  document.addEventListener(
    'keydown',
    (e) => {
      if (viewer.hidden) return;
      const d = {ArrowLeft: -1, ArrowRight: 1}[e.key];
      if (e.key !== 'Escape' && !d) return;
      e.stopPropagation();
      e.preventDefault();
      if (d) step(d);
      else viewer.hidden = true;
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

function view(p) {
  if (!viewer) build();
  viewer.querySelector('.photo-viewer-delete').textContent = t('Delete');
  viewer.querySelector('.photo-viewer-close').textContent = t('Close');
  viewer
    .querySelector('.photo-viewer-prev')
    .setAttribute('aria-label', t('Previous photo'));
  viewer
    .querySelector('.photo-viewer-next')
    .setAttribute('aria-label', t('Next photo'));
  viewer.hidden = false;
  show(album.indexOf(p));
}
