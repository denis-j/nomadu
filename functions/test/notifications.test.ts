import { beforeEach, test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { runUsageThresholdCheck } from '../../lib/notifications';
import type { TaxStatus } from '../../lib/taxCalculations';
import type { VisaStatus } from '../../lib/visaCalculations';
import { phone } from './fakeNotifications';

const visa = (daysUsed: number, daysAllowed: number, over: Partial<VisaStatus> = {}): VisaStatus => ({
  destination: 'Thailand',
  destinationCode: 'TH',
  flag: '',
  ruleLabel: '',
  daysAllowed,
  daysUsed,
  daysRemaining: Math.max(0, daysAllowed - daysUsed),
  percentUsed: (daysUsed / daysAllowed) * 100,
  status: 'ok',
  usagePeriod: '2026-10-28',
  ...over,
});
const schengen = (daysUsed: number) => visa(daysUsed, 90, { destination: 'Schengen Area', destinationCode: 'SCHENGEN', usagePeriod: 'rolling' });

const tax = (daysPresent: number): TaxStatus => ({
  country: 'Spain',
  countryCode: 'ES',
  flag: '',
  ruleLabel: '',
  thresholdDays: 183,
  daysPresent,
  daysRemaining: Math.max(0, 183 - daysPresent),
  percentUsed: (daysPresent / 183) * 100,
  year: 2026,
  periodStart: '2026-01-01',
  periodEnd: '2026-12-31',
  periodKind: 'year',
  status: 'safe',
});

const there = () => true;
const gone = () => false;
const take = () => phone.sent.splice(0).map((n) => `${n.title.trim()} | ${n.body}`);

describe('usage warnings', () => {
  beforeEach(() => phone.reset());

  test('several thresholds at once are one message, and the lower ones do not follow', async () => {
    await runUsageThresholdCheck([visa(56, 60)], [], there);
    assert.deepEqual(take(), ['Visa warning: Thailand | 4 of 60 days left. Plan your exit soon.']);
    await runUsageThresholdCheck([visa(57, 60)], [], there);
    assert.deepEqual(take(), []);
  });

  test('day by day: heads-up, warning, last day, overstay', async () => {
    const seen: Record<number, string[]> = {};
    for (let day = 1; day <= 63; day++) {
      await runUsageThresholdCheck([visa(day, 60)], [], there);
      const sent = take();
      if (sent.length) seen[day] = sent;
    }
    assert.deepEqual(seen, {
      45: ['Visa heads-up: Thailand | 15 of 60 days left.'],
      54: ['Visa warning: Thailand | 6 of 60 days left. Plan your exit soon.'],
      60: ['Visa warning: Thailand | Today is the last of your 60 allowed days.'],
      61: ["Visa overstay: Thailand | You've used 61 of 60 allowed days. Leave as soon as possible."],
    });
  });

  test('nobody is told to leave an area they have left', async () => {
    await runUsageThresholdCheck([schengen(90)], [], gone);
    assert.deepEqual(take(), ["Visa warning: Schengen Area | You've used all 90 allowed days."]);
  });

  test('a rolling window warns again after it emptied', async () => {
    await runUsageThresholdCheck([schengen(82)], [], there);
    assert.equal(take().length, 1);
    await runUsageThresholdCheck([schengen(60)], [], gone);
    assert.equal(take().length, 0);
    await runUsageThresholdCheck([schengen(82)], [], there);
    assert.equal(take().length, 1);
  });

  test('tax: one message with the real number of days', async () => {
    await runUsageThresholdCheck([], [tax(360)], there);
    assert.deepEqual(take(), [
      "Tax residency reached: Spain | You've spent 360 days in Spain. You may now be considered a tax resident. Consult a tax advisor.",
    ]);
    await runUsageThresholdCheck([], [tax(361)], there);
    assert.deepEqual(take(), []);
  });
});
