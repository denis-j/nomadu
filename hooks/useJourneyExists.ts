import { useCallback, useEffect, useRef, useState } from 'react';
import { getJourneyWithLegs } from '../lib/database';
import { useCloudRefresh } from './useCloudRefresh';

/**
 * False once it is known that there is no such trip, true or null otherwise.
 *
 * For screens that are reached by link with a trip id: the id may be made up
 * or belong to a trip deleted meanwhile, and the screen then showed an empty,
 * working trip or wallet that saved into nothing. Screens keep rendering at
 * once while this looks it up, so a real trip shows no extra loading state.
 */
export function useJourneyExists(journeyId: number): boolean | null {
  const valid = Number.isFinite(journeyId) && journeyId > 0;
  const [exists, setExists] = useState<boolean | null>(valid ? null : false);
  const shown = useRef(journeyId);
  const look = useCallback(() => {
    shown.current = journeyId;
    if (!valid) {
      setExists(false);
      return;
    }
    getJourneyWithLegs(journeyId).then(
      (j) => { if (shown.current === journeyId) setExists(!!j && !j.deleted); },
      () => { if (shown.current === journeyId) setExists((known) => known ?? false); },
    );
  }, [journeyId, valid]);
  useEffect(look, [look]);
  // A friend stopped sharing it, or took us off it, while it is open here.
  useCloudRefresh(look);
  return exists;
}
