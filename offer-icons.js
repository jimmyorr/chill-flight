// --- OFFER ICONS ---
// The line drawings on the buttons that offer something to do nearby
// (offerButton in ride.js), one for each kind of thing.
const LINES = {
  golf: '<path d="M9 20V3l9 4-9 4"/><path d="M4 20c2-1.6 9-1.6 13 0"/>',
  ski: '<circle cx="15" cy="4.5" r="1.8"/><path d="M4 16l15 5M13 8l-4 3 4 3-2 4M13 8l3 3h3"/>',
  fishing:
    '<path d="M3 12c4-6 10-6 14 0-4 6-10 6-14 0z"/><path d="M17 12l4-4v8zM7.5 11.2v.1"/>',
  glider: '<path d="M2 11L12 4l10 7-10-2zM12 9l-3 8h6l-3-8M8 20h8"/>',
  race: '<path d="M5 21V4h14v10H5M12 4v10M5 9h14"/>',
  balloon:
    '<path d="M12 2a7 7 0 0 1 7 7c0 4-4 5-4.5 8h-5C9 14 5 13 5 9a7 7 0 0 1 7-7z"/><path d="M10 21h4M12 2c-3 4-3 10-1 15M12 2c3 4 3 10 1 15"/>',
  train:
    '<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M8 21l2-4M16 21l-2-4M9 14h.1M15 14h.1"/>',
  ferry: '<path d="M3 14h18l-3 5H6zM6 14V9h11v5M9 9V5h4v4"/>',
  airship:
    '<ellipse cx="11" cy="9" rx="9" ry="5"/><path d="M19 7l3-3v10l-3-3M8 14v3h6v-3"/>',
  fireworks:
    '<path d="M12 9V3M12 15v6M9 12H3M15 12h6M9.9 9.9L6 6M14.1 14.1L18 18M14.1 9.9L18 6M9.9 14.1L6 18"/>',
  lanterns: '<path d="M7 5h10l2 11H5zM9 20h6M12 16v-4"/>',
};

export const offerIcon = (kind) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true">${LINES[kind]}</svg>`;
