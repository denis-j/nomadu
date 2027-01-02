import { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { FormScrollView } from '../../../components/FormScrollView';
import { Card, ChoiceRow, Hint, SectionLabel, visaFormStyles } from '../../../components/visaForm';
import { PillRow } from '../../../components/PillRow';
import { Avatar, avatarPeople } from '../../../components/TravellerAvatars';
import { Colors } from '../../../constants/colors';
import { Typography } from '../../../constants/typography';
import {
  addJourneyDocument,
  addJourneyTraveller,
  ensureSelfTraveller,
  getJourneyDocument,
  getJourneyWithLegs,
  JourneyTraveller,
  travellerLabel,
  updateJourneyDocument,
} from '../../../lib/database';
import { useAuth } from '../../../hooks/useAuth';
import { canChangeDocument, consumePendingDocumentFile, DOCUMENT_KINDS, DocumentKind, importDocumentFile, kindMeta, tooLargeToShare } from '../../../lib/documents';
import { pickFile, type FileSource, type PickedFile } from '../../../lib/pickFile';
import { FileRow, FileSourceRows } from '../../../components/FileRows';
import { errorText } from '../../../lib/i18n/errorText';
import { showToast } from '../../../lib/toast';
import { MissingRoute } from '../../../components/MissingRoute';
import { useTranslation } from '../../../contexts/LanguageContext';
import { useChanged, useDiscardGuard } from '../../../hooks/useDiscardGuard';
import { useJourneyExists } from '../../../hooks/useJourneyExists';
import { track } from '../../../lib/analytics';
import { FormField } from '../../../components/FormField';
import { HeaderAction } from '../../../components/HeaderAction';
import { travellerName } from '../../../lib/i18n/translate';

type Params = {
  journeyId: string;
  /** What the wallet already knows: the slot that was tapped, and whose tab was open. Both can be changed here. */
  kind?: string;
  travellerId?: string;
  /** '1' when the file was chosen before the form opened (setPendingDocumentFile). */
  fromFile?: string;
  /** A document that is there already: the same form, filled in, for its name, kind and person. */
  id?: string;
};

/**
 * Add one document to a journey: the file, its name, what it is, whose it is.
 *
 * The file is copied into the app's own storage the moment it is saved, never
 * before: pickers hand out temporary URIs and a cancelled sheet should leave
 * nothing behind. Editing leaves the file alone: another file is another
 * document.
 */
/** Reachable by link: without a real trip there is nothing to show or add to. */
export default function AddDocumentScreen() {
  const { t } = useTranslation();
  const { journeyId, id } = useLocalSearchParams<Params>();
  const exists = useJourneyExists(Number(journeyId));
  if (exists === false) return <MissingRoute title={t(id ? 'nav.editDocument' : 'nav.addDocument')} message={t('documents.tripGone')} />;
  return <AddDocumentScreenContent />;
}

const FACE = 28;

/**
 * A sensible name to start from, the extension is noise here. The Android
 * photo picker names files by their media id ("19.png"), which is no name.
 */
function nameOf(file: PickedFile | null): string {
  const stem = file?.name?.replace(/\.[a-z0-9]+$/i, '') ?? '';
  return /^\d+$/.test(stem) ? '' : stem;
}

function AddDocumentScreenContent() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<Params>();
  const journeyId = Number(params.journeyId);
  const editId = params.id ? Number(params.id) : null;
  const presetKind = params.kind ? kindMeta(params.kind).kind : 'ticket';
  const presetTraveller = params.travellerId ? Number(params.travellerId) : null;

  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [handedIn] = useState(() => (params.fromFile === '1' ? consumePendingDocumentFile() : null));
  const [travellers, setTravellers] = useState<JourneyTraveller[]>([]);
  const [owner, setOwner] = useState<{ shared_owner_uid: string | null; shared_owner_name: string | null } | null>(null);
  const [picked, setPicked] = useState<PickedFile | null>(handedIn);
  const [title, setTitle] = useState(() => nameOf(handedIn));
  const [kind, setKind] = useState<DocumentKind>(presetKind);
  // Undefined while nobody is chosen: a document whose person left the trip stays theirs until then.
  const [travellerId, setTravellerId] = useState<number | null | undefined>(presetTraveller);
  // A friend's document on one's own trip: given to somebody else it would vanish from the phone it came from.
  const [theirs, setTheirs] = useState(false);
  const [shared, setShared] = useState(false);
  /** What the form was opened with, to save only what was changed in it. */
  const [opened, setOpened] = useState<{ title: string; kind: DocumentKind; traveller?: number | null }>();
  const [gone, setGone] = useState(editId !== null && !Number.isFinite(editId));
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // Nobody chosen is not the same as everyone, which the comparison would take for one.
  const changed = useChanged([picked?.uri, title, kind, travellerId === undefined ? 'nobody' : travellerId], loaded);
  const close = useDiscardGuard(changed || !!handedIn, { saving });

  useEffect(() => {
    if (editId !== null && !Number.isFinite(editId)) return;
    Promise.all([
      ensureSelfTraveller(journeyId, uid),
      getJourneyWithLegs(journeyId),
      editId !== null ? getJourneyDocument(editId) : null,
    ]).then(([people, j, doc]) => {
      setTravellers(people);
      setShared(!!j?.share_code || !!j?.shared_owner_uid);
      setOwner(j?.shared_owner_uid ? { shared_owner_uid: j.shared_owner_uid, shared_owner_name: j.shared_owner_name } : null);
      if (editId !== null) {
        if (!doc || !canChangeDocument(doc, j, uid)) {
          setGone(true);
          return;
        }
        const was = { title: doc.title, kind: kindMeta(doc.kind).kind, traveller: doc.former_traveller ? undefined : doc.traveller_id };
        setOpened(was);
        setTitle(was.title);
        setKind(was.kind);
        setTravellerId(was.traveller);
        setTheirs(!!doc.uploader_uid && doc.uploader_uid !== uid);
      } else if (presetTraveller === null || !people.some((x) => x.id === presetTraveller)) {
        // Default to oneself: the first traveller on an own trip, the one with
        // our account on a friend's.
        const mine = j?.shared_owner_uid ? people.find((x) => x.uid === uid) : people[0];
        setTravellerId(mine?.id ?? null);
      }
      setLoaded(true);
    });
  }, [journeyId, editId, presetTraveller, uid]);

  const addTraveller = () => {
    Alert.prompt(
      t('documents.whoTravelling'),
      undefined,
      async (name) => {
        const trimmed = (name ?? '').trim();
        if (!trimmed) return;
        const id = await addJourneyTraveller(journeyId, trimmed);
        setTravellers((prev) => [...prev, { id, journey_id: journeyId, name: trimmed, sort_order: prev.length, sync_id: null, uid: null }]);
        setTravellerId(id);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      },
      'plain-text',
    );
  };

  const pick = async (source: FileSource) => {
    try {
      const p = await pickFile(source);
      if (!p) return;
      setPicked(p);
      setTitle((now) => (now.trim() ? now : nameOf(p)));
    } catch (err) {
      showToast(errorText(err, t('addDoc.couldNotOpen')), 'error');
    }
  };

  const missing = editId === null && !picked ? t('addDoc.pickFile') : !title.trim() ? t('addDoc.giveName') : null;

  const save = async () => {
    if (saving || !loaded) return;
    if (missing) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showToast(missing, 'error');
      return;
    }
    setSaving(true);
    try {
      if (editId !== null) {
        await updateJourneyDocument(editId, {
          title: title === opened?.title ? undefined : title,
          kind: kind === opened?.kind ? undefined : kind,
          traveller_id: theirs || travellerId === opened?.traveller ? undefined : travellerId,
        });
      } else if (picked) {
        const fileName = importDocumentFile(picked.uri, picked.name);
        await addJourneyDocument({
          journey_id: journeyId,
          traveller_id: travellerId ?? null,
          kind,
          title: title.trim(),
          file_name: fileName,
          mime: picked.mime,
          uploader_uid: uid,
        });
        track({ name: 'document_added', props: { kind } });
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      close();
      showToast(t(editId !== null ? 'addDoc.updated' : 'addDoc.added'));
    } catch (err) {
      console.error('Failed to save document:', err);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showToast(t('addDoc.couldNotSave'), 'error');
      setSaving(false);
    }
  };

  const heading = t(editId !== null ? 'nav.editDocument' : 'nav.addDocument');
  if (gone) return <MissingRoute title={heading} message={t('document.gone')} />;

  const faces = new Map(avatarPeople(travellers, uid, owner).map((p) => [p.key, p]));
  // On a friend's trip only oneself and everyone: what the owner's wallet
  // shows of one's documents is exactly that.
  const holders = owner ? travellers.filter((x) => x.uid === uid) : travellers;

  return (
    <>
      <Stack.Screen
        options={{
          title: heading,
          headerRight: () => <HeaderAction onPress={save} label={editId !== null ? t('common.save') : heading} dim={!!missing} busy={saving} />,
        }}
      />
      <FormScrollView contentContainerStyle={visaFormStyles.content}>
        {picked ? (
          <>
            <FileRow file={picked} onRemove={() => setPicked(null)} />
            {shared && tooLargeToShare(picked.uri) && <Hint>{t('addDoc.tooLargeToShare')}</Hint>}
          </>
        ) : editId === null ? (
          <>
            <SectionLabel>{t('addDoc.file')}</SectionLabel>
            <FileSourceRows onPick={pick} />
          </>
        ) : null}

        <Card>
          <FormField
            placeholder={t('addDoc.namePlaceholder')}
            value={title}
            onChangeText={setTitle}
            returnKeyType="done"
          />
        </Card>

        <SectionLabel>{t('addDoc.kind')}</SectionLabel>
        <PillRow
          bleed={20}
          options={DOCUMENT_KINDS.filter((k) => !k.hidden).map((k) => ({
            key: k.kind,
            label: t(`docKind.${k.kind}Short`),
            icon: k.icon,
            active: kind === k.kind,
            onPress: () => setKind(k.kind),
          }))}
        />

        {!theirs && (
          <>
            <SectionLabel>{t('documents.person')}</SectionLabel>
            <Card>
              {holders.map((x) => {
                const person = faces.get(String(x.id));
                return (
                  <ChoiceRow
                    key={x.id}
                    leading={person ? <Avatar person={person} size={FACE} /> : <PersonMark icon="person-outline" />}
                    title={travellerName(travellerLabel(x, uid, owner))}
                    selected={travellerId === x.id}
                    onPress={() => setTravellerId(x.id)}
                  />
                );
              })}
              <ChoiceRow
                leading={<PersonMark icon="people-outline" />}
                title={t('documents.everyone')}
                subtitle={t('addDoc.everyoneSub')}
                selected={travellerId === null}
                onPress={() => setTravellerId(null)}
                last={!!owner}
              />
              {!owner && (
                <ChoiceRow
                  leading={<PersonMark icon="person-add-outline" />}
                  title={t('addDoc.someoneElse')}
                  subtitle={t('addDoc.someoneElseSub')}
                  selected={false}
                  onPress={addTraveller}
                  last
                />
              )}
            </Card>
          </>
        )}

        {missing && <Text style={styles.missing}>{missing}</Text>}
      </FormScrollView>
    </>
  );
}

/** As wide as the faces above it, so the names stay in one line. */
function PersonMark({ icon }: { icon: keyof typeof Ionicons.glyphMap }) {
  return (
    <View style={styles.mark}>
      <Ionicons name={icon} size={20} color={Colors.textSecondary} />
    </View>
  );
}

const styles = StyleSheet.create({
  mark: { width: FACE, alignItems: 'center' },
  missing: { ...Typography.bodySmall, color: Colors.textSecondary, textAlign: 'center' },
});
