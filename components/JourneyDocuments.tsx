import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Flag } from './Flag';
import { Colors } from '../constants/colors';
import { Typography } from '../constants/typography';
import type { JourneyDocument, JourneyTraveller } from '../lib/database';
import { summarizeKinds, walletDocuments } from '../lib/documents';
import { useTranslation } from '../contexts/LanguageContext';

const hasGlass = isLiquidGlassAvailable();
const Glass = hasGlass ? GlassView : View;
const glassProps = hasGlass ? { glassEffectStyle: 'regular' as const } : {};

/**
 * The one-line way into a journey's documents, sitting with the trip summary
 * at the top of the itinerary.
 *
 * The documents themselves live on their own screen. A first version put the
 * whole list into the itinerary's footer, where the timeline line ran through
 * it and four documents took a screen; a folder is not a stop and does not
 * belong in the timeline column.
 */
export function DocumentsEntryCard({
  journeyId,
  documents: allDocuments,
  travellers,
  visaCountry,
  visaCode,
}: {
  journeyId: number;
  documents: JourneyDocument[];
  travellers: JourneyTraveller[];
  /** The country of a stored visa this trip could take over; the page offers it, the line says so. */
  visaCountry?: string | null;
  visaCode?: string | null;
}) {
  const { t } = useTranslation();
  const documents = walletDocuments(allDocuments);
  const open = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({ pathname: '/(tabs)/(plans)/documents', params: { journeyId: String(journeyId) } });
  };

  const sub = visaCountry
    ? t('visaDoc.addToTrip', { country: visaCountry })
    : documents.length === 0
    ? t('addStop.documentsSub')
    : summarizeKinds(documents.map((d) => d.kind), t)
      + (travellers.length > 1 ? ` · ${t('docKind.travellers', { count: travellers.length })}` : '');

  return <EntryCard icon="documents-outline" flag={visaCountry ? visaCode : null} title={t('nav.documents')} sub={sub} count={documents.length} onPress={open} />;
}

/**
 * A one-line way from the top of the itinerary into one of the trip's
 * pages (documents, things to do): icon, title, a grey line, a count.
 */
export function EntryCard({
  icon,
  flag,
  title,
  sub,
  count,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  /** A country in place of the icon, while the page behind it offers its visa. */
  flag?: string | null;
  title: string;
  sub: string;
  count: number;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => pressed && { opacity: 0.7 }}>
      <Glass {...glassProps} style={[styles.card, !hasGlass && styles.cardFallback]}>
        <View style={styles.icon}>
          {flag ? <Flag code={flag} size={17} /> : <Ionicons name={icon} size={20} color={Colors.text} />}
        </View>
        <View style={styles.text}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.sub} numberOfLines={1}>{sub}</Text>
        </View>
        {count > 0 && <Text style={styles.count}>{count}</Text>}
        <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
      </Glass>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Same radius as a stop card, the two entry cards stack 12 apart and
  // leave 16 before the timeline like the map does.
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 18,
    borderCurve: 'continuous',
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 16,
    overflow: 'hidden',
  },
  cardFallback: {
    backgroundColor: Colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
  },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderCurve: 'continuous',
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, gap: 1 },
  title: { ...Typography.titleSmall, fontWeight: '600' },
  sub: { ...Typography.bodySmall, color: Colors.textSecondary },
  count: {
    ...Typography.titleSmall,
    fontWeight: '700',
    color: Colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
});
