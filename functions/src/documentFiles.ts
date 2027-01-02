/**
 * Files of shared documents follow their records.
 *
 * Clients may add files to Storage but never overwrite or delete them
 * (storage.rules): the path is all those rules can see, and anyone who had
 * once been on a trip knew enough of it to wipe or swap a boarding pass.
 * Who may remove a document is decided on its Firestore record, where the
 * rules do check membership. This trigger does the rest: a record that is
 * deleted, or moved to another audience and so to another path, takes its
 * old files with it.
 */

import { getStorage } from 'firebase-admin/storage';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';

/** Only a file of this very trip; the path is written by a client. */
export function isTripFile(path: unknown, journeyId: string): path is string {
  return typeof path === 'string' && path.startsWith(`shared/${journeyId}/`) && !path.includes('..');
}

/** Did the record go, or come, or move to another file? Only then is there a file to clean up. */
export function movesFile(before: Record<string, unknown> | undefined, after: Record<string, unknown> | undefined): boolean {
  return !after || before?.path !== after.path;
}

/**
 * Of the trip's files, those of this document that its record does not name.
 * Not only the one it named before: a document given to somebody else while it
 * was still being uploaded leaves a file that no record ever named. One newer
 * than the change is on its way to its own record and stays.
 */
export function staleFiles(files: { name: string; created: number }[], docId: string, journeyId: string, keep: unknown, changedAt: number): string[] {
  return files
    .filter((f) => isTripFile(f.name, journeyId) && f.name !== keep && f.created < changedAt)
    .map((f) => f.name)
    .filter((name) => name.slice(name.lastIndexOf('/') + 1).replace(/\.[a-z0-9]{1,5}$/, '') === docId);
}

export const sharedDocumentFiles = onDocumentWritten(
  { document: 'shared_journeys/{journeyId}/documents/{docId}', region: 'us-central1' },
  async (event) => {
    if (!event.data || !movesFile(event.data.before.data(), event.data.after.data())) return;
    const { journeyId, docId } = event.params;
    try {
      const bucket = getStorage().bucket();
      const [files] = await bucket.getFiles({ prefix: `shared/${journeyId}/` });
      // Given to somebody and back again, the record may need its old file by
      // now: the event is older than what it says today.
      const keep = (await event.data.after.ref.get()).data()?.path;
      const found = files.map((f) => ({ name: f.name, created: Date.parse(String(f.metadata.timeCreated)) }));
      for (const name of staleFiles(found, docId, journeyId, keep, Date.parse(event.time))) await bucket.file(name).delete({ ignoreNotFound: true });
    } catch (err) {
      logger.error('shared file not deleted', { journeyId, docId, err: String(err) });
    }
  },
);
