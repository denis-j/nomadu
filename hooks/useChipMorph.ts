import { useEffect } from 'react';
import { Easing, Extrapolation, interpolate, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

// Open on a curve that pulls hard and settles softly, the feel of the
// system's morphing pieces; close quicker. Both ran 400 ms on one curve
// before, which read as mechanical. A clamped spring was tried: it crept on
// for 300 ms after the move looked done and then snapped into place.
export const CHIP_OPEN = { duration: 440, easing: Easing.bezier(0.2, 0.9, 0.25, 1) };
const CHIP_CLOSE = { duration: 260, easing: Easing.out(Easing.cubic) };
const CLAMP = Extrapolation.CLAMP;

/**
 * How a glass chip unfolds into a card: the Map tab's place chip and the title
 * chip of a trip. One hook for both, so they move alike. `progress` runs from
 * 0 (chip) to 1 (card); the chip gives a little under the finger.
 */
export function useChipMorph(open: boolean) {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withTiming(open ? 1 : 0, open ? CHIP_OPEN : CHIP_CLOSE);
  }, [open, progress]);

  const press = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: press.value }] }));
  const onPressIn = () => { press.value = withTiming(0.97, { duration: 90 }); };
  const onPressOut = () => { press.value = withTiming(1, { duration: 160, easing: Easing.out(Easing.cubic) }); };

  return { progress, pressStyle, onPressIn, onPressOut };
}

/**
 * The content of the card comes in after the card has made room, sliding down
 * a few points as it fades, the second part a beat after the first.
 */
export function useChipReveal(progress: SharedValue<number>, part: 1 | 2) {
  const from = part === 1 ? 0.35 : 0.5;
  const shown = part === 1 ? 0.85 : 1;
  return useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [from, shown], [0, 1], CLAMP),
    transform: [{ translateY: interpolate(progress.value, [from, 1], [-6, 0], CLAMP) }],
  }));
}
