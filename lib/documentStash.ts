import { Directory, File, Paths } from 'expo-file-system';
import {
  OWNER_KEY,
  getJourneyBySyncId,
  getJourneyDocumentBySyncId,
  getJourneyTravellers,
  getMeta,
  getStashableDocuments,
  insertStashedDocument,
  type StashedDocument,
} from './database';
import { documentsDirectory } from './documents';
import { reportError } from './monitoring';
import { getAllUserVisas, getUserVisaBySyncId, setUserVisaFile } from './userVisas';

/**
 * Documents of an account that is not signed in on this phone right now.
 *
 * When another account signs in, the local data is wiped (lib/localOwner.ts)
 * and comes back from the cloud once its owner returns. Documents of trips
 * that are not shared are in no cloud, so the wipe destroyed them for good.
 * They are moved here instead, one folder per account outside the documents
 * folder: the file, and next to it `{sync id}.json` with what its row said.
 * No table and no screen knows about it, so the account signed in meanwhile
 * neither sees nor uploads them. Once the owner's trips are back, the sync
 * puts them in place. The documents of visas (lib/visaFile.ts) wait here the
 * same way, as `visa-{sync id}.json`.
 */

/** A visa's document as it is set aside. */
interface StashedVisaFile {
  visa_sync_id: string;
  file_name: string;
  file_mime: string | null;
}

function stashOf(uid: string): Directory {
  // A Firebase uid is letters and digits; anything else must not become a path.
  return new Directory(Paths.document, 'documents-aside', uid.replace(/[^A-Za-z0-9_-]/g, '_'));
}

/**
 * Set the current owner's documents aside. Runs before the wipe and is safe
 * to run again after an interruption: what the row said is written first,
 * then the file is moved, and one that was already moved is left alone.
 */
export async function stashDocuments(uid: string): Promise<void> {
  const documents = await getStashableDocuments();
  const visaFiles: StashedVisaFile[] = (await getAllUserVisas())
    .filter((v) => v.file_name && v.sync_id)
    .map((v) => ({ visa_sync_id: v.sync_id!, file_name: v.file_name!, file_mime: v.file_mime }));
  if (documents.length === 0 && visaFiles.length === 0) return;
  const dir = stashOf(uid);
  dir.create({ idempotent: true, intermediates: true });
  const entries = [
    ...documents.map((d) => ({ note: `${d.sync_id}.json`, d })),
    ...visaFiles.map((d) => ({ note: `visa-${d.visa_sync_id}.json`, d })),
  ];
  for (const { note, d } of entries) {
    try {
      const file = new File(documentsDirectory(), d.file_name);
      const aside = new File(dir, d.file_name);
      if (!file.exists && !aside.exists) continue;
      new File(dir, note).write(JSON.stringify(d));
      if (file.exists && !aside.exists) file.move(aside);
    } catch (err) {
      reportError(err, 'documents:stash');
    }
  }
}

/**
 * Put the documents of `uid` back into the trips that are on this phone
 * again. One whose trip is not there (yet) waits for the next sync. One
 * deleted on another phone meanwhile comes back: a missing record can also
 * mean that sharing was stopped, and then this is the only copy.
 */
export async function restoreStashedDocuments(uid: string): Promise<void> {
  const dir = stashOf(uid);
  if (!dir.exists) return;
  for (const entry of dir.list()) {
    if (!(entry instanceof File) || !entry.uri.endsWith('.json')) continue;
    // A sync still running for an account that has just been replaced.
    if ((await getMeta(OWNER_KEY)) !== uid) return;
    try {
      const d = JSON.parse(await entry.text()) as StashedDocument | StashedVisaFile;
      const aside = new File(dir, d.file_name);
      if (!('visa_sync_id' in d ? await putVisaFileBack(d, aside) : await putBack(d, aside, uid))) continue;
      if (aside.exists) aside.delete();
      entry.delete();
    } catch (err) {
      reportError(err, 'documents:unstash');
    }
  }
  if (dir.exists && dir.list().length === 0) dir.delete();
}

/** False when there is no place for it yet. */
async function putBack(d: StashedDocument, aside: File, uid: string): Promise<boolean> {
  const existing = await getJourneyDocumentBySyncId(d.sync_id);
  if (existing) {
    // Interrupted before the wipe, or back from the cloud in the meantime.
    copyBack(aside, existing.file_name);
    return true;
  }
  const journey = await getJourneyBySyncId(d.journey_sync_id);
  if (!journey) return false;
  const travellers = await getJourneyTravellers(journey.id);
  const traveller = d.traveller_sync_id
    ? travellers.find((t) => t.sync_id === d.traveller_sync_id) ?? travellers.find((t) => t.uid === uid)
    : null;
  // It was one person's. Without them it would be everyone's, and on a shared
  // trip that sends it to everyone.
  if (traveller === undefined && (journey.share_code || journey.shared_owner_uid)) return false;
  copyBack(aside, d.file_name);
  // Shared from here since: the path may be from an earlier sharing, and the
  // pull would take the missing record for a deletion and drop the only copy.
  // The push finds the record by itself if there is one.
  const cloudPath = journey.share_code ? null : d.cloud_path;
  const former = d.former_traveller ?? (traveller === undefined ? d.traveller_sync_id : null);
  await insertStashedDocument({ ...d, cloud_path: cloudPath, former_traveller: former }, journey.id, traveller?.id ?? null);
  return true;
}

/** False while its visa is not on this phone (yet). */
async function putVisaFileBack(d: StashedVisaFile, aside: File): Promise<boolean> {
  const visa = await getUserVisaBySyncId(d.visa_sync_id);
  if (!visa) return false;
  // It got another one in the meantime.
  if (visa.file_name && visa.file_name !== d.file_name) return true;
  copyBack(aside, d.file_name);
  await setUserVisaFile(visa.id, { name: d.file_name, mime: d.file_mime });
  return true;
}

function copyBack(aside: File, fileName: string): void {
  const file = new File(documentsDirectory(), fileName);
  if (aside.exists && !file.exists) aside.copy(file);
}

/** The account is deleted, or its travel data: what was set aside for it goes too. */
export function forgetStashedDocuments(uid: string): void {
  const dir = stashOf(uid);
  if (dir.exists) dir.delete();
}
