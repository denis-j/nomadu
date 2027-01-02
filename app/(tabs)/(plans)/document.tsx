import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { Colors } from '../../../constants/colors';
import { Typography } from '../../../constants/typography';
import { getJourneyDocument, getJourneyTravellers, getJourneyWithLegs, travellerLabel, JourneyDocument } from '../../../lib/database';
import { canChangeDocument, documentExists, kindMeta } from '../../../lib/documents';
import { StatusChip } from '../../../components/SheetRows';
import { FileViewer, shareFile } from '../../../components/FileViewer';
import { deleteDocumentEverywhere } from '../../../lib/documentSync';
import { reportError } from '../../../lib/monitoring';
import { showToast } from '../../../lib/toast';
import { MissingRoute } from '../../../components/MissingRoute';
import { parseSyncStamp } from '../../../lib/syncTime';
import { useTranslation } from '../../../contexts/LanguageContext';
import { appLocale } from '../../../lib/i18n/locale';
import { travellerName } from '../../../lib/i18n/translate';
import { useAuth } from '../../../hooks/useAuth';

/**
 * One document of a trip, full screen (components/FileViewer.tsx). Below it
 * what it is, whose, and the plain words at the end, as on the other things
 * of a trip. A receipt has no "Edit": its name and kind are the expense's.
 */
export default function DocumentScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const uid = useAuth().user?.uid ?? null;
  const params = useLocalSearchParams<{ id: string }>();
  const [doc, setDoc] = useState<JourneyDocument | null>(null);
  const [owner, setOwner] = useState<string | null>(null);
  const [canChange, setCanChange] = useState(false);
  const [missing, setMissing] = useState(false);
  // No such document (a made-up id, or deleted meanwhile): the screen showed
  // an empty page with working share and delete buttons.
  const [gone, setGone] = useState(!Number.isFinite(Number(params.id)));

  // On every focus: the form that edits it lies over this page.
  useFocusEffect(useCallback(() => {
    if (!Number.isFinite(Number(params.id))) return;
    let left = false;
    (async () => {
      const d = await getJourneyDocument(Number(params.id));
      if (left) return;
      if (!d) {
        setGone(true);
        return;
      }
      setDoc(d);
      setMissing(!documentExists(d.file_name));
      const [travellers, journey] = await Promise.all([getJourneyTravellers(d.journey_id), getJourneyWithLegs(d.journey_id)]);
      if (left) return;
      setCanChange(canChangeDocument(d, journey, uid));
      const holder = travellers.find((tv) => tv.id === d.traveller_id);
      setOwner(holder ? travellerName(travellerLabel(holder, uid, journey)) : travellers.length > 1 && !d.former_traveller ? t('documents.everyone') : null);
    })();
    return () => { left = true; };
  }, [params.id, uid, t]));

  const share = () => {
    if (doc) shareFile(doc.file_name, doc.mime);
  };

  const edit = () => {
    if (!doc) return;
    Haptics.selectionAsync();
    router.push({ pathname: '/(tabs)/(plans)/add-document', params: { journeyId: String(doc.journey_id), id: String(doc.id) } });
  };

  const remove = () => {
    if (!doc) return;
    Haptics.selectionAsync();
    Alert.alert(t('document.deleteTitle'), t('document.deleteBody', { title: doc.title }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          // A shared document goes from the cloud too, so the others lose it as well.
          // Only the phone is waited for; the cloud catches up when there is signal.
          try {
            const journey = await getJourneyWithLegs(doc.journey_id);
            // As it is now: the upload may have finished since the screen opened, and the cloud copy has to go too.
            await deleteDocumentEverywhere((await getJourneyDocument(doc.id)) ?? doc, journey?.sync_id ?? null);
          } catch (err) {
            reportError(err, 'documents:delete');
            showToast(t('document.couldNotDelete'), 'error');
            return;
          }
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          router.back();
          showToast(t('document.deleted'));
        },
      },
    ]);
  };

  const meta = doc ? kindMeta(doc.kind) : null;

  if (gone) return <MissingRoute title={t('document.title')} message={t('document.gone')} />;

  return (
    <>
      <Stack.Screen
        options={{
          title: doc?.title ?? '',
          headerRight: () => (
            <Pressable onPress={share} hitSlop={8} disabled={!doc || missing} accessibilityRole="button" accessibilityLabel={t('document.shareDocument')}>
              <Ionicons name="share-outline" size={22} color={Colors.text} />
            </Pressable>
          ),
        }}
      />
      <View style={styles.container}>
        {doc && <FileViewer fileName={doc.file_name} mime={doc.mime} missing={missing} />}
        {doc && meta && (
          <View style={styles.foot}>
            <View style={styles.caption}>
              <StatusChip icon={meta.icon} label={t(`docKind.${meta.kind}Short`)} />
              <Text style={styles.captionText} numberOfLines={1}>
                {owner ? `${owner} · ` : ''}{t('document.addedCaption', { date: parseSyncStamp(doc.created_at).toLocaleDateString(appLocale(), { month: 'short', day: 'numeric' }) })}
              </Text>
            </View>
            {canChange && (
              <View style={styles.actions}>
                {!meta.hidden && (
                  <TouchableOpacity onPress={edit} activeOpacity={0.5} hitSlop={8} accessibilityRole="button">
                    <Text style={styles.editText}>{t('common.edit')}</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity onPress={remove} activeOpacity={0.5} hitSlop={8} accessibilityRole="button">
                  <Text style={styles.deleteText}>{t('common.delete')}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  // Clears the floating tab bar.
  foot: { paddingTop: 12, paddingBottom: 96 },
  caption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 16,
  },
  captionText: { ...Typography.bodySmall, color: Colors.textSecondary, flexShrink: 1 },
  actions: { flexDirection: 'row', justifyContent: 'center', gap: 32, paddingVertical: 14 },
  editText: { ...Typography.bodyMedium, fontWeight: '600' },
  deleteText: { ...Typography.bodyMedium, color: Colors.error },
});
