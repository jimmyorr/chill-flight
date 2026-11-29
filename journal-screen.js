// --- JOURNAL ---
// One screen behind the 📖 pause-menu button (and the book in the quick
// menu, which pauses while it's open, like the map), with tabs: Logbook (with
// ?explore=1, logbook-screen.js), People (people-screen.js) and
// Achievements (game-hud.js and achievements.js). It opens on the tab you last
// looked at.
import {EXPLORE} from './finds-logic.js';
import {renderPeople} from './people-screen.js';
import {renderLogbook} from './logbook-screen.js';
import {Achievements} from './achievements.js';
import {hooks} from './hooks.js';
import {trackScreen} from './analytics.js';
import {state} from './state.js';
import {togglePause} from './game-state.js';
import {collapseQuickMenu} from './game-ui.js';

const overlay = document.getElementById('achievements-overlay');
const openBtn = document.getElementById('achievements-btn');
const tabs = document.getElementById('journal-tabs');
const quickBtn = document.getElementById('mobile-journal-btn');
// Opened from the quick menu mid-flight: closing it flies on
let resumeOnClose = false;

const RENDER = {
  achievements: () => Achievements.renderAchievementsOverlay(),
  people: renderPeople,
  logbook: renderLogbook,
};

// The first tab till you pick another
let showing = EXPLORE ? 'logbook' : 'people';

function isOpen() {
  return overlay?.style.display === 'flex';
}

export function showJournalTab(which) {
  if (!overlay || !RENDER[which]) return;
  if (which === 'logbook' && !EXPLORE) which = 'people';
  showing = which;
  for (const b of tabs.querySelectorAll('.pause-tab')) {
    const on = b.dataset.tab === which;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  }
  for (const p of overlay.querySelectorAll('.journal-panel')) {
    p.hidden = p.dataset.panel !== which;
  }
  RENDER[which]();
  overlay.querySelector('.achievements-content')?.scrollTo?.(0, 0);
  trackScreen(which);
}

if (overlay && tabs) {
  tabs.querySelector('[data-tab="logbook"]').hidden = !EXPLORE;
  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('.pause-tab');
    if (b) showJournalTab(b.dataset.tab);
  });
  // game-hud.js opens the sheet; this picks the tab
  openBtn?.addEventListener('click', () => showJournalTab(showing));
  // Keep an open tab up to date
  hooks.onJobProgress = () => {
    if (isOpen() && showing === 'people') renderPeople();
  };
  hooks.onFindLog = () => {
    if (isOpen() && showing === 'logbook') renderLogbook();
  };
  quickBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    collapseQuickMenu();
    resumeOnClose = !state.isPaused;
    if (!state.isPaused) togglePause();
    openBtn?.click();
  });
  hooks.onJournalClosed = () => {
    if (!resumeOnClose) return;
    resumeOnClose = false;
    if (state.isPaused) togglePause();
  };
}
