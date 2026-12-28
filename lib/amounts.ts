import { activeLanguage } from './i18n/locale';

/**
 * Amounts as people type them, one rule for the forms and the one-line entry,
 * whichever side of the comma they grew up on. Pure, so the tests run it.
 */

/** A whole number in groups: "1.240", "12,000,000", "1 200", "1'200", and "1,00,000" as in India. */
const GROUPED = /^[1-9]\d{0,2}(?:([.,\s'’])\d{3}(?:\1\d{3})*|(?:,\d{2})+,\d{3})$/;

/** Printed with three decimals. Stored with two, like every amount. */
const THREE_DECIMALS = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);

/**
 * "1.200,50", "1,200.50", "12,50", "12.5", "1200" as a number, rounded to the
 * cent; null when it is not one. A single mark before exactly three digits
 * groups thousands ("1,240", "1.240"), in both languages: prices have no
 * third decimal. Only after a zero it cannot ("0,125"), and in the few
 * currencies that are printed with three ("1.250 KWD" is one and a quarter).
 */
export function parseTypedAmount(raw: string, currency?: string | null): number | null {
  // "12," is an amount still being typed.
  const text = raw.trim().replace(/(\d)[.,]$/, '$1');
  const third = !!currency && THREE_DECIMALS.has(currency) && /^\d{1,3}[.,]\d{3}$/.test(text);
  if (third || /^0[.,]\d+$/.test(text)) return Math.round(Number(text.replace(',', '.')) * 100) / 100;
  const m = /^(-?)(.*?)(?:([.,])(\d{1,2}))?$/.exec(text);
  if (!m || (!m[2] && !m[4])) return null;
  const [, sign, whole, mark, decimals] = m;
  const group = GROUPED.exec(whole);
  // "1.200.50": the same mark cannot group and be the decimal one.
  if (group ? !!mark && (group[1] ?? ',') === mark : !/^\d*$/.test(whole)) return null;
  const n = Number(`${sign}${whole.replace(/\D/g, '') || '0'}.${decimals ?? '0'}`);
  return Number.isFinite(n) ? n : null;
}

/** What a form field holds; empty as null. Bad text stays a string so the model can refuse it. */
export function parseAmount(text: string, currency?: string | null): number | null | string {
  const t = text.trim();
  if (!t) return null;
  return parseTypedAmount(t, currency) ?? t;
}

/** A number for a field to be edited in, with the decimal mark of the language. `parseAmount` reads it back. */
export function amountText(value: number | null): string {
  if (value === null) return '';
  const text = String(Math.round(value * 100) / 100);
  return activeLanguage() === 'de' ? text.replace('.', ',') : text;
}

/** Currencies nobody pays a fraction of: by ISO without decimals, or in practice. */
const WHOLE = new Set([
  'BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF',
  'COP', 'HUF', 'IDR', 'KHR', 'LAK', 'MMK', 'UZS',
]);

export function isWholeCurrency(currency: string | null | undefined): boolean {
  return !!currency && WHOLE.has(currency);
}
