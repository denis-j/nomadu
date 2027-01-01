import { useEffect, useSyncExternalStore } from 'react';
import { getMeta, setMeta } from './database';
import { emptyFacts, parsePrice, photoIn, parseRating, parseTotal, samePass, searchKey, type StayFacts, type StaySearch } from './stayFinder';
import { complaintsIn, hasObjection, quietIn } from './stayReviews';
import type { PageMessage } from './stayReader';

/**
 * What was seen on Airbnb for a stop, kept on this phone.
 *
 * One JSON text per stop in `app_meta`: a prototype's store, without a table
 * and without the sync. A place worth keeping is filed under the stop like any
 * other (lib/accommodations.ts) and travels from there.
 */

export interface Hunt {
  places: Record<string, StayFacts>;
  searches: Record<string, StaySearch>;
  /** The search looked at last. */
  current: string | null;
}

const EMPTY: Hunt = { places: {}, searches: {}, current: null };
/** Airbnb shows 18 places on a page. */
const PER_PAGE = 18;
const SAVE_AFTER_MS = 600;

const hunts = new Map<string, Hunt>();
const loading = new Map<string, Promise<void>>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const listeners = new Set<() => void>();

const keyOf = (stopSyncId: string) => `stay_hunt:${stopSyncId}`;

function put(stop: string, hunt: Hunt): void {
  hunts.set(stop, hunt);
  listeners.forEach((l) => l());
  clearTimeout(timers.get(stop));
  timers.set(stop, setTimeout(() => {
    setMeta(keyOf(stop), JSON.stringify(hunt)).catch((error) => console.error('Failed to keep what was seen:', error));
  }, SAVE_AFTER_MS));
}

function load(stop: string): Promise<void> {
  let run = loading.get(stop);
  if (!run) {
    run = getMeta(keyOf(stop))
      .then((text): Hunt => {
        if (!text) return EMPTY;
        const kept: Hunt = { ...EMPTY, ...JSON.parse(text) };
        // Places seen before a fact was known of come without it.
        return { ...kept, places: Object.fromEntries(Object.entries(kept.places).map(([id, facts]) => [id, { ...emptyFacts(id), ...facts }])) };
      })
      .catch(() => EMPTY)
      .then((hunt) => {
        // Forgotten while it was being read: it belongs to the account before.
        if (loading.get(stop) !== run) return;
        hunts.set(stop, hunt);
        listeners.forEach((l) => l());
      });
    loading.set(stop, run);
  }
  return run;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** Null until it has been read from the phone. */
export function useHunt(stopSyncId: string): Hunt | null {
  const hunt = useSyncExternalStore(subscribe, () => hunts.get(stopSyncId) ?? null);
  useEffect(() => { if (!hunt) load(stopSyncId); }, [stopSyncId, hunt]);
  return hunt;
}

/** The search looked at last, as long as that was today. */
export function currentSearch(hunt: Hunt | null, now: string): StaySearch | null {
  const search = hunt?.current ? hunt.searches[hunt.current] : null;
  return samePass(search, now) ? search : null;
}

/** For when another account signs in on this phone (lib/localOwner.ts). */
export function forgetHunts(): void {
  timers.forEach((timer) => clearTimeout(timer));
  timers.clear();
  hunts.clear();
  loading.clear();
  listeners.forEach((l) => l());
}

function same(a: StayFacts, b: StayFacts): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Take in what the page said. `currency` is the one it was asked for. */
export function takeIn(stop: string, m: PageMessage, currency: string, now: string): void {
  const hunt = hunts.get(stop);
  if (!hunt) return;

  if (m.type === 'search') {
    const key = searchKey(m.url, currency);
    if (!key) return;
    const known = hunt.searches[key];
    const before = samePass(known, now) ? known : undefined;
    const total = parseTotal(m.heading);
    const seen = new Set(before?.seen ?? []);
    const places = { ...hunt.places };
    let changed = false;
    for (const card of m.cards) {
      if (!card.seen) continue;
      seen.add(card.id);
      const old = places[card.id] ?? emptyFacts(card.id);
      const rating = parseRating(card.rating);
      const price = parsePrice(card.price, currency);
      const next: StayFacts = {
        ...old,
        name: card.name || old.name,
        kind: old.opened_at ? old.kind : card.kind || old.kind,
        // A price that could not be read does not wipe out one that could.
        ...(price ? { price, check_in: card.check_in, check_out: card.check_out } : {}),
        ...(rating ? { rating: rating.rating, reviews: rating.count } : {}),
        photo: old.photo ?? photoIn(card.photo),
      };
      if (places[card.id] && same(old, next)) continue;
      places[card.id] = next;
      changed = true;
    }
    const search: StaySearch = {
      key,
      url: m.url,
      // The count moves by one or two from page to page. The highest is the one that promises least.
      total: Math.max(total?.count ?? 0, before?.total ?? 0) || null,
      more: !!total?.more || !!before?.more,
      reachable: m.pages !== null && m.pages_url !== null && searchKey(m.pages_url, currency) === key ? m.pages * PER_PAGE : before?.reachable ?? null,
      seen: [...seen],
      at: now,
    };
    if (!changed && hunt.current === key && before && JSON.stringify({ ...before, at: now }) === JSON.stringify(search)) return;
    put(stop, { places, searches: { ...hunt.searches, [key]: search }, current: key });
    return;
  }

  if (m.type === 'listing' && m.complete) {
    const old = hunt.places[m.id] ?? emptyFacts(m.id);
    const price = parsePrice(m.price, currency);
    // The page brings twenty reviews and more as one scrolls through them; the most read so far count.
    const read = m.reviews.length >= old.reviews_read;
    const next: StayFacts = {
      ...old,
      name: m.name || old.name,
      kind: m.kind || old.kind,
      ...(price ? { price, check_in: m.check_in, check_out: m.check_out } : {}),
      rating: m.rating ?? old.rating,
      reviews: m.count ?? old.reviews,
      opened_at: old.opened_at ?? now,
      address: m.address ?? old.address,
      photo: photoIn(m.photo) ?? old.photo,
      ...(m.lat !== null && m.lng !== null ? { latitude: m.lat, longitude: m.lng } : {}),
      has: m.has,
      lacks: m.lacks,
      topics: m.topics,
      complaints: read ? complaintsIn(m.reviews) : old.complaints,
      quiet: read ? quietIn([...m.reviews, ...m.topics.filter((x) => !hasObjection(x.text)).map((x) => x.text)]) : old.quiet,
      wifi_speed: Number(/(\d+)\s*(?:mbit|mbps)/i.exec(m.wifi)?.[1]) || null,
      reviews_read: read ? m.reviews.length : old.reviews_read,
    };
    if (hunt.places[m.id] && same(old, next)) return;
    put(stop, { ...hunt, places: { ...hunt.places, [m.id]: next } });
  }
}

export function setRejected(stop: string, id: string, rejected: boolean): void {
  const hunt = hunts.get(stop);
  if (!hunt) return;
  put(stop, { ...hunt, places: { ...hunt.places, [id]: { ...(hunt.places[id] ?? emptyFacts(id)), rejected } } });
}
