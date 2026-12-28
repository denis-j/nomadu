import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { assumeBooked, decide, planRepair, type Booked, type Candidate, type CurrentTrip, type Place } from '../../lib/tracking';

const place = (city: string, country: string, countryCode: string, latitude: number, longitude: number): Place =>
  ({ city, country, countryCode, latitude, longitude });
const BANGKOK = place('Bangkok', 'Thailand', 'TH', 13.75, 100.5);
const HANOI = place('Hanoi', 'Vietnam', 'VN', 21.03, 105.85);
const LISBON = place('Lisbon', 'Portugal', 'PT', 38.72, -9.14);

/** The part of lib/location.ts that applies a decision, over a plain list of entries. */
class Phone {
  rows: CurrentTrip[] = [];
  private nextId = 1;
  private pending: Candidate | null = null;
  private lastFixAt: number | null = null;
  booked: Booked | null = null;

  add(p: Place, start_date: string, end_date: string | null): CurrentTrip {
    const row = { id: this.nextId++, city: p.city, country: p.country, country_code: p.countryCode, latitude: p.latitude, longitude: p.longitude, start_date, end_date };
    this.rows.push(row);
    return row;
  }

  private current(): CurrentTrip | null {
    const rank = (t: CurrentTrip) => `${t.end_date === null ? 1 : 0}${t.start_date}${String(t.id).padStart(6, '0')}`;
    return [...this.rows].sort((a, b) => rank(b).localeCompare(rank(a)))[0] ?? null;
  }

  private moveEnd(id: number, date: string): void {
    const row = this.rows.find((r) => r.id === id)!;
    if (row.end_date === null || row.end_date < date) row.end_date = date;
  }

  private open(p: Place, start: string, seenOn: string): Booked {
    const row = this.add(p, start, null);
    if (start < seenOn) this.moveEnd(row.id, seenOn);
    return { tripId: row.id, endDate: row.end_date };
  }

  see(p: Place, day: string, hour = 9): void {
    const [y, m, d] = day.split('-').map(Number);
    const fix = { latitude: p.latitude, longitude: p.longitude, accuracy: 50, timestamp: new Date(y, m - 1, d, hour).getTime() };
    const current = this.current();
    const before = current?.end_date ?? null;
    this.booked ??= assumeBooked(current, this.lastFixAt);
    const { decision, pending } = decide({ current, place: p, fix, pending: this.pending, lastFixAt: this.lastFixAt, booked: this.booked });
    if (decision.kind === 'start') {
      this.booked = this.open(p, decision.date, day);
    } else if (decision.kind === 'switch') {
      this.moveEnd(decision.closeTripId, decision.closeDate);
      this.booked = this.open(p, decision.startDate, day);
    } else if (decision.kind === 'extend') {
      this.moveEnd(decision.tripId, decision.date);
      if (!before || before < decision.date) this.booked = { tripId: decision.tripId, endDate: decision.date };
    }
    this.pending = pending;
    this.lastFixAt = fix.timestamp;
  }

  daily(p: Place, from: string, to: string): void {
    const [y, m, d] = from.split('-').map(Number);
    for (let i = 0; ; i++) {
      const day = new Date(y, m - 1, d + i, 12);
      const ymd = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
      if (ymd > to) return;
      this.see(p, ymd);
    }
  }

  get timeline(): string[] {
    return this.rows.map((r) => `${r.city} ${r.start_date}..${r.end_date ?? ''}`);
  }
}

describe('a finished stay keeps its last day', () => {
  test('an old import, then the first checks somewhere else', () => {
    const phone = new Phone();
    phone.add(HANOI, '2026-05-03', '2026-05-17');
    phone.see(BANGKOK, '2026-12-26', 9);
    phone.see(BANGKOK, '2026-12-26', 10);
    assert.deepEqual(phone.timeline, ['Hanoi 2026-05-03..2026-05-17', 'Bangkok 2026-12-26..2026-12-26']);
  });

  test('back in the same city months later', () => {
    const phone = new Phone();
    phone.add(BANGKOK, '2026-01-05', '2026-01-20');
    phone.see(BANGKOK, '2026-12-26');
    assert.deepEqual(phone.timeline, ['Bangkok 2026-01-05..2026-01-20', 'Bangkok 2026-12-26..']);
  });

  test('the current entry is deleted: the one before it is not stretched', () => {
    for (const [end, deletedOn] of [['2026-10-05', '2026-12-21'], ['2026-12-12', '2026-12-21']]) {
      const phone = new Phone();
      phone.daily(HANOI, '2026-09-20', end);
      phone.see(BANGKOK, end, 18);
      phone.daily(BANGKOK, end, deletedOn);
      phone.rows.pop();
      phone.see(BANGKOK, deletedOn, 15);
      phone.see(BANGKOK, deletedOn, 16);
      assert.equal(phone.timeline[0], `Hanoi 2026-09-20..${end}`);
      assert.match(phone.timeline[1], /^Bangkok 2026-12-21/);
    }
  });

  test('a corrected last day is not undone by the next check elsewhere', () => {
    const phone = new Phone();
    phone.daily(BANGKOK, '2026-12-01', '2026-12-20');
    phone.rows[0].end_date = '2026-12-15';
    phone.see(HANOI, '2026-12-20', 18);
    phone.see(HANOI, '2026-12-20', 19);
    assert.deepEqual(phone.timeline, ['Bangkok 2026-12-01..2026-12-15', 'Hanoi 2026-12-20..']);
  });

  test('an entered last day from a few days ago stays, there and elsewhere', () => {
    const there = new Phone();
    there.add(BANGKOK, '2026-12-01', '2026-12-20');
    there.see(BANGKOK, '2026-12-24');
    assert.deepEqual(there.timeline, ['Bangkok 2026-12-01..2026-12-20', 'Bangkok 2026-12-24..']);

    const elsewhere = new Phone();
    elsewhere.add(BANGKOK, '2026-12-01', '2026-12-20');
    elsewhere.see(HANOI, '2026-12-24', 9);
    elsewhere.see(HANOI, '2026-12-24', 10);
    assert.deepEqual(elsewhere.timeline, ['Bangkok 2026-12-01..2026-12-20', 'Hanoi 2026-12-24..']);
  });
});

describe('a stay seen on one day only', () => {
  test('is one day long when the next check comes months later', () => {
    const elsewhere = new Phone();
    elsewhere.see(LISBON, '2026-05-05');
    elsewhere.see(BANGKOK, '2026-12-26', 9);
    elsewhere.see(BANGKOK, '2026-12-26', 10);
    assert.deepEqual(elsewhere.timeline, ['Lisbon 2026-05-05..2026-05-05', 'Bangkok 2026-12-26..2026-12-26']);

    const there = new Phone();
    there.see(LISBON, '2026-05-05');
    there.see(LISBON, '2026-12-26');
    assert.deepEqual(there.timeline, ['Lisbon 2026-05-05..2026-05-05', 'Lisbon 2026-12-26..']);
  });

  test('also after a move that was confirmed on the arrival day', () => {
    const phone = new Phone();
    phone.daily(BANGKOK, '2026-09-01', '2026-09-30');
    phone.see(HANOI, '2026-10-01', 9);
    phone.see(HANOI, '2026-10-01', 10);
    phone.see(LISBON, '2026-12-26', 9);
    assert.deepEqual(phone.timeline, ['Bangkok 2026-09-01..2026-10-01', 'Hanoi 2026-10-01..2026-10-01', 'Lisbon 2026-12-26..']);
  });

  test('installed before the stay was recorded', () => {
    const phone = new Phone();
    phone.see(LISBON, '2026-05-05');
    phone.booked = null;
    phone.see(LISBON, '2026-12-26');
    assert.deepEqual(phone.timeline, ['Lisbon 2026-05-05..2026-05-05', 'Lisbon 2026-12-26..']);
  });

  test('within two weeks it is still closed on the travel day', () => {
    const phone = new Phone();
    phone.see(LISBON, '2026-05-05');
    phone.see(BANGKOK, '2026-05-12', 9);
    phone.see(BANGKOK, '2026-05-12', 10);
    assert.deepEqual(phone.timeline, ['Lisbon 2026-05-05..2026-05-12', 'Bangkok 2026-05-12..']);
  });
});

describe('a new place seen for the second time', () => {
  test('days later: the days in between belong to it, also after a long silence', () => {
    const phone = new Phone();
    phone.daily(BANGKOK, '2026-12-01', '2026-12-05');
    phone.see(HANOI, '2026-12-06');
    phone.see(HANOI, '2026-12-14');
    assert.equal(phone.timeline[1], 'Hanoi 2026-12-06..2026-12-14');
    phone.see(HANOI, '2026-12-26');
    assert.deepEqual(phone.timeline, ['Bangkok 2026-12-01..2026-12-06', 'Hanoi 2026-12-06..2026-12-26']);
  });

  test('months later: the first time does not count', () => {
    const phone = new Phone();
    phone.daily(BANGKOK, '2026-10-01', '2026-10-05');
    phone.see(HANOI, '2026-10-10');
    phone.see(HANOI, '2026-12-26');
    assert.deepEqual(phone.timeline, ['Bangkok 2026-10-01..2026-10-05', 'Hanoi 2026-12-26..']);
  });
});

describe('a tracked stay goes on', () => {
  test('seven weeks of daily checks are one entry', () => {
    const phone = new Phone();
    phone.daily(BANGKOK, '2026-11-01', '2026-12-20');
    assert.deepEqual(phone.timeline, ['Bangkok 2026-11-01..2026-12-20']);
  });

  test('phone off for five days in the same city', () => {
    const phone = new Phone();
    phone.daily(BANGKOK, '2026-12-01', '2026-12-10');
    phone.daily(BANGKOK, '2026-12-16', '2026-12-18');
    assert.deepEqual(phone.timeline, ['Bangkok 2026-12-01..2026-12-18']);
  });

  test('exactly 14 days without a fix still count, 15 do not', () => {
    for (const [back, entries] of [['2026-12-25', 1], ['2026-12-26', 2]] as const) {
      const phone = new Phone();
      phone.daily(BANGKOK, '2026-12-01', '2026-12-10');
      phone.see(BANGKOK, back);
      assert.equal(phone.rows.length, entries);
    }
  });

  test('a lagging last day is moved to the travel day', () => {
    const phone = new Phone();
    phone.daily(BANGKOK, '2026-12-01', '2026-12-10');
    phone.see(HANOI, '2026-12-13', 9);
    phone.see(HANOI, '2026-12-13', 10);
    assert.deepEqual(phone.timeline, ['Bangkok 2026-12-01..2026-12-13', 'Hanoi 2026-12-13..']);
  });

  test('also right after the update, when nothing was recorded yet', () => {
    const phone = new Phone();
    phone.daily(BANGKOK, '2026-12-01', '2026-12-10');
    phone.booked = null;
    phone.see(HANOI, '2026-12-13', 9);
    phone.see(HANOI, '2026-12-13', 10);
    assert.equal(phone.timeline[0], 'Bangkok 2026-12-01..2026-12-13');
  });

  test('and when the last fix before the update did not move the day', () => {
    const at = (day: number) => new Date(2026, 11, day, 12).getTime();
    const stay = (end_date: string | null): CurrentTrip => ({ id: 1, city: 'Bangkok', country: 'Thailand', country_code: 'TH', latitude: null, longitude: null, start_date: '2026-12-01', end_date });
    assert.equal(assumeBooked(stay('2026-12-05'), at(7)).tripId, 1, 'offline for two days');
    // Weeks later it is over, a last day still to come was entered, and an open entry is left open.
    assert.equal(assumeBooked(stay('2026-12-05'), at(26)).tripId, 0);
    assert.equal(assumeBooked(stay('2026-12-09'), at(7)).tripId, 0);
    assert.equal(assumeBooked(stay(null), at(7)).tripId, 0);
  });

  test('a "still traveling" entry stays open until the next place', () => {
    const phone = new Phone();
    phone.add(BANGKOK, '2026-11-10', null);
    phone.daily(BANGKOK, '2026-12-01', '2026-12-03');
    assert.deepEqual(phone.timeline, ['Bangkok 2026-11-10..']);
    phone.see(HANOI, '2026-12-05', 9);
    phone.see(HANOI, '2026-12-05', 10);
    assert.deepEqual(phone.timeline, ['Bangkok 2026-11-10..2026-12-05', 'Hanoi 2026-12-05..']);
  });
});

describe('tidying up', () => {
  const row = (id: number, p: Place, start_date: string, end_date: string | null) =>
    ({ id, city: p.city, country_code: p.countryCode, latitude: p.latitude, longitude: p.longitude, start_date, end_date });
  const PATTAYA = place('Pattaya', 'Thailand', 'TH', 12.93, 100.88);

  test('a day across the border stays: it is a new entry, not a wrong fix', () => {
    const trips = [row(1, BANGKOK, '2026-10-01', '2026-11-10'), row(2, HANOI, '2026-11-10', '2026-11-10'), row(3, BANGKOK, '2026-11-10', '2026-11-29')];
    assert.deepEqual(planRepair(trips, '2026-12-01').remove, []);
  });

  test('a flight day alternating between two countries is cleaned up', () => {
    const day = '2026-09-12';
    const trips = [row(1, BANGKOK, '2026-08-01', day)];
    for (let i = 0; i < 8; i++) trips.push(row(2 + i, i % 2 ? BANGKOK : HANOI, day, day));
    trips.push(row(10, HANOI, day, null));
    const { remove, extend } = planRepair(trips, '2026-09-20');
    assert.deepEqual([...remove].sort((a, b) => a - b), [2, 3, 4, 5, 6, 7, 8, 9]);
    assert.ok(extend.every((e) => e.id === 1 && e.end_date === day));
  });

  test('a border day read several times keeps one crossing', () => {
    const day = '2026-11-10';
    const trips = [
      row(1, BANGKOK, '2026-10-01', day), row(2, HANOI, day, day), row(3, BANGKOK, day, day),
      row(4, HANOI, day, day), row(5, BANGKOK, day, '2026-11-29'),
    ];
    const { remove, extend } = planRepair(trips, '2026-12-01');
    const left = trips.filter((t) => !remove.includes(t.id)).map((t) => t.city);
    assert.deepEqual(left, ['Bangkok', 'Hanoi', 'Bangkok']);
    assert.ok(extend.every((e) => e.id !== 1 || e.end_date === day));
  });

  test('a one-day jump inside the country is still offered', () => {
    const trips = [row(1, BANGKOK, '2026-10-01', '2026-11-10'), row(2, PATTAYA, '2026-11-10', '2026-11-10'), row(3, BANGKOK, '2026-11-10', '2026-11-29')];
    assert.ok(planRepair(trips, '2026-12-01').remove.includes(2));
  });
});
