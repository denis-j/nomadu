/**
 * What the pages about a place to stay do to a plan, and how they read it.
 *
 * To a person a place is either saved or booked. The model
 * (lib/accommodationModel.ts, shared with the agents' API) knows more steps
 * than that; the functions here put its own transitions together so that one
 * tap is one change. An agent's finer steps stay in the plan untouched.
 *
 * Pure, so the tests (functions/test/stayPlan.test.ts) can hold it to this.
 */

import {
  addOption,
  clearBooking,
  optionNightlyPrice,
  primaryOption,
  removeOption,
  saveBooking,
  selectOption,
  setStatus,
  updateOption,
  updatePlan,
  type AccommodationBooking,
  type AccommodationOption,
  type AccommodationPlan,
} from './accommodationModel';
import { listingIdOf, photoAt, type StayFacts } from './stayFinder';

// ─── Changes ─────────────────────────────────────────────────────────────────

/** There is a bed: booked, moved in, or stayed. A cancelled booking is none, its details may still be there. */
export function isBooked(plan: Pick<AccommodationPlan, 'status' | 'booking'>): boolean {
  return plan.status !== 'cancelled' && (plan.booking !== null || ['booked', 'checked_in', 'completed'].includes(plan.status));
}

/** Whether a booking says more than which place it is for, so that losing it is worth a question. */
export function hasDetails(booking: AccommodationBooking | null): boolean {
  return !!booking && Object.entries(booking).some(([key, value]) => key !== 'option_id' && value !== null);
}

/** Who files or books a place needs one, whatever the plan said before. */
const wanted = (plan: AccommodationPlan) => (plan.needed ? plan : updatePlan(plan, { needed: true }));

/**
 * This place is the one. Only that is said: no price, address or link is made
 * up. What was noted for another booking (its door code!) goes with it.
 */
export function bookOption(plan: AccommodationPlan, optionId: string): AccommodationPlan {
  const clean = plan.booking && plan.booking.option_id !== optionId ? clearBooking(plan) : plan;
  return saveBooking(wanted(clean.status === 'cancelled' ? setStatus(clean, 'open') : clean), { option_id: optionId });
}

/** Not booked after all: the places stay, none of them picked. */
export function unbook(plan: AccommodationPlan): AccommodationPlan {
  return selectOption(clearBooking(plan), null);
}

/** One more place. Looking again after a stay was called off brings the plan back, unless its old booking would come back too. */
export function addPlace(plan: AccommodationPlan, input: unknown, id: string): AccommodationPlan {
  return addOption(wanted(plan.status === 'cancelled' && !plan.booking ? setStatus(plan, 'open') : plan), input, id);
}

/** One place less; without any left the plan is back to looking. */
export function withoutPlace(plan: AccommodationPlan, id: string): AccommodationPlan {
  const next = removeOption(plan, id);
  return next.options.length === 0 && (next.status === 'options_available' || next.status === 'deciding') ? setStatus(next, 'searching') : next;
}

/** The picture and the point of a place that was filed without them, as soon as the search has come across it. The same plan when there is nothing to add. */
export function withSeen<T extends AccommodationPlan>(plan: T, seen: Record<string, StayFacts>): T {
  let added = false;
  const options = plan.options.map((o) => {
    const f = seen[listingIdOf(o.url) ?? ''];
    if (!f) return o;
    const photo = o.image_url === null && f.photo !== null;
    const point = o.latitude === null && f.latitude !== null;
    if (!photo && !point) return o;
    added = true;
    return { ...o, ...(photo && { image_url: photoAt(f.photo!, 'card') }), ...(point && { latitude: f.latitude, longitude: f.longitude }) };
  });
  return added ? { ...plan, options } : plan;
}

/** The pictures found behind the links of places, by place. One that got a picture or another link in the meantime keeps it. */
export function withPictures<T extends AccommodationPlan>(plan: T, found: { id: string; url: string | null; image: string }[]): T {
  const fits = (o: AccommodationOption) => (o.image_url === null ? found.find((f) => f.id === o.id && f.url === o.url) : undefined);
  return plan.options.some(fits) ? { ...plan, options: plan.options.map((o) => ({ ...o, image_url: fits(o)?.image ?? o.image_url })) } : plan;
}

// ─── The form ────────────────────────────────────────────────────────────────

/** An amount with its currency: a change to one is a change to both. Text that is no number is handed on for the model to refuse. */
export interface Money {
  amount: number | string | null;
  currency: string | null;
}

export interface PlaceFields {
  name: string | null;
  url: string | null;
  address: string | null;
  total: Money;
  notes: string | null;
}

export interface BookingFields {
  booking_reference: string | null;
  booking_url: string | null;
  address: string | null;
  check_in_info: string | null;
  check_out_info: string | null;
  provider_contact: string | null;
  paid: Money;
  notes: string | null;
}

/** Only the fields that were touched. What a form does not send keeps what an agent filed. */
export function touched<T extends object>(before: T, after: T): Partial<T> {
  return Object.fromEntries(Object.entries(after).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key as keyof T]))) as Partial<T>;
}

/**
 * The touched fields as the model takes them. A new total replaces the price
 * per night, which was another price; the page works it out again.
 */
export function placeInput(fields: Partial<PlaceFields>, now: string): Record<string, unknown> {
  const { total, url, ...rest } = fields;
  return {
    ...rest,
    ...(url === undefined ? {} : { url, platform: platformOf(url) }),
    ...(total === undefined
      ? {}
      : total.amount === null
        ? { total_price: null, price_per_night: null }
        : { total_price: total.amount, currency: total.currency, price_per_night: null, last_checked_at: now }),
  };
}

export function bookingInput(fields: Partial<BookingFields>): Record<string, unknown> {
  const { paid, ...rest } = fields;
  return { ...rest, ...(paid === undefined ? {} : paid.amount === null ? { price: null } : { price: paid.amount, currency: paid.currency }) };
}

/**
 * A new place from the form, booked already or not: one change, so a refused
 * value leaves nothing behind. The address typed for a booking is the door,
 * also where the site itself tells only the district.
 */
export function fileNewPlace(plan: AccommodationPlan, id: string, place: PlaceFields, booking: Pick<BookingFields, 'booking_reference' | 'check_in_info' | 'check_out_info'> | null, now: string): AccommodationPlan {
  const next = addPlace(plan, placeInput(place, now), id);
  if (!booking) return next;
  return saveBooking(bookOption(next, id), { ...booking, address: place.address, ...(place.total.amount === null ? {} : { price: place.total.amount, currency: place.total.currency }) });
}

export function editPlace(plan: AccommodationPlan, id: string, fields: Partial<PlaceFields>, now: string): AccommodationPlan {
  const old = plan.options.find((o) => o.id === id);
  if (!Object.keys(fields).length || !old) return plan;
  // Another listing, another picture; another address, another point. Airbnb's own point is not the address one types.
  const elsewhere = fields.url !== undefined && listingIdOf(fields.url) !== listingIdOf(old.url);
  const moved = elsewhere || (fields.address !== undefined && !listingIdOf(old.url));
  return updateOption(plan, id, { ...placeInput(fields, now), ...(elsewhere && { image_url: null }), ...(moved && { latitude: null, longitude: null }) });
}

export function editBooking(plan: AccommodationPlan, fields: Partial<BookingFields>): AccommodationPlan {
  if (!Object.keys(fields).length) return plan;
  const next = saveBooking(plan, bookingInput(fields));
  // Emptied on purpose: the place's own must not take its place.
  const place = primaryOption(next);
  return fields.address === null && place && exactAddress(null, place) ? updateOption(next, place.id, { address: null }) : next;
}

const SITES: [RegExp, string][] = [
  [/(^|\.)airbnb\.[a-z.]+$/, 'Airbnb'],
  [/(^|\.)booking\.com$/, 'Booking.com'],
  [/(^|\.)agoda\.com$/, 'Agoda'],
  [/(^|\.)hostelworld\.com$/, 'Hostelworld'],
  [/(^|\.)vrbo\.com$/, 'Vrbo'],
];

/** The site a link leads to, so nobody has to type "Booking.com". */
export function platformOf(url: string | null): string | null {
  const host = /^https?:\/\/(?:[^/?#@]*@)?([^/?#:]+)/i.exec(url ?? '')?.[1]?.toLowerCase().replace(/^www\./, '');
  if (!host) return null;
  return SITES.find(([site]) => site.test(host))?.[1] ?? host.slice(0, 40);
}

// ─── Reading a plan ──────────────────────────────────────────────────────────

/**
 * An address one can stand in front of. Airbnb tells only the district until a
 * place is booked, and the way to a district ends in the wrong street.
 */
export function exactAddress(booking: AccommodationBooking | null, place: AccommodationOption | null): string | null {
  return booking?.address ?? (place && !listingIdOf(place.url) ? place.address : null);
}

/** What the whole stay costs: as filed, or worked out from the price per night (`about`). */
export function totalPrice(place: AccommodationOption, nights: number): { amount: number; about: boolean } | null {
  if (place.total_price !== null) return { amount: place.total_price, about: false };
  return place.price_per_night !== null && nights > 0 ? { amount: Math.round(place.price_per_night * nights), about: true } : null;
}

/** What an agent picked first, then from the cheapest up, as long as the prices can be compared. */
export function orderPlaces(places: AccommodationOption[], pickedId: string | null): AccommodationOption[] {
  const comparable = new Set(places.map((o) => (optionNightlyPrice(o) === null ? null : o.currency))).size === 1;
  return [...places].sort((a, b) =>
    Number(b.id === pickedId) - Number(a.id === pickedId)
    || (comparable ? (optionNightlyPrice(a) ?? 0) - (optionNightlyPrice(b) ?? 0) : 0)
    || a.sort_order - b.sort_order);
}

// ─── A trip's stops ──────────────────────────────────────────────────────────

interface Stop {
  sync_id: string | null;
  city: string;
  start_date: string;
  end_date: string;
}
type Plans = ReadonlyMap<string, AccommodationPlan>;

const planOf = (stop: Stop, plans: Plans) => (stop.sync_id ? plans.get(stop.sync_id) ?? null : null);
/** One is needed there, and there is none. */
const lacksBed = (plan: AccommodationPlan | null) => !plan || (plan.needed && !isBooked(plan));

/** The stop one most likely wants: where one is today, else the next that has no bed, else the next. */
export function openingStop<T extends Stop>(stops: T[], plans: Plans, today: string): T | null {
  const list = stops.filter((s) => s.sync_id);
  // On the day one moves on both stops hold today; the later one is where the bed is.
  const here = list.filter((s) => s.start_date <= today && today <= s.end_date).at(-1);
  if (here) return here;
  const ahead = list.filter((s) => s.start_date > today);
  return ahead.find((s) => lacksBed(planOf(s, plans))) ?? ahead[0] ?? list.at(-1) ?? null;
}

/**
 * Where a new place most likely goes, seen from the whole trip: the first stop
 * not over yet that has no bed. Once all have one, where one would open the
 * page, but never a stop that needs none as long as there is another.
 */
export function stopToFill<T extends Stop>(stops: T[], plans: Plans, today: string): T | null {
  const missing = stops.find((s) => s.sync_id && s.end_date >= today && lacksBed(planOf(s, plans)));
  if (missing) return missing;
  const withBed = stops.filter((s) => {
    const plan = planOf(s, plans);
    return !plan || plan.needed || isBooked(plan);
  });
  return openingStop(withBed.length ? withBed : stops, plans, today);
}

/** A stop under "All": its bed, else what is saved for it, else a bed still to be found. */
export interface StopStay<T, P = AccommodationPlan> {
  stop: T;
  plan: P | null;
  kind: 'booked' | 'saved' | 'open';
}

/**
 * The stops of a trip with what there is for each, in the trip's order. One
 * that needs no bed is left out, and so is one that is over and went without.
 */
export function tripStays<T extends Stop, P extends AccommodationPlan>(stops: T[], plans: ReadonlyMap<string, P>, today: string): StopStay<T, P>[] {
  return stops.flatMap((stop): StopStay<T, P>[] => {
    if (!stop.sync_id) return [];
    const plan = plans.get(stop.sync_id) ?? null;
    if (plan && isBooked(plan)) return [{ stop, plan, kind: 'booked' }];
    if (plan?.options.length) return [{ stop, plan, kind: 'saved' }];
    return lacksBed(plan) && stop.end_date >= today ? [{ stop, plan, kind: 'open' }] : [];
  });
}

/** What "All" shows of a stop: the booked place alone, as long as it is on the list, else everything saved. */
export function shownPlaces(plan: AccommodationPlan): AccommodationOption[] {
  if (!isBooked(plan)) return orderPlaces(plan.options, plan.selected_option_id);
  const place = primaryOption(plan);
  return place ? [place] : [];
}

/** How many of the stops that need a bed have one. What is over without one is no longer missing. */
export function bedCount(stops: Stop[], plans: Plans, today: string): { booked: number; of: number } {
  let booked = 0;
  let of = 0;
  for (const s of stops) {
    const plan = s.sync_id ? plans.get(s.sync_id) : undefined;
    const done = !!plan && isBooked(plan);
    if (!done && (plan?.needed === false || s.end_date < today)) continue;
    of += 1;
    if (done) booked += 1;
  }
  return { booked, of };
}
