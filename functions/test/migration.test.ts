// An app that is updated, not installed: the database is there already, at the
// version the old app left. The other tests all start from an empty one, which
// gets every column whether or not SCHEMA_VERSION was raised.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { phone } from './fakePhone';
import { getAllJourneys, getAllTripsRaw, getJourneyDocuments, getJourneyTravellers, renameJourneyTraveller, updateTripEndDate, upsertJourneyFromCloud, upsertTripFromCloud } from '../../lib/database';

/** The tables of a trip and of the timeline as version 7 made them, with one of each in them. */
const VERSION_7 = `
  CREATE TABLE journeys (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')),
    sync_id TEXT, deleted INTEGER DEFAULT 0, share_code TEXT, shared_owner_uid TEXT, shared_owner_name TEXT,
    shared_can_edit INTEGER NOT NULL DEFAULT 0, shared_dirty INTEGER NOT NULL DEFAULT 0, shared_base TEXT
  );
  CREATE TABLE journey_legs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, journey_id INTEGER NOT NULL REFERENCES journeys(id) ON DELETE CASCADE,
    city TEXT NOT NULL, country TEXT NOT NULL, country_code TEXT NOT NULL, latitude REAL, longitude REAL,
    start_date TEXT NOT NULL, end_date TEXT NOT NULL, transport TEXT NOT NULL DEFAULT 'flight', notes TEXT,
    sort_order INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')), sync_id TEXT
  );
  CREATE TABLE journey_travellers (
    id INTEGER PRIMARY KEY AUTOINCREMENT, journey_id INTEGER NOT NULL REFERENCES journeys(id) ON DELETE CASCADE,
    name TEXT NOT NULL, sort_order INTEGER DEFAULT 0, sync_id TEXT, uid TEXT, avatar TEXT
  );
  CREATE TABLE trips (
    id INTEGER PRIMARY KEY AUTOINCREMENT, city TEXT NOT NULL, country TEXT NOT NULL, country_code TEXT NOT NULL,
    latitude REAL, longitude REAL, start_date TEXT NOT NULL, end_date TEXT, days INTEGER DEFAULT 1,
    sync_id TEXT, updated_at TEXT, deleted INTEGER DEFAULT 0
  );
  CREATE TABLE journey_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT, journey_id INTEGER NOT NULL REFERENCES journeys(id) ON DELETE CASCADE,
    traveller_id INTEGER REFERENCES journey_travellers(id) ON DELETE SET NULL,
    kind TEXT NOT NULL, title TEXT NOT NULL, file_name TEXT NOT NULL, mime TEXT, created_at TEXT DEFAULT (datetime('now')),
    sync_id TEXT, uploader_uid TEXT, cloud_path TEXT, updated_at TEXT
  );
  INSERT INTO trips (id, city, country, country_code, start_date, end_date, days, sync_id, updated_at)
    VALUES (1, 'Berlin', 'Germany', 'DE', '2026-12-18', '2026-12-21', 4, 'b1', '2026-12-21 10:00:00');
  INSERT INTO journeys (id, title, sync_id, updated_at) VALUES (1, 'Vietnam', 'j1', '2026-09-01 10:00:00');
  INSERT INTO journey_travellers (id, journey_id, name, sync_id, uid) VALUES (1, 1, 'Anna', 't1', 'anna');
  PRAGMA foreign_keys = OFF;
  INSERT INTO journey_documents (id, journey_id, traveller_id, kind, title, file_name, sync_id)
    VALUES (1, 1, NULL, 'other', 'Map', 'm.pdf', 'd1'), (2, 1, 1, 'ticket', 'Ticket', 't.pdf', 'd2'), (3, 1, 99, 'ticket', 'Of one who left', 'o.pdf', 'd3');
  PRAGMA user_version = 7;
`;

test('a phone at version 7 keeps its trips, renames a friend and still pulls', async () => {
  phone.installed = VERSION_7;
  assert.deepEqual((await getAllJourneys()).map((j) => j.title), ['Vietnam']);

  // The document of a traveller a pull had removed belongs to nobody here, not to everyone.
  const documents = (await getJourneyDocuments(1)).sort((a, b) => a.id - b.id);
  assert.deepEqual(documents.map((d) => [d.traveller_id, d.former_traveller]), [[null, null], [1, null], [null, '99']]);

  await renameJourneyTraveller(1, 'Schwesterherz');
  const [anna] = await getJourneyTravellers(1);
  assert.equal(anna.name, 'Schwesterherz');
  assert.equal(anna.renamed, 1);

  const fromCloud = (sync_id: string, title: string, traveller: string) => upsertJourneyFromCloud({
    sync_id, title, deleted: false, updated_at: '2099-01-01 10:00:00',
    legs: [], travellers: [{ sync_id: traveller, name: 'Anna', sort_order: 0 }],
  });
  await fromCloud('j1', 'Vietnam 2027', 't1');
  await fromCloud('j2', 'Japan', 't2');
  assert.deepEqual((await getAllJourneys()).map((j) => j.title).sort(), ['Japan', 'Vietnam 2027']);
});

test('and its running stay goes on, with a correction made elsewhere taken in', async () => {
  await updateTripEndDate(1, '2026-12-22');
  await upsertTripFromCloud({
    sync_id: 'b1', city: 'Potsdam', country: 'Germany', country_code: 'DE', latitude: null, longitude: null,
    start_date: '2026-12-18', end_date: '2026-12-21', days: 4, updated_at: '2026-12-21T18:00:00.000Z', deleted: false,
  });
  const [stay] = await getAllTripsRaw();
  assert.deepEqual([stay.city, stay.end_date, stay.days], ['Potsdam', '2026-12-22', 5]);
});
