// Two phones change the same thing: what each of them changed stays.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { NO_PLAN, mergeDocument, mergePlan, mergeTravellers } from '../../lib/tripMerge';
import { memberTravellerId, newRowId, ownerNameOf, withMember, withoutMember } from '../../lib/members';
import { editStamp } from '../../lib/syncTime';
import { firstUrl, sameFind } from '../../lib/activityModel';

describe('a document changed on two phones', () => {
  const base = { title: 'scan0001', kind: 'other', traveller_uid: null };

  test('only for me stays only for me when somebody corrects the name meanwhile', () => {
    const merged = mergeDocument(base, { ...base, traveller_uid: 'anna' }, { ...base, title: 'Passport', kind: 'visa' }, false);
    assert.deepEqual(merged, { title: 'Passport', kind: 'visa', traveller_uid: 'anna' });
  });
  test('the same when it does not leave the phone at all any more', () => {
    assert.equal(mergeDocument(base, { ...base, traveller_uid: undefined }, { ...base, title: 'Passport' }, false).traveller_uid, undefined);
  });
  test('the corrected name survives a change of the person made later without having seen it', () => {
    const merged = mergeDocument({ ...base, traveller_uid: 'anna' }, base, { ...base, title: 'Passport', traveller_uid: 'anna' }, true);
    assert.deepEqual(merged, { title: 'Passport', kind: 'other', traveller_uid: null });
  });
  test('both renamed: the later name counts', () => {
    assert.equal(mergeDocument(base, { ...base, title: 'Mine' }, { ...base, title: 'Theirs' }, true).title, 'Mine');
    assert.equal(mergeDocument(base, { ...base, title: 'Mine' }, { ...base, title: 'Theirs' }, false).title, 'Theirs');
  });
});

describe('a stop\'s places changed on two phones', () => {
  const place = (id: string, notes: string | null = null) => ({ id, name: id, notes, price: 100, currency: 'EUR' }) as any;
  const plan = (options: any[], more = {}) => ({ ...NO_PLAN, options, ...more }) as any;

  test('two places added at the same time are both there', () => {
    const merged = mergePlan(plan([place('a')]), plan([place('a'), place('b')]), plan([place('a'), place('c')]));
    assert.deepEqual(merged.options.map((o: any) => o.id).sort(), ['a', 'b', 'c']);
  });
  test('one removed here stays away, a note made there stays', () => {
    const merged = mergePlan(plan([place('a'), place('b')]), plan([place('b')]), plan([place('a'), place('b', 'Quiet')]));
    assert.deepEqual(merged.options.map((o: any) => [o.id, o.notes]), [['b', 'Quiet']]);
  });
  test('a booking is not lost to somebody who only saved another place', () => {
    const booking = { option_id: 'a', price: 300, currency: 'EUR' };
    const merged = mergePlan(plan([place('a')]), plan([place('a'), place('b')]), plan([place('a')], { status: 'booked', booking, selected_option_id: 'a' }));
    assert.equal(merged.status, 'booked');
    assert.deepEqual(merged.booking, booking);
    assert.equal(merged.options.length, 2);
  });
  test('the door code from one phone and the booking number from the other are both in the booking', () => {
    const booking = { option_id: 'a', price: 300, currency: 'EUR', check_in_info: null, booking_reference: null };
    const booked = (more: object, id = 'a') => plan([place('a'), place('b')], { status: 'booked', booking: { ...booking, option_id: id, ...more }, selected_option_id: id });
    const merged = mergePlan(booked({}), booked({ booking_reference: 'HM123' }), booked({ check_in_info: 'Code 4711' }));
    assert.deepEqual([merged.booking!.booking_reference, merged.booking!.check_in_info, merged.booking!.price], ['HM123', 'Code 4711', 300]);
    // Another place booked there meanwhile: nothing of the old booking ends up in it.
    const other = mergePlan(booked({}), booked({}), booked({ check_in_info: 'Other door' }, 'b'));
    assert.deepEqual([other.selected_option_id, other.booking!.option_id, other.booking!.check_in_info], ['b', 'b', 'Other door']);
  });
});

describe('the people of a trip', () => {
  const row = (sync_id: string, name: string, uid: string | null = null) => ({ sync_id, name, sort_order: 1, uid }) as any;

  test('somebody typed in on one phone and a friend who joined meanwhile are both on it', () => {
    const base = [row('me', 'You', 'me')];
    const merged = mergeTravellers(base, [...base, row('cara', 'Cara')], [...base, row('member-j-ben', 'Ben', 'ben')]);
    assert.deepEqual(merged.map((t: any) => t.name).sort(), ['Ben', 'Cara', 'You']);
  });
  test('who comes back under a typed-in name has the row they paid and owe under', () => {
    const before = withMember([row('typed', 'Ben')], 'j', { uid: 'ben', name: 'Ben' });
    assert.equal(before[0].sync_id, 'typed');
    const back = withMember(withoutMember(before, 'ben'), 'j', { uid: 'ben', name: 'Benjamin', row: 'typed' });
    assert.deepEqual(back.map((t) => [t.sync_id, t.uid]), [['typed', 'ben']]);
  });
  test('without an earlier row, or with it taken, the id comes from the account', () => {
    assert.equal(newRowId([], 'j', { uid: 'ben' }), memberTravellerId('j', 'ben'));
    assert.equal(newRowId([{ sync_id: 'typed' }], 'j', { uid: 'ben', row: 'typed' }), memberTravellerId('j', 'ben'));
  });
  test('the server\'s stand-in is no name', () => {
    assert.deepEqual(['A friend', '', undefined, 'Anna'].map(ownerNameOf), [null, null, null, 'Anna']);
  });
});

test('an edit is stamped later than what it changes', () => {
  const ahead = new Date(Date.now() + 3_600_000).toISOString();
  assert.equal(Date.parse(editStamp(ahead)), Date.parse(ahead) + 1);
  assert.ok(Date.parse(editStamp('2020-01-01 10:00:00')) > Date.now() - 5000);
  assert.ok(Date.parse(editStamp(null)) > Date.now() - 5000);
});

test('a link is found as it is pasted, typed or wrapped in words', () => {
  assert.equal(firstUrl('Look (https://www.tiktok.com/@a/video/1).'), 'https://www.tiktok.com/@a/video/1');
  assert.equal(firstUrl('https://en.wikipedia.org/wiki/Hue_(city)'), 'https://en.wikipedia.org/wiki/Hue_(city)');
  assert.equal(firstUrl('youtu.be/abc'), 'https://youtu.be/abc');
  assert.equal(firstUrl('see www.instagram.com/p/xyz/, nice'), 'https://www.instagram.com/p/xyz/');
  assert.equal(firstUrl('pho at 7.30'), null);
  assert.equal(firstUrl('nottiktok.com/x'), null);
});

test('the same post read twice is recognised, however its places are worded', () => {
  const find = (title: string, place: string | null) => ({ title, place });
  assert.equal(sameFind(find('Visit the temple Wat Arun', 'Wat Arun'), find('See the impressive Wat Arun', 'wat arun ')), true);
  assert.equal(sameFind(find('Coffee', 'Cafe Giang'), find('Coffee', 'Cafe Dinh')), false);
  assert.equal(sameFind(find('Sunset walk', null), find('Sunset walk', 'Lumpini Park')), true);
  assert.equal(sameFind(find('Sunset walk', null), find('Street food', null)), false);
});
