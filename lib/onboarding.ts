import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, getDoc, getDocFromServer, setDoc, type DocumentData } from 'firebase/firestore';
import { updateProfile, type User } from 'firebase/auth';
import { auth, db } from './firebase';
import { timelineChanged } from './syncTrigger';
import {
  PROFILE_AVATAR_KEY,
  PROFILE_CHANGED_HERE_KEY,
  PROFILE_CHANGED_KEY,
  PROFILE_NAME_KEY,
  PROFILE_PARTS,
  getProfile,
  markProfileChanged,
  profileChangedAt,
  profileChangedHere,
  resetProfileCache,
  storeProfile,
  type ProfilePart,
} from './profile';

/**
 * Reverse funnel placeholder UID used while the user is going through the
 * onboarding flow without a Firebase account. Once they sign up at the end,
 * `migrateLocalOnboardingData` copies every `*_pending` key onto their real
 * UID so we never lose what they entered.
 */
export const LOCAL_ONBOARDING_UID = 'pending';

const ONBOARDING_COMPLETE_KEY = (uid: string) => `@onboarding_complete_${uid}`;
const CITIZENSHIP_KEY = (uid: string) => `@citizenship_${uid}`;
const FIXED_RESIDENCE_KEY = (uid: string) => `@fixed_residence_${uid}`;
const ONBOARDING_GOAL_KEY = (uid: string) => `@onboarding_goal_${uid}`;

/** AsyncStorage key suffixes that the onboarding flow writes under a UID. */
const ONBOARDING_KEY_BUILDERS: readonly ((uid: string) => string)[] = [
  ONBOARDING_COMPLETE_KEY,
  CITIZENSHIP_KEY,
  FIXED_RESIDENCE_KEY,
  ONBOARDING_GOAL_KEY,
  PROFILE_NAME_KEY,
  PROFILE_AVATAR_KEY,
  ...PROFILE_PARTS.flatMap((part) => [PROFILE_CHANGED_KEY, PROFILE_CHANGED_HERE_KEY].map((key) => (uid: string) => key(part, uid))),
];

export type OnboardingGoal = 'tax' | 'visa' | 'history';

export async function isOnboardingComplete(uid: string): Promise<boolean> {
  const value = await AsyncStorage.getItem(ONBOARDING_COMPLETE_KEY(uid));
  return value === 'true';
}

export async function completeOnboarding(uid: string): Promise<void> {
  await AsyncStorage.setItem(ONBOARDING_COMPLETE_KEY(uid), 'true');
}

export async function getCitizenship(
  uid: string
): Promise<{ country: string; countryCode: string } | null> {
  const value = await AsyncStorage.getItem(CITIZENSHIP_KEY(uid));
  if (!value) return null;
  return JSON.parse(value);
}

export async function setCitizenship(
  uid: string,
  country: string,
  countryCode: string
): Promise<void> {
  await AsyncStorage.setItem(
    CITIZENSHIP_KEY(uid),
    JSON.stringify({ country, countryCode })
  );
  await markProfileChanged('citizenship', uid);
  // Not sent, without a connection: the next full sync has it, and is asked for.
  pushProfileToCloud(uid).catch(timelineChanged);
}

export async function getHasFixedResidence(uid: string): Promise<boolean | null> {
  const value = await AsyncStorage.getItem(FIXED_RESIDENCE_KEY(uid));
  if (value === null) return null;
  return value === 'true';
}

export async function setHasFixedResidence(
  uid: string,
  hasFixedResidence: boolean,
): Promise<void> {
  await AsyncStorage.setItem(FIXED_RESIDENCE_KEY(uid), String(hasFixedResidence));
  await markProfileChanged('residence', uid);
  // Not sent, without a connection: the next full sync has it, and is asked for.
  pushProfileToCloud(uid).catch(timelineChanged);
}

export async function setOnboardingGoal(
  uid: string,
  goal: OnboardingGoal,
): Promise<void> {
  await AsyncStorage.setItem(ONBOARDING_GOAL_KEY(uid), goal);
}

/**
 * Move every onboarding key written under the LOCAL_ONBOARDING_UID placeholder
 * onto the real UID returned by Firebase. Called once the user successfully
 * signs up at the end of the onboarding flow.
 *
 * Skipped if the real UID already has its own onboarding_complete flag,
 * meaning we're dealing with a returning user signing back in. In that case
 * the local data is discarded so we don't overwrite their existing answers.
 */
export async function migrateLocalOnboardingData(realUid: string): Promise<void> {
  if (realUid === LOCAL_ONBOARDING_UID) return;

  const alreadyComplete = await isOnboardingComplete(realUid);
  if (alreadyComplete) {
    await clearLocalOnboardingData();
    return;
  }

  for (const buildKey of ONBOARDING_KEY_BUILDERS) {
    const fromKey = buildKey(LOCAL_ONBOARDING_UID);
    const toKey = buildKey(realUid);
    const value = await AsyncStorage.getItem(fromKey);
    if (value !== null) {
      await AsyncStorage.setItem(toKey, value);
      await AsyncStorage.removeItem(fromKey);
    }
  }
  // The cached profile was the placeholder's; the real uid reads it fresh.
  resetProfileCache();
}

/** Wipe all `*_pending` onboarding keys. Safe to call at any time. */
export async function clearLocalOnboardingData(): Promise<void> {
  const keysToClear = ONBOARDING_KEY_BUILDERS.map((b) => b(LOCAL_ONBOARDING_UID));
  await AsyncStorage.multiRemove(keysToClear);
}

/** When the account's copy of this part was changed: null in documents from before that was kept. */
function cloudChangedAt(data: DocumentData, part: ProfilePart): string | null {
  const at = data.profile_changed_at?.[part];
  return typeof at === 'string' ? at : null;
}

/**
 * Mirror the profile into the user document. Citizenship and residence live
 * in AsyncStorage on the phone; the visa and tax arithmetic needs them, and
 * so does the server when an agent asks for those numbers. Best effort and
 * idempotent; the sync calls it on every run.
 *
 * Only what was changed last on this phone: every phone of an account that
 * was merely opened used to put its own old passport back. Values without a
 * moment, from before one was kept, only fill what the account does not have.
 */
export async function pushProfileToCloud(uid: string): Promise<void> {
  const ref = doc(db, 'users', uid);
  const cloud = (await getDocFromServer(ref)).data() ?? {};
  const [citizenship, hasFixedResidence, profile, ...changed] = await Promise.all([
    getCitizenship(uid),
    getHasFixedResidence(uid),
    getProfile(uid),
    ...PROFILE_PARTS.map(async (part) => ({ here: await profileChangedAt(part, uid), byMe: await profileChangedHere(part, uid) })),
  ]);
  if (!citizenship && hasFixedResidence === null && !profile.name && !profile.avatar) return;

  const data: DocumentData = {};
  const changedAt: Partial<Record<ProfilePart, string>> = {};
  const mine: Record<ProfilePart, DocumentData> = {
    citizenship: { ...(citizenship && { citizenship }) },
    residence: { ...(hasFixedResidence !== null && { hasFixedResidence }) },
    person: { ...(profile.name && { displayName: profile.name }), ...(profile.avatar && { avatar: profile.avatar }) },
  };
  PROFILE_PARTS.forEach((part, i) => {
    const { here, byMe } = changed[i];
    const there = cloudChangedAt(cloud, part);
    // The same moment is the same change: sent again when an app version
    // without moments has written over it. Only by the phone it was made on,
    // or two phones with different values would put theirs back in turn.
    const wins = here !== null && (there === null || here > there || (here === there && byMe));
    for (const [key, value] of Object.entries(mine[part])) {
      if (wins ? JSON.stringify(sorted(cloud[key])) !== JSON.stringify(sorted(value)) : (cloud[key] ?? null) === null) data[key] = value;
    }
    if (wins && here !== there) changedAt[part] = here;
  });
  if (Object.keys(changedAt).length > 0) data.profile_changed_at = changedAt;
  // So the agent API counts days up to the user's today, not the
  // server's: in UTC+7 before 07:00 the server is still on yesterday.
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (cloud.timezone !== timezone) data.timezone = timezone;

  // The account's display name is what an invite shows and what a friend's
  // trip calls this person; it comes from the name picked in onboarding.
  const name = data.displayName ?? cloud.displayName;
  if (name && name === profile.name && auth.currentUser?.uid === uid && auth.currentUser.displayName !== name) {
    await updateProfile(auth.currentUser, { displayName: name }).catch(() => {});
  }
  if (Object.keys(data).length > 0) await setDoc(ref, data, { merge: true });
}

/** Firestore returns the fields of a map in its own order. */
function sorted(value: unknown): unknown {
  return value && typeof value === 'object' ? Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)) : value;
}

/** A first sign-in this close to the account's creation is the sign-up itself. */
const NEW_ACCOUNT_WINDOW_MS = 60 * 1000;

/**
 * Whether this account was only just made, the one case that onboarding is
 * for. Anyone who signs in to an account they already had goes to the app,
 * whatever this phone or the cloud knows about their answers; what is missing
 * can be set in Settings. Without usable dates it counts as existing.
 */
export function isNewAccount(user: User): boolean {
  const created = Date.parse(user.metadata.creationTime ?? '');
  const lastSignIn = Date.parse(user.metadata.lastSignInTime ?? '');
  return lastSignIn - created < NEW_ACCOUNT_WINDOW_MS;
}

/** How long a sign-in waits for the account's answers before asking again. */
const RESTORE_TIMEOUT_MS = 5000;

async function readOnboardingFromCloud(uid: string): Promise<boolean> {
  const data = (await getDoc(doc(db, 'users', uid))).data();
  if (!data || !citizenshipOf(data)) return false;
  await takeProfile(uid, data);
  await completeOnboarding(uid);
  return true;
}

/**
 * Onboarding answers from the account, for a phone that has none: a new
 * device, or a reinstall (the session survives one in the keychain, this
 * storage does not). The flag is local, so an account that was long set up
 * was sent to the welcome screen, where "Sign in" only led back to welcome.
 * Returns whether the account had finished it; no answer in time counts as
 * no, and the next launch asks again.
 */
export async function restoreOnboardingFromCloud(uid: string): Promise<boolean> {
  return Promise.race([
    readOnboardingFromCloud(uid).catch(() => false),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), RESTORE_TIMEOUT_MS)),
  ]);
}

function citizenshipOf(data: DocumentData): { country: string; countryCode: string } | null {
  const { country, countryCode } = data.citizenship ?? {};
  return typeof country === 'string' && typeof countryCode === 'string' ? { country, countryCode } : null;
}

/**
 * Store what the account has: each part when it was changed later there, or
 * when this phone has nothing. The same moment counts as theirs unless the
 * change was made here, see pushProfileToCloud.
 */
async function takeProfile(uid: string, data: DocumentData): Promise<void> {
  const newer = async (part: ProfilePart) => {
    const there = cloudChangedAt(data, part);
    const here = await profileChangedAt(part, uid);
    if (there === null || (here !== null && there < here)) return null;
    return there === here && (await profileChangedHere(part, uid)) ? null : there;
  };
  const keep = async (part: ProfilePart, at: string | null) => {
    if (at === null || at === (await profileChangedAt(part, uid))) return;
    await AsyncStorage.setItem(PROFILE_CHANGED_KEY(part, uid), at);
    await AsyncStorage.removeItem(PROFILE_CHANGED_HERE_KEY(part, uid));
  };

  const citizenship = citizenshipOf(data);
  const citizenshipAt = await newer('citizenship');
  if (citizenship && (citizenshipAt || !(await getCitizenship(uid)))) {
    await AsyncStorage.setItem(CITIZENSHIP_KEY(uid), JSON.stringify(citizenship));
    await keep('citizenship', citizenshipAt);
  }

  const residenceAt = await newer('residence');
  if (typeof data.hasFixedResidence === 'boolean' && (residenceAt || (await getHasFixedResidence(uid)) === null)) {
    await AsyncStorage.setItem(FIXED_RESIDENCE_KEY(uid), String(data.hasFixedResidence));
    await keep('residence', residenceAt);
  }

  const personAt = await newer('person');
  const local = await getProfile(uid);
  const cloudName = typeof data.displayName === 'string' ? data.displayName : '';
  const cloudAvatar = typeof data.avatar === 'string' && data.avatar ? data.avatar : null;
  const name = (personAt && cloudName) || local.name || cloudName || auth.currentUser?.displayName || '';
  const avatar = (personAt && cloudAvatar) || local.avatar || cloudAvatar;
  if (name !== local.name || avatar !== local.avatar) await storeProfile(uid, { name, avatar });
  await keep('person', personAt);
}

/**
 * The profile as another phone of this account changed it, and whatever this
 * one does not have yet: a new device, or a reinstall. A change made here
 * later stays and goes out with the push.
 */
export async function pullProfileFromCloud(uid: string): Promise<void> {
  await takeProfile(uid, (await getDocFromServer(doc(db, 'users', uid))).data() ?? {});
}
