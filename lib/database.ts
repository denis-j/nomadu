import * as SQLite from 'expo-sqlite';
import * as Crypto from 'expo-crypto';
import { editStamp, localIsNewer, parseSyncStamp } from './syncTime';
import { chainDates, countDays, toYmd } from './days';
import { localChanged, timelineChanged } from './syncTrigger';
import { getCountryName } from '../utils/geography';

// ─── Stats Queries ───

import type { Stats } from './stats';
import { memberTravellerId, newRowId } from './members';
import { mergeLegs, mergeTravellers, sameContent } from './tripMerge';

let db: SQLite.SQLiteDatabase | null = null;
let opening: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Open the database, running migrations once.
 *
 * The in-flight promise is memoised, not just the finished handle. Callers
 * arrive in parallel (`prefetchAll` alone fires getAllTrips, getStats and
 * getAllJourneys through Promise.all), and each `await` yields before `db` is
 * assigned. Guarding on the handle alone let all three past the check, so all
 * three ran `migrate()` at once: they read `PRAGMA table_info(trips)` before
 * any of them had added a column, then each issued the same ALTER TABLE and
 * two failed with "duplicate column name: sync_id".
 *
 * That happened on every fresh install, where the ALTERs actually have work to
 * do, and left the first launch with an empty prefetch cache.
 */
export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (db) return db;
  if (!opening) {
    opening = (async () => {
      const database = await SQLite.openDatabaseAsync('nomad.db');
      await migrate(database);
      db = oneWriterAtATime(database);
      return db;
    })().catch((err) => {
      // Let the next caller retry instead of being stuck on a rejected promise.
      opening = null;
      throw err;
    });
  }
  return opening;
}

/**
 * SQLite lets one connection write at a time, and a transaction here runs on
 * a connection of its own: whatever else wanted to write meanwhile (an edit
 * while the first sync applies a trip) failed with "database is locked" and
 * was lost. So every write waits for the one before it. Reads do not wait.
 * Inside a transaction only its own `tx` may write, anything else would wait
 * for the transaction it is part of.
 */
function oneWriterAtATime(database: SQLite.SQLiteDatabase): SQLite.SQLiteDatabase {
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <A extends unknown[], R>(write: (...args: A) => Promise<R>) => (...args: A): Promise<R> => {
    const result = last.then(() => write(...args));
    last = result.catch(() => {});
    return result;
  };
  database.runAsync = inTurn(database.runAsync.bind(database)) as typeof database.runAsync;
  database.execAsync = inTurn(database.execAsync.bind(database));
  database.withExclusiveTransactionAsync = inTurn(database.withExclusiveTransactionAsync.bind(database));
  return database;
}

/** Several writes as one: all of them or none, and nothing of the sync in between. */
async function inTransaction<T>(work: (tx: SQLite.SQLiteDatabase) => Promise<T>): Promise<T> {
  let result: T;
  await (await getDatabase()).withExclusiveTransactionAsync(async (tx) => {
    result = await work(tx);
  });
  return result!;
}

/**
 * Bump when `migrate` gains a step. Every step is written to be safe to run
 * again, but running all of them (table checks, duplicate clean-ups, a pass
 * over every journey's stops) on each launch, background location wakes
 * included, was work before the first screen for nothing.
 */
// 6: journeys.shared_base and the activities table. Both were added to the
// steps without a bump at first, so installs already at 5 never got them
// and every pull of a journey failed on the missing column.
// 7: the expenses table.
// 8: journey_travellers.renamed.
// 9: trips.extension.
// 10: journey_documents.former_traveller.
// 11: user_visas.file_name, file_mime.
// 12: accommodation_options.latitude, longitude, image_url.
// 13: accommodations.base.
// 14: journey_documents.base.
const SCHEMA_VERSION = 15;

async function migrate(database: SQLite.SQLiteDatabase): Promise<void> {
  // Per connection, so on every open.
  await database.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
  `);
  const version = await database.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  if ((version?.user_version ?? 0) >= SCHEMA_VERSION) return;

  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS trips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      city TEXT NOT NULL,
      country TEXT NOT NULL,
      country_code TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      start_date TEXT NOT NULL,
      end_date TEXT,
      days INTEGER DEFAULT 1
    );
  `);

  // Plans table
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS plans (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      city         TEXT NOT NULL,
      country      TEXT NOT NULL,
      country_code TEXT NOT NULL,
      latitude     REAL,
      longitude    REAL,
      start_date   TEXT NOT NULL,
      end_date     TEXT NOT NULL,
      transport    TEXT NOT NULL DEFAULT 'flight',
      notes        TEXT,
      created_at   TEXT DEFAULT (datetime('now')),
      updated_at   TEXT DEFAULT (datetime('now'))
    );
  `);

  // Journey tables
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS journeys (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      title      TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS journey_legs (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      journey_id   INTEGER NOT NULL REFERENCES journeys(id) ON DELETE CASCADE,
      city         TEXT NOT NULL,
      country      TEXT NOT NULL,
      country_code TEXT NOT NULL,
      latitude     REAL,
      longitude    REAL,
      start_date   TEXT NOT NULL,
      end_date     TEXT NOT NULL,
      transport    TEXT NOT NULL DEFAULT 'flight',
      notes        TEXT,
      sort_order   INTEGER DEFAULT 0,
      created_at   TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS journey_travellers (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      journey_id INTEGER NOT NULL REFERENCES journeys(id) ON DELETE CASCADE,
      name       TEXT NOT NULL,
      sort_order INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS journey_documents (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      journey_id   INTEGER NOT NULL REFERENCES journeys(id) ON DELETE CASCADE,
      traveller_id INTEGER REFERENCES journey_travellers(id) ON DELETE SET NULL,
      kind         TEXT NOT NULL,
      title        TEXT NOT NULL,
      file_name    TEXT NOT NULL,
      mime         TEXT,
      created_at   TEXT DEFAULT (datetime('now'))
    );
  `);

  // User-entered visas. These override the citizenship-aware defaults in
  // constants/visaPolicies.ts when an active visa exists for a country.
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS user_visas (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      country_code        TEXT NOT NULL,
      label               TEXT NOT NULL,
      valid_from          TEXT NOT NULL,
      valid_to            TEXT NOT NULL,
      max_days_per_stay   INTEGER,
      max_days_per_window INTEGER,
      window_days         INTEGER,
      entries_allowed     TEXT NOT NULL DEFAULT 'multiple',
      notes               TEXT,
      created_at          TEXT DEFAULT (datetime('now')),
      updated_at          TEXT,
      sync_id             TEXT,
      deleted             INTEGER DEFAULT 0
    );
  `);

  // Accommodation planning, one plan per journey stop (see
  // lib/accommodationModel.ts). Keyed by the stop's sync id rather than its
  // local row id: local ids never leave the phone, and the same sync id is
  // the cloud document id, so a plan an agent wrote and a plan typed in here
  // are the same row. No foreign key to journey_legs on purpose: legs are
  // deleted physically on a pull, and a cascade would drop the plan without
  // a tombstone, so the cloud copy would come straight back. Rows are
  // tombstoned instead (`deleted`), like journeys.
  //
  // Requirements and booking are stored as JSON: each is read and written
  // as one unit and never queried by field. Options get their own rows, they
  // are added, edited and picked one at a time.
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS accommodations (
      id                      INTEGER PRIMARY KEY AUTOINCREMENT,
      sync_id                 TEXT NOT NULL UNIQUE,
      journey_sync_id         TEXT NOT NULL,
      needed                  INTEGER NOT NULL DEFAULT 1,
      status                  TEXT NOT NULL DEFAULT 'open',
      check_in                TEXT NOT NULL,
      check_out               TEXT NOT NULL,
      requirements            TEXT NOT NULL DEFAULT '{}',
      selected_option_sync_id TEXT,
      booking                 TEXT,
      notes                   TEXT,
      created_at              TEXT DEFAULT (datetime('now')),
      updated_at              TEXT NOT NULL,
      deleted                 INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_accommodations_journey ON accommodations(journey_sync_id);
    CREATE TABLE IF NOT EXISTS accommodation_options (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      accommodation_id    INTEGER NOT NULL REFERENCES accommodations(id) ON DELETE CASCADE,
      sync_id             TEXT NOT NULL UNIQUE,
      name                TEXT NOT NULL,
      platform            TEXT,
      url                 TEXT,
      address             TEXT,
      check_in            TEXT NOT NULL,
      check_out           TEXT NOT NULL,
      total_price         REAL,
      price_per_night     REAL,
      currency            TEXT,
      fees                REAL,
      rating              REAL,
      rating_scale        INTEGER NOT NULL DEFAULT 5,
      review_count        INTEGER,
      cancellation_policy TEXT,
      amenities           TEXT NOT NULL DEFAULT '[]',
      score               REAL,
      risks               TEXT,
      notes               TEXT,
      last_checked_at     TEXT,
      sort_order          INTEGER NOT NULL DEFAULT 0,
      latitude            REAL,
      longitude           REAL,
      image_url           TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_accommodation_options_plan ON accommodation_options(accommodation_id);

    -- Things to do (lib/activityModel.ts): many per stop, one row each, so
    -- two people adding ideas never write over each other. Keyed by their
    -- own sync id, which is the cloud document id. The stop is referenced by
    -- its sync id and may be empty (not placed yet) or point at a stop that
    -- is gone, which the app shows as not placed. Tombstoned like the rest;
    -- followed and dirty work as on accommodations.
    CREATE TABLE IF NOT EXISTS activities (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      sync_id         TEXT NOT NULL UNIQUE,
      journey_sync_id TEXT NOT NULL,
      stop_sync_id    TEXT,
      title           TEXT NOT NULL,
      category        TEXT NOT NULL DEFAULT 'other',
      status          TEXT NOT NULL DEFAULT 'idea',
      place           TEXT,
      address         TEXT,
      latitude        REAL,
      longitude       REAL,
      url             TEXT,
      price           REAL,
      currency        TEXT,
      notes           TEXT,
      source          TEXT NOT NULL DEFAULT 'manual',
      source_url      TEXT,
      image_url       TEXT,
      sort_order      INTEGER NOT NULL DEFAULT 0,
      updated_at      TEXT NOT NULL,
      deleted         INTEGER NOT NULL DEFAULT 0,
      followed        INTEGER NOT NULL DEFAULT 0,
      dirty           INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_activities_journey ON activities(journey_sync_id);

    -- Expenses (lib/expenseModel.ts): what someone paid on a trip and how it
    -- is split, one row each, keyed by their own sync id like activities.
    -- Who paid and the shares name travellers by their sync id; the receipt
    -- is a journey document of kind "receipt". Tombstoned, followed and
    -- dirty as on activities.
    CREATE TABLE IF NOT EXISTS expenses (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      sync_id             TEXT NOT NULL UNIQUE,
      journey_sync_id     TEXT NOT NULL,
      stop_sync_id        TEXT,
      title               TEXT NOT NULL,
      amount              REAL NOT NULL,
      currency            TEXT NOT NULL,
      paid_by             TEXT,
      shares              TEXT NOT NULL DEFAULT '[]',
      date                TEXT NOT NULL,
      category            TEXT NOT NULL DEFAULT 'other',
      notes               TEXT,
      receipt_document_id TEXT,
      source              TEXT NOT NULL DEFAULT 'manual',
      updated_at          TEXT NOT NULL,
      deleted             INTEGER NOT NULL DEFAULT 0,
      followed            INTEGER NOT NULL DEFAULT 0,
      dirty               INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_expenses_journey ON expenses(journey_sync_id);

    CREATE TABLE IF NOT EXISTS app_meta (
      key   TEXT PRIMARY KEY,
      value TEXT
    );
  `);

  // Migration: add sync columns
  const columns = await database.getAllAsync<{ name: string }>(
    `PRAGMA table_info(trips)`,
  );
  const colNames = columns.map((c) => c.name);
  if (!colNames.includes('sync_id')) {
    await database.execAsync(`ALTER TABLE trips ADD COLUMN sync_id TEXT`);
  }
  if (!colNames.includes('updated_at')) {
    await database.execAsync(`ALTER TABLE trips ADD COLUMN updated_at TEXT`);
  }
  if (!colNames.includes('deleted')) {
    await database.execAsync(`ALTER TABLE trips ADD COLUMN deleted INTEGER DEFAULT 0`);
  }
  if (!colNames.includes('extension')) {
    await database.execAsync(`ALTER TABLE trips ADD COLUMN extension TEXT`);
  }

  // Migration: one row per cloud document.
  //
  // `sync_id` is the Firestore document id, so it can only ever describe one
  // local row. Nothing enforced that, and two writers raced: the first
  // onSnapshot callback delivers the whole collection as "added" while
  // pullTripsFromCloud fetches the same documents. Both did SELECT-then-INSERT,
  // both missed, both inserted. Every synced trip existed twice, which doubled
  // every day count downstream.
  //
  // Duplicates are exact copies of the same document, so the lowest id wins and
  // the rest go. The index then makes the race impossible rather than unlikely.
  await database.execAsync(`
    DELETE FROM trips WHERE sync_id IS NOT NULL AND id NOT IN (
      SELECT MIN(id) FROM trips WHERE sync_id IS NOT NULL GROUP BY sync_id
    );
    DELETE FROM user_visas WHERE sync_id IS NOT NULL AND id NOT IN (
      SELECT MIN(id) FROM user_visas WHERE sync_id IS NOT NULL GROUP BY sync_id
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_trips_sync_id ON trips(sync_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_user_visas_sync_id ON user_visas(sync_id);
  `);

  // Migration: plans sync like trips. Each journey, stop and traveller gets a
  // stable id for the cloud document, and journeys are tombstoned rather than
  // deleted so the deletion reaches other devices.
  for (const [table, key] of [['journeys', 'journeys'], ['journey_legs', 'legs'], ['journey_travellers', 'travellers']] as const) {
    const cols = (await database.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`)).map((c) => c.name);
    if (!cols.includes('sync_id')) {
      await database.execAsync(`ALTER TABLE ${table} ADD COLUMN sync_id TEXT`);
    }
    if (key === 'journeys' && !cols.includes('deleted')) {
      await database.execAsync(`ALTER TABLE journeys ADD COLUMN deleted INTEGER DEFAULT 0`);
    }
    const missing = await database.getAllAsync<{ id: number }>(`SELECT id FROM ${table} WHERE sync_id IS NULL`);
    for (const row of missing) {
      await database.runAsync(`UPDATE ${table} SET sync_id = ? WHERE id = ?`, [Crypto.randomUUID(), row.id]);
    }
  }
  await database.execAsync(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_journeys_sync_id ON journeys(sync_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_journey_legs_sync_id ON journey_legs(sync_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_journey_travellers_sync_id ON journey_travellers(sync_id);
  `);

  // Migration: trips shared with friends. `share_code` marks a journey this
  // phone owns and mirrors to `shared_journeys`; `shared_owner_*` marks one
  // that came from someone else's mirror and is read-only here. A traveller
  // with a `uid` is a friend who joined through the app, not just a name.
  for (const [table, column] of [
    ['journeys', 'share_code TEXT'],
    ['journeys', 'shared_owner_uid TEXT'],
    ['journeys', 'shared_owner_name TEXT'],
    ['journey_travellers', 'uid TEXT'],
    // The face a traveller picked (a DiceBear seed, lib/profile.ts); null
    // draws the default from their account or row id.
    ['journey_travellers', 'avatar TEXT'],
    // A friend who joined, under a name the owner gave them: kept when the
    // member list, with the name of their account, is read again.
    ['journey_travellers', 'renamed INTEGER NOT NULL DEFAULT 0'],
    // A plan that came with a friend's trip: shown, never pushed as ours.
    ['accommodations', 'followed INTEGER NOT NULL DEFAULT 0'],
    // A friend's trip the owner lets us plan: `shared_can_edit` mirrors the
    // right, `shared_dirty` / `dirty` mark an edit made here that has not
    // reached the owner yet, so the next look at the mirror does not undo it.
    ['journeys', 'shared_can_edit INTEGER NOT NULL DEFAULT 0'],
    ['journeys', 'shared_dirty INTEGER NOT NULL DEFAULT 0'],
    // The trip as the cloud last had it (title, stops, travellers, stamp, as
    // JSON): what an edit made here started from, so only the change goes
    // out and not this phone's whole, possibly older, list. `shared_dirty`
    // and `dirty` mark unsent edits on an own trip just the same.
    ['journeys', 'shared_base TEXT'],
    ['accommodations', 'dirty INTEGER NOT NULL DEFAULT 0'],
    ['accommodations', 'base TEXT'],
    // A place to stay has a picture and a point on the map, as an activity has.
    ['accommodation_options', 'latitude REAL'],
    ['accommodation_options', 'longitude REAL'],
    ['accommodation_options', 'image_url TEXT'],
    // Documents of a shared trip travel through Storage: a stable id for
    // the cloud record, who uploaded it, where the file is, and a clock.
    ['journey_documents', 'sync_id TEXT'],
    ['journey_documents', 'uploader_uid TEXT'],
    ['journey_documents', 'cloud_path TEXT'],
    ['journey_documents', 'updated_at TEXT'],
    // Whose it was (account, else traveller id) once that person is off the
    // trip: without a traveller, but not for everyone.
    ['journey_documents', 'former_traveller TEXT'],
    // Its record as the cloud last had it (title, kind, person, stamp, as
    // JSON), like `shared_base` of a trip: an edit here keeps what somebody
    // else changed about the document meanwhile.
    ['journey_documents', 'base TEXT'],
    // The document of a visa, a file on this phone only (lib/visaFile.ts).
    ['user_visas', 'file_name TEXT'],
    ['user_visas', 'file_mime TEXT'],
  ] as const) {
    const cols = (await database.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`)).map((c) => c.name);
    if (!cols.includes(column.split(' ')[0])) await database.execAsync(`ALTER TABLE ${table} ADD COLUMN ${column}`);
  }
  for (const row of await database.getAllAsync<{ id: number }>('SELECT id FROM journey_documents WHERE sync_id IS NULL')) {
    await database.runAsync('UPDATE journey_documents SET sync_id = ? WHERE id = ?', [Crypto.randomUUID(), row.id]);
  }
  await database.execAsync('CREATE UNIQUE INDEX IF NOT EXISTS idx_journey_documents_sync_id ON journey_documents(sync_id)');
  // A pull removes travellers without the foreign keys: their documents still
  // name a row that is gone.
  await database.execAsync(`UPDATE journey_documents SET former_traveller = CAST(traveller_id AS TEXT), traveller_id = NULL
    WHERE traveller_id IS NOT NULL AND traveller_id NOT IN (SELECT id FROM journey_travellers)`);
  // A friend's document from an earlier sharing of an own trip: ours to share
  // now. As theirs it was never sent again, nor could it be given to anyone.
  await database.execAsync(`UPDATE journey_documents SET uploader_uid = NULL
    WHERE cloud_path IS NULL AND uploader_uid IS NOT NULL AND journey_id IN (SELECT id FROM journeys WHERE shared_owner_uid IS NULL)`);

  // Migration: itineraries are chains (see `chainDates`). Trips planned before
  // that rule could hold gaps between stops; close them once.
  const journeyRows = await database.getAllAsync<{ id: number }>('SELECT id FROM journeys WHERE deleted = 0');
  for (const j of journeyRows) {
    const legs = await database.getAllAsync<JourneyLeg>(
      'SELECT * FROM journey_legs WHERE journey_id = ? ORDER BY sort_order ASC, start_date ASC',
      [j.id],
    );
    const dates = chainDates(legs);
    for (let i = 0; i < legs.length; i++) {
      if (legs[i].start_date === dates[i].start_date && legs[i].end_date === dates[i].end_date) continue;
      await database.runAsync('UPDATE journey_legs SET start_date = ?, end_date = ? WHERE id = ?', [dates[i].start_date, dates[i].end_date, legs[i].id]);
    }
  }

  // Migration: country names in English. The geocoder answered in the
  // phone's language before it was told not to, so older entries read
  // "Deutschland" or "Mexiko" next to English ones. The code decides.
  for (const table of ['trips', 'journey_legs'] as const) {
    const pairs = await database.getAllAsync<{ country_code: string; country: string }>(
      `SELECT DISTINCT country_code, country FROM ${table} WHERE country_code IS NOT NULL AND country_code != ''`,
    );
    for (const { country_code, country } of pairs) {
      const name = getCountryName(country_code);
      if (name && name !== country) {
        await database.runAsync(`UPDATE ${table} SET country = ? WHERE country_code = ? AND country = ?`, [name, country_code, country]);
      }
    }
  }

  // Migration: every location fix used to be written to a `visits` table
  // that nothing ever read, a row per fix for as long as the app was
  // installed. Trips are what the app keeps.
  await database.execAsync('DROP TABLE IF EXISTS visits');

  // The next pull reads every trip and plan once more: it writes down the
  // version in the cloud that later edits are compared with.
  await database.execAsync(`DELETE FROM app_meta WHERE key IN ('pull_full:journeys', 'pull_full:accommodations')`);

  await database.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
}

/** The English name for a country code, so every entry reads the same whatever language it came in. */
function countryNameFor(code: string | null | undefined, given: string): string {
  return (code && getCountryName(code)) || given;
}

// Parses YYYY-MM-DD as local time (not UTC) to avoid off-by-one day in timezones ahead of UTC
export function parseDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// ─── Trip CRUD ───

export interface Trip {
  id: number;
  city: string;
  country: string;
  country_code: string;
  latitude: number | null;
  longitude: number | null;
  start_date: string;
  end_date: string | null;
  days: number;
  sync_id: string | null;
  updated_at: string | null;
  deleted: number;
  /** What tracking moved the last day of since, JSON, see `Extension`. */
  extension?: string | null;
  /**
   * On entries from `getAllTrips`: every row folded into this one, oldest
   * first. The timeline shows one "Berlin" for three consecutive rows, so
   * deleting or editing it has to reach all three.
   */
  member_ids?: number[];
}

/**
 * A stay whose last day was only moved on by tracking: the stamp and the last
 * day it had before. The sync compares whole rows by their stamp, and to it
 * the row would look newer than a correction made elsewhere in the meantime,
 * which knew nothing of the new day. Holds while the row carries the stamp
 * `at`; any other write gives it another one.
 */
interface Extension {
  at: string;
  from: string | null;
  end: string | null;
}

function extensionOf(trip: Pick<Trip, 'updated_at' | 'extension'>): Extension | null {
  const extension = trip.extension ? (JSON.parse(trip.extension) as Extension) : null;
  return extension?.at === trip.updated_at ? extension : null;
}

/**
 * Length of a stay in calendar days, an open one up to today. The `days` column
 * is only as fresh as the last write to the row, so whatever is shown is
 * counted again when it is read.
 */
function tripDays(startDate: string, endDate: string | null): number {
  return Math.max(1, countDays(parseDate(startDate), endDate ? parseDate(endDate) : new Date()));
}

export async function insertTripManual(
  city: string,
  country: string,
  countryCode: string,
  startDate: string,
  endDate: string | null,
  latitude?: number | null,
  longitude?: number | null,
): Promise<number> {
  const database = await getDatabase();
  const days = tripDays(startDate, endDate);
  const result = await database.runAsync(
    `INSERT INTO trips (city, country, country_code, latitude, longitude, start_date, end_date, days, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
    [city, country, countryCode, latitude ?? null, longitude ?? null, startDate, endDate ?? null, days],
  );
  timelineChanged();
  return result.lastInsertRowId;
}

export async function updateTrip(
  id: number,
  city: string,
  country: string,
  countryCode: string,
  startDate: string,
  endDate: string | null,
  latitude?: number | null,
  longitude?: number | null,
): Promise<void> {
  const database = await getDatabase();
  const days = tripDays(startDate, endDate);
  await database.runAsync(
    `UPDATE trips SET city=?, country=?, country_code=?, latitude=?, longitude=?, start_date=?, end_date=?, days=?, updated_at=datetime('now') WHERE id=?`,
    [city, country, countryCode, latitude ?? null, longitude ?? null, startDate, endDate ?? null, days, id],
  );
  // Entered by a person from here on, also when the last day is the very one
  // tracking wrote: turning off "still traveling" preselects today.
  await database.runAsync(
    `UPDATE app_meta SET value = json_set(value, '$.tripId', 0) WHERE key = ? AND json_extract(value, '$.tripId') = ?`,
    [BOOKED_KEY, id],
  );
  timelineChanged();
}

/**
 * A tracked trip. `startDate` is the local calendar day of the fix that
 * started it: SQLite's `date('now')` is UTC, which in Bangkok is yesterday
 * until 7 in the morning, and `getCurrentTrip` compares with the local day.
 */
export async function insertTrip(
  city: string,
  country: string,
  countryCode: string,
  latitude: number,
  longitude: number,
  startDate: string,
): Promise<number> {
  const database = await getDatabase();
  const result = await database.runAsync(
    `INSERT INTO trips (city, country, country_code, latitude, longitude, start_date, days, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, datetime('now'))`,
    [city, country, countryCode, latitude, longitude, startDate],
  );
  timelineChanged();
  return result.lastInsertRowId;
}

/**
 * Extend or close a trip to a local calendar day; never moves it backwards.
 * A fix that changes nothing must not touch the row: the sync keeps the newer
 * of two rows, and a fresh `updated_at` overruled a correction made elsewhere.
 */
export async function updateTripEndDate(tripId: number, endDate: string): Promise<void> {
  const database = await getDatabase();
  // With milliseconds, unlike the stamp of an edit, so the two never match.
  const now = new Date().toISOString();
  const { changes } = await database.runAsync(
    `UPDATE trips SET
       end_date = ?,
       days = MAX(1, CAST(julianday(?) - julianday(start_date) AS INTEGER) + 1),
       extension = CASE WHEN json_extract(extension, '$.at') = updated_at THEN json_set(extension, '$.at', ?)
                   ELSE json_object('at', ?, 'from', updated_at, 'end', end_date) END,
       updated_at = ?
     WHERE id = ? AND (end_date IS NULL OR end_date < ?)`,
    [endDate, endDate, now, now, now, tripId, endDate],
  );
  if (changes > 0) timelineChanged();
}

/**
 * Apply a repair plan from `planRepair`: absorbing trips get their new end,
 * noise is tombstoned so the deletion syncs like any other.
 */
export async function applyTripRepair(plan: { extend: { id: number; end_date: string | null; absorbed: number[] }[]; remove: number[] }): Promise<void> {
  await inTransaction(async (database) => {
    for (const { id, end_date, absorbed } of plan.extend) {
      await database.runAsync(
        `UPDATE trips SET
           end_date = ?,
           days = MAX(1, CAST(julianday(COALESCE(?, date('now', 'localtime'))) - julianday(start_date) AS INTEGER) + 1),
           updated_at = datetime('now')
         WHERE id = ?`,
        [end_date, end_date, id],
      );
      // The stay tracking carries is part of this one now. While the last day
      // is still the one it wrote, it goes on moving it; else it was entered.
      if (end_date === null) continue;
      for (const from of absorbed) {
        await database.runAsync(
          `UPDATE app_meta SET value = json_set(value, '$.tripId', ?)
           WHERE key = ? AND json_extract(value, '$.tripId') = ? AND json_extract(value, '$.endDate') = ?`,
          [id, BOOKED_KEY, from, end_date],
        );
      }
    }
    for (const id of plan.remove) {
      await database.runAsync(
        `UPDATE trips SET deleted = 1, updated_at = datetime('now') WHERE id = ?`,
        [id],
      );
    }
  });
  timelineChanged();
}

/**
 * The trip the user is on right now, as far as the local data can tell.
 *
 * Used by the background location task to decide whether a new position means
 * a new city. Getting it wrong is expensive: comparing against the wrong trip
 * creates a duplicate and fires a "welcome to" notification for a city the
 * user never left.
 *
 * The previous version ordered by `start_date` alone, so it had three ways to
 * pick the wrong row:
 *
 *   - It ignored `end_date`, so a finished trip that merely started later beat
 *     the one still running. A screenshot import, a manual entry or a sync from
 *     a second device is enough to trigger that.
 *   - It ignored `deleted`, so a soft-deleted trip could come back as current.
 *   - It ignored today's date, so a trip starting next month counted as
 *     current.
 *
 * Ordering now puts still-running trips first (`end_date IS NULL` yields 1),
 * then the latest start. Trips that have not begun yet are excluded outright.
 */
export async function getCurrentTrip(): Promise<Trip | null> {
  const database = await getDatabase();
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  return database.getFirstAsync<Trip>(
    `SELECT * FROM trips
     WHERE deleted = 0 AND start_date <= ?
     ORDER BY (end_date IS NULL) DESC, start_date DESC, id DESC
     LIMIT 1`,
    [todayStr],
  );
}

export async function getAllTripsRaw(): Promise<Trip[]> {
  const database = await getDatabase();
  return database.getAllAsync<Trip>(
    'SELECT * FROM trips WHERE deleted = 0 ORDER BY start_date ASC, id ASC',
  );
}

export async function getAllTrips(): Promise<Trip[]> {
  const raw = await getAllTripsRaw();
  if (raw.length === 0) return [];

  // Merge consecutive trips in the same city+country. Compared by country
  // code: older rows carry the country name in the phone's language, and
  // "Deutschland" next to "Germany" is still one stay.
  const merged: Trip[] = [{ ...raw[0], member_ids: [raw[0].id] }];

  for (let i = 1; i < raw.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = raw[i];

    const samePlace =
      prev.city.toLowerCase() === curr.city.toLowerCase() &&
      (prev.country_code && curr.country_code
        ? prev.country_code === curr.country_code
        : prev.country.toLowerCase() === curr.country.toLowerCase());

    // Adjacent: the next row starts at most one calendar day after this one
    // ends. Counted in days, not milliseconds, so the 25-hour day of a clock
    // change does not split a stay in two.
    const adjacent = (() => {
      const prevEnd = prev.end_date ? parseDate(prev.end_date) : new Date();
      const currStart = parseDate(curr.start_date);
      return currStart <= prevEnd || countDays(prevEnd, currStart) <= 2;
    })();

    if (samePlace && adjacent) {
      // Merge: extend prev trip. A row that ends earlier than the stay so
      // far (an overlap) must not cut it short.
      if (prev.end_date !== null) {
        prev.end_date = curr.end_date === null || curr.end_date > prev.end_date ? curr.end_date : prev.end_date;
      }
      prev.member_ids!.push(curr.id);
      // Keep coords from whichever has them
      if (!prev.latitude && curr.latitude) {
        prev.latitude = curr.latitude;
        prev.longitude = curr.longitude;
      }
    } else {
      merged.push({ ...curr, member_ids: [curr.id] });
    }
  }

  for (const trip of merged) trip.days = tripDays(trip.start_date, trip.end_date);

  // Return newest first
  merged.reverse();

  // If the first (most recent) trip has end_date === today or no end_date, mark as present
  if (merged.length > 0) {
    const latest = merged[0];
    // The local calendar day: toISOString is UTC, which in Bangkok is still
    // yesterday until 7 in the morning.
    const today = toYmd(new Date());
    if (latest.end_date === today) {
      latest.end_date = null;
    }
  }

  return merged;
}

/** The day a country was first visited, null when there is no stay there. */
export async function getFirstVisit(countryCode: string): Promise<string | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ first: string | null }>(
    'SELECT MIN(start_date) AS first FROM trips WHERE deleted = 0 AND UPPER(country_code) = ?',
    [countryCode.toUpperCase()],
  );
  return row?.first ?? null;
}

/** The timeline entry a row belongs to: the row itself plus any it was merged with. */
export async function getMergedTripContaining(id: number): Promise<Trip | null> {
  const entry = (await getAllTrips()).find((t) => t.member_ids?.includes(id));
  return entry ?? null;
}

/**
 * Delete a timeline entry: every row merged into it, as tombstones so the
 * sync removes them everywhere instead of pulling them back. Deleting only
 * the row that was tapped left the rest to merge into a shorter stay.
 */
export async function markTripGroupDeleted(id: number): Promise<void> {
  const entry = await getMergedTripContaining(id);
  const ids = entry?.member_ids ?? [id];
  const database = await getDatabase();
  await database.withExclusiveTransactionAsync(async (tx) => {
    for (const rowId of ids) {
      await tx.runAsync(
        `UPDATE trips SET deleted = 1, updated_at = datetime('now') WHERE id = ?`,
        [rowId],
      );
    }
  });
  timelineChanged();
}

/**
 * Edit a timeline entry. The first row takes the new values and the other
 * merged rows go, so the edited range is not overlapped by the old pieces.
 */
export async function updateTripGroup(
  id: number,
  city: string,
  country: string,
  countryCode: string,
  startDate: string,
  endDate: string | null,
  latitude?: number | null,
  longitude?: number | null,
): Promise<void> {
  const entry = await getMergedTripContaining(id);
  const ids = entry?.member_ids ?? [id];
  const [keep, ...rest] = ids;
  await updateTrip(keep, city, country, countryCode, startDate, endDate, latitude, longitude);
  if (rest.length === 0) return;
  const database = await getDatabase();
  await database.withExclusiveTransactionAsync(async (tx) => {
    for (const rowId of rest) {
      await tx.runAsync(
        `UPDATE trips SET deleted = 1, updated_at = datetime('now') WHERE id = ?`,
        [rowId],
      );
    }
  });
  timelineChanged();
}

export async function getTripsByCity(city: string, countryCode: string): Promise<Trip[]> {
  const database = await getDatabase();
  const raw = await database.getAllAsync<Trip>(
    `SELECT * FROM trips
     WHERE LOWER(city) = LOWER(?) AND country_code = ? AND deleted = 0
     ORDER BY start_date ASC, id ASC`,
    [city, countryCode],
  );
  if (raw.length === 0) return [];

  // Merge consecutive trips (same logic as getAllTrips)
  const merged: Trip[] = [{ ...raw[0] }];
  for (let i = 1; i < raw.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = raw[i];
    const prevEnd = prev.end_date ? parseDate(prev.end_date) : new Date();
    const currStart = parseDate(curr.start_date);
    // Calendar days, like getAllTrips: the 25-hour day of a clock change is
    // not a gap.
    const adjacent = currStart <= prevEnd || countDays(prevEnd, currStart) <= 2;

    if (adjacent) {
      if (prev.end_date !== null) {
        prev.end_date = curr.end_date === null || curr.end_date > prev.end_date ? curr.end_date : prev.end_date;
      }
      if (!prev.latitude && curr.latitude) {
        prev.latitude = curr.latitude;
        prev.longitude = curr.longitude;
      }
    } else {
      merged.push({ ...curr });
    }
  }

  for (const trip of merged) trip.days = tripDays(trip.start_date, trip.end_date);

  // Mark latest as present if end_date is today (the local day, not UTC's),
  // unless a later stay elsewhere exists: on a travel day both end today.
  const latest = merged[merged.length - 1];
  const today = toYmd(new Date());
  if (latest.end_date === today) {
    const newest = (await getAllTrips())[0];
    if (newest?.member_ids?.includes(raw[raw.length - 1].id)) latest.end_date = null;
  }

  return merged;
}

// ─── Journey CRUD ───

export type TransportType = 'flight' | 'train' | 'car' | 'bus' | 'ferry' | 'walk';

export interface Journey {
  id: number;
  title: string;
  created_at: string;
  updated_at: string;
  sync_id: string | null;
  deleted: number;
  /** Set once the owner made an invite link; the push mirrors the trip then. */
  share_code: string | null;
  /** Set on a trip that belongs to someone else and is followed here. Read-only unless the owner lets us plan. */
  shared_owner_uid: string | null;
  shared_owner_name: string | null;
  /** 1 when the owner of a followed trip lets this account plan along. */
  shared_can_edit: number;
  /** 1 while an edit made here to a followed trip has not reached the owner. */
  shared_dirty: number;
  /** A followed trip as its mirror last had it, JSON `{ title, legs }`: the base of an edit made here. */
  shared_base: string | null;
  // computed fields from getAllJourneys()
  leg_count?: number;
  first_start?: string | null;
  last_end?: string | null;
  countries?: string; // JSON array of unique country_codes
  /** JSON array of [latitude, longitude] per stop that has a place, in order: the route on a poster. */
  route?: string;
  /** JSON array of [name, uid, sync_id] per traveller, for the faces on the card. */
  travellers?: string;
}

export interface JourneyLeg {
  id: number;
  journey_id: number;
  sync_id: string | null;
  city: string;
  country: string;
  country_code: string;
  latitude: number | null;
  longitude: number | null;
  start_date: string;
  end_date: string;
  transport: TransportType;
  notes: string | null;
  sort_order: number;
  created_at: string;
}

export interface JourneyWithLegs extends Journey {
  legs: JourneyLeg[];
}

export async function getAllJourneys(): Promise<Journey[]> {
  const database = await getDatabase();
  return database.getAllAsync<Journey>(`
    SELECT
      j.*,
      COUNT(l.id) AS leg_count,
      MIN(l.start_date) AS first_start,
      MAX(l.end_date) AS last_end,
      (
        SELECT json_group_array(DISTINCT l2.country_code)
        FROM journey_legs l2
        WHERE l2.journey_id = j.id
      ) AS countries,
      (
        SELECT json_group_array(json_array(p.latitude, p.longitude))
        FROM (
          SELECT l3.latitude, l3.longitude
          FROM journey_legs l3
          WHERE l3.journey_id = j.id AND l3.latitude IS NOT NULL AND l3.longitude IS NOT NULL
          ORDER BY l3.sort_order ASC, l3.start_date ASC
        ) p
      ) AS route,
      (
        SELECT json_group_array(json_array(t.name, t.uid, t.sync_id, t.avatar))
        FROM journey_travellers t
        WHERE t.journey_id = j.id
        ORDER BY t.sort_order ASC, t.id ASC
      ) AS travellers
    FROM journeys j
    LEFT JOIN journey_legs l ON l.journey_id = j.id
    WHERE j.deleted = 0
    GROUP BY j.id
    ORDER BY j.created_at DESC
  `);
}

export async function getJourneyWithLegs(id: number): Promise<JourneyWithLegs | null> {
  const database = await getDatabase();
  const journey = await database.getFirstAsync<Journey>(
    'SELECT * FROM journeys WHERE id = ? AND deleted = 0',
    [id],
  );
  if (!journey) return null;
  const legs = await database.getAllAsync<JourneyLeg>(
    'SELECT * FROM journey_legs WHERE journey_id = ? ORDER BY sort_order ASC, start_date ASC',
    [id],
  );
  return { ...journey, legs };
}

export async function insertJourney(title: string): Promise<number> {
  const database = await getDatabase();
  const result = await database.runAsync(
    `INSERT INTO journeys (title, sync_id) VALUES (?, ?)`,
    [title, Crypto.randomUUID()],
  );
  // Without a stop yet, but it can be shared and seen on another phone.
  localChanged();
  return result.lastInsertRowId;
}

export async function updateJourneyTitle(id: number, title: string): Promise<void> {
  return inTransaction(async (database) => {
    await database.runAsync('UPDATE journeys SET title = ? WHERE id = ?', [title, id]);
    await touchJourney(database, id);
  });
}

/**
 * Tombstone, not a delete: the sync carries it to the other devices. Stops
 * and travellers stay with the tombstone (they are part of its document);
 * document rows go, they never leave the phone.
 */
export async function deleteJourney(id: number): Promise<void> {
  const database = await getDatabase();
  await database.runAsync('DELETE FROM journey_documents WHERE journey_id = ?', [id]);
  const journey = await database.getFirstAsync<{ sync_id: string | null; updated_at: string }>('SELECT sync_id, updated_at FROM journeys WHERE id = ?', [id]);
  await database.runAsync('UPDATE journeys SET deleted = 1, shared_dirty = 1, updated_at = ? WHERE id = ?', [editStamp(journey?.updated_at), id]);
  if (journey?.sync_id) {
    await database.runAsync(
      `UPDATE accommodations SET deleted = 1, dirty = 1, updated_at = MAX(updated_at, ?) WHERE journey_sync_id = ? AND deleted = 0 AND followed = 0`,
      [new Date().toISOString(), journey.sync_id],
    );
    await database.runAsync(
      `UPDATE activities SET deleted = 1, updated_at = ? WHERE journey_sync_id = ? AND deleted = 0 AND followed = 0`,
      [new Date().toISOString(), journey.sync_id],
    );
    await database.runAsync(
      `UPDATE expenses SET deleted = 1, updated_at = ? WHERE journey_sync_id = ? AND deleted = 0 AND followed = 0`,
      [new Date().toISOString(), journey.sync_id],
    );
  }
  localChanged();
}

/**
 * A stop that is gone takes its accommodation plan with it. Tombstoned, not
 * deleted, so the other devices and the agent learn about it through the
 * sync. Options go by cascade when the row itself is ever removed.
 */
async function tombstoneAccommodationsForStops(database: SQLite.SQLiteDatabase, stopSyncIds: (string | null)[]): Promise<void> {
  const ids = stopSyncIds.filter((x): x is string => !!x);
  if (ids.length === 0) return;
  const now = new Date().toISOString();
  for (const syncId of ids) {
    await database.runAsync(
      'UPDATE accommodations SET deleted = 1, dirty = CASE WHEN followed = 0 THEN 1 ELSE dirty END, updated_at = ? WHERE sync_id = ? AND deleted = 0',
      [now, syncId],
    );
  }
}

// ─── Journey sync ─────────────────────────────────────────────────────────────
// A journey syncs as one document: the journey itself plus its stops and
// travellers, compared as a whole by the journey's updated_at. Stops and
// travellers carry their own sync ids so a pull can update them in place and
// local ids stay stable (documents point at traveller ids).

export interface JourneySyncLeg {
  sync_id: string;
  city: string;
  country: string;
  country_code: string;
  latitude: number | null;
  longitude: number | null;
  start_date: string;
  end_date: string;
  transport: TransportType;
  notes: string | null;
  sort_order: number;
}

export interface JourneySyncTraveller {
  sync_id: string;
  name: string;
  sort_order: number;
  /** The friend's account, once they joined through the app. */
  uid?: string | null;
  /** Their chosen face, see JourneyTraveller.avatar. */
  avatar?: string | null;
  /** See MemberTraveller.renamed (lib/members.ts). */
  renamed?: boolean;
}

export interface JourneyForSync {
  id: number;
  sync_id: string;
  title: string;
  updated_at: string;
  deleted: boolean;
  legs: JourneySyncLeg[];
  travellers: JourneySyncTraveller[];
  share_code: string | null;
  shared_owner_uid: string | null;
  shared_can_edit: boolean;
  shared_dirty: boolean;
  shared_base: JourneyBase | null;
}

/** The version an edit started from. Without `travellers` and `updated_at` on a friend's trip. */
export interface JourneyBase {
  title: string;
  legs: JourneySyncLeg[];
  travellers?: JourneySyncTraveller[];
  updated_at?: string;
}

/** A journey as it comes from the cloud. */
export type CloudJourney = Pick<JourneyForSync, 'sync_id' | 'title' | 'updated_at' | 'deleted' | 'legs' | 'travellers'>;

const versionOf = (j: CloudJourney): string => JSON.stringify({ title: j.title, legs: j.legs, travellers: j.travellers, updated_at: j.updated_at });

/**
 * Does the cloud still hold the version an edit started from? The server puts
 * friends who join or leave on the trip without a new stamp, so the people
 * are compared as well.
 */
export function isSameVersion(base: JourneyBase, cloud: CloudJourney): boolean {
  return base.updated_at === cloud.updated_at && sameContent(base.travellers, cloud.travellers);
}

export async function getJourneyForSync(syncId: string): Promise<JourneyForSync | null> {
  return (await readJourneysForSync(await getDatabase(), 'WHERE sync_id = ?', [syncId]))[0] ?? null;
}

export async function getAllJourneysForSync(): Promise<JourneyForSync[]> {
  return readJourneysForSync(await getDatabase());
}

async function readJourneysForSync(database: SQLite.SQLiteDatabase, where = '', params: string[] = []): Promise<JourneyForSync[]> {
  const journeys = await database.getAllAsync<Journey>(`SELECT * FROM journeys ${where} ORDER BY id ASC`, params);
  const legs = await database.getAllAsync<JourneyLeg>('SELECT * FROM journey_legs ORDER BY journey_id, sort_order, id');
  const travellers = await database.getAllAsync<JourneyTraveller>('SELECT * FROM journey_travellers ORDER BY journey_id, sort_order, id');
  return journeys.map((j) => ({
    id: j.id,
    sync_id: j.sync_id!,
    title: j.title,
    updated_at: j.updated_at,
    deleted: j.deleted === 1,
    legs: legs
      .filter((l) => l.journey_id === j.id)
      .map((l) => ({
        sync_id: l.sync_id!,
        city: l.city,
        country: l.country,
        country_code: l.country_code,
        latitude: l.latitude,
        longitude: l.longitude,
        start_date: l.start_date,
        end_date: l.end_date,
        transport: l.transport,
        notes: l.notes,
        sort_order: l.sort_order,
      })),
    travellers: travellers
      .filter((t) => t.journey_id === j.id)
      .map((t) => ({ sync_id: t.sync_id!, name: t.name, sort_order: t.sort_order, uid: t.uid ?? null, avatar: t.avatar ?? null, ...(t.renamed === 1 && { renamed: true }) })),
    share_code: j.share_code ?? null,
    shared_owner_uid: j.shared_owner_uid ?? null,
    shared_can_edit: j.shared_can_edit === 1,
    shared_dirty: j.shared_dirty === 1,
    shared_base: parseSharedBase(j.shared_base),
  }));
}

function parseSharedBase(value: string | null | undefined): JourneyForSync['shared_base'] {
  if (!value) return null;
  try {
    const base = JSON.parse(value);
    return base && Array.isArray(base.legs) ? base : null;
  } catch {
    return null;
  }
}

/**
 * Bring one cloud journey into the local database: stops and travellers are
 * matched by sync id and updated in place, extra local ones go, missing ones
 * are inserted. An own trip edited here in the meantime is merged with it
 * (lib/tripMerge.ts) and stays unsent, so the next push sends both.
 */
export async function upsertJourneyFromCloud(
  remote: CloudJourney,
  /** Given for a friend's trip pulled from `shared_journeys`; absent for this account's own. */
  sharedOwner: SharedOwner | null = null,
): Promise<void> {
  const database = await getDatabase();
  // All or nothing: the journey's stamp used to be written before its
  // stops, and an interruption in between left a half list of stops that
  // the stamp then declared current.
  await database.withExclusiveTransactionAsync((tx) => applyJourneyFromCloud(tx, remote, sharedOwner));
}

/**
 * The owner of a followed trip, and what they let us do. `force` takes the
 * mirror even over an edit made here that has not gone out yet: the owner
 * refused it as stale, or took the right away.
 */
export interface SharedOwner {
  uid: string;
  /** Null for an account without a name. */
  name: string | null;
  canEdit?: boolean;
  force?: boolean;
}

async function applyJourneyFromCloud(
  database: SQLite.SQLiteDatabase,
  remote: CloudJourney,
  sharedOwner: SharedOwner | null,
): Promise<void> {
  remote = { ...remote, legs: remote.legs.map((l) => ({ ...l, country: countryNameFor(l.country_code, l.country) })) };
  const existing = await database.getFirstAsync<Journey>('SELECT * FROM journeys WHERE sync_id = ?', [remote.sync_id]);

  // What a next edit starts from: the cloud's version, not the merged one.
  const base = sharedOwner ? JSON.stringify({ title: remote.title, legs: remote.legs }) : versionOf(remote);
  let unsent = false;
  if (existing && !sharedOwner) {
    const was = parseSharedBase(existing.shared_base);
    if (existing.shared_dirty === 1 && was?.updated_at) {
      // Edited here since `was`. A trip deleted here stays deleted, and a
      // version no newer than `was` is an old answer, or the very same.
      if (existing.deleted === 1 || isSameVersion(was, remote) || remote.updated_at < was.updated_at) return;
      if (!remote.deleted) {
        const mine = (await readJourneysForSync(database, 'WHERE id = ?', [String(existing.id)]))[0];
        remote = {
          ...remote,
          title: mine.title === was.title ? remote.title : mine.title,
          legs: mergeLegs(was.legs, mine.legs, remote.legs),
          travellers: mergeTravellers(was.travellers ?? [], mine.travellers, remote.travellers),
          updated_at: [mine.updated_at, remote.updated_at].map(editStamp).sort()[1],
        };
        unsent = true;
      }
    } else if (existing.updated_at && parseSyncStamp(existing.updated_at) > parseSyncStamp(remote.updated_at)) {
      // An old answer, or an edit from before the app kept `was`: last write wins.
      return;
    } else if (existing.shared_dirty === 0 && was && isSameVersion(was, remote)) {
      return;
    }
  }
  // A friend's trip we plan along: our own edit waits for the push, which
  // sends it to the owner. Only the right itself is taken over meanwhile.
  if (existing && sharedOwner && existing.shared_dirty === 1 && sharedOwner.canEdit && !sharedOwner.force) {
    await database.runAsync('UPDATE journeys SET shared_can_edit = 1, shared_owner_name = ? WHERE id = ?', [sharedOwner.name, existing.id]);
    return;
  }

  let journeyId: number;
  if (existing) {
    await database.runAsync(
      `UPDATE journeys SET title = ?, updated_at = ?, deleted = ?, shared_owner_uid = ?, shared_owner_name = ?,
         shared_can_edit = ?, shared_dirty = ?, shared_base = ? WHERE id = ?`,
      [
        remote.title, remote.updated_at, remote.deleted ? 1 : 0,
        sharedOwner?.uid ?? existing.shared_owner_uid, sharedOwner ? sharedOwner.name : existing.shared_owner_name,
        sharedOwner ? (sharedOwner.canEdit ? 1 : 0) : existing.shared_can_edit, unsent ? 1 : 0, base, existing.id,
      ],
    );
    journeyId = existing.id;
  } else {
    if (remote.deleted) return;
    // OR IGNORE: the unique index on sync_id makes a concurrent second insert
    // of the same document (snapshot listener racing the pull) a no-op.
    await database.runAsync(
      'INSERT OR IGNORE INTO journeys (title, sync_id, updated_at, deleted, shared_owner_uid, shared_owner_name, shared_can_edit, shared_base) VALUES (?, ?, ?, 0, ?, ?, ?, ?)',
      [remote.title, remote.sync_id, remote.updated_at, sharedOwner?.uid ?? null, sharedOwner?.name ?? null, sharedOwner?.canEdit ? 1 : 0, base],
    );
    const row = await database.getFirstAsync<{ id: number }>('SELECT id FROM journeys WHERE sync_id = ?', [remote.sync_id]);
    if (!row) return;
    journeyId = row.id;
  }
  if (remote.deleted) return;

  // Stops
  const localLegs = await database.getAllAsync<JourneyLeg>('SELECT * FROM journey_legs WHERE journey_id = ?', [journeyId]);
  const remoteLegIds = new Set(remote.legs.map((l) => l.sync_id));
  const goneLegs = localLegs.filter((l) => !l.sync_id || !remoteLegIds.has(l.sync_id));
  for (const l of goneLegs) {
    await database.runAsync('DELETE FROM journey_legs WHERE id = ?', [l.id]);
  }
  await tombstoneAccommodationsForStops(database, goneLegs.map((l) => l.sync_id));
  for (const l of remote.legs) {
    const local = localLegs.find((x) => x.sync_id === l.sync_id);
    if (local) {
      await database.runAsync(
        `UPDATE journey_legs SET city=?, country=?, country_code=?, latitude=?, longitude=?,
           start_date=?, end_date=?, transport=?, notes=?, sort_order=? WHERE id=?`,
        [l.city, l.country, l.country_code, l.latitude, l.longitude, l.start_date, l.end_date, l.transport, l.notes, l.sort_order, local.id],
      );
    } else {
      await database.runAsync(
        `INSERT OR IGNORE INTO journey_legs
           (journey_id, city, country, country_code, latitude, longitude, start_date, end_date, transport, notes, sort_order, sync_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [journeyId, l.city, l.country, l.country_code, l.latitude, l.longitude, l.start_date, l.end_date, l.transport, l.notes, l.sort_order, l.sync_id],
      );
    }
  }

  // Travellers
  const localTravellers = await database.getAllAsync<JourneyTraveller>('SELECT * FROM journey_travellers WHERE journey_id = ?', [journeyId]);
  const remoteTravellerIds = new Set(remote.travellers.map((t) => t.sync_id));
  for (const t of localTravellers) {
    if (!t.sync_id || !remoteTravellerIds.has(t.sync_id)) await removeTraveller(database, t.id);
  }
  for (const t of remote.travellers) {
    const local = localTravellers.find((x) => x.sync_id === t.sync_id);
    if (local) {
      await database.runAsync('UPDATE journey_travellers SET name = ?, sort_order = ?, uid = ?, avatar = ?, renamed = ? WHERE id = ?', [t.name, t.sort_order, t.uid ?? null, t.avatar ?? null, t.renamed ? 1 : 0, local.id]);
    } else {
      await database.runAsync(
        'INSERT OR IGNORE INTO journey_travellers (journey_id, name, sort_order, sync_id, uid, avatar, renamed) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [journeyId, t.name, t.sort_order, t.sync_id, t.uid ?? null, t.avatar ?? null, t.renamed ? 1 : 0],
      );
    }
  }
  await returnDocuments(database, journeyId);
}

// ─── Trips shared with friends ────────────────────────────────────────────────

/** Remember the invite code of a trip this phone owns; null once sharing stopped. */
export async function setJourneyShareCode(journeyId: number, code: string | null): Promise<void> {
  const database = await getDatabase();
  // Newly shared or no longer shared: nothing of it is in the cloud, and what
  // is here is the owner's. Still marked as a friend's, it read "for everyone"
  // after sharing again and was never sent.
  await database.runAsync(
    `UPDATE journey_documents SET cloud_path = NULL, base = NULL, uploader_uid = NULL
     WHERE journey_id = ? AND (? IS NULL OR EXISTS (SELECT 1 FROM journeys j WHERE j.id = journey_id AND j.share_code IS NULL))`,
    [journeyId, code],
  );
  await database.runAsync('UPDATE journeys SET share_code = ? WHERE id = ?', [code, journeyId]);
}

/**
 * The invite code as the mirror has it, for a trip this phone still shares.
 * Removing a friend replaces the code (their old link must stop working),
 * and every phone of the owner has to hand out the new one.
 */
export async function updateJourneyShareCodeBySyncId(syncId: string, code: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    'UPDATE journeys SET share_code = ? WHERE sync_id = ? AND share_code IS NOT NULL AND share_code != ?',
    [code, syncId, code],
  );
}

/**
 * Sharing stopped. The documents' files and records went with it, so they no
 * longer count as being in the cloud: shared again, the pull would otherwise
 * miss them there and drop the only copy. Those a friend had added are the
 * owner's now, as in setJourneyShareCode.
 */
export async function clearJourneyShareCodeBySyncId(syncId: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync('UPDATE journey_documents SET cloud_path = NULL, base = NULL, uploader_uid = NULL WHERE journey_id IN (SELECT id FROM journeys WHERE sync_id = ? AND shared_owner_uid IS NULL)', [syncId]);
  await database.runAsync('UPDATE journeys SET share_code = NULL WHERE sync_id = ?', [syncId]);
}

/**
 * The documents of trips that were deleted, on another phone or by the
 * owner: nothing in the app leads to them any more. Returns their file
 * names, whose files the caller removes, like `forgetFollowedJourney`.
 */
export async function forgetDocumentsOfDeletedJourneys(): Promise<string[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<{ id: number; file_name: string }>(
    'SELECT d.id, d.file_name FROM journey_documents d JOIN journeys j ON j.id = d.journey_id WHERE j.deleted = 1',
  );
  for (const row of rows) await database.runAsync('DELETE FROM journey_documents WHERE id = ?', [row.id]);
  return rows.map((r) => r.file_name);
}

export async function getJourneyBySyncId(syncId: string): Promise<Journey | null> {
  const database = await getDatabase();
  return database.getFirstAsync<Journey>('SELECT * FROM journeys WHERE sync_id = ? AND deleted = 0', [syncId]);
}

/**
 * An own trip is in the cloud as `sent`. It is the base of the next edit,
 * unless a pull brought a newer one meanwhile, and nothing is unsent any
 * more, unless something changed here since it was read.
 */
export async function journeySent(read: JourneyForSync, sent: CloudJourney): Promise<void> {
  await inTransaction(async (database) => {
    await database.runAsync(
      `UPDATE journeys SET shared_base = ? WHERE sync_id = ? AND shared_owner_uid IS NULL
         AND CASE WHEN shared_base IS NULL THEN NULL ELSE json_extract(shared_base, '$.updated_at') END IS ?`,
      [versionOf(sent), read.sync_id, read.shared_base?.updated_at ?? null],
    );
    await database.runAsync(
      'UPDATE journeys SET shared_dirty = 0, updated_at = ? WHERE sync_id = ? AND shared_owner_uid IS NULL AND updated_at IS ?',
      [sent.updated_at, read.sync_id, read.updated_at],
    );
  });
}

/**
 * The edit of a friend's trip is off the list, unless something changed here
 * meanwhile. `taken`: the owner has this version now, so such a newer edit
 * stands on it. Left on the old one, what it took back came back.
 */
export async function sharedJourneySent(read: JourneyForSync, taken: boolean): Promise<void> {
  await inTransaction(async (database) => {
    await database.runAsync('UPDATE journeys SET shared_dirty = 0 WHERE sync_id = ? AND updated_at = ?', [read.sync_id, read.updated_at]);
    if (taken) {
      await database.runAsync(
        'UPDATE journeys SET shared_base = ? WHERE sync_id = ? AND shared_owner_uid IS NOT NULL AND shared_dirty = 1',
        [JSON.stringify({ title: read.title, legs: read.legs } satisfies JourneyBase), read.sync_id],
      );
    }
  });
}

/**
 * May this phone change the trip right now? Refused for a friend's trip that
 * we may only look at (any more) and for one that is gone: a page opened
 * before that would otherwise save something that is thrown away unseen.
 * Answers whether the trip is a friend's.
 */
export async function requireEditable(journeySyncId: string): Promise<{ followed: boolean }> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ shared_owner_uid: string | null; shared_can_edit: number }>(
    'SELECT shared_owner_uid, shared_can_edit FROM journeys WHERE sync_id = ? AND deleted = 0',
    [journeySyncId],
  );
  if (!row) throw new Error('This trip is gone.');
  if (row.shared_owner_uid && row.shared_can_edit !== 1) throw new Error(VIEW_ONLY);
  return { followed: !!row.shared_owner_uid };
}

/** Sync ids of the trips followed here, so a pull can notice one that is gone. */
export async function getFollowedJourneySyncIds(): Promise<string[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<{ sync_id: string }>('SELECT sync_id FROM journeys WHERE shared_owner_uid IS NOT NULL AND deleted = 0');
  return rows.map((r) => r.sync_id);
}

/**
 * A followed trip that is no longer shared with us (the owner stopped
 * sharing, or we left): removed outright, stops, travellers, documents and
 * the friend's plans with it. Not a tombstone: it was never ours to push,
 * and a tombstone with a fresh stamp would out-date the owner's mirror and
 * block the pull if we ever came back through the same link.
 */
/** Returns the file names of the trip's documents, whose files the caller removes (forgetFollowedJourneyWithDocuments). */
export async function forgetFollowedJourney(syncId: string): Promise<string[]> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ id: number }>('SELECT id FROM journeys WHERE sync_id = ? AND shared_owner_uid IS NOT NULL', [syncId]);
  if (!row) return [];
  const files = await database.getAllAsync<{ file_name: string }>('SELECT file_name FROM journey_documents WHERE journey_id = ?', [row.id]);
  await database.runAsync('DELETE FROM journeys WHERE id = ?', [row.id]);
  await database.runAsync('DELETE FROM accommodations WHERE journey_sync_id = ? AND followed = 1', [syncId]);
  await database.runAsync('DELETE FROM activities WHERE journey_sync_id = ? AND followed = 1', [syncId]);
  await database.runAsync('DELETE FROM expenses WHERE journey_sync_id = ? AND followed = 1', [syncId]);
  return files.map((f) => f.file_name);
}

/**
 * The friends who joined a trip this phone owns, as travellers. One row per
 * account, named as they named themselves; a friend who was already listed
 * by hand under that exact name takes over that row. The server does the
 * same on the owner's trip in the cloud (functions/src/share.ts), under the
 * same traveller id (lib/members.ts). Returns whether anything changed.
 */
export async function syncJourneyMembers(syncId: string, members: { uid: string; name: string; avatar?: string | null; row?: string | null }[], ownerUid: string): Promise<boolean> {
  const database = await getDatabase();
  const journey = await database.getFirstAsync<{ id: number }>('SELECT id FROM journeys WHERE sync_id = ? AND deleted = 0', [syncId]);
  if (!journey) return false;
  const travellers = await getJourneyTravellers(journey.id);
  let changed = false;
  // A friend who left or was removed is off the trip. Kept as a bare name,
  // they looked as if the removal had not worked. Their documents stay,
  // just without a name on them, as when a traveller is deleted by hand,
  // and are theirs again when they come back.
  for (const t of travellers) {
    if (t.uid && t.uid !== ownerUid && !members.some((m) => m.uid === t.uid)) {
      await removeTraveller(database, t.id);
      changed = true;
    }
  }
  for (const m of members) {
    const avatar = m.avatar ?? null;
    const byUid = travellers.find((t) => t.uid === m.uid);
    if (byUid) {
      const name = byUid.renamed === 1 ? byUid.name : m.name;
      if (byUid.name !== name || (byUid.avatar ?? null) !== avatar) {
        await database.runAsync('UPDATE journey_travellers SET name = ?, avatar = ? WHERE id = ?', [name, avatar, byUid.id]);
        changed = true;
      }
      continue;
    }
    const byName = travellers.find((t) => !t.uid && t.name.trim().toLowerCase() === m.name.trim().toLowerCase());
    if (byName) {
      await database.runAsync('UPDATE journey_travellers SET uid = ?, avatar = ? WHERE id = ?', [m.uid, avatar, byName.id]);
    } else {
      await database.runAsync(
        `INSERT OR IGNORE INTO journey_travellers (journey_id, name, sort_order, sync_id, uid, avatar)
         VALUES (?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM journey_travellers WHERE journey_id = ?), ?, ?, ?)`,
        [journey.id, m.name, journey.id, newRowId(travellers, syncId, m), m.uid, avatar],
      );
    }
    changed = true;
  }
  // Not marked as an edit: the server has the same people on the trip in the
  // cloud already. Marked before the first pull, this phone's old list of
  // stops went out with them and took away what a friend had added meanwhile.
  if (changed) await returnDocuments(database, journey.id);
  return changed;
}

export async function insertJourneyLeg(
  journeyId: number,
  city: string,
  country: string,
  countryCode: string,
  startDate: string,
  endDate: string,
  transport: TransportType,
  notes: string | null,
  latitude?: number | null,
  longitude?: number | null,
): Promise<number> {
  return inTransaction(async (database) => {
    // Auto-assign sort_order to end of list
    const row = await database.getFirstAsync<{ max_order: number | null }>(
      'SELECT MAX(sort_order) as max_order FROM journey_legs WHERE journey_id = ?',
      [journeyId],
    );
    const nextOrder = (row?.max_order ?? -1) + 1;
    const result = await database.runAsync(
      `INSERT INTO journey_legs
         (journey_id, city, country, country_code, latitude, longitude, start_date, end_date, transport, notes, sort_order, sync_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [journeyId, city, country, countryCode, latitude ?? null, longitude ?? null, startDate, endDate, transport, notes ?? null, nextOrder, Crypto.randomUUID()],
    );
    await rechainJourneyLegs(database, journeyId);
    await touchJourney(database, journeyId);
    return result.lastInsertRowId;
  });
}

export async function updateJourneyLeg(
  id: number,
  city: string,
  country: string,
  countryCode: string,
  startDate: string,
  endDate: string,
  transport: TransportType,
  notes: string | null,
  latitude?: number | null,
  longitude?: number | null,
): Promise<void> {
  return inTransaction(async (database) => {
    await database.runAsync(
      `UPDATE journey_legs
       SET city=?, country=?, country_code=?, latitude=?, longitude=?,
           start_date=?, end_date=?, transport=?, notes=?
       WHERE id=?`,
      [city, country, countryCode, latitude ?? null, longitude ?? null, startDate, endDate, transport, notes ?? null, id],
    );
    // Bump parent journey updated_at
    const leg = await database.getFirstAsync<{ journey_id: number }>(
      'SELECT journey_id FROM journey_legs WHERE id = ?',
      [id],
    );
    // Somebody else took it off the trip while it was open here.
    if (!leg) throw new Error('That stop is gone.');
    await rechainJourneyLegs(database, leg.journey_id);
    await touchJourney(database, leg.journey_id);
  });
}

/**
 * Re-flow the dates so the stops form a chain (see `chainDates`). Runs after
 * every write to a journey's legs, so no screen can leave a gap or an overlap
 * behind. `anchor` pins the trip's start; by default the first stop keeps its
 * own start date.
 */
async function rechainJourneyLegs(database: SQLite.SQLiteDatabase, journeyId: number, anchor?: string): Promise<void> {
  const legs = await database.getAllAsync<JourneyLeg>(
    'SELECT * FROM journey_legs WHERE journey_id = ? ORDER BY sort_order ASC, start_date ASC',
    [journeyId],
  );
  const dates = chainDates(legs, anchor);
  for (let i = 0; i < legs.length; i++) {
    if (legs[i].start_date === dates[i].start_date && legs[i].end_date === dates[i].end_date) continue;
    await database.runAsync(
      'UPDATE journey_legs SET start_date = ?, end_date = ? WHERE id = ?',
      [dates[i].start_date, dates[i].end_date, legs[i].id],
    );
  }
}

export async function reorderJourneyLegs(journeyId: number, legIds: number[], anchor?: string): Promise<void> {
  return inTransaction(async (database) => {
    for (let i = 0; i < legIds.length; i++) {
      await database.runAsync('UPDATE journey_legs SET sort_order = ? WHERE id = ?', [i, legIds[i]]);
    }
    await rechainJourneyLegs(database, journeyId, anchor);
    await touchJourney(database, journeyId);
  });
}

export async function deleteJourneyLeg(id: number): Promise<void> {
  return inTransaction(async (database) => {
    const leg = await database.getFirstAsync<{ journey_id: number; sync_id: string | null }>(
      'SELECT journey_id, sync_id FROM journey_legs WHERE id = ?',
      [id],
    );
    await database.runAsync('DELETE FROM journey_legs WHERE id = ?', [id]);
    if (leg) {
      await tombstoneAccommodationsForStops(database, [leg.sync_id]);
      await rechainJourneyLegs(database, leg.journey_id);
      await touchJourney(database, leg.journey_id);
    }
  });
}

// ─── Sync Helpers ───

/** sync_id → stamp a cloud document has to beat, for every synced trip: for skipping those that bring nothing new. */
export async function getTripSyncStamps(): Promise<Map<string, string | null>> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<{ sync_id: string; updated_at: string | null; extension: string | null }>(
    'SELECT sync_id, updated_at, extension FROM trips WHERE sync_id IS NOT NULL',
  );
  return new Map(rows.map((r) => {
    const moved = extensionOf(r);
    return [r.sync_id, moved ? moved.from : r.updated_at];
  }));
}

export async function getTripBySyncId(syncId: string): Promise<Trip | null> {
  const database = await getDatabase();
  return database.getFirstAsync<Trip>('SELECT * FROM trips WHERE sync_id = ?', [syncId]);
}

export async function getAllTripsForSync(): Promise<Trip[]> {
  const database = await getDatabase();
  return database.getAllAsync<Trip>(
    'SELECT * FROM trips ORDER BY id ASC',
  );
}

export async function upsertTripFromCloud(trip: {
  sync_id: string;
  city: string;
  country: string;
  country_code: string;
  latitude: number | null;
  longitude: number | null;
  start_date: string;
  end_date: string | null;
  days: number;
  updated_at: string;
  deleted: boolean;
  local_id?: number | null;
  install_id?: string | null;
}): Promise<void> {
  trip = { ...trip, country: countryNameFor(trip.country_code, trip.country) };
  const database = await getDatabase();

  // Check if we already have this trip by sync_id
  const existing = await getTripBySyncId(trip.sync_id);

  if (existing) {
    const moved = extensionOf(existing);
    // Last-write-wins: only update if cloud is newer. Compared as instants,
    // not as text: the two stamp formats do not sort against each other.
    if (localIsNewer(moved ? moved.from : existing.updated_at, trip.updated_at)) {
      return; // local is newer or same, skip
    }
    let extension: string | null = null;
    if (moved && !trip.deleted && localIsNewer(existing.updated_at, trip.updated_at)) {
      // Edited elsewhere before tracking moved the last day here: the edit
      // counts, and so does the new day, unless the edit took days off or
      // reopened the stay. Keeps its own stamp, so the result is pushed.
      const end = existing.end_date!;
      const cut = moved.end !== null && (trip.end_date === null || trip.end_date < moved.end);
      extension = JSON.stringify({ at: moved.at, from: trip.updated_at, end: trip.end_date });
      trip = { ...trip, updated_at: moved.at };
      if (!cut && end >= trip.start_date && (trip.end_date === null || trip.end_date < end)) {
        trip = { ...trip, end_date: end, days: tripDays(trip.start_date, end) };
      }
    }
    // `updated_at IS`: only the row as it was read. Edited here in the
    // meantime, the edit stays and goes out with the push.
    if (trip.deleted) {
      await database.runAsync('DELETE FROM trips WHERE sync_id = ? AND updated_at IS ?', [trip.sync_id, existing.updated_at]);
    } else {
      await database.runAsync(
        `UPDATE trips SET city = ?, country = ?, country_code = ?, latitude = ?, longitude = ?,
         start_date = ?, end_date = ?, days = ?, updated_at = ?, extension = ?, deleted = 0
         WHERE sync_id = ? AND updated_at IS ?`,
        [trip.city, trip.country, trip.country_code, trip.latitude, trip.longitude,
         trip.start_date, trip.end_date, trip.days, trip.updated_at, extension, trip.sync_id, existing.updated_at],
      );
    }
  } else if (!trip.deleted) {
    // The document may be this phone's own row coming back: the push writes
    // the document first and stores the new id on the row afterwards, and
    // the realtime listener can arrive in between. Adopting the row it
    // belongs to (`local_id`) keeps one trip one row; inserting instead
    // produced a second row, and the push's own write then died on the
    // unique index, which aborted the whole sync and left the row without
    // an id, so the next start made another copy. Thirty-six copies of one
    // stay in Berlin is what that looks like after a week.
    const adopted = trip.local_id && (await isFromThisInstall(trip.install_id))
      ? await database.runAsync(
          `UPDATE trips SET sync_id = ?, city = ?, country = ?, country_code = ?, latitude = ?, longitude = ?,
             start_date = ?, end_date = ?, days = ?, updated_at = ?, extension = NULL, deleted = 0
           WHERE id = ? AND sync_id IS NULL`,
          [trip.sync_id, trip.city, trip.country, trip.country_code, trip.latitude, trip.longitude,
           trip.start_date, trip.end_date, trip.days, trip.updated_at, trip.local_id],
        )
      : null;
    if (adopted && adopted.changes > 0) return;

    // OR IGNORE, not plain INSERT: the unique index above turns a concurrent
    // second insert of the same document into a no-op instead of a crash.
    await database.runAsync(
      `INSERT OR IGNORE INTO trips (city, country, country_code, latitude, longitude, start_date, end_date, days, sync_id, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [trip.city, trip.country, trip.country_code, trip.latitude, trip.longitude,
       trip.start_date, trip.end_date, trip.days, trip.sync_id, trip.updated_at],
    );
  }
}

/**
 * Remember which cloud document a trip is, after the push created it.
 *
 * The id can already be taken: the realtime listener may have inserted a row
 * for the very document that was just written. Claiming it anyway threw
 * `UNIQUE constraint failed: trips.sync_id` and took the whole sync down
 * with it, so the row is given up instead: the copy that already carries
 * the id is the same trip, and this one is folded into it.
 */
export async function setSyncId(tripId: number, syncId: string): Promise<void> {
  const database = await getDatabase();
  const taken = await database.getFirstAsync<{ id: number }>(
    'SELECT id FROM trips WHERE sync_id = ? AND id != ?',
    [syncId, tripId],
  );
  if (taken) {
    await database.runAsync('DELETE FROM trips WHERE id = ? AND sync_id IS NULL', [tripId]);
    return;
  }
  await database.runAsync('UPDATE trips SET sync_id = ? WHERE id = ?', [syncId, tripId]);
}


// ─── Travellers and documents ───

export interface JourneyTraveller {
  id: number;
  journey_id: number;
  name: string;
  sort_order: number;
  sync_id: string | null;
  /** Set when this traveller is a friend who joined through the app. */
  uid: string | null;
  /** Their chosen face (DiceBear seed), when they picked one. */
  avatar?: string | null;
  /** 1 when the owner gave a friend who joined another name than their account has. */
  renamed?: number;
}

export interface JourneyDocument {
  id: number;
  journey_id: number;
  traveller_id: number | null;
  kind: string;
  title: string;
  file_name: string;
  mime: string | null;
  created_at: string;
  sync_id: string | null;
  /** Set once the file is in the cloud for a shared trip (see lib/documentSync.ts). */
  cloud_path: string | null;
  /** The account that added it; null for documents added before sharing existed. */
  uploader_uid: string | null;
  updated_at: string | null;
  /** Set while the person it belongs to is off the trip: without a traveller then, but not for everyone. */
  former_traveller: string | null;
  /** The record this row last agreed with, as JSON (lib/documentSync.ts); null while it is not in the cloud. */
  base: string | null;
}

export async function getJourneyTravellers(journeyId: number): Promise<JourneyTraveller[]> {
  const database = await getDatabase();
  return database.getAllAsync<JourneyTraveller>(
    'SELECT * FROM journey_travellers WHERE journey_id = ? ORDER BY sort_order ASC, id ASC',
    [journeyId],
  );
}

export async function addJourneyTraveller(journeyId: number, name: string): Promise<number> {
  return inTransaction(async (database) => {
    const result = await database.runAsync(
      `INSERT INTO journey_travellers (journey_id, name, sort_order, sync_id)
       VALUES (?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM journey_travellers WHERE journey_id = ?), ?)`,
      [journeyId, name.trim(), journeyId, Crypto.randomUUID()],
    );
    await touchJourney(database, journeyId);
    return result.lastInsertRowId;
  });
}

/**
 * Mark a journey as edited and not sent yet, stops and travellers included:
 * the push sends it (lib/sync.ts), a pull meanwhile merges with it. A
 * friend's trip only when they let us plan it, otherwise the edit is refused.
 * In one transaction with the edit, which is then taken back with it, and
 * because a pull between the two would still replace it.
 */
async function touchJourney(database: SQLite.SQLiteDatabase, journeyId: number): Promise<void> {
  const row = await database.getFirstAsync<{ updated_at: string; shared_owner_uid: string | null; shared_can_edit: number }>(
    'SELECT updated_at, shared_owner_uid, shared_can_edit FROM journeys WHERE id = ?',
    [journeyId],
  );
  if (!row) return;
  if (row.shared_owner_uid && row.shared_can_edit !== 1) throw new Error(VIEW_ONLY);
  await database.runAsync('UPDATE journeys SET updated_at = ?, shared_dirty = 1 WHERE id = ?', [editStamp(row.updated_at), journeyId]);
  localChanged();
}

/** Shown in the app's language by lib/i18n/errorText.ts. */
const VIEW_ONLY = 'You can only view this trip.';

/**
 * Put this account's chosen face on its own traveller rows (on trips it owns;
 * on a friend's trip the friend's phone writes the row). Touches the journeys
 * that changed so the next push carries the face to the others.
 */
export async function applyMyAvatar(uid: string, avatar: string | null): Promise<void> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<{ id: number; journey_id: number }>(
    `SELECT t.id, t.journey_id FROM journey_travellers t JOIN journeys j ON j.id = t.journey_id
     WHERE t.uid = ? AND j.shared_owner_uid IS NULL AND j.deleted = 0 AND t.avatar IS NOT ?`,
    [uid, avatar],
  );
  for (const r of rows) {
    await database.runAsync('UPDATE journey_travellers SET avatar = ? WHERE id = ?', [avatar, r.id]);
  }
  for (const journeyId of new Set(rows.map((r) => r.journey_id))) await touchJourney(database, journeyId);
}

/**
 * The user is always a traveller on their own trip. Created the first time
 * the people matter (documents, expenses, an invitation), so journeys planned
 * alone carry no rows. A friend may have joined before that: "You" goes in
 * front of them all the same.
 */
export async function ensureSelfTraveller(journeyId: number, uid: string | null = null): Promise<JourneyTraveller[]> {
  const database = await getDatabase();
  const journey = await database.getFirstAsync<{ sync_id: string | null; shared_owner_uid: string | null }>('SELECT sync_id, shared_owner_uid FROM journeys WHERE id = ?', [journeyId]);
  // A friend's trip has the friend's travellers; nothing is added here.
  if (!journey || journey.shared_owner_uid) return getJourneyTravellers(journeyId);
  await inTransaction(async (tx) => {
    const travellers = await tx.getAllAsync<JourneyTraveller>('SELECT * FROM journey_travellers WHERE journey_id = ? ORDER BY sort_order, id', [journeyId]);
    if (uid && travellers.some((t) => t.uid === uid)) return;
    // "You", or the name they gave it: the first row, before everyone typed in or joined.
    const mine = travellers.find((t) => !t.uid && t.sort_order === 0);
    if (mine) {
      // It carries the account from now on, so a friend following the trip
      // sees the owner's name where the owner sees "You".
      if (!uid) return;
      await tx.runAsync('UPDATE journey_travellers SET uid = ?, renamed = ? WHERE id = ?', [uid, mine.name === 'You' ? 0 : 1, mine.id]);
    } else {
      if (!uid && travellers.length > 0) return;
      await tx.runAsync(
        'INSERT OR IGNORE INTO journey_travellers (journey_id, name, sort_order, sync_id, uid) VALUES (?, ?, 0, ?, ?)',
        // The same id on every phone of this account, so that two of them do not make two of it.
        [journeyId, 'You', uid && journey.sync_id ? memberTravellerId(journey.sync_id, uid) : Crypto.randomUUID(), uid],
      );
    }
    await touchJourney(tx, journeyId);
  });
  return getJourneyTravellers(journeyId);
}

/**
 * A traveller's name as this phone should show it: the account holder is
 * "You" wherever they are; on a friend's trip the friend's own "You" is
 * their name.
 */
export function travellerLabel(t: JourneyTraveller, uid: string | null, journey: { shared_owner_uid: string | null; shared_owner_name: string | null } | null): string {
  if (uid && t.uid === uid) return 'You';
  if (journey?.shared_owner_uid && t.name === 'You' && (!t.uid || t.uid === journey.shared_owner_uid)) return journey.shared_owner_name ?? 'Your friend';
  return t.name;
}

export async function renameJourneyTraveller(id: number, name: string): Promise<void> {
  return inTransaction(async (database) => {
    await database.runAsync('UPDATE journey_travellers SET name = ?, renamed = CASE WHEN uid IS NULL THEN 0 ELSE 1 END WHERE id = ?', [name.trim(), id]);
    const row = await database.getFirstAsync<{ journey_id: number }>('SELECT journey_id FROM journey_travellers WHERE id = ?', [id]);
    if (row) await touchJourney(database, row.journey_id);
  });
}

export async function deleteJourneyTraveller(id: number): Promise<void> {
  return inTransaction(async (database) => {
    const row = await database.getFirstAsync<{ journey_id: number }>('SELECT journey_id FROM journey_travellers WHERE id = ?', [id]);
    await removeTraveller(database, id);
    if (row) await touchJourney(database, row.journey_id);
  });
}

/**
 * A traveller off the trip. Documents keep their file; they just stop being
 * assigned to anyone. Whose they were is noted: on a shared trip one without
 * a traveller goes to everyone, and this one must not.
 */
async function removeTraveller(database: SQLite.SQLiteDatabase, id: number): Promise<void> {
  await database.runAsync(
    `UPDATE journey_documents SET traveller_id = NULL,
       former_traveller = (SELECT COALESCE(uid, sync_id, CAST(id AS TEXT)) FROM journey_travellers WHERE id = ?)
     WHERE traveller_id = ?`,
    [id, id],
  );
  await database.runAsync('DELETE FROM journey_travellers WHERE id = ?', [id]);
}

/** Travellers who are on the trip again get the documents that were theirs. */
async function returnDocuments(database: SQLite.SQLiteDatabase, journeyId: number): Promise<void> {
  await database.runAsync(
    `UPDATE journey_documents AS d SET former_traveller = NULL, traveller_id = t.id
     FROM journey_travellers t
     WHERE d.journey_id = ? AND t.journey_id = d.journey_id AND d.former_traveller IN (t.uid, t.sync_id)`,
    [journeyId],
  );
}

export async function getJourneyDocuments(journeyId: number): Promise<JourneyDocument[]> {
  const database = await getDatabase();
  return database.getAllAsync<JourneyDocument>(
    'SELECT * FROM journey_documents WHERE journey_id = ? ORDER BY traveller_id ASC, kind ASC, id ASC',
    [journeyId],
  );
}

export async function getJourneyDocument(id: number): Promise<JourneyDocument | null> {
  const database = await getDatabase();
  return database.getFirstAsync<JourneyDocument>('SELECT * FROM journey_documents WHERE id = ?', [id]);
}

export async function addJourneyDocument(input: {
  journey_id: number;
  traveller_id: number | null;
  kind: string;
  title: string;
  file_name: string;
  mime: string | null;
  uploader_uid?: string | null;
}): Promise<number> {
  const database = await getDatabase();
  const result = await database.runAsync(
    `INSERT INTO journey_documents (journey_id, traveller_id, kind, title, file_name, mime, sync_id, uploader_uid, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [input.journey_id, input.traveller_id, input.kind, input.title.trim(), input.file_name, input.mime, Crypto.randomUUID(), input.uploader_uid ?? null, new Date().toISOString()],
  );
  localChanged();
  return result.lastInsertRowId;
}

/**
 * Another name, kind or person for a document; its file stays. Left out,
 * `traveller_id` keeps whose it is, also of one whose person is off the trip.
 * The stamp is newer than the one it replaces whatever the clocks say (a
 * friend's phone may have set that), so the push sends the change and a pull
 * does not take it back (lib/documentSync.ts).
 */
/** Only what was changed: a name somebody else corrected meanwhile stays. */
export async function updateJourneyDocument(id: number, changes: { title?: string; kind?: string; traveller_id?: number | null }): Promise<void> {
  await inTransaction(async (database) => {
    const row = await database.getFirstAsync<JourneyDocument>('SELECT * FROM journey_documents WHERE id = ?', [id]);
    if (!row) throw new Error('document is gone');
    const before = row.updated_at ? parseSyncStamp(row.updated_at).getTime() : 0;
    const assigned = changes.traveller_id !== undefined;
    await database.runAsync(
      'UPDATE journey_documents SET title = ?, kind = ?, traveller_id = ?, former_traveller = ?, updated_at = ? WHERE id = ?',
      [
        changes.title?.trim() ?? row.title,
        changes.kind ?? row.kind,
        assigned ? changes.traveller_id! : row.traveller_id,
        assigned ? null : row.former_traveller,
        new Date(Math.max(Date.now(), before + 1)).toISOString(),
        id,
      ],
    );
  });
  localChanged();
}

/** A visa among the documents of a trip, with the trip it is on. */
export interface TripVisaDocument extends JourneyDocument {
  journey_title: string;
  /** The countries of its stops, comma separated. */
  journey_countries: string | null;
}

/**
 * The user's own visa documents on trips that are not over: filed under
 * their name, or for everyone while nobody else is on the trip. A friend's
 * visa is not one of theirs.
 */
export async function getTripVisaDocuments(uid: string | null, today: string): Promise<TripVisaDocument[]> {
  const database = await getDatabase();
  return database.getAllAsync<TripVisaDocument>(
    `SELECT d.*, j.title AS journey_title,
       (SELECT GROUP_CONCAT(DISTINCT l.country_code) FROM journey_legs l WHERE l.journey_id = j.id) AS journey_countries
     FROM journey_documents d
     JOIN journeys j ON j.id = d.journey_id AND j.deleted = 0
     LEFT JOIN journey_travellers t ON t.id = d.traveller_id
     WHERE d.kind = 'visa' AND d.former_traveller IS NULL
       AND COALESCE((SELECT MAX(l.end_date) FROM journey_legs l WHERE l.journey_id = j.id), ?) >= ?
       AND CASE
         WHEN d.traveller_id IS NULL THEN (SELECT COUNT(*) FROM journey_travellers x WHERE x.journey_id = j.id) <= 1
         WHEN j.shared_owner_uid IS NOT NULL THEN t.uid = ?
         ELSE t.id = (SELECT x.id FROM journey_travellers x WHERE x.journey_id = j.id ORDER BY x.sort_order ASC, x.id ASC LIMIT 1)
       END
     ORDER BY d.id DESC`,
    [today, today, uid],
  );
}

/** Removes the row. The caller deletes the file, so the two never drift. */
export async function deleteJourneyDocument(id: number): Promise<void> {
  const database = await getDatabase();
  await database.runAsync('DELETE FROM journey_documents WHERE id = ?', [id]);
}

// ─── Documents of shared trips ────────────────────────────────────────────────

export async function getJourneyDocumentBySyncId(syncId: string): Promise<JourneyDocument | null> {
  const database = await getDatabase();
  return database.getFirstAsync<JourneyDocument>('SELECT * FROM journey_documents WHERE sync_id = ?', [syncId]);
}

/** Where its file lies in the cloud; null once it is not there any more, and its record with it. */
export async function setJourneyDocumentCloudPath(id: number, cloudPath: string | null): Promise<void> {
  const database = await getDatabase();
  await database.runAsync('UPDATE journey_documents SET cloud_path = ?, base = CASE WHEN ? IS NULL THEN NULL ELSE base END WHERE id = ?', [cloudPath, cloudPath, id]);
}

/** Its record is written: where the file lies, and what the record says. */
export async function setJourneyDocumentSent(id: number, cloudPath: string, base: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync('UPDATE journey_documents SET cloud_path = ?, base = ? WHERE id = ?', [cloudPath, base, id]);
}

/** Without a traveller here, but its record names an account: theirs, not everyone's. */
export async function setJourneyDocumentFormerTraveller(id: number, uid: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync('UPDATE journey_documents SET former_traveller = ? WHERE id = ? AND traveller_id IS NULL', [uid, id]);
}

/** What a shared trip's record says about a document; the traveller is resolved by the caller from their account. */
export type CloudDocument = Pick<JourneyDocument, 'traveller_id' | 'former_traveller' | 'kind' | 'title' | 'cloud_path' | 'uploader_uid' | 'updated_at' | 'base'>;

/** A document that arrived from a shared trip's cloud record, with its downloaded file. */
export async function insertJourneyDocumentFromCloud(d: CloudDocument & { sync_id: string; journey_id: number; file_name: string; mime: string | null }): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    `INSERT OR IGNORE INTO journey_documents (journey_id, traveller_id, former_traveller, kind, title, file_name, mime, sync_id, cloud_path, uploader_uid, updated_at, base)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [d.journey_id, d.traveller_id, d.former_traveller, d.kind, d.title, d.file_name, d.mime, d.sync_id, d.cloud_path, d.uploader_uid, d.updated_at, d.base],
  );
}

/** One that is here already, brought up to date. False when it was edited since `seen` was read: then nothing is written. */
export async function updateJourneyDocumentFromCloud(seen: Pick<JourneyDocument, 'id' | 'updated_at'>, d: CloudDocument): Promise<boolean> {
  const database = await getDatabase();
  const result = await database.runAsync(
    `UPDATE journey_documents SET traveller_id = ?, former_traveller = ?, kind = ?, title = ?, cloud_path = ?, uploader_uid = ?, updated_at = ?, base = ?
     WHERE id = ? AND updated_at IS ?`,
    [d.traveller_id, d.former_traveller, d.kind, d.title, d.cloud_path, d.uploader_uid, d.updated_at, d.base, seen.id, seen.updated_at],
  );
  return result.changes > 0;
}

// ─── Documents set aside for an account (lib/documentStash.ts) ────────────────

/** A document as it is set aside: no row ids, which are new when the trip comes back. */
export interface StashedDocument {
  sync_id: string;
  journey_sync_id: string;
  traveller_sync_id: string | null;
  kind: string;
  title: string;
  file_name: string;
  mime: string | null;
  created_at: string;
  uploader_uid: string | null;
  updated_at: string | null;
  /** Where it is in the cloud, so that deleting it later deletes it there too. */
  cloud_path: string | null;
  /** As in the row; missing in what earlier versions set aside. */
  former_traveller?: string | null;
}

/**
 * The documents the cloud does not bring back by itself: those that were
 * never uploaded, and all of this account's own trips (a trip pulled from
 * the cloud does not know that it is shared, so its documents are not
 * fetched). What friends put on a followed trip comes back with it.
 */
export async function getStashableDocuments(): Promise<StashedDocument[]> {
  const database = await getDatabase();
  return database.getAllAsync<StashedDocument>(
    `SELECT d.sync_id, j.sync_id AS journey_sync_id, t.sync_id AS traveller_sync_id, d.kind, d.title, d.file_name, d.mime,
            d.created_at, d.uploader_uid, d.updated_at, d.cloud_path, d.former_traveller
     FROM journey_documents d
     JOIN journeys j ON j.id = d.journey_id
     LEFT JOIN journey_travellers t ON t.id = d.traveller_id
     WHERE d.cloud_path IS NULL OR j.shared_owner_uid IS NULL`,
  );
}

/** One of them back in its trip. */
export async function insertStashedDocument(d: StashedDocument, journeyId: number, travellerId: number | null): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    `INSERT OR IGNORE INTO journey_documents (journey_id, traveller_id, kind, title, file_name, mime, created_at, sync_id, uploader_uid, updated_at, cloud_path, former_traveller)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [journeyId, travellerId, d.kind, d.title, d.file_name, d.mime, d.created_at, d.sync_id, d.uploader_uid, d.updated_at, d.cloud_path, d.former_traveller ?? null],
  );
}

export type { Stats } from './stats';

/**
 * Aggregate stats for the tracking screen.
 *
 * Every day figure is the size of a set of calendar days, never a sum of trip
 * lengths. Summing double-counted the day you changed cities, and it also
 * doubled every number while the sync was inserting each trip twice.
 *
 * Pass `year` to scope to a calendar year, `null` for all time. A past year
 * runs to 31 December; the current year and all-time stop at today, so days
 * that have not happened yet never sit in a denominator.
 */
export async function getStats(
  year: number | null = null,
  homeCountryCode: string | null = null,
): Promise<Stats> {
  const trips = await getAllTripsRaw();
  const { availableYearsFromTrips } = await import('./yearFilter');
  const { statsFromTrips } = await import('./stats');
  return statsFromTrips(trips, year, homeCountryCode, availableYearsFromTrips(trips));
}

// ─── Data Management ───

/**
 * "Clear Travel Data": every trip becomes a tombstone rather than vanishing,
 * so the sync deletes it on every device. Rows deleted outright were pushed
 * straight back by a second phone that still held them. Visits are
 * device-local and simply go.
 */
export async function markAllTripsDeleted(): Promise<void> {
  const database = await getDatabase();
  await database.execAsync(`
    UPDATE trips SET deleted = 1, updated_at = datetime('now') WHERE deleted = 0;
  `);
}

/**
 * Every row of every user table, for when the data on this phone belongs to
 * someone else (a different account signed in) or to nobody (the account was
 * deleted). Children first, so no foreign key is left pointing at a deleted
 * parent. The autoincrement counters stay where they are, so a new row never
 * reuses the id of one that a cloud document or a cache still remembers.
 */
export async function wipeLocalDatabase(): Promise<void> {
  const database = await getDatabase();
  await database.withExclusiveTransactionAsync(async (tx) => {
    await tx.execAsync(`
      DELETE FROM accommodation_options;
      DELETE FROM accommodations;
      DELETE FROM activities;
      DELETE FROM expenses;
      DELETE FROM journey_documents;
      DELETE FROM journey_travellers;
      DELETE FROM journey_legs;
      DELETE FROM journeys;
      DELETE FROM plans;
      DELETE FROM user_visas;
      DELETE FROM trips;
      DELETE FROM app_meta;
    `);
  });
  installIdCache = null;
}

let installIdCache: string | null = null;

/**
 * This install's id, sent with every pushed row next to its `local_id`.
 *
 * `local_id` is a row number, and row numbers are only unique on one
 * install: after a reinstall they start again at 1, and a second device has
 * its own 1. The pull adopts a local row for a cloud document only when the
 * document came from this very install; matching on the row number alone
 * let a trip from another device overwrite an unrelated one here.
 */
export async function getInstallId(): Promise<string> {
  if (installIdCache) return installIdCache;
  let id = await getMeta('install_id');
  if (!id) {
    id = Crypto.randomUUID();
    await setMeta('install_id', id);
  }
  installIdCache = id;
  return id;
}

/** True when a pulled document was pushed by this install, so its `local_id` means a row here. */
export async function isFromThisInstall(installId: string | null | undefined): Promise<boolean> {
  return !!installId && installId === (await getInstallId());
}

/** How long a deleted row stays on the phone after its deletion went to the cloud. */
const TOMBSTONE_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Remove rows deleted here long ago, once the deletion is in the cloud.
 *
 * A deleted row is kept as a marker so the push can tell the cloud and the
 * other devices; after that it only took up space, forever. Only local rows
 * go: the cloud keeps its markers, because a phone that was offline for
 * months still needs to learn about the deletion. A pull that meets such a
 * marker with no row here does nothing, so the row does not come back.
 *
 * Pushed means older than the collection's push mark (see pushScope in
 * lib/sync.ts). A journey that still has documents stays: its files on disk
 * belong to those rows.
 */
export async function purgeSyncedTombstones(): Promise<number> {
  const database = await getDatabase();
  const cutoff = new Date(Date.now() - TOMBSTONE_KEEP_MS).toISOString();
  const tables: { table: string; mark: string; also?: string }[] = [
    { table: 'trips', mark: 'trips' },
    { table: 'user_visas', mark: 'visas' },
    { table: 'journeys', mark: 'journeys', also: 'AND NOT EXISTS (SELECT 1 FROM journey_documents d WHERE d.journey_id = journeys.id)' },
    { table: 'accommodations', mark: 'accommodations' },
    { table: 'activities', mark: 'activities' },
    { table: 'expenses', mark: 'expenses' },
  ];
  let purged = 0;
  for (const { table, mark, also } of tables) {
    const pushedUntil = await getMeta(`push_mark:${mark}`);
    if (!pushedUntil) continue;
    // julianday reads both stamp formats in use ("2026-09-24 10:00:00" and ISO).
    const result = await database.runAsync(
      `DELETE FROM ${table}
       WHERE deleted = 1 AND julianday(updated_at) < julianday(?) AND julianday(updated_at) < julianday(?) ${also ?? ''}`,
      [cutoff, pushedUntil],
    );
    purged += result.changes;
  }
  return purged;
}

/** Which account the data on this phone belongs to (lib/localOwner.ts). */
export const OWNER_KEY = 'owner_uid';

/**
 * The stay tracking last wrote (`Booked` in lib/tracking.ts). Next to the trips
 * rather than in AsyncStorage: it names a row, and goes when the rows are wiped.
 */
export const BOOKED_KEY = 'tracking_booked';

export async function getMeta(key: string): Promise<string | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ value: string | null }>(
    'SELECT value FROM app_meta WHERE key = ?',
    [key],
  );
  return row?.value ?? null;
}

export async function setMeta(key: string, value: string): Promise<void> {
  const database = await getDatabase();
  await database.runAsync(
    'INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value],
  );
}

// ─── Seed Data (for development/demo) ───

