import { Alert, StyleSheet, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { getMergedTripContaining, markTripGroupDeleted, parseDate, Trip } from '../../lib/database';
import { MissingRoute } from '../../components/MissingRoute';
import { useTranslation } from '../../contexts/LanguageContext';
import { reportError } from '../../lib/monitoring';
import { showToast } from '../../lib/toast';
import { Flag } from '../../components/Flag';
import { SectionLabel } from '../../components/visaForm';
import { DetailCard, DetailRow, DetailSeparator } from '../../components/SheetRows';
import { SheetMap, SheetPage } from '../../components/SheetPage';
import { StatRow, StatTile } from '../../components/StatTile';
import { Colors } from '../../constants/colors';
import { Typography } from '../../constants/typography';
import { appLocale } from '../../lib/i18n/locale';

export default function TripDetailScreen() {
  const { t, countryName } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  // undefined while loading, null when there is no such trip (deleted, or a
  // link with a made-up id), which used to leave "Loading..." up for good.
  const [trip, setTrip] = useState<Trip | null | undefined>(undefined);

  useEffect(() => {
    const rowId = Number(id);
    if (!id || !Number.isFinite(rowId)) {
      setTrip(null);
      return;
    }
    // The whole stay the timeline showed, not just its first row.
    getMergedTripContaining(rowId).then(setTrip).catch(() => setTrip(null));
  }, [id]);

  if (trip === null) {
    return <MissingRoute title={t('tripEntry.trip')} message={t('tripEntry.gone')} />;
  }

  if (!trip) {
    return (
      <View style={styles.loading}>
        <Stack.Screen options={{ title: t('tripEntry.trip') }} />
        <Text style={styles.loadingText}>{t('common.loading')}</Text>
      </View>
    );
  }

  const isActive = !trip.end_date;

  // Day and month only: a third of the width cannot hold "Aug 26, 2026" and
  // cut it to "Aug 26,…". The year is on the Arrival and Departure rows
  // right below, spelled out in full.
  const formatDate = (dateStr: string) =>
    parseDate(dateStr).toLocaleDateString(appLocale(), {
      month: 'short',
      day: 'numeric',
    });

  const formatDateLong = (dateStr: string) =>
    parseDate(dateStr).toLocaleDateString(appLocale(), {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });

  const remove = () => {
    Alert.alert(t('tripEntry.deleteEntry'), t('tripEntry.removeTitle', { city: trip.city, country: countryName(trip.country) }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          // A tombstone for every merged row: removing the row outright
          // let the next sync pull it straight back from the cloud.
          try {
            await markTripGroupDeleted(trip.id);
            router.back();
          } catch (err) {
            reportError(err, 'trip:delete');
            showToast(t('tripEntry.couldNotDelete'), 'error');
          }
        },
      },
    ]);
  };

  return (
    <>
      <SheetPage
        kind={t('tripEntry.trip')}
        hero={trip.latitude && trip.longitude ? <SheetMap latitude={trip.latitude} longitude={trip.longitude} /> : null}
        plate={<Flag code={trip.country_code} size={28} />}
        title={trip.city}
        sub={countryName(trip.country)}
        badge={isActive && (
          <View style={styles.activeBadge}>
            <View style={styles.activeDot} />
            <Text style={styles.activeText}>{t('tripEntry.currentlyHere')}</Text>
          </View>
        )}
        onDelete={remove}
        deleteLabel={t('tripEntry.deleteEntry')}
      >
        {/* Stats Row */}
        <StatRow>
          <StatTile label={t('tripEntry.duration')} value={`${trip.days}`} unit={trip.days === 1 ? t('tripEntry.day') : t('tripEntry.days')} />
          <StatTile label={t('tripEntry.arrived')} value={formatDate(trip.start_date)} />
          <StatTile label={isActive ? t('tripEntry.status') : t('tripEntry.departed')} value={isActive ? t('tripEntry.active') : formatDate(trip.end_date!)} />
        </StatRow>

        {/* Details Card, its label above it as on the stop sheet */}
        <SectionLabel>{t('tripEntry.tripDetails')}</SectionLabel>
        <DetailCard>
          <DetailRow icon="log-in-outline" label={t('tripEntry.arrival')} value={formatDateLong(trip.start_date)} />
          <DetailSeparator />
          <DetailRow icon="log-out-outline" label={t('tripEntry.departure')} value={trip.end_date ? formatDateLong(trip.end_date) : t('tripEntry.ongoing')} />
          <DetailSeparator />
          <DetailRow icon="time-outline" label={t('tripEntry.totalDays')} value={trip.days === 1 ? t('tripEntry.daysOne', { count: trip.days }) : t('tripEntry.daysMany', { count: trip.days })} />
          {trip.latitude && trip.longitude && (
            <>
              <DetailSeparator />
              <DetailRow icon="navigate-outline" label={t('tripEntry.coordinates')} value={`${trip.latitude.toFixed(4)}, ${trip.longitude.toFixed(4)}`} />
            </>
          )}
        </DetailCard>
      </SheetPage>
    </>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    ...Typography.titleSmall,
    fontWeight: '400',
    color: Colors.textSecondary,
  },
  activeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.success + '18',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 12,
    marginTop: 10,
    gap: 6,
  },
  activeDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Colors.success,
  },
  activeText: {
    ...Typography.bodySmall,
    fontWeight: '600',
    color: Colors.success,
  },
});
