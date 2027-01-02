import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import { Timestamp, collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, onSnapshot, query, runTransaction, setDoc, where, type DocumentData, type DocumentReference, type QuerySnapshot, type Unsubscribe } from 'firebase/firestore';
import { getDownloadURL, getMetadata, ref, uploadBytes } from 'firebase/storage';
import { db, storage } from './firebase';
import {
  deleteJourneyDocument,
  getAllJourneysForSync,
  getJourneyBySyncId,
  getJourneyDocumentBySyncId,
  getJourneyDocuments,
  getJourneyTravellers,
  insertJourneyDocumentFromCloud,
  setJourneyDocumentCloudPath,
  setJourneyDocumentFormerTraveller,
  setJourneyDocumentSent,
  updateJourneyDocumentFromCloud,
  type CloudDocument,
  type JourneyDocument,
  type JourneyForSync,
  type JourneyTraveller,
} from './database';
import { documentUri, documentsDirectory, isImageMime, isPdfMime, mimeOf, removeDocumentFile, tooLargeToShare } from './documents';
import { reportError } from './monitoring';
import { editStamp, parseSyncStamp } from './syncTime';
import { localChanged } from './syncTrigger';
import { mergeDocument, type DocumentFacts } from './tripMerge';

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

/** By its code: `instanceof FirestoreError` is never true, the SDK resets the prototype of its errors. */
function codeOf(err: unknown): unknown {
  return (err as { code?: unknown } | null)?.code;
}

/** A record as a row remembers it (`base`): what an edit made here started from. */
interface DocumentBase extends DocumentFacts {
  at: string;
}

/** When the record was last changed; null when it does not say. */
function stampOf(x: DocumentData): string | null {
  return x.updated_at instanceof Timestamp ? x.updated_at.toDate().toISOString() : null;
}

function factsOf(x: DocumentData): DocumentBase {
  return {
    title: String(x.title ?? 'Document'),
    kind: String(x.kind ?? 'other'),
    traveller_uid: typeof x.traveller_uid === 'string' ? x.traveller_uid : null,
    at: stampOf(x) ?? new Date().toISOString(),
  };
}

function baseOf(d: JourneyDocument): DocumentBase | null {
  return d.base ? (JSON.parse(d.base) as DocumentBase) : null;
}

const msOf = (stamp: string | null): number => (stamp ? parseSyncStamp(stamp).getTime() : 0);

/**
 * The record written, but only over the version in hand: one that was deleted
 * meanwhile must not come back, and what somebody else has just changed about
 * it is taken over here first. False when it has moved on.
 */
async function writeRecord(target: DocumentReference, seen: DocumentData | undefined, data: DocumentData): Promise<boolean> {
  if (!seen) {
    await setDoc(target, data);
    return true;
  }
  try {
    return await runTransaction(db, async (tx) => {
      const now = (await tx.get(target)).data();
      if (!now || stampOf(now) !== stampOf(seen)) return false;
      tx.update(target, data);
      return true;
    });
  } catch (err) {
    // What a member is told about a record that is gone.
    if (codeOf(err) === 'permission-denied') return false;
    throw err;
  }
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

/**
 * What became of a document since the push read its list: an upload takes
 * its time. Deleted here or gone with its trip, or edited, given to somebody
 * else above all, the version in hand must not go out any more.
 */
async function sinceRead(d: JourneyDocument): Promise<'same' | 'edited' | 'gone'> {
  const now = (await isPendingDelete(d.sync_id!)) ? null : await getJourneyDocumentBySyncId(d.sync_id!);
  if (!now) return 'gone';
  return now.updated_at === d.updated_at ? 'same' : 'edited';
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
    for (let d of await getJourneyDocuments(party.journey.id)) {
      if (!d.sync_id) continue;
      const record = records.get(d.sync_id);
      // Changed in the cloud since: what is new there first, so that it is not undone.
      const base = baseOf(d);
      if (record && base && base.at !== stampOf(record)) {
        await takeRecord(party, d.sync_id, record, uid);
        const merged = await getJourneyDocumentBySyncId(d.sync_id);
        if (!merged?.sync_id) continue;
        d = merged;
      }
      const target = doc(recordsOf(party.journey.sync_id), d.sync_id!);
      // In the cloud without this phone knowing: put back from the stash, or
      // the app closed between the record and this note of it.
      if (!d.cloud_path && typeof record?.path === 'string') {
        d.cloud_path = record.path;
        await setJourneyDocumentCloudPath(d.id, d.cloud_path);
      }
      const localStamp = d.updated_at ? parseSyncStamp(d.updated_at) : new Date(0);
      const sent = !!record && msOf(stampOf(record)) >= localStamp.getTime();
      // A document that came from someone else is not ours to rewrite, unless
      // the trip is: its owner may correct the name or the kind. Only these:
      // whose it is and where its file lies may have changed there since.
      // Without a record it is gone, or not shared any more, and stays so.
      if (d.uploader_uid && d.uploader_uid !== uid) {
        if (party.member || !record || sent || (await sinceRead(d)) !== 'same') continue;
        try {
          const written = await writeRecord(target, record, { title: d.title, kind: d.kind, updated_at: Timestamp.fromDate(localStamp) });
          if (written) await setJourneyDocumentSent(d.id, String(record.path), JSON.stringify({ ...factsOf(record), title: d.title, kind: d.kind, at: localStamp.toISOString() }));
          else localChanged();
        } catch (err) {
          if (codeOf(err) === 'unavailable') throw err;
          reportError(err, 'documents:push');
        }
        continue;
      }
      const audience = audienceOf(d, party, uid);
      // Their person is off the trip: a record stays theirs, for when they are back.
      if (d.former_traveller) continue;
      if (audience === undefined) {
        // No longer for anyone else (given to yourself, or to a name without
        // an account): the cloud copy goes, where it used to stay visible to
        // whoever it had been for. The function deletes the file.
        if (!record || (record.uploader_uid ?? uid) !== uid || (sent && !party.member)) continue;
        // Given back to them while this push was busy with another file.
        if ((await sinceRead(d)) !== 'same') {
          localChanged();
          continue;
        }
        try {
          if (party.member) {
            // First the note, then the record: our own listener hears of the
            // missing record at once, and a row with a cloud path would be
            // dropped as deleted elsewhere, its file with it. If the delete
            // fails, the next push finds the record and the path again.
            await setJourneyDocumentCloudPath(d.id, null);
            await deleteDoc(target);
          } else {
            // The owner's record stays, for the owner alone and without a
            // file: to their other phone a missing one means deleted, and it
            // threw its copy away.
            const facts = { title: d.title, kind: d.kind, traveller_uid: uid };
            const path = cloudPathFor(party.journey.sync_id, ownerUid, uid, d.sync_id!, d.file_name);
            if (await writeRecord(target, record, { ...facts, path, updated_at: Timestamp.fromDate(localStamp) })) {
              await setJourneyDocumentSent(d.id, path, JSON.stringify({ ...facts, at: localStamp.toISOString() } satisfies DocumentBase));
            } else localChanged();
          }
        } catch (err) {
          reportError(err, 'documents:unshare');
        }
        continue;
      }
      // Where the file has to be for its current audience. A document moved
      // to someone else lives in their folder now; left in the old one, the
      // new person was refused and the old one kept access.
      const wanted = cloudPathFor(party.journey.sync_id, ownerUid, audience, d.sync_id!, d.file_name);
      // For the owner alone so far, and the name it was given to has an account now.
      const placed = sent && !party.member && baseOf(d)?.traveller_uid === uid && record?.traveller_uid === uid;
      if (sent && !placed) continue;
      // It was in the cloud and is not there any more: removed on another
      // phone, which the pull settles here. Written again it came back, without its file.
      if (d.cloud_path && !record) continue;
      // Another push has it in hand.
      const id = d.sync_id!;
      if (sending.has(id)) continue;
      sending.add(id);
      try {
        if ((await sinceRead(d)) !== 'same') continue;
        // The file may already be up there: a record with a path means the
        // upload happened, on this phone or another. Uploading again is an
        // overwrite, which the storage rules refuse, and the attempt was
        // repeated on every sync.
        let cloudPath = d.cloud_path === wanted ? d.cloud_path : null;
        if (!cloudPath && record?.path === wanted) {
          cloudPath = record.path;
          await setJourneyDocumentCloudPath(d.id, cloudPath);
        }
        const file = new File(documentUri(d.file_name));
        const mime = d.mime ?? mimeOf(d.file_name);
        const fileRef = ref(storage, wanted);
        const upload = async () => uploadBytes(fileRef, await (await fetch(file.uri)).blob(), { contentType: mime ?? undefined });
        const isThere = () => getMetadata(fileRef).then(() => true, () => false);
        let found = false;
        if (!cloudPath) {
          // The rules take pictures and PDFs up to a size; refused, it was tried again with every sync.
          if (!file.exists || tooLargeToShare(file.uri) || !(isImageMime(mime) || isPdfMime(mime))) continue;
          cloudPath = wanted;
          // An earlier attempt may have uploaded the file and then failed on
          // the record: the file is there, only the record is missing.
          found = await isThere();
          if (!found) await upload();
        }
        // Without its record nobody finds the file, and it goes with the trip's.
        if ((await sinceRead(d)) !== 'same') continue;
        const at = placed ? parseSyncStamp(editStamp(stampOf(record!))) : localStamp.getTime() > 0 ? localStamp : new Date();
        const written = await writeRecord(target, record, {
          title: d.title,
          kind: d.kind,
          mime,
          file_name: d.file_name,
          traveller_uid: audience,
          uploader_uid: uid,
          path: cloudPath,
          updated_at: Timestamp.fromDate(at),
        });
        if (!written) {
          // Changed or deleted there in this very moment: the next push sees it.
          localChanged();
          continue;
        }
        // Only now, with the record written. The pull reads "a cloud path
        // but no record" as "deleted on another phone" and drops the row and
        // its file; set right after the upload, a record write that failed
        // (no signal, the app closed during a large scan) cost the owner the
        // document on the next sync.
        await setJourneyDocumentSent(d.id, cloudPath, JSON.stringify({ title: d.title, kind: d.kind, traveller_uid: audience, at: at.toISOString() } satisfies DocumentBase));
        // Moved away and back: the function may just have cleaned up the file
        // that was still there, as the record did not name it yet.
        if (found && !(await isThere())) await upload();
      } catch (err) {
        if (codeOf(err) === 'unavailable') throw err;
        reportError(err, 'documents:push');
      } finally {
        sending.delete(id);
        // Deleted meanwhile: now the record can go. Not awaited, like the retries.
        if (await isPendingDelete(id)) {
          deleteRecord({ journey: party.journey.sync_id, doc: id }).catch((err) => reportError(err, 'documents:delete-record'));
        } else if ((await sinceRead(d)) === 'edited') {
          // Edited meanwhile: the push for that may have passed it over, as
          // it was still on its way up here.
          localChanged();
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

/** Trips with a document for somebody who is not on the list here yet. Read again when that changes. */
const unplaced = new Set<string>();

async function takeRecord(party: Party, id: string, x: DocumentData, uid: string): Promise<void> {
  // Edited in the very moment it is merged: read again. Hardly ever twice.
  for (let round = 0; round < 3; round++) if (await tryTakeRecord(party, id, x, uid)) return;
}

/** False when the row was edited while this was at it. */
async function tryTakeRecord(party: Party, id: string, x: DocumentData, uid: string): Promise<boolean> {
  // Deleted here, the cloud not told yet: not a new document.
  if (await isPendingDelete(id)) return true;
  const existing = await getJourneyDocumentBySyncId(id);
  const remote = factsOf(x);
  // The owner's own, no longer for the others: on the phones that had it, and without a file to fetch.
  const kept = !party.member && remote.traveller_uid === uid;
  if (kept && !existing) return true;
  const traveller = remote.traveller_uid ? party.travellers.find((t) => t.uid === remote.traveller_uid) ?? null : null;
  // A friend we cannot place yet (their traveller row is still on its way): next time.
  if (remote.traveller_uid && !traveller) {
    // Or one who is off the trip: earlier versions left theirs without a sign
    // of it. Not when it was just given to everyone here, which the record
    // does not say yet.
    const changedHere = msOf(existing?.updated_at ?? null) > msOf(remote.at);
    if (existing && existing.traveller_id === null && !existing.former_traveller && !changedHere && !kept) await setJourneyDocumentFormerTraveller(existing.id, remote.traveller_uid);
    if (!existing) unplaced.add(party.journey.sync_id);
    return true;
  }
  const path = String(x.path ?? '');
  const checked = checkedDocumentPath(path, party.journey.sync_id, party.journey.shared_owner_uid ?? uid, id);
  if (!checked) {
    reportError(new Error('Shared document with an unexpected path'), 'documents:path');
    return true;
  }
  const news: CloudDocument = {
    // A name without an account is only known on this phone.
    traveller_id: kept && existing?.traveller_id != null && audienceOf(existing, party, uid) === undefined ? existing.traveller_id : traveller?.id ?? null,
    former_traveller: null,
    kind: remote.kind,
    title: remote.title,
    cloud_path: path,
    uploader_uid: typeof x.uploader_uid === 'string' ? x.uploader_uid : null,
    updated_at: remote.at,
    base: JSON.stringify(remote),
  };
  if (!existing) {
    const fileName = `${id}${checked.ext}`;
    const url = await getDownloadURL(ref(storage, path));
    await File.downloadFileAsync(url, new File(documentsDirectory(), fileName), { idempotent: true });
    await insertJourneyDocumentFromCloud({ ...news, sync_id: id, journey_id: party.journey.id, file_name: fileName, mime: typeof x.mime === 'string' ? x.mime : null });
    return true;
  }
  const mine = msOf(existing.updated_at);
  const known = baseOf(existing);
  const theirs = !!news.uploader_uid && news.uploader_uid !== uid;
  // An older version that arrives late.
  if (known && msOf(remote.at) < msOf(known.at)) return true;
  if (mine <= msOf(known?.at ?? remote.at)) return updateJourneyDocumentFromCloud(existing, news);
  // Edited here and not sent yet. Of our own one without a base (from before
  // there was any, or just taken back from the others) the push sends it all.
  if (!known && !theirs) return true;
  // Only what was changed here stays. Whose a friend's document is, and where
  // its file lies, is theirs to say.
  const base = known ?? remote;
  const person = theirs || existing.former_traveller ? base.traveller_uid : audienceOf(existing, party, uid) ?? (party.member ? undefined : uid);
  const merged = mergeDocument(base, { title: existing.title, kind: existing.kind, traveller_uid: person }, remote, mine > msOf(remote.at));
  const keepsPerson = merged.traveller_uid !== remote.traveller_uid;
  if (merged.title === remote.title && merged.kind === remote.kind && !keepsPerson) return updateJourneyDocumentFromCloud(existing, news);
  const later = mine > msOf(remote.at);
  const done = await updateJourneyDocumentFromCloud(existing, {
    ...news,
    title: merged.title,
    kind: merged.kind,
    ...(keepsPerson && { traveller_id: existing.traveller_id, former_traveller: existing.former_traveller }),
    updated_at: later ? existing.updated_at : editStamp(remote.at),
  });
  // A version of its own now, which the cloud does not have.
  if (done && !later) localChanged();
  return done;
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

/**
 * A member listens to two lists, their own documents and everyone's. One that
 * moves from the one to the other leaves the first, and was taken for deleted:
 * the phone that had just changed it lost the row and the file. Deleted, or
 * somebody else's now, the rules refuse to show it.
 */
async function stillOurs(journeySyncId: string, id: string): Promise<boolean> {
  try {
    return (await getDocFromServer(doc(recordsOf(journeySyncId), id))).exists();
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
          try {
            await takeRecord(party, d.id, d.data(), uid);
          } catch (err) {
            // One file that is missing must not hold up the others. Without a
            // connection they would all wait for their time to run out.
            if (codeOf(err) === 'storage/retry-limit-exceeded') throw err;
            reportError(err, 'documents:pull');
          }
        }
      }
      // Ours that are no longer there: removed on another phone.
      const gone = before.filter(
        (d) => d.sync_id && d.cloud_path && !seen.has(d.sync_id) && (audienceOf(d, party, uid) !== undefined || (!party.member && baseOf(d)?.traveller_uid === uid)),
      );
      if (gone.length === 0 || (!party.member && !(await stillShared(party.journey.sync_id)))) continue;
      for (const d of gone) {
        // Moved between the two lists while they were read.
        if (party.member && (await stillOurs(party.journey.sync_id, d.sync_id!))) continue;
        await dropRecord(d.sync_id!);
      }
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
    // Off the list, but is it gone? The list may come from the cache, so the
    // server is asked, and asked again with the next answer if there was no
    // connection. Of several that go at once, all but the last are reported
    // from the cache, and only once.
    const missing = new Set<string>();
    const settle = async () => {
      let dropped = false;
      for (const docId of missing) {
        try {
          if (!(await stillOurs(sync_id, docId)) && (party.member || (await stillShared(sync_id)))) {
            await dropRecord(docId);
            dropped = true;
          }
          missing.delete(docId);
        } catch (err) {
          if (codeOf(err) !== 'unavailable') reportError(err, 'documents:realtime');
        }
      }
      return dropped;
    };
    const apply = async (snapshot: QuerySnapshot) => {
      for (const change of snapshot.docChanges()) {
        if (!watched.has(id)) return;
        // Our own write, which the server has not taken yet and may refuse.
        if (change.type !== 'removed' && change.doc.metadata.hasPendingWrites) continue;
        try {
          if (change.type === 'removed') {
            missing.add(change.doc.id);
          } else {
            missing.delete(change.doc.id);
            // Read now: friends join while this listens.
            const travellers = await getJourneyTravellers(id);
            await takeRecord({ ...party, travellers }, change.doc.id, change.doc.data(), uid);
          }
        } catch (err) {
          reportError(err, 'documents:realtime');
        }
      }
      if (!watched.has(id)) return;
      if ((missing.size > 0 && (await settle())) || snapshot.docChanges().length) refresh();
    };
    // With the metadata, so that the end of a pause without connection is an answer too.
    const subs = queries.map((q) => onSnapshot(q, { includeMetadataChanges: true }, (snapshot) => {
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
      // Their person may be here by now: a new listener brings the documents once more.
      for (const { journey } of shared) if (unplaced.delete(journey.sync_id)) unwatch(journey.id);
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
