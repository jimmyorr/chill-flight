// --- LOGBOOK SCREEN ---
// With ?explore=1, the People screen gets a second tab, Logbook: how much
// of today's world you've found and charted, a card for each of today's
// finds (found, or "???" still out there), and a card for every kind of
// find with how many you've ever found, and your photos (tap one to see it
// big, or delete it). discoveries.js keeps the logbook, charting.js the
// chart, photo-album.js the photos.
import {EXPLORE, FIND_KINDS, findLog, photoOf, sites} from './discoveries.js';
import {album, deletePhoto} from './photo-album.js';
import {chartedPercent} from './charting.js';
import {isFound, kindOf} from './finds-logic.js';
import {hooks} from './hooks.js';
import {t} from './i18n.js';

const overlay = document.getElementById('people-overlay');
const openBtn = document.getElementById('people-btn');
const title = document.getElementById('people-dialog-title');
const peopleProgress = document.getElementById('people-progress');
const peopleGrid = document.getElementById('people-grid');

let tabs = null;
let panel = null;
let showing = 'people';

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

function render() {
  if (!panel) return;
  const progress = document.createElement('div');
  progress.className = 'achievements-progress';
  progress.textContent = t('Today: {n} of {total} found · {charted}', {
    n: findLog.found.length,
    total: sites.length,
    charted: chartedText(),
  });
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
    today.append(
      card(
        kind?.emoji,
        kind ? t(kind.name) : '',
        found && note ? t(note) : t('Somewhere out there'),
        found,
        photoOf(s.i)
      )
    );
  }
  const kinds = document.createElement('div');
  kinds.className = 'logbook-grid';
  for (const kind of FIND_KINDS) {
    const n = findLog.kinds[kind.id] || 0;
    kinds.append(
      card(
        kind.emoji,
        t(kind.name),
        n === 1
          ? t('Found once')
          : n
            ? t('Found {n} times', {n})
            : t('Not found yet'),
        n > 0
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
  const everKinds = FIND_KINDS.filter((k) => findLog.kinds[k.id]).length;
  panel.replaceChildren(
    progress,
    heading(t('Photos')),
    shots,
    heading(t("Today's finds")),
    today,
    heading(
      t('Kinds found: {n} of {total}', {
        n: everKinds,
        total: FIND_KINDS.length,
      })
    ),
    kinds
  );
}

// One photo, big, over the Logbook
let viewer = null;
function view(p) {
  if (!viewer) {
    viewer = document.createElement('div');
    viewer.className = 'photo-viewer';
    viewer.hidden = true;
    viewer.innerHTML =
      '<img alt=""><div class="photo-viewer-bar">' +
      '<button type="button" class="photo-viewer-delete"></button>' +
      '<button type="button" class="photo-viewer-close"></button></div>';
    viewer.addEventListener('click', (e) => {
      if (e.target === viewer) viewer.hidden = true;
    });
    viewer
      .querySelector('.photo-viewer-close')
      .addEventListener('click', () => {
        viewer.hidden = true;
      });
    viewer
      .querySelector('.photo-viewer-delete')
      .addEventListener('click', () => {
        viewer.hidden = true;
        deletePhoto(Number(viewer.dataset.at));
      });
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape' && !viewer.hidden) {
          e.stopPropagation();
          viewer.hidden = true;
        }
      },
      true
    );
    overlay.append(viewer);
  }
  viewer.querySelector('.photo-viewer-delete').textContent = t('Delete');
  viewer.querySelector('.photo-viewer-close').textContent = t('Close');
  viewer.querySelector('img').src = p.url;
  viewer.dataset.at = String(p.at);
  viewer.hidden = false;
}

function show(which) {
  showing = which;
  const logbook = which === 'logbook';
  for (const b of tabs.querySelectorAll('.pause-tab')) {
    const on = b.dataset.tab === which;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  }
  if (peopleProgress) peopleProgress.hidden = logbook;
  if (peopleGrid) peopleGrid.hidden = logbook;
  panel.hidden = !logbook;
  if (logbook) render();
}

function tab(which, label) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'pause-tab';
  b.dataset.tab = which;
  b.setAttribute('role', 'tab');
  b.textContent = label;
  b.addEventListener('click', () => show(which));
  return b;
}

if (EXPLORE && overlay && peopleGrid) {
  tabs = document.createElement('div');
  tabs.className = 'pause-tabs logbook-tabs';
  tabs.setAttribute('role', 'tablist');
  tabs.append(tab('people', t('People')), tab('logbook', t('Logbook')));
  // The tabs stand in for the title
  if (title) {
    title.hidden = true;
    title.after(tabs);
  }
  panel = document.createElement('div');
  panel.className = 'logbook-panel';
  panel.hidden = true;
  peopleGrid.after(panel);
  openBtn?.addEventListener('click', () => show(showing));
  hooks.onFindLog = () => {
    if (!panel.hidden) render();
  };
}
