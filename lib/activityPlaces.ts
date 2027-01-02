import * as Location from 'expo-location';
import { cityCoords } from './geocoding';
import { setActivityPoint, type LocalActivity } from './activities';
import { requireEditable } from './database';

/** What was looked up in this session, found or not: the geocoder is rate-limited and never asked the same twice. */
const tried = new Set<string>();

type Point = { latitude: number; longitude: number };

/** Closer than this to the city's own point, a result is the city, not the place. */
const CITY_CENTRE_M = 400;
/** Closer than this, two answers of the geocoder are the same one. */
const SAME_ANSWER_M = 30;

function metres(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLng = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/** The system geocoder: null when it does not know the place, an error when it could not be asked (no connection, too many questions). */
export async function askGeocoder(query: string): Promise<Point | null> {
  const [first] = await Location.geocodeAsync(query);
  return first ? { latitude: first.latitude, longitude: first.longitude } : null;
}

/** The geocoder's own middle of a city, kept for the session. */
const ownCentres = new Map<string, Point | null>();

/**
 * Is the result just the middle of the city? The geocoder answers with that
 * for a place it does not know, and its middle can be a kilometre from the
 * one in our city list, so it is compared with both. Throws when the
 * geocoder could not be asked.
 */
export async function isJustTheCity(found: Point, city: string, country: string, countryCode: string): Promise<boolean> {
  const listed = await cityCoords(city, country, countryCode);
  if (listed && metres(found, listed) < CITY_CENTRE_M) return true;
  const query = `${city}, ${country}`;
  if (!ownCentres.has(query)) ownCentres.set(query, await askGeocoder(query));
  const own = ownCentres.get(query);
  return !!own && metres(found, own) < SAME_ANSWER_M;
}

/**
 * Where the named places are, for the activities that have a name or an
 * address but no point yet (typed in, suggested, read out of a post). The
 * system geocoder answers, one after the other; what it finds is stored on
 * the activity, so it syncs and is never looked up again. A result that is
 * just the middle of the city means the place was not known, and is not
 * kept: a pin on the town hall would be worse than none.
 *
 * Calls `onFound` after each one, so the page can show the map as it lands.
 */
export async function locateActivities(
  list: LocalActivity[],
  stopOf: (a: LocalActivity) => { city: string; country: string; country_code: string | null } | null,
  onFound: () => void,
): Promise<void> {
  const missing = list.filter((a) => a.latitude === null);
  if (missing.length === 0) return;
  try {
    await requireEditable(missing[0].journey_id);
  } catch {
    return; // A friend's trip we only look at: they look it up.
  }
  for (const a of missing) {
    const name = a.place ?? a.address;
    const stop = stopOf(a);
    if (!name || !stop) continue;
    const query = [a.place, a.address, stop.city, stop.country].filter(Boolean).join(', ');
    // With the words, not the id alone: a place renamed is a new question.
    const key = `${a.id}|${query}`;
    if (tried.has(key)) continue;
    tried.add(key);
    let found: Point | null;
    try {
      found = await askGeocoder(query);
      if (!found || (await isJustTheCity(found, stop.city, stop.country, stop.country_code ?? ''))) continue;
    } catch {
      // Not asked, so not tried: the next look starts again here.
      tried.delete(key);
      return;
    }
    // The city's own result for a place in another city (a Pattaya post on
    // a Bangkok stop) is fine: it is where the place is.
    try {
      await setActivityPoint(a.id, a.updated_at, { latitude: found.latitude, longitude: found.longitude });
      onFound();
    } catch {
      // Gone meanwhile, or not ours to change: the next look tries nothing.
    }
  }
}
