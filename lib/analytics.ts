/**
 * Product analytics (PostHog, EU region).
 *
 * The questions this answers: where people leave the onboarding, how many
 * who see the paywall buy, whether they come back, and which parts of the
 * app get used. Nothing more.
 *
 * Privacy, the same line as monitoring.ts: the Firebase uid as the only
 * identity (never an email address or a name), no places, no dates, no
 * trip contents. Events carry counts and choices, such as the onboarding
 * goal, but never which country or city. Session replay and touch
 * autocapture stay off: they would record location history on screen.
 *
 * Anyone can switch it off in Settings. Then PostHog is not even started.
 *
 * Off until `EXPO_PUBLIC_POSTHOG_KEY` is set, and off in development so
 * test runs do not pollute the numbers. Like the Sentry DSN, the project
 * key is a write-only ingest key and is meant to ship in the bundle.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import PostHog from 'posthog-react-native';

const KEY = process.env.EXPO_PUBLIC_POSTHOG_KEY ?? '';
const HOST = 'https://eu.i.posthog.com';

export const analyticsEnabled = KEY.length > 0 && !__DEV__;

/**
 * Every event the app sends, with its properties. One list, so the names
 * stay consistent and nothing personal slips into a property by accident.
 */
export type AnalyticsEvent =
  | { name: 'onboarding_started' }
  | { name: 'onboarding_profile_done' }
  | { name: 'onboarding_citizenship_done' }
  | { name: 'onboarding_goal_chosen'; props: { goal: string } }
  | { name: 'onboarding_residence_chosen'; props: { fixed_residence: boolean } }
  | { name: 'onboarding_location'; props: { choice: 'enabled' | 'skipped'; always_granted: boolean } }
  | { name: 'signed_up'; props: { method: 'email' | 'apple' | 'google' } }
  | { name: 'signed_in'; props: { method: 'email' | 'apple' | 'google' } }
  | { name: 'signed_out' }
  | { name: 'account_deleted' }
  | { name: 'paywall_viewed'; props: { source: 'onboarding' | 'app' } }
  | { name: 'purchase_completed'; props: { source: 'onboarding' | 'app' } }
  | { name: 'purchase_restored'; props: { source: 'onboarding' | 'app' } }
  | { name: 'trip_added'; props: { method: 'manual' | 'import' | 'tracking'; count?: number } }
  | { name: 'visa_added' }
  | { name: 'journey_created'; props: { from_guide: boolean } }
  | { name: 'stop_added' }
  | { name: 'document_added'; props: { kind: string } }
  | { name: 'accommodation_option_added' }
  | { name: 'activity_added'; props: { source: string } }
  | { name: 'activity_link_imported'; props: { source: string; found: number } }
  | { name: 'activity_suggestions_loaded' }
  | { name: 'expense_added'; props: { source: 'quick' | 'form' | 'receipt' } };

let client: PostHog | null = null;
let currentUid: string | null = null;

/**
 * Switched off in Settings. Kept on the phone and by us, not only by PostHog:
 * its own opt-out is forgotten on `reset()`, which every sign-out calls.
 */
const OFF_KEY = '@analytics_off';
let off: boolean | null = null;
const choiceRead = AsyncStorage.getItem(OFF_KEY)
  .then((stored) => stored === '1')
  // Unreadable: rather count nothing than ignore a "no".
  .catch(() => true)
  .then((stored) => {
    off ??= stored;
  });

function posthog(): PostHog | null {
  if (!analyticsEnabled) return null;
  if (!client) {
    client = new PostHog(KEY, {
      host: HOST,
      // App opened, backgrounded, installed, updated: the basis of retention.
      captureAppLifecycleEvents: true,
      enableSessionReplay: false,
      // No profile for people who never sign up; the funnel still counts them.
      personProfiles: 'identified_only',
    });
  }
  return client;
}

/** Nothing is sent, and PostHog not started, before the choice is known. */
function whenOn(send: (ph: PostHog) => void): void {
  choiceRead.then(() => {
    if (off) return;
    const ph = posthog();
    if (ph) send(ph);
  }).catch(() => {
    // Analytics never gets to break the app.
  });
}

export async function getAnalyticsOn(): Promise<boolean> {
  await choiceRead;
  return !off;
}

export function setAnalyticsOn(on: boolean): void {
  off = !on;
  AsyncStorage.setItem(OFF_KEY, on ? '0' : '1').catch(() => {});
  if (!on) {
    client?.optOut().catch(() => {});
    return;
  }
  whenOn((ph) => {
    // The account may have changed while it was off.
    ph.reset();
    ph.optIn().catch(() => {});
    if (currentUid) ph.identify(currentUid);
  });
}

export function track(event: AnalyticsEvent): void {
  whenOn((ph) => ph.capture(event.name, 'props' in event ? event.props : undefined));
}

/** A screen by its route, e.g. "/(tabs)/(plans)/[id]", never with its ids filled in. */
export function trackScreen(route: string): void {
  whenOn((ph) => ph.screen(route));
}

/** Signed in: tie the anonymous onboarding to the account. Signed out: start over. */
export function setAnalyticsUser(uid: string | null): void {
  currentUid = uid;
  whenOn((ph) => {
    if (uid) ph.identify(uid);
    else ph.reset();
  });
}
