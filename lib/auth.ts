import AsyncStorage from '@react-native-async-storage/async-storage';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import {
  OAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAdditionalUserInfo,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  type User,
  type UserCredential,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { httpsCallable, type FunctionsError } from 'firebase/functions';
import { auth, db, functions } from './firebase';
import { identifyUser, logOutUser } from './revenueCat';
import { forgetStashedDocuments } from './documentStash';
import { wipeLocalData } from './localOwner';
import { stopRealtimeSync, syncAll } from './sync';
import { track } from './analytics';
import { stopBackgroundTracking } from './location';

/** Apple and Google sign in and sign up through the same call; Firebase knows which it was. */
function trackProviderAuth(result: UserCredential, method: 'apple' | 'google') {
  track(getAdditionalUserInfo(result)?.isNewUser
    ? { name: 'signed_up', props: { method } }
    : { name: 'signed_in', props: { method } });
}

async function ensureUserDocument(user: User) {
  const ref = doc(db, 'users', user.uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, {
      email: user.email ?? null,
      displayName: user.displayName ?? null,
      photoURL: user.photoURL ?? null,
      createdAt: serverTimestamp(),
    });
  }
}

export async function signInWithEmail(email: string, password: string) {
  const result = await signInWithEmailAndPassword(auth, email, password);
  await identifyUser(result.user.uid);
  track({ name: 'signed_in', props: { method: 'email' } });
  return result.user;
}

export async function signUpWithEmail(email: string, password: string) {
  const result = await createUserWithEmailAndPassword(auth, email, password);
  await Promise.all([
    identifyUser(result.user.uid),
    ensureUserDocument(result.user),
  ]);
  track({ name: 'signed_up', props: { method: 'email' } });
  return result.user;
}

export async function signInWithApple() {
  // The nonce is what stops a captured Apple identity token from being
  // replayed, so it has to be unpredictable. Math.random() is not a
  // cryptographic generator and the old 8-character slice left roughly 41 bits
  // to guess; randomUUID() is backed by the platform CSPRNG.
  const nonce = Crypto.randomUUID();
  const hashedNonce = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    nonce,
  );

  const appleCredential = await AppleAuthentication.signInAsync({
    requestedScopes: [
      AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
      AppleAuthentication.AppleAuthenticationScope.EMAIL,
    ],
    nonce: hashedNonce,
  });

  const { identityToken } = appleCredential;
  if (!identityToken) throw new Error('No identity token from Apple');

  const provider = new OAuthProvider('apple.com');
  const credential = provider.credential({
    idToken: identityToken,
    rawNonce: nonce,
  });

  const result = await signInWithCredential(auth, credential);
  await Promise.all([
    identifyUser(result.user.uid),
    ensureUserDocument(result.user),
  ]);
  trackProviderAuth(result, 'apple');
  return result.user;
}

export async function signInWithGoogleToken(idToken: string) {
  const credential = GoogleAuthProvider.credential(idToken);
  const result = await signInWithCredential(auth, credential);
  await Promise.all([
    identifyUser(result.user.uid),
    ensureUserDocument(result.user),
  ]);
  trackProviderAuth(result, 'google');
  return result.user;
}

export async function resetPassword(email: string) {
  try {
    await sendPasswordResetEmail(auth, email);
  } catch (err) {
    // Whether there is an account with this address is nobody else's business.
    if ((err as { code?: unknown } | null)?.code !== 'auth/user-not-found') throw err;
  }
}

/** How long sign-out waits for the last push before giving up on it. */
const FINAL_SYNC_TIMEOUT_MS = 6000;

export async function signOut() {
  // The local data stays on the phone for this account, but if a different
  // account signs in next it is wiped (see lib/localOwner.ts), except for the
  // documents, which wait for this account's return. One last sync first, so
  // an edit made offline is not lost with it. Bounded: a phone with no
  // connection still signs out.
  const uid = auth.currentUser?.uid;
  if (uid) {
    await Promise.race([
      syncAll(uid).catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, FINAL_SYNC_TIMEOUT_MS)),
    ]);
  }
  stopRealtimeSync();
  // The next account turns it back on (the map does, with permission).
  await stopBackgroundTracking().catch(() => {});
  track({ name: 'signed_out' });
  await firebaseSignOut(auth);
  await logOutUser();
}

/**
 * Delete the account and everything attached to it.
 *
 * The cloud side (Firestore documents plus the Auth record) is handled by the
 * `deleteAccount` Cloud Function. It runs on the Admin SDK, which is not
 * subject to `auth/requires-recent-login` and so cannot leave the user in the
 * old broken state: data deleted, account still alive, "please sign in again".
 *
 * Local cleanup only happens once the server confirms. If the call fails,
 * nothing on this device is touched and the user can simply try again.
 */
export async function deleteAccount(): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('No user logged in');

  try {
    const fn = httpsCallable<Record<string, never>, { deleted: boolean }>(
      functions,
      'deleteAccount',
    );
    await fn({});
  } catch (err) {
    const message = (err as FunctionsError)?.message;
    throw new Error(message || 'Your account could not be deleted. Please try again.');
  }

  track({ name: 'account_deleted' });
  await stopBackgroundTracking().catch(() => {});

  // Past this point the account is gone server-side. Local cleanup must not
  // throw, or the user is left signed into an account that no longer exists.
  // All of it: journeys, visas, stays and document files too, which would
  // otherwise be pushed into whichever account signs in next.
  await wipeLocalData().catch(() => {});
  try {
    forgetStashedDocuments(user.uid);
  } catch {}

  // Everything this app writes is either uid-scoped or "@"-prefixed. The user
  // is leaving, so both go: preferences, badge progress, notification dedup
  // keys and cached AI answers.
  try {
    const keys = await AsyncStorage.getAllKeys();
    const ours = keys.filter((k) => k.includes(user.uid) || k.startsWith('@'));
    if (ours.length > 0) await AsyncStorage.multiRemove(ours);
  } catch {}

  await logOutUser().catch(() => {});
  await firebaseSignOut(auth).catch(() => {});
}
