// --- PEOPLE SCREEN ---
// The Journal's People tab (journal-screen.js): a
// card for everyone in people.js with their face, where they are and how
// many jobs you've done for them. Someone you haven't met yet is a
// silhouette and "???", with just their airport.
import {PEOPLE} from './people.js';
import {doneFor} from './jobs-logic.js';
import {progress} from './jobs.js';
import {FACES, drawFace} from './faces.js';
import {t} from './i18n.js';

const grid = document.getElementById('people-grid');
const progressText = document.getElementById('people-progress');

function metCount() {
  return PEOPLE.filter((p) => progress.met[p.name]).length;
}

function card(person) {
  const met = !!progress.met[person.name];
  const done = doneFor(progress, person.name);
  const el = document.createElement('div');
  el.className = `achievement-card ${met ? 'unlocked' : 'locked'}`;
  const face = document.createElement('canvas');
  face.className = 'person-card-face';
  drawFace(face, FACES[person.name], {hidden: !met});
  const title = document.createElement('div');
  title.className = 'achievement-card-title';
  title.textContent = met ? t(person.name) : '???';
  const hint = document.createElement('div');
  hint.className = 'achievement-card-hint';
  // (someone with no jobs: just where they are)
  hint.textContent =
    met && person.jobs.length
      ? `${t(person.airport)} · ${done === 1 ? t('1 job') : t('{n} jobs', {n: done})}`
      : t(person.airport);
  el.append(face, title, hint);
  return el;
}

export function renderPeople() {
  if (!grid) return;
  grid.replaceChildren(...PEOPLE.map(card));
  const jobs = PEOPLE.reduce((n, p) => n + doneFor(progress, p.name), 0);
  if (progressText) {
    progressText.textContent = t('{met} of {total} met · {jobs} done', {
      met: metCount(),
      total: PEOPLE.length,
      jobs: jobs === 1 ? t('1 job') : t('{n} jobs', {n: jobs}),
    });
  }
}
