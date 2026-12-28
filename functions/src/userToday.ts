import { toYmd } from '../../lib/days';

/**
 * The user's today, as a local date on this server. The day counts all work
 * on calendar days, and the server runs in UTC: for someone in Bangkok before
 * 07:00, "today" was yesterday, so an ongoing stay was a day short and a stay
 * starting today counted as the future. Falls back to UTC for profiles that
 * have not sent a timezone yet.
 */
export function userToday(timezone: string | null, now: Date = new Date()): Date {
  try {
    if (timezone) {
      const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
      const [y, m, d] = ymd.split('-').map(Number);
      if (y && m && d) return new Date(y, m - 1, d);
    }
  } catch {
    // Unknown zone name: fall through.
  }
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

const HOUR_MS = 60 * 60 * 1000;

/** Hours ahead of UTC in a zone at a moment. */
function offsetHours(timezone: string, now: Date): number {
  const wall = new Date(now.toLocaleString('en-US', { timeZone: timezone }));
  const utc = new Date(now.toLocaleString('en-US', { timeZone: 'UTC' }));
  return (wall.getTime() - utc.getTime()) / HOUR_MS;
}

/** A stop or stay, as far as its clock is concerned. `end_date` is null while it is still going on. */
export interface DatedPlace {
  start_date: string;
  end_date: string | null;
  country_code: string;
  longitude: number | null;
}

/**
 * Zones whose clock is far from what the sun says (Madrid, Chengdu, Mexico
 * City), or ends at a border the sun knows nothing of: by country, each
 * between two longitudes. Outside of them the sun decides.
 */
const KNOWN_ZONES: Record<string, [zone: string, west: number, east: number][]> = {
  BR: [['America/Sao_Paulo', -54, -30]],
  CA: [['America/Toronto', -90, -68]],
  CN: [['Asia/Shanghai', 90, 180]],
  ES: [['Europe/Madrid', -12, 5]],
  ID: [['Asia/Jakarta', 95, 114.4]],
  MN: [['Asia/Ulaanbaatar', 97, 120]],
  MX: [['America/Mexico_City', -105, -88], ['America/Cancun', -88, -86]],
  PT: [['Europe/Lisbon', -18, -6]],
  RU: [['Europe/Moscow', 23, 47]],
  UA: [['Europe/Kiev', 22, 41]],
  US: [['America/Chicago', -102, -86.4], ['America/New_York', -86.4, -66]],
};

/**
 * The zone a place is in. Most countries have one. In the others the phone's
 * own zone decides if it is one of theirs, then the longitude.
 */
function zoneOf(place: DatedPlace, timezone: string | null, now: Date): string | null {
  let zones: string[] = [];
  try {
    const locale = new Intl.Locale(`und-${place.country_code}`) as Intl.Locale & { getTimeZones?: () => string[]; timeZones?: string[] };
    zones = locale.getTimeZones?.() ?? locale.timeZones ?? [];
  } catch {
    // Not a country code: the phone's zone has to do.
  }
  if (zones.length <= 1) return zones[0] ?? timezone;
  if (timezone && zones.includes(timezone)) return timezone;
  const { longitude } = place;
  if (longitude === null) return timezone ?? zones[0];
  const known = KNOWN_ZONES[place.country_code.toUpperCase()]?.find(([, west, east]) => longitude >= west && longitude <= east);
  if (known) return known[0];
  // By the winter clock: with summer time, New York is as far from the sun as Chicago.
  const year = now.getUTCFullYear();
  const winter = (zone: string) => Math.min(offsetHours(zone, new Date(Date.UTC(year, 0, 1))), offsetHours(zone, new Date(Date.UTC(year, 6, 1))));
  const away = (zone: string) => Math.abs(winter(zone) - longitude / 15);
  return zones.reduce((best, zone) => (away(zone) < away(best) ? zone : best));
}

/**
 * Today for something written down without a date: the day it is at the stop
 * or stay that is running. The phone's zone is only as fresh as its last
 * sync, so it counts when none is.
 */
export function todayAt(places: DatedPlace[], timezone: string | null, now: Date = new Date()): string {
  for (const place of places) {
    const today = toYmd(userToday(zoneOf(place, timezone, now), now));
    if (place.start_date <= today && today <= (place.end_date ?? today)) return today;
  }
  return toYmd(userToday(timezone, now));
}
