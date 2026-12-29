import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, type Ref } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import RNMapView, { Marker, PROVIDER_DEFAULT, type Region } from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Trip } from '../lib/database';
import { mapState } from '../lib/mapState';

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

interface CityMarker {
  key: string;
  city: string;
  country: string;
  country_code: string;
  latitude: number;
  longitude: number;
  totalDays: number;
  tripId: number;
}

/** From the status bar down to the bottom edge of the row with Apple's logo. */
const LOGO_ROW = 43;
/** Apple hides its logo when the padding leaves less than about 100 points of the map free. */
const FREE_HEIGHT = 150;

/**
 * Apple's logo and legal link have to stay visible, and top left the map has
 * nothing else. Apple only knows "bottom left inside the padding", so the
 * padding reaches from the bottom up to there, and beyond the top edge to
 * leave enough height. appleLogoInsets and legalLabelInsets move them one
 * step after Apple has: on a quick change of tabs they jumped between the
 * bottom and the top.
 *
 * The map takes the middle of what the padding leaves free for its middle.
 * `region` answers which one to ask for, so that a place ends up in the
 * middle of the screen all the same.
 */
function logoOnTop(width: number, height: number, insets: { top: number; bottom: number }) {
  const row = insets.top + LOGO_ROW;
  const up = height / 2 - (row - FREE_HEIGHT / 2);
  return {
    // On top of the safe area, which the map counts itself.
    padding: { top: LOGO_ROW - FREE_HEIGHT, left: 0, right: 0, bottom: Math.max(0, height - insets.bottom - row) },
    region: ({ latitude, longitude, longitudeDelta }: Region): Region => {
      const rad = Math.PI / 180;
      const y = Math.log(Math.tan(Math.PI / 4 + (latitude * rad) / 2)) + ((up * longitudeDelta) / width) * rad;
      // Flat, so the width alone decides how far out the map is.
      return { latitude: Math.min(84, (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / rad), longitude, latitudeDelta: 0.01, longitudeDelta };
    },
  };
}

/** How much of the map is in view after a jump to the own location: a city. */
const CITY_DELTA = 0.2;

interface Place {
  latitude: number;
  longitude: number;
}

export interface MapHandle {
  /** Glides to where the phone is, the city of the running stay until that is known. */
  goToMe: (to?: Place) => void;
}

interface MapViewProps {
  trips: Trip[];
  ref?: Ref<MapHandle>;
  /** Whether the map looks away from where the phone is. */
  onAway?: (away: boolean) => void;
}

export function MapView({ trips, ref, onAway }: MapViewProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const mapRef = useRef<RNMapView>(null);
  const markerRefs = useRef<Map<string, any>>(new Map());
  const selectedKeyRef = useRef<string | null>(null);

  // Register deselect function so city screen can call it on unmount
  useEffect(() => {
    mapState.deselectPin = () => {
      if (selectedKeyRef.current) {
        markerRefs.current.get(selectedKeyRef.current)?.hideCallout();
        selectedKeyRef.current = null;
      }
    };
    return () => { mapState.deselectPin = null; };
  }, []);

  const markers = useMemo<CityMarker[]>(() => {
    const list: CityMarker[] = [];

    for (const trip of trips) {
      if (!trip.latitude || !trip.longitude) continue;

      // Find an existing marker that is nearby (same country, <20 km apart).
      // This merges different districts / neighborhoods into one city pin.
      const nearby = list.find(
        (m) =>
          m.country_code === trip.country_code &&
          haversineKm(m.latitude, m.longitude, trip.latitude!, trip.longitude!) < 20,
      );

      if (nearby) {
        nearby.totalDays += trip.days;
      } else {
        const key = `${trip.city.toLowerCase()}-${trip.country_code}`;
        list.push({
          key,
          city: trip.city,
          country: trip.country,
          country_code: trip.country_code,
          latitude: trip.latitude,
          longitude: trip.longitude,
          totalDays: trip.days,
          tripId: trip.id,
        });
      }
    }

    return list;
  }, [trips]);

  const navigatingRef = useRef(false);

  const handleMarkerSelect = useCallback((marker: CityMarker) => {
    if (navigatingRef.current) return;
    navigatingRef.current = true;
    selectedKeyRef.current = marker.key;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push(`/city/${marker.city}::${marker.country_code}`);
    setTimeout(() => { navigatingRef.current = false; }, 500);
  }, []);

  const initialRegion =
    markers.length > 0
      ? {
          latitude: markers[0].latitude,
          longitude: markers[0].longitude,
          latitudeDelta: 40,
          longitudeDelta: 40,
        }
      : {
          latitude: 30,
          longitude: 0,
          latitudeDelta: 100,
          longitudeDelta: 100,
        };

  const onTop = Platform.OS === 'ios' ? logoOnTop(width, height, insets) : null;

  const phone = useRef<Place | null>(null);
  const stay = markers[0] ?? null;

  // Asked in points on the screen: the region the map reports counts its padding.
  const checkAway = async () => {
    const me = phone.current ?? stay;
    if (!me || !onAway || !mapRef.current) return;
    const point = await mapRef.current.pointForCoordinate({ latitude: me.latitude, longitude: me.longitude }).catch(() => null);
    if (point) onAway(Math.abs(point.x - width / 2) > width * 0.2 || Math.abs(point.y - height / 2) > height * 0.15);
  };

  useImperativeHandle(ref, () => ({
    goToMe: (to) => {
      const me = to ?? phone.current ?? stay;
      if (!me) return;
      const region = { latitude: me.latitude, longitude: me.longitude, latitudeDelta: CITY_DELTA, longitudeDelta: CITY_DELTA };
      mapRef.current?.animateToRegion(onTop ? onTop.region(region) : region, 700);
      // A move of ours is not always reported as a change of region.
      setTimeout(checkAway, 1000);
    },
  }));

  return (
    <View style={styles.container}>
      <RNMapView
        ref={mapRef}
        style={styles.map}
        provider={PROVIDER_DEFAULT}
        initialRegion={onTop ? onTop.region(initialRegion) : initialRegion}
        showsUserLocation
        showsCompass
        showsScale
        mapType="standard"
        mapPadding={onTop?.padding}
        onMapReady={checkAway}
        onRegionChangeComplete={checkAway}
        onUserLocationChange={({ nativeEvent: { coordinate: at } }) => {
          // Before the first fix it reports 0, 0 with no time.
          if (!at?.timestamp) return;
          const before = phone.current;
          phone.current = { latitude: at.latitude, longitude: at.longitude };
          // It reports every second, also from a phone lying on the table.
          if (!before || haversineKm(before.latitude, before.longitude, at.latitude, at.longitude) > 0.5) checkAway();
        }}
      >
        {markers.map((marker) => (
          <Marker
            key={marker.key}
            ref={(r) => { if (r) markerRefs.current.set(marker.key, r); }}
            coordinate={{
              latitude: marker.latitude,
              longitude: marker.longitude,
            }}
            onSelect={() => handleMarkerSelect(marker)}
          />
        ))}
      </RNMapView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  map: {
    flex: 1,
  },
});
