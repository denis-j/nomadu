import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import germanCityNames from '../../constants/cityNames.de.json';
import { formatDayRange } from '../../lib/days';
import { statsFromTrips } from '../../lib/stats';
import { findCityCoords, getCountryName, searchCitiesByCountry } from '../../utils/geography';

describe('finding a city', () => {
  test('every German name in the list finds its city first, with coordinates', async () => {
    for (const [iso, cities] of Object.entries(germanCityNames)) {
      const country = getCountryName(iso);
      assert.ok(country, iso);
      for (const [city, names] of Object.entries(cities)) {
        for (const name of names) {
          assert.equal((await searchCitiesByCountry(country, name))[0], city, `${iso} ${name}`);
          assert.equal(findCityCoords(name, iso)?.name, city, `${iso} ${name}`);
        }
      }
    }
  });

  test('the exact name comes before longer ones that contain it', async () => {
    assert.equal((await searchCitiesByCountry('Austria', 'wien'))[0], 'Vienna');
    assert.equal((await searchCitiesByCountry('Italy', 'Rom'))[0], 'Rome');
  });

  test('a short name finds the big city, not a small place that also has it', async () => {
    for (const [country, iso, name, city] of [
      ['United States', 'US', 'New York', 'New York City'],
      ['Germany', 'DE', 'Halle', 'Halle (Saale)'],
      ['United Kingdom', 'GB', 'Newcastle', 'Newcastle upon Tyne'],
    ]) {
      assert.equal((await searchCitiesByCountry(country, name))[0], city);
      assert.equal(findCityCoords(name, iso)?.name, city);
    }
    assert.equal(Math.round(findCityCoords('New York', 'US')!.longitude), -74);
    assert.equal(findCityCoords('York', 'US')?.name, 'York');
  });

  test('accents do not have to be typed', async () => {
    assert.equal((await searchCitiesByCountry('Mexico', 'cancun'))[0], 'Cancún');
    assert.equal((await searchCitiesByCountry('Poland', 'lodz'))[0], 'Łódź');
  });

  test('a place spelled just like that wins over one with an accent', () => {
    assert.equal(findCityCoords('Munster', 'DE')?.name, 'Munster');
    assert.equal(findCityCoords('Münster', 'DE')?.name, 'Münster');
  });
});

test('one day is one date, not a range', () => {
  assert.equal(formatDayRange('2026-09-12', '2026-09-12').includes('–'), false);
  assert.equal(formatDayRange('2026-09-12', '2026-09-13').includes('–'), true);
});

test('a stay that begins on the last day of the window counts', () => {
  const trips = [{ city: 'Hanoi', country: 'Vietnam', country_code: 'VN', start_date: '2025-12-31', end_date: '2026-01-05' }];
  const old = statsFromTrips(trips, 2025, 'DE', [2025, 2026], new Date(2026, 11, 26, 9));
  assert.deepEqual([old.totalCountries, old.daysAway, old.stops], [1, 1, 1]);

  const today = [{ ...trips[0], start_date: '2026-12-26', end_date: null }];
  const now = statsFromTrips(today, 2026, 'DE', [2026], new Date(2026, 11, 26, 9));
  assert.deepEqual([now.totalCountries, now.daysAway, now.stops], [1, 1, 1]);
});
