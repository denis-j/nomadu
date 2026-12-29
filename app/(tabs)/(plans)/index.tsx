import { useCallback, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { AvatarStack, avatarPeopleFromJson } from '../../../components/TravellerAvatars';
import { GuideCard } from '../../../components/GuideCard';
import { POSTER_GAP, POSTER_WIDTH } from '../../../components/PosterCard';
import { GUIDES } from '../../../constants/guides';
import { useAuth } from '../../../hooks/useAuth';
import { useJourneys } from '../../../hooks/useJourneys';
import { Colors } from '../../../constants/colors';
import { Typography, FontSize } from '../../../constants/typography';
import { parseDate, type Journey } from '../../../lib/database';
import { daysOnTheRoad, splitJourneys } from '../../../lib/tripPhase';
import { useJourneyMenu } from '../../../hooks/useJourneyMenu';
import { TripPoster, useTripPosterWidth } from '../../../components/TripPoster';
import { Flag } from '../../../components/Flag';
import { listCardStyles } from '../../../components/ListCard';
import { useTranslation } from '../../../contexts/LanguageContext';
import { EmptyState } from '../../../components/EmptyState';
import { formatDayRange } from '../../../lib/days';

const hasGlass = isLiquidGlassAvailable();

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** "Sep 12 – 30" inside one month, "Sep 28 – Oct 3" across. */
function fmtRange(start: string, end: string): string {
  return formatDayRange(start, end);
}

function computeTotalDays(firstStart: string, lastEnd: string): number {
  const start = parseDate(firstStart);
  const end = parseDate(lastEnd);
  return Math.max(1, Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1);
}

// ─── Journey Card ────────────────────────────────────────────────────────────

type JourneyCardData = Omit<Journey, 'countries'> & {
  leg_count: number;
  first_start: string | null;
  last_end: string | null;
  countries: string | null; // JSON array of country codes
};

function JourneyCard({
  journey,
  onLongPress,
}: {
  journey: JourneyCardData;
  onLongPress: () => void;
}) {
  const router = useRouter();
  const { t } = useTranslation();

  // Parse unique country codes
  let countryCodes: string[] = [];
  try {
    if (journey.countries) {
      const parsed = JSON.parse(journey.countries);
      if (Array.isArray(parsed)) {
        countryCodes = [...new Set(parsed.filter(Boolean) as string[])];
      }
    }
  } catch {}

  const hasLegs = (journey.leg_count ?? 0) > 0;
  const dateRange =
    hasLegs && journey.first_start && journey.last_end
      ? fmtRange(journey.first_start, journey.last_end)
      : t('plans.noDates');

  const totalDays =
    hasLegs && journey.first_start && journey.last_end
      ? computeTotalDays(journey.first_start, journey.last_end)
      : null;

  const stopLabel = journey.leg_count === 1 ? t('plans.stopSingular') : t('plans.stopPlural');
  const followed = !!journey.shared_owner_uid;
  const meta = totalDays !== null
    ? t('plans.metaWithDays', { count: journey.leg_count, label: stopLabel, days: totalDays })
    : t('plans.metaStops', { count: journey.leg_count, label: stopLabel });

  // Who is on it, as faces where the word "shared" used to be. Only on a
  // trip that is actually shared: on one's own trip the single face would
  // say nothing.
  const { user } = useAuth();
  const shared = followed || !!journey.share_code;
  const people = shared ? avatarPeopleFromJson(journey.travellers, user?.uid ?? null, journey) : [];

  const CardWrap = hasGlass ? GlassView : View;
  const cardProps = hasGlass ? { glassEffectStyle: 'regular' as const } : {};

  return (
    <TouchableOpacity
      onPress={async () => {
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        router.push(`/(tabs)/(plans)/${journey.id}` as any);
      }}
      onLongPress={onLongPress}
      activeOpacity={0.85}
      style={styles.cardTouchable}
    >
      <CardWrap
        {...cardProps}
        style={[styles.card, !hasGlass && styles.cardFallback]}
      >
        {/* Flags on top, then the name: the same build as a card in the Verlauf. */}
        {countryCodes.length > 0 && (
          <View style={styles.flagsRow}>
            {countryCodes.slice(0, 8).map((code, i) => (
              <Flag key={`${code}-${i}`} code={code} size={22} />
            ))}
            {countryCodes.length > 8 && (
              <Text style={styles.flagMore}>+{countryCodes.length - 8}</Text>
            )}
          </View>
        )}

        <Text style={listCardStyles.title} numberOfLines={1}>{journey.title}</Text>

        {/* Date range + meta row */}
        <View style={[styles.cardBottom, listCardStyles.metaAfterTitle]}>
          <View style={styles.cardMeta}>
            <Text style={styles.cardDateRange}>{dateRange}</Text>
            {hasLegs && (
              <Text style={styles.cardMetaDot}>·</Text>
            )}
            <Text style={styles.cardMetaText}>{meta}</Text>
          </View>
          {people.length > 0 ? (
            <AvatarStack people={people} size={26} max={4} overlap={0.35} />
          ) : (
            <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
          )}
        </View>
      </CardWrap>
    </TouchableOpacity>
  );
}

/** Posters in the row; the rest is one tap away in the album. */
const ALBUM_ROW = 6;

// ─── Screen ──────────────────────────────────────────────────────────────────

export default function JourneysScreen() {
  const { t } = useTranslation();
  const { journeys, loading, refresh } = useJourneys();
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await Promise.all([refresh(), new Promise((r) => setTimeout(r, 600))]);
    setRefreshing(false);
  }, [refresh]);

  const openNewSheet = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    router.push('/(tabs)/(plans)/create');
  }, [router]);

  // Over once the last day is: those move down into the album, by themselves.
  const { ahead, past } = splitJourneys(journeys);
  const openMenu = useJourneyMenu(refresh);
  const posterWidth = useTripPosterWidth(past.length > 1);

  const openAlbum = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push('/(tabs)/(plans)/album');
  };

  // ─── Header ───────────────────────────────────────────────────────────────

  const headerRight = useCallback(
    () => (
      <Pressable onPress={openNewSheet} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('plans.addTrip')}>
        <Ionicons name="add" size={28} color={Colors.primary} />
      </Pressable>
    ),
    [openNewSheet],
  );

  // ─── Render ───────────────────────────────────────────────────────────────

  if (loading) return null;

  return (
    <>
      <Stack.Screen options={{ title: t('nav.planTrips'), headerRight }}></Stack.Screen>

      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
      >
        {ahead.length === 0 ? (
          <EmptyState
            inline
            icons={[{ name: 'compass', color: '#A6B4C2' }, { name: 'airplane', color: '#4DC1FF' }, { name: 'map', color: '#A6B4C2' }]}
            title={t(past.length > 0 ? 'album.nextTitle' : 'plans.noJourneysTitle')}
            subtitle={t('plans.noJourneysSub')}
            primary={{ label: t('plans.createTrip'), icon: 'add-circle-outline', onPress: () => router.push('/(tabs)/(plans)/create') }}
          />
        ) : (
          ahead.map((j) => (
            <JourneyCard
              key={j.id}
              journey={{
                ...j,
                leg_count: (j.leg_count as number) ?? 0,
                first_start: j.first_start ?? null,
                last_end: j.last_end ?? null,
                countries: j.countries ?? null,
              }}
              onLongPress={() => openMenu(j)}
            />
          ))
        )}

          {/* ── Finished trips ── */}
          {past.length > 0 && (
            <>
              <View style={[styles.featSection, styles.featHead]}>
                <View style={styles.featHeadText}>
                  <Text style={styles.featSectionTitle}>{t('album.title')}</Text>
                  <Text style={styles.featSectionSub}>
                    {t(past.length === 1 ? 'album.summaryOne' : 'album.summaryMany', { count: past.length, days: daysOnTheRoad(past) })}
                  </Text>
                </View>
                {past.length > 1 && (
                  <Pressable onPress={openAlbum} hitSlop={12} accessibilityRole="button" style={({ pressed }) => [styles.featAll, pressed && { opacity: 0.5 }]}>
                    <Text style={styles.featAllText}>{t('album.all')}</Text>
                    <Ionicons name="chevron-forward" size={15} color={Colors.text} />
                  </Pressable>
                )}
              </View>
              {past.length === 1 ? (
                <TripPoster journey={past[0]} width={posterWidth} onLongPress={openMenu} />
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.bleed}
                  contentContainerStyle={styles.bleedContent}
                  decelerationRate="fast"
                  snapToInterval={posterWidth + POSTER_GAP}
                  snapToAlignment="start"
                >
                  {past.slice(0, ALBUM_ROW).map((j) => (
                    <TripPoster key={j.id} journey={j} width={posterWidth} onLongPress={openMenu} />
                  ))}
                </ScrollView>
              )}
            </>
          )}

          {/* ── Destination guides ── */}
          <View style={styles.featSection}>
            <Text style={styles.featSectionTitle}>{t('plans.destinationGuides')}</Text>
            <Text style={styles.featSectionSub}>{t('plans.guidesSub')}</Text>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.bleed}
            contentContainerStyle={styles.bleedContent}
            decelerationRate="fast"
            snapToInterval={POSTER_WIDTH + POSTER_GAP}
            snapToAlignment="start"
          >
            {GUIDES.map((guide) => (
              <GuideCard
                key={guide.id}
                guide={guide}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  router.push({ pathname: '/(tabs)/(plans)/guide', params: { id: guide.id } } as any);
                }}
              />
            ))}
          </ScrollView>
      </ScrollView>

    </>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  content: {
    padding: 16,
    paddingBottom: 100,
    gap: 12,
  },
  // ─── Skeleton ───

  // ─── Inline empty state ───

  // ─── Card ───
  cardTouchable: {
    borderRadius: listCardStyles.shell.borderRadius,
    overflow: 'hidden',
  },
  card: {
    ...listCardStyles.shell,
  },
  cardFallback: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  flagsRow: {
    ...listCardStyles.top,
    justifyContent: 'flex-start',
    flexWrap: 'wrap',
    gap: 4,
  },
  flagMore: {
    ...Typography.cardMeta,
    fontWeight: '600',
  },
  cardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    flexWrap: 'wrap',
  },
  cardDateRange: listCardStyles.meta,
  cardMetaDot: listCardStyles.meta,
  cardMetaText: listCardStyles.meta,
  // ─── Featured section ───
  featSection: {
    marginTop: 8,
    marginBottom: 12,
  },
  featHead: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 },
  featHeadText: { flex: 1 },
  featAll: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  featAllText: { ...Typography.button },
  // The row runs to the screen's edges, past the page's own margin.
  bleed: { marginHorizontal: -16 },
  bleedContent: { gap: POSTER_GAP, paddingHorizontal: 16 },
  featSectionTitle: {
    ...Typography.titleLarge,
    fontSize: FontSize.title3,
    letterSpacing: -0.3,
  },
  featSectionSub: {
    ...Typography.bodySmall,
    color: Colors.textTertiary,
    marginTop: 2,
  },

});
