import { useLocalSearchParams, useRouter } from 'expo-router';
import { CityPicker } from '../../../../components/CityPicker';
import { useDiscardGuard } from '../../../../hooks/useDiscardGuard';

type Params = {
  journeyId: string;
  country: string;
  legId?: string;
  city?: string;
  start?: string;
  end?: string;
  transport?: string;
  notes?: string;
  /** '1' when the start is fixed by the previous stop and only the length is chosen. */
  lockStart?: string;
};

export default function AddStopCityScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<Params>();
  const { country } = params;
  useDiscardGuard(false);

  const pickCity = (city: string) => {
    router.push({
      pathname: './dates',
      params: {
        journeyId: params.journeyId,
        country,
        city,
        ...(params.legId && { legId: params.legId }),
        ...(params.start && { start: params.start }),
        ...(params.end && { end: params.end }),
        ...(params.lockStart && { lockStart: params.lockStart }),
        ...(params.transport && { transport: params.transport }),
        ...(params.notes && { notes: params.notes }),
      },
    });
  };

  return <CityPicker country={country} onSelect={pickCity} />;
}
