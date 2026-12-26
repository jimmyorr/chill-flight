// --- THE NIGHT CALENDAR ---
// Fireworks, the lantern festival and hot air balloons by night take turns,
// so there's never more than one of them in the sky: one night in three
// each, by the world clock, the same for everyone. Pure maths
// (npm run test:lanterns).

export const NIGHTS = ['fireworks', 'lanterns', 'balloons'];

/** What night `nightIndex` (nightClockState) is for. */
export function nightKind(nightIndex) {
  const n = NIGHTS.length;
  return NIGHTS[((nightIndex % n) + n) % n];
}

/** The first night of `kind`, from `nightIndex` on. */
export function nextNight(nightIndex, kind) {
  let n = nightIndex;
  while (nightKind(n) !== kind) n++;
  return n;
}

/** How many nights of its kind came before it. */
export const nightTurn = (nightIndex) => Math.floor(nightIndex / NIGHTS.length);
