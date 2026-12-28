import { EU_EEA_CH_CITIZENS, SCHENGEN_COUNTRIES, getRuleForCitizen } from '../constants/visaRules';
import type { Trip } from './database';
import { formatDay, formatMonthDay, toYmd } from './days';
import { NO_EXPIRY, type UserVisa } from './userVisas';
import { getCurrentStay, isSchengenShortStay, nationalVisaCover, parseDate, today } from './visaCalculations';

/**
 * The visa along a planned trip.
 *
 * A stop on its own says little: 14 days in Vietnam always fit, the fifth
 * stop there in a row does not. So the days are followed through the whole
 * trip, from the entry on, against the user's own visa or the rule for their
 * passport, up to the last day they may be there.
 */

/** What to say about the visa at one planned stop. */
export interface StopVisa {
  /**
   * `needed`: a visa is required and none on file covers the stop.
   * `over`: the stop goes on after the last day that is allowed.
   * `left`: it fits, `days` are left when it ends.
   * `valid`: the user's own visa covers it and never runs out.
   */
  kind: 'needed' | 'over' | 'left' | 'valid';
  /** How urgent it is, for the colour. */
  status: 'visa_needed' | 'exceeded' | 'warning' | 'ok';
  /** What the days are counted against. */
  what: 'visa' | 'free' | 'schengen';
  /** YYYY-MM-DD, the last allowed day of this stay. Null without a limit. */
  until: string | null;
  /** `over`: days past the last allowed one. `left`: days left after the stop. */
  days: number;
  /** `over` only: nothing was left on the way in already. */
  none: boolean;
  /** The stop before does not say this date yet. */
  first: boolean;
  /** The row id of the user's own visa the answer comes from. */
  visaId?: number;
}

interface Stop {
  country_code: string | null;
  start_date: string;
  end_date: string;
}

export interface TripVisaInput {
  trips: Trip[];
  visas: UserVisa[];
  citizenshipCode: string | null;
}

/** So few days left after a stop are worth a second look. */
const TIGHT_DAYS = 7;
const AREA = 'SCHENGEN';
const AREA_DAYS = 90;
const AREA_WINDOW = 180;
/** A stay whose end is known. */
type Span = Trip & { end_date: string };
const inArea = (code: string) => (SCHENGEN_COUNTRIES as readonly string[]).includes(code);

// Whole days as numbers, free of clock changes.
const dayNo = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};
const ymdOf = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
const plusDays = (ymd: string, n: number) => ymdOf(dayNo(ymd) + n);
const later = (a: string, b: string) => (a > b ? a : b);
const earlier = (a: string, b: string) => (a < b ? a : b);

export function visasAlongTrip(stops: Stop[], { trips, visas, citizenshipCode }: TripVisaInput, refDate: Date = today()): (StopVisa | null)[] {
  if (!citizenshipCode) return stops.map(() => null);
  const now = toYmd(refDate);
  const freeInArea = (EU_EEA_CH_CITIZENS as readonly string[]).includes(citizenshipCode);
  const coveredNationally = nationalVisaCover(visas);

  // Where the user was, up to today, then where the plan takes them. A stop
  // that began already is planned from today on: what came before is tracked,
  // unless nothing was.
  const been = trips
    .filter((t) => t.start_date <= now)
    .map((t): Span => ({ ...t, end_date: t.end_date && t.end_date < now ? t.end_date : now }));
  const planned = stops.flatMap((s, i): Span[] => {
    if (!s.country_code) return [];
    const tracked = s.start_date <= now && been.some((t) => t.start_date <= s.end_date && t.end_date >= s.start_date);
    const start_date = tracked ? now : s.start_date;
    if (start_date > s.end_date) return [];
    return [{
      id: -1 - i, city: '', country: '', country_code: s.country_code, latitude: null, longitude: null,
      start_date, end_date: s.end_date, days: 0, sync_id: null, updated_at: null, deleted: 0,
    }];
  });
  const all = [...been, ...planned];
  const allAsArea = all.map((t) => (inArea(t.country_code) ? { ...t, country_code: AREA } : t));

  /** The day the stay that is running on `day` began. */
  const entryOf = (zone: string, day: string) =>
    getCurrentStay(zone === AREA ? allAsArea : all, zone, parseDate(day)).since ?? day;

  /** The last day in a row, from `from` on, with at most `max` days in any `window`. */
  const lastInWindow = (codes: readonly string[], max: number, window: number, from: string, notBefore = '', exclude?: (code: string, ymd: string) => boolean): string => {
    const start = dayNo(from);
    const used = new Set<number>();
    for (const t of all) {
      if (!codes.includes(t.country_code)) continue;
      for (let n = Math.max(dayNo(t.start_date), start - window); n <= Math.min(dayNo(t.end_date), start - 1); n++) {
        const ymd = ymdOf(n);
        if (ymd >= notBefore && !exclude?.(t.country_code, ymd)) used.add(n);
      }
    }
    let count = 0;
    for (const n of used) if (n > start - window) count++;
    for (let n = start; n <= start + window; n++) {
      if (used.has(n - window)) count--;
      used.add(n);
      count++;
      if (count > max) return ymdOf(n - 1);
    }
    return NO_EXPIRY;
  };

  const coversArea = (v: UserVisa) => !freeInArea && isSchengenShortStay(v);
  const zoneOf = (v: UserVisa) => (coversArea(v) ? AREA : v.country_code);

  /** The last day this visa allows on the stay that is running on `day`. */
  const lastDayOn = (v: UserVisa, day: string): string => {
    const from = later(entryOf(zoneOf(v), day), v.valid_from);
    if (v.max_days_per_window && v.window_days) {
      if (!coversArea(v)) {
        return earlier(v.valid_to, lastInWindow([v.country_code], v.max_days_per_window, v.window_days, from, v.valid_from));
      }
      // Two limits at once: the visa's own, and the area's, where the days on
      // an earlier visa count too.
      return [
        lastInWindow(SCHENGEN_COUNTRIES, v.max_days_per_window, v.window_days, from, v.valid_from, coveredNationally),
        lastInWindow(SCHENGEN_COUNTRIES, AREA_DAYS, AREA_WINDOW, from, '', coveredNationally),
      ].reduce(earlier, v.valid_to);
    }
    return v.max_days_per_stay ? earlier(v.valid_to, plusDays(from, v.max_days_per_stay - 1)) : v.valid_to;
  };

  /** A single entry is spent by an earlier stay on the same visa. */
  const spent = (v: UserVisa, day: string) => {
    if (v.entries_allowed !== 'single') return false;
    const entry = entryOf(zoneOf(v), day);
    return (coversArea(v) ? allAsArea : all).some(
      (t) => t.country_code === zoneOf(v) && t.start_date < entry && t.end_date >= v.valid_from,
    );
  };

  const judge = (stop: Stop): Omit<StopVisa, 'first'> | null => {
    const code = stop.country_code;
    if (!code || code === citizenshipCode || stop.end_date < now) return null;
    // A visa issued on arrival can start after the planned first day, so a
    // stop that is running is measured from today.
    const day = later(stop.start_date, now);
    const area = inArea(code) && !freeInArea;
    const entry = entryOf(area ? AREA : code, day);

    const fit = (until: string, what: StopVisa['what'], visaId?: number): Omit<StopVisa, 'first'> | null => {
      const own = visaId === undefined ? {} : { visaId };
      if (until === NO_EXPIRY) return own.visaId === undefined ? null : { kind: 'valid', status: 'ok', what, until: null, days: 0, none: false, ...own };
      const left = dayNo(until) - dayNo(stop.end_date);
      if (left < 0) return { kind: 'over', status: 'exceeded', what, until, days: -left, none: until < entry, ...own };
      return { kind: 'left', status: left <= TIGHT_DAYS ? 'warning' : 'ok', what, until, days: left, none: false, ...own };
    };

    // The country's own visa before one that is good for the whole area.
    const own = visas
      .filter((v) => !v.deleted && (v.country_code === code || (inArea(code) && coversArea(v))) && !spent(v, day))
      .sort((a, b) => Number(b.country_code === code) - Number(a.country_code === code));
    // Else the one they came in on: it ran out during this stay, and the days
    // of the passport only start with a new entry.
    const visa = own.find((v) => v.valid_from <= day && v.valid_to >= day)
      ?? own.find((v) => v.valid_from <= entry && v.valid_to >= entry);
    if (visa) {
      let until = lastDayOn(visa, day);
      // A visa that takes over before this one ends carries the stay on.
      const rest = own.filter((v) => v !== visa);
      for (let next: UserVisa | undefined; ; ) {
        const edge = until;
        next = edge === NO_EXPIRY ? undefined : rest.find((v) => v.valid_from <= plusDays(edge, 1) && lastDayOn(v, day) > edge);
        if (!next) break;
        until = lastDayOn(next, day);
      }
      return fit(until, 'visa', visa.id);
    }

    const rule = getRuleForCitizen(citizenshipCode, code);
    if (!rule) return null;
    if (rule.ruleType === 'visa_required') return { kind: 'needed', status: 'visa_needed', what: 'visa', until: null, days: 0, none: false };
    if (rule.allowedDays <= 0) return null;
    if (rule.ruleType === 'rolling_window') {
      const until = area
        ? lastInWindow(SCHENGEN_COUNTRIES, rule.allowedDays, rule.windowDays, entry, '', coveredNationally)
        : lastInWindow([code], rule.allowedDays, rule.windowDays, entry);
      return fit(until, area ? 'schengen' : 'free');
    }
    return fit(plusDays(entry, rule.allowedDays - 1), rule.ruleType === 'visa_on_arrival' ? 'visa' : 'free');
  };

  let said: string | null = null;
  return stops.map((stop) => {
    const v = judge(stop);
    const key = v?.until ? `${v.what}:${v.until}` : null;
    const first = !key || key !== said;
    said = key;
    return v && { ...v, first };
  });
}

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** The year only where it is not the stop's own. */
const untilDate = (until: string, stopEnd: string) =>
  until.slice(0, 4) === stopEnd.slice(0, 4) ? formatMonthDay(until) : formatDay(until);

/**
 * The words for a stop's card, which has room for one fact: "Visa until Apr 9"
 * on the first stop of a stay, "Visa: 40 days left" from then on or when it
 * gets tight.
 */
export function stopVisaChip(v: StopVisa, stopEnd: string, t: Translate): string {
  if (v.kind === 'needed') return t('visa.statusVisaNeeded');
  if (v.kind === 'valid' || !v.until) return t('tripVisa.valid');
  const what = t(`tripVisa.${v.what}`);
  if (v.none) return t('tripVisa.none', { what });
  const date = untilDate(v.until, stopEnd);
  if (v.kind === 'over') return t('tripVisa.over', { what, date, n: v.days });
  if (v.days === 0 || (v.first && v.status === 'ok')) return t('tripVisa.until', { what, date });
  return v.days === 1 ? t('tripVisa.leftOne', { what }) : t('tripVisa.left', { what, n: v.days });
}

/** The same as a row of the stop's sheet, on one line: "Visa-free" on the left, "Until Jun 30 · 26 days left" on the right. */
export function stopVisaRow(v: StopVisa, stopEnd: string, t: Translate): { label: string; value: string } {
  const label = t(`tripVisa.${v.what}`);
  if (v.kind === 'needed') return { label, value: t('visa.statusVisaNeeded') };
  if (v.kind === 'valid' || !v.until) return { label, value: t('visa.statusValid') };
  if (v.none) return { label, value: t('tripVisa.rowNone') };
  const date = untilDate(v.until, stopEnd);
  if (v.kind === 'over') return { label, value: t('tripVisa.rowOver', { date, n: v.days }) };
  if (v.days === 0) return { label, value: t('tripVisa.rowUntil', { date }) };
  return { label, value: v.days === 1 ? t('tripVisa.rowLeftOne', { date }) : t('tripVisa.rowLeft', { date, n: v.days }) };
}
