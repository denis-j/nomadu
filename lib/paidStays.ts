/**
 * Places that are booked and paid but missing among the trip's expenses.
 *
 * The page about a stay knows what it cost, the expenses do not, so one trip
 * had two totals. The expenses page offers to take the price over; who paid
 * and who shares it only a person knows, so nothing is filed unasked.
 *
 * Pure, so the tests (functions/test/paidStays.test.ts) can hold it to this.
 */

import { primaryOption, type AccommodationPlan } from './accommodationModel';
import type { Expense } from './expenseModel';
import { isBooked } from './stayPlan';

export interface PaidStay {
  /** For waving it away. Another place booked at the stop is another offer. */
  key: string;
  stop_id: string;
  /** What the place is called; null when only the booking was noted. */
  name: string | null;
  amount: number;
  currency: string;
}

/**
 * The id of the expense a stop's stay is taken over as, always the same one:
 * two people who take it over at the same time, one of them offline, write
 * one expense and not two.
 */
export function stayExpenseId(stopId: string): string {
  return `stay_${stopId}`;
}

/**
 * The stays to offer, in the order of the stops. A stop that has an expense
 * of the kind "stay" is done, whatever it cost. So is one whose very sum is
 * filed elsewhere: who pays ahead is at another stop that day, or at none,
 * and the expense is that stay, not one of the stop it is filed at. And a
 * place's name alone does not say "stay", so at the stop itself the sum counts
 * as "other" too.
 */
export function paidStays(
  stops: { sync_id: string | null }[],
  plans: ReadonlyMap<string, AccommodationPlan>,
  expenses: Pick<Expense, 'id' | 'category' | 'stop_id' | 'amount' | 'currency' | 'deleted'>[],
  hidden: string[] = [],
): PaidStay[] {
  const paid = stops.flatMap(({ sync_id }): PaidStay[] => {
    const plan = sync_id ? plans.get(sync_id) : undefined;
    if (!sync_id || !plan || !isBooked(plan) || !plan.booking?.price || !plan.booking.currency) return [];
    const { price: amount, currency, option_id } = plan.booking;
    return [{ key: `${sync_id}:${option_id ?? ''}`, stop_id: sync_id, name: primaryOption(plan)?.name ?? null, amount, currency }];
  });
  const filed = expenses.filter((e) => !e.deleted);
  type Filed = (typeof filed)[number];
  const sameSum = (e: Filed, s: PaidStay) => e.amount === s.amount && e.currency === s.currency;
  const isFor = (e: Filed, s: PaidStay): boolean => {
    // Taken over from here: for that stop and no other, whatever has been changed about it since.
    if (stops.some((x) => x.sync_id && e.id === stayExpenseId(x.sync_id))) return e.id === stayExpenseId(s.stop_id);
    const here = e.stop_id === s.stop_id;
    if (e.category !== 'stay') return here && e.category === 'other' && sameSum(e, s);
    if (sameSum(e, s)) return here || !paid.some((x) => x.stop_id === e.stop_id && sameSum(e, x));
    return here && !paid.some((x) => sameSum(e, x));
  };
  return paid.filter((s) => !hidden.includes(s.key) && !filed.some((e) => isFor(e, s)));
}
