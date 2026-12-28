import countriesData from '../constants/countries.json';
import germanCityNames from '../constants/cityNames.de.json';

/**
 * Country and city lookups, backed by `constants/countries.json` and
 * `constants/cities.json`.
 *
 * Built from GeoNames by `scripts/build-cities.mjs`, which drops anything
 * marked as a section of a populated place. The previous source
 * (`country-state-city`) had no such marker and listed 97 places for Berlin,
 * of which one was Berlin and 96 were districts: searching for a trip
 * destination offered "Kreuzberg" and "Märkisches Viertel" alongside it.
 *
 * Cities arrive pre-sorted by population, so the first page of a picker and
 * the top of a search are the places people actually mean.
 */

export interface CountryInfo {
  name: string;
  isoCode: string;
  flag: string;
}

export interface CityInfo {
  name: string;
  latlong: { latitude: string; longitude: string };
}

/** [name, latitude, longitude, population, alternateSpellings] */
type CityRow = [string, number, number, number, string[]];

const COUNTRIES = countriesData as unknown as [string, string][];

/**
 * The cities (3.6 MB, 64,000 rows) are read on first use, not at start.
 * Everything that only needs a country name or code, which is most of the
 * app and the visa and tax logic, used to pay for parsing all of them
 * before the first screen, and so did every background location wake.
 */
let _cities: Record<string, CityRow[]> | null = null;
function cities(): Record<string, CityRow[]> {
  if (!_cities) _cities = require('../constants/cities.json') as Record<string, CityRow[]>;
  return _cities;
}

/**
 * Country ISO → city → its German names, where they differ, and the short name of
 * a big city that would otherwise find a small place ("New York" is also listed
 * for York, Nebraska). GeoNames rarely has either.
 */
const GERMAN_CITY_NAMES: Record<string, Record<string, string[]> | undefined> = germanCityNames;

const UNFOLDABLE: Record<string, string> = { ł: 'l', ø: 'o', đ: 'd', ı: 'i', ß: 'ss', æ: 'ae' };

/** Lower case without accents, so "Cancun" and "Krakow" match as typed. */
function fold(text: string): string {
  const lower = text.toLowerCase();
  // Most names are plain ASCII, and this runs over a whole country per keystroke.
  if (!/[^\x00-\x7f]/.test(lower)) return lower;
  return lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[łøđıßæ]/g, (c) => UNFOLDABLE[c]);
}

/** ISO 3166-1 alpha-2 to the regional-indicator pair that renders as a flag. */
function isoToFlag(isoCode: string): string {
  if (isoCode.length !== 2) return '🌍';
  return String.fromCodePoint(
    ...isoCode.toUpperCase().split('').map((c) => 0x1f1e6 + c.charCodeAt(0) - 65),
  );
}

// ─── Lazy caches ─────────────────────────────────────────────────────────────

let _allCountries: CountryInfo[] | null = null;
let _countryNames: string[] | null = null;
let _byLowerName: Map<string, CountryInfo> | null = null;
let _byIso: Map<string, CountryInfo> | null = null;

function ensureCountries() {
  if (_allCountries) return;
  _allCountries = COUNTRIES.map(([isoCode, name]) => ({
    name,
    isoCode,
    flag: isoToFlag(isoCode),
  }));
  _countryNames = _allCountries.map((c) => c.name);
  _byLowerName = new Map(_allCountries.map((c) => [c.name.toLowerCase(), c]));
  _byIso = new Map(_allCountries.map((c) => [c.isoCode.toLowerCase(), c]));
}

/** Country ISO → city names, deduplicated, biggest first. */
const cityNameCache = new Map<string, string[]>();

function getCitiesForIso(isoCode: string): string[] {
  const cached = cityNameCache.get(isoCode);
  if (cached) return cached;

  const rows = cities()[isoCode] ?? [];
  const seen = new Set<string>();
  const names: string[] = [];
  for (const [name] of rows) {
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  cityNameCache.set(isoCode, names);
  return names;
}

// ─── Countries ───────────────────────────────────────────────────────────────

export function getCountryNames(): string[] {
  ensureCountries();
  return _countryNames!;
}

const POPULAR_COUNTRIES = [
  'Germany', 'United States', 'United Kingdom', 'France', 'Spain',
  'Italy', 'Portugal', 'Netherlands', 'Austria', 'Switzerland',
  'Thailand', 'Japan', 'Australia', 'Canada', 'Brazil',
  'Mexico', 'Indonesia', 'Croatia', 'Greece', 'Slovenia',
];

export function getPopularCountries(): string[] {
  return POPULAR_COUNTRIES;
}

export function searchCountries(query: string): string[] {
  if (!query.trim()) return POPULAR_COUNTRIES;
  const q = query.toLowerCase();
  return getCountryNames().filter((c) => c.toLowerCase().includes(q));
}

// ─── Cities ──────────────────────────────────────────────────────────────────

function resolveIsoCode(countryName: string): string {
  ensureCountries();
  return _byLowerName!.get(countryName.toLowerCase())?.isoCode ?? 'XX';
}

export async function getCitiesByCountryPaginated(
  countryName: string,
  page: number = 1,
  limit: number = 100,
): Promise<{ cities: string[]; hasMore: boolean; total: number }> {
  const all = getCitiesForIso(resolveIsoCode(countryName));
  const start = (page - 1) * limit;
  const end = start + limit;
  return { cities: all.slice(start, end), hasMore: end < all.length, total: all.length };
}

export async function searchCitiesByCountry(
  countryName: string,
  query: string,
): Promise<string[]> {
  const iso = resolveIsoCode(countryName);
  const rows = cities()[iso] ?? [];
  const q = fold(query.trim());
  if (!q) return getCitiesForIso(iso).slice(0, 50);
  const german = GERMAN_CITY_NAMES[iso] ?? {};

  // Four tiers, in descending confidence: the query is a name of the city, a
  // name starts with it, contains it, or an alternate spelling matches. The
  // last tier is what lets "Koh Phangan" find the city GeoNames calls "Ko Pha
  // Ngan". The first looks at every row: "Wien" is Vienna, however many places
  // have those letters in their name.
  const exact: string[] = [];
  const exactAlternate: string[] = [];
  const prefix: string[] = [];
  const contains: string[] = [];
  const viaAlternate: string[] = [];
  const seen = new Set<string>();

  for (const [name, , , , alternates] of rows) {
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    const names = [name, ...(german[name] ?? [])].map(fold);
    const others = alternates.map(fold);
    const full = prefix.length + contains.length + viaAlternate.length >= 50;

    let tier: string[] | null = null;
    if (names.includes(q)) tier = exact;
    else if (others.includes(q)) tier = exactAlternate;
    else if (full) continue;
    else if (names.some((n) => n.startsWith(q))) tier = prefix;
    else if (names.some((n) => n.includes(q))) tier = contains;
    else if (others.some((n) => n.includes(q))) tier = viaAlternate;
    if (!tier) continue;
    seen.add(key);
    tier.push(name);
  }
  return [...exact, ...exactAlternate, ...prefix, ...contains, ...viaAlternate];
}

/**
 * The known city closest to a coordinate, within `maxKm`.
 *
 * Used to keep reverse-geocoded names on the same vocabulary as the picker.
 * Apple's geocoder is inconsistent across countries: in Germany it returns
 * "Berlin" for a coordinate in Kreuzberg, but in Thailand it returns
 * "Phra Nakhon District" for central Bangkok. Snapping to the nearest known
 * city gives "Bangkok" in both cases.
 */
export function nearestCity(
  latitude: number,
  longitude: number,
  isoCode: string,
  maxKm: number = 30,
): { name: string; distanceKm: number } | null {
  const rows = cities()[isoCode.toUpperCase()];
  if (!rows) return null;

  // Plain nearest-neighbour is wrong for anywhere inside a large city: a
  // coordinate in Märkisches Viertel is 3 km from the centre of Glienicke and
  // 8 km from the centre of Berlin, and the answer is Berlin. A city reaches
  // roughly as far as its size, so each one gets a radius from its population
  // and the largest whose radius covers the point wins.
  let covering: CityRow | null = null;
  let coveringKm = 0;
  let nearest: CityRow | null = null;
  let nearestKm = Infinity;

  for (const row of rows) {
    const km = haversineKm(latitude, longitude, row[1], row[2]);

    if (km < nearestKm) {
      nearestKm = km;
      nearest = row;
    }
    if (km <= cityRadiusKm(row[3]) && (!covering || row[3] > covering[3])) {
      covering = row;
      coveringKm = km;
    }
  }

  if (covering) {
    // A village that happens to be in the list still belongs to the city next
    // door: Kamala Beach is 15 km from Phuket Town, outside Phuket's radius
    // but inside "Ban Kamala", and nobody says they spent a month in Ban
    // Kamala. Small places hand over to the biggest real city within reach;
    // two real cities next to each other (Düsseldorf, Neuss) keep their own.
    if (covering[3] < SMALL_TOWN_POP) {
      let city: CityRow | null = null;
      let cityKm = 0;
      for (const row of rows) {
        if (row[3] < SMALL_TOWN_POP) continue;
        const km = haversineKm(latitude, longitude, row[1], row[2]);
        if (km <= ABSORB_KM && (!city || row[3] > city[3])) {
          city = row;
          cityKm = km;
        }
      }
      if (city) return { name: city[0], distanceKm: cityKm };
    }
    return { name: covering[0], distanceKm: coveringKm };
  }
  // Nothing claims the point, so fall back to whatever is closest. This is the
  // normal case in the countryside, where the nearest town is the right answer.
  return nearest && nearestKm <= maxKm ? { name: nearest[0], distanceKm: nearestKm } : null;
}

/** Below this a place is a town that borrows its city's name when one is near. */
const SMALL_TOWN_POP = 50_000;
/** How far a town looks for that city. */
const ABSORB_KM = 20;

/**
 * How far a city plausibly extends from the coordinate GeoNames gives for it.
 *
 * Square-rooting the population makes this scale with area rather than
 * headcount, which matches how cities actually spread: Bangkok (5.1M) reaches
 * ~23 km, Berlin (3.4M) ~18 km, a 20k town ~2 km. The floor keeps small towns
 * from claiming only their own centre point; the ceiling stops a megacity from
 * swallowing its neighbours.
 */
function cityRadiusKm(population: number): number {
  if (population <= 0) return MIN_CITY_RADIUS_KM;
  const km = Math.sqrt(population) / 100;
  return Math.min(Math.max(km, MIN_CITY_RADIUS_KM), MAX_CITY_RADIUS_KM);
}

const MIN_CITY_RADIUS_KM = 2;
const MAX_CITY_RADIUS_KM = 25;

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ─── Utilities ───────────────────────────────────────────────────────────────

export function getCountryCode(countryName: string): string {
  return resolveIsoCode(countryName);
}

export function getCountryName(isoCode: string): string | undefined {
  ensureCountries();
  return _byIso!.get(isoCode.toLowerCase())?.name;
}

/**
 * Coordinates for a city by name, from the bundled dataset. Exact name, alias
 * or German name; the biggest match wins when a name repeats. Accents only
 * count when a place is spelled just like that: "Munster" is not Münster. Used
 * where a geocoder is not available (the server placing an agent's stops).
 */
export function findCityCoords(name: string, isoCode: string): { latitude: number; longitude: number; name: string } | null {
  const rows = cities()[isoCode.toUpperCase()];
  if (!rows) return null;
  const german = GERMAN_CITY_NAMES[isoCode.toUpperCase()] ?? {};
  const typed = name.trim().toLowerCase();
  const asSpelled = rows.some((row) => row[0].toLowerCase() === typed);
  const spell = asSpelled ? (text: string) => text.toLowerCase() : fold;
  const wanted = spell(typed);
  let best: CityRow | null = null;
  for (const row of rows) {
    const hit = [row[0], ...(german[row[0]] ?? []), ...row[4]].some((n) => spell(n) === wanted);
    if (hit && (!best || row[3] > best[3])) best = row;
  }
  return best ? { latitude: best[1], longitude: best[2], name: best[0] } : null;
}
