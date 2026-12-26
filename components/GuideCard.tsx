import { Image, StyleSheet } from 'react-native';
import { PosterCard } from './PosterCard';
import { guideDays, type DestinationGuide } from '../constants/guides';
import { useTranslation } from '../contexts/LanguageContext';

/**
 * A destination guide as a poster in the row under the trips: the place,
 * its flag, and how long the route runs. What it is like to arrive there
 * is the guide's job, one tap away; a card that tries to say it too ends
 * up a wall of text on a photo.
 */
export function GuideCard({ guide, onPress }: { guide: DestinationGuide; onPress: () => void }) {
  const { t, countryName } = useTranslation();
  const stops = guide.legs.length;
  return (
    <PosterCard
      countries={[guide.countryCode]}
      title={countryName(guide.country)}
      meta={`${stops} ${stops === 1 ? t('plans.stopSingular') : t('plans.stopPlural')} · ${guideDays(guide)} ${t('plans.days')}`}
      onPress={onPress}
    >
      <Image source={{ uri: guide.image }} style={StyleSheet.absoluteFill} resizeMode="cover" />
    </PosterCard>
  );
}
