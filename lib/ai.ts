/**
 * Client side of the AI features.
 *
 * There is no API key here. Every call goes through a callable Cloud Function
 * (see `functions/src/index.ts`) which holds the Gemini key in Secret Manager,
 * builds the prompt, and enforces a per-user daily budget. The client only
 * ever sends structured parameters.
 *
 * The exported signatures are unchanged from the direct-to-Gemini version, so
 * the four call sites did not have to move.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { FunctionsError, httpsCallable } from 'firebase/functions';
import { functions } from './firebase';
import type { ActivityCategory, ActivitySource } from './activityModel';
import type { VisaReading } from './visaDocuments';
import { activeLanguage } from './i18n/locale';

/**
 * What the AI writes is read in the app and kept on the trip, so every call
 * says in which language. Servers from before that ignore it and answer in
 * English.
 */
type WithLanguage<T> = T & { language: ReturnType<typeof activeLanguage> };

/**
 * Turn a Functions error into something worth showing a user.
 *
 * `resource-exhausted` is the daily limit and carries a message written for
 * the user, so it is passed through. Everything else gets a generic line: the
 * raw text can name internals we would rather not surface.
 */
function toUserFacingError(err: unknown): Error {
  const code = (err as FunctionsError)?.code;
  const message = (err as FunctionsError)?.message;

  if (code === 'functions/resource-exhausted' && message) return new Error(message);
  // The server checks Pro and App Check itself (functions/src/access.ts);
  // both messages are written for the user.
  if (code === 'functions/permission-denied') {
    return new Error('This feature is part of Nomadu Pro.');
  }
  if (code === 'functions/failed-precondition' && message) return new Error(message);
  // No connection: the SDK says "internal" in small letters, a server that
  // crashed answers INTERNAL. Worded as lib/i18n/errorText.ts knows it.
  if (code === 'functions/internal' && message === 'internal') return new Error('Network request failed');
  if (code === 'functions/unauthenticated') {
    return new Error('Please sign in to use this feature.');
  }
  if (code === 'functions/unavailable') {
    return new Error('The AI service is unavailable right now. Please try again.');
  }
  return new Error('Something went wrong. Please try again.');
}

async function call<TRequest, TResponse>(
  name: string,
  payload: TRequest,
): Promise<TResponse> {
  try {
    const fn = httpsCallable<TRequest, TResponse>(functions, name);
    const result = await fn(payload);
    return result.data;
  } catch (err) {
    throw toUserFacingError(err);
  }
}

// ─── Stop suggestions ─────────────────────────────────────────────────────────

export type SuggestedTransport = 'flight' | 'train' | 'car' | 'bus' | 'ferry' | 'walk';

export interface StopSuggestion {
  city: string;
  country: string;
  reason: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  transport: SuggestedTransport;
}

export async function suggestNextStops(
  journeyTitle: string,
  legs: { city: string; country: string; startDate: string; endDate: string }[],
  visaTaxContext?: string,
  userPreference?: string,
): Promise<StopSuggestion[]> {
  const { suggestions } = await call<
    WithLanguage<{
      journeyTitle: string;
      legs: { city: string; country: string; startDate: string; endDate: string }[];
      visaTaxContext?: string;
      userPreference?: string;
    }>,
    { suggestions: StopSuggestion[] }
  >('suggestStops', {
    journeyTitle,
    legs,
    visaTaxContext,
    userPreference: userPreference?.trim() || undefined,
    language: activeLanguage(),
  });

  return suggestions;
}

// ─── City tips ────────────────────────────────────────────────────────────────

export async function getCityTips(city: string, country: string): Promise<string> {
  const language = activeLanguage();
  // English keeps the key it had before there was another language.
  const cacheKey = `city_tips_${city}_${country}${language === 'en' ? '' : `_${language}`}`.replace(/\s+/g, '_').toLowerCase();
  try {
    const cached = await AsyncStorage.getItem(cacheKey);
    if (cached) return cached;
  } catch {}

  const { tips, language: written = 'en' } = await call<WithLanguage<{ city: string; country: string }>, { tips: string; language?: string }>(
    'cityTips',
    { city, country, language },
  );

  // Kept for good, so not under another language than it is in.
  if (written === language) AsyncStorage.setItem(cacheKey, tips).catch(() => {});
  return tips;
}

// ─── Trip extraction from screenshots ────────────────────────────────────────

export interface ExtractedTrip {
  city: string;
  country: string;
  countryCode?: string; // ISO-2 if known
  startDate: string;    // YYYY-MM-DD
  endDate: string | null;
  confidence: number;   // 0..1
}

export async function extractTripsFromImage(
  imageBase64: string,
  mimeType = 'image/jpeg',
): Promise<ExtractedTrip[]> {
  const { trips } = await call<
    { imageBase64: string; mimeType: string },
    { trips: ExtractedTrip[] }
  >('extractTrips', { imageBase64, mimeType });

  return trips;
}

// ─── Receipts ────────────────────────────────────────────────────────────────

export interface ReceiptReading {
  /** The merchant or what was bought, as far as the picture says. */
  title: string | null;
  amount: number;
  currency: string | null;
  date: string | null;
  category: string;
  confidence: number;
}

/**
 * What a photographed receipt says: the total, its currency, the merchant
 * and the day, for the expense form to start from. Null when nothing
 * readable is on it; the form then opens empty with the picture attached.
 */
export async function readReceipt(imageBase64: string, mimeType = 'image/jpeg'): Promise<ReceiptReading | null> {
  const { receipt } = await call<{ imageBase64: string; mimeType: string }, { receipt: ReceiptReading | null }>('readReceipt', { imageBase64, mimeType });
  return receipt;
}

// ─── Visas ───────────────────────────────────────────────────────────────────

/**
 * What a visa document allows: country, dates, days and entries, for the visa
 * form to start from. Null when there is no visa on it. The server keeps
 * neither the file nor what it says.
 */
export async function readVisa(fileBase64: string, mimeType: string): Promise<VisaReading | null> {
  const { visa } = await call<{ fileBase64: string; mimeType: string }, { visa: VisaReading | null }>('readVisa', { fileBase64, mimeType });
  return visa;
}

// ─── Activities ──────────────────────────────────────────────────────────────

export interface ActivitySuggestion {
  title: string;
  category: ActivityCategory;
  place: string | null;
  /** One short sentence: why this, here. */
  why: string;
  price_hint: string | null;
}

/** Things to do in a city on these dates, skipping what is already planned. */
export async function suggestActivities(
  stop: { city: string; country: string; startDate: string; endDate: string },
  existing: string[],
  interests?: string,
): Promise<ActivitySuggestion[]> {
  const { suggestions } = await call<
    WithLanguage<{ city: string; country: string; startDate: string; endDate: string; existing: string[]; interests?: string }>,
    { suggestions: ActivitySuggestion[] }
  >('suggestActivities', {
    ...stop,
    existing: existing.slice(0, 50),
    interests: interests?.trim() || undefined,
    language: activeLanguage(),
  });
  return suggestions;
}

export interface ImportedActivity {
  title: string;
  category: ActivityCategory;
  place: string | null;
  address: string | null;
  /** The stop it belongs to, or null when none of the trip's stops fits. */
  stop_id: string | null;
  notes: string | null;
}

export interface LinkImport {
  source: ActivitySource;
  source_url: string;
  image_url: string | null;
  author: string | null;
  caption: string | null;
  /** What the page calls itself. Missing from servers before this. */
  title?: string | null;
  activities: ImportedActivity[];
}

/**
 * A TikTok, Instagram or YouTube post (or any page), read on the server:
 * its caption and cover picture, and the places in them, matched to the
 * trip's stops. The video itself is never fetched.
 */
export async function importActivityLink(
  url: string,
  stops: { id: string; city: string; country: string; start_date: string; end_date: string }[],
): Promise<LinkImport> {
  return call<WithLanguage<{ url: string; stops: typeof stops }>, LinkImport>('importActivityLink', { url, stops: stops.slice(0, 80), language: activeLanguage() });
}
