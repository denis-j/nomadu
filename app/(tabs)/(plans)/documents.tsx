import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Dropdown } from '../../../components/Dropdown';
import { EmptyState } from '../../../components/EmptyState';
import { PillRow } from '../../../components/PillRow';
import { Avatar, avatarPeople } from '../../../components/TravellerAvatars';
import { Colors } from '../../../constants/colors';
import { showActionSheet } from '../../../lib/actionSheet';
import { Typography } from '../../../constants/typography';
import { useJourneyDocuments } from '../../../hooks/useJourneyDocuments';
import { useTripVisaSuggestions, useVisasFromTrips } from '../../../hooks/useVisaSuggestions';
import { OfferCard, SectionHead, SlotCard } from '../../../components/SheetRows';
import { formatDay } from '../../../lib/days';
import { pickFile, type FileSource } from '../../../lib/pickFile';
import { reportError } from '../../../lib/monitoring';
import { removeFromTrip } from '../../../lib/sharing';
import { showToast } from '../../../lib/toast';
import { hasNoExpiry, type UserVisa } from '../../../lib/userVisas';
import { addVisaToTrip } from '../../../lib/visaFile';
import { getCountryName } from '../../../utils/geography';
import {
  addJourneyTraveller,
  JourneyDocument,
  JourneyTraveller,
  renameJourneyTraveller,
  travellerLabel,
  type TripVisaDocument,
} from '../../../lib/database';
import { DocumentKind, documentUri, isImageMime, isPdfMime, kindMeta, setPendingDocumentFile, walletDocuments } from '../../../lib/documents';
import { MissingRoute } from '../../../components/MissingRoute';
import { useTranslation } from '../../../contexts/LanguageContext';
import { useJourneyExists } from '../../../hooks/useJourneyExists';
import { errorText } from '../../../lib/i18n/errorText';
import { travellerName } from '../../../lib/i18n/translate';

const hasGlass = isLiquidGlassAvailable();
const Glass = hasGlass ? GlassView : View;
const glassProps = hasGlass ? { glassEffectStyle: 'regular' as const } : {};

/** What a border desk usually asks for: the checklist of an empty wallet. */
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
  const { travellers, documents: allDocuments, owner, trip, uid, loaded, refresh } = useJourneyDocuments(journeyId, { ensureSelf: true });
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

  // For whoever's tab is open, otherwise for oneself.
  const holderId = current?.id ?? self?.id ?? null;
  const openForm = useCallback((extra: { kind: DocumentKind } | { fromFile: '1' }) => {
    router.push({
      pathname: '/(tabs)/(plans)/add-document',
      params: {
        journeyId: String(journeyId),
        ...extra,
        ...(holderId !== null ? { travellerId: String(holderId) } : {}),
      },
    });
  }, [router, journeyId, holderId]);

  // The file first, the form after, with the file in it.
  const addFrom = useCallback(async (source: FileSource) => {
    try {
      const picked = await pickFile(source);
      if (!picked) return;
      setPendingDocumentFile(picked);
      openForm({ fromFile: '1' });
    } catch (err) {
      showToast(errorText(err, tr('addDoc.couldNotOpen')), 'error');
    }
  }, [openForm, tr]);

  useLayoutEffect(() => {
    nav.setOptions({
      headerRight: () => (
        <Dropdown
          right
          options={[
            { id: 'camera', label: tr('addDoc.takePhoto'), icon: 'camera' },
            { id: 'photos', label: tr('addDoc.fromPhotos'), icon: 'photo.on.rectangle' },
            { id: 'files', label: tr('addDoc.fromFiles'), icon: 'doc' },
          ]}
          onPick={(id) => addFrom(id as FileSource)}
        >
          <View accessibilityRole="button" accessibilityLabel={tr('documents.addDocument')} style={styles.addButton}>
            <Ionicons name="add" size={26} color={Colors.text} />
          </View>
        </Dropdown>
      ),
    });
  }, [nav, addFrom, tr]);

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
    const isMember = !!t.uid && t.uid !== uid && !!trip?.share_code;
    Alert.alert(tr('documents.removeTitle', { name: label(t) }), tr(isMember ? 'comp.removeMemberBody' : 'documents.theirDocsStay'), [
      { text: tr('common.cancel'), style: 'cancel' },
      {
        text: tr('common.remove'),
        style: 'destructive',
        onPress: async () => {
          try {
            await removeFromTrip(trip?.sync_id, t, uid);
            setFilter('all');
          } catch (err) {
            showToast(errorText(err, tr('comp.couldNotRemoveNamed', { name: label(t) })), 'error');
          }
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

  // The same faces as the invite panel, keyed by traveller, for the filter
  // pills and the group headings. Not on the tiles: the preview stays free.
  const faces = new Map(avatarPeople(travellers, uid, owner).map((p) => [p.key, p]));
  const faceOf = (t: JourneyTraveller) => faces.get(String(t.id)) ?? null;

  // "All": one section per traveller, shared documents last. In one person's
  // tab a single one without a heading, the pill says whose it is.
  const groups: { key: string; title: string | null; docs: JourneyDocument[]; traveller: JourneyTraveller | null }[] = [];
  if (current) {
    // Their own first: that is what the pill was tapped for.
    const docs = [...documents.filter((d) => d.traveller_id === current.id), ...documents.filter(isShared)];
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

  // The other way round: a visa filed here that is not counted in Tracking.
  const fromTrip = useVisasFromTrips(journeyId);
  const found = current && current.id !== self?.id ? [] : fromTrip.documents;
  const onlyCountry = (d: TripVisaDocument) => (d.journey_countries && !d.journey_countries.includes(',') ? d.journey_countries : null);
  const trackVisa = (d: TripVisaDocument) => {
    // The trip's country, for when the document cannot be read; with several it could be any.
    const country = onlyCountry(d);
    router.push(
      { pathname: '/(tabs)/(stats)/visa-edit', params: { documentId: String(d.id), ...(country ? { country } : {}) } },
      // Tracking may not have been opened yet: with its first page under the sheet.
      { withAnchor: true },
    );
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
            ...(owner ? [] : [{ key: 'add', label: tr('documents.person'), icon: 'person-add-outline' as const, accessibilityLabel: tr('addDoc.someoneElseSub'), onPress: addTraveller }]),
          ]}
        />

        {offered.map((v) => (
          <OfferCard
            key={`visa-${v.id}`}
            code={v.country_code}
            title={tr('visaDoc.offer')}
            sub={hasNoExpiry(v.valid_to) ? v.label : tr('visaDoc.offerUntil', { label: v.label, date: formatDay(v.valid_to) })}
            action={tr('documents.add')}
            onPress={() => offerVisa(v)}
            onDismiss={() => hide(v)}
          />
        ))}

        {found.map((d) => (
          <OfferCard
            key={`trip-${d.id}`}
            code={onlyCountry(d)}
            title={tr('visaDoc.fromTrip')}
            sub={tr('visaDoc.notCounted')}
            action={tr('visaDoc.takeOver')}
            onPress={() => trackVisa(d)}
            onDismiss={() => fromTrip.hide(d)}
          />
        ))}

        {empty ? (
          <>
            <EmptyState
              inline
              icons={[{ name: 'airplane', color: '#A6B4C2' }, { name: 'document-text', color: '#4DC1FF' }, { name: 'bed', color: '#A6B4C2' }]}
              title={tr('documents.none')}
              subtitle={tr('documents.noneSub')}
            />
            <View style={styles.slots}>
              {STARTER_KINDS.map((kind) => (
                <SlotCard key={kind} icon={kindMeta(kind).icon} title={tr(`docKind.${kind}`)} onPress={() => openForm({ kind })} />
              ))}
            </View>
          </>
        ) : (
          groups.map((g) => (
            <View key={g.key} style={styles.group}>
              {g.title && (
                <SectionHead
                  title={g.title}
                  leading={g.traveller && faceOf(g.traveller)
                    ? <Avatar person={faceOf(g.traveller)!} size={20} />
                    : <Ionicons name={g.key === 'nameless' ? 'person-outline' : 'people'} size={18} color={Colors.textSecondary} />}
                />
              )}
              <View style={styles.grid}>
                {g.docs.map((d) => (
                  <DocumentTile
                    key={d.id}
                    doc={d}
                    // In a traveller's tab a group booking needs saying so.
                    note={current && isShared(d) ? tr('documents.everyone') : null}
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

/** One document: its picture with nothing on it, its name, and what it is. */
function DocumentTile({ doc, note, onPress }: { doc: JourneyDocument; note: string | null; onPress: () => void }) {
  const { t } = useTranslation();
  const meta = kindMeta(doc.kind);
  const uri = documentUri(doc.file_name);
  const kind = t(`docKind.${meta.kind}Short`);
  const sub = note ? `${kind} · ${note}` : kind;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${doc.title}, ${sub}`}
      style={({ pressed }) => [styles.tileWrap, pressed && { opacity: 0.7 }]}
    >
      <Glass {...glassProps} style={[styles.tile, !hasGlass && styles.tileFallback]}>
        <View style={styles.thumb}>
          {isImageMime(doc.mime) ? (
            // From the top: that is where a pass or a visa says what it is.
            <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top" transition={150} />
          ) : (
            <>
              <Paper icon={meta.icon} />
              {isPdfMime(doc.mime) && Platform.OS === 'ios' && <FirstPage uri={uri} />}
            </>
          )}
        </View>
        <View style={styles.tileText}>
          <Text style={styles.tileTitle} numberOfLines={1}>{doc.title}</Text>
          <Text style={styles.tileSub} numberOfLines={1}>{sub}</Text>
        </View>
      </Glass>
    </Pressable>
  );
}

/**
 * The first page of a PDF as a plain picture, as wide as the tile. The image
 * loader of iOS draws it; the web view that did before is a viewer and laid
 * its page counter ("1 of 1") over the document. The sheet of paper below
 * shows until the page is there, and stays where it cannot be drawn.
 */
function FirstPage({ uri }: { uri: string }) {
  const [drawn, setDrawn] = useState(false);
  return (
    <Image
      source={{ uri }}
      style={[styles.page, drawn && styles.pageDrawn]}
      contentFit="contain"
      // Drawn at the size it is shown in: the page of a scan can be as large as a poster.
      enforceEarlyResizing
      // The file is on the phone already, no second copy on the disk.
      cachePolicy="memory"
      onLoad={() => setDrawn(true)}
    />
  );
}

/** A sheet of paper with faint lines, for files that have no preview. */
function Paper({ icon }: { icon: keyof typeof Ionicons.glyphMap }) {
  return (
    <View style={styles.paper}>
      <View style={styles.paperSheet}>
        {[0.7, 0.5, 0.8, 0.45, 0.6].map((w, i) => (
          <View key={i} style={[styles.paperLine, { width: `${w * 100}%` }]} />
        ))}
        <View style={styles.paperIcon}>
          <Ionicons name={icon} size={20} color={Colors.text} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 100, gap: 20 },

  // Same box as the plus of the other pages of a trip.
  addButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  slots: { gap: 10 },

  group: { gap: 10 },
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
  // A4, which fills the tile and runs on below it; a page of another shape
  // stands in the middle of it, on white.
  page: { position: 'absolute', top: 0, left: 0, right: 0, aspectRatio: 1 / Math.SQRT2 },
  pageDrawn: { backgroundColor: Colors.white },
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
    borderCurve: 'continuous',
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
