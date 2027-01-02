import AsyncStorage from '@react-native-async-storage/async-storage';
import { Share } from 'react-native';
import { doc, getDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { auth, db, functions } from './firebase';
import { deleteJourneyTraveller, ensureSelfTraveller, setJourneyShareCode, updateJourneyShareCodeBySyncId, type Journey, type JourneyTraveller } from './database';
import { pushJourneysToCloud } from './sync';
import { localChanged } from './syncTrigger';

/**
 * Inviting friends to a trip, the app's side of functions/src/share.ts.
 *
 * One person plans, the others come along: the owner makes a link, a friend
 * opens it, and from then on the trip is on the friend's phone too, live.
 * Read-only, unless the owner lets that friend plan along afterwards. The
 * heavy lifting (the code, the mirror, who is a member, who may edit) is
 * the server's; here is only what the screens need.
 */

export const SHARE_BASE = 'https://us-central1-nomady-dcff6.cloudfunctions.net/sharePage';
const PENDING_INVITE_KEY = '@pending_invite';

/** What the sharing calls need of a trip: its local id, its cloud id, its name. */
export type ShareableJourney = Pick<Journey, 'id' | 'sync_id' | 'title'>;

export interface InvitePreview {
  journey_id: string;
  title: string;
  owner_name: string;
  /** The seed for the owner's face (lib/avatarSeed.ts), not their account id. */
  owner_avatar: string;
  start_date: string | null;
  end_date: string | null;
  stops: { city: string; country_code: string; start_date: string; end_date: string }[];
  members: number;
  is_owner: boolean;
  is_member: boolean;
}

const call = <I, O>(name: string) => httpsCallable<I, O>(functions, name);

/** The name friends see: the account's, or nothing, and the caller asks. */
export function myName(): string {
  return auth.currentUser?.displayName?.trim() ?? '';
}

/** Owner: get (or make) the invite link for a trip and remember its code. */
export async function shareJourney(journey: ShareableJourney): Promise<{ code: string; url: string }> {
  if (!journey.sync_id) throw new Error('This trip has not synced yet.');
  // The friends split costs with everyone on the trip, and its owner was not
  // on it before they had opened the documents or the expenses themselves.
  if (auth.currentUser) await ensureSelfTraveller(journey.id, auth.currentUser.uid);
  // The server shares what is in the cloud, and a trip made a moment ago is
  // not there yet: the push after an edit waits a little.
  if (auth.currentUser) await pushJourneysToCloud(auth.currentUser.uid);
  const res = await call<{ journeyId: string; name?: string }, { code: string; url: string }>('shareJourney')({
    journeyId: journey.sync_id,
    ...(myName() && { name: myName() }),
  });
  await setJourneyShareCode(journey.id, res.data.code);
  // The mirror the server made has the stops; the next push adds the plans.
  localChanged();
  return res.data;
}

/** The link a trip already has. The code is kept current by the live sync. */
export const inviteUrl = (code: string): string => `${SHARE_BASE}/${code}`;

let warmedAt = 0;
/**
 * Wake the server before the invite button is pressed: after a pause it needs
 * a few seconds to start, and the first invite waited for that. The call
 * names no trip, so the server turns it down and nothing is shared.
 */
export function warmUpInvite(): void {
  if (Date.now() - warmedAt < 5 * 60_000) return;
  warmedAt = Date.now();
  call<Record<string, never>, unknown>('shareJourney')({}).catch(() => {});
}

export async function previewInvite(code: string): Promise<InvitePreview> {
  return (await call<{ code: string }, InvitePreview>('previewInvite')({ code })).data;
}

export async function joinJourney(code: string, name: string): Promise<{ journey_id: string; title: string; owner_name: string }> {
  return (await call<{ code: string; name: string }, { journey_id: string; title: string; owner_name: string }>('joinJourney')({ code, name })).data;
}

/**
 * Owner: a friend off the trip. The old link dies with it, a new one is made.
 * After sharing was stopped the friends are still travellers of the trip, but
 * no longer members: then there is nothing left to do on the server.
 */
async function removeMember(journeySyncId: string, memberUid: string): Promise<void> {
  const res = await call<{ journeyId: string; memberUid: string }, { ok: boolean; code?: string }>('removeJourneyMember')({ journeyId: journeySyncId, memberUid })
    .catch((err: { code?: string }) => {
      if (err?.code === 'functions/not-found') return null;
      throw err;
    });
  if (!res) return;
  // The old invite code died with the removal; the one shown here must be the new one.
  if (res.data.code) await updateJourneyShareCodeBySyncId(journeySyncId, res.data.code);
}

/** Owner: a person off the trip. Somebody with an account loses access first; only off this phone's list, they were back with the next sync. */
export async function removeFromTrip(journeySyncId: string | null | undefined, person: JourneyTraveller, uid: string | null): Promise<void> {
  if (journeySyncId && person.uid && person.uid !== uid) await removeMember(journeySyncId, person.uid);
  await deleteJourneyTraveller(person.id);
}

/** Owner: which members may plan along, as the shared trip says now. */
export async function getMemberEditors(journeySyncId: string): Promise<Set<string>> {
  const snap = await getDoc(doc(db, 'shared_journeys', journeySyncId));
  const members = (snap.exists() ? snap.get('members') : null) ?? {};
  return new Set(Object.entries(members as Record<string, { can_edit?: boolean }>).filter(([, m]) => m?.can_edit === true).map(([uid]) => uid));
}

/** Owner: let a member plan along (stops, dates, where to stay), or stop them. */
export async function setMemberCanEdit(journeySyncId: string, memberUid: string, canEdit: boolean): Promise<void> {
  await call<{ journeyId: string; memberUid: string; canEdit: boolean }, { ok: boolean }>('setJourneyMemberCanEdit')({ journeyId: journeySyncId, memberUid, canEdit });
}

export async function leaveJourney(journeySyncId: string): Promise<void> {
  await call<{ journeyId: string }, { ok: boolean }>('leaveJourney')({ journeyId: journeySyncId });
}

export async function unshareJourney(journey: ShareableJourney): Promise<void> {
  if (!journey.sync_id) return;
  await call<{ journeyId: string }, { ok: boolean }>('unshareJourney')({ journeyId: journey.sync_id });
  await setJourneyShareCode(journey.id, null);
}

/** The link, and only the link, in the system share sheet; the page it opens says the rest. */
export async function presentInvite(_journey: ShareableJourney, url: string): Promise<void> {
  await Share.share({ url });
}

/** An invite opened before signing in is kept until the tabs are up. */
export async function setPendingInvite(code: string | null): Promise<void> {
  if (code) await AsyncStorage.setItem(PENDING_INVITE_KEY, code);
  else await AsyncStorage.removeItem(PENDING_INVITE_KEY);
}

export async function consumePendingInvite(): Promise<string | null> {
  const code = await AsyncStorage.getItem(PENDING_INVITE_KEY);
  if (code) await AsyncStorage.removeItem(PENDING_INVITE_KEY);
  return code;
}
