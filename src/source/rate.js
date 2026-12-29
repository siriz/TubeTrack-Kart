// How fast the drive is shown. Boost speeds the world up, a crash slows it down; both change the
// distance between the picture and the look-ahead, which must neither run out nor grow forever.

const MIN_LEAD = 1.7; // s of known road that must remain

/**
 * @param shown rate used until now, @param wanted by the game (1 = as filmed)
 * @param lead seconds the analysis is ahead of the picture
 * @param nominal lead to return to when nothing special happens (0: the look-ahead adjusts itself)
 */
export function raceRate(shown, wanted, lead, nominal, dt) {
  let r = wanted;
  if (r > 1) r = 1 + (r - 1) * clamp01((lead - MIN_LEAD) / 0.8);
  else if (r < 1 && nominal && lead > nominal * 2) r = 1;
  else if (r === 1 && nominal) r = lead < nominal - 0.15 ? 0.95 : lead > nominal + 3 ? 1.15 : lead > nominal + 0.6 ? 1.06 : 1;
  if (lead < MIN_LEAD * 0.7) r = Math.min(r, 0.8);
  return shown + (r - shown) * Math.min(1, 5 * dt);
}

const clamp01 = (x) => Math.max(0, Math.min(1, x));
