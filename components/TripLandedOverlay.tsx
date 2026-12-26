import { useCallback, useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';
import Animated, { Easing, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { CloudyButton } from './CloudyButton';
import { Flag } from './Flag';
import { PlaneModel3D } from './PlaneModel3D';
import { TripRouteMap } from './TripRouteMap';
import { Colors } from '../constants/colors';
import { Typography } from '../constants/typography';
import { useTranslation } from '../contexts/LanguageContext';
import type { Journey } from '../lib/database';
import { formatDayRange } from '../lib/days';
import { appLocale } from '../lib/i18n/locale';
import { playCollectSound } from '../lib/sound';
import { journeyCountries, journeyDays, journeyRoute, routeKm } from '../lib/tripPhase';

const PLANE_MS = 1700;
/** The plane is most of the way in when the route starts. */
const ROUTE_DELAY = 700;
/** Map and plane are worth waiting for, but offline the moment comes without them. */
const PATIENCE_MS = 4000;
const ROUTE_MS = 2600;
const FRAME = 8;

/** Large soft masses at the edges, the middle stays clear for the card. As parts of the screen. */
const CLOUDS = [
  { x: 0.05, y: 0.13, rx: 0.42, ry: 0.10, o: 0.75 },
  { x: 0.98, y: 0.24, rx: 0.38, ry: 0.10, o: 0.7 },
  { x: 0.06, y: 0.62, rx: 0.42, ry: 0.12, o: 0.9 },
  { x: 0.96, y: 0.72, rx: 0.42, ry: 0.13, o: 0.95 },
];

/**
 * The moment a trip is over: it lands. The planned route lies there dashed
 * and is flown once more, stop by stop, then the trip goes into the album.
 */
export function TripLandedOverlay({ journey, onClose, onAlbum }: { journey: Journey; onClose: () => void; onAlbum: () => void }) {
  const { t } = useTranslation();
  const { width: W, height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const progress = useSharedValue(still ? 1 : 0);
  const plane = useSharedValue(still ? 1 : 0);

  // The route is flown over the map, not over an empty card, so it waits for both.
  const [mapThere, setMapThere] = useState(false);
  const [planeThere, setPlaneThere] = useState(false);
  const [waited, setWaited] = useState(false);
  const go = waited || (mapThere && planeThere);
  const onMap = useCallback(() => setMapThere(true), []);
  const onPlane = useCallback(() => setPlaneThere(true), []);

  useEffect(() => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const enough = setTimeout(() => setWaited(true), PATIENCE_MS);
    return () => clearTimeout(enough);
  }, []);

  useEffect(() => {
    if (still || !go) return;
    plane.value = withTiming(1, { duration: PLANE_MS, easing: Easing.bezier(0.2, 0.8, 0.2, 1) });
    progress.value = withDelay(ROUTE_DELAY, withTiming(1, { duration: ROUTE_MS, easing: Easing.bezier(0.4, 0, 0.2, 1) }));
    // The touch-down, felt when the last pin is on the map.
    const landed = setTimeout(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium), ROUTE_DELAY + ROUTE_MS);
    return () => clearTimeout(landed);
  }, [go, plane, progress, still]);

  const planeStyle = useAnimatedStyle(() => ({
    transform: [
      // Nose first: the model points left, so it comes in from the right.
      { translateX: (1 - plane.value) * W * 0.8 },
      { translateY: (1 - plane.value) * -110 },
      { scale: 0.7 + 0.3 * plane.value },
    ],
  }));

  const mapW = Math.min(290, W - 84) - 2 * FRAME;
  const mapH = Math.min(330, Math.round(H * 0.39)) - 2 * FRAME;
  const route = journeyRoute(journey);
  const days = journeyDays(journey);
  const stops = journey.leg_count ?? route.length;
  const countries = journeyCountries(journey);
  const facts = [
    { value: days, label: t(days === 1 ? 'album.day' : 'album.days') },
    { value: stops, label: t(stops === 1 ? 'album.city' : 'album.cities') },
    { value: routeKm(route), label: t('album.kilometers') },
  ].filter((f) => f.value > 0);

  return (
    <Modal visible animationType="fade" presentationStyle="overFullScreen" transparent={false} statusBarTranslucent onRequestClose={onClose}>
      <LinearGradient colors={['#3DB6FA', '#7CCFFF', '#D8F0FF', '#FFFFFF']} locations={[0, 0.42, 0.76, 1]} style={styles.root}>
        <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
          <Defs>
            <RadialGradient id="puff" cx="0.5" cy="0.5" r="0.5">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity="1" />
              <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity="0.55" />
              <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          {CLOUDS.map((c, i) => <Ellipse key={i} cx={W * c.x} cy={H * c.y} rx={W * c.rx} ry={H * c.ry} fill="url(#puff)" opacity={c.o} />)}
        </Svg>

        <View style={[styles.page, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 18 }]}>
          <View style={styles.head}>
            <Text style={styles.welcome}>{t('album.welcomeBack')}</Text>
            <Text style={styles.title} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>{journey.title}</Text>
          </View>

          <View>
            <View style={styles.card}>
              <View style={styles.map}>
                <TripRouteMap route={route} width={mapW} height={mapH} insets={{ top: 78, bottom: 62, left: 34, right: 34 }} bold progress={progress} onPicture={onMap} />
              </View>
              {journey.first_start && journey.last_end && (
                <View style={styles.chip}>
                  {countries.slice(0, 3).map((code) => <Flag key={code} code={code} size={14} />)}
                  <Text style={styles.chipText}>{formatDayRange(journey.first_start, journey.last_end)}</Text>
                </View>
              )}
            </View>
            <Animated.View style={[styles.plane, planeStyle]} pointerEvents="none">
              <PlaneModel3D width={280} height={200} cameraZ={9} onReady={onPlane} />
            </Animated.View>
          </View>

          <View style={styles.facts}>
            {(go || still) && facts.map((f, i) => (
              <Animated.View key={f.label} style={styles.fact} entering={FadeInDown.delay(ROUTE_DELAY + ROUTE_MS - 500 + i * 140).duration(450)}>
                <Text style={styles.factValue}>{f.value.toLocaleString(appLocale())}</Text>
                <Text style={styles.factLabel}>{f.label}</Text>
              </Animated.View>
            ))}
          </View>

          <CloudyButton
            onPress={() => {
              playCollectSound();
              onAlbum();
            }}
          >
            <View style={styles.cta}>
              <Ionicons name="albums" size={20} color={Colors.cloudyButtonText} />
              <Text style={styles.ctaText}>{t('album.toAlbum')}</Text>
            </View>
          </CloudyButton>
        </View>
      </LinearGradient>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  page: { flex: 1, alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24 },
  head: { alignItems: 'center', gap: 4, alignSelf: 'stretch' },
  welcome: { ...Typography.button, color: Colors.cloudyButtonText },
  title: { ...Typography.brandDisplay, color: Colors.cloudyButtonText, textAlign: 'center' },
  card: {
    padding: FRAME,
    borderRadius: 30,
    borderCurve: 'continuous',
    backgroundColor: Colors.white,
    transform: [{ rotate: '-3deg' }],
    shadowColor: '#0B3D6E',
    shadowOpacity: 0.28,
    shadowRadius: 26,
    shadowOffset: { width: 0, height: 20 },
    elevation: 12,
  },
  map: { borderRadius: 22, borderCurve: 'continuous', overflow: 'hidden' },
  chip: {
    position: 'absolute',
    left: FRAME + 12,
    bottom: FRAME + 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  chipText: { ...Typography.labelStrong, color: Colors.cloudyButtonText },
  plane: { position: 'absolute', top: -108, right: -62 },
  // Holds its height while the numbers are still to come.
  facts: { flexDirection: 'row', alignSelf: 'stretch', minHeight: 54 },
  fact: { flex: 1, alignItems: 'center', gap: 2 },
  factValue: { ...Typography.tileNumber, color: Colors.cloudyButtonText },
  factLabel: { ...Typography.tileLabel, color: Colors.cloudyButtonText },
  cta: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  ctaText: { ...Typography.titleSmall, fontWeight: '700', color: Colors.cloudyButtonText },
});
