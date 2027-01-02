import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import RNMapView, { PROVIDER_DEFAULT } from 'react-native-maps';
import Svg, { Circle, Path } from 'react-native-svg';
import { cachedMapSnapshot, storeMapSnapshot } from '../lib/mapSnapshot';
import { curveRoute, frameRoute, svgPath, type Insets } from '../lib/routeGeometry';
import type { RoutePoint } from '../lib/tripPhase';
import { Colors } from '../constants/colors';

/** Bump when the picture under the route changes, so old ones are not reused. */
const PICTURE = 'route1';
const DOT = '#F0325A';
const HALO = 'rgba(11, 61, 110, 0.45)';
/** Offline the map never reports ready; the next one in line should not wait for it. */
const GIVE_UP_MS = 15000;

// One map at a time. A live map is the most expensive view there is, and an
// album of twenty trips would mount twenty of them at once on its first visit.
let current: symbol | null = null;
const line: { id: symbol; start: () => void }[] = [];

function next(): void {
  const turn = line.shift();
  current = turn?.id ?? null;
  turn?.start();
}

function takeTurn(start: () => void): () => void {
  const id = Symbol('map');
  line.push({ id, start });
  if (current === null) next();
  return () => {
    if (current === id) next();
    else {
      const at = line.findIndex((w) => w.id === id);
      if (at >= 0) line.splice(at, 1);
    }
  };
}

/**
 * The route of a finished trip: flown, so the line is solid where a plan is
 * dashed. The map is a picture (drawn once, then cached) and the route lies
 * over it, which is what lets it bow.
 * Until the picture is there, and offline, the route stands on plain sky.
 */
export function TripRouteMap({
  route,
  width,
  height,
  insets,
  bold,
}: {
  route: RoutePoint[];
  width: number;
  height: number;
  /** What the route keeps clear of: flags, a title, the bar over the map. */
  insets: Insets;
  /** Thicker line and dots, for the large maps. */
  bold?: boolean;
}) {
  const routeKey = route.map((p) => `${p.latitude.toFixed(4)},${p.longitude.toFixed(4)}`).join('|');
  const { top, bottom, left, right } = insets;
  const frame = useMemo(
    () => frameRoute(route, width, height, { top, bottom, left, right }),
    // routeKey stands for the route: a re-read hands over a new array each time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [routeKey, width, height, top, bottom, left, right],
  );
  const d = useMemo(() => svgPath(curveRoute(frame.points)), [frame]);

  const stroke = bold ? 3.4 : 2.6;
  return (
    <View style={{ width, height }} pointerEvents="none">
      <LinearGradient colors={['#8AD3FF', '#4DB4F5']} style={StyleSheet.absoluteFill} />
      <MapGround pictureKey={`${PICTURE}|${width}x${height}|${top},${bottom},${left},${right}|${routeKey}`} region={frame.region} width={width} height={height} />
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        {frame.points.length > 1 && (
          <>
            <Path d={d} stroke={HALO} strokeWidth={stroke + 2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <Path d={d} stroke={Colors.white} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </>
        )}
        {frame.points.map((p, i) => (
          <Circle key={i} cx={p.x} cy={p.y} r={bold ? 5.5 : 3.8} fill={DOT} stroke={Colors.white} strokeWidth={bold ? 2.6 : 1.9} />
        ))}
      </Svg>
    </View>
  );
}

/** The map as a picture: from the cache, or photographed now, when it is this one's turn. */
export function MapGround({ pictureKey, region, width, height }: { pictureKey: string; region: ReturnType<typeof frameRoute>['region']; width: number; height: number }) {
  const [picture, setPicture] = useState<string | null>(() => (region ? cachedMapSnapshot(pictureKey) : null));
  // Only a picture taken just now fades in; one from the cache is simply there.
  const [fresh, setFresh] = useState(false);
  const [turn, setTurn] = useState(false);
  const [ready, setReady] = useState(false);
  const mapRef = useRef<RNMapView>(null);
  const release = useRef<() => void>(() => {});

  const [shownFor, setShownFor] = useState(pictureKey);
  if (shownFor !== pictureKey) {
    setShownFor(pictureKey);
    setPicture(region ? cachedMapSnapshot(pictureKey) : null);
    setFresh(false);
    setTurn(false);
    setReady(false);
  }

  const missing = !!region && !picture;
  useEffect(() => {
    if (!missing) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const leave = takeTurn(() => {
      setTurn(true);
      timer = setTimeout(() => {
        setTurn(false);
        leave();
      }, GIVE_UP_MS);
    });
    release.current = leave;
    return () => {
      clearTimeout(timer);
      leave();
    };
  }, [missing, pictureKey]);

  useEffect(() => {
    if (!turn || !ready || !region) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const path = await mapRef.current?.takeSnapshot({ region, width, height, format: 'png', quality: 1, result: 'file' });
        if (!path) throw new Error('no picture');
        const uri = storeMapSnapshot(pictureKey, path);
        if (cancelled) return;
        setFresh(true);
        setPicture(uri);
      } catch (err) {
        // The route stays on the sky; the next visit tries again.
        console.warn('[TripRouteMap] snapshot failed:', err);
      }
      if (cancelled) return;
      setTurn(false);
      release.current();
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [turn, ready, region, pictureKey, width, height]);

  if (picture) {
    return <Image source={{ uri: picture }} style={StyleSheet.absoluteFill} contentFit="cover" transition={fresh ? 350 : 0} />;
  }
  if (!turn || !region) return null;
  return (
    <>
      <RNMapView
        key={pictureKey}
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        provider={PROVIDER_DEFAULT}
        initialRegion={region}
        // Google Maps is ready before its tiles are drawn, see JourneyMapCard.
        {...(Platform.OS === 'android' ? { onMapLoaded: () => setReady(true) } : { onMapReady: () => setReady(true) })}
        scrollEnabled={false}
        zoomEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        mapType="standard"
      />
      {/* The map works behind the sky, it is not shown while it loads. */}
      <LinearGradient colors={['#8AD3FF', '#4DB4F5']} style={StyleSheet.absoluteFill} />
    </>
  );
}
