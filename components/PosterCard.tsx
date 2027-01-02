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
 * below. Destination guides, finished trips and places to stay are all drawn by
 * this, so they look alike; only the picture (`children`) differs.
 */
export function PosterCard({
  children,
  countries = [],
  lead,
  corner,
  said,
  title,
  titleLines = 1,
  meta,
  width = POSTER_WIDTH,
  height = POSTER_HEIGHT,
  onPress,
  onLongPress,
}: {
  /** The picture; it fills the card. */
  children: ReactNode;
  countries?: string[];
  /** A chip next to the flags. */
  lead?: ReactNode;
  /** Top right: what the card is compared by, a price. */
  corner?: ReactNode;
  /** What `lead` and `corner` show, in words: VoiceOver reads the card as one. */
  said?: string;
  title: string;
  titleLines?: number;
  meta: string;
  width?: number;
  height?: number;
  /** Without it the card only shows. */
  onPress?: () => void;
  onLongPress?: () => void;
}) {
  return (
    <TouchableOpacity
      style={[styles.card, { width, height }]}
      onPress={onPress}
      onLongPress={onLongPress}
      activeOpacity={0.9}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={[title, said, meta].filter(Boolean).join(', ')}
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
        {lead}
      </View>
      {corner && <View style={styles.corner}>{corner}</View>}
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={titleLines}>{title}</Text>
        {meta ? <Text style={styles.meta} numberOfLines={1}>{meta}</Text> : null}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: Colors.surfaceSecondary },
  flags: { position: 'absolute', top: 10, left: 10, flexDirection: 'row', alignItems: 'center', gap: 5 },
  corner: { position: 'absolute', top: 10, right: 10 },
  more: { ...Typography.caption, fontWeight: '700', color: Colors.text },
  text: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 12, gap: 2 },
  title: { ...Typography.titleSmall, fontSize: FontSize.body, fontWeight: '700', color: Colors.white },
  meta: { ...Typography.caption, fontSize: FontSize.caption2, fontWeight: '600', color: Colors.whiteAlpha75 },
});
