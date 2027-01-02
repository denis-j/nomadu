import { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { CloudyButton } from '../../components/CloudyButton';
import { MissingRoute } from '../../components/MissingRoute';
import { POSTER_HEIGHT } from '../../components/PosterCard';
import { TripPoster } from '../../components/TripPoster';
import { Colors } from '../../constants/colors';
import { Typography } from '../../constants/typography';
import { useTranslation } from '../../contexts/LanguageContext';
import { useJourneys } from '../../hooks/useJourneys';
import { playCollectSound } from '../../lib/sound';

/**
 * A trip is over: a small sheet over whatever tab the app opened on, with the
 * trip's poster as it now lies in the album. Opened once by TripLandedGate.
 */
export default function LandedSheet() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { journeys, loading } = useJourneys();
  const trip = journeys.find((j) => String(j.id) === id);
  // Measured: a low sheet stands in from the edges of the screen.
  const [width, setWidth] = useState(0);

  useEffect(() => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }, []);

  // The Plan tab first, so that the page has one to go back to.
  const leaveTo = (page: Href) => {
    router.back();
    router.navigate('/(tabs)/(plans)');
    setTimeout(() => router.push(page), 350);
  };

  if (!loading && !trip) return <MissingRoute title={t('tripEntry.trip')} message={t('tripEntry.gone')} />;

  return (
    // iOS adds the room for the home indicator to a sheet that fits its content.
    <View style={[styles.sheet, { paddingBottom: 8 + (Platform.OS === 'ios' ? 0 : insets.bottom) }]}>
      <View style={styles.head}>
        <Text style={styles.title}>{t('album.welcomeBack')}</Text>
        <Text style={styles.sub}>{t('album.landedSub')}</Text>
      </View>
      {/* Holds its height from the start: the sheet is as tall as what is in it. */}
      <View style={styles.poster} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
        {trip && width > 0 && (
          <TripPoster
            journey={trip}
            width={width}
            onPress={() => leaveTo({ pathname: '/(tabs)/(plans)/[id]', params: { id: String(trip.id) } })}
          />
        )}
      </View>
      <CloudyButton
        onPress={() => {
          playCollectSound();
          leaveTo('/(tabs)/(plans)/album');
        }}
      >
        <View style={styles.cta}>
          <Ionicons name="albums" size={20} color={Colors.cloudyButtonText} />
          <Text style={styles.ctaText}>{t('album.toAlbum')}</Text>
        </View>
      </CloudyButton>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { paddingTop: 34, gap: 20 },
  head: { alignItems: 'center', gap: 4, paddingHorizontal: 24 },
  title: { ...Typography.displayMedium, textAlign: 'center' },
  sub: { ...Typography.bodyMedium, color: Colors.textSecondary, textAlign: 'center' },
  poster: { height: POSTER_HEIGHT, marginHorizontal: 16 },
  cta: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  ctaText: { ...Typography.titleSmall, fontWeight: '700', color: Colors.cloudyButtonText },
});
