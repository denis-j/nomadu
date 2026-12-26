import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { EmptyState } from '../../../components/EmptyState';
import { POSTER_GAP } from '../../../components/PosterCard';
import { TripPoster, useAlbumPosterSize, useWidePosterSize } from '../../../components/TripPoster';
import { YearPicker } from '../../../components/YearPicker';
import { useTranslation } from '../../../contexts/LanguageContext';
import { useJourneyMenu } from '../../../hooks/useJourneyMenu';
import { useJourneys } from '../../../hooks/useJourneys';
import type { Journey } from '../../../lib/database';
import { splitJourneys } from '../../../lib/tripPhase';
import type { YearFilter } from '../../../lib/yearFilter';

/** The year on the poster: the one the trip ended in. */
const yearOf = (j: Journey) => Number((j.last_end ?? '').slice(0, 4));

/** Every finished trip as a poster, newest first. */
export default function AlbumScreen() {
  const { t } = useTranslation();
  const { journeys, loading, refresh } = useJourneys();
  const openMenu = useJourneyMenu(refresh);
  const gridSize = useAlbumPosterSize();
  const wideSize = useWidePosterSize();
  const [picked, setPicked] = useState<YearFilter>(null);

  const past = useMemo(() => splitJourneys(journeys).past, [journeys]);
  const years = [...new Set(past.map(yearOf))].sort((a, b) => b - a);
  // The last trip of the picked year may just have been deleted.
  const year = picked !== null && years.includes(picked) ? picked : null;
  const shown = year === null ? past : past.filter((j) => yearOf(j) === year);

  const size = past.length === 1 ? wideSize : gridSize;

  if (loading) return null;
  if (past.length === 0) {
    return (
      <EmptyState
        icons={[{ name: 'map', color: '#A6B4C2' }, { name: 'airplane', color: '#4DC1FF' }, { name: 'images', color: '#A6B4C2' }]}
        title={t('album.emptyTitle')}
        subtitle={t('album.emptySub')}
      />
    );
  }
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
      {years.length > 1 && <YearPicker years={years} value={year} onChange={setPicked} />}
      <View style={styles.grid}>
        {shown.map((j) => <TripPoster key={j.id} journey={j} {...size} onLongPress={openMenu} />)}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 100, gap: 16 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: POSTER_GAP },
});
