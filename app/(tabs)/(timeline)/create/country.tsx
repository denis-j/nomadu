import { useState } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { CountryPicker } from '../../../../components/CountryPicker';
import { useTranslation } from '../../../../contexts/LanguageContext';

type Params = { start?: string; end?: string };

export default function CreateCountryScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<Params>();
  const [query, setQuery] = useState('');

  const pickCountry = (name: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({
      pathname: './city',
      params: {
        country: name,
        ...(params.start && { start: params.start }),
        ...(params.end && { end: params.end }),
      },
    });
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: t('nav.chooseCountry'),
          headerSearchBarOptions: {
            placeholder: t('common.searchCountries'),
            onChangeText: (e: any) => setQuery(e.nativeEvent.text),
          },
        }}
      />
      <CountryPicker query={query} onSelect={pickCountry} />
    </>
  );
}
