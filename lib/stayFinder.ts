/**
 * Looking for a place on Airbnb inside the app (app/(tabs)/(plans)/stay-search.tsx).
 *
 * The person browses, Nomadu reads along: lib/stayReader.ts runs in the page
 * they opened and hands over what stands there, this file decides what it
 * means. Only facts are stored (lib/stayFinderStore.ts); a verdict is always
 * worked out from them, so changing the budget changes every verdict at once.
 *
 * Two rules keep the verdicts worth trusting. Only a fact rules a place out:
 * the price, a thing the host says is not there, the kind of place. What
 * guests write, and whatever could not be read, is at most something to
 * check, with the sentence it came from. And a place nobody has opened yet is
 * "open", never "fits": a card in the results says too little for that.
 *
 * Pure, so the tests (functions/test/stayFinder.test.ts) can hold it to this.
 */

import type { AccommodationOption, AccommodationRequirements } from './accommodationModel';
import { COMPLAINT_TOPICS, hasObjection, namesNoise, quietDoubted, type Complaint, type ComplaintTopic } from './stayReviews';

// ─── What is looked for ──────────────────────────────────────────────────────

export interface StayCriteria {
  check_in: string;
  check_out: string;
  nights: number;
  /** Most per night, in `currency`. */
  nightly: number | null;
  currency: string;
  areas: string[];
  amenities: string[];
  /** A flat of one's own was asked for, so a room in someone's place or a hotel is out. */
  entirePlace: boolean;
}

/** From here on Airbnb quotes, and filters by, a price per month. */
export const MONTHLY_FROM = 28;
const DAYS_IN_MONTH = 30;
/** A little over budget is shown and marked, not hidden: that is the place one would regret missing. */
export const BUDGET_SLACK = 1.1;

function nightsOf(checkIn: string, checkOut: string): number {
  return Math.max(1, Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000));
}

export function criteriaOf(req: AccommodationRequirements, stay: { check_in: string; check_out: string }, fallbackCurrency: string): StayCriteria {
  const nights = nightsOf(stay.check_in, stay.check_out);
  // Both can be set (an agent may write a ceiling for the whole stay): the stricter one holds.
  const ceilings = [req.budget_per_night, req.budget_total === null ? null : req.budget_total / nights].filter((n): n is number => n !== null);
  return {
    ...stay,
    nights,
    nightly: ceilings.length ? Math.min(...ceilings) : null,
    currency: req.currency ?? fallbackCurrency,
    areas: req.areas,
    amenities: req.amenities,
    entirePlace: req.type === 'apartment' || req.type === 'condo',
  };
}

/** Whether anything was asked for: without that a place can have no complaints, but not be what one wanted. */
export function hasWishes(c: StayCriteria): boolean {
  return c.nightly !== null || c.areas.length > 0 || c.amenities.length > 0 || c.entirePlace;
}

/**
 * Airbnb's own numbers for what the app calls an amenity. They are part of the
 * id of every entry in a listing's amenities, whatever language it is shown in.
 */
const AMENITY_IDS: Record<string, number[]> = {
  wifi: [4],
  desk: [47],
  ac: [5],
  kitchen: [8],
  washer: [33],
  gym: [15],
  pool: [7],
  balcony: [100],
  parking: [9, 10, 23],
  breakfast: [16],
};
/** Left to Airbnb's filter. The others have no filter, or one that hides too much (parking in the street). */
const FILTERED = ['wifi', 'desk', 'ac', 'kitchen', 'washer', 'gym', 'pool', 'breakfast'];

function filteredAmenities(c: StayCriteria): string[] {
  return c.amenities.filter((a) => FILTERED.includes(a));
}

/** The most Airbnb is asked to show, in the unit it filters by: the month from 28 nights on, else the whole stay. */
export function priceCeiling(c: StayCriteria): number | null {
  if (c.nightly === null) return null;
  return Math.round(c.nightly * (c.nights >= MONTHLY_FROM ? DAYS_IN_MONTH : c.nights) * BUDGET_SLACK);
}

/** The search as a person would set it up: place, dates, budget and what can be ticked. */
export function searchUrl(city: string, country: string, c: StayCriteria, language: string): string {
  const slug = [city, country].filter(Boolean).map((s) => encodeURIComponent(s.trim().replace(/\s+/g, '-'))).join('--');
  const q: [string, string][] = [
    ['checkin', c.check_in],
    ['checkout', c.check_out],
    ['adults', '1'],
    ['currency', c.currency],
    ['locale', language],
  ];
  const ceiling = priceCeiling(c);
  if (ceiling !== null) {
    // 2: the amount is for the stay as it is quoted, not for a night.
    q.push(['price_max', String(ceiling)], ['price_filter_input_type', '2'], ['price_filter_num_nights', String(c.nights)]);
  }
  for (const a of filteredAmenities(c)) q.push(['amenities[]', String(AMENITY_IDS[a][0])]);
  if (c.entirePlace) q.push(['room_types[]', 'Entire home/apt']);
  return `https://www.airbnb.com/s/${slug}/homes?${q.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}`;
}

/** A search taken up again, on the page it was left at. Only that is carried over: Airbnb's address also holds how its map was pulled. */
export function resumedUrl(wanted: string, left: string): string {
  const cursor = /[?&]cursor=([^&#]+)/.exec(left)?.[1];
  return cursor ? `${wanted}&pagination_search=true&cursor=${cursor}` : wanted;
}

export function listingUrl(id: string, c: StayCriteria): string {
  return `https://www.airbnb.com/rooms/${id}?check_in=${c.check_in}&check_out=${c.check_out}&adults=1&currency=${c.currency}`;
}

/** airbnb.com, airbnb.de, airbnb.co.uk: the only pages whose words are listened to. */
export function isAirbnb(url: string): boolean {
  const host = /^https:\/\/([^/?#:]+)/.exec(url)?.[1]?.toLowerCase() ?? '';
  return /^(www\.|[a-z]{2}\.)?airbnb\.(com?\.)?[a-z]{2,3}$/.test(host);
}

export function listingIdOf(url: string | null | undefined): string | null {
  return /airbnb\.[a-z.]+\/rooms\/(?:[a-z]+\/)?(\d+)/.exec(url ?? '')?.[1] ?? null;
}

// ─── Reading what the page says ──────────────────────────────────────────────

export type PriceUnit = 'night' | 'month' | 'total';
export interface StayPrice {
  amount: number;
  currency: string;
  unit: PriceUnit;
}

/** "1.512", "1,512", "43,78", "1 234 567": the last mark is a decimal one only with one or two digits behind it. */
export function parseNumber(text: string): number | null {
  const s = text.replace(/[\s\u00a0\u202f'\u2019]/g, '');
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const m = /^(.*)[.,](\d{1,2})$/.exec(s);
  const n = m ? Number(`${m[1].replace(/[.,]/g, '')}.${m[2]}`) : Number(s.replace(/[.,]/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** Signs that mean one currency, the longer ones first: "R$" is not "$". */
const SIGNS: [string, string][] = [
  ['R$', 'BRL'], ['€', 'EUR'], ['£', 'GBP'], ['฿', 'THB'], ['₫', 'VND'], ['₹', 'INR'], ['zł', 'PLN'], ['₩', 'KRW'], ['₱', 'PHP'], ['₺', 'TRY'], ['₪', 'ILS'], ['Kč', 'CZK'],
];
/** Signs several share: they mean the one that was asked for, if it is among them, else the first. */
const SHARED: [RegExp, string[]][] = [
  [/\$/, ['USD', 'AUD', 'CAD', 'NZD', 'SGD', 'HKD', 'MXN', 'TWD', 'CLP', 'COP', 'ARS']],
  [/[¥￥]/, ['JPY', 'CNY']],
  [/\bkr\b/i, ['SEK', 'NOK', 'DKK', 'ISK']],
];

/** Null when the text does not say: an amount in an unknown currency is not a price one can hold against a budget. */
function currencyIn(text: string, asked: string): string | null {
  const sign = SIGNS.find(([s]) => text.includes(s));
  if (sign) return sign[1];
  if (new RegExp(`(^|[^A-Z])${asked}([^A-Z]|$)`).test(text)) return asked;
  const shared = SHARED.find(([s]) => s.test(text));
  if (shared) return shared[1].includes(asked) ? asked : shared[1][0];
  return /(?:^|[^A-Za-z])([A-Z]{3})(?=[^A-Za-z]|$)/.exec(text)?.[1] ?? null;
}

/**
 * "440 € monatlich, ursprünglich 1.512 €", "€113 for 5 nights", "90 € Gesamtpreis".
 * The first amount is the one to pay. Null when the unit is not said: a guess
 * here would rule places out for a price they do not have.
 */
export function parsePrice(text: string, asked: string): StayPrice | null {
  const m = /\d{1,3}(?:[\s\u00a0\u202f'\u2019.,]\d{2,3})*[\s\u00a0\u202f'\u2019.,]\d{3}(?:[.,]\d{1,2})?(?!\d)|\d+(?:[.,]\d{1,2})?(?!\d)/.exec(text);
  const amount = m ? parseNumber(m[0]) : null;
  if (!m || amount === null || amount <= 0) return null;
  const rest = text.slice(m.index).toLowerCase();
  const unit: PriceUnit | null = /monat|month/.test(rest)
    ? 'month'
    : /gesamt|total|insgesamt|(für|for) \d+ (nächte|nacht|night)/.test(rest)
      ? 'total'
      : /nacht|night/.test(rest)
        ? 'night'
        : null;
  if (!unit) return null;
  const currency = currencyIn(text, asked);
  return currency ? { amount, currency, unit } : null;
}

/** "Durchschnittliche Bewertung: 4,72 von 5, 110 Bewertungen", "4.94 out of 5 average rating, 190 reviews". */
export function parseRating(text: string): { rating: number; count: number } | null {
  const rating = /(\d(?:[.,]\d{1,2})?)\s*(?:von|out of)\s*5/.exec(text.replace(/\u00a0/g, ' '));
  const count = /([\d.,]+)\s*(?:bewertung|review)/i.exec(text.replace(/\u00a0/g, ' '));
  if (!rating) return null;
  return { rating: Number(rating[1].replace(',', '.')), count: count ? Number(count[1].replace(/\D/g, '')) : 0 };
}

/** "Über 1.000 Unterkünfte", "143 homes in Da Nang". `more`: Airbnb does not say how many exactly. */
export function parseTotal(text: string): { count: number; more: boolean } | null {
  const m = /\d[\d.,\u00a0 ]*/.exec(text);
  if (!m) return null;
  const count = Number(m[0].replace(/\D/g, ''));
  return Number.isFinite(count) ? { count, more: /über|over|more than|>|\+/i.test(text) } : null;
}

/** Only what changes which places come up, so page 2 is the same search as page 1. */
const SCOPE_PARAMS = [
  'checkin', 'checkout', 'adults', 'children', 'infants', 'pets', 'price_min', 'price_max', 'amenities', 'room_types',
  'l2_property_type_ids', 'property_type_id', 'min_bedrooms', 'min_beds', 'min_bathrooms', 'guest_favorite', 'superhost', 'ib',
  'flexible_cancellation', 'host_languages', 'accessibilities', 'ne_lat', 'ne_lng', 'sw_lat', 'sw_lng',
  'bathroom_privacy', 'tier_ids', 'kg_and_tags', 'neighborhood_ids', 'min_review_score', 'keywords',
];

function paramsOf(url: string): [string, string][] {
  const decode = (s: string) => { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; } };
  return (url.split('#')[0].split('?')[1] ?? '').split('&').map((p) => {
    const i = p.indexOf('=');
    return [decode(i < 0 ? p : p.slice(0, i)).replace(/\[\]$/, ''), decode(i < 0 ? '' : p.slice(i + 1))];
  });
}

/**
 * Names a search, so "seen 36 of 143" counts within one and the same. The
 * currency is the one asked for, since Airbnb's links leave it out and 990 is
 * another ceiling in dollars. Null for a page that is no search.
 */
export function searchKey(url: string, currency: string): string | null {
  const place = /^https:\/\/[^/]+\/s\/([^/?#]+)/.exec(url)?.[1];
  if (!place) return null;
  const kept = paramsOf(url).filter(([k, v]) => v !== '' && SCOPE_PARAMS.includes(k)).map(([k, v]) => `${k}=${v}`);
  let name = place;
  try { name = decodeURIComponent(place); } catch { /* as it stands */ }
  return [name.toLowerCase(), currency, ...[...new Set(kept)].sort()].join('&');
}

// ─── A place, as far as it is known ──────────────────────────────────────────

/** What Airbnb sums up from every review on one subject: "Most guests find …, but several noted …". */
export interface ReviewTopic {
  /** QUIET, CLEANLINESS, LOCATION: the same in every language. */
  name: string;
  label: string;
  count: number;
  text: string;
}

export interface StayFacts {
  id: string;
  name: string;
  /** "Zimmer in Sơn Trà": the kind of place and the district, as the card says it. */
  kind: string;
  price: StayPrice | null;
  /** The dates the price is for. */
  check_in: string | null;
  check_out: string | null;
  rating: number | null;
  reviews: number;
  /** ISO date-time. Opened means read: everything below is from the listing itself. */
  opened_at: string | null;
  address: string | null;
  has: number[];
  lacks: number[];
  topics: ReviewTopic[];
  complaints: Complaint[];
  reviews_read: number;
  /** How many of the texts read call it quiet. */
  quiet: number;
  /** Mbit/s, where the host had it measured. */
  wifi_speed: number | null;
  /** Its first picture, without a size (`photoAt`). */
  photo: string | null;
  latitude: number | null;
  longitude: number | null;
  /** The person said no. */
  rejected: boolean;
}

export function emptyFacts(id: string): StayFacts {
  return {
    id, name: '', kind: '', price: null, check_in: null, check_out: null, rating: null, reviews: 0, opened_at: null, address: null,
    has: [], lacks: [], topics: [], complaints: [], reviews_read: 0, quiet: 0, wifi_speed: null,
    photo: null, latitude: null, longitude: null, rejected: false,
  };
}

/** Airbnb's picture server and nothing else: any script on the page can say where a picture is. */
export function photoIn(url: string): string | null {
  const bare = url.split(/[?#]/)[0];
  return /^https:\/\/[a-z0-9-]+\.muscache\.com\/\S+$/.test(bare) ? bare : null;
}

/** The widths it cuts pictures to, close enough to a thumbnail and to a card across the screen. */
export function photoAt(photo: string, size: 'thumb' | 'card'): string {
  return `${photo}?im_w=${size === 'thumb' ? 240 : 1200}`;
}

/** Per night, or null when it is not known for these dates and this currency. */
export function nightlyPrice(f: StayFacts, c: StayCriteria): number | null {
  if (!f.price || f.price.currency !== c.currency || f.check_in !== c.check_in || f.check_out !== c.check_out) return null;
  if (f.price.unit === 'night') return f.price.amount;
  return f.price.amount / (f.price.unit === 'month' ? DAYS_IN_MONTH : c.nights);
}

// ─── The verdict ─────────────────────────────────────────────────────────────

/** A `note` is worth knowing and changes nothing: one guest's trouble, a "but" about something nobody asked for. */
export type Level = 'ok' | 'note' | 'check' | 'out';
export type Verdict = 'fits' | 'check' | 'open' | 'out';
export type ReasonKey =
  | 'rejected' | 'price' | 'priceNear' | 'priceUnknown' | 'kind' | 'area' | 'areaOther' | 'amenity' | 'amenityMissing' | 'amenityUnsaid'
  | 'amenityUnknown' | 'wifi' | 'wifiSpeed' | 'wifiSlow' | 'quiet' | 'quietNoComplaint' | 'quietUnsaid' | 'complaint' | 'objection' | 'fewReviews' | 'lowRating';

export interface Reason {
  key: ReasonKey;
  level: Level;
  /** The amenity or the complaint it is about. */
  about?: string;
  /** How many guests, or how many percent over the budget. */
  count?: number;
  /** Their words, or Airbnb's summary of them. */
  quotes?: string[];
}

export interface Judgement {
  verdict: Verdict;
  /** The worst first. */
  reasons: Reason[];
}

const fold = (s: string) => s.toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const FEW_REVIEWS = 3;
/** Airbnb's average is near 4.8: below this guests were let down. */
const GOOD_RATING = 4.5;
/** Nobody complaining means something once this many have been read, and a single complaint little. */
const ENOUGH_REVIEWS = 10;
/** Mbit/s. Below this a video call is a gamble. */
const SLOW_WIFI = 20;
/** Only these words start a card that is a room and not a place of one's own. */
const ROOM = /^(zimmer|privatzimmer|hotelzimmer|gemeinschaftszimmer|geteiltes zimmer|room|private room|hotel room|shared room|bett|bed)\b/i;

export function judge(f: StayFacts, c: StayCriteria): Judgement {
  const reasons: Reason[] = [];
  const add = (r: Reason) => reasons.push(r);
  const opened = f.opened_at !== null;

  if (f.rejected) add({ key: 'rejected', level: 'out' });

  if (c.nightly !== null) {
    const nightly = nightlyPrice(f, c);
    if (nightly === null) add({ key: 'priceUnknown', level: 'check' });
    else if (nightly <= c.nightly) add({ key: 'price', level: 'ok' });
    else if (nightly <= c.nightly * BUDGET_SLACK) add({ key: 'priceNear', level: 'check', count: Math.max(1, Math.round((nightly / c.nightly - 1) * 100)) });
    else add({ key: 'price', level: 'out', count: Math.round((nightly / c.nightly - 1) * 100) });
  } else if (opened && (!f.price || f.check_in !== c.check_in || f.check_out !== c.check_out)) {
    // Without a budget the price itself does not matter, but none for these dates may mean it is not free.
    add({ key: 'priceUnknown', level: 'check' });
  }

  if (c.entirePlace && ROOM.test(f.kind)) add({ key: 'kind', level: 'out' });

  if (c.areas.length) {
    const where = fold(`${f.kind} ${f.address ?? ''} ${f.name}`);
    const there = c.areas.some((a) => a.trim() && where.includes(fold(a.trim())));
    add(there ? { key: 'area', level: 'ok' } : { key: 'areaOther', level: 'check' });
  }

  if (f.rating !== null && f.rating < GOOD_RATING) add({ key: 'lowRating', level: 'check' });

  if (opened) {
    const said = (topic: ComplaintTopic) => f.complaints.filter((x) => x.topic === topic);
    const wanted = new Set<ComplaintTopic>();
    // Noise is summed up under "quiet" in one listing, under "location" in the next.
    const noiseTopics = c.amenities.includes('quiet')
      ? f.topics.filter((t) => t.name === 'NOISE' || (t.name === 'QUIET' ? quietDoubted(t.text) : namesNoise(t.text)))
      : [];
    for (const a of c.amenities) {
      if (a === 'quiet') {
        wanted.add('noise');
        const noise = said('noise');
        const quiet = f.topics.find((t) => t.name === 'QUIET');
        const objection = noiseTopics.map((t) => t.text);
        if (noise.length || objection.length) add({ key: 'complaint', level: 'check', about: 'noise', count: noise.length, quotes: [...objection, ...noise.map((x) => x.quote)] });
        else if (quiet || f.quiet > 0) add({ key: 'quiet', level: 'ok', count: Math.max(quiet?.count ?? 0, f.quiet) });
        else if (f.reviews_read >= ENOUGH_REVIEWS) add({ key: 'quietNoComplaint', level: 'ok', count: f.reviews_read });
        else add({ key: 'quietUnsaid', level: 'check' });
        continue;
      }
      const ids = AMENITY_IDS[a];
      if (!ids) add({ key: 'amenityUnknown', level: 'check', about: a });
      // "Wi-Fi" only says that there is some; how fast is known where the host measured it.
      else if (a === 'wifi' && f.has.includes(ids[0])) {
        if (f.wifi_speed === null) add({ key: 'wifi', level: 'ok' });
        else add({ key: f.wifi_speed < SLOW_WIFI ? 'wifiSlow' : 'wifiSpeed', level: f.wifi_speed < SLOW_WIFI ? 'check' : 'ok', count: f.wifi_speed });
      }
      else if (ids.some((n) => f.has.includes(n))) add({ key: 'amenity', level: 'ok', about: a });
      else if (ids.some((n) => f.lacks.includes(n))) add({ key: 'amenityMissing', level: 'out', about: a });
      else add({ key: 'amenityUnsaid', level: 'check', about: a });
      if (a === 'wifi') {
        wanted.add('wifi');
        const wifi = said('wifi');
        if (wifi.length) add({ key: 'complaint', level: 'check', about: 'wifi', count: wifi.length, quotes: wifi.map((x) => x.quote) });
      }
    }
    // What nobody asked about, but one would want to know before paying.
    for (const topic of COMPLAINT_TOPICS) {
      const quotes = said(topic).map((x) => x.quote);
      if (!wanted.has(topic) && quotes.length) add({ key: 'complaint', level: quotes.length >= 2 || f.reviews_read < ENOUGH_REVIEWS ? 'check' : 'note', about: topic, count: quotes.length, quotes });
    }
    const objections = f.topics.filter((t) => !noiseTopics.includes(t) && hasObjection(t.text));
    for (const t of objections) add({ key: 'objection', level: 'note', about: t.label, count: t.count, quotes: [t.text] });
    if (f.reviews < FEW_REVIEWS) add({ key: 'fewReviews', level: 'check', count: f.reviews });
  }

  const order: Record<Level, number> = { out: 0, check: 1, note: 2, ok: 3 };
  reasons.sort((a, b) => order[a.level] - order[b.level]);
  const worst = reasons[0]?.level ?? 'ok';
  return { verdict: worst === 'out' ? 'out' : !opened ? 'open' : worst === 'check' ? 'check' : 'fits', reasons };
}

// ─── The tally ───────────────────────────────────────────────────────────────

/** One search on Airbnb and how far it has been looked through. */
export interface StaySearch {
  key: string;
  url: string;
  total: number | null;
  /** "Over 1,000": the real number is not said. */
  more: boolean;
  /** How many Airbnb lets one page through, far fewer than it counts. */
  reachable: number | null;
  seen: string[];
  /** ISO date-time of the last look. */
  at: string;
}

const PASS_MS = 12 * 3_600_000;

/**
 * Is this still the same look through the results? After half a day places
 * have gone and come, and "40 of 40 seen" would count the gone ones for the
 * new. What is known about each place stays, only the counting starts again.
 */
export function samePass(search: StaySearch | null | undefined, now: string): search is StaySearch {
  return !!search && Date.parse(now) - Date.parse(search.at) < PASS_MS;
}

export interface Tally {
  seen: number;
  /** What can be looked at in this search, null while Airbnb has not said. */
  of: number | null;
  /** There is more than Airbnb shows: a narrower search is the only way to see everything. */
  capped: boolean;
  done: boolean;
  groups: Record<Verdict, { facts: StayFacts; judgement: Judgement }[]>;
}

export function tally(places: Record<string, StayFacts>, search: StaySearch | null, c: StayCriteria): Tally {
  const groups: Tally['groups'] = { fits: [], check: [], open: [], out: [] };
  for (const facts of Object.values(places)) {
    const judgement = judge(facts, c);
    groups[judgement.verdict].push({ facts, judgement });
  }
  // Well rated by many first: 4.9 from 200 guests says more than 5.0 from two.
  const weight = (f: StayFacts) => (f.rating === null ? 0 : (f.rating * f.reviews + 4.5 * 10) / (f.reviews + 10));
  for (const list of Object.values(groups)) list.sort((a, b) => weight(b.facts) - weight(a.facts));

  const seen = search?.seen.length ?? 0;
  const total = search?.total ?? null;
  const reachable = search?.reachable ?? null;
  const capped = !!search && total !== null && (search.more || (reachable !== null && total > reachable));
  const said = total === null ? null : capped && reachable !== null ? Math.min(total, reachable) : total;
  // More seen than there should be: the results moved meanwhile, and the number is worth nothing.
  const of = said !== null && seen > said ? null : said;
  return { seen, of, capped, done: of !== null && of > 0 && !capped && seen === of, groups };
}

/** A place as it is filed under the stop, next to the ones added by hand or by an agent. */
export function optionInput(f: StayFacts, c: StayCriteria, now: string): Partial<AccommodationOption> {
  const nightly = nightlyPrice(f, c);
  return {
    name: f.name || f.kind || 'Airbnb',
    platform: 'Airbnb',
    url: listingUrl(f.id, c),
    address: f.address,
    latitude: f.latitude,
    longitude: f.longitude,
    image_url: f.photo && photoAt(f.photo, 'card'),
    check_in: c.check_in,
    check_out: c.check_out,
    price_per_night: nightly === null ? null : Math.round(nightly * 100) / 100,
    currency: nightly === null ? null : c.currency,
    ...(f.rating === null ? {} : { rating: f.rating, rating_scale: 5 as const }),
    review_count: f.reviews,
    amenities: Object.keys(AMENITY_IDS).filter((a) => AMENITY_IDS[a].some((n) => f.has.includes(n))),
    last_checked_at: now,
  };
}
