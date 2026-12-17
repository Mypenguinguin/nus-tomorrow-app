import { VENUES } from '../data/venues.data.js';

// Names are only given where the code clearly maps to one building.
const BUILDING_NAMES = {
  COM1: 'Computing 1', COM2: 'Computing 2', COM3: 'Computing 3', COM4: 'Computing 4',
  BIZ1: 'Business School 1', BIZ2: 'Business School 2',
  CLB: 'Central Library', ERC: 'Education Resource Centre, UTown', UTSRC: 'Stephen Riady Centre, UTown',
  TP: 'Town Plaza, UTown', CAPT: 'College of Alice and Peter Tan', RC4: 'Residential College 4', TC: 'Tembusu College',
  YSTCM: 'Yong Siew Toh Conservatory of Music', I3: 'i3 Building', USP: 'Cinnamon College',
};

// Everyday names that are not venue codes in the data.
const ALIASES = { UTOWN: 'UTSRC', UNIVERSITYTOWN: 'UTSRC', CENTRALLIBRARY: 'CLB' };

const compact = (text) => String(text || '').toUpperCase().replace(/[\s_]+/g, '').replace(/-/g, '');
export const buildingCode = (venue) => {
  const match = /^([A-Za-z]+\d*[A-Za-z]?)(?=$|[-_ /])/.exec(String(venue || '').trim());
  return match ? match[1].toUpperCase() : String(venue || '').trim().toUpperCase();
};

export const isOnline = (venue) => /^e-?(learn|hybrid)/i.test(venue || '');

const METRES_PER_DEGREE = 111195;
export function distanceMetres(a, b) {
  const x = (a.lng - b.lng) * METRES_PER_DEGREE * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  const y = (a.lat - b.lat) * METRES_PER_DEGREE;
  return Math.hypot(x, y);
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

let index;
function getIndex() {
  if (index) return index;
  const exact = new Map();
  const groups = new Map();
  for (const [code, [room, floor, lat, lng]] of Object.entries(VENUES)) {
    const entry = { code, room, floor, lat, lng };
    if (!exact.has(compact(code))) exact.set(compact(code), entry);
    const building = buildingCode(code);
    if (!groups.has(building)) groups.set(building, []);
    groups.get(building).push(entry);
  }
  const buildings = new Map();
  for (const [code, rooms] of groups) {
    // Use the middle of the rooms that sit together, and give up if they do not.
    const centre = { lat: median(rooms.map((r) => r.lat)), lng: median(rooms.map((r) => r.lng)) };
    const near = rooms.filter((r) => distanceMetres(r, centre) <= 120);
    if (near.length < rooms.length * 0.6) continue;
    const mean = (key) => near.reduce((sum, r) => sum + r[key], 0) / near.length;
    buildings.set(code, { code, name: BUILDING_NAMES[code] || code, lat: mean('lat'), lng: mean('lng'), rooms: near.length });
  }
  index = { exact, buildings };
  return index;
}

/**
 * Finds a venue on the map.
 * status: 'saved' | 'room' | 'building' | 'online' | 'none' | 'unknown'
 * `saved` holds the user's own corrections, { venueOrBuildingCode: { name, lat, lng } }.
 */
export function resolveVenue(venue, saved = {}) {
  const text = String(venue || '').trim();
  if (!text) return { status: 'none', venue: '', name: 'Venue not set' };
  if (isOnline(text)) return { status: 'online', venue: text, name: 'Online' };

  const building = buildingCode(text);
  const own = saved[text.toUpperCase()] || saved[building];
  if (own) return { status: 'saved', venue: text, building, name: own.name || text, lat: own.lat, lng: own.lng };

  const { exact, buildings } = getIndex();
  const room = exact.get(compact(text));
  if (room) {
    const group = buildings.get(buildingCode(room.code));
    return {
      status: 'room', venue: text, building: buildingCode(room.code), name: text, room: room.room === text ? '' : room.room,
      floor: room.floor, lat: room.lat, lng: room.lng,
      // A room far from the rest of its building is probably an old or wrong entry.
      doubtful: Boolean(group && distanceMetres(group, room) > 400),
    };
  }
  const alias = ALIASES[compact(text)];
  const known = buildings.get(alias || building);
  if (known) return { status: 'building', venue: text, building: known.code, name: alias ? text : known.name, lat: known.lat, lng: known.lng };
  return { status: 'unknown', venue: text, building, name: text };
}

export const hasLocation = (place) => Number.isFinite(place?.lat) && Number.isFinite(place?.lng);

export function searchVenues(query, limit = 12) {
  const needle = compact(query);
  if (!needle) return [];
  const { exact, buildings } = getIndex();
  const results = [];
  for (const b of buildings.values()) {
    if (compact(b.code).startsWith(needle) || compact(b.name).includes(needle)) {
      results.push({ code: b.code, name: b.name, detail: 'Building', lat: b.lat, lng: b.lng, rank: compact(b.code) === needle ? 0 : 1 });
    }
  }
  for (const [key, r] of exact) {
    if (key.startsWith(needle) || compact(r.room).includes(needle)) {
      results.push({ code: r.code, name: r.code, detail: r.room, lat: r.lat, lng: r.lng, rank: 2 });
    }
  }
  return results.sort((a, b) => a.rank - b.rank || a.code.localeCompare(b.code, 'en', { numeric: true })).slice(0, limit);
}

export const inSingapore = ({ lat, lng }) => lat > 1.1 && lat < 1.5 && lng > 103.5 && lng < 104.1;

/** Reads '1.2948, 103.7749' as copied from a map app. */
export function parseCoordinates(text) {
  const match = /(-?\d{1,3}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)/.exec(String(text || ''));
  if (!match) return null;
  const point = { lat: Number(match[1]), lng: Number(match[2]) };
  return inSingapore(point) ? point : null;
}
