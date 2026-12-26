import { useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { CloudBackdrop, type CloudPatch } from './CloudBackdrop';

/**
 * Cloud patches for a card's proportions. The button's set is tuned for a
 * low strip; a card has room for a few larger, softer masses, drifting up
 * from the lower left the way the "N" in the logo does.
 */
const CARD_PATCHES: CloudPatch[] = [
  { x: 0.20, y: 0.78, rx: 0.24, ry: 0.34 },
  { x: 0.50, y: 0.92, rx: 0.20, ry: 0.26 },
  { x: 0.80, y: 0.28, rx: 0.18, ry: 0.30 },
  { x: 0.92, y: 0.80, rx: 0.12, ry: 0.22 },
  { x: 0.48, y: 0.10, rx: 0.14, ry: 0.16 },
];

/**
 * The one headline card of a page, painted with the brand's cloud surface:
 * the days on Tracking, the days of a finished trip. The CloudBackdrop is the
 * same rendering the primary button uses, so the card belongs to the app
 * instead of to a template.
 */
export function CloudCard({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  return (
    <View
      style={[styles.card, style]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width !== size.w || height !== size.h) setSize({ w: width, h: height });
      }}
    >
      <CloudBackdrop width={size.w} height={size.h} patches={CARD_PATCHES} blur={7} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 24,
    borderCurve: 'continuous',
    overflow: 'hidden',
    padding: 20,
    minHeight: 148,
    justifyContent: 'center',
    // Same glassy edge as the button, so the two read as one material.
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.6)',
  },
});
