import { SCHENGEN_COUNTRIES } from '../constants/visaRules';
import type { UserVisa } from './userVisas';

/**
 * A visa and its document, in the two places that know them: the visa
 * tracker, which counts the days, and a trip's documents, which show the
 * paper at the border. The rules for offering one to the other, without the
 * files themselves (lib/visaFile.ts).
 */

/** What the server read off a document (functions/src/visaReading.ts). */
export interface VisaReading {
  country_code: string | null;
  type: string | null;
  valid_from: string | null;
  valid_to: string | null;
  days_per_stay: number | null;
  days_per_window: number | null;
  window_days: number | null;
  entries: 'single' | 'multiple' | null;
}

/** What the reading could not say, and the user has to look at first. */
export type ReadingGap = 'dates' | 'days' | null;

export function readingGap(reading: VisaReading): ReadingGap {
  if (!reading.valid_from || !reading.valid_to) return 'dates';
  if (!reading.days_per_stay && !reading.days_per_window) return 'days';
  return null;
}

/** Is a visa of `visaCountry` one for a stop in `stopCountry`? One of any Schengen state is good for all of them. */
export function visaCoversCountry(visaCountry: string, stopCountry: string): boolean {
  if (visaCountry === stopCountry) return true;
  const area = SCHENGEN_COUNTRIES as readonly string[];
  return area.includes(visaCountry) && area.includes(stopCountry);
}

type Stop = { country_code: string; start_date: string; end_date: string };

/**
 * The visas a trip can use, whose document it does not have yet: for the
 * country of a stop that is still ahead or running, and valid on at least
 * one of its days.
 */
export function visasForTrip<V extends Pick<UserVisa, 'country_code' | 'valid_from' | 'valid_to' | 'file_name'>>(
  visas: V[],
  stops: Stop[],
  today: string,
  alreadyThere: (visa: V) => boolean,
): V[] {
  const ahead = stops.filter((s) => s.end_date >= today);
  return visas.filter(
    (v) =>
      !!v.file_name &&
      ahead.some((s) => visaCoversCountry(v.country_code, s.country_code) && v.valid_from <= s.end_date && v.valid_to >= s.start_date) &&
      !alreadyThere(v),
  );
}

/**
 * The visa typed in earlier that this document probably belongs to: same
 * country, overlapping dates, and no document of its own yet.
 */
export function visaWithoutFile<V extends Pick<UserVisa, 'country_code' | 'valid_from' | 'valid_to' | 'file_name'>>(
  visas: V[],
  reading: VisaReading,
): V | null {
  if (!reading.country_code) return null;
  return visas.find(
    (v) =>
      !v.file_name &&
      v.country_code === reading.country_code &&
      (!reading.valid_to || v.valid_from <= reading.valid_to) &&
      (!reading.valid_from || v.valid_to >= reading.valid_from),
  ) ?? null;
}
