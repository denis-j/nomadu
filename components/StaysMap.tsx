import { useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CITY_SPAN, PLACE_SPAN, PinsMap } from './activities/PinsMap';
import { Flag } from './Flag';
import { PriceTag } from './StayPoster';
import { MapGround } from './TripRouteMap';
import { Colors } from '../constants/colors';
import { Typography } from '../constants/typography';
import type { AccommodationOption } from '../lib/accommodationModel';
import { frameRoute } from '../lib/routeGeometry';
import type { RoutePoint } from '../lib/tripPhase';

const hasGlass = isLiquidGlassAvailable();
const Plate = hasGlass ? GlassView : View;
const plateProps = hasGlass ? { glassEffectStyle: 'regular' as const } : {};

const HEIGHT = 240;
/** Room for a price around its point, and for the plate below. */
const INSETS = { top: 34, bottom: 90, left: 52, right: 52 };
/** Degrees across the map: the part of the city a single place is in. */
const PART = 0.035;
/** A price and the room it needs; what would lie over another one becomes a dot. */
const TAG = { width: 78, height: 30 };
const DOT = 14;

export interface StayPin {
  place: AccommodationOption;
  point: RoutePoint;
}

/**
 * Where the saved places are, each with its price: the map over the list, as
 * the things to do have one. The map is a picture and the prices lie over it
 * (see TripRouteMap). While no place has a point it is the map the things to do
 * show then: the city with its pin.
 */
export function StaysMap({ pins, city, countryCode, name, line, width, onPress }: {
  /** The one to read first comes first: its price stays when two lie on each other. */
  pins: StayPin[];
  city: RoutePoint | null;
  countryCode: string;
  name: string;
  line: string;
  width: number;
  onPress: (place: AccommodationOption) => void;
}) {
  const shown = pins.map((p) => p.point);
  const key = shown.map((p) => `${p.latitude.toFixed(4)},${p.longitude.toFixed(4)}`).join('|');
  const frame = useMemo(
    () => frameRoute(shown, width, HEIGHT, INSETS, PART / 360),
    // key stands for the points: a re-read hands over new objects each time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, width],
  );
  if (!frame.region && !city) return null;

  const tags: { x: number; y: number }[] = [];
  const placed = pins.map((pin, i) => {
    const at = frame.points[i];
    const over = tags.find((t) => Math.abs(t.x - at.x) <= TAG.width && Math.abs(t.y - at.y) <= TAG.height);
    if (!over) {
      tags.push(at);
      return { ...pin, at, free: true };
    }
    // Under the price itself a dot would be half hidden: it sits at its edge.
    const beside = (TAG.height + DOT) / 2;
    const hidden = Math.abs(over.x - at.x) < TAG.width / 2 && Math.abs(over.y - at.y) < beside;
    return { ...pin, at: hidden ? { x: at.x, y: over.y + (at.y < over.y ? -beside : beside) } : at, free: false };
  });

  return (
    <View style={[styles.map, { width }]}>
      {frame.region ? (
        <>
          <LinearGradient colors={['#8AD3FF', '#4DB4F5']} style={StyleSheet.absoluteFill} />
          <MapGround pictureKey={`stays1|${width}|${key}`} region={frame.region} width={width} height={HEIGHT} />
        </>
      ) : (
        <PinsMap pins={[city!]} singleSpan={CITY_SPAN} style={StyleSheet.absoluteFill} />
      )}
      {/* The dots first, so that no dot lies over a price. */}
      {[...placed].sort((a, b) => Number(a.free) - Number(b.free)).map(({ place, at, free }) => (
        <View key={place.id} style={[styles.pin, { left: at.x - TAG.width, top: at.y - TAG.height / 2 }]} pointerEvents="box-none">
          <Pressable onPress={() => onPress(place)} hitSlop={8} accessibilityRole="button" accessibilityLabel={place.name}>
            {free ? <PriceTag place={place} /> : <View style={styles.dot} />}
          </Pressable>
        </View>
      ))}
      <MapPlate leading={<Flag code={countryCode} size={22} />} name={name} line={line} />
    </View>
  );
}

/**
 * The places of the whole trip, a pin each: the map the things to do have
 * under "All", with the same plate. Prices of different cities say nothing to
 * each other. While no place has a point it shows the stops.
 */
export function TripStaysMap({ places, stops, name }: { places: RoutePoint[]; stops: RoutePoint[]; name: string }) {
  const pins = places.length ? places : stops;
  if (!pins.length) return null;
  return (
    <View style={styles.map}>
      <PinsMap pins={pins} singleSpan={places.length ? PLACE_SPAN : CITY_SPAN} style={StyleSheet.absoluteFill} />
      <MapPlate leading={<Ionicons name="bed-outline" size={18} color={Colors.text} />} name={name} />
    </View>
  );
}

function MapPlate({ leading, name, line }: { leading: ReactNode; name: string; line?: string }) {
  return (
    <Plate {...plateProps} style={[styles.plate, !hasGlass && styles.plateFallback]} pointerEvents="none">
      {leading}
      <View style={styles.plateText}>
        <Text style={styles.name} numberOfLines={1}>{name}</Text>
        {line ? <Text style={styles.line} numberOfLines={1}>{line}</Text> : null}
      </View>
    </Plate>
  );
}

const styles = StyleSheet.create({
  // Same frame and plate as the map of the things to do.
  map: { height: HEIGHT, borderRadius: 20, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: Colors.surfaceSecondary },
  pin: { position: 'absolute', width: TAG.width * 2, height: TAG.height, alignItems: 'center', justifyContent: 'center' },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: Colors.text, borderWidth: 2.5, borderColor: Colors.white },
  plate: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    maxWidth: '80%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderCurve: 'continuous',
    paddingHorizontal: 12,
    paddingVertical: 8,
    overflow: 'hidden',
  },
  plateFallback: { backgroundColor: 'rgba(255,255,255,0.9)' },
  plateText: { flexShrink: 1 },
  name: { ...Typography.titleSmall, fontWeight: '600' },
  line: { ...Typography.cardMeta },
});
