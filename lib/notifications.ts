/**
 * Notification system.
 *
 * Three categories:
 *
 *   1. **Arrival**       "Welcome to Bangkok 🇹🇭". Fired ONLY from the
 *                          background location task. Dedup'd by AsyncStorage
 *                          so two near-simultaneous triggers (e.g. background
 *                          task + race with foreground catch-up) can't fire
 *                          twice for the same city. Foreground location
 *                          checks deliberately do NOT fire arrival notifs,
 *                          the user already sees the new city inside the app.
 *
 *   2. **Usage threshold** "Schengen 90/180: 75% used". Reactive: we fire
 *                            these whenever we recalculate visa/tax statuses
 *                            (app open, trip insert, visa edit). State-keyed
 *                            by (type, code, threshold, period) so we send each
 *                            warning once per period, and only the highest
 *                            one when several are crossed at the same time.
 *
 *   3. **Expiry reminder** "Your Spain DN visa expires in 7 days". Absolute
 *                            time, scheduled via OS at the exact reminder date
 *                            (30 / 7 / 1 day before valid_to). Cancelled and
 *                            rescheduled on every user_visa add/edit/delete.
 *
 * All notifications are LOCAL. No push server, no APNS/FCM. Local scheduling
 * is sufficient for the warning use case and avoids server infrastructure.
 */

import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { countryCodeToFlag } from './geocoding';
import { inCountry, localizedCountryName } from './i18n/country';
import { deviceLanguage, storedLanguage } from './i18n/stored';
import { translateIn } from './i18n/translate';
import { getCountryName } from '../utils/geography';
import { toYmd } from './days';
import type { VisaStatus } from './visaCalculations';
import type { TaxStatus } from './taxCalculations';
import { hasNoExpiry, type UserVisa } from './userVisas';

// Show notifications even when the app is in the foreground.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// Android requires a channel for Android 8+. Set up once on import.
if (Platform.OS === 'android') {
  Notifications.setNotificationChannelAsync('default', {
    name: translateIn(deviceLanguage(), 'notif.channel'),
    importance: Notifications.AndroidImportance.DEFAULT,
    // No `sound`: the channel then plays the phone's standard sound. On
    // Android `sound` names a bundled file, and there is none called
    // "default" (expo-notifications reported it as missing).
  }).catch(() => {});
}

export async function requestNotificationPermissions(): Promise<boolean> {
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

export async function checkNotificationPermissions(): Promise<boolean> {
  const { status } = await Notifications.getPermissionsAsync();
  return status === 'granted';
}

// ─── 1. Arrival ─────────────────────────────────────────────────────────────

const LAST_ARRIVAL_KEY = '@notif_last_arrival';

/**
 * Fire a "welcome to {city}" notification if the user has just transitioned
 * to a new city. Dedup'd by AsyncStorage so concurrent triggers (background
 * task + race) can't fire twice for the same city.
 *
 * Designed to be called from the background location task only, foreground
 * code paths should NOT call this, since the user already sees the change
 * in-app.
 */
export async function fireArrivalIfNew(
  city: string,
  country: string,
  countryCode: string,
): Promise<void> {
  if (!(await checkNotificationPermissions())) return;

  const key = `${countryCode}:${city}`.toLowerCase();
  const last = await AsyncStorage.getItem(LAST_ARRIVAL_KEY);
  if (last === key) return;

  // Record FIRST so a concurrent caller racing this function doesn't fire
  // a duplicate before we get to mark the dedup key.
  await AsyncStorage.setItem(LAST_ARRIVAL_KEY, key);

  const language = await storedLanguage();
  const flag = countryCodeToFlag(countryCode);
  await Notifications.scheduleNotificationAsync({
    content: {
      title: translateIn(language, 'notif.arrivalTitle', { city, flag }),
      body: translateIn(language, 'notif.arrivalBody', { place: inCountry(country, language) }),
      sound: true,
      data: { type: 'arrival', countryCode, city },
    },
    trigger: null,
  });
}

// ─── 2. Usage threshold warnings ────────────────────────────────────────────

const THRESHOLDS = [75, 90, 100] as const;
type Threshold = (typeof THRESHOLDS)[number];
/** Past the last allowed day. At exactly 100 % that day is still allowed. */
const VISA_THRESHOLDS = [...THRESHOLDS, 'over'] as const;
type VisaThreshold = (typeof VISA_THRESHOLDS)[number];

/**
 * De-duplication key for a threshold warning.
 *
 * `period` is what makes the warning fire again when it should. Tax residency
 * runs on the calendar year, so the year is the right period there. A visa
 * does not: a per-stay allowance resets the moment you leave the country, and
 * keying those by year meant a second stay in Thailand in the same year got no
 * warning at all. Visa statuses therefore carry their own `usagePeriod`, the
 * start date of the running stay.
 */
/**
 * Same value as `ROLLING_PERIOD` in visaCalculations.ts, kept as a copy: a
 * real import would load the visa tables into every background location
 * wake, which only needs this file for arrival notifications.
 */
const ROLLING_PERIOD = 'rolling';

function usageKey(
  type: 'visa' | 'tax',
  code: string,
  threshold: VisaThreshold,
  period: string,
): string {
  return `@notif_${type}_${code}_${threshold}_${period}`;
}

async function alreadySent(key: string): Promise<boolean> {
  return (await AsyncStorage.getItem(key)) === '1';
}

async function markSent(key: string): Promise<void> {
  await AsyncStorage.setItem(key, '1');
}

/**
 * Fire any visa-usage or tax-residency threshold warnings that have been
 * crossed since the last check. Idempotent: each (entity, threshold, period)
 * tuple fires at most once. Safe to call frequently.
 *
 * One message per visa and country: the highest threshold crossed. The lower
 * ones are marked as sent with it, or a first check at 92 % sent two at once.
 *
 * `isThere` says whether the traveller is in that country (or in Schengen)
 * today: nobody has to leave a place they have already left.
 */
export async function runUsageThresholdCheck(
  visaStatuses: VisaStatus[],
  taxStatuses: TaxStatus[],
  isThere: (destinationCode: string) => boolean = () => true,
): Promise<void> {
  if (!(await checkNotificationPermissions())) return;
  const language = await storedLanguage();
  const say = (key: string, params?: Record<string, string | number>) => translateIn(language, `notif.${key}`, params);

  for (const visa of visaStatuses) {
    // visa_needed and expired states have no day count → no usage threshold.
    if (visa.status === 'visa_needed' || visa.status === 'expired') continue;
    // Not started yet: its days are warned about under the visa or rule that counts now.
    if (visa.validFrom && visa.validFrom > toYmd(new Date())) continue;

    const keyFor = (threshold: VisaThreshold) => usageKey('visa', visa.destinationCode, threshold, visa.usagePeriod);
    const isReached = (threshold: VisaThreshold) =>
      threshold === 'over' ? visa.daysAllowed > 0 && visa.daysUsed > visa.daysAllowed : visa.percentUsed >= threshold;
    const reached = VISA_THRESHOLDS.filter(isReached);
    if (visa.usagePeriod.endsWith(ROLLING_PERIOD)) {
      // Back under the line: the next time the window fills up, warn again.
      for (const threshold of VISA_THRESHOLDS) {
        if (!isReached(threshold)) await AsyncStorage.removeItem(keyFor(threshold));
      }
    }
    const top = reached.at(-1);
    if (top === undefined || (await alreadySent(keyFor(top)))) continue;
    for (const threshold of reached) await markSent(keyFor(threshold));

    const there = isThere(visa.destinationCode);
    const left = say('visaLeftBody', { left: visa.daysRemaining, n: visa.daysAllowed });
    const body: Record<VisaThreshold, string> = {
      75: left,
      90: there ? `${left} ${say('visaPlanExit')}` : left,
      100: say(there ? 'visaLastDayBody' : 'visaAllUsedBody', { n: visa.daysAllowed }),
      over: say('visaOverBody', { used: visa.daysUsed, n: visa.daysAllowed }) + (there ? ` ${say('visaLeave')}` : ''),
    };
    await Notifications.scheduleNotificationAsync({
      content: {
        title: say(top === 'over' ? 'visaOverTitle' : top >= 90 ? 'visaWarnTitle' : 'visaSoonTitle', {
          country: localizedCountryName(visa.destination, language),
          flag: visa.flag,
        }),
        body: body[top],
        sound: true,
        data: { type: 'visa-threshold', code: visa.destinationCode, threshold: top },
      },
      trigger: null,
    });
  }

  for (const tax of taxStatuses) {
    // Once per tax year, not per calendar year: the UK's runs across New
    // Year and would warn twice. A moving window has no start to key on.
    const period = tax.periodKind === 'year' ? tax.periodStart : String(new Date().getFullYear());
    const keyFor = (threshold: Threshold) => usageKey('tax', tax.countryCode, threshold, period);
    const reached = THRESHOLDS.filter((threshold) => tax.percentUsed >= threshold);
    const top = reached.at(-1);
    if (top === undefined || (await alreadySent(keyFor(top)))) continue;
    for (const threshold of reached) await markSent(keyFor(threshold));

    // Unlike a visa's last day, the threshold day itself already counts.
    const isResident = top === 100;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: say(isResident ? 'taxOverTitle' : 'taxSoonTitle', { country: localizedCountryName(tax.country, language), flag: tax.flag }),
        body: isResident
          ? say('taxOverBody', { n: tax.daysPresent, place: inCountry(tax.country, language) })
          : say('taxUsedBody', { used: tax.daysPresent, n: tax.thresholdDays, percent: Math.round(tax.percentUsed) }) + (top >= 90 && isThere(tax.countryCode) ? ` ${say('taxLeave')}` : ''),
        sound: true,
        data: { type: 'tax-threshold', code: tax.countryCode, threshold: top },
      },
      trigger: null,
    });
  }
}

// ─── 3. Visa expiry reminders ───────────────────────────────────────────────

const EXPIRY_REMINDER_DAYS = [30, 7, 1] as const;
const EXPIRY_ID_PREFIX = 'visa-expiry-';

/**
 * How many expiry reminders we are willing to hold.
 *
 * iOS keeps at most 64 pending local notifications per app and drops the rest
 * without an error. Measured twice in the simulator: 90 scheduled, 64 kept,
 * and both times the survivors were the last 64 *registered*, not the 64 that
 * fire soonest. Since visas are loaded soonest-expiring first, the naive loop
 * threw away exactly the reminders that mattered most.
 *
 * The headroom below 64 is for the arrival and threshold notifications, which
 * are delivered immediately but still occupy a slot briefly.
 */
const MAX_EXPIRY_REMINDERS = 60;

function expiryIdentifier(visaId: number, daysBefore: number): string {
  return `${EXPIRY_ID_PREFIX}${visaId}-${daysBefore}`;
}

/** Reminders fire at 09:00 local, not at midnight. */
function parseExpiryDate(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d, 9, 0, 0);
}

/**
 * Cancel ALL previously-scheduled visa expiry notifications and reschedule
 * fresh ones from the current user_visas list. Call this whenever the user
 * adds, edits, or deletes a visa.
 *
 * Schedules three reminders per visa (30, 7 and 1 day before valid_to), skips
 * any whose moment has passed, and keeps the soonest MAX_EXPIRY_REMINDERS. If
 * something has to give, it is the reminder furthest in the future.
 */
export async function rescheduleVisaExpiryReminders(
  userVisas: UserVisa[],
): Promise<void> {
  if (!(await checkNotificationPermissions())) return;

  // Cancel any existing visa-expiry notifications. We use a known identifier
  // prefix so we can cleanly nuke ours without touching arrival/threshold ones.
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  for (const n of scheduled) {
    if (n.identifier.startsWith(EXPIRY_ID_PREFIX)) {
      await Notifications.cancelScheduledNotificationAsync(n.identifier);
    }
  }

  const now = new Date();

  interface Reminder {
    trigger: Date;
    visa: UserVisa;
    daysBefore: number;
  }
  const candidates: Reminder[] = [];

  for (const visa of userVisas) {
    if (visa.deleted) continue;
    // Nothing to remind about, and three slots of the 64 saved.
    if (hasNoExpiry(visa.valid_to)) continue;
    const validTo = parseExpiryDate(visa.valid_to);
    if (validTo < now) continue; // already expired, skip

    for (const daysBefore of EXPIRY_REMINDER_DAYS) {
      // Calendar arithmetic, not milliseconds. Thirty times 24 hours is not
      // thirty days across a clock change, so subtracting the span landed the
      // reminder an hour off in every timezone that observes summer time.
      const trigger = new Date(validTo);
      trigger.setDate(trigger.getDate() - daysBefore);
      if (trigger < now) continue;
      candidates.push({ trigger, visa, daysBefore });
    }
  }

  candidates.sort((a, b) => a.trigger.getTime() - b.trigger.getTime());

  const language = await storedLanguage();
  const say = (key: string, params?: Record<string, string | number>) => translateIn(language, `notif.${key}`, params);
  for (const { trigger, visa, daysBefore } of candidates.slice(0, MAX_EXPIRY_REMINDERS)) {
    const flag = countryCodeToFlag(visa.country_code);
    const isLast = daysBefore === 1;

    await Notifications.scheduleNotificationAsync({
      identifier: expiryIdentifier(visa.id, daysBefore),
      content: {
        title: isLast ? say('expiryTomorrow', { label: visa.label, flag }) : say('expiryDays', { n: daysBefore, label: visa.label, flag }),
        body: say('expiryBody', {
          label: visa.label,
          country: localizedCountryName(getCountryName(visa.country_code) ?? visa.country_code, language),
          date: parseExpiryDate(visa.valid_to).toLocaleDateString(language === 'de' ? 'de-DE' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' }),
        }) + (isLast ? ` ${say('expiryRenew')}` : ''),
        sound: true,
        data: { type: 'visa-expiry', userVisaId: visa.id, daysBefore },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: trigger,
      },
    });
  }
}

// ─── Dev / Debug helpers ────────────────────────────────────────────────────

/** Wipe ALL dedup keys so threshold warnings can be re-tested. */
export async function resetUsageThresholdState(): Promise<void> {
  const keys = await AsyncStorage.getAllKeys();
  const toRemove = keys.filter(
    (k) => k.startsWith('@notif_visa_') || k.startsWith('@notif_tax_'),
  );
  if (toRemove.length > 0) await AsyncStorage.multiRemove(toRemove);
}

/** Wipe the arrival dedup key so the next location update will notify again. */
export async function resetArrivalState(): Promise<void> {
  await AsyncStorage.removeItem(LAST_ARRIVAL_KEY);
}
