import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { EMPTY_REQUIREMENTS, addOption, createPlan } from '../../lib/accommodationModel';
import {
  criteriaOf, emptyFacts, isAirbnb, judge, listingIdOf, nightlyPrice, optionInput, parseNumber, parsePrice, parseRating, photoAt, photoIn,
  parseTotal, priceCeiling, resumedUrl, samePass, searchKey, searchUrl, tally, type StayFacts, type StaySearch,
} from '../../lib/stayFinder';
import { parseMessage } from '../../lib/stayReader';
import { complaintsIn } from '../../lib/stayReviews';

const stay = { check_in: '2027-01-11', check_out: '2027-02-14' };
const req = { ...EMPTY_REQUIREMENTS, budget_per_night: 30, currency: 'EUR', amenities: ['wifi', 'desk', 'quiet'] };
const month = criteriaOf(req, stay, 'VND');
const week = criteriaOf(req, { check_in: '2027-01-11', check_out: '2027-01-16' }, 'VND');
const place = (over: Partial<StayFacts> = {}): StayFacts => ({
  ...emptyFacts('1562279511901877303'), name: 'Studio', kind: 'Wohnung in Sơn Trà', rating: 4.8, reviews: 50, ...stay,
  price: { amount: 600, currency: 'EUR', unit: 'month' }, ...over,
});
const opened = (over: Partial<StayFacts> = {}) => place({
  opened_at: '2027-01-01T12:00:00.000Z', has: [4, 47], topics: [{ name: 'QUIET', label: 'Ruhig', count: 19, text: 'Die Gegend ist ruhig.' }], ...over,
});
const keys = (f: StayFacts, c = month) => judge(f, c).reasons.map((r) => `${r.level}:${r.key}${r.about ? `:${r.about}` : ''}`);

describe('what the page says', () => {
  test('amounts in both spellings', () => {
    for (const [text, n] of [['1.512', 1512], ['1,512', 1512], ['43,78', 43.78], ['43.78', 43.78], ['1 234 567', 1234567], ['1.234,50', 1234.5], ['90', 90], ['1’234', 1234], ['1,23,456', 123456]] as const) assert.equal(parseNumber(text), n, text);
  });
  test('the price to pay, with its unit', () => {
    const cases: [string, number, string][] = [
      ['440\u00a0€ monatlich, ursprünglich 1.512\u00a0€', 440, 'month'],
      ['€440 Monthly, originally €1,512', 440, 'month'],
      ['1.012 € monatlich, ursprünglich 1.135 €', 1012, 'month'],
      ['90 € Gesamtpreis', 90, 'total'],
      ['€62 total, originally €219', 62, 'total'],
      ['€113 for 5 nights', 113, 'total'],
      ['113 € für 5 Nächte', 113, 'total'],
      ['22 € pro Nacht', 22, 'night'],
      ['€22 per night', 22, 'night'],
    ];
    for (const [text, amount, unit] of cases) assert.deepEqual(parsePrice(text, 'EUR'), { amount, unit, currency: 'EUR' }, text);
    assert.equal(parsePrice('13 €', 'EUR'), null, 'no unit, no guess');
    assert.equal(parsePrice('', 'EUR'), null);
    assert.deepEqual(parsePrice('₫12,345,678 monthly', 'VND'), { amount: 12345678, unit: 'month', currency: 'VND' });
    assert.deepEqual(parsePrice('CHF 1’234 monthly', 'CHF'), { amount: 1234, unit: 'month', currency: 'CHF' });
    assert.equal(parsePrice('₹1,23,456 monthly', 'INR')?.amount, 123456);
  });
  test('the currency is read, not assumed', () => {
    const currency = (text: string, asked: string) => parsePrice(text, asked)?.currency;
    assert.equal(currency('$100 total', 'EUR'), 'USD');
    assert.equal(currency('$100 total', 'AUD'), 'AUD');
    assert.equal(currency('R$ 500 total', 'USD'), 'BRL');
    assert.equal(currency('฿15,000 monthly', 'EUR'), 'THB');
    assert.equal(currency('500 zł monatlich', 'EUR'), 'PLN');
    assert.equal(currency('900 kr total', 'DKK'), 'DKK');
    assert.equal(currency('500 monthly', 'EUR'), undefined, 'not said, not guessed');
  });
  test('a picture comes from Airbnb\'s own server or not at all', () => {
    const url = 'https://a0.muscache.com/im/pictures/hosting/Hosting-1/original/a-b.jpeg';
    assert.equal(photoIn(`${url}?im_w=720`), url);
    assert.equal(photoAt(url, 'card'), `${url}?im_w=1200`);
    for (const bad of ['', 'http://a0.muscache.com/a.jpg', 'https://a0.muscache.com.evil.com/a.jpg', 'https://evil.com/a0.muscache.com/a.jpg', 'https://x@a0.muscache.com/a.jpg', 'data:image/png;base64,AAAA']) assert.equal(photoIn(bad), null, bad);
  });
  test('a place is filed with its picture and its point', () => {
    const o = optionInput(opened({ photo: 'https://a0.muscache.com/im/a.jpg', latitude: 16.1, longitude: 108.2 }), month, '2027-01-01T12:00:00.000Z');
    assert.deepEqual([o.image_url, o.latitude, o.longitude], ['https://a0.muscache.com/im/a.jpg?im_w=1200', 16.1, 108.2]);
    const bare = addOption(createPlan('j', { id: 's', start_date: '2027-01-11', end_date: '2027-02-13' }), optionInput(opened(), month, '2027-01-01T12:00:00.000Z'), 'a').options[0];
    assert.deepEqual([bare.image_url, bare.latitude, bare.longitude], [null, null, null]);
  });
  test('a message of another shape is dropped', () => {
    const card = { id: '1', name: '', kind: '', price: '', rating: '', check_in: null, check_out: null, photo: '', seen: true };
    const search = { type: 'search', url: 'https://www.airbnb.com/s/x', heading: '', pages: null, pages_url: null, cards: [card] };
    assert.deepEqual(parseMessage(JSON.stringify(search)), search);
    for (const bad of ['', 'null', '1', '{"type":"search","url":"x"}', JSON.stringify({ ...search, cards: [{ ...card, name: {} }] }), JSON.stringify({ ...search, cards: [{ ...card, photo: null }] }), JSON.stringify({ ...search, cards: [{ ...card, id: '__proto__' }] }), '{"type":"listing","url":"x","id":"1"}']) assert.equal(parseMessage(bad), null, bad);
  });
  test('the stricter of two budgets holds', () => {
    assert.equal(criteriaOf({ ...req, budget_per_night: 50, budget_total: 680 }, stay, 'EUR').nightly, 20);
    assert.equal(criteriaOf({ ...req, budget_per_night: null }, stay, 'EUR').nightly, null);
  });
  test('ratings and totals', () => {
    assert.deepEqual(parseRating('Durchschnittliche Bewertung: 4,72\u00a0von\u00a05, 1.110\u00a0Bewertungen'), { rating: 4.72, count: 1110 });
    assert.deepEqual(parseRating('5.0 out of 5 average rating, 5 reviews'), { rating: 5, count: 5 });
    assert.equal(parseRating('Neue Unterkunft'), null);
    assert.deepEqual(parseTotal('Über 1.000\u00a0Unterkünfte'), { count: 1000, more: true });
    assert.deepEqual(parseTotal('143 homes in Da Nang'), { count: 143, more: false });
    assert.equal(parseTotal('Unterkünfte'), null);
  });
  test('only Airbnb is listened to', () => {
    for (const u of ['https://www.airbnb.com/s/x', 'https://www.airbnb.de/rooms/1', 'https://www.airbnb.co.uk/', 'https://de.airbnb.com/']) assert.ok(isAirbnb(u), u);
    for (const u of ['https://airbnb.com.evil.io/', 'https://evil.io/airbnb.com', 'http://www.airbnb.com/', 'https://notairbnb.com/', 'https://www.airbnb.com@evil.io/']) assert.ok(!isAirbnb(u), u);
    assert.equal(listingIdOf('https://www.airbnb.de/rooms/plus/123?x=1'), '123');
  });
});

describe('the search', () => {
  test('filters in the unit Airbnb quotes, a little above the budget', () => {
    assert.equal(priceCeiling(month), 990);
    assert.equal(priceCeiling(week), 165);
    const url = searchUrl('Da Nang', 'Vietnam', month, 'de');
    assert.match(url, /^https:\/\/www\.airbnb\.com\/s\/Da-Nang--Vietnam\/homes\?checkin=2027-01-11&checkout=2027-02-14/);
    assert.match(url, /price_max=990&price_filter_input_type=2&price_filter_num_nights=34&amenities%5B%5D=4&amenities%5B%5D=47$/);
  });
  test('page two is the same search, another budget is not', () => {
    const a = searchUrl('Da Nang', 'Vietnam', month, 'de');
    const key = searchKey(a, 'EUR');
    // As Airbnb writes the link to page two.
    const two = '/s/Da-Nang--Vietnam/homes?adults=1&checkin=2027-01-11&checkout=2027-02-14&ref_fsid=1&ref_search_session_id=2&place_id=ChI&refinement_paths%5B%5D=%2Fhomes&flexible_trip_lengths%5B%5D=one_week&monthly_start_date=2027-02-01&monthly_length=3&monthly_end_date=2027-05-01&amenities%5B%5D=47&amenities%5B%5D=4&price_max=990&price_filter_input_type=1&price_filter_num_nights=34&channel=EXPLORE&selected_filter_order%5B%5D=amenities%3A4&federated_search_session_id=2&pagination_search=true&cursor=eyJ9';
    assert.equal(key, searchKey(`https://www.airbnb.de${two}`, 'EUR'));
    assert.notEqual(key, searchKey(a, 'USD'), 'the same number in dollars is another ceiling');
    assert.notEqual(key, searchKey(a.replace('990', '1200'), 'EUR'));
    for (const filter of ['superhost=true', 'bathroom_privacy=1', 'tier_ids%5B%5D=2', 'neighborhood_ids%5B%5D=7', 'min_review_score=4']) assert.notEqual(key, searchKey(`${a}&${filter}`, 'EUR'), filter);
    assert.equal(searchKey('https://www.airbnb.de/rooms/1', 'EUR'), null);
    assert.equal(resumedUrl(a, `https://www.airbnb.de${two}&drawer_open=true`), `${a}&pagination_search=true&cursor=eyJ9`);
    assert.equal(resumedUrl(a, `${a}&drawer_open=true`), a);
  });
});

describe('the verdict', () => {
  test('a card alone never fits, a read listing can', () => {
    assert.equal(judge(place(), month).verdict, 'open');
    assert.equal(judge(opened(), month).verdict, 'fits');
  });
  test('the price decides, close to the budget it only warns', () => {
    const at = (amount: number) => judge(opened({ price: { amount, currency: 'EUR', unit: 'month' } }), month);
    assert.equal(at(900).verdict, 'fits');
    assert.equal(at(950).verdict, 'check');
    assert.equal(at(1100).verdict, 'out');
    assert.equal(judge(opened({ price: null }), month).verdict, 'check');
  });
  test('a price for other dates is no price', () => {
    assert.equal(nightlyPrice(place(), week), null);
    assert.equal(nightlyPrice(place({ ...week, check_in: week.check_in, check_out: week.check_out, price: { amount: 100, currency: 'EUR', unit: 'total' } }), week), 20);
  });
  test('without a budget it still has to be there on these dates', () => {
    const free = criteriaOf({ ...req, budget_per_night: null }, stay, 'EUR');
    assert.equal(judge(opened(), free).verdict, 'fits');
    assert.equal(judge(opened({ check_in: '2027-03-01', check_out: '2027-04-10' }), free).verdict, 'check');
    assert.equal(judge(opened({ price: null }), free).verdict, 'check');
  });
  test('noise counts under whatever heading it is summed up', () => {
    const about = (name: string, text: string) => keys(opened({ reviews_read: 20, topics: [{ name, label: name, count: 9, text }] }))[0];
    assert.equal(about('LOCATION', 'Most guests find the location central, but several noted street noise at night.'), 'check:complaint:noise');
    assert.equal(about('QUIET', 'Die Lage ist ruhig, aber zentral.'), 'ok:price');
  });
  test('missing is out, not mentioned is a question', () => {
    assert.deepEqual(keys(opened({ has: [4], lacks: [47] }))[0], 'out:amenityMissing:desk');
    assert.deepEqual(keys(opened({ has: [4] }))[0], 'check:amenityUnsaid:desk');
  });
  test('a flat was asked for, a room is out', () => {
    const flat = criteriaOf({ ...req, type: 'apartment' }, stay, 'EUR');
    assert.equal(judge(place({ kind: 'Zimmer in Hội An' }), flat).verdict, 'out');
    assert.equal(judge(place({ kind: 'Room in hotel in Hội An, Vietnam' }), flat).verdict, 'out');
    assert.equal(judge(place(), flat).verdict, 'open');
  });
  test('districts match without their accents', () => {
    const c = criteriaOf({ ...req, areas: ['Son Tra', 'My An'] }, stay, 'EUR');
    assert.ok(keys(place(), c).includes('ok:area'));
    assert.ok(keys(place({ kind: 'Wohnung in Hải Châu' }), c).includes('check:areaOther'));
  });
  test('guests never rule a place out', () => {
    const loud = opened({ complaints: complaintsIn(['Sehr laut.', 'Die Baustelle nebenan!', 'It was noisy all night.']) });
    assert.equal(judge(loud, month).verdict, 'check');
    assert.equal(judge(loud, month).reasons[0].count, 3);
  });
  test('a small trouble is told and changes nothing', () => {
    const weak = judge(opened({ rating: 3.67, reviews: 3, reviews_read: 3, complaints: complaintsIn(['There were ants.']) }), month);
    assert.equal(weak.verdict, 'check');
    assert.deepEqual(weak.reasons.filter((r) => r.level === 'check').map((r) => r.key).sort(), ['complaint', 'lowRating']);
    const j = judge(opened({ reviews_read: 20, complaints: complaintsIn(['There were ants.']), topics: [{ name: 'POOL', label: 'Pool', count: 9, text: 'Nice pool, but small.' }], quiet: 2 }), month);
    assert.equal(j.verdict, 'fits');
    assert.deepEqual(j.reasons.filter((r) => r.level === 'note').map((r) => r.key), ['complaint', 'objection']);
  });
  test('Wi-Fi is not called fast unless it was measured', () => {
    assert.ok(keys(opened()).includes('ok:wifi'));
    assert.ok(keys(opened({ wifi_speed: 120 })).includes('ok:wifiSpeed'));
    assert.ok(keys(opened({ wifi_speed: 8 })).includes('check:wifiSlow'));
  });
  test('quiet without a word about it needs enough reviews', () => {
    assert.ok(keys(opened({ topics: [], reviews_read: 20 })).includes('ok:quietNoComplaint'));
    assert.ok(keys(opened({ topics: [], reviews_read: 4 })).includes('check:quietUnsaid'));
  });
  test('one’s own no stands above everything', () => assert.equal(judge(opened({ rejected: true }), month).verdict, 'out'));
});

describe('the tally', () => {
  const search = (over: Partial<StaySearch>): StaySearch => ({ key: 'k', url: '', total: 40, more: false, reachable: 54, seen: [], at: '2027-01-01T12:00:00.000Z', ...over });
  const ids = (n: number) => Array.from({ length: n }, (_, i) => String(i));
  test('says when everything has been seen, and never too early', () => {
    assert.equal(tally({}, search({ seen: ids(39) }), month).done, false);
    assert.equal(tally({}, search({ seen: ids(40) }), month).done, true);
    assert.equal(tally({}, null, month).done, false);
    assert.equal(tally({}, search({ total: null, seen: ids(40) }), month).done, false);
  });
  test('never done while Airbnb holds something back, or when the numbers do not match', () => {
    for (const over of [{ total: 1000, more: true, reachable: 306, seen: ids(306) }, { total: 420, reachable: 270, seen: ids(270) }, { total: 1000, more: true, reachable: null, seen: ids(1000) }]) {
      const t = tally({}, search(over), month);
      assert.deepEqual([t.capped, t.done], [true, false]);
    }
    const moved = tally({}, search({ total: 45, seen: ids(48) }), month);
    assert.deepEqual([moved.of, moved.done], [null, false]);
  });
  test('the next day the counting starts again', () => {
    assert.ok(samePass(search({}), '2027-01-01T20:00:00.000Z'));
    assert.ok(!samePass(search({}), '2027-01-02T09:00:00.000Z'));
    assert.ok(!samePass(null, '2027-01-02T09:00:00.000Z'));
  });
  test('admits what Airbnb does not show', () => {
    const t = tally({}, search({ total: 1000, more: true, reachable: 306, seen: ids(20) }), month);
    assert.deepEqual([t.of, t.capped, t.done], [306, true, false]);
  });
  test('well rated by many comes before perfect by two', () => {
    const t = tally({ a: opened({ id: 'a', rating: 5, reviews: 3 }), b: opened({ id: 'b', rating: 4.9, reviews: 200 }) }, null, month);
    assert.deepEqual(t.groups.fits.map((x) => x.facts.id), ['b', 'a']);
  });
});

test('a place found is filed like any other, its long number included', () => {
  const plan = createPlan('j', { id: 's', start_date: stay.check_in, end_date: stay.check_out });
  for (const id of ['1562279511901877303', '4111111111111111', '53274539']) {
    const next = addOption(plan, optionInput(opened({ id, address: 'Da Nang' }), month, '2027-01-01T12:00:00.000Z'), 'new');
    assert.equal(next.options[0].price_per_night, 20);
    assert.equal(listingIdOf(next.options[0].url), id);
    assert.deepEqual(next.options[0].amenities, ['wifi', 'desk']);
  }
  assert.equal(addOption(plan, optionInput(emptyFacts('5'), month, '2027-01-01T12:00:00.000Z'), 'new').options[0].currency, null);
});
