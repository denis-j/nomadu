import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { WebView } from 'react-native-webview';
import { Stack, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { PillRow } from '../../../components/PillRow';
import { Avatar, avatarPeople, type AvatarPerson } from '../../../components/TravellerAvatars';
import { Colors } from '../../../constants/colors';
import { showActionSheet } from '../../../lib/actionSheet';
import { Typography, FontSize } from '../../../constants/typography';
import { useJourneyDocuments } from '../../../hooks/useJourneyDocuments';
import { useTripVisaSuggestions } from '../../../hooks/useVisaSuggestions';
import { SlotCard } from '../../../components/SheetRows';
import { formatDay } from '../../../lib/days';
import { reportError } from '../../../lib/monitoring';
import { showToast } from '../../../lib/toast';
import { hasNoExpiry, type UserVisa } from '../../../lib/userVisas';
import { addVisaToTrip } from '../../../lib/visaFile';
import { getCountryName } from '../../../utils/geography';
import {
  addJourneyTraveller,
  deleteJourneyTraveller,
  JourneyDocument,
  JourneyTraveller,
  renameJourneyTraveller,
  travellerLabel,
} from '../../../lib/database';
import { DocumentKind, documentUri, isImageMime, isPdfMime, kindMeta, walletDocuments } from '../../../lib/documents';
import { MissingRoute } from '../../../components/MissingRoute';
import { useTranslation } from '../../../contexts/LanguageContext';
import { useJourneyExists } from '../../../hooks/useJourneyExists';
import { parseSyncStamp } from '../../../lib/syncTime';
import { appLocale } from '../../../lib/i18n/locale';
import { travellerName } from '../../../lib/i18n/translate';

const hasGlass = isLiquidGlassAvailable();
const Glass = hasGlass ? GlassView : View;
const glassProps = hasGlass ? { glassEffectStyle: 'regular' as const } : {};

/** What a border desk usually asks for, offered as ready-made empty slots. */
const STARTER_KINDS: DocumentKind[] = ['ticket', 'visa', 'arrival', 'booking'];

/** 'all' or a traveller id. */
type Filter = 'all' | number;

/**
 * The wallet for one trip.
 *
 * Tiles, not rows: at a border desk you find "Anna's arrival card" by what it
 * looks like, and a boarding pass thumbnail is recognised faster than a line
 * of text. The pills at the top filter by traveller because that is the
 * question being asked at the desk: "and yours?"
 */
/** Reachable by link: without a real trip there is nothing to show or add to. */
export default function DocumentsScreen() {
  const { t } = useTranslation();
  const { journeyId } = useLocalSearchParams<{ journeyId: string }>();
  const exists = useJourneyExists(Number(journeyId));
  if (exists === false) return <MissingRoute title={t('nav.documents')} message={t('documents.tripGone')} />;
  return <DocumentsScreenContent />;
}

function DocumentsScreenContent() {
  const { t: tr, countryName } = useTranslation();
  const router = useRouter();
  const nav = useNavigation();
  const params = useLocalSearchParams<{ journeyId: string; travellerId?: string }>();
  const journeyId = Number(params.journeyId);
  const { travellers, documents: allDocuments, owner, uid, loaded, refresh } = useJourneyDocuments(journeyId, { ensureSelf: true });
  // Receipts belong to their expenses, not to the wallet.
  const documents = walletDocuments(allDocuments);
  const [filter, setFilter] = useState<Filter>(params.travellerId ? Number(params.travellerId) : 'all');

  // On one's own trip the first traveller is the user (ensureSelf creates it
  // at sort order 0); on a friend's trip it is whoever carries our account.
  const self = owner ? travellers.find((t) => t.uid === uid) : travellers[0];
  const label = (t: JourneyTraveller) => travellerName(travellerLabel(t, uid, owner));
  // On a friend's trip the wallet has two tabs: mine, and everyone's.
  const shown = owner ? travellers.filter((t) => t.uid === uid) : travellers;
  const current = filter === 'all' ? null : travellers.find((t) => t.id === filter) ?? null;
  useEffect(() => {
    if (filter !== 'all' && loaded && !current) setFilter('all');
  }, [filter, loaded, current]);

  const addDocument = (kind?: DocumentKind, travellerId?: number | null) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const preset = travellerId === undefined ? (current?.id ?? self?.id ?? null) : travellerId;
    router.push({
      pathname: '/(tabs)/(plans)/add-document',
      params: {
        journeyId: String(journeyId),
        ...(kind ? { kind } : {}),
        ...(preset !== null ? { travellerId: String(preset) } : {}),
      },
    });
  };

  useLayoutEffect(() => {
    nav.setOptions({
      headerRight: () => (
        <Pressable hitSlop={12} onPress={() => addDocument()} accessibilityRole="button" accessibilityLabel={tr('documents.addDocument')}>
          <Ionicons name="add" size={26} color={Colors.text} />
        </Pressable>
      ),
    });
  }, [nav, journeyId, filter, travellers]);

  const addTraveller = () => {
    Alert.prompt(
      tr('documents.whoTravelling'),
      tr('documents.theirTickets'),
      async (name) => {
        const trimmed = (name ?? '').trim();
        if (!trimmed) return;
        const id = await addJourneyTraveller(journeyId, trimmed);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        await refresh();
        setFilter(id);
      },
      'plain-text',
      undefined,
      'default',
    );
  };

  const renameTraveller = (t: JourneyTraveller) => {
    Alert.prompt(
      tr('documents.rename'),
      undefined,
      async (name) => {
        const trimmed = (name ?? '').trim();
        if (!trimmed || trimmed === t.name) return;
        await renameJourneyTraveller(t.id, trimmed);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        refresh();
      },
      'plain-text',
      t.name,
    );
  };

  const removeTraveller = (t: JourneyTraveller) => {
    Alert.alert(tr('documents.removeTitle', { name: label(t) }), tr('documents.theirDocsStay'), [
      { text: tr('common.cancel'), style: 'cancel' },
      {
        text: tr('common.remove'),
        style: 'destructive',
        onPress: async () => {
          await deleteJourneyTraveller(t.id);
          setFilter('all');
          refresh();
        },
      },
    ]);
  };

  // Long press on a pill, like on a trip card. "You" can be renamed to your
  // actual name but never removed: it is your trip. On a friend's trip the
  // list is theirs and stays as it is.
  const travellerMenu = (t: JourneyTraveller) => {
    if (owner) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const removable = t.id !== self?.id;
    showActionSheet(
      {
        title: label(t),
        options: removable ? [tr('documents.rename'), tr('documents.removeFromTrip'), tr('common.cancel')] : [tr('documents.rename'), tr('common.cancel')],
        destructiveButtonIndex: removable ? 1 : undefined,
        cancelButtonIndex: removable ? 2 : 1,
      },
      (i) => {
        if (i === 0) renameTraveller(t);
        else if (removable && i === 1) removeTraveller(t);
      },
    );
  };

  const openDocument = (d: JourneyDocument) => {
    Haptics.selectionAsync();
    router.push({ pathname: '/(tabs)/(plans)/document', params: { id: String(d.id) } });
  };

  const isShared = (d: JourneyDocument) => !d.former_traveller && !travellers.some((t) => t.id === d.traveller_id);

  // "All": one section per traveller, shared documents last.
  // The same faces as the invite panel, keyed by traveller, for the filter
  // pills, the group headings and the corner of every tile.
  const faces = new Map(avatarPeople(travellers, uid, owner).map((p) => [p.key, p]));
  const faceOf = (t: JourneyTraveller) => faces.get(String(t.id)) ?? null;

  const groups: { key: string; title: string | null; docs: JourneyDocument[]; traveller: JourneyTraveller | null }[] = [];
  if (current) {
    const docs = documents.filter((d) => d.traveller_id === current.id || isShared(d));
    if (docs.length) groups.push({ key: `t${current.id}`, title: null, docs, traveller: current });
  } else {
    for (const t of shown) {
      const docs = documents.filter((d) => d.traveller_id === t.id);
      if (docs.length) groups.push({ key: `t${t.id}`, title: label(t), docs, traveller: t });
    }
    const shared = documents.filter(isShared);
    if (shared.length) groups.push({ key: 'shared', title: tr('documents.everyone'), docs: shared, traveller: null });
    // Whose person is off the trip: on a shared one nobody else has these.
    const nameless = documents.filter((d) => d.former_traveller);
    if (nameless.length) groups.push({ key: 'nameless', title: tr('documents.nameless'), docs: nameless, traveller: null });
  }
  const empty = loaded && groups.length === 0;

  // A visa of one's own, so not in someone else's tab.
  const { visas, hide } = useTripVisaSuggestions(journeyId, allDocuments, loaded);
  const offered = current && current.id !== self?.id ? [] : visas;
  const visaCountry = (v: UserVisa) => countryName(getCountryName(v.country_code) ?? v.country_code);
  const adding = useRef(false);
  const addVisa = async (v: UserVisa) => {
    if (adding.current) return;
    adding.current = true;
    try {
      await addVisaToTrip(v, journeyId, tr('visaDoc.titleOnTrip', { label: v.label, country: visaCountry(v) }), uid, !!owner);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(tr('addDoc.added'));
      await refresh();
    } catch (err) {
      reportError(err, 'documents:add-visa');
      showToast(tr('addDoc.couldNotSave'), 'error');
    } finally {
      adding.current = false;
    }
  };
  // On a friend's trip the one who planned it sees it too: that is asked first.
  const offerVisa = (v: UserVisa) => {
    if (!owner) {
      addVisa(v);
      return;
    }
    Alert.alert(tr('visaDoc.shareTitle'), tr('visaDoc.shareBody', { name: owner.shared_owner_name ?? tr('visaDoc.owner') }), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: tr('documents.add'), onPress: () => addVisa(v) },
    ]);
  };

  return (
    <>
      <Stack.Screen options={{ title: tr('nav.documents') }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
        <PillRow
          options={[
            { key: 'all', label: tr('documents.all'), active: filter === 'all', onPress: () => setFilter('all') },
            ...shown.map((t) => {
              const person = faceOf(t);
              return {
                key: `t${t.id}`,
                label: label(t),
                leading: person ? <Avatar person={person} size={22} /> : undefined,
                active: filter === t.id,
                onPress: () => setFilter(t.id),
                onLongPress: () => travellerMenu(t),
              };
            }),
            ...(owner ? [] : [{ key: 'add', label: tr('documents.add'), icon: 'person-add-outline' as const, onPress: addTraveller }]),
          ]}
        />

        {offered.map((v) => (
          <SlotCard
            key={`visa-${v.id}`}
            icon="document-text-outline"
            title={tr('visaDoc.addToTrip', { country: visaCountry(v) })}
            sub={hasNoExpiry(v.valid_to)
              ? tr('visaDoc.addToTripSub', { label: v.label })
              : tr('visaDoc.addToTripSubUntil', { label: v.label, date: formatDay(v.valid_to) })}
            onPress={() => offerVisa(v)}
            onDismiss={() => hide(v)}
          />
        ))}

        {empty ? (
          <Starter traveller={current} onPick={(kind) => addDocument(kind)} />
        ) : (
          groups.map((g) => (
            <View key={g.key} style={styles.group}>
              {g.title && (
                <View style={styles.groupHead}>
                  {g.traveller && faceOf(g.traveller) ? (
                    <Avatar person={faceOf(g.traveller)!} size={22} />
                  ) : (
                    <View style={[styles.groupAvatar, styles.groupAvatarShared]}>
                      <Ionicons name={g.key === 'nameless' ? 'document-outline' : 'people'} size={11} color={Colors.text} />
                    </View>
                  )}
                  <Text style={styles.groupTitle}>{g.title}</Text>
                </View>
              )}
              <View style={styles.grid}>
                {g.docs.map((d, i) => (
                  <DocumentTile
                    key={d.id}
                    doc={d}
                    // Whose it is, as a face on the thumbnail: in the All tab
                    // the heading already says it, so only where it is mixed.
                    face={current && !isShared(d) ? null : d.traveller_id === null ? null : faces.get(String(d.traveller_id)) ?? null}
                    // In a traveller's tab a group booking needs saying so.
                    note={current && isShared(d) ? tr('documents.everyone') : null}
                    // Live PDF previews are web views; a handful is fine, a wall is not.
                    preview={i < 8}
                    onPress={() => openDocument(d)}
                  />
                ))}
              </View>
            </View>
          ))
        )}

      </ScrollView>
    </>
  );
}

function DocumentTile({
  doc,
  face,
  note,
  preview,
  onPress,
}: {
  doc: JourneyDocument;
  face: AvatarPerson | null;
  note: string | null;
  preview: boolean;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const meta = kindMeta(doc.kind);
  const uri = documentUri(doc.file_name);
  const image = isImageMime(doc.mime);
  const pdf = isPdfMime(doc.mime);
  const added = parseSyncStamp(doc.created_at).toLocaleDateString(appLocale(), { month: 'short', day: 'numeric' });
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.tileWrap, pressed && { opacity: 0.7 }]}>
      <Glass {...glassProps} style={[styles.tile, !hasGlass && styles.tileFallback]}>
        <View style={styles.thumb}>
          {image ? (
            <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
          ) : pdf && preview ? (
            // The first page, as iOS draws it. Touches pass through to the tile.
            <WebView
              source={{ uri }}
              style={styles.thumbWeb}
              pointerEvents="none"
              scrollEnabled={false}
              originWhitelist={['*']}
              allowFileAccess
              allowFileAccessFromFileURLs
              allowingReadAccessToURL={uri.slice(0, uri.lastIndexOf('/'))}
            />
          ) : (
            <Paper icon={meta.icon} color={meta.color} />
          )}
          <View style={[styles.kindPill, { backgroundColor: meta.color }]}>
            <Ionicons name={meta.icon} size={11} color="#fff" />
            <Text style={styles.kindPillText}>{t(`docKind.${doc.kind}Short`)}</Text>
          </View>
          {face && (
            <View style={styles.tileFace}>
              <Avatar person={face} size={24} />
            </View>
          )}
        </View>
        <View style={styles.tileText}>
          <Text style={styles.tileTitle} numberOfLines={1}>{doc.title}</Text>
          <Text style={styles.tileSub} numberOfLines={1}>{note ? `${note} · ` : ''}{t('documents.added', { date: added })}</Text>
        </View>
      </Glass>
    </Pressable>
  );
}

/** A sheet of paper with faint lines, for files that have no preview. */
function Paper({ icon, color }: { icon: keyof typeof Ionicons.glyphMap; color: string }) {
  return (
    <View style={styles.paper}>
      <View style={styles.paperSheet}>
        {[0.7, 0.5, 0.8, 0.45, 0.6].map((w, i) => (
          <View key={i} style={[styles.paperLine, { width: `${w * 100}%` }]} />
        ))}
        <View style={[styles.paperIcon, { backgroundColor: color + '1A' }]}>
          <Ionicons name={icon} size={20} color={color} />
        </View>
      </View>
    </View>
  );
}

/**
 * The empty state is the checklist: four dashed slots for what a border desk
 * asks for. Tapping one opens the add sheet with that kind already chosen.
 */
function Starter({ traveller, onPick }: { traveller: JourneyTraveller | null; onPick: (kind: DocumentKind) => void }) {
  const { t } = useTranslation();
  const who = traveller && traveller.name !== 'You' ? t('documents.whatNeeds', { name: traveller.name }) : t('documents.whatYouNeed');
  return (
    <View style={styles.starter}>
      <View style={styles.starterHead}>
        <Text style={styles.starterTitle}>{who}</Text>
        <Text style={styles.starterSub}>
          {t('documents.tapSlot')}
        </Text>
      </View>
      <View style={styles.grid}>
        {STARTER_KINDS.map((kind) => {
          const meta = kindMeta(kind);
          return (
            <Pressable
              key={kind}
              onPress={() => onPick(kind)}
              style={({ pressed }) => [styles.tileWrap, styles.slot, pressed && { opacity: 0.6 }]}
            >
              <View style={styles.slotIcon}>
                <Ionicons name={meta.icon} size={22} color={Colors.text} />
              </View>
              <Text style={styles.slotTitle}>{t(`docKind.${kind}`)}</Text>
              <View style={styles.slotAdd}>
                <Ionicons name="add" size={14} color={Colors.textSecondary} />
                <Text style={styles.slotAddText}>{t('documents.add')}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 100, gap: 20 },

  group: { gap: 10 },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  groupAvatar: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Colors.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupAvatarShared: { backgroundColor: Colors.surfaceSecondary },
  tileFace: { position: 'absolute', top: 8, right: 8 },
  groupTitle: { ...Typography.sectionLabel },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  tileWrap: { width: '48%', flexGrow: 1, maxWidth: '48.5%' },
  tile: {
    borderRadius: 20,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  tileFallback: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  // Portrait: boarding passes, eVisas and phone screenshots are all taller
  // than wide, and a landscape box showed a strip of each.
  thumb: { width: '100%', aspectRatio: 4 / 5, backgroundColor: Colors.surfaceSecondary, overflow: 'hidden' },
  thumbWeb: { ...StyleSheet.absoluteFillObject, backgroundColor: Colors.surfaceSecondary, opacity: 0.99 },
  kindPill: {
    position: 'absolute',
    left: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
  },
  kindPillText: { fontSize: FontSize.caption2, fontWeight: '700', color: '#fff', letterSpacing: 0.2 },
  tileText: { padding: 12, gap: 2 },
  tileTitle: { ...Typography.titleSmall, fontWeight: '600' },
  tileSub: { ...Typography.caption, color: Colors.textSecondary },
  paper: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', padding: 22 },
  paperSheet: {
    width: '100%',
    height: '100%',
    backgroundColor: Colors.surface,
    borderRadius: 6,
    padding: 14,
    gap: 9,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  paperLine: { height: 4, borderRadius: 2, backgroundColor: Colors.border },
  paperIcon: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },

  starter: { gap: 16 },
  starterHead: { gap: 4, paddingHorizontal: 4 },
  starterTitle: { ...Typography.titleMedium },
  starterSub: { ...Typography.bodySmall, color: Colors.textSecondary },
  slot: {
    borderRadius: 20,
    borderCurve: 'continuous',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: Colors.border,
    padding: 16,
    gap: 12,
    minHeight: 150,
  },
  slotIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderCurve: 'continuous',
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotTitle: { ...Typography.titleSmall, fontWeight: '500', flex: 1 },
  slotAdd: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  slotAddText: { ...Typography.caption, fontWeight: '600', color: Colors.textSecondary },
});
