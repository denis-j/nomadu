import { StyleSheet, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { POSTER_GAP, POSTER_HEIGHT, POSTER_WIDTH, PosterCard } from './PosterCard';
import { TripRouteMap } from './TripRouteMap';
import type { Journey } from '../lib/database';
import { formatMonthYearShort } from '../lib/days';
import { journeyCountries, journeyDays, journeyRoute } from '../lib/tripPhase';
import { useTranslation } from '../contexts/LanguageContext';

/** Flags above the route, the title below it. */
const INSETS = { top: 46, bottom: 66, left: 24, right: 24 };
/** The wide card has room beside flags and title, so the route stands to the right of them. */
const WIDE_INSETS = { top: 28, bottom: 60, left: 140, right: 40 };

/** A single finished trip takes the whole width: alone in a row of posters it looks like something is missing. */
export function useWidePosterSize(): { width: number; height: number } {
  const { width } = useWindowDimensions();
  return { width: width - 32, height: POSTER_HEIGHT };
}

/** On the album page the posters fill the width: two to a row on a phone, in the shape they have in the Plan tab. */
export function useAlbumPosterSize(): { width: number; height: number } {
  const { width: screen } = useWindowDimensions();
  const columns = Math.max(2, Math.floor((screen - 32 + POSTER_GAP) / (200 + POSTER_GAP)));
  const width = Math.floor((screen - 32 - POSTER_GAP * (columns - 1)) / columns);
  return { width, height: Math.round((width * POSTER_HEIGHT) / POSTER_WIDTH) };
}

/**
 * A finished trip as a poster: its map with the route flown, the name, how
 * long and when. The same card as the guides below it in the Plan tab.
 */
export function TripPoster({
  journey,
  width = POSTER_WIDTH,
  height = POSTER_HEIGHT,
  onLongPress,
}: {
  journey: Journey;
  width?: number;
  height?: number;
  onLongPress: (journey: Journey) => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const wide = width > height;
  const days = journeyDays(journey);
  const meta = [t(days === 1 ? 'album.dayOne' : 'album.dayMany', { count: days }), journey.last_end ? formatMonthYearShort(journey.last_end) : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <PosterCard
      countries={journeyCountries(journey)}
      title={journey.title}
      meta={meta}
      width={width}
      height={height}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        router.push({ pathname: '/(tabs)/(plans)/[id]', params: { id: String(journey.id) } });
      }}
      onLongPress={() => onLongPress(journey)}
    >
      <TripRouteMap route={journeyRoute(journey)} width={width} height={height} insets={wide ? WIDE_INSETS : INSETS} />
      {/* A map is brighter than a photo and carries lettering of its own right under the last line. */}
      {wide ? (
        // Only the corner with the text: across the whole width it would be a black bar over the route.
        <LinearGradient
          colors={['rgba(8,30,54,0.92)', 'rgba(8,30,54,0.6)', 'rgba(8,30,54,0)']}
          locations={[0, 0.4, 1]}
          start={{ x: 0, y: 1 }}
          end={{ x: 0.5, y: 0.3 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
      ) : (
        <LinearGradient
          colors={['rgba(8,30,54,0)', 'rgba(8,30,54,0.88)']}
          locations={[0, 0.6]}
          style={styles.ground}
          pointerEvents="none"
        />
      )}
    </PosterCard>
  );
}

const styles = StyleSheet.create({
  ground: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 72 },
});
