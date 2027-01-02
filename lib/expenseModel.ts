/**
 * Expenses on a trip: the shape of the data and the rules it must obey.
 *
 * An expense is money one traveller paid, split among some of the others
 * by amount. Many per trip, each its own record, so two people adding
 * dinners never write over each other. From the records follow the sums:
 * what the trip cost, what each person's part is, and who owes whom.
 * Planning and keeping track only: nothing here touches the timeline,
 * visas or taxes.
 *
 * Pure, like lib/activityModel.ts: the app uses it for its forms, the
 * Functions (agent API, friends who plan along) are bundled with it, so
 * what one side accepts the other does.
 */

import { invalid, isValidYmd, pickAmount, pickCurrency, pickText } from './accommodationModel';
import { isWholeCurrency, parseTypedAmount } from './amounts';
import { appLocale } from './i18n/locale';

// ─── Vocabulary ──────────────────────────────────────────────────────────────

export const EXPENSE_CATEGORIES = ['food', 'drinks', 'transport', 'stay', 'activity', 'groceries', 'shopping', 'other'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

/** Ionicons per category, for the rows and the chips. */
export const EXPENSE_CATEGORY_ICONS: Record<ExpenseCategory, string> = {
  food: 'restaurant-outline',
  drinks: 'wine-outline',
  // Neither a car nor a plane: it stands for the taxi and for the flight.
  transport: 'navigate-outline',
  stay: 'bed-outline',
  activity: 'ticket-outline',
  groceries: 'basket-outline',
  shopping: 'bag-handle-outline',
  other: 'receipt-outline',
};

/** Typed in, read off a receipt photo, or filed by the user's agent. */
export const EXPENSE_SOURCES = ['manual', 'receipt', 'agent'] as const;
export type ExpenseSource = (typeof EXPENSE_SOURCES)[number];

/** One person's part of an expense, in the expense's currency. */
export interface ExpenseShare {
  /** The traveller's id (the stop-independent `sync_id` of the journey's traveller). */
  traveller_id: string;
  amount: number;
}

export interface Expense {
  /** Its own id (UUID); the cloud document id too. */
  id: string;
  journey_id: string;
  /** The stop it happened at, by sync id; null when none fits. */
  stop_id: string | null;
  title: string;
  amount: number;
  /** ISO 4217. */
  currency: string;
  /** Who paid, as a traveller id; null when nobody said. */
  paid_by: string | null;
  /** Who it is split among and how much each. Empty: not split, the payer's own. */
  shares: ExpenseShare[];
  /** The day it was paid, YYYY-MM-DD. */
  date: string;
  category: ExpenseCategory;
  notes: string | null;
  /** The receipt, as the sync id of a journey document of kind "receipt". */
  receipt_document_id: string | null;
  source: ExpenseSource;
  updated_at: string;
  deleted: boolean;
}

/** At most this many per journey, so a runaway agent cannot fill a trip. */
export const MAX_EXPENSES_PER_JOURNEY = 1000;

/** The editable fields of an expense. */
export type ExpenseFields = Omit<Expense, 'id' | 'journey_id' | 'stop_id' | 'updated_at' | 'deleted'>;

// ─── Splitting ───────────────────────────────────────────────────────────────

/** Cents, so sums of shares come out exact. */
const cents = (n: number) => Math.round(n * 100);

/** Cents in the smallest part an amount is split into: one, or a whole yen. An amount with a fraction keeps cents, so nothing is lost. */
const unitOf = (total: number, currency?: string | null) => (isWholeCurrency(currency) && total % 100 === 0 ? 100 : 1);

/**
 * The amount split equally among the travellers, to the cent: 10 among
 * three is 3.34, 3.33, 3.33, the odd cents going to the first ones. In a
 * currency without decimals to the whole unit: 1000 JPY is 334, 333, 333.
 */
export function equalShares(amount: number, travellerIds: string[], currency?: string | null): ExpenseShare[] {
  const ids = [...new Set(travellerIds)];
  if (ids.length === 0) return [];
  const total = cents(amount);
  const unit = unitOf(total, currency);
  const base = Math.floor(total / unit / ids.length);
  let rest = total / unit - base * ids.length;
  return ids.map((id) => {
    const extra = rest > 0 ? 1 : 0;
    rest -= extra;
    return { traveller_id: id, amount: ((base + extra) * unit) / 100 };
  });
}

/** Split in equal parts, give or take the odd cent (or yen) of rounding? */
export function isEqualSplit(shares: ExpenseShare[], currency?: string | null): boolean {
  const parts = shares.map((s) => cents(s.amount));
  return parts.length < 2 || Math.max(...parts) - Math.min(...parts) <= (isWholeCurrency(currency) ? 100 : 1);
}

/** The same split, scaled to a new amount: equal stays equal, a 70/30 stays 70/30. `was` is the currency the old shares are in. */
export function rescaleShares(shares: ExpenseShare[], amount: number, currency?: string | null, was: string | null | undefined = currency): ExpenseShare[] {
  const old = shares.reduce((s, x) => s + cents(x.amount), 0);
  // From the rounded parts of 10 (3.34, 3.33, 3.33) an equal split of 1000 would come out as 334, 333, 333.
  if (old === 0 || isEqualSplit(shares, was)) return equalShares(amount, shares.map((s) => s.traveller_id), currency);
  const total = cents(amount);
  const unit = unitOf(total, currency);
  const scaled = shares.map((s) => Math.floor((cents(s.amount) * total) / old / unit));
  let rest = total / unit - scaled.reduce((a, b) => a + b, 0);
  return shares.map((s, i) => {
    const extra = rest > 0 ? 1 : 0;
    rest -= extra;
    return { traveller_id: s.traveller_id, amount: ((scaled[i] + extra) * unit) / 100 };
  });
}

/** The split an edit leaves alone: as it is, or scaled when the amount or the currency changed. */
export function keptShares(existing: Pick<Expense, 'amount' | 'currency' | 'shares'>, amount: number, currency: string): ExpenseShare[] {
  if (cents(existing.amount) === cents(amount) && existing.currency === currency) return existing.shares;
  return rescaleShares(existing.shares, amount, currency, existing.currency);
}

/** This traveller's part of the expense, 0 when they are not in it. */
export function shareOf(expense: Pick<Expense, 'shares'>, travellerId: string | null): number {
  if (!travellerId) return 0;
  return expense.shares.find((s) => s.traveller_id === travellerId)?.amount ?? 0;
}

/**
 * Whether money is a matter between people here. Not for somebody alone on
 * the trip, unless an expense still names another who has left since.
 */
export function betweenPeople(travellerIds: string[], expenses: Pick<Expense, 'paid_by' | 'shares'>[]): boolean {
  const named = expenses.flatMap((e) => [e.paid_by, ...e.shares.map((s) => s.traveller_id)]);
  return new Set([...travellerIds, ...named].filter(Boolean)).size > 1;
}

// ─── Sums ────────────────────────────────────────────────────────────────────

export interface Balance {
  traveller_id: string;
  currency: string;
  /** What they laid out. */
  paid: number;
  /** Their part of everything, their own expenses included. */
  owed: number;
  /** paid minus owed: positive gets money back, negative owes. */
  net: number;
}

export interface Transfer {
  /** Who pays whom to even out, in this currency. */
  from: string;
  to: string;
  amount: number;
  currency: string;
}

type Summable = Pick<Expense, 'amount' | 'currency' | 'paid_by' | 'shares' | 'deleted'>;

/** What the trip cost, per currency, the biggest first. No exchange rates: a sum in baht stays in baht. */
export function totals(expenses: Summable[]): { currency: string; total: number }[] {
  const sums = new Map<string, number>();
  for (const e of expenses) {
    if (e.deleted) continue;
    sums.set(e.currency, (sums.get(e.currency) ?? 0) + cents(e.amount));
  }
  return [...sums].map(([currency, total]) => ({ currency, total: total / 100 })).sort((a, b) => b.total - a.total);
}

/**
 * The same with the currency most entries are in first, for a screen that
 * leads with one of them: there are no rates, and by the bare number
 * 500,000 dong would beat 3,000 euros. On a draw the one split more often.
 */
export function tripTotals(expenses: Summable[]): { currency: string; total: number }[] {
  const entries = (currency: string, shared: boolean) =>
    expenses.filter((e) => !e.deleted && e.currency === currency && (!shared || e.shares.length > 1)).length;
  const rank = (a: string, b: string) => entries(b, false) - entries(a, false) || entries(b, true) - entries(a, true);
  return totals(expenses).sort((a, b) => rank(a.currency, b.currency) || b.total - a.total);
}

/**
 * Per traveller and currency: what they paid, what their part is, and the
 * difference. An expense that is not split counts as the payer's own part.
 */
export function balances(expenses: Summable[]): Balance[] {
  const rows = new Map<string, { paid: number; owed: number }>();
  const row = (traveller: string, currency: string) => {
    const key = `${currency}|${traveller}`;
    let r = rows.get(key);
    if (!r) {
      r = { paid: 0, owed: 0 };
      rows.set(key, r);
    }
    return r;
  };
  for (const e of expenses) {
    if (e.deleted) continue;
    if (e.paid_by) row(e.paid_by, e.currency).paid += cents(e.amount);
    if (e.shares.length === 0) {
      if (e.paid_by) row(e.paid_by, e.currency).owed += cents(e.amount);
    } else {
      for (const s of e.shares) row(s.traveller_id, e.currency).owed += cents(s.amount);
    }
  }
  return [...rows].map(([key, r]) => {
    const [currency, traveller_id] = key.split('|');
    return { traveller_id, currency, paid: r.paid / 100, owed: r.owed / 100, net: (r.paid - r.owed) / 100 };
  });
}

/**
 * Where one traveller is not even: a balance per currency, in the order of
 * `tripTotals`. Empty means settled, in every currency. Old splits left
 * fractions of a yen; less than a whole one is not a debt.
 */
export function openBalances(expenses: Summable[], travellerId: string | null): Balance[] {
  if (!travellerId) return [];
  const mine = balances(expenses).filter((b) => b.traveller_id === travellerId && toUnit(cents(b.net), b.currency) !== 0);
  return tripTotals(expenses).flatMap((s) => mine.filter((b) => b.currency === s.currency));
}

/** Cents rounded to what can be paid in the currency: whole yen, every cent of a euro. */
const toUnit = (n: number, currency: string) => (isWholeCurrency(currency) ? Math.round(n / 100) * 100 : n);

/**
 * The fewest payments that even everyone out, per currency: the biggest
 * debtor pays the biggest creditor, and so on. Money someone owes to
 * nobody (an expense with shares but no payer) is left where it is.
 */
export function settleUp(expenses: Summable[]): Transfer[] {
  const out: Transfer[] = [];
  const byCurrency = new Map<string, Balance[]>();
  for (const b of balances(expenses)) {
    const list = byCurrency.get(b.currency) ?? [];
    list.push(b);
    byCurrency.set(b.currency, list);
  }
  for (const [currency, list] of byCurrency) {
    // Biggest first, ties by id, so the same records always give the same payments.
    const byLeft = (a: { id: string; left: number }, b: { id: string; left: number }) => b.left - a.left || a.id.localeCompare(b.id);
    const creditors = list.filter((b) => cents(b.net) > 0).map((b) => ({ id: b.traveller_id, left: cents(b.net) })).sort(byLeft);
    const debtors = list.filter((b) => cents(b.net) < 0).map((b) => ({ id: b.traveller_id, left: -cents(b.net) })).sort(byLeft);
    let i = 0;
    let j = 0;
    while (i < debtors.length && j < creditors.length) {
      const amount = Math.min(debtors[i].left, creditors[j].left);
      const payable = toUnit(amount, currency);
      if (payable > 0) out.push({ from: debtors[i].id, to: creditors[j].id, amount: payable / 100, currency });
      debtors[i].left -= amount;
      creditors[j].left -= amount;
      if (debtors[i].left === 0) i++;
      if (creditors[j].left === 0) j++;
    }
  }
  return out;
}

// ─── Checks ──────────────────────────────────────────────────────────────────

function asObject(input: unknown): Record<string, unknown> {
  if (input === undefined || input === null) return {};
  if (typeof input !== 'object' || Array.isArray(input)) return invalid('expense', 'An expense must be an object.');
  return input as Record<string, unknown>;
}

function pickChoice<T extends string>(value: unknown, fallback: T, field: string, choices: readonly T[]): T {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string' || !(choices as readonly string[]).includes(value)) {
    return invalid(field, `${field} must be one of ${choices.join(', ')}.`);
  }
  return value as T;
}

function pickId(value: unknown, fallback: string | null, field: string): string | null {
  if (value === undefined) return fallback;
  if (value === null) return null;
  if (typeof value !== 'string' || !value.trim() || value.length > 80) return invalid(field, `${field} must be a traveller id or null.`);
  return value.trim();
}

function pickShares(value: unknown, fallback: ExpenseShare[], amount: number, field: string): ExpenseShare[] {
  if (value === undefined) return fallback;
  if (value === null) return [];
  if (!Array.isArray(value)) return invalid(field, `${field} must be a list of {traveller_id, amount}.`);
  const out: ExpenseShare[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return invalid(field, `${field} must be a list of {traveller_id, amount}.`);
    const x = item as Record<string, unknown>;
    const id = pickId(x.traveller_id, null, `${field}.traveller_id`);
    if (!id) return invalid(field, 'Each share needs a traveller_id.');
    const part = pickAmount(x.amount, null, `${field}.amount`);
    if (part === null) return invalid(field, 'Each share needs an amount.');
    if (out.some((s) => s.traveller_id === id)) return invalid(field, 'A traveller appears twice in the shares.');
    out.push({ traveller_id: id, amount: part });
  }
  const sum = out.reduce((s, x) => s + cents(x.amount), 0);
  if (out.length > 0 && Math.abs(sum - cents(amount)) > 5) {
    return invalid(field, `The shares add up to ${sum / 100}, the expense is ${amount}.`);
  }
  return out;
}

/**
 * An expense as given, on top of what was there. A new one needs a title,
 * an amount and a currency; everything else is optional but checked when
 * present. A field that is absent keeps its value, `null` clears it.
 *
 * The split is given either as `split_among` (traveller ids, split
 * equally) or as `shares` (ids with amounts that add up). When only the
 * amount or the currency changes, the old split is scaled to it. `today` is the date a new
 * expense gets when none is given.
 */
export function normalizeExpense(input: unknown, existing: ExpenseFields | null = null, options: { today?: string } = {}): ExpenseFields {
  const x = asObject(input);
  const title = pickText(x.title, existing?.title ?? null, 'title', 120);
  if (!title) invalid('title', 'An expense needs a title.');
  const amount = pickAmount(x.amount, existing?.amount ?? null, 'amount');
  if (amount === null) invalid('amount', 'An expense needs an amount.');
  if (amount! <= 0) invalid('amount', 'The amount must be more than 0.');
  const currency = pickCurrency(x.currency, existing?.currency ?? null, 'currency');
  if (!currency) invalid('currency', 'An amount needs a currency (ISO 4217, like "THB").');

  let shares: ExpenseShare[];
  if (x.split_among !== undefined) {
    if (x.split_among === null) shares = [];
    else {
      if (!Array.isArray(x.split_among) || x.split_among.some((v) => typeof v !== 'string' || !v.trim())) {
        return invalid('split_among', 'split_among must be a list of traveller ids.');
      }
      shares = equalShares(amount!, (x.split_among as string[]).map((v) => v.trim()), currency);
    }
  } else {
    const base = existing?.shares ?? [];
    shares = pickShares(x.shares, base, amount!, 'shares');
    if (x.shares === undefined && existing) shares = keptShares(existing, amount!, currency!);
  }

  const date = x.date === undefined ? existing?.date ?? options.today ?? null : x.date;
  if (!isValidYmd(date)) invalid('date', 'date must be a real day as YYYY-MM-DD.');

  const receipt = x.receipt_document_id;
  let receipt_document_id = existing?.receipt_document_id ?? null;
  if (receipt === null) receipt_document_id = null;
  else if (receipt !== undefined) {
    if (typeof receipt !== 'string' || !receipt.trim() || receipt.length > 80) invalid('receipt_document_id', 'receipt_document_id must be a document id or null.');
    receipt_document_id = (receipt as string).trim();
  }

  return {
    title: title!,
    amount: amount!,
    currency: currency!,
    paid_by: pickId(x.paid_by, existing?.paid_by ?? null, 'paid_by'),
    shares,
    date: date as string,
    category: pickChoice(x.category, existing?.category ?? 'other', 'category', EXPENSE_CATEGORIES),
    notes: pickText(x.notes, existing?.notes ?? null, 'notes', 1000),
    receipt_document_id,
    source: pickChoice(x.source, existing?.source ?? 'manual', 'source', EXPENSE_SOURCES),
  };
}

/** The stop whose days hold the date, for an expense that did not say; null when none does. */
export function stopIdForDate(stops: { id: string | null; start_date: string; end_date: string }[], date: string): string | null {
  return stops.find((s) => s.id && s.start_date <= date && date <= s.end_date)?.id ?? null;
}

/**
 * The stop somebody picked by hand for an expense, null for "no stop".
 * Undefined while it goes with the day: it is the day's own stop, or one
 * that has been removed from the trip since. A stay keeps its stop whatever
 * the day: it is paid before or after, and the bed does not move.
 */
export function pickedStop(expense: Pick<Expense, 'stop_id' | 'date' | 'category'>, stops: { id: string | null; start_date: string; end_date: string }[]): string | null | undefined {
  const { stop_id } = expense;
  const onTrip = stop_id !== null && stops.some((s) => s.id === stop_id);
  if (onTrip && expense.category === 'stay') return stop_id;
  if (stop_id === stopIdForDate(stops, expense.date)) return undefined;
  return stop_id === null || onTrip ? stop_id : undefined;
}

/** What titles say, English and German, whole words (a plural "s" is fine); the first list that knows one wins. */
const CATEGORY_WORDS: [ExpenseCategory, string[]][] = [
  ['transport', [
    'taxi', 'grab', 'uber', 'bolt', 'train', 'bus', 'buses', 'metro', 'subway', 'tram', 'flight', 'ferry', 'fuel', 'petrol', 'parking', 'scooter', 'ride', 'rental car', 'car rental',
    'taxifahrt', 'zug', 'züge', 'bahn', 'straßenbahn', 'flug', 'flüge', 'fähre', 'tanken', 'benzin', 'sprit', 'parken', 'parkplatz', 'parkhaus', 'parkgebühr', 'roller', 'mietwagen', 'maut', 'fahrt', 'fahrkarte',
    'zugticket', 'bahnticket', 'busticket', 'flugticket', 'trainticket', 'busfahrt', 'zugfahrt', 'bahnfahrt', 'bootsfahrt', 'bustour',
  ]],
  ['stay', [
    'hotel', 'airbnb', 'hostel', 'room', 'night', 'apartment', 'stay',
    'hotelzimmer', 'zimmer', 'nacht', 'nächte', 'übernachtung', 'übernachtungen', 'wohnung', 'ferienwohnung', 'unterkunft', 'pension', 'miete', 'campingplatz', 'hotelkosten', 'hotelroom',
  ]],
  ['drinks', [
    'beer', 'wine', 'bar', 'drink', 'cocktail', 'pub', 'coffee', 'café', 'cafe',
    'bier', 'biere', 'wein', 'getränk', 'getränke', 'kaffee', 'tee', 'kneipe', 'biergarten', 'weinprobe', 'minibar', 'cocktailbar', 'weinbar',
  ]],
  ['food', [
    'dinner', 'lunch', 'breakfast', 'brunch', 'restaurant', 'pizza', 'food', 'burger', 'sushi', 'noodle', 'pho', 'street food', 'snack', 'pasta', 'spaghetti', 'seafood',
    'essen', 'abendessen', 'mittagessen', 'frühstück', 'businesslunch', 'streetfood', 'nudeln', 'suppe', 'döner', 'imbiss', 'bäckerei', 'eis',
  ]],
  ['groceries', [
    'supermarket', 'groceries', 'market', 'water', '7 eleven', 'seven eleven',
    'supermarkt', 'lebensmittel', 'einkauf', 'einkäufe', 'markt', 'wasser',
  ]],
  ['activity', [
    'ticket', 'museum', 'tour', 'entry', 'entrance', 'temple', 'park', 'show', 'class', 'dive', 'diving', 'surf', 'surfing', 'massage', 'spa',
    'eintritt', 'museen', 'führung', 'ausflug', 'ausflüge', 'tempel', 'konzert', 'kino', 'zoo', 'kurs', 'tauchen', 'surfen',
    'stadtführung', 'stadttour', 'stadtrundfahrt', 'bootstour', 'museumsticket', 'eintrittskarte', 'eintrittskarten', 'nationalpark', 'freizeitpark', 'wasserpark', 'tauchkurs', 'surfkurs', 'kochkurs',
  ]],
  ['shopping', [
    'shop', 'shopping', 'souvenir', 'clothes', 'pharmacy', 'mall',
    'andenken', 'mitbringsel', 'kleidung', 'schuhe', 'apotheke', 'drogerie',
  ]],
];

/** A category from the words of a title: "Taxi to the airport" is transport. The rest is "other". */
export function guessCategory(title: string): ExpenseCategory {
  const text = ` ${title.toLowerCase().replace(/[^a-z0-9ß-ÿ]+/g, ' ')} `;
  return CATEGORY_WORDS.find(([, words]) => words.some((w) => text.includes(` ${w} `) || text.includes(` ${w}s `)))?.[0] ?? 'other';
}

/** "1,240" or "12.50": an amount without its currency, for a row with the code set apart. */
export function formatAmount(amount: number): string {
  const whole = Number.isInteger(amount);
  return amount.toLocaleString(appLocale(), { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
}

/**
 * An amount for a small tile: whole units, the code set apart as the unit,
 * the way every list, card and sheet writes money ("643 EUR"). Cents do not
 * fit into a tile and stay in the list; only a few euros keep them, where
 * rounding would say something else.
 */
export function tileAmount(amount: number, currency: string): { value: string; unit: string } {
  const value = Math.abs(amount) < 10 ? formatAmount(amount) : Math.round(amount).toLocaleString(appLocale());
  return { value, unit: currency };
}

/** Newest day first, then the newest edit first, so a dinner typed in a moment ago is on top. */
export function sortExpenses<T extends Pick<Expense, 'date' | 'updated_at'>>(list: T[]): T[] {
  return [...list].sort((a, b) => b.date.localeCompare(a.date) || b.updated_at.localeCompare(a.updated_at));
}

// ─── Typed in one line ───────────────────────────────────────────────────────

/** The symbols people type, to the codes they mean. */
const SYMBOLS: Record<string, string> = { '€': 'EUR', '$': 'USD', '£': 'GBP', '¥': 'JPY', '฿': 'THB', '₫': 'VND', '₩': 'KRW', '₹': 'INR', '₱': 'PHP' };
/** Codes recognised in lower case too; any other three letters are a word, not a currency. */
const KNOWN_CODES = ['EUR', 'USD', 'GBP', 'CHF', 'JPY', 'THB', 'VND', 'IDR', 'MYR', 'SGD', 'KRW', 'AUD', 'NZD', 'CAD', 'MXN', 'BRL', 'ARS', 'CLP', 'COP', 'PEN', 'INR', 'LKR', 'NPR', 'PHP', 'KHR', 'LAK', 'CNY', 'HKD', 'TWD', 'CZK', 'PLN', 'HUF', 'RON', 'TRY', 'GEL', 'AED', 'EGP', 'MAD', 'ZAR', 'KES', 'DKK', 'NOK', 'SEK', 'ISK'];

/** Written out after the number, where the word means one currency only. */
const CURRENCY_WORDS: Record<string, string> = { euro: 'EUR', euros: 'EUR', baht: 'THB', yen: 'JPY', dong: 'VND', rupiah: 'IDR', franken: 'CHF' };

export interface QuickEntry {
  title: string;
  amount: number;
  /** The code typed, or `fallback` when none was. */
  currency: string;
}

/** Digits that are never a price: "14:30", "14.30 Uhr", the 7 of "7-Eleven". */
const NOT_A_PRICE = /\d{1,2}(?::\d{2}){1,2}(?!\d)|\d{1,2}(?:\.\d{2})?\s?Uhr(?![a-zß-ÿ])|\d+-(?=[a-zß-ÿ])/gi;
/** "1.200,50", "1 200", "1,00,000", "12.5", "42". */
const NUMBER = /\d{1,3}([.,\s'’])\d{3}(?:\1\d{3})*(?:[.,]\d{1,2})?(?!\d)|\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d{1,2})?(?!\d)|\d+(?:[.,]\d{1,2})?(?!\d)/g;
/** After a number that counts something: "3 nights", "2x", "10%", "0,5 l". */
const COUNTS = /^\s*(?:%|(?:mal|nights?|nächten?|nacht|days?|tage?n?|weeks?|wochen?|months?|monate?n?|years?|jahre?n?|h|hours?|stunden?|std|min|minutes?|minuten?|stück|stk|pcs|pieces?|personen|persons?|people|pers|pax|leute|km|kg|g|ml|l|gb|mb)(?![a-zß-ÿ]))/i;
/** "2 x", "10 am": only with a number that can mean that, not "200 x 3" or "200 am 3. Tag". */
const TIMES = /^\d{1,2}\s*x(?![a-zß-ÿ])|^(?:1[0-2]|[1-9])\s*[ap]m(?![a-zß-ÿ])/i;

const MONTH = '(?:jan(?:uary?)?|feb(?:ruary?)?|mar(?:ch)?|märz?|apr(?:il)?|mai|may|jun[ei]?|jul[iy]?|aug(?:ust)?|sept?(?:ember)?|o[kc]t(?:ober)?|nov(?:ember)?|de[zc](?:ember)?)';
/** "5. Januar", "Januar 2026": a day or a year, not a price. */
const DAY_BEFORE_MONTH = new RegExp(`^\\.?\\s*${MONTH}(?![a-zß-ÿ])`, 'i');
const AFTER_MONTH = new RegExp(`(?:^|\\s)${MONTH}\\.?\\s+$`, 'i');
/** Before a number that names something: "table 4", "Tag 3". Not "room" or "Zimmer": "2 Zimmer 90" is a price. */
const NUMBERED = /(?:^|\s)(?:table|tisch|gate|gleis|platform|terminal|seat|day|tag|nr\.?|no\.|route|highway|line|linie|soi)\s+$/i;
/** Before a number that is a name only with the price right behind it: "Bus 42 3", "Benzin 95 60". */
const MAYBE_NUMBERED = /(?:^|\s)(?:bus|tram|room|zimmer|benzin|super|fuel|petrol)\s+$/i;
/** After a number that counts the word behind it: "2 beers", but not "15 with tip". */
const COUNTS_WORD = /^\s*(?!(?:mit|with|für|for|und|and|inkl|incl|bei|at|in|im|am|on|zum|zur|nach|to)(?![a-zß-ÿ]))[a-zß-ÿ]/i;

/** What stands around a number: the currency it is in and how much of the line belongs to it, or why it is hardly the price. */
function readNumber(line: string, start: number, end: number) {
  const before = line.slice(0, start);
  const after = line.slice(end);
  const sign = '([€$£¥฿₫₩₹₱])';
  let m: RegExpExecArray | null;
  // "2 €15": a sign right before a digit belongs to that one.
  if ((m = new RegExp(`^\\s*${sign}(?!\\d)`).exec(after))) return { start, end: end + m[0].length, currency: SYMBOLS[m[1]], sure: true, odd: false };
  if ((m = new RegExp(`${sign}\\s*$`).exec(before))) return { start: m.index, end, currency: SYMBOLS[m[1]], sure: true, odd: false };
  if ((m = /^\s*([a-z]+)(?![a-zß-ÿ])/i.exec(after))) {
    const code = m[1].length === 3 ? m[1].toUpperCase() : '';
    const known = KNOWN_CODES.includes(code) ? code : CURRENCY_WORDS[m[1].toLowerCase()];
    // Three capitals may be a code we do not list ("300 RSD") or a word ("2 BBQ 45"): not proof of a price.
    if (known || (code && m[1] === code)) return { start, end: end + m[0].length, currency: known ?? code, sure: !!known, odd: false };
  }
  // Before the number only in capitals: "try 42" and "pen 3" are words.
  if ((m = /(?:^|[^A-Za-zß-ÿ])([A-Z]{3})\s*$/.exec(before)) && KNOWN_CODES.includes(m[1])) {
    return { start: start - m[0].length + m[0].indexOf(m[1]), end, currency: m[1], sure: true, odd: false };
  }
  // Part of a name ("A380", "7up", "table 4"), a range or a date ("24.12.", "Januar 2026"), a count.
  const digits = line.slice(start, end);
  const odd = /[a-zß-ÿ]-?$|\d[-./]$/i.test(before) || /^(?:[a-zß-ÿ]|[-/]\d)/i.test(after) || COUNTS.test(after) || TIMES.test(line.slice(start)) || NUMBERED.test(before)
    || (/^\d{1,2}\.\d{1,2}$/.test(digits) && /^\./.test(after))
    || (/^(?:0?[1-9]|[12]\d|3[01])$/.test(digits) && DAY_BEFORE_MONTH.test(after))
    || (/^(?:19|20)\d{2}$/.test(digits) && AFTER_MONTH.test(before));
  return { start, end, currency: null, sure: false, odd };
}

/**
 * One line like "Dinner 42", "Taxi 12,50€", "$15 lunch" or "Beer 3.5 EUR",
 * taken apart into what, how much and in what. With several numbers the
 * price is the one with a currency next to it, else the last that is not a
 * count, a date or part of a name: "2 Bier 8,50€", "7-Eleven 45",
 * "Dinner 60 for 2", "Dinner 60 split in 3", "Miete 800 Januar 2026".
 * Null when there is no price in it. The title is what is left; empty when
 * only a number was typed, so the caller can fall back to the category.
 */
export function parseQuickEntry(text: string, fallback: string): QuickEntry | null {
  const line = text.trim();
  // Blanked out, not removed: the places in the line stay the same.
  const rest = line.replace(NOT_A_PRICE, (m) => '_'.repeat(m.length));
  const found: { amount: number; start: number; end: number; currency: string | null; sure: boolean; odd: boolean; people: boolean }[] = [];
  NUMBER.lastIndex = 0;
  for (let m = NUMBER.exec(rest); m; m = NUMBER.exec(rest)) {
    const people = /(?:^|\s)(?:für|for)\s+$/i.test(rest.slice(0, m.index));
    let raw = m[0];
    // "Dinner for 2 100€", "Table 4 120€" and "Flight AB123 200" are two numbers, "Rent 1 200" is one.
    if ((people || NUMBERED.test(rest.slice(0, m.index)) || /[a-zß-ÿ]$/i.test(rest.slice(0, m.index))) && /\s/.test(m[1] ?? '')) {
      raw = raw.split(/\s/)[0];
      NUMBER.lastIndex = m.index + raw.length;
    }
    const around = readNumber(line, m.index, m.index + raw.length);
    const amount = parseTypedAmount(raw, around.currency ?? fallback);
    if (!amount) continue;
    const last = found[found.length - 1];
    const price = found.filter((f) => !f.odd && f.amount > amount).pop();
    if (price && /^\d{1,2}$/.test(raw)) {
      // A small whole number after the price is not the price, whatever stands
      // between them: "Taxi 15 mit 3 Leuten", "Hostel 300 Bett 4". Unless the
      // first one was a count or a name: "10 Eier 3", "Benzin 95 60".
      const counted = price.start === 0 && /^\d{1,2}$/.test(line.slice(0, price.end)) && COUNTS_WORD.test(line.slice(price.end));
      const named = MAYBE_NUMBERED.test(line.slice(0, price.start)) && /^[\s,]*$/.test(line.slice(price.end, m.index));
      if (!(counted || named) || COUNTS_WORD.test(line.slice(around.end))) around.odd = true;
    }
    // "Visa 1900 2026": the year of what was paid, but "2 Bier 2030" is a price.
    if (last && !last.odd && /^20[23]\d$/.test(raw) && last.amount >= 100) around.odd = true;
    found.push({ amount, people, ...around });
  }
  if (found.length === 0) return null;
  const plain = found.filter((f) => !f.odd);
  let price = found.find((f) => f.sure) ?? plain[plain.length - 1] ?? found[0];
  // "Dinner 60 for 2", but "2 beers for 8".
  const other = plain[plain.length - 2];
  if (!price.sure && price.people && other && other.amount > price.amount) price = other;
  const title = (line.slice(0, price.start) + ' ' + line.slice(price.end))
    .replace(/\s+/g, ' ')
    .replace(/ ,/g, ',')
    .replace(/^[\s:,.\-–]+|[\s:,.\-–]+$/g, '')
    .trim();
  return { title: title ? title[0].toUpperCase() + title.slice(1) : '', amount: price.amount, currency: price.currency ?? fallback };
}
