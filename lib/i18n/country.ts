import { getCountryCode } from '../../utils/geography';
import countryNamesDe from '../../constants/countryNames.de.json';
import { translateIn } from './translate';
import type { Language } from './translations';

/**
 * Localise an English country name (as stored in the data) to the active
 * language.
 *
 * The German names are bundled (`constants/countryNames.de.json`, keyed by
 * lowercase ISO code) so this works regardless of whether the runtime's
 * `Intl.DisplayNames` is available — Hermes on iOS often ships without it.
 * `Intl` is only a last-resort fallback for languages we have no table for.
 */
const DE = countryNamesDe as Record<string, string>;

const intlCache: Record<string, Intl.DisplayNames | null> = {};
function displayNamesFor(language: string): Intl.DisplayNames | null {
  if (!(language in intlCache)) {
    try {
      intlCache[language] = new Intl.DisplayNames([language], { type: 'region' });
    } catch {
      intlCache[language] = null;
    }
  }
  return intlCache[language];
}

export function localizedCountryName(name: string | null | undefined, language: string): string {
  if (!name) return name ?? '';
  if (language === 'en') return name;

  // Counted like a country (lib/visaCalculations.ts), but it is not one.
  if (name === 'Schengen Area') return translateIn(language as Language, 'visa.schengen');
  const code = getCountryCode(name);
  // XX is the answer for a name we do not know: the name itself says more.
  if (!code || code === 'XX') return name;
  const key = code.toLowerCase();

  if (language === 'de' && DE[key]) return DE[key];

  const dn = displayNamesFor(language);
  if (dn) {
    try {
      return dn.of(code.toUpperCase()) ?? name;
    } catch {
      return name;
    }
  }
  return name;
}

/** Countries German puts an article in front of, as they read after "in"; the Maldives and such take "auf". */
const DE_IN: Record<string, string> = {
  US: 'in den USA', NL: 'in den Niederlanden', AE: 'in den Emiraten',
  PH: 'auf den Philippinen', MV: 'auf den Malediven', SC: 'auf den Seychellen', BS: 'auf den Bahamas',
  KM: 'auf den Komoren', FO: 'auf den Färöern', MT: 'auf Malta', CY: 'auf Zypern', CU: 'auf Kuba',
  MU: 'auf Mauritius', JM: 'auf Jamaika',
  CH: 'in der Schweiz', TR: 'in der Türkei', SK: 'in der Slowakei', UA: 'in der Ukraine', MN: 'in der Mongolei',
  DO: 'in der Dominikanischen Republik', CF: 'in der Zentralafrikanischen Republik', VA: 'in der Vatikanstadt',
  GB: 'im Vereinigten Königreich', LB: 'im Libanon', IR: 'im Iran', IQ: 'im Irak', SD: 'im Sudan', OM: 'im Oman',
};
const EN_THE = new Set(['US', 'NL', 'AE', 'PH', 'MV', 'SC', 'BS', 'KM', 'FO', 'DO', 'CF', 'GB']);

/** "in Japan", "in den USA", "in the Netherlands": a country as the place something happened in. */
export function inCountry(name: string, language: string): string {
  const code = getCountryCode(name)?.toUpperCase() ?? '';
  if (language === 'de' && DE_IN[code]) return DE_IN[code];
  if (language === 'en' && EN_THE.has(code)) return `in the ${name.replace(/^the /i, '')}`;
  return `in ${localizedCountryName(name, language)}`;
}
