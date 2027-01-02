/**
 * How the stop sheet hands a stop over to the journey screen, which then
 * opens the accommodation page. Same passthrough as `countryPickerBridge`.
 *
 * The sheet cannot open the page itself: `router.replace` from a form sheet
 * to a pushed page makes react-native-screens push the page first and
 * dismiss the sheet second, so the page is laid out in the shrunken area
 * behind the sheet and stays that size, with the bottom cut off. The sheet
 * therefore only closes and leaves the stop here; the journey screen picks
 * it up on focus and pushes the page from a plain screen, the way it opens
 * the documents.
 */

export interface PendingStay {
  stopSyncId: string;
  journeySyncId: string;
  /** A friend's trip: the page shows, nothing on it edits. */
  readOnly?: boolean;
}

let pending: PendingStay | null = null;

export function setPendingStay(value: PendingStay | null): void {
  pending = value;
}

export function consumePendingStay(): PendingStay | null {
  const v = pending;
  pending = null;
  return v;
}

/** The same handover for a stop's things to do (app/(tabs)/(plans)/activities.tsx). */
export interface PendingActivities {
  stopSyncId: string;
  journeySyncId: string;
  readOnly?: boolean;
}

let pendingActivities: PendingActivities | null = null;

export function setPendingActivities(value: PendingActivities | null): void {
  pendingActivities = value;
}

export function consumePendingActivities(): PendingActivities | null {
  const v = pendingActivities;
  pendingActivities = null;
  return v;
}

/** And for the receipt behind an expense: the expenses page opens the document (its local id) once the sheet is gone. */
let pendingDocument: number | null = null;

export function setPendingDocument(id: number | null): void {
  pendingDocument = id;
}

export function consumePendingDocument(): number | null {
  const v = pendingDocument;
  pendingDocument = null;
  return v;
}
