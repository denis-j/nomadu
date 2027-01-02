import { Directory, File, Paths } from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import type Ionicons from '@expo/vector-icons/Ionicons';
import { deleteJourney, forgetFollowedJourney, getJourneyDocuments, type JourneyDocument } from './database';
import type { PickedFile } from './pickFile';

/**
 * Travel documents: the files a trip needs at the border and the desk.
 *
 * Files live in the app's own document directory, which iOS includes in the
 * device backup. They are deliberately NOT part of the Firestore sync: a
 * passport scan is not something to push through a database sync without a
 * decision about it, so for now a document exists on the phone it was added
 * on. Metadata lives in SQLite (`journey_documents`); this module owns the
 * bytes.
 */

export type DocumentKind =
  | 'ticket'
  | 'visa'
  | 'arrival'
  | 'booking'
  | 'insurance'
  | 'receipt'
  | 'other';

/** In the order the form offers them. Their names are in the translations (`docKind`). */
export const DOCUMENT_KINDS: {
  kind: DocumentKind;
  icon: keyof typeof Ionicons.glyphMap;
  /** Kept out of the wallet and its form: the file belongs to something else (a receipt to its expense). */
  hidden?: boolean;
}[] = [
  { kind: 'ticket', icon: 'airplane-outline' },
  { kind: 'visa', icon: 'document-text-outline' },
  { kind: 'arrival', icon: 'card-outline' },
  { kind: 'booking', icon: 'bed-outline' },
  { kind: 'insurance', icon: 'shield-checkmark-outline' },
  { kind: 'receipt', icon: 'receipt-outline', hidden: true },
  { kind: 'other', icon: 'folder-outline' },
];

/** The documents the wallet shows: receipts live with their expenses. */
export function walletDocuments<T extends { kind: string }>(documents: T[]): T[] {
  return documents.filter((d) => !kindMeta(d.kind).hidden);
}

/** What `count` documents of one kind are called: "ticket", "tickets". */
export function kindWord(kind: string, count: number, t: (key: string) => string): string {
  return t(`docKind.${kindMeta(kind).kind}${count === 1 ? 'One' : 'Plural'}`);
}

export function kindMeta(kind: string) {
  return DOCUMENT_KINDS.find((k) => k.kind === kind) ?? DOCUMENT_KINDS[DOCUMENT_KINDS.length - 1];
}

/**
 * Whether this phone may rename or delete a document. On a friend's trip only
 * what you added yourself: the rules refuse the rest, and it came back with
 * the next sync.
 */
export function canChangeDocument(d: JourneyDocument, journey: { shared_owner_uid: string | null } | null, uid: string | null): boolean {
  return !journey?.shared_owner_uid || !d.uploader_uid || d.uploader_uid === uid;
}

/** A file chosen on the documents page, on its way to the form (like lib/visaFile.ts). */
let pending: PickedFile | null = null;

export function setPendingDocumentFile(value: PickedFile | null): void {
  pending = value;
}

export function consumePendingDocumentFile(): PickedFile | null {
  const v = pending;
  pending = null;
  return v;
}

/** Everything under one folder, so a future "export all" is one directory. */
export function documentsDirectory(): Directory {
  return documentsDir();
}

function documentsDir(): Directory {
  const dir = new Directory(Paths.document, 'documents');
  dir.create({ idempotent: true, intermediates: true });
  return dir;
}

/**
 * Copy a picked file into the app's own storage.
 *
 * Pickers hand out temporary URIs that the system reclaims, so the bytes
 * are copied under a fresh name that keeps only the extension. The stored
 * name is relative: the document directory's absolute path is not stable
 * across app updates on iOS.
 */
export function importDocumentFile(sourceUri: string, originalName?: string | null): string {
  const ext = extensionOf(originalName ?? sourceUri);
  const fileName = `${Crypto.randomUUID()}${ext ? `.${ext}` : ''}`;
  const target = new File(documentsDir(), fileName);
  new File(sourceUri).copy(target);
  return fileName;
}

export function documentUri(fileName: string): string {
  return new File(documentsDir(), fileName).uri;
}

export function documentExists(fileName: string): boolean {
  return new File(documentsDir(), fileName).exists;
}

export function removeDocumentFile(fileName: string): void {
  const file = new File(documentsDir(), fileName);
  if (file.exists) file.delete();
}

/** What leaves the phone for a shared trip has to be smaller than this (storage.rules). */
const MAX_SHARED_BYTES = 20 * 1024 * 1024;

/** Too large for the friends on a shared trip: it stays on this phone. */
export function tooLargeToShare(uri: string): boolean {
  return (new File(uri).size ?? 0) >= MAX_SHARED_BYTES;
}

const MIME_OF: Record<string, string> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif', webp: 'image/webp', gif: 'image/gif', tif: 'image/tiff', tiff: 'image/tiff',
};

/** The type by the file's ending, for a picker that does not say. */
export function mimeOf(name: string | null | undefined): string | null {
  return MIME_OF[extensionOf(name ?? '')] ?? null;
}

export function isImageMime(mime: string | null | undefined): boolean {
  return !!mime && mime.startsWith('image/');
}

export function isPdfMime(mime: string | null | undefined): boolean {
  return mime === 'application/pdf';
}

function extensionOf(name: string): string {
  const clean = name.split('?')[0];
  const dot = clean.lastIndexOf('.');
  if (dot < 0 || dot === clean.length - 1) return '';
  return clean.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Delete a trip together with the files its documents point to. The rows go
 * by cascade; the bytes in the documents folder would not, and a deleted
 * trip's boarding passes are not something to keep around unlisted.
 */
export async function deleteJourneyWithDocuments(journeyId: number): Promise<void> {
  const docs = await getJourneyDocuments(journeyId);
  for (const d of docs) {
    try {
      removeDocumentFile(d.file_name);
    } catch (err) {
      console.warn('[documents] could not remove file', d.file_name, err);
    }
  }
  await deleteJourney(journeyId);
}

/**
 * A friend's trip leaves this phone (we left, were removed, or sharing
 * stopped), with the files of its documents. The rows went by cascade and
 * the downloaded files stayed on the disk: someone else's passport photo,
 * unlisted, kept for good.
 */
export async function forgetFollowedJourneyWithDocuments(syncId: string): Promise<void> {
  for (const fileName of await forgetFollowedJourney(syncId)) {
    try {
      removeDocumentFile(fileName);
    } catch (err) {
      console.warn('[documents] could not remove file', fileName, err);
    }
  }
}
