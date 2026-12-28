/**
 * Manual visa policy overrides.
 *
 * Most destinations are now served by the bulk dataset in
 * `./visa-data.json` (~199×199 passport-index matrix). Entries here are
 * for cases the dataset CAN'T express:
 *
 *   - Schengen Area aggregate (90/180 rolling window across all member states)
 *   - US Visa Waiver Program (citizenship-group ESTA override)
 *   - Ireland Common Travel Area (UK + EU citizens skip the rule entirely)
 *   - Rolling-window rules (AE 90/180, …), the dataset only stores
 *     per-stay numbers, so multi-window logic needs a manual entry
 *   - Rules the upstream matrix has not caught up with yet (Brazil's e-Visa
 *     for US, Canadian and Australian passports since April 2025)
 *
 * When in doubt, the dataset's per-citizenship number is probably more
 * accurate than a hand-curated default. Keep this file lean.
 *
 * Each rule should carry a `source` URL (Wikipedia "Visa policy of <country>"
 * is treated as canonical) and an optional `lastVerified` date. Otherwise the
 * dataset's refresh timestamp (`VISA_DATA_REFRESHED_AT`) is used.
 */

import type { DestinationPolicy, VisaRule } from './visaRules';

// ─── Country groups ────────────────────────────────────────────────────────

/** Schengen Area member states (29, incl. Croatia, Bulgaria, Romania). */
export const SCHENGEN_COUNTRIES = [
  'AT', 'BE', 'BG', 'HR', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE',
  'GR', 'HU', 'IS', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'NL',
  'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'CH',
] as const;

/** EU + EEA + Switzerland citizens, freedom of movement inside Schengen. */
export const EU_EEA_CH_CITIZENS = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR',
  'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL',
  'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
  'IS', 'LI', 'NO', 'CH',
] as const;

/**
 * Countries eligible for the US Visa Waiver Program (90 days ESTA).
 * Source: https://travel.state.gov/content/travel/en/us-visas/tourism-visit/visa-waiver-program.html
 */
export const US_VWP_CITIZENS = [
  // EU + EEA + Switzerland, except CY, BG and RO. Romania was admitted in
  // January 2025, but that was withdrawn in May, before it took effect.
  'AT', 'BE', 'HR', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR',
  'HU', 'IS', 'IE', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'NL',
  'NO', 'PL', 'PT', 'SK', 'SI', 'ES', 'SE', 'CH',
  // Plus
  'AD', 'AU', 'BN', 'CL', 'IL', 'JP', 'KR', 'MC', 'NZ', 'QA',
  'SM', 'SG', 'TW', 'GB',
] as const;

/** Emirates lists the days for every passport, the UAE ministries only who needs a visa. */
const UAE_VISA_SOURCE =
  'https://www.emirates.com/ae/english/before-you-fly/visa-passport-information/uae-visa-information/';

// ─── Reusable rule templates ───────────────────────────────────────────────

const ninetyDaysVisaFree = (label: string, source?: string): VisaRule => ({
  allowedDays: 90, windowDays: 0, ruleType: 'visa_free', label, source,
});

const visaRequired = (source?: string, label = 'Visa required'): VisaRule => ({
  allowedDays: 0, windowDays: 0, ruleType: 'visa_required',
  label, source,
});

/**
 * Up to six months per visit, no cap across visits. The UK and Canada count
 * each entry on its own; an officer may refuse someone who seems to be living
 * there on back-to-back visits, but there is no 180/365 rule to track.
 */
const sixMonthsPerVisit = (label: string, source: string): VisaRule => ({
  allowedDays: 180, windowDays: 0, ruleType: 'visa_free', label, source,
});

// ─── Destination policies ──────────────────────────────────────────────────

/**
 * Schengen as a single aggregated rule, the 90/180 limit applies across the
 * whole area, not per country. EU/EEA/CH citizens have freedom of movement.
 */
export const SCHENGEN_AREA_POLICY: DestinationPolicy = {
  default: {
    allowedDays: 90, windowDays: 180, ruleType: 'rolling_window',
    label: '90/180 rolling window',
    source: 'https://en.wikipedia.org/wiki/Visa_policy_of_the_Schengen_Area',
  },
  overrides: [
    { citizens: EU_EEA_CH_CITIZENS, rule: null }, // freedom of movement
  ],
};

export const DESTINATION_POLICIES: Record<string, DestinationPolicy> = {
  // ─── Americas ─────────────────────────────────────────────────────────────
  US: {
    default: visaRequired('https://en.wikipedia.org/wiki/Visa_policy_of_the_United_States'),
    overrides: [
      { citizens: US_VWP_CITIZENS, rule: {
        allowedDays: 90, windowDays: 0, ruleType: 'visa_free',
        label: '90 days (ESTA)',
        source: 'https://en.wikipedia.org/wiki/Visa_Waiver_Program',
      }},
    ],
  },
  CA: {
    // The border officer sets the length, six months unless stamped otherwise.
    default: sixMonthsPerVisit('Up to 6 months per visit',
      'https://en.wikipedia.org/wiki/Visa_policy_of_Canada'),
  },
  MX: {
    default: {
      allowedDays: 180, windowDays: 0, ruleType: 'visa_free',
      label: '180 days visa-free',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_Mexico',
    },
  },
  BR: {
    default: ninetyDaysVisaFree('90 days visa-free',
      'https://en.wikipedia.org/wiki/Visa_policy_of_Brazil'),
    overrides: [
      // Visa exemption ended on 10 April 2025; the dataset still lists 90 days.
      { citizens: ['US', 'CA', 'AU'], rule: visaRequired(
        'https://en.wikipedia.org/wiki/Visa_policy_of_Brazil', 'e-Visa required') },
    ],
  },
  AR: {
    default: ninetyDaysVisaFree('90 days visa-free',
      'https://en.wikipedia.org/wiki/Visa_policy_of_Argentina'),
  },
  CL: {
    default: ninetyDaysVisaFree('90 days visa-free',
      'https://en.wikipedia.org/wiki/Visa_policy_of_Chile'),
  },
  UY: {
    default: ninetyDaysVisaFree('90 days visa-free',
      'https://en.wikipedia.org/wiki/Visa_policy_of_Uruguay'),
  },
  PE: {
    // 183 days a year is the most the law allows. The EU agreement and the
    // usual entry stamp give 90 in 180, so that is what is counted.
    default: {
      allowedDays: 90, windowDays: 180, ruleType: 'rolling_window',
      label: '90/180 rolling window',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_Peru',
    },
  },
  EC: {
    default: ninetyDaysVisaFree('90 days visa-free',
      'https://en.wikipedia.org/wiki/Visa_policy_of_Ecuador'),
  },
  CO: {
    default: {
      allowedDays: 90, windowDays: 180, ruleType: 'rolling_window',
      label: '90/180 rolling window',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_Colombia',
    },
  },
  CR: {
    default: {
      allowedDays: 180, windowDays: 0, ruleType: 'visa_free',
      label: '180 days visa-free',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_Costa_Rica',
    },
  },
  PA: {
    default: {
      allowedDays: 180, windowDays: 0, ruleType: 'visa_free',
      label: '180 days visa-free',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_Panama',
    },
  },
  DO: {
    default: {
      allowedDays: 30, windowDays: 0, ruleType: 'visa_free',
      label: '30 days (tourist card)',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_the_Dominican_Republic',
    },
  },

  // ─── Europe (non-Schengen) ───────────────────────────────────────────────
  GB: {
    default: sixMonthsPerVisit('Up to 6 months per visit',
      'https://en.wikipedia.org/wiki/Visa_policy_of_the_United_Kingdom'),
    overrides: [
      { citizens: ['IE'], rule: null }, // CTA
    ],
  },
  IE: {
    default: ninetyDaysVisaFree('90 days visa-free',
      'https://en.wikipedia.org/wiki/Visa_policy_of_Ireland'),
    overrides: [
      { citizens: EU_EEA_CH_CITIZENS, rule: null }, // Common Travel Area + EU
      { citizens: ['GB'], rule: null }, // CTA
    ],
  },
  CY: {
    default: ninetyDaysVisaFree('90 days visa-free',
      'https://en.wikipedia.org/wiki/Visa_policy_of_Cyprus'),
    overrides: [
      { citizens: EU_EEA_CH_CITIZENS, rule: null }, // EU, but not Schengen
    ],
  },
  AL: {
    default: ninetyDaysVisaFree('90 days visa-free',
      'https://en.wikipedia.org/wiki/Visa_policy_of_Albania'),
  },
  RS: {
    default: ninetyDaysVisaFree('90 days visa-free',
      'https://en.wikipedia.org/wiki/Visa_policy_of_Serbia'),
  },
  ME: {
    default: ninetyDaysVisaFree('90 days visa-free',
      'https://en.wikipedia.org/wiki/Visa_policy_of_Montenegro'),
  },
  BA: {
    default: {
      allowedDays: 90, windowDays: 180, ruleType: 'rolling_window',
      label: '90/180 rolling window',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_Bosnia_and_Herzegovina',
    },
  },
  MK: {
    default: {
      allowedDays: 90, windowDays: 180, ruleType: 'rolling_window',
      label: '90/180 rolling window',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_North_Macedonia',
    },
  },
  XK: {
    default: ninetyDaysVisaFree('90 days visa-free',
      'https://en.wikipedia.org/wiki/Visa_policy_of_Kosovo'),
  },
  TR: {
    default: {
      allowedDays: 90, windowDays: 180, ruleType: 'rolling_window',
      label: '90/180 rolling window',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_Turkey',
    },
    overrides: [
      // The dataset lists 30 days, the Turkish foreign ministry 90 in 180.
      { citizens: ['LV'], rule: {
        allowedDays: 90, windowDays: 180, ruleType: 'rolling_window',
        label: '90/180 rolling window',
        source: 'https://www.mfa.gov.tr/visa-information-for-foreigners.en.mfa',
      }},
    ],
  },
  GE: {
    default: {
      allowedDays: 365, windowDays: 0, ruleType: 'visa_free',
      label: '365 days visa-free',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_Georgia',
    },
  },
  AM: {
    default: {
      allowedDays: 180, windowDays: 365, ruleType: 'rolling_window',
      label: '180 days per year',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_Armenia',
    },
  },
  UA: {
    default: {
      allowedDays: 90, windowDays: 180, ruleType: 'rolling_window',
      label: '90/180 rolling window',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_Ukraine',
    },
  },
  MD: {
    default: {
      allowedDays: 90, windowDays: 180, ruleType: 'rolling_window',
      label: '90/180 rolling window',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_Moldova',
    },
  },

  // ─── Asia ─────────────────────────────────────────────────────────────────
  TH: {
    default: {
      allowedDays: 60, windowDays: 0, ruleType: 'visa_free',
      label: '60 days visa-free',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_Thailand',
    },
  },
  JP: {
    default: ninetyDaysVisaFree('90 days visa-free',
      'https://en.wikipedia.org/wiki/Visa_policy_of_Japan'),
  },
  KR: {
    default: {
      allowedDays: 90, windowDays: 0, ruleType: 'visa_free',
      label: '90 days (K-ETA)',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_South_Korea',
    },
  },
  ID: {
    default: {
      allowedDays: 30, windowDays: 0, ruleType: 'visa_on_arrival',
      label: '30 days visa-on-arrival',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_Indonesia',
    },
  },
  MY: {
    default: ninetyDaysVisaFree('90 days visa-free',
      'https://en.wikipedia.org/wiki/Visa_policy_of_Malaysia'),
  },
  SG: {
    default: ninetyDaysVisaFree('90 days visa-free',
      'https://en.wikipedia.org/wiki/Visa_policy_of_Singapore'),
  },
  PH: {
    default: {
      allowedDays: 30, windowDays: 0, ruleType: 'visa_free',
      label: '30 days visa-free',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_the_Philippines',
    },
  },
  VN: {
    default: {
      allowedDays: 45, windowDays: 0, ruleType: 'visa_free',
      label: '45 days visa-free',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_Vietnam',
    },
  },
  TW: {
    default: ninetyDaysVisaFree('90 days visa-free',
      'https://en.wikipedia.org/wiki/Visa_policy_of_Taiwan'),
  },
  IN: {
    default: visaRequired('https://en.wikipedia.org/wiki/Visa_policy_of_India'),
  },

  // ─── Oceania ─────────────────────────────────────────────────────────────
  AU: {
    default: {
      allowedDays: 90, windowDays: 0, ruleType: 'visa_free',
      label: '90 days (ETA)',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_Australia',
    },
    overrides: [
      { citizens: ['NZ'], rule: null }, // Trans-Tasman Travel Arrangement
    ],
  },
  NZ: {
    default: {
      allowedDays: 90, windowDays: 0, ruleType: 'visa_free',
      label: '90 days (NZeTA)',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_New_Zealand',
    },
    overrides: [
      { citizens: ['AU'], rule: null }, // Trans-Tasman Travel Arrangement
    ],
  },

  // ─── Middle East ─────────────────────────────────────────────────────────
  AE: {
    // An assumption: 30 days are counted per entry, no current source
    // gives a total. Malaysia's consulate in Dubai says a new visa only comes
    // once the first 30 days are over, so an early return may not start at zero.
    fewerDaysPerStay: true,
    default: {
      allowedDays: 90, windowDays: 180, ruleType: 'rolling_window',
      label: '90/180 rolling window',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_the_United_Arab_Emirates',
    },
    overrides: [
      // Gulf citizens need neither a visa nor a permit nor a sponsor (u.ae).
      { citizens: ['BH', 'KW', 'OM', 'QA', 'SA'], rule: null },
      // The dataset is behind: it still lists the 30 days these passports used
      // to get, and an e-visa for EC, FJ and GY, which are exempt by now.
      { citizens: ['AU', 'CN', 'GB', 'JP', 'NZ', 'SG', 'US', 'EC', 'FJ', 'GY'], rule: {
        allowedDays: 90, windowDays: 180, ruleType: 'rolling_window',
        label: '90/180 rolling window',
        source: UAE_VISA_SOURCE, lastVerified: '2026-12-28',
      }},
      // Mexico has an agreement of its own: 180 days in total within six months,
      // so a second entry does not start at zero.
      { citizens: ['MX'], rule: {
        allowedDays: 180, windowDays: 180, ruleType: 'rolling_window',
        label: '180/180 rolling window',
        source: UAE_VISA_SOURCE, lastVerified: '2026-12-28',
      }},
    ],
  },
  IL: {
    default: ninetyDaysVisaFree('90 days visa-free',
      'https://en.wikipedia.org/wiki/Visa_policy_of_Israel'),
  },
  JO: {
    default: {
      allowedDays: 30, windowDays: 0, ruleType: 'visa_on_arrival',
      label: '30 days visa-on-arrival',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_Jordan',
    },
  },

  // ─── Africa ──────────────────────────────────────────────────────────────
  MA: {
    default: ninetyDaysVisaFree('90 days visa-free',
      'https://en.wikipedia.org/wiki/Visa_policy_of_Morocco'),
  },
  EG: {
    default: {
      allowedDays: 30, windowDays: 0, ruleType: 'visa_on_arrival',
      label: '30 days visa-on-arrival',
      source: 'https://en.wikipedia.org/wiki/Visa_policy_of_Egypt',
    },
  },
  ZA: {
    default: ninetyDaysVisaFree('90 days visa-free',
      'https://en.wikipedia.org/wiki/Visa_policy_of_South_Africa'),
    overrides: [
      { citizens: ['CY', 'PL', 'KR'], rule: {
        allowedDays: 30, windowDays: 0, ruleType: 'visa_free',
        label: '30 days visa-free',
        source: 'https://www.dha.gov.za/index.php/immigration-services/exempt-countries',
      }},
      // Home Affairs lists 90 days, the dataset only 30.
      { citizens: ['HU'], rule: ninetyDaysVisaFree('90 days visa-free',
        'https://www.dha.gov.za/index.php/immigration-services/exempt-countries') },
    ],
  },
};
