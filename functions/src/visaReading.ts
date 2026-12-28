/**
 * What the model says is on a visa document, checked field by field.
 *
 * The document shows a passport number, a name and a birth date next to what
 * the app needs. None of it is asked for, none of it is passed on, and what
 * looks like a number of the person is cut out of the one free text there is.
 */

import { sanitize } from './prompts';

export interface VisaReading {
  /** ISO 3166-1 alpha-2, the country that issued it. */
  country_code: string | null;
  /** The type as printed, short: "E-visa", "Tourist (C)". */
  type: string | null;
  valid_from: string | null;
  valid_to: string | null;
  /** Days allowed per entry, only when a number is printed. */
  days_per_stay: number | null;
  /** Days allowed within any `window_days`, for rules like Schengen's 90 in 180. */
  days_per_window: number | null;
  window_days: number | null;
  entries: 'single' | 'multiple' | null;
}

/** A real calendar day: "2027-02-30" has the right shape and is none. */
function day(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

function count(value: unknown, max: number): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= max ? value : null;
}

function typeOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  // Five digits and more are a visa or passport number, never a type.
  const text = sanitize(value.replace(/[A-Z]{0,3}\d{5,}/gi, ' ').replace(/\s+/g, ' '), 60).trim();
  return text || null;
}

/** Null when it is no visa, or nothing the form could start from is on it. */
export function coerceVisaReading(parsed: Record<string, unknown> | null): VisaReading | null {
  if (!parsed || parsed.is_visa !== true) return null;
  const code = typeof parsed.country_code === 'string' ? parsed.country_code.trim().toUpperCase() : '';
  const from = day(parsed.valid_from);
  const to = day(parsed.valid_to);
  // The wrong way round, one of the two was misread and nobody knows which.
  const inOrder = !from || !to || from <= to;
  const perWindow = count(parsed.days_per_window, 366);
  const window = count(parsed.window_days, 730);
  const rolling = perWindow !== null && window !== null && perWindow <= window;
  const reading: VisaReading = {
    country_code: /^[A-Z]{2}$/.test(code) ? code : null,
    type: typeOf(parsed.type),
    valid_from: inOrder ? from : null,
    valid_to: inOrder ? to : null,
    days_per_stay: rolling ? null : count(parsed.days_per_stay, 3650),
    days_per_window: rolling ? perWindow : null,
    window_days: rolling ? window : null,
    entries: parsed.entries === 'single' || parsed.entries === 'multiple' ? parsed.entries : null,
  };
  return reading.country_code || reading.valid_from || reading.valid_to ? reading : null;
}
