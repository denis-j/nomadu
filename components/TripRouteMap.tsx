import { useEffect, useMemo, useRef, useState } from 'react';
import { Image as RNImage, Platform, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import RNMapView, { PROVIDER_DEFAULT } from 'react-native-maps';
import Svg, { Circle, Path } from 'react-native-svg';
import Animated, { interpolate, useAnimatedProps, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { cachedMapSnapshot, storeMapSnapshot } from '../lib/mapSnapshot';
import { curveRoute, frameRoute, lineLength, stopFractions, svgPath, type Insets, type XY } from '../lib/routeGeometry';
import type { RoutePoint } from '../lib/tripPhase';
import { Colors } from '../constants/colors';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const MAP_PIN = require('../assets/icons/map-pin.png');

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
 * over it, which is what lets it bow, and draw itself in the landing moment.
 * Until the picture is there, and offline, the route stands on plain sky.
 */
export function TripRouteMap({
  route,
  width,
  height,
  insets,
  bold,
  progress,
  onPicture,
}: {
  route: RoutePoint[];
  width: number;
  height: number;
  /** What the route keeps clear of: flags, a title, the bar over the map. */
  insets: Insets;
  /** Thicker line and dots, for the large maps. */
  bold?: boolean;
  /** 0 to 1: the line draws itself over the dashed plan and pins land as it reaches them. */
  progress?: SharedValue<number>;
  /** The map is there (or never will be, for a trip no flat map can show). */
  onPicture?: () => void;
}) {
  const routeKey = route.map((p) => `${p.latitude.toFixed(4)},${p.longitude.toFixed(4)}`).join('|');
  const { top, bottom, left, right } = insets;
  const frame = useMemo(
    () => frameRoute(route, width, height, { top, bottom, left, right }),
    // routeKey stands for the route: a re-read hands over a new array each time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [routeKey, width, height, top, bottom, left, right],
  );
  const shape = useMemo(() => {
    const curve = curveRoute(frame.points);
    return { d: svgPath(curve), length: lineLength(curve), at: stopFractions(frame.points) };
  }, [frame]);

  const stroke = bold ? 3.4 : 2.6;
  return (
    <View style={{ width, height }} pointerEvents="none">
      <LinearGradient colors={['#8AD3FF', '#4DB4F5']} style={StyleSheet.absoluteFill} />
      <MapGround pictureKey={`${PICTURE}|${width}x${height}|${top},${bottom},${left},${right}|${routeKey}`} region={frame.region} width={width} height={height} onPicture={onPicture} />
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        {shape.length > 0 && (progress ? (
          <>
            <Path d={shape.d} stroke={HALO} strokeWidth={stroke * 0.7} strokeDasharray="1 7" strokeLinecap="round" fill="none" />
            <DrawnPath d={shape.d} length={shape.length} progress={progress} stroke={HALO} strokeWidth={stroke + 2} />
            <DrawnPath d={shape.d} length={shape.length} progress={progress} stroke={Colors.white} strokeWidth={stroke} />
          </>
        ) : (
          <>
            <Path d={shape.d} stroke={HALO} strokeWidth={stroke + 2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <Path d={shape.d} stroke={Colors.white} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </>
        ))}
        {!progress && frame.points.map((p, i) => (
          <Circle key={i} cx={p.x} cy={p.y} r={bold ? 5.5 : 3.8} fill={DOT} stroke={Colors.white} strokeWidth={bold ? 2.6 : 1.9} />
        ))}
      </Svg>
      {progress && frame.points.map((p, i) => <LandingPin key={i} at={shape.at[i]} point={p} progress={progress} />)}
    </View>
  );
}

function DrawnPath({ d, length, progress, stroke, strokeWidth }: { d: string; length: number; progress: SharedValue<number>; stroke: string; strokeWidth: number }) {
  // A round cap shows as a dot even on a line of no length, hence the opacity.
  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: length * (1 - progress.value),
    strokeOpacity: progress.value > 0.001 ? 1 : 0,
  }));
  return (
    <AnimatedPath
      animatedProps={animatedProps}
      d={d}
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeDasharray={`${length} ${length + 10}`}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  );
}

const PIN_W = 29;
const PIN_H = 34;

/** Drops onto its stop the moment the line arrives there, with a small bounce. */
function LandingPin({ at, point, progress }: { at: number; point: XY; progress: SharedValue<number> }) {
  // The last one has to be down when the line is through.
  const start = Math.min(at, 0.9);
  const style = useAnimatedStyle(() => {
    const p = interpolate(progress.value, [start, start + 0.1], [0, 1], 'clamp');
    return {
      opacity: Math.min(1, p * 3),
      transform: [
        { translateY: (1 - p) * -22 },
        { scale: interpolate(p, [0, 0.7, 1], [0.2, 1.18, 1]) },
      ],
    };
  });
  return (
    <Animated.View style={[styles.pin, { left: point.x - PIN_W / 2, top: point.y - PIN_H }, style]}>
      <RNImage source={MAP_PIN} style={styles.pinImage} resizeMode="contain" />
    </Animated.View>
  );
}

/** The map as a picture: from the cache, or photographed now, when it is this one's turn. */
export function MapGround({ pictureKey, region, width, height, onPicture }: { pictureKey: string; region: ReturnType<typeof frameRoute>['region']; width: number; height: number; onPicture?: () => void }) {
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
  const tell = useRef(onPicture);
  tell.current = onPicture;
  useEffect(() => {
    if (!missing) tell.current?.();
  }, [missing]);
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

const styles = StyleSheet.create({
  pin: { position: 'absolute', width: PIN_W, height: PIN_H },
  pinImage: { width: PIN_W, height: PIN_H },
});
