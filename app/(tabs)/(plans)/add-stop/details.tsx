import { useState, useRef } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { MissingRoute } from '../../../../components/MissingRoute';
import { Card, SectionLabel } from '../../../../components/visaForm';
import { TextArea } from '../../../../components/accommodationForm';
import { CityTips } from '../../../../components/MarkdownTips';
import { FormHead } from '../../../../components/FormHead';
import { TransportPicker } from '../../../../components/TransportPicker';
import { insertJourneyLeg, updateJourneyLeg, parseDate, type TransportType } from '../../../../lib/database';
import { cityCoords } from '../../../../lib/geocoding';
import { getCountryCode } from '../../../../utils/geography';
import { countDays, formatDayRange } from '../../../../lib/days';
import { errorText } from '../../../../lib/i18n/errorText';
import { showToast } from '../../../../lib/toast';
import { track } from '../../../../lib/analytics';
import { useTranslation } from '../../../../contexts/LanguageContext';
import { useChanged, useDiscardGuard } from '../../../../hooks/useDiscardGuard';
import { HeaderAction } from '../../../../components/HeaderAction';

type Params = {
  journeyId: string;
  country: string;
  city: string;
  start: string;
  end: string;
  legId?: string;
  transport?: string;
  notes?: string;
};

/**
 * Last step of adding a stop: how you get there and anything to remember.
 * Place and dates were chosen on the steps before and are only recapped;
 * the tips at the end are the same ones the stop's sheet shows later.
 */
export default function AddStopDetailsScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<Params>();
  const { country, city } = params;
  const isEditing = !!params.legId;

  // Reachable by link, so the place and dates may be missing; reading a date
  // out of undefined took the whole screen down.
  const complete = !!(country && city && params.start && params.end && (params.legId || params.journeyId));
  const startDate = complete ? parseDate(params.start) : new Date();
  const endDate = complete ? parseDate(params.end) : new Date();

  const [transport, setTransport] = useState<TransportType>((params.transport as TransportType) || 'flight');
  const [notes, setNotes] = useState(params.notes || '');
  const [saving, setSaving] = useState(false);
  const close = useDiscardGuard(useChanged([transport, notes]), { saving });

  // A ref, not the state: two taps in the same frame both still see
  // `saving` as false, and each would add the stop.
  const savingRef = useRef(false);
  const handleSave = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const code = getCountryCode(country);
      const coords = await cityCoords(city, country, code);
      const notesVal = notes.trim() || null;
      if (isEditing && params.legId) {
        await updateJourneyLeg(Number(params.legId), city, country, code, params.start, params.end, transport, notesVal, coords?.latitude, coords?.longitude);
      } else {
        await insertJourneyLeg(Number(params.journeyId), city, country, code, params.start, params.end, transport, notesVal, coords?.latitude, coords?.longitude);
        track({ name: 'stop_added' });
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      close();
      showToast(isEditing ? t('plans.stopUpdated') : t('addStop.stopAdded'));
    } catch (err) {
      showToast(errorText(err, t('plans.couldNotSave')), 'error');
      savingRef.current = false;
      setSaving(false);
    }
  };

  if (!complete) return <MissingRoute title={t('addStop.stop')} message={t('plans.stopGone')} />;

  return (
    <>
      <Stack.Screen
        options={{
          title: isEditing ? t('nav.editStop') : t('addStop.stopDetails'),
          headerRight: () => <HeaderAction onPress={handleSave} label={t('plans.saveStop')} disabled={saving} />,
        }}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {/* Recap of the steps before */}
        <FormHead
          code={getCountryCode(country)}
          title={city}
          sub={formatDayRange(startDate, endDate)}
          pill={t('comp.daysShort', { n: countDays(startDate, endDate) })}
        />

        <SectionLabel>{t('addStop.gettingThere')}</SectionLabel>
        <TransportPicker value={transport} onChange={setTransport} />

        <SectionLabel>{t('plans.notes')}</SectionLabel>
        <Card>
          <TextArea value={notes} onCommit={setNotes} live placeholder={t('addStop.notesPlaceholder')} last />
        </Card>

        <SectionLabel>{t('stopInfo.tipsFor', { city })}</SectionLabel>
        <Card>
          <View style={styles.tips}>
            <CityTips city={city} country={country} />
          </View>
        </Card>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 14, paddingBottom: 120 },
  tips: { paddingVertical: 14 },
});
