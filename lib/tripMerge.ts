/**
 * A trip, or the places to stay at one stop, changed on two phones at once.
 *
 * Both sides started from the same version (`base`). What this side changed
 * against it goes on top of what the other holds now (`current`): per stop,
 * per place, per traveller, and per group of fields within one, so an edit
 * leaves the other side's edit of something else alone. What either side
 * removed stays removed, what either side added is kept. Comparing only the
 * clock, as before, replaced the other side's whole list with this one's.
 *
 * The owner's phone merges before it sends (lib/database.ts, lib/accommodations.ts),
 * the server merges what a friend sends (functions/src/share.ts). Plain code,
 * shared by both.
 */
import { chainDates, countDays, fromYmd, toYmd } from './days';
import { EMPTY_REQUIREMENTS, type AccommodationBooking, type AccommodationOption, type AccommodationPlan } from './accommodationModel';

type Groups = readonly (readonly string[])[];

/** Fields of a stop that change together: a new place is a new city, country and pin. */
const LEG_GROUPS: Groups = [
  ['city', 'country', 'country_code', 'latitude', 'longitude'],
  // Only its length is a stop's own, see mergeLegs.
  ['days'],
  ['transport'],
  ['notes'],
];

const TRAVELLER_GROUPS: Groups = [['name', 'renamed'], ['uid'], ['avatar'], ['sort_order']];

const OPTION_GROUPS: Groups = [
  ['name'],
  ['platform', 'url'],
  ['address'],
  ['latitude', 'longitude'],
  ['image_url'],
  ['check_in', 'check_out'],
  ['total_price', 'price_per_night', 'currency', 'fees'],
  ['rating', 'rating_scale', 'review_count'],
  ['cancellation_policy'],
  ['amenities'],
  ['score'],
  ['risks'],
  ['notes'],
  ['last_checked_at'],
];

/** Details of one booking: one person fills in the door code, the other the booking number. */
const BOOKING_GROUPS: Groups = [
  ['booking_url'],
  ['booking_reference'],
  ['price', 'currency'],
  ['address'],
  ['check_in_info'],
  ['check_out_info'],
  ['deposit', 'deposit_currency'],
  ['provider_contact'],
  ['notes'],
  ['review_rating', 'review_text'],
];

const field = (x: unknown, key: string): unknown => (x as Record<string, unknown> | null | undefined)?.[key] ?? null;

/** Equal by content; a field that is missing counts as an empty one, the order of the keys does not. */
export function sameContent(a: unknown, b: unknown): boolean {
  if ((a ?? null) === (b ?? null)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && a.length !== (b as unknown[]).length) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => sameContent(field(a, k), field(b, k)));
}

const sameGroup = (a: unknown, b: unknown, group: readonly string[]): boolean => group.every((k) => sameContent(field(a, k), field(b, k)));

/** `current` with the groups on top that `mine` changed against `base`. */
function withChanges<T extends object>(base: unknown, mine: T, current: T, groups: Groups): T {
  const next = { ...current } as Record<string, unknown>;
  for (const group of groups) {
    if (!sameGroup(base, mine, group)) for (const k of group) next[k] = field(mine, k);
  }
  return next as T;
}

/**
 * `extra` woven into `primary`: each id of `extra` that `primary` lacks
 * goes right after the closest id before it in `extra` that is already
 * placed, or to the front.
 */
function weave(primary: string[], extra: string[]): string[] {
  const out = [...primary];
  let front = 0;
  extra.forEach((id, i) => {
    if (out.includes(id)) return;
    let at = -1;
    for (let j = i - 1; j >= 0 && at < 0; j--) at = out.indexOf(extra[j]);
    if (at < 0) out.splice(front++, 0, id);
    else out.splice(at + 1, 0, id);
  });
  return out;
}

/**
 * A list of things with an id, merged. If this side reordered, its order
 * leads and the other side's new entries are woven in; otherwise theirs does.
 */
function mergeList<T extends object>(base: T[], mine: T[], current: T[], idKey: string, groups: Groups): T[] {
  const idOf = (x: T) => String(field(x, idKey));
  const byId = (list: T[]) => new Map(list.map((x) => [idOf(x), x]));
  const baseById = byId(base);
  const mineById = byId(mine);
  const result = byId(current);
  for (const [id, theirs] of [...result]) {
    const was = baseById.get(id);
    const now = mineById.get(id);
    if (was && !now) result.delete(id);
    else if (was && now) result.set(id, withChanges(was, now, theirs, groups));
  }
  const currentIds = current.map(idOf);
  for (const x of mine) {
    const id = idOf(x);
    if (!baseById.has(id) && !currentIds.includes(id)) result.set(id, x);
  }
  const common = (list: T[]) => list.map(idOf).filter((id) => baseById.has(id) && mineById.has(id)).join('\n');
  const mineIds = mine.map(idOf);
  const order = common(base) === common(mine) ? weave(currentIds, mineIds) : weave(mineIds, currentIds);
  return order.flatMap((id) => result.get(id) ?? []);
}

/**
 * The stops. A stop owns its length, and its dates follow from the stops
 * before it (lib/days.ts, chainDates): longer days in Hanoi move Hue as well,
 * which is no edit of Hue and must not undo the other side's.
 */
export function mergeLegs<T extends { start_date: string; end_date: string }>(base: T[], mine: T[], current: T[]): T[] {
  const measured = (legs: T[]) => legs.map((l) => ({ ...l, days: Math.max(1, countDays(fromYmd(l.start_date), fromYmd(l.end_date))) }));
  const legs = mergeList(measured(base), measured(mine), measured(current), 'sync_id', LEG_GROUPS).map(({ days, ...leg }) => {
    const end = fromYmd(leg.start_date);
    end.setDate(end.getDate() + days - 1);
    return { ...(leg as unknown as T), end_date: toYmd(end) };
  });
  const movedHere = base.length > 0 && mine.length > 0 && mine[0].start_date !== base[0].start_date;
  const dates = chainDates(legs, (movedHere ? mine[0] : current[0] ?? mine[0])?.start_date);
  return legs.map((l, i) => ({ ...l, ...dates[i], sort_order: i }));
}

/** The people on the trip: friends join on the server while the owner's phone is off. */
export function mergeTravellers<T extends object>(base: T[], mine: T[], current: T[]): T[] {
  return mergeList(base, mine, current, 'sync_id', TRAVELLER_GROUPS);
}

type PlanFields = Omit<AccommodationPlan, 'id' | 'journey_id' | 'stop_id'>;

/** A stop where nothing was planned yet: what both sides added is kept. */
export const NO_PLAN: PlanFields = {
  needed: true,
  status: 'open',
  check_in: '',
  check_out: '',
  requirements: EMPTY_REQUIREMENTS,
  options: [],
  selected_option_id: null,
  booking: null,
  notes: null,
};

/**
 * Where to stay at one stop: two people looking for a place each add their
 * own, and neither may lose the other's. What was booked stays booked, unless
 * this side is the one that changed it, and its place stays on the list.
 */
export function mergePlan<T extends PlanFields>(base: PlanFields, mine: T, current: T): T {
  const booking = ['selected_option_id', 'booking'];
  const mineBooked = !sameGroup(base, mine, booking);
  const statusOfMine = mineBooked || (sameGroup(base, current, booking) && mine.status !== base.status);
  const merged: T = {
    ...withChanges(base, mine, current, [['needed'], booking, ['check_in', 'check_out'], ['requirements'], ['notes']]),
    status: statusOfMine ? mine.status : current.status,
  };
  // Details of the same booking, added on both sides.
  const bookings = [base.booking, mine.booking, current.booking];
  if (bookings.every((b) => b && b.option_id === base.booking!.option_id)) {
    merged.booking = withChanges<AccommodationBooking>(base.booking, mine.booking!, current.booking!, BOOKING_GROUPS);
  }
  const options = mergeList<AccommodationOption>(base.options, mine.options, current.options, 'id', OPTION_GROUPS);
  const booked = merged.selected_option_id;
  if (booked && !options.some((o) => o.id === booked)) {
    const kept = [...mine.options, ...current.options].find((o) => o.id === booked);
    if (kept) options.push(kept);
  }
  return { ...merged, options: options.map((o, i) => ({ ...o, sort_order: i })) };
}

/** What a shared document's record says about it, besides where its file is. */
export interface DocumentFacts {
  title: string;
  kind: string;
  /** The account it is for, null for everyone; undefined while it stays on the phone it was added on. */
  traveller_uid: string | null | undefined;
}

/**
 * A document changed on two phones: each keeps what only it changed, and
 * where both changed the same thing the later one counts. Above all, whose it
 * is must not go back to "everyone" because somebody else corrected the name.
 */
export function mergeDocument(base: DocumentFacts, mine: DocumentFacts, theirs: DocumentFacts, mineIsLater: boolean): DocumentFacts {
  const pick = <K extends keyof DocumentFacts>(key: K): DocumentFacts[K] =>
    mine[key] !== base[key] && (theirs[key] === base[key] || mineIsLater) ? mine[key] : theirs[key];
  return { title: pick('title'), kind: pick('kind'), traveller_uid: pick('traveller_uid') };
}
