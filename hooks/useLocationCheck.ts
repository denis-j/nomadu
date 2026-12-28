import { useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useAuth } from './useAuth';
import { SCHENGEN_COUNTRIES } from '../constants/visaRules';
import { getAllTripsRaw } from '../lib/database';
import { toYmd } from '../lib/days';
import { checkLocationPermissions, foregroundLocationCheck, isTrackingActive, startBackgroundTracking } from '../lib/location';
import { reportError } from '../lib/monitoring';
import { rescheduleVisaExpiryReminders, runUsageThresholdCheck } from '../lib/notifications';
import { getCitizenship, getHasFixedResidence } from '../lib/onboarding';
import { cloudChanged } from '../lib/syncTrigger';
import { calculateAllTaxStatuses } from '../lib/taxCalculations';
import { getAllUserVisas } from '../lib/userVisas';
import { calculateAllVisaStatuses } from '../lib/visaCalculations';

/** Warnings are worked out at most this often. */
const NOTIFY_EVERY_MS = 6 * 60 * 60 * 1000;

interface CheckState {
  detecting: boolean;
  /** Null until the first check, so nothing shows the wrong hint before we know. */
  hasPermission: boolean | null;
}

// One copy for the app: the tab layout runs the check, the map shows it.
let state: CheckState = { detecting: false, hasPermission: null };
const subscribers = new Set<() => void>();
const setState = (next: Partial<CheckState>) => {
  state = { ...state, ...next };
  subscribers.forEach((notify) => notify());
};
const subscribe = (notify: () => void) => {
  subscribers.add(notify);
  return () => {
    subscribers.delete(notify);
  };
};
const getState = () => state;

export function useLocationCheckState(): CheckState {
  return useSyncExternalStore(subscribe, getState);
}

/** Books where the phone is now. False when today is still open although the app may ask. */
async function locate(): Promise<boolean> {
  try {
    const perms = await checkLocationPermissions();
    setState({ hasPermission: perms.foreground, detecting: perms.foreground });
    if (!perms.foreground) return true;

    // Start background tracking if permission allows and task isn't running yet
    if (perms.isAlways && !(await isTrackingActive())) await startBackgroundTracking();

    // Always do a foreground check, only needs foreground permission
    return await foregroundLocationCheck();
  } catch (err) {
    reportError(err, 'location:check');
    return false;
  } finally {
    setState({ detecting: false });
  }
}

async function checkNotifications(uid: string): Promise<void> {
  const citizenship = await getCitizenship(uid);
  if (!citizenship) return;

  const [userVisas, hasFixedResidence, trips] = await Promise.all([
    getAllUserVisas(),
    getHasFixedResidence(uid),
    getAllTripsRaw(),
  ]);
  const today = toYmd(new Date());
  const here = new Set(
    trips
      .filter((trip) => trip.start_date <= today && (trip.end_date === null || trip.end_date >= today))
      .map((trip) => trip.country_code),
  );
  await runUsageThresholdCheck(
    calculateAllVisaStatuses(trips, citizenship.countryCode, userVisas),
    calculateAllTaxStatuses(trips, citizenship.countryCode, hasFixedResidence ?? true),
    (code) => (code === 'SCHENGEN' ? SCHENGEN_COUNTRIES.some((c) => here.has(c)) : here.has(code)),
  );
  // Reschedule absolute-time expiry reminders so newly-added visas get
  // their 30/7/1-day countdowns set up (and stale ones get cleared).
  await rescheduleVisaExpiryReminders(userVisas);
}

/**
 * When the app opens or comes back: find out where the phone is, let the
 * screens read the result, then see whether a warning is due.
 *
 * In that order. A tracked stay ends on the day of its last fix, so on every
 * new day it counts as over until the location is booked; warnings worked out
 * before that saw 0 of 60 days and stayed silent. And in the tab layout, not
 * on the map: that tab can be switched off.
 */
export function useLocationCheck(): void {
  const { user } = useAuth();
  const uid = user?.uid;
  const lastNotified = useRef(0);

  useEffect(() => {
    let left = false;

    const run = async () => {
      const located = await locate();
      if (left) return;
      // Every screen with trips, visas or tax on it reads again.
      cloudChanged();

      if (!uid || Date.now() - lastNotified.current < NOTIFY_EVERY_MS) return;
      // Without a location the numbers may be yesterday's: check with what is
      // there, but look again the next time the app opens.
      const before = lastNotified.current;
      lastNotified.current = Date.now();
      try {
        await checkNotifications(uid);
      } catch (err) {
        console.error('Notification check failed:', err);
      }
      if (!located) lastNotified.current = before;
    };

    run();

    let appState = AppState.currentState;
    const sub = AppState.addEventListener('change', (next) => {
      if (/inactive|background/.test(appState) && next === 'active') run();
      appState = next;
    });
    return () => {
      left = true;
      sub.remove();
    };
  }, [uid]);
}
