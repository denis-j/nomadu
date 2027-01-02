import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { getJourneyBySyncId, getJourneyWithLegs, type JourneyWithLegs } from '../lib/database';
import { useCloudRefresh } from './useCloudRefresh';

async function readTrip(key: number | string): Promise<JourneyWithLegs | null> {
  if (typeof key === 'number') return getJourneyWithLegs(key);
  const journey = await getJourneyBySyncId(key);
  return journey && getJourneyWithLegs(journey.id);
}

/**
 * The trip a page or sheet belongs to, by its local or its sync id, kept
 * current while the page is open: undefined until it is read, null when it is
 * gone. `readOnly` is a friend's trip we may only look at. The friend can give
 * and take that right at any moment, so what the page was opened with
 * (`given`) counts only until the trip is read.
 */
export function useTrip(key: number | string | undefined, given?: string) {
  const [journey, setJourney] = useState<JourneyWithLegs | null | undefined>(undefined);
  const refresh = useCallback(() => {
    if (!key) return;
    readTrip(key).then((next) => setJourney((prev) => (prev && next && JSON.stringify(prev) === JSON.stringify(next) ? prev : next)), () => {});
  }, [key]);
  useCloudRefresh(refresh);
  useFocusEffect(refresh);
  const legs = useMemo(() => journey?.legs ?? [], [journey]);
  const readOnly = journey ? !!journey.shared_owner_uid && journey.shared_can_edit !== 1 : journey === null || given === '1';
  return { journey, legs, readOnly };
}
