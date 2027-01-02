import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import {
  EntriesFields,
  IdentityFields,
  NotesField,
  SectionLabel,
  StayChoice,
  StayPicker,
  ValidityPicker,
  addMonths,
  describeStaySummary,
  expiryBadge,
  todayStr,
  visaFormStyles,
} from '../../../components/visaForm';
import { Colors } from '../../../constants/colors';
import { Typography, FontSize } from '../../../constants/typography';
import {
  EntriesAllowed,
  getAllUserVisas,
  getUserVisaById,
  insertUserVisa,
  updateUserVisa,
} from '../../../lib/userVisas';
import { consumePendingCountry } from '../../../lib/countryPickerBridge';
import { showToast } from '../../../lib/toast';
import { getCountryName } from '../../../utils/geography';
import { useTranslation } from '../../../contexts/LanguageContext';
import { useChanged, useDiscardGuard } from '../../../hooks/useDiscardGuard';
import { FormScrollView } from '../../../components/FormScrollView';
import { FormHead } from '../../../components/FormHead';
import { HeaderAction } from '../../../components/HeaderAction';
import { FileRow, FileSourceRows } from '../../../components/FileRows';
import { track } from '../../../lib/analytics';
import { documentUri } from '../../../lib/documents';
import { errorText } from '../../../lib/i18n/errorText';
import { pickFile, type FileSource, type PickedFile } from '../../../lib/pickFile';
import { readingGap, visaWithoutFile, type VisaReading } from '../../../lib/visaDocuments';
import { consumePendingVisaFile, deleteVisaWithFile, pickedFromTrip, readVisaFile, saveVisaFile, VISA_PHOTO_QUALITY } from '../../../lib/visaFile';

/**
 * Editing one visa, everything on a single screen.
 *
 * Adding goes through `visa-new/`, which asks the same questions three
 * screens at a time. The split is deliberate: a wizard is the right shape when
 * you are answering questions for the first time and the wrong one when you
 * came here to change a single date.
 *
 * It is also where a visa starts from its document: picked on the visa page
 * (`fromFile`) or already filed on a trip (`documentId`). What can be read
 * off it is filled in, and all of it stays open to correction, which is why
 * it lands here and not in the wizard.
 */
export default function EditVisaScreen() {
  const { t, countryName } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string; country?: string; fromFile?: string; documentId?: string }>();
  const editId = params.id ? Number(params.id) : null;
  const fromDocument = !editId && (params.fromFile === '1' || !!params.documentId);

  const [country, setCountry] = useState<{ name: string; code: string } | null>(
    params.country
      ? { name: getCountryName(params.country) ?? params.country, code: params.country }
      : null,
  );
  const [label, setLabel] = useState('');
  const [start] = useState(() => ({ from: todayStr(), to: addMonths(todayStr(), 12) }));
  const [validFrom, setValidFrom] = useState(start.from);
  const [validTo, setValidTo] = useState(start.to);
  // From a document nothing is assumed: a rule nobody chose would look read.
  const [stay, setStay] = useState<StayChoice | null>(fromDocument ? null : { kind: 'rolling', days: 90, window: 180 });
  const [entries, setEntries] = useState<EntriesAllowed>('multiple');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(!editId);
  const [file, setFile] = useState<PickedFile | null>(() => (params.fromFile === '1' ? consumePendingVisaFile() : null));
  const [fileChanged, setFileChanged] = useState(false);
  const [reading, setReading] = useState(fromDocument);
  const [read, setRead] = useState(false);
  // What came of the reading. It stays under the file: it says what to check.
  const [readNote, setReadNote] = useState<string | null>(null);
  // A document that was just picked is nowhere else yet; one of a trip is.
  const close = useDiscardGuard(
    useChanged([country?.code, label, validFrom, validTo, stay, entries, notes, fileChanged], loaded) || params.fromFile === '1',
    { saving },
  );

  // Pull the selection back when the country-picker form-sheet pops.
  useFocusEffect(
    useCallback(() => {
      const picked = consumePendingCountry();
      if (picked) setCountry(picked);
    }, []),
  );

  useEffect(() => {
    if (!editId) return;
    getUserVisaById(editId).then((uv) => {
      if (!uv) return;
      setCountry({
        name: getCountryName(uv.country_code) ?? uv.country_code,
        code: uv.country_code,
      });
      setLabel(uv.label);
      setValidFrom(uv.valid_from);
      setValidTo(uv.valid_to);
      if (uv.max_days_per_window && uv.window_days) {
        setStay({ kind: 'rolling', days: uv.max_days_per_window, window: uv.window_days });
      } else if (uv.max_days_per_stay) {
        setStay({ kind: 'per_stay', days: uv.max_days_per_stay });
      } else {
        setStay({ kind: 'none' });
      }
      setEntries(uv.entries_allowed);
      setNotes(uv.notes ?? '');
      if (uv.file_name) setFile({ uri: documentUri(uv.file_name), name: uv.file_name, mime: uv.file_mime });
      setLoaded(true);
    });
  }, [editId]);

  // Only what nobody has touched while the document was being read.
  const fillIn = (r: VisaReading) => {
    const code = r.country_code;
    const name = code ? getCountryName(code) : undefined;
    if (code && name) setCountry((c) => (!c || c.code === params.country ? { name, code } : c));
    if (r.type) setLabel((v) => v || r.type!);
    if (r.valid_from) setValidFrom((v) => (v === start.from ? r.valid_from! : v));
    if (r.valid_to) setValidTo((v) => (v === start.to ? r.valid_to! : v));
    else if (r.valid_from) setValidTo((v) => (v === start.to ? addMonths(r.valid_from!, 12) : v));
    setStay((v) => v ?? (r.days_per_window && r.window_days
      ? { kind: 'rolling', days: r.days_per_window, window: r.window_days }
      : r.days_per_stay ? { kind: 'per_stay', days: r.days_per_stay } : { kind: 'none' }));
    if (r.entries) setEntries((v) => (v === 'multiple' ? r.entries! : v));
    setRead(true);
    const gap = readingGap(r);
    setReadNote(gap === 'dates' ? t('visaDoc.checkDates') : gap === 'days' ? t('visaDoc.checkDays') : t('visaDoc.check'));
  };

  // The visa may be there already, typed in before its document came.
  const offerExisting = async (picked: PickedFile, r: VisaReading) => {
    const existing = visaWithoutFile(await getAllUserVisas(), r);
    if (!existing) return;
    Alert.alert(
      t('visaDoc.existingTitle'),
      t('visaDoc.existingBody', { label: existing.label, country: countryName(getCountryName(existing.country_code) ?? existing.country_code) }),
      [
        { text: t('visaDoc.newVisa'), style: 'cancel' },
        {
          text: t('visaDoc.attach'),
          onPress: async () => {
            try {
              await saveVisaFile(existing.id, picked);
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              showToast(t('visaDoc.attached'));
              close();
            } catch {
              showToast(t('visaForm.couldNotSaveVisa'), 'error');
            }
          },
        },
      ],
    );
  };

  useEffect(() => {
    if (!fromDocument) return;
    let cancelled = false;
    (async () => {
      const picked = file ?? (params.documentId ? await pickedFromTrip(Number(params.documentId)) : null);
      if (cancelled || !picked) return;
      setFile(picked);
      const r = await readVisaFile(picked);
      if (cancelled) return;
      if (!r) {
        setReadNote(t('visaDoc.nothingRead'));
        return;
      }
      fillIn(r);
      await offerExisting(picked, r);
    })()
      .catch((err) => { if (!cancelled) setReadNote(errorText(err, t('visaDoc.couldNotRead'))); })
      .finally(() => { if (!cancelled) setReading(false); });
    return () => { cancelled = true; };
    // once, for the document the form was opened with
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pick = async (source: FileSource) => {
    try {
      const picked = await pickFile(source, VISA_PHOTO_QUALITY);
      if (!picked) return;
      setFile(picked);
      setFileChanged(true);
    } catch (err) {
      showToast(errorText(err, t('addDoc.couldNotOpen')), 'error');
    }
  };

  // First missing or invalid field as a user-facing message, or null when the
  // form is ready. Gates the save and renders as a hint above the button.
  const missing = (() => {
    if (!country) return t('visaForm.pickCountry');
    if (!label.trim()) return t('visaForm.addVisaType');
    if (validTo < validFrom) return t('visaForm.validToAfter');
    if (!stay) return t('visaForm.sayHowLong');
    return null;
  })();
  const canSave = missing === null;

  const handleSave = useCallback(async () => {
    if (missing || !country) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      showToast(missing ?? t('visaForm.formIncomplete'), 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        country_code: country.code,
        label: label.trim(),
        valid_from: validFrom,
        valid_to: validTo,
        max_days_per_stay: stay?.kind === 'per_stay' ? stay.days : null,
        max_days_per_window: stay?.kind === 'rolling' ? stay.days : null,
        window_days: stay?.kind === 'rolling' ? stay.window : null,
        entries_allowed: entries,
        notes: notes.trim() || null,
      };
      if (editId) {
        await updateUserVisa(editId, payload);
        if (fileChanged) await saveVisaFile(editId, file);
      } else {
        const id = await insertUserVisa(payload);
        track({ name: 'visa_added' });
        // The visa is in: a second tap on save would add it twice.
        if (file) await saveVisaFile(id, file).catch(() => showToast(t('visaDoc.fileNotKept'), 'error'));
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(editId ? t('visaForm.visaUpdated') : t('visaForm.visaAdded'));
      close();
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showToast(t('visaForm.couldNotSaveVisa'), 'error');
      setSaving(false);
    }
  }, [missing, country, label, validFrom, validTo, stay, entries, notes, editId, file, fileChanged, close, t]);

  const handleDelete = () => {
    if (!editId) return;
    Alert.alert(t('visaForm.deleteVisaTitle'), t('visaForm.deleteVisaBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          await deleteVisaWithFile(editId);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          showToast(t('visaForm.visaDeleted'));
          close();
        },
      },
    ]);
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: editId ? t('visaForm.editVisa') : t('visaForm.addVisa'),
          headerRight: () => <HeaderAction onPress={handleSave} label={t('visaForm.saveVisa')} disabled={saving} dim={!canSave} />,
        }}
      />

      <FormScrollView contentContainerStyle={visaFormStyles.content}>
        <FormHead
          code={country?.code}
          title={country ? countryName(country.name) : t('visaForm.newVisa')}
          sub={stay ? describeStaySummary(stay, t) : label.trim() || t('visaForm.visa')}
          pill={expiryBadge(validTo, t)}
        />

        {file && (
          <>
            <SectionLabel>{t('visaDoc.document')}</SectionLabel>
            <FileRow
              file={file}
              title={fromDocument || fileChanged ? undefined : t('visaDoc.open')}
              onOpen={editId && !fileChanged ? () => router.push({ pathname: '/(tabs)/(stats)/visa-file', params: { id: String(editId) } }) : undefined}
              onRemove={() => {
                setFile(null);
                setFileChanged(true);
              }}
            />
            {reading ? (
              <View style={styles.reading}>
                <ActivityIndicator size="small" color={Colors.textSecondary} />
                <Text style={styles.readingText}>{t('visaDoc.reading')}</Text>
              </View>
            ) : readNote && <Text style={styles.readingText}>{readNote}</Text>}
          </>
        )}

        <SectionLabel>{t('visaForm.visa')}</SectionLabel>
        <IdentityFields
          country={country}
          onPickCountry={() => {
            Haptics.selectionAsync();
            router.push('/(tabs)/(stats)/visa-country-picker');
          }}
          label={label}
          setLabel={setLabel}
        />

        <ValidityPicker
          validFrom={validFrom}
          validTo={validTo}
          setValidFrom={setValidFrom}
          setValidTo={setValidTo}
        />

        {/* Its number fields start from the value it is mounted with: without
            the key that was 90/180, not this visa's own rule. */}
        <StayPicker key={`${loaded}-${read}`} value={stay} onChange={setStay} />

        <SectionLabel>{t('visaForm.entriesAllowed')}</SectionLabel>
        <EntriesFields entries={entries} setEntries={setEntries} />

        <SectionLabel>{t('plans.notes')}</SectionLabel>
        <NotesField notes={notes} setNotes={setNotes} />

        {!file && (
          <>
            <SectionLabel>{t('visaDoc.document')}</SectionLabel>
            <FileSourceRows onPick={pick} />
          </>
        )}

        {missing && (
          <View style={styles.missingHint}>
            <Ionicons name="information-circle-outline" size={16} color={Colors.textSecondary} />
            <Text style={styles.missingHintText}>{missing}</Text>
          </View>
        )}

        {editId && (
          <Pressable style={styles.deleteRow} onPress={handleDelete}>
            <Ionicons name="trash-outline" size={18} color={Colors.error} />
            <Text style={styles.deleteText}>{t('visaForm.deleteVisa')}</Text>
          </Pressable>
        )}
      </FormScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  reading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  readingText: { ...Typography.bodySmall, color: Colors.textSecondary, paddingHorizontal: 4 },
  missingHint: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 12,
    paddingHorizontal: 16,
  },
  missingHintText: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  deleteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 20,
    paddingVertical: 14,
  },
  deleteText: {
    fontSize: FontSize.subheadline,
    fontWeight: '600',
    color: Colors.error,
  },
});
