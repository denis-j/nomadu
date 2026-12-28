import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';

// eslint-disable-next-line import/no-unresolved -- mapped by scripts/test.mjs
import { foregroundLocationCheck } from '@app/location';
import { applyTripRepair, getAllTrips, getAllTripsRaw, getCurrentTrip, getFirstVisit, getTripsByCity, insertTripManual, updateTripEndDate, updateTripGroup, upsertTripFromCloud, wipeLocalDatabase } from '../../lib/database';
import { planRepair } from '../../lib/tracking';
import { phone } from './fakePhone';

const BANGKOK = { latitude: 13.75, longitude: 100.5, city: 'Bangkok', isoCountryCode: 'TH' };
const HANOI = { latitude: 21.03, longitude: 105.85, city: 'Hanoi', isoCountryCode: 'VN' };
type Spot = typeof BANGKOK;

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();

/** Opens the app in December 2026. Offline there is a position but no city for it. */
async function open(spot: Spot, day: number, hour = 9, online = true): Promise<boolean> {
  mock.timers.setTime(at(day, hour));
  phone.position = { coords: { latitude: spot.latitude, longitude: spot.longitude, accuracy: 50 }, timestamp: at(day, hour) };
  phone.geocoded = online ? { city: spot.city, isoCountryCode: spot.isoCountryCode } : null;
  return foregroundLocationCheck();
}

async function daily(spot: Spot, from: number, to: number): Promise<void> {
  for (let day = from; day <= to; day++) await open(spot, day);
}

/** The edit sheet of the running entry, saved with this last day. */
async function saveEnd(end: string | null): Promise<void> {
  const trip = await getCurrentTrip();
  assert.ok(trip);
  await updateTripGroup(trip.id, trip.city, trip.country, trip.country_code, trip.start_date, end, trip.latitude, trip.longitude);
}

const timeline = async () => (await getAllTripsRaw()).map((t) => `${t.city} ${t.start_date}..${t.end_date ?? ''}`);

beforeEach(async () => {
  mock.timers.enable({ apis: ['Date'], now: at(1, 9) });
  mock.method(globalThis, 'fetch', async () => {
    throw new Error('offline');
  });
  phone.storage.clear();
  await wipeLocalDatabase();
});
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

describe('"still traveling" turned off, with today as the last day', () => {
  test('the next check elsewhere does not move it', async () => {
    await daily(BANGKOK, 1, 20);
    await saveEnd('2026-12-20');
    await open(BANGKOK, 20, 18);
    await open(HANOI, 28, 9);
    await open(HANOI, 28, 10);
    assert.deepEqual(await timeline(), ['Bangkok 2026-12-01..2026-12-20', 'Hanoi 2026-12-28..']);
  });

  test('nor does travelling on the next day', async () => {
    await daily(BANGKOK, 1, 20);
    await saveEnd('2026-12-20');
    await open(HANOI, 21, 9);
    await open(HANOI, 21, 10);
    assert.deepEqual(await timeline(), ['Bangkok 2026-12-01..2026-12-20', 'Hanoi 2026-12-21..']);
  });

  test('back in the same city a week later is a new entry', async () => {
    await daily(BANGKOK, 1, 20);
    await saveEnd('2026-12-20');
    await open(BANGKOK, 28);
    assert.deepEqual(await timeline(), ['Bangkok 2026-12-01..2026-12-20', 'Bangkok 2026-12-28..']);
  });
});

test('left on "still traveling", the entry stays open', async () => {
  await open(BANGKOK, 1);
  await saveEnd(null);
  await daily(BANGKOK, 2, 5);
  assert.deepEqual(await timeline(), ['Bangkok 2026-12-01..']);
});

describe('whether today is booked', () => {
  test('not without a network, and the same position counts once it is back', async () => {
    await daily(BANGKOK, 1, 10);
    assert.equal(await open(BANGKOK, 11, 9, false), false);
    assert.deepEqual(await timeline(), ['Bangkok 2026-12-01..2026-12-10']);

    mock.timers.setTime(at(11, 9, 5));
    phone.geocoded = BANGKOK;
    assert.equal(await foregroundLocationCheck(), true);
    assert.deepEqual(await timeline(), ['Bangkok 2026-12-01..2026-12-11']);
    // Once more with the cached position: nothing new, but today is there.
    assert.equal(await foregroundLocationCheck(), true);
  });

  test('not while a new place waits for its second sighting', async () => {
    await daily(BANGKOK, 1, 10);
    assert.equal(await open(HANOI, 11, 9), false);
    assert.equal(await foregroundLocationCheck(), false);
    assert.equal(await open(HANOI, 11, 10), true);
  });

  test('not by a position from before midnight', async () => {
    await open(BANGKOK, 10, 23);
    mock.timers.setTime(at(11, 0, 5));
    assert.equal(await foregroundLocationCheck(), false);
  });
});

describe('an entry only looks newer when something changed', () => {
  test('not after another check at a place left on "still traveling"', async () => {
    await open(BANGKOK, 1);
    await saveEnd(null);
    const before = await getCurrentTrip();
    await daily(BANGKOK, 2, 5);
    assert.deepEqual(await getCurrentTrip(), before);
  });

  test('not when the last day is already there, or later', async () => {
    const id = await insertTripManual('Bangkok', 'Thailand', 'TH', '2026-11-01', '2026-11-20');
    const [before] = await getAllTripsRaw();
    await updateTripEndDate(id, '2026-11-20');
    await updateTripEndDate(id, '2026-11-12');
    assert.deepEqual(await getAllTripsRaw(), [before]);
    await updateTripEndDate(id, '2026-11-21');
    assert.equal((await getAllTripsRaw())[0].end_date, '2026-11-21');
  });
});

describe('tidied up while tracking carries the stay', () => {
  const tidy = async (day: number) => applyTripRepair(planRepair(await getAllTripsRaw(), `2026-12-${String(day).padStart(2, '0')}`));

  test('the entry that takes it in goes on, days without a fix included', async () => {
    await daily(BANGKOK, 6, 8);
    await insertTripManual('Bangkok', 'Thailand', 'TH', '2026-12-01', '2026-12-05', 13.75, 100.5);
    await tidy(8);
    assert.deepEqual(await timeline(), ['Bangkok 2026-12-01..2026-12-08']);
    await open(BANGKOK, 12);
    assert.deepEqual(await timeline(), ['Bangkok 2026-12-01..2026-12-12']);
    await open(HANOI, 15, 9);
    await open(HANOI, 15, 10);
    assert.deepEqual((await timeline()).sort(), ['Bangkok 2026-12-01..2026-12-15', 'Hanoi 2026-12-15..']);
  });

  test('a later last day that was entered stays', async () => {
    await daily(BANGKOK, 6, 8);
    await insertTripManual('Bangkok', 'Thailand', 'TH', '2026-12-01', '2026-12-10', 13.75, 100.5);
    await tidy(8);
    await open(BANGKOK, 15);
    assert.deepEqual((await timeline()).sort(), ['Bangkok 2026-12-01..2026-12-10', 'Bangkok 2026-12-15..']);
  });
});

describe('what the lists show', () => {
  test('days are whole calendar days, open stays up to today', async () => {
    mock.timers.setTime(at(26, 23, 50));
    await insertTripManual('Lisbon', 'Portugal', 'PT', '2026-10-20', '2026-10-31');
    await insertTripManual('Bangkok', 'Thailand', 'TH', '2026-12-01', null);
    const days = Object.fromEntries((await getAllTrips()).map((t) => [t.city, t.days]));
    assert.deepEqual(days, { Lisbon: 12, Bangkok: 26 });
    assert.equal((await getTripsByCity('Bangkok', 'TH'))[0].days, 26);
  });

  test('the first stay in a country, however the code is written', async () => {
    await insertTripManual('Porto', 'Portugal', 'PT', '2026-03-02', '2026-03-05');
    await insertTripManual('Lisbon', 'Portugal', 'PT', '2025-05-01', '2025-05-09');
    assert.equal(await getFirstVisit('pt'), '2025-05-01');
    assert.equal(await getFirstVisit('JP'), null);
  });
});

describe('a stay corrected elsewhere while tracking moved its last day here', () => {
  const STAY = {
    sync_id: 'b1', city: 'Bangkok', country: 'Thailand', country_code: 'TH', latitude: null, longitude: null,
    start_date: '2026-12-01', end_date: '2026-12-04' as string | null, days: 4, updated_at: '2026-12-04T10:00:00.000Z', deleted: false,
  };
  /** In step with the cloud on the 4th, seen here again on the 5th, and edited there in between. */
  async function corrected(edit: Partial<typeof STAY>): Promise<string[]> {
    await upsertTripFromCloud(STAY);
    mock.timers.setTime(at(5, 9));
    await updateTripEndDate((await getAllTripsRaw())[0].id, '2026-12-05');
    const theirs = { ...STAY, ...edit, updated_at: new Date(at(5, 8)).toISOString() };
    await upsertTripFromCloud(theirs);
    const once = await timeline();
    // The same document again, as a pull with some overlap reads it.
    await upsertTripFromCloud(theirs);
    assert.deepEqual(await timeline(), once);
    return once;
  }

  test('both count', async () => {
    assert.deepEqual(await corrected({ city: 'Nonthaburi', start_date: '2026-11-28' }), ['Nonthaburi 2026-11-28..2026-12-05']);
    // Newer than the correction, so that the push sends it.
    assert.equal((await getAllTripsRaw())[0].updated_at, new Date(at(5, 9)).toISOString());
  });
  test('a last day taken back or a deletion stays', async () => {
    assert.deepEqual(await corrected({ end_date: '2026-12-02', days: 2 }), ['Bangkok 2026-12-01..2026-12-02']);
    await wipeLocalDatabase();
    assert.deepEqual(await corrected({ end_date: null }), ['Bangkok 2026-12-01..']);
    await wipeLocalDatabase();
    assert.deepEqual(await corrected({ deleted: true }), []);
  });
  test('an edit made here afterwards is the newer one', async () => {
    await upsertTripFromCloud(STAY);
    const [{ id }] = await getAllTripsRaw();
    await updateTripEndDate(id, '2026-12-05');
    await updateTripGroup(id, 'Hua Hin', 'Thailand', 'TH', '2026-12-01', '2026-12-05');
    await upsertTripFromCloud({ ...STAY, city: 'Nonthaburi', updated_at: '2026-12-04T11:00:00.000Z' });
    assert.deepEqual(await timeline(), ['Hua Hin 2026-12-01..2026-12-05']);
  });
});
