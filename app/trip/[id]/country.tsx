import { useState } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { CountryPicker } from '../../../components/CountryPicker';
import { useTranslation } from '../../../contexts/LanguageContext';

/** Another country needs another city, so this leads on to the cities. */
export default function TripCountryScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [query, setQuery] = useState('');

  return (
    <>
      <Stack.Screen
        options={{
          title: t('nav.chooseCountry'),
          headerSearchBarOptions: {
            placeholder: t('common.searchCountries'),
            onChangeText: (e) => setQuery(e.nativeEvent.text),
          },
        }}
      />
      <CountryPicker
        query={query}
        onSelect={(country) => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          router.push({ pathname: '/trip/[id]/city', params: { id, country } });
        }}
      />
    </>
  );
}
