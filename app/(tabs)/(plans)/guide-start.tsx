import { useState } from 'react';
import { Stack, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { DateRange } from '../../../components/DateRange';
import { FormHead } from '../../../components/FormHead';
import { FormScrollView } from '../../../components/FormScrollView';
import { HeaderAction } from '../../../components/HeaderAction';
import { Card, Hint, visaFormStyles } from '../../../components/visaForm';
import { guideById, guideDays } from '../../../constants/guides';
import { parseDate } from '../../../lib/database';
import { addDays, toYmd } from '../../../lib/days';
import { createTripFromGuide } from '../../../lib/guides';
import { useTranslation } from '../../../contexts/LanguageContext';
import { useChanged, useDiscardGuard } from '../../../hooks/useDiscardGuard';

/**
 * When does it start? The one thing a guide cannot know.
 *
 * The route's stops keep their spacing; picking the first day shifts the
 * whole thing, so the calendar shows what the trip would cover before it
 * is created.
 */
export default function GuideStartScreen() {
  const { t, countryName } = useTranslation();
  const router = useRouter();
  const navigation = useNavigation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const guide = guideById(id);

  const today = toYmd(new Date());
  const [start, setStart] = useState(addDays(today, 1));
  const [busy, setBusy] = useState(false);
  useDiscardGuard(useChanged([start]), { saving: busy });

  const days = guide ? guideDays(guide) : 0;

  const create = async () => {
    if (!guide || busy) return;
    setBusy(true);
    try {
      const journeyId = await createTripFromGuide(guide, parseDate(start));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      // Swiped away while saving, it would take the place of the page below.
      if (navigation.isFocused()) router.replace(`/(tabs)/(plans)/${journeyId}` as any);
    } catch (err) {
      console.error('Failed to create trip from guide:', err);
      setBusy(false);
    }
  };

  if (!guide) return <Stack.Screen options={{ title: t('nav.startDate') }} />;

  return (
    <>
      <Stack.Screen
        options={{
          title: t('nav.startDate'),
          headerRight: () => <HeaderAction onPress={create} label={t('plans.createTrip')} disabled={busy} />,
        }}
      />
      <FormScrollView contentContainerStyle={visaFormStyles.content}>
        <FormHead
          code={guide.countryCode}
          title={countryName(guide.country)}
          sub={guide.legs.map((l) => l.city).join(', ')}
          pill={t('comp.daysShort', { n: days })}
        />
        <Card>
          <DateRange start={start} end={addDays(start, Math.max(days - 1, 0))} onChange={setStart} asks fixedLength minDate={today} last />
        </Card>
        <Hint>{t('comp.guideKeepsOrder')}</Hint>
      </FormScrollView>
    </>
  );
}
