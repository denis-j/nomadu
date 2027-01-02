import { useLocalSearchParams, useRouter } from 'expo-router';
import { CityPicker } from '../../../../components/CityPicker';
import { useDiscardGuard } from '../../../../hooks/useDiscardGuard';

type Params = { country: string; start?: string; end?: string };

export default function CreateCityScreen() {
  const router = useRouter();
  const { country, start, end } = useLocalSearchParams<Params>();
  useDiscardGuard(false);

  return (
    <CityPicker
      country={country}
      onSelect={(city) => router.push({ pathname: './dates', params: { country, city, ...(start && { start }), ...(end && { end }) } })}
    />
  );
}
