import type { ReactNode } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Flag } from './Flag';
import { Colors } from '../constants/colors';
import { Typography, FontSize } from '../constants/typography';

export const POSTER_WIDTH = 140;
export const POSTER_HEIGHT = 200;
export const POSTER_GAP = 12;
const MAX_FLAGS = 3;

/**
 * The poster of the Plan tab: a picture, flags on top, a name and one line
 * below. Destination guides and finished trips are both drawn by this, so the
 * two rows look alike; only the picture (`children`) differs.
 */
export function PosterCard({
  children,
  countries,
  title,
  meta,
  width = POSTER_WIDTH,
  height = POSTER_HEIGHT,
  onPress,
  onLongPress,
}: {
  /** The picture; it fills the card. */
  children: ReactNode;
  countries: string[];
  title: string;
  meta: string;
  width?: number;
  height?: number;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  return (
    <TouchableOpacity
      style={[styles.card, { width, height }]}
      onPress={onPress}
      onLongPress={onLongPress}
      activeOpacity={0.9}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${meta}`}
    >
      {children}
      {/* Only the lower half darkens, and only as far as the name needs. */}
      <LinearGradient
        colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.75)']}
        locations={[0.45, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <View style={styles.flags}>
        {countries.slice(0, MAX_FLAGS).map((code) => <Flag key={code} code={code} size={20} />)}
        {countries.length > MAX_FLAGS && <Text style={styles.more}>+{countries.length - MAX_FLAGS}</Text>}
      </View>
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        <Text style={styles.meta} numberOfLines={1}>{meta}</Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: Colors.surfaceSecondary },
  flags: { position: 'absolute', top: 10, left: 10, flexDirection: 'row', alignItems: 'center', gap: 5 },
  more: { ...Typography.caption, fontWeight: '700', color: Colors.text },
  text: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 12, gap: 2 },
  title: { ...Typography.titleSmall, fontSize: FontSize.body, fontWeight: '700', color: Colors.white },
  meta: { ...Typography.caption, fontSize: FontSize.caption2, fontWeight: '600', color: Colors.whiteAlpha75 },
});
