import { useLocalSearchParams, useRouter } from 'expo-router';
import { CityPicker } from '../../../components/CityPicker';

/** Back to the form with the new place; what was changed there so far stays. */
export default function TripCityScreen() {
  const router = useRouter();
  const { id, country } = useLocalSearchParams<{ id: string; country: string }>();
  return (
    <CityPicker
      country={country}
      onSelect={(city) => router.dismissTo({ pathname: '/trip/[id]/edit', params: { id, country, city } })}
    />
  );
}
