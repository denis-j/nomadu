// The documents of a trip on the phone, with the real lib/database.ts: what an
// edit changes, and that a pull does not take it back.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';

import { addJourneyDocument, addJourneyTraveller, deleteJourneyTraveller, getJourneyDocument, getJourneyDocumentBySyncId, insertJourney, insertJourneyDocumentFromCloud, setJourneyDocumentCloudPath, setJourneyDocumentSent, setJourneyShareCode, updateJourneyDocument, updateJourneyDocumentFromCloud } from '../../lib/database';
import { localIsNewer } from '../../lib/syncTime';

let journey = 0;
let anna = 0;
let ben = 0;

before(async () => {
  journey = await insertJourney('Vietnam');
  anna = await addJourneyTraveller(journey, 'Anna');
  ben = await addJourneyTraveller(journey, 'Ben');
});

const ticket = (person: number | null) =>
  addJourneyDocument({ journey_id: journey, traveller_id: person, kind: 'ticket', title: 'Ticket', file_name: 't.pdf', mime: 'application/pdf', uploader_uid: 'me' });

/** A document as it came from a friend's phone, stamped there. */
async function fromCloud(syncId: string, updatedAt: string) {
  await insertJourneyDocumentFromCloud({
    sync_id: syncId, journey_id: journey, traveller_id: null, former_traveller: null, kind: 'ticket', title: 'Ticket', file_name: `${syncId}.pdf`, mime: 'application/pdf',
    cloud_path: `shared/j/me/all/${syncId}.pdf`, uploader_uid: 'friend', updated_at: updatedAt, base: '{}',
  });
  return (await getJourneyDocumentBySyncId(syncId))!;
}

test('an edit changes name, kind and person, and leaves the file alone', async () => {
  const id = await ticket(anna);
  await updateJourneyDocument(id, { title: '  eVisa Vietnam ', kind: 'visa', traveller_id: ben });
  const d = (await getJourneyDocument(id))!;
  assert.deepEqual([d.title, d.kind, d.traveller_id, d.file_name], ['eVisa Vietnam', 'visa', ben, 't.pdf']);
  await updateJourneyDocument(id, { title: d.title, kind: d.kind, traveller_id: null });
  assert.equal((await getJourneyDocument(id))!.traveller_id, null);
});

test('without a person the edit keeps whose it is', async () => {
  const id = await ticket(anna);
  await updateJourneyDocument(id, { title: 'BER to HAN', kind: 'ticket' });
  assert.equal((await getJourneyDocument(id))!.traveller_id, anna);
});

test('one whose person left the trip stays theirs until somebody is chosen', async () => {
  const cara = await addJourneyTraveller(journey, 'Cara');
  const id = await ticket(cara);
  await deleteJourneyTraveller(cara);
  const before = (await getJourneyDocument(id))!;
  assert.ok(before.former_traveller);
  await updateJourneyDocument(id, { title: 'Renamed', kind: 'ticket' });
  assert.equal((await getJourneyDocument(id))!.former_traveller, before.former_traveller);
  await updateJourneyDocument(id, { title: 'Renamed', kind: 'ticket', traveller_id: null });
  const after = (await getJourneyDocument(id))!;
  assert.deepEqual([after.traveller_id, after.former_traveller], [null, null]);
});

test('an edit is later than the version it was made on, whatever the clocks say', async () => {
  // Stamped by a phone whose clock runs an hour ahead.
  const ahead = new Date(Date.now() + 3_600_000).toISOString();
  const d = await fromCloud('ahead', ahead);
  await updateJourneyDocument(d.id, { title: 'BER to HAN', kind: 'ticket', traveller_id: null });
  // Newer, not equal: the push skips a record that is as new as the row.
  assert.equal(localIsNewer(ahead, (await getJourneyDocument(d.id))!.updated_at!), false);
});

test('news from the cloud does not overwrite an edit made while it was being merged', async () => {
  const d = await fromCloud('held', '2027-01-01T10:00:00.000Z');
  const news = { ...d, title: 'From the cloud', traveller_id: ben, cloud_path: 'shared/j/me/u/ben/held.pdf', updated_at: '2027-01-01T11:00:00.000Z' };
  await updateJourneyDocument(d.id, { title: 'Passport Ben', kind: 'other' });
  assert.equal(await updateJourneyDocumentFromCloud(d, news), false);
  const edited = (await getJourneyDocument(d.id))!;
  assert.equal(edited.title, 'Passport Ben');
  assert.equal(await updateJourneyDocumentFromCloud(edited, news), true);
  assert.deepEqual({ ...(await getJourneyDocument(d.id)) }, { ...news });
});

test('taken back from the cloud, a document has nothing there to be compared with', async () => {
  const id = await ticket(null);
  await setJourneyDocumentSent(id, 'shared/j/me/all/x.pdf', '{"title":"Ticket"}');
  await setJourneyDocumentCloudPath(id, null);
  const d = (await getJourneyDocument(id))!;
  assert.deepEqual([d.cloud_path, d.base], [null, null]);
});

test('once the sharing is over, what a friend had added is the owner\'s', async () => {
  const d = await fromCloud('kept', '2027-01-01T10:00:00.000Z');
  await setJourneyShareCode(journey, 'code');
  await setJourneyDocumentSent(d.id, 'shared/j/me/all/kept.pdf', '{}');
  await setJourneyShareCode(journey, null);
  const after = (await getJourneyDocument(d.id))!;
  assert.deepEqual([after.uploader_uid, after.cloud_path, after.base], [null, null, null]);
});

test('a document that is gone is not saved into nothing', async () => {
  await assert.rejects(updateJourneyDocument(9999, { title: 'x', kind: 'other' }));
});
