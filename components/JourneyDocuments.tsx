import { Children, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Flag } from './Flag';
import { listCardStyles } from './ListCard';
import { Colors } from '../constants/colors';
import { Typography } from '../constants/typography';
import type { JourneyDocument } from '../lib/database';
import { kindWord, walletDocuments } from '../lib/documents';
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
  loaded,
  visaCode,
  visaFound = false,
}: {
  journeyId: number;
  documents: JourneyDocument[];
  /** False until the documents are read: the tile says nothing yet. */
  loaded: boolean;
  /** The country of a stored visa this trip could take over; the page offers it, the tile says so. */
  visaCode?: string | null;
  /** The other way round: a visa filed here that the tracker does not count yet. */
  visaFound?: boolean;
}) {
  const { t } = useTranslation();
  const documents = walletDocuments(allDocuments);
  const kinds = new Set(documents.map((d) => d.kind));
  const open = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({ pathname: '/(tabs)/(plans)/documents', params: { journeyId: String(journeyId) } });
  };

  const state = visaCode
    ? t('trip.visaToAdd')
    : visaFound
    ? t('trip.visaFound')
    : documents.length === 0
    ? loaded ? t('trip.documentsEmpty') : ''
    : kinds.size === 1
    ? `${documents.length} ${kindWord(documents[0].kind, documents.length, t)}`
    : t('trip.documentsFiled', { count: documents.length });

  return <EntryTile icon="documents-outline" flag={visaCode} title={t('nav.documents')} state={state} onPress={open} />;
}

/**
 * One way into a page of the trip. A door first, as the cards of a stop's
 * sheet are (the symbol on its grey square, a chevron), and under it one
 * grey line with where the page stands: "1 of 3 booked", "643 EUR back",
 * "Nothing paid yet". The same in every state: with the numbers in bold the
 * four tiles looked restless beside each other. Room for about 22 characters.
 */
export function EntryTile({
  icon,
  flag,
  title,
  state,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  /** A country in place of the icon, while the page behind it offers its visa. */
  flag?: string | null;
  title: string;
  /** Empty until the page's data is read. */
  state: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={state ? `${title}, ${state}` : title}
      style={({ pressed }) => [styles.pressable, pressed && { opacity: 0.7 }]}
    >
      <Glass {...glassProps} style={[styles.tile, !hasGlass && styles.tileFallback]}>
        <View style={styles.titleRow}>
          <View style={styles.icon}>
            {flag ? <Flag code={flag} size={14} /> : <Ionicons name={icon} size={18} color={Colors.text} />}
          </View>
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
          <Ionicons name="chevron-forward" size={13} color={Colors.textTertiary} />
        </View>
        {/* One line in every state, so the tile does not grow when the answer arrives. */}
        <Text style={styles.state} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
          {state || ' '}
        </Text>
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
  // The corner of a stop card, which stands right below.
  tile: {
    flexGrow: 1,
    gap: 9,
    borderRadius: listCardStyles.shell.borderRadius,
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
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  icon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderCurve: 'continuous',
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { ...Typography.tileLabel, fontWeight: '600', color: Colors.text, flex: 1 },
  state: { ...Typography.cardMeta },
});
