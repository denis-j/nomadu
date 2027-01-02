import { useState, type ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { PlaceMap } from './activities/PlaceMap';
import { POSTER_HEIGHT, PosterCard } from './PosterCard';
import { LinkCard, StatusChip } from './SheetRows';
import { placeLine, ratingText } from './stayText';
import { Colors } from '../constants/colors';
import { Typography } from '../constants/typography';
import { useTranslation } from '../contexts/LanguageContext';
import { formatMoney, optionNightlyPrice, type AccommodationOption } from '../lib/accommodationModel';
import type { RoutePoint } from '../lib/tripPhase';

function nightlyText(place: AccommodationOption): string | null {
  const nightly = optionNightlyPrice(place);
  return nightly === null ? null : formatMoney(Math.round(nightly), place.currency);
}

/** "52 EUR" as a white tag: on a place's card and as its pin on the map, so the two are found in each other. */
export function PriceTag({ place, unit }: { place: AccommodationOption; unit?: boolean }) {
  const { t } = useTranslation();
  const price = nightlyText(place);
  if (!price) return unit ? null : <View style={styles.tag}><Ionicons name="bed" size={14} color={Colors.text} /></View>;
  return (
    <View style={styles.tag}>
      <Text style={styles.price}>
        {price}
        {unit && <Text style={styles.unit}>{t('stays.perNightUnit')}</Text>}
      </Text>
    </View>
  );
}

/** What there is to see of a place: its photo, else the streets around it. Plain while the photo is on its way. Fills its parent. */
export function StayPicture({ photo, point }: { photo: string | null | undefined; point: RoutePoint | null }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (photo && broken !== photo) {
    return <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} onError={() => setBroken(photo)} />;
  }
  if (point) return <PlaceMap latitude={point.latitude} longitude={point.longitude} style={StyleSheet.absoluteFill} />;
  return <LinearGradient colors={['#D5DDE5', '#A9B7C5']} style={StyleSheet.absoluteFill} />;
}

/**
 * A saved place, the same card as the guides and the album: one chooses by the
 * picture and the price. With nothing to show it is a row: a poster without a
 * picture is an empty box with a shadow in it.
 */
export function StayPoster({ place, photo, city, point, width, chip, onPress }: {
  place: AccommodationOption;
  /** Undefined while it is being looked for. */
  photo: string | null | undefined;
  /** Where the page is already: an address that only names it again is left out. */
  city: string;
  point: RoutePoint | null;
  width: number;
  /** "Favourite", "Cancelled". */
  chip?: Pick<ComponentProps<typeof StatusChip>, 'label' | 'icon' | 'muted'>;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const lead = chip && <StatusChip {...chip} />;
  const price = nightlyText(place);
  const area = place.address?.split(',')[0].trim() === city ? null : place.address;
  const meta = [place.platform, ratingText(place), area].filter(Boolean).join(' · ');
  if (photo === null && !point) {
    return <LinkCard icon="bed-outline" title={place.name} titleLines={2} sub={placeLine(place, t) || place.address || undefined} right={lead} onPress={onPress} />;
  }
  return (
    <PosterCard
      lead={lead}
      corner={<PriceTag place={place} unit />}
      said={[chip?.label, price && `${price}${t('stays.perNightUnit')}`].filter(Boolean).join(', ')}
      title={place.name}
      titleLines={2}
      meta={meta}
      width={width}
      height={POSTER_HEIGHT}
      onPress={onPress}
    >
      <StayPicture photo={photo} point={point} />
    </PosterCard>
  );
}

/** The booked place among the stops of a trip: the same card, told by "Booked" and where it is, no longer by its price. */
export function BookedPoster({ name, photo, where, point, width, onPress }: {
  /** Null while nobody has said which place it is. */
  name: string | null;
  /** Undefined while it is being looked for. */
  photo: string | null | undefined;
  where: string;
  point: RoutePoint | null;
  width: number;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const title = name ?? t('stays.bookedPlace');
  const lead = <StatusChip label={t('stays.booked')} icon="checkmark" />;
  if (photo === null && !point) return <LinkCard icon="bed-outline" title={title} titleLines={2} sub={where} right={lead} onPress={onPress} />;
  return (
    <PosterCard lead={lead} said={t('stays.booked')} title={title} titleLines={2} meta={where} width={width} height={POSTER_HEIGHT} onPress={onPress}>
      <StayPicture photo={photo} point={point} />
    </PosterCard>
  );
}

const styles = StyleSheet.create({
  tag: {
    height: 28,
    minWidth: 28,
    borderRadius: 14,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.white,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 4,
    elevation: 3,
  },
  price: { ...Typography.labelStrong, fontWeight: '700', fontVariant: ['tabular-nums'] },
  unit: { fontWeight: '500', color: Colors.textSecondary },
});
