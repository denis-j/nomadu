import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, type KeyboardTypeOptions } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors } from '../constants/colors';
import { Typography } from '../constants/typography';
import { Dropdown } from './Dropdown';
import { FormField, FormSeparator } from './FormField';
import { currencyChoices, promptCurrency } from '../lib/currencies';
import { useTranslation } from '../contexts/LanguageContext';

/**
 * The rows the stay's sheets and the things-to-do form are built from,
 * inside a `FormCard`. Each row keeps a draft while it is being
 * typed in and hands the value over (`onCommit`) when the field is left,
 * or on every keystroke with `live`, for a form that saves with its own
 * checkmark. While a row has focus it ignores the value coming from
 * outside, so a save of the previous row never wipes what is being typed.
 */

// ─── Drafts ──────────────────────────────────────────────────────────────────

/** A field's own copy of the value: follows the outside value until the field is focused. */
function useDraft(value: string) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);
  return { draft, setDraft, focused };
}

// ─── Rows ────────────────────────────────────────────────────────────────────

/** A one-line text field, its label as the placeholder. Commits when left. */
export function TextRow({
  label,
  value,
  onCommit,
  live,
  keyboardType,
  autoCapitalize,
  last,
}: {
  label: string;
  value: string;
  onCommit: (v: string) => void;
  /** Commit every keystroke, for a form with its own button rather than autosave. */
  live?: boolean;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  last?: boolean;
}) {
  const { t } = useTranslation();
  const { draft, setDraft, focused } = useDraft(value);
  return (
    <>
      <FormField
        value={draft}
        onChangeText={(v) => { setDraft(v); if (live) onCommit(v); }}
        onFocus={() => { focused.current = true; }}
        onBlur={() => {
          focused.current = false;
          if (draft !== value) onCommit(draft);
        }}
        placeholder={label}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        returnKeyType="done"
        // Over a number pad the key is React Native's own, and English without this.
        inputAccessoryViewButtonLabel={t('common.done')}
      />
      {!last && <FormSeparator />}
    </>
  );
}

/** A paragraph field, what it is for as the placeholder. Commits when left. */
export function TextArea({
  value,
  onCommit,
  live,
  placeholder,
  last,
}: {
  value: string;
  onCommit: (v: string) => void;
  /** Commit every keystroke, for a form with its own button rather than autosave. */
  live?: boolean;
  placeholder: string;
  last?: boolean;
}) {
  const { draft, setDraft, focused } = useDraft(value);
  return (
    <>
      <FormField
        value={draft}
        onChangeText={(v) => { setDraft(v); if (live) onCommit(v); }}
        onFocus={() => { focused.current = true; }}
        onBlur={() => {
          focused.current = false;
          if (draft !== value) onCommit(draft);
        }}
        placeholder={placeholder}
        multiline
      />
      {!last && <FormSeparator />}
    </>
  );
}

/**
 * An amount and its currency in one row, because a price without a
 * currency is not stored. The amount is typed and commits when the field
 * is left; the currency is picked from a list and commits at once. An
 * amount typed with no currency chosen takes `suggested` (the stop's
 * country, or what the plan already uses), so nobody has to say "EUR"
 * for every price.
 */
export function MoneyRow({
  label,
  amount,
  currency,
  suggested,
  onCommit,
  live,
  last,
}: {
  label: string;
  amount: string;
  currency: string;
  /** The currency to assume when none was picked. */
  suggested?: string | null;
  onCommit: (amount: string, currency: string) => void;
  /** Commit every keystroke, for a form with its own button rather than autosave. */
  live?: boolean;
  last?: boolean;
}) {
  const { t } = useTranslation();
  const a = useDraft(amount);
  const c = useDraft(currency);
  const shown = c.draft || (a.draft.trim() ? suggested ?? '' : '');
  const effective = (code: string, amt: string) => code || (amt.trim() ? suggested ?? '' : '');
  const commit = () => {
    const code = effective(c.draft, a.draft);
    if (a.draft !== amount || code !== currency) onCommit(a.draft, code);
  };
  const pick = (code: string) => {
    c.setDraft(code);
    onCommit(a.draft, code);
  };
  const choices = [...currencyChoices(c.draft, suggested).map((code) => ({ id: code, label: code })), { id: 'other', label: t('comp.otherCurrency'), icon: 'ellipsis.circle' }];
  return (
    <>
      <FormField
        style={s.moneyInput}
        value={a.draft}
        onChangeText={(v) => { a.setDraft(v); if (live) onCommit(v, effective(c.draft, v)); }}
        onFocus={() => { a.focused.current = true; }}
        onBlur={() => { a.focused.current = false; commit(); }}
        placeholder={label}
        keyboardType="decimal-pad"
        returnKeyType="done"
        inputAccessoryViewButtonLabel={t('common.done')}
        trailing={
  <Dropdown
              title={t('comp.currency')}
              options={choices}
              value={shown || suggested || null}
              right
              onPick={(id) => (id === 'other' ? promptCurrency(pick) : pick(id))}
            >
              <View style={s.currencyPick}>
                <Text style={[s.currencyText, !shown && s.currencyEmpty]}>{shown || suggested || 'EUR'}</Text>
                <Ionicons name="chevron-down" size={12} color={Colors.textTertiary} />
              </View>
            </Dropdown>
        }
      />
      {!last && <FormSeparator />}
    </>
  );
}

// ─── Parsing what the fields hold ────────────────────────────────────────────

export { amountText, parseAmount } from '../lib/amounts';

/** A link as typed: "airbnb.com/rooms/1" gets the https:// people leave out. Anything else is handed on, so the model can refuse it. */
export function parseLink(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  return /^(?:[^\s/.:@]+\.)+[a-z]{2,}(?:[/?#:]\S*)?$/i.test(t) ? `https://${t}` : t;
}

const s = StyleSheet.create({
  moneyInput: { fontVariant: ['tabular-nums'] },
  currencyPick: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingVertical: 4 },
  currencyText: { ...Typography.titleSmall, fontWeight: '500', color: Colors.textSecondary, fontVariant: ['tabular-nums'] },
  currencyEmpty: { color: Colors.textTertiary },
});
