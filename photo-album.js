// --- PHOTO ALBUM ---
// Every photo you take in photo mode (photo-mode.js), find or not, kept
// across days in the browser for the Logbook's Photos (logbook-screen.js):
// the newest MAX_PHOTOS, oldest dropped first (and sooner if storage is
// full).
import {ChillFlightLogic} from './chill-flight-logic.js';
import {EXPLORE} from './finds-logic.js';
import {hooks} from './hooks.js';

const ALBUM_KEY = 'chill_flight_album';
export const MAX_PHOTOS = 24;

// Newest first: {url (a JPEG data URL), at (ms since 1970)}
export let album = [];

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(ALBUM_KEY));
    if (!Array.isArray(saved)) return;
    album = saved
      .filter(
        (p) =>
          p &&
          typeof p.url === 'string' &&
          p.url.startsWith('data:image/') &&
          Number.isFinite(p.at)
      )
      .slice(0, MAX_PHOTOS);
  } catch {
    /* nothing saved, or storage unavailable */
  }
}

function save() {
  // Full storage: drop the oldest till it fits (or nothing's left)
  while (album.length) {
    try {
      localStorage.setItem(ALBUM_KEY, JSON.stringify(album));
      return;
    } catch {
      if (album.length === 1) return; // it lasts this visit
      album.pop();
    }
  }
  try {
    localStorage.removeItem(ALBUM_KEY);
  } catch {
    /* storage unavailable */
  }
}

if (EXPLORE && ChillFlightLogic.urlParams?.get('logbook') !== 'reset') load();

// Keeps a photo (a data URL); whether it was
export function addPhoto(url) {
  if (!url) return false;
  album.unshift({url, at: Date.now()});
  album.length = Math.min(album.length, MAX_PHOTOS);
  save();
  hooks.onFindLog?.();
  return true;
}

export function deletePhoto(at) {
  album = album.filter((p) => p.at !== at);
  save();
  hooks.onFindLog?.();
}
