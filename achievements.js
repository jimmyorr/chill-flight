// --- ACHIEVEMENTS SYSTEM ---
// Data registry, localStorage persistence, unlock API, and in-game toast notifications.
// Loaded before game.js so Achievements.unlock() is available during gameplay.
import {log} from './logger.js';
import {IMPERIAL, t} from './i18n.js';
import {trackAchievement} from './analytics.js';
import {notificationHaptic} from './haptics.js';

export const Achievements = (function () {
  // --- ACHIEVEMENT REGISTRY ---
  // Each achievement has: id (snake_case key), title (display name), emoji,
  // hint (shown after unlock) and, for ones that count up, goal (shown as
  // "12 / 100" on the card; addProgress, addDistinct)
  const ACHIEVEMENTS = [
    // 1. Getting started: the controls and menus
    {
      id: 'welcome',
      title: 'Welcome to Chill Flight',
      emoji: '✈️',
      hint: 'Take your first flight',
    },
    {
      id: 'beam_me_up',
      title: 'Beam me up',
      emoji: '🌀',
      hint: 'Warp to 3 places from the map',
      goal: 3,
    },
    {
      id: 'otto',
      title: 'Otto',
      emoji: '🤖',
      hint: 'Otto, take the wheel',
    },
    // 2. Flying: the moves, roughly in the order they are learned
    {
      id: 'to_the_moon',
      title: 'To the moon',
      emoji: '🌙',
      hint: 'Steep climb',
    },
    {
      id: 'nose_dive',
      title: 'Nose dive',
      emoji: '📉',
      hint: 'Steep dive',
    },
    {
      id: 'free_falling',
      title: 'Free falling',
      emoji: '🪂',
      hint: 'Cut engine mid flight',
    },
    {
      id: 'mach_1',
      title: 'Mach 1',
      emoji: '🚀',
      hint: 'Reach 661 KTS',
    },
    // 3. Places: the landmarks, then the alien lands
    {
      id: 'gatsby',
      title: 'Gatsby',
      emoji: '🗼',
      hint: 'Lighthouse flyby',
    },
    {
      id: 'pura_vida',
      title: 'Pura Vida',
      emoji: '🌋',
      hint: 'Volcano flyover',
    },
    {
      id: 'limbo',
      title: 'Limbo',
      emoji: '🪨',
      hint: 'How low can you go?',
    },
    {
      id: 'xen',
      title: 'Xen',
      emoji: '👽',
      hint: 'Reach the alien East',
    },
    {
      id: 'westworld',
      title: 'Westworld',
      emoji: '🤠',
      hint: 'Reach the alien West',
    },
    // 4. Out and about: birds, trees, other planes
    {
      id: 'geese_police',
      title: 'Geese police',
      emoji: '🪿',
      hint: 'Startle a goose',
    },
    {
      id: 'ruffling_feathers',
      title: 'Ruffling feathers',
      emoji: '🦆',
      hint: 'Scatter 10 flocks of ground birds',
      goal: 10,
    },
    {
      id: 'timber',
      title: 'Treehugger',
      emoji: '🌲',
      hint: 'Knock over 100 trees',
      goal: 100,
    },
    {
      id: 'wingman',
      title: 'Wingman',
      emoji: '🛩️',
      hint: 'Fly alongside a plane',
    },
    {
      id: 'grand_finale',
      title: 'Grand finale',
      emoji: '🎆',
      hint: 'Fly through a night fireworks show',
    },
    // 5. Buggy
    {
      id: 'bunny_hop',
      title: 'Bunny hop',
      emoji: '🐇',
      hint: 'Hop the rally car',
    },
    {
      id: 'tokyo_drift',
      title: 'Tokyo drift',
      emoji: '🏎️',
      hint: 'Hold a power slide',
    },
    {
      id: 'walk_on_water',
      title: 'Amphibious',
      emoji: '🛥️',
      hint: 'Drive out over water',
    },
    // 6. People and friends
    {
      id: 'odd_jobs',
      title: 'Odd jobs',
      emoji: '📦',
      hint: 'Finish a job',
    },
    {
      id: 'everybody_knows',
      title: 'Local legend',
      emoji: '🏅',
      hint: 'Meet everyone',
    },
    {
      id: 'squadron',
      title: 'Squadron',
      emoji: '🤝',
      hint: 'Fly with friends or bots',
    },
    // 7. The long haul
    {
      id: 'frequent_flyer',
      title: 'Frequent flyer',
      emoji: '🎖️',
      hint: 'Travel 100 km in all',
    },
  ];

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

  // Counts toward the ones with a goal: {id: number} or {id: [keys]}. They
  // keep counting after the unlock, so the card shows the running total.
  const PROGRESS_KEY = 'chill_flight_achievement_progress';
  let progressMap = (() => {
    try {
      return JSON.parse(localStorage.getItem(PROGRESS_KEY)) || {};
    } catch {
      return {};
    }
  })();

  function saveProgress() {
    try {
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(progressMap));
    } catch {
      // Storage full or unavailable - silently ignore
    }
  }

  /** How far along an achievement with a goal is (a count) */
  function getProgress(id) {
    const p = progressMap[id];
    return Array.isArray(p) ? p.length : p || 0;
  }

  function checkGoal(id) {
    const achievement = ACHIEVEMENTS.find((a) => a.id === id);
    if (achievement?.goal && getProgress(id) >= achievement.goal) unlock(id);
  }

  /** Count one more (a tree, a flock) toward an achievement's goal */
  function addProgress(id, amount = 1) {
    const p = progressMap[id];
    progressMap[id] = (typeof p === 'number' ? p : 0) + amount;
    saveProgress();
    checkGoal(id);
  }

  /** Count `key` toward an achievement's goal, once per different key */
  function addDistinct(id, key) {
    const list = Array.isArray(progressMap[id]) ? progressMap[id] : [];
    if (list.includes(key)) return;
    progressMap[id] = [...list, key];
    saveProgress();
    checkGoal(id);
  }

  // --- PUBLIC API ---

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
      // The count toward a goal: "12 / 100" while locked, the running total
      // once unlocked
      if (achievement.goal) {
        const n = getProgress(achievement.id);
        const countEl = document.createElement('div');
        countEl.className = 'achievement-card-count';
        countEl.textContent = unlocked
          ? n.toLocaleString()
          : `${Math.min(n, achievement.goal).toLocaleString()} / ${achievement.goal.toLocaleString()}`;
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
    addDistinct,
    getProgress,
    reset,
    renderAchievementsOverlay,
    updateButtonCounter,
    updateStats,
  };
})();
