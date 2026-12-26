import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Localization from 'expo-localization';
import { SUPPORTED_LANGUAGES, type Language } from './translations';

export const LANGUAGE_STORAGE_KEY = '@app_language';

const supported = (code: string | null | undefined): code is Language =>
  (SUPPORTED_LANGUAGES as readonly string[]).includes(code ?? '');

/** The device language if we support it, otherwise English. */
export function deviceLanguage(): Language {
  const code = Localization.getLocales()[0]?.languageCode?.toLowerCase();
  return supported(code) ? code : 'en';
}

/** The language picked in Settings, or null when the app follows the device. */
export async function pickedLanguage(): Promise<Language | null> {
  const stored = await AsyncStorage.getItem(LANGUAGE_STORAGE_KEY);
  return supported(stored) ? stored : null;
}

/**
 * The app's language for code that may run without the app: the background
 * location task fires notifications when no LanguageProvider has told
 * lib/i18n/locale.ts anything yet.
 */
export async function storedLanguage(): Promise<Language> {
  return (await pickedLanguage().catch(() => null)) ?? deviceLanguage();
}
