import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { getJourneyWithLegs, type JourneyDocument, type TripVisaDocument } from '../lib/database';
import type { UserVisa } from '../lib/userVisas';
import {
  hideVisaSuggestion,
  suggestVisasForTrip,
  suggestVisasFromTrips,
  tripSuggestionKey,
  visaSuggestionKey,
} from '../lib/visaFile';
import { useAuth } from './useAuth';
import { useCloudRefresh } from './useCloudRefresh';
import { useHiddenTabs } from './useHiddenTabs';

const NONE: TripVisaDocument[] = [];

/** Visas kept in the tracker whose document this trip could use (lib/visaFile.ts). */
export function useTripVisaSuggestions(journeyId: number, documents: JourneyDocument[], loaded: boolean) {
  const [visas, setVisas] = useState<UserVisa[]>([]);
  const [syncId, setSyncId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!loaded) return;
    try {
      const journey = await getJourneyWithLegs(journeyId);
      setSyncId(journey?.sync_id ?? null);
      setVisas(journey?.sync_id ? await suggestVisasForTrip(journey.sync_id, journey.legs, documents) : []);
    } catch (error) {
      console.error('Failed to look for visas for the trip:', error);
    }
  }, [journeyId, documents, loaded]);

  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));
  useCloudRefresh(refresh);

  const hide = useCallback(async (visa: UserVisa) => {
    setVisas((list) => list.filter((v) => v.id !== visa.id));
    if (syncId) await hideVisaSuggestion(tripSuggestionKey(syncId, visa));
  }, [syncId]);

  return { visas, hide };
}

/**
 * Visa documents on the user's trips (or on one of them) that the tracker
 * does not count yet. None while the Tracking tab is switched off: taking
 * one over happens there.
 */
export function useVisasFromTrips(journeyId?: number) {
  const trackingHidden = useHiddenTabs().includes('stats');
  const uid = useAuth().user?.uid ?? null;
  const [documents, setDocuments] = useState<TripVisaDocument[]>([]);

  const refresh = useCallback(async () => {
    try {
      const found = await suggestVisasFromTrips(uid);
      setDocuments(journeyId === undefined ? found : found.filter((d) => d.journey_id === journeyId));
    } catch (error) {
      console.error('Failed to look for visas on trips:', error);
    }
  }, [uid, journeyId]);

  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));
  useCloudRefresh(refresh);

  const hide = useCallback(async (doc: TripVisaDocument) => {
    setDocuments((list) => list.filter((d) => d.id !== doc.id));
    await hideVisaSuggestion(visaSuggestionKey(doc));
  }, []);

  return { documents: trackingHidden ? NONE : documents, hide };
}
