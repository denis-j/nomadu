import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Image, type NativeScrollEvent, type NativeSyntheticEvent, Pressable, type ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Camera,
  DefaultLight,
  FilamentScene,
  FilamentView,
  RenderCallbackContext,
  useFilamentContext,
  useModel,
} from 'react-native-filament';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';
import { useSharedValue, type ISharedValue } from 'react-native-worklets-core';
import { BADGE_OUTLINE, badgeImage, badgeModel } from './CountryBadge3D';
import { Typography } from '../constants/typography';
import { useTranslation } from '../contexts/LanguageContext';
import { useGlbUri } from '../hooks/useGlbUri';
import type { BadgeInfo } from '../lib/badges';
import { formatDay } from '../lib/days';

export interface ShowcaseItem extends BadgeInfo {
  /** First day in the country, null while the place on the shelf is empty. */
  earnedOn: string | null;
}

const STAGE_H = 320;
/** Where the badges stand, from the top of the stage. */
const SHELF_Y = 258;
/** From one badge to the next: the neighbours look in from both sides. */
const STEP = 216;
const BADGE_SIZE = 204;

// The 3D side of the same measures. A badge is about two units tall, scaled
// as on its own sheet; the camera stands where that comes out as BADGE_SIZE.
const SIZE = 1.9;
const SCALE = 2.2;
const PER_UNIT = BADGE_SIZE / (SIZE * SCALE);
const FOCAL_LENGTH = 28;
const CAMERA_Z = (STAGE_H / PER_UNIT) * (FOCAL_LENGTH / 24);
const FLOOR = (STAGE_H / 2 - SHELF_Y) / PER_UNIT;

/**
 * The cabinet: every badge on one long shelf, to swipe or tap along. The earned ones
 * stand there in 3D, the others are pale outlines waiting for their country.
 *
 * All of it is a single 3D stage, and only the badges around the middle are
 * loaded: an engine per badge would cost about 42 MB each.
 */
export function BadgeShowcase({ items, width }: { items: ShowcaseItem[]; width: number }) {
  const { t, countryName } = useTranslation();
  // Written by the scroll view, read each frame on the render thread.
  const position = useSharedValue(0);
  const [scrollX] = useState(() => new Animated.Value(0));
  const [index, setIndex] = useState(0);
  const current = useRef(0);
  const scroller = useRef<ScrollView>(null);
  // Two, because iOS cancels the touch as soon as it becomes a drag.
  const touched = useRef(false);
  const dragged = useRef(false);
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const shown = items[index];

  // A tap stops a shelf that is still moving, wherever it is, and iOS does not
  // snap then. So once it lies still with no finger on it, it is put right.
  const settle = () => {
    clearTimeout(rest.current);
    rest.current = setTimeout(() => {
      const off = Math.abs(position.value - Math.round(position.value));
      if (!touched.current && !dragged.current && off > 0.01) scroller.current?.scrollTo({ x: current.current * STEP, animated: true });
    }, 150);
  };
  useEffect(() => () => clearTimeout(rest.current), []);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const at = e.nativeEvent.contentOffset.x / STEP;
    position.value = at;
    settle();
    const next = Math.max(0, Math.min(items.length - 1, Math.round(at)));
    if (next === current.current) return;
    current.current = next;
    Haptics.selectionAsync();
    setIndex(next);
  };

  // A neighbour comes to the middle, the one in the middle makes way for the next.
  const onTap = (i: number) => {
    const to = i === current.current ? Math.min(i + 1, items.length - 1) : i;
    scroller.current?.scrollTo({ x: to * STEP, animated: true });
  };

  return (
    <View style={[styles.cabinet, { width }]}>
      <Shelf />
      {/* Under the 3D stage, moved by the same scroll. */}
      <Animated.View style={[styles.shades, { left: (width - STEP) / 2, transform: [{ translateX: Animated.multiply(scrollX, -1) }] }]}>
        {items.map((item, i) => item.earnedOn && <Shade key={item.code} left={i * STEP} />)}
      </Animated.View>
      <View style={styles.stage} pointerEvents="none">
        <FilamentScene>
          <Stage items={items} index={index} position={position} />
        </FilamentScene>
      </View>
      <Animated.ScrollView
        ref={scroller}
        horizontal
        style={styles.stage}
        showsHorizontalScrollIndicator={false}
        snapToInterval={STEP}
        decelerationRate="fast"
        scrollEventThrottle={8}
        onTouchStart={() => { touched.current = true; }}
        onTouchEnd={() => { touched.current = false; settle(); }}
        onTouchCancel={() => { touched.current = false; settle(); }}
        onScrollBeginDrag={() => { dragged.current = true; }}
        onScrollEndDrag={() => { dragged.current = false; settle(); }}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true, listener: onScroll })}
        contentContainerStyle={{ paddingHorizontal: (width - STEP) / 2 }}
      >
        {items.map((item, i) => (
          <Pressable
            key={item.code}
            style={styles.place}
            onPress={() => onTap(i)}
            accessibilityLabel={countryName(item.name)}
          >
            {!item.earnedOn && <Image source={badgeImage(item.code)} style={styles.outline} />}
          </Pressable>
        ))}
      </Animated.ScrollView>
      <View style={styles.caption} pointerEvents="none">
        <Text style={styles.name} numberOfLines={1}>{shown ? countryName(shown.name) : ''}</Text>
        <Text style={styles.meta} numberOfLines={1}>
          {shown?.earnedOn ? t('badge.earned', { date: formatDay(shown.earnedOn) }) : t('badge.notYet')}
        </Text>
      </View>
    </View>
  );
}

function Stage({ items, index, position }: { items: ShowcaseItem[]; index: number; position: ISharedValue<number> }) {
  return (
    <FilamentView style={styles.fill} enableTransparentRendering>
      {/* A little from above, so the badges stand on the shelf and do not float in front of it. */}
      <Camera cameraPosition={[0, 1.1, CAMERA_Z]} cameraTarget={[0, 0, 0]} focalLengthInMillimeters={FOCAL_LENGTH} />
      <DefaultLight />
      {items.map((item, i) =>
        item.earnedOn && Math.abs(i - index) <= 2 ? <Exhibit key={item.code} code={item.code} place={i} position={position} /> : null,
      )}
    </FilamentView>
  );
}

const Exhibit = memo(function Exhibit({ code, place, position }: { code: string; place: number; position: ISharedValue<number> }) {
  const uri = useGlbUri(badgeModel(code));
  return uri ? <StandingBadge uri={uri} place={place} position={position} /> : null;
});

function StandingBadge({ uri, place, position }: { uri: string; place: number; position: ISharedValue<number> }) {
  const source = useMemo(() => ({ uri }), [uri]);
  const model = useModel(source);
  const { transformManager } = useFilamentContext();
  const born = useSharedValue(-1);

  // Set in full every frame: scale, turn, then the place on the shelf.
  RenderCallbackContext.useRenderCallback(({ passedSeconds }) => {
    'worklet';
    if (model.state !== 'loaded') return;
    if (born.value < 0) born.value = passedSeconds;
    const grown = Math.min((passedSeconds - born.value) / 0.35, 1);
    const scale = SCALE * (0.8 + 0.2 * (1 - Math.pow(1 - grown, 3)));
    const away = place - position.value;
    const middle = Math.max(0, 1 - Math.abs(away));
    // The one in the middle sways, its neighbours turn towards it.
    const angle = -away * 0.55 + Math.sin(passedSeconds * 0.9) * 0.32 * middle;
    const root = model.rootEntity;
    // A packed model reports its size in raw steps, so only the proportions
    // count: the longer side of every badge is about SIZE.
    const [halfWidth, halfHeight] = model.boundingBox.halfExtent;
    const bottom = model.boundingBox.center[1] - (SIZE / 2) * (halfHeight / Math.max(halfWidth, halfHeight));
    transformManager.setEntityScale(root, [scale, scale, scale], false);
    transformManager.setEntityRotation(root, angle, [0, 1, 0], true);
    transformManager.setEntityPosition(root, [(away * STEP) / PER_UNIT, FLOOR - bottom * scale, 0], true);
  }, [model, place, position, born, transformManager]);

  return null;
}

/** A wooden board from edge to edge, in front of the page's own ground. */
function Shelf() {
  return (
    <>
      <LinearGradient colors={['#7A4E2E', '#B07C4E']} style={styles.board} />
      <LinearGradient colors={['#CF9C6C', '#94633B', '#6B4327']} style={styles.edge} />
      <LinearGradient colors={['rgba(11, 37, 65, 0.13)', 'rgba(11, 37, 65, 0)']} style={styles.below} />
    </>
  );
}

/** Where a badge stands on the shelf. */
function Shade({ left }: { left: number }) {
  return (
    <Svg width={STEP} height={40} style={[styles.shade, { left }]}>
      <Defs>
        <RadialGradient id="shade" cx="50%" cy="50%" rx="50%" ry="50%">
          <Stop offset="0" stopColor="#000" stopOpacity="0.5" />
          <Stop offset="1" stopColor="#000" stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Ellipse cx={STEP / 2} cy={20} rx={STEP / 2} ry={15} fill="url(#shade)" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  cabinet: {
    height: STAGE_H + 60,
    overflow: 'hidden',
  },
  stage: { position: 'absolute', top: 0, left: 0, right: 0, height: STAGE_H },
  fill: { flex: 1 },
  board: { position: 'absolute', left: 0, right: 0, top: SHELF_Y - 22, height: 48 },
  edge: { position: 'absolute', left: 0, right: 0, top: SHELF_Y + 26, height: 14 },
  below: { position: 'absolute', left: 0, right: 0, top: SHELF_Y + 40, height: 22 },
  shades: { position: 'absolute', top: SHELF_Y - 14 },
  shade: { position: 'absolute', top: 0 },
  place: { width: STEP, height: STAGE_H, alignItems: 'center' },
  outline: {
    position: 'absolute',
    top: SHELF_Y - BADGE_SIZE * 0.92,
    width: BADGE_SIZE * 0.92,
    height: BADGE_SIZE * 0.92,
    tintColor: BADGE_OUTLINE,
  },
  caption: { position: 'absolute', left: 16, right: 16, bottom: 4, alignItems: 'center', gap: 2 },
  name: { ...Typography.cardTitle },
  meta: { ...Typography.cardMeta },
});
