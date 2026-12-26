import type { Journey } from './database';
import { countDays, eachDay, fromYmd, toYmd } from './days';
import { haversineKm } from '../utils/geography';

/**
 * A trip is not ended by hand: it is over once its last day is. Nothing is
 * stored, so moving the end date back or forth moves the trip along, on
 * every phone that has it.
 */
export function isPastTrip(lastEnd: string | null | undefined, today = toYmd(new Date())): boolean {
  return !!lastEnd && lastEnd < today;
}

/**
 * The Plan tab's two halves. Ahead: under way and upcoming, the next one
 * first, then trips that have no dates yet. Past: the album, newest first.
 */
export function splitJourneys(journeys: Journey[], today = toYmd(new Date())): { ahead: Journey[]; past: Journey[] } {
  const ahead: Journey[] = [];
  const past: Journey[] = [];
  for (const j of journeys) (isPastTrip(j.last_end, today) ? past : ahead).push(j);
  // Sorting is stable: trips without dates keep the order they came in (newest first).
  ahead.sort((a, b) => (a.first_start ?? '9999').localeCompare(b.first_start ?? '9999'));
  past.sort((a, b) => (b.last_end ?? '').localeCompare(a.last_end ?? ''));
  return { ahead, past };
}

export interface RoutePoint {
  latitude: number;
  longitude: number;
}

/** The stops of a trip that have a place on the map, in order (see getAllJourneys). */
export function journeyRoute(journey: Pick<Journey, 'route'>): RoutePoint[] {
  if (!journey.route) return [];
  try {
    const raw: unknown = JSON.parse(journey.route);
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((p): p is [number, number] => Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number')
      .map(([latitude, longitude]) => ({ latitude, longitude }));
  } catch {
    return [];
  }
}

/** The country codes of a trip, each once. */
export function journeyCountries(journey: Pick<Journey, 'countries'>): string[] {
  try {
    const raw: unknown = journey.countries ? JSON.parse(journey.countries) : [];
    return Array.isArray(raw) ? [...new Set(raw.filter((c): c is string => typeof c === 'string' && c.length > 0))] : [];
  } catch {
    return [];
  }
}

/** First to last day, both counted. */
export function journeyDays(journey: Pick<Journey, 'first_start' | 'last_end'>): number {
  if (!journey.first_start || !journey.last_end) return 0;
  return Math.max(1, countDays(fromYmd(journey.first_start), fromYmd(journey.last_end)));
}

/** Days spent on any of these trips; a day two trips share counts once. */
export function daysOnTheRoad(journeys: Pick<Journey, 'first_start' | 'last_end'>[]): number {
  const days = new Set<string>();
  for (const j of journeys) {
    if (j.first_start && j.last_end) eachDay(fromYmd(j.first_start), fromYmd(j.last_end), (d) => days.add(d));
  }
  return days.size;
}

/**
 * Kilometres from stop to stop as the crow flies: what the trip knows. Tens
 * from a hundred on, because the last digit would claim more than that.
 */
export function routeKm(route: RoutePoint[]): number {
  let km = 0;
  for (let i = 1; i < route.length; i++) {
    km += haversineKm(route[i - 1].latitude, route[i - 1].longitude, route[i].latitude, route[i].longitude);
  }
  return km >= 100 ? Math.round(km / 10) * 10 : Math.round(km);
}
