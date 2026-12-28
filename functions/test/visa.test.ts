import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { calculateAllVisaStatuses, parseDate, visaWhileIn, type VisaStatus } from '../../lib/visaCalculations';
import { translations } from '../../lib/i18n/translations';
import { stopVisaChip, stopVisaRow, visasAlongTrip } from '../../lib/tripVisa';
import type { UserVisa } from '../../lib/userVisas';
import { getRuleForCitizen } from '../../constants/visaRules';
import { datasetStatedDays } from '../../constants/visaDataLookup';
import { DESTINATION_POLICIES } from '../../constants/visaPolicies';
import visaData from '../../constants/visa-data.json';
import type { Trip } from '../../lib/database';

let nextId = 1;
const trip = (country_code: string, start_date: string, end_date: string): Trip => ({
  id: nextId++,
  city: country_code,
  country: country_code,
  country_code,
  latitude: null,
  longitude: null,
  start_date,
  end_date,
  days: 0,
  sync_id: null,
  updated_at: null,
  deleted: 0,
});

const statusFor = (trips: Trip[], citizenship: string, code: string, today: string): VisaStatus => {
  const status = calculateAllVisaStatuses(trips, citizenship, [], parseDate(today))
    .find((s) => s.destinationCode === code);
  assert.ok(status, `expected a status for ${code}`);
  return status;
};

// UK and Canada allow up to six months per visit, with no cap across visits.
for (const [code, citizenship] of [['GB', 'DE'], ['GB', 'US'], ['CA', 'US'], ['CA', 'DE']] as const) {
  describe(`${citizenship} passport in ${code}`, () => {
    test('the allowance is per visit, not per rolling year', () => {
      const rule = getRuleForCitizen(citizenship, code);
      assert.equal(rule?.ruleType, 'visa_free');
      assert.equal(rule?.allowedDays, 180);
      assert.equal(rule?.windowDays, 0);
    });

    test('a 150-day stay is within the allowance', () => {
      const s = statusFor([trip(code, '2026-01-01', '2026-05-30')], citizenship, code, '2026-05-30');
      assert.equal(s.daysUsed, 150);
      assert.equal(s.daysAllowed, 180);
      assert.notEqual(s.status, 'exceeded');
    });

    test('a single 190-day stay exceeds it', () => {
      const s = statusFor([trip(code, '2026-01-01', '2026-07-09')], citizenship, code, '2026-07-09');
      assert.equal(s.daysUsed, 190);
      assert.equal(s.status, 'exceeded');
    });

    test('two separate 120-day stays within a year are both fine', () => {
      const trips = [
        trip(code, '2026-01-01', '2026-04-30'),
        trip('MX', '2026-05-01', '2026-06-30'),
        trip(code, '2026-07-01', '2026-10-28'),
      ];
      const first = statusFor(trips, citizenship, code, '2026-04-30');
      assert.equal(first.daysUsed, 120);
      assert.equal(first.status, 'ok');

      const second = statusFor(trips, citizenship, code, '2026-10-28');
      assert.equal(second.daysUsed, 120);
      assert.equal(second.status, 'ok');
    });
  });
}

describe('Brazil', () => {
  for (const citizenship of ['US', 'CA', 'AU']) {
    test(`${citizenship} passport needs an e-Visa`, () => {
      const rule = getRuleForCitizen(citizenship, 'BR');
      assert.equal(rule?.ruleType, 'visa_required');
      assert.equal(rule?.label, 'e-Visa required');

      const s = statusFor([trip('BR', '2026-03-01', '2026-03-10')], citizenship, 'BR', '2026-03-10');
      assert.equal(s.status, 'visa_needed');
    });
  }

  test('passports still exempt keep 90 days', () => {
    const rule = getRuleForCitizen('DE', 'BR');
    assert.equal(rule?.ruleType, 'visa_free');
    assert.equal(rule?.allowedDays, 90);
  });
});

describe('Common Travel Area', () => {
  test('an Irish passport has no limit in the UK, and a British one none in Ireland', () => {
    assert.equal(getRuleForCitizen('IE', 'GB'), null);
    assert.equal(getRuleForCitizen('GB', 'IE'), null);
  });
});

// ─── The dataset's number is a ceiling ───────────────────────────────────────

describe('a passport with a shorter allowance than the curated rule', () => {
  const cases: [string, string, number, number][] = [
    // 30 days counted per entry, not 30 in 180.
    ['IE', 'AE', 30, 0],
    ['DE', 'AE', 90, 180],
    ['DE', 'PE', 90, 180],
    ['US', 'PE', 90, 180],
    ['DO', 'PE', 60, 180],
    ['RU', 'TR', 60, 180],
    ['TH', 'TR', 30, 180],
    ['HK', 'UA', 14, 180],
    ['RU', 'BA', 30, 180],
    ['IR', 'AM', 90, 365],
    ['DE', 'AM', 180, 365],
    ['PL', 'ZA', 30, 0],
    ['DE', 'ZA', 90, 0],
    // The Turkish foreign ministry says 90 in 180; the dataset's 30 is wrong.
    ['LV', 'TR', 90, 180],
  ];
  for (const [citizenship, code, days, window] of cases) {
    test(`${citizenship} in ${code}: ${days} days, window ${window}`, () => {
      const rule = getRuleForCitizen(citizenship, code);
      assert.equal(rule?.allowedDays, days);
      assert.equal(rule?.windowDays, window);
      assert.ok(rule?.label.startsWith(String(days)), rule?.label);
    });
  }

  test('no pair gets more than the dataset states, except the named ones', () => {
    // LV in TR and HU in ZA: the destination's own ministry states 90 days.
    // The UAE raised these passports from 30 days to 90 in 180 since 2024.
    const named = new Set([
      'LV>TR', 'HU>ZA',
      'AU>AE', 'CN>AE', 'GB>AE', 'JP>AE', 'NZ>AE', 'SG>AE', 'US>AE',
    ]);
    const over: string[] = [];
    for (const citizenship of Object.keys(visaData.matrix)) {
      for (const code of Object.keys(DESTINATION_POLICIES)) {
        const stated = datasetStatedDays(citizenship, code);
        const rule = getRuleForCitizen(citizenship, code);
        // A year is 360 in the dataset and 365 here.
        if (stated !== null && rule && rule.allowedDays > stated + 7) over.push(`${citizenship}>${code}`);
      }
    }
    assert.deepEqual(over.filter((pair) => !named.has(pair)), []);
  });

  test('an Irish passport in Dubai since 1 November is over on 26 December, a US one is not', () => {
    const trips = [trip('AE', '2026-11-01', '2026-12-26')];
    const ie = statusFor(trips, 'IE', 'AE', '2026-12-26');
    assert.deepEqual([ie.daysUsed, ie.daysAllowed, ie.status], [56, 30, 'exceeded']);
    const us = statusFor(trips, 'US', 'AE', '2026-12-26');
    assert.deepEqual([us.daysUsed, us.daysAllowed], [56, 90]);
    assert.notEqual(us.status, 'exceeded');
  });

  test('a second visit to Dubai starts at zero with 30 days, and not with 90 in 180', () => {
    const trips = [trip('AE', '2026-09-01', '2026-09-20'), trip('AE', '2026-11-28', '2026-12-10')];
    const ie = statusFor(trips, 'IE', 'AE', '2026-12-10');
    assert.deepEqual([ie.daysUsed, ie.daysAllowed, ie.status], [13, 30, 'ok']);
    for (const citizenship of ['DE', 'US']) {
      const s = statusFor(trips, citizenship, 'AE', '2026-12-10');
      assert.deepEqual([s.daysUsed, s.daysAllowed], [33, 90]);
    }
  });
});

// Emirates and flydubai publish the same list, read on 28 December 2026.
describe('the United Arab Emirates', () => {
  const stay = (citizenship: string) => {
    const rule = getRuleForCitizen(citizenship, 'AE');
    return [rule?.allowedDays, rule?.windowDays];
  };

  for (const citizenship of ['AU', 'CN', 'GB', 'JP', 'NZ', 'SG', 'US', 'CA', 'DE', 'KR', 'BR', 'AL', 'EC', 'FJ', 'GY']) {
    test(`${citizenship} passport: 90 days in 180`, () => {
      assert.deepEqual(stay(citizenship), [90, 180]);
    });
  }

  for (const citizenship of ['AD', 'BN', 'HK', 'IE', 'KZ', 'MO', 'MY', 'MU', 'MC', 'MN', 'UA', 'UZ', 'VA']) {
    test(`${citizenship} passport: 30 days, counted per entry`, () => {
      assert.deepEqual(stay(citizenship), [30, 0]);
    });
  }

  test('MX passport: 180 days in total, a second entry does not start at zero', () => {
    assert.deepEqual(stay('MX'), [180, 180]);
    const trips = [
      trip('AE', '2026-01-01', '2026-04-30'),
      trip('IT', '2026-05-01', '2026-05-20'),
      trip('AE', '2026-05-21', '2026-06-29'),
    ];
    const s = statusFor(trips, 'MX', 'AE', '2026-06-29');
    assert.deepEqual([s.daysUsed, s.daysAllowed], [160, 180]);
  });

  for (const citizenship of ['BH', 'KW', 'OM', 'QA', 'SA']) {
    test(`${citizenship} passport: nothing to count for a Gulf citizen`, () => {
      assert.equal(getRuleForCitizen(citizenship, 'AE'), null);
      const trips = [trip('AE', '2026-08-01', '2026-12-20')];
      assert.deepEqual(calculateAllVisaStatuses(trips, citizenship, [], parseDate('2026-12-20')), []);
    });
  }
});

// ─── Schengen visas ──────────────────────────────────────────────────────────

const visa = (over: Partial<UserVisa>): UserVisa => ({
  id: 1, country_code: 'FR', label: 'Schengen C', valid_from: '2026-06-01', valid_to: '2027-05-31',
  max_days_per_stay: null, max_days_per_window: 90, window_days: 180, entries_allowed: 'multiple',
  notes: null, created_at: '', updated_at: null, sync_id: null, deleted: 0, file_name: null, file_mime: null, ...over,
});
const nationalVisa = (over: Partial<UserVisa>) => visa({ label: 'Type D', max_days_per_window: null, window_days: null, ...over });

describe('a Schengen short-stay visa', () => {
  const area = [
    trip('FR', '2026-08-01', '2026-08-30'),
    trip('IT', '2026-08-31', '2026-10-09'),
    trip('DE', '2026-10-10', '2026-11-08'),
  ];
  const on = (ymd: string, visas: UserVisa[], citizenship = 'IN', trips = area) =>
    calculateAllVisaStatuses(trips, citizenship, visas, parseDate(ymd));

  test('counts the days in every member state and replaces the area rule', () => {
    const all = on('2026-11-08', [visa({})]);
    assert.equal(all.length, 1);
    assert.equal(all[0].destinationCode, 'SCHENGEN');
    assert.equal(all[0].userVisaId, 1);
    assert.equal(all[0].daysUsed, 100);
    assert.equal(all[0].status, 'exceeded');
  });

  test('says "visa needed" again once it has run out', () => {
    const all = on('2026-11-08', [visa({ valid_to: '2026-11-01' })]);
    assert.equal(all.find((s) => s.destinationCode === 'SCHENGEN')?.status, 'visa_needed');
    assert.equal(all.find((s) => s.isUserVisa)?.status, 'expired');
  });

  test('days before it was issued still count, as the 90/180 rule does', () => {
    const all = on('2026-11-08', [visa({ valid_from: '2026-10-10' })]);
    assert.equal(all[0].daysUsed, 100);
  });

  test('a shorter visa has its own cap, and never more than the area leaves', () => {
    // 30 days in Germany on it, 40 in Italy before: 30 of 30, not 70 of 30.
    const short = on('2026-11-08', [visa({ valid_from: '2026-10-10', max_days_per_window: 30 })], 'IN', area.slice(1));
    assert.equal(short[0].daysUsed, 30);
    // 70 days before it, none on it yet: 20 of the 30 are left.
    const fresh = on('2026-10-20', [visa({ valid_from: '2026-10-15', max_days_per_window: 30 })], 'IN', area.slice(0, 2));
    assert.equal(fresh[0].daysRemaining, 20);
  });

  test('days on a national visa of another member state stay out of it', () => {
    const all = on('2026-11-08', [visa({}), nationalVisa({ id: 2, country_code: 'IT' })]);
    assert.equal(all.find((s) => s.userVisaId === 1)?.daysUsed, 60);
  });

  test('a national long-stay visa keeps its meaning', () => {
    const all = on('2026-11-08', [nationalVisa({})], 'US');
    assert.equal(all.find((s) => s.isUserVisa)?.destinationCode, 'FR');
    assert.equal(all.find((s) => s.destinationCode === 'SCHENGEN')?.daysUsed, 70);
    assert.equal(on('2026-11-08', [nationalVisa({})]).find((s) => s.destinationCode === 'SCHENGEN')?.status, 'visa_needed');
  });

  test('one that starts later does not replace the area rule yet', () => {
    const all = on('2026-11-08', [visa({ valid_from: '2026-12-01' })]);
    assert.equal(all.find((s) => s.destinationCode === 'SCHENGEN')?.status, 'visa_needed');
  });

  test('a renewal counts the days on the visa before it, already before it starts', () => {
    const old = visa({ valid_to: '2026-11-30' });
    const renewal = visa({ id: 2, country_code: 'IT', valid_from: '2026-12-01', valid_to: '2027-11-30' });
    const all = on('2026-11-08', [old, renewal], 'IN', area.slice(1)); // 70 days
    const next = all.find((s) => s.userVisaId === 2);
    assert.deepEqual([next?.destinationCode, next?.daysUsed, next?.status], ['IT', 70, 'warning']);
    assert.equal(all.find((s) => s.destinationCode === 'SCHENGEN')?.userVisaId, 1);
    // The same count on its first day, no jump.
    const started = on('2026-12-01', [old, renewal], 'IN', area.slice(1)).find((s) => s.userVisaId === 2);
    assert.equal(started?.daysUsed, 70);
  });

  test('a single entry is spent by leaving the area, not by moving on inside it', () => {
    const single = [visa({ entries_allowed: 'single' })];
    const of = (ymd: string, trips: Trip[]) => {
      const all = on(ymd, single, 'IN', trips);
      return [all.find((s) => s.isUserVisa)?.singleEntryUsed, all.find((s) => s.destinationCode === 'SCHENGEN')?.status];
    };
    const twoStates = area.slice(1);
    assert.deepEqual(of('2026-11-08', twoStates), [undefined, 'warning']);
    // No location yet today, the stay ends with yesterday's.
    assert.deepEqual(of('2026-11-09', twoStates), [undefined, 'warning']);
    assert.deepEqual(of('2026-11-12', [...twoStates, trip('IN', '2026-11-09', '2026-11-12')]), [true, 'visa_needed']);
    // Nothing recorded for weeks: left, the trip home was not tracked.
    assert.deepEqual(of('2026-12-01', twoStates), [true, 'visa_needed']);
    // Days in the area before the visa began do not spend it.
    const home = [trip('FR', '2026-05-01', '2026-05-20'), trip('IN', '2026-05-21', '2026-07-01')];
    assert.equal(of('2026-07-01', home)[0], undefined);
  });

  test('90/180 outside Schengen still counts one country', () => {
    const all = on('2026-11-08', [visa({ country_code: 'TR' })]);
    assert.equal(all.find((s) => s.isUserVisa)?.destinationCode, 'TR');
    assert.equal(all.find((s) => s.isUserVisa)?.daysUsed, 0);
  });

  test('an EU citizen has nothing to count in the area', () => {
    const all = on('2026-11-08', [visa({})], 'DE');
    assert.equal(all[0].destinationCode, 'FR');
    assert.equal(all[0].daysUsed, 30);
  });
});

// ─── Planned stops ───────────────────────────────────────────────────────────

describe('what a planned stop says about the visa', () => {
  const stop = (country_code: string, start_date: string, end_date: string) => ({ country_code, start_date, end_date });
  type Given = { trips?: Trip[]; citizenship?: string | null; visas?: UserVisa[]; now?: string };
  const along = (stops: ReturnType<typeof stop>[], { trips = [], citizenship = 'DE', visas = [], now = '2026-12-01' }: Given = {}) =>
    visasAlongTrip(stops, { trips, visas, citizenshipCode: citizenship }, parseDate(now));
  const say = (s: ReturnType<typeof stop>, given: Given = {}) => along([s], given)[0];
  const short = (v: ReturnType<typeof say>) => v && [v.kind, v.until, v.days];

  const evisa = (over: Partial<UserVisa> = {}) =>
    nationalVisa({ id: 9, country_code: 'VN', label: 'E-Visa', valid_from: '2027-01-10', valid_to: '2027-04-09', ...over });
  const vietnam = [
    stop('VN', '2027-01-11', '2027-02-14'),
    stop('VN', '2027-02-15', '2027-02-28'),
    stop('VN', '2027-03-01', '2027-03-14'),
    stop('VN', '2027-03-15', '2027-03-29'),
    stop('VN', '2027-03-30', '2027-04-15'),
    stop('VN', '2027-04-16', '2027-04-20'),
  ];

  test('a visa that ends during a long trip: what is left at every stop, and where it ends', () => {
    const said = along(vietnam, { visas: [evisa()] });
    assert.deepEqual(said.map(short), [
      ['left', '2027-04-09', 54],
      ['left', '2027-04-09', 40],
      ['left', '2027-04-09', 26],
      ['left', '2027-04-09', 11],
      ['over', '2027-04-09', 6],
      ['over', '2027-04-09', 11],
    ]);
    assert.deepEqual(said.map((v) => v?.first), [true, false, false, false, false, false]);
    assert.ok(said.every((v) => v?.visaId === 9));
  });

  test('without a visa the days of the passport run through all stops of a stay', () => {
    assert.deepEqual(along(vietnam.slice(0, 2)).map(short), [['left', '2027-02-24', 10], ['over', '2027-02-24', 4]]);
    // Out and in again starts them anew.
    const run = [vietnam[0], stop('TH', '2027-02-15', '2027-02-17'), stop('VN', '2027-02-18', '2027-03-01')];
    assert.deepEqual(short(along(run)[2]), ['left', '2027-04-03', 33]);
  });

  test('a visa that takes over in time carries the stay on, a gap does not', () => {
    const next = (from: string) => evisa({ id: 10, valid_from: from, valid_to: '2027-07-01' });
    assert.deepEqual(short(along(vietnam, { visas: [evisa(), next('2027-04-10')] })[5]), ['left', '2027-07-01', 72]);
    assert.deepEqual(short(along(vietnam, { visas: [evisa(), next('2027-04-12')] })[4]), ['over', '2027-04-09', 6]);
  });

  test('a single entry is spent by leaving, not by moving on inside the country', () => {
    const visas = [evisa({ entries_allowed: 'single' })];
    assert.equal(along(vietnam, { visas })[3]?.kind, 'left');
    const back = [vietnam[0], stop('TH', '2027-02-15', '2027-02-17'), stop('VN', '2027-02-18', '2027-04-06')];
    // The passport's 45 days are what is left for the second entry.
    assert.deepEqual(short(along(back, { visas })[2]), ['over', '2027-04-03', 3]);
    assert.equal(along(back, { visas: [evisa()] })[2]?.kind, 'left');
  });

  test('few days left are a warning, the last day is one too', () => {
    const until = (end: string) => say(stop('VN', '2027-01-11', end), { visas: [evisa()] })?.status;
    assert.deepEqual(['2027-04-01', '2027-04-02', '2027-04-09', '2027-04-10'].map(until), ['ok', 'warning', 'warning', 'exceeded']);
  });

  test('the words', () => {
    const said = along(vietnam, { visas: [evisa()] });
    const t = (lang: 'en' | 'de') => (key: string, p: Record<string, string | number> = {}) => {
      const [group, name] = key.split('.');
      const text = (translations[lang] as unknown as Record<string, Record<string, string>>)[group][name];
      return text.replace(/\{(\w+)\}/g, (_, k: string) => String(p[k]));
    };
    const chip = (i: number) => stopVisaChip(said[i]!, vietnam[i].end_date, t('en'));
    assert.deepEqual([chip(0), chip(1), chip(4)], ['Visa until Apr 9', 'Visa: 40 days left', 'Visa until Apr 9 · 6d over']);
    const row = (i: number, lang: 'en' | 'de' = 'en') => stopVisaRow(said[i]!, vietnam[i].end_date, t(lang));
    assert.deepEqual([row(0), row(4)], [
      { label: 'Visa', value: 'Until Apr 9 · 54 days left' },
      { label: 'Visa', value: 'Until Apr 9 · 6d over' },
    ]);
    // The row has one line: about 34 characters next to its label.
    for (const lang of ['en', 'de'] as const) said.forEach((_, i) => assert.ok(row(i, lang).value.length <= 32, row(i, lang).value));
    // Tight on the first stop already: the days matter more than the date.
    const tight = (end: string) => stopVisaChip(say(stop('VN', '2027-01-11', end), { visas: [evisa()] })!, end, t('en'));
    assert.deepEqual([tight('2027-04-05'), tight('2027-04-08'), tight('2027-04-09')], ['Visa: 4 days left', 'Visa: 1 day left', 'Visa until Apr 9']);
  });

  test('a visa that is missing is said as such, visited before or not', () => {
    const nice = stop('FR', '2027-01-10', '2027-01-20');
    assert.equal(say(nice, { citizenship: 'ET' })?.kind, 'needed');
    assert.equal(say(nice, { citizenship: 'ET', trips: [trip('IT', '2024-01-01', '2024-01-05')] })?.kind, 'needed');
    assert.equal(say(nice, { citizenship: 'ET' })?.status, 'visa_needed');
  });

  test('a stop that is over says nothing', () => {
    assert.equal(say(stop('FR', '2026-10-10', '2026-10-20'), { citizenship: 'ET' }), null);
  });

  test('the visa on file is used, for the whole area when it is a short-stay visa', () => {
    const visas = [visa({ valid_from: '2026-11-07', valid_to: '2027-11-07' })];
    for (const code of ['FR', 'AT']) {
      const v = say(stop(code, '2027-01-10', '2027-01-20'), { citizenship: 'ET', visas });
      assert.deepEqual([short(v), v?.visaId], [['left', '2027-04-09', 79], 1]);
    }
    // One that only starts later covers a later stop.
    const later = [visa({ valid_from: '2027-01-01', valid_to: '2027-11-07' })];
    assert.equal(say(stop('AT', '2027-01-10', '2027-01-20'), { citizenship: 'ET', visas: later })?.kind, 'left');
  });

  test('a renewed visa counts the days travelled on the old one', () => {
    const trips = [trip('FR', '2026-10-01', '2026-10-30'), trip('IT', '2026-10-31', '2026-12-24')]; // 85 days
    const visas = [
      visa({ valid_to: '2026-12-31' }),
      visa({ id: 2, country_code: 'IT', valid_from: '2027-01-05', valid_to: '2027-12-31' }),
    ];
    const v = say(stop('IT', '2027-01-10', '2027-02-08'), { citizenship: 'IN', trips, visas, now: '2026-12-27' });
    assert.deepEqual([short(v), v?.visaId], [['over', '2027-01-14', 25], 2]);
  });

  test('a single entry for the area that is used up does not cover the next stop', () => {
    const trips = [trip('FR', '2026-10-01', '2026-10-20'), trip('IN', '2026-10-21', '2026-12-01')];
    const next = stop('FR', '2027-01-10', '2027-01-20');
    assert.equal(say(next, { citizenship: 'IN', trips, visas: [visa({ entries_allowed: 'single' })] })?.kind, 'needed');
    assert.equal(say(next, { citizenship: 'IN', trips, visas: [visa({})] })?.kind, 'left');
  });

  test('a visa that ends before the stop does says when, a national one elsewhere does not cover it', () => {
    const ends = [visa({ valid_from: '2026-11-07', valid_to: '2027-01-15' })];
    assert.deepEqual(short(say(stop('FR', '2027-01-10', '2027-01-20'), { citizenship: 'ET', visas: ends })), ['over', '2027-01-15', 5]);
    const national = [nationalVisa({ valid_from: '2026-11-07', valid_to: '2027-11-07' })];
    assert.equal(say(stop('FR', '2027-01-10', '2027-01-20'), { citizenship: 'ET', visas: national })?.kind, 'left');
    assert.equal(say(stop('AT', '2027-01-10', '2027-01-20'), { citizenship: 'ET', visas: national })?.kind, 'needed');
    const forever = [nationalVisa({ valid_from: '2026-11-07', valid_to: '9999-12-31' })];
    assert.equal(say(stop('FR', '2027-01-10', '2027-01-20'), { citizenship: 'ET', visas: forever })?.kind, 'valid');
  });

  test('longer than allowed warns with and without an earlier visit', () => {
    for (const [code, end, until] of [['US', '2027-04-30', '2027-03-31'], ['TH', '2027-03-31', '2027-03-01'], ['JP', '2027-04-10', '2027-03-31']] as const) {
      for (const trips of [[], [trip(code, '2023-05-01', '2023-05-10')]]) {
        const v = say(stop(code, '2027-01-01', end), { trips });
        assert.deepEqual([v?.kind, v?.until, v?.status], ['over', until, 'exceeded'], code);
      }
    }
  });

  test('a rolling window counts tracked and planned days, and lets old ones go', () => {
    const trips = [trip('FR', '2026-09-23', '2026-12-01')]; // 70 days
    const v = say(stop('IT', '2027-01-10', '2027-02-08'), { citizenship: 'US', trips });
    assert.deepEqual([short(v), v?.what], [['over', '2027-01-29', 10], 'schengen']);
    // A window later none of those days count any more.
    assert.deepEqual(short(say(stop('IT', '2027-07-10', '2027-08-08'), { citizenship: 'US', trips })), ['left', '2027-10-07', 60]);
    // Two states in a row are one stay, and days outside do not reset it.
    const tour = [stop('FR', '2027-06-10', '2027-08-08'), stop('GB', '2027-08-09', '2027-08-20'), stop('IT', '2027-08-21', '2027-09-25')];
    assert.deepEqual(short(along(tour, { citizenship: 'US' })[2]), ['over', '2027-09-19', 6]);
  });

  test('a running stop goes on from the tracked stay', () => {
    const trips = [trip('TH', '2026-10-13', '2026-12-01')]; // day 50 of 60
    assert.deepEqual(short(say(stop('TH', '2026-10-13', '2026-12-11'), { trips })), ['left', '2026-12-11', 0]);
    assert.deepEqual(short(say(stop('TH', '2026-10-20', '2026-12-15'), { trips })), ['over', '2026-12-11', 4]);
    // Nothing tracked: the plan itself says when it began.
    assert.deepEqual(short(say(stop('TH', '2026-10-13', '2026-12-15'))), ['over', '2026-12-11', 4]);
  });

  test('nothing to say at home, in the EU, or without a passport', () => {
    assert.equal(say(stop('DE', '2027-01-01', '2027-12-01')), null);
    assert.equal(say(stop('FR', '2027-01-01', '2027-12-01')), null);
    assert.equal(say(stop('US', '2027-01-01', '2027-12-01'), { citizenship: null }), null);
  });
});

// ─── Free movement, exemptions, and days per stay ────────────────────────────

describe('who has nothing to count, and who needs a visa', () => {
  test('EU citizens in Cyprus, Australians and New Zealanders at each other\'s', () => {
    for (const [citizenship, code] of [['DE', 'CY'], ['CH', 'CY'], ['AU', 'NZ'], ['NZ', 'AU']]) {
      assert.equal(getRuleForCitizen(citizenship, code), null, `${citizenship}>${code}`);
    }
    assert.equal(getRuleForCitizen('US', 'CY')?.allowedDays, 90);
  });

  test('Romanians need a visa for the US, most of the EU does not', () => {
    assert.notEqual(getRuleForCitizen('RO', 'US')?.ruleType, 'visa_free');
    assert.equal(getRuleForCitizen('DE', 'US')?.allowedDays, 90);
  });

  test('South Africa: only the passports its own ministry exempts', () => {
    for (const citizenship of ['BG', 'HR', 'EE', 'LV', 'LT', 'RO', 'SK', 'SI']) {
      assert.notEqual(getRuleForCitizen(citizenship, 'ZA')?.ruleType, 'visa_free', citizenship);
    }
    for (const citizenship of ['DE', 'HU', 'US']) assert.equal(getRuleForCitizen(citizenship, 'ZA')?.allowedDays, 90, citizenship);
  });
});

describe('a stay counted per entry', () => {
  test('a day trip across the border starts it again, on the same day too', () => {
    const trips = [
      trip('TH', '2026-10-01', '2026-11-10'),
      trip('MY', '2026-11-10', '2026-11-10'),
      trip('TH', '2026-11-10', '2026-11-29'),
    ];
    const s = statusFor(trips, 'DE', 'TH', '2026-11-29');
    assert.equal(s.daysUsed, 20);
  });

  test('two entries that share their travel day are one stay', () => {
    const trips = [trip('TH', '2026-11-01', '2026-11-10'), trip('TH', '2026-11-10', '2026-11-20')];
    assert.equal(statusFor(trips, 'DE', 'TH', '2026-11-20').daysUsed, 20);
  });
});

describe('the visa that counts where you are now', () => {
  const now = parseDate('2026-11-08');
  const inFrance = [trip('FR', '2026-10-01', '2026-11-08')];
  const chip = (visas: UserVisa[], code = 'FR', trips = inFrance) =>
    visaWhileIn(code, calculateAllVisaStatuses(trips, 'US', visas, now), now);

  test('the own national visa, not the count of the area', () => {
    const s = chip([nationalVisa({ id: 7 })]);
    assert.equal(s?.userVisaId, 7);
  });

  test('without one, or before it starts, or in another member state: the area', () => {
    assert.equal(chip([])?.destinationCode, 'SCHENGEN');
    assert.equal(chip([nationalVisa({ id: 7, valid_from: '2026-12-01' })])?.destinationCode, 'SCHENGEN');
    const s = chip([nationalVisa({ id: 7 })], 'IT', [trip('IT', '2026-10-01', '2026-11-08')]);
    assert.equal(s?.destinationCode, 'SCHENGEN');
  });
});
