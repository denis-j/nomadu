import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { Timestamp, __get, __reset, __seed } from './fakeFirestore';
import { serve } from '../src/agent';
import { expenseMirrorEntry, join, refreshMirrorExpense, setMemberCanEdit, share, updateSharedExpenseFor } from '../src/share';
import { balances, betweenPeople, equalShares, guessCategory, isEqualSplit, keptShares, normalizeExpense, openBalances, parseQuickEntry, pickedStop, rescaleShares, settleUp, tileAmount, totals, tripTotals } from '../../lib/expenseModel';
import { amountText, parseAmount } from '../../lib/amounts';
import { errorText } from '../../lib/i18n/errorText';
import { activeLanguage, setActiveLanguage } from '../../lib/i18n/locale';

process.env.ENTITLEMENT_MODE = 'off';

// ─── Harness ─────────────────────────────────────────────────────────────────

const RW = 'nmd_readwrite';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

async function call(method: string, path: string, { token = RW, body, query = {} }: { token?: string; body?: unknown; query?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  const req: any = { method, path: `/v1${path}`, query, body, get: (name: string) => headers[name.toLowerCase()] };
  const reply: { status: number; body: any } = { status: 0, body: undefined };
  const res: any = {
    status(s: number) { reply.status = s; return res; },
    set() { return res; },
    json(b: unknown) { reply.body = b; },
    send(b: unknown) { reply.body = b; },
  };
  await serve(req, res);
  return reply;
}

const LEGS = [
  { sync_id: 's1', city: 'Hanoi', country: 'Vietnam', country_code: 'VN', start_date: '2026-11-01', end_date: '2026-11-04', transport: 'flight', notes: null, sort_order: 0 },
  { sync_id: 's2', city: 'Da Nang', country: 'Vietnam', country_code: 'VN', start_date: '2026-11-05', end_date: '2026-11-07', transport: 'train', notes: null, sort_order: 1 },
];
const TRAVELLERS = [
  { sync_id: 'me', name: 'You', sort_order: 0, uid: 'u1' },
  { sync_id: 'anna', name: 'Anna', sort_order: 1, uid: null },
  { sync_id: 'ben', name: 'Ben', sort_order: 2, uid: null },
];

const rejects = async (work: Promise<unknown>, code: string) => {
  await assert.rejects(work, (err: any) => err.code === code, `expected ${code}`);
};

beforeEach(() => {
  __reset();
  __seed(`agent_tokens/${sha(RW)}`, { uid: 'u1', edit_timeline: false, label: 'rw' });
  __seed('users/u1/journeys/j1', { title: 'Vietnam', legs: LEGS, travellers: TRAVELLERS, updated_at: Timestamp.now(), deleted: false });
});

// ─── The model ───────────────────────────────────────────────────────────────

describe('splitting and settling', () => {
  test('equal shares come out to the cent, the odd cents first', () => {
    assert.deepEqual(equalShares(10, ['a', 'b', 'c']), [{ traveller_id: 'a', amount: 3.34 }, { traveller_id: 'b', amount: 3.33 }, { traveller_id: 'c', amount: 3.33 }]);
    assert.deepEqual(equalShares(42.5, ['a', 'a', 'b']), [{ traveller_id: 'a', amount: 21.25 }, { traveller_id: 'b', amount: 21.25 }]);
    assert.deepEqual(equalShares(5, []), []);
  });

  test('a split scales with a new amount, proportions kept', () => {
    const shares = [{ traveller_id: 'a', amount: 70 }, { traveller_id: 'b', amount: 30 }];
    assert.deepEqual(rescaleShares(shares, 50), [{ traveller_id: 'a', amount: 35 }, { traveller_id: 'b', amount: 15 }]);
    const sum = rescaleShares(shares, 33.33).reduce((s, x) => s + x.amount, 0);
    assert.equal(Math.round(sum * 100), 3333);
  });

  test('balances and the fewest payments', () => {
    const list = [
      { amount: 90, currency: 'EUR', paid_by: 'me', shares: equalShares(90, ['me', 'anna', 'ben']), deleted: false },
      { amount: 30, currency: 'EUR', paid_by: 'anna', shares: equalShares(30, ['me', 'anna', 'ben']), deleted: false },
      { amount: 12, currency: 'EUR', paid_by: 'ben', shares: [], deleted: false },
      { amount: 500, currency: 'THB', paid_by: 'anna', shares: equalShares(500, ['me', 'anna']), deleted: false },
      { amount: 999, currency: 'EUR', paid_by: 'ben', shares: [], deleted: true },
    ];
    assert.deepEqual(totals(list), [{ currency: 'THB', total: 500 }, { currency: 'EUR', total: 132 }]);
    const eur = balances(list).filter((b) => b.currency === 'EUR');
    assert.deepEqual(eur.find((b) => b.traveller_id === 'me'), { traveller_id: 'me', currency: 'EUR', paid: 90, owed: 40, net: 50 });
    assert.deepEqual(eur.find((b) => b.traveller_id === 'ben'), { traveller_id: 'ben', currency: 'EUR', paid: 12, owed: 52, net: -40 });
    assert.deepEqual(settleUp(list), [
      { from: 'ben', to: 'me', amount: 40, currency: 'EUR' },
      { from: 'anna', to: 'me', amount: 10, currency: 'EUR' },
      { from: 'me', to: 'anna', amount: 250, currency: 'THB' },
    ]);
  });

  test('alone on the trip there are no parts, until an expense names another', () => {
    assert.equal(betweenPeople(['me'], []), false);
    assert.equal(betweenPeople(['me'], [{ paid_by: 'me', shares: [{ traveller_id: 'me', amount: 5 }] }, { paid_by: null, shares: [] }]), false);
    assert.equal(betweenPeople(['me', 'anna'], []), true);
    // Anna has left since: what was split with her still counts.
    assert.equal(betweenPeople(['me'], [{ paid_by: 'me', shares: equalShares(10, ['me', 'anna']) }]), true);
    assert.equal(betweenPeople(['me'], [{ paid_by: 'anna', shares: [] }]), true);
  });

  test('the stop goes with the day until somebody picked another', () => {
    const stops = LEGS.map((l) => ({ id: l.sync_id, start_date: l.start_date, end_date: l.end_date }));
    const at = (stop_id: string | null, date: string, category: 'food' | 'stay' = 'food') => pickedStop({ stop_id, date, category }, stops);
    assert.equal(at('s1', '2026-11-02'), undefined);
    assert.equal(at(null, '2026-10-01'), undefined);
    assert.equal(at('s2', '2026-11-02'), 's2');
    assert.equal(at('s2', '2026-10-01'), 's2');
    assert.equal(at(null, '2026-11-02'), null);
    assert.equal(at('removed', '2026-11-02'), undefined);
    // A stay stays where the bed is, also when it was filed on a day there.
    assert.equal(at('s1', '2026-11-02', 'stay'), 's1');
    assert.equal(at(null, '2026-10-01', 'stay'), undefined);
    assert.equal(at('removed', '2026-11-02', 'stay'), undefined);
  });

  test('a tile writes whole units with the code behind, and cents only below ten', () => {
    const before = activeLanguage();
    setActiveLanguage('de');
    assert.deepEqual(tileAmount(1404.9, 'EUR'), { value: '1.405', unit: 'EUR' });
    assert.deepEqual(tileAmount(3.77, 'EUR'), { value: '3,77', unit: 'EUR' });
    setActiveLanguage(before);
  });

  test('one typed line comes apart into what, how much and in what', () => {
    assert.deepEqual(parseQuickEntry('Dinner 42', 'EUR'), { title: 'Dinner', amount: 42, currency: 'EUR' });
    assert.deepEqual(parseQuickEntry('Taxi 12,50€', 'THB'), { title: 'Taxi', amount: 12.5, currency: 'EUR' });
    assert.deepEqual(parseQuickEntry('$15 lunch', 'EUR'), { title: 'Lunch', amount: 15, currency: 'USD' });
    assert.deepEqual(parseQuickEntry('beer 3.5 thb', 'EUR'), { title: 'Beer', amount: 3.5, currency: 'THB' });
    assert.deepEqual(parseQuickEntry('1.200,50 hotel', 'EUR'), { title: 'Hotel', amount: 1200.5, currency: 'EUR' });
    assert.deepEqual(parseQuickEntry('1,200 for the car', 'USD'), { title: 'For the car', amount: 1200, currency: 'USD' });
    assert.deepEqual(parseQuickEntry('42', 'EUR'), { title: '', amount: 42, currency: 'EUR' });
    assert.equal(parseQuickEntry('Dinner', 'EUR'), null);
    assert.equal(parseQuickEntry('', 'EUR'), null);
  });

  test('normalize: a new one needs title, amount and currency; shares must add up', () => {
    const e = normalizeExpense({ title: 'Dinner', amount: 42.5, currency: 'eur', split_among: ['me', 'anna'] }, null, { today: '2026-11-02' });
    assert.equal(e.currency, 'EUR');
    assert.equal(e.date, '2026-11-02');
    assert.deepEqual(e.shares, [{ traveller_id: 'me', amount: 21.25 }, { traveller_id: 'anna', amount: 21.25 }]);
    assert.throws(() => normalizeExpense({ amount: 1, currency: 'EUR' }), /title/);
    assert.throws(() => normalizeExpense({ title: 'X', currency: 'EUR' }), /amount/);
    assert.throws(() => normalizeExpense({ title: 'X', amount: 0, currency: 'EUR' }), /more than 0/);
    assert.throws(() => normalizeExpense({ title: 'X', amount: 10 }), /currency/);
    assert.throws(() => normalizeExpense({ title: 'X', amount: 10, currency: 'EUR', shares: [{ traveller_id: 'a', amount: 3 }] }), /add up/);
    assert.throws(() => normalizeExpense({ title: 'X', amount: 10, currency: 'EUR', date: '2026-02-30' }), /date/);
    const patched = normalizeExpense({ amount: 20 }, e);
    assert.deepEqual(patched.shares, [{ traveller_id: 'me', amount: 10 }, { traveller_id: 'anna', amount: 10 }]);
  });

  test('the price is found among other numbers', () => {
    const cases: [string, string, number, string][] = [
      ['2 Bier 8,50€', '2 Bier', 8.5, 'EUR'],
      ['Abendessen für 2 60€', 'Abendessen für 2', 60, 'EUR'],
      ['Dinner for 2 100€', 'Dinner for 2', 100, 'EUR'],
      ['Dinner 60 for 2', 'Dinner for 2', 60, 'THB'],
      ['7-Eleven 45', '7-Eleven', 45, 'THB'],
      ['Zug 14:30 25€', 'Zug 14:30', 25, 'EUR'],
      ['Zug 14.30 Uhr 25', 'Zug 14.30 Uhr', 25, 'THB'],
      ['Hotel 120 3 nights', 'Hotel 3 nights', 120, 'THB'],
      ['Miete 1 200', 'Miete', 1200, 'THB'],
      ['Miete 12.000.000 VND', 'Miete', 12_000_000, 'VND'],
      ['Taxi 300 baht', 'Taxi', 300, 'THB'],
      // The price first, then a count, a date or a name with a number.
      ['Miete 800 Januar 2026', 'Miete Januar 2026', 800, 'THB'],
      ['Miete Januar 2026 800', 'Miete Januar 2026', 800, 'THB'],
      ['Miete 800 5. Januar 2026', 'Miete 5. Januar 2026', 800, 'THB'],
      ['Visa 1900 2026', 'Visa 2026', 1900, 'THB'],
      ['Massage 300 60 Minuten', 'Massage 60 Minuten', 300, 'THB'],
      ['Hostel 300 1 Woche', 'Hostel 1 Woche', 300, 'THB'],
      ['Hostel 300 2 weeks', 'Hostel 2 weeks', 300, 'THB'],
      ['Roller 3000 1 Monat', 'Roller 1 Monat', 3000, 'THB'],
      ['Bier 160 2 Stück', 'Bier 2 Stück', 160, 'THB'],
      ['Dinner 60 2 beers', 'Dinner 2 beers', 60, 'THB'],
      ['Dinner 60, 2 beers', 'Dinner, 2 beers', 60, 'THB'],
      ['Dinner 40 January 5', 'Dinner January 5', 40, 'THB'],
      ['Lunch 300 table 4', 'Lunch table 4', 300, 'THB'],
      ['Tisch 4 120€', 'Tisch 4', 120, 'EUR'],
      // With words in between.
      ['Lunch 300 with 2 friends', 'Lunch with 2 friends', 300, 'THB'],
      ['Taxi 15 mit 3 Leuten', 'Taxi mit 3 Leuten', 15, 'THB'],
      ['Dinner 60 split in 3', 'Dinner split in 3', 60, 'THB'],
      ['Dinner 60 und 2 Bier', 'Dinner und 2 Bier', 60, 'THB'],
      ['Taxi 200 nach Soi 11', 'Taxi nach Soi 11', 200, 'THB'],
      ['Museum 30 (2 adults)', 'Museum (2 adults)', 30, 'THB'],
      ['Bier 160 für uns 2', 'Bier für uns 2', 160, 'THB'],
      ['Dinner 42 mit Anna und 3 anderen', 'Dinner mit Anna und 3 anderen', 42, 'THB'],
      ['Hostel 300 Bett 4', 'Hostel Bett 4', 300, 'THB'],
      ['SIM 299 mit 30 GB', 'SIM mit 30 GB', 299, 'THB'],
      ['Apartment 800 27. bis 30.12.', 'Apartment 27. bis 30.12', 800, 'THB'],
      ['Roller 200 am 3. Tag', 'Roller am 3. Tag', 200, 'THB'],
      ['Roller 200 x 3', 'Roller x 3', 200, 'THB'],
      ['60 Dinner 2 Bier', 'Dinner 2 Bier', 60, 'THB'],
      // And the price last, as before.
      ['2 Bier 45', '2 Bier', 45, 'THB'],
      ['2 Bier 2030', '2 Bier', 2030, 'THB'],
      ['2 Zimmer 90', '2 Zimmer', 90, 'THB'],
      ['3 nights hotel 180', '3 nights hotel', 180, 'THB'],
      ['2 tickets for 30', '2 tickets for', 30, 'THB'],
      ['Hotel 5 80', 'Hotel 5', 80, 'THB'],
      ['Museum 2 Erwachsene 30', 'Museum 2 Erwachsene', 30, 'THB'],
      ['Bus 42 3,50', 'Bus 42', 3.5, 'THB'],
      // Even when it is smaller than the count or the name before it.
      ['Benzin 95 60', 'Benzin 95', 60, 'THB'],
      ['Route 66 Burger 15', 'Route 66 Burger', 15, 'THB'],
      ['Zimmer 204 45', 'Zimmer 204', 45, 'THB'],
      ['10 Eier 3', '10 Eier', 3, 'THB'],
      ['20 Bier 15 mit Trinkgeld', '20 Bier mit Trinkgeld', 15, 'THB'],
      ['SIM 30 GB 12', 'SIM 30 GB', 12, 'THB'],
      ['Cocktails 2 für 15', 'Cocktails 2 für', 15, 'THB'],
      ['Miete 1 000 000 VND', 'Miete', 1_000_000, 'VND'],
      ['Kaffee 1.250 KWD', 'Kaffee', 1.25, 'KWD'],
    ];
    for (const [line, title, amount, currency] of cases) assert.deepEqual(parseQuickEntry(line, 'THB'), { title, amount, currency }, line);
    assert.equal(parseQuickEntry('7-Eleven', 'THB'), null);
    assert.equal(parseQuickEntry('Zug 14:30', 'THB'), null);
  });

  test('one rule for typed amounts, and the field text reads back', () => {
    for (const [text, n] of [['12.000.000', 12_000_000], ['1,240', 1240], ['1.240', 1240], ['12,5', 12.5], ['12.50', 12.5], ['1.200,50', 1200.5], ['1,200.50', 1200.5], ['1 200', 1200], ['0,125', 0.13], ['5,', 5], ['-5', -5]] as const) assert.equal(parseAmount(text), n, text);
    assert.equal(parseAmount(' '), null);
    // Dinars are printed with three decimals.
    for (const [text, n] of [['1.250', 1.25], ['5,250', 5.25], ['1250', 1250]] as const) assert.equal(parseAmount(text, 'KWD'), n, text);
    assert.equal(parseAmount('1.250', 'EUR'), 1250);
    assert.equal(parseAmount('abc'), 'abc');
    assert.equal(parseAmount('1.200.50'), '1.200.50');
    const before = activeLanguage();
    try {
      for (const lang of ['de', 'en'] as const) {
        setActiveLanguage(lang);
        assert.equal(amountText(12.5), lang === 'de' ? '12,5' : '12.5');
        for (const n of [0.5, 12.5, 1240, 1234.56, 12_000_000]) assert.equal(parseAmount(amountText(n)), n);
      }
    } finally {
      setActiveLanguage(before);
    }
  });

  test('yen are split in whole ones, and nothing is lost', () => {
    assert.deepEqual(equalShares(1000, ['a', 'b', 'c'], 'JPY').map((s) => s.amount), [334, 333, 333]);
    assert.deepEqual(equalShares(1000.5, ['a', 'b'], 'JPY').map((s) => s.amount), [500.25, 500.25]);
    const e = normalizeExpense({ title: 'Pho', amount: 100_000, currency: 'VND', split_among: ['a', 'b', 'c'] }, null, { today: '2026-11-02' });
    assert.deepEqual(e.shares.map((s) => s.amount), [33_334, 33_333, 33_333]);
    assert.deepEqual(rescaleShares([{ traveller_id: 'a', amount: 700 }, { traveller_id: 'b', amount: 300 }], 3335, 'JPY').map((s) => s.amount), [2335, 1000]);
    // Stored by an older app: still valid, and not a debt of a third of a yen.
    const old = { amount: 1000, currency: 'JPY', paid_by: 'a', shares: equalShares(1000, ['a', 'b', 'c']), deleted: false };
    assert.equal(normalizeExpense({ title: 'New' }, { ...e, ...old }).shares, old.shares);
    assert.deepEqual(settleUp([old]).map((x) => x.amount), [333, 333]);
  });

  test('an unequal split survives an edit, and scales with the amount', () => {
    const e = { amount: 100, currency: 'EUR', shares: [{ traveller_id: 'a', amount: 70 }, { traveller_id: 'b', amount: 30 }] };
    assert.equal(keptShares(e, 100, 'EUR'), e.shares);
    assert.deepEqual(keptShares(e, 200, 'EUR').map((s) => s.amount), [140, 60]);
    assert.equal(isEqualSplit(e.shares), false);
    // The odd cent of an equal split is not a proportion to blow up.
    assert.deepEqual(keptShares({ amount: 10, currency: 'EUR', shares: equalShares(10, ['a', 'b', 'c']) }, 1000, 'EUR').map((s) => s.amount), [333.34, 333.33, 333.33]);
  });

  test('a big number in dong does not hide a debt in euros', () => {
    const list = [
      { amount: 500_000, currency: 'VND', paid_by: 'me', shares: [], deleted: false },
      { amount: 90, currency: 'EUR', paid_by: 'anna', shares: equalShares(90, ['me', 'anna']), deleted: false },
      { amount: 10, currency: 'EUR', paid_by: 'me', shares: [], deleted: false },
    ];
    assert.deepEqual(tripTotals(list).map((s) => s.currency), ['EUR', 'VND']);
    assert.deepEqual(openBalances(list, 'me').map((b) => [b.currency, b.net]), [['EUR', -45]]);
    // Even in the currency that leads, open in another one: not settled.
    const more = [...list, { ...list[0] }, { ...list[0] }];
    assert.equal(tripTotals(more)[0].currency, 'VND');
    assert.deepEqual(openBalances(more, 'me').map((b) => b.currency), ['EUR']);
    assert.deepEqual(openBalances([list[0]], 'me'), []);
  });

  test('the category goes by whole words, in both languages', () => {
    const cases = { Abendessen: 'food', Kaffee: 'drinks', Supermarkt: 'groceries', Zug: 'transport', Spaghetti: 'food', 'Barcelona Card': 'other', Businesslunch: 'food', '7-Eleven': 'groceries', 'Taxi to the airport': 'transport', Beers: 'drinks', 'Eintritt Schloss': 'activity', 'Street food': 'food', Busfahrt: 'transport', Bustour: 'transport', Zugfahrt: 'transport', Hotelkosten: 'stay', Seafood: 'food', Surfing: 'activity', Museumsticket: 'activity', Bootstour: 'activity', Stadtführung: 'activity' };
    for (const [title, category] of Object.entries(cases)) assert.equal(guessCategory(title), category, title);
  });

  test('a refusal says why, in German too', () => {
    const before = activeLanguage();
    setActiveLanguage('de');
    try {
      assert.match(errorText(new Error("You have reached today's limit for this feature (20 per day). It resets at midnight UTC."), 'x'), /20 pro Tag/);
      assert.match(errorText(new Error('score must be between 0 and 10.'), 'x'), /zwischen 0 und 10/);
      assert.match(errorText(new Error('rating 9 is above rating_scale 5. Send rating_scale: 10 for a 10-point platform.'), 'x'), /zwischen 0 und 5/);
    } finally {
      setActiveLanguage(before);
    }
  });

  test('takes a rent in dong or rupiah, and still refuses nonsense', () => {
    assert.equal(normalizeExpense({ title: 'Rent', amount: 12_000_000, currency: 'VND', date: '2026-11-02' }).amount, 12_000_000);
    assert.equal(normalizeExpense({ title: 'Rent', amount: 155_000_000, currency: 'IDR', date: '2026-11-02' }).amount, 155_000_000);
    assert.throws(() => normalizeExpense({ title: 'X', amount: 2_000_000_000, currency: 'VND' }), /implausibly large/);
  });
});

// ─── Agent routes ────────────────────────────────────────────────────────────

describe('expenses over the agent API', () => {
  test('an agent files an expense; split among everyone, placed by its day', async () => {
    const r = await call('POST', '/journeys/j1/expenses', { body: { title: 'Dinner', amount: 90, currency: 'eur', paid_by: 'me', date: '2026-11-06' } });
    assert.equal(r.status, 201);
    assert.match(r.body.id, /^[0-9a-f-]{36}$/);
    assert.equal(r.body.stop_id, 's2', 'the stop whose days hold the date');
    assert.equal(r.body.currency, 'EUR');
    assert.equal(r.body.source, 'agent');
    assert.deepEqual(r.body.shares.map((s: any) => s.traveller_id), ['me', 'anna', 'ben']);
    assert.equal(r.body.shares.reduce((s: number, x: any) => s + x.amount, 0), 90);
    const stored = __get(`users/u1/expenses/${r.body.id}`)!;
    assert.equal(stored.deleted, false);
    assert.ok(stored.synced_at);
  });

  test('who paid and who shares must be travellers; stops must be on the trip', async () => {
    const stranger = await call('POST', '/journeys/j1/expenses', { body: { title: 'X', amount: 1, currency: 'EUR', paid_by: 'zoe' } });
    assert.equal(stranger.status, 400);
    assert.match(stranger.body.error.message, /travellers: me, anna, ben/);
    assert.equal((await call('POST', '/journeys/j1/expenses', { body: { title: 'X', amount: 1, currency: 'EUR', split_among: ['me', 'zoe'] } })).status, 400);
    assert.equal((await call('POST', '/journeys/j1/expenses', { body: { title: 'X', amount: 1, currency: 'EUR', stop_id: 'nope' } })).status, 400);
    assert.equal((await call('POST', '/journeys/j1/stops/nope/expenses', { body: { title: 'X', amount: 1, currency: 'EUR' } })).status, 404);
    assert.equal((await call('GET', '/journeys/gone/expenses')).status, 404);
  });

  test('the list carries the sums; a stop filter narrows the list, not the sums', async () => {
    await call('POST', '/journeys/j1/stops/s1/expenses', { body: { title: 'Pho', amount: 30, currency: 'EUR', paid_by: 'anna', date: '2026-11-02' } });
    await call('POST', '/journeys/j1/stops/s2/expenses', { body: { title: 'Taxi', amount: 12, currency: 'EUR', paid_by: 'ben', split_among: ['ben'], date: '2026-11-06' } });
    const doomed = await call('POST', '/journeys/j1/expenses', { body: { title: 'Doomed', amount: 5, currency: 'EUR' } });
    assert.equal((await call('DELETE', `/journeys/j1/expenses/${doomed.body.id}`)).status, 200);

    const all = await call('GET', '/journeys/j1/expenses');
    assert.equal(all.status, 200);
    assert.deepEqual(all.body.expenses.map((e: any) => e.title), ['Taxi', 'Pho']);
    assert.deepEqual(all.body.travellers, ['me', 'anna', 'ben']);
    assert.deepEqual(all.body.totals, [{ currency: 'EUR', total: 42 }]);
    assert.deepEqual(all.body.settle_up, [{ from: 'ben', to: 'anna', amount: 10, currency: 'EUR' }, { from: 'me', to: 'anna', amount: 10, currency: 'EUR' }]);
    const one = await call('GET', '/journeys/j1/expenses', { query: { stop: 's1' } });
    assert.deepEqual(one.body.expenses.map((e: any) => e.title), ['Pho']);
    assert.deepEqual(one.body.totals, [{ currency: 'EUR', total: 42 }]);
  });

  test('PATCH keeps what is not sent, scales the split, follows the date', async () => {
    const { body: e } = await call('POST', '/journeys/j1/stops/s1/expenses', { body: { title: 'Dinner', amount: 30, currency: 'EUR', paid_by: 'me', split_among: ['me', 'anna'], notes: 'nice' } });
    const patched = await call('PATCH', `/journeys/j1/expenses/${e.id}`, { body: { amount: 50, date: '2026-11-06' } });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.notes, 'nice');
    assert.deepEqual(patched.body.shares, [{ traveller_id: 'me', amount: 25 }, { traveller_id: 'anna', amount: 25 }]);
    assert.equal(patched.body.stop_id, 's2', 'moved with its day');
    const pinned = await call('PATCH', `/journeys/j1/expenses/${e.id}`, { body: { date: '2026-11-02', stop_id: null } });
    assert.equal(pinned.body.stop_id, null);
    assert.equal((await call('PATCH', `/journeys/j1/expenses/${e.id}`, { body: { paid_by: 'zoe' } })).status, 400);
    assert.equal((await call('PATCH', `/journeys/j1/expenses/${e.id}`, { body: { amount: -1 } })).status, 400);
  });

  test('deleting a journey tombstones its expenses', async () => {
    const { body: e } = await call('POST', '/journeys/j1/expenses', { body: { title: 'Dinner', amount: 30, currency: 'EUR' } });
    assert.equal((await call('DELETE', '/journeys/j1')).status, 200);
    assert.equal(__get(`users/u1/expenses/${e.id}`)!.deleted, true);
  });
});

// ─── The mirror and friends who plan along ───────────────────────────────────

describe('expenses on a shared trip', () => {
  const owned = (extra: Record<string, unknown> = {}) => ({
    journey_id: 'j1', stop_id: 's1', title: 'Dinner', amount: 30, currency: 'EUR', paid_by: 'me',
    shares: [{ traveller_id: 'me', amount: 15 }, { traveller_id: 'anna', amount: 15 }], date: '2026-11-02', category: 'food',
    notes: null, receipt_document_id: null, source: 'manual', local_id: 4,
    updated_at: Timestamp.fromDate(new Date('2026-09-02T10:00:00Z')), synced_at: Timestamp.now(), deleted: false, ...extra,
  });

  async function sharedWithAnna(canEdit = true) {
    __seed('users/owner/journeys/j1', { title: 'Vietnam', legs: LEGS, travellers: TRAVELLERS, updated_at: Timestamp.fromDate(new Date('2026-09-01T10:00:00Z')), deleted: false });
    const { code } = await share('owner', { journeyId: 'j1' });
    await join('anna', { code });
    if (canEdit) await setMemberCanEdit('owner', { journeyId: 'j1', memberUid: 'anna', canEdit: true });
  }

  test('sharing copies the expenses paid before it; later ones follow through the trigger', async () => {
    __seed('users/owner/expenses/e0', owned());
    __seed('users/owner/expenses/e1', owned({ deleted: true }));
    await sharedWithAnna(false);
    assert.deepEqual(Object.keys((__get('shared_journeys/j1') as any).expenses), ['e0']);
    await refreshMirrorExpense('owner', 'e2', owned({ title: 'Taxi' }));
    const entry = (__get('shared_journeys/j1') as any).expenses.e2;
    assert.equal(entry.title, 'Taxi');
    assert.equal(entry.local_id, undefined);
    assert.deepEqual(entry.shares, [{ traveller_id: 'me', amount: 15 }, { traveller_id: 'anna', amount: 15 }]);
    await refreshMirrorExpense('owner', 'e2', owned({ deleted: true }));
    assert.equal((__get('shared_journeys/j1') as any).expenses.e2, undefined);
  });

  const sent = (extra: Record<string, unknown> = {}) => ({
    id: 'exp-1', stop_id: 's1', title: 'Beers', amount: 20, currency: 'EUR', paid_by: 'anna', shares: [{ traveller_id: 'anna', amount: 10 }, { traveller_id: 'me', amount: 10 }],
    date: '2026-11-03', category: 'drinks', updated_at: '2026-09-03T10:00:00Z', deleted: false, ...extra,
  });

  test('a member with the right adds one; without it, or for strangers, refused', async () => {
    await sharedWithAnna(false);
    await rejects(updateSharedExpenseFor('anna', { journeyId: 'j1', expense: sent() }), 'permission-denied');
    await setMemberCanEdit('owner', { journeyId: 'j1', memberUid: 'anna', canEdit: true });
    assert.deepEqual(await updateSharedExpenseFor('anna', { journeyId: 'j1', expense: sent({ junk: 1 }) }), { ok: true, stale: false });
    const own = __get('users/owner/expenses/exp-1')! as any;
    assert.equal(own.title, 'Beers');
    assert.equal(own.paid_by, 'anna');
    assert.equal(own.junk, undefined);
    const entry = (__get('shared_journeys/j1') as any).expenses['exp-1'];
    assert.deepEqual(expenseMirrorEntry('exp-1', own), entry);
    await rejects(updateSharedExpenseFor('anna', { journeyId: 'j1', expense: sent({ paid_by: 'zoe', updated_at: '2026-09-04T10:00:00Z' }) }), 'invalid-argument');
    assert.deepEqual(await updateSharedExpenseFor('anna', { journeyId: 'j1', expense: sent({ stop_id: 'elsewhere', updated_at: '2026-09-04T10:00:00Z' }) }), { ok: true, stale: false });
    assert.equal((__get('users/owner/expenses/exp-1') as any).stop_id, null);
  });

  test('one without a date is today\'s, where the trip is right now', async (t) => {
    await sharedWithAnna();
    t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 10, 2, 20) }); // the 3rd in Hanoi
    assert.deepEqual(await updateSharedExpenseFor('anna', { journeyId: 'j1', expense: sent({ date: undefined }) }), { ok: true, stale: false });
    assert.equal((__get('users/owner/expenses/exp-1') as any).date, '2026-11-03');
  });

  test('an expense of a stop that was removed stays editable and deletable', async () => {
    __seed('users/owner/expenses/exp-1', owned({ stop_id: 'gone' }));
    await sharedWithAnna();
    const edit = (extra: Record<string, unknown>) => updateSharedExpenseFor('anna', { journeyId: 'j1', expense: sent({ stop_id: 'gone', ...extra }) });
    assert.deepEqual(await edit({ title: 'Dinner 2' }), { ok: true, stale: false });
    assert.equal((__get('users/owner/expenses/exp-1') as any).title, 'Dinner 2');
    assert.equal((__get('users/owner/expenses/exp-1') as any).stop_id, 'gone');
    assert.deepEqual(await edit({ deleted: true, updated_at: '2026-09-04T10:00:00Z' }), { ok: true, stale: false });
    assert.equal((__get('shared_journeys/j1') as any).expenses['exp-1'], undefined);
  });

  test('what was split with someone who left can still be changed and deleted', async () => {
    const split = (id: string) => ({ paid_by: id, shares: [{ traveller_id: id, amount: 10 }, { traveller_id: 'me', amount: 10 }] });
    __seed('users/owner/expenses/exp-1', owned({ amount: 20, ...split('t-carl') }));
    __seed('users/owner/expenses/exp-2', owned({ amount: 20, ...split('t-carl') }));
    await sharedWithAnna();
    const edit = (extra: Record<string, unknown>) => updateSharedExpenseFor('anna', { journeyId: 'j1', expense: sent(extra) });
    assert.deepEqual(await edit({ title: 'Renamed', ...split('t-carl') }), { ok: true, stale: false });
    assert.equal((__get('users/owner/expenses/exp-1') as any).title, 'Renamed');
    assert.deepEqual(await edit({ id: 'exp-2', deleted: true, ...split('t-carl') }), { ok: true, stale: false });
    assert.equal((__get('shared_journeys/j1') as any).expenses['exp-2'], undefined);
    // Entered offline before the phone heard that a member had left.
    assert.deepEqual(await edit({ id: 'exp-3', ...split('member-j1-carl') }), { ok: true, stale: false });
    await rejects(edit({ id: 'exp-4', ...split('member-j2-carl') }), 'invalid-argument');
    // Deleting never fails on who it names.
    assert.deepEqual(await edit({ id: 'exp-3', deleted: true, updated_at: '2026-09-04T10:00:00Z', ...split('nobody') }), { ok: true, stale: false });
  });

  test('an older edit is stale; deleting leaves the mirror', async () => {
    await sharedWithAnna();
    __seed('users/owner/expenses/exp-1', owned({ updated_at: Timestamp.fromDate(new Date('2026-09-05T10:00:00Z')) }));
    assert.deepEqual(await updateSharedExpenseFor('anna', { journeyId: 'j1', expense: sent() }), { ok: false, stale: true });
    assert.deepEqual(await updateSharedExpenseFor('anna', { journeyId: 'j1', expense: sent({ updated_at: '2026-09-06T10:00:00Z', deleted: true }) }), { ok: true, stale: false });
    assert.equal((__get('users/owner/expenses/exp-1') as any).deleted, true);
    assert.equal((__get('shared_journeys/j1') as any).expenses['exp-1'], undefined);
  });
});
