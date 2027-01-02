import { activeLanguage } from './locale';
import { translate } from './translate';

/**
 * What the server and the shared models say when something is refused, and
 * the words the user gets for it. They speak English to every client (the
 * agent API reads the same texts), so the translation happens here. A group
 * in the pattern becomes `{n}`.
 */
const KNOWN: [RegExp, string][] = [
  [/not in the cloud yet|has not synced yet/, 'notSynced'],
  [/invite is no longer valid|not an invite code/, 'inviteInvalid'],
  [/no longer shared|trip is not shared|trip is gone|Unknown trip/, 'tripGone'],
  [/^This is your own trip/, 'ownTrip'],
  [/^This trip is full/, 'tripFull'],
  [/^Not your trip|^Only the owner/, 'ownerOnly'],
  [/^You can only view this trip/, 'viewOnly'],
  [/stop is gone/, 'stopGone'],
  [/^This stay is among the expenses/, 'stayFiled'],
  [/not on this trip|No such option/, 'notOnTrip'],
  [/(?:activity|expense) is gone/, 'entryGone'],
  [/limit for this feature \((\d+) per day/, 'dailyLimit'],
  [/must be (?:a whole number )?between 0 and (\d+)|is above rating_scale (\d+)/, 'outOfRange'],
  [/at most (\d+) activities/, 'maxActivities'],
  [/at most (\d+) expenses/, 'maxExpenses'],
  [/[Aa]t most (\d+) options/, 'maxOptions'],
  [/at most (\d+) tokens/, 'maxAgents'],
  [/at most (\d+) stops/, 'maxStops'],
  [/payment card number/, 'cardNumber'],
  [/needs a currency|ISO 4217/, 'needsCurrency'],
  [/needs an amount|must be more than 0/, 'needsAmount'],
  [/cannot be negative|implausibly large|must be a number\./, 'amountInvalid'],
  [/shares add up|appears twice in the shares/, 'sharesSum'],
  [/needs a (?:title|name)/, 'needsName'],
  [/must be (?:a|an http\(s\)) URL|not a link we can open/, 'badLink'],
  [/after check_in/, 'checkOutAfter'],
  [/^Could not read that post/, 'postUnreadable'],
  [/image is too large/, 'imageTooLarge'],
  [/file is too large/, 'fileTooLarge'],
  [/^No tips for this place/, 'noTips'],
  [/^Could not read the AI response|^The AI /, 'aiUnavailable'],
  [/part of Nomadu Pro/, 'needsPro'],
  [/update Nomadu to the latest/, 'needsUpdate'],
  [/must be signed in|No user logged in/, 'signIn'],
  [/^Camera access is off/, 'cameraOff'],
  [/^Your data could not be deleted/, 'dataNotDeleted'],
  [/^Your data was deleted but/, 'accountStillOpen'],
  [/offline|[Nn]etwork (?:request failed|error)|^Failed to get documents? from server/, 'offline'],
];

/**
 * An error in the user's language: the known ones by their own text, the rest
 * as `fallback`, which says what did not work. In English an unknown message
 * is shown when it is a sentence, not when it is a bare code like "internal".
 */
export function errorText(err: unknown, fallback: string): string {
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  for (const [pattern, key] of KNOWN) {
    const match = message.match(pattern);
    const n = match?.[1] ?? match?.[2];
    if (match) return translate(`errors.${key}`, n ? { n } : undefined);
  }
  return activeLanguage() === 'en' && /^[A-Z][^_]*\s[^_]*$/.test(message) ? message : fallback;
}
