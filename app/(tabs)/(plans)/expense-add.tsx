import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { FormScrollView } from '../../../components/FormScrollView';
import { Calendar, type DateData } from '../../../components/Calendar';
import * as Haptics from 'expo-haptics';
import { MoneyRow, TextArea, TextRow, amountText, parseAmount } from '../../../components/accommodationForm';
import { Face } from '../../../components/expenses/Face';
import { MissingRoute } from '../../../components/MissingRoute';
import { PillRow } from '../../../components/PillRow';
import { StopPick } from '../../../components/StopPick';
import { Card, ChoiceRow, Hint, SectionLabel, visaFormStyles } from '../../../components/visaForm';
import { Colors } from '../../../constants/colors';
import { Typography } from '../../../constants/typography';
import { useTravellerPeople } from '../../../hooks/useExpenses';
import { readReceipt } from '../../../lib/ai';
import { currencyForCountry } from '../../../lib/currencies';
import { getJourneyWithLegs, travellerLabel, type JourneyDocument, type JourneyLeg, type JourneyTraveller } from '../../../lib/database';
import { formatDay, toYmd } from '../../../lib/days';
import { addExpense, getExpense, getExpensesForJourney, updateExpense, type LocalExpense } from '../../../lib/expenses';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_ICONS,
  betweenPeople,
  equalShares,
  formatAmount,
  guessCategory,
  isEqualSplit,
  keptShares,
  pickedStop,
  stopIdForDate,
  type ExpenseCategory,
} from '../../../lib/expenseModel';
import { stayExpenseId } from '../../../lib/paidStays';
import { consumePendingReceipt, fileReceipt, receiptImageUri, removeReceipt, type PickedReceipt, pickReceipt } from '../../../lib/receipts';
import { showToast } from '../../../lib/toast';
import { track } from '../../../lib/analytics';
import { useTranslation } from '../../../contexts/LanguageContext';
import { useChanged, useDiscardGuard } from '../../../hooks/useDiscardGuard';
import { HeaderAction } from '../../../components/HeaderAction';
import { travellerName } from '../../../lib/i18n/translate';
import { errorText } from '../../../lib/i18n/errorText';

type Params = {
  journeyId: string;
  journeySyncId: string;
  /** An existing expense: the same form, filled in, and "Edit" on top. */
  id?: string;
  /** Words typed on the page that held no number: the title to start from. */
  title?: string;
  /** '1' when a receipt was photographed on the page and waits in lib/receipts. */
  receipt?: string;
  /** A paid stay taken over from the page: its stop's sync id, with `title`, `amount` and `currency` to start from. */
  stay?: string;
  /** A plain number: "1040.5". */
  amount?: string;
  currency?: string;
};

/** What a new expense starts with. */
interface Start {
  title: string;
  amount: number | null;
  currency: string;
  /** The stop of the stay it is for. */
  stay: string | null;
}

const CALENDAR_THEME = {
  calendarBackground: 'transparent',
  todayTextColor: Colors.text,
  arrowColor: Colors.text,
  textDayFontSize: 15,
  textMonthFontSize: 16,
  textMonthFontWeight: '600' as const,
  textDayHeaderFontSize: 12,
  textDayHeaderFontWeight: '600' as const,
};

/**
 * An expense, as a form like the others: amount and name, the day and the
 * stop, the kind, who paid and who shares (not for somebody alone), the
 * receipt, notes. Saved with the checkmark. A receipt photographed first is
 * read, and what it says is filled in.
 */
export default function ExpenseAddSheet() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<Params>();
  const journeyId = Number(params.journeyId);
  const [legs, setLegs] = useState<JourneyLeg[] | null>(null);
  const [existing, setExisting] = useState<LocalExpense | null | undefined>(params.id ? undefined : null);
  const [lastCurrency, setLastCurrency] = useState<string | null | undefined>(undefined);
  const people = useTravellerPeople(journeyId);

  useEffect(() => {
    if (journeyId) getJourneyWithLegs(journeyId).then((j) => setLegs(j?.legs ?? []));
  }, [journeyId]);
  useEffect(() => {
    if (params.id) getExpense(params.id).then((e) => setExisting(e && !e.deleted ? e : null));
  }, [params.id]);
  useEffect(() => {
    if (params.journeySyncId) getExpensesForJourney(params.journeySyncId).then((list) => setLastCurrency(list[0]?.currency ?? null));
  }, [params.journeySyncId]);

  if (!params.journeySyncId || !journeyId) return <MissingRoute title={t('expenses.expense')} message={t('documents.tripGone')} />;
  if (params.id && existing === null) return <MissingRoute title={t('expenses.expense')} message={t('expenses.expenseGone')} />;
  if (existing === undefined || legs === null || lastCurrency === undefined || !people.loaded) {
    return <Stack.Screen options={{ title: params.id ? t('expenses.editExpense') : t('expenses.addExpense') }} />;
  }
  return (
    <Form
      key={existing?.id ?? 'new'}
      journeyId={journeyId}
      journeySyncId={params.journeySyncId}
      legs={legs}
      existing={existing}
      start={{ title: params.title ?? '', amount: Number(params.amount) || null, currency: params.currency ?? '', stay: params.stay ?? null }}
      pendingReceipt={params.receipt === '1'}
      lastCurrency={lastCurrency}
      people={people}
    />
  );
}

function Form({
  journeyId,
  journeySyncId,
  legs,
  existing,
  start,
  pendingReceipt,
  lastCurrency,
  people,
}: {
  journeyId: number;
  journeySyncId: string;
  legs: JourneyLeg[];
  existing: LocalExpense | null;
  start: Start;
  pendingReceipt: boolean;
  lastCurrency: string | null;
  people: ReturnType<typeof useTravellerPeople>;
}) {
  const { t } = useTranslation();
  const { travellers, documents, uid, owner, meId, travellerIds, nameOf, people: faces } = people;
  const today = toYmd(new Date());
  const stops = useMemo(() => legs.map((l) => ({ id: l.sync_id, start_date: l.start_date, end_date: l.end_date })), [legs]);
  const here = legs.find((l) => l.start_date <= today && today <= l.end_date) ?? legs[0];
  const suggested = existing?.currency ?? lastCurrency ?? currencyForCountry(here?.country_code) ?? 'EUR';

  const [picked, setPicked] = useState<PickedReceipt | null>(() => (pendingReceipt ? consumePendingReceipt() : null));
  const [amount, setAmount] = useState(amountText(existing?.amount ?? start.amount));
  const [currency, setCurrency] = useState(existing?.currency ?? start.currency);
  const [title, setTitle] = useState(existing?.title ?? start.title);
  // Who books a stay on a friend's trip is seldom the one who takes it over here: asked, not guessed.
  const askPayer = !existing && !!start.stay && !!owner && betweenPeople(travellerIds, []);
  const [paidBy, setPaidBy] = useState<string | null>(existing ? existing.paid_by : askPayer ? null : meId);
  const [among, setAmong] = useState<Set<string>>(() => new Set(existing ? existing.shares.map((s) => s.traveller_id) : travellerIds));
  const [date, setDate] = useState(existing?.date ?? today);
  const [pickingDate, setPickingDate] = useState(false);
  // The stop goes with the day until somebody picks one.
  const [stopPicked, setStopPicked] = useState<string | null | undefined>(() => (existing ? pickedStop(existing, stops) : start.stay ?? undefined));
  const stopId = stopPicked === undefined ? stopIdForDate(stops, date) : stopPicked;
  const [category, setCategory] = useState<ExpenseCategory>(existing?.category ?? (start.stay ? 'stay' : 'other'));
  const [kindTouched, setKindTouched] = useState(!!existing || !!start.stay);
  // Chosen by hand, also while a receipt is being read: the answer leaves it alone.
  const byHand = useRef({ date: false, kind: false });
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [dropReceipt, setDropReceipt] = useState(false);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  // The currency only counts with an amount, the kind once it no longer follows the title.
  // A receipt or words from the page count from the start: they are nowhere else any more. A stay is still offered there.
  const close = useDiscardGuard(
    useChanged([amount, amount && currency, title, paidBy, [...among].sort(), date, stopId, kindTouched && category, notes, dropReceipt]) || !!picked || (!!start.title && !start.stay),
    { saving },
  );

  const existingReceipt = existing?.receipt_document_id ? documents.find((d) => d.sync_id === existing.receipt_document_id) ?? null : null;
  const receiptUri = picked?.uri ?? (dropReceipt ? null : receiptImageUri(existingReceipt));

  // A fresh receipt is read once, and only fills in what is still empty.
  useEffect(() => {
    if (!picked?.base64 || existing || amount.trim()) return;
    let cancelled = false;
    setReading(true);
    readReceipt(picked.base64, picked.mime)
      .then((r) => {
        if (cancelled) return;
        if (!r) {
          showToast(t('expenses.couldNotReadReceiptFill'));
          return;
        }
        setAmount((v) => v.trim() || amountText(r.amount));
        if (r.currency) setCurrency((v) => v || r.currency!);
        if (r.title) setTitle((v) => v.trim() || r.title!);
        if (r.date && r.date <= today && !byHand.current.date) setDate(r.date);
        if (r.category && !byHand.current.kind && (EXPENSE_CATEGORIES as readonly string[]).includes(r.category)) {
          setCategory(r.category as ExpenseCategory);
          setKindTouched(true);
        }
      })
      .catch((err: any) => { if (!cancelled) showToast(errorText(err, t('expenses.couldNotReadReceipt')), 'error'); })
      .finally(() => { if (!cancelled) setReading(false); });
    return () => {
      cancelled = true;
      setReading(false);
    };
    // once, for the picture that came with the form
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked?.uri]);

  // The kind follows the words until the user picks one.
  useEffect(() => {
    if (!kindTouched) setCategory(guessCategory(title));
  }, [title, kindTouched]);

  const effectiveCurrency = currency || (amount.trim() ? suggested : '');
  const parsedAmount = parseAmount(amount, effectiveCurrency);
  const amountOk = typeof parsedAmount === 'number' && parsedAmount > 0;
  // Who had left the trip still has their part of an old expense, and a row to take them out by.
  const former = (existing?.shares ?? []).map((s) => s.traveller_id).filter((id) => !travellerIds.includes(id));
  const sameSplit = !!existing && existing.shares.length === among.size && existing.shares.every((s) => among.has(s.traveller_id));
  // The form has no amounts per person, so an unequal split (from the agent) stays as it is until someone is added or taken out.
  const shares = !amountOk ? [] : sameSplit
    ? keptShares(existing, parsedAmount, effectiveCurrency)
    : equalShares(parsedAmount, [...travellerIds, ...former].filter((id) => among.has(id)), effectiveCurrency);
  const splitHint = shares.length === 0
    ? t('expenses.equalParts')
    : isEqualSplit(shares, effectiveCurrency)
      ? t('expenses.eachShare', { amount: formatAmount(shares[0].amount), currency: effectiveCurrency })
      : `${shares.map((s) => `${nameOf(s.traveller_id)} ${formatAmount(s.amount)}`).join(' · ')} ${effectiveCurrency}`;

  const toggle = (id: string) => {
    Haptics.selectionAsync();
    setAmong((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const addReceipt = async (source: 'camera' | 'library') => {
    try {
      const p = await pickReceipt(source);
      if (p) {
        setPicked(p);
        setDropReceipt(false);
      }
    } catch (err: any) {
      showToast(errorText(err, t('expenses.couldNotOpenCamera')), 'error');
    }
  };

  const save = async () => {
    if (saving || !amountOk) return;
    if (askPayer && !paidBy) {
      showToast(t('expenses.sayWhoPaid'), 'error');
      return;
    }
    setSaving(true);
    let filed: JourneyDocument | null = null;
    try {
      const name = title.trim() || t(`expenseCat.${category}`);
      let receiptId = existing?.receipt_document_id ?? null;
      if (picked) {
        filed = await fileReceipt(journeyId, name, picked, uid);
        receiptId = filed.sync_id;
      } else if (dropReceipt) {
        receiptId = null;
      }
      const input = {
        title: name,
        amount: parsedAmount,
        currency: effectiveCurrency,
        paid_by: paidBy,
        shares,
        date,
        category,
        notes: notes.trim() || null,
        receipt_document_id: receiptId,
        ...(picked && { source: 'receipt' as const }),
      };
      if (existing) {
        await updateExpense(existing.id, input, stopId);
        if (existingReceipt && (picked || dropReceipt)) await removeReceipt(existingReceipt, journeySyncId);
      } else {
        await addExpense(journeySyncId, stopId, { ...input, source: picked ? 'receipt' : 'manual' }, start.stay ? stayExpenseId(start.stay) : undefined);
        track({ name: 'expense_added', props: { source: picked ? 'receipt' : 'form' } });
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      close();
      showToast(t('plans.saved'));
    } catch (err: any) {
      showToast(errorText(err, t('plans.couldNotSave')), 'error');
      // Without its expense nobody sees the receipt again, and the next try files it anew.
      if (filed) await removeReceipt(filed, journeySyncId).catch(() => {});
      setSaving(false);
    }
  };

  const label = (t: JourneyTraveller) => travellerName(travellerLabel(t, uid, owner));
  const listed = travellers.filter((t) => t.sync_id);
  const alone = !betweenPeople(travellerIds, existing ? [existing] : []);
  // Who paid may have left the trip since, and is still the one who did.
  const formerPayer = existing?.paid_by && !travellerIds.includes(existing.paid_by) ? existing.paid_by : null;

  return (
    <>
      <Stack.Screen
        options={{
          title: existing ? t('expenses.editExpense') : t('expenses.addExpense'),
          headerRight: () => <HeaderAction onPress={save} label={t('common.save')} disabled={saving || !amountOk} />,
        }}
      />
      <FormScrollView contentContainerStyle={visaFormStyles.content}>
        <Card>
          <MoneyRow label={t('expenses.amount')} amount={amount} currency={currency} suggested={suggested} onCommit={(a, c) => { setAmount(a); setCurrency(c); }} live />
          <TextRow label={t('expenses.namePlaceholder')} value={title} onCommit={setTitle} live autoCapitalize="sentences" last />
        </Card>
        {reading && (
          <View style={styles.reading}>
            <ActivityIndicator size="small" color={Colors.textSecondary} />
            <Text style={styles.readingText}>{t('expenses.readingReceipt')}</Text>
          </View>
        )}

        <Card>
          <Pressable style={styles.pickRow} onPress={() => { Haptics.selectionAsync(); setPickingDate((v) => !v); }} accessibilityRole="button" accessibilityState={{ expanded: pickingDate }}>
            <Text style={styles.pickLabel}>{t('expenses.date')}</Text>
            <View style={styles.dateRight}>
              <Text style={styles.pickValue}>{date === today ? t('expenses.today') : formatDay(date)}</Text>
              <Ionicons name={pickingDate ? 'chevron-up' : 'chevron-down'} size={14} color={Colors.textTertiary} />
            </View>
          </Pressable>
          {pickingDate && (
            <>
              <View style={styles.separator} />
              <View style={styles.calendar}>
                <Calendar
                  current={date}
                  maxDate={today}
                  markedDates={{ [date]: { selected: true, selectedColor: Colors.text } }}
                  onDayPress={(day: DateData) => { Haptics.selectionAsync(); byHand.current.date = true; setDate(day.dateString); setPickingDate(false); }}
                  theme={CALENDAR_THEME}
                />
              </View>
            </>
          )}
          {stops.some((s) => s.id) && (
            <>
              <View style={styles.separator} />
              <View style={styles.pickRow}>
                <Text style={styles.pickLabel}>{t('expenses.stop')}</Text>
                <StopPick legs={legs} stopId={stopId} title={t('expenses.stop')} onPick={setStopPicked} textStyle={styles.pickValue} />
              </View>
            </>
          )}
        </Card>

        <SectionLabel>{t('expenses.kind')}</SectionLabel>
        <PillRow
          bleed={visaFormStyles.content.padding}
          options={EXPENSE_CATEGORIES.map((c) => ({
            key: c,
            label: t(`expenseCat.${c}`),
            icon: EXPENSE_CATEGORY_ICONS[c] as keyof typeof Ionicons.glyphMap,
            // Nothing is chosen yet while the name says nothing: the row opens at its start, not at "Other".
            active: c === category && (kindTouched || c !== 'other'),
            onPress: () => { byHand.current.kind = true; setCategory(c); setKindTouched(true); },
          }))}
        />

        {!alone && (
          <>
            <SectionLabel>{t('expenses.paidBy')}</SectionLabel>
            <Card>
              {listed.map((t, i) => (
                <ChoiceRow
                  key={t.sync_id}
                  title={label(t)}
                  leading={<Face person={faces.get(t.sync_id!)} />}
                  selected={paidBy === t.sync_id}
                  onPress={() => setPaidBy(t.sync_id)}
                  last={i === listed.length - 1 && !formerPayer}
                />
              ))}
              {formerPayer && (
                <ChoiceRow title={nameOf(formerPayer)} leading={<Face person={null} />} selected={paidBy === formerPayer} onPress={() => setPaidBy(formerPayer)} last />
              )}
            </Card>

            <SectionLabel>{t('expenses.splitAmong')}</SectionLabel>
            <Card>
              {listed.map((t, i) => (
                <ChoiceRow
                  key={t.sync_id}
                  title={label(t)}
                  leading={<Face person={faces.get(t.sync_id!)} />}
                  selected={among.has(t.sync_id!)}
                  onPress={() => toggle(t.sync_id!)}
                  last={i === listed.length - 1 && former.length === 0}
                />
              ))}
              {former.map((id, i) => (
                <ChoiceRow key={id} title={nameOf(id)} leading={<Face person={null} />} selected={among.has(id)} onPress={() => toggle(id)} last={i === former.length - 1} />
              ))}
            </Card>
            <Hint>{among.size === 0 ? (paidBy === meId ? t('expenses.notSplitYours') : t('expenses.notSplitName', { name: nameOf(paidBy) })) : splitHint}</Hint>
          </>
        )}

        {receiptUri ? (
          <Card>
            <View style={styles.pickedRow}>
              <Image source={{ uri: receiptUri }} style={styles.thumb} contentFit="cover" />
              <View style={styles.pickedText}>
                <Text style={styles.pickedName}>{picked ? t('expenses.newPhoto') : t('expenses.receipt')}</Text>
                <Text style={styles.pickedMime}>{picked ? t('expenses.savedWithExpense') : t('expenses.alreadyOnIt')}</Text>
              </View>
              <Pressable onPress={() => { setPicked(null); setDropReceipt(true); }} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('expenses.removeReceipt')}>
                <Ionicons name="close-circle" size={22} color={Colors.textTertiary} />
              </Pressable>
            </View>
          </Card>
        ) : (
          <>
            <SectionLabel>{t('expenses.receipt')}</SectionLabel>
            <Card>
              <SourceRow icon="camera-outline" title={t('expenses.takePhoto')} subtitle={t('expenses.billTicket')} onPress={() => addReceipt('camera')} />
              <View style={styles.separator} />
              <SourceRow icon="images-outline" title={t('expenses.fromPhotos')} subtitle={t('expenses.screenshotPhoto')} onPress={() => addReceipt('library')} />
            </Card>
          </>
        )}

        <Card>
          <TextArea value={notes} onCommit={setNotes} live placeholder={t('expenses.notesPlaceholder')} last />
        </Card>
      </FormScrollView>
    </>
  );
}

function SourceRow({ icon, title, subtitle, onPress }: { icon: keyof typeof Ionicons.glyphMap; title: string; subtitle: string; onPress: () => void }) {
  return (
    <Pressable onPress={() => { Haptics.selectionAsync(); onPress(); }} style={({ pressed }) => [styles.sourceRow, pressed && { opacity: 0.55 }]}>
      <View style={styles.thumbIcon}>
        <Ionicons name={icon} size={20} color={Colors.text} />
      </View>
      <View style={styles.pickedText}>
        <Text style={styles.pickedName}>{title}</Text>
        <Text style={styles.pickedMime}>{subtitle}</Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  reading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4, marginTop: -6 },
  readingText: { ...Typography.bodySmall, color: Colors.textSecondary },

  pickRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 16, gap: 12 },
  pickLabel: { ...Typography.titleSmall, fontWeight: '500' },
  pickValue: { ...Typography.titleSmall, fontWeight: '500', fontVariant: ['tabular-nums'] },
  dateRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  calendar: { marginHorizontal: -12, paddingVertical: 4 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(0, 0, 0, 0.08)', marginHorizontal: -20 },

  sourceRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, minHeight: 60 },
  pickedRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  thumb: { width: 44, height: 56, borderRadius: 10, backgroundColor: Colors.surfaceSecondary },
  thumbIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderCurve: 'continuous',
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickedText: { flex: 1, gap: 1 },
  pickedName: { ...Typography.titleSmall, fontWeight: '500' },
  pickedMime: { ...Typography.bodySmall, color: Colors.textSecondary },
});
