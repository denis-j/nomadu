import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Ionicons from '@expo/vector-icons/Ionicons';
import Svg, { Circle, Defs, Path, Text as SvgText, TextPath } from 'react-native-svg';
import { Colors } from '../constants/colors';
import { FontSize } from '../constants/typography';

const SIZE = 128;
const C = SIZE / 2;
const INK = Colors.cloudyButtonText;
/** Baselines of the two lines of text: the upper one reads outwards, the lower one inwards. */
const TOP_R = 46;
const BOTTOM_R = 54;
/** How far the upper line may reach around, in degrees to each side of the top. */
const TOP_REACH = 112;
const BOTTOM_REACH = 82;

const at = (r: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return `${(C + r * Math.sin(a)).toFixed(2)} ${(C - r * Math.cos(a)).toFixed(2)}`;
};
const TOP_ARC = `M${at(TOP_R, -TOP_REACH)} A${TOP_R} ${TOP_R} 0 1 1 ${at(TOP_R, TOP_REACH)}`;
const BOTTOM_ARC = `M${at(BOTTOM_R, 180 + BOTTOM_REACH)} A${BOTTOM_R} ${BOTTOM_R} 0 0 0 ${at(BOTTOM_R, 180 - BOTTOM_REACH)}`;

/** The largest size, up to `max`, at which capitals still fit on the arc. */
const fit = (text: string, r: number, reach: number, max: number) =>
  Math.min(max, (((2 * reach * Math.PI) / 180) * r) / (Math.max(1, text.length) * 0.86));

/**
 * The passport stamp of a finished trip: where, and from when to when. It
 * works for every country, and it is pressed onto the card as the page opens.
 */
export function TripStamp({ place, dates }: { place: string; dates: string }) {
  const press = useSharedValue(0);
  useEffect(() => {
    press.value = withDelay(350, withTiming(1, { duration: 260, easing: Easing.in(Easing.cubic) }));
  }, [press]);
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, press.value * 2) * 0.86,
    transform: [{ rotate: '-12deg' }, { scale: 1.55 - 0.55 * press.value }],
  }));

  const top = place.toLocaleUpperCase();
  const bottom = dates.toLocaleUpperCase();
  return (
    <Animated.View style={[styles.stamp, style]} accessible accessibilityLabel={`${place}, ${dates}`}>
      <Svg width={SIZE} height={SIZE}>
        <Defs>
          <Path id="stampTop" d={TOP_ARC} />
          <Path id="stampBottom" d={BOTTOM_ARC} />
        </Defs>
        <Circle cx={C} cy={C} r={60} stroke={INK} strokeWidth={2.6} fill="none" />
        <Circle cx={C} cy={C} r={37} stroke={INK} strokeWidth={1.3} fill="none" />
        <SvgText fill={INK} fontSize={fit(top, TOP_R, TOP_REACH, FontSize.footnote)} fontWeight="700" letterSpacing={1.2} textAnchor="middle">
          <TextPath href="#stampTop" startOffset="50%">{top}</TextPath>
        </SvgText>
        <SvgText fill={INK} fontSize={fit(bottom, BOTTOM_R, BOTTOM_REACH, FontSize.caption2)} fontWeight="600" letterSpacing={0.8} textAnchor="middle">
          <TextPath href="#stampBottom" startOffset="50%">{bottom}</TextPath>
        </SvgText>
      </Svg>
      <View style={styles.plane} pointerEvents="none">
        <Ionicons name="airplane" size={34} color={INK} style={styles.planeTilt} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Taller than the text beside it; the card keeps its height, the stamp uses its padding.
  stamp: { width: SIZE, height: SIZE, marginVertical: -14, marginRight: -6 },
  plane: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  planeTilt: { transform: [{ rotate: '-25deg' }] },
});
