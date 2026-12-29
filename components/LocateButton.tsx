import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTranslation } from '../contexts/LanguageContext';
import { GlassDisc } from './GlassDisc';

/**
 * Brings the map back to where the phone is. Only there while the map looks
 * somewhere else. It grows and shrinks instead of fading: glass inside a
 * faded view stays invisible.
 */
export function LocateButton({ visible, bottom, onPress }: { visible: boolean; bottom: number; onPress: () => void }) {
  const { t } = useTranslation();
  const shown = useSharedValue(visible ? 1 : 0);
  const y = useSharedValue(bottom);
  useEffect(() => {
    shown.value = withTiming(visible ? 1 : 0, visible ? { duration: 320, easing: Easing.bezier(0.2, 0.9, 0.25, 1) } : { duration: 180, easing: Easing.out(Easing.cubic) });
  }, [visible, shown]);
  useEffect(() => {
    y.value = withTiming(bottom, { duration: 260 });
  }, [bottom, y]);
  const style = useAnimatedStyle(() => ({ bottom: y.value, transform: [{ scale: shown.value }] }));

  return (
    <Animated.View
      style={[styles.place, style]}
      pointerEvents={visible ? 'auto' : 'none'}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
    >
      <GlassDisc icon="navigate" size={20} onPress={onPress} label={t('map.toMyLocation')} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute', right: 16 },
});
