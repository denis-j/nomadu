import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getDatabase, requireEditable } from './database';
import { editStamp, parseSyncStamp } from './syncTime';
import { localChanged } from './syncTrigger';
import { NO_PLAN, mergePlan } from './tripMerge';
import {
  EMPTY_REQUIREMENTS,
  createPlan,
  type AccommodationBooking,
  type AccommodationOption,
  type AccommodationPlan,
  type AccommodationRequirements,
  type AccommodationStatus,
} from './accommodationModel';

/**
 * Accommodation plans on the phone.
 *
 * The rules live in `accommodationModel.ts`; this file only reads a plan out
 * of SQLite, hands it to one of the model's transitions and writes the
 * result back. Every write marks the plan as unsent (`dirty`) and keeps the
 * version it started from (`base`), so a plan an agent or a friend changed
 * meanwhile is merged with it, place by place (`tripMerge.ts`).
 *
 * Rows are keyed by the stop's sync id (`sync_id`), see the table comment
 * in `database.ts`.
 */

export interface LocalAccommodation extends AccommodationPlan {
  local_id: number;
  updated_at: string;
  /** Came with a friend's trip: read here, owned there. */
  followed: boolean;
}

interface PlanRow {
  id: number;
  sync_id: string;
  journey_sync_id: string;
  needed: number;
  status: AccommodationStatus;
  check_in: string;
  check_out: string;
  requirements: string;
  selected_option_sync_id: string | null;
  booking: string | null;
  notes: string | null;
  updated_at: string;
  deleted: number;
  followed: number;
  /** 1 while an edit made here has not reached the cloud, or the friend whose trip it is. */
  dirty: number;
  /** The plan as the cloud last had it, as JSON (`PlanBase`). */
  base: string | null;
}

/** The version an edit started from; without a stamp when the cloud had no plan for the stop yet. */
export type PlanBase = Omit<AccommodationPlan, 'id' | 'journey_id' | 'stop_id'> & { updated_at: string | null };

interface OptionRow {
  id: number;
  accommodation_id: number;
  sync_id: string;
  name: string;
  platform: string | null;
  url: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  image_url: string | null;
  check_in: string;
  check_out: string;
  total_price: number | null;
  price_per_night: number | null;
  currency: string | null;
  fees: number | null;
  rating: number | null;
  rating_scale: number;
  review_count: number | null;
  cancellation_policy: string | null;
  amenities: string;
  score: number | null;
  risks: string | null;
  notes: string | null;
  last_checked_at: string | null;
  sort_order: number;
}

function parseJson<T>(text: string | null, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

function optionFromRow(r: OptionRow): AccommodationOption {
  return {
    id: r.sync_id,
    name: r.name,
    platform: r.platform,
    url: r.url,
    address: r.address,
    latitude: r.latitude,
    longitude: r.longitude,
    image_url: r.image_url,
    check_in: r.check_in,
    check_out: r.check_out,
    total_price: r.total_price,
    price_per_night: r.price_per_night,
    currency: r.currency,
    fees: r.fees,
    rating: r.rating,
    rating_scale: r.rating_scale === 10 ? 10 : 5,
    review_count: r.review_count,
    cancellation_policy: r.cancellation_policy,
    amenities: parseJson<string[]>(r.amenities, []),
    score: r.score,
    risks: r.risks,
    notes: r.notes,
    last_checked_at: r.last_checked_at,
    sort_order: r.sort_order,
  };
}

function baseOf(row: PlanRow | null): PlanBase | null {
  const base = parseJson<PlanBase | null>(row?.base ?? null, null);
  return base && Array.isArray(base.options) ? base : null;
}

function baseJson(plan: AccommodationPlan, updatedAt: string): string {
  const { needed, status, check_in, check_out, requirements, options, selected_option_id, booking, notes } = plan;
  return JSON.stringify({ needed, status, check_in, check_out, requirements, options, selected_option_id, booking, notes, updated_at: updatedAt });
}

function planFromRows(row: PlanRow, options: OptionRow[]): LocalAccommodation {
  return {
    local_id: row.id,
    updated_at: row.updated_at,
    followed: row.followed === 1,
    id: row.sync_id,
    journey_id: row.journey_sync_id,
    stop_id: row.sync_id,
    needed: row.needed === 1,
    status: row.status,
    check_in: row.check_in,
    check_out: row.check_out,
    requirements: { ...EMPTY_REQUIREMENTS, ...parseJson<Partial<AccommodationRequirements>>(row.requirements, {}) },
    options: options.map(optionFromRow).sort((a, b) => a.sort_order - b.sort_order),
    selected_option_id: row.selected_option_sync_id,
    booking: parseJson<AccommodationBooking | null>(row.booking, null),
    notes: row.notes,
  };
}

async function loadOptions(accommodationId: number, tx?: SQLiteDatabase): Promise<OptionRow[]> {
  const db = tx ?? (await getDatabase());
  return db.getAllAsync<OptionRow>(
    'SELECT * FROM accommodation_options WHERE accommodation_id = ? ORDER BY sort_order ASC, id ASC',
    [accommodationId],
  );
}

async function loadRow(stopSyncId: string, tx?: SQLiteDatabase): Promise<PlanRow | null> {
  const db = tx ?? (await getDatabase());
  return db.getFirstAsync<PlanRow>('SELECT * FROM accommodations WHERE sync_id = ?', [stopSyncId]);
}

// ─── Reads ───────────────────────────────────────────────────────────────────

export async function getAccommodationForStop(stopSyncId: string): Promise<LocalAccommodation | null> {
  const row = await loadRow(stopSyncId);
  if (!row || row.deleted === 1) return null;
  return planFromRows(row, await loadOptions(row.id));
}

/**
 * Every live plan of a journey, by stop sync id. Keyed by the journey's
 * local id so the itinerary can ask for its plans in the same breath as
 * for the journey itself, before it knows the sync id.
 */
export async function getAccommodationsForJourney(journeyId: number): Promise<Map<string, LocalAccommodation>> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<PlanRow>(
    `SELECT a.* FROM accommodations a
       JOIN journeys j ON j.sync_id = a.journey_sync_id
      WHERE j.id = ? AND a.deleted = 0`,
    [journeyId],
  );
  if (rows.length === 0) return new Map();
  // One read for every option of the journey, not one per plan: this runs
  // each time the itinerary comes into view.
  const options = await db.getAllAsync<OptionRow>(
    `SELECT o.* FROM accommodation_options o
       JOIN accommodations a ON a.id = o.accommodation_id
       JOIN journeys j ON j.sync_id = a.journey_sync_id
      WHERE j.id = ? AND a.deleted = 0
      ORDER BY o.sort_order ASC, o.id ASC`,
    [journeyId],
  );
  const byPlan = new Map<number, OptionRow[]>();
  for (const o of options) {
    const list = byPlan.get(o.accommodation_id) ?? [];
    list.push(o);
    byPlan.set(o.accommodation_id, list);
  }
  const out = new Map<string, LocalAccommodation>();
  for (const row of rows) out.set(row.sync_id, planFromRows(row, byPlan.get(row.id) ?? []));
  return out;
}

// ─── Writes ──────────────────────────────────────────────────────────────────

/**
 * Store a whole plan: the row is upserted by sync id, options are matched
 * by id and updated in place, gone ones are removed. One function for every
 * transition, so no path can forget an option. In one transaction, or an edit
 * and a pull at the same moment would mix their options.
 *
 * `base` is the version of the cloud it stands on; `dirty` says that it holds
 * more than that and has to go out.
 */
async function writePlanRows(db: SQLiteDatabase, plan: AccommodationPlan, at: { updatedAt: string; followed: boolean; dirty: boolean; base: string | null }): Promise<void> {
  await db.runAsync(
    `INSERT INTO accommodations
       (sync_id, journey_sync_id, needed, status, check_in, check_out, requirements, selected_option_sync_id, booking, notes, updated_at, deleted, followed, dirty, base)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
     ON CONFLICT(sync_id) DO UPDATE SET
       journey_sync_id = excluded.journey_sync_id,
       needed = excluded.needed,
       status = excluded.status,
       check_in = excluded.check_in,
       check_out = excluded.check_out,
       requirements = excluded.requirements,
       selected_option_sync_id = excluded.selected_option_sync_id,
       booking = excluded.booking,
       notes = excluded.notes,
       updated_at = excluded.updated_at,
       deleted = 0,
       followed = excluded.followed,
       dirty = excluded.dirty,
       base = excluded.base`,
    [
      plan.id,
      plan.journey_id,
      plan.needed ? 1 : 0,
      plan.status,
      plan.check_in,
      plan.check_out,
      JSON.stringify(plan.requirements),
      plan.selected_option_id,
      plan.booking ? JSON.stringify(plan.booking) : null,
      plan.notes,
      at.updatedAt,
      at.followed ? 1 : 0,
      at.dirty ? 1 : 0,
      at.base,
    ],
  );
  const row = (await loadRow(plan.id, db))!;

  const existing = await loadOptions(row.id, db);
  const keep = new Set(plan.options.map((o) => o.id));
  for (const o of existing) {
    if (!keep.has(o.sync_id)) await db.runAsync('DELETE FROM accommodation_options WHERE id = ?', [o.id]);
  }
  for (const o of plan.options) {
    await db.runAsync(
      `INSERT INTO accommodation_options
         (accommodation_id, sync_id, name, platform, url, address, check_in, check_out, total_price, price_per_night,
          currency, fees, rating, rating_scale, review_count, cancellation_policy, amenities, score, risks, notes,
          last_checked_at, sort_order, latitude, longitude, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(sync_id) DO UPDATE SET
         accommodation_id = excluded.accommodation_id, name = excluded.name, platform = excluded.platform,
         url = excluded.url, address = excluded.address, check_in = excluded.check_in, check_out = excluded.check_out,
         total_price = excluded.total_price, price_per_night = excluded.price_per_night, currency = excluded.currency,
         fees = excluded.fees, rating = excluded.rating, rating_scale = excluded.rating_scale,
         review_count = excluded.review_count, cancellation_policy = excluded.cancellation_policy,
         amenities = excluded.amenities, score = excluded.score, risks = excluded.risks, notes = excluded.notes,
         last_checked_at = excluded.last_checked_at, sort_order = excluded.sort_order,
         latitude = excluded.latitude, longitude = excluded.longitude, image_url = excluded.image_url`,
      [
        row.id, o.id, o.name, o.platform, o.url, o.address, o.check_in, o.check_out, o.total_price, o.price_per_night,
        o.currency, o.fees, o.rating, o.rating_scale, o.review_count, o.cancellation_policy, JSON.stringify(o.amenities),
        o.score, o.risks, o.notes, o.last_checked_at, o.sort_order,
        // A plan from a server or an app that does not know these yet comes without them.
        o.latitude ?? null, o.longitude ?? null, o.image_url ?? null,
      ],
    );
  }
}

/**
 * One change to a stop's plan, made by the model's rules (`accommodationModel.ts`,
 * `stayPlan.ts`). A plan that does not exist yet is begun in memory and stored
 * with the change: what the model refuses leaves nothing behind. Read and
 * written in one go, so a pull cannot land in between and be taken back.
 *
 * On a friend's trip we may plan, the plan stays theirs (`followed`): the
 * push hands it to the owner.
 */
export async function changeAccommodation(
  journeySyncId: string,
  stop: { sync_id: string; start_date: string; end_date: string },
  change: (plan: AccommodationPlan) => AccommodationPlan,
): Promise<LocalAccommodation> {
  const { followed } = await requireEditable(journeySyncId);
  await (await getDatabase()).withExclusiveTransactionAsync(async (tx) => {
    const row = await loadRow(stop.sync_id, tx);
    const plan = row && row.deleted === 0
      ? planFromRows(row, await loadOptions(row.id, tx))
      : createPlan(journeySyncId, { id: stop.sync_id, start_date: stop.start_date, end_date: stop.end_date });
    await writePlanRows(tx, change(plan), {
      updatedAt: editStamp(row?.updated_at),
      followed,
      dirty: true,
      base: row ? row.base : JSON.stringify({ ...NO_PLAN, check_in: stop.start_date, check_out: stop.end_date, updated_at: null }),
    });
  });
  localChanged();
  return (await getAccommodationForStop(stop.sync_id))!;
}

/** The id a new place gets, for `addPlace`. */
export const newPlaceId = (): string => Crypto.randomUUID();

// ─── Sync ────────────────────────────────────────────────────────────────────
// One cloud document per plan with the options embedded, like a journey and
// its stops, and merged like one.

export interface AccommodationForSync extends AccommodationPlan {
  local_id: number;
  updated_at: string;
  deleted: boolean;
  followed: boolean;
  dirty: boolean;
  base: PlanBase | null;
}

/** A plan as it comes from the cloud. */
export type CloudAccommodation = Omit<AccommodationForSync, 'local_id' | 'followed' | 'dirty' | 'base'>;

async function readForSync(where: string, params: string[] = []): Promise<AccommodationForSync[]> {
  const db = await getDatabase();
  const out: AccommodationForSync[] = [];
  for (const row of await db.getAllAsync<PlanRow>(`SELECT * FROM accommodations WHERE ${where} ORDER BY id ASC`, params)) {
    const plan = planFromRows(row, row.deleted === 1 ? [] : await loadOptions(row.id));
    out.push({ ...plan, deleted: row.deleted === 1, dirty: row.dirty === 1, base: baseOf(row) });
  }
  return out;
}

/** This account's own plans, tombstones included; a friend's plans are not ours to push. */
export const getAllAccommodationsForSync = (): Promise<AccommodationForSync[]> => readForSync('followed = 0');

export async function getAccommodationForSync(stopSyncId: string): Promise<AccommodationForSync | null> {
  return (await readForSync('sync_id = ? AND followed = 0', [stopSyncId]))[0] ?? null;
}

/**
 * An own plan is in the cloud as `sent` (`journeySent` in `database.ts` says
 * it for a trip): the base of the next edit, and nothing unsent any more,
 * unless something changed here since it was read.
 */
export async function accommodationSent(read: AccommodationForSync, sentAt: string): Promise<void> {
  await (await getDatabase()).withExclusiveTransactionAsync(async (tx) => {
    await tx.runAsync(
      `UPDATE accommodations SET base = ? WHERE sync_id = ? AND followed = 0
         AND CASE WHEN base IS NULL THEN NULL ELSE json_extract(base, '$.updated_at') END IS ?`,
      [baseJson(read, sentAt), read.id, read.base?.updated_at ?? null],
    );
    await tx.runAsync('UPDATE accommodations SET dirty = 0, updated_at = ? WHERE sync_id = ? AND followed = 0 AND updated_at IS ?', [sentAt, read.id, read.updated_at]);
  });
}

/**
 * The plans that came with a friend's trip, as the mirror has them now.
 * Written whole: a plan the owner removed is no longer in the list and is
 * tombstoned here, and the mirror wins. Except, where the owner lets us
 * plan (`keepEdits`), a plan changed here that has not reached them yet:
 * that one waits for the push.
 */
export async function replaceFollowedPlans(journeySyncId: string, plans: (AccommodationPlan & { updated_at: string })[], keepEdits = false): Promise<void> {
  const db = await getDatabase();
  const keep = new Set(plans.map((p) => p.id));
  const dirty = new Set(
    keepEdits
      ? (await db.getAllAsync<{ sync_id: string }>('SELECT sync_id FROM accommodations WHERE journey_sync_id = ? AND followed = 1 AND dirty = 1', [journeySyncId])).map((r) => r.sync_id)
      : [],
  );
  if (!keepEdits) await db.runAsync('UPDATE accommodations SET dirty = 0 WHERE journey_sync_id = ? AND followed = 1', [journeySyncId]);
  const local = await db.getAllAsync<{ sync_id: string }>('SELECT sync_id FROM accommodations WHERE journey_sync_id = ? AND followed = 1 AND deleted = 0', [journeySyncId]);
  for (const row of local) {
    if (!keep.has(row.sync_id) && !dirty.has(row.sync_id)) {
      await db.runAsync('UPDATE accommodations SET deleted = 1, updated_at = ? WHERE sync_id = ?', [new Date().toISOString(), row.sync_id]);
    }
  }
  for (const plan of plans) {
    if (dirty.has(plan.id)) continue;
    await db.withExclusiveTransactionAsync(async (tx) => {
      // Edited in the moment since `dirty` was read: it waits like the others.
      const row = await loadRow(plan.id, tx);
      if (keepEdits && row?.dirty === 1) return;
      await writePlanRows(tx, plan, { updatedAt: plan.updated_at, followed: true, dirty: false, base: baseJson(plan, plan.updated_at) });
    });
  }
}

/** Plans of a friend's trip changed here and not yet with the owner, tombstones included. */
export const getDirtyFollowedPlans = (journeySyncId: string): Promise<AccommodationForSync[]> =>
  readForSync('journey_sync_id = ? AND followed = 1 AND dirty = 1', [journeySyncId]);

/** A friend's plan went out, or was refused as stale; `sharedJourneySent` in `database.ts` says it for the trip. */
export async function sharedPlanSent(read: AccommodationForSync, taken: boolean): Promise<void> {
  await (await getDatabase()).withExclusiveTransactionAsync(async (tx) => {
    await tx.runAsync('UPDATE accommodations SET dirty = 0 WHERE sync_id = ? AND updated_at = ?', [read.id, read.updated_at]);
    if (taken) await tx.runAsync('UPDATE accommodations SET base = ? WHERE sync_id = ? AND followed = 1 AND dirty = 1', [baseJson(read, read.updated_at), read.id]);
  });
}

/**
 * Bring one cloud plan into the local database. One edited here in the
 * meantime is merged with it and stays unsent; a cloud tombstone (the stop is
 * gone) tombstones the local row.
 */
export async function upsertAccommodationFromCloud(remote: CloudAccommodation): Promise<void> {
  await (await getDatabase()).withExclusiveTransactionAsync(async (tx) => {
    const row = await loadRow(remote.id, tx);
    const was = baseOf(row);
    let plan: AccommodationPlan = remote;
    let updatedAt = remote.updated_at;
    let dirty = false;
    if (row?.dirty === 1 && was) {
      // Edited here since `was`. A version no newer than that is an old answer, or the very same.
      if (row.deleted === 1 || (was.updated_at && remote.updated_at <= was.updated_at)) return;
      if (!remote.deleted) {
        const mine: AccommodationPlan = planFromRows(row, await loadOptions(row.id, tx));
        plan = mergePlan<AccommodationPlan>(was, mine, remote);
        updatedAt = [row.updated_at, remote.updated_at].map(editStamp).sort()[1];
        dirty = true;
      }
    } else if (row) {
      const ahead = parseSyncStamp(row.updated_at).getTime() - parseSyncStamp(remote.updated_at).getTime();
      // An old answer, or an edit from before the app kept `was`: last write wins.
      if (ahead > 0 || (ahead === 0 && was)) return;
    }
    if (remote.deleted) {
      if (!row) return;
      await tx.runAsync('UPDATE accommodations SET deleted = 1, dirty = 0, updated_at = ?, base = ? WHERE id = ?', [remote.updated_at, baseJson({ ...remote, options: [] }, remote.updated_at), row.id]);
      await tx.runAsync('DELETE FROM accommodation_options WHERE accommodation_id = ?', [row.id]);
      return;
    }
    await writePlanRows(tx, plan, { updatedAt, followed: false, dirty, base: baseJson(remote, remote.updated_at) });
  });
}
