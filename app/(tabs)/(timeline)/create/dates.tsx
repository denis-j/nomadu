import { useState, useRef } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { DateRange } from '../../../../components/DateRange';
import { FormHead } from '../../../../components/FormHead';
import { FormScrollView } from '../../../../components/FormScrollView';
import { HeaderAction } from '../../../../components/HeaderAction';
import { Card, SwitchRow, visaFormStyles } from '../../../../components/visaForm';
import { insertTripManual, updateTripGroup, parseDate } from '../../../../lib/database';
import { cityCoords } from '../../../../lib/geocoding';
import { getCountryCode } from '../../../../utils/geography';
import { countDays, toYmd } from '../../../../lib/days';
import { showToast } from '../../../../lib/toast';
import { hasBadge, isBadgeUnlocked, setPendingUnlock } from '../../../../lib/badges';
import { track } from '../../../../lib/analytics';
import { useTranslation } from '../../../../contexts/LanguageContext';
import { useChanged, useDiscardGuard } from '../../../../hooks/useDiscardGuard';

type Params = {
  country: string;
  city: string;
  id?: string;
  start?: string;
  end?: string;
  noEnd?: string;
};

export default function CreateDatesScreen() {
  const { t, countryName } = useTranslation();
  const params = useLocalSearchParams<Params>();
  const { country, city } = params;
  const isEditing = !!params.id;
  // Read on every render rather than once at module load: the module stays
  // loaded for the whole session, so after midnight the real today was
  // past maxDate and could not be picked.
  const today = toYmd(new Date());

  const [start, setStart] = useState(params.start ?? today);
  const [end, setEnd] = useState(params.end ?? today);
  const [noEndDate, setNoEndDate] = useState(params.noEnd === '1');
  const [saving, setSaving] = useState(false);
  const close = useDiscardGuard(useChanged([start, noEndDate ? null : end]), { saving });

  const days = Math.max(1, countDays(parseDate(start), parseDate(noEndDate ? today : end)));

  // A ref, not the state: two taps in the same frame both still see
  // `saving` as false, and each would add the trip.
  const savingRef = useRef(false);
  const handleSave = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const code = getCountryCode(country);
      const last = noEndDate ? null : end;
      const coords = await cityCoords(city, country, code);
      if (isEditing && params.id) {
        await updateTripGroup(
          Number(params.id), city, country, code, start, last,
          coords?.latitude, coords?.longitude,
        );
      } else {
        await insertTripManual(city, country, code, start, last, coords?.latitude, coords?.longitude);
        track({ name: 'trip_added', props: { method: 'manual' } });
      }
      // If this trip's country has a badge and we haven't shown it before,
      // queue an unlock. The timeline screen will trigger the fullscreen modal
      // once it regains focus (can't push fullScreenModal from inside a sheet).
      if (!isEditing && hasBadge(code)) {
        const alreadyUnlocked = await isBadgeUnlocked(code);
        if (!alreadyUnlocked) {
          await setPendingUnlock(code);
        }
      }

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      close();
      showToast(isEditing ? t('timelineCreate.tripUpdated') : t('timelineCreate.tripAdded'));
    } catch (err) {
      console.error('Failed to save trip:', err);
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: isEditing ? t('timelineCreate.editDates') : t('timelineCreate.tripDates'),
          headerRight: () => <HeaderAction onPress={handleSave} label={t('timelineCreate.saveTrip')} disabled={saving} />,
        }}
      />
      <FormScrollView contentContainerStyle={visaFormStyles.content}>
        <FormHead code={getCountryCode(country)} title={city} sub={countryName(country)} pill={t('comp.daysShort', { n: days })} />
        <Card>
          <DateRange start={start} end={end} onChange={(from, to) => { setStart(from); setEnd(to); }} asks={!isEditing} ongoing={noEndDate} maxDate={today} />
          <SwitchRow title={t('timelineCreate.stillTraveling')} value={noEndDate} onChange={setNoEndDate} last />
        </Card>
      </FormScrollView>
    </>
  );
}
