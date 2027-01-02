import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useJourneyAccommodations } from './useAccommodations';
import { useCloudRefresh } from './useCloudRefresh';
import { useJourneyDocuments } from './useJourneyDocuments';
import { avatarPeople, type AvatarPerson } from '../components/TravellerAvatars';
import { getMeta, setMeta, type JourneyLeg } from '../lib/database';
import { getExpensesForJourney, type LocalExpense } from '../lib/expenses';
import { sortExpenses } from '../lib/expenseModel';
import { paidStays, type PaidStay } from '../lib/paidStays';
import { travellerName } from '../lib/i18n/translate';

type JourneyPeople = ReturnType<typeof useJourneyDocuments>;

/** The account's own row: the one with its uid; on an own trip the "You" row before it carried one. */
export function myTravellerId(travellers: JourneyPeople['travellers'], uid: JourneyPeople['uid'], owner: JourneyPeople['owner']): string | null {
  const mine = travellers.find((t) => !!uid && t.uid === uid) ?? (owner ? null : travellers.find((t) => t.name === 'You' && !t.uid));
  return mine?.sync_id ?? null;
}

/**
 * The travellers of a journey as expenses name them: by their sync id,
 * with the face and the label the rest of the app draws for them, and
 * which of them is this account. "You" is made sure to exist, so the
 * owner can be the one who paid before the wallet was ever opened.
 */
export function useTravellerPeople(journeyId: number) {
  const { travellers, documents, owner, uid, loaded, refresh } = useJourneyDocuments(journeyId, { ensureSelf: true });
  const people = useMemo(() => {
    const byLocalId = new Map(travellers.map((t) => [String(t.id), t]));
    const map = new Map<string, AvatarPerson>();
    for (const p of avatarPeople(travellers, uid, owner)) {
      const t = byLocalId.get(p.key);
      if (t?.sync_id) map.set(t.sync_id, p);
    }
    return map;
  }, [travellers, uid, owner]);
  const meId = useMemo(() => myTravellerId(travellers, uid, owner), [travellers, uid, owner]);
  const travellerIds = useMemo(() => travellers.map((t) => t.sync_id).filter((id): id is string => !!id), [travellers]);
  // Names as shown: "You" stays the stored label in `people` and becomes "Du" here.
  const nameOf = useCallback((id: string | null) => travellerName(id ? people.get(id)?.label ?? 'Someone' : 'Someone'), [people]);
  return { travellers, documents, owner, uid, loaded, refresh, people, meId, travellerIds, nameOf };
}

/**
 * What each journey's expenses looked like the last time they were read,
 * so the entry card on the trip and the page open on the right numbers in
 * their first frame (same as useJourneyActivities).
 */
const lastRead = new Map<string, LocalExpense[]>();

/** For when the journeys these ids point to are gone (another account signed in). */
export function forgetExpenses(): void {
  lastRead.clear();
}

/**
 * The expenses of one journey (its sync id), newest day first, refreshed
 * on focus and when the cloud wrote something (an agent, a friend).
 */
export function useJourneyExpenses(journeySyncId: string | null | undefined) {
  const key = journeySyncId ?? '';
  const [expenses, setExpenses] = useState<LocalExpense[]>(() => lastRead.get(key) ?? []);
  // Which one has been read: without an id, while the trip itself is still being read, nothing is known of it yet.
  const [readKey, setReadKey] = useState(() => (lastRead.has(key) ? key : null));
  const loaded = readKey === key;

  const refresh = useCallback(async () => {
    if (!journeySyncId) {
      setReadKey('');
      return;
    }
    try {
      const next = sortExpenses(await getExpensesForJourney(journeySyncId));
      lastRead.set(journeySyncId, next);
      setExpenses((prev) => (same(prev, next) ? prev : next));
    } catch (error) {
      console.error('Failed to load expenses:', error);
    } finally {
      setReadKey(journeySyncId);
    }
  }, [journeySyncId]);

  useCloudRefresh(refresh);
  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));

  return { expenses, loaded, refresh, setExpenses };
}

/** The ones waved away, next to the data they are about (like the visas in lib/visaFile.ts), so they go with it when the account changes. */
const HIDDEN_KEY = 'stay_expenses_hidden';

async function hiddenStays(): Promise<string[]> {
  try {
    const list = JSON.parse((await getMeta(HIDDEN_KEY)) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * The paid places that could become an expense (lib/paidStays.ts), and
 * waving one away. `ready` is false until it is known which there are, so
 * the page does not jump when an offer turns up.
 */
export function useStayOffers(journeyId: number, legs: JourneyLeg[], expenses: LocalExpense[]) {
  const { plans, loaded } = useJourneyAccommodations(journeyId);
  const [hidden, setHidden] = useState<string[] | null>(null);
  useEffect(() => {
    hiddenStays().then(setHidden);
  }, []);

  const offers = useMemo(() => (hidden ? paidStays(legs, plans, expenses, hidden) : []), [legs, plans, expenses, hidden]);

  const hide = useCallback(async (offer: PaidStay) => {
    setHidden((list) => [...(list ?? []), offer.key]);
    const stored = await hiddenStays();
    if (!stored.includes(offer.key)) await setMeta(HIDDEN_KEY, JSON.stringify([...stored, offer.key]));
  }, []);

  return { offers, ready: loaded && hidden !== null, hide };
}

function same(a: LocalExpense[], b: LocalExpense[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((x, i) => x.id === b[i].id && x.updated_at === b[i].updated_at);
}
