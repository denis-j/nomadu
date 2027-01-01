import { useState } from 'react';
import { LayoutAnimation, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { Colors } from '../constants/colors';
import { Typography } from '../constants/typography';
import { useTranslation } from '../contexts/LanguageContext';
import { KNOWN_AMENITIES, formatMoney } from '../lib/accommodationModel';
import { amountText } from '../lib/amounts';
import { hasWishes, nightlyPrice, type Judgement, type Level, type Reason, type StayCriteria, type StayFacts, type Verdict } from '../lib/stayFinder';
import { GlassPill } from './GlassPill';

type TFunc = (key: string, params?: Record<string, string | number>) => string;

/** An amenity by its name; a wish an agent wrote in its own words stays as written. */
export function amenityName(key: string, t: TFunc): string {
  return KNOWN_AMENITIES.some((a) => a.key === key) ? t(`amenities.${key}`) : key;
}

function aboutText(r: Reason, t: TFunc): string {
  if (!r.about) return '';
  return r.key === 'complaint' ? t(`finder.complaint.${r.about}`) : r.key === 'objection' ? r.about : amenityName(r.about, t);
}

/** One reason in full, for the listing it is about. */
export function reasonText(r: Reason, f: StayFacts, c: StayCriteria, t: TFunc): string {
  const nightly = nightlyPrice(f, c);
  const price = nightly === null ? '' : formatMoney(Math.round(nightly), c.currency)!;
  const params = { about: aboutText(r, t), count: r.count ?? 0, rating: amountText(f.rating), price, where: f.address ?? f.kind };
  if (r.key === 'complaint') return params.about;
  if (r.key === 'price' && r.level === 'out') return t('finder.r.priceOut', params);
  if (r.key === 'fewReviews' && !r.count) return t('finder.r.noReviews');
  if (r.key === 'fewReviews' && r.count === 1) return t('finder.r.fewReviewsOne');
  return t(`finder.r.${r.key}`, params);
}

const SHORT = ['rejected', 'price', 'priceNear', 'kind', 'amenityMissing', 'areaOther', 'lowRating'];

/** The reason that settles it in two or three words, for a card. Null when there is none worth a word. */
export function shortReason(j: Judgement, t: TFunc): string | null {
  const r = j.reasons.find((x) => x.level !== 'ok' && SHORT.includes(x.key));
  return r ? t(`finder.short.${r.key}`, { about: aboutText(r, t), count: r.count ?? 0 }) : null;
}

const ICONS: Record<Level, { name: keyof typeof Ionicons.glyphMap; color: string }> = {
  ok: { name: 'checkmark-circle', color: Colors.success },
  note: { name: 'information-circle', color: Colors.textTertiary },
  check: { name: 'alert-circle', color: Colors.warning },
  out: { name: 'close-circle', color: Colors.error },
};
const VERDICT_LEVEL: Record<Verdict, Level> = { fits: 'ok', check: 'check', open: 'ok', out: 'out' };
const MAX_QUOTES = 3;

/**
 * The verdict on the listing that is open, at the foot of the page: one line,
 * and everything behind it on a tap, each doubt with the words it came from.
 */
export function ListingVerdict({
  facts,
  judgement,
  criteria,
  kept,
  onReject,
  onKeep,
}: {
  facts: StayFacts;
  judgement: Judgement;
  criteria: StayCriteria;
  kept: boolean;
  onReject: () => void;
  onKeep: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { verdict, reasons } = judgement;
  const doubts = reasons.filter((r) => r.level !== 'ok');
  const icon = ICONS[VERDICT_LEVEL[verdict]];
  const toggle = () => {
    Haptics.selectionAsync();
    LayoutAnimation.configureNext(LayoutAnimation.create(220, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
    setOpen((v) => !v);
  };

  return (
    <View>
      <Pressable onPress={toggle} accessibilityRole="button" accessibilityState={{ expanded: open }} style={({ pressed }) => [styles.head, pressed && styles.pressed]}>
        <Ionicons name={icon.name} size={26} color={icon.color} />
        <View style={styles.texts}>
          <Text style={styles.title}>{t(`finder.${verdict}Long`)}</Text>
          <Text style={styles.sub} numberOfLines={1}>
            {doubts.length ? doubts.map((r) => reasonText(r, facts, criteria, t)).join(' · ') : t(hasWishes(criteria) ? 'finder.allMet' : 'finder.noComplaints')}
          </Text>
        </View>
        <Ionicons name={open ? 'chevron-down' : 'chevron-up'} size={18} color={Colors.textTertiary} />
      </Pressable>

      {open && (
        <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
          {reasons.map((r, i) => (
            <View key={`${r.key}${r.about ?? ''}${i}`} style={styles.reason}>
              <Ionicons name={ICONS[r.level].name} size={18} color={ICONS[r.level].color} style={styles.reasonIcon} />
              <View style={styles.texts}>
                <Text style={styles.reasonText}>{reasonText(r, facts, criteria, t)}</Text>
                {r.quotes?.slice(0, MAX_QUOTES).map((q) => <Text key={q} style={styles.quote}>{t('finder.quote', { text: q })}</Text>)}
              </View>
            </View>
          ))}
          <Text style={styles.basis}>{facts.reviews > 1 ? t('finder.basis', { read: facts.reviews_read, count: facts.reviews }) : t(facts.reviews ? 'finder.basisOne' : 'finder.basisNone')}</Text>
        </ScrollView>
      )}

      <View style={styles.actions}>
        <View style={styles.action}>
          <GlassPill onPress={onReject}>
            <Text style={styles.actionText}>{facts.rejected ? t('finder.rejectUndo') : t('finder.reject')}</Text>
          </GlassPill>
        </View>
        <View style={styles.action}>
          <GlassPill active={!kept} onPress={kept ? undefined : onKeep}>
            <Text style={[styles.actionText, !kept && styles.actionTextActive]}>{kept ? t('finder.kept') : t('finder.keep')}</Text>
          </GlassPill>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pressed: { opacity: 0.6 },
  texts: { flex: 1, gap: 2 },
  title: { ...Typography.cardTitle },
  sub: { ...Typography.cardMeta, color: Colors.textSecondary },
  list: { maxHeight: 300, marginTop: 12 },
  listContent: { gap: 12, paddingBottom: 4 },
  reason: { flexDirection: 'row', gap: 10 },
  reasonIcon: { marginTop: 1 },
  reasonText: { ...Typography.bodyMedium },
  quote: { ...Typography.bodySmall, color: Colors.textSecondary, lineHeight: 18 },
  basis: { ...Typography.bodySmall, color: Colors.textTertiary },
  actions: { flexDirection: 'row', gap: 10, marginTop: 12 },
  action: { flex: 1 },
  actionText: { ...Typography.labelStrong, color: Colors.text, textAlign: 'center' },
  actionTextActive: { color: Colors.white },
});
