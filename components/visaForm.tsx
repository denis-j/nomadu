import { useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Calendar, type CalendarProps, type DateData } from './Calendar';
import * as Haptics from 'expo-haptics';
import { Dropdown, MenuMark, type DropdownOption } from './Dropdown';
import { Flag } from './Flag';
import { FormCard, FormField, FormSeparator } from './FormField';
import { GlassPill } from './GlassPill';
import { Colors } from '../constants/colors';
import { Typography } from '../constants/typography';
import { NO_EXPIRY, hasNoExpiry, type EntriesAllowed } from '../lib/userVisas';
import { formatDay } from '../lib/days';
import { useTranslation } from '../contexts/LanguageContext';

type TFunc = (key: string, params?: Record<string, string | number>) => string;

/**
 * The pieces the visa form is built from.
 *
 * They live here because two screens need them: the three-step add flow in
 * `visa-new/`, which asks one question at a time, and `visa-edit.tsx`, which
 * puts everything on one screen because when you are correcting a single field
 * you do not want to walk through a wizard to reach it.
 */

// ─── Date helpers ───────────────────────────────────────────────────────────

export const todayStr = (): string => toYmd(new Date());

export const toYmd = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const addMonths = (ymd: string, months: number): string => {
  const [y, m, d] = ymd.split('-').map(Number);
  return toYmd(new Date(y, m - 1 + months, d));
};

/** "Sep 6, 2026". The raw YYYY-MM-DD was accurate and unreadable. */
const formatHuman = formatDay;

// ─── Stay rules, in sentences ───────────────────────────────────────────────

/**
 * What a visa lets you do, as one of three shapes.
 *
 * The add flow never says "rolling window" or "per stay" to anyone. Those are
 * the words the database uses. A person reads what is printed on their visa
 * and picks the sentence that matches it.
 */
export type StayChoice =
  | { kind: 'none' }
  | { kind: 'per_stay'; days: number }
  | { kind: 'rolling'; days: number; window: number };

export function describeStay(choice: StayChoice, t: TFunc): string {
  if (choice.kind === 'none') return t('visaForm.noDayLimit');
  if (choice.kind === 'per_stay') return t('visaForm.daysEachEntry', { days: choice.days });
  return t('visaForm.daysInWindow', { days: choice.days, window: choice.window });
}

export function stayEquals(a: StayChoice, b: StayChoice): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'per_stay' && b.kind === 'per_stay') return a.days === b.days;
  if (a.kind === 'rolling' && b.kind === 'rolling') {
    return a.days === b.days && a.window === b.window;
  }
  return true;
}

// ─── Building blocks ────────────────────────────────────────────────────────

/**
 * A tappable row in a single-choice list. Checkmark on the selected one.
 * A person or a stop leads with its face or flag (`leading`).
 */
export function ChoiceRow({
  title,
  subtitle,
  leading,
  selected,
  onPress,
  last,
}: {
  title: string;
  subtitle?: string;
  leading?: ReactNode;
  selected: boolean;
  onPress: () => void;
  last?: boolean;
}) {
  return (
    <>
      <Pressable
        onPress={() => {
          Haptics.selectionAsync();
          onPress();
        }}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
        style={({ pressed }) => [s.choiceRow, pressed && { opacity: 0.55 }]}
      >
        {leading}
        <View style={s.choiceText}>
          <Text style={s.choiceTitle}>{title}</Text>
          {subtitle ? <Text style={s.choiceSub}>{subtitle}</Text> : null}
        </View>
        {/* Always rendered, only faded. The icon glyph is a couple of points
            taller than the 16pt label, so mounting it on selection nudged the
            whole row. Its state is on the Pressable for VoiceOver. */}
        <Ionicons
          name="checkmark"
          size={20}
          color={Colors.text}
          style={selected ? undefined : s.checkHidden}
          importantForAccessibility="no"
          accessibilityElementsHidden
        />
      </Pressable>
      {!last && <FormSeparator />}
    </>
  );
}

/**
 * A setting that is on or off, inside a Card: the same row as ChoiceRow
 * (title, grey line, separator), with a switch where the checkmark is.
 */
export function SwitchRow({
  title,
  subtitle,
  value,
  onChange,
  disabled,
  last,
}: {
  title: string;
  subtitle?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  last?: boolean;
}) {
  return (
    <>
      <View style={[s.choiceRow, s.switchRow]}>
        <View style={s.choiceText}>
          <Text style={[s.choiceTitle, disabled && s.titleDisabled]}>{title}</Text>
          {subtitle ? <Text style={s.choiceSub}>{subtitle}</Text> : null}
        </View>
        <Switch
          value={value}
          disabled={disabled}
          accessibilityLabel={title}
          onValueChange={(v) => {
            Haptics.selectionAsync();
            onChange(v);
          }}
        />
      </View>
      {!last && <FormSeparator />}
    </>
  );
}

export const Card = FormCard;

/** The one day that is chosen, as the calendar marks it. */
export const dayMark = (day: string) => ({ markedDates: { [day]: { selected: true, selectedColor: Colors.text } } });

/**
 * A date inside a Card: the row says which, a tap opens the calendar under it.
 * Without `onToggle` it only says it, for one that follows from something else.
 */
export function DateRow({ label, value, open, onToggle, calendar, last }: {
  label: string;
  value: string;
  open?: boolean;
  onToggle?: () => void;
  calendar?: CalendarProps;
  last?: boolean;
}) {
  return (
    <>
      <Pressable
        style={s.inputRowSplit}
        onPress={() => { Haptics.selectionAsync(); onToggle?.(); }}
        disabled={!onToggle}
        accessibilityRole={onToggle ? 'button' : 'text'}
        accessibilityState={onToggle && { expanded: !!open }}
      >
        <Text style={s.inputRowLabel}>{label}</Text>
        <View style={s.disclosureRight}>
          <Text style={[s.dateValue, !onToggle && s.dateFixed]}>{value}</Text>
          {onToggle && <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={14} color={Colors.textTertiary} />}
        </View>
      </Pressable>
      {open && (
        <>
          <FormSeparator />
          <View style={s.calendarInline}>
            <Calendar {...calendar} />
          </View>
        </>
      )}
      {!last && <FormSeparator />}
    </>
  );
}

/**
 * One out of a short list inside a Card (the stop, the person, how long): the
 * row says which, a tap opens the system's menu. Where the choices need a
 * sentence each, or several can be picked, they stand below each other as
 * `ChoiceRow`s instead.
 */
export function PickRow({ label, value, leading, options, selected, onPick, last }: {
  label: string;
  /** What is chosen; without one the row asks for it. */
  value?: string | null;
  /** The flag or the face that goes with it. */
  leading?: ReactNode;
  options: DropdownOption[];
  selected?: string | null;
  onPick: (id: string) => void;
  last?: boolean;
}) {
  const { t } = useTranslation();
  const shown = value ?? t('visaForm.choose');
  return (
    <>
      <Dropdown right options={options} value={selected} onPick={onPick} style={s.pickRow}>
        <View style={s.inputRowSplit} accessible accessibilityRole="button" accessibilityLabel={`${label}, ${shown}`}>
          <Text style={s.inputRowLabel}>{label}</Text>
          <View style={s.disclosureRight}>
            {value ? leading : null}
            <Text style={[s.dateValue, s.pickValue, !value && s.disclosurePlaceholder]} numberOfLines={1}>{shown}</Text>
            <MenuMark />
          </View>
        </View>
      </Dropdown>
      {!last && <FormSeparator />}
    </>
  );
}

/** A row whose answer is chosen on a page of its own, because the list is long: a country, a city. */
export function PageRow({ label, value, leading, onPress, last }: {
  label: string;
  /** What is chosen; without one the row asks for it. */
  value?: string | null;
  leading?: ReactNode;
  onPress: () => void;
  last?: boolean;
}) {
  const { t } = useTranslation();
  const shown = value ?? t('visaForm.choose');
  return (
    <>
      <Pressable style={s.inputRowSplit} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}, ${shown}`}>
        <Text style={s.inputRowLabel}>{label}</Text>
        <View style={s.disclosureRight}>
          {value ? leading : null}
          <Text style={[value ? s.disclosureValue : s.disclosurePlaceholder, s.pickValue]} numberOfLines={1}>{shown}</Text>
          <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
        </View>
      </Pressable>
      {!last && <FormSeparator />}
    </>
  );
}

export function SectionLabel({ children }: { children: string }) {
  return <Text style={s.sectionTitle}>{children}</Text>;
}

export function Hint({ children }: { children: string }) {
  return <Text style={s.hint}>{children}</Text>;
}

/** Country row plus the visa-type field and its tap-to-fill chips. */
export function IdentityFields({
  country,
  onPickCountry,
  label,
  setLabel,
}: {
  country: { name: string; code: string } | null;
  onPickCountry: () => void;
  label: string;
  setLabel: (v: string) => void;
}) {
  const { t, countryName } = useTranslation();
  const labelRef = useRef<TextInput>(null);
  return (
    <>
      <FormCard>
        <PageRow
          label={t('visaForm.country')}
          value={country && countryName(country.name)}
          leading={country && <Flag code={country.code} size={18} />}
          onPress={onPickCountry}
        />
        <FormField
          ref={labelRef}
          placeholder={t('visaForm.visaTypePlaceholder')}
          value={label}
          onChangeText={setLabel}
          returnKeyType="done"
        />
      </FormCard>

    </>
  );
}

/**
 * "How long can you stay?", answered in sentences.
 *
 * Replaces what used to be three pills, a row of preset chips and two number
 * fields. Each row is a complete answer, picking one is a single tap, and the
 * words "rolling window" and "per stay" never reach the screen.
 *
 * When a `suggestion` is passed it goes on top under its own heading: that is
 * the rule the app already knows for this passport in this country, which for
 * most visa-free and visa-on-arrival cases is the whole answer.
 */
export function StayPicker({
  suggestion,
  countryName,
  value,
  onChange,
}: {
  suggestion?: { choice: StayChoice; note: string } | null;
  countryName?: string;
  value: StayChoice | null;
  onChange: (choice: StayChoice | null) => void;
}) {
  const { t } = useTranslation();
  const PRESETS: StayChoice[] = [
    { kind: 'per_stay', days: 30 },
    { kind: 'per_stay', days: 60 },
    { kind: 'per_stay', days: 90 },
    { kind: 'per_stay', days: 180 },
    { kind: 'rolling', days: 90, window: 180 },
    { kind: 'none' },
  ];

  const isPreset = (c: StayChoice | null) =>
    !!c && (PRESETS.some((p) => stayEquals(p, c)) ||
      (!!suggestion && stayEquals(suggestion.choice, c)));

  // An existing visa can hold any number, so open the custom card on a value
  // that no row can represent.
  const [customOpen, setCustomOpen] = useState(!!value && !isPreset(value));
  const [customDays, setCustomDays] = useState(
    value && value.kind !== 'none' ? String(value.days) : '',
  );
  const [customPeriodic, setCustomPeriodic] = useState(value?.kind === 'rolling');
  const [customWindow, setCustomWindow] = useState(
    value?.kind === 'rolling' ? String(value.window) : '',
  );

  const pick = (next: StayChoice) => {
    setCustomOpen(false);
    onChange(next);
  };

  const pushCustom = (days: string, periodic: boolean, window: string) => {
    const d = Number(days);
    if (!d) return onChange(null);
    if (!periodic) return onChange({ kind: 'per_stay', days: d });
    const w = Number(window);
    onChange(w ? { kind: 'rolling', days: d, window: w } : null);
  };

  const alternatives = PRESETS.filter(
    (p) => !suggestion || !stayEquals(p, suggestion.choice),
  );

  return (
    <>
      {suggestion && (
        <>
          <SectionLabel>{t('visaForm.usuallyFor', { country: countryName ?? t('visaForm.thisCountry') })}</SectionLabel>
          <Card>
            <ChoiceRow
              title={describeStay(suggestion.choice, t)}
              subtitle={suggestion.note}
              selected={!customOpen && !!value && stayEquals(value, suggestion.choice)}
              onPress={() => pick(suggestion.choice)}
              last
            />
          </Card>
          <Text style={s.caption}>
            {t('visaForm.passportNormally')}
          </Text>
        </>
      )}

      <SectionLabel>{suggestion ? t('visaForm.or') : t('visaForm.whatAllows')}</SectionLabel>
      <Card>
        {alternatives.map((alt) => (
          <ChoiceRow
            key={`${alt.kind}-${alt.kind === 'none' ? 0 : alt.days}-${alt.kind === 'rolling' ? alt.window : 0}`}
            title={describeStay(alt, t)}
            selected={!customOpen && !!value && stayEquals(value, alt)}
            onPress={() => pick(alt)}
          />
        ))}
        <ChoiceRow
          title={t('visaForm.somethingElse')}
          selected={customOpen}
          onPress={() => {
            setCustomOpen(true);
            pushCustom(customDays, customPeriodic, customWindow);
          }}
          last
        />
      </Card>

      {customOpen && (
        <Card>
          <FormField
            value={customDays}
            onChangeText={(v) => {
              setCustomDays(v);
              pushCustom(v, customPeriodic, customWindow);
            }}
            keyboardType="number-pad"
            // The pad has no return key; without this there is no button to close it.
            inputAccessoryViewButtonLabel={t('common.done')}
            placeholder={t('visaForm.daysLabel')}
          />
          <View style={s.customPills}>
            <GlassPill
              active={!customPeriodic}
              onPress={() => {
                Haptics.selectionAsync();
                setCustomPeriodic(false);
                pushCustom(customDays, false, customWindow);
              }}
            >
              <Text style={[s.pillLabel, !customPeriodic && s.pillLabelActive]}>{t('visaForm.eachEntry')}</Text>
            </GlassPill>
            <GlassPill
              active={customPeriodic}
              onPress={() => {
                Haptics.selectionAsync();
                setCustomPeriodic(true);
                pushCustom(customDays, true, customWindow);
              }}
            >
              <Text style={[s.pillLabel, customPeriodic && s.pillLabelActive]}>{t('visaForm.inPeriod')}</Text>
            </GlassPill>
          </View>
          {customPeriodic && (
            <FormField
              value={customWindow}
              onChangeText={(v) => {
                setCustomWindow(v);
                pushCustom(customDays, true, v);
              }}
              keyboardType="number-pad"
              inputAccessoryViewButtonLabel={t('common.done')}
              placeholder={t('visaForm.windowPlaceholder')}
            />
          )}
        </Card>
      )}
    </>
  );
}

/** How the stay rule reads in the summary row, in plain words. */
export function describeStaySummary(stay: StayChoice, t: TFunc): string {
  if (stay.kind === 'per_stay') return t('visaForm.stayUpToEntry', { days: stay.days });
  if (stay.kind === 'rolling') return t('visaForm.stayUpToWindow', { days: stay.days, window: stay.window });
  return t('visaForm.noDayLimit');
}

/** The badge: the date the document runs out, which is the fact people want. */
export function expiryBadge(validTo: string, t: TFunc): string {
  return hasNoExpiry(validTo) ? t('visaForm.noExpiry') : t('visaForm.until', { date: formatHuman(validTo) });
}

const VALIDITY_MONTHS = { 3: 'months3', 6: 'months6', 12: 'year1', 24: 'years2' } as const;

/**
 * From when a visa is valid, for how long, and so until when: three rows.
 *
 * People describe a visa by its length ("a one-year DTV"), so the length is
 * the choice and the last day is what falls out. Where a last day is printed
 * on it, that row is set instead.
 */
export function ValidityPicker({
  validFrom,
  validTo,
  setValidFrom,
  setValidTo,
}: {
  validFrom: string;
  validTo: string;
  setValidFrom: (v: string) => void;
  setValidTo: (v: string) => void;
}) {
  const { t } = useTranslation();
  const noExpiry = hasNoExpiry(validTo);
  const months = Object.keys(VALIDITY_MONTHS).map(Number).find((m) => validTo === addMonths(validFrom, m));
  const length = noExpiry ? 'none' : months ? String(months) : 'date';
  const [picking, setPicking] = useState<'from' | 'to' | null>(null);
  const toggle = (which: 'from' | 'to') => () => setPicking((open) => (open === which ? null : which));

  const lengths: DropdownOption[] = [
    ...Object.entries(VALIDITY_MONTHS).map(([id, key]) => ({ id, label: t(`visaForm.${key}`) })),
    { id: 'none', label: t('visaForm.noExpiryDate') },
    { id: 'date', label: t('visaForm.untilSpecific') },
  ];
  const pickLength = (id: string) => {
    setPicking(id === 'date' ? 'to' : null);
    if (id === 'none') setValidTo(NO_EXPIRY);
    else if (id !== 'date') setValidTo(addMonths(validFrom, Number(id)));
    else if (noExpiry) setValidTo(addMonths(validFrom, 12));
  };
  const pickFrom = ({ dateString }: DateData) => {
    Haptics.selectionAsync();
    setValidFrom(dateString);
    // A year stays a year; a last day that was set stays that day.
    if (months) setValidTo(addMonths(dateString, months));
    else if (dateString > validTo) setValidTo(dateString);
    setPicking(null);
  };
  const pickTo = ({ dateString }: DateData) => {
    Haptics.selectionAsync();
    setValidTo(dateString);
    setPicking(null);
  };

  return (
    <>
      <SectionLabel>{t('visaForm.validity')}</SectionLabel>
      <Card>
        <DateRow
          label={t('visaForm.issuedOn')}
          value={formatHuman(validFrom)}
          open={picking === 'from'}
          onToggle={toggle('from')}
          calendar={{ current: validFrom, onDayPress: pickFrom, ...dayMark(validFrom) }}
        />
        <PickRow
          label={t('visaForm.validFor')}
          value={lengths.find((l) => l.id === length)?.label}
          options={lengths}
          selected={length}
          onPick={pickLength}
          last={noExpiry}
        />
        {!noExpiry && (
          <DateRow
            label={t('visaForm.validTo')}
            value={formatHuman(validTo)}
            open={picking === 'to'}
            onToggle={toggle('to')}
            calendar={{ current: validTo, minDate: validFrom, onDayPress: pickTo, ...dayMark(validTo) }}
            last
          />
        )}
      </Card>
    </>
  );
}

export function EntriesFields({
  entries,
  setEntries,
}: {
  entries: EntriesAllowed;
  setEntries: (v: EntriesAllowed) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <View style={s.pillRow}>
        {(['multiple', 'single'] as EntriesAllowed[]).map((e) => {
          const active = entries === e;
          return (
            <GlassPill
              key={e}
              active={active}
              onPress={() => {
                Haptics.selectionAsync();
                setEntries(e);
              }}
            >
              <Text style={[s.pillLabel, active && s.pillLabelActive]}>
                {e === 'multiple' ? t('visaForm.multiple') : t('visaForm.single')}
              </Text>
            </GlassPill>
          );
        })}
      </View>
      <Hint>{entries === 'multiple' ? t('visaForm.entryHintMultiple') : t('visaForm.entryHintSingle')}</Hint>
    </>
  );
}

export function NotesField({ notes, setNotes }: { notes: string; setNotes: (v: string) => void }) {
  const { t } = useTranslation();
  const notesRef = useRef<TextInput>(null);
  return (
    <FormCard>
      <FormField
        ref={notesRef}
        placeholder={t('visaForm.optionalNotes')}
        value={notes}
        onChangeText={setNotes}
        multiline
      />
    </FormCard>
  );
}

export const visaFormStyles = StyleSheet.create({
  content: {
    padding: 20,
    gap: 14,
    // Room for the floating tab bar, which overlays the bottom of the sheet
    // and would otherwise sit on top of the primary button.
    paddingBottom: 110,
  },
});

const s = StyleSheet.create({
  sectionTitle: { ...Typography.sectionLabel, marginTop: 6 },
  hint: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    paddingHorizontal: 4,
    marginTop: -4,
  },

  inputRowSplit: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 16,
    gap: 12,
  },
  inputRowLabel: { ...Typography.titleSmall, fontWeight: '500' },

  dateValue: { ...Typography.titleSmall, fontWeight: '500', fontVariant: ['tabular-nums'] },
  dateFixed: { color: Colors.textSecondary },
  pickRow: { alignSelf: 'stretch' },
  pickValue: { flexShrink: 1 },
  calendarInline: { marginHorizontal: -12, paddingVertical: 4 },

  caption: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    paddingHorizontal: 4,
    marginTop: -4,
  },
  customPills: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 14 },

  choiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 15,
    // Pins the height so no glyph metric can move the row. Rows with a
    // subtitle grow past it on their own.
    minHeight: 52,
  },
  checkHidden: { opacity: 0 },
  // The switch is taller than the checkmark; less padding keeps the row height.
  switchRow: { paddingVertical: 10 },
  titleDisabled: { color: Colors.textTertiary },
  choiceText: { flex: 1, gap: 2 },
  choiceTitle: { ...Typography.titleSmall, fontWeight: '500' },
  choiceSub: { ...Typography.bodySmall, color: Colors.textSecondary },

  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pillLabel: { ...Typography.label, fontWeight: '600' },
  pillLabelActive: { color: Colors.white },

  disclosureRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    justifyContent: 'flex-end',
  },
  disclosureValue: { ...Typography.titleSmall, fontWeight: '500' },
  disclosurePlaceholder: { ...Typography.titleSmall, fontWeight: '400', color: Colors.textTertiary },
});
