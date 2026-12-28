import { Trip } from './database';
import { EU_EEA_CH_CITIZENS, SCHENGEN_COUNTRIES, getApplicableRules, getRuleForCitizen } from '../constants/visaRules';
import { countryCodeToFlag } from './geocoding';
import { getCountryName } from '../utils/geography';
import { countDays, eachDay, toYmd } from './days';
import type { EntriesAllowed, UserVisa } from './userVisas';

/**
 * Which of the Visa tab's three groups a status belongs to: running now, an
 * expired visa of your own, or a country you have since left. Shared with
 * the Tracking tab, whose card used to show the most urgent status of all,
 * and "most urgent" sorts an expired visa first.
 */
export type VisaGroup = 'active' | 'expiredVisa' | 'pastCountry';

export function visaGroup(visa: VisaStatus): VisaGroup {
  if (visa.isUserVisa) {
    return visa.status === 'expired' ? 'expiredVisa' : 'active';
  }
  // An auto rule whose stay is over: you were there, you are not now.
  return visa.leftOn && visa.daysUsed === 0 ? 'pastCountry' : 'active';
}

export interface VisaStatus {
  destination: string;
  destinationCode: string;
  flag: string;
  ruleLabel: string;
  /** Rolling-window rules: the window the allowed days are counted in (180 for 90/180). */
  windowDays?: number;
  daysAllowed: number;
  daysUsed: number;
  daysRemaining: number;
  percentUsed: number;
  status: 'ok' | 'warning' | 'critical' | 'exceeded' | 'visa_needed' | 'expired';
  /** Optional URL to verify the rule (e.g. Wikipedia, embassy). */
  source?: string;
  /** YYYY-MM-DD, when the underlying rule was last audited. */
  lastVerified?: string;
  /** True when this status was generated from a user-entered visa. */
  isUserVisa?: boolean;
  /** The user_visa row id, set when isUserVisa is true. */
  userVisaId?: number;
  /** YYYY-MM-DD the user_visa starts to be valid, if applicable. */
  validFrom?: string;
  /** YYYY-MM-DD expiry from the user_visa, if applicable. */
  validUntil?: string;
  /** User-visas only: a short-stay visa of one Schengen state, good for all of them. */
  coversSchengen?: boolean;
  /**
   * Per-stay rules only. Days of the most recent *finished* stay, together
   * with the day the traveller left. Set when `daysUsed` is 0 because the
   * stay is over, so the card can say "21 of 30 days, left on 2024-10-28"
   * instead of pretending the counter is still running.
   */
  lastStayDays?: number;
  leftOn?: string;
  /**
   * Identifies the period `daysUsed` belongs to: the start date of the running
   * stay for per-stay rules, the calendar year for rolling windows. Usage
   * warnings are de-duplicated per period, so leaving and re-entering a country
   * arms the warnings again.
   */
  usagePeriod: string;
  /** User-visas only: how many entries the visa permits. */
  entriesAllowed?: EntriesAllowed;
  /** User-visas only: its document is on this phone (lib/visaFile.ts). */
  hasFile?: boolean;
  /** User-visas only: a single-entry visa that was spent by leaving the country. */
  singleEntryUsed?: boolean;
}

function daysBetween(a: Date, b: Date): number {
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.round((b.getTime() - a.getTime()) / msPerDay);
}

export function parseDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function today(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export { toYmd };

export function todayStr(): string {
  return toYmd(today());
}

/**
 * Count days spent in any of the given country codes within a rolling window
 * ending at refDate. Window starts at refDate - (windowDays - 1).
 *
 * `notBefore` clamps the window to a user-visa's `valid_from`, so days spent
 * in the country before the visa was issued don't eat its allowance.
 */
export function countDaysInRollingWindow(
  trips: Trip[],
  countryCodes: string[],
  windowDays: number,
  refDate: Date = today(),
  notBefore?: string,
  /** Days that do not count, e.g. covered by a national visa of that country. */
  exclude?: (countryCode: string, ymd: string) => boolean,
): number {
  const codesSet = new Set(countryCodes);
  const windowStart = new Date(refDate);
  windowStart.setDate(windowStart.getDate() - (windowDays - 1));

  if (notBefore) {
    const floor = parseDate(notBefore);
    if (floor > windowStart) windowStart.setTime(floor.getTime());
  }

  // Use a Set to deduplicate days across overlapping/adjacent trips
  const uniqueDays = new Set<string>();

  for (const trip of trips) {
    if (!codesSet.has(trip.country_code)) continue;

    const tripStart = parseDate(trip.start_date);
    const tripEnd = trip.end_date ? parseDate(trip.end_date) : refDate;

    const overlapStart = tripStart > windowStart ? tripStart : new Date(windowStart);
    const overlapEnd = tripEnd < refDate ? tripEnd : new Date(refDate);

    if (overlapStart <= overlapEnd) {
      eachDay(overlapStart, overlapEnd, (day) => {
        if (!exclude?.(trip.country_code, day)) uniqueDays.add(day);
      });
    }
  }

  return uniqueDays.size;
}

/**
 * Days a national visa or residence permit covers, per country.
 *
 * Time spent in a Schengen state on that state's own long-stay visa (a
 * Spanish digital nomad visa, a German residence permit) does not count
 * toward the 90/180 short-stay rule; days in the other member states still
 * do. Counting them sent a US citizen living in Spain on a D visa an overstay
 * warning. A visa the user entered with its own 90/180 window is a
 * short-stay visa and is left out of this.
 */
function nationalVisaCover(userVisas: UserVisa[]): (countryCode: string, ymd: string) => boolean {
  const ranges = userVisas
    .filter((uv) => !uv.deleted && !(uv.max_days_per_window && uv.window_days))
    .map((uv) => ({ code: uv.country_code, from: uv.valid_from, to: uv.valid_to }));
  return (countryCode, ymd) => ranges.some((r) => r.code === countryCode && ymd >= r.from && ymd <= r.to);
}

const SCHENGEN_MAX_DAYS = 90;
const SCHENGEN_WINDOW_DAYS = 180;

/**
 * A short-stay visa (type C) of a Schengen state: 90 days in 180, or fewer.
 * Whichever state issued it, it is valid in the whole area and its days are
 * counted there. Without a limit, or with one per stay or per year, the visa
 * is a national one and only concerns its own country.
 */
function isSchengenShortStay(uv: UserVisa): boolean {
  return (
    (SCHENGEN_COUNTRIES as readonly string[]).includes(uv.country_code) &&
    uv.window_days === SCHENGEN_WINDOW_DAYS &&
    !!uv.max_days_per_window && uv.max_days_per_window <= SCHENGEN_MAX_DAYS
  );
}

/**
 * A single-entry visa for the whole area is spent once its holder has left the
 * area. Moving on to another member state is not leaving. Nor is a day without
 * a location: a tracked stay ends with its last fix, so it takes a stay outside
 * or a long silence. Returns the finished stay, null while the visa is good.
 */
function spentSchengenEntry(trips: Trip[], uv: UserVisa, refDate: Date): CurrentStay | null {
  if (uv.entries_allowed !== 'single') return null;
  const inArea = new Set<string>(SCHENGEN_COUNTRIES);
  const asOneCountry = trips.map((t) => (inArea.has(t.country_code) ? { ...t, country_code: 'SCHENGEN' } : t));
  const spans = buildTravelSpans(asOneCountry, refDate);
  const stay = getCurrentStay(asOneCountry, 'SCHENGEN', refDate, uv.valid_from, spans);
  if (!stay.leftOn) return null;
  const leftOn = parseDate(stay.leftOn);
  const seenOutside = spans.some((s) => s.code !== 'SCHENGEN' && s.end > leftOn);
  return seenOutside || daysBetween(leftOn, refDate) > MAX_UNTRACKED_GAP_DAYS ? stay : null;
}

/** One trip reduced to the country and the days it covers, clamped to today. */
export interface TravelSpan {
  code: string;
  start: Date;
  end: Date;
  /** Position in the list of trips: which came first when two cover the same day. */
  order: number;
}

/**
 * All trips as parsed, date-sorted spans.
 *
 * Built once per calculation and handed to every `getCurrentStay` call, which
 * is what keeps the border-crossing check cheap: building it per country
 * re-parsed every date once per country, and a traveller with forty countries
 * paid for that forty times over.
 */
export function buildTravelSpans(trips: Trip[], refDate: Date = today()): TravelSpan[] {
  const spans: TravelSpan[] = [];
  for (const [order, trip] of trips.entries()) {
    const start = parseDate(trip.start_date);
    if (start > refDate) continue;
    const rawEnd = trip.end_date ? parseDate(trip.end_date) : refDate;
    const end = rawEnd > refDate ? new Date(refDate) : rawEnd;
    if (end < start) continue;
    spans.push({ code: trip.country_code, start, end, order });
  }
  spans.sort((a, b) => a.start.getTime() - b.start.getTime());
  return spans;
}

/** Did `a` begin before `b`? On the same first day, the one that ended first did. */
function beganBefore(a: TravelSpan, b: TravelSpan): boolean {
  if (+a.start !== +b.start) return a.start < b.start;
  if (+a.end !== +b.end) return a.end < b.end;
  return a.order < b.order;
}

/** Did `a` end before `b`? On the same last day, the one that began first did. */
function endedBefore(a: TravelSpan, b: TravelSpan): boolean {
  if (+a.end !== +b.end) return a.end < b.end;
  if (+a.start !== +b.start) return a.start < b.start;
  return a.order < b.order;
}

/**
 * Was the traveller in another country between two trips to the same one?
 *
 * This is what separates a move from Bangkok to Chiang Mai from a visa run to
 * Penang and back: two trips to the same country sitting next to each other on
 * the calendar look identical until you check what covers the day between them.
 *
 * On a shared travel day it has to lie between the two. The country the
 * traveller arrived from, or is leaving for, touches that day as well: counted
 * as a visa run, it dropped the first night of a stay, and all of it on the
 * way out.
 */
function wasAbroadBetween(spans: TravelSpan[], earlier: TravelSpan, later: TravelSpan): boolean {
  const lo = earlier.end < later.start ? earlier.end : later.start;
  const hi = earlier.end < later.start ? later.start : earlier.end;
  const daysMissing = daysBetween(earlier.end, later.start) >= 2;
  for (const span of spans) {
    if (span.start > hi) return false; // sorted by start, nothing later overlaps
    if (span.code === earlier.code || span.end < lo) continue;
    // Abroad on a day that neither trip covers.
    if (daysMissing && daysBetween(lo, span.end) >= 1 && daysBetween(span.start, hi) >= 1) return true;
    if (beganBefore(earlier, span) && endedBefore(span, later)) return true;
  }
  return false;
}

/**
 * The stay a per-stay rule is currently counting against.
 *
 * `days` is only non-zero while the traveller is actually in the country. Once
 * they have left, the allowance resets on the next entry, so the running count
 * is 0 and the finished stay is reported separately.
 */
export interface CurrentStay {
  /** Days of the stay that is still running. 0 once the traveller has left. */
  days: number;
  /** YYYY-MM-DD the running stay began, null when none is running. */
  since: string | null;
  /** Days of the most recent finished stay. 0 when there never was one. */
  lastStayDays: number;
  /** YYYY-MM-DD of its last day, null while the stay is still running. */
  leftOn: string | null;
}

/**
 * Longest stretch without any location data that still counts as staying.
 * Gaps are common (phone off, indoors, tracking paused), and treating each as
 * "left the country" handed out a fresh allowance for nothing: Thailand from
 * 1 to 28 March and again from 30 March read as 7 days instead of 35.
 * Longer silences are more likely a trip that was not recorded.
 */
const MAX_UNTRACKED_GAP_DAYS = 14;

/**
 * Find the most recent continuous stay in a country and count its days.
 *
 * A per-stay allowance is really a per-*entry* allowance: leaving and coming
 * back gets you a fresh stamp and a fresh count. That is what a visa run is,
 * and in Southeast Asia it works even when you are only gone for an afternoon.
 * So the stay ends at any recorded border crossing, not only when a full day
 * was spent abroad. Countries where a quick exit does NOT buy a new allowance
 * are the ones with an annual or rolling cap (Schengen 90/180, Turkey
 * 90/180), and those are `rolling_window` rules that never reach this
 * function.
 *
 * Two trips to the same country therefore merge unless something sits
 * between them: a recorded trip abroad, or a gap without data longer than
 * `MAX_UNTRACKED_GAP_DAYS`. A shorter gap counts as days in the country:
 * the traveller was most likely still there, and assuming otherwise is the
 * error that ends in an overstay.
 *
 * Two boundaries matter beyond that. Trips that start after `refDate` are
 * ignored and open-ended trips stop counting at `refDate`, so a journey
 * planned for next year doesn't show up as days already spent. And
 * `notBefore` clamps counting to a user-visa's `valid_from`.
 */
export function getCurrentStay(
  trips: Trip[],
  countryCode: string,
  refDate: Date = today(),
  notBefore?: string,
  travelSpans?: TravelSpan[],
): CurrentStay {
  const none: CurrentStay = { days: 0, since: null, lastStayDays: 0, leftOn: null };

  const floor = notBefore ? parseDate(notBefore) : null;

  const orderOf = new Map(trips.map((t, i) => [t, i]));
  const countryTrips = trips
    .filter((t) => t.country_code === countryCode && parseDate(t.start_date) <= refDate)
    .sort((a, b) => b.start_date.localeCompare(a.start_date) || orderOf.get(b)! - orderOf.get(a)!);

  if (countryTrips.length === 0) return none;

  /** End of a trip, never past today: an open end means "still going". */
  const endOf = (t: Trip): Date => {
    const end = t.end_date ? parseDate(t.end_date) : refDate;
    return end > refDate ? new Date(refDate) : end;
  };
  /** Start of a trip, never before the visa became valid. */
  const startOf = (t: Trip): Date => {
    const start = parseDate(t.start_date);
    return floor && start < floor ? new Date(floor) : start;
  };

  const uniqueDays = new Set<string>();
  const addDays = (start: Date, end: Date) => {
    eachDay(start, end, (day) => uniqueDays.add(day));
  };

  const abroad = travelSpans ?? buildTravelSpans(trips, refDate);

  const newest = countryTrips[0];
  let blockEnd = endOf(newest);
  let blockStart = startOf(newest);
  // Tracked unclamped, because whether two trips connect is a fact about the
  // journey, not about when a visa happens to have been issued.
  let earliest = parseDate(newest.start_date);
  let order = orderOf.get(newest)!;
  addDays(blockStart, blockEnd);

  for (let i = 1; i < countryTrips.length; i++) {
    const trip = countryTrips[i];
    const tripEnd = endOf(trip);
    const tripStart = parseDate(trip.start_date);

    // A long silence: probably an unrecorded trip, allowance resets.
    if (daysBetween(tripEnd, earliest) > MAX_UNTRACKED_GAP_DAYS + 1) break;
    // A recorded trip abroad in between: visa run, allowance resets even if
    // they were back the same day.
    const tripOrder = orderOf.get(trip)!;
    if (wasAbroadBetween(
      abroad,
      { code: countryCode, start: tripStart, end: tripEnd, order: tripOrder },
      { code: countryCode, start: earliest, end: blockEnd, order },
    )) break;
    // Everything from here on lies before the visa was issued.
    if (floor && tripEnd < floor) break;

    addDays(startOf(trip), tripEnd);
    // The untracked days in between count as spent here.
    const gapStart = new Date(tripEnd);
    gapStart.setDate(gapStart.getDate() + 1);
    const gapEnd = new Date(earliest);
    gapEnd.setDate(gapEnd.getDate() - 1);
    if (gapStart <= gapEnd) addDays(floor && gapStart < floor ? new Date(floor) : gapStart, gapEnd);
    if (tripEnd > blockEnd) blockEnd = tripEnd;
    if (startOf(trip) < blockStart) blockStart = startOf(trip);
    if (tripStart < earliest) earliest = tripStart;
    order = tripOrder;
  }

  if (uniqueDays.size === 0) return none;

  // Still in the country only if the block reaches today.
  if (blockEnd >= refDate) {
    return { days: uniqueDays.size, since: toYmd(blockStart), lastStayDays: 0, leftOn: null };
  }
  return { days: 0, since: null, lastStayDays: uniqueDays.size, leftOn: toYmd(blockEnd) };
}

/** Period marker for rolling windows; see `runUsageThresholdCheck`. */
export const ROLLING_PERIOD = 'rolling';

// The card changes colour at the same marks the warnings fire at (75 %
// "heads-up", 90 % "warning", see notifications.ts). At 67 and 85 the card
// turned amber and red days before the phone said anything.
function getStatusFromPercent(percent: number): VisaStatus['status'] {
  if (percent > 100) return 'exceeded';
  if (percent >= 90) return 'critical';
  if (percent >= 75) return 'warning';
  return 'ok';
}

// Destination code to human-readable name. Curated entries win because they
// are what earlier versions displayed; everything else comes from the GeoNames
// table, which covers all 250 codes. A user-visa for Spain used to render as
// "ES" because Schengen members were never in this map.
const DESTINATION_NAMES: Record<string, string> = {
  SCHENGEN: 'Schengen Area',
  // Americas
  US: 'United States', CA: 'Canada', MX: 'Mexico', BR: 'Brazil',
  AR: 'Argentina', CL: 'Chile', UY: 'Uruguay', PE: 'Peru', EC: 'Ecuador',
  CO: 'Colombia', CR: 'Costa Rica', PA: 'Panama', DO: 'Dominican Republic',
  // Europe (non-Schengen)
  GB: 'United Kingdom', IE: 'Ireland',
  AL: 'Albania', RS: 'Serbia', ME: 'Montenegro', BA: 'Bosnia and Herzegovina',
  MK: 'North Macedonia', XK: 'Kosovo', TR: 'Turkey',
  GE: 'Georgia', AM: 'Armenia', UA: 'Ukraine', MD: 'Moldova',
  // Asia
  TH: 'Thailand', JP: 'Japan', KR: 'South Korea', ID: 'Indonesia',
  MY: 'Malaysia', SG: 'Singapore', PH: 'Philippines', VN: 'Vietnam',
  TW: 'Taiwan', IN: 'India',
  // Oceania
  AU: 'Australia', NZ: 'New Zealand',
  // Middle East
  AE: 'United Arab Emirates', IL: 'Israel', JO: 'Jordan',
  // Africa
  MA: 'Morocco', EG: 'Egypt', ZA: 'South Africa',
};

function getDestinationName(code: string): string {
  return DESTINATION_NAMES[code] ?? getCountryName(code) ?? code;
}

function getFlag(code: string): string {
  if (code === 'SCHENGEN') return '🇪🇺';
  return countryCodeToFlag(code);
}

/**
 * Build a VisaStatus from a user-entered visa. Day-counting respects whichever
 * cap the user filled in (rolling window > per-stay > none/expiry-only) and
 * never reaches back past the visa's own `valid_from`.
 */
function buildUserVisaStatus(
  trips: Trip[],
  uv: UserVisa,
  refDate: Date,
  travelSpans: TravelSpan[],
  coversSchengen: boolean,
  coveredByNationalVisa: (countryCode: string, ymd: string) => boolean,
): VisaStatus {
  const ymdToday = toYmd(refDate);
  const isExpired = uv.valid_to < ymdToday;
  const spentEntry = coversSchengen ? spentSchengenEntry(trips, uv, refDate) : null;
  // While it is good it stands in for the area's own rule. Before and after
  // that it is a card for the country that issued it.
  const standsForArea = coversSchengen && uv.valid_from <= ymdToday && !isExpired && !spentEntry;
  const code = standsForArea ? 'SCHENGEN' : uv.country_code;

  let daysUsed = 0;
  let daysAllowed = 0;
  let ruleLabel = uv.label;
  let stay: CurrentStay | null = spentEntry;

  // Also before it starts: the days on the visa it renews are still in the
  // window when it does.
  if (coversSchengen && !isExpired && uv.max_days_per_window && uv.window_days) {
    const daysInArea = (notBefore?: string) => countDaysInRollingWindow(
      trips, [...SCHENGEN_COUNTRIES], SCHENGEN_WINDOW_DAYS, refDate, notBefore, coveredByNationalVisa,
    );
    // Two limits at once: what this visa allows, counted from its first day,
    // and 90 in 180 for the area, where days on an earlier visa count too.
    daysAllowed = uv.max_days_per_window;
    daysUsed = Math.max(daysInArea(uv.valid_from), daysInArea() - (SCHENGEN_MAX_DAYS - daysAllowed));
    ruleLabel = `${uv.label} · ${daysAllowed}/${uv.window_days}`;
  } else if (uv.max_days_per_window && uv.window_days) {
    daysUsed = countDaysInRollingWindow(
      trips, [uv.country_code], uv.window_days, refDate, uv.valid_from,
    );
    daysAllowed = uv.max_days_per_window;
    ruleLabel = `${uv.label} · ${uv.max_days_per_window}/${uv.window_days}`;
  } else if (uv.max_days_per_stay) {
    stay = getCurrentStay(trips, uv.country_code, refDate, uv.valid_from, travelSpans);
    daysUsed = stay.days;
    daysAllowed = uv.max_days_per_stay;
    ruleLabel = `${uv.label} · max ${uv.max_days_per_stay}d/stay`;
  } else {
    // No day cap, but a single-entry visa still needs to know about the exit.
    stay = getCurrentStay(trips, uv.country_code, refDate, uv.valid_from, travelSpans);
  }

  // A single-entry visa is spent the moment the holder leaves the country.
  const singleEntryUsed =
    uv.entries_allowed === 'single' && !!stay && stay.leftOn !== null;

  const daysRemaining = Math.max(0, daysAllowed - daysUsed);
  const percentUsed = daysAllowed > 0 ? (daysUsed / daysAllowed) * 100 : 0;

  const status: VisaStatus['status'] = isExpired || singleEntryUsed
    ? 'expired'
    : daysAllowed > 0
      ? getStatusFromPercent(percentUsed)
      : 'ok';

  return {
    destination: getDestinationName(code),
    destinationCode: code,
    flag: getFlag(code),
    ruleLabel,
    ...(uv.max_days_per_window && uv.window_days ? { windowDays: uv.window_days } : {}),
    daysAllowed,
    daysUsed,
    daysRemaining,
    percentUsed,
    status,
    isUserVisa: true,
    userVisaId: uv.id,
    validFrom: uv.valid_from,
    validUntil: uv.valid_to,
    ...(coversSchengen ? { coversSchengen: true } : {}),
    entriesAllowed: uv.entries_allowed,
    ...(uv.file_name ? { hasFile: true } : {}),
    ...(singleEntryUsed ? { singleEntryUsed: true } : {}),
    ...(stay && stay.leftOn
      ? { lastStayDays: stay.lastStayDays, leftOn: stay.leftOn }
      : {}),
    // Keyed per visa row so a renewal for the same country warns again.
    usagePeriod: uv.max_days_per_window && uv.window_days
      ? `uv${uv.id}-${ROLLING_PERIOD}`
      : stay?.since ?? `uv${uv.id}-${refDate.getFullYear()}`,
  };
}

/**
 * Master function: calculates visa status for all applicable rules. When a
 * *still valid* user-visa exists for a country, it replaces the citizenship
 * default for that country. An expired one keeps its own card but must not
 * hide the rule that applies once it has run out, otherwise leaving an old
 * visa in the list silently switches off tracking for that country.
 *
 * A national long-stay visa leaves the Schengen aggregate alone: it doesn't
 * formally override the 90/180 short-stay rule for other member states. A
 * short-stay visa of any member state is valid in the whole area, so it does
 * replace the aggregate.
 */
export function calculateAllVisaStatuses(
  trips: Trip[],
  citizenshipCode: string,
  userVisas: UserVisa[] = [],
  /** "Today" as a local calendar day; the server passes the user's own. */
  refDate: Date = today(),
): VisaStatus[] {
  const ymdToday = toYmd(refDate);
  const year = refDate.getFullYear();
  const travelSpans = buildTravelSpans(trips, refDate);

  // Only a visa that is valid today replaces the default rule. One that
  // starts next month used to switch tracking off now: a traveller at day 54
  // of 60 read as 0 of 180 because their DTV begins in October.
  // EU citizens move freely in the area, there is nothing to count for them.
  const freeInSchengen = (EU_EEA_CH_CITIZENS as readonly string[]).includes(citizenshipCode);
  const coversSchengen = (uv: UserVisa) => !freeInSchengen && isSchengenShortStay(uv);
  const supersededCountries = new Set(
    userVisas
      .filter((uv) => !uv.deleted && uv.valid_from <= ymdToday && uv.valid_to >= ymdToday)
      .filter((uv) => !coversSchengen(uv) || !spentSchengenEntry(trips, uv, refDate))
      .map((uv) => (coversSchengen(uv) ? 'SCHENGEN' : uv.country_code)),
  );
  const coveredByNationalVisa = nationalVisaCover(userVisas);

  const visitedCodes = [...new Set(trips.map((t) => t.country_code))];
  const applicableRules = getApplicableRules(citizenshipCode, visitedCodes);

  // Default per-destination statuses, skipping anything covered by a live visa.
  const statuses: VisaStatus[] = applicableRules
    .filter((ar) => !supersededCountries.has(ar.destinationCode))
    .map((ar) => {
    const { rule, countryCodes, destinationCode } = ar;

    // 'visa_required' rules are surfaced as a passive "Visa needed" card:
    // we can't auto-track usage, so daysUsed/Allowed/Remaining are zeroed. The
    // stay is still resolved, purely so the screen can tell "you are there and
    // need a visa" apart from "you went there once in 2019".
    if (rule.ruleType === 'visa_required') {
      const past = getCurrentStay(trips, destinationCode, refDate, undefined, travelSpans);
      return {
        destination: getDestinationName(destinationCode),
        destinationCode,
        flag: getFlag(destinationCode),
        ruleLabel: rule.label,
        daysAllowed: 0,
        daysUsed: 0,
        daysRemaining: 0,
        percentUsed: 0,
        status: 'visa_needed' as const,
        source: rule.source,
        lastVerified: rule.lastVerified,
        ...(past.leftOn ? { lastStayDays: past.lastStayDays, leftOn: past.leftOn } : {}),
        usagePeriod: String(year),
      };
    }

    let daysUsed: number;
    let stay: CurrentStay | null = null;

    if (rule.ruleType === 'rolling_window') {
      daysUsed = countDaysInRollingWindow(
        trips, countryCodes, rule.windowDays, refDate, undefined,
        destinationCode === 'SCHENGEN' ? coveredByNationalVisa : undefined,
      );
    } else {
      stay = getCurrentStay(trips, destinationCode, refDate, undefined, travelSpans);
      daysUsed = stay.days;
    }

    const daysRemaining = Math.max(0, rule.allowedDays - daysUsed);
    const percentUsed = rule.allowedDays > 0 ? (daysUsed / rule.allowedDays) * 100 : 0;

    return {
      destination: getDestinationName(destinationCode),
      destinationCode,
      flag: getFlag(destinationCode),
      ruleLabel: rule.label,
      ...(rule.ruleType === 'rolling_window' ? { windowDays: rule.windowDays } : {}),
      daysAllowed: rule.allowedDays,
      daysUsed,
      daysRemaining,
      percentUsed,
      status: getStatusFromPercent(percentUsed),
      source: rule.source,
      lastVerified: rule.lastVerified,
      ...(stay && stay.leftOn
        ? { lastStayDays: stay.lastStayDays, leftOn: stay.leftOn }
        : {}),
      // A rolling window has no calendar period: its warnings re-arm when
      // the count drops below the threshold again (see notifications.ts).
      // Tied to the year, a second stretch over the limit in the same year
      // went unwarned and old warnings fired again on 1 January.
      usagePeriod: rule.ruleType === 'rolling_window' ? ROLLING_PERIOD : stay?.since ?? String(year),
    };
  });

  // User-entered visas always get a card, even with no trips yet, so the
  // user can see expiry and refresh from any tab.
  for (const uv of userVisas) {
    if (uv.country_code === citizenshipCode) continue;
    statuses.push(buildUserVisaStatus(trips, uv, refDate, travelSpans, coversSchengen(uv), coveredByNationalVisa));
  }

  // Sort by urgency: expired → exceeded → critical → warning → ok → visa_needed,
  // then by percent desc within each bucket.
  const statusOrder = { expired: 0, exceeded: 1, critical: 2, warning: 3, ok: 4, visa_needed: 5 };
  statuses.sort((a, b) => {
    const orderDiff = statusOrder[a.status] - statusOrder[b.status];
    if (orderDiff !== 0) return orderDiff;
    return b.percentUsed - a.percentUsed;
  });

  return statuses;
}

/**
 * The status that counts for someone who is in a country today: their own visa
 * for it first, then the rule for the country or, in a member state, the count
 * of the Schengen area. A visa that starts later does not count yet.
 */
export function visaWhileIn(countryCode: string, statuses: VisaStatus[], refDate: Date = today()): VisaStatus | null {
  const running = statuses.filter((v) =>
    visaGroup(v) === 'active' && !(v.validFrom && v.validFrom > toYmd(refDate)));
  const inSchengen = (SCHENGEN_COUNTRIES as readonly string[]).includes(countryCode);
  return running.find((v) => v.isUserVisa && v.destinationCode === countryCode)
    ?? running.find((v) => v.destinationCode === (inSchengen ? 'SCHENGEN' : countryCode))
    ?? null;
}

/** What to say about the visa at one planned stop. */
export interface StopVisa {
  /**
   * `needed`: a visa is required and none on file covers the stop.
   * `exceeds`: the stop is longer than what is allowed or left.
   * `left`: it fits, `limit` days are left today.
   * `valid`: the user's own visa covers it and has no day limit.
   */
  kind: 'needed' | 'exceeds' | 'left' | 'valid';
  /** How urgent it is, for the colour. */
  status: VisaStatus['status'];
  /** Days planned here; for a stop that is running, the days still ahead. */
  days: number;
  /** Days allowed or left. 0 where there is nothing to count. */
  limit: number;
  /** The days are those of the Schengen area, not of the one country. */
  schengen: boolean;
  /** The user's own visa the answer comes from, when one covers the stop. */
  own?: VisaStatus;
}

/**
 * The visa line of a planned stop, for the stop card and the stop sheet.
 *
 * The user's own visa comes first when it covers the stop, then the count
 * that is running for this passport, then the bare rule for a country never
 * visited. Null when there is nothing to say.
 */
export function visaForStop(
  stop: { country_code: string | null; start_date: string; end_date: string },
  statuses: VisaStatus[],
  citizenshipCode: string | null,
  refDate: Date = today(),
): StopVisa | null {
  const code = stop.country_code;
  if (!code || !citizenshipCode || code === citizenshipCode) return null;

  const ymdToday = toYmd(refDate);
  const over = stop.end_date < ymdToday;
  const running = !over && stop.start_date <= ymdToday;
  const days = countDays(parseDate(stop.start_date), parseDate(stop.end_date));

  // A visa issued on arrival can start after the planned first day, so a
  // running stop is measured from today and one that is over by its end.
  const coveredFrom = over ? stop.end_date : running ? ymdToday : stop.start_date;
  const own = statuses.filter((v) =>
    v.isUserVisa && !v.singleEntryUsed &&
    (v.validFrom ?? '') <= coveredFrom && (v.validUntil ?? '') >= stop.end_date);
  const inSchengen = (SCHENGEN_COUNTRIES as readonly string[]).includes(code);
  const ownVisa = own.find((v) => v.destinationCode === code)
    ?? (inSchengen ? own.find((v) => v.coversSchengen) : undefined);
  const counted = ownVisa
    ?? statuses.find((v) => !v.isUserVisa && v.destinationCode === (inSchengen ? 'SCHENGEN' : code));
  const rule = getRuleForCitizen(citizenshipCode, code);
  // A national visa of a Schengen country counts that country, not the area.
  const schengen = inSchengen && (!ownVisa || !!ownVisa.coversSchengen);

  if (counted ? counted.status === 'visa_needed' : rule?.ruleType === 'visa_required') {
    return over ? null : { kind: 'needed', status: 'visa_needed', days, limit: 0, schengen };
  }
  // Travelled on a visa that has run out since: nothing left to say.
  if (counted?.status === 'expired') return null;

  const base = { days, schengen, ...(ownVisa ? { own: ownVisa } : {}) };
  const allowed = counted ? counted.daysAllowed : rule?.allowedDays ?? 0;
  if (allowed === 0) return ownVisa ? { ...base, kind: 'valid', status: 'ok', limit: 0 } : null;
  if (days > allowed) return { ...base, kind: 'exceeds', status: 'exceeded', limit: allowed };
  if (!counted) return null;

  // Days already used only matter when they still count then: on a stay that
  // is running, and in a rolling window until it has moved past today.
  const windowEnd = new Date(refDate);
  windowEnd.setDate(windowEnd.getDate() + (counted.windowDays ?? 0));
  const usedStillCounts = running || (!!counted.windowDays && parseDate(stop.start_date) < windowEnd);
  const ahead = running ? countDays(refDate, parseDate(stop.end_date)) - 1 : days;
  if (!over && usedStillCounts && ahead > counted.daysRemaining) {
    // Until a later stop begins, some of the days may drop out of the window.
    const status = running ? 'exceeded' : counted.status === 'ok' ? 'warning' : counted.status;
    return { ...base, kind: 'exceeds', status, days: ahead, limit: counted.daysRemaining };
  }
  return { ...base, kind: 'left', status: counted.status, limit: counted.daysRemaining };
}
