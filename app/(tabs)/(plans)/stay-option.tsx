import { Fragment } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { MissingRoute } from '../../../components/MissingRoute';
import { DetailCard, DetailNotes, DetailRow, DetailSeparator, LinkCard, SlotCard } from '../../../components/SheetRows';
import { StayPicture } from '../../../components/StayPoster';
import { StatRow, StatTile } from '../../../components/StatTile';
import { askToReplace, mapsUrl, nightsText } from '../../../components/stayText';
import { SectionLabel } from '../../../components/visaForm';
import { Colors } from '../../../constants/colors';
import { Typography, FontSize } from '../../../constants/typography';
import { useTranslation } from '../../../contexts/LanguageContext';
import { useAccommodation } from '../../../hooks/useAccommodations';
import { useTrip } from '../../../hooks/useTrip';
import { formatMoney, nightsBetween, optionNightlyPrice, type AccommodationPlan } from '../../../lib/accommodationModel';
import { changeAccommodation } from '../../../lib/accommodations';
import { amountText } from '../../../lib/amounts';
import { formatDayRange } from '../../../lib/days';
import { amenityName } from '../../../components/stayVerdict';
import { formatAmount } from '../../../lib/expenseModel';
import { errorText } from '../../../lib/i18n/errorText';
import { appLocale } from '../../../lib/i18n/locale';
import { bookOption, exactAddress, hasDetails, totalPrice, withoutPlace } from '../../../lib/stayPlan';
import { showToast } from '../../../lib/toast';

type Params = {
  stopSyncId: string;
  journeySyncId: string;
  optionId: string;
  city: string;
  country: string;
  countryCode: string;
  start: string;
  end: string;
  /** Where it is, as far as the page has found out. */
  lat?: string;
  lng?: string;
  /** '1' on a friend's trip: look, do not touch. */
  readOnly?: string;
};

/**
 * A saved place, as a sheet built like a thing to do: the name, what it costs,
 * the way to where one can check and book it, and the one tap that says it is
 * booked. Nothing is booked from here, and nothing has to be filled in for it.
 */
export default function SavedPlaceSheet() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<Params>();
  const router = useRouter();
  const { readOnly } = useTrip(params.journeySyncId, params.readOnly);
  const { plan, loaded } = useAccommodation(params.stopSyncId);

  if (!params.stopSyncId || !params.journeySyncId || !params.optionId) return <MissingRoute title={t('plans.place')} message={t('plans.placeGone')} />;
  if (!loaded) return <Stack.Screen options={{ headerShown: false }} />;
  const o = plan?.options.find((x) => x.id === params.optionId) ?? null;
  if (!plan || !o) return <MissingRoute title={t('plans.place')} message={t('plans.placeGone')} />;

  const nightly = optionNightlyPrice(o);
  const total = totalPrice(o, nightsBetween(o.check_in, o.check_out));
  const address = exactAddress(null, o);
  const point = params.lat && params.lng ? { latitude: Number(params.lat), longitude: Number(params.lng) } : null;

  /** The sheet is done with its place either way, so it closes. */
  const finish = async (change: (p: AccommodationPlan) => AccommodationPlan, toast: string, failed: string) => {
    try {
      await changeAccommodation(params.journeySyncId, { sync_id: params.stopSyncId, start_date: params.start, end_date: params.end }, change);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
      showToast(toast);
    } catch (err) {
      showToast(errorText(err, failed), 'error');
    }
  };
  const book = () => {
    const run = () => finish((p) => bookOption(p, o.id), t('stays.booked'), t('plans.couldNotSave'));
    if (plan.booking?.option_id === o.id || !hasDetails(plan.booking)) run();
    else askToReplace(t, run);
  };
  const remove = () => Alert.alert(t('stays.removeTitle', { name: o.name }), undefined, [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('common.remove'), style: 'destructive', onPress: () => finish((p) => withoutPlace(p, o.id), t('stays.removed'), t('stays.couldNotRemove')) },
  ]);
  // Swap this sheet for the form in one go, as the stop's sheet does.
  const edit = () => router.replace({ pathname: '/(tabs)/(plans)/stay-option-edit', params } as any);

  const rows = ([
    ['alert-circle-outline', t('stays.lookTwice'), o.risks, true],
    ['checkmark-circle-outline', t('stays.has'), o.amenities.map((a) => amenityName(a, t)).join(', ')],
    ['chatbubble-outline', t('stays.reviews'), o.review_count === null ? null : o.review_count.toLocaleString(appLocale())],
    ['cash-outline', t('stays.fees'), o.fees ? formatMoney(o.fees, o.currency) : null],
    ['refresh-outline', t('stays.cancellation'), o.cancellation_policy],
    ['calendar-outline', t('plans.dates'), o.check_in !== plan.check_in || o.check_out !== plan.check_out ? formatDayRange(o.check_in, o.check_out) : null],
    ['create-outline', t('plans.notes'), o.notes, true],
    ['ribbon-outline', t('plans.yourScore'), o.score === null ? null : t('stays.scoreValue', { score: amountText(o.score) })],
    ['time-outline', t('stays.priceFrom'), o.last_checked_at && nightly !== null ? new Date(o.last_checked_at).toLocaleDateString(appLocale(), { month: 'short', day: 'numeric' }) : null],
  ] as [keyof typeof Ionicons.glyphMap, string, string | null, boolean?][]).filter((r) => !!r[2]);

  // Only what is known: a tile with a dash in it says nothing.
  const tiles = [
    nightly !== null && o.currency ? <StatTile key="night" label={t('plans.perNight')} value={formatAmount(Math.round(nightly))} unit={o.currency} /> : null,
    total && o.currency ? <StatTile key="total" label={nightsText(o.check_in, o.check_out, t)} value={total.about ? t('stays.about', { amount: formatAmount(total.amount) }) : formatAmount(total.amount)} unit={o.currency} /> : null,
    o.rating !== null ? <StatTile key="rating" label={t('plans.rating')} value={`★ ${amountText(o.rating)}`} unit={o.rating_scale === 10 ? '/10' : undefined} /> : null,
  ].filter(Boolean);

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={styles.content}>
        {/* Hero, as on a thing to do: the listing's picture, or where it is on the map. */}
        {(o.image_url || point) && (
          <View style={[styles.hero, !!o.image_url && styles.heroTall]}>
            <StayPicture photo={o.image_url} point={point} />
          </View>
        )}

        <View style={[styles.header, !(o.image_url || point) && styles.headerAlone]}>
          <Text style={styles.title} numberOfLines={2}>{o.name}</Text>
          {o.platform || o.address ? <Text style={styles.where}>{[o.platform, o.address].filter(Boolean).join(' · ')}</Text> : null}
        </View>

        {tiles.length > 0 && <StatRow style={styles.statsRow}>{tiles}</StatRow>}

        {(o.url || !readOnly) && (
          <View style={styles.section}>
            {o.url ? <LinkCard icon="open-outline" title={o.platform ? t('stays.openOn', { platform: o.platform }) : t('stays.openLink')} sub={t('stays.openSub')} onPress={() => Linking.openURL(o.url!)} /> : null}
            {!readOnly && <SlotCard icon="checkmark-outline" title={t('stays.iBooked')} sub={t('stays.iBookedSub')} onPress={book} />}
          </View>
        )}

        {rows.length > 0 && (
          <View style={styles.section}>
            <SectionLabel>{t('stays.details')}</SectionLabel>
            <DetailCard>
              {rows.map(([icon, label, value, paragraph], i) => (
                <Fragment key={label}>
                  {i > 0 && <DetailSeparator />}
                  {paragraph ? <DetailNotes icon={icon} label={label} text={value!} /> : <DetailRow icon={icon} label={label} value={value!} />}
                </Fragment>
              ))}
            </DetailCard>
          </View>
        )}

        {address && (
          <View style={styles.section}>
            <LinkCard icon="navigate-outline" title={t('stays.directions')} sub={address} onPress={() => Linking.openURL(mapsUrl(address))} />
          </View>
        )}

        {/* Actions, as on a stop: plain words at the end. */}
        {!readOnly && (
          <View style={styles.actions}>
            <TouchableOpacity onPress={edit} activeOpacity={0.5}>
              <Text style={styles.actionText}>{t('common.edit')}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={remove} activeOpacity={0.5}>
              <Text style={styles.deleteText}>{t('common.remove')}</Text>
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
  // Same as on a thing to do (activity.tsx).
  hero: { height: 240, borderRadius: 20, borderCurve: 'continuous', overflow: 'hidden', marginHorizontal: 16, marginTop: 24, backgroundColor: Colors.surfaceSecondary },
  heroTall: { height: 300 },
  header: { alignItems: 'center', paddingTop: 20, paddingBottom: 4, paddingHorizontal: 24, gap: 2 },
  headerAlone: { paddingTop: 32 },
  title: { ...Typography.displayMedium, fontSize: FontSize.title1, fontWeight: '700', textAlign: 'center' },
  where: { ...Typography.titleSmall, fontWeight: '400', color: Colors.textSecondary, marginTop: 2, textAlign: 'center' },
  statsRow: { marginHorizontal: 16, marginTop: 20 },
  section: { marginHorizontal: 16, marginTop: 16, gap: 10 },
  actions: { flexDirection: 'row', justifyContent: 'center', gap: 32, marginHorizontal: 16, marginTop: 24, paddingVertical: 14 },
  actionText: { ...Typography.bodyMedium, fontWeight: '600' },
  deleteText: { ...Typography.bodyMedium, color: Colors.error },
});
