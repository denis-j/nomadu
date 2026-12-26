import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useRouter, useSegments } from 'expo-router';
import { TripLandedOverlay } from './TripLandedOverlay';
import type { Journey } from '../lib/database';
import { findLandedTrip, markLanded } from '../lib/tripLanded';

/** After the splash has gone, and after a badge that may be waiting on the Verlauf. */
const SETTLE_MS = 1400;

/**
 * Welcomes a trip back, whichever tab the app opens on. Looks when the app
 * comes to the front and when a tab's first page is shown, never while a
 * trip or a sheet is open: a modal over a sheet does not present.
 */
export function TripLandedGate() {
  const router = useRouter();
  const segments = useSegments() as string[];
  const onTabRoot = segments[0] === '(tabs)' && segments.length === 2;
  const tab = segments[1];
  const [landed, setLanded] = useState<Journey | null>(null);
  const [wake, setWake] = useState(0);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setWake((n) => n + 1); });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!onTabRoot || landed) return;
    let left = false;
    const timer = setTimeout(async () => {
      const trip = await findLandedTrip().catch(() => null);
      if (left || !trip || AppState.currentState !== 'active') return;
      markLanded(trip).catch(() => {});
      setLanded(trip);
    }, SETTLE_MS);
    return () => {
      left = true;
      clearTimeout(timer);
    };
  }, [onTabRoot, tab, wake, landed]);

  const close = useCallback(() => setLanded(null), []);
  const openAlbum = useCallback(() => {
    setLanded(null);
    // The Plan tab first, so the album has a page to go back to.
    router.navigate('/(tabs)/(plans)');
    setTimeout(() => router.push('/(tabs)/(plans)/album'), 350);
  }, [router]);

  if (!landed) return null;
  return <TripLandedOverlay journey={landed} onClose={close} onAlbum={openAlbum} />;
}
