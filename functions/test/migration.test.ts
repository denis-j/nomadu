// An app that is updated, not installed: the database is there already, at the
// version the old app left. The other tests all start from an empty one, which
// gets every column whether or not SCHEMA_VERSION was raised.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { phone } from './fakePhone';
import { getDatabase, getAllJourneys, getAllTripsRaw, getJourneyDocuments, getJourneyTravellers, getTripVisaDocuments, renameJourneyTraveller, updateTripEndDate, upsertJourneyFromCloud, upsertTripFromCloud } from '../../lib/database';
import { getUserVisaBySyncId, insertUserVisa, setUserVisaFile, updateUserVisa, getUserVisaById, upsertUserVisaFromCloud } from '../../lib/userVisas';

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
  CREATE TABLE user_visas (
    id INTEGER PRIMARY KEY AUTOINCREMENT, country_code TEXT NOT NULL, label TEXT NOT NULL,
    valid_from TEXT NOT NULL, valid_to TEXT NOT NULL, max_days_per_stay INTEGER, max_days_per_window INTEGER, window_days INTEGER,
    entries_allowed TEXT NOT NULL DEFAULT 'multiple', notes TEXT, created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT, sync_id TEXT, deleted INTEGER DEFAULT 0
  );
  INSERT INTO user_visas (id, country_code, label, valid_from, valid_to, updated_at, sync_id)
    VALUES (1, 'VN', 'E-visa', '2027-01-10', '2027-04-09', '2026-12-01T10:00:00.000Z', 'v1');
  INSERT INTO trips (id, city, country, country_code, start_date, end_date, days, sync_id, updated_at)
    VALUES (1, 'Berlin', 'Germany', 'DE', '2026-12-18', '2026-12-21', 4, 'b1', '2026-12-21 10:00:00');
  INSERT INTO journeys (id, title, sync_id, updated_at) VALUES (1, 'Vietnam', 'j1', '2026-09-01 10:00:00');
  INSERT INTO journey_travellers (id, journey_id, name, sync_id, uid) VALUES (1, 1, 'Anna', 't1', 'anna');
  PRAGMA foreign_keys = OFF;
  INSERT INTO journey_documents (id, journey_id, traveller_id, kind, title, file_name, sync_id)
    VALUES (1, 1, NULL, 'other', 'Map', 'm.pdf', 'd1'), (2, 1, 1, 'ticket', 'Ticket', 't.pdf', 'd2'), (3, 1, 99, 'ticket', 'Of one who left', 'o.pdf', 'd3');
  INSERT INTO journey_documents (id, journey_id, traveller_id, kind, title, file_name, sync_id, uploader_uid, cloud_path)
    VALUES (4, 1, NULL, 'booking', 'Villa, from an earlier sharing', 'v.pdf', 'd4', 'ben', NULL), (5, 1, NULL, 'booking', 'Shared now', 's.pdf', 'd5', 'ben', 'shared/j1/me/all/d5.pdf');
  PRAGMA user_version = 7;
`;

test('a phone at version 7 keeps its trips, renames a friend and still pulls', async () => {
  phone.installed = VERSION_7;
  assert.deepEqual((await getAllJourneys()).map((j) => j.title), ['Vietnam']);

  // The document of a traveller a pull had removed belongs to nobody here, not to everyone.
  const documents = (await getJourneyDocuments(1)).sort((a, b) => a.id - b.id);
  assert.deepEqual(documents.slice(0, 3).map((d) => [d.traveller_id, d.former_traveller]), [[null, null], [1, null], [null, '99']]);
  // A friend's from a sharing that is over is ours to share again; one that is shared right now stays theirs.
  assert.deepEqual(documents.slice(3).map((d) => d.uploader_uid), [null, 'ben']);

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

test('a visa from before keeps its data and can hold a document, which no sync touches', async () => {
  assert.equal((await getUserVisaBySyncId('v1'))!.file_name, null);
  await setUserVisaFile(1, { name: 'visa.pdf', mime: 'application/pdf' });
  const cloud = {
    sync_id: 'v1', country_code: 'VN', valid_from: '2027-01-10', valid_to: '2027-04-09',
    max_days_per_stay: null, max_days_per_window: null, window_days: null, entries_allowed: 'multiple' as const, notes: null,
  };
  assert.equal(await upsertUserVisaFromCloud({ ...cloud, label: 'Renamed', updated_at: '2098-01-01T00:00:00.000Z', deleted: false }), null);
  const visa = (await getUserVisaById(1))!;
  assert.deepEqual([visa.label, visa.file_name, visa.file_mime], ['Renamed', 'visa.pdf', 'application/pdf']);
  // Deleted on another phone: the row goes, and its file is named so it can go too.
  assert.equal(await upsertUserVisaFromCloud({ ...cloud, label: 'Renamed', updated_at: '2099-01-01T00:00:00.000Z', deleted: true }), 'visa.pdf');
  assert.equal(await getUserVisaById(1), null);
});

test('editing a visa keeps its document', async () => {
  const id = await insertUserVisa({ country_code: 'TH', label: 'DTV', valid_from: '2027-01-01', valid_to: '2031-12-31' });
  await setUserVisaFile(id, { name: 'dtv.jpg', mime: 'image/jpeg' });
  await updateUserVisa(id, { country_code: 'TH', label: 'DTV 2', valid_from: '2027-01-01', valid_to: '2031-12-31' });
  assert.equal((await getUserVisaById(id))!.file_name, 'dtv.jpg');
});

test('visas on trips: only the own ones, and only while the trip is not over', async () => {
  const today = '2026-12-28';
  const database = (await getDatabase()) as unknown as { execAsync: (sql: string) => Promise<void> };
  await database.execAsync(`
    INSERT INTO journeys (id, title, sync_id, shared_owner_uid) VALUES (10, 'Mine', 'j10', NULL), (11, 'Over', 'j11', NULL), (12, 'Theirs', 'j12', 'ben'), (13, 'Alone', 'j13', NULL), (14, 'Together', 'j14', NULL);
    INSERT INTO journey_legs (journey_id, city, country, country_code, start_date, end_date, sync_id) VALUES
      (10, 'Hanoi', 'Vietnam', 'VN', '2027-01-20', '2027-02-01', 'l1'), (10, 'Hue', 'Vietnam', 'VN', '2027-02-01', '2027-02-05', 'l2'),
      (11, 'Hanoi', 'Vietnam', 'VN', '2026-01-20', '2026-02-01', 'l3'), (12, 'Hanoi', 'Vietnam', 'VN', '2027-01-20', '2027-02-01', 'l4');
    INSERT INTO journey_travellers (id, journey_id, name, sort_order, sync_id, uid) VALUES
      (100, 10, 'You', 0, 't100', NULL), (101, 10, 'Ben', 1, 't101', 'ben'), (110, 11, 'You', 0, 't110', NULL),
      (120, 12, 'Ben', 0, 't120', 'ben'), (121, 12, 'Me', 1, 't121', 'me'), (130, 13, 'You', 0, 't130', NULL),
      (140, 14, 'You', 0, 't140', NULL), (141, 14, 'Ben', 1, 't141', NULL);
    INSERT INTO journey_documents (journey_id, traveller_id, kind, title, file_name, sync_id) VALUES
      (10, 100, 'visa', 'mine', 'a', 'd100'), (10, 101, 'visa', 'of a friend', 'b', 'd101'), (10, 100, 'ticket', 'no visa', 'c', 'd102'),
      (11, 110, 'visa', 'over', 'd', 'd103'), (12, 120, 'visa', 'of the owner', 'e', 'd104'), (12, 121, 'visa', 'mine on theirs', 'f', 'd105'),
      (13, NULL, 'visa', 'alone, for everyone', 'g', 'd106'), (14, NULL, 'visa', 'for everyone', 'h', 'd107');
  `);
  const found = await getTripVisaDocuments('me', today);
  assert.deepEqual(found.map((d) => d.title).sort(), ['alone, for everyone', 'mine', 'mine on theirs']);
  const mine = found.find((d) => d.title === 'mine')!;
  assert.deepEqual([mine.journey_title, mine.journey_countries], ['Mine', 'VN']);
});
