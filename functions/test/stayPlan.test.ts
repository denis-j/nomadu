import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { addOption, createPlan, saveBooking, selectOption, setStatus, updatePlan, type AccommodationPlan } from '../../lib/accommodationModel';
import {
  addPlace, bedCount, bookOption, editBooking, editPlace, exactAddress, fileNewPlace, hasDetails, isBooked, openingStop, orderPlaces, placeInput, platformOf, shownPlaces, stopToFill, totalPrice, tripStays, touched, unbook, withPictures, withSeen, withoutPlace,
  type BookingFields, type PlaceFields,
} from '../../lib/stayPlan';
import { previewImage } from '../../lib/linkPreview';
import { emptyFacts } from '../../lib/stayFinder';

const NOW = '2027-01-01T12:00:00.000Z';
const stop = { id: 's1', start_date: '2027-02-15', end_date: '2027-02-28' };
const empty = createPlan('j1', stop);
const loft = { name: 'Loft', platform: 'Airbnb', url: 'https://www.airbnb.de/rooms/1', address: 'Ari, Bangkok', price_per_night: 42, currency: 'EUR', fees: 30, rating: 4.86, review_count: 128, cancellation_policy: 'free', amenities: ['wifi'], score: 8.5, risks: 'Lärm', notes: 'nett' };
const two = addOption(addOption(empty, loft, 'a'), { name: 'Josh', address: 'Soi 4', total_price: 810, currency: 'EUR' }, 'b');
const full = { booking_reference: 'HM1', booking_url: 'https://x.com/r', price: 588, currency: 'EUR', address: 'Soi 1', check_in_info: 'Code 1234', check_out_info: '11', deposit: 100, provider_contact: 'Anna', notes: 'n', review_rating: 5, review_text: 'gut' };
const bookedA = saveBooking(two, { option_id: 'a', ...full });
const place = (p: AccommodationPlan, id: string) => p.options.find((o) => o.id === id)!;

describe('booking a place', () => {
  test('one tap says only which place it is', () => {
    const plan = bookOption(two, 'a');
    assert.equal(plan.status, 'booked');
    assert.equal(plan.selected_option_id, 'a');
    assert.equal(plan.booking!.option_id, 'a');
    assert.equal(hasDetails(plan.booking), false);
    assert.ok(isBooked(plan));
  });
  test('another place takes nothing of the first booking along', () => {
    const plan = bookOption(bookedA, 'b');
    assert.equal(plan.booking!.option_id, 'b');
    assert.equal(hasDetails(plan.booking), false);
    assert.equal(plan.status, 'booked');
    assert.equal(bookOption(setStatus(bookedA, 'completed'), 'b').status, 'booked');
  });
  test('the same place again keeps its details, also after a cancellation', () => {
    assert.equal(bookOption(bookedA, 'a').booking!.check_in_info, 'Code 1234');
    const back = bookOption(setStatus(bookedA, 'cancelled'), 'a');
    assert.equal(back.status, 'booked');
    assert.equal(back.booking!.booking_reference, 'HM1');
  });
  test('another place after a cancellation starts clean', () => {
    const plan = bookOption(setStatus(bookedA, 'cancelled'), 'b');
    assert.equal(plan.status, 'booked');
    assert.equal(hasDetails(plan.booking), false);
  });
  test('taken back, neither a pick nor a booking is left', () => {
    for (const status of ['booked', 'checked_in', 'completed'] as const) {
      const plan = unbook(setStatus(bookedA, status));
      assert.deepEqual([plan.booking, plan.selected_option_id, plan.status, plan.options.length], [null, null, 'options_available', 2]);
    }
    assert.equal(unbook(saveBooking(empty, { address: 'x' })).status, 'searching');
  });
  test('a cancelled booking is no bed, one without a place is', () => {
    assert.equal(isBooked(setStatus(bookedA, 'cancelled')), false);
    assert.equal(isBooked(two), false);
    assert.equal(isBooked(saveBooking(empty, { address: 'x' })), true);
    assert.equal(isBooked(setStatus(empty, 'checked_in')), true);
  });
});

describe('adding and removing', () => {
  test('the last place gone means looking again', () => {
    const one = addPlace(empty, loft, 'a');
    assert.equal(one.status, 'options_available');
    assert.equal(withoutPlace(one, 'a').status, 'searching');
    assert.equal(withoutPlace(setStatus(one, 'deciding'), 'a').status, 'searching');
    assert.equal(withoutPlace(two, 'a').status, 'options_available');
    assert.equal(withoutPlace(selectOption(one, 'a'), 'a').status, 'searching');
  });
  test('a place filed or booked means that one is needed', () => {
    const none = updatePlan(two, { needed: false });
    assert.equal(addPlace(none, { name: 'x' }, 'x').needed, true);
    assert.equal(bookOption(none, 'a').needed, true);
  });
  test('a plan called off comes back with a new place, its old booking does not', () => {
    assert.equal(addPlace(setStatus(empty, 'cancelled'), loft, 'a').status, 'options_available');
    const plan = addPlace(setStatus(bookedA, 'cancelled'), { name: 'Neu' }, 'c');
    assert.equal(plan.status, 'cancelled');
    assert.equal(isBooked(plan), false);
  });
  test('found and booked elsewhere in one go', () => {
    const fields: PlaceFields = { name: 'Bei Anna', url: null, address: 'Rua 1', total: { amount: 300, currency: 'EUR' }, notes: null };
    const plan = fileNewPlace(empty, 'x', fields, { booking_reference: 'R1', check_in_info: 'klingeln', check_out_info: 'bis 11 Uhr' }, NOW);
    assert.equal(plan.status, 'booked');
    assert.deepEqual([plan.booking!.option_id, plan.booking!.price, plan.booking!.currency, plan.booking!.check_in_info, plan.booking!.check_out_info], ['x', 300, 'EUR', 'klingeln', 'bis 11 Uhr']);
    assert.equal(fileNewPlace(empty, 'x', fields, null, NOW).booking, null);
    const airbnb = fileNewPlace(empty, 'x', { ...fields, url: loft.url }, { booking_reference: null, check_in_info: null, check_out_info: null }, NOW);
    assert.equal(exactAddress(airbnb.booking, place(airbnb, 'x')), 'Rua 1');
    assert.throws(() => fileNewPlace(empty, 'x', { ...fields, total: { amount: 'abc', currency: 'EUR' } }, null, NOW));
  });
});

describe('a form sends what was touched and nothing else', () => {
  const before: PlaceFields = { name: 'Loft', url: loft.url, address: loft.address, total: { amount: 588, currency: 'EUR' }, notes: 'nett' };
  test('nothing touched, nothing changed', () => {
    assert.deepEqual(touched(before, { ...before, total: { amount: 588, currency: 'EUR' } }), {});
    assert.equal(editPlace(two, 'a', {}, NOW), two);
    assert.equal(editBooking(bookedA, {}), bookedA);
  });
  test('a new name keeps everything an agent filed', () => {
    const plan = editPlace(two, 'a', touched(before, { ...before, name: 'Loft Ari' }), NOW);
    assert.deepEqual(place(plan, 'a'), { ...place(two, 'a'), name: 'Loft Ari' });
  });
  test('a new total wins over the price per night, an emptied one clears both', () => {
    const plan = editPlace(two, 'a', touched(before, { ...before, total: { amount: 500, currency: 'EUR' } }), NOW);
    assert.deepEqual([place(plan, 'a').total_price, place(plan, 'a').price_per_night, place(plan, 'a').last_checked_at], [500, null, NOW]);
    const none = editPlace(two, 'a', { total: { amount: null, currency: null } }, NOW);
    assert.deepEqual([place(none, 'a').total_price, place(none, 'a').price_per_night, place(none, 'a').fees, place(none, 'a').currency], [null, null, 30, 'EUR']);
  });
  test('another currency alone is another price', () => {
    assert.deepEqual(placeInput(touched(before, { ...before, total: { amount: 588, currency: 'USD' } }), NOW), { total_price: 588, currency: 'USD', price_per_night: null, last_checked_at: NOW });
  });
  test('the site follows the link', () => {
    assert.equal(place(editPlace(two, 'a', { url: 'https://www.booking.com/hotel/th/x.html' }, NOW), 'a').platform, 'Booking.com');
    assert.equal(place(editPlace(two, 'a', { url: null }, NOW), 'a').platform, null);
  });
  test('a booking keeps deposit, contact and review', () => {
    const fields: Partial<BookingFields> = { check_in_info: 'Code 9' };
    assert.deepEqual(editBooking(bookedA, fields).booking, { ...bookedA.booking, check_in_info: 'Code 9' });
    assert.equal(editBooking(bookedA, { paid: { amount: null, currency: null } }).booking!.price, null);
    const josh = bookOption(two, 'b');
    const gone = editBooking(josh, { address: null });
    assert.equal(exactAddress(gone.booking, place(gone, 'b')), null);
    assert.equal(place(editBooking(bookedA, { address: null }), 'a').address, 'Ari, Bangkok');
    assert.equal(editBooking(setStatus(bookedA, 'checked_in'), fields).status, 'checked_in');
  });
});

describe('reading a plan', () => {
  test('the site by its link', () => {
    const cases: [string | null, string | null][] = [
      ['https://www.airbnb.de/rooms/1', 'Airbnb'], ['https://airbnb.co.uk/rooms/1', 'Airbnb'], ['https://de.airbnb.com/rooms/1', 'Airbnb'], ['https://notairbnb.com/x', 'notairbnb.com'],
      ['https://www.booking.com/h', 'Booking.com'], ['https://m.agoda.com', 'Agoda'], ['https://hotel-josh.co.th/rooms', 'hotel-josh.co.th'], ['abc', null], [null, null],
    ];
    for (const [url, name] of cases) assert.equal(platformOf(url), name, String(url));
  });
  test('the district Airbnb gives is no address', () => {
    assert.equal(exactAddress(null, place(two, 'a')), null);
    assert.equal(exactAddress(null, place(two, 'b')), 'Soi 4');
    assert.equal(exactAddress(bookedA.booking, place(two, 'a')), 'Soi 1');
    assert.equal(exactAddress(null, null), null);
  });
  test('the price of the stay, worked out where it is not filed', () => {
    assert.deepEqual(totalPrice(place(two, 'a'), 14), { amount: 588, about: true });
    assert.deepEqual(totalPrice(place(two, 'b'), 14), { amount: 810, about: false });
    assert.equal(totalPrice(place(addOption(empty, { name: 'x' }, 'x'), 'x'), 14), null);
  });
  test('the pick first, then the cheapest, unless the prices cannot be compared', () => {
    const ids = (p: AccommodationPlan, picked: string | null = null) => orderPlaces(p.options, picked).map((o) => o.id).join('');
    const three = addOption(two, { name: 'Billig', price_per_night: 20, currency: 'EUR' }, 'c');
    assert.equal(ids(three), 'cab');
    assert.equal(ids(three, 'b'), 'bca');
    assert.equal(ids(addOption(two, { name: 'Baht', price_per_night: 900, currency: 'THB' }, 'c')), 'abc');
    assert.equal(ids(addOption(three, { name: 'ohne' }, 'd')), 'abcd');
  });
});

describe('the stops of a trip', () => {
  const s = (sync_id: string, start_date: string, end_date: string) => ({ sync_id, city: sync_id.toUpperCase(), start_date, end_date });
  const stops = [s('a', '2027-01-10', '2027-01-20'), s('b', '2027-01-20', '2027-01-30'), s('c', '2027-02-01', '2027-02-10')];
  const plans = (o: Record<string, AccommodationPlan>) => new Map(Object.entries(o));
  const at = (today: string, o = {}) => openingStop(stops, plans(o), today)?.sync_id;
  test('opens where one is, else where a bed is missing', () => {
    assert.equal(at('2027-01-01'), 'a');
    assert.equal(at('2027-01-01', { a: bookedA }), 'b');
    assert.equal(at('2027-01-01', { a: bookedA, b: updatePlan(empty, { needed: false }) }), 'c');
    assert.equal(at('2027-01-01', { a: bookedA, b: bookedA, c: bookedA }), 'a');
    assert.equal(at('2027-01-15', { a: bookedA }), 'a');
    assert.equal(at('2027-01-20'), 'b');
    assert.equal(at('2027-01-31', { c: bookedA }), 'c');
    assert.equal(at('2027-03-01'), 'c');
    assert.equal(openingStop([], plans({}), '2027-01-01'), null);
  });
  test('counts the beds', () => {
    const count = (today: string, o = {}) => bedCount(stops, plans(o), today);
    assert.deepEqual(count('2027-01-01'), { booked: 0, of: 3 });
    assert.deepEqual(count('2027-01-01', { a: bookedA, b: updatePlan(empty, { needed: false }) }), { booked: 1, of: 2 });
    assert.deepEqual(count('2027-01-25', { b: bookedA }), { booked: 1, of: 2 });
    assert.deepEqual(count('2027-03-01', { a: bookedA }), { booked: 1, of: 1 });
    assert.deepEqual(count('2027-03-01'), { booked: 0, of: 0 });
    assert.deepEqual(count('2027-01-01', { a: setStatus(bookedA, 'cancelled') }), { booked: 0, of: 3 });
  });
  test('a new place goes where a bed is missing, also where one is right now', () => {
    const fill = (today: string, o = {}) => stopToFill(stops, plans(o), today)?.sync_id;
    assert.equal(fill('2027-01-01'), 'a');
    assert.equal(fill('2027-01-15'), 'a');
    assert.equal(fill('2027-01-15', { a: bookedA }), 'b');
    assert.equal(fill('2027-01-15', { a: bookedA, b: two }), 'b');
    assert.equal(fill('2027-01-15', { a: bookedA, b: updatePlan(two, { needed: false }) }), 'c');
    assert.equal(fill('2027-01-01', { a: bookedA, b: bookedA, c: bookedA }), 'a');
    // Not the one that needs none, which "All" leaves out.
    const none = updatePlan(empty, { needed: false });
    assert.equal(fill('2027-01-01', { a: none, b: bookedA, c: bookedA }), 'b');
    assert.equal(fill('2027-01-01', { a: none, b: none, c: none }), 'a');
    assert.equal(fill('2027-03-01'), 'c');
    assert.equal(stopToFill([], plans({}), '2027-01-01'), null);
  });
  test('all stops with what there is for each', () => {
    const list = (today: string, o = {}) => tripStays(stops, plans(o), today).map((x) => `${x.stop.sync_id}:${x.kind}`).join(' ');
    const none = updatePlan(empty, { needed: false });
    assert.equal(list('2027-01-01'), 'a:open b:open c:open');
    assert.equal(list('2027-01-01', { a: bookedA, b: two, c: empty }), 'a:booked b:saved c:open');
    assert.equal(list('2027-01-01', { a: setStatus(bookedA, 'cancelled'), b: none, c: updatePlan(two, { needed: false }) }), 'a:saved c:saved');
    // Over: what was there stays to be looked at, what was missing is no longer missing.
    assert.equal(list('2027-03-01', { a: bookedA, b: two }), 'a:booked b:saved');
    assert.equal(list('2027-03-01'), '');
    assert.deepEqual(tripStays([{ ...stops[0], sync_id: null }], plans({}), '2027-01-01'), []);
  });
  test('booked, only the bed itself is shown', () => {
    const ids = (p: AccommodationPlan) => shownPlaces(p).map((o) => o.id).join('');
    assert.equal(ids(bookedA), 'a');
    assert.equal(ids(two), 'ab');
    assert.equal(ids(selectOption(two, 'b')), 'ba');
    assert.equal(ids(setStatus(bookedA, 'cancelled')), 'ab');
    assert.equal(ids(saveBooking(two, { address: 'x' })), '');
    assert.equal(ids(addPlace(bookedA, { name: 'Neu' }, 'c')), 'a');
  });
});

describe('the picture of a place', () => {
  const photo = 'https://a0.muscache.com/im/a.jpg';
  const seen = { 1: { ...emptyFacts('1'), photo, latitude: 13.78, longitude: 100.54 } };
  const filled = withSeen(two, seen);

  test('comes in when the search passes it, and only once', () => {
    assert.deepEqual([place(filled, 'a').image_url, place(filled, 'a').latitude, place(filled, 'a').longitude], [`${photo}?im_w=1200`, 13.78, 100.54]);
    assert.equal(place(filled, 'b'), place(two, 'b'));
    assert.equal(withSeen(filled, seen), filled);
    assert.equal(withSeen(two, { 1: emptyFacts('1'), 2: seen[1] }), two);
  });
  test('comes from the preview of its link, unless it has one or the link is another by now', () => {
    const next = withPictures(two, [{ id: 'a', url: loft.url, image: photo }]);
    assert.equal(place(next, 'a').image_url, photo);
    assert.equal(withPictures(next, [{ id: 'a', url: loft.url, image: 'https://x.com/other.jpg' }]), next);
    assert.equal(withPictures(two, [{ id: 'a', url: 'https://www.airbnb.de/rooms/2', image: photo }]), two);
  });
  test('the preview a page names', () => {
    assert.equal(previewImage('<head><meta charset="utf-8"><meta property="og:image" content="https://a.com/x.jpg?w=7&amp;q=1"/></head>'), 'https://a.com/x.jpg?w=7&q=1');
    assert.equal(previewImage("<meta content='https://a.com/t.jpg' name='twitter:image'>"), 'https://a.com/t.jpg');
    assert.equal(previewImage('<meta property="og:image" content="http://a.com/x.jpg"><meta name="twitter:image" content="https://a.com/t.jpg">'), 'https://a.com/t.jpg');
    for (const none of ['', '<meta property="og:title" content="https://a.com/x.jpg">', '<meta property="og:image" content="/x.jpg">', '<meta property="og:image" content="javascript:alert(1)">']) assert.equal(previewImage(none), null, none);
  });
  test('an own one stays', () => {
    const own = addOption(empty, { ...loft, image_url: 'https://x.com/p.jpg' }, 'a');
    assert.equal(place(withSeen(own, seen), 'a').image_url, 'https://x.com/p.jpg');
  });
  test('goes with the listing it belongs to, the point with the address', () => {
    const facts = (p: AccommodationPlan, id: string) => [place(p, id).image_url, place(p, id).latitude];
    assert.deepEqual(facts(editPlace(filled, 'a', { url: 'https://www.airbnb.de/rooms/2' }, NOW), 'a'), [null, null]);
    assert.deepEqual(facts(editPlace(filled, 'a', { url: 'https://www.airbnb.com/rooms/1?adults=2', notes: 'x' }, NOW), 'a'), [`${photo}?im_w=1200`, 13.78]);
    assert.deepEqual(facts(editPlace(filled, 'a', { address: 'Soi 7' }, NOW), 'a'), [`${photo}?im_w=1200`, 13.78]);
    const hotel = addOption(empty, { name: 'Josh', address: 'Soi 4', image_url: 'https://x.com/p.jpg', latitude: 13, longitude: 100 }, 'b');
    assert.deepEqual(facts(editPlace(hotel, 'b', { address: 'Soi 9' }, NOW), 'b'), ['https://x.com/p.jpg', null]);
    assert.equal(place(editPlace(hotel, 'b', { address: 'Soi 9' }, NOW), 'b').longitude, null);
  });
});
