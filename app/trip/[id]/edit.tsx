import { useEffect, useState } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { DateRange } from '../../../components/DateRange';
import { Flag } from '../../../components/Flag';
import { FormHead } from '../../../components/FormHead';
import { FormScrollView } from '../../../components/FormScrollView';
import { HeaderAction } from '../../../components/HeaderAction';
import { MissingRoute } from '../../../components/MissingRoute';
import { Card, PageRow, SectionLabel, SwitchRow, visaFormStyles } from '../../../components/visaForm';
import { useTranslation } from '../../../contexts/LanguageContext';
import { useChanged, useDiscardGuard } from '../../../hooks/useDiscardGuard';
import { getMergedTripContaining, parseDate, updateTripGroup, type Trip } from '../../../lib/database';
import { countDays, toYmd } from '../../../lib/days';
import { cityCoords } from '../../../lib/geocoding';
import { errorText } from '../../../lib/i18n/errorText';
import { showToast } from '../../../lib/toast';
import { getCountryCode, getCountryName } from '../../../utils/geography';

/** Corrects a stay of the timeline: its days first, then the place, for when tracking took the suburb for the city. */
export default function EditTripScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  // undefined while loading, null when there is no such stay.
  const [trip, setTrip] = useState<Trip | null | undefined>(undefined);

  useEffect(() => {
    getMergedTripContaining(Number(id)).then(setTrip).catch(() => setTrip(null));
  }, [id]);

  if (trip === undefined) return <Stack.Screen options={{ title: t('tripEntry.editEntry') }} />;
  if (trip === null) return <MissingRoute title={t('tripEntry.editEntry')} message={t('tripEntry.gone')} />;
  return <TripForm trip={trip} />;
}

function TripForm({ trip }: { trip: Trip }) {
  const { t, countryName } = useTranslation();
  const router = useRouter();
  // The lists of countries and cities hand their answer back in here.
  const picked = useLocalSearchParams<{ id: string; country?: string; city?: string }>();
  // Read on every render: the page can stay open past midnight.
  const today = toYmd(new Date());

  // Older rows carry the country in the phone's language, the list of cities needs the English name.
  const country = picked.country ?? getCountryName(trip.country_code) ?? trip.country;
  const code = picked.country ? getCountryCode(picked.country) : trip.country_code;
  const city = picked.city ?? trip.city;
  const moved = city !== trip.city || code !== trip.country_code;

  const [start, setStart] = useState(trip.start_date);
  const [end, setEnd] = useState(trip.end_date ?? today);
  const [ongoing, setOngoing] = useState(!trip.end_date);
  const [saving, setSaving] = useState(false);
  const close = useDiscardGuard(useChanged([start, ongoing ? null : end, city, code]), { saving });

  const handleSave = async () => {
    setSaving(true);
    try {
      // The same place keeps its spot on the map: looked up again, a tracked
      // stay moved to the middle of the city or, offline, lost its pin.
      const coords = !moved && trip.latitude != null && trip.longitude != null
        ? { latitude: trip.latitude, longitude: trip.longitude }
        : await cityCoords(city, country, code);
      await updateTripGroup(
        trip.id, city, moved ? country : trip.country, code,
        start, ongoing ? null : end, coords?.latitude, coords?.longitude,
      );
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      close();
    } catch (err) {
      showToast(errorText(err, t('plans.couldNotSave')), 'error');
      setSaving(false);
    }
  };

  const id = String(trip.id);
  const days = Math.max(1, countDays(parseDate(start), parseDate(ongoing ? today : end)));

  return (
    <>
      <Stack.Screen
        options={{
          title: t('tripEntry.editEntry'),
          headerRight: () => <HeaderAction onPress={handleSave} label={t('timelineCreate.saveTrip')} disabled={saving} />,
        }}
      />
      <FormScrollView contentContainerStyle={visaFormStyles.content}>
        <FormHead code={code} title={city} sub={countryName(country)} pill={t('comp.daysShort', { n: days })} />
        <Card>
          <DateRange start={start} end={end} onChange={(from, to) => { setStart(from); setEnd(to); }} ongoing={ongoing} maxDate={today} />
          <SwitchRow title={t('timelineCreate.stillTraveling')} value={ongoing} onChange={setOngoing} last />
        </Card>

        <SectionLabel>{t('tripEntry.place')}</SectionLabel>
        <Card>
          <PageRow
            label={t('visaForm.country')}
            value={countryName(country)}
            leading={<Flag code={code} size={18} />}
            onPress={() => {
              Haptics.selectionAsync();
              router.push({ pathname: '/trip/[id]/country', params: { id } });
            }}
          />
          <PageRow
            label={t('cityScreen.city')}
            value={city}
            onPress={() => {
              Haptics.selectionAsync();
              router.push({ pathname: '/trip/[id]/city', params: { id, country } });
            }}
            last
          />
        </Card>
      </FormScrollView>
    </>
  );
}
