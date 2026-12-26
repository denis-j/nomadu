import AsyncStorage from '@react-native-async-storage/async-storage';
import { getAllJourneys, type Journey } from './database';
import { fromYmd, toYmd } from './days';
import { journeyRoute, splitJourneys } from './tripPhase';

/**
 * Which trips had their landing moment. It comes once per trip, and only
 * while the trip is fresh: a new phone or an old plan with dates moved into
 * last year should not greet anyone with a trip from back then.
 */
const KEY = '@trips_landed_v1';
const FRESH_DAYS = 14;

const idOf = (j: Journey) => j.sync_id ?? `local-${j.id}`;

async function readSeen(): Promise<string[]> {
  try {
    const raw: unknown = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** The trip that just ended and was not welcomed back yet, or null. */
export async function findLandedTrip(): Promise<Journey | null> {
  const [journeys, seen] = await Promise.all([getAllJourneys(), readSeen()]);
  const since = fromYmd(toYmd(new Date()));
  since.setDate(since.getDate() - FRESH_DAYS);
  const from = toYmd(since);
  return splitJourneys(journeys).past.find((j) => (j.last_end ?? '') >= from && !seen.includes(idOf(j)) && journeyRoute(j).length > 0) ?? null;
}

/** Shown: this trip, and any that ended before it, which would otherwise queue up behind it. */
export async function markLanded(journey: Journey): Promise<void> {
  const [journeys, seen] = await Promise.all([getAllJourneys(), readSeen()]);
  const older = splitJourneys(journeys).past.filter((j) => (j.last_end ?? '') <= (journey.last_end ?? ''));
  await AsyncStorage.setItem(KEY, JSON.stringify([...new Set([...seen, idOf(journey), ...older.map(idOf)])]));
}
