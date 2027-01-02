import { useCallback, useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { Face } from '../../../components/expenses/Face';
import { MissingRoute } from '../../../components/MissingRoute';
import { DetailCard, DetailNotes, DetailRow, DetailSeparator, LinkCard } from '../../../components/SheetRows';
import { StatRow, StatTile } from '../../../components/StatTile';
import { StopPick } from '../../../components/StopPick';
import { SectionLabel } from '../../../components/visaForm';
import { Colors } from '../../../constants/colors';
import { Typography, FontSize } from '../../../constants/typography';
import { useCloudRefresh } from '../../../hooks/useCloudRefresh';
import { useTravellerPeople } from '../../../hooks/useExpenses';
import { useTrip } from '../../../hooks/useTrip';
import { setPendingDocument } from '../../../lib/accommodationBridge';
import { formatDay } from '../../../lib/days';
import { deleteExpense, getExpense, updateExpense, type LocalExpense } from '../../../lib/expenses';
import { EXPENSE_CATEGORY_ICONS, balances, betweenPeople, formatAmount } from '../../../lib/expenseModel';
import { receiptImageUri, removeReceipt } from '../../../lib/receipts';
import { showToast } from '../../../lib/toast';
import { useTranslation } from '../../../contexts/LanguageContext';
import { errorText } from '../../../lib/i18n/errorText';

type Params = { id: string; journeyId: string; readOnly?: string };

/**
 * One expense, built like the stop's sheet: the title centred on top, three
 * tiles, the way to the receipt, a card of facts, who pays what, and the
 * plain words at the end. The receipt is no picture on top: it is text, and
 * cropped to a banner nobody can read it. Alone on the trip there are no
 * parts to show, and the kind takes the second tile. Nothing is edited here
 * but the stop; "Edit" opens the form.
 */
export default function ExpenseSheet() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<Params>();
  const router = useRouter();
  const journeyId = Number(params.journeyId);
  const { journey, legs, readOnly } = useTrip(journeyId, params.readOnly);
  const [e, setE] = useState<LocalExpense | null | undefined>(undefined);
  const { documents, loaded, people, meId, travellerIds, nameOf } = useTravellerPeople(journeyId);

  const load = useCallback(() => {
    if (params.id) getExpense(params.id).then((x) => setE(x && !x.deleted ? x : null));
  }, [params.id]);
  useCloudRefresh(load);
  useFocusEffect(load);

  const receipt = useMemo(() => (e?.receipt_document_id ? documents.find((d) => d.sync_id === e.receipt_document_id) ?? null : null), [documents, e?.receipt_document_id]);

  // Not before the trip is read, or the stop's row says "No stop" until then.
  if (e === undefined || journey === undefined || !loaded) return <Stack.Screen options={{ headerShown: false }} />;
  if (e === null || journey === null) return <MissingRoute title={t('expenses.expense')} message={t('expenses.expenseGone')} />;

  const picture = receiptImageUri(receipt);
  const alone = !betweenPeople(travellerIds, [e]);
  // From the balances: what you paid for yourself alone is your part too.
  const myPart = balances([e]).find((b) => b.traveller_id === meId)?.owed ?? 0;
  const icon = EXPENSE_CATEGORY_ICONS[e.category] as keyof typeof Ionicons.glyphMap;
  const kind = t(`expenseCat.${e.category}`);
  const payer = nameOf(e.paid_by);

  const move = async (stopId: string | null) => {
    try {
      setE(await updateExpense(e.id, {}, stopId));
      showToast(t('expenses.moved'));
    } catch (err: any) {
      showToast(errorText(err, t('plans.couldNotSave')), 'error');
    }
  };

  const openReceipt = () => {
    if (!receipt) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    // Never on top of this sheet: the expenses page opens it once the sheet
    // is gone (see accommodationBridge for why).
    setPendingDocument(receipt.id);
    router.back();
  };

  const edit = () => {
    // Swap the sheet for the form in one go, as the stop sheet does.
    router.replace({ pathname: '/(tabs)/(plans)/expense-add', params: { id: e.id, journeyId: params.journeyId, journeySyncId: e.journey_id } });
  };

  const remove = () => {
    Alert.alert(t('activities.deleteTitle', { title: e.title }), receipt ? t('expenses.receiptGoesWith') : undefined, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteExpense(e.id);
            if (receipt) await removeReceipt(receipt, e.journey_id);
          } catch (err: any) {
            showToast(errorText(err, t('expenses.couldNotDelete')), 'error');
            return;
          }
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          router.back();
          showToast(t('expenses.deleted'));
        },
      },
    ]);
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Text style={styles.title} numberOfLines={3}>{e.title}</Text>
          <Text style={styles.where}>{alone ? '' : `${e.paid_by === meId ? t('expenses.youPaid') : t('expenses.paidByName', { name: payer })} · `}{formatDay(e.date)}</Text>
        </View>

        <StatRow style={styles.statsRow}>
          <StatTile label={t('expenses.amount')} value={formatAmount(e.amount)} unit={e.currency} />
          {alone && <StatTile label={t('expenses.kind')} value={kind} icon={icon} />}
          {!alone && meId !== null && <StatTile label={t('expenses.yourPart')} value={formatAmount(myPart)} unit={e.currency} />}
          {!alone && (
            <StatTile label={t('expenses.split')} value={e.shares.length === 0 ? t('expenses.notSplit') : `${e.shares.length}`} unit={e.shares.length === 0 ? undefined : e.shares.length === 1 ? t('expenses.person') : t('expenses.people')} />
          )}
        </StatRow>

        {receipt ? (
          <View style={styles.section}>
            <LinkCard icon="receipt-outline" image={picture} title={t('expenses.receipt')} sub={picture ? t('expenses.photoFullSize') : t('expenses.theFile')} onPress={openReceipt} />
          </View>
        ) : null}

        <View style={styles.section}>
          <SectionLabel>{t('expenses.details')}</SectionLabel>
          <DetailCard>
            <DetailRow
              icon="location-outline"
              label={t('expenses.stop')}
              right={<StopPick legs={legs} stopId={e.stop_id} title={t('expenses.moveTo')} onPick={readOnly || legs.length === 0 ? undefined : move} />}
            />
            {!alone && (
              <>
                <DetailSeparator />
                <DetailRow icon={icon} label={t('expenses.kind')} value={kind} />
              </>
            )}
            {e.notes ? (
              <>
                <DetailSeparator />
                <DetailNotes text={e.notes} />
              </>
            ) : null}
          </DetailCard>
        </View>

        {!alone && e.shares.length > 0 && (
          <View style={styles.section}>
            <SectionLabel>{t('expenses.whoPaysWhat')}</SectionLabel>
            <DetailCard>
              {e.shares.map((s, i) => (
                <View key={s.traveller_id}>
                  {i > 0 && <DetailSeparator />}
                  <View style={styles.shareRow}>
                    <Face person={people.get(s.traveller_id)} />
                    <Text style={[styles.shareName, s.traveller_id === meId && styles.shareMine]} numberOfLines={1}>{nameOf(s.traveller_id)}</Text>
                    <Text style={styles.shareAmount}>{formatAmount(s.amount)} <Text style={styles.shareCurrency}>{e.currency}</Text></Text>
                  </View>
                </View>
              ))}
            </DetailCard>
          </View>
        )}

        {!readOnly && (
          <View style={styles.actions}>
            <TouchableOpacity onPress={edit} activeOpacity={0.5}>
              <Text style={styles.editText}>{t('common.edit')}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={remove} activeOpacity={0.5}>
              <Text style={styles.deleteText}>{t('common.delete')}</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </>
  );
}

// Same measures as the stop's sheet (stop-info.tsx).
const styles = StyleSheet.create({
  content: { paddingBottom: 60 },
  header: { alignItems: 'center', paddingTop: 32, paddingBottom: 4, paddingHorizontal: 24, gap: 2 },
  title: { ...Typography.displayMedium, fontSize: FontSize.title1, fontWeight: '700', textAlign: 'center' },
  where: { ...Typography.titleSmall, fontWeight: '400', color: Colors.textSecondary, marginTop: 2, textAlign: 'center' },
  statsRow: { marginHorizontal: 16, marginTop: 20 },
  section: { marginHorizontal: 16, marginTop: 16, gap: 10 },
  shareRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  shareName: { ...Typography.bodySmall, fontSize: FontSize.subheadline, flex: 1 },
  shareMine: { fontWeight: '600' },
  shareAmount: { ...Typography.bodySmall, fontSize: FontSize.subheadline, fontWeight: '600', fontVariant: ['tabular-nums'] },
  shareCurrency: { ...Typography.caption, fontWeight: '600', color: Colors.textSecondary },
  actions: { flexDirection: 'row', justifyContent: 'center', gap: 32, marginHorizontal: 16, marginTop: 24, paddingVertical: 14 },
  editText: { ...Typography.bodyMedium, fontWeight: '600' },
  deleteText: { ...Typography.bodyMedium, color: Colors.error },
});
