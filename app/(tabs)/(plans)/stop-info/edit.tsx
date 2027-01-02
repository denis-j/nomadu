import { useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { TextArea } from '../../../../components/accommodationForm';
import { DateRange } from '../../../../components/DateRange';
import { FormHead } from '../../../../components/FormHead';
import { FormScrollView } from '../../../../components/FormScrollView';
import { HeaderAction } from '../../../../components/HeaderAction';
import { MissingRoute } from '../../../../components/MissingRoute';
import { TransportPicker } from '../../../../components/TransportPicker';
import { Card, Hint, SectionLabel, visaFormStyles } from '../../../../components/visaForm';
import { useTranslation } from '../../../../contexts/LanguageContext';
import { useChanged, useDiscardGuard } from '../../../../hooks/useDiscardGuard';
import { getJourneyWithLegs, updateJourneyLeg, parseDate, type TransportType } from '../../../../lib/database';
import { countDays, toYmd } from '../../../../lib/days';
import { cityCoords } from '../../../../lib/geocoding';
import { errorText } from '../../../../lib/i18n/errorText';
import { showToast } from '../../../../lib/toast';
import { getCountryCode } from '../../../../utils/geography';

type Params = {
  legId: string;
  journeyId: string;
  country: string;
  city: string;
  start: string;
  end: string;
  transport: string;
  notes?: string;
  /** '1' when the start is fixed by the previous stop and only the length is chosen. */
  lockStart?: string;
};

/**
 * The form of a stop, the next page of its own sheet. Built like the other
 * forms: the dates are rows that open their calendar, then how one gets
 * there, then the notes.
 */
export default function EditStopScreen() {
  const { t, countryName } = useTranslation();
  const params = useLocalSearchParams<Params>();
  const complete = !!params.start && !!params.end && !!params.legId;
  const today = toYmd(new Date());

  const [start, setStart] = useState(params.start ?? today);
  const [end, setEnd] = useState(params.end ?? today);
  const [transport, setTransport] = useState<TransportType>((params.transport as TransportType) || 'flight');
  const [notes, setNotes] = useState(params.notes ?? '');
  const [saving, setSaving] = useState(false);
  const close = useDiscardGuard(useChanged([start, end, transport, notes]), { saving });

  // Stops chain: every stop after the first starts the day after the
  // previous one ends, so there only the last day is up for choosing.
  const lockStart = params.lockStart === '1';

  const handleSave = async () => {
    setSaving(true);
    try {
      const code = getCountryCode(params.country);
      // The place cannot be changed here, so it keeps its spot on the map:
      // looked up again, a village moved or, offline, lost its pin.
      const leg = (await getJourneyWithLegs(Number(params.journeyId)))?.legs.find((l) => l.id === Number(params.legId));
      const coords = leg?.latitude != null && leg.longitude != null
        ? { latitude: leg.latitude, longitude: leg.longitude }
        : await cityCoords(params.city, params.country, code);
      await updateJourneyLeg(
        Number(params.legId),
        params.city,
        params.country,
        code,
        start,
        end,
        transport,
        notes.trim() || null,
        coords?.latitude,
        coords?.longitude,
      );
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      close();
    } catch (err) {
      showToast(errorText(err, t('plans.couldNotSave')), 'error');
      setSaving(false);
    }
  };

  if (!complete) return <MissingRoute title={t('nav.editStop')} message={t('plans.stopGone')} />;

  return (
    <>
      <Stack.Screen
        options={{
          title: t('nav.editStop'),
          headerRight: () => <HeaderAction onPress={handleSave} label={t('plans.saveStop')} disabled={saving} />,
        }}
      />
      <FormScrollView contentContainerStyle={visaFormStyles.content}>
        <FormHead
          code={getCountryCode(params.country)}
          title={params.city}
          sub={countryName(params.country)}
          pill={t('comp.daysShort', { n: countDays(parseDate(start), parseDate(end)) })}
        />
        <Card>
          <DateRange start={start} end={end} onChange={(from, to) => { setStart(from); setEnd(to); }} lockStart={lockStart} last />
        </Card>
        {lockStart && <Hint>{t('plans.startFollows')}</Hint>}

        <SectionLabel>{t('addStop.gettingThere')}</SectionLabel>
        <TransportPicker value={transport} onChange={setTransport} />

        <SectionLabel>{t('plans.notes')}</SectionLabel>
        <Card>
          <TextArea value={notes} onCommit={setNotes} live placeholder={t('addStop.notesPlaceholder')} last />
        </Card>
      </FormScrollView>
    </>
  );
}
