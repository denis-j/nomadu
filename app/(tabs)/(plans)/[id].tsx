import React, { Children, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Animated, {
  Extrapolation, interpolate,
  useSharedValue, useAnimatedStyle,
  withTiming, withSpring,
  FadeIn, FadeOut,
  type SharedValue,
} from 'react-native-reanimated';
import {
  ActivityIndicator,
  Alert,
  LayoutAnimation,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import Ionicons from '@expo/vector-icons/Ionicons';
import RNMapView, { Marker, Polyline, PROVIDER_DEFAULT } from 'react-native-maps';
import * as Haptics from 'expo-haptics';
import { useJourney } from '../../../hooks/useJourney';
import { useJourneyDocuments } from '../../../hooks/useJourneyDocuments';
import { useTripVisaSuggestions, useVisasFromTrips } from '../../../hooks/useVisaSuggestions';
import { useJourneyAccommodations } from '../../../hooks/useAccommodations';
import { bedCount, isBooked } from '../../../lib/stayPlan';
import { consumePendingActivities, consumePendingStay } from '../../../lib/accommodationBridge';
import { useJourneyActivities } from '../../../hooks/useActivities';
import { myTravellerId, useJourneyExpenses } from '../../../hooks/useExpenses';
import { ACTIVITIES_UI } from '../../../lib/activityModel';
import { openBalances, tileAmount, tripTotals } from '../../../lib/expenseModel';
import { bedText } from '../../../components/stayText';
import type { LocalAccommodation } from '../../../lib/accommodations';
import { TripFacts } from '../../../components/TripFacts';
import { TripRouteMap } from '../../../components/TripRouteMap';
import { isPastTrip } from '../../../lib/tripPhase';
import { DocumentsEntryTile, EntryGrid, EntryTile } from '../../../components/JourneyDocuments';
import { ACTIVITIES_ICON } from '../../../components/activities/visuals';
import { GlassDisc } from '../../../components/GlassDisc';
import { AvatarStack, avatarPeople, avatarStackWidth, type AvatarPerson } from '../../../components/TravellerAvatars';
import { TravellersContent } from '../../../components/TravellersContent';
import { CHIP_OPEN, useChipMorph } from '../../../hooks/useChipMorph';
import { renameTrip } from '../../../lib/renameTrip';
import { warmUpInvite } from '../../../lib/sharing';
import { useAuth } from '../../../hooks/useAuth';
import { useCloudRefresh } from '../../../hooks/useCloudRefresh';
import { EmptyState } from '../../../components/EmptyState';
import { Colors } from '../../../constants/colors';
import { Typography, FontSize } from '../../../constants/typography';
import {
  Journey, JourneyLeg, TransportType,
  parseDate,
  getAllTripsRaw,
  getJourneyWithLegs,
  reorderJourneyLegs,
} from '../../../lib/database';
import { showActionSheet } from '../../../lib/actionSheet';
import { deleteJourneyWithDocuments } from '../../../lib/documents';
import { inviteFriends, leaveTrip, stopSharing } from '../../../lib/shareActions';
import { getCitizenship, getHasFixedResidence } from '../../../lib/onboarding';
import { calculateAllVisaStatuses } from '../../../lib/visaCalculations';
import { stopVisaChip, stopVisaRow, visasAlongTrip, type StopVisa, type TripVisaInput } from '../../../lib/tripVisa';
import { getAllUserVisas } from '../../../lib/userVisas';
import { calculateAllTaxStatuses, TaxStatus } from '../../../lib/taxCalculations';
import { chainDates, countDays, fromYmd, toYmd, formatDayRange } from '../../../lib/days';
import { getCountryCode } from '../../../utils/geography';
import { useTranslation } from '../../../contexts/LanguageContext';
import { activeLanguage } from '../../../lib/i18n/locale';

type TFunc = (key: string, params?: Record<string, string | number>) => string;
import { Flag } from '../../../components/Flag';
import { listCardStyles } from '../../../components/ListCard';
import { suggestNextStops, StopSuggestion } from '../../../lib/ai';
import { cachedMapSnapshot, storeMapSnapshot } from '../../../lib/mapSnapshot';
import { Image } from 'expo-image';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DraggableFlatList, { RenderItemParams, ScaleDecorator } from 'react-native-draggable-flatlist';
import { getCitizenshipCache, getTaxStatusesCache, getVisaInputsCache } from '../../../lib/prefetch';
import { errorText } from '../../../lib/i18n/errorText';
import { showToast } from '../../../lib/toast';
import { LinearGradient } from 'expo-linear-gradient';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { MissingRoute } from '../../../components/MissingRoute';
import { FormCard, FormField } from '../../../components/FormField';

const hasGlass = isLiquidGlassAvailable();

// ─── Morph Text (crossfade on value change) ──────────────────────────────────

/**
 * Text that cross-fades when its content changes.
 *
 * The comparison runs on the flattened string, not on the `children` prop.
 * JSX like `{days}d` or `{from} – {to}` hands over a fresh array on every
 * render, so comparing the prop by reference reported a change every time the
 * parent re-rendered and replayed the 350ms fade even though the text was
 * identical. Two of the three call sites on this screen were doing exactly
 * that.
 */
function MorphText({ children, style }: { children: React.ReactNode; style?: any }) {
  const text = Children.toArray(children).join('');
  const opacity = useSharedValue(1);
  const [displayed, setDisplayed] = useState(text);
  const prevRef = useRef(text);

  useEffect(() => {
    if (text !== prevRef.current) {
      // Fade out, swap text, fade in
      opacity.value = withTiming(0, { duration: 150 });
      const t = setTimeout(() => {
        setDisplayed(text);
        prevRef.current = text;
        opacity.value = withTiming(1, { duration: 200 });
      }, 150);
      return () => clearTimeout(t);
    }
  }, [text]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return (
    <Animated.Text style={[style, animStyle]}>{displayed}</Animated.Text>
  );
}

// ─── Transport config ─────────────────────────────────────────────────────────

const TRANSPORTS: { type: TransportType; icon: string; label: string }[] = [
  { type: 'flight', icon: 'airplane',      label: 'Flight' },
  { type: 'train',  icon: 'train-outline', label: 'Train'  },
  { type: 'car',    icon: 'car-outline',   label: 'Car'    },
  { type: 'bus',    icon: 'bus-outline',   label: 'Bus'    },
  { type: 'ferry',  icon: 'boat-outline',  label: 'Ferry'  },
  { type: 'walk',   icon: 'walk-outline',  label: 'Walk'   },
];

function transportIcon(t: TransportType): string {
  return TRANSPORTS.find((x) => x.type === t)?.icon ?? 'airplane';
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** What the visa chips are computed from and the tax statuses, as last read, per account (see the effect in the screen). */
const lastVisaTax = new Map<string, { visa: TripVisaInput; tax: TaxStatus[] }>();
const NO_VISA_INPUT: TripVisaInput = { trips: [], visas: [], citizenshipCode: null };

/**
 * Where a suggested stop would actually land: the day after the trip's last
 * stop, for as long as the model proposed. The model's own dates are only a
 * guess about the trip's end, and the chain decides anyway.
 */
function chainedSuggestion(s: StopSuggestion, legs: JourneyLeg[]): StopSuggestion {
  const last = legs[legs.length - 1];
  if (!last) return s;
  const days = legDays(s.startDate, s.endDate);
  const start = fromYmd(last.end_date);
  start.setDate(start.getDate() + 1);
  const end = new Date(start);
  end.setDate(end.getDate() + days - 1);
  return { ...s, startDate: toYmd(start), endDate: toYmd(end) };
}

function legDays(start: string, end: string): number {
  const s = parseDate(start);
  const e = parseDate(end);
  return Math.max(1, Math.round((e.getTime() - s.getTime()) / 86_400_000) + 1);
}

// ─── Journey Map Card ─────────────────────────────────────────────────────────

const MAP_HEIGHT = 360;
/** What the list keeps free for the tab bar: with the insets off, nothing else does. */
const IOS_TAB_BAR = Platform.OS === 'ios' ? 83 : 0;

/**
 * Sits in front of the list so react-native-screens does not find it.
 *
 * Under native tabs the library looks down the first child of every screen
 * and turns a scroll view's contentInsetAdjustmentBehavior "never" into
 * "automatic". Left to that, iOS bounced this page to a stale inset once a
 * screen with a navigation bar had been pushed and popped: the list settled
 * 54pt too low and then snapped up.
 */
function ScrollViewShield() {
  return <View collapsable={false} pointerEvents="none" style={styles.scrollViewShield} />;
}
/** Breathing room under the lowest pin. */
const MAP_CHIP_ZONE = 36;
/** Span shown around a single stop: the city and its surroundings, not the continent. */
const SINGLE_STOP_DELTA = 1.2;
/** Bump when the drawing changes (route style, padding) so old pictures are not reused. */
const SNAPSHOT_STYLE = 'v9';
const MAP_PIN = require('../../../assets/icons/map-pin.png');

/**
 * A picture of the route, not a map.
 *
 * The live MKMapView is only mounted until MKMapSnapshotter has drawn it once
 * (pins and dashed route included); from then on the card is an image, cached
 * per set of stops, so scrolling the itinerary costs nothing and reopening the
 * trip shows the map instantly. If the snapshot fails (offline) the live map
 * stays as the fallback.
 *
 * Styled like the Map tab: the standard map and Apple's marker (redrawn as an
 * image, the native one does not survive the snapshotter). The transparent
 * header covers the top, so a lone stop is centred below it and several are
 * fitted into the visible window.
 */
function JourneyMapCard({ legs, headerHeight, onPress }: { legs: JourneyLeg[]; headerHeight: number; onPress: () => void }) {
  const { t } = useTranslation();
  // The list starts at the very top of the screen on both platforms (see
  // ScrollViewShield); the map is pulled up from there, under the bar.
  const listTop = useSafeAreaInsets().top;
  const mapRef = useRef<RNMapView>(null);

  const coordLegs = useMemo(
    () => legs.filter((l) => l.latitude != null && l.longitude != null),
    [legs],
  );
  const coords = useMemo(
    () => coordLegs.map((l) => ({ latitude: l.latitude as number, longitude: l.longitude as number })),
    [coordLegs],
  );
  const coordsKey = coords.map((c) => `${c.latitude},${c.longitude}`).join('|');
  const cacheKey = `${SNAPSHOT_STYLE}|${Math.round(headerHeight)}|${coordsKey}`;

  const [snapshot, setSnapshot] = useState<string | null>(() => (coords.length ? cachedMapSnapshot(cacheKey) : null));
  const [ready, setReady] = useState(false);
  const [live, setLive] = useState(false);
  // Only a picture taken just now fades in; one from the cache is simply there.
  const [fresh, setFresh] = useState(false);

  // A new set of stops (and, on opening, the stops arriving at all) looks
  // the picture up in the same render. An effect did it a frame later: the
  // live map and its spinner showed for a frame, then the cached picture
  // faded in, and the glass header over it flickered with every change.
  const [shownFor, setShownFor] = useState(cacheKey);
  if (shownFor !== cacheKey) {
    setShownFor(cacheKey);
    setSnapshot(coords.length ? cachedMapSnapshot(cacheKey) : null);
    setReady(false);
    setLive(false);
    setFresh(false);
  }

  const initialRegion = useMemo(() => {
    if (coords.length === 0) return undefined;
    const lats = coords.map((c) => c.latitude);
    const lngs = coords.map((c) => c.longitude);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const latDelta = Math.max(SINGLE_STOP_DELTA, (maxLat - minLat) * 1.6);
    const lngDelta = Math.max(SINGLE_STOP_DELTA, (maxLng - minLng) * 1.6);
    // Shift the centre so the pin lands mid-way in the uncovered part.
    const shift = latDelta * ((headerHeight - MAP_CHIP_ZONE) / 2) / MAP_HEIGHT;
    return {
      latitude: (minLat + maxLat) / 2 + shift,
      longitude: (minLng + maxLng) / 2,
      latitudeDelta: latDelta,
      longitudeDelta: lngDelta,
    };
  }, [coordsKey, headerHeight]);

  useEffect(() => {
    if (!ready || snapshot || live) return;
    const map = mapRef.current;
    if (!map) return;
    if (coords.length > 1) {
      map.fitToCoordinates(coords, {
        edgePadding: { top: headerHeight + 28, bottom: MAP_CHIP_ZONE + 16, left: 48, right: 48 },
        animated: false,
      });
    }
    // The snapshotter renders its own tiles; it only needs the final region.
    // It has to be passed explicitly: left out, the bridge sends an empty
    // object, which the native side reads as 0°/0° and draws open ocean.
    const t = setTimeout(async () => {
      try {
        const b = await map.getMapBoundaries();
        // A view across the date line (Tokyo and New York on one trip) has
        // its east edge west of its west edge; the raw difference is then
        // negative and MapKit throws a native exception on it, which takes
        // the whole app down. Measure the span the long way round instead.
        let longitudeDelta = b.northEast.longitude - b.southWest.longitude;
        let longitude = (b.northEast.longitude + b.southWest.longitude) / 2;
        if (longitudeDelta < 0) {
          longitudeDelta += 360;
          longitude = b.southWest.longitude + longitudeDelta / 2;
          if (longitude > 180) longitude -= 360;
        }
        const region = {
          latitude: (b.northEast.latitude + b.southWest.latitude) / 2,
          longitude,
          latitudeDelta: b.northEast.latitude - b.southWest.latitude,
          longitudeDelta,
        };
        if (!(region.latitudeDelta > 0) || !(region.longitudeDelta > 0) || region.longitudeDelta > 360) {
          throw new Error(`unusable map region ${JSON.stringify(region)}`);
        }
        const path = await map.takeSnapshot({ region, format: 'png', quality: 1, result: 'file' });
        setFresh(true);
        setSnapshot(storeMapSnapshot(cacheKey, path));
      } catch (err) {
        console.warn('[JourneyMap] snapshot failed, keeping the live map:', err);
        setLive(true);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [ready, snapshot, live, cacheKey, headerHeight]);

  if (coords.length === 0 || !initialRegion) return null;

  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t('trip.openRouteMap')} style={[styles.mapCard, { marginTop: listTop - headerHeight }]}>
      {snapshot ? (
        <Image source={{ uri: snapshot }} style={styles.map} contentFit="cover" transition={fresh ? 180 : 0} />
      ) : (
        <>
          <RNMapView
            ref={mapRef}
            style={styles.map}
            provider={PROVIDER_DEFAULT}
            initialRegion={initialRegion}
            // Google Maps (Android) is ready before its tiles are drawn, and a
            // snapshot taken then is an empty grey grid that stays cached.
            {...(Platform.OS === 'android'
              ? { onMapLoaded: () => setReady(true) }
              : { onMapReady: () => setReady(true) })}
            scrollEnabled={false}
            zoomEnabled={false}
            rotateEnabled={false}
            pitchEnabled={false}
            mapType="standard"
          >
            {coords.length > 1 && (
              <Polyline
                coordinates={coords}
                strokeColor="rgba(0,0,0,0.45)"
                strokeWidth={1.5}
                lineDashPattern={[4, 6]}
              />
            )}
            {coordLegs.map((leg) => (
              <Marker
                key={leg.id}
                coordinate={{ latitude: leg.latitude as number, longitude: leg.longitude as number }}
                // Own pin image: the snapshotter draws images cleanly, while
                // Apple's balloon annotation comes out as a black square.
                image={MAP_PIN}
                anchor={{ x: 0.5, y: 1 }}
              />
            ))}
          </RNMapView>
          {!live && (
            <View pointerEvents="none" style={styles.mapPlaceholder}>
              <ActivityIndicator color={Colors.textTertiary} />
            </View>
          )}
        </>
      )}
      {/* A whisper of the background behind the header, for the title over sea. */}
      <LinearGradient
        pointerEvents="none"
        colors={[Colors.background + 'B3', Colors.background + '00']}
        style={[styles.mapFade, { height: headerHeight + 16 }]}
      />
    </Pressable>
  );
}

/**
 * The map of a finished trip: same place, same tap, but the route was flown,
 * so it is the solid arc of the album's posters instead of the dashed plan.
 */
function FlownMapCard({ route, headerHeight, onPress }: { route: { latitude: number; longitude: number }[]; headerHeight: number; onPress: () => void }) {
  const { t } = useTranslation();
  const listTop = useSafeAreaInsets().top;
  const { width } = useWindowDimensions();
  if (route.length === 0) return null;
  // The part of the picture above the screen's edge, then the bar: the
  // northernmost stop must not end up behind the title.
  const covered = Math.round(2 * headerHeight - listTop);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t('trip.openRouteMap')} style={[styles.mapCard, { marginTop: listTop - headerHeight }]}>
      <TripRouteMap route={route} width={width} height={MAP_HEIGHT} insets={{ top: covered + 16, bottom: MAP_CHIP_ZONE, left: 48, right: 48 }} bold />
      <LinearGradient
        pointerEvents="none"
        colors={[Colors.background + 'B3', Colors.background + '00']}
        style={[styles.mapFade, { height: headerHeight + 16 }]}
      />
    </Pressable>
  );
}

/** The bar's height; the discs and the chip are as tall as this. */
const BAR_H = 44;
/** The faces inside the closed chip. */
const FACE = 22;

/**
 * The header title as the Map tab's glass chip, and like the Map tab's chip
 * it morphs: a tap and the capsule widens and grows downward into the
 * travellers panel, the title row staying where it is at the top, the
 * faces and the invite fading in underneath. The movement itself is shared
 * with the map (useChipMorph).
 *
 * Lives in the screen rather than the native header, because a header title
 * cannot grow past the bar; the bar's back and add buttons are drawn here
 * too, as glass discs, so the row reads as one header.
 *
 * Fixed height and a minimum width from the first frame, and no text until
 * the journey is loaded: the capsule must not grow from a one-line "Trip" to
 * two lines a moment later, that moved the whole header centre.
 */
function TripMorphChip({
  journeyId,
  journey,
  title,
  legs,
  ready,
  owner,
  people,
  open,
  onToggle,
  onLongPress,
  onChanged,
  maxWidth,
}: {
  journeyId: number;
  journey: Journey | null;
  title: string;
  legs: JourneyLeg[];
  ready: boolean;
  /** Whose trip this is, when it is a friend's. */
  owner: string | null;
  people: AvatarPerson[];
  open: boolean;
  onToggle: () => void;
  onLongPress: () => void;
  onChanged: () => Promise<unknown>;
  /** Room between the two discs when closed; the screen's width minus 32 when open. */
  maxWidth: { closed: number; open: number };
}) {
  const { t } = useTranslation();
  const span = tripSpan(legs, t);
  const [chipWidth, setChipWidth] = useState(0);
  const { progress, pressStyle, onPressIn, onPressOut } = useChipMorph(open);
  // The panel is laid out before the first tap, a moment after the page has
  // come in: loaded on opening, its height arrived in the middle of the
  // move and the chip jumped.
  const panelHeight = useSharedValue(0);
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (!ready || mounted) return;
    const timer = setTimeout(() => setMounted(true), open ? 0 : 500);
    return () => clearTimeout(timer);
  }, [ready, mounted, open]);

  // The faces sit on the right edge; the text gets the same room on both
  // sides, so it is centred in the capsule and not in what the faces leave.
  // Two small faces and a "+N": more would push the status line out of
  // the room between the discs.
  const facesWidth = avatarStackWidth(people.length, FACE, 2, 0.35);
  const sidePad = 8 + facesWidth;

  // Measured again when what it holds changes (a renamed trip, a friend
  // joining); kept otherwise, the morph animates from it.
  const contentKey = `${title}|${owner ?? ''}|${span?.status ?? ''}|${facesWidth}`;
  const measuredFor = useRef(contentKey);
  useEffect(() => {
    if (measuredFor.current === contentKey || open) return;
    measuredFor.current = contentKey;
    setChipWidth(0);
  }, [contentKey, open]);

  const containerStyle = useAnimatedStyle(() => ({
    width: chipWidth > 0 ? interpolate(progress.value, [0, 1], [chipWidth, maxWidth.open], Extrapolation.CLAMP) : undefined,
    height: BAR_H + progress.value * panelHeight.value,
    borderRadius: interpolate(progress.value, [0, 1], [BAR_H / 2, 26], Extrapolation.CLAMP),
  }));
  // The small faces hand over to the big ones below as the chip opens.
  const miniFacesStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.3], [1, 0], Extrapolation.CLAMP),
  }));

  return (
    <Animated.View
      style={[styles.morph, !hasGlass && styles.titleChipFallback, containerStyle, pressStyle]}
      onLayout={(e) => {
        // The capsule's natural width, measured once with the text in it.
        if (ready && chipWidth === 0) {
          measuredFor.current = contentKey;
          setChipWidth(Math.min(e.nativeEvent.layout.width, maxWidth.closed));
        }
      }}
    >
      {hasGlass && <GlassView glassEffectStyle="regular" style={StyleSheet.absoluteFill} />}
      <Pressable
        onPress={onToggle}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        onLongPress={onLongPress}
        delayLongPress={350}
        accessibilityRole="header"
        accessibilityState={{ expanded: open }}
        style={[styles.titleChip, { paddingHorizontal: sidePad }]}
      >
        {ready && (
          <>
            <View style={styles.titleChipText}>
              <Text style={styles.titleChipTitle} numberOfLines={1}>{title}</Text>
              <Text style={styles.titleChipSub} numberOfLines={1}>
                {owner ? t('trip.withOwner', { owner }) : span ? span.status : t('trip.noStopsYet')}
              </Text>
            </View>
            {people.length > 0 && (
              <Animated.View style={[styles.titleChipFaces, miniFacesStyle]}>
                <AvatarStack people={people} size={FACE} max={2} overlap={0.35} />
              </Animated.View>
            )}
          </>
        )}
      </Pressable>
      {/* Out of the flow, so it never counts into the capsule's own width; the
          container's animated height reveals it. */}
      {mounted && (
        <View
          style={[styles.morphPanel, { width: maxWidth.open, marginLeft: -maxWidth.open / 2 }]}
          onLayout={(e) => {
            // While open (someone was removed, the trip got shared) the card follows.
            const h = e.nativeEvent.layout.height;
            panelHeight.value = open ? withTiming(h, CHIP_OPEN) : h;
          }}
          pointerEvents={open ? 'auto' : 'none'}
          accessibilityElementsHidden={!open}
          importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
        >
          <TravellersContent journeyId={journeyId} journey={journey} open={open} progress={progress} onChanged={onChanged} onClose={onToggle} />
        </View>
      )}
    </Animated.View>
  );
}

/** Span of the trip and its countries, for the chip and the summary bar. */
function tripSpan(legs: JourneyLeg[], t: (key: string, params?: Record<string, string | number>) => string) {
  if (legs.length === 0) return null;
  const start = legs.reduce((min, l) => (l.start_date < min ? l.start_date : min), legs[0].start_date);
  const end = legs.reduce((max, l) => (l.end_date > max ? l.end_date : max), legs[0].end_date);
  const totalDays = countDays(parseDate(start), parseDate(end));
  const codes: string[] = [];
  for (const l of legs) if (l.country_code && !codes.includes(l.country_code)) codes.push(l.country_code);
  const range = formatDayRange(start, end);

  // What matters while planning: how far away it is, or how far in you are.
  const today = toYmd(new Date());
  let status: string;
  if (today < start) {
    const until = countDays(parseDate(today), parseDate(start)) - 1;
    status = until === 1 ? t('trip.statusTomorrow', { total: totalDays }) : t('trip.statusIn', { n: until, total: totalDays });
  } else if (today > end) {
    status = totalDays === 1 ? t('trip.statusPastOne', { range }) : t('trip.statusPast', { range, total: totalDays });
  } else {
    status = t('trip.statusDayOf', { n: countDays(parseDate(start), parseDate(today)), total: totalDays });
  }
  return { start, end, totalDays, codes, range, status };
}

/**
 * The page's ground behind the clock and the bar once the map has scrolled
 * away: this screen has no native header to do it, and the text of the cards
 * ran straight through the status bar.
 */
function BarFade({ scrollY, from, height }: { scrollY: SharedValue<number>; from: number; height: number }) {
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [from, from + 60], [0, 1], Extrapolation.CLAMP),
  }));
  return (
    <Animated.View pointerEvents="none" style={[styles.mapFade, { height }, style]}>
      <LinearGradient
        colors={[Colors.background + 'F2', Colors.background + 'F2', Colors.background + '00']}
        locations={[0, 0.6, 1]}
        style={{ flex: 1 }}
      />
    </Animated.View>
  );
}

// ─── Leg Card ─────────────────────────────────────────────────────────────────

/** Green says it once per stay; the stops after it only count down. */
function visaChipColor(visa: StopVisa) {
  if (visa.status === 'exceeded') return Colors.error;
  if (visa.status === 'warning' || visa.status === 'visa_needed') return Colors.warning;
  return visa.first ? Colors.success : Colors.textSecondary;
}

function taxChipColor(status: TaxStatus['status']) {
  if (status === 'resident') return Colors.error;
  if (status === 'warning') return Colors.error;
  return Colors.warning; // caution
}

type LegCardProps = {
  leg: JourneyLeg;
  /** What the visa says here, with the whole trip in view (lib/tripVisa.ts). */
  visaText: string | null;
  visaColor: string;
  /** The stop's accommodation plan, when one was started. */
  stay: LocalAccommodation | null;
  onPress: (leg: JourneyLeg) => void;
  /** How many things to do are planned here. */
  activityCount: number;
  onDrag?: () => void;
  taxStatuses: TaxStatus[];
  /** Fade the connector in when it appears: for a stop added, not for the ones there on opening. */
  enter?: boolean;
};

const LegCard = React.memo(function LegCard({
  leg,
  visaText,
  visaColor,
  stay,
  onPress,
  activityCount,
  onDrag,
  taxStatuses,
  enter = true,
}: LegCardProps) {
  const { t, countryName } = useTranslation();
  const days = legDays(leg.start_date, leg.end_date);

  // ── Tracked-trip context (current historical usage) ──────────────────────────
  const trackedTax = !leg.country_code ? undefined : taxStatuses.find(
    (t) => t.countryCode === leg.country_code && t.status !== 'safe',
  );

  // ── Planned-leg projection (works even without any tracked trips) ─────────────
  const TAX_THRESHOLD = 183;
  const plannedDays = days; // already calculated above

  // Tax: any stay ≥ 183 days is a risk
  const plannedTaxExceeds = plannedDays >= TAX_THRESHOLD;

  // ── Build chips ───────────────────────────────────────────────────────────────
  interface Chip { label: string; color: string; icon?: keyof typeof Ionicons.glyphMap }
  const chips: Chip[] = [];

  if (visaText) chips.push({ label: visaText, color: visaColor });

  if (trackedTax) {
    const color = taxChipColor(trackedTax.status);
    chips.push({ label: t('trip.taxChip', { present: trackedTax.daysPresent, threshold: trackedTax.thresholdDays }), color });
  } else if (plannedTaxExceeds) {
    // Only show projected tax if not already covered by tracked data
    chips.push({ label: t('trip.taxRiskChip', { days: plannedDays, threshold: TAX_THRESHOLD }), color: Colors.error });
  }

  // Where you sleep: black once it is booked, grey while there are places
  // to choose from. The chips only say; a chip is too small to hit on a
  // phone, the card opens the stop's sheet and its big cards lead on from
  // there.
  const bed = stay ? bedText(stay, t) : null;
  if (stay && bed) {
    chips.push({ label: bed, color: isBooked(stay) ? Colors.text : Colors.textSecondary, icon: 'bed-outline' });
  }
  if (ACTIVITIES_UI && activityCount > 0) {
    chips.push({ label: activityCount === 1 ? t('trip.oneThing') : t('trip.manyThings', { count: activityCount }), color: Colors.text, icon: ACTIVITIES_ICON });
  }

  const CardWrap = hasGlass ? GlassView : View;
  const cardProps = hasGlass ? { glassEffectStyle: 'regular' as const } : {};

  // How you get there sits on the line before the stop, for the first one
  // too: a trip starts with a flight. Stops chain, so there is nothing else
  // for the connector to say.
  const transport = TRANSPORTS.find((tr) => tr.type === leg.transport) ?? TRANSPORTS[0];
  const transportLabel = t(`transport.${transport.type}`);

  return (
    <View style={styles.legWrapper}>
      <Animated.View
        entering={enter ? FadeIn.duration(250) : undefined}
        exiting={FadeOut.duration(150)}
        style={styles.connector}
      >
        <View style={styles.dotCol} />
        <View style={styles.connectorBadge}>
          <Ionicons name={transport.icon as any} size={13} color={Colors.textSecondary} />
          <MorphText style={styles.connectorText}>{transportLabel}</MorphText>
        </View>
      </Animated.View>

      {/* Leg row: dot col + card */}
      <Pressable
        onPress={() => onPress(leg)}
        onLongPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); onDrag?.(); }}
        delayLongPress={200}
        style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}
      >
        <View style={styles.legRow}>
          <View style={styles.dotCol}>
            <View style={styles.dot} />
          </View>
          <CardWrap {...cardProps} style={[styles.legCard, !hasGlass && styles.legCardFallback]}>
            {/* Flag and days on top, then the name: the same build as a card in the Verlauf. */}
            <View style={listCardStyles.top}>
              <Flag code={leg.country_code ?? ''} size={22} />
              <View style={listCardStyles.badge}>
                <MorphText style={listCardStyles.badgeText}>{t('comp.daysShort', { n: days })}</MorphText>
              </View>
            </View>
            <View style={styles.legBody}>
              <Text style={styles.legCity}>{leg.city}</Text>
              <Text style={styles.legCountry}>{countryName(leg.country)}</Text>
              <MorphText style={styles.legDates}>
                {formatDayRange(leg.start_date, leg.end_date)}
              </MorphText>
              {leg.notes ? (
                <Text style={styles.legNotes} numberOfLines={2}>{leg.notes}</Text>
              ) : null}
            </View>

            {chips.length > 0 && (
              <View style={styles.statusChipsRow}>
                {chips.map((chip, i) => (
                  <View key={i} style={[styles.statusChip, { backgroundColor: chip.icon ? Colors.surfaceSecondary : chip.color + '14' }]}>
                    {chip.icon && <Ionicons name={chip.icon} size={12} color={chip.color} style={styles.statusChipIcon} />}
                    <Text style={[styles.statusChipText, { color: chip.color }]}>{chip.label}</Text>
                  </View>
                ))}
              </View>
            )}
          </CardWrap>
        </View>
      </Pressable>
    </View>
  );
}, (prev, next) =>
  prev.leg.id === next.leg.id &&
  prev.leg.start_date === next.leg.start_date &&
  prev.leg.end_date === next.leg.end_date &&
  prev.leg.transport === next.leg.transport &&
  prev.leg.notes === next.leg.notes &&
  prev.leg.city === next.leg.city &&
  prev.leg.country === next.leg.country &&
  prev.visaText === next.visaText &&
  prev.visaColor === next.visaColor &&
  prev.stay?.updated_at === next.stay?.updated_at &&
  prev.activityCount === next.activityCount &&
  // The visa and tax chips arrive a moment after the first render; the
  // card must not sit on its first, chipless frame when they do.
  prev.taxStatuses === next.taxStatuses &&
  // Both change with whether the trip may be edited: a friend who is let in,
  // or no longer is, needs the new tap and the drag at once.
  prev.onPress === next.onPress &&
  !!prev.onDrag === !!next.onDrag
);

/**
 * "643 EUR back" on the expenses tile, the total once nothing is open. A
 * second currency that is open too stands on the page; the tile has room
 * for one answer. Once the trip is over the total is among the facts above
 * (`TripFacts`), so the tile counts what is behind it instead.
 */
function expensesState(list: { amount: number; currency: string; paid_by: string | null; shares: { traveller_id: string; amount: number }[]; deleted: boolean }[], meId: string | null, past: boolean, t: TFunc): string {
  const sums = tripTotals(list);
  if (sums.length === 0) return t('trip.expensesEmpty');
  // As on the expenses page: even in the main currency, another one can still be open.
  const open = openBalances(list, meId);
  const mine = open.find((b) => b.currency === sums[0].currency) ?? open[0];
  const say = (sum: number, currency: string, key: string) => t(key, { amount: `${tileAmount(sum, currency).value} ${currency}` });
  if (!mine && past) return t(list.length === 1 ? 'trip.expenseEntry' : 'trip.expenseEntries', { count: list.length });
  if (!mine) return say(sums[0].total, sums[0].currency, 'trip.moneyTotal');
  return say(Math.abs(mine.net), mine.currency, mine.net > 0 ? 'trip.moneyBack' : 'trip.moneyOwed');
}

/**
 * "7, 1 of them booked" on the things-to-do tile. All of them first, ideas
 * too: the stops right below count the same way.
 */
function activitiesState(list: { status: string }[], t: TFunc): string {
  if (list.length === 0) return t('trip.activitiesEmpty');
  const all = list.length;
  const settled = [
    { status: 'booked', every: 'trip.activitiesBooked', some: 'trip.ofThemBooked' },
    { status: 'done', every: 'trip.activitiesDone', some: 'trip.ofThemDone' },
    { status: 'planned', every: 'trip.activitiesPlanned', some: 'trip.ofThemPlanned' },
  ];
  for (const { status, every, some } of settled) {
    const count = list.filter((a) => a.status === status).length;
    if (count > 0) return count === all ? t(every, { count }) : t(some, { all, count });
  }
  return t('trip.activitiesSaved', { count: all });
}

/** "1 of 3 booked" on the places-to-stay tile, what is saved while nothing is booked. */
function staysState(legs: JourneyLeg[], plans: ReadonlyMap<string, LocalAccommodation>, t: TFunc): string {
  const beds = bedCount(legs, plans, toYmd(new Date()));
  if (beds.booked > 0) {
    return beds.booked < beds.of ? t('trip.staysSome', { count: beds.booked, of: beds.of }) : t('trip.staysAll');
  }
  const saved = [...plans.values()].reduce((n, p) => n + p.options.length, 0);
  if (saved > 0) return t('trip.staysSaved', { count: saved });
  return beds.of === 0 ? t('stays.none') : t('trip.staysEmpty');
}

// ─── Suggestion Leg Card ──────────────────────────────────────────────────────

/**
 * A suggested stop looks like a leg that is not there yet: same anatomy as
 * LegCard, dashed outline instead of a surface, hollow timeline dot. The whole
 * card adds it; there is no second button.
 */
function SuggestionLegCard({
  suggestion,
  onAdd,
  disabled,
}: {
  suggestion: StopSuggestion;
  onAdd: () => void;
  disabled?: boolean;
}) {
  const { t: tt, countryName } = useTranslation();
  const countryCode = getCountryCode(suggestion.country);
  const days = legDays(suggestion.startDate, suggestion.endDate);

  return (
    <View style={styles.legRow}>
      <View style={styles.dotCol}>
        <View style={styles.suggDot} />
      </View>
      <Pressable
        onPress={onAdd}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={tt('trip.addNamed', { city: suggestion.city, country: suggestion.country })}
        style={({ pressed }) => [styles.suggCard, pressed && { opacity: 0.6 }, disabled && { opacity: 0.5 }]}
      >
        <View style={listCardStyles.top}>
          <Flag code={countryCode} size={22} />
          <View style={listCardStyles.topRight}>
            <View style={styles.transportBadge}>
              <Ionicons name={transportIcon(suggestion.transport) as any} size={14} color={Colors.primary} />
            </View>
            <View style={listCardStyles.badge}>
              <Text style={listCardStyles.badgeText}>{tt('comp.daysShort', { n: days })}</Text>
            </View>
          </View>
        </View>
        <View style={styles.legBody}>
          <Text style={styles.legCity}>{suggestion.city}</Text>
          <Text style={styles.legCountry}>{countryName(suggestion.country)}</Text>
          <Text style={styles.legDates}>
            {formatDayRange(suggestion.startDate, suggestion.endDate)}
          </Text>
          <Text style={styles.suggReason}>{suggestion.reason}</Text>
          <View style={styles.suggAdd}>
            <Ionicons name="add" size={14} color={Colors.text} />
            <Text style={styles.suggAddText}>{tt('trip.addThisStop')}</Text>
          </View>
        </View>
      </Pressable>
    </View>
  );
}

function SuggestionSkeleton() {
  return (
    <View style={styles.legRow}>
      <View style={styles.dotCol}>
        <View style={styles.suggDot} />
      </View>
      <View style={styles.suggCard}>
        <View style={styles.skeletonFlag} />
        <View style={styles.legBody}>
          <View style={[styles.skeletonBar, { width: '55%' }]} />
          <View style={[styles.skeletonBar, { width: '35%' }]} />
          <View style={[styles.skeletonBar, { width: '80%', marginTop: 8 }]} />
        </View>
      </View>
    </View>
  );
}

// ─── AI Suggestions Section ───────────────────────────────────────────────────

const PREFERENCE_CHIPS = ['Beaches', 'Islands', 'Mountains', 'Cheap cities', 'Nightlife', 'Culture'];

function AISuggestionsSection({
  suggestions, loading, error,
  collapsed, onToggleCollapse, onRefresh, onAdd,
  preference, onRefine,
}: {
  suggestions: StopSuggestion[];
  loading: boolean;
  error: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onRefresh: () => void;
  onAdd: (s: StopSuggestion) => void;
  preference: string;
  /** Reload with a new wish ('' clears it). */
  onRefine: (preference: string) => void;
}) {
  const { t } = useTranslation();
  const PREF_LABELS: Record<string, string> = {
    Beaches: t('trip.prefBeaches'), Islands: t('trip.prefIslands'), Mountains: t('trip.prefMountains'),
    'Cheap cities': t('trip.prefCheapCities'), Nightlife: t('trip.prefNightlife'), Culture: t('trip.prefCulture'),
  };
  const PillShell = hasGlass ? GlassView : View;
  const custom = preference.trim() !== '' && !PREFERENCE_CHIPS.includes(preference);
  const [showInput, setShowInput] = useState(custom);
  const [draft, setDraft] = useState(custom ? preference : '');
  // The wish is restored from the cache after mount; keep the field in step.
  useEffect(() => { if (custom) setDraft(preference); }, [custom, preference]);

  // Only the chevron is animated by hand. The content itself is mounted or
  // not; the parent wraps the toggle in a LayoutAnimation, so the list grows
  // and shrinks natively. A first version tweened the height with Reanimated,
  // which re-laid out the whole list on every frame and stuttered.
  const chevronRotation = useSharedValue(collapsed ? -90 : 0);
  useEffect(() => {
    chevronRotation.value = withSpring(collapsed ? -90 : 0, { damping: 18, stiffness: 200 });
  }, [collapsed]);
  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${chevronRotation.value}deg` }],
  }));

  const pickChip = (chip: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setShowInput(false);
    onRefine(preference === chip ? '' : chip);
  };

  const submitDraft = () => {
    const next = draft.trim();
    if (!next) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onRefine(next);
  };

  return (
    <>
      <View style={styles.aiSectionHeader}>
        <View style={styles.aiSectionLineCol} />
        <TouchableOpacity onPress={onToggleCollapse} activeOpacity={0.7} accessibilityRole="button" accessibilityState={{ expanded: !collapsed }}>
          <PillShell
            {...(hasGlass
              ? { glassEffectStyle: 'regular' as const, style: styles.aiPill }
              : { style: [styles.aiPill, styles.aiPillFallback] }
            )}
          >
            <Ionicons name="sparkles" size={12} color={Colors.text} />
            <Text style={styles.aiPillText}>{t('trip.aiSuggestions')}</Text>
            <Animated.View style={chevronStyle}>
              <Ionicons name="chevron-down" size={13} color={Colors.textSecondary} />
            </Animated.View>
          </PillShell>
        </TouchableOpacity>
        {!collapsed && (
        <View style={styles.aiHeaderRight}>
          {loading ? (
            <Text style={styles.aiStatus}>{t('trip.findingStops')}</Text>
          ) : (
            <TouchableOpacity onPress={onRefresh} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('trip.newSuggestions')}>
              <Ionicons name="refresh" size={16} color={Colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>
        )}
      </View>

      {!collapsed && (
        <View>
          {/* One tap steers the next batch; the last chip opens free text. */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.aiChips} contentContainerStyle={styles.aiChipsRow}>
            {PREFERENCE_CHIPS.map((chip) => {
              const active = preference === chip;
              return (
                <Pressable
                  key={chip}
                  onPress={() => pickChip(chip)}
                  disabled={loading}
                  style={[styles.aiChip, active && styles.aiChipActive]}
                >
                  <Text style={[styles.aiChipText, active && styles.aiChipTextActive]}>{PREF_LABELS[chip] ?? chip}</Text>
                </Pressable>
              );
            })}
            <Pressable
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setShowInput((v) => !v);
              }}
              disabled={loading}
              style={[styles.aiChip, (custom || showInput) && styles.aiChipActive]}
            >
              <Ionicons name="create-outline" size={12} color={custom || showInput ? Colors.white : Colors.text} />
              <Text style={[styles.aiChipText, (custom || showInput) && styles.aiChipTextActive]}>
                {custom ? preference : t('trip.somethingElse')}
              </Text>
            </Pressable>
          </ScrollView>

          {showInput && (
            <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(150)} style={styles.aiInputRow}>
              <FormCard glass style={styles.aiInputCard}>
                <FormField
                  value={draft}
                  onChangeText={setDraft}
                  placeholder={t('trip.suggestionPlaceholder')}
                  returnKeyType="search"
                  onSubmitEditing={submitDraft}
                  maxLength={120}
                  editable={!loading}
                  autoFocus
                  trailing={
                    <TouchableOpacity
                      onPress={submitDraft}
                      disabled={loading || !draft.trim()}
                      accessibilityRole="button"
                      accessibilityLabel={t('trip.getSuggestions')}
                      style={{ opacity: !draft.trim() || loading ? 0.3 : 1 }}
                      hitSlop={8}
                    >
                      <Ionicons name="arrow-up-circle" size={28} color={Colors.text} />
                    </TouchableOpacity>
                  }
                />
              </FormCard>
            </Animated.View>
          )}

          {error && !loading && (
            <Pressable onPress={onRefresh} style={styles.legRow}>
              <View style={styles.dotCol}>
                <View style={styles.suggDot} />
              </View>
              <View style={[styles.suggCard, styles.aiErrorCard]}>
                <Ionicons name="cloud-offline-outline" size={18} color={Colors.textSecondary} />
                <Text style={styles.aiErrorText}>{t('trip.cannotReachAI')}</Text>
              </View>
            </Pressable>
          )}

          {loading && suggestions.length === 0 && (
            <>
              <SuggestionSkeleton />
              <SuggestionSkeleton />
            </>
          )}

          {suggestions.map((s, i) => (
            <SuggestionLegCard key={`${s.city}-${i}`} suggestion={s} onAdd={() => onAdd(s)} disabled={loading} />
          ))}
        </View>
      )}
    </>
  );
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function JourneyDetailScreen() {
  const { t, language } = useTranslation();
  const router = useRouter();
  const { id, travellers: openTravellersParam } = useLocalSearchParams<{ id: string; travellers?: string }>();
  const journeyId = Number(id);
  const { journey, loading, refresh, setJourney } = useJourney(journeyId);
  // The native header is off for this screen (see _layout.tsx); the bar is
  // drawn below at the same place, so the map maths keep the same number.
  const insets = useSafeAreaInsets();
  const headerHeight = insets.top + BAR_H;
  const docs = useJourneyDocuments(journeyId);
  const { visas: offeredVisas } = useTripVisaSuggestions(journeyId, docs.documents, docs.loaded);
  const offeredVisaCode = offeredVisas[0]?.country_code ?? null;
  const { documents: foundVisas } = useVisasFromTrips(journeyId);
  // A friend's trip: shown as they planned it, nothing here changes it.
  // A friend's trip: followed. The owner can let us plan it too; then it
  // edits like our own, except for who is on it and whether it exists.
  const followed = !!journey?.shared_owner_uid;
  const readOnly = followed && journey?.shared_can_edit !== 1;
  // The list waits for the plans (and, below, the visa and tax statuses)
  // too: a stop card that grows a chip a frame after it appeared reads as
  // a flicker.
  const { plans: stays, loaded: staysLoaded } = useJourneyAccommodations(journeyId);
  const stopSyncIds = useMemo(() => (journey?.legs ?? []).map((l) => l.sync_id), [journey?.legs]);
  const { activities, byStop: activitiesByStop, loaded: activitiesLoaded } = useJourneyActivities(journey?.sync_id, stopSyncIds);
  const { expenses, loaded: expensesLoaded } = useJourneyExpenses(journey?.sync_id);

  // ─── Visa / Tax statuses ─────────────────────────────────────────────────────

  const { user } = useAuth();
  // What the last visit computed, so the chips are on the cards in their
  // first frame when the screen comes back; the fresh computation below
  // replaces them once it is in.
  // On the first visit, what start-up already computed from the same trips
  // and visas (lib/prefetch.ts), so the list need not wait for it.
  const prefetched = getVisaInputsCache();
  const known = user?.uid
    ? lastVisaTax.get(user.uid) ?? (prefetched && getCitizenshipCache()
      ? { visa: { ...prefetched, citizenshipCode: getCitizenshipCache()!.countryCode }, tax: getTaxStatusesCache() ?? [] }
      : undefined)
    : undefined;
  const [visaInput, setVisaInput] = useState<TripVisaInput>(known?.visa ?? NO_VISA_INPUT);
  const [taxStatuses, setTaxStatuses] = useState<TaxStatus[]>(known?.tax ?? []);
  const [visaLoaded, setVisaLoaded] = useState(!user?.uid || !!known);
  const visaTaxRef = useRef<{ visaTaxContext: string } | null>(null);

  // Again on focus and after a sync, like the stop's sheet (useVisaTracker):
  // a visa added in the Tracking tab left "visa needed" on the card.
  const refreshVisaTax = useCallback(() => {
    const uid = user?.uid;
    if (!uid) {
      setVisaLoaded(true);
      return;
    }
    Promise.all([
      getCitizenship(uid),
      getAllTripsRaw(),
      getHasFixedResidence(uid),
      getAllUserVisas(),
    ])
      .then(([citizenship, trips, hasFixedResidence, userVisas]) => {
        if (!citizenship) {
          console.log('[JourneyDetail] no citizenship set, skipping visa/tax');
          lastVisaTax.delete(uid);
          setVisaInput(NO_VISA_INPUT);
          setTaxStatuses([]);
          visaTaxRef.current = null;
          return;
        }
        const visa = calculateAllVisaStatuses(trips, citizenship.countryCode, userVisas);
        const tax = calculateAllTaxStatuses(trips, citizenship.countryCode, hasFixedResidence ?? true);
        console.log('[JourneyDetail] visa:', visa.length, 'tax:', tax.length, 'trips:', trips.length);
        const input = { trips, visas: userVisas, citizenshipCode: citizenship.countryCode };
        lastVisaTax.set(uid, { visa: input, tax });
        setVisaInput(input);
        setTaxStatuses(tax);

        const visaLines = visa.map((v) =>
          `  ${v.flag} ${v.destination}: ${v.daysRemaining}d remaining / ${v.daysAllowed}d (${v.ruleLabel}), ${v.status}`
        );
        const taxLines = tax
          .filter((t) => t.status !== 'safe')
          .map((t) =>
            `  ${t.flag} ${t.country}: ${t.daysPresent}/${t.thresholdDays}d (${Math.round(t.percentUsed)}%), ${t.status}`
          );
        const lines = [`Citizenship: ${citizenship.country} (${citizenship.countryCode})`];
        if (visaLines.length) lines.push('Visa:\n' + visaLines.join('\n'));
        if (taxLines.length) lines.push('Tax warnings:\n' + taxLines.join('\n'));
        visaTaxRef.current = { visaTaxContext: lines.join('\n') };
      })
      .catch((e) => console.error('[JourneyDetail] visa/tax load failed:', e))
      .finally(() => setVisaLoaded(true));
  }, [user?.uid]);
  useFocusEffect(refreshVisaTax);
  useCloudRefresh(refreshVisaTax);

  // Over once its last day is (lib/tripPhase.ts); nothing to switch by hand.
  const ended = isPastTrip((journey?.legs ?? []).reduce((max, l) => (l.end_date > max ? l.end_date : max), ''));

  // ─── AI ──────────────────────────────────────────────────────────────────────

  const [suggestions, setSuggestions] = useState<StopSuggestion[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [suggestionsError, setSuggestionsError] = useState(false);
  const [suggestionsCollapsed, setSuggestionsCollapsed] = useState(false);
  const [aiPreference, setAiPreference] = useState('');

  const cacheKey = `ai_sugg_${journeyId}`;
  // Collapsed is remembered per trip: a finished itinerary should not grow
  // three ghost stops every time it is opened.
  const collapsedKey = `ai_sugg_collapsed_${journeyId}`;

  // Returns a stable fingerprint of current legs to detect changes
  const legFingerprint = (legs: JourneyLeg[]) =>
    legs.map((l) => l.id).sort((a, b) => a - b).join(',');

  const loadSuggestions = useCallback(async (force = false, preference?: string) => {
    // Where to go next is no question on a trip that is over, or one we only look at.
    if (!journey || journey.legs.length === 0 || ended || readOnly) return;
    setSuggestionsLoading(true);
    setSuggestionsError(false);
    try {
      if (!force) {
        const raw = await AsyncStorage.getItem(cacheKey);
        if (raw) {
          // Without a language it is from before there was another one than English.
          const { suggestions: cached, fingerprint, pref, language: written = 'en' } = JSON.parse(raw);
          if (written === activeLanguage() && fingerprint === legFingerprint(journey.legs) && (pref ?? '') === (preference ?? '') && cached?.length > 0) {
            setSuggestions(cached);
            return;
          }
        }
      }
      const asked = activeLanguage();
      const result = await suggestNextStops(
        journey.title,
        journey.legs.map((l) => ({
          city: l.city, country: l.country,
          startDate: l.start_date, endDate: l.end_date,
        })),
        visaTaxRef.current?.visaTaxContext,
        preference,
      );
      // Switched meanwhile: the answer in the new language is on its way.
      if (asked !== activeLanguage()) return;
      setSuggestions(result);
      await AsyncStorage.setItem(cacheKey, JSON.stringify({
        suggestions: result,
        fingerprint: legFingerprint(journey.legs),
        pref: preference ?? '',
        language: asked,
      }));
    } catch (err) {
      console.error('[AI] suggestNextStops failed:', err);
      setSuggestionsError(true);
    } finally {
      setSuggestionsLoading(false);
    }
  }, [journey, ended, readOnly, cacheKey]);

  // When the journey is ready: restore the wish and the collapsed state, then
  // ask the AI only if the section is actually open. Collapsed costs nothing.
  useEffect(() => {
    if (!journey || journey.legs.length === 0 || ended || readOnly) return;
    let cancelled = false;
    (async () => {
      let pref = '';
      let collapsed = false;
      try {
        const [flag, raw] = await Promise.all([
          AsyncStorage.getItem(collapsedKey),
          AsyncStorage.getItem(cacheKey),
        ]);
        collapsed = flag === '1';
        if (raw) pref = JSON.parse(raw).pref ?? '';
      } catch {}
      if (cancelled) return;
      setSuggestionsCollapsed(collapsed);
      if (pref) setAiPreference(pref);
      if (!collapsed) loadSuggestions(false, pref || undefined);
    })();
    return () => { cancelled = true; };
  }, [journey?.id, journey?.legs.length, ended, readOnly, language]);

  const toggleSuggestions = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const next = !suggestionsCollapsed;
    LayoutAnimation.configureNext(LayoutAnimation.create(280, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
    setSuggestionsCollapsed(next);
    AsyncStorage.setItem(collapsedKey, next ? '1' : '0').catch(() => {});
    // Also with some there: the stops or the language may have changed while it was closed.
    if (!next) loadSuggestions(false, aiPreference || undefined);
  }, [suggestionsCollapsed, aiPreference, loadSuggestions, collapsedKey]);

  const refineSuggestions = useCallback((pref: string) => {
    setAiPreference(pref);
    loadSuggestions(true, pref || undefined);
  }, [loadSuggestions]);

  // ─── Navigation helpers ────────────────────────────────────────────────────

  const openAddSheet = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    // The next stop starts the day after the last one ends; only its length
    // is up for choosing. A week is the starting point.
    const last = journey?.legs[journey.legs.length - 1];
    let chained: { start: string; end: string; lockStart: string } | null = null;
    if (last) {
      const start = fromYmd(last.end_date);
      start.setDate(start.getDate() + 1);
      const end = new Date(start);
      end.setDate(end.getDate() + 6);
      chained = { start: toYmd(start), end: toYmd(end), lockStart: '1' };
    }
    router.push({
      pathname: '/(tabs)/(plans)/add-stop/country',
      params: { journeyId: String(journeyId), ...(chained ?? {}) },
    });
  }, [router, journeyId, journey?.legs]);

  const openActivities = useCallback((leg?: JourneyLeg) => {
    if (!journey?.sync_id) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({
      pathname: '/(tabs)/(plans)/activities',
      params: {
        journeyId: String(journeyId),
        journeySyncId: journey.sync_id,
        ...(leg?.sync_id && { stopSyncId: leg.sync_id }),
        ...(readOnly && { readOnly: '1' }),
      },
    });
  }, [router, journeyId, journey?.sync_id, readOnly]);

  const openStays = useCallback(() => {
    if (!journey?.sync_id) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({
      pathname: '/(tabs)/(plans)/accommodation',
      params: { journeyId: String(journeyId), journeySyncId: journey.sync_id, ...(readOnly && { readOnly: '1' }) },
    });
  }, [router, journeyId, journey?.sync_id, readOnly]);

  const openExpenses = useCallback(() => {
    if (!journey?.sync_id) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({
      pathname: '/(tabs)/(plans)/expenses',
      params: { journeyId: String(journeyId), journeySyncId: journey.sync_id, ...(readOnly && { readOnly: '1' }) },
    });
  }, [router, journeyId, journey?.sync_id, readOnly]);

  // The days are followed through the whole trip: five stops in one country
  // are one stay for the visa.
  const stopVisas = useMemo(() => {
    const list = journey?.legs ?? [];
    const said = visasAlongTrip(list, visaInput);
    return new Map(list.flatMap((l, i) => (said[i] ? [[l.id, said[i]] as const] : [])));
  }, [journey?.legs, visaInput]);

  const openStopInfo = useCallback((leg: JourneyLeg) => {
    const visa = stopVisas.get(leg.id);
    const visaRow = visa && stopVisaRow(visa, leg.end_date, t);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({
      pathname: '/(tabs)/(plans)/stop-info',
      params: {
        legId: String(leg.id),
        journeyId: String(journeyId),
        country: leg.country,
        countryCode: leg.country_code,
        city: leg.city,
        start: leg.start_date,
        end: leg.end_date,
        transport: leg.transport,
        ...(leg.latitude != null && leg.longitude != null && { latitude: String(leg.latitude), longitude: String(leg.longitude) }),
        ...(leg.notes && { notes: leg.notes }),
        ...(journey?.legs[0]?.id !== leg.id && { lockStart: '1' }),
        ...(leg.sync_id && journey?.sync_id && { stopSyncId: leg.sync_id, journeySyncId: journey.sync_id }),
        ...(readOnly && { readOnly: '1' }),
        ...(visaRow && { visa: visaRow.value, visaKind: visaRow.label }),
        ...(visa && visa.status !== 'ok' && { visaColor: visaChipColor(visa) }),
      },
    });
  }, [router, journeyId, journey?.legs, journey?.sync_id, readOnly, stopVisas, t]);

  // The stop sheet closes and leaves the stop behind; the page is pushed
  // from here, after the sheet's dismissal has run, so it is laid out at
  // full size (see accommodationBridge).
  useFocusEffect(
    useCallback(() => {
      const things = consumePendingActivities();
      if (things) {
        const { readOnly: roThings, ...restThings } = things;
        const t = setTimeout(() => router.push({ pathname: '/(tabs)/(plans)/activities', params: { journeyId: String(journeyId), ...restThings, ...(roThings && { readOnly: '1' }) } }), 350);
        return () => clearTimeout(t);
      }
      const stay = consumePendingStay();
      if (!stay) return;
      const { readOnly: ro, ...rest } = stay;
      const t = setTimeout(() => router.push({ pathname: '/(tabs)/(plans)/accommodation', params: { journeyId: String(journeyId), ...rest, ...(ro && { readOnly: '1' }) } }), 350);
      return () => clearTimeout(t);
    }, [router, journeyId]),
  );

  const handleAddSuggestion = useCallback((s: StopSuggestion) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    router.push({
      pathname: '/(tabs)/(plans)/add-stop/details',
      params: {
        journeyId: String(journeyId),
        country: s.country,
        city: s.city,
        start: s.startDate,
        end: s.endDate,
        transport: s.transport,
      },
    });
  }, [router, journeyId]);

  const legs = useMemo(() => journey?.legs ?? [], [journey?.legs]);

  const openMap = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({ pathname: '/(tabs)/(plans)/journey-map', params: { journeyId: String(journeyId) } });
  }, [router, journeyId]);

  // Long press on the title: the same sheet the trip list offers, so a trip
  // can be renamed or removed from where you are looking at it.
  const tripActions = useCallback(() => {
    if (!journey) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (followed) {
      const options = [...(readOnly ? [] : [t('trip.rename')]), t('plans.leaveTrip'), t('common.cancel')];
      showActionSheet(
        { title: journey.title, options, destructiveButtonIndex: options.length - 2, cancelButtonIndex: options.length - 1 },
        async (i) => {
          if (options[i] === t('trip.rename')) {
            renameTrip(journey, refresh);
          } else if (options[i] === t('plans.leaveTrip')) {
            await leaveTrip(journey);
            if (!(await getJourneyWithLegs(journeyId))) router.back();
          }
        },
      );
      return;
    }
    const shared = !!journey.share_code;
    if (!shared) warmUpInvite();
    const options = [t('plans.inviteFriends'), ...(shared ? [t('plans.stopSharing')] : []), t('trip.rename'), t('plans.deleteTrip'), t('common.cancel')];
    showActionSheet(
      { title: journey.title, options, destructiveButtonIndex: options.length - 2, cancelButtonIndex: options.length - 1 },
      (i) => {
        const rename = shared ? 2 : 1;
        if (i === 0) {
          inviteFriends(journey).then(refresh);
        } else if (shared && i === 1) {
          stopSharing(journey).then(refresh);
        } else if (i === rename) {
          renameTrip(journey, refresh);
        } else if (i === rename + 1) {
          Alert.alert(t('plans.deleteTripTitle'), t('plans.deleteTripBody'), [
            { text: t('common.cancel'), style: 'cancel' },
            { text: t('common.delete'), style: 'destructive', onPress: async () => { await deleteJourneyWithDocuments(journeyId); router.back(); } },
          ]);
        }
      },
    );
  }, [journey, journeyId, followed, readOnly, refresh, router, t]);

  // The travellers panel unfolds from the chip rather than sliding up as a
  // sheet: the faces are in the chip, so that is where they open.
  // Like the Map tab's chip: a firm tap opening, a soft one closing.
  const [travellersOpen, setTravellersOpen] = useState(openTravellersParam === '1');
  const toggleTravellers = useCallback(() => {
    setTravellersOpen((v) => {
      Haptics.impactAsync(v ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium);
      return !v;
    });
  }, []);
  const closeTravellers = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setTravellersOpen(false);
  }, []);
  const travellersChanged = useCallback(() => Promise.all([refresh(), docs.refresh()]), [refresh, docs.refresh]);

  const people = useMemo(
    () => avatarPeople(docs.travellers, docs.uid, journey?.shared_owner_uid ? { shared_owner_uid: journey.shared_owner_uid, shared_owner_name: journey.shared_owner_name } : null),
    [docs.travellers, docs.uid, journey?.shared_owner_uid, journey?.shared_owner_name],
  );


  const scrollY = useSharedValue(0);
  const onScrollOffset = useCallback((y: number) => { scrollY.value = y; }, [scrollY]);

  // ─── Timeline line offset ──────────────────────────────────────────────────
  const [timelineTop, setTimelineTop] = useState(0);
  const [contentSize, setContentSize] = useState(0);
  const [footerHeight, setFooterHeight] = useState(0);

  // ─── Drag & Drop reorder ─────────────────────────────────────────────────────

  const handleReorder = useCallback(({ data }: { data: JourneyLeg[] }) => {
    // A stop takes its length with it; the trip keeps its start date and the
    // dates re-flow along the new order.
    const anchor = legs[0]?.start_date;
    const dates = chainDates(data, anchor);
    const reorderedLegs = data.map((leg, i) => ({ ...leg, ...dates[i] }));

    // Optimistic update
    setJourney((prev) => prev ? { ...prev, legs: reorderedLegs } : prev);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    // Persist in background
    reorderJourneyLegs(journeyId, reorderedLegs.map((l) => l.id), anchor).catch((err) => {
      showToast(errorText(err, t('plans.couldNotSave')), 'error');
      refresh();
    });
  }, [journeyId, legs, setJourney, refresh, t]);

  // The stops there when the list first shows appear with it; only one
  // added later fades its connector in. Fading them all on opening, next to
  // cards that were simply there, read as a flicker.
  const initialLegIds = useRef<Set<number> | null>(null);
  if (staysLoaded && visaLoaded && initialLegIds.current === null && legs.length > 0) {
    initialLegIds.current = new Set(legs.map((l) => l.id));
  }

  const renderItem = useCallback(({ item, drag }: RenderItemParams<JourneyLeg>) => {
    const visa = stopVisas.get(item.id);
    return (
      <ScaleDecorator>
        <LegCard
          leg={item}
          visaText={visa ? stopVisaChip(visa, item.end_date, t) : null}
          visaColor={visa ? visaChipColor(visa) : Colors.text}
          stay={item.sync_id ? stays.get(item.sync_id) ?? null : null}
          onPress={openStopInfo}
          activityCount={item.sync_id ? activitiesByStop.get(item.sync_id)?.length ?? 0 : 0}
          onDrag={readOnly ? undefined : drag}
          taxStatuses={taxStatuses}
          enter={!initialLegIds.current?.has(item.id)}
        />
      </ScaleDecorator>
    );
  }, [stopVisas, stays, activitiesByStop, openStopInfo, readOnly, taxStatuses, t]);

  const onHeaderLayout = useCallback((e: any) => {
    setTimelineTop(e.nativeEvent.layout.height);
  }, []);

  // The line runs from the header down to the end cap. It lives inside the
  // header so it scrolls natively with the content; a first version moved it
  // by hand from scroll events, which arrive on the JS thread a frame late.
  const lineHeight = contentSize > timelineTop ? contentSize - timelineTop - footerHeight - 70 - IOS_TAB_BAR : 0;
  const lineColor = Colors.primary + '20';

  const past = useMemo(() => (ended ? tripSpan(legs, t) : null), [ended, legs, t]);
  const route = useMemo(
    () => legs.filter((l) => l.latitude != null && l.longitude != null).map((l) => ({ latitude: l.latitude as number, longitude: l.longitude as number })),
    [legs],
  );

  const listHeader = useMemo(() => (
    <View onLayout={onHeaderLayout}>
      {past ? (
        <>
          <FlownMapCard route={route} headerHeight={headerHeight} onPress={openMap} />
          <View style={styles.tripFacts}>
            <TripFacts legs={legs} route={route} expenses={expenses} />
          </View>
        </>
      ) : (
        <JourneyMapCard legs={legs} headerHeight={headerHeight} onPress={openMap} />
      )}
      <EntryGrid>
        <DocumentsEntryTile journeyId={journeyId} documents={docs.documents} loaded={docs.loaded} visaCode={offeredVisaCode} visaFound={foundVisas.length > 0} />
        {/* Each tile is there before its page is read, or the ones after it would jump. It says nothing until then. */}
        {legs.length > 0 && ((!readOnly && !past) || [...stays.values()].some((s) => bedText(s, t))) && (
          <EntryTile icon="bed-outline" title={t('stays.title')} state={staysLoaded ? staysState(legs, stays, t) : ''} onPress={openStays} />
        )}
        {ACTIVITIES_UI && legs.length > 0 && ((!readOnly && !past) || activities.length > 0) && (
          <EntryTile icon={ACTIVITIES_ICON} title={t('nav.thingsToDo')} state={activitiesLoaded ? activitiesState(activities, t) : ''} onPress={() => openActivities()} />
        )}
        {legs.length > 0 && (!readOnly || expenses.length > 0) && (
          <EntryTile
            icon="receipt-outline"
            title={t('nav.expenses')}
            state={expensesLoaded && docs.loaded ? expensesState(expenses, myTravellerId(docs.travellers, docs.uid, docs.owner), !!past, t) : ''}
            onPress={openExpenses}
          />
        )}
      </EntryGrid>
      {legs.length > 0 && timelineTop > 0 && lineHeight > 0 && (
        <View pointerEvents="none" style={[styles.timelineLine, { top: timelineTop, height: lineHeight }]}>
          <LinearGradient
            colors={['transparent', lineColor, lineColor, 'transparent']}
            locations={[0, 0.04, 0.96, 1]}
            style={{ flex: 1 }}
          />
        </View>
      )}
    </View>
  ), [legs, past, route, t, headerHeight, onHeaderLayout, journeyId, docs.documents, docs.loaded, docs.travellers, docs.uid, docs.owner, offeredVisaCode, foundVisas.length, timelineTop, lineHeight, openMap, activities, activitiesLoaded, readOnly, openActivities, expenses, expensesLoaded, openExpenses, stays, staysLoaded, openStays]);

  const chainedSuggestions = useMemo(() => suggestions.map((s) => chainedSuggestion(s, legs)), [suggestions, legs]);

  const listFooter = useMemo(() => (
    <>
      {legs.length > 0 && !readOnly && !past && (
        <AISuggestionsSection
          suggestions={chainedSuggestions}
          loading={suggestionsLoading}
          error={suggestionsError}
          collapsed={suggestionsCollapsed}
          onToggleCollapse={toggleSuggestions}
          onRefresh={() => loadSuggestions(true, aiPreference || undefined)}
          onAdd={handleAddSuggestion}
          preference={aiPreference}
          onRefine={refineSuggestions}
        />
      )}
      {legs.length > 0 && (
        <View onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)} style={styles.timelineEndCap}>
          <View style={styles.endCapDot}>
            <View style={styles.endCapDotInner} />
          </View>
        </View>
      )}
    </>
  ), [legs.length, readOnly, past, chainedSuggestions, suggestionsLoading, suggestionsError, suggestionsCollapsed, aiPreference, handleAddSuggestion, loadSuggestions, toggleSuggestions, refineSuggestions]);

  // ─── Render ───────────────────────────────────────────────────────────────────

  const { width: screenWidth } = useWindowDimensions();
  // Between the two discs (16 + 44 + 8 on each side) when closed.
  const chipWidths = useMemo(() => ({ closed: screenWidth - 2 * (16 + BAR_H + 8), open: screenWidth - 32 }), [screenWidth]);

  // A made-up or deleted trip id showed an empty trip with "Add your first
  // stop", which added stops to a trip that does not exist.
  if (!loading && (!journey || journey.deleted)) {
    return (
      <>
        <MissingRoute title={t('trip.title')} message={t('documents.tripGone')} />
        {/* The bar with the back button belongs to a trip; here it is the native one. */}
        <Stack.Screen options={{ headerShown: true }} />
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />

      {!loading && legs.length === 0 ? (
        <EmptyState
          icons={[{ name: 'location', color: '#A6B4C2' }, { name: 'airplane', color: '#4DC1FF' }, { name: 'calendar', color: '#A6B4C2' }]}
          title={t('trip.noStopsTitle')}
          subtitle={readOnly ? t('trip.friendNoStops', { owner: journey?.shared_owner_name ?? t('activities.yourFriend') }) : t('trip.noStopsSubtitle')}
          primary={readOnly ? undefined : { label: t('trip.addFirstStop'), onPress: openAddSheet }}
        />
      ) : (
        <GestureHandlerRootView style={{ flex: 1 }}>
          {/* Keeps the list out of react-native-screens' reach. */}
          <ScrollViewShield />
          <DraggableFlatList
            data={staysLoaded && visaLoaded ? legs : []}
            keyExtractor={(item) => String(item.id)}
            renderItem={renderItem}
            onDragEnd={handleReorder}
            ListHeaderComponent={listHeader}
            // Not before the stops: shown alone, the suggestions sat right under
            // the documents and were pushed down when the stops came in.
            ListFooterComponent={staysLoaded && visaLoaded ? listFooter : null}
            contentInsetAdjustmentBehavior="never"
            // Without a map nothing pushes the content below the transparent header.
            contentContainerStyle={styles.content}
            scrollIndicatorInsets={{ top: insets.top, bottom: IOS_TAB_BAR }}
            activationDistance={15}
            onContentSizeChange={(_, h) => setContentSize(h)}
            onScrollOffsetChange={onScrollOffset}
          />
          <BarFade scrollY={scrollY} from={route.length > 0 ? MAP_HEIGHT - headerHeight - 60 : 0} height={headerHeight + 16} />
        </GestureHandlerRootView>
      )}
      {/* Behind the open chip: a touch anywhere else folds it back. */}
      {travellersOpen && <Pressable style={StyleSheet.absoluteFill} onPress={closeTravellers} accessibilityLabel={t('trip.close')} />}

      {/* The bar: two discs and the chip between them, over the map. */}
      <View style={[styles.bar, { top: insets.top }]} pointerEvents="box-none">
        <GlassDisc icon="chevron-back" size={24} onPress={() => router.back()} label={t('trip.back')} />
        <View style={styles.barSpacer} pointerEvents="none" />
        {!readOnly && <GlassDisc icon="add" size={28} onPress={openAddSheet} label={t('trip.addStop')} />}
      </View>
      <View style={[styles.morphSlot, { top: insets.top }]} pointerEvents="box-none">
        <TripMorphChip
          journeyId={journeyId}
          journey={journey}
          title={journey?.title ?? ''}
          legs={legs}
          // With the travellers too: their faces came a moment later and
          // widened a capsule that had already been measured without them.
          ready={!!journey && docs.loaded}
          owner={journey?.shared_owner_name ?? null}
          people={people}
          open={travellersOpen}
          onToggle={toggleTravellers}
          onLongPress={tripActions}
          onChanged={travellersChanged}
          maxWidth={chipWidths}
        />
      </View>
    </>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  tripFacts: { marginBottom: 16 },
  content: {
    paddingLeft: 16,
    paddingRight: 16,
    paddingTop: 0,
    paddingBottom: 100 + IOS_TAB_BAR,
  },
  scrollViewShield: { height: 0 },


  // ─── Timeline ───
  timelineLine: {
    position: 'absolute',
    left: 14 - 1, // half dotCol - half lineWidth (the header sits inside the padded content)
    width: 2,
    overflow: 'hidden',
  },
  timelineEndCap: {
    flexDirection: 'row',
    paddingTop: 4,
    paddingBottom: 16,
  },
  endCapDot: {
    width: 28,
    alignItems: 'center',
    paddingTop: 4,
  },
  endCapDotInner: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.border,
  },

  // ─── Leg wrapper ───
  legWrapper: {
    marginBottom: 4,
  },

  // ─── Connector (between legs) ───
  connector: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    gap: 8,
  },
  connectorBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: 999,
    borderCurve: 'continuous',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
  },
  connectorText: {
    ...Typography.caption,
    color: Colors.textSecondary,
    fontWeight: '500',
    maxWidth: 180,
  },

  // ─── Leg row ───
  legRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  dotCol: {
    width: 28,
    alignItems: 'center',
    paddingTop: 18,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.primary,
    borderWidth: 2,
    borderColor: Colors.white,
  },

  // ─── Leg card ───
  legCard: {
    flex: 1,
    ...listCardStyles.shell,
  },
  legCardFallback: {
    backgroundColor: Colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
  },
  // The text of a stop card spaces like the Verlauf card (components/ListCard).
  legBody: {},
  legCity: listCardStyles.title,
  legCountry: listCardStyles.subtitle,
  legDates: listCardStyles.meta,
  legNotes: {
    ...Typography.bodySmall,
    color: Colors.textTertiary,
    lineHeight: 18,
    marginTop: 4,
  },
  statusChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 8,
    borderCurve: 'continuous',
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusChipIcon: { marginRight: 4 },
  statusChipText: {
    ...Typography.caption,
    fontWeight: '600',
  },
  transportBadge: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: Colors.primary + '10',
    alignItems: 'center',
    justifyContent: 'center',
  },


  // ─── AI section header (mirrors timeline month pill) ───
  aiSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
  },
  aiSectionLineCol: {
    width: 28,
  },
  aiPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 100,
    paddingHorizontal: 12,
    paddingVertical: 7,
    overflow: 'hidden',
    gap: 6,
  },
  aiPillFallback: {
    backgroundColor: Colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  aiPillText: {
    ...Typography.bodySmall,
    fontWeight: '600',
    color: Colors.text,
  },
  aiHeaderRight: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
  },
  aiStatus: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },

  // ─── Refine (chips + optional free text) ───
  // Past the page's padding, so the chips leave at the edge of the screen.
  aiChips: { marginRight: -16 },
  aiChipsRow: {
    flexDirection: 'row',
    gap: 6,
    paddingLeft: 28,
    paddingRight: 16,
    paddingBottom: 10,
  },
  aiChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  aiChipActive: {
    backgroundColor: Colors.text,
    borderColor: Colors.text,
  },
  aiChipText: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.text,
  },
  aiChipTextActive: {
    color: Colors.white,
  },
  aiInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginLeft: 28,
    marginBottom: 10,
  },
  aiInputCard: { flex: 1 },

  // ─── Suggestion card (a leg that is not there yet) ───
  suggDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: Colors.primary,
    backgroundColor: Colors.background,
  },
  suggCard: {
    flex: 1,
    borderRadius: listCardStyles.shell.borderRadius,
    borderCurve: 'continuous',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: Colors.border,
    padding: listCardStyles.shell.padding,
    marginBottom: 4,
  },
  suggReason: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    lineHeight: 18,
    marginTop: 6,
  },
  suggAdd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginTop: 10,
  },
  suggAddText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.text,
  },
  skeletonFlag: {
    width: 30,
    height: 22,
    borderRadius: 4,
    backgroundColor: Colors.border,
    marginBottom: 8,
  },
  skeletonBar: {
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.border,
    marginTop: 6,
  },
  aiErrorCard: {
    alignItems: 'center',
    paddingVertical: 14,
  },
  aiErrorText: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    flex: 1,
  },

  // ─── Journey map ───
  mapCard: {
    height: MAP_HEIGHT,
    marginHorizontal: -16,
    marginBottom: 16,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    overflow: 'hidden',
    backgroundColor: Colors.surfaceSecondary,
  },
  // ─── The bar over the map: two discs and the morphing chip ───
  bar: {
    position: 'absolute',
    left: 16,
    right: 16,
    height: BAR_H,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  barSpacer: { flex: 1 },
  morphSlot: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  morph: {
    overflow: 'hidden',
    borderCurve: 'continuous',
    alignItems: 'center',
  },
  morphPanel: { position: 'absolute', top: BAR_H, left: '50%' },
  // ─── Title chip (same material as the Map tab's chip) ───
  titleChip: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 200,
    height: BAR_H,
  },
  titleChipText: { alignItems: 'center', flexShrink: 1 },
  titleChipFaces: { position: 'absolute', right: 8, top: (BAR_H - FACE) / 2 },
  titleChipFallback: {
    backgroundColor: 'rgba(255,255,255,0.88)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
  },
  titleChipTitle: { ...Typography.button, fontSize: FontSize.subheadline },
  titleChipSub: { ...Typography.caption, color: Colors.textSecondary, marginTop: 1, fontVariant: ['tabular-nums'] },
  map: {
    flex: 1,
  },
  mapFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  mapPlaceholder: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
