// --- ACHIEVEMENTS SYSTEM ---
// Data registry, localStorage persistence, unlock API, and in-game toast notifications.
// Loaded before game.js so Achievements.unlock() is available during gameplay.
import {log} from './logger.js';
import {IMPERIAL, t} from './i18n.js';
import {MACH_1_KTS, M_TO_FT} from './constants.js';
import {trackAchievement} from './analytics.js';
import {notificationHaptic} from './haptics.js';
import {EXPLORE} from './finds-logic.js';

export const Achievements = (function () {
  // --- ACHIEVEMENT REGISTRY ---
  // Each achievement has: id (snake_case key), title (display name), emoji,
  // hint (shown after unlock), stat (the number on its card: a count, or a
  // personal best in unit; with a goal it unlocks there and shows
  // "12 / 100" until then) and explore (only listed with ?explore=1, where
  // there are finds). Distances are kept in meters, speeds in HUD knots.
  const ACHIEVEMENTS = [
    // 1. Getting started: the controls and menus
    {
      id: 'welcome',
      title: 'Welcome to Chill Flight',
      emoji: '✈️',
      hint: 'Take your first flight',
      stat: {kind: 'count', goal: 1},
    },
    // 2. Flying: the moves, roughly in the order they are learned
    {
      id: 'to_the_moon',
      title: 'To the moon',
      emoji: '🌙',
      hint: 'Steep climb',
      stat: {kind: 'best', unit: 'm', goal: 1000},
    },
    {
      id: 'nose_dive',
      title: 'Nose dive',
      emoji: '📉',
      hint: 'Steep dive',
      stat: {kind: 'best', unit: 'm', goal: 1000},
    },
    {
      id: 'free_falling',
      title: 'Free falling',
      emoji: '🪂',
      hint: 'Cut engine mid flight',
      stat: {kind: 'best', unit: 'm', goal: 1000},
    },
    {
      id: 'mach_1',
      title: 'Mach 1',
      emoji: '🚀',
      hint: 'Reach 661 KTS',
      stat: {kind: 'best', unit: 'kts', goal: MACH_1_KTS},
    },
    // 3. Places: the landmarks, then the alien lands
    {
      id: 'gatsby',
      title: 'Gatsby',
      emoji: '🗼',
      hint: 'Lighthouse flyby',
      stat: {kind: 'count', goal: 1},
    },
    {
      id: 'pura_vida',
      title: 'Pura Vida',
      emoji: '🌋',
      hint: 'Volcano flyover',
      stat: {kind: 'count', goal: 1},
    },
    {
      id: 'xen',
      title: 'Xen',
      emoji: '👽',
      hint: 'Reach the alien East',
      stat: {kind: 'best', unit: 'km', goal: 50000},
    },
    {
      id: 'westworld',
      title: 'Westworld',
      emoji: '🤠',
      hint: 'Reach the alien West',
      stat: {kind: 'best', unit: 'km', goal: 50000},
    },
    // 4. Out and about: birds, trees, other planes
    {
      id: 'geese_police',
      title: 'Geese police',
      emoji: '🪿',
      hint: 'Startle a goose',
      stat: {kind: 'count', goal: 1},
    },
    {
      id: 'shutterbug',
      title: 'Shutterbug',
      emoji: '📸',
      hint: 'Photograph a find',
      explore: true,
      stat: {kind: 'count', goal: 1},
    },
    {
      id: 'timber',
      title: 'Treehugger',
      emoji: '🌲',
      hint: 'Knock over 100 trees',
      stat: {kind: 'count', goal: 100},
    },
    {
      id: 'wingman',
      title: 'Wingman',
      emoji: '🛩️',
      hint: 'Fly alongside a plane',
      stat: {kind: 'best', unit: 's', goal: 15},
    },
    {
      id: 'grand_finale',
      title: 'Grand finale',
      emoji: '🎆',
      hint: 'Fly through fireworks',
      stat: {kind: 'count', goal: 1},
    },
    // 5. People and friends
    {
      id: 'odd_jobs',
      title: 'Odd jobs',
      emoji: '📦',
      hint: 'Finish a job',
      stat: {kind: 'count', goal: 1},
    },
    {
      id: 'everybody_knows',
      title: 'Local legend',
      emoji: '🏅',
      hint: 'Meet everyone',
      stat: {kind: 'count'},
    },
    {
      id: 'squadron',
      title: 'Squadron',
      emoji: '🤝',
      hint: 'Fly with friends or bots',
      stat: {kind: 'count', goal: 1},
    },
    // 6. The long haul
    {
      id: 'frequent_flyer',
      title: 'Frequent flyer',
      emoji: '🎖️',
      hint: 'Travel 1,000 km in all',
      stat: {kind: 'best', unit: 'km', goal: 1000000},
    },
  ].filter((a) => EXPLORE || !a.explore);

  const STORAGE_KEY = 'chill_flight_achievements';

  // --- PERSISTENCE ---
  function loadUnlocked() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function saveUnlocked(map) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    } catch {
      // Storage full or unavailable - silently ignore
    }
  }

  // In-memory cache so we don't parse JSON on every check
  let unlockedMap = loadUnlocked();

  // Each achievement's number: {id: number}, a count or a best. They keep
  // going after the unlock, so the card shows the running total or record.
  const PROGRESS_KEY = 'chill_flight_achievement_progress';
  let progressMap = (() => {
    try {
      const map = JSON.parse(localStorage.getItem(PROGRESS_KEY)) || {};
      // Lifetime distance was saved before there were stats
      if (!('frequent_flyer' in map)) {
        const d = parseFloat(
          localStorage.getItem('chill_flight_lifetime_distance') || '0'
        );
        if (d > 0) map.frequent_flyer = d;
      }
      // (beam_me_up once kept a list)
      for (const k in map) if (typeof map[k] !== 'number') delete map[k];
      return map;
    } catch {
      return {};
    }
  })();
  // Goals only the game knows (how many people there are to meet)
  const goals = {};

  // A best can change every frame, so saves wait a second
  let saveTimer = null;
  function saveProgress() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        localStorage.setItem(PROGRESS_KEY, JSON.stringify(progressMap));
      } catch {
        // Storage full or unavailable - silently ignore
      }
    }, 1000);
  }

  const statOf = (id) => ACHIEVEMENTS.find((a) => a.id === id)?.stat;
  const goalOf = (id) => goals[id] ?? statOf(id)?.goal;

  /** An achievement's number: its count or best so far */
  function getProgress(id) {
    return progressMap[id] || 0;
  }

  function checkGoal(id) {
    const goal = goalOf(id);
    if (goal && getProgress(id) >= goal) unlock(id);
  }

  /** Count one more (a tree, a flyby) toward an achievement */
  function addProgress(id, amount = 1) {
    progressMap[id] = getProgress(id) + amount;
    saveProgress();
    checkGoal(id);
  }

  /** A new personal best for an achievement, if `value` beats it */
  function recordBest(id, value) {
    if (!(value > getProgress(id))) return;
    progressMap[id] = value;
    saveProgress();
    checkGoal(id);
  }

  /** Set an achievement's number outright (people met, lifetime distance) */
  function setProgress(id, value) {
    if (progressMap[id] === value) return;
    progressMap[id] = value;
    saveProgress();
    checkGoal(id);
  }

  /** A goal the registry can't know, such as how many people there are */
  function setGoal(id, goal) {
    goals[id] = goal;
  }

  // A stat's number for its card, in the player's units: "640 m", "12 km"
  function formatStat(value, unit) {
    const n = (v, digits = 0) =>
      v.toLocaleString(undefined, {maximumFractionDigits: digits});
    if (unit === 'm')
      return IMPERIAL ? `${n(value * M_TO_FT)} ft` : `${n(value)} m`;
    if (unit === 'km') {
      const d = IMPERIAL ? value / 1609.344 : value / 1000;
      return `${n(d, d < 10 ? 1 : 0)} ${IMPERIAL ? 'mi' : 'km'}`;
    }
    if (unit === 's') return `${n(value, 1)} s`;
    if (unit === 'kts') return `${n(value)} KTS`;
    return n(value);
  }

  // The card's line: "12 / 100" or "640 / 1,000 m" while locked; the count
  // or "Best 1,240 m" once unlocked. Nothing yet: no line.
  function statLine(achievement, unlocked) {
    const stat = achievement.stat;
    if (!stat) return '';
    const value = getProgress(achievement.id);
    const goal = goalOf(achievement.id);
    if (!unlocked && goal > 1 && (value > 0 || stat.kind === 'count')) {
      const shown = formatStat(Math.min(value, goal), stat.unit);
      const of = formatStat(goal, stat.unit);
      // The unit once, after the goal
      return `${shown.replace(/ \D+$/, '')} / ${of}`;
    }
    if (value <= 0 || (!unlocked && goal === 1)) return '';
    const text = formatStat(value, stat.unit);
    return stat.kind === 'best' ? t('Best {value}', {value: text}) : text;
  }

  /** Check if a specific achievement is unlocked */
  function isUnlocked(id) {
    return id in unlockedMap;
  }

  /** Get the full unlocked map { id: timestamp } */
  function getUnlockedMap() {
    return {...unlockedMap};
  }

  /** Get count of unlocked achievements */
  function getUnlockedCount() {
    // Only ones still on the list (old ids stay saved, in case they return)
    return ACHIEVEMENTS.filter((a) => a.id in unlockedMap).length;
  }

  /** Get total number of achievements */
  function getTotalCount() {
    return ACHIEVEMENTS.length;
  }

  /** Get the full registry */
  function getAll() {
    return ACHIEVEMENTS;
  }

  /**
   * Unlock an achievement by id. Idempotent - does nothing if already unlocked.
   * Saves to localStorage and dispatches a CustomEvent for the toast.
   */
  function unlock(id) {
    // Already unlocked - no-op
    if (unlockedMap[id]) return false;

    // Validate the id exists in the registry
    const achievement = ACHIEVEMENTS.find((a) => a.id === id);
    if (!achievement) {
      console.warn(`[Achievements] Unknown achievement id: "${id}"`);
      return false;
    }

    // Record unlock
    unlockedMap[id] = Date.now();
    saveUnlocked(unlockedMap);

    // Track standard GA4 recommended game event
    trackAchievement(id, achievement.title);

    // Fire event for toast and any other listeners
    document.dispatchEvent(
      new CustomEvent('achievement-unlocked', {
        detail: {id, title: achievement.title, emoji: achievement.emoji},
      })
    );

    // Update the pause menu button counter if it exists
    updateButtonCounter();
    notificationHaptic('SUCCESS');

    return true;
  }

  // --- PAUSE MENU BUTTON COUNTER ---
  function updateButtonCounter() {
    const counter = document.getElementById('achievements-counter');
    if (counter) {
      counter.textContent = `${getUnlockedCount()}/${getTotalCount()}`;
    }
  }

  // --- TOAST NOTIFICATIONS ---
  let toastContainer = null;

  function ensureToastContainer() {
    if (toastContainer) return toastContainer;
    toastContainer = document.createElement('div');
    toastContainer.id = 'achievement-toast-container';
    toastContainer.setAttribute('role', 'status');
    toastContainer.setAttribute('aria-live', 'polite');
    document.body.appendChild(toastContainer);
    return toastContainer;
  }

  function showToast(detail) {
    const container = ensureToastContainer();

    const toast = document.createElement('div');
    toast.className = 'achievement-toast';

    const emoji = document.createElement('span');
    emoji.className = 'achievement-toast-emoji';
    emoji.textContent = detail.emoji;

    const text = document.createElement('div');
    text.className = 'achievement-toast-text';

    const label = document.createElement('div');
    label.className = 'achievement-toast-label';
    // Achievements send their English title; other toasts translate their
    // own (t() leaves an already translated title as it is)
    label.textContent = detail.label
      ? t(detail.label)
      : t('ACHIEVEMENT UNLOCKED');

    const title = document.createElement('div');
    title.className = 'achievement-toast-title';
    title.textContent = t(detail.title);

    text.appendChild(label);
    text.appendChild(title);
    toast.appendChild(emoji);
    toast.appendChild(text);
    container.appendChild(toast);

    // Trigger entrance animation on next frame
    requestAnimationFrame(() => {
      toast.classList.add('achievement-toast-visible');
    });

    // Remove after display duration
    setTimeout(() => {
      toast.classList.remove('achievement-toast-visible');
      toast.classList.add('achievement-toast-exit');
      toast.addEventListener('animationend', () => {
        toast.remove();
      });
    }, 3500);
  }

  // Listen for unlock events
  document.addEventListener('achievement-unlocked', (e) => {
    showToast(e.detail);
  });

  // --- ACHIEVEMENTS OVERLAY ---

  /** Build the achievements grid inside the overlay */
  function renderAchievementsOverlay() {
    const grid = document.getElementById('achievements-grid');
    if (!grid) return;

    grid.innerHTML = '';

    const progressEl = document.getElementById('achievements-progress');
    if (progressEl) {
      progressEl.textContent = t('{n} of {total} unlocked', {
        n: getUnlockedCount(),
        total: getTotalCount(),
      });
    }

    updateStats(
      parseFloat(localStorage.getItem('chill_flight_lifetime_distance') || '0')
    );

    ACHIEVEMENTS.forEach((achievement) => {
      const card = document.createElement('div');
      const unlocked = isUnlocked(achievement.id);
      card.className =
        'achievement-card' + (unlocked ? ' unlocked' : ' locked');

      const emojiEl = document.createElement('div');
      emojiEl.className = 'achievement-card-emoji';
      emojiEl.textContent = achievement.emoji;

      const titleEl = document.createElement('div');
      titleEl.className = 'achievement-card-title';
      titleEl.textContent = t(achievement.title);

      card.appendChild(emojiEl);
      card.appendChild(titleEl);

      // Show hint only when unlocked
      if (unlocked) {
        const hintEl = document.createElement('div');
        hintEl.className = 'achievement-card-hint';
        hintEl.textContent = t(achievement.hint);
        card.appendChild(hintEl);
      }
      // Its count or personal best
      const line = statLine(achievement, unlocked);
      if (line) {
        const countEl = document.createElement('div');
        countEl.className = 'achievement-card-count';
        countEl.textContent = line;
        card.appendChild(countEl);
      }

      grid.appendChild(card);
    });
  }

  // Update counter on load
  document.addEventListener('DOMContentLoaded', () => {
    updateButtonCounter();
  });

  /** Reset all achievements - clears localStorage and in-memory cache */
  function reset() {
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem('chill_flight_play_count');
      localStorage.removeItem(PROGRESS_KEY);
      unlockedMap = {};
      progressMap = {};
      log.info('[Achievements] Reset successfully.');
      updateButtonCounter();
    } catch (e) {
      console.error('[Achievements] Reset failed:', e);
    }
  }

  function updateStats(distance) {
    const statsEl = document.getElementById('achievements-stats');
    if (statsEl) {
      const displayDist = (distance / (IMPERIAL ? 1609.344 : 1000)).toFixed(1);
      statsEl.textContent = t('LIFETIME DISTANCE: {km} KM', {km: displayDist});
    }
  }

  // --- PUBLIC API ---
  return {
    // A toast that isn't an achievement: {emoji, label, title}
    toast: showToast,
    getAll,
    isUnlocked,
    getUnlockedMap,
    getUnlockedCount,
    getTotalCount,
    unlock,
    addProgress,
    recordBest,
    setProgress,
    setGoal,
    getProgress,
    reset,
    renderAchievementsOverlay,
    updateButtonCounter,
    updateStats,
  };
})();
