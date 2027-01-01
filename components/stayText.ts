import { Alert, Platform } from 'react-native';
import { formatMoney, nightsBetween, optionNightlyPrice, type AccommodationOption, type AccommodationPlan } from '../lib/accommodationModel';
import { amountText } from '../lib/amounts';
import { isBooked } from '../lib/stayPlan';

type TFunc = (key: string, params?: Record<string, string | number>) => string;

/** What the trip, the stop and the pages about a place to stay all say the same way. */

export function nightsText(checkIn: string, checkOut: string, t: TFunc): string {
  const count = nightsBetween(checkIn, checkOut);
  return count === 1 ? t('stays.nightOne') : t('stays.nightMany', { count });
}

export function ratingText(o: AccommodationOption): string | null {
  return o.rating === null ? null : `★ ${amountText(o.rating)}${o.rating_scale === 10 ? '/10' : ''}`;
}

/** "Airbnb · 85 EUR/night · ★ 4.8": the grey line under a place's name. */
export function placeLine(o: AccommodationOption, t: TFunc): string {
  const nightly = optionNightlyPrice(o);
  return [
    o.platform,
    nightly !== null && o.currency ? `${formatMoney(Math.round(nightly), o.currency)}${t('stays.perNightUnit')}` : null,
    ratingText(o),
  ].filter(Boolean).join(' · ');
}

/** "Booked", "3 saved", or nothing: a stop without a bed stays quiet, the trip's card names it. */
export function bedText(plan: AccommodationPlan, t: TFunc): string | null {
  if (isBooked(plan)) return t('stays.booked');
  return plan.options.length ? t('stays.saved', { count: plan.options.length }) : null;
}

/** Booking another place deletes what was noted for the first one. */
export function askToReplace(t: TFunc, replace: () => void): void {
  Alert.alert(t('stays.replaceTitle'), t('stays.replaceBody'), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('stays.replace'), style: 'destructive', onPress: replace },
  ]);
}

/** Areas are stored in small letters; on screen they are names. */
export function areasText(areas: string[]): string {
  return areas.map((a) => a.replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase())).join(', ');
}

export function mapsUrl(address: string): string {
  const q = encodeURIComponent(address);
  return Platform.OS === 'ios' ? `http://maps.apple.com/?q=${q}` : `geo:0,0?q=${q}`;
}
