import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useRouter, useSegments } from 'expo-router';
import { findLandedTrip, markLanded } from '../lib/tripLanded';

/** After the splash has gone, and after a badge that may be waiting on the Verlauf. */
const SETTLE_MS = 1400;

/**
 * Welcomes a trip back, whichever tab the app opens on. Looks when the app
 * comes to the front and when a tab's first page is shown, never while a
 * trip or another sheet is open.
 */
export function TripLandedGate() {
  const router = useRouter();
  const segments = useSegments() as string[];
  const onTabRoot = segments[0] === '(tabs)' && segments.length === 2;
  const tab = segments[1];
  const [wake, setWake] = useState(0);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setWake((n) => n + 1); });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!onTabRoot) return;
    let left = false;
    const timer = setTimeout(async () => {
      const trip = await findLandedTrip().catch(() => null);
      if (left || !trip || AppState.currentState !== 'active') return;
      markLanded(trip).catch(() => {});
      router.push({ pathname: '/landed/[id]', params: { id: String(trip.id) } });
    }, SETTLE_MS);
    return () => {
      left = true;
      clearTimeout(timer);
    };
  }, [onTabRoot, tab, wake, router]);

  return null;
}
