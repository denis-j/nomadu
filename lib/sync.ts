import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import {
  Timestamp,
  collection,
  doc,
  documentId,
  getDocFromServer,
  getDocsFromServer,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type CollectionReference,
  type DocumentData,
  type DocumentReference,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase';
import { ownerNameOf } from './members';
import {
  markAllTripsDeleted,
  applyMyAvatar,
  getMeta,
  setMeta,
  getTripBySyncId,
  getTripSyncStamps,
  getInstallId,
  updateJourneyShareCodeBySyncId,
  clearJourneyShareCodeBySyncId,
  getAllJourneysForSync,
  getJourneyForSync,
  isSameVersion,
  journeySent,
  getAllTripsForSync,
  getFollowedJourneySyncIds,
  setSyncId,
  sharedJourneySent,
  syncJourneyMembers,
  upsertJourneyFromCloud,
  upsertTripFromCloud,
  type CloudJourney,
  type JourneyForSync,
  type JourneySyncLeg,
  type JourneySyncTraveller,
  forgetDocumentsOfDeletedJourneys,
  purgeSyncedTombstones,
} from './database';
import {
  getAllUserVisasForSync,
  setUserVisaSyncId,
  upsertUserVisaFromCloud,
  type EntriesAllowed,
} from './userVisas';
import {
  accommodationSent,
  sharedPlanSent,
  getAccommodationForSync,
  getAllAccommodationsForSync,
  getDirtyFollowedPlans,
  replaceFollowedPlans,
  upsertAccommodationFromCloud,
  type CloudAccommodation,
} from './accommodations';
import {
  ACCOMMODATION_STATUSES,
  EMPTY_REQUIREMENTS,
  type AccommodationBooking,
  type AccommodationOption,
  type AccommodationRequirements,
  type AccommodationStatus,
} from './accommodationModel';
import {
  clearActivityDirty,
  getAllActivitiesForSync,
  getDirtyFollowedActivities,
  replaceFollowedActivities,
  upsertActivityFromCloud,
} from './activities';
import { normalizeActivity, type Activity } from './activityModel';
import {
  clearExpenseDirty,
  getAllExpensesForSync,
  getDirtyFollowedExpenses,
  replaceFollowedExpenses,
  upsertExpenseFromCloud,
} from './expenses';
import { normalizeExpense, type Expense } from './expenseModel';
import { hasUnsentDocuments, pullDocumentsFromCloud, pushDocumentsToCloud, watchDocuments } from './documentSync';
import { forgetStashedDocuments, restoreStashedDocuments } from './documentStash';
import { forgetFollowedJourneyWithDocuments, removeDocumentFile } from './documents';
import { localIsNewer, parseSyncStamp } from './syncTime';
import { cloudChanged, localChanged } from './syncTrigger';
import { clearBadgeProgress } from './badges';
import { reportError } from './monitoring';
import { pullProfileFromCloud, pushProfileToCloud } from './onboarding';
import { getProfile } from './profile';

const LAST_SYNC_KEY = (uid: string) => `@last_sync_${uid}`;

/**
 * There is no switch any more: a signed-in account is a synced account.
 *
 * The phone still writes to SQLite first and reads from it, so everything
 * works with no connection at all; what changes is that the cloud copy is
 * no longer optional, it catches up whenever the phone is back online.
 * Sharing a trip, following a friend's and having the same data on a second
 * phone all depended on a setting most people never found.
 *
 * Old installs may still carry `@cloud_sync_enabled_{uid}`; nothing reads
 * it, and the first sync after the update pushes whatever was local-only.
 */

// ─── Preferences ───

export async function getLastSyncTime(uid: string): Promise<string | null> {
  return AsyncStorage.getItem(LAST_SYNC_KEY(uid));
}

async function setLastSyncTime(uid: string): Promise<void> {
  await AsyncStorage.setItem(LAST_SYNC_KEY(uid), new Date().toISOString());
}

// ─── Push (local → cloud) ───

function tripsCollection(uid: string) {
  return collection(db, 'users', uid, 'trips');
}

function journeysCollection(uid: string) {
  return collection(db, 'users', uid, 'journeys');
}

function visasCollection(uid: string) {
  return collection(db, 'users', uid, 'visas');
}

function accommodationsCollection(uid: string) {
  return collection(db, 'users', uid, 'accommodations');
}

function activitiesCollection(uid: string) {
  return collection(db, 'users', uid, 'activities');
}

function expensesCollection(uid: string) {
  return collection(db, 'users', uid, 'expenses');
}

/** Trips shared with friends: one mirror per journey, see functions/src/share.ts. */
function sharedJourneysCollection() {
  return collection(db, 'shared_journeys');
}

/**
 * Cloud ids of the form `local_<rowid>`, as handed out by earlier versions.
 *
 * The rowid comes from each device's own SQLite autoincrement, so two devices
 * both call their first trip `local_1` and silently overwrite one another in
 * the cloud. Any id in this shape is replaced with a UUID on the next push.
 */
const LEGACY_ID_PREFIX = 'local_';

/** Firestore commits at most 500 operations per batch. */
const BATCH_LIMIT = 500;

/**
 * Every read here goes to the server. Offline, a plain `getDocs` does not
 * fail: it answers from the memory cache, which is empty after a start, and
 * the pulls and pushes below then take "nothing there" at its word, forget
 * trips, drop files and overwrite newer cloud copies. This is the error they
 * get instead: no connection, nothing decided, try again later.
 */
export function isOffline(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === 'unavailable';
}

// ─── Reading only what changed ───
//
// Every start used to read each collection whole, three times over: the
// pull, the push (to compare stamps) and the first snapshot of the live
// listener. For a traveller with a few hundred trips that was well over a
// thousand document reads and as many SQLite calls before the phone was
// idle, on every launch.
//
// Now every write carries `synced_at`, set by the server (the device clock
// can be off by any amount, so `updated_at` cannot serve as a cursor). A
// pull asks for what changed since the newest `synced_at` it has seen, the
// listener starts from the same point, and a push looks up only the cloud
// copies of rows edited since its last run. Once a day a full pull runs
// anyway: documents written by app versions from before `synced_at` have no
// such field and are invisible to the query otherwise. The cursors live in
// `app_meta`, which is wiped with the data when another account signs in.

export type SyncedCollection = 'trips' | 'visas' | 'journeys' | 'accommodations' | 'activities' | 'expenses';

/** How often a pull reads the whole collection regardless of cursors. */
const FULL_PULL_EVERY_MS = 24 * 60 * 60 * 1000;
/** Overlap on both cursors: a few documents read twice cost less than one missed. */
const CURSOR_MARGIN_MS = 5 * 60 * 1000;
/** Firestore's limit for an `in` filter. */
const IN_LIMIT = 30;

async function pullCursor(name: SyncedCollection): Promise<{ since: Date | null; full: boolean }> {
  const [cursor, lastFull] = await Promise.all([getMeta(`pull_cursor:${name}`), getMeta(`pull_full:${name}`)]);
  const full = !cursor || !lastFull || Date.now() - Date.parse(lastFull) > FULL_PULL_EVERY_MS;
  return { since: cursor ? new Date(Date.parse(cursor) - CURSOR_MARGIN_MS) : null, full };
}

/** The listener's starting point: changes since the last pull, or everything. */
async function listenQuery(name: SyncedCollection, coll: CollectionReference): Promise<Query> {
  const cursor = await getMeta(`pull_cursor:${name}`);
  return cursor
    ? query(coll, where('synced_at', '>', Timestamp.fromDate(new Date(Date.parse(cursor) - CURSOR_MARGIN_MS))))
    : coll;
}

/**
 * The documents a pull has to look at, and what to record once they are
 * applied. The cursor only moves after the caller is done, so a pull that
 * fails half way is repeated from the same point.
 */
async function changedDocs(
  name: SyncedCollection,
  coll: CollectionReference,
): Promise<{ docs: QueryDocumentSnapshot[]; done: () => Promise<void> }> {
  const { since, full } = await pullCursor(name);
  const startedAt = new Date().toISOString();
  const snapshot = full || !since
    ? await getDocsFromServer(coll)
    : await getDocsFromServer(query(coll, where('synced_at', '>', Timestamp.fromDate(since))));
  if (__DEV__) console.log(`[sync] ${name} pull: ${full || !since ? 'full' : 'changes only'}, ${snapshot.size} documents`);
  let newest = 0;
  for (const d of snapshot.docs) {
    const at = d.data().synced_at;
    if (at instanceof Timestamp) newest = Math.max(newest, at.toMillis());
  }
  return {
    docs: snapshot.docs,
    done: async () => {
      const previous = Date.parse((await getMeta(`pull_cursor:${name}`)) ?? '') || 0;
      await setMeta(`pull_cursor:${name}`, new Date(Math.max(previous, newest)).toISOString());
      if (full) await setMeta(`pull_full:${name}`, startedAt);
    },
  };
}

/**
 * What a push has to consider: rows edited since its last successful run
 * (all rows the first time), and the cloud copies of just those, for the
 * last-write-wins check. `done` moves the mark after the batch committed.
 */
async function pushScope<T>(
  name: SyncedCollection,
  coll: CollectionReference,
  rows: T[],
  syncIdOf: (row: T) => string | null,
  stampOf: (row: T) => string | null,
  alwaysInclude: (row: T) => boolean = () => false,
): Promise<{ rows: T[]; cloud: Map<string, DocumentData>; done: () => Promise<void> }> {
  const mark = await getMeta(`push_mark:${name}`);
  const startedAt = new Date().toISOString();
  const cloud = new Map<string, DocumentData>();

  if (!mark) {
    const snapshot = await getDocsFromServer(coll);
    snapshot.forEach((d) => cloud.set(d.id, d.data()));
  } else {
    const since = Date.parse(mark) - CURSOR_MARGIN_MS;
    rows = rows.filter((row) => {
      if (!syncIdOf(row) || alwaysInclude(row)) return true;
      const stamp = stampOf(row);
      return !stamp || parseSyncStamp(stamp).getTime() > since;
    });
    const ids = rows.map(syncIdOf).filter((id): id is string => !!id);
    for (let i = 0; i < ids.length; i += IN_LIMIT) {
      const chunk = ids.slice(i, i + IN_LIMIT);
      const snapshot = await getDocsFromServer(query(coll, where(documentId(), 'in', chunk)));
      snapshot.forEach((d) => cloud.set(d.id, d.data()));
    }
  }
  if (__DEV__) console.log(`[sync] ${name} push: ${mark ? 'changed rows' : 'all rows'}, ${rows.length} rows, ${cloud.size} cloud copies read`);
  return { rows, cloud, done: () => setMeta(`push_mark:${name}`, startedAt) };
}

function isLegacySyncId(syncId: string | null | undefined): syncId is string {
  return typeof syncId === 'string' && syncId.startsWith(LEGACY_ID_PREFIX);
}

export async function pushTripsToCloud(uid: string): Promise<void> {
  const allTrips = await getAllTripsForSync();
  if (allTrips.length === 0) return;
  const installId = await getInstallId();

  const trips_ = tripsCollection(uid);

  // Only rows edited since the last push, and only their cloud copies (see
  // pushScope). Legacy ids are always included so they still get re-keyed.
  const scope = await pushScope('trips', trips_, allTrips, (t) => t.sync_id, (t) => t.updated_at, (t) => isLegacySyncId(t.sync_id));
  const trips = scope.rows;
  const cloud = scope.cloud;

  // Written to SQLite only after the batch commits, so a failed push cannot
  // leave a local row pointing at a cloud document that was never created.
  const idsToPersist: { tripId: number; syncId: string }[] = [];

  let batch = writeBatch(db);
  let ops = 0;

  const commit = async () => {
    if (ops === 0) return;
    await batch.commit();
    batch = writeBatch(db);
    ops = 0;
  };

  for (const row of trips) {
    let trip = row;
    // Its last day was moved by tracking: an edit made elsewhere meanwhile is
    // taken in first. The pull did that, except for one made since, or by an
    // app from before `synced_at`.
    const theirs = trip.extension && trip.sync_id ? cloud.get(trip.sync_id) : undefined;
    if (theirs) {
      await upsertTripFromCloud(tripFromDoc(trip.sync_id!, theirs));
      const merged = await getTripBySyncId(trip.sync_id!);
      if (!merged) continue;
      trip = merged;
    }
    const legacyId = isLegacySyncId(trip.sync_id) ? trip.sync_id : null;
    const needsNewId = !trip.sync_id || legacyId !== null;
    const syncId = needsNewId ? Crypto.randomUUID() : trip.sync_id!;

    const localUpdatedAt = trip.updated_at ? parseSyncStamp(trip.updated_at) : new Date();

    // A freshly minted UUID is never in `cloud`, so this only skips trips that
    // already had a stable id and whose cloud copy is at least as new.
    const cloudData = cloud.get(syncId);
    if (cloudData) {
      const cloudUpdatedAt =
        cloudData.updated_at instanceof Timestamp
          ? cloudData.updated_at.toDate()
          : new Date(0);
      if (cloudUpdatedAt >= localUpdatedAt) continue;
    }

    batch.set(
      doc(trips_, syncId),
      {
        city: trip.city,
        country: trip.country,
        country_code: trip.country_code,
        latitude: trip.latitude,
        longitude: trip.longitude,
        start_date: trip.start_date,
        end_date: trip.end_date,
        days: trip.days,
        local_id: trip.id,
        install_id: installId,
        updated_at: Timestamp.fromDate(localUpdatedAt),
        synced_at: serverTimestamp(),
        deleted: trip.deleted === 1,
      },
      { merge: true },
    );
    ops++;

    // Drop the colliding document, or the next pull would bring the trip back
    // a second time under its old id.
    if (legacyId) {
      batch.delete(doc(trips_, legacyId));
      ops++;
    }

    if (needsNewId) idsToPersist.push({ tripId: trip.id, syncId });

    if (ops >= BATCH_LIMIT - 1) await commit();
  }

  await commit();

  for (const { tripId, syncId } of idsToPersist) {
    await setSyncId(tripId, syncId);
  }
  await scope.done();
}

// ─── Pull (cloud → local) ───

/**
 * Would this cloud trip change anything here? Nearly every document a pull
 * or the listener's first snapshot delivers is one this phone already holds
 * at the same stamp, or a tombstone for a row it never had. Each of those
 * used to cost its own SQLite round trips, several hundred at every start,
 * right while the first screen was rendering.
 */
function tripBringsNews(stamps: Map<string, string | null>, syncId: string, updatedAt: string, deleted: boolean): boolean {
  if (!stamps.has(syncId)) return !deleted;
  return !localIsNewer(stamps.get(syncId) ?? null, updatedAt);
}

function rememberTripStamp(stamps: Map<string, string | null>, syncId: string, updatedAt: string, deleted: boolean): void {
  if (deleted) stamps.delete(syncId);
  else stamps.set(syncId, updatedAt);
}

function tripFromDoc(id: string, data: DocumentData) {
  return {
    sync_id: id,
    city: data.city,
    country: data.country,
    country_code: data.country_code,
    latitude: data.latitude ?? null,
    longitude: data.longitude ?? null,
    start_date: data.start_date,
    end_date: data.end_date ?? null,
    days: data.days ?? 1,
    updated_at: data.updated_at instanceof Timestamp
      ? data.updated_at.toDate().toISOString()
      : new Date().toISOString(),
    deleted: data.deleted === true,
    local_id: data.local_id ?? null,
    install_id: typeof data.install_id === 'string' ? data.install_id : null,
  };
}

export async function pullTripsFromCloud(uid: string): Promise<void> {
  const changed = await changedDocs('trips', tripsCollection(uid));
  const stamps = await getTripSyncStamps();

  for (const docSnap of changed.docs) {
    const trip = tripFromDoc(docSnap.id, docSnap.data());
    if (!tripBringsNews(stamps, trip.sync_id, trip.updated_at, trip.deleted)) continue;
    rememberTripStamp(stamps, trip.sync_id, trip.updated_at, trip.deleted);
    await upsertTripFromCloud(trip);
  }
  await changed.done();
}

// ─── Visas (local ↔ cloud) ───

/**
 * Mirror `user_visas` to `users/<uid>/visas`.
 *
 * Visas are typed in by hand and exist nowhere else: no GPS trail, no import,
 * no way to reconstruct them. Until this existed, a reinstall restored every
 * trip and silently dropped every visa the user had entered.
 *
 * Same shape as the trip push: one read for the whole collection, batched
 * writes, UUID ids minted locally and only persisted after the commit.
 */
export async function pushVisasToCloud(uid: string): Promise<void> {
  const allVisas = await getAllUserVisasForSync();
  if (allVisas.length === 0) return;
  const installId = await getInstallId();

  const visas_ = visasCollection(uid);

  const scope = await pushScope('visas', visas_, allVisas, (v) => v.sync_id, (v) => v.updated_at);
  const visas = scope.rows;
  const cloud = scope.cloud;

  const idsToPersist: { visaId: number; syncId: string }[] = [];

  let batch = writeBatch(db);
  let ops = 0;

  const commit = async () => {
    if (ops === 0) return;
    await batch.commit();
    batch = writeBatch(db);
    ops = 0;
  };

  for (const visa of visas) {
    const needsNewId = !visa.sync_id;
    const syncId = needsNewId ? Crypto.randomUUID() : visa.sync_id!;

    const localUpdatedAt = visa.updated_at ? parseSyncStamp(visa.updated_at) : new Date();

    const cloudData = cloud.get(syncId);
    if (cloudData) {
      const cloudUpdatedAt =
        cloudData.updated_at instanceof Timestamp
          ? cloudData.updated_at.toDate()
          : new Date(0);
      if (cloudUpdatedAt >= localUpdatedAt) continue;
    }

    batch.set(
      doc(visas_, syncId),
      {
        country_code: visa.country_code,
        label: visa.label,
        valid_from: visa.valid_from,
        valid_to: visa.valid_to,
        max_days_per_stay: visa.max_days_per_stay,
        max_days_per_window: visa.max_days_per_window,
        window_days: visa.window_days,
        entries_allowed: visa.entries_allowed,
        notes: visa.notes,
        local_id: visa.id,
        install_id: installId,
        updated_at: Timestamp.fromDate(localUpdatedAt),
        synced_at: serverTimestamp(),
        deleted: visa.deleted === 1,
      },
      { merge: true },
    );
    ops++;

    if (needsNewId) idsToPersist.push({ visaId: visa.id, syncId });

    if (ops >= BATCH_LIMIT) await commit();
  }

  await commit();

  for (const { visaId, syncId } of idsToPersist) {
    await setUserVisaSyncId(visaId, syncId);
  }
  await scope.done();
}

export async function pullVisasFromCloud(uid: string): Promise<void> {
  const changed = await changedDocs('visas', visasCollection(uid));

  for (const docSnap of changed.docs) {
    const data = docSnap.data();
    const updatedAt = data.updated_at instanceof Timestamp
      ? data.updated_at.toDate().toISOString()
      : new Date().toISOString();

    const orphan = await upsertUserVisaFromCloud({
      sync_id: docSnap.id,
      country_code: data.country_code,
      label: data.label,
      valid_from: data.valid_from,
      valid_to: data.valid_to,
      max_days_per_stay: data.max_days_per_stay ?? null,
      max_days_per_window: data.max_days_per_window ?? null,
      window_days: data.window_days ?? null,
      entries_allowed: (data.entries_allowed as EntriesAllowed) ?? 'multiple',
      notes: data.notes ?? null,
      updated_at: updatedAt,
      deleted: data.deleted === true,
      local_id: data.local_id ?? null,
      install_id: typeof data.install_id === 'string' ? data.install_id : null,
    });
    if (orphan) removeDocumentFile(orphan);
  }
  await changed.done();
}

// ─── Journeys ───
// One document per journey with stops and travellers embedded, compared as
// a whole by the journey's updated_at. Sync ids are assigned locally on
// insert (and by the migration), so nothing has to be written back here.

export async function pushJourneysToCloud(uid: string): Promise<void> {
  // This account's chosen face onto its own traveller rows first, so the
  // journeys it changes go out in this very push.
  await applyMyAvatar(uid, (await getProfile(uid)).avatar);
  const allJourneys = await getAllJourneysForSync();
  if (allJourneys.length === 0) return;

  // An unsent edit goes out whatever its stamp says: it may be older than
  // the last push, when that could not reach it.
  const scope = await pushScope('journeys', journeysCollection(uid), allJourneys, (j) => j.sync_id, (j) => j.updated_at, (j) => j.shared_dirty && !j.shared_owner_uid);
  for (const journey of scope.rows) {
    // A friend's trip is theirs: followed here, never pushed as ours.
    if (journey.shared_owner_uid) continue;
    const cloudData = scope.cloud.get(journey.sync_id);
    // Nothing of it changed here, and the cloud has it already.
    if (!journey.shared_dirty && cloudData && stampMs(cloudData.updated_at) >= parseSyncStamp(journey.updated_at).getTime()) continue;
    await pushOver({
      ref: doc(journeysCollection(uid), journey.sync_id),
      read: () => getJourneyForSync(journey.sync_id),
      isUpToDate: (mine, cloud) => mine.deleted || (mine.shared_dirty && mine.shared_base?.updated_at ? isSameVersion(mine.shared_base, journeyFromDoc(journey.sync_id, cloud)) : null),
      // No merge: a stop removed locally must disappear from the array too.
      toCloud: (mine) => ({ title: mine.title, legs: mine.legs, travellers: mine.travellers, deleted: mine.deleted, local_id: mine.id }),
      take: (cloud) => upsertJourneyFromCloud(journeyFromDoc(journey.sync_id, cloud)),
      sent: (mine, at) => journeySent(mine, { ...mine, updated_at: at }),
    });
  }
  await scope.done();
}

const stampMs = (value: unknown): number => (value instanceof Timestamp ? value.toMillis() : 0);

/**
 * One own record that others write too (a friend through the server, the
 * agent, another phone of this account), sent without taking away what they
 * wrote: in a transaction, and only onto the version that the edit here
 * started from. If the cloud holds another one, that is merged into the
 * record here first (`take`), and the result is sent.
 */
async function pushOver<Row extends { updated_at: string }>(record: {
  ref: DocumentReference;
  read: () => Promise<Row | null>;
  /** Does the edit stand on what the cloud holds? Null when that is not known: then the newer stamp wins. */
  isUpToDate: (mine: Row, cloud: DocumentData) => boolean | null;
  toCloud: (mine: Row) => DocumentData;
  take: (cloud: DocumentData) => Promise<void>;
  sent: (mine: Row, at: string) => Promise<void>;
}): Promise<void> {
  // Somebody may write between the merge and the next try, hardly three times in a row.
  for (let round = 0; round < 4; round++) {
    const mine = await record.read();
    if (!mine) return;
    const local = parseSyncStamp(mine.updated_at).getTime();
    let at = local;
    const newer = await runTransaction(db, async (tx) => {
      const snap = await tx.get(record.ref);
      const cloud = snap.data();
      at = local;
      if (cloud) {
        const theirs = stampMs(cloud.updated_at);
        const upToDate = record.isUpToDate(mine, cloud) ?? local > theirs;
        if (!upToDate) return cloud;
        // Later than what it replaces, or the other phones take it for the older one.
        at = Math.max(local, theirs + 1);
      }
      tx.set(record.ref, { ...record.toCloud(mine), updated_at: Timestamp.fromMillis(at), synced_at: serverTimestamp() });
      return null;
    });
    if (!newer) return record.sent(mine, new Date(at).toISOString());
    await record.take(newer);
  }
}

function journeyFromDoc(id: string, data: DocumentData): CloudJourney {
  const updatedAt = data.updated_at instanceof Timestamp
    ? data.updated_at.toDate().toISOString()
    : new Date().toISOString();
  return {
    sync_id: id,
    title: String(data.title ?? 'Trip'),
    updated_at: updatedAt,
    deleted: data.deleted === true,
    legs: (Array.isArray(data.legs) ? data.legs : []) as JourneySyncLeg[],
    travellers: (Array.isArray(data.travellers) ? data.travellers : []) as JourneySyncTraveller[],
  };
}

export async function pullJourneysFromCloud(uid: string): Promise<void> {
  const changed = await changedDocs('journeys', journeysCollection(uid));
  for (const docSnap of changed.docs) {
    await upsertJourneyFromCloud(journeyFromDoc(docSnap.id, docSnap.data()));
  }
  await changed.done();
}

// ─── Trips shared with friends ───
// Two views of `shared_journeys`: the trips this account follows (a member
// of), which land in the local journeys table read-only; and the trips this
// account shares, whose members become travellers so the owner sees who is
// coming and the friends see their own name in the wallet.

function sharedOwnerOf(data: DocumentData) {
  return { uid: String(data.owner_uid ?? ''), name: ownerNameOf(data.owner_name) };
}

function membersOf(data: DocumentData): { uid: string; name: string; avatar: string | null; row: string | null }[] {
  const members = (data.members ?? {}) as Record<string, { name?: unknown; avatar?: unknown; traveller_id?: unknown }>;
  return Object.entries(members).map(([uid, m]) => ({
    uid,
    name: typeof m?.name === 'string' && m.name.trim() ? m.name.trim() : 'Friend',
    avatar: typeof m?.avatar === 'string' && m.avatar ? m.avatar : null,
    row: typeof m?.traveller_id === 'string' ? m.traveller_id : null,
  }));
}

/** May this account plan along on the friend's trip in `data`? The owner decides, per member. */
function canEditOf(data: DocumentData, uid: string): boolean {
  return (data.members ?? {})[uid]?.can_edit === true;
}

async function takeFollowedJourney(id: string, data: DocumentData, uid: string, force = false): Promise<void> {
  const canEdit = canEditOf(data, uid);
  // Without the right (any more), the mirror is the truth, edits here or not.
  await upsertJourneyFromCloud(journeyFromDoc(id, data), { ...sharedOwnerOf(data), canEdit, force: force || !canEdit });
  if (data.deleted !== true) {
    await replaceFollowedPlans(id, followedPlansOf(data), canEdit && !force);
    await replaceFollowedActivities(id, followedActivitiesOf(id, data), canEdit && !force);
    await replaceFollowedExpenses(id, followedExpensesOf(id, data), canEdit && !force);
  }
}

export async function pullSharedJourneysFromCloud(uid: string): Promise<void> {
  const snapshot = await getDocsFromServer(query(sharedJourneysCollection(), where('member_uids', 'array-contains', uid)));
  const seen = new Set<string>();
  for (const docSnap of snapshot.docs) {
    seen.add(docSnap.id);
    await takeFollowedJourney(docSnap.id, docSnap.data(), uid);
  }
  // Followed here but no longer shared with us: the owner stopped, or we left.
  for (const syncId of await getFollowedJourneySyncIds()) {
    if (!seen.has(syncId)) await forgetFollowed(syncId, uid);
  }
}

/**
 * A followed trip that is missing from what is shared with us. With nothing
 * unsent it goes. Otherwise what this phone still holds is sent first, and
 * the trip only goes once the server says that it is really over; without
 * an answer it stays until the next sync.
 */
async function forgetFollowed(syncId: string, uid: string): Promise<void> {
  const journey = (await getAllJourneysForSync()).find((j) => j.sync_id === syncId && j.shared_owner_uid);
  if (!journey) return;
  const edits = await unsentEdits(journey);
  if (edits || (await hasUnsentDocuments(journey, uid))) {
    if (edits) await sendEdits(uid, journey, edits);
    await pushDocumentsToCloud(uid, syncId);
    if (await sharedWithUs(syncId, uid)) return;
  }
  await forgetFollowedJourneyWithDocuments(syncId);
}

/** The shared trip as the server has it now, or null when it is gone or closed to us. Throws without an answer. */
async function sharedWithUs(syncId: string, uid: string): Promise<DocumentData | null> {
  try {
    const mirror = await getDocFromServer(doc(sharedJourneysCollection(), syncId));
    const data = mirror.data();
    return data && (data.member_uids ?? []).includes(uid) ? data : null;
  } catch (err) {
    // The rules answer this for a trip that is gone as well as for one we are off.
    if ((err as { code?: unknown } | null)?.code === 'permission-denied') return null;
    throw err;
  }
}

/** What was changed on a followed trip here and has not reached its owner; null when nothing, or without the right to. */
async function unsentEdits(journey: JourneyForSync) {
  if (!journey.shared_can_edit) return null;
  const plans = await getDirtyFollowedPlans(journey.sync_id);
  const activities = await getDirtyFollowedActivities(journey.sync_id);
  const expenses = await getDirtyFollowedExpenses(journey.sync_id);
  if (!journey.shared_dirty && plans.length === 0 && activities.length === 0 && expenses.length === 0) return null;
  return { plans, activities, expenses };
}

/**
 * Friends' trips we may plan, changed here: each edit goes to the owner
 * through the server (functions/src/share.ts, updateShared), which checks
 * the right and writes the owner's trip and the mirror. The stops go with
 * the version they were edited from (`base`), and the server merges only
 * what changed against it into the owner's trip, so a phone that missed
 * the owner's latest changes cannot replace them with its older list.
 * Afterwards the mirror, merged result included, is taken over here.
 *
 * Every entry stands on its own, and so does every trip: one that is
 * refused or fails neither stops the others nor costs them their edits.
 */
export function pushSharedEdits(uid: string): Promise<void> {
  // One after the other: a push that starts before the last one has its
  // answer would send its edits from the version before.
  const run = sharedEdits.then(() => pushSharedEditsNow(uid));
  sharedEdits = run.catch(() => {});
  return run;
}

let sharedEdits: Promise<void> = Promise.resolve();

async function pushSharedEditsNow(uid: string): Promise<void> {
  const followed = (await getAllJourneysForSync()).filter((j) => j.shared_owner_uid && !j.deleted);
  let failed: unknown = null;
  for (const journey of followed) {
    try {
      const edits = await unsentEdits(journey);
      if (edits) await sendEdits(uid, journey, edits);
    } catch (err) {
      failed ??= err;
      if (isUnreachable(err)) break;
    }
  }
  if (failed !== null) throw failed;
}

/** The server did not answer at all: the next call would only wait as long. */
function isUnreachable(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return isOffline(err) || code === 'functions/unavailable' || code === 'functions/deadline-exceeded';
}

/** Refused for what the entry says, so sending the same again gets the same answer. */
const ENTRY_REFUSED = ['functions/invalid-argument', 'functions/failed-precondition', 'functions/resource-exhausted'];

/** Refused versions of entries already reported: they are sent again with every push. */
const reportedRefusals = new Set<string>();

/**
 * The unsent edits of one followed trip, one after the other.
 *
 * - Taken, or older than the owner's version: no longer unsent.
 * - Refused for its content: it stays on this phone, still unsent, and is
 *   tried again with the next push. Nothing the user typed disappears.
 * - The trip or the right is gone: the mirror decides what stays here.
 * - No answer: stays unsent; the first such error is thrown at the end.
 */
async function sendEdits(uid: string, journey: JourneyForSync, edits: NonNullable<Awaited<ReturnType<typeof unsentEdits>>>): Promise<void> {
  const journeyId = journey.sync_id;
  const send = async (name: string, data: Record<string, unknown>) =>
    (await httpsCallable<unknown, { ok: boolean; stale: boolean }>(functions, name)({ journeyId, ...data })).data;

  type Entry = { version: string; trip?: boolean; stop: string | null; run: () => Promise<{ stale: boolean }>; sent: (taken: boolean) => Promise<void>; reread?: boolean };
  const entries: Entry[] = [];
  if (journey.shared_dirty) {
    entries.push({
      version: `${journeyId}@${journey.updated_at}`,
      trip: true,
      stop: null,
      run: () => send('updateSharedJourney', {
        title: journey.title,
        legs: journey.legs,
        ...(journey.shared_base && { base: journey.shared_base }),
        updatedAt: parseSyncStamp(journey.updated_at).toISOString(),
      }),
      sent: (taken) => sharedJourneySent(journey, taken),
      // After a merge the mirror holds more than this phone sent.
      reread: true,
    });
  }
  for (const plan of edits.plans) {
    const { local_id: _l, followed: _f, dirty: _d, base, ...rest } = plan;
    entries.push({
      version: `${plan.id}@${plan.updated_at}`,
      stop: plan.stop_id,
      // With the version it was edited from, like the stops: the owner's
      // places at the same stop stay next to ours.
      run: () => send('updateSharedAccommodation', { plan: { ...rest, updated_at: parseSyncStamp(plan.updated_at).toISOString() }, ...(base && { base }) }),
      sent: (taken) => sharedPlanSent(plan, taken),
      reread: true,
    });
  }
  // One at a time, each its own last-write-wins: two friends adding ideas
  // to the same stop never meet.
  for (const activity of edits.activities) {
    const { local_id: _l, followed: _f, dirty: _d, ...rest } = activity;
    const entry = { ...rest, updated_at: parseSyncStamp(activity.updated_at).toISOString() };
    entries.push({
      version: `${activity.id}@${activity.updated_at}`,
      stop: entry.stop_id,
      run: () => sendPlaced(entry, (a) => send('updateSharedActivity', { activity: a })),
      sent: () => clearActivityDirty(activity.id, activity.updated_at),
      reread: !!entry.stop_id && !journey.legs.some((l) => l.sync_id === entry.stop_id),
    });
  }
  for (const expense of edits.expenses) {
    const { local_id: _l, followed: _f, dirty: _d, ...rest } = expense;
    // A deleted one goes without its people: servers from before
    // `expensePeople` refuse to delete what was split with someone who left.
    const entry = { ...rest, ...(expense.deleted && { paid_by: null, shares: [] }), updated_at: parseSyncStamp(expense.updated_at).toISOString() };
    entries.push({
      version: `${expense.id}@${expense.updated_at}`,
      stop: entry.stop_id,
      run: () => sendPlaced(entry, (e) => send('updateSharedExpense', { expense: e })),
      sent: () => clearExpenseDirty(expense.id, expense.updated_at),
      reread: !!entry.stop_id && !journey.legs.some((l) => l.sync_id === entry.stop_id),
    });
  }

  let failed: unknown = null;
  let reread = false;
  // Stops added here that the owner's trip does not have as long as the trip
  // itself did not go through. What was planned at one waits with it: sent
  // ahead, it would arrive without its stop.
  const known = new Set((journey.shared_base?.legs ?? []).map((l) => l.sync_id));
  const waiting = new Set(journey.shared_dirty ? journey.legs.map((l) => l.sync_id).filter((id) => !known.has(id)) : []);
  for (const entry of entries) {
    if (entry.stop && waiting.has(entry.stop)) continue;
    try {
      const { stale } = await entry.run();
      await entry.sent(!stale);
      if (entry.trip) waiting.clear();
      if (stale || entry.reread) reread = true;
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code;
      if (code === 'functions/permission-denied' || code === 'functions/not-found') {
        const mirror = await sharedWithUs(journeyId, uid);
        if (!mirror || mirror.deleted === true || !canEditOf(mirror, uid)) {
          // The right is gone, or the trip. What is no longer shared at all
          // is forgotten by the pull.
          if (mirror) await takeFollowedJourney(journeyId, mirror, uid, true);
          return;
        }
        // Only this entry has no place there (its stop is gone, its id is
        // taken): the mirror wins over it, and over nothing else.
        await entry.sent(false);
        reread = true;
      } else if (ENTRY_REFUSED.includes(String(code))) {
        if (!reportedRefusals.has(entry.version)) reportError(err, 'sync:shared-edit-refused');
        reportedRefusals.add(entry.version);
      } else {
        // A callable without a connection answers "internal", like one that
        // crashed. This read tells them apart: offline it throws as such.
        if (code === 'functions/internal') await sharedWithUs(journeyId, uid);
        failed ??= err;
        if (isUnreachable(err)) break;
      }
    }
  }
  // The mirror's snapshot may have arrived while an edit was still marked as
  // unsent and been skipped, so it is read once more; what is still unsent
  // here is kept.
  if (reread && !isUnreachable(failed)) {
    const mirror = await sharedWithUs(journeyId, uid);
    if (mirror) await takeFollowedJourney(journeyId, mirror, uid);
  }
  if (failed !== null) throw failed;
}

/**
 * An activity or expense, once more without its stop when the stop is not on
 * the trip any more. The server places it itself by now; older ones answer
 * "not-found", which would lose the entry.
 */
async function sendPlaced<T extends { stop_id: string | null }>(entry: T, send: (entry: T) => Promise<{ stale: boolean }>): Promise<{ stale: boolean }> {
  try {
    return await send(entry);
  } catch (err) {
    if (!entry.stop_id || (err as { code?: unknown } | null)?.code !== 'functions/not-found') throw err;
    return send({ ...entry, stop_id: null });
  }
}

/** Owner side: friends who joined become travellers on the trip, and one no longer shared loses its code. */
export async function pullMembersFromCloud(uid: string): Promise<void> {
  // Read before the question: a trip shared in between is not in its answer.
  const shared = (await getAllJourneysForSync()).filter((j) => j.share_code && !j.shared_owner_uid && !j.deleted);
  const snapshot = await getDocsFromServer(query(sharedJourneysCollection(), where('owner_uid', '==', uid)));
  for (const docSnap of snapshot.docs) {
    await syncJourneyMembers(docSnap.id, membersOf(docSnap.data()), uid);
  }
  const still = new Set(snapshot.docs.map((d) => d.id));
  for (const journey of shared) {
    if (!still.has(journey.sync_id)) await clearJourneyShareCodeBySyncId(journey.sync_id);
  }
}

// ─── Accommodation plans ───
// One document per stop with the options embedded, compared as a whole by
// updated_at; the document id is the stop's sync id. This is what the agent
// API reads and writes when it researches places, so it is pulled after the
// journeys it belongs to.

export async function pushAccommodationsToCloud(uid: string): Promise<void> {
  const allPlans = await getAllAccommodationsForSync();
  if (allPlans.length === 0) return;
  const plans_ = accommodationsCollection(uid);
  const scope = await pushScope('accommodations', plans_, allPlans, (p) => p.id, (p) => p.updated_at, (p) => p.dirty);
  for (const plan of scope.rows) {
    const cloudData = scope.cloud.get(plan.id);
    if (!plan.dirty && cloudData && stampMs(cloudData.updated_at) >= parseSyncStamp(plan.updated_at).getTime()) continue;
    await pushOver({
      ref: doc(plans_, plan.id),
      read: () => getAccommodationForSync(plan.id),
      isUpToDate: (mine, cloud) => mine.deleted || (mine.dirty && mine.base ? stampMs(cloud.updated_at) === Date.parse(mine.base.updated_at ?? '') : null),
      toCloud: ({ id: _i, updated_at: _u, followed: _f, dirty: _d, base: _b, ...mine }) => mine,
      take: (cloud) => upsertAccommodationFromCloud(accommodationFromDoc(plan.id, cloud)),
      sent: accommodationSent,
    });
  }
  await scope.done();
}

/** Drop what this module remembers about the previous account's trips. */
export function resetSyncState(): void {
  stopRealtimeSync();
}

/** The plans in a shared trip's mirror, as the friend's phone stores them. */
function followedPlansOf(data: DocumentData) {
  const map = (data.accommodations ?? {}) as Record<string, DocumentData>;
  return Object.entries(map).map(([id, x]) => {
    const updatedAt = x.updated_at instanceof Timestamp ? x.updated_at.toDate().toISOString() : typeof x.updated_at === 'string' ? x.updated_at : new Date().toISOString();
    const plan = accommodationFromDoc(id, { ...x, updated_at: null });
    return { ...plan, updated_at: updatedAt };
  }).filter((p) => p.check_in && p.check_out && p.journey_id);
}

function accommodationFromDoc(id: string, data: DocumentData): CloudAccommodation {
  const updatedAt = data.updated_at instanceof Timestamp
    ? data.updated_at.toDate().toISOString()
    : new Date().toISOString();
  return {
    id,
    journey_id: String(data.journey_id ?? ''),
    stop_id: String(data.stop_id ?? id),
    needed: data.needed !== false,
    status: (ACCOMMODATION_STATUSES as readonly string[]).includes(data.status) ? (data.status as AccommodationStatus) : 'open',
    check_in: String(data.check_in ?? ''),
    check_out: String(data.check_out ?? ''),
    requirements: { ...EMPTY_REQUIREMENTS, ...(data.requirements ?? {}) } as AccommodationRequirements,
    options: (Array.isArray(data.options) ? data.options : []) as AccommodationOption[],
    selected_option_id: typeof data.selected_option_id === 'string' ? data.selected_option_id : null,
    booking: (data.booking ?? null) as AccommodationBooking | null,
    notes: typeof data.notes === 'string' ? data.notes : null,
    updated_at: updatedAt,
    deleted: data.deleted === true,
  };
}

export async function pullAccommodationsFromCloud(uid: string): Promise<void> {
  const changed = await changedDocs('accommodations', accommodationsCollection(uid));
  for (const docSnap of changed.docs) {
    const plan = accommodationFromDoc(docSnap.id, docSnap.data());
    // A document without dates cannot be stored (NOT NULL); nothing writes
    // one, but a hand-edited document must not break the whole pull.
    if (!plan.deleted && (!plan.check_in || !plan.check_out || !plan.journey_id)) continue;
    await upsertAccommodationFromCloud(plan);
  }
  await changed.done();
}

// ─── Activities ───
// One document per activity, compared by updated_at. The agent writes them
// too, and the mirror for friends follows on the server (mirrorActivity in
// functions/src/share.ts), so there is nothing to mirror from here.

function activityFromDoc(id: string, data: DocumentData): Activity | null {
  try {
    const fields = normalizeActivity(data);
    const updatedAt = data.updated_at instanceof Timestamp
      ? data.updated_at.toDate().toISOString()
      : typeof data.updated_at === 'string' ? data.updated_at : new Date().toISOString();
    return {
      ...fields,
      id,
      journey_id: String(data.journey_id ?? ''),
      stop_id: typeof data.stop_id === 'string' && data.stop_id ? data.stop_id : null,
      sort_order: typeof data.sort_order === 'number' ? data.sort_order : 0,
      updated_at: updatedAt,
      deleted: data.deleted === true,
    };
  } catch (err) {
    // A document this version cannot read must not stop the rest.
    if (data.deleted === true) {
      return {
        ...normalizeActivity({ title: 'Removed' }),
        id,
        journey_id: String(data.journey_id ?? ''),
        stop_id: null,
        sort_order: 0,
        updated_at: data.updated_at instanceof Timestamp ? data.updated_at.toDate().toISOString() : new Date().toISOString(),
        deleted: true,
      };
    }
    reportError(err, 'sync:activity-read');
    return null;
  }
}

/** The activities in a shared trip's mirror, as the friend's phone stores them. */
function followedActivitiesOf(journeyId: string, data: DocumentData): Activity[] {
  const map = (data.activities ?? {}) as Record<string, DocumentData>;
  return Object.entries(map)
    .map(([id, x]) => activityFromDoc(id, { ...x, journey_id: journeyId }))
    .filter((a): a is Activity => !!a && !a.deleted);
}

export async function pushActivitiesToCloud(uid: string): Promise<void> {
  const all = await getAllActivitiesForSync();
  if (all.length === 0) return;
  const coll = activitiesCollection(uid);
  const scope = await pushScope('activities', coll, all, (a) => a.id, (a) => a.updated_at, (a) => a.dirty);
  // Sent now, or older than what the cloud holds: either way no longer unsent.
  const unsent: typeof all = [];
  let batch = writeBatch(db);
  let ops = 0;
  const commit = async () => {
    if (ops === 0) return;
    await batch.commit();
    batch = writeBatch(db);
    ops = 0;
  };
  for (const a of scope.rows) {
    if (a.dirty) unsent.push(a);
    const localUpdatedAt = parseSyncStamp(a.updated_at);
    const cloudData = scope.cloud.get(a.id);
    if (cloudData) {
      const cloudUpdatedAt = cloudData.updated_at instanceof Timestamp ? cloudData.updated_at.toDate() : new Date(0);
      if (cloudUpdatedAt >= localUpdatedAt) continue;
    }
    const { local_id: _l, followed: _f, dirty: _d, id, updated_at: _u, ...rest } = a;
    batch.set(doc(coll, id), { ...rest, updated_at: Timestamp.fromDate(localUpdatedAt), synced_at: serverTimestamp() });
    ops++;
    if (ops >= BATCH_LIMIT) await commit();
  }
  await commit();
  for (const a of unsent) await clearActivityDirty(a.id, a.updated_at);
  await scope.done();
}

export async function pullActivitiesFromCloud(uid: string): Promise<void> {
  const changed = await changedDocs('activities', activitiesCollection(uid));
  for (const docSnap of changed.docs) {
    const a = activityFromDoc(docSnap.id, docSnap.data());
    if (a && a.journey_id) await upsertActivityFromCloud(a);
  }
  await changed.done();
}

// ─── Expenses ───
// One document per expense, compared by updated_at, exactly like activities:
// the agent writes them too, and the mirror for friends follows on the
// server (mirrorExpense in functions/src/share.ts).

function expenseFromDoc(id: string, data: DocumentData): Expense | null {
  const updatedAt = data.updated_at instanceof Timestamp
    ? data.updated_at.toDate().toISOString()
    : typeof data.updated_at === 'string' ? data.updated_at : new Date().toISOString();
  try {
    const fields = normalizeExpense(data);
    return {
      ...fields,
      id,
      journey_id: String(data.journey_id ?? ''),
      stop_id: typeof data.stop_id === 'string' && data.stop_id ? data.stop_id : null,
      updated_at: updatedAt,
      deleted: data.deleted === true,
    };
  } catch (err) {
    // A document this version cannot read must not stop the rest.
    if (data.deleted === true) {
      return {
        ...normalizeExpense({ title: 'Removed', amount: 1, currency: 'EUR', date: '2000-01-01' }),
        id,
        journey_id: String(data.journey_id ?? ''),
        stop_id: null,
        updated_at: updatedAt,
        deleted: true,
      };
    }
    reportError(err, 'sync:expense-read');
    return null;
  }
}

/** The expenses in a shared trip's mirror, as the friend's phone stores them. */
function followedExpensesOf(journeyId: string, data: DocumentData): Expense[] {
  const map = (data.expenses ?? {}) as Record<string, DocumentData>;
  return Object.entries(map)
    .map(([id, x]) => expenseFromDoc(id, { ...x, journey_id: journeyId }))
    .filter((e): e is Expense => !!e && !e.deleted);
}

export async function pushExpensesToCloud(uid: string): Promise<void> {
  const all = await getAllExpensesForSync();
  if (all.length === 0) return;
  const coll = expensesCollection(uid);
  const scope = await pushScope('expenses', coll, all, (e) => e.id, (e) => e.updated_at, (e) => e.dirty);
  // Sent now, or older than what the cloud holds: either way no longer unsent.
  const unsent: typeof all = [];
  let batch = writeBatch(db);
  let ops = 0;
  const commit = async () => {
    if (ops === 0) return;
    await batch.commit();
    batch = writeBatch(db);
    ops = 0;
  };
  for (const e of scope.rows) {
    if (e.dirty) unsent.push(e);
    const localUpdatedAt = parseSyncStamp(e.updated_at);
    const cloudData = scope.cloud.get(e.id);
    if (cloudData) {
      const cloudUpdatedAt = cloudData.updated_at instanceof Timestamp ? cloudData.updated_at.toDate() : new Date(0);
      if (cloudUpdatedAt >= localUpdatedAt) continue;
    }
    const { local_id: _l, followed: _f, dirty: _d, id, updated_at: _u, ...rest } = e;
    batch.set(doc(coll, id), { ...rest, updated_at: Timestamp.fromDate(localUpdatedAt), synced_at: serverTimestamp() });
    ops++;
    if (ops >= BATCH_LIMIT) await commit();
  }
  await commit();
  for (const e of unsent) await clearExpenseDirty(e.id, e.updated_at);
  await scope.done();
}

export async function pullExpensesFromCloud(uid: string): Promise<void> {
  const changed = await changedDocs('expenses', expensesCollection(uid));
  for (const docSnap of changed.docs) {
    const e = expenseFromDoc(docSnap.id, docSnap.data());
    if (e && e.journey_id) await upsertExpenseFromCloud(e);
  }
  await changed.done();
}

// ─── Bidirectional Sync ───

/**
 * One step after the other, whatever became of the one before, and the first
 * error at the end. Without a connection every step would fail the same way,
 * so the rest is left for the next sync, and there is nothing to report.
 */
async function runSteps(steps: [string, () => Promise<void>][]): Promise<unknown> {
  let first: unknown = null;
  for (const [name, run] of steps) {
    try {
      await run();
    } catch (err) {
      first ??= err;
      if (isOffline(err)) break;
      reportError(err, `sync:${name}`);
    }
  }
  return first;
}

/**
 * Trips, visas and journeys, both directions. Pull first so cloud data is
 * never overwritten by an empty or stale local database, which is exactly
 * the state right after a reinstall.
 */
export async function syncAll(uid: string): Promise<void> {
  // Each collection stands on its own: one that fails used to abort the
  // rest, so a single bad write meant journeys, documents and the profile
  // never went anywhere and the phone kept saying it had never synced.
  // Failures are still failures (the caller shows the error and the
  // last-synced stamp does not move), but the other collections get their
  // turn, and the report names the step that broke.
  const steps: [string, () => Promise<void>][] = [
    ['trips:pull', () => pullTripsFromCloud(uid)],
    ['trips:push', () => pushTripsToCloud(uid)],
    ['visas:pull', () => pullVisasFromCloud(uid)],
    ['visas:push', () => pushVisasToCloud(uid)],
    ['profile:pull', () => pullProfileFromCloud(uid)],
    ['journeys:pull', () => pullJourneysFromCloud(uid)],
    ['members:pull', () => pullMembersFromCloud(uid)],
    ['journeys:push', () => pushJourneysToCloud(uid)],
    ['shared:pull', () => pullSharedJourneysFromCloud(uid)],
    ['shared:push', () => pushSharedEdits(uid)],
    ['accommodations:pull', () => pullAccommodationsFromCloud(uid)],
    ['accommodations:push', () => pushAccommodationsToCloud(uid)],
    ['activities:pull', () => pullActivitiesFromCloud(uid)],
    ['activities:push', () => pushActivitiesToCloud(uid)],
    ['expenses:pull', () => pullExpensesFromCloud(uid)],
    ['expenses:push', () => pushExpensesToCloud(uid)],
    ['documents:restore', () => restoreStashedDocuments(uid)],
    ['documents:pull', () => pullDocumentsFromCloud(uid)],
    ['documents:push', () => pushDocumentsToCloud(uid)],
    ['profile:push', () => pushProfileToCloud(uid)],
    ['documents:forget', forgetDocumentsOfDeletedTrips],
    ['tombstones:purge', async () => { await purgeSyncedTombstones(); }],
  ];

  const first = await runSteps(steps);
  // Open screens re-read what the pulls wrote, even when a later step failed.
  cloudChanged();
  if (first !== null) throw first;

  await setLastSyncTime(uid);
}

/**
 * A trip deleted on another phone, or by its owner, takes the scans on this
 * one along: nothing in the app leads to them any more.
 */
async function forgetDocumentsOfDeletedTrips(): Promise<void> {
  for (const fileName of await forgetDocumentsOfDeletedJourneys()) {
    try {
      removeDocumentFile(fileName);
    } catch (err) {
      reportError(err, 'sync:document-file');
    }
  }
}

/**
 * Only what this phone changed, pushed. Run a moment after a local edit
 * (see `syncTrigger`), so a stop moved here reaches the friends following
 * the trip, and the agent, without waiting for the next app start. Plans
 * and accommodation only: the timeline has its own rhythm.
 */
export async function pushPlans(uid: string): Promise<void> {
  // Each on its own, as in syncAll: a friend's trip that fails must not keep
  // this account's own changes on the phone.
  const first = await runSteps([
    // The face goes onto the trips with the journeys: not an old one, when
    // it was changed on another phone while this one was open.
    ['profile:pull', () => pullProfileFromCloud(uid)],
    ['journeys:push', () => pushJourneysToCloud(uid)],
    ['shared:push', () => pushSharedEdits(uid)],
    ['accommodations:push', () => pushAccommodationsToCloud(uid)],
    ['activities:push', () => pushActivitiesToCloud(uid)],
    ['expenses:push', () => pushExpensesToCloud(uid)],
    ['documents:push', () => pushDocumentsToCloud(uid)],
  ]);
  if (first !== null) throw first;
}

// ─── Realtime Listener ───

let activeUnsubscribe: Unsubscribe | null = null;

/** Screens showing a wallet register here to re-read when a shared document lands. */
const documentListeners = new Set<() => void>();
export function onDocumentsChanged(fn: () => void): () => void {
  documentListeners.add(fn);
  return () => { documentListeners.delete(fn); };
}
function notifyDocumentsChanged(): void {
  documentListeners.forEach((fn) => fn());
}

export function startRealtimeSync(uid: string): Unsubscribe {
  stopRealtimeSync();

  let stopped = false;
  const later: Unsubscribe[] = [];
  // Every snapshot is applied to SQLite one after the other, in the order
  // they arrived, across all listeners. The callbacks are async and were
  // run side by side: an older version of a journey could finish after a
  // newer one and bring back a stop that had been deleted. Snapshots still
  // waiting when the listeners stop are dropped, so nothing of a previous
  // account lands after the local data was handed to the next one.
  let queue: Promise<void> = Promise.resolve();
  const inOrder = (name: string, apply: (snapshot: QuerySnapshot) => Promise<void>) => (snapshot: QuerySnapshot) => {
    queue = queue
      .then(() => (stopped ? undefined : apply(snapshot)))
      .catch((err) => reportError(err, `sync:${name}-realtime`));
  };
  // Trips, journeys and plans are listened to from the pull cursor on, not
  // from the beginning: the first snapshot of a whole-collection listener is
  // the whole collection, read and applied again right after the pull did
  // the same. The query needs the cursor from SQLite, so these start a
  // moment later than the others.
  const listenFrom = (
    name: SyncedCollection,
    coll: CollectionReference,
    onChange: (snapshot: QuerySnapshot) => Promise<void>,
  ) => {
    listenQuery(name, coll)
      .then((q) => {
        if (stopped) return;
        later.push(onSnapshot(q, inOrder(name, onChange), (err) => reportError(err, `sync:${name}-listen`)));
      })
      .catch((err) => reportError(err, `sync:${name}-listen`));
  };

  // Journeys: what an agent or another device writes shows up without a
  // restart. Documents of the same journey edited here in the meantime keep
  // winning through the updated_at comparison in the upsert.
  listenFrom('journeys', journeysCollection(uid), async (snapshot) => {
    for (const change of snapshot.docChanges()) {
      if (change.type === 'added' || change.type === 'modified') {
        try {
          await upsertJourneyFromCloud(journeyFromDoc(change.doc.id, change.doc.data()));
        } catch (err) {
          reportError(err, 'sync:journeys-realtime');
        }
      }
    }
    if (snapshot.docChanges().length > 0) cloudChanged();
  });

  // Accommodation plans: the agent's research lands on the phone while the
  // trip is open, same as its stops.
  listenFrom('accommodations', accommodationsCollection(uid), async (snapshot) => {
    for (const change of snapshot.docChanges()) {
      if (change.type === 'added' || change.type === 'modified') {
        try {
          const plan = accommodationFromDoc(change.doc.id, change.doc.data());
          if (!plan.deleted && (!plan.check_in || !plan.check_out || !plan.journey_id)) continue;
          await upsertAccommodationFromCloud(plan);
        } catch (err) {
          reportError(err, 'sync:accommodations-realtime');
        }
      }
    }
    if (snapshot.docChanges().length > 0) cloudChanged();
  });

  // Activities: what the agent adds shows up while the trip is open.
  listenFrom('activities', activitiesCollection(uid), async (snapshot) => {
    for (const change of snapshot.docChanges()) {
      if (change.type === 'added' || change.type === 'modified') {
        try {
          const a = activityFromDoc(change.doc.id, change.doc.data());
          if (a && a.journey_id) await upsertActivityFromCloud(a);
        } catch (err) {
          reportError(err, 'sync:activities-realtime');
        }
      }
    }
    if (snapshot.docChanges().length > 0) cloudChanged();
  });

  // Expenses: a friend's dinner, or the agent's entry, lands while the page is open.
  listenFrom('expenses', expensesCollection(uid), async (snapshot) => {
    for (const change of snapshot.docChanges()) {
      if (change.type === 'added' || change.type === 'modified') {
        try {
          const e = expenseFromDoc(change.doc.id, change.doc.data());
          if (e && e.journey_id) await upsertExpenseFromCloud(e);
        } catch (err) {
          reportError(err, 'sync:expenses-realtime');
        }
      }
    }
    if (snapshot.docChanges().length > 0) cloudChanged();
  });

  // Documents of shared trips: one listener per trip, brought in line with
  // the trips by the two listeners below, which hear of one that is shared,
  // joined or left. `notifyDocumentsChanged` wakes the open wallet.
  const documents = watchDocuments(uid, notifyDocumentsChanged);
  queue = queue.then(() => documents.update()).catch((err) => reportError(err, 'sync:documents-watch'));

  // Trips followed: a friend's edit shows up here; a trip no longer shared
  // with us leaves the query and is tombstoned.
  const unsubscribeFollowed = onSnapshot(query(sharedJourneysCollection(), where('member_uids', 'array-contains', uid)), inOrder('followed', async (snapshot) => {
    for (const change of snapshot.docChanges()) {
      try {
        if (change.type === 'removed') {
          // Only the server can say that a trip is gone; an answer from the
          // cache is checked by asking for the whole list.
          if (snapshot.metadata.fromCache) await pullSharedJourneysFromCloud(uid);
          else await forgetFollowed(change.doc.id, uid);
        } else {
          await takeFollowedJourney(change.doc.id, change.doc.data(), uid);
        }
      } catch (err) {
        reportError(err, 'sync:followed-realtime');
      }
    }
    if (snapshot.docChanges().length > 0) {
      cloudChanged();
      await documents.update();
    }
  }), (err) => reportError(err, 'sync:followed-listen'));

  // Trips shared: a friend joining becomes a traveller within seconds. A
  // mirror that disappeared means sharing was stopped, from here or through
  // account deletion.
  const onTrip = new Map<string, string>();
  const unsubscribeShared = onSnapshot(query(sharedJourneysCollection(), where('owner_uid', '==', uid)), inOrder('shared', async (snapshot) => {
    for (const change of snapshot.docChanges()) {
      try {
        if (change.type === 'removed') {
          if (!snapshot.metadata.fromCache) {
            await clearJourneyShareCodeBySyncId(change.doc.id);
          }
        } else {
          const members = membersOf(change.doc.data());
          await syncJourneyMembers(change.doc.id, members, uid);
          // Somebody new: the documents kept for them here can go out now.
          const uids = members.map((m) => m.uid).sort().join();
          if ((onTrip.get(change.doc.id) ?? uids) !== uids) localChanged();
          onTrip.set(change.doc.id, uids);
          const code = change.doc.get('invite_code');
          if (typeof code === 'string') await updateJourneyShareCodeBySyncId(change.doc.id, code);
        }
      } catch (err) {
        reportError(err, 'sync:shared-realtime');
      }
    }
    if (snapshot.docChanges().length > 0) {
      cloudChanged();
      await documents.update();
    }
  }), (err) => reportError(err, 'sync:shared-listen'));

  // Loaded once, on the first snapshot, and kept in step: that first
  // snapshot is the whole collection again, right after the pull read it.
  let tripStamps: Map<string, string | null> | null = null;
  listenFrom('trips', tripsCollection(uid), async (snapshot) => {
    if (!tripStamps) tripStamps = await getTripSyncStamps();
    for (const change of snapshot.docChanges()) {
      if (change.type === 'added' || change.type === 'modified') {
        const trip = tripFromDoc(change.doc.id, change.doc.data());
        if (!tripBringsNews(tripStamps, trip.sync_id, trip.updated_at, trip.deleted)) continue;

        // One broken document must not cost the rest of the snapshot.
        try {
          await upsertTripFromCloud(trip);
          rememberTripStamp(tripStamps, trip.sync_id, trip.updated_at, trip.deleted);
        } catch (err) {
          reportError(err, 'sync:trips-realtime');
        }
      }
    }
    if (snapshot.docChanges().length > 0) cloudChanged();
  });

  const unsubscribe: Unsubscribe = () => {
    stopped = true;
    later.forEach((u) => u());
    unsubscribeFollowed();
    unsubscribeShared();
    documents.stop();
  };
  activeUnsubscribe = unsubscribe;
  return unsubscribe;
}

export function stopRealtimeSync(): void {
  if (activeUnsubscribe) {
    activeUnsubscribe();
    activeUnsubscribe = null;
  }
}

// ─── Wipe travel data (trips), local + cloud. Plans are preserved. ───

/**
 * Clear every trip, here and on every device of the account.
 *
 * Trips become tombstones that the push carries to the cloud and the other
 * devices pull. Deleting the cloud documents instead left a second phone
 * holding the rows with nothing to tell it they were gone, so its next push
 * put all of them back.
 *
 * The pull comes first so a trip another device added in the meantime is
 * cleared too; without a connection nothing is cleared and the caller shows
 * the error. A push that fails later is not an error: the tombstones are
 * local and go out with the next sync.
 */
export async function clearAllTravelData(uid: string | null): Promise<void> {
  stopRealtimeSync();

  if (uid) await pullTripsFromCloud(uid);
  await markAllTripsDeleted();

  if (uid) {
    try {
      await pushTripsToCloud(uid);
    } catch (err) {
      reportError(err, 'sync:clear-travel-data');
    }
  }

  // Documents set aside for this account (lib/documentStash.ts): those of its
  // planned trips are put back, as the trips stay; the rest goes.
  if (uid) {
    try {
      await restoreStashedDocuments(uid);
    } catch (err) {
      reportError(err, 'sync:clear-travel-data');
    }
    forgetStashedDocuments(uid);
  }

  await clearBadgeProgress();
  cloudChanged();
}
