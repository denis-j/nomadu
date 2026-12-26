import { StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Flag } from './Flag';
import { TripRouteMap } from './TripRouteMap';
import { Colors } from '../constants/colors';
import { Typography, FontSize } from '../constants/typography';
import type { Journey } from '../lib/database';
import { formatMonthYearShort } from '../lib/days';
import { journeyCountries, journeyDays, journeyRoute } from '../lib/tripPhase';
import { useTranslation } from '../contexts/LanguageContext';

export const POSTER_GAP = 12;
const MAX_FLAGS = 4;
/** Flags above the route, the title below it. */
const INSETS = { top: 48, bottom: 84, left: 26, right: 26 };

/** Two to a row on a phone, more where there is room. One size everywhere, so each map is drawn once. */
export function usePosterSize(): { width: number; height: number } {
  const { width: screen } = useWindowDimensions();
  const columns = Math.max(2, Math.floor((screen - 32 + POSTER_GAP) / (200 + POSTER_GAP)));
  const width = Math.floor((screen - 32 - POSTER_GAP * (columns - 1)) / columns);
  return { width, height: Math.round(width * 1.28) };
}

/**
 * A finished trip as a poster: its map with the route flown, the name, how
 * long and when. The sibling of the guide posters next to it in the Plan tab.
 */
export function TripPoster({ journey, onLongPress }: { journey: Journey; onLongPress: (journey: Journey) => void }) {
  const { t } = useTranslation();
  const router = useRouter();
  const size = usePosterSize();
  const countries = journeyCountries(journey);
  const days = journeyDays(journey);
  const meta = [t(days === 1 ? 'album.dayOne' : 'album.dayMany', { count: days }), journey.last_end ? formatMonthYearShort(journey.last_end) : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <TouchableOpacity
      style={[styles.card, size]}
      activeOpacity={0.9}
      accessibilityRole="button"
      accessibilityLabel={`${journey.title}, ${meta}`}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        router.push({ pathname: '/(tabs)/(plans)/[id]', params: { id: String(journey.id) } });
      }}
      onLongPress={() => onLongPress(journey)}
    >
      <TripRouteMap route={journeyRoute(journey)} width={size.width} height={size.height} insets={INSETS} />
      {/* Navy like the sky's text, not black: the map stays a map underneath. */}
      <LinearGradient
        colors={['rgba(4,30,60,0)', 'rgba(4,30,60,0.8)', 'rgba(4,30,60,0.97)']}
        locations={[0.45, 0.85, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <View style={styles.flags}>
        {countries.slice(0, MAX_FLAGS).map((code) => <Flag key={code} code={code} size={18} />)}
        {countries.length > MAX_FLAGS && <Text style={styles.more}>+{countries.length - MAX_FLAGS}</Text>}
      </View>
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={2}>{journey.title}</Text>
        <Text style={styles.meta} numberOfLines={1}>{meta}</Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: Colors.surfaceSecondary },
  flags: { position: 'absolute', top: 10, left: 10, right: 10, flexDirection: 'row', alignItems: 'center', gap: 5 },
  more: { ...Typography.caption, fontWeight: '700', color: Colors.cloudyButtonText },
  text: { position: 'absolute', left: 12, right: 12, bottom: 11, gap: 2 },
  title: { ...Typography.titleSmall, fontSize: FontSize.body, fontWeight: '700', color: Colors.white },
  meta: { ...Typography.caption, fontWeight: '600', color: Colors.whiteAlpha75, fontVariant: ['tabular-nums'] },
});
