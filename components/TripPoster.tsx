import { StyleSheet, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { POSTER_HEIGHT, PosterCard } from './PosterCard';
import { TripRouteMap } from './TripRouteMap';
import type { Journey } from '../lib/database';
import { formatMonthYearShort } from '../lib/days';
import { journeyCountries, journeyDays, journeyRoute } from '../lib/tripPhase';
import { useTranslation } from '../contexts/LanguageContext';

/** The route stands to the right of flags and title. */
const INSETS = { top: 28, bottom: 60, left: 140, right: 40 };
/** In a row the next trip looks in from the right by this much, else nobody knows to swipe. */
const PEEK = 24;

/** A finished trip takes the whole width of the page, also when it is one of many. */
export function useTripPosterWidth(inRow = false): number {
  const { width } = useWindowDimensions();
  return width - 32 - (inRow ? PEEK : 0);
}

/**
 * A finished trip as a poster: its map with the route flown, the name, how
 * long and when. The same card as the guides below it in the Plan tab.
 */
export function TripPoster({
  journey,
  width,
  onPress,
  onLongPress,
}: {
  journey: Journey;
  width: number;
  /** Instead of opening the trip right here. */
  onPress?: () => void;
  onLongPress?: (journey: Journey) => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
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
      height={POSTER_HEIGHT}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        if (onPress) onPress();
        else router.push({ pathname: '/(tabs)/(plans)/[id]', params: { id: String(journey.id) } });
      }}
      onLongPress={onLongPress && (() => onLongPress(journey))}
    >
      <TripRouteMap route={journeyRoute(journey)} width={width} height={POSTER_HEIGHT} insets={INSETS} />
      {/* A map is brighter than a photo. Only the corner with the text: across
          the whole width it would be a black bar over the route. */}
      <LinearGradient
        colors={['rgba(8,30,54,0.92)', 'rgba(8,30,54,0.6)', 'rgba(8,30,54,0)']}
        locations={[0, 0.4, 1]}
        start={{ x: 0, y: 1 }}
        end={{ x: 0.5, y: 0.3 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
    </PosterCard>
  );
}
