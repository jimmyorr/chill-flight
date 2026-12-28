// --- ACTIVITIES ---
// One screen behind the pause menu's balloon button, with a card for each
// thing to go and do: skiing, golf, the race tracks, the balloon, train, ferry
// and airship rides, and a bench for the fireworks or the lanterns. A tap
// takes you there from
// wherever you are, and getting off brings you back (thereAndBack in ride.js). A show
// brings its own night with it, whatever the hour (watch.js).
import {state} from './state.js';
import {t} from './i18n.js';
import {hooks} from './hooks.js';
import {trackScreen} from './analytics.js';
import {uiImpactHaptic} from './haptics.js';
import {togglePause} from './game-state.js';
import {canRide, isFading, thereAndBack} from './ride.js';
import {board as boardTrain, trainRuns} from './train-ride.js';
import {board as boardFerry, ferryRuns} from './ferry-ride.js';
import {board as boardBalloon} from './balloon-ride.js';
import {airshipFlies, board as boardAirship} from './airship-ride.js';
import {AIRSHIP_ON} from './airship.js';
import {HOT_AIR_ON} from './hot-air-balloons.js';
import {cableCars} from './cable-car.js';
import {goSkiing} from './ski.js';
import {golfOpen, golfPlaces} from './golf.js';
import {fishingOpen, fishingPlaces} from './fishing.js';
import {gliderOpen, gliderPlaces} from './glider.js';
import {canWatch, sitDown} from './watch.js';
import {goBack, goRacing, isVisiting, tracksOpen} from './track-visit.js';

// How long to wait till you can set out (after a crash, say): ms
const PATIENCE = 5000;

const overlay = document.getElementById('activities-overlay');
const openBtn = document.getElementById('activities-btn');
const closeBtn = document.getElementById('activities-close-btn');
const grid = document.getElementById('activities-grid');
const note = document.getElementById('activities-note');

// (`on`: whether it's to be had in this world today)
const ACTIVITIES = [
  {
    id: 'ski',
    name: () => t('Skiing'),
    about: () => t('Down a snowy mountain'),
    on: () => cableCars.length > 0,
    flat: true, // (not in a headset: too fast to be gentle)
    places: () =>
      cableCars.map((car) => ({
        name: t(car.line.name),
        go: () => goSkiing(car),
      })),
  },
  {
    id: 'glider',
    name: () => t('Hang gliding'),
    about: () => t('Soar off giant peaks'),
    on: gliderOpen,
    flat: true,
    places: gliderPlaces,
  },
  {
    id: 'golf',
    name: () => t('Golf'),
    about: () => t('A few holes on foot'),
    on: golfOpen,
    flat: true,
    places: golfPlaces,
  },
  {
    id: 'fishing',
    name: () => t('Fishing'),
    about: () => t('Cast a quiet line'),
    on: fishingOpen,
    flat: true,
    places: fishingPlaces,
  },
  {
    // (which one, and back again once you're there)
    id: 'race',
    name: () => (isVisiting() ? t('Leave the race track') : t('Race track')),
    about: () => (isVisiting() ? '' : t('New corners every day')),
    on: () => tracksOpen().length > 0,
    flat: true,
    places: () =>
      isVisiting()
        ? [{name: t('Leave the race track'), go: goBack}]
        : tracksOpen().map((track) => ({
            name: t(track.name),
            go: () => goRacing(track),
          })),
  },
  {
    id: 'balloon',
    name: () => t('Balloon ride'),
    about: () => t('Drift with the wind'),
    on: () => HOT_AIR_ON,
    go: () => boardBalloon(true),
  },
  {
    id: 'train',
    name: () => t('Train ride'),
    about: () => t('Along the coast'),
    on: trainRuns,
    go: boardTrain,
  },
  {
    id: 'ferry',
    name: () => t('Ferry ride'),
    about: () => t('To the lighthouse'),
    on: ferryRuns,
    go: boardFerry,
  },
  {
    id: 'airship',
    name: () => t('Airship ride'),
    about: () => t('A tour of the sights'),
    on: () => AIRSHIP_ON,
    ready: airshipFlies,
    go: boardAirship,
  },
  {
    id: 'fireworks',
    name: () => t('Fireworks'),
    about: () => t('From a quiet bench'),
    on: () => canWatch('fireworks'),
    go: () => sitDown('fireworks'),
  },
  {
    id: 'lanterns',
    name: () => t('Lanterns'),
    about: () => t('Hundreds in the night sky'),
    on: () => canWatch('lanterns'),
    go: () => sitDown('lanterns'),
  },
];

const pictureOf = (id) => `./assets/activities/${id}.webp`;

let openPicker = null; // {card, places}

function closePicker() {
  if (!openPicker) return;
  openPicker.places.replaceWith(openPicker.card);
  openPicker = null;
}

function close() {
  closePicker();
  overlay.style.display = 'none';
  trackScreen(state.isPaused ? 'pause' : 'flight');
}

// Off you go, as soon as you can
function setOut(go, ready = () => true) {
  uiImpactHaptic('LIGHT');
  close();
  if (state.isPaused) togglePause();
  hooks.leaveRide?.();
  if (hooks.isZen?.()) hooks.setZen?.(false);
  const since = performance.now();
  const start = () => {
    if (canRide() && !isFading() && ready()) thereAndBack(go);
    else if (performance.now() - since < PATIENCE) setTimeout(start, 100);
  };
  start();
}

// The same list on the headset's menu (vr-manager.js): {id, name(), picture,
// go()}, or none while a game is on
hooks.vrActivities = () =>
  hooks.inGameMode?.()
    ? []
    : ACTIVITIES.filter((a) => !a.flat && a.on()).map(
        ({id, name, go, ready}) => ({
          id,
          name: name(),
          picture: pictureOf(id),
          go: () => setOut(go, ready),
        })
      );

function button(className, onTap) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.addEventListener('click', onTap);
  return b;
}

function card({id, name, about, go, places, ready}) {
  const b = button('activity', () => {
    const list = places?.() ?? [];
    if (list.length > 1) pick(b, list);
    else setOut(go ?? list[0].go, ready);
  });
  b.dataset.activity = id;
  const picture = document.createElement('img');
  picture.src = pictureOf(id);
  picture.alt = '';
  picture.width = 400;
  picture.height = 250;
  const title = document.createElement('span');
  title.textContent = name();
  const line = document.createElement('small');
  line.textContent = about();
  b.append(picture, title, line);
  return b;
}

// The card gives way to where it can be done (only one open at a time)
function pick(b, list) {
  closePicker();
  const places = document.createElement('div');
  places.className = 'activity-places';
  places.setAttribute('role', 'group');
  places.setAttribute('aria-label', b.querySelector('span').textContent);
  for (const {name, go} of list) {
    const p = button('activity-place', () => setOut(go));
    p.textContent = name;
    places.append(p);
  }
  // (as tall as the card was, so nothing else moves)
  places.style.minHeight = `${b.offsetHeight}px`;
  b.replaceWith(places);
  openPicker = {card: b, places};
  places.firstChild.focus();
}

function open() {
  openPicker = null;
  const busy = Boolean(hooks.inGameMode?.());
  note.hidden = !busy;
  note.textContent = t('Finish the game first');
  grid.replaceChildren(...ACTIVITIES.filter((a) => a.on()).map(card));
  for (const b of grid.children) b.disabled = busy;
  overlay.style.display = 'flex';
  trackScreen('activities');
}

if (overlay && openBtn) {
  openBtn.addEventListener('click', open);
  closeBtn?.addEventListener('click', close);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
}
