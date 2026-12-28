import { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { FormScrollView } from '../../../components/FormScrollView';
import { Card, ChoiceRow, SectionLabel, visaFormStyles } from '../../../components/visaForm';
import { Colors } from '../../../constants/colors';
import { Typography } from '../../../constants/typography';
import {
  addJourneyDocument,
  addJourneyTraveller,
  ensureSelfTraveller,
  getJourneyWithLegs,
  JourneyTraveller,
  travellerLabel,
} from '../../../lib/database';
import { useAuth } from '../../../hooks/useAuth';
import { DOCUMENT_KINDS, DocumentKind, importDocumentFile, kindMeta } from '../../../lib/documents';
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

/**
 * Add one document to a journey: where it comes from, what it is, whose it is.
 *
 * The file is copied into the app's own storage the moment it is saved, never
 * before: pickers hand out temporary URIs and a cancelled sheet should leave
 * nothing behind.
 */
/** Reachable by link: without a real trip there is nothing to show or add to. */
export default function AddDocumentScreen() {
  const { t } = useTranslation();
  const { journeyId } = useLocalSearchParams<{ journeyId: string }>();
  const exists = useJourneyExists(Number(journeyId));
  if (exists === false) return <MissingRoute title={t('nav.addDocument')} message={t('documents.tripGone')} />;
  return <AddDocumentScreenContent />;
}

function AddDocumentScreenContent() {
  const { t } = useTranslation();
  // The wallet passes what it already knows: the slot that was tapped and
  // whose tab was open. Both are just defaults, still changeable here.
  const params = useLocalSearchParams<{ journeyId: string; kind?: string; travellerId?: string }>();
  const journeyId = Number(params.journeyId);
  const presetKind = params.kind ? kindMeta(params.kind).kind : 'ticket';
  const presetTraveller = params.travellerId ? Number(params.travellerId) : null;

  const { user } = useAuth();
  const [travellers, setTravellers] = useState<JourneyTraveller[]>([]);
  const [owner, setOwner] = useState<{ shared_owner_uid: string | null; shared_owner_name: string | null } | null>(null);
  const [picked, setPicked] = useState<PickedFile | null>(null);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<DocumentKind>(presetKind);
  const [travellerId, setTravellerId] = useState<number | null>(presetTraveller);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const close = useDiscardGuard(useChanged([picked?.uri, title, kind, travellerId], loaded), { saving });

  useEffect(() => {
    Promise.all([ensureSelfTraveller(journeyId, user?.uid ?? null), getJourneyWithLegs(journeyId)]).then(([t, j]) => {
      setTravellers(t);
      setOwner(j?.shared_owner_uid ? { shared_owner_uid: j.shared_owner_uid, shared_owner_name: j.shared_owner_name } : null);
      // Default to oneself: the first traveller on an own trip, the one with
      // our account on a friend's.
      const mine = j?.shared_owner_uid ? t.find((x) => x.uid === user?.uid) : t[0];
      if (presetTraveller === null || !t.some((x) => x.id === presetTraveller)) setTravellerId(mine?.id ?? null);
      setLoaded(true);
    });
  }, [journeyId, presetTraveller, user?.uid]);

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

  const takePicked = (p: PickedFile) => {
    setPicked(p);
    // A sensible name to start from, the extension is noise here. The
    // Android photo picker names files by their media id ("19.png"), which
    // is no name at all.
    const stem = p.name?.replace(/\.[a-z0-9]+$/i, '') ?? '';
    if (!title.trim() && stem && !/^\d+$/.test(stem)) setTitle(stem);
  };

  const pick = async (source: FileSource) => {
    try {
      const p = await pickFile(source);
      if (p) takePicked(p);
    } catch (err) {
      showToast(errorText(err, t('addDoc.couldNotOpen')), 'error');
    }
  };

  const missing = !picked ? t('addDoc.pickFile') : !title.trim() ? t('addDoc.giveName') : null;

  const save = async () => {
    if (saving) return;
    if (missing || !picked) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showToast(missing ?? t('addDoc.formIncomplete'), 'error');
      return;
    }
    setSaving(true);
    try {
      const fileName = importDocumentFile(picked.uri, picked.name);
      await addJourneyDocument({
        journey_id: journeyId,
        traveller_id: travellerId,
        kind,
        title: title.trim(),
        file_name: fileName,
        mime: picked.mime,
        uploader_uid: user?.uid ?? null,
      });
      track({ name: 'document_added', props: { kind } });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      close();
      showToast(t('addDoc.added'));
    } catch (err) {
      console.error('Failed to add document:', err);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showToast(t('addDoc.couldNotSave'), 'error');
      setSaving(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: t('nav.addDocument'), headerRight: () => <HeaderAction onPress={save} label={t('nav.addDocument')} dim={!!missing} busy={saving} /> }} />
      <FormScrollView contentContainerStyle={visaFormStyles.content}>
        <SectionLabel>{t('addDoc.file')}</SectionLabel>
        {picked ? <FileRow file={picked} onRemove={() => setPicked(null)} /> : <FileSourceRows onPick={pick} />}

        <SectionLabel>{t('addDoc.name')}</SectionLabel>
        <Card>
          <FormField
            placeholder={t('addDoc.namePlaceholder')}
            value={title}
            onChangeText={setTitle}
            returnKeyType="done"
          />
        </Card>

        <SectionLabel>{t('addDoc.whatIsIt')}</SectionLabel>
        <Card>
          {DOCUMENT_KINDS.filter((k) => !k.hidden).map((k, i, all) => (
            <ChoiceRow
              key={k.kind}
              title={t(`docKind.${k.kind}`)}
              selected={kind === k.kind}
              onPress={() => setKind(k.kind)}
              last={i === all.length - 1}
            />
          ))}
        </Card>

        <SectionLabel>{t('addDoc.whoseIsIt')}</SectionLabel>
        <Card>
          {/* On a friend's trip only oneself and everyone: what the owner's
              wallet shows of one's documents is exactly that. */}
          {(owner ? travellers.filter((t) => t.uid === user?.uid) : travellers).map((t) => (
            <ChoiceRow
              key={t.id}
              title={travellerName(travellerLabel(t, user?.uid ?? null, owner))}
              selected={travellerId === t.id}
              onPress={() => setTravellerId(t.id)}
            />
          ))}
          <ChoiceRow
            title={t('documents.everyone')}
            subtitle={t('addDoc.everyoneSub')}
            selected={travellerId === null}
            onPress={() => setTravellerId(null)}
            last={!!owner}
          />
          {!owner && (
            <ChoiceRow
              title={t('addDoc.someoneElse')}
              subtitle={t('addDoc.someoneElseSub')}
              selected={false}
              onPress={addTraveller}
              last
            />
          )}
        </Card>

        {missing && <Text style={styles.missing}>{missing}</Text>}
      </FormScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  missing: { ...Typography.bodySmall, color: Colors.textSecondary, textAlign: 'center' },
});
