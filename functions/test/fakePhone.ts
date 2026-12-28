// Stand-ins for what lib/location.ts and lib/database.ts talk to: the
// position, the geocoder, AsyncStorage, the session, and expo-sqlite on
// Node's own in-memory SQLite. One file, mapped to all of them by
// scripts/test.mjs; the test drives them through `phone`.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

interface Position {
  coords: { latitude: number; longitude: number; accuracy: number };
  timestamp: number;
}

export const phone = {
  position: null as Position | null,
  /** What the geocoder answers; nothing without a network. */
  geocoded: null as { city: string; isoCountryCode: string } | null,
  storage: new Map<string, string>(),
  /** SQL for what an installed app left on the phone, run before the first open. */
  installed: '',
};

// ── expo-location ──
export const Accuracy = { Low: 1, Balanced: 3 };
export async function getForegroundPermissionsAsync(): Promise<{ status: string }> {
  return { status: 'granted' };
}
export const getBackgroundPermissionsAsync = getForegroundPermissionsAsync;
export const requestForegroundPermissionsAsync = getForegroundPermissionsAsync;
export const requestBackgroundPermissionsAsync = getForegroundPermissionsAsync;
export async function getLastKnownPositionAsync(): Promise<Position | null> {
  return phone.position;
}
export const getCurrentPositionAsync = getLastKnownPositionAsync;
export async function reverseGeocodeAsync(): Promise<{ city: string; isoCountryCode: string }[]> {
  return phone.geocoded ? [phone.geocoded] : [];
}
export async function geocodeAsync(): Promise<[]> {
  return [];
}
export async function startLocationUpdatesAsync(): Promise<void> {}
export async function stopLocationUpdatesAsync(): Promise<void> {}
export const ActivityType = { Other: 1 };

// ── expo-task-manager ──
export function defineTask(): void {}
export async function isTaskRegisteredAsync(): Promise<boolean> {
  return true;
}

// ── react-native ──
export const Platform = { OS: 'ios' };
export const AppState = { currentState: 'active' };

// ── lib/firebase, lib/monitoring, lib/analytics ──
export const auth = { authStateReady: async () => {}, currentUser: { uid: 'me' } };
export function reportError(err: unknown): void {
  throw err;
}
export function track(): void {}

// ── expo-sqlite ──
type Params = (SQLInputValue | undefined)[];
const bind = (params: Params = []) => params.map((p) => p ?? null);

export async function openDatabaseAsync() {
  const database = new DatabaseSync(':memory:');
  if (phone.installed) database.exec(phone.installed);
  const handle = {
    execAsync: async (sql: string) => database.exec(sql),
    runAsync: async (sql: string, params?: Params) => {
      const result = database.prepare(sql).run(...bind(params));
      return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
    },
    getFirstAsync: async (sql: string, params?: Params) => database.prepare(sql).get(...bind(params)) ?? null,
    getAllAsync: async (sql: string, params?: Params) => database.prepare(sql).all(...bind(params)),
    // As on the phone, the transaction writes on its own object: the app
    // makes the writes of this one wait their turn.
    withExclusiveTransactionAsync: async (work: (tx: unknown) => Promise<void>) => work(tx),
    withTransactionAsync: async (work: () => Promise<void>) => work(),
  };
  const tx = { ...handle };
  return handle;
}

// ── AsyncStorage ──
export default {
  multiGet: async (keys: string[]) => keys.map((key) => [key, phone.storage.get(key) ?? null]),
  multiSet: async (pairs: [string, string][]) => {
    for (const [key, value] of pairs) phone.storage.set(key, value);
  },
};
