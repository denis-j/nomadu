import { useState } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { DateRange } from '../../../../components/DateRange';
import { FormHead } from '../../../../components/FormHead';
import { FormScrollView } from '../../../../components/FormScrollView';
import { HeaderAction } from '../../../../components/HeaderAction';
import { Card, Hint, visaFormStyles } from '../../../../components/visaForm';
import { useTranslation } from '../../../../contexts/LanguageContext';
import { useChanged, useDiscardGuard } from '../../../../hooks/useDiscardGuard';
import { parseDate } from '../../../../lib/database';
import { addDays, countDays, toYmd } from '../../../../lib/days';
import { getCountryCode } from '../../../../utils/geography';

type Params = {
  journeyId: string;
  country: string;
  city: string;
  legId?: string;
  start?: string;
  end?: string;
  transport?: string;
  notes?: string;
  /** '1' when the start is fixed by the previous stop and only the length is chosen. */
  lockStart?: string;
};

export default function AddStopDatesScreen() {
  const { t, countryName } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<Params>();
  const { country, city } = params;
  const isEditing = !!params.legId;

  // Stops chain: every stop after the first starts the day after the
  // previous one ends, so here only the last day is up for choosing.
  const lockStart = params.lockStart === '1';

  const [start, setStart] = useState(params.start ?? toYmd(new Date()));
  const [end, setEnd] = useState(params.end ?? addDays(params.start ?? toYmd(new Date()), 7));
  useDiscardGuard(useChanged([start, end]));

  const handleNext = () => {
    router.push({
      pathname: './details',
      params: {
        journeyId: params.journeyId,
        country: params.country,
        city: params.city,
        start,
        end,
        ...(params.legId && { legId: params.legId }),
        ...(params.transport && { transport: params.transport }),
        ...(params.notes && { notes: params.notes }),
      },
    });
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: isEditing ? t('timelineCreate.editDates') : t('addStop.dates'),
          headerRight: () => <HeaderAction onPress={handleNext} label={t('addStop.next')} next />,
        }}
      />
      <FormScrollView contentContainerStyle={visaFormStyles.content}>
        <FormHead
          code={getCountryCode(country)}
          title={city}
          sub={countryName(country)}
          pill={t('comp.daysShort', { n: countDays(parseDate(start), parseDate(end)) })}
        />
        <Card>
          <DateRange start={start} end={end} onChange={(from, to) => { setStart(from); setEnd(to); }} asks={!isEditing} lockStart={lockStart} last />
        </Card>
        {lockStart && <Hint>{t('plans.startFollows')}</Hint>}
      </FormScrollView>
    </>
  );
}
