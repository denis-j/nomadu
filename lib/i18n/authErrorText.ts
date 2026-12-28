import { errorText } from './errorText';
import { translate } from './translate';

/** What Firebase says when it did not work, by error code. */
const KNOWN: Record<string, string> = {
  'auth/email-already-in-use': 'emailInUse',
  'auth/account-exists-with-different-credential': 'otherSignIn',
  'auth/weak-password': 'weakPassword',
  'auth/password-does-not-meet-requirements': 'weakPassword',
  'auth/invalid-email': 'invalidEmail',
  'auth/missing-email': 'invalidEmail',
  'auth/too-many-requests': 'tooManyAttempts',
  'auth/user-disabled': 'accountDisabled',
  'auth/network-request-failed': 'offline',
  'auth/timeout': 'offline',
  unavailable: 'offline',
};

/** One text for all of them: which half was wrong would tell a stranger who has an account. */
const WRONG_LOGIN = ['auth/invalid-credential', 'auth/invalid-login-credentials', 'auth/wrong-password', 'auth/user-not-found'];

/** Closed by the person at Apple or Google (hooks/useGoogleAuth.ts uses Apple's code): nothing went wrong, so nothing is said. */
export function isCancelled(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === 'ERR_REQUEST_CANCELED';
}

/**
 * An error of the sign-in screens in the user's language. Firebase's own
 * message ("Firebase: Error (auth/...).") is never shown. `fallback` says what
 * did not work; `withPassword` is the sign-in by e-mail, where a refused
 * credential is what the user typed and not a token from Apple or Google.
 */
export function authErrorText(err: unknown, fallback: string, withPassword = false): string {
  const code = String((err as { code?: unknown } | null)?.code ?? '');
  if (withPassword && WRONG_LOGIN.includes(code)) return translate('auth.wrongLogin');
  if (KNOWN[code]) return translate(`auth.${KNOWN[code]}`);
  return code.startsWith('auth/') ? fallback : errorText(err, fallback);
}
