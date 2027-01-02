import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import { getTripsByCity, parseDate, Trip } from '../../lib/database';
import { MissingRoute } from '../../components/MissingRoute';
import { useTranslation } from '../../contexts/LanguageContext';
import { Flag } from '../../components/Flag';
import { SheetMap, SheetPage } from '../../components/SheetPage';
import { StatRow, StatTile } from '../../components/StatTile';
import { SectionLabel } from '../../components/visaForm';
import { Colors } from '../../constants/colors';
import { Typography } from '../../constants/typography';
import { mapState } from '../../lib/mapState';
import { appLocale } from '../../lib/i18n/locale';

export default function CityDetailScreen() {
  const { t, countryName } = useTranslation();
  const { key } = useLocalSearchParams<{ key: string }>();
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true);

  // key format: "city::countryCode"
  const [city, countryCode] = (key ?? '').split('::');

  // On focus: a visit deleted on the sheet above has to be gone here too, and
  // with the last one this sheet has nothing left to show.
  const hadTrips = useRef(false);
  useFocusEffect(useCallback(() => {
    // A key without "::" (a malformed link) has nothing to look up, and used
    // to leave "Loading..." up for good.
    if (!city || !countryCode) {
      setLoading(false);
      return;
    }
    let left = false;
    getTripsByCity(city, countryCode)
      .then((found) => {
        if (left) return;
        if (found.length === 0 && hadTrips.current) {
          router.back();
          return;
        }
        hadTrips.current = found.length > 0;
        setTrips(found);
      })
      .catch(() => { if (!left) setTrips([]); })
      .finally(() => { if (!left) setLoading(false); });
    return () => { left = true; };
  }, [city, countryCode]));

  // Deselect map pin when sheet is dismissed
  useEffect(() => {
    return () => { mapState.deselectPin?.(); };
  }, []);

  if (loading) {
    return (
      <View style={styles.loading}>
        <Stack.Screen options={{ title: t('cityScreen.city') }} />
        <Text style={styles.loadingText}>{t('common.loading')}</Text>
      </View>
    );
  }

  if (trips.length === 0) {
    return <MissingRoute title={t('cityScreen.city')} message={t('cityScreen.noTrips')} />;
  }

  const country = trips[0]?.country ?? '';
  const totalDays = trips.reduce((sum, t) => sum + t.days, 0);
  const totalVisits = trips.length;
  const coordTrip = trips.find((t) => t.latitude && t.longitude);

  const formatDate = (dateStr: string) =>
    parseDate(dateStr).toLocaleDateString(appLocale(), {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

  return (
    <>
      <SheetPage
        kind={t('cityScreen.city')}
        hero={coordTrip?.latitude && coordTrip?.longitude ? <SheetMap latitude={coordTrip.latitude} longitude={coordTrip.longitude} /> : null}
        plate={<Flag code={countryCode} size={28} />}
        title={city}
        sub={countryName(country)}
      >
        {/* Stats */}
        <StatRow>
          <StatTile label={t('cityScreen.visits')} value={`${totalVisits}`} />
          <StatTile label={t('cityScreen.totalDays')} value={`${totalDays}`} />
        </StatRow>

        {/* Timeline */}
        <SectionLabel>{t('cityScreen.visitHistory')}</SectionLabel>
        <View style={styles.timeline}>
          <View style={styles.timelineLine} />
          {trips.map((trip, index) => {
            const isActive = !trip.end_date;
            const dateRange = trip.end_date
              ? `${formatDate(trip.start_date)} – ${formatDate(trip.end_date)}`
              : `${formatDate(trip.start_date)} – ${t('cityScreen.present')}`;

            return (
              <TouchableOpacity
                key={trip.id}
                style={styles.timelineItem}
                activeOpacity={0.7}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  router.push(`/trip/${trip.id}`);
                }}
              >
                <View style={styles.timelineDotCol}>
                  <View style={[styles.timelineDot, isActive && styles.timelineDotActive]} />
                </View>
                <View style={styles.timelineCard}>
                  <View style={styles.timelineCardTop}>
                    <Text style={styles.visitNumber}>{t('cityScreen.visitN', { n: index + 1 })}</Text>
                    <View style={styles.daysBadge}>
                      <Text style={styles.daysText}>{t('comp.daysShort', { n: trip.days })}</Text>
                    </View>
                  </View>
                  <Text style={styles.dateRange}>{dateRange}</Text>
                  {isActive && (
                    <View style={styles.activeBadge}>
                      <View style={styles.activeDot} />
                      <Text style={styles.activeText}>{t('cityScreen.currentlyHere')}</Text>
                    </View>
                  )}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </SheetPage>
    </>
  );
}

const DOT_SIZE = 12;
const TIMELINE_COL = 28;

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
  // ─── Timeline ───
  timeline: {
    position: 'relative',
  },
  timelineLine: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: TIMELINE_COL / 2 - 1,
    width: 2,
    backgroundColor: Colors.primary + '30',
  },
  timelineItem: {
    flexDirection: 'row',
  },
  timelineDotCol: {
    width: TIMELINE_COL,
    alignItems: 'center',
    paddingTop: 16,
  },
  timelineDot: {
    width: DOT_SIZE,
    height: DOT_SIZE,
    borderRadius: DOT_SIZE / 2,
    borderWidth: 2.5,
    borderColor: Colors.primary,
    backgroundColor: Colors.background,
    zIndex: 1,
  },
  timelineDotActive: {
    backgroundColor: Colors.primary,
    borderWidth: 0,
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  timelineCard: {
    flex: 1,
    borderRadius: 14,
    padding: 14,
    marginBottom: 8,
    backgroundColor: Colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
  },
  timelineCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  visitNumber: {
    ...Typography.button,
  },
  daysBadge: {
    backgroundColor: Colors.primary + '18',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 10,
  },
  daysText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.primary,
  },
  dateRange: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
  },
  activeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 8,
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.success,
  },
  activeText: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.success,
  },
});
