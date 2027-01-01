import { Children, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Flag } from './Flag';
import { Colors } from '../constants/colors';
import { Typography } from '../constants/typography';
import type { JourneyDocument } from '../lib/database';
import { summarizeKinds, walletDocuments } from '../lib/documents';
import { useTranslation } from '../contexts/LanguageContext';

const hasGlass = isLiquidGlassAvailable();
const Glass = hasGlass ? GlassView : View;
const glassProps = hasGlass ? { glassEffectStyle: 'regular' as const } : {};

/**
 * The ways from the top of the itinerary into the trip's pages, two in a row.
 * One under the other they pushed the first stop off the screen once there
 * were four. A last one without a partner takes the whole row.
 */
export function EntryGrid({ children }: { children: ReactNode }) {
  return (
    <View style={styles.grid}>
      {Children.map(children, (child) => (child ? <View style={styles.cell}>{child}</View> : null))}
    </View>
  );
}

/** The way into a journey's documents. The documents themselves live on their own screen. */
export function DocumentsEntryTile({
  journeyId,
  documents: allDocuments,
  visaCode,
}: {
  journeyId: number;
  documents: JourneyDocument[];
  /** The country of a stored visa this trip could take over; the page offers it, the tile says so. */
  visaCode?: string | null;
}) {
  const { t } = useTranslation();
  const documents = walletDocuments(allDocuments);
  const kinds = new Set(documents.map((d) => d.kind));
  const open = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({ pathname: '/(tabs)/(plans)/documents', params: { journeyId: String(journeyId) } });
  };

  const sub = visaCode
    ? t('visaDoc.addToTrip')
    : documents.length === 0
    ? t('addStop.documentsSub')
    : kinds.size === 1
    ? summarizeKinds(documents.map((d) => d.kind), t)
    : t('docKind.total', { count: documents.length });

  return <EntryTile icon="documents-outline" flag={visaCode} title={t('nav.documents')} sub={sub} onPress={open} />;
}

/**
 * One way into a page of the trip: icon and title, under them one grey line
 * with where things stand. The line has room for about 22 characters.
 */
export function EntryTile({
  icon,
  flag,
  title,
  sub,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  /** A country in place of the icon, while the page behind it offers its visa. */
  flag?: string | null;
  title: string;
  sub: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${sub}`}
      style={({ pressed }) => [styles.pressable, pressed && { opacity: 0.7 }]}
    >
      <Glass {...glassProps} style={[styles.tile, !hasGlass && styles.tileFallback]}>
        <View style={styles.titleRow}>
          {flag ? <Flag code={flag} size={14} /> : <Ionicons name={icon} size={18} color={Colors.text} />}
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
        </View>
        <Text style={styles.sub} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{sub}</Text>
      </Glass>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // 16 before the timeline, like the map.
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16 },
  // Two fit beside each other, three do not.
  cell: { flexGrow: 1, flexBasis: '40%', minWidth: 0 },
  pressable: { flexGrow: 1 },
  // Same radius as a stop card.
  tile: {
    flexGrow: 1,
    gap: 3,
    borderRadius: 18,
    borderCurve: 'continuous',
    paddingVertical: 12,
    paddingHorizontal: 14,
    overflow: 'hidden',
  },
  tileFallback: {
    backgroundColor: Colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  title: { ...Typography.titleSmall, flexShrink: 1 },
  sub: { ...Typography.bodySmall, color: Colors.textSecondary },
});
