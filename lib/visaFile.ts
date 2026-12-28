import { File } from 'expo-file-system';
import { readVisa } from './ai';
import {
  addJourneyDocument,
  ensureSelfTraveller,
  getJourneyDocument,
  getMeta,
  getTripVisaDocuments,
  setMeta,
  type JourneyDocument,
  type TripVisaDocument,
} from './database';
import { documentExists, documentUri, importDocumentFile, removeDocumentFile } from './documents';
import type { PickedFile } from './pickFile';
import { getAllUserVisas, getUserVisaById, markUserVisaDeleted, setUserVisaFile, type UserVisa } from './userVisas';
import { todayStr } from './visaCalculations';
import { visasForTrip, type VisaReading } from './visaDocuments';

/**
 * The document of a visa: its file, reading it, and handing it over between
 * the visa tracker and the documents of a trip.
 *
 * The file lies with the trip documents (lib/documents.ts) and stays on this
 * phone like them; the visa itself is synced. Each place keeps a copy of its
 * own, so deleting one never empties the other. Whether both have the same
 * document is therefore a question about the bytes, which also finds a file
 * the user added in both places by hand.
 */

// ─── From the picker to the form ──────────────────────────────────────────────

/** Large pictures only make the reading slower; the text is legible well below full size. */
export const VISA_PHOTO_QUALITY = 0.7;

/** A file chosen on the visa page, on its way to the form (like lib/receipts.ts). */
let pending: PickedFile | null = null;

export function setPendingVisaFile(value: PickedFile | null): void {
  pending = value;
}

export function consumePendingVisaFile(): PickedFile | null {
  const v = pending;
  pending = null;
  return v;
}

/** A trip's document as if it had just been picked. */
export async function pickedFromTrip(documentId: number): Promise<PickedFile | null> {
  const d = await getJourneyDocument(documentId);
  if (!d || !documentExists(d.file_name)) return null;
  // The title says more than the stored name, which is made up; its ending is needed for the copy.
  const dot = d.file_name.lastIndexOf('.');
  return { uri: documentUri(d.file_name), name: `${d.title}${dot >= 0 ? d.file_name.slice(dot) : ''}`, mime: d.mime };
}

/** Same limit as the server's, before it is turned into text (functions/src/index.ts). */
const MAX_BYTES = 10 * 1024 * 1024;

/** Pickers do not always say what a file is; its name usually does. */
function mimeOf(file: PickedFile): string {
  if (file.mime && file.mime !== 'application/octet-stream') return file.mime === 'image/jpg' ? 'image/jpeg' : file.mime;
  const ext = (file.name ?? file.uri).split('.').pop()?.toLowerCase();
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'png' || ext === 'webp' || ext === 'heic') return `image/${ext}`;
  return 'image/jpeg';
}

/** What the document says, or null when there is no visa on it. */
export async function readVisaFile(file: PickedFile): Promise<VisaReading | null> {
  const f = new File(file.uri);
  if ((f.size ?? 0) > MAX_BYTES) throw new Error('That file is too large to read.');
  return readVisa(await f.base64(), mimeOf(file));
}

// ─── The file of a visa ───────────────────────────────────────────────────────

/** Keep this file with the visa, in place of the one it had. Null takes it away. */
export async function saveVisaFile(visaId: number, file: PickedFile | null): Promise<void> {
  const before = (await getUserVisaById(visaId))?.file_name ?? null;
  await setUserVisaFile(visaId, file ? { name: importDocumentFile(file.uri, file.name), mime: mimeOf(file) } : null);
  if (before) removeDocumentFile(before);
}

export async function deleteVisaWithFile(visaId: number): Promise<void> {
  const file = (await getUserVisaById(visaId))?.file_name ?? null;
  await markUserVisaDeleted(visaId);
  if (file) removeDocumentFile(file);
}

/** The same document twice? Size first: the checksum reads the whole file. */
function sameFile(a: string, b: string): boolean {
  if (a === b) return true;
  const x = new File(documentUri(a));
  const y = new File(documentUri(b));
  return x.exists && y.exists && x.size === y.size && x.md5 !== null && x.md5 === y.md5;
}

// ─── Suggestions ──────────────────────────────────────────────────────────────

/** The ones waved away, next to the data they are about, so they go with it when the account changes. */
const HIDDEN_KEY = 'visa_suggestions_hidden';

async function hiddenSuggestions(): Promise<string[]> {
  try {
    const list = JSON.parse((await getMeta(HIDDEN_KEY)) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function hideVisaSuggestion(key: string): Promise<void> {
  const hidden = await hiddenSuggestions();
  if (!hidden.includes(key)) await setMeta(HIDDEN_KEY, JSON.stringify([...hidden, key]));
}

export const tripSuggestionKey = (journeySyncId: string, visa: UserVisa) => `trip:${journeySyncId}:${visa.sync_id ?? visa.id}`;
export const visaSuggestionKey = (doc: JourneyDocument) => `visa:${doc.sync_id ?? doc.id}`;

/** Visas with a document this trip could use and does not have. */
export async function suggestVisasForTrip(
  journeySyncId: string,
  stops: { country_code: string; start_date: string; end_date: string }[],
  documents: JourneyDocument[],
): Promise<UserVisa[]> {
  const visas = (await getAllUserVisas()).filter((v) => v.file_name && documentExists(v.file_name));
  if (visas.length === 0) return [];
  const hidden = await hiddenSuggestions();
  return visasForTrip(visas, stops, todayStr(), (v) =>
    hidden.includes(tripSuggestionKey(journeySyncId, v)) || documents.some((d) => sameFile(d.file_name, v.file_name!)));
}

/** Own visa documents on current trips that the visa tracker does not know. */
export async function suggestVisasFromTrips(uid: string | null): Promise<TripVisaDocument[]> {
  const documents = await getTripVisaDocuments(uid, todayStr());
  if (documents.length === 0) return [];
  const [visas, hidden] = await Promise.all([getAllUserVisas(), hiddenSuggestions()]);
  const kept: TripVisaDocument[] = [];
  for (const d of documents) {
    if (hidden.includes(visaSuggestionKey(d)) || !documentExists(d.file_name)) continue;
    if (visas.some((v) => v.file_name && sameFile(v.file_name, d.file_name))) continue;
    // On two trips already: once is enough here.
    if (kept.some((k) => sameFile(k.file_name, d.file_name))) continue;
    kept.push(d);
  }
  return kept;
}

/** A copy of the visa's document into the trip, for the user themselves. */
export async function addVisaToTrip(visa: UserVisa, journeyId: number, title: string, uid: string | null, followed: boolean): Promise<void> {
  if (!visa.file_name) return;
  const travellers = await ensureSelfTraveller(journeyId, uid);
  const me = followed ? travellers.find((t) => t.uid === uid) : travellers[0];
  // Without a traveller it would be for everyone.
  if (!me) throw new Error('not on this trip');
  await addJourneyDocument({
    journey_id: journeyId,
    traveller_id: me.id,
    kind: 'visa',
    title,
    file_name: importDocumentFile(documentUri(visa.file_name), visa.file_name),
    mime: visa.file_mime,
    uploader_uid: uid,
  });
}
