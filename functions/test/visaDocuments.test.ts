// A visa read off its document, and offering one between the visa tracker
// and the documents of a trip.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { coerceVisaReading } from '../src/visaReading';
import { readingGap, visasForTrip, visaWithoutFile } from '../../lib/visaDocuments';

const EVISA = {
  is_visa: true, country_code: 'VN', type: 'E-visa', valid_from: '2027-01-10', valid_to: '2027-04-09',
  days_per_stay: null, days_per_window: null, window_days: null, entries: 'multiple',
};

describe('what the model read, checked', () => {
  test('a Vietnamese e-visa: dates and entries, no invented day limit', () => {
    const r = coerceVisaReading(EVISA)!;
    assert.deepEqual(r, {
      country_code: 'VN', type: 'E-visa', valid_from: '2027-01-10', valid_to: '2027-04-09',
      days_per_stay: null, days_per_window: null, window_days: null, entries: 'multiple',
    });
    assert.equal(readingGap(r), 'days');
  });

  test('a Schengen visa keeps its rolling rule and drops a per-stay one beside it', () => {
    const r = coerceVisaReading({ ...EVISA, country_code: 'fr', days_per_stay: 90, days_per_window: 90, window_days: 180 })!;
    assert.deepEqual([r.country_code, r.days_per_stay, r.days_per_window, r.window_days], ['FR', null, 90, 180]);
    assert.equal(readingGap(r), null);
  });

  test('half a rolling rule is none', () => {
    const r = coerceVisaReading({ ...EVISA, days_per_stay: 30, days_per_window: 90 })!;
    assert.deepEqual([r.days_per_stay, r.days_per_window, r.window_days], [30, null, null]);
  });

  test('no visa, no answer, or nothing usable on it', () => {
    assert.equal(coerceVisaReading(null), null);
    assert.equal(coerceVisaReading({ is_visa: false }), null);
    assert.equal(coerceVisaReading({ ...EVISA, is_visa: 'true' }), null);
    assert.equal(coerceVisaReading({ is_visa: true, country_code: 'Vietnam', type: 'E-visa' }), null);
  });

  test('impossible days and dates the wrong way round are left out', () => {
    const r = coerceVisaReading({ ...EVISA, valid_to: '2027-02-30', days_per_stay: 30.5, entries: 'double' })!;
    assert.deepEqual([r.valid_from, r.valid_to, r.days_per_stay, r.entries], ['2027-01-10', null, null, null]);
    assert.equal(readingGap(r), 'dates');
    const swapped = coerceVisaReading({ ...EVISA, valid_from: '2027-04-09', valid_to: '2027-01-10' })!;
    assert.deepEqual([swapped.valid_from, swapped.valid_to], [null, null]);
  });

  test('numbers of the person do not get through the type, and nothing else is passed on', () => {
    const r = coerceVisaReading({ ...EVISA, type: 'E-visa C01X00T47 123456789', name: 'ANNA MUSTER', passport_number: 'C01X00T47' })!;
    assert.ok(!/123456789/.test(r.type!));
    assert.ok(!('name' in r) && !('passport_number' in r));
    assert.equal(coerceVisaReading({ ...EVISA, type: 'EV1234567' })!.type, null);
    assert.equal(coerceVisaReading({ ...EVISA, type: 'B1/B2' })!.type, 'B1/B2');
  });
});

const visa = (over: object = {}) => ({ id: 1, country_code: 'VN', valid_from: '2027-01-10', valid_to: '2027-04-09', file_name: 'a.pdf' as string | null, ...over });
const stop = (country_code: string, start_date: string, end_date: string) => ({ country_code, start_date, end_date });
const TODAY = '2026-12-28';
const none = () => false;

describe('a stored visa offered on a trip', () => {
  test('for a stop in its country while it is valid', () => {
    const trip = [stop('TH', '2027-01-01', '2027-01-20'), stop('VN', '2027-01-20', '2027-02-10')];
    assert.equal(visasForTrip([visa()], trip, TODAY, none).length, 1);
    assert.equal(visasForTrip([visa()], [stop('TH', '2027-01-20', '2027-02-10')], TODAY, none).length, 0);
    assert.equal(visasForTrip([visa()], [stop('VN', '2027-04-10', '2027-05-01')], TODAY, none).length, 0);
    assert.equal(visasForTrip([visa()], [stop('VN', '2027-04-09', '2027-05-01')], TODAY, none).length, 1);
  });

  test('not without a document, not twice, not once the stop is over', () => {
    const trip = [stop('VN', '2027-01-20', '2027-02-10')];
    assert.equal(visasForTrip([visa({ file_name: null })], trip, TODAY, none).length, 0);
    assert.equal(visasForTrip([visa()], trip, TODAY, () => true).length, 0);
    assert.equal(visasForTrip([visa()], trip, '2027-02-11', none).length, 0);
  });

  test('a Schengen visa for any of the area', () => {
    assert.equal(visasForTrip([visa({ country_code: 'FR' })], [stop('ES', '2027-01-20', '2027-02-10')], TODAY, none).length, 1);
    assert.equal(visasForTrip([visa({ country_code: 'FR' })], [stop('GB', '2027-01-20', '2027-02-10')], TODAY, none).length, 0);
  });
});

test('a document finds the visa typed in before it came', () => {
  const read = coerceVisaReading(EVISA)!;
  const typed = visa({ file_name: null, valid_from: '2027-01-01', valid_to: '2027-03-31' });
  assert.equal(visaWithoutFile([typed], read), typed);
  assert.equal(visaWithoutFile([visa()], read), null);
  assert.equal(visaWithoutFile([{ ...typed, country_code: 'TH' }], read), null);
  assert.equal(visaWithoutFile([{ ...typed, valid_from: '2025-01-01', valid_to: '2025-03-31' }], read), null);
});
