// Citymapper's documented directions link:
// https://citymapper.com/directions?endcoord=<lat>,<lng>&endname=<name>&startcoord=...&arriveby=<ISO 8601>
// The same address opens the app when it is installed and the website when it is not.
// Citymapper's public routing API has closed, so this app never shows a Citymapper travel time.

import { distanceMetres, hasLocation } from './venues.js';
import { fromEpoch, toHHMM } from './dates.js';

const coord = (place) => `${Number(place.lat.toFixed(6))},${Number(place.lng.toFixed(6))}`;

export function directionsUrl({ to, from, arriveBy }) {
  if (!hasLocation(to)) return null;
  const params = [];
  const add = (key, value) => value && params.push(`${key}=${encodeURIComponent(value)}`);
  if (hasLocation(from)) {
    add('startcoord', coord(from));
    add('startname', from.name);
  }
  add('endcoord', coord(to));
  add('endname', to.name);
  add('endaddress', to.address);
  if (arriveBy) {
    const at = fromEpoch(arriveBy);
    add('arriveby', `${at.date}T${toHHMM(at.minutes)}:00+08:00`);
  }
  return `https://citymapper.com/directions?${params.join('&')}`;
}

const DETOUR = 1.35; // Campus paths are rarely straight.
const METRES_PER_MINUTE = 75;

/** A rough walking time from straight-line distance. Not a route, and always labelled as an estimate. */
export function estimateWalk(from, to) {
  if (!hasLocation(from) || !hasLocation(to)) return null;
  const metres = distanceMetres(from, to) * DETOUR;
  return { metres: Math.round(metres / 10) * 10, minutes: Math.max(1, Math.round(metres / METRES_PER_MINUTE)) };
}
