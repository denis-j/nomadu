import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import {
  Camera,
  DefaultLight,
  FilamentScene,
  FilamentView,
  Model,
  useCameraManipulator,
  useSkybox,
} from 'react-native-filament';
import { Colors } from '../constants/colors';
import { useGlbUri } from '../hooks/useGlbUri';

// Country-code → GLB module. Add new badges here as you create the assets,
// scripts/badges builds them.
const COUNTRY_BADGES: Record<string, number> = {
  TH: require('../assets/glb/thailand.glb'),
  VN: require('../assets/glb/vietnam.glb'),
  IT: require('../assets/glb/italy.glb'),
  ES: require('../assets/glb/spain.glb'),
  PL: require('../assets/glb/poland.glb'),
  ID: require('../assets/glb/indonesia.glb'),
  CN: require('../assets/glb/china.glb'),
  JP: require('../assets/glb/japan.glb'),
  MX: require('../assets/glb/mexico.glb'),
  PT: require('../assets/glb/portugal.glb'),
  DE: require('../assets/glb/germany.glb'),
  FR: require('../assets/glb/france.glb'),
  GR: require('../assets/glb/greece.glb'),
  GB: require('../assets/glb/unitedkingdom.glb'),
  NL: require('../assets/glb/netherlands.glb'),
  HR: require('../assets/glb/croatia.glb'),
  TR: require('../assets/glb/turkey.glb'),
  EG: require('../assets/glb/egypt.glb'),
  MA: require('../assets/glb/morocco.glb'),
  US: require('../assets/glb/usa.glb'),
  BR: require('../assets/glb/brazil.glb'),
  AU: require('../assets/glb/australia.glb'),
  CZ: require('../assets/glb/czechia.glb'),
  MY: require('../assets/glb/malaysia.glb'),
  PH: require('../assets/glb/philippines.glb'),
};

export function badgeModel(countryCode: string): number {
  return COUNTRY_BADGES[countryCode.toUpperCase()];
}

export function hasCountryBadge(countryCode: string | null | undefined): boolean {
  if (!countryCode) return false;
  return !!COUNTRY_BADGES[countryCode.toUpperCase()];
}

interface CountryBadge3DProps {
  countryCode: string;
  /** Fixed height in px. Omit (or pass undefined) to fill the parent (flex: 1). */
  height?: number;
  /** Background color of the canvas, defaults to the app background so it blends seamlessly */
  backgroundColor?: string;
}

export function CountryBadge3D({
  countryCode,
  height,
  backgroundColor = Colors.background,
}: CountryBadge3DProps) {
  const source = COUNTRY_BADGES[countryCode.toUpperCase()];
  if (!source) return null;

  const sizingStyle = height != null ? { height } : { flex: 1 };

  return (
    <GestureHandlerRootView style={[styles.wrap, sizingStyle, { backgroundColor }]}>
      <FilamentScene>
        <Scene source={source} distance={height != null ? 6.3 : 14.5} />
      </FilamentScene>
    </GestureHandlerRootView>
  );
}

// The view's height sets the scale, so a short stage needs the camera closer.
function Scene({ source, distance }: { source: number; distance: number }) {
  // No skybox: the canvas is transparent and the view behind it shows through.
  // A colored skybox went through tone mapping and came out beige on a light ground.
  useSkybox(null);

  const cameraManipulator = useCameraManipulator({
    orbitHomePosition: [0, 0, distance],
    targetPosition: [0, 0, 0],
    orbitSpeed: [0.006, 0.006],
  });

  const [viewSize, setViewSize] = useState({ w: 1, h: 1 });
  const uri = useGlbUri(source);

  const pan = Gesture.Pan()
    .runOnJS(true)
    .onBegin((e) => cameraManipulator?.grabBegin(e.x, e.y, false))
    .onUpdate((e) => cameraManipulator?.grabUpdate(e.x, e.y))
    .onEnd(() => cameraManipulator?.grabEnd());

  const pinch = Gesture.Pinch()
    .runOnJS(true)
    .onUpdate((e) => {
      const delta = (1 - e.scale) * 2;
      cameraManipulator?.scroll(viewSize.w / 2, viewSize.h / 2, delta);
    });

  const gesture = Gesture.Simultaneous(pan, pinch);

  return (
    <GestureDetector gesture={gesture}>
      <FilamentView
        style={styles.filament}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setViewSize({ w: width, h: height });
        }}
      >
        <Camera cameraManipulator={cameraManipulator} />
        <DefaultLight />
        {uri && <Model source={{ uri }} scale={[2.2, 2.2, 2.2]} />}
      </FilamentView>
    </GestureDetector>
  );
}

// ─── Non-interactive preview ────────────────────────────────────────────────
// Used inside small tiles (stats badges row, library grid).
//
// These used to mount a <FilamentScene> per tile, and each one is a complete
// Filament engine: its own Metal context, swapchain and render thread. Measured
// on an iPhone 17 Pro simulator, opening the badge library with seven earned
// badges took the app from 213 MB to 508 MB, about 42 MB per tile. That cost is
// the engine itself, not the model, so shrinking the GLBs does nothing for it,
// and it scales with the number of countries.
//
// The tiles never animated (fixed camera, orbitSpeed 0, one frame per second),
// so a baked image is indistinguishable from what the engine drew. Real 3D is
// still used in the fullscreen badge screen, where it can be rotated.
//
// The images were rendered by the app itself, so the lighting matches exactly.
// They are cut out: the badge stands on the bottom edge of a square without a
// ground, so the showcase uses them too. To regenerate one,
// screenshot <CountryBadge3D> once on white and once on black; the difference
// between the two is the transparency.

/** The colour of a badge that is only an outline yet, here and in the showcase. */
export const BADGE_OUTLINE = '#DDE1E6';

const BADGE_IMAGES: Record<string, number> = {
  TH: require('../assets/badges/th.webp'),
  VN: require('../assets/badges/vn.webp'),
  ID: require('../assets/badges/id.webp'),
  CN: require('../assets/badges/cn.webp'),
  IT: require('../assets/badges/it.webp'),
  ES: require('../assets/badges/es.webp'),
  PL: require('../assets/badges/pl.webp'),
  JP: require('../assets/badges/jp.webp'),
  MX: require('../assets/badges/mx.webp'),
  PT: require('../assets/badges/pt.webp'),
  DE: require('../assets/badges/de.webp'),
  FR: require('../assets/badges/fr.webp'),
  GR: require('../assets/badges/gr.webp'),
  GB: require('../assets/badges/gb.webp'),
  NL: require('../assets/badges/nl.webp'),
  HR: require('../assets/badges/hr.webp'),
  TR: require('../assets/badges/tr.webp'),
  EG: require('../assets/badges/eg.webp'),
  MA: require('../assets/badges/ma.webp'),
  US: require('../assets/badges/us.webp'),
  BR: require('../assets/badges/br.webp'),
  AU: require('../assets/badges/au.webp'),
  CZ: require('../assets/badges/cz.webp'),
  MY: require('../assets/badges/my.webp'),
  PH: require('../assets/badges/ph.webp'),
};

/** The cut-out picture of a badge. */
export function badgeImage(countryCode: string): number {
  return BADGE_IMAGES[countryCode.toUpperCase()];
}

/** The picture for a tile. `locked`: only its outline, for a country still to come. */
export function CountryBadge3DPreview({ countryCode, locked = false }: { countryCode: string; locked?: boolean }) {
  const source = badgeImage(countryCode);
  if (!source) return null;

  return (
    <View style={styles.previewWrap} pointerEvents="none">
      {/* Mounted anew when it is earned: iOS keeps an image tinted after the tint is gone. */}
      <Image key={String(locked)} source={source} style={[styles.previewImage, locked && styles.outline]} resizeMode="contain" />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
  },
  filament: { flex: 1 },
  previewWrap: {
    flex: 1,
    width: '100%',
    overflow: 'hidden',
    padding: '4%',
  },
  outline: { tintColor: BADGE_OUTLINE },
  previewImage: {
    width: '100%',
    height: '100%',
  },
});
