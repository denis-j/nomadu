import { useState } from 'react';
import { LayoutAnimation, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { Colors } from '../constants/colors';
import { Typography } from '../constants/typography';
import { useTranslation } from '../contexts/LanguageContext';
import { formatMoney } from '../lib/accommodationModel';
import { amountText } from '../lib/amounts';
import { appLocale } from '../lib/i18n/locale';
import { nightlyPrice, photoAt, type StayCriteria, type StaySearch, type Tally, type Verdict } from '../lib/stayFinder';
import { LinkCard, SectionControl, SectionHead, SlotCard, StatusChip } from './SheetRows';
import { areasText } from './stayText';
import { amenityName, shortReason } from './stayVerdict';

const ORDER: Verdict[] = ['fits', 'check', 'open', 'out'];
/** A list one can take in; the rest on a tap. */
const FIRST = 8;
/** Of the window: the results stay in sight above it. */
const HIGHEST = 0.45;

/** Folding and unfolding at the foot of the page, the same for a listing and for the results. */
export function animateFoot() {
  LayoutAnimation.configureNext(LayoutAnimation.create(220, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
}

/**
 * The foot under Airbnb's results, the twin of `ListingVerdict`: how much of
 * the search has been seen in one line, and on a tap, in place, what was asked
 * for and what became of every place.
 */
export function SearchSeen({ count, search, criteria, open, onToggle, onNeeds, onOpen }: {
  count: Tally;
  search: StaySearch | null;
  criteria: StayCriteria;
  open: boolean;
  onToggle: () => void;
  onNeeds: () => void;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  const { height } = useWindowDimensions();
  const [shown, setShown] = useState<Partial<Record<Verdict, boolean>>>({});

  const asked = [
    criteria.nightly === null ? null : t('stays.upToNight', { amount: formatMoney(Math.round(criteria.nightly), criteria.currency)! }),
    areasText(criteria.areas),
    [...(criteria.entirePlace ? [t('stays.entirePlace')] : []), ...criteria.amenities.map((a) => amenityName(a, t))].join(', '),
  ].filter(Boolean).join(' · ');

  const any = ORDER.some((v) => count.groups[v].length > 0);
  const number = (search?.total ?? 0).toLocaleString(appLocale());
  const total = search?.more ? t('finder.over', { total: number }) : number;
  const line = !any
    ? t('finder.start')
    : !asked
      ? t('finder.sayNeeds')
      : count.done
        ? t('finder.allSeen')
        : count.capped && count.of !== null
          ? t('finder.cappedShort', { of: count.of, total })
          : count.of !== null
            ? t('finder.leftShort', { left: count.of - count.seen })
            : t('finder.split', { fits: count.groups.fits.length, open: count.groups.open.length + count.groups.check.length, out: count.groups.out.length });

  return (
    <View>
      <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }} style={({ pressed }) => [styles.head, pressed && styles.pressed]}>
        <View style={styles.texts}>
          <Text style={styles.title}>{count.of === null ? t('finder.seenOnly', { seen: count.seen }) : t('finder.seenOf', { seen: count.seen, of: count.of })}</Text>
          <Text style={styles.sub}>{line}</Text>
        </View>
        <Ionicons name={open ? 'chevron-down' : 'chevron-up'} size={18} color={Colors.textTertiary} />
      </Pressable>

      {open && (
        <ScrollView style={[styles.list, { maxHeight: height * HIGHEST }]} contentContainerStyle={styles.listContent}>
          {asked
            ? <LinkCard icon="options-outline" title={t('finder.needs')} sub={asked} onPress={onNeeds} />
            : <SlotCard icon="options-outline" title={t('finder.setCriteria')} sub={t('finder.needsSub')} onPress={onNeeds} />}
          {count.capped && count.of !== null && <Text style={styles.note}>{t('finder.cappedNote', { total, of: count.of })}</Text>}
          {ORDER.filter((v) => count.groups[v].length > 0).map((v) => {
            const list = count.groups[v];
            // What is out is there to be looked up, not to be read through.
            const all = shown[v] ?? (v !== 'out' && list.length <= FIRST);
            const rows = all ? list : v === 'out' ? [] : list.slice(0, FIRST);
            return (
              <View key={v} style={styles.group}>
                <SectionHead
                  title={t(`finder.${v}Title`, { count: list.length })}
                  right={
                    v === 'out' || list.length > FIRST
                      ? <SectionControl label={t(all ? 'stays.hide' : 'stays.show')} onPress={() => { Haptics.selectionAsync(); setShown((s) => ({ ...s, [v]: !all })); }} />
                      : undefined
                  }
                />
                {rows.map(({ facts, judgement }) => {
                  const nightly = nightlyPrice(facts, criteria);
                  const why = shortReason(judgement, t);
                  return (
                    <LinkCard
                      key={facts.id}
                      icon="bed-outline"
                      image={facts.photo && photoAt(facts.photo, 'thumb')}
                      title={facts.name || facts.kind}
                      sub={[
                        nightly === null ? null : `${formatMoney(Math.round(nightly), criteria.currency)}${t('stays.perNightUnit')}`,
                        facts.rating === null ? null : `★ ${amountText(facts.rating)} (${facts.reviews})`,
                        facts.kind,
                      ].filter(Boolean).join(' · ')}
                      right={why ? <StatusChip label={why} muted={v === 'out'} /> : undefined}
                      onPress={() => onOpen(facts.id)}
                    />
                  );
                })}
              </View>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // Same measures as the verdict on a listing (stayVerdict.tsx).
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pressed: { opacity: 0.6 },
  texts: { flex: 1, gap: 2 },
  title: { ...Typography.cardTitle },
  sub: { ...Typography.cardMeta, color: Colors.textSecondary },
  list: { marginTop: 12 },
  listContent: { gap: 20, paddingBottom: 8 },
  group: { gap: 10 },
  note: { ...Typography.bodySmall, color: Colors.textSecondary, lineHeight: 18, marginHorizontal: 4 },
});
