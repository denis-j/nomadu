import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import { Timestamp, collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, onSnapshot, query, setDoc, where, type DocumentData, type QuerySnapshot, type Unsubscribe } from 'firebase/firestore';
import { getDownloadURL, getMetadata, ref, uploadBytes } from 'firebase/storage';
import { db, storage } from './firebase';
import {
  deleteJourneyDocument,
  getAllJourneysForSync,
  getJourneyBySyncId,
  getJourneyDocumentBySyncId,
  getJourneyDocuments,
  getJourneyTravellers,
  setJourneyDocumentCloudPath,
  setJourneyDocumentFormerTraveller,
  upsertJourneyDocumentFromCloud,
  type JourneyDocument,
  type JourneyForSync,
  type JourneyTraveller,
} from './database';
import { documentUri, documentsDirectory, removeDocumentFile } from './documents';
import { reportError } from './monitoring';
import { parseSyncStamp } from './syncTime';

/**
 * Documents of a shared trip, between the phones of the people on it.
 *
 * Documents are local by design (lib/documents.ts); a shared trip is the
 * one place they leave the phone, and only as far as they must: a document
 * for everyone goes to everyone, a document for one friend goes to that
 * friend and the owner, and a document for the owner or for a name typed
 * into the wallet stays where it is, nobody else could see it anyway.
 *
 * The file goes to Storage at `shared/{journey}/{document}`, its record to
 * `shared_journeys/{journey}/documents/{document}`: title, kind, whose it
 * is (`traveller_uid`, null for everyone), who uploaded it. The rules on
 * both check the same thing the pull checks: owner sees all, a member sees
 * theirs and everyone's. Deleting is deleting: the file, then the record,
 * and the other phones drop their copy.
 */

const MAX_BYTES = 20 * 1024 * 1024;

/** By its code: `instanceof FirestoreError` is never true, the SDK resets the prototype of its errors. */
function codeOf(err: unknown): unknown {
  return (err as { code?: unknown } | null)?.code;
}

function recordsOf(journeySyncId: string) {
  return collection(db, 'shared_journeys', journeySyncId, 'documents');
}

/**
 * Where a document's file lives: under the trip, under the trip owner, and
 * then either in `all` or in the folder of the one person it is for. The
 * storage rules read the audience straight off the path (see storage.rules),
 * because they cannot ask Firestore about it.
 */
function cloudPathFor(
  journeySyncId: string,
  ownerUid: string,
  audience: string | null,
  docSyncId: string,
  fileName: string,
): string {
  const dot = fileName.lastIndexOf('.');
  const ext = dot >= 0 ? fileName.slice(dot) : '';
  const where = audience === null ? 'all' : `u/${audience}`;
  return `shared/${journeySyncId}/${ownerUid}/${where}/${docSyncId}${ext}`;
}

/**
 * Records deleted here that the cloud may not know about yet. Firestore only
 * holds a queued write in memory, so a delete made offline was lost when the
 * app closed, and the next pull brought the document back. Kept until the
 * delete is confirmed; the push retries them, the pull does not take them.
 */
const PENDING_DELETES_KEY = 'documents:pending-deletes';

interface PendingDelete {
  journey: string;
  doc: string;
}

let pendingDeletes: PendingDelete[] | null = null;
/** Deleted here and in the cloud since the app started: a list read before that still names them. */
const deletedHere = new Set<string>();
/** On their way up right now. Deleted meanwhile, the push deletes the record once it is written. */
const sending = new Set<string>();
// One read-modify-write at a time, so two deletes in a row both stay.
let pendingQueue: Promise<unknown> = Promise.resolve();

async function readPendingDeletes(): Promise<PendingDelete[]> {
  if (pendingDeletes) return pendingDeletes;
  try {
    const raw = await AsyncStorage.getItem(PENDING_DELETES_KEY);
    pendingDeletes = raw ? (JSON.parse(raw) as PendingDelete[]) : [];
  } catch {
    pendingDeletes = [];
  }
  return pendingDeletes;
}

/** Another account takes over the phone: its deletes are not ours to send. */
export async function forgetPendingDeletes(): Promise<void> {
  await pendingQueue;
  pendingDeletes = [];
  deletedHere.clear();
  await AsyncStorage.removeItem(PENDING_DELETES_KEY);
}

function changePendingDeletes(change: (list: PendingDelete[]) => PendingDelete[]): Promise<void> {
  const run = pendingQueue.then(async () => {
    pendingDeletes = change(await readPendingDeletes());
    await AsyncStorage.setItem(PENDING_DELETES_KEY, JSON.stringify(pendingDeletes));
  });
  pendingQueue = run.catch(() => {});
  return run;
}

/** The record deleted in the cloud; once confirmed, or when it never can be, it is forgotten. */
async function deleteRecord(p: PendingDelete): Promise<void> {
  if (sending.has(p.doc)) return;
  try {
    await deleteDoc(doc(recordsOf(p.journey), p.doc));
    deletedHere.add(p.doc);
  } catch (err) {
    // Not ours to delete (another account on this phone now): trying again will not help.
    if (codeOf(err) !== 'permission-denied') throw err;
  }
  await changePendingDeletes((list) => list.filter((x) => x.doc !== p.doc));
}

/** Not awaited: offline the write waits for the network, and the push with it. */
async function retryPendingDeletes(): Promise<void> {
  for (const p of await readPendingDeletes()) {
    deleteRecord(p).catch((err) => reportError(err, 'documents:delete-record'));
  }
}

async function isPendingDelete(id: string): Promise<boolean> {
  return deletedHere.has(id) || (await readPendingDeletes()).some((x) => x.doc === id);
}

/** Deleted here, or gone with its trip: the push works from a list it read earlier. */
async function isGone(id: string): Promise<boolean> {
  return (await isPendingDelete(id)) || !(await getJourneyDocumentBySyncId(id));
}

interface Party {
  journey: JourneyForSync;
  /** Followed here (a member) or shared from here (the owner). */
  member: boolean;
  travellers: JourneyTraveller[];
}

/** Every trip whose documents leave this phone or arrive on it. */
async function parties(): Promise<Party[]> {
  const journeys = (await getAllJourneysForSync()).filter((j) => !j.deleted && (j.share_code || j.shared_owner_uid));
  const out: Party[] = [];
  for (const journey of journeys) {
    out.push({ journey, member: !!journey.shared_owner_uid, travellers: await getJourneyTravellers(journey.id) });
  }
  return out;
}

/** The account a document is for, or null for everyone; undefined when it may not leave the phone. */
function audienceOf(d: JourneyDocument, party: Party, uid: string): string | null | undefined {
  if (d.former_traveller) return undefined;
  if (d.traveller_id === null) return null;
  const t = party.travellers.find((x) => x.id === d.traveller_id);
  if (!t?.uid) return undefined;
  if (party.member) return t.uid === uid ? uid : undefined;
  return t.uid === uid ? undefined : t.uid;
}

/** Added here to a followed trip, meant for others too, and not in the cloud yet. */
export async function hasUnsentDocuments(journey: JourneyForSync, uid: string): Promise<boolean> {
  const party: Party = { journey, member: !!journey.shared_owner_uid, travellers: await getJourneyTravellers(journey.id) };
  return (await getJourneyDocuments(journey.id)).some(
    (d) => !d.cloud_path && (!d.uploader_uid || d.uploader_uid === uid) && audienceOf(d, party, uid) !== undefined,
  );
}

/** Push what may leave: new files uploaded, records of changed ones rewritten. `only` limits it to one trip. */
export async function pushDocumentsToCloud(uid: string, only?: string): Promise<void> {
  await retryPendingDeletes();
  for (const party of await parties()) {
    if (only && party.journey.sync_id !== only) continue;
    const records = new Map<string, DocumentData>();
    try {
      // Members may only list what is theirs; the owner sees the lot.
      const snaps = party.member
        ? await Promise.all([
            getDocsFromServer(query(recordsOf(party.journey.sync_id), where('traveller_uid', '==', uid))),
            getDocsFromServer(query(recordsOf(party.journey.sync_id), where('traveller_uid', '==', null))),
          ])
        : [await getDocsFromServer(recordsOf(party.journey.sync_id))];
      for (const snap of snaps) snap.forEach((d) => records.set(d.id, d.data()));
    } catch (err) {
      // No connection: for the caller, which tries the whole sync again later.
      if (codeOf(err) === 'unavailable') throw err;
      reportError(err, 'documents:push-list');
      continue;
    }
    // The owner of the trip: this phone on its own trip, the friend on a
    // followed one. It is part of every path the rules check.
    const ownerUid = party.journey.shared_owner_uid ?? uid;
    for (const d of await getJourneyDocuments(party.journey.id)) {
      if (!d.sync_id) continue;
      const record = records.get(d.sync_id);
      // In the cloud without this phone knowing: put back from the stash, or
      // the app closed between the record and this note of it.
      if (!d.cloud_path && typeof record?.path === 'string') {
        d.cloud_path = record.path;
        await setJourneyDocumentCloudPath(d.id, d.cloud_path);
      }
      // Not ours to rewrite: a document that came from someone else.
      if (d.uploader_uid && d.uploader_uid !== uid) continue;
      const audience = audienceOf(d, party, uid);
      // Their person is off the trip: a record stays theirs, for when they are back.
      if (d.former_traveller) continue;
      if (audience === undefined) {
        // No longer for anyone else (given to yourself, or to a name without
        // an account): the cloud copy goes, where it used to stay visible to
        // whoever it had been for. The function deletes the file.
        if (record && (record.uploader_uid ?? uid) === uid) {
          try {
            await deleteDoc(doc(recordsOf(party.journey.sync_id), d.sync_id));
            await setJourneyDocumentCloudPath(d.id, null);
          } catch (err) {
            reportError(err, 'documents:unshare');
          }
        }
        continue;
      }
      // Where the file has to be for its current audience. A document moved
      // to someone else lives in their folder now; left in the old one, the
      // new person was refused and the old one kept access.
      const wanted = cloudPathFor(party.journey.sync_id, ownerUid, audience, d.sync_id, d.file_name);
      const localStamp = d.updated_at ? parseSyncStamp(d.updated_at) : new Date(0);
      if (record && record.updated_at instanceof Timestamp && record.updated_at.toDate() >= localStamp) continue;
      // Another push has it in hand.
      if (sending.has(d.sync_id)) continue;
      sending.add(d.sync_id);
      try {
        if (await isGone(d.sync_id)) continue;
        // The file may already be up there: a record with a path means the
        // upload happened, on this phone or another. Uploading again is an
        // overwrite, which the storage rules refuse, and the attempt was
        // repeated on every sync.
        let cloudPath = d.cloud_path === wanted ? d.cloud_path : null;
        if (!cloudPath && record?.path === wanted) {
          cloudPath = record.path;
          await setJourneyDocumentCloudPath(d.id, cloudPath);
        }
        if (!cloudPath) {
          const file = new File(documentUri(d.file_name));
          if (!file.exists) continue;
          if ((file.size ?? 0) > MAX_BYTES) continue;
          cloudPath = wanted;
          // An earlier attempt may have uploaded the file and then failed on
          // the record: the file is there, only the record is missing.
          const target = ref(storage, cloudPath);
          const uploaded = await getMetadata(target).then(() => true, () => false);
          if (!uploaded) {
            const blob = await (await fetch(file.uri)).blob();
            await uploadBytes(target, blob, { contentType: d.mime ?? undefined });
          }
        }
        // Without its record nobody finds the file, and it goes with the trip's.
        if (await isGone(d.sync_id)) continue;
        await setDoc(doc(recordsOf(party.journey.sync_id), d.sync_id), {
          title: d.title,
          kind: d.kind,
          mime: d.mime,
          file_name: d.file_name,
          traveller_uid: audience,
          uploader_uid: uid,
          path: cloudPath,
          updated_at: Timestamp.fromDate(localStamp.getTime() > 0 ? localStamp : new Date()),
        });
        // Only now, with the record written. The pull reads "a cloud path
        // but no record" as "deleted on another phone" and drops the row and
        // its file; set right after the upload, a record write that failed
        // (no signal, the app closed during a large scan) cost the owner the
        // document on the next sync.
        if (d.cloud_path !== cloudPath) await setJourneyDocumentCloudPath(d.id, cloudPath);
      } catch (err) {
        reportError(err, 'documents:push');
      } finally {
        sending.delete(d.sync_id);
        // Deleted meanwhile: now the record can go. Not awaited, like the retries.
        if (await isPendingDelete(d.sync_id)) {
          deleteRecord({ journey: party.journey.sync_id, doc: d.sync_id }).catch((err) => reportError(err, 'documents:delete-record'));
        }
      }
    }
  }
}

/** One cloud record into the wallet: the file fetched once, the row kept in step. */
const SAFE_ID = /^[A-Za-z0-9_-]+$/;

/**
 * The record's file path, if it is where a document of this trip belongs:
 * this trip, its owner, a folder for everyone or for one account, the
 * record's own id and a plain extension. Returns the extension to name the
 * local copy with. Records are written by other phones, and a path pointing
 * into another trip, or an extension with a slash in it, used to be followed
 * as given, the latter writing outside the documents folder.
 */
export function checkedDocumentPath(path: string, journeyId: string, ownerUid: string, docId: string): { ext: string } | null {
  if (![journeyId, ownerUid, docId].every((part) => SAFE_ID.test(part))) return null;
  const m = new RegExp(`^shared/${journeyId}/${ownerUid}/(?:all|u/[A-Za-z0-9]+)/${docId}(\\.[a-z0-9]{1,5})?$`).exec(path);
  return m ? { ext: m[1] ?? '' } : null;
}

async function takeRecord(party: Party, id: string, x: DocumentData, uid: string): Promise<void> {
  // Deleted here, the cloud not told yet: not a new document.
  if (await isPendingDelete(id)) return;
  const existing = await getJourneyDocumentBySyncId(id);
  const travellerUid = typeof x.traveller_uid === 'string' ? x.traveller_uid : null;
  const traveller = travellerUid ? party.travellers.find((t) => t.uid === travellerUid) ?? null : null;
  // A friend we cannot place yet (their traveller row is still on its way): next time.
  if (travellerUid && !traveller) {
    // Or one who is off the trip: earlier versions left theirs without a sign of it.
    if (existing && existing.traveller_id === null && !existing.former_traveller) await setJourneyDocumentFormerTraveller(existing.id, travellerUid);
    return;
  }
  const path = String(x.path ?? '');
  const checked = checkedDocumentPath(path, party.journey.sync_id, party.journey.shared_owner_uid ?? uid, id);
  if (!checked) {
    reportError(new Error('Shared document with an unexpected path'), 'documents:path');
    return;
  }
  const updatedAt = x.updated_at instanceof Timestamp ? x.updated_at.toDate().toISOString() : new Date().toISOString();
  let fileName = existing?.file_name;
  if (!fileName) {
    fileName = `${id}${checked.ext}`;
    const url = await getDownloadURL(ref(storage, path));
    await File.downloadFileAsync(url, new File(documentsDirectory(), fileName), { idempotent: true });
  }
  await upsertJourneyDocumentFromCloud({
    sync_id: id,
    journey_id: party.journey.id,
    traveller_id: traveller?.id ?? null,
    kind: String(x.kind ?? 'other'),
    title: String(x.title ?? 'Document'),
    file_name: fileName,
    mime: typeof x.mime === 'string' ? x.mime : null,
    cloud_path: path,
    uploader_uid: typeof x.uploader_uid === 'string' ? x.uploader_uid : null,
    updated_at: updatedAt,
  });
}

/**
 * Is the trip still shared? Stopping deletes its records too, and the
 * owner's phone, still listening, took that as someone removing the
 * documents one by one. The records go first, so the server marks the trip
 * (`stopping`, functions/src/share.ts) before it touches them.
 */
async function stillShared(journeySyncId: string): Promise<boolean> {
  try {
    const trip = (await getDocFromServer(doc(db, 'shared_journeys', journeySyncId))).data();
    return !!trip && trip.stopping !== true;
  } catch (err) {
    if (codeOf(err) === 'permission-denied') return false;
    throw err;
  }
}

/** A record that is gone: so is our copy, if it came from the cloud. */
async function dropRecord(id: string): Promise<void> {
  const existing = await getJourneyDocumentBySyncId(id);
  if (!existing || !existing.cloud_path) return;
  await deleteJourneyDocument(existing.id);
  try {
    removeDocumentFile(existing.file_name);
  } catch {}
}

export async function pullDocumentsFromCloud(uid: string): Promise<void> {
  for (const party of await parties()) {
    try {
      // Before the list: a document whose upload finishes while it is read
      // has a cloud path and is not on it, which is not "removed".
      const before = await getJourneyDocuments(party.journey.id);
      // From the server: offline, `getDocs` answers with an empty list from
      // the cache, and every shared document would be dropped, file included.
      const snaps = party.member
        ? await Promise.all([
            getDocsFromServer(query(recordsOf(party.journey.sync_id), where('traveller_uid', '==', uid))),
            getDocsFromServer(query(recordsOf(party.journey.sync_id), where('traveller_uid', '==', null))),
          ])
        : [await getDocsFromServer(recordsOf(party.journey.sync_id))];
      const seen = new Set<string>();
      for (const snap of snaps) {
        for (const d of snap.docs) {
          seen.add(d.id);
          await takeRecord(party, d.id, d.data(), uid);
        }
      }
      // Ours that are no longer there: removed on another phone.
      const gone = before.filter((d) => d.sync_id && d.cloud_path && !seen.has(d.sync_id) && audienceOf(d, party, uid) !== undefined);
      if (gone.length === 0 || (!party.member && !(await stillShared(party.journey.sync_id)))) continue;
      for (const d of gone) await dropRecord(d.sync_id!);
    } catch (err) {
      if (codeOf(err) === 'unavailable') throw err;
      reportError(err, 'documents:pull');
    }
  }
}

/**
 * Live: a document a friend adds shows up while the wallet is open. One
 * listener per shared trip and audience; `refresh` is called whenever a
 * record lands or goes, so the screen can re-read. `update` is called when
 * trips may have been shared, joined or left: it listens to the new ones,
 * whose first snapshot brings what is there already, and lets go of the rest.
 */
export function watchDocuments(uid: string, refresh: () => void): { update: () => Promise<void>; stop: Unsubscribe } {
  let stopped = false;
  // By row id: a trip that was left and joined again is a new row.
  const watched = new Map<number, Unsubscribe>();
  const unwatch = (id: number) => {
    watched.get(id)?.();
    watched.delete(id);
  };
  const watch = (party: Party) => {
    const { id, sync_id } = party.journey;
    const queries = party.member
      ? [query(recordsOf(sync_id), where('traveller_uid', '==', uid)), query(recordsOf(sync_id), where('traveller_uid', '==', null))]
      : [query(recordsOf(sync_id))];
    // One snapshot after the other: a record removed while its file is still
    // being fetched must not be put in place afterwards.
    let queue: Promise<void> = Promise.resolve();
    const apply = async (snapshot: QuerySnapshot) => {
      for (const change of snapshot.docChanges()) {
        if (!watched.has(id)) return;
        try {
          if (change.type === 'removed') {
            // An answer from the cache is no proof; the next pull settles it.
            if (!snapshot.metadata.fromCache && (party.member || (await stillShared(sync_id)))) await dropRecord(change.doc.id);
          } else {
            // Read now: friends join while this listens.
            const travellers = await getJourneyTravellers(id);
            await takeRecord({ ...party, travellers }, change.doc.id, change.doc.data(), uid);
          }
        } catch (err) {
          reportError(err, 'documents:realtime');
        }
      }
      if (snapshot.docChanges().length) refresh();
    };
    const subs = queries.map((q) => onSnapshot(q, (snapshot) => {
      queue = queue.then(() => apply(snapshot));
    }, (err) => {
      // Over for good after an error; the next update may start it again.
      unwatch(id);
      reportError(err, 'documents:listen');
    }));
    watched.set(id, () => subs.forEach((u) => u()));
  };
  return {
    update: async () => {
      const shared = await parties();
      if (stopped) return;
      for (const id of [...watched.keys()]) if (!shared.some((p) => p.journey.id === id)) unwatch(id);
      for (const party of shared) if (!watched.has(party.journey.id)) watch(party);
    },
    stop: () => {
      stopped = true;
      [...watched.keys()].forEach(unwatch);
    },
  };
}

/**
 * Delete on this phone and, if it was shared, in the cloud. Only the record
 * is deleted from here: clients may not delete files (storage.rules), the
 * `sharedDocumentFiles` function removes the file once the record is gone.
 *
 * Returns once the phone is done. The cloud part runs on its own: offline,
 * Firestore holds the write until it is back and the promise did not settle
 * until then, so the screen hung. Remembered first, so a closed app or a
 * failed write is retried by the next push.
 */
export async function deleteDocumentEverywhere(d: JourneyDocument, journeySyncId: string | null): Promise<void> {
  // On a shared trip also without a cloud path: its upload may be running.
  const trip = journeySyncId ? await getJourneyBySyncId(journeySyncId) : null;
  if (d.sync_id && journeySyncId && (d.cloud_path || trip?.share_code || trip?.shared_owner_uid)) {
    const pending = { journey: journeySyncId, doc: d.sync_id };
    try {
      await changePendingDeletes((list) => [...list.filter((x) => x.doc !== pending.doc), pending]);
    } catch (err) {
      reportError(err, 'documents:delete-pending');
    }
    deleteRecord(pending).catch((err) => reportError(err, 'documents:delete-record'));
  }
  await deleteJourneyDocument(d.id);
  removeDocumentFile(d.file_name);
}
