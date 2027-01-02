import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { addOption, createPlan, saveBooking, setStatus, type AccommodationPlan } from '../../lib/accommodationModel';
import type { ExpenseCategory } from '../../lib/expenseModel';
import { paidStays, stayExpenseId } from '../../lib/paidStays';

const stops = [
  { sync_id: 's1', start_date: '2027-02-01', end_date: '2027-02-14' },
  { sync_id: 's2', start_date: '2027-02-15', end_date: '2027-02-28' },
  // Not synced yet: nothing can point to it.
  { sync_id: null, start_date: '2027-03-01', end_date: '2027-03-02' },
];
const planAt = (i: number) => createPlan('j1', { id: stops[i].sync_id!, start_date: stops[i].start_date, end_date: stops[i].end_date });
const booked = (i: number, id: string, name: string, booking: object) => saveBooking(addOption(planAt(i), { name }, id), { option_id: id, ...booking });
const flat = booked(1, 'a', 'Wohnung im Bairro Alto', { price: 1040, currency: 'EUR' });
const plans = (...list: AccommodationPlan[]) => new Map(list.map((p) => [p.stop_id, p]));
const stay: { id: string; category: ExpenseCategory; stop_id: string | null; amount: number; currency: string; deleted: boolean } = { id: 'e1', category: 'stay', stop_id: 's2', amount: 1040, currency: 'EUR', deleted: false };

describe('paid stays among the expenses', () => {
  test('a booked place with a price is offered with its name, its sum and its stop', () => {
    assert.deepEqual(paidStays(stops, plans(flat), []), [{ key: 's2:a', stop_id: 's2', name: 'Wohnung im Bairro Alto', amount: 1040, currency: 'EUR' }]);
  });
  test('several come in the order of the stops, a booking without a place has no name', () => {
    const first = saveBooking(planAt(0), { price: 300, currency: 'THB' });
    assert.deepEqual(paidStays(stops, plans(flat, first), []).map((s) => [s.stop_id, s.name]), [['s1', null], ['s2', 'Wohnung im Bairro Alto']]);
  });
  test('nothing without a price, for nothing, only saved, or cancelled', () => {
    for (const plan of [
      booked(1, 'a', 'Loft', {}),
      booked(1, 'a', 'Loft', { price: 0, currency: 'EUR' }),
      addOption(planAt(1), { name: 'Loft', total_price: 900, currency: 'EUR' }, 'a'),
      setStatus(flat, 'cancelled'),
    ]) assert.deepEqual(paidStays(stops, plans(plan), []), []);
  });
  test('a stay filed at the stop ends the offer, whatever it cost; a deleted one or a dinner does not', () => {
    assert.equal(paidStays(stops, plans(flat), [{ ...stay, amount: 520 }]).length, 0);
    assert.equal(paidStays(stops, plans(flat), [{ ...stay, deleted: true }]).length, 1);
    assert.equal(paidStays(stops, plans(flat), [{ ...stay, category: 'food' }]).length, 1);
  });
  test('the same sum without a stop, or at another one, is the stay, paid ahead', () => {
    assert.equal(paidStays(stops, plans(flat), [{ ...stay, stop_id: null }]).length, 0);
    assert.equal(paidStays(stops, plans(flat), [{ ...stay, stop_id: 'removed' }]).length, 0);
    assert.equal(paidStays(stops, plans(flat), [{ ...stay, stop_id: null, currency: 'USD' }]).length, 1);
    assert.equal(paidStays(stops, plans(flat), [{ ...stay, stop_id: null, amount: 80 }]).length, 1);
    assert.equal(paidStays(stops, plans(flat), [{ ...stay, stop_id: 's1' }]).length, 0);
    assert.equal(paidStays(stops, plans(flat), [{ ...stay, stop_id: 's1', category: 'other' }]).length, 1);
  });
  test('paid ahead at a stop that has its own bed: that one is still to be filed', () => {
    const first = booked(0, 'b', 'Hotel', { price: 300, currency: 'EUR' });
    const offered = (...list: (typeof stay)[]) => paidStays(stops, plans(first, flat), list).map((s) => s.stop_id);
    assert.deepEqual(offered({ ...stay, stop_id: 's1' }), ['s1']);
    assert.deepEqual(offered({ ...stay, stop_id: 's1' }, { ...stay, stop_id: 's1', amount: 300 }), []);
    assert.deepEqual(offered({ ...stay, stop_id: 's1', amount: 280 }), ['s2']);
  });
  test('two stays of the same sum are two: one filed at its stop leaves the other', () => {
    const twin = booked(0, 'b', 'Hotel', { price: 1040, currency: 'EUR' });
    assert.deepEqual(paidStays(stops, plans(twin, flat), [{ ...stay, stop_id: 's1' }]).map((s) => s.stop_id), ['s2']);
  });
  test('its name alone does not say what it is: the very sum at the stop counts as "other" too', () => {
    assert.equal(paidStays(stops, plans(flat), [{ ...stay, category: 'other' }]).length, 0);
    assert.equal(paidStays(stops, plans(flat), [{ ...stay, category: 'other', amount: 80 }]).length, 1);
    assert.equal(paidStays(stops, plans(flat), [{ ...stay, category: 'other', stop_id: null }]).length, 1);
  });
  test('waved away it stays away, until another place is booked there', () => {
    assert.equal(paidStays(stops, plans(flat), [], ['s2:a']).length, 0);
    assert.equal(paidStays(stops, plans(booked(1, 'b', 'Hotel', { price: 700, currency: 'EUR' })), [], ['s2:a']).length, 1);
  });
  test('one taken over from here counts for its stop and no other, wherever it was moved and whatever was changed', () => {
    const first = saveBooking(planAt(0), { price: 300, currency: 'THB' });
    const taken = { ...stay, id: stayExpenseId('s2'), stop_id: 's1', category: 'other' as const, amount: 999 };
    assert.deepEqual(paidStays(stops, plans(flat, first), [taken]).map((s) => s.stop_id), ['s1']);
    assert.equal(paidStays(stops, plans(flat), [{ ...taken, deleted: true }]).length, 1);
  });
});
